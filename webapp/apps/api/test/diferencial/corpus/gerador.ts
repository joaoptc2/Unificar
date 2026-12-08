/**
 * Gerador de casos aleatórios com semente fixa (docs/piloto-intranet.md,
 * §6.3, "fuzz semeado"): pega diferenças de regex (PCRE × JavaScript), de
 * caminhada e de escape que um corpus escrito à mão não pega. A semente é
 * fixa — a mesma execução gera sempre os mesmos casos, e uma falha é
 * reproduzível pelo índice do caso.
 */

/** mulberry32: PRNG de 32 bits, pequeno e com boa distribuição para testes. */
export function prng(semente: number): () => number {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Sorteio {
  private readonly r: () => number;
  constructor(semente: number) {
    this.r = prng(semente);
  }
  int(min: number, max: number): number {
    return min + Math.floor(this.r() * (max - min + 1));
  }
  um<T>(lista: readonly T[]): T {
    return lista[Math.floor(this.r() * lista.length)]!;
  }
  chance(p: number): boolean {
    return this.r() < p;
  }
  varios(n: number, f: () => string, sep = ''): string {
    return Array.from({ length: n }, f).join(sep);
  }
}

// ---------------------------------------------------------------------------
// HTML livre (sopa de marcação: aberturas, fechamentos, lixo)
// ---------------------------------------------------------------------------

// prettier-ignore
const TAGS_LIVRES = [
  'p', 'span', 'div', 'a', 'img', 'b', 'strong', 'em', 'u', 's', 'li', 'ul', 'ol', 'table', 'tbody', 'tr', 'td',
  'th', 'thead', 'col', 'colgroup', 'h1', 'h3', 'pre', 'code', 'blockquote', 'br', 'hr', 'time', 'section',
  'script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'svg', 'math', 'template', 'noscript',
  'textarea', 'select', 'option', 'title', 'meta', 'link', 'base', 'video', 'source', 'xmp', 'plaintext',
  'font', 'center', 'details', 'summary', 'image', 'nobr', 'marquee', 'o:p', 'st1:place', 'x-y', 'body',
  'html', 'head', 'frameset', 'frame', 'mglyph', 'mtext', 'foreignObject', 'desc', 'SCRIPT', 'ScRiPt', 'IMG',
];

// prettier-ignore
const ATRIBUTOS_LIVRES = [
  'class', 'style', 'title', 'href', 'src', 'target', 'rel', 'name', 'alt', 'colspan', 'rowspan', 'width',
  'height', 'start', 'type', 'value', 'data-list', 'span', 'datetime', 'scope', 'align', 'valign', 'dir',
  'lang', 'onclick', 'onerror', 'ONLOAD', 'onmouseover', 'id', 'data-x', 'xmlns', 'srcdoc', 'formaction',
  'contenteditable', 'xlink:href', 'HREF', 'Style', 'on', 'one', 'a"b', "'", '=x',
];

// prettier-ignore
const VALORES = [
  'javascript:alert(1)', ' JaVaScRiPt:x', 'java\tscript:x', 'jav&#x61;script:x', 'http://x.exemplo/y?a=1&b=2',
  'https://x', '//x.exemplo/p', '/uploads/a.png', 'img.png', 'data:image/png;base64,iVBORw0KGgo=',
  'data:image/svg+xml;base64,PHN2Zz4=', 'DATA:IMAGE/GIF;BASE64,R0lG ODlh', 'data:text/html,<b>x</b>',
  'data:image/png;base64,ab\ncd', 'mailto:a@b.c', 'tel:+55', 'vbscript:x', 'ftp://x', 'color: red',
  'color: rgb(230, 0, 0);', 'url(x)', 'URL ( x )', 'width:expression(1)', 'beh/**/avior', 'a\\b', '@import',
  'x<y', 'a>b', 'a"b', "a'b", '&amp;', '&#106;', '&nbsp;', '\u00A0', '_blank', '_self', '_top', '12', '50%',
  '3px', '1e3', 'a b-c_d', 'ql-align-center ql-indent-2', 'ql-ui', 'bullet', 'ordered', '\u0001x\u001f',
  '\u007f', 'é', 'ção', '\uFFFD', 'x\u0000y', ' ', '', '0', 'noopener', 'binding', 'expression',
];

// prettier-ignore
const TEXTOS = [
  'texto', 'Procedimento', ' ', '  ', '&nbsp;', '&lt;', '&gt;', '&amp;', '&quot;', 'é', 'ção', '<', '>', '"', "'",
  '\n', '\t', '&#0;', '&#x1F600;', '&#106;', 'javascript:', 'onclick=x', '{{titulo}}', '\u00A0', '&', '&copy',
  'url(', '>x<', ']]>', '-->', '--!>', '\r\n',
];

function atributoLivre(s: Sorteio): string {
  const nome = s.um(ATRIBUTOS_LIVRES);
  if (s.chance(0.1)) return ` ${nome}`;
  const v = s.varios(s.int(1, 2), () => s.um(VALORES));
  const aspas = s.um(['"', "'", '', '"']);
  const val = aspas === '' ? v.replace(/[\s>]/g, '') || 'x' : v.split(aspas).join('');
  return `${s.um([' ', ' ', '\n', '  ', '\t', '/'])}${nome}${s.um(['=', '=', ' = '])}${aspas}${val}${aspas}`;
}

function tokenLivre(s: Sorteio): string {
  const k = s.int(0, 19);
  if (k <= 6) {
    const tag = s.um(TAGS_LIVRES);
    return `<${s.chance(0.05) ? ' ' : ''}${tag}${s.varios(s.int(0, 3), () => atributoLivre(s))}${s.chance(0.1) ? ' /' : ''}>`;
  }
  if (k <= 10) return `</${s.um(TAGS_LIVRES)}${s.chance(0.1) ? ' ' : ''}>`;
  if (k <= 15) return s.varios(s.int(1, 3), () => s.um(TEXTOS));
  // prettier-ignore
  return s.um([
    '<!-- c -->', '<!-->', '<!-- --!>', '<!--', '<![CDATA[x]]>', '<?php x ?>', '<!DOCTYPE x>', '<', '</', '<a ',
    '<script>alert(1)</script>', '<style>p{}</style>', '<img src=x onerror=alert(1)>', '<a href="javascript:x">',
    '<p title="</p><img src=x onerror=a>">', '<table><a>', '<select><style>', '<svg><p>', '<math><mi>',
  ]);
}

/** HTML arbitrário (para o filtro rápido, a caminhada e as propriedades). */
export function htmlLivre(s: Sorteio): string {
  return s.varios(s.int(1, 18), () => tokenLivre(s));
}

// ---------------------------------------------------------------------------
// HTML bem formado ("estável": libxml e HTML5 montam a mesma árvore)
// ---------------------------------------------------------------------------

// prettier-ignore
const TEXTO_SEGURO = [
  'Procedimento', 'operacional', 'padrão', 'ação', 'item 3.2', 'São Paulo', '(a)', 'x-y', 'R$ 10,00', '50%',
  '&amp;', '&lt;', '&gt;', 'a;b', "d'água", '"citação"', '{{titulo}}', 'javascript:', '#1', 'é',
];
const CLASSES = [
  'ql-align-center',
  'ql-indent-1',
  'ql-size-14pt ql-font-arial',
  'a b',
  'x<y',
  'MsoNormal',
  '',
];
// prettier-ignore
const ESTILOS = [
  'color: rgb(230, 0, 0);', 'background-color: #ff0', 'text-align:center', 'width: expression(1)',
  'background:url(x.png)', 'font-family: Arial', 'BEHAVIOR:x', 'color:\\72 ed', '',
];
const HREFS = [
  'https://exemplo.org/a',
  '/interno',
  'javascript:alert(1)',
  'mailto:a@b.c',
  'tel:123',
  'x.html',
  'vbscript:x',
  'ftp://x',
];
const SRCS = [
  '/uploads/a.png',
  'https://x.exemplo/i.gif',
  'data:image/png;base64,iVBORw0KGgo=',
  'data:text/html;base64,PHA+',
  'a.png',
];

function textoSeguro(s: Sorteio): string {
  return s.varios(s.int(1, 3), () => s.um(TEXTO_SEGURO), ' ');
}

function atributosSeguros(s: Sorteio, tag: string): string {
  let a = '';
  if (s.chance(0.3)) a += ` class="${s.um(CLASSES).replace('<', '')}"`;
  if (s.chance(0.3)) a += ` style="${s.um(ESTILOS)}"`;
  if (s.chance(0.15)) a += ` title="${s.um(['Título', 'a;b', "d'x", 'é'])}"`;
  if (s.chance(0.15)) a += ` onclick="alert(1)"`;
  if (s.chance(0.1)) a += ` id="i${s.int(1, 9)}"`;
  if (s.chance(0.1)) a += ` align="${s.um(['center', 'left', 'x'])}"`;
  if (tag === 'a') {
    a += ` href="${s.um(HREFS)}"`;
    if (s.chance(0.5)) a += ` target="${s.um(['_blank', '_self', '_top'])}"`;
    if (s.chance(0.3)) a += ` rel="${s.um(['nofollow', 'noopener'])}"`;
  }
  if (tag === 'img') a += ` src="${s.um(SRCS)}"` + (s.chance(0.5) ? ` alt="${s.um(['Logo', 'x'])}"` : '');
  if (tag === 'td' && s.chance(0.4)) a += ` colspan="${s.um(['2', '2x', 'a', '50%'])}"`;
  if (tag === 'li' && s.chance(0.5)) a += ` data-list="${s.um(['bullet', 'ordered', 'checked'])}"`;
  if (tag === 'ol' && s.chance(0.4)) a += ` start="${s.um(['3', 'x', '1.5'])}"`;
  return a;
}

// Sem <nobr> e <a> aninhados: no HTML5, um segundo <nobr>/<a> aberto dispara a
// "agência de adoção", que o libxml não tem — a árvore deixaria de ser a mesma.
const INLINE = [
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'sub',
  'sup',
  'small',
  'mark',
  'span',
  'code',
  'cite',
  'q',
  'abbr',
  'kbd',
  'samp',
  'var',
  'del',
  'ins',
  'font',
];

function inline(s: Sorteio, prof: number): string {
  const k = s.int(0, 9);
  if (k <= 3 || prof > 3) return textoSeguro(s);
  if (k === 4) return '<br>';
  if (k === 5) return `<img${atributosSeguros(s, 'img')}>`;
  if (k === 6) return `<a${atributosSeguros(s, 'a')}>${textoSeguro(s)}</a>`;
  const tag = s.um(INLINE);
  return `<${tag}${atributosSeguros(s, tag)}>${s.varios(s.int(1, 3), () => inline(s, prof + 1))}</${tag}>`;
}

function inlines(s: Sorteio, prof: number): string {
  return s.varios(s.int(1, 4), () => inline(s, prof));
}

function bloco(s: Sorteio, prof: number): string {
  const k = s.int(0, 13);
  const at = (t: string) => atributosSeguros(s, t);
  switch (k) {
    case 0:
    case 1:
    case 2:
      return `<p${at('p')}>${inlines(s, prof)}</p>`;
    case 3: {
      const h = `h${s.int(1, 6)}`;
      return `<${h}${at(h)}>${inlines(s, prof)}</${h}>`;
    }
    case 4:
      return prof > 2
        ? `<p>${textoSeguro(s)}</p>`
        : `<div${at('div')}>${s.varios(s.int(1, 3), () => bloco(s, prof + 1))}</div>`;
    case 5:
      return `<blockquote${at('blockquote')}>${inlines(s, prof)}</blockquote>`;
    case 6: {
      const l = s.um(['ul', 'ol']);
      return `<${l}${at(l)}>${s.varios(s.int(1, 3), () => `<li${at('li')}>${inlines(s, prof)}</li>`)}</${l}>`;
    }
    case 7:
      return (
        `<table${at('table')}><tbody>` +
        s.varios(
          s.int(1, 3),
          () => `<tr>${s.varios(s.int(1, 3), () => `<td${at('td')}>${inlines(s, prof)}</td>`)}</tr>`,
        ) +
        '</tbody></table>'
      );
    case 8:
      return `<pre${at('pre')}>${textoSeguro(s)}</pre>`;
    case 9:
      return '<hr>';
    case 10:
      return `<dl><dt>${textoSeguro(s)}</dt><dd>${inlines(s, prof)}</dd></dl>`;
    case 11:
      return s.um([
        '<script>alert(1)</script>',
        '<style>p{color:red}</style>',
        '<iframe src="https://x"></iframe>',
      ]);
    case 12:
      return `<p>${textoSeguro(s)}<!-- comentário --></p>`;
    default:
      return `<center>${inlines(s, prof)}</center>`;
  }
}

/** HTML bem formado em contexto válido: comparação fim a fim também com o PHP 8.3. */
export function htmlEstavel(s: Sorteio): string {
  return s.varios(s.int(1, 4), () => bloco(s, 0));
}

// ---------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------

// prettier-ignore
const PEDACOS_CSS = [
  '.doc-content p', '{', '}', ';', ' ', '\n', 'color:red', 'margin: 0', 'url(', 'URL(', ')', "'", '"',
  'x.png', '/uploads/a.png', '//terceiro.exemplo/p.gif', 'http://x/y', 'https://x', 'data:image/png;base64,iV',
  'data:image/jpg;base64,x', 'data:text/html,x', 'javascript:', 'JavaScript:', 'vbscript:', 'expression(',
  'exp/**/ression(', '@import', '@IMPORT', '@ import', '@@importimport', 'import', '\\40 import', '\\000040',
  '\\3c ', '\\3e', '\\0', '\\d800', '\\110000', '\\41', '\\', '</style', '</STYLE>', '<script', '<!--', '-->', '<',
  '>', '.a > p', 'h1 + p', '@media print', 'behavior:', 'behavior : url(x)', '-moz-binding', 'content:"</style>"',
  '\u0000', '\u0001', '\u0008', '\t', '\u000b', '\u000c', '\r', '\u007f', '@font-face{src:url(http://x)}',
  'url(\\\\host/x)', 'url( "a.png" )', "url('b.png')", 'url(a"b)', 'é', '  ', 'assets/x.png', '../x.png',
  './x.png', 'uploads/x.png', 'a/b.png', 'url()', 'url(\'\')', 'data:image/svg+xml;base64,PHN2Zz4=',
  // Endereço em string (image-set e afins), tab/quebra dentro do endereço e
  // o que muda onde termina uma função: colchetes, chaves e comentários.
  'image-set(', '-webkit-image-set(', 'IMAGE-SET(', 'src(', 'image(', ' 1x', '/\t/', '\\9', '\\a ', '\\d',
  '[', ']', '/*', '*/', 'img/fundo.png', 'data:image/svg+xml,%3Csvg%3E',
];

export function cssAleatorio(s: Sorteio): string {
  return s.varios(s.int(1, 14), () => s.um(PEDACOS_CSS));
}
