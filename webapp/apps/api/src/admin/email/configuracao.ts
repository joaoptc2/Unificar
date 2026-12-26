/**
 * Administração > E-mail: configuração, teste de entrega e histórico, fila e
 * layout (docs/porte-administracao.md AD65–AD78, AD90–AD92; XA17–XA20, XA23).
 * Os serviços do núcleo fazem o trabalho (configDoEmail, cifrarSegredo,
 * enviarEmail, enfileirarTeste, processarFila, reenfileirarFalhas,
 * aplicarCasca); aqui ficam as regras das telas.
 *
 * LGPD: o endereço digitado no teste fica em mail_tests (como no PHP), mas
 * NUNCA na auditoria (XA18) nem no log; o IP de quem pediu não vai para o
 * corpo do e-mail (XA19).
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { Administracao, Nucleo } from '@unificar/shared';
import type { Config } from '../../config';
import { agoraSaoPaulo } from '../../nucleo/datas';
import { aplicarCasca, contextoDaCasca, normalizarCampoCasca } from '../../nucleo/email/casca';
import { camadaDoArquivo, configDoEmail, configDoEnvio, tempoLimiteDoEmail } from '../../nucleo/email/config';
import { ehEmail, limpar, ocultarSegredos } from '../../nucleo/email/enderecos';
import { enviarEmail } from '../../nucleo/email/envio';
import { enfileirarTeste, estatisticaDaFila, recentesDaFila } from '../../nucleo/email/fila';
import { conferidorDeDestino, DestinoRecusado } from '../../nucleo/email/redeSegura';
import { chaveDeExemplo, cifrarSegredo } from '../../nucleo/email/segredo';
import { contraste, cor, corDeTexto, nomeDaMarca } from '../../nucleo/marca';
import {
  apagarConfiguracoes,
  gravarConfiguracao,
  lerConfiguracoes,
  lerConfiguracoesComPrefixo,
} from '../../nucleo/settings';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;
const N = Nucleo.MENSAGENS_NUCLEO;
type Campo = Nucleo.CampoConfigEmail;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

// ── Configuração (AD66–AD68) ────────────────────────────────────────────

export async function telaDaConfiguracao(
  db: Db,
  config: Config,
): Promise<Administracao.ConfiguracaoEmailTela> {
  const travada = config.MAIL_LOCK;
  const chaves = Nucleo.CAMPOS_CONFIG_EMAIL.map((c) => `mail.${c}`);
  const salvos = travada ? new Map<string, string>() : await lerConfiguracoes(db, chaves);
  const arquivo = camadaDoArquivo(config);
  const valores: Record<string, string> = {};
  const origens: Record<string, Administracao.OrigemCampo> = {};
  for (const c of Nucleo.CAMPOS_CONFIG_EMAIL) {
    const tela = salvos.get(`mail.${c}`);
    if (tela !== undefined) {
      valores[c] = tela;
      origens[c] = 'tela';
    } else if (arquivo.campos[c] !== undefined) {
      valores[c] = arquivo.campos[c]!;
      origens[c] = 'arquivo';
    } else {
      valores[c] = Nucleo.PADROES_CONFIG_EMAIL[c];
      origens[c] = 'padrao';
    }
  }
  const efetiva = await configDoEmail(db, config);
  return {
    travada,
    valores,
    origens,
    senhaGuardada: efetiva.senha !== '' || efetiva.senhaIlegivel,
    senhaIlegivel: efetiva.senhaIlegivel,
    chaveDeExemplo: chaveDeExemplo(config.APP_KEY),
  };
}

export type ResultadoGravacao =
  | { ok: true; mensagem: string; host: string }
  | { ok: false; status: 400 | 409; erro: string; mensagem: string };

/**
 * MailConfig::save (N/MailConfig.php:213-240) e a trava de rede (XA17): o
 * servidor novo é conferido ANTES de gravar qualquer coisa.
 */
export async function gravarConfiguracaoEmail(
  db: Db,
  config: Config,
  tabela: string,
  entrada: Administracao.GravacaoEmail,
): Promise<ResultadoGravacao> {
  if (config.MAIL_LOCK) return { ok: false, status: 409, erro: 'travada', mensagem: M.emailTravado };
  const e = A.GravacaoEmail.parse(entrada);
  const efetiva = await configDoEmail(db, config);
  const novos: Partial<Record<Campo, string>> = {};
  for (const [campo, cru] of Object.entries(e.valores) as [Campo, string][]) {
    novos[campo] = A.normalizarCampoEmail(campo, cru, efetiva.campos[campo], ehEmail);
  }
  const host = novos.host ?? efetiva.campos.host;
  const conferir = conferidorDeDestino(config);
  if (conferir && novos.host !== undefined && novos.host !== '') {
    try {
      await conferir(novos.host);
    } catch (erro) {
      if (erro instanceof DestinoRecusado)
        return { ok: false, status: 400, erro: 'endereco_interno', mensagem: erro.message };
      throw erro;
    }
  }
  for (const [campo, v] of Object.entries(novos)) await gravarConfiguracao(db, `mail.${campo}`, v, tabela);
  let sufixo = '';
  if (e.apagarSenha) {
    await gravarConfiguracao(db, 'mail.pass', '', tabela);
    sufixo = M.emailSenhaApagada;
  } else if (e.senha !== '') {
    await gravarConfiguracao(db, 'mail.pass', cifrarSegredo(e.senha, config.APP_KEY), tabela);
    sufixo = M.emailSenhaGuardada;
  }
  return { ok: true, mensagem: M.emailSalvo + sufixo, host };
}

/**
 * MailConfig::reset (N/MailConfig.php:243-250): volta ao "arquivo" (o webapp.env, DA5).
 * Apaga em settings ou, em produção, pela visão de configurações (`tabela`).
 */
export async function devolverAoArquivo(db: Db, config: Config, tabela: string): Promise<ResultadoGravacao> {
  if (config.MAIL_LOCK) return { ok: false, status: 409, erro: 'travada', mensagem: M.emailTravado };
  const chaves = [...Nucleo.CAMPOS_CONFIG_EMAIL.map((c) => `mail.${c}`), 'mail.pass'];
  await apagarConfiguracoes(db, { chaves }, tabela);
  return { ok: true, mensagem: M.emailDevolvido, host: '' };
}

// ── Teste de entrega e histórico (AD69–AD74) ────────────────────────────

/** Testes na última hora, somando todos os administradores (inclusive os em andamento). */
async function testesNaHora(db: Db): Promise<number> {
  const [r] = linhas<{ n: number }>(
    await db.execute(sql`SELECT COUNT(*) AS n FROM mail_tests WHERE created_at > (NOW() - INTERVAL 1 HOUR)`),
  );
  return Number(r?.n ?? 0);
}

export async function estadoDoTeste(
  db: Db,
  emailDeQuemPede: string,
): Promise<Administracao.EstadoTesteEntrega> {
  return {
    restantes: Math.max(0, A.TESTE_ENTREGA.limitePorHora - (await testesNaHora(db))),
    sugestao: emailDeQuemPede,
  };
}

/**
 * Corpo fixo do teste (N/MailTester.php:119-148), igual ao do PHP menos o IP
 * de quem pediu (XA19): "Solicitado por <nome>".
 */
export function corpoDoTeste(o: {
  organizacao: string;
  quem: string;
  data: string;
  caminho: Administracao.CaminhoTeste;
  primaria: string;
  destino: string;
}): string {
  const e = (t: string) =>
    t
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  const td = 'padding:6px 8px;border:1px solid #eee';
  return (
    '<!DOCTYPE html><html lang="pt-BR"><body style="font-family:Arial,Helvetica,sans-serif;' +
    'color:#333;margin:0;padding:16px">' +
    '<div style="max-width:560px;margin:0 auto;border:1px solid #e6e6e6;border-radius:8px;padding:20px">' +
    `<h2 style="color:${e(o.primaria)};margin:0 0 12px">Teste de entrega de e-mail</h2>` +
    '<p style="margin:0 0 16px">Se você está lendo esta mensagem, o envio de e-mail do ' +
    `<strong>${e(o.organizacao)}</strong> está funcionando.</p>` +
    '<table style="border-collapse:collapse;width:100%;font-size:14px">' +
    `<tr><td style="${td}"><strong>Enviado em</strong></td><td style="${td}">${e(o.data)}</td></tr>` +
    `<tr><td style="${td}"><strong>Caminho</strong></td><td style="${td}">${e(A.CAMINHOS_TESTE[o.caminho])}</td></tr>` +
    `<tr><td style="${td}"><strong>Destinatário</strong></td><td style="${td}">${e(o.destino)}</td></tr>` +
    `<tr><td style="${td}"><strong>Solicitado por</strong></td><td style="${td}">${e(o.quem)}</td></tr>` +
    '</table>' +
    '<p style="margin:16px 0 0;color:#888;font-size:12px">Mensagem automática de teste, ' +
    'disparada em Administração &gt; E-mail. Não é necessário responder.</p>' +
    '</div></body></html>'
  );
}

export interface PedidoDeTeste {
  para: string;
  caminho: string;
  usuario: { id: number; nome: string };
  ip: string;
  /**
   * Envio do ciclo do recebimento (XA22): o assunto e o corpo dados, com a
   * casca (fid2-02) e respeitando o "Enviar e-mails" (fid2-01) — o
   * Mailer::sendDetailed do PHP sem trocas (C/admin_mail.php:1082-1088).
   */
  mensagem?: { assunto: string; corpo: string };
  ca?: string | Buffer;
}

/** Base do nome da trava do "Testar entrega"; o nome completo leva o banco. */
export const TRAVA_EMAIL_TESTE = 'unificar:email-teste';

/**
 * MailTester::run (N/MailTester.php:46-105) com o limite ATÔMICO (PDA19):
 * GET_LOCK('unificar:email-teste:<banco>') em volta da contagem e da linha
 * 'running', que é gravada ANTES do envio. Devolve o resultado da tela. O
 * nome leva o banco (Nucleo.SQL_NOME_DA_TRAVA): o GET_LOCK vale para o
 * servidor inteiro, e o limite é de cada banco (a contagem é de mail_tests).
 *
 * A contagem e o INSERT rodam na MESMA conexão que segura a trava
 * (carga_deploy2-01): quem tinha a trava pedia outra conexão ao pool, e com
 * 11 testes simultâneos as 10 conexões ficavam presas esperando o GET_LOCK —
 * a API inteira parava até o wait_timeout do MariaDB. Sem a trava em 5 s, o
 * teste não começa (OCUPADO) em vez de seguir sem ela.
 */
export async function executarTeste(
  db: Db,
  config: Config,
  pedido: PedidoDeTeste,
  pegarConexao: () => Promise<{ query: (s: string, p?: unknown[]) => Promise<unknown>; release: () => void }>,
): Promise<Administracao.ResultadoTesteEntrega> {
  const para = limpar(pedido.para);
  if (!ehEmail(para))
    return { id: null, ok: false, codigo: 'ENDERECO_INVALIDO', mensagem: M.enderecoDestinoInvalido };
  const caminho = A.caminhoDoTeste(pedido.caminho);
  const T = A.TESTE_ENTREGA;

  // O ciclo é um envio comum (o PHP chama Mailer::sendDetailed sem trocas):
  // com o envio desligado nada sai — e nada conta no limite (fid2-01). Na
  // ordem do Mailer: o remetente, depois o "Enviar e-mails".
  const efetiva = await configDoEmail(db, config);
  if (pedido.mensagem) {
    const cfg = configDoEnvio(efetiva);
    if (!ehEmail(cfg.from)) {
      return { id: null, ok: false, codigo: 'ENDERECO_INVALIDO', mensagem: N.remetenteInvalido(cfg.from) };
    }
    if (cfg.enabled !== '1')
      return { id: null, ok: false, codigo: 'DESABILITADO', mensagem: N.envioDesligado };
  }

  const conexao = await pegarConexao();
  let id: number;
  try {
    const [trava] = (await conexao.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 5) AS ok`, [
      TRAVA_EMAIL_TESTE,
    ])) as [{ ok: number | null }[]];
    if (Number(trava[0]?.ok) !== 1) {
      return { id: null, ok: false, codigo: 'OCUPADO', mensagem: M.testeOcupado };
    }
    try {
      const [contagem] = (await conexao.query(
        'SELECT COUNT(*) AS n FROM mail_tests WHERE created_at > (NOW() - INTERVAL 1 HOUR)',
      )) as [{ n: number }[]];
      if (Number(contagem[0]?.n ?? 0) >= T.limitePorHora) {
        return { id: null, ok: false, codigo: 'LIMITE', mensagem: M.limiteDeTestes };
      }
      const [res] = (await conexao.query(
        "INSERT INTO mail_tests (user_id, user_name, to_email, path, result, ip) VALUES (?, ?, ?, ?, 'running', ?)",
        [
          pedido.usuario.id,
          Array.from(pedido.usuario.nome).slice(0, T.nomeMax).join(''),
          para,
          caminho,
          pedido.ip.slice(0, 45),
        ],
      )) as [{ insertId: number }];
      id = res.insertId;
    } finally {
      await conexao.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [TRAVA_EMAIL_TESTE]);
    }
  } finally {
    conexao.release();
  }

  const organizacao = await nomeDaMarca(db, config.APP_NAME, null);
  const casca = await contextoDaCasca(db, config);
  const assunto = pedido.mensagem?.assunto ?? `Teste de entrega — ${organizacao}`;
  const corpo =
    pedido.mensagem?.corpo ??
    corpoDoTeste({
      organizacao,
      quem: pedido.usuario.nome,
      data: agoraSaoPaulo().replace(/^(\d{4})-(\d{2})-(\d{2}) /, '$3/$2/$1 '),
      caminho,
      primaria: casca.primaria,
      destino: para,
    });

  if (caminho === 'queue') {
    const fila = await enfileirarTeste(db, para, assunto, corpo);
    await fecharTeste(db, id, {
      ok: fila > 0,
      codigo: fila > 0 ? null : 'FILA',
      erro: fila > 0 ? '' : 'Não foi possível enfileirar a mensagem.',
      etapas: {},
      transcricao: [],
      ms: 0,
      caminho: 'queue',
      filaId: fila || null,
    });
    return { id, ok: fila > 0, codigo: null, mensagem: '' };
  }

  // smtp (e mail, que no Node é SEM_SERVIDOR: XN7): o teste de entrega liga
  // o envio à força (o MailTester também), sem cair para mail(), com
  // transcrição e o tempo limite da configuração. O ciclo do recebimento não
  // força nada e leva a casca, como o Mailer::sendDetailed (fid2-01, fid2-02).
  const trocas: Partial<Record<Campo, string>> = pedido.mensagem
    ? {}
    : caminho === 'mail'
      ? { enabled: '1', host: '' }
      : { enabled: '1' };
  const r = await enviarEmail(db, config, para, assunto, corpo, {
    efetiva,
    contextoCasca: casca,
    transcricao: true,
    trocas,
    tempoLimite: tempoLimiteDoEmail(efetiva.campos.timeout),
    conferirDestino: conferidorDeDestino(config),
    ...(pedido.ca ? { ca: pedido.ca } : {}),
  });
  await fecharTeste(db, id, {
    ok: r.ok,
    codigo: r.codigo,
    erro: r.erro,
    etapas: r.etapas,
    transcricao: r.transcricao,
    ms: r.ms,
    caminho,
    filaId: null,
    segredos: { senha: efetiva.senha, usuario: efetiva.campos.user },
  });
  return { id, ok: r.ok, codigo: r.codigo, mensagem: r.erro };
}

async function fecharTeste(
  db: Db,
  id: number,
  r: {
    ok: boolean;
    codigo: string | null;
    erro: string;
    etapas: Record<string, number>;
    transcricao: string[];
    ms: number;
    caminho: string;
    filaId: number | null;
    segredos?: { senha: string; usuario: string };
  },
): Promise<void> {
  const T = A.TESTE_ENTREGA;
  const oculto = (t: string) => (r.segredos ? ocultarSegredos(t, r.segredos) : t);
  const corte = (t: string, n: number) => Array.from(t).slice(0, n).join('');
  const codigo = r.codigo ? corte(r.codigo, T.codigoMax) : null;
  const mensagem = corte(oculto(r.erro), T.mensagemMax) || null;
  const transcricao = corte(oculto(r.transcricao.join('\n')), T.transcricaoMax) || null;
  // json_encode de um array vazio do PHP é "[]".
  const etapas = Object.keys(r.etapas).length > 0 ? JSON.stringify(r.etapas) : '[]';
  await db.execute(sql`
    UPDATE mail_tests SET finished_at = NOW(), result = ${r.ok ? 'ok' : 'fail'}, error_code = ${codigo},
           error_message = ${mensagem}, duration_ms = ${Math.round(r.ms)}, steps = ${etapas},
           transcript = ${transcricao}, queue_id = ${r.filaId}, path = ${r.caminho}
     WHERE id = ${id}`);
  await expurgarTestes(db);
}

/** MailTester::purge (N/MailTester.php:224-237): destrava os 'running' velhos; 1 em 20 apaga os de 90 dias. */
export async function expurgarTestes(
  db: Db,
  sorteio: () => number = () => Math.floor(Math.random() * 20) + 1,
): Promise<void> {
  const T = A.TESTE_ENTREGA;
  await db.execute(sql`
    UPDATE mail_tests SET result = 'fail', error_code = 'INTERROMPIDO', error_message = ${M.testeInterrompido}
     WHERE result = 'running' AND created_at < (NOW() - INTERVAL ${T.interrompidoMin} MINUTE)`);
  if (sorteio() === 1) {
    await db.execute(sql`DELETE FROM mail_tests WHERE created_at < (NOW() - INTERVAL ${T.expurgoDias} DAY)`);
  }
}

interface LinhaTesteBanco {
  id: number;
  created_at: string;
  finished_at: string | null;
  user_name: string | null;
  to_email: string;
  path: 'smtp' | 'mail' | 'queue';
  result: 'running' | 'ok' | 'fail';
  error_code: string | null;
  error_message: string | null;
  duration_ms: number | null;
  steps: string | null;
  transcript: string | null;
  queue_id: number | null;
  ip: string | null;
}

const COLUNAS_TESTE = sql`id, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
  DATE_FORMAT(finished_at, '%Y-%m-%d %H:%i:%s') AS finished_at, user_name, to_email, path, result,
  error_code, error_message, duration_ms, steps, transcript, queue_id, ip`;

function linhaDaTela(l: LinhaTesteBanco): Administracao.LinhaTeste {
  return {
    id: Number(l.id),
    quando: l.created_at,
    para: l.to_email,
    caminho: l.path,
    resultado: l.result,
    codigo: l.error_code,
    ms: l.duration_ms === null ? null : Number(l.duration_ms),
    quem: l.user_name,
  };
}

export async function historicoDeTestes(db: Db): Promise<Administracao.HistoricoTestes> {
  const rs = linhas<LinhaTesteBanco>(
    await db.execute(
      sql`SELECT ${COLUNAS_TESTE} FROM mail_tests ORDER BY id DESC LIMIT ${sql.raw(String(A.TESTE_ENTREGA.historicoLinhas))}`,
    ),
  );
  return { testes: rs.map(linhaDaTela) };
}

export async function detalheDoTeste(db: Db, id: number): Promise<Administracao.DetalheTeste | null> {
  const [l] = linhas<LinhaTesteBanco>(
    await db.execute(sql`SELECT ${COLUNAS_TESTE} FROM mail_tests WHERE id = ${id}`),
  );
  if (!l) return null;
  let etapas: Record<string, number> = {};
  try {
    const v = JSON.parse(l.steps ?? '{}') as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      etapas = Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([k, n]) => [
          k,
          Math.max(0, Math.round(Number(n) || 0)),
        ]),
      );
    }
  } catch {
    etapas = {};
  }
  let fila: Administracao.DetalheTeste['fila'] = null;
  if (l.queue_id) {
    const [q] = linhas<{ id: number; status: string; attempts: number }>(
      await db.execute(sql`SELECT id, status, attempts FROM mail_queue WHERE id = ${l.queue_id}`),
    );
    if (q) fila = { id: Number(q.id), status: q.status, tentativas: Number(q.attempts) };
  }
  return {
    ...linhaDaTela(l),
    terminouEm: l.finished_at,
    ipMascarado: Nucleo.mascararIp(l.ip ?? '') ?? '',
    mensagemErro: l.error_message,
    dica: A.dicaDoTeste(l.error_code),
    etapas,
    transcricao: l.transcript ?? '',
    fila,
  };
}

// ── Fila (AD75–AD78, AD112) ─────────────────────────────────────────────

export async function telaDaFila(db: Db): Promise<Administracao.TelaFila> {
  const estatistica = await estatisticaDaFila(db);
  const [c] = linhas<{ n: number }>(
    await db.execute(
      sql`SELECT COUNT(*) AS n FROM mail_queue WHERE status = 'failed' AND error_code = 'RESTAURACAO'`,
    ),
  );
  const recentes = await recentesDaFila(db, A.LINHAS_TELA_FILA);
  return {
    estatistica,
    canceladasPelaRestauracao: Number(c?.n ?? 0),
    linhas: recentes.map((r) => ({
      id: Number(r.id),
      quando: r.em,
      para: r.para,
      teste: Boolean(r.teste),
      assunto: Array.from(r.assunto).slice(0, 60).join(''),
      estado:
        r.status === 'sent'
          ? ('enviada' as const)
          : r.status === 'failed'
            ? ('falhou' as const)
            : r.codigo !== null && Nucleo.CODIGOS_RETIDA.includes(r.codigo as Nucleo.CodigoErroEmail)
              ? ('retida' as const)
              : ('pendente' as const),
      tentativas: Number(r.tentativas),
      via: r.caminho,
      codigo: r.codigo,
      erro: r.ultimoErro === null ? null : Array.from(r.ultimoErro).slice(0, 160).join(''),
    })),
  };
}

// ── Layout (AD90–AD92; XA23) ────────────────────────────────────────────

export async function telaDoLayout(db: Db, config: Config): Promise<Administracao.LayoutEmailTela> {
  const ctx = await contextoDaCasca(db, config);
  return { valores: { ...ctx.cfg }, corDaMarca: ctx.primaria, nomeDaOrganizacao: ctx.organizacao };
}

/** Os valores do formulário normalizados como a gravação (MailTemplate::normalize, NC28). */
export function normalizarLayout(entrada: Administracao.GravacaoLayoutEmail): Record<string, string> {
  const e = A.GravacaoLayoutEmail.parse(entrada);
  const saida: Record<string, string> = {};
  for (const c of A.CAMPOS_CASCA) {
    const cru = e.valores[c];
    if (cru !== undefined) saida[c] = normalizarCampoCasca(c, cru);
  }
  return saida;
}

/** Tokens::contrastReport (N/Tokens.php:247-270): o nível e o texto "4,5:1". */
export function relatorioDeContraste(frente: string, fundo: string): { ok: boolean; texto: string } {
  const r = contraste(cor(frente, '#000000'), cor(fundo, '#ffffff'));
  // number_format($r, 1, ',', '.'): arredonda meio para longe do zero.
  const umaCasa = Math.round(r * 10 + Number.EPSILON) / 10;
  return { ok: r >= A.RAZAO_MINIMA_WCAG, texto: `${umaCasa.toFixed(1).replace('.', ',')}:1` };
}

/**
 * Gravação do layout (C/admin_mail.php:771-816): grava as chaves enviadas e
 * confere o contraste dos três pares com os valores EFETIVOS, como
 * MailTemplate::headerBg/headerText/linkColor (vazio = a cor da marca e o
 * texto calculado).
 */
export async function gravarLayout(
  db: Db,
  config: Config,
  tabela: string,
  entrada: Administracao.GravacaoLayoutEmail,
): Promise<Administracao.ResultadoLayoutEmail> {
  const valores = normalizarLayout(entrada);
  for (const [c, v] of Object.entries(valores)) await gravarConfiguracao(db, `mail.layout.${c}`, v, tabela);
  const ctx = await contextoDaCasca(db, config);
  const fundoCabecalho = ctx.cfg.header_bg.trim() !== '' ? ctx.cfg.header_bg.trim() : ctx.primaria;
  const efetivo: Record<string, string> = {
    header_bg: fundoCabecalho,
    header_text: ctx.cfg.header_text !== '' ? ctx.cfg.header_text : corDeTexto(fundoCabecalho),
    link_color: ctx.cfg.link_color.trim() !== '' ? ctx.cfg.link_color.trim() : ctx.primaria,
    text_color: ctx.cfg.text_color,
    card_bg: ctx.cfg.card_bg,
  };
  const baixos: string[] = [];
  for (const p of A.PARES_CONTRASTE_CASCA) {
    const r = relatorioDeContraste(efetivo[p.texto] ?? '', efetivo[p.fundo] ?? '');
    if (!r.ok) baixos.push(`${p.rotulo} (${r.texto})`);
  }
  return baixos.length === 0
    ? { mensagem: M.layoutSalvo, tipo: 'success' }
    : { mensagem: M.layoutBaixoContraste(baixos.join(', ')), tipo: 'warning' };
}

export async function restaurarLayout(db: Db, tabela: string): Promise<void> {
  await apagarConfiguracoes(db, { prefixo: 'mail.layout.' }, tabela);
}

/**
 * Pré-visualização (C/admin_mail.php:819-850): a casca com os valores do
 * formulário (ou os salvos), sobre o corpo de exemplo. Só o HTML: a rota
 * manda com a CSP de XA23.
 */
export async function previaDoLayout(
  db: Db,
  config: Config,
  entrada: Administracao.GravacaoLayoutEmail | null,
): Promise<string> {
  const ctx = await contextoDaCasca(db, config);
  if (entrada) {
    const novos = normalizarLayout(entrada);
    ctx.cfg = { ...ctx.cfg, ...novos };
  }
  // fid1-03: o "Aplicar este layout" do formulário (ou o salvo) vale também
  // aqui — desligado, o corpo sai cru, como o e-mail de verdade e como o
  // MailTemplate::wrap do PHP ("o que se vê é o que sai").
  const portal = `${config.origem}${config.BASE_PATH}/`;
  const e = (t: string) =>
    t
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  // MailTemplate::sampleBody (N/MailTemplate.php:246-254), com o link do app.
  const corpo =
    '<p>Este é um exemplo de mensagem do portal, com o layout que está configurado agora.</p>' +
    '<p>O corpo de cada e-mail é escrito por quem o envia — comunicado do RH, aviso de documento ' +
    'vencendo, redefinição de senha — e entra aqui dentro. O cabeçalho, as cores e o rodapé vêm ' +
    'desta configuração.</p>' +
    `<ul><li>Um item de lista</li><li>Outro item, com <a href="${e(portal)}">um link</a></li></ul>` +
    '<p>Atenciosamente.</p>';
  return aplicarCasca(
    A.PREVIA_CASCA.assunto,
    corpo,
    { previa: A.PREVIA_CASCA.previa, acao: { rotulo: A.PREVIA_CASCA.botao, url: portal } },
    ctx,
  );
}

/** Lê as chaves mail.layout.* gravadas (para os testes). */
export async function layoutGravado(db: Db): Promise<Map<string, string>> {
  return lerConfiguracoesComPrefixo(db, 'mail.layout.');
}
