/**
 * RH (parte d) — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-rh-parte-d.md: os mesmos códigos RH-01, RH-02, RH-25,
 * RH-30, RH-37 a RH-40, RH-42, RH-43, RH-49 e RH-50 de
 * docs/roteiro-de-testes/rh.md, na parte que é da Minha Área, das
 * solicitações e do Dashboard, e os casos novos da migração RH-70 a RH-73),
 * executado PASSO A PASSO no ambiente de testes, com as contas teste.rh,
 * teste.ccih, teste.enfermagem, admin e os funcionários fictícios do
 * `scripts/ambiente-testes.php`, num banco recém-zerado. Os casos rodam na
 * ordem do roteiro e mudam os dados como os testadores mudariam (o RH-38 pede
 * as férias de 2032 que o RH-30 aprova; o RH-70 lança os pontos que o RH-71
 * usa...). Só HTTP: nenhuma leitura direta do banco, para o mesmo arquivo
 * servir no VPS de testes.
 *
 * Roda sozinho, num ambiente recém-zerado (como os roteiros das partes b e
 * c): o RH-43 (sorologia pendente do Fábio) tem de vir antes do RH-16 da
 * parte b, que registra a sorologia (a ordem do roteiro do portal).
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele).
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { semRolagemHorizontal } from '../e2e/apoio/telas';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
/** As senhas que a Gabriela e o Fábio escolhem na troca obrigatória (só de testes). */
const NOVA_GABRIELA = 'Roteiro#2026g';
const NOVA_FABIO = 'Roteiro#2026f';
type Conta = 'teste.rh' | 'teste.ccih' | 'teste.enfermagem' | 'admin' | '000.000.002-72';

const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';
const BRUNO = 'Bruno Fictício Souza';
const GABRIELA = 'Gabriela Demo Alves';
const FABIO = 'Fábio Teste Nunes';
const JOAO = 'João Protótipo Dias';
const ASSUNTO_RH40 = 'Declaração de vínculo (teste)';
const CANECA = { nome: 'Caneca do hospital (teste)', custo: 30, estoque: 2 };
const SQUEEZE = { nome: 'Squeeze (teste)', custo: 10, estoque: 1 };
const MOCHILA = { nome: 'Mochila (teste)', custo: 100 };
/** As abas da Minha Área do funcionário fictício, na ordem do portal (com as da parte c). */
const ABAS_DO_FUNCIONARIO = [
  'Início',
  'Férias',
  'Solicitações',
  'Comunicados',
  'Pesquisas',
  'Brindes',
  'Vacinas',
  'Denúncias',
];

/** PNG 1×1 válido: o comprovante "sem dado pessoal" do roteiro (a API confere o tipo real). */
const IMAGEM = {
  name: 'folha-em-branco.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
};

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function maisDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
/** Os 6 rótulos do gráfico (mês atual e os 5 seguintes, "Dez/26"), a partir do dia 1 (D10). */
function seisMeses(): string[] {
  const [a, m] = hoje().split('-').map(Number) as [number, number];
  return Array.from({ length: 6 }, (_, i) => {
    const mes = (m - 1 + i) % 12;
    const ano = a + Math.floor((m - 1 + i) / 12);
    return `${MESES[mes]}/${String(ano).slice(2)}`;
  });
}

async function tentarEntrar(page: Page, login: string, senha: string): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(login);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function abrir(browser: Browser, conta: Conta, celular = false): Promise<Page> {
  const contexto = await browser.newContext(
    celular
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }
      : {},
  );
  const page = await contexto.newPage();
  await tentarEntrar(page, conta, SENHA);
  await expect(page).toHaveURL(/\/app\/?$/);
  return page;
}

/** Entra com a senha padrão, faz a troca obrigatória (como o funcionário faria) e fica logado. */
async function entrarTrocando(browser: Browser, login: string, padrao: string, nova: string): Promise<Page> {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await tentarEntrar(page, login, padrao);
  await expect(page).toHaveURL(/\/app\/trocar-senha/);
  await page.getByLabel('Nova senha', { exact: true }).fill(nova);
  await page.getByLabel('Confirme a nova senha').fill(nova);
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
  return page;
}

async function entrarCom(browser: Browser, login: string, senha: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await tentarEntrar(page, login, senha);
  await expect(page).toHaveURL(/\/app\/?$/);
  return page;
}

/** Aceita as confirmações do navegador (trocar, rejeitar, excluir) e guarda o texto. */
function aceitarDialogos(page: Page): string[] {
  const mensagens: string[] = [];
  page.on('dialog', (d) => {
    mensagens.push(d.message());
    void d.accept();
  });
  return mensagens;
}

/** Erros de console, de página e recusas de CSP, menos as respostas que o próprio caso provoca. */
function vigiarRh(page: Page, esperados: number[] = []): { conferir: () => void } {
  const erros: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const status = Number(/status of (\d{3})/.exec(m.text())?.[1] ?? 0);
    if (!esperados.includes(status)) erros.push(m.text());
  });
  page.on('pageerror', (e) => erros.push(String(e)));
  return { conferir: () => expect(erros, 'erros de console').toEqual([]) };
}

const aviso = (page: Page, texto: string | RegExp): Locator =>
  page.locator('.portal-avisos .alert').filter({ hasText: texto });
const menu = (page: Page): Locator => page.getByRole('complementary', { name: 'Menu: RH' });
const aba = (page: Page, nome: string): Locator =>
  page.getByRole('tablist', { name: 'Minha Área' }).getByRole('tab', { name: new RegExp(`^${nome}`) });

/** O gesto do testador: no Início, o cartão RH. */
async function cartaoRh(page: Page): Promise<void> {
  await page.goto('/app/');
  await page.getByRole('link', { name: /^RH/ }).first().click();
}

/**
 * Abre a aba e devolve só o painel dela. As abas já visitadas continuam
 * montadas, escondidas (revisão 1, web1-02): procurar em `#painel-minha-area`
 * inteiro acharia também o que está nas outras abas.
 */
async function abaDaMinhaArea(page: Page, nome: string): Promise<Locator> {
  await aba(page, nome).click();
  await expect(aba(page, nome)).toHaveAttribute('aria-selected', 'true');
  const painel = page.locator(`#${await aba(page, nome).getAttribute('aria-controls')}`);
  await expect(painel).toBeVisible();
  return painel;
}

async function abrirFicha(page: Page, nome: string): Promise<void> {
  await page.goto('/app/rh/funcionarios');
  await page.getByLabel('Buscar', { exact: true }).fill(nome);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(/busca=/);
  await page.getByRole('link', { name: `Ver ${nome}` }).click();
  await expect(page.getByRole('heading', { name: 'Ficha Funcional', level: 1 })).toBeVisible();
}

/** O aviso na tela geral de notificações do núcleo (o sino leva a ela). */
async function abrirAviso(page: Page, titulo: string | RegExp): Promise<void> {
  await page.goto('/app/notificacoes');
  const item = page
    .locator('[data-teste="lista-de-notificacoes"] button')
    .filter({ hasText: titulo })
    .first();
  await expect(item).toBeVisible();
  await item.click();
}

test.describe.configure({ mode: 'serial' });

// ---------------------------------------------------------------------------
// Perfil RH: o Dashboard e a entrada do módulo

test('RH-01: Dashboard do RH — quadros, gráficos e o menu do perfil RH', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await cartaoRh(page);
  await expect(page).toHaveURL(/\/app\/rh\/painel$/);
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  const vacinas = page.locator('.card', { hasText: 'Vacinas dos funcionários' });
  await expect(vacinas).toContainText(/\d+ com vacina vencida · \d+ vencendo · \d+ com esquema pendente/);
  for (const secao of [
    'Funcionários por Departamento',
    'Tipos de Contrato (Ativos)',
    'Vencimentos nos Próximos 6 Meses',
    'Vencimentos Próximos',
    'Hoje',
    'Indicadores',
  ])
    await expect(page.getByRole('heading', { name: secao, exact: true })).toBeVisible();
  const proximos = page.getByRole('table', { name: 'Vencimentos próximos' });
  const aso = proximos.locator('tbody tr', { hasText: 'ASO periódico' });
  await expect(aso).toContainText(JOAO);
  await expect(aso).toContainText(/Em \d+d/);
  // O menu do perfil RH na ordem do PHP (modules/rh/module.php); Dashboard primeiro, sem Denúncias.
  const itens = (await menu(page).getByRole('link').allInnerTexts()).map((t) => t.trim());
  const esperado = [
    'Dashboard',
    'Funcionários',
    'Vencimentos',
    'Férias',
    'Escalas',
    'Agenda',
    'Treinamentos',
    'Solicitações',
    'Brindes',
    'Vacinas',
  ];
  expect(itens.filter((t) => esperado.includes(t))).toEqual(esperado);
  expect(itens).not.toContain('Denúncias');
  expect(itens).not.toContain('Minha Área');
  vigia.conferir();
  await page.context().close();
});

test('RH-02: gráfico de vencimentos — 6 meses seguidos a partir do mês atual', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh/painel');
  const secao = page.locator('section, .card').filter({
    has: page.getByRole('heading', { name: 'Vencimentos nos Próximos 6 Meses', exact: true }),
  });
  await secao.first().getByRole('button', { name: 'Ver como tabela' }).click();
  const tabela = secao.first().getByRole('table');
  // textContent: o texto gravado, não o que o CSS da tabela põe em maiúsculas.
  const meses = (await tabela.locator('tbody th').allTextContents()).map((t) => t.trim());
  expect(meses).toEqual(seisMeses());
  // A anuidade do conselho da Carla vence em 28/02/2027: conta em Fev/27 quando fevereiro está na janela.
  if (meses.includes('Fev/27')) {
    const fev = tabela.locator('tbody tr', { hasText: 'Fev/27' }).locator('td');
    expect(Number(await fev.textContent())).toBeGreaterThanOrEqual(1);
  }
  vigia.conferir();
  await page.context().close();
});

test('RH-49 (parte d): cartão RH para quem não tem o painel — enfermagem em Escalas, CCIH em Funcionários', async ({
  browser,
}) => {
  const enf = await abrir(browser, 'teste.enfermagem');
  const vigia = vigiarRh(enf);
  await cartaoRh(enf);
  await expect(enf).toHaveURL(/\/app\/rh\/escalas/);
  await expect(enf.getByText('Acesso negado')).toHaveCount(0);
  await expect(enf.getByText(SEM_PERMISSAO)).toHaveCount(0);
  vigia.conferir();
  await enf.context().close();

  const ccih = await abrir(browser, 'teste.ccih');
  await cartaoRh(ccih);
  await expect(ccih).toHaveURL(/\/app\/rh\/funcionarios$/);
  await expect(ccih.getByText(SEM_PERMISSAO)).toHaveCount(0);
  await ccih.context().close();
});

// ---------------------------------------------------------------------------
// Perfil funcionário: Minha Área

test('RH-37: Minha Área do funcionário — o RH abre direto nela, com as abas do portal', async ({
  browser,
}) => {
  const page = await abrir(browser, '000.000.002-72');
  const vigia = vigiarRh(page);
  await cartaoRh(page);
  await expect(page).toHaveURL(/\/app\/rh\/minha-area$/);
  await expect(page.getByRole('heading', { name: BRUNO, level: 2 })).toBeVisible();
  const abas = (await page.getByRole('tablist', { name: 'Minha Área' }).getByRole('tab').allInnerTexts()).map(
    (t) => t.replace(/\d+\s*$/, '').trim(),
  );
  // Com a parte (c) (junção): Comunicados, Pesquisas e Denúncias nas posições do PHP
  // (V/my/index.php); o preset "funcionario" tem as três chaves.
  expect(abas).toEqual(ABAS_DO_FUNCIONARIO);
  for (const nome of abas) await abaDaMinhaArea(page, nome);
  // O menu não mostra as telas do RH administrativo.
  const itens = (await menu(page).getByRole('link').allInnerTexts()).map((t) => t.trim());
  expect(itens).toContain('Minha Área');
  for (const proibido of ['Funcionários', 'Vacinas', 'Dashboard', 'Vencimentos'])
    expect(itens).not.toContain(proibido);
  const vac = await abaDaMinhaArea(page, 'Vacinas');
  const influenza = vac.locator('li', { hasText: 'Influenza (gripe)' });
  await expect(influenza.locator('.badge')).toHaveText('Em dia');
  const pendentes = vac.locator('li').filter({ hasNotText: 'Influenza (gripe)' });
  expect(await pendentes.count()).toBeGreaterThan(0);
  for (const l of await pendentes.all()) await expect(l.locator('.badge')).not.toHaveText('Em dia');
  vigia.conferir();
  await page.context().close();
});

test('RH-25 (parte d): o pedido de regularização do RH aparece na aba Vacinas do Bruno', async ({
  browser,
}) => {
  const rh = await abrir(browser, 'teste.rh');
  const dialogos = aceitarDialogos(rh);
  await abrirFicha(rh, BRUNO);
  await rh
    .getByRole('tablist', { name: 'Seções da ficha' })
    .getByRole('tab', { name: /^Vacinas/ })
    .click();
  await rh.getByRole('button', { name: /Solicitar regularização de tudo/ }).click();
  expect(dialogos.length).toBe(1);
  await expect(aviso(rh, /solicitação\(ões\) enviada\(s\)\./)).toBeVisible();
  await rh.context().close();

  const page = await abrir(browser, '000.000.002-72');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh/minha-area');
  const vac = await abaDaMinhaArea(page, 'Vacinas');
  const pedidos = vac.locator('section', { hasText: 'O RH pediu comprovantes' });
  await expect(pedidos).toBeVisible();
  await expect(pedidos).toContainText(/regularizar o esquema|renovar \(vencida\/vencendo\)/);
  vigia.conferir();
  await page.context().close();
});

test('RH-38: férias começando em 29/02 pedidas pelo portal — aquisitivo 28/02', async ({ browser }) => {
  const page = await entrarTrocando(browser, '000.000.007-87', '31121991', NOVA_GABRIELA);
  const vigia = vigiarRh(page);
  await cartaoRh(page);
  await expect(page).toHaveURL(/\/app\/rh\/minha-area$/);
  const painel = await abaDaMinhaArea(page, 'Férias');
  const lista = painel.getByRole('table', { name: 'Minhas férias' });
  await expect(lista.locator('tbody tr', { hasText: '29/02/2028' })).toContainText('28/02/2027 – 29/02/2028');
  const form = painel.getByRole('form', { name: 'Solicitar férias' });
  await form.getByLabel('Início das férias').fill('2032-02-29');
  await form.getByLabel('Fim das férias').fill('2032-03-14');
  await expect(form.getByLabel('Dias de gozo')).toHaveValue('15 dia(s)');
  await form.getByRole('button', { name: 'Enviar solicitação ao RH' }).click();
  await expect(aviso(page, 'Solicitação de férias enviada para aprovação do RH.')).toBeVisible();
  const nova = lista.locator('tbody tr', { hasText: '29/02/2032' });
  await expect(nova).toContainText('28/02/2031 – 29/02/2032');
  await expect(nova).toContainText('Solicitada');
  vigia.conferir();
  await page.context().close();
});

test('RH-39: férias repetidas, no passado ou com mais de 30 dias são recusadas', async ({ browser }) => {
  const page = await entrarCom(browser, '000.000.007-87', NOVA_GABRIELA);
  // As duas recusas do servidor são de propósito (409 do período repetido, 422 dos 31 dias; o
  // navegador as anota no console).
  const vigia = vigiarRh(page, [409, 422]);
  await page.goto('/app/rh/minha-area#ferias');
  const form = page.getByRole('form', { name: 'Solicitar férias' });
  await form.getByLabel('Início das férias').fill('2028-02-29');
  await form.getByLabel('Fim das férias').fill('2028-03-14');
  await form.getByRole('button', { name: 'Enviar solicitação ao RH' }).click();
  await expect(form.getByRole('alert')).toContainText(
    'Você já possui férias (solicitadas ou aprovadas) nesse período.',
  );

  // Começando ontem: o campo não aceita data passada (o navegador barra antes de enviar).
  await form.getByLabel('Início das férias').fill(maisDias(hoje(), -1));
  await form.getByLabel('Fim das férias').fill(maisDias(hoje(), 5));
  await form.getByRole('button', { name: 'Enviar solicitação ao RH' }).click();
  expect(
    await form
      .getByLabel('Início das férias')
      .evaluate((el) => (el as HTMLInputElement).validity.rangeUnderflow),
  ).toBe(true);

  await form.getByLabel('Início das férias').fill('2033-07-01');
  await form.getByLabel('Fim das férias').fill('2033-07-31');
  await expect(form.getByLabel('Dias de gozo')).toHaveValue('31 dia(s)');
  await form.getByRole('button', { name: 'Enviar solicitação ao RH' }).click();
  await expect(form.getByRole('alert')).toContainText('O período não pode exceder 30 dias.');
  vigia.conferir();
  await page.context().close();
});

test('RH-30: Solicitações — aprovar as férias pedidas pelo portal (aprova as férias)', async ({
  browser,
}) => {
  const rh = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(rh);
  await rh.goto('/app/rh');
  await menu(rh).getByRole('link', { name: 'Solicitações', exact: true }).click();
  await expect(rh.getByRole('heading', { name: 'Solicitações', level: 1 })).toBeVisible();
  const linha = rh.locator('tbody tr', { hasText: GABRIELA }).filter({ hasText: '29/02/2032' });
  await expect(linha).toHaveCount(1);
  const aprovar = linha.getByRole('button', { name: `Aprovar a solicitação de ${GABRIELA}` });
  await expect(aprovar).toHaveAttribute('title', 'Aprovar (aprova as férias)');
  await aprovar.click();
  await expect(aviso(rh, 'Solicitação aprovada.')).toBeVisible();
  await menu(rh).getByRole('link', { name: 'Férias', exact: true }).click();
  const ferias = rh.locator('tbody tr', { hasText: GABRIELA }).filter({ hasText: '29/02/2032' });
  await expect(ferias).toContainText('Aprovada');
  vigia.conferir();
  await rh.context().close();

  const gab = await entrarCom(browser, '000.000.007-87', NOVA_GABRIELA);
  await gab.goto('/app/rh/minha-area#ferias');
  const minha = gab
    .getByRole('table', { name: 'Minhas férias' })
    .locator('tbody tr', { hasText: '29/02/2032' });
  await expect(minha).toContainText('Aprovada');
  // Sanitize::formatDateTime do PHP: dd/mm/aaaa HH:MM.
  await expect(minha).toContainText(/por Teste RH \(perfil fictício\) em \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
  await gab.context().close();
});

test('RH-40: solicitação ao RH pela Minha Área — o RH responde e o aviso abre a aba certa', async ({
  browser,
}) => {
  const page = await abrir(browser, '000.000.002-72');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh/minha-area');
  const painel = await abaDaMinhaArea(page, 'Solicitações');
  const form = painel.getByRole('form', { name: 'Nova solicitação' });
  // Férias não estão no tipo: são pedidas na aba Férias.
  await expect(form.getByLabel('Tipo').locator('option', { hasText: 'Férias' })).toHaveCount(0);
  await expect(form).toContainText('Férias são solicitadas na aba Férias.');
  await form.getByLabel('Tipo').selectOption({ label: 'Declaração' });
  await form.getByLabel('Assunto').fill(ASSUNTO_RH40);
  await form.getByLabel('Detalhes').fill('Preciso para o banco (texto fictício).');
  await form.getByRole('button', { name: 'Enviar' }).click();
  await expect(aviso(page, 'Solicitação enviada ao RH.')).toBeVisible();
  const item = painel.locator('.list-group-item', { hasText: ASSUNTO_RH40 });
  await expect(item).toContainText('Pendente');
  vigia.conferir();

  // O RH abre o aviso "Nova solicitação" pelo sino: cai na lista filtrada pelas pendentes.
  const rh = await abrir(browser, 'teste.rh');
  const vigiaRh = vigiarRh(rh);
  await abrirAviso(rh, `Nova solicitação: ${ASSUNTO_RH40}`);
  await expect(rh).toHaveURL(/\/app\/rh\/solicitacoes\?status=pendente$/);
  const linha = rh.locator('tbody tr', { hasText: ASSUNTO_RH40 });
  await expect(linha).toContainText(BRUNO);
  await linha.getByRole('button', { name: `Aprovar a solicitação de ${BRUNO}` }).click();
  await expect(aviso(rh, 'Solicitação aprovada.')).toBeVisible();
  vigiaRh.conferir();
  await rh.context().close();

  // O Bruno: a solicitação aprovada, e o aviso da resposta abre a aba Solicitações.
  await abrirAviso(page, `Solicitação aprovada: ${ASSUNTO_RH40}`);
  await expect(page).toHaveURL(/\/app\/rh\/minha-area#solicitacoes$/);
  await expect(aba(page, 'Solicitações')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.list-group-item', { hasText: ASSUNTO_RH40 })).toContainText('Aprovada');
  await page.context().close();
});

test('RH-42: enviar comprovante de vacina pela Minha Área; a CCIH valida', async ({ browser }) => {
  const page = await abrir(browser, '000.000.002-72');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh/minha-area');
  const painel = await abaDaMinhaArea(page, 'Vacinas');
  const form = painel.getByRole('form', { name: 'Enviar comprovante de vacina' });
  // Sem anexo, ou com data de amanhã: o navegador não deixa enviar (campos obrigatório e máximo hoje).
  await form.getByLabel('Vacina').selectOption({ label: 'COVID-19 (vacina atualizada)' });
  await form.getByLabel('Data da aplicação').fill(maisDias(hoje(), 1));
  await form.getByRole('button', { name: 'Enviar para o RH' }).click();
  expect(
    await form
      .getByLabel('Data da aplicação')
      .evaluate((el) => (el as HTMLInputElement).validity.rangeOverflow),
  ).toBe(true);
  expect(
    await form
      .getByLabel('Comprovante (foto do cartão ou PDF)')
      .evaluate((el) => (el as HTMLInputElement).validity.valueMissing),
  ).toBe(true);

  await form.getByLabel('Data da aplicação').fill(maisDias(hoje(), -7));
  await form.getByLabel('Comprovante (foto do cartão ou PDF)').setInputFiles(IMAGEM);
  await form.getByRole('button', { name: 'Enviar para o RH' }).click();
  await expect(aviso(page, 'Comprovante enviado. O RH vai validar o registro.')).toBeVisible();
  const covid = painel.locator('li', { hasText: 'COVID-19 (vacina atualizada)' });
  await expect(covid).toContainText('comprovante enviado, aguardando validação do RH');
  vigia.conferir();
  await page.context().close();

  // A CCIH valida pela ficha (RH-24): a COVID-19 do Bruno fica Em dia.
  const ccih = await abrir(browser, 'teste.ccih');
  await abrirFicha(ccih, BRUNO);
  await ccih
    .getByRole('tablist', { name: 'Seções da ficha' })
    .getByRole('tab', { name: /^Vacinas/ })
    .click();
  const fichaVac = ccih.getByRole('tabpanel', { name: /Vacinas/ });
  await fichaVac.getByRole('button', { name: 'Histórico de COVID-19 (vacina atualizada)' }).click();
  await fichaVac
    .getByRole('table', { name: 'Histórico de COVID-19 (vacina atualizada)' })
    .getByRole('button', { name: /^Validar/ })
    .first()
    .click();
  await expect(aviso(ccih, 'Comprovante validado.')).toBeVisible();
  await ccih.context().close();

  const depois = await abrir(browser, '000.000.002-72');
  await depois.goto('/app/rh/minha-area#vacinas');
  await expect(
    depois.locator('#painel-vacinas li', { hasText: 'COVID-19 (vacina atualizada)' }).locator('.badge'),
  ).toHaveText('Em dia');
  await depois.context().close();
});

test('RH-43: a Minha Área do Fábio mostra a hepatite B com "sorologia pendente"', async ({ browser }) => {
  const rh = await abrir(browser, 'teste.rh');
  await abrirFicha(rh, FABIO);
  await rh
    .getByRole('region', { name: 'Acesso ao sistema' })
    .or(rh.locator('[aria-labelledby="rh-acesso-titulo"]'))
    .getByRole('button', { name: 'Criar acesso padrão' })
    .click();
  await expect(aviso(rh, /Acesso criado: login 000\.000\.006-04/)).toBeVisible();
  await rh.context().close();

  const page = await entrarTrocando(browser, '000.000.006-04', '12091983', NOVA_FABIO);
  const vigia = vigiarRh(page);
  await cartaoRh(page);
  await expect(page).toHaveURL(/\/app\/rh\/minha-area$/);
  const vac = await abaDaMinhaArea(page, 'Vacinas');
  const hepB = vac.locator('li', { hasText: 'Hepatite B' });
  await expect(hepB).toContainText(
    /3 de 3 dose\(s\) · última em \d{2}\/\d{2}\/\d{4} · sorologia pendente \(a partir de \d{2}\/\d{2}\/\d{4}\)/,
  );
  await expect(hepB.locator('.badge')).toHaveText('Esquema incompleto');
  vigia.conferir();
  await page.context().close();
});

test('RH-50: Minha Área no celular — sem rolagem para o lado; o comprovante pela câmera', async ({
  browser,
}) => {
  const page = await abrir(browser, '000.000.002-72', true);
  const vigia = vigiarRh(page);
  await cartaoRh(page);
  await expect(page).toHaveURL(/\/app\/rh\/minha-area$/);
  for (const nome of ABAS_DO_FUNCIONARIO) {
    await aba(page, nome).tap();
    await expect(aba(page, nome)).toHaveAttribute('aria-selected', 'true');
    await semRolagemHorizontal(page);
  }
  // A última aba é a Denúncias (parte c): volta à Vacinas para o comprovante.
  await aba(page, 'Vacinas').tap();
  await expect(aba(page, 'Vacinas')).toHaveAttribute('aria-selected', 'true');
  const form = page.getByRole('form', { name: 'Enviar comprovante de vacina' });
  // O campo aceita foto (o celular oferece a câmera para image/*: jpg e png).
  await expect(form.getByLabel('Comprovante (foto do cartão ou PDF)')).toHaveAttribute('accept', /\.jpg/);
  await form.getByLabel('Vacina').selectOption({ label: 'Hepatite A' });
  await form.getByLabel('Data da aplicação').fill(maisDias(hoje(), -3));
  await form.getByLabel('Comprovante (foto do cartão ou PDF)').setInputFiles(IMAGEM);
  await form.getByRole('button', { name: 'Enviar para o RH' }).tap();
  await expect(aviso(page, 'Comprovante enviado. O RH vai validar o registro.')).toBeVisible();
  await semRolagemHorizontal(page);
  vigia.conferir();
  await page.context().close();
});

// ---------------------------------------------------------------------------
// Casos novos da migração (brindes, busca global, sem vínculo)

test('RH-70: ◆ brinde — o RH cadastra e lança pontos, o funcionário troca, o RH aprova e entrega', async ({
  browser,
}) => {
  const rh = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(rh);
  const dialogosRh = aceitarDialogos(rh);
  for (const b of [CANECA, SQUEEZE, { ...MOCHILA, estoque: undefined }]) {
    await rh.goto('/app/rh/brindes');
    await rh.getByRole('link', { name: /Novo brinde/ }).click();
    await rh.getByLabel('Nome').fill(b.nome);
    await rh.getByLabel('Custo em pontos').fill(String(b.custo));
    if (b.estoque !== undefined) await rh.getByLabel('Estoque').fill(String(b.estoque));
    await rh.getByRole('button', { name: /Cadastrar/ }).click();
    await expect(aviso(rh, 'Brinde cadastrado.')).toBeVisible();
  }
  const catalogo = rh.getByRole('table', { name: 'Catálogo de brindes' });
  await expect(catalogo.locator('tbody tr', { hasText: MOCHILA.nome })).toContainText('ilimitado');

  // Os pontos do Bruno, pela ficha (aba Pontuação).
  await abrirFicha(rh, BRUNO);
  await rh
    .getByRole('tablist', { name: 'Seções da ficha' })
    .getByRole('tab', { name: /^Pontuação/ })
    .click();
  const lancar = rh.getByRole('form', { name: 'Lançar pontos' });
  await lancar.getByLabel('Pontos', { exact: true }).fill('50');
  await lancar.getByLabel('Motivo').fill('Plantão extra (teste)');
  await lancar.getByRole('button', { name: 'Lançar' }).click();
  await expect(aviso(rh, /Pontos? lançad/)).toBeVisible();
  vigia.conferir();

  const func = await abrir(browser, '000.000.002-72');
  const vigiaF = vigiarRh(func);
  const dialogos = aceitarDialogos(func);
  await func.goto('/app/rh/minha-area');
  const painel = await abaDaMinhaArea(func, 'Brindes');
  const saldo = func.locator('.score-box', { hasText: 'Saldo disponível para troca' });
  await expect(saldo).toContainText('50');
  await func.getByRole('button', { name: `Trocar ${CANECA.custo} pontos por ${CANECA.nome}` }).click();
  expect(dialogos).toContain(`Trocar ${CANECA.custo} pontos por "${CANECA.nome}"?`);
  await expect(aviso(func, /Resgate solicitado! O RH vai avaliar e você será avisado\./)).toBeVisible();
  await expect(saldo).toContainText('50 acumulados − 30 reservados');
  const meus = painel.getByRole('table', { name: 'Meus resgates' });
  await expect(meus.locator('tbody tr', { hasText: CANECA.nome })).toContainText('Pendente');
  vigiaF.conferir();

  // O RH: o aviso do resgate abre a gestão filtrada pelos pendentes; aprova com resposta.
  await abrirAviso(rh, `Resgate de brinde: ${CANECA.nome}`);
  await expect(rh).toHaveURL(/\/app\/rh\/brindes\?status=pendente$/);
  const linha = rh.locator('tbody tr', { hasText: BRUNO }).filter({ hasText: CANECA.nome });
  await linha.getByLabel(`Resposta a o resgate de ${BRUNO}`).fill('Retirar no RH (teste)');
  await linha.getByRole('button', { name: `Aprovar o resgate de ${BRUNO}` }).click();
  await expect(aviso(rh, 'Resgate aprovada.')).toBeVisible();

  await func.reload();
  await expect(meus.locator('tbody tr', { hasText: CANECA.nome })).toContainText('Aprovada');
  await expect(meus).toContainText('Retirar no RH (teste)');
  await expect(saldo).toContainText('20 acumulados − 0 reservados');

  await rh.getByLabel('Status dos resgates').selectOption('aprovada');
  const aprovada = rh.locator('tbody tr', { hasText: BRUNO }).filter({ hasText: CANECA.nome });
  await aprovada.getByRole('button', { name: `Marcar como entregue o resgate de ${BRUNO}` }).click();
  await expect(aviso(rh, 'Resgate entregue.')).toBeVisible();
  await func.reload();
  await expect(meus.locator('tbody tr', { hasText: CANECA.nome })).toContainText('Entregue');
  expect(dialogosRh).toEqual([]);
  await rh.context().close();
  await func.context().close();
});

test('RH-71: ◆ brinde sem saldo fica desligado; o último do estoque some do catálogo quando reservado', async ({
  browser,
}) => {
  const func = await abrir(browser, '000.000.002-72');
  const vigia = vigiarRh(func);
  aceitarDialogos(func);
  await func.goto('/app/rh/minha-area#brindes');
  const mochila = func.locator('li', { hasText: MOCHILA.nome });
  await expect(mochila.getByRole('button')).toBeDisabled();
  await expect(mochila).toContainText('Faltam 80 pts');
  await func.getByRole('button', { name: `Trocar ${SQUEEZE.custo} pontos por ${SQUEEZE.nome}` }).click();
  await expect(aviso(func, /Resgate solicitado!/)).toBeVisible();
  // A única unidade ficou reservada pelo resgate pendente: sai do catálogo do portal.
  await expect(func.locator('li', { hasText: SQUEEZE.nome })).toHaveCount(0);
  await expect(func.locator('.score-box', { hasText: 'Saldo disponível para troca' })).toContainText(
    '20 acumulados − 10 reservados',
  );
  vigia.conferir();
  await func.context().close();

  // O RH cancela: o ponto não foi lançado (pendente) e a unidade volta ao catálogo.
  const rh = await abrir(browser, 'teste.rh');
  const dialogos = aceitarDialogos(rh);
  await rh.goto('/app/rh/brindes?status=pendente');
  const linha = rh.locator('tbody tr', { hasText: BRUNO }).filter({ hasText: SQUEEZE.nome });
  await linha.getByRole('button', { name: `Cancelar o resgate de ${BRUNO}` }).click();
  expect(dialogos).toContain('Cancelar este resgate?');
  await expect(aviso(rh, 'Resgate cancelada.')).toBeVisible();
  await rh.context().close();

  const depois = await abrir(browser, '000.000.002-72');
  await depois.goto('/app/rh/minha-area#brindes');
  await expect(depois.locator('li', { hasText: SQUEEZE.nome })).toHaveCount(1);
  await expect(depois.locator('.score-box', { hasText: 'Saldo disponível para troca' })).toContainText(
    '20 acumulados − 0 reservados',
  );
  await depois.context().close();
});

test('RH-72: ◆ busca global (Ctrl+K) sem CPF na janela e sem o termo no endereço', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh/painel');
  // Como o testador: a tela carregada, depois o atalho.
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  const janela = page.getByRole('dialog', { name: 'Busca global do RH' });
  await expect(janela).toBeVisible();
  const campo = janela.getByRole('combobox', { name: 'Buscar no RH' });
  const pedido = page.waitForRequest((r) => r.url().endsWith('/app/api/rh/busca') && r.method() === 'POST');
  await campo.pressSequentially('Fictício');
  const req = await pedido;
  expect(req.url()).not.toContain('Fict');
  const opcao = janela.getByRole('option', { name: new RegExp(BRUNO) }).first();
  await expect(opcao).toBeVisible();
  await expect(opcao).toContainText('Técnico(a) de manutenção · Manutenção');
  const texto = (await janela.textContent()) ?? '';
  expect(texto).not.toMatch(/000\.000\.002-72|00000000272|bruno\.ficticio@/);
  await opcao.click();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios\/\d+$/);
  expect(page.url()).not.toContain('Fict');
  vigia.conferir();
  await page.context().close();
});

test('RH-73: ◆ quem não está vinculado a um funcionário vê o aviso na Minha Área, sem laço', async ({
  browser,
}) => {
  const page = await abrir(browser, 'admin');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh');
  await expect(page).toHaveURL(/\/app\/rh\/painel$/);
  await page.goto('/app/rh/minha-area');
  await expect(
    page.getByText(
      'Seu usuário não está vinculado a um funcionário — a Minha Área é exclusiva de funcionários.',
    ),
  ).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/app\/rh\/minha-area$/);
  await page.getByRole('link', { name: 'Ir para o Dashboard' }).click();
  await expect(page).toHaveURL(/\/app\/rh\/painel$/);
  vigia.conferir();
  await page.context().close();
});
