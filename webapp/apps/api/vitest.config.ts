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
  },
});
