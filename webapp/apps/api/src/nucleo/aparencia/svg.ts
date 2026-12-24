/**
 * Limpeza do SVG enviado como logo, logo claro, favicon ou fundo
 * (docs/porte-aparencia.md XA3, corrige PDA1 no app). Padrão a confirmar
 * pelo dono (§4, item 3): aceitar SVG só depois desta limpeza; se a revisão
 * achar um furo que não dê para fechar, SVG_ACEITO (catalogos.ts) vira falso.
 *
 * Por que um leitor próprio, e não expressões regulares nem uma biblioteca
 * de XML: o PHP limpava com regex e deixou passar `<s:script>` (prefixo de
 * espaço de nomes ligado ao SVG) e uma entidade de DTD que se expandia em
 * `<script>`. Uma biblioteca genérica aceitaria exatamente essas construções.
 * Aqui o texto é lido por um tokenizador XML RESTRITO, que recusa o que não
 * conhece, e o arquivo gravado é REESCRITO a partir da árvore lida — nunca o
 * original:
 *
 *  - recusado: DOCTYPE, entidade que não seja das cinco do XML ou numérica,
 *    CDATA, instrução de processamento (fora a declaração XML no começo),
 *    atributo sem aspas ou repetido, XML malformado, UTF-8 inválido, raiz que
 *    não seja `<svg>` sem prefixo, aninhamento acima de 256 ou mais de
 *    100 000 elementos, e o que só serve a ataque: `script`, `handler`,
 *    `listener`, animação (`animate*`, `set`), atributo de evento (`on*`) e
 *    qualquer `javascript:`;
 *  - descartado com o conteúdo: elemento com prefixo (inkscape:, sodipodi:,
 *    s:script…), elemento fora da lista de permissões (metadata,
 *    foreignObject, image, a, …) e comentário;
 *  - descartado: atributo fora da lista, atributo com prefixo (menos
 *    `xlink:href` e `xml:space`), `xmlns*` (o reescrito declara os seus);
 *  - referência só interna: `href`/`xlink:href` só `#id`; `url(…)` em
 *    atributo ou estilo só `url(#id)` — senão recusado;
 *  - atributo e estilo lidos como CSS pelo navegador (fill, mask, clip-path,
 *    filter, marker-*…): nenhum `\` (o escape de CSS faz `\75rl(` valer
 *    `url(`) e nenhuma função fora de uma lista fechada de cor, medida,
 *    transformação e filtro — `image-set('…')`, `-webkit-image-set`,
 *    `image()`, `cross-fade()` e `src()` buscam um endereço sem url()
 *    (revisão 1, seg1-02);
 *  - `<style>` e o atributo `style` passam pelo sanitizarCss (o mesmo filtro
 *    do CSS livre) e pela regra do `url(#id)`, com teto de
 *    TETO_CSS_DO_SVG caracteres somados no arquivo e recusa imediata do que o
 *    filtro teria de remover (`@`, `javascript:`, `expression(`…): o filtro
 *    roda até 60 voltas sobre o texto inteiro, e um `<style>` de 2 MB com
 *    camadas aninhadas prendia o processo por ~21 s (revisão 1, carga1-01).
 *    Com a recusa prévia, o texto chega ao filtro já estável (no máximo três
 *    voltas).
 */
import { sanitizarCss } from '@unificar/documentos';

const NS_SVG = 'http://www.w3.org/2000/svg';
const NS_XLINK = 'http://www.w3.org/1999/xlink';

/** Elementos de desenho aceitos (o resto é descartado com o conteúdo). */
const ELEMENTOS = new Set([
  'svg',
  'g',
  'defs',
  'title',
  'desc',
  'symbol',
  'use',
  'switch',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'textPath',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'pattern',
  'marker',
  'style',
  'filter',
  'feBlend',
  'feColorMatrix',
  'feComponentTransfer',
  'feComposite',
  'feDropShadow',
  'feFlood',
  'feFuncA',
  'feFuncB',
  'feFuncG',
  'feFuncR',
  'feGaussianBlur',
  'feMerge',
  'feMergeNode',
  'feMorphology',
  'feOffset',
]);

/** Elementos que só existem para atacar: o arquivo inteiro é recusado. */
const PROIBIDOS = new Set([
  'script',
  'handler',
  'listener',
  'set',
  'animate',
  'animateMotion',
  'animateTransform',
  'animateColor',
]);

/** Elementos em que um href `#id` faz sentido. */
const COM_REFERENCIA = new Set(['use', 'linearGradient', 'radialGradient', 'pattern', 'textPath', 'filter']);

/** Atributos de apresentação e geometria aceitos (os dos editores comuns). */
const ATRIBUTOS = new Set(
  (
    'id class style transform d x y x1 y1 x2 y2 cx cy r rx ry fx fy fr width height viewBox ' +
    'preserveAspectRatio points pathLength fill fill-opacity fill-rule stroke stroke-width ' +
    'stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset ' +
    'stroke-opacity opacity offset stop-color stop-opacity gradientUnits gradientTransform ' +
    'spreadMethod clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits ' +
    'patternUnits patternContentUnits patternTransform font-family font-size font-weight ' +
    'font-style font-variant font-stretch text-anchor dominant-baseline alignment-baseline ' +
    'baseline-shift letter-spacing word-spacing text-decoration writing-mode dx dy rotate ' +
    'textLength lengthAdjust startOffset method spacing display visibility overflow color ' +
    'version enable-background filter filterUnits primitiveUnits in in2 result stdDeviation ' +
    'mode operator k1 k2 k3 k4 values type flood-color flood-opacity radius tableValues ' +
    'slope intercept amplitude exponent markerWidth markerHeight refX refY orient markerUnits ' +
    'marker-start marker-mid marker-end vector-effect paint-order shape-rendering ' +
    'text-rendering color-interpolation color-interpolation-filters isolation mix-blend-mode ' +
    'media href'
  ).split(' '),
);

export class SvgRecusado extends Error {}

const recusar = (motivo: string): never => {
  throw new SvgRecusado(motivo);
};

interface No {
  nome: string;
  atributos: [string, string][];
  filhos: (No | string)[];
}

const NOME = /^[A-Za-z_][A-Za-z0-9_.-]*(?::[A-Za-z_][A-Za-z0-9_.-]*)?/;
const ENTIDADES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** Decodifica as cinco entidades do XML e as numéricas; outra entidade recusa o arquivo. */
function decodificar(texto: string): string {
  return texto.replace(/&([^;\s&<]*);?/g, (inteiro, corpo: string) => {
    if (!inteiro.endsWith(';')) recusar('& solto');
    if (Object.hasOwn(ENTIDADES, corpo)) return ENTIDADES[corpo]!;
    const m = /^#(?:x([0-9A-Fa-f]{1,6})|([0-9]{1,7}))$/.exec(corpo);
    if (!m) return recusar('entidade desconhecida');
    const cp = m[1] !== undefined ? parseInt(m[1], 16) : Number(m[2]);
    const valido =
      cp === 0x9 ||
      cp === 0xa ||
      cp === 0xd ||
      (cp >= 0x20 && cp <= 0xd7ff) ||
      (cp >= 0xe000 && cp <= 0x10ffff);
    if (!valido || (cp >= 0xfffe && cp <= 0xffff)) recusar('caractere inválido');
    return String.fromCodePoint(cp);
  });
}

const escaparTexto = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escaparAtributo = (t: string) =>
  escaparTexto(t)
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');

/** Lê o SVG inteiro: a árvore, ou SvgRecusado. */
function ler(fonte: string): No {
  let i = 0;
  const n = fonte.length;
  // BOM e espaços; a declaração XML só aqui, no começo.
  if (fonte.charCodeAt(0) === 0xfeff) i = 1;
  const pularEspacos = () => {
    while (i < n && /[ \t\r\n]/.test(fonte[i]!)) i++;
  };
  pularEspacos();
  if (fonte.startsWith('<?xml', i) && /[ \t\r\n?]/.test(fonte[i + 5] ?? '')) {
    const fim = fonte.indexOf('?>', i);
    if (fim < 0) recusar('declaração XML aberta');
    const decl = fonte.slice(i, fim);
    const cod = /encoding\s*=\s*["']([^"']*)["']/i.exec(decl);
    if (cod && !/^utf-?8$/i.test(cod[1]!)) recusar('codificação diferente de UTF-8');
    i = fim + 2;
  }

  const raizes: No[] = [];
  const pilha: No[] = [];
  let elementos = 0;

  const pularComentario = () => {
    const fim = fonte.indexOf('-->', i + 4);
    if (fim < 0) recusar('comentário aberto');
    if (fonte.slice(i + 4, fim).includes('--')) recusar('comentário malformado');
    i = fim + 3;
  };

  while (i < n) {
    const lt = fonte.indexOf('<', i);
    const texto = fonte.slice(i, lt < 0 ? n : lt);
    if (texto !== '') {
      if (pilha.length === 0) {
        if (/[^ \t\r\n]/.test(texto)) recusar('texto fora da raiz');
      } else {
        if (texto.includes(']]>')) recusar(']]> no texto');
        pilha[pilha.length - 1]!.filhos.push(decodificar(texto));
      }
    }
    if (lt < 0) break;
    i = lt;
    if (fonte.startsWith('<!--', i)) {
      pularComentario();
      continue;
    }
    // O DOCTYPE padrão do SVG 1.1 (o "Salvar como SVG" de editores antigos),
    // só antes da raiz e sem subconjunto interno — é nele que mora a entidade
    // do ataque (PDA1). Ele não vai para o arquivo reescrito.
    const doctype =
      /^<!DOCTYPE[ \t\r\n]+svg(?:[ \t\r\n]+PUBLIC[ \t\r\n]+"[^"<>[\]]*"[ \t\r\n]+"[^"<>[\]]*")?[ \t\r\n]*>/.exec(
        fonte.slice(i, i + 300),
      );
    if (doctype && raizes.length === 0 && pilha.length === 0) {
      i += doctype[0].length;
      continue;
    }
    if (fonte.startsWith('<!', i)) recusar('DOCTYPE, CDATA ou declaração');
    if (fonte.startsWith('<?', i)) recusar('instrução de processamento');
    if (fonte.startsWith('</', i)) {
      i += 2;
      const m = NOME.exec(fonte.slice(i, i + 200));
      if (!m) return recusar('fechamento malformado');
      i += m[0].length;
      pularEspacos();
      if (fonte[i] !== '>') recusar('fechamento malformado');
      i++;
      const aberto = pilha.pop();
      if (!aberto || aberto.nome !== m[0]) recusar('fechamento trocado');
      continue;
    }
    // Abertura
    i++;
    const m = NOME.exec(fonte.slice(i, i + 200));
    if (!m) return recusar('elemento malformado');
    const no: No = { nome: m[0], atributos: [], filhos: [] };
    i += m[0].length;
    const vistos = new Set<string>();
    let fechado = false;
    for (;;) {
      const antes = i;
      pularEspacos();
      if (fonte[i] === '>') {
        i++;
        break;
      }
      if (fonte.startsWith('/>', i)) {
        i += 2;
        fechado = true;
        break;
      }
      if (i === antes) recusar('atributo sem espaço antes');
      const a = NOME.exec(fonte.slice(i, i + 200));
      if (!a) return recusar('atributo malformado');
      i += a[0].length;
      pularEspacos();
      if (fonte[i] !== '=') recusar('atributo sem valor');
      i++;
      pularEspacos();
      const aspa = fonte[i];
      if (aspa !== '"' && aspa !== "'") return recusar('atributo sem aspas');
      const fim = fonte.indexOf(aspa, i + 1);
      if (fim < 0) recusar('atributo aberto');
      const cru = fonte.slice(i + 1, fim);
      if (cru.includes('<')) recusar('< em atributo');
      if (vistos.has(a[0])) recusar('atributo repetido');
      vistos.add(a[0]);
      no.atributos.push([a[0], decodificar(cru)]);
      i = fim + 1;
    }
    if (++elementos > 100_000) recusar('elementos demais');
    if (pilha.length === 0) {
      if (raizes.length > 0) recusar('mais de uma raiz');
      raizes.push(no);
    } else {
      pilha[pilha.length - 1]!.filhos.push(no);
    }
    if (!fechado) {
      pilha.push(no);
      if (pilha.length > 256) recusar('aninhamento fundo demais');
    }
  }
  if (pilha.length > 0) recusar('elemento não fechado');
  const raiz = raizes[0];
  if (!raiz || raiz.nome !== 'svg') return recusar('raiz não é <svg>');
  const ns = raiz.atributos.find(([k]) => k === 'xmlns')?.[1];
  if (ns !== undefined && ns !== NS_SVG) recusar('espaço de nomes da raiz não é o do SVG');
  return raiz;
}

/** Só referência interna: url(#id) (com ou sem aspas). Qualquer outro url( recusa. */
function conferirUrls(valor: string): void {
  const re = /url\s*\(/gi;
  for (let m = re.exec(valor); m; m = re.exec(valor)) {
    const resto = valor.slice(m.index + m[0].length);
    if (!/^\s*(['"]?)#[A-Za-z_][\w.:-]*\1\s*\)/.test(resto)) recusar('url() externo');
  }
}

/** O valor sem os caracteres de controle e espaços (U+0000 a U+0020), como o navegador os ignora num esquema. */
function semControles(v: string): string {
  // Uma substituição nativa (revisão 2, carga2-01): juntar caractere a
  // caractere, com 2 MB de atributo, era a maior parte do tempo do SVG.
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0020]+/g, '');
}

/**
 * As funções de CSS que um valor de desenho pode chamar: cor, conta,
 * transformação, filtro e curva de transição. Nenhuma busca endereço; o
 * url() tem regra própria (só `#id`, conferirUrls). Qualquer outra —
 * image-set, -webkit-image-set, image, cross-fade, element, src, paint… —
 * recusa o arquivo (revisão 1, seg1-02).
 */
const FUNCOES_DE_DESENHO = new Set(
  (
    'url rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix icc-color device-cmyk var calc ' +
    'min max clamp translate translatex translatey translatez translate3d scale scalex scaley ' +
    'scalez scale3d rotate rotatex rotatey rotatez rotate3d skew skewx skewy matrix matrix3d ' +
    'perspective blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate ' +
    'sepia cubic-bezier steps'
  ).split(' '),
);

/** [A-Za-z0-9_-]: o \w (sem /u) mais o hífen. */
function ehDoToken(c: number): boolean {
  return (
    (c >= 0x61 && c <= 0x7a) ||
    (c >= 0x41 && c <= 0x5a) ||
    (c >= 0x30 && c <= 0x39) ||
    c === 0x5f ||
    c === 0x2d
  );
}

/**
 * Toda função chamada no valor (nome colado ao "(", como o CSS lê um token
 * de função) tem de estar na lista fechada. "and (min-width…)" de um media
 * não é função.
 *
 * Revisão 2 (carga2-01): uma passada só. A expressão regular
 * /([A-Za-z_-][\w-]*)\(/g, sem âncora, recomeçava em cada letra de uma
 * sequência longa sem "(" e ia até o fim dela: tempo quadrático — um fill
 * de 100 KB de letras travava o processo inteiro por 8 s (todas as rotas,
 * as anônimas também), e 2 MB, por dezenas de minutos. Aqui cada sequência
 * máxima de [A-Za-z0-9_-] é lida uma vez; seguida de "(", o nome é o trecho
 * dela a partir do primeiro caractere que não é dígito — exatamente o que a
 * expressão regular casava (o `1abc(` dela examinava `abc`; uma sequência só
 * de dígitos não é nome).
 */
function conferirFuncoes(valor: string): void {
  const n = valor.length;
  let i = 0;
  while (i < n) {
    if (!ehDoToken(valor.charCodeAt(i))) {
      i++;
      continue;
    }
    const ini = i;
    while (i < n && ehDoToken(valor.charCodeAt(i))) i++;
    if (valor.charCodeAt(i) !== 0x28) continue;
    let p = ini;
    while (p < i && valor.charCodeAt(p) >= 0x30 && valor.charCodeAt(p) <= 0x39) p++;
    if (p === i) continue;
    const nome = valor.slice(p, i);
    if (!FUNCOES_DE_DESENHO.has(nome.toLowerCase())) recusar(`função ${nome}() em valor`);
  }
}

/**
 * Valor que nunca entra: javascript:, data:, expression(, \ (escape de CSS:
 * `\75rl(` e `u\rl(` valem `url(` para o navegador nos atributos de
 * apresentação), url() que não seja `#id` e função fora da lista fechada.
 */
function conferirValor(valor: string): void {
  if (valor.includes('\\')) recusar('escape de CSS em valor');
  const plano = semControles(valor).toLowerCase();
  if (plano.includes('javascript:') || plano.includes('vbscript:') || plano.includes('expression(')) {
    recusar('valor com script');
  }
  if (plano.includes('data:')) recusar('data: em atributo');
  conferirUrls(valor);
  conferirFuncoes(valor);
}

/** Teto do CSS (todos os `<style>` e atributos `style` somados) de um SVG. */
export const TETO_CSS_DO_SVG = 128 * 1024;

/**
 * O que o sanitizarCss teria de REMOVER (e por isso voltaria a percorrer o
 * texto inteiro, volta após volta): no SVG isso recusa o arquivo antes do
 * filtro. Sem `\` (recusado antes), sem `@` e sem estas palavras, o filtro
 * estabiliza em até três voltas.
 */
const PROIBIDO_NO_ESTILO =
  /@|<!--|-->|<\/style|<script|expression\(|javascript:|vbscript:|behavior:|-moz-binding|data:/i;

function limparEstilo(css: string, saida: Saida): string {
  if (css.includes('\\')) recusar('escape em estilo');
  saida.css += css.length;
  if (saida.css > TETO_CSS_DO_SVG) recusar('CSS demais no SVG');
  if (PROIBIDO_NO_ESTILO.test(css)) recusar('estilo com o que o filtro removeria');
  // As funções do texto original (recusa cedo, antes do filtro) e as do
  // filtrado (conferirValor): o filtro troca url() de fora por "none", e
  // "url(//x)(" vira "none(" — fora da lista. As duas leituras são lineares
  // (carga2-01).
  conferirFuncoes(css);
  const limpo = sanitizarCss(css);
  if (/@/.test(limpo)) recusar('regra @ em estilo');
  conferirValor(limpo);
  return limpo;
}

interface Saida {
  usaXlink: boolean;
  /** Caracteres de CSS já entregues ao filtro (teto: TETO_CSS_DO_SVG). */
  css: number;
}

function escrever(no: No, saida: Saida, raiz: boolean): string {
  let attrs = '';
  if (raiz) attrs += ` xmlns="${NS_SVG}"`;
  for (const [nome, valor] of no.atributos) {
    if (/^on/i.test(nome) || /:on/i.test(nome)) recusar('atributo de evento');
    if (nome === 'xmlns' || nome.startsWith('xmlns:')) continue;
    if (nome === 'xml:space') {
      if (valor === 'preserve' || valor === 'default') attrs += ` xml:space="${valor}"`;
      continue;
    }
    if (nome === 'href' || nome === 'xlink:href') {
      if (!COM_REFERENCIA.has(no.nome) || !/^#[A-Za-z_][\w.:-]*$/.test(valor)) {
        recusar('referência que não é interna');
      }
      if (nome === 'xlink:href') saida.usaXlink = true;
      attrs += ` ${nome}="${escaparAtributo(valor)}"`;
      continue;
    }
    if (nome.includes(':') || !ATRIBUTOS.has(nome)) continue;
    if (nome === 'style') {
      const limpo = limparEstilo(valor, saida);
      if (limpo !== '') attrs += ` style="${escaparAtributo(limpo)}"`;
      continue;
    }
    conferirValor(valor);
    attrs += ` ${nome}="${escaparAtributo(valor)}"`;
  }
  let conteudo = '';
  if (no.nome === 'style') {
    const css = no.filhos
      .map((f) => (typeof f === 'string' ? f : recusar('elemento dentro de <style>')))
      .join('');
    conteudo = escaparTexto(limparEstilo(css, saida));
  } else {
    for (const f of no.filhos) {
      if (typeof f === 'string') {
        conteudo += escaparTexto(f);
        continue;
      }
      if (PROIBIDOS.has(f.nome) || PROIBIDOS.has(f.nome.replace(/^[^:]*:/, ''))) recusar(`<${f.nome}>`);
      // Com prefixo (inkscape:, sodipodi:, s:script…) ou fora da lista: fora, com o conteúdo.
      if (f.nome.includes(':') || !ELEMENTOS.has(f.nome)) continue;
      conteudo += escrever(f, saida, false);
    }
  }
  return `<${no.nome}${attrs}>${conteudo}</${no.nome}>`;
}

/** Procura, na árvore inteira (inclusive no que seria descartado), o que só serve a ataque. */
function varrerProibidos(no: No): void {
  for (const f of no.filhos) {
    if (typeof f === 'string') continue;
    const local = f.nome.replace(/^[^:]*:/, '');
    if (PROIBIDOS.has(local)) recusar(`<${f.nome}>`);
    for (const [nome, valor] of f.atributos) {
      if (/^on/i.test(nome.replace(/^[^:]*:/, ''))) recusar('atributo de evento');
      if (/javascript:/i.test(semControles(valor))) recusar('valor com script');
    }
    varrerProibidos(f);
  }
}

/**
 * O SVG reescrito (UTF-8, com a declaração XML), ou null quando não dá para
 * confiar — a rota responde "SVG inválido ou com conteúdo não permitido.".
 */
export function limparSvg(bytes: Uint8Array): string | null {
  let fonte: string;
  try {
    fonte = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  try {
    const raiz = ler(fonte);
    varrerProibidos(raiz);
    for (const [nome, valor] of raiz.atributos) {
      if (/^on/i.test(nome)) recusar('atributo de evento');
      if (/javascript:/i.test(valor)) recusar('valor com script');
    }
    const saida: Saida = { usaXlink: false, css: 0 };
    let corpo = escrever(raiz, saida, true);
    if (saida.usaXlink)
      corpo = corpo.replace(`<svg xmlns="${NS_SVG}"`, `<svg xmlns="${NS_SVG}" xmlns:xlink="${NS_XLINK}"`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n${corpo}\n`;
  } catch (e) {
    if (e instanceof SvgRecusado) return null;
    throw e;
  }
}
