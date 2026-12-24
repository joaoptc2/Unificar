/**
 * Lacunas da conferência final da Aparência (docs/porte-aparencia.md,
 * "Conferência final"): o que só a tela mostra e ainda não tinha teste.
 *
 * - AP47: com um CSS gravado que o filtro de hoje muda (um @import gravado
 *   antes do filtro), a tela de Aparência avisa no cartão do CSS livre.
 * - AP23: o contrato dos gráficos — o alternador dispara `portal:tema` e as
 *   variáveis que os gráficos leem (`coresDoTema`, como o `PortalTheme` do
 *   PHP) já trazem as cores do outro tema quando o evento chega.
 *
 * A marca do banco do e2e é guardada antes e devolvida no fim
 * (apoio/aparencia.ts); cada teste começa da marca padrão.
 */
import { expect, test, type Page } from '@playwright/test';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { entrar, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();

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

test.beforeEach(async () => {
  await marcaPadrao(banco.pool);
});

const AVISO = /O CSS gravado abaixo não passa inteiro pelo filtro de segurança atual/;

test('AP47: CSS gravado que o filtro muda → aviso no cartão do CSS livre; sem ele, nada', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await gravarChaveDaMarca(
    banco.pool,
    'custom_css',
    "@import url('/x.css');\n.portal-teste { color: #123456; }",
  );
  await entrar(page, 'admin');
  await page.goto('/app/admin/aparencia');
  const campo = page.locator('#f_custom_css');
  await expect(campo).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: AVISO })).toBeVisible();

  await gravarChaveDaMarca(banco.pool, 'custom_css', '.portal-teste { color: #123456; }');
  await page.reload();
  await expect(campo).toBeVisible();
  await expect(page.getByText(AVISO)).toHaveCount(0);
  vigia.conferir();
});

/** As variáveis que coresDoTema (src/tema.ts) lê, como estão no <html>. */
const variaveis = (page: Page) =>
  page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return ['--portal-text', '--portal-surface', '--portal-primary'].map((n) => s.getPropertyValue(n).trim());
  });

test('AP23: o alternador dispara portal:tema com as variáveis do outro tema já aplicadas', async ({
  browser,
}) => {
  await gravarChaveDaMarca(banco.pool, 'theme_toggle', '1');
  const contexto = await browser.newContext({
    serviceWorkers: 'block',
    deviceScaleFactor: 1,
    colorScheme: 'light',
  });
  const vigia = vigiar(contexto);
  const page = await contexto.newPage();
  await entrar(page, 'admin');
  await page.goto('/app/');
  await expect(page.locator('.portal-topbar')).toBeVisible();
  const antes = await variaveis(page);
  expect(
    antes.every((v) => v !== ''),
    'variáveis da marca no <html>',
  ).toBe(true);

  // O que um gráfico faz: ouvir portal:tema e reler as cores nesse momento.
  await page.evaluate(() => {
    const w = window as unknown as { __lidas: string[][] };
    w.__lidas = [];
    window.addEventListener('portal:tema', () => {
      const s = getComputedStyle(document.documentElement);
      w.__lidas.push(
        ['--portal-text', '--portal-surface', '--portal-primary'].map((n) => s.getPropertyValue(n).trim()),
      );
    });
  });
  const item = page.locator('.portal-topbar .dropdown-menu').getByRole('button', { name: /tema/i });
  await page.locator('.portal-topbar .dropdown-toggle').click();
  await item.click();
  await expect(page.locator('html')).toHaveAttribute('data-portal-theme', 'escuro');

  const lidas = await page.evaluate(() => (window as unknown as { __lidas: string[][] }).__lidas);
  expect(lidas, 'um evento portal:tema por clique').toHaveLength(1);
  expect(lidas[0], 'as cores lidas no evento já são as do tema escuro').toEqual(await variaveis(page));
  expect(lidas[0]![0], 'o texto mudou com o tema').not.toBe(antes[0]);
  expect(lidas[0]![1], 'a superfície mudou com o tema').not.toBe(antes[1]);
  vigia.conferir();
  await contexto.close();
});
