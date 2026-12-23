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

/** A versão (maior.menor) de um binário do PHP, ou null quando ele não roda. */
export function versaoDoPhp(bin: string): string | null {
  try {
    return execFileSync(bin, ['-r', 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Os PHP disponíveis, cada um com o perfil da versão que ele É (fid2-04): o PHP_BIN (a
 * convenção do projeto para "o PHP dos diferenciais", que pode ser o 8.4), o PHP84_BIN ou
 * /opt/php84/bin/php e o php do PATH — sem repetir versão. Antes, o PHP_BIN levava o rótulo
 * 8.3 sem conferir: com PHP_BIN=/opt/php84/bin/php, a saída do 8.4 era comparada ao perfil 8.3.
 */
export function phpsDoTeste(): PhpDoTeste[] {
  const p84 = process.env.PHP84_BIN ?? '/opt/php84/bin/php';
  const candidatos = [process.env.PHP_BIN ?? 'php', ...(existsSync(p84) ? [p84] : []), 'php'];
  const r: PhpDoTeste[] = [];
  for (const bin of candidatos) {
    const v = versaoDoPhp(bin);
    if ((v === '8.3' || v === '8.4') && !r.some((x) => x.perfil.versao === v))
      r.push({ perfil: { versao: v }, bin });
  }
  return r.sort((a, b) => a.perfil.versao.localeCompare(b.perfil.versao));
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
