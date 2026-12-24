/**
 * Documentos — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-documentos.md, os mesmos códigos DOC-xx de
 * docs/roteiro-de-testes/documentos.md), executado PASSO A PASSO no ambiente
 * de testes: as contas teste.qualidade, teste.enfermagem, teste.semacesso e
 * o funcionário Bruno, e os dados fictícios do `scripts/ambiente-testes.php`
 * (o Alvará que vence em 20 dias, o Plano de contingência vencido há 9, o POP
 * da Enfermagem e nenhum indicador), num banco recém-zerado.
 *
 * Aqui estão os casos que a parte 2 (indicadores, planos e Dashboard) mudou
 * ou criou: DOC-01, DOC-02, DOC-20 a DOC-27, DOC-33, DOC-35, DOC-37, DOC-38
 * e os casos novos da migração total — DOC-39 (a rotina de vencimento
 * disparada à mão) e DOC-40 (o link antigo gravado na notificação). Os casos
 * só da parte 1 continuam como em docs/porte-documentos.md §15.3. Os casos
 * rodam na ordem do roteiro e mudam os dados como os testadores mudariam (o
 * DOC-20 cria o indicador que o DOC-23 a DOC-27 usam). Só HTTP: nenhuma
 * leitura direta do banco, para o mesmo arquivo servir no VPS de testes.
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele). DOC-39 e DOC-40 só rodam
 * com AMBIENTE_VENCIMENTOS_RODOU=1, depois de a TI disparar a tarefa
 * `documentos-vencimentos` com o executor no Node.
 */
import { expect, test, type Browser, type Dialog, type Locator, type Page } from '@playwright/test';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
type Conta = 'teste.qualidade' | 'teste.enfermagem' | 'teste.semacesso' | '000.000.002-72';

const ALVARA = 'Alvará sanitário (exemplo fictício)';
const PLANO_VENCIDO = 'Plano de contingência de energia (exemplo)';
const POP = 'POP — Higienização das mãos (exemplo)';
const IPCS = 'Densidade de Incidência de IPCS-CVC';
const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';
const SEM_MODULO = 'Você não tem acesso a este módulo. Solicite ao administrador.';
const DICA =
  'Escreva sem o ponto de milhar (ex.: 1250) ou, se for decimal, com vírgula (ex.: 1,25); 1.250,5 também vale.';
const MILHAR = "O número '1.000' parece ter separador de milhar; escreva sem separador (ex.: 1000).";

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function somarDias(iso: string, n: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}
function dataBr(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

async function entrar(page: Page, conta: Conta): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(conta);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
}

async function abrir(browser: Browser, conta: Conta, largura?: number): Promise<Page> {
  const contexto = await browser.newContext(
    largura
      ? { viewport: { width: largura, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }
      : {},
  );
  const page = await contexto.newPage();
  await entrar(page, conta);
  return page;
}

const menu = (page: Page): Locator => page.getByRole('complementary', { name: 'Menu: Documentos' });
const aviso = (page: Page, texto: string | RegExp): Locator =>
  page.locator('.portal-avisos .alert').filter({ hasText: texto });
const cartao = (page: Page, rotulo: RegExp): Locator =>
  page
    .getByRole('main')
    .locator('.kpi-link')
    .filter({ has: page.locator('.stat-label', { hasText: rotulo }) });

async function semRolagemDeLado(page: Page): Promise<void> {
  const { largura, visivel } = await page.evaluate(() => ({
    largura: document.documentElement.scrollWidth,
    visivel: document.documentElement.clientWidth,
  }));
  expect(largura, 'rolagem de lado na página').toBeLessThanOrEqual(visivel);
}

/** O id do indicador pela URL da visualização. */
function idDaUrl(page: Page): number {
  const m = /\/documentos\/indicadores\/(\d+)$/.exec(new URL(page.url()).pathname);
  if (!m) throw new Error(`não estou na visualização de um indicador: ${page.url()}`);
  return Number(m[1]);
}

test.describe.configure({ mode: 'serial' });

test.describe('Documentos — roteiro dos testadores no app (parte 2 e casos novos)', () => {
  let page: Page;
  let ipcs = 0;
  test.beforeAll(async ({ browser }) => {
    page = await abrir(browser, 'teste.qualidade');
  });
  test.afterAll(async () => {
    await page.context().close();
  });

  test('DOC-01 · Abrir o módulo (Dashboard)', async () => {
    await page.goto('/app/');
    await page
      .getByRole('link', { name: /Documentos/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/app\/documentos$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText('Bem-vindo, Teste Qualidade (perfil fictício).')).toBeVisible();
    // O setor do Dashboard aparece na saudação e no seletor do topo (a opção
    // do <select> não conta como texto visível).
    await expect(page.getByRole('paragraph').filter({ hasText: 'Bem-vindo,' })).toContainText(
      'Todos os setores',
    );
    await expect(page.getByLabel('Setor em foco:')).toHaveValue('0');
    for (const [rotulo, valor] of [
      [/^Controlados$/, '4'],
      [/^Não controlados$/, '1'],
      [/^Vencidos$/, '1'],
      [/^Vencendo$/, '1'],
      [/^Indicadores$/, '0'],
      [/^Ações abertas/, '0'],
    ] as const) {
      await expect(cartao(page, rotulo).locator('.stat-value'), String(rotulo)).toHaveText(valor);
    }
    const vencidos = page.getByRole('table', { name: 'Documentos vencidos' });
    await expect(vencidos).toContainText(PLANO_VENCIDO);
    const vencendo = page.getByRole('table', { name: 'Documentos vencendo' });
    await expect(vencendo).toContainText(ALVARA);
    await expect(vencendo).toContainText('Vence em 20 dias');
    await expect(page.getByRole('heading', { name: 'Documentos vencendo (próximos 30 dias)' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Conformidade/ })).toBeVisible();
    await expect(menu(page).locator('.portal-sidebar-label')).toHaveText([
      'Dashboard',
      'Documentos controlados',
      'Documentos não controlados',
      'Indicadores',
      'Planos de Ação',
      'Layouts de documentos',
      'Configurações do módulo',
    ]);
    await expect(menu(page).getByText('Padronização')).toBeVisible();
  });

  test('DOC-02 · Setor em foco (o Dashboard segue o foco)', async () => {
    await page.goto('/app/documentos');
    const seletor = page.getByLabel('Setor em foco:');
    // As opções do seletor trazem o código do setor, como no portal.
    await seletor.selectOption({ label: 'Qualidade (QUA)' });
    await expect(page.getByRole('paragraph').filter({ hasText: 'Bem-vindo,' })).toContainText('Qualidade');
    await expect(cartao(page, /^Vencendo$/).locator('.stat-value')).toHaveText('1');
    await expect(cartao(page, /^Vencidos$/).locator('.stat-value')).toHaveText('0');
    await seletor.selectOption({ label: 'Todos os setores' });
    await expect(cartao(page, /^Vencidos$/).locator('.stat-value')).toHaveText('1');
  });

  test('DOC-20 · Indicador a partir de modelo; "1.000" na fórmula é recusado ★', async () => {
    await menu(page).getByRole('link', { name: 'Indicadores' }).click();
    await expect(page.getByText('Nenhum indicador encontrado')).toBeVisible();
    await page.getByRole('link', { name: 'Criar a partir de modelo' }).first().click();
    await page.getByLabel('Categoria').selectOption({ label: 'Controle de Infecção' });
    await page.getByRole('button', { name: 'Filtrar' }).click();
    await page.getByRole('link', { name: `Usar este template: ${IPCS}` }).click();
    await expect(page.getByLabel('Código da variável 1')).toHaveValue('casos_ipcs');
    await expect(page.getByLabel('Código da variável 2')).toHaveValue('cvc_dia');
    const expressao = page.getByLabel('Expressão');
    await expect(expressao).toHaveValue('(casos_ipcs / cvc_dia) * 1000');

    const resultado = page.locator('fieldset').filter({ hasText: 'Testar fórmula' }).getByRole('status');
    await expressao.fill('(casos_ipcs / cvc_dia) * 1.000');
    await page.getByLabel('casos_ipcs', { exact: true }).fill('3');
    await page.getByLabel('cvc_dia', { exact: true }).fill('850');
    await expect(resultado).toHaveText(`Erro: ${MILHAR}`);
    await page.getByRole('button', { name: 'Criar' }).click();
    await expect(aviso(page, `Fórmula inválida: ${MILHAR}`)).toBeVisible();
    await expect(page).toHaveURL(/\/indicadores\/novo/);

    await expressao.fill('(casos_ipcs / cvc_dia) * 1000');
    await expect(resultado).toHaveText('Resultado: 3.5294');
    await expect(page.getByLabel('Direção')).toHaveValue('lower_better');
    await page.getByRole('button', { name: 'Criar' }).click();
    await expect(aviso(page, 'Indicador criado com sucesso!')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: IPCS })).toBeVisible();
    ipcs = idDaUrl(page);
  });

  test('DOC-21 · Fórmulas sem sentido recusadas com mensagem clara ★', async () => {
    await page.goto('/app/documentos/indicadores');
    await page.getByRole('link', { name: 'Novo indicador' }).first().click();
    await page.getByLabel('Nome', { exact: true }).fill('Teste de fórmula');
    // Código e rótulo: sem o rótulo, a variável é recusada antes da fórmula.
    await page.getByLabel('Código da variável 1').fill('a');
    await page.getByLabel('Rótulo da variável 1').fill('Valor A');
    await page.getByRole('button', { name: 'Adicionar' }).click();
    await page.getByLabel('Código da variável 2').fill('b');
    await page.getByLabel('Rótulo da variável 2').fill('Valor B');
    const expressao = page.getByLabel('Expressão');
    const resultado = page.locator('fieldset').filter({ hasText: 'Testar fórmula' }).getByRole('status');
    const casos: [string, string][] = [
      ['sqrt a', 'Use parênteses depois de sqrt: sqrt(...).'],
      ['a b +', 'Falta um operador entre dois valores.'],
      [
        'round(a / b * 100,2)',
        'Vírgula entre números dentro de função é ambígua: use ponto para decimais (1.5) e vírgula seguida de espaço para separar argumentos (max(a, 5)). round() aceita um argumento só.',
      ],
      ['a × 100', "Caractere inválido na fórmula: '×'"],
      [
        'índice * 2',
        "Caractere inválido na fórmula: 'í' (nomes de variáveis só com letras sem acento, números e _).",
      ],
    ];
    for (const [f, msg] of casos) {
      await expressao.fill(f);
      await expect(resultado, f).toHaveText(`Erro: ${msg}`);
      await page.getByRole('button', { name: 'Criar' }).click();
      await expect(aviso(page, `Fórmula inválida: ${msg}`), f).toBeVisible();
      await expect(page).toHaveURL(/\/indicadores\/novo/);
    }
    await expressao.fill('max(a, 5)');
    await page.getByRole('button', { name: 'Criar' }).click();
    await expect(aviso(page, 'Indicador criado com sucesso!')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Teste de fórmula' })).toBeVisible();
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Remover Indicador' }).click();
    await expect(aviso(page, 'Indicador removido.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Teste de fórmula' })).toHaveCount(0);
  });

  test('DOC-22 · "Testar fórmula" calcula igual ao servidor ★', async () => {
    await page.goto('/app/documentos/indicadores/novo');
    await page.getByLabel('Código da variável 1').fill('a');
    await page.getByRole('button', { name: 'Adicionar' }).click();
    await page.getByLabel('Código da variável 2').fill('b');
    const expressao = page.getByLabel('Expressão');
    const resultado = page.locator('fieldset').filter({ hasText: 'Testar fórmula' }).getByRole('status');
    await expressao.fill('a ^ 2');
    await page.getByLabel('a', { exact: true }).fill('5');
    await page.getByLabel('b', { exact: true }).fill('1');
    await expect(resultado).toHaveText('Resultado: 25.0000');
    await expressao.fill('a / -b * 100');
    await page.getByLabel('b', { exact: true }).fill('20');
    await expect(resultado).toHaveText('Resultado: -25.0000');
    // Se o app perguntar pelas alterações não salvas, a resposta é sair (como o testador faria).
    const aceitar = (d: Dialog) => void d.accept();
    page.on('dialog', aceitar);
    await page.getByRole('link', { name: 'Cancelar' }).click();
    await expect(page).toHaveURL(/\/app\/documentos\/indicadores$/);
    page.off('dialog', aceitar);
  });

  test('DOC-23 · Lançar dados do mês', async () => {
    const inicioDoMes = `${hoje().slice(0, 7)}-01`;
    await page.goto('/app/documentos/indicadores');
    await page.getByRole('link', { name: `Lançar dados: ${IPCS}` }).click();
    await page.getByLabel('Data de referência').fill(inicioDoMes);
    await page.getByLabel(/^Casos de IPCS-CVC/).fill('2');
    await page.getByLabel(/^CVC-dia/).fill('850');
    const previa = page.locator('.card').filter({ hasText: 'Resultado calculado' }).getByRole('status');
    await expect(previa).toContainText('2.35');
    await expect(previa).toContainText('Meta atingida');
    await page.getByRole('button', { name: 'Salvar lançamento' }).click();
    await expect(aviso(page, 'Dados lançados com sucesso!')).toBeVisible();
    const historico = page.getByRole('table', { name: /Histórico/ });
    await expect(historico).toContainText(dataBr(inicioDoMes));
    await expect(page.getByRole('heading', { name: /Evolução/ }).first()).toBeVisible();
    await page.goto('/app/documentos/indicadores');
    await expect(cartao(page, /^Na meta$/).locator('.stat-value')).toHaveText('1');
  });

  test('DOC-24 · Valor com ponto de milhar no lançamento ★', async () => {
    const inicioDoMes = `${hoje().slice(0, 7)}-01`;
    await page.goto(`/app/documentos/indicadores/${ipcs}/lancamento`);
    const data = page.getByLabel('Data de referência');
    const casos = page.getByLabel(/^Casos de IPCS-CVC/);
    const cvc = page.getByLabel(/^CVC-dia/);
    const previa = page.locator('.card').filter({ hasText: 'Resultado calculado' }).getByRole('status');
    await data.fill(inicioDoMes);
    await casos.fill('3');
    await cvc.fill('12.500');
    await expect(previa).toContainText('—');
    await expect(previa).toContainText(
      'Sem ponto de milhar: 1250 (ou 1,25 se for decimal; 1.250,5 também vale).',
    );
    await page.getByRole('button', { name: 'Salvar lançamento' }).click();
    await expect(aviso(page, `Valor com ponto de milhar para: CVC-dia (12.500). ${DICA}`)).toBeVisible();
    await expect(cvc).toHaveValue('12.500');

    await cvc.fill('1.250,5');
    await page.getByRole('button', { name: 'Salvar lançamento' }).click();
    await expect(aviso(page, 'Dados lançados com sucesso!')).toBeVisible();
    await page.goto(`/app/documentos/indicadores/${ipcs}/lancamento`);
    await data.fill(inicioDoMes);
    await casos.fill('3');
    await cvc.fill('12500');
    await page.getByRole('button', { name: 'Salvar lançamento' }).click();
    await expect(aviso(page, 'Dados lançados com sucesso!')).toBeVisible();
    // A mesma data: o do passo 4 substitui o do passo 3 (um lançamento só nessa data).
    const historico = page.getByRole('table', { name: /Histórico/ });
    await expect(historico.locator('tbody tr').filter({ hasText: dataBr(inicioDoMes) })).toHaveCount(1);
  });

  test('DOC-25 · Divisão por zero e sinal negativo no lançamento ★', async () => {
    await page.goto(`/app/documentos/indicadores/${ipcs}/lancamento`);
    await page.getByLabel(/^Casos de IPCS-CVC/).fill('3');
    await page.getByLabel(/^CVC-dia/).fill('0');
    const previa = page.locator('.card').filter({ hasText: 'Resultado calculado' }).getByRole('status');
    await expect(previa).toContainText('Erro na fórmula: Divisão por zero.');
    await page.getByRole('button', { name: 'Salvar lançamento' }).click();
    await expect(aviso(page, 'Erro na fórmula: Divisão por zero.')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/indicadores/${ipcs}/lancamento`));
  });

  test('DOC-26 · Importar lançamentos por CSV ★', async () => {
    await page.goto(`/app/documentos/indicadores/${ipcs}`);
    // No app, a visualização tem o botão (XI13); no PHP, só trocando a URL.
    await page.getByRole('link', { name: 'Importar CSV' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Importar Dados' })).toBeVisible();
    await expect(
      page.getByText(
        'Números sem ponto de milhar: 1250 ou 1250,5 (1.250,5 também vale; 1.250 é recusado, porque pode ser 1250 ou 1,25).',
      ),
    ).toBeVisible();
    const csv = 'data;casos_ipcs;cvc_dia;observacoes\n01/10/2026;1;900;teste\n01/11/2026;2;12.500;teste\n';
    await page.getByLabel('Arquivo CSV').setInputFiles({
      name: 'ipcs.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf8'),
    });
    await page.getByRole('button', { name: 'Importar' }).click();
    const resultado = page.locator('.alert-warning').filter({ hasText: 'lançamentos importados' });
    await expect(resultado).toContainText('1 lançamentos importados de 2 linhas.');
    await expect(resultado).toContainText('1 erros:');
    await expect(resultado).toContainText(
      `Linha 3: valor com ponto de milhar para 'cvc_dia' (12.500). ${DICA}`,
    );
    await page.getByRole('link', { name: 'Voltar' }).click();
    await expect(page.getByRole('table', { name: /Histórico/ })).toContainText('01/10/2026');
  });

  test('DOC-27 · Planos de ação', async () => {
    await menu(page).getByRole('link', { name: 'Planos de Ação' }).click();
    await page.getByRole('button', { name: 'Nova Ação' }).click();
    const janela = page.getByRole('dialog', { name: 'Nova Ação' });
    await janela.getByLabel('Indicador').selectOption({ label: IPCS });
    await janela.getByLabel('Título da ação').fill('Reforçar a higiene das mãos (teste)');
    await janela.getByLabel('Tipo').selectOption({ label: 'Corretiva' });
    await janela.getByLabel('Prazo').fill(somarDias(hoje(), 15));
    await janela.getByLabel('Responsável').fill('Qualidade (fictício)');
    await janela.getByRole('button', { name: 'Registrar' }).click();
    await expect(aviso(page, 'Ação registrada com sucesso.')).toBeVisible();
    const linha = page
      .locator('table.tabela-empilhada tbody tr')
      .filter({ hasText: 'Reforçar a higiene das mãos (teste)' });
    await expect(linha.locator('td[data-rotulo="Status"]')).toHaveText('Pendente');
    await menu(page).getByRole('link', { name: 'Dashboard' }).click();
    await expect(cartao(page, /^Ações abertas/).locator('.stat-value')).toHaveText('1');
    await expect(cartao(page, /^Indicadores$/).locator('.stat-value')).toHaveText('1');
  });

  test('DOC-33 · Funcionário: Dashboard sem cartões que levam a "Acesso negado" ★', async ({ browser }) => {
    const bruno = await abrir(browser, '000.000.002-72');
    try {
      await bruno.goto('/app/documentos');
      await expect(bruno.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
      await expect(menu(bruno).locator('.portal-sidebar-label')).toHaveText([
        'Dashboard',
        'Documentos controlados',
        'Documentos não controlados',
      ]);
      for (const rotulo of [/^Indicadores$/, /^Ações abertas/]) {
        const c = cartao(bruno, rotulo);
        await expect(c).toBeVisible();
        expect(await c.evaluate((el) => el.tagName), String(rotulo)).toBe('DIV');
      }
      await bruno.getByRole('main').locator('a.kpi-link').filter({ hasText: 'Vencidos' }).click();
      await expect(bruno).toHaveURL(/\/app\/documentos\/controlados\?filtro=expired$/);
      await expect(bruno.getByRole('heading', { level: 1, name: 'Documentos controlados' })).toBeVisible();
    } finally {
      await bruno.context().close();
    }
  });

  test('DOC-35 · Não deve acontecer: criar, editar ou ver indicadores sem permissão', async ({ browser }) => {
    const enf = await abrir(browser, 'teste.enfermagem');
    try {
      await enf.goto('/app/documentos/controlados');
      await enf.getByRole('link', { name: POP }).first().click();
      await expect(enf.getByRole('heading', { level: 1, name: POP })).toBeVisible();
      const doPop = new URL(enf.url()).pathname;
      for (const url of [
        `${doPop}/editar`,
        '/app/documentos/novo',
        '/app/documentos/indicadores',
        '/app/documentos/indicadores/novo',
        `/app/documentos/indicadores/${ipcs}`,
        '/app/documentos/planos-de-acao',
      ]) {
        await enf.goto(url);
        await expect(enf.getByRole('heading', { name: 'Acesso negado' }), url).toBeVisible();
        await expect(enf.getByText(SEM_PERMISSAO), url).toBeVisible();
      }
    } finally {
      await enf.context().close();
    }
  });

  test('DOC-37 · Não deve acontecer: abrir Documentos sem acesso ao módulo', async ({ browser }) => {
    const sem = await abrir(browser, 'teste.semacesso');
    try {
      for (const url of [
        '/app/documentos',
        '/app/documentos/indicadores',
        '/app/documentos/planos-de-acao',
      ]) {
        await sem.goto(url);
        await expect(sem.getByText(SEM_MODULO), url).toBeVisible();
      }
    } finally {
      await sem.context().close();
    }
  });

  test('DOC-38 · Documentos no celular (Dashboard, indicadores e planos)', async ({ browser }) => {
    const cel = await abrir(browser, 'teste.qualidade', 390);
    try {
      await cel.goto('/app/documentos');
      await expect(cel.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
      // No celular o menu do módulo abre pelo botão "Menu do módulo" (o
      // "Alternar navegação" abre só a lista de módulos do topo).
      await cel.getByRole('button', { name: 'Menu do módulo' }).click();
      // Aberto no celular, o menu lateral é uma janela (dialog) com o mesmo nome.
      const lateral = cel.getByRole('dialog', { name: 'Menu: Documentos' });
      await expect(lateral.getByRole('link', { name: 'Indicadores' })).toBeVisible();
      await lateral.getByRole('link', { name: 'Indicadores' }).click();
      await expect(lateral).toBeHidden();
      await expect(cel.getByRole('heading', { level: 1, name: 'Indicadores' })).toBeVisible();
      for (const url of [
        '/app/documentos',
        '/app/documentos/indicadores',
        `/app/documentos/indicadores/${ipcs}`,
        `/app/documentos/indicadores/${ipcs}/lancamento`,
        '/app/documentos/planos-de-acao',
      ]) {
        await cel.goto(url);
        await expect(cel.getByRole('heading', { level: 1 }), url).toBeVisible();
        await cel.waitForLoadState('networkidle');
        await semRolagemDeLado(cel);
      }
    } finally {
      await cel.context().close();
    }
  });

  test('DOC-39 · Rotina de vencimento disparada à mão: o aviso no sino e no Dashboard', async () => {
    test.skip(
      process.env.AMBIENTE_VENCIMENTOS_RODOU !== '1',
      'a TI dispara a tarefa documentos-vencimentos antes (AMBIENTE_VENCIMENTOS_RODOU=1)',
    );
    const titulo = `Documento vence em 20 dias: ${ALVARA}`;
    await page.goto('/app/documentos');
    const recentes = page.locator('.card').filter({ hasText: 'Notificações recentes' });
    await expect(recentes).toContainText(titulo);
    await expect(recentes).toContainText(/\d+ não lidas/);
    await page.goto('/app/notificacoes');
    const lista = page.locator('[data-teste="lista-de-notificacoes"] > .list-group-item');
    const doAlvara = lista.filter({ hasText: titulo });
    await expect(doAlvara).toHaveCount(1);
    await expect(doAlvara.locator('.badge')).toHaveText('documentos');
    // A mensagem traz a categoria e a validade; o marcador [doc_id=N] fica gravado (o PHP e o Node o leem).
    await expect(doAlvara).toContainText('(categoria: Licença / Alvará) vence em');
    // Nenhum aviso do Plano vencido: os vencidos só saem na segunda-feira.
    const segunda =
      new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short' }).format(
        new Date(),
      ) === 'Mon';
    await expect(lista.filter({ hasText: `VENCIDO: ${PLANO_VENCIDO}` })).toHaveCount(segunda ? 1 : 0);
  });

  test('DOC-40 · O link antigo gravado na notificação abre a tela do app', async () => {
    test.skip(
      process.env.AMBIENTE_VENCIMENTOS_RODOU !== '1',
      'precisa do aviso da rotina (DOC-39), gravado com o link no formato antigo',
    );
    await page.goto('/app/notificacoes');
    const lista = page.locator('[data-teste="lista-de-notificacoes"] > .list-group-item');
    await lista.filter({ hasText: `Documento vence em 20 dias: ${ALVARA}` }).click();
    await expect(page).toHaveURL(/\/app\/documentos\/\d+$/);
    await expect(page.getByRole('heading', { level: 1, name: ALVARA })).toBeVisible();
  });
});
