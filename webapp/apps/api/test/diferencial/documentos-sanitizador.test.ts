/**
 * Diferencial do sanitizador de HTML: porte (@unificar/documentos) ×
 * Core\HtmlSanitizer rodando de verdade (docs/piloto-intranet.md, §6).
 *
 * Como o PHP local é 8.3 (DOMDocument/libxml) e a produção é 8.4
 * (Dom\HTMLDocument/HTML5), a comparação é feita em camadas:
 *
 *   1. filtro rápido, url e style: texto contra texto, sempre exato;
 *   2. caminhada (walk/attrs): a MESMA árvore (montada pelo parse5) é
 *      percorrida pelo PHP e pelo porte — exato, independente do parser;
 *   3. fim a fim: exato no HTML bem formado ("estável") com o PHP 8.3, e no
 *      corpus inteiro quando o PHP_BIN for um 8.4;
 *   4. propriedades do porte: idempotência e reparse estável.
 *
 * Os casos aleatórios usam semente fixa (corpus/gerador.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  NOMES_DE_ATRIBUTO_PERMITIDOS,
  corpoDoDocumento,
  estiloPermitido,
  filtroRapido,
  percorrer,
  sanitizarHtml,
  serializarFilhos,
  urlPermitida,
} from '@unificar/documentos';
import { exportarArvore, type NoJson } from '../apoio/arvore';
import { consultarPhp } from '../apoio/php';
import { CORPUS_HTML, VETORES_FILTRO_RAPIDO } from './corpus/html';
import { Sorteio, htmlEstavel, htmlLivre } from './corpus/gerador';

const CASOS_LIVRES = 3000;
const CASOS_ESTAVEIS = 2000;

const livres = (() => {
  const s = new Sorteio(20261203);
  return Array.from({ length: CASOS_LIVRES }, () => htmlLivre(s));
})();
const estaveis = (() => {
  const s = new Sorteio(4242);
  return Array.from({ length: CASOS_ESTAVEIS }, () => htmlEstavel(s));
})();

const [dom] = consultarPhp<string>([{ tipo: 'htmlDom' }]);

/** Primeira diferença, para a mensagem do teste apontar o caso. */
function primeiraDiferenca<T>(entradas: readonly string[], ts: readonly T[], php: readonly T[]) {
  for (let i = 0; i < entradas.length; i++) {
    if (JSON.stringify(ts[i]) !== JSON.stringify(php[i])) {
      return { i, entrada: entradas[i], ts: ts[i], php: php[i] };
    }
  }
  return null;
}

describe('filtro rápido (quickFilter) × PHP', () => {
  const entradas = [...VETORES_FILTRO_RAPIDO, ...CORPUS_HTML.map((c) => c.html), ...livres];
  it(`${entradas.length} casos, texto idêntico`, () => {
    const [php] = consultarPhp<string[]>([{ tipo: 'htmlQuickFilter', valores: entradas }]);
    expect(primeiraDiferenca(entradas, entradas.map(filtroRapido), php!)).toBeNull();
  });

  it('sem tempo quadrático: 200 mil "<script" sem fechamento em menos de 2 s', () => {
    const grande = '<script a>'.repeat(200_000) + '<style>'.repeat(50_000);
    const t0 = Date.now();
    filtroRapido(grande);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('url e style × PHP', () => {
  const urls = [
    '',
    ' ',
    'javascript:alert(1)',
    ' javascript:x',
    'JAVASCRIPT:x',
    'java\tscript:x',
    'java\u0000script:x',
    'jav\u00A0ascript:x',
    'jav\uFFFDascript:x',
    '\u0001javascript:x',
    'vbscript:x',
    'http://x',
    'HTTPS://x',
    'mailto:a@b',
    'tel:1',
    'ftp://x',
    '//x',
    '/x',
    'x',
    '#a',
    '?a',
    'x:y',
    '1x:y',
    'a+b.c-d:x',
    'data:image/png;base64,iVBOR==',
    'data:image/png;base64,iVB OR\n==',
    'data:image/png;base64,iVBOR\n',
    'DATA:IMAGE/JPEG;BASE64,AAA',
    'data:image/jpg;base64,AAA',
    'data:image/svg+xml;base64,AAA',
    'data:image/svg+xml;utf8,<svg>',
    'data:image/tiff;base64,AAA',
    'data:text/html;base64,AAA',
    'data:image/png;base64,',
    'data:image/png;base64,a\u00A0b',
    'http://x/\u0001y\u007f',
    ' http://x ',
    '\thttp://x\n',
  ];
  const s = new Sorteio(7);
  const extras = Array.from({ length: 1500 }, () =>
    s.varios(s.int(1, 3), () =>
      s.um([
        'java',
        'script',
        ':',
        'data',
        'image/',
        'png',
        ';base64,',
        'AB',
        ' ',
        '\t',
        '\n',
        '\u0000',
        '\u00A0',
        'http',
        '//',
        'x',
        'é',
        '+',
        '.',
        '-',
        '1',
        '\uFFFD',
        'J',
      ]),
    ),
  );
  const todas = [...urls, ...extras];

  it(`${todas.length * 2} URLs (href e src)`, () => {
    const pares = todas.flatMap((u) => [
      [u, false],
      [u, true],
    ]);
    const [php] = consultarPhp<(string | null)[]>([{ tipo: 'htmlUrl', valores: pares }]);
    const ts = pares.map(([u, src]) => urlPermitida(u as string, src as boolean));
    expect(
      primeiraDiferenca(
        pares.map((p) => JSON.stringify(p)),
        ts,
        php!,
      ),
    ).toBeNull();
  });

  it('atributo style', () => {
    const estilos = [
      'color: red',
      ' color:red ',
      'background:url(x)',
      'background: URL (x)',
      'width:expression(1)',
      'x:javascript:y',
      'x: vbscript:y',
      '@import x',
      'behavior:url(x)',
      '-moz-binding:x',
      'a<b',
      'a>b',
      'a\\b',
      'co\u0000lor:red',
      '\u0001',
      '',
      '   ',
      'color:\u00A0red',
      'u\u00A0rl(x)',
      'url\t(x)',
      'URL(x)',
      'Expression(x)',
      'ÉXPRESSION',
      'color: rgb(230, 0, 0);',
      // D25 (seg-02), desde 09/12/2026 também no PHP: o que busca ou desenha
      // imagem sem url() e qualquer "data:" tira o atributo inteiro
      "background-image:image-set('data:image/png;x=y;base64,iVBORw0KGgo=' 1x)",
      'background-image:-webkit-image-set("https://terceiro.exemplo/a.png" 1x)',
      'background: IMAGE-SET( "x.png" 1x )',
      'background:cross-fade(50% , "a.png", "b.png")',
      'background:element(#id)',
      'list-style-image: image("a.png")',
      'content: src("a.png")',
      'x: data:text/html,1',
      'x: DaTa :y',
      'color: red; background-image: image-set(\'//terceiro/x\' 1x)',
      'width: 10px; image -set(x)',
      'imageset(x); imagery: 1',
      'element (x)',
      ...Array.from({ length: 1000 }, () =>
        s.varios(s.int(1, 4), () =>
          s.um([
            'url',
            '(',
            'expr',
            'ession',
            'java',
            'script:',
            '@imp',
            'ort',
            'beh',
            'avior',
            'bind',
            'ing',
            ' ',
            '\t',
            '\n',
            '<',
            '>',
            '\\',
            'color:red',
            'É',
            '\u00A0',
            '\u000b',
            ';',
            'image-set(',
            '-webkit-',
            'cross-fade(',
            'element(',
            'image(',
            'src(',
            'data:',
            'DATA',
          ]),
        ),
      ),
    ];
    const [php] = consultarPhp<string[]>([{ tipo: 'htmlStyle', valores: estilos }]);
    expect(primeiraDiferenca(estilos, estilos.map(estiloPermitido), php!)).toBeNull();
  });
});

describe('caminhada (walk/attrs) sobre a MESMA árvore × PHP', () => {
  const entradas = [...CORPUS_HTML.map((c) => c.html), ...livres, ...estaveis];

  it(`${entradas.length} árvores, resultado idêntico`, () => {
    const antes: NoJson[][] = [];
    const depois: NoJson[][] = [];
    for (const h of entradas) {
      const corpo = corpoDoDocumento(filtroRapido(h));
      antes.push(exportarArvore(corpo));
      percorrer(corpo);
      depois.push(exportarArvore(corpo));
    }
    const [php] = consultarPhp<NoJson[][]>([{ tipo: 'htmlWalk', arvores: antes }]);
    // D25 corrigido no PHP: sem desconto nenhum — a mesma regra do style nos dois
    expect(primeiraDiferenca(entradas, depois, php!)).toBeNull();
  });
});

describe('fim a fim × PHP', () => {
  const corpusEstavel = CORPUS_HTML.filter((c) => c.estavel);

  it(`HTML bem formado (${corpusEstavel.length} do corpus + ${CASOS_ESTAVEIS} aleatórios): texto idêntico`, () => {
    const entradas = [...corpusEstavel.map((c) => c.html), ...estaveis];
    const [php] = consultarPhp<string[]>([{ tipo: 'htmlClean', valores: entradas }]);
    expect(primeiraDiferenca(entradas, entradas.map(sanitizarHtml), php!)).toBeNull();
  });

  // Só com um PHP 8.4 no PHP_BIN: o DOM do 8.3 (libxml) monta outra árvore
  // para HTML malformado, e a diferença seria do parser, não do porte.
  it.skipIf(dom !== 'html5')('corpus inteiro e aleatórios livres, fim a fim (PHP 8.4)', () => {
    const entradas = [...CORPUS_HTML.map((c) => c.html), ...livres];
    const [php] = consultarPhp<string[]>([{ tipo: 'htmlClean', valores: entradas }]);
    expect(primeiraDiferenca(entradas, entradas.map(sanitizarHtml), php!)).toBeNull();
  });

  it('o PHP local informa qual DOM usa', () => {
    expect(['html5', 'libxml']).toContain(dom);
  });
});

describe('propriedades do porte (critério de mXSS)', () => {
  const entradas = [...CORPUS_HTML.map((c) => c.html), ...livres, ...estaveis];

  it('idempotência no HTML do editor e no bem formado', () => {
    const falhas = [...CORPUS_HTML.filter((c) => c.estavel).map((c) => c.html), ...estaveis].filter((h) => {
      const y = sanitizarHtml(h);
      return sanitizarHtml(y) !== y;
    });
    expect(falhas).toEqual([]);
  });

  // O algoritmo do PHP (e, por paridade, o do porte) não é idempotente
  // quando o desembrulho junta elementos que o parser HTML não aninha: um
  // <a> que fica dentro de outro <a>, conteúdo solto numa <table>. O texto
  // de saída, relido por um navegador, dá outra árvore. O critério de
  // segurança (mXSS) é que ESSA árvore — a que o navegador monta — já seja
  // um ponto fixo do filtro: só elementos e atributos permitidos, valores
  // que o filtro não mudaria.
  it('a árvore que o navegador monta da saída já é um ponto fixo do filtro', () => {
    let naoIdempotentes = 0;
    for (const h of entradas) {
      const y = sanitizarHtml(h);
      if (sanitizarHtml(y) !== y) naoIdempotentes++;
      const corpo = corpoDoDocumento(y);
      const relida = exportarArvore(corpo);
      percorrer(corpo);
      expect(exportarArvore(corpo)).toEqual(relida);
      const pilha = [...corpo.childNodes];
      while (pilha.length) {
        const n = pilha.pop()!;
        if ('tagName' in n) {
          expect(n.tagName).not.toMatch(
            /^(script|style|iframe|svg|math|template|object|embed|form|base|meta|link)$/,
          );
          for (const a of n.attrs) {
            expect(NOMES_DE_ATRIBUTO_PERMITIDOS.has(a.name)).toBe(true);
            if (a.name === 'href' || a.name === 'src') {
              // eslint-disable-next-line no-control-regex
              expect(a.value.replace(/[\x00-\x20]/g, '').toLowerCase()).not.toMatch(
                /^(javascript|vbscript|data:text)/,
              );
            }
          }
          pilha.push(...n.childNodes);
        } else {
          expect(n.nodeName).not.toBe('#comment');
        }
      }
    }
    // Registro (não é meta): poucos casos, todos de reaninhamento.
    expect(naoIdempotentes).toBeLessThan(entradas.length / 50);
  });

  it('reparse estável da saída do HTML do editor e do bem formado', () => {
    for (const h of [...CORPUS_HTML.filter((c) => c.estavel).map((c) => c.html), ...estaveis]) {
      const y = sanitizarHtml(h);
      expect(serializarFilhos(corpoDoDocumento(y))).toBe(y);
    }
  });

  it('serialização do PHP 8.4: < e > crus em atributo, escapados no texto; NBSP como &nbsp;', () => {
    expect(sanitizarHtml('<p title="a<b>c">x&lt;y&gt;&nbsp;</p>')).toBe(
      '<p title="a<b>c">x&lt;y&gt;&nbsp;</p>',
    );
    expect(sanitizarHtml("<p title='\"'>&amp;</p>")).toBe('<p title="&quot;">&amp;</p>');
  });
});
