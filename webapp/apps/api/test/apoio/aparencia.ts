/**
 * Apoio dos testes da Aparência (docs/porte-aparencia.md §7): o harness PHP
 * da área (test/diferencial/php/aparencia.php), os sorteios de conjuntos de
 * marca com semente fixa e as imagens fictícias dos envios.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Aparencia } from '@unificar/shared';
import type { ConsultaPhp } from './php';
import { CONFIG_PHP } from './servidorPhp';
import { escolher, sorteador } from './nucleo';

const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), '../diferencial/php/aparencia.php');

/** Roda o harness da Aparência com o banco de testes (ou outro). */
export function consultarAparenciaPhp<T = unknown>(consultas: ConsultaPhp[], banco?: string): T[] {
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [HARNESS], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: {
      ...process.env,
      UNIFICAR_CONFIG: CONFIG_PHP,
      UNIFICAR_DB_NAME: banco ?? process.env.DB_NAME ?? 'unificar_webapp_test',
    },
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

const HEX = '0123456789abcdefABCDEF';

/** Uma cor sorteada: válida (curta, longa, maiúscula), inválida ou vazia. */
export function corSorteada(r: () => number): string {
  const tipo = r();
  const hex = (n: number) => Array.from({ length: n }, () => escolher(r, HEX.split(''))).join('');
  if (tipo < 0.55) return `#${hex(6)}`;
  if (tipo < 0.7) return `#${hex(3)}`;
  if (tipo < 0.78) return ` #${hex(6)} `;
  if (tipo < 0.86) return escolher(r, ['', 'azul', '#12345', '#ggg', 'red', '#1234567', '0d5c8f']);
  // cores das bordas: muito claras e muito escuras
  return escolher(r, ['#ffffff', '#000000', '#fefefe', '#010101', '#ffc107', '#0f172a', '#e5e7eb']);
}

/** Um conjunto de marca sorteado (as chaves da paleta e do CSS, com valores bons e ruins). */
export function marcaSorteada(r: () => number): Partial<Aparencia.ValoresMarca> {
  const v: Partial<Record<Aparencia.ChaveMarca, string>> = {};
  for (const k of [
    'primary',
    'accent',
    'sidebar_bg',
    'sidebar_text',
    'body_bg',
    'topbar_bg',
    'success',
    'warning',
    'danger',
    'info',
    'dark_body_bg',
    'dark_sidebar_bg',
    'dark_primary',
  ] as const) {
    if (r() < 0.8) v[k] = corSorteada(r);
  }
  const lista = <T extends object>(o: T) => [...Object.keys(o), 'outro', ''];
  v.topbar_style = escolher(r, lista(Aparencia.ESTILOS_TOPO));
  v.font = escolher(r, lista(Aparencia.FONTES));
  v.density = escolher(r, lista(Aparencia.DENSIDADES));
  v.shadow = escolher(r, lista(Aparencia.SOMBRAS));
  v.theme_mode = escolher(r, lista(Aparencia.MODOS_TEMA));
  v.theme_toggle = escolher(r, ['0', '1', '']);
  for (const k of ['radius', 'sidebar_width', 'topbar_height', 'font_size', 'login_card_width'] as const) {
    v[k] = escolher(r, ['0', '8', '12', '24', '30', '-5', 'abc', '1e2', '400', '13', '20', ' 15 ', '']);
  }
  return v;
}

export { sorteador };

/** Um PNG 1×1 válido (o MIME real é image/png). */
export const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
