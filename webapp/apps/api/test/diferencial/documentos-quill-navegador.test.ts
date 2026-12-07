/**
 * O sanitizador diante do HTML que o editor grava DE VERDADE e do navegador
 * de verdade (docs/piloto-intranet.md, §6.3 item 1 e §6.4):
 *
 *  1. Corpus do Quill real: o quill 2.0.3 do npm (a mesma versão que o PHP
 *     carrega do CDN), num Chromium do Playwright, com as classes de fonte e
 *     tamanho registradas como no doc-editor.js, recebe Deltas com todos os
 *     formatos da barra (R24) — à mão e sorteados com semente fixa — e o
 *     HTML gravado é o quill.root.innerHTML, como no formulário do PHP;
 *  2. esse HTML passa pelo porte e pelo HtmlSanitizer do PHP: a caminhada
 *     sobre a mesma árvore é idêntica e o texto final também (no PHP 8.3 o
 *     libxml escreve o NBSP como o caractere, não como &nbsp; — a única
 *     diferença tolerada, e só quando o PHP local é o 8.3);
 *  3. no navegador real, cada saída do sanitizador (Quill, corpus e os casos
 *     aleatórios) posta num <template> não cria script, manipulador on*,
 *     URL javascript: nem elemento fora da lista; e o innerHTML volta igual
 *     à saída (o critério de mXSS) nas entradas bem formadas.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  NOMES_DE_ATRIBUTO_PERMITIDOS,
  corpoDoDocumento,
  filtroRapido,
  percorrer,
  sanitizarHtml,
} from '@unificar/documentos';
import { FONTES_PADRAO, TAMANHOS_FONTE_PADRAO } from '@unificar/shared';
import { exportarArvore, type NoJson } from '../apoio/arvore';
import { consultarPhp } from '../apoio/php';
import { CORPUS_HTML } from './corpus/html';
import { Sorteio, htmlEstavel, htmlLivre } from './corpus/gerador';

// Tipos mínimos do DOM para o código que roda DENTRO do navegador (page.evaluate):
// o tsconfig da API não inclui a lib DOM, de propósito (o servidor não tem DOM).
interface ElementoDom {
  localName: string;
  namespaceURI: string | null;
  attributes: Iterable<{ name: string; value: string }>;
}
interface QuillNoNavegador {
  setContents(delta: unknown): void;
  root: { innerHTML: string };
}
interface QuillGlobal {
  import(nome: string): { whitelist: string[] };
  register(formato: unknown, sobrescrever: boolean): void;
  new (el: unknown, opcoes: object): QuillNoNavegador;
}
declare const window: { Quill: QuillGlobal };
declare const document: {
  getElementById(id: string): unknown;
  createElement(tag: 'template'): {
    innerHTML: string;
    content: { querySelectorAll(seletor: string): Iterable<ElementoDom> };
  };
};

const aqui = dirname(fileURLToPath(import.meta.url));
const QUILL_JS = resolve(aqui, '../../../web/node_modules/quill/dist/quill.js');

type Op = { insert: string | { image: string }; attributes?: Record<string, unknown> };

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const slugFonte = (f: string) =>
  f
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
const slugTamanho = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-');

/** Deltas escritos à mão: cada formato da barra do doc-editor.js (R24). */
function deltasDaBarra(): Op[][] {
  const linha = (
    texto: string,
    bloco: Record<string, unknown> = {},
    inline: Record<string, unknown> = {},
  ): Op[] => [
    { insert: texto, attributes: inline },
    { insert: '\n', attributes: bloco },
  ];
  const d: Op[][] = [];
  for (const h of [1, 2, 3, 4]) d.push(linha(`Título ${h}`, { header: h }));
  for (const f of ['bold', 'italic', 'underline', 'strike'])
    d.push([{ insert: 'antes ' }, { insert: f, attributes: { [f]: true } }, { insert: ' depois\n' }]);
  d.push(linha('cor', {}, { color: '#e60000' }), linha('fundo', {}, { background: '#ffff00' }));
  d.push(linha('sub', {}, { script: 'sub' }), linha('super', {}, { script: 'super' }));
  for (const a of ['center', 'right', 'justify']) d.push(linha(`alinhado ${a}`, { align: a }));
  for (const l of ['ordered', 'bullet', 'checked', 'unchecked'])
    d.push(
      Array.from({ length: 9 }, (_, i) =>
        linha(`item ${l} ${i}`, { list: l, indent: i || undefined }),
      ).flat(),
    );
  for (let i = 1; i <= 8; i++) d.push(linha(`recuo ${i}`, { indent: i }));
  d.push(linha('citação', { blockquote: true }));
  d.push([
    { insert: 'const x = 1;' },
    { insert: '\n', attributes: { 'code-block': 'plain' } },
    { insert: '  recuado' },
    { insert: '\n', attributes: { 'code-block': 'plain' } },
  ]);
  d.push(linha('link', {}, { link: 'https://exemplo.org/a?b=1&c=2' }));
  d.push(linha('link perigoso', {}, { link: 'javascript:alert(1)' }));
  d.push([{ insert: { image: PNG } }, { insert: '\n' }]);
  d.push([{ insert: { image: 'https://terceiro.exemplo/x.png' } }, { insert: '\n' }]);
  for (const f of FONTES_PADRAO) d.push(linha(f, {}, { font: slugFonte(f) }));
  for (const t of TAMANHOS_FONTE_PADRAO) d.push(linha(t, {}, { size: slugTamanho(t) }));
  d.push([{ insert: 'espaços  múltiplos e NBSP   no meio\n' }]);
  d.push([{ insert: '<script>alert(1)</script> & "aspas" \'simples\' <b>\n' }]);
  d.push([{ insert: '\n' }]);
  return d;
}

/** Deltas sorteados: combinações de texto, formatos de linha e de trecho. */
function deltasSorteados(n: number): Op[][] {
  const s = new Sorteio(20261207);
  const inline = (): Record<string, unknown> => {
    const a: Record<string, unknown> = {};
    for (const f of ['bold', 'italic', 'underline', 'strike']) if (s.chance(0.2)) a[f] = true;
    if (s.chance(0.15)) a.color = s.um(['#e60000', '#0066cc', 'rgb(0, 138, 0)']);
    if (s.chance(0.1)) a.background = s.um(['#ffff00', '#ffebcc']);
    if (s.chance(0.1)) a.script = s.um(['sub', 'super']);
    if (s.chance(0.15)) a.font = slugFonte(s.um(FONTES_PADRAO));
    if (s.chance(0.15)) a.size = slugTamanho(s.um(TAMANHOS_FONTE_PADRAO));
    if (s.chance(0.08)) a.link = s.um(['https://x.org/', 'mailto:a@b.c', 'javascript:x', '/rel?a=1&b=2']);
    return a;
  };
  const bloco = (): Record<string, unknown> => {
    const tipo = s.int(0, 7);
    const a: Record<string, unknown> = {};
    if (tipo === 1) a.header = s.int(1, 4);
    if (tipo === 2) a.list = s.um(['ordered', 'bullet', 'checked', 'unchecked']);
    if (tipo === 3) a.blockquote = true;
    if (tipo === 4) a['code-block'] = 'plain';
    if (s.chance(0.3) && tipo !== 4) a.indent = s.int(1, 8);
    if (s.chance(0.25) && tipo !== 4) a.align = s.um(['center', 'right', 'justify']);
    return a;
  };
  const textos = [
    'Olá',
    'mundo',
    'ação ç',
    '  dois espaços',
    'a < b > c & d',
    '"aspas"',
    'x y',
    '1.2.3',
    'ítem',
  ];
  return Array.from({ length: n }, () => {
    const ops: Op[] = [];
    for (let l = s.int(1, 6); l > 0; l--) {
      for (let t = s.int(1, 3); t > 0; t--) {
        if (s.chance(0.05)) ops.push({ insert: { image: PNG } });
        else ops.push({ insert: s.um(textos) + ' ', attributes: inline() });
      }
      ops.push({ insert: '\n', attributes: bloco() });
    }
    return ops;
  });
}

let navegador: Browser;
let pagina: Page;
let htmlDoQuill: string[] = [];
const [dom] = consultarPhp<string>([{ tipo: 'htmlDom' }]);

beforeAll(async () => {
  navegador = await chromium.launch({ chromiumSandbox: false });
  pagina = await navegador.newPage();
  await pagina.setContent('<!DOCTYPE html><html><body><div id="editor"></div></body></html>');
  await pagina.addScriptTag({ path: QUILL_JS });
  const deltas = [...deltasDaBarra(), ...deltasSorteados(400)];
  htmlDoQuill = await pagina.evaluate(
    ({ deltas, fontes, tamanhos }) => {
      const Q = window.Quill;
      // como o registerFormats do doc-editor.js
      const Font = Q.import('attributors/class/font');
      Font.whitelist = fontes;
      Q.register(Font, true);
      const Size = Q.import('attributors/class/size');
      Size.whitelist = tamanhos;
      Q.register(Size, true);
      const q = new Q(document.getElementById('editor'), {});
      return deltas.map((d) => {
        q.setContents(d);
        return q.root.innerHTML;
      });
    },
    { deltas, fontes: FONTES_PADRAO.map(slugFonte), tamanhos: TAMANHOS_FONTE_PADRAO.map(slugTamanho) },
  );
}, 60_000);

afterAll(async () => {
  await navegador?.close();
});

describe('HTML gravado pelo Quill 2.0.3 real × PHP', () => {
  it('o corpus tem os formatos da barra', () => {
    const tudo = htmlDoQuill.join('\n');
    for (const marca of [
      '<h1>',
      '<h4>',
      '<strong>',
      '<em>',
      '<u>',
      '<s>',
      'style="color: rgb(230, 0, 0);"',
      'style="background-color: rgb(255, 255, 0);"',
      '<sub>',
      '<sup>',
      'class="ql-align-center"',
      'data-list="ordered"',
      'data-list="checked"',
      'class="ql-indent-8"',
      '<blockquote>',
      'ql-code-block',
      'href="https://exemplo.org/a?b=1&amp;c=2"',
      'target="_blank"',
      '<img src="data:image/png;base64,',
      'class="ql-font-times-new-roman"',
      'class="ql-size-10pt"',
      '<span class="ql-ui" contenteditable="false"></span>',
      '&nbsp;',
    ]) {
      expect(tudo, marca).toContain(marca);
    }
  });

  it('caminhada sobre a mesma árvore: idêntica ao PHP', () => {
    const antes: NoJson[][] = [];
    const depois: NoJson[][] = [];
    for (const h of htmlDoQuill) {
      const corpo = corpoDoDocumento(filtroRapido(h));
      antes.push(exportarArvore(corpo));
      percorrer(corpo);
      depois.push(exportarArvore(corpo));
    }
    const [php] = consultarPhp<NoJson[][]>([{ tipo: 'htmlWalk', arvores: antes }]);
    for (let i = 0; i < htmlDoQuill.length; i++) expect(depois[i], htmlDoQuill[i]).toEqual(php![i]);
  });

  it('fim a fim: o mesmo texto que o HtmlSanitizer grava', () => {
    const [php] = consultarPhp<string[]>([{ tipo: 'htmlClean', valores: htmlDoQuill }]);
    // PHP 8.3 (libxml): NBSP como caractere; PHP 8.4 (HTML5): como &nbsp; — igual ao porte
    const comoOPhpLocal = (s: string) => (dom === 'libxml' ? s.replace(/&nbsp;/g, ' ') : s);
    for (let i = 0; i < htmlDoQuill.length; i++) {
      expect(comoOPhpLocal(sanitizarHtml(htmlDoQuill[i]!)), htmlDoQuill[i]).toBe(php![i]);
    }
  });

  it('o editor reabre o que gravou: sanitizar a saída do Quill é idempotente', () => {
    for (const h of htmlDoQuill) {
      const y = sanitizarHtml(h);
      expect(sanitizarHtml(y)).toBe(y);
    }
  });
});

describe('no navegador real: a saída do sanitizador não vira outra coisa (mXSS)', () => {
  it('Quill, corpus e milhares de casos sorteados: nada fora da lista; reparse estável no bem formado', async () => {
    const livres = (() => {
      const s = new Sorteio(20261203);
      return Array.from({ length: 3000 }, () => htmlLivre(s));
    })();
    const estaveis = (() => {
      const s = new Sorteio(4242);
      return Array.from({ length: 2000 }, () => htmlEstavel(s));
    })();
    const bemFormados = new Set([
      ...htmlDoQuill.map(sanitizarHtml),
      ...CORPUS_HTML.filter((c) => c.estavel).map((c) => sanitizarHtml(c.html)),
      ...estaveis.map(sanitizarHtml),
    ]);
    const saidas = [
      ...new Set([
        ...bemFormados,
        ...CORPUS_HTML.map((c) => sanitizarHtml(c.html)),
        ...livres.map(sanitizarHtml),
      ]),
    ];
    const permitidos = [
      'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins', 'sub', 'sup', 'small', 'mark',
      'span', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'a', 'img',
      'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col', 'dl', 'dt', 'dd', 'figure',
      'figcaption', 'section', 'article', 'header', 'footer', 'address', 'cite', 'q', 'abbr', 'kbd', 'samp', 'var',
      'time',
    ]; // prettier-ignore
    const r = await pagina.evaluate(
      ({ saidas, permitidos, atributos }) => {
        const okEl = new Set(permitidos);
        const okAt = new Set(atributos);
        return saidas.map((y) => {
          const t = document.createElement('template');
          t.innerHTML = y;
          const problemas: string[] = [];
          for (const el of t.content.querySelectorAll('*')) {
            const nome = el.localName;
            if (!okEl.has(nome) || el.namespaceURI !== 'http://www.w3.org/1999/xhtml')
              problemas.push(`elemento ${nome}`);
            for (const a of el.attributes) {
              if (!okAt.has(a.name) || /^on/i.test(a.name)) problemas.push(`atributo ${a.name}`);
              if (
                (a.name === 'href' || a.name === 'src') &&
                // eslint-disable-next-line no-control-regex
                /^\s*(javascript|vbscript|data:text)/i.test(a.value.replace(/[\x00-\x20]/g, ''))
              )
                problemas.push(`url ${a.value}`);
            }
          }
          return { problemas, volta: t.innerHTML };
        });
      },
      { saidas, permitidos, atributos: [...NOMES_DE_ATRIBUTO_PERMITIDOS] },
    );
    const falhas = r.flatMap((x, i) =>
      x.problemas.length ? [{ saida: saidas[i], problemas: x.problemas }] : [],
    );
    expect(falhas.slice(0, 3)).toEqual([]);
    const instaveis = saidas.filter((y, i) => bemFormados.has(y) && r[i]!.volta !== y);
    expect(instaveis.slice(0, 3)).toEqual([]);
    expect(saidas.length).toBeGreaterThan(4000);
  }, 60_000);
});
