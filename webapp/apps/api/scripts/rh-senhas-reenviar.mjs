#!/usr/bin/env node
/**
 * Reenvio em massa da senha padrão dos funcionários pela linha de comando
 * (docs/porte-rh.md, DR20 — o porte de scripts/senhas-reenviar.php, para
 * mais contas do que a tela aceita de uma vez). O comando mora em
 * src/rhSenhasReenviar.ts; este arquivo só o chama:
 *
 *   # prévia (nada é gravado):
 *   node apps/api/scripts/rh-senhas-reenviar.mjs [--todos]
 *   # redefine numa transação, audita e derruba as sessões:
 *   node apps/api/scripts/rh-senhas-reenviar.mjs [--todos] --aplicar
 *
 * Lê a configuração do ambiente (como a API), e o .env do webapp se houver.
 * Com o código-fonte e o tsx à mão (desenvolvimento), roda o TypeScript; no
 * servidor, o build (dist/rh-senhas-reenviar.js). A saída só traz ids e
 * contagens. Códigos: 0 ok, 1 falhou ou recusado (nada gravado), 2 opção
 * desconhecida.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const env = new URL('../../../.env', import.meta.url);
if (existsSync(env)) process.loadEnvFile(fileURLToPath(env));

const fonte = new URL('../src/rhSenhasReenviar.ts', import.meta.url);
const pronto = new URL('../dist/rh-senhas-reenviar.js', import.meta.url);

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
