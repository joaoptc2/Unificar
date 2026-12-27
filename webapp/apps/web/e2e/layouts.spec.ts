/**
 * Cadastro de layouts de documentos (núcleo, Administração › Padronização):
 * criar com logo, editar, imagem inválida, pré-visualizar e testar a
 * impressão, excluir livre e em uso — e quem pode o quê, inclusive pela
 * chave de outro módulo (R89).
 *
 * As imagens vão para a pasta que faz o papel do uploads/ do PHP; em
 * produção o Nginx serve /uploads do PHP, aqui o teste responde /uploads/...
 * a partir dela. Sem service worker neste arquivo, para o teste poder
 * responder esses pedidos (o do app não guarda nada fora do /app, de todo modo).
 * Num servidor externo (o ensaio do VPS, e2e/apoio/externo.ts) quem responde
 * é o Nginx de verdade, a partir do uploads/ do PHP que o Node gravou.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { NomeConta } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, impressoes, interceptarImpressao, unico, vigiar } from './apoio/telas';
import { UPLOADS_E2E } from './apoio/uploads';

test.describe.configure({ mode: 'serial' });

// PNG 8×8 de verdade (os bytes iniciais são conferidos pelo servidor).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z0AswK4SAFXuAf8EPy+xAAAAAElFTkSuQmCC',
  'base64',
);

const nome = unico('Timbrado');
let id = 0;

async function abrir(browser: Browser, conta: NomeConta): Promise<Page> {
  const contexto = await browser.newContext({ serviceWorkers: 'block' });
  await interceptarImpressao(contexto);
  if (!EXTERNO) {
    await contexto.route('**/uploads/**', async (rota) => {
      const caminho = new URL(rota.request().url()).pathname.replace(/^\/uploads\//, '');
      try {
        await rota.fulfill({ body: await readFile(join(UPLOADS_E2E, caminho)), contentType: 'image/png' });
      } catch {
        await rota.fulfill({ status: 404, body: '' });
      }
    });
  }
  const page = await contexto.newPage();
  page.on('dialog', (d) => void d.accept());
  await entrar(page, conta);
  return page;
}

test('admin: novo layout com logo, cabeçalho e fontes; salvo, volta ao formulário', async ({ browser }) => {
  const page = await abrir(browser, 'admin');
  const vigia = vigiar(page.context());
  await page.goto('/app/intranet');
  await page
    .getByRole('complementary', { name: 'Menu: Intranet' })
    .getByRole('link', { name: 'Layouts de documentos' })
    .click();
  await expect(page).toHaveURL(/\/app\/admin\/layouts$/);
  // O menu da Administração (admin_sidebar), com o item ativo: a Visão geral,
  // os itens do admin global (porte-administracao.md AD27, com a Aparência de
  // porte-aparencia.md AP32; o Assistente entra com a etapa 8), os layouts e,
  // de "Configuração dos módulos" (AdminPanel::modulesFor), os painéis que já
  // têm tela no app, na ordem dos módulos (sort_order: Documentos, Comunicação, RH, Manutenção).
  const lateral = page.getByRole('complementary', { name: 'Menu: Administração' });
  await expect(lateral.locator('.portal-sidebar-heading')).toHaveText([
    'Administração',
    'Padronização',
    'Configuração dos módulos',
  ]);
  await expect(lateral.getByRole('link')).toHaveText([
    'Visão geral',
    'Usuários',
    'Grupos de permissões',
    'Módulos',
    'Configurações',
    'Aparência',
    'Atualizações de banco',
    'Backup',
    'E-mail',
    // Meu espaço e Assistente (etapa 8): entre E-mail e Auditoria, como no admin.php.
    'Assistente (IA)',
    'Auditoria',
    'Layouts de documentos',
    'Documentos',
    'Comunicação',
    'RH',
    'Manutenção',
  ]);
  await expect(lateral.getByRole('link', { name: 'Documentos', exact: true })).toHaveAttribute(
    'href',
    '/app/admin/documentos',
  );
  await expect(lateral.getByRole('link', { name: 'Layouts de documentos' })).toHaveClass(/active/);
  await expect(page.getByRole('heading', { name: 'Layouts de documentos' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Padrão A4 (retrato)' })).toContainText('padrão');

  await page.getByRole('link', { name: 'Novo layout' }).click();
  await expect(page.getByRole('heading', { name: 'Novo layout' })).toBeVisible();
  // Padrões do PHP: ativo marcado, margens 20/15/20/15, todas as fontes marcadas.
  await expect(page.getByLabel('Ativo')).toBeChecked();
  await expect(page.getByLabel('Margem superior (mm)')).toHaveValue('20');
  await expect(page.getByLabel('Margem direita (mm)')).toHaveValue('15');
  await expect(page.locator('input[name="fontes"]:checked')).toHaveCount(12);

  await page.getByLabel('Nome *').fill(nome);
  await page.getByLabel('Descrição').fill('Layout do e2e');
  await page.getByLabel('Uso do layout').selectOption('page');
  await page.getByLabel('Logo (PNG/JPG/WEBP, máx. 2 MB)').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await page.getByLabel('Tamanho', { exact: true }).selectOption('A5');
  await page.getByLabel('Orientação').selectOption('landscape');
  await page.getByLabel('Margem superior (mm)').fill('30');
  await page
    .getByLabel('Cabeçalho', { exact: true })
    .fill('<div>{{logo}} <strong>{{org}}</strong> — {{titulo}}</div>');
  await page.locator('#lay-altura-cabecalho').fill('20');
  // Restringe as fontes: só Arial e Georgia, mais uma "outra fonte".
  for (const caixa of await page.locator('input[name="fontes"]').all()) await caixa.uncheck();
  await page.getByLabel('Arial', { exact: true }).check();
  await page.getByLabel('Georgia', { exact: true }).check();
  await page.getByLabel(/Outras fontes/).fill('Open Sans, <script>');
  await page.getByRole('button', { name: 'Salvar layout' }).click();

  await expect(page.getByRole('alert').filter({ hasText: 'Layout salvo.' })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/admin\/layouts\/\d+$/);
  id = Number(page.url().split('/').pop());
  await expect(page.getByRole('heading', { name: 'Editar layout' })).toBeVisible();
  // O que o servidor gravou (normalização do PHP, R92).
  await expect(page.getByLabel('Margem superior (mm)')).toHaveValue('30');
  await expect(page.getByLabel('Tamanho', { exact: true })).toHaveValue('A5');
  await expect(page.getByLabel('Orientação')).toHaveValue('landscape');
  await expect(page.getByLabel(/Outras fontes/)).toHaveValue('Open Sans, script');
  await expect(page.locator('input[name="fontes"]:checked')).toHaveCount(4);
  // A miniatura do logo gravado (uploads/layouts/logo_<16 hex>.png).
  const logo = page.getByRole('img', { name: 'Logo atual' });
  await expect(logo).toHaveAttribute('src', /^\/uploads\/layouts\/logo_[a-f0-9]{16}\.png$/);
  await expect.poll(() => logo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(8);
  vigia.conferir();
  await page.context().close();
});

test('admin: imagem inválida é recusada com o texto do PHP e nada é gravado', async ({ browser }) => {
  const page = await abrir(browser, 'admin');
  const vigia = vigiar(page.context());
  await page.goto(`/app/admin/layouts/${id}`);
  await page.getByLabel('Descrição').fill('não deve gravar');
  await page.getByLabel('Imagem de fundo das páginas (PNG/JPG, máx. 5 MB)').setInputFiles({
    name: 'fundo.png',
    mimeType: 'image/png',
    buffer: Buffer.from('isto não é uma imagem'),
  });
  vigia.permitir(/status of 422/);
  await page.getByRole('button', { name: 'Salvar layout' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Imagem inválida em "background": envie PNG/JPG.' }),
  ).toBeVisible();
  // D11: o que foi digitado continua na tela; no banco, nada mudou.
  await expect(page.getByLabel('Descrição')).toHaveValue('não deve gravar');
  await page.reload();
  await expect(page.getByLabel('Descrição')).toHaveValue('Layout do e2e');
  vigia.conferir();
  await page.context().close();
});

test('pré-visualizar: papel de amostra com o logo e "Testar impressão/PDF"', async ({ browser }) => {
  const page = await abrir(browser, 'admin');
  const vigia = vigiar(page.context());
  await page.goto('/app/admin/layouts');
  const [aba] = await Promise.all([
    page.context().waitForEvent('page'),
    page
      .getByRole('row')
      .filter({ hasText: nome })
      .getByRole('link', { name: `Pré-visualizar ${nome}` })
      .click(),
  ]);
  const barra = aba.getByRole('toolbar', { name: 'Ações do documento' });
  await expect(barra).toContainText(`Pré-visualização do layout: ${nome}`);
  const papel = aba.frameLocator('iframe.papel-quadro');
  await expect(papel.locator('body')).toContainText('Documento de exemplo');
  await expect(papel.locator('.doc-hf').first()).toContainText('Documento de exemplo');
  // O logo do layout no cabeçalho ({{logo}}), carregado de /uploads.
  const logo = papel.locator('.doc-hf img[alt="Logo"]').first();
  await expect.poll(() => logo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(8);
  // A5 paisagem: @page 210 × 148 mm.
  const css = await papel
    .locator('style')
    .first()
    .evaluate((s) => s.textContent ?? '');
  expect(css).toContain('@page { size: 210mm 148mm; margin: 0; }');
  await barra.getByRole('button', { name: 'Testar impressão/PDF' }).click();
  await expect.poll(() => impressoes(aba)).toEqual([`/app/api/layouts/${id}/previa`]);
  await barra.getByRole('link', { name: 'Voltar' }).click();
  await expect(aba).toHaveURL(/\/app\/admin\/layouts$/);

  // Pela Intranet (page=preview): mesma barra, amostra da Intranet, "Voltar" leva à Administração.
  await aba.goto(`/app/intranet/layouts/${id}/previa`);
  await expect(aba.frameLocator('iframe.papel-quadro').locator('body')).toContainText('Documento de exemplo');
  await aba.getByRole('toolbar').getByRole('link', { name: 'Voltar' }).click();
  await expect(aba).toHaveURL(/\/app\/admin\/layouts$/);
  vigia.conferir();
  await page.context().close();
});

test('o layout novo aparece no editor com as fontes dele (R21-R23)', async ({ browser }) => {
  const page = await abrir(browser, 'admin');
  const vigia = vigiar(page.context());
  await page.goto('/app/intranet/editor');
  const select = page.getByLabel('Layout de página (papel timbrado)');
  await expect(select.locator('option', { hasText: nome })).toHaveText(`${nome} — A5 paisagem`);
  await page.getByLabel('Fonte do texto').selectOption('Georgia');
  await select.selectOption({ label: `${nome} — A5 paisagem` });
  // Trocar o layout recarrega as fontes mantendo a escolha (Georgia está nas duas listas).
  await expect(page.getByLabel('Fonte do texto').locator('option')).toHaveText([
    'Arial',
    'Georgia',
    'Open Sans',
    'script',
  ]);
  await expect(page.getByLabel('Fonte do texto')).toHaveValue('Georgia');
  // A folha do editor fica com a largura do papel (A5 paisagem = 210 mm) e as margens laterais.
  const moldura = page.locator('.doc-editor-wrap').filter({
    has: page.getByRole('textbox', { name: 'Conteúdo do documento' }),
  });
  await expect
    .poll(() => moldura.evaluate((e) => getComputedStyle(e).getPropertyValue('--sheet-w').trim()))
    .toBe('210mm');
  // Capa: só layouts de uso "cover"/"both" — o novo é só de páginas.
  await expect(page.getByLabel('Capa (opcional)').locator('option', { hasText: nome })).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

test('excluir: em uso é desativado; livre é excluído', async ({ browser }) => {
  const page = await abrir(browser, 'admin');
  const vigia = vigiar(page.context());
  // Um documento que usa o layout novo nas páginas.
  const doc = await chamarApi(page, 'POST', '/intranet/documentos', {
    titulo: unico('Usa o timbrado'),
    conteudoHtml: '<p>x</p>',
    layoutId: id,
  });
  expect(doc.status).toBe(200);
  await page.goto('/app/admin/layouts');
  const linha = page.getByRole('row').filter({ hasText: nome });
  await expect(linha.locator('td[data-rotulo="Documentos"]')).toHaveText('1');
  await linha.getByRole('button', { name: `Excluir ${nome}` }).click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Layout em uso por documentos — foi desativado em vez de excluído.' }),
  ).toBeVisible();
  await expect(linha.getByText('inativo')).toBeVisible();

  // Um layout livre, com CSS adicional que o filtro de segurança altera na
  // gravação (como no PHP): aviso amarelo e o CSS gravado já filtrado.
  const livre = unico('Livre');
  await page.getByRole('link', { name: 'Novo layout' }).click();
  await page.getByLabel('Nome *').fill(livre);
  await page
    .locator('#lay-css')
    .fill('@import url(//terceiro.exemplo/a.css); .doc-content > p { margin: 0 }');
  await page.getByRole('button', { name: 'Salvar layout' }).click();
  const aviso = page
    .getByRole('alert')
    .filter({ hasText: 'Layout salvo, mas o filtro de segurança alterou o CSS adicional' });
  await expect(aviso).toBeVisible();
  await expect(aviso).toHaveClass(/alert-warning/);
  await expect(page.locator('#lay-css')).toHaveValue('.doc-content > p { margin: 0 }');
  await page.getByRole('link', { name: 'Voltar' }).click();
  await page
    .getByRole('row')
    .filter({ hasText: livre })
    .getByRole('button', { name: `Excluir ${livre}` })
    .click();
  await expect(page.getByRole('alert').filter({ hasText: 'Layout excluído.' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: livre })).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

test('layouts pela chave do módulo Documentos: cria e edita, não exclui', async ({ browser }) => {
  const page = await abrir(browser, 'layouts');
  const vigia = vigiar(page.context());
  await page.goto('/app/admin/layouts');
  await expect(page.getByRole('heading', { name: 'Layouts de documentos' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Novo layout' })).toBeVisible();
  const linha = page.getByRole('row').filter({ hasText: nome });
  await expect(linha.getByRole('link', { name: `Editar ${nome}` })).toBeVisible();
  await expect(linha.getByRole('button', { name: `Excluir ${nome}` })).toHaveCount(0);
  // Sem admin global e sem o painel de Documentos: o menu da Administração só
  // tem a Visão geral e os layouts (a Auditoria é só do admin global).
  const lateral = page.getByRole('complementary', { name: 'Menu: Administração' });
  await expect(lateral.getByRole('link')).toHaveText(['Visão geral', 'Layouts de documentos']);
  expect((await chamarApi(page, 'DELETE', `/layouts/${id}`)).status).toBe(403);
  vigia.conferir();
  await page.context().close();
});

test('editor (intranet:layouts.view): só vê e pré-visualiza; leitor nem vê', async ({ browser }) => {
  const editor = await abrir(browser, 'editor');
  const vigia = vigiar(editor.context());
  await editor.goto('/app/intranet/layouts');
  await expect(editor).toHaveURL(/\/app\/admin\/layouts$/);
  await expect(editor.getByRole('link', { name: 'Novo layout' })).toHaveCount(0);
  const linha = editor.getByRole('row').filter({ hasText: nome });
  await expect(linha.getByRole('link', { name: `Pré-visualizar ${nome}` })).toBeVisible();
  await expect(linha.getByRole('link', { name: `Editar ${nome}` })).toHaveCount(0);
  await editor.goto('/app/admin/layouts/novo');
  await expect(
    editor.getByText('Você não tem permissão para gerenciar layouts de documentos.'),
  ).toBeVisible();
  await editor.goto(`/app/intranet/layouts/${id}/previa`);
  await expect(editor.frameLocator('iframe.papel-quadro').locator('body')).toContainText(
    'Documento de exemplo',
  );
  vigia.conferir();
  await editor.context().close();

  const leitor = await abrir(browser, 'leitor');
  const vigiaLeitor = vigiar(leitor.context());
  await leitor.goto('/app/admin/layouts');
  await expect(leitor.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(
    leitor.getByText('Você não tem permissão para gerenciar layouts de documentos.'),
  ).toBeVisible();
  await leitor.goto('/app/intranet/layouts');
  await expect(
    leitor.getByText('Você não tem permissão para esta ação. Solicite ao administrador.'),
  ).toBeVisible();
  expect((await chamarApi(leitor, 'GET', '/layouts')).status).toBe(403);
  vigiaLeitor.conferir();
  await leitor.context().close();
});
