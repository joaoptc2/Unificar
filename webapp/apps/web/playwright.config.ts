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
 */
import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';
import { ARGS_NAVEGADOR, EXTERNO, INSEGURO, ORIGEM_EXTERNA } from './e2e/apoio/externo';
import { PHP, PHP_PORTA, RAIZ_PHP } from './e2e/apoio/php';
import { ambienteDoPhp, montarRaizPublica, RAIZ_PUBLICA_E2E, UPLOADS_E2E } from './e2e/apoio/uploads';

const PORTA = Number(process.env.E2E_PORT ?? 3100);
const ORIGEM = EXTERNO ? ORIGEM_EXTERNA : `http://localhost:${PORTA}`;
if (!EXTERNO) montarRaizPublica(RAIZ_PHP);
const comoRoot = process.getuid?.() === 0;
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
/**
 * Arquivos que mudam por um instante o estado de todo o sistema — módulo
 * desativado (intranet-permissoes, documentos-permissoes), nenhum layout
 * ativo (estados, documentos-correcoes2), notificações do cron do PHP para
 * as contas de Documentos (documentos-interoperacao) — ou que leem o que
 * todos gravam (a atividade recente da auditoria, nucleo-auditoria): rodam
 * depois dos outros, um de cada vez. Com `--workers=2`, ao lado de outro
 * arquivo, o 404 do módulo desligado, o layout sumido, o aviso a mais ou a
 * linha de auditoria do vizinho quebravam o teste conforme a ordem em que os
 * arquivos caíam nos dois processos. O chat-revisao1 e o chat-revisao2 usam
 * as mesmas contas do chat.spec e, como ele, apagam no fim os canais "e2e-" e
 * as mensagens dessas contas (apoio/chat.ts, limparChat): ao lado do
 * chat.spec, um apagava o que o outro estava usando. O chat-revisao2 ainda dá
 * por um instante o nome de uma conta a outra (homônimos) e troca de pessoa
 * entre abas.
 */
const ESTADO_GLOBAL =
  /[\\/](intranet-permissoes|documentos-permissoes|estados|documentos-correcoes2|documentos-interoperacao|nucleo-auditoria|chat-revisao1|chat-revisao2)\.spec\.ts$/;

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
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: ESTADO_GLOBAL },
    {
      name: 'estado-global',
      use: { ...devices['Desktop Chrome'] },
      testMatch: ESTADO_GLOBAL,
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
            // E2E_REDIS_PREFIX: as chaves do e2e num prefixo escolhido por quem roda
            // (várias frentes na mesma máquina, cada uma apaga só as suas no fim).
            REDIS_PREFIX: `${process.env.E2E_REDIS_PREFIX ?? 'e2e-webapp:'}${randomBytes(4).toString('hex')}:`,
            SESSION_SECRET: randomBytes(32).toString('hex'),
            UPLOADS_DIR: UPLOADS_E2E,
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
