/**
 * Build de produção da API: dist/index.js (o servidor), dist/tarefas.js (o
 * comando das tarefas agendadas, docs/porte-nucleo.md §3.4) e
 * dist/planejamento-recalcular.js (o recálculo em lote do Planejamento,
 * docs/porte-planejamento.md PL155), ESM para o
 * Node 22, com os pacotes do workspace (@unificar/shared, @unificar/db)
 * embutidos — eles são TypeScript puro e não têm build próprio. As
 * dependências do npm ficam de fora (são instaladas no servidor com
 * `pnpm deploy --prod`), inclusive as nativas (@node-rs/bcrypt), que não
 * podem ser empacotadas. As entradas leem o mesmo .env.
 */
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const externas = Object.keys(pkg.dependencies).filter((d) => !d.startsWith('@unificar/'));

for (const [entrada, saida] of [
  ['src/index.ts', 'dist/index.js'],
  ['src/tarefas.ts', 'dist/tarefas.js'],
  ['src/planejamentoRecalcular.ts', 'dist/planejamento-recalcular.js'],
]) {
  await build({
    entryPoints: [entrada],
    outfile: saida,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    sourcemap: true,
    // Dependências do npm e seus subcaminhos (ex.: drizzle-orm/mysql-core).
    external: externas.flatMap((d) => [d, `${d}/*`]),
    logLevel: 'info',
  });
}
