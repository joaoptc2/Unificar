/**
 * Aparência, marca e portal inicial (docs/porte-aparencia.md §7.4), com o
 * mesmo gesto da pessoa: digitar a cor, colar o mural, enviar o arquivo,
 * voltar e reabrir. Cada mudança é conferida onde ela aparece — a amostra
 * antes de salvar; o topo, o título, o favicon, o Início e a tela de entrada
 * depois, sem recarregar —, e a recusa de quem não é administrador vale na
 * tela e na API.
 *
 * A marca do banco do e2e é guardada antes do primeiro teste e devolvida no
 * fim (apoio/aparencia.ts); os testes começam da marca padrão.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import { devolverAparencia, guardarAparencia, marcaPadrao, PREFIXO_UNIDADE } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import type { NomeConta } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { chamarApi, entrar, semRolagemHorizontal, unico, vigiar, type Vigia } from './apoio/telas';
import { UPLOADS_E2E } from './apoio/uploads';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();
const RESTRITO = 'Acesso restrito aos administradores da plataforma.';
const NOME = 'Hospital Fictício do E2E';

// PNG 8×8 de verdade (o servidor confere o tipo pelo conteúdo).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z0AswK4SAFXuAf8EPy+xAAAAAElFTkSuQmCC',
  'base64',
);

// As cores do padrão (Branding::DEFAULTS) e do tema escuro, como o navegador as devolve.
const PRIMARIA_PADRAO = 'rgb(13, 92, 143)';
const FUNDO_CLARO = 'rgb(244, 246, 249)';
const FUNDO_ESCURO = 'rgb(15, 23, 42)';

test.beforeAll(async () => {
  await guardarAparencia(banco.pool);
  await marcaPadrao(banco.pool);
});

test.afterAll(async () => {
  try {
    await devolverAparencia(banco.pool);
  } finally {
    await banco.encerrar();
  }
});

const TIPOS: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
};

/** /uploads/... a partir da pasta do e2e (em produção, o Nginx serve o uploads/ do PHP). */
async function servirUploads(contexto: BrowserContext): Promise<void> {
  if (EXTERNO) return;
  await contexto.route('**/uploads/**', async (rota) => {
    const caminho = decodeURIComponent(new URL(rota.request().url()).pathname.replace(/^\/uploads\//, ''));
    if (caminho.includes('..')) return rota.fulfill({ status: 404, body: '' });
    try {
      const tipo = TIPOS[caminho.split('.').pop() ?? ''] ?? 'application/octet-stream';
      await rota.fulfill({ body: await readFile(join(UPLOADS_E2E, caminho)), contentType: tipo });
    } catch {
      await rota.fulfill({ status: 404, body: '' });
    }
  });
}

/** Todo pedido do contexto para outra origem (fontes, CDN): a lista tem de ficar vazia. */
function pedidosDeFora(contexto: BrowserContext): string[] {
  const origem = new URL(test.info().project.use.baseURL ?? 'http://localhost').origin;
  const fora: string[] = [];
  contexto.on('request', (r) => {
    const u = new URL(r.url());
    if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== origem) fora.push(u.host);
  });
  return fora;
}

interface Aberto {
  page: Page;
  contexto: BrowserContext;
  vigia: Vigia;
  fora: string[];
}

async function abrir(
  browser: Browser,
  conta: NomeConta | null = 'admin',
  opcoes: BrowserContextOptions = {},
): Promise<Aberto> {
  const contexto = await browser.newContext({ serviceWorkers: 'block', ...opcoes });
  await servirUploads(contexto);
  const fora = pedidosDeFora(contexto);
  const vigia = vigiar(contexto);
  const page = await contexto.newPage();
  page.on('dialog', (d) => void d.accept());
  if (conta) await entrar(page, conta);
  return { page, contexto, vigia, fora };
}

const aviso = (page: Page, texto: string | RegExp) =>
  page.locator('.portal-avisos .alert').filter({ hasText: texto });

/** Uma ação que grava e faz a tela recomeçar o formulário com os dados frescos. */
async function eRecomeca(page: Page, acao: () => Promise<void>): Promise<void> {
  const antigo = await page.locator('#brandForm').elementHandle();
  await acao();
  await expect.poll(() => antigo.evaluate((el) => el.isConnected)).toBe(false);
  await expect(page.locator('#brandForm')).toBeVisible();
}

/** "Salvar aparência": o aviso de gravado e o formulário de novo com o que ficou no banco. */
async function salvar(page: Page): Promise<void> {
  await eRecomeca(page, async () => {
    const resposta = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname.endsWith('/api/aparencia'),
    );
    await page.getByRole('button', { name: 'Salvar aparência' }).click();
    expect((await resposta).status()).toBe(200);
  });
  await expect(aviso(page, 'Aparência salva').last()).toBeVisible();
}

/** Valor calculado de uma propriedade num elemento da página. */
function estilo(page: Page, seletor: string, propriedade: string): Promise<string> {
  return page.evaluate(
    ([s, p]) => {
      const el = document.querySelector(s);
      return el ? getComputedStyle(el).getPropertyValue(p).trim() : '';
    },
    [seletor, propriedade] as const,
  );
}

/** O mesmo dentro do quadro da pré-visualização (a amostra). */
async function estiloNaAmostra(page: Page, seletor: string, propriedade: string): Promise<string> {
  const quadro = page.frames().find((f) => /\/admin\/aparencia\/amostra$/.test(new URL(f.url()).pathname));
  if (!quadro) return '';
  return quadro
    .evaluate(
      ([s, p]) => {
        const el = document.querySelector(s);
        return el ? getComputedStyle(el).getPropertyValue(p).trim() : '';
      },
      [seletor, propriedade] as const,
    )
    .catch(() => '');
}

const variavel = (page: Page, nome: string) =>
  page.evaluate(
    (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim().toLowerCase(),
    nome,
  );

async function abrirMenuDoUsuario(page: Page): Promise<void> {
  await page.locator('.portal-topbar .dropdown-toggle').click();
}

/** O item de tema do menu do usuário (só com o alternador ou no modo "seguir o aparelho"). */
const itemDeTema = (page: Page, nome: string | RegExp = /tema/i) =>
  page.locator('.portal-topbar .dropdown-menu').getByRole('button', { name: nome });

async function irParaAparencia(page: Page): Promise<void> {
  await page.goto('/app/admin/aparencia');
  await expect(page.getByRole('heading', { level: 1, name: 'Aparência' })).toBeVisible();
  await expect(page.locator('#brandForm')).toBeVisible();
}

test('admin: a Aparência pelo menu; a cor digitada muda a amostra; salvar muda o shell sem recarregar', async ({
  browser,
}) => {
  const { page, contexto, vigia, fora } = await abrir(browser);
  await page.goto('/app/admin');
  const lateral = page.getByRole('complementary', { name: 'Menu: Administração' });
  await lateral.getByRole('link', { name: 'Aparência' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/aparencia$/);
  await expect(page).toHaveTitle(/^Aparência — /);
  await expect(page.getByRole('heading', { level: 1, name: 'Aparência' })).toBeVisible();
  await expect(lateral.getByRole('link', { name: 'Aparência' })).toHaveClass(/active/);

  // A amostra é a página real, num quadro da mesma origem que não recebe o foco.
  const quadro = page.locator('iframe[title="Pré-visualização da aparência"]');
  await expect(quadro).toHaveAttribute('tabindex', '-1');
  const amostra = page.frameLocator('iframe[title="Pré-visualização da aparência"]');
  await expect(amostra.locator('[data-teste="amostra"]')).toBeVisible();
  await expect.poll(() => estiloNaAmostra(page, '.btn-primary', 'background-color')).toBe(PRIMARIA_PADRAO);

  // Digitar a cor, tecla por tecla: a amostra acompanha antes de salvar.
  const primaria = page.locator('#f_primary');
  await primaria.click();
  await primaria.press('ControlOrMeta+a');
  await primaria.pressSequentially('#7a1f5c');
  await expect.poll(() => estiloNaAmostra(page, '.btn-primary', 'background-color')).toBe('rgb(122, 31, 92)');
  await expect(page.getByLabel('Cor primária (seletor de cor)')).toHaveValue('#7a1f5c');
  await expect(page.locator('label[for="f_primary"] [data-teste="selo-contraste"]')).toBeVisible();
  // Nada foi gravado: o portal continua com a cor de antes.
  expect(await variavel(page, '--portal-primary')).toBe('#0d5c8f');

  await page.getByLabel('Nome da organização').fill(NOME);
  await expect(amostra.locator('.portal-topbar .navbar-brand')).toHaveText(NOME);

  await page.evaluate(() => {
    (window as unknown as { __semRecarregar?: boolean }).__semRecarregar = true;
  });
  await salvar(page);
  // O topo, o título e os botões mudam na hora, na mesma página.
  await expect.poll(() => variavel(page, '--portal-primary')).toBe('#7a1f5c');
  await expect(page.locator('.portal-topbar .navbar-brand')).toContainText(NOME);
  await expect(page).toHaveTitle(`Aparência — ${NOME}`);
  await expect(page.getByRole('button', { name: 'Salvar aparência' })).toHaveCSS(
    'background-color',
    'rgb(122, 31, 92)',
  );
  expect(
    await page.evaluate(() => (window as unknown as { __semRecarregar?: boolean }).__semRecarregar),
  ).toBe(true);
  // A folha da marca troca pela versão nova (o endereço muda com o conteúdo).
  await expect(page.locator('link#portal-marca')).toHaveAttribute(
    'href',
    /marca-sessao\.css\?v=[0-9a-f]{16}$/,
  );

  // Reabrir: o que foi salvo volta no formulário.
  await page.reload();
  await expect(page.locator('#f_primary')).toHaveValue('#7a1f5c');
  await expect(page.getByLabel('Nome da organização')).toHaveValue(NOME);

  // Ir à galeria e voltar pelo navegador: a tela volta com o salvo.
  await page.getByRole('link', { name: 'Galeria de superfícies' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/aparencia\/galeria$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Galeria de superfícies' })).toBeVisible();
  await expect(page).toHaveTitle(`Galeria de superfícies — ${NOME}`);
  // A galeria mostra a cor gravada, com o contraste calculado pelo servidor.
  await expect(page.getByText('#7a1f5c', { exact: true }).first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/admin\/aparencia$/);
  await expect(page.locator('#f_primary')).toHaveValue('#7a1f5c');

  expect(fora, 'pedidos para fora do domínio').toEqual([]);
  vigia.conferir();
  await contexto.close();
});

test('tema escuro: sempre escuro, seguir o aparelho e o alternador com a escolha guardada no navegador', async ({
  browser,
}) => {
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  await page.locator('#f_theme_mode').selectOption('escuro');
  await salvar(page);
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_ESCURO);
  // Sem o alternador ligado, o menu do usuário não oferece a troca.
  await abrirMenuDoUsuario(page);
  await expect(page.locator('.portal-topbar .dropdown-menu.show')).toBeVisible();
  await expect(itemDeTema(page)).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Seguir o aparelho: o mesmo portal escuro ou claro conforme o sistema da pessoa.
  await page.locator('#f_theme_mode').selectOption('auto');
  await salvar(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_ESCURO);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_CLARO);

  // Sempre claro, com o alternador: a escolha fica neste navegador.
  await page.locator('#f_theme_mode').selectOption('claro');
  await page.getByLabel('Deixar cada pessoa alternar o tema pelo menu do usuário').check();
  await salvar(page);
  await abrirMenuDoUsuario(page);
  await itemDeTema(page, 'Tema claro/escuro').click();
  await expect(page.locator('html')).toHaveAttribute('data-portal-theme', 'escuro');
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_ESCURO);
  // O menu continua aberto e o rótulo troca (como no PHP).
  await expect(itemDeTema(page, 'Mudar para tema claro')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('portalTema'))).toBe('escuro');

  // Reabrir: a escolha vale antes da primeira pintura (tema-inicial.js).
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-portal-theme', 'escuro');
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_ESCURO);
  await abrirMenuDoUsuario(page);
  await itemDeTema(page, 'Mudar para tema claro').click();
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_CLARO);
  expect(await page.evaluate(() => localStorage.getItem('portalTema'))).toBe('claro');
  await page.keyboard.press('Escape');

  // Volta ao padrão (sem alternador) para os próximos testes.
  await irParaAparencia(page);
  await page.getByLabel('Deixar cada pessoa alternar o tema pelo menu do usuário').uncheck();
  await salvar(page);
  await abrirMenuDoUsuario(page);
  await expect(page.locator('.portal-topbar .dropdown-menu.show')).toBeVisible();
  await expect(itemDeTema(page)).toHaveCount(0);
  vigia.conferir();
  await contexto.close();
});

test('menu lateral: recolhível pelo botão (lembrado ao reabrir) e só ícones abrindo ao passar o mouse', async ({
  browser,
}) => {
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  const lateral = page.getByRole('complementary', { name: 'Menu: Administração' });
  await expect(lateral.getByRole('button', { name: 'Recolher menu' })).toHaveCount(0);

  await page.locator('#f_sidebar_mode').selectOption('recolhivel');
  await salvar(page);
  await expect(page.locator('html')).toHaveAttribute('data-portal-sidebar-mode', 'recolhivel');
  const largura = () => lateral.evaluate((el) => el.getBoundingClientRect().width);
  expect(await largura()).toBeGreaterThan(150);
  await lateral.getByRole('button', { name: 'Recolher menu' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-portal-sidebar', 'recolhido');
  await expect.poll(largura).toBeLessThan(100);
  expect(await page.evaluate(() => localStorage.getItem('portalMenu'))).toBe('recolhido');
  // Os itens continuam com nome acessível (o rótulo some só da vista).
  await expect(lateral.getByRole('link', { name: 'Aparência' })).toBeVisible();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-portal-sidebar', 'recolhido');
  await expect.poll(largura).toBeLessThan(100);
  await lateral.getByRole('button', { name: 'Expandir menu' }).click();
  await expect.poll(largura).toBeGreaterThan(150);
  expect(await page.evaluate(() => localStorage.getItem('portalMenu'))).toBe('aberto');

  await page.locator('#f_sidebar_mode').selectOption('icones');
  await salvar(page);
  await expect(page.locator('html')).toHaveAttribute('data-portal-sidebar-mode', 'icones');
  await page.mouse.move(900, 400);
  await expect.poll(largura).toBeLessThan(100);
  await lateral.hover();
  await expect.poll(largura).toBeGreaterThan(150);
  await page.mouse.move(900, 400);
  await expect.poll(largura).toBeLessThan(100);

  await page.locator('#f_sidebar_mode').selectOption('fixo');
  await salvar(page);
  await expect(page.locator('html')).not.toHaveAttribute('data-portal-sidebar-mode', /.*/);
  await expect.poll(largura).toBeGreaterThan(150);
  vigia.conferir();
  await contexto.close();
});

test('imagens: logotipo, favicon e fundo enviados e removidos na hora; entrada lado a lado', async ({
  browser,
}) => {
  const { page, contexto, vigia, fora } = await abrir(browser);
  await irParaAparencia(page);

  // Um arquivo que não é imagem, com nome e tipo de PNG: recusado com o motivo.
  await page.getByLabel('Logotipo', { exact: true }).setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from('não é uma imagem\n'),
  });
  await expect(page.locator('.portal-avisos .alert-danger').filter({ hasText: 'Logotipo:' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Logotipo atual' })).toHaveCount(0);

  await page.getByLabel('Logotipo', { exact: true }).setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(aviso(page, 'Logotipo: imagem gravada.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Logotipo atual' })).toBeVisible();
  // O topo troca o ícone pelo logotipo, sem recarregar, e a imagem carrega.
  const logoNoTopo = page.locator('.portal-topbar img.portal-brand-logo');
  await expect(logoNoTopo).toHaveAttribute('src', /\/uploads\/branding\/logo_[0-9a-f]{12}\.png$/);
  await expect.poll(() => logoNoTopo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(8);
  // O link do topo diz o nome uma vez só (XA25; no PHP, o alt e o texto escondido repetiam).
  const marcaNoTopo = page.locator('.portal-topbar .navbar-brand');
  const nomeNoTopo = (await marcaNoTopo.locator('.visually-hidden').textContent()) ?? '';
  expect(nomeNoTopo).not.toBe('');
  await expect(marcaNoTopo).toHaveAccessibleName(nomeNoTopo);

  await page.getByLabel('Favicon', { exact: true }).setInputFiles({
    name: 'favicon.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(aviso(page, 'Favicon: imagem gravada.')).toBeVisible();
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    'href',
    /\/uploads\/branding\/favicon_[0-9a-f]{12}\.png$/,
  );

  await page.getByLabel('Fundo da tela de login', { exact: true }).setInputFiles({
    name: 'fundo.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(aviso(page, 'Fundo da tela de login: imagem gravada.')).toBeVisible();

  await page.getByLabel('Nome da organização').fill(NOME);
  await page.getByLabel('Mensagem da tela de login').fill('Acesso restrito aos colaboradores (e2e)');
  await page.locator('#f_login_layout').selectOption('lado_a_lado');
  await page.getByLabel('Rodapé da tela de entrada').fill('Suporte: ramal 0000 (e2e)');
  await salvar(page);
  // As imagens ficam depois de salvar o resto (cada uma é gravada na hora).
  await expect(page.getByRole('img', { name: 'Logotipo atual' })).toBeVisible();

  // A tela de entrada, sem sessão: lado a lado, com o fundo, a mensagem e o rodapé.
  const anonimo = await abrir(browser, null);
  const entrada = anonimo.page;
  await entrada.goto('/app/entrar');
  await expect(entrada.locator('body')).toHaveClass(/is-split/);
  await expect(entrada.locator('.portal-bare-split')).toBeVisible();
  await expect(entrada.getByText('Acesso restrito aos colaboradores (e2e)')).toBeVisible();
  await expect(entrada.getByText('Suporte: ramal 0000 (e2e)')).toBeVisible();
  await expect(entrada.getByRole('heading', { level: 1 })).toHaveText(NOME);
  await expect(entrada.locator('.portal-bare-logo img')).toHaveAttribute('src', /logo_[0-9a-f]{12}\.png$/);
  await expect
    .poll(() => estilo(entrada, 'body', 'background-image'))
    .toMatch(/uploads\/branding\/login_bg_[0-9a-f]{12}\.png/);
  await expect(entrada).toHaveTitle(new RegExp(`— ${NOME}$`));
  await expect(entrada.locator('link[rel="icon"]')).toHaveAttribute('href', /favicon_[0-9a-f]{12}\.png$/);
  // No celular, sem rolagem de lado; e o formulário entra.
  await entrada.setViewportSize({ width: 390, height: 844 });
  await semRolagemHorizontal(entrada);
  await entrar(entrada, 'leitor');
  expect(anonimo.fora).toEqual([]);
  anonimo.vigia.conferir();
  await anonimo.contexto.close();

  // Remover o logotipo: confirmação, aviso, e o topo volta ao ícone.
  await page.getByRole('button', { name: 'remover logotipo' }).click();
  await expect(aviso(page, 'Logotipo: imagem removida.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Logotipo atual' })).toHaveCount(0);
  await expect(logoNoTopo).toHaveCount(0);
  await expect(page.locator('.portal-topbar .navbar-brand')).toContainText(NOME);

  expect(fora).toEqual([]);
  // O 422 do arquivo que não é imagem, que a tela mostra como aviso.
  vigia.permitir(/422/);
  vigia.conferir();
  await contexto.close();
});

test('Início: saudação, linha de apoio, mural colado (filtrado) e os três formatos', async ({ browser }) => {
  const { page, contexto, vigia } = await abrir(browser);
  await contexto.grantPermissions(['clipboard-read', 'clipboard-write']);
  await irParaAparencia(page);

  await page.locator('#f_home_title').pressSequentially('Bom plantão, {primeiro_nome}!');
  await page.locator('#f_home_subtitle').fill('Escolha por onde começar (e2e).');
  // Colar o mural (Ctrl+V), como quem copia o aviso de outro lugar.
  await page.evaluate(() =>
    navigator.clipboard.writeText(
      '<p><strong>Campanha de vacinação</strong> até sexta. ' +
        '<a href="javascript:window.__mural = 2" onclick="window.__mural = 3">Saiba mais</a></p>' +
        '<script>window.__mural = 1</script>',
    ),
  );
  await page.locator('#f_home_message').click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(page.locator('#f_home_message')).toHaveValue(/Campanha de vacinação/);
  await page.locator('#f_home_message_tone').selectOption('warning');
  await page.locator('#f_home_layout').selectOption('lista');
  await salvar(page);

  await page.getByRole('link', { name: 'Ver o portal' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Bom plantão, Administrador!' })).toBeVisible();
  await expect(page.getByText('Escolha por onde começar (e2e).')).toBeVisible();
  const mural = page.locator('.portal-home-mural');
  await expect(mural).toHaveClass(/alert-warning/);
  await expect(mural.locator('strong')).toHaveText('Campanha de vacinação');
  await expect(mural.locator('script')).toHaveCount(0);
  expect(await mural.innerHTML()).not.toMatch(/onclick|javascript:|<script/i);
  await expect(mural.getByText('Saiba mais')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __mural?: number }).__mural)).toBeUndefined();
  await expect(page.locator('.portal-home.portal-home-lista')).toBeVisible();
  const cartoes = page.locator('.portal-module-card');
  const quantos = await cartoes.count();
  expect(quantos).toBeGreaterThan(0);
  await expect(page.locator('.portal-module-card.portal-home-lista')).toHaveCount(quantos);
  await expect(cartoes.first().locator('.module-icon')).toBeVisible();

  // Voltar para a Aparência: mosaico, 6 por linha, sem ícones e sem saudação.
  await page.goBack();
  await expect(page.locator('#brandForm')).toBeVisible();
  await page.locator('#f_home_layout').selectOption('mosaico');
  await page.locator('#f_home_columns').selectOption('6');
  await page.getByLabel('Mostrar saudação').uncheck();
  await page.getByLabel('Mostrar ícones').uncheck();
  await salvar(page);
  await page.goto('/app/');
  await expect(page.locator('.portal-home.portal-home-mosaico')).toBeVisible();
  await expect(page.locator('.portal-module-card.portal-home-mosaico')).toHaveCount(quantos);
  await expect(page.locator('.portal-home > div').first()).toHaveClass(/col-lg-2/);
  await expect(page.locator('.module-icon')).toHaveCount(0);
  // Sem saudação, a página ainda tem um título para o leitor de tela.
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeAttached();
  await expect(page.getByText('Bom plantão')).toHaveCount(0);

  // Cartões (o padrão) de novo, com a descrição.
  await irParaAparencia(page);
  await page.locator('#f_home_layout').selectOption('cartoes');
  await page.getByLabel('Mostrar saudação').check();
  await page.getByLabel('Mostrar ícones').check();
  await page.locator('#f_home_message').fill('');
  await salvar(page);
  await page.goto('/app/');
  await expect(page.locator('.portal-home.portal-home-cartoes')).toBeVisible();
  await expect(page.locator('.portal-home-mural')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Bom plantão, Administrador!' })).toBeVisible();
  vigia.conferir();
  await contexto.close();
});

test('temas: salvar a aparência atual, ver antes, aplicar outro, desfazer e excluir', async ({ browser }) => {
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  const corAntes = await page.locator('#f_primary').inputValue();
  const nome = unico('Tema');

  await page.getByRole('button', { name: 'Salvar a aparência atual como tema' }).click();
  await page.getByLabel('Nome do tema').fill(nome);
  await page.getByLabel('Descrição (opcional)').fill('Tema fictício do e2e');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(aviso(page, 'Tema salvo.')).toBeVisible();
  const meu = page.locator('[data-teste="tema"]').filter({ hasText: nome });
  await expect(meu).toBeVisible();
  // "Em uso" é o último tema aplicado (brand.theme_id), não o que só foi salvo — como no PHP.
  await expect(meu.getByText('em uso')).toHaveCount(0);
  await expect(meu.getByRole('button', { name: `Aplicar o tema ${nome}` })).toBeEnabled();

  // Ver antes de aplicar: a amostra do tema numa aba nova, sem mudar nada.
  const verde = page.locator('[data-teste="tema"]').filter({ hasText: 'Verde saúde' });
  const [aba] = await Promise.all([
    page.waitForEvent('popup'),
    verde.getByRole('link', { name: 'Ver antes de aplicar: Verde saúde (abre em outra aba)' }).click(),
  ]);
  await expect(aba.locator('[data-teste="amostra"]')).toBeVisible();
  await expect.poll(() => estilo(aba, '.btn-primary', 'background-color')).toBe('rgb(27, 127, 90)');
  await aba.close();
  expect(await page.locator('#f_primary').inputValue()).toBe(corAntes);

  // Aplicar: a aparência inteira troca, e a anterior fica para desfazer.
  await eRecomeca(page, () => verde.getByRole('button', { name: 'Aplicar o tema Verde saúde' }).click());
  await expect(aviso(page, 'Tema aplicado.')).toBeVisible();
  await expect(page.locator('#f_primary')).toHaveValue('#1b7f5a');
  await expect.poll(() => variavel(page, '--portal-primary')).toBe('#1b7f5a');
  await expect(verde.getByText('em uso')).toBeVisible();

  await page.getByRole('button', { name: /^Desfazer — \d+ estado\(s\) guardado\(s\)/ }).click();
  const retorno = page.locator('.collapse.show button.btn-outline-secondary').first();
  await eRecomeca(page, () => retorno.click());
  await expect(page.locator('#f_primary')).toHaveValue(corAntes);
  await expect.poll(() => variavel(page, '--portal-primary')).toBe(corAntes);
  await expect(verde.getByText('em uso')).toHaveCount(0);

  // Excluir o tema salvo: a aparência em uso não muda.
  await meu.getByRole('button', { name: `Excluir o tema ${nome}` }).click();
  await expect(aviso(page, 'Tema excluído.')).toBeVisible();
  await expect(meu).toHaveCount(0);
  await expect(page.locator('#f_primary')).toHaveValue(corAntes);

  // A amostra de um tema que não existe.
  await page.goto('/app/admin/aparencia/temas/999999/amostra');
  await expect(page.getByText('Tema não encontrado.')).toBeVisible();
  vigia.permitir(/404/);
  vigia.conferir();
  await contexto.close();
});

test('exportar e importar o tema (arquivo JSON); arquivo que não é tema é recusado', async ({ browser }) => {
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);

  const baixou = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar tema' }).click();
  const arquivo = await baixou;
  expect(arquivo.suggestedFilename()).toMatch(/^tema-[a-z0-9-]+-\d{4}-\d{2}-\d{2}\.json$/);
  const tema = JSON.parse(await readFile(await arquivo.path(), 'utf8')) as Record<string, string>;
  expect(tema._formato).toBeTruthy();
  expect(tema.primary).toBe(await page.locator('#f_primary').inputValue());
  expect(tema).not.toHaveProperty('logo');

  // Outra instalação: o mesmo arquivo com outra cor primária.
  tema.primary = '#2a6f3b';
  await eRecomeca(page, () =>
    page.locator('input[name="theme_file"]').setInputFiles({
      name: 'tema.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(tema)),
    }),
  );
  await expect(aviso(page, 'Tema importado.')).toBeVisible();
  await expect(page.locator('#f_primary')).toHaveValue('#2a6f3b');
  await expect.poll(() => variavel(page, '--portal-primary')).toBe('#2a6f3b');

  await page.locator('input[name="theme_file"]').setInputFiles({
    name: 'tema.json',
    mimeType: 'application/json',
    buffer: Buffer.from('isto não é JSON'),
  });
  await expect(aviso(page, 'O arquivo não é um tema válido (JSON esperado).')).toBeVisible();
  await expect(page.locator('#f_primary')).toHaveValue('#2a6f3b');
  vigia.permitir(/422/);
  vigia.conferir();
  await contexto.close();
});

test('identidade por unidade: só com mais de uma unidade ativa; em branco herda do portal', async ({
  browser,
}) => {
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  await expect(page.getByText('Identidade por unidade')).toHaveCount(0);

  const unidade = `${PREFIXO_UNIDADE} Norte`;
  await banco.pool.query('INSERT INTO doc_hospitals (name, is_active) VALUES (?, 1)', [unidade]);
  await page.reload();
  await expect(page.getByText('Identidade por unidade')).toBeVisible();
  const botao = page.getByRole('button', { name: new RegExp(`^${unidade}`) });
  await expect(botao).toContainText('herda tudo do portal');
  await botao.click();
  await expect(botao).toHaveAttribute('aria-expanded', 'true');
  const painel = page.locator('.accordion-item').filter({ has: botao });
  await expect(painel.getByLabel('Cor primária')).toHaveAttribute('placeholder', /^#[0-9a-f]{6}$/);
  await painel.getByLabel('Nome exibido').fill('Hospital Norte (e2e)');
  await painel.getByLabel('Cor primária').fill('#1f4e79');
  await painel.getByRole('button', { name: `Salvar a identidade de ${unidade}` }).click();
  await expect(aviso(page, 'Identidade da unidade salva.')).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(`^${unidade}`) })).toContainText(
    '2 personalização(ões)',
  );
  await expect(
    page.locator('.accordion-item').filter({ hasText: unidade }).getByLabel('Nome exibido'),
  ).toHaveValue('Hospital Norte (e2e)');

  // Uma unidade que não existe é recusada pelo servidor (XA12).
  const r = await chamarApi(page, 'PUT', '/aparencia/unidades/999999', { name: 'x' });
  expect(r.status).toBe(404);
  expect(r.json).toMatchObject({ mensagem: 'Unidade inválida.' });

  await banco.pool.query('DELETE FROM doc_hospitals WHERE name = ?', [unidade]);
  vigia.conferir();
  await contexto.close();
});

test('restaurar o padrão mantendo as imagens', async ({ browser }) => {
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  await page.getByLabel('Favicon', { exact: true }).setInputFiles({
    name: 'favicon.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(aviso(page, 'Favicon: imagem gravada.')).toBeVisible();
  await expect(page.getByLabel('manter imagens')).toBeChecked();
  await eRecomeca(page, () => page.getByRole('button', { name: 'Restaurar padrão' }).click());
  await expect(aviso(page, 'Identidade visual restaurada para o padrão.')).toBeVisible();
  await expect(page.locator('#f_primary')).toHaveValue('#0d5c8f');
  await expect.poll(() => variavel(page, '--portal-primary')).toBe('#0d5c8f');
  await expect(page.getByRole('img', { name: 'Favicon atual' })).toBeVisible();
  vigia.conferir();
  await contexto.close();
});

test('sem ser administrador global: nem o item nem as telas; a API recusa', async ({ browser }) => {
  // Entra na Administração pelo painel de Documentos, sem ser admin global.
  const gestor = await abrir(browser, 'nucleoGestor');
  const page = gestor.page;
  await page.goto('/app/admin');
  const lateral = page.getByRole('complementary', { name: 'Menu: Administração' });
  await expect(lateral.getByRole('link', { name: 'Visão geral' })).toBeVisible();
  await expect(lateral.getByRole('link', { name: 'Aparência' })).toHaveCount(0);
  for (const caminho of [
    '/app/admin/aparencia',
    '/app/admin/aparencia/galeria',
    '/app/admin/aparencia/amostra',
  ]) {
    await page.goto(caminho);
    await expect(page.getByText(RESTRITO), caminho).toBeVisible();
    await expect(page.locator('#brandForm')).toHaveCount(0);
  }
  const pedidos: ['GET' | 'POST' | 'PUT' | 'DELETE', string, unknown?][] = [
    ['GET', '/aparencia'],
    ['PUT', '/aparencia', { primary: '#000000' }],
    ['GET', '/aparencia/temas'],
    ['POST', '/aparencia/restaurar', { manterImagens: true }],
    ['GET', '/aparencia/exportar'],
    ['GET', '/aparencia/unidades'],
    ['DELETE', '/aparencia/imagens/logo'],
  ];
  for (const [metodo, caminho, corpo] of pedidos) {
    const r = await chamarApi(page, metodo, caminho, corpo);
    expect(r.status, `${metodo} ${caminho}`).toBe(403);
  }
  gestor.vigia.permitir(/403/);
  gestor.vigia.conferir();
  await gestor.contexto.close();

  // Usuário comum: nem a Administração.
  const leitor = await abrir(browser, 'leitor');
  await leitor.page.goto('/app/admin/aparencia');
  await expect(leitor.page.getByText(RESTRITO)).toBeVisible();
  const r = await chamarApi(leitor.page, 'PUT', '/aparencia', { primary: '#000000' });
  expect(r.status).toBe(403);
  leitor.vigia.permitir(/403/);
  leitor.vigia.conferir();
  await leitor.contexto.close();

  // Sem nenhum módulo do app: o Início avisa, sem cartões (AP28). Não a
  // semAcesso: ela tem chat.view e, com as telas da Comunicação, vê o chat.
  const vazio = await abrir(browser, 'semModulo');
  await expect(vazio.page.getByText('Você ainda não tem acesso a nenhum módulo.')).toBeVisible();
  await expect(vazio.page.locator('.portal-module-card')).toHaveCount(0);
  vazio.vigia.conferir();
  await vazio.contexto.close();

  // Sem sessão: a API pede login; a marca pública (entrada) continua aberta.
  const anonimo = await abrir(browser, null);
  const semSessao = await anonimo.page.request.get('/app/api/aparencia');
  expect(semSessao.status()).toBe(401);
  const publica = await anonimo.page.request.get('/app/api/marca');
  expect(publica.status()).toBe(200);
  expect(JSON.stringify(await publica.json())).not.toMatch(/custom_css|home_message/);
  await anonimo.contexto.close();

  // Nada mudou no banco.
  const [linhas] = (await banco.pool.query(
    "SELECT COUNT(*) AS n FROM settings WHERE setting_key = 'brand.primary' AND setting_value = '#000000'",
  )) as unknown as [{ n: number }[]];
  expect(Number(linhas[0]!.n)).toBe(0);
});

test('celular (390 px) e teclado: Aparência, galeria e Início sem rolagem lateral; campos pelo teclado', async ({
  browser,
}) => {
  const celular = await abrir(browser, 'admin', {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
  });
  for (const caminho of ['/app/admin/aparencia', '/app/admin/aparencia/galeria', '/app/']) {
    await celular.page.goto(caminho);
    await expect(celular.page.getByRole('heading', { level: 1 }).first()).toBeAttached();
    await celular.page.waitForLoadState('networkidle');
    await semRolagemHorizontal(celular.page);
  }
  celular.vigia.conferir();
  await celular.contexto.close();

  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  // Do seletor de cor, o Tab leva ao texto da cor; digitar muda a amostra.
  await page.getByLabel('Cor de destaque (seletor de cor)').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#f_accent')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('#c2410c');
  await expect(page.locator('#f_accent')).toHaveValue('#c2410c');
  await expect.poll(() => estiloNaAmostra(page, ':root', '--portal-accent')).toBe('#c2410c');
  // O quadro da amostra fica fora da ordem do Tab, e a amostra não aceita foco.
  await expect(page.locator('iframe[title="Pré-visualização da aparência"]')).toHaveAttribute(
    'tabindex',
    '-1',
  );
  // Os botões do esquema da amostra dizem qual está ativo.
  const escuro = page
    .getByRole('group', { name: 'Esquema da pré-visualização' })
    .getByRole('button', { name: 'escuro', exact: true });
  await escuro.focus();
  await page.keyboard.press('Enter');
  await expect(escuro).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => estiloNaAmostra(page, 'body', 'background-color')).toBe(FUNDO_ESCURO);
  vigia.conferir();
  await contexto.close();
});

test('fonte empacotada: servida do próprio domínio; nenhum pedido para fora; o service worker não guarda a marca nem a API', async ({
  browser,
}) => {
  const { page, contexto, vigia, fora } = await abrir(browser, 'admin', { serviceWorkers: 'allow' });
  await irParaAparencia(page);
  await page.locator('#f_font').selectOption('inter');
  const fonte = page.waitForResponse((r) => /\/app\/fontes\/inter-latin-\d+-normal\.woff2$/.test(r.url()));
  await salvar(page);
  const resposta = await fonte;
  expect(resposta.status()).toBe(200);
  expect(resposta.headers()['content-type']).toMatch(/font\/woff2/);
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.fonts].some((f) => f.family.replace(/["']/g, '') === 'Inter' && f.status === 'loaded'),
      ),
    )
    .toBe(true);
  await expect.poll(() => estilo(page, 'body', 'font-family')).toMatch(/^Inter/);

  // O service worker, ativo e controlando a página depois de recarregar.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect(page.locator('#brandForm')).toBeVisible();
  const folha = await page.evaluate(async () => {
    const r = await fetch(`${document.baseURI.replace(/\/admin\/aparencia.*$/, '')}/marca-sessao.css`);
    return { tipo: r.headers.get('content-type') ?? '', texto: (await r.text()).slice(0, 200) };
  });
  expect(folha.tipo).toMatch(/text\/css/);
  expect(folha.texto).not.toMatch(/<!doctype html/i);
  const emCache = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const nome of await caches.keys()) {
      const cache = await caches.open(nome);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls;
  });
  expect(emCache.length).toBeGreaterThan(0);
  expect(
    emCache.filter((u) =>
      /\/api\/|\/fontes\/|marca(-sessao)?\.css|css-livre\.css|tema-inicial\.js|\/uploads\//.test(u),
    ),
  ).toEqual([]);

  await page.locator('#f_font').selectOption('system');
  await salvar(page);
  expect(fora).toEqual([]);
  vigia.conferir();
  await contexto.close();
});
