/**
 * Revisão adversarial da fundação: cada caso aqui é um ataque (ou um
 * descuido) tentado contra o servidor, com o resultado que ele precisa dar.
 * Vários nasceram de defeitos encontrados na revisão e corrigidos junto com
 * o teste — o comentário de cada bloco diz qual.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { loginAttempts, users } from '@unificar/db';
import { MENSAGENS_ACESSO } from '../../src/contextos/autenticado';
import { MENSAGENS_LOGIN } from '../../src/nucleo/autenticacao';
import { LimiteLogin } from '../../src/nucleo/limiteLogin';
import { defineModule } from '../../src/nucleo/modulos';
import { menuDaIntranet } from '../../src/modulos/intranet/modulo';
import { codigoTotp, passoAtual } from '../../src/nucleo/totp';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, valorCookie, type Sessao } from '../apoio/http';

const P = 'tadv_';
const SENHA = 'Senha@Forte1';
const SEGREDO = 'JBSWY3DPEHPK3PXP';

const linhasDeLog: string[] = [];
const destino = new Writable({
  write(pedaco: Buffer, _enc, feito) {
    linhasDeLog.push(pedaco.toString());
    feito();
  },
});
const log = () => linhasDeLog.join('');

// Contador de execuções do handler: prova que a checagem de permissão roda
// ANTES do handler e antes da validação do corpo.
let execucoes = 0;
const intranetComRotas = defineModule({
  slug: 'intranet',
  menu: menuDaIntranet,
  rotas: async (app) => {
    app.post(
      '/criar',
      {
        config: { perm: 'intranet:documents.create' },
        schema: { body: z.object({ titulo: z.string().min(1) }) },
      },
      async () => {
        execucoes++;
        return { ok: true };
      },
    );
    app.get('/ver', { config: { perm: 'intranet:documents.view' } }, async () => ({ ok: true }));
  },
});
const rhSemRastro = defineModule({
  slug: 'rh',
  menu: () => [],
  rotasSemRastro: async (app) => {
    app.post('/denuncia', { config: { public: true } }, async () => ({ ok: true }));
  },
});

let amb: AmbienteTeste;
let dist: string;
const ids: Record<string, number> = {};

beforeAll(async () => {
  // Com WEB_DIST, como em produção: o curinga do shell (/app/*) existe e
  // poderia engolir URLs da API que nenhuma rota declara.
  dist = await mkdtemp(join(tmpdir(), 'unificar-dist-adv-'));
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>shell</title>');
  amb = await montarAmbiente({
    extra: { WEB_DIST: dist },
    modulos: [intranetComRotas, rhSemRastro],
    logger: { level: 'info', stream: destino },
  });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  ids.comum = await criarUsuario(db, {
    username: `${P}comum`,
    senha: SENHA,
    email: `${P}Maria@Hospital.org`,
  });
  ids.cpf = await criarUsuario(db, { username: '11122233396', senha: SENHA, email: `${P}cpf@hospital.org` });
  ids.editor = await criarUsuario(db, { username: `${P}editor`, senha: SENHA });
  const editores = await criarGrupo(db, `${P}editores`);
  await conceder(db, 'group', editores, 'intranet', ['documents.view', 'documents.create']);
  await adicionarAoGrupo(db, editores, ids.editor);
  ids.doisFatores = await criarUsuario(db, { username: `${P}2fa`, senha: SENHA, segredo2fa: SEGREDO });
  ids.primeiro = await criarUsuario(db, { username: `${P}primeiro`, senha: SENHA, trocarSenha: true });
  await adicionarAoGrupo(db, editores, ids.primeiro);
  ids.senha = await criarUsuario(db, { username: `${P}senha`, senha: SENHA });
  // Flags com valor diferente de 1 (importação, edição manual): o PHP lê
  // qualquer valor diferente de 0 como verdadeiro.
  ids.flag2fa = await criarUsuario(db, { username: `${P}flag2fa`, senha: SENHA, segredo2fa: SEGREDO });
  ids.flagTroca = await criarUsuario(db, { username: `${P}flagtroca`, senha: SENHA });
  await adicionarAoGrupo(db, editores, ids.flagTroca);
  ids.flagAdmin = await criarUsuario(db, { username: `${P}flagadmin`, senha: SENHA });
  await db.execute(sql`UPDATE users SET two_factor_enabled = 2 WHERE id = ${ids.flag2fa}`);
  await db.execute(sql`UPDATE users SET force_password_change = 2 WHERE id = ${ids.flagTroca}`);
  await db.execute(sql`UPDATE users SET is_admin = 2 WHERE id = ${ids.flagAdmin}`);
});

afterAll(async () => {
  const db = amb.deps.banco.db;
  await db.execute(sql`DELETE FROM audit_log WHERE user_id = ${ids.cpf}`);
  await db.delete(users).where(eq(users.username, '11122233396'));
  await limparFixtures(db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
  await rm(dist, { recursive: true, force: true });
});

beforeEach(async () => {
  await limparTentativas(amb.deps);
  linhasDeLog.length = 0;
});

async function sessaoDe(login: string): Promise<Sessao> {
  const { sessao, res } = await entrar(amb.app, login, SENHA);
  if (!sessao) throw new Error(`login de ${login} falhou: ${res.body}`);
  return sessao;
}

describe('no-store e 404 da API não dependem do texto da URL', () => {
  // Defeito corrigido: o no-store comparava req.url (cru) com "/app/api/".
  // "/app/%61pi/auth/me" chega à rota /app/api/auth/me (o roteador
  // decodifica), e a resposta — com o token CSRF — saía sem no-store.
  it('URL com letras codificadas ainda recebe Cache-Control: no-store', async () => {
    const s = await sessaoDe(`${P}comum`);
    for (const url of ['/app/%61pi/auth/me', '/app/api/auth/%6De', '/app/api/auth/me?x=1']) {
      const r = await amb.app.inject({ method: 'GET', url, ...comSessao(s) });
      expect(r.statusCode, url).toBe(200);
      expect(r.headers['cache-control'], url).toBe('no-store');
    }
  });

  it('API desconhecida (mesmo com o curinga do shell no ar) é 404 em JSON com no-store', async () => {
    for (const url of ['/app/api/nao-existe', '/app/api/', '/app/api', '/app/api/auth/login']) {
      const r = await amb.app.inject({ method: 'GET', url });
      expect(r.statusCode, url).toBe(404);
      expect(r.json(), url).toEqual({ erro: 'nao_encontrado', mensagem: 'Recurso não encontrado.' });
      expect(r.headers['cache-control'], url).toBe('no-store');
    }
  });
});

describe('sem rastro: nada vai para o log, nem o 404', () => {
  // Defeito corrigido: URL desconhecida (ou método trocado) sob /sem-rastro
  // caía num contexto vizinho, com o log ligado, e o "incoming request"
  // gravava o IP de quem tentava denunciar.
  it('URL ou método desconhecidos sob /sem-rastro respondem 404 sem escrever log', async () => {
    const pedidos = [
      { method: 'GET' as const, url: `${API}/sem-rastro/rh/denuncia` },
      { method: 'POST' as const, url: `${API}/sem-rastro/rh/inexistente` },
      { method: 'GET' as const, url: `${API}/sem-rastro/modulo-qualquer/x?protocolo=123&chave=abc` },
      { method: 'GET' as const, url: `${API}/sem-rastro/` },
      { method: 'GET' as const, url: `${API}/sem-rastro?protocolo=123` },
    ];
    for (const p of pedidos) {
      const r = await amb.app.inject({
        ...p,
        headers: { 'x-forwarded-for': '198.51.100.77', 'user-agent': 'Navegador-Identificavel/1.0' },
      });
      expect(r.statusCode, p.url).toBe(404);
      expect(r.headers['set-cookie'], p.url).toBeUndefined();
      expect(r.headers['cache-control'], p.url).toBe('no-store');
    }
    expect(log()).toBe('');
    // Controle: a rota declarada continua funcionando e também não loga.
    const ok = await amb.app.inject({ method: 'POST', url: `${API}/sem-rastro/rh/denuncia`, payload: {} });
    expect(ok.statusCode).toBe(200);
    expect(log()).toBe('');
  });
});

describe('log sem dados pessoais', () => {
  it('a URL vai para o log sem a query string (buscas trazem nome de paciente)', async () => {
    await amb.app.inject({ method: 'GET', url: `${API}/healthz?busca=Maria%20da%20Silva&cpf=11122233396` });
    expect(log()).toContain('"url":"/app/api/healthz"');
    expect(log()).not.toContain('Maria');
    expect(log()).not.toContain('11122233396');
  });

  // Defeito corrigido: o DrizzleQueryError leva os parâmetros na mensagem,
  // no stack e no campo params. Banco fora do ar durante um login gravava o
  // CPF de quem tentava entrar.
  it('erro de banco no login não grava o CPF nem a senha no log, e a resposta não vaza detalhe', async () => {
    const pool = amb.deps.banco.pool as unknown as { query: (...a: unknown[]) => unknown };
    const original = pool.query;
    pool.query = () =>
      Promise.reject(
        Object.assign(new Error("Duplicate entry '11122233396' for key 'uq_users_username'"), {
          code: 'ER_DUP_ENTRY',
          errno: 1062,
          sqlState: '23000',
          sqlMessage: "Duplicate entry '11122233396' for key 'uq_users_username'",
          sql: "SELECT * FROM users WHERE username = '11122233396'",
        }),
      );
    let r;
    try {
      r = await amb.app.inject({
        method: 'POST',
        url: `${API}/auth/login`,
        payload: { login: '111.222.333-96', senha: 'senha-que-nao-pode-vazar' },
      });
    } finally {
      pool.query = original;
    }
    expect(r.statusCode).toBe(500);
    expect(r.json().erro).toBe('interno');
    expect(r.body).not.toMatch(/at |Duplicate|SELECT/);
    const texto = log();
    expect(texto).toContain('DrizzleQueryError');
    expect(texto).toContain('ER_DUP_ENTRY');
    expect(texto).not.toContain('11122233396');
    expect(texto).not.toContain('111.222.333-96');
    expect(texto).not.toContain('senha-que-nao-pode-vazar');
    expect(texto).not.toContain('params');
  });
});

describe('o segundo fator não se pula', () => {
  it('o cookie da etapa pendente não vale como sessão, nem com o nome do cookie de sessão', async () => {
    const { res } = await entrar(amb.app, `${P}2fa`, SENHA);
    expect(res.json()).toEqual({ etapa: '2fa' });
    expect(valorCookie(res, 'unificar_sessao')).toBeUndefined();
    const pendente = valorCookie(res, 'unificar_2fa')!;
    const tentativas: Record<string, string>[] = [{ unificar_2fa: pendente }, { unificar_sessao: pendente }];
    for (const cookies of tentativas) {
      const me = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, cookies });
      expect(me.statusCode).toBe(401);
      const senha = await amb.app.inject({
        method: 'POST',
        url: `${API}/auth/senha`,
        cookies,
        payload: { novaSenha: 'Outra#Senha1', confirmacao: 'Outra#Senha1' },
      });
      expect(senha.statusCode).toBe(401);
    }
  });

  it('two_factor_enabled = 2 também exige o segundo fator (o PHP lê !empty)', async () => {
    const { res } = await entrar(amb.app, `${P}flag2fa`, SENHA);
    expect(res.json()).toEqual({ etapa: '2fa' });
    expect(valorCookie(res, 'unificar_sessao')).toBeUndefined();
  });

  it('um login novo não zera as falhas do 2º fator: a chave é a pessoa, não a etapa', async () => {
    const etapa2 = (pendente: string, codigo: string) =>
      amb.app.inject({
        method: 'POST',
        url: `${API}/auth/2fa`,
        payload: { codigo },
        cookies: { unificar_2fa: pendente },
      });
    // Um código que não confere em nenhum passo da janela (±1).
    const agora = passoAtual(Date.now());
    const validos = [-1, 0, 1, 2].map((d) => codigoTotp(SEGREDO, agora + d));
    const errado = ['000000', '111111', '222222'].find((c) => !validos.includes(c))!;
    const primeira = valorCookie((await entrar(amb.app, `${P}2fa`, SENHA)).res, 'unificar_2fa')!;
    for (let i = 0; i < 3; i++) expect((await etapa2(primeira, errado)).statusCode).toBe(401);
    // Senha certa de novo (apaga as falhas da conta, como no PHP)...
    const segunda = valorCookie((await entrar(amb.app, `${P}2fa`, SENHA)).res, 'unificar_2fa')!;
    for (let i = 0; i < 2; i++) expect((await etapa2(segunda, errado)).statusCode).toBe(401);
    // ...mas as falhas de "2fa:<id>" continuam: a 6ª tentativa é barrada.
    const barrado = await etapa2(segunda, codigoTotp(SEGREDO, passoAtual(Date.now())));
    expect(barrado.statusCode).toBe(429);
    expect(barrado.json().mensagem).toBe(MENSAGENS_LOGIN.codigoBloqueado);
  });
});

describe('troca obrigatória de senha não se contorna', () => {
  it('o /me da troca obrigatória não revela módulos nem permissões', async () => {
    const s = await sessaoDe(`${P}primeiro`);
    const me = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(s) });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ usuario: { trocarSenha: true }, modulos: [], permissoes: {} });
    const rota = await amb.app.inject({ method: 'GET', url: `${API}/intranet/ver`, ...comSessao(s) });
    expect(rota.statusCode).toBe(403);
    expect(rota.json().erro).toBe('troca_de_senha');
  });

  it('force_password_change = 2 também prende na troca (o gate do PHP usa !empty)', async () => {
    const { res, sessao } = await entrar(amb.app, `${P}flagtroca`, SENHA);
    expect(res.json()).toMatchObject({ etapa: 'ok', trocarSenha: true });
    const rota = await amb.app.inject({ method: 'GET', url: `${API}/intranet/ver`, ...comSessao(sessao!) });
    expect(rota.statusCode).toBe(403);
    expect(rota.json().mensagem).toBe(MENSAGENS_ACESSO.trocaDeSenha);
  });

  it('is_admin = 2 é admin, como o (bool) do PHP', async () => {
    const s = await sessaoDe(`${P}flagadmin`);
    const me = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(s) });
    expect(me.json().usuario.admin).toBe(true);
    expect(
      (await amb.app.inject({ method: 'GET', url: `${API}/intranet/ver`, ...comSessao(s) })).statusCode,
    ).toBe(200);
  });
});

describe('a permissão é conferida antes do handler e antes da validação', () => {
  it('sem permissão: 403 mesmo com corpo inválido, e o handler não roda', async () => {
    execucoes = 0;
    const s = await sessaoDe(`${P}comum`);
    for (const payload of [{ titulo: '' }, { titulo: 'ok' }, { outra: 1 }]) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${API}/intranet/criar`,
        payload,
        ...comSessao(s),
      });
      expect(r.statusCode).toBe(403);
      expect(r.json().erro).toBe('permissao');
    }
    // Sem CSRF, nem chega à permissão.
    const semCsrf = await amb.app.inject({
      method: 'POST',
      url: `${API}/intranet/criar`,
      payload: { titulo: 'ok' },
      cookies: { unificar_sessao: s.cookie },
    });
    expect(semCsrf.statusCode).toBe(403);
    expect(semCsrf.json().erro).toBe('csrf');
    expect(execucoes).toBe(0);
  });

  it('com permissão: corpo inválido é 400 sem rodar o handler; válido roda uma vez', async () => {
    execucoes = 0;
    const s = await sessaoDe(`${P}editor`);
    const ruim = await amb.app.inject({
      method: 'POST',
      url: `${API}/intranet/criar`,
      payload: { titulo: '' },
      ...comSessao(s),
    });
    expect(ruim.statusCode).toBe(400);
    expect(execucoes).toBe(0);
    const bom = await amb.app.inject({
      method: 'POST',
      url: `${API}/intranet/criar`,
      payload: { titulo: 'ok' },
      ...comSessao(s),
    });
    expect(bom.statusCode).toBe(200);
    expect(execucoes).toBe(1);
  });
});

describe('limite de tentativas: variações do mesmo login contam juntas', () => {
  it('maiúsculas e espaços do e-mail não abrem contadores novos', async () => {
    const variacoes = [`${P}maria@hospital.org`, `${P}MARIA@HOSPITAL.ORG`, ` ${P}Maria@Hospital.org `];
    for (let i = 0; i < 5; i++) {
      await entrar(amb.app, variacoes[i % variacoes.length]!, 'errada', {
        'x-forwarded-for': `203.0.113.${i}`,
      });
    }
    const { res } = await entrar(amb.app, `${P}maria@hospital.org`, SENHA, {
      'x-forwarded-for': '203.0.113.99',
    });
    expect(res.statusCode).toBe(429);
  });

  it('CPF com, sem ou com meia pontuação é o mesmo contador', async () => {
    const variacoes = ['111.222.333-96', '11122233396', '111222333-96', '111.222.33396'];
    for (let i = 0; i < 5; i++) {
      await entrar(amb.app, variacoes[i % variacoes.length]!, 'errada', {
        'x-forwarded-for': `203.0.113.${i}`,
      });
    }
    const { res } = await entrar(amb.app, '11122233396', SENHA, { 'x-forwarded-for': '203.0.113.99' });
    expect(res.statusCode).toBe(429);
    const linhas = await amb.deps.banco.db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.identifier, `conta:${ids.cpf}`));
    expect(linhas).toHaveLength(5);
  });

  it('a contagem de primeiro acesso roda também para login inexistente (sem diferença de tempo)', async () => {
    // A contagem é a da reserva, que roda (e conta cada chave) para todo login.
    const espiao = vi.spyOn(LimiteLogin.prototype, 'reservar');
    try {
      await entrar(amb.app, `${P}ninguem-com-esse-nome`, 'qualquer');
      await entrar(amb.app, `${P}comum`, 'errada');
      // sem conta, a chave é 'login:<texto>'; com conta, 'conta:<id>' (um contador por conta, como no PHP)
      expect(espiao.mock.calls.map((c) => c[0])).toEqual([
        [`login:${P}ninguem-com-esse-nome`],
        [`conta:${ids.comum}`],
      ]);
    } finally {
      espiao.mockRestore();
    }
  });

  it('o IP vem do X-Forwarded-For só quando a conexão vem do loopback (IPv4 ou IPv6)', async () => {
    const tentar = (remoteAddress: string, xff: string) =>
      amb.app.inject({
        method: 'POST',
        url: `${API}/auth/login`,
        remoteAddress,
        headers: { 'x-forwarded-for': xff },
        payload: { login: `${P}ninguem`, senha: 'x' },
      });
    await tentar('::1', '203.0.113.10');
    await tentar('127.0.0.1', '203.0.113.11');
    await tentar('198.51.100.5', '203.0.113.12');
    const ips = (await amb.deps.banco.db.select().from(loginAttempts))
      .map((l) => l.identifier)
      .filter((i) => i !== `login:${P}ninguem`)
      .sort();
    expect(ips).toEqual(['198.51.100.5', '203.0.113.10', '203.0.113.11']);
  });
});

describe('troca de senha: palpites da senha atual são limitados', () => {
  // Acréscimo ao PHP: com uma sessão alheia aberta, a senha atual podia ser
  // adivinhada sem limite em /auth/senha.
  it('5 senhas atuais erradas bloqueiam a troca (até com a certa), sem bloquear o IP', async () => {
    const s = await sessaoDe(`${P}senha`);
    const trocar = (senhaAtual: string) =>
      amb.app.inject({
        method: 'POST',
        url: `${API}/auth/senha`,
        payload: { senhaAtual, novaSenha: 'Nova#Senha2026', confirmacao: 'Nova#Senha2026' },
        ...comSessao(s),
      });
    for (let i = 0; i < 5; i++) expect((await trocar(`errada${i}`)).statusCode).toBe(400);
    const barrada = await trocar(SENHA);
    expect(barrada.statusCode).toBe(429);
    expect(barrada.json().mensagem).toBe(MENSAGENS_LOGIN.bloqueado);
    // A senha não mudou e o login (mesmo IP) continua possível.
    expect((await entrar(amb.app, `${P}senha`, SENHA)).res.statusCode).toBe(200);
  });

  it('a troca bem-sucedida apaga as falhas da chave "senha:<id>"', async () => {
    const s = await sessaoDe(`${P}senha`);
    const trocar = (senhaAtual: string, nova: string) =>
      amb.app.inject({
        method: 'POST',
        url: `${API}/auth/senha`,
        payload: { senhaAtual, novaSenha: nova, confirmacao: nova },
        ...comSessao(s),
      });
    expect((await trocar('errada', 'Nova#Senha2026')).statusCode).toBe(400);
    expect((await trocar(SENHA, 'Nova#Senha2026')).statusCode).toBe(200);
    const restantes = await amb.deps.banco.db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.identifier, `senha:${ids.senha}`));
    expect(restantes).toEqual([]);
    // devolve a senha original para os outros casos
    expect((await trocar('Nova#Senha2026', SENHA)).statusCode).toBe(200);
  });
});

describe('cookies em https', () => {
  let seguro: AmbienteTeste;
  beforeAll(async () => {
    seguro = await montarAmbiente({ extra: { APP_URL: 'https://portal.exemplo.org.br' } });
  });
  afterAll(async () => {
    await seguro.encerrar();
  });

  it('sessão e etapa do 2FA: __Host-, Secure, HttpOnly, SameSite=Lax, Path=/', async () => {
    const r = await seguro.app.inject({
      method: 'POST',
      url: `${API}/auth/login`,
      payload: { login: `${P}comum`, senha: SENHA },
    });
    expect(r.statusCode).toBe(200);
    const sessao = r.cookies.find((c) => c.name === '__Host-unificar_sessao' && c.value !== '');
    expect(sessao).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(sessao!.domain).toBeUndefined();
    expect(sessao!.maxAge).toBeUndefined();
    expect(r.headers['strict-transport-security']).toContain('max-age=');

    const r2 = await seguro.app.inject({
      method: 'POST',
      url: `${API}/auth/login`,
      payload: { login: `${P}2fa`, senha: SENHA },
    });
    const pendente = r2.cookies.find((c) => c.name === '__Host-unificar_2fa');
    expect(pendente).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 300 });
    // O cookie sem o prefixo (como chegaria de um subdomínio) não vale.
    const me = await seguro.app.inject({
      method: 'GET',
      url: `${API}/auth/me`,
      cookies: { unificar_sessao: sessao!.value },
    });
    expect(me.statusCode).toBe(401);
  });
});
