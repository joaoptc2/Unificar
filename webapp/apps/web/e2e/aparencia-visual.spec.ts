/**
 * Teste visual da aparência (docs/porte-aparencia.md §7.4): o que o
 * scripts/test_visual.mjs do PHP fazia — fotografar a galeria de superfícies
 * nos temas claro e escuro e comparar com a referência —, agora contra o app,
 * mais a própria tela de Aparência. É o que impede uma mudança de CSS de
 * quebrar uma superfície que ninguém abriu durante o desenvolvimento: o menu
 * no tema escuro, o selo de estado, a tabela.
 *
 * As referências são do app (não as do PHP, que tinha outro menu e o gráfico
 * do CDN): e2e/aparencia-visual.spec.ts-snapshots/. Janela de 1400×1000,
 * deviceScaleFactor 1, página inteira, sem animação nem cursor; o tema escuro
 * vem de brand.theme_mode = 'escuro' no banco, como o script do PHP. A
 * tolerância é a do script (0,3% dos pixels): o antialiasing do texto muda um
 * punhado de pixels entre execuções; uma mudança de layout ou de cor passa
 * disso. O contador do sino fica mascarado (depende das notificações do
 * banco).
 *
 * Mudou o CSS de propósito? Confira as imagens novas e grave:
 *   pnpm --filter @unificar/web exec playwright test aparencia-visual --update-snapshots
 */
import { expect, test, type Page } from '@playwright/test';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { entrar, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();

test.use({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1, serviceWorkers: 'block' });

test.beforeAll(async () => {
  await guardarAparencia(banco.pool);
  await marcaPadrao(banco.pool);
});

test.afterAll(async () => {
  try {
    await devolverAparencia(banco.pool);
  } finally {
    await banco.encerrar();
  }
});

const OPCOES = { fullPage: true, animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.003 } as const;

/** Espera a página assentar: as folhas da marca, as fontes e as imagens. */
async function assentar(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images]
        .filter((i) => !i.complete)
        .map((i) => new Promise((ok) => i.addEventListener('load', ok))),
    );
  });
}

async function galeria(page: Page): Promise<void> {
  await page.goto('/app/admin/aparencia/galeria');
  await expect(page.getByRole('heading', { level: 1, name: 'Galeria de superfícies' })).toBeVisible();
  await assentar(page);
}

test('galeria de superfícies no tema claro', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await galeria(page);
  await expect(page).toHaveScreenshot('galeria-claro.png', {
    ...OPCOES,
    mask: [page.locator('[data-teste="contador-do-sino"]')],
  });
  vigia.conferir();
});

test('galeria de superfícies no tema escuro', async ({ page }) => {
  const vigia = vigiar(page);
  await gravarChaveDaMarca(banco.pool, 'theme_mode', 'escuro');
  try {
    await entrar(page, 'admin');
    await galeria(page);
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe('rgb(15, 23, 42)');
    await expect(page).toHaveScreenshot('galeria-escuro.png', {
      ...OPCOES,
      mask: [page.locator('[data-teste="contador-do-sino"]')],
    });
  } finally {
    await marcaPadrao(banco.pool);
  }
  vigia.conferir();
});

test('tela de Aparência com a pré-visualização', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await page.goto('/app/admin/aparencia');
  await expect(page.getByRole('heading', { level: 1, name: 'Aparência' })).toBeVisible();
  const amostra = page.frameLocator('iframe[title="Pré-visualização da aparência"]');
  await expect(amostra.locator('[data-teste="amostra"]')).toBeVisible();
  await expect(page.locator('[data-teste="tema"]').first()).toBeVisible();
  await assentar(page);
  await expect(page).toHaveScreenshot('aparencia.png', {
    ...OPCOES,
    mask: [page.locator('[data-teste="contador-do-sino"]')],
  });
  vigia.conferir();
});
