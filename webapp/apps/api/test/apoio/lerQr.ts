/**
 * Leitura de QR Code para os testes: da imagem (pixels em tons de cinza) para
 * a matriz de módulos e da matriz para o texto, sem biblioteca de terceiros.
 *
 * Feito para conferir um QR desenhado pelo próprio sistema (nítido, de
 * frente, com margem branca) — não é um leitor de câmera: não corrige
 * perspectiva nem erros. Pelo contrário, exige o QR íntegro: todo bloco tem
 * de ter síndromes Reed-Solomon zeradas, então um módulo trocado faz a
 * leitura falhar em vez de ser corrigido em silêncio.
 *
 * Referência: ISO/IEC 18004 (posição do formato, ordem de leitura em zigue-
 * zague, máscaras, blocos e intercalação). As tabelas de blocos são as da
 * norma; o teste que usa este arquivo confere a leitura contra o texto que o
 * PHP gerou, então uma tabela errada não passaria despercebida.
 */

export type Matriz = boolean[][];

const NIVEIS = ['M', 'L', 'H', 'Q'] as const; // ordem dos 2 bits do formato (00, 01, 10, 11)
type Nivel = (typeof NIVEIS)[number];

// Palavras de correção por bloco e número de blocos, por nível e versão (índice 0 sem uso).
const ECC_POR_BLOCO: Record<Nivel, number[]> = {
  L: [
    0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  M: [
    0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28,
    28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
  ],
  Q: [
    0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  H: [
    0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
};
const BLOCOS: Record<Nivel, number[]> = {
  L: [
    0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16,
    17, 18, 19, 19, 20, 21, 22, 24, 25,
  ],
  M: [
    0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28,
    29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
  ],
  Q: [
    0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35,
    38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68,
  ],
  H: [
    0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42,
    45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81,
  ],
};

/** Centros dos padrões de alinhamento da versão (a mesma conta das tabelas da norma). */
export function posicoesAlinhamento(versao: number): number[] {
  if (versao === 1) return [];
  const quantos = Math.floor(versao / 7) + 2;
  const passo = Math.floor((versao * 8 + quantos * 3 + 5) / (quantos * 4 - 4)) * 2;
  const r = [6];
  for (let p = 17 + 4 * versao - 7; r.length < quantos; p -= passo) r.splice(1, 0, p);
  return r;
}

/** Quantos módulos da versão guardam dados e correção (fora os padrões fixos). */
function modulosDeDados(versao: number): number {
  let n = (16 * versao + 128) * versao + 64;
  if (versao >= 2) {
    const a = Math.floor(versao / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (versao >= 7) n -= 36;
  }
  return n;
}

/** As 15 posições (linha, coluna) do formato perto do localizador de cima à esquerda, do bit 14 ao 0. */
function posicoesFormato1(): [number, number][] {
  const p: [number, number][] = [];
  for (let c = 0; c <= 5; c++) p.push([8, c]);
  p.push([8, 7], [8, 8], [7, 8]);
  for (let l = 5; l >= 0; l--) p.push([l, 8]);
  return p;
}

/** A segunda cópia do formato (embaixo à esquerda e em cima à direita), do bit 14 ao 0. */
function posicoesFormato2(n: number): [number, number][] {
  const p: [number, number][] = [];
  for (let l = n - 1; l >= n - 7; l--) p.push([l, 8]);
  for (let c = n - 8; c < n; c++) p.push([8, c]);
  return p;
}

/** Palavra de formato (15 bits, já com a máscara 0x5412) para nível e máscara. */
function palavraFormato(bitsNivel: number, mascara: number): number {
  const dado = (bitsNivel << 3) | mascara;
  let resto = dado << 10;
  for (let i = 14; i >= 10; i--) if ((resto >> i) & 1) resto ^= 0x537 << (i - 10);
  return ((dado << 10) | resto) ^ 0x5412;
}

function lerFormato(m: Matriz): { nivel: Nivel; mascara: number } {
  const n = m.length;
  const ler = (pos: [number, number][]) => pos.reduce((acc, [l, c]) => (acc << 1) | (m[l]![c] ? 1 : 0), 0);
  const lidos = [ler(posicoesFormato1()), ler(posicoesFormato2(n))];
  let melhor = { distancia: 99, nivel: 'M' as Nivel, mascara: 0 };
  for (let b = 0; b < 4; b++) {
    for (let k = 0; k < 8; k++) {
      const esperado = palavraFormato(b, k);
      for (const lido of lidos) {
        let x = esperado ^ lido;
        let d = 0;
        for (; x; x &= x - 1) d++;
        if (d < melhor.distancia) melhor = { distancia: d, nivel: NIVEIS[b]!, mascara: k };
      }
    }
  }
  // QR íntegro: ao menos uma das cópias exatamente igual.
  if (melhor.distancia !== 0) throw new Error(`formato ilegível (distância ${melhor.distancia})`);
  return { nivel: melhor.nivel, mascara: melhor.mascara };
}

function mascarado(mascara: number, l: number, c: number): boolean {
  switch (mascara) {
    case 0:
      return (l + c) % 2 === 0;
    case 1:
      return l % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (l + c) % 3 === 0;
    case 4:
      return (Math.floor(l / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((l * c) % 2) + ((l * c) % 3) === 0;
    case 6:
      return (((l * c) % 2) + ((l * c) % 3)) % 2 === 0;
    default:
      return (((l + c) % 2) + ((l * c) % 3)) % 2 === 0;
  }
}

/** Marca os módulos de função (localizadores, separadores, formato, tempo, alinhamento, versão). */
function modulosDeFuncao(versao: number): boolean[][] {
  const n = 17 + 4 * versao;
  const f = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const regiao = (l0: number, c0: number, alt: number, larg: number) => {
    for (let l = l0; l < l0 + alt; l++) for (let c = c0; c < c0 + larg; c++) f[l]![c] = true;
  };
  regiao(0, 0, 9, 9);
  regiao(0, n - 8, 9, 8);
  regiao(n - 8, 0, 8, 9);
  regiao(6, 0, 1, n); // tempo (linha)
  regiao(0, 6, n, 1); // tempo (coluna)
  const al = posicoesAlinhamento(versao);
  for (let i = 0; i < al.length; i++) {
    for (let j = 0; j < al.length; j++) {
      const ultimo = al.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === ultimo) || (i === ultimo && j === 0)) continue;
      regiao(al[i]! - 2, al[j]! - 2, 5, 5);
    }
  }
  if (versao >= 7) {
    regiao(0, n - 11, 6, 3);
    regiao(n - 11, 0, 3, 6);
  }
  return f;
}

// GF(256) com o polinômio 0x11D, para conferir as síndromes.
const EXP = new Array<number>(512);
const LOG = new Array<number>(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]!;
}
const mult = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[LOG[a]! + LOG[b]!]!);

function sindromesZeradas(bloco: number[], ecc: number): boolean {
  for (let i = 0; i < ecc; i++) {
    let s = 0;
    for (const v of bloco) s = mult(s, EXP[i]!) ^ v; // avalia o polinômio em α^i (Horner)
    if (s !== 0) return false;
  }
  return true;
}

const ALFANUMERICO = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

/** Texto de uma matriz de QR íntegra (true = módulo escuro). Lança erro se algo não bater. */
export function lerMatriz(m: Matriz): string {
  const n = m.length;
  if (n < 21 || n > 177 || (n - 17) % 4 !== 0 || m.some((linha) => linha.length !== n)) {
    throw new Error(`tamanho de matriz inválido: ${n}`);
  }
  const versao = (n - 17) / 4;
  const { nivel, mascara } = lerFormato(m);
  const funcao = modulosDeFuncao(versao);

  // Zigue-zague de baixo para cima, duas colunas por vez, pulando a coluna 6.
  const palavras: number[] = [];
  let byte = 0;
  let bits = 0;
  let subindo = true;
  for (let c = n - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let k = 0; k < n; k++) {
      const l = subindo ? n - 1 - k : k;
      for (let d = 0; d < 2; d++) {
        const cc = c - d;
        if (funcao[l]![cc]) continue;
        byte = (byte << 1) | (m[l]![cc] !== mascarado(mascara, l, cc) ? 1 : 0);
        if (++bits === 8) {
          palavras.push(byte);
          byte = 0;
          bits = 0;
        }
      }
    }
    subindo = !subindo;
  }

  const total = Math.floor(modulosDeDados(versao) / 8);
  if (palavras.length !== total) throw new Error(`lidas ${palavras.length} palavras, esperadas ${total}`);
  const nBlocos = BLOCOS[nivel][versao]!;
  const ecc = ECC_POR_BLOCO[nivel][versao]!;
  const curtos = nBlocos - (total % nBlocos);
  const tamCurto = Math.floor(total / nBlocos);
  const dadosPorBloco = Array.from({ length: nBlocos }, (_, b) => tamCurto - ecc + (b < curtos ? 0 : 1));
  const blocos = dadosPorBloco.map(() => [] as number[]);
  let k = 0;
  const maxDados = Math.max(...dadosPorBloco);
  for (let i = 0; i < maxDados; i++) {
    for (let b = 0; b < nBlocos; b++) if (i < dadosPorBloco[b]!) blocos[b]!.push(palavras[k++]!);
  }
  for (let i = 0; i < ecc; i++) for (let b = 0; b < nBlocos; b++) blocos[b]!.push(palavras[k++]!);
  blocos.forEach((bloco, b) => {
    if (!sindromesZeradas(bloco, ecc)) throw new Error(`bloco ${b} com erro (Reed-Solomon)`);
  });

  // Fluxo de bits dos dados: segmentos numérico, alfanumérico e byte.
  const dados = blocos.flatMap((bloco, b) => bloco.slice(0, dadosPorBloco[b]));
  let pos = 0;
  const ler = (q: number) => {
    let v = 0;
    for (let i = 0; i < q; i++, pos++) v = (v << 1) | ((dados[pos >> 3]! >> (7 - (pos & 7))) & 1);
    return v;
  };
  const faixa = versao <= 9 ? 0 : versao <= 26 ? 1 : 2;
  const bytes: number[] = [];
  while (dados.length * 8 - pos >= 4) {
    const modo = ler(4);
    if (modo === 0) break;
    if (modo === 4) {
      const q = ler([8, 16, 16][faixa]!);
      for (let i = 0; i < q; i++) bytes.push(ler(8));
    } else if (modo === 2) {
      let q = ler([9, 11, 13][faixa]!);
      for (; q >= 2; q -= 2) {
        const v = ler(11);
        bytes.push(ALFANUMERICO.charCodeAt(Math.floor(v / 45)), ALFANUMERICO.charCodeAt(v % 45));
      }
      if (q === 1) bytes.push(ALFANUMERICO.charCodeAt(ler(6)));
    } else if (modo === 1) {
      let q = ler([10, 12, 14][faixa]!);
      for (; q >= 3; q -= 3)
        bytes.push(...[...String(ler(10)).padStart(3, '0')].map((ch) => ch.charCodeAt(0)));
      if (q === 2) bytes.push(...[...String(ler(7)).padStart(2, '0')].map((ch) => ch.charCodeAt(0)));
      else if (q === 1) bytes.push(String(ler(4)).charCodeAt(0));
    } else {
      throw new Error(`modo ${modo} não suportado`);
    }
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
}

/**
 * Matriz a partir de uma imagem em tons de cinza (0 = preto, 255 = branco),
 * com o QR nítido, alinhado aos pixels e cercado de branco: o lado do módulo
 * sai da largura da primeira linha do localizador de cima à esquerda (7
 * módulos) e cada módulo é lido no pixel do centro.
 */
export function matrizDaImagem(cinza: ArrayLike<number>, largura: number, altura: number): Matriz {
  const escuro = (x: number, y: number) => cinza[y * largura + x]! < 128;
  let x0 = largura;
  let y0 = altura;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      if (!escuro(x, y)) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) throw new Error('nenhum pixel escuro na imagem');
  let corrida = 0;
  while (x0 + corrida <= x1 && escuro(x0 + corrida, y0)) corrida++;
  const lado = corrida / 7;
  const n = Math.round((x1 - x0 + 1) / lado);
  if (Math.abs(n * lado - (x1 - x0 + 1)) > 1 || Math.abs(n * lado - (y1 - y0 + 1)) > 1) {
    throw new Error(`QR não alinhado aos pixels (lado ${lado}, ${x1 - x0 + 1}x${y1 - y0 + 1} px)`);
  }
  return Array.from({ length: n }, (_, l) =>
    Array.from({ length: n }, (_, c) =>
      escuro(Math.floor(x0 + (c + 0.5) * lado), Math.floor(y0 + (l + 0.5) * lado)),
    ),
  );
}
