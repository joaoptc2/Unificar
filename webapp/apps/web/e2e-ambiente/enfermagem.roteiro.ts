/**
 * Busca Fonada da CCIH — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-enfermagem.md, os mesmos códigos ENF-01 a ENF-32 de
 * docs/roteiro-de-testes/enfermagem.md), executado PASSO A PASSO no ambiente
 * de testes: as contas teste.enfermagem, teste.ccih e teste.rh e os pacientes
 * fictícios do `scripts/ambiente-testes.php`, num banco recém-zerado. Os
 * casos rodam na ordem do roteiro e mudam os dados como os testadores
 * mudariam (o ENF-08 depende do ENF-07, o ENF-25 conta os encerrados do
 * ENF-15 e do ENF-16...). Só HTTP: nenhuma leitura direta do banco, para o
 * mesmo arquivo servir no VPS de testes.
 *
 * Onde o roteiro diz "se de algum jeito a data chegar ao sistema", o caso
 * confere a barreira do navegador e depois envia pela API, com a sessão da
 * página, para conferir a mensagem do servidor e que nada foi gravado.
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele).
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
type Conta = 'teste.enfermagem' | 'teste.ccih' | 'teste.rh';

// ---------------------------------------------------------------------------
// Datas (São Paulo, como o app)
// ---------------------------------------------------------------------------

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function somarDias(iso: string, n: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}
const dia = (n: number) => somarDias(hoje(), n);
const br = (iso: string) => iso.split('-').reverse().join('/');
const ANO_MAXIMO = Number(hoje().slice(0, 4)) + 1;
const PAC = (n: number) => `Paciente Fictício ${String(n).padStart(2, '0')}`;
const MEDICO = 'Dr. Médico Fictício A';

// ---------------------------------------------------------------------------
// Gestos
// ---------------------------------------------------------------------------

async function entrar(page: Page, conta: Conta): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(conta);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
}

async function abrir(browser: Browser, conta: Conta, largura?: number): Promise<Page> {
  const contexto = await browser.newContext(
    largura ? { viewport: { width: largura, height: 844 }, isMobile: true, hasTouch: true } : {},
  );
  const page = await contexto.newPage();
  await entrar(page, conta);
  return page;
}

const aviso = (page: Page, texto: string | RegExp): Locator =>
  page.locator('.portal-avisos .alert').filter({ hasText: texto });
const secao = (page: Page, titulo: string): Locator =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: titulo, exact: true }) });
const selos = (page: Page): Locator => page.locator('.card-body .d-flex .badge');
const menu = (page: Page): Locator => page.getByRole('complementary', { name: 'Menu: Enfermagem' });

async function irPara(
  page: Page,
  item: 'Painel' | 'Pacientes' | 'Relatório' | 'Roteiro' | 'Importar' | 'Listas',
) {
  await menu(page).getByRole('link', { name: item, exact: true }).click();
}

/** "Em Pacientes, clique no paciente": pela busca, como faria quem tem a lista cheia. */
async function abrirFicha(page: Page, paciente: string): Promise<void> {
  await page.goto('/app/enfermagem/pacientes');
  await page.getByLabel('Buscar').fill(paciente);
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await page.getByRole('link', { name: paciente, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: paciente })).toBeVisible();
}

async function totalDaLista(page: Page): Promise<number> {
  const titulo = page.getByRole('heading', { level: 1, name: /Pacientes \(\d+\)/ });
  await expect(titulo).toBeVisible();
  await expect(page.locator('.enf-atualizando, [aria-busy="true"]')).toHaveCount(0);
  return Number(/\((\d+)\)/.exec((await titulo.textContent()) ?? '')![1]);
}

async function nomesDaLista(page: Page): Promise<string[]> {
  await totalDaLista(page);
  return (await page.locator('tbody tr td:first-child a').allInnerTexts()).map((t) => t.trim()).sort();
}

async function cartao(page: Page, titulo: string): Promise<number> {
  const c = page.getByRole('link', { name: new RegExp(`^${titulo.replace(/[()]/g, '\\$&')}: \\d+$`) });
  return Number(((await c.getAttribute('aria-label')) ?? '').split(': ')[1]);
}

async function cadastrar(
  page: Page,
  c: { paciente: string; data: string; protese?: boolean; procedimento?: string; celular?: string },
): Promise<void> {
  await page.goto('/app/enfermagem/cirurgias/nova');
  await page.getByLabel('Data da cirurgia *').fill(c.data);
  await page.getByLabel('Paciente *').fill(c.paciente);
  await page.getByLabel('Médico *').fill(MEDICO);
  if (c.celular) await page.getByLabel('Celular (com DDD)').fill(c.celular);
  await page.getByLabel('Procedimento *').selectOption(c.procedimento ?? 'ABDOMINOPLASTIA');
  const protese = page.getByRole('switch', { name: /prótese\/implante/ });
  if (c.protese) await protese.check();
  else await protese.uncheck();
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Cirurgia cadastrada.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: c.paciente })).toBeVisible();
}

async function registrarTentativa(page: Page, resultado: string, observacao?: string): Promise<void> {
  const t = secao(page, 'Tentativas');
  await t.getByLabel('Resultado').selectOption({ label: resultado });
  if (observacao) await t.getByLabel('Observação (opcional)').fill(observacao);
  await t.getByRole('button', { name: 'Registrar tentativa' }).click();
}

/** As 7 perguntas: "Sim" nas indicadas, "Não"/"NÃO" nas outras. */
async function responder(q: Locator, sim: string[] = []): Promise<void> {
  for (const rotulo of [
    '1. Febre ≥ 37,8 °C',
    '2. Vermelhidão/calor/inchaço',
    '3. Dor piorando',
    '5. Ferida abriu',
    '6. Usou antibiótico',
  ])
    await q.getByLabel(rotulo).selectOption({ label: sim.includes(rotulo) ? 'Sim' : 'Não' });
  await q.getByLabel('4. Secreção (líquido)').selectOption({ label: 'NÃO' });
  await q.getByLabel('7. Voltou ao médico').selectOption({ label: 'NÃO' });
}

async function invalido(campo: Locator): Promise<boolean> {
  return campo.evaluate((e) => !(e as HTMLInputElement | HTMLSelectElement).validity.valid);
}

/** A API com a sessão e o token CSRF da página — "se a data chegar ao sistema". */
async function api(
  page: Page,
  metodo: 'GET' | 'POST' | 'PUT',
  caminho: string,
  corpo?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const { csrf } = (await (await page.request.get('/app/api/auth/me')).json()) as { csrf: string };
  const r = await page.request.fetch(`/app/api${caminho}`, {
    method: metodo,
    headers: { 'x-csrf-token': csrf, origin: new URL(page.url()).origin },
    ...(corpo === undefined ? {} : { data: corpo }),
  });
  return { status: r.status(), json: ((await r.json().catch(() => ({}))) ?? {}) as Record<string, unknown> };
}

const idDaFicha = (page: Page): string => /\/cirurgias\/(\d+)/.exec(page.url())![1]!;

async function ficha(page: Page): Promise<{ cirurgia: Record<string, unknown>; tentativas: unknown[] }> {
  const r = await api(page, 'GET', `/enfermagem/cirurgias/${idDaFicha(page)}`);
  return r.json as never;
}

async function linhaDoRelatorio(page: Page, rotulo: string): Promise<[string, string]> {
  const linha = page.locator('[data-teste="tabela-indicadores"] tr').filter({ hasText: rotulo }).first();
  const tds = linha.locator('td');
  return [(await tds.nth(1).innerText()).trim(), (await tds.nth(2).innerText()).trim()];
}

// ---------------------------------------------------------------------------
// Perfil operador (teste.enfermagem): uso do dia a dia
// ---------------------------------------------------------------------------

test('ENF-01 · Painel da Busca Fonada', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await page.locator('.portal-module-card').filter({ hasText: 'Enfermagem' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Painel — Busca Fonada' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nova cirurgia' })).toBeVisible();
  expect(await cartao(page, 'Ligar (30 dias)')).toBe(0);
  expect(await cartao(page, 'Em andamento')).toBe(1);
  expect(await cartao(page, 'Aguardando 30 dias')).toBe(1);
  expect(await cartao(page, 'Avisar CCIH')).toBe(3);
  expect(await cartao(page, 'Retornos vencidos')).toBe(0);
  expect(await cartao(page, 'Não localizados')).toBe(0);
  const fila = secao(page, 'Ligações do dia (30 dias)');
  await expect(fila.getByRole('link', { name: PAC(6) })).toBeVisible();
  await expect(fila.getByRole('listitem').filter({ hasText: PAC(6) })).toContainText('Em andamento');
  const vermelhos = secao(page, 'Avisar CCIH');
  for (const n of [3, 4, 5]) await expect(vermelhos.getByRole('link', { name: PAC(n) })).toBeVisible();
  await expect(secao(page, 'Retornos 60/90 vencidos')).toBeVisible();
  await expect(menu(page).getByRole('link')).toHaveText(['Painel', 'Pacientes', 'Relatório', 'Roteiro']);
});

test('ENF-02 · Lista de pacientes e filtros', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await page.goto('/app/enfermagem');
  await irPara(page, 'Pacientes');
  expect(await totalDaLista(page)).toBe(7);
  await expect(page.locator('thead th')).toHaveText([
    'Paciente',
    'Cirurgia',
    'Procedimento',
    'Status',
    'Alerta',
  ]);
  await page.getByLabel('Alerta').selectOption({ label: 'Avisar CCIH' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  const passo2 = await nomesDaLista(page);
  expect(passo2).toEqual([PAC(3), PAC(4), PAC(5)]);
  await page.getByRole('link', { name: 'Limpar' }).click();
  await page.getByLabel('Prótese').selectOption({ label: 'Com prótese' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  expect(await nomesDaLista(page)).toEqual([PAC(4), PAC(7)]);
  await page.getByRole('link', { name: 'Limpar' }).click();
  await page.getByLabel('Buscar').fill('Fictício 06');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  expect(await nomesDaLista(page)).toEqual([PAC(6)]);
  // XE3: a busca não vai para a URL.
  expect(decodeURIComponent(page.url())).not.toContain('Fictício');
  await irPara(page, 'Painel');
  await page.getByRole('link', { name: /^Avisar CCIH: \d+$/ }).click();
  expect(await nomesDaLista(page)).toEqual(passo2);
});

test('ENF-03 · Ficha do paciente', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(6));
  await expect(page.getByRole('link', { name: 'Editar' })).toBeVisible();
  await expect(selos(page).nth(0)).toHaveText('Em andamento');
  const id = page.locator('dl');
  await expect(id.getByRole('link', { name: '(00) 90000-0506' })).toHaveAttribute(
    'href',
    'tel:(00) 90000-0506',
  );
  await expect(id).toContainText(`Cirurgia${br(dia(-31))}`);
  await expect(id).toContainText(`Ligar a partir de${br(dia(-1))}`);
  const t = secao(page, 'Tentativas');
  await expect(t.locator('[data-teste="tentativas"] li')).toHaveCount(1);
  await expect(t.locator('[data-teste="tentativas"]')).toContainText('D30');
  await expect(t).toContainText(
    'Não conseguiu falar? Registre a tentativa. Se falou, use o questionário ao lado.',
  );
  const q = secao(page, 'Questionário de 30 dias');
  for (const p of ['1. Febre ≥ 37,8 °C', '4. Secreção (líquido)', '7. Voltou ao médico'])
    await expect(q.getByLabel(p)).toBeVisible();
  const ccih = secao(page, 'Avaliação da CCIH');
  await expect(ccih.getByLabel('Classificação (ANVISA)')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Excluir cirurgia' })).toBeVisible();
  await expect(page).toHaveTitle(/^Ficha da cirurgia/);
});

test('ENF-04 · Cadastrar cirurgia', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await page.goto('/app/enfermagem');
  await page.getByRole('link', { name: 'Nova cirurgia' }).click();
  await page.getByLabel('Data da cirurgia *').fill(hoje());
  await page.getByLabel('Paciente *').fill(PAC(90));
  await page.getByLabel('Médico *').fill(MEDICO);
  await page.getByLabel('Celular (com DDD)').fill('00900000090');
  await page.getByLabel('Procedimento *').selectOption('RECONSTRUÇÃO MAMÁRIA');
  await page.getByRole('switch', { name: /prótese\/implante/ }).check();
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(aviso(page, 'Cirurgia cadastrada. Registre as ligações quando chegar o prazo.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: PAC(90) })).toBeVisible();
  await expect(page.getByText('Prótese · 90 dias')).toBeVisible();
  await expect(secao(page, 'Retorno de 60 dias')).toBeVisible();
  await expect(secao(page, 'Retorno de 90 dias')).toBeVisible();

  // Passo 3: sem paciente e sem procedimento — o navegador pede os campos.
  await page.goto('/app/enfermagem/cirurgias/nova');
  await page.getByLabel('Data da cirurgia *').fill(hoje());
  await page.getByLabel('Médico *').fill(MEDICO);
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page).toHaveURL(/\/cirurgias\/nova$/);
  expect(await invalido(page.getByLabel('Paciente *'))).toBe(true);
  expect(await invalido(page.getByLabel('Procedimento *'))).toBe(true);
  // Forçado pela API: as duas mensagens do servidor.
  const r = await api(page, 'POST', '/enfermagem/cirurgias', {
    dataCirurgia: hoje(),
    paciente: '',
    medico: MEDICO,
    procedimento: '',
  });
  expect(r.status).toBe(422);
  expect(String(r.json.mensagem)).toContain('Informe o nome do paciente.');
  expect(String(r.json.mensagem)).toContain('Escolha o procedimento.');
});

test('ENF-05 · Datas impossíveis no cadastro da cirurgia', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await page.goto('/app/enfermagem/cirurgias/nova');
  const data = page.getByLabel('Data da cirurgia *');
  await expect(data).toHaveAttribute('min', '2000-01-01');
  await expect(data).toHaveAttribute('max', `${ANO_MAXIMO}-12-31`);
  await page.getByLabel('Paciente *').fill(PAC(89));
  await page.getByLabel('Médico *').fill(MEDICO);
  await page.getByLabel('Procedimento *').selectOption('ABDOMINOPLASTIA');
  for (const valor of ['0026-12-07', '2030-01-01', '1999-01-01']) {
    await data.fill(valor);
    await page.getByRole('button', { name: 'Cadastrar' }).click();
    await expect(page).toHaveURL(/\/cirurgias\/nova$/);
    expect(await invalido(data), valor).toBe(true);
  }
  for (const valor of ['2030-01-01', '1999-01-01', '0026-12-07']) {
    const r = await api(page, 'POST', '/enfermagem/cirurgias', {
      dataCirurgia: valor,
      paciente: PAC(89),
      medico: MEDICO,
      procedimento: 'ABDOMINOPLASTIA',
    });
    expect(r.status, valor).toBe(422);
    expect(String(r.json.mensagem)).toContain('Data da cirurgia inválida (');
    expect(String(r.json.mensagem)).toContain(
      `confira o dia, o mês e o ano com 4 dígitos (de 2000 a ${ANO_MAXIMO}).`,
    );
  }
  const lista = await api(page, 'POST', '/enfermagem/cirurgias/consulta', {
    busca: PAC(89),
    todasAsDatas: true,
  });
  expect((lista.json.paginacao as { total: number }).total).toBe(0);
});

test('ENF-06 · Editar cirurgia', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(90));
  await page.getByRole('link', { name: 'Editar' }).click();
  await page.getByLabel('Celular (com DDD)').fill('00900000091');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Cirurgia atualizada.')).toBeVisible();
  await expect(page.locator('dl').getByRole('link', { name: '00900000091' })).toBeVisible();
});

test('ENF-07 · Registrar tentativa sem sucesso', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(6));
  const t = secao(page, 'Tentativas');
  await expect(t.getByLabel('Data', { exact: true })).toHaveValue(hoje());
  await registrarTentativa(page, 'CAIXA POSTAL', 'Teste de tentativa');
  await expect(aviso(page, /^\s*Tentativa registrada\.\s*$/)).toBeVisible();
  await expect(t.locator('[data-teste="tentativas"] li')).toHaveCount(2);
  await expect(selos(page).nth(0)).toHaveText('Em andamento');
});

test('ENF-08 · Três tentativas sem sucesso: não localizado', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(6));
  await registrarTentativa(page, 'NÃO ATENDEU');
  await expect(aviso(page, 'Tentativa registrada.')).toBeVisible();
  await expect(selos(page).nth(0)).toHaveText('Não localizado');
  await irPara(page, 'Painel');
  await expect(page.getByRole('heading', { level: 1, name: 'Painel — Busca Fonada' })).toBeVisible();
  expect(await cartao(page, 'Não localizados')).toBe(1);
  expect(await cartao(page, 'Em andamento')).toBe(0);
});

test('ENF-09 · Tentativa não aceita "Atendeu" nem "WhatsApp"', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(90));
  const opcoes = await secao(page, 'Tentativas').getByLabel('Resultado').locator('option').allInnerTexts();
  expect(opcoes).toEqual([
    'NÃO ATENDEU',
    'CAIXA POSTAL',
    'NÚMERO INCORRETO',
    'PACIENTE DESLIGOU',
    'PACIENTE RECUSOU',
    'PACIENTE DUPLICADO',
    'PACIENTE FALECEU',
  ]);
  for (const resultado of ['atendeu', 'whatsapp']) {
    const r = await api(page, 'POST', `/enfermagem/cirurgias/${idDaFicha(page)}/tentativas`, {
      data: hoje(),
      resultado,
    });
    expect(r.status).toBe(422);
    expect(r.json.mensagem).toBe(
      'Conseguiu falar com o paciente? Preencha o questionário de 30 dias ao lado.',
    );
  }
  expect((await ficha(page)).tentativas).toHaveLength(0);
});

test('ENF-10 · Questionário de 30 dias completo', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await cadastrar(page, { paciente: PAC(91), data: dia(-40) });
  const q = secao(page, 'Questionário de 30 dias');
  await expect(q.getByLabel('Data do contato')).toHaveValue(hoje());
  await q.getByLabel('Como falou').selectOption({ label: 'Atendeu (telefone)' });
  await responder(q);
  await q.getByRole('button', { name: 'Salvar questionário' }).click();
  await expect(aviso(page, 'Questionário de 30 dias registrado. Confira o alerta.')).toBeVisible();
  await expect(selos(page).nth(0)).toHaveText('Contato realizado');
  await expect(selos(page).nth(1)).toHaveText('Sem queixas');
  await expect(secao(page, 'Questionário de 30 dias').getByText(`Contato em ${br(hoje())}`)).toBeVisible();
});

test('ENF-11 · Questionário com pergunta sem resposta', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(1));
  const q = secao(page, 'Questionário de 30 dias');
  await q.getByLabel('1. Febre ≥ 37,8 °C').selectOption({ label: 'Sim' });
  await q.getByRole('button', { name: 'Salvar questionário' }).click();
  expect(await invalido(q.getByLabel('2. Vermelhidão/calor/inchaço'))).toBe(true);
  const r = await api(page, 'PUT', `/enfermagem/cirurgias/${idDaFicha(page)}/questionario`, {
    contatoData: hoje(),
    contatoResultado: 'atendeu',
    febre: '1',
  });
  expect(r.status).toBe(422);
  expect(r.json.mensagem).toBe(
    'Responda as 7 perguntas do questionário antes de salvar. Se a ligação caiu, registre uma tentativa (PACIENTE DESLIGOU).',
  );
  expect((await ficha(page)).cirurgia.contatoData).toBeNull();
});

test('ENF-12 · Sinais no questionário viram AVISAR CCIH', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await cadastrar(page, { paciente: PAC(92), data: dia(-35) });
  const q = () => secao(page, 'Questionário de 30 dias');
  await responder(q(), ['2. Vermelhidão/calor/inchaço']);
  await q().getByRole('button', { name: 'Salvar questionário' }).click();
  await expect(aviso(page, 'Questionário de 30 dias registrado. Confira o alerta.')).toBeVisible();
  await expect(selos(page).nth(1)).toHaveText('Observar');
  await q().getByLabel('3. Dor piorando').selectOption({ label: 'Sim' });
  await q().getByRole('button', { name: 'Salvar questionário' }).click();
  await expect(selos(page).nth(1)).toHaveText('AVISAR CCIH');
  await irPara(page, 'Painel');
  await expect(secao(page, 'Avisar CCIH').getByRole('link', { name: PAC(92) })).toBeVisible();
});

test('ENF-13 · Questionário antes do 30º dia não encerra a vigilância', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(1));
  const q = secao(page, 'Questionário de 30 dias');
  await expect(q.getByLabel('Data do contato')).toHaveValue(hoje());
  await responder(q);
  await q.getByRole('button', { name: 'Salvar questionário' }).click();
  const marco = br(dia(20));
  await expect(
    aviso(
      page,
      `Questionário registrado ANTES do 30º dia: o alerta já vale, mas a vigilância de 30 dias continua — ligue de novo a partir de ${marco}.`,
    ),
  ).toBeVisible();
  await expect(page.locator('dl')).toContainText(`Ligar a partir de${marco}`);
  await expect(selos(page).nth(0)).toHaveText('Aguardando 30 dias');
  await expect(secao(page, 'Questionário de 30 dias')).toContainText(
    `Contato antecipado em ${br(hoje())} — ligar de novo a partir de ${marco}`,
  );
});

test('ENF-14 · Questionário antes do 30º dia depois de o contato já ter sido feito', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(2));
  const q = secao(page, 'Questionário de 30 dias');
  await q.getByLabel('Data do contato').fill(dia(-25));
  await q.getByLabel('1. Febre ≥ 37,8 °C').selectOption({ label: 'Sim' });
  await q.getByRole('button', { name: 'Salvar questionário' }).click();
  await expect(
    aviso(
      page,
      `O contato de 30 dias já foi realizado em ${br(dia(-4))}. Um questionário com data antes do 30º dia (${br(dia(-5))}) não substitui esse contato; para corrigir as respostas, use a data do contato realizado.`,
    ),
  ).toBeVisible();
  const f = await ficha(page);
  expect(f.cirurgia.contatoData).toBe(dia(-4));
  expect(Number(f.cirurgia.febre)).toBe(0);
});

test('ENF-15 · Óbito relatado na ligação', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(1));
  await registrarTentativa(page, 'PACIENTE FALECEU');
  const a = aviso(
    page,
    'Tentativa registrada: PACIENTE FALECEU. AVISAR CCIH no mesmo dia. A vigilância deste paciente foi encerrada.',
  );
  await expect(a).toBeVisible();
  await expect(a).toHaveClass(/alert-warning/);
  await expect(selos(page).nth(0)).toHaveText('Encerrado');
  await expect(selos(page).nth(1)).toHaveText('AVISAR CCIH');
  await irPara(page, 'Painel');
  await expect(secao(page, 'Avisar CCIH').getByRole('link', { name: PAC(1) })).toBeVisible();
  await expect(secao(page, 'Ligações do dia (30 dias)').getByRole('link', { name: PAC(1) })).toHaveCount(0);
});

test('ENF-16 · Paciente recusou ou cadastro duplicado', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await cadastrar(page, { paciente: PAC(93), data: dia(-31) });
  await registrarTentativa(page, 'PACIENTE RECUSOU');
  await expect(
    aviso(
      page,
      'Tentativa registrada. A vigilância deste paciente foi encerrada (PACIENTE RECUSOU): não é preciso ligar de novo.',
    ),
  ).toBeVisible();
  await expect(selos(page).nth(0)).toHaveText('Encerrado');
  await expect(selos(page).nth(1)).not.toHaveText('AVISAR CCIH');
});

test('ENF-17 · Data da ligação fora do período', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(2));
  await expect(page.getByRole('button', { name: 'Registrar tentativa' })).toHaveCount(0);
  const q = secao(page, 'Questionário de 30 dias');
  const data = q.getByLabel('Data do contato');
  await expect(data).toHaveAttribute('min', dia(-35));
  await expect(data).toHaveAttribute('max', hoje());
  await responder(q);
  for (const valor of [dia(-36), dia(1), '0026-12-07']) {
    await data.fill(valor);
    await q.getByRole('button', { name: 'Salvar questionário' }).click();
    expect(await invalido(data), valor).toBe(true);
  }
  const antes = await ficha(page);
  const id = idDaFicha(page);
  const fora = await api(page, 'PUT', `/enfermagem/cirurgias/${id}/questionario`, {
    contatoData: dia(-36),
    contatoResultado: 'atendeu',
    febre: '0',
    vermelhidao: '0',
    dor: '0',
    secrecao: 'nao',
    feridaAbriu: '0',
    antibiotico: '0',
    retornoMedico: 'nao',
  });
  expect(fora.status).toBe(422);
  expect(String(fora.json.mensagem)).toContain('Data do contato fora do período (');
  expect(String(fora.json.mensagem)).toContain(
    `precisa estar entre a data da cirurgia (${br(dia(-35))}) e hoje.`,
  );
  const curto = await api(page, 'PUT', `/enfermagem/cirurgias/${id}/questionario`, {
    contatoData: '26-12-07',
    contatoResultado: 'atendeu',
    febre: '0',
    vermelhidao: '0',
    dor: '0',
    secrecao: 'nao',
    feridaAbriu: '0',
    antibiotico: '0',
    retornoMedico: 'nao',
  });
  expect(curto.status).toBe(422);
  expect(String(curto.json.mensagem)).toBe(
    `Data do contato inválida (26-12-07). Confira o dia, o mês e o ano com 4 dígitos (de 2000 a ${ANO_MAXIMO}).`,
  );
  expect((await ficha(page)).cirurgia).toEqual(antes.cirurgia);
});

test('ENF-18 · Ligação para cirurgia marcada no futuro', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await cadastrar(page, { paciente: PAC(94), data: dia(10) });
  const t = secao(page, 'Tentativas');
  await t.getByLabel('Resultado').selectOption({ label: 'NÃO ATENDEU' });
  await t.getByRole('button', { name: 'Registrar tentativa' }).click();
  expect(await invalido(t.getByLabel('Data', { exact: true }))).toBe(true);
  const r = await api(page, 'POST', `/enfermagem/cirurgias/${idDaFicha(page)}/tentativas`, {
    resultado: 'nao_atendeu',
  });
  expect(r.status).toBe(422);
  expect(r.json.mensagem).toBe(
    `A cirurgia está marcada para ${br(dia(10))}: ainda não há ligação a registrar. Se a data da cirurgia estiver errada, corrija em Editar.`,
  );
  expect((await ficha(page)).tentativas).toHaveLength(0);
});

// ---------------------------------------------------------------------------
// Retornos de 60 e 90 dias
// ---------------------------------------------------------------------------

test('ENF-19 · Sinais no retorno de 60 dias viram AVISAR CCIH', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(4));
  await expect(selos(page).nth(1)).toHaveText('AVISAR CCIH');
  const r60 = secao(page, 'Retorno de 60 dias');
  await expect(r60.locator('.card-header .badge')).toHaveText('Realizado');
  await expect(r60.getByLabel('Sinais de infecção relatados?')).toHaveValue('1');
  await irPara(page, 'Relatório');
  expect((await linhaDoRelatorio(page, '60 dias — sinais de infecção relatados'))[1]).toBe('1');
});

test('ENF-20 · Retorno de 60/90 dias sem conseguir falar', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(4));
  const r90 = () => secao(page, 'Retorno de 90 dias');
  await expect(r90().locator('.card-header .badge')).toHaveText('Aguardando');
  const antes = (await ficha(page)).tentativas.length;
  await r90().getByLabel('Resultado').selectOption({ label: 'NÃO ATENDEU' });
  await r90().getByRole('button', { name: 'Salvar retorno de 90 dias' }).click();
  await expect(aviso(page, 'Tentativa registrada; o retorno de 90 dias continua pendente.')).toBeVisible();
  await expect(r90().locator('.card-header .badge')).not.toHaveText('Realizado');
  expect((await ficha(page)).tentativas.length).toBe(antes + 1);
});

test('ENF-21 · Retorno de 90 dias registrado antes do 90º dia', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(4));
  const r90 = secao(page, 'Retorno de 90 dias');
  const marco = br(dia(25));
  await expect(r90).toContainText(`Ligar a partir de ${marco}`);
  await r90.getByLabel('Resultado').selectOption({ label: 'ATENDEU' });
  await r90.getByLabel('Sinais de infecção relatados?').selectOption({ label: 'Não' });
  await r90.getByRole('button', { name: 'Salvar retorno de 90 dias' }).click();
  await expect(
    aviso(
      page,
      `Retorno de 90 dias registrado ANTES do 90º dia: continua pendente — ligue de novo a partir de ${marco}.`,
    ),
  ).toBeVisible();
});

test('ENF-22 · Cirurgia sem prótese não tem retornos', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(2));
  await expect(secao(page, 'Retorno de 60 dias')).toHaveCount(0);
  await expect(secao(page, 'Retorno de 90 dias')).toHaveCount(0);
  const r = await api(page, 'PUT', `/enfermagem/cirurgias/${idDaFicha(page)}/retornos/60`, {
    data: hoje(),
    resultado: 'atendeu',
    sinais: '0',
  });
  expect(r.status).toBe(422);
  expect(r.json.mensagem).toBe(
    'Cirurgia sem prótese: não há retorno de 60 dias (a vigilância é de 30 dias). Se a cirurgia tem prótese, corrija em Editar.',
  );
  await abrirFicha(page, PAC(7));
  await expect(secao(page, 'Retorno de 60 dias').locator('.card-header .badge')).toHaveText('Realizado');
  await expect(secao(page, 'Retorno de 90 dias').locator('.card-header .badge')).toHaveText('Realizado');
});

// ---------------------------------------------------------------------------
// Perfil CCIH (teste.ccih)
// ---------------------------------------------------------------------------

test('ENF-23 · Avaliação da CCIH', async ({ page }) => {
  await entrar(page, 'teste.ccih');
  await page.goto('/app/enfermagem/relatorio');
  const antes = Number((await linhaDoRelatorio(page, 'Em investigação'))[1]);
  await abrirFicha(page, PAC(3));
  const ccih = secao(page, 'Avaliação da CCIH');
  await ccih.getByLabel('Classificação (ANVISA)').selectOption({ label: 'EM INVESTIGAÇÃO' });
  await ccih.getByLabel('Data do diagnóstico').fill(hoje());
  await ccih.getByLabel('Notificado?').selectOption({ label: 'NÃO SE APLICA' });
  await ccih.getByLabel('Responsável na CCIH').fill('Teste CCIH (fictício)');
  await ccih.getByRole('button', { name: 'Salvar avaliação' }).click();
  await expect(aviso(page, 'Avaliação da CCIH salva.')).toBeVisible();
  await page.reload();
  await expect(secao(page, 'Avaliação da CCIH').getByLabel('Classificação (ANVISA)')).toHaveValue(
    'em_investigacao',
  );
  await irPara(page, 'Relatório');
  expect(Number((await linhaDoRelatorio(page, 'Em investigação'))[1])).toBe(antes + 1);
});

test('ENF-27 · Importar cirurgias de planilha', async ({ page }) => {
  await entrar(page, 'teste.ccih');
  await page.goto('/app/enfermagem');
  await irPara(page, 'Importar');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar modelo' }).click();
  const modelo = Buffer.concat(await (await (await download).createReadStream()).toArray()).toString('utf8');
  const cabecalho = modelo.replace(/^\uFEFF/, '').split(/\r?\n/)[0]!;
  const d = br(dia(-15));
  const csv = Buffer.from(
    `\uFEFF${cabecalho}\r\n` +
      `${d},${MEDICO},Paciente Fictício 95,00900000095,,ABDOMINOPLASTIA,NAO\r\n` +
      `30/02/2026,${MEDICO},Paciente Fictício 96,,,ABDOMINOPLASTIA,NAO\r\n` +
      `01/12/2062,${MEDICO},Paciente Fictício 97,,,ABDOMINOPLASTIA,NAO\r\n`,
    'utf8',
  );
  const arquivo = { name: 'planilha.csv', mimeType: 'text/csv', buffer: csv };
  await page.getByLabel('Arquivo (.csv, até 5 MB)').setInputFiles(arquivo);
  await page.getByRole('button', { name: 'Importar' }).click();
  await expect(aviso(page, 'Importação concluída: 1 cadastrada(s), 2 pulada(s).')).toBeVisible();
  const resultado = page.locator('[data-teste="resultado-importacao"]');
  await expect(resultado).toContainText(
    `Linha 3: data da cirurgia inválida (30/02/2026) — use dd/mm/aaaa, com ano de 2000 a ${ANO_MAXIMO}.`,
  );
  await expect(resultado).toContainText(
    `Linha 4: data da cirurgia inválida (01/12/2062) — use dd/mm/aaaa, com ano de 2000 a ${ANO_MAXIMO}.`,
  );
  await page.getByLabel('Arquivo (.csv, até 5 MB)').setInputFiles(arquivo);
  await page.getByRole('button', { name: 'Importar' }).click();
  await expect(aviso(page, 'Importação concluída: 0 cadastrada(s), 3 pulada(s).')).toBeVisible();
});

test('ENF-28 · Listas de procedimentos e médicos', async ({ page }) => {
  await entrar(page, 'teste.ccih');
  await page.goto('/app/enfermagem');
  await irPara(page, 'Listas');
  const procs = secao(page, 'Procedimentos');
  await procs.getByLabel('Novo procedimento').fill('PROCEDIMENTO DE TESTE');
  await procs.getByRole('switch', { name: 'Prótese (90d)' }).check();
  await procs.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, 'Procedimento salvo.')).toBeVisible();
  await expect(procs.locator('tr').filter({ hasText: 'PROCEDIMENTO DE TESTE' }).locator('.badge')).toHaveText(
    ['90d'],
  );
  await expect(procs.locator('tr').filter({ hasText: 'RECONSTRUÇÃO MAMÁRIA' }).locator('.badge')).toHaveText([
    '90d',
  ]);
  const meds = secao(page, 'Médicos');
  await meds.getByLabel('Novo médico').fill('Dr. Médico Fictício Z');
  await meds.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, 'Médico salvo.')).toBeVisible();
  await page.goto('/app/enfermagem/cirurgias/nova');
  await expect(
    page.getByLabel('Procedimento *').locator('option', { hasText: 'PROCEDIMENTO DE TESTE' }),
  ).toHaveCount(1);
  const sugestoes = await page
    .locator('datalist option')
    .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(sugestoes).toContain('Dr. Médico Fictício Z');
});

// ---------------------------------------------------------------------------
// Relatório, roteiro e exclusão
// ---------------------------------------------------------------------------

test('ENF-24 · Operador não preenche a avaliação da CCIH', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await abrirFicha(page, PAC(3));
  const ccih = secao(page, 'Avaliação da CCIH');
  await expect(ccih).toContainText('Preenchida apenas pela enfermeira ou médico da CCIH.');
  for (const campo of ['Classificação (ANVISA)', 'Data do diagnóstico', 'Notificado?', 'Responsável na CCIH'])
    await expect(ccih.getByLabel(campo)).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Salvar avaliação' })).toHaveCount(0);
});

test('ENF-25 · Relatório de indicadores e impressão', async ({ page, context }) => {
  await context.addInitScript(() => {
    window.print = () => {
      (window as unknown as { __impressoes: number }).__impressoes =
        ((window as unknown as { __impressoes?: number }).__impressoes ?? 0) + 1;
    };
  });
  await entrar(page, 'teste.enfermagem');
  await page.goto('/app/enfermagem');
  await irPara(page, 'Relatório');
  await expect(page.getByRole('heading', { level: 1, name: 'Relatório de indicadores' })).toBeVisible();
  const passado = dia(-Number(hoje().slice(8, 10)));
  await page.getByLabel('Mês', { exact: true }).selectOption(String(Number(passado.slice(5, 7))));
  await page.getByLabel('Ano', { exact: true }).fill(passado.slice(0, 4));
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await expect(page.getByText('(pela data da cirurgia)')).toBeVisible();
  const tabela = page.locator('[data-teste="tabela-indicadores"]');
  await expect(tabela.locator('thead')).toContainText('Mês');
  await expect(tabela.locator('thead')).toContainText('Acumulado');
  await expect(tabela.locator('tr.table-secondary')).toHaveText([
    /1\. CIRURGIAS/,
    /2\./,
    /3\./,
    /4\./,
    /5\. ALERTAS/,
    /6\. RETORNOS 60 \/ 90 DIAS/,
    /7\. CLASSIFICAÇÃO FINAL DA CCIH \(ANVISA\)/,
  ]);
  // Encerrados: o Paciente 01 (ENF-15) e o 93 (ENF-16), no acumulado.
  expect((await linhaDoRelatorio(page, 'Encerrado (faleceu / recusou / duplicado)'))[1]).toBe('2');
  await page.getByRole('button', { name: 'Imprimir' }).click();
  expect(await page.evaluate(() => (window as unknown as { __impressoes?: number }).__impressoes ?? 0)).toBe(
    1,
  );
  await page.emulateMedia({ media: 'print' });
  await expect(menu(page)).toBeHidden();
  await expect(tabela).toBeVisible();
});

test('ENF-26 · Roteiro da ligação', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await page.goto('/app/enfermagem');
  await irPara(page, 'Roteiro');
  await expect(page.getByRole('heading', { level: 1, name: 'Roteiro da ligação' })).toBeVisible();
  for (const t of [
    'Apresentação',
    'Perguntas (faça TODAS, na ordem)',
    'Encerramento',
    'O que fazer depois da ligação',
  ])
    await expect(page.getByRole('heading', { name: t })).toBeVisible();
  for (const t of ['AVISAR CCIH', 'OBSERVAR', 'SEM QUEIXAS'])
    await expect(page.getByText(t, { exact: false }).first()).toBeVisible();
});

test('ENF-29 · Excluir cirurgia (cadastro repetido)', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  await page.goto('/app/enfermagem/relatorio');
  const antes = Number((await linhaDoRelatorio(page, 'Cirurgias cadastradas'))[1]);
  await abrirFicha(page, PAC(93));
  await page.getByRole('button', { name: 'Excluir cirurgia' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Excluir cirurgia' });
  await expect(dialogo).toContainText(
    'Excluir esta cirurgia e todo o histórico de ligações? Não dá para desfazer.',
  );
  await dialogo.getByLabel('Para excluir, digite EXCLUIR.').fill('EXCLUIR');
  await dialogo.getByRole('button', { name: 'Excluir cirurgia' }).click();
  await expect(aviso(page, 'Cirurgia excluída.')).toBeVisible();
  await page.getByLabel('Buscar').fill(PAC(93));
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.getByText('Nenhuma cirurgia encontrada com esses filtros.')).toBeVisible();
  await irPara(page, 'Relatório');
  expect(Number((await linhaDoRelatorio(page, 'Cirurgias cadastradas'))[1])).toBe(antes - 1);
});

// ---------------------------------------------------------------------------
// O que não deve acontecer
// ---------------------------------------------------------------------------

test('ENF-30 · Não deve acontecer: operador abre Importar e Listas pela URL', async ({ page }) => {
  await entrar(page, 'teste.enfermagem');
  for (const tela of ['/app/enfermagem/importar', '/app/enfermagem/listas']) {
    await page.goto(tela);
    await expect(page.getByRole('heading', { name: 'Acesso negado' }), tela).toBeVisible();
    await expect(page.getByLabel('Arquivo (.csv, até 5 MB)')).toHaveCount(0);
    await expect(page.getByLabel('Novo procedimento')).toHaveCount(0);
  }
});

test('ENF-31 · Não deve acontecer: perfil sem Enfermagem abre o módulo', async ({ page }) => {
  await entrar(page, 'teste.rh');
  await expect(page.locator('.portal-module-card').filter({ hasText: 'Enfermagem' })).toHaveCount(0);
  for (const tela of ['/app/enfermagem/pacientes', '/app/enfermagem/cirurgias/3']) {
    await page.goto(tela);
    await expect(
      page.getByText('Você não tem acesso a este módulo. Solicite ao administrador.'),
      tela,
    ).toBeVisible();
    await expect(page.getByText(/Paciente Fictício/)).toHaveCount(0);
  }
});

// ---------------------------------------------------------------------------
// Celular
// ---------------------------------------------------------------------------

test('ENF-32 · Busca Fonada no celular (ligar pelo telefone)', async ({ browser }) => {
  const page = await abrir(browser, 'teste.enfermagem', 390);
  await page.goto('/app/enfermagem');
  await page.getByRole('button', { name: 'Menu do módulo' }).click();
  await page
    .getByRole('dialog', { name: 'Menu: Enfermagem' })
    .getByRole('link', { name: 'Pacientes' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: /Pacientes/ })).toBeVisible();
  const larguras = async () =>
    page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  let [l, v] = await larguras();
  expect(l).toBeLessThanOrEqual(v!);
  await abrirFicha(page, PAC(90));
  await expect(page.locator('dl').getByRole('link', { name: '00900000091' })).toHaveAttribute(
    'href',
    'tel:00900000091',
  );
  [l, v] = await larguras();
  expect(l).toBeLessThanOrEqual(v!);
  const q = secao(page, 'Questionário de 30 dias');
  await responder(q);
  await q.getByRole('button', { name: 'Salvar questionário' }).tap();
  await expect(aviso(page, /Questionário registrado ANTES do 30º dia/)).toBeVisible();
  await page.context().close();
});
