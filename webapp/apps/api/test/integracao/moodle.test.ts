/**
 * Login via Moodle (MOODLE_ENABLED) contra um Moodle falso em 127.0.0.1 que
 * fala o mesmo protocolo de Web Services REST: token.php, site_info e,
 * com token administrativo, core_user_get_users_by_field.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, users } from '@unificar/db';
import { MENSAGENS_LOGIN } from '../../src/nucleo/autenticacao';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { entrar } from '../apoio/http';

const P = 'tmoodle_';
let amb: AmbienteTeste;
let moodle: Server;
const pedidos: string[] = [];

beforeAll(async () => {
  moodle = createServer((req, res) => {
    let corpo = '';
    req.on('data', (c: Buffer) => (corpo += c.toString()));
    req.on('end', () => {
      const p = new URLSearchParams(corpo);
      pedidos.push(`${req.url} ${p.get('wsfunction') ?? ''}`);
      res.setHeader('content-type', 'application/json');
      if (req.url === '/login/token.php') {
        const ok = p.get('username') === `${P}aluno` && p.get('password') === 'senha-do-moodle';
        res.end(JSON.stringify(ok ? { token: 'tok-usuario' } : { error: 'Invalid login' }));
      } else if (p.get('wsfunction') === 'core_webservice_get_site_info') {
        res.end(JSON.stringify({ userid: 9001, username: `${P}aluno`, fullname: 'Aluno do Moodle' }));
      } else if (p.get('wsfunction') === 'core_user_get_users_by_field' && p.get('wstoken') === 'tok-admin') {
        res.end(JSON.stringify([{ email: `${P}aluno@ead.org`, fullname: 'Aluno Completo da Silva' }]));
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

  it('usuário local com senha local não consulta o Moodle', async () => {
    await criarUsuario(amb.deps.banco.db, { username: `${P}local`, senha: 'Senha@Local1' });
    pedidos.length = 0;
    expect((await entrar(amb.app, `${P}local`, 'Senha@Local1')).res.statusCode).toBe(200);
    expect(pedidos).toEqual([]);
  });
});
