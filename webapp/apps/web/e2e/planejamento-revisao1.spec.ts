/**
 * Planejamento — regressões da revisão, rodada 1 (docs/porte-planejamento.md,
 * "Revisão, rodada 1"): cada teste refaz o gesto do achado e falha no código
 * de antes da correção.
 *
 * - web1-01: formulário e janela mexidos seguram a tela para quem os abriu
 *   quando outra pessoa entra no mesmo navegador (faixa, texto mantido, nada
 *   gravado nem auditado em nome dela);
 * - fid1-03: a busca de cartões ignora espaços nas pontas (boards.js);
 * - web1-03: duas setas seguidas mantêm o foco no cartão, sem ida e volta;
 * - web1-04: árvore do plano só pelo teclado — o foco volta ao controle;
 * - web1-06: a impressão do diagrama cabe numa folha (A4, A3 e o editor);
 * - web1-02: no celular, inserir forma e mudar a cor pelo editor;
 * - web1-05: conflito de versão no editor — sobrescrever (a outra versão
 *   fica no histórico), baixar o JSON do desenho e salvar como novo.
 */
import { readFile } from 'node:fs/promises';
import { devices, expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { CONTAS } from './apoio/contas';
import { chamarApi, entrar, interceptarImpressao, unico, vigiar } from './apoio/telas';

async function consultar<T>(sql: string, args: unknown[] = []): Promise<T[]> {
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query(sql, args)) as unknown as [T[]];
    return linhas;
  } finally {
    await banco.encerrar();
  }
}

async function ultimaAuditoria(): Promise<number> {
  const [l] = await consultar<{ id: number | null }>('SELECT MAX(id) AS id FROM audit_log');
  return Number(l?.id ?? 0);
}

/** Na outra aba (o mesmo cookie): quem está sai e o admin entra. */
async function outraPessoaEntra(page: Page): Promise<Page> {
  const outra = await page.context().newPage();
  await outra.goto('/app/');
  expect((await chamarApi(outra, 'POST', '/auth/logout')).status).toBe(200);
  await entrar(outra, 'admin');
  return outra;
}

async function criar(page: Page, caminho: string, corpo: unknown): Promise<number> {
  const r = await chamarApi(page, 'POST', caminho, corpo);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json as { id: number }).id;
}

/** O cartão novo pela API (a resposta é o estado do quadro): devolve o id. */
async function criarCartao(page: Page, quadro: number, titulo: string, colunaId: number): Promise<number> {
  const r = await chamarApi(page, 'POST', `/planejamento/quadros/${quadro}/cartoes`, { titulo, colunaId });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  const c = (r.json as { cartoes: { id: number; titulo: string }[] }).cartoes.find(
    (x) => x.titulo === titulo,
  );
  return c!.id;
}

interface Coluna {
  id: number;
  nome: string;
}

async function colunasDoQuadro(page: Page, quadro: number): Promise<Coluna[]> {
  const r = await chamarApi(page, 'GET', `/planejamento/quadros/${quadro}`);
  expect(r.status).toBe(200);
  return (r.json as { colunas: Coluna[] }).colunas;
}

/** Páginas do PDF (os objetos /Type /Page, sem o /Pages da árvore). */
function paginasDoPdf(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![a-z])/g) ?? []).length;
}

const DESENHO = {
  nodes: [
    { id: 'n1', type: 'start', x: 80, y: 80, w: 140, h: 56, text: 'Início' },
    { id: 'n2', type: 'process', x: 300, y: 80, w: 160, h: 64, text: 'Etapa do processo' },
    { id: 'n3', type: 'end', x: 540, y: 80, w: 140, h: 56, text: 'Fim' },
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n2' },
    { id: 'e2', from: 'n2', to: 'n3' },
  ],
};

async function diagramaComDesenho(page: Page, titulo: string): Promise<number> {
  const id = await criar(page, '/planejamento/diagramas', { titulo });
  const r = await chamarApi(page, 'PUT', `/planejamento/diagramas/${id}/desenho`, {
    dados: DESENHO,
    versaoBase: 1,
  });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return id;
}

// ---------------------------------------------------------------------------
// web1-01
// ---------------------------------------------------------------------------

test('web1-01: plano em edição — outra pessoa entra: faixa, texto mantido, nada gravado nem auditado por ela', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 401|status of 403/);
  await entrar(page, 'plaGestor');
  const id = await criar(page, '/planejamento/planos', { titulo: unico('Plano web1-01') });
  await page.goto(`/app/planejamento/planos/${id}/editar`);
  const digitado = `Descrição digitada ${Date.now().toString(36)}`;
  await page.locator('#planoDescricao').fill(digitado);
  const marco = await ultimaAuditoria();
  const outra = await outraPessoaEntra(page);

  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page.locator('[data-teste="outra-pessoa"]')).toBeVisible();
  await expect(page.locator('[data-teste="outra-pessoa"]')).toContainText(CONTAS.admin.nome);
  await expect(page.locator('#planoDescricao')).toHaveValue(digitado);
  // O segundo Salvar também não grava em nome de quem entrou.
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await page.waitForTimeout(500);
  await expect(page.locator('#planoDescricao')).toHaveValue(digitado);
  const [plano] = await consultar<{ description: string | null }>(
    'SELECT description FROM plan_plans WHERE id = ?',
    [id],
  );
  expect(plano?.description ?? '').not.toBe(digitado);
  expect(
    await consultar(
      "SELECT id FROM audit_log WHERE id > ? AND action = 'planejamento.plan_update' AND entity_id = ?",
      [marco, id],
    ),
  ).toEqual([]);
  await outra.close();
  vigia.conferir();
});

test('web1-01: janela do cartão mexida — outra pessoa entra: a janela fica aberta com o texto e nada é gravado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 401|status of 403/);
  await entrar(page, 'plaGestor');
  const quadro = await criar(page, '/planejamento/quadros', { nome: unico('Quadro web1-01') });
  const [primeira] = await colunasDoQuadro(page, quadro);
  await page.goto(`/app/planejamento/quadros/${quadro}`);
  await page.getByRole('button', { name: `Novo cartão na coluna ${primeira!.nome}` }).click();
  const janela = page.getByRole('dialog');
  const titulo = unico('Cartão digitado');
  await janela.locator('#cartaoTitulo').fill(titulo);
  const outra = await outraPessoaEntra(page);

  await janela.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.locator('[data-teste="outra-pessoa"]')).toBeVisible();
  await expect(janela).toBeVisible();
  await expect(janela.locator('#cartaoTitulo')).toHaveValue(titulo);
  await janela.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForTimeout(500);
  expect(await consultar('SELECT id FROM plan_board_cards WHERE title = ?', [titulo])).toEqual([]);
  await outra.close();
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// fid1-03 e web1-03
// ---------------------------------------------------------------------------

test('fid1-03: a busca de cartões ignora espaços nas pontas, como o boards.js', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'plaGestor');
  const quadro = await criar(page, '/planejamento/quadros', { nome: unico('Quadro fid1-03') });
  const [primeira] = await colunasDoQuadro(page, quadro);
  for (const titulo of ['Leito 3', 'Trocar leitoX', 'Outro assunto'])
    await criarCartao(page, quadro, titulo, primeira!.id);
  await page.goto(`/app/planejamento/quadros/${quadro}`);
  const busca = page.getByLabel('Buscar cartão…');
  const visiveis = page.locator('.plan-card:not(.filtered-out)');
  for (const termo of [' leito', 'leito ', '  leito  ', 'leito']) {
    await busca.fill(termo);
    await expect(visiveis, `termo "${termo}"`).toHaveCount(2);
    await expect(page.getByText('2 de 3 cartão(ões)')).toBeVisible();
  }
  await busca.fill('   ');
  await expect(visiveis).toHaveCount(3);
  await expect(page.getByText('3 cartão(ões)', { exact: true })).toBeVisible();
  vigia.conferir();
});

test('web1-03: duas setas seguidas — o foco fica no cartão e ele não volta à coluna do meio', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'plaGestor');
  const quadro = await criar(page, '/planejamento/quadros', { nome: unico('Quadro web1-03') });
  const colunas = await colunasDoQuadro(page, quadro);
  expect(colunas.length).toBeGreaterThanOrEqual(3);
  const cartao = await criarCartao(page, quadro, unico('Cartão seta'), colunas[0]!.id);
  await page.goto(`/app/planejamento/quadros/${quadro}`);
  const el = page.locator(`.plan-card[data-id="${cartao}"]`);
  await expect(el).toBeVisible();
  // Cada coluna em que o cartão aparece na tela, na ordem.
  await page.evaluate((id) => {
    const w = window as unknown as { __colunas: string[] };
    w.__colunas = [];
    const anotar = () => {
      const c = document.querySelector(`.plan-card[data-id="${id}"]`);
      const nome = c?.closest('section.plan-col')?.getAttribute('aria-label') ?? '';
      if (nome && w.__colunas[w.__colunas.length - 1] !== nome) w.__colunas.push(nome);
    };
    anotar();
    new MutationObserver(anotar).observe(document.body, { childList: true, subtree: true });
  }, cartao);
  // Atrasos de rede controlados: o 1º movimento e o 4º demoram; na 2ª parte, a releitura do
  // quadro (GET) também — é a ordem em que, atrás do Nginx, a tela trazia o cartão de volta.
  const atrasoDoMovimento: Record<number, number> = { 1: 400, 4: 1000 };
  let movimentos = 0;
  let atrasarLeitura = false;
  await page.route(/\/app\/api\/planejamento\/cartoes\/\d+\/mover$/, async (rota) => {
    movimentos += 1;
    const ms = atrasoDoMovimento[movimentos] ?? 0;
    if (ms) await new Promise((r) => setTimeout(r, ms));
    await rota.continue();
  });
  await page.context().route(new RegExp(`/app/api/planejamento/quadros/${quadro}$`), async (rota) => {
    if (atrasarLeitura && rota.request().method() === 'GET') await new Promise((r) => setTimeout(r, 300));
    await rota.continue();
  });
  const focoNoCartao = async () => {
    const foco = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return { classe: a?.className ?? '', id: a?.dataset.id ?? null };
    });
    expect(foco.id, `foco em ${foco.classe}`).toBe(String(cartao));
  };
  const colunaGravada = async () => {
    const [linha] = await consultar<{ column_id: number }>(
      'SELECT column_id FROM plan_board_cards WHERE id = ?',
      [cartao],
    );
    return Number(linha!.column_id);
  };
  const nomes = (i: number[]) => i.map((k) => `Coluna ${colunas[k]!.nome}`);
  const vistas = () => page.evaluate(() => (window as unknown as { __colunas: string[] }).__colunas);

  // 1ª parte: duas setas seguidas, com a resposta do 1º movimento chegando depois da 2ª tecla.
  await el.focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(30);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(2000);
  await focoNoCartao();
  expect(await vistas()).toEqual(nomes([0, 1, 2]));
  expect(await colunaGravada()).toBe(colunas[2]!.id);

  // 2ª parte: a resposta do 3º movimento chega antes da 4ª tecla e pede uma releitura do quadro,
  // que volta (com a coluna do meio) enquanto o 4º movimento ainda está a caminho.
  await page.evaluate(() => {
    const w = window as unknown as { __colunas: string[] };
    w.__colunas = w.__colunas.slice(-1);
  });
  atrasarLeitura = true;
  const terceiro = page.waitForResponse(/\/cartoes\/\d+\/mover$/);
  await page.keyboard.press('ArrowLeft');
  await terceiro;
  await page.waitForTimeout(100);
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(2500);
  await focoNoCartao();
  expect(await vistas()).toEqual(nomes([2, 1, 0]));
  expect(await colunaGravada()).toBe(colunas[0]!.id);
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// web1-04
// ---------------------------------------------------------------------------

test('web1-04: árvore do plano só pelo teclado — Cancelar, Salvar, mover e concluir devolvem o foco ao item', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'plaGestor');
  const plano = await criar(page, '/planejamento/planos', { titulo: unico('Plano web1-04') });
  for (const titulo of ['Primeiro objetivo E2E', 'Segundo objetivo E2E'])
    await criar(page, `/planejamento/planos/${plano}/itens`, { paiId: null, tipo: 'objective', titulo });
  await page.goto(`/app/planejamento/planos/${plano}`);
  const focado = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');

  // Editar → Cancelar
  await page.getByRole('button', { name: 'Editar: Primeiro objetivo E2E' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('form', { name: 'Editar item: Primeiro objetivo E2E' }).waitFor();
  await page.getByRole('button', { name: 'Cancelar' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(focado).toBe('Editar: Primeiro objetivo E2E');

  // Editar → Enter no título (Salvar)
  await page.keyboard.press('Enter');
  const campo = page.getByLabel('O quê (título) *');
  await expect(campo).toBeFocused();
  await campo.fill('Primeiro objetivo E2E editado');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Primeiro objetivo E2E editado', { exact: true })).toBeVisible();
  await expect.poll(focado).toBe('Editar: Primeiro objetivo E2E editado');

  // Mover para baixo e para cima
  await page.getByRole('button', { name: 'Mover para baixo: Primeiro objetivo E2E editado' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-teste="arvore-do-plano"] .plan-title').first()).toHaveText(
    'Segundo objetivo E2E',
  );
  await expect.poll(focado).toBe('Mover para baixo: Primeiro objetivo E2E editado');
  await page.getByRole('button', { name: 'Mover para cima: Primeiro objetivo E2E editado' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-teste="arvore-do-plano"] .plan-title').first()).toHaveText(
    'Primeiro objetivo E2E editado',
  );
  await expect.poll(focado).toBe('Mover para cima: Primeiro objetivo E2E editado');

  // Marcar e desmarcar concluído (Espaço)
  const caixa = page.getByLabel('Marcar concluído: Segundo objetivo E2E');
  await caixa.focus();
  await page.keyboard.press('Space');
  await expect(caixa).toBeChecked();
  await expect.poll(focado).toBe('Marcar concluído: Segundo objetivo E2E');
  await page.keyboard.press('Space');
  await expect(caixa).not.toBeChecked();
  await expect.poll(focado).toBe('Marcar concluído: Segundo objetivo E2E');
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// web1-06
// ---------------------------------------------------------------------------

test('web1-06: a impressão do diagrama cabe numa folha (rota A4 e A3, e o Imprimir do editor)', async ({
  page,
  context,
}) => {
  const vigia = vigiar(page);
  await interceptarImpressao(context);
  await entrar(page, 'plaColab');
  const id = await diagramaComDesenho(page, unico('Diagrama impressão'));
  for (const tamanho of ['a4', 'a3']) {
    await page.goto(`/app/planejamento/diagramas/${id}/imprimir?tamanho=${tamanho}&auto=0`);
    await expect(page.locator('.pdg-print-pg svg')).toBeVisible();
    const pdf = await page.pdf({ preferCSSPageSize: true });
    expect(paginasDoPdf(pdf), `rota ${tamanho}`).toBe(1);
  }
  await page.goto(`/app/planejamento/diagramas/${id}/editar`);
  await page.getByRole('button', { name: 'Imprimir' }).first().click();
  await expect(page.locator('body.pdg-imprimindo')).toHaveCount(1);
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect(paginasDoPdf(pdf), 'editor').toBe(1);
  vigia.conferir();
});

// ---------------------------------------------------------------------------
// web1-02
// ---------------------------------------------------------------------------

test('web1-02: no celular (390 px), inserir uma forma e mudar a cor pelo editor', async ({ browser }) => {
  const contexto = await browser.newContext({
    ...devices['iPhone 12'],
    viewport: { width: 390, height: 844 },
  });
  const page = await contexto.newPage();
  const vigia = vigiar(page);
  await entrar(page, 'plaColab');
  const id = await criar(page, '/planejamento/diagramas', { titulo: unico('Diagrama celular') });
  await page.goto(`/app/planejamento/diagramas/${id}/editar`);
  await expect(page.locator('[data-teste="estado-do-editor"]')).toHaveText('Salvo (v1)');
  await expect(page.locator('.pde-svg g.pde-node')).toHaveCount(0);

  await page.getByRole('button', { name: 'Formas' }).tap();
  await expect(page.getByRole('group', { name: 'Formas' })).toBeVisible();
  await page.getByRole('button', { name: 'Inserir Processo' }).tap();
  await expect(page.locator('.pde-svg g.pde-node')).toHaveCount(1);
  await expect(page.getByRole('group', { name: 'Formas' })).toBeHidden();

  await page.getByRole('button', { name: 'Propriedades', exact: true }).tap();
  const painel = page.getByRole('region', { name: 'Propriedades', exact: true });
  await expect(painel).toBeVisible();
  await painel.getByLabel('Fundo').fill('#ff0000');
  await page.getByRole('button', { name: 'Salvar (Ctrl+S)' }).tap();
  await expect(page.locator('[data-teste="estado-do-editor"]')).toHaveText('Salvo (v2)');
  const r = await chamarApi(page, 'GET', `/planejamento/diagramas/${id}`);
  const nos = (r.json as { dados: { nodes: { type: string; fill?: string }[] } }).dados.nodes;
  expect(nos).toHaveLength(1);
  expect(nos[0]!.fill).toBe('#ff0000');
  vigia.conferir();
  await contexto.close();
});

// ---------------------------------------------------------------------------
// web1-05
// ---------------------------------------------------------------------------

test('web1-05: conflito de versão — baixar o meu desenho, sobrescrever (a outra fica no histórico) e salvar como novo', async ({
  page,
}) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 409/);
  await entrar(page, 'plaColab');
  const id = await diagramaComDesenho(page, unico('Diagrama conflito'));
  const aba2 = await page.context().newPage();
  const vigia2 = vigiar(aba2);
  vigia2.permitir(/status of 409/);
  for (const p of [page, aba2]) {
    await p.goto(`/app/planejamento/diagramas/${id}/editar`);
    await expect(p.locator('[data-teste="estado-do-editor"]')).toHaveText('Salvo (v2)');
  }
  // aba 1: uma Nota (sem salvar); aba 2: uma Decisão, salva (v3)
  await page.getByRole('button', { name: 'Inserir Nota' }).click();
  await aba2.getByRole('button', { name: 'Inserir Decisão' }).click();
  await aba2.getByRole('button', { name: 'Salvar (Ctrl+S)' }).click();
  await expect(aba2.locator('[data-teste="estado-do-editor"]')).toHaveText('Salvo (v3)');

  // aba 1 salva: a faixa diz quem salvou e oferece as saídas
  await page.getByRole('button', { name: 'Salvar (Ctrl+S)' }).click();
  const faixa = page.locator('[data-teste="conflito-diagrama"]');
  await expect(faixa).toBeVisible();
  await expect(faixa).toContainText(`A versão 3 foi salva em outra tela por ${CONTAS.plaColab.nome}`);

  // baixar o meu desenho: o JSON da tela, com a Nota
  const [baixado] = await Promise.all([
    page.waitForEvent('download'),
    faixa.getByRole('button', { name: 'Baixar meu desenho (JSON)' }).click(),
  ]);
  const json = JSON.parse(await readFile(await baixado.path(), 'utf8')) as {
    nodes: { type: string }[];
  };
  expect(json.nodes.map((n) => n.type).sort()).toEqual(['end', 'note', 'process', 'start']);

  // sobrescrever (com confirmação): v4 com a Nota; a v3 da outra aba continua no histórico
  page.once('dialog', (d) => void d.accept());
  await faixa.getByRole('button', { name: 'Sobrescrever' }).click();
  await expect(page.locator('[data-teste="estado-do-editor"]')).toHaveText('Salvo (v4)');
  await expect(faixa).toBeHidden();
  const versoes = await chamarApi(page, 'GET', `/planejamento/diagramas/${id}/versoes`);
  expect((versoes.json as { versoes: { versao: number }[] }).versoes.map((v) => v.versao)).toEqual([
    4, 3, 2, 1,
  ]);
  const v3 = await chamarApi(page, 'GET', `/planejamento/diagramas/${id}/versoes/3`);
  expect(
    (v3.json as { dados: { nodes: { type: string }[] } }).dados.nodes.some((n) => n.type === 'decision'),
  ).toBe(true);

  // a aba 2 (ainda na v3) salva de novo: conflito — salvar como novo diagrama
  await aba2.getByRole('button', { name: 'Inserir Processo' }).click();
  await aba2.getByRole('button', { name: 'Salvar (Ctrl+S)' }).click();
  const faixa2 = aba2.locator('[data-teste="conflito-diagrama"]');
  await expect(faixa2).toContainText('A versão 4 foi salva em outra tela');
  await faixa2.getByRole('button', { name: 'Salvar como novo diagrama' }).click();
  await expect(aba2).not.toHaveURL(new RegExp(`/diagramas/${id}/editar$`));
  await expect(aba2).toHaveURL(/\/app\/planejamento\/diagramas\/\d+\/editar$/);
  const novo = Number(aba2.url().match(/diagramas\/(\d+)/)![1]);
  expect(novo).not.toBe(id);
  await expect(aba2.locator('[data-teste="estado-do-editor"]')).toHaveText('Salvo (v2)');
  const dados = await chamarApi(aba2, 'GET', `/planejamento/diagramas/${novo}`);
  const tipos = (dados.json as { dados: { nodes: { type: string }[] } }).dados.nodes.map((n) => n.type);
  expect(tipos.filter((t) => t === 'decision')).toHaveLength(1);
  expect(tipos.filter((t) => t === 'process')).toHaveLength(2);
  // o original continua na v4 da aba 1
  const original = await chamarApi(page, 'GET', `/planejamento/diagramas/${id}`);
  expect((original.json as { diagrama: { versao: number } }).diagrama.versao).toBe(4);
  await aba2.close();
  vigia.conferir();
  vigia2.conferir();
});
