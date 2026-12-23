/**
 * PDF gerado no servidor (docs/piloto-intranet.md, §5): rota
 * GET /intranet/documentos/:id/pdf e o motor (Chromium headless do
 * playwright-core, o mesmo de /opt/pw-browsers do e2e).
 *
 * O que se confere:
 *  - é um PDF válido, com o tamanho de página do layout (todos os tamanhos ×
 *    orientações), os metadados mínimos e os cabeçalhos da resposta;
 *  - o número de páginas é o mesmo da impressão do navegador (o mesmo papel
 *    com o JavaScript da página ligado), o cabeçalho e o rodapé aparecem em
 *    toda página e a capa é a primeira folha;
 *  - rede: um documento com <img src="http://127.0.0.1:<porta>/isca"> (no
 *    conteúdo, no cabeçalho do layout, no CSS adicional) NÃO acerta a isca;
 *    no motor, nem HTML cru sem sanitizar (link, script, iframe, @import,
 *    @font-face, meta refresh) chega à rede, e file:// não é lido;
 *  - limites: imagem de 20 000 × 20 000 → 422; tempo máximo → 503 no prazo
 *    (e o motor se recupera); fila cheia → 503 com Retry-After; 2 gerando + 8
 *    na fila, o 11º recusado.
 *
 * Texto por página: pdftotext (poppler-utils), requisito dos testes como o
 * php (README).
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { eq, like, sql } from 'drizzle-orm';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { intraDocuments, intraLayouts } from '@unificar/db';
import { MENSAGENS_INTRANET, TAMANHOS_PAGINA } from '@unificar/shared';
import { ErroPdf } from '../../src/nucleo/documentos/pdf/erros';
import { MotorPdf, type OpcoesMotorPdf } from '../../src/nucleo/documentos/pdf/motor';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { PNG_1PX, limparDocumentosELayouts } from '../apoio/intranet';

const P = 'tpdf_';
const SENHA = 'Senha@Forte1';
let amb: AmbienteTeste;
let admin: Sessao;
let uploads: string;
let isca: Server;
let portaIsca: number;
const acertosIsca: string[] = [];
let conexoesIsca = 0;
/** As conexões ainda abertas com a isca (o navegador de controle fecha as dele ao fechar o contexto). */
const abertasIsca = new Set<Socket>();
let seq = 0;

const json = { 'content-type': 'application/json' };
const MM_PT = 72 / 25.4;

/** Texto de cada página (pdftotext; as páginas vêm separadas por \f). */
async function textoPorPagina(pdf: Buffer): Promise<string[]> {
  const arq = join(uploads, `t${++seq}.pdf`);
  await writeFile(arq, pdf);
  const texto = execFileSync('pdftotext', ['-layout', arq, '-'], { encoding: 'utf8' });
  return texto.split('\f').slice(0, -1);
}

/**
 * As imagens (XObject /Image) que o PDF embute, como "LxA". Uma imagem
 * bloqueada vira o ícone de imagem quebrada do Chromium; por isso as imagens
 * de controle têm dimensões próprias, que o ícone não tem.
 */
function imagensNoPdf(doc: PDFDocument): string[] {
  const r: string[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) {
      r.push(`${String(obj.dict.get(PDFName.of('Width')))}x${String(obj.dict.get(PDFName.of('Height')))}`);
    }
  }
  return r;
}

/** PNG válido de largura × altura (RGB, cinza), para reconhecer a imagem no PDF. */
function pngDe(largura: number, altura: number): Buffer {
  const bloco = (tipo: string, dados: Buffer) => {
    const t = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
    const tam = Buffer.alloc(4);
    tam.writeUInt32BE(dados.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(t));
    return Buffer.concat([tam, t, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const linha = Buffer.concat([Buffer.from([0]), Buffer.alloc(largura * 3, 0x80)]);
  const dados = deflateSync(Buffer.concat(Array.from({ length: altura }, () => linha)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', ihdr),
    bloco('IDAT', dados),
    bloco('IEND', Buffer.alloc(0)),
  ]);
}

/** Imagem de controle (data:) que DEVE entrar no PDF. */
const CONTROLE = `data:image/png;base64,${pngDe(3, 2).toString('base64')}`;

async function criarLayout(campos: Partial<typeof intraLayouts.$inferInsert> = {}): Promise<number> {
  const [r] = await amb.deps.banco.db
    .insert(intraLayouts)
    .values({ name: `${P}layout ${++seq}`, isDefault: false, ...campos });
  return r.insertId;
}

async function criarDocumento(corpo: Record<string, unknown>, s: Sessao = admin): Promise<number> {
  const r = await amb.app.inject({
    method: 'POST',
    url: `${API}/intranet/documentos`,
    ...comSessao(s, json),
    payload: JSON.stringify({ titulo: `${P}doc ${++seq}`, ...corpo }),
  });
  expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
  return r.json<{ id: number }>().id;
}

function pedirPdf(a: AmbienteTeste, s: Sessao, id: number, v?: number) {
  return a.app.inject({
    method: 'GET',
    url: `${API}/intranet/documentos/${id}/pdf${v ? `?v=${v}` : ''}`,
    ...comSessao(s),
  });
}

const paragrafos = (n: number, marca = 'Parágrafo') =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>${marca} ${i + 1}. Texto corrido para encher a página com linhas de tamanho conhecido, ` +
      'sem fontes de terceiros, para a contagem de páginas ser a mesma nos dois caminhos.</p>',
  ).join('');

let navegador: Browser;

/** PDF da impressão do navegador: o mesmo papel, com o JavaScript da página ligado (R65). */
async function pdfDaImpressao(html: string): Promise<PDFDocument> {
  const ctx = await navegador.newContext({ offline: true });
  try {
    const pagina = await ctx.newPage();
    await pagina.setContent(html, { waitUntil: 'load' });
    return await PDFDocument.load(await pagina.pdf({ preferCSSPageSize: true, printBackground: true }));
  } finally {
    await ctx.close();
  }
}

async function paginaDoPapel(id: number): Promise<string> {
  const r = await amb.app.inject({
    method: 'GET',
    url: `${API}/intranet/documentos/${id}/pagina`,
    ...comSessao(admin),
  });
  expect(r.statusCode).toBe(200);
  return r.body;
}

beforeAll(async () => {
  uploads = await mkdtemp(join(tmpdir(), 'unificar-pdf-'));
  isca = createServer((req, res) => {
    acertosIsca.push(req.url ?? '');
    res.end('isca');
  });
  isca.on('connection', (s: Socket) => {
    conexoesIsca++;
    abertasIsca.add(s);
    s.on('close', () => abertasIsca.delete(s));
  });
  await new Promise<void>((r) => isca.listen(0, '127.0.0.1', r));
  portaIsca = (isca.address() as AddressInfo).port;

  // Como root, num contêiner sem namespaces de usuário, o sandbox do
  // Chromium não sobe; em produção o config recusa PDF_SEM_SANDBOX.
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: uploads, PDF_SEM_SANDBOX: '1' } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentosELayouts(db, P);
  const hash = await gerarHashSenha(SENHA);
  await criarUsuario(db, { username: `${P}admin`, hash, admin: true, nome: 'Admin PDF' });
  await limparTentativas(amb.deps);
  admin = (await entrar(amb.app, `${P}admin`, SENHA)).sessao!;
  navegador = await chromium.launch({ chromiumSandbox: false });
}, 60_000);

afterAll(async () => {
  await navegador?.close();
  const db = amb.deps.banco.db;
  await limparDocumentosELayouts(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
  await new Promise((r) => isca.close(r));
  await rm(uploads, { recursive: true, force: true });
});

describe('PDF válido: tamanho de página, metadados e cabeçalhos', () => {
  it('todos os tamanhos × orientações do catálogo', async () => {
    for (const tamanho of Object.keys(TAMANHOS_PAGINA) as (keyof typeof TAMANHOS_PAGINA)[]) {
      for (const orientacao of ['portrait', 'landscape'] as const) {
        const layoutId = await criarLayout({ pageSize: tamanho, orientation: orientacao });
        const id = await criarDocumento({ layoutId, conteudoHtml: '<p>Uma página só.</p>' });
        const r = await pedirPdf(amb, admin, id);
        expect(r.statusCode, `${tamanho} ${orientacao}: ${r.body.slice(0, 200)}`).toBe(200);
        expect(r.headers['content-type']).toBe('application/pdf');
        expect(r.headers['cache-control']).toBe('no-store');
        expect(r.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
        const doc = await PDFDocument.load(r.rawPayload, { updateMetadata: false });
        expect(doc.getPageCount()).toBe(1);
        const { largura, altura } = TAMANHOS_PAGINA[tamanho];
        const [w, h] = orientacao === 'landscape' ? [altura, largura] : [largura, altura];
        const { width, height } = doc.getPage(0).getSize();
        expect(Math.abs(width - w * MM_PT), `${tamanho} ${orientacao} largura`).toBeLessThan(1.5);
        expect(Math.abs(height - h * MM_PT), `${tamanho} ${orientacao} altura`).toBeLessThan(1.5);
      }
    }
  }, 120_000);

  it('metadados mínimos, nome do arquivo e versão antiga', async () => {
    const id = await criarDocumento({ titulo: `${P}Relatório "anual" / 2026`, conteudoHtml: '<p>v1</p>' });
    await amb.app.inject({
      method: 'PUT',
      url: `${API}/intranet/documentos/${id}`,
      ...comSessao(admin, json),
      payload: JSON.stringify({ titulo: `${P}Relatório v2`, conteudoHtml: '<p>v2</p>' }),
    });
    const r = await pedirPdf(amb, admin, id);
    expect(r.headers['content-disposition']).toBe(
      `attachment; filename="${P}Relatorio v2-v2.pdf"; filename*=UTF-8''${encodeURIComponent(`${P}Relatório v2-v2`)}.pdf`,
    );
    const doc = await PDFDocument.load(r.rawPayload, { updateMetadata: false });
    expect(doc.getTitle()).toBe(`${P}Relatório v2`);
    expect(doc.getProducer()).toBe('Unificar');
    expect(doc.getCreator()).toBeTruthy(); // nome da organização
    expect(doc.getAuthor()).toBeUndefined(); // minimização: sem autor

    // versão antiga: o título e o nome do arquivo são os da versão
    const v1 = await pedirPdf(amb, admin, id, 1);
    expect(v1.headers['content-disposition']).toContain(`filename="${P}Relatorio _anual_ _ 2026-v1.pdf"`);
    expect((await PDFDocument.load(v1.rawPayload, { updateMetadata: false })).getTitle()).toBe(
      `${P}Relatório "anual" / 2026`,
    );

    // versão antiga exige history.view; documents.view sozinho não exporta
    const db = amb.deps.banco.db;
    const hash = await gerarHashSenha(SENHA);
    const leitor = await criarUsuario(db, { username: `${P}leitor`, hash });
    await conceder(db, 'user', leitor, 'intranet', ['documents.export']);
    const so = await criarUsuario(db, { username: `${P}so_view`, hash });
    await conceder(db, 'user', so, 'intranet', ['documents.view']);
    await limparTentativas(amb.deps);
    const sLeitor = (await entrar(amb.app, `${P}leitor`, SENHA)).sessao!;
    const sSo = (await entrar(amb.app, `${P}so_view`, SENHA)).sessao!;
    expect((await pedirPdf(amb, sLeitor, id)).statusCode).toBe(200);
    expect((await pedirPdf(amb, sLeitor, id, 1)).statusCode).toBe(403);
    expect((await pedirPdf(amb, sSo, id)).statusCode).toBe(403);
    expect((await pedirPdf(amb, admin, 999999)).json()).toEqual({
      erro: 'nao_encontrado',
      mensagem: MENSAGENS_INTRANET.documentoNaoEncontrado,
    });
  }, 60_000);
});

describe('paginação igual à da impressão do navegador', () => {
  it('cabeçalho e rodapé fixos: mesmas páginas, cabeçalho e rodapé em toda página', async () => {
    const layoutId = await criarLayout({
      headerHtml: '<p>CABECALHO-FIXO {{titulo}}</p>',
      headerHeight: 15,
      footerHtml: '<p>RODAPE-FIXO v{{versao}}</p>',
      footerHeight: 10,
    });
    const id = await criarDocumento({ layoutId, conteudoHtml: paragrafos(70) });
    const r = await pedirPdf(amb, admin, id);
    const servidor = await PDFDocument.load(r.rawPayload);
    const navegadorPdf = await pdfDaImpressao(await paginaDoPapel(id));
    expect(servidor.getPageCount()).toBeGreaterThan(2);
    expect(servidor.getPageCount()).toBe(navegadorPdf.getPageCount());
    const textos = await textoPorPagina(r.rawPayload);
    expect(textos).toHaveLength(servidor.getPageCount());
    for (const [i, t] of textos.entries()) {
      expect(t, `página ${i + 1}`).toContain('CABECALHO-FIXO');
      expect(t, `página ${i + 1}`).toContain('RODAPE-FIXO v1');
    }
    expect(textos[0]).toContain('Parágrafo 1.');
    expect(textos.at(-1)).toContain('Parágrafo 70.');
  }, 60_000);

  it('cabeçalho e rodapé em fluxo (altura 0): promovidos pelo servidor, como o script da página faz (R65)', async () => {
    const layoutId = await criarLayout({
      headerHtml: '<p>CABECALHO-FLUXO</p>',
      headerHeight: 0,
      footerHtml: '<p>RODAPE-FLUXO</p>',
      footerHeight: 0,
    });
    const id = await criarDocumento({ layoutId, conteudoHtml: paragrafos(70) });
    const r = await pedirPdf(amb, admin, id);
    const servidor = await PDFDocument.load(r.rawPayload);
    const navegadorPdf = await pdfDaImpressao(await paginaDoPapel(id));
    expect(servidor.getPageCount()).toBe(navegadorPdf.getPageCount());
    const textos = await textoPorPagina(r.rawPayload);
    for (const [i, t] of textos.entries()) {
      expect(t, `página ${i + 1}`).toContain('CABECALHO-FLUXO');
      expect(t, `página ${i + 1}`).toContain('RODAPE-FLUXO');
    }
  }, 60_000);

  it('capa: a primeira folha, com o modelo do layout de capa', async () => {
    const layoutId = await criarLayout({ kind: 'page' });
    const capaLayoutId = await criarLayout({
      kind: 'cover',
      coverHtml: '<h1>{{titulo}}</h1><p>CAPA-MODELO {{subtitulo}}</p>',
    });
    const conteudoHtml = paragrafos(40);
    const semCapa = await criarDocumento({ layoutId, conteudoHtml });
    const comCapa = await criarDocumento({ titulo: `${P}Com capa`, layoutId, capaLayoutId, conteudoHtml });
    const a = await PDFDocument.load((await pedirPdf(amb, admin, semCapa)).rawPayload);
    const rb = await pedirPdf(amb, admin, comCapa);
    const b = await PDFDocument.load(rb.rawPayload);
    expect(b.getPageCount()).toBe(a.getPageCount() + 1);
    const textos = await textoPorPagina(rb.rawPayload);
    expect(textos[0]).toContain('CAPA-MODELO');
    expect(textos[0]).toContain(`${P}Com capa`);
    expect(textos[0]).not.toContain('Parágrafo 1.');
    expect(textos[1]).toContain('Parágrafo 1.');
    // a capa tem o mesmo tamanho de página
    expect(b.getPage(0).getSize()).toEqual(b.getPage(1).getSize());
  }, 60_000);
});

describe('rede bloqueada', () => {
  it('a isca local não é acertada: conteúdo, cabeçalho do layout, CSS adicional e capa', async () => {
    const u = (n: string) => `http://127.0.0.1:${portaIsca}/${n}`;
    const layoutId = await criarLayout({
      headerHtml: `<p>cab <img src="${u('isca-cabecalho')}"></p>`,
      headerHeight: 15,
      customCss: `body { background: url(${u('isca-css')}); } @import url("${u('isca-import')}");`,
      kind: 'both',
      coverHtml: `<p>capa <img src="${u('isca-capa')}"></p>`,
    });
    const id = await criarDocumento({
      layoutId,
      capaLayoutId: layoutId,
      conteudoHtml:
        `<p>texto <img src="${u('isca')}"> <img src="https://127.0.0.1:${portaIsca}/isca-https">` +
        `<a href="${u('isca-link')}">link</a></p>` +
        `<p style="color:red"><img src="${CONTROLE}"></p>`,
    });
    const antes = conexoesIsca;
    const r = await pedirPdf(amb, admin, id);
    expect(r.statusCode, r.body.slice(0, 200)).toBe(200);
    await new Promise((x) => setTimeout(x, 300));
    expect(acertosIsca).toEqual([]);
    expect(conexoesIsca).toBe(antes);
    // a imagem embutida (data:) entra uma vez; as externas não (no lugar delas, só o ícone de imagem quebrada)
    expect(imagensNoPdf(await PDFDocument.load(r.rawPayload)).filter((d) => d === '3x2')).toHaveLength(1);

    // controle: o mesmo papel num navegador comum, com rede, acerta a isca — o teste não é vazio
    const ctx = await navegador.newContext();
    try {
      const pg = await ctx.newPage();
      await pg.setContent(await paginaDoPapel(id), { waitUntil: 'load' });
    } finally {
      await ctx.close();
    }
    // O script da página ainda pede imagens depois do "load" (cabeçalho e
    // capa promovidos); com a máquina carregada, esses pedidos chegavam à isca
    // depois da limpeza e apareciam no teste seguinte como se o motor tivesse
    // ido à rede. Só se limpa depois que as conexões do controle fecharam.
    for (let i = 0; i < 250 && abertasIsca.size > 0; i++) await new Promise((x) => setTimeout(x, 20));
    expect(abertasIsca.size).toBe(0);
    expect(acertosIsca).toContain('/isca');
    acertosIsca.length = 0;
  }, 60_000);

  it('no motor, nem HTML cru sem sanitizar sai para a rede, com ou sem a CSP do <meta>; file:// não é lido', async () => {
    // PNG de verdade no disco, com dimensões próprias: se o file:// fosse lido, ele estaria no PDF
    const pngLocal = join(uploads, 'local.png');
    await writeFile(pngLocal, pngDe(7, 5));
    const u = (n: string) => `http://127.0.0.1:${portaIsca}/${n}`;
    const corpo = `
      <link rel="stylesheet" href="${u('link-css')}">
      <link rel="prefetch" href="${u('prefetch')}">
      <style>@import url("${u('import')}"); @font-face { font-family: X; src: url(${u('fonte')}); }
        p { font-family: X; background: url(${u('fundo')}); }</style>
      <script src="${u('script')}"></script>
      <script>fetch('${u('fetch')}'); new WebSocket('ws://127.0.0.1:${portaIsca}/ws');</script>
      <iframe src="${u('iframe')}"></iframe>
      <object data="${u('object')}"></object>
      <video poster="${u('poster')}"><source src="${u('video')}"></video>
      <img src="${u('img')}"> <img srcset="${u('srcset')} 2x">
      <img src="file://${pngLocal}"> <img src="file:///etc/passwd">
      <iframe src="file:///etc/passwd"></iframe>
      <p>texto</p>
      <img src="${CONTROLE}">`;
    const motor = new MotorPdf(opcoesDeTeste());
    try {
      for (const csp of [true, false]) {
        const html =
          '<!DOCTYPE html><html><head><meta charset="UTF-8">' +
          (csp
            ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">`
            : '') +
          `</head><body>${corpo}</body></html>`;
        const antes = conexoesIsca;
        const r = await motor.gerar({ html, promover: '', titulo: 't', criador: 'c' });
        await new Promise((x) => setTimeout(x, 300));
        expect(acertosIsca, `csp=${csp}`).toEqual([]);
        expect(conexoesIsca, `csp=${csp}`).toBe(antes);
        // só a imagem data: entra; a do file:// (um PNG de verdade, 7×5) não
        const imagens = imagensNoPdf(await PDFDocument.load(r.pdf));
        expect(
          imagens.filter((d) => d === '3x2'),
          `csp=${csp}`,
        ).toHaveLength(1);
        expect(imagens, `csp=${csp}`).not.toContain('7x5');
        // sem a CSP, quem segura os pedidos é a rota do contexto (a primeira camada)
        if (!csp) expect(r.requisicoesBloqueadas).toBeGreaterThan(0);
      }

      // <meta http-equiv="refresh"> (o sanitizador o remove; aqui vai cru): a
      // navegação é abortada pela rota e a geração falha FECHADA — 503, sem rede
      const antes = conexoesIsca;
      const refresh = `<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0;url=${u('refresh')}"></head><body><p>x</p></body></html>`;
      await expect(
        motor.gerar({ html: refresh, promover: '', titulo: 't', criador: 'c' }),
      ).rejects.toMatchObject({
        motivo: 'indisponivel',
      });
      await new Promise((x) => setTimeout(x, 300));
      expect(acertosIsca).toEqual([]);
      expect(conexoesIsca).toBe(antes);
    } finally {
      await motor.encerrar();
    }
  }, 60_000);
});

/** Opções do motor como as do config, com um navegador de teste (sem sandbox, como root). */
function opcoesDeTeste(extra: Partial<OpcoesMotorPdf> = {}): OpcoesMotorPdf {
  return {
    executavel: '',
    concorrencia: 2,
    gerandoPorPessoa: 1,
    filaMax: 8,
    esperaMaxMs: 10_000,
    tempoMaxMs: 20_000,
    tamanhoMaxBytes: 40 * 1024 * 1024,
    paginasMax: 500,
    renderizacoesPorNavegador: 100,
    ociosoMs: 60_000,
    semSandbox: true,
    ...extra,
  };
}

describe('imagens do layout no PDF', () => {
  it('logo e fundo de uploads/layouts entram embutidos; link simbólico para fora não', async () => {
    await mkdir(join(uploads, 'layouts'), { recursive: true });
    await writeFile(join(uploads, 'layouts', 'logo_pdfteste.png'), pngDe(5, 4));
    await writeFile(join(uploads, 'layouts', 'background_pdfteste.png'), pngDe(9, 8));
    const fora = join(uploads, 'fora.png');
    await writeFile(fora, pngDe(6, 6));
    await symlink(fora, join(uploads, 'layouts', 'logo_link.png'));
    const comLogo = await criarLayout({
      headerHtml: '<p>{{logo}} cabeçalho</p>',
      headerHeight: 18,
      logoPath: 'uploads/layouts/logo_pdfteste.png',
      backgroundPath: 'uploads/layouts/background_pdfteste.png',
    });
    const r = await pedirPdf(
      amb,
      admin,
      await criarDocumento({ layoutId: comLogo, conteudoHtml: '<p>x</p>' }),
    );
    const imagens = imagensNoPdf(await PDFDocument.load(r.rawPayload));
    expect(imagens).toContain('5x4');
    expect(imagens).toContain('9x8');

    const comLink = await criarLayout({
      headerHtml: '<p>{{logo}} cabeçalho</p>',
      headerHeight: 18,
      logoPath: 'uploads/layouts/logo_link.png',
    });
    const r2 = await pedirPdf(
      amb,
      admin,
      await criarDocumento({ layoutId: comLink, conteudoHtml: '<p>x</p>' }),
    );
    expect(r2.statusCode).toBe(200);
    expect(imagensNoPdf(await PDFDocument.load(r2.rawPayload))).not.toContain('6x6');
  }, 60_000);
});

describe('token longo sem ponto de quebra (pdf-04)', () => {
  it('não alarga a moldura nem corta as linhas à direita no PDF do servidor', async () => {
    const comum = (marca: string) =>
      `<p>Texto corrido de um parágrafo comum, com palavras de tamanho normal, conforme o protocolo ` +
      `institucional vigente e as orientações da comissão ${marca}</p>`;
    const token = 'Q'.repeat(200);
    const id = await criarDocumento({
      conteudoHtml: `${comum('ALFAFIM')}<p>Protocolo: https://sei.exemplo.gov.br/sei/controlador.php?id=${token}</p>${comum('BETAFIM')}`,
    });
    const r = await pedirPdf(amb, admin, id);
    expect(r.statusCode).toBe(200);
    const texto = (await textoPorPagina(r.rawPayload)).join('\n');
    // com o defeito, o fim dos dois parágrafos comuns e o fim do token ficavam fora da folha
    expect(texto).toContain('ALFAFIM');
    expect(texto).toContain('BETAFIM');
    expect(texto.replace(/[^Q]/g, '').length).toBe(200);
  }, 60_000);
});

describe('limites', () => {
  it('imagem de 20 000 × 20 000 → 422 antes de abrir o navegador', async () => {
    // PNG com o cabeçalho IHDR declarando 20000×20000 (o image-size lê só o cabeçalho)
    const ihdr = Buffer.alloc(25);
    ihdr.writeUInt32BE(13, 0);
    ihdr.write('IHDR', 4);
    ihdr.writeUInt32BE(20000, 8);
    ihdr.writeUInt32BE(20000, 12);
    ihdr.writeUInt8(8, 16);
    ihdr.writeUInt8(6, 17);
    const png = Buffer.concat([PNG_1PX.subarray(0, 8), ihdr, PNG_1PX.subarray(33)]);
    const id = await criarDocumento({
      conteudoHtml: `<p><img src="data:image/png;base64,${png.toString('base64')}"></p>`,
    });
    const r = await pedirPdf(amb, admin, id);
    expect(r.statusCode).toBe(422);
    expect(r.json()).toEqual({ erro: 'pdf_imagens', mensagem: MENSAGENS_INTRANET.pdfImagensGrandes });

    // seg-02: a mesma imagem por outros caminhos — style com image-set (sai no sanitizador) e o
    // CSS adicional do layout com %XX no base64 (contado pela conferência) — também não chega ao Chromium
    const b64 = png.toString('base64');
    const viaStyle = await criarDocumento({
      conteudoHtml: `<p style="background-image:image-set('data:image/png;x=y;base64,${b64}' 1x)">x</p>`,
    });
    const rs = await pedirPdf(amb, admin, viaStyle);
    expect(rs.statusCode).toBe(200);
    const escapado = `%${b64.charCodeAt(0).toString(16)}${b64.slice(1)}`;
    const layoutCss = await criarLayout({
      customCss: `.doc-content{background:url('data:image/png;base64,${escapado}')}`,
    });
    const viaCss = await criarDocumento({ layoutId: layoutCss, conteudoHtml: '<p>x</p>' });
    const rc = await pedirPdf(amb, admin, viaCss);
    expect(rc.statusCode).toBe(422);
    expect(rc.json()).toEqual({ erro: 'pdf_imagens', mensagem: MENSAGENS_INTRANET.pdfImagensGrandes });
  });

  it('tempo máximo: documento pesado → 503 no prazo, e o motor se recupera', async () => {
    const lento = await montarAmbiente({
      // Tetos de texto, elementos (pdf2-01) e páginas (seg-10) altos: aqui se
      // quer o documento pesado CHEGANDO ao navegador e à impressão (o prazo)
      extra: {
        UPLOADS_DIR: uploads,
        PDF_SEM_SANDBOX: '1',
        PDF_TEMPO_MAX_MS: '1500',
        PDF_HTML_MAX_MB: '50',
        PDF_ELEMENTOS_MAX: '10000000',
        PDF_PAGINAS_MAX: '100000',
      },
    });
    try {
      await limparTentativas(lento.deps);
      const s = (await entrar(lento.app, `${P}admin`, SENHA)).sessao!;
      const linhas = Array.from(
        { length: 60_000 },
        (_, i) => `<tr><td>linha ${i}</td><td>valor</td></tr>`,
      ).join('');
      const pesado = await criarDocumento({ conteudoHtml: `<table><tbody>${linhas}</tbody></table>` });
      // aquece o navegador, para medir só a geração
      const leve = await criarDocumento({ conteudoHtml: '<p>leve</p>' });
      expect((await pedirPdf(lento, s, leve)).statusCode).toBe(200);
      const t0 = Date.now();
      const r = await pedirPdf(lento, s, pesado);
      const ms = Date.now() - t0;
      expect(r.statusCode).toBe(503);
      expect(r.json()).toEqual({ erro: 'pdf_demorou', mensagem: MENSAGENS_INTRANET.pdfDemorou });
      // prazo de 1,5 s + até 2 s para fechar o contexto + folga do teste
      expect(ms).toBeLessThan(5_500);
      // o navegador preso foi aposentado; o próximo PDF sai normalmente
      expect((await pedirPdf(lento, s, leve)).statusCode).toBe(200);
    } finally {
      await lento.encerrar();
    }
  }, 120_000);

  it('fila cheia → 503 pdf_ocupado com Retry-After: 5; espera máxima na fila → 503', async () => {
    const apertado = await montarAmbiente({
      extra: {
        UPLOADS_DIR: uploads,
        PDF_SEM_SANDBOX: '1',
        PDF_CONCORRENCIA: '1',
        PDF_FILA_MAX: '0',
      },
    });
    try {
      await limparTentativas(apertado.deps);
      const s = (await entrar(apertado.app, `${P}admin`, SENHA)).sessao!;
      const id = await criarDocumento({ conteudoHtml: paragrafos(2000) });
      const rs = await Promise.all([pedirPdf(apertado, s, id), pedirPdf(apertado, s, id)]);
      const status = rs.map((r) => r.statusCode).sort();
      expect(status).toEqual([200, 503]);
      const recusa = rs.find((r) => r.statusCode === 503)!;
      expect(recusa.headers['retry-after']).toBe('5');
      expect(recusa.json()).toEqual({ erro: 'pdf_ocupado', mensagem: MENSAGENS_INTRANET.pdfOcupado });

      // Recusa cedo (medição da etapa Integrar): com a vaga e a fila tomadas,
      // o pedido é recusado antes de ler o documento — um id que não existe
      // dá 503, e não 404, e a recusa não paga a montagem do papel.
      const lento = pedirPdf(apertado, s, id);
      await vi.waitFor(() => expect(apertado.app.motorPdf.estado().gerando).toBe(1), { timeout: 5_000 });
      const t0 = Date.now();
      const cedo = await pedirPdf(apertado, s, 999_999_999);
      expect(cedo.statusCode).toBe(503);
      expect(cedo.json()).toEqual({ erro: 'pdf_ocupado', mensagem: MENSAGENS_INTRANET.pdfOcupado });
      expect(Date.now() - t0).toBeLessThan(150);
      expect((await lento).statusCode).toBe(200);
      // com a vaga livre de novo, o id inexistente volta a ser 404
      expect((await pedirPdf(apertado, s, 999_999_999)).statusCode).toBe(404);
    } finally {
      await apertado.encerrar();
    }

    // espera máxima: na fila por mais de 200 ms → ocupado
    const motor = new MotorPdf(opcoesDeTeste({ concorrencia: 1, filaMax: 5, esperaMaxMs: 200 }));
    try {
      const html = '<!DOCTYPE html><html><body><p>x</p></body></html>';
      // o primeiro segura a vaga por 1 s (o passo "promover" roda no renderizador)
      const segurar = 'const t0 = Date.now(); while (Date.now() - t0 < 1000) {}';
      const [a, b] = await Promise.allSettled([
        motor.gerar({ html, promover: segurar, titulo: 't', criador: 'c' }),
        motor.gerar({ html, promover: '', titulo: 't', criador: 'c' }),
      ]);
      expect(a.status).toBe('fulfilled');
      expect(b.status).toBe('rejected');
      expect((b as PromiseRejectedResult).reason).toBeInstanceOf(ErroPdf);
      expect(((b as PromiseRejectedResult).reason as ErroPdf).motivo).toBe('ocupado');
    } finally {
      await motor.encerrar();
    }
  }, 120_000);

  it('10 pedidos simultâneos: 2 gerando, 8 na fila, o 11º recusado na hora; os 10 saem', async () => {
    const motor = new MotorPdf(opcoesDeTeste({ concorrencia: 2, filaMax: 8, esperaMaxMs: 60_000 }));
    try {
      const html = `<!DOCTYPE html><html><body>${paragrafos(20)}</body></html>`;
      const pedidos = Array.from({ length: 11 }, () =>
        motor.gerar({ html, promover: '', titulo: 't', criador: 'c' }),
      );
      expect(motor.estado()).toEqual({ gerando: 2, naFila: 8 });
      const r = await Promise.allSettled(pedidos);
      expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(10);
      const recusado = r[10] as PromiseRejectedResult;
      expect(recusado.status).toBe('rejected');
      expect((recusado.reason as ErroPdf).motivo).toBe('ocupado');
      expect(motor.estado()).toEqual({ gerando: 0, naFila: 0 });
    } finally {
      await motor.encerrar();
    }
  }, 120_000);
});

describe('reciclagem do navegador', () => {
  it('a cada N PDFs e quando fica ocioso, um navegador novo (sem estado de um pedido no outro)', async () => {
    const lancar = vi.spyOn(chromium, 'launch');
    const html = '<!DOCTYPE html><html><body><p>x</p></body></html>';
    const gerar = (m: MotorPdf) => m.gerar({ html, promover: '', titulo: 't', criador: 'c' });
    const motor = new MotorPdf(opcoesDeTeste({ renderizacoesPorNavegador: 2, ociosoMs: 300 }));
    try {
      lancar.mockClear();
      await gerar(motor);
      await gerar(motor);
      expect(lancar).toHaveBeenCalledTimes(1);
      await gerar(motor); // passou de 2: navegador novo
      expect(lancar).toHaveBeenCalledTimes(2);
      await new Promise((r) => setTimeout(r, 700)); // ocioso: fechado
      await gerar(motor);
      expect(lancar).toHaveBeenCalledTimes(3);
    } finally {
      lancar.mockRestore();
      await motor.encerrar();
    }
    // depois de encerrado, recusa em vez de abrir outro navegador
    await expect(gerar(motor)).rejects.toMatchObject({ motivo: 'indisponivel' });
  }, 60_000);
});

describe('a cópia pública não tem PDF do servidor (§5.2)', () => {
  it('nenhuma rota pública de PDF', async () => {
    const id = await criarDocumento({ status: 'published', publico: true });
    const [d] = await amb.deps.banco.db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    for (const url of [
      `${API}/publico/intranet/documento/pdf?token=${d!.publicToken}`,
      `${API}/publico/intranet/pdf?token=${d!.publicToken}`,
    ]) {
      expect((await amb.app.inject({ method: 'GET', url })).statusCode).toBe(404);
    }
    void like;
    void sql;
  });
});
