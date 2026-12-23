/**
 * Manutenção (parte a) — o roteiro dos testadores reescrito para o app novo
 * (webapp/docs/roteiro-manutencao.md: os mesmos códigos MAN-04 a MAN-10 e
 * MAN-22 a MAN-27 de docs/roteiro-de-testes/manutencao.md, e os casos novos
 * da migração total MAN-28 a MAN-30), executado PASSO A PASSO no ambiente de
 * testes: as contas teste.manutencao (Gestor da manutenção), teste.qualidade,
 * Bruno e admin, e os equipamentos, chamados e peças fictícios do
 * `scripts/ambiente-testes.php`, num banco recém-zerado. Os casos rodam na
 * ordem do roteiro e mudam os dados como os testadores mudariam (o MAN-05
 * edita o equipamento do MAN-04, o MAN-08 muda a OS do MAN-07, o MAN-29 abre
 * a notificação que o MAN-28 gerou...). Só HTTP: nenhuma leitura direta do
 * banco, para o mesmo arquivo servir no VPS de testes.
 *
 * MAN-30 (a rotina disparada à mão) só roda com AMBIENTE_COMANDO_ROTINA: o
 * comando que a TI usa para disparar a tarefa `manutencao-rotina` naquela
 * máquina (no VPS, `systemctl start unificar-tarefa@manutencao-rotina`, com
 * o executor do Node). Sem ele, o caso fica de fora e o MAN-06 gera os
 * códigos pelo botão da lista, como a pessoa faria.
 *
 * Configuração: playwright.ambiente.config.ts (AMBIENTE_URL; AMBIENTE_SENHA,
 * padrão a senha de teste do ambiente, que só existe nele).
 */
import { execSync } from 'node:child_process';
import { devices, expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { chamarApi, semRolagemHorizontal, vigiar } from '../e2e/apoio/telas';

const SENHA = process.env.AMBIENTE_SENHA ?? 'Teste@2026';
type Conta = 'teste.manutencao' | 'teste.qualidade' | '000.000.002-72' | 'admin';

const DESFIBRILADOR = 'Desfibrilador de teste';
const LAMPADA = 'Troca de lâmpada (teste)';
const RECEPCAO = 'Recepção (teste)';
const RESPONSAVEL = 'Teste Manutenção (perfil fictício)';
const SEM_ACESSO = 'Você não tem acesso a este módulo. Solicite ao administrador.';

/** O que um caso deixa para o seguinte (a ordem do roteiro). */
const memoria: { codigoMonitor?: string; tokenLocal?: string } = {};

function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function daqui(n: number): string {
  const [a, m, d] = hoje().split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

async function entrar(page: Page, conta: Conta): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(conta);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
}

async function abrir(browser: Browser, conta: Conta, celular = false): Promise<Page> {
  const contexto = await browser.newContext(
    celular ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {},
  );
  const page = await contexto.newPage();
  await entrar(page, conta);
  return page;
}

const aviso = (page: Page, texto: string | RegExp): Locator =>
  page.locator('.portal-avisos .alert').filter({ hasText: texto });
const menu = (page: Page): Locator => page.getByRole('complementary', { name: 'Menu: Manutenção' });
const linhaCom = (page: Page, texto: string): Locator => page.locator('tbody tr').filter({ hasText: texto });

async function coluna(page: Page, rotulo: string): Promise<string[]> {
  return (await page.locator(`tbody td[data-rotulo="${rotulo}"]`).allInnerTexts()).map((t) => t.trim());
}

/** Abre a Manutenção pelo cartão do Início (o gesto do MAN-04, passo 1). */
async function abrirModuloPeloInicio(page: Page): Promise<void> {
  await page.goto('/app/');
  await page
    .getByRole('link', { name: /Manutenção/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/manutencao\/.+/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

test('MAN-04: Equipamentos — lista, filtros e cadastro', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await abrirModuloPeloInicio(page);
  await menu(page).getByRole('link', { name: 'Equipamentos' }).click();
  await expect(page.getByRole('heading', { name: 'Equipamentos', level: 1 })).toBeVisible();

  await page.getByLabel('Setor', { exact: true }).selectOption({ label: 'UTI' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect.poll(async () => [...new Set(await coluna(page, 'Setor'))]).toEqual(['UTI']);
  await page.getByLabel('Criticidade', { exact: true }).selectOption({ label: 'Crítica' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect.poll(async () => [...new Set(await coluna(page, 'Criticidade'))]).toEqual(['Crítica']);
  expect((await coluna(page, 'Nome')).join('|')).toContain('Bomba de infusão 07');

  await page.getByRole('link', { name: 'Limpar filtros' }).click();
  await page.getByRole('button', { name: 'Novo Equipamento' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo Equipamento' });
  await janela.getByLabel('Nome', { exact: true }).fill(DESFIBRILADOR);
  await janela.getByLabel('Fabricante', { exact: true }).fill('Fabricante inventado');
  await janela.getByLabel('Modelo', { exact: true }).fill('Modelo D');
  await janela.getByLabel('Data Aquisição', { exact: true }).fill('2026-01-31');
  await janela.getByLabel('Instalação', { exact: true }).fill('2026-02-28');
  await janela.getByLabel('Setor', { exact: true }).selectOption({ label: 'UTI' });
  await janela.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Monitor multiparamétrico' });
  await janela.getByLabel('Criticidade', { exact: true }).selectOption({ label: 'Alta' });
  await janela.getByRole('button', { name: 'Adicionar' }).click();
  await expect(
    aviso(page, /Equipamento adicionado! Código de identificação: \d{4} \d{4} \d{4}/),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: DESFIBRILADOR })).toBeVisible();
  await expect(page.getByText('31/01/2026', { exact: true })).toBeVisible();
  await expect(page.getByText('28/02/2026', { exact: true })).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MAN-05: datas do equipamento com ano errado não gravam', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/equipamentos');
  await linhaCom(page, DESFIBRILADOR)
    .getByRole('link', { name: `Editar ${DESFIBRILADOR}` })
    .click();
  await expect(page.getByRole('heading', { name: 'Editar Equipamento' })).toBeVisible();
  const aquisicao = page.getByLabel('Data Aquisição', { exact: true });
  await aquisicao.fill('0027-01-31');
  await page.getByRole('button', { name: 'Salvar' }).click();
  expect(await aquisicao.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  await aquisicao.fill('2026-01-31');
  const instalacao = page.getByLabel('Data de Instalação', { exact: true });
  await instalacao.fill('2101-12-31');
  await page.getByRole('button', { name: 'Salvar' }).click();
  expect(await instalacao.evaluate((el: HTMLInputElement) => el.validity.rangeOverflow)).toBe(true);
  await expect(page).toHaveURL(/\/editar$/);

  // "Se de algum jeito a data chegar ao sistema": a mensagem do servidor, nada gravado.
  const id = /equipamentos\/(\d+)\/editar/.exec(page.url())![1];
  const r = await chamarApi(page, 'GET', `/manutencao/equipamentos/${id}/formulario`);
  const { id: _id, ...campos } = (r.json as { equipamento: Record<string, unknown> }).equipamento;
  const recusa = await chamarApi(page, 'PUT', `/manutencao/equipamentos/${id}`, {
    ...campos,
    dataAquisicao: '0027-01-31',
  });
  expect(recusa.status).toBe(422);
  expect(JSON.stringify(recusa.json)).toContain(
    'Data de aquisição ou de instalação inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).',
  );

  await instalacao.fill('2026-02-28');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Equipamento atualizado!')).toBeVisible();
  await expect(page.getByText('31/01/2026', { exact: true })).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MAN-30: a rotina disparada à mão dá o código a quem não tem (TI)', async ({ browser }) => {
  const comando = process.env.AMBIENTE_COMANDO_ROTINA;
  test.skip(!comando, 'sem AMBIENTE_COMANDO_ROTINA: o MAN-06 gera os códigos pelo botão');
  const page = await abrir(browser, 'teste.manutencao');
  await page.goto('/app/manutencao/equipamentos');
  await expect(page.getByText(/Ainda faltam \d+ equipamento\(s\) sem código/)).toBeVisible();
  const saida = execSync(comando!, { encoding: 'utf8' });
  // O registro e a saída da rotina: só contagens (nenhum nome de equipamento).
  expect(saida).toMatch(/Códigos de identificação atribuídos: \d+\./);
  expect(saida).not.toMatch(/Monitor|Bomba|Gerador|Ar-condicionado/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Equipamentos', level: 1 })).toBeVisible();
  await expect(page.getByText(/equipamento\(s\) sem código de identificação/)).toHaveCount(0);
  await page.context().close();
});

test('MAN-06: etiquetas dos selecionados e busca por código', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page.context());
  await page.goto('/app/manutencao/equipamentos');
  await expect(page.getByRole('heading', { name: 'Equipamentos', level: 1 })).toBeVisible();
  // DM6: os equipamentos do ambiente nascem sem código; a rotina ou o botão dão.
  const gerar = page.getByRole('button', { name: 'Gerar códigos agora' });
  if (await gerar.isVisible()) {
    await gerar.click();
    await expect(aviso(page, /Códigos de identificação atribuídos: \d+\./)).toBeVisible();
    await expect(gerar).toHaveCount(0);
  }
  await page.getByLabel('Selecionar Monitor multiparamétrico leito 1').check();
  await page.getByLabel('Selecionar Bomba de infusão 07').check();
  const botao = page.getByRole('button', { name: /Etiquetas dos selecionados/ });
  await expect(botao).toContainText('2');
  const [etiquetas] = await Promise.all([page.context().waitForEvent('page'), botao.click()]);
  await etiquetas.waitForLoadState();
  await expect(etiquetas).toHaveTitle('Etiquetas de equipamento (2)');
  await expect(etiquetas.getByText('2 etiqueta(s)')).toBeVisible();
  await expect(etiquetas.getByRole('button', { name: /Imprimir/ })).toBeVisible();
  await expect(etiquetas.locator('svg').first()).toBeVisible();
  await etiquetas.close();

  // O código de 12 dígitos na página do equipamento.
  await linhaCom(page, 'Monitor multiparamétrico leito 1')
    .getByRole('link', { name: 'Histórico de Monitor multiparamétrico leito 1' })
    .click();
  await expect(page.getByRole('heading', { name: 'Monitor multiparamétrico leito 1' })).toBeVisible();
  const codigo = (
    await page
      .locator('.font-monospace')
      .filter({ hasText: /^\d{4} \d{4} \d{4}$/ })
      .first()
      .innerText()
  ).replace(/\s/g, '');
  expect(codigo).toMatch(/^\d{12}$/);
  memoria.codigoMonitor = codigo;

  await menu(page).getByRole('link', { name: 'Buscar por código' }).click();
  const campo = page.getByLabel('Código de identificação (12 dígitos)', { exact: true });
  await campo.fill(codigo);
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.getByRole('heading', { name: 'Monitor multiparamétrico leito 1' })).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MAN-07: Ordens de serviço — lista, filtros e nova OS', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/equipamentos');
  await menu(page).getByRole('link', { name: 'Ordens de Serviço' }).click();
  await expect(page.getByRole('heading', { name: 'Ordens de Serviço', level: 1 })).toBeVisible();
  for (const c of ['OS', 'Título', 'Tipo', 'Prioridade', 'Status', 'Responsável', 'Data', 'Ações'])
    await expect(page.getByRole('columnheader', { name: c, exact: true })).toBeVisible();

  await page.getByLabel('Status', { exact: true }).selectOption({ label: 'Concluída' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/status=completed/);
  await expect
    .poll(
      async () =>
        new Set(
          await page
            .locator('tbody td[data-rotulo="Status"] select')
            .evaluateAll((s) => s.map((x) => (x as HTMLSelectElement).value)),
        ),
    )
    .toEqual(new Set(['completed']));
  await page.getByLabel('Tipo', { exact: true }).selectOption({ label: 'Preventiva' });
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect.poll(async () => [...new Set(await coluna(page, 'Tipo'))]).toEqual(['Preventiva']);

  await page.getByRole('link', { name: 'Limpar filtros' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/os$/);
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('');
  await page.getByRole('textbox', { name: 'Buscar', exact: true }).fill('aberto em 31');
  await page.getByRole('textbox', { name: 'Buscar', exact: true }).press('Enter');
  await expect(page).toHaveURL(/busca=aberto/);
  await expect
    .poll(async () => (await coluna(page, 'Título')).every((t) => t.includes('aberto em 31')))
    .toBe(true);
  expect((await coluna(page, 'Título')).length).toBeGreaterThan(0);

  await page.getByRole('link', { name: 'Limpar filtros' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/os$/);
  await page.getByRole('button', { name: 'Nova OS' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  await janela.getByLabel('Título', { exact: true }).fill(LAMPADA);
  await janela.getByLabel('Prioridade', { exact: true }).selectOption({ label: 'Média' });
  await janela.getByLabel('Equipamento (opcional)', { exact: true }).selectOption({ label: 'Nenhum' });
  await janela.getByLabel('Responsável', { exact: true }).selectOption({ label: RESPONSAVEL });
  await janela.getByLabel('Data Prevista', { exact: true }).fill(daqui(3));
  await janela.getByLabel('Descrição', { exact: true }).fill('Lâmpada queimada no corredor (fictício).');
  await janela.getByRole('button', { name: 'Criar OS' }).click();
  await expect(aviso(page, /OS OS-\S+ criada com sucesso!/)).toBeVisible();
  const primeira = page.locator('tbody tr').first();
  await expect(primeira).toContainText(LAMPADA);
  await expect(primeira.getByRole('combobox')).toHaveValue('open');
  vigia.conferir();
  await page.context().close();
});

test('MAN-08: mudar o status de uma OS na própria lista', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/os');
  const status = linhaCom(page, LAMPADA).getByRole('combobox');
  await status.selectOption({ label: 'Em Andamento' });
  await expect(aviso(page, 'Status atualizado!').first()).toBeVisible();
  await status.selectOption({ label: 'Concluída' });
  await expect(aviso(page, 'Status atualizado!').last()).toBeVisible();
  // O Dashboard (OS Concluídas/Abertas) é da parte (b): aqui, a lista reaberta mostra o gravado.
  await page.reload();
  await expect(linhaCom(page, LAMPADA).getByRole('combobox')).toHaveValue('completed');
  vigia.conferir();
  await page.context().close();
});

test('MAN-09: editar OS, usar peça e estoque insuficiente', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  vigia.permitir(/status of 409/);
  await page.goto('/app/manutencao/os?status=in_progress');
  await expect(page.getByRole('heading', { name: 'Ordens de Serviço', level: 1 })).toBeVisible();
  const alvo = page
    .locator('tbody tr')
    .filter({ hasText: /Chamado de teste/ })
    .first();
  const titulo = (await alvo.locator('td[data-rotulo="Título"]').innerText()).trim();
  await alvo.getByRole('link', { name: /Abrir a OS/ }).click();
  await expect(page.getByRole('heading', { name: /Editar OS: OS-/ })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^Título/ })).toHaveValue(titulo);

  await page.getByLabel('Solução', { exact: true }).fill('Solução inventada para o teste.');
  await page.getByLabel('Horas de Trabalho', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Salvar Alterações' }).click();
  await expect(aviso(page, 'OS atualizada!')).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Solução', { exact: true })).toHaveValue('Solução inventada para o teste.');

  const pecas = page.locator('.card').filter({ hasText: 'Peças Utilizadas' });
  await pecas
    .getByLabel('Peça', { exact: true })
    .selectOption({ label: 'FLT-01 - Filtro de ar G4 (est: 12)' });
  await pecas.getByLabel('Quantidade', { exact: true }).fill('2');
  await pecas.getByRole('button', { name: 'Adicionar Peça' }).click();
  await expect(aviso(page, 'Peça adicionada.')).toBeVisible();
  await expect(pecas.locator('tbody tr').filter({ hasText: 'Filtro de ar G4' })).toHaveCount(1);
  await pecas.getByLabel('Peça', { exact: true }).selectOption({ label: 'FUS-10 - Fusível 10A (est: 3)' });
  await pecas.getByLabel('Quantidade', { exact: true }).fill('5');
  await pecas.getByRole('button', { name: 'Adicionar Peça' }).click();
  await expect(aviso(page, 'Estoque insuficiente para esta peça.')).toBeVisible();
  await expect(pecas.locator('tbody tr').filter({ hasText: 'Fusível 10A' })).toHaveCount(0);
  // O passo 5 do PHP ("abra Estoque") é da parte (b): o saldo aparece na própria lista de peças.
  await expect(
    pecas
      .getByLabel('Peça', { exact: true })
      .locator('option', { hasText: 'FLT-01 - Filtro de ar G4 (est: 10)' }),
  ).toHaveCount(1);
  vigia.conferir();
  await page.context().close();
});

test('MAN-10: data prevista da OS com ano errado não grava', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/os');
  await page.getByRole('button', { name: 'Nova OS' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  await janela.getByLabel('Título', { exact: true }).fill('Data com ano errado (teste)');
  const data = janela.getByLabel('Data Prevista', { exact: true });
  await data.fill('0027-03-15');
  await janela.getByRole('button', { name: 'Criar OS' }).click();
  expect(await data.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  await expect(janela).toBeVisible();
  const recusa = await chamarApi(page, 'POST', '/manutencao/os', {
    titulo: 'Data com ano errado (teste)',
    dataPrevista: '0027-03-15',
  });
  expect(recusa.status).toBe(422);
  expect(JSON.stringify(recusa.json)).toContain(
    'Data agendada inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).',
  );
  await janela.getByRole('button', { name: 'Cancelar' }).click();
  await page.goto('/app/manutencao/os?busca=ano+errado');
  await expect(page.locator('tbody tr').filter({ hasText: 'Data com ano errado' })).toHaveCount(0);
  vigia.conferir();
  await page.context().close();
});

test('MAN-22: link anônimo da OS abre sem login', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/os?status=completed');
  const alvo = page
    .locator('tbody tr')
    .filter({ hasText: /Chamado de teste/ })
    .first();
  const numero = (await alvo.locator('td[data-rotulo="OS"]').innerText()).trim();
  await alvo.getByRole('link', { name: /Abrir a OS/ }).click();
  const quadro = page.locator('.card').filter({ hasText: 'Link Anônimo' });
  await quadro.getByRole('button', { name: 'Gerar Link Anônimo' }).click();
  await expect(aviso(page, /Link anônimo gerado! Token: [a-f0-9]+/)).toBeVisible();
  const link = (await quadro.locator('code').innerText()).trim();
  // DM7: o link sai no formato antigo, que o tradutor atende depois da virada.
  expect(link).toMatch(/\/index\.php\?m=manutencao&page=anonymous-os&token=[a-f0-9]+$/);
  const token = new URL(link).searchParams.get('token')!;

  const anonima = await browser.newContext();
  const semSessao = await anonima.newPage();
  const vigiaAnon = vigiar(semSessao);
  await semSessao.goto(`/app/publico/manutencao/os?token=${token}`);
  await expect(semSessao.getByText(`OS ${numero}`)).toBeVisible();
  await expect(semSessao.getByText('Concluída', { exact: true }).first()).toBeVisible();
  vigiaAnon.conferir();
  await anonima.close();
  vigia.conferir();
  await page.context().close();
});

test('MAN-23: exportar (CSV) e imprimir a lista de OS', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page.context());
  await page.goto('/app/manutencao/os');
  const [baixado] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV' }).click(),
  ]);
  expect(baixado.suggestedFilename()).toMatch(/^ordens_servico_\d{8}_\d{6}\.csv$/);
  const texto = Buffer.concat((await (await baixado.createReadStream()).toArray()) as Buffer[]).toString(
    'utf8',
  );
  expect(texto).toContain(LAMPADA);
  expect(texto).toContain('Chamado de teste');

  const [impressao] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('link', { name: 'Imprimir' }).click(),
  ]);
  await impressao.waitForLoadState();
  await expect(impressao.getByText(LAMPADA)).toBeVisible();
  await expect(impressao.locator('.portal-sidebar, nav')).toHaveCount(0);
  await impressao.close();
  vigia.conferir();
  await page.context().close();
});

test('MAN-24: QR Codes e Notificações (Mapa de Calor e ANVISA são da parte b)', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/equipamentos');
  await menu(page).getByRole('link', { name: 'QR Codes' }).click();
  await expect(page.getByRole('heading', { name: 'Locais com QR Code', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Novo local' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo local' });
  await janela.getByLabel('Nome do local', { exact: true }).fill(RECEPCAO);
  await janela.getByLabel('Setor', { exact: true }).selectOption({ label: 'UTI' });
  await janela.getByRole('button', { name: 'Criar' }).click();
  await expect(aviso(page, /Local criado! Token: [a-f0-9]+/)).toBeVisible();
  const link = await linhaCom(page, RECEPCAO).getByLabel(`Link do local ${RECEPCAO}`).inputValue();
  expect(link).toMatch(/\/index\.php\?m=manutencao&page=qr-scan&token=[a-f0-9]+$/);
  memoria.tokenLocal = new URL(link).searchParams.get('token')!;

  await menu(page).getByRole('link', { name: 'Notificações' }).click();
  await expect(page.getByRole('heading', { name: /Notificações/, level: 1 })).toBeVisible();
  // DM1: o estoque baixo aparece em "Atenção" sem virar notificação gravada.
  await expect(page.getByText('Atenção', { exact: true })).toBeVisible();
  await expect(page.getByText(/Peça "Fusível 10A" com estoque baixo: 3\/10\./)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('main').getByText('Nenhuma notificação.')).toBeVisible();
  vigia.conferir();
  await page.context().close();
});

test('MAN-28: o QR do local no celular, sem login (limpeza e chamado)', async ({ browser }) => {
  expect(memoria.tokenLocal, 'o MAN-24 cria o local').toBeTruthy();
  const contexto = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } });
  const page = await contexto.newPage();
  const vigia = vigiar(page);
  await page.goto(`/app/publico/manutencao/local?token=${memoria.tokenLocal}`);
  await expect(page.getByRole('heading', { name: RECEPCAO })).toBeVisible();
  await semRolagemHorizontal(page);
  await page.getByRole('button', { name: /Limpeza/ }).click();
  await expect(page.getByRole('heading', { name: 'Registrado!' })).toBeVisible();
  await expect(page.getByText(/Solicitacao de limpeza registrada \(OS \S+\) para o local/)).toBeVisible();
  await page.getByRole('link', { name: 'Nova solicitação' }).click();
  await page.getByRole('link', { name: /Manutenção/ }).click();
  await expect(page.getByRole('heading', { name: 'Abrir chamado de manutenção' })).toBeVisible();
  await page.getByLabel('O que está acontecendo?').fill('Tomada solta na recepção (teste)');
  await page.getByLabel('Detalhes (opcional)').fill('Tomada da parede da esquerda (fictício).');
  await page.getByRole('button', { name: 'Enviar chamado' }).click();
  await expect(page.getByText(/Chamado \S+ aberto com sucesso para o local/)).toBeVisible();
  await semRolagemHorizontal(page);
  vigia.conferir();
  await contexto.close();
});

test('MAN-29: endereços antigos — a notificação gravada e a etiqueta lida sem sessão', async ({
  browser,
}) => {
  // A limpeza pedida pelo QR (MAN-28) avisou quem atende OS, com o link no formato antigo.
  const page = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/notificacoes');
  const avisoLimpeza = page.getByRole('link', { name: /Solicitacao de limpeza/ }).first();
  await expect(avisoLimpeza).toBeVisible();
  await avisoLimpeza.click();
  await expect(page).toHaveURL(/\/app\/manutencao\/os\/\d+$/);
  await expect(page.getByRole('textbox', { name: /^Título/ })).toHaveValue(
    `Solicitacao de limpeza - ${RECEPCAO}`,
  );
  vigia.conferir();
  await page.context().close();

  // A etiqueta impressa: sem sessão, o destino do QR pede o login e depois abre o equipamento.
  expect(memoria.codigoMonitor, 'o MAN-06 leu o código').toBeTruthy();
  const anonima = await browser.newContext();
  const leitor = await anonima.newPage();
  await leitor.goto(`/app/manutencao/equipamentos/buscar?codigo=${memoria.codigoMonitor}`);
  await expect(leitor).toHaveURL(/\/app\/entrar\?volta=/);
  await leitor.getByLabel('CPF, e-mail ou usuário').fill('teste.manutencao');
  await leitor.getByLabel('Senha').fill(SENHA);
  await leitor.getByRole('button', { name: 'Entrar' }).click();
  await expect(leitor.getByRole('heading', { name: 'Monitor multiparamétrico leito 1' })).toBeVisible();
  await anonima.close();
});

test('MAN-25: Configurações do módulo (Gestor só Categorias; admin vê Setores)', async ({ browser }) => {
  const gestor = await abrir(browser, 'teste.manutencao');
  const vigia = vigiar(gestor);
  await gestor.goto('/app/manutencao/equipamentos');
  await menu(gestor).getByRole('link', { name: 'Configurações do módulo' }).click();
  await expect(gestor).toHaveURL(/\/app\/admin\/manutencao\/categorias$/);
  await expect(gestor.getByRole('link', { name: 'Setores', exact: true })).toHaveCount(0);
  const nomes = async (p: Page) =>
    (await p.locator('tbody tr td:first-child').allInnerTexts()).map((t) => t.trim());
  await expect
    .poll(() => nomes(gestor))
    .toEqual(
      expect.arrayContaining(['Monitor multiparamétrico', 'Bomba de infusão', 'Ar-condicionado', 'Gerador']),
    );
  vigia.conferir();
  await gestor.context().close();

  const admin = await abrir(browser, 'admin');
  await admin.goto('/app/admin/manutencao');
  await admin.getByRole('link', { name: 'Setores', exact: true }).click();
  await expect
    .poll(() => nomes(admin))
    .toEqual(expect.arrayContaining(['UTI', 'Centro Cirúrgico', 'Enfermaria 2º andar', 'Casa de máquinas']));
  await admin.context().close();
});

test('MAN-26: não deve acontecer — abrir a Manutenção sem acesso', async ({ browser }) => {
  for (const conta of ['teste.qualidade', '000.000.002-72'] as const) {
    const page = await abrir(browser, conta);
    const vigia = vigiar(page);
    vigia.permitir(/status of 403/);
    const cartoes = await page.locator('.portal-module-card .fw-semibold').allInnerTexts();
    expect(cartoes, conta).not.toContain('Manutenção');
    await page.goto('/app/manutencao');
    await expect(page.getByText(SEM_ACESSO), conta).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(0);
    vigia.conferir();
    await page.context().close();
  }
});

test('MAN-27: Manutenção no celular', async ({ browser }) => {
  const page = await abrir(browser, 'teste.manutencao', true);
  const vigia = vigiar(page);
  await page.goto('/app/manutencao/equipamentos');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await semRolagemHorizontal(page);
  await page.getByRole('button', { name: 'Menu do módulo' }).click();
  await page
    .getByRole('dialog', { name: 'Menu: Manutenção' })
    .getByRole('link', { name: 'Ordens de Serviço' })
    .click();
  await expect(page.getByRole('heading', { name: 'Ordens de Serviço', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Nova OS' }).click();
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  await janela.getByLabel('Título', { exact: true }).fill('OS pelo celular (teste)');
  await janela.getByRole('button', { name: 'Criar OS' }).tap();
  await expect(aviso(page, /criada com sucesso/)).toBeVisible();
  await linhaCom(page, 'OS pelo celular (teste)')
    .getByRole('combobox')
    .selectOption({ label: 'Em Andamento' });
  await expect(aviso(page, 'Status atualizado!')).toBeVisible();
  await semRolagemHorizontal(page);
  await page.goto(`/app/manutencao/equipamentos/buscar?codigo=${memoria.codigoMonitor ?? ''}`);
  await expect(page.getByRole('heading', { name: 'Monitor multiparamétrico leito 1' })).toBeVisible();
  await semRolagemHorizontal(page);
  vigia.conferir();
  await page.context().close();
});
