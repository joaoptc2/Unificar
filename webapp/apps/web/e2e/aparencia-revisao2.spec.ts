/**
 * Revisão 2 da Aparência (docs/porte-aparencia.md, "Revisão, rodada 2"): os
 * achados da tela e do Início, cada um com o gesto que o revisor fez.
 *
 * - seg2-01: um link escrito dentro do title do mural não vira marcação no
 *   Início (nenhum <meta refresh>, <img> ou campo de senha; a página fica);
 * - seg2-02: um CR no CSS livre não deixa o seletor sobre value ler o login
 *   digitado na entrada (o campo não é controlado, e o [value] é neutralizado);
 * - seg2-03: @font-face com unicode-range no CSS livre não revela o que se
 *   digita no login (a regra sai do CSS servido);
 * - fid2-01 e web2-02: "Salvar aparência" pela tela não fixa a cor do topo nem
 *   a primária no escuro: o escuro escolhido pela tela fica com 4,5:1 nos
 *   links, no .text-primary e nas peças da galeria, e o topo acompanha a troca
 *   da primária;
 * - web2-01: com o tema pronto "Grafite (escuro)", o aviso "Tema aplicado" e
 *   os alertas da galeria continuam legíveis;
 * - web2-03: contraste de 4,5:1 (3:1 no texto grande) em todo texto visível
 *   das telas reais citadas, nos temas claro, escuro e "seguir o aparelho";
 * - web2-04: os selos de contraste das "Cores de estado" ficam dentro da
 *   coluna em 1200, 1280 e 1400 px;
 * - fid2-02: o Início é o do PHP (título, linha de apoio, mural, colunas e
 *   cartões) em cada formato e combinação das chaves — o diferencial do §7.1.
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
import { idDoSetor } from './apoio/documentos';
import { EXTERNO } from './apoio/externo';
import { entrarNoPhp, PHP, servirArquivosDoPhp } from './apoio/php';
import { entrar, vigiar, type Vigia } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();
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

test.beforeEach(async () => {
  await marcaPadrao(banco.pool);
});

interface Aberto {
  page: Page;
  contexto: BrowserContext;
  vigia: Vigia;
}

async function abrir(
  browser: Browser,
  entrarComo: 'admin' | 'editor' | null = 'admin',
  opcoes: BrowserContextOptions = {},
): Promise<Aberto> {
  const contexto = await browser.newContext({ serviceWorkers: 'block', deviceScaleFactor: 1, ...opcoes });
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

async function salvarAparencia(page: Page): Promise<void> {
  const resposta = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/app/api/aparencia' && r.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Salvar aparência' }).click();
  expect((await resposta).status()).toBe(200);
  await expect(page.locator('.portal-avisos .alert').filter({ hasText: 'Aparência salva' })).toBeVisible();
}

const estilo = (page: Page, seletor: string, propriedade: string): Promise<string> =>
  page.evaluate(
    ([s, p]) => {
      const el = document.querySelector(s);
      return el ? getComputedStyle(el).getPropertyValue(p).trim() : '';
    },
    [seletor, propriedade] as const,
  );

async function chaveDaMarca(k: string): Promise<string | null> {
  const [linhas] = (await banco.pool.query('SELECT setting_value AS v FROM settings WHERE setting_key = ?', [
    `brand.${k}`,
  ])) as unknown as [{ v: string | null }[]];
  return linhas[0]?.v ?? null;
}

/** Os pedidos que casam com o padrão, guardados e respondidos com 404 (nada sai da máquina). */
async function gravarPedidos(contexto: BrowserContext, padrao: RegExp): Promise<string[]> {
  const pedidos: string[] = [];
  await contexto.route(
    (url) => padrao.test(url.href),
    async (rota) => {
      pedidos.push(new URL(rota.request().url()).pathname);
      await rota.fulfill({ status: 404, body: '' });
    },
  );
  return pedidos;
}

/**
 * A razão de contraste de cada texto visível (o elemento que tem texto
 * próprio) sobre o fundo composto das camadas de trás — como o medidor do
 * revisor. Fora da conta: o que tem imagem ou gradiente atrás (o topo, a
 * foto da entrada), o escondido só da vista (.visually-hidden), o controle
 * desabilitado (a WCAG 1.4.3 não pede contraste de componente inativo) e a
 * amostra de cor da galeria (.portal-amostra-cor: mostra a cor da paleta
 * com o "texto sobre ela" que o selo ao lado mede — é o dado exibido, como
 * no PHP).
 */
async function contrasteDosTextos(
  page: Page,
  escopo: string,
): Promise<{ onde: string; razao: number; grande: boolean }[]> {
  return page.evaluate((sel) => {
    // A cor em qualquer sintaxe (oklch, color-mix, color(srgb…)) composta
    // sobre a de baixo, pelo próprio navegador (o canvas), como no web1-03.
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
    const saida: { onde: string; razao: number; grande: boolean }[] = [];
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
      // As camadas de trás até a primeira opaca (o que fica atrás dela não
      // aparece); imagem ou gradiente antes dela: fora da conta.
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
      saida.push({
        onde: `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.textContent ?? '').trim().slice(0, 30)}"`,
        razao: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100,
        grande: tamanho >= 24 || (negrito && tamanho >= 18.66),
      });
    }
    return saida;
  }, escopo);
}

const abaixo = (medidas: { onde: string; razao: number; grande: boolean }[]) =>
  medidas.filter((m) => m.razao < (m.grande ? 3 : 4.5)).map((m) => `${m.onde} ${m.razao}:1`);

/**
 * Todo texto da galeria (o conteúdo e o menu lateral): as peças do web1-03
 * (aparencia-revisao1.spec.ts) e mais o link comum e o .text-primary, que o
 * web1-03 não media.
 */
async function contrasteDaGaleria(page: Page): Promise<string[]> {
  const medidas = [
    ...(await contrasteDosTextos(page, 'main')),
    ...(await contrasteDosTextos(page, '.portal-sidebar')),
  ];
  expect(medidas.length).toBeGreaterThan(30);
  expect(medidas.some((m) => m.onde.startsWith('a.'))).toBe(true);
  return abaixo(medidas);
}

test('seg2-01: um link dentro do title do mural não vira marcação nem tira o Início do lugar', async ({
  browser,
}) => {
  const titulo =
    "<a href='index.php?m=auth&a=portal'><meta http-equiv=refresh content='2;url=https://phish.example/entrar'>" +
    '<img src=x id=injetado><input id=campo-injetado type=password placeholder=Senha>';
  await gravarChaveDaMarca(banco.pool, 'home_message', `<p title="${titulo}">Aviso fictício</p>`);
  const { page, contexto, vigia } = await abrir(browser, null);
  const fora = await gravarPedidos(contexto, /^https?:\/\/phish\.example\//);
  await entrar(page, 'editor');
  const mural = page.locator('.portal-home-mural');
  await expect(mural).toContainText('Aviso fictício');
  await page.waitForTimeout(3500);
  expect(new URL(page.url()).pathname).toMatch(/^\/app\/?$/);
  expect(await page.locator('body meta[http-equiv]').count()).toBe(0);
  expect(await page.locator('#injetado').count()).toBe(0);
  expect(await page.locator('#campo-injetado').count()).toBe(0);
  expect(await mural.locator('p').getAttribute('title')).toBe(titulo);
  expect(fora).toEqual([]);
  vigia.conferir();
  await contexto.close();
});

test('seg2-02: um CR no CSS livre não deixa o seletor sobre value ler o login digitado', async ({
  browser,
}) => {
  const regras = '0123456789.-'
    .split('')
    .map((c) => `input#login[value$="${c}"]{background-image:url('/app/icones/k-${c.charCodeAt(0)}.png')}`)
    .join('');
  await gravarChaveDaMarca(banco.pool, 'custom_css', `a{b:"x\r}${regras}`);
  const { page, contexto, vigia } = await abrir(browser, null);
  const pedidos = await gravarPedidos(contexto, /\/app\/icones\/k-\d+\.png/);
  await page.goto('/app/entrar');
  const campo = page.locator('#login');
  await campo.pressSequentially('000.000.001-91');
  await expect(campo).toHaveValue('000.000.001-91');
  await page.waitForTimeout(500);
  expect(await campo.getAttribute('value')).toBeFalsy();
  expect(pedidos).toEqual([]);
  // O que o navegador leu: a regra continua, sem o seletor sobre value.
  const lidas = await page.evaluate(() =>
    [...document.styleSheets]
      .filter((f) => (f.href ?? '').includes('css-livre.css'))
      .flatMap((f) => [...f.cssRules].map((r) => r.cssText)),
  );
  expect(lidas.join('\n')).toContain('data-portal-sem-valor');
  expect(lidas.join('\n')).not.toMatch(/\[value/);
  vigia.conferir();
  await contexto.close();
});

test('seg2-03: @font-face no CSS livre não revela o que se digita no login', async ({ browser }) => {
  const faces = '0123456789.-'
    .split('')
    .map((c) => {
      const codigo = c.charCodeAt(0);
      return `@font-face{font-family:vaza;src:url('/app/icones/d-${codigo}.woff2');unicode-range:U+00${codigo.toString(16)}}`;
    })
    .join('');
  await gravarChaveDaMarca(banco.pool, 'custom_css', `${faces}#login{font-family:vaza,sans-serif}`);
  const { page, contexto, vigia } = await abrir(browser, null);
  const pedidos = await gravarPedidos(contexto, /\/app\/icones\/d-\d+\.woff2/);
  await page.goto('/app/entrar');
  await page.locator('#login').pressSequentially('000.000.001-91');
  await page.waitForTimeout(800);
  expect(pedidos).toEqual([]);
  vigia.conferir();
  await contexto.close();
});

test('fid2-01 e web2-02: salvar pela tela não fixa a cor do topo nem a primária no escuro', async ({
  browser,
}) => {
  const { page, contexto, vigia } = await abrir(browser, 'admin', { colorScheme: 'light' });
  await irParaAparencia(page);
  // As duas aparecem vazias, com a cor que vale no lugar do texto.
  await expect(page.locator('#f_topbar_bg')).toHaveValue('');
  await expect(page.locator('#f_topbar_bg')).toHaveAttribute('placeholder', '#0d5c8f');
  await expect(page.locator('#f_dark_primary')).toHaveValue('');
  await expect(page.locator('#f_dark_primary')).toHaveAttribute('placeholder', /^#[0-9a-f]{6}$/);
  expect(await page.locator('#f_dark_primary').getAttribute('placeholder')).not.toBe('#0d5c8f');

  // "Salvar" sem mexer em nada: as duas continuam vazias.
  await salvarAparencia(page);
  expect(await chaveDaMarca('topbar_bg')).toBeNull();
  expect(await chaveDaMarca('dark_primary')).toBeNull();

  // "Sempre escuro" escolhido pela tela (a tela aberta de novo: depois do
  // "Salvar" ela recarrega os valores do servidor).
  await irParaAparencia(page);
  await expect(page.locator('#f_topbar_bg')).toHaveValue('');
  await page.locator('#f_theme_mode').selectOption('escuro');
  await salvarAparencia(page);
  expect(await chaveDaMarca('theme_mode')).toBe('escuro');
  expect(await chaveDaMarca('topbar_bg')).toBeNull();
  expect(await chaveDaMarca('dark_primary')).toBeNull();
  await page.goto('/app/admin/aparencia/galeria');
  await expect(page.getByRole('heading', { level: 1, name: 'Galeria de superfícies' })).toBeVisible();
  await expect.poll(() => estilo(page, 'body', 'background-color')).toBe(FUNDO_ESCURO);
  expect(await contrasteDaGaleria(page), 'textos abaixo de 4,5:1 no escuro escolhido pela tela').toEqual([]);

  // Depois, só a primária trocada (e o modo de volta ao claro): o topo acompanha.
  await irParaAparencia(page);
  await page.locator('#f_primary').fill('#9d174d');
  await page.locator('#f_theme_mode').selectOption('claro');
  await salvarAparencia(page);
  expect(await chaveDaMarca('topbar_bg')).toBeNull();
  await page.goto('/app/');
  await expect
    .poll(() => estilo(page, 'html', '--portal-topbar-bg'))
    .toBe('linear-gradient(90deg, #7a123c, #9d174d)');
  vigia.conferir();
  await contexto.close();
});

test('web2-01: com o tema pronto "Grafite (escuro)", o aviso e os alertas continuam legíveis', async ({
  browser,
}) => {
  const { page, contexto, vigia } = await abrir(browser, 'admin', { colorScheme: 'light' });
  await irParaAparencia(page);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Aplicar o tema Grafite (escuro)' }).click();
  const aviso = page.locator('.portal-avisos .alert').filter({ hasText: 'Tema aplicado' });
  await expect(aviso).toBeVisible();
  expect(abaixo(await contrasteDosTextos(page, '.portal-avisos')), 'aviso "Tema aplicado"').toEqual([]);
  await page.goto('/app/admin/aparencia/galeria');
  await expect(page.locator('main .alert').first()).toBeVisible();
  const alertas = await page.evaluate(() =>
    [...document.querySelectorAll('main .alert')].map((e) => e.textContent?.trim().slice(0, 20)),
  );
  expect(alertas.length).toBeGreaterThanOrEqual(4);
  // Só os alertas aqui. O resto da camada de contraste com o Grafite (texto
  // secundário, código, botões contornados, link-botão, título do menu) está
  // em aparencia-revisao3.spec.ts, que compara o que sobra com o PHP (PDA28).
  const medidas = (await contrasteDosTextos(page, 'main')).filter((m) =>
    /^[a-z0-9]+\.(?:[^ "]*\.)?alert(?:\.| )/.test(m.onde),
  );
  expect(medidas.length).toBeGreaterThanOrEqual(4);
  expect(abaixo(medidas), 'alertas da galeria com o Grafite').toEqual([]);
  vigia.conferir();
  await contexto.close();
});

test('web2-03: contraste nas telas reais (entrada, Documentos, configuração, Aparência) nos três temas', async ({
  browser,
}) => {
  test.slow();
  const setor = await idDoSetor(banco.pool, 'Qualidade');
  // `pecas`: as peças que o revisor mediu abaixo de 4,5:1 têm de estar na conta.
  const rotas: { caminho: string; escopo: string; pecas: RegExp[]; antes?: (p: Page) => Promise<void> }[] = [
    {
      caminho: '/app/documentos/controlados',
      escopo: 'main',
      pecas: [/badge-valido/, /badge-vencido/, /^th\./],
    },
    {
      caminho: '/app/documentos/nao-controlados',
      escopo: 'main',
      pecas: [/bg-primary-subtle\.text-primary/],
    },
    { caminho: '/app/admin/documentos/setores', escopo: 'main', pecas: [/badge-ativo/, /^th\./] },
    { caminho: '/app/admin/documentos/categorias', escopo: 'main', pecas: [/badge-ativo/] },
    {
      caminho: `/app/admin/documentos/setores/${setor}/usuarios`,
      escopo: 'main',
      pecas: [/bg-primary-subtle\.text-primary/],
    },
    {
      caminho: '/app/documentos/novo',
      escopo: 'main',
      pecas: [/btn-outline-primary[^ ]* "Enviar arquivo"/],
      antes: async (p) => {
        await p.locator('label[for="doc-origem-arquivo"]').click();
        await expect(p.locator('#doc-origem-arquivo')).toBeChecked();
      },
    },
    { caminho: '/app/admin/aparencia', escopo: 'main', pecas: [/form-label/] },
  ];
  const falhas: string[] = [];
  for (const [modo, esquema] of [
    ['claro', 'light'],
    ['escuro', 'dark'],
    ['auto', 'dark'],
  ] as const) {
    await gravarChaveDaMarca(banco.pool, 'theme_mode', modo);
    const visitante = await abrir(browser, null, { colorScheme: esquema });
    await visitante.page.goto('/app/entrar');
    await expect(visitante.page.locator('#login')).toBeVisible();
    const naEntrada = await contrasteDosTextos(visitante.page, '.portal-bare-card');
    expect(
      naEntrada.some((m) => /btn-primary[^ ]* "Entrar"/.test(m.onde)),
      'o botão Entrar medido',
    ).toBe(true);
    for (const f of abaixo(naEntrada)) falhas.push(`${modo} /app/entrar: ${f}`);
    await visitante.contexto.close();
    const { page, contexto } = await abrir(browser, 'admin', { colorScheme: esquema });
    for (const r of rotas) {
      await page.goto(r.caminho);
      await expect(page.locator('main h1').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      if (r.antes) await r.antes(page);
      const medidas = await contrasteDosTextos(page, r.escopo);
      for (const peca of r.pecas) {
        expect(
          medidas.some((m) => peca.test(m.onde)),
          `${modo} ${r.caminho}: ${peca} medida`,
        ).toBe(true);
      }
      for (const f of abaixo(medidas)) falhas.push(`${modo} ${r.caminho}: ${f}`);
    }
    await contexto.close();
  }
  expect(falhas, 'textos abaixo de 4,5:1 (3:1 no grande)').toEqual([]);
});

test('web2-04: os selos de contraste das "Cores de estado" ficam dentro da coluna (1200, 1280, 1400 px)', async ({
  browser,
}) => {
  for (const largura of [1200, 1280, 1400]) {
    const { page, contexto } = await abrir(browser, 'admin', { viewport: { width: largura, height: 900 } });
    await irParaAparencia(page);
    const cartao = page
      .locator('.card')
      .filter({ has: page.getByRole('heading', { name: 'Cores de estado' }) });
    await expect(cartao.locator('[data-teste="selo-contraste"]').first()).toBeVisible();
    const caixas = await cartao.evaluate((c) => {
      const borda = c.getBoundingClientRect();
      return [...c.querySelectorAll('.row > div')].map((col) => {
        const selo = col.querySelector('[data-teste="selo-contraste"]')!.getBoundingClientRect();
        const caixa = col.getBoundingClientRect();
        const estilo = getComputedStyle(col);
        return {
          rotulo: col.querySelector('label span')?.textContent ?? '',
          selo: { esq: selo.left, dir: selo.right, topo: selo.top, base: selo.bottom },
          coluna: {
            esq: caixa.left + parseFloat(estilo.paddingLeft),
            dir: caixa.right - parseFloat(estilo.paddingRight),
          },
          cartao: borda.right,
          rotulos: [...c.querySelectorAll('.row > div label span')]
            .filter((s) => !col.contains(s))
            .map((s) => s.getBoundingClientRect())
            .map((r) => ({ esq: r.left, dir: r.right, topo: r.top, base: r.bottom })),
        };
      });
    });
    expect(caixas.length).toBe(4);
    for (const c of caixas) {
      const rotulo = `${largura} px, ${c.rotulo}`;
      expect(c.selo.esq, `${rotulo}: começo do selo`).toBeGreaterThanOrEqual(c.coluna.esq - 1);
      expect(c.selo.dir, `${rotulo}: fim do selo`).toBeLessThanOrEqual(c.coluna.dir + 1);
      expect(c.selo.dir, `${rotulo}: fim do selo no cartão`).toBeLessThanOrEqual(c.cartao);
      for (const r of c.rotulos) {
        const cobre =
          c.selo.esq < r.dir && c.selo.dir > r.esq && c.selo.topo < r.base && c.selo.base > r.topo;
        expect(cobre, `${rotulo}: o selo cobre outro rótulo`).toBe(false);
      }
    }
    await contexto.close();
  }
});

// ---------------------------------------------------------------------------
// fid2-02: o diferencial do Início contra o PHP (§7.1)
// ---------------------------------------------------------------------------

interface InicioExtraido {
  titulo: string | null;
  apoio: string | null;
  mural: string | null;
  linha: string | null;
  colunas: string[];
  cartoes: Record<string, { classe: string; icone: string | null; descricao: string | null }>;
}

async function extrairInicio(page: Page): Promise<InicioExtraido> {
  return page.evaluate(() => {
    const texto = (e: Element | null | undefined) => (e ? (e.textContent ?? '').trim() : null);
    const cabeca = document.querySelector('.portal-main .mb-4 > h1.h4');
    const linha = document.querySelector('.portal-main .portal-home');
    const cartoes: InicioExtraido['cartoes'] = {};
    for (const a of linha?.querySelectorAll('.portal-module-card') ?? []) {
      const nome = texto(a.querySelector('.fw-semibold'))!;
      const i = a.querySelector('.module-icon i');
      cartoes[nome] = {
        classe: a.className,
        icone: i ? ([...i.classList].find((c) => c.startsWith('bi-')) ?? '') : null,
        descricao: texto(a.querySelector('.small.text-muted:not(.bi)')),
      };
    }
    return {
      titulo: texto(cabeca),
      apoio: cabeca ? texto(cabeca.parentElement?.querySelector('p.text-muted')) : null,
      mural: document.querySelector('.portal-main .portal-home-mural')?.className ?? null,
      linha: linha?.className ?? null,
      colunas: [...new Set([...(linha?.children ?? [])].map((c) => c.className))],
      cartoes,
    };
  });
}

test('fid2-02: o Início é o do PHP em cada formato e combinação das chaves', async ({ browser }) => {
  test.skip(EXTERNO, 'o diferencial lê o PHP de teste (php -S) e grava a marca direto no banco');
  test.slow();
  const app = await abrir(browser, 'admin');
  const ctxPhp = await browser.newContext({ serviceWorkers: 'block' });
  await servirArquivosDoPhp(ctxPhp);
  const php = await ctxPhp.newPage();
  await entrarNoPhp(php);
  const titulos = ['', 'Bem-vindo, {nome}', '{primeiro_nome}, bom plantão', 'Sem marcador'];
  const tons = ['info', 'primary', 'success', 'warning', 'neutro', 'inexistente'];
  const divergencias: string[] = [];
  let combinacoes = 0;
  let cartoesComparados = 0;
  for (const formato of ['cartoes', 'lista', 'mosaico']) {
    for (const colunas of ['2', '3', '4', '6']) {
      for (const desc of ['0', '1']) {
        for (const icones of ['0', '1']) {
          const i = combinacoes++;
          const chaves: Record<string, string> = {
            home_layout: formato,
            home_columns: colunas,
            home_show_desc: desc,
            home_show_icons: icones,
            home_greeting: i % 7 === 6 ? '0' : '1',
            home_title: titulos[i % titulos.length]!,
            home_subtitle: i % 2 === 0 ? '' : 'Linha de apoio fictícia',
            home_message: i % 3 === 0 ? '' : '<p>Aviso <b>fictício</b> do mural</p>',
            home_message_tone: tons[i % tons.length]!,
          };
          for (const [k, v] of Object.entries(chaves)) await gravarChaveDaMarca(banco.pool, k, v);
          await app.page.goto('/app/');
          await expect(app.page.locator('.portal-main .portal-home')).toHaveClass(
            new RegExp(`portal-home-${formato}`),
          );
          await php.goto(`${PHP}/index.php`);
          await expect(php.locator('.portal-main .portal-home')).toBeVisible();
          const a = await extrairInicio(app.page);
          const p = await extrairInicio(php);
          const rotulo = JSON.stringify(chaves);
          const comuns = Object.keys(a.cartoes).filter((n) => Object.hasOwn(p.cartoes, n));
          if (comuns.length === 0) divergencias.push(`${rotulo}: nenhum cartão em comum`);
          for (const campo of ['titulo', 'apoio', 'mural', 'linha'] as const) {
            if (a[campo] !== p[campo])
              divergencias.push(`${rotulo}: ${campo} app=${a[campo]} php=${p[campo]}`);
          }
          if (JSON.stringify(a.colunas) !== JSON.stringify(p.colunas)) {
            divergencias.push(`${rotulo}: colunas app=${a.colunas.join('|')} php=${p.colunas.join('|')}`);
          }
          for (const nome of comuns) {
            cartoesComparados++;
            if (JSON.stringify(a.cartoes[nome]) !== JSON.stringify(p.cartoes[nome])) {
              divergencias.push(
                `${rotulo}: cartão ${nome} app=${JSON.stringify(a.cartoes[nome])} php=${JSON.stringify(p.cartoes[nome])}`,
              );
            }
          }
        }
      }
    }
  }
  expect(combinacoes).toBe(48);
  expect(cartoesComparados).toBeGreaterThanOrEqual(48);
  expect(divergencias).toEqual([]);
  app.vigia.conferir();
  await app.contexto.close();
  await ctxPhp.close();
});
