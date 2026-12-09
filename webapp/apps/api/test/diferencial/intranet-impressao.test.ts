/**
 * Paridade de impressão PHP × app novo, no Chromium de verdade, para os
 * mesmos documentos (tabela, listas, imagem, capa, fontes e tamanhos
 * diferentes, várias páginas, cabeçalho fixo e em fluxo, fundo, paisagem):
 *
 *  1. HTML: o papel do PHP (render.php vivo, `php -S`) e o do app novo são o
 *     mesmo texto, fora a barra (D7) e o nonce.
 *  2. Tela: a página do papel do PHP (sem a barra) e a do app novo (o que o
 *     iframe mostra, servida com a CSP do app) dão a mesma imagem, pixel a
 *     pixel, com deviceScaleFactor 1 — inclusive as folhas paginadas que o
 *     script do papel monta (R74).
 *  3. Impressão: o page.pdf() da tela de impressão do PHP (page=print), o do
 *     papel do app novo (o print() do iframe) e o PDF do servidor têm o mesmo
 *     número de páginas, o mesmo tamanho de página e as mesmas margens; as
 *     páginas rasterizadas (pdftoppm) coincidem.
 *
 * Desde 09/12/2026 entram também os três defeitos do papel corrigidos nos dois
 * lados juntos: a capa com o layout semeado "Padrão A4 (retrato)" (cabeçalho e
 * rodapé, R68), a faixa de margem + cabeçalho acima de ¼ da página (pdf-05) e o
 * link sem ponto de quebra (pdf-04) — a correção tem de sair igual nos dois.
 *
 * Com PARIDADE_SAIDA=<pasta>, grava lá os PDFs e as capturas de cada lado,
 * para a comparação lado a lado a olho.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { intraLayouts } from '@unificar/db';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { limparDocumentosELayouts } from '../apoio/intranet';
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
declare const document: {
  images: ArrayLike<ImagemDom>;
  querySelector(seletor: string): { remove(): void } | null;
  createElement(tag: 'canvas'): { width: number; height: number; getContext(t: '2d'): Contexto2d | null };
};
declare const Image: new () => ImagemDom;
declare const window: { print: () => void };

const P = 'dimp_';
const SENHA = 'Senha@Forte1';
const SAIDA = process.env.PARIDADE_SAIDA ?? '';
const DPI = 50;
const json = { 'content-type': 'application/json' };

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
const FUNDO_CAPA = png(210, 297, (y) => [240 - Math.floor(y / 6), 245, 250]);
const FIGURA = `data:image/png;base64,${png(400, 220, (y) => [y % 255, 120, 200 - (y % 200)]).toString('base64')}`;

const CONTEUDO_RICO =
  '<h1>Procedimento operacional</h1>' +
  '<p class="ql-align-justify">Texto corrido com <strong>negrito</strong>, <em>itálico</em>, <u>sublinhado</u>, ' +
  '<s>tachado</s>, H<sub>2</sub>O, m<sup>2</sup>, <a href="https://exemplo.org/a" target="_blank">link</a> e ' +
  '<span style="color: rgb(230, 0, 0);">cor</span> com <span style="background-color: rgb(255, 255, 0);">fundo</span>.</p>' +
  '<p><span class="ql-font-times-new-roman">Times New Roman</span>, <span class="ql-font-courier-new">Courier New</span>, ' +
  '<span class="ql-font-arial ql-size-18pt">Arial 18pt</span> e <span class="ql-size-10pt">10pt</span>.</p>' +
  '<h2>Etapas</h2>' +
  '<ol><li data-list="ordered"><span class="ql-ui" contenteditable="false"></span>Separar o material</li>' +
  '<li data-list="ordered" class="ql-indent-1"><span class="ql-ui" contenteditable="false"></span>conferir a validade</li>' +
  '<li data-list="ordered" class="ql-indent-2"><span class="ql-ui" contenteditable="false"></span>registrar o lote</li>' +
  '<li data-list="ordered"><span class="ql-ui" contenteditable="false"></span>Higienizar as mãos</li>' +
  '<li data-list="bullet"><span class="ql-ui" contenteditable="false"></span>observação em tópico</li>' +
  '<li data-list="checked"><span class="ql-ui" contenteditable="false"></span>feito</li>' +
  '<li data-list="unchecked"><span class="ql-ui" contenteditable="false"></span>a fazer</li></ol>' +
  '<blockquote>Citação destacada do manual.</blockquote>' +
  '<pre data-language="plain">código   recuado\n  segunda linha</pre>' +
  '<h3>Tabela</h3>' +
  '<table><tbody><tr><td colspan="2"><strong>Cabeçalho mesclado</strong></td><td>C</td></tr>' +
  '<tr><td rowspan="2">Linha dupla</td><td>b1</td><td>c1</td></tr><tr><td>b2</td><td>c2</td></tr></tbody></table>' +
  `<p class="ql-align-center"><img src="${FIGURA}"></p>` +
  '<p class="ql-align-right">Assinatura à direita</p>';

const paragrafos = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Parágrafo ${i + 1}. Texto corrido para encher as páginas com linhas de tamanho conhecido; ` +
      'a quebra de página depende só da geometria do papel e das fontes da máquina.</p>',
  ).join('');

const CONTEUDO_LONGO =
  '<h1>Manual longo</h1>' +
  paragrafos(30) +
  '<h2>Tabela longa</h2><table><tbody>' +
  Array.from(
    { length: 70 },
    (_, i) => `<tr><td>Item ${i + 1}</td><td>descrição ${i + 1}</td><td>${i * 3}</td></tr>`,
  ).join('') +
  '</tbody></table><h2>Lista longa</h2><ol>' +
  Array.from(
    { length: 45 },
    (_, i) =>
      `<li data-list="ordered"${i % 5 === 4 ? ' class="ql-indent-1"' : ''}><span class="ql-ui" contenteditable="false"></span>passo ${i + 1}</li>`,
  ).join('') +
  '</ol>' +
  paragrafos(12);

interface Caso {
  nome: string;
  documento: Record<string, unknown>;
  /** Páginas no mínimo (a capa conta uma). */
  paginas: number;
  id?: number;
}

const casos: Caso[] = [];

async function criarLayout(campos: typeof intraLayouts.$inferInsert): Promise<number> {
  const [r] = await amb.deps.banco.db.insert(intraLayouts).values({ isDefault: false, ...campos });
  return r.insertId;
}

async function criarDocumento(corpo: Record<string, unknown>): Promise<number> {
  const r = await amb.app.inject({
    method: 'POST',
    url: `${API}/intranet/documentos`,
    ...comSessao(ts, json),
    payload: JSON.stringify(corpo),
  });
  expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
  return r.json<{ id: number }>().id;
}

/** O papel do PHP sem a barra de ações (DocLayout.php:500-502). */
const semBarra = (html: string) => html.replace(/ {4}<div class="intra-toolbar">[\s\S]*?<\/div>\n/, '');
const semNonce = (html: string) => html.replace(/ nonce="[^"]+"/g, '');

/** Espera as imagens do papel e o script dele (que roda no load). */
async function esperarPapel(page: Page): Promise<void> {
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  await page.waitForTimeout(150);
}

async function abrirPapelDoPhp(id: number, modo: 'view' | 'print'): Promise<Page> {
  const page = await ctxPhp.newPage();
  await page.goto(`${php.url}/index.php?m=intranet&page=${modo}&id=${id}`, { waitUntil: 'load' });
  await esperarPapel(page);
  return page;
}

/** O papel do app novo como o iframe o recebe: a resposta da API, com a CSP dela. */
async function abrirPapelDoApp(id: number): Promise<Page> {
  const r = await amb.app.inject({
    method: 'GET',
    url: `${API}/intranet/documentos/${id}/pagina`,
    ...comSessao(ts),
  });
  expect(r.statusCode).toBe(200);
  const page = await ctxApp.newPage();
  const url = `http://app.teste${API}/intranet/documentos/${id}/pagina`;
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
  const pasta = await mkdtemp(join(tmpdir(), 'unificar-paridade-'));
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
    if (SAIDA) {
      execFileSync('pdftoppm', ['-r', '60', '-png', join(pasta, 'a.pdf'), join(SAIDA, rotulo)]);
      await writeFile(join(SAIDA, `${rotulo}.pdf`), pdf);
    }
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

/** Compara duas capturas PNG no próprio Chromium (canvas): fração de pixels diferentes. */
async function diferencaDeCapturas(a: Buffer, b: Buffer): Promise<{ dims: string[]; fracao: number }> {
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
        if (dims[0] !== dims[1]) return { dims, fracao: 1 };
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
        return { dims, fracao: n / (da.length / 4) };
      },
      [`data:image/png;base64,${a.toString('base64')}`, `data:image/png;base64,${b.toString('base64')}`],
    );
  } finally {
    await page.close();
  }
}

beforeAll(async () => {
  uploads = await mkdtemp(join(tmpdir(), 'unificar-paridade-up-'));
  await mkdir(join(uploads, 'layouts'));
  await writeFile(join(uploads, 'layouts', 'logo_0000000000paridade.png'), LOGO);
  await writeFile(join(uploads, 'layouts', 'background_000000paridade.png'), FUNDO);
  await writeFile(join(uploads, 'layouts', 'cover_background_paridade.png'), FUNDO_CAPA);
  if (SAIDA) await mkdir(SAIDA, { recursive: true });

  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test');
  amb = await montarAmbiente({ extra: { LEGACY_URL: php.url, UPLOADS_DIR: uploads, PDF_SEM_SANDBOX: '1' } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentosELayouts(db, P);
  const hash = await gerarHashSenha(SENHA);
  await criarUsuario(db, { username: `${P}admin`, hash, admin: true, nome: 'Pessoa Paridade' });
  await limparTentativas(amb.deps);
  ts = (await entrar(amb.app, `${P}admin`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await cliente.entrar(`${P}admin`, SENHA);

  // Layouts: A4 com cabeçalho e rodapé fixos, logo e fundo; Carta paisagem
  // com cabeçalho e rodapé em fluxo (o script os promove); A5 sem cabeçalho;
  // Ofício; e um de capa com modelo e fundo próprios.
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
      '<span style="font-size:9pt;color:#555;">{{titulo}}</span></div></div>',
    headerHeight: 22,
    footerHtml:
      '<div style="border-top:1px solid #ccc;padding-top:4px;font-size:8pt;color:#666;display:flex;justify-content:space-between;">' +
      '<span>{{titulo}} — v{{versao}}</span><span>{{data}} · {{autor}}</span></div>',
    footerHeight: 12,
    fonts: '["Arial","Times New Roman","Courier New","Georgia"]',
    fontSizes: '["10pt","12pt","14pt","18pt"]',
    defaultFont: 'Georgia',
    defaultFontSize: '12pt',
    logoPath: 'uploads/layouts/logo_0000000000paridade.png',
    backgroundPath: 'uploads/layouts/background_000000paridade.png',
  });
  const carta = await criarLayout({
    name: `${P}Carta paisagem`,
    kind: 'both',
    pageSize: 'Letter',
    orientation: 'landscape',
    marginTop: 15,
    marginRight: 20,
    marginBottom: 15,
    marginLeft: 20,
    headerHtml: '<p style="text-align:center;"><strong>{{org}}</strong> — {{titulo}}</p>',
    headerHeight: 0,
    footerHtml: '<p style="text-align:right;font-size:8pt;">v{{versao}} · {{data}}</p>',
    footerHeight: 0,
    defaultFont: 'Times New Roman',
    defaultFontSize: '11pt',
  });
  const a5 = await criarLayout({
    name: `${P}A5 sem cabeçalho`,
    kind: 'page',
    pageSize: 'A5',
    marginTop: 12,
    marginRight: 12,
    marginBottom: 12,
    marginLeft: 12,
    fonts: 'Courier New, Arial',
    fontSizes: '["9pt","10pt"]',
    defaultFont: 'Courier New',
    defaultFontSize: '10pt',
    customCss: '.doc-content h1 { color: #8a1c1c; border-bottom: 1px solid #8a1c1c; }',
  });
  const oficio = await criarLayout({
    name: `${P}Ofício`,
    kind: 'page',
    pageSize: 'Oficio',
    footerHtml: '<p style="text-align:center;font-size:9pt;">{{titulo}}</p>',
    footerHeight: 10,
  });
  // Cabeçalho e rodapé em fluxo altos demais para repetir (mais de ¼ da
  // página): o script do papel (e o passo do servidor) os põe no corpo,
  // cabeçalho só na primeira página e rodapé só na última (R65).
  const alto = await criarLayout({
    name: `${P}Cabeçalho alto`,
    kind: 'page',
    pageSize: 'A4',
    headerHtml:
      `<p style="text-align:center;">{{logo}}</p>` +
      Array.from({ length: 9 }, (_, i) => `<p>Linha ${i + 1} do cabeçalho de {{titulo}}</p>`).join(''),
    headerHeight: 0,
    footerHtml: Array.from({ length: 12 }, (_, i) => `<p>Rodapé ${i + 1} — {{autor}}</p>`).join(''),
    footerHeight: 0,
    logoPath: 'uploads/layouts/logo_0000000000paridade.png',
  });
  const capa = await criarLayout({
    name: `${P}Capa`,
    kind: 'cover',
    marginTop: 30,
    headerHtml: '<p style="text-align:right;font-size:9pt;">{{org}}</p>',
    headerHeight: 10,
    footerHtml: '<p style="text-align:center;font-size:9pt;">Versão {{versao}} · {{autor}}</p>',
    footerHeight: 8,
    coverHtml:
      '<p style="text-align:center;">{{logo}}</p><h1 style="text-align:center;">{{titulo}}</h1>' +
      '<p style="text-align:center;">{{org}} · {{data}}</p>',
    coverBackgroundPath: 'uploads/layouts/cover_background_paridade.png',
    logoPath: 'uploads/layouts/logo_0000000000paridade.png',
  });
  // R68 (corrigido nos dois lados): o layout semeado "Padrão A4 (retrato)" — uso
  // "both", cabeçalho de 18 mm e rodapé de 12 mm — escolhido como capa. Antes, o
  // título da capa ficava embaixo do cabeçalho.
  const [semeado] = await amb.deps.banco.db
    .select({ id: intraLayouts.id })
    .from(intraLayouts)
    .where(eq(intraLayouts.name, 'Padrão A4 (retrato)'));
  expect(semeado, 'o layout semeado "Padrão A4 (retrato)" no banco de testes').toBeDefined();
  // pdf-05 (corrigido nos dois lados): margem 40 + cabeçalho fixo 40 + 4 mm = 84 mm,
  // acima de ¼ do A4 (74,25 mm) — da 2ª folha em diante o corpo subia por cima do cabeçalho.
  const faixaAlta = await criarLayout({
    name: `${P}Faixa alta`,
    kind: 'page',
    pageSize: 'A4',
    marginTop: 40,
    headerHtml: '<p style="margin:0;border-bottom:1px solid #333;">{{org}} — {{titulo}}</p>',
    headerHeight: 40,
    footerHtml: '<p style="margin:0;text-align:center;font-size:9pt;">v{{versao}} · {{data}}</p>',
    footerHeight: 10,
  });

  casos.push(
    {
      nome: 'semeado-como-capa',
      paginas: 2,
      documento: {
        titulo: `${P}Comunicado com capa`,
        conteudoHtml: paragrafos(10),
        layoutId: a4,
        capaLayoutId: semeado!.id,
        capaHtml:
          '<h1 class="ql-align-center">{{titulo}}</h1><p class="ql-align-center">Capa com o layout semeado · {{autor}}</p>',
      },
    },
    {
      nome: 'faixa-alta',
      paginas: 3,
      documento: {
        titulo: `${P}Faixa alta`,
        conteudoHtml: paragrafos(60),
        layoutId: faixaAlta,
      },
    },
    {
      // pdf-04 (corrigido nos dois lados): link sem ponto de quebra no conteúdo e
      // título sem espaço no cabeçalho em fluxo — antes alargavam a moldura
      nome: 'link-longo',
      paginas: 1,
      documento: {
        titulo: `${P}Token${'Q'.repeat(120)}`,
        conteudoHtml:
          `<p>Protocolo: https://sei.exemplo.gov.br/sei/controlador.php?acao=documento&id=${'Z'.repeat(300)}</p>` +
          paragrafos(4),
        layoutId: carta,
      },
    },
    {
      nome: 'rico-a4-capa',
      paginas: 2,
      documento: {
        titulo: `${P}Procedimento rico`,
        conteudoHtml: CONTEUDO_RICO,
        layoutId: a4,
        capaLayoutId: capa,
        capaHtml: '',
        fonte: 'Georgia',
        tamanho: '12pt',
      },
    },
    {
      nome: 'longo-carta-paisagem',
      paginas: 8,
      documento: {
        titulo: `${P}Manual longo`,
        conteudoHtml: CONTEUDO_LONGO,
        layoutId: carta,
        fonte: 'Times New Roman',
        tamanho: '12pt',
      },
    },
    {
      nome: 'a5-capa-propria',
      paginas: 3,
      documento: {
        titulo: `${P}Ficha A5`,
        conteudoHtml: '<h1>Ficha</h1>' + paragrafos(8) + CONTEUDO_RICO.replace(FIGURA, FIGURA),
        layoutId: a5,
        capaLayoutId: carta,
        capaHtml: '<h1>{{titulo}}</h1><p>Capa própria · {{autor}}</p>',
        fonte: 'Courier New',
        tamanho: '9pt',
      },
    },
    {
      nome: 'cabecalho-alto-em-fluxo',
      paginas: 2,
      documento: {
        titulo: `${P}Cabeçalho alto`,
        conteudoHtml: paragrafos(28),
        layoutId: alto,
      },
    },
    {
      nome: 'oficio-padrao',
      paginas: 1,
      documento: {
        titulo: `${P}Ofício simples`,
        conteudoHtml: paragrafos(20),
        layoutId: oficio,
      },
    },
  );
  for (const c of casos) c.id = await criarDocumento(c.documento);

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
  // A autoimpressão do page=print (R54) abriria o diálogo: vira nada.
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
  const db = amb.deps.banco.db;
  await limparDocumentosELayouts(db, P);
  await limparFixtures(db, P);
  await php?.parar();
  await amb.encerrar();
  await rm(uploads, { recursive: true, force: true });
});

describe('paridade de impressão PHP × app novo (Chromium)', () => {
  it('HTML: o mesmo papel, fora a barra e o nonce', async () => {
    for (const c of casos) {
      const r = await amb.app.inject({
        method: 'GET',
        url: `${API}/intranet/documentos/${c.id}/pagina`,
        ...comSessao(ts),
      });
      const doPhp = await cliente.get(`index.php?m=intranet&page=view&id=${c.id}`);
      expect(semNonce(r.body), c.nome).toBe(semBarra(doPhp.corpo));
    }
  });

  it('tela: a mesma imagem do papel (folhas paginadas incluídas), pixel a pixel', async () => {
    for (const c of casos) {
      const p = await abrirPapelDoPhp(c.id!, 'view');
      // A barra do PHP fica na tela do app novo, fora do papel (D7).
      await p.evaluate(() => document.querySelector('.intra-toolbar')?.remove());
      const a = await abrirPapelDoApp(c.id!);
      const capPhp = await p.screenshot({ fullPage: true });
      const capApp = await a.screenshot({ fullPage: true });
      if (SAIDA) {
        await writeFile(join(SAIDA, `${c.nome}-tela-php.png`), capPhp);
        await writeFile(join(SAIDA, `${c.nome}-tela-app.png`), capApp);
      }
      const { dims, fracao } = await diferencaDeCapturas(capPhp, capApp);
      expect(dims[1], c.nome).toBe(dims[0]);
      expect(fracao, c.nome).toBe(0);
      await p.close();
      await a.close();
    }
  });

  it('impressão: páginas, tamanho e margens iguais no PHP, no print() do app novo e no PDF do servidor', async () => {
    for (const c of casos) {
      const p = await abrirPapelDoPhp(c.id!, 'print');
      const pdfPhp = await pdfDaPagina(p);
      await p.close();
      const a = await abrirPapelDoApp(c.id!);
      const pdfApp = await pdfDaPagina(a);
      await a.close();
      const r = await amb.app.inject({
        method: 'GET',
        url: `${API}/intranet/documentos/${c.id}/pdf`,
        ...comSessao(ts),
      });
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
