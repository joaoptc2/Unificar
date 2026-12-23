/**
 * Interoperação com o PHP VIVO no mesmo banco (o estrangulamento como vai
 * rodar até a virada): a mesma pessoa, logada nas duas telas, cria um
 * documento num lado, abre e edita no outro, vê o histórico com as versões
 * dos dois e volta ao primeiro; publica num lado e abre a cópia pública do
 * outro; restaura e exclui de um lado e confere do outro.
 *
 * O PHP é o portal de verdade (`php -S`, subido pelo playwright.config.ts),
 * com o Quill do CDN servido do node_modules (apoio/php.ts). Os textos
 * comparados são os das duas telas, lado a lado: qualquer diferença é
 * defeito ou divergência registrada em docs/piloto-intranet.md (§4).
 *
 * Em série: cada teste continua os documentos do anterior.
 */
import { randomBytes } from 'node:crypto';
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import {
  avisosDoPhp,
  editorDoApp,
  editorDoPhp,
  entrarNoPhp,
  linhasDaTabela,
  PHP,
  servirArquivosDoPhp,
} from './apoio/php';
import { chamarApi, entrar, unico, vigiar, type Vigia } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

/**
 * Folga dos prazos dos casos longos (muitas aberturas nos dois editores): os
 * prazos abaixo foram medidos com a máquina livre; numa execução completa com
 * a máquina dividida, o caso dos doze estilos passou dos 90 s. Este arquivo
 * roda sozinho (`SOZINHOS` no playwright.config.ts), mas a máquina pode estar
 * ocupada por outro trabalho.
 */
const FOLGA = 2;

const banco = abrirBanco();
let php: Page;
let app: Page;
let vigia: Vigia;

/** Documentos do teste: A nasce no PHP; B e C no app novo. */
const doc = {
  a: { titulo: unico('Interop nascido no PHP'), id: 0 },
  b: { titulo: unico('Interop nascido no app'), id: 0 },
  c: { titulo: unico('Interop fontes simples'), id: 0 },
};

interface LinhaDoc {
  title: string;
  content_html: string;
  cover_html: string | null;
  layout_id: number | null;
  cover_layout_id: number | null;
  font_family: string | null;
  font_size: string | null;
  status: string;
  is_public: number;
  current_version: number;
  public_token: string;
}

async function linhaDoBanco(id: number): Promise<LinhaDoc> {
  const [linhas] = (await banco.pool.query(
    `SELECT title, content_html, cover_html, layout_id, cover_layout_id, font_family, font_size,
            status, is_public, current_version, public_token
       FROM intra_documents WHERE id = ?`,
    [id],
  )) as unknown as [LinhaDoc[]];
  return linhas[0]!;
}

/** A linha do layout, sem as datas (updated_at é do banco). */
async function layoutDoBanco(id: number): Promise<Record<string, unknown>> {
  const [linhas] = (await banco.pool.query('SELECT * FROM intra_layouts WHERE id = ?', [id])) as unknown as [
    Record<string, unknown>[],
  ];
  const { updated_at: _a, created_at: _c, ...resto } = linhas[0]!;
  return resto;
}

async function versoesDoBanco(id: number): Promise<{ version: number; note: string | null }[]> {
  const [linhas] = (await banco.pool.query(
    'SELECT version, note FROM intra_document_versions WHERE document_id = ? ORDER BY version',
    [id],
  )) as unknown as [{ version: number; note: string | null }[]];
  return linhas;
}

/**
 * A mesma sequência de teclas e botões da barra nos dois editores (o Quill
 * 2.0.3 nos dois lados): negrito, fonte e tamanho pela barra, cor, título,
 * lista numerada e alinhamento. `fonteComposta` usa Times New Roman (nome
 * com espaço, D22); sem ela, só Georgia.
 */
async function digitar(
  page: Page,
  { area, barra }: { area: Locator; barra: Locator },
  fonteComposta: boolean,
) {
  await area.click();
  await page.keyboard.type('Objetivo do procedimento. ');
  await barra.locator('button.ql-bold').click();
  await page.keyboard.type('Leia antes.');
  await barra.locator('button.ql-bold').click();
  await page.keyboard.press('Enter');
  await barra.locator('.ql-picker.ql-font .ql-picker-label').click();
  await barra
    .locator(
      `.ql-picker.ql-font .ql-picker-item[data-value="${fonteComposta ? 'times-new-roman' : 'georgia'}"]`,
    )
    .click();
  await page.keyboard.type('Trecho com fonte própria.');
  await page.keyboard.press('Enter');
  await barra.locator('.ql-picker.ql-size .ql-picker-label').click();
  await barra.locator('.ql-picker.ql-size .ql-picker-item[data-value="14pt"]').click();
  await barra.locator('.ql-picker.ql-color .ql-picker-label').click();
  await barra.locator('.ql-picker.ql-color .ql-picker-item[data-value="#e60000"]').click();
  await page.keyboard.type('Atenção.');
  await page.keyboard.press('Enter');
  await barra.locator('.ql-picker.ql-header .ql-picker-label').click();
  await barra.locator('.ql-picker.ql-header .ql-picker-item[data-value="2"]').click();
  await page.keyboard.type('Etapas');
  await page.keyboard.press('Enter');
  await barra.locator('button.ql-list[value="ordered"]').click();
  await page.keyboard.type('primeira');
  await page.keyboard.press('Enter');
  await page.keyboard.type('segunda');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await barra.locator('.ql-picker.ql-align .ql-picker-label').click();
  await barra.locator('.ql-picker.ql-align .ql-picker-item[data-value="center"]').click();
  await page.keyboard.type('Assinatura');
}

/** Escolhe a capa (o layout semeado, de uso "both") e escreve o conteúdo dela. */
async function escreverCapa(page: Page, select: Locator, area: Locator): Promise<void> {
  await select.selectOption({ label: 'Padrão A4 (retrato)' });
  await area.click();
  await page.keyboard.type('{{titulo}}');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Setor da Qualidade — ');
  await page.keyboard.press('Control+i');
  await page.keyboard.type('{{data}}');
}

/** Salva no PHP e espera o aviso da página de destino. */
async function salvarNoPhp(aviso: string): Promise<void> {
  await php.getByRole('button', { name: 'Salvar documento' }).click();
  await expect(avisosDoPhp(php).filter({ hasText: aviso })).toBeVisible();
}

/** Salva no app novo e espera o aviso e o formulário recarregado. */
async function salvarNoApp(aviso: string): Promise<void> {
  await app.getByRole('button', { name: 'Salvar documento' }).click();
  await expect(app.getByRole('alert').filter({ hasText: aviso })).toBeVisible();
  await expect(app.getByRole('button', { name: 'Salvar documento' })).toBeEnabled();
}

async function historicoNoPhp(id: number): Promise<string[][]> {
  await php.goto(`${PHP}/index.php?m=intranet&page=history&id=${id}`);
  return linhasDaTabela(php.locator('table'), 5);
}

async function historicoNoApp(id: number): Promise<string[][]> {
  await app.goto(`/app/intranet/documentos/${id}/historico`);
  await expect(app.getByRole('heading', { name: /^Histórico — / })).toBeVisible();
  return linhasDaTabela(app.locator('table'), 5);
}

async function linhaDaListaNoPhp(titulo: string): Promise<string[][]> {
  await php.goto(`${PHP}/index.php?m=intranet&page=documents&q=${encodeURIComponent(titulo)}`);
  return linhasDaTabela(php.locator('table'), 5);
}

async function linhaDaListaNoApp(titulo: string): Promise<string[][]> {
  await app.goto(`/app/intranet/documentos?q=${encodeURIComponent(titulo)}`);
  await expect(app.getByRole('row').filter({ hasText: titulo })).toHaveCount(1);
  return linhasDaTabela(app.locator('table'), 5);
}

/**
 * O texto do corpo do papel (a folha contínua, que a impressão usa; na tela
 * o script do papel a esconde e mostra as folhas paginadas).
 */
async function textoDoPapel(raiz: Page | FrameLocator): Promise<string> {
  return raiz
    .locator('.doc-cell > .doc-content')
    .evaluate((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim());
}

/** O papel do app novo (o documento no iframe da visualização). */
async function papelNoApp(id: number, v = 0): Promise<string> {
  await app.goto(`/app/intranet/documentos/${id}/ver${v ? `?v=${v}` : ''}`);
  return textoDoPapel(app.frameLocator('iframe.papel-quadro'));
}

/** O papel do PHP (render.php, page=view). */
async function papelNoPhp(id: number, v = 0): Promise<string> {
  await php.goto(`${PHP}/index.php?m=intranet&page=view&id=${id}${v ? `&v=${v}` : ''}`);
  return textoDoPapel(php);
}

test.beforeAll(async ({ browser }) => {
  const ctxPhp = await browser.newContext();
  await servirArquivosDoPhp(ctxPhp);
  php = await ctxPhp.newPage();
  php.on('dialog', (d) => void d.accept());
  await entrarNoPhp(php);

  const ctxApp = await browser.newContext({ serviceWorkers: 'block' });
  await servirArquivosDoPhp(ctxApp);
  vigia = vigiar(ctxApp);
  app = await ctxApp.newPage();
  app.on('dialog', (d) => void d.accept());
  await entrar(app, 'admin');
});

test.afterAll(async () => {
  await php.context().close();
  await app.context().close();
  await banco.encerrar();
});

test('a mesma digitação nos dois editores grava o mesmo HTML', async () => {
  // A — no PHP.
  await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
  await php.locator('input[name="title"]').fill(doc.a.titulo);
  await php.locator('#fontSelect').selectOption('Georgia');
  await php.locator('#sizeSelect').selectOption('12pt');
  await digitar(php, editorDoPhp(php), true);
  await escreverCapa(php, php.locator('#coverLayoutSelect'), php.locator('#coverEditor .ql-editor'));
  await php.locator('select[name="status"]').selectOption('published');
  await php.locator('#isPub').check();
  await php.locator('input[name="note"]').fill('criado no PHP');
  await salvarNoPhp('Documento criado (v1).');
  doc.a.id = Number(new URL(php.url()).searchParams.get('id'));
  expect(doc.a.id).toBeGreaterThan(0);

  // B — a mesma coisa no app novo.
  await app.goto('/app/intranet/editor');
  await app.getByLabel('Título *').fill(doc.b.titulo);
  await app.getByLabel('Fonte do texto').selectOption('Georgia');
  await app.getByLabel('Tamanho', { exact: true }).selectOption('12pt');
  await digitar(app, editorDoApp(app), true);
  await escreverCapa(
    app,
    app.getByLabel('Capa (opcional)'),
    app.getByRole('textbox', { name: 'Conteúdo da capa' }),
  );
  await app.getByLabel('Status', { exact: true }).selectOption('published');
  await app.getByLabel('Cópia pública (link sem login)').check();
  await app.getByLabel('O que mudou nesta edição? (opcional)').fill('criado no app novo');
  await salvarNoApp('Documento criado (v1).');
  doc.b.id = Number(app.url().split('/').pop());

  const a = await linhaDoBanco(doc.a.id);
  const b = await linhaDoBanco(doc.b.id);
  expect(a.content_html).toContain('ql-font-times-new-roman');
  expect(a.content_html).toContain('<strong>Leia antes.</strong>');
  expect(a.cover_html).toBe('<p>{{titulo}}</p><p>Setor da Qualidade — <em>{{data}}</em></p>');
  expect(a.cover_layout_id).toBe(a.layout_id);
  // O mesmo HTML, byte a byte, e os mesmos campos.
  expect(b.content_html).toBe(a.content_html);
  const campos = (l: LinhaDoc) => ({
    cover_html: l.cover_html,
    layout_id: l.layout_id,
    cover_layout_id: l.cover_layout_id,
    font_family: l.font_family,
    font_size: l.font_size,
    status: l.status,
    is_public: l.is_public,
    current_version: l.current_version,
  });
  expect(campos(b)).toEqual(campos(a));
  expect(a.public_token).toMatch(/^[a-f0-9]{32}$/);
  expect(b.public_token).toMatch(/^[a-f0-9]{32}$/);

  // C — no app novo, só com fontes de uma palavra (a volta pelo Quill do PHP
  // sem depender do complemento do D22).
  await app.goto('/app/intranet/editor');
  await app.getByLabel('Título *').fill(doc.c.titulo);
  await digitar(app, editorDoApp(app), false);
  await escreverCapa(
    app,
    app.getByLabel('Capa (opcional)'),
    app.getByRole('textbox', { name: 'Conteúdo da capa' }),
  );
  await app.getByLabel('O que mudou nesta edição? (opcional)').fill('criado no app novo');
  await salvarNoApp('Documento criado (v1).');
  doc.c.id = Number(app.url().split('/').pop());
  vigia.conferir();
});

test('nascido no PHP: aberto e editado no app novo; histórico com os dois; de volta no PHP', async () => {
  const { id, titulo } = doc.a;
  await app.goto(`/app/intranet/editor/${id}`);
  await expect(app.getByRole('heading', { name: /Editar documento\s+v1/ })).toBeVisible();
  await expect(app.getByLabel('Título *')).toHaveValue(titulo);
  await expect(app.getByLabel('Fonte do texto')).toHaveValue('Georgia');
  await expect(app.getByLabel('Status', { exact: true })).toHaveValue('published');
  await expect(app.getByLabel('Cópia pública (link sem login)')).toBeChecked();
  const { area } = editorDoApp(app);
  await expect(area.locator('strong')).toHaveText('Leia antes.');
  await expect(area.locator('.ql-font-times-new-roman')).toHaveText('Trecho com fonte própria.');
  await expect(area.locator('span[style*="color"]')).toHaveText('Atenção.');
  await expect(app.getByRole('textbox', { name: 'Conteúdo da capa' }).locator('em')).toHaveText('{{data}}');
  // O HTML do Quill do PHP volta igual do Quill do app novo: sem versão nova.
  await salvarNoApp('Documento salvo (sem alterações de conteúdo).');
  expect((await linhaDoBanco(id)).current_version).toBe(1);

  await area.click();
  await app.keyboard.press('Control+End');
  await app.keyboard.press('Enter');
  await app.keyboard.type('Linha escrita no app novo.');
  await app.getByLabel('O que mudou nesta edição? (opcional)').fill('editado no app novo');
  await salvarNoApp('Documento salvo — versão v2 registrada.');

  // O histórico das duas telas: as mesmas linhas, com a versão de cada lado.
  const noApp = await historicoNoApp(id);
  expect(noApp).toHaveLength(2);
  expect(noApp[0]![0]).toBe('v2 atual');
  expect(noApp[0]![1]).toBe(`${titulo} editado no app novo`);
  expect(noApp[1]![1]).toBe(`${titulo} criado no PHP`);
  expect(noApp[0]![3]).toBe('Administrador');
  expect(await historicoNoPhp(id)).toEqual(noApp);

  // De volta no PHP: o editor e o papel com a edição do app novo.
  await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${id}`);
  await expect(php.locator('h1')).toContainText('v2');
  await expect(editorDoPhp(php).area).toContainText('Linha escrita no app novo.');
  expect(await papelNoPhp(id)).toContain('Linha escrita no app novo.');
  expect(await papelNoPhp(id, 1)).not.toContain('Linha escrita no app novo.');
  expect(await papelNoApp(id)).toBe(await papelNoPhp(id));
  expect(await papelNoApp(id, 1)).toBe(await papelNoPhp(id, 1));

  // A linha da lista é a mesma nas duas telas.
  expect(await linhaDaListaNoPhp(titulo)).toEqual(await linhaDaListaNoApp(titulo));
  vigia.conferir();
});

test('nascido no app novo: aberto e editado no PHP; histórico com os dois; de volta no app novo', async () => {
  const { id, titulo } = doc.c;
  await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${id}`);
  await expect(php.locator('input[name="title"]')).toHaveValue(titulo);
  await expect(php.locator('#fontSelect')).toHaveValue('Arial');
  const { area } = editorDoPhp(php);
  await expect(area.locator('strong')).toHaveText('Leia antes.');
  await expect(area.locator('.ql-font-georgia')).toHaveText('Trecho com fonte própria.');
  await expect(php.locator('#coverBox')).toBeVisible();
  await expect(php.locator('#coverEditor .ql-editor em')).toHaveText('{{data}}');
  await expect(area.locator('span[style*="color"]')).toHaveText('Atenção.');
  // O HTML do Quill do app novo volta igual do Quill do PHP: sem versão nova.
  await salvarNoPhp('Documento salvo (sem alterações de conteúdo).');
  expect((await linhaDoBanco(id)).current_version).toBe(1);

  await editorDoPhp(php).area.click();
  await php.keyboard.press('Control+End');
  await php.keyboard.press('Enter');
  await php.keyboard.type('Linha escrita no PHP.');
  await php.locator('input[name="note"]').fill('editado no PHP');
  await salvarNoPhp('Documento salvo — versão v2 registrada.');

  const noPhp = await historicoNoPhp(id);
  expect(noPhp.map((l) => l[1])).toEqual([`${titulo} editado no PHP`, `${titulo} criado no app novo`]);
  expect(await historicoNoApp(id)).toEqual(noPhp);

  await app.goto(`/app/intranet/editor/${id}`);
  await expect(app.getByRole('heading', { name: /Editar documento\s+v2/ })).toBeVisible();
  await expect(editorDoApp(app).area).toContainText('Linha escrita no PHP.');
  await salvarNoApp('Documento salvo (sem alterações de conteúdo).');
  expect((await linhaDoBanco(id)).current_version).toBe(2);
  expect(await papelNoApp(id)).toBe(await papelNoPhp(id));
  expect(await linhaDaListaNoApp(titulo)).toEqual(await linhaDaListaNoPhp(titulo));
  vigia.conferir();
});

test('D22 e D21 corrigidos nos dois: a fonte de nome composto continua ao reabrir e a barra fica no alto da folha', async () => {
  const { id } = doc.b;
  const antes = await linhaDoBanco(id);
  // No app novo, reabrir e salvar não muda nada (já conferido com o A).
  await app.goto(`/app/intranet/editor/${id}`);
  await salvarNoApp('Documento salvo (sem alterações de conteúdo).');
  expect((await linhaDoBanco(id)).content_html).toBe(antes.content_html);
  // No PHP, o Quill descartava a classe ql-font-times-new-roman ao abrir, e
  // salvar sem mexer gravava uma versão sem ela. Desde 08/12/2026 o
  // doc-editor.js tem o mesmo complemento da conversão que o app novo.
  await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${id}`);
  await expect(editorDoPhp(php).area.locator('.ql-font-times-new-roman')).toHaveText(
    'Trecho com fonte própria.',
  );
  // D21, também corrigido no PHP: a barra do editor fica no alto da folha
  // (antes descia a altura do topo do portal e cobria a primeira linha).
  await expect(editorDoPhp(php).barra).toHaveCSS('top', '0px');
  await expect(editorDoApp(app).barra).toHaveCSS('top', '0px');
  await salvarNoPhp('Documento salvo (sem alterações de conteúdo).');
  const depois = await linhaDoBanco(id);
  expect(depois.content_html).toBe(antes.content_html);
  expect(depois.current_version).toBe(antes.current_version);
});

test('publicar num lado e abrir a cópia pública do outro; despublicar fecha as duas', async ({ browser }) => {
  const { id, titulo } = doc.c;
  // Publica no app novo.
  await app.goto(`/app/intranet/editor/${id}`);
  await app.getByLabel('Status', { exact: true }).selectOption('published');
  await app.getByLabel('Cópia pública (link sem login)').check();
  await salvarNoApp('Documento salvo (sem alterações de conteúdo).');
  const token = (await linhaDoBanco(id)).public_token;
  await expect(app.getByLabel('Link da cópia pública')).toHaveValue(
    new RegExp(`/app/publico/intranet/documento\\?token=${token}$`),
  );
  // O PHP mostra o link antigo do mesmo token (R57).
  await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${id}`);
  await expect(php.locator('#pubLink')).toHaveValue(`${PHP}/index.php?m=intranet&page=public&token=${token}`);

  const anonimo = await browser.newContext({ serviceWorkers: 'block' });
  await servirArquivosDoPhp(anonimo);
  const vigiaAnonimo = vigiar(anonimo);
  const p = await anonimo.newPage();
  const abrirNoPhp = async () => {
    const r = await p.goto(`${PHP}/index.php?m=intranet&page=public&token=${token}`);
    return r!.status();
  };
  const abrirNoApp = async () => {
    await p.goto(`/app/publico/intranet/documento?token=${token}`);
  };
  const quadro = p.frameLocator('iframe.papel-quadro');

  // Publicado no app novo → a cópia do PHP abre, sem sessão.
  expect(await abrirNoPhp()).toBe(200);
  await expect(p.locator('.intra-toolbar strong')).toHaveText(titulo);
  const textoPhp = await textoDoPapel(p);
  expect(textoPhp).toContain('Linha escrita no PHP.');
  await abrirNoApp();
  await expect(p.locator('.intra-toolbar strong')).toHaveText(titulo);
  expect(await textoDoPapel(quadro)).toBe(textoPhp);

  // Despublica no PHP (desmarca a cópia pública) → as duas fecham.
  await php.locator('#isPub').uncheck();
  await salvarNoPhp('Documento salvo (sem alterações de conteúdo).');
  expect(await abrirNoPhp()).toBe(404);
  await expect(p.getByText('Documento não disponível')).toBeVisible();
  vigiaAnonimo.permitir(/404/);
  await abrirNoApp();
  await expect(p.getByRole('heading', { name: 'Documento não disponível' })).toBeVisible();
  await expect(p.getByText('O link é inválido ou o documento não está mais público.')).toBeVisible();

  // Publica de novo no PHP → o MESMO link do app novo volta a abrir.
  await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${id}`);
  await php.locator('#isPub').check();
  await salvarNoPhp('Documento salvo (sem alterações de conteúdo).');
  expect((await linhaDoBanco(id)).public_token).toBe(token);
  await abrirNoApp();
  expect(await textoDoPapel(quadro)).toContain('Linha escrita no PHP.');
  expect(await abrirNoPhp()).toBe(200);

  // Rascunho no app novo (status) → as duas fecham de novo.
  await app.goto(`/app/intranet/editor/${id}`);
  await app.getByLabel('Status', { exact: true }).selectOption('draft');
  await salvarNoApp('Documento salvo (sem alterações de conteúdo).');
  expect(await abrirNoPhp()).toBe(404);
  await abrirNoApp();
  await expect(p.getByRole('heading', { name: 'Documento não disponível' })).toBeVisible();
  vigiaAnonimo.conferir();
  await anonimo.close();
  vigia.conferir();
});

test('restaurar num lado e ver no outro', async () => {
  const { id, titulo } = doc.a;
  // No PHP: restaura a v1 (a do PHP) → v3.
  await php.goto(`${PHP}/index.php?m=intranet&page=history&id=${id}`);
  await php.locator('tr', { hasText: 'v1' }).getByTitle('Restaurar').click();
  await expect(avisosDoPhp(php).filter({ hasText: 'Versão v1 restaurada como v3.' })).toBeVisible();
  const noApp = await historicoNoApp(id);
  expect(noApp[0]).toEqual([
    'v3 atual',
    `${titulo} Restauração da versão v1`,
    expect.any(String),
    'Administrador',
    expect.any(String),
  ]);
  expect(await papelNoApp(id)).not.toContain('Linha escrita no app novo.');

  // No app novo: restaura a v2 (a do app novo) → v4.
  await historicoNoApp(id);
  await app.getByRole('button', { name: 'Restaurar a versão v2' }).click();
  await expect(app.getByRole('alert').filter({ hasText: 'Versão v2 restaurada como v4.' })).toBeVisible();
  expect(await historicoNoPhp(id)).toEqual(await historicoNoApp(id));
  expect(await papelNoPhp(id)).toContain('Linha escrita no app novo.');
  expect((await versoesDoBanco(id)).map((v) => v.note)).toEqual([
    'criado no PHP',
    'editado no app novo',
    'Restauração da versão v1',
    'Restauração da versão v2',
  ]);
  vigia.conferir();
});

test('excluir no app novo: some do PHP, e o link antigo fecha', async () => {
  const { id, titulo } = doc.c;
  const token = (await linhaDoBanco(id)).public_token;
  await app.goto(`/app/intranet/documentos?q=${encodeURIComponent(titulo)}`);
  await app.getByRole('row').filter({ hasText: titulo }).getByRole('button', { name: 'Excluir' }).click();
  await expect(app.getByRole('alert').filter({ hasText: 'Documento excluído.' })).toBeVisible();
  await php.goto(`${PHP}/index.php?m=intranet&page=documents&q=${encodeURIComponent(titulo)}`);
  await expect(php.getByText('Nenhum documento. Crie o primeiro em "Novo documento".')).toBeVisible();
  await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${id}`);
  await expect(avisosDoPhp(php).filter({ hasText: 'Documento não encontrado.' })).toBeVisible();
  const r = await php.request.get(`${PHP}/index.php?m=intranet&page=public&token=${token}`);
  expect(r.status()).toBe(404);
  expect(await versoesDoBanco(id)).toEqual([]);
  vigia.conferir();
});

test('layout: gravado de um lado, aberto e salvo sem mexer do outro, a linha não muda', async () => {
  const CABECALHO =
    '<div style="display:flex;justify-content:space-between;border-bottom:1px solid #0d5c8f;">' +
    '<strong>{{org}}</strong><span style="font-size:9pt;">{{titulo}} — v{{versao}}</span></div>';
  // No PHP (Administração › Layouts de documentos), sem imagens: o PHP
  // gravaria o arquivo no uploads/ do repositório.
  const nomePhp = unico('Interop layout PHP');
  await php.goto(`${PHP}/index.php?m=admin&a=layout_form`);
  await php.locator('input[name="name"]').fill(nomePhp);
  await php.locator('input[name="description"]').fill('Gravado pela tela antiga');
  await php.locator('select[name="kind"]').selectOption('page');
  await php.locator('select[name="page_size"]').selectOption('A5');
  await php.locator('select[name="orientation"]').selectOption('landscape');
  await php.locator('input[name="margin_top"]').fill('10');
  await php.locator('input[name="margin_left"]').fill('18');
  await php.locator('input[name="fonts[]"][value="Verdana"]').uncheck();
  await php.locator('input[name="fonts[]"][value="Tahoma"]').uncheck();
  await php.locator('input[name="fonts_extra"]').fill('Minha Fonte, Outra-Fonte');
  await php.locator('input[name="font_sizes[]"][value="9pt"]').uncheck();
  await php.locator('select[name="default_font"]').selectOption('Georgia');
  await php.locator('select[name="default_font_size"]').selectOption('14pt');
  await php.locator('input[name="header_height"]').fill('15');
  await php.locator('textarea[name="header_html"]').fill(CABECALHO);
  await php.locator('textarea[name="footer_html"]').fill('<p>{{autor}} · {{data}}</p>');
  await php.locator('textarea[name="cover_html"]').fill('<h1>{{titulo}}</h1>');
  await php.locator('textarea[name="custom_css"]').fill('.doc-content > p { margin: 0 0 4px; }');
  await php.getByRole('button', { name: 'Salvar layout' }).click();
  await expect(avisosDoPhp(php).filter({ hasText: 'Layout salvo.' })).toBeVisible();
  const idPhp = Number(new URL(php.url()).searchParams.get('id'));
  const gravadoPhp = await layoutDoBanco(idPhp);
  expect(gravadoPhp.fonts).toContain('Minha Fonte');
  expect(gravadoPhp.font_sizes).not.toContain('"9pt"');

  // Aberto no app novo e salvo sem mexer: a mesma linha.
  await app.goto(`/app/admin/layouts/${idPhp}`);
  await expect(app.locator('#lay-nome')).toHaveValue(nomePhp);
  await expect(app.locator('#lay-fontes-extras')).toHaveValue('Minha Fonte, Outra-Fonte');
  await app.getByRole('button', { name: 'Salvar layout' }).click();
  await expect(app.getByRole('alert').filter({ hasText: 'Layout salvo.' })).toBeVisible();
  expect(await layoutDoBanco(idPhp)).toEqual(gravadoPhp);

  // No app novo, com outras escolhas; aberto no PHP e salvo sem mexer: a mesma linha.
  const nomeApp = unico('Interop layout app');
  await app.goto('/app/admin/layouts/novo');
  await app.locator('#lay-nome').fill(nomeApp);
  await app.locator('#lay-uso').selectOption('both');
  await app.locator('#lay-tamanho').selectOption('Letter');
  await app.locator('#lay-margemDireita').fill('22');
  await app.getByLabel('Courier New', { exact: true }).uncheck();
  await app.locator('#lay-fontes-extras').fill('Fonte Própria');
  await app.locator('#lay-fonte-padrao').selectOption('Times New Roman');
  await app.locator('#lay-cabecalho').fill(CABECALHO);
  await app.locator('#lay-altura-rodape').fill('9');
  await app.locator('#lay-rodape').fill('<p style="text-align:right;">{{data}}</p>');
  await app.getByRole('button', { name: 'Salvar layout' }).click();
  await expect(app.getByRole('alert').filter({ hasText: 'Layout salvo.' })).toBeVisible();
  await expect(app).toHaveURL(/\/app\/admin\/layouts\/\d+$/);
  const idApp = Number(app.url().split('/').pop());
  const gravadoApp = await layoutDoBanco(idApp);
  await php.goto(`${PHP}/index.php?m=admin&a=layout_form&id=${idApp}`);
  await expect(php.locator('input[name="name"]')).toHaveValue(nomeApp);
  await php.getByRole('button', { name: 'Salvar layout' }).click();
  await expect(avisosDoPhp(php).filter({ hasText: 'Layout salvo.' })).toBeVisible();
  expect(await layoutDoBanco(idApp)).toEqual(gravadoApp);

  // O layout do PHP no editor dos dois lados: as mesmas listas de fontes e
  // tamanhos, e a escolha mantida ao trocar quando está na lista nova (R23).
  const opcoes = (l: Locator) => l.locator('option').evaluateAll((os) => os.map((o) => o.textContent));
  await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
  await php.locator('#layoutSelect').selectOption({ label: `${nomePhp} — A5 paisagem` });
  await app.goto('/app/intranet/editor');
  await app
    .getByLabel('Layout de página (papel timbrado)')
    .selectOption({ label: `${nomePhp} — A5 paisagem` });
  const fontesApp = await opcoes(app.getByLabel('Fonte do texto'));
  expect(fontesApp).toContain('Minha Fonte');
  expect(fontesApp).not.toContain('Verdana');
  expect(fontesApp).toEqual(await opcoes(php.locator('#fontSelect')));
  expect(await opcoes(app.getByLabel('Tamanho', { exact: true }))).toEqual(
    await opcoes(php.locator('#sizeSelect')),
  );
  await expect(app.getByLabel('Fonte do texto')).toHaveValue(await php.locator('#fontSelect').inputValue());
  await expect(app.getByLabel('Tamanho', { exact: true })).toHaveValue(
    await php.locator('#sizeSelect').inputValue(),
  );
  vigia.conferir();
});

/**
 * O que o Word, o Google Docs e as páginas da web mandam ao colar: a
 * formatação vem escrita como estilo (font-weight, text-align, text-indent,
 * color...). No app novo, a CSP impedia o Quill de ler esse estilo e o colar
 * perdia negrito, itálico, sublinhado, tachado, alinhamento e recuo (achado
 * da etapa Integrar; correção em componentes/editor/quill.ts).
 */
const COLAR: Record<string, string> = {
  'Google Docs':
    '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b3c">' +
    '<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;text-align:center;">' +
    '<span style="font-size:11pt;font-family:Arial,sans-serif;color:#ff0000;background-color:transparent;' +
    'font-weight:700;font-style:italic;text-decoration:underline;">Título colado do Docs</span></p>' +
    '<p dir="ltr" style="text-align:right;"><span style="font-weight:400;text-decoration:line-through;">riscado</span></p></b>',
  Word:
    "<p class=MsoNormal style='text-align:center'><b><span style='font-size:14.0pt;color:red'>Título do Word</span></b></p>" +
    "<p class=MsoNormal style='text-indent:35.4pt'><span style='font-weight:bold'>negrito por estilo</span> " +
    "<i>itálico</i> <span style='background:yellow'>marcado</span></p>",
  'página da web':
    '<p style="text-align: right"><span style="font-weight: bold; text-decoration: line-through">x</span> ' +
    '<span style="font-style: italic">y</span> <span style="font-weight: 600">semi</span> ' +
    '<span style="font-weight: bolder">mais</span></p><p style="direction: rtl; text-align: justify">rtl</p>' +
    '<table><tr><td style="font-weight:bold">a</td><td style="text-align:center">b</td></tr></table>',
  'cores e classes':
    '<p><span style="color: rgb(0, 128, 0); background-color: #ffff00">cor e fundo</span> ' +
    '<span style="background-color: #ccffcc; color: blue">fundo e cor</span> ' +
    '<strong class="ql-size-14pt" style="background-color: yellow; color: rgb(0,0,255)">s</strong></p>',
};

/** Cola `html` no editor como o navegador faria (evento paste com text/html) e devolve o HTML do Quill. */
async function colar(page: Page, area: Locator, html: string): Promise<string> {
  await area.click();
  await area.evaluate((el, h) => {
    const dados = new DataTransfer();
    dados.setData('text/html', h);
    dados.setData('text/plain', el.textContent ?? '');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dados, bubbles: true, cancelable: true }));
  }, html);
  // O Quill aplica o colado no mesmo evento; o innerHTML já é o que o formulário gravaria.
  return area.evaluate((el) => el.innerHTML);
}

test('colar do Word, do Google Docs e de uma página: os dois editores gravam o mesmo HTML', async () => {
  for (const [origem, html] of Object.entries(COLAR)) {
    await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
    const noPhp = await colar(php, editorDoPhp(php).area, html);
    await app.goto('/app/intranet/editor');
    const noApp = await colar(app, editorDoApp(app).area, html);
    expect(noApp, origem).toBe(noPhp);
  }
  // A formatação chegou de fato (o PHP é o gabarito, mas não pode ser só "vazio igual a vazio").
  // Cor e fundo na ordem do colado (R31, desde 09/12/2026; antes o Quill as invertia).
  await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
  expect(await colar(php, editorDoPhp(php).area, COLAR['Google Docs']!)).toContain(
    '<p class="ql-align-center"><strong style="color: rgb(255, 0, 0); background-color: transparent;"><em><u>',
  );

  // E gravado pelos dois lados: o mesmo content_html.
  const titulos = { php: unico('Interop colado no PHP'), app: unico('Interop colado no app') };
  await php.locator('input[name="title"]').fill(titulos.php);
  await salvarNoPhp('Documento criado (v1).');
  const idPhp = Number(new URL(php.url()).searchParams.get('id'));
  await app.goto('/app/intranet/editor');
  await app.getByLabel('Título *').fill(titulos.app);
  await colar(app, editorDoApp(app).area, COLAR['Google Docs']!);
  await salvarNoApp('Documento criado (v1).');
  const idApp = Number(app.url().split('/').pop());
  expect((await linhaDoBanco(idApp)).content_html).toBe((await linhaDoBanco(idPhp)).content_html);
  vigia.conferir();
});

/** O id do layout padrão semeado (o mesmo nos dois lados). */
async function layoutPadrao(): Promise<number> {
  const [[padrao]] = (await banco.pool.query(
    'SELECT id FROM intra_layouts WHERE is_default = 1 AND active = 1 ORDER BY id LIMIT 1',
  )) as unknown as [[{ id: number }]];
  return padrao.id;
}

/**
 * Cria pela API um documento com este conteúdo e confere que o sanitizador o
 * gravou como veio. A fonte e o tamanho são os que o formulário de um
 * documento novo traz (os do layout padrão): sem eles, o primeiro salvar
 * gravaria a fonte do formulário e criaria uma versão que nada tem a ver com
 * o conteúdo (R31 conta font_family e font_size).
 */
async function criarComConteudo(titulo: string, html: string): Promise<number> {
  await app.goto('/app/intranet/editor');
  const fonte = await app.getByLabel('Fonte do texto').inputValue();
  const tamanho = await app.getByLabel('Tamanho', { exact: true }).inputValue();
  const r = await chamarApi(app, 'POST', '/intranet/documentos', {
    titulo: unico(titulo),
    conteudoHtml: html,
    layoutId: await layoutPadrao(),
    fonte,
    tamanho,
  });
  expect(r.status, titulo).toBe(200);
  const { id } = r.json as { id: number };
  const linha = await linhaDoBanco(id);
  expect(linha.content_html, titulo).toBe(html);
  expect([linha.font_family, linha.font_size], titulo).toEqual([fonte, tamanho]);
  return id;
}

/** O HTML que o editor de cada lado monta ao abrir o documento (o que o formulário gravaria). */
async function abertoNoPhp(id: number): Promise<string> {
  await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${id}`);
  return editorDoPhp(php).area.evaluate((el) => el.innerHTML);
}
async function abertoNoApp(id: number): Promise<string> {
  await app.goto(`/app/intranet/editor/${id}`);
  await expect(editorDoApp(app).area).toContainText(/\S/);
  return editorDoApp(app).area.evaluate((el) => el.innerHTML);
}

/**
 * Abre e salva sem mexer, `vezes` seguidas em cada lado (PHP, app, PHP,
 * app...): nenhuma versão nova e o conteúdo gravado igual, byte a byte.
 */
async function abrirESalvarSemMexer(id: number, vezes: number, rotulo: string): Promise<void> {
  const antes = await linhaDoBanco(id);
  for (let i = 1; i <= vezes; i++) {
    expect(await abertoNoPhp(id), `${rotulo}: ${i}ª abertura no PHP`).toBe(antes.content_html);
    await salvarNoPhp('Documento salvo (sem alterações de conteúdo).');
    expect(await abertoNoApp(id), `${rotulo}: ${i}ª abertura no app novo`).toBe(antes.content_html);
    await salvarNoApp('Documento salvo (sem alterações de conteúdo).');
  }
  const depois = await linhaDoBanco(id);
  expect(depois.content_html, rotulo).toBe(antes.content_html);
  expect(depois.current_version, rotulo).toBe(antes.current_version);
  expect(await versoesDoBanco(id), rotulo).toHaveLength(antes.current_version);
}

test('reabrir conteúdo com formatação escrita como estilo: o mesmo HTML nos dois editores, sem versão nova', async () => {
  // Doze casos, cada um aberto e salvo várias vezes nos dois lados.
  test.setTimeout(90_000 * FOLGA);
  // Conteúdo que o sanitizador aceita com estilo e classes. `editor`: já é o
  // HTML na forma que a abertura monta e que os editores gravam (cor, fundo,
  // fonte, tamanho, alinhamento e recuo na ordem em que foram escolhidos; o
  // `class` antes do `style` no mesmo elemento) — abrir e salvar sem mexer
  // não pode criar versão em nenhum dos lados. Os demais vêm de outra tela,
  // de um colar antigo ou de um salvar pela barra de antes desta versão
  // (formatação escrita só como estilo, ou o `style` antes do `class`, que a
  // barra gravava quando a cor vinha antes da fonte ou do tamanho num pedaço
  // do trecho): a primeira abertura os converte para a forma do editor (o
  // mesmo HTML nos dois; no Chromium, o `class` volta antes do `style`) e,
  // dali em diante, também não há versão nova. Desde a verificação de
  // 09/12/2026 o salvar grava a forma da abertura (htmlToSave/htmlParaGravar),
  // e a barra não grava mais o `style` antes do `class` (teste "formatado
  // pela barra em ordens comuns", abaixo).
  const casos: Record<string, { html: string; editor: boolean }> = {
    'fundo e cor': {
      html: '<p><span style="background-color: rgb(255, 255, 0); color: rgb(230, 0, 0);">marcado</span></p>',
      editor: true,
    },
    'cor e fundo': {
      html: '<p><span style="color: rgb(230, 0, 0); background-color: rgb(255, 255, 0);">marcado</span></p>',
      editor: true,
    },
    'fonte e tamanho': {
      html: '<p><span class="ql-font-georgia ql-size-14pt">fonte</span></p>',
      editor: true,
    },
    'tamanho e fonte': {
      html: '<p><span class="ql-size-14pt ql-font-georgia">fonte</span></p>',
      editor: true,
    },
    'fonte composta, tamanho, fundo e cor': {
      html:
        '<p><span class="ql-font-times-new-roman ql-size-14pt" ' +
        'style="background-color: rgb(255, 255, 0); color: rgb(230, 0, 0);">tudo</span></p>',
      editor: true,
    },
    'negrito com fundo transparente e cor (o colar do Google Docs até 09/12/2026)': {
      html: '<p><strong style="background-color: transparent; color: rgb(255, 0, 0);">colado</strong></p>',
      editor: true,
    },
    'recuo e centro': { html: '<p class="ql-indent-1 ql-align-center">recuo</p>', editor: true },
    'centro e recuo': { html: '<p class="ql-align-center ql-indent-1">recuo</p>', editor: true },
    'alinhamento e negrito': {
      html: '<p style="text-align: center; font-weight: bold;">centralizado</p>',
      editor: false,
    },
    'itálico e sublinhado': {
      html: '<p><span style="font-style: italic; text-decoration: underline;">ênfase</span></p>',
      editor: false,
    },
    'estilo antes da classe (cor e depois fonte e tamanho)': {
      html: '<p><span style="color: rgb(230, 0, 0);" class="ql-font-georgia ql-size-14pt">fonte</span></p>',
      editor: false,
    },
    'cor no texto todo e tamanho na 1ª palavra (o que a barra gravava até esta versão)': {
      html:
        '<p><span style="color: rgb(230, 0, 0);" class="ql-size-14pt">Aviso</span>' +
        '<span style="color: rgb(230, 0, 0);"> importante</span></p>',
      editor: false,
    },
  };
  // A forma da abertura dos casos com o `style` antes do `class`: o mesmo
  // conteúdo, com o `class` primeiro.
  const convertidos: Record<string, string> = {
    'alinhamento e negrito': '<p class="ql-align-center"><strong>centralizado</strong></p>',
    'estilo antes da classe (cor e depois fonte e tamanho)':
      '<p><span class="ql-font-georgia ql-size-14pt" style="color: rgb(230, 0, 0);">fonte</span></p>',
    'cor no texto todo e tamanho na 1ª palavra (o que a barra gravava até esta versão)':
      '<p><span class="ql-size-14pt" style="color: rgb(230, 0, 0);">Aviso</span>' +
      '<span style="color: rgb(230, 0, 0);"> importante</span></p>',
  };
  for (const [caso, { html, editor }] of Object.entries(casos)) {
    const id = await criarComConteudo(`Interop estilo ${caso}`, html);
    const noPhp = await abertoNoPhp(id);
    const noApp = await abertoNoApp(id);
    expect(noApp, caso).toBe(noPhp);
    if (convertidos[caso] !== undefined) expect(noApp, caso).toBe(convertidos[caso]);
    if (editor) {
      // R31 corrigido nos dois em 09/12/2026: até ali o Quill invertia a
      // ordem (de cor e fundo, de fonte e tamanho, de alinhamento e recuo) a
      // cada abertura, e salvar sem mexer gravava uma versão nos dois lados.
      expect(noPhp, caso).toBe(html);
      await salvarNoApp('Documento salvo (sem alterações de conteúdo).');
      await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${id}`);
      await salvarNoPhp('Documento salvo (sem alterações de conteúdo).');
      expect((await linhaDoBanco(id)).current_version, caso).toBe(1);
    } else {
      expect(noPhp, caso).not.toBe(html);
      await salvarNoApp('Documento salvo — versão v2 registrada.');
      expect((await linhaDoBanco(id)).content_html, caso).toBe(noApp);
      await abrirESalvarSemMexer(id, 1, caso);
    }
    expect((await linhaDoBanco(id)).content_html, caso).toBe(editor ? html : noApp);
  }
  vigia.conferir();
});

test('R31: abrir e salvar sem mexer três vezes seguidas em cada lado não cria versão (as duas ordens)', async () => {
  // O mesmo trecho gravado nas duas ordens em que os editores antigos o
  // deixavam (cada abertura invertia): as duas continuam estáveis.
  const ordens = {
    'fundo antes da cor':
      '<p><span class="ql-size-14pt ql-font-georgia" style="background-color: rgb(255, 255, 0); color: rgb(230, 0, 0);">' +
      'Atenção</span> texto <strong style="background-color: transparent; color: rgb(0, 102, 204);">colado</strong></p>' +
      '<p class="ql-indent-1 ql-align-center">recuo e centro</p>',
    'cor antes do fundo':
      '<p><span class="ql-font-georgia ql-size-14pt" style="color: rgb(230, 0, 0); background-color: rgb(255, 255, 0);">' +
      'Atenção</span> texto <strong style="color: rgb(0, 102, 204); background-color: transparent;">colado</strong></p>' +
      '<p class="ql-align-center ql-indent-1">centro e recuo</p>',
  };
  for (const [ordem, html] of Object.entries(ordens)) {
    const id = await criarComConteudo(`Interop três aberturas ${ordem}`, html);
    await abrirESalvarSemMexer(id, 3, ordem);
    expect((await linhaDoBanco(id)).content_html).toBe(html);
    expect((await historicoNoPhp(id)).map((l) => l[0])).toEqual(['v1 atual']);
  }
  vigia.conferir();
});

test('R31: o colar do Google Docs (fundo transparente em todo trecho colorido) grava o mesmo HTML nos dois e reabre sem versão', async () => {
  const docs =
    '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-9f8e7d">' +
    '<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;">' +
    '<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;">' +
    'Texto comum, </span>' +
    '<span style="font-size:11pt;font-family:Arial,sans-serif;color:#cc0000;background-color:transparent;font-weight:700;">' +
    'em vermelho e negrito</span>' +
    '<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:#ffff00;font-weight:400;">' +
    ' e marcado.</span></p>' +
    '<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;text-align:center;">' +
    '<span style="font-size:11pt;font-family:Arial,sans-serif;color:#1155cc;background-color:transparent;' +
    'font-style:italic;text-decoration:underline;">Centralizado</span></p></b>';
  await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
  const noPhp = await colar(php, editorDoPhp(php).area, docs);
  await app.goto('/app/intranet/editor');
  const noApp = await colar(app, editorDoApp(app).area, docs);
  expect(noApp).toBe(noPhp);
  // Cor e fundo na ordem do colado (color antes de background-color).
  expect(noPhp).toContain(
    '<strong style="color: rgb(204, 0, 0); background-color: transparent;">em vermelho e negrito</strong>',
  );
  expect(noPhp).toContain(
    '<span style="color: rgb(0, 0, 0); background-color: rgb(255, 255, 0);"> e marcado.</span>',
  );

  const titulos = { php: unico('Interop Docs no PHP'), app: unico('Interop Docs no app') };
  await php.locator('input[name="title"]').fill(titulos.php);
  await salvarNoPhp('Documento criado (v1).');
  const idPhp = Number(new URL(php.url()).searchParams.get('id'));
  await app.getByLabel('Título *').fill(titulos.app);
  await salvarNoApp('Documento criado (v1).');
  const idApp = Number(app.url().split('/').pop());
  expect((await linhaDoBanco(idApp)).content_html).toBe((await linhaDoBanco(idPhp)).content_html);

  // Reaberto e salvo sem mexer, três vezes em cada lado: nenhuma versão nova.
  await abrirESalvarSemMexer(idPhp, 3, 'colado no PHP');
  await abrirESalvarSemMexer(idApp, 3, 'colado no app novo');
  vigia.conferir();
});

/** Escolhe um item de um seletor da barra com cliques de verdade (rótulo, depois o item). */
async function escolherNaBarra(barra: Locator, seletor: string, valor: string): Promise<void> {
  await barra.locator(`.ql-picker.${seletor} .ql-picker-label`).click();
  await barra.locator(`.ql-picker.${seletor} .ql-picker-item[data-value="${valor}"]`).click();
}

async function selecionar(page: Page, letras: number, direcao: 'Left' | 'Right' = 'Right'): Promise<void> {
  for (let i = 0; i < letras; i++) await page.keyboard.press(`Shift+Arrow${direcao}`);
}

/**
 * Formatações pela barra em ordens comuns (R31, verificação de 09/12/2026).
 * Nas quatro primeiras, o Quill escreve no editor uma forma que a abertura
 * monta em outra ordem: o `style` antes do `class` quando a cor ou o fundo
 * vem antes da fonte ou do tamanho num pedaço do trecho (a abertura desenha
 * os formatos de uma vez e, no Chromium, o `class` entra primeiro), e a ordem
 * que o trecho vizinho impõe às classes e às propriedades do `style` (ao
 * desenhar, o Quill põe o texto dentro do trecho à esquerda e herda os
 * formatos dele). Até a verificação, os editores gravavam essa forma e a 1ª
 * reabertura criava uma versão. A última é o controle (já era estável).
 */
const FORMATADOS_PELA_BARRA: Record<string, (page: Page, barra: Locator) => Promise<void>> = {
  'cor no texto todo, depois tamanho na 1ª palavra': async (page, barra) => {
    await page.keyboard.type('Aviso importante');
    await page.keyboard.press('Control+A');
    await escolherNaBarra(barra, 'ql-color', '#e60000');
    await page.keyboard.press('Home');
    await selecionar(page, 5);
    await escolherNaBarra(barra, 'ql-size', '14pt');
  },
  'fundo no texto todo, depois fonte na 1ª palavra': async (page, barra) => {
    await page.keyboard.type('Aviso importante');
    await page.keyboard.press('Control+A');
    await escolherNaBarra(barra, 'ql-background', '#ffff00');
    await page.keyboard.press('Home');
    await selecionar(page, 5);
    await escolherNaBarra(barra, 'ql-font', 'georgia');
  },
  'dois trechos com cor e fundo escolhidos em ordens trocadas': async (page, barra) => {
    await page.keyboard.type('abcdef');
    await page.keyboard.press('Home');
    await selecionar(page, 3);
    await escolherNaBarra(barra, 'ql-color', '#e60000');
    await escolherNaBarra(barra, 'ql-background', '#ffff00');
    await page.keyboard.press('End');
    await selecionar(page, 3, 'Left');
    await escolherNaBarra(barra, 'ql-background', '#ffff00');
    await escolherNaBarra(barra, 'ql-color', '#0066cc');
  },
  'fonte na 2ª palavra, depois tamanho na linha toda': async (page, barra) => {
    await page.keyboard.type('Aviso importante');
    await page.keyboard.press('End');
    await selecionar(page, 10, 'Left');
    await escolherNaBarra(barra, 'ql-font', 'georgia');
    await page.keyboard.press('Control+A');
    await escolherNaBarra(barra, 'ql-size', '14pt');
  },
  'tamanho e depois cor no texto todo (controle)': async (page, barra) => {
    await page.keyboard.type('Aviso importante');
    await page.keyboard.press('Control+A');
    await escolherNaBarra(barra, 'ql-size', '14pt');
    await escolherNaBarra(barra, 'ql-color', '#e60000');
  },
};

/** Abre no PHP, confere que o editor monta o conteúdo gravado e salva sem mexer. */
async function reabrirESalvarNoPhp(id: number, gravado: string, rotulo: string): Promise<void> {
  expect(await abertoNoPhp(id), rotulo).toBe(gravado);
  await salvarNoPhp('Documento salvo (sem alterações de conteúdo).');
}
async function reabrirESalvarNoApp(id: number, gravado: string, rotulo: string): Promise<void> {
  expect(await abertoNoApp(id), rotulo).toBe(gravado);
  await salvarNoApp('Documento salvo (sem alterações de conteúdo).');
}

test('R31: formatado pela barra em ordens comuns, abrir e salvar sem mexer não cria versão já na 1ª vez (nos dois lados e no cruzado)', async () => {
  // Cinco casos, cada um criado nos dois lados e reaberto seis vezes.
  test.setTimeout(180_000 * FOLGA);
  for (const [caso, formatar] of Object.entries(FORMATADOS_PELA_BARRA)) {
    // No PHP: digitado e formatado pela barra, salvo (v1).
    await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
    await php.locator('input[name="title"]').fill(unico(`Interop barra no PHP ${caso}`));
    await editorDoPhp(php).area.click();
    await formatar(php, editorDoPhp(php).barra);
    const noEditorPhp = await editorDoPhp(php).area.evaluate((el) => el.innerHTML);
    await salvarNoPhp('Documento criado (v1).');
    const idPhp = Number(new URL(php.url()).searchParams.get('id'));

    // No app novo: os mesmos cliques.
    await app.goto('/app/intranet/editor');
    await app.getByLabel('Título *').fill(unico(`Interop barra no app ${caso}`));
    await editorDoApp(app).area.click();
    await formatar(app, editorDoApp(app).barra);
    const noEditorApp = await editorDoApp(app).area.evaluate((el) => el.innerHTML);
    await salvarNoApp('Documento criado (v1).');
    const idApp = Number(app.url().split('/').pop());

    // Os mesmos cliques dão o mesmo HTML no editor dos dois lados, e os dois
    // gravam o mesmo HTML: a forma da abertura (htmlToSave/htmlParaGravar),
    // que só difere do que está no editor na ordem das classes e do `style`
    // — nos quatro casos de cima, difere (o caso continua exercitando o
    // problema); no controle, é o mesmo.
    expect(noEditorApp, caso).toBe(noEditorPhp);
    const gravado = (await linhaDoBanco(idPhp)).content_html;
    expect((await linhaDoBanco(idApp)).content_html, caso).toBe(gravado);
    if (caso.endsWith('(controle)')) expect(gravado, caso).toBe(noEditorPhp);
    else expect(gravado, `${caso}: o editor escreveu a forma da abertura`).not.toBe(noEditorPhp);

    // Reaberto e salvo sem mexer, primeiro no lado em que nasceu, depois no
    // outro, e de novo no primeiro: o editor monta o que foi gravado e nenhum
    // salvar cria versão (antes, a 1ª reabertura gravava a v2).
    await reabrirESalvarNoPhp(idPhp, gravado, `${caso}: nascido no PHP, 1ª abertura no PHP`);
    await reabrirESalvarNoApp(idPhp, gravado, `${caso}: nascido no PHP, aberto no app`);
    await reabrirESalvarNoPhp(idPhp, gravado, `${caso}: nascido no PHP, de volta no PHP`);
    await reabrirESalvarNoApp(idApp, gravado, `${caso}: nascido no app, 1ª abertura no app`);
    await reabrirESalvarNoPhp(idApp, gravado, `${caso}: nascido no app, aberto no PHP`);
    await reabrirESalvarNoApp(idApp, gravado, `${caso}: nascido no app, de volta no app`);
    for (const id of [idPhp, idApp]) {
      const linha = await linhaDoBanco(id);
      expect(linha.content_html, caso).toBe(gravado);
      expect(linha.current_version, caso).toBe(1);
      expect(await versoesDoBanco(id), caso).toHaveLength(1);
    }
  }
  vigia.conferir();
});

test('R31: a capa formatada pela barra também reabre sem versão (nos dois lados)', async () => {
  test.setTimeout(60_000 * FOLGA);
  const formatar = FORMATADOS_PELA_BARRA['fonte na 2ª palavra, depois tamanho na linha toda']!;
  await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
  await php.locator('input[name="title"]').fill(unico('Interop capa pela barra no PHP'));
  await php.locator('#coverLayoutSelect').selectOption({ label: 'Padrão A4 (retrato)' });
  await php.locator('#coverEditor .ql-editor').click();
  await formatar(php, php.locator('#coverBox .ql-toolbar'));
  await salvarNoPhp('Documento criado (v1).');
  const idPhp = Number(new URL(php.url()).searchParams.get('id'));

  await app.goto('/app/intranet/editor');
  await app.getByLabel('Título *').fill(unico('Interop capa pela barra no app'));
  await app.getByLabel('Capa (opcional)').selectOption({ label: 'Padrão A4 (retrato)' });
  const capa = app.getByRole('textbox', { name: 'Conteúdo da capa' });
  await capa.click();
  await formatar(app, app.locator('.doc-editor-wrap').filter({ has: capa }).locator('.ql-toolbar'));
  await salvarNoApp('Documento criado (v1).');
  const idApp = Number(app.url().split('/').pop());

  const capaGravada = (await linhaDoBanco(idPhp)).cover_html;
  expect(capaGravada).toContain('ql-font-georgia');
  expect((await linhaDoBanco(idApp)).cover_html).toBe(capaGravada);
  for (const id of [idPhp, idApp]) {
    await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${id}`);
    expect(await php.locator('#coverEditor .ql-editor').evaluate((el) => el.innerHTML)).toBe(capaGravada);
    await salvarNoPhp('Documento salvo (sem alterações de conteúdo).');
    await app.goto(`/app/intranet/editor/${id}`);
    await expect(capa).toContainText('Aviso');
    expect(await capa.evaluate((el) => el.innerHTML)).toBe(capaGravada);
    await salvarNoApp('Documento salvo (sem alterações de conteúdo).');
    expect((await linhaDoBanco(id)).current_version).toBe(1);
  }
  vigia.conferir();
});

test('R31 no PHP fora da Intranet: Documentos e Comunicados do RH formatados pela barra reabrem sem mudar', async () => {
  test.setTimeout(90_000 * FOLGA);
  const casos = [
    FORMATADOS_PELA_BARRA['cor no texto todo, depois tamanho na 1ª palavra']!,
    FORMATADOS_PELA_BARRA['fonte na 2ª palavra, depois tamanho na linha toda']!,
  ];
  for (const [i, formatar] of casos.entries()) {
    // Documentos (assets/documentos/doc-form.js): um documento escrito no
    // sistema, com dados fictícios, editado pela barra e salvo; depois aberto
    // e salvo sem mexer, duas vezes.
    await banco.pool.query(
      `INSERT INTO doc_documents (hospital_id, sector_id, status, is_controlled, title, category, confidentiality,
         expiration_date, source, content_html, layout_id, created_by, created_at, updated_at)
       VALUES (1, 1, 'approved', 1, ?, 'Procedimento', 'internal', '2027-12-31', 'editor', '<p>corpo</p>',
         (SELECT id FROM intra_layouts WHERE is_default = 1 LIMIT 1), 1, NOW(), NOW())`,
      [unico(`Interop Documentos pela barra ${i}`)],
    );
    const [[{ idDoc }]] = (await banco.pool.query(
      'SELECT MAX(id) AS idDoc FROM doc_documents',
    )) as unknown as [[{ idDoc: number }]];
    const editar = `${PHP}/index.php?m=documentos&url=documents/edit&id=${idDoc}`;
    const salvarDocumento = async (): Promise<string> => {
      await php.locator('form button[type="submit"].btn-primary').last().click();
      const aviso = avisosDoPhp(php).filter({ hasText: 'Documento atualizado com sucesso!' });
      await expect(aviso).toBeVisible();
      return aviso.innerText();
    };
    await php.goto(editar);
    await editorDoPhp(php).area.click();
    await php.keyboard.press('Control+A');
    await php.keyboard.press('Delete');
    await formatar(php, editorDoPhp(php).barra);
    expect(await salvarDocumento()).toContain('Nova versão registrada.');
    const [[documento]] = (await banco.pool.query(
      'SELECT content_html, current_version FROM doc_documents WHERE id = ?',
      [idDoc],
    )) as unknown as [[{ content_html: string; current_version: number }]];
    for (let vez = 1; vez <= 2; vez++) {
      await php.goto(editar);
      expect(
        await editorDoPhp(php).area.evaluate((el) => el.innerHTML),
        `Documentos ${i}: ${vez}ª abertura`,
      ).toBe(documento.content_html);
      expect(await salvarDocumento(), `Documentos ${i}: ${vez}º salvar sem mexer`).not.toContain(
        'Nova versão',
      );
    }
    const [[depois]] = (await banco.pool.query(
      'SELECT content_html, current_version FROM doc_documents WHERE id = ?',
      [idDoc],
    )) as unknown as [[{ content_html: string; current_version: number }]];
    expect(depois).toEqual(documento);

    // Comunicados do RH (o campo do DocEditor.init): o corpo gravado não muda
    // ao abrir e salvar sem mexer.
    await banco.pool.query(
      `INSERT INTO rh_announcements (title, body, body_html, type, show_in_portal, created_by)
       VALUES (?, 'texto', '<p>texto</p>', 'informativo', 1, 1)`,
      [unico(`Interop comunicado pela barra ${i}`)],
    );
    const [[{ idRh }]] = (await banco.pool.query(
      'SELECT MAX(id) AS idRh FROM rh_announcements',
    )) as unknown as [[{ idRh: number }]];
    const editarRh = `${PHP}/index.php?m=rh&page=announcements&action=edit&id=${idRh}`;
    const corpo = async () =>
      (
        (await banco.pool.query('SELECT body_html FROM rh_announcements WHERE id = ?', [
          idRh,
        ])) as unknown as [[{ body_html: string }]]
      )[0][0].body_html;
    const salvarComunicado = () =>
      Promise.all([php.waitForEvent('load'), php.getByRole('button', { name: 'Salvar alterações' }).click()]);
    await php.goto(editarRh);
    await editorDoPhp(php).area.click();
    await php.keyboard.press('Control+A');
    await php.keyboard.press('Delete');
    await formatar(php, editorDoPhp(php).barra);
    await salvarComunicado();
    const gravado = await corpo();
    expect(gravado).toContain('Aviso');
    for (let vez = 1; vez <= 2; vez++) {
      await php.goto(editarRh);
      expect(await editorDoPhp(php).area.evaluate((el) => el.innerHTML), `RH ${i}: ${vez}ª abertura`).toBe(
        gravado,
      );
      await salvarComunicado();
      expect(await corpo(), `RH ${i}: ${vez}º salvar sem mexer`).toBe(gravado);
    }
  }
  vigia.conferir();
});

test('D22 na edição: fonte de nome composto no parágrafo e cor na 1ª palavra, a fonte continua no resto (nos dois editores)', async () => {
  // Verificação de 09/12/2026: ao dividir o trecho para pintar a 1ª palavra,
  // o Quill montava o resto a partir do elemento e esquecia a fonte de nome
  // composto (Times New Roman, Courier New...): " importante" voltava para a
  // fonte do layout na hora, no editor, e ia assim para o banco.
  test.setTimeout(60_000 * FOLGA);
  const esperado =
    '<p><span class="ql-font-times-new-roman" style="color: rgb(230, 0, 0);">Aviso</span>' +
    '<span class="ql-font-times-new-roman"> importante</span></p>';
  const formatar = async (page: Page, barra: Locator): Promise<void> => {
    await page.keyboard.type('Aviso importante');
    await page.keyboard.press('Control+A');
    await escolherNaBarra(barra, 'ql-font', 'times-new-roman');
    await page.keyboard.press('Home');
    await selecionar(page, 5);
    await escolherNaBarra(barra, 'ql-color', '#e60000');
  };
  await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
  await php.locator('input[name="title"]').fill(unico('Interop D22 na edição no PHP'));
  await editorDoPhp(php).area.click();
  await formatar(php, editorDoPhp(php).barra);
  expect(await editorDoPhp(php).area.evaluate((el) => el.innerHTML), 'no editor do PHP').toBe(esperado);
  // A barra mostra a fonte do trecho onde está o cursor (o resto do parágrafo).
  await php.keyboard.press('End');
  await expect(editorDoPhp(php).barra.locator('.ql-picker.ql-font .ql-picker-label')).toHaveAttribute(
    'data-value',
    'times-new-roman',
  );
  await salvarNoPhp('Documento criado (v1).');
  const idPhp = Number(new URL(php.url()).searchParams.get('id'));

  await app.goto('/app/intranet/editor');
  await app.getByLabel('Título *').fill(unico('Interop D22 na edição no app'));
  await editorDoApp(app).area.click();
  await formatar(app, editorDoApp(app).barra);
  expect(await editorDoApp(app).area.evaluate((el) => el.innerHTML), 'no editor do app').toBe(esperado);
  await app.keyboard.press('End');
  await expect(editorDoApp(app).barra.locator('.ql-picker.ql-font .ql-picker-label')).toHaveAttribute(
    'data-value',
    'times-new-roman',
  );
  await salvarNoApp('Documento criado (v1).');
  const idApp = Number(app.url().split('/').pop());

  for (const id of [idPhp, idApp]) {
    expect((await linhaDoBanco(id)).content_html).toBe(esperado);
    await reabrirESalvarNoPhp(id, esperado, `D22 na edição: documento ${id} no PHP`);
    await reabrirESalvarNoApp(id, esperado, `D22 na edição: documento ${id} no app`);
    expect((await linhaDoBanco(id)).current_version).toBe(1);
  }
  vigia.conferir();
});

/**
 * Formato escolhido com o cursor parado, sem seleção (verificação 2 de
 * 09/12/2026): o Quill guarda o formato até a próxima letra num marcador,
 * `<span class="ql-cursor">` com um U+FEFF dentro. Salvar logo em seguida
 * gravava o marcador (nos dois editores, na produção também), a 1ª reabertura
 * o trocava por um espaço comum e salvar sem mexer criava uma versão.
 * `gravado`: o que os dois editores gravam (sem o marcador nem o U+FEFF).
 */
const MARCADOR_DE_CURSOR = '<span class="ql-cursor">\uFEFF</span>';
const FORMATO_NO_CURSOR: Record<
  string,
  { formatar: (page: Page, barra: Locator) => Promise<void>; gravado: string }
> = {
  'negrito no fim da linha': {
    formatar: async (page, barra) => {
      await page.keyboard.type('Alfa Beta Gama Delta');
      await page.keyboard.press('End');
      await barra.locator('button.ql-bold').click();
    },
    gravado: '<p>Alfa Beta Gama Delta</p>',
  },
  'cor no meio da linha': {
    formatar: async (page, barra) => {
      await page.keyboard.type('Alfa Beta Gama Delta');
      await page.keyboard.press('Home');
      for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight');
      await escolherNaBarra(barra, 'ql-color', '#e60000');
    },
    gravado: '<p>Alfa Beta Gama Delta</p>',
  },
  'fonte de nome composto no texto e tamanho no fim': {
    formatar: async (page, barra) => {
      await page.keyboard.type('Alfa Beta');
      await page.keyboard.press('Control+A');
      await escolherNaBarra(barra, 'ql-font', 'times-new-roman');
      await page.keyboard.press('End');
      await escolherNaBarra(barra, 'ql-size', '14pt');
    },
    gravado: '<p><span class="ql-font-times-new-roman">Alfa Beta</span></p>',
  },
  'itálico num parágrafo vazio': {
    formatar: async (page, barra) => {
      await page.keyboard.type('Alfa');
      await page.keyboard.press('Enter');
      await barra.locator('button.ql-italic').click();
    },
    gravado: '<p>Alfa</p><p><br></p>',
  },
};

test('formato escolhido com o cursor parado: o marcador do Quill não vai para o banco e reabrir não cria versão (nos dois editores e no cruzado)', async () => {
  test.setTimeout(120_000 * FOLGA);
  for (const [caso, { formatar, gravado }] of Object.entries(FORMATO_NO_CURSOR)) {
    await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
    await php.locator('input[name="title"]').fill(unico(`Interop cursor no PHP ${caso}`));
    await editorDoPhp(php).area.click();
    await formatar(php, editorDoPhp(php).barra);
    // O caso exercita o problema: o marcador está no editor na hora de salvar.
    expect(await editorDoPhp(php).area.evaluate((el) => el.innerHTML), `${caso}: no editor do PHP`).toContain(
      MARCADOR_DE_CURSOR,
    );
    await salvarNoPhp('Documento criado (v1).');
    const idPhp = Number(new URL(php.url()).searchParams.get('id'));

    await app.goto('/app/intranet/editor');
    await app.getByLabel('Título *').fill(unico(`Interop cursor no app ${caso}`));
    await editorDoApp(app).area.click();
    await formatar(app, editorDoApp(app).barra);
    expect(await editorDoApp(app).area.evaluate((el) => el.innerHTML), `${caso}: no editor do app`).toContain(
      MARCADOR_DE_CURSOR,
    );
    await salvarNoApp('Documento criado (v1).');
    const idApp = Number(app.url().split('/').pop());

    for (const id of [idPhp, idApp]) {
      expect((await linhaDoBanco(id)).content_html, `${caso}: gravado (documento ${id})`).toBe(gravado);
      await reabrirESalvarNoPhp(id, gravado, `${caso}: documento ${id} no PHP`);
      await reabrirESalvarNoApp(id, gravado, `${caso}: documento ${id} no app`);
      await reabrirESalvarNoPhp(id, gravado, `${caso}: documento ${id} de novo no PHP`);
      expect((await linhaDoBanco(id)).current_version, caso).toBe(1);
    }
  }
  vigia.conferir();
});

test('formato escolhido com o cursor parado na capa, em Documentos e nos Comunicados do RH: sem o marcador, sem versão', async () => {
  test.setTimeout(90_000 * FOLGA);
  const { formatar, gravado } = FORMATO_NO_CURSOR['negrito no fim da linha']!;
  // A capa, nos dois lados.
  await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
  await php.locator('input[name="title"]').fill(unico('Interop cursor na capa no PHP'));
  await php.locator('#coverLayoutSelect').selectOption({ label: 'Padrão A4 (retrato)' });
  await php.locator('#coverEditor .ql-editor').click();
  await formatar(php, php.locator('#coverBox .ql-toolbar'));
  expect(await php.locator('#coverEditor .ql-editor').evaluate((el) => el.innerHTML)).toContain(
    MARCADOR_DE_CURSOR,
  );
  await salvarNoPhp('Documento criado (v1).');
  const idPhp = Number(new URL(php.url()).searchParams.get('id'));
  await app.goto('/app/intranet/editor');
  await app.getByLabel('Título *').fill(unico('Interop cursor na capa no app'));
  await app.getByLabel('Capa (opcional)').selectOption({ label: 'Padrão A4 (retrato)' });
  const capa = app.getByRole('textbox', { name: 'Conteúdo da capa' });
  await capa.click();
  await formatar(app, app.locator('.doc-editor-wrap').filter({ has: capa }).locator('.ql-toolbar'));
  expect(await capa.evaluate((el) => el.innerHTML)).toContain(MARCADOR_DE_CURSOR);
  await salvarNoApp('Documento criado (v1).');
  const idApp = Number(app.url().split('/').pop());
  for (const id of [idPhp, idApp]) {
    expect((await linhaDoBanco(id)).cover_html, `capa do documento ${id}`).toBe(gravado);
    await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${id}`);
    expect(await php.locator('#coverEditor .ql-editor').evaluate((el) => el.innerHTML)).toBe(gravado);
    await salvarNoPhp('Documento salvo (sem alterações de conteúdo).');
    await app.goto(`/app/intranet/editor/${id}`);
    await expect(capa).toContainText('Alfa');
    expect(await capa.evaluate((el) => el.innerHTML)).toBe(gravado);
    await salvarNoApp('Documento salvo (sem alterações de conteúdo).');
    expect((await linhaDoBanco(id)).current_version).toBe(1);
  }

  // Documentos (doc-form.js): salvar com o marcador no editor, reabrir e
  // salvar sem mexer não registra versão.
  await banco.pool.query(
    `INSERT INTO doc_documents (hospital_id, sector_id, status, is_controlled, title, category, confidentiality,
       expiration_date, source, content_html, layout_id, created_by, created_at, updated_at)
     VALUES (1, 1, 'approved', 1, ?, 'Procedimento', 'internal', '2027-12-31', 'editor', '<p>corpo</p>',
       (SELECT id FROM intra_layouts WHERE is_default = 1 LIMIT 1), 1, NOW(), NOW())`,
    [unico('Interop cursor em Documentos')],
  );
  const [[{ idDoc }]] = (await banco.pool.query('SELECT MAX(id) AS idDoc FROM doc_documents')) as unknown as [
    [{ idDoc: number }],
  ];
  const editar = `${PHP}/index.php?m=documentos&url=documents/edit&id=${idDoc}`;
  const salvarDocumento = async (): Promise<string> => {
    await php.locator('form button[type="submit"].btn-primary').last().click();
    const aviso = avisosDoPhp(php).filter({ hasText: 'Documento atualizado com sucesso!' });
    await expect(aviso).toBeVisible();
    return aviso.innerText();
  };
  const documento = async () =>
    (
      (await banco.pool.query('SELECT content_html, current_version FROM doc_documents WHERE id = ?', [
        idDoc,
      ])) as unknown as [[{ content_html: string; current_version: number }]]
    )[0][0];
  await php.goto(editar);
  await editorDoPhp(php).area.click();
  await php.keyboard.press('Control+A');
  await php.keyboard.press('Delete');
  await formatar(php, editorDoPhp(php).barra);
  expect(await editorDoPhp(php).area.evaluate((el) => el.innerHTML)).toContain(MARCADOR_DE_CURSOR);
  expect(await salvarDocumento()).toContain('Nova versão registrada.');
  const salvo = await documento();
  expect(salvo.content_html, 'Documentos').toBe(gravado);
  await php.goto(editar);
  expect(await editorDoPhp(php).area.evaluate((el) => el.innerHTML), 'Documentos: reaberto').toBe(gravado);
  expect(await salvarDocumento(), 'Documentos: salvar sem mexer').not.toContain('Nova versão');
  expect(await documento()).toEqual(salvo);

  // Comunicados do RH (o campo do DocEditor.init).
  await banco.pool.query(
    `INSERT INTO rh_announcements (title, body, body_html, type, show_in_portal, created_by)
     VALUES (?, 'texto', '<p>texto</p>', 'informativo', 1, 1)`,
    [unico('Interop cursor no comunicado')],
  );
  const [[{ idRh }]] = (await banco.pool.query(
    'SELECT MAX(id) AS idRh FROM rh_announcements',
  )) as unknown as [[{ idRh: number }]];
  const editarRh = `${PHP}/index.php?m=rh&page=announcements&action=edit&id=${idRh}`;
  const corpo = async () =>
    (
      (await banco.pool.query('SELECT body_html FROM rh_announcements WHERE id = ?', [idRh])) as unknown as [
        [{ body_html: string }],
      ]
    )[0][0].body_html;
  const salvarComunicado = () =>
    Promise.all([php.waitForEvent('load'), php.getByRole('button', { name: 'Salvar alterações' }).click()]);
  await php.goto(editarRh);
  await editorDoPhp(php).area.click();
  await php.keyboard.press('Control+A');
  await php.keyboard.press('Delete');
  await formatar(php, editorDoPhp(php).barra);
  expect(await editorDoPhp(php).area.evaluate((el) => el.innerHTML)).toContain(MARCADOR_DE_CURSOR);
  await salvarComunicado();
  expect(await corpo(), 'RH').toBe(gravado);
  await php.goto(editarRh);
  expect(await editorDoPhp(php).area.evaluate((el) => el.innerHTML), 'RH: reaberto').toBe(gravado);
  await salvarComunicado();
  expect(await corpo(), 'RH: salvar sem mexer').toBe(gravado);
  vigia.conferir();
});

test('documento gravado com o marcador de cursor antes desta versão: abre sem ele e sem espaço a mais, nos dois editores', async () => {
  test.setTimeout(60_000 * FOLGA);
  const casos = {
    'negrito no fim': {
      html: `<p>Alfa Beta Gama Delta<strong>${MARCADOR_DE_CURSOR}</strong></p>`,
      aberto: '<p>Alfa Beta Gama Delta</p>',
    },
    'cor no meio': {
      html: `<p>Alfa Beta<span style="color: rgb(230, 0, 0);">${MARCADOR_DE_CURSOR}</span> Gama Delta</p>`,
      aberto: '<p>Alfa Beta Gama Delta</p>',
    },
  };
  for (const [caso, { html, aberto }] of Object.entries(casos)) {
    const id = await criarComConteudo(`Interop marcador gravado ${caso}`, html);
    // Até aqui, a 1ª abertura trocava o U+FEFF por um espaço comum dentro do
    // trecho formatado ("Alfa Beta<span …> </span> Gama Delta").
    expect(await abertoNoPhp(id), `${caso}: aberto no PHP`).toBe(aberto);
    expect(await abertoNoApp(id), `${caso}: aberto no app`).toBe(aberto);
    // O primeiro salvar grava a forma sem o marcador: uma versão, uma vez só.
    await salvarNoApp('Documento salvo — versão v2 registrada.');
    expect((await linhaDoBanco(id)).content_html, caso).toBe(aberto);
    await abrirESalvarSemMexer(id, 2, `marcador gravado ${caso}`);
  }
  vigia.conferir();
});

test('salvar no PHP faz a conta da forma da abertura uma vez por editor (Intranet, Documentos, RH), e de novo quando o texto muda', async () => {
  const layout = await layoutPadrao();
  await banco.pool.query(
    `INSERT INTO intra_documents (title, layout_id, cover_layout_id, content_html, cover_html, font_family, font_size,
       status, is_public, public_token, current_version, created_by, updated_by)
     VALUES (?, ?, ?, '<p>conteúdo</p>', '<p>capa</p>', 'Arial', '12pt', 'draft', 0, ?, 1, 1, 1)`,
    [unico('Interop uma conta por editor'), layout, layout, randomBytes(16).toString('hex')],
  );
  const [[{ idIntra }]] = (await banco.pool.query(
    'SELECT MAX(id) AS idIntra FROM intra_documents',
  )) as unknown as [[{ idIntra: number }]];
  await banco.pool.query(
    `INSERT INTO doc_documents (hospital_id, sector_id, status, is_controlled, title, category, confidentiality,
       expiration_date, source, content_html, cover_html, layout_id, cover_layout_id, created_by, created_at, updated_at)
     VALUES (1, 1, 'approved', 1, ?, 'Procedimento', 'internal', '2027-12-31', 'editor', '<p>conteúdo</p>',
       '<p>capa</p>', ?, ?, 1, NOW(), NOW())`,
    [unico('Interop uma conta por editor em Documentos'), layout, layout],
  );
  const [[{ idDoc }]] = (await banco.pool.query('SELECT MAX(id) AS idDoc FROM doc_documents')) as unknown as [
    [{ idDoc: number }],
  ];
  /**
   * Dispara o submit do formulário sem enviar e conta as cópias do Quill que
   * ele monta (cada uma é uma conta do htmlToSave), com os campos que ficaram.
   */
  const contarNoSubmit = (formulario: string, campos: string[]) =>
    php.evaluate(
      ({ formulario, campos }) => {
        const w = window as unknown as { Quill: new (...a: unknown[]) => object };
        const original = w.Quill;
        let copias = 0;
        w.Quill = new Proxy(original, {
          construct(alvo, args) {
            copias++;
            return new alvo(...args);
          },
        });
        const form = document.querySelector<HTMLFormElement>(formulario)!;
        const naoEnviar = (e: Event) => e.preventDefault();
        form.addEventListener('submit', naoEnviar);
        try {
          form.dispatchEvent(new Event('submit', { cancelable: true }));
        } finally {
          form.removeEventListener('submit', naoEnviar);
          w.Quill = original;
        }
        return { copias, campos: campos.map((c) => document.querySelector<HTMLInputElement>(c)!.value) };
      },
      { formulario, campos },
    );

  // Intranet: o conteúdo e a capa, uma conta cada (antes: 4 por salvar).
  await php.goto(`${PHP}/index.php?m=intranet&page=editor&id=${idIntra}`);
  await expect(editorDoPhp(php).area).toContainText('conteúdo');
  expect(await contarNoSubmit('#docForm', ['#contentField', '#coverField'])).toEqual({
    copias: 2,
    campos: ['<p>conteúdo</p>', '<p>capa</p>'],
  });
  // Mudou o conteúdo: uma conta nova só para ele, com o texto novo.
  await editorDoPhp(php).area.click();
  await php.keyboard.press('Control+End');
  await php.keyboard.type(' novo');
  expect(await contarNoSubmit('#docForm', ['#contentField', '#coverField'])).toEqual({
    copias: 1,
    campos: ['<p>conteúdo novo</p>', '<p>capa</p>'],
  });
  // Sem capa: o campo vai vazio, como antes.
  await php.locator('#coverLayoutSelect').selectOption('');
  expect((await contarNoSubmit('#docForm', ['#contentField', '#coverField'])).campos).toEqual([
    '<p>conteúdo novo</p>',
    '',
  ]);

  // Documentos (doc-form.js): o mesmo.
  await php.goto(`${PHP}/index.php?m=documentos&url=documents/edit&id=${idDoc}`);
  await expect(editorDoPhp(php).area).toContainText('conteúdo');
  expect(await contarNoSubmit('#docForm', ['#contentHtml', '#coverHtml'])).toEqual({
    copias: 2,
    campos: ['<p>conteúdo</p>', '<p>capa</p>'],
  });

  // Comunicados do RH: um editor, uma conta (já era assim).
  await php.goto(`${PHP}/index.php?m=rh&page=announcements&action=create`);
  await editorDoPhp(php).area.click();
  await php.keyboard.type('Comunicado');
  expect(await contarNoSubmit('#annForm', ['#bodyHtmlField'])).toEqual({
    copias: 1,
    campos: ['<p>Comunicado</p>'],
  });
});

test('web-09 no PHP: a barra do editor com os mesmos nomes acessíveis e rótulos em português do app novo', async () => {
  await php.goto(`${PHP}/index.php?m=intranet&page=editor`);
  await app.goto('/app/intranet/editor');
  const barras = { PHP: editorDoPhp(php).barra, 'app novo': editorDoApp(app).barra };
  // Cada controle da barra, na ordem, com o nome que o leitor de tela anuncia
  // (antes, no PHP, os seletores eram anunciados como "Arial", "12pt",
  // "Normal" ou sem nome nenhum: cor, fundo e alinhamento).
  const NOMES = [
    'Fonte do trecho',
    'Tamanho do trecho',
    'Nível de título',
    'Negrito',
    'Itálico',
    'Sublinhado',
    'Tachado',
    'Cor do texto',
    'Cor de fundo',
    'Subscrito',
    'Sobrescrito',
    'Alinhamento',
    'Lista numerada',
    'Lista',
    'Diminuir recuo',
    'Aumentar recuo',
    'Citação',
    'Bloco de código',
    'Link',
    'Imagem',
    'Limpar formatação',
  ];
  for (const [lado, barra] of Object.entries(barras)) {
    const controles = barra.locator('button, .ql-picker-label');
    await expect(controles, lado).toHaveCount(NOMES.length);
    for (const [i, nome] of NOMES.entries()) {
      await expect(controles.nth(i), `${lado}: controle ${i + 1}`).toHaveAccessibleName(nome);
    }
  }
  // A árvore de acessibilidade das duas barras é a mesma.
  expect(await barras.PHP.ariaSnapshot()).toBe(await barras['app novo'].ariaSnapshot());
  // Os rótulos dos seletores são o botão do Quill (aria-expanded e
  // aria-controls apontando para as opções), sem aria-haspopup: as opções
  // são botões, não uma lista nem um menu.
  for (const [lado, barra] of Object.entries(barras)) {
    const rotulos = await barra.locator('.ql-picker-label').evaluateAll((els) =>
      els.map((e) => ({
        papel: e.getAttribute('role'),
        haspopup: e.getAttribute('aria-haspopup'),
        expandido: e.getAttribute('aria-expanded'),
        opcoes: document
          .getElementById(e.getAttribute('aria-controls') ?? '')
          ?.querySelectorAll('[role="button"]').length,
      })),
    );
    expect(rotulos.length, lado).toBe(6);
    for (const r of rotulos) {
      expect(r, lado).toEqual({
        papel: 'button',
        haspopup: null,
        expandido: 'false',
        opcoes: expect.any(Number),
      });
      expect(r.opcoes, lado).toBeGreaterThan(0);
    }
  }

  // Os itens de cada seletor: com nome, os mesmos nos dois lados.
  const itens = (barra: Locator, classe: string) =>
    barra
      .locator(`.ql-picker.${classe} .ql-picker-item`)
      .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  for (const classe of ['ql-font', 'ql-size', 'ql-header', 'ql-color', 'ql-background', 'ql-align']) {
    const noPhp = await itens(barras.PHP, classe);
    expect(noPhp.length, classe).toBeGreaterThan(0);
    expect(
      noPhp.every((n) => !!n),
      classe,
    ).toBe(true);
    expect(noPhp, classe).toEqual(await itens(barras['app novo'], classe));
  }
  expect(await itens(barras.PHP, 'ql-header')).toEqual([
    'Título 1',
    'Título 2',
    'Título 3',
    'Título 4',
    'Normal',
  ]);
  expect(await itens(barras.PHP, 'ql-align')).toEqual([
    'Alinhar à esquerda',
    'Centralizar',
    'Alinhar à direita',
    'Justificar',
  ]);
  // As cores com nome em português, não o código (antes: "#e60000"...).
  const TONS = ['muito claro', 'claro', 'escuro', 'muito escuro'];
  const MATIZES = ['Vermelho', 'Laranja', 'Amarelo', 'Verde', 'Azul', 'Roxo'];
  const paleta = (padrao: string, branco: string) => [
    padrao,
    ...MATIZES,
    branco,
    ...MATIZES.map((m) => `${m} ${TONS[0]}`),
    'Cinza claro',
    ...MATIZES.map((m) => `${m} ${TONS[1]}`),
    'Cinza',
    ...MATIZES.map((m) => `${m} ${TONS[2]}`),
    'Cinza escuro',
    ...MATIZES.map((m) => `${m} ${TONS[3]}`),
  ];
  expect(await itens(barras.PHP, 'ql-color')).toEqual(paleta('Padrão (preto)', 'Branco'));
  expect(await itens(barras.PHP, 'ql-background')).toEqual([
    'Preto',
    ...paleta('', 'Padrão (sem fundo)').slice(1),
  ]);
  // Com o seletor aberto (fechado, as opções ficam com aria-hidden), o leitor
  // de tela anuncia cada cor pelo nome, nos dois lados.
  for (const [lado, barra] of Object.entries(barras)) {
    for (const [seletor, cor] of [
      ['Cor do texto', 'Vermelho'],
      ['Cor de fundo', 'Padrão (sem fundo)'],
    ] as const) {
      const rotulo = barra.getByRole('button', { name: seletor, exact: true });
      await rotulo.click();
      await expect(rotulo, `${lado}: ${seletor}`).toHaveAttribute('aria-expanded', 'true');
      await expect(
        barra.getByRole('button', { name: cor, exact: true }),
        `${lado}: ${seletor}`,
      ).toBeVisible();
      await rotulo.click();
      await expect(rotulo, `${lado}: ${seletor}`).toHaveAttribute('aria-expanded', 'false');
    }
  }

  // Os níveis de título em português no PHP (o Quill escreve "Heading 1…4").
  const barra = barras.PHP;
  await barra.getByRole('button', { name: 'Nível de título', exact: true }).click();
  await expect(barra.getByRole('button', { name: 'Título 1', exact: true })).toBeVisible();
  const antes = (seletor: string) =>
    barra.locator(seletor).evaluate((el) => getComputedStyle(el, '::before').content);
  expect(await antes('.ql-header .ql-picker-item[data-value="1"]')).toBe('"Título 1"');
  expect(await antes('.ql-header .ql-picker-item[data-value="4"]')).toBe('"Título 4"');
  await barra.getByRole('button', { name: 'Título 2', exact: true }).click();
  expect(await antes('.ql-header .ql-picker-label')).toBe('"Título 2"');

  // A caixa de link em português, com o campo nomeado.
  await editorDoPhp(php).area.click();
  await php.keyboard.type('link');
  await php.keyboard.press('Shift+Home');
  await barra.getByRole('button', { name: 'Link', exact: true }).click();
  const caixa = php.locator('#editor .ql-tooltip.ql-editing');
  await expect(caixa).toBeVisible();
  expect(await caixa.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"Informe o link:"');
  const campo = caixa.getByRole('textbox', { name: 'Endereço do link' });
  await expect(campo).toHaveAttribute('placeholder', 'https://exemplo.org.br');
  expect(await caixa.locator('a.ql-action').evaluate((el) => getComputedStyle(el, '::after').content)).toBe(
    '"Salvar"',
  );
  vigia.conferir();
});
