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
import {
  Parser,
  defaultTreeAdapter,
  html as html5,
  type DefaultTreeAdapterMap,
  type DefaultTreeAdapterTypes as T,
  type TreeAdapter,
} from 'parse5';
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
const NOMES_FILTRO_1 = ['script', 'iframe', 'object', 'embed', 'form', 'style', 'select', 'math'];
const ABERTURA_1 = new RegExp(
  `<${S}*(script|iframe|object|embed|form|style|select|math)(?![A-Za-z0-9_])`,
  'gi',
);
const ABERTURA_2 = new RegExp(`<${S}*(script|iframe|object|embed|form|select|math)(?![A-Za-z0-9_])`, 'gi');
const FECHAMENTO = new RegExp(`<${S}*/${S}*(script|iframe|object|embed|form|style|select|math)${S}*>`, 'gi');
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
 *   #<\s*(script|iframe|object|embed|form|style|select|math)\b[^>]*>.*?<\s*\/\s*\1\s*>#is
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

/** Segunda regex: #<\s*(script|iframe|object|embed|form|select|math)\b[^>]*\/?\s*>#i — a tag solta, até o primeiro '>'. */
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

/**
 * HtmlSanitizer::quickFilter. select e math saem aqui, antes do parser, como
 * script e style (bloco inteiro e tag solta): o lexbor do PHP 8.4 segue a
 * regra nova do <select> da especificação HTML e o parse5 8.1.1 a antiga, e
 * o lexbor fecha um <h1> com um <mi> do MathML aberto — sem as duas tags, os
 * dois parsers montam a mesma árvore (docs/correcoes-php84.md, item 4).
 */
export function filtroRapido(html: string): string {
  let h = removerBlocos(html);
  h = removerAberturasSoltas(h);
  h = h.replace(EVENTO, '');
  h = h.replace(JAVASCRIPT, ' $1="#"');
  return h;
}

/**
 * HtmlSanitizer::imageAsImg: "<image" vira "<img" antes do parser (o que a
 * especificação manda o parser fazer). O lexbor do PHP 8.4 descarta a tag
 * dentro de tabela, fora de célula e de legenda, em vez de pôr a imagem
 * antes da tabela como o parse5; com a troca antes, a mesma árvore nos dois.
 * Só a tag: "<image" seguido de um fim de nome de tag do tokenizador.
 */
export function imagemComoImg(html: string): string {
  return html.replace(/<image(?=[\t\n\f\r />])/gi, '<img');
}

// eslint-disable-next-line no-control-regex
const CONTROLES = /[\x00-\x1F\x7F]/g;
// eslint-disable-next-line no-control-regex
const DATA_IMAGEM = /^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);base64,[a-zA-Z0-9+/= \t\n\x0B\f\r]+$/i;

/**
 * HtmlSanitizer::url: relativas, http(s), mailto, tel e (só em src)
 * data:image/...;base64. null = atributo removido. O resultado sai sem
 * controles e sem espaço nas pontas; o que sobra vazio é removido como o
 * vazio de entrada (um endereço só de controles, como "\x7f", virava
 * href="" e uma segunda passada o tirava — docs/correcoes-php84.md, item 5).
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
  const limpo = trimPhp(v.replace(CONTROLES, ''));
  return limpo === '' ? null : limpo;
}

/**
 * As funções que buscam ou desenham uma imagem sem url() — image-set() e
 * -webkit-image-set() aceitam o endereço em string, cross-fade(), element(),
 * image() e src() também — e qualquer "data:". Nenhum formato do editor usa
 * isso; um style com image-set('data:...') passava pela conferência de
 * megapixels do PDF e fazia o Chromium decodificar uma imagem de 400 MP
 * (achado seg-02). Era a divergência D25; desde 09/12/2026 o
 * HtmlSanitizer::style do PHP recusa o mesmo (a mesma saída nos dois).
 */
const ESTILO_SEM_URL = /(image-set\(|cross-fade\(|element\(|image\(|src\(|data:)/;

/** HtmlSanitizer::style: '' = atributo removido. */
export function estiloPermitido(valor: string): string {
  const v = trimPhp(valor.replace(CONTROLES, ''));
  if (v === '') return '';
  // eslint-disable-next-line no-control-regex
  const sonda = minusculasAscii(v.replace(/[ \t\n\x0B\f\r]+/g, ''));
  if (/(url\(|expression|javascript:|vbscript:|@import|behavior|binding|<|>|\\)/.test(sonda)) return '';
  if (ESTILO_SEM_URL.test(sonda)) return '';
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

/** Um elemento esperando os filhos serem percorridos (a caminhada é em pós-ordem). */
interface Quadro {
  pai: Pai;
  filhos: readonly No[];
  i: number;
  /** A nova lista de filhos do pai, montada numa passada só. */
  novos: No[];
  /** O que fazer com o pai quando os filhos acabarem (null = a raiz). */
  fim: { tag: string; desembrulhar: boolean } | null;
}

/**
 * HtmlSanitizer::walk — pós-ordem: os filhos antes, para poder remover e
 * desembrulhar. A mesma decisão nó a nó do PHP, com duas diferenças só de
 * forma (a saída é a mesma):
 *
 *  - pilha explícita em vez de recursão: 5 000 '<div>' aninhados (25 KB)
 *    estouravam a pilha do JavaScript ("Maximum call stack size exceeded")
 *    e davam erro 500 na gravação e em toda leitura do documento, inclusive
 *    na cópia pública (achado seg-13);
 *  - a lista de filhos de cada elemento é montada de novo numa passada, em
 *    vez de remover ou desembrulhar cada filho no lugar (indexOf + splice):
 *    com centenas de milhares de irmãos removidos (comentários, por exemplo),
 *    aquilo era tempo quadrático.
 */
export function percorrer(raiz: Pai): void {
  const pilha: Quadro[] = [{ pai: raiz, filhos: raiz.childNodes, i: 0, novos: [], fim: null }];
  while (pilha.length > 0) {
    const q = pilha[pilha.length - 1]!;
    if (q.i < q.filhos.length) {
      const filho = q.filhos[q.i++]!;
      if (ehElemento(filho)) {
        const tag = minusculasAscii(filho.tagName);
        if (REMOVIDOS.has(tag) || tag.includes(':')) {
          filho.parentNode = null;
          continue;
        }
        pilha.push({
          pai: filho,
          filhos: filho.childNodes,
          i: 0,
          novos: [],
          fim: { tag, desembrulhar: !PERMITIDOS.has(tag) },
        });
      } else if (filho.nodeName === '#comment') {
        filho.parentNode = null;
      } else {
        q.novos.push(filho);
      }
      continue;
    }
    // Os filhos de q.pai acabaram: a lista nova entra no lugar da antiga.
    pilha.pop();
    q.pai.childNodes = q.novos;
    for (const n of q.novos) n.parentNode = q.pai;
    const acima = pilha[pilha.length - 1];
    if (!q.fim || !acima) continue;
    const el = q.pai as T.Element;
    if (q.fim.desembrulhar) {
      // os netos (já percorridos) sobem para o lugar do elemento
      for (const n of el.childNodes) acima.novos.push(n);
      el.childNodes = [];
      el.parentNode = null;
    } else {
      filtrarAtributos(el, q.fim.tag);
      acima.novos.push(el);
    }
  }
}

/** HtmlSanitizer::attrs — numa passada (a lista nova substitui a antiga, na mesma ordem). */
function filtrarAtributos(el: T.Element, tag: string): void {
  const aceitos = [...ATRIBUTOS_GLOBAIS, ...(ATRIBUTOS[tag] ?? [])];
  const mantidos: T.Element['attrs'] = [];
  for (const a of el.attrs) {
    const { name, value } = a;
    const nome = minusculasAscii(name);
    if (!aceitos.includes(nome) || nome.startsWith('on')) continue;
    let novo: string;
    if (nome === 'href' || nome === 'src') {
      const u = urlPermitida(value, nome === 'src');
      if (u === null) continue;
      novo = u;
    } else if (nome === 'style') {
      novo = estiloPermitido(value);
      if (novo === '') continue;
    } else if (nome === 'class') {
      novo = trimPhp(value.replace(/[^A-Za-z0-9_\- ]+/g, ''));
      if (novo === '') continue;
    } else if (nome === 'target') {
      novo = value === '_blank' || value === '_self' ? value : '_blank';
    } else if (NUMERICOS.has(nome)) {
      novo = value.replace(/[^0-9%.]/g, '');
      if (novo === '') continue;
    } else {
      novo = value.replace(CONTROLES, '');
    }
    mantidos.push(novo === value ? a : { ...a, value: novo });
  }
  el.attrs = mantidos;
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

/**
 * O escape do atributo com '<' e '>' também (revisão 2 da Aparência,
 * seg2-01): o HTML continua o mesmo para o navegador, e um pós-processamento
 * por expressão regular não acha mais uma tag dentro do texto de um atributo.
 */
function escaparAtributoSemTags(t: string): string {
  return escaparAtributo(t).replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
}

/** Um elemento aberto na serialização: os filhos que faltam e a tag de fechamento. */
interface Aberto {
  filhos: readonly No[];
  i: number;
  tagPai: string;
  fechar: string;
}

/**
 * Serialização de fragmento (HTML Standard, "serializing HTML fragments"),
 * com pilha explícita (seg-13: a recursão estourava a pilha a partir de
 * ~5 000 níveis) e os pedaços juntados uma vez no fim.
 */
export function serializarFilhos(pai: Pai): string {
  return serializar(pai, escaparAtributo);
}

function serializar(pai: Pai, escaparValor: (t: string) => string): string {
  const partes: string[] = [];
  const pilha: Aberto[] = [
    { filhos: pai.childNodes, i: 0, tagPai: 'tagName' in pai ? pai.tagName : '', fechar: '' },
  ];
  while (pilha.length > 0) {
    const q = pilha[pilha.length - 1]!;
    if (q.i >= q.filhos.length) {
      pilha.pop();
      partes.push(q.fechar);
      continue;
    }
    const n = q.filhos[q.i++]!;
    if (ehElemento(n)) {
      const nome = n.tagName;
      let abre = `<${nome}`;
      for (const a of n.attrs) abre += ` ${a.name}="${escaparValor(a.value)}"`;
      partes.push(`${abre}>`);
      if (VAZIOS.has(nome)) continue;
      const conteudo = (n as Partial<T.Template>).content;
      pilha.push({
        filhos: (conteudo ?? n).childNodes,
        i: 0,
        // o conteúdo de um <template> é um fragmento: sem tag de pai
        tagPai: conteudo ? '' : nome,
        fechar: `</${nome}>`,
      });
    } else if (n.nodeName === '#text') {
      const v = n.value;
      partes.push(TEXTO_CRU.has(q.tagPai) ? v : escaparTexto(v));
    } else if (n.nodeName === '#comment') {
      partes.push(`<!--${n.data}-->`);
    }
  }
  return partes.join('');
}

/**
 * Teto de nós que o parser pode criar num HTML (elementos, textos,
 * comentários e atributos): ~1 milhão de nós são ~180 MB de árvore no heap.
 * O parse5 monta a árvore inteira na memória e, ao contrário do PHP-FPM (um
 * processo por pedido, memory_limit), aqui um processo atende todo mundo:
 * 8 MB de '<p>a</p>' passavam dos 512 MB de heap da unit e DERRUBAVAM a API
 * com todos os pedidos em andamento (achado seg-08), na gravação e na
 * leitura (a cópia pública sem login, inclusive). O que pesa é a densidade
 * de nós, não o tamanho: 15 MB de texto corrido são um nó só. E o tamanho da
 * entrada não serve de medida: a reconstrução dos elementos de formatação
 * do HTML5 cria nós que não estão no texto (1 000 '<b>' abertos repetidos a
 * cada '<div>x</div>'). Por isso a conta é feita pelo próprio parser, nó a
 * nó, e a montagem para no primeiro nó acima do teto.
 *
 * No PHP o mesmo documento estoura o memory_limit (256 MB) e dá erro 500 só
 * naquele pedido: o PHP 8.3 com libxml aguenta ~900 mil nós. Aqui, acima de
 * 600 mil (~170 MB de heap no pico), a recusa vira 422 com mensagem
 * (divergência D27). Um documento do Quill desse tamanho teria milhares de
 * páginas: nem o editor o abriria.
 */
export const NOS_HTML_MAX = 600_000;

/** O HTML passa do teto de nós: a gravação recusa com 422, a leitura também. */
export class HtmlPesadoDemais extends Error {
  constructor(readonly teto: number) {
    super(`HTML com mais de ${teto} nós`);
    this.name = 'HtmlPesadoDemais';
  }
}

const ehLetra = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const ehEspaco = (c: number) => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;

/**
 * Estimativa por cima, numa passada e sem montar nada, das aberturas de tag
 * e dos atributos: o tokenizador do parse5 junta TODOS os atributos de uma
 * tag antes de entregá-la ao adaptador, então '<p a0 a1 a2 ...>' com milhões
 * de nomes ocuparia centenas de MB antes da primeira conta do adaptador.
 * Conta cada '<' seguido de letra, '!', '/' ou '?' e, dentro de uma tag de
 * abertura, cada palavra separada por espaço fora de aspas.
 */
export function estimarNos(html: string): number {
  let nos = 0;
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0 || lt + 1 >= n) break;
    const c = html.charCodeAt(lt + 1);
    i = lt + 1;
    if (!ehLetra(c) && c !== 33 && c !== 47 && c !== 63) continue;
    nos++;
    if (!ehLetra(c)) continue;
    // dentro da tag de abertura, até o '>' fora de aspas
    let antesEspaco = false;
    while (i < n) {
      const d = html.charCodeAt(i);
      if (d === 62) break; // '>'
      if (d === 34 || d === 39) {
        const fim = html.indexOf(d === 34 ? '"' : "'", i + 1);
        i = fim < 0 ? n : fim + 1;
        antesEspaco = false;
        continue;
      }
      if (ehEspaco(d) || d === 47) antesEspaco = true;
      else if (antesEspaco) {
        nos++;
        antesEspaco = false;
      }
      i++;
    }
  }
  return nos;
}

/** O adaptador de árvore padrão do parse5, contando os nós que cria. */
function adaptadorComTeto(teto: number): TreeAdapter<DefaultTreeAdapterMap> {
  const base = defaultTreeAdapter;
  let nos = 0;
  const contar = (n: number) => {
    nos += n;
    if (nos > teto) throw new HtmlPesadoDemais(teto);
  };
  return {
    ...base,
    createElement(tagName, namespaceURI, attrs) {
      contar(1 + attrs.length);
      return base.createElement(tagName, namespaceURI, attrs);
    },
    createCommentNode(data) {
      contar(1);
      return base.createCommentNode(data);
    },
    insertText(pai, texto) {
      // texto colado ao texto anterior não cria nó (o parser junta)
      const ultimo = pai.childNodes[pai.childNodes.length - 1];
      if (!ultimo || !base.isTextNode(ultimo)) contar(1);
      base.insertText(pai, texto);
    },
    insertTextBefore(pai, texto, referencia) {
      const anterior = pai.childNodes[pai.childNodes.indexOf(referencia) - 1];
      if (!anterior || !base.isTextNode(anterior)) contar(1);
      base.insertTextBefore(pai, texto, referencia);
    },
    adoptAttributes(recebe, attrs) {
      contar(attrs.length);
      base.adoptAttributes(recebe, attrs);
    },
  };
}

/**
 * O "escopo de tabela" da especificação HTML termina num html, num table ou
 * num template (do HTML). O parse5 8.1.1 esquece o template: em
 * "<table><template><thead><table>", o segundo <table>, que a especificação
 * manda ignorar (não há tabela no escopo, o template a esconde), fechava a
 * tabela de fora e abria outra depois dela — "<table></table><table></table>"
 * no porte, "<table></table>" no PHP 8.4 (o lexbor segue a especificação).
 * As duas consultas do escopo de tabela são trocadas pela da especificação,
 * na mesma pilha (com ou sem o índice do parse5: slotBelow anda nos dois).
 * docs/correcoes-php84.md, item 4.
 */
function corrigirEscopoDeTabela(parser: Parser<DefaultTreeAdapterMap>): void {
  const pilha = parser.openElements;
  const adaptador = parser.treeAdapter;
  const { TAG_ID: TAG, NS } = html5;
  const noEscopo = (achou: (tag: html5.TAG_ID) => boolean): boolean => {
    for (let i = pilha.stackTop; i >= 0; i = pilha.slotBelow(i)) {
      if (adaptador.getNamespaceURI(pilha.items[i]! as T.Element) !== NS.HTML) continue;
      const tag = pilha.tagIDs[i]!;
      if (achou(tag)) return true;
      if (tag === TAG.TABLE || tag === TAG.TEMPLATE || tag === TAG.HTML) return false;
    }
    return true;
  };
  pilha.hasInTableScope = (alvo) => noEscopo((tag) => tag === alvo);
  pilha.hasTableBodyContextInTableScope = () =>
    noEscopo((tag) => tag === TAG.TBODY || tag === TAG.THEAD || tag === TAG.TFOOT);
}

/**
 * Árvore do PHP: '<!DOCTYPE html><html><body>' + html + '</body></html>'
 * num documento HTML5, e o body dela. Scripting desligado: o conteúdo de
 * <noscript> vira marcação (e sai inteiro com ele), como num documento
 * montado por parser sem execução de script. Lança HtmlPesadoDemais acima
 * de NOS_HTML_MAX nós. Só um parâmetro, de propósito: a função é passada a
 * `.map()`, que mandaria o índice como segundo argumento (um teto opcional
 * aqui virava teto 0 no primeiro item).
 */
export function corpoDoDocumento(html: string): T.Element {
  if (estimarNos(html) > NOS_HTML_MAX) throw new HtmlPesadoDemais(NOS_HTML_MAX);
  // O mesmo que o parse() do parse5 (Parser.parse), com o escopo de tabela corrigido.
  const parser = new Parser<DefaultTreeAdapterMap>({
    scriptingEnabled: false,
    treeAdapter: adaptadorComTeto(NOS_HTML_MAX),
  });
  corrigirEscopoDeTabela(parser);
  parser.tokenizer.write(`<!DOCTYPE html><html><body>${html}</body></html>`, true);
  const doc = parser.document;
  const raiz = doc.childNodes.find((n): n is T.Element => ehElemento(n) && n.tagName === 'html')!;
  return raiz.childNodes.find((n): n is T.Element => ehElemento(n) && n.tagName === 'body')!;
}

/**
 * HtmlSanitizer::clean. Lança HtmlPesadoDemais acima de NOS_HTML_MAX nós
 * (seg-08). Só um parâmetro: é usada como `lista.map(sanitizarHtml)`.
 */
export function sanitizarHtml(html: string): string {
  if (trimPhp(html) === '') return '';
  const corpo = corpoDoDocumento(imagemComoImg(filtroRapido(html)));
  percorrer(corpo);
  return serializarFilhos(corpo);
}

/**
 * O sanitizador com os links trocados na própria árvore (revisão 2 da
 * Aparência, seg2-01): o mural do Início guarda os links no formato do PHP
 * (`index.php?m=…`), e a troca pelo destino no app acontece aqui, no
 * atributo `href` de cada `<a>` já analisado e filtrado — nunca por
 * expressão regular sobre o HTML pronto. O sanitizador (como o do PHP)
 * deixa '<', '>' e aspas simples dentro de um atributo entre aspas duplas
 * (title, alt), e uma expressão regular achava um `<a href='…'>` dentro do
 * texto do title, reescrevia o valor com aspas duplas e fechava o title
 * antes da hora: o resto virava marcação (`<meta http-equiv=refresh>` para
 * outro site, campo de senha) no Início de todos. Aqui `trocar` recebe o
 * endereço como o navegador o lê (entidades já resolvidas) e o resultado é
 * serializado com escape, inclusive de '<' e '>' nos atributos. Os
 * endereços que `trocar` devolve são caminhos do próprio app.
 */
export function sanitizarHtmlTrocandoLinks(html: string, trocar: (href: string) => string | null): string {
  if (trimPhp(html) === '') return '';
  const corpo = corpoDoDocumento(imagemComoImg(filtroRapido(html)));
  percorrer(corpo);
  const pilha: Pai[] = [corpo];
  while (pilha.length > 0) {
    const pai = pilha.pop()!;
    for (const n of pai.childNodes) {
      if (!ehElemento(n)) continue;
      if (n.tagName === 'a') {
        const href = n.attrs.find((a) => a.name === 'href');
        const destino = href ? trocar(href.value) : null;
        if (href && destino !== null) href.value = destino;
      }
      pilha.push((n as Partial<T.Template>).content ?? n);
    }
  }
  return serializar(corpo, escaparAtributoSemTags);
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
