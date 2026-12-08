/**
 * Login via Moodle (MOODLE_ENABLED) contra um Moodle falso em 127.0.0.1 que
 * fala o mesmo protocolo de Web Services REST: token.php, site_info e,
 * com token administrativo, core_user_get_users_by_field.
 *
 * Inclui o item L6 de docs/analise-comportamentos-legado.md (corrigido no PHP
 * e aqui em 07/12/2026): usuário ou e-mail iguais não vinculam sozinhos uma
 * conta local que tem senha própria, outro vínculo ou está inativa.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { and, desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, loginAttempts, users } from '@unificar/db';
import { MENSAGENS_LOGIN } from '../../src/nucleo/autenticacao';
import { emailSubstituto } from '../../src/nucleo/moodle';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { entrar } from '../apoio/http';

const P = 'tmoodle_';
let amb: AmbienteTeste;
let moodle: Server;
const pedidos: string[] = [];

/** O Moodle falso: usuário → senha, id, nome e e-mail (este só com o token administrativo). */
const CONTAS_MOODLE: Record<string, { senha: string; id: number; nome: string; email: string }> = {
  [`${P}aluno`]: {
    senha: 'senha-do-moodle',
    id: 9001,
    nome: 'Aluno Completo da Silva',
    email: `${P}aluno@ead.org`,
  },
  // L6: o mesmo usuário de uma conta local COM senha (outra pessoa)
  [`${P}joao`]: { senha: 'senha-da-joana', id: 9002, nome: 'Joana do Moodle', email: `${P}joana@ead.org` },
  // L6: e-mail no Moodle igual ao de uma conta local com senha
  [`${P}outro`]: { senha: 'senha-do-outro', id: 9003, nome: 'Outro Nome', email: `${P}vitima@hospital.org` },
  // caminhos legítimos: conta local pré-cadastrada sem senha; já vinculada; vinculada e com senha
  [`${P}precad`]: {
    senha: 'senha-precad',
    id: 9004,
    nome: 'Pre Cadastro Moodle',
    email: `${P}precad@ead.org`,
  },
  [`${P}vinc`]: { senha: 'senha-vinc', id: 9005, nome: 'Vinculado Moodle', email: `${P}vinc@ead.org` },
  [`${P}vsenha`]: {
    senha: 'senha-vsenha',
    id: 9006,
    nome: 'Nome Vindo do Moodle',
    email: `${P}trocado@ead.org`,
  },
  // recusas: sem senha mas vinculada a OUTRO id; sem senha, sem vínculo, inativa
  [`${P}outrovinc`]: { senha: 'senha-ov', id: 9007, nome: 'Outro Vinculo', email: `${P}ov@ead.org` },
  [`${P}inativa`]: { senha: 'senha-inativa', id: 9008, nome: 'Inativa Moodle', email: `${P}inativa@ead.org` },
};

beforeAll(async () => {
  moodle = createServer((req, res) => {
    let corpo = '';
    req.on('data', (c: Buffer) => (corpo += c.toString()));
    req.on('end', () => {
      const p = new URLSearchParams(corpo);
      pedidos.push(`${req.url} ${p.get('wsfunction') ?? ''}`);
      res.setHeader('content-type', 'application/json');
      const porToken = (t: string | null) => (t?.startsWith('tok-u:') ? t.slice(6) : '');
      if (req.url === '/login/token.php') {
        // Como o Moodle lê o usuário (PARAM_USERNAME + trim(strtolower())):
        // minúsculas, sem espaço, só [-.@_a-z0-9]. Ver login-moodle-variantes.test.ts.
        const u = (p.get('username') ?? '')
          .trim()
          .toLowerCase()
          .replaceAll(' ', '')
          .replace(/[^-.@_a-z0-9]/g, '');
        const ok = CONTAS_MOODLE[u]?.senha === p.get('password');
        res.end(JSON.stringify(ok ? { token: `tok-u:${u}` } : { error: 'Invalid login' }));
      } else if (
        p.get('wsfunction') === 'core_webservice_get_site_info' &&
        CONTAS_MOODLE[porToken(p.get('wstoken'))]
      ) {
        const u = porToken(p.get('wstoken'));
        const c = CONTAS_MOODLE[u]!;
        res.end(JSON.stringify({ userid: c.id, username: u, fullname: c.nome }));
      } else if (p.get('wsfunction') === 'core_user_get_users_by_field' && p.get('wstoken') === 'tok-admin') {
        const c = Object.values(CONTAS_MOODLE).find((x) => x.id === Number(p.get('values[0]')));
        res.end(JSON.stringify(c ? [{ email: c.email, fullname: c.nome }] : []));
      } else {
        res.end(JSON.stringify({ exception: 'x', message: 'negado' }));
      }
    });
  });
  await new Promise<void>((ok) => moodle.listen(0, '127.0.0.1', ok));
  const porta = (moodle.address() as AddressInfo).port;
  amb = await montarAmbiente({
    extra: { MOODLE_ENABLED: '1', MOODLE_URL: `http://127.0.0.1:${porta}`, MOODLE_ADMIN_TOKEN: 'tok-admin' },
  });
  await limparFixtures(amb.deps.banco.db, P);
});

afterAll(async () => {
  await limparFixtures(amb.deps.banco.db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
  await new Promise((ok) => moodle.close(ok));
});

beforeEach(async () => {
  await limparTentativas(amb.deps);
});

describe('login via Moodle', () => {
  it('cria o usuário local no primeiro login, audita e abre a sessão', async () => {
    const { res, sessao } = await entrar(amb.app, `${P}aluno`, 'senha-do-moodle');
    expect(res.statusCode).toBe(200);
    expect(sessao).not.toBeNull();
    const [u] = await amb.deps.banco.db
      .select()
      .from(users)
      .where(eq(users.username, `${P}aluno`));
    expect(u).toMatchObject({
      authSource: 'moodle',
      moodleUserId: 9001,
      passwordHash: null,
      email: `${P}aluno@ead.org`,
      name: 'Aluno Completo da Silva',
      isAdmin: false,
    });
    const auditoria = await amb.deps.banco.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'user.provision_moodle'), eq(auditLog.entityId, String(u!.id))));
    expect(auditoria[0]).toMatchObject({
      entity: 'users',
      details: 'Usuário criado via Moodle',
      userId: null,
    });
  });

  it('no segundo login reaproveita o mesmo usuário', async () => {
    await entrar(amb.app, `${P}aluno`, 'senha-do-moodle');
    const linhas = await amb.deps.banco.db.select().from(users).where(eq(users.moodleUserId, 9001));
    expect(linhas).toHaveLength(1);
  });

  it('senha recusada pelo Moodle conta como falha comum', async () => {
    const { res } = await entrar(amb.app, `${P}aluno`, 'errada');
    expect(res.statusCode).toBe(401);
    expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.invalidas);
  });

  it('variantes que o Moodle limpa ("Aluno!", "alu no") vão ao Moodle como o usuário limpo e contam na conta', async () => {
    const [u] = await amb.deps.banco.db.select().from(users).where(eq(users.moodleUserId, 9001));
    pedidos.length = 0;
    for (const v of [`${P}Aluno!`, `${P}alu no`]) {
      expect((await entrar(amb.app, v, 'errada')).res.json().mensagem).toBe(MENSAGENS_LOGIN.invalidas);
    }
    expect(pedidos.filter((x) => x.startsWith('/login/token.php'))).toHaveLength(2);
    const falhas = await amb.deps.banco.db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.identifier, `conta:${u!.id}`));
    expect(falhas.map((f) => f.success)).toEqual([false, false]);
    // e com a senha certa entra na conta já vinculada
    expect((await entrar(amb.app, `${P}ALUNO`, 'senha-do-moodle')).res.statusCode).toBe(200);
  });

  it('usuário local com senha local não consulta o Moodle', async () => {
    await criarUsuario(amb.deps.banco.db, { username: `${P}local`, senha: 'Senha@Local1' });
    pedidos.length = 0;
    expect((await entrar(amb.app, `${P}local`, 'Senha@Local1')).res.statusCode).toBe(200);
    expect(pedidos).toEqual([]);
  });
});

describe('vínculo automático com conta local (L6)', () => {
  const db = () => amb.deps.banco.db;
  const linha = async (id: number) => (await db().select().from(users).where(eq(users.id, id)).limit(1))[0]!;
  const ultimaAuditoria = async (acao: string, id: number) =>
    (
      await db()
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, acao), eq(auditLog.entityId, String(id))))
        .orderBy(desc(auditLog.id))
        .limit(1)
    )[0];
  let ids: Record<string, number> = {};

  beforeAll(async () => {
    ids = {
      joao: await criarUsuario(db(), { username: `${P}joao`, senha: 'Senha@DoJoao1', nome: 'Joao Local' }),
      vitima: await criarUsuario(db(), {
        username: `${P}vitima`,
        email: `${P}vitima@hospital.org`,
        senha: 'Senha@Vitima1',
        nome: 'Vitima Local',
      }),
      precad: await criarUsuario(db(), { username: `${P}precad`, hash: null, nome: 'Pre Cadastro Local' }),
      vinc: await criarUsuario(db(), { username: `${P}vinc.local`, hash: null, nome: 'Vinculado Local' }),
      vsenha: await criarUsuario(db(), {
        username: `${P}vsenha`,
        senha: 'Senha@Local1',
        nome: 'Vinculado Com Senha',
      }),
      outrovinc: await criarUsuario(db(), {
        username: `${P}outrovinc`,
        hash: null,
        nome: 'Outro Vinculo Local',
      }),
      inativa: await criarUsuario(db(), {
        username: `${P}inativa`,
        hash: null,
        nome: 'Inativa Local',
        ativo: false,
      }),
    };
    await db().update(users).set({ moodleUserId: 9005 }).where(eq(users.id, ids.vinc!));
    await db().update(users).set({ moodleUserId: 9006 }).where(eq(users.id, ids.vsenha!));
    await db().update(users).set({ moodleUserId: 7777 }).where(eq(users.id, ids.outrovinc!));
  });

  it('mesmo usuário no Moodle de uma conta local COM senha: recusa, conta intacta, auditoria sem segredo', async () => {
    const antes = await linha(ids.joao!);
    const { res } = await entrar(amb.app, `${P}joao`, 'senha-da-joana');
    expect(res.statusCode).toBe(401);
    expect(res.json().mensagem).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await linha(ids.joao!)).toEqual(antes);
    const a = await ultimaAuditoria('user.moodle_link_refused', ids.joao!);
    expect(a).toMatchObject({ entity: 'users', userId: null });
    expect(JSON.parse(a!.details!)).toEqual({
      moodle_user_id: 9002,
      motivo: 'conta_com_senha_local',
      casou_por: 'login',
    });
    expect(a!.details).not.toMatch(/senha-da-joana|tok-/);
    // a falha conta na conta do João, e ele continua entrando com a senha dele
    const falhas = await db()
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.identifier, `conta:${ids.joao}`));
    expect(falhas.map((f) => f.success)).toEqual([false]);
    expect((await entrar(amb.app, `${P}joao`, 'Senha@DoJoao1')).res.statusCode).toBe(200);
  });

  it('e-mail no Moodle igual ao de uma conta local com senha: recusa e não cria nem altera conta', async () => {
    const antes = await linha(ids.vitima!);
    const { res } = await entrar(amb.app, `${P}outro`, 'senha-do-outro');
    expect(res.statusCode).toBe(401);
    expect(await linha(ids.vitima!)).toEqual(antes);
    expect(
      await db()
        .select()
        .from(users)
        .where(eq(users.username, `${P}outro`)),
    ).toEqual([]);
    const a = await ultimaAuditoria('user.moodle_link_refused', ids.vitima!);
    expect(JSON.parse(a!.details!)).toEqual({
      moodle_user_id: 9003,
      motivo: 'conta_com_senha_local',
      casou_por: 'email',
    });
  });

  it('conta sem senha mas vinculada a OUTRO id do Moodle, ou inativa: recusa sem vincular', async () => {
    expect((await entrar(amb.app, `${P}outrovinc`, 'senha-ov')).res.statusCode).toBe(401);
    expect((await linha(ids.outrovinc!)).moodleUserId).toBe(7777);
    expect(
      JSON.parse((await ultimaAuditoria('user.moodle_link_refused', ids.outrovinc!))!.details!),
    ).toMatchObject({
      motivo: 'conta_com_outro_vinculo',
    });
    const inativa = await entrar(amb.app, `${P}inativa`, 'senha-inativa');
    expect(inativa.res.statusCode).toBe(401);
    expect(inativa.res.json().mensagem).toBe(MENSAGENS_LOGIN.invalidas);
    expect((await linha(ids.inativa!)).moodleUserId).toBeNull();
    expect(
      JSON.parse((await ultimaAuditoria('user.moodle_link_refused', ids.inativa!))!.details!),
    ).toMatchObject({
      motivo: 'conta_inativa',
    });
  });

  it('conta local pré-cadastrada SEM senha e sem vínculo: vincula (auditado) e entra', async () => {
    const { res } = await entrar(amb.app, `${P}precad`, 'senha-precad');
    expect(res.statusCode).toBe(200);
    expect(await linha(ids.precad!)).toMatchObject({
      moodleUserId: 9004,
      authSource: 'moodle',
      name: 'Pre Cadastro Moodle',
      email: `${P}precad@ead.org`,
    });
    expect(JSON.parse((await ultimaAuditoria('user.moodle_link', ids.precad!))!.details!)).toEqual({
      moodle_user_id: 9004,
      casou_por: 'login',
    });
  });

  it('conta já vinculada entra; com senha local, nome e e-mail NÃO são trocados pelo Moodle', async () => {
    expect((await entrar(amb.app, `${P}vinc`, 'senha-vinc')).res.statusCode).toBe(200);
    expect(await linha(ids.vinc!)).toMatchObject({ name: 'Vinculado Moodle', email: `${P}vinc@ead.org` });
    const antes = await linha(ids.vsenha!);
    expect((await entrar(amb.app, `${P}vsenha`, 'senha-vsenha')).res.statusCode).toBe(200);
    const depois = await linha(ids.vsenha!);
    expect({ name: depois.name, email: depois.email }).toEqual({ name: antes.name, email: antes.email });
  });

  it('nenhum segredo do Moodle na auditoria', async () => {
    const [{ n }] = (await db()
      .select({ n: sql<number>`COUNT(*)` })
      .from(auditLog)
      .where(
        sql`${auditLog.action} LIKE 'user.%' AND (${auditLog.details} LIKE '%senha-%' OR ${auditLog.details} LIKE '%tok-%')`,
      )) as [{ n: number }];
    expect(Number(n)).toBe(0);
  });
});

describe('e-mail substituto sem o token administrativo (L5 na origem)', () => {
  it('"<usuario>@moodle.local" já usado como usuário ou e-mail de outra conta: vai o próximo livre', async () => {
    const base = `${P}subst`;
    await criarUsuario(amb.deps.banco.db, {
      username: `${base}@moodle.local`,
      email: `${P}subst-a@hospital.org`,
    });
    await criarUsuario(amb.deps.banco.db, { username: `${P}subst-b`, email: `${base}.2@moodle.local` });
    expect(await emailSubstituto(amb.deps.banco.db, base, '@moodle.local')).toBe(`${base}.3@moodle.local`);
    expect(await emailSubstituto(amb.deps.banco.db, `${P}livre`, '@moodle.local')).toBe(
      `${P}livre@moodle.local`,
    );
  });
});
