/**
 * RH (parte c) — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-rh-parte-c.md: os mesmos códigos RH-35, RH-36, RH-41,
 * RH-44, RH-47 (as telas da parte c) e RH-48 de docs/roteiro-de-testes/rh.md,
 * e os casos novos da migração total RH-60 a RH-63), executado PASSO A PASSO
 * no ambiente de testes: as contas teste.rh, Bruno e admin e os funcionários
 * fictícios do `scripts/ambiente-testes.php`, num banco recém-zerado. Os casos
 * rodam na ordem do roteiro e mudam os dados como os testadores mudariam (o
 * RH-41 lê o comunicado que o RH-36 publicou; a comissão lê a denúncia que o
 * RH-44 abriu). Só HTTP: nenhuma leitura direta do banco, para o mesmo arquivo
 * servir no VPS de testes. As denúncias levam só texto inventado.
 *
 * RH-63 (a rotina disparada à mão) só roda com AMBIENTE_COMANDO_ROTINA: o
 * comando que a TI usa para disparar a tarefa `rh-rotina` naquela máquina (no
 * VPS, `systemctl start unificar-tarefa@rh-rotina`, com o executor do Node).
 * Com AMBIENTE_ROTINA_HORA_SEGUINTE=1 (o comando roda depois da virada da hora
 * da denúncia do RH-44), confere também a contagem e o aviso no sino da comissão.
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele).
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Locator, type Page, type Request } from '@playwright/test';
import { chamarApi, semRolagemHorizontal } from '../e2e/apoio/telas';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
type Conta = 'teste.rh' | 'admin' | '000.000.002-72';
const BRUNO: Conta = '000.000.002-72';

const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';
const COMUNICADO = 'Comunicado de teste (roteiro)';
const BEM_VINDO = 'Bem-vindo(a) ao ambiente de testes';
const PESQUISA = 'Pesquisa de clima (roteiro)';
const VAGA = 'Técnico(a) de enfermagem (roteiro)';
const CANDIDATA = { nome: 'Candidata Roteiro Fictícia', email: 'candidata.roteiro@example.com' };
const TEMPLATE = 'Admissão (roteiro)';
const ELISA = 'Elisa Amostra Rocha';
const IRIS = 'Íris Simulada Barros';
const ASSUNTO = 'Assunto inventado do roteiro';
const RELATO = 'Relato inventado do roteiro, só para testar o canal anônimo.';
const RESPOSTA = 'Complemento inventado enviado pelo denunciante.';
const recibo = { protocolo: '', chave: '' };
let idComunicado = 0;
let tokenCandidata = '';

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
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

/** Um contexto sem sessão (o denunciante que acompanha, a candidata). */
async function semLogin(browser: Browser): Promise<Page> {
  return (await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
}

/**
 * Erros de console, de página e recusas de CSP, menos as respostas de erro
 * que o próprio caso provoca (endereço sem permissão, código que não vale).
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

/** Os cabeçalhos com que saíram os pedidos ao contexto sem rastro (XR201). */
function vigiarSemRastro(page: Page): Promise<Record<string, string>>[] {
  const pedidos: Promise<Record<string, string>>[] = [];
  page.on('request', (r: Request) => {
    if (r.url().includes('/api/sem-rastro/')) pedidos.push(r.allHeaders());
  });
  return pedidos;
}

async function conferirSemRastro(pedidos: Promise<Record<string, string>>[]): Promise<number> {
  const lista = await Promise.all(pedidos);
  for (const h of lista) {
    expect(h.cookie, 'cookie no pedido sem rastro').toBeUndefined();
    expect(h['x-csrf-token'], 'token CSRF no pedido sem rastro').toBeUndefined();
    expect(h.referer, 'Referer no pedido sem rastro').toBeUndefined();
  }
  return lista.length;
}

const menu = (page: Page): Locator => page.getByRole('complementary', { name: 'Menu: RH' });

async function pelaMenu(page: Page, entrada: string, item: string): Promise<void> {
  await page.goto(entrada);
  await menu(page).getByRole('link', { name: item, exact: true }).click();
}

/** Escolhe um item de um seletor da barra do editor com cliques de verdade. */
async function escolherNaBarra(barra: Locator, seletor: string, valor: string): Promise<void> {
  await barra.locator(`.ql-picker.${seletor} .ql-picker-label`).click();
  await barra.locator(`.ql-picker.${seletor} .ql-picker-item[data-value="${valor}"]`).click();
}

type Edicao = { comunicado: { corpoHtml: string | null; corpoTexto: string } };

test.describe.configure({ mode: 'serial' });

// ---------------------------------------------------------------- perfil RH

test('RH-35: aniversariantes do mês e o cartaz A4', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await pelaMenu(page, '/app/rh/funcionarios', 'Aniversariantes');
  await expect(page).toHaveURL(/\/app\/rh\/aniversariantes/);
  const filtro = page.getByRole('form', { name: 'Filtrar aniversariantes' });
  await filtro.getByLabel('Mês').selectOption('12');
  await filtro.getByRole('button', { name: /Filtrar/ }).click();
  const gabriela = page.getByRole('article', { name: 'Gabriela Demo Alves' });
  await expect(gabriela).toBeVisible();
  const ano = Number(hoje().slice(0, 4));
  await expect(gabriela).toContainText(`31/12 — ${ano - 1991} anos`);
  await filtro.getByLabel('Mês').selectOption('2');
  await filtro.getByRole('button', { name: /Filtrar/ }).click();
  await expect(page.getByRole('article', { name: 'Carla Exemplo Lima' })).toContainText('29/02');
  await expect(page.getByRole('article', { name: 'Gabriela Demo Alves' })).toHaveCount(0);

  const nova = page.context().waitForEvent('page');
  await page.getByRole('link', { name: /Exportar A4/ }).click();
  const cartaz = await nova;
  await cartaz.waitForLoadState();
  await expect(cartaz).toHaveURL(/\/app\/rh\/aniversariantes\/cartaz\?/);
  await expect(
    cartaz.frameLocator('iframe').first().locator('.bd-name:visible', { hasText: 'Carla Exemplo Lima' }),
  ).toBeVisible();
  await expect(cartaz.getByRole('button', { name: 'Imprimir / Salvar em PDF' })).toBeVisible();
  await cartaz.close();
  vigia.conferir();
  await page.context().close();
});

test('RH-36: comunicado com o editor — três gravações sem mexer não mudam o corpo', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await pelaMenu(page, '/app/rh/funcionarios', 'Comunicados');
  await page.getByRole('link', { name: /Novo comunicado/ }).click();
  const form = page.getByRole('form', { name: 'Novo Comunicado' });
  await form.getByRole('textbox', { name: /^Título/ }).fill(COMUNICADO);
  await form.getByLabel('Tipo', { exact: true }).selectOption({ label: 'Informativo' });
  await form.getByLabel('Resumo').fill('Teste do editor');
  const corpo = page.getByRole('textbox', { name: 'Corpo do comunicado' });
  const barra = page.locator('.doc-editor-wrap').filter({ has: corpo }).locator('.ql-toolbar');
  await corpo.click();
  // As listas de fonte e de tamanho começam por "Padrão", marcado onde o texto não tem os seus.
  const rotulo = (formato: string) =>
    barra
      .locator(`.ql-picker.ql-${formato} .ql-picker-label`)
      .evaluate((el) => getComputedStyle(el, '::before').content.replace(/^"|"$/g, ''));
  await expect.poll(() => rotulo('size')).toBe('Padrão');
  expect(await rotulo('font')).toBe('Padrão');
  await barra.locator('.ql-picker.ql-size .ql-picker-label').click();
  const primeiro = barra.locator('.ql-picker.ql-size .ql-picker-item').first();
  expect(await primeiro.getAttribute('data-value')).toBeNull();
  expect(await primeiro.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"Padrão"');
  await page.keyboard.press('Escape');
  await corpo.click();
  await page.keyboard.type('Texto com cor e fundo');
  await page.keyboard.press('Control+A');
  await escolherNaBarra(barra, 'ql-color', '#e60000');
  await escolherNaBarra(barra, 'ql-background', '#ffff00');
  // O cursor parado no fim da linha e o negrito clicado sem digitar nada.
  await page.keyboard.press('End');
  await barra.getByRole('button', { name: 'Negrito', exact: true }).click();
  await expect(form.getByLabel('Publicar agora')).toBeChecked();
  await expect(form.getByLabel('Exibir na Minha Área (portal)')).toBeChecked();
  await expect(form.getByLabel('Enviar por e-mail ao publicar')).not.toBeChecked();
  await form.getByRole('button', { name: 'Salvar comunicado' }).click();
  await expect(
    page.getByText(/^Comunicado publicado\. \d+ funcionário\(s\) notificado\(s\) no portal\.$/),
  ).toBeVisible();

  await page
    .locator('article', { hasText: COMUNICADO })
    .first()
    .getByRole('link', { name: /Ler completo/ })
    .click();
  await expect(page).toHaveURL(/\/app\/rh\/comunicados\/\d+$/);
  idComunicado = Number(/\/comunicados\/(\d+)$/.exec(page.url())?.[1]);
  const lido = async () =>
    (await chamarApi(page, 'GET', `/rh/comunicados/${idComunicado}/edicao`)).json as Edicao;
  const antes = (await lido()).comunicado;
  expect(antes.corpoTexto).toBe('Texto com cor e fundo');
  expect(antes.corpoHtml).toMatch(/color/);
  expect(antes.corpoHtml).toMatch(/background/);
  expect(antes.corpoHtml).not.toMatch(/ql-cursor|\uFEFF/);

  // Abrir, Editar e Salvar alterações sem mexer, três vezes: o corpo não muda.
  for (let i = 0; i < 3; i++) {
    await page.goto(`/app/rh/comunicados/${idComunicado}`);
    await page
      .getByRole('link', { name: /Editar/ })
      .first()
      .click();
    const edicao = page.getByRole('form', { name: 'Editar Comunicado' });
    await expect(page.getByRole('textbox', { name: 'Corpo do comunicado' })).toContainText(
      'Texto com cor e fundo',
    );
    await edicao.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.getByText('Comunicado atualizado.')).toBeVisible();
    expect((await lido()).comunicado, `gravação ${i + 1}`).toEqual(antes);
  }
  vigia.conferir();
  await page.context().close();
});

test('RH-48: não deve acontecer — o RH abre as denúncias', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page, [403]);
  await page.goto('/app/rh/funcionarios');
  await expect(menu(page).getByRole('link', { name: 'Comunicados', exact: true })).toBeVisible();
  await expect(menu(page).getByRole('link', { name: 'Denúncias', exact: true })).toHaveCount(0);
  await page.goto('/app/rh/denuncias');
  await expect(page.getByText(SEM_PERMISSAO).first()).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  expect((await chamarApi(page, 'GET', '/rh/denuncias')).status).toBe(403);
  vigia.conferir();
  await page.context().close();
});

// ---------------------------------------------------------- perfil funcionário

test('RH-41: comunicado no portal — o sino leva à leitura e o "Não lido" some', async ({ browser }) => {
  const page = await abrir(browser, BRUNO);
  const vigia = vigiarRh(page);
  // A notificação do RH-36 (link antigo do portal) leva à página de leitura nova.
  await page.getByRole('button', { name: 'Notificações' }).click();
  await page
    .getByRole('button', { name: new RegExp(`Comunicado: ${COMUNICADO.replace(/[()]/g, '\\$&')}`) })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/rh/comunicados/${idComunicado}/ler$`));
  await expect(page.getByRole('heading', { name: COMUNICADO })).toBeVisible();
  await expect(page.getByText('Texto com cor e fundo')).toBeVisible();

  await pelaMenu(page, '/app/rh/comunicados', 'Comunicados');
  const bemVindo = page.locator('article', { hasText: BEM_VINDO }).first();
  await expect(bemVindo.getByText('Não lido', { exact: true })).toBeVisible();
  await expect(
    page.locator('article', { hasText: COMUNICADO }).first().getByText('Não lido', { exact: true }),
  ).toHaveCount(0);
  await bemVindo.getByRole('link', { name: /Ler completo/ }).click();
  await expect(page).toHaveURL(/\/app\/rh\/comunicados\/\d+\/ler$/);
  await expect(page.getByRole('heading', { name: BEM_VINDO })).toBeVisible();
  await expect(page.getByText(/Todos os nomes, CPFs e registros são inventados/)).toBeVisible();
  await page.getByRole('link', { name: /Voltar aos comunicados/ }).click();
  await expect(page).toHaveURL(/\/app\/rh\/comunicados$/);
  await expect(page.locator('article', { hasText: BEM_VINDO }).first()).toBeVisible();
  await expect(page.locator('article').getByText('Não lido', { exact: true })).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

test('RH-44: canal anônimo — abrir, acompanhar sem login, a comissão lê sem identificação', async ({
  browser,
}) => {
  // Passos 1 e 2: o Bruno abre a denúncia; o recibo aparece uma vez.
  const bruno = await abrir(browser, BRUNO);
  const vigiaB = vigiarRh(bruno);
  const pedidosB = vigiarSemRastro(bruno);
  await bruno.goto('/app/canal/denuncia');
  const form = bruno.getByRole('form', { name: 'Abrir denúncia anônima' });
  await form.getByLabel('Categoria').selectOption({ label: 'Outro' });
  await form.getByLabel('Assunto').fill(ASSUNTO);
  await form.getByLabel('Relato').fill(RELATO);
  await expect(form.getByLabel('Quer se identificar? (opcional)')).toHaveValue('');
  const caixa = form.getByLabel('Li como o canal funciona e vou guardar o protocolo e a chave.');
  await form.getByRole('button', { name: 'Enviar denúncia' }).click();
  expect(await caixa.evaluate((el) => (el as HTMLInputElement).checkValidity())).toBe(false);
  await expect(bruno.getByText('Denúncia registrada')).toHaveCount(0);
  await caixa.check();
  await form.getByRole('button', { name: 'Enviar denúncia' }).click();
  await expect(bruno.getByText('Denúncia registrada')).toBeVisible();
  recibo.protocolo = await bruno.getByLabel('Protocolo').inputValue();
  recibo.chave = await bruno.getByLabel('Chave de acompanhamento').inputValue();
  expect(recibo.protocolo).toMatch(/^DEN-\d{4}-[2-9A-HJ-NP-Z]{6}$/);
  expect(recibo.chave).toMatch(/^[0-9a-f]{32}$/);
  expect(bruno.url()).not.toContain(recibo.protocolo);
  expect(await conferirSemRastro(pedidosB)).toBeGreaterThanOrEqual(1);
  await bruno.goto('/app/');
  await bruno.goBack();
  await expect(bruno.getByRole('form', { name: 'Abrir denúncia anônima' })).toBeVisible();
  await bruno.reload();
  await expect(bruno.getByRole('form', { name: 'Abrir denúncia anônima' })).toBeVisible();
  await expect(bruno.getByText('Denúncia registrada')).toHaveCount(0);
  await expect(bruno.locator('body')).not.toContainText(recibo.protocolo);
  vigiaB.conferir();
  await bruno.context().close();

  // Passo 3: sem login, pelo protocolo e pela chave.
  const anonimo = await semLogin(browser);
  const vigiaA = vigiarRh(anonimo);
  const pedidosA = vigiarSemRastro(anonimo);
  await anonimo.goto('/app/canal/acompanhar');
  const consulta = anonimo.getByRole('form', { name: 'Acompanhar denúncia' });
  await consulta.getByLabel('Protocolo').fill(recibo.protocolo);
  await consulta.getByLabel('Chave').fill(recibo.chave);
  await consulta.getByRole('button', { name: 'Consultar' }).click();
  await expect(anonimo.getByText(ASSUNTO)).toBeVisible();
  await expect(anonimo.getByText('Nova', { exact: true }).first()).toBeVisible();
  await expect(anonimo.getByText('Nenhuma mensagem.')).toBeVisible();
  await expect(anonimo.getByText(RELATO)).toHaveCount(0);

  // Passo 4: a comissão (admin) lê sem nada que identifique quem abriu.
  const admin = await abrir(browser, 'admin');
  const vigiaC = vigiarRh(admin);
  await pelaMenu(admin, '/app/rh/funcionarios', 'Denúncias');
  await expect(admin).toHaveURL(/\/app\/rh\/denuncias$/);
  await expect(admin.getByText('anônimas por construção')).toBeVisible();
  await admin.getByRole('link', { name: `Abrir a denúncia ${recibo.protocolo}` }).click();
  await expect(admin.getByText(RELATO)).toBeVisible();
  await expect(admin.getByText('Denunciante anônimo.')).toBeVisible();
  await expect(admin.locator('main')).not.toContainText('Bruno');
  await expect(admin.locator('main')).not.toContainText('000.000.002-72');

  // Passo 5: o denunciante responde sem login; aparece só a data.
  await anonimo.getByLabel('Responder à comissão').fill(RESPOSTA);
  await anonimo.getByRole('button', { name: 'Enviar' }).click();
  await expect(anonimo.getByRole('status').filter({ hasText: 'Mensagem enviada à comissão.' })).toBeVisible();
  await expect(anonimo.getByText(RESPOSTA)).toBeVisible();
  await expect(anonimo.getByText(/^Você · \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
  expect(await conferirSemRastro(pedidosA)).toBeGreaterThanOrEqual(2);
  vigiaA.conferir();
  await anonimo.context().close();

  // Passo 6: a linha com o balão e a resposta "Denunciante · data", sem a hora.
  await admin.goto('/app/rh/denuncias');
  const linha = admin.locator('tr', { hasText: recibo.protocolo });
  await expect(linha.getByTitle('Mensagem do denunciante aguardando resposta da comissão')).toBeVisible();
  await linha.getByRole('link', { name: `Abrir a denúncia ${recibo.protocolo}` }).click();
  // O balão é o menor bloco com a resposta e a linha "Denunciante · data"
  // (o próprio texto da resposta tem "denunciante", por isso a data no filtro).
  const balao = admin
    .locator('div', { has: admin.getByText(RESPOSTA, { exact: true }) })
    .filter({ hasText: /Denunciante\s+·\s+\d{2}\/\d{2}\/\d{4}/ })
    .last();
  await expect(balao).toBeVisible();
  await expect(balao).not.toContainText(/\d{2}:\d{2}/);
  vigiaC.conferir();
  await admin.context().close();
});

test('RH-47: não deve acontecer — funcionário abre telas da parte (c) pelo endereço', async ({ browser }) => {
  const page = await abrir(browser, BRUNO);
  const vigia = vigiarRh(page, [403]);
  for (const destino of [
    '/app/rh/denuncias',
    '/app/rh/aniversariantes',
    '/app/rh/recrutamento',
    '/app/rh/banco-de-talentos',
    '/app/rh/onboarding',
  ]) {
    await page.goto(destino);
    await expect(page.getByText(SEM_PERMISSAO).first(), destino).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(ASSUNTO);
  }
  for (const caminho of [
    '/rh/denuncias',
    '/rh/aniversariantes',
    '/rh/recrutamento/vagas',
    '/rh/banco-de-talentos',
    '/rh/onboarding',
  ])
    expect((await chamarApi(page, 'GET', caminho)).status, caminho).toBe(403);
  vigia.conferir();
  await page.context().close();
});

// ------------------------------------------------------- casos novos da migração

test('RH-60: pesquisa anônima — criar, responder e ver os resultados', async ({ browser }) => {
  const rh = await abrir(browser, 'teste.rh');
  const vigiaR = vigiarRh(rh);
  await pelaMenu(rh, '/app/rh/funcionarios', 'Pesquisas');
  await rh.getByRole('link', { name: /Nova pesquisa/ }).click();
  const form = rh.getByRole('form', { name: 'Nova pesquisa' });
  await form.getByRole('textbox', { name: /^Título/ }).fill(PESQUISA);
  await form.getByLabel('Status', { exact: true }).selectOption('ativa');
  await expect(form.getByLabel('Anônima (respostas sem identificação)')).toBeChecked();
  await form.getByLabel('Texto da pergunta 1').fill('Como avalia o ambiente?');
  await form.getByRole('listitem', { name: 'Pergunta 1' }).getByLabel('Obrigatória').check();
  await form.getByLabel('Tipo da nova pergunta').selectOption('yes_no');
  await form.getByRole('button', { name: 'Adicionar' }).click();
  await form.getByLabel('Texto da pergunta 2').fill('Recomendaria o hospital?');
  await form.getByRole('button', { name: 'Criar pesquisa' }).click();
  await expect(rh.getByText(/^Pesquisa criada com 2 pergunta\(s\)\./)).toBeVisible();
  vigiaR.conferir();

  const bruno = await abrir(browser, BRUNO);
  const vigiaB = vigiarRh(bruno);
  await pelaMenu(bruno, '/app/rh/comunicados', 'Pesquisas');
  await bruno
    .locator('article', { hasText: PESQUISA })
    .first()
    .getByRole('link', { name: /Responder/ })
    .click();
  await expect(bruno).toHaveURL(/\/app\/rh\/pesquisas\/\d+\/responder$/);
  const resp = bruno.getByRole('form', { name: 'Responder pesquisa' });
  await resp.getByRole('button', { name: 'Enviar respostas' }).click();
  await expect(resp.getByText('Esta pergunta é obrigatória.').first()).toBeVisible();
  const grupo = (n: number) => resp.getByRole('group', { name: new RegExp(`^${n}\\.`) });
  await grupo(1).getByText('4 estrela(s)').click({ force: true });
  await grupo(2).getByText('Sim', { exact: true }).click();
  await resp.getByRole('button', { name: 'Enviar respostas' }).click();
  await expect(bruno.getByText('Resposta registrada. Obrigado por participar!')).toBeVisible();
  await bruno.reload();
  await expect(bruno.getByText('Você já respondeu esta pesquisa. Obrigado pela participação!')).toBeVisible();
  vigiaB.conferir();
  await bruno.context().close();

  await rh.goto('/app/rh/pesquisas');
  await rh
    .locator('article', { hasText: PESQUISA })
    .first()
    .getByRole('link', { name: /Resultados/ })
    .click();
  await expect(rh.locator('.stat-card', { hasText: 'Participantes' }).locator('.stat-value')).toHaveText('1');
  await expect(rh.getByText('Resultados por pergunta')).toBeVisible();
  await expect(rh.locator('main')).not.toContainText('Bruno');
  vigiaR.conferir();
  await rh.context().close();
});

test('RH-61: vaga pública, candidatura, banco de talentos e exclusão pelo código', async ({ browser }) => {
  const rh = await abrir(browser, 'teste.rh');
  const vigiaR = vigiarRh(rh);
  await pelaMenu(rh, '/app/rh/funcionarios', 'Processos Seletivos');
  await rh.getByRole('link', { name: /Nova Vaga/ }).click();
  const form = rh.getByRole('form', { name: 'Nova vaga' });
  await form.getByLabel(/^Título da Vaga/).fill(VAGA);
  await form.getByLabel('Departamento', { exact: true }).selectOption({ label: 'Enfermagem' });
  await form.getByRole('button', { name: 'Criar Vaga' }).click();
  await expect(rh.getByText('Vaga criada com sucesso.')).toBeVisible();
  const kanban = rh.getByRole('region', { name: 'Etapas do processo' });
  await expect(kanban.getByRole('heading', { level: 2 })).toHaveText([
    'Inscritos',
    'Triagem',
    'Entrevista RH',
    'Teste Prático',
    'Entrevista Final',
    'Contratação',
  ]);
  const urlVaga = rh.url();

  // A candidata, sem login, pela lista pública.
  const pub = await semLogin(browser);
  const vigiaP = vigiarRh(pub);
  const fora: string[] = [];
  const origem = new URL(urlVaga).origin;
  pub.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith('data:') && !u.startsWith('blob:') && new URL(u).origin !== origem) fora.push(u);
  });
  await pub.goto('/app/publico/rh/vagas');
  await pub
    .getByRole('article', { name: VAGA })
    .getByRole('link', { name: /Candidatar-se/ })
    .click();
  const insc = pub.getByRole('form', { name: 'Formulário de inscrição' });
  const aberto = Date.now();
  await insc.getByLabel(/^Nome Completo/).fill(CANDIDATA.nome);
  await insc.getByLabel(/^E-mail/).fill(CANDIDATA.email);
  await insc.getByLabel('Área de Atuação').fill('Enfermagem');
  await insc.getByLabel('Experiência Profissional').fill('Experiência inventada em hospital de testes.');
  await insc.getByLabel(/Li e concordo com a/).check();
  const falta = 3200 - (Date.now() - aberto);
  if (falta > 0) await pub.waitForTimeout(falta);
  await insc.getByRole('button', { name: 'Enviar Candidatura' }).click();
  await expect(pub.getByText('Inscrição realizada com sucesso!')).toBeVisible();
  tokenCandidata = await pub.getByLabel('Seu código de acompanhamento:').inputValue();
  expect(tokenCandidata).toMatch(/^[0-9a-f]{32,}$/);
  await pub.getByRole('link', { name: /Acompanhar Candidatura/ }).click();
  const busca = pub.getByRole('search', { name: 'Acompanhar candidatura' });
  await busca.getByLabel('Código de acompanhamento').fill(tokenCandidata);
  await busca.getByRole('button', { name: 'Consultar' }).click();
  await expect(pub.getByRole('heading', { name: CANDIDATA.nome })).toBeVisible();
  await expect(pub.getByText(`Vaga: ${VAGA}`)).toBeVisible();

  // O RH move para a Triagem pelo teclado e reprova (confirmando).
  await rh.reload();
  const coluna = (nome: string) => kanban.getByRole('region', { name: nome, exact: true });
  const cartao = coluna('Inscritos').getByRole('article', { name: CANDIDATA.nome });
  await cartao.getByText('Mover para').focus();
  await rh.keyboard.press('Enter');
  await cartao
    .getByRole('group', { name: `Mover ${CANDIDATA.nome} para` })
    .getByRole('button', { name: 'Triagem' })
    .click();
  await expect(coluna('Triagem').getByRole('article', { name: CANDIDATA.nome })).toBeVisible();
  rh.once('dialog', (d) => void d.accept());
  await coluna('Triagem')
    .getByRole('button', { name: `Reprovar ${CANDIDATA.nome}` })
    .click();
  await expect(rh.getByText('Candidato avaliado com sucesso.')).toBeVisible();

  // Banco de talentos e o CSV.
  await pelaMenu(rh, '/app/rh/funcionarios', 'Banco de Talentos');
  const filtro = rh.getByRole('search', { name: 'Filtrar o banco de talentos' });
  await filtro.getByLabel('Buscar').fill('Candidata Roteiro');
  await filtro.getByRole('button', { name: 'Filtrar' }).click();
  await expect(rh.getByRole('link', { name: `Ver ${CANDIDATA.nome}` })).toBeVisible();
  const baixar = rh.waitForEvent('download');
  await rh.getByRole('button', { name: /Exportar/ }).click();
  const csv = readFileSync(await (await baixar).path(), 'utf8');
  expect(csv.split('\n')[0]).toBe('\uFEFFNome;E-mail;Telefone;Área;"Vaga Original";Status;Data');
  expect(csv).toContain(CANDIDATA.email);
  vigiaR.conferir();
  await rh.context().close();

  // A candidata exclui pelo código (LGPD); o código deixa de valer.
  vigiaP.conferir();
  const vigiaP2 = vigiarRh(pub, [404, 422]);
  await pub.reload();
  await busca.getByLabel('Código de acompanhamento').fill(tokenCandidata);
  await busca.getByRole('button', { name: 'Consultar' }).click();
  await expect(pub.getByRole('heading', { name: CANDIDATA.nome })).toBeVisible();
  await pub.getByText('Direito ao esquecimento (LGPD)').click();
  pub.once('dialog', (d) => void d.accept());
  await pub.getByRole('button', { name: /Excluir minha candidatura/ }).click();
  await expect(
    pub.getByText('Sua candidatura e dados pessoais foram removidos do nosso sistema.'),
  ).toBeVisible();
  await busca.getByLabel('Código de acompanhamento').fill(tokenCandidata);
  await busca.getByRole('button', { name: 'Consultar' }).click();
  await expect(pub.getByRole('alert')).toHaveText('Candidatura não encontrada. Verifique o código.');
  expect(fora, 'pedidos fora do domínio nas páginas públicas').toEqual([]);
  vigiaP2.conferir();
  await pub.context().close();
});

test('RH-62: onboarding — modelo, atribuição e checklist (o desligado não aparece)', async ({ browser }) => {
  const page = await abrir(browser, 'teste.rh');
  const vigia = vigiarRh(page);
  await pelaMenu(page, '/app/rh/funcionarios', 'Onboarding');
  await page.getByRole('link', { name: /Novo Template/ }).click();
  const form = page.getByRole('form', { name: 'Novo template' });
  await form.getByLabel(/^Nome do template/).fill(TEMPLATE);
  await form.getByLabel('Título do item 1').fill('Entregar crachá');
  await form.getByRole('button', { name: /Adicionar item/ }).click();
  await form.getByLabel('Título do item 2').fill('Assinar contrato');
  await form.getByRole('button', { name: /Criar Template/ }).click();
  await expect(page.getByText('Template criado com 2 itens.')).toBeVisible();

  await page.goto('/app/rh/onboarding');
  await page.getByRole('link', { name: /Atribuir Checklist/ }).click();
  const atr = page.getByRole('form', { name: 'Atribuir checklist' });
  const funcionarios = atr.getByLabel(/^Funcionario/);
  const opcaoElisa = funcionarios.locator('option', { hasText: ELISA });
  await expect(opcaoElisa).toHaveCount(1);
  expect((await funcionarios.locator('option').allTextContents()).some((o) => o.includes(IRIS))).toBe(false);
  await funcionarios.selectOption(await opcaoElisa.getAttribute('value'));
  await atr.getByLabel(/^Template/).selectOption({ label: `${TEMPLATE} (Onboarding)` });
  await atr.getByRole('button', { name: /Atribuir/ }).click();
  await expect(page.getByText('Checklist atribuido com 2 itens.')).toBeVisible();

  await page.goto('/app/rh/onboarding');
  await page.getByRole('link', { name: `Abrir o checklist de ${ELISA}` }).click();
  await expect(page.getByRole('heading', { name: `Checklist: ${ELISA}` })).toBeVisible();
  const barra = page.getByRole('progressbar').first();
  await expect(barra).toHaveAttribute('aria-label', '0 de 2 itens concluídos');
  await page.getByRole('button', { name: 'Marcar "Entregar crachá"' }).click();
  await expect(barra).toHaveAttribute('aria-label', '1 de 2 itens concluídos');
  await page.reload();
  await expect(page.getByRole('progressbar').first()).toHaveAttribute(
    'aria-label',
    '1 de 2 itens concluídos',
  );
  await semRolagemHorizontal(page);
  vigia.conferir();
  await page.context().close();
});

test('RH-63: a rotina do RH com o canal e os aniversários escreve só contagens', async ({ browser }) => {
  const comando = process.env.AMBIENTE_COMANDO_ROTINA;
  test.skip(!comando, 'sem AMBIENTE_COMANDO_ROTINA');
  const saida = execSync(comando!, { encoding: 'utf8' });
  expect(saida).toMatch(/canal: \d+ denúncia\(s\), \d+ resposta\(s\)/);
  expect(saida).toMatch(/aniversarios: \d+ aniversariante\(s\), \d+ aviso\(s\)/);
  expect(saida).not.toMatch(
    /\d{3}\.\d{3}\.\d{3}-\d{2}|@example\.com|DEN-\d{4}|inventad|Teste|Fictíci|Exemplo|Demo|Amostra|Roteiro/,
  );
  if (recibo.protocolo) expect(saida).not.toContain(recibo.protocolo);

  // Na hora seguinte ao RH-44 (AMBIENTE_ROTINA_HORA_SEGUINTE: o comando roda
  // depois da virada da hora — no ensaio local ele recua a hora cheia da
  // denúncia, no VPS a TI espera a hora seguinte): a rotina conta a denúncia e
  // a resposta e o admin (comissão) recebe o aviso no sino; o link antigo da
  // notificação leva à denúncia na tela nova, sem nada de quem abriu.
  if (process.env.AMBIENTE_ROTINA_HORA_SEGUINTE !== '1' || !recibo.protocolo) return;
  expect(saida).toMatch(/canal: 1 denúncia\(s\), 1 resposta\(s\), [1-9]\d* notificação\(ões\)/);
  const admin = await abrir(browser, 'admin');
  const vigia = vigiarRh(admin);
  await admin.getByRole('button', { name: 'Notificações' }).click();
  await admin
    .getByRole('button', { name: new RegExp(`Nova denúncia ${recibo.protocolo}`) })
    .first()
    .click();
  await expect(admin).toHaveURL(/\/app\/rh\/denuncias\/\d+$/);
  await expect(admin.getByText(RELATO)).toBeVisible();
  await expect(admin.getByText('Denunciante anônimo.')).toBeVisible();
  await expect(admin.locator('main')).not.toContainText('Bruno');
  vigia.conferir();
  await admin.context().close();
});
