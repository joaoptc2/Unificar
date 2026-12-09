/**
 * Porte de Core\HtmlSanitizer (core/src/HtmlSanitizer.php): lista de
 * permissão por DOM para o HTML do editor de documentos — conteúdo, capa,
 * cabeçalho, rodapé e modelo de capa dos layouts.
 *
 * O PHP 8.4 de produção usa Dom\HTMLDocument (parser HTML5 do lexbor); o
 * porte usa o parse5, que implementa o MESMO algoritmo da especificação
 * HTML. As três partes, e como cada uma é conferida contra o PHP:
 *
 *   1. filtroRapido (quickFilter): as quatro regex do PHP, com a semântica
 *      do PCRE sem /u (\s e \w só ASCII, /i só ASCII). As duas primeiras são
 *      percorridas à mão, sem retrocesso: com a regex, um texto com milhares
 *      de "<script" sem fechamento custava tempo quadrático — 16 MB de
 *      documento travariam o processo do Node. Resultado idêntico (diferencial
 *      com milhares de casos aleatórios).
 *   2. percorrer (walk/attrs): a mesma decisão nó a nó — remover com o
 *      conteúdo, desembrulhar, filtrar atributos. O diferencial monta a MESMA
 *      árvore dos dois lados e compara o resultado da caminhada do PHP com a
 *      do porte, independente de qual parser montou a árvore.
 *   3. serializar (innerHTML): o algoritmo de serialização de fragmento da
 *      especificação, com os escapes do serializador do PHP 8.4: no texto,
 *      & < > e U+00A0; nos atributos, & U+00A0 e aspas (o PHP 8.4 não escapa
 *      < e > dentro de atributos — o parse5 8 escapa, por isso o serializador
 *      é próprio).
 *
 * O PHP 8.3 (só o ambiente local) cai no DOMDocument do libxml, que monta
 * outra árvore para HTML malformado: ali a comparação fim a fim só vale para
 * HTML bem formado (docs/piloto-intranet.md, §6.1).
 */
import { parse, type DefaultTreeAdapterTypes as T } from 'parse5';
import { minusculasAscii, trimPhp } from './php';

// prettier-ignore
const PERMITIDOS = new Set([
  'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins', 'sub', 'sup', 'small', 'mark',
  'span', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'a', 'img',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col', 'dl', 'dt', 'dd',
  'figure', 'figcaption', 'section', 'article', 'header', 'footer', 'address', 'cite', 'q', 'abbr', 'kbd',
  'samp', 'var', 'time',
]);

/** Removidos COM o conteúdo (ativos ou não textuais). */
// prettier-ignore
const REMOVIDOS = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'svg', 'math',
  'template', 'noscript', 'meta', 'link', 'base', 'form', 'input', 'button', 'select', 'textarea',
  'option', 'title', 'head', 'xml', 'video', 'audio', 'source', 'track', 'canvas', 'map', 'area', 'slot',
  'portal',
]);

const ATRIBUTOS_GLOBAIS = ['class', 'style', 'title', 'dir', 'lang', 'align', 'valign', 'width', 'height'];
const ATRIBUTOS: Record<string, readonly string[]> = {
  a: ['href', 'target', 'rel', 'name'],
  img: ['src', 'alt'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan', 'scope'],
  ol: ['start', 'type'],
  li: ['value', 'data-list'],
  col: ['span'],
  colgroup: ['span'],
  time: ['datetime'],
};
const NUMERICOS = new Set(['colspan', 'rowspan', 'width', 'height', 'start', 'value', 'span']);

/** Todos os nomes de atributo que algum elemento aceita (usado pelo teste diferencial). */
export const NOMES_DE_ATRIBUTO_PERMITIDOS: ReadonlySet<string> = new Set([
  ...ATRIBUTOS_GLOBAIS,
  ...Object.values(ATRIBUTOS).flat(),
]);

// \s do PCRE sem /u: espaço, \t, \n, \v (0x0B), \f, \r.
const S = '[ \\t\\n\\x0B\\f\\r]';
const NOMES_FILTRO_1 = ['script', 'iframe', 'object', 'embed', 'form', 'style'];
const ABERTURA_1 = new RegExp(`<${S}*(script|iframe|object|embed|form|style)(?![A-Za-z0-9_])`, 'gi');
const ABERTURA_2 = new RegExp(`<${S}*(script|iframe|object|embed|form)(?![A-Za-z0-9_])`, 'gi');
const FECHAMENTO = new RegExp(`<${S}*/${S}*(script|iframe|object|embed|form|style)${S}*>`, 'gi');
const EVENTO = new RegExp(`${S}on[A-Za-z0-9_]+${S}*=${S}*("[^"]*"|'[^']*'|[^ \\t\\n\\x0B\\f\\r>]+)`, 'gi');
/**
 * Quarta regex do quickFilter:
 *   #\s(href|src)\s*=\s*(["']?)\s*javascript:[^"'>\s]*\2#i
 * escrita como \s*(?:(["'])\s*)?: a mesma linguagem e a mesma preferência de
 * casamento (sem aspa, "\s*\s*" é "\s*"; o grupo sem casar vale vazio na
 * retrorreferência, como o grupo vazio do PHP), mas sem os dois \s* seguidos
 * — que, diante de "href=" e milhares de espaços sem "javascript:" depois,
 * tentavam cada divisão dos espaços entre os dois (tempo quadrático: 64 mil
 * espaços custavam ~1,7 s por sanitização).
 */
const JAVASCRIPT = new RegExp(
  `${S}(href|src)${S}*=${S}*(?:(["'])${S}*)?javascript:[^"'> \\t\\n\\x0B\\f\\r]*\\2`,
  'gi',
);

/**
 * Primeira regex do quickFilter:
 *   #<\s*(script|iframe|object|embed|form|style)\b[^>]*>.*?<\s*\/\s*\1\s*>#is
 * Para cada abertura (que termina no primeiro '>'), o fechamento é o
 * primeiro "</nome>" do MESMO nome a partir dali; sem fechamento, a regex
 * falha naquela posição e tenta a seguinte — aqui também.
 */
function removerBlocos(html: string): string {
  const fechamentos = new Map<string, { inicio: number; fim: number }[]>(NOMES_FILTRO_1.map((n) => [n, []]));
  FECHAMENTO.lastIndex = 0;
  for (let m = FECHAMENTO.exec(html); m; m = FECHAMENTO.exec(html)) {
    fechamentos.get(minusculasAscii(m[1]!))!.push({ inicio: m.index, fim: m.index + m[0].length });
  }
  const ponteiros = new Map<string, number>(NOMES_FILTRO_1.map((n) => [n, 0]));
  let saida = '';
  let copiadoAte = 0;
  ABERTURA_1.lastIndex = 0;
  for (let m = ABERTURA_1.exec(html); m; m = ABERTURA_1.exec(html)) {
    const nome = minusculasAscii(m[1]!);
    const maior = html.indexOf('>', m.index + m[0].length);
    if (maior < 0) {
      ABERTURA_1.lastIndex = m.index + 1;
      continue;
    }
    const lista = fechamentos.get(nome)!;
    let i = ponteiros.get(nome)!;
    while (i < lista.length && lista[i]!.inicio < maior + 1) i++;
    ponteiros.set(nome, i);
    const f = lista[i];
    if (!f) {
      ABERTURA_1.lastIndex = m.index + 1;
      continue;
    }
    saida += html.slice(copiadoAte, m.index);
    copiadoAte = f.fim;
    ABERTURA_1.lastIndex = f.fim;
  }
  return saida + html.slice(copiadoAte);
}

/** Segunda regex: #<\s*(script|iframe|object|embed|form)\b[^>]*\/?\s*>#i — a tag solta, até o primeiro '>'. */
function removerAberturasSoltas(html: string): string {
  let saida = '';
  let copiadoAte = 0;
  ABERTURA_2.lastIndex = 0;
  for (let m = ABERTURA_2.exec(html); m; m = ABERTURA_2.exec(html)) {
    const maior = html.indexOf('>', m.index + m[0].length);
    if (maior < 0) {
      ABERTURA_2.lastIndex = m.index + 1;
      continue;
    }
    saida += html.slice(copiadoAte, m.index);
    copiadoAte = maior + 1;
    ABERTURA_2.lastIndex = maior + 1;
  }
  return saida + html.slice(copiadoAte);
}

/** HtmlSanitizer::quickFilter. */
export function filtroRapido(html: string): string {
  let h = removerBlocos(html);
  h = removerAberturasSoltas(h);
  h = h.replace(EVENTO, '');
  h = h.replace(JAVASCRIPT, ' $1="#"');
  return h;
}

// eslint-disable-next-line no-control-regex
const CONTROLES = /[\x00-\x1F\x7F]/g;
// eslint-disable-next-line no-control-regex
const DATA_IMAGEM = /^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);base64,[a-zA-Z0-9+/= \t\n\x0B\f\r]+$/i;

/**
 * HtmlSanitizer::url: relativas, http(s), mailto, tel e (só em src)
 * data:image/...;base64. null = atributo removido.
 */
export function urlPermitida(valor: string, ehSrc = false): string | null {
  const v = trimPhp(valor);
  if (v === '') return null;
  // eslint-disable-next-line no-control-regex
  const sonda = minusculasAscii(v.replace(/[\x00-\x20\x7F]+|\uFFFD/g, ''));
  const m = /^([a-z][a-z0-9+.-]*):/.exec(sonda);
  if (m) {
    const esquema = m[1]!;
    // O '$' do PCRE (sem o modificador D) também casa antes de um "\n" final;
    // como a classe já aceita "\n", o resultado é o mesmo com o '$' do JavaScript.
    if (esquema === 'data') return ehSrc && DATA_IMAGEM.test(v) ? v : null;
    if (!['http', 'https', 'mailto', 'tel'].includes(esquema)) return null;
  }
  return v.replace(CONTROLES, '');
}

/**
 * Além da lista do PHP: as funções que buscam ou desenham uma imagem sem
 * url() — image-set()/-webkit-image-set() aceitam o endereço em string,
 * cross-fade(), element(), image() e src() também — e qualquer "data:".
 * Nenhum formato do editor usa isso; um style com image-set('data:...')
 * passava pela conferência de megapixels do PDF e fazia o Chromium
 * decodificar uma imagem de 400 MP (achado seg-02, divergência D25).
 */
const ESTILO_PROIBIDO_ALEM_DO_PHP = /(image-set\(|cross-fade\(|element\(|image\(|src\(|data:)/;

/** HtmlSanitizer::style: '' = atributo removido. */
export function estiloPermitido(valor: string): string {
  const v = trimPhp(valor.replace(CONTROLES, ''));
  if (v === '') return '';
  // eslint-disable-next-line no-control-regex
  const sonda = minusculasAscii(v.replace(/[ \t\n\x0B\f\r]+/g, ''));
  if (/(url\(|expression|javascript:|vbscript:|@import|behavior|binding|<|>|\\)/.test(sonda)) return '';
  if (ESTILO_PROIBIDO_ALEM_DO_PHP.test(sonda)) return '';
  return v;
}

// ---------------------------------------------------------------------------
// Árvore
// ---------------------------------------------------------------------------

type No = T.ChildNode;
type Pai = T.ParentNode;

function ehElemento(n: No): n is T.Element {
  return 'tagName' in n;
}

function remover(pai: Pai, filho: No): void {
  const i = pai.childNodes.indexOf(filho);
  if (i >= 0) pai.childNodes.splice(i, 1);
  filho.parentNode = null;
}

/** HtmlSanitizer::walk — pós-ordem: os filhos antes, para poder remover e desembrulhar. */
export function percorrer(no: Pai): void {
  for (const filho of [...no.childNodes]) {
    if (ehElemento(filho)) {
      const tag = minusculasAscii(filho.tagName);
      if (REMOVIDOS.has(tag) || tag.includes(':')) {
        remover(no, filho);
        continue;
      }
      if (!PERMITIDOS.has(tag)) {
        percorrer(filho);
        const i = no.childNodes.indexOf(filho);
        const netos = filho.childNodes;
        for (const n of netos) n.parentNode = no;
        no.childNodes.splice(i, 1, ...netos);
        filho.childNodes = [];
        filho.parentNode = null;
        continue;
      }
      percorrer(filho);
      filtrarAtributos(filho, tag);
    } else if (filho.nodeName === '#comment') {
      remover(no, filho);
    }
  }
}

/** HtmlSanitizer::attrs. */
function filtrarAtributos(el: T.Element, tag: string): void {
  const aceitos = [...ATRIBUTOS_GLOBAIS, ...(ATRIBUTOS[tag] ?? [])];
  for (const { name, value } of [...el.attrs]) {
    const nome = minusculasAscii(name);
    const tirar = () => {
      el.attrs = el.attrs.filter((a) => a.name !== name);
    };
    if (!aceitos.includes(nome) || nome.startsWith('on')) {
      tirar();
      continue;
    }
    let novo: string;
    if (nome === 'href' || nome === 'src') {
      const u = urlPermitida(value, nome === 'src');
      if (u === null) {
        tirar();
        continue;
      }
      novo = u;
    } else if (nome === 'style') {
      novo = estiloPermitido(value);
      if (novo === '') {
        tirar();
        continue;
      }
    } else if (nome === 'class') {
      novo = trimPhp(value.replace(/[^A-Za-z0-9_\- ]+/g, ''));
      if (novo === '') {
        tirar();
        continue;
      }
    } else if (nome === 'target') {
      novo = value === '_blank' || value === '_self' ? value : '_blank';
    } else if (NUMERICOS.has(nome)) {
      novo = value.replace(/[^0-9%.]/g, '');
      if (novo === '') {
        tirar();
        continue;
      }
    } else {
      novo = value.replace(CONTROLES, '');
    }
    if (novo !== value) definirAtributo(el, name, novo);
  }
  if (tag === 'a' && el.attrs.find((a) => a.name === 'target')?.value === '_blank') {
    definirAtributo(el, 'rel', 'noopener noreferrer');
  }
}

/** setAttribute: mantém a posição de um atributo que já existe; senão acrescenta no fim. */
function definirAtributo(el: T.Element, nome: string, valor: string): void {
  const a = el.attrs.find((x) => x.name === nome);
  if (a) a.value = valor;
  else el.attrs.push({ name: nome, value: valor });
}

// ---------------------------------------------------------------------------
// Serialização (innerHTML do Dom\HTMLDocument do PHP 8.4)
// ---------------------------------------------------------------------------

// prettier-ignore
const VAZIOS = new Set([
  'area', 'base', 'basefont', 'bgsound', 'br', 'col', 'embed', 'frame', 'hr', 'img', 'input', 'keygen',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const TEXTO_CRU = new Set(['style', 'script', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext']);

function escaparTexto(t: string): string {
  return t.replace(/[&\u00A0<>]/g, (c) =>
    c === '&' ? '&amp;' : c === '\u00A0' ? '&nbsp;' : c === '<' ? '&lt;' : '&gt;',
  );
}

function escaparAtributo(t: string): string {
  return t.replace(/[&\u00A0"]/g, (c) => (c === '&' ? '&amp;' : c === '\u00A0' ? '&nbsp;' : '&quot;'));
}

/** Serialização de fragmento (HTML Standard, "serializing HTML fragments"). */
export function serializarFilhos(pai: Pai): string {
  let s = '';
  const tagPai = 'tagName' in pai ? pai.tagName : '';
  for (const n of pai.childNodes) {
    if (ehElemento(n)) {
      const nome = n.tagName;
      s += `<${nome}`;
      for (const a of n.attrs) s += ` ${a.name}="${escaparAtributo(a.value)}"`;
      s += '>';
      if (VAZIOS.has(nome)) continue;
      s += serializarFilhos((n as Partial<T.Template>).content ?? n);
      s += `</${nome}>`;
    } else if (n.nodeName === '#text') {
      const v = n.value;
      s += TEXTO_CRU.has(tagPai) ? v : escaparTexto(v);
    } else if (n.nodeName === '#comment') {
      s += `<!--${n.data}-->`;
    }
  }
  return s;
}

/**
 * Árvore do PHP: '<!DOCTYPE html><html><body>' + html + '</body></html>'
 * num documento HTML5, e o body dela. Scripting desligado: o conteúdo de
 * <noscript> vira marcação (e sai inteiro com ele), como num documento
 * montado por parser sem execução de script.
 */
export function corpoDoDocumento(html: string): T.Element {
  const doc = parse(`<!DOCTYPE html><html><body>${html}</body></html>`, { scriptingEnabled: false });
  const raiz = doc.childNodes.find((n): n is T.Element => ehElemento(n) && n.tagName === 'html')!;
  return raiz.childNodes.find((n): n is T.Element => ehElemento(n) && n.tagName === 'body')!;
}

/** HtmlSanitizer::clean. */
export function sanitizarHtml(html: string): string {
  if (trimPhp(html) === '') return '';
  const corpo = corpoDoDocumento(filtroRapido(html));
  percorrer(corpo);
  return serializarFilhos(corpo);
}

/**
 * Há "{{" dentro de alguma tag? Lê o HTML que o próprio sanitizador
 * serializou: no texto, '<' sai como "&lt;"; dentro da tag, só os valores
 * entre aspas duplas podem ter '>' (o '"' do valor sai como "&quot;").
 */
export function variavelDentroDeTag(html: string): boolean {
  if (!html.includes('{{')) return false;
  let dentro = false;
  let aspas = false;
  for (let k = 0; k < html.length; k++) {
    const c = html[k];
    if (!dentro) {
      if (c === '<') dentro = true;
    } else if (c === '{' && html[k + 1] === '{') {
      return true;
    } else if (aspas) {
      if (c === '"') aspas = false;
    } else if (c === '"') {
      aspas = true;
    } else if (c === '>') {
      dentro = false;
    }
  }
  return false;
}

/**
 * Confere de novo os elementos e atributos de um HTML que já passou pelo
 * sanitizador e depois recebeu texto de fora — as variáveis do layout
 * ({{titulo}}, {{autor}}...), substituídas DEPOIS da sanitização, como no
 * DocLayout do PHP. Um cabeçalho <a href="{{titulo}}"> passa pelo filtro
 * ("{{titulo}}" parece endereço relativo) e um documento intitulado
 * "javascript:alert(1)//" virava href="javascript:..." no papel (achado
 * seg-06; só a CSP do papel impedia a execução).
 *
 * Devolve o PRÓPRIO texto quando a caminhada não muda nada — a saída de
 * sempre, byte a byte igual à do PHP —, ou o resultado da caminhada (o
 * atributo que não passa sai, como em qualquer outro caminho).
 */
export function refiltrarAtributos(html: string): string {
  const corpo = corpoDoDocumento(html);
  const antes = serializarFilhos(corpo);
  percorrer(corpo);
  const depois = serializarFilhos(corpo);
  return antes === depois ? html : depois;
}
