/**
 * Caminho feliz da fundação: entrar como admin → o shell mostra o menu da
 * Intranet montado pelo servidor e abre a lista de documentos. No caminho, confere que a CSP não barrou
 * nada e que o service worker não guardou nenhuma resposta da API.
 */
import { expect, test } from '@playwright/test';

test('login como admin → shell com o menu da Intranet', async ({ page }) => {
  const recusasDeCsp: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text()))
      recusasDeCsp.push(m.text());
  });

  // Sem sessão, o shell manda para a tela de entrada.
  await page.goto('/app/');
  await expect(page).toHaveURL(/\/app\/entrar$/);
  await expect(page.getByRole('heading', { level: 1 })).not.toBeEmpty();
  // A orientação fixa, igual para todos (a recusa é sempre "Credenciais inválidas.").
  await expect(page.getByText(/Se continuar sem conseguir, procure o RH\./)).toBeVisible();

  await page.getByLabel('CPF, e-mail ou usuário').fill('admin');
  await page.getByLabel('Senha').fill('Admin@12345');
  await page.getByRole('button', { name: 'Entrar' }).click();

  await expect(page).toHaveURL(/\/app\/?$/);
  await expect(page.getByRole('heading', { name: /Olá, Administrador/ })).toBeVisible();

  // Topo: a Intranet (migrada) abre dentro do app novo, na lista de documentos.
  const topo = page.getByRole('navigation', { name: 'Módulos' });
  await topo.getByRole('link', { name: 'Intranet' }).click();
  await expect(page).toHaveURL(/\/app\/intranet\/documentos$/);
  await expect(page.getByRole('heading', { name: 'Documentos da Intranet' })).toBeVisible();

  // Menu lateral igual ao do modules/intranet/module.php para quem pode tudo.
  const lateral = page.getByRole('complementary', { name: 'Menu: Intranet' });
  await expect(lateral.locator('.portal-sidebar-heading')).toHaveText(['Intranet', 'Padronização']);
  await expect(lateral.getByRole('link', { name: 'Documentos', exact: true })).toHaveClass(/active/);
  await expect(lateral.getByRole('link', { name: 'Novo documento' })).toBeVisible();
  await expect(lateral.getByRole('link', { name: 'Layouts de documentos' })).toBeVisible();

  // Página desconhecida da Intranet: o 404 do modules/intranet/index.php, com o menu no lugar.
  await page.goto('/app/intranet/naoexiste');
  await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
  await expect(page.getByText('Página não encontrada na Intranet.')).toBeVisible();
  await expect(lateral.getByRole('link', { name: 'Documentos', exact: true })).toBeVisible();

  // Service worker ativo e sem nenhuma resposta de /api no cache.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect(page.getByText('Página não encontrada na Intranet.')).toBeVisible();
  const emCache = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const nome of await caches.keys()) {
      const cache = await caches.open(nome);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls;
  });
  // O Workbox guarda o precache com ?__WB_REVISION__=... na chave.
  expect(emCache.some((u) => new URL(u).pathname === '/app/index.html')).toBe(true);
  expect(emCache.filter((u) => u.includes('/app/api/'))).toEqual([]);

  // Sair encerra a sessão e volta para a entrada.
  await page.getByRole('button', { name: /Administrador/ }).click();
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/app\/entrar$/);

  expect(recusasDeCsp).toEqual([]);
});
