/**
 * O papel no Chromium de verdade, nos DOIS lados — o DocLayout::renderHtml do
 * PHP (pelo harness) e o renderizarPapel do porte —, medindo as caixas:
 *
 *  1. R68, a capa: a caixa do conteúdo da capa não se sobrepõe à do cabeçalho
 *     nem à do rodapé do layout de capa — na tela, na mídia de impressão e no
 *     PDF (page.pdf; as palavras pelo pdftotext -bbox). Com o layout semeado
 *     "Padrão A4 (retrato)" como capa (uso "both", cabeçalho de 18 mm), o
 *     título ficava embaixo do cabeçalho; e, no layout de capa degenerado
 *     (margens, cabeçalho e rodapé ocupando a folha), o título não some;
 *  2. pdf-05, faixa acima de ¼ da página: na 2ª e na 3ª folhas do PDF, o
 *     texto do corpo começa abaixo do cabeçalho fixo e termina acima do
 *     rodapé (antes subia por cima do cabeçalho, ou descia sob o rodapé);
 *  3. pdf-04, link ou token longo sem ponto de quebra: a moldura não alarga
 *     (na impressão, a tabela tem a largura da folha) e o fim das linhas
 *     comuns continua na folha — no conteúdo e no cabeçalho em fluxo.
 *
 * Os três falham com o código anterior às correções (nos dois lados: o porte
 * reproduzia o PHP). Dados fictícios.
 */
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  renderizarPapel,
  type LayoutDocumento,
  type OpcoesPapel,
  type PaletaImpressao,
} from '@unificar/documentos';
import { consultarPhp } from '../apoio/php';

type LinhaPhp = Record<string, string | number | null>;

function linha(extra: LinhaPhp): LinhaPhp {
  return {
    id: 1,
    name: 'Layout',
    kind: 'both',
    page_size: 'A4',
    orientation: 'portrait',
    margin_top: 20,
    margin_right: 15,
    margin_bottom: 20,
    margin_left: 15,
    header_html: null,
    footer_html: null,
    header_height: 0,
    footer_height: 0,
    cover_html: null,
    custom_css: null,
    fonts: null,
    font_sizes: null,
    default_font: null,
    default_font_size: null,
    logo_path: null,
    background_path: null,
    cover_background_path: null,
    ...extra,
  };
}

function paraTs(l: LinhaPhp): LayoutDocumento {
  const s = (k: string) => (l[k] === null || l[k] === undefined ? null : String(l[k]));
  return {
    id: Number(l.id),
    name: String(l.name),
    kind: s('kind'),
    pageSize: String(l.page_size),
    orientation: String(l.orientation),
    marginTop: Number(l.margin_top),
    marginRight: Number(l.margin_right),
    marginBottom: Number(l.margin_bottom),
    marginLeft: Number(l.margin_left),
    headerHtml: s('header_html'),
    footerHtml: s('footer_html'),
    headerHeight: Number(l.header_height),
    footerHeight: Number(l.footer_height),
    coverHtml: s('cover_html'),
    customCss: s('custom_css'),
    fonts: s('fonts'),
    fontSizes: s('font_sizes'),
    defaultFont: s('default_font'),
    defaultFontSize: s('default_font_size'),
    logoPath: s('logo_path'),
    backgroundPath: s('background_path'),
    coverBackgroundPath: s('cover_background_path'),
  };
}

/** O cabeçalho e o rodapé do layout semeado "Padrão A4 (retrato)" (sql/modules/intranet.sql). */
const CABECALHO_SEMEADO =
  '<div style="display:flex;align-items:center;gap:10px;border-bottom:2px solid #0d5c8f;padding-bottom:6px;">{{logo}}<div><strong style="font-size:14pt;color:#0d5c8f;">{{org}}</strong><br><span style="font-size:9pt;color:#555;">{{titulo}}</span></div></div>';
const RODAPE_SEMEADO =
  '<div style="border-top:1px solid #ccc;padding-top:4px;font-size:8pt;color:#666;display:flex;justify-content:space-between;"><span>{{titulo}} — v{{versao}}</span><span>Atualizado em {{data}} por {{autor}}</span></div>';
const SEMEADO = linha({
  id: 1,
  name: 'Padrão A4 (retrato)',
  margin_top: 25,
  margin_bottom: 20,
  header_html: CABECALHO_SEMEADO,
  footer_html: RODAPE_SEMEADO,
  header_height: 18,
  footer_height: 12,
});

interface Lado {
  lado: 'PHP' | 'app novo';
  html: string;
}

let navegador: Browser;
let pasta: string;
let org: string;
let paleta: PaletaImpressao;
const urlDe = (c: string) => `/${c.replace(/^\/+/, '')}`;

/** O mesmo papel pelos dois lados. */
function nosDoisLados(php: Record<string, unknown>, ts: OpcoesPapel): Lado[] {
  const [h] = consultarPhp<string>([{ tipo: 'docRenderHtml', opts: php }]);
  return [
    { lado: 'PHP', html: h! },
    { lado: 'app novo', html: renderizarPapel(ts, { org, paleta, urlDe, hoje: '01/12/2026' }) },
  ];
}

async function abrir(html: string): Promise<Page> {
  const page = await navegador.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  await page.route('**/*', (r) =>
    r.request().url() === 'http://papel.teste/'
      ? r.fulfill({ body: html, contentType: 'text/html; charset=utf-8' })
      : r.fulfill({ status: 404, body: '' }),
  );
  await page.goto('http://papel.teste/', { waitUntil: 'load' });
  await page.waitForTimeout(100); // o script do papel roda no load
  return page;
}

interface Caixa {
  topo: number;
  base: number;
}

/** Caixas da capa em mm, a partir do alto da folha da capa (código que roda no navegador). */
const MEDIR_CAPA = `(() => {
  const mm = (v) => v / (96 / 25.4);
  const folha = document.querySelector('.sheet-cover').getBoundingClientRect();
  const caixa = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { topo: mm(r.top - folha.top), base: mm(r.bottom - folha.top) }; };
  const conteudo = document.querySelector('.cover-content');
  const filhos = Array.from(conteudo.children).map(caixa);
  return {
    cabecalho: caixa(document.querySelector('.cover-header')),
    rodape: caixa(document.querySelector('.cover-footer')),
    conteudo: caixa(conteudo),
    texto: { topo: Math.min(...filhos.map((c) => c.topo)), base: Math.max(...filhos.map((c) => c.base)) },
  };
})()`;

interface Palavra {
  t: string;
  y0: number;
  y1: number;
  x1: number;
}

/** As palavras de uma página do PDF com as caixas em mm (pdftotext -bbox). */
async function palavras(pdf: Buffer, pagina: number): Promise<Palavra[]> {
  const arquivo = join(pasta, `p${Date.now()}${Math.random()}.pdf`);
  await writeFile(arquivo, pdf);
  const xml = execFileSync('pdftotext', ['-bbox', '-f', String(pagina), '-l', String(pagina), arquivo, '-'], {
    encoding: 'utf8',
  });
  const mm = (pt: string) => (Number(pt) * 25.4) / 72;
  return [
    ...xml.matchAll(
      /<word xMin="-?[\d.]+" yMin="(-?[\d.]+)" xMax="(-?[\d.]+)" yMax="(-?[\d.]+)">([^<]*)<\/word>/g,
    ),
  ].map((m) => ({ t: m[4]!, y0: mm(m[1]!), x1: mm(m[2]!), y1: mm(m[3]!) }));
}

const pdfDe = async (page: Page) =>
  Buffer.from(await page.pdf({ preferCSSPageSize: true, printBackground: true }));

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'unificar-papel-chromium-'));
  const [nome, pal] = consultarPhp<unknown>([{ tipo: 'brandingName' }, { tipo: 'printPalette' }]);
  org = nome as string;
  paleta = pal as PaletaImpressao;
  navegador = await chromium.launch({ chromiumSandbox: false });
}, 60_000);

afterAll(async () => {
  await navegador?.close();
  await rm(pasta, { recursive: true, force: true });
});

describe('R68: a caixa do conteúdo da capa não se sobrepõe à do cabeçalho nem à do rodapé', () => {
  const META = { title: 'TITULODOC', author: 'Pessoa Fictícia', date: '01/12/2026', version: 3 };
  const CAPA = '<h1 class="ql-align-center">MARCACAPA</h1><p>LINHACAPA de subtítulo</p>';
  const capas: Record<string, LinhaPhp> = {
    'layout semeado "Padrão A4 (retrato)"': SEMEADO,
    'cabeçalho em fluxo (altura 0) de três linhas': linha({
      id: 2,
      margin_top: 15,
      header_html: '<p>Linha 1 do cabeçalho</p><p>Linha 2 do cabeçalho</p><p>Linha 3, {{titulo}}</p>',
      header_height: 0,
    }),
    'só rodapé fixo, alto': linha({
      id: 3,
      margin_bottom: 10,
      footer_html: RODAPE_SEMEADO,
      footer_height: 30,
    }),
    'cabeçalho alto e rodapé em fluxo': linha({
      id: 4,
      margin_top: 10,
      header_html: CABECALHO_SEMEADO,
      header_height: 45,
      footer_html: '<p>{{titulo}} — rodapé em fluxo</p><p>segunda linha do rodapé</p>',
      footer_height: 0,
    }),
  };

  for (const [nome, lc] of Object.entries(capas)) {
    it(`${nome}: tela, impressão e PDF, nos dois lados`, async () => {
      const lados = nosDoisLados(
        {
          title: META.title,
          layout: linha({ id: 9 }),
          content_html: '<p>Corpo do documento.</p>',
          meta: META,
          cover: { layout: lc, html: CAPA },
        },
        {
          titulo: META.title,
          layout: paraTs(linha({ id: 9 })),
          conteudoHtml: '<p>Corpo do documento.</p>',
          meta: META,
          capa: { layout: paraTs(lc), html: CAPA },
        },
      );
      expect(lados[1]!.html).toBe(lados[0]!.html);
      const gap = 4;
      for (const { lado, html } of lados) {
        const page = await abrir(html);
        for (const midia of ['screen', 'print'] as const) {
          await page.emulateMedia({ media: midia });
          const c = await page.evaluate<Record<string, Caixa | null>>(MEDIR_CAPA);
          const onde = `${lado}, ${nome}, ${midia}`;
          if (c.cabecalho) {
            // o conteúdo começa depois do cabeçalho mais o respiro das folhas do corpo
            expect(c.conteudo!.topo, onde).toBeGreaterThanOrEqual(c.cabecalho.base + gap - 0.05);
            expect(c.texto!.topo, onde).toBeGreaterThanOrEqual(c.cabecalho.base);
          }
          if (c.rodape) {
            expect(c.conteudo!.base, onde).toBeLessThanOrEqual(c.rodape.topo - gap + 0.05);
            expect(c.texto!.base, onde).toBeLessThanOrEqual(c.rodape.topo);
          }
          if (Number(lc.header_height) > 0)
            expect(c.cabecalho!.base - c.cabecalho!.topo, onde).toBeCloseTo(Number(lc.header_height), 1);
        }
        // PDF: na 1ª página (a capa), o título da capa fica entre o texto do cabeçalho e o do rodapé
        const pagina1 = await palavras(await pdfDe(page), 1);
        const marca = pagina1.find((p) => p.t === 'MARCACAPA')!;
        const linhaCapa = pagina1.find((p) => p.t === 'LINHACAPA')!;
        expect(marca, `${lado}: título da capa no PDF`).toBeDefined();
        const titulos = pagina1.filter((p) => p.t === 'TITULODOC' || p.t === 'Linha' || p.t === 'segunda');
        const doCabecalho = titulos.filter((p) => p.y1 < 150);
        const doRodape = titulos.filter((p) => p.y0 > 150);
        if (doCabecalho.length)
          expect(marca.y0, `${lado}: PDF, cabeçalho`).toBeGreaterThan(
            Math.max(...doCabecalho.map((p) => p.y1)),
          );
        if (doRodape.length)
          expect(linhaCapa.y1, `${lado}: PDF, rodapé`).toBeLessThan(Math.min(...doRodape.map((p) => p.y0)));
        await page.close();
      }
    }, 60_000);
  }
});

describe('R68, layout de capa degenerado: o título da capa não some e o rodapé fica na margem', () => {
  // Margens + cabeçalho + rodapé fixos que ocupam a folha (dentro dos limites
  // do formulário: margens até 60 mm, alturas até 80 mm). Com o conteúdo
  // ENTRE o cabeçalho e o rodapé, a caixa dele ficava com altura 0 — o título
  // da capa sumia — e o rodapé passava da margem inferior; nesse layout a capa
  // fica como antes da correção do R68 (o título por baixo do cabeçalho).
  const META = { title: 'TITULODOC', author: 'Pessoa Fictícia', date: '01/12/2026', version: 3 };
  const CAPA = '<h1>CAPATITULO</h1>';
  const fixos = { header_html: '<p>CABCAPA</p>', footer_html: '<p>RODCAPA</p>' };
  const casos: Record<string, { pagina: LinhaPhp; capa: LinhaPhp; h: number }> = {
    'A4 paisagem, margens 40/40, cabeçalho de 70 mm e rodapé de 60 mm': {
      pagina: linha({ id: 31, orientation: 'landscape' }),
      capa: linha({ id: 32, orientation: 'landscape', margin_top: 40, margin_bottom: 40, header_height: 70, footer_height: 60, ...fixos }),
      h: 210,
    },
    'A5, margens 60/60, cabeçalho e rodapé de 80 mm': {
      pagina: linha({ id: 33, page_size: 'A5' }),
      capa: linha({ id: 34, page_size: 'A5', margin_top: 60, margin_bottom: 60, header_height: 80, footer_height: 80, ...fixos }),
      h: 210,
    },
  }; // prettier-ignore

  for (const [nome, c] of Object.entries(casos)) {
    it(`${nome}: tela, impressão e PDF, nos dois lados`, async () => {
      const lados = nosDoisLados(
        { title: META.title, layout: c.pagina, content_html: '<p>Corpo.</p>', meta: META, cover: { layout: c.capa, html: CAPA } },
        { titulo: META.title, layout: paraTs(c.pagina), conteudoHtml: '<p>Corpo.</p>', meta: META, capa: { layout: paraTs(c.capa), html: CAPA } },
      ); // prettier-ignore
      expect(lados[1]!.html).toBe(lados[0]!.html);
      const pe = c.h - Number(c.capa.margin_bottom); // onde começa a margem inferior
      for (const { lado, html } of lados) {
        const page = await abrir(html);
        for (const midia of ['screen', 'print'] as const) {
          await page.emulateMedia({ media: midia });
          const m = await page.evaluate<Record<string, Caixa>>(MEDIR_CAPA);
          const onde = `${lado}, ${nome}, ${midia}`;
          // a caixa do conteúdo tem altura e o título cabe nela (antes: altura 0, título cortado)
          expect(m.conteudo!.base - m.conteudo!.topo, onde).toBeGreaterThan(20);
          expect(m.texto!.base, onde).toBeLessThanOrEqual(m.conteudo!.base);
          // o rodapé termina na margem inferior (antes passava dela, ou da folha)
          expect(m.rodape!.base, onde).toBeLessThanOrEqual(pe + 0.05);
        }
        const pagina1 = await palavras(await pdfDe(page), 1);
        const titulo = pagina1.find((p) => p.t === 'CAPATITULO');
        expect(titulo, `${lado}: título da capa no PDF`).toBeDefined();
        const rodape = pagina1.filter((p) => p.t === 'RODCAPA');
        expect(rodape.length, `${lado}: rodapé da capa no PDF`).toBe(1);
        expect(rodape[0]!.y1, `${lado}: rodapé do PDF acima da margem inferior`).toBeLessThanOrEqual(
          pe + 0.5,
        );
        await page.close();
      }
    }, 60_000);
  }
});

describe('pdf-05: faixa acima de ¼ da página — na 2ª e na 3ª folhas o corpo fica entre o cabeçalho e o rodapé', () => {
  const corpo = Array.from(
    { length: 90 },
    (_, i) => `<p>CORPO${i + 1} texto corrido para encher as folhas com linhas de tamanho conhecido.</p>`,
  ).join('');
  const faixas: Record<string, { l: LinhaPhp; topoMm: number; baseMm: number }> = {
    // A4: ¼ = 74,25 mm. Cabeçalho fixo de 40 mm a 40 mm do alto: 40 + 40 + 4 = 84
    'cabeçalho (40 + 40 + 4 = 84 mm)': {
      l: linha({
        id: 11,
        margin_top: 40,
        header_html: '<p style="margin:0">CABECALHOX linha do cabeçalho</p>',
        header_height: 40,
        footer_html: '<p style="margin:0">RODAPEX linha do rodapé</p>',
        footer_height: 10,
      }),
      topoMm: 80,
      baseMm: 297 - 30,
    },
    'rodapé (40 + 40 + 4 = 84 mm)': {
      l: linha({
        id: 12,
        header_html: '<p style="margin:0">CABECALHOX linha do cabeçalho</p>',
        header_height: 10,
        margin_bottom: 40,
        footer_html: '<p style="margin:0">RODAPEX linha do rodapé</p>',
        footer_height: 40,
      }),
      topoMm: 30,
      baseMm: 297 - 80,
    },
  };
  for (const [nome, f] of Object.entries(faixas)) {
    it(`${nome}: nos dois lados, as caixas das palavras do corpo nas folhas 2 e 3`, async () => {
      const meta = { title: 't', date: '01/12/2026' };
      const lados = nosDoisLados(
        { title: 't', layout: f.l, content_html: corpo, meta },
        { titulo: 't', layout: paraTs(f.l), conteudoHtml: corpo, meta },
      );
      expect(lados[1]!.html).toBe(lados[0]!.html);
      const porLado: string[] = [];
      for (const { lado, html } of lados) {
        const page = await abrir(html);
        const pdf = await pdfDe(page);
        await page.close();
        for (const n of [2, 3]) {
          const ps = await palavras(pdf, n);
          const doCorpo = ps.filter((p) => /^CORPO\d+$/.test(p.t));
          const cab = ps.find((p) => p.t === 'CABECALHOX')!;
          const rod = ps.find((p) => p.t === 'RODAPEX')!;
          const onde = `${lado}, ${nome}, folha ${n}`;
          expect(doCorpo.length, onde).toBeGreaterThan(5);
          const topo = Math.min(...doCorpo.map((p) => p.y0));
          const base = Math.max(...doCorpo.map((p) => p.y1));
          // abaixo da caixa do cabeçalho (margem + altura) e do texto dele; acima da caixa do rodapé
          expect(topo, onde).toBeGreaterThan(f.topoMm);
          expect(topo, onde).toBeGreaterThan(cab.y1);
          expect(base, onde).toBeLessThan(f.baseMm);
          expect(base, onde).toBeLessThan(rod.y0);
          porLado.push(`${n}:${doCorpo[0]!.t}-${doCorpo.at(-1)!.t}`);
        }
      }
      // as mesmas palavras nas mesmas folhas nos dois lados
      expect(porLado.slice(2)).toEqual(porLado.slice(0, 2));
    }, 60_000);
  }
});

describe('pdf-04: link ou token longo não alarga a moldura nem corta as linhas à direita', () => {
  const comum = (marca: string) =>
    `<p>Texto corrido de um parágrafo comum, com palavras de tamanho normal, conforme o protocolo institucional vigente e as orientações da comissão ${marca}</p>`;
  const token = 'Q'.repeat(200);
  const casos: Record<string, { l: LinhaPhp; titulo: string; conteudo: string }> = {
    'no conteúdo': {
      l: linha({ id: 21 }),
      titulo: 't',
      conteudo: `${comum('ALFAFIM')}<p>Protocolo: https://sei.exemplo.gov.br/sei/controlador.php?id=${token}</p>${comum('BETAFIM')}`,
    },
    'no título, dentro do cabeçalho em fluxo': {
      l: linha({ id: 22, header_html: '<p>Documento {{titulo}}</p>', header_height: 0 }),
      titulo: `TITULO${'X'.repeat(150)}`,
      conteudo: `${comum('ALFAFIM')}${comum('BETAFIM')}`,
    },
  };
  for (const [nome, c] of Object.entries(casos)) {
    it(`${nome}: nos dois lados, na impressão e no PDF`, async () => {
      const meta = { title: c.titulo, date: '01/12/2026' };
      const lados = nosDoisLados(
        { title: c.titulo, layout: c.l, content_html: c.conteudo, meta },
        { titulo: c.titulo, layout: paraTs(c.l), conteudoHtml: c.conteudo, meta },
      );
      expect(lados[1]!.html).toBe(lados[0]!.html);
      for (const { lado, html } of lados) {
        const page = await abrir(html);
        await page.emulateMedia({ media: 'print' });
        const larguras = await page.evaluate<[number, number]>(
          `(() => [document.querySelector('.doc-table').getBoundingClientRect().width, document.querySelector('.sheet-body').getBoundingClientRect().width])()`,
        );
        expect(larguras[0], `${lado}: moldura × folha (px)`).toBeLessThanOrEqual(larguras[1] + 0.5);
        const ps = await palavras(await pdfDe(page), 1);
        const texto = ps.map((p) => p.t).join(' ');
        expect(texto, lado).toContain('ALFAFIM');
        expect(texto, lado).toContain('BETAFIM');
        if (nome === 'no conteúdo') expect(texto.replace(/[^Q]/g, '').length, lado).toBe(200);
        // Nenhuma palavra passa da margem direita (210 − 15 mm). Antes, a moldura alargada
        // levava as linhas comuns até ~205 mm e o token para fora da folha (o pdftotext
        // ainda lê o texto que ficou fora da página, por isso a conferência é pela caixa).
        const direita = Math.max(...ps.map((p) => p.x1));
        expect(direita, `${lado}: fim da palavra mais à direita (mm)`).toBeLessThanOrEqual(210 - 15 + 0.5);
        await page.close();
      }
    }, 60_000);
  }
});
