/**
 * json_decode($texto, true, $profundidade) e json_encode($v,
 * JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES [| JSON_PRETTY_PRINT]) do
 * PHP, e as conversões de float para texto do PHP: o (string) $f (precisão
 * 14, "1.0E+25"), o json_encode (o mais curto que volta ao mesmo número,
 * "1.0e+25", "-0") e o serialize() ("d:1.0E+25;").
 *
 * O decodificador recusa o que o PHP recusa — UTF-16 sem par (\ud800
 * sozinho), caractere de controle cru dentro de texto, número fora da
 * gramática, e lista/objeto aninhado em `profundidade` níveis ou mais (com
 * 32, aceita 31: o que o PHP aceita) — e devolve os valores no modelo do
 * PHP (valor.ts): int × float, ordem das chaves, chave "123" como int.
 */
import { ArrayPhp, FloatPhp, IntGrande, intDeTexto, type ValorPhp } from './valor';

// ---------------------------------------------------------------- decodificar

class ErroJson extends Error {}

/** json_decode: o valor, ou undefined quando o PHP devolveria null por erro. */
export function decodificarJson(texto: string, profundidade: number): ValorPhp | undefined {
  try {
    const p = new Leitor(texto, profundidade);
    p.brancos();
    const v = p.valor(0);
    p.brancos();
    if (p.i !== texto.length) throw new ErroJson('sobra');
    return v;
  } catch (e) {
    if (e instanceof ErroJson) return undefined;
    throw e;
  }
}

/** UTF-8 válido? (o PHP recusa o JSON inteiro quando não é.) */
export function utf8Valido(bytes: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Decodifica bytes: UTF-8 inválido → undefined, como o JSON_ERROR_UTF8 do PHP. */
export function decodificarJsonBytes(bytes: Uint8Array, profundidade: number): ValorPhp | undefined {
  let texto: string;
  try {
    texto = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
  return decodificarJson(texto, profundidade);
}

const NUMERO = /-?(?:0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;

class Leitor {
  i = 0;
  constructor(
    private readonly s: string,
    private readonly profundidade: number,
  ) {}

  brancos(): void {
    const s = this.s;
    while (this.i < s.length) {
      const c = s.charCodeAt(this.i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) this.i++;
      else break;
    }
  }

  valor(nivel: number): ValorPhp {
    const c = this.s[this.i];
    if (c === '{') return this.objeto(nivel + 1);
    if (c === '[') return this.lista(nivel + 1);
    if (c === '"') return this.texto();
    if (c === 't' && this.s.startsWith('true', this.i)) {
      this.i += 4;
      return true;
    }
    if (c === 'f' && this.s.startsWith('false', this.i)) {
      this.i += 5;
      return false;
    }
    if (c === 'n' && this.s.startsWith('null', this.i)) {
      this.i += 4;
      return null;
    }
    return this.numero();
  }

  private conferirNivel(nivel: number): void {
    if (nivel >= this.profundidade) throw new ErroJson('profundidade');
  }

  private objeto(nivel: number): ArrayPhp {
    this.conferirNivel(nivel);
    this.i++;
    const a = new ArrayPhp();
    this.brancos();
    if (this.s[this.i] === '}') {
      this.i++;
      return a;
    }
    for (;;) {
      this.brancos();
      if (this.s[this.i] !== '"') throw new ErroJson('chave');
      const k = this.texto();
      this.brancos();
      if (this.s[this.i] !== ':') throw new ErroJson(':');
      this.i++;
      this.brancos();
      a.definir(k, this.valor(nivel));
      this.brancos();
      const c = this.s[this.i];
      if (c === ',') {
        this.i++;
        continue;
      }
      if (c === '}') {
        this.i++;
        return a;
      }
      throw new ErroJson('objeto');
    }
  }

  private lista(nivel: number): ArrayPhp {
    this.conferirNivel(nivel);
    this.i++;
    const a = new ArrayPhp();
    this.brancos();
    if (this.s[this.i] === ']') {
      this.i++;
      return a;
    }
    for (;;) {
      this.brancos();
      a.empurrar(this.valor(nivel));
      this.brancos();
      const c = this.s[this.i];
      if (c === ',') {
        this.i++;
        continue;
      }
      if (c === ']') {
        this.i++;
        return a;
      }
      throw new ErroJson('lista');
    }
  }

  private texto(): string {
    const s = this.s;
    this.i++;
    let r = '';
    let ini = this.i;
    for (;;) {
      if (this.i >= s.length) throw new ErroJson('texto aberto');
      const c = s.charCodeAt(this.i);
      if (c === 0x22) {
        r += s.slice(ini, this.i);
        this.i++;
        return r;
      }
      if (c < 0x20) throw new ErroJson('controle');
      if (c >= 0xd800 && c <= 0xdfff) {
        // texto cru com metade de par (só acontece com string JS malformada)
        const par =
          c <= 0xdbff &&
          this.i + 1 < s.length &&
          s.charCodeAt(this.i + 1) >= 0xdc00 &&
          s.charCodeAt(this.i + 1) <= 0xdfff;
        if (!par) throw new ErroJson('utf8');
        this.i += 2;
        continue;
      }
      if (c === 0x5c) {
        r += s.slice(ini, this.i);
        const e = s[this.i + 1];
        this.i += 2;
        switch (e) {
          case '"':
            r += '"';
            break;
          case '\\':
            r += '\\';
            break;
          case '/':
            r += '/';
            break;
          case 'b':
            r += '\b';
            break;
          case 'f':
            r += '\f';
            break;
          case 'n':
            r += '\n';
            break;
          case 'r':
            r += '\r';
            break;
          case 't':
            r += '\t';
            break;
          case 'u': {
            const u = this.hex4();
            if (u >= 0xd800 && u <= 0xdbff) {
              if (s[this.i] !== '\\' || s[this.i + 1] !== 'u') throw new ErroJson('utf16');
              this.i += 2;
              const baixo = this.hex4();
              if (baixo < 0xdc00 || baixo > 0xdfff) throw new ErroJson('utf16');
              r += String.fromCharCode(u, baixo);
            } else if (u >= 0xdc00 && u <= 0xdfff) {
              throw new ErroJson('utf16');
            } else {
              r += String.fromCharCode(u);
            }
            break;
          }
          default:
            throw new ErroJson('escape');
        }
        ini = this.i;
        continue;
      }
      this.i++;
    }
  }

  private hex4(): number {
    const h = this.s.slice(this.i, this.i + 4);
    if (!/^[0-9a-fA-F]{4}$/.test(h)) throw new ErroJson('hex');
    this.i += 4;
    return parseInt(h, 16);
  }

  private numero(): ValorPhp {
    NUMERO.lastIndex = this.i;
    const m = NUMERO.exec(this.s);
    if (!m || m.index !== this.i) throw new ErroJson('número');
    this.i += m[0].length;
    if (m[1] === undefined && m[2] === undefined) {
      const v = intDeTexto(m[0]);
      return v;
    }
    return new FloatPhp(Number(m[0]));
  }
}

// ---------------------------------------------------------------- float → texto

/** Algarismos exatos de um double finito e positivo: valor = 0.d1d2d3... × 10^pontoDecimal. */
function decimalExato(v: number): { digitos: string; ponto: number } {
  const buf = new DataView(new ArrayBuffer(8));
  buf.setFloat64(0, v);
  const bits = buf.getBigUint64(0);
  const expBits = Number((bits >> 52n) & 0x7ffn);
  let mantissa = bits & 0xfffffffffffffn;
  let exp: number;
  if (expBits === 0) {
    exp = -1074;
  } else {
    mantissa |= 1n << 52n;
    exp = expBits - 1075;
  }
  let digitos: string;
  let ponto: number;
  if (exp >= 0) {
    digitos = (mantissa << BigInt(exp)).toString();
    ponto = digitos.length;
  } else {
    // m / 2^k = m·5^k / 10^k
    const k = -exp;
    digitos = (mantissa * 5n ** BigInt(k)).toString();
    ponto = digitos.length - k;
  }
  const semZerosEsq = digitos.replace(/^0+/, '');
  ponto -= digitos.length - semZerosEsq.length;
  return { digitos: semZerosEsq.replace(/0+$/, '') || '0', ponto };
}

/** Os algarismos significativos (sem zeros à direita) e o ponto decimal, como o zend_dtoa. */
function algarismos(v: number, precisao: number | 'curta'): { d: string; ponto: number } {
  if (precisao === 'curta') {
    const [mant, e] = v.toExponential().split('e') as [string, string];
    const d = mant.replace('.', '').replace(/0+$/, '') || '0';
    return { d, ponto: Number(e) + 1 };
  }
  const exato = decimalExato(v);
  if (exato.digitos.length <= precisao) return { d: exato.digitos, ponto: exato.ponto };
  // arredonda a `precisao` algarismos, metade para o par (só empata quando o valor exato termina em 5)
  const corte = exato.digitos.slice(0, precisao);
  const resto = exato.digitos.slice(precisao);
  let subir: boolean;
  if (resto[0]! > '5') subir = true;
  else if (resto[0]! < '5') subir = false;
  else if (resto.length > 1) subir = true;
  else subir = Number(corte[corte.length - 1]) % 2 === 1;
  let n = BigInt(corte);
  if (subir) n += 1n;
  let d = n.toString();
  let ponto = exato.ponto;
  if (d.length > precisao) {
    ponto++;
    d = d.slice(0, precisao);
  }
  return { d: d.replace(/0+$/, '') || '0', ponto };
}

/** zend_gcvt: fixo ou científico ("1.0e+25") conforme o ponto e a precisão. */
function gcvt(v: number, precisao: number | 'curta', limite: number, e: string): string {
  if (Number.isNaN(v)) return 'NAN';
  if (!Number.isFinite(v)) return v > 0 ? 'INF' : '-INF';
  if (v === 0) return Object.is(v, -0) ? '-0' : '0';
  const neg = v < 0;
  const { d, ponto } = algarismos(Math.abs(v), precisao);
  let r: string;
  if (ponto < -3 || ponto > limite) {
    const exp = ponto - 1;
    r = `${d[0]}.${d.length > 1 ? d.slice(1) : '0'}${e}${exp < 0 ? '-' : '+'}${Math.abs(exp)}`;
  } else if (ponto <= 0) {
    r = `0.${'0'.repeat(-ponto)}${d}`;
  } else if (ponto >= d.length) {
    r = d + '0'.repeat(ponto - d.length);
  } else {
    r = `${d.slice(0, ponto)}.${d.slice(ponto)}`;
  }
  return neg ? `-${r}` : r;
}

/** (string) $float — precisão 14, "E". */
export function floatParaTexto(v: number): string {
  return gcvt(v, 14, 14, 'E');
}

/** Float no json_encode (serialize_precision = -1): o mais curto, "e". */
export function floatJson(v: number): string {
  return gcvt(v, 'curta', 17, 'e');
}

/** Float no serialize(): o mais curto, "E". */
export function floatSerialize(v: number): string {
  return gcvt(v, 'curta', 17, 'E');
}

/** (string) $v de um escalar do modelo do PHP. */
export function paraTexto(v: ValorPhp): string {
  if (v === null || v === false) return '';
  if (v === true) return '1';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (v instanceof IntGrande) return v.texto;
  if (v instanceof FloatPhp) return floatParaTexto(v.valor);
  return 'Array';
}

// ---------------------------------------------------------------- codificar

const ESCAPES: Record<string, string> = {
  '"': '\\"',
  '\\': '\\\\',
  '\b': '\\b',
  '\f': '\\f',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

// eslint-disable-next-line no-control-regex
const A_ESCAPAR = /["\\\u0000-\u001f\u2028\u2029]/g;

export function textoJson(s: string): string {
  return `"${s.replace(A_ESCAPAR, (c) => ESCAPES[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`;
}

/**
 * json_encode com JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES (e
 * JSON_PRETTY_PRINT com `bonito`) de valores JavaScript comuns na ordem das
 * chaves; números como o float do PHP (inteiros saem sem ponto; -0 sai
 * "-0"); objeto vazio sai "[]", como o array vazio do PHP.
 */
export function codificarJson(valor: unknown, bonito = false): string {
  return codificar(valor, bonito, 0);
}

function codificar(v: unknown, bonito: boolean, nivel: number): string {
  if (v === null || v === undefined) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (typeof v === 'number') return floatJson(v);
  if (typeof v === 'string') return textoJson(v);
  const quebra = bonito ? `\n${'    '.repeat(nivel + 1)}` : '';
  const fim = bonito ? `\n${'    '.repeat(nivel)}` : '';
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    return `[${v.map((x) => quebra + codificar(x, bonito, nivel + 1)).join(',')}${fim}]`;
  }
  const entradas = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
  if (entradas.length === 0) return '[]';
  const sep = bonito ? ': ' : ':';
  return `{${entradas.map(([k, x]) => quebra + textoJson(k) + sep + codificar(x, bonito, nivel + 1)).join(',')}${fim}}`;
}

/**
 * json_encode de um valor do modelo do PHP (o que json_decode devolveu e foi
 * alterado), com JSON_UNESCAPED_UNICODE e, sem `barrasCruas`, a barra
 * escapada ("\/"). Array com chaves 0..n-1 em ordem vira lista; o resto,
 * objeto — como o PHP decide.
 */
export function codificarValorPhp(v: ValorPhp, barrasCruas = false): string {
  const txt = (s: string) => (barrasCruas ? textoJson(s) : textoJson(s).replace(/\//g, '\\/'));
  if (v === null) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (typeof v === 'number') return String(v);
  if (v instanceof IntGrande) return v.texto;
  if (v instanceof FloatPhp) return floatJson(v.valor);
  if (typeof v === 'string') return txt(v);
  const entradas = v.entradas();
  const lista = entradas.every(([k], i) => k === i);
  if (lista) return `[${entradas.map(([, x]) => codificarValorPhp(x, barrasCruas)).join(',')}]`;
  return `{${entradas.map(([k, x]) => `${txt(String(k))}:${codificarValorPhp(x, barrasCruas)}`).join(',')}}`;
}
