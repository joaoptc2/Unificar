/**
 * Ponte para o PHP nos testes diferenciais: roda o harness
 * (test/diferencial/php/harness.php) com o núcleo do sistema atual e o banco
 * de testes, e devolve os resultados.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_PHP } from './servidorPhp';

const aqui = dirname(fileURLToPath(import.meta.url));
const HARNESS = resolve(aqui, '../diferencial/php/harness.php');

export type ConsultaPhp = { tipo: string } & Record<string, unknown>;

/** `script`: outro harness (o de um módulo, como php/enfermagem.php); sem ele, o harness.php. */
export function consultarPhp<T = unknown>(consultas: ConsultaPhp[], script: string = HARNESS): T[] {
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [script], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: {
      ...process.env,
      UNIFICAR_CONFIG: CONFIG_PHP,
      UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
    },
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}
