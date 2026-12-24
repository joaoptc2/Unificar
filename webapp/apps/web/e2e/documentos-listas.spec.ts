/**
 * Documentos (parte 1) — listas, setor em foco, menu, CSV, paginação e
 * notificações (docs/porte-documentos.md, D4, D13–D30, D117–D121; roteiro
 * DOC-01, DOC-02, DOC-03). Os documentos de exemplo são os do preparo
 * (apoio/documentos.ts); a busca "exemplo" isola os semeados dos que outros
 * testes criam ("E2E ...").
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco, comTrava } from './apoio/banco';
import { CONTAS } from './apoio/contas';
import { NOTIFICACOES_SEMEADAS, SEMEADOS, idDoSetor } from './apoio/documentos';
import { entrar, vigiar } from './apoio/telas';
import { aviso, filtrar, focarSetor, titulosDaLista } from './apoio/telasDocumentos';

test('DOC-01: menu do módulo — completo, nas posições do PHP (DI2)', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos');
  // A entrada do módulo é o Dashboard (DI86; porte-documentos-parte2.md, §14).
  await expect(page).toHaveURL(/\/app\/documentos$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page).toHaveTitle(/^Dashboard — /);

  const menu = page.getByRole('complementary', { name: 'Menu: Documentos' });
  const rotulos = await menu.locator('.portal-sidebar-label').allInnerTexts();
  // A conta tem dashboard.view, indicators.view e actions.view (o perfil da
  // Qualidade): o menu é o do PHP, sem exclusões (porte-documentos-parte2.md, §3.3).
  expect(rotulos).toEqual([
    'Dashboard',
    'Documentos controlados',
    'Documentos não controlados',
    'Indicadores',
    'Planos de Ação',
    'Layouts de documentos',
    'Configurações do módulo',
  ]);
  await expect(menu.locator('.portal-sidebar-heading')).toHaveText([
    'Principal',
    'Padronização',
    'Configuração',
  ]);
  // Nenhum link do menu (nem da tela) aponta para o PHP.
  for (const href of await page.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href'))))
    expect(href).not.toMatch(/index\.php/);
  const destinos: [string, string][] = [
    ['Dashboard', '/app/documentos'],
    ['Documentos controlados', '/app/documentos/controlados'],
    ['Documentos não controlados', '/app/documentos/nao-controlados'],
    ['Indicadores', '/app/documentos/indicadores'],
    ['Planos de Ação', '/app/documentos/planos-de-acao'],
    ['Layouts de documentos', '/app/admin/layouts'],
    ['Configurações do módulo', '/app/admin/documentos'],
  ];
  for (const [nome, href] of destinos)
    await expect(menu.getByRole('link', { name: nome, exact: true })).toHaveAttribute('href', href);
  await expect(menu.getByRole('link', { name: 'Dashboard' })).toHaveClass(/active/);
  await expect(menu.getByRole('link', { name: 'Documentos controlados' })).not.toHaveClass(/active/);

  await menu.getByRole('link', { name: 'Documentos não controlados' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Documentos não controlados' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Documentos não controlados' })).toHaveClass(/active/);
  // Indicadores e Planos de Ação: as telas da parte 2, com o item do menu aceso.
  for (const [url, titulo, item] of [
    ['/app/documentos/indicadores', 'Indicadores', 'Indicadores'],
    ['/app/documentos/planos-de-acao', 'Planos de Ação', 'Planos de Ação'],
  ] as const) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1, name: titulo }), url).toBeVisible();
    await expect(menu.getByRole('link', { name: item, exact: true }), url).toHaveClass(/active/);
    await expect(page.getByText('Documento não encontrado'), url).toHaveCount(0);
  }
  // Um endereço desconhecido sob indicadores: a página desconhecida do módulo.
  await page.goto('/app/documentos/indicadores/xyz/abc');
  await expect(page.getByText('Página não encontrada neste módulo.')).toBeVisible();
  vigia.conferir();
});

test('DOC-02: setor em foco — Enfermagem filtra a lista; "Todos os setores" volta', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos/controlados?busca=exemplo');
  await expect(page.getByText('Sem filtro de setor')).toBeVisible();
  await expect(page.getByLabel('Setor em foco:')).toHaveValue('0');
  expect(await titulosDaLista(page)).toHaveLength(4);

  await focarSetor(page, 'Enfermagem (ENF)');
  await expect(page.getByText('Filtrando por: Enfermagem')).toBeVisible();
  await expect.poll(() => titulosDaLista(page)).toEqual([SEMEADOS.pop, SEMEADOS.protocolo]);
  // O formulário já vem com o setor em foco (D39).
  await page.getByRole('link', { name: 'Novo documento' }).first().click();
  await expect(page.getByLabel('Setor', { exact: true })).toHaveValue(String(await setorEnfermagem()));
  await page.getByRole('link', { name: 'Cancelar' }).click();

  await focarSetor(page, 'Todos os setores');
  await expect(page.getByText('Sem filtro de setor')).toBeVisible();
  await page.goto('/app/documentos/controlados?busca=exemplo');
  expect(await titulosDaLista(page)).toHaveLength(4);
  vigia.conferir();
});

async function setorEnfermagem(): Promise<number> {
  const banco = abrirBanco();
  try {
    return await idDoSetor(banco.pool, 'Enfermagem');
  } finally {
    await banco.encerrar();
  }
}

test('DOC-03: colunas, situações, filtros de validade e status, busca e CSV baixado', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos/controlados');
  await filtrar(page, { busca: 'exemplo' });
  await expect(page).toHaveURL(/busca=exemplo/);
  const tabela = page.locator('table.tabela-empilhada');
  await expect(tabela.locator('thead th')).toHaveText([
    'Documento',
    'Categoria',
    'Setor',
    'Validade',
    'Status',
    'Situação',
    'Ações',
  ]);
  // Ordem: validade crescente (D22). Com poll: a lista mostra as linhas
  // anteriores (keepPreviousData) até a resposta da busca chegar — sem ele, o
  // teste lia a lista sem filtro quando a resposta demorava um pouco mais.
  await expect
    .poll(() => titulosDaLista(page))
    .toEqual([SEMEADOS.plano, SEMEADOS.alvara, SEMEADOS.pop, SEMEADOS.protocolo]);
  const linhaPlano = tabela.locator('tbody tr').filter({ hasText: SEMEADOS.plano });
  await expect(linhaPlano.locator('td[data-rotulo="Situação"]')).toHaveText('Vencido há 9 dias');
  await expect(linhaPlano.locator('td[data-rotulo="Status"]')).toHaveText('Vencido');
  await expect(linhaPlano.getByRole('link', { name: /^Ver / })).toBeVisible();
  await expect(linhaPlano.getByRole('link', { name: /^Editar / })).toBeVisible();
  await expect(linhaPlano.getByRole('link', { name: /^Imprimir \/ PDF/ })).toHaveAttribute(
    'target',
    '_blank',
  );
  const linhaAlvara = tabela.locator('tbody tr').filter({ hasText: SEMEADOS.alvara });
  await expect(linhaAlvara.locator('td[data-rotulo="Situação"]')).toHaveText('Vence em 20 dias');
  await expect(
    tabela.locator('tbody tr').filter({ hasText: SEMEADOS.pop }).locator('td[data-rotulo="Situação"]'),
  ).toHaveText(/^Válido \(\d+ dias\)$/);
  await expect(page.getByText(/^Total:\s*4$/)).toBeVisible();

  await filtrar(page, { validade: 'Vencidos' });
  await expect.poll(() => titulosDaLista(page)).toEqual([SEMEADOS.plano]);
  await filtrar(page, { validade: 'Vencendo' });
  await expect.poll(() => titulosDaLista(page)).toEqual([SEMEADOS.alvara]);
  await filtrar(page, { validade: 'Todos' });
  await expect.poll(() => titulosDaLista(page)).toHaveLength(4);
  await filtrar(page, { status: 'Em revisão' });
  await expect.poll(() => titulosDaLista(page)).toEqual([SEMEADOS.protocolo]);
  await filtrar(page, { status: 'Todos', busca: 'POP-ENF' });
  await expect.poll(() => titulosDaLista(page)).toEqual([SEMEADOS.pop]);
  // Voltar no navegador repõe o filtro anterior na tela (a URL manda).
  await page.goBack();
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('pending_review');
  await expect.poll(() => titulosDaLista(page)).toEqual([SEMEADOS.protocolo]);

  // Filtro que não acha nada: a lista vazia do PHP, com "Cadastrar".
  await filtrar(page, { status: 'Todos', busca: 'nada-com-este-texto' });
  await expect(page.getByText('Nenhum documento controlado encontrado.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cadastrar' })).toBeVisible();

  // CSV com os filtros da tela (busca POP-ENF).
  await filtrar(page, { busca: 'POP-ENF' });
  const baixou = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV' }).click();
  const csv = await baixou;
  expect(csv.suggestedFilename()).toMatch(/^documentos_controlados_\d{8}_\d{6}\.csv$/);
  const corpo = await readFile(await csv.path(), 'utf8');
  expect(
    corpo.startsWith(
      '﻿Código;Título;Categoria;Setor;Responsável;Validade;Status;Situação;Origem;Arquivo;Versão;"Cadastrado em"\n',
    ),
  ).toBe(true);
  expect(corpo).toContain('POP-ENF-001;');
  expect(corpo).not.toContain('PRT-ENF-002');
  vigia.conferir();
});

test('não controlados: colunas, origem "Editor · v1", remover com a confirmação do PHP e CSV', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos/nao-controlados?busca=exemplo');
  const tabela = page.locator('table.tabela-empilhada');
  await expect(tabela.locator('thead th')).toHaveText([
    'Documento',
    'Categoria',
    'Setor',
    'Responsável',
    'Origem',
    'Atualizado',
    'Ações',
  ]);
  const linha = tabela.locator('tbody tr').filter({ hasText: SEMEADOS.comunicado });
  await expect(linha.locator('td[data-rotulo="Origem"]')).toHaveText('Editor · v1');
  await expect(linha.locator('td[data-rotulo="Setor"]')).toHaveText('Geral');
  await expect(linha.locator('td[data-rotulo="Atualizado"]')).toHaveText(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
  // Remover, cancelando a confirmação: nada muda.
  page.once('dialog', (d) => {
    expect(d.message()).toBe('Remover este documento?');
    void d.dismiss();
  });
  await linha.getByRole('button', { name: `Remover ${SEMEADOS.comunicado}` }).click();
  await expect(linha).toBeVisible();
  const baixou = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV' }).click();
  const csv = await baixou;
  expect(csv.suggestedFilename()).toMatch(/^documentos_nao_controlados_\d{8}_\d{6}\.csv$/);
  const corpo = await readFile(await csv.path(), 'utf8');
  expect(corpo.split('\n')[0]).toBe(
    '﻿Código;Título;Categoria;Setor;Responsável;Origem;Arquivo;Versão;"Cadastrado em"',
  );
  vigia.conferir();
});

test('paginação de 20 (D23): «, números, », os filtros preservados e a página na URL', async ({ page }) => {
  const banco = abrirBanco();
  const titulos = Array.from({ length: 23 }, (_, i) => `E2E Paginação ${String(i + 1).padStart(2, '0')}`);
  try {
    const ccih = await idDoSetor(banco.pool, 'CCIH');
    for (const t of titulos) {
      await banco.pool.query(
        `INSERT INTO doc_documents (hospital_id, sector_id, status, is_controlled, title, category, confidentiality, source, content_html, created_at, updated_at)
         VALUES (1, ?, 'approved', 0, ?, 'Outros', 'internal', 'editor', '<p>x</p>', NOW(), NOW())`,
        [ccih, t],
      );
    }
    const vigia = vigiar(page);
    await entrar(page, 'docQualidade');
    await page.goto('/app/documentos/nao-controlados?busca=E2E+Pagina');
    await expect(page.getByText(/^Total:\s*23$/)).toBeVisible();
    expect(await titulosDaLista(page)).toEqual(titulos.slice(0, 20));
    const paginas = page.getByRole('navigation', { name: 'Páginas de documentos não controlados' });
    await expect(paginas.locator('.page-item')).toHaveText(['«', '1', '2', '»']);
    await expect(paginas.locator('.page-item.active')).toHaveText('1');
    await paginas.getByRole('link', { name: '2' }).click();
    await expect(page).toHaveURL(/busca=E2E\+Pagina.*pagina=2|pagina=2.*busca=E2E\+Pagina/);
    await expect.poll(() => titulosDaLista(page)).toEqual(titulos.slice(20));
    await expect(paginas.locator('.page-item.active')).toHaveText('2');
    // Página além do fim vira a última (paginate do PHP).
    await page.goto('/app/documentos/nao-controlados?busca=E2E+Pagina&pagina=99');
    await expect.poll(() => titulosDaLista(page)).toEqual(titulos.slice(20));
    vigia.conferir();
  } finally {
    await banco.pool.query("DELETE FROM doc_documents WHERE title LIKE 'E2E Paginação %'");
    await banco.encerrar();
  }
});

// As notificações da Qualidade e da Enfermagem são também as do cron do PHP em
// documentos-interoperacao (outro worker): a trava faz um esperar o outro.
const TRAVA_NOTIFICACOES = 'notificacoes-documentos';

test('notificações do módulo: o sino unificado no topo, abas, marcar como lida, remover e marcar todas', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await comTrava(TRAVA_NOTIFICACOES, () => notificacoesDoModulo(page));
});

async function notificacoesDoModulo(page: Page): Promise<void> {
  const vigia = vigiar(page);
  await entrar(page, 'docQualidade');
  await page.goto('/app/documentos/controlados');
  // O contador do topo é o do sino unificado (docs/porte-nucleo.md NC12): as
  // não lidas de todos os módulos — aqui só as três semeadas de Documentos.
  const sino = page.getByRole('button', { name: /^Notificações/ });
  await expect(sino).toHaveAccessibleName('Notificações: 2 não lidas');
  await expect(page.locator('[data-teste="contador-do-sino"]')).toHaveText('2');
  await page.goto('/app/documentos/notificacoes');
  await expect(page.getByRole('heading', { level: 1, name: 'Notificações' })).toBeVisible();
  const itens = page.locator('ul.list-group > li');
  await expect(itens).toHaveCount(3);
  await expect(itens.first()).toContainText(NOTIFICACOES_SEMEADAS.vencido);

  await page.getByRole('link', { name: 'Não lidas', exact: true }).click();
  await expect(itens).toHaveCount(2);
  await page.getByRole('link', { name: 'Lidas', exact: true }).click();
  await expect(itens).toHaveCount(1);
  await expect(itens.first()).toContainText(NOTIFICACOES_SEMEADAS.lida);
  await page.getByRole('link', { name: 'Todas', exact: true }).click();

  await itens
    .filter({ hasText: NOTIFICACOES_SEMEADAS.vencendo })
    .getByRole('button', { name: 'Marcar como lida' })
    .click();
  await expect(page.locator('[data-teste="contador-do-sino"]')).toHaveText('1');
  await expect(
    itens
      .filter({ hasText: NOTIFICACOES_SEMEADAS.vencendo })
      .getByRole('button', { name: 'Marcar como lida' }),
  ).toHaveCount(0);

  page.once('dialog', (d) => {
    expect(d.message()).toBe('Remover esta notificação?');
    void d.accept();
  });
  await itens
    .filter({ hasText: NOTIFICACOES_SEMEADAS.lida })
    .getByRole('button', { name: 'Remover' })
    .click();
  await expect(itens).toHaveCount(2);

  await page.getByRole('button', { name: 'Marcar todas como lidas' }).click();
  await expect(aviso(page, 'Todas as notificações foram marcadas como lidas.')).toBeVisible();
  await expect(page.locator('[data-teste="contador-do-sino"]')).toHaveCount(0);
  await expect(sino).toHaveAccessibleName('Notificações');
  await page.getByRole('link', { name: 'Não lidas', exact: true }).click();
  await expect(page.getByText('Nenhuma notificação encontrada.')).toBeVisible();
  vigia.conferir();
}

test('notificações são da pessoa: outra conta não vê as da Qualidade', async ({ page }) => {
  test.setTimeout(300_000);
  await comTrava(TRAVA_NOTIFICACOES, async () => {
    await entrar(page, 'docEnfermagem');
    await page.goto('/app/documentos/notificacoes');
    await expect(page.getByText('Nenhuma notificação encontrada.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Notificações', exact: true })).toBeVisible();
  });
  expect(CONTAS.docEnfermagem.usuario).not.toBe(CONTAS.docQualidade.usuario);
});
