/**
 * Números com a semântica do PHP que a parte 2 de Documentos usa —
 * docs/porte-documentos-parte2.md, DI28, DI52, DI61, DI64, DI105–DI108.
 * Funções puras, sem dependência do Node: a API e a tela usam as mesmas.
 *
 *  - `floatPhp`: o `(float)` de um texto (prefixo numérico, o resto é 0);
 *  - `numericoPhp`: o `is_numeric()` do PHP 8;
 *  - `lerNumero`: `_indicators_parse_decimal` (leitura F7 — milhar ambíguo
 *    recusado, "1.250,5" vale 1250,5);
 *  - `lerMeta` / `LEITURA_DA_META`: meta, tolerância e referência do
 *    cadastro (DP-25, padrão a confirmar pelo dono, §5 item 3);
 *  - `floatParaTextoPhp`: o texto de um float no PHP (`precision` 14), que
 *    é o que vai ao banco e à auditoria;
 *  - `roundPhp`: o `round()` do PHP 8.4 (o da produção);
 *  - `numberFormatPhp`: o `number_format()` do PHP 8.4 (format_number);
 *  - `ordenarComoKsort`: a ordem do `ksort()` (SORT_REGULAR) do PHP 8.
 *
 * Diferencial: apps/api/test/diferencial/documentos-numeros.test.ts.
 */
import { trimPhp } from '../login';

// ---------------------------------------------------------------------------
// (float), is_numeric
// ---------------------------------------------------------------------------

/** Espaços que o PHP aceita antes de um número (strtod, is_numeric): " \t\n\r\v\f". */
const ESPACOS_NUMERO = /^[ \t\n\r\v\f]*/;

/**
 * `(float) $texto` do PHP 8: espaços iniciais, depois o maior prefixo
 * numérico decimal (sinal, dígitos, ponto, expoente); sem prefixo, 0.
 * "1,5" vale 1, "abc" e "" valem 0, "1e400" vale INF (F4, DI52).
 */
export function floatPhp(valor: unknown): number {
  if (typeof valor === 'number') return valor;
  if (typeof valor === 'boolean') return valor ? 1 : 0;
  if (valor === null || valor === undefined) return 0;
  // Array: 0 se vazio, 1 se não (o (float) do PHP); objeto não chega aqui.
  if (Array.isArray(valor)) return valor.length > 0 ? 1 : 0;
  if (typeof valor !== 'string') return 0;
  const sem = valor.replace(ESPACOS_NUMERO, '');
  const m = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(sem);
  if (!m) return 0;
  return Number(m[0]);
}

/** `is_numeric()` do PHP 8: espaço antes e depois aceito, sem hexadecimal. */
export function numericoPhp(texto: string): boolean {
  return /^[ \t\n\r\v\f]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(texto);
}

// ---------------------------------------------------------------------------
// Leitura F7 (DI61) e da meta (DI28, XI23)
// ---------------------------------------------------------------------------

export interface NumeroLido {
  /** O número, ou null (vazio, não numérico, não finito ou ambíguo). */
  valor: number | null;
  /** Recusado pelo ponto de milhar ambíguo ("1.250", "6.000"). */
  ambiguo: boolean;
}

/**
 * `_indicators_parse_decimal` (M/controllers/indicators.php:735-749, F7):
 * aparado; "1.250,5" (milhar e vírgula) vale 1250,5; "1.250" / "6.000"
 * (ponto de milhar sem vírgula) é ambíguo e recusado; vírgula vira ponto;
 * vazio, não numérico ou não finito → null.
 */
export function lerNumero(texto: string | number | null | undefined): NumeroLido {
  if (typeof texto === 'number') return { valor: Number.isFinite(texto) ? texto : null, ambiguo: false };
  if (typeof texto !== 'string') return { valor: null, ambiguo: false };
  let s = trimPhp(texto);
  if (/^[-+]?\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) {
    s = s.replace(/\./g, '');
  } else if (/^[-+]?[1-9]\d{0,2}(?:\.\d{3})+$/.test(s)) {
    return { valor: null, ambiguo: true };
  }
  s = s.replace(/,/g, '.');
  if (s === '' || !numericoPhp(s)) return { valor: null, ambiguo: false };
  const n = floatPhp(s);
  return { valor: Number.isFinite(n) ? n : null, ambiguo: false };
}

/**
 * Como o cadastro lê meta, tolerância e referência — **padrão a confirmar
 * pelo dono** (docs/porte-documentos-parte2.md §5, item 3; XI23):
 *  - 'f7' (padrão): a mesma leitura dos lançamentos (lerNumero): "1.000"
 *    recusado como ambíguo, "1.250,5" vale 1250,5;
 *  - 'php': a leitura do PHP (`str_replace(',', '.')` + `is_numeric`):
 *    "1.000" vale 1, "1.250,5" não é número (DP-25).
 * Trocar = mudar esta constante e o teste "LEITURA_DA_META" do diferencial.
 */
export const LEITURA_DA_META: 'f7' | 'php' = 'f7';

/**
 * Lê um campo numérico do cadastro (DI28). Com a leitura 'php', o texto
 * vem com a vírgula trocada por ponto e só vale se `is_numeric`; com 'f7',
 * vale `lerNumero` (e `ambiguo` diz que a recusa foi pelo milhar).
 */
export function lerMeta(texto: string, leitura: 'f7' | 'php' = LEITURA_DA_META): NumeroLido {
  if (leitura === 'php') {
    const s = texto.replace(/,/g, '.');
    return { valor: s !== '' && numericoPhp(s) ? floatPhp(s) : null, ambiguo: false };
  }
  return lerNumero(texto);
}

// ---------------------------------------------------------------------------
// Texto de um float (precision 14) — DI64, DI105
// ---------------------------------------------------------------------------

/**
 * Os dígitos decimais EXATOS de um double finito positivo e a posição da
 * vírgula: valor = 0.d1d2d3... × 10^ponto. Todo double tem expansão
 * decimal finita (m × 2^e).
 */
function digitosExatos(x: number): { digitos: string; ponto: number } {
  const buf = new DataView(new ArrayBuffer(8));
  buf.setFloat64(0, x);
  const alto = buf.getUint32(0);
  const baixo = buf.getUint32(4);
  const expoenteBruto = (alto >>> 20) & 0x7ff;
  let mantissa = (BigInt(alto & 0xfffff) << 32n) | BigInt(baixo);
  let e: number;
  if (expoenteBruto === 0) {
    e = -1074;
  } else {
    mantissa |= 1n << 52n;
    e = expoenteBruto - 1075;
  }
  let inteiro: bigint;
  let casas = 0;
  if (e >= 0) {
    inteiro = mantissa << BigInt(e);
  } else {
    inteiro = mantissa * 5n ** BigInt(-e);
    casas = -e;
  }
  let digitos = inteiro.toString();
  // valor = digitos × 10^-casas = 0.digitos × 10^(len - casas)
  const ponto = digitos.length - casas;
  digitos = digitos.replace(/0+$/, '');
  return { digitos: digitos === '' ? '0' : digitos, ponto };
}

/**
 * zend_dtoa(valor, modo 2, n): os `n` primeiros dígitos significativos,
 * arredondados pela metade para o par (o "half-even" do dtoa sobre o valor
 * binário exato), sem zeros à direita, e a posição da vírgula (decpt).
 */
function dtoaModo2(x: number, n: number): { digitos: string; decpt: number } {
  const { digitos, ponto } = digitosExatos(x);
  if (digitos.length <= n) return { digitos, decpt: ponto };
  const cabeca = digitos.slice(0, n);
  const proximo = digitos.charCodeAt(n) - 48;
  const resto = digitos.slice(n + 1);
  let subir: boolean;
  if (proximo > 5) subir = true;
  else if (proximo < 5) subir = false;
  else if (/[1-9]/.test(resto)) subir = true;
  else subir = (cabeca.charCodeAt(n - 1) - 48) % 2 === 1;
  let decpt = ponto;
  let d = cabeca;
  if (subir) {
    const soma = (BigInt(cabeca) + 1n).toString();
    if (soma.length > n) {
      decpt++;
      d = soma.slice(0, n);
    } else {
      d = soma;
    }
  }
  d = d.replace(/0+$/, '');
  return { digitos: d === '' ? '0' : d, decpt };
}

/**
 * `(string) $float` do PHP 8 com `precision` = 14 (zend_gcvt): 1/3 →
 * "0.33333333333333", 25.0 → "25", 1e15 → "1.0E+15", 0.00001 → "1.0E-5",
 * -0.0 → "-0", INF → "INF", NAN → "NAN". É o texto que o PDO manda ao
 * banco (todo parâmetro vira texto) e o que a auditoria interpola.
 */
export function floatParaTextoPhp(x: number, precisao = 14): string {
  if (Number.isNaN(x)) return 'NAN';
  if (!Number.isFinite(x)) return x < 0 ? '-INF' : 'INF';
  const negativo = x < 0 || Object.is(x, -0);
  const sinal = negativo ? '-' : '';
  const abs = Math.abs(x);
  if (abs === 0) return `${sinal}0`;
  const { digitos, decpt } = dtoaModo2(abs, precisao);
  if (decpt < 0 ? decpt < -3 : decpt > precisao) {
    const exp = decpt - 1;
    const mantissa = digitos.length > 1 ? `${digitos[0]}.${digitos.slice(1)}` : `${digitos}.0`;
    return `${sinal}${mantissa}E${exp < 0 ? '-' : '+'}${Math.abs(exp)}`;
  }
  if (decpt <= 0) return `${sinal}0.${'0'.repeat(-decpt)}${digitos}`;
  const inteiro = digitos.length >= decpt ? digitos.slice(0, decpt) : digitos.padEnd(decpt, '0');
  const fracao = digitos.slice(decpt);
  return fracao === '' ? `${sinal}${inteiro}` : `${sinal}${inteiro}.${fracao}`;
}

// ---------------------------------------------------------------------------
// round() e number_format() do PHP 8.4 — DI54, DI92, DI106
// ---------------------------------------------------------------------------

const POTENCIAS_10 = Array.from({ length: 23 }, (_, i) => Number(`1e${i}`));

/** php_intpow10: as potências exatas até 10^22, pow() acima. */
function potencia10(n: number): number {
  return n >= 0 && n <= 22 ? POTENCIAS_10[n]! : Math.pow(10, n);
}

/**
 * `round($valor, $casas)` do PHP 8.4 (modo PHP_ROUND_HALF_UP,
 * ext/standard/math.c `_php_math_round`): meio para longe do zero sobre o
 * double exato, sem o "pré-arredondamento" do 8.3, com a borda calculada
 * como o 8.4 calcula (o valor exatamente na borda sobe).
 */
export function roundPhp(valor: number, casas = 0): number {
  if (!Number.isFinite(valor) || valor === 0) return valor;
  const p = Math.trunc(casas);
  const expoente = potencia10(Math.abs(p));
  let tmp: number;
  let tmp2: number;
  if (valor >= 0) {
    tmp = Math.floor(p > 0 ? valor * expoente : valor / expoente);
    tmp2 = tmp + 1;
  } else {
    tmp = Math.ceil(p > 0 ? valor * expoente : valor / expoente);
    tmp2 = tmp - 1;
  }
  if ((p > 0 ? tmp2 / expoente : tmp2 * expoente) === valor) tmp = tmp2;
  if (Math.abs(tmp) >= 1e16) return valor;
  // php_round_helper, PHP_ROUND_HALF_UP
  const meio = tmp + (Object.is(tmp, -0) || tmp < 0 ? -0.5 : 0.5);
  const borda = p > 0 ? Math.abs(meio / expoente) : Math.abs(meio * expoente);
  if (Math.abs(valor) >= borda) tmp = tmp + (Object.is(tmp, -0) || tmp < 0 ? -1 : 1);
  if (Math.abs(p) < 23) return p > 0 ? tmp / expoente : tmp * expoente;
  // Casas demais: o PHP passa por texto ("%15fe%d"); não acontece no sistema.
  const r = Number(`${tmp.toFixed(6)}e${-p}`);
  return Number.isFinite(r) ? r : valor;
}

/**
 * "%.*f" do PHP (zend_dtoa modo 3): os dígitos decimais exatos do double,
 * arredondados em `casas` pela metade para o par — o toFixed() do
 * JavaScript sobe no empate exato (50010353978723.2890625 com 6 casas dá
 * ...289063 no JavaScript e ...289062 no PHP).
 */
function fixo(x: number, casas: number): string {
  if (x === 0) return casas > 0 ? `0.${'0'.repeat(casas)}` : '0';
  const { digitos, ponto } = digitosExatos(x);
  // valor = 0.digitos × 10^ponto; queremos inteiro(valor × 10^casas) arredondado.
  const corte = ponto + casas; // quantos dígitos ficam
  let mantidos: bigint;
  if (corte <= 0) {
    // tudo abaixo da última casa: só arredonda se passar da metade
    const metade =
      corte === 0 &&
      (digitos.charCodeAt(0) - 48 > 5 || (digitos[0] === '5' && /[1-9]/.test(digitos.slice(1))));
    mantidos = metade ? 1n : 0n;
  } else {
    const cabeca = digitos.length >= corte ? digitos.slice(0, corte) : digitos.padEnd(corte, '0');
    const resto = digitos.length > corte ? digitos.slice(corte) : '';
    mantidos = BigInt(cabeca);
    if (resto !== '') {
      const primeiro = resto.charCodeAt(0) - 48;
      const subir =
        primeiro > 5 || (primeiro === 5 && (/[1-9]/.test(resto.slice(1)) || mantidos % 2n === 1n));
      if (subir) mantidos += 1n;
    }
  }
  let texto = mantidos.toString();
  if (casas === 0) return texto;
  texto = texto.padStart(casas + 1, '0');
  return `${texto.slice(0, -casas)}.${texto.slice(-casas)}`;
}

/**
 * `number_format($n, $casas, $decimal, $milhar)` do PHP 8.4
 * (`_php_math_number_format_ex`): arredonda o módulo com round() (DI106),
 * "-0" vira "0", milhar a cada 3 dígitos. INF e NAN saem como o PHP
 * ("INF", "NAN", sem sinal).
 */
export function numberFormatPhp(valor: number, casas = 0, decimal = ',', milhar = '.'): string {
  let d = valor;
  let negativo = false;
  if (d < 0) {
    negativo = true;
    d = -d;
  }
  d = roundPhp(d, casas);
  const c = Math.max(0, Math.trunc(casas));
  if (Number.isNaN(d)) return 'NAN';
  if (!Number.isFinite(d)) return 'INF';
  if (negativo && d === 0) negativo = false;
  const texto = fixo(d, c);
  const [inteiro = '0', fracao] = texto.split('.');
  let comMilhar = '';
  for (let i = 0; i < inteiro.length; i++) {
    if (i > 0 && (inteiro.length - i) % 3 === 0) comMilhar += milhar;
    comMilhar += inteiro[i];
  }
  return `${negativo ? '-' : ''}${comMilhar}${c > 0 && fracao !== undefined ? decimal + fracao : ''}`;
}

/** format_number() do módulo (M/includes/helpers.php:221): number_format((float) $n, $casas, ',', '.'). */
export function formatarNumeroPhp(valor: string | number | null | undefined, casas = 2): string {
  return numberFormatPhp(floatPhp(valor ?? 0), casas, ',', '.');
}

// ---------------------------------------------------------------------------
// ksort (SORT_REGULAR) — DI108
// ---------------------------------------------------------------------------

type ChaveDeArray = { inteiro: true; valor: bigint } | { inteiro: false; valor: string };

const MAX_LONG = 9223372036854775807n;
const MIN_LONG = -9223372036854775808n;

/** Chave de array do PHP: texto decimal canônico de um inteiro de 64 bits vira inteiro ("12", "-3"; não "012", "+1", "-0"). */
function chaveDeArray(texto: string): ChaveDeArray {
  if (/^(?:0|-?[1-9]\d*)$/.test(texto) && texto !== '-0') {
    const n = BigInt(texto);
    if (n <= MAX_LONG && n >= MIN_LONG) return { inteiro: true, valor: n };
  }
  return { inteiro: false, valor: texto };
}

/** is_numeric_string do PHP 8 sobre o texto inteiro (espaço antes e depois aceito); o valor como número. */
function numeroDoTexto(texto: string): number | null {
  return numericoPhp(texto) ? floatPhp(texto) : null;
}

/** zend_binary_strcmp: bytes UTF-8 (a ordem dos pontos de código) e depois o tamanho. */
function compararBytes(a: string, b: string): number {
  const pa = Array.from(a, (c) => c.codePointAt(0)!);
  const pb = Array.from(b, (c) => c.codePointAt(0)!);
  const n = Math.min(pa.length, pb.length);
  for (let i = 0; i < n; i++) if (pa[i] !== pb[i]) return pa[i]! < pb[i]! ? -1 : 1;
  return pa.length === pb.length ? 0 : pa.length < pb.length ? -1 : 1;
}

function tres(a: number | bigint, b: number | bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** php_array_key_compare_unstable_i: a comparação de duas chaves de array no ksort SORT_REGULAR. */
function compararChaves(a: ChaveDeArray, b: ChaveDeArray): number {
  if (a.inteiro && b.inteiro) return tres(a.valor, b.valor);
  if (!a.inteiro && !b.inteiro) {
    // zendi_smart_strcmp: os dois numéricos → como número; senão, bytes.
    const na = numeroDoTexto(a.valor);
    const nb = na === null ? null : numeroDoTexto(b.valor);
    if (na !== null && nb !== null) return tres(na, nb);
    return compararBytes(a.valor, b.valor);
  }
  // inteiro × texto (compare_longs_to_string), com o sinal invertido se preciso.
  const [inteiro, texto, sinal] = a.inteiro
    ? [a.valor, (b as { valor: string }).valor, 1]
    : [(b as { valor: bigint }).valor, (a as { valor: string }).valor, -1];
  const n = numeroDoTexto(texto);
  if (n !== null) {
    const r =
      Number.isInteger(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER
        ? tres(inteiro, BigInt(n))
        : tres(Number(inteiro), n);
    return r * sinal;
  }
  return compararBytes(inteiro.toString(), texto) * sinal;
}

/**
 * As chaves na ordem do `ksort($arr)` do PHP 8 (SORT_REGULAR, estável):
 * textos de inteiro viram chave inteira; dois textos numéricos comparam
 * como número; o resto, pelos bytes (DI12, DI16, DI76, DI82).
 */
export function ordenarComoKsort<T>(itens: readonly T[], chave: (item: T) => string): T[] {
  const comChave = itens.map((item) => ({ item, k: chaveDeArray(chave(item)) }));
  comChave.sort((x, y) => compararChaves(x.k, y.k));
  return comChave.map((c) => c.item);
}
