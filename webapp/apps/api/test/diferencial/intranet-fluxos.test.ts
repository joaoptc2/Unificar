/**
 * Fluxos da Intranet e do cadastro de layouts, executados NOS DOIS LADOS
 * (docs/piloto-intranet.md, §6.5): no PHP de verdade (php -S na raiz do
 * repositório, login de uma pessoa de teste, formulários com o token CSRF
 * lido da página) e no app novo (inject), sobre documentos e layouts gêmeos,
 * com as mesmas pessoas. Depois de cada passo se compara:
 *
 *  - as linhas de intra_documents, intra_document_versions e intra_layouts
 *    (menos ids, datas e token — o token só no formato);
 *  - as linhas NOVAS de audit_log daquele registro: usuário, módulo, ação,
 *    entidade, detalhes (o JSON do json_encode, byte a byte) e IP;
 *  - o texto do aviso: no PHP, o flash da página de destino; no app novo, a
 *    "mensagem" da resposta;
 *  - se updated_at mudou (R33: só muda quando algum valor muda).
 *
 * O conteúdo usado é HTML bem formado: o PHP local é 8.3 (libxml) e a
 * produção é 8.4 (HTML5); onde os dois parsers concordam, o resultado do
 * sanitizador é o mesmo (documentos-sanitizador.test.ts).
 */
import { and, desc, eq, gt, inArray, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, docDocuments, intraDocumentVersions, intraDocuments, intraLayouts } from '@unificar/db';
import { NOS_HTML_MAX } from '@unificar/documentos';
import { MENSAGENS_LAYOUTS } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { limparDocumentosELayouts, multipart } from '../apoio/intranet';
import { ClientePhp, ServidorPhp, type CamposFormulario } from '../apoio/servidorPhp';

const P = 'dflx_';
const SENHA = 'Senha@Forte1';
const TODAS = [
  'documents.view', 'documents.create', 'documents.edit', 'documents.delete', 'documents.publish',
  'documents.export', 'history.view', 'history.restore', 'layouts.view', 'layouts.create', 'layouts.edit',
  'layouts.delete',
]; // prettier-ignore
const SEM_PUBLICAR = [
  'documents.view',
  'documents.create',
  'documents.edit',
  'documents.export',
  'history.view',
  'history.restore',
];

let amb: AmbienteTeste;
let php: ServidorPhp;
let layoutPadrao: number;
let layoutCapa: number;
const pessoas: Record<'a' | 'b' | 'c', { id: number; ts: Sessao; php: ClientePhp }> = {} as never;

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentosELayouts(db, P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test');
  const hash = await gerarHashSenha(SENHA);
  for (const [k, chaves] of [
    ['a', TODAS],
    ['b', SEM_PUBLICAR],
    ['c', TODAS],
  ] as const) {
    const login = `${P}${k}`;
    const id = await criarUsuario(db, { username: login, hash, nome: `Pessoa ${k.toUpperCase()}` });
    await conceder(db, 'user', id, 'intranet', chaves);
    await limparTentativas(amb.deps);
    const ts = (await entrar(amb.app, login, SENHA)).sessao!;
    const cliente = new ClientePhp(php.url);
    await limparTentativas(amb.deps);
    await cliente.entrar(login, SENHA);
    pessoas[k] = { id, ts, php: cliente };
  }
  const [padrao] = await db
    .select()
    .from(intraLayouts)
    .where(sql`${intraLayouts.isDefault} = 1 AND ${intraLayouts.active} = 1`);
  layoutPadrao = padrao!.id;
  const [c] = await db.insert(intraLayouts).values({
    name: `${P}capa`,
    kind: 'cover',
    coverHtml: '<h1>{{titulo}}</h1><p>{{subtitulo}}</p>',
  });
  layoutCapa = c.insertId;
}, 60_000);

afterAll(async () => {
  const db = amb.deps.banco.db;
  await db
    .update(intraLayouts)
    .set({ isDefault: true, active: true })
    .where(eq(intraLayouts.id, layoutPadrao));
  await limparDocumentosELayouts(db, P);
  await limparFixtures(db, P);
  await php?.parar();
  await amb.encerrar();
});

// ---------------------------------------------------------------------------
// Leitura e normalização
// ---------------------------------------------------------------------------

const json = { 'content-type': 'application/json' };

async function documento(id: number) {
  const [d] = await amb.deps.banco.db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
  if (!d) return null;
  const { id: _i, publicToken, createdAt: _c, updatedAt: _u, ...resto } = d;
  expect(publicToken).toMatch(/^[0-9a-f]{32}$/);
  return resto;
}

async function versoes(id: number) {
  const vs = await amb.deps.banco.db
    .select()
    .from(intraDocumentVersions)
    .where(eq(intraDocumentVersions.documentId, id))
    .orderBy(intraDocumentVersions.version);
  return vs.map(({ id: _i, documentId: _d, createdAt: _c, ...r }) => r);
}

async function layout(id: number) {
  const [l] = await amb.deps.banco.db.select().from(intraLayouts).where(eq(intraLayouts.id, id));
  if (!l) return null;
  const { id: _i, createdAt: _c, updatedAt: _u, ...resto } = l;
  return resto;
}

async function marcoAuditoria(): Promise<number> {
  const [a] = await amb.deps.banco.db
    .select({ id: auditLog.id })
    .from(auditLog)
    .orderBy(desc(auditLog.id))
    .limit(1);
  return a?.id ?? 0;
}

/** As linhas de auditoria gravadas depois do marco para aquela entidade/id, sem id e data. */
async function auditoria(marco: number, entidade: string, entidadeId: number) {
  const linhas = await amb.deps.banco.db
    .select()
    .from(auditLog)
    .where(
      and(gt(auditLog.id, marco), eq(auditLog.entity, entidade), eq(auditLog.entityId, String(entidadeId))),
    )
    .orderBy(auditLog.id);
  return linhas.map(({ id: _i, entityId: _e, createdAt: _c, ...r }) => r);
}

async function atualizadoEm(id: number): Promise<string> {
  const [d] = await amb.deps.banco.db
    .select({ u: intraDocuments.updatedAt })
    .from(intraDocuments)
    .where(eq(intraDocuments.id, id));
  return d!.u;
}

async function envelhecer(...ids: number[]): Promise<void> {
  await amb.deps.banco.db
    .update(intraDocuments)
    .set({ updatedAt: '2020-01-01 00:00:00' })
    .where(inArray(intraDocuments.id, ids));
}

// ---------------------------------------------------------------------------
// Os dois lados
// ---------------------------------------------------------------------------

interface Gravacao {
  titulo: string;
  conteudo?: string;
  layoutId?: number | null;
  capaLayoutId?: number | null;
  capaHtml?: string;
  fonte?: string;
  tamanho?: string;
  status?: string;
  publico?: boolean;
  nota?: string;
}

/** editor.php: POST com os nomes de campo do formulário do PHP. */
async function salvarNoPhp(quem: 'a' | 'b' | 'c', id: number | null, g: Gravacao) {
  const campos: CamposFormulario = {
    title: g.titulo,
    content: g.conteudo ?? '',
    layout_id: String(g.layoutId ?? ''),
    cover_layout_id: String(g.capaLayoutId ?? ''),
    cover_html: g.capaHtml ?? '',
    font_family: g.fonte ?? '',
    font_size: g.tamanho ?? '',
    status: g.status ?? 'draft',
    is_public: g.publico ? '1' : undefined,
    note: g.nota ?? '',
  };
  const r = await pessoas[quem].php.postar(
    `index.php?m=intranet&page=editor${id ? `&id=${id}` : ''}`,
    campos,
  );
  const novo = /[?&]id=(\d+)/.exec(r.destino ?? '');
  return { id: novo ? Number(novo[1]) : id, mensagem: r.avisos.map((a) => a.texto).join(' | ') || null };
}

async function salvarNoTs(quem: 'a' | 'b' | 'c', id: number | null, g: Gravacao) {
  const r = await amb.app.inject({
    method: id ? 'PUT' : 'POST',
    url: `${API}/intranet/documentos${id ? `/${id}` : ''}`,
    ...comSessao(pessoas[quem].ts, json),
    payload: JSON.stringify({
      titulo: g.titulo,
      conteudoHtml: g.conteudo ?? '',
      layoutId: g.layoutId ?? null,
      capaLayoutId: g.capaLayoutId ?? null,
      capaHtml: g.capaHtml ?? '',
      fonte: g.fonte ?? '',
      tamanho: g.tamanho ?? '',
      status: g.status ?? 'draft',
      publico: g.publico ?? false,
      nota: g.nota ?? '',
    }),
  });
  const corpo = r.json<{ id?: number; mensagem: string | null }>();
  return { id: corpo.id ?? id, mensagem: corpo.mensagem };
}

/** Compara o estado dos dois documentos gêmeos e a auditoria nova de cada um. */
async function conferirGemeos(dPhp: number, dTs: number, marco: number, contexto: string) {
  expect(await documento(dTs), `${contexto}: intra_documents`).toEqual(await documento(dPhp));
  expect(await versoes(dTs), `${contexto}: intra_document_versions`).toEqual(await versoes(dPhp));
  const aPhp = await auditoria(marco, 'intra_documents', dPhp);
  expect(await auditoria(marco, 'intra_documents', dTs), `${contexto}: audit_log`).toEqual(aPhp);
  return aPhp;
}

describe('documentos: criar, salvar, versionar, restaurar e excluir — PHP × app novo', () => {
  let dPhp: number;
  let dTs: number;

  async function passo(
    nome: string,
    quem: 'a' | 'b' | 'c',
    g: Gravacao | null,
    opcoes: { mensagemEsperada?: string | null; acao?: 'restaurar' | 'excluir'; versao?: number } = {},
  ) {
    const marco = await marcoAuditoria();
    let mPhp: string | null;
    let mTs: string | null;
    if (opcoes.acao === 'restaurar') {
      const r = await pessoas[quem].php.postar(`index.php?m=intranet&page=history&id=${dPhp}`, {
        action: 'restore',
        id: String(dPhp),
        version: String(opcoes.versao),
      });
      mPhp = r.avisos.map((a) => a.texto).join(' | ') || null;
      const t = await amb.app.inject({
        method: 'POST',
        url: `${API}/intranet/documentos/${dTs}/versoes/${opcoes.versao}/restaurar`,
        ...comSessao(pessoas[quem].ts),
      });
      mTs = t.json<{ mensagem: string | null }>().mensagem;
    } else if (opcoes.acao === 'excluir') {
      const r = await pessoas[quem].php.postar('index.php?m=intranet&page=documents', {
        action: 'delete',
        id: String(dPhp),
      });
      mPhp = r.avisos.map((a) => a.texto).join(' | ') || null;
      const t = await amb.app.inject({
        method: 'DELETE',
        url: `${API}/intranet/documentos/${dTs}`,
        ...comSessao(pessoas[quem].ts),
      });
      mTs = t.json<{ mensagem: string | null }>().mensagem;
    } else {
      mPhp = (await salvarNoPhp(quem, dPhp, g!)).mensagem;
      mTs = (await salvarNoTs(quem, dTs, g!)).mensagem;
    }
    expect(mTs, `${nome}: aviso`).toBe(mPhp);
    if (opcoes.mensagemEsperada !== undefined)
      expect(mPhp, `${nome}: aviso do PHP`).toBe(opcoes.mensagemEsperada);
    return conferirGemeos(dPhp, dTs, marco, nome);
  }

  it('criação com documents.publish: v1, nota padrão, publicado e público, auditoria {title}', async () => {
    const g: Gravacao = {
      titulo: `${P}Fluxo — "aspas" / barra`,
      conteudo:
        '<p onclick="x">Olá <strong>mundo</strong></p><script>alert(1)</script><p><a href="https://exemplo.org/x" target="_top">link</a></p>',
      layoutId: layoutPadrao,
      capaLayoutId: layoutCapa,
      capaHtml: '',
      fonte: 'Arial',
      tamanho: '12pt',
      status: 'published',
      publico: true,
    };
    const marco = await marcoAuditoria();
    const p = await salvarNoPhp('a', null, g);
    const t = await salvarNoTs('a', null, g);
    dPhp = p.id!;
    dTs = t.id!;
    expect(t.mensagem).toBe(p.mensagem);
    expect(p.mensagem).toBe('Documento criado (v1).');
    const a = await conferirGemeos(dPhp, dTs, marco, 'criação');
    expect(a).toEqual([
      {
        userId: pessoas.a.id,
        module: 'intranet',
        action: 'intranet.document_create',
        entity: 'intra_documents',
        details: `{"title":"${P}Fluxo — \\"aspas\\" \\/ barra"}`,
        ipAddress: '127.0.0.1',
      },
    ]);
  });

  it('salvar sem alteração, mesma pessoa: nenhuma versão, updated_at intocado, auditoria {v, note}', async () => {
    await envelhecer(dPhp, dTs);
    const a = await passo(
      'sem alteração',
      'a',
      {
        titulo: `${P}Fluxo — "aspas" / barra`,
        conteudo:
          '<p>Olá <strong>mundo</strong></p><p><a href="https://exemplo.org/x" target="_top">link</a></p>',
        layoutId: layoutPadrao,
        capaLayoutId: layoutCapa,
        fonte: 'Arial',
        tamanho: '12pt',
        status: 'published',
        publico: true,
        nota: '  só conferi  ',
      },
      { mensagemEsperada: 'Documento salvo (sem alterações de conteúdo).' },
    );
    expect(a.map((x) => x.details)).toEqual(['{"v":1,"note":"só conferi"}']);
    expect([await atualizadoEm(dPhp), await atualizadoEm(dTs)]).toEqual([
      '2020-01-01 00:00:00',
      '2020-01-01 00:00:00',
    ]);
  });

  it('salvar sem alteração, OUTRA pessoa: updated_by muda e com ele o updated_at (R33)', async () => {
    await envelhecer(dPhp, dTs);
    await passo('outra pessoa', 'c', {
      titulo: `${P}Fluxo — "aspas" / barra`,
      conteudo:
        '<p>Olá <strong>mundo</strong></p><p><a href="https://exemplo.org/x" target="_top">link</a></p>',
      layoutId: layoutPadrao,
      capaLayoutId: layoutCapa,
      fonte: 'Arial',
      tamanho: '12pt',
      status: 'published',
      publico: true,
    });
    expect(await atualizadoEm(dPhp)).not.toBe('2020-01-01 00:00:00');
    expect(await atualizadoEm(dTs)).not.toBe('2020-01-01 00:00:00');
  });

  it('com alteração: v2, nota "0" vira NULL; só status/cópia pública não versiona', async () => {
    const a = await passo(
      'com alteração',
      'a',
      {
        titulo: `${P}Fluxo — "aspas" / barra`,
        conteudo: '<h2>Novo</h2><ol><li data-list="ordered">um</li></ol>',
        layoutId: layoutPadrao,
        fonte: 'Times New Roman',
        tamanho: '14pt',
        status: 'published',
        publico: true,
        nota: '0',
      },
      { mensagemEsperada: 'Documento salvo — versão v2 registrada.' },
    );
    expect(a.map((x) => x.details)).toEqual(['{"v":2,"note":"0"}']);
    await passo(
      'só status',
      'a',
      {
        titulo: `${P}Fluxo — "aspas" / barra`,
        conteudo: '<h2>Novo</h2><ol><li data-list="ordered">um</li></ol>',
        layoutId: layoutPadrao,
        fonte: 'Times New Roman',
        tamanho: '14pt',
        status: 'draft',
        publico: false,
      },
      { mensagemEsperada: 'Documento salvo (sem alterações de conteúdo).' },
    );
  });

  it('sem documents.publish: o status e a cópia pública ficam como estão (R29)', async () => {
    await passo(
      'sem publicar',
      'b',
      {
        titulo: `${P}Fluxo editado por B`,
        conteudo: '<p>Texto de B</p>',
        layoutId: layoutPadrao,
        fonte: 'Fonte que não existe',
        tamanho: '99pt',
        status: 'published',
        publico: true,
        nota: 'revisão de B',
      },
      { mensagemEsperada: 'Documento salvo — versão v3 registrada.' },
    );
    expect((await documento(dTs))!.status).toBe('draft');
  });

  it('restaurar v1, restaurar a versão atual, restaurar versão inexistente', async () => {
    const a = await passo('restaurar v1', 'a', null, {
      acao: 'restaurar',
      versao: 1,
      mensagemEsperada: 'Versão v1 restaurada como v4.',
    });
    expect(a.map((x) => x.details)).toEqual(['{"restored":1,"new":4}']);
    await passo('restaurar a atual', 'b', null, {
      acao: 'restaurar',
      versao: 4,
      mensagemEsperada: 'Versão v4 restaurada como v5.',
    });
    const nada = await passo('restaurar inexistente', 'a', null, {
      acao: 'restaurar',
      versao: 99,
      mensagemEsperada: null,
    });
    expect(nada).toEqual([]);
  });

  it('restaurar versão cujo layout foi excluído (D9 corrigido no PHP): layout NULL nos dois, sem erro e sem travar', async () => {
    const db = amb.deps.banco.db;
    const [t] = await db.insert(intraLayouts).values({ name: `${P}temporário`, kind: 'both' });
    const temporario = t.insertId;
    const g: Gravacao = {
      titulo: `${P}Fluxo — "aspas" / barra`,
      conteudo: '<p>no layout temporário</p>',
      layoutId: temporario,
      fonte: 'Arial',
      tamanho: '12pt',
    };
    await passo('com o layout temporário', 'a', g, {
      mensagemEsperada: 'Documento salvo — versão v6 registrada.',
    });
    await passo(
      'de volta ao padrão',
      'a',
      { ...g, conteudo: '<p>no padrão</p>', layoutId: layoutPadrao },
      { mensagemEsperada: 'Documento salvo — versão v7 registrada.' },
    );
    await db.delete(intraLayouts).where(eq(intraLayouts.id, temporario));
    const a = await passo('restaurar v6 (layout excluído)', 'a', null, {
      acao: 'restaurar',
      versao: 6,
      mensagemEsperada: 'Versão v6 restaurada como v8.',
    });
    expect(a.map((x) => x.details)).toEqual(['{"restored":6,"new":8}']);
    expect(await documento(dTs)).toMatchObject({ layoutId: null, currentVersion: 8 });
    expect((await versoes(dPhp)).at(-1)).toMatchObject({ version: 8, layoutId: null });
    // o documento continua gravável (antes, todo salvamento seguinte dava erro 500)
    await passo(
      'salvar depois da restauração',
      'a',
      { ...g, conteudo: '<p>depois</p>', layoutId: layoutPadrao },
      { mensagemEsperada: 'Documento salvo — versão v9 registrada.' },
    );
  });

  it('validação: título vazio → o mesmo aviso, nada gravado', async () => {
    const nada = await passo(
      'título vazio',
      'a',
      { titulo: '   ', conteudo: '<p>perdido</p>', layoutId: layoutPadrao },
      { mensagemEsperada: 'Informe o título do documento.' },
    );
    expect(nada).toEqual([]);
  });

  it('excluir: versões juntas, auditoria {title}; de novo: nada, sem aviso', async () => {
    const a = await passo('excluir', 'a', null, { acao: 'excluir', mensagemEsperada: 'Documento excluído.' });
    expect(a.map((x) => [x.action, x.details])).toEqual([
      ['intranet.document_delete', `{"title":"${P}Fluxo — \\"aspas\\" \\/ barra"}`],
    ]);
    expect(await documento(dTs)).toBeNull();
    expect(await versoes(dTs)).toEqual([]);
    const nada = await passo('excluir de novo', 'a', null, { acao: 'excluir', mensagemEsperada: null });
    expect(nada).toEqual([]);
  });

  it('criação sem documents.publish pedindo "publicado": rascunho e não público nos dois', async () => {
    const g: Gravacao = {
      titulo: `${P}Criado por B`,
      conteudo: '<p>b</p>',
      status: 'published',
      publico: true,
      nota: '0',
    };
    const marco = await marcoAuditoria();
    const p = await salvarNoPhp('b', null, g);
    const t = await salvarNoTs('b', null, g);
    expect(t.mensagem).toBe(p.mensagem);
    await conferirGemeos(p.id!, t.id!, marco, 'criação por B');
    expect(await documento(t.id!)).toMatchObject({ status: 'draft', isPublic: false });
    // nota "0" na criação → "Criação do documento" (o ?: do PHP)
    expect((await versoes(t.id!))[0]!.note).toBe('Criação do documento');
  });
});

describe('R31 sem outro teste (fid-02, M04): só o tamanho, só a fonte', () => {
  it('cada um conta como alteração e cria versão nos dois lados', async () => {
    const base: Gravacao = {
      titulo: `${P}Ramo R31`,
      conteudo: '<p>texto</p>',
      layoutId: layoutPadrao,
      fonte: 'Arial',
      tamanho: '12pt',
    };
    const marco0 = await marcoAuditoria();
    const p = await salvarNoPhp('a', null, base);
    const t = await salvarNoTs('a', null, base);
    await conferirGemeos(p.id!, t.id!, marco0, 'criação');
    const passos: [string, Gravacao, number][] = [
      ['só o tamanho', { ...base, tamanho: '14pt' }, 2],
      ['só a fonte', { ...base, tamanho: '14pt', fonte: 'Times New Roman' }, 3],
    ];
    for (const [nome, g, v] of passos) {
      const marco = await marcoAuditoria();
      const mPhp = (await salvarNoPhp('a', p.id, g)).mensagem;
      const mTs = (await salvarNoTs('a', t.id, g)).mensagem;
      expect(mTs, nome).toBe(mPhp);
      expect(mPhp, nome).toBe(`Documento salvo — versão v${v} registrada.`);
      await conferirGemeos(p.id!, t.id!, marco, nome);
    }
  });
});

// ---------------------------------------------------------------------------
// Cadastro de layouts
// ---------------------------------------------------------------------------

/** Campos do app novo → nomes do formulário do PHP (admin_layouts.php). */
const CAMPOS_PHP: Record<string, string> = {
  nome: 'name',
  descricao: 'description',
  uso: 'kind',
  tamanhoPagina: 'page_size',
  orientacao: 'orientation',
  margemSuperior: 'margin_top',
  margemDireita: 'margin_right',
  margemInferior: 'margin_bottom',
  margemEsquerda: 'margin_left',
  cabecalhoHtml: 'header_html',
  rodapeHtml: 'footer_html',
  modeloCapaHtml: 'cover_html',
  alturaCabecalho: 'header_height',
  alturaRodape: 'footer_height',
  cssAdicional: 'custom_css',
  fontes: 'fonts',
  fontesExtras: 'fonts_extra',
  tamanhosFonte: 'font_sizes',
  fontePadrao: 'default_font',
  tamanhoFontePadrao: 'default_font_size',
  padrao: 'is_default',
  ativo: 'active',
  removerLogo: 'remove_logo',
  removerFundo: 'remove_background',
  removerFundoCapa: 'remove_cover_background',
};
const ARQUIVOS_PHP: Record<string, string> = {
  logo: 'logo',
  fundo: 'background',
  fundoCapa: 'cover_background',
};

type CamposLayout = Record<string, string | string[]>;
type ArquivosLayout = Record<string, Buffer>;

async function layoutNoPhp(id: number | null, campos: CamposLayout, arquivos: ArquivosLayout = {}) {
  const f: CamposFormulario = id ? { id: String(id) } : {};
  for (const [k, v] of Object.entries(campos)) f[CAMPOS_PHP[k]!] = v;
  for (const [k, v] of Object.entries(arquivos)) f[ARQUIVOS_PHP[k]!] = new Blob([v]);
  const r = await pessoas.a.php.postar('index.php?m=admin&a=layout_save', f);
  const novo = /[?&]id=(\d+)/.exec(r.destino ?? '');
  return { id: novo ? Number(novo[1]) : id, mensagem: r.avisos.map((a) => a.texto).join(' | ') || null };
}

async function layoutNoTs(id: number | null, campos: CamposLayout, arquivos: ArquivosLayout = {}) {
  const m = multipart(
    campos,
    Object.fromEntries(
      Object.entries(arquivos).map(([k, v]) => [
        k,
        { nome: `${k}.bin`, tipo: 'application/octet-stream', bytes: v },
      ]),
    ),
  );
  const r = await amb.app.inject({
    method: id ? 'PUT' : 'POST',
    url: `${API}/layouts${id ? `/${id}` : ''}`,
    ...comSessao(pessoas.a.ts, m.headers),
    payload: m.payload,
  });
  const corpo = r.json<{ id?: number; mensagem: string }>();
  return { id: corpo.id ?? id, mensagem: corpo.mensagem };
}

describe('layouts: gravar e excluir — PHP × app novo (módulo admin na auditoria)', () => {
  let lPhp: number;
  let lTs: number;

  it('criar com "0" nos opcionais, valores fora da faixa, fontes e tamanhos sujos, padrão único', async () => {
    const campos: CamposLayout = {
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
      modeloCapaHtml: '<h1>{{titulo}}</h1>',
      alturaCabecalho: '200',
      alturaRodape: '12.7',
      cssAdicional: '  .x{color:red}  ',
      fontes: [' Arial ', 'Arial', '0', '', 'Times New Roman'],
      fontesExtras: 'Fonte/Nova, Arial,  Ação 2 ',
      tamanhosFonte: ['12PT', '10pt', '0', '9.5pt', '12pt', 'x!'],
      fontePadrao: ' Arial ',
      tamanhoFontePadrao: ' 12PT ',
      padrao: '1',
      ativo: '1',
    };
    const db = amb.deps.banco.db;
    const marco = await marcoAuditoria();
    const p = await layoutNoPhp(null, campos);
    lPhp = p.id!;
    const linhaPhp = await layout(lPhp);
    const padroesPhp = await db
      .select({ id: intraLayouts.id })
      .from(intraLayouts)
      .where(sql`${intraLayouts.isDefault} = 1`);
    const t = await layoutNoTs(null, campos);
    lTs = t.id!;
    const padroesTs = await db
      .select({ id: intraLayouts.id })
      .from(intraLayouts)
      .where(sql`${intraLayouts.isDefault} = 1`);
    // a mesma linha e a mesma mensagem: margem 0 (o '' vira 0) + cabeçalho 80 + 4 mm passam de ¼ do A4
    // paisagem, mas sobra corpo — desde a correção do pdf-05 a impressão cuida disso, e o aviso do app
    // novo (D26) só vem quando o corpo fica abaixo de 40 mm
    expect(p.mensagem).toBe('Layout salvo.');
    expect(t.mensagem).toBe('Layout salvo.');
    expect(await layout(lTs)).toEqual(linhaPhp);
    // padrão único: depois de cada gravação, só o recém-gravado é padrão
    expect(padroesPhp.map((x) => x.id)).toEqual([lPhp]);
    expect(padroesTs.map((x) => x.id)).toEqual([lTs]);
    const aPhp = await auditoria(marco, 'intra_layouts', lPhp);
    expect(await auditoria(marco, 'intra_layouts', lTs)).toEqual(aPhp);
    expect(aPhp).toEqual([
      {
        userId: pessoas.a.id,
        module: 'admin',
        action: 'layout.create',
        entity: 'intra_layouts',
        details: `{"name":"${P}Timbrado"}`,
        ipAddress: '127.0.0.1',
      },
    ]);
  });

  it('tamanho de página com nome do protótipo (toString, __proto__...) vira A4 nos dois lados (fid-01)', async () => {
    for (const v of ['toString', '__proto__', 'valueOf', 'isPrototypeOf', 'constructor', 'A4x']) {
      const campos: CamposLayout = { nome: `${P}Tamanho ${v}`, tamanhoPagina: v, ativo: '0' };
      const p = await layoutNoPhp(null, campos);
      const t = await layoutNoTs(null, campos);
      expect(t.mensagem).toBe(p.mensagem);
      const linhaTs = await layout(t.id!);
      expect(linhaTs).toEqual(await layout(p.id!));
      expect(linhaTs!.pageSize).toBe('A4');
    }
  });

  it('padrão e ativo marcados por "!empty": "on" marca, "0" não marca, nos dois lados (fid-03, M30)', async () => {
    for (const [valor, esperado] of [
      ['on', true],
      ['0', false],
      ['sim', true],
    ] as const) {
      const campos: CamposLayout = { nome: `${P}Marcado ${valor}`, padrao: valor, ativo: valor };
      const p = await layoutNoPhp(null, campos);
      const linhaPhp = await layout(p.id!);
      const t = await layoutNoTs(null, campos);
      expect(t.mensagem).toBe(p.mensagem);
      const linhaTs = await layout(t.id!);
      expect(linhaTs).toEqual(linhaPhp);
      expect([linhaTs!.isDefault, linhaTs!.active]).toEqual([esperado, esperado]);
    }
    // devolve o padrão ao layout semeado (os testes seguintes contam com ele)
    await amb.deps.banco.db
      .update(intraLayouts)
      .set({ isDefault: false })
      .where(like(intraLayouts.name, `${P}Marcado%`));
    await amb.deps.banco.db
      .update(intraLayouts)
      .set({ isDefault: true, active: true })
      .where(eq(intraLayouts.id, layoutPadrao));
  });

  it('editar com imagem inválida: o mesmo aviso, nada gravado; editar de verdade: layout.update', async () => {
    const marco = await marcoAuditoria();
    const antesPhp = await layout(lPhp);
    const lixo = Buffer.from('isto não é uma imagem');
    const p = await layoutNoPhp(lPhp, { nome: `${P}Outro nome` }, { logo: lixo });
    const t = await layoutNoTs(lTs, { nome: `${P}Outro nome` }, { logo: lixo });
    expect(t.mensagem).toBe(p.mensagem);
    expect(p.mensagem).toBe('Imagem inválida em "logo": envie PNG/JPG/WEBP.');
    expect(await layout(lPhp)).toEqual(antesPhp);
    expect(await auditoria(marco, 'intra_layouts', lTs)).toEqual([]);

    const campos: CamposLayout = {
      nome: `${P}Timbrado 2`,
      uso: 'page',
      removerLogo: '1',
      tamanhosFonte: ['11pt'],
    };
    const p2 = await layoutNoPhp(lPhp, campos);
    const t2 = await layoutNoTs(lTs, campos);
    expect(t2.mensagem).toBe(p2.mensagem);
    expect(await layout(lTs)).toEqual(await layout(lPhp));
    const aPhp = await auditoria(marco, 'intra_layouts', lPhp);
    expect(await auditoria(marco, 'intra_layouts', lTs)).toEqual(aPhp);
    expect(aPhp.map((x) => [x.action, x.details, x.module])).toEqual([
      ['layout.update', `{"name":"${P}Timbrado 2"}`, 'admin'],
    ]);
  });

  it('imagem degenerada (só a assinatura PNG, assinatura e lixo, JPEG de 3 bytes): os dois lados recusam com o mesmo aviso (fid-10)', async () => {
    const assinatura = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const casos: [string, Buffer][] = [
      ['só a assinatura', assinatura],
      ['assinatura e lixo', Buffer.concat([assinatura, Buffer.alloc(200)])],
      ['JPEG de 3 bytes', Buffer.from([0xff, 0xd8, 0xff])],
    ];
    for (const [caso, bytes] of casos) {
      const nome = `${P}Degenerada ${caso}`;
      const p = await layoutNoPhp(null, { nome }, { logo: bytes });
      const t = await layoutNoTs(null, { nome }, { logo: bytes });
      expect(p.mensagem, caso).toBe('Imagem inválida em "logo": envie PNG/JPG/WEBP.');
      expect(t.mensagem, caso).toBe(p.mensagem);
      const gravados = await amb.deps.banco.db
        .select({ id: intraLayouts.id })
        .from(intraLayouts)
        .where(eq(intraLayouts.name, nome));
      expect(gravados, caso).toEqual([]);
    }
  });

  it('capa com imagem embutida acima de 1 milhão de caracteres gravada no PHP: o app novo abre e salva (fid-08)', async () => {
    const capa = `<p><img src="data:image/png;base64,${'A'.repeat(1_037_700)}"></p>`;
    const nome = `${P}Capa grande`;
    const p = await layoutNoPhp(null, {
      nome,
      uso: 'both',
      modeloCapaHtml: capa,
      cabecalhoHtml: capa,
      // listas explícitas: sem elas o formulário (nos dois lados) mostra e grava as do núcleo
      fontes: ['Arial'],
      tamanhosFonte: ['12pt'],
      ativo: '1',
    });
    expect(p.mensagem).toBe('Layout salvo.');
    const id = p.id!;
    const gravado = await layout(id);
    expect(gravado!.coverHtml!.length).toBeGreaterThan(1_000_000);
    // o formulário do app novo devolve os mesmos valores que leu
    const g = await amb.app.inject({
      method: 'GET',
      url: `${API}/layouts/${id}`,
      ...comSessao(pessoas.a.ts),
    });
    expect(g.statusCode).toBe(200);
    const f = g.json<Record<string, unknown>>();
    const campos = (ativo: boolean): CamposLayout => ({
      nome: String(f.nome),
      descricao: String(f.descricao),
      uso: String(f.uso),
      tamanhoPagina: String(f.tamanhoPagina),
      orientacao: String(f.orientacao),
      margemSuperior: String(f.margemSuperior),
      margemDireita: String(f.margemDireita),
      margemInferior: String(f.margemInferior),
      margemEsquerda: String(f.margemEsquerda),
      cabecalhoHtml: String(f.cabecalhoHtml),
      rodapeHtml: String(f.rodapeHtml),
      alturaCabecalho: String(f.alturaCabecalho),
      alturaRodape: String(f.alturaRodape),
      modeloCapaHtml: String(f.modeloCapaHtml),
      cssAdicional: String(f.cssAdicional),
      fontes: f.fontes as string[],
      tamanhosFonte: f.tamanhosFonte as string[],
      fontePadrao: String(f.fontePadrao),
      tamanhoFontePadrao: String(f.tamanhoFontePadrao),
      ativo: ativo ? '1' : '',
    });
    const salvo = await layoutNoTs(id, campos(true));
    expect(salvo.mensagem).toBe('Layout salvo.');
    expect(await layout(id)).toEqual(gravado);
    // só desativar, como no PHP
    const desativado = await layoutNoTs(id, campos(false));
    expect(desativado.mensagem).toBe('Layout salvo.');
    expect(await layout(id)).toEqual({ ...gravado, active: false });
  }, 60_000);

  it('HTML do layout maior que a coluna (16 MB): recusa que diz o campo, nada gravado (fid-08)', async () => {
    const nome = `${P}Capa enorme`;
    const r = await layoutNoTs(null, { nome, rodapeHtml: `<p>${'a'.repeat(16_777_216)}</p>` });
    expect(r.mensagem).toBe(MENSAGENS_LAYOUTS.htmlGrande('rodapé'));
    const r2 = await layoutNoTs(null, { nome, modeloCapaHtml: '<p>a</p>'.repeat(1_048_576) });
    expect(r2.mensagem).toBe(MENSAGENS_LAYOUTS.htmlDenso('modelo de capa', NOS_HTML_MAX));
    const gravados = await amb.deps.banco.db
      .select({ id: intraLayouts.id })
      .from(intraLayouts)
      .where(eq(intraLayouts.name, nome));
    expect(gravados).toEqual([]);
  }, 60_000);

  it('CSS adicional e nomes de fonte maliciosos (D3/D4 corrigidos no PHP): filtrados na gravação, a mesma linha e o mesmo aviso', async () => {
    const campos: CamposLayout = {
      nome: `${P}Malicioso`,
      cssAdicional:
        '</style><script>alert(1)</script><style>\n.doc-content > p { margin: 0 }\na{background:url(http://terceiro.exemplo/x.png)}\n@import url(//terceiro.exemplo/a.css);',
      fontes: ['Arial', "x'}</style><script>alert(2)</script>", ' Times New Roman '],
      fontesExtras: 'Montserrat, Fonte/Nova',
      fontePadrao: "y'}</style><script>alert(3)</script>",
      ativo: '1',
    };
    const marco = await marcoAuditoria();
    const p = await layoutNoPhp(null, campos);
    const t = await layoutNoTs(null, campos);
    expect(t.mensagem).toBe(p.mensagem);
    expect(p.mensagem).toBe(
      'Layout salvo, mas o filtro de segurança alterou o CSS adicional (endereços externos, @import, expression, "<"…).',
    );
    const linhaPhp = await layout(p.id!);
    expect(await layout(t.id!)).toEqual(linhaPhp);
    expect(linhaPhp).toMatchObject({
      fonts: '["Arial","xstylescriptalert2script","Times New Roman","Montserrat","FonteNova"]',
      defaultFont: 'ystylescriptalert3script',
    });
    expect(linhaPhp!.customCss).toContain('.doc-content > p { margin: 0 }');
    expect(linhaPhp!.customCss).not.toMatch(/<|terceiro|@import/);
    const aPhp = await auditoria(marco, 'intra_layouts', p.id!);
    expect(await auditoria(marco, 'intra_layouts', t.id!)).toEqual(aPhp);

    // CSS comum: gravado como digitado, "Layout salvo." nos dois
    const comum: CamposLayout = { nome: `${P}Comum`, cssAdicional: ' .doc-content > p { margin: 0 } ' };
    const p2 = await layoutNoPhp(null, comum);
    const t2 = await layoutNoTs(null, comum);
    expect([p2.mensagem, t2.mensagem]).toEqual(['Layout salvo.', 'Layout salvo.']);
    expect(await layout(t2.id!)).toEqual(await layout(p2.id!));
    expect((await layout(p2.id!))!.customCss).toBe('.doc-content > p { margin: 0 }');
  });

  it('excluir em uso → desativa; livre → exclui; inexistente → "excluído" e auditoria', async () => {
    const db = amb.deps.banco.db;
    for (const l of [lPhp, lTs]) {
      await db.insert(intraDocuments).values({
        title: `${P}usa layout ${l}`,
        layoutId: l,
        publicToken: Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32),
      });
    }
    const excluir = async (idPhp: number, idTs: number, esperado: string) => {
      const marco = await marcoAuditoria();
      const r = await pessoas.a.php.postar('index.php?m=admin&a=layout_delete', { id: String(idPhp) });
      const t = await amb.app.inject({
        method: 'DELETE',
        url: `${API}/layouts/${idTs}`,
        ...comSessao(pessoas.a.ts),
      });
      const mPhp = r.avisos.map((a) => a.texto).join(' | ');
      expect(t.json<{ mensagem: string }>().mensagem).toBe(mPhp);
      expect(mPhp).toBe(esperado);
      expect(await layout(idTs)).toEqual(await layout(idPhp));
      const aPhp = await auditoria(marco, 'intra_layouts', idPhp);
      expect(await auditoria(marco, 'intra_layouts', idTs)).toEqual(aPhp);
      expect(aPhp.map((x) => [x.action, x.details, x.module])).toEqual([['layout.delete', null, 'admin']]);
    };
    await excluir(lPhp, lTs, 'Layout em uso por documentos — foi desativado em vez de excluído.');
    expect(await layout(lTs)).toMatchObject({ active: false, isDefault: false });

    const [a] = await db.insert(intraLayouts).values({ name: `${P}livre php` });
    const [b] = await db.insert(intraLayouts).values({ name: `${P}livre ts` });
    await excluir(a.insertId, b.insertId, 'Layout excluído.');
    expect(await layout(b.insertId)).toBeNull();

    await excluir(999_990, 999_991, 'Layout excluído.');
    void like;
  });

  it('Documentos: layout usado só por documento de doc_documents → desativa nos dois lados; usado só como capa → exclui e a capa do documento vira NULL (R96)', async () => {
    const db = amb.deps.banco.db;
    const novoLayout = async (nome: string, kind: 'page' | 'cover') =>
      (await db.insert(intraLayouts).values({ name: `${P}${nome}`, kind }))[0].insertId;
    const pagPhp = await novoLayout('docs página', 'page');
    const pagTs = await novoLayout('docs página', 'page');
    const capaPhp = await novoLayout('docs capa', 'cover');
    const capaTs = await novoLayout('docs capa', 'cover');
    const docs: number[] = [];
    for (const [pag, capa] of [
      [pagPhp, capaPhp],
      [pagTs, capaTs],
    ] as const) {
      const [d] = await db.insert(docDocuments).values({
        hospitalId: 1,
        title: `${P}documento com layout ${pag}`,
        category: 'POPs',
        isControlled: true,
        status: 'approved',
        expirationDate: '2030-01-31',
        source: 'editor',
        contentHtml: '<p>Texto fictício.</p>',
        layoutId: pag,
        coverLayoutId: capa,
      });
      docs.push(d.insertId);
    }
    try {
      const excluir = async (idPhp: number, idTs: number) => {
        const marco = await marcoAuditoria();
        const r = await pessoas.a.php.postar('index.php?m=admin&a=layout_delete', { id: String(idPhp) });
        const t = await amb.app.inject({
          method: 'DELETE',
          url: `${API}/layouts/${idTs}`,
          ...comSessao(pessoas.a.ts),
        });
        const mPhp = r.avisos.map((a) => a.texto).join(' | ');
        expect(t.json<{ mensagem: string }>().mensagem).toBe(mPhp);
        expect(await layout(idTs)).toEqual(await layout(idPhp));
        expect(await auditoria(marco, 'intra_layouts', idTs)).toEqual(
          await auditoria(marco, 'intra_layouts', idPhp),
        );
        return mPhp;
      };
      // admin_layouts.php:463-473: o uso em doc_documents.layout_id conta (não só o da Intranet)
      expect(await excluir(pagPhp, pagTs)).toBe(
        'Layout em uso por documentos — foi desativado em vez de excluído.',
      );
      expect(await layout(pagTs)).toMatchObject({ active: false, isDefault: false });
      // só como capa não conta: o layout sai e a chave estrangeira (ON DELETE SET NULL) solta a capa
      expect(await excluir(capaPhp, capaTs)).toBe('Layout excluído.');
      const linhas = await db
        .select({ id: docDocuments.id, layoutId: docDocuments.layoutId, capa: docDocuments.coverLayoutId })
        .from(docDocuments)
        .where(inArray(docDocuments.id, docs))
        .orderBy(docDocuments.id);
      expect(linhas).toEqual([
        { id: docs[0], layoutId: pagPhp, capa: null },
        { id: docs[1], layoutId: pagTs, capa: null },
      ]);
    } finally {
      await db.delete(docDocuments).where(inArray(docDocuments.id, docs));
    }
  }, 60_000);
});
