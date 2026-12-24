/**
 * Apoio dos testes dos Documentos, parte 2 (docs/porte-documentos-parte2.md
 * §7): o harness PHP da parte 2 (test/diferencial/php/documentos2.php), a
 * leitura dos floats que ele devolve como texto e o PHP 8.4 (o da produção)
 * para o que muda entre versões — round() e number_format().
 */
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ConsultaPhp } from './php';
import { CONFIG_PHP } from './servidorPhp';

const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), '../diferencial/php/documentos2.php');

/** O PHP da produção (8.4): PHP84_BIN, senão /opt/php84/bin/php se existir; null sem ele. */
export const PHP_84: string | null =
  process.env.PHP84_BIN ?? (existsSync('/opt/php84/bin/php') ? '/opt/php84/bin/php' : null);

/** Roda o harness da parte 2 (o php do PATH ou PHP_BIN; `php` escolhe outro, como o 8.4). */
export function consultarDocumentos2Php<T = unknown>(consultas: ConsultaPhp[], php?: string): T[] {
  let saida: string;
  try {
    saida = execFileSync(php ?? process.env.PHP_BIN ?? 'php', [HARNESS], {
      input: JSON.stringify({ consultas }),
      encoding: 'utf8',
      env: {
        ...process.env,
        UNIFICAR_CONFIG: CONFIG_PHP,
        UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
      },
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (e) {
    const err = e as { stderr?: string; stdout?: string; status?: number; signal?: string };
    if (process.env.DOC2_DEPURAR) writeFileSync(process.env.DOC2_DEPURAR, JSON.stringify({ consultas }));
    throw new Error(
      `harness da parte 2 falhou (${err.status ?? '-'} ${err.signal ?? '-'}): ${(err.stderr ?? '').slice(0, 2000)} ${(err.stdout ?? '').slice(0, 500)}`,
      { cause: e },
    );
  }
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

/** Um número como o harness o devolve: {i: inteiro} ou {f: float em texto, INF, -INF, NAN, -0}. */
export type NumeroPhp = { i: string } | { f: string } | null;

/** O double de um NumeroPhp (null fica null). */
export function lerNumeroPhp(n: NumeroPhp): number | null {
  if (n === null) return null;
  if ('i' in n) return Number(n.i);
  if (n.f === 'NAN') return NaN;
  if (n.f === 'INF') return Infinity;
  if (n.f === '-INF') return -Infinity;
  if (n.f === '-0') return -0;
  return Number(n.f);
}

/** Converte recursivamente os NumeroPhp de uma estrutura do harness em números. */
export function numerosDoPhp(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(numerosDoPhp);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const chaves = Object.keys(o);
    if (chaves.length === 1 && (chaves[0] === 'i' || chaves[0] === 'f') && typeof o[chaves[0]] === 'string') {
      return lerNumeroPhp(o as NumeroPhp);
    }
    return Object.fromEntries(chaves.map((k) => [k, numerosDoPhp(o[k])]));
  }
  return v;
}

/** Mesmo double (NaN = NaN; -0 e 0 distintos só com `sinal`). */
export function mesmoDouble(a: number | null, b: number | null, sinal = false): boolean {
  if (a === null || b === null) return a === b;
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  return sinal ? Object.is(a, b) : a === b;
}

/** Distância em ulps entre dois doubles finitos (0 = iguais). */
export function ulps(a: number, b: number): number {
  if (a === b) return 0;
  const buf = new DataView(new ArrayBuffer(16));
  buf.setFloat64(0, a);
  buf.setFloat64(8, b);
  const ia = buf.getBigInt64(0);
  const ib = buf.getBigInt64(8);
  const ord = (x: bigint) => (x < 0n ? -(x & 0x7fffffffffffffffn) : x);
  const d = ord(ia) - ord(ib);
  return Number(d < 0n ? -d : d);
}
