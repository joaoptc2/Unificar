#!/usr/bin/env node
/**
 * Recria os DOIS bancos dos testes (etapa 11, webapp/docs/virada.md V2;
 * migracao-total.md §2, item 1):
 *
 *  - o banco do APP (DB_NAME, padrão unificar_webapp_test): o do
 *    scripts/banco-local.php MAIS as migrações do D (sql/migrations/node/)
 *    aplicadas pelo executor do Node (apps/api/src/migracoes.ts --aplicar),
 *    como no dia da virada. É onde rodam o schema-confere, a integração do
 *    app e o e2e;
 *  - o banco dos DIFERENCIAIS (DB_NAME_DIFERENCIAL, padrão <DB_NAME>_dif): só
 *    o do banco-local.php, sem as migrações do D — o esquema do PHP de
 *    produção, onde o PHP roda como especificação.
 *
 *   node scripts/bancos-de-teste.mjs            # os dois (nomes do ambiente)
 *   node scripts/bancos-de-teste.mjs --app      # só o do app
 *   node scripts/bancos-de-teste.mjs --diferencial
 *
 * Recusa nome que não tenha "test" (nunca recria um banco de verdade).
 * Conexão: DB_SOCKET (padrão /run/mysqld/mysqld.sock) ou DB_HOST/DB_PORT,
 * DB_USER (padrão root), DB_PASSWORD; o PHP do PATH ou PHP_BIN.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEBAPP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = resolve(WEBAPP, '..');
const API = join(WEBAPP, 'apps/api');

const app = process.env.DB_NAME ?? 'unificar_webapp_test';
const dif = process.env.DB_NAME_DIFERENCIAL ?? `${app}_dif`;
const args = new Set(process.argv.slice(2));
const so = args.has('--app') ? 'app' : args.has('--diferencial') ? 'dif' : 'os dois';

for (const nome of [app, dif]) {
  if (!/^[A-Za-z0-9_]{1,64}$/.test(nome) || !/test/i.test(nome)) {
    console.error(`recusado: "${nome}" não parece banco de teste (o nome precisa ter "test")`);
    process.exit(2);
  }
}
if (app === dif) {
  console.error('recusado: DB_NAME e DB_NAME_DIFERENCIAL precisam ser bancos diferentes');
  process.exit(2);
}

const ambienteDoPhp = {
  ...process.env,
  ...(process.env.DB_PASSWORD !== undefined ? { DB_PASS: process.env.DB_PASSWORD } : {}),
};

function rodar(rotulo, comando, argumentos, opcoes = {}) {
  const r = spawnSync(comando, argumentos, { encoding: 'utf8', ...opcoes });
  if (r.status !== 0) {
    process.stderr.write(`${r.stdout ?? ''}${r.stderr ?? ''}`);
    console.error(`falhou: ${rotulo} (código ${r.status})`);
    process.exit(1);
  }
  return r.stdout;
}

function bancoLocal(nome) {
  rodar(
    `banco-local.php ${nome}`,
    process.env.PHP_BIN ?? 'php',
    [join(RAIZ, 'scripts/banco-local.php'), nome, '--recriar'],
    {
      env: ambienteDoPhp,
    },
  );
}

if (so !== 'app') {
  bancoLocal(dif);
  console.log(`${dif}: criado do sql/ (sem as migrações do D) — banco dos diferenciais`);
}
if (so !== 'dif') {
  bancoLocal(app);
  const saida = rodar(
    'migrações do D (executor do Node)',
    process.execPath,
    ['--import', 'tsx', 'src/migracoes.ts', '--aplicar'],
    {
      cwd: API,
      env: {
        PATH: process.env.PATH ?? '',
        ...(process.env.DB_HOST
          ? { DB_HOST: process.env.DB_HOST, DB_PORT: process.env.DB_PORT ?? '3306' }
          : { DB_SOCKET: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
        DB_NAME: app,
        MIGRACOES_DIR: join(RAIZ, 'sql/migrations'),
        MIGRACOES_DB_USER: process.env.DB_USER ?? 'root',
        MIGRACOES_DB_PASSWORD: process.env.DB_PASSWORD ?? '',
      },
    },
  );
  const aplicadas = (saida.match(/^== node\/\S+: OK/gm) ?? []).length;
  console.log(`${app}: criado do sql/ e com ${aplicadas} migrações do D aplicadas — banco do app`);
}
