#!/usr/bin/env node
/**
 * Recálculo em lote do progresso dos planos (docs/porte-planejamento.md,
 * PL155; o módulo não tem rotina agendada). O comando mora em
 * src/planejamentoRecalcular.ts; este arquivo só o chama:
 *
 *   # prévia (nada é gravado; um usuário do banco só com SELECT serve):
 *   node apps/api/scripts/planejamento-recalcular.mjs
 *   # grava numa transação e audita "plan_progress_recalculated" por plano:
 *   node apps/api/scripts/planejamento-recalcular.mjs --aplicar
 *
 * Lê a configuração do ambiente (DB_*, como a API), e o .env do webapp se
 * houver. Com o código-fonte e o tsx à mão (desenvolvimento), roda o
 * TypeScript; no servidor, o build (dist/planejamento-recalcular.js).
 * A saída só traz ids e números. Códigos: 0 ok, 1 falhou (nada gravado),
 * 2 opção desconhecida.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const env = new URL('../../../.env', import.meta.url);
if (existsSync(env)) process.loadEnvFile(fileURLToPath(env));

const fonte = new URL('../src/planejamentoRecalcular.ts', import.meta.url);
const pronto = new URL('../dist/planejamento-recalcular.js', import.meta.url);

let tsx = null;
if (existsSync(fonte)) {
  try {
    tsx = await import('tsx/esm/api');
  } catch {
    tsx = null;
  }
}
if (tsx) {
  await tsx.tsImport(fonte.href, import.meta.url);
} else if (existsSync(pronto)) {
  await import(pronto.href);
} else {
  process.stderr.write('Falhou, nada foi gravado: comando não encontrado (rode o build da API)\n');
  process.exit(1);
}
