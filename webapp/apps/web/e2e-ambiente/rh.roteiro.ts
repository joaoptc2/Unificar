/**
 * RH (parte a) — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-rh.md: os mesmos códigos RH-03 a RH-13, RH-34,
 * RH-46, RH-47 e RH-49 de docs/roteiro-de-testes/rh.md, e os casos novos da
 * migração total RH-52 e RH-53), executado PASSO A PASSO no ambiente de
 * testes: as contas teste.rh, teste.ccih, teste.enfermagem, Bruno e admin, e
 * os funcionários fictícios do `scripts/ambiente-testes.php`, num banco
 * recém-zerado. Os casos rodam na ordem do roteiro e mudam os dados como os
 * testadores mudariam (o RH-06 edita a Laura do RH-05, o RH-11 redefine as
 * senhas que o RH-08 e o RH-09 criaram...). Só HTTP: nenhuma leitura direta
 * do banco, para o mesmo arquivo servir no VPS de testes.
 *
 * RH-53 (a rotina disparada à mão) só roda com AMBIENTE_COMANDO_ROTINA: o
 * comando que a TI usa para disparar a tarefa `rh-rotina` naquela máquina (no
 * VPS, `systemctl start unificar-tarefa@rh-rotina`, com o executor do Node).
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele).
 */
import { execSync } from 'node:child_process';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { chamarApi, semRolagemHorizontal } from '../e2e/apoio/telas';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
type Conta = 'teste.rh' | 'teste.ccih' | 'teste.enfermagem' | 'admin' | '000.000.002-72';

const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';
const LAURA = 'Laura Teste Roteiro';
const MARIO = 'Mário Teste Roteiro';
const FABIO = 'Fábio Teste Nunes';
const JOAO = 'João Protótipo Dias';
const DIEGO = 'Diego Modelo Costa';
const ELISA = 'Elisa Amostra Rocha';

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function daqui(dias: number): string {
  const [a, m, d] = hoje().split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

async function tentarEntrar(page: Page, login: string, senha: string): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(login);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function abrir(browser: Browser, conta: Conta, celular = false): Promise<Page> {
  const contexto = await browser.newContext(
    celular ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {},
  );
  const page = await contexto.newPage();
  await tentarEntrar(page, conta, SENHA);
  await expect(page).toHaveURL(/\/app\/?$/);
  return page;
}

/**
 * Entra com o login e a senha padrão: tem de cair na troca obrigatória. Com
 * `nova`, faz a troca (como o funcionário faria), para os casos seguintes
 * entrarem com essa senha.
 */
async function conferirSenhaPadrao(
  browser: Browser,
  login: string,
  senha: string,
  nova?: string,
): Promise<void> {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await tentarEntrar(page, login, senha);
  await expect(page).toHaveURL(/\/app\/trocar-senha/);
  await expect(page.getByRole('heading', { level: 1, name: 'Alterar senha' })).toBeVisible();
  if (nova) {
    await page.getByLabel('Nova senha', { exact: true }).fill(nova);
    await page.getByLabel('Confirme a nova senha').fill(nova);
    await page.getByRole('button', { name: 'Salvar nova senha' }).click();
    await expect(page).toHaveURL(/\/app\/?$/);
  }
  await contexto.close();
}

const aviso = (page: Page, texto: string | RegExp): Locator =>
  page.locator('.portal-avisos .alert').filter({ hasText: texto });
const menu = (page: Page): Locator => page.getByRole('complementary', { name: 'Menu: RH' });
const tabela = (page: Page): Locator => page.getByRole('table');
const linhaCom = (page: Page, texto: string): Locator => page.locator('tbody tr').filter({ hasText: texto });
const aba = (page: Page, rotulo: string): Locator =>
  page.getByRole('tablist', { name: 'Seções da ficha' }).getByRole('tab', { name: new RegExp(`^${rotulo}`) });
const painelAcesso = (page: Page): Locator =>
  page
    .getByRole('region', { name: 'Acesso ao sistema' })
    .or(page.locator('[aria-labelledby="rh-acesso-titulo"]'));

async function nomesDaLista(page: Page): Promise<string[]> {
  return (await page.locator('tbody tr td:first-child a').allInnerTexts()).map((t) => t.trim()).sort();
}

async function filtrar(page: Page, busca: string): Promise<void> {
  await page.getByLabel('Buscar', { exact: true }).fill(busca);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(new RegExp(`busca=`));
}

async function abrirFicha(page: Page, nome: string): Promise<void> {
  await page.goto('/app/rh/funcionarios');
  await filtrar(page, nome);
  await page.getByRole('link', { name: `Ver ${nome}` }).click();
  await expect(page.getByRole('heading', { name: 'Ficha Funcional', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: nome })).toBeVisible();
}

async function abrirAcessos(page: Page): Promise<void> {
  await page.goto('/app/rh/funcionarios');
  await menu(page).getByRole('link', { name: 'Configurações do módulo' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/rh/);
  await page.getByRole('link', { name: 'Acessos dos funcionários' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/rh\/acessos$/);
  await expect(page.getByRole('heading', { name: 'Acessos dos funcionários' })).toBeVisible();
}

/** Preenche o formulário do funcionário com os dados obrigatórios fictícios. */
async function preencherNovo(
  form: Locator,
  dados: { nome: string; cpf: string; nascimento: string },
): Promise<void> {
  await form.getByLabel('Nome Completo').fill(dados.nome);
  await form.getByLabel(/^CPF/).fill(dados.cpf);
  await form.getByLabel('Data de Nascimento').fill(dados.nascimento);
  await form.getByLabel('Sexo').selectOption({ label: 'Feminino' });
  await form.getByLabel('Departamento').selectOption({ label: 'Enfermagem' });
  await form.getByLabel('Cargo', { exact: true }).selectOption({ label: 'Técnico(a) de enfermagem' });
  await form.getByLabel('Data de Admissão').fill(hoje());
  await form.getByLabel('Status').selectOption({ label: 'Ativo' });
  await form.getByLabel('Último exame realizado').fill(hoje());
  await form.getByLabel('Próximo exame').fill(daqui(365));
}

/**
 * Erros de console, de página e recusas de CSP (como o `vigiar` dos e2e),
 * menos as respostas de erro que o próprio caso provoca (CPF inválido,
 * confirmação errada, lista que mudou, endereço sem permissão).
 */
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

test.describe.configure({ mode: 'serial' });

test('RH-03: Funcionários — busca e filtros (o CPF com pontos e traço acha)', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await page.goto('/app/');
  await page.getByRole('link', { name: /^RH/ }).first().click();
  await menu(page).getByRole('link', { name: 'Funcionários' }).click();
  await expect(page.getByRole('heading', { name: 'Funcionários', level: 1 })).toBeVisible();
  await expect(page.getByText('10 funcionário(s) encontrado(s)')).toBeVisible();
  for (const coluna of ['Funcionário', 'CPF', 'Departamento', 'Cargo', 'Admissão', 'Status', 'Ações'])
    await expect(tabela(page).getByRole('columnheader', { name: coluna })).toBeVisible();
  // ◆ o CPF sai mascarado na lista (XR7)
  await expect(linhaCom(page, FABIO)).toContainText('000.***.***-');

  await filtrar(page, 'Fábio');
  await expect.poll(() => nomesDaLista(page)).toEqual([FABIO]);
  await page
    .getByRole('link', { name: 'Limpar' })
    .or(page.getByRole('button', { name: 'Limpar' }))
    .click();
  await expect(page.getByText('10 funcionário(s) encontrado(s)')).toBeVisible();

  await filtrar(page, '000.000.006');
  await expect.poll(() => nomesDaLista(page)).toEqual([FABIO]);
  await page.getByLabel('Buscar', { exact: true }).fill('');

  await page.getByLabel('Status', { exact: true }).selectOption({ label: 'Afastado' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect.poll(() => nomesDaLista(page)).toEqual(['Hugo Ficção Martins']);
  await page.getByLabel('Status', { exact: true }).selectOption({ label: 'Desligado' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect.poll(() => nomesDaLista(page)).toEqual(['Íris Simulada Barros']);
  await page.getByLabel('Status', { exact: true }).selectOption({ index: 0 });

  await page.getByLabel('Departamento', { exact: true }).selectOption({ label: 'Enfermagem' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect
    .poll(() => nomesDaLista(page))
    .toEqual(['Ana Teste da Silva', 'Carla Exemplo Lima', ELISA, 'Hugo Ficção Martins', JOAO].sort());
  vigia.conferir();
  await page.context().close();

  // A lista no celular: sem rolagem de lado.
  const celular = await abrir(browser, 'teste.rh', true);
  await celular.goto('/app/rh/funcionarios');
  await expect(celular.getByText('10 funcionário(s) encontrado(s)')).toBeVisible();
  await semRolagemHorizontal(celular);
  await celular.context().close();
});

test('RH-04: ficha funcional e impressão', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await abrirFicha(page, FABIO);
  await expect(page.getByText('Ativo', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ações Rápidas' })).toBeVisible();
  const acesso = painelAcesso(page);
  await expect(acesso).toContainText('Sem acesso');
  await expect(acesso.getByRole('button', { name: 'Criar acesso padrão' })).toBeVisible();
  for (const rotulo of [
    'Dados',
    'Salário',
    'Documentos',
    'Treinamentos',
    'EPIs',
    'Vencimentos',
    'Atestados',
    'Pontuação',
    'Elogios',
    'Histórico',
  ]) {
    await aba(page, rotulo).click();
    await expect(aba(page, rotulo)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toBeVisible();
  }
  const [folha] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('link', { name: /Imprimir \/ PDF/ }).click(),
  ]);
  await expect(folha).toHaveURL(/\/app\/rh\/funcionarios\/\d+\/impressao$/);
  await expect(folha.getByText(/Ficha Funcional — emitida em/)).toBeVisible();
  await expect(folha.getByRole('heading', { name: 'Dados Pessoais' })).toBeVisible();
  await expect(folha.getByRole('heading', { name: 'Dados Contratuais' })).toBeVisible();
  await expect(folha.getByRole('button', { name: 'Imprimir / Salvar como PDF' })).toBeVisible();
  const pdf = await folha.pdf({ format: 'A4' });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  vigia.conferir();
  await page.context().close();

  const celular = await abrir(browser, 'teste.rh', true);
  await abrirFicha(celular, FABIO);
  await semRolagemHorizontal(celular);
  await celular.context().close();
});

test('RH-05: cadastrar funcionário — o acesso é criado junto, sem a senha na tela', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page, [400, 409, 422]);
  await page.goto('/app/rh/funcionarios');
  await page.getByRole('link', { name: /Novo Funcionário/ }).click();
  const form = page.getByRole('form', { name: 'Novo Funcionário' });
  await preencherNovo(form, { nome: LAURA, cpf: '000.000.011-00', nascimento: '1990-05-15' });
  await form.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page.getByText('CPF inválido.').first()).toBeVisible();
  await expect(page).toHaveURL(/\/funcionarios\/novo$/);
  // o que foi digitado continua no formulário
  await expect(form.getByLabel('Nome Completo')).toHaveValue(LAURA);

  await form.getByLabel(/^CPF/).fill('000.000.011-63');
  await form.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios\/\d+$/);
  await expect(aviso(page, 'Funcionário cadastrado com sucesso.')).toBeVisible();
  // ◆ a senha inicial nunca aparece: só a regra (XR6)
  await expect(
    aviso(
      page,
      'Acesso criado: login 000.000.011-63; a senha inicial é a data de nascimento (ddmmaaaa), com troca obrigatória no primeiro acesso.',
    ),
  ).toBeVisible();
  await expect(page.locator('body')).not.toContainText('15051990');
  vigia.conferir();
  await page.context().close();
  await conferirSenhaPadrao(browser, '000.000.011-63', '15051990');
});

test('RH-06: datas do RH — ano com 2 dígitos e antes de 1900 não passam', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await abrirFicha(page, LAURA);
  await page.getByRole('link', { name: /^Editar$/ }).click();
  const form = page.getByRole('form', { name: 'Editar Funcionário' });
  const admissao = form.getByLabel('Data de Admissão');
  await admissao.fill(`0027-${hoje().slice(5)}`);
  await form.getByRole('button', { name: 'Atualizar' }).click();
  expect(await admissao.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  expect(await admissao.getAttribute('min')).toBe('1900-01-01');
  await admissao.fill(hoje());
  const nascimento = form.getByLabel('Data de Nascimento');
  await nascimento.fill('1899-01-01');
  await form.getByRole('button', { name: 'Atualizar' }).click();
  expect(await nascimento.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  await expect(page).toHaveURL(/\/editar$/);
  await nascimento.fill('1990-05-15');
  await form.getByRole('button', { name: 'Atualizar' }).click();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios\/\d+$/);
  await expect(aviso(page, 'Funcionário atualizado com sucesso.')).toBeVisible();
  await expect(page.getByText('15/05/1990').first()).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('RH-07: editar funcionário — telefone novo e o Histórico registra', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await abrirFicha(page, JOAO);
  await page.getByRole('link', { name: /^Editar$/ }).click();
  const form = page.getByRole('form', { name: 'Editar Funcionário' });
  await form.getByLabel('Telefone').fill('');
  await form.getByLabel('Telefone').pressSequentially('00900000110');
  await expect(form.getByLabel('Telefone')).toHaveValue('(00) 90000-0110');
  await form.getByRole('button', { name: 'Atualizar' }).click();
  await expect(aviso(page, 'Funcionário atualizado com sucesso.')).toBeVisible();
  await aba(page, 'Dados').click();
  await expect(page.getByRole('tabpanel')).toContainText('(00) 90000-0110');
  await aba(page, 'Histórico').click();
  await expect(page.getByRole('tabpanel')).toContainText(/Telefone|phone/i);
  vigia.conferir();
  await page.context().close();
});

test('RH-08: criar acesso padrão pela ficha', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await abrirFicha(page, JOAO);
  const acesso = painelAcesso(page);
  await expect(acesso).toContainText(
    'Login 000.000.010-82 (CPF) · senha inicial: data de nascimento (ddmmaaaa; sem data válida, o CPF só com números), com troca obrigatória no primeiro acesso.',
  );
  await expect(acesso).not.toContainText('25011987');
  await acesso.getByRole('button', { name: 'Criar acesso padrão' }).click();
  await expect(
    aviso(
      page,
      'Acesso criado: login 000.000.010-82; a senha inicial é a data de nascimento (ddmmaaaa), com troca obrigatória no primeiro acesso.',
    ),
  ).toBeVisible();
  await expect(acesso).toContainText('Troca obrigatória no próximo login');
  await expect(acesso).toContainText('Funcionário (portal)');
  await expect(acesso.getByRole('button', { name: 'Redefinir senha padrão' })).toBeVisible();
  await expect(acesso.getByRole('link', { name: /Usuário na administração central/ })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('25011987');
  vigia.conferir();
  await page.context().close();
  await conferirSenhaPadrao(browser, '000.000.010-82', '25011987');
});

test('RH-09: aba Acessos dos funcionários', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await abrirAcessos(page);
  for (const coluna of ['Funcionário', 'Departamento', 'Login (CPF)', 'Situação', 'Último acesso', 'Ações'])
    await expect(tabela(page).getByRole('columnheader', { name: coluna })).toBeVisible();
  await expect(linhaCom(page, 'Bruno')).toContainText('Ativo');
  await expect(linhaCom(page, JOAO)).toContainText('Senha padrão (troca pendente)');
  await expect(linhaCom(page, ELISA)).toContainText('Sem acesso');
  await expect(linhaCom(page, 'Íris')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /Criar acessos padrão para todos sem login \(\d+\)/ }),
  ).toBeVisible();
  await linhaCom(page, ELISA)
    .getByRole('button', { name: /Criar acesso/ })
    .click();
  await expect(aviso(page, /Acesso criado: login 000\.000\.005-15;/)).toBeVisible();
  await expect(linhaCom(page, ELISA)).toContainText('Senha padrão (troca pendente)');
  await expect(page.locator('body')).not.toContainText('20051995');
  vigia.conferir();
  await page.context().close();
});

test('RH-10: reenviar a senha padrão — a prévia', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await abrirAcessos(page);
  await page.getByRole('link', { name: 'Reenviar a senha padrão (CPF + nascimento)' }).click();
  await expect(
    page.getByRole('heading', { name: 'Reenviar a senha padrão (CPF + nascimento)' }),
  ).toBeVisible();
  await expect(
    page.getByText(/Depois de 3 senhas erradas, a conta com troca pendente fica bloqueada/),
  ).toBeVisible();
  await expect(page.getByText('Nenhuma conta para redefinir neste escopo.')).toBeVisible();
  await expect(page.getByText(/Senha já gravada com custo 12/)).toBeVisible();
  await page.getByRole('link', { name: 'Todas as contas de funcionários ativos' }).click();
  await expect(page).toHaveURL(/escopo=todos/);
  await expect(
    page.getByText(/Neste escopo, quem já trocou a senha também volta para a data de nascimento/),
  ).toBeVisible();
  await expect(page.getByText('Contas desativadas', { exact: false }).first()).toBeVisible();
  await expect(
    page.getByText('Funcionário afastado (redefinir na ficha quando voltar)', { exact: false }).first(),
  ).toBeVisible();
  for (const ver of await page.getByText('ver nomes').all()) await ver.click();
  await expect(page.locator('body')).toContainText('Íris Simulada Barros');
  await expect(page.locator('body')).toContainText('Hugo Ficção Martins');
  const form = page.getByRole('form', { name: 'Confirmar o reenvio' });
  await expect(form.getByLabel(/Para redefinir a senha de \d+ conta\(s\), digite REENVIAR/)).toBeVisible();
  // Em nenhum lugar da prévia aparece CPF ou data de nascimento.
  const texto = await page.locator('main').innerText();
  expect(texto).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}|\b\d{11}\b|\d{2}\/\d{2}\/(19|20)\d{2}|\b\d{8}\b/);
  vigia.conferir();
  await page.context().close();
});

test('RH-11: reenviar a senha padrão — confirmar', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page, [400, 409, 422]);
  await page.goto('/app/admin/rh/acessos/reenvio?escopo=todos');
  const form = page.getByRole('form', { name: 'Confirmar o reenvio' });
  await form.getByLabel(/Para redefinir a senha de/).fill('SIM');
  await form.getByRole('button', { name: 'Reenviar a senha padrão' }).click();
  await expect(
    page
      .getByText('Confirmação incorreta: digite REENVIAR para confirmar. Nenhuma senha foi alterada.')
      .first(),
  ).toBeVisible();
  await form.getByLabel(/Para redefinir a senha de/).fill('REENVIAR');
  await form.getByRole('button', { name: 'Reenviar a senha padrão' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/rh\/acessos$/);
  await expect(aviso(page, /Senha padrão reenviada: \d+ conta\(s\) redefinida\(s\)\./)).toBeVisible();
  await expect(aviso(page, /Ficaram de fora: 2 /)).toBeVisible();
  await expect(linhaCom(page, 'Bruno')).toContainText('Senha padrão (troca pendente)');
  vigia.conferir();
  await page.context().close();

  // O Bruno entra com a senha padrão, cai na troca e volta a usar Teste@2026
  // (os casos RH-47 em diante entram com ela).
  await conferirSenhaPadrao(browser, '000.000.002-72', '10071990', SENHA);
  const fora = await browser.newContext();
  const pf = await fora.newPage();
  await tentarEntrar(pf, '000.000.009-49', '08081993');
  await expect(pf.getByText('Credenciais inválidas.').first()).toBeVisible();
  // o Hugo ficou de fora (afastado): continua com a senha de antes (no
  // ambiente, a conta dele já estava com a senha padrão e a troca pendente)
  await tentarEntrar(pf, '000.000.008-68', '04041979');
  await expect(pf).toHaveURL(/\/app\/trocar-senha/);
  await fora.close();

  // Na Auditoria (só o admin vê): employee_access.reset por conta e um reset_bulk.
  const admin = await abrir(browser, 'admin');
  const r = await chamarApi(admin, 'GET', '/admin/auditoria?modulo=rh');
  expect(r.status).toBe(200);
  const json = JSON.stringify(r.json);
  expect(json).toContain('employee_access.reset_bulk');
  expect(json).toContain('employee_access.reset');
  await admin.context().close();
});

test('RH-12: reenviar a senha padrão — a lista mudou desde a prévia', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page, [400, 409, 422]);
  await page.goto('/app/admin/rh/acessos/reenvio?escopo=todos');
  const form = page.getByRole('form', { name: 'Confirmar o reenvio' });
  await expect(form).toBeVisible();

  const outra = await page.context().newPage();
  await outra.goto('/app/rh/funcionarios/novo');
  const novo = outra.getByRole('form', { name: 'Novo Funcionário' });
  await preencherNovo(novo, { nome: MARIO, cpf: '000.000.012-44', nascimento: '1990-10-10' });
  await novo.getByLabel('Sexo').selectOption({ label: 'Masculino' });
  await novo.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(outra, 'Funcionário cadastrado com sucesso.')).toBeVisible();
  await outra.close();

  await form.getByLabel(/Para redefinir a senha de/).fill('REENVIAR');
  await form.getByRole('button', { name: 'Reenviar a senha padrão' }).click();
  await expect(
    page
      .getByText(
        'A lista de contas mudou desde que a prévia foi aberta. Confira as contagens de novo antes de confirmar. Nenhuma senha foi alterada.',
      )
      .first(),
  ).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('RH-13: conta criada pelo Moodle com o CPF não é vinculada sozinha', async ({ browser }) => {
  const admin = await abrir(browser, 'admin');
  await admin.goto('/app/admin/usuarios');
  await admin
    .getByRole('searchbox')
    .or(admin.getByLabel(/Buscar/))
    .first()
    .fill('Aluno Moodle');
  await admin.keyboard.press('Enter');
  await admin
    .getByRole('link', { name: /^Editar Aluno Moodle/ })
    .first()
    .click();
  await expect(admin.getByLabel('Usuário *')).toHaveValue('aluno.moodle');
  // Depois de salvar a tela volta para a lista; guarda o endereço da conta antes.
  const urlConta = admin.url();
  await admin.getByLabel('Usuário *').fill('00000000434');
  await admin.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(admin, 'Usuário salvo.')).toBeVisible();

  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page, [400, 409, 422]);
  await abrirFicha(page, DIEGO);
  await painelAcesso(page).getByRole('button', { name: 'Criar acesso padrão' }).click();
  await expect(
    page
      .getByText(
        /Já existe um usuário com o CPF 000\.000\.004-34, criado pelo login do Moodle, e ele NÃO foi vinculado/,
      )
      .first(),
  ).toBeVisible();
  await expect(painelAcesso(page)).toContainText('Sem acesso');
  vigia.conferir();
  await page.context().close();

  // (Desfazer) volta o usuário da conta para aluno.moodle.
  await admin.goto(urlConta);
  await admin.getByLabel('Usuário *').fill('aluno.moodle');
  await admin.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(admin, 'Usuário salvo.')).toBeVisible();
  await admin.context().close();
});

test('RH-34: Treinamentos (catálogo)', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh/funcionarios');
  await menu(page).getByRole('link', { name: 'Treinamentos' }).click();
  await expect(page.getByRole('heading', { name: 'Treinamentos', level: 1 })).toBeVisible();
  await expect(linhaCom(page, 'Higienização das mãos')).toContainText('12');
  await expect(linhaCom(page, 'NR-32 — Segurança em serviços de saúde')).toContainText('6');
  const form = page.getByRole('form', { name: 'Adicionar ao catalogo' });
  await form.getByLabel('Titulo').fill('Treinamento de teste');
  await form.getByLabel('Categoria').fill('Teste');
  await form.getByLabel('Horas').fill('2');
  await form.getByLabel('Validade (meses)').fill('6');
  await form.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await expect(aviso(page, 'Treinamento adicionado ao catalogo.')).toBeVisible();
  await expect(linhaCom(page, 'Treinamento de teste')).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('RH-46: CCIH — funcionários só para consulta', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page, [403]);
  await page.goto('/app/rh');
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios$/);
  await expect(menu(page).getByRole('link', { name: 'Funcionários' })).toBeVisible();
  await expect(menu(page).getByRole('link', { name: 'Treinamentos' })).toHaveCount(0);
  await expect(page.getByText('Novo Funcionário')).toHaveCount(0);
  await expect(page.getByText('Exportar CSV')).toHaveCount(0);
  await abrirFicha(page, FABIO);
  await expect(page.getByRole('link', { name: /^Editar$/ })).toHaveCount(0);
  await expect(painelAcesso(page).getByRole('button')).toHaveCount(0);
  await page.goto('/app/rh/funcionarios/novo');
  await expect(page.getByText(SEM_PERMISSAO).first()).toBeVisible();
  await expect(page.getByRole('form', { name: 'Novo Funcionário' })).toHaveCount(0);
  expect((await chamarApi(page, 'POST', '/rh/funcionarios', {})).status).toBe(403);
  vigia.conferir();
  await page.context().close();
});

test('RH-47: não deve acontecer — funcionário abre telas do RH pelo endereço', async ({ browser }) => {
  const page = await abrir(browser, '000.000.002-72');
  const vigia = vigiarRh(page, [403]);
  for (const destino of [
    '/app/rh/funcionarios',
    '/app/rh/treinamentos',
    '/app/rh/funcionarios/1',
    '/app/admin/rh/acessos',
  ]) {
    await page.goto(destino);
    await expect(
      page
        .getByRole('heading', { name: 'Acesso negado' })
        .or(page.getByText(/não tem (permissão|acesso)/))
        .first(),
    ).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Ana Teste da Silva');
  }
  for (const caminho of ['/rh/funcionarios', '/rh/funcionarios/1', '/rh/config/acessos'])
    expect((await chamarApi(page, 'GET', caminho)).status).toBe(403);
  vigia.conferir();
  await page.context().close();
});

test('RH-49: cartão RH para quem não tem o painel (CCIH abre Funcionários)', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  await page.goto('/app/');
  await page.getByRole('link', { name: /^RH/ }).first().click();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios$/);
  await expect(page.getByRole('heading', { name: 'Funcionários', level: 1 })).toBeVisible();
  await expect(page.getByText('Acesso negado')).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

test('RH-52: documento enviado pela ficha só abre com login e permissão', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await abrirFicha(page, FABIO);
  await page.getByRole('link', { name: /Enviar Documento/ }).click();
  const envio = page.getByRole('form', { name: 'Enviar Documento' });
  await envio.getByLabel('Tipo de Documento').selectOption({ index: 1 });
  await envio.getByLabel('Título / Descrição').fill('Documento de teste (roteiro)');
  await envio.getByLabel('Arquivo', { exact: true }).setInputFiles({
    name: 'documento-de-teste.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
  });
  await envio.getByRole('button', { name: 'Enviar Documento' }).click();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios\/\d+(#tab\w+)?$/);
  await aba(page, 'Documentos').click();
  const link = page
    .getByRole('tabpanel')
    .getByRole('link', { name: /Documento de teste \(roteiro\)|Baixar/ })
    .first();
  const href = await link.getAttribute('href');
  expect(href).toBeTruthy();
  const comLogin = await page.request.get(href!);
  expect(comLogin.status()).toBe(200);
  expect((await comLogin.body()).subarray(0, 5).toString()).toBe('%PDF-');
  vigia.conferir();

  const anonimo = await browser.newContext();
  const semLogin = await anonimo.request.get(new URL(href!, page.url()).toString());
  expect(semLogin.status()).toBe(401);
  await anonimo.close();
  const enfermagem = await abrir(browser, 'teste.enfermagem');
  expect((await enfermagem.request.get(new URL(href!, page.url()).toString())).status()).toBe(403);
  await enfermagem.context().close();
  await page.context().close();
});

test('RH-53: a rotina do RH disparada à mão escreve só contagens', async () => {
  const comando = process.env.AMBIENTE_COMANDO_ROTINA;
  test.skip(!comando, 'sem AMBIENTE_COMANDO_ROTINA');
  const saida = execSync(comando!, { encoding: 'utf8' });
  expect(saida).toMatch(/Notificações|órfãos|Flags/i);
  expect(saida).not.toMatch(
    /\d{3}\.\d{3}\.\d{3}-\d{2}|@example\.com|Teste|Fictíci|Exemplo|Protótipo|Modelo|Simulada/,
  );
});
