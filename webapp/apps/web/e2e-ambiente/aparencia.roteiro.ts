/**
 * Aparência, marca e portal inicial — o roteiro dos testadores reescrito para
 * o app novo (webapp/docs/roteiro-aparencia.md: ADM-16 e ADM-17 com os
 * mesmos códigos de docs/roteiro-de-testes/administracao.md, a parte da
 * marca e do Início de ACESSO-01, ACESSO-02 e ACESSO-24, e os casos novos
 * APA-01 a APA-09), executado PASSO A PASSO no ambiente de testes: as contas
 * admin, teste.qualidade, teste.rh e teste.semacesso do
 * `scripts/ambiente-testes.php`, num banco recém-zerado. Os casos rodam na
 * ordem do roteiro e cada um desfaz o que mudou, como os testadores fariam
 * (a Aparência vale para todos). Só HTTP: nenhuma leitura direta do banco,
 * para o mesmo arquivo servir no VPS de testes.
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele; AMBIENTE_UPLOADS_URL
 * só quando os arquivos enviados não saem do mesmo domínio do app — numa
 * rodada local, o `php -S` que serve `uploads/` no lugar do Nginx).
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
/** De onde saem os arquivos enviados, quando não é o próprio domínio do app. */
const ORIGEM_DOS_UPLOADS = process.env.AMBIENTE_UPLOADS_URL
  ? new URL(process.env.AMBIENTE_UPLOADS_URL).origin
  : null;
type Conta = 'admin' | 'teste.qualidade' | 'teste.rh' | 'teste.semacesso';
const NOME_DO_AMBIENTE = 'Hospital Fictício — AMBIENTE DE TESTES';
const RESTRITO = 'Acesso restrito aos administradores da plataforma.';

// PNG 8×8 de verdade (o servidor confere o tipo pelo conteúdo): o "quadrado
// colorido" que o roteiro pede.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z0AswK4SAFXuAf8EPy+xAAAAAElFTkSuQmCC',
  'base64',
);
// O roteiro-svg-com-script.svg que a TI fornece (APA-05).
const SVG_COM_SCRIPT = Buffer.from(
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
    '<rect width="10" height="10" fill="#0d5c8f"/><script>alert(document.cookie)</script></svg>\n',
);

test.describe.configure({ mode: 'serial' });

// ---------------------------------------------------------------------------
// Gestos
// ---------------------------------------------------------------------------

interface Aberto {
  page: Page;
  contexto: BrowserContext;
  /** Pedidos para outra origem (fontes, CDN): a lista tem de ficar vazia. */
  fora: string[];
  /** Erros do console e recusas da CSP. */
  erros: string[];
  /** Respostas 4xx/5xx: "status caminho". */
  recusas: string[];
}

async function abrir(
  browser: Browser,
  conta: Conta | null,
  opcoes: { largura?: number } = {},
): Promise<Aberto> {
  const contexto = await browser.newContext(
    opcoes.largura
      ? { viewport: { width: opcoes.largura, height: 844 }, isMobile: true, hasTouch: true }
      : {},
  );
  const origem = new URL(test.info().project.use.baseURL ?? 'http://localhost').origin;
  const fora: string[] = [];
  const erros: string[] = [];
  const recusas: string[] = [];
  contexto.on('request', (r) => {
    const u = new URL(r.url());
    const doDominio = u.origin === origem || u.origin === ORIGEM_DOS_UPLOADS;
    if ((u.protocol === 'http:' || u.protocol === 'https:') && !doDominio) fora.push(u.host);
  });
  const page = await contexto.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') erros.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) recusas.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  page.on('dialog', (d) => void d.accept());
  if (conta) await entrar(page, conta);
  return { page, contexto, fora, erros, recusas };
}

async function entrar(page: Page, conta: Conta): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(conta);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
}

/**
 * Os erros do console que não são o 4xx de uma recusa que o caso provoca de
 * propósito. A sondagem da sessão na entrada (`GET /api/auth/me` sem sessão)
 * responde 401 e o Chromium a escreve no console: é o caminho normal, então
 * cada 401 dessa sondagem desconta um "status of 401" — e só esse.
 */
function conferirConsole(a: Aberto, permitidos: RegExp[] = []): void {
  let sondagens = a.recusas.filter((r) => /^401 .*\/api\/auth\/me$/.test(r)).length;
  const sobra = a.erros.filter((e) => {
    if (sondagens > 0 && /status of 401/.test(e)) {
      sondagens--;
      return false;
    }
    return !permitidos.some((p) => p.test(e));
  });
  expect(sobra, 'erros no console').toEqual([]);
  expect(a.fora, 'pedidos para fora do domínio').toEqual([]);
}

const aviso = (page: Page, texto: string | RegExp): Locator =>
  page.locator('.portal-avisos .alert').filter({ hasText: texto });

const variavel = (page: Page, nome: string) =>
  page.evaluate(
    (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim().toLowerCase(),
    nome,
  );

const fundoDoCorpo = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).getPropertyValue('background-color'));

/** Pelo menu do nome, Administração, e Aparência no menu lateral — o caminho do roteiro. */
async function irParaAparencia(page: Page): Promise<void> {
  await page.goto('/app/');
  await page.locator('.portal-topbar .dropdown-toggle').click();
  await page.locator('.portal-topbar ul.dropdown-menu').getByRole('link', { name: 'Administração' }).click();
  await page
    .getByRole('complementary', { name: 'Menu: Administração' })
    .getByRole('link', { name: 'Aparência' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Aparência' })).toBeVisible();
  await expect(page.locator('#brandForm')).toBeVisible();
}

/** Uma ação que grava e faz a tela recomeçar o formulário com o que ficou no banco. */
async function eRecomeca(page: Page, acao: () => Promise<void>): Promise<void> {
  const antigo = await page.locator('#brandForm').elementHandle();
  await acao();
  await expect.poll(() => antigo.evaluate((el) => el.isConnected)).toBe(false);
  await expect(page.locator('#brandForm')).toBeVisible();
}

async function salvarAparencia(page: Page, esperado: string | RegExp = 'Aparência salva.'): Promise<void> {
  await eRecomeca(page, () => page.getByRole('button', { name: 'Salvar aparência' }).click());
  await expect(aviso(page, esperado).last()).toBeVisible();
}

async function restaurarPadrao(page: Page): Promise<void> {
  await eRecomeca(page, () => page.getByRole('button', { name: 'Restaurar padrão' }).click());
  await expect(aviso(page, 'Identidade visual restaurada para o padrão.')).toBeVisible();
}

const amostra = (page: Page) =>
  page.frames().find((f) => /\/admin\/aparencia\/amostra$/.test(new URL(f.url()).pathname));

async function corDoBotaoNaAmostra(page: Page): Promise<string> {
  const quadro = amostra(page);
  if (!quadro) return '';
  return quadro
    .evaluate(() => {
      const b = document.querySelector('.btn-primary');
      return b ? getComputedStyle(b).backgroundColor : '';
    })
    .catch(() => '');
}

async function semRolagemDeLado(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  const { largura, janela } = await page.evaluate(() => ({
    largura: document.documentElement.scrollWidth,
    janela: window.innerWidth,
  }));
  expect(largura, 'rolagem para o lado').toBeLessThanOrEqual(janela);
}

// ---------------------------------------------------------------------------
// A marca na entrada e no Início
// ---------------------------------------------------------------------------

test('ACESSO-01 · Tela de entrada (a parte da marca)', async ({ browser }) => {
  const a = await abrir(browser, null);
  await a.page.goto('/app');
  await expect(a.page).toHaveURL(/\/app\/entrar$/);
  await expect(a.page).toHaveTitle(`Entrar — ${NOME_DO_AMBIENTE}`);
  await expect(a.page.getByRole('heading', { level: 1 })).toHaveText(NOME_DO_AMBIENTE);
  await expect(a.page.getByLabel('CPF, e-mail ou usuário')).toBeVisible();
  await expect(a.page.getByLabel('Senha')).toBeVisible();
  await expect(a.page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  await expect(
    a.page.getByText(
      'Não consegue entrar? Depois de algumas tentativas erradas, o acesso fica bloqueado por alguns minutos. Se continuar sem conseguir, procure o RH.',
    ),
  ).toBeVisible();
  conferirConsole(a);
  await a.contexto.close();
});

test('ACESSO-02 · Entrar e ver o Início (a parte do Início)', async ({ browser }) => {
  const a = await abrir(browser, 'teste.rh');
  await expect(a.page.getByRole('heading', { level: 1, name: 'Olá, Teste 👋' })).toBeVisible();
  await expect(a.page.getByText('Escolha um módulo para começar.')).toBeVisible();
  const cartoes = a.page.locator('.portal-module-card');
  expect(await cartoes.count()).toBeGreaterThan(0);
  await expect(cartoes.first().locator('.module-icon')).toBeVisible();
  await expect(a.page.locator('.portal-topbar')).toContainText('Teste RH (perfil fictício)');
  conferirConsole(a);
  await a.contexto.close();
});

test('ACESSO-24 · Perfil sem módulo nenhum (a parte do Início)', async ({ browser }) => {
  const a = await abrir(browser, 'teste.semacesso');
  await expect(
    a.page.getByText(
      'Você ainda não tem acesso a nenhum módulo. Solicite a liberação ao administrador da plataforma.',
    ),
  ).toBeVisible();
  await expect(a.page.locator('.portal-module-card')).toHaveCount(0);
  conferirConsole(a);
  await a.contexto.close();
});

// ---------------------------------------------------------------------------
// Administração › Aparência (admin)
// ---------------------------------------------------------------------------

test('ADM-16 · Aparência: mudar e restaurar', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  // 1. Pelo menu do nome › Administração › Aparência.
  await irParaAparencia(page);
  const corAntes = await variavel(page, '--portal-primary');

  // 2. A cor digitada muda a pré-visualização antes de salvar; claro e escuro.
  const primaria = page.locator('#f_primary');
  await primaria.click();
  await primaria.press('ControlOrMeta+a');
  await primaria.pressSequentially('#7a1f5c');
  await expect.poll(() => corDoBotaoNaAmostra(page)).toBe('rgb(122, 31, 92)');
  expect(await variavel(page, '--portal-primary')).toBe(corAntes);
  const esquema = page.getByRole('group', { name: 'Esquema da pré-visualização' });
  await esquema.getByRole('button', { name: 'escuro', exact: true }).click();
  await expect(esquema.getByRole('button', { name: 'escuro', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await esquema.getByRole('button', { name: 'claro', exact: true }).click();

  // 3. A ajuda da saudação.
  await expect(page.locator('#f_home_title_ajuda')).toHaveText(
    '{nome} vira o nome completo de quem entrou e {primeiro_nome}, só o primeiro nome. Em branco usa o padrão ("Olá," e o primeiro nome).',
  );
  await page.getByLabel('Saudação', { exact: true }).fill('Bom plantão, {primeiro_nome}!');

  // 4. Salvar: o topo muda na hora, sem recarregar; o Início com a saudação.
  await page.evaluate(() => {
    (window as unknown as { __semRecarregar?: boolean }).__semRecarregar = true;
  });
  await salvarAparencia(page);
  await expect.poll(() => variavel(page, '--portal-primary')).toBe('#7a1f5c');
  await expect(page.getByRole('button', { name: 'Salvar aparência' })).toHaveCSS(
    'background-color',
    'rgb(122, 31, 92)',
  );
  expect(
    await page.evaluate(() => (window as unknown as { __semRecarregar?: boolean }).__semRecarregar),
  ).toBe(true);
  await page.getByRole('link', { name: 'Ver o portal' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bom plantão, Administrador!' })).toBeVisible();

  // 5. Desfazer: Restaurar padrão.
  await irParaAparencia(page);
  await restaurarPadrao(page);
  await expect.poll(() => variavel(page, '--portal-primary')).toBe(corAntes);
  await page.goto('/app/');
  await expect(page.getByRole('heading', { level: 1, name: 'Olá, Administrador 👋' })).toBeVisible();
  conferirConsole(a);
  await a.contexto.close();
});

test('ADM-17 · Aparência: o filtro de segurança do CSS avisa o que mudou ★', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAparencia(page);
  const campo = page.getByLabel('CSS do administrador', { exact: true });
  await expect(campo).toHaveValue('');
  await campo.fill('@import url(https://exemplo.invalid/estilo.css); .roteiro-teste { color: red; }');
  await salvarAparencia(
    page,
    /^Aparência salva, mas: o filtro de segurança alterou o CSS \(remove @import, endereço externo e script, /,
  );
  const gravado = await page.getByLabel('CSS do administrador', { exact: true }).inputValue();
  expect(gravado).not.toContain('@import');
  expect(gravado).toContain('.roteiro-teste { color: red; }');
  // O CSS chega às páginas como arquivo (XA2), filtrado ao servir.
  const folha = await page.request.get('/app/css-livre.css');
  expect(folha.status()).toBe(200);
  expect(await folha.text()).toContain('.roteiro-teste');
  expect(await folha.text()).not.toContain('exemplo.invalid');

  await page.getByLabel('CSS do administrador', { exact: true }).fill('');
  await salvarAparencia(page);
  await expect(page.getByLabel('CSS do administrador', { exact: true })).toHaveValue('');
  conferirConsole(a);
  await a.contexto.close();
});

test('APA-01 · Tema escuro e o botão de tema no menu do nome', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAparencia(page);
  const claro = await fundoDoCorpo(page);
  await page.getByLabel('Modo', { exact: true }).selectOption({ label: 'Sempre escuro' });
  await salvarAparencia(page);
  await expect.poll(() => fundoDoCorpo(page)).not.toBe(claro);
  const escuro = await fundoDoCorpo(page);

  await page.getByLabel('Modo', { exact: true }).selectOption({ label: 'Sempre claro' });
  await page.getByLabel('Deixar cada pessoa alternar o tema pelo menu do usuário').check();
  await salvarAparencia(page);
  await expect.poll(() => fundoDoCorpo(page)).toBe(claro);

  const menuDoNome = page.locator('.portal-topbar ul.dropdown-menu');
  await page.locator('.portal-topbar .dropdown-toggle').click();
  await menuDoNome.getByRole('button', { name: 'Tema claro/escuro' }).click();
  await expect.poll(() => fundoDoCorpo(page)).toBe(escuro);
  await expect(menuDoNome.getByRole('button', { name: 'Mudar para tema claro' })).toBeVisible();

  await page.reload();
  await expect.poll(() => fundoDoCorpo(page)).toBe(escuro);
  await page.locator('.portal-topbar .dropdown-toggle').click();
  await menuDoNome.getByRole('button', { name: 'Mudar para tema claro' }).click();
  await expect.poll(() => fundoDoCorpo(page)).toBe(claro);
  await page.keyboard.press('Escape');

  await irParaAparencia(page);
  await page.getByLabel('Deixar cada pessoa alternar o tema pelo menu do usuário').uncheck();
  await salvarAparencia(page);
  await page.locator('.portal-topbar .dropdown-toggle').click();
  await expect(menuDoNome).toBeVisible();
  await expect(menuDoNome.getByRole('button', { name: /tema/i })).toHaveCount(0);
  conferirConsole(a);
  await a.contexto.close();
});

test('APA-02 · Menu lateral recolhível e a galeria de superfícies', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAparencia(page);
  const lateral = page.getByRole('complementary', { name: 'Menu: Administração' });
  const largura = () => lateral.evaluate((el) => el.getBoundingClientRect().width);
  await page
    .getByLabel('Comportamento no computador')
    .selectOption({ label: 'Aberto, com botão para recolher em ícones' });
  await salvarAparencia(page);
  await lateral.getByRole('button', { name: 'Recolher menu' }).click();
  await expect.poll(largura).toBeLessThan(100);
  await page.reload();
  await expect.poll(largura).toBeLessThan(100);
  await lateral.getByRole('button', { name: 'Expandir menu' }).click();
  await expect.poll(largura).toBeGreaterThan(150);
  await page.getByLabel('Comportamento no computador').selectOption({ label: 'Sempre aberto (padrão)' });
  await salvarAparencia(page);
  await expect(lateral.getByRole('button', { name: /Recolher menu|Expandir menu/ })).toHaveCount(0);

  await page.getByRole('link', { name: 'Galeria de superfícies' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Galeria de superfícies' })).toBeVisible();
  await expect(page.locator('.btn-primary').first()).toBeVisible();
  await expect(page.locator('.alert').first()).toBeVisible();
  await expect(page.locator('table').first()).toBeVisible();
  conferirConsole(a);
  await a.contexto.close();
});

test('APA-03 · Temas salvos: salvar, aplicar, desfazer e excluir', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAparencia(page);
  const corAntes = await page.locator('#f_primary').inputValue();

  await page.getByRole('button', { name: 'Salvar a aparência atual como tema' }).click();
  await page.getByLabel('Nome do tema').fill('Roteiro APA-03');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(
    aviso(page, 'Tema salvo. Ele guarda todos os valores de aparência que estão valendo agora.'),
  ).toBeVisible();
  const meu = page.locator('[data-teste="tema"]').filter({ hasText: 'Roteiro APA-03' });
  await expect(meu).toBeVisible();

  const verde = page.locator('[data-teste="tema"]').filter({ hasText: 'Verde saúde' });
  const [aba] = await Promise.all([
    page.waitForEvent('popup'),
    verde.getByRole('link', { name: 'Ver antes de aplicar: Verde saúde (abre em outra aba)' }).click(),
  ]);
  await expect(aba.locator('[data-teste="amostra"]')).toBeVisible();
  await aba.close();
  expect(await page.locator('#f_primary').inputValue()).toBe(corAntes);

  await eRecomeca(page, () => verde.getByRole('button', { name: 'Aplicar o tema Verde saúde' }).click());
  await expect(
    aviso(page, 'Tema aplicado. A aparência anterior ficou guardada em "Desfazer".'),
  ).toBeVisible();
  await expect(page.locator('#f_primary')).toHaveValue('#1b7f5a');
  await expect.poll(() => variavel(page, '--portal-primary')).toBe('#1b7f5a');
  await expect(verde.getByText('em uso')).toBeVisible();

  await page.getByRole('button', { name: /^Desfazer — \d+ estado\(s\) guardado\(s\)/ }).click();
  await eRecomeca(page, () => page.locator('.collapse.show button.btn-outline-secondary').first().click());
  await expect(page.locator('#f_primary')).toHaveValue(corAntes);
  await expect.poll(() => variavel(page, '--portal-primary')).toBe(corAntes);

  await meu.getByRole('button', { name: 'Excluir o tema Roteiro APA-03' }).click();
  await expect(aviso(page, 'Tema excluído. A aparência em uso não mudou.')).toBeVisible();
  await expect(meu).toHaveCount(0);
  conferirConsole(a);
  await a.contexto.close();
});

test('APA-04 · Exportar e importar o tema', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAparencia(page);
  const corAntes = await page.locator('#f_primary').inputValue();

  const baixou = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar tema' }).click();
  const arquivo = await baixou;
  expect(arquivo.suggestedFilename()).toMatch(/^tema-[a-z0-9-]+-\d{4}-\d{2}-\d{2}\.json$/);
  const conteudo = await readFile(await arquivo.path());

  await page.locator('#f_primary').fill('#2a6f3b');
  await salvarAparencia(page);
  await expect.poll(() => variavel(page, '--portal-primary')).toBe('#2a6f3b');

  await eRecomeca(page, () =>
    page
      .locator('input[name="theme_file"]')
      .setInputFiles({ name: arquivo.suggestedFilename(), mimeType: 'application/json', buffer: conteudo }),
  );
  await expect(
    aviso(page, 'Tema importado. As imagens (logotipo, favicon) continuam as desta instalação.'),
  ).toBeVisible();
  await expect(page.locator('#f_primary')).toHaveValue(corAntes);
  await expect.poll(() => variavel(page, '--portal-primary')).toBe(corAntes);

  await page
    .locator('input[name="theme_file"]')
    .setInputFiles({ name: 'quadrado.png', mimeType: 'image/png', buffer: PNG });
  await expect(aviso(page, 'O arquivo não é um tema válido (JSON esperado).')).toBeVisible();
  await expect(page.locator('#f_primary')).toHaveValue(corAntes);
  conferirConsole(a, [/422/]);
  await a.contexto.close();
});

test('APA-05 · Logotipo e o SVG com script recusado ◆', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAparencia(page);
  const campo = page.getByLabel('Logotipo', { exact: true });
  await campo.setInputFiles({ name: 'logotipo.png', mimeType: 'image/png', buffer: PNG });
  await expect(aviso(page, 'Logotipo: imagem gravada.')).toBeVisible();
  const noTopo = page.locator('.portal-topbar img.portal-brand-logo');
  await expect(noTopo).toHaveAttribute('src', /\/uploads\/branding\/logo_[0-9a-f]{12}\.png$/);
  await expect.poll(() => noTopo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(8);

  await campo.setInputFiles({
    name: 'roteiro-svg-com-script.svg',
    mimeType: 'image/svg+xml',
    buffer: SVG_COM_SCRIPT,
  });
  await expect(aviso(page, 'Logotipo: SVG inválido ou com conteúdo não permitido.')).toBeVisible();
  await expect(noTopo).toHaveAttribute('src', /logo_[0-9a-f]{12}\.png$/);

  await page.getByRole('button', { name: 'remover logotipo' }).click();
  await expect(aviso(page, 'Logotipo: imagem removida.')).toBeVisible();
  await expect(noTopo).toHaveCount(0);
  conferirConsole(a, [/422/]);
  await a.contexto.close();
});

test('APA-06 · Tela de entrada lado a lado', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAparencia(page);
  await page
    .getByLabel('Fundo da tela de login', { exact: true })
    .setInputFiles({ name: 'paisagem.png', mimeType: 'image/png', buffer: PNG });
  await expect(aviso(page, 'Fundo da tela de login: imagem gravada.')).toBeVisible();
  await page.getByLabel('Mensagem da tela de login').fill('Acesso restrito aos colaboradores (roteiro)');
  await page
    .getByLabel('Layout', { exact: true })
    .selectOption({ label: 'Imagem de um lado, formulário do outro' });
  await salvarAparencia(page);

  const anonimo = await abrir(browser, null);
  await anonimo.page.goto('/app');
  await expect(anonimo.page.locator('.portal-bare-split')).toBeVisible();
  await expect(anonimo.page.getByText('Acesso restrito aos colaboradores (roteiro)')).toBeVisible();
  conferirConsole(anonimo);
  await anonimo.contexto.close();
  const celular = await abrir(browser, null, { largura: 390 });
  await celular.page.goto('/app');
  await expect(celular.page.getByLabel('CPF, e-mail ou usuário')).toBeVisible();
  await semRolagemDeLado(celular.page);
  conferirConsole(celular);
  await celular.contexto.close();

  await page.getByLabel('Layout', { exact: true }).selectOption({ label: 'Cartão centralizado' });
  await page.getByLabel('Mensagem da tela de login').fill('');
  await salvarAparencia(page);
  await page.getByRole('button', { name: 'remover fundo da tela de login' }).click();
  await expect(aviso(page, 'Fundo da tela de login: imagem removida.')).toBeVisible();
  const depois = await abrir(browser, null);
  await depois.page.goto('/app');
  await expect(depois.page.getByLabel('CPF, e-mail ou usuário')).toBeVisible();
  await expect(depois.page.locator('.portal-bare-split')).toHaveCount(0);
  await depois.contexto.close();
  conferirConsole(a);
  await a.contexto.close();
});

test('APA-07 · Início: lista compacta e mural', async ({ browser }) => {
  const a = await abrir(browser, 'admin');
  const { page } = a;
  await irParaAparencia(page);
  await page
    .getByLabel('Formato dos módulos')
    .selectOption({ label: 'Lista compacta (uma linha por módulo)' });
  await page
    .getByLabel('Mural (aviso no topo da página inicial)')
    .fill('<p><strong>Campanha de vacinação</strong> até sexta.</p><script>alert(1)</script>');
  await page.getByLabel('Tom do mural').selectOption({ label: 'Atenção (amarelo)' });
  await salvarAparencia(page);

  await page.getByRole('link', { name: 'Ver o portal' }).click();
  const mural = page.locator('.portal-home-mural');
  await expect(mural).toHaveClass(/alert-warning/);
  await expect(mural).toHaveText('Campanha de vacinação até sexta.');
  await expect(mural.locator('strong')).toHaveText('Campanha de vacinação');
  expect(await mural.innerHTML()).not.toMatch(/<script/i);
  await expect(page.locator('.portal-home.portal-home-lista')).toBeVisible();

  await irParaAparencia(page);
  await page.getByLabel('Formato dos módulos').selectOption({ label: 'Cartões com descrição' });
  await page.getByLabel('Mural (aviso no topo da página inicial)').fill('');
  await salvarAparencia(page);
  await page.goto('/app/');
  await expect(page.locator('.portal-home.portal-home-cartoes')).toBeVisible();
  await expect(page.locator('.portal-home-mural')).toHaveCount(0);
  conferirConsole(a);
  await a.contexto.close();
});

// ---------------------------------------------------------------------------
// O que não deve acontecer
// ---------------------------------------------------------------------------

test('APA-08 · Não deve acontecer: abrir a Aparência sem ser administrador global', async ({ browser }) => {
  const q = await abrir(browser, 'teste.qualidade');
  await q.page.locator('.portal-topbar .dropdown-toggle').click();
  await q.page
    .locator('.portal-topbar ul.dropdown-menu')
    .getByRole('link', { name: 'Administração' })
    .click();
  const lateral = q.page.getByRole('complementary', { name: 'Menu: Administração' });
  await expect(lateral).toBeVisible();
  await expect(lateral.getByRole('link', { name: 'Aparência' })).toHaveCount(0);
  await q.page.goto('/app/admin/aparencia');
  await expect(q.page.getByText(RESTRITO)).toBeVisible();
  await expect(q.page.locator('#brandForm')).toHaveCount(0);
  conferirConsole(q, [/403/]);
  await q.contexto.close();

  const rh = await abrir(browser, 'teste.rh');
  await rh.page.goto('/app/admin/aparencia');
  await expect(rh.page.getByText(RESTRITO)).toBeVisible();
  await expect(rh.page.locator('#brandForm')).toHaveCount(0);
  conferirConsole(rh, [/403/]);
  await rh.contexto.close();
});

// ---------------------------------------------------------------------------
// Celular
// ---------------------------------------------------------------------------

test('APA-09 · Aparência e Início no celular', async ({ browser }) => {
  const a = await abrir(browser, 'admin', { largura: 390 });
  for (const caminho of ['/app/admin/aparencia', '/app/admin/aparencia/galeria', '/app/']) {
    await a.page.goto(caminho);
    await expect(a.page.getByRole('heading', { level: 1 }).first()).toBeAttached();
    await semRolagemDeLado(a.page);
  }
  conferirConsole(a);
  await a.contexto.close();
});
