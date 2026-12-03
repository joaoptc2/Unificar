/**
 * Login fiel ao Core\Auth::attempt, via fastify.inject contra
 * unificar_webapp_test + Redis: identificadores aceitos, recusas, limite de
 * tentativas (mesma tabela e mesmas chaves do PHP), auditoria e anti-fixation.
 */
import { and, desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, loginAttempts, users } from '@unificar/db';
import { MENSAGENS_LOGIN } from '../../src/nucleo/autenticacao';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, entrar } from '../apoio/http';
import { consultarPhp } from '../apoio/php';

const P = 'tlogin_';
const SENHA = 'Senha@Forte1';
let amb: AmbienteTeste;
let ids: Record<string, number> = {};

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  // Hash gerado pelo password_hash do PHP: o login novo lê o que o PHP grava.
  const [hashPhp] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]);
  ids = {
    maria: await criarUsuario(db, { username: `${P}maria`, email: `${P}maria@hospital.org`, hash: hashPhp! }),
    cpf: await criarUsuario(db, {
      username: '98765432100',
      email: `${P}cpf@hospital.org`,
      hash: hashPhp!,
      nome: `${P}cpf`,
    }),
    inativo: await criarUsuario(db, { username: `${P}inativo`, hash: hashPhp!, ativo: false }),
    primeiro: await criarUsuario(db, { username: `${P}primeiro`, hash: hashPhp!, trocarSenha: true }),
    soMoodle: await criarUsuario(db, { username: `${P}moodle`, hash: null }),
  };
});

afterAll(async () => {
  const db = amb.deps.banco.db;
  await db.execute(
    sql`DELETE FROM audit_log WHERE user_id IN (SELECT id FROM users WHERE username = '98765432100')`,
  );
  await db.delete(users).where(eq(users.username, '98765432100'));
  await limparFixtures(db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
});

beforeEach(async () => {
  await limparTentativas(amb.deps);
});

const ip = (n: number) => ({ 'x-forwarded-for': `203.0.113.${n}` });

describe('identificadores aceitos (e-mail OU usuário OU CPF)', () => {
  it('entra por usuário, por e-mail (sem distinção de maiúsculas) e por CPF pontuado', async () => {
    for (const login of [`${P}maria`, `${P}MARIA@Hospital.org`, '987.654.321-00', ' 98765432100 ']) {
      const { res, sessao } = await entrar(amb.app, login, SENHA);
      expect(res.statusCode, login).toBe(200);
      expect(res.json()).toMatchObject({ etapa: 'ok', trocarSenha: false });
      expect(sessao).not.toBeNull();
    }
  });
});

describe('recusas com as mensagens do PHP', () => {
  it('campos vazios: 400, sem contar tentativa', async () => {
    const { res } = await entrar(amb.app, '   ', SENHA);
    expect(res.statusCode).toBe(400);
    expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.vazio);
    const [{ n }] = (await amb.deps.banco.db.select({ n: sql<number>`COUNT(*)` }).from(loginAttempts)) as [
      { n: number },
    ];
    expect(Number(n)).toBe(0);
  });

  it('senha errada e usuário inexistente: "Credenciais inválidas."', async () => {
    for (const [l, s] of [
      [`${P}maria`, 'errada'],
      [`${P}ninguem`, SENHA],
      [`${P}moodle`, 'qualquer'],
    ]) {
      const { res } = await entrar(amb.app, l!, s!, ip(1));
      expect(res.statusCode).toBe(401);
      expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.invalidas);
    }
  });

  it('usuário inativo com a senha certa: recusa e conta a falha', async () => {
    const { res } = await entrar(amb.app, `${P}inativo`, SENHA);
    expect(res.statusCode).toBe(401);
    expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.desativado);
    const linhas = await amb.deps.banco.db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.identifier, `${P}inativo`));
    expect(linhas.map((l) => l.success)).toEqual([false]);
  });
});

describe('limite de tentativas (login_attempts, igual ao PHP)', () => {
  it('5 falhas na conta bloqueiam a conta, de qualquer IP — inclusive com a senha certa', async () => {
    for (let i = 0; i < 5; i++) await entrar(amb.app, `${P}maria`, 'errada', ip(10 + i));
    const { res } = await entrar(amb.app, `${P}maria`, SENHA, ip(99));
    expect(res.statusCode).toBe(429);
    expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.bloqueado);
  });

  it('5 falhas do mesmo IP bloqueiam o IP para qualquer conta', async () => {
    for (let i = 0; i < 5; i++) await entrar(amb.app, `${P}conta${i}`, 'errada', ip(50));
    const { res } = await entrar(amb.app, `${P}maria`, SENHA, ip(50));
    expect(res.statusCode).toBe(429);
    // outro IP entra normalmente
    expect((await entrar(amb.app, `${P}maria`, SENHA, ip(51))).res.statusCode).toBe(200);
  });

  it('grava duas linhas por tentativa (identificador normalizado e IP) e o sucesso apaga as duas', async () => {
    const db = amb.deps.banco.db;
    await entrar(amb.app, '987.654.321-00', 'errada', ip(60));
    const antes = await db.select().from(loginAttempts);
    expect(antes.map((l) => l.identifier).sort()).toEqual(['203.0.113.60', '98765432100']);
    await entrar(amb.app, '98765432100', SENHA, ip(60));
    expect(await db.select().from(loginAttempts)).toEqual([]);
  });

  it('conta de primeiro acesso: teto estrito de 3 falhas', async () => {
    for (let i = 0; i < 3; i++) {
      const { res } = await entrar(amb.app, `${P}primeiro`, 'errada', ip(70 + i));
      expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.invalidas);
    }
    const { res } = await entrar(amb.app, `${P}primeiro`, SENHA, ip(80));
    expect(res.statusCode).toBe(429);
    expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.primeiroAcesso);
  });

  it('o limite é compartilhado com o PHP: falhas gravadas por ele contam aqui', async () => {
    // O PHP grava assim (RateLimit::record): uma linha para o login e outra para o IP.
    const db = amb.deps.banco.db;
    for (let i = 0; i < 5; i++) {
      await db.insert(loginAttempts).values({ identifier: `${P}maria`, success: false });
    }
    expect((await entrar(amb.app, `${P}maria`, SENHA, ip(90))).res.statusCode).toBe(429);
  });
});

describe('efeitos do login (Auth::establish)', () => {
  it("grava 'login' em audit_log no formato do PHP e atualiza last_login_at", async () => {
    const db = amb.deps.banco.db;
    await db.update(users).set({ lastLoginAt: null }).where(eq(users.id, ids.maria!));
    const { res } = await entrar(amb.app, `${P}maria`, SENHA, ip(33));
    expect(res.statusCode).toBe(200);
    const [linha] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.userId, ids.maria!), eq(auditLog.action, 'login')))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(linha).toMatchObject({
      userId: ids.maria,
      module: null,
      action: 'login',
      entity: 'users',
      entityId: String(ids.maria),
      details: null,
      ipAddress: '203.0.113.33',
    });
    const [u] = await db.select({ l: users.lastLoginAt }).from(users).where(eq(users.id, ids.maria!));
    expect(u!.l).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it('sempre nasce uma sessão nova (anti-fixation) e a anterior morre', async () => {
    const primeira = await entrar(amb.app, `${P}maria`, SENHA);
    const segunda = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/login`,
      payload: { login: `${P}maria`, senha: SENHA },
      cookies: { unificar_sessao: primeira.sessao!.cookie },
    });
    const nova = segunda.cookies.find((c) => c.name === 'unificar_sessao' && c.value !== '')!.value;
    expect(nova).not.toBe(primeira.sessao!.cookie);
    const velha = await amb.app.inject({
      method: 'GET',
      url: `${API}/auth/me`,
      cookies: { unificar_sessao: primeira.sessao!.cookie },
    });
    expect(velha.statusCode).toBe(401);
  });

  it('o cookie é HttpOnly, SameSite=Lax, Path=/ e sem Max-Age (cookie de sessão)', async () => {
    const { res } = await entrar(amb.app, `${P}maria`, SENHA);
    const c = res.cookies.find((x) => x.name === 'unificar_sessao')!;
    expect(c).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(c.maxAge).toBeUndefined();
  });
});

describe('login CSRF (sem sessão: checagem de origem)', () => {
  it('recusa login vindo de outro site', async () => {
    const cruzado = await entrar(amb.app, `${P}maria`, SENHA, { 'sec-fetch-site': 'cross-site' });
    expect(cruzado.res.statusCode).toBe(403);
    const outraOrigem = await entrar(amb.app, `${P}maria`, SENHA, { origin: 'https://malicioso.example' });
    expect(outraOrigem.res.statusCode).toBe(403);
    const mesma = await entrar(amb.app, `${P}maria`, SENHA, {
      origin: 'http://localhost:5173',
      'sec-fetch-site': 'same-origin',
    });
    expect(mesma.res.statusCode).toBe(200);
  });

  it('não aceita formulário (só JSON)', async () => {
    const res = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/login`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: `login=${P}maria&senha=${SENHA}`,
    });
    expect(res.statusCode).toBe(415);
  });
});
