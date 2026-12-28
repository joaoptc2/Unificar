import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Dois bancos (etapa 11, webapp/docs/virada.md V2; migracao-total.md §2,
 * item 1), criados por `node scripts/bancos-de-teste.mjs` (na pasta webapp/):
 *
 *  - "app": unidade e integração no banco do app (DB_NAME, padrão
 *    unificar_webapp_test), com as migrações do D (sql/migrations/node/)
 *    aplicadas pelo executor do Node, como depois da virada;
 *  - "diferencial": os diferenciais no banco SEM as migrações do D
 *    (DB_NAME_DIFERENCIAL, padrão <DB_NAME>_dif), o esquema do PHP de
 *    produção, onde o PHP roda como especificação. Nos diferenciais, DB_NAME
 *    aponta esse banco (é o que o ambiente, o PHP e as cópias leem) e
 *    DB_NAME_APP o do app, para o lado do Node de um diferencial cujo ponto
 *    uma migração do D muda (cada lado no seu banco, das mesmas sementes).
 *
 * Os grupos rodam um depois do outro (groupOrder) e, dentro de cada um, um
 * arquivo por vez: os testes compartilham o IP 127.0.0.1 em login_attempts,
 * as portas do PHP e o processador.
 */
/**
 * Os diferenciais cujo ponto uma migração do D muda (a 002: o bloco de
 * férias ligado pela coluna rh_schedules.vacation_id) rodam no banco do app:
 * o PHP tolera a coluna (DR109, conferido), a coluna é a divergência
 * declarada em cada comparação (o app liga, o PHP deixa nula) e o resto do
 * arquivo continua comparando com o PHP (virada.md DV2).
 */
const DIFERENCIAIS_NO_BANCO_DO_APP = [
  'test/diferencial/rh-parte-b-fluxos.test.ts',
  'test/diferencial/rh-parte-d-fluxos.test.ts',
];
const BANCO_APP = process.env.DB_NAME ?? 'unificar_webapp_test';
const BANCO_DIFERENCIAL = process.env.DB_NAME_DIFERENCIAL ?? `${BANCO_APP}_dif`;
// Todo PHP que um teste chama lê o config versionado, que pega o banco de
// UNIFICAR_DB_NAME — não o config/config.php da máquina, que falta num
// clone novo (test/apoio/config-teste.php; porte-documentos.md §21.5, F1).
const UNIFICAR_CONFIG = fileURLToPath(new URL('./test/apoio/config-teste.php', import.meta.url));

export default defineConfig({
  test: {
    // Os testes de integração e os diferenciais gravam no banco (e no IP
    // 127.0.0.1 de login_attempts): um arquivo por vez evita que um apague
    // as linhas do outro no meio do caminho.
    fileParallelism: false,
    // bcrypt custo 12 (~250 ms por hash) e subprocessos PHP.
    testTimeout: 30000,
    hookTimeout: 30000,
    projects: [
      {
        extends: true,
        test: {
          name: 'app',
          include: [
            'test/unidade/**/*.test.ts',
            'test/integracao/**/*.test.ts',
            ...DIFERENCIAIS_NO_BANCO_DO_APP,
          ],
          sequence: { groupOrder: 0 },
          env: {
            UNIFICAR_CONFIG,
            DB_NAME: BANCO_APP,
            DB_NAME_APP: BANCO_APP,
            DB_NAME_DIFERENCIAL: BANCO_DIFERENCIAL,
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'diferencial',
          include: ['test/diferencial/**/*.test.ts'],
          exclude: DIFERENCIAIS_NO_BANCO_DO_APP,
          sequence: { groupOrder: 1 },
          env: {
            UNIFICAR_CONFIG,
            DB_NAME: BANCO_DIFERENCIAL,
            DB_NAME_APP: BANCO_APP,
            DB_NAME_DIFERENCIAL: BANCO_DIFERENCIAL,
          },
        },
      },
    ],
  },
});
