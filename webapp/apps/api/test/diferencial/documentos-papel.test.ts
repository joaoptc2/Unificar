/**
 * Diferencial do motor de layouts: @unificar/documentos × Core\DocLayout
 * rodando de verdade — catálogos e contas (dims, fontsOf/sizesOf, slugs,
 * fontCss, editorConfig, contentCss, placeholders), Tokens::printPalette,
 * Branding::name, strip_tags, core_e e o renderHtml INTEIRO, texto contra
 * texto, numa matriz de layouts × capas × fontes × barra (§6.2) — e a
 * consulta de produção sql/consultas/papel-producao.sql no mariadb de verdade.
 */
import { execFileSync } from 'node:child_process';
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
  refiltrarAtributos,
  renderizarPapel,
  sanitizarHtml,
  semTagsPhp,
  slugFonte,
  slugTamanho,
  stringCss,
  substituirVariaveis,
  tamanhosDo,
  variavelDentroDeTag,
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

describe('R68 corrigido nos dois lados: o conteúdo da capa entre o cabeçalho e o rodapé do layout de capa', () => {
  // O layout semeado "Padrão A4 (retrato)" (sql/modules/intranet.sql): uso
  // "both" — aparece na lista de capas —, cabeçalho de 18 mm e rodapé de 12 mm.
  const semeado = linha({
    id: 21,
    margin_top: 25,
    margin_bottom: 20,
    header_html: CABECALHO,
    footer_html: RODAPE,
    header_height: 18,
    footer_height: 12,
  });
  const capas: Record<string, LinhaPhp> = {
    semCabecalhoNemRodape: linha({ id: 22, cover_html: MODELO_CAPA }),
    cabecalhoFixo: linha({ id: 23, header_html: CABECALHO, header_height: 18, cover_html: MODELO_CAPA }),
    cabecalhoEmFluxo: linha({ id: 24, header_html: CABECALHO, header_height: 0, cover_html: MODELO_CAPA }),
    rodapeFixo: linha({ id: 25, footer_html: RODAPE, footer_height: 12, cover_html: MODELO_CAPA }),
    rodapeEmFluxo: linha({ id: 26, footer_html: RODAPE, footer_height: 0, cover_html: MODELO_CAPA }),
    osDoisSemeado: semeado,
    alturasDiferentes: linha({
      id: 27,
      page_size: 'A5',
      margin_top: 10,
      margin_right: 5,
      margin_bottom: 35,
      margin_left: 25,
      header_html: CABECALHO,
      header_height: 40,
      footer_html: RODAPE,
      footer_height: 6,
      cover_html: MODELO_CAPA,
    }),
    alturaSemTexto: linha({ id: 28, header_html: '', header_height: 30, cover_html: MODELO_CAPA }),
  };
  const casos = Object.entries(capas).flatMap(([nome, lc]) => [
    { nome: `${nome} × modelo`, capa: { layout: lc, html: '' } },
    { nome: `${nome} × HTML próprio`, capa: { layout: lc, html: '<h1>{{titulo}}</h1><p>Capa própria</p>' } },
  ]);
  const papelPhp = (capa: { layout: LinhaPhp; html: string }) => ({
    title: META.title,
    layout: LAYOUTS.fixo,
    content_html: '<p>corpo</p>',
    meta: META,
    cover: capa,
  });
  const papelTs = (capa: { layout: LinhaPhp; html: string }) =>
    renderizarPapel(
      {
        titulo: META.title,
        layout: paraTs(LAYOUTS.fixo!),
        conteudoHtml: '<p>corpo</p>',
        meta: META,
        capa: { layout: paraTs(capa.layout), html: capa.html },
      },
      { org, paleta, urlDe, hoje: '01/01/2000' },
    );

  it(`${casos.length} capas (sem cabeçalho/rodapé, com cabeçalho fixo e em fluxo, com rodapé, com os dois, alturas diferentes): o mesmo HTML`, () => {
    const php = consultarPhp<string>(casos.map((c) => ({ tipo: 'docRenderHtml', opts: papelPhp(c.capa) })));
    const diferentes = casos.filter((c, i) => papelTs(c.capa) !== php[i]).map((c) => c.nome);
    expect(diferentes).toEqual([]);
    // a regra antiga (cabeçalho e conteúdo absolutos na margem superior) sumiu dos dois
    for (const h of php) expect(h).not.toMatch(/\.cover-content \{ position: absolute; top:/);
  });

  it('a mesma conta das folhas do corpo: margem + cabeçalho + 4 mm até o conteúdo; conteúdo + 4 mm + rodapé + margem até o pé', () => {
    const [semeadoPhp, fluxoPhp, nadaPhp, variadoPhp] = consultarPhp<string>(
      [
        capas.osDoisSemeado!,
        capas.cabecalhoEmFluxo!,
        capas.semCabecalhoNemRodape!,
        capas.alturasDiferentes!,
      ].map((l) => ({ tipo: 'docRenderHtml', opts: papelPhp({ layout: l, html: '<h1>T</h1>' }) })),
    );
    // folha da capa com as margens do layout de capa, e as caixas fixas de 18 e 12 mm (como os fixos do corpo)
    expect(semeadoPhp).toContain(
      '.sheet-cover { display: flex; flex-direction: column; padding: 25mm 15mm 20mm 15mm; }',
    );
    expect(semeadoPhp).toContain(
      '.cover-header { flex: none; margin-bottom: 4mm; height: 18mm; overflow: hidden; }',
    );
    expect(semeadoPhp).toContain(
      '.cover-footer { flex: none; margin-top: 4mm; height: 12mm; overflow: hidden; }',
    );
    expect(semeadoPhp).toContain('.cover-content { flex: 1 1 auto; min-height: 0; overflow: hidden; }');
    // em fluxo (altura 0): a altura do próprio cabeçalho, mais o mesmo respiro
    expect(fluxoPhp).toContain('.cover-header { flex: none; margin-bottom: 4mm; }');
    // sem cabeçalho nem rodapé: o elemento nem existe, o conteúdo vai de margem a margem
    expect(nadaPhp).not.toContain('<div class="cover-header">');
    expect(nadaPhp).not.toContain('<div class="cover-footer">');
    expect(variadoPhp).toContain('padding: 10mm 5mm 35mm 25mm;');
    expect(variadoPhp).toContain('margin-bottom: 4mm; height: 40mm; overflow: hidden;');
    expect(variadoPhp).toContain('margin-top: 4mm; height: 6mm; overflow: hidden;');
  });

  it('layout de capa degenerado (sobram menos de 40 mm para o conteúdo, a conta do corpo): a capa fica como antes, nos dois', () => {
    // A folha da capa tem a altura da página do DOCUMENTO; as margens e o
    // cabeçalho/rodapé fixos são os do layout de capa. Entre os dois, a caixa
    // do conteúdo ficava com altura 0 e o título da capa sumia.
    const paisagem = linha({ id: 29, orientation: 'landscape' });
    const deg = (extra: LinhaPhp) =>
      linha({ id: 30, header_html: CABECALHO, footer_html: RODAPE, cover_html: MODELO_CAPA, ...extra });
    const casos: { nome: string; pagina: LinhaPhp; capa: LinhaPhp; degenerado: boolean }[] = [
      // A4 retrato (297): 297 − (60 + 64 + 4) − (60 + 64 + 4) − 2 = 39 mm
      { nome: 'A4, 39 mm', pagina: LAYOUTS.fixo!, capa: deg({ margin_top: 60, margin_bottom: 60, header_height: 64, footer_height: 64 }), degenerado: true },
      // ... e 40 mm: o limite continua com o conteúdo entre o cabeçalho e o rodapé
      { nome: 'A4, 40 mm', pagina: LAYOUTS.fixo!, capa: deg({ margin_top: 60, margin_bottom: 60, header_height: 64, footer_height: 63 }), degenerado: false },
      // documento em A4 paisagem (210): margens 40/40, cabeçalho 70 e rodapé 60 (dentro dos limites do formulário)
      { nome: 'A4 paisagem', pagina: paisagem, capa: deg({ orientation: 'landscape', margin_top: 40, margin_bottom: 40, header_height: 70, footer_height: 60 }), degenerado: true },
      // o mesmo layout de capa num documento em A4 retrato: cabe (297 − 114 − 104 − 2 = 77 mm)
      { nome: 'A4 paisagem como capa de documento retrato', pagina: LAYOUTS.fixo!, capa: deg({ orientation: 'landscape', margin_top: 40, margin_bottom: 40, header_height: 70, footer_height: 60 }), degenerado: false },
      // altura sem texto não conta (o elemento nem existe), como nas folhas do corpo
      { nome: 'cabeçalho de 80 mm sem texto', pagina: LAYOUTS.fixo!, capa: deg({ margin_top: 60, margin_bottom: 60, header_html: '', header_height: 80, footer_height: 64 }), degenerado: false },
      // cabeçalho em fluxo (altura 0) não entra na conta (a altura dele só se sabe no navegador)
      { nome: 'em fluxo', pagina: LAYOUTS.fixo!, capa: deg({ margin_top: 60, margin_bottom: 60, header_height: 0, footer_height: 80 }), degenerado: false },
    ]; // prettier-ignore
    const opts = (c: (typeof casos)[number], html: string) => ({
      php: { title: META.title, layout: c.pagina, content_html: '<p>corpo</p>', meta: META, cover: { layout: c.capa, html } },
      ts: renderizarPapel(
        { titulo: META.title, layout: paraTs(c.pagina), conteudoHtml: '<p>corpo</p>', meta: META, capa: { layout: paraTs(c.capa), html } },
        { org, paleta, urlDe, hoje: '01/01/2000' },
      ),
    }); // prettier-ignore
    const todos = casos.flatMap((c) => ['', '<h1>{{titulo}}</h1>'].map((html) => ({ c, ...opts(c, html) })));
    const php = consultarPhp<string>(todos.map((t) => ({ tipo: 'docRenderHtml', opts: t.php })));
    expect(todos.filter((t, i) => t.ts !== php[i]).map((t) => t.c.nome)).toEqual([]);
    todos.forEach(({ c }, i) => {
      const h = php[i]!;
      const m = c.capa;
      if (c.degenerado) {
        expect(h, c.nome).toContain('/* Capa de layout degenerado:');
        expect(h, c.nome).toContain(
          `.cover-content { position: absolute; top: ${m.margin_top}mm; bottom: ${m.margin_bottom}mm; left: 15mm; right: 15mm; overflow: hidden; }`,
        );
        expect(h, c.nome).not.toContain('.sheet-cover { display: flex;');
      } else {
        expect(h, c.nome).not.toContain('Capa de layout degenerado');
        expect(h, c.nome).toContain('.cover-content { flex: 1 1 auto; min-height: 0; overflow: hidden; }');
      }
    });
  });
});

describe('pdf-05 corrigido nos dois lados: faixa acima de ¼ da página vai para o padding clonado da célula', () => {
  const faixas: Record<string, LinhaPhp> = {
    // A4 retrato: ¼ = 74,25 mm
    cabeA4: linha({ id: 31, margin_top: 25, header_html: CABECALHO, header_height: 45 }), // 74: o Chromium repete
    topoA4: linha({ id: 32, margin_top: 25, header_html: CABECALHO, header_height: 50 }), // 79
    baseA4: linha({ id: 33, margin_bottom: 30, footer_html: RODAPE, footer_height: 45 }), // 79
    osDoisA5Paisagem: linha({
      id: 34,
      page_size: 'A5',
      orientation: 'landscape',
      margin_top: 20,
      margin_bottom: 20,
      header_html: CABECALHO,
      header_height: 15,
      footer_html: RODAPE,
      footer_height: 15,
    }), // 39 e 39 > 37; corpo 148 − 78 − 2 = 68
    exatoA3: linha({ id: 35, page_size: 'A3', margin_top: 25, header_html: CABECALHO, header_height: 76 }), // 105 = 420/4: repete
    soMargem: linha({ id: 36, orientation: 'landscape', margin_top: 60 }), // 60 > 52,5, sem cabeçalho
    degenerado: linha({
      id: 37,
      page_size: 'A5',
      orientation: 'landscape',
      margin_top: 60,
      header_html: CABECALHO,
      header_height: 80,
    }), // corpo 148 − 144 − 20 − 2 < 40: fica como antes (e o cadastro do app novo avisa)
    alturaSemTexto: linha({ id: 38, margin_top: 25, header_html: '', header_height: 70 }), // não repete: só a margem
  };
  const papel = (l: LinhaPhp) => ({
    php: { title: 't', layout: l, content_html: CONTEUDO, meta: META },
    ts: renderizarPapel(
      { titulo: 't', layout: paraTs(l), conteudoHtml: CONTEUDO, meta: META },
      { org, paleta, urlDe, hoje: '01/01/2000' },
    ),
  });
  /** A regra da faixa no @media print (vazia quando não há). */
  const regra = (h: string) =>
    /\/\* Faixa \(margem[\s\S]*?box-decoration-break: clone; \}/.exec(h)?.[0] ?? '';

  it(`${Object.keys(faixas).length} layouts: o mesmo HTML nos dois; a faixa só sai do espaçador acima de ¼`, () => {
    const nomes = Object.keys(faixas);
    const casos = Object.values(faixas).map(papel);
    const php = consultarPhp<string>(casos.map((c) => ({ tipo: 'docRenderHtml', opts: c.php })));
    expect(nomes.filter((_, i) => casos[i]!.ts !== php[i])).toEqual([]);
    const r = Object.fromEntries(nomes.map((n, i) => [n, regra(php[i]!)]));
    for (const n of ['cabeA4', 'exatoA3', 'degenerado', 'alturaSemTexto']) expect(r[n], n).toBe('');
    expect(r.topoA4).toContain('.doc-space-top { height: 0mm; }');
    expect(r.topoA4).toContain('.doc-space-bottom { height: 20mm; }');
    expect(r.topoA4).toContain('td.doc-cell { padding-top: 79mm; padding-bottom: 0mm;');
    expect(r.baseA4).toContain('.doc-space-top { height: 20mm; }');
    expect(r.baseA4).toContain('padding-top: 0mm; padding-bottom: 79mm;');
    expect(r.osDoisA5Paisagem).toContain('padding-top: 39mm; padding-bottom: 39mm;');
    expect(r.soMargem).toContain('padding-top: 60mm; padding-bottom: 0mm;');
    // só na impressão: a tela (folha contínua e folhas paginadas) continua com o espaçador inteiro
    const topo = php[nomes.indexOf('topoA4')]!;
    expect(topo).toContain('    .doc-space-top { height: 79mm; }\n');
    expect(topo.indexOf(r.topoA4!)).toBeGreaterThan(topo.indexOf('@media print {'));
  });
});

describe('pdf-04 corrigido nos dois lados: link ou token longo quebra em qualquer ponto', () => {
  it('overflow-wrap: anywhere no conteúdo e nos cabeçalhos/rodapés, o mesmo texto nos dois', () => {
    const [css, pagina] = consultarPhp<string>([
      { tipo: 'docContentCss' },
      {
        tipo: 'docRenderHtml',
        opts: { title: 't', layout: LAYOUTS.fluxo, content_html: '<p>x</p>', meta: META },
      },
    ]);
    expect(css).toContain('.doc-content { word-wrap: break-word; overflow-wrap: anywhere; tab-size: 4;');
    expect(pagina).toContain(
      '.doc-hf, .doc-screen-pages .doc-page-head, .doc-screen-pages .doc-page-foot, .cover-header, .cover-footer { overflow-wrap: anywhere; }',
    );
    expect(cssDoConteudo()).toBe(css);
  });
});

describe('D24 corrigido no PHP: variável do layout dentro de atributo é conferida de novo, nos dois lados', () => {
  const [dom] = consultarPhp<string>([{ tipo: 'htmlDom' }]);

  it('HtmlSanitizer::recheck × refiltrarAtributos e placeholderInTag × variavelDentroDeTag, caso a caso', () => {
    const substituidos = [
      '<p><a href="javascript:alert(document.domain)//">abrir</a></p>',
      '<p><a href=" JaVaScRiPt:alert(1)">x</a> fim</p>',
      '<p><span style="background:url(//terceiro.exemplo/x.png)">Org</span></p>',
      '<div style="color: red; background-image: image-set(\'https://terceiro.exemplo/x.png\' 1x)">a</div>',
      '<p><img src="background:url(//terceiro.exemplo/x)" alt="t"></p>',
      '<p><a href="Relatório d&#039;água &amp; cia">Relatório d&#039;água &amp; cia</a></p>',
      '<p class="ok &quot;x">a</p>',
      '<p title="javascript:alert(1)">t</p>',
      '<p><span style="x:url(a)">Ação&nbsp;é</span> fim</p>',
      '<h1 class="ql-align-center">Título</h1><p>{{titulo}} sem variável no atributo</p>',
      '',
      '   ',
    ];
    const deteccao = [
      '<p>{{titulo}}</p>',
      '<a href="{{titulo}}">x</a>',
      '<p title="a>b">{{x}}</p>',
      '<p title="a>b{{x}}">y</p>',
      '<p>a &lt;b {{x}}</p>',
      '<p>sem variável</p>',
      '',
      '<img alt="{{titulo}}">',
      '<p><span style="{{autor}}">{{org}}</span></p>',
      '<p>{</p><p>{x}</p>',
    ];
    const [re, det] = consultarPhp<(string | boolean)[]>([
      { tipo: 'htmlRecheck', valores: substituidos },
      { tipo: 'htmlPlaceholderInTag', valores: deteccao },
    ]);
    // O serializador do libxml (PHP 8.3, só o ambiente local) escreve o U+00A0
    // cru; o do PHP 8.4 (produção) escreve &nbsp;, como o porte (§6.7).
    const doPhp = (re as string[]).map((h) => (dom === 'libxml' ? h.replace(/\u00a0/g, '&nbsp;') : h));
    expect(substituidos.map(refiltrarAtributos)).toEqual(doPhp);
    expect(deteccao.map(variavelDentroDeTag)).toEqual(det);
    expect(re!.join('')).not.toMatch(/javascript:alert\(document|href=" JaVaScRiPt|terceiro\.exemplo/);
    // sem mudança na caminhada, o PRÓPRIO texto volta (byte a byte)
    expect(re![5]).toBe(substituidos[5]);
  });

  const ataque = linha({
    id: 41,
    header_html:
      '<p><span style="{{autor}}" title="{{titulo}}" class="{{setor}}">{{org}}</span> <img alt="{{titulo}}" src="/uploads/layouts/logo.png"></p>',
    header_height: 15,
    footer_html: '<p><span style="{{titulo}}">v{{versao}}</span></p>',
    footer_height: 10,
    cover_html: '<h1 style="{{autor}}">{{titulo}}</h1>',
  });
  const metas: MetaPapel[] = [
    {
      title: 'background-image:url(http://terceiro.exemplo/rastreio.png)',
      author: 'background:url(//terceiro.exemplo/a.png)',
      sector: 'a b!c',
      date: '1',
    },
    { title: 'Procedimento: limpeza & "x"', author: 'color: red', sector: 'qualidade', date: '1' },
    { title: "Relatório d'água", author: 'Pessoa Fictícia', date: '1' },
  ];

  it('papel com a variável em style, class, title e alt (cabeçalho, rodapé, modelo de capa e capa do documento): a mesma saída, sem url() de terceiros', () => {
    const casos = metas.flatMap((meta) => [
      {
        php: {
          title: 't',
          layout: ataque,
          content_html: '<p>x</p>',
          meta,
          cover: { layout: ataque, html: '' },
        },
        ts: {
          titulo: 't',
          layout: paraTs(ataque),
          conteudoHtml: '<p>x</p>',
          meta,
          capa: { layout: paraTs(ataque), html: '' },
        },
      },
      {
        php: {
          title: 't',
          layout: linha({}),
          content_html: '<p>x</p>',
          meta,
          cover: { layout: null, html: '<p><span style="{{titulo}}">texto da capa</span></p>' },
        },
        ts: {
          titulo: 't',
          layout: paraTs(linha({})),
          conteudoHtml: '<p>x</p>',
          meta,
          capa: { layout: null, html: '<p><span style="{{titulo}}">texto da capa</span></p>' },
        },
      },
    ]);
    const php = consultarPhp<string>(casos.map((c) => ({ tipo: 'docRenderHtml', opts: c.php })));
    casos.forEach((c, i) => {
      expect(renderizarPapel(c.ts, { org, paleta, urlDe, hoje: '1' }), `caso ${i}`).toBe(php[i]);
      // o endereço de terceiros não sobra em nenhum style (no title e no alt é só texto)
      expect(php[i]).not.toMatch(/style="[^"]*terceiro\.exemplo/);
    });
    // valores comuns continuam no atributo
    expect(php[2]).toContain('style="color: red"');
    expect(php[4]).toContain('title="Relatório d&#039;água"');
  });

  const comHref = linha({
    id: 42,
    header_html: '<p><a href="{{titulo}}">abrir</a> <img src="{{autor}}" alt="x"></p>',
    header_height: 12,
  });
  const papelComHref = (meta: MetaPapel) => ({
    php: { title: 't', layout: comHref, content_html: '<p>x</p>', meta },
    ts: renderizarPapel(
      { titulo: 't', layout: paraTs(comHref), conteudoHtml: '<p>x</p>', meta },
      { org, paleta, urlDe, hoje: '1' },
    ),
  });
  const hrefs: MetaPapel[] = [
    { title: 'javascript:alert(document.domain)//', author: 'data:text/html,x', date: '1' },
    { title: '/intranet/documentos', author: '/uploads/layouts/a.png', date: '1' },
  ];

  it.skipIf(dom !== 'html5')(
    'papel com a variável em href/src (PHP 8.4): a mesma saída, sem javascript:',
    () => {
      const casos = hrefs.map(papelComHref);
      const php = consultarPhp<string>(casos.map((c) => ({ tipo: 'docRenderHtml', opts: c.php })));
      casos.forEach((c, i) => expect(c.ts).toBe(php[i]));
      expect(php[0]).not.toMatch(/javascript:|data:text/);
    },
  );

  it('href/src com variável: no app novo (e no PHP 8.4) o atributo perigoso sai; no PHP 8.3 local o libxml já codifica as chaves (%7B%7B) e nunca monta javascript:', () => {
    const casos = hrefs.map(papelComHref);
    const php = consultarPhp<string>(casos.map((c) => ({ tipo: 'docRenderHtml', opts: c.php })));
    expect(casos[0]!.ts).toContain('<a>abrir</a> <img alt="x">');
    expect(casos[1]!.ts).toContain(
      '<a href="/intranet/documentos">abrir</a> <img src="/uploads/layouts/a.png" alt="x">',
    );
    for (const h of php) expect(h).not.toMatch(/href="\s*javascript:|src="data:text/i);
    if (dom === 'libxml') expect(php[0]).toContain('href="%7B%7Btitulo%7D%7D"');
  });
});

describe('sql/consultas/papel-producao.sql (mariadb de verdade): quem avisar antes de publicar', () => {
  // Dados fictícios, com prefixo próprio, apagados no fim.
  const P = 'tpapelsql_';
  const banco = process.env.DB_NAME ?? 'unificar_webapp_test';
  const conexao = [
    ...(process.env.DB_HOST ? ['-h', process.env.DB_HOST, '-P', process.env.DB_PORT ?? '3306'] : []),
    '-u',
    process.env.DB_USER ?? 'root',
    ...(process.env.DB_PASSWORD ? [`-p${process.env.DB_PASSWORD}`] : []),
  ];
  const rodar = () =>
    execFileSync('mariadb', ['--default-character-set=utf8mb4', ...conexao, banco], {
      input: readFileSync(resolve(RAIZ, 'sql/consultas/papel-producao.sql')),
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
  /** As linhas (colunas) do resultado que vem logo depois do cabeçalho `cab` (a n-ésima ocorrência). */
  const resultado = (saida: string, cab: string, n = 1): string[][] => {
    const linhas = saida.split('\n');
    let i = -1;
    for (let k = 0; k < n; k++) i = linhas.indexOf(cab, i + 1);
    expect(i, `cabeçalho ${cab} (${n}ª vez) na saída`).toBeGreaterThanOrEqual(0);
    const out: string[][] = [];
    for (const l of linhas.slice(i + 1)) {
      if (l === '' || /^(id|origem|layout_capa)\t/.test(l)) break;
      out.push(l.split('\t'));
    }
    return out;
  };
  const ids: Record<string, string> = {};
  const limpar = async () => {
    const { db } = ambiente.deps.banco;
    await db.execute(sql`DELETE FROM intra_documents WHERE title LIKE ${`${P}%`}`);
    await db.execute(sql`DELETE FROM intra_layouts WHERE name LIKE ${`${P}%`}`);
  };

  beforeAll(async () => {
    await limpar();
    const { db } = ambiente.deps.banco;
    const layouts: [string, string | null, string | null, string | null][] = [
      // D24 e D25 no mesmo cabeçalho: o bloco 3 e o bloco 4 listam
      [
        'cabecalho',
        `<p><a href="{{titulo}}">abrir</a> <span style="background-image:image-set('https://terceiro.exemplo/is.png' 1x)">i</span></p>`,
        null,
        null,
      ],
      ['rodape', null, '<p><span style="background:url(data:image/png;base64,AAAA)">r</span></p>', null],
      ['capa', null, null, '<h1 style="background:-webkit-image-set(url(a.png) 1x)">{{titulo}}</h1>'],
      // estilo e variável comuns: nenhum dos dois blocos lista
      [
        'comum',
        '<p style="color:#0d5c8f">{{org}} — {{titulo}}</p>',
        '<p>v{{versao}}</p>',
        '<h1>{{titulo}}</h1>',
      ],
    ];
    for (const [k, cab, rod, capa] of layouts) {
      await db.execute(sql`INSERT INTO intra_layouts (name, header_html, footer_html, cover_html)
        VALUES (${`${P}${k}`}, ${cab}, ${rod}, ${capa})`);
      const [[l]] = (await db.execute(
        sql`SELECT id FROM intra_layouts WHERE name = ${`${P}${k}`}`,
      )) as unknown as [{ id: number }[]];
      ids[k] = String(l!.id);
    }
    await db.execute(sql`INSERT INTO intra_documents (title, public_token, content_html)
      VALUES (${`${P}doc`}, ${'f'.repeat(24) + '00000001'}, ${'<p style="background:cross-fade(url(a.png), url(b.png), 50%)">x</p>'})`);
    const [[d]] = (await db.execute(
      sql`SELECT id FROM intra_documents WHERE title = ${`${P}doc`}`,
    )) as unknown as [{ id: number }[]];
    ids.doc = String(d!.id);
  });
  afterAll(limpar);

  it('bloco 4 (D25): os layouts com image-set()/data: no cabeçalho, no rodapé ou no modelo de capa, e os documentos', () => {
    const saida = rodar();
    const nossos = (linhas: string[][]) => linhas.filter((c) => Object.values(ids).includes(c[0]!));
    // bloco 3 (D24): só o layout com a variável dentro da tag
    expect(nossos(resultado(saida, 'id\tname\tno_cabecalho\tno_rodape\tno_modelo_de_capa'))).toEqual([
      [ids.cabecalho, `${P}cabecalho`, '1', '0', '0'],
    ]);
    // bloco 4 (D25): os três layouts, cada um com a parte certa (antes, o bloco
    // olhava só o conteúdo e a capa dos documentos e não listava nenhum)
    expect(
      nossos(resultado(saida, 'id\tname\testilo_no_cabecalho\testilo_no_rodape\testilo_no_modelo_de_capa')),
    ).toEqual([
      [ids.cabecalho, `${P}cabecalho`, '1', '0', '0'],
      [ids.rodape, `${P}rodape`, '0', '1', '0'],
      [ids.capa, `${P}capa`, '0', '0', '1'],
    ]);
    // e continua contando os documentos (a 2ª lista "origem/documentos/ids" da saída é a do bloco 4)
    const docs = resultado(saida, 'origem\tdocumentos\tids', 2);
    expect(docs.map((c) => c[0])).toEqual(['intranet', 'documentos']);
    expect(docs[0]![2]!.split(',')).toContain(ids.doc);
  });
});
