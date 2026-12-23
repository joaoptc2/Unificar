/**
 * Roteiro dos testadores no AMBIENTE DE TESTES (docs/porte-enfermagem.md
 * §15.3): os casos de docs/roteiro-de-testes reescritos para o app novo
 * (webapp/docs/roteiro-enfermagem.md), executados passo a passo, com as contas
 * e os dados fictícios do `scripts/ambiente-testes.php`, contra um app que já
 * está no ar. Nada é subido nem preparado aqui: o banco é o do ambiente,
 * recém-zerado (`php scripts/ambiente-testes.php <banco> --recriar`), e os
 * casos mudam os dados na ordem do roteiro, como os testadores fariam.
 *
 *   AMBIENTE_URL=http://localhost:3100 npx playwright test -c playwright.ambiente.config.ts
 *
 * Não entra no `pnpm e2e` (que tem banco e contas próprios).
 */
import { defineConfig, devices } from '@playwright/test';
import { ARGS_NAVEGADOR, INSEGURO } from './e2e/apoio/externo';

export default defineConfig({
  testDir: './e2e-ambiente',
  testMatch: '*.roteiro.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  use: {
    baseURL: process.env.AMBIENTE_URL ?? 'http://localhost:3100',
    trace: 'off',
    serviceWorkers: 'allow',
    ignoreHTTPSErrors: INSEGURO,
    launchOptions: { args: ARGS_NAVEGADOR },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
