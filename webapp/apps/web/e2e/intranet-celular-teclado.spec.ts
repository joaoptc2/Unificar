/**
 * Largura de celular (sem rolagem horizontal da página), teclado e rótulos
 * acessíveis, e a capa do documento (R21, R23, R68) — criada só com o
 * teclado.
 */
import { expect, test } from '@playwright/test';
import { chamarApi, entrar, semRolagemHorizontal, unico, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const titulo = unico('Comunicado');
let id = 0;

test('teclado: novo documento com capa, só com o teclado', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  await page.goto('/app/intranet/documentos');
  await expect(page.getByRole('heading', { name: 'Documentos da Intranet' })).toBeVisible();

  // "Pular para o conteúdo" é o primeiro foco da página.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Pular para o conteúdo' })).toBeFocused();

  // "Novo documento" pelo teclado.
  await page.getByRole('main').getByRole('link', { name: 'Novo documento' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Novo documento' })).toBeVisible();

  // Cada campo tem rótulo (o PHP não ligava label e campo).
  for (const rotulo of [
    'Título *',
    'Layout de página (papel timbrado)',
    'Fonte do texto',
    'Capa (opcional)',
    'O que mudou nesta edição? (opcional)',
  ]) {
    await expect(page.getByLabel(rotulo, { exact: true })).toBeVisible();
  }
  await page.getByLabel('Título *').focus();
  await page.keyboard.type(titulo);

  // A capa: o cartão "Conteúdo da capa" só aparece com uma capa escolhida.
  await expect(page.getByRole('textbox', { name: 'Conteúdo da capa' })).toBeHidden();
  await page.getByLabel('Capa (opcional)').focus();
  await page.getByLabel('Capa (opcional)').selectOption({ label: 'Padrão A4 (retrato)' });
  await expect(page.getByText('Deixe vazio para usar o modelo de capa do layout.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Conteúdo da capa' }).focus();
  await page.keyboard.type('Capa do comunicado');
  await page.getByRole('textbox', { name: 'Conteúdo do documento' }).focus();
  await page.keyboard.type('Corpo do comunicado.');
  // Os botões da barra do editor são alcançáveis e têm nome.
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator(':focus')).toHaveAttribute('aria-label', /.+/);

  // Enter no título envia o formulário.
  await page.getByLabel('Título *').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'Documento criado (v1).' })).toBeVisible();
  id = Number(page.url().split('/').pop());
  await expect(page.getByLabel('Capa (opcional)').locator('option:checked')).toHaveText(
    'Padrão A4 (retrato)',
  );
  await expect(page.getByRole('textbox', { name: 'Conteúdo da capa' })).toContainText('Capa do comunicado');

  // O aviso fecha pelo botão (e some sozinho em 8 s, como no PHP).
  await page.getByRole('alert').getByRole('button', { name: 'Fechar' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // No papel, a capa é a primeira folha.
  await page.goto(`/app/intranet/documentos/${id}/ver`);
  const papel = page.frameLocator('iframe.papel-quadro');
  await expect(papel.locator('.sheet-cover')).toContainText('Capa do comunicado');
  await expect(papel.locator('body')).toContainText('Corpo do comunicado.');
  vigia.conferir();
});

test('sair com alterações não salvas pede confirmação', async ({ page }) => {
  await entrar(page, 'admin');
  await page.goto(`/app/intranet/editor/${id}`);
  await page.getByRole('textbox', { name: 'Conteúdo do documento' }).click();
  await page.keyboard.type(' Mais texto.');
  const dialogos: string[] = [];
  page.once('dialog', (d) => {
    dialogos.push(d.message());
    void d.dismiss();
  });
  await page.getByRole('main').getByRole('link', { name: 'Voltar' }).click();
  await expect.poll(() => dialogos).toEqual(['Há alterações não salvas no documento. Sair mesmo assim?']);
  // Cancelou: continua no editor, com o texto.
  await expect(page).toHaveURL(new RegExp(`/app/intranet/editor/${id}$`));
  await expect(page.getByRole('textbox', { name: 'Conteúdo do documento' })).toContainText('Mais texto.');
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('main').getByRole('link', { name: 'Voltar' }).click();
  await expect(page).toHaveURL(/\/app\/intranet\/documentos$/);
});

test.describe('celular (375 px)', () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

  test('nenhuma tela rola de lado; menu lateral abre pelo botão', async ({ page }) => {
    const vigia = vigiar(page);
    await entrar(page, 'admin');
    const versao = await chamarApi(page, 'GET', `/intranet/documentos/${id}/historico`);
    expect(versao.status).toBe(200);
    const layouts = await chamarApi(page, 'GET', '/layouts');
    const layout = (layouts.json as { itens: { id: number }[] }).itens[0]!.id;

    for (const caminho of [
      '/app/intranet/documentos',
      '/app/intranet/editor',
      `/app/intranet/editor/${id}`,
      `/app/intranet/documentos/${id}/historico`,
      '/app/admin/layouts',
      '/app/admin/layouts/novo',
      `/app/admin/layouts/${layout}`,
    ]) {
      await page.goto(caminho);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await semRolagemHorizontal(page);
    }

    // A lista vira cartões com o rótulo de cada coluna.
    await page.goto(`/app/intranet/documentos?q=${encodeURIComponent(titulo)}`);
    const linha = page.getByRole('row').filter({ hasText: titulo });
    await expect(linha.locator('td[data-rotulo="Status"]')).toBeVisible();
    await semRolagemHorizontal(page);

    // O papel em tela cheia: o documento rola dentro do quadro, a página não.
    await page.goto(`/app/intranet/documentos/${id}/ver`);
    await expect(page.frameLocator('iframe.papel-quadro').locator('body')).toContainText(
      'Corpo do comunicado.',
    );
    await semRolagemHorizontal(page);

    // Menu lateral (offcanvas) pelo botão do topo: aberto, é um diálogo modal.
    await page.goto('/app/intranet/documentos');
    await page.getByRole('button', { name: 'Menu do módulo' }).click();
    const lateral = page.getByRole('dialog', { name: 'Menu: Intranet' });
    await expect(lateral.getByRole('link', { name: 'Novo documento' })).toBeVisible();
    await lateral.getByRole('link', { name: 'Novo documento' }).click();
    await expect(page.getByRole('heading', { name: 'Novo documento' })).toBeVisible();
    vigia.conferir();
  });

  test('cópia pública no celular', async ({ page }) => {
    const vigia = vigiar(page);
    await entrar(page, 'admin');
    const r = await chamarApi(page, 'PUT', `/intranet/documentos/${id}`, {
      titulo,
      conteudoHtml: '<p>Corpo do comunicado.</p>',
      status: 'published',
      publico: true,
    });
    expect(r.status).toBe(200);
    const dados = await chamarApi(page, 'GET', `/intranet/editor/${id}`);
    const link = (dados.json as { documento: { linkPublico: string } }).documento.linkPublico;
    await page.context().clearCookies();
    await page.goto(link);
    await expect(page.getByRole('toolbar', { name: 'Ações do documento' })).toContainText(titulo);
    await semRolagemHorizontal(page);
    vigia.conferir();
  });
});
