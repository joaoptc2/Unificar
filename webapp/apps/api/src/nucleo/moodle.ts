/**
 * Login via Moodle — porte de Core\MoodleAuth e do provisionamento de
 * Core\Auth::provisionFromMoodle, atrás de MOODLE_ENABLED (como
 * moodle.enabled no config.php).
 *
 * Fluxo (Web Services REST do Moodle):
 *  1. POST {url}/login/token.php (username, password, service) → token;
 *  2. core_webservice_get_site_info com o token do usuário → id, nome;
 *  3. (opcional) com MOODLE_ADMIN_TOKEN, core_user_get_users_by_field →
 *     e-mail e nome completos.
 *
 * Fica para a F1: os acessos padrão (moodle.default_access) que o PHP
 * concede ao usuário recém-criado. Eles gravam user_module_access, o RBAC
 * antigo por papéis, e o desenho de "acesso padrão" no modelo de
 * micropermissões (grupo padrão? preset?) é decisão a tomar junto com a
 * administração de grupos no código novo.
 */
import { randomBytes } from 'node:crypto';
import { eq, inArray, or, sql } from 'drizzle-orm';
import { users, type Db } from '@unificar/db';
import { trimPhp } from '@unificar/shared';
import { acessosPadraoDoMoodle, type AcessoPadrao } from './acessosPadrao';
import { adminForaDoAlcance } from './contas';

export interface ConfigMoodle {
  url: string;
  servico: string;
  tokenAdmin: string;
  /** MOODLE_EXTENDED_USERNAME_CHARS: o extendedusernamechars do Moodle está ligado? */
  usuarioEstendido: boolean;
}

/**
 * O usuário como o Moodle o lê antes de autenticar —
 * MoodleAuth::usuarioDoMoodle no PHP. O login/token.php recebe o usuário por
 * required_param(..., PARAM_USERNAME) (core\param::clean_param_value_username)
 * e ainda aplica trim(strtolower()). Com extendedusernamechars desligado (o
 * padrão do Moodle): trim, minúsculas, sem espaços e só [-.@_a-z0-9]. Com ele
 * ligado: só trim e minúsculas. O trim é o do PHP (trimPhp).
 *
 * tentarLogin manda ao Moodle este texto, e não o digitado, e escolhe a chave
 * do limite por ele: com o texto cru, "jsilva!", "j silva" e "jsilva}"
 * entravam no Moodle como "jsilva", mas cada variante era uma chave nova
 * ("login:<variante>"), e o limite de 5 por conta (L4) não valia para quem
 * entra pelo Moodle. '' quando não sobra nada: aí o Moodle nem é consultado.
 */
export function usuarioDoMoodle(login: string, estendido: boolean): string {
  let usuario = trimPhp(login).toLowerCase();
  if (!estendido) usuario = usuario.replaceAll(' ', '').replace(/[^-.@_a-z0-9]/g, '');
  return trimPhp(usuario);
}

export interface UsuarioMoodle {
  id: number;
  username: string;
  fullname: string;
  email: string | null;
}

const TEMPO_LIMITE_MS = 8000;

async function chamar(url: string, campos: Record<string, string | number>): Promise<unknown> {
  try {
    const corpo = new URLSearchParams(
      Object.entries(campos).map(([k, v]): [string, string] => [k, String(v)]),
    );
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: corpo,
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    const texto = await r.text();
    if (texto === '') return null;
    const json = JSON.parse(texto) as unknown;
    // O Moodle devolve {exception, errorcode, message} nos erros de WS.
    if (json && typeof json === 'object' && 'exception' in json) {
      return { error: (json as { message?: string }).message ?? 'Erro no Moodle.' };
    }
    return json;
  } catch {
    return null;
  }
}

function ws(base: string, token: string, funcao: string, params: Record<string, string | number> = {}) {
  return chamar(`${base}/webservice/rest/server.php`, {
    wstoken: token,
    wsfunction: funcao,
    moodlewsrestformat: 'json',
    ...params,
  });
}

export async function autenticarNoMoodle(
  cfg: ConfigMoodle,
  usuario: string,
  senha: string,
): Promise<UsuarioMoodle | null> {
  const base = cfg.url.replace(/\/+$/, '');
  if (base === '') return null;

  const resp = (await chamar(`${base}/login/token.php`, {
    username: usuario,
    password: senha,
    service: cfg.servico,
  })) as { token?: string } | null;
  if (!resp || typeof resp.token !== 'string' || resp.token === '') return null;

  const info = (await ws(base, resp.token, 'core_webservice_get_site_info')) as {
    userid?: number;
    username?: string;
    fullname?: string;
  } | null;
  if (!info || !info.userid) return null;

  const u: UsuarioMoodle = {
    id: Number(info.userid),
    username: String(info.username ?? usuario),
    fullname: String(info.fullname ?? usuario),
    email: null,
  };

  if (cfg.tokenAdmin !== '') {
    const det = (await ws(base, cfg.tokenAdmin, 'core_user_get_users_by_field', {
      field: 'id',
      'values[0]': u.id,
    })) as { email?: string; fullname?: string }[] | null;
    if (Array.isArray(det) && det[0]) {
      u.email = det[0].email ?? null;
      u.fullname = det[0].fullname ?? u.fullname;
    }
  }
  return u;
}

export type LinhaUsuario = typeof users.$inferSelect;

/** Por que o vínculo automático foi recusado (vai para a auditoria, como no PHP). */
export type MotivoRecusaVinculo =
  | 'conta_com_senha_local'
  | 'conta_com_outro_vinculo'
  | 'conta_inativa'
  /** pdf2-04, só em produção: o vínculo de uma conta de administrador é feito no PHP. */
  | 'conta_administradora';

export type ResultadoProvisionamento =
  | {
      ok: true;
      usuario: LinhaUsuario;
      /** Conta criada agora (auditoria 'user.provision_moodle'). */
      criado: boolean;
      /** Conta local já existente vinculada agora (auditoria 'user.moodle_link'). */
      vinculadoAgora: { casouPor: 'login' | 'usuario' | 'email' } | null;
    }
  | {
      ok: false;
      /** Auditoria 'user.moodle_link_refused' (sem senha, token ou e-mail). */
      recusa: { contaId: number; motivo: MotivoRecusaVinculo; casouPor: 'login' | 'usuario' | 'email' };
    };

/**
 * E-mail substituto ("<usuario>@moodle.local", sem token administrativo) que
 * não seja o e-mail NEM o usuário de outra conta: "<prefixo><dominio>", senão
 * "<prefixo>.2<dominio>", ".3"... — Auth::emailSubstituto no PHP. Sem a
 * conferência, o mesmo login casava com duas contas (L5) ou o INSERT estourava
 * o UNIQUE do e-mail.
 */
export async function emailSubstituto(db: Db, prefixo: string, dominio: string): Promise<string> {
  for (let n = 1; n <= 20; n++) {
    const candidato = `${prefixo}${n === 1 ? '' : `.${n}`}${dominio}`;
    const [ocupado] = await db
      .select({ id: users.id })
      .from(users)
      .where(or(eq(users.email, candidato), eq(users.username, candidato)))
      .limit(1);
    if (!ocupado) return candidato;
  }
  return `${prefixo}.${randomBytes(4).toString('hex')}${dominio}`;
}

/**
 * Encontra ou cria a conta local de quem o Moodle autenticou, com as mesmas
 * regras do Auth::provisionFromMoodle corrigido (item L6 de
 * docs/analise-comportamentos-legado.md). Usuário ou e-mail iguais NÃO
 * provam que é a mesma pessoa:
 *  - conta já vinculada (moodle_user_id) → entra;
 *  - sem vínculo, o vínculo automático só vale para conta local SEM senha
 *    própria, sem outro moodle_user_id e ativa; qualquer outra é recusada;
 *  - nenhuma conta com esse usuário/e-mail (cruzado) → cria;
 *  - nome e e-mail vindos do Moodle só em conta sem senha local e ativa, e o
 *    e-mail só quando não é o e-mail nem o usuário de outra conta.
 */
export async function provisionarDoMoodle(
  db: Db,
  m: UsuarioMoodle,
  existente: LinhaUsuario | null,
  tabelaContas = 'users',
  acessosPadrao: readonly AcessoPadrao[] = [],
): Promise<ResultadoProvisionamento> {
  const [porMoodle] = await db.select().from(users).where(eq(users.moodleUserId, m.id)).limit(1);
  let local: LinhaUsuario | null = porMoodle ?? null;
  let vinculadoAgora: { casouPor: 'login' | 'usuario' | 'email' } | null = null;

  if (!local) {
    let casouPor: 'login' | 'usuario' | 'email' = 'login';
    let candidato = existente;
    if (!candidato) {
      const chaves = [...new Set([m.username, m.email ?? ''].filter((v) => v !== ''))];
      if (chaves.length > 0) {
        const [porNome] = await db
          .select()
          .from(users)
          .where(or(inArray(users.username, chaves), inArray(users.email, chaves)))
          .orderBy(sql`(${users.username} = ${m.username}) DESC`, users.id)
          .limit(1);
        candidato = porNome ?? null;
        // A collation do banco ignora maiúsculas, como o === do PHP não ignora:
        // aqui vale a comparação exata, a mesma do PHP.
        casouPor = candidato && candidato.username === m.username ? 'usuario' : 'email';
      }
    }
    if (candidato) {
      const motivo: MotivoRecusaVinculo | null =
        candidato.passwordHash !== null
          ? 'conta_com_senha_local'
          : candidato.moodleUserId !== null && candidato.moodleUserId !== 0
            ? 'conta_com_outro_vinculo'
            : !candidato.active
              ? 'conta_inativa'
              : null;
      if (motivo) return { ok: false, recusa: { contaId: candidato.id, motivo, casouPor } };
      vinculadoAgora = { casouPor };
    }
    local = candidato;
  }

  if (local) {
    // pdf2-04: em produção a visão das contas não alcança administradores
    if (adminForaDoAlcance(tabelaContas, local)) {
      return {
        ok: false,
        recusa: {
          contaId: local.id,
          motivo: 'conta_administradora',
          casouPor: vinculadoAgora?.casouPor ?? 'login',
        },
      };
    }
    let novoEmail = m.email ?? '';
    if (novoEmail !== '') {
      const [outra] = await db
        .select({ id: users.id })
        .from(users)
        .where(
          sql`(${users.email} = ${novoEmail} OR ${users.username} = ${novoEmail}) AND ${users.id} <> ${local.id}`,
        )
        .limit(1);
      if (outra) novoEmail = '';
    }
    await db.execute(sql`
      UPDATE ${sql.identifier(tabelaContas)} SET moodle_user_id = ${m.id},
             auth_source = 'moodle',
             name = COALESCE(NULLIF(${m.fullname}, ''), name),
             email = COALESCE(NULLIF(${novoEmail}, ''), email)
       WHERE id = ${local.id} AND password_hash IS NULL AND active = 1`);
    const [atual] = await db.select().from(users).where(eq(users.id, local.id)).limit(1);
    return { ok: true, usuario: atual!, criado: false, vinculadoAgora };
  }

  const email = m.email || (await emailSubstituto(db, m.username, '@moodle.local'));
  // SQL com as colunas nomeadas, e não db.insert(users): o Drizzle lista TODAS
  // as colunas (com DEFAULT nas não informadas), e o usuário do banco do Node
  // só tem INSERT nestas — nunca em is_admin nem nas do 2FA (pdf-06,
  // deploy/vps/mariadb/webapp-privilegios.txt). is_admin fica no padrão (0).
  // Os acessos padrão (DA3, nucleo/acessosPadrao.ts) entram na mesma
  // transação: conta criada sem eles não fica para trás.
  const criar = async (tx: Db): Promise<number> => {
    const [res] = (await tx.execute(sql`
      INSERT INTO users (name, username, email, password_hash, active, auth_source, moodle_user_id)
      VALUES (${m.fullname || m.username}, ${m.username}, ${email}, NULL, 1, 'moodle', ${m.id})`)) as unknown as [
      { insertId: number },
    ];
    await acessosPadraoDoMoodle(tx, res.insertId, acessosPadrao);
    return res.insertId;
  };
  const novoId =
    acessosPadrao.length > 0 ? await db.transaction((tx) => criar(tx as unknown as Db)) : await criar(db);
  const [novo] = await db.select().from(users).where(eq(users.id, novoId)).limit(1);
  return { ok: true, usuario: novo!, criado: true, vinculadoAgora: null };
}
