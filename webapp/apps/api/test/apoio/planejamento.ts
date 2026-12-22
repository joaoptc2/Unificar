/**
 * Apoio dos testes do Planejamento: o harness PHP das funções puras do
 * módulo (test/diferencial/php/planejamento.php) rodado com o PHP 8.3 local
 * e com o 8.4 (quando existe), e um gerador pseudoaleatório de semente fixa.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PerfilPhp } from '@unificar/diagramas';

const aqui = dirname(fileURLToPath(import.meta.url));
const HARNESS = resolve(aqui, '../diferencial/php/planejamento.php');

export interface PhpDoTeste {
  perfil: PerfilPhp;
  bin: string;
}

/** Os PHP disponíveis: o 8.3 (PHP_BIN ou php) e o 8.4 (PHP84_BIN ou /opt/php84/bin/php). */
export function phpsDoTeste(): PhpDoTeste[] {
  const r: PhpDoTeste[] = [{ perfil: { versao: '8.3' }, bin: process.env.PHP_BIN ?? 'php' }];
  const p84 = process.env.PHP84_BIN ?? '/opt/php84/bin/php';
  if (existsSync(p84)) r.push({ perfil: { versao: '8.4' }, bin: p84 });
  return r;
}

export type CasoPhp = { tipo: string } & Record<string, unknown>;

export function rodarHarness<T = unknown>(bin: string, casos: CasoPhp[]): T[] {
  const saida = execFileSync(bin, [HARNESS], {
    input: JSON.stringify({ casos }),
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

/** mulberry32: aleatório reproduzível. */
export function aleatorio(semente: number) {
  let a = semente >>> 0;
  const proximo = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    proximo,
    inteiro: (min: number, max: number) => min + Math.floor(proximo() * (max - min + 1)),
    escolher: <T>(lista: readonly T[]): T => lista[Math.floor(proximo() * lista.length)]!,
    chance: (p: number) => proximo() < p,
  };
}
export type Aleatorio = ReturnType<typeof aleatorio>;
