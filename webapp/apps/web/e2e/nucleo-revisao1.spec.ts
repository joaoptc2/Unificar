/**
 * Revisão, rodada 1 do núcleo (docs/porte-nucleo.md §16): os achados da
 * lente web, cada um com o gesto que o mostrava.
 *
 *  - web1-01: sessão encerrada no servidor — o sino para de perguntar (sem o
 *    laço feed + /me) e volta quando a pessoa entra de novo;
 *  - web1-02: com o feed falhando, a espera dobra a cada falha (o app.js);
 *  - web1-03/04: as setas andam só pelas notificações e param nas pontas
 *    (seta + Enter abre a mais recente, como no PHP; a volta nas pontas que
 *    este teste fixava não era a do Bootstrap: web2-02); Tab para fora
 *    fecha o menu;
 *  - web1-05: o foco não cai no <body> depois de "Marcar todas", de abrir um
 *    item sem endereço e de "Mostrar IP";
 *  - web1-07: "Mais antigos" leva o título da auditoria para a vista.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import {
  ACAO_E2E,
  idDaConta,
  idDoPop,
  lida,
  limparNucleo,
  linkAntigoDoDocumento,
  MARCA,
  MODULO_AUDITORIA_E2E,
  MODULO_FICTICIO_E2E,
  noSetorDoPop,
  notificarPeloNucleo,
} from './apoio/nucleo';
import { chamarApi, entrar, vigiar } from './apoio/telas';

const banco = abrirBanco();

test.beforeAll(async () => {
  await noSetorDoPop(banco.pool, 'nucleoLeitora', true);
});
test.beforeEach(async () => {
  await limparNucleo(banco.pool);
});
test.afterAll(async () => {
  await limparNucleo(banco.pool);
  await banco.pool.query("DELETE FROM settings WHERE setting_key = 'notifications.poll_active'");
  await noSetorDoPop(banco.pool, 'nucleoLeitora', false);
  await banco.encerrar();
});

const sino = (page: Page) => page.locator('[data-teste="sino"]');
const contador = (page: Page) => page.locator('[data-teste="contador-do-sino"]');
const listaDoSino = (page: Page) => page.locator('[data-teste="lista-do-sino"]');
const ehFeed = (url: string) => url.includes('/app/api/notificacoes/feed');
const ehMe = (url: string) => url.includes('/app/api/auth/me');
/** A tag e o texto do elemento com o foco ("BODY" quando o foco se perdeu). */
const foco = (page: Page) =>
  page.evaluate(
    () => `${document.activeElement?.tagName ?? ''} ${document.activeElement?.textContent ?? ''}`,
  );

test('web1-01: sessão encerrada no servidor, o sino para (sem laço de feed e /me) e volta ao entrar de novo', async ({
  browser,
}) => {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  const vigia = vigiar(page);
  vigia.permitir(/401/);
  await notificarPeloNucleo(banco, 'nucleoLeitora', { modulo: 'documentos', titulo: 'Antes de sair' });
  await entrar(page, 'nucleoLeitora');
  await expect(contador(page)).toHaveText('1');
  const pedidos = { feed: 0, me: 0 };
  page.on('request', (r) => {
    if (ehFeed(r.url())) pedidos.feed++;
    else if (ehMe(r.url())) pedidos.me++;
  });
  // O Sair de outra aba (ou o prazo da sessão): a sessão acaba no servidor.
  expect((await chamarApi(page, 'POST', '/auth/logout', {})).status).toBe(200);
  await page.waitForTimeout(12_000);
  // Um feed recusado (o próximo do poller) e o /me que ele pede; com o laço, eram centenas por segundo.
  expect(pedidos.feed, JSON.stringify(pedidos)).toBeLessThanOrEqual(2);
  expect(pedidos.me, JSON.stringify(pedidos)).toBeLessThanOrEqual(3);

  // Entrar de novo noutra aba: quando o /me desta volta a responder, o feed recomeça.
  const outra = await contexto.newPage();
  await entrar(outra, 'nucleoLeitora');
  await outra.close();
  await page.bringToFront();
  await page.waitForResponse((r) => ehFeed(r.url()) && r.status() === 200, { timeout: 30_000 });
  await expect(contador(page)).toHaveText('1');
  vigia.conferir();
  await contexto.close();
});

test('web1-02: com o feed falhando, a espera dobra a cada falha seguida (4, 8, 16 s com o intervalo de 2 s)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await banco.pool.query(
    "INSERT INTO settings (setting_key, setting_value) VALUES ('notifications.poll_active', '2') ON DUPLICATE KEY UPDATE setting_value = '2'",
  );
  const vigia = vigiar(page);
  vigia.permitir(/502|Bad Gateway/);
  await entrar(page, 'nucleoLeitora');
  await page.waitForResponse(
    async (r) =>
      ehFeed(r.url()) &&
      r.status() === 200 &&
      ((await r.json()) as { intervalos: { ativo: number } }).intervalos.ativo === 2,
    { timeout: 15_000 },
  );
  const horas: number[] = [];
  await page.route('**/app/api/notificacoes/feed**', async (route) => {
    horas.push(Date.now());
    await route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' });
  });
  await expect.poll(() => horas.length, { timeout: 45_000, intervals: [500] }).toBeGreaterThanOrEqual(4);
  const intervalos = horas.slice(1, 4).map((t, i) => Math.round((t - horas[i]!) / 1000));
  // O PHP (app.js): 2·2¹, 2·2², 2·2³. Antes, preso no primeiro degrau: [4, 4, 4].
  expect(intervalos, JSON.stringify(intervalos)).toEqual([4, 8, 16]);
  await page.unroute('**/app/api/notificacoes/feed**');
  vigia.conferir();
});

test('web1-03/04: as setas andam só pelas notificações, seta + Enter abre a mais recente e Tab para fora fecha', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const pop = await idDoPop(banco.pool);
  const antiga = await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: 'documentos',
    titulo: 'Mais antiga',
  });
  // A mais recente (no topo da lista) leva ao documento.
  await banco.pool.query('UPDATE notifications SET created_at = NOW() - INTERVAL 1 MINUTE WHERE id = ?', [
    antiga,
  ]);
  const recente = await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: 'documentos',
    titulo: 'Mais recente',
    link: linkAntigoDoDocumento(pop),
  });
  await entrar(page, 'nucleoLeitora');
  await expect(contador(page)).toHaveText('2');
  await expect(listaDoSino(page).locator('.dropdown-item')).toHaveCount(2);
  // Seta para baixo no sino fechado: abre e vai à primeira NOTIFICAÇÃO (não ao "marcar todas").
  await sino(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'true');
  const itens = listaDoSino(page).locator('.dropdown-item');
  await expect(itens.first()).toBeFocused();
  await expect(itens.first()).toContainText(`Mais recente ${MARCA}`);
  // As setas só passam pelas notificações e PARAM nas pontas, como o Bootstrap
  // 5.3 (sem dar a volta: web2-02, docs/porte-nucleo.md §17).
  await page.keyboard.press('ArrowDown');
  await expect(itens.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(itens.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(itens.first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(itens.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(itens.nth(1)).toBeFocused();
  // Tab sai do menu (passa por "Ver todas"): o menu fecha e o foco segue adiante, sem voltar ao sino.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Ver todas' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#portal-sino-menu')).not.toBeVisible();
  await expect(sino(page)).not.toBeFocused();
  // O gesto do PHP: seta e Enter abrem a mais recente; só ela fica lida.
  await sino(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(itens.first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/app/documentos/${pop}$`));
  await expect.poll(() => lida(banco.pool, recente)).toBe(true);
  expect(await lida(banco.pool, antiga)).toBe(false);
  vigia.conferir();
});

test('web1-05: o foco fica na tela depois de "Marcar todas" e de abrir item sem endereço', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const a = await notificarPeloNucleo(banco, 'nucleoLeitora', { modulo: 'documentos', titulo: 'Uma' });
  const b = await notificarPeloNucleo(banco, 'nucleoLeitora', {
    // Um módulo sem tela no app: o fictício (todo módulo do catálogo já tem
    // telas desde o Meu espaço, etapa 8; apoio/nucleo.ts).
    modulo: MODULO_FICTICIO_E2E,
    titulo: 'Sem endereço',
    link: 'index.php?m=teste_nao_portado&page=escala',
  });
  await entrar(page, 'nucleoLeitora');
  await page.goto('/app/notificacoes');
  const item = page.locator('[data-teste="lista-de-notificacoes"] button', {
    hasText: `Sem endereço ${MARCA}`,
  });
  await item.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Esta notificação não tem um endereço no sistema.')).toBeVisible();
  await expect.poll(() => lida(banco.pool, b)).toBe(true);
  expect(await foco(page)).toContain(`Sem endereço ${MARCA}`);

  const marcar = page.getByRole('button', { name: 'Marcar todas como lidas' });
  await marcar.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => lida(banco.pool, a)).toBe(true);
  await expect(marcar).toBeFocused();
  expect(await foco(page)).not.toMatch(/^BODY/);
  vigia.conferir();
});

test.describe('auditoria', () => {
  test.beforeEach(async () => {
    const admin = await idDaConta(banco.pool, 'admin');
    const valores = Array.from({ length: 120 }, (_, i) => [
      admin,
      MODULO_AUDITORIA_E2E,
      `${ACAO_E2E}pag${i + 1}`,
      String(i + 1),
      `192.0.2.${(i % 250) + 1}`,
    ]);
    await banco.pool.query(
      `INSERT INTO audit_log (user_id, module, action, entity, entity_id, details, ip_address) VALUES ${valores
        .map(() => "(?, ?, ?, 'chat_channels', ?, NULL, ?)")
        .join(', ')}`,
      valores.flat(),
    );
  });

  test('web1-05: "Mostrar IP" leva o foco ao IP revelado', async ({ page }) => {
    const vigia = vigiar(page);
    await entrar(page, 'admin');
    await page.goto(`/app/admin/auditoria?modulo=${MODULO_AUDITORIA_E2E}`);
    const botao = page.getByRole('button', { name: /^Mostrar IP de e2e\.auditoria\.pag120,/ });
    await botao.focus();
    await page.keyboard.press('Enter');
    const revelado = page.locator('[data-teste="ip-revelado"]').first();
    await expect(revelado).toHaveText('192.0.2.120');
    await expect(revelado).toBeFocused();
    vigia.conferir();
  });

  test('web1-07: "Mais antigos" leva o título para a vista, com a primeira linha da página nova à mostra', async ({
    browser,
  }) => {
    const contexto = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    const page = await contexto.newPage();
    const vigia = vigiar(page);
    await entrar(page, 'admin');
    await page.goto(`/app/admin/auditoria?modulo=${MODULO_AUDITORIA_E2E}`);
    const linhas = page.locator('[data-teste="tabela-auditoria"] tbody tr');
    await expect(linhas.first()).toContainText('e2e.auditoria.pag120');
    const maisAntigos = page.getByRole('link', { name: 'Mais antigos' });
    await maisAntigos.scrollIntoViewIfNeeded();
    await maisAntigos.click();
    await expect(page).toHaveURL(/antes=\d+/);
    await expect(linhas.first()).toContainText('e2e.auditoria.pag70');
    const titulo = page.getByRole('heading', { level: 1 });
    await expect(titulo).toBeFocused();
    await expect(titulo).toBeInViewport();
    await expect(linhas.first()).toBeInViewport();
    vigia.conferir();
    await contexto.close();
  });
});
