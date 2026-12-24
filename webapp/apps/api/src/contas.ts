/**
 * Comando das contas de administrador (decisão DA2 de
 * docs/porte-administracao.md, padrão a confirmar pelo dono; AD114).
 *
 * Em produção a visão de contas do Node não alcança administradores
 * (unificar_webapp_contas, is_admin = 0): a senha, o 2FA, os dados, o papel
 * e a ativação de um administrador são alterados aqui, pelo operador, no
 * servidor, com uma conta do MariaDB que o Node não tem (CONTAS_DB_USER e
 * CONTAS_DB_PASSWORD de /etc/unificar/contas.env, root 0600). Instalado como
 * `unificar-contas`.
 *
 *   node dist/contas.js listar-admins
 *   node dist/contas.js senha <usuario>          # lê a senha do terminal, duas vezes
 *   node dist/contas.js 2fa-desligar <usuario>
 *   node dist/contas.js 2fa-ligar <usuario>      # mostra a chave e a URI; confere um código
 *   node dist/contas.js promover <usuario>
 *   node dist/contas.js rebaixar <usuario>       # recusa o último administrador ativo
 *   node dist/contas.js ativar <usuario>
 *   node dist/contas.js desativar <usuario>      # recusa o último administrador ativo
 *   node dist/contas.js dados <usuario> [--nome=X] [--telefone=X] [--email=X] [--usuario=X]
 *
 * A senha nunca vem de argumento (ficaria no histórico e no ps). Cada ação
 * audita com user_id nulo, IP vazio, módulo admin e "origem":
 * "linha_de_comando" (só nomes de campo); a saída só traz ids e contagens —
 * nunca nome, e-mail ou telefone. As sessões da conta caem no Redis quando a
 * senha muda, a conta é desativada ou rebaixada.
 *
 * Códigos de saída: 0 ok, 1 falha, 2 uso inválido, 3 recusada.
 */
import { createInterface } from 'node:readline';
import { sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { criarBanco, type Banco, type Db } from '@unificar/db';
import { Administracao, problemaNaNovaSenha, trimPhp } from '@unificar/shared';
import { jsonComoPhp } from './nucleo/auditoria';
import {
  atualizarConta,
  gravadorPrivilegiado,
  invalidarPedidosDeRedefinicao,
  type ColunaConta,
} from './nucleo/contas';
import { ehEmail } from './nucleo/email/enderecos';
import { nomeDaMarca } from './nucleo/marca';
import { gerarHashSenha } from './nucleo/senhas';
import { gerarSegredoTotp, passoDoCodigo } from './nucleo/totp';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;
export const SAIDA_CONTAS = { ok: 0, falha: 1, uso: 2, recusada: 3 } as const;
const USO =
  'uso: node dist/contas.js listar-admins | senha <usuario> | 2fa-desligar <usuario> | 2fa-ligar <usuario> | ' +
  'promover <usuario> | rebaixar <usuario> | ativar <usuario> | desativar <usuario> | ' +
  'dados <usuario> [--nome=X] [--telefone=X] [--email=X] [--usuario=X]';

const Ambiente = z.object({
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_SOCKET: z.string().optional(),
  DB_NAME: z.string().regex(/^[A-Za-z0-9_]{1,64}$/),
  CONTAS_DB_USER: z.string().default(''),
  CONTAS_DB_PASSWORD: z.string().default(''),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
  REDIS_PREFIX: z.string().default('unificar:'),
  APP_NAME: z.string().default('Portal Corporativo'),
});

/** Lê linhas do terminal (sem eco quando é um TTY) ou do stdin canalizado (os testes). */
export interface Entrada {
  linha(pergunta: string, sigilosa: boolean): Promise<string>;
  fechar(): void;
}

export function entradaDoTerminal(): Entrada {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: process.stdin.isTTY === true,
  });
  const fila: string[] = [];
  const esperando: ((l: string) => void)[] = [];
  rl.on('line', (l) => {
    const w = esperando.shift();
    if (w) w(l);
    else fila.push(l);
  });
  let mudo = false;
  const escrever = (rl as unknown as { _writeToOutput?: (s: string) => void })._writeToOutput;
  (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
    if (mudo && !s.endsWith('\n') && !s.startsWith('\r')) return;
    escrever?.call(rl, s);
  };
  return {
    linha(pergunta, sigilosa) {
      process.stdout.write(pergunta);
      mudo = sigilosa && process.stdin.isTTY === true;
      return new Promise((ok) => {
        const pronto = (l: string) => {
          mudo = false;
          if (sigilosa && process.stdin.isTTY) process.stdout.write('\n');
          ok(l);
        };
        const ja = fila.shift();
        if (ja !== undefined) pronto(ja);
        else esperando.push(pronto);
      });
    },
    fechar: () => rl.close(),
  };
}

interface Conta {
  id: number;
  is_admin: number;
  active: number;
  two_factor_enabled: number;
  email: string;
  username: string;
  name: string;
}

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

async function contaPeloUsuario(db: Db, usuario: string): Promise<Conta | null> {
  const [c] = linhas<Conta>(
    await db.execute(sql`
      SELECT id, is_admin, active, two_factor_enabled, email, username, name FROM users
       WHERE username = ${usuario} LIMIT 1`),
  );
  return c ?? null;
}

async function adminsAtivos(db: Db): Promise<number> {
  const [r] = linhas<{ n: number }>(
    await db.execute(sql`SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND active = 1`),
  );
  return Number(r?.n ?? 0);
}

async function auditar(db: Db, acao: string, id: number, detalhes: Record<string, unknown>): Promise<void> {
  await db.execute(sql`
    INSERT INTO audit_log (user_id, module, action, entity, entity_id, details, ip_address)
    VALUES (NULL, 'admin', ${acao}, 'users', ${String(id)}, ${jsonComoPhp({ ...detalhes, origem: 'linha_de_comando' })}, '')`);
}

/** Derruba as sessões da conta no Redis (as chaves do ArmazemSessoes, sob o REDIS_PREFIX). */
async function derrubarSessoes(redis: Redis, id: number): Promise<number> {
  const conjunto = `user:${id}:sessions`;
  const hashes = await redis.smembers(conjunto);
  const m = redis.multi();
  for (const h of hashes) m.del(`sess:${h}`);
  m.del(conjunto);
  await m.exec();
  return hashes.length;
}

export interface DependenciasContas {
  db: Db;
  redis: Redis;
  appName: string;
  entrada: Entrada;
  saida: (l: string) => void;
}

/** Executa um subcomando já com as conexões abertas (os testes chamam direto). */
export async function executarSubcomando(d: DependenciasContas, argumentos: string[]): Promise<number> {
  const [sub, usuarioCru, ...resto] = argumentos;
  const { db, saida } = d;
  const g = gravadorPrivilegiado();
  if (sub === 'listar-admins') {
    const admins = linhas<{ id: number; active: number; two_factor_enabled: number }>(
      await db.execute(sql`SELECT id, active, two_factor_enabled FROM users WHERE is_admin = 1 ORDER BY id`),
    );
    for (const a of admins) saida(`id=${a.id} ativo=${a.active ? 1 : 0} 2fa=${a.two_factor_enabled ? 1 : 0}`);
    saida(`total=${admins.length}`);
    return SAIDA_CONTAS.ok;
  }
  const subcomandos = [
    'senha',
    '2fa-desligar',
    '2fa-ligar',
    'promover',
    'rebaixar',
    'ativar',
    'desativar',
    'dados',
  ];
  if (!sub || !subcomandos.includes(sub) || !usuarioCru || (sub !== 'dados' && resto.length > 0)) {
    saida(USO);
    return SAIDA_CONTAS.uso;
  }
  const conta = await contaPeloUsuario(db, usuarioCru);
  if (!conta) {
    saida('recusada: conta não encontrada');
    return SAIDA_CONTAS.recusada;
  }
  const id = Number(conta.id);
  const ultimo = async () =>
    Number(conta.is_admin) === 1 && Number(conta.active) === 1 && (await adminsAtivos(db)) <= 1;

  switch (sub) {
    case 'senha': {
      const s1 = await d.entrada.linha('Nova senha: ', true);
      const s2 = await d.entrada.linha('Confirme a nova senha: ', true);
      const problema = problemaNaNovaSenha(s1, s2);
      if (problema) {
        saida(`recusada: ${problema}`);
        return SAIDA_CONTAS.recusada;
      }
      await atualizarConta(db, g, id, {
        campos: { password_hash: await gerarHashSenha(s1), force_password_change: 0 },
        marcarEpoca: true,
      });
      await invalidarPedidosDeRedefinicao(db, id);
      await auditar(db, 'password.reset', id, {});
      saida(`ok: senha da conta id=${id} trocada; sessões derrubadas=${await derrubarSessoes(d.redis, id)}`);
      return SAIDA_CONTAS.ok;
    }
    case '2fa-desligar': {
      await atualizarConta(db, g, id, { campos: { two_factor_secret: null, two_factor_enabled: 0 } });
      await auditar(db, '2fa.disable', id, {});
      saida(`ok: 2FA da conta id=${id} desligado`);
      return SAIDA_CONTAS.ok;
    }
    case '2fa-ligar': {
      const segredo = gerarSegredoTotp(A.BYTES_SEGREDO_2FA);
      const emissor = await nomeDaMarca(db, d.appName, null);
      saida(`chave: ${segredo}`);
      // seg1-05: o rótulo da conta no aplicativo é o id — nada de e-mail ou
      // usuário na saída do comando (só ids e contagens).
      saida(`uri: ${A.uriOtpauth(segredo, `conta-${id}`, emissor)}`);
      const codigo = await d.entrada.linha('Código gerado pelo aplicativo: ', false);
      if (passoDoCodigo(segredo, codigo, Date.now()) === null) {
        saida(`recusada: ${M.doisFatoresNaoAtivado}`);
        return SAIDA_CONTAS.recusada;
      }
      // DA6: em claro, como o PHP lê (ADR 0002).
      await atualizarConta(db, g, id, { campos: { two_factor_secret: segredo, two_factor_enabled: 1 } });
      await auditar(db, '2fa.enable', id, {});
      saida(`ok: 2FA da conta id=${id} ligado`);
      return SAIDA_CONTAS.ok;
    }
    case 'promover':
    case 'rebaixar': {
      const para = sub === 'promover' ? 1 : 0;
      if (para === 0 && (await ultimo())) {
        saida(`recusada: ${M.ultimoAdministrador}`);
        return SAIDA_CONTAS.recusada;
      }
      await atualizarConta(db, g, id, { campos: { is_admin: para } });
      await auditar(db, 'user.update', id, {
        campos: ['is_admin'],
        admin: { de: Number(conta.is_admin), para },
      });
      const sessoes = para === 0 ? await derrubarSessoes(d.redis, id) : 0;
      saida(`ok: conta id=${id} ${para ? 'promovida' : 'rebaixada'}; sessões derrubadas=${sessoes}`);
      return SAIDA_CONTAS.ok;
    }
    case 'ativar':
    case 'desativar': {
      const ativo = sub === 'ativar' ? 1 : 0;
      if (ativo === 0 && (await ultimo())) {
        saida(`recusada: ${M.ultimoAdministrador}`);
        return SAIDA_CONTAS.recusada;
      }
      await atualizarConta(db, g, id, { campos: { active: ativo } });
      await invalidarPedidosDeRedefinicao(db, id);
      await auditar(db, ativo ? 'user.update' : 'user.deactivate', id, { campos: ['active'] });
      const sessoes = ativo === 0 ? await derrubarSessoes(d.redis, id) : 0;
      saida(`ok: conta id=${id} ${ativo ? 'ativada' : 'desativada'}; sessões derrubadas=${sessoes}`);
      return SAIDA_CONTAS.ok;
    }
    case 'dados': {
      const valores: Partial<Record<'nome' | 'telefone' | 'email' | 'usuario', string>> = {};
      for (const r of resto) {
        const m = /^--(nome|telefone|email|usuario)=(.*)$/s.exec(r);
        if (!m) {
          saida(USO);
          return SAIDA_CONTAS.uso;
        }
        valores[m[1] as keyof typeof valores] = trimPhp(m[2]!);
      }
      const campos = {
        nome: valores.nome ?? conta.name,
        usuario: valores.usuario ?? conta.username,
        email: valores.email ?? conta.email,
      };
      const p1 = A.problemaAntesDaDuplicidade(campos);
      if (p1) {
        saida(`recusada: ${p1}`);
        return SAIDA_CONTAS.recusada;
      }
      const [dupe] = linhas<{ id: number }>(
        await db.execute(sql`
          SELECT id FROM users WHERE (username IN (${campos.usuario}, ${campos.email}) OR email IN (${campos.email}, ${campos.usuario}))
             AND id <> ${id} LIMIT 1`),
      );
      if (dupe) {
        saida(`recusada: ${M.usuarioDuplicado}`);
        return SAIDA_CONTAS.recusada;
      }
      const p2 = A.problemaDepoisDaDuplicidade(
        { ...campos, senha: '', ativo: true, admin: Boolean(conta.is_admin) },
        { novo: false, propriaConta: false, eraAdmin: Boolean(conta.is_admin), ehEmail },
      );
      const p3 = valores.telefone !== undefined ? A.problemaNoPerfil(campos.nome, valores.telefone) : null;
      if (p2 || p3) {
        saida(`recusada: ${p2 ?? p3}`);
        return SAIDA_CONTAS.recusada;
      }
      const mudar: Partial<Record<ColunaConta, string>> = {};
      if (valores.nome !== undefined) mudar.name = campos.nome;
      if (valores.usuario !== undefined) mudar.username = campos.usuario;
      if (valores.email !== undefined) mudar.email = campos.email;
      if (valores.telefone !== undefined) mudar.phone = valores.telefone;
      if (Object.keys(mudar).length === 0) {
        saida(USO);
        return SAIDA_CONTAS.uso;
      }
      await atualizarConta(db, g, id, { campos: mudar });
      if (mudar.email !== undefined && mudar.email !== conta.email)
        await invalidarPedidosDeRedefinicao(db, id);
      await auditar(db, 'user.update', id, { campos: Object.keys(mudar) });
      saida(`ok: conta id=${id} atualizada (${Object.keys(mudar).length} campo(s))`);
      return SAIDA_CONTAS.ok;
    }
  }
  saida(USO);
  return SAIDA_CONTAS.uso;
}

export async function principal(argumentos: string[], env = process.env): Promise<number> {
  const saida = (l: string) => process.stdout.write(`${l}\n`);
  if (argumentos.length === 0) {
    saida(USO);
    return SAIDA_CONTAS.uso;
  }
  const amb = Ambiente.safeParse(env);
  if (!amb.success) {
    saida('configuração inválida: confira DB_NAME e DB_SOCKET/DB_HOST no webapp.env');
    return SAIDA_CONTAS.uso;
  }
  const a = amb.data;
  if (a.CONTAS_DB_USER === '') {
    saida('recusada: sem a conta das contas de administrador (CONTAS_DB_USER em /etc/unificar/contas.env)');
    return SAIDA_CONTAS.recusada;
  }
  const banco: Banco = criarBanco({
    ...(a.DB_SOCKET ? { socketPath: a.DB_SOCKET } : { host: a.DB_HOST, port: a.DB_PORT }),
    user: a.CONTAS_DB_USER,
    password: a.CONTAS_DB_PASSWORD,
    database: a.DB_NAME,
    connectionLimit: 2,
  });
  const redis = new Redis(a.REDIS_URL, { keyPrefix: a.REDIS_PREFIX, maxRetriesPerRequest: 2 });
  const entrada = entradaDoTerminal();
  try {
    return await executarSubcomando({ db: banco.db, redis, appName: a.APP_NAME, entrada, saida }, argumentos);
  } finally {
    entrada.fechar();
    await Promise.allSettled([banco.encerrar(), redis.quit()]);
  }
}

if (process.argv[1] && /contas\.(js|ts)$/.test(process.argv[1])) {
  principal(process.argv.slice(2)).then(
    (codigo) => process.exit(codigo),
    (e: unknown) => {
      const erro = e as { name?: string; code?: string };
      process.stdout.write(`falha: ${erro.name ?? 'Error'} codigo=${erro.code ?? '-'}\n`);
      process.exit(SAIDA_CONTAS.falha);
    },
  );
}
