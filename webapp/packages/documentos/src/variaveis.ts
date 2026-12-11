/**
 * DocLayout::placeholders(): as variáveis do cabeçalho, do rodapé e da capa
 * ({{titulo}}, {{data}}, {{logo}}...). Valores escapados com o core_e() e
 * substituição única pelo strtr() do PHP: em cada posição vale a chave mais
 * longa, e o que já foi substituído não é examinado de novo — um título
 * "{{autor}}" aparece como texto, não vira o nome do autor.
 */
import { escaparHtml } from './php';
import { vazioPhp, type LayoutDocumento } from './layout';
import { bytesUtf8 } from './utf8';

/** O $meta do PHP. Números (versão) são escritos como o (string) do PHP. */
export interface MetaPapel {
  title?: string | number | null;
  author?: string | number | null;
  date?: string | number | null;
  version?: string | number | null;
  code?: string | number | null;
  sector?: string | number | null;
  subtitle?: string | number | null;
  extra?: Record<string, string | number> | null;
}

/** O que vem de fora do documento: marca, URLs e o relógio. */
export interface ContextoVariaveis {
  /** Branding::name(). */
  org: string;
  /** core_url(): caminho gravado (uploads/layouts/...) → URL. */
  urlDe: (caminho: string) => string;
  /** date('d/m/Y') de hoje, padrão de {{data}}. */
  hoje: string;
}

const texto = (v: string | number | null | undefined, padrao: string) =>
  escaparHtml(v === null || v === undefined ? padrao : String(v));

/**
 * A varredura do strtr() do PHP: chama `aCada(p, k)` em cada posição `p` em
 * que a chave `k` é trocada, da esquerda para a direita, sem examinar de
 * novo o que já foi trocado (em cada posição vale a chave mais longa).
 *
 * Pula de candidato em candidato (indexOf do primeiro caractere de cada chave,
 * com a próxima posição guardada). Antes copiava caractere a caractere: um
 * cabeçalho com 15 MB de imagem embutida custava ~1,5 s de laço de eventos em
 * CADA papel, mesmo com as partes do layout já no cache de sanitizados (item
 * 26 do piloto).
 */
function varrerStrtr(entrada: string, chavesDoMapa: string[], aCada: (p: number, k: string) => void): void {
  const chaves = chavesDoMapa.filter((k) => k !== '').sort((a, b) => b.length - a.length);
  if (chaves.length === 0) return;
  const primeiros = [...new Set(chaves.map((k) => k[0]!))];
  // próxima ocorrência de cada primeiro caractere a partir da posição atual (-1 = não há mais)
  const proxima = primeiros.map((c) => entrada.indexOf(c));
  let i = 0;
  for (;;) {
    let p = -1;
    for (let j = 0; j < primeiros.length; j++) {
      if (proxima[j]! !== -1 && proxima[j]! < i) proxima[j] = entrada.indexOf(primeiros[j]!, i);
      if (proxima[j]! !== -1 && (p === -1 || proxima[j]! < p)) p = proxima[j]!;
    }
    if (p === -1) return;
    const k = chaves.find((x) => entrada.startsWith(x, p));
    if (k === undefined) {
      i = p + 1;
      continue;
    }
    aCada(p, k);
    i = p + k.length;
  }
}

/**
 * strtr($texto, $mapa) do PHP com chaves não vazias. Copia os trechos sem
 * variável inteiros (slice); sem nenhuma variável, devolve o próprio texto.
 */
export function strtrPhp(entrada: string, mapa: Record<string, string>): string {
  let saida = '';
  let copiado = 0;
  varrerStrtr(entrada, Object.keys(mapa), (p, k) => {
    saida += entrada.slice(copiado, p) + mapa[k];
    copiado = p + k.length;
  });
  return copiado === 0 ? entrada : saida + entrada.slice(copiado);
}

/**
 * v3-carga_pdf-01: o tamanho em BYTES UTF-8 que strtrPhp(entrada, mapa)
 * TERIA, sem montar o texto. `tamanhos` diz os bytes UTF-8 de cada valor.
 * Uma capa de 1 MB com "{{titulo}}" repetido e um título cheio de aspas (cada
 * uma vira &quot;) dava um papel de 156 MB — medido aqui ANTES de montar.
 * §21.6: em bytes, não em String.length — 250 '€' no título (3 bytes cada)
 * numa capa de 104 000 "{{titulo}}" mediam ~26 M e o papel tinha ~78 MB.
 */
export function tamanhoDoStrtrPhp(entrada: string, tamanhos: Record<string, number>): number {
  return medirStrtrPhp(entrada, tamanhos).bytes;
}

/** tamanhoDoStrtrPhp e quantas trocas o strtr faria (0 = o texto sai como entrou). */
export function medirStrtrPhp(
  entrada: string,
  tamanhos: Record<string, number>,
): { bytes: number; trocas: number } {
  let bytes = bytesUtf8(entrada);
  let trocas = 0;
  const bytesDaChave = new Map<string, number>();
  varrerStrtr(entrada, Object.keys(tamanhos), (_p, k) => {
    let b = bytesDaChave.get(k);
    if (b === undefined) bytesDaChave.set(k, (b = bytesUtf8(k)));
    bytes += tamanhos[k]! - b;
    trocas++;
  });
  return { bytes, trocas };
}

/** O {{logo}} do papel: a imagem do logo do layout. */
export function htmlDoLogo(url: string): string {
  return `<img src="${escaparHtml(url)}" alt="Logo" style="max-height:14mm">`;
}

export function mapaDeVariaveis(
  layout: Pick<LayoutDocumento, 'logoPath'>,
  meta: MetaPapel,
  ctx: ContextoVariaveis,
): Record<string, string> {
  const logo = vazioPhp(layout.logoPath) ? '' : htmlDoLogo(ctx.urlDe(layout.logoPath!));
  const mapa: Record<string, string> = {
    '{{logo}}': logo,
    '{{org}}': escaparHtml(ctx.org),
    '{{titulo}}': texto(meta.title, ''),
    '{{autor}}': texto(meta.author, ''),
    '{{data}}': texto(meta.date, ctx.hoje),
    '{{versao}}': texto(meta.version, '1'),
    '{{codigo}}': texto(meta.code, ''),
    '{{setor}}': texto(meta.sector, ''),
    '{{subtitulo}}': texto(meta.subtitle, ''),
  };
  for (const [k, v] of Object.entries(meta.extra ?? {})) mapa[`{{${k}}}`] = escaparHtml(String(v));
  return mapa;
}

/** DocLayout::placeholders(). */
export function substituirVariaveis(
  html: string,
  layout: Pick<LayoutDocumento, 'logoPath'>,
  meta: MetaPapel,
  ctx: ContextoVariaveis,
): string {
  return strtrPhp(html, mapaDeVariaveis(layout, meta, ctx));
}
