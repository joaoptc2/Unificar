/**
 * Documentos (parte 1) — quem vê e quem faz o quê (roteiro DOC-32 a DOC-38;
 * docs/porte-documentos.md, D5, D11, D12, D31–D35, X2): leitura e ciência
 * por setor, primeiro acesso, operador sem aprovação, as recusas na tela e
 * na API (a ação escondida também é recusada pelo servidor), o documento de
 * outro setor pelo endereço, o módulo sem acesso ou desativado e o celular.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { abrirBanco, comTrava } from './apoio/banco';
import { CONTAS, SENHA, type NomeConta } from './apoio/contas';
import { SEMEADOS, TRAVA_SETOR_ENFERMAGEM, idDoDocumento } from './apoio/documentos';
import { chamarApi, entrar, semRolagemHorizontal, unico, vigiar } from './apoio/telas';
import { aviso, criarDocumento, titulosDaLista } from './apoio/telasDocumentos';

async function idDe(titulo: string): Promise<number> {
  const banco = abrirBanco();
  try {
    return await idDoDocumento(banco.pool, titulo);
  } finally {
    await banco.encerrar();
  }
}

async function abrir(browser: Browser, conta: NomeConta): Promise<Page> {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await entrar(page, conta);
  return page;
}

test('DOC-32: Enfermagem vê só os da Enfermagem, sem criar nem editar, e dá ciência no POP', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docEnfermagem');
  await page.goto('/app/documentos/controlados?busca=exemplo');
  expect(await titulosDaLista(page)).toEqual([SEMEADOS.pop, SEMEADOS.protocolo]);
  await expect(page.getByText('2 setor(es) atribuído(s) a você')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Novo documento' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: `Editar ${SEMEADOS.pop}` })).toHaveCount(0);
  // O menu do módulo sem Layouts nem Configurações (sem as permissões).
  const menu = page.getByRole('complementary', { name: 'Menu: Documentos' });
  await expect(menu.getByRole('link', { name: 'Layouts de documentos' })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Configurações do módulo' })).toHaveCount(0);

  await page.getByRole('link', { name: SEMEADOS.pop, exact: true }).click();
  const acoes = page.getByRole('region', { name: 'Ações', exact: true });
  await expect(acoes.getByRole('link', { name: 'Editar' })).toHaveCount(0);
  await expect(acoes.getByRole('button', { name: 'Remover' })).toHaveCount(0);
  // Sem documents.export: "Visualizar", sem "Imprimir / PDF" no quadro do documento.
  const quadro = page.getByRole('region', { name: 'Documento', exact: true });
  await expect(quadro.getByRole('link', { name: 'Visualizar' })).toBeVisible();
  await expect(quadro.getByRole('link', { name: 'Imprimir / PDF' })).toHaveCount(0);

  const ciencia = page.getByRole('region', { name: /Ciência do documento/ });
  await ciencia.getByRole('button', { name: 'Confirmar que li este documento' }).click();
  await expect(aviso(page, 'Ciência registrada.')).toBeVisible();
  await expect(ciencia.getByRole('button', { name: 'Confirmar que li este documento' })).toHaveCount(0);
  await expect(ciencia.getByText('Você já confirmou ciência deste documento.')).toBeVisible();
  const linha = ciencia.locator('tbody tr').filter({ hasText: 'Enzo Enfermagem (e2e)' });
  await expect(linha.locator('td[data-rotulo="Versão"]')).toHaveText('v1');
  await expect(linha.locator('td[data-rotulo="Data"]')).toHaveText(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
  await expect(page.getByRole('region', { name: 'Histórico de modificações' })).toContainText(
    'Ciência registrada',
  );
  vigia.conferir();
});

test('DOC-34: primeiro acesso — troca de senha antes de tudo, depois a ciência no POP', async ({ page }) => {
  const vigia = vigiar(page);
  // Sem sessão, o /me responde 401 e a tela vai para o login.
  vigia.permitir(/status of 401/);
  const pop = await idDe(SEMEADOS.pop);
  await page.goto(`/app/documentos/${pop}`);
  await expect(page).toHaveURL(/\/app\/entrar/);
  await page.getByLabel('CPF, e-mail ou usuário').fill(CONTAS.docPrimeiro.usuario);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/trocar-senha/);
  await expect(page.getByText('Você precisa definir uma nova senha antes de continuar.')).toBeVisible();
  // Nenhuma tela abre antes da troca.
  await page.goto('/app/documentos/controlados');
  await expect(page).toHaveURL(/\/app\/trocar-senha/);
  await page.getByLabel('Nova senha', { exact: true }).fill('Primeiro@Acesso2026');
  await page.getByLabel('Confirme a nova senha').fill('Primeiro@Acesso2026');
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  await expect(page).toHaveURL(/\/app\/documentos\/controlados$/);
  await page.goto('/app/documentos/controlados?busca=exemplo');
  expect(await titulosDaLista(page)).toEqual([SEMEADOS.pop, SEMEADOS.protocolo]);
  await page.getByRole('link', { name: SEMEADOS.pop, exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar que li este documento' }).click();
  await expect(aviso(page, 'Ciência registrada.')).toBeVisible();
  await expect(page.getByRole('region', { name: /Ciência do documento/ }).locator('tbody')).toContainText(
    'Ana Primeiro Acesso (e2e)',
  );
  vigia.conferir();
});

test('DOC-35: sem a permissão, editar e criar dão "Acesso negado" e a API recusa (403)', async ({ page }) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 403/);
  const pop = await idDe(SEMEADOS.pop);
  await entrar(page, 'docEnfermagem');
  for (const caminho of [
    `/app/documentos/${pop}/editar`,
    '/app/documentos/novo',
    '/app/documentos/novo?tipo=nao-controlado',
  ]) {
    await page.goto(caminho);
    await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
    await expect(
      page.getByText('Você não tem permissão para esta ação. Solicite ao administrador.'),
    ).toBeVisible();
  }
  // As ações também, pela API, com a sessão e o CSRF da tela.
  for (const [metodo, caminho] of [
    ['GET', `/documentos/documentos/${pop}/formulario`],
    ['GET', '/documentos/formulario'],
    ['POST', `/documentos/documentos/${pop}/aprovar`],
    ['POST', `/documentos/documentos/${pop}/devolver`],
    ['POST', `/documentos/documentos/${pop}/marcar-revisado`],
    ['POST', `/documentos/documentos/${pop}/enviar-para-revisao`],
    ['DELETE', `/documentos/documentos/${pop}`],
    ['GET', `/documentos/documentos/${pop}/pdf`],
    ['GET', '/documentos/configuracao/setores'],
  ] as const) {
    expect((await chamarApi(page, metodo, caminho)).status, `${metodo} ${caminho}`).toBe(403);
  }
  // Nada mudou no POP.
  await page.goto(`/app/documentos/${pop}`);
  await expect(page.getByLabel('Situação do documento')).toContainText('Aprovado');
  vigia.conferir();
});

test('DOC-36: documento de outro setor pelo endereço — "Documento não encontrado." e 404 na API (X2)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await comTrava(TRAVA_SETOR_ENFERMAGEM, async () => {
    const vigia = vigiar(page);
    vigia.permitir(/status of 404/);
    const pop = await idDe(SEMEADOS.pop);
    await entrar(page, 'docRh');
    await page.goto(`/app/documentos/${pop}`);
    await expect(page).toHaveURL(/\/app\/documentos\/controlados$/);
    await expect(aviso(page, 'Documento não encontrado.')).toBeVisible();
    // A lista do RH não traz nenhum controlado de exemplo; nos não controlados, o comunicado do Geral.
    await page.goto('/app/documentos/controlados?busca=exemplo');
    await expect(page.getByText('Nenhum documento controlado encontrado.')).toBeVisible();
    await page.goto('/app/documentos/nao-controlados?busca=exemplo');
    expect(await titulosDaLista(page)).toEqual([SEMEADOS.comunicado]);
    // O papel e o download também não abrem; remover (o RH tem documents.delete) responde 404.
    await page.goto(`/app/documentos/${pop}/papel`);
    await expect(page).toHaveURL(/\/app\/documentos\/controlados$/);
    await expect(aviso(page, 'Documento não encontrado.')).toBeVisible();
    const download = await page.request.get(`/app/api/documentos/documentos/${pop}/arquivo`, {
      maxRedirects: 0,
    });
    expect(download.status()).toBe(303);
    expect(download.headers()['location']).toMatch(
      /\/app\/documentos\/controlados\?aviso=arquivo-nao-encontrado$/,
    );
    expect((await chamarApi(page, 'DELETE', `/documentos/documentos/${pop}`)).status).toBe(404);
    expect((await chamarApi(page, 'POST', `/documentos/documentos/${pop}/ciencia`)).status).toBe(404);
    expect((await chamarApi(page, 'GET', `/documentos/documentos/${pop}`)).status).toBe(404);
    // O endereço do 303 mostra o aviso do mapa fixo (nunca texto vindo da URL).
    await page.goto('/app/documentos/controlados?aviso=documento-nao-encontrado');
    await expect(page).toHaveURL(/\/app\/documentos\/controlados$/);
    await expect(aviso(page, 'Documento não encontrado.')).toBeVisible();
    await page.goto('/app/documentos/controlados?aviso=%3Cb%3Einventado%3C%2Fb%3E');
    await expect(page).toHaveURL(/\/app\/documentos\/controlados$/);
    await expect(page.locator('.portal-avisos')).toHaveCount(0);
    vigia.conferir();
  });
});

test('DOC-37: sem acesso ao módulo — "Acesso negado" no módulo e na configuração; API 403', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 403/);
  await entrar(page, 'semAcesso');
  await expect(page.getByRole('main').getByRole('link', { name: /Documentos/ })).toHaveCount(0);
  for (const caminho of ['/app/documentos', '/app/documentos/controlados', '/app/documentos/notificacoes']) {
    await page.goto(caminho);
    await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
    await expect(
      page.getByText('Você não tem acesso a este módulo. Solicite ao administrador.'),
    ).toBeVisible();
  }
  await page.goto('/app/admin/documentos');
  await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(page.getByText('Você não tem permissão para configurar este módulo.')).toBeVisible();
  for (const caminho of [
    '/documentos/documentos/controlados',
    '/documentos/notificacoes/contagem',
    '/documentos/setor-em-foco',
    '/documentos/configuracao/setores',
  ]) {
    expect((await chamarApi(page, 'GET', caminho)).status, caminho).toBe(403);
  }
  vigia.conferir();
});

test('operador: cria sem poder publicar ("Status inicial" sem Aprovado) e não edita nem remove', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const titulo = unico('Do operador');
  await entrar(page, 'docOperador');
  await page.goto('/app/documentos/novo');
  const status = page.getByRole('combobox', { name: 'Status inicial' });
  await expect(status.locator('option')).toHaveText(['Rascunho', 'Enviar para revisão']);
  await expect(status).toHaveValue('pending_review');
  await expect(page.getByText('A publicação depende da aprovação de um gestor.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Título' }).fill(titulo);
  await page.getByLabel('Categoria').selectOption('POPs');
  await page.getByLabel('Validade').fill('2030-01-31');
  await page.getByText('Escrever no sistema', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Texto do documento' }).click();
  await page.keyboard.type('Rascunho inventado do operador.');
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Documento cadastrado com sucesso!')).toBeVisible();
  await expect(page.getByLabel('Situação do documento')).toContainText('Em revisão');
  const acoes = page.getByRole('region', { name: 'Ações', exact: true });
  await expect(acoes.getByRole('button', { name: 'Aprovar' })).toHaveCount(0);
  await expect(acoes.getByRole('link', { name: 'Editar' })).toHaveCount(0);
  await expect(acoes.getByRole('button', { name: 'Remover' })).toHaveCount(0);
  // Pedir "approved" direto pela API não publica (sem documents.approve vira "Em revisão", D47).
  const id = await criarDocumento(page, {
    titulo: unico('Operador forçando'),
    validade: '2030-01-31',
    status: 'approved',
  });
  const r = await chamarApi(page, 'GET', `/documentos/documentos/${id}`);
  expect((r.json as { documento: { status: string } }).documento.status).toBe('pending_review');
  vigia.permitir(/status of 403/);
  expect((await chamarApi(page, 'POST', `/documentos/documentos/${id}/aprovar`)).status).toBe(403);
  // Com documents.export: o quadro do documento oferece "Imprimir / PDF".
  await page.goto(`/app/documentos/${id}`);
  await expect(
    page
      .getByRole('region', { name: 'Documento', exact: true })
      .getByRole('link', { name: 'Imprimir / PDF' }),
  ).toBeVisible();
  vigia.conferir();
});

test('só sectors.view: a configuração em leitura — sem Novo setor, sem salvar usuários, sem a aba Categorias', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 403/);
  await entrar(page, 'docSetores');
  await page.goto('/app/admin/documentos');
  await expect(page).toHaveURL(/\/app\/admin\/documentos\/setores$/);
  const abas = page.getByRole('navigation', { name: 'Abas da configuração' });
  await expect(abas.getByRole('link')).toHaveText(['Setores']);
  await expect(page.getByRole('button', { name: 'Novo setor' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Editar o setor/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Remover o setor/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Usuários do setor Enfermagem' }).click();
  await expect(
    page.getByText('Você pode consultar os usuários deste setor, mas não alterá-los'),
  ).toBeVisible();
  await expect(page.getByLabel('Enzo Enfermagem (e2e)', { exact: true })).toBeChecked();
  await expect(page.getByLabel('Enzo Enfermagem (e2e)', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Salvar usuários do setor' })).toHaveCount(0);
  await page.goto('/app/admin/documentos/categorias');
  await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(page.getByText('Você não tem permissão para esta configuração.')).toBeVisible();
  // Sem documents.view, o módulo em si: o painel abre, a lista não.
  await page.goto('/app/documentos/controlados');
  await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  expect(
    (await chamarApi(page, 'POST', '/documentos/configuracao/setores', { nome: 'E2E recusado' })).status,
  ).toBe(403);
  vigia.conferir();
});

// Desliga os Documentos no banco: roda depois de todos os outros (playwright.config.ts).
test(
  'módulo desativado: 404 nas telas, no painel e na API; volta ao ativar',
  {
    tag: '@modulo-desligado',
  },
  async ({ browser }) => {
    const banco = abrirBanco();
    const qualidade = await abrir(browser, 'docQualidade');
    const vigia = vigiar(qualidade.context());
    vigia.permitir(/status of 404/);
    try {
      await banco.pool.query("UPDATE modules SET active = 0 WHERE slug = 'documentos'");
      for (const caminho of ['/app/documentos/controlados', '/app/documentos/novo']) {
        await qualidade.goto(caminho);
        await expect(qualidade.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
        await expect(qualidade.getByText('Módulo não encontrado ou desativado.')).toBeVisible();
      }
      await qualidade.goto('/app/admin/documentos');
      await expect(qualidade.getByText('Este módulo não possui painel de configuração.')).toBeVisible();
      expect((await chamarApi(qualidade, 'GET', '/documentos/documentos/controlados')).status).toBe(404);
      // Desativado vem antes de "sem acesso" (index.php).
      const sem = await abrir(browser, 'semAcesso');
      const vigiaSem = vigiar(sem.context());
      vigiaSem.permitir(/status of 404/);
      await sem.goto('/app/documentos/controlados');
      await expect(sem.getByText('Módulo não encontrado ou desativado.')).toBeVisible();
      await expect(sem.getByText('Você não tem acesso a este módulo.')).toHaveCount(0);
      vigiaSem.conferir();
      await sem.context().close();
    } finally {
      await banco.pool.query("UPDATE modules SET active = 1 WHERE slug = 'documentos'");
      await banco.encerrar();
    }
    await qualidade.goto('/app/documentos/controlados');
    await expect(qualidade.getByRole('heading', { level: 1, name: 'Documentos controlados' })).toBeVisible();
    vigia.conferir();
    await qualidade.context().close();
  },
);

test.describe('DOC-38: celular (390 px)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('menu pelo botão, listas, documento e papel cabem na tela; ciência e impressão pelo toque', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    const protocolo = await idDe(SEMEADOS.protocolo);
    await entrar(page, 'docEnfermagem');
    await page.goto('/app/documentos/controlados');
    await page.getByRole('button', { name: 'Menu do módulo' }).click();
    const lateral = page.getByRole('dialog', { name: 'Menu: Documentos' });
    await expect(lateral.getByRole('link', { name: 'Documentos controlados' })).toBeVisible();
    await lateral.getByRole('link', { name: 'Documentos não controlados' }).click();
    await expect(page).toHaveURL(/\/app\/documentos\/nao-controlados$/);
    await expect(lateral).toBeHidden();
    // Tocar no item da página em que se está também fecha o menu (no PHP o
    // link recarrega a página). Achado no roteiro (DOC-38): o caminho não
    // mudava e o menu ficava aberto por cima da lista.
    await page.getByRole('button', { name: 'Menu do módulo' }).click();
    await expect(lateral).toBeVisible();
    await lateral.getByRole('link', { name: 'Documentos não controlados' }).click();
    await expect(page).toHaveURL(/\/app\/documentos\/nao-controlados$/);
    await expect(lateral).toBeHidden();
    for (const caminho of [
      '/app/documentos/controlados',
      '/app/documentos/nao-controlados',
      '/app/documentos/notificacoes',
      `/app/documentos/${protocolo}`,
    ]) {
      await page.goto(caminho);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await semRolagemHorizontal(page);
    }
    // A lista vira cartões com o rótulo de cada coluna.
    await page.goto('/app/documentos/controlados?busca=exemplo');
    const linha = page.locator('table.tabela-empilhada tbody tr').filter({ hasText: SEMEADOS.protocolo });
    await expect(linha.locator('td[data-rotulo="Situação"]')).toBeVisible();
    await semRolagemHorizontal(page);

    await page.goto(`/app/documentos/${protocolo}`);
    await page.getByRole('button', { name: 'Confirmar que li este documento' }).tap();
    await expect(aviso(page, 'Ciência registrada.')).toBeVisible();
    const [papel] = await Promise.all([
      page.context().waitForEvent('page'),
      page.locator('.page-header').getByRole('link', { name: 'Imprimir / PDF' }).tap(),
    ]);
    await expect(
      papel
        .frameLocator('iframe.papel-quadro')
        .getByText('Prevenção de quedas')
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    // Sem documents.export: o papel abre, sem os botões de imprimir e baixar o PDF.
    const barra = papel.getByRole('toolbar', { name: 'Ações do documento' });
    await expect(barra.getByRole('button', { name: 'Imprimir / Salvar em PDF' })).toHaveCount(0);
    await expect(barra.getByRole('button', { name: 'Baixar PDF' })).toHaveCount(0);
    await semRolagemHorizontal(papel);
    vigia.conferir();
  });
});

test('service worker: nenhuma resposta da API de Documentos (nem download) fica em cache', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos/nao-controlados?busca=exemplo');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  // Navegações e pedidos já com o service worker no controle.
  await page.reload();
  await page.goto('/app/documentos/controlados?busca=exemplo');
  const pop = await idDe(SEMEADOS.pop);
  await page.goto(`/app/documentos/${pop}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(SEMEADOS.pop);
  const id = await criarDocumento(
    page,
    { titulo: unico('Cache'), controlado: '0' },
    {
      name: 'cache.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Texto fictício.\n'),
    },
  );
  await page.goto(`/app/documentos/${id}`);
  const baixou = page.waitForEvent('download');
  await page
    .getByRole('region', { name: 'Arquivo', exact: true })
    .getByRole('link', { name: 'Baixar', exact: true })
    .click();
  await baixou;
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
  vigia.conferir();
});
