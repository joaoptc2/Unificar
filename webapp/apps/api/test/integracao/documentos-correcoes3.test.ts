/**
 * Verificação independente das correções da rodada 2 dos Documentos —
 * docs/porte-documentos.md, §21:
 *  - v3-lgpd_logs-02: multipart malformado ou envio cortado pelo cliente não
 *    é "erro não tratado" (nível error, stack, 500);
 *  - v3-carga_pdf-01/02/03: o papel (da tela e do PDF) é medido com as
 *    variáveis do layout, as partes do layout e as imagens embutidas ANTES
 *    de montar — as vagas, os tetos e as somas olham essa medida;
 * A pasta de uploads é temporária (nunca <repositório>/uploads).
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { intraDocuments, intraLayouts } from '@unificar/db';
import { Documentos, MENSAGENS_INTRANET } from '@unificar/shared';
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
import { limparDocumentosELayouts, multipart } from '../apoio/intranet';

const P = 'tdocz_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const MB = 1024 * 1024;
const TODAS = [
  'documents.view', 'documents.create', 'documents.edit', 'documents.export', 'documents.approve',
  'documents.acknowledge', 'sectors.view', 'categories.view',
]; // prettier-ignore

const linhasDeLog: string[] = [];
const destino = new Writable({
  write(pedaco: Buffer, _enc, feito) {
    linhasDeLog.push(pedaco.toString());
    feito();
  },
});
const registros = () =>
  linhasDeLog.map((l) => JSON.parse(l) as { level: number; msg: string; err?: unknown });

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let hash: string;
let setor: number;
let porta = 0;
const ids: Record<string, number> = {};
const sessoes: Record<string, Sessao> = {};

async function pessoa(nome: string, chaves: string[]) {
  const db = amb.deps.banco.db;
  const login = `${P}${nome}`;
  const id = await criarUsuario(db, { username: login, hash, nome: `Pessoa ${nome}` });
  await conceder(db, 'user', id, 'documentos', chaves);
  await vincular(db, id, setor);
  await limparTentativas(amb.deps);
  const { sessao } = await entrar(amb.app, login, SENHA);
  if (!sessao) throw new Error(`login falhou: ${login}`);
  ids[nome] = id;
  sessoes[nome] = sessao;
}

function pedir(quem: string, url: string, headers: Record<string, string> = {}) {
  const s = comSessao(sessoes[quem]!);
  return amb.app.inject({ method: 'GET', url, cookies: s.cookies, headers: { ...s.headers, ...headers } });
}

/** O motor de PDF trocado por um que MONTA o papel (o callback da rota) e segura até `segurar`. */
function motorQueMonta(segurar?: Promise<void>) {
  const montados: number[] = [];
  const spy = vi.spyOn(amb.app.motorPdf, 'gerar').mockImplementation(async (p) => {
    const pedido: PedidoPdf = typeof p === 'function' ? await p() : p;
    montados.push(pedido.html.length);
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

/** Temporários de envio (".envio-*.part") que sobraram na pasta de uploads. */
function temporariosNaPasta(): string[] {
  const achados: string[] = [];
  const andar = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) andar(join(dir, e.name));
      else if (e.name.startsWith('.envio-')) achados.push(e.name);
    }
  };
  andar(raiz.uploads);
  return achados;
}

/**
 * Pedido HTTP cru (node:net): manda `cabecalho` + `corpo` e devolve a 1ª
 * linha da resposta; com `cortarDepoisDe`, manda só esse tanto do corpo e
 * destrói o socket depois de `esperaMs` (o cliente desistiu do envio).
 */
function pedidoCru(
  quem: string,
  contentType: string,
  corpo: Buffer,
  opcoes: { contentLength?: number; cortarDepoisDe?: number; esperaMs?: number } = {},
): Promise<string> {
  const s = sessoes[quem]!;
  const cabecalho =
    `POST ${DOC}/documentos HTTP/1.1\r\nHost: 127.0.0.1:${porta}\r\n` +
    `Cookie: unificar_sessao=${s.cookie}\r\nX-CSRF-Token: ${s.csrf}\r\n` +
    `Content-Type: ${contentType}\r\nContent-Length: ${opcoes.contentLength ?? corpo.length}\r\n` +
    'Connection: close\r\n\r\n';
  return new Promise((ok, falha) => {
    const sock = net.connect(porta, '127.0.0.1');
    let resposta = '';
    sock.on('data', (d) => (resposta += d.toString('latin1')));
    sock.on('error', falha);
    sock.on('close', () => ok(resposta.split('\r\n')[0] ?? ''));
    sock.write(cabecalho);
    if (opcoes.cortarDepoisDe === undefined) {
      // Sem end(): o meio-fechamento do cliente já conta como envio interrompido no Node.
      sock.write(corpo);
    } else {
      sock.write(corpo.subarray(0, opcoes.cortarDepoisDe));
      setTimeout(() => sock.destroy(), opcoes.esperaMs ?? 300);
    }
  });
}

function partes(limite: string, final = true): Buffer {
  return Buffer.concat([
    Buffer.from(
      `--${limite}\r\nContent-Disposition: form-data; name="titulo"\r\n\r\nTitulo MARCAMPV3 000.000.031-07\r\n` +
        `--${limite}\r\nContent-Disposition: form-data; name="arquivo"; filename="MARCAMPV3-000.000.032-80.pdf"\r\n` +
        'Content-Type: application/pdf\r\n\r\n%PDF-1.4 MARCAMPV3 conteudo\r\n',
    ),
    Buffer.from(final ? `--${limite}--\r\n` : ''),
  ]);
}

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({
    extra: {
      UPLOADS_DIR: raiz.uploads,
      // tetos pequenos para o teste (os do VPS: 32/64 e 12/16 MB)
      PAPEL_MAX_MB: '2',
      PAPEL_MONTAGEM_MAX_MB: '4',
      PDF_PAPEL_MAX_MB: '3',
      PDF_MONTAGEM_MAX_MB: '4',
      PAPEL_PESADOS_SIMULTANEOS: '1',
      PAPEL_PESADOS_FILA: '2',
      PAPEL_PESADOS_ESPERA_MS: '3000',
    },
    logger: { level: 'info', stream: destino },
  });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentos(db, P);
  await limparDocumentosELayouts(db, P);
  hash = await gerarHashSenha(SENHA);
  setor = await criarSetor(db, `${P}Qualidade`, { codigo: 'QUZ' });
  await pessoa('tudo', TODAS);
  await pessoa('outra', TODAS);
  await amb.app.listen({ port: 0, host: '127.0.0.1' });
  porta = (amb.app.server.address() as AddressInfo).port;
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

// ---------------------------------------------------------------------------
// v3-lgpd_logs-02
// ---------------------------------------------------------------------------

describe('v3-lgpd_logs-02: multipart malformado ou cortado pelo cliente não vira "erro não tratado"', () => {
  it('sem boundary, boundary de 360 caracteres e corpo sem o fim: 400, nada no nível error', async () => {
    linhasDeLog.length = 0;
    const limite = 'MARCAMPV3'.repeat(40);
    expect(await pedidoCru('tudo', 'multipart/form-data', partes('x'))).toMatch(/^HTTP\/1\.1 400/);
    expect(await pedidoCru('tudo', `multipart/form-data; boundary=${limite}`, partes(limite))).toMatch(
      /^HTTP\/1\.1 400/,
    );
    expect(await pedidoCru('tudo', 'multipart/form-data; boundary=abc', partes('abc', false))).toMatch(
      /^HTTP\/1\.1 400/,
    );
    const log = registros();
    expect(log.filter((l) => l.level >= 50).map((l) => l.msg)).toEqual([]);
    expect(linhasDeLog.join('')).not.toContain('MARCAMPV3');
    expect(temporariosNaPasta()).toEqual([]);
  });

  it('envio cortado pelo cliente (Content-Length maior, socket destruído): só um registro info, sem stack, e o temporário some', async () => {
    linhasDeLog.length = 0;
    const corpo = partes('abc');
    await pedidoCru('tudo', 'multipart/form-data; boundary=abc', corpo, {
      contentLength: corpo.length + 100_000,
      cortarDepoisDe: corpo.length - 20,
    });
    // O servidor vê o fechamento depois do cliente: espera o registro chegar.
    await expect
      .poll(() => registros().some((l) => l.msg === 'envio interrompido pelo cliente'), { timeout: 5_000 })
      .toBe(true);
    const log = registros();
    expect(log.filter((l) => l.level >= 40).map((l) => l.msg)).toEqual([]);
    expect(log.find((l) => l.msg === 'envio interrompido pelo cliente')).not.toHaveProperty('err');
    expect(temporariosNaPasta()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// v3-carga_pdf-01/02/03
// ---------------------------------------------------------------------------

/** 240 aspas: cada {{titulo}} vira 6 + 240 × 6 = 1 446 caracteres (&quot;). */
const TITULO_DE_ASPAS = `${P}${'"'.repeat(240)}`;

describe('v3-carga_pdf-01: as variáveis da capa contam antes de montar', () => {
  it('papel da tela: capa de 20 KB de {{titulo}} com título de aspas (~2,9 MB montado) → 422 papel_grande', async () => {
    const db = amb.deps.banco.db;
    const capa = `<p>${'{{titulo}}'.repeat(2000)}</p>`;
    const id = await criarDocumento(db, {
      titulo: TITULO_DE_ASPAS,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa,
    });
    const r = await pedir('tudo', `${DOC}/documentos/${id}/papel/pagina`, { 'sec-fetch-dest': 'iframe' });
    expect(r.statusCode, `${r.body.length} bytes`).toBe(422);
    expect(r.json()).toEqual({ erro: 'papel_grande', mensagem: MENSAGENS_INTRANET.papelGrandeDemais });
    // controle: a mesma capa com poucas variáveis abre
    const ok = await criarDocumento(db, {
      titulo: TITULO_DE_ASPAS,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa: '<p>{{titulo}}</p>',
    });
    expect(
      (await pedir('tudo', `${DOC}/documentos/${ok}/papel/pagina`, { 'sec-fetch-dest': 'iframe' }))
        .statusCode,
    ).toBe(200);
    expect(amb.app.cargaDocumentos.papelMontagem.estado().emUso).toBe(0);
  });

  it('cópia pública da Intranet (sem login): a mesma capa → 422 papel_grande', async () => {
    const db = amb.deps.banco.db;
    const layout = await criarLayout({ name: `${P}layout público` });
    const token = randomBytes(16).toString('hex');
    await db.insert(intraDocuments).values({
      title: `${P}${'"'.repeat(190)}`,
      contentHtml: '<p>x</p>',
      coverHtml: `<p>${'{{titulo}}'.repeat(2000)}</p>`,
      status: 'published',
      isPublic: true,
      publicToken: token,
      layoutId: layout,
    });
    const r = await amb.app.inject({
      method: 'GET',
      url: `${API}/publico/intranet/documento/pagina?token=${token}`,
    });
    expect(r.statusCode, `${r.body.length} bytes`).toBe(422);
    expect(r.json()).toMatchObject({ erro: 'papel_grande' });
  });

  it('PDF: {{logo}} repetido na capa (~2,4 MB de imagens cada) entra na soma em montagem — dois ao mesmo tempo não cabem em 4 MB', async () => {
    const db = amb.deps.banco.db;
    // o texto que cresce com as variáveis já tem o teto do PDF_HTML_MAX_MB; o
    // logo é imagem (data:) e não tem: seis {{logo}} de 0,3 MB = ~2,4 MB
    const layout = await criarLayout({ logoPath: imagemDoLayout(`${P}logo03.png`, Math.round(0.3 * MB)) });
    const capa = `<p>${'{{logo}}'.repeat(6)}</p>`;
    const doc = () =>
      criarDocumento(db, {
        titulo: `${P}logo`,
        setor,
        origem: 'editor',
        conteudo: '<p>x</p>',
        capa,
        layoutId: layout,
      });
    const [a, b] = [await doc(), await doc()];
    let soltar!: () => void;
    const { spy, montados } = motorQueMonta(new Promise<void>((ok) => (soltar = ok)));
    try {
      const primeiro = pedir('tudo', `${DOC}/documentos/${a}/pdf`);
      await vi.waitFor(() => expect(montados).toHaveLength(1), { timeout: 10_000 });
      expect(montados[0]).toBeGreaterThan(2 * MB);
      // antes: a soma via só os bytes gravados e o segundo também montava os seus 2,4 MB
      const segundo = await emAte(pedir('outra', `${DOC}/documentos/${b}/pdf`), 3_000);
      expect(segundo === 'pendente' ? 'pendente' : segundo.statusCode).toBe(503);
      if (segundo !== 'pendente') expect(segundo.json()).toMatchObject({ erro: 'pdf_ocupado' });
      soltar();
      expect((await primeiro).statusCode).toBe(200);
    } finally {
      soltar();
      spy.mockRestore();
    }
    await vi.waitFor(() => expect(amb.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0));
  });
});

describe('v3-carga_pdf-02: as imagens do layout contam antes de ler e montar', () => {
  it('fundo de 0,6 MB (três vezes no papel, ~2,4 MB em base64): dois PDFs ao mesmo tempo não cabem em 4 MB', async () => {
    const db = amb.deps.banco.db;
    const layout = await criarLayout({
      backgroundPath: imagemDoLayout(`${P}fundo06.png`, Math.round(0.6 * MB)),
    });
    const doc = () =>
      criarDocumento(db, {
        titulo: `${P}com fundo`,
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
      // o fundo embutido está no papel do primeiro: ~2,4 MB
      expect(montados[0]).toBeGreaterThan(2 * MB);
      const segundo = await emAte(pedir('outra', `${DOC}/documentos/${b}/pdf`), 3_000);
      expect(segundo === 'pendente' ? 'pendente' : segundo.statusCode).toBe(503);
      soltar();
      expect((await primeiro).statusCode).toBe(200);
    } finally {
      soltar();
      spy.mockRestore();
    }
    await vi.waitFor(() => expect(amb.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0));
  });

  it('fundo de 1,2 MB (~4,8 MB no papel, acima de 3 MB): 422 sem montar nada', async () => {
    const db = amb.deps.banco.db;
    const layout = await criarLayout({
      backgroundPath: imagemDoLayout(`${P}fundo12.png`, Math.round(1.2 * MB)),
    });
    const id = await criarDocumento(db, {
      titulo: `${P}fundo grande`,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      layoutId: layout,
    });
    const { spy, montados } = motorQueMonta();
    try {
      const r = await pedir('tudo', `${DOC}/documentos/${id}/pdf`);
      expect(r.statusCode).toBe(422);
      expect(r.json()).toMatchObject({ erro: 'pdf_grande' });
      expect(montados).toEqual([]);
    } finally {
      spy.mockRestore();
    }
    expect(amb.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0);
  });
});

describe('v3-carga_pdf-03: o cabeçalho do layout conta como documento grande no papel da tela', () => {
  it('documento de 8 bytes com cabeçalho de 1,2 MB: disputa a vaga (ocupada → 503) e entra na soma em montagem', async () => {
    const db = amb.deps.banco.db;
    const carga = amb.app.cargaDocumentos;
    const layout = await criarLayout({
      headerHtml: `<p>${'a'.repeat(Math.round(1.2 * MB))}</p>`,
      headerHeight: 15,
    });
    const id = await criarDocumento(db, {
      titulo: `${P}cabeçalho grande`,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      layoutId: layout,
    });
    const url = `${DOC}/documentos/${id}/papel/pagina`;
    const iframe = { 'sec-fetch-dest': 'iframe' };
    // a única vaga ocupada (um leitor lento de outro documento grande)
    const vaga = await carga.vagas.entrar();
    try {
      const r = await pedir('tudo', url, iframe);
      // antes: 8 bytes gravados não pediam vaga e o papel de 1,2 MB saía 200
      expect(r.statusCode).toBe(503);
      expect(r.json()).toEqual({ erro: 'ocupado', mensagem: MENSAGENS_INTRANET.documentoOcupado });
    } finally {
      vaga();
    }
    // a soma dos papéis grandes à espera de entrega no teto (4 MB): 503
    const ocupado = carga.papelMontagem.somar(carga.papelMontagem.max - MB);
    try {
      expect((await pedir('tudo', url, iframe)).statusCode).toBe(503);
    } finally {
      ocupado();
    }
    // livre: abre, e a soma volta a zero no fim da entrega
    const ok = await pedir('tudo', url, iframe);
    expect(ok.statusCode).toBe(200);
    expect(ok.body.length).toBeGreaterThan(MB);
    expect(carga.papelMontagem.estado().emUso).toBe(0);
    expect(carga.vagas.estado().ocupadas).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// v3-carga_pdf-04
// ---------------------------------------------------------------------------

describe('v3-carga_pdf-04: a visualização não traz todas as ciências de todos os ciclos', () => {
  it('1 500 confirmações em 500 ciclos anteriores: só as 1 000 mais recentes, com os totais; o ciclo corrente inteiro', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento(db, { titulo: `${P}Muitas ciências`, setor });
    await db.execute(sql`UPDATE doc_documents SET ack_cycle = 501 WHERE id = ${id}`);
    const eu = ids.tudo!;
    const outra = ids.outra!;
    const terceira = await criarUsuario(db, { username: `${P}terceira`, hash, nome: 'Pessoa terceira' });
    await db.execute(sql`
      INSERT INTO doc_document_acknowledgments (document_id, user_id, cycle, document_version, document_status, acknowledged_at)
      SELECT ${id}, u.id, s.seq, 1, 'approved', '2026-01-01 00:00:00' + INTERVAL s.seq MINUTE
      FROM seq_1_to_500 s JOIN users u ON u.id IN (${eu}, ${outra}, ${terceira})`);
    await db.execute(sql`
      INSERT INTO doc_document_acknowledgments (document_id, user_id, cycle, document_version, document_status)
      VALUES (${id}, ${eu}, 501, 1, 'approved'), (${id}, ${outra}, 501, 1, 'approved')`);
    const r = await pedir('tudo', `${DOC}/documentos/${id}`);
    expect(r.statusCode, r.body.slice(0, 200)).toBe(200);
    const c = r.json<{ ciencia: Documentos.CienciaDocumento }>().ciencia;
    const vieram = c.ciclosAnteriores.reduce((n, g) => n + g.confirmacoes.length, 0);
    // antes: as 1 500, em 500 grupos
    expect(vieram).toBe(Documentos.LIMITE_CIENCIAS_ANTERIORES_NA_TELA);
    expect(c.confirmacoesAnterioresTotal).toBe(1500);
    expect(c.ciclosAnterioresTotal).toBe(500);
    // as mais recentes: do ciclo 500 para baixo, sem ciclo repetido
    expect(c.ciclosAnteriores[0]!.ciclo).toBe(500);
    expect(new Set(c.ciclosAnteriores.map((g) => g.ciclo)).size).toBe(c.ciclosAnteriores.length);
    // o ciclo corrente vem inteiro, e "eu confirmei" continua certo
    expect(c.confirmacoes).toHaveLength(2);
    expect(c.euConfirmei).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// v3-telas_fidelidade-01
// ---------------------------------------------------------------------------

describe('v3-telas_fidelidade-01: quem cancela a edição enquanto espera a vaga de documento grande não grava', () => {
  it('PUT de 1,1 MB na fila da vaga, socket fechado: nada gravado (nem versão, nem ack_reset, nem auditoria); o mesmo PUT sem cancelar grava', async () => {
    const db = amb.deps.banco.db;
    const carga = amb.app.cargaDocumentos;
    const titulo = `${P}Edição cancelada`;
    const id = await criarDocumento(db, { titulo, setor, origem: 'editor', conteudo: '<p>v1</p>' });
    const [{ marco }] = (
      await db.execute(sql`SELECT COALESCE(MAX(id), 0) AS marco FROM audit_log`)
    )[0] as unknown as [{ marco: number }];
    const campos = {
      controlado: '1',
      titulo: `${titulo} (editado e cancelado)`,
      categoria: 'POPs',
      validade: '2030-01-31',
      setorId: String(setor),
      origem: 'editor',
      conteudoHtml: `<p>${'a'.repeat(Math.round(1.1 * MB))}</p>`,
    };
    const m = multipart(campos);
    const s = sessoes.tudo!;
    const vaga = await carga.vagas.entrar();
    linhasDeLog.length = 0;
    const sock = net.connect(porta, '127.0.0.1');
    try {
      sock.on('error', () => undefined);
      sock.write(
        `PUT ${DOC}/documentos/${id} HTTP/1.1\r\nHost: 127.0.0.1:${porta}\r\n` +
          `Cookie: unificar_sessao=${s.cookie}\r\nX-CSRF-Token: ${s.csrf}\r\n` +
          `Content-Type: ${m.headers['content-type']}\r\nContent-Length: ${m.payload.length}\r\n\r\n`,
      );
      sock.write(m.payload);
      // o corpo inteiro chegou e o pedido espera a vaga na fila
      await vi.waitFor(() => expect(carga.vagas.estado().naFila).toBe(1), { timeout: 5_000 });
      sock.destroy();
      await new Promise((r) => setTimeout(r, 200));
    } finally {
      vaga();
    }
    // a vaga passou ao pedido cancelado; ele termina sem gravar
    await vi.waitFor(() => expect(carga.vagas.estado()).toEqual({ ocupadas: 0, naFila: 0 }), {
      timeout: 5_000,
    });
    await new Promise((r) => setTimeout(r, 200));
    const [doc] = (
      await db.execute(sql`SELECT title, current_version AS versao FROM doc_documents WHERE id = ${id}`)
    )[0] as unknown as { title: string; versao: number }[];
    // antes: '… (editado e cancelado)' na versão 2, com 'version', 'ack_reset' e 'document_updated'
    expect(doc).toEqual({ title: titulo, versao: 1 });
    const [versoes] = (
      await db.execute(sql`SELECT COUNT(*) AS n FROM doc_document_versions WHERE document_id = ${id}`)
    )[0] as unknown as [{ n: number }];
    expect(Number(versoes.n)).toBe(0);
    const eventos = (
      (
        await db.execute(sql`SELECT event FROM doc_document_history WHERE document_id = ${id}`)
      )[0] as unknown as { event: string }[]
    ).map((e) => e.event);
    expect(eventos).not.toContain('version');
    expect(eventos).not.toContain('ack_reset');
    const auditoria = (
      await db.execute(sql`SELECT action FROM audit_log WHERE id > ${marco}`)
    )[0] as unknown as { action: string }[];
    expect(auditoria.map((a) => a.action)).not.toContain('document_updated');
    expect(registros().some((l) => l.msg === 'envio interrompido pelo cliente')).toBe(true);
    // controle: o mesmo pedido, sem cancelar, grava a versão 2
    const ok = await amb.app.inject({
      method: 'PUT',
      url: `${DOC}/documentos/${id}`,
      cookies: comSessao(s).cookies,
      headers: { ...comSessao(s).headers, ...m.headers },
      payload: m.payload,
    });
    expect(ok.statusCode, ok.body.slice(0, 300)).toBe(200);
    expect(ok.json()).toMatchObject({ versaoAtual: 2, novaVersao: true });
  });

  it('a auditoria não depende do socket: ipDoCliente sem endereço (socket fechado) não lança', async () => {
    const { ipDoCliente } = await import('../../src/nucleo/auditoria');
    expect(ipDoCliente(undefined)).toBe('');
    expect(ipDoCliente('::ffff:10.0.0.5')).toBe('10.0.0.5');
  });
});

// ---------------------------------------------------------------------------
// v3-telas_fidelidade-04
// ---------------------------------------------------------------------------

describe('v3-telas_fidelidade-04: o {{data}} do papel normaliza dia e mês zero como o PHP', () => {
  it.each([
    ['2027-08-15 10:00:00', '15/08/2027'],
    ['2027-08-00 10:00:00', '31/07/2027'],
    ['2027-00-10 10:00:00', '10/12/2026'],
    ['0000-00-00 00:00:00', '30/11/-0001'],
  ])(
    'updated_at %s → "CAB-DATA %s FIM" (o date("d/m/Y", strtotime()) do PHP)',
    async (atualizado, esperado) => {
      const db = amb.deps.banco.db;
      const layout = await criarLayout({
        name: `${P}layout data`,
        headerHtml: '<p>CAB-DATA {{data}} FIM</p>',
      });
      const id = await criarDocumento(db, {
        titulo: `${P}data ${esperado}`,
        setor,
        origem: 'editor',
        conteudo: '<p>x</p>',
        layoutId: layout,
      });
      await db.execute(sql`UPDATE doc_documents SET updated_at = ${atualizado} WHERE id = ${id}`);
      const r = await pedir('tudo', `${DOC}/documentos/${id}/papel/pagina`, { 'sec-fetch-dest': 'iframe' });
      expect(r.statusCode).toBe(200);
      // antes: o texto recortado (00/08/2027, 10/00/2027, 00/00/0000)
      expect(r.body).toContain(`CAB-DATA ${esperado} FIM`);
    },
  );
});
