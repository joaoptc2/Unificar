/**
 * Manutenção (parte a) — ordens de serviço, com o mesmo gesto da pessoa
 * (docs/porte-manutencao.md §7.4; roteiro MAN-07 a MAN-10, MAN-22 e MAN-23):
 * filtrar, abrir a Nova OS com foto, o duplo clique em "Criar OS", trocar o
 * status na lista, editar, usar peça e esbarrar no estoque, a data com ano
 * errado, o link anônimo aberto sem sessão (no app e no PHP), exportar e
 * imprimir, a foto aberta só com login (DM4), a OS de equipamento em
 * manutenção editada sem perder o vínculo (PDM1), a exclusão que devolve as
 * peças (DM5) e quem só lê (XM22).
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { MAN, idDaOs, idDoEquipamento, idDoUsuario } from './apoio/manutencao';
import { CONTAS } from './apoio/contas';
import { EXTERNO } from './apoio/externo';
import { PHP } from './apoio/php';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { RAIZ_PUBLICA_E2E, UPLOADS_E2E } from './apoio/uploads';
import {
  FOTO_FALSA,
  FOTO_PNG,
  abrirModulo,
  aviso,
  avisoDaAcao,
  comBanco,
  linha,
} from './apoio/telasManutencao';

const O = MAN.os;

/** A data de daqui a `dias` dias ('AAAA-MM-DD', no fuso de São Paulo). */
function daqui(dias: number): string {
  const d = new Date(Date.now() + dias * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
}

/** As linhas da lista de OS com o título. */
function linhaDaOs(page: Page, titulo: string) {
  return page.locator('tbody tr').filter({ hasText: titulo });
}

async function contarOs(titulo: string): Promise<number> {
  const r = await linha<{ n: number }>('SELECT COUNT(*) AS n FROM man_service_orders WHERE title = ?', [
    titulo,
  ]);
  return Number(r?.n ?? 0);
}

test('MAN-07: filtra a lista e abre a Nova OS; o duplo clique em "Criar OS" grava uma só', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await abrirModulo(page);
  await page
    .getByRole('complementary', { name: 'Menu: Manutenção' })
    .getByRole('link', { name: 'Ordens de Serviço' })
    .click();
  await expect(page.getByRole('heading', { name: 'Ordens de Serviço', level: 1 })).toBeVisible();
  for (const c of ['OS', 'Título', 'Tipo', 'Prioridade', 'Status', 'Responsável', 'Data', 'Ações'])
    await expect(page.getByRole('columnheader', { name: c, exact: true })).toBeVisible();

  await page.getByLabel('Status', { exact: true }).selectOption({ label: 'Concluída' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/status=completed/);
  await expect(linhaDaOs(page, O.dia31)).toHaveCount(1);
  await expect(linhaDaOs(page, O.emAndamento)).toHaveCount(0);
  await page.getByLabel('Tipo', { exact: true }).selectOption({ label: 'Preventiva' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(linhaDaOs(page, O.preventiva)).toHaveCount(1);
  await expect(linhaDaOs(page, O.dia31)).toHaveCount(0);

  await page.getByRole('link', { name: 'Limpar filtros' }).click();
  // A pessoa vê a lista sem filtros antes de digitar (o formulário de filtros
  // é refeito a cada endereço novo, para o voltar trazer os valores dele).
  await expect(page).toHaveURL(/\/app\/manutencao\/os$/);
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Tipo', { exact: true })).toHaveValue('');
  await page.getByRole('textbox', { name: 'Buscar', exact: true }).fill('aberto em 31');
  await page.getByRole('textbox', { name: 'Buscar', exact: true }).press('Enter');
  await expect(page).toHaveURL(/busca=aberto/);
  await expect(linhaDaOs(page, O.dia31)).toHaveCount(1);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('link', { name: 'Limpar filtros' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/os$/);

  const titulo = unico('Troca de lâmpada (teste)');
  await page.getByRole('button', { name: 'Nova OS' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  await janela.getByLabel('Título', { exact: true }).pressSequentially(titulo);
  await janela.getByLabel('Prioridade', { exact: true }).selectOption({ label: 'Média' });
  await janela.getByLabel('Equipamento (opcional)', { exact: true }).selectOption({ label: 'Nenhum' });
  await janela.getByLabel('Responsável', { exact: true }).selectOption({ label: CONTAS.manTecnico.nome });
  await janela.getByLabel('Data Prevista', { exact: true }).fill(daqui(3));
  await janela.getByLabel('Descrição', { exact: true }).fill('Lâmpada queimada no corredor (fictício).');
  await janela.getByLabel('Foto', { exact: true }).setInputFiles(FOTO_PNG);
  // Duplo clique: o segundo pedido nem sai.
  await janela.getByRole('button', { name: 'Criar OS' }).dblclick();
  await expect(aviso(page, /OS OS-\S+ criada com sucesso!/)).toBeVisible();
  await expect(janela).toBeHidden();
  expect(await contarOs(titulo)).toBe(1);
  const primeira = page.locator('tbody tr').first();
  await expect(primeira).toContainText(titulo);
  await expect(primeira.getByRole('combobox')).toHaveValue('open');

  // A foto foi para a raiz PRIVADA (DM4), nunca para o uploads/ público.
  const gravada = await linha<{ id: number; photo_path: string | null }>(
    'SELECT id, photo_path FROM man_service_orders WHERE title = ?',
    [titulo],
  );
  expect(gravada?.photo_path).toMatch(/^os_photos\/.+\.png$/);
  // A rota da foto (MA67) a lê da raiz privada; vale também no ensaio do VPS.
  const foto = await page.request.get(`/app/api/manutencao/os/${gravada!.id}/foto`);
  expect(foto.status()).toBe(200);
  expect(foto.headers()['content-type']).toMatch(/^image\/png/);
  // O disco só se confere aqui: no ensaio (E2E_URL), as raízes são as do VPS.
  if (!EXTERNO) {
    expect(existsSync(join(RAIZ_PUBLICA_E2E, 'storage', 'uploads', 'manutencao', gravada!.photo_path!))).toBe(
      true,
    );
    const publica = join(UPLOADS_E2E, 'manutencao', 'os_photos');
    expect(existsSync(publica) ? readdirSync(publica) : []).toEqual([]);
  }
  vigia.conferir();
});

test('MAN-08: troca o status na própria lista (Em Andamento, depois Concluída)', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  const titulo = unico('Status pela lista');
  const criada = await chamarApi(page, 'POST', '/manutencao/os', {
    titulo,
    tipo: 'corrective',
    prioridade: 'low',
  });
  expect(criada.status).toBeLessThan(300);
  await page.goto(`/app/manutencao/os?busca=${encodeURIComponent(titulo)}`);
  const status = linhaDaOs(page, titulo).getByRole('combobox');
  await expect(status).toHaveValue('open');
  // Escolher não grava (web2-04): o "Aplicar" ao lado grava, e o resultado
  // aparece na linha (web2-02).
  await status.selectOption({ label: 'Em Andamento' });
  await linhaDaOs(page, titulo)
    .getByRole('button', { name: /^Aplicar/ })
    .click();
  await expect(avisoDaAcao(linhaDaOs(page, titulo), 'Status atualizado!')).toBeVisible();
  await status.selectOption({ label: 'Concluída' });
  await linhaDaOs(page, titulo)
    .getByRole('button', { name: /^Aplicar/ })
    .click();
  await expect(avisoDaAcao(linhaDaOs(page, titulo), 'Status atualizado!')).toBeVisible();
  await expect(linhaDaOs(page, titulo).getByRole('button', { name: /^Aplicar/ })).toHaveCount(0);
  await expect(status).toHaveValue('completed');
  const gravada = await linha<{ status: string; completed_at: string | null }>(
    'SELECT status, completed_at FROM man_service_orders WHERE title = ?',
    [titulo],
  );
  expect(gravada?.status).toBe('completed');
  expect(gravada?.completed_at).not.toBeNull();
  // Reabrir a tela mostra o gravado.
  await page.reload();
  await expect(linhaDaOs(page, titulo).getByRole('combobox')).toHaveValue('completed');
  vigia.conferir();
});

test('MAN-09: edita a OS, usa uma peça e esbarra no estoque insuficiente', async ({ page }) => {
  const vigia = vigiar(page);
  // A recusa do estoque insuficiente responde 409 (o navegador registra o pedido recusado).
  vigia.permitir(/status of 409/);
  const id = await comBanco((pool) => idDaOs(pool, O.emAndamento));
  await entrar(page, 'manTecnico');
  await page.goto('/app/manutencao/os');
  await linhaDaOs(page, O.emAndamento)
    .getByRole('link', { name: /Abrir a OS/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/manutencao/os/${id}$`));
  await expect(page.getByRole('heading', { name: /Editar OS: OS-E2E-0001/ })).toBeVisible();

  await page.getByLabel('Solução', { exact: true }).fill('Filtro trocado (fictício).');
  await page.getByLabel('Horas de Trabalho', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Salvar Alterações' }).click();
  await expect(aviso(page, 'OS atualizada!')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/manutencao\/os$/);

  // Reabrir: o que foi gravado volta no formulário.
  await page.goBack();
  await expect(page.getByLabel('Solução', { exact: true })).toHaveValue('Filtro trocado (fictício).');
  await expect(page.getByLabel('Horas de Trabalho', { exact: true })).toHaveValue('2');

  const pecas = page.locator('.card').filter({ hasText: 'Peças Utilizadas' });
  await pecas
    .getByLabel('Peça', { exact: true })
    .selectOption({ label: 'FLT-01 - Filtro de ar G4 (est: 12)' });
  await pecas.getByLabel('Quantidade', { exact: true }).fill('2');
  await pecas.getByRole('button', { name: 'Adicionar Peça' }).click();
  await expect(avisoDaAcao(pecas, 'Peça adicionada.')).toBeVisible();
  await expect(pecas.locator('tbody tr').filter({ hasText: 'Filtro de ar G4' })).toHaveCount(1);

  await pecas.getByLabel('Peça', { exact: true }).selectOption({ label: 'FUS-10 - Fusível 10A (est: 3)' });
  await pecas.getByLabel('Quantidade', { exact: true }).fill('5');
  await pecas.getByRole('button', { name: 'Adicionar Peça' }).click();
  await expect(avisoDaAcao(pecas, 'Estoque insuficiente para esta peça.')).toBeVisible();
  await expect(pecas.locator('tbody tr').filter({ hasText: 'Fusível 10A' })).toHaveCount(0);

  const saldo = await linha<{ filtro: number; fusivel: number }>(
    "SELECT SUM(CASE WHEN code = 'FLT-01' THEN quantity END) AS filtro, SUM(CASE WHEN code = 'FUS-10' THEN quantity END) AS fusivel FROM man_parts",
    [],
  );
  expect(Number(saldo?.filtro)).toBe(10);
  expect(Number(saldo?.fusivel)).toBe(3);
  vigia.conferir();
});

test('MAN-10: data prevista com ano de 2 dígitos não grava (navegador e servidor)', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao/os?nova=1');
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  const titulo = unico('Data com ano errado');
  await janela.getByLabel('Título', { exact: true }).fill(titulo);
  const data = janela.getByLabel('Data Prevista', { exact: true });
  await expect(data).toHaveAttribute('min', '1900-01-01');
  await data.fill('0027-03-15');
  await janela.getByRole('button', { name: 'Criar OS' }).click();
  expect(await data.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  await expect(janela).toBeVisible();
  expect(await contarOs(titulo)).toBe(0);

  const recusa = await chamarApi(page, 'POST', '/manutencao/os', { titulo, dataPrevista: '0027-03-15' });
  expect(recusa.status).toBeGreaterThanOrEqual(400);
  expect(JSON.stringify(recusa.json)).toContain('Data agendada inválida.');
  expect(await contarOs(titulo)).toBe(0);
  await janela.getByRole('button', { name: 'Cancelar' }).click();
  await expect(janela).toBeHidden();
  vigia.conferir();
});

test('MAN-22: gera o link anônimo; numa janela sem sessão a OS abre no app e no PHP', async ({
  page,
  browser,
}) => {
  const vigia = vigiar(page);
  const id = await comBanco((pool) => idDaOs(pool, O.preventiva));
  await entrar(page, 'manGestor');
  await page.goto(`/app/manutencao/os/${id}`);
  const quadro = page.locator('.card').filter({ hasText: 'Link Anônimo' });
  await quadro.getByRole('button', { name: 'Gerar Link Anônimo' }).click();
  await expect(avisoDaAcao(quadro, /Link anônimo gerado! Token: [a-f0-9]+/)).toBeVisible();
  const link = (await quadro.locator('code').innerText()).trim();
  // O formato antigo (DM7): o mesmo endereço que o PHP imprimia.
  expect(link).toMatch(/\/index\.php\?m=manutencao&page=anonymous-os&token=[a-f0-9]+$/);
  const token = new URL(link).searchParams.get('token')!;

  const anonima = await browser.newContext();
  const semSessao = await anonima.newPage();
  const vigiaAnon = vigiar(semSessao);
  await semSessao.goto(`/app/publico/manutencao/os?token=${token}`);
  await expect(semSessao.getByText('OS OS-E2E-0004')).toBeVisible();
  await expect(semSessao.getByText(O.preventiva)).toBeVisible();
  await expect(semSessao.getByText('Concluída', { exact: true }).first()).toBeVisible();
  await expect(semSessao.getByText(CONTAS.manTecnico.nome)).toHaveCount(0);
  vigiaAnon.conferir();
  // O mesmo token no PHP vivo (o endereço antigo, até a virada).
  await semSessao.goto(`${PHP}/index.php?m=manutencao&page=anonymous-os&token=${token}`);
  await expect(semSessao.getByText(O.preventiva)).toBeVisible();
  await anonima.close();
  vigia.conferir();
});

test('MAN-23: CSV baixa as OS; Imprimir abre a lista pronta; sem export.view os dois somem', async ({
  page,
  context,
  browser,
}) => {
  const vigia = vigiar(context);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao/os');
  const [baixado] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV' }).click(),
  ]);
  // O nome do PHP: ordens_servico_<AAAAMMDD>_<HHMMSS>.csv (do servidor).
  expect(baixado.suggestedFilename()).toMatch(/^ordens_servico_\d{8}_\d{6}\.csv$/);
  const conteudo = await (await baixado.createReadStream()).toArray();
  const texto = Buffer.concat(conteudo as Buffer[]).toString('utf8');
  expect(texto).toContain(O.emAndamento);
  expect(texto).toContain('OS-E2E-0001');

  const [impressao] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: 'Imprimir' }).click(),
  ]);
  await impressao.waitForLoadState();
  await expect(impressao.getByText(O.emAndamento)).toBeVisible();
  await expect(impressao.locator('.portal-sidebar, nav')).toHaveCount(0);
  await impressao.close();
  vigia.conferir();

  // A Limpeza tem export.view mas não service_orders.view (DM9): nem a tela nem o CSV.
  const limpeza = await browser.newPage();
  await entrar(limpeza, 'manLimpeza');
  await limpeza.goto('/app/manutencao/os');
  await expect(
    limpeza.getByText('Você não tem permissão para esta ação. Solicite ao administrador.'),
  ).toBeVisible();
  const csv = await limpeza.request.get('/app/api/manutencao/os/csv');
  expect(csv.status()).toBe(403);
});

test('DM4: a foto da OS só abre com login (na janela da tela, nunca pela pasta pública)', async ({
  page,
  browser,
  context,
}) => {
  const vigia = vigiar(context);
  await entrar(page, 'manGestor');
  const titulo = unico('OS com foto');
  await page.goto('/app/manutencao/os?nova=1');
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  await janela.getByLabel('Título', { exact: true }).fill(titulo);
  await janela.getByLabel('Foto', { exact: true }).setInputFiles(FOTO_PNG);
  await janela.getByRole('button', { name: 'Criar OS' }).click();
  await expect(aviso(page, /criada com sucesso/)).toBeVisible();
  const id = await comBanco((pool) => idDaOs(pool, titulo));

  await page.goto(`/app/manutencao/os/${id}`);
  await page.getByRole('button', { name: 'Abrir foto' }).click();
  const quadro = page.getByRole('dialog', { name: /Foto da OS/ });
  const imagem = quadro.getByRole('img', { name: /Foto da OS/ });
  await expect(imagem).toBeVisible();
  expect(await imagem.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(quadro).toBeHidden();
  expect(context.pages()).toHaveLength(1);
  const direto = await page.request.get(`/app/api/manutencao/os/${id}/foto`);
  expect(direto.status()).toBe(200);
  expect(direto.headers()['content-type']).toBe('image/png');

  const sem = await browser.newContext();
  const r = await sem.request.get(`/app/api/manutencao/os/${id}/foto`);
  expect(r.status()).toBe(401);
  await sem.close();

  // Arquivo que não é imagem: a OS grava, a foto é recusada com aviso.
  const outra = unico('OS com foto falsa');
  await page.goto('/app/manutencao/os?nova=1');
  await janela.getByLabel('Título', { exact: true }).fill(outra);
  await janela.getByLabel('Foto', { exact: true }).setInputFiles(FOTO_FALSA);
  await janela.getByRole('button', { name: 'Criar OS' }).click();
  await expect(aviso(page, /criada com sucesso/)).toBeVisible();
  await expect(
    aviso(page, 'A foto não foi aceita (tipo ou tamanho) e a OS foi gravada sem ela.'),
  ).toBeVisible();
  const semFoto = await linha<{ photo_path: string | null }>(
    'SELECT photo_path FROM man_service_orders WHERE title = ?',
    [outra],
  );
  expect(semFoto?.photo_path).toBeNull();
  vigia.conferir();
});

test('PDM1: OS de equipamento em manutenção editada não perde o equipamento nem o responsável', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const [id, equipamento, tecnico] = await comBanco(async (pool) => [
    await idDaOs(pool, O.pdm1),
    await idDoEquipamento(pool, MAN.equipamentos.ventilador),
    await idDoUsuario(pool, CONTAS.manTecnico.usuario),
  ]);
  await entrar(page, 'manGestor');
  await page.goto(`/app/manutencao/os/${id}`);
  const seletor = page.getByLabel('Equipamento (opcional)', { exact: true });
  await expect(seletor).toHaveValue(String(equipamento));
  await expect(seletor.locator('option:checked')).toHaveText(/VEN-03 - .*\(não está ativo\)/);
  await expect(page.getByLabel('Responsável', { exact: true })).toHaveValue(String(tecnico));
  await page.getByLabel('Observação', { exact: true }).fill('Aguardando peça do fabricante (fictício).');
  await page.getByRole('button', { name: 'Salvar Alterações' }).click();
  await expect(aviso(page, 'OS atualizada!')).toBeVisible();
  const gravada = await linha<{ equipment_id: number; assigned_to: number; observation: string }>(
    'SELECT equipment_id, assigned_to, observation FROM man_service_orders WHERE id = ?',
    [id],
  );
  expect(gravada).toEqual({
    equipment_id: equipamento,
    assigned_to: tecnico,
    observation: 'Aguardando peça do fabricante (fictício).',
  });
  vigia.conferir();
});

test('DM5: excluir a OS devolve as peças ao estoque', async ({ page }) => {
  const vigia = vigiar(page);
  const id = await comBanco((pool) => idDaOs(pool, O.excluir));
  await entrar(page, 'manGestor');
  // A peça entra pela API (o mesmo pedido da tela) para não depender do MAN-09.
  const opcoes = await chamarApi(page, 'GET', `/manutencao/os/${id}`);
  const pecas = (opcoes.json as { opcoes: { pecas: { id: number; rotulo: string }[] } }).opcoes.pecas;
  const fusivel = pecas.find((p) => p.rotulo.startsWith('FUS-10'))!;
  const antes = await linha<{ q: number }>("SELECT quantity AS q FROM man_parts WHERE code = 'FUS-10'", []);
  const usada = await chamarApi(page, 'POST', `/manutencao/os/${id}/pecas`, {
    pecaId: fusivel.id,
    quantidade: 1,
  });
  expect(usada.status).toBeLessThan(300);
  expect(
    (await linha<{ q: number }>("SELECT quantity AS q FROM man_parts WHERE code = 'FUS-10'", []))?.q,
  ).toBe(Number(antes!.q) - 1);

  await page.goto(`/app/manutencao/os?busca=${encodeURIComponent(O.excluir)}`);
  page.once('dialog', (d) => void d.accept());
  await linhaDaOs(page, O.excluir)
    .getByRole('button', { name: /Excluir a OS/ })
    .click();
  await expect(aviso(page, 'OS excluída.')).toBeVisible();
  await expect(linhaDaOs(page, O.excluir)).toHaveCount(0);
  expect(
    (await linha<{ q: number }>("SELECT quantity AS q FROM man_parts WHERE code = 'FUS-10'", []))?.q,
  ).toBe(Number(antes!.q));
  vigia.conferir();
});

test('XM22: quem só lê vê a OS sem campos editáveis e o servidor recusa a edição', async ({ page }) => {
  const vigia = vigiar(page);
  const id = await comBanco((pool) => idDaOs(pool, O.rastreio));
  await entrar(page, 'manVisualizador');
  await page.goto('/app/manutencao/os');
  await expect(page.getByRole('button', { name: 'Nova OS' })).toHaveCount(0);
  await expect(linhaDaOs(page, O.rastreio).getByRole('combobox')).toHaveCount(0);
  await expect(linhaDaOs(page, O.rastreio).getByRole('button', { name: /Excluir/ })).toHaveCount(0);
  await page.goto(`/app/manutencao/os/${id}`);
  // Só leitura, mas com foco pelo Tab e rolagem pelo teclado (web2-05).
  await expect(page.getByLabel('Título', { exact: true })).not.toBeEditable();
  await expect(page.getByLabel('Título', { exact: true })).toHaveJSProperty('readOnly', true);
  await expect(page.getByRole('button', { name: 'Salvar Alterações' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Adicionar Peça' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Gerar Link Anônimo' })).toHaveCount(0);
  const r = await chamarApi(page, 'POST', `/manutencao/os/${id}/status`, { status: 'cancelled' });
  expect(r.status).toBe(403);
  vigia.conferir();
});
