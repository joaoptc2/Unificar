/**
 * RH parte (a) — lista, cadastro e edição de funcionários com o mesmo gesto
 * da pessoa (docs/porte-rh.md §15): o menu, filtrar e voltar pelo histórico,
 * buscar pelo CPF colado, exportar o CSV, digitar e colar no cadastro, enviar
 * a foto, o CEP que não responde e o que só preenche o vazio (XR23), voltar e
 * reabrir, o departamento/cargo inativo já gravado (XR1), o nome com HTML
 * mostrado como texto, o celular (390 px) e quem não pode — sem o botão e com
 * a recusa do servidor.
 */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { RH_E2E } from './apoio/rh';
import { chamarApi, entrar, semRolagemHorizontal, unico, vigiar } from './apoio/telas';
import { FOTO_PNG, colarTexto, linha } from './apoio/telasManutencao';

const F = RH_E2E.funcionarios;

async function filtrar(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Filtrar' }).click();
}

async function idDe(nome: string): Promise<number> {
  const f = await linha<{ id: number }>('SELECT id FROM rh_employees WHERE full_name = ?', [nome]);
  if (!f) throw new Error('funcionário do e2e não encontrado');
  return f.id;
}

test('lista: o menu leva à lista, filtra, volta pelo histórico, busca pelo CPF colado e exporta o CSV', async ({
  page,
  context,
}) => {
  const vigia = vigiar(page);
  const dialogos: string[] = [];
  page.on('dialog', (d) => {
    dialogos.push(d.message());
    void d.dismiss();
  });
  await entrar(page, 'rhCompleto');
  // DR304 (porte-rh-parte-d.md §12.1): quem tem dashboard.view entra no Dashboard.
  await page.goto('/app/rh');
  await expect(page).toHaveURL(/\/app\/rh\/painel$/);
  await page.goto('/app/rh/funcionarios');
  const menu = page.getByRole('complementary', { name: 'Menu: RH' });
  await expect(menu.getByRole('link', { name: 'Funcionários' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Treinamentos' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Funcionários', level: 1 })).toBeVisible();

  const tabela = page.getByRole('table');
  await expect(tabela).toContainText(F.ana.nome);
  // CPF mascarado na lista; o e-mail embaixo do nome.
  const linhaAna = page.locator('tbody tr', { hasText: F.ana.nome });
  await expect(linhaAna).toContainText('000.***.***-91');
  await expect(linhaAna).toContainText('ana.exemplo@example.com');
  await expect(tabela).not.toContainText(F.ana.cpf);

  // O nome com HTML aparece como texto (nada de <img> nem alerta).
  const linhaX = page.locator('tbody tr', { hasText: 'Xavier (e2e)' });
  await expect(linhaX).toContainText('<img src=x onerror=alert(1)>');
  await expect(linhaX.locator('img[src="x"]')).toHaveCount(0);

  await page.getByLabel('Status', { exact: true }).selectOption('desligado');
  await filtrar(page);
  await expect(page).toHaveURL(/situacao=desligado/);
  await expect(tabela).toContainText(F.carla.nome);
  await expect(tabela).not.toContainText(F.ana.nome);

  // Voltar desfaz o filtro (os filtros moram no endereço).
  await page.goBack();
  await expect(page).not.toHaveURL(/situacao=/);
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('');
  await expect(tabela).toContainText(F.ana.nome);

  await page
    .getByLabel('Departamento', { exact: true })
    .selectOption({ label: RH_E2E.departamentos.enfermagem });
  await filtrar(page);
  await expect(page).toHaveURL(/departamento=\d+/);
  await expect(tabela).toContainText(F.ana.nome);
  await expect(tabela).not.toContainText(F.carla.nome);

  // O CPF colado com pontuação acha a pessoa.
  await page.goto('/app/rh/funcionarios');
  await colarTexto(context, page, page.getByLabel('Buscar', { exact: true }), F.bruno.cpf);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/busca=/);
  await expect(tabela).toContainText(F.bruno.nome);
  await expect(tabela).not.toContainText(F.ana.nome);
  await expect(page.getByText(/1 funcionário\(s\) encontrado\(s\)/)).toBeVisible();

  await page.goto('/app/rh/funcionarios');
  const [baixado] = await Promise.all([
    page.waitForEvent('download'),
    page.getByText('Exportar CSV').click(),
  ]);
  expect(baixado.suggestedFilename()).toMatch(/\.csv$/);
  const csv = await readFile(await baixado.path(), 'utf8');
  expect(csv).toContain(F.ana.nome);
  expect(dialogos).toEqual([]);
  vigia.conferir();
});

test('cadastro: digita e cola, envia a foto, o CEP que não responde, grava, volta e reabre', async ({
  page,
  context,
}) => {
  const vigia = vigiar(page);
  // A consulta de CEP que não responde volta 503 (o navegador registra o recurso que falhou).
  vigia.permitir(/status of 503 .* @ .*\/app\/api\/rh\/cep\?/);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/funcionarios');
  await page.getByRole('link', { name: /Novo Funcionário/ }).click();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios\/novo$/);
  const form = page.getByRole('form', { name: 'Novo Funcionário' });
  // A senha inicial nunca é mostrada (a regra, sim).
  await expect(form).toContainText(/data de nascimento/i);

  const nome = unico('Gabriela Cadastro');
  await form.getByLabel('Nome Completo').pressSequentially(nome);
  const cpf = form.getByLabel(/^CPF/);
  await colarTexto(context, page, cpf, RH_E2E.cpfLivre.replace(/\D/g, ''));
  await expect(cpf).toHaveValue(RH_E2E.cpfLivre);
  await form.getByLabel('Data de Nascimento').fill('1992-07-15');
  await form.getByLabel('Sexo').selectOption('F');
  await form.getByLabel('Telefone').pressSequentially('11900000005');
  await expect(form.getByLabel('Telefone')).toHaveValue('(11) 90000-0005');
  await form.getByLabel('E-mail').fill('gabriela.cadastro@example.com');

  // CEP pelo servidor (DR1): no e2e a consulta não responde e a tela avisa.
  const cep = form.getByRole('textbox', { name: /^CEP/ });
  await cep.pressSequentially('01001000');
  await expect(cep).toHaveValue('01001-000');
  await cep.press('Tab');
  await expect(page.locator('#rh-cep-situacao')).toHaveText(
    'A consulta de CEP não respondeu. Preencha o endereço à mão.',
  );
  await form.getByLabel('Rua').fill('Rua Fictícia');
  await form.getByLabel('Número', { exact: true }).fill('100');
  await form.getByLabel('Cidade').fill('Cidade Fictícia');
  await form.getByLabel('Estado').selectOption('SP');

  // Departamento inativo novo não é oferecido (XR1).
  const dep = form.getByLabel('Departamento');
  await expect(dep.locator('option', { hasText: RH_E2E.departamentos.antigo })).toHaveCount(0);
  await dep.selectOption({ label: RH_E2E.departamentos.enfermagem });
  await form.getByLabel('Cargo', { exact: true }).selectOption({ label: RH_E2E.cargos.tecnico });
  await form.getByLabel('Data de Admissão').fill('2024-02-01');
  await form.getByLabel('Último exame realizado').fill('2024-01-20');
  await form.getByLabel('Próximo exame').fill('2025-01-20');
  await form.getByLabel('Foto').setInputFiles(FOTO_PNG);

  await form.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios\/\d+$/);
  const url = page.url();
  await expect(page.getByRole('heading', { name: nome })).toBeVisible();
  // A foto vem pela rota autenticada como data: (o CSP não deixa <img> da API).
  await expect(page.locator('img[src^="data:image/"]').first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText('15071992');
  const gravado = await linha<{ cpf: string; photo: string | null; department_id: number }>(
    'SELECT cpf, photo, department_id FROM rh_employees WHERE full_name = ?',
    [nome],
  );
  expect(gravado?.cpf).toBe(RH_E2E.cpfLivre.replace(/\D/g, ''));
  expect(gravado?.photo).toBeTruthy();

  // Voltar e reabrir pela lista: o que foi gravado continua lá.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios(\/novo)?$/);
  await page.goto('/app/rh/funcionarios');
  await page.getByLabel('Buscar', { exact: true }).fill(nome);
  await filtrar(page);
  await page.getByRole('link', { name: `Ver ${nome}` }).click();
  await expect(page).toHaveURL(url);
  await expect(page.locator('main')).toContainText('(11) 90000-0005');
  await expect(page.locator('main')).toContainText(RH_E2E.departamentos.enfermagem);
  vigia.conferir();
});

test('CEP pelo servidor só preenche o campo vazio ou o que ele mesmo pôs (XR23)', async ({ browser }) => {
  // A resposta do servidor é simulada no navegador: sem o service worker no meio.
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  const enderecos: Record<string, { rua: string; bairro: string; cidade: string; uf: string }> = {
    '01001000': { rua: 'Praça Fictícia', bairro: 'Sé (e2e)', cidade: 'São Paulo (e2e)', uf: 'SP' },
    '20040020': { rua: 'Rua Fictícia 2', bairro: 'Centro (e2e)', cidade: 'Rio (e2e)', uf: 'RJ' },
  };
  await page.route(/\/app\/api\/rh\/cep\?cep=\d{8}$/, async (rota) => {
    const cep = new URL(rota.request().url()).searchParams.get('cep') ?? '';
    const e = enderecos[cep];
    await (e
      ? rota.fulfill({ json: { cep: `${cep.slice(0, 5)}-${cep.slice(5)}`, ...e } })
      : rota.fulfill({ status: 404, json: { erro: 'CEP não encontrado.' } }));
  });
  await page.goto('/app/rh/funcionarios/novo');
  const form = page.getByRole('form', { name: 'Novo Funcionário' });
  await form.getByLabel('Rua').fill('Rua que a pessoa digitou');
  const cep = form.getByRole('textbox', { name: /^CEP/ });
  await cep.fill('01001-000');
  await cep.press('Tab');
  await expect(page.locator('#rh-cep-situacao')).toContainText('Endereço preenchido');
  await expect(form.getByLabel('Rua')).toHaveValue('Rua que a pessoa digitou');
  await expect(form.getByLabel('Bairro')).toHaveValue('Sé (e2e)');
  await expect(form.getByLabel('Cidade')).toHaveValue('São Paulo (e2e)');
  await expect(form.getByLabel('Estado')).toHaveValue('SP');

  // A pessoa corrige a cidade; o outro CEP troca só o bairro (o CEP pôs e ninguém mexeu).
  await form.getByLabel('Cidade').fill('Cidade corrigida');
  await cep.fill('20040-020');
  await cep.press('Tab');
  await expect(form.getByLabel('Bairro')).toHaveValue('Centro (e2e)');
  await expect(form.getByLabel('Cidade')).toHaveValue('Cidade corrigida');
  await expect(form.getByLabel('Rua')).toHaveValue('Rua que a pessoa digitou');
  vigia.conferir();
  await ctx.close();
});

test('edição: departamento e cargo inativos já gravados aparecem "(inativo)" e continuam valendo (XR1)', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/funcionarios');
  await page.getByLabel('Buscar', { exact: true }).fill('Bruno Antigo');
  await filtrar(page);
  await page.getByRole('link', { name: `Editar ${F.bruno.nome}` }).click();
  await expect(page).toHaveURL(/\/editar$/);
  const form = page.getByRole('form', { name: 'Editar Funcionário' });
  await expect(form.getByLabel('Departamento').locator('option:checked')).toHaveText(
    `${RH_E2E.departamentos.antigo} (inativo)`,
  );
  await expect(form.getByLabel('Cargo', { exact: true }).locator('option:checked')).toHaveText(
    `${RH_E2E.cargos.extinto} (inativo)`,
  );
  // O CPF guardado vem com a máscara.
  await expect(form.getByLabel(/^CPF/)).toHaveValue(F.bruno.cpf);
  const telefone = form.getByLabel('Telefone');
  await telefone.fill('');
  await telefone.pressSequentially('11900000008');
  await form.getByRole('button', { name: 'Atualizar' }).click();
  await expect(page).toHaveURL(/\/app\/rh\/funcionarios\/\d+$/);
  await expect(page.getByText(`${RH_E2E.departamentos.antigo} (inativo)`).first()).toBeVisible();
  await expect(page.locator('main')).toContainText('(11) 90000-0008');
  vigia.conferir();
});

test('permissões: o visualizador só lê; quem não tem o RH não vê o módulo e o servidor recusa', async ({
  browser,
}) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const vigia = vigiar(page);
  await entrar(page, 'rhVisualizador');
  await page.goto('/app/rh/funcionarios');
  await expect(page.getByRole('table')).toContainText(F.ana.nome);
  await expect(page.getByText('Novo Funcionário')).toHaveCount(0);
  await expect(page.getByText('Exportar CSV')).toHaveCount(0);
  await expect(page.getByRole('link', { name: `Editar ${F.ana.nome}` })).toHaveCount(0);
  const novo = await chamarApi(page, 'POST', '/rh/funcionarios', {});
  expect(novo.status).toBe(403);
  const csv = await chamarApi(page, 'GET', '/rh/funcionarios/exportar.csv');
  expect([403, 404]).toContain(csv.status);
  vigia.conferir();
  await ctx.close();

  const ctx2 = await browser.newContext();
  const semRh = await ctx2.newPage();
  const vigia2 = vigiar(semRh);
  vigia2.permitir(/403|Forbidden/);
  await entrar(semRh, 'manVisualizador');
  await expect(semRh.getByRole('link', { name: 'RH', exact: true })).toHaveCount(0);
  await semRh.goto('/app/rh/funcionarios');
  await expect(semRh.getByRole('heading', { name: 'Acesso negado' })).toBeVisible();
  await expect(semRh.getByRole('table')).toHaveCount(0);
  const lista = await chamarApi(semRh, 'GET', '/rh/funcionarios');
  expect(lista.status).toBe(403);
  vigia2.conferir();
  await ctx2.close();
});

test('celular (390 px): lista, ficha, abas e formulário sem rolagem lateral', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/funcionarios');
  await expect(page.getByRole('table')).toContainText(F.ana.nome);
  await semRolagemHorizontal(page);
  await page.goto(`/app/rh/funcionarios/${await idDe(F.ana.nome)}`);
  await expect(page.getByRole('heading', { name: 'Ficha Funcional' })).toBeVisible();
  await semRolagemHorizontal(page);
  const abas = page.getByRole('tablist', { name: 'Seções da ficha' }).getByRole('tab');
  for (let i = 0; i < (await abas.count()); i++) {
    await abas.nth(i).click();
    await expect(abas.nth(i)).toHaveAttribute('aria-selected', 'true');
    await semRolagemHorizontal(page);
  }
  await page.goto('/app/rh/funcionarios/novo');
  await expect(page.getByRole('form', { name: 'Novo Funcionário' })).toBeVisible();
  await semRolagemHorizontal(page);
  await page.goto('/app/rh/treinamentos');
  await expect(page.getByRole('heading', { name: 'Treinamentos', level: 1 })).toBeVisible();
  await semRolagemHorizontal(page);
  for (const aba of ['departamentos', 'cargos', 'acessos', 'acessos/reenvio']) {
    await page.goto(`/app/admin/rh/${aba}`);
    await expect(page.locator('main h1, main h2').first()).toBeVisible();
    await semRolagemHorizontal(page);
  }
  vigia.conferir();
  await ctx.close();
});
