/**
 * v3-carga_pdf-01/02/03: medirPapel diz o tamanho do papel ANTES de montar —
 * com as variáveis trocadas ({{titulo}} escapado, {{logo}} com a URL inteira)
 * e as URLs dos fundos quantas vezes o papel as escreve. Os tetos de carga
 * (vagas, PDF_PAPEL_MAX_MB, PAPEL_MAX_MB) olham esta medida; antes olhavam só
 * o texto gravado, e uma capa de 1 MB virava um papel de 156 MB.
 */
import { describe, expect, it } from 'vitest';
import {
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
