/**
 * Conta e Administração — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-administracao.md: os casos de
 * docs/roteiro-de-testes/acesso.md e administracao.md com os mesmos códigos,
 * e o ACESSO-35), executado PASSO A PASSO no ambiente de testes: as contas e
 * os dados fictícios do `scripts/ambiente-testes.php`, num banco recém-zerado.
 * Os casos rodam na ordem do roteiro e mudam os dados como os testadores
 * fariam (as travas ficam no fim). Só HTTP: nenhuma leitura direta do banco,
 * para o mesmo arquivo servir no VPS de testes.
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele). Dois casos
 * dependem do que a TI faz fora do navegador:
 *  - ADM-12: AMBIENTE_COMANDO_CONTAS é o comando das contas de administrador
 *    (no VPS, `sudo unificar-contas`; numa rodada local, `node
 *    apps/api/dist/contas.js` com o banco no ambiente). Sem ele, o caso
 *    confere só a tela e pula os passos do comando.
 *  - ACESSO-29 a ACESSO-31: só com o Moodle de testes ligado no app
 *    (AMBIENTE_MOODLE=1); o ACESSO-28 só com ele desligado. O ACESSO-32 pede
 *    o Moodle de homologação e fica para a TI.
 * As esperas de 15 minutos das travas não são feitas aqui.
 */
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
const COMANDO_CONTAS = process.env.AMBIENTE_COMANDO_CONTAS ?? '';
const MOODLE = process.env.AMBIENTE_MOODLE === '1';
const NOME_DO_AMBIENTE = 'Hospital Fictício — AMBIENTE DE TESTES';
const RESTRITO = 'Acesso restrito aos administradores da plataforma.';
const INVALIDAS = 'Credenciais inválidas.';
const BLOQUEADO = 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
const TROCA = 'Você precisa definir uma nova senha antes de continuar.';
const AJUDA =
  'Não consegue entrar? Depois de algumas tentativas erradas, o acesso fica bloqueado por alguns minutos. Se continuar sem conseguir, procure o RH.';
const DA2 =
  'Contas de administrador são alteradas pelo comando do servidor (unificar-contas), não por esta tela. Peça ao responsável pelo servidor.';
const SEM_MODULO = 'Você não tem acesso a este módulo. Solicite ao administrador.';

// Serial, na ordem do roteiro; o tempo largo cobre as esperas do teto de
// entradas por minuto (comRitmo) e dos passos do 2FA.
test.describe.configure({ mode: 'serial', timeout: 300_000 });

// ---------------------------------------------------------------------------
// Gestos
// ---------------------------------------------------------------------------

interface Aberto {
  page: Page;
  contexto: BrowserContext;
  /** Pedidos para outra origem: a lista tem de ficar vazia. */
  fora: string[];
  /** Erros do console. */
  erros: string[];
  /** Respostas 4xx/5xx: "status caminho". */
  recusas: string[];
}

async function abrir(
  browser: Browser,
  login: string | null,
  opcoes: { largura?: number } = {},
): Promise<Aberto> {
  const contexto = await browser.newContext(
    opcoes.largura
      ? { viewport: { width: opcoes.largura, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1366, height: 768 } },
  );
  const origem = new URL(test.info().project.use.baseURL ?? 'http://localhost').origin;
  const fora: string[] = [];
  const erros: string[] = [];
  const recusas: string[] = [];
  contexto.on('request', (r) => {
    const u = new URL(r.url());
    if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== origem) fora.push(u.host);
  });
  const page = await contexto.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') erros.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) recusas.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  page.on('dialog', (d) => void d.accept());
  if (login) await entrar(page, login);
  return { page, contexto, fora, erros, recusas };
}

/**
 * Faz o gesto e, se o teto de entradas por minuto do endereço recusar
 * (`muitas_requisicoes`, RATE_LIMIT_LOGIN_PER_MIN), espera a janela e repete:
 * o roteiro entra dezenas de vezes em poucos minutos, coisa que um testador
 * digitando não faz. A trava da conta ("Muitas tentativas...", `bloqueado`)
 * não é repetida: é o que os casos conferem.
 */
async function comRitmo(page: Page, caminho: RegExp, gesto: () => Promise<void>): Promise<void> {
  for (let vez = 0; vez < 3; vez++) {
    const resposta = page.waitForResponse(
      (r) => caminho.test(new URL(r.url()).pathname) && r.request().method() === 'POST',
    );
    await gesto();
    const r = await resposta;
    if (r.status() !== 429) return;
    const corpo = (await r.json().catch(() => ({}))) as { erro?: string };
    if (corpo.erro !== 'muitas_requisicoes') return;
    await page.waitForTimeout(61_000);
  }
  throw new Error('teto de entradas por minuto: recusado três vezes seguidas');
}

/** Preenche a entrada e clica em Entrar (não confere o resultado). */
async function tentar(page: Page, login: string, senha: string): Promise<void> {
  if (!/\/app\/entrar/.test(page.url())) await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(login);
  await page.getByLabel('Senha').fill(senha);
  await comRitmo(page, /\/api\/auth\/login$/, () => page.getByRole('button', { name: 'Entrar' }).click());
}

async function verificarCodigo(page: Page, codigo: string): Promise<void> {
  await page.getByLabel('Código').fill(codigo);
  await comRitmo(page, /\/api\/auth\/2fa$/, () => page.getByRole('button', { name: 'Verificar' }).click());
}

async function entrar(page: Page, login: string, senha = SENHA, destino = /\/app\/?$/): Promise<void> {
  await tentar(page, login, senha);
  await expect(page).toHaveURL(destino);
}

/** A recusa na tela de entrada (o alerta vermelho), depois de uma tentativa. */
async function recusa(page: Page, login: string, senha: string, texto: string): Promise<void> {
  const antes = await page.locator('.alert-danger').count();
  await tentar(page, login, senha);
  const alerta = page.locator('.alert-danger');
  if (antes > 0) await expect(alerta).toHaveCount(1);
  await expect(alerta).toHaveText(texto);
  await expect(page).toHaveURL(/\/app\/entrar/);
}

async function menuDoNome(page: Page): Promise<Locator> {
  await page.locator('.portal-topbar .dropdown-toggle').click();
  return page.locator('.portal-topbar ul.dropdown-menu');
}

async function sair(page: Page): Promise<void> {
  const menu = await menuDoNome(page);
  await menu.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/app\/entrar/);
}

const aviso = (page: Page, texto: string | RegExp): Locator =>
  page.locator('.portal-avisos .alert').filter({ hasText: texto });

const lateral = (page: Page) => page.getByRole('complementary', { name: 'Menu: Administração' });

async function irParaAdmin(page: Page, item?: string): Promise<void> {
  await page.goto('/app/');
  const menu = await menuDoNome(page);
  await menu.getByRole('link', { name: 'Administração' }).click();
  await expect(page).toHaveURL(/\/app\/admin$/);
  if (item) await lateral(page).getByRole('link', { name: item, exact: true }).click();
}

/**
 * Os erros do console que não são o 4xx de uma recusa que o caso provoca de
 * propósito (o Chromium escreve "status of 401" para cada resposta recusada:
 * a sondagem da sessão na entrada, a senha errada, a tela sem permissão).
 * Uma resposta 5xx nunca é aceita.
 */
function conferirConsole(a: Aberto): void {
  expect(
    a.recusas.filter((r) => r.startsWith('5')),
    'respostas 5xx',
  ).toEqual([]);
  const porStatus = new Map<string, number>();
  for (const r of a.recusas) {
    const s = r.slice(0, 3);
    porStatus.set(s, (porStatus.get(s) ?? 0) + 1);
  }
  const sobra = a.erros.filter((e) => {
    const status = /status of (\d{3})/.exec(e)?.[1];
    const n = status ? (porStatus.get(status) ?? 0) : 0;
    if (status && n > 0) {
      porStatus.set(status, n - 1);
      return false;
    }
    return true;
  });
  expect(sobra, 'erros no console').toEqual([]);
  expect(a.fora, 'pedidos para fora do domínio').toEqual([]);
}

async function fechar(a: Aberto): Promise<void> {
  conferirConsole(a);
  await a.contexto.close();
}

async function semRolagemDeLado(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  const { largura, janela } = await page.evaluate(() => ({
    largura: document.documentElement.scrollWidth,
    janela: window.innerWidth,
  }));
  expect(largura, 'rolagem para o lado').toBeLessThanOrEqual(janela);
}

const cartoes = (page: Page) => page.locator('.portal-module-card');

/** Troca obrigatória (a tela "Alterar senha" do app). */
async function trocarObrigatoria(page: Page, nova: string, confirmacao = nova): Promise<void> {
  await page.getByLabel('Nova senha', { exact: true }).fill(nova);
  await page.getByLabel('Confirme a nova senha').fill(confirmacao);
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
}

/** Troca da própria senha em Senha e 2FA. */
async function trocarPropria(page: Page, atual: string, nova: string): Promise<void> {
  await page.getByLabel('Senha atual').fill(atual);
  await page.getByLabel('Nova senha (mín. 8 caracteres)').fill(nova);
  await page.getByLabel('Confirmar nova senha').fill(nova);
  await page.getByRole('button', { name: 'Alterar senha' }).click();
}

/** Busca na lista de usuários e devolve a linha da pessoa. */
async function buscarUsuario(page: Page, busca: string): Promise<void> {
  await page.getByLabel('Buscar por nome, e-mail ou usuário').fill(busca);
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(new RegExp(`busca=${encodeURIComponent(busca).replace(/\./g, '\\.')}`));
}

const linha = (page: Page, nome: string) =>
  page.locator('[data-teste="lista-usuarios"] tr').filter({ hasText: nome });

async function abrirFicha(page: Page, nome: string, busca: string): Promise<void> {
  await irParaAdmin(page, 'Usuários');
  await buscarUsuario(page, busca);
  await page.getByRole('link', { name: `Permissões de ${nome}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Permissões — ${nome}` })).toBeVisible();
}

async function abrirGrupo(page: Page, nome: string): Promise<void> {
  await irParaAdmin(page, 'Grupos de permissões');
  await page.getByRole('link', { name: `Editar o grupo ${nome}` }).click();
  await expect(page.locator('#grupo-nome')).toHaveValue(nome);
}

async function salvarFicha(page: Page, ...esperados: string[]): Promise<void> {
  await page.getByRole('button', { name: 'Salvar permissões' }).click();
  for (const t of esperados) await expect(aviso(page, t).last()).toBeVisible();
}

async function meusAcessos(page: Page): Promise<string> {
  await page.goto('/app/perfil');
  await expect(page.getByText('Meus acessos')).toBeVisible();
  return (await page.locator('main').innerText()).replace(/\s+/g, ' ');
}

/** A sessão caiu enquanto a tela estava aberta: o aviso e o caminho de volta à entrada. */
async function sessaoEncerrada(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Sessão encerrada' })).toBeVisible();
  await expect(page.getByText('Sua sessão expirou. Entre novamente.')).toBeVisible();
  await expect(page.getByText('Sua sessão terminou.')).toBeVisible();
  await page.getByRole('link', { name: 'Entrar de novo', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/entrar/);
}

/** O status da resposta da API ao gesto (para mensagens repetidas, que a tela mostra uma vez só). */
async function statusDe(page: Page, caminho: RegExp, gesto: () => Promise<void>): Promise<number> {
  const resposta = page.waitForResponse(
    (r) => caminho.test(new URL(r.url()).pathname) && r.request().method() !== 'GET',
  );
  await gesto();
  return (await resposta).status();
}

/** TOTP (RFC 6238: SHA-1, 6 dígitos, 30 s) de uma chave em base32. */
function codigoTotp(chave: string, passo: number): string {
  const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of chave.replace(/[\s=]/g, '').toUpperCase())
    bits += alfabeto.indexOf(c).toString(2).padStart(5, '0');
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const h = createHmac('sha1', Buffer.from(bytes)).update(contador).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, '0');
}

const passoAgora = () => Math.floor(Date.now() / 30_000);

/** Um código de um passo ainda não usado (o servidor recusa o mesmo passo duas vezes). */
async function codigoNovo(chave: string, usado: number): Promise<{ codigo: string; passo: number }> {
  while (passoAgora() <= usado) await new Promise((r) => setTimeout(r, 500));
  const passo = passoAgora();
  return { codigo: codigoTotp(chave, passo), passo };
}

function comandoContas(acao: string, login: string): void {
  execFileSync('sh', ['-c', `${COMANDO_CONTAS} ${acao} ${login}`], { stdio: 'pipe' });
}

// ---------------------------------------------------------------------------
// Entrada (qualquer pessoa)
// ---------------------------------------------------------------------------

test('ACESSO-01 · Tela de entrada', async ({ browser }) => {
  const a = await abrir(browser, null);
  await a.page.goto('/app');
  await expect(a.page).toHaveURL(/\/app\/entrar$/);
  await expect(a.page).toHaveTitle(`Entrar — ${NOME_DO_AMBIENTE}`);
  await expect(a.page.getByLabel('CPF, e-mail ou usuário')).toBeVisible();
  await expect(a.page.getByLabel('Senha')).toBeVisible();
  await expect(a.page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  await expect(a.page.getByRole('link', { name: 'Esqueci minha senha' })).toBeVisible();
  await expect(a.page.getByText(AJUDA)).toBeVisible();
  await fechar(a);
});

test('ACESSO-02 · Entrar com usuário e senha', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh');
  await expect(a.page.getByRole('heading', { level: 1, name: 'Olá, Teste 👋' })).toBeVisible();
  await expect(a.page.getByText('Escolha um módulo para começar.')).toBeVisible();
  await expect(cartoes(a.page)).toHaveCount(1);
  await expect(cartoes(a.page)).toContainText('Documentos');
  await expect(a.page.locator('.portal-topbar')).toContainText('Teste RH (perfil fictício)');
  await fechar(a);
});

test('ACESSO-03 · Entrar pelo e-mail', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh@teste.invalid');
  await expect(a.page.locator('.portal-topbar')).toContainText('Teste RH (perfil fictício)');
  await expect(cartoes(a.page)).toContainText('Documentos');
  await fechar(a);
});

test('ACESSO-04 · Senha errada', async ({ browser }) => {
  const a = await abrir(browser, null);
  await recusa(a.page, 'teste.rh', 'SenhaErrada1', INVALIDAS);
  await expect(a.page.getByLabel('CPF, e-mail ou usuário')).toHaveValue('teste.rh');
  await fechar(a);
});

test('ACESSO-05 · Login que não existe', async ({ browser }) => {
  const a = await abrir(browser, null);
  await recusa(a.page, 'ninguem.aqui', 'qualquer1', INVALIDAS);
  await fechar(a);
});

test('ACESSO-15 · Texto com dois-pontos no login', async ({ browser }) => {
  const a = await abrir(browser, null);
  await recusa(a.page, '2fa:1', 'qualquer1', INVALIDAS);
  await entrar(a.page, 'admin');
  await fechar(a);
});

test('ACESSO-35 · O endereço que a pessoa abriu volta depois da entrada', async ({ browser }) => {
  const a = await abrir(browser, null);
  await a.page.goto('/app/documentos');
  await expect(a.page).toHaveURL(/\/app\/entrar\?volta=%2Fdocumentos$/);
  await tentar(a.page, 'teste.rh', SENHA);
  await expect(a.page).toHaveURL(/\/app\/documentos(\/|$)/);
  await fechar(a);
});

// ---------------------------------------------------------------------------
// Funcionário com a senha padrão
// ---------------------------------------------------------------------------

test('ACESSO-06 · Conta desativada com a senha certa', async ({ browser }) => {
  const a = await abrir(browser, null);
  await recusa(a.page, '000.000.009-49', '08081993', INVALIDAS);
  await expect(a.page.getByText('Usuário desativado')).toHaveCount(0);
  await fechar(a);
});

async function conferirTrocaObrigatoria(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/app\/trocar-senha/);
  await expect(page.getByRole('heading', { level: 1, name: 'Alterar senha' })).toBeVisible();
  await expect(page.locator('.alert-warning')).toHaveText(TROCA);
  await expect(page.getByLabel('Senha atual')).toHaveCount(0);
  await expect(page.getByLabel('Nova senha', { exact: true })).toBeVisible();
  await expect(page.getByText('Pelo menos 8 caracteres.')).toBeVisible();
  await expect(page.getByLabel('Confirme a nova senha')).toBeVisible();
}

test('ACESSO-07, 08 e 09 · Primeiro acesso, nada abre antes de trocar e a troca', async ({ browser }) => {
  const a = await abrir(browser, null);
  const { page } = a;
  // ACESSO-07
  await tentar(page, '000.000.001-91', '15031985');
  await conferirTrocaObrigatoria(page);
  // ACESSO-08
  for (const destino of ['/app/documentos', '/app/admin', '/app/perfil', '/app/']) {
    await page.goto(destino);
    await conferirTrocaObrigatoria(page);
  }
  // ACESSO-09
  await trocarObrigatoria(page, 'curta1');
  await expect(page.locator('.alert-danger')).toHaveText('A nova senha deve ter pelo menos 8 caracteres.');
  await trocarObrigatoria(page, 'NovaSenha@1', 'Outra@123');
  await expect(page.locator('.alert-danger')).toHaveText('A confirmação não confere.');
  await trocarObrigatoria(page, 'NovaSenha@1');
  await expect(page).toHaveURL(/\/app\/?$/);
  await expect(cartoes(page)).toContainText('Documentos');
  await sair(page);
  await recusa(page, '000.000.001-91', '15031985', INVALIDAS);
  await entrar(page, '000.000.001-91', 'NovaSenha@1');
  await fechar(a);
});

test('ACESSO-10 · CPF digitado sem pontos', async ({ browser }) => {
  const a = await abrir(browser, null);
  await tentar(a.page, '00000000787', '31121991');
  await conferirTrocaObrigatoria(a.page);
  await trocarObrigatoria(a.page, 'NovaSenha@1');
  await expect(a.page).toHaveURL(/\/app\/?$/);
  await fechar(a);
});

test('ACESSO-16 · Funcionário afastado no primeiro acesso', async ({ browser }) => {
  const a = await abrir(browser, null);
  await tentar(a.page, '000.000.008-68', '04041979');
  await conferirTrocaObrigatoria(a.page);
  await fechar(a);
});

// ---------------------------------------------------------------------------
// Conta comum: sessão, perfil, senha e notificações
// ---------------------------------------------------------------------------

test('ACESSO-17 · Sair', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh');
  await a.page.goto('/app/perfil');
  await expect(a.page.getByText('Meus acessos')).toBeVisible();
  await sair(a.page);
  await a.page.goBack();
  await expect(a.page).toHaveURL(/\/app\/entrar/);
  await expect(a.page.getByText('Meus acessos')).toHaveCount(0);
  await a.page.goto('/app/perfil');
  await expect(a.page).toHaveURL(/\/app\/entrar\?volta=%2Fperfil$/);
  await fechar(a);
});

test('ACESSO-18 · Esqueci minha senha', async ({ browser }) => {
  const a = await abrir(browser, null);
  const { page } = a;
  for (const email of ['teste.rh@teste.invalid', 'ninguem.roteiro@example.com']) {
    await page.goto('/app/entrar');
    await page.getByRole('link', { name: 'Esqueci minha senha' }).click();
    await expect(page.getByRole('heading', { name: 'Recuperar senha' })).toBeVisible();
    await expect(
      page.getByText('Informe seu e-mail e enviaremos um link para redefinir a senha.'),
    ).toBeVisible();
    await page.getByLabel('E-mail').fill(email);
    await page.getByRole('button', { name: 'Enviar link' }).click();
    await expect(page).toHaveURL(/\/app\/entrar$/);
    await expect(aviso(page, 'Se o e-mail existir, enviaremos as instruções de redefinição.')).toBeVisible();
  }
  await page.getByRole('link', { name: 'Esqueci minha senha' }).click();
  await page.getByRole('link', { name: 'Voltar ao login' }).click();
  await expect(page).toHaveURL(/\/app\/entrar$/);
  await fechar(a);
});

test('ACESSO-19 · Meu perfil', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh');
  const { page } = a;
  const menu = await menuDoNome(page);
  await menu.getByRole('link', { name: 'Meu perfil' }).click();
  await expect(page).toHaveURL(/\/app\/perfil$/);
  await page.getByLabel('Telefone').fill('(00) 90000-1234');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Perfil atualizado.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Telefone')).toHaveValue('(00) 90000-1234');
  await expect(page.getByLabel('E-mail')).toBeDisabled();
  await expect(page.getByLabel('Usuário')).toBeDisabled();
  const texto = await meusAcessos(page);
  for (const t of [
    'Documentos 3/33 permissões',
    'Comunicação 7/19 permissões',
    'RH 87/91 permissões',
    'Meu espaço 15/15 permissões',
  ])
    expect(texto).toContain(t);
  await expect(page.getByText('Colaboradores (teste)')).toBeVisible();
  await expect(page.getByText('Teste: RH')).toBeVisible();
  await fechar(a);
});

test('ACESSO-20 · Trocar a própria senha', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh');
  const { page } = a;
  const menu = await menuDoNome(page);
  await menu.getByRole('link', { name: 'Senha e 2FA' }).click();
  await expect(page.getByRole('heading', { name: 'Senha e verificação em duas etapas' })).toBeVisible();
  await trocarPropria(page, SENHA, 'Provisoria@1');
  await expect(aviso(page, 'Senha alterada com sucesso.')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/?$/);
  await sair(page);
  await entrar(page, 'teste.rh', 'Provisoria@1');
  await page.goto('/app/perfil/seguranca');
  await trocarPropria(page, 'Provisoria@1', SENHA);
  await expect(aviso(page, 'Senha alterada com sucesso.')).toBeVisible();
  await fechar(a);
});

test('ACESSO-21 · Trava de 5 palpites da senha atual na troca de senha', async ({ browser }) => {
  const a = await abrir(browser, null);
  const { page } = a;
  await entrar(page, '000.000.001-91', 'NovaSenha@1');
  await page.goto('/app/perfil/seguranca');
  for (let i = 1; i <= 5; i++) {
    expect(
      await statusDe(page, /\/api\/auth\/senha$/, () => trocarPropria(page, `errada${i}`, 'OutraSenha@2')),
    ).toBe(400);
    await expect(aviso(page, 'Senha atual incorreta.').last()).toBeVisible();
  }
  expect(
    await statusDe(page, /\/api\/auth\/senha$/, () => trocarPropria(page, 'NovaSenha@1', 'OutraSenha@2')),
  ).toBe(429);
  await expect(aviso(page, BLOQUEADO)).toBeVisible();
  await fechar(a);
  const b = await abrir(browser, null);
  await entrar(b.page, '000.000.001-91', 'NovaSenha@1');
  await fechar(b);
});

test('ACESSO-22 · Verificação em duas etapas (2FA)', async ({ browser }) => {
  const a = await abrir(browser, 'teste.planejamento');
  await a.page.goto('/app/perfil/seguranca');
  await a.page.getByRole('button', { name: 'Configurar 2FA' }).click();
  const chave = (await a.page.locator('[data-teste="chave-2fa"]').innerText()).trim();
  expect(chave).toMatch(/^[A-Z2-7]{16,}$/);
  await expect(a.page.getByRole('img').locator('xpath=self::*[name()="svg"]')).toHaveCount(1);
  let usado = passoAgora() - 1;
  let c = await codigoNovo(chave, usado);
  await a.page.locator('#seg-codigo-ativar').fill(c.codigo);
  await a.page.getByRole('button', { name: 'Ativar 2FA' }).click();
  await expect(aviso(a.page, 'Verificação em duas etapas ativada.')).toBeVisible();
  await expect(a.page.locator('.badge').filter({ hasText: 'Ativo' })).toBeVisible();
  usado = c.passo;

  const b = await abrir(browser, null);
  await tentar(b.page, 'teste.planejamento', SENHA);
  await expect(
    b.page.getByText('Digite o código de 6 dígitos do seu aplicativo autenticador.'),
  ).toBeVisible();
  c = await codigoNovo(chave, usado);
  await verificarCodigo(b.page, c.codigo);
  await expect(b.page).toHaveURL(/\/app\/?$/);
  usado = c.passo;
  await sair(b.page);
  await tentar(b.page, 'teste.planejamento', SENHA);
  for (let i = 1; i <= 5; i++) {
    await verificarCodigo(b.page, '000000');
    await expect(b.page.locator('.alert-danger')).toHaveText('Código inválido. Tente novamente.');
  }
  await verificarCodigo(b.page, '000000');
  await expect(b.page.locator('.alert-danger')).toHaveText(
    'Muitas tentativas de código. Faça login novamente mais tarde.',
  );
  await expect(b.page.getByLabel('CPF, e-mail ou usuário')).toBeVisible();
  await fechar(b);

  c = await codigoNovo(chave, usado);
  await a.page.locator('#seg-codigo-desativar').fill(c.codigo);
  await a.page.getByRole('button', { name: 'Desativar' }).click();
  await expect(aviso(a.page, 'Verificação em duas etapas desativada.')).toBeVisible();
  await expect(a.page.getByRole('button', { name: 'Configurar 2FA' })).toBeVisible();
  await fechar(a);
});

test('ACESSO-23 · Notificações (sino)', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh');
  const { page } = a;
  const sino = page.getByRole('button', { name: /^Notificações/ });
  await sino.click();
  const verTodas = page.getByRole('link', { name: 'ver todas' });
  await expect(verTodas).toBeVisible();
  await verTodas.click();
  await expect(page).toHaveURL(/\/app\/notificacoes$/);
  await expect(page.getByRole('heading', { level: 1, name: /Notificações/ })).toBeVisible();
  const marcar = page.getByRole('button', { name: 'Marcar todas como lidas' });
  if (await marcar.isEnabled()) await marcar.click();
  await expect(page.getByRole('button', { name: 'Notificações', exact: true })).toBeVisible();
  await fechar(a);
});

// ---------------------------------------------------------------------------
// Sem permissão
// ---------------------------------------------------------------------------

test('ACESSO-24 · Perfil sem módulo nenhum', async ({ browser }) => {
  const a = await abrir(browser, 'teste.semacesso');
  await expect(
    a.page.getByText(
      'Você ainda não tem acesso a nenhum módulo. Solicite a liberação ao administrador da plataforma.',
    ),
  ).toBeVisible();
  await expect(cartoes(a.page)).toHaveCount(0);
  const menu = await menuDoNome(a.page);
  await expect(menu.getByRole('link', { name: 'Meu perfil' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Senha e 2FA' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Sair' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Administração' })).toHaveCount(0);
  await fechar(a);
});

test('ACESSO-25 · Não deve acontecer: abrir módulo sem permissão pelo endereço', async ({ browser }) => {
  const a = await abrir(browser, 'teste.semacesso');
  for (const destino of ['/app/documentos', '/app/intranet/documentos']) {
    await a.page.goto(destino);
    await expect(a.page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
    await expect(a.page.getByText(SEM_MODULO)).toBeVisible();
  }
  await a.page.goto('/app/admin');
  await expect(a.page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(a.page.getByText(RESTRITO)).toBeVisible();
  await fechar(a);
});

test('ACESSO-27 · Entrar pelo celular', async ({ browser }) => {
  const a = await abrir(browser, null, { largura: 390 });
  const { page } = a;
  await page.goto('/app/entrar');
  await semRolagemDeLado(page);
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeInViewport();
  await entrar(page, 'teste.rh');
  await semRolagemDeLado(page);
  await cartoes(page).filter({ hasText: 'Documentos' }).click();
  await expect(page).toHaveURL(/\/app\/documentos/);
  await page.getByRole('button', { name: 'Menu do módulo' }).click();
  const menuLateral = page.getByRole('dialog', { name: 'Menu: Documentos' });
  await expect(menuLateral).toBeVisible();
  await menuLateral.getByRole('button', { name: 'Fechar' }).click();
  await expect(menuLateral).toBeHidden();
  await page.setViewportSize({ width: 844, height: 390 });
  await semRolagemDeLado(page);
  await fechar(a);
});

// ---------------------------------------------------------------------------
// Moodle
// ---------------------------------------------------------------------------

test('ACESSO-28 · Moodle desligado: conta do Moodle não entra', async ({ browser }) => {
  test.skip(MOODLE, 'com o Moodle de testes ligado (AMBIENTE_MOODLE=1)');
  const a = await abrir(browser, null);
  await a.page.goto('/app/entrar');
  await expect(a.page.getByText(AJUDA)).toBeVisible();
  await expect(a.page.getByText('Você pode entrar com suas credenciais do Moodle.')).toHaveCount(0);
  await recusa(a.page, 'aluno.moodle', 'Moodle@2026', INVALIDAS);
  await fechar(a);
});

test('ACESSO-29 · Moodle ligado: entrar com a conta do Moodle', async ({ browser }) => {
  test.skip(!MOODLE, 'só com o Moodle de testes ligado (AMBIENTE_MOODLE=1)');
  const a = await abrir(browser, null);
  await a.page.goto('/app/entrar');
  await expect(a.page.getByText('Você pode entrar com suas credenciais do Moodle.')).toBeVisible();
  await entrar(a.page, 'aluno.moodle', 'Moodle@2026');
  await a.page.goto('/app/perfil');
  await expect(a.page.getByText('Conta vinculada ao Moodle.')).toBeVisible();
  await fechar(a);
});

test('ACESSO-30 · Moodle ligado: primeiro login cria a conta', async ({ browser }) => {
  test.skip(!MOODLE, 'só com o Moodle de testes ligado (AMBIENTE_MOODLE=1)');
  const a = await abrir(browser, null);
  await entrar(a.page, 'novo.moodle', 'Moodle@2026');
  await expect(
    a.page.getByText(
      'Você ainda não tem acesso a nenhum módulo. Solicite a liberação ao administrador da plataforma.',
    ),
  ).toBeVisible();
  await fechar(a);
  const b = await abrir(browser, 'admin');
  await irParaAdmin(b.page, 'Usuários');
  await buscarUsuario(b.page, 'novo');
  const l = linha(b.page, 'Novo Moodle (conta fictícia)');
  await expect(l).toHaveCount(1);
  await expect(l).toContainText('Autentica via Moodle');
  await fechar(b);
});

test('ACESSO-31 · Moodle ligado: variações do usuário contam na mesma trava', async ({ browser }) => {
  test.skip(!MOODLE, 'só com o Moodle de testes ligado (AMBIENTE_MOODLE=1)');
  const a = await abrir(browser, null);
  for (let i = 0; i < 5; i++) await recusa(a.page, 'aluno.moodle', 'errada123', INVALIDAS);
  await recusa(a.page, 'Aluno.Moodle!', 'Moodle@2026', BLOQUEADO);
  await fechar(a);
});

test('ACESSO-32 · Moodle ligado: mesmo usuário de uma conta do portal não entra nela', () => {
  test.skip(true, 'pede o Moodle de homologação com a conta teste.qualidade (só a TI)');
});

// ---------------------------------------------------------------------------
// Administrador global
// ---------------------------------------------------------------------------

test('ADM-01 · Visão geral da Administração (e a barra do alto)', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await expect(page.getByRole('button', { name: /^Notificações/ })).toBeInViewport();
  await expect(page.locator('.portal-topbar .dropdown-toggle')).toBeInViewport();
  await irParaAdmin(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Administração da plataforma' })).toBeVisible();
  const corpo = page.locator('main');
  for (const t of ['Usuários', 'Ativos', 'Grupos', 'Contas Moodle', 'Atividade recente'])
    await expect(corpo.getByText(t, { exact: true }).first()).toBeVisible();
  await expect(corpo.getByText('Setores · Categorias · Usuários do setor')).toBeVisible();
  await expect(lateral(page).getByRole('link')).toHaveText([
    'Visão geral',
    'Usuários',
    'Grupos de permissões',
    'Módulos',
    'Configurações',
    'Atualizações de banco',
    'Backup',
    'E-mail',
    'Auditoria',
    'Layouts de documentos',
    'Documentos',
  ]);
  await fechar(a);
});

test('ADM-02 · Lista e busca de usuários', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAdmin(page, 'Usuários');
  await expect(page.getByRole('heading', { level: 1, name: 'Usuários' })).toBeVisible();
  await expect(linha(page, 'Administrador de Testes')).toContainText('Admin');
  await expect(linha(page, 'Aluno Moodle (conta fictícia)')).toContainText('Autentica via Moodle');
  await buscarUsuario(page, 'teste');
  await expect(linha(page, 'Teste RH (perfil fictício)')).toHaveCount(1);
  await expect(linha(page, 'Teste Qualidade (perfil fictício)')).toHaveCount(1);
  await buscarUsuario(page, '00000000');
  for (const nome of [
    'Ana Teste da Silva',
    'Bruno Fictício Souza',
    'Carla Exemplo Lima',
    'Gabriela Demo Alves',
    'Hugo Ficção Martins',
    'Íris Simulada Barros',
  ])
    await expect(linha(page, nome)).toHaveCount(1);
  await expect(linha(page, 'Íris Simulada Barros')).toContainText('inativo');
  await expect(linha(page, 'Teste RH (perfil fictício)')).toHaveCount(0);
  await buscarUsuario(page, 'ana');
  await expect(linha(page, 'Ana Teste da Silva')).toHaveCount(1);
  await fechar(a);
});

const ROTEIRO = {
  nome: 'Teste Roteiro TI (fictício)',
  usuario: 'teste.roteiro',
  email: 'teste.roteiro@example.com',
};

async function novoUsuario(
  page: Page,
  dados: { nome: string; usuario: string; email: string; senha?: string },
): Promise<void> {
  await irParaAdmin(page, 'Usuários');
  await page.getByRole('link', { name: 'Novo usuário' }).click();
  await page.getByLabel('Nome *').fill(dados.nome);
  await page.getByLabel('Usuário *').fill(dados.usuario);
  await page.getByLabel('E-mail *').fill(dados.email);
  await page.getByLabel('Senha *').fill(dados.senha ?? 'Inicial@2026');
}

test('ADM-03 · Criar usuário com troca de senha no primeiro login', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await novoUsuario(page, ROTEIRO);
  await expect(page.getByLabel('Ativo')).toBeChecked();
  await page.getByLabel('Exigir troca de senha no próximo login').check();
  await page.getByLabel('Colaboradores (teste)').check();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Usuário salvo.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: `Permissões — ${ROTEIRO.nome}` })).toBeVisible();
  await fechar(a);
  const b = await abrir(browser, null);
  await tentar(b.page, ROTEIRO.usuario, 'Inicial@2026');
  await conferirTrocaObrigatoria(b.page);
  await trocarObrigatoria(b.page, 'Trocada@2026');
  await expect(b.page).toHaveURL(/\/app\/?$/);
  await expect(cartoes(b.page)).toContainText('Documentos');
  await fechar(b);
});

test('ADM-04 · Usuário com dois-pontos é recusado', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await novoUsuario(page, {
    nome: 'Teste Dois Pontos (fictício)',
    usuario: 'teste:pontos',
    email: 'teste.pontos@example.com',
  });
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'O nome de usuário não pode conter ":".')).toBeVisible();
  await expect(page.getByLabel('Usuário *')).toHaveValue('teste:pontos');
  await irParaAdmin(page, 'Usuários');
  await buscarUsuario(page, 'pontos');
  await expect(page.locator('[data-teste="total-usuarios"]')).toHaveText('0 usuário(s)');
  await fechar(a);
});

test('ADM-05 · Usuário igual ao e-mail de outra conta é recusado', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await novoUsuario(page, {
    nome: 'Teste Colisão (fictício)',
    usuario: 'teste.rh@teste.invalid',
    email: 'teste.colisao@example.com',
  });
  const salvar = () => page.getByRole('button', { name: 'Salvar' }).click();
  expect(await statusDe(page, /\/api\/admin\/usuarios/, salvar)).toBe(400);
  await expect(aviso(page, 'Já existe um usuário com esse e-mail ou nome de usuário.').last()).toBeVisible();
  await page.getByLabel('Usuário *').fill('teste.colisao');
  await page.getByLabel('E-mail *').fill('teste.rh@teste.invalid');
  expect(await statusDe(page, /\/api\/admin\/usuarios/, salvar)).toBe(400);
  await expect(aviso(page, 'Já existe um usuário com esse e-mail ou nome de usuário.').last()).toBeVisible();
  await irParaAdmin(page, 'Usuários');
  await buscarUsuario(page, 'colis');
  await expect(page.locator('[data-teste="total-usuarios"]')).toHaveText('0 usuário(s)');
  await fechar(a);
});

test('ADM-06 · Desativar e reativar um usuário', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAdmin(page, 'Usuários');
  await buscarUsuario(page, ROTEIRO.usuario);
  await page.getByRole('link', { name: `Editar ${ROTEIRO.nome}` }).click();
  await page.getByRole('button', { name: 'Desativar usuário' }).click();
  await expect(aviso(page, 'Usuário desativado.')).toBeVisible();
  await buscarUsuario(page, ROTEIRO.usuario);
  await expect(linha(page, ROTEIRO.nome)).toContainText('inativo');
  const b = await abrir(browser, null);
  await recusa(b.page, ROTEIRO.usuario, 'Trocada@2026', INVALIDAS);
  await page.getByRole('link', { name: `Editar ${ROTEIRO.nome}` }).click();
  await page.getByLabel('Ativo').check();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Usuário salvo.')).toBeVisible();
  await entrar(b.page, ROTEIRO.usuario, 'Trocada@2026');
  await fechar(b);
  await irParaAdmin(page, 'Usuários');
  await buscarUsuario(page, 'admin');
  await page.getByRole('link', { name: 'Editar Administrador de Testes' }).click();
  await expect(page.getByText(DA2)).toBeVisible();
  await expect(page.getByLabel('Nome *')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Desativar usuário' })).toHaveCount(0);
  await fechar(a);
});

test('ADM-07 · Definir uma senha nova para um usuário', async ({ browser }) => {
  const b = await abrir(browser, null);
  await entrar(b.page, ROTEIRO.usuario, 'Trocada@2026');
  const a = await abrir(browser, 'admin');
  await irParaAdmin(a.page, 'Usuários');
  await buscarUsuario(a.page, ROTEIRO.usuario);
  await a.page.getByRole('link', { name: `Editar ${ROTEIRO.nome}` }).click();
  await a.page.getByLabel('Senha (em branco = não alterar)').fill('Nova@2026x');
  await a.page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(a.page, 'Usuário salvo.')).toBeVisible();
  await fechar(a);
  const menu = await menuDoNome(b.page);
  await menu.getByRole('link', { name: 'Meu perfil' }).click();
  await sessaoEncerrada(b.page);
  await expect(b.page.getByText('Meus acessos')).toHaveCount(0);
  await entrar(b.page, ROTEIRO.usuario, 'Nova@2026x', /\/app\/perfil$/);
  await fechar(b);
});

test('ADM-08 · Grupos de permissões', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAdmin(page, 'Grupos de permissões');
  for (const g of ['Colaboradores (teste)', 'Teste: RH', 'Teste: Qualidade/Documentos'])
    await expect(page.getByRole('link', { name: `Editar o grupo ${g}` })).toBeVisible();
  await page.getByRole('link', { name: 'Editar o grupo Teste: RH' }).click();
  await expect(page.locator('#grupo-nome')).toHaveValue('Teste: RH');
  await expect(page.getByLabel('Teste RH (perfil fictício)')).toBeChecked();
  const rh = page.getByRole('region', { name: 'RH' });
  for (const atalho of [
    'Administrador',
    'RH',
    'Gestor',
    'Visualizador',
    'Funcionário',
    'Comissão de ética (denúncias)',
    'Marcar tudo',
    'Limpar',
  ])
    await expect(rh.getByRole('button', { name: atalho, exact: true })).toBeVisible();
  await page.getByPlaceholder('filtrar...').fill('rh');
  await expect(page.getByLabel('Teste RH (perfil fictício)')).toBeVisible();
  await expect(page.getByLabel('Teste Qualidade (perfil fictício)')).toBeHidden();
  await page
    .getByRole('link', { name: 'Cancelar' })
    .or(page.getByRole('button', { name: 'Cancelar' }))
    .click();
  await expect(page).toHaveURL(/\/app\/admin\/grupos$/);
  await fechar(a);
});

const RH = 'Teste RH (perfil fictício)';

test('ADM-09 · Ficha de permissões não apaga o Meu espaço em silêncio', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const b = await abrir(browser, 'teste.rh');
  const { page } = a;
  await abrirGrupo(page, 'Colaboradores (teste)');
  await page.locator('#p_meu_tarefas_view').check();
  await page.getByRole('button', { name: 'Salvar grupo' }).click();
  await expect(aviso(page, 'Grupo salvo.')).toBeVisible();
  await abrirFicha(page, RH, 'teste.rh');
  await expect(
    page.getByRole('region', { name: 'Meu espaço' }).locator('input[type=checkbox]:checked'),
  ).toHaveCount(15);
  await page.locator('#p_rh_rewards_delete').uncheck();
  await salvarFicha(
    page,
    'Permissões do usuário atualizadas: 0 concedida(s), 1 revogada(s).',
    'Revogadas: RH: Brindes (troca de pontos) — Excluir brindes.',
  );
  await expect(aviso(page, /Revogadas: .*Meu espaço/)).toHaveCount(0);
  const texto = await meusAcessos(b.page);
  expect(texto).toContain('RH 86/91 permissões');
  expect(texto).toContain('Meu espaço 15/15 permissões');
  await page.locator('#p_rh_rewards_delete').check();
  await salvarFicha(page, 'Permissões do usuário atualizadas: 1 concedida(s), 0 revogada(s).');
  await abrirGrupo(page, 'Colaboradores (teste)');
  await page.locator('#p_meu_tarefas_view').uncheck();
  await page.getByRole('button', { name: 'Salvar grupo' }).click();
  await expect(aviso(page, 'Grupo salvo.')).toBeVisible();
  expect(await meusAcessos(b.page)).toContain('RH 87/91 permissões');
  await fechar(b);
  await fechar(a);
});

test('ADM-10 · Salvar a ficha sem mudar nada', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  await abrirFicha(a.page, 'Teste CCIH/SESMT (perfil fictício)', 'teste.ccih');
  await salvarFicha(a.page, 'Nenhuma permissão foi alterada.');
  await fechar(a);
});

test('ADM-11 · Negar de propósito um item do Meu espaço', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const b = await abrir(browser, 'teste.rh');
  const { page } = a;
  await abrirFicha(page, RH, 'teste.rh');
  await page.locator('#p_meu_email_view').uncheck();
  await salvarFicha(
    page,
    'Permissões do usuário atualizadas: 0 concedida(s), 1 revogada(s).',
    'Revogadas: Meu espaço: Caixa de e-mail pessoal — Abrir e ler a própria caixa.',
  );
  expect(await meusAcessos(b.page)).toContain('Meu espaço 14/15 permissões');
  await page.locator('#p_meu_email_view').check();
  await salvarFicha(page, 'Permissões do usuário atualizadas: 1 concedida(s), 0 revogada(s).');
  expect(await meusAcessos(b.page)).toContain('Meu espaço 15/15 permissões');
  await fechar(b);
  await fechar(a);
});

test('ADM-12 · Promover e rebaixar administrador vale na hora', async ({ browser }) => {
  const b = await abrir(browser, 'teste.rh');
  await expect(cartoes(b.page)).toHaveCount(1);
  let menu = await menuDoNome(b.page);
  await expect(menu.getByRole('link', { name: 'Administração' })).toHaveCount(0);
  await b.page.keyboard.press('Escape');
  const a = await abrir(browser, 'admin');
  await irParaAdmin(a.page, 'Usuários');
  await buscarUsuario(a.page, 'teste.rh');
  await a.page.getByRole('link', { name: `Editar ${RH}` }).click();
  const chave = a.page.locator('#usuario-admin');
  await expect(chave).not.toBeChecked();
  await expect(chave).toBeDisabled();
  await expect(a.page.locator('#usuario-admin-aviso')).toHaveText(DA2);
  await fechar(a);
  if (!COMANDO_CONTAS) {
    await fechar(b);
    test
      .info()
      .annotations.push({ type: 'pulado', description: 'passos 3 a 6: sem AMBIENTE_COMANDO_CONTAS' });
    return;
  }
  comandoContas('promover', 'teste.rh');
  await b.page.goto('/app/');
  await expect(cartoes(b.page)).toHaveCount(2);
  await expect(cartoes(b.page).filter({ hasText: 'Intranet' })).toHaveCount(1);
  menu = await menuDoNome(b.page);
  await menu.getByRole('link', { name: 'Administração' }).click();
  await expect(b.page.getByRole('heading', { level: 1, name: 'Administração da plataforma' })).toBeVisible();
  await expect(lateral(b.page).getByRole('link', { name: 'Usuários' })).toBeVisible();
  comandoContas('rebaixar', 'teste.rh');
  menu = await menuDoNome(b.page);
  await menu.getByRole('link', { name: 'Meu perfil' }).click();
  await sessaoEncerrada(b.page);
  await entrar(b.page, 'teste.rh', SENHA, /\/app\/perfil$/);
  await b.page.goto('/app/');
  await expect(cartoes(b.page)).toHaveCount(1);
  await b.page.goto('/app/admin/usuarios');
  await expect(b.page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(b.page.getByText(RESTRITO)).toBeVisible();
  await fechar(b);
});

test('ADM-13 · Ficha de permissões de um administrador global', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await abrirFicha(page, 'Administrador de Testes', 'admin');
  await expect(
    page.getByText(
      'Este usuário é administrador global e possui todas as permissões automaticamente — a matriz abaixo não se aplica enquanto essa opção estiver ativa.',
    ),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Meu espaço' }).locator('input[type=checkbox]:checked'),
  ).toHaveCount(15);
  for (const m of ['Documentos', 'Comunicação', 'RH', 'Intranet'])
    await expect(page.getByRole('region', { name: m }).locator('input[type=checkbox]:checked')).toHaveCount(
      0,
    );
  const gravadas =
    'Permissões individuais gravadas. Enquanto for administrador global, este usuário continua com todas as permissões.';
  await page.locator('#p_chat_channels_delete').check();
  await salvarFicha(page, gravadas);
  await page.reload();
  await expect(page.locator('#p_chat_channels_delete')).toBeChecked();
  await page.locator('#p_chat_channels_delete').uncheck();
  await page.getByRole('button', { name: 'Salvar permissões' }).click();
  await expect(aviso(page, gravadas)).toBeVisible();
  await page.reload();
  await expect(page.locator('#p_chat_channels_delete')).not.toBeChecked();
  await page.goto('/app/');
  await expect(cartoes(page)).toHaveCount(2);
  await fechar(a);
});

test('ADM-14 · Módulos: nome, ordem e ativo', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAdmin(page, 'Módulos');
  await page.getByLabel('Nome no sistema: Documentos').fill('Normas e rotinas');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Módulos atualizados.')).toBeVisible();
  await page.goto('/app/');
  await expect(cartoes(page).filter({ hasText: 'Normas e rotinas' })).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: 'Módulos' })).toContainText('Normas e rotinas');
  await irParaAdmin(page, 'Módulos');
  await page.getByLabel('Ativo: Intranet').uncheck();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Módulos atualizados.')).toBeVisible();
  await page.goto('/app/');
  await expect(cartoes(page).filter({ hasText: 'Intranet' })).toHaveCount(0);
  await page.goto('/app/intranet/documentos');
  await expect(page.getByText('Módulo não encontrado ou desativado.')).toBeVisible();
  await irParaAdmin(page, 'Módulos');
  await page.getByLabel('Nome no sistema: Documentos').fill('');
  await page.getByLabel('Ativo: Intranet').check();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Módulos atualizados.')).toBeVisible();
  await page.goto('/app/');
  await expect(cartoes(page)).toHaveCount(2);
  await expect(cartoes(page).filter({ hasText: 'Normas e rotinas' })).toHaveCount(0);
  await fechar(a);
});

test('ADM-15 · Configurações', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAdmin(page, 'Configurações');
  await expect(page.getByLabel('Nome da organização (exibido no topo)')).toHaveValue(NOME_DO_AMBIENTE);
  await expect(
    page.getByText(
      'O redirecionamento para https e o HSTS são configurados no servidor web (Nginx), não nesta tela.',
    ),
  ).toBeVisible();
  await expect(
    page.locator('.card').filter({ hasText: 'E-mail (SMTP)' }).getByText('Desabilitado'),
  ).toBeVisible();
  await expect(
    page.locator('.card').filter({ hasText: 'Integração Moodle' }).getByText('Desabilitada'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Simular (só contar)' }).click();
  await expect(aviso(page, /^Simulação — seriam removidos \d+ registro\(s\)\./)).toBeVisible();
  await fechar(a);
});

test('ADM-18 · Atualizações de banco', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAdmin(page, 'Atualizações de banco');
  await expect(page.getByRole('heading', { level: 1, name: 'Atualizações de banco de dados' })).toBeVisible();
  for (const arq of ['022_rh_vacinas_calendario_sorologia.sql', '023_rh_pesquisas_anonimas_contador.sql'])
    await expect(page.locator('tr').filter({ hasText: arq })).toContainText('aplicada');
  await expect(page.locator('tbody tr').filter({ hasText: 'pendente' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Aplicar/ })).toHaveCount(0);
  await fechar(a);
});

test('ADM-19 · Checkup do sistema', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAdmin(page, 'Atualizações de banco');
  await page.getByRole('link', { name: 'Checkup do sistema' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Checkup de saúde do sistema' })).toBeVisible();
  await expect(
    page.getByText('Todos os itens são apenas leitura: esta página não altera nada no sistema.', {
      exact: false,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Verificar de novo' }).click();
  await expect(page.getByText(/verificado em \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
  await fechar(a);
});

test('ADM-20 · Backup', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAdmin(page, 'Backup');
  await expect(page.getByText('Nenhum backup registrado neste servidor.', { exact: false })).toBeVisible();
  await expect(page.getByText('sudo unificar-restaurar', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Gerar backup/ })).toHaveCount(0);
  await fechar(a);
});

test('ADM-21 · E-mail desligado no ambiente de testes', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAdmin(page, 'E-mail');
  await expect(page.locator('.badge').filter({ hasText: 'envio desligado' })).toBeVisible();
  await expect(
    page.getByText('Desligado, nada sai do sistema — comunicados e avisos ficam esperando na fila.'),
  ).toBeVisible();
  for (const aba of [
    'Layout',
    'Teste de entrega',
    'Recebimento',
    'Diagnóstico',
    'Histórico de testes',
    'Fila',
  ]) {
    await page.locator('.abas-email').getByRole('link', { name: aba, exact: true }).click();
    await expect(page.locator('.abas-email .active')).toHaveText(aba);
  }
  await expect(page.locator('main')).toContainText('Redefinição de senha');
  await fechar(a);
});

test('ADM-22 · Auditoria', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAdmin(page, 'Auditoria');
  await expect(page.getByRole('heading', { level: 1, name: 'Log de auditoria' })).toBeVisible();
  await expect(page.locator('thead')).toContainText('Quando');
  for (const coluna of ['Usuário', 'Módulo', 'Ação', 'Entidade', 'IP'])
    await expect(page.locator('thead')).toContainText(coluna);
  for (const acao of [
    'perms.user_update',
    'perms.group_save',
    'user.create',
    'user.update',
    'modules.update',
  ])
    await expect(page.locator('tbody tr').filter({ hasText: acao }).first()).toBeVisible();
  const login = page.locator('tbody tr').filter({ hasText: 'login' }).first();
  await expect(login).toContainText(/\d+\.\d+\.\d+\.x/);
  await login.getByRole('button', { name: 'Mostrar IP' }).click();
  await expect(page.locator('tbody')).toContainText(/\d+\.\d+\.\d+\.\d+/);
  const texto = await page.locator('main').innerText();
  for (const proibido of [SENHA, 'Inicial@2026', 'Trocada@2026', 'Nova@2026x', '15031985', '000.000.0'])
    expect(texto).not.toContain(proibido);
  await fechar(a);
});

// ---------------------------------------------------------------------------
// Quem configura só o próprio módulo
// ---------------------------------------------------------------------------

test('ADM-29 · Layouts de documentos e configuração de Documentos: quem vê', async ({ browser }) => {
  const a = await abrir(browser, 'teste.qualidade');
  const { page } = a;
  await irParaAdmin(page);
  await expect(
    page.getByText(
      'Você tem acesso às configurações abaixo. A gestão de usuários, grupos e permissões é feita pelos administradores da plataforma.',
    ),
  ).toBeVisible();
  await expect(lateral(page).getByRole('link')).toHaveText([
    'Visão geral',
    'Layouts de documentos',
    'Documentos',
  ]);
  await lateral(page).getByRole('link', { name: 'Layouts de documentos' }).click();
  const padrao = page.locator('tr').filter({ hasText: 'Padrão A4 (retrato)' });
  await expect(padrao).toContainText('padrão');
  await expect(padrao).toContainText('ativo');
  await fechar(a);
  const b = await abrir(browser, 'teste.rh');
  await b.page.goto('/app/admin/layouts');
  await expect(
    b.page.getByText('Você não tem permissão para gerenciar layouts de documentos.'),
  ).toBeVisible();
  await b.page.goto('/app/admin/documentos');
  await expect(b.page.getByText('Você não tem permissão para configurar este módulo.')).toBeVisible();
  await fechar(b);
});

// ---------------------------------------------------------------------------
// O que não deve acontecer
// ---------------------------------------------------------------------------

test('ADM-26 · Não deve acontecer: abrir Usuários sem ser administrador', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh');
  for (const destino of [
    '/app/admin/usuarios',
    '/app/admin/grupos',
    '/app/admin/configuracoes',
    '/app/admin/auditoria',
  ]) {
    await a.page.goto(destino);
    await expect(a.page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
    await expect(a.page.getByText(RESTRITO)).toBeVisible();
    await expect(a.page.locator('table')).toHaveCount(0);
  }
  await fechar(a);
});

test('ADM-28 · Não deve acontecer: perfis sem configuração não veem a Administração', async ({ browser }) => {
  for (const login of ['teste.enfermagem', 'teste.semacesso']) {
    const a = await abrir(browser, login);
    const menu = await menuDoNome(a.page);
    await expect(menu.getByRole('link', { name: 'Meu perfil' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Administração' })).toHaveCount(0);
    await a.page.goto('/app/admin');
    await expect(a.page.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
    await expect(a.page.getByText(RESTRITO)).toBeVisible();
    await fechar(a);
  }
});

// ---------------------------------------------------------------------------
// Celular
// ---------------------------------------------------------------------------

test('ADM-30 · Administração no celular', async ({ browser }) => {
  const a = await abrir(browser, 'admin', { largura: 390 });
  const { page } = a;
  await page.goto('/app/admin/usuarios');
  await expect(page.getByRole('heading', { level: 1, name: 'Usuários' })).toBeVisible();
  await page.getByRole('button', { name: 'Menu do módulo' }).click();
  const menuLateral = page.getByRole('dialog', { name: 'Menu: Administração' });
  await expect(menuLateral).toBeVisible();
  await expect(menuLateral.getByRole('link', { name: 'Usuários' })).toBeVisible();
  await menuLateral.getByRole('button', { name: 'Fechar' }).click();
  await expect(menuLateral).toBeHidden();
  await expect(page.locator('[data-teste="lista-usuarios"] td[data-rotulo]').first()).toBeVisible();
  await semRolagemDeLado(page);
  await page.getByRole('link', { name: `Permissões de ${RH}` }).click();
  const salvar = page.getByRole('button', { name: 'Salvar permissões' });
  await salvar.scrollIntoViewIfNeeded();
  await expect(salvar).toBeInViewport();
  await semRolagemDeLado(page);
  await fechar(a);
});

// ---------------------------------------------------------------------------
// Por último: as travas
// ---------------------------------------------------------------------------

test('ACESSO-11 · Trava de 3 erros na conta de primeiro acesso (nascida em 29/02)', async ({ browser }) => {
  const a = await abrir(browser, null);
  for (let i = 0; i < 3; i++) await recusa(a.page, '000.000.003-53', '01011990', INVALIDAS);
  await recusa(a.page, '000.000.003-53', '29021992', INVALIDAS);
  await fechar(a);
});

test('ACESSO-12 e 13 · Trava de 5 erros na conta comum; não bloqueia o hospital', async ({ browser }) => {
  const a = await abrir(browser, null);
  for (let i = 0; i < 5; i++) await recusa(a.page, 'teste.planejamento', 'errada123', INVALIDAS);
  await recusa(a.page, 'teste.planejamento', SENHA, BLOQUEADO);
  // ACESSO-13: no mesmo navegador (o mesmo endereço de internet)
  await recusa(a.page, 'teste.planejamento', SENHA, BLOQUEADO);
  await entrar(a.page, 'teste.rh');
  await fechar(a);
});

test('ACESSO-14 · Usuário e e-mail da mesma pessoa contam juntos', async ({ browser }) => {
  const a = await abrir(browser, null);
  for (let i = 0; i < 3; i++) await recusa(a.page, 'teste.qualidade', 'errada123', INVALIDAS);
  for (let i = 0; i < 2; i++) await recusa(a.page, 'teste.qualidade@teste.invalid', 'errada123', INVALIDAS);
  await recusa(a.page, 'teste.qualidade', SENHA, BLOQUEADO);
  await fechar(a);
});
