/**
 * O json_decode(…, true) do PHP e o (string) de um escalar lido dele, para o
 * arquivo de tema importado e o values_json dos temas salvos
 * (docs/porte-aparencia.md AP59; revisão 1, fid1-02 e fid1-03).
 *
 * O que o JSON.parse faz diferente e aqui é corrigido:
 *  - BOM no começo: o TextDecoder o tirava em silêncio e o tema entrava; o
 *    json_decode devolve NULL ("O arquivo não é um tema válido");
 *  - número: o PHP lê inteiro em int64 (exato acima de 2^53) e o resto em
 *    double, e o (string) escreve o double com `precision` = 14 (o padrão; o
 *    deploy não muda) no formato "1.0E+15", "-0", "INF" — o String() do JS
 *    dava "1000000000000000", "0" e perdia os dígitos do inteiro grande. O
 *    texto do número vem do próprio JSON (o `context.source` do reviver);
 *  - escape de UTF-16 sem par (`"\ud800"`): o PHP recusa o JSON inteiro;
 *  - aninhamento: o PHP recusa a partir de 512 níveis de lista/objeto.
 */

/** Um número do JSON com o texto em que foi escrito. */
export class NumeroJson {
  constructor(
    readonly texto: string,
    readonly valor: number,
  ) {}
}

/** O valor do json_decode sem o texto dos números (o array do PHP visto como dado). */
export function semNumeroJson(v: unknown): unknown {
  if (v instanceof NumeroJson) return v.valor;
  if (Array.isArray(v)) return v.map(semNumeroJson);
  if (typeof v === 'object' && v !== null) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, semNumeroJson(x)]));
  }
  return v;
}

const SURROGATE_SOLTO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** O nível mais fundo de listas e objetos, lido no texto (fora das strings). */
function profundidade(texto: string): number {
  let atual = 0;
  let maior = 0;
  let emString = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    if (emString) {
      if (c === 0x5c) i++;
      else if (c === 0x22) emString = false;
    } else if (c === 0x22) emString = true;
    else if (c === 0x5b || c === 0x7b) maior = Math.max(maior, ++atual);
    else if (c === 0x5d || c === 0x7d) atual--;
  }
  return maior;
}

/** Profundidade máxima que o json_decode aceita com o limite padrão (512): 511 níveis. */
export const PROFUNDIDADE_JSON_PHP = 511;

type Reviver = (this: unknown, chave: string, valor: unknown, contexto?: { source?: string }) => unknown;

/**
 * json_decode($texto, true): o valor (com os números como NumeroJson), ou
 * `undefined` quando o PHP devolveria NULL por erro. O JSON `null` dá null.
 */
export function jsonDecodePhp(texto: string): unknown {
  if (texto.charCodeAt(0) === 0xfeff) return undefined;
  let invalido = false;
  const reviver: Reviver = (chave, valor, contexto) => {
    if (SURROGATE_SOLTO.test(chave)) invalido = true;
    if (typeof valor === 'string' && SURROGATE_SOLTO.test(valor)) invalido = true;
    if (typeof valor === 'number') return new NumeroJson(contexto?.source ?? String(valor), valor);
    return valor;
  };
  let dados: unknown;
  try {
    dados = JSON.parse(texto, reviver as Parameters<typeof JSON.parse>[1]);
  } catch {
    return undefined;
  }
  if (invalido || profundidade(texto) > PROFUNDIDADE_JSON_PHP) return undefined;
  return dados;
}

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/** Os dígitos exatos de um double positivo e a posição do ponto (valor = 0.DIGITOS × 10^ponto). */
function decimalExato(x: number): { digitos: string; ponto: number } {
  const vista = new DataView(new ArrayBuffer(8));
  vista.setFloat64(0, x);
  const alto = vista.getUint32(0);
  const baixo = vista.getUint32(4);
  const expoente = (alto >>> 20) & 0x7ff;
  let mantissa = (BigInt(alto & 0xfffff) << 32n) | BigInt(baixo);
  let e2: number;
  if (expoente === 0) e2 = -1074;
  else {
    mantissa |= 1n << 52n;
    e2 = expoente - 1075;
  }
  let digitos: string;
  let ponto: number;
  if (e2 >= 0) {
    digitos = (mantissa << BigInt(e2)).toString();
    ponto = digitos.length;
  } else {
    digitos = (mantissa * 5n ** BigInt(-e2)).toString();
    ponto = digitos.length + e2;
  }
  return { digitos: digitos.replace(/0+$/, ''), ponto };
}

/**
 * zend_gcvt(valor, 14, '.', 'E') — o (string) de um double do PHP com
 * precision 14: 14 algarismos significativos arredondados ao par (o
 * zend_dtoa no modo 2), sem zeros no fim; notação científica quando o
 * expoente decimal passa de 14 ou fica abaixo de -4 ("1.0E+15", "1.5E-7").
 */
export function textoDoDoublePhp(x: number, precisao = 14): string {
  if (Number.isNaN(x)) return 'NAN';
  if (!Number.isFinite(x)) return x > 0 ? 'INF' : '-INF';
  if (x === 0) return Object.is(x, -0) ? '-0' : '0';
  const sinal = x < 0 ? '-' : '';
  let { digitos, ponto } = decimalExato(Math.abs(x));
  if (digitos.length > precisao) {
    let cabeca = digitos.slice(0, precisao);
    const resto = digitos.slice(precisao);
    const subir =
      resto[0]! > '5' ||
      (resto[0] === '5' && (/[1-9]/.test(resto.slice(1)) || Number(cabeca.at(-1)) % 2 === 1));
    if (subir) {
      const mais = (BigInt(cabeca) + 1n).toString();
      if (mais.length > cabeca.length) ponto++;
      cabeca = mais.slice(0, precisao);
    }
    digitos = cabeca.replace(/0+$/, '');
  }
  if (ponto < 0 ? ponto < -3 : ponto > precisao) {
    const exp = ponto - 1;
    const mantissa = `${digitos[0]}.${digitos.length > 1 ? digitos.slice(1) : '0'}`;
    return `${sinal}${mantissa}E${exp < 0 ? '-' : '+'}${Math.abs(exp)}`;
  }
  if (ponto <= 0) return `${sinal}0.${'0'.repeat(-ponto)}${digitos}`;
  const inteira = digitos.slice(0, ponto).padEnd(ponto, '0');
  const fracao = digitos.slice(ponto);
  return `${sinal}${inteira}${fracao !== '' ? `.${fracao}` : ''}`;
}

/**
 * O (string) do PHP de um número do JSON: inteiro que cabe em int64 sai como
 * foi escrito ("-0" vira "0"); inteiro maior e número com ponto ou expoente
 * são double (textoDoDoublePhp).
 */
export function textoDoNumeroPhp(n: NumeroJson): string {
  if (/^-?\d+$/.test(n.texto)) {
    const inteiro = BigInt(n.texto);
    if (inteiro >= INT64_MIN && inteiro <= INT64_MAX) return inteiro.toString();
  }
  return textoDoDoublePhp(n.valor);
}
