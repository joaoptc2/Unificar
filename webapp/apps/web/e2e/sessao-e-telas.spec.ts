/**
 * Regressões da verificação das telas (achados web-01..web-14, fid-05,
 * fid-06, seg-07 e pdf-08 da 1ª rodada):
 *
 *  - a sessão acabar fora da aba, ou o /me falhar de passagem, não desmonta
 *    o editor nem apaga o texto: a faixa explica e a pessoa continua;
 *  - Sair com texto não salvo pergunta antes de encerrar a sessão;
 *  - um link aberto sem sessão volta ao endereço pedido depois de entrar;
 *  - o token CSRF velho (entrou-se de novo em outra aba) é renovado sozinho;
 *  - menus com Esc, clique fora e o lateral do celular como diálogo;
 *  - a barra do editor com nomes acessíveis e a caixa de link em português;
 *  - a linha atual do histórico na cor da marca; o layout "0"; o v da
 *    visualização lido como o (int) do PHP;
 *  - noindex no shell e nenhum .map servido.
 *
 * O "voltar à aba depois de 60 s" é simulado com o relógio do Playwright
 * (page.clock) e o evento visibilitychange, que é o que o TanStack escuta.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';

/** Volta à aba depois de mais de 60 s: o /me ficou velho e é buscado de novo. */
async function voltarAAba(page: Page): Promise<void> {
  await page.clock.fastForward('01:01');
  // o visibilitychange sobe do document até a window, onde o TanStack escuta
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
}

async function abrirEditorComTexto(page: Page, titulo: string, texto: string): Promise<void> {
  await page.goto('/app/intranet/editor');
  await page.getByLabel('Título *').fill(titulo);
  await page.getByRole('textbox', { name: 'Conteúdo do documento' }).click();
  await page.keyboard.type(texto);
}

async function conferirEditorIntacto(page: Page, titulo: string, texto: string): Promise<void> {
  await expect(page).toHaveURL(/\/app\/intranet\/editor$/);
  await expect(page.getByLabel('Título *')).toHaveValue(titulo);
  await expect(page.getByRole('textbox', { name: 'Conteúdo do documento' })).toContainText(texto);
}

test.describe('sessão e falhas passageiras não apagam o editor', () => {
  test.use({ serviceWorkers: 'block' });

  test('web-02: o /me falha uma vez ao voltar à aba (502 do Nginx e queda de rede): a faixa e o texto ficam', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    vigia.permitir(/status of 502|ERR_INTERNET_DISCONNECTED|Failed to load resource/);
    await page.clock.install();
    await entrar(page, 'editor');
    const titulo = unico('Queda');
    await abrirEditorComTexto(page, titulo, 'Parágrafo que levou uma hora.');

    for (const falha of ['502', 'rede'] as const) {
      let falhar = true;
      await page.route('**/app/api/auth/me', (rota) => {
        if (!falhar) return rota.continue();
        return falha === '502'
          ? rota.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' })
          : rota.abort('internetdisconnected');
      });
      await voltarAAba(page);
      await page.clock.fastForward('00:05'); // as duas novas tentativas do /me
      await expect(page.locator('[data-teste="sem-conexao"]')).toBeVisible();
      await conferirEditorIntacto(page, titulo, 'Parágrafo que levou uma hora.');
      falhar = false;
      await page.getByRole('button', { name: 'Tentar agora' }).click();
      await expect(page.locator('[data-teste="sem-conexao"]')).toHaveCount(0);
      await conferirEditorIntacto(page, titulo, 'Parágrafo que levou uma hora.');
      await page.unroute('**/app/api/auth/me');
    }
    vigia.conferir();
  });

  test('web-01 e web-05: Sair em outra aba, voltar à aba, entrar de novo lá e salvar aqui', async ({
    page,
    context,
  }) => {
    const vigia = vigiar(context);
    vigia.permitir(/status of 401|status of 403/);
    await page.clock.install();
    await entrar(page, 'editor');
    const titulo = unico('Sessao');
    await abrirEditorComTexto(page, titulo, 'Texto que não pode se perder.');

    // Sair numa segunda aba (o cookie é o mesmo)
    const outra = await context.newPage();
    await outra.goto('/app/');
    expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);

    await voltarAAba(page);
    await expect(page.locator('[data-teste="sessao-encerrada"]')).toBeVisible();
    await conferirEditorIntacto(page, titulo, 'Texto que não pode se perder.');

    // Salvar sem sessão: recusa, e o texto continua (D11)
    await page.getByRole('button', { name: 'Salvar documento' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Sua sessão expirou' })).toBeVisible();
    await conferirEditorIntacto(page, titulo, 'Texto que não pode se perder.');

    // Entrar de novo na outra aba e salvar AQUI, sem recarregar: o token CSRF
    // velho é renovado sozinho (web-05) e o documento é criado
    await entrar(outra, 'editor');
    await page.getByRole('button', { name: 'Salvar documento' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Documento criado (v1).' })).toBeVisible();
    await expect(page).toHaveURL(/\/app\/intranet\/editor\/\d+$/);
    // A faixa some sozinha: o editor que abre em /editor/:id pergunta o /me de
    // novo (o título da aba, web-18), e a sessão da mesma pessoa já voltou —
    // sem precisar de "Continuar" (que segue coberto em web-02 e web-15)
    await expect(page.locator('[data-teste="sessao-encerrada"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edna Editora' })).toBeVisible();
    await outra.close();
    vigia.conferir();
  });

  test('web-03: Sair com texto não salvo pergunta antes; Cancelar mantém a sessão e o texto', async ({
    page,
  }) => {
    await entrar(page, 'editor');
    const titulo = unico('Sair');
    await abrirEditorComTexto(page, titulo, 'Texto não salvo.');
    const dialogos: string[] = [];
    page.once('dialog', (d) => {
      dialogos.push(d.message());
      void d.dismiss();
    });
    await page.getByRole('button', { name: /Edna Editora/ }).click();
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect.poll(() => dialogos).toEqual(['Há alterações não salvas no documento. Sair mesmo assim?']);
    await conferirEditorIntacto(page, titulo, 'Texto não salvo.');
    expect((await page.request.get('/app/api/auth/me')).status()).toBe(200);
    // o menu fecha ao clicar em Sair
    await expect(page.locator('.dropdown-menu.show')).toHaveCount(0);

    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: /Edna Editora/ }).click();
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/app\/entrar$/);
    expect((await page.request.get('/app/api/auth/me')).status()).toBe(401);
  });

  test('web-06: 401 numa tela do módulo leva à faixa e a "Entrar de novo", que volta à tela', async ({
    page,
    context,
  }) => {
    const vigia = vigiar(context);
    vigia.permitir(/status of 401/);
    await entrar(page, 'editor');
    await page.goto('/app/intranet/documentos');
    await expect(page.getByRole('heading', { name: 'Documentos da Intranet' })).toBeVisible();
    const outra = await context.newPage();
    await outra.goto('/app/');
    expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
    await outra.close();
    await page.getByRole('main').getByRole('link', { name: 'Novo documento' }).click();
    await expect(page.getByRole('heading', { name: 'Sessão encerrada' })).toBeVisible();
    await expect(page.locator('[data-teste="sessao-encerrada"]')).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: 'Início' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Entrar de novo', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/entrar\?volta=%2Fintranet%2Feditor$/);
    await page.getByLabel('CPF, e-mail ou usuário').fill('e2e_editor');
    await page.getByLabel('Senha').fill('Admin@12345');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/app\/intranet\/editor$/);
    await expect(page.getByRole('heading', { name: 'Novo documento' })).toBeVisible();
    vigia.conferir();
  });
});

test('web-07: link aberto sem sessão volta ao endereço pedido depois de entrar; volta externa é ignorada', async ({
  page,
}) => {
  await page.goto('/app/intranet/documentos?q=E2E');
  await expect(page).toHaveURL(/\/app\/entrar\?volta=%2Fintranet%2Fdocumentos%3Fq%3DE2E$/);
  await page.getByLabel('CPF, e-mail ou usuário').fill('e2e_leitor');
  await page.getByLabel('Senha').fill('Admin@12345');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/intranet\/documentos\?q=E2E$/);
  await expect(page.getByRole('heading', { name: 'Documentos da Intranet' })).toBeVisible();

  // volta para fora do app (ou para a API) não é seguida
  await page.request.post('/app/api/auth/logout', {
    headers: {
      'x-csrf-token': ((await (await page.request.get('/app/api/auth/me')).json()) as { csrf: string }).csrf,
      origin: new URL(page.url()).origin,
    },
  });
  for (const volta of ['//terceiro.exemplo/x', '/api/auth/me', 'https://terceiro.exemplo/']) {
    await page.goto(`/app/entrar?volta=${encodeURIComponent(volta)}`);
    await page.getByLabel('CPF, e-mail ou usuário').fill('e2e_leitor');
    await page.getByLabel('Senha').fill('Admin@12345');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/app\/?$/);
    await page.request.post('/app/api/auth/logout', {
      headers: {
        'x-csrf-token': ((await (await page.request.get('/app/api/auth/me')).json()) as { csrf: string })
          .csrf,
        origin: new URL(page.url()).origin,
      },
    });
  }
});

test('web-08: menu do usuário fecha com Esc e com clique fora; o lateral do celular é um diálogo', async ({
  page,
}) => {
  await entrar(page, 'admin');
  await page.goto('/app/intranet/documentos');
  const botao = page.getByRole('button', { name: /Administrador/ });
  await botao.click();
  await expect(page.locator('.dropdown-menu.show')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.dropdown-menu.show')).toHaveCount(0);
  await expect(botao).toBeFocused();
  await botao.click();
  await page.getByRole('heading', { name: 'Documentos da Intranet' }).click();
  await expect(page.locator('.dropdown-menu.show')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 800 });
  const abrir = page.getByRole('button', { name: 'Menu do módulo' });
  await abrir.click();
  const dialogo = page.getByRole('dialog', { name: 'Menu: Intranet' });
  await expect(dialogo).toBeVisible();
  await expect(dialogo).toHaveAttribute('aria-modal', 'true');
  await expect(dialogo.getByRole('button', { name: 'Fechar' })).toBeFocused();
  // o Tab não sai do diálogo
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('.portal-sidebar'))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(abrir).toBeFocused();
});

test('web-09 e web-10: barra do editor com nomes acessíveis; títulos e caixa de link em português', async ({
  page,
}) => {
  await entrar(page, 'admin');
  await page.goto('/app/intranet/editor');
  // o editor do conteúdo (o da capa fica escondido até escolher uma capa)
  const barra = page.locator('.doc-editor-wrap:not(.doc-editor-cover) .ql-toolbar');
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
  await expect(barra.locator('.ql-align .ql-picker-item[data-value="center"]')).toHaveAttribute(
    'aria-label',
    'Centralizar',
  );
  await page.getByRole('textbox', { name: 'Conteúdo do documento' }).click();
  await page.keyboard.type('link');
  await page.keyboard.press('Shift+Home');
  await barra.getByRole('button', { name: 'Link', exact: true }).click();
  const caixa = page.locator('.ql-tooltip.ql-editing');
  await expect(caixa).toBeVisible();
  expect(await caixa.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"Informe o link:"');
  const campo = caixa.getByRole('textbox', { name: 'Endereço do link' });
  await expect(campo).toHaveAttribute('placeholder', 'https://exemplo.org.br');
  expect(await caixa.locator('a.ql-action').evaluate((el) => getComputedStyle(el, '::after').content)).toBe(
    '"Salvar"',
  );
});

test('web-14, fid-05: linha atual do histórico na cor da marca; layout "0" sem selo nem "capa: 0"', async ({
  page,
}) => {
  const banco = abrirBanco();
  const titulo = unico('Layout zero');
  let layout = 0;
  try {
    const [r] = (await banco.pool.query(
      "INSERT INTO intra_layouts (name, kind, page_size, orientation, active) VALUES ('0', 'both', 'A5', 'portrait', 1)",
    )) as unknown as [{ insertId: number }];
    layout = r.insertId;
    await entrar(page, 'admin');
    const criado = await chamarApi(page, 'POST', '/intranet/documentos', {
      titulo,
      conteudoHtml: '<p>x</p>',
      layoutId: layout,
      capaLayoutId: layout,
      capaHtml: '',
      fonte: '',
      tamanho: '',
      status: 'draft',
      publico: false,
      nota: '',
    });
    expect(criado.status).toBe(200);
    const id = (criado.json as { id: number }).id;

    await page.goto(`/app/intranet/documentos?q=${encodeURIComponent(titulo)}`);
    const linha = page.getByRole('row').filter({ hasText: titulo });
    await expect(linha.locator('[data-rotulo="Layout"]')).toHaveText('0');

    await page.goto(`/app/intranet/documentos/${id}/historico`);
    const atual = page.locator('tr.table-primary');
    await expect(atual.locator('[data-rotulo="Layout / capa / fonte"]')).toHaveText('0');
    const cores = await atual.evaluate((tr) => ({
      linha: getComputedStyle(tr).getPropertyValue('--bs-table-bg').trim(),
      marca: getComputedStyle(document.documentElement).getPropertyValue('--portal-primary-soft').trim(),
    }));
    expect(cores.linha).toBe(cores.marca);
    expect(cores.linha).not.toBe('#cfe2ff');
  } finally {
    await banco.pool.query('DELETE FROM intra_documents WHERE title = ?', [titulo]);
    if (layout) await banco.pool.query('DELETE FROM intra_layouts WHERE id = ?', [layout]);
    await banco.encerrar();
  }
});

test('fid-06: o v da visualização é lido como o (int) do PHP ("1abc" é a v1, "0x1" é a atual)', async ({
  page,
}) => {
  await entrar(page, 'admin');
  const titulo = unico('Versao v');
  const criado = await chamarApi(page, 'POST', '/intranet/documentos', {
    titulo, conteudoHtml: '<p>um</p>', layoutId: null, capaLayoutId: null, capaHtml: '', fonte: '', tamanho: '',
    status: 'draft', publico: false, nota: '',
  }); // prettier-ignore
  const id = (criado.json as { id: number }).id;
  for (const [v, esperado] of [
    ['1abc', 'v=1'],
    ['0x1', 'v=0'],
    ['1.5', 'v=1'],
  ] as const) {
    const pedido = page.waitForRequest((r) => r.url().includes(`/documentos/${id}/visualizacao`));
    await page.goto(`/app/intranet/documentos/${id}/ver?v=${encodeURIComponent(v)}`);
    expect((await pedido).url()).toMatch(new RegExp(`${esperado}$`));
  }
});

test('seg-07 e pdf-08: shell com noindex; nenhum .map servido nem apontado', async ({ page }) => {
  const r = await page.request.get('/app/publico/intranet/documento?token=00');
  expect(r.headers()['x-robots-tag']).toBe('noindex, nofollow');
  const html = await r.text();
  expect(html).toContain('<meta name="robots" content="noindex, nofollow"');
  const js = /src="(\/app\/assets\/index-[^"]+\.js)"/.exec(html)?.[1];
  expect(js).toBeTruthy();
  const codigo = await (await page.request.get(js!)).text();
  expect(codigo).not.toContain('sourceMappingURL');
  expect((await page.request.get(`${js}.map`)).status()).toBe(404);
});

test('web-11: versão nova publicada → aviso "Atualizar"; ao aceitar, a tela passa para a versão nova', async ({
  page,
}) => {
  test.skip(EXTERNO, 'muda o sw.js do build servido: só com a API do próprio e2e');
  const { readFileSync, writeFileSync } = await import('node:fs');
  const arquivo = new URL('../dist/sw.js', import.meta.url);
  const original = readFileSync(arquivo, 'utf8');
  try {
    await entrar(page, 'admin');
    // dentro do escopo do worker (/app/...): o "/app" sem barra fica fora dele
    await page.goto('/app/intranet/documentos');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    // a primeira carga instala o worker; a página passa a ser controlada depois de recarregar
    await expect
      .poll(async () => {
        await page.reload();
        return page.evaluate(() => !!navigator.serviceWorker.controller);
      })
      .toBe(true);
    // publica um service worker diferente (o mesmo código com um comentário a mais)
    writeFileSync(arquivo, `${original}\n// versão nova do e2e ${Date.now()}\n`);
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
    await expect(page.getByText('Há uma versão nova do sistema.')).toBeVisible({ timeout: 15_000 });
    expect(
      await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => !!r?.waiting)),
    ).toBe(true);
    // o worker novo assume e a página recarrega
    await Promise.all([
      page.waitForEvent('load'),
      page.getByRole('button', { name: 'Atualizar agora' }).click(),
    ]);
    await expect
      .poll(() =>
        page
          .evaluate(() =>
            navigator.serviceWorker
              .getRegistration()
              .then((r) => ({ esperando: !!r?.waiting, ativo: !!r?.active })),
          )
          .catch(() => null),
      )
      .toEqual({ esperando: false, ativo: true });
    await expect(page.getByText('Há uma versão nova do sistema.')).toHaveCount(0);
  } finally {
    writeFileSync(arquivo, original);
  }
});
