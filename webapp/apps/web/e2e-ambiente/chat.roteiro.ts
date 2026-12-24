/**
 * Comunicação (chat) — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-chat.md: os mesmos códigos CHAT-01 a CHAT-20 de
 * docs/roteiro-de-testes/chat.md e os casos novos da migração total CHAT-21
 * e CHAT-22), executado PASSO A PASSO no ambiente de testes: as contas
 * teste.enfermagem, teste.ccih, teste.rh, teste.qualidade, admin,
 * teste.semacesso, a Ana e o Bruno, e os canais e mensagens fictícios do
 * `scripts/ambiente-testes.php`, num banco recém-zerado. Os casos rodam na
 * ordem do roteiro e mudam os dados como os testadores mudariam (o CHAT-03
 * edita a mensagem do CHAT-02, o CHAT-14 procura o canal do CHAT-13...). Só
 * HTTP: nenhuma leitura direta do banco, para o mesmo arquivo servir no VPS de
 * testes.
 *
 * O CHAT-05 espera o prazo de exclusão passar (1 minuto, o padrão do
 * ambiente). A Ana (CHAT-10) entra pela primeira vez com o CPF e a data de
 * nascimento e faz a troca obrigatória de senha; a senha nova é a
 * AMBIENTE_SENHA_NOVA (padrão: uma senha de teste).
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele).
 */
import { devices, expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { chamarApi, vigiar } from '../e2e/apoio/telas';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
/** O primeiro acesso da Ana é com a data de nascimento (docs/roteiro-de-testes/acesso.md, ACESSO-07). */
const SENHA_INICIAL_DA_ANA = '15031985';
const SENHA_NOVA_DA_ANA = process.env.AMBIENTE_SENHA_NOVA ?? 'Teste@2026-ana';
type Conta =
  | 'teste.enfermagem'
  | 'teste.ccih'
  | 'teste.rh'
  | 'teste.qualidade'
  | 'admin'
  | 'teste.semacesso'
  | '000.000.001-91'
  | '000.000.002-72';

const ENF = 'Teste Enfermagem (perfil fictício)';
const CCIH = 'Teste CCIH/SESMT (perfil fictício)';
const RH = 'Teste RH (perfil fictício)';
const QUALIDADE = 'Teste Qualidade (perfil fictício)';
const SEM_ACESSO = 'Você não tem acesso a este módulo. Solicite ao administrador.';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z0AswK4SAFXuAf8EPy+xAAAAAElFTkSuQmCC',
  'base64',
);

/** O que um caso deixa para o seguinte (a ordem do roteiro). */
const memoria: { canalPrivado?: number; anexo?: string } = {};

async function entrar(page: Page, conta: Conta, senha = SENHA): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(conta);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function abrir(browser: Browser, conta: Conta, celular = false): Promise<Page> {
  const contexto = await browser.newContext(
    celular
      ? { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }
      : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  );
  const page = await contexto.newPage();
  page.on('dialog', (d) => void d.accept());
  await entrar(page, conta);
  await expect(page).toHaveURL(/\/app\/?$/);
  return page;
}

const sidebar = (page: Page) => page.locator('#chatSidebar');
const compositor = (page: Page) => page.locator('#messageForm textarea');
const mensagem = (page: Page, texto: string): Locator => page.locator('.message').filter({ hasText: texto });
const sino = (page: Page) => page.locator('[data-teste="sino"]');
const listaDoSino = (page: Page) => page.locator('[data-teste="lista-do-sino"] .dropdown-item');
const menu = (page: Page): Locator => page.getByRole('complementary', { name: 'Menu: Comunicação' });

async function enviar(page: Page, texto: string): Promise<void> {
  const caixa = compositor(page);
  await caixa.click();
  await caixa.pressSequentially(texto);
  await caixa.press('Escape');
  await caixa.press('Enter');
  await expect(mensagem(page, texto).last()).not.toHaveClass(/message-pending/);
}

async function acao(page: Page, texto: string, nome: string): Promise<void> {
  const m = mensagem(page, texto).first();
  await m.hover();
  await m.getByRole('button', { name: nome, exact: true }).click();
}

async function abrirCanal(page: Page, nome: string): Promise<void> {
  await sidebar(page)
    .getByRole('link', { name: new RegExp(nome) })
    .first()
    .click();
  await expect(page.locator('.channel-title')).toContainText(nome);
}

async function abrirChatPeloInicio(page: Page): Promise<void> {
  await page.goto('/app/');
  await page
    .getByRole('link', { name: /Comunicação/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/chat/);
  await expect(page.locator('.channel-title')).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

test('CHAT-01: abrir o chat', async ({ browser }) => {
  const page = await abrir(browser, 'teste.enfermagem');
  const vigia = vigiar(page);
  await abrirChatPeloInicio(page);
  for (const item of ['Chat', 'Canais', 'Buscar mensagens']) {
    await expect(menu(page).getByRole('link', { name: item, exact: true })).toBeVisible();
  }
  await expect(sidebar(page).getByRole('link', { name: /Geral/ })).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: /Plantão da enfermagem/ })).toBeVisible();
  await page.getByLabel('Filtrar conversas').fill('plant');
  await expect(sidebar(page).getByRole('link', { name: /Geral/ })).toHaveCount(0);
  await page.getByLabel('Filtrar conversas').fill('');
  await abrirCanal(page, 'Geral');
  await expect(page.locator('.channel-header')).toContainText('Canal geral para toda a equipe');
  await expect(mensagem(page, 'Bem-vindos ao ambiente de testes! Aqui tudo é fictício.')).toBeVisible();
  await expect(mensagem(page, 'Lembrete: a campanha de vacinação (fictícia)')).toBeVisible();
  await expect(compositor(page)).toHaveAttribute('placeholder', 'Mensagem para #Geral');
  vigia.conferir();
  await page.context().close();
});

test('CHAT-02 ★: enviar mensagem num canal e ver chegar no outro navegador', async ({ browser }) => {
  const a = await abrir(browser, 'teste.enfermagem');
  const b = await abrir(browser, 'teste.ccih');
  const vigias = [vigiar(a), vigiar(b)];
  for (const p of [a, b]) {
    await p.goto('/app/chat');
    await abrirCanal(p, 'Plantão da enfermagem');
  }
  await enviar(a, 'Teste de mensagem do plantão');
  await expect(mensagem(a, 'Teste de mensagem do plantão').locator('.message-author')).toContainText(ENF);
  await expect(mensagem(b, 'Teste de mensagem do plantão')).toBeVisible({ timeout: 15_000 });
  await enviar(b, 'Recebido (teste)');
  await expect(mensagem(a, 'Recebido (teste)')).toBeVisible({ timeout: 15_000 });
  for (const v of vigias) v.conferir();
  for (const p of [a, b]) await p.context().close();
});

test('CHAT-03: editar a própria mensagem (e não a dos outros)', async ({ browser }) => {
  const page = await abrir(browser, 'teste.enfermagem');
  await page.goto('/app/chat');
  await abrirCanal(page, 'Plantão da enfermagem');
  await acao(page, 'Teste de mensagem do plantão', 'Editar');
  const edicao = page.getByRole('textbox', { name: 'Editar mensagem' });
  await edicao.fill('Teste de mensagem do plantão, corrigida');
  await edicao.press('Enter');
  const editada = mensagem(page, 'Teste de mensagem do plantão, corrigida');
  await expect(editada.locator('.message-edited')).toHaveText('(editada)');
  const outra = mensagem(page, 'Recebido (teste)');
  await outra.hover();
  await expect(outra.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
  await expect(outra.getByRole('button', { name: 'Excluir', exact: true })).toHaveCount(0);
  await page.context().close();
});

test('CHAT-04 e CHAT-21 ◆: excluir dentro do prazo some para todos e leva o anexo junto', async ({
  browser,
}) => {
  const a = await abrir(browser, 'teste.enfermagem');
  const b = await abrir(browser, 'teste.ccih');
  for (const p of [a, b]) {
    await p.goto('/app/chat');
    await abrirCanal(p, 'Plantão da enfermagem');
  }
  await a.locator('[data-teste="anexo-do-chat"]').setInputFiles({
    name: 'folha-em-branco.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await enviar(a, 'Mensagem para excluir (teste)');
  const comAnexo = mensagem(a, 'Mensagem para excluir (teste)');
  const src = await comAnexo.locator('img.msg-image-preview').getAttribute('src');
  expect(src).toMatch(/^\/app\/api\/chat\/anexos\/\d+$/);
  await expect(mensagem(b, 'Mensagem para excluir (teste)')).toBeVisible({ timeout: 15_000 });
  expect((await b.request.get(src!)).status()).toBe(200);
  await acao(a, 'Mensagem para excluir (teste)', 'Excluir');
  await expect(mensagem(a, 'Mensagem para excluir (teste)')).toHaveCount(0);
  await expect(mensagem(b, 'Mensagem para excluir (teste)')).toHaveCount(0, { timeout: 15_000 });
  // ◆ CHAT-21: o anexo da mensagem excluída saiu (o portal atual o deixava no disco)
  expect((await b.request.get(src!)).status()).toBe(404);
  for (const p of [a, b]) await p.context().close();
});

test('CHAT-05: depois do prazo, a mensagem não pode ser excluída', async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await abrir(browser, 'teste.enfermagem');
  await page.goto('/app/chat');
  await abrirCanal(page, 'Plantão da enfermagem');
  await enviar(page, 'Mensagem antiga (teste)');
  const m = mensagem(page, 'Mensagem antiga (teste)');
  await m.hover();
  await expect(m.getByRole('button', { name: 'Excluir', exact: true })).toBeVisible();
  const id = Number((await m.getAttribute('data-message-id')) ?? 0);
  await page.waitForTimeout(65_000);
  await page.mouse.move(0, 0);
  await m.hover();
  await expect(m.getByRole('button', { name: 'Excluir', exact: true })).toHaveCount(0);
  const r = await chamarApi(page, 'DELETE', `/chat/mensagens/${id}`);
  expect(r.status).toBe(403);
  expect(JSON.stringify(r.json)).toContain('Só é possível excluir mensagens até 1 minuto após o envio.');
  await page.context().close();
});

test('CHAT-06: reagir com emoji', async ({ browser }) => {
  const page = await abrir(browser, 'teste.ccih');
  await page.goto('/app/chat');
  await abrirCanal(page, 'Plantão da enfermagem');
  await acao(page, 'Passagem de plantão de teste: sem intercorrências.', 'Reagir');
  await page.getByRole('dialog', { name: 'Reagir com emoji' }).getByRole('button', { name: /^👍/ }).click();
  const selo = mensagem(page, 'Passagem de plantão de teste').locator('.reaction-badge');
  await expect(selo).toHaveAccessibleName(`👍 1: ${CCIH}`);
  await selo.click();
  await expect(selo).toHaveCount(0);
  await page.context().close();
});

test('CHAT-07: responder em thread e citar', async ({ browser }) => {
  const a = await abrir(browser, 'teste.ccih');
  const b = await abrir(browser, 'teste.enfermagem');
  await a.goto('/app/chat');
  await abrirCanal(a, 'Plantão da enfermagem');
  await acao(a, 'Passagem de plantão de teste', 'Responder em thread');
  const painel = a.locator('#chatPanel');
  await expect(painel.getByRole('heading', { name: 'Thread' })).toBeVisible();
  const resposta = painel.getByRole('textbox', { name: 'Responder na thread' });
  await resposta.pressSequentially('Resposta na thread (teste)');
  await resposta.press('Enter');
  await expect(a.locator('#threadReplies')).toContainText('Resposta na thread (teste)');
  await a.keyboard.press('Escape');
  await b.goto('/app/chat');
  await abrirCanal(b, 'Plantão da enfermagem');
  await expect(mensagem(b, 'Passagem de plantão de teste').first().locator('.thread-link')).toHaveText(
    '1 resposta',
    { timeout: 15_000 },
  );
  await expect(sino(b)).toHaveAccessibleName(/não lida/, { timeout: 15_000 });
  await sino(b).click();
  await expect(listaDoSino(b).first()).toContainText(
    `${CCIH} respondeu sua mensagem em #Plantão da enfermagem`,
  );
  await b.keyboard.press('Escape');
  await acao(a, 'Recebido (teste)', 'Citar');
  await expect(compositor(a)).toHaveValue(`> ${CCIH}: Recebido (teste)\n`);
  await compositor(a).pressSequentially('Citando (teste)');
  await compositor(a).press('Enter');
  await expect(mensagem(a, 'Citando (teste)').locator('.quote-line')).toContainText('Recebido (teste)');
  for (const p of [a, b]) await p.context().close();
});

test('CHAT-08: mencionar uma pessoa; o sino leva à mensagem', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh');
  const b = await abrir(browser, 'teste.qualidade');
  await a.goto('/app/chat');
  await abrirCanal(a, 'Geral');
  await enviar(a, '@teste.qualidade pode conferir? (teste)');
  await b.goto('/app/');
  await expect(sino(b)).toHaveAccessibleName(/não lida/, { timeout: 15_000 });
  await sino(b).click();
  const aviso = listaDoSino(b).filter({ hasText: `${RH} mencionou você em #Geral` });
  await aviso.click();
  // o link gravado é o da lista do chat do PHP: o tradutor marca `entrar=0`
  // (não entra em canal pelo link; fid1-02, XC35) e leva o `#msg-N`.
  await expect(b).toHaveURL(/\/app\/chat\/canal\/\d+\?entrar=0#msg-\d+$/);
  await expect(mensagem(b, 'pode conferir? (teste)')).toHaveClass(/message-highlight/);
  for (const p of [a, b]) await p.context().close();
});

test('CHAT-09: mensagem direta', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh');
  const b = await abrir(browser, 'teste.qualidade');
  await a.goto('/app/chat');
  await abrirCanal(a, QUALIDADE.split(' (')[0]!);
  await expect(
    mensagem(a, 'Oi! Pode revisar o POP de higienização das mãos? (mensagem fictícia)'),
  ).toBeVisible();
  await expect(compositor(a)).toHaveAttribute('placeholder', `Mensagem para ${QUALIDADE}`);
  await enviar(a, 'Resposta direta (teste)');
  await b.goto('/app/');
  await expect(sino(b)).toHaveAccessibleName(/não lida/, { timeout: 15_000 });
  await sino(b).click();
  const avisoDaDireta = listaDoSino(b)
    .filter({ hasText: `${RH} enviou uma mensagem` })
    .first();
  // ◆ XC39 (LGPD): o aviso não traz o texto da mensagem.
  await expect(avisoDaDireta).not.toContainText('Resposta direta (teste)');
  await avisoDaDireta.click();
  await expect(mensagem(b, 'Resposta direta (teste)')).toBeVisible();
  for (const p of [a, b]) await p.context().close();
});

test('CHAT-10: nova mensagem direta com outra pessoa (a Ana, no primeiro acesso)', async ({ browser }) => {
  const a = await abrir(browser, 'teste.enfermagem');
  await a.goto('/app/chat');
  await a.getByRole('button', { name: 'Nova mensagem direta' }).click();
  const janela = a.getByRole('dialog', { name: 'Nova mensagem direta' });
  await janela.getByRole('textbox', { name: 'Buscar pessoa por nome ou e-mail' }).fill('Ana');
  await janela.getByRole('link', { name: /Ana Teste da Silva/ }).click();
  await expect(a).toHaveURL(/\/app\/chat\/canal\/\d+$/);
  await expect(a.locator('.channel-title')).toContainText('Ana Teste da Silva');
  await enviar(a, 'Olá, Ana (teste)');

  const contexto = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const b = await contexto.newPage();
  await entrar(b, '000.000.001-91', SENHA_INICIAL_DA_ANA);
  await expect(b).toHaveURL(/\/app\/trocar-senha/);
  await b.getByLabel('Nova senha', { exact: true }).fill(SENHA_NOVA_DA_ANA);
  await b.getByLabel('Confirme a nova senha').fill(SENHA_NOVA_DA_ANA);
  await b.getByRole('button', { name: 'Salvar nova senha' }).click();
  await expect(b).toHaveURL(/\/app\/?$/);
  await expect(sino(b)).toHaveAccessibleName(/não lida/, { timeout: 15_000 });
  await abrirChatPeloInicio(b);
  await abrirCanal(b, 'Teste Enfermagem');
  await expect(mensagem(b, 'Olá, Ana (teste)').last()).toBeVisible();
  await a.context().close();
  await contexto.close();
});

test('CHAT-11: anexar arquivo; quem participa abre', async ({ browser }) => {
  const a = await abrir(browser, 'teste.enfermagem');
  await a.goto('/app/chat');
  await abrirCanal(a, 'Plantão da enfermagem');
  await a.getByRole('button', { name: 'Anexar arquivo' }).isVisible();
  await a.locator('[data-teste="anexo-do-chat"]').setInputFiles({
    name: 'folha-em-branco.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await compositor(a).press('Enter');
  const img = a.locator('img.msg-image-preview[alt="folha-em-branco.png"]').last();
  memoria.anexo = (await img.getAttribute('src')) ?? undefined;
  expect(memoria.anexo).toMatch(/^\/app\/api\/chat\/anexos\/\d+$/);
  expect((await a.request.get(memoria.anexo!)).status()).toBe(200);
  const b = await abrir(browser, 'teste.ccih');
  expect((await b.request.get(memoria.anexo!)).status()).toBe(200);
  for (const p of [a, b]) await p.context().close();
});

test('CHAT-12: explorar canais e entrar num canal público', async ({ browser }) => {
  const page = await abrir(browser, 'teste.enfermagem');
  await page.goto('/app/chat');
  await menu(page).getByRole('link', { name: 'Canais', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Explorar canais');
  await expect(page.getByText('Canais públicos da organização.', { exact: false })).toBeVisible();
  for (const nome of ['Geral', 'Plantão da enfermagem']) {
    await expect(
      page.locator('.card').filter({ hasText: nome }).getByRole('link', { name: /Abrir/ }),
    ).toBeVisible();
  }
  await page
    .locator('.card')
    .filter({ hasText: 'Manutenção' })
    .getByRole('button', { name: 'Entrar' })
    .click();
  await expect(page.locator('.channel-title')).toContainText('Manutenção');
  await expect(mensagem(page, 'O gerador passa pelo teste mensal no dia 31 (exemplo).')).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: /Manutenção/ })).toBeVisible();
  await page.context().close();
});

test('CHAT-13: criar canal privado', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh');
  await a.goto('/app/chat/canais');
  await a.getByRole('link', { name: 'Novo canal' }).click();
  await a.getByLabel('Nome do canal').fill('teste-privado-rh');
  await a.getByLabel('Tipo').selectOption('private');
  await a.getByLabel('Descrição').fill('Canal privado de teste (fictício)');
  await a.getByLabel('Adicionar membros').selectOption({ label: `${QUALIDADE} (Analista da qualidade)` });
  await a.getByRole('button', { name: 'Criar canal' }).click();
  await expect(a.getByText('Canal criado com sucesso.')).toBeVisible();
  await expect(a.locator('.channel-title')).toContainText('teste-privado-rh');
  memoria.canalPrivado = Number(/canal\/(\d+)/.exec(a.url())![1]);
  await enviar(a, 'Mensagem privada de teste');
  const b = await abrir(browser, 'teste.qualidade');
  await b.goto('/app/chat');
  await abrirCanal(b, 'teste-privado-rh');
  await expect(mensagem(b, 'Mensagem privada de teste')).toBeVisible();
  for (const p of [a, b]) await p.context().close();
});

test('CHAT-14: não deve acontecer — ver canal privado de que não participa', async ({ browser }) => {
  const page = await abrir(browser, 'teste.enfermagem');
  await page.goto('/app/chat');
  await expect(sidebar(page).getByRole('link', { name: /teste-privado-rh/ })).toHaveCount(0);
  await page.goto('/app/chat/canais');
  await expect(page.getByText('teste-privado-rh')).toHaveCount(0);
  await page.goto(`/app/chat/canal/${memoria.canalPrivado}`);
  await expect(page.getByText('Canal não encontrado ou você não participa dele.')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/chat$/);
  await expect(mensagem(page, 'Mensagem privada de teste')).toHaveCount(0);
  const r = await chamarApi(page, 'GET', `/chat/canais/${memoria.canalPrivado}/mensagens`);
  expect([403, 404]).toContain(r.status);
  await page.context().close();
});

test('CHAT-15: buscar mensagens só onde participa', async ({ browser }) => {
  const page = await abrir(browser, 'teste.enfermagem');
  await page.goto('/app/chat');
  await menu(page).getByRole('link', { name: 'Buscar mensagens', exact: true }).click();
  await expect(
    page.getByText('A busca de mensagens considera apenas os canais e conversas de que você participa.'),
  ).toBeVisible();
  const campo = page.getByRole('searchbox', { name: 'Buscar mensagens, pessoas ou canais' });
  await campo.fill('plantão');
  await campo.press('Enter');
  await expect(
    page.locator('.search-result-item').filter({ hasText: 'Plantão da enfermagem' }).first(),
  ).toBeVisible();
  await campo.fill('privada');
  await campo.press('Enter');
  await expect(page.getByText('Nenhum resultado para "privada".')).toBeVisible();
  await page.context().close();
});

test('CHAT-16: status e favoritos', async ({ browser }) => {
  const a = await abrir(browser, 'teste.enfermagem');
  const b = await abrir(browser, 'teste.ccih');
  await a.goto('/app/chat');
  await abrirCanal(a, 'Plantão da enfermagem');
  await a.getByRole('combobox', { name: 'Meu status' }).selectOption({ label: 'Não perturbe' });
  await b.goto('/app/chat');
  await abrirCanal(b, 'Plantão da enfermagem');
  await b.getByRole('button', { name: /^Membros \(\d+\)$/ }).click();
  const linha = b.locator('#chatPanel li, #chatPanel .member-item').filter({ hasText: ENF }).first();
  await expect(linha.locator('.dm-status')).toHaveAttribute('title', 'Não perturbe', { timeout: 40_000 });
  const estrela = a.getByRole('button', { name: 'Favorito' });
  await estrela.click();
  await expect(estrela).toHaveAttribute('aria-pressed', 'true');
  await expect(
    a.locator('[data-section="favorites"]').getByRole('link', { name: /Plantão da enfermagem/ }),
  ).toBeVisible();
  await a.getByRole('combobox', { name: 'Meu status' }).selectOption({ label: 'Disponível' });
  for (const p of [a, b]) await p.context().close();
});

test('CHAT-17: mensagens fixadas (moderação)', async ({ browser }) => {
  const adm = await abrir(browser, 'admin');
  await adm.goto('/app/chat');
  await abrirCanal(adm, 'Geral');
  await acao(adm, 'Lembrete: a campanha de vacinação (fictícia)', 'Fixar');
  await adm.getByRole('button', { name: 'Mensagens fixadas (1)' }).click();
  await expect(adm.locator('#chatPanel')).toContainText('Lembrete: a campanha de vacinação (fictícia)');
  const rh = await abrir(browser, 'teste.rh');
  await rh.goto('/app/chat');
  await abrirCanal(rh, 'Geral');
  const m = mensagem(rh, 'Lembrete: a campanha de vacinação (fictícia)');
  await m.hover();
  await expect(m.getByRole('button', { name: 'Fixar', exact: true })).toHaveCount(0);
  await expect(m.getByRole('button', { name: 'Desafixar', exact: true })).toHaveCount(0);
  await adm.keyboard.press('Escape');
  await acao(adm, 'Lembrete: a campanha de vacinação (fictícia)', 'Desafixar');
  await expect(adm.getByRole('button', { name: 'Mensagens fixadas', exact: true })).toBeVisible();
  for (const p of [adm, rh]) await p.context().close();
});

test('CHAT-18: não deve acontecer — perfil sem chat abre o módulo', async ({ browser }) => {
  const page = await abrir(browser, 'teste.semacesso');
  await expect(page.getByRole('link', { name: /Comunicação/ })).toHaveCount(0);
  await page.goto('/app/chat');
  await expect(page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(page.getByText(SEM_ACESSO)).toBeVisible();
  const r = await chamarApi(page, 'GET', '/chat/canais');
  expect(r.status).toBe(403);
  await page.context().close();
});

test('CHAT-19: funcionário no chat', async ({ browser }) => {
  const page = await abrir(browser, '000.000.002-72');
  await abrirChatPeloInicio(page);
  await expect(sidebar(page).getByRole('link', { name: /Geral/ })).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: /Manutenção/ })).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: /Plantão da enfermagem/ })).toHaveCount(0);
  await page.goto('/app/chat/canais');
  await expect(
    page
      .locator('.card')
      .filter({ hasText: 'Plantão da enfermagem' })
      .getByRole('button', { name: 'Entrar' }),
  ).toBeVisible();
  await page.context().close();
});

test('CHAT-20 e CHAT-22 ◆: chat no celular; link de imagem externa não carrega', async ({ browser }) => {
  const cel = await abrir(browser, 'teste.enfermagem', true);
  const pc = await abrir(browser, 'teste.ccih');
  const vigia = vigiar(cel);
  await cel.goto('/app/chat');
  await cel.locator('.channel-header').getByRole('button', { name: 'Abrir lista de conversas' }).click();
  await sidebar(cel)
    .getByRole('link', { name: /Plantão da enfermagem/ })
    .first()
    .click();
  await expect(cel.locator('.channel-title')).toContainText('Plantão da enfermagem');
  await expect(compositor(cel)).toBeInViewport();
  await cel.locator('[data-teste="anexo-do-chat"]').setInputFiles({
    name: 'folha-celular.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await enviar(cel, 'Do celular (teste) https://example.com/foto.png');
  const largura = await cel.evaluate(() => document.documentElement.scrollWidth);
  expect(largura).toBeLessThanOrEqual(390);
  await pc.goto('/app/chat');
  await abrirCanal(pc, 'Plantão da enfermagem');
  const noPc = mensagem(pc, 'Do celular (teste)');
  await expect(noPc.locator('img.msg-image-preview')).toHaveAttribute('alt', 'folha-celular.png', {
    timeout: 15_000,
  });
  // ◆ CHAT-22: o endereço de imagem de fora vira só link (o portal atual embutia a imagem)
  await expect(noPc.getByRole('link', { name: 'https://example.com/foto.png' })).toBeVisible();
  await expect(noPc.locator('img[src^="https://"]')).toHaveCount(0);
  vigia.conferir();
  for (const p of [cel, pc]) await p.context().close();
});
