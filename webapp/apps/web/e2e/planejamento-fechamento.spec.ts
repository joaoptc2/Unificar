/**
 * Planejamento — lacunas achadas na conferência final (docs/porte-planejamento.md, "Fechamento:
 * conferência final"): divergências das telas que o §6 e o §15.3 prometiam e não tinham teste.
 *
 * - XPL11: a miniatura da lista é uma imagem (`<img src="data:image/svg+xml,…">`), nunca HTML
 *   inserido: um texto de nó com `<script>` e `onerror` aparece escapado e não roda;
 * - XPL26: "Salvar como modelo" leva o desenho atual do editor (não salvo) e não recarrega o
 *   editor (o desenho e "Alterações não salvas" ficam);
 * - XPL27: o erro do servidor ao gravar um modelo aparece no próprio formulário, com o que foi
 *   digitado (o PHP voltava ao formulário recarregado);
 * - XPL28: a página do plano rola — num plano longo, o último item se alcança com a roda do mouse
 *   (no PHP, PDP19, a página não rola).
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';

async function criar(page: Page, caminho: string, corpo: unknown): Promise<number> {
  const r = await chamarApi(page, 'POST', caminho, corpo);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json as { id: number }).id;
}

test('XPL11: a miniatura da lista é imagem — texto com <script> e onerror aparece escapado e não roda', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'plaColab');
  const titulo = unico('Diagrama miniatura');
  const id = await criar(page, '/planejamento/diagramas', { titulo, publico: true });
  const r = await chamarApi(page, 'PUT', `/planejamento/diagramas/${id}/desenho`, {
    versaoBase: 1,
    dados: {
      nodes: [
        { id: 'a', type: 'process', x: 40, y: 40, text: '<script>window.__pdgXss = 1</script>' },
        { id: 'b', type: 'note', x: 260, y: 40, text: '<img src=x onerror="window.__pdgXss = 2">' },
      ],
    },
  });
  expect(r.status, JSON.stringify(r.json)).toBe(200);

  await page.goto('/app/planejamento/diagramas');
  const abrir = page.getByRole('link', { name: `Abrir: ${titulo}` });
  const img = abrir.locator('img');
  await expect(img).toHaveCount(1);
  const src = (await img.getAttribute('src')) ?? '';
  expect(src.startsWith('data:image/svg+xml')).toBe(true);
  const svg = decodeURIComponent(src.slice(src.indexOf(',') + 1));
  expect(svg).toContain('&lt;script&gt;');
  expect(svg).not.toMatch(/<script/i);
  expect(svg).not.toMatch(/<img/i);
  // nada do texto virou elemento na página, e nada rodou
  await expect(abrir.locator('script, svg, img[onerror]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __pdgXss?: number }).__pdgXss)).toBeUndefined();
  vigia.conferir();
});

test('XPL26: "Salvar como modelo" grava o desenho não salvo e o editor continua com ele', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'plaGestor');
  const id = await criar(page, '/planejamento/diagramas', { titulo: unico('Diagrama para modelo') });
  await page.goto(`/app/planejamento/diagramas/${id}/editar`);
  const estado = page.locator('[data-teste="estado-do-editor"]');
  await expect(estado).toHaveText('Salvo (v1)');
  await page.getByRole('button', { name: 'Inserir Decisão' }).click();
  await page.getByRole('button', { name: 'Inserir Nota' }).click();
  await expect(page.locator('.pde-svg g.pde-node')).toHaveCount(2);
  await expect(estado).toHaveText('Alterações não salvas');

  await page.getByRole('button', { name: 'Salvar como modelo' }).click();
  const janela = page.getByRole('dialog', { name: 'Salvar como modelo' });
  const nome = unico('Modelo do editor');
  await janela.getByLabel('Nome').fill(nome);
  await janela.getByLabel('Nome').press('Enter');
  await expect(janela).toHaveCount(0);
  await expect(page.locator('[data-teste="aviso-de-canto"]').first()).toBeVisible();

  // o editor não recarregou: o desenho e o estado ficaram
  await expect(page.locator('.pde-svg g.pde-node')).toHaveCount(2);
  await expect(estado).toHaveText('Alterações não salvas');
  // o modelo tem o desenho da tela (o não salvo), não o da versão 1 (em branco)
  const banco = abrirBanco();
  try {
    const [linhas] = (await banco.pool.query('SELECT data FROM plan_templates WHERE name = ?', [nome])) as [
      { data: string }[],
      unknown,
    ];
    expect(linhas).toHaveLength(1);
    const tipos = (JSON.parse(linhas[0]!.data) as { nodes: { type: string }[] }).nodes.map((n) => n.type);
    expect(tipos).toEqual(['decision', 'note']);
  } finally {
    await banco.encerrar();
  }
  // e a versão gravada do diagrama continua a 1
  const d = await chamarApi(page, 'GET', `/planejamento/diagramas/${id}`);
  expect((d.json as { diagrama: { versao: number } }).diagrama.versao).toBe(1);
  vigia.conferir();
});

test('XPL27: erro do servidor ao gravar um modelo aparece no formulário, com o que foi digitado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // a recusa do servidor é o próprio gesto testado: o navegador registra o 422 no console
  vigia.permitir(/status of 422 .*\/app\/api\/planejamento\/modelos$/);
  await entrar(page, 'plaGestor');
  await page.goto('/app/planejamento/modelos/novo?tipo=plan');
  const nome = unico('Modelo custo');
  await page.getByLabel('Nome *').fill(nome);
  await page.getByRole('button', { name: 'Objetivo' }).click();
  const titulo = page.getByLabel(/^Título \(o quê\)/).first();
  await titulo.fill('Objetivo com custo alto');
  await page.getByText('detalhes 5W2H').first().click();
  const custo = page.getByLabel('Quanto custa (R$)').first();
  await custo.fill('10000000000');
  await page.getByRole('button', { name: 'Criar modelo' }).click();

  // o servidor recusa (422 custo_grande): a mensagem fica no formulário, nada some
  await expect(page.getByRole('alert')).toContainText('passa do valor máximo');
  await expect(page).toHaveURL(/\/app\/planejamento\/modelos\/novo\?tipo=plan$/);
  await expect(page.getByLabel('Nome *')).toHaveValue(nome);
  await expect(titulo).toHaveValue('Objetivo com custo alto');
  await expect(custo).toHaveValue('10000000000');

  // corrigir e gravar: vai para a lista
  await custo.fill('1500');
  await page.getByRole('button', { name: 'Criar modelo' }).click();
  await expect(page).toHaveURL(/\/app\/planejamento\/modelos\?tipo=plan$/);
  await expect(page.getByRole('article', { name: nome })).toBeVisible();
  vigia.conferir();
});

test('XPL28: a página de um plano longo rola até o último item com a roda do mouse', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const vigia = vigiar(page);
  await entrar(page, 'plaGestor');
  const plano = await criar(page, '/planejamento/planos', { titulo: unico('Plano longo') });
  for (let i = 1; i <= 40; i++) {
    const r = await chamarApi(page, 'POST', `/planejamento/planos/${plano}/itens`, {
      titulo: `Objetivo ${String(i).padStart(2, '0')}`,
      tipo: 'objective',
    });
    expect(r.status).toBe(200);
  }
  await page.goto(`/app/planejamento/planos/${plano}`);
  const ultimo = page.getByText('Objetivo 40', { exact: true });
  await expect(ultimo).toBeVisible();
  await expect(ultimo).not.toBeInViewport();
  // o gesto da pessoa: a roda do mouse sobre a árvore
  await page.mouse.move(640, 400);
  for (let i = 0; i < 20; i++) {
    await page.mouse.wheel(0, 800);
  }
  await expect(ultimo).toBeInViewport();
  vigia.conferir();
  await ctx.close();
});
