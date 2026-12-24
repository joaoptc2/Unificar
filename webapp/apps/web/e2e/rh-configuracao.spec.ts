/**
 * RH parte (a) — Administração › RH e Treinamentos, com o mesmo gesto da
 * pessoa (docs/porte-rh.md §15): departamentos e cargos (cadastrar, editar,
 * desativar, excluir; o inativo não é oferecido no cargo novo, XR1), acessos
 * dos funcionários (criar o padrão, redefinir; a senha nunca na tela, XR6;
 * a coluna de login, XR25) e a conta do funcionário entrando com CPF +
 * nascimento, o reenvio com a palavra digitada, o catálogo de treinamentos,
 * e quem não pode — sem a tela e com a recusa do servidor.
 */
import { expect, test } from '@playwright/test';
import { EXCLUSIVO_TAG } from './apoio/exclusivo';
import { RH_E2E } from './apoio/rh';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { linha } from './apoio/telasManutencao';

const F = RH_E2E.funcionarios;
const ddmmaaaa = (iso: string) => iso.split('-').reverse().join('');

async function idDe(nome: string): Promise<number> {
  const f = await linha<{ id: number }>('SELECT id FROM rh_employees WHERE full_name = ?', [nome]);
  if (!f) throw new Error('funcionário do e2e não encontrado');
  return f.id;
}

test('departamentos e cargos: cadastra, edita, desativa e exclui pela Administração', async ({ page }) => {
  const vigia = vigiar(page);
  page.on('dialog', (d) => void d.accept());
  await entrar(page, 'rhCompleto');
  await page.goto('/app/admin/rh');
  await expect(page).toHaveURL(/\/app\/admin\/rh\/departamentos$/);
  await expect(page.getByRole('heading', { name: 'Departamentos' })).toBeVisible();
  // O departamento inativo semeado aparece marcado.
  await expect(
    page.locator('tr', { hasText: RH_E2E.departamentos.antigo }).getByText('Inativo', { exact: true }),
  ).toBeVisible();

  const nome = unico('Laboratório');
  await page.getByRole('link', { name: /Novo Departamento/ }).click();
  const form = page.getByRole('form', { name: 'Novo Departamento' });
  await form.getByLabel('Nome').pressSequentially(nome);
  await form.getByLabel('Descrição').fill('Coleta e análises.\nSegundo turno.');
  await form.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/rh\/departamentos$/);
  const linhaDep = page.locator('tr', { hasText: nome });
  await expect(linhaDep.getByText('Ativo', { exact: true })).toBeVisible();

  await linhaDep.getByLabel(`Editar ${nome}`).click();
  const edicao = page.getByRole('form', { name: 'Editar Departamento' });
  await expect(edicao.getByLabel('Nome')).toHaveValue(nome);
  await edicao.getByLabel('Ativo').uncheck();
  await edicao.getByRole('button', { name: 'Atualizar' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/rh\/departamentos$/);
  await expect(linhaDep.getByText('Inativo', { exact: true })).toBeVisible();

  await page.goto('/app/admin/rh/cargos');
  await expect(page.getByRole('heading', { name: 'Cargos' })).toBeVisible();
  await page.getByRole('link', { name: /Novo Cargo/ }).click();
  const fc = page.getByRole('form', { name: 'Novo Cargo' });
  await expect(fc.getByLabel('Departamento').locator('option', { hasText: nome })).toHaveCount(0);
  const cargo = unico('Biomédico');
  await fc.getByLabel('Título do Cargo').fill(cargo);
  await fc.getByLabel('Departamento').selectOption({ label: RH_E2E.departamentos.enfermagem });
  await fc.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page).toHaveURL(/\/app\/admin\/rh\/cargos$/);
  const linhaCargo = page.locator('tr', { hasText: cargo });
  await expect(linhaCargo).toContainText(RH_E2E.departamentos.enfermagem);
  await linhaCargo.getByLabel(`Excluir ${cargo}`).click();
  await expect(page.locator('tr', { hasText: cargo })).toHaveCount(0);

  await page.goto('/app/admin/rh/departamentos');
  await page.locator('tr', { hasText: nome }).getByLabel(`Excluir ${nome}`).click();
  await expect(page.locator('tr', { hasText: nome })).toHaveCount(0);
  vigia.conferir();
});

test('acessos: cria o acesso padrão e redefine sem mostrar a senha; o funcionário entra com CPF + nascimento', async ({
  page,
  browser,
}) => {
  const vigia = vigiar(page);
  const confirmacoes: string[] = [];
  page.on('dialog', (d) => {
    confirmacoes.push(d.message());
    void d.accept();
  });
  await entrar(page, 'rhAcessos');
  await page.goto('/app/admin/rh/acessos');
  await expect(page.getByRole('heading', { name: 'Acessos dos funcionários' })).toBeVisible();
  const linhaF = page.locator('tbody tr', { hasText: F.fabio.nome });
  await expect(linhaF).toContainText('Sem acesso');
  // XR25: sem conta, a coluna de login fica com "—" (nada do CPF).
  await expect(linhaF).not.toContainText(F.fabio.cpf);
  await linhaF.getByRole('button', { name: /Criar acesso/ }).click();
  await expect(linhaF).toContainText('Senha padrão (troca pendente)');
  await linhaF.getByRole('button', { name: /Redefinir senha/ }).click();
  expect(confirmacoes.at(-1)).toContain('data de nascimento');
  await expect(page.locator('body')).not.toContainText(ddmmaaaa(F.fabio.nascimento));
  await expect(page.locator('body')).not.toContainText(F.fabio.nascimento);
  vigia.conferir();

  // A conta do funcionário entra com o CPF (com pontuação) e a data de nascimento.
  const ctx = await browser.newContext();
  const funcionario = await ctx.newPage();
  await funcionario.goto('/app/entrar');
  await funcionario.getByLabel('CPF, e-mail ou usuário').fill(F.fabio.cpf);
  await funcionario.getByLabel('Senha').fill(ddmmaaaa(F.fabio.nascimento));
  await funcionario.getByRole('button', { name: 'Entrar' }).click();
  await expect(funcionario).not.toHaveURL(/\/app\/entrar/);
  await expect(funcionario.getByText(/senha/i).first()).toBeVisible();
  await ctx.close();
});

test(
  'reenvio da senha padrão: lista quem será redefinido, recusa a palavra errada e aceita REENVIAR',
  { tag: EXCLUSIVO_TAG },
  async ({ page }) => {
    const vigia = vigiar(page);
    // A palavra errada vai ao servidor, que recusa com 422 (a tela mostra o erro).
    vigia.permitir(/status of 422 .* @ .*\/app\/api\/rh\/config\/acessos\/reenvio$/);
    await entrar(page, 'rhCompleto');
    const gil = await idDe(F.gil.nome);
    const garantir = await chamarApi(page, 'POST', `/rh/funcionarios/${gil}/acesso`);
    expect(garantir.status).toBe(200);
    await page.goto('/app/admin/rh/acessos/reenvio');
    await expect(
      page.getByRole('heading', { name: 'Reenviar a senha padrão (CPF + nascimento)' }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Todas as contas de funcionários ativos' }).click();
    await expect(page).toHaveURL(/escopo=todos/);
    // "Quem será redefinido": a lista abre no "ver nomes".
    const nomes = page.locator('details', { hasText: F.gil.nome }).first();
    await nomes.locator('summary').click();
    await expect(nomes.getByText(F.gil.nome)).toBeVisible();
    const form = page.getByRole('form', { name: 'Confirmar o reenvio' });
    const campo = form.getByLabel(/Para redefinir a senha de/);
    await campo.pressSequentially('REENVIA');
    await form.getByRole('button', { name: 'Reenviar a senha padrão' }).click();
    await expect(form.locator('.alert-danger')).toBeVisible();
    await expect(page).toHaveURL(/\/acessos\/reenvio\?escopo=todos$/);
    await campo.fill('');
    // Como o PHP (mb_strtoupper(trim(...))), a palavra vale sem diferenciar maiúsculas.
    await campo.pressSequentially(' reenviar ');
    await form.getByRole('button', { name: 'Reenviar a senha padrão' }).click();
    await expect(page).toHaveURL(/\/app\/admin\/rh\/acessos$/);
    await expect(page.locator('body')).not.toContainText(ddmmaaaa(F.gil.nascimento));
    vigia.conferir();
  },
);

test('treinamentos: o RH adiciona ao catálogo pelo menu; o gestor só vê', async ({ browser }) => {
  const titulo = unico('Higienização das mãos');
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const vigia = vigiar(page);
    await entrar(page, 'rhCompleto');
    await page.goto('/app/rh/funcionarios');
    await page
      .getByRole('complementary', { name: 'Menu: RH' })
      .getByRole('link', { name: 'Treinamentos' })
      .click();
    await expect(page).toHaveURL(/\/app\/rh\/treinamentos$/);
    const form = page.getByRole('form', { name: 'Adicionar ao catalogo' });
    await form.getByLabel('Titulo').fill(titulo);
    await form.getByLabel('Categoria').fill('Segurança (e2e)');
    await form.getByLabel('Horas').fill('2');
    await form.getByLabel('Validade (meses)').fill('12');
    await form.getByLabel('Obrig.').check();
    await form.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect(page.getByRole('table')).toContainText(titulo);
    vigia.conferir();
    await ctx.close();
  }
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const vigia = vigiar(page);
    await entrar(page, 'rhGestor');
    await page.goto('/app/rh/treinamentos');
    await expect(page.getByRole('table')).toContainText(titulo);
    await expect(page.getByRole('form', { name: 'Adicionar ao catalogo' })).toHaveCount(0);
    const r = await chamarApi(page, 'POST', '/rh/treinamentos/catalogo', { title: 'x' });
    expect(r.status).toBe(403);
    vigia.conferir();
    await ctx.close();
  }
});

test('permissões: o gestor não tem a configuração do RH e o servidor recusa', async ({ page }) => {
  const vigia = vigiar(page);
  vigia.permitir(/403|404|Forbidden|Not Found/);
  await entrar(page, 'rhGestor');
  await page.goto('/app/admin/rh/departamentos');
  await expect(page.getByText(/Você não tem permissão|não encontrad/).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Novo Departamento/ })).toHaveCount(0);
  const dep = await chamarApi(page, 'POST', '/rh/config/departamentos', { name: 'Recusado (e2e)' });
  expect(dep.status).toBe(403);
  const acessos = await chamarApi(page, 'GET', '/rh/config/acessos');
  expect(acessos.status).toBe(403);
  vigia.conferir();
});
