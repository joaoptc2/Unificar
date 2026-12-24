/**
 * Manutenção (parte a) — quem vê o quê (docs/porte-manutencao.md §7.4;
 * roteiro MAN-24, MAN-25 e MAN-26): o menu do módulo por perfil, os locais
 * com QR (criar, copiar o link, editar, excluir), as notificações (o link
 * antigo traduzido, marcar lida, o quadro "Atenção" sem gravar — DM1), a
 * busca (só o que a pessoa pode abrir — DM9), as configurações do módulo
 * (o Gestor só vê Categorias; o admin, as duas abas) e quem não tem acesso.
 */
import { expect, test, type Page } from '@playwright/test';
import { MAN, idDaOs } from './apoio/manutencao';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';
import { abrirModulo, aviso, comBanco, linha } from './apoio/telasManutencao';

/** Os itens do menu lateral do módulo. */
async function menu(page: Page): Promise<string[]> {
  const lateral = page.getByRole('complementary', { name: 'Menu: Manutenção' });
  await expect(lateral).toBeVisible();
  return (await lateral.getByRole('link').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
}

test('o menu do módulo segue as permissões de cada perfil', async ({ browser }) => {
  // O menu inteiro do PHP (MA6, MA265), nas posições do module.php; a
  // entrada do módulo leva ao primeiro item que a pessoa alcança (o Painel,
  // para quem tem dashboard.view, como o index.php do módulo).
  const tudoDaGestao = [
    'Dashboard',
    'Equipamentos',
    'Ordens de Serviço',
    'Calendário',
    'Estoque',
    'Manutenção',
    'Calibração',
    'Limpeza',
    'Inspeções',
    'Técnicos',
    'Indicadores',
    'Mapa de Calor',
    'ANVISA',
    'Buscar por código',
    'QR Codes',
    'Notificações',
    'Configurações do módulo',
  ];
  const esperado: [Parameters<typeof entrar>[1], string[]][] = [
    ['manGestor', tudoDaGestao],
    [
      'manTecnico',
      [
        'Dashboard',
        'Equipamentos',
        'Ordens de Serviço',
        'Calendário',
        'Estoque',
        'Manutenção',
        'Calibração',
        'Inspeções',
        'Técnicos',
        'Indicadores',
        'ANVISA',
        'Buscar por código',
        'Notificações',
        'Configurações do módulo',
      ],
    ],
    ['manVisualizador', tudoDaGestao],
    ['manLimpeza', ['Dashboard', 'Calendário', 'Limpeza', 'Indicadores', 'Notificações']],
    ['manSoQr', ['QR Codes', 'Notificações']],
  ];
  for (const [conta, itens] of esperado) {
    const page = await browser.newPage();
    const vigia = vigiar(page);
    await entrar(page, conta);
    // A entrada do módulo leva ao primeiro item que a pessoa alcança.
    await page.goto('/app/manutencao');
    await expect(page).toHaveURL(
      conta === 'manSoQr' ? /\/app\/manutencao\/locais-qr$/ : /\/app\/manutencao\/painel$/,
    );
    expect(await menu(page), conta).toEqual(itens);
    vigia.conferir();
    await page.close();
  }
});

test('MAN-24: QR Codes — cria o local, copia o link, edita e exclui; quem só vê não mexe', async ({
  page,
  context,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manSoQr');
  await page.goto('/app/manutencao');
  await expect(page).toHaveURL(/\/app\/manutencao\/locais-qr$/);
  await expect(page.getByRole('heading', { name: 'Locais com QR Code', level: 1 })).toBeVisible();
  await expect(page.locator('tbody tr').filter({ hasText: MAN.locais.ativo })).toHaveCount(1);

  const nome = unico('Recepção');
  await page.getByRole('button', { name: 'Novo local' }).click();
  const janela = page.getByRole('dialog', { name: 'Novo local' });
  await janela.getByLabel('Nome do local', { exact: true }).fill(nome);
  await janela.getByLabel('Setor', { exact: true }).selectOption({ label: 'UTI' });
  // O setor desativado não aparece para um local novo.
  await expect(
    janela.getByLabel('Setor', { exact: true }).locator('option', { hasText: MAN.setorInativo }),
  ).toHaveCount(0);
  await janela.getByRole('button', { name: 'Criar' }).click();
  await expect(aviso(page, /Local criado! Token: [a-f0-9]+/)).toBeVisible();
  const linhaNova = page.locator('tbody tr').filter({ hasText: nome });
  const link = await linhaNova.getByLabel(`Link do local ${nome}`).inputValue();
  expect(link).toMatch(/\/index\.php\?m=manutencao&page=qr-scan&token=[a-f0-9]+$/);

  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(page.url()).origin,
  });
  await linhaNova.getByRole('button', { name: /Copiar/ }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  await linhaNova.getByRole('button', { name: `Editar o local ${nome}` }).click();
  const edicao = page.getByRole('dialog', { name: `Editar: ${nome}` });
  await edicao.getByLabel('Status', { exact: true }).selectOption({ label: 'Inativo' });
  await edicao.getByRole('button', { name: 'Salvar' }).click();
  await expect(aviso(page, 'Local atualizado!')).toBeVisible();
  await expect(linhaNova.locator('td[data-rotulo="Status"]')).toHaveText('Inativo');

  page.once('dialog', (d) => void d.accept());
  await linhaNova.getByRole('button', { name: `Excluir o local ${nome}` }).click();
  await expect(aviso(page, 'Local removido.')).toBeVisible();
  await expect(page.locator('tbody tr').filter({ hasText: nome })).toHaveCount(0);
  vigia.conferir();

  // O Visualizador vê a lista, sem criar, editar nem excluir — e o servidor recusa.
  const leitor = await page.context().browser()!.newPage();
  await entrar(leitor, 'manVisualizador');
  await leitor.goto('/app/manutencao/locais-qr');
  await expect(leitor.locator('tbody tr').filter({ hasText: MAN.locais.ativo })).toHaveCount(1);
  await expect(leitor.getByRole('button', { name: 'Novo local' })).toHaveCount(0);
  await expect(leitor.getByRole('button', { name: /Editar o local/ })).toHaveCount(0);
  const r = await chamarApi(leitor, 'POST', '/manutencao/locais-qr', { nome: 'E2E recusado' });
  expect(r.status).toBe(403);
});

test('MAN-24: Notificações — o link antigo abre a OS, "Atenção" não grava, marcar e limpar', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const pdm1 = await comBanco((pool) => idDaOs(pool, MAN.os.pdm1));
  await entrar(page, 'manGestor');
  await abrirModulo(page);
  await page
    .getByRole('complementary', { name: 'Menu: Manutenção' })
    .getByRole('link', { name: 'Notificações' })
    .click();
  await expect(page.getByRole('heading', { name: /Notificações/, level: 1 })).toBeVisible();
  await expect(page.getByText('1 não lida(s)')).toBeVisible();
  // DM1: o estoque baixo (FUS-10 com 3, mínimo 10) aparece em "Atenção" sem virar notificação gravada.
  await expect(page.getByText('Atenção', { exact: true })).toBeVisible();
  await expect(page.getByText(/Fusível 10A/)).toBeVisible();
  const gravadas = await linha<{ n: number }>(
    "SELECT COUNT(*) AS n FROM notifications WHERE module = 'manutencao' AND title LIKE '%Estoque%'",
    [],
  );
  expect(Number(gravadas?.n)).toBe(0);

  // O link gravado no formato antigo leva à tela da OS no app.
  await page.getByRole('link', { name: MAN.notificacao }).click();
  await expect(page).toHaveURL(new RegExp(`/app/manutencao/os/${pdm1}$`));
  await page.goBack();
  await page.getByRole('button', { name: `Marcar como lida: ${MAN.notificacao}` }).click();
  await expect(page.getByText('1 não lida(s)')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Marcar todas como lidas' })).toHaveCount(0);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Limpar lidas' }).click();
  await expect(page.getByText(MAN.notificacao)).toHaveCount(0);
  vigia.conferir();
});

test('busca do módulo: o Gestor acha equipamentos e OS; a Limpeza não vê o que não pode abrir', async ({
  browser,
}) => {
  const gestor = await browser.newPage();
  const vigia = vigiar(gestor);
  await entrar(gestor, 'manGestor');
  await gestor.goto('/app/manutencao/busca');
  await gestor.getByRole('textbox', { name: 'Buscar' }).fill('monitor');
  await gestor.getByRole('textbox', { name: 'Buscar' }).press('Enter');
  await expect(gestor).toHaveURL(/q=monitor/);
  await expect(gestor.getByText(/Equipamentos \(\d+\)/)).toBeVisible();
  await expect(gestor.getByRole('link', { name: `Histórico de ${MAN.equipamentos.monitor}` })).toBeVisible();
  await gestor.getByRole('textbox', { name: 'Buscar' }).fill('OS-E2E-0001');
  await gestor.getByRole('textbox', { name: 'Buscar' }).press('Enter');
  await expect(gestor.getByRole('link', { name: 'Abrir a OS OS-E2E-0001' })).toBeVisible();
  // Voltar mostra a busca anterior.
  await gestor.goBack();
  await expect(gestor.getByRole('textbox', { name: 'Buscar' })).toHaveValue('monitor');
  vigia.conferir();

  const limpeza = await browser.newPage();
  await entrar(limpeza, 'manLimpeza');
  await limpeza.goto('/app/manutencao/busca?q=monitor');
  await expect(limpeza.getByRole('link', { name: `Histórico de ${MAN.equipamentos.monitor}` })).toHaveCount(
    0,
  );
  await expect(limpeza.getByRole('link', { name: /Abrir a OS/ })).toHaveCount(0);
});

test('MAN-25: Configurações do módulo — o Gestor só vê Categorias; o admin vê Setores e Categorias', async ({
  browser,
}) => {
  const gestor = await browser.newPage();
  const vigia = vigiar(gestor);
  await entrar(gestor, 'manGestor');
  await gestor.goto('/app/manutencao/equipamentos');
  await gestor
    .getByRole('complementary', { name: 'Menu: Manutenção' })
    .getByRole('link', { name: 'Configurações do módulo' })
    .click();
  await expect(gestor).toHaveURL(/\/app\/admin\/manutencao\/categorias$/);
  await expect(gestor.getByRole('link', { name: 'Setores', exact: true })).toHaveCount(0);
  const primeiraColuna = (p: Page) => async () =>
    (await p.locator('tbody tr td:first-child').allInnerTexts()).map((t) => t.trim());
  await expect.poll(primeiraColuna(gestor)).toEqual(expect.arrayContaining([...MAN.categorias]));
  // Categoria nova e a exclusão bloqueada da que está em uso.
  const nova = unico('Ventilador');
  await gestor.getByLabel('Nome da categoria', { exact: true }).fill(nova);
  await gestor.getByRole('button', { name: 'Adicionar' }).click();
  await expect(gestor.locator('tbody tr').filter({ hasText: nova })).toHaveCount(1);
  const emUso = gestor.locator('tbody tr').filter({ hasText: 'Monitor multiparamétrico' });
  await expect(emUso.getByRole('button', { name: /em uso por \d+ equipamento\(s\)/ })).toBeDisabled();
  // O endereço da aba de setores, sem a permissão: sem permissão.
  await gestor.goto('/app/admin/manutencao/setores');
  await expect(gestor.getByText(/Você não tem permissão/)).toBeVisible();
  vigia.conferir();

  const admin = await browser.newPage();
  await entrar(admin, 'admin');
  await admin.goto('/app/admin/manutencao');
  await expect(admin.getByRole('heading', { name: /Manutenção — configuração/ })).toBeVisible();
  await expect(admin.getByRole('link', { name: 'Setores', exact: true })).toBeVisible();
  await expect(admin.getByRole('link', { name: 'Categorias de equipamentos' })).toBeVisible();
  await admin.getByRole('link', { name: 'Setores', exact: true }).click();
  await expect.poll(primeiraColuna(admin)).toEqual(expect.arrayContaining([...MAN.setores]));
});

test('MAN-26: sem acesso — sem cartão no Início e "Você não tem acesso a este módulo"', async ({ page }) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 403/);
  await entrar(page, 'semAcesso');
  const cartoes = await page.locator('.portal-module-card .fw-semibold').allInnerTexts();
  expect(cartoes).not.toContain('Manutenção');
  await page.goto('/app/manutencao/os');
  await expect(page.getByText('Você não tem acesso a este módulo. Solicite ao administrador.')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(0);
  const r = await chamarApi(page, 'GET', '/manutencao/os');
  expect(r.status).toBe(403);
  vigia.conferir();
});
