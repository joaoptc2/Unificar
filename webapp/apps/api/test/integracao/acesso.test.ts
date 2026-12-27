/**
 * Contexto autenticado de ponta a ponta: sessão (cookie, expiração por época
 * de senha, época de backup, desativação), CSRF, origem, troca obrigatória
 * de senha, permissão por rota (com um módulo de teste registrado por
 * defineModule), auditoria de módulo, logout e o /me.
 */
import { and, desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { auditLog, settings, users } from '@unificar/db';
import { MeResposta } from '@unificar/shared';
import { MENSAGENS_ACESSO, autenticado } from '../../src/contextos/autenticado';
import { CHAVE_EPOCA_BACKUP } from '../../src/nucleo/autenticacao';
import { defineModule } from '../../src/nucleo/modulos';
import { menuDaIntranet } from '../../src/modulos/intranet/modulo';
import { criarModuloMeu } from '../../src/modulos/meu/modulo';
import { QUALQUER_USUARIO } from '../../src/tipos';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'tacesso_';
const SENHA = 'Senha@Forte1';
let amb: AmbienteTeste;
const ids: Record<string, number> = {};

// Módulo de teste: a Intranet com rotas de verdade, cada uma com seu perm.
const intranetComRotas = defineModule({
  slug: 'intranet',
  menu: menuDaIntranet,
  rotas: async (app) => {
    app.get('/ver', { config: { perm: 'intranet:documents.view' } }, async () => ({ ok: true }));
    app.post(
      '/criar',
      {
        config: { perm: 'intranet:documents.create' },
        schema: { body: z.object({ titulo: z.string() }) },
      },
      async (req) => {
        await autenticado(req).auditar('intranet.document_create', 'intra_documents', 77, {
          title: req.body.titulo,
        });
        return { ok: true };
      },
    );
    app.get(
      '/qualquer-uma',
      { config: { perm: ['intranet:documents.edit', 'intranet:documents.publish'] } },
      async () => ({
        ok: true,
      }),
    );
    app.get('/logado', { config: { perm: QUALQUER_USUARIO } }, async () => ({ ok: true }));
  },
});

beforeAll(async () => {
  amb = await montarAmbiente({ modulos: [intranetComRotas] });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  const leitores = await criarGrupo(db, `${P}leitores`);
  await conceder(db, 'group', leitores, 'intranet', ['documents.view', 'documents.export']);
  ids.leitor = await criarUsuario(db, { username: `${P}leitor`, senha: SENHA, nome: 'Joana Leitora' });
  await adicionarAoGrupo(db, leitores, ids.leitor);
  ids.editor = await criarUsuario(db, { username: `${P}editor`, senha: SENHA });
  await conceder(db, 'user', ids.editor, 'intranet', [
    'documents.view',
    'documents.create',
    'documents.publish',
  ]);
  ids.negado = await criarUsuario(db, { username: `${P}negado`, senha: SENHA });
  await adicionarAoGrupo(db, leitores, ids.negado);
  await conceder(db, 'user', ids.negado, 'intranet', ['documents.view'], false);
  ids.admin = await criarUsuario(db, { username: `${P}admin`, senha: SENHA, admin: true });
  ids.primeiro = await criarUsuario(db, { username: `${P}primeiro`, senha: SENHA, trocarSenha: true });
  ids.descartavel = await criarUsuario(db, { username: `${P}descartavel`, senha: SENHA });
});

afterAll(async () => {
  await amb.deps.banco.db.delete(settings).where(eq(settings.settingKey, CHAVE_EPOCA_BACKUP));
  await limparFixtures(amb.deps.banco.db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
});

beforeEach(async () => {
  await limparTentativas(amb.deps);
});

async function sessaoDe(nome: string): Promise<Sessao> {
  const { sessao } = await entrar(amb.app, `${P}${nome}`, SENHA);
  if (!sessao) throw new Error(`login de ${nome} falhou`);
  return sessao;
}

const get = (url: string, s?: Sessao) =>
  amb.app.inject({
    method: 'GET',
    url: `${API}${url}`,
    ...(s ? { cookies: { unificar_sessao: s.cookie } } : {}),
  });

describe('sessão', () => {
  it('sem cookie (ou com cookie inventado) → 401', async () => {
    expect((await get('/auth/me')).statusCode).toBe(401);
    const inventado = await amb.app.inject({
      method: 'GET',
      url: `${API}/auth/me`,
      cookies: { unificar_sessao: 'a'.repeat(43) },
    });
    expect(inventado.statusCode).toBe(401);
    expect(inventado.json()).toEqual({ erro: 'sessao', mensagem: MENSAGENS_ACESSO.sessao });
  });

  it('cai quando a senha é trocada depois do login (época de senha, inclusive pelo PHP)', async () => {
    const s = await sessaoDe('descartavel');
    expect((await get('/auth/me', s)).statusCode).toBe(200);
    // O PHP grava assim (Auth::stampPwdChange). +1 s para ficar estritamente depois.
    await amb.deps.banco.db.execute(
      sql`UPDATE users SET password_changed_at = NOW() + INTERVAL 1 SECOND WHERE id = ${ids.descartavel}`,
    );
    const r = await get('/auth/me', s);
    expect(r.statusCode).toBe(401);
    expect(r.json().mensagem).toBe(MENSAGENS_ACESSO.senhaTrocada);
    expect((await get('/auth/me', s)).statusCode).toBe(401); // e foi destruída
  });

  it('cai depois de uma restauração de backup (security.session_epoch)', async () => {
    const s = await sessaoDe('leitor');
    const db = amb.deps.banco.db;
    await db
      .insert(settings)
      .values({ settingKey: CHAVE_EPOCA_BACKUP, settingValue: String(Math.floor(Date.now() / 1000) + 5) })
      .onDuplicateKeyUpdate({ set: { settingValue: String(Math.floor(Date.now() / 1000) + 5) } });
    const r = await get('/auth/me', s);
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ erro: 'restaurado', mensagem: MENSAGENS_ACESSO.restaurado });
    // Quem entra depois da restauração segue normalmente.
    const nova = await sessaoDe('leitor');
    expect((await get('/auth/me', nova)).statusCode).toBe(200);
    await db.delete(settings).where(eq(settings.settingKey, CHAVE_EPOCA_BACKUP));
  });

  it('cai quando o usuário é desativado', async () => {
    const s = await sessaoDe('descartavel');
    await amb.deps.banco.db.update(users).set({ active: false }).where(eq(users.id, ids.descartavel!));
    expect((await get('/auth/me', s)).statusCode).toBe(401);
    await amb.deps.banco.db.update(users).set({ active: true }).where(eq(users.id, ids.descartavel!));
  });
});

describe('CSRF e origem', () => {
  it('POST exige o X-CSRF-TOKEN da sessão', async () => {
    const s = await sessaoDe('editor');
    const url = `${API}/intranet/criar`;
    const payload = { titulo: 'x' };
    const cookies = { unificar_sessao: s.cookie };
    const sem = await amb.app.inject({ method: 'POST', url, payload, cookies });
    expect(sem.statusCode).toBe(403);
    expect(sem.json().erro).toBe('csrf');
    const errado = await amb.app.inject({
      method: 'POST',
      url,
      payload,
      cookies,
      headers: { 'x-csrf-token': 'f'.repeat(64) },
    });
    expect(errado.statusCode).toBe(403);
    const certo = await amb.app.inject({ method: 'POST', url, payload, ...comSessao(s) });
    expect(certo.statusCode).toBe(200);
  });

  it('o token de uma sessão não vale em outra', async () => {
    const a = await sessaoDe('editor');
    const b = await sessaoDe('editor');
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/intranet/criar`,
      payload: { titulo: 'x' },
      cookies: { unificar_sessao: b.cookie },
      headers: { 'x-csrf-token': a.csrf },
    });
    expect(r.statusCode).toBe(403);
  });

  it('POST com origem estranha é recusado mesmo com token válido', async () => {
    const s = await sessaoDe('editor');
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/intranet/criar`,
      payload: { titulo: 'x' },
      ...comSessao(s, { origin: 'https://malicioso.example' }),
    });
    expect(r.statusCode).toBe(403);
    expect(r.json().erro).toBe('origem');
  });
});

describe('permissão por rota (config.perm)', () => {
  it('nega sem a permissão, concede pelo grupo, pela concessão individual e ao admin', async () => {
    const leitor = await sessaoDe('leitor');
    const editor = await sessaoDe('editor');
    const admin = await sessaoDe('admin');
    expect((await get('/intranet/ver', leitor)).statusCode).toBe(200);
    const negado = await amb.app.inject({
      method: 'POST',
      url: `${API}/intranet/criar`,
      payload: { titulo: 'x' },
      ...comSessao(leitor),
    });
    expect(negado.statusCode).toBe(403);
    expect(negado.json()).toEqual({ erro: 'permissao', mensagem: MENSAGENS_ACESSO.permissao });
    expect((await get('/intranet/ver', editor)).statusCode).toBe(200);
    expect((await get('/intranet/ver', admin)).statusCode).toBe(200);
  });

  it('negação individual vence o grupo', async () => {
    expect((await get('/intranet/ver', await sessaoDe('negado'))).statusCode).toBe(403);
  });

  it('lista em config.perm: basta uma', async () => {
    expect((await get('/intranet/qualquer-uma', await sessaoDe('editor'))).statusCode).toBe(200); // publish
    expect((await get('/intranet/qualquer-uma', await sessaoDe('leitor'))).statusCode).toBe(403);
  });

  it('QUALQUER_USUARIO exige só o login', async () => {
    expect((await get('/intranet/logado', await sessaoDe('negado'))).statusCode).toBe(200);
    expect((await get('/intranet/logado')).statusCode).toBe(401);
  });

  it('a auditoria da rota de módulo leva o módulo e o JSON no formato do PHP', async () => {
    const s = await sessaoDe('editor');
    await amb.app.inject({
      method: 'POST',
      url: `${API}/intranet/criar`,
      payload: { titulo: 'Ação/2026' },
      ...comSessao(s),
    });
    const [linha] = await amb.deps.banco.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.userId, ids.editor!), eq(auditLog.action, 'intranet.document_create')))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(linha).toMatchObject({
      module: 'intranet',
      entity: 'intra_documents',
      entityId: '77',
      details: '{"title":"Ação\\/2026"}',
      ipAddress: '127.0.0.1',
    });
  });
});

describe('troca obrigatória de senha', () => {
  it('só libera /me, /senha e /logout até a troca', async () => {
    const { res, sessao } = await entrar(amb.app, `${P}primeiro`, SENHA);
    expect(res.json()).toMatchObject({ etapa: 'ok', trocarSenha: true });
    const s = sessao!;
    const me = await get('/auth/me', s);
    expect(me.statusCode).toBe(200);
    expect(me.json().usuario.trocarSenha).toBe(true);
    const bloqueada = await get('/intranet/logado', s);
    expect(bloqueada.statusCode).toBe(403);
    expect(bloqueada.json().erro).toBe('troca_de_senha');

    // Na troca obrigatória a senha atual é dispensada (como no PHP).
    const troca = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/senha`,
      payload: { novaSenha: 'NovaSenha#2026', confirmacao: 'NovaSenha#2026' },
      ...comSessao(s),
    });
    expect(troca.statusCode).toBe(200);
    expect((await get('/intranet/logado', s)).statusCode).toBe(200);
  });
});

describe('logout', () => {
  it("destrói a sessão, limpa o cookie e audita 'logout'", async () => {
    const s = await sessaoDe('leitor');
    const r = await amb.app.inject({ method: 'POST', url: `${API}/auth/logout`, ...comSessao(s) });
    expect(r.statusCode).toBe(200);
    const limpo = r.cookies.find((c) => c.name === 'unificar_sessao');
    expect(limpo?.value).toBe('');
    expect((await get('/auth/me', s)).statusCode).toBe(401);
    const [linha] = await amb.deps.banco.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.userId, ids.leitor!), eq(auditLog.action, 'logout')))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(linha).toMatchObject({ module: null, entity: 'users', entityId: String(ids.leitor) });
  });

  it('logout também exige CSRF', async () => {
    const s = await sessaoDe('leitor');
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/logout`,
      cookies: { unificar_sessao: s.cookie },
    });
    expect(r.statusCode).toBe(403);
  });
});

describe('/me', () => {
  it('monta módulos, menu e permissões de quem está logado', async () => {
    const s = await sessaoDe('leitor');
    const r = await get('/auth/me', s);
    expect(r.statusCode).toBe(200);
    const me = MeResposta.parse(r.json());
    expect(me.csrf).toBe(s.csrf);
    expect(me.permissoes.intranet?.sort()).toEqual(['documents.export', 'documents.view']);
    // Só os módulos definidos no app (migracao-total.md, §6, item 2): neste
    // ambiente só a Intranet está definida, então o "Meu espaço" ('todos':
    // todo mundo tem) não aparece, embora as permissões dele venham no /me
    // (servem às regras que olham o catálogo inteiro); o RH, a pessoa nem
    // alcança. O módulo real do Meu espaço está no teste seguinte.
    expect(me.modulos.map((m) => m.slug)).toEqual(['intranet']);
    expect(me.permissoes.meu?.length).toBeGreaterThan(0);
    expect(me.permissoes.rh).toBeUndefined();
    const intra = me.modulos.find((m) => m.slug === 'intranet')!;
    expect(Object.keys(intra).sort()).toEqual(['descricao', 'icone', 'menu', 'noTopo', 'nome', 'slug']);
    expect(intra.menu).toEqual([
      {
        titulo: 'Intranet',
        itens: [
          { rotulo: 'Documentos', rota: '/intranet/documentos', icone: 'bi-files', chave: 'documents' },
        ],
      },
    ]);
    // Nenhum endereço do PHP no /me: nem o LEGACY_URL, nem um index.php.
    expect(JSON.stringify(r.json())).not.toMatch(/index\.php|legado/i);
    // As variáveis CSS saem das folhas da marca, não do JSON (XA5).
    expect(me.marca).not.toHaveProperty('variaveis');
    expect(me.tela.versao).toMatch(/^[0-9a-f]{16}$/);
  });

  it('o nome por pessoa do "Meu espaço" (display_name) vale no módulo do app', async () => {
    // O módulo real (etapa 8, com as telas): o registro aplica o display_name
    // do PHP (o primeiro nome, MS1) e o menu sai das permissões do 'todos'.
    const outro = await montarAmbiente({ modulos: [intranetComRotas, criarModuloMeu()] });
    try {
      await limparTentativas(outro.deps);
      const { sessao } = await entrar(outro.app, `${P}leitor`, SENHA);
      if (!sessao) throw new Error('login do leitor falhou');
      const r = await outro.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(sessao) });
      const me = MeResposta.parse(r.json());
      expect(me.modulos.map((m) => m.slug).sort()).toEqual(['intranet', 'meu']);
      const meu = me.modulos.find((m) => m.slug === 'meu')!;
      expect(meu.nome).toBe('Joana');
      expect(meu.menu.flatMap((s) => s.itens.map((i) => i.chave))).toEqual(
        expect.arrayContaining(['hoje', 'agenda', 'tarefas', 'notas', 'solicitacoes', 'formularios']),
      );
    } finally {
      await outro.encerrar();
    }
  });
});

describe('cabeçalhos', () => {
  it('API com Cache-Control: no-store e CSP estrita; 404 de API em JSON', async () => {
    const s = await sessaoDe('leitor');
    const r = await get('/auth/me', s);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['content-security-policy']).toContain("script-src 'self'");
    expect(r.headers['content-security-policy']).not.toMatch(/cdn|unsafe/);
    const nada = await get('/nao-existe', s);
    expect(nada.statusCode).toBe(404);
    expect(nada.json().erro).toBe('nao_encontrado');
  });
});
