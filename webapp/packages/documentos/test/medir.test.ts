/**
 * v3-carga_pdf-01/02/03: medirPapel diz o tamanho do papel ANTES de montar —
 * com as variáveis trocadas ({{titulo}} escapado, {{logo}} com a URL inteira)
 * e as URLs dos fundos quantas vezes o papel as escreve. Os tetos de carga
 * (vagas, PDF_PAPEL_MAX_MB, PAPEL_MAX_MB) olham esta medida; antes olhavam só
 * o texto gravado, e uma capa de 1 MB virava um papel de 156 MB.
 */
import { describe, expect, it } from 'vitest';
import {
  REFILTRAGEM_MAX,
  bytesUtf8,
  medidaDoPapel,
  medirPapel,
  montarPapel,
  strtrPhp,
  tamanhoDoStrtrPhp,
  type AmbientePapel,
  type LayoutDocumento,
  type OpcoesPapel,
} from '../src';

const LAYOUT: LayoutDocumento = {
  pageSize: 'A4',
  orientation: 'portrait',
  marginTop: 20,
  marginRight: 15,
  marginBottom: 20,
  marginLeft: 15,
  headerHtml: '<p>{{logo}} {{titulo}}</p>',
  headerHeight: 15,
  footerHtml: '<p>v{{versao}} {{data}}</p>',
  footerHeight: 0,
  coverHtml: '<h1>{{titulo}}</h1><p>{{org}} {{logo}}</p>',
  logoPath: 'uploads/layouts/logo.png',
  backgroundPath: 'uploads/layouts/fundo.png',
  coverBackgroundPath: 'uploads/layouts/capa.png',
};

/** URLs longas como as do PDF (o data: da imagem), sem precisar de arquivo. */
const URLS: Record<string, string> = {
  'uploads/layouts/logo.png': `data:image/png;base64,${'A'.repeat(30_000)}`,
  'uploads/layouts/fundo.png': `data:image/png;base64,${'B'.repeat(50_000)}`,
  'uploads/layouts/capa.png': `data:image/png;base64,${'C'.repeat(70_000)}`,
};

const AMB: AmbientePapel = {
  org: 'Hospital de "Teste"',
  hoje: '07/12/2026',
  urlDe: (c) => URLS[c] ?? `/${c}`,
  paleta: { primary: '#0d5c8f', on_primary: '#ffffff', text: '#212529', font: 'Arial, sans-serif' },
};

function casos(): [string, OpcoesPapel][] {
  const titulo = '"'.repeat(250);
  return [
    ['sem capa', { titulo: 'T', layout: LAYOUT, conteudoHtml: '<p>x</p>'.repeat(1000) }],
    [
      'capa com {{titulo}} repetido e título de aspas',
      {
        titulo,
        layout: LAYOUT,
        conteudoHtml: '<p>x</p>',
        meta: { title: titulo, version: 3 },
        capa: { layout: null, html: `<p>${'{{titulo}}'.repeat(2000)}</p>` },
      },
    ],
    [
      'capa vazia: o modelo do layout de capa, com o logo',
      {
        titulo: 'T',
        layout: { ...LAYOUT, coverBackgroundPath: null },
        conteudoHtml: '<p>y</p>',
        capa: { layout: { ...LAYOUT, headerHtml: '{{logo}}'.repeat(40) }, html: '' },
      },
    ],
    [
      'partes já sanitizadas pelo cache',
      {
        titulo: 'T',
        layout: {
          ...LAYOUT,
          partesSanitizadas: { headerHtml: '<p>{{logo}}{{logo}}</p>', footerHtml: '', coverHtml: '' },
        },
        conteudoHtml: '',
      },
    ],
  ];
}

describe('tamanhoDoStrtrPhp', () => {
  it('é o tamanho de strtrPhp, sem montar o texto', () => {
    const mapa = { '{{a}}': 'xxxxxxxx', '{{ab}}': '', '{{b}}': '"', a: 'AA' };
    const tamanhos = Object.fromEntries(Object.entries(mapa).map(([k, v]) => [k, v.length]));
    for (const entrada of ['', 'nada', '{{a}}{{ab}}{{b}}', 'a{{a}}a{{', '{{{{a}}}}', '{{ab}}'.repeat(500)]) {
      expect(tamanhoDoStrtrPhp(entrada, tamanhos), entrada).toBe(strtrPhp(entrada, mapa).length);
    }
  });
});

describe('medirPapel', () => {
  it.each(casos())('%s: nunca abaixo do papel montado, e perto dele', (_nome, o) => {
    const medido = medirPapel(o, AMB);
    const montado = montarPapel(o, AMB).html.length;
    expect(medido).toBeGreaterThanOrEqual(montado);
    // a folga é o texto fixo (CSS, script e moldura), não o que varia
    expect(medido - montado).toBeLessThan(96 * 1024);
  });

  it('com tamanhoDaUrl: a mesma medida, sem precisar das URLs', () => {
    for (const [, o] of casos()) {
      const semUrls: AmbientePapel = { ...AMB, urlDe: () => '' };
      const pelosTamanhos = medirPapel(o, semUrls, (c) => (URLS[c] ?? `/${c}`).length);
      expect(pelosTamanhos).toBe(medirPapel(o, AMB));
    }
  });

  it('a capa de 1 MB de {{titulo}} com o título de aspas: a medida mostra o papel de ~150 MB antes de montar', () => {
    const titulo = '"'.repeat(250);
    const o: OpcoesPapel = {
      titulo,
      layout: LAYOUT,
      conteudoHtml: '',
      meta: { title: titulo },
      capa: { layout: null, html: `<p>${'{{titulo}}'.repeat(104_000)}</p>` },
    };
    const inicio = performance.now();
    const medido = medirPapel(o, AMB);
    expect(performance.now() - inicio).toBeLessThan(500);
    // cada {{titulo}} vira 250 × "&quot;" (1 500 caracteres)
    expect(medido).toBeGreaterThan(104_000 * 1_500);
  });

  it('o fundo das páginas conta três vezes; o da capa, uma', () => {
    const base: OpcoesPapel = { titulo: 'T', layout: { ...LAYOUT, backgroundPath: null }, conteudoHtml: '' };
    const comFundo: OpcoesPapel = { ...base, layout: LAYOUT };
    expect(medirPapel(comFundo, AMB) - medirPapel(base, AMB)).toBe(
      3 * URLS['uploads/layouts/fundo.png']!.length,
    );
  });
});

/**
 * §21.6: a medida é em bytes UTF-8, a unidade dos tetos (PAPEL_MAX_MB,
 * PAPEL_MONTAGEM_MAX_MB, PDF_PAPEL_MAX_MB) e das reservas. Antes ela somava
 * String.length (unidades UTF-16): um título de 250 '€' (3 bytes cada, não
 * escapado) numa capa de 104 000 '{{titulo}}' media ~26 M — abaixo dos 32 MB —
 * e o papel saía com ~78 MB.
 */
describe('bytesUtf8', () => {
  it('é o Buffer.byteLength(texto, "utf8") da API, sem Buffer: ASCII, acentos, CJK, emoji e substituto sem par', () => {
    const pedacos = [
      'a',
      '<p>',
      'ç',
      'ã',
      '€',
      '中',
      '😀',
      '\u{10FFFF}',
      '\uD800',
      '\uDC00',
      '\u0080',
      '\u07FF',
      '\u0800',
      '\uFFFF',
    ];
    let semente = 7;
    const sorteio = () => (semente = (semente * 1103515245 + 12345) % 2 ** 31);
    for (let n = 0; n < 2000; n++) {
      let t = '';
      const tamanho = sorteio() % 40;
      for (let i = 0; i < tamanho; i++) t += pedacos[sorteio() % pedacos.length];
      expect(bytesUtf8(t), JSON.stringify(t)).toBe(Buffer.byteLength(t, 'utf8'));
    }
    expect(bytesUtf8('')).toBe(0);
    expect(bytesUtf8('a'.repeat(1000))).toBe(1000);
  });
});

describe('medida em bytes UTF-8', () => {
  const bytes = (s: string) => Buffer.byteLength(s, 'utf8');
  const TITULOS: [string, string][] = [
    ['€ (3 bytes)', '€'.repeat(250)],
    ['中 (3 bytes)', '中'.repeat(250)],
    ['emoji (4 bytes, par substituto)', '😀'.repeat(125)],
    ['misturado com aspas', 'Ação "€" 中 😀 '.repeat(20)],
  ];

  it.each(TITULOS)('tamanhoDoStrtrPhp com título de %s: os bytes do strtr', (_nome, titulo) => {
    const mapa = { '{{titulo}}': titulo, '{{autor}}': 'José Fictício', '{{x}}': '' };
    const tamanhos = Object.fromEntries(Object.entries(mapa).map(([k, v]) => [k, bytes(v)]));
    for (const entrada of [
      '',
      'só texto: ação 中 😀',
      '{{titulo}}',
      'é{{titulo}}ã{{autor}}{{x}}😀',
      '{{titulo}}'.repeat(50),
    ]) {
      expect(tamanhoDoStrtrPhp(entrada, tamanhos), entrada).toBe(bytes(strtrPhp(entrada, mapa)));
    }
  });

  it.each(TITULOS)(
    'medirPapel com título de %s: nunca abaixo dos bytes do papel montado',
    (_nome, titulo) => {
      const o: OpcoesPapel = {
        titulo,
        layout: {
          ...LAYOUT,
          headerHtml: '<p>{{titulo}} — cabeçalho 中</p>',
          customCss: '/* ação */ p { color: red; }',
        },
        conteudoHtml: '<p>Conteúdo com acentuação: ação, coração, 中文, 😀.</p>'.repeat(500),
        meta: { title: titulo, author: 'Maria Fictícia', version: 2 },
        capa: { layout: null, html: `<p>${'{{titulo}}'.repeat(2000)}</p>` },
      };
      const medido = medirPapel(o, AMB);
      const montado = bytes(montarPapel(o, AMB).html);
      expect(medido).toBeGreaterThanOrEqual(montado);
      expect(medido - montado).toBeLessThan(96 * 1024);
    },
  );

  it.each(TITULOS.slice(0, 3))(
    'capa de 104 000 {{titulo}} com título de %s: medida acima dos bytes do papel (antes ~26 M, abaixo do teto de 32 MB)',
    (_nome, titulo) => {
      const o: OpcoesPapel = {
        titulo,
        layout: LAYOUT,
        conteudoHtml: '',
        meta: { title: titulo },
        capa: { layout: null, html: `<p>${'{{titulo}}'.repeat(104_000)}</p>` },
      };
      const inicio = performance.now();
      const medido = medirPapel(o, AMB);
      expect(performance.now() - inicio).toBeLessThan(500);
      // 104 000 × os bytes do título (750 para 250 '€', 250 '中' ou 125 emoji)
      expect(medido).toBeGreaterThan(104_000 * bytes(titulo));
      expect(medido).toBeGreaterThan(32 * 1024 * 1024);
    },
  );
});

/**
 * §21.6, item 3: o CSS das fontes e dos tamanhos do layout (cssDeFontes, de
 * intra_layouts.fonts e font_sizes, colunas TEXT de até 64 KB) entra na
 * medida. Cada nome vira ".ql-font-<slug>{font-family:'<nome>'}" (~3× o que
 * ocupa no JSON); uma lista de 64 KB passava de 0,3 MB de CSS e, com os
 * tamanhos, de 0,5 MB — mais que a folga do texto fixo (96 KB).
 */
describe('medida com o CSS das fontes do layout', () => {
  const bytes = (s: string) => Buffer.byteLength(s, 'utf8');
  // nomes únicos, como a gravação deixa (letras, números, espaço e hífen), até caber em 64 KB
  const nomes: string[] = [];
  while (JSON.stringify(nomes).length < 65_000) nomes.push(`Fonte Fictícia ${nomes.length}`);
  nomes.pop();
  const tamanhos: string[] = [];
  while (JSON.stringify(tamanhos).length < 65_000) tamanhos.push(`${tamanhos.length + 1}.5pt`);
  tamanhos.pop();

  it('fonts e font_sizes de ~64 KB cada: medirPapel nunca abaixo dos bytes do papel montado', () => {
    const o: OpcoesPapel = {
      titulo: 'T',
      layout: { ...LAYOUT, fonts: JSON.stringify(nomes), fontSizes: JSON.stringify(tamanhos) },
      conteudoHtml: '<p>x</p>',
    };
    const medido = medirPapel(o, AMB);
    const montado = bytes(montarPapel(o, AMB).html);
    // antes: o CSS das fontes (~0,6 MB aqui) ficava fora e a medida passava por baixo
    expect(montado).toBeGreaterThan(500 * 1024);
    expect(medido).toBeGreaterThanOrEqual(montado);
    expect(medido - montado).toBeLessThan(96 * 1024);
  });

  it('em texto separado por vírgulas (sem JSON): 2 bytes por nome viram ~28 no papel', () => {
    const csv = Array.from({ length: 21_000 }, (_, i) => i.toString(36))
      .join(',')
      .slice(0, 65_000);
    const o: OpcoesPapel = {
      titulo: 'T',
      layout: { ...LAYOUT, fonts: csv, fontSizes: csv },
      conteudoHtml: '',
    };
    const medido = medirPapel(o, AMB);
    const montado = bytes(montarPapel(o, AMB).html);
    expect(montado).toBeGreaterThan(1024 * 1024);
    expect(medido).toBeGreaterThanOrEqual(montado);
  });
});

/**
 * §21.6, item 2: a refiltragem das variáveis dentro de atributo (D24) entra
 * na medida como custo próprio — os bytes das partes refiltradas depois da
 * troca mais 8 por nó —, com teto REFILTRAGEM_MAX na API.
 */
describe('custo da refiltragem (variável dentro de atributo)', () => {
  it('papéis sem variável em atributo: custo 0', () => {
    for (const [, o] of casos()) expect(medidaDoPapel(o, AMB).refiltragem).toBe(0);
  });

  it('variável em atributo num cabeçalho comum: custo pequeno, e só da parte refiltrada', () => {
    const o: OpcoesPapel = {
      titulo: 'T',
      layout: {
        ...LAYOUT,
        headerHtml: '<p><a href="{{titulo}}">abrir</a> <span title="{{autor}}">x</span></p>',
      },
      conteudoHtml: '<p>corpo</p>'.repeat(10_000),
      meta: { title: 'Título Fictício', author: 'Autora Fictícia' },
    };
    const m = medidaDoPapel(o, AMB);
    expect(m.refiltragem).toBeGreaterThan(0);
    expect(m.refiltragem).toBeLessThan(1024);
    expect(m.bytes).toBe(medirPapel(o, AMB));
  });

  it('variável em atributo que o strtr não troca ({{inexistente}}): a parte não é refiltrada, custo 0', () => {
    const o: OpcoesPapel = {
      titulo: 'T',
      layout: { ...LAYOUT, headerHtml: '<p><span title="{{inexistente}}">x</span></p>' },
      conteudoHtml: '',
    };
    expect(medidaDoPapel(o, AMB).refiltragem).toBe(0);
  });

  it('capa de 20 000 <b title="{{titulo}}"> com título de 250 aspas: ~29 MB (abaixo dos 32 MB) e custo acima do teto', () => {
    const titulo = '"'.repeat(250);
    const o: OpcoesPapel = {
      titulo: 'T',
      layout: LAYOUT,
      conteudoHtml: '<p>x</p>',
      meta: { title: titulo },
      capa: { layout: null, html: `<p>${'<b title="{{titulo}}">x</b>'.repeat(20_000)}</p>` },
    };
    const m = medidaDoPapel(o, AMB);
    expect(m.bytes).toBeLessThan(32 * 1024 * 1024);
    expect(m.refiltragem).toBeGreaterThan(REFILTRAGEM_MAX);
  });
});

/**
 * §21.6, sondas ao vivo: quando a refiltragem tira um atributo (um href
 * "javascript:" que veio do título), a parte inteira sai re-serializada, e o
 * U+00A0 dos valores trocados vira "&nbsp;" (2 bytes viram 6); o U+0000 de um
 * valor de atributo vira U+FFFD (1 byte vira 3). A medida contava os valores
 * como entram e ficava até ~8 MiB abaixo do papel montado.
 */
describe('medida da parte re-serializada pela refiltragem', () => {
  const capaComHref = (n: number) => `<p><a href="{{titulo}}">x</a>${'{{titulo}}'.repeat(n)}</p>`;

  it('título "javascript:" + 238 U+00A0 numa capa com <a href="{{titulo}}"> e 3 000 {{titulo}}: medida nunca abaixo do papel montado', () => {
    const o: OpcoesPapel = {
      titulo: 'T',
      layout: LAYOUT,
      conteudoHtml: '<p>x</p>',
      meta: { title: `javascript:${' '.repeat(238)}x` },
      capa: { layout: null, html: capaComHref(3_000) },
    };
    const montado = bytesUtf8(montarPapel(o, AMB).html);
    // antes: a medida contava 2 bytes por U+00A0 e o papel tinha 6 (~2,9× na capa)
    expect(medirPapel(o, AMB)).toBeGreaterThanOrEqual(montado);
  });

  it('U+0000 no título, num atributo da mesma parte: medida nunca abaixo do papel montado', () => {
    const o: OpcoesPapel = {
      titulo: 'T',
      layout: LAYOUT,
      conteudoHtml: '<p>x</p>',
      meta: { title: `javascript:${'\u0000'.repeat(200)}` },
      capa: {
        layout: null,
        html: `<p><a href="{{titulo}}">x</a>${'<b title="{{titulo}}">y</b>'.repeat(2_000)}</p>`,
      },
    };
    const montado = bytesUtf8(montarPapel(o, AMB).html);
    expect(medirPapel(o, AMB)).toBeGreaterThanOrEqual(montado);
  });

  it('sem variável em tag, o U+00A0 no texto conta como entra (a parte não é re-serializada)', () => {
    const titulo = `a${' '.repeat(100)}`;
    const o: OpcoesPapel = {
      titulo: 'T',
      layout: LAYOUT,
      conteudoHtml: '<p>x</p>',
      meta: { title: titulo },
      capa: { layout: null, html: `<p>${'{{titulo}}'.repeat(1_000)}</p>` },
    };
    const montado = bytesUtf8(montarPapel(o, AMB).html);
    const medido = medirPapel(o, AMB);
    expect(medido).toBeGreaterThanOrEqual(montado);
    // a folga é a do texto fixo, não 4 bytes por U+00A0 (que seriam ~400 KB a mais)
    expect(medido - montado).toBeLessThan(128 * 1024);
  });
});

/**
 * §21.6, sondas ao vivo: o texto fora das imagens (PDF_HTML_MAX_MB) pela
 * medida, antes de montar — por baixo do que o papel montado tem, para que a
 * recusa antecipada nunca recuse o que passaria.
 */
describe('medida do texto fora das imagens', () => {
  /** Os bytes dos corpos das imagens data: (base64) de um trecho. */
  const corpos = (html: string) => {
    let n = 0;
    for (const m of html.matchAll(/data:image\/[a-z]+;base64,([A-Za-z0-9+/=]*)/g)) n += m[1]!.length;
    return n;
  };
  const foraDoMontado = (html: string) => bytesUtf8(html) - corpos(html);

  it('com imagens embutidas no conteúdo, no cabeçalho e no logo: por baixo do texto do papel montado, e perto dele', () => {
    const img = (n: number) => `<img src="data:image/png;base64,${'Q'.repeat(n)}">`;
    const o: OpcoesPapel = {
      titulo: 'Título',
      layout: { ...LAYOUT, headerHtml: `<p>${img(200_000)} {{logo}} {{titulo}}</p>` },
      conteudoHtml: `<p>${'texto corrido '.repeat(50_000)}</p>${img(500_000)}`,
      meta: { title: 'x'.repeat(250) },
      capa: { layout: null, html: `<p>${'{{titulo}}'.repeat(4_000)}</p>` },
    };
    const m = medidaDoPapel(o, AMB, undefined, corpos);
    const real = foraDoMontado(montarPapel(o, AMB).html);
    // antes: o campo não existia (a recusa por texto só vinha depois de montar)
    expect(m.foraDasImagens).toBeLessThanOrEqual(real);
    expect(real - m.foraDasImagens).toBeLessThan(128 * 1024);
    expect(m.foraDasImagens).toBeGreaterThan(1.5 * 1024 * 1024);
  });

  it('sem quem diga onde estão as imagens, igual a bytes', () => {
    const [, o] = casos()[0]!;
    const m = medidaDoPapel(o, AMB);
    expect(m.foraDasImagens).toBe(m.bytes);
  });
});
