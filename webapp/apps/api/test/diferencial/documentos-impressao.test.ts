/**
 * Paridade de impressão dos Documentos (parte 1) PHP × app novo, no Chromium
 * de verdade (docs/porte-documentos.md, §7.4 e §15.4): documentos escritos no
 * editor, com capa (o modelo do layout de capa e uma capa própria), tabela
 * com células mescladas, listas aninhadas, imagem embutida, fontes e tamanhos
 * da barra, várias páginas, e uma versão do histórico. Para cada um:
 *
 *  1. HTML: documents/print/{id} do PHP vivo (`php -S`) e a página do papel
 *     do app novo (`/documentos/:id/papel/pagina`) são o mesmo texto, fora a
 *     barra (X12) e o nonce.
 *  2. Tela: as duas páginas, abertas lado a lado com deviceScaleFactor 1 (a
 *     do PHP sem a barra; a do app com a CSP da API), dão a mesma imagem,
 *     pixel a pixel — inclusive as folhas paginadas pelo script do papel.
 *  3. Impressão: o page.pdf() da página do PHP, o da página do app (o que o
 *     print() do iframe imprime) e o PDF do servidor (X11) têm as mesmas
 *     páginas, o mesmo tamanho e as mesmas margens; as páginas rasterizadas
 *     coincidem.
 *
 * Com PARIDADE_SAIDA=<pasta>, grava lá as capturas de cada lado e uma imagem
 * lado a lado (PHP à esquerda, app à direita), para a comparação a olho.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, like } from 'drizzle-orm';
import { docDocumentVersions, docDocuments, intraLayouts } from '@unificar/db';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

// Tipos mínimos do DOM para o código que roda DENTRO do navegador (page.evaluate):
// o tsconfig da API não inclui a lib DOM, de propósito (o servidor não tem DOM).
interface ImagemDom {
  complete: boolean;
  width: number;
  height: number;
  onload: (() => void) | null;
  src: string;
}
interface Contexto2d {
  drawImage(i: ImagemDom, x: number, y: number): void;
  getImageData(x: number, y: number, l: number, a: number): { data: Uint8ClampedArray };
}
interface Tela {
  width: number;
  height: number;
  getContext(t: '2d'): Contexto2d | null;
  toDataURL(tipo: string): string;
}
declare const document: {
  images: ArrayLike<ImagemDom>;
  querySelector(seletor: string): { remove(): void } | null;
  createElement(tag: 'canvas'): Tela;
};
declare const Image: new () => ImagemDom;
declare const window: { print: () => void };

const P = 'dimpdoc_';
const SENHA = 'Senha@Forte1';
const SAIDA = process.env.PARIDADE_SAIDA ?? '';
const DPI = 50;
const DOC = `${API}/documentos/documentos`;

let amb: AmbienteTeste;
let php: ServidorPhp;
let ts: Sessao;
let cliente: ClientePhp;
let uploads: string;
let navegador: Browser;
let ctxPhp: BrowserContext;
let ctxApp: BrowserContext;

/** PNG RGB de largura × altura, com uma faixa de cor por linha (para a imagem aparecer na comparação). */
function png(largura: number, altura: number, cor: (y: number) => [number, number, number]): Buffer {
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
  const linhas = Array.from({ length: altura }, (_, y) => {
    const [r, g, b] = cor(y);
    const l = Buffer.alloc(1 + largura * 3);
    for (let x = 0; x < largura; x++) l.set([r, g, b], 1 + x * 3);
    return l;
  });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', ihdr),
    bloco('IDAT', deflateSync(Buffer.concat(linhas))),
    bloco('IEND', Buffer.alloc(0)),
  ]);
}

const LOGO = png(240, 80, (y) => (y < 40 ? [13, 92, 143] : [230, 120, 20]));
const FUNDO = png(210, 297, (y) => (y % 40 < 2 ? [225, 235, 245] : [255, 255, 255]));
const FIGURA = `data:image/png;base64,${png(360, 180, (y) => [y % 255, 140, 200 - (y % 180)]).toString('base64')}`;

const lista = (itens: string[], tipo = 'ordered') =>
  `<ol>${itens
    .map(
      (t, i) =>
        `<li data-list="${tipo}"${i % 4 === 3 ? ' class="ql-indent-1"' : ''}><span class="ql-ui" contenteditable="false"></span>${t}</li>`,
    )
    .join('')}</ol>`;

const paragrafos = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Parágrafo ${i + 1} do procedimento fictício. Texto corrido para encher as folhas com linhas ` +
      'de tamanho conhecido; a quebra de página depende só da geometria do papel e das fontes da máquina.</p>',
  ).join('');

/** Procedimento com tabela mesclada, listas aninhadas, imagem, cores e as fontes da barra. */
const CONTEUDO_RICO =
  '<h1>Procedimento operacional padrão</h1>' +
  '<p class="ql-align-justify">Texto com <strong>negrito</strong>, <em>itálico</em>, <u>sublinhado</u>, ' +
  '<s>tachado</s>, <span style="color: rgb(230, 0, 0);">cor</span> e ' +
  '<span style="background-color: rgb(255, 255, 0);">fundo</span>.</p>' +
  '<p><span class="ql-font-times-new-roman">Times New Roman</span>, ' +
  '<span class="ql-font-courier-new ql-size-14pt">Courier New 14pt</span> e <span class="ql-size-10pt">10pt</span>.</p>' +
  '<h2>Etapas</h2>' +
  lista([
    'Separar o material',
    'Higienizar as mãos',
    'Conferir a validade',
    'registrar o lote',
    'Descartar',
  ]) +
  lista(['observação em tópico', 'outra observação'], 'bullet') +
  '<h3>Responsabilidades</h3>' +
  '<table><tbody><tr><td colspan="2"><strong>Cabeçalho mesclado</strong></td><td>Prazo</td></tr>' +
  '<tr><td rowspan="2">Enfermagem</td><td>Preparo</td><td>Diário</td></tr>' +
  '<tr><td>Registro</td><td>Semanal</td></tr></tbody></table>' +
  `<p class="ql-align-center"><img src="${FIGURA}"></p>` +
  '<p class="ql-align-right">Assinatura à direita</p>';

/** Várias folhas: parágrafos, tabela longa e lista longa. */
const CONTEUDO_LONGO =
  '<h1>Manual fictício</h1>' +
  paragrafos(25) +
  '<h2>Tabela de materiais</h2><table><tbody>' +
  Array.from(
    { length: 60 },
    (_, i) => `<tr><td>Item ${i + 1}</td><td>descrição ${i + 1}</td><td>${i * 2}</td></tr>`,
  ).join('') +
  '</tbody></table><h2>Passos</h2>' +
  lista(Array.from({ length: 40 }, (_, i) => `passo ${i + 1}`)) +
  paragrafos(10);

interface Caso {
  nome: string;
  /** Páginas no mínimo (a capa conta uma). */
  paginas: number;
  id: number;
  /** Versão do histórico (vazio = a atual). */
  versao?: number;
}

const casos: Caso[] = [];

async function criarLayout(campos: typeof intraLayouts.$inferInsert): Promise<number> {
  const [r] = await amb.deps.banco.db.insert(intraLayouts).values({ isDefault: false, ...campos });
  return r.insertId;
}

async function criarDoc(
  campos: Partial<typeof docDocuments.$inferInsert> & { title: string },
): Promise<number> {
  const [r] = await amb.deps.banco.db.insert(docDocuments).values({
    hospitalId: 1,
    category: 'POPs',
    isControlled: true,
    status: 'approved',
    expirationDate: '2030-01-31',
    source: 'editor',
    currentVersion: 1,
    documentCode: 'POP-PAR-001',
    ...campos,
  });
  return r.insertId;
}

/** O papel do PHP sem a barra de ações (DocLayout.php:639-641). */
const semBarra = (html: string) => html.replace(/ {4}<div class="intra-toolbar">[\s\S]*?<\/div>\n/, '');
const semNonce = (html: string) => html.replace(/ nonce="[^"]+"/g, '');

const urlDoPhp = (c: Caso) =>
  `index.php?m=documentos&url=documents/print/${c.id}${c.versao ? `&version=${c.versao}` : ''}`;
const urlDoApp = (c: Caso, sufixo: 'papel/pagina' | 'pdf') =>
  `${DOC}/${c.id}/${sufixo}${c.versao ? `?versao=${c.versao}` : ''}`;

/** Espera as imagens do papel e o script dele (que roda no load). */
async function esperarPapel(page: Page): Promise<void> {
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  await page.waitForTimeout(150);
}

async function abrirPapelDoPhp(c: Caso): Promise<Page> {
  const page = await ctxPhp.newPage();
  await page.goto(`${php.url}/${urlDoPhp(c)}`, { waitUntil: 'load' });
  await esperarPapel(page);
  return page;
}

/** O papel do app novo como o iframe o recebe: a resposta da API, com a CSP dela. */
async function abrirPapelDoApp(c: Caso): Promise<Page> {
  const r = await amb.app.inject({ method: 'GET', url: urlDoApp(c, 'papel/pagina'), ...comSessao(ts) });
  expect(r.statusCode, r.body.slice(0, 200)).toBe(200);
  const page = await ctxApp.newPage();
  const url = `http://app.teste${urlDoApp(c, 'papel/pagina')}`;
  await page.route(url, (rota) =>
    rota.fulfill({
      body: r.body,
      contentType: 'text/html; charset=utf-8',
      headers: { 'content-security-policy': String(r.headers['content-security-policy']) },
    }),
  );
  const recusas: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) recusas.push(m.text());
  });
  await page.goto(url, { waitUntil: 'load' });
  await esperarPapel(page);
  expect(recusas, 'recusas de CSP no papel do app novo').toEqual([]);
  return page;
}

const pdfDaPagina = async (page: Page) =>
  Buffer.from(await page.pdf({ preferCSSPageSize: true, printBackground: true }));

interface Pgm {
  largura: number;
  altura: number;
  px: Buffer;
}

/** Páginas do PDF em tons de cinza (pdftoppm -gray), a DPI pontos por polegada. */
async function rasterizar(pdf: Buffer, rotulo: string): Promise<Pgm[]> {
  const pasta = await mkdtemp(join(tmpdir(), 'unificar-paridade-doc-'));
  try {
    await writeFile(join(pasta, 'a.pdf'), pdf);
    execFileSync('pdftoppm', ['-r', String(DPI), '-gray', join(pasta, 'a.pdf'), join(pasta, 'p')]);
    const arquivos = (await readdir(pasta)).filter((a) => a.endsWith('.pgm')).sort();
    const paginas: Pgm[] = [];
    for (const a of arquivos) {
      const b = await readFile(join(pasta, a));
      const m = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(b.subarray(0, 40).toString('latin1'))!;
      paginas.push({ largura: Number(m[1]), altura: Number(m[2]), px: b.subarray(m[0].length) });
    }
    if (SAIDA) await writeFile(join(SAIDA, `${rotulo}.pdf`), pdf);
    return paginas;
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}

/** Fração de pixels que diferem mais que um tom leve (antisserrilhado não conta). */
function diferenca(a: Pgm, b: Pgm): number {
  expect([a.largura, a.altura]).toEqual([b.largura, b.altura]);
  let n = 0;
  for (let i = 0; i < a.px.length; i++) if (Math.abs(a.px[i]! - b.px[i]!) > 48) n++;
  return n / a.px.length;
}

/** Caixa do que foi impresso na página (pixels não brancos), em mm. */
function caixa(p: Pgm): { esquerda: number; topo: number; direita: number; base: number } {
  let x0 = p.largura;
  let y0 = p.altura;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < p.altura; y++) {
    for (let x = 0; x < p.largura; x++) {
      if (p.px[y * p.largura + x]! < 200) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const mm = (v: number) => Math.round(((v * 25.4) / DPI) * 10) / 10;
  return { esquerda: mm(x0), topo: mm(y0), direita: mm(p.largura - 1 - x1), base: mm(p.altura - 1 - y1) };
}

async function tamanhos(pdf: Buffer): Promise<string[]> {
  const doc = await PDFDocument.load(pdf);
  return doc.getPages().map((p) => {
    const { width, height } = p.getSize();
    return `${Math.round(width)}x${Math.round(height)}`;
  });
}

/**
 * Compara duas capturas PNG no próprio Chromium (canvas): fração de pixels
 * diferentes e, com PARIDADE_SAIDA, a imagem lado a lado (PHP | app).
 */
async function compararCapturas(
  a: Buffer,
  b: Buffer,
): Promise<{ dims: string[]; fracao: number; ladoALado: string }> {
  const page = await ctxApp.newPage();
  try {
    return await page.evaluate(
      async ([x, y]) => {
        const carregar = (src: string) =>
          new Promise<ImagemDom>((ok) => {
            const i = new Image();
            i.onload = () => ok(i);
            i.src = src;
          });
        const [ia, ib] = await Promise.all([carregar(x!), carregar(y!)]);
        const dims = [`${ia.width}x${ia.height}`, `${ib.width}x${ib.height}`];
        const dados = (i: ImagemDom) => {
          const c = document.createElement('canvas');
          c.width = i.width;
          c.height = i.height;
          const g = c.getContext('2d')!;
          g.drawImage(i, 0, 0);
          return g.getImageData(0, 0, i.width, i.height).data;
        };
        const junto = document.createElement('canvas');
        junto.width = ia.width + ib.width + 16;
        junto.height = Math.max(ia.height, ib.height);
        const gj = junto.getContext('2d')!;
        gj.drawImage(ia, 0, 0);
        gj.drawImage(ib, ia.width + 16, 0);
        const ladoALado = junto.toDataURL('image/png');
        if (dims[0] !== dims[1]) return { dims, fracao: 1, ladoALado };
        const da = dados(ia);
        const db = dados(ib);
        let n = 0;
        for (let k = 0; k < da.length; k += 4) {
          if (
            Math.abs(da[k]! - db[k]!) +
              Math.abs(da[k + 1]! - db[k + 1]!) +
              Math.abs(da[k + 2]! - db[k + 2]!) >
            60
          )
            n++;
        }
        return { dims, fracao: n / (da.length / 4), ladoALado };
      },
      [`data:image/png;base64,${a.toString('base64')}`, `data:image/png;base64,${b.toString('base64')}`],
    );
  } finally {
    await page.close();
  }
}

async function limpar(): Promise<void> {
  const db = amb.deps.banco.db;
  await db.delete(docDocuments).where(like(docDocuments.title, `${P}%`));
  await db.delete(intraLayouts).where(like(intraLayouts.name, `${P}%`));
}

beforeAll(async () => {
  uploads = await mkdtemp(join(tmpdir(), 'unificar-paridade-doc-up-'));
  await mkdir(join(uploads, 'layouts'));
  await writeFile(join(uploads, 'layouts', 'logo_00000000paridadedoc.png'), LOGO);
  await writeFile(join(uploads, 'layouts', 'background_0000paridadedoc.png'), FUNDO);
  if (SAIDA) await mkdir(SAIDA, { recursive: true });

  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test');
  amb = await montarAmbiente({ extra: { LEGACY_URL: php.url, UPLOADS_DIR: uploads, PDF_SEM_SANDBOX: '1' } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limpar();
  const hash = await gerarHashSenha(SENHA);
  await criarUsuario(db, { username: `${P}admin`, hash, admin: true, nome: 'Pessoa Paridade Documentos' });
  await limparTentativas(amb.deps);
  ts = (await entrar(amb.app, `${P}admin`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await cliente.entrar(`${P}admin`, SENHA);

  // Layouts: A4 timbrado (cabeçalho e rodapé fixos, logo e fundo), capa com
  // modelo e o layout semeado "Padrão A4 (retrato)" (o da instalação).
  const a4 = await criarLayout({
    name: `${P}A4 timbrado`,
    kind: 'page',
    pageSize: 'A4',
    marginTop: 25,
    marginRight: 15,
    marginBottom: 20,
    marginLeft: 15,
    headerHtml:
      '<div style="display:flex;align-items:center;gap:10px;border-bottom:2px solid #0d5c8f;padding-bottom:6px;">' +
      '{{logo}}<div><strong style="font-size:14pt;color:#0d5c8f;">{{org}}</strong><br>' +
      '<span style="font-size:9pt;color:#555;">{{titulo}} · {{codigo}}</span></div></div>',
    headerHeight: 22,
    footerHtml:
      '<div style="border-top:1px solid #ccc;padding-top:4px;font-size:8pt;color:#666;display:flex;justify-content:space-between;">' +
      '<span>{{setor}} — v{{versao}}</span><span>{{data}} · {{autor}}</span></div>',
    footerHeight: 12,
    fonts: '["Arial","Times New Roman","Courier New","Georgia"]',
    fontSizes: '["10pt","12pt","14pt","18pt"]',
    defaultFont: 'Georgia',
    defaultFontSize: '12pt',
    logoPath: 'uploads/layouts/logo_00000000paridadedoc.png',
    backgroundPath: 'uploads/layouts/background_0000paridadedoc.png',
  });
  const capa = await criarLayout({
    name: `${P}Capa institucional`,
    kind: 'cover',
    marginTop: 30,
    headerHtml: '<p style="text-align:right;font-size:9pt;">{{org}}</p>',
    headerHeight: 10,
    footerHtml: '<p style="text-align:center;font-size:9pt;">Versão {{versao}} · {{autor}}</p>',
    footerHeight: 8,
    coverHtml:
      '<p style="text-align:center;">{{logo}}</p><h1 style="text-align:center;">{{titulo}}</h1>' +
      '<p style="text-align:center;">{{codigo}} · {{subtitulo}} · {{setor}}</p>',
    logoPath: 'uploads/layouts/logo_00000000paridadedoc.png',
  });
  const [semeado] = await db
    .select({ id: intraLayouts.id })
    .from(intraLayouts)
    .where(eq(intraLayouts.name, 'Padrão A4 (retrato)'));
  expect(semeado, 'o layout semeado "Padrão A4 (retrato)" no banco de testes').toBeDefined();
  const a5 = await criarLayout({
    name: `${P}A5 com CSS`,
    kind: 'page',
    pageSize: 'A5',
    marginTop: 12,
    marginRight: 12,
    marginBottom: 12,
    marginLeft: 12,
    footerHtml: '<p style="text-align:center;font-size:8pt;">{{titulo}} — v{{versao}}</p>',
    footerHeight: 8,
    customCss: '.doc-content h1 { color: #8a1c1c; border-bottom: 1px solid #8a1c1c; }',
  });

  const rico = await criarDoc({
    title: `${P}POP com capa do modelo`,
    contentHtml: CONTEUDO_RICO,
    coverHtml: '',
    layoutId: a4,
    coverLayoutId: capa,
    fontFamily: 'Georgia',
    fontSize: '12pt',
  });
  casos.push({ nome: 'capa-modelo-tabela-lista', paginas: 2, id: rico });

  const longo = await criarDoc({
    title: `${P}Manual com capa própria`,
    contentHtml: CONTEUDO_LONGO,
    coverHtml:
      '<h1 class="ql-align-center">{{titulo}}</h1><p class="ql-align-center">Capa própria · {{autor}} · {{data}}</p>',
    layoutId: semeado!.id,
    coverLayoutId: semeado!.id,
    fontFamily: 'Arial',
    fontSize: '11pt',
  });
  casos.push({ nome: 'capa-propria-varias-paginas', paginas: 5, id: longo });

  const semCapa = await criarDoc({
    title: `${P}Ficha A5 sem capa`,
    contentHtml: CONTEUDO_RICO + paragrafos(12),
    layoutId: a5,
    fontFamily: 'Courier New',
    fontSize: '10pt',
    isControlled: false,
    expirationDate: null,
  });
  casos.push({ nome: 'nao-controlado-a5-varias-paginas', paginas: 3, id: semCapa });

  // Versão do histórico: a v1 (outro conteúdo, outro layout e sem capa) de um documento já na v2.
  const versionado = await criarDoc({
    title: `${P}POP versionado`,
    contentHtml: CONTEUDO_RICO,
    layoutId: a4,
    coverLayoutId: capa,
    coverHtml: '<p>Capa da versão atual</p>',
    fontFamily: 'Georgia',
    fontSize: '12pt',
    currentVersion: 2,
  });
  await db.insert(docDocumentVersions).values({
    documentId: versionado,
    version: 1,
    contentHtml: '<h1>Versão 1</h1>' + paragrafos(40),
    coverHtml: null,
    layoutId: semeado!.id,
    coverLayoutId: null,
    fontFamily: 'Times New Roman',
    fontSize: '12pt',
    expirationDate: '2029-01-31',
    notes: 'Versão inicial fictícia',
    createdAt: '2026-11-30 09:15:00',
  });
  casos.push({ nome: 'versao-1-do-historico', paginas: 2, id: versionado, versao: 1 });

  navegador = await chromium.launch({ chromiumSandbox: false });
  const servirUploads = async (ctx: BrowserContext) => {
    await ctx.route(/\/uploads\/layouts\/[A-Za-z0-9_.-]+$/, async (rota) => {
      const nome = new URL(rota.request().url()).pathname.split('/').pop()!;
      try {
        await rota.fulfill({
          body: await readFile(join(uploads, 'layouts', nome)),
          contentType: 'image/png',
        });
      } catch {
        await rota.fulfill({ status: 404, body: '' });
      }
    });
  };
  const opcoes = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 };
  ctxPhp = await navegador.newContext(opcoes);
  await servirUploads(ctxPhp);
  // A tela de entrada do PHP pede Bootstrap ao CDN: nada sai da máquina (o papel não usa o CDN).
  await ctxPhp.route('https://cdn.jsdelivr.net/**', (rota) => rota.abort());
  await ctxPhp.addInitScript(() => {
    window.print = () => undefined;
  });
  const login = await ctxPhp.newPage();
  await login.goto(`${php.url}/index.php?m=auth&a=login`);
  await login.locator('input[name="login"]').fill(`${P}admin`);
  await login.locator('input[name="password"]').fill(SENHA);
  await login.locator('form[action*="do_login"] button').click();
  await login.waitForURL(`${php.url}/index.php`);
  await login.close();
  ctxApp = await navegador.newContext(opcoes);
  await servirUploads(ctxApp);
}, 90_000);

afterAll(async () => {
  await navegador?.close();
  await limpar();
  await limparFixtures(amb.deps.banco.db, P);
  await php?.parar();
  await amb.encerrar();
  await rm(uploads, { recursive: true, force: true });
});

describe('paridade de impressão dos Documentos PHP × app novo (Chromium)', () => {
  it('HTML: o mesmo papel, fora a barra e o nonce (capa, tabela, lista, várias páginas, versão do histórico)', async () => {
    for (const c of casos) {
      const r = await amb.app.inject({ method: 'GET', url: urlDoApp(c, 'papel/pagina'), ...comSessao(ts) });
      expect(r.statusCode, c.nome).toBe(200);
      const doPhp = await cliente.get(urlDoPhp(c));
      expect(doPhp.status, c.nome).toBe(200);
      expect(doPhp.corpo, c.nome).toContain('<div class="intra-toolbar">');
      expect(semNonce(r.body), c.nome).toBe(semBarra(doPhp.corpo));
    }
  });

  it('tela: as duas páginas lado a lado, deviceScaleFactor 1 — a mesma imagem, pixel a pixel', async () => {
    for (const c of casos) {
      const p = await abrirPapelDoPhp(c);
      // A barra do PHP fica na tela do app novo, fora do papel (X12).
      await p.evaluate(() => document.querySelector('.intra-toolbar')?.remove());
      const a = await abrirPapelDoApp(c);
      const capPhp = await p.screenshot({ fullPage: true });
      const capApp = await a.screenshot({ fullPage: true });
      const { dims, fracao, ladoALado } = await compararCapturas(capPhp, capApp);
      if (SAIDA) {
        await writeFile(join(SAIDA, `${c.nome}-tela-php.png`), capPhp);
        await writeFile(join(SAIDA, `${c.nome}-tela-app.png`), capApp);
        await writeFile(
          join(SAIDA, `${c.nome}-lado-a-lado.png`),
          Buffer.from(ladoALado.split(',')[1]!, 'base64'),
        );
      }
      expect(dims[1], c.nome).toBe(dims[0]);
      expect(fracao, c.nome).toBe(0);
      await p.close();
      await a.close();
    }
  });

  it('impressão: páginas, tamanho e margens iguais no PHP, no print() do app novo e no PDF do servidor', async () => {
    for (const c of casos) {
      const p = await abrirPapelDoPhp(c);
      const pdfPhp = await pdfDaPagina(p);
      await p.close();
      const a = await abrirPapelDoApp(c);
      const pdfApp = await pdfDaPagina(a);
      await a.close();
      const r = await amb.app.inject({ method: 'GET', url: urlDoApp(c, 'pdf'), ...comSessao(ts) });
      expect(r.statusCode, r.body.slice(0, 200)).toBe(200);
      const pdfServidor = r.rawPayload;

      const tPhp = await tamanhos(pdfPhp);
      expect(tPhp.length, c.nome).toBeGreaterThanOrEqual(c.paginas);
      expect(await tamanhos(pdfApp), c.nome).toEqual(tPhp);
      expect(await tamanhos(pdfServidor), c.nome).toEqual(tPhp);

      const rPhp = await rasterizar(pdfPhp, `${c.nome}-pdf-php`);
      const rApp = await rasterizar(pdfApp, `${c.nome}-pdf-app`);
      const rServidor = await rasterizar(pdfServidor, `${c.nome}-pdf-servidor`);
      for (let i = 0; i < rPhp.length; i++) {
        const onde = `${c.nome}, página ${i + 1}`;
        expect(caixa(rApp[i]!), onde).toEqual(caixa(rPhp[i]!));
        expect(caixa(rServidor[i]!), onde).toEqual(caixa(rPhp[i]!));
        expect(diferenca(rApp[i]!, rPhp[i]!), onde).toBe(0);
        // O servidor embute as imagens do layout como data: (o navegador as
        // busca por URL): a mesma imagem, decodificada pelo mesmo Chromium.
        expect(diferenca(rServidor[i]!, rPhp[i]!), onde).toBeLessThan(0.001);
      }
    }
  });
});
