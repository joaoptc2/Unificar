/**
 * Conta (docs/porte-administracao.md AD1–AD20, AD118; §7.2):
 *
 *  - recuperação de senha: o mesmo corpo e status com e sem conta, o
 *    trabalho depois da resposta, 429 por IP, silêncio por conta, o link no
 *    formato antigo do APP_URL na fila, nada para conta só do Moodle nem
 *    para e-mail substituto (XA1–XA3); redefinição com token usado,
 *    expirado, de conta inativa; os outros pedidos invalidados; as sessões
 *    derrubadas (XA4); nada de e-mail, token ou senha no log;
 *  - perfil: tetos, auditoria só com nomes de campo, "Meus acessos" (XA5,
 *    XA6);
 *  - 2FA: o segredo amarrado à sessão, a URI do PHP, anti-replay, limite
 *    conf2fa, a marca {"qr":"local"} (XA8);
 *  - conta só do Moodle define a senha local provando a do Moodle (XA7);
 *  - acessos padrão das contas criadas pelo Moodle (DA3).
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Administracao, expandir, presetsDoModulo } from '@unificar/shared';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarGrupo, adicionarAoGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { codigoTotp, passoAtual } from '../../src/nucleo/totp';
import { sha256Hex } from '../../src/nucleo/recuperacao';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;
const P = 'adm3cta_';
const SENHA = 'Senha@Ficticia1';
let amb: AmbienteTeste;
let moodle: Server;
const logs: string[] = [];

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

async function esperar<T>(f: () => Promise<T | null | undefined>, ms = 5000): Promise<T> {
  const fim = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > fim) throw new Error('tempo esgotado esperando');
    await new Promise((r) => setTimeout(r, 50));
  }
}

const CONTAS_MOODLE: Record<string, { senha: string; id: number; nome: string }> = {
  [`${P}moodle`]: { senha: 'senha-do-moodle', id: 9301, nome: 'Aluno Ficticio Moodle' },
  [`${P}novomoodle`]: { senha: 'senha-novo', id: 9302, nome: 'Novo Ficticio Moodle' },
};

beforeAll(async () => {
  moodle = createServer((req, res) => {
    let corpo = '';
    req.on('data', (c: Buffer) => (corpo += c.toString()));
    req.on('end', () => {
      const p = new URLSearchParams(corpo);
      res.setHeader('content-type', 'application/json');
      const porToken = (t: string | null) => (t?.startsWith('tok-u:') ? t.slice(6) : '');
      if (req.url === '/login/token.php') {
        const u = (p.get('username') ?? '').trim().toLowerCase();
        const ok = CONTAS_MOODLE[u]?.senha === p.get('password');
        res.end(JSON.stringify(ok ? { token: `tok-u:${u}` } : { error: 'Invalid login' }));
      } else if (
        p.get('wsfunction') === 'core_webservice_get_site_info' &&
        CONTAS_MOODLE[porToken(p.get('wstoken'))]
      ) {
        const u = porToken(p.get('wstoken'));
        const c = CONTAS_MOODLE[u]!;
        res.end(JSON.stringify({ userid: c.id, username: u, fullname: c.nome }));
      } else {
        res.end(JSON.stringify({ exception: 'x', message: 'negado' }));
      }
    });
  });
  await new Promise<void>((ok) => moodle.listen(0, '127.0.0.1', ok));
  const porta = (moodle.address() as AddressInfo).port;
  const destino = new Writable({
    write(c, _e, pronto) {
      logs.push(String(c));
      pronto();
    },
  });
  amb = await montarAmbiente({
    extra: {
      MOODLE_ENABLED: '1',
      MOODLE_URL: `http://127.0.0.1:${porta}`,
      MOODLE_DEFAULT_ACCESS: 'intranet:leitor,rh:funcionario',
      RECUPERACAO_POR_IP: '4',
      RECUPERACAO_POR_CONTA: '2',
    },
    logger: { level: 'trace', stream: destino },
  });
  await limparFixtures(amb.deps.banco.db, P);
});

afterAll(async () => {
  const { db } = amb.deps.banco;
  await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`}`);
  await db.execute(
    sql`DELETE FROM password_resets WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await db.execute(
    sql`DELETE FROM audit_log WHERE entity = 'users' AND entity_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await limparFixtures(db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
  await new Promise((ok) => moodle.close(ok));
});

beforeEach(async () => {
  await limparTentativas(amb.deps);
  const chaves = await amb.deps.redis.keys(`${amb.deps.config.REDIS_PREFIX}recuperar:*`);
  if (chaves.length)
    await amb.deps.redis.del(...chaves.map((c) => c.slice(amb.deps.config.REDIS_PREFIX.length)));
});

describe('recuperação de senha (AD3–AD6; XA1–XA4)', () => {
  const pedir = (email: string) =>
    amb.app.inject({ method: 'POST', url: `${API}/auth/recuperar-senha`, payload: { email } });

  it('responde igual com e sem conta e só enfileira para conta ativa com senha local', async () => {
    const { db } = amb.deps.banco;
    const idOk = await criarUsuario(db, { username: `${P}rec`, senha: SENHA, email: `${P}rec@example.com` });
    await criarUsuario(db, { username: `${P}soMoodle`, hash: null, email: `${P}somoodle@example.com` });
    await criarUsuario(db, {
      username: `${P}inativa`,
      senha: SENHA,
      ativo: false,
      email: `${P}inativa@example.com`,
    });
    await criarUsuario(db, { username: `${P}subst`, senha: SENHA, email: `${P}subst@sem-email.local` });
    const respostas = [];
    for (const e of [
      ` ${P}REC@example.com `,
      `${P}somoodle@example.com`,
      `${P}inativa@example.com`,
      `${P}nada@example.com`,
    ]) {
      const r = await pedir(e);
      respostas.push([r.statusCode, r.body]);
    }
    expect(new Set(respostas.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(respostas[0]).toEqual([200, JSON.stringify({ mensagem: M.recuperacaoEnviada })]);
    const fila = await esperar(async () => {
      const l = linhas<{
        to_email: string;
        subject: string;
        body_html: string;
        module: string | null;
        ref_type: string;
        ref_id: number;
      }>(
        await db.execute(
          sql`SELECT to_email, subject, body_html, module, ref_type, ref_id FROM mail_queue WHERE to_email LIKE ${`${P}%`}`,
        ),
      );
      return l.length > 0 ? l : null;
    });
    expect(fila).toHaveLength(1);
    expect(fila[0]).toMatchObject({
      to_email: `${P}rec@example.com`,
      subject: 'Redefinição de senha',
      module: null,
      ref_type: 'password_reset',
    });
    expect(fila[0]!.body_html).toMatch(
      /^<p>Para redefinir sua senha, acesse: <a href="http:\/\/localhost:5173\/index\.php\?m=auth&a=reset&token=[0-9a-f]{64}">/,
    );
    const [pr] = linhas<{ user_id: number; token_hash: string; validade: number }>(
      await db.execute(
        sql`SELECT user_id, token_hash, TIMESTAMPDIFF(MINUTE, created_at, expires_at) AS validade FROM password_resets WHERE id = ${fila[0]!.ref_id}`,
      ),
    );
    expect(pr).toMatchObject({ user_id: idOk, validade: 30 });
    const token = /token=([0-9a-f]{64})/.exec(fila[0]!.body_html)![1]!;
    expect(pr!.token_hash).toBe(sha256Hex(token));
  });

  it('limite por conta é silencioso; por IP, 429 (XA1)', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`}`);
    for (let i = 0; i < 3; i++) expect((await pedir(`${P}rec@example.com`)).statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 400));
    const [{ n } = { n: -1 }] = linhas<{ n: number }>(
      await db.execute(sql`SELECT COUNT(*) AS n FROM mail_queue WHERE to_email = ${`${P}rec@example.com`}`),
    );
    expect(Number(n)).toBe(2);
    const r = await pedir(`${P}rec@example.com`);
    expect(r.statusCode).toBe(200);
    const bloqueado = await pedir(`${P}rec@example.com`);
    expect(bloqueado.statusCode).toBe(429);
  });

  it('redefine: valida token, regra da senha, invalida os outros pedidos e derruba as sessões (XA4)', async () => {
    const { db } = amb.deps.banco;
    const [{ id } = { id: -1 }] = linhas<{ id: number }>(
      await db.execute(sql`SELECT id FROM users WHERE username = ${`${P}rec`}`),
    );
    const t1 = 'a'.repeat(64);
    const t2 = 'b'.repeat(64);
    const t3 = 'c'.repeat(64);
    await db.execute(sql`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES
      (${id}, ${sha256Hex(t1)}, DATE_ADD(NOW(), INTERVAL 30 MINUTE)),
      (${id}, ${sha256Hex(t2)}, DATE_ADD(NOW(), INTERVAL 30 MINUTE)),
      (${id}, ${sha256Hex(t3)}, DATE_SUB(NOW(), INTERVAL 1 MINUTE))`);
    const sessao = (await entrar(amb.app, `${P}rec`, SENHA)).sessao!;
    const red = (token: string, nova: string, confirmacao = nova) =>
      amb.app.inject({
        method: 'POST',
        url: `${API}/auth/redefinir-senha`,
        payload: { token, nova, confirmacao },
      });
    expect((await red('nao-hex', 'Nova@Senha12')).json().mensagem).toBe(M.linkInvalido);
    expect((await red(t3, 'Nova@Senha12')).json().mensagem).toBe(M.linkInvalido);
    expect((await red(t1, 'curta')).json().mensagem).toBe(M.senhaCurtaOuDivergente);
    expect((await red(t1, 'Nova@Senha12', 'outra@senha12')).json().mensagem).toBe(M.senhaCurtaOuDivergente);
    const ok = await red(t1, 'Nova@Senha12');
    expect(ok.json()).toEqual({ ok: true });
    expect((await red(t2, 'Outra@Senha12')).json().mensagem).toBe(M.linkInvalido);
    expect(
      (await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(sessao) })).statusCode,
    ).toBe(401);
    expect((await entrar(amb.app, `${P}rec`, 'Nova@Senha12')).sessao).not.toBeNull();
    const [aud] = linhas<{ user_id: number; details: string | null }>(
      await db.execute(
        sql`SELECT user_id, details FROM audit_log WHERE action = 'password.reset' AND entity_id = ${String(id)} ORDER BY id DESC LIMIT 1`,
      ),
    );
    expect(aud).toEqual({ user_id: id, details: null });
    // conta desativada depois do pedido
    const t4 = 'd'.repeat(64);
    await db.execute(
      sql`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (${id}, ${sha256Hex(t4)}, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`,
    );
    await db.execute(sql`UPDATE users SET active = 0 WHERE id = ${id}`);
    expect((await red(t4, 'Mais@Senha12')).json().mensagem).toBe(M.linkInvalido);
    await db.execute(sql`UPDATE users SET active = 1 WHERE id = ${id}`);
  });

  it('nada de e-mail, token ou senha no log', () => {
    const tudo = logs.join('\n');
    expect(tudo).not.toContain(`${P}rec@example.com`);
    expect(tudo).not.toContain('Nova@Senha12');
    expect(tudo).not.toMatch(/token=[0-9a-f]{64}/);
  });
});

describe('perfil e "Meus acessos" (AD8–AD10; XA5, XA6)', () => {
  let s: Sessao;
  let id = 0;
  beforeAll(async () => {
    const { db } = amb.deps.banco;
    id = await criarUsuario(db, {
      username: `${P}perfil`,
      senha: SENHA,
      email: `${P}perfil@example.com`,
      nome: 'Perfil Ficticio',
    });
    const gz = await criarGrupo(db, `${P}Zeta`);
    const ga = await criarGrupo(db, `${P}Alfa`);
    await adicionarAoGrupo(db, gz, id);
    await adicionarAoGrupo(db, ga, id);
    await conceder(db, 'group', ga, 'intranet', ['documents.view']);
    s = (await entrar(amb.app, `${P}perfil`, SENHA)).sessao!;
  });

  it('mostra os acessos com N/T e os grupos em ordem alfabética', async () => {
    const p = (await amb.app.inject({ method: 'GET', url: `${API}/conta/perfil`, ...comSessao(s) })).json();
    expect(p.grupos).toEqual([`${P}Alfa`, `${P}Zeta`]);
    const intra = p.acessos.find((a: { slug: string }) => a.slug === 'intranet');
    expect(intra.efetivas).toBe(1);
    expect(p.acessos.find((a: { slug: string }) => a.slug === 'meu')).toBeTruthy();
  });

  it('grava com tetos e audita só os nomes das colunas', async () => {
    const tentar = (nome: string, telefone = '') =>
      amb.app.inject({
        method: 'PUT',
        url: `${API}/conta/perfil`,
        ...comSessao(s),
        payload: { nome, telefone },
      });
    expect((await tentar('  ')).json().mensagem).toBe(M.informeONome);
    expect((await tentar('x'.repeat(151))).json().mensagem).toBe(M.nomeLongo);
    expect((await tentar('Ok', '9'.repeat(41))).json().mensagem).toBe(M.telefoneLongo);
    const r = await tentar(' Nome Novo Ficticio ', ' (00) 0000-0000 ');
    expect(r.json()).toEqual({ ok: true, mensagem: M.perfilAtualizado });
    const [aud] = linhas<{ details: string }>(
      await amb.deps.banco.db.execute(
        sql`SELECT details FROM audit_log WHERE action = 'profile.update' AND entity_id = ${String(id)}`,
      ),
    );
    expect(JSON.parse(aud!.details)).toEqual({ campos: ['name', 'phone'] });
    const me = (await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(s) })).json();
    expect(me.usuario.nome).toBe('Nome Novo Ficticio');
  });
});

describe('2FA (AD16–AD20; XA8)', () => {
  let s: Sessao;
  let id = 0;
  beforeAll(async () => {
    id = await criarUsuario(amb.deps.banco.db, {
      username: `${P}dois`,
      senha: SENHA,
      email: `${P}dois@example.com`,
    });
    s = (await entrar(amb.app, `${P}dois`, SENHA)).sessao!;
  });

  it('configura (segredo na sessão, URI do PHP), ativa com auditoria {"qr":"local"} e recusa o mesmo código', async () => {
    const c = (
      await amb.app.inject({ method: 'POST', url: `${API}/conta/2fa/configurar`, ...comSessao(s) })
    ).json();
    expect(c.chave).toMatch(/^[A-Z2-7]{32}$/);
    expect(c.uri).toBe(A.uriOtpauth(c.chave, `${P}dois@example.com`, 'Portal Corporativo'));
    const est = (
      await amb.app.inject({ method: 'GET', url: `${API}/conta/seguranca`, ...comSessao(s) })
    ).json();
    expect(est.doisFatores).toBe('configurando');
    // outra sessão da mesma pessoa não vê o segredo
    const outra = (await entrar(amb.app, `${P}dois`, SENHA)).sessao!;
    const semCfg = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/ativar`,
      ...comSessao(outra),
      payload: { codigo: codigoTotp(c.chave, passoAtual(Date.now())) },
    });
    expect(semCfg.json().mensagem).toBe(M.doisFatoresConfigurarDeNovo);
    const errado = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/ativar`,
      ...comSessao(s),
      payload: { codigo: '000000' },
    });
    expect(errado.json().mensagem).toBe(M.doisFatoresNaoAtivado);
    const codigo = codigoTotp(c.chave, passoAtual(Date.now()));
    const ok = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/ativar`,
      ...comSessao(s),
      payload: { codigo },
    });
    expect(ok.json()).toEqual({ ok: true, mensagem: M.doisFatoresAtivado });
    const [u] = linhas<{ two_factor_secret: string; two_factor_enabled: number }>(
      await amb.deps.banco.db.execute(
        sql`SELECT two_factor_secret, two_factor_enabled FROM users WHERE id = ${id}`,
      ),
    );
    expect(u).toEqual({ two_factor_secret: c.chave, two_factor_enabled: 1 });
    const [aud] = linhas<{ details: string; module: string | null }>(
      await amb.deps.banco.db.execute(
        sql`SELECT details, module FROM audit_log WHERE action = '2fa.enable' AND entity_id = ${String(id)}`,
      ),
    );
    expect(aud).toEqual({ details: '{"qr":"local"}', module: null });
    // o mesmo código não desativa (anti-replay)
    const replay = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/desativar`,
      ...comSessao(s),
      payload: { codigo },
    });
    expect(replay.json().mensagem).toBe(M.doisFatoresContinuaAtivo);
  });

  it('limite conf2fa: 5 palpites em 15 minutos, depois 429', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${API}/conta/2fa/desativar`,
        ...comSessao(s),
        payload: { codigo: '111111' },
      });
      expect(r.statusCode).toBe(400);
    }
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/desativar`,
      ...comSessao(s),
      payload: { codigo: '111111' },
    });
    expect(r.statusCode).toBe(429);
  });
});

describe('Moodle: senha local pela senha do Moodle (XA7) e acessos padrão (DA3)', () => {
  it('a conta criada pelo Moodle recebe as concessões dos presets de MOODLE_DEFAULT_ACCESS', async () => {
    const r = await entrar(amb.app, `${P}novomoodle`, 'senha-novo');
    expect(r.sessao).not.toBeNull();
    const [u] = linhas<{ id: number }>(
      await amb.deps.banco.db.execute(sql`SELECT id FROM users WHERE username = ${`${P}novomoodle`}`),
    );
    const g = linhas<{ module_slug: string; perm_key: string; allowed: number; granted_by: number | null }>(
      await amb.deps.banco.db
        .execute(sql`SELECT module_slug, perm_key, allowed, granted_by FROM permission_grants
        WHERE subject_type = 'user' AND subject_id = ${u!.id} ORDER BY module_slug, perm_key`),
    );
    const esperado = [
      ...expandir('intranet', presetsDoModulo('intranet').leitor!.chaves).map(
        (k) => ['intranet', k] as const,
      ),
      ...expandir('rh', presetsDoModulo('rh').funcionario!.chaves).map((k) => ['rh', k] as const),
    ]
      .sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1))
      .map(([m, k]) => ({ module_slug: m, perm_key: k, allowed: 1, granted_by: null }));
    expect(g).toEqual(esperado);
  });

  it('conta só do Moodle define a senha local provando a do Moodle', async () => {
    const s = (await entrar(amb.app, `${P}moodle`, 'senha-do-moodle')).sessao!;
    const errada = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/senha`,
      ...comSessao(s),
      payload: { senhaAtual: 'errada', novaSenha: 'Local@Senha12', confirmacao: 'Local@Senha12' },
    });
    expect(errada.statusCode).toBe(400);
    const ok = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/senha`,
      ...comSessao(s),
      payload: { senhaAtual: 'senha-do-moodle', novaSenha: 'Local@Senha12', confirmacao: 'Local@Senha12' },
    });
    expect(ok.json()).toEqual({ ok: true });
    const [u] = linhas<{ password_hash: string | null }>(
      await amb.deps.banco.db.execute(sql`SELECT password_hash FROM users WHERE username = ${`${P}moodle`}`),
    );
    expect(u!.password_hash?.startsWith('$2y$12$')).toBe(true);
  });
});
