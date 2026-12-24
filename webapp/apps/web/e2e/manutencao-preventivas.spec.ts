/**
 * Manutenção (parte b) — preventivas, calibração e ANVISA com o mesmo gesto
 * da pessoa (docs/porte-manutencao.md §18): digitar o plano, editar, abrir o
 * histórico, gerar a OS com o toque duplo e com a aba velha (XM103), excluir,
 * o destaque do link da rotina (DM101), o "Criar plano" do relatório ANVISA
 * (DM111); a calibração com certificado enviado (PDF baixa, imagem abre na
 * janela, sem sessão é recusado — DM105), o filtro no endereço com voltar, o
 * "Executar calibração" e o CSV/Imprimir.
 */
import { expect, test, type Page } from '@playwright/test';
import { MAN, diaDaqui, idDoEquipamento, idDoPlano } from './apoio/manutencao';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { FOTO_PNG, aviso, comBanco, linha } from './apoio/telasManutencao';

const E = MAN.equipamentos;
const P = MAN.planos;

/** 'AAAA-MM-DD' → 'DD/MM/AAAA' (o formato das telas). */
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** PDF mínimo válido (a API confere o tipo real do arquivo). */
const CERTIFICADO_PDF = {
  name: 'certificado-e2e.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
      '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
  ),
};

function menu(page: Page) {
  return page.getByRole('complementary', { name: 'Menu: Manutenção' });
}

async function contarOs(titulo: string): Promise<number> {
  const r = await linha<{ n: number }>('SELECT COUNT(*) AS n FROM man_service_orders WHERE title = ?', [
    titulo,
  ]);
  return Number(r?.n ?? 0);
}

test('MA210-MA216: novo plano digitado, editar, histórico, excluir e o destaque do link da rotina', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao');
  await menu(page).getByRole('link', { name: 'Manutenção', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/preventivas$/);
  await expect(page.getByRole('heading', { name: 'Manutenção Preventiva', level: 1 })).toBeVisible();

  // O plano atrasado em destaque de perigo, com "(Atrasada)" junto da data.
  const atrasado = page.locator('tbody tr').filter({ hasText: P.atrasado });
  await expect(atrasado).toHaveClass(/table-danger/);
  await expect(atrasado.locator('td[data-rotulo="Próxima Data"]')).toHaveText(
    `${br(diaDaqui(-10))} (Atrasada)`,
  );

  // Novo Plano: o título digitado letra a letra; sem a data o navegador não envia.
  const titulo = unico('Plano digitado');
  await page.getByRole('button', { name: 'Novo Plano' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo Plano de Manutenção' });
  await janela.getByLabel('Título').pressSequentially(titulo);
  await janela.getByLabel('Equipamento').selectOption({ label: `GER-01 - ${E.gerador}` });
  await janela.getByLabel('Frequência').selectOption({ label: 'Trimestral' });
  await janela.getByLabel('Descrição').fill('Trocar o óleo e conferir as correias.');
  await janela.getByRole('button', { name: 'Criar Plano' }).click();
  await expect(janela).toBeVisible();
  expect(await janela.getByLabel('Próxima Data').evaluate((c: HTMLInputElement) => c.validity.valid)).toBe(
    false,
  );
  await janela.getByLabel('Próxima Data').fill('2031-05-31');
  await janela.getByRole('button', { name: 'Criar Plano' }).click();
  await expect(aviso(page, 'Plano de manutenção criado!')).toBeVisible();
  await expect(janela).toBeHidden();
  const novo = page.locator('tbody tr').filter({ hasText: titulo });
  await expect(novo.locator('td[data-rotulo="Frequência"]')).toHaveText('Trimestral');
  await expect(novo.locator('td[data-rotulo="Próxima Data"]')).toHaveText('31/05/2031');
  expect(
    await linha<{ frequency: string; equipment_id: number }>(
      'SELECT frequency, equipment_id FROM man_maintenance_plans WHERE title = ?',
      [titulo],
    ),
  ).toEqual({ frequency: 'quarterly', equipment_id: await comBanco((p) => idDoEquipamento(p, E.gerador)) });

  // Editar: a janela "Editar: <título>" com a situação; volta Inativo.
  await novo.getByRole('button', { name: `Editar o plano ${titulo}` }).click();
  const edicao = page.getByRole('dialog', { name: `Editar: ${titulo}` });
  await expect(edicao.getByLabel('Título')).toHaveValue(titulo);
  await edicao.getByLabel('Status').selectOption({ label: 'Inativo' });
  await edicao.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Plano atualizado!')).toBeVisible();
  await expect(novo.locator('td[data-rotulo="Status"]')).toHaveText('Inativo');

  // Histórico do plano (as OS preventivas do equipamento), buscado ao abrir; Esc fecha.
  const botaoHistorico = atrasado.getByRole('button', { name: `Histórico do plano ${P.atrasado}` });
  await botaoHistorico.click();
  const historico = page.getByRole('dialog', { name: `Histórico: ${P.atrasado}` });
  await expect(historico.getByRole('cell', { name: 'OS-E2E-0004' })).toBeVisible();
  await expect(historico.getByText(MAN.os.preventiva)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(historico).toBeHidden();
  await expect(botaoHistorico).toBeFocused();

  // Excluir: a confirmação do PHP; cancelar não apaga, aceitar apaga.
  const excluir = page.locator('tbody tr').filter({ hasText: P.excluir });
  page.once('dialog', (d) => {
    expect(d.message()).toBe('Excluir este plano?');
    void d.dismiss();
  });
  await excluir.getByRole('button', { name: `Excluir o plano ${P.excluir}` }).click();
  await expect(excluir).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await excluir.getByRole('button', { name: `Excluir o plano ${P.excluir}` }).click();
  await expect(aviso(page, 'Plano removido.')).toBeVisible();
  await expect(excluir).toHaveCount(0);

  // O link do aviso da rotina (DM101): ?plano=N destaca a linha.
  const id = await comBanco((p) => idDoPlano(p, P.futuro));
  await page.goto(`/app/manutencao/preventivas?plano=${id}`);
  const destacada = page.locator('tbody tr[aria-current="true"]');
  await expect(destacada).toHaveCount(1);
  await expect(destacada).toContainText(P.futuro);
  await expect(destacada).toHaveClass(/man-linha-destacada/);
  vigia.conferir();
});

test('MA213/XM103: o toque duplo em "Gerar OS" abre uma OS só; a aba velha é recusada com aviso', async ({
  page,
  context,
}) => {
  const vigia = vigiar(context);
  const tituloOs = `Manutenção: ${P.corrida}`;
  const antes = await contarOs(tituloOs);
  await entrar(page, 'manTecnico');
  await page.goto('/app/manutencao/preventivas');
  const velha = await context.newPage();
  await velha.goto('/app/manutencao/preventivas');
  const linhaVelha = velha.locator('tbody tr').filter({ hasText: P.corrida });
  await expect(linhaVelha.locator('td[data-rotulo="Próxima Data"]')).toHaveText(br(diaDaqui(5)));

  const plano = page.locator('tbody tr').filter({ hasText: P.corrida });
  page.on('dialog', (d) => {
    expect(d.message()).toBe(`Gerar OS preventiva para '${P.corrida}'?`);
    void d.accept();
  });
  await plano.getByRole('button', { name: `Gerar OS do plano ${P.corrida}` }).dblclick();
  await expect(aviso(page, /OS \S+ criada! Próxima manutenção: \d{4}-\d{2}-\d{2}/)).toBeVisible();
  const proxima = await linha<{ d: string }>(
    "SELECT DATE_FORMAT(next_date, '%Y-%m-%d') AS d FROM man_maintenance_plans WHERE title = ?",
    [P.corrida],
  );
  // Como o PHP (maintenance.php:120), a data vai no formato do banco.
  await expect(aviso(page, `Próxima manutenção: ${proxima!.d}`)).toBeVisible();
  await expect(plano.locator('td[data-rotulo="Próxima Data"]')).toHaveText(br(proxima!.d));
  expect(await contarOs(tituloOs)).toBe(antes + 1);

  // A outra aba ainda mostra a data antiga: o pedido leva essa data e é recusado.
  await expect(linhaVelha.locator('td[data-rotulo="Próxima Data"]')).toHaveText(br(diaDaqui(5)));
  velha.once('dialog', (d) => void d.accept());
  await linhaVelha.getByRole('button', { name: `Gerar OS do plano ${P.corrida}` }).click();
  await expect(aviso(velha, /acabou de ser executado ou alterado por outra pessoa/)).toBeVisible();
  // A lista se atualiza com a data nova; nenhuma OS a mais.
  await expect(linhaVelha.locator('td[data-rotulo="Próxima Data"]')).toHaveText(br(proxima!.d));
  expect(await contarOs(tituloOs)).toBe(antes + 1);

  // O técnico não exclui (maintenance.delete): nem o botão, nem o servidor.
  await expect(plano.getByRole('button', { name: /^Excluir o plano/ })).toHaveCount(0);
  const id = await comBanco((p) => idDoPlano(p, P.corrida));
  expect((await chamarApi(page, 'DELETE', `/manutencao/preventivas/${id}`)).status).toBe(403);
  await velha.close();
  // A aba velha é recusada de propósito (409), e o navegador registra a resposta.
  vigia.permitir(/status of 409/);
  vigia.conferir();
});

test('DM111: o "Criar plano" do relatório ANVISA abre o Novo Plano com o equipamento escolhido', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao/anvisa');
  await expect(page.getByRole('heading', { name: 'Relatório ANVISA', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Calibrações Vencidas/ })).toBeVisible();
  const vencidas = page.locator('table').filter({ hasText: 'Dias Atraso' }).first();
  await expect(vencidas.getByRole('link', { name: E.monitor })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Manutenções Preventivas Atrasadas/ })).toBeVisible();
  await expect(page.getByText(P.atrasado)).toBeVisible();

  await page.getByRole('link', { name: `Criar plano para ${E.semCodigo}` }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/preventivas$/);
  const janela = page.getByRole('dialog', { name: 'Novo Plano de Manutenção' });
  await expect(janela.getByLabel('Equipamento')).toHaveValue(
    String(await comBanco((p) => idDoEquipamento(p, E.semCodigo))),
  );
  const titulo = unico('Plano pela ANVISA');
  await janela.getByLabel('Título').fill(titulo);
  await janela.getByLabel('Próxima Data').fill(diaDaqui(60));
  await janela.getByRole('button', { name: 'Criar Plano' }).click();
  await expect(aviso(page, 'Plano de manutenção criado!')).toBeVisible();

  // Voltar ao relatório: o equipamento saiu de "sem plano".
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/manutencao\/anvisa$/);
  await expect(page.getByRole('link', { name: `Criar plano para ${E.semCodigo}` })).toHaveCount(0);
  vigia.conferir();
});

test('MA226-MA234: calibração com certificado (PDF baixa, imagem abre), filtro e voltar, executar, CSV', async ({
  page,
  context,
  browser,
}) => {
  const vigia = vigiar(context);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao');
  await menu(page).getByRole('link', { name: 'Calibração' }).click();
  await expect(page.getByRole('heading', { name: 'Calibração de Equipamentos', level: 1 })).toBeVisible();
  const monitor = page.locator('tbody tr').filter({ hasText: E.monitor });
  await expect(monitor.locator('td[data-rotulo="Situação"]')).toHaveText('Vencida');

  // O filtro mora no endereço; voltar desfaz.
  await page.getByLabel('Situação').selectOption({ label: 'Vencidas' });
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(/status=overdue/);
  await expect
    .poll(async () => [...new Set(await page.locator('td[data-rotulo="Situação"]').allInnerTexts())])
    .toEqual(['Vencida']);
  await page.goBack();
  await expect(page).not.toHaveURL(/status=/);
  await expect(page.getByLabel('Situação')).toHaveValue('all');

  // Nova calibração com o certificado em PDF.
  const orgao = unico('Laboratório');
  await page.getByRole('button', { name: 'Nova calibração' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Calibração' });
  await janela.getByLabel('Equipamento').selectOption({ label: `${E.gerador} (GER-01)` });
  await janela.getByLabel('Data da calibração').fill(diaDaqui(-1));
  await janela.getByLabel('Próxima calibração').fill(diaDaqui(364));
  await janela.getByLabel('Órgão/Empresa').fill(orgao);
  await janela.getByLabel('Resultado').selectOption({ label: 'Conforme' });
  await janela.getByLabel('Custo (R$)').fill('480.50');
  await janela.getByLabel('Certificado (PDF/JPG/PNG, máx 5MB)').setInputFiles(CERTIFICADO_PDF);
  await janela.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Calibração registrada!')).toBeVisible();
  const gerador = page.locator('tbody tr').filter({ hasText: orgao });
  await expect(gerador.locator('td[data-rotulo="Situação"]')).toHaveText('Em dia');

  // "Ver" o PDF baixa com a sessão (nada na pasta pública).
  const [baixado] = await Promise.all([
    page.waitForEvent('download'),
    gerador.getByRole('button', { name: `Ver o certificado da calibração de ${E.gerador}` }).click(),
  ]);
  expect(baixado.suggestedFilename()).toMatch(/\.pdf$/);
  const id = (await linha<{ id: number }>(
    'SELECT id FROM man_equipment_calibrations WHERE responsible_body = ?',
    [orgao],
  ))!.id;
  const semSessao = await browser.newContext();
  const recusa = await semSessao.request.get(`/app/api/manutencao/calibracoes/${id}/certificado`);
  expect(recusa.status()).toBe(401);
  await semSessao.close();

  // Editar trocando por uma imagem: "Ver" abre na janela.
  await gerador.getByRole('button', { name: `Editar a calibração de ${E.gerador}` }).click();
  const edicao = page.getByRole('dialog', { name: `Editar calibração — ${E.gerador}` });
  await expect(edicao.getByRole('button', { name: 'ver certificado' })).toBeVisible();
  await edicao.getByLabel('Substituir certificado (opcional)').setInputFiles(FOTO_PNG);
  await edicao.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Calibração atualizada!')).toBeVisible();
  await gerador.getByRole('button', { name: `Ver o certificado da calibração de ${E.gerador}` }).click();
  const imagem = page.getByRole('dialog', { name: `Certificado — ${E.gerador}` });
  await expect(imagem.getByRole('img', { name: `Certificado de calibração de ${E.gerador}` })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(imagem).toBeHidden();

  // Histórico do equipamento.
  await gerador.getByRole('button', { name: `Histórico de calibrações de ${E.gerador}` }).click();
  const historico = page.getByRole('dialog', { name: `Histórico: ${E.gerador}` });
  await expect(historico.getByText('R$ 480,50')).toBeVisible();
  await page.keyboard.press('Escape');

  // Executar calibração: o equipamento fixo e a data de hoje.
  const bomba = page.locator('tbody tr').filter({ hasText: E.bomba });
  await bomba.getByRole('link', { name: `Executar calibração de ${E.bomba}` }).click();
  await expect(
    page.getByRole('heading', { name: `Executar calibração: ${E.bomba}`, level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel('Equipamento')).toHaveValue(`${E.bomba} (BIN-07)`);
  await expect(page.getByLabel('Data da calibração')).toHaveValue(diaDaqui(0));
  await page.getByLabel('Próxima calibração').fill(diaDaqui(365));
  await page.getByRole('button', { name: 'Registrar calibração' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/calibracao$/);
  await expect(aviso(page, 'Calibração registrada!')).toBeVisible();

  // CSV e Imprimir/PDF (export.view).
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV' }).click(),
  ]);
  expect(csv.suggestedFilename()).toMatch(/^calibracoes_\d{8}_\d{6}\.csv$/);
  const texto = Buffer.concat((await (await csv.createReadStream()).toArray()) as Buffer[]).toString('utf8');
  expect(texto).toContain(orgao);
  const [impressao] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: 'Imprimir/PDF' }).click(),
  ]);
  await impressao.waitForLoadState();
  await expect(impressao.getByText(orgao)).toBeVisible();
  await impressao.close();

  // Equipamento que não existe na unidade: volta à lista com o aviso do PHP.
  await page.goto('/app/manutencao/calibracao/executar?equipamento=999999');
  await expect(page).toHaveURL(/\/app\/manutencao\/calibracao$/);
  await expect(aviso(page, 'Equipamento inválido.')).toBeVisible();
  vigia.permitir(/status of 404/);
  vigia.conferir();
});
