/**
 * Formulários da Administração e recarga em segundo plano (achado do roteiro
 * dos testadores no ambiente de testes, ADM-14; docs/porte-administracao.md
 * §16): cada formulário é remontado quando a consulta que o alimenta chega de
 * novo (key = dataUpdatedAt), para voltar com o que ficou no banco depois de
 * gravar. Uma recarga que ninguém pediu — a aba voltando ao foco, a rede
 * voltando, a tela reaberta com a lista ainda em cache — remontava o
 * formulário e apagava, sem aviso, o que a pessoa tinha digitado. Aqui nada é
 * gravado: só digitado e conferido.
 */
import { expect, test, type Page } from '@playwright/test';
import { entrar, vigiar } from './apoio/telas';

// O service worker atende os pedidos antes do page.route: sem ele, a resposta
// pode ser segurada de verdade.
test.use({ serviceWorkers: 'block' });

const lateral = (page: Page) => page.getByRole('complementary', { name: 'Menu: Administração' });

/** A aba volta ao foco (o que o TanStack Query escuta para recarregar). */
async function abaVoltaAoFoco(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await page.waitForLoadState('networkidle');
}

/**
 * Sai pela Visão geral e volta pelo menu lateral, com a consulta da tela
 * segurada 1,5 s no caminho: se o formulário aparecer com a cópia em cache e
 * for refeito quando a resposta chega, o que for digitado nesse meio-tempo some.
 */
async function voltarComRespostaLenta(page: Page, item: string, caminho: RegExp): Promise<void> {
  await lateral(page).getByRole('link', { name: 'Visão geral' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Administração da plataforma' })).toBeVisible();
  await page.route(caminho, async (rota) => {
    await new Promise((r) => setTimeout(r, 1500));
    await rota.continue();
  });
  await lateral(page).getByRole('link', { name: item, exact: true }).click();
}

test('Módulos: o que foi digitado não some com a aba voltando ao foco nem com a tela reaberta', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await page.goto('/app/admin/modulos');
  const nome = page.getByLabel('Nome no sistema: Documentos');
  await nome.fill('Digitado antes do foco');
  await abaVoltaAoFoco(page);
  await expect(nome).toHaveValue('Digitado antes do foco');

  await voltarComRespostaLenta(page, 'Módulos', /\/api\/admin\/modulos$/);
  await nome.fill('Digitado na volta');
  await page.waitForLoadState('networkidle');
  await expect(nome).toHaveValue('Digitado na volta');
  await page.unrouteAll({ behavior: 'wait' });
  vigia.conferir();
});

test('Configurações: o nome digitado não some com a tela reaberta', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await page.goto('/app/admin/configuracoes');
  const nome = page.getByLabel('Nome da organização (exibido no topo)');
  await expect(nome).not.toHaveValue('');
  await voltarComRespostaLenta(page, 'Configurações', /\/api\/admin\/configuracoes$/);
  await nome.fill('Nome digitado na volta');
  await page.waitForLoadState('networkidle');
  await expect(nome).toHaveValue('Nome digitado na volta');
  await abaVoltaAoFoco(page);
  await expect(nome).toHaveValue('Nome digitado na volta');
  await page.unrouteAll({ behavior: 'wait' });
  vigia.conferir();
});
