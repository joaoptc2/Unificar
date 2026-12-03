/**
 * E2E com Playwright contra o build de PRODUÇÃO: a API (apps/api/dist)
 * servindo o shell (apps/web/dist) na mesma origem — CSP, service worker e
 * cookies como no VPS. Rode `pnpm build` antes (o script `pnpm e2e` da raiz
 * já faz isso).
 *
 * Banco: unificar_webapp_test com o admin do scripts/banco-local.php
 * (admin / Admin@12345). Redis local com prefixo próprio.
 */
import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

const PORTA = Number(process.env.E2E_PORT ?? 3100);
const ORIGEM = `http://localhost:${PORTA}`;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/preparar.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: ORIGEM,
    trace: 'off',
    serviceWorkers: 'allow',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node ../api/dist/index.js',
    url: `${ORIGEM}/app/api/healthz`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      NODE_ENV: 'test',
      PORT: String(PORTA),
      HOST: '127.0.0.1',
      APP_URL: ORIGEM,
      BASE_PATH: '/app',
      WEB_DIST: '../web/dist',
      LOG_LEVEL: 'warn',
      DB_SOCKET: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
      DB_USER: process.env.DB_USER ?? 'root',
      DB_PASSWORD: process.env.DB_PASSWORD ?? '',
      DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
      REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
      REDIS_PREFIX: `e2e-webapp:${randomBytes(4).toString('hex')}:`,
      SESSION_SECRET: randomBytes(32).toString('hex'),
    },
  },
});
