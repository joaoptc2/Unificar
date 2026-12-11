/**
 * Layouts grandes no papel — docs/porte-documentos.md, §21.6, "Sondas ao vivo".
 *
 * A sonda ao vivo (build de produção, heap de 512 MB) derrubou a API por falta
 * de memória com 40 pedidos ao papel de um documento cujos layouts (página e
 * capa) tinham cabeçalhos de 12 MB, e com 80 pedidos à rota só de metadados:
 * resolverPapel lia as linhas INTEIRAS de intra_layouts (três MEDIUMTEXT) a
 * cada pedido, antes do teto por pessoa, da vaga e da soma em montagem. Aqui
 * o que o processo traz do banco é contado na saída do pool (os textos das
 * linhas devolvidas), com layouts de 3 MB e 2 MB.
 *
 * Também: o custo da refiltragem (variável em atributo) pesa na decisão de
 * documento grande, e a gravação de um layout maior que o max_allowed_packet
 * do banco é recusada com 422 em vez de derrubar a conexão (500).
 */
import { randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { docDocuments, intraDocuments, intraLayouts } from '@unificar/db';
import { MENSAGENS_LAYOUTS } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  criarDocumento,
  criarSetor,
  limparDocumentos,
  raizDeTeste,
  vincular,
  type RaizDeTeste,
} from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { limparDocumentosELayouts, multipart } from '../apoio/intranet';

const P = 'tdlg_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const IFRAME = { 'sec-fetch-dest': 'iframe' };
const MB = 1024 * 1024;
/** Muito abaixo de qualquer parte de layout: só colunas leves, tamanhos e resumos. */
const LEVE = 64 * 1024;

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let setor: number;
let usuario: number;
let sessao: Sessao;
let layoutPagina: number;
let layoutCapa: number;
let documento: number;
let documentoIntranet: number;

function pedir(
  metodo: 'GET' | 'POST',
  url: string,
  extra: { headers?: Record<string, string>; payload?: Buffer } = {},
) {
  const s = comSessao(sessao);
  return amb.app.inject({
    method: metodo,
    url,
    cookies: s.cookies,
    headers: { ...s.headers, ...(extra.headers ?? {}) },
    ...(extra.payload ? { payload: extra.payload } : {}),
  });
}

/**
 * O resultado de `f` e quantos caracteres de texto as consultas devolveram ao
 * processo enquanto ela rodava (contados no pool: as linhas de cada SELECT).
 */
async function lidoDoBanco<T>(f: () => Promise<T>): Promise<{ r: T; lido: number }> {
  const pool = amb.deps.banco.pool;
  const original = pool.query.bind(pool) as (...a: unknown[]) => Promise<unknown>;
  let lido = 0;
  const contar = (v: unknown): void => {
    if (typeof v === 'string') lido += v.length;
    else if (Buffer.isBuffer(v)) lido += v.length;
    else if (Array.isArray(v)) v.forEach(contar);
    else if (v !== null && typeof v === 'object') Object.values(v).forEach(contar);
  };
  const espiao = vi.spyOn(pool, 'query').mockImplementation(((...a: unknown[]) =>
    original(...a).then((res) => {
      if (Array.isArray(res)) contar(res[0]);
      return res;
    })) as never);
  try {
    return { r: await f(), lido };
  } finally {
    espiao.mockRestore();
  }
}

/** Ocupa o teto de documentos grandes da pessoa (PAPEL_PESADOS_POR_PESSOA); devolve quem solta. */
function ocuparTetoDaPessoa(): () => void {
  const { porPessoa, o } = amb.app.cargaDocumentos;
  const soltar: (() => void)[] = [];
  for (let i = 0; i < o.pesadosPorPessoa; i++) {
    const s = porPessoa.tentar(`pessoa:${usuario}`);
    if (s) soltar.push(s);
  }
  return () => soltar.forEach((s) => s());
}

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: raiz.uploads } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentos(db, P);
  await limparDocumentosELayouts(db, P);
  setor = await criarSetor(db, `${P}Qualidade`, { codigo: 'QLG' });
  usuario = await criarUsuario(db, {
    username: `${P}leitor`,
    hash: await gerarHashSenha(SENHA),
    nome: 'Pessoa leitora',
  });
  await conceder(db, 'user', usuario, 'documentos', [
    'documents.view',
    'documents.export',
    'layouts.view',
    'layouts.create',
    'layouts.edit',
  ]);
  await conceder(db, 'user', usuario, 'intranet', ['documents.view']);
  await vincular(db, usuario, setor);
  // cabeçalhos de texto (3 MB e 2 MB): o tamanho importa, não a forma
  const [p] = await db.insert(intraLayouts).values({
    name: `${P}pagina`,
    kind: 'page',
    headerHtml: `<p>${'a'.repeat(3 * MB)}</p>`,
    headerHeight: 10,
  });
  layoutPagina = p.insertId;
  const [c] = await db.insert(intraLayouts).values({
    name: `${P}capa`,
    kind: 'cover',
    headerHtml: `<p>${'b'.repeat(2 * MB)}</p>`,
    coverHtml: '<h1>{{titulo}}</h1>',
  });
  layoutCapa = c.insertId;
  documento = await criarDocumento(db, {
    titulo: `${P}com layouts grandes`,
    setor,
    origem: 'editor',
    conteudo: '<p>corpo</p>',
    layoutId: layoutPagina,
  });
  await db.update(docDocuments).set({ coverLayoutId: layoutCapa }).where(eq(docDocuments.id, documento));
  const [i] = await db.insert(intraDocuments).values({
    title: `${P}intranet com layout grande`,
    contentHtml: '<p>corpo</p>',
    layoutId: layoutPagina,
    status: 'published',
    publicToken: randomBytes(16).toString('hex'),
    createdBy: usuario,
  });
  documentoIntranet = i.insertId;
  await limparTentativas(amb.deps);
  const r = await entrar(amb.app, `${P}leitor`, SENHA);
  if (!r.sessao) throw new Error('login falhou');
  sessao = r.sessao;
}, 120_000);

afterAll(async () => {
  vi.restoreAllMocks();
  const db = amb.deps.banco.db;
  await limparDocumentos(db, P);
  await limparDocumentosELayouts(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
  raiz.apagar();
}, 60_000);

describe('§21.6, sondas ao vivo: o papel não lê as partes do layout antes das barreiras', () => {
  it('rota só de metadados (GET /documentos/:id/papel): 200 sem trazer os cabeçalhos de 3 e 2 MB', async () => {
    const { r, lido } = await lidoDoBanco(() => pedir('GET', `${DOC}/documentos/${documento}/papel`));
    expect(r.statusCode).toBe(200);
    // antes: as duas linhas inteiras de intra_layouts (~5 MB) a cada pedido
    expect(lido, `${lido} caracteres lidos`).toBeLessThan(LEVE);
  });

  it('papel com o teto da pessoa cheio: 503 sem trazer as partes (recusa antes de ler)', async () => {
    const soltar = ocuparTetoDaPessoa();
    try {
      const { r, lido } = await lidoDoBanco(() =>
        pedir('GET', `${DOC}/documentos/${documento}/papel/pagina`, { headers: IFRAME }),
      );
      expect(r.statusCode).toBe(503);
      expect(r.headers['retry-after']).toBe('5');
      // antes: o 503 vinha depois de ler as linhas inteiras dos dois layouts
      expect(lido, `${lido} caracteres lidos`).toBeLessThan(LEVE);
    } finally {
      soltar();
    }
  });

  it('papel repetido: a 2ª abertura usa as partes do cache, sem trazer o texto cru de novo', async () => {
    const url = `${DOC}/documentos/${documento}/papel/pagina`;
    const primeira = await pedir('GET', url, { headers: IFRAME });
    expect(primeira.statusCode).toBe(200);
    expect(primeira.body).toContain('a'.repeat(1000));
    expect(primeira.body).toContain('b'.repeat(1000));
    const { r, lido } = await lidoDoBanco(() => pedir('GET', url, { headers: IFRAME }));
    expect(r.statusCode).toBe(200);
    expect(r.rawPayload.length).toBe(primeira.rawPayload.length);
    // antes: as linhas inteiras de novo (o resumo da chave era calculado no processo)
    expect(lido, `${lido} caracteres lidos`).toBeLessThan(LEVE);
  });

  it('Intranet, visualização (só metadados): 200 sem trazer o cabeçalho de 3 MB', async () => {
    const { r, lido } = await lidoDoBanco(() =>
      pedir('GET', `${API}/intranet/documentos/${documentoIntranet}/visualizacao`),
    );
    expect(r.statusCode).toBe(200);
    expect(lido, `${lido} caracteres lidos`).toBeLessThan(LEVE);
  });

  it('layouts: resumo sem as partes, e a pré-visualização com o teto cheio recusa antes de ler o layout', async () => {
    const resumo = await lidoDoBanco(() => pedir('GET', `${API}/layouts/${layoutPagina}/resumo`));
    expect(resumo.r.statusCode).toBe(200);
    expect(resumo.lido).toBeLessThan(LEVE);
    const soltar = ocuparTetoDaPessoa();
    try {
      const previa = await lidoDoBanco(() =>
        pedir('GET', `${API}/layouts/${layoutPagina}/previa`, { headers: IFRAME }),
      );
      expect(previa.r.statusCode).toBe(503);
      expect(previa.lido, `${previa.lido} caracteres lidos`).toBeLessThan(LEVE);
    } finally {
      soltar();
    }
  });
});

describe('§21.6, sondas ao vivo: a refiltragem pesa na decisão de documento grande', () => {
  it('papel de ~700 KB (abaixo de PAPEL_PESADO_KB) com ~1,5 M de refiltragem: com o teto da pessoa cheio, 503', async () => {
    const db = amb.deps.banco.db;
    // uma lista densa e UMA variável em atributo na mesma parte (a capa)
    const id = await criarDocumento(db, {
      titulo: `${P}lista com atributo`,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa: `<ul>${'<li>x</li>'.repeat(60_000)}</ul><p><b title="{{titulo}}">x</b></p>`,
    });
    const soltar = ocuparTetoDaPessoa();
    try {
      const r = await pedir('GET', `${DOC}/documentos/${id}/papel/pagina`, { headers: IFRAME });
      // antes: 200 — sem vaga nem teto por pessoa, cada pedido refazia o parse5 da capa
      expect(r.statusCode).toBe(503);
    } finally {
      soltar();
    }
    // com o teto livre, abre normalmente
    const livre = await pedir('GET', `${DOC}/documentos/${id}/papel/pagina`, { headers: IFRAME });
    expect(livre.statusCode).toBe(200);
  });

  it('o mesmo papel aberto de novo não refaz a refiltragem (guardada pelo texto trocado), e sai igual', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento(db, {
      titulo: `${P}lista repetida`,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa: `<ul>${'<li>x</li>'.repeat(40_000)}</ul><p><b title="{{titulo}}">x</b><a href="{{titulo}}">y</a></p>`,
    });
    const url = `${DOC}/documentos/${id}/papel/pagina`;
    const primeira = await pedir('GET', url, { headers: IFRAME });
    expect(primeira.statusCode).toBe(200);
    const g = amb.app.cargaDocumentos.refiltragens;
    const antes = g.refiltragens;
    const outras = await Promise.all([1, 2, 3].map(() => pedir('GET', url, { headers: IFRAME })));
    for (const r of outras) {
      expect(r.statusCode).toBe(200);
      expect(r.rawPayload.length).toBe(primeira.rawPayload.length);
    }
    // antes: cada abertura refazia o parse5 da capa inteira
    expect(g.refiltragens - antes).toBe(0);
  });
});

describe('§21.6, sondas ao vivo: layout maior que o pacote do banco', () => {
  it('cabeçalho e rodapé somando mais que o max_allowed_packet: 422 com mensagem, nada gravado', async () => {
    const db = amb.deps.banco.db;
    // o pacote do banco de teste (16 MB no MariaDB local); 4 MB fingidos se o servidor aceitar mais
    const pool = amb.deps.banco.pool;
    const original = pool.query.bind(pool) as (...a: unknown[]) => Promise<unknown>;
    const espiao = vi.spyOn(pool, 'query').mockImplementation(((...a: unknown[]) => {
      const q = a[0] as { sql?: string } | string;
      const texto = typeof q === 'string' ? q : (q?.sql ?? '');
      if (texto.includes('@@max_allowed_packet'))
        return Promise.resolve([[{ m: 4 * MB }], []]) as Promise<unknown>;
      return original(...a);
    }) as never);
    try {
      const m = multipart({
        nome: `${P}grande demais`,
        cabecalhoHtml: `<p>${'c'.repeat(2.5 * MB)}</p>`,
        rodapeHtml: `<p>${'d'.repeat(2 * MB)}</p>`,
      });
      const r = await pedir('POST', `${API}/layouts`, { payload: m.payload, headers: m.headers });
      // antes: 200 (o servidor de teste aceitava) — e com o pacote real excedido, 500
      expect(r.statusCode, r.body.slice(0, 200)).toBe(422);
      expect(r.json()).toEqual({ erro: 'validacao', mensagem: MENSAGENS_LAYOUTS.layoutGrandeParaOBanco(4) });
    } finally {
      espiao.mockRestore();
    }
    const gravados = await db
      .select({ id: intraLayouts.id })
      .from(intraLayouts)
      .where(eq(intraLayouts.name, `${P}grande demais`));
    expect(gravados).toEqual([]);
  });

  it('com o pacote real do banco (16 MB no MariaDB local): cabeçalho e rodapé de 9 MB → 422, não 500', async (ctx) => {
    const db = amb.deps.banco.db;
    const [linhas] = (await db.execute(sql`SELECT @@max_allowed_packet AS m`)) as unknown as [
      { m: unknown }[],
    ];
    const pacote = Number(linhas[0]?.m);
    // num servidor que aceita as três colunas cheias (o VPS: 64 MB), o caso não existe
    if (!(pacote < 18 * MB)) ctx.skip();
    const m = multipart({
      nome: `${P}grande demais real`,
      cabecalhoHtml: `<p>${'e'.repeat(9 * MB)}</p>`,
      rodapeHtml: `<p>${'f'.repeat(9 * MB)}</p>`,
    });
    const r = await pedir('POST', `${API}/layouts`, { payload: m.payload, headers: m.headers });
    // antes: a conexão caía no meio do INSERT, rollback falho e 500 "interno"
    expect(r.statusCode, r.body.slice(0, 200)).toBe(422);
    expect(r.json().mensagem).toBe(MENSAGENS_LAYOUTS.layoutGrandeParaOBanco(Math.floor(pacote / MB)));
  }, 60_000);
});
