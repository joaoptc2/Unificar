/**
 * Medida do papel em bytes UTF-8 — docs/porte-documentos.md, §21.6.
 *
 * Os tetos (PAPEL_MAX_MB, PAPEL_MONTAGEM_MAX_MB, PDF_PAPEL_MAX_MB,
 * PDF_HTML_MAX_MB), a vaga de documento grande (PAPEL_PESADO_KB) e as somas
 * em montagem são bytes; a medida somava String.length (unidades UTF-16) e
 * as partes do layout entravam na reserva pelo mesmo .length. Um título de
 * '€' (3 bytes, não escapado) ou um cabeçalho de '中' passavam com um terço
 * do tamanho de verdade. A pasta de uploads é temporária.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { intraLayouts } from '@unificar/db';
import { MENSAGENS_INTRANET } from '@unificar/shared';
import type { PedidoPdf } from '../../src/nucleo/documentos/pdf/motor';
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
import { limparDocumentosELayouts } from '../apoio/intranet';

const P = 'tdocb_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const MB = 1024 * 1024;
const IFRAME = { 'sec-fetch-dest': 'iframe' };
const TODAS = [
  'documents.view', 'documents.create', 'documents.edit', 'documents.export', 'documents.approve',
  'documents.acknowledge', 'sectors.view', 'categories.view',
]; // prettier-ignore

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let hash: string;
let setor: number;
const sessoes: Record<string, Sessao> = {};

async function pessoa(nome: string) {
  const db = amb.deps.banco.db;
  const login = `${P}${nome}`;
  const id = await criarUsuario(db, { username: login, hash, nome: `Pessoa ${nome}` });
  await conceder(db, 'user', id, 'documentos', TODAS);
  await vincular(db, id, setor);
  await limparTentativas(amb.deps);
  const { sessao } = await entrar(amb.app, login, SENHA);
  if (!sessao) throw new Error(`login falhou: ${login}`);
  sessoes[nome] = sessao;
}

function pedir(quem: string, url: string, headers: Record<string, string> = {}) {
  const s = comSessao(sessoes[quem]!);
  return amb.app.inject({ method: 'GET', url, cookies: s.cookies, headers: { ...s.headers, ...headers } });
}

/** O motor de PDF trocado por um que MONTA o papel (o callback da rota) e segura até `segurar`. */
function motorQueMonta(segurar?: Promise<void>) {
  const montados: { bytes: number; emUso: number }[] = [];
  const spy = vi.spyOn(amb.app.motorPdf, 'gerar').mockImplementation(async (p) => {
    const pedido: PedidoPdf = typeof p === 'function' ? await p() : p;
    montados.push({
      bytes: Buffer.byteLength(pedido.html, 'utf8'),
      emUso: amb.app.cargaDocumentos.pdfMontagem.estado().emUso,
    });
    if (segurar) await segurar;
    return { pdf: new Uint8Array(1000), paginas: 1, ms: 1, requisicoesBloqueadas: 0 };
  });
  return { spy, montados };
}

/** A resposta, ou 'pendente' se ela não chega em `ms`. */
async function emAte<T>(p: Promise<T>, ms: number): Promise<T | 'pendente'> {
  let timer: NodeJS.Timeout | undefined;
  const limite = new Promise<'pendente'>((ok) => (timer = setTimeout(() => ok('pendente'), ms)));
  try {
    return await Promise.race([p, limite]);
  } finally {
    clearTimeout(timer);
  }
}

/** Um PNG de `bytes` (cabeçalho válido + ruído) em uploads/layouts; devolve o caminho gravado. */
function imagemDoLayout(nome: string, bytes: number): string {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'latin1');
  ihdr.writeUInt32BE(100, 8);
  ihdr.writeUInt32BE(100, 12);
  ihdr[16] = 8;
  ihdr[17] = 2;
  const cabeca = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr]);
  mkdirSync(join(raiz.uploads, 'layouts'), { recursive: true });
  writeFileSync(
    join(raiz.uploads, 'layouts', nome),
    Buffer.concat([cabeca, randomBytes(bytes - cabeca.length)]),
  );
  return `uploads/layouts/${nome}`;
}

async function criarLayout(campos: Partial<typeof intraLayouts.$inferInsert>): Promise<number> {
  const [l] = await amb.deps.banco.db
    .insert(intraLayouts)
    .values({ name: `${P}layout`, kind: 'both', ...campos });
  return l.insertId;
}

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({
    extra: {
      UPLOADS_DIR: raiz.uploads,
      // tetos pequenos para o teste (os do VPS: 32/64 e 12/12 MB)
      PAPEL_MAX_MB: '2',
      PAPEL_MONTAGEM_MAX_MB: '4',
      PDF_PAPEL_MAX_MB: '3',
      PDF_MONTAGEM_MAX_MB: '4',
      PAPEL_PESADOS_SIMULTANEOS: '1',
      PAPEL_PESADOS_FILA: '2',
      PAPEL_PESADOS_ESPERA_MS: '1500',
    },
  });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentos(db, P);
  await limparDocumentosELayouts(db, P);
  hash = await gerarHashSenha(SENHA);
  setor = await criarSetor(db, `${P}Qualidade`, { codigo: 'QUB' });
  await pessoa('tudo');
  await pessoa('outra');
}, 60_000);

afterAll(async () => {
  vi.restoreAllMocks();
  const db = amb.deps.banco.db;
  await limparDocumentos(db, P);
  await limparDocumentosELayouts(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
  raiz.apagar();
}, 60_000);

describe('§21.6 item 1: a medida do papel da tela é em bytes UTF-8', () => {
  it("capa de 5 000 {{titulo}} com título de 240 '€' (~3,6 MB em UTF-8, ~1,3 M caracteres) → 422 papel_grande; o mesmo com 'a' (~1,3 MB) abre", async () => {
    const db = amb.deps.banco.db;
    const capa = `<p>${'{{titulo}}'.repeat(5000)}</p>`;
    const comEuro = await criarDocumento(db, {
      titulo: `${P}${'€'.repeat(240)}`,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa,
    });
    const r = await pedir('tudo', `${DOC}/documentos/${comEuro}/papel/pagina`, IFRAME);
    // antes: medido em caracteres (~1,3 M < 2 MB) e o papel saía com ~3,6 MB
    expect(r.statusCode, `${r.rawPayload.length} bytes`).toBe(422);
    expect(r.json()).toEqual({ erro: 'papel_grande', mensagem: MENSAGENS_INTRANET.papelGrandeDemais });
    // controle: a mesma capa com um título de 1 byte por caractere cabe
    const comA = await criarDocumento(db, {
      titulo: `${P}${'a'.repeat(240)}`,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa,
    });
    const ok = await pedir('tudo', `${DOC}/documentos/${comA}/papel/pagina`, IFRAME);
    expect(ok.statusCode).toBe(200);
    expect(ok.rawPayload.length).toBeGreaterThan(MB);
    expect(amb.app.cargaDocumentos.papelMontagem.estado().emUso).toBe(0);
  });

  it("cabeçalho de 400 mil '中' (1,2 MB em UTF-8, 0,4 M caracteres): é documento grande — disputa a vaga (ocupada → 503)", async () => {
    const db = amb.deps.banco.db;
    const carga = amb.app.cargaDocumentos;
    const layout = await criarLayout({ headerHtml: `<p>${'中'.repeat(400_000)}</p>`, headerHeight: 15 });
    const id = await criarDocumento(db, {
      titulo: `${P}cabeçalho de 中`,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      layoutId: layout,
    });
    const url = `${DOC}/documentos/${id}/papel/pagina`;
    const vaga = await carga.vagas.entrar();
    try {
      const r = await pedir('tudo', url, IFRAME);
      // antes: 0,4 M "bytes" (caracteres) abaixo de PAPEL_PESADO_KB → sem vaga, 200
      expect(r.statusCode).toBe(503);
      expect(r.json()).toEqual({ erro: 'ocupado', mensagem: MENSAGENS_INTRANET.documentoOcupado });
    } finally {
      vaga();
    }
    const ok = await pedir('tudo', url, IFRAME);
    expect(ok.statusCode).toBe(200);
    expect(ok.rawPayload.length).toBeGreaterThan(1.2 * 1000 * 1000);
    expect(carga.papelMontagem.estado().emUso).toBe(0);
    expect(carga.vagas.estado().ocupadas).toBe(0);
  });
});

describe('§21.6 item 1: a reserva e os tetos do PDF são em bytes UTF-8', () => {
  it("PDF: cabeçalho de 400 mil '中' + fundo de 0,3 MB (~2,5 MB em UTF-8 cada): a soma em montagem tem os bytes do papel; dois não cabem em 4 MB", async () => {
    const db = amb.deps.banco.db;
    const layout = await criarLayout({
      headerHtml: `<p>${'中'.repeat(400_000)}</p>`,
      headerHeight: 15,
      backgroundPath: imagemDoLayout(`${P}fundo03.png`, Math.round(0.3 * MB)),
    });
    const doc = () =>
      criarDocumento(db, {
        titulo: `${P}pdf 中`,
        setor,
        origem: 'editor',
        conteudo: '<p>x</p>',
        layoutId: layout,
      });
    const [a, b] = [await doc(), await doc()];
    let soltar!: () => void;
    const { spy, montados } = motorQueMonta(new Promise<void>((ok) => (soltar = ok)));
    try {
      const primeiro = pedir('tudo', `${DOC}/documentos/${a}/pdf`);
      await vi.waitFor(() => expect(montados).toHaveLength(1), { timeout: 10_000 });
      expect(montados[0]!.bytes).toBeGreaterThan(2 * MB);
      // antes: a soma reservava ~1,7 M (caracteres) para um papel de ~2,5 MB
      expect(montados[0]!.emUso).toBeGreaterThanOrEqual(montados[0]!.bytes);
      const segundo = await emAte(pedir('outra', `${DOC}/documentos/${b}/pdf`), 3_000);
      expect(segundo === 'pendente' ? 'pendente' : segundo.statusCode).toBe(503);
      if (segundo !== 'pendente') expect(segundo.json()).toMatchObject({ erro: 'pdf_ocupado' });
      expect(montados).toHaveLength(1);
      soltar();
      expect((await primeiro).statusCode).toBe(200);
    } finally {
      soltar();
      spy.mockRestore();
    }
    await vi.waitFor(() => expect(amb.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0));
  });

  it("PDF: conteúdo de 600 mil '中' (1,8 MB em UTF-8, 0,6 M caracteres) passa de PDF_HTML_MAX_MB (1,5) → 422 sem montar", async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento(db, {
      titulo: `${P}texto 中`,
      setor,
      origem: 'editor',
      conteudo: `<p>${'中'.repeat(600_000)}</p>`,
    });
    const { spy, montados } = motorQueMonta();
    try {
      const r = await pedir('tudo', `${DOC}/documentos/${id}/pdf`);
      // antes: 0,6 M "bytes" fora das imagens (caracteres) < 1,5 MB → montado e enviado ao Chromium
      expect(r.statusCode).toBe(422);
      expect(r.json()).toMatchObject({ erro: 'pdf_grande' });
      expect(montados).toEqual([]);
    } finally {
      spy.mockRestore();
    }
    expect(amb.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0);
  });
});
