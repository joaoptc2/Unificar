/**
 * O PHP de verdade no e2e: o portal legado servido pelo `php -S` (subido pelo
 * playwright.config.ts, de uma raiz pública temporária com o código do
 * repositório — apoio/uploads.ts), no MESMO banco e na MESMA pasta de uploads
 * da API — o estrangulamento como ele vai rodar até a virada, com as duas
 * telas lendo e gravando as mesmas linhas e os mesmos arquivos.
 *
 * O PHP carrega Bootstrap, os ícones e o Quill do CDN (jsDelivr). No e2e
 * esses pedidos são respondidos com os arquivos do node_modules (o Quill é a
 * mesma 2.0.3; Bootstrap e ícones são da mesma série): o teste não depende
 * da internet e nenhum pedido sai da máquina.
 */
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { CONTAS, SENHA, type NomeConta } from './contas';
import { EXTERNO, ORIGEM_EXTERNA, SEM_PHP } from './externo';
import { UPLOADS_E2E } from './uploads';

const aqui = dirname(fileURLToPath(import.meta.url));

/** Raiz do repositório (o código do portal: UNIFICAR_APP do php -S). */
export const RAIZ_PHP = resolve(aqui, '../../../../..');
export const PHP_PORTA = Number(process.env.E2E_PHP_PORT ?? 8090);
/**
 * Origem do PHP (o BASE_URL que ele detecta pelo Host). Num servidor
 * externo (o ensaio do VPS), o PHP é o mesmo domínio do app, atrás do Nginx.
 */
export const PHP = EXTERNO ? ORIGEM_EXTERNA : `http://127.0.0.1:${PHP_PORTA}`;

const NODE_MODULES = resolve(aqui, '../../node_modules');
const DO_CDN: [RegExp, string][] = [
  [/^\/npm\/bootstrap@5\.[^/]+\/(dist\/.+)$/, 'bootstrap'],
  [/^\/npm\/bootstrap-icons@1\.[^/]+\/(font\/.+)$/, 'bootstrap-icons'],
  [/^\/npm\/quill@2\.0\.3\/(dist\/.+)$/, 'quill'],
];
const TIPOS: Record<string, string> = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
};

/**
 * Responde os pedidos do PHP ao CDN com os arquivos do node_modules e o
 * /uploads/ (logo e fundos dos layouts) com a pasta que faz o papel do
 * uploads/ do PHP no e2e (UPLOADS_DIR da API) — a mesma para os dois lados.
 */
export async function servirArquivosDoPhp(contexto: BrowserContext): Promise<void> {
  await contexto.route('https://cdn.jsdelivr.net/**', async (rota) => {
    const caminho = new URL(rota.request().url()).pathname;
    for (const [re, pacote] of DO_CDN) {
      const m = re.exec(caminho);
      if (!m) continue;
      const arquivo = join(NODE_MODULES, pacote, m[1]!);
      try {
        await rota.fulfill({
          body: await readFile(arquivo),
          contentType: TIPOS[extname(arquivo)] ?? 'application/octet-stream',
        });
      } catch {
        await rota.fulfill({ status: 404, body: '' });
      }
      return;
    }
    await rota.abort();
  });
  // Num servidor externo quem serve /uploads/ é o Nginx de verdade (e a
  // pasta é a do PHP, gravada pelo Node com o grupo dele): nada a imitar.
  if (EXTERNO) return;
  await contexto.route(/\/uploads\/layouts\/[A-Za-z0-9_.-]+$/, async (rota) => {
    const nome = new URL(rota.request().url()).pathname.split('/').pop()!;
    try {
      await rota.fulfill({
        body: await readFile(join(UPLOADS_E2E, 'layouts', nome)),
        contentType: 'image/png',
      });
    } catch {
      await rota.fulfill({ status: 404, body: '' });
    }
  });
}

/**
 * Login no PHP pela tela dele (core/controllers/auth.php). No ensaio do modo
 * sem PHP (etapa 11, E2E_SEM_PHP=1) o PHP está desligado: o teste que precisa
 * dele é pulado aqui, com o motivo.
 */
export async function entrarNoPhp(page: Page, conta: NomeConta = 'admin'): Promise<void> {
  test.skip(SEM_PHP, 'o PHP está desligado no modo sem PHP da virada (etapa 11)');
  await page.goto(`${PHP}/index.php?m=auth&a=login`);
  await page.locator('input[name="login"]').fill(CONTAS[conta].usuario);
  await page.locator('input[name="password"]').fill(SENHA);
  await page.locator('form[action*="do_login"] button').click();
  await expect(page).toHaveURL(`${PHP}/index.php`);
}

/** Os avisos (Core\Flash) da página do PHP (core/views/layout.php:220-227). */
export function avisosDoPhp(page: Page): Locator {
  return page.locator('.alert.alert-dismissible[role="alert"]');
}

/** A área de edição e a barra do editor do conteúdo no PHP (DocEditor.init em #editor). */
export function editorDoPhp(page: Page): { area: Locator; barra: Locator } {
  return { area: page.locator('#editor .ql-editor'), barra: page.locator('#editorWrap .ql-toolbar') };
}

/** O mesmo no app novo (o editor do conteúdo, não o da capa). */
export function editorDoApp(page: Page): { area: Locator; barra: Locator } {
  const area = page.getByRole('textbox', { name: 'Conteúdo do documento' });
  return { area, barra: page.locator('.doc-editor-wrap').filter({ has: area }).locator('.ql-toolbar') };
}

/**
 * Linhas de uma tabela da Intranet (lista ou histórico) como texto por
 * coluna, sem a coluna de ações: as duas telas montam as mesmas colunas
 * (documents.php, history.php), então o texto tem de ser igual.
 */
export async function linhasDaTabela(tabela: Locator, colunas: number): Promise<string[][]> {
  return tabela.locator('tbody tr').evaluateAll(
    (trs, n) =>
      trs.map((tr) =>
        Array.from(tr.querySelectorAll('td'))
          .slice(0, n)
          .map((td) => (td as HTMLElement).innerText.replace(/\s+/g, ' ').trim()),
      ),
    colunas,
  );
}
