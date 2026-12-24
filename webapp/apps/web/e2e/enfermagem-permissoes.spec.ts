/**
 * Busca Fonada da CCIH — quem vê e quem faz o quê (EF1-EF5, EF38-EF45,
 * EF77; docs/porte-enfermagem.md §7.4): o menu de cada perfil (o closure do
 * modules/enfermagem/module.php), as telas e os botões escondidos ou
 * desabilitados (e a ação escondida recusada pela API), o módulo sem acesso
 * ou desativado, nada do módulo guardado no navegador (XE6), o celular de
 * 390 px e o teclado.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { NomeConta } from './apoio/contas';
import { PACIENTES, abrirFicha } from './apoio/enfermagem';
import { chamarApi, entrar, semRolagemHorizontal, vigiar } from './apoio/telas';

const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';

async function abrir(browser: Browser, conta: NomeConta, largura?: number): Promise<Page> {
  const contexto = await browser.newContext(
    largura
      ? { viewport: { width: largura, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }
      : {},
  );
  const page = await contexto.newPage();
  await entrar(page, conta);
  return page;
}

test('menu de cada perfil igual ao do PHP (EF3), mesmo vazio, e a recusa das telas sem a chave', async ({
  browser,
}) => {
  const casos: [NomeConta, string[], string][] = [
    [
      'enfCcih',
      ['Painel', 'Pacientes', 'Relatório', 'Roteiro', 'Importar', 'Listas'],
      '/app/enfermagem/roteiro',
    ],
    ['enfOperador', ['Painel', 'Pacientes', 'Relatório', 'Roteiro'], '/app/enfermagem/roteiro'],
    ['enfVisualizador', ['Painel', 'Pacientes', 'Relatório', 'Roteiro'], '/app/enfermagem/roteiro'],
    ['enfImportador', ['Importar'], '/app/enfermagem/importar'],
    ['enfListas', ['Listas'], '/app/enfermagem/listas'],
    ['enfSoExport', [], '/app/enfermagem'],
  ];
  for (const [conta, itens, tela] of casos) {
    const page = await abrir(browser, conta);
    const vigia = vigiar(page);
    await page.goto(tela);
    const menu = page.getByRole('complementary', { name: 'Menu: Enfermagem' });
    await expect(menu.locator('.portal-sidebar-heading'), conta).toHaveText(['Busca Fonada da CCIH']);
    await expect(menu.locator('.portal-sidebar-label'), conta).toHaveText(itens);
    await page.context().close();
    vigia.conferir();
  }

  // Só export: a seção sem itens e nenhuma tela (o Painel exige ccih.view, como o PHP).
  const soExport = await abrir(browser, 'enfSoExport');
  await soExport.goto('/app/enfermagem');
  await expect(soExport.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(soExport.getByText(SEM_PERMISSAO)).toBeVisible();
  await soExport.goto('/app/enfermagem/relatorio');
  await expect(soExport.getByText(SEM_PERMISSAO)).toBeVisible();
  await soExport.context().close();

  // Só import: as telas de leitura e as listas recusam.
  const importador = await abrir(browser, 'enfImportador');
  for (const tela of [
    '/app/enfermagem/pacientes',
    '/app/enfermagem/listas',
    '/app/enfermagem/cirurgias/nova',
  ]) {
    await importador.goto(tela);
    await expect(importador.getByText(SEM_PERMISSAO), tela).toBeVisible();
  }
  // Página desconhecida do módulo: o 404 do E/index.php.
  await importador.goto('/app/enfermagem/naoexiste');
  await expect(importador.getByText('Página não encontrada na Enfermagem.')).toBeVisible();
  await importador.context().close();
});

test('visualizador: tudo para ler, nada para gravar — e a API recusa a ação escondida', async ({
  browser,
}) => {
  const page = await abrir(browser, 'enfVisualizador');
  const vigia = vigiar(page);
  await page.goto('/app/enfermagem');
  await expect(page.getByRole('heading', { level: 1, name: 'Painel — Busca Fonada' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nova cirurgia' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Roteiro' }).first()).toBeVisible();

  await abrirFicha(page, PACIENTES.ligar);
  await expect(page.getByRole('link', { name: 'Editar' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Registrar tentativa' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Salvar questionário' })).toHaveCount(0);
  await expect(page.getByLabel('1. Febre ≥ 37,8 °C')).toBeDisabled();
  await expect(page.getByLabel('Data do contato')).toBeDisabled();
  await expect(page.getByText('Preenchida apenas pela enfermeira ou médico da CCIH.')).toBeVisible();
  await expect(page.getByLabel('Classificação (ANVISA)')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Salvar avaliação' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Excluir cirurgia' })).toHaveCount(0);
  // A ação escondida chamada à mão: 403.
  const id = /\/cirurgias\/(\d+)$/.exec(page.url())![1];
  const tentativa = await chamarApi(page, 'POST', `/enfermagem/cirurgias/${id}/tentativas`, {
    resultado: 'nao_atendeu',
  });
  expect(tentativa.status).toBe(403);
  const exclusao = await chamarApi(page, 'DELETE', `/enfermagem/cirurgias/${id}`, { confirmacao: 'EXCLUIR' });
  expect(exclusao.status).toBe(403);

  for (const tela of ['/app/enfermagem/cirurgias/nova', `/app/enfermagem/cirurgias/${id}/editar`]) {
    await page.goto(tela);
    await expect(page.getByText(SEM_PERMISSAO), tela).toBeVisible();
  }
  // O relatório com "Imprimir" (ccih.export).
  await page.goto('/app/enfermagem/relatorio');
  await expect(page.getByRole('button', { name: 'Imprimir' })).toBeVisible();
  await page.context().close();
  vigia.conferir();

  // Só ccih.view: o relatório sem "Imprimir" (EF77).
  const soVer = await abrir(browser, 'enfSoVer');
  await soVer.goto('/app/enfermagem/relatorio');
  await expect(soVer.getByRole('heading', { level: 1, name: 'Relatório de indicadores' })).toBeVisible();
  await expect(soVer.getByRole('button', { name: 'Imprimir' })).toHaveCount(0);
  await soVer.context().close();
});

test('ENF-24 operador: registra a ligação, mas a avaliação é só da CCIH', async ({ browser }) => {
  const page = await abrir(browser, 'enfOperador');
  const vigia = vigiar(page);
  await abrirFicha(page, PACIENTES.operador);
  await page.getByRole('button', { name: 'Registrar tentativa' }).click();
  await expect(
    page.locator('.portal-avisos .alert').filter({ hasText: 'Tentativa registrada.' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Salvar questionário' })).toBeVisible();
  await expect(page.getByText('Preenchida apenas pela enfermeira ou médico da CCIH.')).toBeVisible();
  await expect(page.getByLabel('Notificado?')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Excluir cirurgia' })).toBeVisible();
  const id = /\/cirurgias\/(\d+)$/.exec(page.url())![1];
  const avaliacao = await chamarApi(page, 'PUT', `/enfermagem/cirurgias/${id}/avaliacao`, {
    classificacao: 'sem_infeccao',
  });
  expect(avaliacao.status).toBe(403);
  await page.context().close();
  vigia.conferir();
});

test('ENF-31 sem acesso ao módulo e módulo desativado (EF1)', async ({ browser }) => {
  const page = await abrir(browser, 'semAcesso');
  await expect(page.locator('.portal-module-card').filter({ hasText: 'Enfermagem' })).toHaveCount(0);
  await page.goto('/app/enfermagem');
  await expect(page.getByText('Você não tem acesso a este módulo. Solicite ao administrador.')).toBeVisible();
  await page.context().close();

  // Desativado em Administração > Módulos: o /me diz e a API responde 404. Simulado
  // só nesta aba (sem mudar o banco, que os outros e2e em paralelo usam); sem o
  // service worker, para o /me passar pela interceptação do Playwright.
  const contexto = await browser.newContext({ serviceWorkers: 'block' });
  const ccih = await contexto.newPage();
  await entrar(ccih, 'enfCcih');
  await ccih.route('**/app/api/auth/me', async (rota) => {
    const resposta = await rota.fetch();
    const me = (await resposta.json()) as { modulos: { slug: string }[]; modulosDesativados: string[] };
    me.modulos = me.modulos.filter((m) => m.slug !== 'enfermagem');
    me.modulosDesativados = [...me.modulosDesativados, 'enfermagem'];
    await rota.fulfill({ response: resposta, json: me });
  });
  await ccih.goto('/app/enfermagem/pacientes');
  await expect(ccih.getByText('Módulo não encontrado ou desativado.')).toBeVisible();
  await expect(ccih.locator('table')).toHaveCount(0);
  await ccih.context().close();
});

test('nada do módulo no navegador (XE6): outra conta não vê a busca anterior e o service worker não guarda /api', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await page.goto('/app/enfermagem/pacientes');
  await page.getByLabel('Buscar').fill(PACIENTES.ligar);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByRole('link', { name: PACIENTES.ligar })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: /Pacientes/ })).toBeVisible();
  const emCache = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const nome of await caches.keys()) {
      const cache = await caches.open(nome);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls;
  });
  expect(emCache.filter((u) => u.includes('/app/api/'))).toEqual([]);

  // Sair e entrar com outra conta no mesmo navegador.
  await page.getByLabel('Buscar').fill(PACIENTES.ligar);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await page.getByRole('button', { name: /Cida CCIH/ }).click();
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/app\/entrar$/);
  await entrar(page, 'enfOperador');
  await page.goto('/app/enfermagem/pacientes');
  await expect(page.getByLabel('Buscar')).toHaveValue('');
  expect(page.url()).not.toContain('Ana');
  vigia.conferir();
});

test('ENF-32 celular (390 px): telas sem rolagem lateral, o discador pelo tel: e o menu do módulo', async ({
  browser,
}) => {
  const page = await abrir(browser, 'enfCcih', 390);
  const vigia = vigiar(page);
  for (const tela of [
    '/app/enfermagem',
    '/app/enfermagem/pacientes',
    '/app/enfermagem/relatorio',
    '/app/enfermagem/roteiro',
    '/app/enfermagem/importar',
    '/app/enfermagem/listas',
    '/app/enfermagem/cirurgias/nova',
  ]) {
    await page.goto(tela);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await semRolagemHorizontal(page);
  }
  // Na lista do celular, a data e o médico embaixo do nome.
  await page.goto('/app/enfermagem/pacientes');
  const linha = page.locator('tbody tr').filter({ hasText: PACIENTES.ligar });
  await expect(linha.locator('.d-md-none')).toBeVisible();
  await abrirFicha(page, PACIENTES.protese);
  await semRolagemHorizontal(page);
  await abrirFicha(page, PACIENTES.ligar);
  await expect(page.locator('dl').getByRole('link', { name: '00999990001' })).toHaveAttribute(
    'href',
    'tel:00999990001',
  );
  await semRolagemHorizontal(page);
  // O menu do módulo no celular.
  await page.getByRole('button', { name: 'Menu do módulo' }).click();
  const menu = page.getByRole('dialog', { name: 'Menu: Enfermagem' });
  await menu.getByRole('link', { name: 'Relatório' }).click();
  await expect(page).toHaveURL(/\/app\/enfermagem\/relatorio$/);
  await page.context().close();
  vigia.conferir();
});

test('teclado: buscar com Enter, abrir a ficha pelo link e voltar pelo botão', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'enfCcih');
  await page.goto('/app/enfermagem/pacientes');
  await page.getByLabel('Buscar').focus();
  await page.keyboard.type(PACIENTES.aguardando);
  await page.keyboard.press('Enter');
  const link = page.getByRole('link', { name: PACIENTES.aguardando, exact: true });
  await expect(link).toBeVisible();
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: PACIENTES.aguardando })).toBeVisible();
  // O título recebe o foco depois da navegação (o leitor de tela anuncia a tela).
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.getByRole('link', { name: 'Voltar para Pacientes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app\/enfermagem\/pacientes$/);
  await expect(page.getByLabel('Buscar')).toHaveValue(PACIENTES.aguardando);
  vigia.conferir();
});
