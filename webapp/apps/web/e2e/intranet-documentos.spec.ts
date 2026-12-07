/**
 * Fluxos da Intranet com quem pode tudo (o admin): criar, editar, versionar,
 * restaurar, publicar, abrir a cópia pública sem sessão, imprimir, baixar o
 * PDF do servidor e excluir — pela tela, como uma pessoa faria. Em cada
 * passo: o texto exato do PHP (docs/piloto-intranet.md, §2.J), nenhum erro
 * de console e nenhuma recusa de CSP.
 *
 * Em série: cada teste continua o documento do anterior.
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { entrar, impressoes, interceptarImpressao, unico, vigiar, type Vigia } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const titulo = unico('Procedimento');
let id = 0;
let linkPublico = '';
let page: Page;
let vigia: Vigia;

/** A área de edição do conteúdo e a barra dela (a da capa é outra). */
function editorDoConteudo(p: Page) {
  const area = p.getByRole('textbox', { name: 'Conteúdo do documento' });
  const moldura = p.locator('.doc-editor-wrap').filter({ has: area });
  return { area, barra: moldura.locator('.ql-toolbar') };
}

/** Salva e espera o aviso e o formulário recarregado com o que foi gravado. */
async function salvar(p: Page, aviso: string): Promise<void> {
  await p.getByRole('button', { name: 'Salvar documento' }).click();
  await expect(p.getByRole('alert').filter({ hasText: aviso })).toBeVisible();
  await expect(p.getByRole('button', { name: 'Salvar documento' })).toBeEnabled();
}

test.beforeAll(async ({ browser }) => {
  const contexto = await browser.newContext();
  await interceptarImpressao(contexto);
  await contexto.grantPermissions(['clipboard-read', 'clipboard-write']);
  vigia = vigiar(contexto);
  page = await contexto.newPage();
  page.on('dialog', (d) => void d.accept());
  await entrar(page, 'admin');
});

test.afterAll(async () => {
  await page.context().close();
});

test('criar: Novo documento com o Quill, fonte do layout, publicado e com cópia pública', async () => {
  await page.goto('/app/intranet/documentos');
  await page.getByRole('link', { name: 'Novo documento' }).first().click();
  await expect(page).toHaveURL(/\/app\/intranet\/editor$/);
  await expect(page.getByRole('heading', { name: 'Novo documento' })).toBeVisible();
  const lateral = page.getByRole('complementary', { name: 'Menu: Intranet' });
  await expect(lateral.getByRole('link', { name: 'Novo documento' })).toHaveClass(/active/);

  // Layout semeado pré-selecionado (R22) e as fontes dele (R21).
  await expect(page.getByLabel('Layout de página (papel timbrado)')).toHaveValue(/\d+/);
  await expect(page.getByLabel('Layout de página (papel timbrado)').locator('option:checked')).toHaveText(
    'Padrão A4 (retrato) — A4 retrato',
  );
  await page.getByLabel('Fonte do texto').selectOption('Georgia');
  await page.getByLabel('Tamanho', { exact: true }).selectOption('12pt');
  const { area, barra } = editorDoConteudo(page);
  // A fonte e o tamanho escolhidos valem na folha do editor (applyFont).
  await expect(area).toHaveCSS('font-family', /Georgia/);
  await expect(area).toHaveCSS('font-size', '16px');

  // A barra do doc-editor.js, com os títulos em português (R24).
  for (const t of [
    'Negrito',
    'Itálico',
    'Sublinhado',
    'Lista numerada',
    'Citação',
    'Imagem',
    'Limpar formatação',
  ]) {
    await expect(barra.getByRole('button', { name: t })).toBeVisible();
  }

  await page.getByLabel('Título *').fill(titulo);
  await area.click();
  await page.keyboard.type('Objetivo do procedimento. ');
  await barra.getByRole('button', { name: 'Negrito' }).click();
  await page.keyboard.type('Leia antes de começar.');
  await barra.getByRole('button', { name: 'Negrito' }).click();
  await page.keyboard.press('Enter');
  // Fonte pela barra: classe ql-font-<slug> com lista branca do layout.
  await barra.locator('.ql-picker.ql-font .ql-picker-label').click();
  await barra.locator('.ql-picker.ql-font .ql-picker-item[data-value="times-new-roman"]').click();
  await page.keyboard.type('Trecho em Times New Roman.');
  await page.keyboard.press('Enter');
  // Cor do texto pela barra (atributo style no HTML gravado).
  await barra.locator('.ql-picker.ql-color .ql-picker-label').click();
  await barra.locator('.ql-picker.ql-color .ql-picker-item[data-value="#e60000"]').click();
  await page.keyboard.type('Atenção.');
  await expect(area.locator('strong')).toHaveText('Leia antes de começar.');
  await expect(area.locator('.ql-font-times-new-roman')).toHaveText('Trecho em Times New Roman.');
  await expect(area.locator('span[style*="color"]')).toHaveText('Atenção.');

  // Publicação (documents.publish).
  await page.getByLabel('Status', { exact: true }).selectOption('published');
  await page.getByLabel('Cópia pública (link sem login)').check();
  await page.getByLabel('O que mudou nesta edição? (opcional)').fill('Primeira redação');
  await page.getByRole('button', { name: 'Salvar documento' }).click();

  await expect(page.getByRole('alert').filter({ hasText: 'Documento criado (v1).' })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/intranet\/editor\/\d+$/);
  id = Number(page.url().split('/').pop());
  await expect(page.getByRole('heading', { name: /Editar documento\s+v1/ })).toBeVisible();
  // Editar um documento existente marca "Documentos" no menu (a chave do PHP).
  await expect(lateral.getByRole('link', { name: 'Documentos', exact: true })).toHaveClass(/active/);
  // O que foi gravado volta ao editor (o mesmo HTML do Quill), com a fonte de
  // nome composto (D22) e a cor (lida por CSSOM, por causa da CSP).
  const reaberto = editorDoConteudo(page).area;
  await expect(reaberto.locator('strong')).toHaveText('Leia antes de começar.');
  await expect(reaberto.locator('.ql-font-times-new-roman')).toHaveText('Trecho em Times New Roman.');
  await expect(reaberto.locator('span[style*="color"]')).toHaveText('Atenção.');
  await expect(page.getByLabel('Fonte do texto')).toHaveValue('Georgia');
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('published');
  linkPublico = await page.getByLabel('Link da cópia pública').inputValue();
  expect(linkPublico).toMatch(/\/app\/publico\/intranet\/documento\?token=[a-f0-9]{32}$/);
  await expect(page.getByText('A cópia pública só abre quando o status é "Publicado".')).toBeVisible();
  vigia.conferir();
});

test('editar: salvar com alteração gera versão; sem alteração, não', async () => {
  await page.goto(`/app/intranet/editor/${id}`);
  // Abrir e salvar sem mexer em nada não cria versão: o HTML volta igual do editor.
  await salvar(page, 'Documento salvo (sem alterações de conteúdo).');
  await expect(page.getByRole('heading', { name: /Editar documento\s+v1/ })).toBeVisible();
  const { area } = editorDoConteudo(page);
  await area.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Item 3.2 revisado.');
  await page.getByLabel('O que mudou nesta edição? (opcional)').fill('revisão do item 3.2');
  await salvar(page, 'Documento salvo — versão v2 registrada.');
  await expect(page.getByRole('heading', { name: /Editar documento\s+v2/ })).toBeVisible();
  // O formulário volta com o que foi gravado: a nota recomeça vazia.
  await expect(page.getByLabel('O que mudou nesta edição? (opcional)')).toHaveValue('');

  // Mudar só o status não conta como alteração (R31).
  await page.getByLabel('Status', { exact: true }).selectOption('draft');
  await salvar(page, 'Documento salvo (sem alterações de conteúdo).');
  await expect(page.getByRole('heading', { name: /Editar documento\s+v2/ })).toBeVisible();
  await page.getByLabel('Status', { exact: true }).selectOption('published');
  await salvar(page, 'Documento salvo (sem alterações de conteúdo).');

  // Título apagado: o navegador não envia (required), como no PHP.
  await page.getByLabel('Título *').fill('');
  await page.getByRole('button', { name: 'Salvar documento' }).click();
  expect(await page.getByLabel('Título *').evaluate((e: HTMLInputElement) => e.validity.valueMissing)).toBe(
    true,
  );
  vigia.conferir();
});

test('lista: busca, filtro de status, selos, ações e cópia do link público', async () => {
  await page.goto('/app/intranet/documentos');
  await page.getByLabel('Buscar por título').fill(titulo);
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/q=E2E/);
  const linha = page.getByRole('row').filter({ hasText: titulo });
  await expect(linha).toHaveCount(1);
  await expect(linha.getByText('pública')).toBeVisible();
  await expect(linha.getByText('publicado')).toBeVisible();
  await expect(linha.getByText('v2', { exact: true })).toBeVisible();
  await expect(linha.getByText('Padrão A4 (retrato)')).toBeVisible();
  await expect(linha.getByText('A4 retrato')).toBeVisible();
  await expect(linha.getByText('por Administrador')).toBeVisible();
  // Ações na ordem do PHP (R16), mais o "Baixar PDF" novo.
  await expect(linha.locator('td.acoes').locator('a, button')).toHaveCount(6);
  const acoes = await linha
    .locator('td.acoes')
    .locator('a, button')
    .evaluateAll((els) => els.map((e) => e.getAttribute('title')));
  expect(acoes).toEqual([
    'Copiar link público',
    'Exportar PDF',
    'Baixar PDF',
    'Histórico de edições',
    'Editar',
    'Excluir',
  ]);

  // Copiar: o ícone vira ✓ e o link absoluto vai para a área de transferência.
  await linha.getByRole('button', { name: 'Copiar link público' }).click();
  await expect(linha.locator('.bi-check')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(linkPublico);

  // Filtro de status: envia ao mudar; rascunho não acha o publicado (R11, R14).
  await page.getByLabel('Status', { exact: true }).selectOption('draft');
  await expect(page).toHaveURL(/status=draft/);
  await expect(page.getByText('Nenhum documento. Crie o primeiro em "Novo documento".')).toBeVisible();
  await page.getByLabel('Status', { exact: true }).selectOption('published');
  await expect(page.getByRole('row').filter({ hasText: titulo })).toHaveCount(1);
  vigia.conferir();
});

test('histórico: versões, versão antiga no papel e restauração', async () => {
  await page.goto('/app/intranet/documentos');
  await page.getByLabel('Buscar por título').fill(titulo);
  await page.getByRole('button', { name: 'Buscar' }).click();
  await page
    .getByRole('row')
    .filter({ hasText: titulo })
    .getByRole('link', { name: 'Histórico de edições' })
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/intranet/documentos/${id}/historico$`));
  await expect(page.getByRole('heading', { name: `Histórico — ${titulo}` })).toBeVisible();

  const linhas = page.locator('tbody tr');
  await expect(linhas).toHaveCount(2);
  await expect(linhas.nth(0)).toHaveClass(/table-primary/);
  await expect(linhas.nth(0)).toContainText('v2');
  await expect(linhas.nth(0)).toContainText('atual');
  await expect(linhas.nth(0)).toContainText('revisão do item 3.2');
  await expect(linhas.nth(0)).toContainText('Georgia 12pt');
  await expect(linhas.nth(1)).toContainText('Primeira redação');
  // A versão atual não tem "Restaurar" (R43).
  await expect(linhas.nth(0).getByRole('button', { name: /Restaurar/ })).toHaveCount(0);

  // Visualizar a v1 (nova aba): selo "versão do histórico" e sem "Editar".
  const [aba] = await Promise.all([
    page.context().waitForEvent('page'),
    linhas.nth(1).getByRole('link', { name: 'Visualizar a versão v1' }).click(),
  ]);
  await expect(aba.getByRole('toolbar')).toContainText('versão do histórico');
  await expect(aba.getByRole('toolbar')).toContainText('v1');
  await expect(aba.getByRole('toolbar').getByRole('link', { name: 'Editar' })).toHaveCount(0);
  await expect(aba.frameLocator('iframe.papel-quadro').locator('body')).toContainText(
    'Objetivo do procedimento.',
  );
  await expect(aba.frameLocator('iframe.papel-quadro').locator('body')).not.toContainText(
    'Item 3.2 revisado.',
  );
  await aba.close();

  // Restaurar a v1 (confirmação aceita): vira a v3, com a nota do PHP.
  await linhas.nth(1).getByRole('button', { name: 'Restaurar a versão v1' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Versão v1 restaurada como v3.' })).toBeVisible();
  await expect(linhas).toHaveCount(3);
  await expect(linhas.nth(0)).toContainText('v3');
  await expect(linhas.nth(0)).toContainText('Restauração da versão v1');
  await expect(linhas.nth(0)).toHaveClass(/table-primary/);
  vigia.conferir();
});

test('visualizar: papel no iframe, barra do PHP, fonte do editor no papel', async () => {
  await page.goto(`/app/intranet/documentos/${id}/ver`);
  const barra = page.getByRole('toolbar', { name: 'Ações do documento' });
  await expect(barra).toContainText(titulo);
  await expect(barra).toContainText('v3');
  await expect(barra).not.toContainText('versão do histórico');
  await expect(barra.getByRole('button', { name: 'Salvar em PDF / Imprimir' })).toBeVisible();
  await expect(barra.getByRole('button', { name: 'Baixar PDF' })).toBeVisible();
  await expect(barra.getByRole('link', { name: 'Editar' })).toBeVisible();
  const papel = page.frameLocator('iframe.papel-quadro');
  await expect(papel.locator('body')).toContainText('Objetivo do procedimento.');
  // Cabeçalho do layout semeado (variáveis substituídas).
  await expect(papel.locator('.doc-hf').first()).toContainText(titulo);
  // A classe da fonte gravada pelo editor tem regra no papel (R70).
  const fonte = await papel
    .locator('.doc-content .ql-font-times-new-roman')
    .first()
    .evaluate((e) => getComputedStyle(e).fontFamily);
  expect(fonte).toMatch(/Times New Roman/);
  // "Voltar" leva à lista.
  await barra.getByRole('link', { name: 'Voltar' }).click();
  await expect(page).toHaveURL(/\/app\/intranet\/documentos$/);
  vigia.conferir();
});

test('imprimir: a página de impressão imprime sozinha e o botão imprime o papel', async () => {
  await page.goto(`/app/intranet/documentos/${id}/imprimir`);
  await expect(page.frameLocator('iframe.papel-quadro').locator('body')).toContainText(
    'Objetivo do procedimento.',
  );
  // R54: 400 ms depois do load, o print() do iframe (o documento com o @page dele).
  await expect.poll(() => impressoes(page)).toEqual([`/app/api/intranet/documentos/${id}/pagina`]);
  await page.getByRole('button', { name: 'Salvar em PDF / Imprimir' }).click();
  await expect.poll(async () => (await impressoes(page)).length).toBe(2);
  // Ctrl+P na moldura imprime o papel, não a tela.
  await page.keyboard.press('Control+p');
  await expect.poll(async () => (await impressoes(page)).length).toBe(3);
  expect(new Set(await impressoes(page))).toEqual(new Set([`/app/api/intranet/documentos/${id}/pagina`]));

  // O @page do papel: A4 retrato, sem margem (R62).
  const regras = await page
    .frameLocator('iframe.papel-quadro')
    .locator('style')
    .first()
    .evaluate((s) => s.textContent ?? '');
  expect(regras).toContain('@page { size: 210mm 297mm; margin: 0; }');
  vigia.conferir();
});

test('baixar PDF: o arquivo vem do servidor e é PDF', async () => {
  await page.goto(`/app/intranet/documentos/${id}/ver`);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar PDF' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^E2E Procedimento .+-v3\.pdf$/);
  const bytes = await readFile(await download.path());
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(1000);

  // Também pela linha da lista.
  await page.goto(`/app/intranet/documentos?q=${encodeURIComponent(titulo)}`);
  const [outro] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('row').filter({ hasText: titulo }).getByRole('button', { name: 'Baixar PDF' }).click(),
  ]);
  const outros = await readFile(await outro.path());
  expect(outros.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  vigia.conferir();
});

test('cópia pública: abre sem sessão, imprime com &pdf=1 e fecha ao despublicar', async ({ browser }) => {
  const anonimo = await browser.newContext();
  await interceptarImpressao(anonimo);
  const vigiaPublica = vigiar(anonimo);
  const pub = await anonimo.newPage();
  await pub.goto(linkPublico);
  const barra = pub.getByRole('toolbar', { name: 'Ações do documento' });
  await expect(barra).toContainText(titulo);
  await expect(barra.getByRole('button', { name: 'Salvar em PDF / Imprimir' })).toBeVisible();
  // Sem "Editar", "Voltar" nem PDF do servidor na cópia pública (R56, §5.2).
  await expect(barra.getByRole('link')).toHaveCount(0);
  await expect(barra.getByRole('button', { name: 'Baixar PDF' })).toHaveCount(0);
  await expect(pub.frameLocator('iframe.papel-quadro').locator('body')).toContainText(
    'Objetivo do procedimento.',
  );
  // Nenhuma chamada a /auth/me: quem abre o link não tem conta.
  expect((await anonimo.cookies()).filter((c) => c.name.includes('sessao'))).toEqual([]);

  await pub.goto(`${linkPublico}&pdf=1`);
  await expect.poll(() => impressoes(pub)).toEqual(['/app/api/publico/intranet/documento/pagina']);

  // Despublicar (status rascunho): o mesmo link passa a dizer "Documento não disponível".
  await page.goto(`/app/intranet/editor/${id}`);
  await page.getByLabel('Status', { exact: true }).selectOption('draft');
  await salvar(page, 'Documento salvo (sem alterações de conteúdo).');
  vigiaPublica.permitir(/status of 404/);
  await pub.goto(linkPublico);
  await expect(pub.getByRole('heading', { name: 'Documento não disponível' })).toBeVisible();
  await expect(pub.getByText('O link é inválido ou o documento não está mais público.')).toBeVisible();
  await anonimo.close();
  vigiaPublica.conferir();
  vigia.conferir();
});

test('excluir: confirmação, aviso e volta à lista sem filtros', async () => {
  await page.goto(`/app/intranet/documentos?q=${encodeURIComponent(titulo)}&status=draft`);
  const linha = page.getByRole('row').filter({ hasText: titulo });
  await linha.getByRole('button', { name: 'Excluir' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Documento excluído.' })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/intranet\/documentos$/);
  await expect(page.getByLabel('Buscar por título')).toHaveValue('');
  await expect(page.getByRole('row').filter({ hasText: titulo })).toHaveCount(0);

  // Endereço de um documento que não existe mais: aviso e volta à lista (R18, R40).
  await page.goto(`/app/intranet/editor/${id}`);
  await expect(page).toHaveURL(/\/app\/intranet\/documentos$/);
  await expect(page.getByRole('alert').filter({ hasText: 'Documento não encontrado.' })).toBeVisible();
  vigia.permitir(/status of 404/);
  vigia.conferir();
});

test('service worker: nenhuma resposta de /api em cache depois de tudo isso', async () => {
  await page.goto('/app/intranet/documentos');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  const emCache = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const nome of await caches.keys()) {
      const cache = await caches.open(nome);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls;
  });
  expect(emCache.length).toBeGreaterThan(0);
  expect(emCache.filter((u) => u.includes('/app/api/'))).toEqual([]);
});
