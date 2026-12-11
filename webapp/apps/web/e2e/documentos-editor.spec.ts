/**
 * Documentos (parte 1) — o editor do piloto no formulário de Documentos e o
 * papel (roteiro DOC-12 a DOC-17; docs/porte-documentos.md, D39–D41, D83,
 * R31, R68): formatar em qualquer ordem e reabrir sem gravar versão, negrito
 * com o cursor parado, fonte de nome composto, a barra ("Padrão", nomes em
 * português, primeira linha visível), a capa num layout com cabeçalho e o
 * link longo que quebra no fim da linha.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { SEMEADOS, idDoDocumento, idDoSetor } from './apoio/documentos';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { aviso, criarDocumento } from './apoio/telasDocumentos';

function editor(page: Page, rotulo = 'Texto do documento'): { area: Locator; barra: Locator } {
  const area = page.getByRole('textbox', { name: rotulo });
  return { area, barra: page.locator('.doc-editor-wrap').filter({ has: area }).locator('.ql-toolbar') };
}

/** O texto que a pessoa vê no rótulo do seletor (o ::before do Quill). */
async function rotulo(barra: Locator, formato: 'font' | 'size'): Promise<string> {
  return barra
    .locator(`.ql-picker.ql-${formato} .ql-picker-label`)
    .evaluate((el) => getComputedStyle(el, '::before').content.replace(/^"|"$/g, ''));
}

async function escolher(barra: Locator, formato: string, valor: string): Promise<void> {
  await barra.locator(`.ql-picker.ql-${formato} .ql-picker-label`).click();
  await barra.locator(`.ql-picker.ql-${formato} .ql-picker-item[data-value="${valor}"]`).click();
}

async function editar(page: Page, id: number): Promise<{ area: Locator; barra: Locator }> {
  await page.goto(`/app/documentos/${id}/editar`);
  const e = editor(page);
  await expect(e.area).toBeVisible();
  return e;
}

async function atualizar(page: Page, esperado: string): Promise<void> {
  await page.getByRole('button', { name: 'Atualizar' }).click();
  const a = aviso(page, esperado);
  await expect(a).toBeVisible();
  await expect(a).toHaveText(esperado);
}

/** O HTML gravado do documento (o que o servidor guardou). */
async function gravado(page: Page, id: number): Promise<string> {
  const r = await chamarApi(page, 'GET', `/documentos/documentos/${id}/formulario`);
  return (r.json as { documento: { conteudoHtml: string } }).documento.conteudoHtml;
}

async function comBanco<T>(fn: (pool: ReturnType<typeof abrirBanco>['pool']) => Promise<T>): Promise<T> {
  const banco = abrirBanco();
  try {
    return await fn(banco.pool);
  } finally {
    await banco.encerrar();
  }
}

async function novoDoEditor(page: Page, titulo: string, html: string): Promise<number> {
  const setor = await comBanco((pool) => idDoSetor(pool, 'Qualidade'));
  return criarDocumento(page, { titulo, setorId: String(setor), validade: '2030-06-30', conteudoHtml: html });
}

const SO_ATUALIZADO = 'Documento atualizado com sucesso!';
const COM_VERSAO = 'Documento atualizado com sucesso! Nova versão registrada.';

test('DOC-12: cor, tamanho e cor de fundo em qualquer ordem; reabrir e salvar sem mexer não grava versão', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  const id = await novoDoEditor(page, unico('Ordem de formatação'), '<p>Uma frase com cinco palavras</p>');
  let { area, barra } = await editar(page, id);
  // A frase inteira com cor; depois só a primeira palavra com outro tamanho.
  await area.locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await escolher(barra, 'color', '#e60000');
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await escolher(barra, 'size', '14pt');
  await expect(area.locator('span[style*="color"]').first()).toBeVisible();
  await expect(area.locator('.ql-size-14pt')).toHaveText(/^Uma/);
  await atualizar(page, COM_VERSAO);
  const antes = await gravado(page, id);
  // Reabrir e salvar sem mexer: o mesmo HTML gravado, sem versão nova.
  ({ area } = await editar(page, id));
  await expect(area.locator('.ql-size-14pt')).toHaveText(/^Uma/);
  await expect(area.locator('span[style*="color"]').first()).toBeVisible();
  await atualizar(page, SO_ATUALIZADO);
  expect(await gravado(page, id)).toBe(antes);

  // Uma palavra do meio: cor de fundo e depois cor do texto (muda o texto: versão).
  ({ area, barra } = await editar(page, id));
  await area.locator('p').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await escolher(barra, 'background', '#ffff00');
  await escolher(barra, 'color', '#0066cc');
  await atualizar(page, COM_VERSAO);
  await editar(page, id);
  await atualizar(page, SO_ATUALIZADO);
  const versoes = page.getByRole('region', { name: 'Histórico de versões' });
  await expect(versoes).toContainText('2 versões anteriores');
  vigia.conferir();
});

test('DOC-13: negrito com o cursor parado não grava marcador nem versão', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  const id = await novoDoEditor(
    page,
    unico('Cursor parado'),
    '<p>Primeira linha.</p><p>Última linha do texto.</p>',
  );
  const { area, barra } = await editar(page, id);
  await area.locator('p').last().click();
  await page.keyboard.press('Control+End');
  await barra.getByRole('button', { name: 'Negrito' }).click();
  await atualizar(page, SO_ATUALIZADO);
  const html = await gravado(page, id);
  expect(html).not.toContain('ql-cursor');
  expect(html).not.toContain('﻿');
  expect(html).toBe('<p>Primeira linha.</p><p>Última linha do texto.</p>');
  await editar(page, id);
  await atualizar(page, SO_ATUALIZADO);
  vigia.conferir();
});

test('DOC-14: Times New Roman no parágrafo continua depois de pintar uma palavra e de reabrir', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  const id = await novoDoEditor(page, unico('Fonte composta'), '<p>Parágrafo inteiro em outra fonte.</p>');
  let { area } = await editar(page, id);
  const { barra } = editor(page);
  await area.locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await escolher(barra, 'font', 'times-new-roman');
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await escolher(barra, 'color', '#e60000');
  /** Todo o texto do parágrafo dentro de um trecho em Times New Roman. */
  const todoEmTimes = (a: Locator) =>
    a
      .locator('p')
      .first()
      .evaluate((p) => {
        const textos: Text[] = [];
        const andar = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        for (let n = andar.nextNode(); n; n = andar.nextNode()) textos.push(n as Text);
        return textos.every((t) => t.parentElement?.closest('.ql-font-times-new-roman') !== null);
      });
  expect(await todoEmTimes(area)).toBe(true);
  await atualizar(page, COM_VERSAO);
  ({ area } = await editar(page, id));
  expect(await todoEmTimes(area)).toBe(true);
  await expect(area.locator('span[style*="color"]')).toHaveText('Parágrafo');
  await atualizar(page, SO_ATUALIZADO);
  vigia.conferir();
});

test('DOC-15: barra no POP — "Padrão" nas listas, nomes em português, caixa do link e a primeira linha visível', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  const pop = await comBanco((pool) => idDoDocumento(pool, SEMEADOS.pop));
  const { area, barra } = await editar(page, pop);
  await area.locator('p').first().click();
  await expect.poll(() => rotulo(barra, 'size')).toBe('Padrão');
  expect(await rotulo(barra, 'font')).toBe('Padrão');
  const primeiraOpcao = barra.locator('.ql-picker.ql-size .ql-picker-item').first();
  expect(await primeiraOpcao.getAttribute('data-value')).toBeNull();
  expect(await primeiraOpcao.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"Padrão"');
  for (const nome of ['Negrito', 'Itálico', 'Sublinhado', 'Lista numerada', 'Limpar formatação']) {
    await expect(barra.getByRole('button', { name: nome, exact: true })).toHaveCount(1);
  }
  for (const nome of [
    'Fonte do trecho',
    'Tamanho do trecho',
    'Nível de título',
    'Cor do texto',
    'Cor de fundo',
    'Alinhamento',
  ]) {
    await expect(barra.getByRole('button', { name: nome, exact: true })).toHaveCount(1);
  }
  const antes = (seletor: string) =>
    barra.locator(seletor).evaluate((el) => getComputedStyle(el, '::before').content);
  expect(await antes('.ql-header .ql-picker-item[data-value="1"]')).toBe('"Título 1"');
  expect(await antes('.ql-header .ql-picker-item[data-value="4"]')).toBe('"Título 4"');
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await barra.getByRole('button', { name: 'Link', exact: true }).click();
  const caixa = page.locator('.ql-tooltip.ql-editing');
  await expect(caixa).toBeVisible();
  expect(await caixa.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"Informe o link:"');
  await page.keyboard.press('Escape');
  // A barra não cobre a primeira linha do texto (no alto da folha, D21).
  await area.evaluate((el) => el.scrollTo(0, 0));
  const caixaBarra = await barra.boundingBox();
  const primeira = await area.locator(':scope > *').first().boundingBox();
  expect(caixaBarra && primeira && primeira.y >= caixaBarra.y + caixaBarra.height - 1).toBe(true);
  await page.getByRole('link', { name: 'Cancelar' }).click();
  await expect(page).toHaveURL(/\/app\/documentos\/controlados$/);
  vigia.conferir();
});

test('DOC-16: capa num layout com cabeçalho — modelo do layout com a capa vazia, texto entre cabeçalho e rodapé', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const nomeCapa = unico('Capa institucional com cabeçalho');
  const banco = abrirBanco();
  let capa = 0;
  try {
    const [r] = (await banco.pool.query(
      `INSERT INTO intra_layouts (name, description, kind, page_size, orientation, margin_top, margin_right, margin_bottom,
         margin_left, header_html, footer_html, header_height, footer_height, cover_html, active, is_default)
       VALUES (?, 'Layout fictício do e2e', 'cover', 'A4', 'portrait', 25, 15, 20, 15,
         '<div class="cab-capa-e2e"><strong>Hospital fictício</strong> — {{titulo}}</div>',
         '<div class="rodape-capa-e2e">Rodapé fictício da capa</div>', 20, 10, '<h1>{{titulo}}</h1>', 1, 0)`,
      [nomeCapa],
    )) as unknown as [{ insertId: number }];
    capa = r.insertId;
    await entrar(page, 'docQualidade');
    const titulo = unico('Documento com capa');
    const id = await novoDoEditor(page, titulo, '<p>Corpo fictício do documento.</p>');

    await editar(page, id);
    await page.getByLabel('Capa (opcional)').selectOption({ label: nomeCapa });
    await expect(editor(page, 'Conteúdo da capa').area).toBeVisible();
    await atualizar(page, COM_VERSAO);
    await page.goto(`/app/documentos/${id}/papel`);
    const quadro = page.frameLocator('iframe.papel-quadro');
    const folha = quadro.locator('.sheet-cover');
    await expect(folha.locator('.cover-header')).toContainText('Hospital fictício');
    await expect(folha.locator('.cover-content h1')).toHaveText(titulo);
    await expect(folha.locator('.cover-footer')).toContainText('Rodapé fictício da capa');
    // O título da capa começa abaixo do cabeçalho e o texto termina acima do rodapé (R68).
    const cab = await folha.locator('.cover-header').boundingBox();
    const h1 = await folha.locator('.cover-content h1').boundingBox();
    const rod = await folha.locator('.cover-footer').boundingBox();
    expect(cab && h1 && h1.y >= cab.y + cab.height - 0.5).toBe(true);
    expect(h1 && rod && h1.y + h1.height <= rod.y + 0.5).toBe(true);
    await expect(
      quadro.getByText('Corpo fictício do documento.').filter({ visible: true }).first(),
    ).toBeVisible();

    // "Padrão A4 (retrato)" (sem modelo de capa): vazio, sai sem capa; com texto, a capa com o cabeçalho.
    await editar(page, id);
    await page.getByLabel('Capa (opcional)').selectOption({ label: 'Padrão A4 (retrato)' });
    await atualizar(page, COM_VERSAO);
    await page.goto(`/app/documentos/${id}/papel`);
    await expect(
      quadro.getByText('Corpo fictício do documento.').filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(quadro.locator('.sheet-cover')).toHaveCount(0);
    await editar(page, id);
    await editor(page, 'Conteúdo da capa').area.click();
    await page.keyboard.type('Capa de teste');
    await atualizar(page, COM_VERSAO);
    await page.goto(`/app/documentos/${id}/papel`);
    await expect(quadro.locator('.sheet-cover .cover-content')).toContainText('Capa de teste');
    await expect(quadro.locator('.sheet-cover .cover-header')).toBeAttached();
    vigia.conferir();
  } finally {
    await banco.pool.query('DELETE FROM intra_layouts WHERE id = ?', [capa]);
    await banco.encerrar();
  }
});

test('DOC-17: link longo sem espaço quebra no fim da linha, na tela e na impressão', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  const id = await novoDoEditor(page, unico('Link longo'), '<p>Texto antes do endereço.</p>');
  const { area } = await editar(page, id);
  const url = `https://exemplo.invalid/processo/${'0'.repeat(70)}`;
  await area.locator('p').first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type(url);
  await atualizar(page, COM_VERSAO);
  await page.goto(`/app/documentos/${id}/papel`);
  const quadro = page.frameLocator('iframe.papel-quadro');
  await expect(quadro.getByText('Texto antes do endereço.').filter({ visible: true }).first()).toBeVisible();
  /** Cada parágrafo visível com o endereço cabe na largura (nada sai à direita do texto da folha). */
  const cabeNo = (corpo: Locator) =>
    corpo.evaluate((body) => {
      const ps = [...body.querySelectorAll('p')].filter(
        (p) => p.textContent?.includes('exemplo.invalid') && p.getClientRects().length > 0,
      );
      return (
        ps.length > 0 &&
        ps.every((p) => {
          const caixa = (p.closest('.doc-content') ?? body).getBoundingClientRect();
          return p.scrollWidth <= p.clientWidth + 1 && p.getBoundingClientRect().right <= caixa.right + 1;
        })
      );
    });
  expect(await cabeNo(quadro.locator('body'))).toBe(true);
  // Na impressão: o papel em si (a moldura imprime só o aviso, web-16), com a mídia de impressão.
  await page.goto(`/app/api/documentos/documentos/${id}/papel/pagina`);
  await expect(page.getByText('Texto antes do endereço.').filter({ visible: true }).first()).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  expect(await cabeNo(page.locator('body'))).toBe(true);
  await page.emulateMedia({ media: 'screen' });
  vigia.conferir();
});
