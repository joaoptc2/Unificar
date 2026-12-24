/**
 * Manutenção (parte b) — estoque e técnicos com o mesmo gesto da pessoa
 * (docs/porte-manutencao.md §18): filtrar o estoque baixo e voltar, cadastrar
 * a peça, lançar a entrada e reabrir a peça com o histórico, a peça usada em
 * OS que não sai (DM110), excluir; a equipe técnica cadastrada com o texto
 * colado, editada só com o teclado e excluída — e quem só vê, só vê (o
 * Visualizador abre a peça sem campos, XM115; o técnico não exclui).
 */
import { expect, test } from '@playwright/test';
import { MAN, idDaOs, idDaPeca } from './apoio/manutencao';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { aviso, colarTexto, comBanco, linha } from './apoio/telasManutencao';

test('MA237-MA242: filtra o estoque baixo, cadastra, lança a entrada, reabre e exclui a peça', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao');
  await page
    .getByRole('complementary', { name: 'Menu: Manutenção' })
    .getByRole('link', { name: 'Estoque' })
    .click();
  await expect(page.getByRole('heading', { name: 'Estoque', level: 1 })).toBeVisible();

  // O fusível (3, mínimo 10) aparece em vermelho; o filtro "Estoque Baixo" mora no endereço.
  const fusivel = page.locator('tbody tr').filter({ hasText: MAN.pecas.fusivel });
  await expect(fusivel.locator('td[data-rotulo="Qtd."] .text-danger')).toHaveText('3 (no mínimo ou abaixo)');
  await page.getByLabel('Nível').selectOption({ label: 'Estoque Baixo' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/saldo=low/);
  await expect(page.locator('tbody tr').filter({ hasText: MAN.pecas.filtro })).toHaveCount(0);
  await expect(fusivel).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Nível')).toHaveValue('');
  await expect(page.locator('tbody tr').filter({ hasText: MAN.pecas.filtro })).toBeVisible();

  // Nova Peça.
  const nome = unico('Correia');
  await page.getByRole('button', { name: 'Nova Peça' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Peça' });
  await janela.getByLabel('Nome').pressSequentially(nome);
  await janela.getByLabel('Código').fill('COR-E2E');
  await janela.getByLabel('Quantidade Inicial').fill('4');
  await janela.getByLabel('Qtd. Mínima').fill('2');
  await janela.getByLabel('Custo Unitário (R$)').fill('19.90');
  await janela.getByRole('button', { name: 'Adicionar Peça' }).click();
  await expect(aviso(page, 'Peça adicionada ao estoque!')).toBeVisible();
  const nova = page.locator('tbody tr').filter({ hasText: nome });
  await expect(nova.locator('td[data-rotulo="Qtd."]')).toHaveText('4');
  await expect(nova.locator('td[data-rotulo="Custo Unit."]')).toHaveText('R$ 19,90');

  // Abrir a peça e lançar uma entrada: volta à lista com a quantidade nova.
  await nova.getByRole('link', { name: `Editar a peça ${nome}` }).click();
  await expect(page.getByRole('heading', { name: `Editar Peça: ${nome}`, level: 1 })).toBeVisible();
  await expect(page.getByText('Lançar Movimentação (Qtd. atual: 4)')).toBeVisible();
  await page.getByLabel('Tipo').selectOption({ label: 'Entrada' });
  await page.getByLabel('Quantidade', { exact: true }).fill('6');
  await page.getByLabel('Motivo (opcional)').fill('Compra do mês');
  await page.getByRole('button', { name: 'Lançar' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/estoque$/);
  await expect(aviso(page, 'Movimentação registrada!')).toBeVisible();
  await expect(nova.locator('td[data-rotulo="Qtd."]')).toHaveText('10');

  // Reabrir: o histórico mostra a entrada com o motivo.
  await nova.getByRole('link', { name: `Editar a peça ${nome}` }).click();
  const mov = page.locator('tbody tr').filter({ hasText: 'Compra do mês' });
  await expect(mov.locator('td[data-rotulo="Tipo"]')).toHaveText('Entrada');
  await expect(mov.locator('td[data-rotulo="Quantidade"]')).toHaveText('6');

  // A peça usada numa OS não sai (DM110): a mensagem diz como tirá-la de uso.
  const [idPeca, idOs] = await comBanco(async (p) => [
    await idDaPeca(p, nome),
    await idDaOs(p, MAN.os.emAndamento),
  ]);
  await comBanco((p) =>
    p.query('INSERT INTO man_os_parts (os_id, part_id, quantity, unit_cost) VALUES (?, ?, 1, 19.90)', [
      idOs,
      idPeca,
    ]),
  );
  await page.getByRole('link', { name: 'Voltar' }).click();
  page.once('dialog', (d) => {
    expect(d.message()).toBe('Tem certeza que deseja excluir esta peça?');
    void d.accept();
  });
  await nova.getByRole('button', { name: `Excluir a peça ${nome}` }).click();
  await expect(aviso(page, /já foi usada em ordens de serviço e não pode ser excluída/)).toBeVisible();
  await expect(nova).toBeVisible();

  // Sem o uso, sai.
  await comBanco((p) => p.query('DELETE FROM man_os_parts WHERE part_id = ?', [idPeca]));
  page.once('dialog', (d) => void d.accept());
  await nova.getByRole('button', { name: `Excluir a peça ${nome}` }).click();
  await expect(aviso(page, 'Peça removida do estoque.')).toBeVisible();
  await expect(nova).toHaveCount(0);
  // A exclusão da peça usada numa OS é recusada de propósito (422), e o navegador registra a resposta.
  vigia.permitir(/status of 422/);
  vigia.conferir();
});

test('XM115: o Visualizador abre a peça só para ler; peça que não existe volta à lista', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'manVisualizador');
  await page.goto('/app/manutencao/estoque');
  await expect(page.getByRole('button', { name: 'Nova Peça' })).toHaveCount(0);
  const filtro = page.locator('tbody tr').filter({ hasText: MAN.pecas.filtro });
  await expect(filtro.getByRole('button', { name: /^Excluir a peça/ })).toHaveCount(0);
  await filtro.getByRole('link', { name: `Abrir a peça ${MAN.pecas.filtro}` }).click();
  await expect(page.getByRole('heading', { name: `Peça: ${MAN.pecas.filtro}`, level: 1 })).toBeVisible();
  await expect(page.locator('main.portal-main').getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lançar' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Salvar Alterações' })).toHaveCount(0);
  const id = await comBanco((p) => idDaPeca(p, MAN.pecas.filtro));
  expect(
    (
      await chamarApi(page, 'POST', `/manutencao/estoque/${id}/movimentacoes`, {
        tipo: 'entry',
        quantidade: 1,
      })
    ).status,
  ).toBe(403);

  await page.goto('/app/manutencao/estoque/999999');
  await expect(page).toHaveURL(/\/app\/manutencao\/estoque$/);
  await expect(aviso(page, 'Peça não encontrada.')).toBeVisible();
  vigia.permitir(/status of 404/);
  vigia.conferir();
});

test('MA243-MA245: técnico cadastrado com o texto colado, editado só com o teclado, excluído', async ({
  page,
  context,
  browser,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao/tecnicos');
  await expect(page.getByRole('heading', { name: 'Equipe Técnica', level: 1 })).toBeVisible();
  await expect(page.locator('tbody tr').filter({ hasText: MAN.tecnicos.um })).toBeVisible();

  const nome = unico('Técnica de plantão');
  await page.getByRole('button', { name: 'Novo Técnico' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo Técnico' });
  await janela.getByLabel('Nome').fill(nome);
  await colarTexto(context, page, janela.getByLabel('Especialidade'), 'Refrigeração e climatização');
  await janela.getByLabel('Email').fill('plantao.e2e@example.com');
  await janela.getByRole('button', { name: 'Adicionar' }).click();
  await expect(aviso(page, 'Técnico adicionado!')).toBeVisible();
  const linhaNova = page.locator('tbody tr').filter({ hasText: nome });
  await expect(linhaNova.locator('td[data-rotulo="Especialidade"]')).toHaveText(
    'Refrigeração e climatização',
  );

  // Editar só com o teclado: foco no botão, Enter, Tab até a situação, Enter para salvar.
  const editar = linhaNova.getByRole('button', { name: `Editar o técnico ${nome}` });
  await editar.focus();
  await page.keyboard.press('Enter');
  const edicao = page.getByRole('dialog', { name: `Editar: ${nome}` });
  await expect(edicao.getByLabel('Nome')).toBeFocused();
  await edicao.getByLabel('Status').focus();
  await page.keyboard.press('ArrowDown');
  await edicao.getByLabel('Telefone').focus();
  await page.keyboard.type('(00) 0000-0002');
  await page.keyboard.press('Enter');
  await expect(aviso(page, 'Técnico atualizado!')).toBeVisible();
  await expect(linhaNova.locator('td[data-rotulo="Telefone"]')).toHaveText('(00) 0000-0002');
  expect(
    await linha<{ status: string }>('SELECT status FROM man_technicians WHERE name = ?', [nome]),
  ).not.toEqual({ status: 'available' });

  // O técnico da manutenção não exclui: nem botão, nem servidor.
  const tecnico = await browser.newPage();
  await entrar(tecnico, 'manTecnico');
  await tecnico.goto('/app/manutencao/tecnicos');
  const linhaDoTecnico = tecnico.locator('tbody tr').filter({ hasText: nome });
  await expect(linhaDoTecnico.getByRole('button', { name: `Editar o técnico ${nome}` })).toBeVisible();
  await expect(linhaDoTecnico.getByRole('button', { name: `Excluir o técnico ${nome}` })).toHaveCount(0);
  const id = (await linha<{ id: number }>('SELECT id FROM man_technicians WHERE name = ?', [nome]))!.id;
  expect((await chamarApi(tecnico, 'DELETE', `/manutencao/tecnicos/${id}`)).status).toBe(403);
  await tecnico.close();

  page.once('dialog', (d) => {
    expect(d.message()).toBe(`Excluir o técnico '${nome}'?`);
    void d.accept();
  });
  await linhaNova.getByRole('button', { name: `Excluir o técnico ${nome}` }).click();
  await expect(aviso(page, 'Técnico removido.')).toBeVisible();
  await expect(linhaNova).toHaveCount(0);
  vigia.conferir();
});
