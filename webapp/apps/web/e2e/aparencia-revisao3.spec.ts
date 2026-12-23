/**
 * Revisão "correção das correções" da Aparência (docs/porte-aparencia.md,
 * §18): as duas correções da rodada 2 que a verificação independente achou
 * incompletas, cada uma com o gesto do revisor.
 *
 * - web2-01: com o tema pronto "Grafite (escuro)" (fundo escuro no modo
 *   claro), a camada de contraste do app (texto apagado, código, botões
 *   contornados, link-botão, título do menu, alertas) não deixa peça abaixo
 *   de 4,5:1 na galeria, na Aparência e em Documentos controlados; e o resto
 *   que fica abaixo é só o que o PHP também deixa (PDA28: o texto claro da
 *   paleta sobre os cartões brancos), medido no PHP no mesmo teste. Também
 *   com o Grafite como o revisor gravou (menu mais escuro com o texto do
 *   menu padrão): o título do menu em 4,5:1.
 * - web1-07: com tema claro e fundo escuro, o primeiro clique em "Tema
 *   claro/escuro" troca para o escuro — com o aparelho claro e com o escuro —
 *   e no modo "seguir o aparelho" o primeiro clique leva ao oposto do
 *   aparelho.
 *
 * A marca do banco do e2e é guardada antes e devolvida no fim
 * (apoio/aparencia.ts); cada teste começa da marca padrão.
 */
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { EXTERNO } from './apoio/externo';
import { entrarNoPhp, PHP, servirArquivosDoPhp } from './apoio/php';
import { entrar, vigiar, type Vigia } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();
const FUNDO_ESCURO = 'rgb(15, 23, 42)';
const FUNDO_GRAFITE = 'rgb(17, 24, 39)';
const TELA = { width: 1400, height: 1000 };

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

test.beforeEach(async () => {
  await marcaPadrao(banco.pool);
});

interface Aberto {
  page: Page;
  contexto: BrowserContext;
  vigia: Vigia;
}

async function abrir(browser: Browser, opcoes: BrowserContextOptions = {}): Promise<Aberto> {
  const contexto = await browser.newContext({
    serviceWorkers: 'block',
    deviceScaleFactor: 1,
    viewport: TELA,
    ...opcoes,
  });
  const vigia = vigiar(contexto);
  const page = await contexto.newPage();
  await entrar(page, 'admin');
  return { page, contexto, vigia };
}

const estilo = (page: Page, seletor: string, propriedade: string): Promise<string> =>
  page.evaluate(
    ([s, p]) => {
      const el = document.querySelector(s);
      return el ? getComputedStyle(el).getPropertyValue(p).trim() : '';
    },
    [seletor, propriedade] as const,
  );

interface Medida {
  onde: string;
  /** O texto da peça, com os espaços juntados (para achar a mesma peça no PHP). */
  texto: string;
  razao: number;
  grande: boolean;
  /** A peça é da camada de contraste do app (portal.css, "web1-03"). */
  camada: boolean;
}

/**
 * A razão de contraste de cada texto visível sobre o fundo composto das
 * camadas de trás — a mesma conta do contrasteDosTextos da revisão 2
 * (aparencia-revisao2.spec.ts): canvas para compor qualquer sintaxe de cor,
 * fora o que tem imagem ou gradiente atrás, o escondido, o desabilitado e a
 * amostra de cor da galeria.
 */
async function medir(page: Page, escopo: string): Promise<Medida[]> {
  return page.evaluate((sel) => {
    const tela = document.createElement('canvas');
    tela.width = tela.height = 1;
    const ctx = tela.getContext('2d', { willReadFrequently: true })!;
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
    const opaca = (cor: string): boolean => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = 'rgba(0,0,0,0)';
      ctx.fillStyle = cor;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data[3] === 255;
    };
    const lum = ([r, g, b]: [number, number, number]) => {
      const f = (v: number) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const CAMADA = '.text-muted, code, [class*="btn-outline-"], .btn-link, .portal-sidebar-heading, .alert';
    const saida: Medida[] = [];
    const raiz = document.querySelector(sel);
    if (!raiz) return saida;
    for (const el of [raiz, ...raiz.querySelectorAll('*')] as HTMLElement[]) {
      const proprio = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
      if (!proprio) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (el.closest('.visually-hidden, [hidden], [aria-hidden="true"], .portal-amostra-cor')) continue;
      if (el.closest('button:disabled, fieldset:disabled, .disabled, [aria-disabled="true"]')) continue;
      if ((el as HTMLInputElement).disabled) continue;
      let invisivel = false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.1) invisivel = true;
      }
      if (invisivel) continue;
      const camadas: string[] = [];
      let comImagem = false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        const bg = cs.backgroundColor;
        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
          camadas.unshift(bg);
          if (opaca(bg)) break;
        }
        if (cs.backgroundImage !== 'none') {
          comImagem = true;
          break;
        }
      }
      if (comImagem) continue;
      const cs = getComputedStyle(el);
      const fundo = compor(camadas);
      const frente = compor([...camadas, cs.color]);
      const a = lum(fundo);
      const b = lum(frente);
      const tamanho = parseFloat(cs.fontSize);
      const negrito = Number(cs.fontWeight) >= 700;
      const texto = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      saida.push({
        onde: `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${texto.slice(0, 30)}"`,
        texto,
        razao: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100,
        grande: tamanho >= 24 || (negrito && tamanho >= 18.66),
        // Da camada: a própria peça ou o texto que herda a cor dela (o
        // <strong> dentro do texto apagado); um link dentro do texto apagado
        // tem a cor de link da paleta, não a da camada.
        camada:
          el.matches(CAMADA) ||
          (el.closest(CAMADA) !== null && getComputedStyle(el.closest(CAMADA)!).color === cs.color),
      });
    }
    return saida;
  }, escopo);
}

const abaixo = (medidas: Medida[]) => medidas.filter((m) => m.razao < (m.grande ? 3 : 4.5));
const chave = (m: Medida) => m.texto.slice(0, 24);

/** O conteúdo e o menu lateral da página aberta. */
async function medirPagina(page: Page): Promise<Medida[]> {
  await page.waitForLoadState('networkidle');
  return [...(await medir(page, 'main')), ...(await medir(page, '.portal-sidebar'))];
}

/** As mesmas telas no app e no PHP (o PHP é a especificação: PDA28 é o que ele deixa). */
const PARES: { app: string; php: string; titulo: RegExp }[] = [
  {
    app: '/app/admin/aparencia/galeria',
    php: '/index.php?m=admin&a=surfaces',
    titulo: /Galeria de superfícies/,
  },
  { app: '/app/admin/aparencia', php: '/index.php?m=admin&a=appearance', titulo: /Aparência/ },
  {
    app: '/app/documentos/controlados',
    php: '/index.php?m=documentos&url=documents',
    titulo: /controlados/i,
  },
];

test('web2-01: com o Grafite, a camada de contraste não deixa peça abaixo de 4,5:1 e o resto é o do PHP (PDA28)', async ({
  browser,
}) => {
  test.skip(EXTERNO, 'compara com o PHP do e2e (php -S); no ensaio o PHP é o mesmo domínio, atrás do Nginx');
  test.slow();
  // O gesto do revisor: o tema pronto aplicado pela tela.
  const { page, contexto, vigia } = await abrir(browser, { colorScheme: 'light' });
  await page.goto('/app/admin/aparencia');
  await expect(page.locator('#brandForm')).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Aplicar o tema Grafite (escuro)' }).click();
  await expect(page.locator('.portal-avisos .alert').filter({ hasText: 'Tema aplicado' })).toBeVisible();

  const php = await browser.newContext({ deviceScaleFactor: 1, viewport: TELA, colorScheme: 'light' });
  await servirArquivosDoPhp(php);
  const paginaPhp = await php.newPage();
  await entrarNoPhp(paginaPhp, 'admin');

  const daCamada: string[] = [];
  const foraDoPhp: string[] = [];
  for (const par of PARES) {
    await page.goto(par.app);
    await expect(page.locator('main h1').first()).toHaveText(par.titulo);
    await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_GRAFITE);
    const noApp = await medirPagina(page);
    await paginaPhp.goto(`${PHP}${par.php}`);
    await expect(paginaPhp.locator('main h1, main h4, main .h4').first()).toBeVisible();
    const noPhp = await medirPagina(paginaPhp);
    expect(noPhp.length, `${par.php}: peças medidas no PHP`).toBeGreaterThan(30);
    const doPhp = new Set(abaixo(noPhp).map(chave));
    for (const m of abaixo(noApp)) {
      if (m.camada) daCamada.push(`${par.app}: ${m.onde} ${m.razao}:1`);
      else if (!doPhp.has(chave(m))) foraDoPhp.push(`${par.app}: ${m.onde} ${m.razao}:1`);
    }
    if (par.app.endsWith('/galeria')) {
      // As peças da camada que o revisor mediu têm de estar na conta.
      for (const peca of [
        /^code\./,
        /text-muted/,
        /btn-outline-success/,
        /btn-outline-secondary/,
        /sidebar-heading/,
      ]) {
        expect(
          noApp.some((m) => m.camada && peca.test(m.onde)),
          `${peca} medida na galeria`,
        ).toBe(true);
      }
    }
  }
  expect(daCamada, 'peças da camada de contraste abaixo de 4,5:1 com o Grafite').toEqual([]);
  expect(foraDoPhp, 'peças abaixo de 4,5:1 que o PHP não deixa (além de PDA28)').toEqual([]);
  vigia.conferir();
  await php.close();
  await contexto.close();
});

test('web2-01: menu escuro com o texto do menu padrão (o Grafite do revisor): título do menu e camada em 4,5:1', async ({
  browser,
}) => {
  for (const [k, v] of Object.entries({
    body_bg: '#111827',
    sidebar_bg: '#0b1220',
    theme_mode: 'claro',
    primary: '#60a5fa',
  })) {
    await gravarChaveDaMarca(banco.pool, k, v);
  }
  const { page, contexto, vigia } = await abrir(browser, { colorScheme: 'light' });
  const falhas: string[] = [];
  for (const caminho of [
    '/app/admin/aparencia/galeria',
    '/app/admin/aparencia',
    '/app/documentos/controlados',
  ]) {
    await page.goto(caminho);
    await expect(page.locator('main h1').first()).toBeVisible();
    const medidas = await medirPagina(page);
    const titulos = medidas.filter((m) => m.onde.includes('portal-sidebar-heading'));
    expect(titulos.length, `${caminho}: títulos do menu medidos`).toBeGreaterThan(0);
    for (const m of abaixo(medidas)) if (m.camada) falhas.push(`${caminho}: ${m.onde} ${m.razao}:1`);
  }
  expect(falhas, 'peças da camada abaixo de 4,5:1').toEqual([]);
  vigia.conferir();
  await contexto.close();
});

/** Abre o menu do usuário (se ainda não estiver aberto) e clica em "Tema claro/escuro". */
async function alternar(page: Page): Promise<void> {
  const item = page.locator('.portal-topbar .dropdown-menu').getByRole('button', { name: /tema/i });
  if (!(await item.isVisible())) await page.locator('.portal-topbar .dropdown-toggle').click();
  await item.click();
}

test('web1-07: tema claro com fundo escuro: o primeiro clique troca para o escuro (aparelho claro e escuro)', async ({
  browser,
}) => {
  for (const [k, v] of Object.entries({
    body_bg: '#111827',
    sidebar_bg: '#0b1220',
    theme_mode: 'claro',
    primary: '#60a5fa',
    theme_toggle: '1',
  })) {
    await gravarChaveDaMarca(banco.pool, k, v);
  }
  for (const esquema of ['light', 'dark'] as const) {
    const { page, contexto, vigia } = await abrir(browser, { colorScheme: esquema });
    await page.goto('/app/');
    await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_GRAFITE);
    await expect(page.locator('html')).not.toHaveAttribute('data-portal-theme', /./);
    await alternar(page);
    await expect(page.locator('html'), `aparelho ${esquema}: 1º clique`).toHaveAttribute(
      'data-portal-theme',
      'escuro',
    );
    await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_ESCURO);
    await alternar(page);
    await expect(page.locator('html'), `aparelho ${esquema}: 2º clique`).toHaveAttribute(
      'data-portal-theme',
      'claro',
    );
    await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_GRAFITE);
    vigia.conferir();
    await contexto.close();
  }
});

test('web1-07: "seguir o aparelho": o primeiro clique leva ao oposto do aparelho', async ({ browser }) => {
  await gravarChaveDaMarca(banco.pool, 'theme_mode', 'auto');
  for (const [esquema, fundoAntes, novo, fundoDepois] of [
    ['light', 'rgb(244, 246, 249)', 'escuro', FUNDO_ESCURO],
    ['dark', FUNDO_ESCURO, 'claro', 'rgb(244, 246, 249)'],
  ] as const) {
    const { page, contexto, vigia } = await abrir(browser, { colorScheme: esquema });
    await page.goto('/app/');
    await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(fundoAntes);
    await alternar(page);
    await expect(page.locator('html'), `aparelho ${esquema}`).toHaveAttribute('data-portal-theme', novo);
    await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(fundoDepois);
    vigia.conferir();
    await contexto.close();
  }
});
