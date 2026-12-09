/**
 * Regressões da 2ª verificação das telas (achados web-15..web-18 e web-20):
 *
 *  - web-15: saiu-se e OUTRA pessoa entrou neste navegador com o editor sujo
 *    numa aba: o Salvar não grava em nome dela (nem pela renovação do token,
 *    nem pela busca do /me ao voltar à aba); a faixa explica e o texto fica.
 *    A mesma pessoa entrando de novo continua gravando (web-05);
 *  - web-17: troca obrigatória de senha marcada durante a edição: a tela
 *    não vai para a troca sem perguntar; a faixa explica e o texto fica;
 *  - web-18: um título por tela, como o PHP, e o foco no título depois de
 *    navegar (anunciado numa região viva);
 *  - web-16: imprimir a moldura pelo menu do navegador sai como aviso, nunca
 *    como o documento cortado na 1ª folha;
 *  - web-20: o pedaço do editor que não carrega mostra a página de erro em
 *    português, com o shell e "Recarregar".
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { CONTAS } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';

async function voltarAAba(page: Page): Promise<void> {
  await page.clock.fastForward('01:01');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
}

async function abrirEditorComTexto(page: Page, titulo: string, texto: string): Promise<void> {
  await page.goto('/app/intranet/editor');
  await page.getByLabel('Título *').fill(titulo);
  await page.getByRole('textbox', { name: 'Conteúdo do documento' }).click();
  await page.keyboard.type(texto);
}

async function editorIntacto(page: Page, titulo: string, texto: string): Promise<void> {
  await expect(page).toHaveURL(/\/app\/intranet\/editor$/);
  await expect(page.getByLabel('Título *')).toHaveValue(titulo);
  await expect(page.getByRole('textbox', { name: 'Conteúdo do documento' })).toContainText(texto);
}

/** Quem criou os documentos com este título (usernames), direto no banco. */
async function autores(titulo: string): Promise<string[]> {
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query(
      'SELECT u.username FROM intra_documents d JOIN users u ON u.id = d.created_by WHERE d.title = ?',
      [titulo],
    )) as unknown as [{ username: string }[]];
    return linhas.map((l) => l.username);
  } finally {
    await banco.encerrar();
  }
}

test.describe('sessão: outra pessoa e troca de senha não levam o editor (web-15, web-17)', () => {
  test.use({ serviceWorkers: 'block' });
  test.skip(EXTERNO, 'muda contas e sessões do banco do e2e');

  test('web-15: outra pessoa entra em outra aba; o Salvar desta aba não grava em nome dela', async ({
    page,
    context,
  }) => {
    const vigia = vigiar(context);
    vigia.permitir(/status of 401|status of 403/);
    await page.clock.install();
    await entrar(page, 'editor');
    const titulo = unico('OutraPessoa');
    await abrirEditorComTexto(page, titulo, 'Texto da Edna.');

    // Na outra aba (o mesmo cookie): a Edna sai e o admin entra
    const outra = await context.newPage();
    await outra.goto('/app/');
    expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
    await entrar(outra, 'admin');

    // Duas janelas lado a lado (sem voltar à aba): o Salvar recebe 403 do token
    // velho, e a renovação NÃO adota o token do admin
    await page.getByRole('button', { name: 'Salvar documento' }).click();
    await expect(page.locator('[data-teste="outra-pessoa"]')).toBeVisible();
    await expect(page.locator('[data-teste="outra-pessoa"]')).toContainText(CONTAS.admin.nome);
    await editorIntacto(page, titulo, 'Texto da Edna.');
    // o topo continua dizendo quem a tela mostra
    await expect(page.getByRole('navigation', { name: 'Módulos' })).toContainText(CONTAS.editor.nome);
    expect(await autores(titulo)).toEqual([]);

    // Voltar à aba (o /me de novo): continua sem adotar, sem 403 no meio
    await voltarAAba(page);
    await expect(page.locator('[data-teste="outra-pessoa"]')).toBeVisible();
    await page.getByRole('button', { name: 'Salvar documento' }).click();
    await editorIntacto(page, titulo, 'Texto da Edna.');
    expect(await autores(titulo)).toEqual([]);

    // A própria Edna entra de novo: "Continuar" e o Salvar grava em nome dela (web-05)
    expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
    await entrar(outra, 'editor');
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.locator('[data-teste="outra-pessoa"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Salvar documento' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Documento criado (v1).' })).toBeVisible();
    expect(await autores(titulo)).toEqual([CONTAS.editor.usuario]);
    vigia.conferir();
  });

  test('web-17: troca obrigatória marcada durante a edição: a faixa, e o editor com o texto', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    vigia.permitir(/status of 403/);
    await page.clock.install();
    await entrar(page, 'editor');
    const titulo = unico('TrocaPendente');
    await abrirEditorComTexto(page, titulo, 'Texto longo da Edna.');
    const banco = abrirBanco();
    try {
      await banco.pool.query('UPDATE users SET force_password_change = 1 WHERE username = ?', [
        CONTAS.editor.usuario,
      ]);
      await voltarAAba(page);
      await expect(page.locator('[data-teste="troca-pendente"]')).toBeVisible();
      await editorIntacto(page, titulo, 'Texto longo da Edna.');
      await expect(page.getByRole('link', { name: 'Trocar a senha em outra aba' })).toHaveAttribute(
        'target',
        '_blank',
      );
      // trocada (aqui, a marca tirada por fora): "Continuar" e a faixa some
      await banco.pool.query('UPDATE users SET force_password_change = 0 WHERE username = ?', [
        CONTAS.editor.usuario,
      ]);
      await page.getByRole('button', { name: 'Continuar' }).click();
      await expect(page.locator('[data-teste="troca-pendente"]')).toHaveCount(0);
      await editorIntacto(page, titulo, 'Texto longo da Edna.');
    } finally {
      await banco.pool.query('UPDATE users SET force_password_change = 0 WHERE username = ?', [
        CONTAS.editor.usuario,
      ]);
      await banco.encerrar();
    }
    vigia.conferir();
  });
});

test('web-18: um título por tela, como o PHP, e o foco no título depois de navegar', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  const marca = (await page.title()).replace(/^.* — /, '');
  for (const [rota, titulo] of [
    ['/app/intranet/documentos', 'Documentos'],
    ['/app/intranet/editor', 'Novo documento'],
    ['/app/admin/layouts', 'Layouts de documentos'],
    ['/app/admin/layouts/novo', 'Novo layout'],
  ] as const) {
    await page.goto(rota);
    await expect(page).toHaveTitle(`${titulo} — ${marca}`);
  }
  const criado = await chamarApi(page, 'POST', '/intranet/documentos', {
    titulo: unico('Titulos'),
    conteudoHtml: '<p>x</p>',
  });
  const id = (criado.json as { id: number }).id;
  await page.goto(`/app/intranet/editor/${id}`);
  await expect(page).toHaveTitle(`Editar documento — ${marca}`);
  await page.goto(`/app/intranet/documentos/${id}/historico`);
  await expect(page).toHaveTitle(`Histórico do documento — ${marca}`);
  await page.goto('/app/admin/layouts');
  await page.getByRole('link', { name: 'Novo layout' }).first().click();
  await expect(page).toHaveTitle(`Novo layout — ${marca}`);

  // navegação dentro do app: o foco vai para o título e a região viva o anuncia
  await page.goto('/app/intranet/documentos');
  await page.getByRole('link', { name: 'Novo documento' }).first().click();
  await expect(page).toHaveTitle(`Novo documento — ${marca}`);
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.locator('[data-teste="anuncio-da-tela"]')).toHaveText(`Novo documento — ${marca}`);
  vigia.conferir();
});

test('web-16: imprimir a moldura pelo menu do navegador sai como aviso, não como o documento cortado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'admin');
  const paragrafos = Array.from({ length: 120 }, (_, i) => `<p>Parágrafo ${i + 1} do documento.</p>`).join(
    '',
  );
  const criado = await chamarApi(page, 'POST', '/intranet/documentos', {
    titulo: unico('Moldura'),
    conteudoHtml: paragrafos,
  });
  const id = (criado.json as { id: number }).id;
  await page.goto(`/app/intranet/documentos/${id}/ver`);
  await expect(page.frameLocator('iframe').getByText('Parágrafo 1 do documento.').last()).toBeVisible();
  // o que o menu do navegador imprime: a moldura (page.pdf do quadro principal)
  const pasta = mkdtempSync(join(tmpdir(), 'unificar-moldura-'));
  try {
    const arq = join(pasta, 'moldura.pdf');
    writeFileSync(arq, await page.pdf());
    const texto = execFileSync('pdftotext', ['-layout', arq, '-'], { encoding: 'utf8' });
    expect(texto).toContain('Salvar em PDF / Imprimir');
    expect(texto).not.toContain('Parágrafo 1 do documento.');
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
  // na tela, o aviso não aparece
  await expect(page.locator('[data-teste="aviso-impressao"]')).toBeHidden();
  vigia.conferir();
});

test.describe('web-20: o pedaço do editor que não carrega', () => {
  test.use({ serviceWorkers: 'block' });

  test('página de erro em português, com o shell e "Recarregar"', async ({ page }) => {
    const vigia = vigiar(page);
    vigia.permitir(/dynamically imported module|Failed to load resource|ERR_FAILED|net::/i);
    await entrar(page, 'admin');
    await page.goto('/app/intranet/documentos');
    await page.route('**/app/assets/Editor-*.js', (rota) => rota.abort('failed'));
    await page.getByRole('link', { name: 'Novo documento' }).first().click();
    await expect(page.getByRole('heading', { name: 'Não foi possível abrir esta tela' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Recarregar' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Módulos' })).toBeVisible();
    await expect(page.getByText('Unexpected Application Error')).toHaveCount(0);
    vigia.conferir();
  });
});
