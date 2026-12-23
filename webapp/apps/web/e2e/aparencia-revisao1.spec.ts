/**
 * Revisão 1 da Aparência (docs/porte-aparencia.md, "Revisão, rodada 1"): os
 * achados da tela, cada um com o gesto que o revisor fez.
 *
 * - seg1-01: o CSS livre com seletor sobre o atributo value não lê a senha
 *   digitada na entrada (o campo não é controlado, o atributo não muda);
 * - web1-01: cor fora do formato fica marcada e não é enviada;
 * - web1-02: sair da tela com a aparência mexida pergunta antes;
 * - web1-03: contraste (4,5:1) das peças da galeria nos temas claro, escuro
 *   e "seguir o aparelho";
 * - web1-04: nome longo no celular não tira o botão do menu da tela;
 * - web1-05: o "Importar tema" mostra o foco do teclado;
 * - web1-07: o alternador troca o tema no primeiro clique;
 * - web1-08: o logotipo da entrada não repete o nome para o leitor de tela;
 * - web1-09: os títulos dos cartões da Aparência são títulos (nível 2);
 * - web1-10: o campo de texto da cor mostra "#rrggbb" inteiro;
 * - fid1-10: o cartão do Moodle no Início, nos três formatos, abre em outra
 *   aba com noopener noreferrer e o aviso escondido "(abre em outra aba)".
 *
 * A marca do banco do e2e é guardada antes e devolvida no fim
 * (apoio/aparencia.ts); cada teste começa da marca padrão.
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
import {
  devolverAparencia,
  gravarChaveDaMarca,
  guardarAparencia,
  marcaPadrao,
  PREFIXO_UNIDADE,
} from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { EXTERNO } from './apoio/externo';
import { entrar, semRolagemHorizontal, vigiar, type Vigia } from './apoio/telas';
import { UPLOADS_E2E } from './apoio/uploads';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();

// PNG 8×8 de verdade (o servidor confere o tipo pelo conteúdo).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z0AswK4SAFXuAf8EPy+xAAAAAElFTkSuQmCC',
  'base64',
);
const FUNDO_CLARO = 'rgb(244, 246, 249)';
const FUNDO_ESCURO = 'rgb(15, 23, 42)';
const AVISO_SAIDA = 'Há alterações não salvas na aparência. Sair mesmo assim?';

let nomeOriginal: string | null = null;

test.beforeAll(async () => {
  await guardarAparencia(banco.pool);
  await marcaPadrao(banco.pool);
  const [linhas] = (await banco.pool.query(
    "SELECT setting_value AS v FROM settings WHERE setting_key = 'org_name'",
  )) as unknown as [{ v: string | null }[]];
  nomeOriginal = linhas[0]?.v ?? null;
});

test.afterAll(async () => {
  try {
    await devolverAparencia(banco.pool);
  } finally {
    await banco.encerrar();
  }
});

test.beforeEach(async () => {
  await marcaPadrao(banco.pool);
});

/** /uploads/... a partir da pasta do e2e (em produção, o Nginx serve o uploads/ do PHP). */
async function servirUploads(contexto: BrowserContext): Promise<void> {
  if (EXTERNO) return;
  await contexto.route('**/uploads/**', async (rota) => {
    const caminho = decodeURIComponent(new URL(rota.request().url()).pathname.replace(/^\/uploads\//, ''));
    if (caminho.includes('..')) return rota.fulfill({ status: 404, body: '' });
    try {
      await rota.fulfill({ body: await readFile(join(UPLOADS_E2E, caminho)), contentType: 'image/png' });
    } catch {
      await rota.fulfill({ status: 404, body: '' });
    }
  });
}

interface Aberto {
  page: Page;
  contexto: BrowserContext;
  vigia: Vigia;
}

/** Contexto novo; os diálogos ficam com cada teste (nenhum é aceito sozinho). */
async function abrir(
  browser: Browser,
  entrarComo: 'admin' | null = 'admin',
  opcoes: BrowserContextOptions = {},
): Promise<Aberto> {
  const contexto = await browser.newContext({ serviceWorkers: 'block', ...opcoes });
  await servirUploads(contexto);
  const vigia = vigiar(contexto);
  const page = await contexto.newPage();
  if (entrarComo) await entrar(page, entrarComo);
  return { page, contexto, vigia };
}

async function irParaAparencia(page: Page): Promise<void> {
  await page.goto('/app/admin/aparencia');
  await expect(page.getByRole('heading', { level: 1, name: 'Aparência' })).toBeVisible();
  await expect(page.locator('#brandForm')).toBeVisible();
}

const estilo = (page: Page, seletor: string, propriedade: string): Promise<string> =>
  page.evaluate(
    ([s, p]) => {
      const el = document.querySelector(s);
      return el ? getComputedStyle(el).getPropertyValue(p).trim() : '';
    },
    [seletor, propriedade] as const,
  );

test('seg1-01: o CSS livre com seletor sobre value não lê a senha digitada na entrada', async ({
  browser,
}) => {
  // A regra do revisor: uma imagem por última letra da senha.
  const regras = 'abcdefghijklmnopqrstuvwxyz0123456789@'
    .split('')
    .map(
      (c) =>
        `input[type=password][value$="${c}"]{background-image:url('/app/icones/k-${c.charCodeAt(0)}.png')}`,
    )
    .join('\n');
  await gravarChaveDaMarca(banco.pool, 'custom_css', regras);
  const { page, contexto, vigia } = await abrir(browser, null);
  const pedidos: string[] = [];
  contexto.on('request', (r) => {
    if (/\/icones\/k-/.test(new URL(r.url()).pathname)) pedidos.push(new URL(r.url()).pathname);
  });
  await page.goto('/app/entrar');
  // A folha do CSS livre está na página (a regra existe, só não casa com nada).
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.styleSheets].some((f) => {
          try {
            return [...f.cssRules].some((r) => r.cssText.includes('/app/icones/k-'));
          } catch {
            return false;
          }
        }),
      ),
    )
    .toBe(true);
  const senha = page.locator('#senha');
  await senha.pressSequentially('senha-ficticia-1a', { delay: 15 });
  await expect(senha).toHaveValue('senha-ficticia-1a');
  // O atributo value não acompanha o que se digita (no React controlado, acompanhava).
  expect(await senha.getAttribute('value')).toBeNull();
  await page.waitForTimeout(300);
  expect(pedidos, 'pedidos de imagem disparados pela senha').toEqual([]);
  vigia.conferir();
  await contexto.close();
});

test('web1-01: cor fora do formato fica marcada e não é enviada', async ({ browser }) => {
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  const puts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT' && new URL(r.url()).pathname.endsWith('/api/aparencia')) puts.push(r.url());
  });
  const campo = page.locator('#f_primary');
  await campo.fill('#12345');
  await expect(campo).toHaveClass(/is-invalid/);
  await expect(campo).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#primary_erro')).toHaveText('Use o formato #rrggbb ou #rgb (ou deixe vazio).');
  expect((await campo.getAttribute('aria-describedby')) ?? '').toContain('primary_erro');
  await page.getByRole('button', { name: 'Salvar aparência' }).click();
  await expect(
    page.locator('.portal-avisos .alert-danger').filter({ hasText: 'Corrija a cor marcada' }),
  ).toBeVisible();
  await expect(campo).toBeFocused();
  await page.waitForTimeout(300);
  expect(puts, 'PUT com a cor inválida').toEqual([]);
  // Vazio é válido (volta ao padrão): a marca some.
  await campo.fill('');
  await expect(campo).not.toHaveClass(/is-invalid/);
  vigia.conferir();
  await contexto.close();
});

test('web1-02: sair com a aparência mexida e não salva pergunta antes', async ({ browser }) => {
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  const dialogos: string[] = [];
  let aceitar = false;
  page.on('dialog', (d) => {
    dialogos.push(d.message());
    void (aceitar ? d.accept() : d.dismiss());
  });
  // Sem mudança: a galeria abre sem perguntar.
  await page.getByRole('link', { name: 'Galeria de superfícies' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/aparencia\/galeria$/);
  expect(dialogos).toEqual([]);
  await irParaAparencia(page);

  await page.locator('#f_accent').fill('#123456');
  // Cancelar fica na tela, com o que foi digitado.
  await page.getByRole('link', { name: 'Galeria de superfícies' }).click();
  await expect.poll(() => dialogos).toEqual([AVISO_SAIDA]);
  await expect(page).toHaveURL(/\/app\/admin\/aparencia$/);
  await expect(page.locator('#f_accent')).toHaveValue('#123456');
  // Sair do menu do usuário: a mesma pergunta (a da aparência), uma vez só.
  await page.locator('.portal-topbar .dropdown-toggle').click();
  await page.locator('.portal-topbar .dropdown-menu').getByRole('button', { name: 'Sair' }).click();
  await expect.poll(() => dialogos).toEqual([AVISO_SAIDA, AVISO_SAIDA]);
  await expect(page).toHaveURL(/\/app\/admin\/aparencia$/);
  // Confirmar sai.
  aceitar = true;
  await page.getByRole('link', { name: 'Galeria de superfícies' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/aparencia\/galeria$/);
  expect(dialogos).toEqual([AVISO_SAIDA, AVISO_SAIDA, AVISO_SAIDA]);
  vigia.conferir();
  await contexto.close();
});

/** Razão de contraste de cada peça de texto da página contra o fundo pintado atrás dela. */
async function contrastes(page: Page, seletores: string[]): Promise<{ onde: string; razao: number }[]> {
  return page.evaluate((lista) => {
    const tela = document.createElement('canvas');
    tela.width = tela.height = 1;
    const ctx = tela.getContext('2d', { willReadFrequently: true })!;
    // A cor (qualquer sintaxe: oklch, color-mix, color(srgb…)) composta sobre a de baixo.
    const compor = (cores: string[]): [number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 1, 1);
      for (const c of cores) {
        ctx.fillStyle = '#000000';
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 1, 1);
      }
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0]!, d[1]!, d[2]!];
    };
    const lum = ([r, g, b]: [number, number, number]) => {
      const f = (c: number) => {
        const x = c / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const fundos = (el: Element): string[] => {
      const camadas: string[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const bg = getComputedStyle(e).backgroundColor;
        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') camadas.unshift(bg);
      }
      return camadas;
    };
    const saida: { onde: string; razao: number }[] = [];
    for (const s of lista) {
      document.querySelectorAll(s).forEach((el, i) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || !(el.textContent ?? '').trim()) return;
        const camadas = fundos(el);
        const fundo = compor(camadas);
        const frente = compor([...camadas, getComputedStyle(el).color]);
        const a = lum(fundo);
        const b = lum(frente);
        const razao = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        saida.push({
          onde: `${s} #${i} "${(el.textContent ?? '').trim().slice(0, 24)}"`,
          razao: Math.round(razao * 100) / 100,
        });
      });
    }
    return saida;
  }, seletores);
}

const PECAS_DA_GALERIA = [
  'main p.text-muted',
  'main .form-text',
  'main .btn',
  'main .badge',
  'main .alert',
  'main .card-header',
  'main table td',
  'main table th',
  'main code',
  'main .form-label',
  'main .form-check-label',
  '.portal-sidebar .portal-sidebar-heading',
  '.portal-sidebar .nav-link',
];

test('web1-03: contraste das peças da galeria nos temas claro, escuro e "seguir o aparelho"', async ({
  browser,
}) => {
  const { page, contexto, vigia } = await abrir(browser, 'admin', { colorScheme: 'light' });
  const falhas: string[] = [];
  const conferir = async (tema: string) => {
    await page.goto('/app/admin/aparencia/galeria');
    await expect(page.getByRole('heading', { level: 1, name: 'Galeria de superfícies' })).toBeVisible();
    await expect(page.locator('main .badge').first()).toBeVisible();
    const medidas = await contrastes(page, PECAS_DA_GALERIA);
    expect(medidas.length, `peças medidas no tema ${tema}`).toBeGreaterThan(30);
    for (const m of medidas) if (m.razao < 4.5) falhas.push(`${tema}: ${m.onde} ${m.razao}:1`);
  };

  await conferir('claro');
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_CLARO);

  await gravarChaveDaMarca(banco.pool, 'theme_mode', 'escuro');
  await page.goto('/app/admin/aparencia/galeria');
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_ESCURO);
  await conferir('escuro');

  await gravarChaveDaMarca(banco.pool, 'theme_mode', 'auto');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/app/admin/aparencia/galeria');
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_ESCURO);
  await conferir('auto (aparelho escuro)');

  expect(falhas, 'peças abaixo de 4,5:1').toEqual([]);
  vigia.conferir();
  await contexto.close();
});

test('web1-04: nome longo no celular (360 px) não tira o botão do menu da tela', async ({ browser }) => {
  const longo = `Hospital Fictício ${'de Teste Muito Comprido '.repeat(5)}`.slice(0, 120);
  await banco.pool.query(
    `INSERT INTO settings (setting_key, setting_value) VALUES ('org_name', ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    [longo],
  );
  try {
    const { page, contexto, vigia } = await abrir(browser, 'admin', {
      viewport: { width: 360, height: 740 },
      deviceScaleFactor: 1,
    });
    for (const caminho of ['/app/', '/app/admin/aparencia']) {
      await page.goto(caminho);
      const botao = page.locator('.portal-topbar .navbar-toggler');
      await expect(botao).toBeVisible();
      const caixa = (await botao.boundingBox())!;
      expect(caixa.x, `${caminho}: início do botão`).toBeGreaterThanOrEqual(0);
      expect(caixa.x + caixa.width, `${caminho}: fim do botão`).toBeLessThanOrEqual(360);
      // O nome inteiro continua no title da marca (a tela mostra com reticências).
      await expect(page.locator('.portal-topbar .navbar-brand')).toHaveAttribute('title', longo);
      await semRolagemHorizontal(page);
      await botao.click();
      await expect(page.locator('.portal-topbar .navbar-collapse')).toHaveClass(/show/);
      await expect(page.locator('.portal-topbar .dropdown-toggle')).toBeVisible();
    }
    vigia.conferir();
    await contexto.close();
  } finally {
    await banco.pool.query(
      `INSERT INTO settings (setting_key, setting_value) VALUES ('org_name', ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [nomeOriginal],
    );
  }
});

test('web1-05: o "Importar tema" mostra o foco do teclado', async ({ browser }) => {
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  await page.getByRole('button', { name: 'Exportar tema' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('input[name="theme_file"]')).toBeFocused();
  const rotulo = page.locator('label.btn').filter({ hasText: 'Importar tema' });
  await expect.poll(() => rotulo.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');
  expect(await rotulo.evaluate((el) => getComputedStyle(el).outlineWidth)).toBe('2px');
  vigia.conferir();
  await contexto.close();
});

test('web1-07: "Sempre escuro" com o aparelho claro: o alternador troca o tema no primeiro clique', async ({
  browser,
}) => {
  await gravarChaveDaMarca(banco.pool, 'theme_mode', 'escuro');
  await gravarChaveDaMarca(banco.pool, 'theme_toggle', '1');
  const { page, contexto, vigia } = await abrir(browser, 'admin', { colorScheme: 'light' });
  await page.goto('/app/');
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_ESCURO);
  await page.locator('.portal-topbar .dropdown-toggle').click();
  await page.locator('.portal-topbar .dropdown-menu').getByRole('button', { name: /tema/i }).click();
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_CLARO);
  await expect(page.locator('html')).toHaveAttribute('data-portal-theme', 'claro');
  vigia.conferir();
  await contexto.close();
});

test('web1-08: o logotipo da entrada tem alt vazio (o nome vem no título logo abaixo)', async ({
  browser,
}) => {
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  await page
    .getByLabel('Logotipo', { exact: true })
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect(
    page.locator('.portal-avisos .alert').filter({ hasText: 'Logotipo: imagem gravada.' }),
  ).toBeVisible();
  const visitante = await abrir(browser, null);
  await visitante.page.goto('/app/entrar');
  const logo = visitante.page.locator('.portal-bare-logo img');
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute('alt', '');
  await expect(visitante.page.getByRole('heading', { level: 1 })).not.toHaveText('');
  // O leitor de tela não ouve uma imagem com o nome: nenhuma img com nome acessível na moldura.
  await expect(visitante.page.locator('.portal-bare-logo').getByRole('img')).toHaveCount(0);
  visitante.vigia.conferir();
  await visitante.contexto.close();
  vigia.conferir();
  await contexto.close();
});

test('web1-09: os cartões da Aparência têm títulos de nível 2', async ({ browser }) => {
  // Uma segunda unidade: o cartão "Identidade por unidade" só aparece com mais de uma.
  const unidade = `${PREFIXO_UNIDADE} Revisão 1`;
  await banco.pool.query('INSERT INTO doc_hospitals (name, is_active) VALUES (?, 1)', [unidade]);
  const { page, contexto, vigia } = await abrir(browser);
  await irParaAparencia(page);
  for (const nome of [
    'Identidade',
    'Cores da marca',
    'Cores de estado',
    'Tema claro e escuro',
    'Tipografia e formas',
    'Menu lateral',
    'Página inicial',
    'Tela de entrada',
    'CSS do administrador',
    'Pré-visualização',
    'Temas salvos',
    'Identidade por unidade',
  ]) {
    await expect(page.getByRole('heading', { level: 2, name: nome, exact: true }), nome).toHaveCount(1);
  }
  // As unidades, dentro do cartão, ficam um nível abaixo.
  await expect(page.getByRole('heading', { level: 3, name: unidade })).toHaveCount(1);
  vigia.conferir();
  await contexto.close();
  await banco.pool.query('DELETE FROM doc_hospitals WHERE name = ?', [unidade]);
});

test('web1-10: o campo de texto da cor mostra "#rrggbb" inteiro (1200 e 1400 px)', async ({ browser }) => {
  for (const largura of [1200, 1400]) {
    const { page, contexto, vigia } = await abrir(browser, 'admin', {
      viewport: { width: largura, height: 900 },
      deviceScaleFactor: 1,
    });
    await irParaAparencia(page);
    for (const chave of ['primary', 'accent', 'body_bg', 'sidebar_text', 'success', 'dark_body_bg']) {
      const campo = page.locator(`#f_${chave}`);
      await campo.fill('#d0d0d0');
      const { cabe, rolagem, visivel, medida } = await campo.evaluate((el: HTMLInputElement) => {
        // A largura do texto na fonte do campo contra a área de conteúdo dele.
        const cs = getComputedStyle(el);
        const ctx = document.createElement('canvas').getContext('2d')!;
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const texto = ctx.measureText(el.value).width;
        const conteudo = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        return {
          cabe: texto <= conteudo + 0.5,
          rolagem: el.scrollWidth,
          visivel: el.clientWidth,
          medida: `${texto.toFixed(1)} em ${conteudo.toFixed(1)} (campo ${el.offsetWidth}, mínimo ${cs.minWidth}, fonte ${cs.fontSize} ${cs.fontFamily})`,
        };
      });
      expect(cabe, `${largura}px: #f_${chave} corta o texto: ${medida}`).toBe(true);
      expect(rolagem, `${largura}px: #f_${chave} rola`).toBeLessThanOrEqual(visivel);
    }
    vigia.conferir();
    await contexto.close();
  }
});

test('fid1-10: o cartão do Moodle no Início abre em outra aba nos três formatos', async ({ browser }) => {
  const { page, contexto, vigia } = await abrir(browser);
  const MOODLE = { url: 'https://moodle.example.com/', rotulo: 'Ensino Fictício' };
  // O e2e não tem o Moodle ligado: o /me ganha o link (o que o servidor manda com moodle.enabled).
  await page.route('**/app/api/auth/me', async (rota) => {
    const resposta = await rota.fetch();
    const corpo = (await resposta.json()) as Record<string, unknown>;
    await rota.fulfill({ response: resposta, json: { ...corpo, moodle: MOODLE } });
  });
  for (const formato of ['cartoes', 'lista', 'mosaico']) {
    await gravarChaveDaMarca(banco.pool, 'home_layout', formato);
    await page.goto('/app/');
    await expect(page.locator(`.portal-home.portal-home-${formato}`)).toBeVisible();
    const cartao = page.locator('.portal-home a.portal-module-card').filter({ hasText: MOODLE.rotulo });
    await expect(cartao, formato).toHaveCount(1);
    await expect(cartao).toHaveAttribute('href', MOODLE.url);
    await expect(cartao).toHaveAttribute('target', '_blank');
    await expect(cartao).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(cartao.locator('.visually-hidden')).toHaveText('(abre em outra aba)');
    // O nome acessível do link diz que abre em outra aba.
    await expect(
      page.getByRole('link', { name: new RegExp(`${MOODLE.rotulo}.*\\(abre em outra aba\\)`) }),
    ).toHaveCount(1);
  }
  vigia.conferir();
  await contexto.close();
});
