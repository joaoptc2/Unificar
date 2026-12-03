/**
 * Fixtures de usuários e grupos no banco de testes. Tudo o que é criado aqui
 * leva o prefixo informado, e limparFixtures() apaga só isso — o admin do
 * banco-local e o que outros testes criaram ficam intactos.
 */
import { sql } from 'drizzle-orm';
import { permissionGrants, userGroupMembers, userGroups, users, type Db } from '@unificar/db';
import { gerarHashSenha } from '../../src/nucleo/senhas';

export interface OpcoesUsuario {
  username: string;
  senha?: string;
  hash?: string | null;
  email?: string;
  nome?: string;
  admin?: boolean;
  ativo?: boolean;
  trocarSenha?: boolean;
  segredo2fa?: string | null;
}

export async function criarUsuario(db: Db, o: OpcoesUsuario): Promise<number> {
  const hash = o.hash !== undefined ? o.hash : o.senha ? await gerarHashSenha(o.senha) : null;
  const [r] = await db.insert(users).values({
    name: o.nome ?? `Pessoa ${o.username}`,
    username: o.username,
    email: o.email ?? `${o.username}@teste.local`,
    passwordHash: hash,
    isAdmin: o.admin ?? false,
    active: o.ativo ?? true,
    forcePasswordChange: o.trocarSenha ?? false,
    twoFactorSecret: o.segredo2fa ?? null,
    twoFactorEnabled: Boolean(o.segredo2fa),
  });
  return r.insertId;
}

export async function criarGrupo(db: Db, nome: string): Promise<number> {
  const [r] = await db.insert(userGroups).values({ name: nome });
  return r.insertId;
}

export async function adicionarAoGrupo(db: Db, grupo: number, usuario: number): Promise<void> {
  await db.insert(userGroupMembers).values({ groupId: grupo, userId: usuario });
}

export async function conceder(
  db: Db,
  tipo: 'user' | 'group',
  id: number,
  modulo: string,
  chaves: readonly string[],
  permitido = true,
): Promise<void> {
  if (chaves.length === 0) return;
  await db.insert(permissionGrants).values(
    chaves.map((k) => ({
      subjectType: tipo,
      subjectId: id,
      moduleSlug: modulo,
      permKey: k,
      allowed: permitido,
    })),
  );
}

export async function limparFixtures(db: Db, prefixo: string): Promise<void> {
  const like = `${prefixo}%`;
  await db.execute(sql`
    DELETE g FROM permission_grants g JOIN users u ON g.subject_type = 'user' AND g.subject_id = u.id
     WHERE u.username LIKE ${like}`);
  await db.execute(sql`
    DELETE g FROM permission_grants g JOIN user_groups ug ON g.subject_type = 'group' AND g.subject_id = ug.id
     WHERE ug.name LIKE ${like}`);
  await db.execute(
    sql`DELETE FROM audit_log WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${like})`,
  );
  await db.execute(sql`DELETE FROM user_groups WHERE name LIKE ${like}`);
  await db.execute(sql`DELETE FROM users WHERE username LIKE ${like}`);
}
