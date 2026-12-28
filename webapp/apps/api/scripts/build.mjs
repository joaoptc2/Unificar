/**
 * Build de produção da API: dist/index.js (o servidor), dist/tarefas.js (o
 * comando das tarefas agendadas, docs/porte-nucleo.md §3.4),
 * dist/planejamento-recalcular.js (o recálculo em lote do Planejamento,
 * docs/porte-planejamento.md PL155) e os comandos da etapa 3
 * (docs/porte-administracao.md §3.4): dist/migracoes.js (as atualizações de
 * banco) e dist/contas.js (as contas de administrador), e o reenvio em
 * massa da senha padrão do RH (dist/rh-senhas-reenviar.js, docs/porte-rh.md
 * DR20), e os da virada (etapa 11): dist/schema-confere.js e
 * dist/arquivos-conferir.js, ESM para o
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
  ['src/migracoes.ts', 'dist/migracoes.js'],
  ['src/contas.ts', 'dist/contas.js'],
  ['src/rhSenhasReenviar.ts', 'dist/rh-senhas-reenviar.js'],
  // Etapa 11 (webapp/docs/virada.md V9 e V12): o schema-confere e a
  // conferência dos arquivos referenciados, que rodam no servidor na virada.
  ['src/schemaConfere.ts', 'dist/schema-confere.js'],
  ['src/arquivosConferir.ts', 'dist/arquivos-conferir.js'],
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
