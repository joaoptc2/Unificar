/**
 * Sino unificado, avisos de canto e tela geral de notificações
 * (docs/porte-nucleo.md NC5–NC14, §3.2 e §7.3) contra o build de produção.
 *
 * As notificações nascem do MESMO `notificar()` que os módulos e as tarefas
 * do app chamam, com o link no formato antigo que o PHP grava
 * (`index.php?m=documentos&url=documents%2Fview&id=N`): o servidor traduz na
 * hora de mostrar e a tela só segue para rota interna (XN1, XN5).
 *
 * Contas (apoio/contas.ts, criadas pelo preparar.ts): a leitora do núcleo
 * (lê Documentos, sem Administração; fica no setor Enfermagem só durante
 * este spec), uma conta sem notificação nenhuma e o admin global.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { SEMEADOS } from './apoio/documentos';
import {
  idDaConta,
  idDoPop,
  lida,
  limparNucleo,
  linkAntigoDoDocumento,
  MARCA,
  MODULO_FICTICIO_E2E,
  noSetorDoPop,
  notificarPeloNucleo,
  notificarPeloPhp,
} from './apoio/nucleo';
import { entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

const banco = abrirBanco();
const SEM_ENDERECO = 'Esta notificação não tem um endereço no sistema.';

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

/** Espera o próximo pedido do feed do sino (o poller pergunta sozinho a cada 5 s). */
function proximoFeed(page: Page) {
  return page.waitForResponse((r) => r.url().includes('/app/api/notificacoes/feed') && r.status() === 200, {
    timeout: 15_000,
  });
}

test('sino: notificar() aparece no contador, na lista e num aviso de canto; abre a rota traduzida e marca como lida', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const pop = await idDoPop(banco.pool);
  // Antes de a pessoa entrar: o que já estava lá não é anunciado (NC13).
  await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: 'documentos',
    tipo: 'document_expiring',
    titulo: 'Documento vencendo',
    mensagem: 'Vence em 5 dias.',
    link: linkAntigoDoDocumento(pop),
  });
  // Um módulo sem tela no app: o fictício (todo módulo do catálogo já tem
  // telas desde o Meu espaço, etapa 8; apoio/nucleo.ts).
  const escala = await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: MODULO_FICTICIO_E2E,
    tipo: 'info',
    titulo: 'Escala publicada',
    link: 'index.php?m=teste_nao_portado&page=escala&action=show&id=3#hoje',
  });

  await entrar(page, 'nucleoLeitora');
  await expect(sino(page)).toHaveAccessibleName('Notificações: 2 não lidas');
  await expect(contador(page)).toHaveText('2');
  // Duas rodadas do poller depois da primeira: nenhum aviso do que já estava lá.
  await proximoFeed(page);
  await proximoFeed(page);
  await expect(avisos(page)).toHaveCount(0);

  // O menu do sino (NC12): cabeçalho, "marcar todas como lidas", as últimas e "ver todas".
  await sino(page).click();
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'true');
  const itens = listaDoSino(page).locator('.dropdown-item');
  await expect(itens).toHaveCount(2);
  await expect(itens.nth(0)).toContainText(MODULO_FICTICIO_E2E);
  await expect(itens.nth(0)).toContainText(`Escala publicada ${MARCA}`);
  await expect(itens.nth(0)).toHaveClass(/fw-semibold/);
  await expect(itens.nth(1)).toContainText('documentos');
  await expect(itens.nth(1)).toContainText('agora');
  await expect(page.getByRole('button', { name: 'marcar todas como lidas', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'ver todas' })).toHaveAttribute('href', '/app/notificacoes');
  await page.keyboard.press('Escape');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(sino(page)).toBeFocused();

  // Uma notificação nova chega: contador, lista e aviso de canto na rodada seguinte.
  const nova = await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: 'documentos',
    tipo: 'info',
    titulo: 'Nova revisão disponível',
    mensagem: 'Mensagem fictícia do aviso.',
    link: linkAntigoDoDocumento(pop),
  });
  const aviso = avisos(page).filter({ hasText: `Nova revisão disponível ${MARCA}` });
  await expect(aviso).toBeVisible({ timeout: 15_000 });
  await expect(aviso).toContainText('Mensagem fictícia do aviso.');
  await expect(aviso).toHaveAttribute('role', 'link');
  await expect(contador(page)).toHaveText('3');

  // Abrir pelo aviso: o link antigo (url=documents%2Fview) vira a tela do documento.
  await aviso.click();
  await expect(page).toHaveURL(new RegExp(`/app/documentos/${pop}$`));
  await expect(page.getByRole('heading', { level: 1 })).toContainText(SEMEADOS.pop);
  await expect.poll(() => lida(banco.pool, nova)).toBe(true);
  await expect(contador(page)).toHaveText('2');

  // Link de módulo ainda não portado: marca como lida e fica na tela geral com o aviso (XN1).
  await sino(page).click();
  await listaDoSino(page).locator('.dropdown-item', { hasText: 'Escala publicada' }).click();
  await expect(page).toHaveURL(/\/app\/notificacoes$/);
  await expect(page.getByRole('alert').filter({ hasText: SEM_ENDERECO })).toBeVisible();
  await expect.poll(() => lida(banco.pool, escala)).toBe(true);
  await expect(contador(page)).toHaveText('1');

  // "marcar todas como lidas" (POST com CSRF, XN2): o contador some e a tela fica onde está.
  await sino(page).click();
  await page.getByRole('button', { name: 'marcar todas como lidas', exact: true }).click();
  await expect(contador(page)).toHaveCount(0);
  await expect(sino(page)).toHaveAccessibleName('Notificações');
  await expect(page).toHaveURL(/\/app\/notificacoes$/);
  const usuario = await idDaConta(banco.pool, 'nucleoLeitora');
  const [naoLidas] = (await banco.pool.query(
    'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL',
    [usuario],
  )) as unknown as [{ n: number }[]];
  expect(Number(naoLidas[0]!.n)).toBe(0);

  // O service worker nunca guarda a API (o feed passou por ele várias vezes).
  const emCache = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const nome of await caches.keys()) {
      for (const req of await (await caches.open(nome)).keys()) urls.push(req.url);
    }
    return urls;
  });
  expect(emCache.filter((u) => u.includes('/app/api/'))).toEqual([]);
  vigia.conferir();
});

test('tela geral: as da pessoa, negrito nas não lidas, selo, data e mensagem; abrir segue a rota traduzida', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const pop = await idDoPop(banco.pool);
  const doc = await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: 'documentos',
    titulo: 'Documento vencido',
    mensagem: 'Revise o documento.',
    link: linkAntigoDoDocumento(pop),
  });
  const portal = await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: 'core',
    titulo: 'Aviso do portal',
  });
  // Sem módulo (o PHP grava nulo quando não há MODULE_SLUG) e já lida: selo "portal", sem negrito.
  await banco.pool.query('UPDATE notifications SET module = NULL, read_at = NOW() WHERE id = ?', [portal]);

  await entrar(page, 'nucleoLeitora');
  await sino(page).click();
  await page.getByRole('link', { name: 'ver todas' }).click();
  await expect(page).toHaveURL(/\/app\/notificacoes$/);
  await expect(page).toHaveTitle(/^Notificações — /);
  await expect(page.getByRole('heading', { level: 1, name: 'Notificações' })).toBeVisible();
  const lista = page.locator('[data-teste="lista-de-notificacoes"] > .list-group-item');
  await expect(lista).toHaveCount(2);
  const linhaDoc = lista.filter({ hasText: `Documento vencido ${MARCA}` });
  await expect(linhaDoc).toHaveClass(/fw-semibold/);
  await expect(linhaDoc.locator('.badge')).toHaveText('documentos');
  await expect(linhaDoc).toContainText('Revise o documento.');
  await expect(linhaDoc.locator('small')).toHaveText(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
  const linhaPortal = lista.filter({ hasText: `Aviso do portal ${MARCA}` });
  await expect(linhaPortal).not.toHaveClass(/fw-semibold/);
  await expect(linhaPortal.locator('.badge')).toHaveText('portal');

  await linhaDoc.click();
  await expect(page).toHaveURL(new RegExp(`/app/documentos/${pop}$`));
  await expect.poll(() => lida(banco.pool, doc)).toBe(true);
  vigia.conferir();
});

test('vazia: sem notificação, o sino e a tela geral dizem "Nenhuma notificação."', async ({ page }) => {
  const vigia = vigiar(page);
  await banco.pool.query('DELETE FROM notifications WHERE user_id = ?', [
    await idDaConta(banco.pool, 'nucleoVazio'),
  ]);
  await entrar(page, 'nucleoVazio');
  await expect(sino(page)).toHaveAccessibleName('Notificações');
  await expect(contador(page)).toHaveCount(0);
  await sino(page).click();
  await expect(listaDoSino(page)).toHaveText('Nenhuma notificação.');
  await page.goto('/app/notificacoes');
  await expect(page.locator('[data-teste="lista-de-notificacoes"]')).toHaveText('Nenhuma notificação.');
  vigia.conferir();
});

test('canal de denúncias: nada antes da hora cheia seguinte e nunca um aviso de canto (XN4)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // No último minuto da hora, a gravada agora ficaria visível no meio do teste: espera virar a hora.
  if (new Date().getMinutes() === 59) {
    test.setTimeout(120_000);
    await page.waitForTimeout(61_000);
  }
  const usuario = await idDaConta(banco.pool, 'nucleoLeitora');
  const linkDoCanal = 'index.php?m=rh&page=complaints&action=show&id=1';
  // Gravada agora pelo PHP, com a hora já truncada (XN16): só aparece na hora
  // cheia seguinte. O notificar() do app recusa o canal (seg2-01): a gravação
  // do Node é a da tarefa da hora cheia, que já nasce visível.
  await banco.pool.query(
    `INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
     VALUES (?, 'rh', 'warning', ?, NULL, ?, DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00'))`,
    [usuario, `Nova denúncia P-E2E-1 ${MARCA}`, linkDoCanal],
  );
  await entrar(page, 'nucleoLeitora');
  await expect(sino(page)).toHaveAccessibleName('Notificações');
  await sino(page).click();
  await expect(listaDoSino(page)).toHaveText('Nenhuma notificação.');
  await page.keyboard.press('Escape');

  // Depois da primeira resposta chegam duas: uma do canal já visível (de duas
  // horas atrás) e uma comum. Só a comum vira aviso.
  await banco.pool.query(
    `INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
     VALUES (?, 'rh', 'warning', ?, NULL, ?, DATE_FORMAT(NOW() - INTERVAL 2 HOUR, '%Y-%m-%d %H:00:00'))`,
    [usuario, `Nova denúncia P-E2E-0 ${MARCA}`, linkDoCanal],
  );
  await notificarPeloNucleo(banco, 'nucleoLeitora', { modulo: 'documentos', titulo: 'Aviso comum' });
  await expect(avisos(page).filter({ hasText: 'Aviso comum' })).toBeVisible({ timeout: 15_000 });
  await expect(avisos(page).filter({ hasText: 'Nova denúncia' })).toHaveCount(0);
  await expect(sino(page)).toHaveAccessibleName('Notificações: 2 não lidas');
  await sino(page).click();
  await expect(listaDoSino(page)).toContainText(`Nova denúncia P-E2E-0 ${MARCA}`);
  await expect(listaDoSino(page)).not.toContainText('P-E2E-1');
  vigia.conferir();
});

test('gravadas pelo PHP: cada link vira a rota do app ou a tela geral, e nenhum clique sai do domínio (NC16, XN1, XN5)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const pop = await idDoPop(banco.pool);
  // O Notifications::add do PHP, com os formatos que as rotinas e as telas dos módulos gravam.
  notificarPeloPhp(await idDaConta(banco.pool, 'nucleoLeitora'), [
    // A rotina de vencimento de Documentos (http_build_query: a barra codificada).
    { modulo: 'documentos', titulo: 'Vence em breve (PHP)', link: linkAntigoDoDocumento(pop) },
    // RH (partes a e b no servidor, etapas 6a e 6b), com fragmento: a ficha do funcionário
    // no app, com a aba Vacinas pedida pelo fragmento (#vacinas).
    {
      modulo: 'rh',
      titulo: 'Vacina vencendo (PHP)',
      link: 'index.php?m=rh&page=employees&action=show&id=4#tabVacinas',
    },
    // Um módulo sem tela no app (o fictício; apoio/nucleo.ts): a tela geral.
    {
      modulo: MODULO_FICTICIO_E2E,
      titulo: 'Escala do plantão (PHP)',
      link: 'index.php?m=teste_nao_portado&page=escala&action=show&id=4#hoje',
    },
    // O core_module_url com o host de quem fez o pedido: outro host não é nosso.
    {
      modulo: MODULO_FICTICIO_E2E,
      titulo: 'Host de fora (PHP)',
      link: `http://portal.invasor.example/index.php?m=documentos&url=documents%2Fview&id=${pop}`,
    },
  ]);

  await entrar(page, 'nucleoLeitora');
  const origem = new URL(page.url()).origin;
  const abrirPeloSino = async (titulo: string) => {
    await sino(page).click();
    await listaDoSino(page)
      .locator('.dropdown-item', { hasText: `${titulo} ${MARCA}` })
      .click();
  };

  await abrirPeloSino('Vence em breve (PHP)');
  await expect(page).toHaveURL(new RegExp(`/app/documentos/${pop}$`));
  expect(new URL(page.url()).origin).toBe(origem);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(SEMEADOS.pop);

  await abrirPeloSino('Vacina vencendo (PHP)');
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios\/4#vacinas$/);
  expect(new URL(page.url()).origin).toBe(origem);

  for (const titulo of ['Escala do plantão (PHP)', 'Host de fora (PHP)']) {
    await abrirPeloSino(titulo);
    await expect(page).toHaveURL(/\/app\/notificacoes$/);
    expect(new URL(page.url()).origin).toBe(origem);
    await expect(page.getByRole('alert').filter({ hasText: SEM_ENDERECO })).toBeVisible();
  }
  // Nenhum endereço de fora chegou à página (nem num href).
  expect(await page.content()).not.toContain('invasor.example');
  vigia.conferir();
});

test('admin: o link antigo da Intranet abre a lista da Intranet', async ({ page }) => {
  const vigia = vigiar(page);
  await notificarPeloNucleo(banco, 'admin', {
    modulo: 'intranet',
    titulo: 'Documento da Intranet publicado',
    link: 'index.php?m=intranet&page=documents&status=published',
  });
  await entrar(page, 'admin');
  await sino(page).click();
  await listaDoSino(page).locator('.dropdown-item', { hasText: 'Documento da Intranet publicado' }).click();
  await expect(page).toHaveURL(/\/app\/intranet\/documentos\?status=published$/);
  await expect(page.getByRole('heading', { name: 'Documentos da Intranet' })).toBeVisible();
  vigia.conferir();
});

test('teclado: o sino abre com Enter, as setas andam pelas notificações, Esc fecha; o aviso abre com Enter', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const pop = await idDoPop(banco.pool);
  await notificarPeloNucleo(banco, 'nucleoLeitora', { modulo: 'documentos', titulo: 'Primeira' });
  // A resposta do feed pedida ao abrir o sino chega depois das setas (aqui,
  // atrasada de propósito; sob carga, sozinha): ela não pode levar o foco de
  // volta ao primeiro item do menu (núcleo: a marca do "abrir pela seta" ficava
  // ligada com o sino já aberto).
  let pedidosDoFeed = 0;
  let respostasDoFeed = 0;
  const FEED = '**/app/api/notificacoes/feed**';
  await page.route(FEED, async (rota) => {
    pedidosDoFeed += 1;
    if (pedidosDoFeed > 1) await new Promise((r) => setTimeout(r, 1_500));
    await rota.continue();
  });
  page.on('requestfinished', (r) => {
    if (r.url().includes('/app/api/notificacoes/feed')) respostasDoFeed += 1;
  });
  await entrar(page, 'nucleoLeitora');
  await expect(listaDoSino(page)).toContainText(`Primeira ${MARCA}`);
  const respostasAntes = respostasDoFeed;
  await sino(page).focus();
  await page.keyboard.press('Enter');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'true');
  // As setas só passam pelas notificações (o .dropdown-item do Bootstrap, web1-03): "marcar
  // todas como lidas" e "Ver todas" ficam no Tab. A seta alcança o item que já está na lista.
  await expect(listaDoSino(page)).toContainText(`Primeira ${MARCA}`);
  await page.keyboard.press('ArrowDown');
  await expect(listaDoSino(page).locator('.dropdown-item').first()).toBeFocused();
  await expect.poll(() => respostasDoFeed).toBeGreaterThan(respostasAntes);
  // A resposta chegou inteira; o tempo de a tela renderizar com ela.
  await page.waitForTimeout(300);
  await expect(listaDoSino(page).locator('.dropdown-item').first()).toBeFocused();
  await page.unroute(FEED);
  await page.keyboard.press('Escape');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(sino(page)).toBeFocused();
  // Seta para baixo no sino fechado: abre e vai à primeira notificação.
  await page.keyboard.press('ArrowDown');
  await expect(sino(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(listaDoSino(page).locator('.dropdown-item').first()).toBeFocused();
  await page.keyboard.press('Escape');

  await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: 'documentos',
    titulo: 'Pelo teclado',
    link: linkAntigoDoDocumento(pop),
  });
  const aviso = avisos(page).filter({ hasText: 'Pelo teclado' });
  await expect(aviso).toBeVisible({ timeout: 15_000 });
  await expect(aviso).toHaveAttribute('tabindex', '0');
  await aviso.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/app/documentos/${pop}$`));
  vigia.conferir();
});

test('celular (390 px): o sino no menu do topo e a tela geral sem rolagem lateral', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await contexto.newPage();
  const vigia = vigiar(page);
  await notificarPeloNucleo(banco, 'nucleoLeitora', {
    modulo: 'documentos',
    titulo: 'Um título bem comprido para ver a quebra de linha no celular sem empurrar a tela',
    mensagem: 'Uma mensagem fictícia comprida, também para conferir que nada passa da largura do aparelho.',
  });
  await entrar(page, 'nucleoLeitora');
  await page.getByRole('button', { name: 'Alternar navegação' }).click();
  await sino(page).click();
  await expect(listaDoSino(page).locator('.dropdown-item')).toHaveCount(1);
  await semRolagemHorizontal(page);
  await page.getByRole('link', { name: 'ver todas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Notificações' })).toBeVisible();
  await semRolagemHorizontal(page);
  vigia.conferir();
  await contexto.close();
});
