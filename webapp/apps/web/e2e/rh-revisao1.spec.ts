/**
 * RH parte (a), revisão 1 (web1-01): quem sai da tela enquanto a gravação
 * corre fica onde foi. Antes, o "navegar para a lista" do fim do salvar
 * puxava a pessoa de volta (FormularioFuncionario, departamento, cargo e o
 * reenvio da senha padrão). O pedido não é cancelado — o servidor grava — e
 * o resultado aparece como aviso na tela onde a pessoa está.
 *
 * O pedido é segurado com page.route até a pessoa navegar pelo menu (sem
 * recarregar: a aplicação continua viva), e só então solto.
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { RH_E2E } from './apoio/rh';
import { entrar, unico, vigiar } from './apoio/telas';

const banco = abrirBanco();

test.afterAll(async () => {
  try {
    await banco.pool.query("DELETE FROM rh_departments WHERE name LIKE 'E2E rev1 %'");
  } finally {
    await banco.encerrar();
  }
});

/** Segura o primeiro pedido `metodo` cujo caminho termina em `fim`; devolve como soltá-lo. */
async function segurar(page: Page, metodo: string, fim: RegExp) {
  let preso: Route | null = null;
  let avisar: () => void = () => undefined;
  const chegou = new Promise<void>((r) => (avisar = r));
  await page.route(fim, async (route) => {
    if (route.request().method() !== metodo || preso) return route.continue();
    preso = route;
    avisar();
  });
  return {
    chegou,
    soltar: async () => {
      const resposta = page.waitForResponse((r) => fim.test(r.url()) && r.request().method() === metodo);
      await preso!.continue();
      return resposta;
    },
  };
}

/** Navega pelo menu lateral (a aplicação continua montada; sem page.goto). */
async function irPeloMenu(page: Page, caminho: string) {
  await page.locator(`a[href="${caminho}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`${caminho.replace(/[/]/g, '\\/')}$`));
}

test('web1-01: sair da tela enquanto o departamento grava não traz a pessoa de volta; o aviso aparece onde ela está', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/admin/rh/departamentos/novo');
  const nome = unico('E2E rev1 Departamento');
  await page.locator('#rh-dep-nome').fill(nome);
  const pedido = await segurar(page, 'POST', /\/app\/api\/rh\/config\/departamentos$/);
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await pedido.chegou;
  // Para outra aba do painel (a lista de cargos), pelo link da tela.
  await irPeloMenu(page, '/app/admin/rh/cargos');
  const r = await pedido.soltar();
  expect(r.status()).toBe(200);
  // O servidor gravou; a tela continua nos cargos, com o aviso.
  await expect(page.locator('.alert-success, .portal-aviso').first()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/app\/admin\/rh\/cargos$/);
  const [linhas] = (await banco.pool.query('SELECT id FROM rh_departments WHERE name = ?', [
    nome,
  ])) as unknown as [unknown[]];
  expect(linhas).toHaveLength(1);
  vigia.conferir();
});

test('web1-01: sair da edição do funcionário enquanto ela grava não volta para a ficha', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  const [linhas] = (await banco.pool.query('SELECT id FROM rh_employees WHERE cpf = ?', [
    RH_E2E.funcionarios.ana.cpf.replace(/\D/g, ''),
  ])) as unknown as [{ id: number }[]];
  const ana = Number(linhas[0]!.id);
  await page.goto(`/app/rh/funcionarios/${ana}/editar`);
  await expect(page.getByRole('button', { name: /Salvar|Atualizar/ }).first()).toBeVisible();
  const pedido = await segurar(page, 'PUT', new RegExp(`/app/api/rh/funcionarios/${ana}$`));
  await page
    .getByRole('button', { name: /Salvar|Atualizar/ })
    .first()
    .click();
  await pedido.chegou;
  await irPeloMenu(page, '/app/rh/treinamentos');
  const r = await pedido.soltar();
  expect(r.status()).toBe(200);
  await expect(page.locator('.alert-success, .portal-aviso').first()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/app\/rh\/treinamentos$/);
  vigia.conferir();
});
