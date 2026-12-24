/**
 * Manutenção (parte b) — painéis e quem vê o quê (docs/porte-manutencao.md
 * §18): o Painel com o alerta de calibração vencida, os seis cartões e os
 * gráficos (desenhados sob a CSP, com a tabela equivalente pelo teclado), o
 * calendário (meses, "Hoje", o título cortado em 25 colunas), indicadores e
 * mapa de calor; cada perfil só com os botões que pode usar (Visualizador lê,
 * Limpeza não vê o que é da manutenção); e no celular (390 px) nenhuma tela
 * da parte (b) rola de lado.
 */
import { expect, test, type Page } from '@playwright/test';
import { Manutencao } from '@unificar/shared';
import { MAN, diaDaqui, idDaPeca, idDaRota, idDoChecklist, idDoEquipamento } from './apoio/manutencao';
import { entrar, semRolagemHorizontal, vigiar } from './apoio/telas';
import { comBanco, linha } from './apoio/telasManutencao';

const E = MAN.equipamentos;
const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';

function menu(page: Page) {
  return page.getByRole('complementary', { name: 'Menu: Manutenção' });
}

test('MA201-MA209: o Painel com o alerta, os cartões, os gráficos sob a CSP e a tabela pelo teclado', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await page.getByRole('navigation', { name: 'Módulos' }).getByRole('link', { name: 'Manutenção' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/painel$/);
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();

  const alerta = page.getByRole('alert').filter({ hasText: 'com calibração vencida' });
  await expect(alerta).toContainText(E.monitor);
  for (const rotulo of [
    'Equipamentos',
    'OS Abertas',
    'OS Atrasadas',
    'Estoque Baixo',
    'MTTR 90d',
    'Conformidade Calib.',
  ]) {
    await expect(page.locator('.stat-card').filter({ hasText: rotulo })).toBeVisible();
  }
  await expect(
    page.getByRole('img', { name: /^Gráfico de barras: ordens de serviço criadas por mês/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Gráfico de rosca: ordens de serviço por status' }),
  ).toBeVisible();

  // A tabela equivalente do gráfico, só com o teclado.
  const alternar = page.getByRole('button', { name: 'Ver como tabela' }).first();
  await alternar.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Ocultar tabela' }).first()).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(page.locator('table.doc-grafico-tabela').first()).toBeVisible();

  // As últimas OS (a primeira é a última criada no banco, de qualquer spec da faixa) e o "Ver todas".
  const ultima = await linha<{ t: string }>(
    'SELECT title AS t FROM man_service_orders WHERE hospital_id = (SELECT MIN(id) FROM man_hospitals) ORDER BY created_at DESC, id DESC LIMIT 1',
    [],
  );
  await expect(page.locator('table').filter({ hasText: ultima!.t }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Ver todas' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/os$/);
  await page.goBack();

  // "ver detalhes" leva às calibrações vencidas.
  await alerta.getByRole('link', { name: 'ver detalhes' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/calibracao\?status=overdue$/);
  await expect(page.getByLabel('Situação')).toHaveValue('overdue');
  vigia.conferir();
});

test('MA235-MA236: o calendário anda pelos meses, volta a hoje e corta o título comprido', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'manTecnico');
  await page.goto('/app/manutencao');
  await menu(page).getByRole('link', { name: 'Calendário' }).click();
  await expect(page).toHaveURL(/\/app\/manutencao\/calendario$/);
  await expect(page.locator('td[aria-current="date"]')).toHaveCount(1);
  const titulo = await page.getByRole('heading', { level: 1 }).innerText();

  await page.getByRole('link', { name: 'Próximo mês' }).click();
  await expect(page).toHaveURL(/mes=\d{4}-\d{2}$/);
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(titulo);
  await expect(page.locator('td[aria-current="date"]')).toHaveCount(0);
  await page.getByRole('link', { name: 'Mês anterior' }).click();
  await page.getByRole('link', { name: 'Mês anterior' }).click();
  await page.getByRole('link', { name: 'Hoje' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(titulo);

  // O plano de amanhã com o título comprido: cortado como o mb_strimwidth do PHP, inteiro no title e na lista.
  const amanha = diaDaqui(1);
  await page.goto(`/app/manutencao/calendario?mes=${amanha.slice(0, 7)}`);
  // O evento do plano é "<título> - <equipamento>" (calendar.php).
  const completo = `${MAN.planos.comprido} - ${E.monitor}`;
  const evento = page.locator(`.calendar-event[title="${completo}"]`);
  await expect(evento).toHaveText(Manutencao.cortarComoMbStrimwidth(completo, 25, '...'));
  await expect(page.getByRole('cell', { name: completo, exact: true })).toBeVisible();

  // Fora de 2000–2100 não há seta para sair do intervalo.
  await page.goto('/app/manutencao/calendario?mes=2100-12');
  await expect(page.getByRole('link', { name: 'Próximo mês' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Mês anterior' })).toBeVisible();
  vigia.conferir();
});

test('MA258-MA260: indicadores e mapa de calor (períodos no endereço, voltar)', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao/indicadores');
  await expect(page.getByRole('heading', { name: 'Indicadores e KPIs', level: 1 })).toBeVisible();
  for (const rotulo of ['MTTR', 'MTBF', 'Disponibilidade', 'Total OS', 'Manut. Atrasadas', 'Estoque Baixo']) {
    await expect(page.locator('.stat-card').filter({ hasText: rotulo })).toBeVisible();
  }
  await expect(page.getByRole('progressbar').first()).toBeVisible();

  await page.goto('/app/manutencao');
  await menu(page).getByRole('link', { name: 'Mapa de Calor' }).click();
  await expect(page.getByRole('heading', { name: 'Mapa de Calor por Setor', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /^30d\s*\(últimos 30 dias\)$/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.getByRole('link', { name: /^90d\s*\(últimos 90 dias\)$/ }).click();
  await expect(page).toHaveURL(/periodo=90$/);
  await expect(page.getByRole('link', { name: /^90d\s*\(últimos 90 dias\)$/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.locator('tbody tr').filter({ hasText: 'UTI' }).first()).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('link', { name: /^30d\s*\(últimos 30 dias\)$/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
  vigia.conferir();
});

test('perfis: o Visualizador só lê; a Limpeza não vê o que é da manutenção (nem o "ver detalhes")', async ({
  browser,
}) => {
  const leitor = await browser.newPage();
  const vigiaLeitor = vigiar(leitor);
  await entrar(leitor, 'manVisualizador');
  const semBotao: [string, string[]][] = [
    ['/app/manutencao/preventivas', ['Novo Plano']],
    ['/app/manutencao/calibracao', ['Nova calibração']],
    ['/app/manutencao/tecnicos', ['Novo Técnico']],
    ['/app/manutencao/limpeza/checklists', ['Novo checklist']],
    ['/app/manutencao/inspecoes/rotas', ['Nova rota']],
  ];
  for (const [rota, botoes] of semBotao) {
    await leitor.goto(rota);
    await expect(leitor.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(leitor.locator('tbody tr').first()).toBeVisible();
    for (const b of botoes)
      await expect(leitor.getByRole('button', { name: b })).toHaveCount(0, { timeout: 1000 });
    await expect(leitor.getByRole('button', { name: /^(Editar|Excluir|Gerar OS)/ })).toHaveCount(0);
  }
  await leitor.goto('/app/manutencao/preventivas');
  await expect(
    leitor.getByRole('button', { name: `Histórico do plano ${MAN.planos.atrasado}` }),
  ).toBeVisible();
  await leitor.goto('/app/manutencao/limpeza');
  await expect(leitor.getByRole('link', { name: 'Registrar' })).toHaveCount(0);
  await expect(leitor.getByRole('button', { name: 'CSV' })).toBeVisible();
  await leitor.goto('/app/manutencao/inspecoes');
  await expect(leitor.getByRole('link', { name: 'Nova inspeção' })).toHaveCount(0);
  await leitor.goto('/app/manutencao/limpeza/registrar');
  await expect(leitor.getByText(SEM_PERMISSAO)).toBeVisible();
  await leitor.close();
  vigiaLeitor.conferir();

  const limpeza = await browser.newPage();
  const vigiaLimpeza = vigiar(limpeza);
  await entrar(limpeza, 'manLimpeza');
  await limpeza.goto('/app/manutencao/painel');
  const alerta = limpeza.getByRole('alert').filter({ hasText: 'com calibração vencida' });
  await expect(alerta).toBeVisible();
  await expect(alerta.getByRole('link', { name: 'ver detalhes' })).toHaveCount(0);
  await expect(limpeza.getByRole('link', { name: 'Ver todas' })).toHaveCount(0);
  for (const rota of [
    '/app/manutencao/mapa-de-calor',
    '/app/manutencao/anvisa',
    '/app/manutencao/preventivas',
  ]) {
    await limpeza.goto(rota);
    await expect(limpeza.getByText(SEM_PERMISSAO)).toBeVisible();
  }
  await limpeza.goto('/app/manutencao/indicadores');
  await limpeza.locator('#portal-conteudo').getByRole('link', { name: 'Dashboard' }).click();
  await expect(limpeza).toHaveURL(/\/app\/manutencao\/painel$/);
  await limpeza.close();
  vigiaLimpeza.conferir();
});

test.describe('celular (390 px)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('nenhuma tela da parte (b) rola de lado; o menu do módulo abre pelo ☰', async ({ page }) => {
    const vigia = vigiar(page);
    const ids = await comBanco(async (p) => ({
      bomba: await idDoEquipamento(p, E.bomba),
      peca: await idDaPeca(p, MAN.pecas.filtro),
      checklist: await idDoChecklist(p, MAN.checklists.uti),
      rota: await idDaRota(p, MAN.rotas.ronda),
    }));
    await entrar(page, 'manGestor');
    for (const caminho of [
      '/app/manutencao/painel',
      '/app/manutencao/preventivas',
      '/app/manutencao/calibracao',
      `/app/manutencao/calibracao/executar?equipamento=${ids.bomba}`,
      '/app/manutencao/calendario',
      '/app/manutencao/estoque',
      `/app/manutencao/estoque/${ids.peca}`,
      '/app/manutencao/tecnicos',
      '/app/manutencao/limpeza',
      '/app/manutencao/limpeza/checklists',
      `/app/manutencao/limpeza/registrar?checklist=${ids.checklist}`,
      '/app/manutencao/inspecoes',
      '/app/manutencao/inspecoes/rotas',
      `/app/manutencao/inspecoes/executar?rota=${ids.rota}`,
      '/app/manutencao/indicadores',
      '/app/manutencao/mapa-de-calor',
      '/app/manutencao/anvisa',
    ]) {
      await page.goto(caminho);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await semRolagemHorizontal(page);
    }

    await page.goto('/app/manutencao/painel');
    await page.getByRole('button', { name: 'Menu do módulo' }).click();
    await page
      .getByRole('dialog', { name: 'Menu: Manutenção' })
      .getByRole('link', { name: 'Calibração' })
      .tap();
    await expect(page.getByRole('heading', { name: 'Calibração de Equipamentos', level: 1 })).toBeVisible();
    await semRolagemHorizontal(page);
    vigia.conferir();
  });
});
