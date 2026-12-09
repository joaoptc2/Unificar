/**
 * Diferencial do motor de layouts: @unificar/documentos × Core\DocLayout
 * rodando de verdade — catálogos e contas (dims, fontsOf/sizesOf, slugs,
 * fontCss, editorConfig, contentCss, placeholders), Tokens::printPalette,
 * Branding::name, strip_tags, core_e e o renderHtml INTEIRO, texto contra
 * texto, numa matriz de layouts × capas × fontes × barra (§6.2).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import {
  configDoEditor,
  cssDeFontes,
  cssDoConteudo,
  dimensoes,
  escaparHtml,
  fontesDo,
  nomeDeFonteLimpo,
  renderizarPapel,
  sanitizarHtml,
  semTagsPhp,
  slugFonte,
  slugTamanho,
  stringCss,
  substituirVariaveis,
  tamanhosDo,
  type LayoutDocumento,
  type MetaPapel,
  type OpcoesPapel,
  type PaletaImpressao,
} from '@unificar/documentos';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { consultarPhp } from '../apoio/php';
import { RAIZ } from '../apoio/servidorPhp';
import { nomeDaMarca } from '../../src/nucleo/marca';
import { paletaDeImpressao } from '../../src/nucleo/documentos/paleta';
import { hojeBr } from '../../src/nucleo/documentos/pagina';
import { CORPUS_HTML } from './corpus/html';

/** Uma linha de intra_layouts como o PHP a lê (snake_case). */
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

const CABECALHO =
  '<div style="display:flex;align-items:center;gap:10px;border-bottom:2px solid #0d5c8f;padding-bottom:6px;">{{logo}}<div><strong style="font-size:14pt;color:#0d5c8f;">{{org}}</strong><br><span style="font-size:9pt;color:#555;">{{titulo}}</span></div></div>';
const RODAPE =
  '<div style="border-top:1px solid #ccc;padding-top:4px;font-size:8pt;color:#666;display:flex;justify-content:space-between;"><span>{{titulo}} — v{{versao}}</span><span>Atualizado em {{data}} por {{autor}}</span></div>';
const MODELO_CAPA =
  '<h1 class="ql-align-center">{{titulo}}</h1><p class="ql-align-center">{{subtitulo}}</p><p>{{codigo}} · {{setor}} · {{autor}} · {{data}} · v{{versao}} · {{org}}</p>{{logo}}';

const LAYOUTS: Record<string, LinhaPhp> = {
  fixo: linha({
    id: 11,
    header_html: CABECALHO,
    footer_html: RODAPE,
    header_height: 18,
    footer_height: 12,
    margin_top: 25,
  }),
  fluxo: linha({
    id: 12,
    header_html: CABECALHO,
    footer_html: RODAPE,
    page_size: 'A5',
    orientation: 'landscape',
  }),
  semCabecalho: linha({ id: 13, page_size: 'Letter', margin_left: 30 }),
  fundo: linha({
    id: 14,
    header_html: CABECALHO,
    header_height: 20,
    page_size: 'Oficio',
    orientation: 'landscape',
    background_path: 'uploads/layouts/background_0123456789abcdef.png',
  }),
  fundoCapa: linha({
    id: 15,
    cover_html: MODELO_CAPA,
    cover_background_path: 'uploads/layouts/cover_background_0123456789abcdef.jpg',
    background_path: 'uploads/layouts/background_fedcba9876543210.png',
    margin_top: 30,
    margin_bottom: 25,
  }),
  cssERestritas: linha({
    id: 16,
    page_size: 'A3',
    footer_html: RODAPE,
    footer_height: 10,
    custom_css:
      '.doc-content p { margin-bottom: 2mm; }\n@media print { .doc-content h1 { color: #003366; } }',
    fonts: '["Arial","Times New Roman","Courier New"]',
    font_sizes: '["10pt","10.5pt","12pt"]',
    default_font: 'Times New Roman',
    default_font_size: '10.5pt',
  }),
  logo: linha({
    id: 17,
    header_html: CABECALHO,
    header_height: 15,
    logo_path: 'uploads/layouts/logo_0123456789abcdef.webp',
    cover_html: MODELO_CAPA,
    kind: 'cover',
  }),
  tamanhoDesconhecido: linha({
    id: 18,
    page_size: 'B5',
    orientation: 'x',
    fonts: 'Arial, Verdana , ,Tahoma',
  }),
};

const CONTEUDO = sanitizarHtml(
  CORPUS_HTML.filter((c) => c.estavel)
    .map((c) => c.html)
    .join(''),
);

const CAPAS: Record<string, ((l: LinhaPhp) => { layout: LinhaPhp | null; html: string } | null) | null> = {
  nenhuma: null,
  layoutDeCapaComHtml: () => ({ layout: LAYOUTS.fundoCapa!, html: '<h1>Capa própria de {{titulo}}</h1>' }),
  htmlVazioUsaModelo: () => ({ layout: LAYOUTS.logo!, html: '' }),
  soHtml: () => ({ layout: null, html: '<p>Só o HTML da capa, {{autor}}</p>' }),
  semModeloEVazia: () => ({ layout: LAYOUTS.semCabecalho!, html: '   ' }),
};

const FONTES: Record<string, { font_family: string | null; font_size: string | null }> = {
  doDocumento: { font_family: 'Courier New', font_size: '14pt' },
  doLayout: { font_family: null, font_size: null },
  zeroCaiNoPadrao: { font_family: '0', font_size: '0' },
};

const META = {
  title: 'Procedimento <operacional> & "padrão"',
  author: "D'Ávila",
  date: '03/12/2026',
  version: 7,
};

let ambiente: AmbienteTeste;
let org: string;
let paleta: PaletaImpressao;

beforeAll(async () => {
  ambiente = await montarAmbiente();
  const [nome, pal] = consultarPhp<unknown>([{ tipo: 'brandingName' }, { tipo: 'printPalette' }]);
  org = nome as string;
  paleta = pal as PaletaImpressao;
});
afterAll(async () => {
  await ambiente.encerrar();
});

const urlDe = (c: string) => `/${c.replace(/^\/+/, '')}`; // core_url() com BASE_URL '' (CLI)

describe('catálogos e contas', () => {
  it('dims: todos os tamanhos × orientações, tamanho e orientação inválidos', () => {
    const pares = ['A4', 'A3', 'A5', 'Letter', 'Oficio', 'B5', '', 'a4'].flatMap((t) =>
      ['portrait', 'landscape', '', 'LANDSCAPE'].map((o) => [t, o]),
    );
    const [php] = consultarPhp<number[][]>([{ tipo: 'docDims', valores: pares }]);
    expect(pares.map(([t, o]) => dimensoes(t!, o!))).toEqual(php);
  });

  it('fontsOf/sizesOf: null, vazio, JSON, CSV, inválido, objeto, números', () => {
    const valores = [
      null,
      '',
      '   ',
      '[]',
      '["Arial","Verdana"]',
      '["Arial","","  ","Verdana"]',
      '[12, 10.5, true, false, null, "x"]',
      'Arial, Verdana , ,Tahoma',
      '["Arial",',
      '{"a":"Arial","b":"Tahoma"}',
      '"Arial"',
      '123',
      'null',
      '["a/b","ção"]',
      '[["x"]]',
    ];
    const [f, s] = consultarPhp<string[][]>([
      { tipo: 'docFontsOf', valores },
      { tipo: 'docSizesOf', valores },
    ]);
    expect(valores.map((v) => fontesDo(v === null ? null : ({ fonts: v } as LayoutDocumento)))).toEqual(f);
    expect(valores.map((v) => tamanhosDo(v === null ? null : ({ fontSizes: v } as LayoutDocumento)))).toEqual(
      s,
    );
  });

  it('fontSlug e sizeSlug', () => {
    const valores = [
      'Times New Roman',
      ' Arial ',
      'Trebuchet MS',
      'Ação Médica',
      '10.5pt',
      '12PT',
      '--a--',
      '',
      '@#$',
      'Segoe UI',
    ];
    const [php] = consultarPhp<[string, string][]>([{ tipo: 'docSlug', valores }]);
    expect(valores.map((v) => [slugFonte(v), slugTamanho(v)])).toEqual(php);
  });

  it('fontCss: padrões e nomes com aspas e barras', () => {
    const fontes = ['Arial', 'Times New Roman', "O'Neil", 'Back\\slash', 'Aspas "duplas"', 'Ação'];
    const tamanhos = ['8pt', '10.5pt', '12PT', '1.5em', 'x<y'];
    const [php] = consultarPhp<string>([{ tipo: 'docFontCss', fonts: fontes, sizes: tamanhos }]);
    expect(cssDeFontes(fontes, tamanhos)).toBe(php);
  });

  it('D4 corrigido no PHP: nome de fonte com </style>, nulo ou quebra de linha não sai cru, nos dois', () => {
    const perigosa = ["a'}</style><script>alert(1)</script>", 'b\n}body{display:none', 'c\u0000d\u007fe\\'];
    const [php, nomes] = consultarPhp<string | string[]>([
      { tipo: 'docFontCss', fonts: perigosa, sizes: [] },
      { tipo: 'docCssString', valores: perigosa },
    ]);
    const ts = cssDeFontes(perigosa, []);
    expect(ts).toBe(php);
    expect(perigosa.map(stringCss)).toEqual(nomes);
    expect(ts).not.toContain('<');
    expect(ts).not.toMatch(/'b\n/);
  });

  it('nome de fonte na gravação: só letras, números, espaço e hífen (DocLayout::cleanFontName)', () => {
    const valores = [
      ' Arial ',
      "x'}</style><script>alert(1)</script>",
      'Ação 2',
      'Fonte/Nova',
      'Open-Sans',
      '0',
      '  ',
      '日本語 フォント',
      'a\u00a0b',
      'Font\u200bX',
    ];
    const [php] = consultarPhp<string[]>([{ tipo: 'docCleanFontName', valores }]);
    expect(valores.map(nomeDeFonteLimpo)).toEqual(php);
  });

  it('editor do PHP (assets/core/doc-editor.js): o CSS das fontes usa o nome limpo como DocLayout::cleanFontName', () => {
    // Linha antiga (gravada antes do cleanFontName): o nome ia cru para o
    // <style> do editor, e "}" fechava a regra e acrescentava outras.
    const fontes = [
      'Arial',
      'Times New Roman',
      "x'}body{background:url(//terceiro.exemplo/a.png)}",
      'Ação 2',
    ];
    const estilos: string[] = [];
    const elemento = () => ({
      setAttribute() {},
      appendChild() {},
      style: { setProperty() {} },
      set textContent(v: string) {
        estilos.push(v);
      },
    });
    const documento = {
      head: { appendChild() {} },
      createElement: elemento,
      querySelector: (s: string) => (s.startsWith('style') ? null : { parentNode: { insertBefore() {} } }),
    };
    const Quill = Object.assign(
      function Quill() {
        throw new Error('para aqui: o CSS já foi montado');
      },
      { import: () => ({}), register() {} },
    );
    const janela: Record<string, unknown> = { Quill };
    const ctx = vm.createContext({ window: janela, document: documento, Quill });
    vm.runInContext(readFileSync(resolve(RAIZ, 'assets/core/doc-editor.js'), 'utf8'), ctx);
    const editor = janela.DocEditor as { init: (s: string, o: unknown) => unknown };
    expect(() => editor.init('#editor', { fonts: fontes, sizes: ['12pt'] })).toThrow('para aqui');
    const css = estilos.join('');
    const [php] = consultarPhp<string[]>([{ tipo: 'docCleanFontName', valores: fontes }]);
    for (const nome of php!) expect(css).toContain(`{font-family:'${nome}'}`);
    expect(css).not.toMatch(/terceiro\.exemplo\/|url\(|body\{/);
    expect(css).toContain(".ql-font-times-new-roman{font-family:'Times New Roman'}");
  });

  it('editorConfig: sem layout e cada tamanho/orientação', () => {
    const casos = [null, ...Object.values(LAYOUTS)];
    const php = consultarPhp<Record<string, unknown>>(
      casos.map((l) => ({ tipo: 'docEditorConfig', layout: l })),
    );
    const ts = casos.map((l) => {
      const c = configDoEditor(l ? paraTs(l) : null);
      return {
        fonts: c.fontes,
        sizes: c.tamanhos,
        defaultFont: c.fontePadrao,
        defaultSize: c.tamanhoPadrao,
        sheetWidth: c.larguraFolhaMm,
        marginLeft: c.margemEsquerdaMm,
        marginRight: c.margemDireitaMm,
      };
    });
    expect(ts).toEqual(php);
  });

  it('contentCss: texto inteiro', () => {
    const [php] = consultarPhp<string>([{ tipo: 'docContentCss' }]);
    expect(cssDoConteudo()).toBe(php);
  });

  it('placeholders: todas as chaves, ausentes, extra, HTML nos valores, chave dentro de valor, logo', () => {
    const casos: { html: string; layout: LinhaPhp; meta: MetaPapel }[] = [
      { html: CABECALHO + RODAPE + MODELO_CAPA, layout: LAYOUTS.logo!, meta: META },
      {
        html: '{{titulo}}|{{autor}}|{{versao}}|{{codigo}}|{{setor}}|{{subtitulo}}|{{data}}',
        layout: LAYOUTS.fixo!,
        meta: { date: 'x' },
      },
      {
        html: '{{{{titulo}}}} {{titulo}}{{titulo}} {{ titulo }} {{desconhecida}}',
        layout: LAYOUTS.fixo!,
        meta: { title: '{{autor}}', author: 'A' },
      },
      {
        html: '{{ramal}} {{titulo}} {{a}}',
        layout: LAYOUTS.fixo!,
        meta: { title: 'T', date: '1', extra: { ramal: '<b>123</b>', titulo: 'sobrescrito', a: 5 } },
      },
      { html: '{{logo}}', layout: linha({ logo_path: '/uploads/layouts/a b".png' }), meta: { date: '1' } },
      { html: '{{logo}}', layout: linha({ logo_path: '0' }), meta: { date: '1' } },
      { html: '{{versao}} {{data}}', layout: LAYOUTS.fixo!, meta: { version: 0 } },
    ];
    const php = consultarPhp<string>(casos.map((c) => ({ tipo: 'docPlaceholders', ...c })));
    const ts = casos.map((c) =>
      substituirVariaveis(c.html, paraTs(c.layout), c.meta, { org, urlDe, hoje: hojeBr() }),
    );
    expect(ts).toEqual(php);
  });

  it('strip_tags (a regra "a capa tem texto?") e core_e', () => {
    const valores = [
      ...CORPUS_HTML.map((c) => sanitizarHtml(c.html)),
      '<p title="a>b">x</p>',
      "<p title='a\"b'>y</p>",
      'a < b > c',
      '<!-- c -->d',
      '<!DOCTYPE html>e',
      '<?php echo 1; ?>f',
      '<?xml version="1.0"?>g',
      '<a <b>c</b>>d',
      'x\u0000y',
      '<p>&nbsp;</p>',
      '<',
      '<<>>',
      '"<b>"',
    ];
    const [st, e] = consultarPhp<string[]>([
      { tipo: 'stripTags', valores },
      { tipo: 'coreE', valores: [...valores, `&amp; ' " < >`] },
    ]);
    expect(valores.map(semTagsPhp)).toEqual(st);
    expect([...valores, `&amp; ' " < >`].map(escaparHtml)).toEqual(e);
  });
});

describe('Tokens::printPalette e Branding::name × banco', () => {
  const chaves = ['brand.primary', 'brand.font', 'brand.name', 'org_name'];
  async function definir(valores: Record<string, string | null>) {
    const { db } = ambiente.deps.banco;
    await db.execute(
      sql`DELETE FROM settings WHERE setting_key IN (${sql.join(
        chaves.map((c) => sql`${c}`),
        sql`, `,
      )})`,
    );
    for (const [k, v] of Object.entries(valores)) {
      if (v !== null)
        await db.execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})`);
    }
  }
  afterAll(async () => definir({}));

  it.each([
    [{}],
    [{ 'brand.primary': '#ABC' }],
    [{ 'brand.primary': 'vermelho', 'brand.font': 'georgia' }],
    [{ 'brand.primary': '#ffc107', 'brand.font': 'xyz' }],
    [{ 'brand.primary': '#111111', 'brand.name': 'Hospital Exemplo' }],
    [{ org_name: '  Organização  ' }],
  ])('%j', async (valores) => {
    await definir(valores);
    const [pal, nome] = consultarPhp<unknown>([{ tipo: 'printPalette' }, { tipo: 'brandingName' }]);
    const { db } = ambiente.deps.banco;
    expect(await paletaDeImpressao(db, null)).toEqual(pal);
    expect(await nomeDaMarca(db, ambiente.deps.config.APP_NAME, null)).toBe(nome);
  });
});

describe('renderHtml × renderizarPapel (texto inteiro)', () => {
  const casos: { nome: string; php: Record<string, unknown>; ts: OpcoesPapel }[] = [];
  for (const [nl, l] of Object.entries(LAYOUTS)) {
    for (const [nc, capa] of Object.entries(CAPAS)) {
      for (const [nf, f] of Object.entries(FONTES)) {
        for (const barra of [false, true]) {
          const c = capa ? capa(l) : null;
          const toolbar = barra
            ? '<strong>Título</strong><span class="spacer"></span><button>Imprimir</button>'
            : '';
          casos.push({
            nome: `${nl} × ${nc} × ${nf}${barra ? ' × barra/autoimpressão' : ''}`,
            php: {
              title: META.title,
              layout: l,
              content_html: CONTEUDO,
              meta: META,
              toolbar,
              autoprint: barra,
              cover: c,
              font_family: f.font_family,
              font_size: f.font_size,
            },
            ts: {
              titulo: META.title,
              layout: paraTs(l),
              conteudoHtml: CONTEUDO,
              meta: META,
              barra: toolbar,
              autoimpressao: barra,
              capa: c ? { layout: c.layout ? paraTs(c.layout) : null, html: c.html } : null,
              fonte: f.font_family,
              tamanho: f.font_size,
            },
          });
        }
      }
    }
  }

  it(`${casos.length} combinações: o mesmo HTML, byte a byte`, () => {
    const php = consultarPhp<string>(casos.map((c) => ({ tipo: 'docRenderHtml', opts: c.php })));
    const diferentes = casos
      .map((c, i) => ({
        nome: c.nome,
        ts: renderizarPapel(c.ts, { org, paleta, urlDe, hoje: '01/01/2000' }),
        php: php[i],
      }))
      .filter((r) => r.ts !== r.php);
    expect(diferentes.slice(0, 1)).toEqual([]);
  });

  it('com nonce: só o atributo nonce nos <style> e <script> muda', () => {
    const c = casos.find((x) => x.nome.includes('barra'))!;
    const sem = renderizarPapel(c.ts, { org, paleta, urlDe, hoje: '01/01/2000' });
    const com = renderizarPapel(c.ts, { org, paleta, urlDe, hoje: '01/01/2000', nonce: 'abc123' });
    expect(com.replace(/ nonce="abc123"/g, '')).toBe(sem);
    expect(com.match(/<style nonce="abc123">/g)).toHaveLength(1);
    expect(com.match(/<script nonce="abc123">/g)).toHaveLength(2);
  });

  it('D3 e D4 corrigidos no PHP: CSS adicional, extra_css e nomes de fonte maliciosos — o mesmo papel, sem nada cru', () => {
    const mau = linha({
      custom_css:
        '</style><script>alert(1)</script><style>.doc-content > p { margin: 0 } a{background:url(http://terceiro.exemplo/x.png)} @import "//terceiro.exemplo/a.css";',
      fonts: JSON.stringify(['Arial', "z'}</style><script>alert(5)</script>"]),
      default_font: "x'}</style><script>alert(2)</script>",
    });
    const extra = 'u\\rl(//terceiro.exemplo/y.png) </style><script>alert(6)</script>';
    const opts = { title: 't', layout: mau, content_html: '<p>x</p>', meta: { date: '1' }, extra_css: extra };
    const [php] = consultarPhp<string>([{ tipo: 'docRenderHtml', opts }]);
    const ts = renderizarPapel(
      { titulo: 't', layout: paraTs(mau), conteudoHtml: '<p>x</p>', meta: { date: '1' }, cssExtra: extra },
      { org, paleta, urlDe, hoje: '1' },
    );
    expect(ts).toBe(php);
    expect(php).not.toMatch(/<script>alert|<\/style><script|terceiro|@import/);
    expect(php).toContain('.doc-content > p { margin: 0 }');
  });

  it('D5 corrigido no PHP: cabeçalho, rodapé e modelo de capa maliciosos gravados por fora do formulário — o mesmo papel, sanitizado nos dois', () => {
    const mau = linha({
      header_html: '<img src=x onerror=alert(3)><script>alert(4)</script>{{titulo}}',
      header_height: 10,
      footer_html:
        '<a href="javascript:alert(7)" onclick="alert(8)">{{versao}}</a><iframe src="//terceiro.exemplo"></iframe>',
      footer_height: 8,
      cover_html: '<h1 onmouseover="alert(9)">{{titulo}}</h1><script>alert(10)</script>',
    });
    const casos: { php: Record<string, unknown>; ts: OpcoesPapel }[] = [
      {
        php: { title: 't', layout: mau, content_html: '<p>x</p>', meta: { title: 't', date: '1' } },
        ts: { titulo: 't', layout: paraTs(mau), conteudoHtml: '<p>x</p>', meta: { title: 't', date: '1' } },
      },
      {
        php: {
          title: 't',
          layout: linha({}),
          content_html: '<p>x</p>',
          meta: { title: 't', date: '1' },
          cover: { layout: mau, html: '' },
        },
        ts: {
          titulo: 't',
          layout: paraTs(linha({})),
          conteudoHtml: '<p>x</p>',
          meta: { title: 't', date: '1' },
          capa: { layout: paraTs(mau), html: '' },
        },
      },
    ];
    const php = consultarPhp<string>(casos.map((c) => ({ tipo: 'docRenderHtml', opts: c.php })));
    casos.forEach((c, i) => {
      const ts = renderizarPapel(c.ts, { org, paleta, urlDe, hoje: '1' });
      expect(ts).toBe(php[i]);
      expect(php[i]).not.toMatch(/<script>alert|onerror|onclick|onmouseover|javascript:|<iframe|terceiro/);
      expect(php[i]).toContain('<p>x</p>');
    });
    // O texto e os placeholders continuam: só o que o sanitizador tira sai.
    expect(php[0]).toMatch(/<img src="x">t|<img src="x" ?\/?>t/);
    expect(php[1]).toContain('<h1>t</h1>');
  });
});
