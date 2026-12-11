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
/**
 * O corpo inteiro, até o primeiro FIM_DO_CORPO, numa busca só da expressão
 * regular (sticky): ~5× mais rápida que andar caractere a caractere num
 * cabeçalho de 10 MB (~22 ms contra ~120 ms), e o PDF passa duas vezes pelos
 * corpos (a medida e conferirImagens).
 */
const CORPO = /[^"'()<>]*/y;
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

/**
 * Onde começa e termina cada URL data: de imagem do texto (tipo image/...
 * ou corpo em base64): a posição da vírgula, o fim do corpo e o tipo.
 *
 * v3-carga_pdf-02/05: sem cópia do papel. Antes, o texto inteiro passava por
 * replace(/[A-Z]+/g, fn) para ter uma cópia em minúsculas: sobre dezenas de
 * MB de base64 (o fundo do layout embutido três vezes), o V8 juntava cada
 * pedaço maiúsculo num FixedArray e esgotava o heap antes de qualquer
 * recusa. Agora "data:" é achado sem diferenciar maiúsculas (exec com
 * lastIndex, sem guardar nada) e só o tipo (até 256 caracteres) vai a
 * minúsculas.
 */
function* trechosDeImagem(html: string): Generator<{ tipo: string; virgula: number; fim: number }> {
  const DATA = /data:/gi;
  for (;;) {
    const achado = DATA.exec(html);
    if (!achado) return;
    const i = achado.index + 5;
    let virgula = -1;
    for (let k = i; k < Math.min(html.length, i + TIPO_MAX); k++) {
      const c = html[k]!;
      if (c === ',') {
        virgula = k;
        break;
      }
      if (FIM_DO_CORPO.has(c) || c === '\n') break;
    }
    if (virgula < 0) continue;
    const tipo = html.slice(i, virgula).toLowerCase().replace(ESPACO_ASCII, '');
    // "Data: 09/12/2026, ..." no texto não é imagem; só o tipo image/... ou o corpo em base64.
    if (!tipo.split(';')[0]!.startsWith('image/') && !/;base64$/.test(tipo)) continue;
    CORPO.lastIndex = virgula + 1;
    CORPO.exec(html); // sempre casa (às vezes vazio): o fim é onde parou
    const fim = CORPO.lastIndex;
    DATA.lastIndex = fim;
    yield { tipo, virgula, fim };
  }
}

/** Cada URL data: de imagem do texto, já decodificada. */
function* urlsDeImagem(html: string): Generator<UrlDeImagem> {
  for (const { tipo, virgula, fim } of trechosDeImagem(html)) {
    const base64 = /;base64$/.test(tipo);
    const cru = html.slice(virgula + 1, fim);
    let bytes: Buffer;
    if (base64 && !cru.includes('%') && !/[\t\n\f\r ]/.test(cru)) {
      // o caso comum (o editor e o PDF embutem base64 limpo): decodifica direto, sem cópias
      bytes = Buffer.from(cru, 'base64');
    } else {
      const corpo = bytesDoCorpo(cru);
      bytes = base64 ? Buffer.from(corpo.toString('latin1').replace(ESPACO_ASCII, ''), 'base64') : corpo;
    }
    yield { svg: tipo.split(';')[0]!.includes('svg'), bytes, tamanhoNoTexto: fim - virgula - 1 };
  }
}

/** As cinco entidades do XML e as numéricas, como o parser de XML do Chromium as lê. */
function decodificarXml(t: string): string {
  return t.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (todo, e: string) => {
    const ent = e.toLowerCase();
    if (ent.startsWith('#x')) return codigo(parseInt(ent.slice(2), 16), todo);
    if (ent.startsWith('#')) return codigo(parseInt(ent.slice(1), 10), todo);
    return { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[ent] ?? todo;
  });
}

function codigo(n: number, original: string): string {
  return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : original;
}

/** A única URL data: aceita dentro de um SVG: imagem raster em base64 limpo. */
const DATA_RASTER = /^data:image\/(png|jpe?g|gif|webp);base64,([a-z0-9+/=\s]+)$/i;
const HREF = /(?:^|[\s"'])(?:xlink:)?href\s*=\s*(["'])([\s\S]*?)\1/gi;

/**
 * SVG embutido (seg-11): o SVG é rasterizado no tamanho exibido, mas o que
 * ele REFERENCIA não — um PNG de 400 MP dentro de um SVG de 10×10, escondido
 * pelo base64 de fora, passava pela conferência e levava a árvore da API a
 * ~4,6 GB. Lido como o Chromium o lê (UTF-8, entidades do XML decodificadas),
 * o SVG só passa se:
 *  - não tiver DTD (<!DOCTYPE/<!ENTITY: entidades próprias escondem texto),
 *    barra invertida (escapes de CSS), outra codificação que não UTF-8, nem
 *    <foreignObject>/<iframe>/<object>/<embed>;
 *  - todo href for interno (#id) ou uma imagem raster em base64 limpo — e
 *    essas imagens contam nos megapixels como as de fora;
 *  - todo url() for interno (url(#id)) e não houver nenhum outro "data:".
 * Devolve os megapixels das imagens de dentro.
 */
function conferirSvg(bytes: Buffer, limites: LimitesImagens): number {
  if (
    bytes.includes(0) ||
    (bytes[0] === 0xfe && bytes[1] === 0xff) ||
    (bytes[0] === 0xff && bytes[1] === 0xfe)
  ) {
    throw new ErroPdf('imagens');
  }
  const cru = bytes.toString('utf8');
  const decl = /^\s*<\?xml[^>]*encoding\s*=\s*["']([^"']*)["']/i.exec(cru);
  if (decl && !/^(utf-?8|us-ascii)$/i.test(decl[1]!.trim())) throw new ErroPdf('imagens');
  const texto = decodificarXml(cru);
  const baixo = texto.replace(/[A-Z]+/g, (m) => m.toLowerCase());
  if (/<!doctype|<!entity|\\|<foreignobject|<iframe|<object|<embed|@import/.test(baixo)) {
    throw new ErroPdf('imagens');
  }
  for (const m of baixo.matchAll(/url\s*\(\s*(['"]?)\s*(.)/g)) {
    if (m[2] !== '#') throw new ErroPdf('imagens');
  }
  let mp = 0;
  let datasAceitas = 0;
  for (const m of texto.matchAll(HREF)) {
    const valor = m[2]!.trim();
    if (valor.startsWith('#')) continue;
    const d = DATA_RASTER.exec(valor);
    if (!d) throw new ErroPdf('imagens');
    datasAceitas++;
    const imagem = Buffer.from(d[2]!.replace(ESPACO_ASCII, ''), 'base64');
    let medida: number;
    try {
      const dim = imageSize(imagem);
      medida = ((dim.width ?? 0) * (dim.height ?? 0)) / 1_000_000;
    } catch {
      throw new ErroPdf('imagens');
    }
    if (medida > limites.megapixelsPorImagem) throw new ErroPdf('imagens');
    mp += medida;
  }
  // qualquer "data:" fora de um href aceito (no texto, num estilo, num atributo qualquer)
  if ((baixo.match(/data:/g) ?? []).length !== datasAceitas) throw new ErroPdf('imagens');
  return mp;
}

/**
 * O tamanho do texto FORA dos corpos das imagens data:, em bytes UTF-8 (a
 * unidade de PDF_HTML_MAX_MB; §21.6 — antes, caracteres), sem decodificar
 * nada: a mesma medida de `bytesFora`, barata o bastante para o texto cru do
 * banco, antes de sanitizar (pdf2-03). O corpo de cada imagem sai pelo número
 * de caracteres (o base64 é ASCII: caractere = byte); um corpo com caractere
 * de mais de um byte deixa a diferença do lado de fora — a medida erra por
 * cima, nunca por baixo.
 */
export function bytesForaDasImagens(html: string): number {
  return Buffer.byteLength(html, 'utf8') - bytesDosCorposDeImagem(html);
}

/** Os bytes dos corpos das imagens data: de um trecho (o que bytesForaDasImagens desconta; base64: ASCII). */
export function bytesDosCorposDeImagem(html: string): number {
  if (!/data:/i.test(html)) return 0;
  let corpos = 0;
  for (const { virgula, fim } of trechosDeImagem(html)) corpos += fim - virgula - 1;
  return corpos;
}

/**
 * Confere as imagens e devolve também `bytesFora`: o tamanho do texto do
 * papel FORA dos corpos das imagens data:, em bytes UTF-8 (como em
 * bytesForaDasImagens) — a medida barata do quanto o Chromium vai paginar,
 * usada para recusar antes de abrir o navegador (achado pdf-01).
 */
export function conferirImagens(
  html: string,
  limites: LimitesImagens,
): { imagens: number; megapixels: number; bytesFora: number } {
  let total = 0;
  let imagens = 0;
  let bytesFora = Buffer.byteLength(html, 'utf8');
  for (const { svg, bytes, tamanhoNoTexto } of urlsDeImagem(html)) {
    bytesFora -= tamanhoNoTexto;
    if (bytes.length === 0) continue; // nada a decodificar
    imagens++;
    if (svg) {
      // O SVG em si é rasterizado no tamanho exibido; o risco é o tamanho do
      // texto e o que ele embute (seg-11).
      if (bytes.length > SVG_BYTES_MAX) throw new ErroPdf('imagens');
      total += conferirSvg(bytes, limites);
      if (total > limites.megapixelsNoTotal) throw new ErroPdf('imagens');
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
