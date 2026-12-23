/**
 * Manutenção (parte a) — as páginas públicas no celular, sem login
 * (docs/porte-manutencao.md §7.4, MA78–MA84): o QR do local (o toque duplo
 * em "Limpeza" grava uma só, o chamado com foto tirada pelo celular, voltar
 * e abrir outra solicitação), o local desativado e o rastreamento sem nomes
 * de pessoas (DM3). Nada disso pede sessão; nada rola de lado em 390 px.
 */
import { devices, expect, test } from '@playwright/test';
import { CONTAS } from './apoio/contas';
import { MAN, TOKENS } from './apoio/manutencao';
import { semRolagemHorizontal, vigiar } from './apoio/telas';
import { FOTO_PNG, linha } from './apoio/telasManutencao';

test.use({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } });

const tituloLimpeza = `Solicitacao de limpeza - ${MAN.locais.ativo}`;

async function contar(titulo: string): Promise<number> {
  const r = await linha<{ n: number }>('SELECT COUNT(*) AS n FROM man_service_orders WHERE title = ?', [
    titulo,
  ]);
  return Number(r?.n ?? 0);
}

test('QR do local: o toque duplo em "Limpeza" abre uma só OS; "Nova solicitação" volta', async ({ page }) => {
  const vigia = vigiar(page);
  const antes = await contar(tituloLimpeza);
  await page.goto(`/app/publico/manutencao/local?token=${TOKENS.local}`);
  await expect(page.getByRole('heading', { name: MAN.locais.ativo })).toBeVisible();
  await expect(page.getByText('UTI — Unidade Principal')).toBeVisible();
  await semRolagemHorizontal(page);
  await page.getByRole('button', { name: /Limpeza/ }).dblclick();
  await expect(page.getByRole('heading', { name: 'Registrado!' })).toBeVisible();
  // O parágrafo do cartão (a região oculta #man-anuncio repete o texto para o leitor de tela, web1-07).
  await expect(
    page
      .getByRole('paragraph')
      .filter({ hasText: /Solicitacao de limpeza registrada \(OS \S+\) para o local/ }),
  ).toBeVisible();
  expect(await contar(tituloLimpeza)).toBe(antes + 1);
  // A equipe com service_orders.edit é avisada (MA80): uma notificação por pessoa.
  const avisada = await linha<{ n: number }>(
    "SELECT COUNT(*) AS n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.username = ? AND n.module = 'manutencao' AND n.title = 'Solicitacao de limpeza'",
    [CONTAS.manTecnico.usuario],
  );
  expect(Number(avisada?.n)).toBeGreaterThanOrEqual(1);

  await page.getByRole('link', { name: 'Nova solicitação' }).click();
  await expect(page.getByRole('button', { name: /Limpeza/ })).toBeVisible();
  vigia.conferir();
});

test('QR do local: chamado de manutenção com foto, sem login', async ({ page }) => {
  const vigia = vigiar(page);
  await page.goto(`/app/publico/manutencao/local?token=${TOKENS.local}`);
  await page.getByRole('link', { name: /Manutenção/ }).click();
  await expect(page).toHaveURL(/v=manutencao/);
  await expect(page.getByRole('heading', { name: 'Abrir chamado de manutenção' })).toBeVisible();
  await semRolagemHorizontal(page);

  // Sem título, o navegador barra (campo obrigatório).
  await page.getByRole('button', { name: 'Enviar chamado' }).click();
  expect(
    await page
      .getByLabel('O que está acontecendo?')
      .evaluate((el: HTMLInputElement) => el.validity.valueMissing),
  ).toBe(true);

  const titulo = `Torneira pingando ${Date.now().toString(36)}`;
  await page.getByLabel('O que está acontecendo?').pressSequentially(titulo);
  await page.getByLabel('Detalhes (opcional)').fill('Pia do banheiro (fictício).');
  await page.getByLabel('Foto (opcional)').setInputFiles(FOTO_PNG);
  await page.getByRole('button', { name: 'Enviar chamado' }).click();
  await expect(page.getByRole('heading', { name: 'Registrado!' })).toBeVisible();
  await expect(
    page.getByRole('paragraph').filter({ hasText: /Chamado \S+ aberto com sucesso para o local/ }),
  ).toBeVisible();
  const gravada = await linha<{ n: number; foto: string | null; criador: number | null }>(
    'SELECT COUNT(*) AS n, MAX(photo_path) AS foto, MAX(created_by) AS criador FROM man_service_orders WHERE title = ?',
    [titulo],
  );
  expect(Number(gravada?.n)).toBe(1);
  expect(gravada?.foto).toMatch(/^os_photos\//);
  expect(gravada?.criador).toBeNull();

  // Voltar (o botão do navegador) leva às duas opções do local.
  await page.goBack();
  await expect(page.getByRole('button', { name: /Limpeza/ })).toBeVisible();
  vigia.conferir();
});

test('local desativado e token inválido: "QR Code inválido", sem gravar nada', async ({ page }) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 404/);
  await page.goto(`/app/publico/manutencao/local?token=${TOKENS.localInativo}`);
  await expect(page.getByRole('heading', { name: 'QR Code inválido' })).toBeVisible();
  await expect(page.getByText('Local não encontrado ou desativado.')).toBeVisible();
  await page.goto('/app/publico/manutencao/local?token=nao-e-um-token');
  await expect(page.getByRole('heading', { name: 'QR Code inválido' })).toBeVisible();
  await page.goto('/app/publico/manutencao/local');
  await expect(page.getByText('QR Code inválido — token não informado.')).toBeVisible();
  await semRolagemHorizontal(page);
  vigia.conferir();
});

test('DM3: o rastreamento mostra a OS e o histórico sem nomes de pessoas', async ({ page }) => {
  const vigia = vigiar(page);
  await page.goto(`/app/publico/manutencao/rastrear?token=${TOKENS.rastreio}`);
  await expect(page.getByText('OS OS-E2E-0005')).toBeVisible();
  await expect(page.getByText(MAN.os.rastreio)).toBeVisible();
  await expect(page.getByText('Histórico')).toBeVisible();
  await expect(page.getByText('OS de teste')).toBeVisible();
  await expect(page.getByText(CONTAS.manTecnico.nome)).toHaveCount(0);
  const corpo = await page.locator('body').innerText();
  expect(corpo).not.toContain('Tânia');
  await semRolagemHorizontal(page);
  vigia.conferir();
});
