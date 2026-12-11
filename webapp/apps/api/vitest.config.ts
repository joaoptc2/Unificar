import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Os testes de integração e os diferenciais compartilham o banco
    // unificar_webapp_test (e o IP 127.0.0.1 em login_attempts): um arquivo
    // por vez evita que um apague as linhas do outro no meio do caminho.
    fileParallelism: false,
    // bcrypt custo 12 (~250 ms por hash) e subprocessos PHP.
    testTimeout: 30000,
    hookTimeout: 30000,
    // Todo PHP que um teste chama lê o config versionado, que pega o banco de
    // UNIFICAR_DB_NAME — não o config/config.php da máquina, que falta num
    // clone novo (test/apoio/config-teste.php; porte-documentos.md §21.5, F1).
    env: { UNIFICAR_CONFIG: fileURLToPath(new URL('./test/apoio/config-teste.php', import.meta.url)) },
  },
});
