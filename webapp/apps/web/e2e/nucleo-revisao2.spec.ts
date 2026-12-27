/**
 * Revisão, rodada 2 do núcleo (docs/porte-nucleo.md §17): os achados da
 * lente web, cada um com o gesto que o mostrava.
 *
 *  - web2-01: abrir uma notificação ou "marcar todas" com o feed do poller em
 *    voo não manda outro feed ao mesmo tempo (NC13: nunca dois pedidos);
 *  - web2-02: seta para cima no sino fechado abre na última notificação; as
 *    setas param nas pontas (o Bootstrap 5.3 do PHP);
 *  - web2-03: o foco não cai no <body> no "marcar todas" do sino, ao abrir
 *    pelo sino um item sem endereço estando na tela geral, nem no Esc de um
 *    aviso de canto;
 *  - web2-04: o menu do usuário fecha com Tab para fora, e só um dropdown do
 *    topo fica aberto.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import {
  idDoPop,
  lida,
  limparNucleo,
  linkAntigoDoDocumento,
  MARCA,
  MODULO_FICTICIO_E2E,
  noSetorDoPop,
  notificarPeloNucleo,
} from './apoio/nucleo';
import { entrar, vigiar } from './apoio/telas';

const banco = abrirBanco();

test.beforeAll(async () => {
  await noSetorDoPop(banco.pool, 'nucleoLeitora', true);
});
test.beforeEach(async () => {
  await limparNucleo(banco.pool);
});
test.afterAll(async () => {
  await limparNucleo(banco.pool);
  await noSetorDoPop(banco.pool, 'nucleoLeitora', false);
  await banco.encerrar();
});

const sino = (page: Page) => page.locator('[data-teste="sino"]');
const contador = (page: Page) => page.locator('[data-teste="contador-do-sino"]');
const listaDoSino = (page: Page) => page.locator('[data-teste="lista-do-sino"]');
const avisos = (page: Page) => page.locator('[data-teste="aviso-de-canto"]');
const menuDoUsuario = (page: Page) => page.locator('.portal-topbar li.dropdown button.dropdown-toggle');
const menusAbertos = (page: Page) => page.locator('.portal-topbar .dropdown-menu.show');
const ehFeed = (url: string) => url.includes('/app/api/notificacoes/feed');
/** A tag e o texto do elemento com o foco ("BODY" quando o foco se perdeu). */
const foco = (page: Page) =>
  page.evaluate(
    () => `${document.activeElement?.tagName ?? ''} ${document.activeElement?.textContent ?? ''}`,
  );

/** Atrasa cada resposta do feed (o pedido chega ao servidor na hora) e conta os que estão em voo. */
async function feedAtrasado(page: Page, ms: number) {
  const voo = { agora: 0, maximo: 0, total: 0 };
  await page.route('**/app/api/notificacoes/feed**', async (route) => {
    voo.agora++;
    voo.total++;
    voo.maximo = Math.max(voo.maximo, voo.agora);
    try {
      const resposta = await route.fetch();
      await new Promise((r) => setTimeout(r, ms));
      await route.fulfill({ response: resposta });
    } catch {
      /* a página fechou no meio */
    } finally {
      voo.agora--;
    }
  });
  return voo;
}

test('web2-01: abrir e "marcar todas" com o feed do poller em voo — nunca dois feeds ao mesmo tempo', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const vigia = vigiar(page);
  const pop = await idDoPop(banco.pool);
  await notificarPeloNucleo(banco, 'nucleoLeitora', { modulo: 'documentos', titulo: 'Uma' });
  await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: 'documentos',
    titulo: 'Leva ao POP',
    link: linkAntigoDoDocumento(pop),
  });
  await entrar(page, 'nucleoLeitora');
  await expect(contador(page)).toHaveText('2');
  const voo = await feedAtrasado(page, 3000);

  // 1) O poller em voo: abre o sino (clique) e marca todas.
  await expect.poll(() => voo.agora, { timeout: 30_000, intervals: [50] }).toBe(1);
  await sino(page).click();
  await page.getByRole('button', { name: 'marcar todas como lidas' }).click();
  await expect(contador(page)).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(() => voo.agora, { timeout: 20_000 }).toBe(0);
  expect(voo.maximo, 'marcar todas').toBe(1);

  // 2) De novo com o poller em voo: abre uma notificação pelo sino.
  await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: 'documentos',
    titulo: 'Outra ao POP',
    link: linkAntigoDoDocumento(pop),
  });
  await expect(listaDoSino(page)).toContainText(`Outra ao POP ${MARCA}`, { timeout: 30_000 });
  await expect.poll(() => voo.agora, { timeout: 30_000, intervals: [50] }).toBe(1);
  if (!(await page.locator('#portal-sino-menu.show').count())) await sino(page).click();
  await listaDoSino(page)
    .locator('.dropdown-item', { hasText: `Outra ao POP ${MARCA}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/documentos/${pop}$`));
  await expect.poll(() => voo.agora, { timeout: 20_000 }).toBe(0);
  expect(voo.maximo, 'abrir').toBe(1);
  await page.unroute('**/app/api/notificacoes/feed**');
  vigia.conferir();
});

test('web2-02: seta para cima no sino fechado abre na última; as setas param nas pontas', async ({
  page,
}) => {
  const vigia = vigiar(page);
  for (const [i, titulo] of ['Primeira', 'Segunda', 'Terceira'].entries()) {
    const id = await notificarPeloNucleo(banco, 'nucleoLeitora', { modulo: 'documentos', titulo });
    // A mais nova fica no topo: Terceira, Segunda, Primeira.
    await banco.pool.query('UPDATE notifications SET created_at = NOW() - INTERVAL ? MINUTE WHERE id = ?', [
      3 - i,
      id,
    ]);
  }
  await entrar(page, 'nucleoLeitora');
  await expect(contador(page)).toHaveText('3');
  const itens = listaDoSino(page).locator('.dropdown-item');
  await sino(page).focus();
  await page.keyboard.press('ArrowUp');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(itens).toHaveCount(3);
  await expect(itens.nth(2)).toBeFocused();
  await expect(itens.nth(2)).toContainText(`Primeira ${MARCA}`);
  await page.keyboard.press('ArrowUp');
  await expect(itens.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(itens.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(itens.nth(0)).toBeFocused();
  for (let k = 0; k < 3; k++) await page.keyboard.press('ArrowDown');
  await expect(itens.nth(2)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(sino(page)).toBeFocused();
  vigia.conferir();
});

test('web2-03: o foco fica na tela — "marcar todas" do sino, item sem endereço na tela geral e Esc num aviso', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const vigia = vigiar(page);
  const pop = await idDoPop(banco.pool);
  const uma = await notificarPeloNucleo(banco, 'nucleoLeitora', { modulo: 'documentos', titulo: 'Uma' });
  await entrar(page, 'nucleoLeitora');
  await expect(contador(page)).toHaveText('1');

  // (1) "marcar todas" do sino, com o POST lento: o botão fica com o foco e as setas seguem.
  await page.route('**/app/api/notificacoes/marcar-todas-lidas', async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await sino(page).focus();
  await page.keyboard.press('Enter');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'true');
  const marcar = page.getByRole('button', { name: 'marcar todas como lidas' });
  await page.keyboard.press('Tab');
  await expect(marcar).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(marcar).toHaveAttribute('aria-disabled', 'true');
  await expect(marcar).toBeFocused();
  await expect.poll(() => lida(banco.pool, uma)).toBe(true);
  await expect(marcar).toHaveAttribute('aria-disabled', 'false');
  await expect(marcar).toBeFocused();
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(listaDoSino(page).locator('.dropdown-item').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await page.unroute('**/app/api/notificacoes/marcar-todas-lidas');

  // (2) Na tela geral, pelo sino, um item sem endereço: o foco vai ao título da tela.
  await page.goto('/app/notificacoes');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const semEndereco = await notificarPeloNucleo(banco, 'nucleoLeitora', {
    // Um módulo sem tela no app: o fictício (todo módulo do catálogo já tem
    // telas desde o Meu espaço, etapa 8; apoio/nucleo.ts).
    modulo: MODULO_FICTICIO_E2E,
    titulo: 'Sem endereço',
    link: 'index.php?m=teste_nao_portado&page=escala',
  });
  await expect(contador(page)).toHaveText('1', { timeout: 30_000 });
  await sino(page).focus();
  await page.keyboard.press('ArrowDown');
  const item = listaDoSino(page).locator('.dropdown-item').first();
  await expect(item).toBeFocused();
  await expect(item).toContainText(`Sem endereço ${MARCA}`);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Esta notificação não tem um endereço no sistema.')).toBeVisible();
  await expect.poll(() => lida(banco.pool, semEndereco)).toBe(true);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  expect(await foco(page)).not.toMatch(/^BODY/);

  // (3) Dois avisos de canto: Esc no primeiro leva o foco ao outro; Esc no último, ao sino.
  for (const titulo of ['Aviso A', 'Aviso B'])
    await notificarPeloNucleo(banco, 'nucleoLeitora', {
      modulo: 'documentos',
      titulo,
      link: linkAntigoDoDocumento(pop),
    });
  await expect(avisos(page)).toHaveCount(2, { timeout: 30_000 });
  await avisos(page).first().focus();
  await page.keyboard.press('Escape');
  await expect(avisos(page)).toHaveCount(1);
  await expect(avisos(page).first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(avisos(page)).toHaveCount(0);
  await expect(sino(page)).toBeFocused();
  vigia.conferir();
});

test('web2-04: o menu do usuário fecha com Tab para fora e só um dropdown do topo fica aberto', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await notificarPeloNucleo(banco, 'nucleoLeitora', { modulo: 'documentos', titulo: 'Uma' });
  await entrar(page, 'nucleoLeitora');
  await expect(contador(page)).toHaveText('1');
  const usuario = menuDoUsuario(page);

  // Shift+Tab do menu do usuário ao sino: o menu fecha; Enter no sino: um só menu aberto.
  await usuario.click();
  await expect(usuario).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Shift+Tab');
  await expect(sino(page)).toBeFocused();
  await expect(usuario).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(menusAbertos(page)).toHaveCount(1);

  // Abrir o menu do usuário com o sino aberto fecha o sino.
  await usuario.click();
  await expect(usuario).toHaveAttribute('aria-expanded', 'true');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(menusAbertos(page)).toHaveCount(1);

  // Tab para frente até sair do menu do usuário: ele fecha, sem puxar o foco de volta.
  await usuario.focus();
  for (let k = 0; k < 8; k++) {
    await page.keyboard.press('Tab');
    const dentro = await page.evaluate(
      () => !!document.activeElement?.closest('.portal-topbar li.dropdown.ms-lg-2'),
    );
    if (!dentro) break;
  }
  await expect(usuario).toHaveAttribute('aria-expanded', 'false');
  await expect(menusAbertos(page)).toHaveCount(0);
  await expect(usuario).not.toBeFocused();
  expect(await foco(page)).not.toMatch(/^BODY/);
  vigia.conferir();
});

test('web2-01: o poller sozinho também nunca põe dois feeds em voo (controle)', async ({ page }) => {
  test.setTimeout(60_000);
  const vigia = vigiar(page);
  await entrar(page, 'nucleoLeitora');
  await page.waitForResponse((r) => ehFeed(r.url()) && r.status() === 200);
  const voo = await feedAtrasado(page, 3000);
  await page.waitForTimeout(20_000);
  expect(voo.total).toBeGreaterThanOrEqual(2);
  expect(voo.maximo).toBe(1);
  await page.unroute('**/app/api/notificacoes/feed**');
  vigia.conferir();
});
