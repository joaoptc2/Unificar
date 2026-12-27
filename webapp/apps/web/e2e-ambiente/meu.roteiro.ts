/**
 * Meu espaço — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-meu-espaco.md: os mesmos códigos MEU-01 a MEU-19 de
 * docs/roteiro-de-testes/meu.md e os casos novos da migração total MEU-20 a
 * MEU-22), executado PASSO A PASSO no ambiente de testes: as contas teste.rh,
 * teste.qualidade, teste.manutencao, teste.semacesso, admin e a Ana, com o que
 * o `scripts/ambiente-testes.php` semeia no Meu espaço, num banco recém-zerado.
 * Os casos rodam na ordem do roteiro e mudam os dados como os testadores
 * mudariam (o MEU-07 edita o compromisso do MEU-03; o MEU-12 lê a solicitação
 * que o formulário gerou). Só HTTP: nenhuma leitura direta do banco, para o
 * mesmo arquivo servir no VPS de testes. Só textos inventados.
 *
 * MEU-20 (o lembrete da agenda no sino) só confere a contagem da rotina com
 * AMBIENTE_COMANDO_LEMBRETES: o comando que a TI usa para disparar a tarefa
 * `meu-lembretes` naquela máquina (no VPS, `systemctl start
 * unificar-tarefa@meu-lembretes`, com o executor do Node). Sem ele, o caso
 * espera o próprio agendador (a cada 5 minutos) até 6 minutos.
 *
 * MEU-21 liga o Assistente com uma chave e modelos FICTÍCIOS, confere o menu
 * e a prévia (que para antes de enviar) e desliga de novo; nada é enviado.
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele).
 */
import { execSync } from 'node:child_process';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { Meu } from '@unificar/shared';
import { chamarApi, semRolagemHorizontal } from '../e2e/apoio/telas';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
const ANA = '000.000.001-91';
const NASCIMENTO_ANA = '15031985';
const NOVA_SENHA_ANA = 'NovaSenha@1';
type Conta = 'teste.rh' | 'teste.qualidade' | 'teste.manutencao' | 'teste.semacesso' | 'admin';

const RH = 'Teste RH (perfil fictício)';
const QUALIDADE = 'Teste Qualidade (perfil fictício)';
const MANUTENCAO = 'Teste Manutenção (perfil fictício)';
const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';
const ITENS_MENU = ['Hoje', 'Agenda', 'Tarefas', 'Notas', 'Solicitações', 'Formulários', 'E-mail'];
const POP = 'Revisar o POP de higienização (exemplo)';
const FORMULARIO = 'Pedido de material (teste)';
const RESUMO = 'Pedido de luvas (teste)';
const LAMPADA = 'Trocar lâmpada da sala de teste';
const CHAVE_FICTICIA = 'chave-ficticia-roteiro-0001';

/** AAAA-MM-DD no fuso do hospital. */
function hojeSp(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function somarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function ultimoDoMes(iso: string, mais = 0): string {
  const [a, m] = iso.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(a, m - 1 + mais + 1, 0, 12)).toISOString().slice(0, 10);
}
function primeiroDoMes(iso: string, mais = 0): string {
  const [a, m] = iso.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(a, m - 1 + mais, 1, 12)).toISOString().slice(0, 10);
}
const dataBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
/** HH:MM de agora mais n minutos, no fuso do hospital. */
function horaSp(maisMinutos: number): { dia: string; hora: string } {
  const t = new Date(Date.now() + maisMinutos * 60_000);
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(t);
  const hora = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(t);
  return { dia, hora };
}

async function tentarEntrar(page: Page, login: string, senha: string): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(login);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function abrir(browser: Browser, conta: Conta): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await tentarEntrar(page, conta, SENHA);
  await expect(page).toHaveURL(/\/app\/?$/);
  return page;
}

/**
 * Erros de console e de página, menos as respostas de erro que o próprio caso
 * provoca (o 422 de uma recusa de validação, o 404 de um registro de outra pessoa).
 */
function vigiar(page: Page, esperados: number[] = []): { conferir: () => void } {
  const erros: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const status = Number(/status of (\d{3})/.exec(m.text())?.[1] ?? 0);
    if (!esperados.includes(status)) erros.push(m.text());
  });
  page.on('pageerror', (e) => erros.push(String(e)));
  return { conferir: () => expect(erros, 'erros de console').toEqual([]) };
}

const menu = (page: Page): Locator => page.getByRole('complementary', { name: 'Menu: Meu espaço' });
const aviso = (page: Page, texto: string | RegExp): Locator =>
  page.locator('.portal-avisos .alert').filter({ hasText: texto });
const celula = (page: Page, iso: string): Locator =>
  page
    .locator('td.agenda-cel')
    .filter({ has: page.getByRole('link', { name: `Ver a semana de ${dataBr(iso)}` }) });

async function pelaMenu(page: Page, item: string): Promise<void> {
  if (!/\/app\/meu/.test(page.url())) await page.goto('/app/meu');
  await menu(page).getByRole('link', { name: item, exact: true }).click();
}

async function conferirMenu(page: Page, assistente = false): Promise<void> {
  // Espera o menu chegar (a lista vem com o /me) antes de ler os itens.
  await expect(menu(page).getByRole('link', { name: 'Hoje', exact: true })).toBeVisible();
  const itens = (await menu(page).getByRole('link').allInnerTexts()).map((t) => t.trim());
  for (const item of ITENS_MENU) expect(itens, `item ${item}`).toContain(item);
  if (assistente) expect(itens).toContain('Assistente');
  else expect(itens).not.toContain('Assistente');
}

/** O cartão do Meu espaço no Início leva o primeiro nome de quem entrou. */
async function peloCartao(page: Page, primeiroNome: string): Promise<void> {
  await page.goto('/app/');
  // O nome do cartão exato: "Ana" também casaria com a descrição de outro
  // módulo ("canais"), porque o hasText ignora maiúsculas e pega pedaços.
  await page
    .locator('.portal-module-card')
    .filter({ has: page.locator('.fw-semibold').getByText(primeiroNome, { exact: true }) })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/meu\/?$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    new RegExp(`^(Bom dia|Boa tarde|Boa noite), ${primeiroNome}\\.$`),
  );
}

async function novoCompromisso(
  page: Page,
  c: {
    titulo: string;
    dia: string;
    inicio?: string;
    fim?: string;
    local?: string;
    diaInteiro?: boolean;
    lembrete?: string;
    cor?: string;
  },
): Promise<void> {
  const form = page.locator('#form-compromisso');
  await form.getByLabel('Título').fill(c.titulo);
  await form.getByLabel('Dia', { exact: true }).fill(c.dia);
  if (c.diaInteiro) await form.getByLabel('Dia inteiro').check();
  if (c.inicio) await form.getByLabel('Início').fill(c.inicio);
  if (c.fim) await form.getByLabel('Fim').fill(c.fim);
  if (c.local) await form.getByLabel('Local (opcional)').fill(c.local);
  if (c.cor) await form.getByLabel('Cor').fill(c.cor);
  if (c.lembrete) await form.getByLabel('Lembrete').selectOption({ label: c.lembrete });
  await form.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.compromissoCriado).last()).toBeVisible();
}

const vazioObrigatorio = (campo: Locator) =>
  campo.evaluate((el) => (el as HTMLInputElement).validity.valueMissing);

test.describe.configure({ mode: 'serial' });

const HOJE = hojeSp();
const AMANHA = somarDias(HOJE, 1);
const DEPOIS = somarDias(HOJE, 2);

// ------------------------------------------------------------- uso do dia a dia

test('MEU-01: o cartão do Início abre a página Hoje com o menu do Meu espaço', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page);
  await peloCartao(page, 'Teste');
  for (const quadro of ['Hoje na agenda', 'Próximas tarefas', 'Notas recentes']) {
    await expect(page.getByText(quadro, { exact: true })).toBeVisible();
  }
  await expect(page.getByText('Tarefa de teste')).toBeVisible();
  await expect(page.getByText('Nota de teste')).toBeVisible();
  await conferirMenu(page);
  vigia.conferir();
  await page.context().close();
});

test('MEU-02: agenda em mês, semana e ano; as setas andam um mês por vez', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page);
  await pelaMenu(page, 'Agenda');
  await expect(page.getByRole('heading', { level: 1, name: 'Agenda' })).toBeVisible();
  // O compromisso de amanhã (no mês dele, se amanhã já for o mês seguinte).
  await page.goto(`/app/meu/agenda?vista=mes&ref=${AMANHA}`);
  await expect(
    celula(page, AMANHA).locator('a.agenda-chip', { hasText: 'Compromisso de teste' }),
  ).toContainText('09:00');
  await page.goto(`/app/meu/agenda?vista=mes&ref=${HOJE}`);
  await expect(celula(page, ultimoDoMes(HOJE))).toContainText('Fechamento do mês (exemplo)');
  const modo = page.getByRole('group', { name: 'Modo de visualização' });
  await modo.getByRole('link', { name: 'Semana' }).click();
  await expect(page).toHaveURL(/vista=semana/);
  await modo.getByRole('link', { name: 'Ano' }).click();
  await expect(page.locator('.agenda-mini')).toHaveCount(12);
  await modo.getByRole('link', { name: 'Mês' }).click();
  await page.getByRole('link', { name: 'Hoje', exact: true }).last().click();
  await expect(page).toHaveURL(new RegExp(`vista=mes&ref=${HOJE}`));
  const meses: string[] = [];
  for (const seta of ['Próximo', 'Próximo', 'Anterior', 'Anterior']) {
    await page.getByRole('link', { name: seta }).click();
    await expect(page).not.toHaveURL(new RegExp(`ref=${meses.at(-1) ?? 'x'}$`));
    meses.push(new URL(page.url()).searchParams.get('ref')!.slice(0, 7));
  }
  expect(meses).toEqual([
    primeiroDoMes(HOJE, 1).slice(0, 7),
    primeiroDoMes(HOJE, 2).slice(0, 7),
    primeiroDoMes(HOJE, 1).slice(0, 7),
    HOJE.slice(0, 7),
  ]);
  vigia.conferir();
  await page.context().close();
});

test('MEU-03: novo compromisso na cor escolhida; sem título o navegador pede', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page);
  await page.goto(`/app/meu/agenda?vista=mes&ref=${DEPOIS}`);
  await novoCompromisso(page, {
    titulo: 'Consulta de teste',
    dia: DEPOIS,
    inicio: '08:00',
    fim: '09:00',
    local: 'Sala 2',
    cor: '#2e7d32',
    lembrete: '30 min antes',
  });
  const chip = celula(page, DEPOIS).locator('a.agenda-chip', { hasText: 'Consulta de teste' });
  await expect(chip).toContainText('08:00');
  expect(await chip.getAttribute('style')).toMatch(/#2e7d32|rgb\(46, 125, 50\)/i);
  const titulo = page.locator('#form-compromisso').getByLabel('Título');
  await titulo.fill('');
  await page.locator('#form-compromisso').getByRole('button', { name: 'Adicionar' }).click();
  expect(await vazioObrigatorio(titulo)).toBe(true);
  vigia.conferir();
  await page.context().close();
});

test('MEU-04: plantão noturno termina no dia seguinte (+1)', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page);
  const dia = somarDias(HOJE, 3);
  await page.goto(`/app/meu/agenda?vista=mes&ref=${dia}`);
  await expect(page.getByText(Meu.MENSAGENS_MEU.fimViraDiaSeguinte)).toBeVisible();
  await novoCompromisso(page, { titulo: 'Plantão noturno de teste', dia, inicio: '19:00', fim: '07:00' });
  await page.goto(`/app/meu/agenda?vista=semana&ref=${dia}`);
  // A semana mostra um bloco por dia (sem as pílulas da grade do mês); o
  // plantão entra no dia em que começa e no seguinte, os dois com o "+1".
  const dias = page
    .getByRole('region', { name: /,\s*\d{2}\/\d{2}$/ })
    .filter({ hasText: 'Plantão noturno de teste' });
  await expect(dias.first().getByTitle('Termina no dia seguinte')).toHaveText(/\+1/);
  vigia.conferir();
  await page.context().close();
});

test('MEU-05: dia inteiro no último dia do mês, sem escorregar para o dia 1', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page);
  await page.goto(`/app/meu/agenda?vista=mes&ref=${HOJE}`);
  await expect(celula(page, ultimoDoMes(HOJE))).toContainText('Fechamento do mês (exemplo)');
  const ultimoQueVem = ultimoDoMes(HOJE, 1);
  await novoCompromisso(page, { titulo: 'Dia inteiro de teste', dia: ultimoQueVem, diaInteiro: true });
  await page.goto(`/app/meu/agenda?vista=mes&ref=${HOJE}`);
  await page.getByRole('link', { name: 'Próximo' }).click();
  const chip = celula(page, ultimoQueVem).locator('a.agenda-chip', { hasText: 'Dia inteiro de teste' });
  await expect(chip).toBeVisible();
  await expect(chip.locator('.agenda-hora')).toHaveCount(0);
  await page.getByRole('link', { name: 'Próximo' }).click();
  await expect(celula(page, primeiroDoMes(HOJE, 2)).first()).not.toContainText('Dia inteiro de teste');
  vigia.conferir();
  await page.context().close();
});

test('MEU-06: meses a partir de um dia 31 e fevereiro bissexto', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page);
  const ano = Number(HOJE.slice(0, 4)) + 1;
  const dia31 = `${ano}-01-31`;
  await page.goto(`/app/meu/agenda?vista=mes&ref=${HOJE}`);
  await novoCompromisso(page, { titulo: 'Teste dia 31', dia: dia31, inicio: '10:00', fim: '11:00' });
  await novoCompromisso(page, {
    titulo: 'Teste 29 de fevereiro',
    dia: '2028-02-29',
    inicio: '10:00',
    fim: '11:00',
  });
  await page.goto(`/app/meu/agenda?vista=mes&ref=${dia31}`);
  await celula(page, dia31).locator('a.agenda-chip', { hasText: 'Teste dia 31' }).click();
  await expect(page.getByText('Editar compromisso')).toBeVisible();
  const meses: string[] = [];
  for (let i = 0; i < 3; i++) {
    await page.getByRole('link', { name: 'Próximo' }).click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get('ref')?.slice(0, 7))
      .not.toBe(meses.at(-1) ?? `${ano}-01`);
    meses.push(new URL(page.url()).searchParams.get('ref')!.slice(0, 7));
  }
  expect(meses).toEqual([`${ano}-02`, `${ano}-03`, `${ano}-04`]);
  await page.goto('/app/meu/agenda?vista=mes&ref=2028-02-01');
  await expect(celula(page, '2028-02-29')).toContainText('Teste 29 de fevereiro');
  await expect(page.getByRole('link', { name: 'Novo compromisso em 29/02/2028' })).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MEU-07: editar e excluir compromisso', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page);
  await page.goto(`/app/meu/agenda?vista=mes&ref=${DEPOIS}`);
  await celula(page, DEPOIS).locator('a.agenda-chip', { hasText: 'Consulta de teste' }).click();
  const form = page.locator('#form-compromisso');
  await expect(form.getByLabel('Título')).toHaveValue('Consulta de teste');
  await form.getByLabel('Título').fill('Consulta de teste (alterada)');
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.compromissoAtualizado).last()).toBeVisible();
  const chip = celula(page, DEPOIS).locator('a.agenda-chip', { hasText: 'Consulta de teste (alterada)' });
  await chip.click();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Excluir' }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.compromissoExcluido).last()).toBeVisible();
  await expect(chip).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

test('MEU-08: tarefas — criar, concluir, reabrir, editar, excluir e sem texto', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page);
  await pelaMenu(page, 'Tarefas');
  const tarefa = 'Conferir escala de teste';
  await page.getByLabel('O que precisa ser feito').fill(tarefa);
  await page.getByLabel('Prazo').fill(AMANHA);
  await page.getByLabel('Prioridade').selectOption({ label: 'Alta' });
  await page.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.tarefaCriada).last()).toBeVisible();
  const linha = page.locator('li, .list-group-item').filter({ hasText: tarefa }).first();
  await expect(linha.getByLabel('Prioridade alta')).toBeVisible();
  await page.getByRole('button', { name: `Concluir ${tarefa}` }).click();
  await expect(page.getByRole('button', { name: `Reabrir ${tarefa}` })).toBeVisible();
  await page.getByRole('button', { name: `Reabrir ${tarefa}` }).click();
  await expect(page.getByRole('button', { name: `Concluir ${tarefa}` })).toBeVisible();
  await page.getByRole('link', { name: `Editar ${tarefa}` }).click();
  // Como a testadora: só escreve depois que o formulário mostra a tarefa (o
  // "Nova tarefa" continua na tela até o "Editar tarefa" chegar).
  await expect(page.getByText('Editar tarefa')).toBeVisible();
  await expect(page.getByLabel('O que precisa ser feito')).toHaveValue(tarefa);
  await page.getByLabel('O que precisa ser feito').fill(`${tarefa} (editada)`);
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.tarefaAtualizada).last()).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: `Excluir ${tarefa} (editada)` }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.tarefaExcluida).last()).toBeVisible();
  await page.getByRole('button', { name: 'Adicionar' }).click();
  expect(await vazioObrigatorio(page.getByLabel('O que precisa ser feito'))).toBe(true);
  vigia.conferir();
  await page.context().close();
});

test('MEU-09: notas em texto simples — linhas e "&" como digitados, fixar, arquivar, excluir', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page, [422]);
  await pelaMenu(page, 'Notas');
  const titulo = 'Lembrete de teste';
  const conteudo = 'Comprar luvas & máscaras\n- item um\n- item dois';
  await page.getByLabel('Título (opcional)').fill(titulo);
  await page.getByLabel('Conteúdo').fill(conteudo);
  await page.getByLabel('verde').check();
  await page.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.notaCriada).last()).toBeVisible();
  const nota = page.getByRole('article', { name: titulo });
  await expect(nota.locator('.meu-nota-corpo')).toHaveText(conteudo);
  await nota.getByRole('button', { name: `Fixar ${titulo}` }).click();
  await expect(page.getByRole('article').first()).toHaveAccessibleName(titulo);
  await page.getByRole('link', { name: `Editar nota ${titulo}` }).click();
  await expect(page.getByLabel('Conteúdo')).toHaveValue(conteudo);
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.notaSalva).last()).toBeVisible();
  await expect(page.getByRole('article', { name: titulo }).locator('.meu-nota-corpo')).toHaveText(conteudo);
  await page
    .getByRole('article', { name: titulo })
    .getByRole('button', { name: `Arquivar ${titulo}` })
    .click();
  await expect(page.getByRole('article', { name: titulo })).toHaveCount(0);
  await page.getByRole('link', { name: /^Arquivadas \(\d+\)$/ }).click();
  const arquivada = page.getByRole('article', { name: titulo });
  await expect(arquivada).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await arquivada.getByRole('button', { name: `Excluir ${titulo}` }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.notaExcluida).last()).toBeVisible();
  await page.getByRole('link', { name: 'Voltar às notas' }).click();
  await page.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.notaVazia).last()).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

// ----------------------------------------------- solicitações e formulários

test('MEU-10: solicitação recebida — aceitar vira tarefa e o remetente vê a resposta', async ({
  browser,
}) => {
  const q = await abrir(browser, 'teste.qualidade');
  const vigia = vigiar(q);
  await pelaMenu(q, 'Solicitações');
  await expect(q.getByLabel('1 pendente(s)')).toBeVisible();
  await q.locator('a', { hasText: POP }).click();
  await expect(q.getByText(RH).first()).toBeVisible();
  for (const botao of ['Aceitar (vira tarefa minha)', 'Recusar', 'Concluir']) {
    await expect(q.getByRole('button', { name: botao })).toBeVisible();
  }
  await q.getByLabel('Resposta (opcional)').fill('Vou revisar até sexta (teste).');
  await q.getByRole('button', { name: 'Aceitar (vira tarefa minha)' }).click();
  await expect(aviso(q, Meu.MENSAGENS_MEU.respostaRegistrada).last()).toBeVisible();
  await pelaMenu(q, 'Tarefas');
  await expect(q.getByRole('button', { name: `Concluir ${POP}` })).toBeVisible();
  vigia.conferir();
  await q.context().close();

  const r = await abrir(browser, 'teste.rh');
  await r.goto('/app/meu/solicitacoes?aba=enviadas');
  const item = r.locator('.list-group-item', { hasText: POP });
  await expect(item).toContainText('Aceita');
  await r.context().close();
});

test('MEU-11: pedir algo a outra pessoa; para si mesmo não; o sino de quem recebe', async ({ browser }) => {
  const r = await abrir(browser, 'teste.rh');
  const vigia = vigiar(r);
  await pelaMenu(r, 'Solicitações');
  await r.getByRole('link', { name: 'Pedir algo a alguém' }).click();
  const busca = r.getByLabel('Buscar pessoa por nome ou setor');
  await busca.fill('Teste RH');
  await busca.press('Enter');
  await expect(r).toHaveURL(/q=Teste/);
  await expect(r.getByLabel('Para quem').locator('option', { hasText: RH })).toHaveCount(0);
  // A busca é um GET (como no PHP): o formulário renasce com o termo do
  // endereço. Se a troca de tela da busca anterior ainda não terminou, o
  // texto digitado volta ao termo antigo; a testadora digitaria de novo.
  await expect(async () => {
    await r.getByLabel('Buscar pessoa por nome ou setor').fill('manut');
    await r.getByLabel('Buscar pessoa por nome ou setor').press('Enter');
    await expect(r).toHaveURL(/q=manut/, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  const para = r.getByLabel('Para quem');
  const valor = (await para.locator('option', { hasText: MANUTENCAO }).getAttribute('value'))!;
  // Pelo mesmo motivo, confere o formulário preenchido antes de enviar.
  await expect(async () => {
    await para.selectOption(valor);
    await r.getByLabel('O que você precisa').fill(LAMPADA);
    await r.getByLabel('Para quando').fill(somarDias(HOJE, 2));
    await r.getByLabel('Prioridade').selectOption({ label: 'Normal' });
    await expect(para).toHaveValue(valor, { timeout: 1_000 });
    await expect(r.getByLabel('O que você precisa')).toHaveValue(LAMPADA, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await r.getByRole('button', { name: 'Enviar' }).click();
  await expect(aviso(r, Meu.MENSAGENS_MEU.solicitacaoEnviada(MANUTENCAO)).last()).toBeVisible();
  vigia.conferir();

  const m = await abrir(browser, 'teste.manutencao');
  await expect(m.getByRole('button', { name: /Notificações: \d+ não lida/ })).toBeVisible({
    timeout: 30_000,
  });
  await m.goto('/app/meu/solicitacoes');
  await m.locator('a', { hasText: LAMPADA }).click();
  await m.getByLabel('Resposta (opcional)').fill('Sem lâmpada no estoque (teste).');
  await m.getByRole('button', { name: 'Recusar' }).click();
  await expect(aviso(m, Meu.MENSAGENS_MEU.respostaRegistrada).last()).toBeVisible();
  await m.context().close();

  await r.goto('/app/meu/solicitacoes?aba=enviadas');
  // O filtro está sempre na tela; espera a página carregar antes de clicar
  // (a recusada é encerrada e some da lista padrão, a das abertas).
  await r.getByRole('link', { name: 'Mostrar encerradas' }).click();
  await expect(r).toHaveURL(/todas=1/);
  await expect(r.locator('.list-group-item', { hasText: LAMPADA })).toContainText('Recusada');
  await r.context().close();
});

test('MEU-12: formulário de solicitação — montar, preencher (obrigatória) e receber', async ({ browser }) => {
  const q = await abrir(browser, 'teste.qualidade');
  const vigiaQ = vigiar(q);
  await pelaMenu(q, 'Formulários');
  await q.getByRole('link', { name: 'Novo formulário' }).click();
  await q.getByLabel('Título').fill(FORMULARIO);
  await expect(q.getByLabel('Ativo (aceita novos pedidos)')).toBeChecked();
  await q.getByLabel('Texto da pergunta 1').fill('Qual material?');
  const id = (await q.getByLabel('Texto da pergunta 1').getAttribute('id'))!.replace(
    '-texto',
    '-obrigatoria',
  );
  await q.locator(`#${id}`).check();
  await q.getByLabel('Tipo da nova pergunta').selectOption({ label: 'Número' });
  await q.getByRole('button', { name: 'Adicionar' }).click();
  await q.getByLabel('Texto da pergunta 2').fill('Quantidade');
  await q.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(q, Meu.MENSAGENS_MEU.formularioSalvo).last()).toBeVisible();
  vigiaQ.conferir();

  const r = await abrir(browser, 'teste.rh');
  const vigiaR = vigiar(r);
  await pelaMenu(r, 'Formulários');
  await expect(r.getByText('Formulários de outras pessoas')).toBeVisible();
  await r.getByRole('link', { name: `Preencher ${FORMULARIO}` }).click();
  await r.getByLabel('Resumo do pedido').fill(RESUMO);
  const enviar = r.getByRole('button', { name: `Enviar para ${QUALIDADE}` });
  await enviar.click();
  const form = r.getByRole('form', { name: `Preencher ${FORMULARIO}` });
  // O componente das pesquisas do RH (DMS9, XMS22) avisa na própria pergunta,
  // com o foco nela, em vez do balão do navegador do PHP; nada é enviado.
  const pergunta = form.getByRole('group', { name: /Qual material\?/ });
  await expect(pergunta.getByRole('alert')).toHaveText('Esta pergunta é obrigatória.');
  await expect(pergunta.getByRole('textbox')).toBeFocused();
  await expect(r).toHaveURL(/\/meu\/formularios\//);
  await form.getByRole('textbox', { name: /Qual material\?/ }).fill('Luvas M');
  await form.getByRole('spinbutton').fill('10');
  await enviar.click();
  await expect(aviso(r, Meu.MENSAGENS_MEU.enviadoPara(QUALIDADE)).last()).toBeVisible();
  vigiaR.conferir();
  await r.context().close();

  await q.goto('/app/meu/solicitacoes');
  const item = q.locator('.list-group-item', { hasText: RESUMO });
  await expect(item).toContainText('Pendente');
  await item.locator('a', { hasText: RESUMO }).click();
  await expect(q.locator('dl')).toContainText('Luvas M');
  await expect(q.locator('dl')).toContainText('10');
  await q.context().close();
});

test('MEU-13: caixa de e-mail pessoal — a página e o aviso da senha (sem salvar)', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page);
  await pelaMenu(page, 'E-mail');
  await expect(page.getByRole('heading', { level: 1, name: 'Minha caixa de e-mail' })).toBeVisible();
  await expect(page.getByText('Configuração da caixa')).toBeVisible();
  for (const campo of [
    'Seu endereço de e-mail',
    'Pasta',
    'Servidor de leitura (IMAP)',
    'Servidor de envio (SMTP)',
  ]) {
    await expect(page.getByLabel(campo, { exact: true })).toBeVisible();
  }
  await expect(page.getByText(/A senha não fica guardada\. Você a digita uma vez por sessão/)).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MEU-14: assistente desligado não aparece no menu nem abre pelo endereço', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page, [403, 404, 409, 503]);
  await page.goto('/app/meu');
  await conferirMenu(page);
  await page.goto('/app/meu/assistente');
  await expect(page.getByText(Meu.MENSAGENS_MEU.assistenteDesligado)).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

// ------------------------------------------------------- mudou nesta versão

test('MEU-15: salvar a ficha não tira o Meu espaço de quem é de um grupo', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const grupo = async (marcar: boolean) => {
    await a.goto('/app/admin/grupos');
    await a.getByRole('link', { name: 'Editar o grupo Colaboradores (teste)' }).click();
    const caixa = a.locator('#p_meu_tarefas_view');
    if (marcar) await caixa.check();
    else await caixa.uncheck();
    await a.getByRole('button', { name: 'Salvar grupo' }).click();
    await expect(aviso(a, 'Grupo salvo.').last()).toBeVisible();
  };
  const ficha = async (marcar: boolean) => {
    await a.goto('/app/admin/usuarios?busca=teste.rh');
    await a.getByRole('link', { name: `Permissões de ${RH}` }).click();
    const caixa = a.locator('#p_rh_rewards_delete');
    if (marcar) await caixa.check();
    else await caixa.uncheck();
    await a.getByRole('button', { name: 'Salvar permissões' }).click();
    await expect(aviso(a, /Permissões do usuário atualizadas/).last()).toBeVisible();
  };
  await grupo(true);
  await ficha(false);
  await expect(aviso(a, /Revogadas: .*Meu espaço/)).toHaveCount(0);

  const b = await abrir(browser, 'teste.rh');
  const vigia = vigiar(b);
  await b.goto('/app/meu');
  await conferirMenu(b);
  await pelaMenu(b, 'Notas');
  await b.getByLabel('Conteúdo').fill('Nota do MEU-15 (teste)');
  await b.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(b, Meu.MENSAGENS_MEU.notaCriada).last()).toBeVisible();
  await pelaMenu(b, 'Tarefas');
  await b.getByLabel('O que precisa ser feito').fill('Tarefa do MEU-15 (teste)');
  await b.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(b, Meu.MENSAGENS_MEU.tarefaCriada).last()).toBeVisible();
  vigia.conferir();
  await b.context().close();

  await ficha(true);
  await grupo(false);
  await a.context().close();
});

// ---------------------------------------- o que não deve acontecer e outros perfis

test('MEU-16: não deve acontecer — o admin abre o Meu espaço de outra pessoa pelo endereço', async ({
  browser,
}) => {
  const r = await abrir(browser, 'teste.rh');
  const notas = (await chamarApi(r, 'GET', '/meu/notas')).json as {
    notas: { id: number; titulo: string | null }[];
  };
  const idNota = notas.notas.find((n) => n.titulo === 'Nota de teste')!.id;
  const agenda = (await chamarApi(r, 'GET', `/meu/agenda?vista=mes&ref=${AMANHA}`)).json as {
    eventos: { id: number; titulo: string }[];
  };
  const idEvento = agenda.eventos.find((e) => e.titulo === 'Compromisso de teste')!.id;
  await r.context().close();

  const a = await abrir(browser, 'admin');
  const vigia = vigiar(a, [404]);
  await a.goto('/app/meu/notas');
  await expect(a.getByText('Nota de teste')).toHaveCount(0);
  await a.goto(`/app/meu/agenda?vista=mes&ref=${AMANHA}`);
  await expect(a.getByText('Compromisso de teste')).toHaveCount(0);
  // Como no PHP (meu_registro → null): o número de outra pessoa abre o
  // formulário vazio do "novo", como um número que não existe.
  await a.goto(`/app/meu/notas?editar=${idNota}`);
  await expect(a.getByRole('region', { name: 'Nova nota' })).toBeVisible();
  await expect(a.getByLabel('Conteúdo')).toHaveValue('');
  await expect(a.getByText('Nota de teste')).toHaveCount(0);
  await a.goto(`/app/meu/agenda?vista=mes&ref=${AMANHA}&editar=${idEvento}`);
  await expect(a.getByRole('region', { name: 'Novo compromisso' })).toBeVisible();
  await expect(a.locator('#form-compromisso').getByLabel('Título')).toHaveValue('');
  await expect(a.getByText('Compromisso de teste')).toHaveCount(0);
  expect((await chamarApi(a, 'GET', `/meu/notas/${idNota}`)).status).toBe(404);
  vigia.conferir();
  await a.context().close();
});

test('MEU-17: perfil sem módulo tem o próprio Meu espaço', async ({ browser }) => {
  const page = await abrir(browser, 'teste.semacesso');
  const vigia = vigiar(page);
  await peloCartao(page, 'Teste');
  await conferirMenu(page);
  await pelaMenu(page, 'Tarefas');
  await page.getByLabel('O que precisa ser feito').fill('Tarefa sem módulo (teste)');
  await page.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.tarefaCriada).last()).toBeVisible();
  await pelaMenu(page, 'Notas');
  await page.getByLabel('Conteúdo').fill('Nota sem módulo (teste)');
  await page.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, Meu.MENSAGENS_MEU.notaCriada).last()).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MEU-18: funcionária com o próprio Meu espaço (Ana)', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await tentarEntrar(page, ANA, NASCIMENTO_ANA);
  // Banco recém-zerado: a data de nascimento leva à troca obrigatória. Se a
  // senha já foi trocada (o roteiro rodado de novo), a data é recusada e entra
  // com a nova. Espera um dos dois desfechos (o isVisible não espera).
  const troca = page.getByLabel('Confirme a nova senha');
  const recusa = page.getByRole('alert').filter({ hasText: 'Credenciais inválidas.' });
  await expect(troca.or(recusa).first()).toBeVisible({ timeout: 15_000 });
  if (await troca.isVisible()) {
    await page.getByLabel('Nova senha', { exact: true }).fill(NOVA_SENHA_ANA);
    await troca.fill(NOVA_SENHA_ANA);
    await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  } else {
    await tentarEntrar(page, ANA, NOVA_SENHA_ANA);
  }
  await expect(page).toHaveURL(/\/app\/?$/);
  const vigia = vigiar(page);
  await peloCartao(page, 'Ana');
  await expect(page.getByText('Tarefa de teste')).toBeVisible();
  await expect(page.getByText('Nota de teste')).toBeVisible();
  await page.goto(`/app/meu/agenda?vista=mes&ref=${AMANHA}`);
  await expect(celula(page, AMANHA)).toContainText('Compromisso de teste');
  await page.goto(`/app/meu/agenda?vista=mes&ref=${HOJE}`);
  await expect(celula(page, ultimoDoMes(HOJE))).toContainText('Fechamento do mês (exemplo)');
  // Nada do que o teste.rh criou nos casos anteriores.
  await expect(page.getByText('Plantão noturno de teste')).toHaveCount(0);
  await page.goto('/app/meu/tarefas');
  await expect(page.getByText('Tarefa do MEU-15 (teste)')).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

test('MEU-19: Meu espaço no celular — menu, agenda e tarefa', async ({ browser }) => {
  const contexto = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await contexto.newPage();
  await tentarEntrar(page, 'teste.rh', SENHA);
  await expect(page).toHaveURL(/\/app\/?$/);
  const vigia = vigiar(page);
  await page.goto('/app/meu');
  const botao = page.getByRole('button', { name: /menu/i }).first();
  await botao.click();
  // No celular o menu do módulo abre como gaveta (um diálogo com o mesmo nome).
  const gaveta = page.getByRole('dialog', { name: 'Menu: Meu espaço' });
  await expect(gaveta.getByRole('link', { name: 'Agenda', exact: true })).toBeVisible();
  await gaveta.getByRole('link', { name: 'Agenda', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/meu\/agenda/);
  await semRolagemHorizontal(page);
  await page.goto(`/app/meu/agenda?vista=semana&ref=${HOJE}`);
  await semRolagemHorizontal(page);
  await page.goto('/app/meu/tarefas');
  await page.getByLabel('O que precisa ser feito').fill('Tarefa no celular (teste)');
  await page.getByRole('button', { name: 'Adicionar' }).tap();
  await expect(aviso(page, Meu.MENSAGENS_MEU.tarefaCriada).last()).toBeVisible();
  await page.getByRole('button', { name: 'Concluir Tarefa no celular (teste)' }).tap();
  await expect(page.getByRole('button', { name: 'Reabrir Tarefa no celular (teste)' })).toBeVisible();
  vigia.conferir();
  await contexto.close();
});

// ------------------------------------------------ casos novos da migração

test('MEU-20: lembrete da agenda chega ao sino e leva à semana do compromisso', async ({ browser }) => {
  test.setTimeout(8 * 60_000);
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page);
  // Começa daqui a 31 minutos com "30 min antes": o lembrete vence no próximo minuto.
  const inicio = horaSp(31);
  const fim = horaSp(61);
  test.skip(
    inicio.dia !== HOJE || fim.dia !== HOJE,
    'perto da meia-noite: o caso pede o compromisso de hoje',
  );
  const titulo = 'Lembrete do roteiro (teste)';
  await page.goto(`/app/meu/agenda?vista=mes&ref=${HOJE}`);
  await novoCompromisso(page, {
    titulo,
    dia: HOJE,
    inicio: inicio.hora,
    fim: fim.hora,
    local: 'Sala 3',
    lembrete: '30 min antes',
  });
  const comando = process.env.AMBIENTE_COMANDO_LEMBRETES;
  const sino = page.getByRole('button', { name: /^Notificações/ });
  const doAviso = new RegExp(`Lembrete: ${titulo.replace(/[()]/g, '\\$&')}`);
  const item = page.getByRole('button', { name: doAviso });
  const prazo = Date.now() + 6 * 60_000;
  let saida = '';
  for (;;) {
    await page.waitForTimeout(comando ? 70_000 : 30_000);
    if (comando) saida += execSync(comando, { encoding: 'utf8' });
    await page.reload();
    await sino.click();
    // O menu do sino carrega a lista ao abrir: espera um pouco por ela.
    if (
      await item
        .first()
        .waitFor({ state: 'visible', timeout: 5_000 })
        .then(() => true)
        .catch(() => false)
    )
      break;
    expect(Date.now(), 'o lembrete não chegou ao sino em 6 minutos').toBeLessThan(prazo);
    await page.keyboard.press('Escape');
  }
  if (comando) {
    expect(saida).toMatch(/tarefa=meu-lembretes situacao=ok/);
    expect(saida).toMatch(/avisos=[1-9]\d*/);
    expect(saida).not.toMatch(
      /\d{3}\.\d{3}\.\d{3}-\d{2}|@example\.com|Teste RH|teste\.rh|Lembrete do roteiro|Sala 3/,
    );
  }
  // O menu do sino mostra só o título (como para todo módulo); a hora e o
  // local estão na mensagem, que aparece no "ver todas" (/app/notificacoes).
  await page.keyboard.press('Escape');
  await page.goto('/app/notificacoes');
  const naLista = page.locator('[data-teste="lista-de-notificacoes"]').getByRole('button', { name: doAviso });
  await expect(naLista.first()).toContainText(`${inicio.hora} · Sala 3`);
  await naLista.first().click();
  await expect(page).toHaveURL(new RegExp(`/app/meu/agenda\\?vista=semana&ref=${HOJE}`));
  await expect(
    page
      .getByRole('region', { name: /,\s*\d{2}\/\d{2}$/ })
      .filter({ hasText: titulo })
      .first(),
  ).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MEU-21: o admin liga o Assistente (modelos fictícios); a prévia para antes de enviar; desliga', async ({
  browser,
}) => {
  const a = await abrir(browser, 'admin');
  const vigiaA = vigiar(a);
  await a.goto('/app/admin');
  const lateralAdmin = a.getByRole('complementary', { name: 'Menu: Administração' });
  await lateralAdmin.getByRole('link', { name: 'Assistente (IA)' }).click();
  await expect(a.getByRole('heading', { level: 1, name: 'Assistente (IA)' })).toBeVisible();
  await expect(a.locator('[data-teste="sem-modelos"]')).toBeVisible();
  await a.getByLabel('Chave da API (Anthropic)').fill(CHAVE_FICTICIA);
  await a.getByLabel('Identificador do modelo 1').fill('modelo-teste-a');
  await a.getByLabel('Rótulo do modelo 1').fill('Modelo de teste A');
  await a.getByLabel('Preço de entrada do modelo 1').fill('300');
  await a.getByLabel('Preço de saída do modelo 1').fill('1500');
  await a.getByRole('button', { name: 'Salvar' }).click();
  await expect(a.getByText('Configuração do assistente salva.').last()).toBeVisible();
  await a.getByLabel('Assistente ligado').check();
  await a.getByLabel('Modelo', { exact: true }).selectOption('modelo-teste-a');
  await a.getByRole('button', { name: 'Salvar' }).click();
  await expect(a.getByLabel('Assistente ligado')).toBeChecked();
  await expect(a.getByLabel('Chave da API (Anthropic)')).toHaveValue('');
  vigiaA.conferir();

  const r = await abrir(browser, 'teste.rh');
  const vigiaR = vigiar(r);
  await r.goto('/app/meu');
  await conferirMenu(r, true);
  await menu(r).getByRole('link', { name: 'Assistente' }).click();
  await expect(r.getByRole('heading', { level: 1, name: 'Assistente' })).toBeVisible();
  await expect(r.getByText(/^Resta US\$ /)).toBeVisible();
  const texto = 'Paciente do leito 3 com CPF 000.000.001-91: pedir a troca do curativo.';
  await r.getByLabel('Sua anotação').fill(texto);
  await r.getByRole('button', { name: 'Revisar o que será enviado' }).click();
  await expect(r.getByLabel('O que será enviado')).toHaveText(texto);
  await expect(r.getByText('Parei antes de enviar.')).toBeVisible();
  await expect(r.getByRole('button', { name: 'Enviar mesmo assim' })).toBeVisible();
  // Não envia: o destino da API é de verdade.
  vigiaR.conferir();

  await a.reload();
  await a.getByLabel('Assistente ligado').uncheck();
  await a.getByRole('button', { name: 'Salvar' }).click();
  await expect(a.getByLabel('Assistente ligado')).not.toBeChecked();
  await r.goto('/app/meu');
  await conferirMenu(r);
  await r.context().close();
  await a.context().close();
});

test('MEU-22: caixa de e-mail apontando para a rede interna é recusada; nada é gravado', async ({
  browser,
}) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiar(page, [422]);
  await pelaMenu(page, 'E-mail');
  for (const servidor of ['127.0.0.1', '10.0.0.5', '192.168.0.10']) {
    await page.getByLabel('Servidor de leitura (IMAP)').fill(servidor);
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(
      page.getByText(/Servidor de e-mail inválido: informe um endereço público/).last(),
    ).toBeVisible();
  }
  // Nada gravado: o campo volta à sugestão de quem ainda não configurou (a do
  // PHP, imap.zoho.com) e a conta continua sem configuração.
  await page.goto('/app/meu/email');
  await expect(page.getByLabel('Servidor de leitura (IMAP)')).toHaveValue('imap.zoho.com');
  const conta = await chamarApi(page, 'GET', '/meu/email');
  expect(conta.status).toBe(200);
  expect((conta.json as { configurada: boolean }).configurada).toBe(false);
  await expect(page.getByText(SEM_PERMISSAO)).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});
