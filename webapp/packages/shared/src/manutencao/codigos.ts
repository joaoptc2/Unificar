/**
 * Geradores do código de barras Code 128 e do QR Code das etiquetas e do
 * histórico do equipamento — porte de M/lib/barcode.php e M/lib/qrcode.php
 * (docs/porte-manutencao.md MA57, MA58). O texto SVG sai IGUAL ao do PHP,
 * byte a byte, para a mesma entrada: a mesma tabela de barras, a mesma
 * versão e o mesmo nível do QR, o mesmo Reed-Solomon e, principalmente, a
 * mesma escolha de máscara (a penalidade calculada como o PHP calcula,
 * inclusive a regra 3 pelos dois padrões de 11 módulos). Conferido contra o
 * PHP por apps/api/test/diferencial/manutencao-codigos.test.ts.
 *
 * Puro, sem dependência: usado pela API (etiquetas, histórico) e pode ser
 * usado pela web. Os textos são tratados como BYTES UTF-8 (o strlen/ord do
 * PHP), não como unidades de UTF-16.
 */

const codificador = new TextEncoder();

/** htmlspecialchars($s, ENT_QUOTES, 'UTF-8') para um texto já válido. */
function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * O `$` do preg do PHP (sem o modificador D) casa também antes de um "\n"
 * final: /^\d+$/ aceita "123\n". Emulado para a mesma decisão do PHP.
 */
const SO_DIGITOS_PHP = /^\d+\n?$/;
const DOZE_DIGITOS_PHP = /^\d{12}\n?$/;

/** trim() do PHP (espaço, \t, \n, \r, \0 e \v). */
function trimPhp(texto: string): string {
  return texto.replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '');
}

/** (int) de um pedaço que começa por dígitos ("3\n" → 3). */
const inteiroDoPedaco = (pedaco: string): number => Number(/^\d*/.exec(pedaco)![0] || '0');

// ===========================================================================
// Code 128 (M/lib/barcode.php)
// ===========================================================================

/** Padrões (larguras barra/espaço) dos 107 símbolos (man_barcode_code128_patterns). */
const PADROES_CODE128: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]; // prettier-ignore

/** Erro das entradas que o PHP recusa com InvalidArgumentException. */
export class EntradaDeCodigoInvalida extends Error {}

/**
 * man_barcode_code128_values(): os valores (0–106) do símbolo, com START,
 * CHECKSUM e STOP. Só dígitos: subconjunto C (ímpar começa em B com o
 * primeiro dígito e troca para C); outros caracteres: B, ASCII 32–127.
 */
export function valoresCode128(texto: string): number[] {
  if (texto === '') throw new EntradaDeCodigoInvalida('Code 128: texto vazio.');
  const valores: number[] = [];
  if (SO_DIGITOS_PHP.test(texto)) {
    let digitos = texto;
    if (digitos.length % 2 === 1) {
      valores.push(104, digitos.charCodeAt(0) - 32, 99);
      digitos = digitos.slice(1);
    } else {
      valores.push(105);
    }
    for (let i = 0; i < digitos.length; i += 2) valores.push(inteiroDoPedaco(digitos.slice(i, i + 2)));
  } else {
    valores.push(104);
    for (const o of codificador.encode(texto)) {
      if (o < 32 || o > 127) {
        throw new EntradaDeCodigoInvalida('Code 128 (subconjunto B): caractere não suportado.');
      }
      valores.push(o - 32);
    }
  }
  let soma = valores[0]!;
  for (let i = 1; i < valores.length; i++) soma += valores[i]! * i;
  valores.push(soma % 103, 106);
  return valores;
}

/** man_barcode_code128_bars(): [x, largura] das barras escuras (em módulos) e a largura total. */
export function barrasCode128(texto: string): { barras: [number, number][]; largura: number } {
  const barras: [number, number][] = [];
  let x = 0;
  for (const v of valoresCode128(texto)) {
    const p = PADROES_CODE128[v]!;
    for (let i = 0; i < p.length; i++) {
      const w = Number(p[i]);
      if (i % 2 === 0) barras.push([x, w]);
      x += w;
    }
  }
  return { barras, largura: x };
}

/**
 * man_barcode_code128_svg(): zona de silêncio de 10 módulos de cada lado,
 * altura mínima 10, width/height = o dobro do viewBox; com texto, 12
 * unidades a mais e o código (em blocos de 4 quando tem 12 dígitos).
 */
export function svgCode128(texto: string, altura = 50, comTexto = true): string {
  const { barras, largura: modulos } = barrasCode128(texto);
  const silencio = 10;
  const largura = modulos + 2 * silencio;
  const h = Math.max(10, Math.trunc(altura));
  const alturaTexto = comTexto ? 12 : 0;
  const total = h + alturaTexto;
  let caminho = '';
  for (const [x, w] of barras) caminho += `M${x + silencio} 0h${w}v${h}h-${w}z`;
  let svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${largura * 2}" height="${total * 2}" viewBox="0 0 ${largura} ${total}" shape-rendering="crispEdges" role="img" aria-label="${escaparHtml(texto)}">` +
    `<rect width="${largura}" height="${total}" fill="#fff"/>` +
    `<path d="${caminho}" fill="#000"/>`;
  if (comTexto) {
    // trim(chunk_split($text, 4, ' ')) do PHP.
    const rotulo = DOZE_DIGITOS_PHP.test(texto)
      ? trimPhp((texto.match(/[\s\S]{1,4}/g) ?? []).map((p) => `${p} `).join(''))
      : texto;
    svg +=
      `<text x="${largura / 2}" y="${h + 10}" text-anchor="middle" font-family="monospace" font-size="9" fill="#000">` +
      `${escaparHtml(rotulo)}</text>`;
  }
  return `${svg}</svg>`;
}

// ===========================================================================
// QR Code (M/lib/qrcode.php): modo byte, nível M, versões 1–40
// ===========================================================================

/** Tabela nível M: [EC por bloco, blocos g1, dados/bloco g1, blocos g2, dados/bloco g2], índice = versão. */
const TABELA_M: readonly (readonly [number, number, number, number, number])[] = [
  [0, 0, 0, 0, 0],
  [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
  [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44],
  [30, 1, 50, 4, 51], [22, 6, 36, 2, 37], [22, 8, 37, 1, 38], [24, 4, 40, 5, 41], [24, 5, 41, 5, 42],
  [28, 7, 45, 3, 46], [28, 10, 46, 1, 47], [26, 9, 43, 4, 44], [26, 3, 44, 11, 45], [26, 3, 41, 13, 42],
  [26, 17, 42, 0, 0], [28, 17, 46, 0, 0], [28, 4, 47, 14, 48], [28, 6, 45, 14, 46], [28, 8, 47, 13, 48],
  [28, 19, 46, 4, 47], [28, 22, 45, 3, 46], [28, 3, 45, 23, 46], [28, 21, 45, 7, 46], [28, 19, 47, 10, 48],
  [28, 2, 46, 29, 47], [28, 10, 46, 23, 47], [28, 14, 46, 21, 47], [28, 14, 46, 23, 47], [28, 12, 47, 26, 48],
  [28, 6, 47, 34, 48], [28, 29, 46, 14, 47], [28, 13, 46, 32, 47], [28, 40, 47, 7, 48], [28, 18, 47, 31, 48],
]; // prettier-ignore

/** Centros dos padrões de alinhamento por versão (man_qr_alignment_positions). */
const ALINHAMENTO: readonly (readonly number[])[] = [
  [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
  [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78],
  [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90], [6, 28, 50, 72, 94], [6, 26, 50, 74, 98],
  [6, 30, 54, 78, 102], [6, 28, 54, 80, 106], [6, 32, 58, 84, 110], [6, 30, 58, 86, 114], [6, 34, 62, 90, 118],
  [6, 26, 50, 74, 98, 122], [6, 30, 54, 78, 102, 126], [6, 26, 52, 78, 104, 130], [6, 30, 56, 82, 108, 134],
  [6, 34, 60, 86, 112, 138], [6, 30, 58, 86, 114, 142], [6, 34, 62, 90, 118, 146], [6, 30, 54, 78, 102, 126, 150],
  [6, 24, 50, 76, 102, 128, 154], [6, 28, 54, 80, 106, 132, 158], [6, 32, 58, 84, 110, 136, 162],
  [6, 26, 54, 82, 110, 138, 166], [6, 30, 58, 86, 114, 142, 170],
]; // prettier-ignore

/** Tabelas de GF(256) com o polinômio 0x11D (man_qr_gf_tables). */
const GF_EXP = new Array<number>(512).fill(0);
const GF_LOG = new Array<number>(256).fill(0);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
}

/** man_qr_rs_encode(): os codewords de correção de um bloco. */
function reedSolomon(dados: readonly number[], quantos: number): number[] {
  let gerador = [1];
  for (let i = 0; i < quantos; i++) {
    const proximo = new Array<number>(gerador.length + 1).fill(0);
    gerador.forEach((coef, j) => {
      proximo[j]! ^= coef;
      if (coef !== 0) proximo[j + 1]! ^= GF_EXP[(GF_LOG[coef]! + i) % 255]!;
    });
    gerador = proximo;
  }
  const resto = new Array<number>(quantos).fill(0);
  for (const byte of dados) {
    const fator = byte ^ (resto.shift() ?? 0);
    resto.push(0);
    if (fator !== 0) {
      const lf = GF_LOG[fator]!;
      for (let j = 0; j < quantos; j++) {
        const g = gerador[j + 1]!;
        if (g !== 0) resto[j]! ^= GF_EXP[(GF_LOG[g]! + lf) % 255]!;
      }
    }
  }
  return resto;
}

/** man_qr_choose_version(): a menor versão que comporta os bytes (sem contar o terminador). */
export function versaoQr(bytes: number): number {
  for (let v = 1; v <= 40; v++) {
    const [, b1, d1, b2, d2] = TABELA_M[v]!;
    const dados = b1 * d1 + b2 * d2;
    const contador = v <= 9 ? 8 : 16;
    if (4 + contador + 8 * bytes <= dados * 8) return v;
  }
  throw new EntradaDeCodigoInvalida('Dado grande demais para um QR Code (máx. ~2300 bytes em nível M).');
}

/** man_qr_data_codewords(): fluxo de bits → codewords, com terminador e preenchimento 0xEC/0x11. */
function codewordsDeDados(dado: Uint8Array, versao: number, quantos: number): number[] {
  const contador = versao <= 9 ? 8 : 16;
  let bits = `0100${dado.length.toString(2).padStart(contador, '0')}`;
  for (const b of dado) bits += b.toString(2).padStart(8, '0');
  const capacidade = quantos * 8;
  bits += '0'.repeat(Math.min(4, capacidade - bits.length));
  if (bits.length % 8 !== 0) bits += '0'.repeat(8 - (bits.length % 8));
  const saida: number[] = [];
  for (let i = 0; i < bits.length; i += 8) saida.push(parseInt(bits.slice(i, i + 8), 2));
  for (let i = 0; saida.length < quantos; i++) saida.push(i % 2 === 0 ? 0xec : 0x11);
  return saida;
}

/** man_qr_interleave(): blocos, correção e intercalação da norma. */
function intercalar(dados: readonly number[], versao: number): number[] {
  const [ec, b1, d1, b2, d2] = TABELA_M[versao]!;
  const blocos: number[][] = [];
  let pos = 0;
  for (let i = 0; i < b1; i++) {
    blocos.push(dados.slice(pos, pos + d1));
    pos += d1;
  }
  for (let i = 0; i < b2; i++) {
    blocos.push(dados.slice(pos, pos + d2));
    pos += d2;
  }
  const correcoes = blocos.map((b) => reedSolomon(b, ec));
  const saida: number[] = [];
  const maior = Math.max(d1, d2);
  for (let i = 0; i < maior; i++) for (const b of blocos) if (i < b.length) saida.push(b[i]!);
  for (let i = 0; i < ec; i++) for (const b of correcoes) saida.push(b[i]!);
  return saida;
}

/** man_qr_format_bits(): BCH(15,5) do nível M (00) + máscara, com o XOR 0x5412. */
function bitsDeFormato(mascara: number): number {
  const dado = mascara;
  let resto = dado << 10;
  for (let i = 14; i >= 10; i--) if (resto & (1 << i)) resto ^= 0x537 << (i - 10);
  return ((dado << 10) | resto) ^ 0x5412;
}

/** man_qr_version_bits(): BCH(18,6) da versão (7 em diante). */
function bitsDeVersao(versao: number): number {
  let resto = versao << 12;
  for (let i = 17; i >= 12; i--) if (resto & (1 << i)) resto ^= 0x1f25 << (i - 12);
  return (versao << 12) | resto;
}

/** man_qr_mask_bit(). */
function bitDaMascara(mascara: number, r: number, c: number): boolean {
  switch (mascara) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.trunc(r / 2) + Math.trunc(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

/** man_qr_build_matrix(): a matriz com a máscara dada (1 = escuro). */
function montarMatriz(versao: number, codewords: readonly number[], mascara: number): number[][] {
  const n = 17 + 4 * versao;
  const m: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const fn: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const pôr = (r: number, c: number, v: number) => {
    m[r]![c] = v;
    fn[r]![c] = true;
  };

  for (const [r0, c0] of [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ] as const) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const dentro = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const escuro =
          dentro && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        pôr(rr, cc, escuro ? 1 : 0);
      }
    }
  }

  const pos = ALINHAMENTO[versao]!;
  const q = pos.length;
  for (let i = 0; i < q; i++) {
    for (let j = 0; j < q; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === q - 1) || (i === q - 1 && j === 0)) continue;
      const cr = pos[i]!;
      const cc = pos[j]!;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) pôr(cr + r, cc + c, Math.max(Math.abs(r), Math.abs(c)) !== 1 ? 1 : 0);
      }
    }
  }

  for (let i = 8; i < n - 8; i++) {
    if (!fn[6]![i]) pôr(6, i, i % 2 === 0 ? 1 : 0);
    if (!fn[i]![6]) pôr(i, 6, i % 2 === 0 ? 1 : 0);
  }

  pôr(n - 8, 8, 1);

  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      pôr(8, i, 0);
      pôr(i, 8, 0);
    }
  }
  for (let i = 0; i < 8; i++) {
    pôr(8, n - 1 - i, 0);
    pôr(n - 1 - i, 8, 0);
  }
  fn[n - 8]![8] = true;

  if (versao >= 7) {
    const vb = bitsDeVersao(versao);
    for (let i = 0; i < 18; i++) {
      const bit = (vb >> i) & 1;
      const r = Math.trunc(i / 3);
      const c = n - 11 + (i % 3);
      pôr(r, c, bit);
      pôr(c, r, bit);
    }
  }

  const bits: number[] = [];
  for (const cw of codewords) for (let b = 7; b >= 0; b--) bits.push((cw >> b) & 1);
  let idx = 0;
  let subindo = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let k = 0; k < n; k++) {
      const linha = subindo ? n - 1 - k : k;
      for (const c of [col, col - 1]) {
        if (fn[linha]![c]) continue;
        let bit = idx < bits.length ? bits[idx]! : 0;
        idx++;
        if (bitDaMascara(mascara, linha, c)) bit ^= 1;
        m[linha]![c] = bit;
      }
    }
    subindo = !subindo;
  }

  const fb = bitsDeFormato(mascara);
  for (let i = 0; i < 15; i++) {
    const bit = (fb >> i) & 1;
    if (i < 6) m[i]![8] = bit;
    else if (i < 8) m[i + 1]![8] = bit;
    else if (i === 8) m[8]![7] = bit;
    else m[8]![14 - i] = bit;
    if (i < 8) m[8]![n - 1 - i] = bit;
    else m[n - 15 + i]![8] = bit;
  }
  m[n - 8]![8] = 1;
  return m;
}

const P1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
const P2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];

/** man_qr_penalty(): as regras 1–4 exatamente como o PHP as calcula (menor é melhor). */
export function penalidadeQr(m: readonly (readonly number[])[]): number {
  const n = m.length;
  let pontos = 0;
  for (let r = 0; r < n; r++) {
    let seqL = 1;
    let seqC = 1;
    for (let c = 1; c < n; c++) {
      if (m[r]![c] === m[r]![c - 1]) {
        seqL++;
        if (seqL === 5) pontos += 3;
        else if (seqL > 5) pontos++;
      } else {
        seqL = 1;
      }
      if (m[c]![r] === m[c - 1]![r]) {
        seqC++;
        if (seqC === 5) pontos += 3;
        else if (seqC > 5) pontos++;
      } else {
        seqC = 1;
      }
    }
  }
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = m[r]![c];
      if (v === m[r]![c + 1] && v === m[r + 1]![c] && v === m[r + 1]![c + 1]) pontos += 3;
    }
  }
  for (let r = 0; r < n; r++) {
    for (let c = 0; c <= n - 11; c++) {
      let l1 = true;
      let l2 = true;
      let c1 = true;
      let c2 = true;
      for (let k = 0; k < 11; k++) {
        const h = m[r]![c + k];
        const v = m[c + k]![r];
        if (h !== P1[k]) l1 = false;
        if (h !== P2[k]) l2 = false;
        if (v !== P1[k]) c1 = false;
        if (v !== P2[k]) c2 = false;
        if (!l1 && !l2 && !c1 && !c2) break;
      }
      if (l1 || l2) pontos += 40;
      if (c1 || c2) pontos += 40;
    }
  }
  let escuros = 0;
  for (const linha of m) for (const v of linha) escuros += v;
  const pct = (escuros * 100) / (n * n);
  const anterior = Math.trunc(Math.floor(pct) / 5) * 5;
  const seguinte = anterior + 5;
  pontos += Math.trunc(Math.min(Math.abs(anterior - 50), Math.abs(seguinte - 50)) / 5) * 10;
  return pontos;
}

/** man_qr_matrix(): a matriz com a máscara de menor penalidade (empate fica com a primeira). */
export function matrizQr(dado: string): { matriz: number[][]; mascara: number; versao: number } {
  if (dado === '') throw new EntradaDeCodigoInvalida('QR Code: dado vazio.');
  const bytes = codificador.encode(dado);
  const versao = versaoQr(bytes.length);
  const [, b1, d1, b2, d2] = TABELA_M[versao]!;
  const codewords = intercalar(codewordsDeDados(bytes, versao, b1 * d1 + b2 * d2), versao);
  let melhor: number[][] | null = null;
  let melhorPontos = Number.MAX_SAFE_INTEGER;
  let mascara = 0;
  for (let k = 0; k < 8; k++) {
    const m = montarMatriz(versao, codewords, k);
    const p = penalidadeQr(m);
    if (p < melhorPontos) {
      melhorPontos = p;
      melhor = m;
      mascara = k;
    }
  }
  return { matriz: melhor!, mascara, versao };
}

/**
 * man_qr_svg(): zona de silêncio de 4 módulos, lado mínimo de 16 px, um
 * retângulo por sequência horizontal de módulos escuros.
 */
export function svgQr(dado: string, tamanho = 200): string {
  const { matriz } = matrizQr(dado);
  const n = matriz.length;
  const silencio = 4;
  const total = n + 2 * silencio;
  let caminho = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (matriz[r]![c] === 1) {
        const inicio = c;
        while (c < n && matriz[r]![c] === 1) c++;
        caminho += `M${inicio + silencio} ${r + silencio}h${c - inicio}v1h-${c - inicio}z`;
      } else {
        c++;
      }
    }
  }
  const lado = Math.max(16, Math.trunc(tamanho));
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="QR Code">` +
    `<rect width="${total}" height="${total}" fill="#fff"/>` +
    `<path d="${caminho}" fill="#000"/>` +
    '</svg>'
  );
}
