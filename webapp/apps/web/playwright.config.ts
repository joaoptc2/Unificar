/**
 * E2E com Playwright contra o build de PRODUÇÃO: a API (apps/api/dist)
 * servindo o shell (apps/web/dist) na mesma origem — CSP, service worker e
 * cookies como no VPS. Rode `pnpm build` antes (o script `pnpm e2e` da raiz
 * já faz isso).
 *
 * Banco: DB_NAME (padrão unificar_webapp_test) com o admin do
 * scripts/banco-local.php (admin / Admin@12345); o preparar.ts cria as
 * demais contas e concessões. Redis local com prefixo próprio.
 *
 * Uploads: uma pasta temporária faz o papel do uploads/ do PHP (logo e
 * fundos dos layouts, arquivos de Documentos), a mesma para a API e para o
 * PHP. Em produção o Nginx serve /uploads do PHP; aqui os testes de layout
 * respondem /uploads/... a partir dessa pasta.
 *
 * PHP: o portal legado de verdade (`php -S`, porta E2E_PHP_PORT, padrão
 * 8090) no MESMO banco e na MESMA pasta de uploads, para os testes de
 * interoperação (e2e/interoperacao-php.spec.ts, e2e/documentos-interoperacao.spec.ts):
 * servido de uma raiz pública temporária cujo uploads/ é o UPLOADS_DIR da API
 * (apoio/uploads.ts), com o código do repositório (UNIFICAR_APP) e o config
 * versionado dos testes (UNIFICAR_CONFIG: apps/api/test/apoio/config-teste.php),
 * que lê o banco de UNIFICAR_DB_NAME e detecta o BASE_URL pelo Host.
 *
 * PDF do servidor: o Chromium do PLAYWRIGHT_BROWSERS_PATH, o mesmo do e2e.
 * Rodando como root (contêiner de teste), o sandbox do Chromium não sobe:
 * PDF_SEM_SANDBOX=1 só nesse caso — a API recusa essa opção em produção.
 *
 * Servidor externo (E2E_URL, e2e/apoio/externo.ts): o mesmo e2e contra um
 * servidor já no ar — o ensaio local do VPS, com o Nginx na frente do Node e
 * do PHP-FPM. Nada é subido; o banco (DB_NAME) continua sendo preparado
 * direto, pelo preparar.ts.
 *
 * Testes exclusivos (tag @exclusivo, apoio/exclusivo.ts): os que mudam o que
 * os outros veem (desativar um módulo, o cron que notifica todos os gestores,
 * a migração pendente que põe o aviso em toda tela do admin, a unidade padrão)
 * e os que contam o que é de todos (as não lidas de uma conta, os arquivos da
 * pasta de uploads). Com --workers=2 eles rodariam ao lado de outro arquivo e
 * um derrubaria o outro conforme a ordem; por isso ficam num projeto à parte,
 * que só começa depois de todos os outros e roda um de cada vez.
 */
import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';
import { BACKUP_ESTADO_E2E, MIGRACOES_E2E } from './e2e/apoio/administracao';
import { EXCLUSIVO } from './e2e/apoio/exclusivo';
import { ARGS_NAVEGADOR, EXTERNO, INSEGURO, ORIGEM_EXTERNA } from './e2e/apoio/externo';
import { PHP, PHP_PORTA, RAIZ_PHP } from './e2e/apoio/php';
import { ambienteDoPhp, montarRaizPublica, RAIZ_PUBLICA_E2E, UPLOADS_E2E } from './e2e/apoio/uploads';

const PORTA = Number(process.env.E2E_PORT ?? 3100);
const ORIGEM = EXTERNO ? ORIGEM_EXTERNA : `http://localhost:${PORTA}`;
if (!EXTERNO) montarRaizPublica(RAIZ_PHP);
const comoRoot = process.getuid?.() === 0;
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
// O prefixo do Redis da API, o mesmo nos processos dos testes (eles herdam o
// ambiente do processo principal): o e2e do aviso de migrações pendentes
// apaga a chave de cache da API, e só a dela (apoio/administracao.ts).
process.env.E2E_REDIS_PREFIX ??= `e2e-webapp:${randomBytes(4).toString('hex')}:`;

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
    ignoreHTTPSErrors: INSEGURO,
    launchOptions: { args: ARGS_NAVEGADOR },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, grepInvert: EXCLUSIVO },
    {
      name: 'exclusivos',
      use: { ...devices['Desktop Chrome'] },
      grep: EXCLUSIVO,
      dependencies: ['chromium'],
      workers: 1,
    },
  ],
  webServer: EXTERNO
    ? []
    : [
        {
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
            // E2E_API_DB_USER: só a API com outro usuário do banco (o de
            // produção, com os GRANT de deploy/vps/mariadb/webapp-privilegios.txt),
            // enquanto o preparar.ts e os testes continuam com o DB_USER.
            DB_USER: process.env.E2E_API_DB_USER ?? process.env.DB_USER ?? 'root',
            DB_PASSWORD: process.env.E2E_API_DB_USER
              ? (process.env.E2E_API_DB_PASSWORD ?? '')
              : (process.env.DB_PASSWORD ?? ''),
            // Com o usuário de produção, as contas são gravadas pela visão (pdf2-04),
            // e as chaves de settings que o Node grava, pela outra visão.
            DB_CONTAS_PELA_VISAO: process.env.E2E_API_DB_USER ? '1' : '0',
            DB_CONFIGURACOES_PELA_VISAO: process.env.E2E_API_DB_USER ? '1' : '0',
            DB_NAME: BANCO,
            REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
            REDIS_PREFIX: process.env.E2E_REDIS_PREFIX,
            SESSION_SECRET: randomBytes(32).toString('hex'),
            UPLOADS_DIR: UPLOADS_E2E,
            // Atualizações de banco e checkup (porte-administracao.md AD99-AD105):
            // as migrações do repositório; o status do backup lê um estado.json
            // que o e2e grava e apaga (apoio/administracao.ts).
            MIGRACOES_DIR: MIGRACOES_E2E,
            BACKUP_ESTADO: BACKUP_ESTADO_E2E,
            PDF_SEM_SANDBOX: process.env.PDF_SEM_SANDBOX ?? (comoRoot ? '1' : '0'),
            // Os tetos por IP do contexto público (login, cópia pública) contam a
            // execução inteira do e2e, toda vinda de 127.0.0.1.
            RATE_LIMIT_LOGIN_PER_MIN: '300',
            RATE_LIMIT_PUBLIC_PER_MIN: '600',
          },
        },
        {
          command: `${process.env.PHP_BIN ?? 'php'} -S 127.0.0.1:${PHP_PORTA} -t ${RAIZ_PUBLICA_E2E}`,
          cwd: RAIZ_PUBLICA_E2E,
          url: `${PHP}/index.php?m=auth&a=login`,
          reuseExistingServer: false,
          timeout: 15_000,
          // O php -S escreve uma linha por pedido no stderr: fora da saída do e2e.
          stderr: 'ignore',
          env: { ...ambienteDoPhp(RAIZ_PHP), UNIFICAR_DB_NAME: BANCO, PHP_CLI_SERVER_WORKERS: '4' },
        },
      ],
});
