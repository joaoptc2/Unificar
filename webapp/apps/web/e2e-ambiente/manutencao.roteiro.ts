/**
 * Manutenção (partes a e b) — o roteiro dos testadores reescrito para o app
 * novo (webapp/docs/roteiro-manutencao.md: os mesmos códigos MAN-01 a MAN-27
 * de docs/roteiro-de-testes/manutencao.md, e os casos novos da migração total
 * MAN-28 a MAN-31), executado PASSO A PASSO no ambiente de
 * testes: as contas teste.manutencao (Gestor da manutenção), teste.qualidade,
 * Bruno e admin, e os equipamentos, chamados e peças fictícios do
 * `scripts/ambiente-testes.php`, num banco recém-zerado. Os casos rodam na
 * ordem do roteiro e mudam os dados como os testadores mudariam (o MAN-05
 * edita o equipamento do MAN-04, o MAN-08 muda a OS do MAN-07, o MAN-29 abre
 * a notificação que o MAN-28 gerou...). Só HTTP: nenhuma leitura direta do
 * banco, para o mesmo arquivo servir no VPS de testes.
 *
 * MAN-30 e MAN-31 (a rotina disparada à mão) só rodam com AMBIENTE_COMANDO_ROTINA: o
 * comando que a TI usa para disparar a tarefa `manutencao-rotina` naquela
 * máquina (no VPS, `systemctl start unificar-tarefa@manutencao-rotina`, com
 * o executor do Node). Sem ele, o caso fica de fora e o MAN-06 gera os
 * códigos pelo botão da lista, como a pessoa faria.
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele).
 */
import { execSync } from 'node:child_process';
import { devices, expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { chamarApi, semRolagemHorizontal, vigiar } from '../e2e/apoio/telas';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
type Conta = 'teste.manutencao' | 'teste.qualidade' | '000.000.002-72' | 'admin';

const DESFIBRILADOR = 'Desfibrilador de teste';
const LAMPADA = 'Troca de lâmpada (teste)';
const RECEPCAO = 'Recepção (teste)';
const RESPONSAVEL = 'Teste Manutenção (perfil fictício)';
const SEM_ACESSO = 'Você não tem acesso a este módulo. Solicite ao administrador.';

/** O que um caso deixa para o seguinte (a ordem do roteiro). */
const memoria: { codigoMonitor?: string; tokenLocal?: string; osPorMes?: number[] } = {};

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function daqui(n: number): string {
  const [a, m, d] = hoje().split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

async function entrar(page: Page, conta: Conta): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(conta);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
}

async function abrir(browser: Browser, conta: Conta, celular = false): Promise<Page> {
  const contexto = await browser.newContext(
    celular ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {},
  );
  const page = await contexto.newPage();
  await entrar(page, conta);
  return page;
}

const aviso = (page: Page, texto: string | RegExp): Locator =>
  page.locator('.portal-avisos .alert').filter({ hasText: texto });
const menu = (page: Page): Locator => page.getByRole('complementary', { name: 'Menu: Manutenção' });
const linhaCom = (page: Page, texto: string): Locator => page.locator('tbody tr').filter({ hasText: texto });
/** O texto como expressão regular literal (o nome dos planos tem parênteses). */
const literal = (texto: string): string => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** O aviso junto da ação (peças, link anônimo, status na lista), não no topo da página. */
const avisoDaAcao = (onde: Page | Locator, texto: string | RegExp): Locator =>
  onde.locator('.man-aviso-da-acao').filter({ hasText: texto });

async function coluna(page: Page, rotulo: string): Promise<string[]> {
  return (await page.locator(`tbody td[data-rotulo="${rotulo}"]`).allInnerTexts()).map((t) => t.trim());
}

/** Abre a Manutenção pelo cartão do Início (o gesto do MAN-04, passo 1). */
async function abrirModuloPeloInicio(page: Page): Promise<void> {
  await page.goto('/app/');
  await page
    .getByRole('link', { name: /Manutenção/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/manutencao\/.+/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

const ITENS_DO_MENU = [
  'Dashboard',
  'Equipamentos',
  'Ordens de Serviço',
  'Calendário',
  'Estoque',
  'Manutenção',
  'Calibração',
  'Limpeza',
  'Inspeções',
  'Técnicos',
  'Indicadores',
  'Mapa de Calor',
  'ANVISA',
  'Buscar por código',
  'QR Codes',
  'Notificações',
  'Configurações do módulo',
];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Os 6 meses do gráfico: do 5º anterior ao atual, sempre a partir do dia 1 (AAAA-MM). */
function seisMeses(): string[] {
  const [a, m] = hoje().split('-').map(Number) as [number, number];
  return Array.from({ length: 6 }, (_, i) => {
    const t = a * 12 + (m - 1) - (5 - i);
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
  });
}
const rotuloMes = (am: string) => `${MESES_CURTOS[Number(am.slice(5, 7)) - 1]}/${am.slice(2, 4)}`;
/** 'AAAA-MM-DD' → 'DD/MM/AAAA' (o formato das telas). */
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
/** O último dia do mês seguinte ao de `d` (a regra do D1 para o plano de fim de mês). */
function fimDoMesSeguinte(d: string): string {
  const [a, m] = d.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(a, m + 1, 0)).toISOString().slice(0, 10);
}
const cartao = (page: Page, rotulo: string): Locator =>
  page.locator('.stat-card').filter({ hasText: rotulo });
const resumo = (page: Page, rotulo: string): Locator =>
  page.getByRole('row', { name: new RegExp(`^${rotulo}`) });
async function numeroDoResumo(page: Page, rotulo: string): Promise<number> {
  return Number((await resumo(page, rotulo).locator('td').innerText()).trim());
}

test('MAN-01: abrir o módulo — o Painel com os cartões, os gráficos, as últimas OS e o Resumo', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await abrirModuloPeloInicio(page);
  await expect(page).toHaveURL(/\/app\/manutencao\/painel$/);
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await expect(cartao(page, 'Equipamentos').locator('.stat-value')).toHaveText('5');
  await expect(cartao(page, 'Estoque Baixo').locator('.stat-value')).toHaveText('1');
  for (const rotulo of ['OS Abertas', 'OS Atrasadas', 'MTTR 90d', 'Conformidade Calib.'])
    await expect(cartao(page, rotulo)).toBeVisible();
  await expect(
    page.getByRole('img', { name: /^Gráfico de barras: ordens de serviço criadas por mês/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Gráfico de rosca: ordens de serviço por status' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver todas' })).toBeVisible();
  await expect(page.getByText(/Chamado de teste \d+/).first()).toBeVisible();
  // ★ do roteiro do portal: Técnicos Ativos conta quem não está inativo (aqui, 2).
  expect(await numeroDoResumo(page, 'Equipamentos Ativos')).toBe(5);
  expect(await numeroDoResumo(page, 'Técnicos Ativos')).toBe(2);
  expect(await numeroDoResumo(page, 'Peças em Estoque')).toBe(3);
  for (const item of ITENS_DO_MENU)
    await expect(menu(page).getByRole('link', { name: item, exact: true })).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MAN-02: o gráfico "OS por mês" mostra 6 meses seguidos, terminando no atual (◆ em português)', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/painel');
  await page.getByRole('button', { name: 'Ver como tabela' }).first().click();
  const tabela = page.locator('table.doc-grafico-tabela').filter({ hasText: 'OS criadas' });
  await expect(tabela).toBeVisible();
  // textContent: o cabeçalho da tabela sai em maiúsculas só pelo CSS (text-transform).
  const meses = (await tabela.locator('tbody th').allTextContents()).map((t) => t.trim());
  expect(meses).toEqual(seisMeses().map(rotuloMes));
  const porMes = (await tabela.locator('tbody td').allInnerTexts()).map((t) => Number(t.trim()));
  memoria.osPorMes = porMes;
  expect(porMes.every((n) => n > 0)).toBe(true);
  vigia.conferir();
  await page.context().close();
});

test('MAN-03: Indicadores — "OS por Mês (Últimos 6 Meses)" com os mesmos 6 meses e números do Painel', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/painel');
  await menu(page).getByRole('link', { name: 'Indicadores', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Indicadores e KPIs', level: 1 })).toBeVisible();
  for (const quadro of [
    'OS por Status',
    'OS por Tipo',
    'Equipamentos por Criticidade',
    'OS por Mês (Últimos 6 Meses)',
  ])
    await expect(page.getByText(quadro, { exact: true })).toBeVisible();
  const tabela = page
    .locator('table')
    .filter({ has: page.locator('caption', { hasText: 'OS por mês nos últimos 6 meses' }) });
  expect((await tabela.locator('td[data-rotulo="Mês"]').allInnerTexts()).map((t) => t.trim())).toEqual(
    seisMeses(),
  );
  expect(
    (await tabela.locator('td[data-rotulo="Qtd"]').allInnerTexts()).map((t) => Number(t.trim())),
  ).toEqual(memoria.osPorMes);
  vigia.conferir();
  await page.context().close();
});

test('MAN-04: Equipamentos — lista, filtros e cadastro', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await abrirModuloPeloInicio(page);
  await menu(page).getByRole('link', { name: 'Equipamentos' }).click();
  await expect(page.getByRole('heading', { name: 'Equipamentos', level: 1 })).toBeVisible();

  await page.getByLabel('Setor', { exact: true }).selectOption({ label: 'UTI' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect.poll(async () => [...new Set(await coluna(page, 'Setor'))]).toEqual(['UTI']);
  await page.getByLabel('Criticidade', { exact: true }).selectOption({ label: 'Crítica' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect.poll(async () => [...new Set(await coluna(page, 'Criticidade'))]).toEqual(['Crítica']);
  expect((await coluna(page, 'Nome')).join('|')).toContain('Bomba de infusão 07');

  await page.getByRole('link', { name: 'Limpar filtros' }).click();
  await page.getByRole('button', { name: 'Novo Equipamento' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo Equipamento' });
  await janela.getByLabel('Nome', { exact: true }).fill(DESFIBRILADOR);
  await janela.getByLabel('Fabricante', { exact: true }).fill('Fabricante inventado');
  await janela.getByLabel('Modelo', { exact: true }).fill('Modelo D');
  await janela.getByLabel('Data Aquisição', { exact: true }).fill('2026-01-31');
  await janela.getByLabel('Instalação', { exact: true }).fill('2026-02-28');
  await janela.getByLabel('Setor', { exact: true }).selectOption({ label: 'UTI' });
  await janela.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Monitor multiparamétrico' });
  await janela.getByLabel('Criticidade', { exact: true }).selectOption({ label: 'Alta' });
  await janela.getByRole('button', { name: 'Adicionar' }).click();
  await expect(
    aviso(page, /Equipamento adicionado! Código de identificação: \d{4} \d{4} \d{4}/),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: DESFIBRILADOR })).toBeVisible();
  await expect(page.getByText('31/01/2026', { exact: true })).toBeVisible();
  await expect(page.getByText('28/02/2026', { exact: true })).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MAN-05: datas do equipamento com ano errado não gravam', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/equipamentos');
  await linhaCom(page, DESFIBRILADOR)
    .getByRole('link', { name: `Editar ${DESFIBRILADOR}` })
    .click();
  await expect(page.getByRole('heading', { name: 'Editar Equipamento' })).toBeVisible();
  const aquisicao = page.getByLabel('Data Aquisição', { exact: true });
  await aquisicao.fill('0027-01-31');
  await page.getByRole('button', { name: 'Salvar' }).click();
  expect(await aquisicao.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  await aquisicao.fill('2026-01-31');
  const instalacao = page.getByLabel('Data de Instalação', { exact: true });
  await instalacao.fill('2101-12-31');
  await page.getByRole('button', { name: 'Salvar' }).click();
  expect(await instalacao.evaluate((el: HTMLInputElement) => el.validity.rangeOverflow)).toBe(true);
  await expect(page).toHaveURL(/\/editar$/);

  // "Se de algum jeito a data chegar ao sistema": a mensagem do servidor, nada gravado.
  const id = /equipamentos\/(\d+)\/editar/.exec(page.url())![1];
  const r = await chamarApi(page, 'GET', `/manutencao/equipamentos/${id}/formulario`);
  const { id: _id, ...campos } = (r.json as { equipamento: Record<string, unknown> }).equipamento;
  const recusa = await chamarApi(page, 'PUT', `/manutencao/equipamentos/${id}`, {
    ...campos,
    dataAquisicao: '0027-01-31',
  });
  expect(recusa.status).toBe(422);
  expect(JSON.stringify(recusa.json)).toContain(
    'Data de aquisição ou de instalação inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).',
  );

  await instalacao.fill('2026-02-28');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Equipamento atualizado!')).toBeVisible();
  await expect(page.getByText('31/01/2026', { exact: true })).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MAN-30: a rotina disparada à mão dá o código a quem não tem (TI)', async ({ browser }) => {
  const comando = process.env.AMBIENTE_COMANDO_ROTINA;
  test.skip(!comando, 'sem AMBIENTE_COMANDO_ROTINA: o MAN-06 gera os códigos pelo botão');
  const page = await abrir(browser, 'teste.manutencao');
  await page.goto('/app/manutencao/equipamentos');
  await expect(page.getByText(/Ainda faltam \d+ equipamento\(s\) sem código/)).toBeVisible();
  const saida = execSync(comando!, { encoding: 'utf8' });
  // O registro e a saída da rotina: só contagens (nenhum nome de equipamento).
  expect(saida).toMatch(/Códigos de identificação atribuídos: \d+\./);
  expect(saida).not.toMatch(/Monitor|Bomba|Gerador|Ar-condicionado/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Equipamentos', level: 1 })).toBeVisible();
  await expect(page.getByText(/equipamento\(s\) sem código de identificação/)).toHaveCount(0);
  // Parte (b): o passo 3 avisa o estoque baixo do fusível (um aviso por pessoa por dia).
  await page.goto('/app/manutencao/notificacoes');
  await expect(page.getByRole('link', { name: /Estoque baixo: Fusível 10A/ })).toHaveCount(1);
  await page.context().close();
});

test('MAN-06: etiquetas dos selecionados e busca por código', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page.context());
  await page.goto('/app/manutencao/equipamentos');
  await expect(page.getByRole('heading', { name: 'Equipamentos', level: 1 })).toBeVisible();
  // DM6: os equipamentos do ambiente nascem sem código; a rotina ou o botão dão.
  const gerar = page.getByRole('button', { name: 'Gerar códigos agora' });
  if (await gerar.isVisible()) {
    await gerar.click();
    await expect(aviso(page, /Códigos de identificação atribuídos: \d+\./)).toBeVisible();
    await expect(gerar).toHaveCount(0);
  }
  await page.getByLabel('Selecionar Monitor multiparamétrico leito 1').check();
  await page.getByLabel('Selecionar Bomba de infusão 07').check();
  const botao = page.getByRole('button', { name: /Etiquetas dos selecionados/ });
  await expect(botao).toContainText('2');
  const [etiquetas] = await Promise.all([page.context().waitForEvent('page'), botao.click()]);
  await etiquetas.waitForLoadState();
  await expect(etiquetas).toHaveTitle('Etiquetas de equipamento (2)');
  await expect(etiquetas.getByText('2 etiqueta(s)')).toBeVisible();
  await expect(etiquetas.getByRole('button', { name: /Imprimir/ })).toBeVisible();
  await expect(etiquetas.locator('svg').first()).toBeVisible();
  await etiquetas.close();

  // O código de 12 dígitos na página do equipamento.
  await linhaCom(page, 'Monitor multiparamétrico leito 1')
    .getByRole('link', { name: 'Histórico de Monitor multiparamétrico leito 1' })
    .click();
  await expect(page.getByRole('heading', { name: 'Monitor multiparamétrico leito 1' })).toBeVisible();
  const codigo = (
    await page
      .locator('.font-monospace')
      .filter({ hasText: /^\d{4} \d{4} \d{4}$/ })
      .first()
      .innerText()
  ).replace(/\s/g, '');
  expect(codigo).toMatch(/^\d{12}$/);
  memoria.codigoMonitor = codigo;

  await menu(page).getByRole('link', { name: 'Buscar por código' }).click();
  const campo = page.getByLabel('Código de identificação (12 dígitos)', { exact: true });
  await campo.fill(codigo);
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.getByRole('heading', { name: 'Monitor multiparamétrico leito 1' })).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MAN-07: Ordens de serviço — lista, filtros e nova OS', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/equipamentos');
  await menu(page).getByRole('link', { name: 'Ordens de Serviço' }).click();
  await expect(page.getByRole('heading', { name: 'Ordens de Serviço', level: 1 })).toBeVisible();
  for (const c of ['OS', 'Título', 'Tipo', 'Prioridade', 'Status', 'Responsável', 'Data', 'Ações'])
    await expect(page.getByRole('columnheader', { name: c, exact: true })).toBeVisible();

  await page.getByLabel('Status', { exact: true }).selectOption({ label: 'Concluída' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/status=completed/);
  await expect
    .poll(
      async () =>
        new Set(
          await page
            .locator('tbody td[data-rotulo="Status"] select')
            .evaluateAll((s) => s.map((x) => (x as HTMLSelectElement).value)),
        ),
    )
    .toEqual(new Set(['completed']));
  await page.getByLabel('Tipo', { exact: true }).selectOption({ label: 'Preventiva' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect.poll(async () => [...new Set(await coluna(page, 'Tipo'))]).toEqual(['Preventiva']);

  await page.getByRole('link', { name: 'Limpar filtros' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/os$/);
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('');
  await page.getByRole('textbox', { name: 'Buscar', exact: true }).fill('aberto em 31');
  await page.getByRole('textbox', { name: 'Buscar', exact: true }).press('Enter');
  await expect(page).toHaveURL(/busca=aberto/);
  await expect
    .poll(async () => (await coluna(page, 'Título')).every((t) => t.includes('aberto em 31')))
    .toBe(true);
  expect((await coluna(page, 'Título')).length).toBeGreaterThan(0);

  await page.getByRole('link', { name: 'Limpar filtros' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/os$/);
  await page.getByRole('button', { name: 'Nova OS' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  await janela.getByLabel('Título', { exact: true }).fill(LAMPADA);
  await janela.getByLabel('Prioridade', { exact: true }).selectOption({ label: 'Média' });
  await janela.getByLabel('Equipamento (opcional)', { exact: true }).selectOption({ label: 'Nenhum' });
  await janela.getByLabel('Responsável', { exact: true }).selectOption({ label: RESPONSAVEL });
  await janela.getByLabel('Data Prevista', { exact: true }).fill(daqui(3));
  await janela.getByLabel('Descrição', { exact: true }).fill('Lâmpada queimada no corredor (fictício).');
  await janela.getByRole('button', { name: 'Criar OS' }).click();
  await expect(aviso(page, /OS OS-\S+ criada com sucesso!/)).toBeVisible();
  const primeira = page.locator('tbody tr').first();
  await expect(primeira).toContainText(LAMPADA);
  await expect(primeira.getByRole('combobox')).toHaveValue('open');
  vigia.conferir();
  await page.context().close();
});

test('MAN-08: mudar o status de uma OS na própria lista', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/painel');
  const concluidas = await numeroDoResumo(page, 'OS Concluídas');
  await page.goto('/app/manutencao/os');
  // Escolher não grava: o "Aplicar" ao lado grava, e o resultado aparece na
  // própria linha (as correções da revisão da parte a, web2-02 e web2-04).
  const status = linhaCom(page, LAMPADA).getByRole('combobox');
  const aplicar = linhaCom(page, LAMPADA).getByRole('button', { name: /^Aplicar/ });
  const naLinha = linhaCom(page, LAMPADA).locator('.man-aviso-da-acao');
  await status.selectOption({ label: 'Em Andamento' });
  await aplicar.click();
  await expect(naLinha.filter({ hasText: 'Status atualizado!' })).toBeVisible();
  await status.selectOption({ label: 'Concluída' });
  await aplicar.click();
  await expect(naLinha.filter({ hasText: 'Status atualizado!' })).toBeVisible();
  await expect(aplicar).toHaveCount(0);
  await page.reload();
  await expect(linhaCom(page, LAMPADA).getByRole('combobox')).toHaveValue('completed');
  // O Dashboard conta a OS concluída (Resumo › OS Concluídas).
  await page.goto('/app/manutencao/painel');
  expect(await numeroDoResumo(page, 'OS Concluídas')).toBe(concluidas + 1);
  vigia.conferir();
  await page.context().close();
});

test('MAN-09: editar OS, usar peça e estoque insuficiente', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  vigia.permitir(/status of 409/);
  await page.goto('/app/manutencao/os?status=in_progress');
  await expect(page.getByRole('heading', { name: 'Ordens de Serviço', level: 1 })).toBeVisible();
  const alvo = page
    .locator('tbody tr')
    .filter({ hasText: /Chamado de teste/ })
    .first();
  const titulo = (await alvo.locator('td[data-rotulo="Título"]').innerText()).trim();
  await alvo.getByRole('link', { name: /Abrir a OS/ }).click();
  await expect(page.getByRole('heading', { name: /Editar OS: OS-/ })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^Título/ })).toHaveValue(titulo);

  await page.getByLabel('Solução', { exact: true }).fill('Solução inventada para o teste.');
  await page.getByLabel('Horas de Trabalho', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Salvar Alterações' }).click();
  await expect(aviso(page, 'OS atualizada!')).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Solução', { exact: true })).toHaveValue('Solução inventada para o teste.');

  const pecas = page.locator('.card').filter({ hasText: 'Peças Utilizadas' });
  await pecas
    .getByLabel('Peça', { exact: true })
    .selectOption({ label: 'FLT-01 - Filtro de ar G4 (est: 12)' });
  await pecas.getByLabel('Quantidade', { exact: true }).fill('2');
  await pecas.getByRole('button', { name: 'Adicionar Peça' }).click();
  await expect(avisoDaAcao(pecas, 'Peça adicionada.')).toBeVisible();
  await expect(pecas.locator('tbody tr').filter({ hasText: 'Filtro de ar G4' })).toHaveCount(1);
  await pecas.getByLabel('Peça', { exact: true }).selectOption({ label: 'FUS-10 - Fusível 10A (est: 3)' });
  await pecas.getByLabel('Quantidade', { exact: true }).fill('5');
  await pecas.getByRole('button', { name: 'Adicionar Peça' }).click();
  await expect(avisoDaAcao(pecas, 'Estoque insuficiente para esta peça.')).toBeVisible();
  await expect(pecas.locator('tbody tr').filter({ hasText: 'Fusível 10A' })).toHaveCount(0);
  await expect(
    pecas
      .getByLabel('Peça', { exact: true })
      .locator('option', { hasText: 'FLT-01 - Filtro de ar G4 (est: 10)' }),
  ).toHaveCount(1);
  // Passo 5: a tela Estoque mostra o saldo novo.
  await page.goto('/app/manutencao/estoque');
  await expect(linhaCom(page, 'Filtro de ar G4').locator('td[data-rotulo="Qtd."]')).toHaveText('10');
  vigia.conferir();
  await page.context().close();
});

test('MAN-10: data prevista da OS com ano errado não grava', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/os');
  await page.getByRole('button', { name: 'Nova OS' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  await janela.getByLabel('Título', { exact: true }).fill('Data com ano errado (teste)');
  const data = janela.getByLabel('Data Prevista', { exact: true });
  await data.fill('0027-03-15');
  await janela.getByRole('button', { name: 'Criar OS' }).click();
  expect(await data.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  await expect(janela).toBeVisible();
  const recusa = await chamarApi(page, 'POST', '/manutencao/os', {
    titulo: 'Data com ano errado (teste)',
    dataPrevista: '0027-03-15',
  });
  expect(recusa.status).toBe(422);
  expect(JSON.stringify(recusa.json)).toContain(
    'Data agendada inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).',
  );
  await janela.getByRole('button', { name: 'Cancelar' }).click();
  await page.goto('/app/manutencao/os?busca=ano+errado');
  await expect(page.locator('tbody tr').filter({ hasText: 'Data com ano errado' })).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

const GERADOR = 'Teste mensal do gerador (dia 31)';
const FILTROS = 'Limpeza de filtros (fim do mês)';
const TRIMESTRAL = 'Preventiva trimestral do monitor';
const PLANO_BOMBA = 'Inspeção da bomba (teste)';
const LAMPADA_PECA = 'Lâmpada de teste';
const TECNICO = 'Técnico Fictício de Teste';
const linhaPlano = (page: Page, titulo: string): Locator =>
  page.locator('tbody tr').filter({ has: page.locator('td[data-rotulo="Título"]', { hasText: titulo }) });
const proximaDoPlano = async (page: Page, titulo: string): Promise<string> =>
  (await linhaPlano(page, titulo).locator('td[data-rotulo="Próxima Data"]').innerText()).trim();

/** "Gerar OS" com a confirmação do PHP; devolve a próxima data do aviso (AAAA-MM-DD). */
async function gerarOs(page: Page, titulo: string): Promise<string> {
  page.once('dialog', (d) => {
    expect(d.message()).toBe(`Gerar OS preventiva para '${titulo}'?`);
    void d.accept();
  });
  await linhaPlano(page, titulo)
    .getByRole('button', { name: `Gerar OS do plano ${titulo}` })
    .click();
  const texto = await aviso(page, /OS OS-\S+ criada! Próxima manutenção: \d{4}-\d{2}-\d{2}/).innerText();
  return /(\d{4}-\d{2}-\d{2})/.exec(texto)![1]!;
}

async function abrirPreventivas(page: Page): Promise<void> {
  await page.goto('/app/manutencao/painel');
  await menu(page).getByRole('link', { name: 'Manutenção', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Manutenção Preventiva', level: 1 })).toBeVisible();
}

test('MAN-11: plano mensal no dia 31 — "Gerar OS" vai para o fim de fevereiro', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await abrirPreventivas(page);
  const ano = Number(hoje().slice(0, 4)) + 1;
  expect(await proximaDoPlano(page, GERADOR)).toBe(`31/01/${ano}`);
  const bissexto = (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
  const esperada = `${ano}-02-${bissexto ? '29' : '28'}`;
  expect(await gerarOs(page, GERADOR)).toBe(esperada);
  await expect(linhaPlano(page, GERADOR).locator('td[data-rotulo="Próxima Data"]')).toHaveText(br(esperada));
  await expect(linhaPlano(page, GERADOR).locator('td[data-rotulo="Última Execução"]')).toContainText(
    br(hoje()),
  );
  await page.goto('/app/manutencao/os');
  await expect(page.locator('tbody tr').filter({ hasText: `Manutenção: ${GERADOR}` })).toHaveCount(1);
  vigia.conferir();
  await page.context().close();
});

test('MAN-12: plano de fim de mês — "Gerar OS" vai para o último dia do mês seguinte', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await abrirPreventivas(page);
  const [d, m, a] = (await proximaDoPlano(page, FILTROS)).split('/');
  const atual = `${a}-${m}-${d}`;
  // O ambiente põe o plano no último dia do mês que vem.
  expect(atual).toBe(fimDoMesSeguinte(hoje()));
  const esperada = fimDoMesSeguinte(atual);
  expect(await gerarOs(page, FILTROS)).toBe(esperada);
  await expect(linhaPlano(page, FILTROS).locator('td[data-rotulo="Próxima Data"]')).toHaveText(br(esperada));
  vigia.conferir();
  await page.context().close();
});

test('MAN-13: plano trimestral em 30/11/2027 vai para 29/02/2028', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await abrirPreventivas(page);
  expect(await proximaDoPlano(page, TRIMESTRAL)).toBe('30/11/2027');
  expect(await gerarOs(page, TRIMESTRAL)).toBe('2028-02-29');
  await expect(linhaPlano(page, TRIMESTRAL).locator('td[data-rotulo="Próxima Data"]')).toHaveText(
    '29/02/2028',
  );
  vigia.conferir();
  await page.context().close();
});

test('MAN-14: novo plano, editar e histórico', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await abrirPreventivas(page);
  await page.getByRole('button', { name: 'Novo Plano' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo Plano de Manutenção' });
  await janela.getByLabel('Título').fill(PLANO_BOMBA);
  await janela.getByLabel('Equipamento').selectOption({ label: 'BIN-07 - Bomba de infusão 07' });
  await janela.getByLabel('Frequência').selectOption({ label: 'Semanal' });
  await janela.getByLabel('Próxima Data').fill(daqui(7));
  await janela.getByRole('button', { name: 'Criar Plano' }).click();
  await expect(aviso(page, 'Plano de manutenção criado!')).toBeVisible();
  await expect(linhaPlano(page, PLANO_BOMBA).locator('td[data-rotulo="Frequência"]')).toHaveText('Semanal');

  await linhaPlano(page, PLANO_BOMBA)
    .getByRole('button', { name: `Editar o plano ${PLANO_BOMBA}` })
    .click();
  const edicao = page.getByRole('dialog', { name: `Editar: ${PLANO_BOMBA}` });
  await edicao.getByLabel('Frequência').selectOption({ label: 'Quinzenal' });
  await edicao.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Plano atualizado!')).toBeVisible();
  await expect(linhaPlano(page, PLANO_BOMBA).locator('td[data-rotulo="Frequência"]')).toHaveText('Quinzenal');

  await linhaPlano(page, GERADOR)
    .getByRole('button', { name: `Histórico do plano ${GERADOR}` })
    .click();
  const historico = page.getByRole('dialog', { name: `Histórico: ${GERADOR}` });
  await expect(historico.getByText(`Manutenção: ${GERADOR}`)).toBeVisible();
  await page.keyboard.press('Escape');
  vigia.conferir();
  await page.context().close();
});

test('MAN-15: próxima data do plano com ano errado não grava', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await abrirPreventivas(page);
  const antes = await proximaDoPlano(page, PLANO_BOMBA);
  await linhaPlano(page, PLANO_BOMBA)
    .getByRole('button', { name: `Editar o plano ${PLANO_BOMBA}` })
    .click();
  const edicao = page.getByRole('dialog', { name: `Editar: ${PLANO_BOMBA}` });
  const data = edicao.getByLabel('Próxima Data');
  await data.fill('0027-01-31');
  await edicao.getByRole('button', { name: 'Salvar' }).click();
  expect(await data.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  await data.fill('2101-01-31');
  await edicao.getByRole('button', { name: 'Salvar' }).click();
  expect(await data.evaluate((el: HTMLInputElement) => el.validity.rangeOverflow)).toBe(true);
  await expect(edicao).toBeVisible();
  // "Se de algum jeito a data chegar ao sistema": a mensagem do servidor, nada gravado.
  const id = (await chamarApi(page, 'GET', '/manutencao/preventivas')).json as {
    itens: { id: number; titulo: string }[];
  };
  const plano = id.itens.find((p) => p.titulo === PLANO_BOMBA)!;
  const recusa = await chamarApi(page, 'PUT', `/manutencao/preventivas/${plano.id}`, {
    titulo: PLANO_BOMBA,
    frequencia: 'biweekly',
    proximaData: '0027-01-31',
    descricao: null,
    status: 'active',
  });
  expect(recusa.status).toBe(422);
  expect(JSON.stringify(recusa.json)).toContain(
    'Próxima data inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).',
  );
  await edicao.getByRole('button', { name: 'Cancelar' }).click();
  await page.reload();
  expect(await proximaDoPlano(page, PLANO_BOMBA)).toBe(antes);
  vigia.permitir(/status of 422/);
  vigia.conferir();
  await page.context().close();
});

test('MAN-16: calibração — registrar, ano errado barrado e o filtro Situação', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/painel');
  await menu(page).getByRole('link', { name: 'Calibração', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Calibração de Equipamentos', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Nova calibração' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Calibração' });
  await janela.getByLabel('Equipamento').selectOption({ label: 'Monitor multiparamétrico leito 1 (MON-01)' });
  await janela.getByLabel('Data da calibração').fill('2026-08-31');
  const proxima = janela.getByLabel('Próxima calibração');
  await proxima.fill('0027-02-28');
  await janela.getByLabel('Órgão/Empresa').fill('Laboratório inventado');
  await janela.getByLabel('Responsável técnico').fill('Responsável inventado');
  await janela.getByLabel('Resultado').selectOption({ label: 'Conforme' });
  await janela.getByRole('button', { name: 'Salvar' }).click();
  expect(await proxima.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  await expect(janela).toBeVisible();
  await proxima.fill('2027-02-28');
  await janela.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Calibração registrada!')).toBeVisible();
  const linha = page.locator('tbody tr').filter({ hasText: 'Laboratório inventado' });
  await expect(linha.locator('td[data-rotulo="Próxima"]')).toHaveText('28/02/2027');
  await page.getByLabel('Situação').selectOption({ label: 'Vencidas' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(/status=overdue/);
  await expect(linha).toHaveCount(0);
  await page.goBack();
  await expect(linha).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MAN-17: estoque — filtro, nova peça e saída', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/painel');
  await menu(page).getByRole('link', { name: 'Estoque', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Estoque', level: 1 })).toBeVisible();
  await page.getByLabel('Nível').selectOption({ label: 'Estoque Baixo' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(linhaCom(page, 'Fusível 10A')).toBeVisible();
  await expect(linhaCom(page, 'Filtro de ar G4')).toHaveCount(0);
  await page.getByLabel('Nível').selectOption({ label: 'Todos' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(linhaCom(page, 'Filtro de ar G4')).toBeVisible();

  await page.getByRole('button', { name: 'Nova Peça' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Peça' });
  await janela.getByLabel('Nome').fill(LAMPADA_PECA);
  await janela.getByLabel('Código').fill('LAM-01');
  await janela.getByLabel('Quantidade Inicial').fill('10');
  await janela.getByLabel('Qtd. Mínima').fill('2');
  await janela.getByLabel('Unidade').fill('un');
  await janela.getByRole('button', { name: 'Adicionar Peça' }).click();
  await expect(aviso(page, 'Peça adicionada ao estoque!')).toBeVisible();

  await linhaCom(page, LAMPADA_PECA)
    .getByRole('link', { name: `Editar a peça ${LAMPADA_PECA}` })
    .click();
  await expect(page.getByRole('heading', { name: `Editar Peça: ${LAMPADA_PECA}`, level: 1 })).toBeVisible();
  await page.getByLabel('Tipo').selectOption({ label: 'Saída' });
  await page.getByLabel('Quantidade', { exact: true }).fill('3');
  await page.getByLabel('Motivo (opcional)').fill('teste');
  await page.getByRole('button', { name: 'Lançar' }).click();
  await expect(aviso(page, 'Movimentação registrada!')).toBeVisible();
  await expect(linhaCom(page, LAMPADA_PECA).locator('td[data-rotulo="Qtd."]')).toHaveText('7');
  vigia.conferir();
  await page.context().close();
});

test('MAN-18: estoque — a peça usada em OS não sai; a outra sai', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  vigia.permitir(/status of 422/);
  await page.goto('/app/manutencao/estoque');
  page.once('dialog', (d) => {
    expect(d.message()).toBe('Tem certeza que deseja excluir esta peça?');
    void d.accept();
  });
  await linhaCom(page, 'Filtro de ar G4')
    .getByRole('button', { name: 'Excluir a peça Filtro de ar G4' })
    .click();
  await expect(
    aviso(
      page,
      'Esta peça já foi usada em ordens de serviço e não pode ser excluída. Para tirá-la de uso, edite a peça e mude a situação para Inativo.',
    ),
  ).toBeVisible();
  await expect(linhaCom(page, 'Filtro de ar G4')).toBeVisible();
  // As entradas e saídas continuam (a do MAN-09 inclusive).
  await linhaCom(page, 'Filtro de ar G4')
    .getByRole('link', { name: 'Editar a peça Filtro de ar G4' })
    .click();
  await expect(
    page
      .locator('tbody tr')
      .filter({ has: page.locator('td[data-rotulo="Tipo"]') })
      .first(),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Voltar' }).click();
  page.once('dialog', (d) => void d.accept());
  await linhaCom(page, LAMPADA_PECA)
    .getByRole('button', { name: `Excluir a peça ${LAMPADA_PECA}` })
    .click();
  await expect(aviso(page, 'Peça removida do estoque.')).toBeVisible();
  await expect(linhaCom(page, LAMPADA_PECA)).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

test('MAN-19: técnicos — lista e novo técnico; o Resumo do painel conta 3', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/painel');
  await menu(page).getByRole('link', { name: 'Técnicos', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Equipe Técnica', level: 1 })).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Novo Técnico' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo Técnico' });
  await janela.getByLabel('Nome').fill(TECNICO);
  await janela.getByLabel('Especialidade').fill('Refrigeração');
  await janela.getByLabel('Telefone').fill('(00) 90000-0000');
  await janela.getByLabel('Email').fill('tecnico.ficticio@example.com');
  await janela.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, 'Técnico adicionado!')).toBeVisible();
  await expect(linhaCom(page, TECNICO)).toBeVisible();
  await page.goto('/app/manutencao/painel');
  expect(await numeroDoResumo(page, 'Técnicos Ativos')).toBe(3);
  vigia.conferir();
  await page.context().close();
});

test('MAN-20: calendário — meses, "Hoje" e os eventos dos planos e da calibração', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/painel');
  await menu(page).getByRole('link', { name: 'Calendário', exact: true }).click();
  const titulo = page.getByRole('heading', { level: 1 });
  await expect(titulo).toHaveText(/^Calendário — /);
  const deHoje = await titulo.innerText();
  for (const dia of ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'])
    await expect(page.getByRole('columnheader', { name: dia, exact: true })).toBeVisible();
  await expect(page.locator('td[aria-current="date"]')).toHaveCount(1);
  // As setas andam um mês por vez até fevereiro do ano que vem; "Hoje" volta.
  const alvo = `${Number(hoje().slice(0, 4)) + 1}-02`;
  for (let i = 0; i < 14 && !page.url().endsWith(`mes=${alvo}`); i++) {
    await page.getByRole('link', { name: 'Próximo mês' }).click();
    await expect(titulo).not.toHaveText(deHoje);
  }
  await expect(page).toHaveURL(new RegExp(`mes=${alvo}$`));
  const eventos = page.locator('table').filter({ has: page.locator('caption', { hasText: /^Eventos de/ }) });
  await expect(eventos.getByText(`${GERADOR} - Gerador principal`)).toBeVisible();
  await expect(eventos.getByText(/Monitor multiparamétrico leito 1/)).toBeVisible();
  await page.getByRole('link', { name: 'Hoje' }).click();
  await expect(titulo).toHaveText(deHoje);
  vigia.conferir();
  await page.context().close();
});

test('MAN-21: limpeza e inspeções abrem; o filtro de datas funciona e a data inválida vale como vazia', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/painel');
  await menu(page).getByRole('link', { name: 'Limpeza', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Execuções de limpeza', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Checklists' }).click();
  await expect(page.getByRole('heading', { name: 'Checklists de Limpeza', level: 1 })).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'Registrar' }).click();
  await expect(page.getByRole('heading', { name: 'Registrar execução de limpeza', level: 1 })).toBeVisible();
  await page.goBack();
  await page.getByLabel('De', { exact: true }).fill(daqui(-30));
  await page.getByLabel('Até', { exact: true }).fill(hoje());
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/de=\d{4}-\d{2}-\d{2}&ate=/);
  await expect(page.getByText('Nenhuma execução no período.')).toBeVisible();
  await page.goto('/app/manutencao/limpeza?de=2026-02-31&ate=abc');
  await expect(page.getByRole('heading', { name: 'Execuções de limpeza', level: 1 })).toBeVisible();
  await expect(page.getByLabel('De', { exact: true })).toHaveValue('');

  await menu(page).getByRole('link', { name: 'Inspeções', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Inspeções', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Rotas' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/inspecoes\/rotas$/);
  await page.goBack();
  await page.getByRole('link', { name: 'Nova inspeção' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/inspecoes\/executar$/);
  vigia.conferir();
  await page.context().close();
});

test('MAN-31: a rotina disparada à mão avisa a preventiva vencida e não repete (TI)', async ({ browser }) => {
  const comando = process.env.AMBIENTE_COMANDO_ROTINA;
  test.skip(!comando, 'sem AMBIENTE_COMANDO_ROTINA');
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  // O plano do MAN-14 com a próxima data ontem (como se a rotina tivesse ficado parada).
  await abrirPreventivas(page);
  await linhaPlano(page, PLANO_BOMBA)
    .getByRole('button', { name: `Editar o plano ${PLANO_BOMBA}` })
    .click();
  const edicao = page.getByRole('dialog', { name: `Editar: ${PLANO_BOMBA}` });
  await edicao.getByLabel('Próxima Data').fill(daqui(-1));
  await edicao.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Plano atualizado!')).toBeVisible();
  await expect(linhaPlano(page, PLANO_BOMBA).locator('td[data-rotulo="Próxima Data"]')).toContainText(
    '(Atrasada)',
  );

  const saida = execSync(comando!, { encoding: 'utf8' });
  expect(saida).not.toMatch(/Bomba|Fusível|Inspeção|Gerador|@/);
  await page.reload();
  // DM102: a rotina conta a próxima data a partir de hoje (quinzenal).
  await expect(linhaPlano(page, PLANO_BOMBA).locator('td[data-rotulo="Próxima Data"]')).toHaveText(
    br(daqui(14)),
  );

  await page.goto('/app/manutencao/notificacoes');
  const preventiva = page.getByRole('link', {
    name: new RegExp(`^Preventiva gerada: ${literal(PLANO_BOMBA)}$`),
  });
  await expect(preventiva).toHaveCount(1);
  // DM101: o aviso de atraso vem da rotina (um por plano por dia).
  await expect(
    page.getByText(`Manutenção "${PLANO_BOMBA}" do equipamento "Bomba de infusão 07" está atrasada.`),
  ).toHaveCount(1);
  await preventiva.click();
  await expect(page).toHaveURL(/\/app\/manutencao\/os\/\d+$/);
  await expect(page.getByRole('textbox', { name: /^Título/ })).toHaveValue(`[Preventiva] ${PLANO_BOMBA}`);

  // Disparar de novo: nenhum aviso repetido.
  execSync(comando!, { encoding: 'utf8' });
  await page.goto('/app/manutencao/notificacoes');
  await expect(
    page.getByRole('link', { name: new RegExp(`^Preventiva gerada: ${literal(PLANO_BOMBA)}$`) }),
  ).toHaveCount(1);
  vigia.conferir();
  await page.context().close();
});

test('MAN-22: link anônimo da OS abre sem login', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/os?status=completed');
  const alvo = page
    .locator('tbody tr')
    .filter({ hasText: /Chamado de teste/ })
    .first();
  const numero = (await alvo.locator('td[data-rotulo="OS"]').innerText()).trim();
  await alvo.getByRole('link', { name: /Abrir a OS/ }).click();
  const quadro = page.locator('.card').filter({ hasText: 'Link Anônimo' });
  await quadro.getByRole('button', { name: 'Gerar Link Anônimo' }).click();
  await expect(avisoDaAcao(quadro, /Link anônimo gerado! Token: [a-f0-9]+/)).toBeVisible();
  const link = (await quadro.locator('code').innerText()).trim();
  // DM7: o link sai no formato antigo, que o tradutor atende depois da virada.
  expect(link).toMatch(/\/index\.php\?m=manutencao&page=anonymous-os&token=[a-f0-9]+$/);
  const token = new URL(link).searchParams.get('token')!;

  const anonima = await browser.newContext();
  const semSessao = await anonima.newPage();
  const vigiaAnon = vigiar(semSessao);
  await semSessao.goto(`/app/publico/manutencao/os?token=${token}`);
  await expect(semSessao.getByText(`OS ${numero}`)).toBeVisible();
  await expect(semSessao.getByText('Concluída', { exact: true }).first()).toBeVisible();
  vigiaAnon.conferir();
  await anonima.close();
  vigia.conferir();
  await page.context().close();
});

test('MAN-23: exportar (CSV) e imprimir a lista de OS', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page.context());
  await page.goto('/app/manutencao/os');
  const [baixado] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV' }).click(),
  ]);
  expect(baixado.suggestedFilename()).toMatch(/^ordens_servico_\d{8}_\d{6}\.csv$/);
  const texto = Buffer.concat((await (await baixado.createReadStream()).toArray()) as Buffer[]).toString(
    'utf8',
  );
  expect(texto).toContain(LAMPADA);
  expect(texto).toContain('Chamado de teste');

  const [impressao] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('link', { name: 'Imprimir' }).click(),
  ]);
  await impressao.waitForLoadState();
  await expect(impressao.getByText(LAMPADA)).toBeVisible();
  await expect(impressao.locator('.portal-sidebar, nav')).toHaveCount(0);
  await impressao.close();
  vigia.conferir();
  await page.context().close();
});

test('MAN-24: Mapa de Calor, ANVISA, QR Codes e Notificações', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/equipamentos');
  await menu(page).getByRole('link', { name: 'QR Codes' }).click();
  await expect(page.getByRole('heading', { name: 'Locais com QR Code', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Novo local' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo local' });
  await janela.getByLabel('Nome do local', { exact: true }).fill(RECEPCAO);
  await janela.getByLabel('Setor', { exact: true }).selectOption({ label: 'UTI' });
  await janela.getByRole('button', { name: 'Criar' }).click();
  await expect(aviso(page, /Local criado! Token: [a-f0-9]+/)).toBeVisible();
  const link = await linhaCom(page, RECEPCAO).getByLabel(`Link do local ${RECEPCAO}`).inputValue();
  expect(link).toMatch(/\/index\.php\?m=manutencao&page=qr-scan&token=[a-f0-9]+$/);
  memoria.tokenLocal = new URL(link).searchParams.get('token')!;

  await menu(page).getByRole('link', { name: 'Notificações' }).click();
  await expect(page.getByRole('heading', { name: /Notificações/, level: 1 })).toBeVisible();
  // DM1: o estoque baixo aparece em "Atenção" sem virar notificação gravada.
  await expect(page.getByText('Atenção', { exact: true })).toBeVisible();
  await expect(page.getByText(/Peça "Fusível 10A" com estoque baixo: 3\/10\./)).toBeVisible();
  // Abrir a página não grava aviso (nem o "Estoque Baixo" do GET do portal). Os avisos da
  // rotina (MAN-30, quando disparada) são outros: "Estoque baixo: Fusível 10A".
  const doGet = page.getByRole('main').getByRole('link', { name: /Estoque Baixo/ });
  await expect(doGet).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Atenção', { exact: true })).toBeVisible();
  await expect(doGet).toHaveCount(0);
  if (!process.env.AMBIENTE_COMANDO_ROTINA)
    await expect(page.getByRole('main').getByText('Nenhuma notificação.')).toBeVisible();

  await menu(page).getByRole('link', { name: 'Mapa de Calor', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mapa de Calor por Setor', level: 1 })).toBeVisible();
  await expect(page.locator('tbody tr').filter({ hasText: 'UTI' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Últimos 90 dias' }).click();
  await expect(page).toHaveURL(/periodo=90$/);
  await menu(page).getByRole('link', { name: 'ANVISA', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Relatório ANVISA', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Calibrações Vencidas/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Manutenções Preventivas Atrasadas/ })).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MAN-28: o QR do local no celular, sem login (limpeza e chamado)', async ({ browser }) => {
  expect(memoria.tokenLocal, 'o MAN-24 cria o local').toBeTruthy();
  const contexto = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } });
  const page = await contexto.newPage();
  const vigia = vigiar(page);
  await page.goto(`/app/publico/manutencao/local?token=${memoria.tokenLocal}`);
  await expect(page.getByRole('heading', { name: RECEPCAO })).toBeVisible();
  await semRolagemHorizontal(page);
  await page.getByRole('button', { name: /Limpeza/ }).click();
  await expect(page.getByRole('heading', { name: 'Registrado!' })).toBeVisible();
  // O parágrafo do cartão (a região oculta para o leitor de tela repete o texto).
  await expect(
    page
      .getByRole('paragraph')
      .filter({ hasText: /Solicitacao de limpeza registrada \(OS \S+\) para o local/ }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Nova solicitação' }).click();
  await page.getByRole('link', { name: /Manutenção/ }).click();
  await expect(page.getByRole('heading', { name: 'Abrir chamado de manutenção' })).toBeVisible();
  await page.getByLabel('O que está acontecendo?').fill('Tomada solta na recepção (teste)');
  await page.getByLabel('Detalhes (opcional)').fill('Tomada da parede da esquerda (fictício).');
  await page.getByRole('button', { name: 'Enviar chamado' }).click();
  await expect(
    page.getByRole('paragraph').filter({ hasText: /Chamado \S+ aberto com sucesso para o local/ }),
  ).toBeVisible();
  await semRolagemHorizontal(page);
  vigia.conferir();
  await contexto.close();
});

test('MAN-29: endereços antigos — a notificação gravada e a etiqueta lida sem sessão', async ({
  browser,
}) => {
  // A limpeza pedida pelo QR (MAN-28) avisou quem atende OS, com o link no formato antigo.
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/notificacoes');
  const avisoLimpeza = page.getByRole('link', { name: /Solicitacao de limpeza/ }).first();
  await expect(avisoLimpeza).toBeVisible();
  await avisoLimpeza.click();
  await expect(page).toHaveURL(/\/app\/manutencao\/os\/\d+$/);
  await expect(page.getByRole('textbox', { name: /^Título/ })).toHaveValue(
    `Solicitacao de limpeza - ${RECEPCAO}`,
  );
  vigia.conferir();
  await page.context().close();

  // A etiqueta impressa: sem sessão, o destino do QR pede o login e depois abre o equipamento.
  expect(memoria.codigoMonitor, 'o MAN-06 leu o código').toBeTruthy();
  const anonima = await browser.newContext();
  const leitor = await anonima.newPage();
  await leitor.goto(`/app/manutencao/equipamentos/buscar?codigo=${memoria.codigoMonitor}`);
  await expect(leitor).toHaveURL(/\/app\/entrar\?volta=/);
  await leitor.getByLabel('CPF, e-mail ou usuário').fill('teste.manutencao');
  await leitor.getByLabel('Senha').fill(SENHA);
  await leitor.getByRole('button', { name: 'Entrar' }).click();
  await expect(leitor.getByRole('heading', { name: 'Monitor multiparamétrico leito 1' })).toBeVisible();
  await anonima.close();
});

test('MAN-25: Configurações do módulo (Gestor só Categorias; admin vê Setores)', async ({ browser }) => {
  const gestor = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(gestor);
  await gestor.goto('/app/manutencao/equipamentos');
  await menu(gestor).getByRole('link', { name: 'Configurações do módulo' }).click();
  await expect(gestor).toHaveURL(/\/app\/admin\/manutencao\/categorias$/);
  await expect(gestor.getByRole('link', { name: 'Setores', exact: true })).toHaveCount(0);
  const nomes = async (p: Page) =>
    (await p.locator('tbody tr td:first-child').allInnerTexts()).map((t) => t.trim());
  await expect
    .poll(() => nomes(gestor))
    .toEqual(
      expect.arrayContaining(['Monitor multiparamétrico', 'Bomba de infusão', 'Ar-condicionado', 'Gerador']),
    );
  vigia.conferir();
  await gestor.context().close();

  const admin = await abrir(browser, 'admin');
  await admin.goto('/app/admin/manutencao');
  await admin.getByRole('link', { name: 'Setores', exact: true }).click();
  await expect
    .poll(() => nomes(admin))
    .toEqual(expect.arrayContaining(['UTI', 'Centro Cirúrgico', 'Enfermaria 2º andar', 'Casa de máquinas']));
  await admin.context().close();
});

test('MAN-26: não deve acontecer — abrir a Manutenção sem acesso', async ({ browser }) => {
  for (const conta of ['teste.qualidade', '000.000.002-72'] as const) {
    const page = await abrir(browser, conta);
    const vigia = vigiar(page);
    vigia.permitir(/status of 403/);
    const cartoes = await page.locator('.portal-module-card .fw-semibold').allInnerTexts();
    expect(cartoes, conta).not.toContain('Manutenção');
    await page.goto('/app/manutencao');
    await expect(page.getByText(SEM_ACESSO), conta).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(0);
    vigia.conferir();
    await page.context().close();
  }
});

test('MAN-27: Manutenção no celular', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao', true);
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/painel');
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await semRolagemHorizontal(page);
  await page.goto('/app/manutencao/equipamentos');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await semRolagemHorizontal(page);
  await page.getByRole('button', { name: 'Menu do módulo' }).click();
  await page
    .getByRole('dialog', { name: 'Menu: Manutenção' })
    .getByRole('link', { name: 'Ordens de Serviço' })
    .click();
  await expect(page.getByRole('heading', { name: 'Ordens de Serviço', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Nova OS' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  await janela.getByLabel('Título', { exact: true }).fill('OS pelo celular (teste)');
  await janela.getByRole('button', { name: 'Criar OS' }).tap();
  await expect(aviso(page, /criada com sucesso/)).toBeVisible();
  const linhaCelular = linhaCom(page, 'OS pelo celular (teste)');
  await linhaCelular.getByRole('combobox').selectOption({ label: 'Em Andamento' });
  await linhaCelular.getByRole('button', { name: /^Aplicar/ }).tap();
  await expect(avisoDaAcao(linhaCelular, 'Status atualizado!')).toBeVisible();
  await semRolagemHorizontal(page);
  await page.goto(`/app/manutencao/equipamentos/buscar?codigo=${memoria.codigoMonitor ?? ''}`);
  await expect(page.getByRole('heading', { name: 'Monitor multiparamétrico leito 1' })).toBeVisible();
  await semRolagemHorizontal(page);
  vigia.conferir();
  await page.context().close();
});
