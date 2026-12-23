/**
 * Manutenção (parte a) no celular e no teclado (docs/porte-manutencao.md
 * §7.4; roteiro MAN-27): nenhuma tela do módulo rola de lado em 390 px, o
 * menu abre pelo ☰, a OS é criada e o status trocado na lista em cartões, a
 * busca por código abre o equipamento; e a Nova OS feita só com o teclado
 * (Tab, digitar, Enter; Esc fecha e o foco volta ao botão).
 */
import { expect, test } from '@playwright/test';
import { CODIGOS, MAN, idDaOs, idDoEquipamento } from './apoio/manutencao';
import { entrar, semRolagemHorizontal, unico, vigiar } from './apoio/telas';
import { aviso, avisoDaAcao, comBanco } from './apoio/telasManutencao';

test.describe('celular (390 px)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('MAN-27: nenhuma tela rola de lado; menu pelo ☰; OS criada e status trocado; busca por código', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    const [equipamento, os] = await comBanco(async (pool) => [
      await idDoEquipamento(pool, MAN.equipamentos.monitor),
      await idDaOs(pool, MAN.os.emAndamento),
    ]);
    await entrar(page, 'admin');
    for (const caminho of [
      '/app/manutencao/equipamentos',
      `/app/manutencao/equipamentos/${equipamento}`,
      `/app/manutencao/equipamentos/${equipamento}/editar`,
      '/app/manutencao/equipamentos/buscar',
      '/app/manutencao/os',
      `/app/manutencao/os/${os}`,
      '/app/manutencao/locais-qr',
      '/app/manutencao/notificacoes',
      '/app/manutencao/busca?q=monitor',
      '/app/admin/manutencao/setores',
      '/app/admin/manutencao/categorias',
    ]) {
      await page.goto(caminho);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await semRolagemHorizontal(page);
    }

    // O menu do módulo pelo botão do topo (um diálogo no celular).
    await page.goto('/app/manutencao/equipamentos');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Menu do módulo' }).click();
    const lateral = page.getByRole('dialog', { name: 'Menu: Manutenção' });
    await lateral.getByRole('link', { name: 'Ordens de Serviço' }).click();
    await expect(page.getByRole('heading', { name: 'Ordens de Serviço', level: 1 })).toBeVisible();

    const titulo = unico('OS pelo celular');
    await page.getByRole('button', { name: 'Nova OS' }).click();
    const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
    await janela.getByLabel('Título', { exact: true }).fill(titulo);
    await semRolagemHorizontal(page);
    await janela.getByRole('button', { name: 'Criar OS' }).tap();
    await expect(aviso(page, /criada com sucesso/)).toBeVisible();
    const cartao = page.locator('tbody tr').filter({ hasText: titulo });
    await expect(cartao.locator('td[data-rotulo="Título"]')).toBeVisible();
    await cartao.getByRole('combobox').selectOption({ label: 'Em Andamento' });
    await cartao.getByRole('button', { name: /^Aplicar/ }).tap();
    await expect(avisoDaAcao(cartao, 'Status atualizado!')).toBeInViewport();
    await semRolagemHorizontal(page);

    await page.goto(`/app/manutencao/equipamentos/buscar?codigo=${CODIGOS.monitor}`);
    await expect(page.getByRole('heading', { name: MAN.equipamentos.monitor })).toBeVisible();
    await semRolagemHorizontal(page);
    vigia.conferir();
  });
});

test('teclado: a Nova OS só com o teclado; Esc fecha e o foco volta ao botão', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'manGestor');
  await page.goto('/app/manutencao/os');
  const botao = page.getByRole('button', { name: 'Nova OS' });
  await botao.focus();
  await page.keyboard.press('Enter');
  const janela = page.getByRole('dialog', { name: 'Nova Ordem de Serviço' });
  await expect(janela).toBeVisible();
  // O foco entra na janela; Esc fecha sem gravar e devolve o foco.
  await expect(janela.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(janela).toBeHidden();
  await expect(botao).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(janela).toBeVisible();
  const titulo = unico('OS pelo teclado');
  await janela.getByLabel('Título', { exact: true }).focus();
  await page.keyboard.type(titulo);
  await page.keyboard.press('Tab'); // Tipo
  await page.keyboard.press('Tab'); // Prioridade
  await expect(janela.getByLabel('Prioridade', { exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await janela.getByLabel('Descrição', { exact: true }).focus();
  await page.keyboard.type('Aberta só com o teclado (fictício).');
  await janela.getByLabel('Título', { exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(aviso(page, /criada com sucesso/)).toBeVisible();
  await expect(page.locator('tbody tr').filter({ hasText: titulo })).toHaveCount(1);
  vigia.conferir();
});
