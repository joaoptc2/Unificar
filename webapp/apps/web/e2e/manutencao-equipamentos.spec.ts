/**
 * Manutenção (parte a) — equipamentos, com o mesmo gesto da pessoa
 * (docs/porte-manutencao.md §7.4; roteiro MAN-04, MAN-05 e MAN-06): filtrar,
 * cadastrar, voltar e reabrir, editar com data de ano errado, marcar na lista
 * e abrir as etiquetas, colar o código na busca, a etiqueta lida sem sessão
 * (login → histórico), o código gerado pelo botão (DM6) e a desativação — e
 * quem não pode, não vê o botão e o servidor recusa.
 */
import { expect, test, type Page } from '@playwright/test';
import { CODIGOS, MAN, idDoEquipamento } from './apoio/manutencao';
import { CONTAS, SENHA } from './apoio/contas';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { abrirModulo, aviso, colarTexto, comBanco, linha } from './apoio/telasManutencao';

const E = MAN.equipamentos;

/** As células de uma coluna da lista de equipamentos (pelo data-rotulo). */
async function coluna(page: Page, rotulo: string): Promise<string[]> {
  return (await page.locator(`tbody td[data-rotulo="${rotulo}"]`).allInnerTexts()).map((t) => t.trim());
}

test('MAN-04: filtra por setor e criticidade, cadastra, volta e reabre o equipamento', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await abrirModulo(page);
  await page
    .getByRole('complementary', { name: 'Menu: Manutenção' })
    .getByRole('link', { name: 'Equipamentos' })
    .click();
  await expect(page).toHaveURL(/\/app\/manutencao\/equipamentos$/);
  await expect(page.getByRole('heading', { name: 'Equipamentos', level: 1 })).toBeVisible();

  await page.getByLabel('Setor', { exact: true }).selectOption({ label: 'UTI' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/setor=\d+/);
  // A lista troca quando a resposta chega: espera a coluna só com a UTI.
  await expect.poll(async () => [...new Set(await coluna(page, 'Setor'))]).toEqual(['UTI']);

  await page.getByLabel('Criticidade', { exact: true }).selectOption({ label: 'Crítica' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/criticidade=critical/);
  await expect.poll(async () => [...new Set(await coluna(page, 'Criticidade'))]).toEqual(['Crítica']);
  const nomes = await coluna(page, 'Nome');
  expect(nomes.some((n) => n.includes(E.bomba))).toBe(true);
  expect(nomes.some((n) => n.includes(E.monitor))).toBe(false);
  expect(new Set(await coluna(page, 'Criticidade'))).toEqual(new Set(['Crítica']));

  // Voltar desfaz o último filtro (os filtros moram no endereço).
  await page.goBack();
  await expect(page).not.toHaveURL(/criticidade=/);
  await expect(page.getByLabel('Criticidade', { exact: true })).toHaveValue('');

  await page.getByRole('link', { name: 'Limpar filtros' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/equipamentos$/);

  const nome = unico('Desfibrilador de teste');
  await page.getByRole('button', { name: 'Novo Equipamento' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo Equipamento' });
  await janela.getByLabel('Nome', { exact: true }).pressSequentially(nome);
  await janela.getByLabel('Fabricante', { exact: true }).fill('Fabricante inventado');
  await janela.getByLabel('Modelo', { exact: true }).fill('Modelo Z');
  await janela.getByLabel('Data Aquisição', { exact: true }).fill('2026-01-31');
  await janela.getByLabel('Setor', { exact: true }).selectOption({ label: 'UTI' });
  await janela.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Monitor multiparamétrico' });
  await janela.getByLabel('Criticidade', { exact: true }).selectOption({ label: 'Alta' });
  await janela.getByLabel('Instalação', { exact: true }).fill('2026-02-28');
  await janela.getByRole('button', { name: 'Adicionar' }).click();

  await expect(
    aviso(page, /Equipamento adicionado! Código de identificação: \d{4} \d{4} \d{4}/),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/app\/manutencao\/equipamentos\/\d+$/);
  await expect(page.getByRole('heading', { name: nome })).toBeVisible();
  await expect(page.getByText('31/01/2026', { exact: true })).toBeVisible();
  await expect(page.getByText('28/02/2026', { exact: true })).toBeVisible();
  const id = await comBanco((pool) => idDoEquipamento(pool, nome));
  const gravado = await linha<{ asset_code: string; acquisition_date: string }>(
    "SELECT asset_code, DATE_FORMAT(acquisition_date, '%Y-%m-%d') AS acquisition_date FROM man_equipment WHERE id = ?",
    [id],
  );
  expect(gravado?.asset_code).toMatch(/^\d{12}$/);
  expect(gravado?.acquisition_date).toBe('2026-01-31');

  // Voltar à lista e reabrir pelo link do código.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/manutencao\/equipamentos$/);
  await page
    .locator('tbody tr')
    .filter({ hasText: nome })
    .getByRole('link', { name: `Histórico de ${nome}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/manutencao/equipamentos/${id}$`));
  await expect(page.getByRole('heading', { name: nome })).toBeVisible();
  vigia.conferir();
});

test('MAN-05: data com ano de 2 dígitos ou depois de 2100 não grava; a certa grava', async ({ page }) => {
  const vigia = vigiar(page);
  const id = await comBanco((pool) => idDoEquipamento(pool, E.ar));
  await entrar(page, 'manGestor');
  await page.goto(`/app/manutencao/equipamentos/${id}/editar`);
  await expect(page.getByRole('heading', { name: 'Editar Equipamento' })).toBeVisible();
  const aquisicao = page.getByLabel('Data Aquisição', { exact: true });
  await expect(aquisicao).toHaveValue('2020-01-31');
  await expect(aquisicao).toHaveAttribute('min', '1900-01-01');
  await expect(aquisicao).toHaveAttribute('max', '2100-12-31');

  // Ano "27" (o Chrome monta 0027): o navegador barra o envio.
  await aquisicao.fill('0027-01-31');
  await page.getByRole('button', { name: 'Salvar' }).click();
  expect(await aquisicao.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  await expect(page).toHaveURL(/\/editar$/);

  await aquisicao.fill('2020-01-31');
  const instalacao = page.getByLabel('Data de Instalação', { exact: true });
  await instalacao.fill('2101-12-31');
  await page.getByRole('button', { name: 'Salvar' }).click();
  expect(await instalacao.evaluate((el: HTMLInputElement) => el.validity.rangeOverflow)).toBe(true);
  await expect(page).toHaveURL(/\/editar$/);
  const antes = await linha<{ d: string }>(
    "SELECT DATE_FORMAT(installation_date, '%Y-%m-%d') AS d FROM man_equipment WHERE id = ?",
    [id],
  );
  expect(antes?.d).toBe('2020-02-29');

  // O servidor recusa também (sem a validação do navegador).
  const r = await chamarApi(page, 'GET', `/manutencao/equipamentos/${id}/formulario`);
  const { id: _id, ...campos } = (r.json as { equipamento: Record<string, unknown> }).equipamento;
  const recusa = await chamarApi(page, 'PUT', `/manutencao/equipamentos/${id}`, {
    ...campos,
    dataAquisicao: '0027-01-31',
  });
  expect(recusa.status).toBeGreaterThanOrEqual(400);
  expect(recusa.status).toBeLessThan(500);
  expect(JSON.stringify(recusa.json)).toContain('Data de aquisição ou de instalação inválida.');

  await instalacao.fill('2020-03-01');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Equipamento atualizado!')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/app/manutencao/equipamentos/${id}$`));
  await expect(page.getByText('01/03/2020', { exact: true })).toBeVisible();
  vigia.conferir();
});

test('MAN-06: marca dois na lista, abre as etiquetas e acha o equipamento colando o código', async ({
  page,
  context,
}) => {
  const vigia = vigiar(context);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao/equipamentos');
  const botao = page.getByRole('button', { name: /Etiquetas dos selecionados/ });
  await expect(botao).toBeDisabled();
  await page.getByLabel(`Selecionar ${E.monitor}`).check();
  await page.getByLabel(`Selecionar ${E.bomba}`).check();
  await expect(botao).toContainText('2');
  const [etiquetas] = await Promise.all([context.waitForEvent('page'), botao.click()]);
  await etiquetas.waitForLoadState();
  await expect(etiquetas).toHaveTitle('Etiquetas de equipamento (2)');
  await expect(etiquetas.getByText('2 etiqueta(s)')).toBeVisible();
  await expect(etiquetas.getByRole('button', { name: /Imprimir/ })).toBeVisible();
  await expect(etiquetas.locator('svg').first()).toBeVisible();
  await etiquetas.close();

  // "Selecionar todos" marca e desmarca (o meio-termo com parte marcada).
  const todos = page.getByLabel('Selecionar todos', { exact: true });
  expect(await todos.evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(true);
  await todos.check();
  await todos.uncheck();
  await expect(botao).toBeDisabled();

  await page
    .getByRole('complementary', { name: 'Menu: Manutenção' })
    .getByRole('link', { name: 'Buscar por código' })
    .click();
  const campo = page.getByLabel('Código de identificação (12 dígitos)', { exact: true });
  await expect(campo).toBeFocused();
  await colarTexto(context, page, campo, CODIGOS.monitor);
  await expect(campo).toHaveValue(CODIGOS.monitor.replace(/(\d{4})(?=\d)/g, '$1 '));
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/equipamentos\/\d+$/);
  await expect(page.getByRole('heading', { name: E.monitor })).toBeVisible();

  // Código que não existe: o aviso com o texto como foi digitado (o campo
  // agrupa de 4 em 4, como o JS do PHP), e a busca continua aberta.
  await page.goto('/app/manutencao/equipamentos/buscar');
  await page.getByLabel('Código de identificação (12 dígitos)', { exact: true }).fill('000000000000');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Nenhum equipamento encontrado para "0000 0000 0000".');
  vigia.conferir();
});

test('etiqueta lida sem sessão: entrar leva ao histórico do equipamento', async ({ page }) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 401/);
  await page.goto(`/app/manutencao/equipamentos/buscar?codigo=${CODIGOS.gerador}`);
  await expect(page).toHaveURL(/\/app\/entrar\?volta=/);
  await page.getByLabel('CPF, e-mail ou usuário', { exact: true }).fill(CONTAS.manVisualizador.usuario);
  await page.getByLabel('Senha', { exact: true }).fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/equipamentos\/\d+$/);
  await expect(page.getByRole('heading', { name: E.gerador })).toBeVisible();
  // O visualizador lê, sem editar nem abrir OS.
  await expect(page.getByRole('link', { name: 'Editar' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Nova OS' })).toHaveCount(0);
  vigia.conferir();
});

test('DM6: o código que falta sai pelo botão — a lista oferece a quem edita, o histórico a quem vê', async ({
  browser,
}) => {
  const gestor = await browser.newPage();
  const vigiaG = vigiar(gestor);
  await entrar(gestor, 'manGestor');
  await gestor.goto('/app/manutencao/equipamentos');
  await expect(gestor.getByText(/equipamento\(s\) sem código de identificação/)).toBeVisible();
  await expect(gestor.getByRole('button', { name: 'Gerar códigos agora' })).toBeVisible();
  // A célula da identificação sem código mostra o travessão (como a Busca), e
  // não um link vazio, sem nome nem área de toque (achado da etapa Integrar).
  const semCodigo = gestor
    .locator('tbody tr')
    .filter({ hasText: E.semCodigo })
    .locator('td[data-rotulo="Identificação"]');
  await expect(semCodigo.getByRole('link', { name: '—', exact: true })).toBeVisible();

  const leitor = await browser.newPage();
  const vigiaL = vigiar(leitor);
  await entrar(leitor, 'manVisualizador');
  await leitor.goto('/app/manutencao/equipamentos');
  await expect(leitor.getByRole('button', { name: 'Gerar códigos agora' })).toHaveCount(0);
  await expect(leitor.getByRole('button', { name: 'Novo Equipamento' })).toHaveCount(0);
  const id = await comBanco((pool) => idDoEquipamento(pool, E.semCodigo));
  await leitor.goto(`/app/manutencao/equipamentos/${id}`);
  await expect(leitor.getByText('Código de identificação não gerado.')).toBeVisible();
  await leitor.getByRole('button', { name: 'Gerar código' }).click();
  await expect(leitor.getByText('Código de identificação não gerado.')).toHaveCount(0);
  const gravado = await linha<{ asset_code: string | null }>(
    'SELECT asset_code FROM man_equipment WHERE id = ?',
    [id],
  );
  expect(gravado?.asset_code).toMatch(/^\d{12}$/);
  await expect(leitor.getByText(gravado!.asset_code!.replace(/(\d{4})(?=\d)/g, '$1 ')).first()).toBeVisible();

  // A lista do gestor, recarregada, não pede mais.
  await gestor.reload();
  await expect(gestor.getByRole('heading', { name: 'Equipamentos', level: 1 })).toBeVisible();
  await expect(gestor.getByText(/equipamento\(s\) sem código de identificação/)).toHaveCount(0);
  vigiaG.conferir();
  vigiaL.conferir();
});

test('desativar: o gestor desativa com motivo; o técnico não vê o botão e o servidor recusa', async ({
  browser,
}) => {
  const id = await comBanco((pool) => idDoEquipamento(pool, E.enfermaria));
  const tecnico = await browser.newPage();
  const vigiaT = vigiar(tecnico);
  await entrar(tecnico, 'manTecnico');
  await tecnico.goto('/app/manutencao/equipamentos');
  await expect(tecnico.getByRole('button', { name: `Desativar ${E.enfermaria}` })).toHaveCount(0);
  const recusa = await chamarApi(tecnico, 'POST', `/manutencao/equipamentos/${id}/desativar`, {
    motivo: 'e2e',
  });
  expect(recusa.status).toBe(403);
  vigiaT.conferir();

  const gestor = await browser.newPage();
  const vigia = vigiar(gestor);
  await entrar(gestor, 'manGestor');
  await gestor.goto('/app/manutencao/equipamentos');
  await gestor.getByRole('button', { name: `Desativar ${E.enfermaria}` }).click();
  const janela = gestor.getByRole('dialog', { name: 'Desativar Equipamento' });
  await janela.getByLabel('Motivo da desativação', { exact: true }).fill('Substituído por outro (e2e)');
  await janela.getByRole('button', { name: 'Desativar' }).click();
  await expect(aviso(gestor, 'Equipamento desativado.')).toBeVisible();
  const linhaDb = await linha<{ status: string; deactivation_reason: string }>(
    'SELECT status, deactivation_reason FROM man_equipment WHERE id = ?',
    [id],
  );
  expect(linhaDb).toEqual({ status: 'inactive', deactivation_reason: 'Substituído por outro (e2e)' });
  await expect(gestor.getByRole('button', { name: `Desativar ${E.enfermaria}` })).toHaveCount(0);
  vigia.conferir();
});
