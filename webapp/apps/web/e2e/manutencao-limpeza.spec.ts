/**
 * Manutenção (parte b) — limpeza e inspeções com o mesmo gesto da pessoa
 * (docs/porte-manutencao.md §18): o checklist com os itens colados, o setor
 * desativado que fica na edição (U7), registrar a execução marcando itens,
 * desenhando a assinatura e enviando a foto, abrir o detalhe, a assinatura e
 * a foto (só com sessão, DM105), a foto que não é foto (o registro fica, com
 * aviso), o CSV; a rota de inspeção, a inspeção com falha e foto, o detalhe,
 * e a exclusão da rota que pergunta de novo quando a contagem mudou (DM108) —
 * cada perfil só com o que pode.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { MAN, diaDaqui, idDaRota, idDoChecklist } from './apoio/manutencao';
import { CONTAS } from './apoio/contas';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { FOTO_FALSA, FOTO_PNG, aviso, colarTexto, comBanco, linha } from './apoio/telasManutencao';

const C = MAN.checklists;
const R = MAN.rotas;

/** Desenha um traço no quadro da assinatura com o mouse (o dedo segue o mesmo caminho). */
async function assinar(page: Page, quadro: Locator): Promise<void> {
  const caixa = (await quadro.boundingBox())!;
  await page.mouse.move(caixa.x + 20, caixa.y + caixa.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(caixa.x + 20 + i * 25, caixa.y + caixa.height / 2 + (i % 2 ? -20 : 20));
  }
  await page.mouse.up();
}

test('MA246-MA252: checklist colado, setor desativado mantido, execução com itens, assinatura e foto', async ({
  page,
  context,
  browser,
}) => {
  const vigia = vigiar(context);
  await entrar(page, 'manLimpeza');
  await page.goto('/app/manutencao');
  await page
    .getByRole('complementary', { name: 'Menu: Manutenção' })
    .getByRole('link', { name: 'Limpeza' })
    .click();
  await expect(page).toHaveURL(/\/app\/manutencao\/limpeza$/);
  await expect(page.getByRole('heading', { name: 'Execuções de limpeza', level: 1 })).toBeVisible();

  // A execução gravada pelo PHP (só as marcas): o detalhe usa os itens de hoje (DM109).
  const antiga = page.locator('tbody tr').filter({ hasText: 'Pessoa Fictícia (e2e)' });
  await expect(antiga.locator('td[data-rotulo="Conformidade"]')).toHaveText('67%');
  await antiga.getByRole('button', { name: /^Detalhes da execução de/ }).click();
  const detalhe = page.getByRole('dialog', { name: /^Execução de limpeza — / });
  await expect(detalhe.getByText('Itens conforme o checklist de hoje.')).toBeVisible();
  await expect(detalhe.getByText(`Feito: ${MAN.itensUti[0]}`)).toBeAttached();
  await expect(detalhe.getByText(`Não feito: ${MAN.itensUti[1]}`)).toBeAttached();
  await page.keyboard.press('Escape');

  // Novo checklist com os itens colados (um por linha).
  await page.getByRole('link', { name: 'Checklists' }).click();
  await expect(page.getByRole('heading', { name: 'Checklists de Limpeza', level: 1 })).toBeVisible();
  const titulo = unico('Checklist colado');
  await page.getByRole('button', { name: 'Novo checklist' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo checklist' });
  await janela.getByLabel('Título').fill(titulo);
  await janela.getByLabel('Setor').selectOption({ label: 'Centro Cirúrgico' });
  await janela.getByLabel('Tipo').selectOption({ label: 'Terminal' });
  await colarTexto(
    context,
    page,
    janela.getByLabel('Itens do checklist'),
    'Desinfetar a mesa\n\nTrocar o lençol\nLimpar o foco cirúrgico\n',
  );
  await janela.getByRole('button', { name: 'Criar' }).click();
  await expect(aviso(page, 'Checklist criado!')).toBeVisible();
  const novo = page.locator('tbody tr').filter({ hasText: titulo });
  await expect(novo.locator('td[data-rotulo="Itens"]')).toHaveText('3');

  // U7: o checklist do setor desativado abre com o setor marcado "(inativo)" e salva sem perdê-lo.
  const inativo = page.locator('tbody tr').filter({ hasText: C.inativo });
  await inativo.getByRole('button', { name: `Editar o checklist ${C.inativo}` }).click();
  const edicao = page.getByRole('dialog', { name: `Editar: ${C.inativo}` });
  await expect(edicao.getByLabel('Setor').locator('option:checked')).toHaveText(
    `${MAN.setorInativo} (inativo)`,
  );
  await edicao.getByLabel('Instruções').fill('Usar luvas.');
  await edicao.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Checklist atualizado.')).toBeVisible();
  const setor = await linha<{ name: string }>(
    'SELECT s.name FROM man_cleaning_schedules c JOIN man_sectors s ON s.id = c.sector_id WHERE c.title = ?',
    [C.inativo],
  );
  expect(setor?.name).toBe(MAN.setorInativo);

  // Executar: marcar 2 de 3, desenhar a assinatura, enviar a foto.
  await novo.getByRole('link', { name: `Executar o checklist ${titulo}` }).click();
  await expect(page).toHaveURL(new RegExp(`/app/manutencao/limpeza/registrar\\?checklist=\\d+$`));
  await expect(page.getByLabel('Responsável pela execução')).toHaveValue(CONTAS.manLimpeza.nome);
  await page.getByLabel('Desinfetar a mesa').check();
  await page.getByLabel('Limpar o foco cirúrgico').check();
  await assinar(page, page.getByLabel('Quadro para desenhar a assinatura com o mouse ou o dedo'));
  await page.getByLabel('Foto (opcional)').setInputFiles(FOTO_PNG);
  await page.getByLabel('Observação', { exact: true }).fill('Sala liberada às 14h.');
  await page.getByRole('button', { name: 'Registrar execução' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/limpeza$/);
  await expect(aviso(page, 'Execução de limpeza registrada.')).toBeVisible();
  const registrada = page.locator('tbody tr').filter({ hasText: titulo });
  await expect(registrada.locator('td[data-rotulo="Conformidade"]')).toHaveText('67%');
  const gravada = await linha<{ pct: number; assinada: number; foto: number }>(
    `SELECT compliance_pct AS pct, signature_data LIKE 'data:image/png;base64,%' AS assinada,
       photo_path IS NOT NULL AS foto FROM man_cleaning_executions WHERE schedule_id = ?`,
    [await comBanco((p) => idDoChecklist(p, titulo))],
  );
  expect({
    pct: Number(gravada?.pct),
    assinada: Number(gravada?.assinada),
    foto: Number(gravada?.foto),
  }).toEqual({
    pct: 67,
    assinada: 1,
    foto: 1,
  });

  // A assinatura e a foto abrem em janelas, lidas com a sessão.
  await registrada.getByRole('button', { name: /^Assinatura da execução de/ }).click();
  const assinatura = page.getByRole('dialog', { name: `Assinatura — ${CONTAS.manLimpeza.nome}` });
  await expect(assinatura.getByRole('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await registrada.getByRole('button', { name: /^Foto da execução de/ }).click();
  const foto = page.getByRole('dialog', { name: /^Foto da limpeza de/ });
  await expect(foto.getByRole('img', { name: 'Foto da execução de limpeza' })).toBeVisible();
  await page.keyboard.press('Escape');

  // O detalhe da execução nova traz a cópia dos itens com as marcas.
  await registrada.getByRole('button', { name: /^Detalhes da execução de/ }).click();
  await expect(detalhe.getByText('Feito: Desinfetar a mesa')).toBeAttached();
  await expect(detalhe.getByText('Não feito: Trocar o lençol')).toBeAttached();
  await expect(detalhe.getByText('Itens conforme o checklist de hoje.')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Sem sessão, a foto não sai (DM105).
  const idExec = (await linha<{ id: number }>(
    'SELECT id FROM man_cleaning_executions WHERE observation = ? ORDER BY id DESC LIMIT 1',
    ['Sala liberada às 14h.'],
  ))!.id;
  const anonimo = await browser.newContext();
  expect((await anonimo.request.get(`/app/api/manutencao/limpeza/execucoes/${idExec}/foto`)).status()).toBe(
    401,
  );
  expect(
    (await anonimo.request.get(`/app/api/manutencao/limpeza/execucoes/${idExec}/assinatura`)).status(),
  ).toBe(401);
  await anonimo.close();

  // Uma foto que não é imagem: o registro fica e o aviso explica; sem desenho, sem assinatura.
  await page.goto(
    `/app/manutencao/limpeza/registrar?checklist=${await comBanco((p) => idDoChecklist(p, C.uti))}`,
  );
  await expect(page.locator('.alert-info').filter({ hasText: 'Usar EPI.' })).toBeVisible();
  await page.getByLabel(MAN.itensUti[0]).check();
  await page.getByLabel('Foto (opcional)').setInputFiles(FOTO_FALSA);
  await page.getByRole('button', { name: 'Registrar execução' }).click();
  await expect(aviso(page, 'Execução de limpeza registrada.')).toBeVisible();
  await expect(aviso(page, 'A foto não foi gravada (aceitos: JPG, PNG, WEBP; máx 5MB).')).toBeVisible();

  // Voltar e reabrir o formulário: em branco de novo.
  await page.goBack();
  await expect(page.getByLabel(MAN.itensUti[0])).not.toBeChecked();
  await page.goForward();

  // CSV das execuções (export.view).
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV' }).click(),
  ]);
  expect(csv.suggestedFilename()).toMatch(/^limpeza_\d{8}_\d{6}\.csv$/);
  const texto = Buffer.concat((await (await csv.createReadStream()).toArray()) as Buffer[]).toString('utf8');
  expect(texto).toContain(titulo);

  // O filtro de datas mora no endereço; o período vazio mostra a mensagem.
  await page.getByLabel('De', { exact: true }).fill(diaDaqui(-400));
  await page.getByLabel('Até', { exact: true }).fill(diaDaqui(-399));
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/de=\d{4}-\d{2}-\d{2}&ate=/);
  await expect(page.getByText('Nenhuma execução no período.')).toBeVisible();
  vigia.conferir();
});

test('MA253-MA257: inspeção com falha e foto; a rota com inspeções pergunta de novo se a contagem mudou', async ({
  page,
  browser,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manTecnico');
  await page.goto('/app/manutencao/inspecoes');
  await expect(page.getByRole('heading', { name: 'Inspeções', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Nova inspeção' }).click();
  await expect(page.getByRole('link', { name: R.inativa })).toHaveCount(0);
  await page.getByRole('link', { name: R.ronda }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/inspecoes\/executar\?rota=\d+$/);
  await expect(page.getByLabel('Executor')).toHaveValue(CONTAS.manTecnico.nome);

  // Os pontos são grupos com nome: "2. Corredor da UTI" → Falha, com observação.
  const corredor = page.getByRole('group', { name: `2. ${MAN.locaisRonda[1]}` });
  await corredor.getByLabel('Falha').check();
  await corredor.getByRole('textbox', { name: 'Observação do ponto 2' }).fill('Lâmpada queimada');
  await page
    .getByRole('group', { name: `3. ${MAN.locaisRonda[2]}` })
    .getByLabel('N/A')
    .check();
  await page.getByLabel('Foto (opcional)').setInputFiles(FOTO_PNG);
  await page.getByLabel('Observação geral').fill('Ronda das 22h.');
  await page.getByRole('button', { name: 'Registrar inspeção' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/inspecoes$/);
  await expect(aviso(page, 'Inspeção registrada com sucesso!')).toBeVisible();
  const nova = page.locator('tbody tr').filter({ hasText: R.ronda }).first();
  await expect(nova.locator('td[data-rotulo="% OK"]')).toContainText('(1/3)');
  await nova.getByRole('button', { name: /^Detalhes da inspeção de/ }).click();
  const detalhe = page.getByRole('dialog', { name: `Inspeção — ${R.ronda} — ` });
  await expect(detalhe.getByText('Lâmpada queimada')).toBeVisible();
  await expect(detalhe.getByRole('listitem').filter({ hasText: MAN.locaisRonda[1] })).toContainText('Falha');
  await page.keyboard.press('Escape');
  await nova.getByRole('button', { name: /^Foto da inspeção de/ }).click();
  await expect(page.getByRole('dialog', { name: /^Foto da inspeção de/ }).getByRole('img')).toBeVisible();
  await page.keyboard.press('Escape');

  // O técnico não exclui rotas: nem botão, nem servidor.
  await page.goto('/app/manutencao/inspecoes/rotas');
  const comInspecoes = page.locator('tbody tr').filter({ hasText: R.comInspecoes });
  await expect(comInspecoes.getByRole('button', { name: /^Excluir a rota/ })).toHaveCount(0);
  const idRota = await comBanco((p) => idDaRota(p, R.comInspecoes));
  expect(
    (await chamarApi(page, 'DELETE', `/manutencao/inspecoes/rotas/${idRota}`, { execucoesConfirmadas: 2 }))
      .status,
  ).toBe(403);

  // O gestor: nova rota com os locais um por linha; editar para inativa.
  const gestor = await browser.newPage();
  const vigiaGestor = vigiar(gestor);
  await entrar(gestor, 'manGestor');
  await gestor.goto('/app/manutencao/inspecoes/rotas');
  const titulo = unico('Ronda do bloco B');
  await gestor.getByRole('button', { name: 'Nova rota' }).click();
  const janela = gestor.getByRole('dialog', { name: 'Nova rota de inspeção' });
  await janela.getByLabel('Título').fill(titulo);
  await janela.getByLabel('Locais (um por linha)').fill('Escada\nElevador\n\nHall');
  await janela.getByRole('button', { name: 'Criar' }).click();
  await expect(aviso(gestor, 'Rota de inspeção criada!')).toBeVisible();
  const criada = gestor.locator('tbody tr').filter({ hasText: titulo });
  await expect(criada.locator('td[data-rotulo="Locais"]')).toHaveText('3');

  // DM108: a lista mostra 2 inspeções; chega uma terceira antes de confirmar.
  const daRota = gestor.locator('tbody tr').filter({ hasText: R.comInspecoes });
  await expect(daRota).toBeVisible();
  await comBanco((p) =>
    p.query(
      `INSERT INTO man_inspection_executions (hospital_id, route_id, executed_by_name, results, created_at)
       SELECT hospital_id, id, 'Pessoa Fictícia (e2e)', '[]', NOW() FROM man_inspection_routes WHERE id = ?`,
      [idRota],
    ),
  );
  const perguntas: string[] = [];
  gestor.on('dialog', (d) => {
    perguntas.push(d.message());
    void d.accept();
  });
  await daRota.getByRole('button', { name: `Excluir a rota ${R.comInspecoes}` }).click();
  await expect(aviso(gestor, 'Rota removida.')).toBeVisible();
  expect(perguntas).toEqual([
    'Excluir esta rota e as 2 inspeções registradas nela?',
    'Excluir esta rota e as 3 inspeções registradas nela?',
  ]);
  expect(
    await linha<{ n: number }>('SELECT COUNT(*) AS n FROM man_inspection_executions WHERE route_id = ?', [
      idRota,
    ]),
  ).toEqual({ n: 0 });
  await gestor.close();
  // A primeira exclusão é recusada de propósito (409: a contagem mudou), e o navegador registra a resposta.
  vigiaGestor.permitir(/status of 409/);
  vigiaGestor.conferir();
  vigia.conferir();
});
