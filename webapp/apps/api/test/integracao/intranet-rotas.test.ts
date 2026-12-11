/**
 * Rotas da Intranet e do cadastro de layouts, de ponta a ponta (inject):
 * matriz de permissões (cada rota × sem a chave, com a chave, admin,
 * negação individual vencendo o grupo), CSRF, validações e limites (D10),
 * versionamento e restauração (D8, D9), cópia pública (todo motivo de
 * recusa é o mesmo 404), cabeçalhos (no-store, CSP com nonce, noindex),
 * módulo desativado (R5) e o cadastro de layouts (multipart, R92-R96).
 */
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, desc, eq, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, intraDocumentVersions, intraDocuments, intraLayouts, modules, users } from '@unificar/db';
import { NOS_HTML_MAX } from '@unificar/documentos';
import { MENSAGENS_INTRANET, MENSAGENS_LAYOUTS } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { PNG_1PX, definirModuloAtivo, limparDocumentosELayouts, multipart } from '../apoio/intranet';

const P = 'tintr_';
const SENHA = 'Senha@Forte1';
let amb: AmbienteTeste;
let uploads: string;
let hash: string;
let grupoTudo: number;
let layoutPadrao: number;
let moduloTinhaLinha = false;

const TODAS_INTRANET = [
  'documents.view', 'documents.create', 'documents.edit', 'documents.delete', 'documents.publish',
  'documents.export', 'history.view', 'history.restore', 'layouts.view', 'layouts.create', 'layouts.edit',
  'layouts.delete',
]; // prettier-ignore
const LAYOUTS_DOCUMENTOS = ['layouts.view', 'layouts.create', 'layouts.edit', 'layouts.delete'];

const sessoes = new Map<string, Sessao>();
let seq = 0;

/** Usuário com exatamente estas concessões (e uma chave de outro módulo, para não ser "sem acesso nenhum"). */
async function usuario(
  chaves: { intranet?: string[]; documentos?: string[] },
  negar?: { intranet?: string[]; documentos?: string[] },
) {
  const k = JSON.stringify([chaves, negar ?? null]);
  const s = sessoes.get(k);
  if (s) return s;
  const db = amb.deps.banco.db;
  const login = `${P}u${++seq}`;
  const id = await criarUsuario(db, { username: login, hash, nome: `Pessoa ${seq}` });
  await conceder(db, 'user', id, 'chat', ['chat.view']);
  await conceder(db, 'user', id, 'intranet', chaves.intranet ?? []);
  await conceder(db, 'user', id, 'documentos', chaves.documentos ?? []);
  if (negar) {
    await adicionarAoGrupo(db, grupoTudo, id);
    await conceder(db, 'user', id, 'intranet', negar.intranet ?? [], false);
    await conceder(db, 'user', id, 'documentos', negar.documentos ?? [], false);
  }
  await limparTentativas(amb.deps);
  const { sessao } = await entrar(amb.app, login, SENHA);
  if (!sessao) throw new Error(`login falhou: ${login}`);
  sessoes.set(k, sessao);
  return sessao;
}

let adminSessao: Sessao;

async function pedir(
  s: Sessao | null,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  extra: { payload?: unknown; headers?: Record<string, string>; csrf?: string | null } = {},
) {
  const base = s ? comSessao(s) : { cookies: {}, headers: {} as Record<string, string> };
  const headers: Record<string, string> = { ...base.headers, ...(extra.headers ?? {}) };
  if (extra.csrf === null) delete headers['x-csrf-token'];
  else if (extra.csrf !== undefined) headers['x-csrf-token'] = extra.csrf;
  return amb.app.inject({
    method,
    url: `${API}${url}`,
    cookies: base.cookies,
    headers,
    ...(extra.payload !== undefined ? { payload: extra.payload as string } : {}),
  });
}

async function criarDocumento(campos: Partial<typeof intraDocuments.$inferInsert> = {}) {
  const db = amb.deps.banco.db;
  const [r] = await db.insert(intraDocuments).values({
    title: `${P}doc ${++seq}`,
    contentHtml: '<p>conteúdo</p>',
    publicToken: [...crypto.getRandomValues(new Uint8Array(16))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(''),
    layoutId: layoutPadrao,
    ...campos,
  });
  await db.insert(intraDocumentVersions).values({
    documentId: r.insertId,
    version: 1,
    title: campos.title ?? `${P}doc ${seq}`,
    contentHtml: campos.contentHtml ?? '<p>conteúdo</p>',
    layoutId: campos.layoutId === undefined ? layoutPadrao : campos.layoutId,
  });
  return r.insertId;
}

async function criarLayout(campos: Partial<typeof intraLayouts.$inferInsert> = {}) {
  const [r] = await amb.deps.banco.db.insert(intraLayouts).values({ name: `${P}layout ${++seq}`, ...campos });
  return r.insertId;
}

beforeAll(async () => {
  uploads = await mkdtemp(join(tmpdir(), 'unificar-uploads-'));
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: uploads, PDF_SEM_SANDBOX: '1' } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentosELayouts(db, P);
  hash = await gerarHashSenha(SENHA);
  grupoTudo = await criarGrupo(db, `${P}tudo`);
  await conceder(db, 'group', grupoTudo, 'intranet', TODAS_INTRANET);
  await conceder(db, 'group', grupoTudo, 'documentos', LAYOUTS_DOCUMENTOS);
  const id = await criarUsuario(db, { username: `${P}admin`, hash, admin: true, nome: 'Admin Teste' });
  void id;
  await limparTentativas(amb.deps);
  adminSessao = (await entrar(amb.app, `${P}admin`, SENHA)).sessao!;
  const [padrao] = await db
    .select()
    .from(intraLayouts)
    .where(sql`${intraLayouts.isDefault} = 1 AND ${intraLayouts.active} = 1`);
  layoutPadrao = padrao!.id;
  moduloTinhaLinha = (await db.select().from(modules).where(eq(modules.slug, 'intranet'))).length > 0;
});

afterAll(async () => {
  const db = amb.deps.banco.db;
  await definirModuloAtivo(db, 'intranet', true);
  if (!moduloTinhaLinha) await db.delete(modules).where(eq(modules.slug, 'intranet'));
  await db
    .update(intraLayouts)
    .set({ isDefault: true, active: true })
    .where(eq(intraLayouts.id, layoutPadrao));
  await limparDocumentosELayouts(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
  await rm(uploads, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Matriz de permissões
// ---------------------------------------------------------------------------

interface Rota {
  nome: string;
  metodo: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Monta a URL (e o corpo) para cada tentativa — tentativas que apagam pedem um alvo novo. */
  montar: () => Promise<{ url: string; payload?: unknown; headers?: Record<string, string> }>;
  /** Chaves da Intranet exigidas (todas). */
  intranet?: string[];
  /** Ação de layouts.<ação> (qualquer módulo que declare o recurso). */
  layouts?: 'view' | 'create' | 'edit' | 'delete';
}

const corpoDoc = () => JSON.stringify({ titulo: `${P}matriz ${++seq}`, conteudoHtml: '<p>m</p>' });
const json = { 'content-type': 'application/json' };

const ROTAS: Rota[] = [
  {
    nome: 'lista',
    metodo: 'GET',
    intranet: ['documents.view'],
    montar: async () => ({ url: '/intranet/documentos' }),
  },
  {
    nome: 'excluir',
    metodo: 'DELETE',
    intranet: ['documents.delete', 'documents.view'],
    montar: async () => ({ url: `/intranet/documentos/${await criarDocumento()}` }),
  },
  {
    nome: 'editor novo',
    metodo: 'GET',
    intranet: ['documents.create'],
    montar: async () => ({ url: '/intranet/editor' }),
  },
  {
    nome: 'editor',
    metodo: 'GET',
    intranet: ['documents.edit'],
    montar: async () => ({ url: `/intranet/editor/${await criarDocumento()}` }),
  },
  {
    nome: 'criar',
    metodo: 'POST',
    intranet: ['documents.create'],
    montar: async () => ({ url: '/intranet/documentos', payload: corpoDoc(), headers: json }),
  },
  {
    nome: 'salvar',
    metodo: 'PUT',
    intranet: ['documents.edit'],
    montar: async () => ({
      url: `/intranet/documentos/${await criarDocumento()}`,
      payload: corpoDoc(),
      headers: json,
    }),
  },
  {
    nome: 'histórico',
    metodo: 'GET',
    intranet: ['history.view'],
    montar: async () => ({ url: `/intranet/documentos/${await criarDocumento()}/historico` }),
  },
  {
    nome: 'restaurar',
    metodo: 'POST',
    intranet: ['history.restore', 'history.view'],
    montar: async () => ({ url: `/intranet/documentos/${await criarDocumento()}/versoes/1/restaurar` }),
  },
  {
    nome: 'visualização (ver)',
    metodo: 'GET',
    intranet: ['documents.view'],
    montar: async () => ({ url: `/intranet/documentos/${await criarDocumento()}/visualizacao?modo=ver` }),
  },
  {
    nome: 'visualização (imprimir)',
    metodo: 'GET',
    intranet: ['documents.export'],
    montar: async () => ({
      url: `/intranet/documentos/${await criarDocumento()}/visualizacao?modo=imprimir`,
    }),
  },
  {
    nome: 'página do papel',
    metodo: 'GET',
    intranet: ['documents.view'],
    montar: async () => ({ url: `/intranet/documentos/${await criarDocumento()}/pagina` }),
  },
  {
    nome: 'página do papel (imprimir)',
    metodo: 'GET',
    intranet: ['documents.export'],
    montar: async () => ({ url: `/intranet/documentos/${await criarDocumento()}/pagina?modo=imprimir` }),
  },
  {
    nome: 'PDF do servidor',
    metodo: 'GET',
    intranet: ['documents.export'],
    montar: async () => ({ url: `/intranet/documentos/${await criarDocumento()}/pdf` }),
  },
  {
    nome: 'pré-visualização de layout (Intranet)',
    metodo: 'GET',
    intranet: ['layouts.view'],
    montar: async () => ({ url: `/intranet/layouts/${layoutPadrao}/previa` }),
  },
  { nome: 'layouts: lista', metodo: 'GET', layouts: 'view', montar: async () => ({ url: '/layouts' }) },
  {
    nome: 'layouts: resumo',
    metodo: 'GET',
    layouts: 'view',
    montar: async () => ({ url: `/layouts/${layoutPadrao}/resumo` }),
  },
  {
    nome: 'layouts: prévia',
    metodo: 'GET',
    layouts: 'view',
    montar: async () => ({ url: `/layouts/${layoutPadrao}/previa` }),
  },
  {
    nome: 'layouts: formulário',
    metodo: 'GET',
    layouts: 'edit',
    montar: async () => ({ url: `/layouts/${layoutPadrao}` }),
  },
  {
    nome: 'layouts: criar',
    metodo: 'POST',
    layouts: 'create',
    montar: async () => {
      const m = multipart({ nome: `${P}novo ${++seq}` });
      return { url: '/layouts', payload: m.payload, headers: m.headers };
    },
  },
  {
    nome: 'layouts: salvar',
    metodo: 'PUT',
    layouts: 'edit',
    montar: async () => {
      const m = multipart({ nome: `${P}editado ${++seq}` });
      return { url: `/layouts/${await criarLayout()}`, payload: m.payload, headers: m.headers };
    },
  },
  {
    nome: 'layouts: excluir',
    metodo: 'DELETE',
    layouts: 'delete',
    montar: async () => ({ url: `/layouts/${await criarLayout()}` }),
  },
];

describe('matriz de permissões: cada rota × sem a chave, com a chave, admin, negação individual', () => {
  for (const r of ROTAS) {
    it(r.nome, async () => {
      const tentar = async (s: Sessao) => {
        const m = await r.montar();
        return pedir(s, r.metodo, m.url, { payload: m.payload, headers: m.headers });
      };
      const msg = r.layouts
        ? MENSAGENS_LAYOUTS.semPermissao
        : 'Você não tem permissão para esta ação. Solicite ao administrador.';

      // sem a chave
      const sem = await tentar(
        await usuario({ intranet: ['documents.view'].filter((k) => !r.intranet?.includes(k)) }),
      );
      expect(sem.statusCode, 'sem a chave').toBe(403);
      expect(sem.json()).toEqual({ erro: 'permissao', mensagem: msg });

      // com a chave (para layouts, a chave do módulo Documentos também serve)
      const com = await tentar(
        await usuario(r.layouts ? { documentos: [`layouts.${r.layouts}`] } : { intranet: r.intranet! }),
      );
      expect(com.statusCode, `com a chave: ${com.body.slice(0, 200)}`).toBeLessThan(400);

      // admin global
      const adm = await tentar(adminSessao);
      expect(adm.statusCode, `admin: ${adm.body.slice(0, 200)}`).toBeLessThan(400);

      // negação individual vence a concessão do grupo
      const neg = await tentar(
        await usuario(
          {},
          r.layouts
            ? { intranet: [`layouts.${r.layouts}`], documentos: [`layouts.${r.layouts}`] }
            : { intranet: [r.intranet![0]!] },
        ),
      );
      expect(neg.statusCode, 'negação individual').toBe(403);

      // as rotas que no PHP exigem DUAS chaves: só a primeira não basta
      if (r.intranet && r.intranet.length > 1) {
        const so1 = await tentar(await usuario({ intranet: [r.intranet[0]!] }));
        expect(so1.statusCode, 'só a chave da rota').toBe(403);
        const negSegunda = await tentar(await usuario({}, { intranet: [r.intranet[1]!] }));
        expect(negSegunda.statusCode, 'negação da segunda chave').toBe(403);
      }
    });
  }

  it('sem sessão: 401 em todas as rotas autenticadas', async () => {
    for (const r of ROTAS) {
      const m = await r.montar();
      const res = await pedir(null, r.metodo, m.url, { payload: m.payload, headers: m.headers });
      expect(res.statusCode, r.nome).toBe(401);
    }
  });
});

// ---------------------------------------------------------------------------
// CSRF
// ---------------------------------------------------------------------------

describe('CSRF em toda gravação', () => {
  for (const r of ROTAS.filter((x) => x.metodo !== 'GET')) {
    it(`${r.metodo} ${r.nome}: sem token e com token errado → 403, nada gravado`, async () => {
      const db = amb.deps.banco.db;
      const antes = await db.select({ n: sql<number>`COUNT(*)` }).from(auditLog);
      for (const csrf of [null, 'f'.repeat(64)]) {
        const m = await r.montar();
        const res = await pedir(adminSessao, r.metodo, m.url, {
          payload: m.payload,
          headers: m.headers,
          csrf,
        });
        expect(res.statusCode).toBe(403);
        expect(res.json().erro).toBe('csrf');
      }
      const depois = await db.select({ n: sql<number>`COUNT(*)` }).from(auditLog);
      expect(Number(depois[0]!.n)).toBe(Number(antes[0]!.n));
    });
  }

  it('origem de outro site → 403', async () => {
    const res = await pedir(adminSessao, 'POST', '/intranet/documentos', {
      payload: corpoDoc(),
      headers: { ...json, origin: 'https://atacante.exemplo' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().erro).toBe('origem');
  });
});

// ---------------------------------------------------------------------------
// Gravação: validações, limites, versionamento, auditoria
// ---------------------------------------------------------------------------

async function salvar(s: Sessao, id: number | null, corpo: Record<string, unknown>) {
  return pedir(s, id ? 'PUT' : 'POST', id ? `/intranet/documentos/${id}` : '/intranet/documentos', {
    payload: JSON.stringify(corpo),
    headers: json,
  });
}

async function ultimaAuditoria(acao: string, entidadeId: number | string) {
  const [a] = await amb.deps.banco.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.action, acao), eq(auditLog.entityId, String(entidadeId))))
    .orderBy(desc(auditLog.id))
    .limit(1);
  return a;
}

describe('validações e limites (R26, D10)', () => {
  it('título vazio, sem layout ativo, título > 200, nota > 255, na ordem do PHP', async () => {
    const db = amb.deps.banco.db;
    const val = (
      r: { statusCode: number; json: () => { erro: string; mensagem: string } },
      mensagem: string,
    ) => {
      expect(r.statusCode).toBe(422);
      expect(r.json()).toEqual({ erro: 'validacao', mensagem });
    };
    val(
      await salvar(adminSessao, null, { titulo: '   ', conteudoHtml: '<p>x</p>' }),
      MENSAGENS_INTRANET.informeTitulo,
    );
    val(await salvar(adminSessao, null, { titulo: 'x'.repeat(201) }), MENSAGENS_INTRANET.tituloLongo);
    // 200 caracteres multibyte cabem (o MariaDB conta caracteres, não bytes)
    const ok = await salvar(adminSessao, null, { titulo: `${P}${'ç'.repeat(200 - P.length)}` });
    expect(ok.statusCode).toBe(200);
    val(
      await salvar(adminSessao, null, { titulo: `${P}n`, nota: 'n'.repeat(256) }),
      MENSAGENS_INTRANET.notaLonga,
    );
    // sem layout ativo: o título vazio continua vindo antes
    await db.update(intraLayouts).set({ active: false });
    try {
      val(await salvar(adminSessao, null, { titulo: '' }), MENSAGENS_INTRANET.informeTitulo);
      val(await salvar(adminSessao, null, { titulo: `${P}sem layout` }), MENSAGENS_INTRANET.semLayoutAtivo);
    } finally {
      await db.update(intraLayouts).set({ active: true }).where(eq(intraLayouts.id, layoutPadrao));
    }
    // fid-09: título acima do antigo teto do Zod (4096) também recebe a mensagem do D10
    val(await salvar(adminSessao, null, { titulo: 'x'.repeat(4097) }), MENSAGENS_INTRANET.tituloLongo);
    val(
      await salvar(adminSessao, null, { titulo: `${P}n`, nota: 'n'.repeat(5000) }),
      MENSAGENS_INTRANET.notaLonga,
    );
    // fora do Zod (abuso, acima de 1 milhão de caracteres): 400 genérico
    const abuso = await salvar(adminSessao, null, { titulo: 'x'.repeat(1_000_001) });
    expect(abuso.statusCode).toBe(400);
  });

  it('fonte ou tamanho da lista do layout maiores que a coluna → 422 com mensagem; nada gravado (D10, fid-04)', async () => {
    const fonteLonga = `Fonte ${'Longa'.repeat(16)}`; // 86 caracteres: a lista do layout aceita, a coluna (80) não
    const layout = await criarLayout({
      fonts: JSON.stringify(['Arial', fonteLonga]),
      fontSizes: JSON.stringify(['12pt', '123456789012pt']),
    });
    const titulo = `${P}fonte longa`;
    const base = { titulo, conteudoHtml: '<p>x</p>', layoutId: layout };
    const rf = await salvar(adminSessao, null, { ...base, fonte: fonteLonga, tamanho: '12pt' });
    expect(rf.statusCode).toBe(422);
    expect(rf.json()).toEqual({ erro: 'validacao', mensagem: MENSAGENS_INTRANET.fonteLonga });
    const rt = await salvar(adminSessao, null, { ...base, fonte: 'Arial', tamanho: '123456789012pt' });
    expect(rt.statusCode).toBe(422);
    expect(rt.json()).toEqual({ erro: 'validacao', mensagem: MENSAGENS_INTRANET.tamanhoLongo });
    const n = await amb.deps.banco.db.select().from(intraDocuments).where(eq(intraDocuments.title, titulo));
    expect(n).toHaveLength(0);
    // as da lista que cabem continuam valendo
    const ok = await salvar(adminSessao, null, { ...base, fonte: 'Arial', tamanho: '12pt' });
    expect(ok.statusCode).toBe(200);
  });

  it('conteúdo acima de 16 MB em UTF-8 → 422 conteudoGrande; nada gravado', async () => {
    const titulo = `${P}grande`;
    const res = await salvar(adminSessao, null, { titulo, conteudoHtml: 'ç'.repeat(8_400_000) });
    expect(res.statusCode).toBe(422);
    expect(res.json().mensagem).toBe(MENSAGENS_INTRANET.conteudoGrande);
    const n = await amb.deps.banco.db.select().from(intraDocuments).where(eq(intraDocuments.title, titulo));
    expect(n).toHaveLength(0);
  }, 60_000);

  it('conteúdo e capa só ASCII (imagem colada em base64) acima de 16 MB → a mensagem do D10, não o 400 genérico (fid-09)', async () => {
    const titulo = `${P}grande ascii`;
    const imagem = `<p><img src="data:image/png;base64,${'A'.repeat(16_777_216)}"></p>`;
    const rc = await salvar(adminSessao, null, { titulo, conteudoHtml: imagem });
    expect(rc.statusCode).toBe(422);
    expect(rc.json()).toEqual({ erro: 'validacao', mensagem: MENSAGENS_INTRANET.conteudoGrande });
    const capa = await criarLayout({ kind: 'cover' });
    const rk = await salvar(adminSessao, null, {
      titulo,
      conteudoHtml: '<p>x</p>',
      capaLayoutId: capa,
      capaHtml: imagem,
    });
    expect(rk.statusCode).toBe(422);
    expect(rk.json()).toEqual({ erro: 'validacao', mensagem: MENSAGENS_INTRANET.capaGrande });
    const n = await amb.deps.banco.db.select().from(intraDocuments).where(eq(intraDocuments.title, titulo));
    expect(n).toHaveLength(0);
  }, 120_000);

  it('marcação densa (8 MB de <p>a</p>) → 422 conteudoDenso em vez de esgotar o heap; a API continua de pé (seg-08)', async () => {
    const titulo = `${P}denso`;
    const t0 = Date.now();
    const res = await salvar(adminSessao, null, { titulo, conteudoHtml: '<p>a</p>'.repeat(1_048_576) });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({
      erro: 'validacao',
      mensagem: MENSAGENS_INTRANET.conteudoDenso(NOS_HTML_MAX),
    });
    expect(Date.now() - t0).toBeLessThan(10_000);
    const capa = await criarLayout({ kind: 'cover' });
    const rk = await salvar(adminSessao, null, {
      titulo,
      conteudoHtml: '<p>x</p>',
      capaLayoutId: capa,
      capaHtml: '<p>a</p>'.repeat(1_048_576),
    });
    expect(rk.statusCode).toBe(422);
    expect(rk.json().mensagem).toBe(MENSAGENS_INTRANET.capaDensa(NOS_HTML_MAX));
    expect((await amb.app.inject({ method: 'GET', url: `${API}/healthz` })).statusCode).toBe(200);
    const n = await amb.deps.banco.db.select().from(intraDocuments).where(eq(intraDocuments.title, titulo));
    expect(n).toHaveLength(0);
  }, 60_000);

  it('o mesmo documento denso gravado por fora (SQL/PHP): 422 html_pesado na leitura, inclusive na cópia pública (seg-08)', async () => {
    const db = amb.deps.banco.db;
    const token = 'd'.repeat(32);
    const [r] = await db.insert(intraDocuments).values({
      title: `${P}denso por fora`,
      contentHtml: '<p>a</p>'.repeat(1_048_576),
      publicToken: token,
      layoutId: layoutPadrao,
      status: 'published',
      isPublic: true,
    });
    const recusa = { erro: 'html_pesado', mensagem: MENSAGENS_INTRANET.documentoDenso(NOS_HTML_MAX) };
    const pub = await amb.app.inject({
      method: 'GET',
      url: `${API}/publico/intranet/documento/pagina?token=${token}`,
    });
    expect(pub.statusCode).toBe(422);
    expect(pub.json()).toEqual(recusa);
    const pag = await pedir(adminSessao, 'GET', `/intranet/documentos/${r.insertId}/pagina`);
    expect(pag.statusCode).toBe(422);
    expect(pag.json()).toEqual(recusa);
    expect((await pedir(adminSessao, 'GET', `/intranet/editor/${r.insertId}`)).statusCode).toBe(422);
    expect((await amb.app.inject({ method: 'GET', url: `${API}/healthz` })).statusCode).toBe(200);
  }, 60_000);

  it('aninhamento profundo (20 000 <div>) grava e abre — antes, 500 com a pilha estourada (seg-13)', async () => {
    const titulo = `${P}profundo`;
    const fundo = `${'<div>'.repeat(20_000)}FUNDO`;
    const res = await salvar(adminSessao, null, { titulo, conteudoHtml: fundo });
    expect(res.statusCode).toBe(200);
    const id = res.json<{ id: number }>().id;
    const [d] = await amb.deps.banco.db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    expect(d!.contentHtml!.match(/<div>/g)).toHaveLength(20_000);
    // gravado por fora, com a cópia pública ligada: a leitura anônima também abre
    const token = 'e'.repeat(32);
    await amb.deps.banco.db
      .update(intraDocuments)
      .set({
        contentHtml: `${'<div>'.repeat(20_000)}POR FORA`,
        status: 'published',
        isPublic: true,
        publicToken: token,
      })
      .where(eq(intraDocuments.id, id));
    const pub = await amb.app.inject({
      method: 'GET',
      url: `${API}/publico/intranet/documento/pagina?token=${token}`,
    });
    expect(pub.statusCode).toBe(200);
    expect(pub.body).toContain('POR FORA');
  }, 60_000);

  it('documento inexistente: 404 no editor, na gravação, no histórico e na visualização (depois da permissão — D1)', async () => {
    for (const [m, url] of [
      ['GET', '/intranet/editor/999999'],
      ['PUT', '/intranet/documentos/999999'],
      ['GET', '/intranet/documentos/999999/historico'],
      ['GET', '/intranet/documentos/999999/visualizacao'],
      ['GET', '/intranet/documentos/999999/pagina'],
      ['POST', '/intranet/documentos/999999/versoes/1/restaurar'],
    ] as const) {
      const res = await pedir(adminSessao, m, url, m === 'PUT' ? { payload: corpoDoc(), headers: json } : {});
      expect(res.statusCode, url).toBe(404);
      expect(res.json()).toEqual({
        erro: 'nao_encontrado',
        mensagem: MENSAGENS_INTRANET.documentoNaoEncontrado,
      });
    }
    // sem permissão, o mesmo id inexistente dá 403 (não revela quais ids existem)
    const s = await usuario({ intranet: ['documents.view'] });
    expect((await pedir(s, 'GET', '/intranet/editor/999999')).statusCode).toBe(403);
  });
});

describe('criar, salvar, versionar e restaurar (R30-R35, R39-R47, D8, D9)', () => {
  it('fluxo completo com auditoria no formato do PHP', async () => {
    const db = amb.deps.banco.db;
    const s = adminSessao;
    // criação: v1, nota padrão, token de 32 hex, rascunho (admin pode publicar, mas não pediu)
    const r1 = await salvar(s, null, {
      titulo: `${P}fluxo`,
      conteudoHtml: '<p onclick="x">Olá <script>alert(1)</script>mundo</p>',
      nota: '0',
    });
    expect(r1.json()).toMatchObject({
      versaoAtual: 1,
      versaoRegistrada: true,
      mensagem: 'Documento criado (v1).',
    });
    const id = r1.json().id as number;
    let [doc] = await db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    expect(doc!.publicToken).toMatch(/^[0-9a-f]{32}$/);
    expect(doc!.contentHtml).toBe('<p>Olá mundo</p>');
    expect(doc!.status).toBe('draft');
    let versoes = await db
      .select()
      .from(intraDocumentVersions)
      .where(eq(intraDocumentVersions.documentId, id));
    expect(versoes.map((v) => [v.version, v.note])).toEqual([[1, 'Criação do documento']]);
    let a = await ultimaAuditoria('intranet.document_create', id);
    expect(a).toMatchObject({
      module: 'intranet',
      entity: 'intra_documents',
      details: `{"title":"${P}fluxo"}`,
    });

    // salvar sem alteração: não cria versão, updated_at não muda (R33), auditoria {v, note}
    await db.execute(sql`UPDATE intra_documents SET updated_at = '2020-01-01 00:00:00' WHERE id = ${id}`);
    const r2 = await salvar(s, id, {
      titulo: `${P}fluxo`,
      conteudoHtml: '<p>Olá mundo</p>',
      nota: ' só olhei ',
    });
    expect(r2.json()).toMatchObject({
      versaoAtual: 1,
      versaoRegistrada: false,
      mensagem: 'Documento salvo (sem alterações de conteúdo).',
    });
    [doc] = await db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    expect(doc!.updatedAt).toBe('2020-01-01 00:00:00');
    a = await ultimaAuditoria('intranet.document_update', id);
    expect(a!.details).toBe('{"v":1,"note":"só olhei"}');

    // só status e cópia pública: também não cria versão (R31)
    const r3 = await salvar(s, id, {
      titulo: `${P}fluxo`,
      conteudoHtml: '<p>Olá mundo</p>',
      status: 'published',
      publico: true,
    });
    expect(r3.json().versaoRegistrada).toBe(false);
    [doc] = await db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    expect([doc!.status, doc!.isPublic]).toEqual(['published', true]);

    // com alteração: v2, nota vazia → NULL
    const r4 = await salvar(s, id, {
      titulo: `${P}fluxo`,
      conteudoHtml: '<p>Texto novo</p>',
      status: 'published',
      publico: true,
    });
    expect(r4.json()).toMatchObject({
      versaoAtual: 2,
      versaoRegistrada: true,
      mensagem: 'Documento salvo — versão v2 registrada.',
    });

    // sem documents.publish: mantém status e is_public atuais (R29)
    const editor = await usuario({ intranet: ['documents.edit', 'documents.view'] });
    const r5 = await salvar(editor, id, {
      titulo: `${P}fluxo`,
      conteudoHtml: '<p>Texto do editor</p>',
      status: 'draft',
      publico: false,
    });
    expect(r5.json().versaoAtual).toBe(3);
    [doc] = await db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    expect([doc!.status, doc!.isPublic]).toEqual(['published', true]);

    // restaurar v1 → v4, nota "Restauração da versão v1", auditoria {restored, new}
    const r6 = await pedir(s, 'POST', `/intranet/documentos/${id}/versoes/1/restaurar`);
    expect(r6.json()).toEqual({
      restaurado: true,
      versaoRestaurada: 1,
      novaVersao: 4,
      mensagem: 'Versão v1 restaurada como v4.',
    });
    [doc] = await db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    expect(doc!.contentHtml).toBe('<p>Olá mundo</p>');
    expect([doc!.status, doc!.isPublic]).toEqual(['published', true]); // intocados
    a = await ultimaAuditoria('intranet.document_restore', id);
    expect(a!.details).toBe('{"restored":1,"new":4}');

    // restaurar a versão atual por POST direto funciona; versão inexistente não faz nada
    expect((await pedir(s, 'POST', `/intranet/documentos/${id}/versoes/4/restaurar`)).json().novaVersao).toBe(
      5,
    );
    expect((await pedir(s, 'POST', `/intranet/documentos/${id}/versoes/99/restaurar`)).json()).toEqual({
      restaurado: false,
      mensagem: null,
    });

    // histórico em ordem decrescente, com autor e notas
    const h = await pedir(s, 'GET', `/intranet/documentos/${id}/historico`);
    expect(h.json().versoes.map((v: { versao: number }) => v.versao)).toEqual([5, 4, 3, 2, 1]);
    expect(h.json().versoes[1]).toMatchObject({ nota: 'Restauração da versão v1', autor: 'Admin Teste' });

    // excluir: versões vão junto; auditoria {title}; inexistente não faz nada
    const d = await pedir(s, 'DELETE', `/intranet/documentos/${id}`);
    expect(d.json()).toEqual({ excluido: true, mensagem: 'Documento excluído.' });
    versoes = await db.select().from(intraDocumentVersions).where(eq(intraDocumentVersions.documentId, id));
    expect(versoes).toHaveLength(0);
    a = await ultimaAuditoria('intranet.document_delete', id);
    expect(a!.details).toBe(`{"title":"${P}fluxo"}`);
    expect((await pedir(s, 'DELETE', `/intranet/documentos/${id}`)).json()).toEqual({
      excluido: false,
      mensagem: null,
    });
  });

  it('D9: restaurar versão cujo layout foi excluído → layout NULL, sem versão órfã', async () => {
    const db = amb.deps.banco.db;
    const lid = await criarLayout();
    const id = await criarDocumento({ layoutId: lid });
    await db.update(intraDocuments).set({ layoutId: layoutPadrao }).where(eq(intraDocuments.id, id));
    await db.delete(intraLayouts).where(eq(intraLayouts.id, lid));
    const r = await pedir(adminSessao, 'POST', `/intranet/documentos/${id}/versoes/1/restaurar`);
    expect(r.statusCode).toBe(200);
    const [doc] = await db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    expect([doc!.layoutId, doc!.currentVersion]).toEqual([null, 2]);
    // e o documento continua salvável (no PHP ele travava de vez)
    expect(
      (await salvar(adminSessao, id, { titulo: `${P}d9`, conteudoHtml: '<p>a</p>' })).json().versaoAtual,
    ).toBe(3);
  });

  it('D8: dois salvamentos ao mesmo tempo viram duas versões em sequência', async () => {
    const id = await criarDocumento();
    const [a, b] = await Promise.all([
      salvar(adminSessao, id, { titulo: `${P}conc`, conteudoHtml: '<p>A</p>' }),
      salvar(adminSessao, id, { titulo: `${P}conc`, conteudoHtml: '<p>B</p>' }),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect([a.json().versaoAtual, b.json().versaoAtual].sort()).toEqual([2, 3]);
  });

  it('versão antiga exige history.view; versão inexistente mostra a atual sem aviso (R49)', async () => {
    const id = await criarDocumento();
    await salvar(adminSessao, id, { titulo: `${P}vers`, conteudoHtml: '<p>v2</p>' });
    const leitor = await usuario({ intranet: ['documents.view'] });
    expect((await pedir(leitor, 'GET', `/intranet/documentos/${id}/visualizacao?v=1`)).statusCode).toBe(403);
    expect((await pedir(leitor, 'GET', `/intranet/documentos/${id}/visualizacao?v=2`)).statusCode).toBe(200);
    expect((await pedir(leitor, 'GET', `/intranet/documentos/${id}/visualizacao?v=lixo`)).statusCode).toBe(
      200,
    );
    const v1 = await pedir(adminSessao, 'GET', `/intranet/documentos/${id}/visualizacao?v=1`);
    expect(v1.json()).toMatchObject({
      versao: 1,
      versaoAtual: 2,
      versaoDoHistorico: true,
      podeEditar: false,
    });
    const v9 = await pedir(adminSessao, 'GET', `/intranet/documentos/${id}/visualizacao?v=9`);
    expect(v9.json()).toMatchObject({ versao: 2, versaoDoHistorico: false, podeEditar: true });
  });
});

// ---------------------------------------------------------------------------
// Cabeçalhos e cópia pública
// ---------------------------------------------------------------------------

describe('cabeçalhos', () => {
  it('JSON e papel com no-store; papel com CSP de nonce, sem noindex', async () => {
    const id = await criarDocumento({ contentHtml: '<p>papel</p>' });
    const j = await pedir(adminSessao, 'GET', `/intranet/documentos/${id}/visualizacao`);
    expect(j.headers['cache-control']).toBe('no-store');
    const p = await pedir(adminSessao, 'GET', `/intranet/documentos/${id}/pagina`);
    expect(p.statusCode).toBe(200);
    expect(p.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(p.headers['cache-control']).toBe('no-store');
    expect(p.headers['x-robots-tag']).toBeUndefined();
    const csp = String(p.headers['content-security-policy']);
    const nonce = /style-src 'nonce-([^']+)'/.exec(csp)![1]!;
    expect(csp).toContain(`script-src 'nonce-${nonce}'`);
    expect(csp).toContain("default-src 'none'");
    // seg-01 (Documentos): sem 'self' — só data: e as pastas das imagens dos layouts.
    expect(csp).toContain(
      'img-src data: http://localhost:5173/uploads/layouts/ http://localhost:5173/uploads/intranet/;',
    );
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(p.body).toContain(`<style nonce="${nonce}">`);
    expect(p.body).toContain(`<script nonce="${nonce}">`);
    expect(p.body).not.toContain('intra-toolbar"'); // sem barra (D7)
    expect(p.body).not.toContain('window.print()');
    // nonce novo a cada resposta
    const p2 = await pedir(adminSessao, 'GET', `/intranet/documentos/${id}/pagina`);
    expect(p2.headers['content-security-policy']).not.toBe(csp);
  });
});

describe('cópia pública (R55-R57, D14, D15)', () => {
  const pub = (token: string, pagina = false) =>
    amb.app.inject({
      method: 'GET',
      url: `${API}/publico/intranet/documento${pagina ? '/pagina' : ''}?token=${encodeURIComponent(token)}`,
    });

  it('publicado e público: abre sem login, com noindex e sem Set-Cookie', async () => {
    const id = await criarDocumento({
      status: 'published',
      isPublic: true,
      contentHtml: '<p>público <img src=x onerror=alert(1)></p>',
    });
    const [doc] = await amb.deps.banco.db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    const j = await pub(doc!.publicToken);
    expect(j.statusCode).toBe(200);
    expect(j.json()).toEqual({ titulo: doc!.title });
    const p = await pub(doc!.publicToken, true);
    expect(p.statusCode).toBe(200);
    expect(p.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(p.headers['set-cookie']).toBeUndefined();
    expect(p.headers['cache-control']).toBe('no-store');
    expect(p.body).toContain('público');
    expect(p.body).not.toContain('onerror');
    // caracteres fora de [a-f0-9] são removidos, não recusados (R55)
    expect((await pub(doc!.publicToken.split('').join('-'))).statusCode).toBe(200);
  });

  it('rascunho, não público, token errado, token de outro documento: o MESMO 404', async () => {
    const db = amb.deps.banco.db;
    const tokenDe = async (id: number) =>
      (await db.select().from(intraDocuments).where(eq(intraDocuments.id, id)))[0]!.publicToken;
    const rascunho = await tokenDe(await criarDocumento({ status: 'draft', isPublic: true }));
    const naoPublico = await tokenDe(await criarDocumento({ status: 'published', isPublic: false }));
    const outro = await tokenDe(await criarDocumento({ status: 'draft', isPublic: false }));
    const casos = [rascunho, naoPublico, 'ab'.repeat(16), outro, '', 'ZZZ', rascunho.toUpperCase()];
    for (const pagina of [false, true]) {
      const respostas = await Promise.all(casos.map((t) => pub(t, pagina)));
      const forma = respostas.map((r) => ({
        status: r.statusCode,
        corpo: r.body,
        cabecalhos: Object.keys(r.headers)
          .filter(
            (h) => !['date', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'content-length'].includes(h),
          )
          .sort()
          .map((h) => `${h}: ${String(r.headers[h])}`),
      }));
      expect(forma[0]!.status).toBe(404);
      expect(forma[0]!.corpo).toBe(
        JSON.stringify({ erro: 'nao_encontrado', mensagem: MENSAGENS_INTRANET.copiaIndisponivelTexto }),
      );
      for (const f of forma) expect(f).toEqual(forma[0]);
    }
  });

  it('o token nunca vai no caminho da URL (D14) e não há auditoria', async () => {
    const id = await criarDocumento({ status: 'published', isPublic: true });
    const [doc] = await amb.deps.banco.db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    const caminho = await amb.app.inject({
      method: 'GET',
      url: `${API}/publico/intranet/documento/${doc!.publicToken}`,
    });
    expect(caminho.statusCode).toBe(404);
    // Só as linhas deste documento: num banco já usado (o do e2e, por exemplo),
    // um login de um usuário com o mesmo número também tem entity_id igual.
    const n = await amb.deps.banco.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'intra_documents'), eq(auditLog.entityId, String(id))));
    expect(n).toHaveLength(0);
  });
});

describe('módulo desativado (R5)', () => {
  it('404 "Módulo não encontrado ou desativado." nas rotas autenticadas e na cópia pública', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento({ status: 'published', isPublic: true });
    const [doc] = await db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    await definirModuloAtivo(db, 'intranet', false);
    try {
      const a = await pedir(adminSessao, 'GET', '/intranet/documentos');
      const b = await amb.app.inject({
        method: 'GET',
        url: `${API}/publico/intranet/documento?token=${doc!.publicToken}`,
      });
      for (const r of [a, b]) {
        expect(r.statusCode).toBe(404);
        expect(r.json().mensagem).toBe('Módulo não encontrado ou desativado.');
      }
      // o cadastro de layouts é do núcleo: continua (R89, "mesmo com o módulo desativado")
      expect((await pedir(adminSessao, 'GET', '/layouts')).statusCode).toBe(200);
    } finally {
      await definirModuloAtivo(db, 'intranet', true);
    }
  });

  it('o 404 vem antes da sessão e da permissão, como o index.php (fid-07)', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento();
    const semNada = await usuario({}); // só chat:chat.view
    const leitor = await usuario({ intranet: ['documents.view', 'documents.export'] });
    await definirModuloAtivo(db, 'intranet', false);
    try {
      const desativado = { erro: 'nao_encontrado', mensagem: MENSAGENS_INTRANET.moduloDesativado };
      for (const [quem, s, urls] of [
        ['sem permissão', semNada, ['/intranet/documentos', '/intranet/editor']],
        ['só documents.view', leitor, ['/intranet/editor', `/intranet/documentos/${id}/historico`]],
        ['sem sessão', null, ['/intranet/documentos', '/intranet/editor']],
      ] as const) {
        for (const url of urls) {
          const r = await pedir(s, 'GET', url);
          expect(r.statusCode, `${quem} ${url}`).toBe(404);
          expect(r.json(), `${quem} ${url}`).toEqual(desativado);
        }
      }
      // gravação sem CSRF também: o módulo vem antes (no PHP, o token é conferido dentro do módulo)
      const semCsrf = await pedir(leitor, 'POST', '/intranet/documentos', {
        payload: corpoDoc(),
        headers: json,
        csrf: null,
      });
      expect(semCsrf.statusCode).toBe(404);
      // o /me diz que está desativado: a tela responde 404 antes de "sem acesso"
      const me = await pedir(semNada, 'GET', '/auth/me');
      expect(me.json<{ modulosDesativados: string[] }>().modulosDesativados).toContain('intranet');
    } finally {
      await definirModuloAtivo(db, 'intranet', true);
    }
    // ativo de novo: a ordem de sempre (sem sessão 401, sem permissão 403)
    expect((await pedir(null, 'GET', '/intranet/documentos')).statusCode).toBe(401);
    expect((await pedir(semNada, 'GET', '/intranet/documentos')).statusCode).toBe(403);
    const me = await pedir(semNada, 'GET', '/auth/me');
    expect(me.json<{ modulosDesativados: string[] }>().modulosDesativados).not.toContain('intranet');
  });

  it('troca obrigatória de senha vem antes do módulo desativado, como no PHP desde 3c01bf1 (fid-07)', async () => {
    const db = amb.deps.banco.db;
    const login = `${P}troca`;
    const idU = await criarUsuario(db, { username: login, hash, nome: 'Pessoa troca' });
    await conceder(db, 'user', idU, 'intranet', ['documents.view']);
    await limparTentativas(amb.deps);
    const s = (await entrar(amb.app, login, SENHA)).sessao!;
    await db.update(users).set({ forcePasswordChange: true }).where(eq(users.id, idU));
    await definirModuloAtivo(db, 'intranet', false);
    try {
      const r = await pedir(s, 'GET', '/intranet/documentos');
      expect(r.statusCode).toBe(403);
      expect(r.json().erro).toBe('troca_de_senha');
    } finally {
      await definirModuloAtivo(db, 'intranet', true);
    }
  });
});

// ---------------------------------------------------------------------------
// Lista
// ---------------------------------------------------------------------------

describe('lista (R10-R13)', () => {
  it('busca com curingas, filtro de status, link público só quando público', async () => {
    await criarDocumento({ title: `${P}Lista_um`, status: 'published', isPublic: true });
    await criarDocumento({ title: `${P}Lista-dois`, status: 'draft' });
    const r = await pedir(adminSessao, 'GET', `/intranet/documentos?q=${encodeURIComponent(`${P}lista_`)}`);
    const titulos = r.json().itens.map((i: { titulo: string }) => i.titulo);
    // "_" é curinga no LIKE (como no PHP): casa "_" e "-"
    expect(titulos).toEqual(expect.arrayContaining([`${P}Lista_um`, `${P}Lista-dois`]));
    const pubs = await pedir(adminSessao, 'GET', `/intranet/documentos?q=${P}Lista&status=published`);
    expect(pubs.json().itens.map((i: { titulo: string }) => i.titulo)).toEqual([`${P}Lista_um`]);
    expect(pubs.json().itens[0].linkPublico).toMatch(
      /\/app\/publico\/intranet\/documento\?token=[0-9a-f]{32}$/,
    );
    const todos = await pedir(adminSessao, 'GET', `/intranet/documentos?q=${P}Lista&status=qualquer`);
    expect(todos.json().itens).toHaveLength(2);
    expect(
      todos.json().itens.find((i: { titulo: string }) => i.titulo.endsWith('dois')).linkPublico,
    ).toBeNull();
  });
});

describe('lista: "por" e busca aparada (R10, R13; fid-03)', () => {
  it('"por" é quem salvou por último; sem ele (conta excluída), quem criou; busca com espaços em volta acha', async () => {
    const db = amb.deps.banco.db;
    const criou = await criarUsuario(db, { username: `${P}criou`, hash, nome: 'Quem Criou' });
    const salvou = await criarUsuario(db, { username: `${P}salvou`, hash, nome: 'Quem Salvou' });
    const id = await criarDocumento({ title: `${P}Por quem`, createdBy: criou, updatedBy: salvou });
    const lista = async (q: string) =>
      (await pedir(adminSessao, 'GET', `/intranet/documentos?q=${encodeURIComponent(q)}`)).json().itens as {
        id: number;
        atualizadoPor: string | null;
      }[];
    expect((await lista(`${P}Por quem`)).find((i) => i.id === id)?.atualizadoPor).toBe('Quem Salvou');
    // documents.php:28 — trim() na busca (M28)
    expect((await lista(`  ${P}Por quem \n`)).map((i) => i.id)).toEqual([id]);
    // documents.php:115 — o atualizador some (ON DELETE SET NULL): vale quem criou (M10/M27)
    await db.delete(users).where(eq(users.id, salvou));
    expect((await lista(`${P}Por quem`)).find((i) => i.id === id)?.atualizadoPor).toBe('Quem Criou');
  });
});

describe('ordem, editor e falta de layout (R12, R13, D2, R50)', () => {
  it('lista em updated_at DESC, com autor de updated_by (senão created_by)', async () => {
    const db = amb.deps.banco.db;
    const a = await criarDocumento({ title: `${P}Ordem a` });
    const b = await criarDocumento({ title: `${P}Ordem b` });
    await db.execute(sql`UPDATE intra_documents SET updated_at = '2021-01-01 00:00:00' WHERE id = ${b}`);
    await db.execute(sql`UPDATE intra_documents SET updated_at = '2022-01-01 00:00:00' WHERE id = ${a}`);
    const r = await pedir(adminSessao, 'GET', `/intranet/documentos?q=${encodeURIComponent(`${P}Ordem`)}`);
    expect(r.json().itens.map((i: { id: number }) => i.id)).toEqual([a, b]);
    expect(r.json().itens[0]).toMatchObject({
      atualizadoEm: '2022-01-01 00:00:00',
      atualizadoPor: null,
      versaoAtual: 1,
    });
  });

  it('R12: no máximo 300 documentos, os atualizados por último (LIMIT 300 do documents.php)', async () => {
    const db = amb.deps.banco.db;
    // 301 documentos com updated_at crescente; o mais antigo (seq 1) fica de fora.
    await db.execute(sql`
      INSERT INTO intra_documents (title, content_html, public_token, current_version, updated_at)
      SELECT CONCAT(${`${P}Limite `}, LPAD(seq, 3, '0')), '<p>x</p>', CONCAT('dd', LPAD(LOWER(HEX(seq)), 30, '0')), 1,
             '2020-01-01 00:00:00' + INTERVAL seq MINUTE
      FROM seq_1_to_301`);
    const r = await pedir(adminSessao, 'GET', `/intranet/documentos?q=${encodeURIComponent(`${P}Limite`)}`);
    const titulos = r.json().itens.map((i: { titulo: string }) => i.titulo);
    expect(titulos).toHaveLength(300);
    expect(titulos[0]).toBe(`${P}Limite 301`);
    expect(titulos[299]).toBe(`${P}Limite 002`);
    expect(titulos).not.toContain(`${P}Limite 001`);
  });

  it('D2: conteúdo gravado sem sanitizar (linha antiga) vai ao editor já sanitizado', async () => {
    const id = await criarDocumento({
      contentHtml: '<p>ok<img src=x onerror="alert(1)"></p><script>alert(2)</script>',
      coverHtml: '<p onmouseover="x">capa</p>',
    });
    const r = await pedir(adminSessao, 'GET', `/intranet/editor/${id}`);
    expect(r.json().documento).toMatchObject({
      conteudoHtml: '<p>ok<img src="x"></p>',
      capaHtml: '<p>capa</p>',
    });
  });

  it('R50: documento sem layout e nenhum layout ativo no sistema → 500 sem_layout', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento({ layoutId: null });
    await db.update(intraLayouts).set({ active: false });
    try {
      const r = await pedir(adminSessao, 'GET', `/intranet/documentos/${id}/pagina`);
      expect(r.statusCode).toBe(500);
      expect(r.json()).toEqual({ erro: 'sem_layout', mensagem: MENSAGENS_INTRANET.nenhumLayoutCadastrado });
    } finally {
      await db.update(intraLayouts).set({ active: true }).where(eq(intraLayouts.id, layoutPadrao));
    }
  });
});

// ---------------------------------------------------------------------------
// Cadastro de layouts
// ---------------------------------------------------------------------------

describe('cadastro de layouts (R89-R96)', () => {
  it('R90: a coluna "Documentos" conta os documentos de cada layout (só as páginas)', async () => {
    const usado = await criarLayout();
    const livre = await criarLayout();
    const capa = await criarLayout({ kind: 'cover' });
    await criarDocumento({ layoutId: usado });
    await criarDocumento({ layoutId: usado, coverLayoutId: capa });
    const r = await pedir(adminSessao, 'GET', '/layouts');
    expect(r.statusCode).toBe(200);
    const itens = r.json().itens as { id: number; documentos: number }[];
    const contagem = (id: number) => itens.find((i) => i.id === id)?.documentos;
    expect(contagem(usado)).toBe(2);
    expect(contagem(livre)).toBe(0);
    // Uso só como capa não conta (o PHP conta intra_documents.layout_id).
    expect(contagem(capa)).toBe(0);
  });

  it('faixa acima de ¼ da página: gravada sem aviso (a impressão leva a faixa para o padding clonado, pdf-05); aviso só quando o corpo fica abaixo de 40 mm (D26)', async () => {
    const gravarLayout = async (campos: Record<string, string>) => {
      const m = multipart({ nome: `${P}Faixa`, ativo: '0', ...campos });
      const r = await pedir(adminSessao, 'POST', '/layouts', { payload: m.payload, headers: m.headers });
      expect(r.statusCode, r.body).toBe(200);
      return r.json<{ id: number; mensagem: string; avisosDeFaixa: string[] }>();
    };
    // A4 retrato: ¼ = 74,25 mm; 25 + 50 + 4 = 79 passa de ¼, mas sobram 297 − 79 − 20 − 2 = 196 mm para o corpo
    const passa = await gravarLayout({
      margemSuperior: '25',
      alturaCabecalho: '50',
      cabecalhoHtml: '<p>CAB</p>',
    });
    expect(passa).toMatchObject({ mensagem: 'Layout salvo.', avisosDeFaixa: [] });
    // e a prévia do papel já traz a regra da impressão (a faixa no padding da célula, clonado em cada folha)
    const previa = await pedir(adminSessao, 'GET', `/layouts/${passa.id}/previa`);
    expect(previa.body).toContain('td.doc-cell { padding-top: 79mm; padding-bottom: 0mm;');
    // A5 paisagem (148 mm): margem 60 + cabeçalho 80 + 4 = 144 — não sobra corpo: o papel fica como antes, e avisa
    const degenerado = await gravarLayout({
      tamanhoPagina: 'A5',
      orientacao: 'landscape',
      margemSuperior: '60',
      alturaCabecalho: '80',
      cabecalhoHtml: '<p>CAB</p>',
    });
    const aviso = MENSAGENS_LAYOUTS.faixaGrandeDemais(148 - 144 - 20 - 2);
    expect(degenerado).toMatchObject({ mensagem: `Layout salvo. ${aviso}`, avisosDeFaixa: [aviso] });
    expect(aviso).toContain('deixam só 0 mm para o texto em cada folha (o mínimo é 40 mm)');
    // a mesma conta vale para a capa com este layout (R68, layout degenerado): o aviso diz
    expect(aviso).toContain('numa capa com este layout, o texto da capa fica por baixo do cabeçalho');
    // A4: 60 + 80 + 4 no alto e no pé deixam 297 − 288 − 2 = 7 mm
    const osDois = await gravarLayout({
      margemSuperior: '60',
      alturaCabecalho: '80',
      cabecalhoHtml: '<p>CAB</p>',
      margemInferior: '60',
      alturaRodape: '80',
      rodapeHtml: '<p>ROD</p>',
    });
    expect(osDois.avisosDeFaixa).toEqual([MENSAGENS_LAYOUTS.faixaGrandeDemais(7)]);
    // cabeçalho sem texto não se repete: só a margem conta (60 + 20 + 2 deixam 66 mm no A5 paisagem)
    const semTexto = await gravarLayout({
      tamanhoPagina: 'A5',
      orientacao: 'landscape',
      margemSuperior: '60',
      alturaCabecalho: '80',
      cabecalhoHtml: '',
    });
    expect(semTexto.avisosDeFaixa).toEqual([]);
    // o formulário de edição mostra o mesmo aviso para a linha gravada (inclusive as do PHP)
    const f = await pedir(adminSessao, 'GET', `/layouts/${degenerado.id}`);
    expect(f.json()).toMatchObject({ avisosDeFaixa: [aviso] });
    expect((await pedir(adminSessao, 'GET', `/layouts/${passa.id}`)).json()).toMatchObject({
      avisosDeFaixa: [],
    });
  });

  it('gravação com a normalização do PHP, imagens, padrão único e auditoria com módulo admin', async () => {
    const db = amb.deps.banco.db;
    const m = multipart(
      {
        nome: `  ${P}Timbrado  `,
        descricao: '0',
        uso: 'qualquer',
        tamanhoPagina: 'B5',
        orientacao: 'landscape',
        margemSuperior: '',
        margemDireita: '99',
        margemEsquerda: '-3',
        cabecalhoHtml: '<p onclick="x">{{titulo}}</p><script>alert(1)</script>',
        rodapeHtml: '0',
        alturaCabecalho: '200',
        cssAdicional: '  .x{color:red}  ',
        fontes: [' Arial ', 'Arial', '0', '', 'Times New Roman'],
        fontesExtras: 'Fonte/Nova, Arial,  Ação 2 ',
        tamanhosFonte: ['12PT', '10pt', '0', '9.5pt', '12pt', 'x!'],
        fontePadrao: ' Arial ',
        tamanhoFontePadrao: ' 12PT ',
        padrao: '1',
        ativo: '1',
      },
      { logo: { nome: 'a.png', tipo: 'image/png', bytes: PNG_1PX } },
    );
    const r = await pedir(adminSessao, 'POST', '/layouts', { payload: m.payload, headers: m.headers });
    expect(r.statusCode, r.body).toBe(200);
    // margem 0 + cabeçalho 80 + 4 mm passam de ¼ do A4 paisagem (52,5 mm), mas sobram 104 mm de corpo:
    // a impressão leva a faixa para o padding clonado (pdf-05) e não há aviso (D26)
    expect(r.json().mensagem).toBe('Layout salvo.');
    expect(r.json().avisosDeFaixa).toEqual([]);
    const id = r.json().id as number;
    const [l] = await db.select().from(intraLayouts).where(eq(intraLayouts.id, id));
    expect(l).toMatchObject({
      name: `${P}Timbrado`,
      description: null,
      kind: 'both',
      pageSize: 'A4',
      orientation: 'landscape',
      marginTop: 0,
      marginRight: 60,
      marginBottom: 20,
      marginLeft: 0,
      headerHtml: '<p>{{titulo}}</p>',
      footerHtml: null,
      headerHeight: 80,
      footerHeight: 0,
      customCss: '.x{color:red}',
      fonts: '["Arial","Times New Roman","FonteNova","Ação 2"]',
      // usort por (float): "x" vale 0 e vai para o começo, como no PHP
      fontSizes: '["x","9.5pt","10pt","12pt"]',
      defaultFont: 'Arial',
      defaultFontSize: '12pt',
      isDefault: true,
      active: true,
    });
    expect(l!.logoPath).toMatch(/^uploads\/layouts\/logo_[0-9a-f]{16}\.png$/);
    expect(await readdir(join(uploads, 'layouts'))).toContain(l!.logoPath!.split('/').pop());
    // padrão único: o antigo deixou de ser
    const padroes = await db
      .select()
      .from(intraLayouts)
      .where(sql`${intraLayouts.isDefault} = 1`);
    expect(padroes.map((x) => x.id)).toEqual([id]);
    const a = await ultimaAuditoria('layout.create', id);
    expect(a).toMatchObject({ module: 'admin', entity: 'intra_layouts', details: `{"name":"${P}Timbrado"}` });

    // formulário: cssSeraFiltrado e URLs
    const f = await pedir(adminSessao, 'GET', `/layouts/${id}`);
    expect(f.json()).toMatchObject({ cssSeraFiltrado: false, logoUrl: `/${l!.logoPath}` });

    // edição: remover logo, imagem inválida (não grava nada), nome vazio
    const inval = multipart(
      { nome: 'x' },
      { fundo: { nome: 'x.png', tipo: 'image/png', bytes: Buffer.from('não é imagem') } },
    );
    const ri = await pedir(adminSessao, 'PUT', `/layouts/${id}`, {
      payload: inval.payload,
      headers: inval.headers,
    });
    expect(ri.json()).toEqual({
      erro: 'validacao',
      mensagem: 'Imagem inválida em "background": envie PNG/JPG.',
    });
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
    const rw = multipart({ nome: 'x' }, { fundoCapa: { nome: 'x.webp', tipo: 'image/webp', bytes: webp } });
    expect(
      (await pedir(adminSessao, 'PUT', `/layouts/${id}`, { payload: rw.payload, headers: rw.headers })).json()
        .mensagem,
    ).toBe('Imagem inválida em "cover_background": envie PNG/JPG.');
    const grande = multipart(
      { nome: 'x' },
      {
        logo: {
          nome: 'g.png',
          tipo: 'image/png',
          bytes: Buffer.concat([PNG_1PX, Buffer.alloc(2 * 1024 * 1024)]),
        },
      },
    );
    expect(
      (
        await pedir(adminSessao, 'PUT', `/layouts/${id}`, {
          payload: grande.payload,
          headers: grande.headers,
        })
      ).json().mensagem,
    ).toBe('Imagem "logo" excede o tamanho máximo de 2 MB.');
    const vazio = multipart({ nome: '  ' });
    expect(
      (
        await pedir(adminSessao, 'PUT', `/layouts/${id}`, { payload: vazio.payload, headers: vazio.headers })
      ).json().mensagem,
    ).toBe('Informe o nome do layout.');
    const rem = multipart({ nome: `${P}Timbrado 2`, removerLogo: '1', ativo: '1' });
    expect(
      (await pedir(adminSessao, 'PUT', `/layouts/${id}`, { payload: rem.payload, headers: rem.headers }))
        .statusCode,
    ).toBe(200);
    const [l2] = await db.select().from(intraLayouts).where(eq(intraLayouts.id, id));
    expect([l2!.logoPath, l2!.isDefault, l2!.marginTop, l2!.fonts]).toEqual([null, false, 20, null]);
    expect((await ultimaAuditoria('layout.update', id))!.details).toBe(`{"name":"${P}Timbrado 2"}`);
    // PUT de layout inexistente: 404 (no PHP criava um novo)
    const ex = multipart({ nome: 'x' });
    expect(
      (await pedir(adminSessao, 'PUT', '/layouts/999999', { payload: ex.payload, headers: ex.headers }))
        .statusCode,
    ).toBe(404);
  });

  it('exclusão: em uso → desativa; livre ou inexistente → exclui; auditoria nos dois casos', async () => {
    const db = amb.deps.banco.db;
    const emUso = await criarLayout({ isDefault: false });
    await criarDocumento({ layoutId: emUso });
    const r1 = await pedir(adminSessao, 'DELETE', `/layouts/${emUso}`);
    expect(r1.json()).toEqual({ resultado: 'desativado', mensagem: MENSAGENS_LAYOUTS.desativadoEmUso });
    const [l] = await db.select().from(intraLayouts).where(eq(intraLayouts.id, emUso));
    expect([l!.active, l!.isDefault]).toEqual([false, false]);
    const livre = await criarLayout();
    expect((await pedir(adminSessao, 'DELETE', `/layouts/${livre}`)).json()).toEqual({
      resultado: 'excluido',
      mensagem: 'Layout excluído.',
    });
    expect((await pedir(adminSessao, 'DELETE', '/layouts/999998')).json().resultado).toBe('excluido');
    const a = await ultimaAuditoria('layout.delete', 999998);
    expect(a).toMatchObject({ module: 'admin', entity: 'intra_layouts', details: null });
    await db
      .update(intraLayouts)
      .set({ isDefault: true, active: true })
      .where(eq(intraLayouts.id, layoutPadrao));
    void like;
  });
});
