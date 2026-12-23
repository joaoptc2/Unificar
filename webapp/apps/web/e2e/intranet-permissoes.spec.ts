/**
 * Quem não tem a permissão não vê a ação — e, se chamar à mão, o servidor
 * recusa (403). Contas criadas pelo preparar.ts com os presets do
 * modules/intranet/module.php (editor, leitor) e casos de borda.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import type { NomeConta } from './apoio/contas';
import { chamarApi, entrar, interceptarImpressao, unico, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const titulo = unico('Norma');
let id = 0;

async function abrir(browser: Browser, conta: NomeConta): Promise<Page> {
  const contexto = await browser.newContext();
  await interceptarImpressao(contexto);
  const page = await contexto.newPage();
  page.on('dialog', (d) => void d.accept());
  await entrar(page, conta);
  return page;
}

test.beforeAll(async ({ browser }) => {
  // Um documento com duas versões, gravado pelo admin pela API (o mesmo contrato da tela).
  const admin = await abrir(browser, 'admin');
  const criado = await chamarApi(admin, 'POST', '/intranet/documentos', {
    titulo,
    conteudoHtml: '<p>Primeira redação da norma.</p>',
    status: 'published',
    publico: true,
  });
  expect(criado.status).toBe(200);
  id = (criado.json as { id: number }).id;
  const editado = await chamarApi(admin, 'PUT', `/intranet/documentos/${id}`, {
    titulo,
    conteudoHtml: '<p>Segunda redação da norma.</p>',
    status: 'published',
    publico: true,
  });
  expect(editado.status).toBe(200);
  await admin.context().close();
});

test('leitor: vê a lista e o papel; não cria, não edita, não vê histórico, não exclui', async ({
  browser,
}) => {
  const page = await abrir(browser, 'leitor');
  const vigia = vigiar(page.context());
  await page.goto('/app/intranet/documentos');
  await expect(page.getByRole('heading', { name: 'Documentos da Intranet' })).toBeVisible();
  // Menu: só "Documentos" (R4).
  const lateral = page.getByRole('complementary', { name: 'Menu: Intranet' });
  await expect(lateral.getByRole('link')).toHaveText(['Documentos']);
  await expect(page.getByRole('link', { name: 'Novo documento' })).toHaveCount(0);

  await page.getByLabel('Buscar por título').fill(titulo);
  await page.getByRole('button', { name: 'Buscar' }).click();
  const linha = page.getByRole('row').filter({ hasText: titulo });
  await expect(linha.locator('td.acoes').locator('a, button')).toHaveCount(3);
  const acoes = await linha
    .locator('td.acoes')
    .locator('a, button')
    .evaluateAll((els) => els.map((e) => e.getAttribute('title')));
  // O link público aparece para quem vê a lista (is_public), como no PHP.
  expect(acoes).toEqual(['Copiar link público', 'Exportar PDF', 'Baixar PDF']);

  // O papel abre, sem "Editar"; exportar sim.
  await linha.getByRole('link', { name: titulo }).click();
  const barra = page.getByRole('toolbar', { name: 'Ações do documento' });
  await expect(barra).toContainText('v2');
  await expect(barra.getByRole('link', { name: 'Editar' })).toHaveCount(0);
  await expect(barra.getByRole('button', { name: 'Salvar em PDF / Imprimir' })).toBeVisible();
  await expect(page.frameLocator('iframe.papel-quadro').locator('body')).toContainText('Segunda redação');
  vigia.conferir();

  // Endereços digitados: a tela recusa com o texto do PHP (core_require), sem chamar a API.
  for (const caminho of [
    '/app/intranet/editor',
    `/app/intranet/editor/${id}`,
    `/app/intranet/documentos/${id}/historico`,
  ]) {
    await page.goto(caminho);
    await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
    await expect(
      page.getByText('Você não tem permissão para esta ação. Solicite ao administrador.'),
    ).toBeVisible();
  }
  // Versão antiga exige history.view: quem decide é o servidor (403), a tela mostra.
  vigia.permitir(/status of 403/);
  await page.goto(`/app/intranet/documentos/${id}/ver?v=1`);
  await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(
    page.getByText('Você não tem permissão para esta ação. Solicite ao administrador.'),
  ).toBeVisible();

  // Chamadas diretas à API: recusadas antes de qualquer efeito.
  expect((await chamarApi(page, 'DELETE', `/intranet/documentos/${id}`)).status).toBe(403);
  expect((await chamarApi(page, 'POST', '/intranet/documentos', { titulo: 'x' })).status).toBe(403);
  expect((await chamarApi(page, 'PUT', `/intranet/documentos/${id}`, { titulo: 'x' })).status).toBe(403);
  expect((await chamarApi(page, 'POST', `/intranet/documentos/${id}/versoes/1/restaurar`)).status).toBe(403);
  expect((await chamarApi(page, 'GET', `/intranet/documentos/${id}/historico`)).status).toBe(403);
  // O documento continua lá, intacto.
  const lista = await chamarApi(page, 'GET', `/intranet/documentos?q=${encodeURIComponent(titulo)}`);
  expect((lista.json as { itens: { versaoAtual: number }[] }).itens[0]?.versaoAtual).toBe(2);
  vigia.conferir();
  await page.context().close();
});

test('só documents.view: vê o papel, mas não imprime nem baixa o PDF', async ({ browser }) => {
  const page = await abrir(browser, 'visitante');
  const vigia = vigiar(page.context());
  await page.goto(`/app/intranet/documentos/${id}/ver`);
  const barra = page.getByRole('toolbar', { name: 'Ações do documento' });
  await expect(barra).toContainText(titulo);
  await expect(barra.getByRole('button', { name: 'Salvar em PDF / Imprimir' })).toHaveCount(0);
  await expect(barra.getByRole('button', { name: 'Baixar PDF' })).toHaveCount(0);
  await page.goto(`/app/intranet/documentos?q=${encodeURIComponent(titulo)}`);
  const linha = page.getByRole('row').filter({ hasText: titulo });
  await expect(linha.getByRole('link', { name: 'Exportar PDF' })).toHaveCount(0);
  await expect(linha.getByRole('button', { name: 'Baixar PDF' })).toHaveCount(0);

  // print exige documents.export (e não view): a página de impressão é recusada pelo servidor.
  vigia.permitir(/status of 403/);
  await page.goto(`/app/intranet/documentos/${id}/imprimir`);
  await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  const pdf = await page.request.get(`/app/api/intranet/documentos/${id}/pdf`);
  expect(pdf.status()).toBe(403);
  vigia.conferir();
  await page.context().close();
});

test('editor (preset): cria, edita e restaura; não publica nem exclui', async ({ browser }) => {
  const page = await abrir(browser, 'editor');
  const vigia = vigiar(page.context());
  await page.goto('/app/intranet/documentos');
  const lateral = page.getByRole('complementary', { name: 'Menu: Intranet' });
  await expect(lateral.getByRole('link')).toHaveText([
    'Documentos',
    'Novo documento',
    'Layouts de documentos',
  ]);

  // Sem documents.publish: o cartão "Publicação" só informa (R36).
  await page.goto(`/app/intranet/editor/${id}`);
  await expect(page.getByText('Status atual: Publicado.')).toBeVisible();
  await expect(page.getByText('Você não tem a permissão "Publicar / tornar público".')).toBeVisible();
  await expect(page.getByLabel('Status', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Cópia pública (link sem login)')).toHaveCount(0);

  // Edita: a versão nova é gravada e o status/is_public atuais são mantidos (R29).
  await page.getByRole('textbox', { name: 'Conteúdo do documento' }).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Ajuste da editora.');
  await page.getByRole('button', { name: 'Salvar documento' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Documento salvo — versão v3 registrada.' }),
  ).toBeVisible();
  await expect(page.getByText('Status atual: Publicado.')).toBeVisible();

  // Restaura (history.restore) sem documents.edit exigido (R44).
  await page.goto(`/app/intranet/documentos/${id}/historico`);
  await page.getByRole('button', { name: 'Restaurar a versão v1' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Versão v1 restaurada como v4.' })).toBeVisible();

  // Sem documents.delete: nem botão, nem API.
  await page.goto(`/app/intranet/documentos?q=${encodeURIComponent(titulo)}`);
  await expect(
    page.getByRole('row').filter({ hasText: titulo }).getByRole('button', { name: 'Excluir' }),
  ).toHaveCount(0);
  expect((await chamarApi(page, 'DELETE', `/intranet/documentos/${id}`)).status).toBe(403);

  // Cria um rascunho: sem a permissão de publicar, nasce rascunho e sem cópia pública, mesmo pedindo.
  const criado = await chamarApi(page, 'POST', '/intranet/documentos', {
    titulo: unico('Rascunho da editora'),
    conteudoHtml: '<p>x</p>',
    status: 'published',
    publico: true,
  });
  expect(criado.status).toBe(200);
  const novo = (criado.json as { id: number }).id;
  await page.goto(`/app/intranet/editor/${novo}`);
  await expect(page.getByText('Status atual: Rascunho.')).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('sem nenhuma permissão na Intranet: o módulo não aparece e a tela diz por quê', async ({ browser }) => {
  const page = await abrir(browser, 'semAcesso');
  const vigia = vigiar(page.context());
  await expect(
    page.getByRole('navigation', { name: 'Módulos' }).getByRole('link', { name: 'Intranet' }),
  ).toHaveCount(0);
  await page.goto('/app/intranet/documentos');
  await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(page.getByText('Você não tem acesso a este módulo. Solicite ao administrador.')).toBeVisible();
  expect((await chamarApi(page, 'GET', '/intranet/documentos')).status).toBe(403);
  vigia.conferir();
  await page.context().close();
});

// Desliga a Intranet no banco: roda depois de todos os outros (playwright.config.ts).
test(
  'módulo desativado em Administração > Módulos: 404 na tela e na cópia pública',
  {
    tag: '@modulo-desligado',
  },
  async ({ browser }) => {
    const admin = await abrir(browser, 'admin');
    const vigia = vigiar(admin.context());
    const banco = abrirBanco();
    const editor = await chamarApi(admin, 'GET', `/intranet/editor/${id}`);
    const link = (editor.json as { documento: { linkPublico: string } }).documento.linkPublico;
    const anonimo = await browser.newContext();
    const vigiaAnonimo = vigiar(anonimo);
    const pub = await anonimo.newPage();
    await pub.goto(link);
    await expect(pub.getByRole('toolbar', { name: 'Ações do documento' })).toContainText(titulo);
    try {
      await banco.pool.query("UPDATE modules SET active = 0 WHERE slug = 'intranet'");
      // A cópia pública também some (index.php:51-55 vale para page=public).
      vigiaAnonimo.permitir(/status of 404/);
      await pub.goto(link);
      await expect(pub.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
      await expect(pub.getByText('Módulo não encontrado ou desativado.')).toBeVisible();
      vigia.permitir(/status of 404/);
      await admin.goto('/app/intranet/documentos');
      await expect(admin.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
      await expect(admin.getByText('Módulo não encontrado ou desativado.')).toBeVisible();
      const lista = await chamarApi(admin, 'GET', '/intranet/documentos');
      expect(lista.status).toBe(404);

      // fid-07: desativado vem antes de "sem acesso" e de "sem permissão", como o index.php
      for (const [conta, rota, api] of [
        ['semAcesso', '/app/intranet/documentos', '/intranet/documentos'],
        ['leitor', '/app/intranet/editor', '/intranet/editor'],
      ] as const) {
        const p = await abrir(browser, conta);
        const v = vigiar(p.context());
        v.permitir(/status of 404/);
        await p.goto(rota);
        await expect(p.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
        await expect(p.getByText('Módulo não encontrado ou desativado.')).toBeVisible();
        await expect(p.getByText('Você não tem acesso a este módulo.')).toHaveCount(0);
        expect((await chamarApi(p, 'GET', api)).status, `${conta} ${api}`).toBe(404);
        v.conferir();
        await p.context().close();
      }
      // sem sessão: o mesmo 404 da API (no PHP, antes do requireLogin)
      const semSessao = await anonimo.request.get('/app/api/intranet/documentos');
      expect(semSessao.status()).toBe(404);
      expect(((await semSessao.json()) as { mensagem: string }).mensagem).toBe(
        'Módulo não encontrado ou desativado.',
      );
    } finally {
      await banco.pool.query("UPDATE modules SET active = 1 WHERE slug = 'intranet'");
      await banco.encerrar();
    }
    vigiaAnonimo.conferir();
    await anonimo.close();
    vigia.conferir();
    await admin.context().close();
  },
);
