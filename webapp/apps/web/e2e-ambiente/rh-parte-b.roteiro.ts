/**
 * RH (parte b) — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-rh.md, seção "Parte (b)": os mesmos códigos RH-14 a
 * RH-33, RH-45 e RH-51 de docs/roteiro-de-testes/rh.md — menos os da Minha
 * Área, que são da parte c — e os casos novos da migração total RH-54 e
 * RH-55), executado PASSO A PASSO no ambiente de testes, com as contas
 * teste.rh, teste.ccih e teste.enfermagem e os funcionários fictícios do
 * `scripts/ambiente-testes.php`, num banco recém-zerado. Os casos rodam na
 * ordem do roteiro e mudam os dados como os testadores mudariam (o RH-16
 * registra a sorologia do Fábio, o RH-20 a dose da Elisa que o RH-51 usa...).
 * Só HTTP: nenhuma leitura direta do banco, para o mesmo arquivo servir no
 * VPS de testes.
 *
 * Roda antes do rh.roteiro.ts (ordem dos arquivos): a rotina disparada à mão
 * no fim daquele (RH-53) avisa também o vencimento que o RH-28 cadastra aqui.
 *
 * RH-56 (a rotina da parte b e o link antigo no sino) só roda com
 * AMBIENTE_COMANDO_ROTINA, como o RH-53: o comando que dispara a tarefa
 * `rh-rotina` naquela máquina, com o executor do Node.
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele).
 */
import { execSync } from 'node:child_process';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { chamarApi, semRolagemHorizontal } from '../e2e/apoio/telas';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
type Conta = 'teste.rh' | 'teste.ccih' | 'teste.enfermagem' | '000.000.002-72';

const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';
const ANA = 'Ana Teste da Silva';
const BRUNO = 'Bruno Fictício Souza';
const CARLA = 'Carla Exemplo Lima';
const DIEGO = 'Diego Modelo Costa';
const ELISA = 'Elisa Amostra Rocha';
const FABIO = 'Fábio Teste Nunes';
const GABRIELA = 'Gabriela Demo Alves';
const HUGO = 'Hugo Ficção Martins';
const JOAO = 'João Protótipo Dias';
const HEP_B = 'Hepatite B';
const INFLUENZA = 'Influenza (gripe)';
const DT = 'Difteria e tétano (dT / dTpa)';

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function maisDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}
function daqui(dias: number): string {
  return maisDias(hoje(), dias);
}
/** + N meses de calendário, no último dia do mês quando o dia não existe (D9). */
function maisMeses(iso: string, meses: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  const ultimo = new Date(Date.UTC(a, m - 1 + meses + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + meses, Math.min(d, ultimo))).toISOString().slice(0, 10);
}
/** AAAA-MM-DD → dd/mm/aaaa (como as telas mostram). */
function br(iso: string): string {
  return iso.split('-').reverse().join('/');
}
/** O primeiro dd/mm/aaaa do texto → AAAA-MM-DD. */
function isoDoTexto(texto: string): string {
  const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(texto);
  if (!m) throw new Error(`sem data em: ${texto}`);
  return `${m[3]}-${m[2]}-${m[1]}`;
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

/** Aceita as confirmações do navegador (excluir, rejeitar, solicitar a todos) e guarda o texto. */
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
const linhaCom = (escopo: Page | Locator, texto: string | RegExp): Locator =>
  escopo.locator('tbody tr:not([hidden])').filter({ hasText: texto });

async function abrirFicha(page: Page, nome: string): Promise<void> {
  await page.goto('/app/rh/funcionarios');
  await page.getByLabel('Buscar', { exact: true }).fill(nome);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(/busca=/);
  await page.getByRole('link', { name: `Ver ${nome}` }).click();
  await expect(page.getByRole('heading', { name: 'Ficha Funcional', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: nome })).toBeVisible();
}

/** A aba Vacinas da ficha (aberta pelo clique, como a pessoa faz). */
async function abaVacinas(page: Page, nome: string): Promise<Locator> {
  await abrirFicha(page, nome);
  await page
    .getByRole('tablist', { name: 'Seções da ficha' })
    .getByRole('tab', { name: /^Vacinas/ })
    .click();
  const painel = page.getByRole('tabpanel', { name: /Vacinas/ });
  await expect(painel.getByRole('columnheader', { name: 'Validade / próxima' })).toBeVisible();
  return painel;
}

/** A linha da vacina na tabela da aba (a de cima, não as do histórico). */
const linhaDaVacina = (painel: Locator, vacina: string): Locator =>
  painel
    .locator('table')
    .first()
    .locator(':scope > tbody > tr:not([hidden])')
    .filter({
      has: painel
        .page()
        .locator('.fw-semibold', { hasText: new RegExp(`^${vacina.replace(/[()/]/g, '\\$&')}$`) }),
    });

/** As linhas do histórico da vacina (abre o histórico pelo botão da linha). */
async function historico(painel: Locator, vacina: string): Promise<Locator> {
  const botao = painel.getByRole('button', { name: `Histórico de ${vacina}` });
  if ((await botao.getAttribute('aria-expanded')) !== 'true') await botao.click();
  return painel.getByRole('table', { name: `Histórico de ${vacina}` }).locator('tr');
}

interface Registro {
  vacina: string;
  tipo?:
    | 'Dose aplicada'
    | 'Sorologia (exame)'
    | 'Dispensa / não se aplica'
    | 'Esquema anterior completo (sem datas)';
  data?: string;
  dose?: string;
  resultado?: 'Reagente (imune)' | 'Não reagente' | '— escolha —';
  motivo?: string;
}

/** "Registrar dose / dispensa / sorologia / esquema anterior", preencher e Salvar. */
async function registrar(painel: Locator, r: Registro): Promise<void> {
  const botao = painel.getByRole('button', { name: /Registrar dose/ });
  if ((await botao.getAttribute('aria-expanded')) !== 'true') await botao.click();
  const form = painel.getByRole('form', { name: 'Registrar vacina' });
  await form.getByLabel('Vacina', { exact: true }).selectOption({ label: r.vacina });
  await form.getByLabel('Tipo', { exact: true }).selectOption({ label: r.tipo ?? 'Dose aplicada' });
  if (r.data !== undefined) await form.getByLabel('Data', { exact: true }).fill(r.data);
  await form.getByLabel('Dose nº').fill(r.dose ?? '');
  if (r.resultado) await form.getByLabel('Resultado').selectOption({ label: r.resultado });
  if (r.motivo !== undefined) await form.getByLabel(/^(Motivo da dispensa|Comprovação)$/).fill(r.motivo);
  await form.getByRole('button', { name: 'Salvar' }).click();
}

test.describe.configure({ mode: 'serial' });

// ---------------------------------------------------------------------------
// Vacinas (teste.ccih ou teste.rh)

test('RH-14: painel de vacinas e filtros; o nome abre a ficha na aba Vacinas', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh');
  await menu(page).getByRole('link', { name: 'Vacinas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vacinas dos funcionários', level: 1 })).toBeVisible();
  for (const botao of ['Solicitações', 'Catálogo', 'Solicitar renovações'])
    await expect(
      page
        .getByRole('link', { name: botao })
        .or(page.getByRole('button', { name: botao }))
        .first(),
    ).toBeVisible();
  for (const quadro of [
    'Vencida',
    'Vencendo',
    'Esquema incompleto',
    'Pendente',
    'Em dia',
    'Não respondedor (suscetível)',
  ])
    await expect(
      page.locator('.stat-label', { hasText: new RegExp(`^${quadro.replace(/[()]/g, '\\$&')}$`) }),
    ).toBeVisible();
  await expect(linhaCom(page, ANA)).toContainText('validar');

  await page.getByLabel('Status').selectOption({ label: 'Esquema incompleto' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(/situacao=incompleta/);
  await expect(linhaCom(page, ELISA)).toBeVisible();
  await expect(linhaCom(page, FABIO)).toBeVisible();
  await expect(linhaCom(page, DIEGO)).toHaveCount(0);

  // O painel não tem "Limpar" (nem o do portal atual, vaccines/index.php:35): volta a "Todos".
  await page.getByLabel('Status').selectOption({ label: 'Todos' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).not.toHaveURL(/situacao=incompleta/);
  await linhaCom(page, DIEGO).getByRole('link', { name: DIEGO }).click();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios\/\d+#vacinas$/);
  const painel = page.getByRole('tabpanel', { name: /Vacinas/ });
  await expect(linhaDaVacina(painel, INFLUENZA)).toContainText('Vencida');
  await expect(linhaDaVacina(painel, DT)).toContainText('Vencida');
  vigia.conferir();
  await page.context().close();
});

test('RH-15: hepatite B com 3 doses sem anti-HBs — sorologia pendente 30 dias depois da 3ª', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  const painel = await abaVacinas(page, FABIO);
  const linha = linhaDaVacina(painel, HEP_B);
  await expect(linha).toContainText('3 / 3');
  await expect(linha).toContainText('Esquema incompleto');
  const terceira = isoDoTexto(await linha.locator('td').nth(2).innerText());
  expect(terceira).toBe(daqui(-15));
  await expect(linha).toContainText(`sorologia pendente (colher a partir de ${br(maisDias(terceira, 30))})`);
  await expect(linha).toContainText(
    'Esquema completo: falta a sorologia pós-vacinal — Anti-HBs quantitativo 30–60 dias após a 3ª dose (até 6 meses).',
  );
  vigia.conferir();
  await page.context().close();
});

test('RH-16: anti-HBs não reagente pede o 2º esquema; reagente deixa em dia', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  const painel = await abaVacinas(page, FABIO);
  await registrar(painel, {
    vacina: HEP_B,
    tipo: 'Sorologia (exame)',
    data: hoje(),
    resultado: 'Não reagente',
  });
  await expect(aviso(page, 'Registro de vacina salvo.')).toBeVisible();
  const linha = linhaDaVacina(painel, HEP_B);
  await expect(linha).toContainText(
    'Sorologia não reagente: refazer o esquema (3 doses) e repetir a sorologia ao final.',
  );
  await expect(linha).toContainText(/próxima dose: \d{2}\/\d{2}\/\d{4}/);
  await expect(linha).toContainText('Esquema incompleto');
  await registrar(painel, {
    vacina: HEP_B,
    tipo: 'Sorologia (exame)',
    data: hoje(),
    resultado: 'Reagente (imune)',
  });
  await expect(aviso(page, 'Registro de vacina salvo.').last()).toBeVisible();
  await expect(linha).toContainText('Em dia');
  await expect(linha).toContainText(`Sorologia ${br(hoje())}: reagente (imune)`);
  vigia.conferir();
  await page.context().close();
});

test('RH-17: sorologia sem resultado escolhido não grava', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page, [422]);
  const painel = await abaVacinas(page, ELISA);
  const antes = await (await historico(painel, HEP_B)).count();
  await registrar(painel, {
    vacina: HEP_B,
    tipo: 'Sorologia (exame)',
    data: hoje(),
    resultado: '— escolha —',
  });
  // O navegador pede o campo obrigatório (o formulário não sai) ou a API recusa com a mensagem.
  const form = painel.getByRole('form', { name: 'Registrar vacina' });
  const resultado = form.getByLabel('Resultado');
  const invalido = await resultado.evaluate((el) => !(el as HTMLSelectElement).checkValidity());
  if (!invalido) await expect(painel.getByText('Informe o resultado da sorologia.')).toBeVisible();
  await expect(aviso(page, 'Registro de vacina salvo.')).toHaveCount(0);
  await page.reload();
  const depois = page.getByRole('tabpanel', { name: /Vacinas/ });
  expect(await (await historico(depois, HEP_B)).count()).toBe(antes);
  vigia.conferir();
  await page.context().close();
});

test('RH-18: sorologia em vacina sem sorologia associada é recusada', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page, [422]);
  const painel = await abaVacinas(page, ANA);
  await registrar(painel, {
    vacina: INFLUENZA,
    tipo: 'Sorologia (exame)',
    data: daqui(-30),
    resultado: 'Reagente (imune)',
  });
  await expect(
    painel.getByText(
      'Esta vacina não tem sorologia associada no catálogo: a sorologia não muda a situação dela. Registre como dose, ou peça a quem cuida do catálogo para preencher "Sorologia associada".',
    ),
  ).toBeVisible();
  await expect(aviso(page, 'Registro de vacina salvo.')).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

test('RH-19: a 3ª dose da hepatite B é 180 dias depois da 1ª', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  const painel = await abaVacinas(page, ELISA);
  const linha = linhaDaVacina(painel, HEP_B);
  await expect(linha).toContainText('2 / 3');
  await expect(linha).toContainText('Esquema incompleto');
  const hist = await historico(painel, HEP_B);
  const primeira = isoDoTexto(await hist.filter({ hasText: '1ª dose' }).innerText());
  expect(primeira).toBe(daqui(-70));
  await expect(linha).toContainText(`próxima dose: ${br(maisDias(primeira, 180))}`);
  vigia.conferir();
  await page.context().close();
});

test('RH-20: dose aplicada antes do intervalo mínimo não conta', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  const painel = await abaVacinas(page, ELISA);
  await registrar(painel, { vacina: HEP_B, data: hoje() });
  await expect(aviso(page, 'Registro de vacina salvo.')).toBeVisible();
  const linha = linhaDaVacina(painel, HEP_B);
  await expect(linha).toContainText('2 / 3');
  await expect(linha).toContainText('Esquema incompleto');
  await expect(linha).toContainText(
    '1 dose(s) aplicada(s) antes do intervalo mínimo não conta(m) e precisa(m) ser repetida(s).',
  );
  await expect(linha.locator('td').nth(2)).toContainText(br(hoje()));
  await expect(linha.locator('td').nth(2)).toContainText('não conta');
  const hist = await historico(painel, HEP_B);
  await expect(hist.filter({ hasText: '3ª dose' })).toContainText('não conta: antes do intervalo mínimo');
  await expect(linha).toContainText(`próxima dose: ${br(maisDias(daqui(-70), 180))}`);
  vigia.conferir();
  await page.context().close();
});

test('RH-21: dose registrada como 3ª sem as anteriores pede a próxima pela contagem', async ({ browser }) => {
  // O roteiro usa o Bruno; aqui é o Hugo (também sem hepatite B), porque o
  // Bruno fica para o RH-27, que precisa de um funcionário ativo sem nenhum
  // registro de hepatite B para o quadro do painel contar.
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  const painel = await abaVacinas(page, HUGO);
  await registrar(painel, { vacina: HEP_B, data: daqui(-182), dose: '3' });
  await expect(aviso(page, 'Registro de vacina salvo.')).toBeVisible();
  const linha = linhaDaVacina(painel, HEP_B);
  await expect(linha).toContainText('1 / 3');
  await expect(linha).toContainText('Esquema incompleto');
  await expect(linha).toContainText(/próxima dose: \d{2}\/\d{2}\/\d{4}/);
  await expect(linha).toContainText(
    'Dose registrada como 3ª sem as anteriores: registre as doses anteriores do comprovante (só doses comprovadas contam).',
  );
  vigia.conferir();
  await page.context().close();
});

test('RH-22: dT com esquema anterior completo — o reforço novo deixa em dia por 10 anos', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page, [409, 422]);
  const painel = await abaVacinas(page, DIEGO);
  const linha = linhaDaVacina(painel, DT);
  await expect(linha).toContainText('esquema anterior + 1 dose(s)');
  await expect(linha).toContainText('Vencida');
  await expect(linha).toContainText(/válida até \d{2}\/\d{2}\/\d{4}/);

  await registrar(painel, { vacina: DT, data: hoje() });
  await expect(aviso(page, 'Registro de vacina salvo.')).toBeVisible();
  await expect(linha).toContainText('esquema anterior + 2 dose(s)');
  await expect(linha).toContainText('Em dia');
  await expect(linha).toContainText(`válida até ${br(maisMeses(hoje(), 120))}`);
  const hist = await historico(painel, DT);
  await expect(hist.filter({ hasText: br(hoje()) })).toContainText('Reforço');

  await registrar(painel, {
    vacina: DT,
    tipo: 'Esquema anterior completo (sem datas)',
    motivo: 'Cartão de vacina da infância (fictício)',
  });
  await expect(
    painel.getByText(
      'Esta vacina já tem o registro "Esquema anterior completo (sem datas)". Para trocar, exclua o registro antigo.',
    ),
  ).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('RH-23: validade da dose aplicada em 29/02 é 28/02 do ano seguinte', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  const painel = await abaVacinas(page, HUGO);
  await registrar(painel, { vacina: INFLUENZA, data: '2024-02-29' });
  await expect(aviso(page, 'Registro de vacina salvo.')).toBeVisible();
  const linha = linhaDaVacina(painel, INFLUENZA);
  await expect(linha).toContainText('válida até 28/02/2025');
  await expect(linha).toContainText('Vencida');
  await expect(linha).not.toContainText('01/03/2025');
  vigia.conferir();
  await page.context().close();
});

test('RH-24: validar o comprovante enviado pelo funcionário', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh/vacinas');
  await expect(linhaCom(page, ANA)).toContainText('validar');
  const painel = await abaVacinas(page, ANA);
  const linha = linhaDaVacina(painel, INFLUENZA);
  await expect(linha).toContainText('Pendente');
  await expect(linha).toContainText('validar');
  await historico(painel, INFLUENZA);
  await painel.getByRole('button', { name: 'Validar', exact: true }).click();
  await expect(aviso(page, 'Comprovante validado.')).toBeVisible();
  await expect(linha).toContainText('Em dia');
  await expect(linha).not.toContainText('validar');
  await expect(linha).toContainText(`válida até ${br(maisMeses(daqui(-3), 12))}`);
  vigia.conferir();
  await page.context().close();
});

test('RH-25: solicitar regularização ao funcionário', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  const dialogos = aceitarDialogos(page);
  await abaVacinas(page, BRUNO);
  await page.getByRole('button', { name: /Solicitar regularização de tudo/ }).click();
  expect(dialogos).toContain(
    'Solicitar ao funcionário os comprovantes de todas as vacinas vencidas, vencendo ou pendentes?',
  );
  await expect(aviso(page, /solicitação\(ões\) enviada\(s\)\./)).toBeVisible();
  await page.goto('/app/rh/vacinas');
  await page.getByRole('link', { name: 'Solicitações' }).click();
  await expect(page.getByRole('heading', { name: 'Solicitações de vacina', level: 1 })).toBeVisible();
  const doBruno = linhaCom(page, BRUNO);
  // A lista chega depois do título: espera a primeira linha antes de contar.
  await expect(doBruno.first()).toBeVisible();
  expect(await doBruno.count()).toBeGreaterThan(0);
  for (const l of await doBruno.all()) await expect(l).toContainText('Aguardando o funcionário');
  vigia.conferir();
  await page.context().close();
});

test('RH-26: catálogo de vacinas — calendário por dose e sorologia obrigatória; salvar sem mudar', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh/vacinas');
  await page.getByRole('link', { name: 'Catálogo' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/rh\/vacinas$/);
  const hepB = page.getByRole('row', { name: /^Hepatite B/ }).first();
  await expect(hepB).toContainText(
    'calendário (dias desde a 1ª): 0,30,180 · mínimo desde a anterior: 0,30,60 · mínimo desde a 1ª: 0,30,120',
  );
  await expect(page.getByRole('row', { name: /^HPV \(nonavalente\)/ }).first()).toContainText(
    'calendário (dias desde a 1ª): 0,60,180 · mínimo desde a anterior: 0,30,90 · mínimo desde a 1ª: 0,30,150',
  );
  await hepB.getByRole('link', { name: `Editar ${HEP_B}` }).click();
  await expect(page.getByRole('heading', { name: 'Editar vacina' })).toBeVisible();
  await expect(page.getByLabel('Dia de cada dose, desde a 1ª')).toHaveValue('0,30,180');
  await expect(page.getByLabel('Mínimo desde a anterior')).toHaveValue('0,30,60');
  await expect(page.getByLabel('Mínimo desde a 1ª')).toHaveValue('0,30,120');
  await expect(page.getByLabel('Sorologia associada')).not.toHaveValue('');
  await expect(page.getByLabel(/Sorologia pós-vacinal obrigatória/)).toBeChecked();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Vacina atualizada.')).toBeVisible();
  await expect(page.getByRole('row', { name: /^Hepatite B/ }).first()).toContainText(
    'calendário (dias desde a 1ª): 0,30,180 · mínimo desde a anterior: 0,30,60 · mínimo desde a 1ª: 0,30,120',
  );
  vigia.conferir();
  await page.context().close();
});

test('RH-27: não respondedor da hepatite B depois de 2 esquemas e 2 anti-HBs não reagentes', async ({
  browser,
}) => {
  // O roteiro usa a Laura do RH-05, que este arquivo não cria (roda antes do
  // da parte a). O Bruno é ativo e não tem hepatite B (o RH-21 usou o Hugo):
  // o painel só conta funcionários ativos, como o PHP.
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  const painel = await abaVacinas(page, BRUNO);
  for (const data of ['2025-01-01', '2025-02-01', '2025-07-01']) {
    await registrar(painel, { vacina: HEP_B, data });
    await expect(painel.getByText(br(data)).first()).toBeAttached();
  }
  await registrar(painel, {
    vacina: HEP_B,
    tipo: 'Sorologia (exame)',
    data: '2025-09-01',
    resultado: 'Não reagente',
  });
  for (const data of ['2025-10-01', '2025-11-01', '2026-04-01']) {
    await registrar(painel, { vacina: HEP_B, data });
    await expect(painel.getByText(br(data)).first()).toBeAttached();
  }
  await registrar(painel, {
    vacina: HEP_B,
    tipo: 'Sorologia (exame)',
    data: '2026-06-01',
    resultado: 'Não reagente',
  });
  const linha = linhaDaVacina(painel, HEP_B);
  await expect(linha).toContainText('Não respondedor (suscetível)');
  await expect(linha).toContainText('não aplicar mais doses');
  await expect(linha).toContainText(
    'Não respondedor: sorologia não reagente depois de 2 esquemas completos. Suscetível — não aplicar mais doses; em acidente com material biológico, seguir a conduta pós-exposição.',
  );
  await page.goto('/app/rh/vacinas');
  const quadro = page.locator('.stat-label', { hasText: /^Não respondedor \(suscetível\)$/ }).locator('..');
  await expect(quadro).toContainText('1');
  vigia.conferir();
  await page.context().close();
});

test('RH-51: anti-HBs reagente antes do fim do esquema deixa em dia (DP-01)', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page);
  const painel = await abaVacinas(page, ELISA);
  await expect(linhaDaVacina(painel, HEP_B)).toContainText('Esquema incompleto');
  await registrar(painel, {
    vacina: HEP_B,
    tipo: 'Sorologia (exame)',
    data: hoje(),
    resultado: 'Reagente (imune)',
  });
  await expect(aviso(page, 'Registro de vacina salvo.')).toBeVisible();
  await expect(linhaDaVacina(painel, HEP_B)).toContainText('Em dia');
  await expect(linhaDaVacina(painel, HEP_B)).toContainText(`Sorologia ${br(hoje())}: reagente (imune)`);
  vigia.conferir();
  await page.context().close();
});

// ---------------------------------------------------------------------------
// Vencimentos, férias, escalas e agenda (teste.rh)

test('RH-28: vencimentos e o evento na agenda', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh');
  await menu(page).getByRole('link', { name: 'Vencimentos', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vencimentos e Obrigações', level: 1 })).toBeVisible();
  await expect(linhaCom(page, 'Certificado de brigada')).toContainText(DIEGO);
  await expect(linhaCom(page, 'Certificado de brigada')).toContainText('Vencido');
  await expect(linhaCom(page, 'ASO periódico')).toContainText(JOAO);
  await expect(linhaCom(page, 'ASO periódico')).toContainText(/Vence em \d+/);
  await expect(linhaCom(page, 'Anuidade do conselho')).toContainText(CARLA);
  await expect(linhaCom(page, 'Anuidade do conselho')).toContainText('28/02/2027');
  await expect(linhaCom(page, 'Anuidade do conselho')).toContainText(/Válido|Vence em/);
  const filtro = page.getByLabel('Status');
  for (const op of ['Válido', 'Próximo do Vencimento', 'Vencido'])
    await expect(filtro.locator('option', { hasText: op })).toHaveCount(1);
  await filtro.selectOption({ label: 'Vencido' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(linhaCom(page, 'Certificado de brigada')).toBeVisible();
  await expect(linhaCom(page, 'ASO periódico')).toHaveCount(0);

  await page.getByRole('link', { name: /Novo Vencimento/ }).click();
  const form = page.getByRole('form', { name: 'Novo Vencimento' });
  await form.getByLabel(/^Funcionário/).selectOption({ label: JOAO });
  await form.getByLabel('Tipo').selectOption({ label: 'Treinamento' });
  await form.getByLabel('Título').fill('Reciclagem de teste');
  const vence = daqui(10);
  await form.getByLabel('Data de Vencimento').fill(vence);
  await form.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Vencimento cadastrado com sucesso.')).toBeVisible();

  await menu(page).getByRole('link', { name: 'Agenda', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Agenda', level: 1 })).toBeVisible();
  if (vence.slice(0, 7) !== hoje().slice(0, 7)) await page.getByRole('link', { name: 'Próximo mês' }).click();
  const lista = page.getByRole('table', { name: /Compromissos de/ });
  await expect(linhaCom(lista, 'Vencimento: Reciclagem de teste')).toContainText(br(vence));
  vigia.conferir();
  await page.context().close();
});

test('RH-29: férias — a lista e o período aquisitivo de 29/02', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh');
  await menu(page).getByRole('link', { name: 'Férias', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Férias/, level: 1 })).toBeVisible();
  await expect(linhaCom(page, GABRIELA)).toContainText('29/02/2028');
  await expect(linhaCom(page, GABRIELA)).toContainText('14/03/2028');
  await expect(linhaCom(page, GABRIELA)).toContainText(/solicitada/i);
  await expect(linhaCom(page, ANA)).toContainText(/aprovada/i);
  await expect(linhaCom(page, JOAO)).toContainText('29/02/2024');
  await expect(linhaCom(page, JOAO)).toContainText('29/03/2024');
  await expect(linhaCom(page, JOAO)).toContainText(/concluida|concluída/i);
  // ◆ A tela de Solicitações é da parte (c): o período aquisitivo das férias
  // pedidas pelo portal aparece no formulário das férias.
  await linhaCom(page, GABRIELA)
    .getByRole('link', { name: `Editar as férias de ${GABRIELA}` })
    .click();
  await expect(page.getByLabel('Per. aquisitivo inicio')).toHaveValue('2027-02-28');
  await expect(page.getByLabel('Per. aquisitivo fim')).toHaveValue('2028-02-29');
  vigia.conferir();
  await page.context().close();
});

test('RH-30: férias pedidas pelo portal aprovadas pela lista de Férias; o bloco vai para a agenda', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh/ferias');
  await page.getByRole('button', { name: `Aprovar as férias de ${GABRIELA}` }).click();
  await expect(aviso(page, 'Férias aprovada.')).toBeVisible();
  await expect(linhaCom(page, GABRIELA)).toContainText(/aprovada/i);
  await page.goto('/app/rh/agenda?mes=2028-02');
  const lista = page.getByRole('table', { name: /Compromissos de/ });
  await expect(linhaCom(lista, `Ferias: ${GABRIELA}`)).toContainText('29/02/2028');
  vigia.conferir();
  await page.context().close();
});

test('RH-31: escalas de plantão — a semana por setor e um plantão novo', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page, [409]);
  await page.goto('/app/rh');
  await menu(page).getByRole('link', { name: 'Escalas', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Escalas/, level: 1 })).toBeVisible();
  await page.getByLabel('Departamento').selectOption({ label: 'Enfermagem' });
  await expect(page).toHaveURL(/departamento=\d+/);
  const tabela = page.getByRole('table').first();
  await expect(tabela).toContainText(/12x36 (Dia|Noite)/);
  // Até a última semana do mês, pelas setas.
  const [a, m] = hoje().split('-').map(Number) as [number, number];
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  // O título da semana mostra só o primeiro e o último dia ("28/12 - 03/01/2027"):
  // avança enquanto a tabela, já carregada, não tiver o último dia do mês.
  const alvo = `${String(ultimo).padStart(2, '0')}/${String(m).padStart(2, '0')}/${a}`;
  for (let i = 0; i < 6; i++) {
    await expect(tabela).toHaveAttribute('aria-busy', 'false');
    if ((await tabela.innerText()).includes(alvo)) break;
    const antes = page.url();
    await page.getByRole('link', { name: 'Próxima semana' }).click();
    await expect(page).not.toHaveURL(antes);
  }
  await expect(tabela).toContainText(alvo);
  for (const nome of [ANA, CARLA, ELISA, JOAO]) await expect(page.getByRole('main')).toContainText(nome);

  // Um plantão livre do João (amanhã às 07:00 não conflita com o 12x36 dele? a tela recusa se conflitar).
  const form = page.getByRole('form', { name: 'Adicionar escala' });
  let dia = daqui(1);
  for (let tentativa = 0; tentativa < 6; tentativa++) {
    await form.getByLabel('Funcionario').selectOption({ label: JOAO });
    await form.getByLabel('Data').fill(dia);
    await form.getByLabel('Inicio').fill('07:00');
    await form.getByLabel('Fim').fill('19:00');
    await form.getByLabel('Template').selectOption({ label: '12x36 Dia' });
    await form.getByRole('button', { name: 'Adicionar escala' }).click();
    const ok = aviso(page, 'Escala cadastrada.');
    const conflito = page.getByText('Conflito: funcionario ja tem escala neste horario.');
    await expect(ok.or(conflito).first()).toBeVisible();
    if (await ok.count()) break;
    dia = maisDias(dia, 1);
  }
  await expect(aviso(page, 'Escala cadastrada.')).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('RH-32: escala mensal (lista de presença), o mês que vem e a impressão', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh/escalas');
  await page.getByLabel('Departamento').selectOption({ label: 'Enfermagem' });
  await page.getByRole('link', { name: /Escala mensal/ }).click();
  await expect(page.getByRole('heading', { name: /Escala mensal/, level: 1 })).toBeVisible();
  const grade = page.getByRole('table', { name: /Escala mensal de/ });
  const [a, m] = hoje().split('-').map(Number) as [number, number];
  const dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
  await expect(grade.locator('thead')).toContainText(String(dias));
  await expect(grade.locator('thead')).toContainText('P');
  await expect(grade.locator('thead')).toContainText('F');
  await expect(grade).toContainText(ANA);

  const proximo = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
  await page.getByLabel('Mês', { exact: true }).fill(proximo);
  await page.getByRole('button', { name: 'Ver' }).click();
  await expect(page).toHaveURL(new RegExp(`mes=${proximo}`));
  await expect(page.getByRole('table', { name: /Escala mensal de/ })).toContainText(ANA);
  await page.getByRole('link', { name: 'Este mês' }).click();
  await expect(page).not.toHaveURL(new RegExp(`mes=${proximo}`));

  // Ano com 2 dígitos: o campo do navegador não aceita.
  const mes = page.getByLabel('Mês', { exact: true });
  await mes.fill('');
  await mes.pressSequentially('27');
  expect(await mes.evaluate((el) => (el as HTMLInputElement).value)).not.toMatch(/^0027/);

  const [folha] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('link', { name: 'Imprimir' }).click(),
  ]);
  await expect(folha.getByRole('table')).toContainText(ANA);
  const pdf = await folha.pdf({ format: 'A4', landscape: true });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  vigia.conferir();
  await page.context().close();
});

test('RH-33: agenda do RH — abrir um compromisso e cadastrar outro', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await page.goto('/app/rh');
  await menu(page).getByRole('link', { name: 'Agenda', exact: true }).click();
  const lista = page.getByRole('table', { name: /Compromissos de/ });
  await expect(lista).toContainText('Integração de novos colaboradores');
  await page.locator('.rh-agenda-evento', { hasText: 'Integração de novos colaboradores' }).first().click();
  const janela = page.getByRole('dialog');
  await expect(janela).toContainText('Integração de novos colaboradores');
  await expect(janela).toContainText('Evento fictício do ambiente de testes');
  await page.keyboard.press('Escape');
  await expect(janela).toBeHidden();

  await page.getByRole('link', { name: 'Novo Compromisso', exact: true }).click();
  const form = page.getByRole('form', { name: 'Novo Compromisso' });
  await form.getByLabel('Título').fill('Reunião de teste');
  await form.getByLabel('Tipo').selectOption({ index: 1 });
  const amanha = daqui(1);
  await form.getByLabel('Data').fill(amanha);
  await form.getByLabel('Hora Início').fill('14:00');
  await form.getByLabel('Hora Fim').fill('15:00');
  await form.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Compromisso cadastrado com sucesso.')).toBeVisible();
  await expect(
    linhaCom(page.getByRole('table', { name: /Compromissos de/ }), 'Reunião de teste'),
  ).toContainText(br(amanha));
  vigia.conferir();
  await page.context().close();

  const celular = await abrir(browser, 'teste.rh', true);
  for (const tela of ['/app/rh/agenda', '/app/rh/vencimentos', '/app/rh/ferias', '/app/rh/vacinas']) {
    await celular.goto(tela);
    await expect(celular.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await semRolagemHorizontal(celular);
  }
  await celular.context().close();
});

// ---------------------------------------------------------------------------
// Casos novos da migração total e outros perfis

test('RH-54: ◆ excluir férias tira da agenda só o bloco daquelas férias', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  const dialogos = aceitarDialogos(page);
  const novas = async (nome: string, inicio: string, fim: string) => {
    await page.goto('/app/rh/ferias');
    await page.getByRole('link', { name: /Nova/ }).click();
    const form = page.getByRole('form', { name: 'Novas Férias' });
    await form.getByLabel('Funcionario').selectOption({ label: nome });
    await form.getByLabel('Inicio gozo').fill(inicio);
    await form.getByLabel('Fim gozo').fill(fim);
    await form.getByRole('button', { name: 'Cadastrar' }).click();
    // Cadastrar já grava o bloco na agenda (o PHP faz o mesmo no store); a
    // lista só oferece editar/excluir enquanto as férias não foram decididas.
    await expect(aviso(page, 'Férias cadastradas.')).toBeVisible();
  };
  await novas(JOAO, '2031-05-05', '2031-05-14');
  await novas(CARLA, '2031-05-12', '2031-05-21');
  await page.goto('/app/rh/agenda?mes=2031-05');
  const lista = () => page.getByRole('table', { name: /Compromissos de/ });
  await expect(linhaCom(lista(), `Ferias: ${JOAO}`)).toHaveCount(1);
  await expect(linhaCom(lista(), `Ferias: ${CARLA}`)).toHaveCount(1);

  await page.goto('/app/rh/ferias');
  await linhaCom(page, JOAO)
    .filter({ hasText: '05/05/2031' })
    .getByRole('link', { name: `Editar as férias de ${JOAO}` })
    .click();
  await page.getByRole('button', { name: 'Excluir' }).click();
  await expect(aviso(page, /excluídas?\.?/i)).toBeVisible();
  expect(dialogos.length).toBeGreaterThan(0);
  await page.goto('/app/rh/agenda?mes=2031-05');
  await expect(linhaCom(lista(), `Ferias: ${CARLA}`)).toHaveCount(1);
  await expect(linhaCom(lista(), `Ferias: ${JOAO}`)).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

test('RH-45: enfermagem — escalas e agenda só para consulta', async ({ browser }) => {
  const page = await abrir(browser, 'teste.enfermagem');
  const vigia = vigiarRh(page, [403]);
  await page.goto('/app/rh');
  const m = menu(page);
  await expect(m.getByRole('link', { name: 'Escalas', exact: true })).toBeVisible();
  await expect(m.getByRole('link', { name: 'Agenda', exact: true })).toBeVisible();
  for (const nome of ['Funcionários', 'Vencimentos', 'Férias', 'Vacinas', 'Treinamentos'])
    await expect(m.getByRole('link', { name: nome, exact: true })).toHaveCount(0);
  await m.getByRole('link', { name: 'Escalas', exact: true }).click();
  await page.getByLabel('Departamento').selectOption({ label: 'Enfermagem' });
  await expect(page.getByRole('table').first()).toContainText(/12x36/);
  await expect(page.getByRole('form', { name: 'Adicionar escala' })).toHaveCount(0);
  await page.getByRole('link', { name: /Escala mensal/ }).click();
  await expect(page.getByRole('link', { name: 'Imprimir' })).toBeVisible();
  await m.getByRole('link', { name: 'Agenda', exact: true }).click();
  await expect(page.getByRole('table', { name: /Compromissos de/ })).toBeVisible();
  // Nem o botão nem os dias do calendário abrem o formulário para quem só consulta.
  await expect(page.getByRole('link', { name: /novo compromisso/i })).toHaveCount(0);
  for (const tela of [
    '/app/rh/vacinas',
    '/app/rh/ferias',
    '/app/rh/vencimentos/novo',
    '/app/rh/agenda/novo',
  ]) {
    await page.goto(tela);
    await expect(page.getByText(SEM_PERMISSAO).first()).toBeVisible();
  }
  expect((await chamarApi(page, 'POST', '/rh/escalas', {})).status).toBe(403);
  vigia.conferir();
  await page.context().close();
});

test('RH-55: ◆ a agenda mostra o retorno do afastamento sem o CID do atestado', async ({ browser }) => {
  // O atestado com CID grava o "Retorno de afastamento" na agenda (parte a);
  // quem só vê a agenda (enfermagem) e o próprio RH veem a data e o nome,
  // nunca o CID (XR2, XR4, XR29; RHB33).
  const rh = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(rh);
  await abrirFicha(rh, HUGO);
  await rh.getByRole('link', { name: /Novo Atestado/ }).click();
  const form = rh.getByRole('form', { name: 'Novo Atestado' });
  await form.getByLabel('Data do Atestado').fill(hoje());
  await form.getByLabel('Dias de Afastamento').fill('3');
  await form.getByLabel('CID').fill('J11');
  await form.getByRole('button', { name: /Cadastrar|Salvar|Registrar/ }).click();
  await expect(aviso(rh, /Atestado cadastrado/)).toBeVisible();
  vigia.conferir();
  await rh.context().close();

  const retorno = daqui(3);
  for (const conta of ['teste.rh', 'teste.enfermagem'] as const) {
    const page = await abrir(browser, conta);
    const v = vigiarRh(page);
    await page.goto(`/app/rh/agenda?mes=${retorno.slice(0, 7)}`);
    const lista = page.getByRole('table', { name: /Compromissos de/ });
    const linha = linhaCom(lista, 'Retorno de afastamento');
    await expect(linha.filter({ hasText: br(retorno) })).toHaveCount(1);
    await linha
      .filter({ hasText: br(retorno) })
      .getByRole('button')
      .first()
      .click();
    const janela = page.getByRole('dialog');
    await expect(janela).toContainText('Retorno de afastamento');
    await expect(janela).not.toContainText('J11');
    await expect(janela).not.toContainText(/CID/i);
    const feed = await chamarApi(page, 'GET', `/rh/agenda/eventos?inicio=${daqui(-30)}&fim=${daqui(30)}`);
    expect(feed.status).toBe(200);
    expect(JSON.stringify(feed.json)).not.toContain('J11');
    v.conferir();
    await page.context().close();
  }
});

test('RH-46 (parte b): CCIH — vacinas para registrar, sem as outras telas da parte b', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.ccih');
  const vigia = vigiarRh(page, [403]);
  await page.goto('/app/rh');
  const m = menu(page);
  for (const nome of ['Funcionários', 'Vacinas', 'Configurações do módulo'])
    await expect(m.getByRole('link', { name: nome, exact: true })).toBeVisible();
  for (const nome of ['Vencimentos', 'Férias', 'Escalas', 'Agenda'])
    await expect(m.getByRole('link', { name: nome, exact: true })).toHaveCount(0);
  const painel = await abaVacinas(page, FABIO);
  // "Registrar dose / dispensa / sorologia / esquema anterior" abre o formulário.
  await expect(painel.getByRole('button', { name: /Registrar dose/ })).toBeVisible();
  for (const tela of ['/app/rh/vencimentos', '/app/rh/ferias', '/app/rh/escalas', '/app/rh/agenda']) {
    await page.goto(tela);
    await expect(page.getByText(SEM_PERMISSAO).first()).toBeVisible();
  }
  vigia.conferir();
  await page.context().close();
});

test('RH-47 (parte b): não deve acontecer — funcionário abre as telas da parte b pelo endereço', async ({
  browser,
}) => {
  const page = await abrir(browser, '000.000.002-72');
  const vigia = vigiarRh(page, [403]);
  for (const destino of [
    '/app/rh/vacinas',
    '/app/rh/vacinas/solicitacoes',
    '/app/rh/vencimentos',
    '/app/rh/ferias',
    '/app/rh/escalas',
    '/app/rh/escalas/mensal',
    '/app/rh/agenda',
    '/app/admin/rh/vacinas',
  ]) {
    await page.goto(destino);
    await expect(
      page
        .getByRole('heading', { name: 'Acesso negado' })
        .or(page.getByText(/não tem (permissão|acesso)/))
        .first(),
    ).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(ANA);
  }
  for (const caminho of [
    '/rh/vacinas',
    '/rh/vacinas/solicitacoes',
    '/rh/vencimentos',
    '/rh/ferias',
    '/rh/escalas',
    `/rh/agenda/eventos?inicio=${daqui(-7)}&fim=${daqui(7)}`,
    '/rh/funcionarios/1/vacinas',
  ])
    expect((await chamarApi(page, 'GET', caminho)).status).toBe(403);
  vigia.conferir();
  await page.context().close();
});

test('RH-56: ◆ a rotina avisa o vencimento do RH-28 e o aviso abre a tela nova', async ({ browser }) => {
  // A rotina grava o link no formato antigo (index.php?m=rh&page=expirations...),
  // que o PHP ainda lê durante a convivência; o sino e a tela de notificações
  // do app o traduzem ao mostrar (tradutor do RH).
  const comando = process.env.AMBIENTE_COMANDO_ROTINA;
  test.skip(!comando, 'sem AMBIENTE_COMANDO_ROTINA');
  const saida = execSync(comando!, { encoding: 'utf8' });
  expect(saida).toMatch(/\[rh\] vencimentos: próximos \d+, vencidos \d+/);
  expect(saida).toMatch(/\[rh\] vacinas: avaliados \d+, avisos \d+/);
  expect(saida).toMatch(/situacao=ok/);
  // Só ids e contagens: nenhum nome, CPF, e-mail ou título de vencimento.
  expect(saida).not.toMatch(
    /\d{3}\.\d{3}\.\d{3}-\d{2}|@example\.com|Teste|Fictíci|Exemplo|Protótipo|Modelo|Simulada|Reciclagem|Hepatite|Influenza/,
  );

  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await page.goto('/app/notificacoes');
  const avisoNoSino = page
    .locator('[data-teste="lista-de-notificacoes"] button')
    .filter({ hasText: 'Vencimento próximo: Reciclagem de teste' })
    .first();
  await expect(avisoNoSino).toBeVisible();
  await avisoNoSino.click();
  await expect(page).toHaveURL(/\/app\/rh\/vencimentos\/\d+$/);
  await expect(page.getByRole('form', { name: 'Editar Vencimento' }).getByLabel('Título')).toHaveValue(
    'Reciclagem de teste',
  );
  vigia.conferir();
  await page.context().close();
});
