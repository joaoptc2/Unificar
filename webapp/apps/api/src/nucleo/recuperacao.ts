/**
 * Recuperação de senha (docs/porte-administracao.md AD3–AD7; XA1–XA4).
 *
 * Pedido (`POST /auth/recuperar-senha`): a resposta é a MESMA em todos os
 * casos e sai antes de procurar a conta (XA1): o PHP mandava o e-mail de
 * forma síncrona só quando a conta existia, e o tempo de resposta dizia quem
 * tem conta (PDA1). Depois da resposta, como o PHP: só conta ativa com senha
 * local recebe; token de 32 bytes em hexadecimal, sha256 dele em
 * password_resets, validade de 30 minutos no relógio do banco. O link sai no
 * formato antigo montado do APP_URL (XA2: o PHP o atende enquanto estiver no
 * ar e o tradutor leva ao /redefinir-senha#token=…; nunca o Host do pedido), e
 * NUNCA fica em claro no banco (seg1-02, nucleo/linkDeRedefinicao.ts): com o
 * Node como executor da fila (settings cron.executor = node), o e-mail vai
 * pela fila do núcleo com só o token cifrado com a APP_KEY, e o link é
 * montado na hora do envio; com o PHP como executor (ou a chave ausente), o
 * cron do PHP não saberia abrir esse corpo, e o e-mail sai na hora pelo
 * envio do núcleo (enviarEmail), como o forgot_send do PHP, sem passar pela
 * fila (correção das correções). Falha desse envio não é refeita, como no
 * PHP: a pessoa pede outro. Esses envios têm teto por processo
 * (LIMITES_RECUPERACAO.enviosNaHora, o papel do pool do PHP-FPM): no teto, o
 * pedido não gera link nem e-mail, e o log leva o código ENVIOS_SIMULTANEOS.
 *
 * Limites (XA1): por IP, 10 pedidos em 15 minutos → 429 (visível); por
 * conta, 3 e-mails por hora (silencioso: a resposta não muda). Os IPs e redes
 * de LOGIN_IP_EXEMPT (o IP de saída do hospital atrás do NAT) ficam sem o
 * teto do IP, como no login: sem isso, 11 pedidos de qualquer pessoa de
 * dentro bloqueavam a recuperação do hospital inteiro (seg2-01); o teto por
 * conta continua valendo para eles. Conta de
 * administrador em produção (o Node não grava a senha dela, DA2) e e-mail
 * substituto não entram na fila (XA3).
 *
 * Redefinição (`POST /auth/redefinir-senha`): mesmas mensagens do PHP; a
 * conta precisa estar ativa e todos os pedidos pendentes da pessoa são
 * invalidados; audita `password.reset`; as sessões caem na hora (XA4). O
 * pedido é reservado de forma atômica (UPDATE ... WHERE used_at IS NULL, uma
 * linha só): pedidos simultâneos com o mesmo token dão um sucesso e os outros
 * "Link inválido" (seg1-03; o PHP aceitava todos).
 *
 * LGPD: nada de e-mail, token ou senha em log — só o id da conta e números.
 */
import { createHash, randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Redis } from 'ioredis';
import type { Db } from '@unificar/db';
import { Administracao, Nucleo, problemaNaNovaSenha, trimPhp } from '@unificar/shared';
import type { Config } from '../config';
import { registrarAuditoria } from './auditoria';
import {
  atualizarConta,
  invalidarPedidosDeRedefinicao,
  tabelaDeRedefinicoes,
  type GravadorDeContas,
} from './contas';
import { enviarEmail } from './email/envio';
import { enfileirar } from './email/fila';
import { conferidorDeDestino } from './email/redeSegura';
import type { IpsIsentos } from './ipsIsentos';
import {
  corpoGuardadoDaRedefinicao,
  corpoProntoDaRedefinicao,
  executorDaFilaEhNode,
  REF_REDEFINICAO,
} from './linkDeRedefinicao';
import { lerConfiguracao } from './settings';
import { gerarHashSenha } from './senhas';
import type { ArmazemSessoes } from './sessao';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;

export function sha256Hex(texto: string): string {
  return createHash('sha256').update(texto).digest('hex');
}

// Conta e renova a janela só no primeiro pedido dela: INCR + EXPIRE atômicos.
const SCRIPT_CONTAR = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return n
`;

async function contar(redis: Redis, chave: string, janelaSeg: number): Promise<number> {
  return Number(await redis.eval(SCRIPT_CONTAR, 1, chave, janelaSeg));
}

/**
 * O pedido deste IP passa do limite (RECUPERACAO_POR_IP em 15 min)? A chave
 * leva o sha256 do IP. IP de `isentos` (LOGIN_IP_EXEMPT) nunca passa e nem é
 * contado (seg2-01).
 */
export async function ipPassouDoLimite(
  redis: Redis,
  ip: string,
  config: Config,
  isentos: IpsIsentos | null = null,
): Promise<boolean> {
  if (ip !== '' && isentos?.isento(ip)) return false;
  const n = await contar(redis, `recuperar:ip:${sha256Hex(ip)}`, A.LIMITES_RECUPERACAO.janelaIpMin * 60);
  return n > config.RECUPERACAO_POR_IP;
}

export interface DependenciasRecuperacao {
  db: Db;
  redis: Redis;
  config: Config;
  gravador: GravadorDeContas;
  log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
}

export type DesfechoPedido =
  | 'vazio'
  | 'sem_conta'
  | 'sem_senha_local'
  | 'administrador'
  | 'email_substituto'
  | 'limite_conta'
  | 'enfileirado'
  | 'fila_recusou'
  | 'enviado'
  | 'envio_falhou'
  | 'envio_ocupado';

/**
 * Envios na hora em andamento neste processo (executor PHP). A conferência e
 * a reserva da vaga acontecem sem nenhum await entre elas: dois pedidos não
 * pegam a última vaga juntos.
 */
let enviosNaHora = 0;

/**
 * O trabalho do pedido, DEPOIS da resposta (C/auth.php:289-298). Devolve o
 * desfecho para os testes; o log leva só o desfecho e o id da conta.
 */
export async function processarPedido(d: DependenciasRecuperacao, emailCru: string): Promise<DesfechoPedido> {
  const email = trimPhp(emailCru);
  if (email === '') return 'vazio';
  const linhas = (await d.db.execute(sql`
    SELECT id, email, password_hash IS NOT NULL AS tem_senha, is_admin
      FROM users WHERE email = ${email} AND active = 1 LIMIT 1`)) as unknown as [
    { id: number; email: string; tem_senha: number; is_admin: number }[],
  ];
  const u = linhas[0][0];
  if (!u) return 'sem_conta';
  if (!Number(u.tem_senha)) return 'sem_senha_local';
  if (!d.gravador.alcanca({ isAdmin: Boolean(u.is_admin) })) return 'administrador';
  if (A.ehEmailSubstituto(u.email)) return 'email_substituto';
  const naHora = !executorDaFilaEhNode(await lerConfiguracao(d.db, Nucleo.CHAVE_EXECUTOR));
  if (naHora && enviosNaHora >= A.LIMITES_RECUPERACAO.enviosNaHora) {
    d.log.warn(
      { conta: Number(u.id), codigo: 'ENVIOS_SIMULTANEOS' },
      'recuperação de senha: envios na hora no teto',
    );
    return 'envio_ocupado';
  }
  if (naHora) enviosNaHora++;
  try {
    return await gravarEMandar(d, u, naHora);
  } finally {
    if (naHora) enviosNaHora--;
  }
}

/** Conta, grava o pedido e manda (na hora) ou enfileira o e-mail; `naHora` já reservou a vaga. */
async function gravarEMandar(
  d: DependenciasRecuperacao,
  u: { id: number; email: string },
  naHora: boolean,
): Promise<DesfechoPedido> {
  const n = await contar(d.redis, `recuperar:conta:${u.id}`, A.LIMITES_RECUPERACAO.janelaContaMin * 60);
  if (n > d.config.RECUPERACAO_POR_CONTA) {
    d.log.info({ conta: Number(u.id) }, 'recuperação de senha: limite da conta');
    return 'limite_conta';
  }

  const token = randomBytes(32).toString('hex');
  const [res] = (await d.db.execute(sql`
    INSERT INTO ${sql.identifier(tabelaDeRedefinicoes(d.gravador))} (user_id, token_hash, expires_at)
    VALUES (${u.id}, ${sha256Hex(token)}, DATE_ADD(NOW(), INTERVAL ${A.VALIDADE_REDEFINICAO_MIN} MINUTE))`)) as unknown as [
    { insertId: number },
  ];
  if (naHora) {
    // seg1-02 (correção das correções): com o PHP como executor da fila, o
    // e-mail sai agora, pelo envio do núcleo, como o forgot_send do PHP; o
    // link fica só na memória deste pedido e na conversa com o SMTP. Nada da
    // redefinição vai para mail_queue.
    const envio = await enviarEmail(
      d.db,
      d.config,
      u.email,
      M.assuntoRecuperacao,
      corpoProntoDaRedefinicao(token, d.config.APP_URL),
      { conferirDestino: conferidorDeDestino(d.config) },
    );
    if (!envio.ok) {
      d.log.warn(
        { conta: Number(u.id), codigo: envio.codigo },
        'recuperação de senha: o envio na hora não foi aceito',
      );
      return 'envio_falhou';
    }
    d.log.info({ conta: Number(u.id) }, 'recuperação de senha: e-mail enviado na hora');
    return 'enviado';
  }
  // Com o Node como executor: pela fila, só com o token cifrado; o link é
  // montado no envio (processarFila).
  const fila = await enfileirar(d.db, {
    para: u.email,
    assunto: M.assuntoRecuperacao,
    html: corpoGuardadoDaRedefinicao(token, d.config.APP_KEY),
    modulo: null,
    refTipo: REF_REDEFINICAO,
    refId: res.insertId,
  });
  if (fila === 0) {
    d.log.warn({ conta: Number(u.id) }, 'recuperação de senha: a fila recusou o destino');
    return 'fila_recusou';
  }
  d.log.info({ conta: Number(u.id), fila }, 'recuperação de senha: e-mail na fila');
  return 'enfileirado';
}

export type ResultadoRedefinicao =
  { ok: true; userId: number } | { ok: false; status: 400 | 403; erro: string; mensagem: string };

/**
 * Redefinição (C/auth.php:307-332; XA4). O token fora do formato do PHP
 * responde como expirado, sem ir ao banco.
 */
export async function redefinirSenha(
  d: DependenciasRecuperacao & { sessoes: ArmazemSessoes; ip: string },
  entrada: { token: string; nova: string; confirmacao: string },
): Promise<ResultadoRedefinicao> {
  const invalido = {
    ok: false as const,
    status: 400 as const,
    erro: 'link_invalido',
    mensagem: M.linkInvalido,
  };
  if (!A.tokenRedefinicaoValido(entrada.token)) return invalido;
  const linhas = (await d.db.execute(sql`
    SELECT r.id, r.user_id, u.active, u.is_admin
      FROM password_resets r JOIN users u ON u.id = r.user_id
     WHERE r.token_hash = ${sha256Hex(entrada.token)} AND r.used_at IS NULL AND r.expires_at > NOW()
     LIMIT 1`)) as unknown as [{ id: number; user_id: number; active: number; is_admin: number }[]];
  const pedido = linhas[0][0];
  // XA4: conta desativada depois do pedido não troca a senha pelo link.
  if (!pedido || !Number(pedido.active)) return invalido;
  // A mesma regra do PHP: menos de 8 bytes ou confirmação diferente (C/auth.php:316-319).
  if (problemaNaNovaSenha(entrada.nova, entrada.confirmacao)) {
    return { ok: false, status: 400, erro: 'senha_nova', mensagem: M.senhaCurtaOuDivergente };
  }
  if (!d.gravador.alcanca({ isAdmin: Boolean(pedido.is_admin) })) {
    return { ok: false, status: 403, erro: 'administrador', mensagem: M.contaDeAdministrador };
  }
  const userId = Number(pedido.user_id);
  // O bcrypt (~250 ms) antes da reserva: a janela entre conferir e gravar
  // fica na transação, com a reserva atômica do pedido (seg1-03).
  const hash = await gerarHashSenha(entrada.nova);
  const reservado = await d.db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const r = await t.execute(sql`
      UPDATE password_resets SET used_at = NOW()
       WHERE id = ${pedido.id} AND used_at IS NULL AND expires_at > NOW()`);
    const cabecalho = (Array.isArray(r) ? r[0] : r) as { affectedRows?: number };
    // Outro pedido com o mesmo token chegou antes: nada muda.
    if ((cabecalho?.affectedRows ?? 0) !== 1) return false;
    await atualizarConta(t, d.gravador, userId, {
      campos: { password_hash: hash, force_password_change: 0 },
      marcarEpoca: true,
    });
    // XA4: os outros pedidos pendentes da pessoa também deixam de valer.
    await invalidarPedidosDeRedefinicao(t, userId);
    return true;
  });
  if (!reservado) return invalido;
  await d.sessoes.destruirTodasDoUsuario(userId);
  // Quem agiu é o dono do link (provou com o token); sem detalhes (LGPD).
  await registrarAuditoria(
    d.db,
    { acao: 'password.reset', entidade: 'users', entidadeId: userId, usuarioId: userId, ip: d.ip },
    d.log as FastifyBaseLogger,
  );
  return { ok: true, userId };
}
