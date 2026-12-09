/**
 * Conferência das imagens ANTES de abrir o navegador (docs/piloto-intranet.md,
 * §5.3): uma página cheia de imagens enormes é o jeito barato de derrubar o
 * Chromium (uma imagem de 20 000 × 20 000 decodificada ocupa 1,6 GB). As
 * dimensões saem do cabeçalho do arquivo (image-size), sem decodificar.
 *
 * Toda URL data: de imagem do papel é lida como o navegador a lê (achado
 * seg-02): o tipo pode ter parâmetros (data:image/png;x=y;base64,...), o
 * corpo pode ter escapes %XX (o navegador os decodifica antes do base64) e
 * espaços (o base64 do navegador os ignora). Antes, a regex só reconhecia
 * "data:image/<tipo>;base64," seguido de base64 limpo, e um arquivo que não
 * desse para medir era ignorado — 506 KB de documento levavam o Chromium a
 * ~4,9 GB. Agora o que não dá para medir é RECUSADO (422), não ignorado.
 */
import { imageSize } from 'image-size';
import { ErroPdf } from './erros';

export interface LimitesImagens {
  megapixelsPorImagem: number;
  megapixelsNoTotal: number;
}

const SVG_BYTES_MAX = 2 * 1024 * 1024;
/** Até onde se procura a vírgula que fecha o tipo de uma URL data:. */
const TIPO_MAX = 256;
/** Fim do corpo de uma URL data: no papel: aspas do atributo ou da string CSS, parênteses, tags. */
const FIM_DO_CORPO = new Set(['"', "'", '(', ')', '<', '>']);
const ESPACO_ASCII = /[\t\n\f\r ]+/g;

/** Decodificação "%XX" do corpo de uma URL data: (o que não for escape válido fica como está). */
function bytesDoCorpo(corpo: string): Buffer {
  if (!corpo.includes('%')) return Buffer.from(corpo, 'latin1');
  const saida: number[] = [];
  for (let i = 0; i < corpo.length; i++) {
    const c = corpo.charCodeAt(i);
    if (c === 0x25 && /^[0-9A-Fa-f]{2}$/.test(corpo.slice(i + 1, i + 3))) {
      saida.push(parseInt(corpo.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      saida.push(c & 0xff);
    }
  }
  return Buffer.from(saida);
}

interface UrlDeImagem {
  svg: boolean;
  bytes: Buffer;
  /** Caracteres do corpo da URL no texto (para medir o texto fora das imagens). */
  tamanhoNoTexto: number;
}

/** Cada URL data: de imagem do texto (tipo image/... ou corpo em base64), já decodificada. */
function* urlsDeImagem(html: string): Generator<UrlDeImagem> {
  // Minúsculas só ASCII: o comprimento do texto não muda.
  const baixo = html.replace(/[A-Z]+/g, (m) => m.toLowerCase());
  let i = 0;
  for (;;) {
    const p = baixo.indexOf('data:', i);
    if (p < 0) return;
    i = p + 5;
    let virgula = -1;
    for (let k = i; k < Math.min(baixo.length, i + TIPO_MAX); k++) {
      const c = baixo[k]!;
      if (c === ',') {
        virgula = k;
        break;
      }
      if (FIM_DO_CORPO.has(c) || c === '\n') break;
    }
    if (virgula < 0) continue;
    const tipo = baixo.slice(i, virgula).replace(ESPACO_ASCII, '');
    const base64 = /;base64$/.test(tipo);
    const mime = tipo.split(';')[0]!;
    // "Data: 09/12/2026, ..." no texto não é imagem; só o tipo image/... ou o corpo em base64.
    if (!mime.startsWith('image/') && !base64) continue;
    let fim = virgula + 1;
    while (fim < html.length && !FIM_DO_CORPO.has(html[fim]!)) fim++;
    const corpo = bytesDoCorpo(html.slice(virgula + 1, fim));
    const tamanhoNoTexto = fim - virgula - 1;
    i = fim;
    const bytes = base64 ? Buffer.from(corpo.toString('latin1').replace(ESPACO_ASCII, ''), 'base64') : corpo;
    yield { svg: mime.includes('svg'), bytes, tamanhoNoTexto };
  }
}

/**
 * O tamanho do texto FORA dos corpos das imagens data: (em caracteres), sem
 * decodificar nada: a mesma medida de `bytesFora`, barata o bastante para o
 * texto cru do banco, antes de sanitizar (pdf2-03).
 */
export function bytesForaDasImagens(html: string): number {
  let fora = html.length;
  const baixo = html.replace(/[A-Z]+/g, (m) => m.toLowerCase());
  let i = 0;
  for (;;) {
    const p = baixo.indexOf('data:', i);
    if (p < 0) return fora;
    i = p + 5;
    let virgula = -1;
    for (let k = i; k < Math.min(baixo.length, i + TIPO_MAX); k++) {
      const c = baixo[k]!;
      if (c === ',') {
        virgula = k;
        break;
      }
      if (FIM_DO_CORPO.has(c) || c === '\n') break;
    }
    if (virgula < 0) continue;
    const tipo = baixo.slice(i, virgula).replace(ESPACO_ASCII, '');
    if (!tipo.split(';')[0]!.startsWith('image/') && !/;base64$/.test(tipo)) continue;
    let fim = virgula + 1;
    while (fim < html.length && !FIM_DO_CORPO.has(html[fim]!)) fim++;
    fora -= fim - virgula - 1;
    i = fim;
  }
}

/**
 * Confere as imagens e devolve também `bytesFora`: o tamanho do texto do
 * papel FORA dos corpos das imagens data: (em caracteres) — a medida barata
 * do quanto o Chromium vai paginar, usada para recusar antes de abrir o
 * navegador (achado pdf-01).
 */
export function conferirImagens(
  html: string,
  limites: LimitesImagens,
): { imagens: number; megapixels: number; bytesFora: number } {
  let total = 0;
  let imagens = 0;
  let bytesFora = html.length;
  for (const { svg, bytes, tamanhoNoTexto } of urlsDeImagem(html)) {
    bytesFora -= tamanhoNoTexto;
    if (bytes.length === 0) continue; // nada a decodificar
    imagens++;
    if (svg) {
      // SVG é rasterizado no tamanho exibido: o risco é o tamanho do texto.
      if (bytes.length > SVG_BYTES_MAX) throw new ErroPdf('imagens');
      continue;
    }
    let mp: number;
    try {
      const d = imageSize(bytes);
      mp = ((d.width ?? 0) * (d.height ?? 0)) / 1_000_000;
    } catch {
      // Não deu para ler o cabeçalho: o Chromium pode reconhecer o que o
      // image-size não reconhece. Na dúvida, recusa (antes: ignorava).
      throw new ErroPdf('imagens');
    }
    if (mp > limites.megapixelsPorImagem) throw new ErroPdf('imagens');
    total += mp;
    if (total > limites.megapixelsNoTotal) throw new ErroPdf('imagens');
  }
  return { imagens, megapixels: total, bytesFora };
}
