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
 * respondem /uploads/... a partir dessa pasta. A raiz PRIVADA da API
 * (STORAGE_DIR: as fotos das OS da Manutenção, DM4) é o storage/ ao lado
 * desse uploads/ temporário — o mesmo desenho do PHP, em que o Nginx nega
 * /storage — e nunca o storage/ do repositório.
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
import { join } from 'node:path';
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
// O prefixo do Redis da API: E2E_REDIS_PREFIX fixa um (para apagar as chaves
// da execução no fim); sem ele, um sorteado por execução. É o mesmo nos
// processos dos testes (eles herdam o ambiente do processo principal): o e2e
// do aviso de migrações pendentes apaga a chave de cache da API, e só a dela
// (apoio/administracao.ts).
// PREFIXO_REDIS_TESTE: o começo do prefixo numa máquina compartilhada (como nos testes da API).
process.env.E2E_REDIS_PREFIX ??= `${process.env.PREFIXO_REDIS_TESTE ?? 'e2e-webapp'}:${randomBytes(4).toString('hex')}:`;

/**
 * Os specs que não convivem com outro rodando ao mesmo tempo (--workers=2):
 * - mudam o estado de todo o portal: a Aparência (cor, logotipo, fundo da
 *   entrada, Início e menu de todas as telas); o intranet-permissoes e o
 *   documentos-permissoes (desligam o módulo em Administração › Módulos — as
 *   telas do módulo nos outros specs davam 404 enquanto isso); o estados e o
 *   documentos-correcoes2 (desligam todos os layouts de página — o
 *   documentos-permissoes, ao mesmo tempo, não conseguia cadastrar); o
 *   documentos-fluxos (troca a fonte padrão do layout padrão);
 * - contam o que é de todos: o documentos-correcoes (a auditoria da conta da
 *   Qualidade e os arquivos da pasta da unidade, que os outros specs de
 *   Documentos também gravam), o documentos-listas (as não lidas da Qualidade
 *   no sino) e o nucleo-auditoria (a ação mais recente da auditoria de todos).
 * Spec novo que muda algo de todos ou conta o que é de todos entra aqui. Um
 * TESTE só (num spec que fora dele convive com os outros) é marcado com
 * EXCLUSIVO_TAG (apoio/exclusivo.ts) e roda no projeto "exclusivos-marcados".
 */
const EXCLUSIVOS = new RegExp(
  '(?:^|/)(?:' +
    [
      'aparencia[^/]*',
      'intranet-permissoes',
      'documentos-permissoes',
      'estados',
      'documentos-correcoes2?',
      'documentos-fluxos',
      'documentos-listas',
      'nucleo-auditoria',
    ].join('|') +
    ')\\.spec\\.ts$',
);

/**
 * Testes que desligam um módulo inteiro no banco (Administração > Módulos,
 * `modules.active`): enquanto rodam, qualquer outro teste do mesmo módulo no
 * outro worker cai no 404 "Módulo não encontrado ou desativado." (achado da
 * etapa Integrar da Enfermagem, docs/porte-enfermagem.md §15.7: o "colar" da
 * interoperação com o PHP falhava assim com `--workers=2`). Ficam num projeto
 * à parte, que só começa depois das faixas "chromium", "manutencao" e "rh" e
 * antes dos exclusivos; num spec de EXCLUSIVOS, o teste roda com o spec, no
 * fim.
 */
const MODULO_DESLIGADO = /@modulo-desligado/;

/**
 * Arquivos que não rodam ao lado de outro worker (Documentos, parte 2): olham
 * estado global (o contador do sino, que soma os módulos de contas que outros
 * arquivos também usam) ou medem tempo contra o PHP vivo e o envio com a rede
 * estrangulada. Rodam no projeto `chromium-sozinho`, depois das faixas
 * "chromium", "manutencao" e "rh", um de cada vez e sem nada ao lado. Os demais
 * specs que a parte 2 também queria sozinhos (documentos-correcoes2,
 * documentos-listas, documentos-permissoes, intranet-permissoes,
 * nucleo-auditoria) já estão em EXCLUSIVOS e rodam no fim. Arquivo novo usa
 * contas próprias e fica fora desta lista.
 */
const SOZINHOS = [
  'documentos-interoperacao.spec.ts',
  'interoperacao-php.spec.ts',
  'nucleo-notificacoes.spec.ts',
].map((arquivo) => `**/${arquivo}`);

/** Os specs do RH (e2e/rh-*.spec.ts) num projeto próprio, ao lado do chromium e da Manutenção. */
const RH = /(?:^|\/)rh-[^/]*\.spec\.ts$/;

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
  // Sete faixas, cada uma com um worker. As specs de antes da Manutenção
  // dividem contas e estado global (nenhum layout ativo, a contagem do sino e
  // a auditoria de quem acabou de agir) e foram escritas para rodar uma de
  // cada vez: continuam assim na faixa "chromium". Os da Comunicação também
  // (chat, chat-revisao1 e chat-revisao2 usam as mesmas contas e apagam no
  // fim os canais "e2e-" e as mensagens delas, apoio/chat.ts: um ao lado do
  // outro, um apagava o que o outro usava). As da Manutenção (contas,
  // dados e notificações só do módulo) andam ao lado, na faixa "manutencao",
  // e as do RH (e2e/rh-*.spec.ts, contas e dados só do módulo; etapa 6a), na
  // faixa "rh". Os SOZINHOS (Documentos, parte 2) começam quando as três
  // acabam, sem nada ao lado ("chromium-sozinho"). As que desligam um módulo inteiro
  // (MODULO_DESLIGADO) vêm depois; depois delas, um de cada vez, os testes
  // marcados com EXCLUSIVO_TAG (etapa 3: o cron que notifica todos os
  // gestores, a migração pendente que põe o aviso em toda tela do admin, a
  // unidade padrão) que ficam em specs de fora de EXCLUSIVOS. Os specs que
  // mudam o estado de todo o portal ou contam o que é de todos (EXCLUSIVOS)
  // rodam por último, um de cada vez, como "teardown" de um projeto vazio do
  // qual os outros dependem (o teardown roda mesmo depois de uma falha). Cada
  // faixa depende só da anterior na fila (as outras vêm por ela). Uma falha
  // numa faixa impede as seguintes (menos o teardown): conserte a origem e
  // rode de novo. Com `--workers=2` duas das três primeiras correm juntas; com o
  // padrão (1 worker), tudo em fila. Um spec só, sem os exclusivos no fim:
  // --no-deps.
  projects: [
    { name: 'base', testMatch: /(?!)/, teardown: 'exclusivos' },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: [/manutencao-[^/]*\.spec\.ts$/, RH, EXCLUSIVOS, ...SOZINHOS],
      grepInvert: [MODULO_DESLIGADO, EXCLUSIVO],
      dependencies: ['base'],
      workers: 1,
    },
    {
      name: 'manutencao',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /manutencao-[^/]*\.spec\.ts$/,
      grepInvert: [MODULO_DESLIGADO, EXCLUSIVO],
      dependencies: ['base'],
      workers: 1,
    },
    {
      name: 'rh',
      use: { ...devices['Desktop Chrome'] },
      testMatch: RH,
      grepInvert: [MODULO_DESLIGADO, EXCLUSIVO],
      dependencies: ['base'],
      workers: 1,
    },
    {
      name: 'chromium-sozinho',
      use: { ...devices['Desktop Chrome'] },
      testMatch: SOZINHOS,
      grepInvert: [MODULO_DESLIGADO, EXCLUSIVO],
      dependencies: ['chromium', 'manutencao', 'rh'],
      workers: 1,
    },
    {
      name: 'modulo-desligado',
      use: { ...devices['Desktop Chrome'] },
      grep: MODULO_DESLIGADO,
      grepInvert: EXCLUSIVO,
      // Os specs EXCLUSIVOS que desligam módulo já rodam sozinhos, no fim.
      testIgnore: EXCLUSIVOS,
      dependencies: ['chromium-sozinho'],
      workers: 1,
    },
    {
      // Os testes marcados com EXCLUSIVO_TAG fora dos specs EXCLUSIVOS (os de
      // dentro já rodam no projeto "exclusivos"), um de cada vez, depois de
      // todas as faixas.
      name: 'exclusivos-marcados',
      use: { ...devices['Desktop Chrome'] },
      grep: EXCLUSIVO,
      testIgnore: EXCLUSIVOS,
      dependencies: ['modulo-desligado'],
      workers: 1,
    },
    {
      name: 'exclusivos',
      use: { ...devices['Desktop Chrome'] },
      testMatch: EXCLUSIVOS,
      workers: 1,
      // As referências da tela (aparencia-visual) sem o nome do projeto no arquivo.
      snapshotPathTemplate: '{testDir}/{testFileName}-snapshots/{arg}-{platform}{ext}',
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
            // A raiz PRIVADA (fotos das OS da Manutenção, DM4): ao lado do
            // uploads/ temporário, nunca no storage/ do repositório.
            STORAGE_DIR: join(RAIZ_PUBLICA_E2E, 'storage'),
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
            // As páginas públicas da Manutenção (QR do local): 10 POST por IP
            // em produção (DM8); o e2e inteiro vem de 127.0.0.1.
            RATE_LIMIT_MAN_PUBLICO_IP: '200',
            RATE_LIMIT_ESTATICO_PER_MIN: '100000',
            // A cota de bilhetes do canal de denúncias (DR201) zera por hora
            // cheia (UTC) e fica na memória da API, que o e2e sobe uma vez: a
            // conta 'func' da parte (c) pede mais de 12 bilhetes somando os
            // specs do canal quando a rodada cabe numa hora cheia (o 13.º
            // recebia 429). A recusa por cota é provada na integração da API
            // (rh-parte-c-revisao1 e rh-parte-c-revisao2-canal).
            RH_CANAL_BILHETES_POR_CONTA: '200',
            // Os e2e mexem na marca e em unidades direto no banco antes de abrir a página.
            MARCA_CACHE_MS: '0',
            // O CEP do RH (DR1) nunca sai da máquina no e2e: porta local fechada,
            // a tela mostra "A consulta de CEP não respondeu" (o preenchimento é
            // testado com a resposta da rota simulada no navegador).
            RH_CEP_URL: process.env.E2E_RH_CEP_URL ?? 'http://127.0.0.1:9/ws',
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
