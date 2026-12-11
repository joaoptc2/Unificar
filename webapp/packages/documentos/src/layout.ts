/**
 * Catálogos e contas do Core\DocLayout que não dependem do banco nem do
 * parser: dimensões da página, fontes e tamanhos permitidos, classes do
 * editor (Quill) e a configuração do editor. Sem dependências pesadas: a
 * tela (editor) importa daqui (@unificar/documentos/layout).
 */
import { FONTES_PADRAO, TAMANHOS_FONTE_PADRAO, TAMANHOS_PAGINA } from '@unificar/shared';
import { addslashes, minusculasAscii, trimPhp } from './php';
import { bytesUtf8 } from './utf8';

/**
 * Um layout como a linha de intra_layouts (os nomes do schema Drizzle). Só
 * os campos que o motor lê; a linha inteira do banco serve.
 */
export interface LayoutDocumento {
  id?: number;
  name?: string;
  kind?: string | null;
  pageSize: string;
  orientation: string;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  headerHtml?: string | null;
  footerHtml?: string | null;
  headerHeight?: number | null;
  footerHeight?: number | null;
  coverHtml?: string | null;
  customCss?: string | null;
  fonts?: string | null;
  fontSizes?: string | null;
  defaultFont?: string | null;
  defaultFontSize?: string | null;
  logoPath?: string | null;
  backgroundPath?: string | null;
  coverBackgroundPath?: string | null;
  /**
   * Cabeçalho, rodapé e modelo de capa JÁ sanitizados por quem chama (o cache
   * de sanitizados da API, item 26 do piloto): o papel usa estes, sem
   * sanitizar de novo. Os campos crus continuam valendo para as regras que
   * olham o texto gravado (o "!empty(cover_html)" da capa, R68). Ausente = o
   * papel sanitiza (D5), como sempre.
   */
  partesSanitizadas?: Readonly<Record<CampoHtmlDoLayout, string>>;
  /**
   * O "!empty(cover_html)" do PHP já respondido por quem chama, sem o texto
   * cru: a API lê do layout só os tamanhos e o resumo das partes (até 16 MB
   * cada) e as partes sanitizadas pelo cache (§21.6, sondas ao vivo). Ausente
   * = vale vazioPhp(coverHtml), como sempre.
   */
  modeloDeCapaVazio?: boolean;
}

/** As partes HTML do layout que passam pelo sanitizador (D5). */
export type CampoHtmlDoLayout = 'headerHtml' | 'footerHtml' | 'coverHtml';

/** !empty() do PHP para um valor de coluna de texto: null, '' e '0' são vazios. */
export function vazioPhp(v: string | null | undefined): boolean {
  return v === null || v === undefined || v === '' || v === '0';
}

/** DocLayout::dims(): [largura, altura] em mm, já com a orientação. Tamanho desconhecido = A4. */
export function dimensoes(tamanho: string, orientacao: string): [number, number] {
  // Object.hasOwn: uma linha suja já gravada ("toString", "__proto__") cai no
  // A4, como no DocLayout::dims() — o acesso direto devolvia a função herdada
  // e o papel saía com "size: undefinedmm".
  const t = Object.hasOwn(TAMANHOS_PAGINA, tamanho)
    ? (TAMANHOS_PAGINA as Record<string, { largura: number; altura: number }>)[tamanho]!
    : TAMANHOS_PAGINA.A4;
  return orientacao === 'landscape' ? [t.altura, t.largura] : [t.largura, t.altura];
}

/** strval() do PHP sobre um valor do json_decode (precision = 14 nos números quebrados). */
function strvalPhp(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v === null || v === false || v === undefined) return '';
  if (v === true) return '1';
  if (typeof v === 'number') {
    if (Number.isSafeInteger(v)) return String(v);
    if (!Number.isFinite(v)) return v > 0 ? 'INF' : v < 0 ? '-INF' : 'NAN';
    const [mantissa, expoente] = v.toExponential(13).split('e') as [string, string];
    const exp = Number(expoente);
    if (exp < -4 || exp >= 15) {
      const m = mantissa.replace(/0+$/, '').replace(/\.$/, '.0');
      return `${m}E${exp < 0 ? '-' : '+'}${Math.abs(exp)}`;
    }
    return String(Number(v.toPrecision(14)));
  }
  return 'Array';
}

/** DocLayout::jsonList(): lista JSON (ou objeto) ou, se não for JSON, texto separado por vírgulas. */
function listaJson(bruto: string | null | undefined): string[] {
  if (typeof bruto !== 'string' || trimPhp(bruto) === '') return [];
  let lido: unknown;
  try {
    lido = JSON.parse(bruto);
  } catch {
    lido = undefined;
  }
  const itens =
    lido !== null && typeof lido === 'object'
      ? (Array.isArray(lido) ? lido : Object.values(lido)).map(strvalPhp)
      : bruto.split(',').map(trimPhp);
  return itens.filter((v) => trimPhp(v) !== '');
}

/** DocLayout::fontsOf(): fontes permitidas (padrão: todas). */
export function fontesDo(layout: LayoutDocumento | null | undefined): string[] {
  const l = listaJson(layout?.fonts);
  return l.length > 0 ? l : [...FONTES_PADRAO];
}

/** DocLayout::sizesOf(): tamanhos permitidos (padrão: todos). */
export function tamanhosDo(layout: LayoutDocumento | null | undefined): string[] {
  const l = listaJson(layout?.fontSizes);
  return l.length > 0 ? l : [...TAMANHOS_FONTE_PADRAO];
}

/** DocLayout::fontSlug(): "Times New Roman" → "times-new-roman". */
export function slugFonte(fonte: string): string {
  return minusculasAscii(trimPhp(fonte))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** DocLayout::sizeSlug(): "10.5pt" → "10-5pt". */
export function slugTamanho(tamanho: string): string {
  return minusculasAscii(trimPhp(tamanho)).replace(/[^a-z0-9]+/g, '-');
}

/** Tamanho de fonte como o papel o escreve no CSS: só [0-9a-z.]. */
export function tamanhoCss(tamanho: string): string {
  return minusculasAscii(tamanho).replace(/[^0-9a-z.]/g, '');
}

/**
 * Nome de fonte na gravação do layout: só letras, números, espaço e hífen,
 * aparado — a regra das "outras fontes" (admin_layouts.php), que passou a
 * valer também para as fontes marcadas e a fonte padrão (DocLayout::
 * cleanFontName no PHP). Antes essas duas só passavam por trim().
 */
export function nomeDeFonteLimpo(nome: string): string {
  return trimPhp(nome.replace(/[^\p{L}\p{N} -]/gu, ''));
}

/**
 * Nome de fonte dentro de uma string CSS entre aspas simples.
 *
 * O PHP usava addslashes() e "a'}</style><script>..." saía cru no papel
 * (achado da especificação, divergência D4). Aqui, e no PHP desde a correção
 * (DocLayout::cssString): o mesmo resultado do addslashes para um nome comum,
 * e '<' e os caracteres de controle (a quebra de linha encerraria a string
 * CSS) viram escapes CSS. Vale para as linhas gravadas antes do filtro da
 * gravação (nomeDeFonteLimpo).
 */
// eslint-disable-next-line no-control-regex
const PERIGOSOS_EM_STRING_CSS = /[<\x01-\x1F\x7F]/g;

export function stringCss(nome: string): string {
  return addslashes(nome.replace(/\0/g, '')).replace(
    PERIGOSOS_EM_STRING_CSS,
    (c) => `\\${c.charCodeAt(0).toString(16)} `,
  );
}

/**
 * DocLayout::fontCss(): classes do Quill para as fontes e tamanhos
 * permitidos — ".ql-font-arial{font-family:'Arial'}", ".ql-size-12pt{font-size:12pt}".
 */
export function cssDeFontes(fontes: readonly string[], tamanhos: readonly string[]): string {
  let css = '';
  for (const f of fontes) css += linhaDeFonte(f);
  for (const t of tamanhos) css += linhaDeTamanho(t);
  return css;
}

const linhaDeFonte = (f: string) => `.ql-font-${slugFonte(f)}{font-family:'${stringCss(f)}'}\n`;
const linhaDeTamanho = (t: string) => `.ql-size-${slugTamanho(t)}{font-size:${tamanhoCss(t)}}\n`;

/**
 * §21.6, item 3: os bytes UTF-8 de cssDeFontes, linha a linha, sem juntar o
 * CSS (medirPapel). intra_layouts.fonts e font_sizes são TEXT (até 64 KB):
 * cada nome vira uma linha de ~3× o que ocupa no JSON (em texto separado por
 * vírgulas, 2 bytes viram ~28) — até ~1 MB de CSS por coluna.
 */
export function bytesDeCssDeFontes(fontes: readonly string[], tamanhos: readonly string[]): number {
  let n = 0;
  for (const f of fontes) n += bytesUtf8(linhaDeFonte(f));
  for (const t of tamanhos) n += bytesUtf8(linhaDeTamanho(t));
  return n;
}

export interface ConfigDoEditor {
  fontes: string[];
  tamanhos: string[];
  fontePadrao: string;
  tamanhoPadrao: string;
  larguraFolhaMm: number;
  margemEsquerdaMm: number;
  margemDireitaMm: number;
}

/** DocLayout::editorConfig() (sem o $extra, que o contrato carrega em campos próprios). */
export function configDoEditor(layout: LayoutDocumento | null | undefined): ConfigDoEditor {
  return {
    fontes: fontesDo(layout),
    tamanhos: tamanhosDo(layout),
    fontePadrao: layout?.defaultFont ?? '',
    tamanhoPadrao: layout?.defaultFontSize ?? '',
    larguraFolhaMm: layout ? dimensoes(layout.pageSize, layout.orientation)[0] : 210,
    margemEsquerdaMm: layout ? layout.marginLeft : 15,
    margemDireitaMm: layout ? layout.marginRight : 15,
  };
}
