/**
 * DocLayout::placeholders(): as variáveis do cabeçalho, do rodapé e da capa
 * ({{titulo}}, {{data}}, {{logo}}...). Valores escapados com o core_e() e
 * substituição única pelo strtr() do PHP: em cada posição vale a chave mais
 * longa, e o que já foi substituído não é examinado de novo — um título
 * "{{autor}}" aparece como texto, não vira o nome do autor.
 */
import { escaparHtml } from './php';
import { vazioPhp, type LayoutDocumento } from './layout';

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

/** strtr($texto, $mapa) do PHP com chaves não vazias. */
export function strtrPhp(entrada: string, mapa: Record<string, string>): string {
  const chaves = Object.keys(mapa)
    .filter((k) => k !== '')
    .sort((a, b) => b.length - a.length);
  if (chaves.length === 0) return entrada;
  const primeiros = new Set(chaves.map((k) => k[0]!));
  let saida = '';
  let i = 0;
  while (i < entrada.length) {
    const c = entrada[i]!;
    if (primeiros.has(c)) {
      const k = chaves.find((x) => entrada.startsWith(x, i));
      if (k !== undefined) {
        saida += mapa[k];
        i += k.length;
        continue;
      }
    }
    saida += c;
    i++;
  }
  return saida;
}

export function mapaDeVariaveis(
  layout: Pick<LayoutDocumento, 'logoPath'>,
  meta: MetaPapel,
  ctx: ContextoVariaveis,
): Record<string, string> {
  const logo = vazioPhp(layout.logoPath)
    ? ''
    : `<img src="${escaparHtml(ctx.urlDe(layout.logoPath!))}" alt="Logo" style="max-height:14mm">`;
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
