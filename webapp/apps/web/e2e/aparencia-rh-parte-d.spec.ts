/**
 * RH parte (d) nos temas (docs/porte-rh-parte-d.md §7.6 e §15): a Minha Área
 * (Início, Brindes, Solicitações e, desde a junção com a parte c, Comunicados,
 * Pesquisas e Denúncias), Solicitações, Brindes, o formulário do
 * brinde e o Dashboard nos temas claro, escuro e "seguir o aparelho" com o
 * aparelho escuro, sem texto abaixo de 4,5:1 (3:1 no texto grande) — os
 * selos de status e de pontos, os números dos cartões e o cabeçalho com o
 * degradê (este fica de fora da conta: texto sobre imagem ou degradê não tem
 * um fundo só, a mesma regra do medirContraste). A busca global (Ctrl+K)
 * entra aberta, com resultados e o item ativo (revisão 1, web1-04), e o
 * catálogo de brindes tem um brinde inativo, que antes saía com a linha
 * apagada por opacidade (web1-06; o medirContraste agora compõe a
 * opacidade dos ancestrais).
 *
 * Muda a marca do banco do e2e (theme_mode): roda no projeto `exclusivos` (o
 * nome começa por "aparencia"), guarda a marca antes e a devolve no fim.
 */
import { expect, test, type Page } from '@playwright/test';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { abaixoDoMinimo, medirContraste } from './apoio/contraste';
import { entrar, vigiar } from './apoio/telas';

test.describe.configure({ mode: 'serial' });

const banco = abrirBanco();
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

const MODOS = [
  { modo: 'claro', aparelho: 'light' },
  { modo: 'escuro', aparelho: 'light' },
  { modo: 'auto', aparelho: 'dark' },
] as const;

async function medir(page: Page, caminho: string, espera: string): Promise<string[]> {
  await page.goto(caminho);
  await page.waitForLoadState('networkidle');
  await expect(page.locator(espera).first()).toBeVisible();
  return abaixoDoMinimo(await medirContraste(page, 'main')).map((m) => `${caminho}: ${m.onde} ${m.razao}:1`);
}

/** A busca aberta com resultados: o item ativo, o subtítulo, o destaque e o rodapé (web1-04). */
async function medirBusca(page: Page): Promise<string[]> {
  await page.goto('/app/rh/painel');
  await expect(page.locator('main .stat-card').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  const janela = page.getByRole('dialog', { name: 'Busca global do RH' });
  await janela.getByRole('combobox', { name: 'Buscar no RH' }).fill('Exemplo');
  await expect(janela.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  const medidas = await medirContraste(page, '.rh-busca .modal-content');
  expect(
    medidas.some((m) => m.onde.includes('rh-busca-sub')),
    'o subtítulo entrou na medida',
  ).toBe(true);
  await page.keyboard.press('Escape');
  return abaixoDoMinimo(medidas).map((m) => `busca: ${m.onde} ${m.razao}:1`);
}

for (const { modo, aparelho } of MODOS) {
  test(`parte (d) no tema ${modo} (aparelho ${aparelho}): nenhum texto abaixo do mínimo`, async ({
    browser,
  }) => {
    test.slow();
    await gravarChaveDaMarca(banco.pool, 'theme_mode', modo);
    const falhas: string[] = [];

    const ctxFunc = await browser.newContext({ viewport: TELA, colorScheme: aparelho, deviceScaleFactor: 1 });
    const vigiaFunc = vigiar(ctxFunc);
    const func = await ctxFunc.newPage();
    await entrar(func, 'rhFuncionaria');
    falhas.push(...(await medir(func, '/app/rh/minha-area', 'main .score-box')));
    falhas.push(
      ...(await medir(func, '/app/rh/minha-area#brindes', 'main .reward-img, main .reward-placeholder')),
    );
    falhas.push(...(await medir(func, '/app/rh/minha-area#solicitacoes', 'main form')));
    // parte (c): início — as abas da (c) na Minha Área (junção, porte-rh-parte-d.md §12.2).
    const painelVisivel = '#painel-minha-area > [role="tabpanel"]:visible .card';
    for (const aba of ['comunicados', 'pesquisas', 'denuncias'])
      falhas.push(...(await medir(func, `/app/rh/minha-area#${aba}`, painelVisivel)));
    // parte (c): fim
    await ctxFunc.close();
    vigiaFunc.conferir();

    const ctxRh = await browser.newContext({ viewport: TELA, colorScheme: aparelho, deviceScaleFactor: 1 });
    const vigiaRh = vigiar(ctxRh);
    const rh = await ctxRh.newPage();
    await entrar(rh, 'rhCompleto');
    falhas.push(...(await medir(rh, '/app/rh/solicitacoes', 'main tbody tr')));
    falhas.push(...(await medir(rh, '/app/rh/brindes', 'main tbody tr')));
    falhas.push(...(await medir(rh, '/app/rh/brindes/novo', 'main form')));
    falhas.push(...(await medir(rh, '/app/rh/painel', 'main .stat-card')));
    falhas.push(...(await medirBusca(rh)));
    await ctxRh.close();
    vigiaRh.conferir();

    expect(falhas, 'texto abaixo do mínimo').toEqual([]);
  });
}
