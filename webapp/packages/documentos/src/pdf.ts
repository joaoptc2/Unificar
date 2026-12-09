/**
 * Ajustes do papel SÓ para o PDF gerado no servidor (recurso novo, sem
 * paridade a manter com o PHP: a impressão do navegador continua com o
 * papel de sempre). O Chromium do servidor é um recurso de todos; o do
 * navegador de cada pessoa, não.
 *
 * Achados seg-10 e pdf2-02: o atributo style do conteúdo aceita qualquer
 * propriedade que não busque recursos (a regra do HtmlSanitizer::style), e
 * 37 bytes de '<div style="height:3000000mm">' faziam o Chromium paginar
 * até o prazo de 20 s, com ~725 MB; uma sombra enorme em cem folhas (6 KB)
 * também levava os 20 s. Aqui, antes de abrir o navegador, cada style do
 * papel perde:
 *
 *  - as propriedades que só custam pintura ou mudam a geometria sem nenhum
 *    formato do editor precisar delas (sombras, filtros, transformações,
 *    posicionamento, colunas, zoom, animações...);
 *  - as declarações com medidas absurdas (acima de ~2 m, ou de 1000 % /
 *    1000 vw), e as com calc()/var()/min()/max()/clamp() (que escondem
 *    a medida de verdade).
 *
 * O texto e a estrutura não mudam; o papel da tela e da impressão do
 * navegador também não.
 */

/** Propriedades fora do PDF do servidor (prefixos -webkit-/-moz- incluídos). */
const PROPRIEDADES_FORA = new Set([
  'box-shadow', 'text-shadow', 'filter', 'backdrop-filter', 'mix-blend-mode', 'isolation',
  'transform', 'transform-origin', 'transform-style', 'perspective', 'perspective-origin', 'translate',
  'rotate', 'scale', 'zoom', 'clip-path', 'mask', 'mask-image', 'mask-size', 'mask-repeat',
  'mask-position', 'mask-composite', 'position', 'top', 'right', 'bottom', 'left', 'inset', 'z-index',
  'columns', 'column-count', 'column-width', 'column-gap', 'column-rule', 'column-span', 'animation',
  'animation-name', 'animation-duration', 'transition', 'will-change', 'contain', 'content-visibility',
  'shape-outside', 'offset-path', 'counter-increment', 'counter-reset', 'counter-set', 'content',
]); // prettier-ignore

/** Fator para pixels CSS de cada unidade absoluta (96 px por polegada). */
const PX: Record<string, number> = {
  px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6,
}; // prettier-ignore
/** Medida absoluta máxima numa declaração: ~2,1 m (uma folha A0 tem 1,19 m). */
const PX_MAX = 8000;
/** Relativas à fonte (em, rem, ex, ch, lh): 16 px por unidade, na conta. */
const RELATIVA_MAX = 500;
/** Percentuais e unidades da janela. */
const PERCENTUAL_MAX = 1000;

const NUMERO_COM_UNIDADE = /(-?\d*\.?\d+(?:e[+-]?\d+)?)([a-z%]*)/gi;
const FUNCAO_ESCONDE_MEDIDA = /\b(calc|var|min|max|clamp|env|attr)\s*\(/i;

function medidaAbsurda(valor: string): boolean {
  if (FUNCAO_ESCONDE_MEDIDA.test(valor)) return true;
  for (const m of valor.matchAll(NUMERO_COM_UNIDADE)) {
    const n = Math.abs(Number(m[1]));
    if (!Number.isFinite(n)) return true;
    const u = m[2]!.toLowerCase();
    if (u in PX) {
      if (n * PX[u]! > PX_MAX) return true;
    } else if (['em', 'rem', 'ex', 'ch', 'lh', 'rlh', 'cap', 'ic'].includes(u)) {
      if (n > RELATIVA_MAX) return true;
    } else if (u === '%' || /^(vw|vh|vmin|vmax|vi|vb|svw|svh|lvw|lvh|dvw|dvh|cqw|cqh)$/.test(u)) {
      if (n > PERCENTUAL_MAX) return true;
    } else if (u === '' && n > PX_MAX) {
      // número sem unidade (line-height: 100000, font-weight...): o mesmo teto
      return true;
    }
  }
  return false;
}

/** Um style (já decodificado) sem as declarações caras ou absurdas. */
export function estiloParaPdf(estilo: string): string {
  const mantidas: string[] = [];
  for (const declaracao of estilo.split(';')) {
    const i = declaracao.indexOf(':');
    if (i < 0) continue;
    const nome = declaracao
      .slice(0, i)
      .trim()
      .toLowerCase()
      .replace(/^-(webkit|moz|ms|o)-/, '');
    const valor = declaracao.slice(i + 1);
    if (PROPRIEDADES_FORA.has(nome) || nome.startsWith('animation-') || nome.startsWith('transition-'))
      continue;
    if (medidaAbsurda(valor)) continue;
    mantidas.push(declaracao.trim());
  }
  return mantidas.join('; ');
}

const desescapar = (v: string) =>
  v
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
const escapar = (v: string) =>
  v.replace(/[&\u00a0"]/g, (c) => (c === '&' ? '&amp;' : c === '"' ? '&quot;' : '&nbsp;'));

/**
 * Aplica estiloParaPdf a todo atributo style de um HTML que saiu do
 * sanitizador (atributos sempre entre aspas duplas, com '"' escrito como
 * &quot;). Fora das tags nada muda: o texto "style=" de um parágrafo fica.
 */
export function estilosParaPdf(html: string): string {
  if (!html.includes('style="')) return html;
  const partes: string[] = [];
  let copiado = 0;
  let i = 0;
  const n = html.length;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    i = lt + 1;
    const c = html.charCodeAt(i);
    if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122))) continue;
    // dentro da tag: atributos nome="valor" até o '>' fora de aspas
    while (i < n && html[i] !== '>') {
      if (html[i] === '"') {
        const fim = html.indexOf('"', i + 1);
        if (fim < 0) return partes.join('') + html.slice(copiado);
        // o atributo é style se o nome logo antes do '=' for "style"
        if (html.slice(Math.max(0, i - 7), i).toLowerCase() === ' style=') {
          const novo = escapar(estiloParaPdf(desescapar(html.slice(i + 1, fim))));
          partes.push(html.slice(copiado, i + 1), novo);
          copiado = fim;
        }
        i = fim + 1;
        continue;
      }
      i++;
    }
  }
  partes.push(html.slice(copiado));
  return partes.join('');
}
