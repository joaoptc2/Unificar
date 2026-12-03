/**
 * Build de produção da API: um único dist/index.js (ESM, Node 22) com os
 * pacotes do workspace (@unificar/shared, @unificar/db) embutidos — eles são
 * TypeScript puro e não têm build próprio. As dependências do npm ficam de
 * fora (são instaladas no servidor com `pnpm deploy --prod`), inclusive as
 * nativas (@node-rs/bcrypt), que não podem ser empacotadas.
 */
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const externas = Object.keys(pkg.dependencies).filter((d) => !d.startsWith('@unificar/'));

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  // Dependências do npm e seus subcaminhos (ex.: drizzle-orm/mysql-core).
  external: externas.flatMap((d) => [d, `${d}/*`]),
  logLevel: 'info',
});
