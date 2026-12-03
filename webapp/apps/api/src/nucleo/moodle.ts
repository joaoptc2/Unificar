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
import { eq, or, sql } from 'drizzle-orm';
import { users, type Db } from '@unificar/db';

export interface ConfigMoodle {
  url: string;
  servico: string;
  tokenAdmin: string;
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

/**
 * Cria ou atualiza o usuário local a partir do Moodle, com as mesmas regras
 * do PHP: casa por moodle_user_id, depois pelo usuário já encontrado no
 * login, depois por username/e-mail. Devolve a linha atualizada e se ela
 * foi criada agora (para a auditoria 'user.provision_moodle').
 */
export async function provisionarDoMoodle(
  db: Db,
  m: UsuarioMoodle,
  existente: LinhaUsuario | null,
): Promise<{ usuario: LinhaUsuario; criado: boolean }> {
  const [porMoodle] = await db.select().from(users).where(eq(users.moodleUserId, m.id)).limit(1);
  let local = porMoodle ?? existente;
  if (!local) {
    const [porNome] = await db
      .select()
      .from(users)
      .where(or(eq(users.username, m.username), eq(users.email, m.email ?? '')))
      .limit(1);
    local = porNome ?? null;
  }

  if (local) {
    await db.execute(sql`
      UPDATE users SET moodle_user_id = ${m.id},
             auth_source = IF(password_hash IS NULL, 'moodle', auth_source),
             name = COALESCE(NULLIF(${m.fullname}, ''), name),
             email = COALESCE(NULLIF(${m.email ?? ''}, ''), email)
       WHERE id = ${local.id}`);
    const [atual] = await db.select().from(users).where(eq(users.id, local.id)).limit(1);
    return { usuario: atual!, criado: false };
  }

  const email = m.email ?? `${m.username}@moodle.local`;
  const [res] = await db.insert(users).values({
    name: m.fullname || m.username,
    username: m.username,
    email,
    passwordHash: null,
    isAdmin: false,
    active: true,
    authSource: 'moodle',
    moodleUserId: m.id,
  });
  const [novo] = await db.select().from(users).where(eq(users.id, res.insertId)).limit(1);
  return { usuario: novo!, criado: true };
}
