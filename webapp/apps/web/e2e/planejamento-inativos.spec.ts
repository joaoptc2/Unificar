/**
 * Planejamento — XPL38 nas telas (docs/porte-planejamento.md §6; decisão do dono de 23/12/2026,
 * "Deixa para o app novo"): o responsável já gravado (do plano, do item e do cartão) e o membro
 * do quadro que ficaram inativos aparecem nas listas de escolha, marcados "(inativo)" e já
 * escolhidos; abrir o formulário e salvar sem mexer mantém o vínculo. Antes (e no PHP) o
 * inativo não estava na lista, o formulário mostrava "—" e salvar apagava o vínculo.
 *
 * A pessoa que saiu é uma conta só deste teste, inativa o tempo todo (não aparece em nenhuma
 * lista de ativos de outro teste); o vínculo com ela é gravado direto no banco, como ficou
 * de quando ela ainda estava ativa.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { CONTAS } from './apoio/contas';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';

const USUARIO = 'e2e_pla_saiu';
const NOME = 'E2E Responsável que saiu';
const ROTULO = `${NOME} (inativo)`;
/** Uma ativa (quem entra): a lista já carregou quando ela aparece. */
const GESTORA = CONTAS.plaGestor.nome;
let saiu = 0;

async function noBanco<T>(fn: (q: (sql: string, valores?: unknown[]) => Promise<unknown[]>) => Promise<T>) {
  const banco = abrirBanco();
  try {
    return await fn(async (sql, valores = []) => {
      const [linhas] = (await banco.pool.query(sql, valores)) as unknown as [unknown[]];
      return linhas;
    });
  } finally {
    await banco.encerrar();
  }
}

test.beforeAll(async () => {
  saiu = await noBanco(async (q) => {
    // inativa desde sempre; a senha não é um hash válido (ninguém entra com ela)
    await q(
      `INSERT INTO users (name, username, email, password_hash, is_admin, active, force_password_change)
       VALUES (?, ?, ?, '!', 0, 0, 0)
       ON DUPLICATE KEY UPDATE name = VALUES(name), active = 0`,
      [NOME, USUARIO, `${USUARIO}@example.com`],
    );
    const [u] = (await q('SELECT id FROM users WHERE username = ?', [USUARIO])) as { id: number }[];
    return u!.id;
  });
});

async function criar(page: Page, caminho: string, corpo: unknown): Promise<number> {
  const r = await chamarApi(page, 'POST', caminho, corpo);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return (r.json as { id: number }).id;
}

test('XPL38: plano e item — o responsável inativo aparece marcado e salvar o mantém', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'plaGestor');
  const titulo = unico('Plano do inativo');
  const plano = await criar(page, '/planejamento/planos', { titulo, tipo: 'project', status: 'active' });
  const acao = 'E2E Ação do inativo';
  const item = await criar(page, `/planejamento/planos/${plano}/itens`, { titulo: acao });
  await noBanco(async (q) => {
    await q('UPDATE plan_plans SET owner_id = ? WHERE id = ?', [saiu, plano]);
    await q('UPDATE plan_plan_items SET responsible_id = ? WHERE id = ?', [saiu, item]);
  });

  // formulário do plano: o inativo escolhido, com a marca; salvar sem mexer
  await page.goto(`/app/planejamento/planos/${plano}/editar`);
  const dono = page.getByLabel('Responsável geral');
  await expect(dono).toHaveValue(String(saiu));
  await expect(dono.locator('option:checked')).toHaveText(ROTULO);
  await page.getByLabel('Descrição').fill('E2E Editado sem mexer no responsável');
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/planejamento/planos/${plano}$`));
  await expect(page.getByText('Plano atualizado.')).toBeVisible();

  // o item, na árvore: o mesmo
  await page.getByRole('button', { name: `Editar: ${acao}`, exact: true }).click();
  const form = page.getByRole('form', { name: `Editar item: ${acao}`, exact: true });
  const quem = form.getByLabel('Quem (usuário)');
  await expect(quem).toHaveValue(String(saiu));
  await expect(quem.locator('option:checked')).toHaveText(ROTULO);
  await form.getByRole('button', { name: 'Salvar' }).click();
  await expect(form).toHaveCount(0);

  const [p] = (await noBanco((q) => q('SELECT owner_id AS d FROM plan_plans WHERE id = ?', [plano]))) as {
    d: number | null;
  }[];
  const [i] = (await noBanco((q) =>
    q('SELECT responsible_id AS d FROM plan_plan_items WHERE id = ?', [item]),
  )) as { d: number | null }[];
  expect([p!.d, i!.d]).toEqual([saiu, saiu]);
  vigia.conferir();
});

test('XPL38: quadro e cartão — o membro e o responsável inativos aparecem marcados e ficam', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'plaGestor');
  const nome = unico('Quadro do inativo');
  const quadro = await criar(page, '/planejamento/quadros', { nome, tipo: 'kanban', membros: [] });
  const cartao = await criar(page, `/planejamento/quadros/${quadro}/cartoes`, {
    titulo: 'E2E Cartão do inativo',
  });
  await noBanco(async (q) => {
    await q("INSERT INTO plan_board_members (board_id, user_id, role) VALUES (?, ?, 'member')", [
      quadro,
      saiu,
    ]);
    await q('UPDATE plan_board_cards SET assignee_id = ? WHERE id = ?', [saiu, cartao]);
  });

  // configuração do quadro: o membro inativo continua marcado, com a marca; salvar sem mexer
  await page.goto(`/app/planejamento/quadros/${quadro}/configurar`);
  const membros = page.getByLabel('Membros');
  await expect(membros.locator(`option[value="${saiu}"]`)).toHaveText(ROTULO);
  await expect(membros.locator('option:checked', { hasText: ROTULO })).toHaveCount(1);
  await page.getByRole('button', { name: 'Salvar configurações' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/planejamento/quadros/${quadro}$`));
  await expect(page.getByText('Quadro atualizado.')).toBeVisible();

  // o cartão: o responsável inativo escolhido, com a marca; salvar sem mexer
  await page.goto(`/app/planejamento/quadros/${quadro}?cartao=${cartao}`);
  const janela = page.getByRole('dialog', { name: `Cartão #${cartao}` });
  const resp = janela.getByLabel('Responsável');
  await expect(resp).toHaveValue(String(saiu));
  await expect(resp.locator('option:checked')).toHaveText(ROTULO);
  await janela.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Cartão salvo.')).toBeVisible();

  const m = (await noBanco((q) =>
    q('SELECT user_id AS u FROM plan_board_members WHERE board_id = ? AND user_id = ?', [quadro, saiu]),
  )) as { u: number }[];
  const [c] = (await noBanco((q) =>
    q('SELECT assignee_id AS d FROM plan_board_cards WHERE id = ?', [cartao]),
  )) as { d: number | null }[];
  expect([m.length, c!.d]).toEqual([1, saiu]);
  vigia.conferir();
});

test('XPL38: o inativo de um registro não é oferecido nos outros nem nos novos', async ({ page }) => {
  // A lista da API junta os inativos de todos os registros da tela; escolher o de outro registro
  // (ou num registro novo) é escolher um inativo novo, que a API anula sem aviso. Cada
  // formulário só oferece os ativos e o inativo gravado nele (como a U7 da Manutenção).
  const vigia = vigiar(page);
  await entrar(page, 'plaGestor');
  const plano = await criar(page, '/planejamento/planos', {
    titulo: unico('Plano de outro inativo'),
    tipo: 'project',
    status: 'active',
  });
  const acaoA = 'E2E Ação A do inativo';
  const acaoB = 'E2E Ação B sem responsável';
  const itemA = await criar(page, `/planejamento/planos/${plano}/itens`, { titulo: acaoA });
  await criar(page, `/planejamento/planos/${plano}/itens`, { titulo: acaoB });
  const quadro = await criar(page, '/planejamento/quadros', {
    nome: unico('Quadro de outro inativo'),
    tipo: 'kanban',
    membros: [],
  });
  const cartaoA = await criar(page, `/planejamento/quadros/${quadro}/cartoes`, { titulo: 'E2E Cartão A' });
  const cartaoB = await criar(page, `/planejamento/quadros/${quadro}/cartoes`, { titulo: 'E2E Cartão B' });
  await noBanco(async (q) => {
    await q('UPDATE plan_plan_items SET responsible_id = ? WHERE id = ?', [saiu, itemA]);
    await q('UPDATE plan_board_cards SET assignee_id = ? WHERE id = ?', [saiu, cartaoA]);
    await q("INSERT INTO plan_board_members (board_id, user_id, role) VALUES (?, ?, 'member')", [
      quadro,
      saiu,
    ]);
  });
  const opcaoDoInativo = `option[value="${saiu}"]`;

  // formulário do plano (o responsável geral não é o inativo do item A): não oferece o inativo
  await page.goto(`/app/planejamento/planos/${plano}/editar`);
  const dono = page.getByLabel('Responsável geral');
  await expect(dono.locator('option', { hasText: GESTORA })).toHaveCount(1);
  await expect(dono.locator(opcaoDoInativo)).toHaveCount(0);

  // item B: não oferece o inativo do item A; o item A, sim (marcado e escolhido)
  await page.goto(`/app/planejamento/planos/${plano}`);
  await page.getByRole('button', { name: `Editar: ${acaoB}`, exact: true }).click();
  const formB = page.getByRole('form', { name: `Editar item: ${acaoB}`, exact: true });
  await expect(formB.getByLabel('Quem (usuário)').locator('option', { hasText: GESTORA })).toHaveCount(1);
  await expect(formB.getByLabel('Quem (usuário)').locator(opcaoDoInativo)).toHaveCount(0);
  await formB.getByRole('button', { name: 'Cancelar' }).click();
  await expect(formB).toHaveCount(0);
  await page.getByRole('button', { name: `Editar: ${acaoA}`, exact: true }).click();
  const formA = page.getByRole('form', { name: `Editar item: ${acaoA}`, exact: true });
  await expect(formA.getByLabel('Quem (usuário)').locator(opcaoDoInativo)).toHaveText(ROTULO);

  // tela do quadro: o filtro de responsável lista o membro inativo, marcado
  await page.goto(`/app/planejamento/quadros/${quadro}`);
  const filtro = page.getByRole('combobox', { name: 'Responsável', exact: true });
  await expect(filtro.locator(opcaoDoInativo)).toHaveText(ROTULO);

  // cartão novo: só os ativos
  await page.getByRole('button', { name: 'Novo cartão', exact: true }).click();
  const novo = page.getByRole('dialog', { name: 'Novo cartão' });
  await expect(novo.getByLabel('Responsável').locator('option', { hasText: GESTORA })).toHaveCount(1);
  await expect(novo.getByLabel('Responsável').locator(opcaoDoInativo)).toHaveCount(0);

  // cartão B: não oferece o inativo do cartão A; o cartão A, sim
  await page.goto(`/app/planejamento/quadros/${quadro}?cartao=${cartaoB}`);
  const janelaB = page.getByRole('dialog', { name: `Cartão #${cartaoB}` });
  await expect(janelaB.getByLabel('Responsável').locator('option', { hasText: GESTORA })).toHaveCount(1);
  await expect(janelaB.getByLabel('Responsável').locator(opcaoDoInativo)).toHaveCount(0);
  await page.goto(`/app/planejamento/quadros/${quadro}?cartao=${cartaoA}`);
  const janelaA = page.getByRole('dialog', { name: `Cartão #${cartaoA}` });
  await expect(janelaA.getByLabel('Responsável').locator(opcaoDoInativo)).toHaveText(ROTULO);
  vigia.conferir();
});
