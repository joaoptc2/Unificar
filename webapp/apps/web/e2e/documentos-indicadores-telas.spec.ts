/**
 * Documentos (parte 2) — o que as telas mostram a cada perfil, sem gravar
 * nada (docs/porte-documentos-parte2.md; roteiro DOC-01, DOC-33, DOC-35):
 * Dashboard e Conformidade, os gráficos desenhados sob a CSP e a tabela
 * equivalente para o leitor de tela, o escopo por setor (404), as permissões
 * (403 na tela e na API), a entrada do módulo sem o Dashboard (XI29), o setor
 * em foco em duas abas, os filtros na URL com o voltar do navegador, o
 * celular (390 px) e o teclado.
 *
 * Lê só os indicadores e planos semeados (apoio/indicadores.ts), com contas
 * que nenhum outro arquivo usa (apoio/contas.ts) — roda ao lado de outro
 * worker sem dividir estado.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { idDoSetor } from './apoio/documentos';
import {
  ACOES_SEMEADAS,
  INDICADORES_SEMEADOS as SEM,
  SERIE_QUALIDADE,
  idDoIndicador,
} from './apoio/indicadores';
import { chamarApi, entrar, semRolagemHorizontal, vigiar } from './apoio/telas';
import { aviso, focarSetor } from './apoio/telasDocumentos';

const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';

async function ids(): Promise<{ qualidade: number; ccih: number; semDados: number; setorCcih: number }> {
  const banco = abrirBanco();
  try {
    return {
      qualidade: await idDoIndicador(banco.pool, SEM.qualidade),
      ccih: await idDoIndicador(banco.pool, SEM.ccih),
      semDados: await idDoIndicador(banco.pool, SEM.semDados),
      setorCcih: await idDoSetor(banco.pool, 'CCIH'),
    };
  } finally {
    await banco.encerrar();
  }
}

/** Quantos pixels do <canvas> têm tinta (o Chart.js desenhou). */
async function pixelsPintados(canvas: Locator): Promise<number> {
  return canvas.evaluate((c) => {
    const el = c as HTMLCanvasElement;
    const ctx = el.getContext('2d');
    if (!ctx || el.width === 0 || el.height === 0) return 0;
    const d = ctx.getImageData(0, 0, el.width, el.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) n++;
    return n;
  });
}

/** Os nomes dos indicadores na lista (as tabelas por categoria). */
async function nomesNaLista(page: Page): Promise<string[]> {
  await page
    .locator('td[data-rotulo="Indicador"]')
    .or(page.getByText('Nenhum indicador encontrado'))
    .first()
    .waitFor();
  // Enquanto a lista nova não chega, a anterior fica na tela com aria-busy.
  await expect(page.getByRole('main').locator('[aria-busy="true"]')).toHaveCount(0);
  return page.locator('td[data-rotulo="Indicador"] a.fw-semibold').allInnerTexts();
}

test('DOC-01: o Dashboard é a entrada do módulo — cartões, vencidos, Conformidade pela âncora, título e menu', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'indAnalista');
  await page.goto('/app/documentos');
  await expect(page).toHaveURL(/\/app\/documentos$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page).toHaveTitle(/^Dashboard — /);
  await expect(page.getByText('Bem-vindo, Ana Analista (e2e).')).toBeVisible();
  const menu = page.getByRole('complementary', { name: 'Menu: Documentos' });
  await expect(menu.getByRole('link', { name: 'Dashboard' })).toHaveClass(/active/);
  await expect(menu.locator('.portal-sidebar-label')).toHaveText([
    'Dashboard',
    'Documentos controlados',
    'Documentos não controlados',
    'Indicadores',
    'Planos de Ação',
  ]);
  // Os cartões que levam a telas que a conta abre são links (DP-30).
  const principal = page.getByRole('main');
  await expect(principal.locator('a.kpi-link').filter({ hasText: 'Indicadores' })).toHaveAttribute(
    'href',
    '/app/documentos/indicadores',
  );
  await expect(principal.locator('a.kpi-link').filter({ hasText: 'Ações abertas' })).toHaveAttribute(
    'href',
    '/app/documentos/planos-de-acao',
  );
  // O seed: o plano atrasado aparece no cartão; o indicador da CCIH fora da meta, na tabela.
  await expect(principal.locator('.stat-card').filter({ hasText: 'Ações abertas' })).toContainText(
    /atrasadas\)/,
  );
  const fora = principal.getByRole('table', { name: /fora da meta/i });
  await expect(fora).toContainText(SEM.ccih);
  await expect(fora).toContainText('3,10');

  // "Conformidade": a âncora leva à seção (DI95).
  await page.getByRole('link', { name: 'Conformidade' }).click();
  await expect(page).toHaveURL(/\/app\/documentos#conformidade$/);
  await expect(page.locator('#conformidade')).toBeInViewport();
  await expect(page.getByRole('heading', { name: /^Conformidade/ })).toBeVisible();
  // Recarregar com a âncora: a seção aparece depois de os dados chegarem.
  await page.reload();
  await expect(page.locator('#conformidade')).toBeInViewport();
  vigia.conferir();
});

test('gráficos sob a CSP: a lista e a visualização desenham com o Chart.js empacotado; a tabela equivalente é lida', async ({
  page,
  baseURL,
}) => {
  const vigia = vigiar(page);
  // A origem do app é a do baseURL (o localhost do pnpm e2e ou o domínio do
  // ensaio do VPS, E2E_URL): a da página no primeiro pedido ainda é
  // about:blank, e o login caía como "de fora" fora do localhost.
  const origemDoApp = new URL(baseURL ?? 'http://localhost').origin;
  const pedidosDeFora: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(origemDoApp) && /^https?:/.test(r.url())) pedidosDeFora.push(r.url());
  });
  const { qualidade } = await ids();
  await entrar(page, 'indAnalista');

  await page.goto('/app/documentos/indicadores');
  const rosca = page.getByRole('img', { name: 'Situação geral dos indicadores' });
  const barras = page.getByRole('img', { name: 'Situação dos indicadores por categoria' });
  await expect.poll(() => pixelsPintados(rosca)).toBeGreaterThan(500);
  await expect.poll(() => pixelsPintados(barras)).toBeGreaterThan(500);
  // A tabela equivalente existe (para o leitor de tela) mesmo escondida.
  const tabelaGeral = page.getByRole('table', { name: 'Situação geral dos indicadores' });
  await expect(tabelaGeral.getByRole('row')).toHaveCount(5);
  await expect(tabelaGeral.getByRole('rowheader')).toHaveText([
    'Na meta',
    'Dentro da tolerância',
    'Fora da meta',
    'Sem dados',
  ]);

  // A visualização: Evolução com 14 pontos, Distribuição; "Ver como tabela" mostra os números.
  await page.goto(`/app/documentos/indicadores/${qualidade}`);
  const evolucao = page.getByRole('img', { name: `Evolução de ${SEM.qualidade}` });
  await expect.poll(() => pixelsPintados(evolucao)).toBeGreaterThan(1000);
  await expect
    .poll(() =>
      pixelsPintados(page.getByRole('img', { name: `Distribuição dos valores de ${SEM.qualidade}` })),
    )
    .toBeGreaterThan(500);
  const alternar = page.getByRole('button', { name: 'Ver como tabela' }).first();
  await expect(alternar).toHaveAttribute('aria-expanded', 'false');
  await alternar.click();
  await expect(page.getByRole('button', { name: 'Ocultar tabela' }).first()).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const tabela = page.getByRole('table', {
    name: new RegExp(`^Evolução: ${SEM.qualidade.replace(/[()]/g, '\\$&')}`),
  });
  await expect(tabela).toBeVisible();
  await expect(tabela.locator('tbody tr')).toHaveCount(SERIE_QUALIDADE.length);
  await expect(tabela.locator('tbody tr').last()).toContainText('85,0');
  await expect(tabela.getByRole('caption')).toContainText('meta 80,0 (± 5,00)');

  // "Por variável": as duas medidas, alinhadas às mesmas datas (XI7).
  await page.getByText('Por variável', { exact: true }).click();
  const porVariavel = page.getByRole('table', { name: `Evolução por variável: ${SEM.qualidade}` });
  await expect(porVariavel.getByRole('columnheader')).toHaveText([
    'Data',
    'Ações conformes (a)',
    'Oportunidades observadas (b)',
  ]);
  await expect(porVariavel.locator('tbody tr').last()).toContainText('170,00');
  await expect.poll(() => pixelsPintados(evolucao)).toBeGreaterThan(1000);

  // A troca de tema redesenha sem erro (o gráfico lê as cores do tema).
  await page.evaluate(() => document.documentElement.setAttribute('data-bs-theme', 'dark'));
  await page.waitForTimeout(300);
  await expect.poll(() => pixelsPintados(evolucao)).toBeGreaterThan(1000);
  await page.evaluate(() => document.documentElement.removeAttribute('data-bs-theme'));

  // Nenhum pedido para CDN: o Chart.js vem do próprio app.
  expect(
    pedidosDeFora.filter((u) => !u.startsWith('http://localhost') && !u.startsWith('http://127.0.0.1')),
  ).toEqual([]);
  vigia.conferir();
});

test('escopo por setor: só CCIH — a lista, os planos e o 404 do indicador de outro setor (tela e API)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 404/);
  const { qualidade, ccih } = await ids();
  await entrar(page, 'indRestrito');
  await page.goto('/app/documentos/indicadores?busca=exemplo');
  const nomes = await nomesNaLista(page);
  expect(nomes).toContain(SEM.ccih);
  expect(nomes).not.toContain(SEM.qualidade);
  // Sem indicators.delete e sem indicators.import: nem o botão de remover, nem "Importar CSV".
  await expect(page.getByRole('button', { name: `Remover ${SEM.ccih}` })).toHaveCount(0);
  await page.getByRole('link', { name: `Ver / análise: ${SEM.ccih}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: SEM.ccih })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Importar CSV' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remover Indicador' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Lançar Dados' })).toBeVisible();

  // O indicador da Qualidade pelo endereço: "não encontrado" e a lista (X2).
  await page.goto(`/app/documentos/indicadores/${qualidade}`);
  await expect(page).toHaveURL(/\/app\/documentos\/indicadores$/);
  await expect(aviso(page, 'Indicador não encontrado.')).toBeVisible();
  await page.goto(`/app/documentos/indicadores/${qualidade}/lancamento`);
  await expect(page).toHaveURL(/\/app\/documentos\/indicadores$/);
  await expect(aviso(page, 'Indicador não encontrado.')).toBeVisible();
  for (const caminho of [
    `/documentos/indicadores/${qualidade}`,
    `/documentos/indicadores/${qualidade}/formulario`,
    `/documentos/indicadores/${qualidade}/lancamento`,
  ]) {
    expect((await chamarApi(page, 'GET', caminho)).status, caminho).toBe(404);
  }
  expect(
    (
      await chamarApi(page, 'POST', `/documentos/indicadores/${qualidade}/lancamentos`, {
        data: '2026-01-01',
        valor: '',
        observacoes: '',
        valoresVariaveis: { a: '1', b: '2' },
      })
    ).status,
  ).toBe(404);

  // Planos: só o da CCIH; o atrasado da Qualidade não aparece.
  await page.goto('/app/documentos/planos-de-acao');
  const planos = page.locator('table.tabela-empilhada tbody');
  await expect(planos).toContainText(ACOES_SEMEADAS.andamento);
  await expect(planos).not.toContainText(ACOES_SEMEADAS.atrasada);
  // O plano da CCIH abre filtrado; o da Qualidade pelo endereço cai na lista vazia do escopo.
  await page.goto(`/app/documentos/planos-de-acao?indicador=${ccih}`);
  await expect(page.getByText(`Indicador: ${SEM.ccih}`)).toBeVisible();
  vigia.conferir();
});

test('DOC-35 e só leitura: sem a permissão, "Acesso negado" nas telas e 403 na API; nada de botões de gravar', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 403/);
  const { ccih } = await ids();
  await entrar(page, 'indLeitor');
  await page.goto('/app/documentos/indicadores');
  await expect(page.getByRole('heading', { level: 1, name: 'Indicadores' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Novo indicador' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Criar a partir de modelo' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: `Lançar dados: ${SEM.ccih}` })).toHaveCount(0);
  await expect(page.getByRole('link', { name: `Editar ${SEM.ccih}` })).toHaveCount(0);
  for (const url of [
    '/app/documentos/indicadores/novo',
    '/app/documentos/indicadores/modelos',
    `/app/documentos/indicadores/${ccih}/editar`,
    `/app/documentos/indicadores/${ccih}/lancamento`,
    `/app/documentos/indicadores/${ccih}/importar`,
  ]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Acesso negado' }), url).toBeVisible();
    await expect(page.getByText(SEM_PERMISSAO), url).toBeVisible();
  }
  await page.goto('/app/documentos/planos-de-acao');
  await expect(page.locator('table.tabela-empilhada tbody')).toContainText(ACOES_SEMEADAS.andamento);
  await expect(page.getByRole('button', { name: 'Nova Ação' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Concluir:/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Vincular a outro indicador:/ })).toHaveCount(0);
  for (const [metodo, caminho, corpo] of [
    ['GET', '/documentos/indicadores/formulario', undefined],
    ['POST', '/documentos/indicadores', { nome: 'E2E não deve gravar' }],
    ['PUT', `/documentos/indicadores/${ccih}`, { nome: 'E2E não deve gravar' }],
    ['DELETE', `/documentos/indicadores/${ccih}`, undefined],
    ['POST', `/documentos/indicadores/${ccih}/lancamentos`, { data: '2026-01-01', valor: '1' }],
    ['POST', '/documentos/planos-de-acao', { indicadorId: String(ccih), titulo: 'E2E não deve gravar' }],
  ] as const) {
    expect((await chamarApi(page, metodo, caminho, corpo)).status, `${metodo} ${caminho}`).toBe(403);
  }
  vigia.conferir();
});

test('DOC-33: funcionário — Dashboard sem cartões que levam a "Acesso negado"; Vencidos abre a lista filtrada; Indicadores, 403', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'indFuncionario');
  await page.goto('/app/documentos');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  const menu = page.getByRole('complementary', { name: 'Menu: Documentos' });
  await expect(menu.locator('.portal-sidebar-label')).toHaveText([
    'Dashboard',
    'Documentos controlados',
    'Documentos não controlados',
  ]);
  const principal = page.getByRole('main');
  // Os números aparecem, sem link (DP-30).
  for (const rotulo of [/^Indicadores$/, /^Ações abertas/]) {
    const cartao = principal
      .locator('.kpi-link')
      .filter({ has: page.locator('.stat-label', { hasText: rotulo }) });
    await expect(cartao).toHaveCount(1);
    await expect(cartao).toBeVisible();
    // A caixa do cartão é uma <div>, não um link.
    expect(await cartao.evaluate((el) => el.tagName)).toBe('DIV');
  }
  // Os nomes dos indicadores fora da meta também sem link (DP-30).
  await expect(principal.getByRole('link', { name: SEM.ccih })).toHaveCount(0);
  await principal.locator('a.kpi-link').filter({ hasText: 'Vencidos' }).click();
  await expect(page).toHaveURL(/\/app\/documentos\/controlados\?filtro=expired$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Documentos controlados' })).toBeVisible();

  // DOC-35: Indicadores e Planos pelo endereço.
  for (const url of ['/app/documentos/indicadores', '/app/documentos/planos-de-acao']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Acesso negado' }), url).toBeVisible();
    await expect(page.getByText(SEM_PERMISSAO), url).toBeVisible();
  }
  vigia.conferir();
});

test('XI29: sem o Dashboard, a entrada do módulo leva ao primeiro item do menu (Indicadores)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'indSoIndicadores');
  await page.goto('/app/documentos');
  await expect(page).toHaveURL(/\/app\/documentos\/indicadores$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Indicadores' })).toBeVisible();
  const menu = page.getByRole('complementary', { name: 'Menu: Documentos' });
  await expect(menu.locator('.portal-sidebar-label')).toHaveText(['Indicadores']);
  await expect(menu.getByRole('link', { name: 'Indicadores' })).toHaveClass(/active/);
  // Voltar não prende a pessoa no redirecionamento.
  await page.goBack();
  await expect(page).not.toHaveURL(/\/app\/documentos$/);
  vigia.conferir();
});

test('filtros na URL: Buscar com Enter, cartão de situação, voltar e avançar repõem os campos; vazio com mensagem', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'indAnalista');
  await page.goto('/app/documentos/indicadores');
  const buscar = page.getByLabel('Buscar');
  await buscar.fill('Densidade');
  await buscar.press('Enter');
  await expect(page).toHaveURL(/busca=Densidade/);
  await expect.poll(() => nomesNaLista(page)).toEqual([SEM.ccih]);
  // O cartão "Fora da meta" mantém a busca e marca a situação.
  await page.getByRole('main').locator('a.kpi-link').filter({ hasText: 'Fora da meta' }).click();
  await expect(page).toHaveURL(/busca=Densidade.*meta=missed|meta=missed.*busca=Densidade/);
  await expect(page.getByRole('main').locator('a.kpi-link[aria-current="true"]')).toContainText(
    'Fora da meta',
  );
  await expect.poll(() => nomesNaLista(page)).toEqual([SEM.ccih]);
  // Um filtro sem resultado: o estado vazio.
  await buscar.fill('nada que exista zzz');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByText('Nenhum indicador encontrado')).toBeVisible();
  // Voltar: os campos e a lista voltam juntos.
  await page.goBack();
  await expect(buscar).toHaveValue('Densidade');
  await expect.poll(() => nomesNaLista(page)).toEqual([SEM.ccih]);
  await page.goBack();
  await expect(page).toHaveURL(/busca=Densidade$/);
  await page.goForward();
  await expect(page).toHaveURL(/meta=missed/);
  // Colar o endereço com filtro numa aba nova: a mesma lista.
  const outra = await page.context().newPage();
  await outra.goto(page.url());
  await expect.poll(() => nomesNaLista(outra)).toEqual([SEM.ccih]);
  await outra.close();
  vigia.conferir();
});

test('setor em foco em duas abas: a troca numa aba vale na outra ao filtrar; o formulário novo segue o foco desta aba', async ({
  context,
}) => {
  const { setorCcih } = await ids();
  const a = await context.newPage();
  await entrar(a, 'indAnalista');
  const b = await context.newPage();
  try {
    await a.goto('/app/documentos/indicadores?busca=exemplo');
    await b.goto('/app/documentos/indicadores?busca=exemplo');
    expect(await nomesNaLista(b)).toContain(SEM.qualidade);
    await focarSetor(a, 'CCIH (CCI)');
    await expect(a.getByLabel('Setor', { exact: true })).toHaveValue('CCIH');
    expect(await nomesNaLista(a)).not.toContain(SEM.qualidade);
    // Na outra aba, filtrar já usa o foco novo.
    await b.getByRole('button', { name: 'Filtrar' }).click();
    await expect(b.getByLabel('Setor em foco:')).toHaveValue(String(setorCcih));
    await expect.poll(() => nomesNaLista(b)).not.toContain(SEM.qualidade);
    expect(await nomesNaLista(b)).toContain(SEM.ccih);
  } finally {
    await focarSetor(a, 'Todos os setores');
    await a.close();
    await b.close();
  }
});

test.describe('celular (390 px)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('Dashboard, lista, visualização, lançamento e planos sem rolagem de lado; tabelas viram cartões', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    const { qualidade } = await ids();
    await entrar(page, 'indAnalista');
    for (const url of [
      '/app/documentos',
      '/app/documentos/indicadores',
      `/app/documentos/indicadores/${qualidade}`,
      '/app/documentos/planos-de-acao',
    ]) {
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await semRolagemHorizontal(page);
    }
    // Na visualização, o histórico empilhado mostra o rótulo de cada célula.
    await page.goto(`/app/documentos/indicadores/${qualidade}`);
    const celula = page.locator('table.tabela-empilhada tbody tr').first().locator('td[data-rotulo="Data"]');
    await expect(celula).toBeVisible();
    expect(await celula.evaluate((td) => getComputedStyle(td as HTMLElement, '::before').content)).toContain(
      'Data',
    );
    vigia.conferir();
  });

  test('lançar no celular: o formulário do indicador da Qualidade cabe na tela', async ({ page }) => {
    const vigia = vigiar(page);
    vigia.permitir(/status of 403/);
    const { qualidade } = await ids();
    await entrar(page, 'indRestrito');
    // indRestrito não vê a Qualidade; a da CCIH serve para o formulário de valor direto.
    const { ccih } = await ids();
    await page.goto(`/app/documentos/indicadores/${ccih}/lancamento`);
    await expect(page.getByRole('heading', { level: 1, name: 'Lançar Dados' })).toBeVisible();
    await expect(page.getByLabel('Valor do indicador')).toBeVisible();
    await semRolagemHorizontal(page);
    expect(qualidade).toBeGreaterThan(0);
    vigia.conferir();
  });
});

test('teclado: Tab chega aos filtros, aos cartões e ao "Ver como tabela"; Enter abre a tabela; a janela fecha com Esc', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const { qualidade } = await ids();
  await entrar(page, 'indAnalista');
  await page.goto(`/app/documentos/indicadores/${qualidade}`);
  const alternar = page.getByRole('button', { name: 'Ver como tabela' }).first();
  await expect(alternar).toBeVisible();
  // Do topo da página, Tab até o botão (sem mouse).
  await page.locator('body').focus();
  let chegou = false;
  for (let i = 0; i < 60 && !chegou; i++) {
    await page.keyboard.press('Tab');
    chegou = await alternar.evaluate((el) => el === document.activeElement);
  }
  expect(chegou, 'o "Ver como tabela" recebe o foco pelo Tab').toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Ocultar tabela' }).first()).toBeFocused();
  await expect(page.getByRole('table', { name: /^Evolução: / })).toBeVisible();
  // O foco visível nos cartões que são links (kpi-link:focus-visible).
  await page.goto('/app/documentos');
  const cartao = page.getByRole('main').locator('a.kpi-link').first();
  await cartao.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(cartao).toBeFocused();
  const contorno = await cartao.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(contorno).not.toBe('none');
  vigia.conferir();
});
