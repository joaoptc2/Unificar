/**
 * Carga das páginas pesadas de documento e do PDF (achados seg-03, seg-04,
 * seg-07, pdf-01, pdf-02 e pdf-03 da verificação do piloto):
 *
 *  - cada versão é sanitizada UMA vez (cache por versão): a 2ª leitura da
 *    cópia pública, do papel e do editor não lê o conteúdo nem sanitiza de
 *    novo; uma versão nova (inclusive gravada pelo PHP, direto no banco)
 *    troca a chave; a visualização (metadados) nem sanitiza; as partes do
 *    layout também (item 26), inclusive com o PHP gravando no mesmo segundo;
 *  - rajada de 20 pedidos anônimos a um documento grande: no máximo uma
 *    sanitização, todos respondidos (200 ou 503 com Retry-After), a API de pé;
 *  - PDF: teto por pessoa (seg-04), recusa barata pelo tamanho do texto antes
 *    de abrir o navegador (pdf-01) e navegador travado aposentado e morto
 *    (pdf-02);
 *  - noindex no shell/manifesto e no JSON público (seg-07).
 */
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { eq, sql } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { intraDocumentVersions, intraDocuments, intraLayouts } from '@unificar/db';
import { MENSAGENS_INTRANET } from '@unificar/shared';
import { Lotado } from '../../src/nucleo/documentos/carga';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { PNG_1PX, limparDocumentosELayouts, multipart } from '../apoio/intranet';

const P = 'tcarga_';
const SENHA = 'Senha@Forte1';
let amb: AmbienteTeste;
let uploads: string;
let layoutPadrao: number;
let seq = 0;
const s: Record<'admin' | 'leitor' | 'outro', Sessao> = {} as never;

const TODAS = [
  'documents.view', 'documents.create', 'documents.edit', 'documents.publish', 'documents.export',
  'history.view',
]; // prettier-ignore

/** ~2 MB de parágrafos comuns: acima do PAPEL_PESADO_KB destes testes. */
const GRANDE = Array.from(
  { length: 11_000 },
  (_, i) => `<p>Parágrafo ${i} com texto corrido de um comunicado interno do hospital.</p>`,
).join('');

/** O PNG de 1 pixel com um bloco tEXt de `bytes` (CRC certo): imagem válida e grande em bytes. */
function pngComTexto(bytes: number): Buffer {
  const dados = Buffer.concat([Buffer.from('tEXt'), Buffer.from('Comment\0'), Buffer.alloc(bytes, 0x61)]);
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(dados.length - 4);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(dados));
  return Buffer.concat([PNG_1PX.subarray(0, 33), tamanho, dados, crc, PNG_1PX.subarray(33)]);
}

function token(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function criarDocumento(campos: Partial<typeof intraDocuments.$inferInsert> = {}) {
  const db = amb.deps.banco.db;
  const [r] = await db.insert(intraDocuments).values({
    title: `${P}doc ${++seq}`,
    contentHtml: '<p>conteúdo</p>',
    publicToken: token(),
    layoutId: layoutPadrao,
    ...campos,
  });
  await db.insert(intraDocumentVersions).values({
    documentId: r.insertId,
    version: 1,
    title: `${P}doc ${seq}`,
    contentHtml: campos.contentHtml ?? '<p>conteúdo</p>',
    layoutId: layoutPadrao,
  });
  const [d] = await db.select().from(intraDocuments).where(eq(intraDocuments.id, r.insertId));
  return d!;
}

const publica = (a: AmbienteTeste, t: string, pagina = true) =>
  a.app.inject({
    method: 'GET',
    url: `${API}/publico/intranet/documento${pagina ? '/pagina' : ''}?token=${t}`,
  });
const pedir = (a: AmbienteTeste, quem: Sessao, url: string) =>
  a.app.inject({ method: 'GET', url: `${API}${url}`, ...comSessao(quem) });

async function preparar(a: AmbienteTeste, login: string): Promise<Sessao> {
  await limparTentativas(a.deps);
  return (await entrar(a.app, login, SENHA)).sessao!;
}

/**
 * Item 26: o cabeçalho, o rodapé e o modelo de capa do layout entram no mesmo
 * cache (e na mesma contagem). Os testes que contam a sanitização do
 * CONTEÚDO abrem antes um documento pequeno com o layout padrão, para as
 * partes dele já estarem guardadas.
 */
async function aquecerLayoutPadrao(): Promise<void> {
  const d = await criarDocumento({ status: 'published', isPublic: true });
  expect((await publica(amb, d.publicToken)).statusCode).toBe(200);
}

beforeAll(async () => {
  uploads = await mkdtemp(join(tmpdir(), 'unificar-carga-'));
  amb = await montarAmbiente({
    extra: {
      UPLOADS_DIR: uploads,
      PDF_SEM_SANDBOX: '1',
      PAPEL_PESADO_KB: '64',
      PAPEL_PESADOS_SIMULTANEOS: '1',
      PAPEL_PESADOS_FILA: '0',
      PAPEL_PESADOS_POR_PESSOA: '1',
      PDF_POR_PESSOA: '1',
      PDF_HTML_MAX_MB: '0.5',
    },
  });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentosELayouts(db, P);
  const [padrao] = await db
    .select()
    .from(intraLayouts)
    .where(sql`${intraLayouts.isDefault} = 1 AND ${intraLayouts.active} = 1`);
  layoutPadrao = padrao!.id;
  const hash = await gerarHashSenha(SENHA);
  for (const quem of ['admin', 'leitor', 'outro'] as const) {
    const id = await criarUsuario(db, { username: `${P}${quem}`, hash, nome: `Pessoa ${quem}` });
    await conceder(db, 'user', id, 'intranet', TODAS);
    s[quem] = await preparar(amb, `${P}${quem}`);
  }
}, 60_000);

afterAll(async () => {
  await limparDocumentosELayouts(amb.deps.banco.db, P);
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
  await rm(uploads, { recursive: true, force: true });
});

describe('cache de sanitizados (seg-03, pdf-03)', () => {
  it('cada versão é sanitizada uma vez; a visualização nem sanitiza; versão nova troca a chave', async () => {
    const cache = amb.app.cargaDocumentos.cache;
    await aquecerLayoutPadrao();
    const doc = await criarDocumento({
      contentHtml: `${GRANDE}<p>MARCA-V1 <img src=x onerror=alert(1)></p>`,
      status: 'published',
      isPublic: true,
    });
    const antes = cache.sanitizacoes;
    const r1 = await publica(amb, doc.publicToken);
    expect(r1.statusCode).toBe(200);
    expect(r1.body).toContain('MARCA-V1');
    expect(r1.body).not.toContain('onerror');
    expect(cache.sanitizacoes).toBe(antes + 1);
    // a mesma versão de novo: pela cópia pública, pelo papel e pelo editor — nenhuma sanitização nova
    expect((await publica(amb, doc.publicToken)).statusCode).toBe(200);
    expect((await pedir(amb, s.admin, `/intranet/documentos/${doc.id}/pagina`)).statusCode).toBe(200);
    const ed = await pedir(amb, s.admin, `/intranet/editor/${doc.id}`);
    expect(ed.statusCode).toBe(200);
    expect(ed.json<{ documento: { conteudoHtml: string } }>().documento.conteudoHtml).toContain('MARCA-V1');
    expect((await pedir(amb, s.admin, `/intranet/documentos/${doc.id}/visualizacao`)).statusCode).toBe(200);
    expect(cache.sanitizacoes).toBe(antes + 1);

    // versão nova gravada por fora (como o PHP grava): conteúdo, versão e updated_at mudam
    await amb.deps.banco.db
      .update(intraDocuments)
      .set({ contentHtml: `${GRANDE}<p>MARCA-V2</p>`, currentVersion: 2 })
      .where(eq(intraDocuments.id, doc.id));
    const r2 = await publica(amb, doc.publicToken);
    expect(r2.body).toContain('MARCA-V2');
    expect(r2.body).not.toContain('MARCA-V1');
    expect(cache.sanitizacoes).toBe(antes + 2);
    // a versão antiga (histórico) tem chave própria e continua certa
    const v1 = await pedir(amb, s.admin, `/intranet/documentos/${doc.id}/pagina?v=1`);
    expect(v1.statusCode).toBe(200);
  });

  it('rajada de 20 pedidos anônimos ao documento grande: uma sanitização, todos respondidos, a API de pé', async () => {
    const cache = amb.app.cargaDocumentos.cache;
    await aquecerLayoutPadrao();
    const doc = await criarDocumento({
      contentHtml: `${GRANDE}<p>RAJADA</p>`,
      status: 'published',
      isPublic: true,
    });
    const antes = cache.sanitizacoes;
    const rs = await Promise.all(Array.from({ length: 20 }, () => publica(amb, doc.publicToken)));
    const status = rs.map((r) => r.statusCode);
    expect(status.every((c) => c === 200 || c === 503)).toBe(true);
    expect(status).toContain(200);
    expect(status).toContain(503); // uma vaga, sem fila, uma por IP: o resto é recusado na hora
    const recusa = rs.find((r) => r.statusCode === 503)!;
    expect(recusa.headers['retry-after']).toBe('5');
    expect(recusa.json()).toEqual({ erro: 'ocupado', mensagem: MENSAGENS_INTRANET.documentoOcupado });
    expect(cache.sanitizacoes - antes).toBeLessThanOrEqual(1);
    expect(amb.app.cargaDocumentos.vagas.estado()).toEqual({ ocupadas: 0, naFila: 0 });
    expect((await amb.app.inject({ method: 'GET', url: `${API}/healthz` })).statusCode).toBe(200);
    // depois da rajada, abre normalmente (a vaga foi devolvida ao fim de cada resposta)
    expect((await publica(amb, doc.publicToken)).statusCode).toBe(200);
  });

  it('a mesma pessoa não abre dois documentos grandes ao mesmo tempo; documento pequeno não conta', async () => {
    const a = await criarDocumento({ contentHtml: GRANDE });
    const b = await criarDocumento({ contentHtml: GRANDE });
    // O 1º pedido fica parado DENTRO da reserva — na leitura do conteúdo pelo
    // cache, que vem depois de reservar — até o teste mandar seguir; o 2º só
    // sai depois disso. Antes os dois saíam juntos (Promise.all) e, numa
    // máquina carregada, o 1º às vezes terminava e devolvia a vaga antes de o
    // 2º pedir: [200, 200] de vez em quando.
    const carga = amb.app.cargaDocumentos;
    const { cache } = carga;
    const obter = cache.obter.bind(cache);
    const reservar = carga.reservar.bind(carga);
    let entrou!: () => void;
    const dentro = new Promise<void>((r) => (entrou = r));
    let seguir!: () => void;
    const solto = new Promise<void>((r) => (seguir = r));
    const recusas: string[] = [];
    cache.obter = async (chave, ler) => {
      if (chave.startsWith(`d:${a.id}:`)) {
        entrou();
        await solto;
      }
      return obter(chave, ler);
    };
    carga.reservar = async (chave, bytes) => {
      try {
        return await reservar(chave, bytes);
      } catch (e) {
        if (e instanceof Lotado) recusas.push(e.motivo);
        throw e;
      }
    };
    let pa: ReturnType<typeof pedir> | undefined;
    try {
      pa = pedir(amb, s.leitor, `/intranet/documentos/${a.id}/pagina`);
      const primeiro = await Promise.race([
        dentro.then(() => 'parado na leitura do conteúdo'),
        pa.then((r) => `terminou (${r.statusCode}) sem passar pela leitura do conteúdo`),
      ]);
      expect(primeiro, '1º pedido').toBe('parado na leitura do conteúdo');
      const rb = await pedir(amb, s.leitor, `/intranet/documentos/${b.id}/pagina`);
      expect(rb.statusCode).toBe(503);
      expect(rb.headers['retry-after']).toBe('5');
      expect(rb.json()).toEqual({ erro: 'ocupado', mensagem: MENSAGENS_INTRANET.documentoOcupado });
      // recusado pelo teto da PESSOA (não pela vaga, que também está tomada)
      expect(recusas).toEqual(['pessoa']);
      seguir();
      expect((await pa).statusCode).toBe(200);
    } finally {
      seguir();
      cache.obter = obter;
      carga.reservar = reservar;
      await pa; // mesmo numa falha acima: o 1º devolve a vaga antes do próximo teste
    }
    // terminado o 1º, a vaga e o teto voltam: o 2º abre
    expect((await pedir(amb, s.leitor, `/intranet/documentos/${b.id}/pagina`)).statusCode).toBe(200);
    const pequeno = await criarDocumento();
    const rp = await Promise.all(
      Array.from({ length: 5 }, () => pedir(amb, s.leitor, `/intranet/documentos/${pequeno.id}/pagina`)),
    );
    expect(rp.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200]);
  });
});

describe('cabeçalho, rodapé e modelo de capa do layout pelo cache de sanitizados (item 26)', () => {
  it('a 2ª renderização não sanitiza o layout de novo (papel, cópia pública e PDF); gravar o layout no app novo ou pelo PHP invalida', async () => {
    const db = amb.deps.banco.db;
    const cache = amb.app.cargaDocumentos.cache;
    const hash = await gerarHashSenha(SENHA);
    const idEditor = await criarUsuario(db, { username: `${P}layouts`, hash, nome: 'Pessoa Layouts' });
    await conceder(db, 'user', idEditor, 'intranet', [...TODAS, 'layouts.view', 'layouts.edit']);
    const editor = await preparar(amb, `${P}layouts`);
    // ~270 KB de imagem embutida no cabeçalho (o caso do achado tinha 15 MB)
    const imagem = `data:image/png;base64,${pngComTexto(200_000).toString('base64')}`;
    const [r] = await db.insert(intraLayouts).values({
      name: `${P}layout do cache`,
      kind: 'both',
      isDefault: false,
      active: true,
      headerHtml: `<p>CAB-V1 <img src="${imagem}"></p>`,
      headerHeight: 20,
      footerHtml: '<p>ROD-V1 v{{versao}}</p>',
      footerHeight: 10,
      coverHtml: '<h1>CAPA-V1 {{titulo}}</h1>',
    });
    const layoutId = r.insertId;
    const doc = await criarDocumento({
      layoutId,
      coverLayoutId: layoutId,
      status: 'published',
      isPublic: true,
    });
    // o papel sem o nonce da CSP (um novo a cada resposta)
    const papel = async () => {
      const p = await pedir(amb, editor, `/intranet/documentos/${doc.id}/pagina`);
      expect(p.statusCode).toBe(200);
      return p.body.replace(/ nonce="[^"]+"/g, '');
    };

    const antes = cache.sanitizacoes;
    const p1 = await papel();
    expect(p1).toContain('CAB-V1');
    expect(p1).toContain('CAPA-V1');
    // o conteúdo + as três partes do layout (o mesmo layout nas páginas e na capa: as mesmas chaves)
    expect(cache.sanitizacoes).toBe(antes + 4);
    // a 2ª renderização, a cópia pública e o PDF: nenhuma sanitização nova
    expect(await papel()).toBe(p1);
    expect((await publica(amb, doc.publicToken)).statusCode).toBe(200);
    const pdf = await pedir(amb, editor, `/intranet/documentos/${doc.id}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(cache.sanitizacoes).toBe(antes + 4);

    // gravado pelo app novo (mesmo segundo: o updated_at pode nem mudar) → as partes saem do cache
    const m = multipart({
      nome: `${P}layout do cache`,
      ativo: '1',
      cabecalhoHtml: `<p>CAB-V2 <img src="${imagem}"></p>`,
      alturaCabecalho: '20',
      rodapeHtml: '<p>ROD-V1 v{{versao}}</p>',
      alturaRodape: '10',
      modeloCapaHtml: '<h1>CAPA-V1 {{titulo}}</h1>',
    });
    const g = await amb.app.inject({
      method: 'PUT',
      url: `${API}/layouts/${layoutId}`,
      ...comSessao(editor, m.headers),
      payload: m.payload,
    });
    expect(g.statusCode, g.body).toBe(200);
    const p2 = await papel();
    expect(p2).toContain('CAB-V2');
    expect(p2).not.toContain('CAB-V1');
    expect(cache.sanitizacoes).toBe(antes + 4 + 3);
    expect(await papel()).toBe(p2);
    expect(cache.sanitizacoes).toBe(antes + 4 + 3);

    // gravado pelo PHP (direto no banco; o ON UPDATE CURRENT_TIMESTAMP muda o updated_at)
    await db
      .update(intraLayouts)
      .set({ headerHtml: '<p>CAB-V3</p>', updatedAt: sql`NOW() + INTERVAL 2 SECOND` })
      .where(eq(intraLayouts.id, layoutId));
    const p3 = await papel();
    expect(p3).toContain('CAB-V3');
    expect(cache.sanitizacoes).toBe(antes + 4 + 3 + 3);

    // gravado pelo PHP de novo no MESMO segundo, com o cabeçalho do mesmo
    // tamanho: o updated_at fica o mesmo (aqui, posto no valor atual — o que o
    // ON UPDATE CURRENT_TIMESTAMP gravaria dentro do mesmo segundo). A chave
    // tem um resumo do texto: o papel usa o cabeçalho novo (antes, com só o
    // tamanho na chave, o CAB-V3 ficava até a chave sair do cache) e só ele é
    // sanitizado de novo
    await db
      .update(intraLayouts)
      .set({ headerHtml: '<p>CAB-V4</p>', updatedAt: sql`${intraLayouts.updatedAt}` })
      .where(eq(intraLayouts.id, layoutId));
    const p4 = await papel();
    expect(p4).toContain('CAB-V4');
    expect(p4).not.toContain('CAB-V3');
    expect(cache.sanitizacoes).toBe(antes + 4 + 3 + 3 + 1);
  }, 60_000);
});

describe('gravação grande também pega vaga (seg-08)', () => {
  it('duas gravações grandes da mesma pessoa ao mesmo tempo: uma espera a vaga (503 aqui, sem fila); a pequena não conta', async () => {
    const corpo = (titulo: string, conteudoHtml: string) => ({
      method: 'POST' as const,
      url: `${API}/intranet/documentos`,
      ...comSessao(s.outro),
      headers: { ...comSessao(s.outro).headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ titulo, conteudoHtml }),
    });
    // A 1ª gravação fica parada logo DEPOIS de reservar (no hook onRequest,
    // antes de ler o corpo) até o teste mandar seguir; a 2ª só sai depois
    // disso. Antes as duas saíam juntas (Promise.all), com a mesma disputa do
    // teste de leitura acima: se a 1ª terminasse e devolvesse a vaga antes de
    // a 2ª reservar, saía [200, 200].
    const carga = amb.app.cargaDocumentos;
    const reservar = carga.reservar.bind(carga);
    let entrou!: () => void;
    const dentro = new Promise<void>((r) => (entrou = r));
    let seguir!: () => void;
    const solto = new Promise<void>((r) => (seguir = r));
    const recusas: string[] = [];
    let segurar = true;
    carga.reservar = async (chave, bytes) => {
      let liberar: Awaited<ReturnType<typeof reservar>>;
      try {
        liberar = await reservar(chave, bytes);
      } catch (e) {
        if (e instanceof Lotado) recusas.push(e.motivo);
        throw e;
      }
      if (segurar && bytes > carga.o.pesadoBytes) {
        segurar = false;
        entrou();
        await solto;
      }
      return liberar;
    };
    let pa: ReturnType<typeof pedir> | undefined; // a mesma resposta do inject
    try {
      pa = amb.app.inject(corpo(`${P}gravar a`, GRANDE));
      const primeiro = await Promise.race([
        dentro.then(() => 'parada com a vaga'),
        pa.then((r) => `terminou (${r.statusCode}) sem reservar`),
      ]);
      expect(primeiro, '1ª gravação').toBe('parada com a vaga');
      const b = await amb.app.inject(corpo(`${P}gravar b`, GRANDE));
      expect(b.statusCode).toBe(503);
      expect(b.headers['retry-after']).toBe('5');
      expect(b.json()).toEqual({ erro: 'ocupado', mensagem: MENSAGENS_INTRANET.documentoOcupado });
      // recusada pelo teto da PESSOA, na hora (não pela vaga, que também está tomada)
      expect(recusas).toEqual(['pessoa']);
      seguir();
      expect((await pa).statusCode).toBe(200);
    } finally {
      seguir();
      carga.reservar = reservar;
      await pa; // mesmo numa falha acima: a 1ª devolve a vaga antes do próximo teste
    }
    expect(amb.app.cargaDocumentos.vagas.estado()).toEqual({ ocupadas: 0, naFila: 0 });
    const pequenas = await Promise.all(
      [1, 2, 3].map((i) => amb.app.inject(corpo(`${P}gravar pequena ${i}`, '<p>x</p>'))),
    );
    expect(pequenas.map((r) => r.statusCode)).toEqual([200, 200, 200]);
  });
});

describe('PDF (seg-04, pdf-01)', () => {
  it('teto por pessoa: o 2º PDF simultâneo da mesma pessoa é recusado na hora; o de outra pessoa sai', async () => {
    const doc = await criarDocumento({ contentHtml: '<p>pdf</p>'.repeat(500) });
    const url = `/intranet/documentos/${doc.id}/pdf`;
    const t0 = Date.now();
    const [r1, r2, r3] = await Promise.all([
      pedir(amb, s.leitor, url),
      (async () => {
        await new Promise((r) => setTimeout(r, 30));
        const r = await pedir(amb, s.leitor, url);
        return { r, ms: Date.now() - t0 };
      })(),
      pedir(amb, s.outro, url),
    ]);
    expect(r1.statusCode).toBe(200);
    expect(r3.statusCode).toBe(200);
    expect(r2.r.statusCode).toBe(503);
    expect(r2.r.headers['retry-after']).toBe('5');
    expect(r2.r.json()).toEqual({ erro: 'pdf_ocupado', mensagem: MENSAGENS_INTRANET.pdfOcupado });
    // depois, a mesma pessoa volta a gerar
    expect((await pedir(amb, s.leitor, url)).statusCode).toBe(200);
  }, 60_000);

  it('texto acima de PDF_HTML_MAX_MB → 422 pdf_grande antes de abrir o navegador', async () => {
    const limpo = await montarAmbiente({
      extra: { UPLOADS_DIR: uploads, PDF_SEM_SANDBOX: '1', PDF_HTML_MAX_MB: '0.5' },
    });
    try {
      const quem = await preparar(limpo, `${P}admin`);
      const doc = await criarDocumento({ contentHtml: GRANDE }); // ~0,9 MB fora de imagens
      const t0 = Date.now();
      const r = await pedir(limpo, quem, `/intranet/documentos/${doc.id}/pdf`);
      expect(r.statusCode).toBe(422);
      expect(r.json()).toEqual({ erro: 'pdf_grande', mensagem: MENSAGENS_INTRANET.pdfGrandeDemais });
      expect(Date.now() - t0).toBeLessThan(3000);
      // nenhum navegador foi aberto por este pedido
      expect(await limpo.app.motorPdf.pidDoNavegador()).toBeUndefined();
      // pdf2-03: a recusa vem do texto cru, ANTES de sanitizar e montar o papel
      // (antes, cada 422 de uma versão de 15 MB parava o laço por 1,7–3,5 s)
      expect(limpo.app.cargaDocumentos.cache.sanitizacoes).toBe(0);
      expect((await pedir(limpo, quem, `/intranet/documentos/${doc.id}/pdf?v=1`)).statusCode).toBe(422);
      expect(limpo.app.cargaDocumentos.cache.sanitizacoes).toBe(0);
      // documento grande por causa de uma imagem (pouco texto): a recusa barata não o pega
      const comImagem = await criarDocumento({
        contentHtml: `<p>Com imagem</p><img src="data:image/png;base64,${pngComTexto(700_000).toString('base64')}">`,
      });
      const ri = await pedir(limpo, quem, `/intranet/documentos/${comImagem.id}/pdf`);
      expect(ri.statusCode).toBe(200);
      expect(ri.headers['content-type']).toBe('application/pdf');
    } finally {
      await limpo.encerrar();
    }
  }, 60_000);

  it('carga2-02 (o mesmo teto do PDF dos Documentos): papel com imagens acima de PDF_PAPEL_MAX_MB → 422 pdf_grande sem abrir o navegador', async () => {
    const limpo = await montarAmbiente({
      extra: { UPLOADS_DIR: uploads, PDF_SEM_SANDBOX: '1', PDF_PAPEL_MAX_MB: '1', PDF_MONTAGEM_MAX_MB: '2' },
    });
    try {
      const quem = await preparar(limpo, `${P}admin`);
      // pouco texto e uma foto de ~1,6 MB em base64: a recusa pelo texto (PDF_HTML_MAX_MB) não a pega
      const foto = await criarDocumento({
        contentHtml: `<p>Com foto</p><img src="data:image/png;base64,${pngComTexto(1_200_000).toString('base64')}">`,
      });
      const r = await pedir(limpo, quem, `/intranet/documentos/${foto.id}/pdf`);
      expect(r.statusCode).toBe(422);
      expect(r.json()).toEqual({ erro: 'pdf_grande', mensagem: MENSAGENS_INTRANET.pdfGrandeDemais });
      expect(await limpo.app.motorPdf.pidDoNavegador()).toBeUndefined();
      expect(limpo.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0);
      // abaixo do teto, o PDF sai normalmente
      const comum = await criarDocumento({ contentHtml: '<p>Comunicado comum.</p>' });
      expect((await pedir(limpo, quem, `/intranet/documentos/${comum.id}/pdf`)).statusCode).toBe(200);
      expect(limpo.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0);
    } finally {
      await limpo.encerrar();
    }
  }, 60_000);
});

describe('PDF: páginas, estilos caros e elementos (seg-10, pdf2-01, pdf2-02)', () => {
  it('altura absurda e sombra enorme não seguram a vaga; tabela acima do teto de elementos → 422 sem abrir o navegador', async () => {
    const outro = await montarAmbiente({
      extra: { UPLOADS_DIR: uploads, PDF_SEM_SANDBOX: '1', PDF_ELEMENTOS_MAX: '3000' },
    });
    try {
      const quem = await preparar(outro, `${P}admin`);
      const pdf = async (contentHtml: string) => {
        const doc = await criarDocumento({ contentHtml });
        const t0 = Date.now();
        const r = await pedir(outro, quem, `/intranet/documentos/${doc.id}/pdf`);
        return { r, ms: Date.now() - t0 };
      };
      // pdf2-01: 3 000+ elementos (tabela de planilha) → recusa barata, antes do Chromium
      const tabela = `<table><tbody>${`<tr>${'<td>1</td>'.repeat(10)}</tr>`.repeat(400)}</tbody></table>`;
      const t = await pdf(tabela);
      expect(t.r.statusCode).toBe(422);
      expect(t.r.json()).toEqual({ erro: 'pdf_grande', mensagem: MENSAGENS_INTRANET.pdfGrandeDemais });
      expect(await outro.app.motorPdf.pidDoNavegador()).toBeUndefined();

      // seg-10/pdf2-02: 37 bytes de style com altura absurda — antes, 20 s de vaga e 503 pdf_demorou
      const alto = await pdf('<div style="height:3000000mm">x</div>');
      expect(alto.r.statusCode).toBe(200);
      expect(alto.ms).toBeLessThan(5000);
      expect((await PDFDocument.load(alto.r.rawPayload)).getPageCount()).toBe(1);
      // a altura que não vem de style (atributo height da tabela): medida antes de imprimir → 422 rápido
      const tabelaAlta = await pdf('<table height="9000000"><tbody><tr><td>x</td></tr></tbody></table>');
      expect(tabelaAlta.r.statusCode).toBe(422);
      expect(tabelaAlta.r.json()).toEqual({
        erro: 'pdf_grande',
        mensagem: MENSAGENS_INTRANET.pdfGrandeDemais,
      });
      expect(tabelaAlta.ms).toBeLessThan(5000);
      // sombra enorme em cem folhas (antes: os 20 s inteiros)
      const sombra = await pdf(
        '<p style="box-shadow:0 0 0 2000px red, 0 0 400px 900px blue; page-break-after:always">x</p>'.repeat(
          100,
        ),
      );
      expect(sombra.r.statusCode).toBe(200);
      expect(sombra.ms).toBeLessThan(8000);
      // e o PDF de sempre continua saindo
      expect((await pdf('<p>Comunicado comum.</p>')).r.statusCode).toBe(200);
    } finally {
      await outro.encerrar();
    }
  }, 90_000);
});

/** Estado do processo em /proc ('Z' = zumbi; null = não existe mais). */
function estadoDoProcesso(pid: number): string | null {
  try {
    return readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]!.slice(0, 1);
  } catch {
    return null;
  }
}

describe('navegador travado (pdf-02)', () => {
  it('é aposentado no prazo: o PDF seguinte abre outro navegador, e o travado é morto', async () => {
    const lento = await montarAmbiente({
      extra: { UPLOADS_DIR: uploads, PDF_SEM_SANDBOX: '1', PDF_TEMPO_MAX_MS: '1500' },
    });
    let pid1: number | undefined;
    try {
      const quem = await preparar(lento, `${P}admin`);
      const doc = await criarDocumento({ contentHtml: '<p>leve</p>' });
      const url = `/intranet/documentos/${doc.id}/pdf`;
      expect((await pedir(lento, quem, url)).statusCode).toBe(200);
      pid1 = await lento.app.motorPdf.pidDoNavegador();
      expect(pid1).toBeGreaterThan(0);
      process.kill(pid1!, 'SIGSTOP');
      const t0 = Date.now();
      const preso = await pedir(lento, quem, url);
      expect(preso.statusCode).toBe(503);
      expect(preso.json()).toMatchObject({ erro: 'pdf_demorou' });
      expect(Date.now() - t0).toBeLessThan(5000);
      // com o defeito, este também esperava o prazo e dava 503 (o mesmo navegador preso)
      const depois = await pedir(lento, quem, url);
      expect(depois.statusCode).toBe(200);
      const pid2 = await lento.app.motorPdf.pidDoNavegador();
      expect(pid2).not.toBe(pid1);
      // o travado não responde ao close(): morto com SIGKILL depois de 5 s
      const limite = Date.now() + 12_000;
      while (Date.now() < limite && !['Z', null].includes(estadoDoProcesso(pid1!))) {
        await new Promise((r) => setTimeout(r, 200));
      }
      expect(['Z', null]).toContain(estadoDoProcesso(pid1!));
    } finally {
      if (pid1) {
        try {
          process.kill(pid1, 'SIGCONT');
        } catch {
          // já morto
        }
      }
      await lento.encerrar();
    }
  }, 60_000);
});

describe('noindex (seg-07)', () => {
  it('manifesto (contexto estático) e JSON público com X-Robots-Tag', async () => {
    const m = await amb.app.inject({ method: 'GET', url: '/app/manifest.webmanifest' });
    expect(m.statusCode).toBe(200);
    expect(m.headers['x-robots-tag']).toBe('noindex, nofollow');
    const doc = await criarDocumento({ status: 'published', isPublic: true });
    const j = await publica(amb, doc.publicToken, false);
    expect(j.statusCode).toBe(200);
    expect(j.headers['x-robots-tag']).toBe('noindex, nofollow');
    const nada = await publica(amb, '00', false);
    expect(nada.statusCode).toBe(404);
    expect(nada.headers['x-robots-tag']).toBe('noindex, nofollow');
  });
});

describe('conferência do gerador de PDF (pdf-07)', () => {
  it('/healthz/pdf só no loopback: gera uma página; Chromium inutilizável → 503 (o /healthz continua 200)', async () => {
    const r = await amb.app.inject({ method: 'GET', url: `${API}/healthz/pdf` });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, paginas: 1 });
    // de fora (direto ou pelo Nginx, com o IP do cliente no X-Forwarded-For): não existe
    const fora = await amb.app.inject({
      method: 'GET',
      url: `${API}/healthz/pdf`,
      remoteAddress: '198.51.100.20',
    });
    expect(fora.statusCode).toBe(404);
    const peloNginx = await amb.app.inject({
      method: 'GET',
      url: `${API}/healthz/pdf`,
      headers: { 'x-forwarded-for': '198.51.100.21' },
    });
    expect(peloNginx.statusCode).toBe(404);

    const quebrado = await montarAmbiente({
      extra: {
        UPLOADS_DIR: uploads,
        PDF_SEM_SANDBOX: '1',
        PDF_CHROMIUM_PATH: '/nao/existe/chrome-headless-shell',
      },
    });
    try {
      const rq = await quebrado.app.inject({ method: 'GET', url: `${API}/healthz/pdf` });
      expect(rq.statusCode).toBe(503);
      expect(rq.json()).toEqual({ ok: false, erro: 'pdf_indisponivel' });
      expect((await quebrado.app.inject({ method: 'GET', url: `${API}/healthz` })).statusCode).toBe(200);
    } finally {
      await quebrado.encerrar();
    }
  }, 60_000);
});
