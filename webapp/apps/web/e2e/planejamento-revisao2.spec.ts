/**
 * Planejamento — regressões da revisão, rodada 2, nas telas (docs/porte-planejamento.md,
 * "Revisão, rodada 2"): cada teste refaz o gesto do achado e falhou no código de antes.
 *
 * - web2-01: a linha "Hoje" do Gantt cai no mês de hoje com o cronograma rolando;
 * - web2-02: no celular, o arrasto da paleta cancelado pelo navegador não insere nada;
 * - web2-03: "Gravar" nas Propriedades depois de um conflito diz por que não gravou;
 * - web2-04: com filtro, as setas trocam com o vizinho visível e anunciam a posição da tela;
 * - web2-05: o nome acessível do cartão traz prioridade, atraso, etiquetas e checklist.
 */
import { devices, expect, test, type Page } from '@playwright/test';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

async function criar(page: Page, caminho: string, corpo: unknown): Promise<number> {
  const r = await chamarApi(page, 'POST', caminho, corpo);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json as { id: number }).id;
}

async function criarCartao(page: Page, quadro: number, corpo: Record<string, unknown>): Promise<number> {
  const r = await chamarApi(page, 'POST', `/planejamento/quadros/${quadro}/cartoes`, corpo);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json as { cartoes: { id: number; titulo: string }[] }).cartoes.find(
    (x) => x.titulo === corpo.titulo,
  )!.id;
}

async function primeiraColuna(page: Page, quadro: number): Promise<number> {
  const r = await chamarApi(page, 'GET', `/planejamento/quadros/${quadro}`);
  return (r.json as { colunas: { id: number }[] }).colunas[0]!.id;
}

test('web2-01: a linha Hoje fica no mês de hoje com o Gantt rolando (390 e 1280 px, plano de 36 meses)', async ({
  browser,
}) => {
  for (const largura of [390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width: largura, height: 900 } });
    const page = await ctx.newPage();
    const vigia = vigiar(page);
    await entrar(page, 'plaGestor');
    const plano = await criar(page, '/planejamento/planos', {
      titulo: unico('Plano Gantt longo'),
      inicio: '2025-01-01',
      fim: '2027-12-31',
    });
    const item = await chamarApi(page, 'POST', `/planejamento/planos/${plano}/itens`, {
      titulo: 'Ação longa',
      tipo: 'action',
    });
    expect(item.status).toBe(200);
    const itemId = (item.json as { id: number }).id;
    const r = await chamarApi(page, 'PUT', `/planejamento/itens/${itemId}`, {
      titulo: 'Ação longa',
      inicio: '2025-01-01',
      prazo: '2027-12-31',
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const hoje = ((await chamarApi(page, 'GET', `/planejamento/planos/${plano}`)).json as { hoje: string })
      .hoje;
    const rotulo = `${MESES[Number(hoje.slice(5, 7)) - 1]}/${hoje.slice(2, 4)}`;
    await page.goto(`/app/planejamento/planos/${plano}`);
    await page.getByRole('tab', { name: 'Gantt' }).click();
    const marca = page.locator('[data-teste="gantt-hoje"]');
    await expect(marca).toHaveCount(1);
    const celula = page.locator('.plan-gantt-head .plan-gantt-month', { hasText: rotulo }).first();
    const m = (await marca.boundingBox())!;
    const c = (await celula.boundingBox())!;
    const largo = await page.locator('.plan-gantt').evaluate((e) => e.scrollWidth > e.clientWidth);
    if (largura === 390) expect(largo).toBe(true);
    expect(m.x, `${largura}px: x=${m.x} fora de ${rotulo} (${c.x}–${c.x + c.width})`).toBeGreaterThanOrEqual(
      c.x - 1,
    );
    expect(m.x).toBeLessThanOrEqual(c.x + c.width + 1);
    vigia.conferir();
    await ctx.close();
  }
});

test('web2-02: no celular, o arrasto da paleta que o navegador cancela não insere a forma', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 600 } });
  const page = await ctx.newPage();
  const vigia = vigiar(page);
  await entrar(page, 'plaColab');
  const id = await criar(page, '/planejamento/diagramas', { titulo: unico('Diagrama toque') });
  await page.goto(`/app/planejamento/diagramas/${id}/editar`);
  await expect(page.locator('[data-teste="estado-do-editor"]')).toHaveText('Salvo (v1)');
  await page.getByRole('button', { name: 'Formas' }).tap();
  const item = page.getByRole('button', { name: 'Inserir Processo' });
  await item.scrollIntoViewIfNeeded();
  const b = (await item.boundingBox())!;
  const cdp = await ctx.newCDPSession(page);
  const x = b.x + b.width / 2;
  const y0 = b.y + b.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
  for (let i = 1; i <= 10; i++)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 - i * 8 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(500);
  await expect(page.locator('.pde-ghost:visible')).toHaveCount(0);
  // o toque seguinte no desenho não insere nada
  const svg = (await page.locator('.pde-svg').boundingBox())!;
  await page.touchscreen.tap(svg.x + svg.width / 2, svg.y + 40);
  await page.waitForTimeout(300);
  await expect(page.locator('.pde-svg g.pde-node')).toHaveCount(0);
  await expect(page.locator('[data-teste="estado-do-editor"]')).toHaveText('Salvo (v1)');
  vigia.conferir();
  await ctx.close();
});

test('web2-03: Propriedades depois de um conflito de versão — o modal diz por que não gravou', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 409/);
  await entrar(page, 'plaColab');
  const id = await criar(page, '/planejamento/diagramas', { titulo: unico('Diagrama propriedades') });
  const aba2 = await page.context().newPage();
  const vigia2 = vigiar(aba2);
  vigia2.permitir(/status of 409/);
  for (const p of [page, aba2]) {
    await p.goto(`/app/planejamento/diagramas/${id}/editar`);
    await expect(p.locator('[data-teste="estado-do-editor"]')).toHaveText('Salvo (v1)');
  }
  await page.getByRole('button', { name: 'Inserir Nota' }).click();
  await page.getByRole('button', { name: 'Salvar (Ctrl+S)' }).click();
  await expect(page.locator('[data-teste="estado-do-editor"]')).toHaveText('Salvo (v2)');
  await aba2.getByRole('button', { name: 'Inserir Decisão' }).click();
  await aba2.getByRole('button', { name: 'Propriedades do diagrama' }).click();
  const modal = aba2.getByRole('dialog', { name: 'Propriedades do diagrama' });
  await modal.locator('#pdgMetaKind').selectOption('process_map');
  await modal.getByRole('button', { name: 'Gravar' }).click();
  await expect(modal.getByRole('alert')).toContainText('O desenho não pôde ser salvo');
  const d = await chamarApi(aba2, 'GET', `/planejamento/diagramas/${id}`);
  expect((d.json as { diagrama: { tipo: string } }).diagrama.tipo).not.toBe('process_map');
  vigia.conferir();
  vigia2.conferir();
  await aba2.close();
});

test('web2-04: com filtro, a seta troca com o vizinho visível e anuncia a posição da tela', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'plaGestor');
  const quadro = await criar(page, '/planejamento/quadros', { nome: unico('Quadro web2-04') });
  const col = await primeiraColuna(page, quadro);
  const [a, , , d] = [
    await criarCartao(page, quadro, { titulo: 'leito A visivel', colunaId: col }),
    await criarCartao(page, quadro, { titulo: 'B escondido', colunaId: col }),
    await criarCartao(page, quadro, { titulo: 'C escondido', colunaId: col }),
    await criarCartao(page, quadro, { titulo: 'leito D visivel', colunaId: col }),
  ];
  await page.goto(`/app/planejamento/quadros/${quadro}`);
  await page.getByLabel('Buscar cartão…').fill('leito');
  const visiveis = page.locator('.plan-card:not(.filtered-out)');
  await expect(visiveis).toHaveCount(2);
  await page.locator(`.plan-card[data-id="${d}"]`).focus();
  const movido = page.waitForResponse((r) => r.url().includes('/mover') && r.request().method() === 'POST');
  await page.keyboard.press('ArrowUp');
  expect((await movido).status()).toBe(200);
  await expect(page.locator('[data-teste="anuncio-do-quadro"]')).toContainText('posição 1.');
  await expect
    .poll(() => visiveis.evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.id))))
    .toEqual([d, a]);
  const est = (await chamarApi(page, 'GET', `/planejamento/quadros/${quadro}/estado`)).json as {
    cartoes: { id: number; ordem: number }[];
  };
  expect([...est.cartoes].sort((x, y) => x.ordem - y.ordem)[0]!.id).toBe(d);
  vigia.conferir();
});

test('web2-05: o nome acessível do cartão traz prioridade, atraso, etiquetas e checklist', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'plaGestor');
  const quadro = await criar(page, '/planejamento/quadros', { nome: unico('Quadro web2-05') });
  const col = await primeiraColuna(page, quadro);
  const id = await criarCartao(page, quadro, {
    titulo: 'Trocar filtro',
    colunaId: col,
    prioridade: 'urgent',
    prazo: '2020-01-10',
    etiquetas: 'infra',
    checklist: [
      { texto: 'a', feito: true },
      { texto: 'b', feito: false },
    ],
  });
  await page.goto(`/app/planejamento/quadros/${quadro}`);
  const cartao = page.locator(`.plan-card[data-id="${id}"]`);
  await expect(cartao).toHaveAttribute(
    'aria-label',
    'Trocar filtro, prioridade urgente, prazo 10/01/2020, atrasado, etiquetas: infra, checklist 1 de 2',
  );
  await expect(cartao).toContainText('atrasado');
  vigia.conferir();
});
