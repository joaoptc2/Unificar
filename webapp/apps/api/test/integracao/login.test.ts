/**
 * Login fiel ao Core\Auth::attempt (corrigido em 07/12/2026, itens L1-L10 de
 * docs/analise-comportamentos-legado.md), via fastify.inject contra
 * unificar_webapp_test + Redis: identificadores aceitos, recusas, limite de
 * tentativas (mesma tabela e mesmas chaves do PHP), auditoria e anti-fixation.
 */
import { hash } from '@node-rs/bcrypt';
import { and, desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, loginAttempts, users } from '@unificar/db';
import { MENSAGENS_LOGIN } from '../../src/nucleo/autenticacao';
import { listaDeIpsIsentos } from '../../src/nucleo/ipsIsentos';
import { LimiteLogin } from '../../src/nucleo/limiteLogin';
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
    // L5: o usuário desta conta é o e-mail da conta do CPF (colisão gravada antes da correção)
    colisao: await criarUsuario(db, {
      username: `${P}cpf@hospital.org`,
      email: `${P}outra@hospital.org`,
      senha: 'Outra@Senha1',
    }),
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

  it('usuário inativo com a senha certa: a mesma resposta da senha errada, e conta a falha (L2)', async () => {
    const certa = await entrar(amb.app, `${P}inativo`, SENHA, ip(2));
    const errada = await entrar(amb.app, `${P}inativo`, 'errada', ip(3));
    for (const { res } of [certa, errada]) {
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ erro: 'invalidas', mensagem: MENSAGENS_LOGIN.invalidas });
    }
    const linhas = await amb.deps.banco.db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.identifier, `conta:${ids.inativo}`));
    expect(linhas.map((l) => l.success)).toEqual([false, false]);
  });

  it('":" no login (chaves internas "2fa:", "conta:", "senha:"): recusa sem gravar nada (L9)', async () => {
    for (const l of [`2fa:${ids.maria}`, `conta:${ids.maria}`, `senha:${ids.maria}`]) {
      for (let i = 0; i < 5; i++) {
        const { res } = await entrar(amb.app, l, 'qualquer', ip(4));
        expect(res.statusCode).toBe(401);
        expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.invalidas);
      }
    }
    expect(await amb.deps.banco.db.select().from(loginAttempts)).toEqual([]);
    expect((await entrar(amb.app, `${P}maria`, SENHA, ip(4))).res.statusCode).toBe(200);
  });

  it('dois-pontos Unicode (U+FF1A, U+FE55), que a collation iguala a ":", não caem nas chaves internas (L9)', async () => {
    const db = amb.deps.banco.db;
    // A premissa: em login_attempts (utf8mb4_unicode_ci), "conta：<id>" = "conta:<id>".
    await db.insert(loginAttempts).values({ identifier: 'conta:1', success: false });
    const [{ n }] = (await db
      .select({ n: sql<number>`COUNT(*)` })
      .from(loginAttempts)
      .where(eq(loginAttempts.identifier, 'conta\u{FF1A}1'))) as [{ n: number }];
    expect(Number(n)).toBe(1);
    for (const c of ['\u{FF1A}', '\u{FE55}']) {
      await limparTentativas(amb.deps);
      for (const l of [`conta${c}${ids.maria}`, `2fa${c}${ids.maria}`, `senha${c}${ids.maria}`]) {
        for (let i = 0; i < 5; i++) {
          const { res } = await entrar(amb.app, l, 'qualquer', ip(20 + i));
          expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.invalidas);
        }
      }
      const chaves = new Set(
        (await db.select({ i: loginAttempts.identifier }).from(loginAttempts))
          .map((l) => l.i)
          .filter((i) => !i.startsWith('203.')),
      );
      expect([...chaves].sort()).toEqual(
        [`2fa${c}${ids.maria}`, `conta${c}${ids.maria}`, `senha${c}${ids.maria}`]
          .map((t) => `login:${t}`)
          .sort(),
      );
      // nada contou na conta da Maria: ela entra com a senha certa
      expect((await entrar(amb.app, `${P}maria`, SENHA, ip(29))).res.statusCode).toBe(200);
    }
  });

  it('login longo (até 190) conta pelos 184 primeiros caracteres, sem erro do banco', async () => {
    const longo = `${P}${'x'.repeat(190 - P.length)}`;
    for (let i = 0; i < 5; i++) {
      expect((await entrar(amb.app, longo, 'x', ip(30 + i))).res.statusCode).toBe(401);
    }
    const [linha] = await amb.deps.banco.db
      .select({ i: loginAttempts.identifier })
      .from(loginAttempts)
      .where(sql`${loginAttempts.identifier} LIKE 'login:%'`)
      .limit(1);
    expect(linha!.i).toBe(`login:${longo.slice(0, 184)}`);
    // outro texto com os mesmos 184 primeiros caracteres cai no mesmo contador
    expect((await entrar(amb.app, `${longo.slice(0, 184)}yy`, 'x', ip(39))).res.statusCode).toBe(429);
  });

  it('e-mail de uma conta igual ao usuário de outra: vale o usuário (L5)', async () => {
    const outra = await entrar(amb.app, `${P}cpf@hospital.org`, 'Outra@Senha1', ip(5));
    expect(outra.res.statusCode).toBe(200);
    const [linha] = await amb.deps.banco.db
      .select({ u: auditLog.userId })
      .from(auditLog)
      .where(eq(auditLog.action, 'login'))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(linha!.u).toBe(ids.colisao);
    // a dona do e-mail entra pelo próprio usuário (o CPF)
    expect((await entrar(amb.app, `${P}cpf@hospital.org`, SENHA, ip(6))).res.statusCode).toBe(401);
    expect((await entrar(amb.app, '98765432100', SENHA, ip(6))).res.statusCode).toBe(200);
  });
});

describe('limite de tentativas (login_attempts, igual ao PHP)', () => {
  it('5 falhas na conta bloqueiam a conta, de qualquer IP — inclusive com a senha certa', async () => {
    for (let i = 0; i < 5; i++) await entrar(amb.app, `${P}maria`, 'errada', ip(10 + i));
    const { res } = await entrar(amb.app, `${P}maria`, SENHA, ip(99));
    expect(res.statusCode).toBe(429);
    expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.bloqueado);
  });

  it('e-mail, usuário e maiúsculas contam na MESMA conta: 5 palpites, não 10 (L4)', async () => {
    for (const l of [
      `${P}maria`,
      `${P}MARIA`,
      `${P}maria@hospital.org`,
      `${P}Maria@Hospital.org`,
      `${P}maria`,
    ]) {
      expect((await entrar(amb.app, l, 'errada', ip(40))).res.statusCode).toBe(401);
    }
    const { res } = await entrar(amb.app, `${P}maria@hospital.org`, SENHA, ip(41));
    expect(res.statusCode).toBe(429);
    const chaves = await amb.deps.banco.db
      .select({ i: loginAttempts.identifier })
      .from(loginAttempts)
      .where(sql`${loginAttempts.identifier} NOT LIKE '203.%'`);
    expect([...new Set(chaves.map((c) => c.i))]).toEqual([`conta:${ids.maria}`]);
  });

  it('o IP só bloqueia no teto próprio (LOGIN_MAX_ATTEMPTS_IP = 100): 5 erros no IP do hospital não barram os outros (L8)', async () => {
    for (let i = 0; i < 5; i++) await entrar(amb.app, `${P}conta${i}`, 'errada', ip(50));
    expect((await entrar(amb.app, `${P}maria`, SENHA, ip(50))).res.statusCode).toBe(200);
    // 100 falhas na janela (gravadas pelo PHP ou por aqui) bloqueiam o IP para qualquer conta
    await amb.deps.banco.db
      .insert(loginAttempts)
      .values(Array.from({ length: 95 }, () => ({ identifier: '203.0.113.50', success: false })));
    const { res } = await entrar(amb.app, `${P}maria`, SENHA, ip(50));
    expect(res.statusCode).toBe(429);
    expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.bloqueado);
    // outro IP entra normalmente
    expect((await entrar(amb.app, `${P}maria`, SENHA, ip(51))).res.statusCode).toBe(200);
  });

  it('grava duas linhas por tentativa (conta e IP); o sucesso apaga só as da conta, não as do IP (L3)', async () => {
    const db = amb.deps.banco.db;
    await entrar(amb.app, '987.654.321-00', 'errada', ip(60));
    const antes = await db.select().from(loginAttempts);
    expect(antes.map((l) => l.identifier).sort()).toEqual(['203.0.113.60', `conta:${ids.cpf}`]);
    await entrar(amb.app, '98765432100', SENHA, ip(60));
    const depois = await db.select().from(loginAttempts);
    expect(depois.map((l) => [l.identifier, l.success]).sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual([
      ['203.0.113.60', false],
      ['203.0.113.60', true],
    ]);
  });

  it('IP de LOGIN_IP_EXEMPT fica sem o teto do IP; o limite da conta continua', async () => {
    const db = amb.deps.banco.db;
    const limite = new LimiteLogin(db, {
      maxTentativas: 5,
      janelaMin: 15,
      maxTentativasIp: 5,
      ipsIsentos: listaDeIpsIsentos('203.0.113.0/28, 2001:db8::/32'),
    });
    // cada reserva que não é desfeita é uma falha gravada (chave + IP)
    for (let i = 0; i < 6; i++) {
      expect((await limite.reservar([`x${i}`], '203.0.113.7')).bloqueado).toBe(false);
      expect((await limite.reservar([`x${i}`], '203.0.113.99')).bloqueado).toBe(i >= 5);
    }
    expect((await limite.reservar(['outra'], '203.0.113.7')).bloqueado).toBe(false);
    expect((await limite.reservar(['outra2'], '::ffff:203.0.113.7')).bloqueado).toBe(false);
    expect((await limite.reservar(['outra3'], '203.0.113.99')).bloqueado).toBe(true);
    for (let i = 0; i < 5; i++) {
      expect((await limite.reservar(['conta:1'], '203.0.113.7')).bloqueado).toBe(false);
    }
    expect((await limite.reservar(['conta:1'], '203.0.113.7')).bloqueado).toBe(true);
    // a reserva bloqueada não fica gravada: só as 5 falhas da conta
    const [{ n }] = (await db
      .select({ n: sql<number>`COUNT(*)` })
      .from(loginAttempts)
      .where(sql`${loginAttempts.identifier} = 'conta:1'`)) as [{ n: number }];
    expect(Number(n)).toBe(5);
    expect(() => listaDeIpsIsentos('10.0.0.0/33')).toThrow(/LOGIN_IP_EXEMPT/);
    expect(() => listaDeIpsIsentos('nao-e-ip')).toThrow(/LOGIN_IP_EXEMPT/);
  });

  it('conta de primeiro acesso: teto estrito de 3 falhas, com a MESMA resposta da senha errada (L1)', async () => {
    for (let i = 0; i < 3; i++) {
      const { res } = await entrar(amb.app, `${P}primeiro`, 'errada', ip(70 + i));
      expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.invalidas);
    }
    // a 4ª, mesmo com a senha certa: 401 "Credenciais inválidas.", como a senha errada
    const { res } = await entrar(amb.app, `${P}primeiro`, SENHA, ip(80));
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ erro: 'invalidas', mensagem: MENSAGENS_LOGIN.invalidas });
  });

  it('o limite é compartilhado com o PHP: falhas gravadas por ele contam aqui', async () => {
    // O PHP grava assim (RateLimit::record): uma linha para a conta ('conta:<id>') e outra para o IP.
    const db = amb.deps.banco.db;
    for (let i = 0; i < 5; i++) {
      await db.insert(loginAttempts).values({ identifier: `conta:${ids.maria}`, success: false });
    }
    expect((await entrar(amb.app, `${P}maria`, SENHA, ip(90))).res.statusCode).toBe(429);
  });
});

describe('hash de outro custo (L10)', () => {
  it('o login certo regrava com custo 12 o hash de custo 10, sem mexer em password_changed_at', async () => {
    const db = amb.deps.banco.db;
    // O bcrypt das contas migradas dos sistemas antigos (PASSWORD_DEFAULT = custo 10).
    const [hash10] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA, custo: 10 }]);
    expect(hash10).toMatch(/^\$2y\$10\$/);
    const id = await criarUsuario(db, { username: `${P}legado`, hash: hash10! });
    await db.execute(sql`UPDATE users SET password_changed_at = '2026-01-02 03:04:05' WHERE id = ${id}`);
    const errada = await entrar(amb.app, `${P}legado`, 'errada', ip(100));
    expect(errada.res.statusCode).toBe(401);
    let [u] = await db.select().from(users).where(eq(users.id, id));
    expect(u!.passwordHash).toBe(hash10); // a senha errada não regrava nada
    expect((await entrar(amb.app, `${P}legado`, SENHA, ip(101))).res.statusCode).toBe(200);
    [u] = await db.select().from(users).where(eq(users.id, id));
    expect(u!.passwordHash).toMatch(/^\$2y\$12\$/);
    expect(u!.passwordChangedAt).toBe('2026-01-02 03:04:05');
    // o PHP lê o hash novo (password_verify) e a pessoa continua entrando
    expect(consultarPhp<boolean>([{ tipo: 'passwordVerify', senha: SENHA, hash: u!.passwordHash! }])).toEqual(
      [true],
    );
    expect((await entrar(amb.app, `${P}legado`, SENHA, ip(102))).res.statusCode).toBe(200);
  });

  it('senha com byte NUL não é regravada (o password_hash do PHP recusa NUL), e o login não quebra', async () => {
    const db = amb.deps.banco.db;
    const comNul = 'Senha@Forte1\u0000x';
    const hash10 = await hash(comNul, { cost: 10, version: '2y' });
    const id = await criarUsuario(db, { username: `${P}legado-nul`, hash: hash10 });
    expect((await entrar(amb.app, `${P}legado-nul`, comNul, ip(103))).res.statusCode).toBe(200);
    const [u] = await db.select().from(users).where(eq(users.id, id));
    expect(u!.passwordHash).toBe(hash10);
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
