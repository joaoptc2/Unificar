/**
 * O pedaço do PHP que os diagramas usam, com o mesmo resultado bit a bit:
 * round() e number_format() (o 8.3 "pré-arredonda", o 8.4 não — os dois
 * conferidos contra os binários), is_numeric(), os casts (float), (int) e
 * (string), trim/rtrim, a categoria C do PCRE e as maiúsculas do mbstring
 * (tabelas lidas do próprio PHP: unicode.gerado.ts), serialize() e md5().
 *
 * O "perfil" escolhe o PHP imitado. O padrão é o 8.4, o da produção; o 8.3
 * existe para os diferenciais com o /usr/bin/php local.
 */
import { C_83, C_84, U_83, U_84, W_83, W_84 } from './unicode.gerado';

export type VersaoPhp = '8.3' | '8.4';

export interface PerfilPhp {
  versao: VersaoPhp;
}

export const PERFIL_PADRAO: PerfilPhp = { versao: '8.4' };

// ---------------------------------------------------------------- tabelas Unicode

function lerFaixas(texto: string): Int32Array {
  const partes = texto.split(',');
  const r = new Int32Array(partes.length * 2);
  partes.forEach((p, i) => {
    const [a, b] = p.split('-');
    r[i * 2] = parseInt(a!, 16);
    r[i * 2 + 1] = parseInt(b ?? a!, 16);
  });
  return r;
}

function naFaixa(tabela: Int32Array, cp: number): boolean {
  let lo = 0;
  let hi = tabela.length / 2 - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (cp < tabela[m * 2]!) hi = m - 1;
    else if (cp > tabela[m * 2 + 1]!) lo = m + 1;
    else return true;
  }
  return false;
}

const cache = new Map<string, Int32Array>();
function tabela(nome: string, texto: string): Int32Array {
  let t = cache.get(nome);
  if (!t) {
    t = lerFaixas(texto);
    cache.set(nome, t);
  }
  return t;
}

/** O code point está na categoria C do PCRE daquele PHP (\p{C}). */
export function categoriaC(cp: number, perfil: PerfilPhp): boolean {
  return perfil.versao === '8.3' ? naFaixa(tabela('C83', C_83), cp) : naFaixa(tabela('C84', C_84), cp);
}

/** mb_strtoupper($c) === $c && mb_strtolower($c) !== $c naquele PHP. */
export function maiusculaMb(cp: number, perfil: PerfilPhp): boolean {
  return perfil.versao === '8.3' ? naFaixa(tabela('U83', U_83), cp) : naFaixa(tabela('U84', U_84), cp);
}

/** mb_strwidth de um code point naquele PHP: 2 nos largos da tabela do mbstring, 1 nos demais. */
export function larguraMb(cp: number, perfil: PerfilPhp): 1 | 2 {
  return (perfil.versao === '8.3' ? naFaixa(tabela('W83', W_83), cp) : naFaixa(tabela('W84', W_84), cp))
    ? 2
    : 1;
}

// ---------------------------------------------------------------- round e number_format

const POTENCIAS = [
  1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19,
  1e20, 1e21, 1e22,
];
const pot10 = (p: number): number => (p < 0 || p > 22 ? Math.pow(10, p) : POTENCIAS[p]!);

/** php_round_helper do 8.3 (HALF_UP): floor(v + 0.5) / ceil(v - 0.5). */
const ajudante83 = (v: number): number => (v >= 0 ? Math.floor(v + 0.5) : Math.ceil(v - 0.5));

/** _php_math_round do PHP 8.3 (com o pré-arredondamento a 15 algarismos). */
function round83(valor: number, casas: number): number {
  if (!Number.isFinite(valor) || valor === 0) return valor;
  const precisao = 14 - Math.floor(Math.log10(Math.abs(valor)));
  const f1 = pot10(Math.abs(casas));
  let t: number;
  if (precisao > casas && precisao - 15 < casas) {
    const uso = precisao < -60 ? -60 : precisao;
    t = ajudante83(uso >= 0 ? valor * pot10(uso) : valor / pot10(-uso));
    const resto = Math.max(-60, casas - uso);
    t = t / pot10(Math.abs(resto));
  } else {
    t = casas >= 0 ? valor * f1 : valor / f1;
    if (Math.abs(t) >= 1e15) return valor;
  }
  t = ajudante83(t);
  if (Math.abs(casas) < 23) t = casas > 0 ? t / f1 : t * f1;
  return t;
}

const sinal = (x: number): number => (x < 0 || Object.is(x, -0) ? -1 : 1);

/** _php_math_round do PHP 8.4 (sem pré-arredondamento; o "caso da borda" decimal). */
function round84(valor: number, casas: number): number {
  if (!Number.isFinite(valor) || valor === 0) return valor;
  const e = pot10(Math.abs(casas));
  let t: number;
  let t2: number;
  if (valor >= 0) {
    t = Math.floor(casas > 0 ? valor * e : valor / e);
    t2 = t + 1;
  } else {
    t = Math.ceil(casas > 0 ? valor * e : valor / e);
    t2 = t - 1;
  }
  if ((casas > 0 ? t2 / e : t2 * e) === valor) t = t2;
  if (Math.abs(t) >= 1e16) return valor;
  const borda = casas > 0 ? Math.abs((t + 0.5 * sinal(t)) / e) : Math.abs((t + 0.5 * sinal(t)) * e);
  if (Math.abs(valor) >= borda) t = t + sinal(t);
  if (Math.abs(casas) < 23) t = casas > 0 ? t / e : t * e;
  return t;
}

/** round($valor, $casas) do PHP (modo HALF_UP). */
export function roundPhp(valor: number, casas = 0, perfil: PerfilPhp = PERFIL_PADRAO): number {
  return perfil.versao === '8.3' ? round83(valor, casas) : round84(valor, casas);
}

/** number_format($v, $casas, '.', '') do PHP (sem separador de milhar). */
export function numberFormatPhp(valor: number, casas: number, perfil: PerfilPhp = PERFIL_PADRAO): string {
  const r = roundPhp(valor, casas, perfil);
  const texto = Math.abs(r) >= 1e21 ? formatarFixoGrande(r, casas) : r.toFixed(casas);
  // O PHP 8 não devolve "-0" quando o arredondado é zero.
  return /^-0(?:\.0*)?$/.test(texto) ? texto.slice(1) : texto;
}

function formatarFixoGrande(r: number, casas: number): string {
  const inteiro = BigInt(Math.trunc(r)).toString();
  return casas > 0 ? `${inteiro}.${'0'.repeat(casas)}` : inteiro;
}

/** number_format($v, 2, ',', '.') — "1.234,56" (o "R$" da tabela 5W2H e do papel). */
export function numeroBr(valor: number, perfil: PerfilPhp = PERFIL_PADRAO): string {
  const [inteiro, fracao] = numberFormatPhp(valor, 2, perfil).split('.') as [string, string];
  const negativo = inteiro.startsWith('-');
  const digitos = negativo ? inteiro.slice(1) : inteiro;
  const milhar = digitos.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negativo ? '-' : ''}${milhar},${fracao}`;
}

// ---------------------------------------------------------------- texto e números

/** Espaços do trim() do PHP: " \t\n\r\0\x0B" (sem o \f, ao contrário do JavaScript). */
const BRANCOS_TRIM = ' \t\n\r\0\x0B';

export function trimPhp(s: string, chars: string = BRANCOS_TRIM): string {
  let i = 0;
  let f = s.length;
  while (i < f && chars.includes(s[i]!)) i++;
  while (f > i && chars.includes(s[f - 1]!)) f--;
  return s.slice(i, f);
}

export function rtrimPhp(s: string, chars: string = BRANCOS_TRIM): string {
  let f = s.length;
  while (f > 0 && chars.includes(s[f - 1]!)) f--;
  return s.slice(0, f);
}

/** mb_substr($s, 0, $n): por code point. */
export function mbSubstr(s: string, n: number): string {
  if (s.length <= n) return s;
  let fim = 0;
  let contados = 0;
  while (fim < s.length && contados < n) {
    const c = s.codePointAt(fim)!;
    fim += c > 0xffff ? 2 : 1;
    contados++;
  }
  return s.slice(0, fim);
}

/** mb_strlen($s): code points. */
export function mbStrlen(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
    }
    n++;
  }
  return n;
}

const codificador = new TextEncoder();

/** strlen($s): bytes em UTF-8. */
export function bytesUtf8(s: string): number {
  return codificador.encode(s).length;
}

/** Espaços aceitos por is_numeric nas pontas (PHP 8): " \t\n\r\v\f". */
const NUMERICO = /^[ \t\n\r\v\f]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[ \t\n\r\v\f]*$/;

export function textoNumericoPhp(s: string): boolean {
  return NUMERICO.test(s);
}
