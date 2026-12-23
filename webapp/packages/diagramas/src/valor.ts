/**
 * Os valores como o PHP os enxerga depois de json_decode($json, true): int e
 * float são tipos diferentes (o id do nó aceita int e recusa float), os
 * arrays guardam a ordem de inserção mesmo com chaves numéricas (o objeto do
 * JavaScript põe "1" antes de "a") e uma chave "123" vira o inteiro 123.
 *
 * Representação:
 *   null | boolean | string            → os mesmos;
 *   number                             → int (inteiro seguro, nunca -0);
 *   IntGrande                          → int fora do Number seguro (até 64 bits);
 *   FloatPhp                           → float;
 *   ArrayPhp                           → array (lista ou mapa, na ordem).
 */
import { textoNumericoPhp } from './php';

export class FloatPhp {
  constructor(readonly valor: number) {}
}

export class IntGrande {
  /** Os algarismos como vieram (int de 64 bits que o Number não guarda exato). */
  constructor(readonly texto: string) {}
}

export type ChavePhp = string | number;

export class ArrayPhp {
  readonly mapa = new Map<ChavePhp, ValorPhp>();
  private proximo = 0;

  static de(valores: readonly ValorPhp[]): ArrayPhp {
    const a = new ArrayPhp();
    for (const v of valores) a.empurrar(v);
    return a;
  }

  /** $a[] = $v */
  empurrar(v: ValorPhp): void {
    this.mapa.set(this.proximo, v);
    this.proximo++;
  }

  /** $a[$k] = $v (a chave já normalizada pelo PHP). */
  definir(chave: string, v: ValorPhp): void {
    const k = chaveDoPhp(chave);
    this.mapa.set(k, v);
    if (typeof k === 'number' && k >= this.proximo) this.proximo = k + 1;
  }

  /** $a[$k] ?? null */
  ler(chave: ChavePhp): ValorPhp {
    const k = typeof chave === 'string' ? chaveDoPhp(chave) : chave;
    const v = this.mapa.get(k);
    return v === undefined ? null : v;
  }

  /** isset($a[$k]) */
  definido(chave: ChavePhp): boolean {
    return this.ler(chave) !== null;
  }

  get tamanho(): number {
    return this.mapa.size;
  }

  valores(): ValorPhp[] {
    return [...this.mapa.values()];
  }

  entradas(): [ChavePhp, ValorPhp][] {
    return [...this.mapa.entries()];
  }
}

export type ValorPhp = null | boolean | string | number | IntGrande | FloatPhp | ArrayPhp;

const INT_MAX = 9223372036854775807n;
const INT_MIN = -9223372036854775808n;

/** Chave de array como o PHP a guarda: "123" e "-5" viram int; "05", "-0" e "1.0" ficam texto. */
export function chaveDoPhp(chave: string): ChavePhp {
  if (/^(?:0|-?[1-9]\d*)$/.test(chave)) {
    const n = BigInt(chave);
    if (n >= INT_MIN && n <= INT_MAX) {
      return Number.isSafeInteger(Number(chave)) ? Number(chave) : chave;
    }
  }
  return chave;
}

/** Int do PHP a partir de algarismos: número quando seguro, IntGrande até 64 bits, senão float. */
export function intDeTexto(texto: string): number | IntGrande | FloatPhp {
  const n = BigInt(texto);
  if (n < INT_MIN || n > INT_MAX) return new FloatPhp(Number(texto));
  const num = Number(texto);
  if (Number.isSafeInteger(num)) return num === 0 ? 0 : num;
  return new IntGrande(n.toString());
}

// ---------------------------------------------------------------- testes de tipo do PHP

export const ehArray = (v: ValorPhp): v is ArrayPhp => v instanceof ArrayPhp;
export const ehString = (v: ValorPhp): v is string => typeof v === 'string';
export const ehInt = (v: ValorPhp): v is number | IntGrande =>
  typeof v === 'number' || v instanceof IntGrande;

/** is_scalar($v): int, float, string ou bool. */
export const ehEscalar = (v: ValorPhp): boolean => v !== null && !(v instanceof ArrayPhp);

/** is_numeric($v). */
export function ehNumerico(v: ValorPhp): boolean {
  if (typeof v === 'number' || v instanceof IntGrande || v instanceof FloatPhp) return true;
  return typeof v === 'string' && textoNumericoPhp(v);
}

/** (float) $v — para valores numéricos (is_numeric já conferido) e os demais escalares. */
export function paraFloat(v: ValorPhp): number {
  if (typeof v === 'number') return v;
  if (v instanceof FloatPhp) return v.valor;
  if (v instanceof IntGrande) return Number(v.texto);
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') {
    // o prefixo numérico, como o strtod do PHP
    const m = /^[ \t\n\r\v\f]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(v);
    return m ? Number(m[0].trim()) : 0;
  }
  if (v instanceof ArrayPhp) return v.tamanho > 0 ? 1 : 0;
  return 0;
}

/** (int) de um float já limitado (truncado para zero, sem -0). */
export function truncarInt(f: number): number {
  return Math.trunc(f) || 0;
}

/** empty($v). */
export function vazio(v: ValorPhp): boolean {
  if (v === null || v === false) return true;
  if (typeof v === 'number') return v === 0;
  if (v instanceof FloatPhp) return v.valor === 0;
  if (typeof v === 'string') return v === '' || v === '0';
  if (v instanceof ArrayPhp) return v.tamanho === 0;
  return false;
}

/** (array) $v. */
export function paraArray(v: ValorPhp): ArrayPhp {
  if (v instanceof ArrayPhp) return v;
  if (v === null) return new ArrayPhp();
  return ArrayPhp.de([v]);
}

/** $v === $outro para texto: só string igual (in_array estrito com uma lista de textos). */
export function textoEm(v: ValorPhp, opcoes: readonly string[]): v is string {
  return typeof v === 'string' && opcoes.includes(v);
}

// ---------------------------------------------------------------- do JavaScript

/**
 * O que o PHP veria se recebesse JSON.stringify(valor): números inteiros com
 * menos de 21 algarismos viram int (o JSON os escreve sem ponto), os demais
 * float; objetos viram arrays na ordem das chaves do objeto. É o caminho do
 * navegador: o editor guarda objetos comuns e a mesma validação os lê.
 */
export function deJs(valor: unknown): ValorPhp {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'boolean' || typeof valor === 'string') return valor;
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) return null;
    if (Number.isInteger(valor) && Math.abs(valor) < 1e21) return intDeTexto(BigInt(valor).toString());
    return new FloatPhp(valor);
  }
  if (Array.isArray(valor)) return ArrayPhp.de(valor.map(deJs));
  if (typeof valor === 'object') {
    const a = new ArrayPhp();
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (v === undefined) continue;
      a.definir(k, deJs(v));
    }
    return a;
  }
  return null;
}
