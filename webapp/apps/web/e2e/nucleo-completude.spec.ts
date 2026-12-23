/**
 * Conferência final da etapa 1 (docs/porte-nucleo.md §19): os pedaços do
 * sino que nenhum teste conferia.
 *
 *  - NC12: o contador acima de 99 mostra "99+" (assets/core/app.js e
 *    core/views/layout.php), e o rótulo do leitor de tela continua com o
 *    número exato;
 *  - NC13: o tempo relativo da lista do sino ("há N min" abaixo de 1 h, "há
 *    N h" abaixo de 24 h, depois `dd/mm/aaaa`; o "agora" já é conferido em
 *    nucleo-notificacoes.spec.ts);
 *  - NC14: o aviso de canto some sozinho depois de 8 s (mais 300 ms da
 *    transição), sem o ponteiro nem o foco em cima dele.
 *
 * As linhas entram direto no banco, como o PHP grava (`created_at` no
 * passado é o que a tela precisa para o tempo relativo), com a MARCA no
 * título; a conta é a "sem notificação" do e2e, que o spec do sino também
 * esvazia. Tudo é apagado no fim.
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { idDaConta, limparNucleo, MARCA, notificarPeloNucleo } from './apoio/nucleo';
import { entrar, vigiar } from './apoio/telas';

const banco = abrirBanco();

test.beforeEach(async () => {
  await limparNucleo(banco.pool);
  await banco.pool.query('DELETE FROM notifications WHERE user_id = ?', [
    await idDaConta(banco.pool, 'nucleoVazio'),
  ]);
});
test.afterAll(async () => {
  await limparNucleo(banco.pool);
  await banco.encerrar();
});

const sino = (page: Page) => page.locator('[data-teste="sino"]');
const contador = (page: Page) => page.locator('[data-teste="contador-do-sino"]');
const listaDoSino = (page: Page) => page.locator('[data-teste="lista-do-sino"]');
const avisos = (page: Page) => page.locator('[data-teste="aviso-de-canto"]');

/** Uma notificação gravada como o PHP grava, com `created_at` = NOW() menos `atras` (SQL de INTERVAL). */
async function gravarNoPassado(usuario: number, titulo: string, atras: string): Promise<void> {
  await banco.pool.query(
    `INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
     VALUES (?, 'core', 'info', ?, NULL, NULL, NOW() - ${atras})`,
    [usuario, `${titulo} ${MARCA}`],
  );
}

test('NC12 e NC13: acima de 99 o contador mostra "99+"; a lista diz "há N min", "há N h" e a data', async ({
  page,
}) => {
  const vigia = vigiar(page);
  const usuario = await idDaConta(banco.pool, 'nucleoVazio');
  // 100 antigas (10 dias) e três recentes: 103 não lidas; as três recentes ficam no topo das 10 do sino.
  const antigas = Array.from({ length: 100 }, (_, i) => [usuario, `Aviso antigo ${i + 1} ${MARCA}`]);
  await banco.pool.query(
    `INSERT INTO notifications (user_id, module, type, title, created_at)
     VALUES ${antigas.map(() => "(?, 'core', 'info', ?, NOW() - INTERVAL 10 DAY)").join(', ')}`,
    antigas.flat(),
  );
  await gravarNoPassado(usuario, 'Há três dias', 'INTERVAL 3 DAY');
  await gravarNoPassado(usuario, 'Há duas horas', 'INTERVAL 2 HOUR - INTERVAL 5 MINUTE');
  await gravarNoPassado(usuario, 'Há cinco minutos', 'INTERVAL 5 MINUTE - INTERVAL 10 SECOND');
  const [[{ dia }]] = (await banco.pool.query(
    "SELECT DATE_FORMAT(NOW() - INTERVAL 3 DAY, '%d/%m/%Y') AS dia",
  )) as unknown as [[{ dia: string }]];

  await entrar(page, 'nucleoVazio');
  await expect(contador(page)).toHaveText('99+');
  await expect(sino(page)).toHaveAccessibleName('Notificações: 103 não lidas');

  await sino(page).click();
  const itens = listaDoSino(page).locator('.dropdown-item');
  await expect(itens).toHaveCount(10);
  await expect(itens.nth(0)).toContainText(`Há cinco minutos ${MARCA}`);
  await expect(itens.nth(0)).toContainText('há 5 min');
  await expect(itens.nth(1)).toContainText(`Há duas horas ${MARCA}`);
  await expect(itens.nth(1)).toContainText('há 2 h');
  await expect(itens.nth(2)).toContainText(`Há três dias ${MARCA}`);
  await expect(itens.nth(2)).toContainText(dia);
  await expect(itens.nth(2)).not.toContainText('há ');

  // Lidas quase todas: o contador volta ao número exato.
  const [[{ id: corte }]] = (await banco.pool.query(
    'SELECT id FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1 OFFSET 98',
    [usuario],
  )) as unknown as [[{ id: number }]];
  await banco.pool.query('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND id < ?', [
    usuario,
    corte,
  ]);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(contador(page)).toHaveText('99');
  await expect(sino(page)).toHaveAccessibleName('Notificações: 99 não lidas');
  vigia.conferir();
});

test('NC14: o aviso de canto some sozinho depois de 8 s', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'nucleoVazio');
  // O ponteiro longe do canto dos avisos (pausa com ele em cima, como no PHP).
  await page.mouse.move(5, 5);
  await expect(contador(page)).toHaveCount(0);
  // Uma rodada do poller sem nada: a próxima resposta já pode anunciar.
  await page.waitForResponse((r) => r.url().includes('/app/api/notificacoes/feed') && r.status() === 200);

  await notificarPeloNucleo(banco, 'nucleoVazio', { modulo: 'core', tipo: 'info', titulo: 'Aviso que some' });
  const aviso = avisos(page).filter({ hasText: `Aviso que some ${MARCA}` });
  await expect(aviso).toBeVisible({ timeout: 15_000 });
  const apareceu = Date.now();
  // Ainda ali a meio caminho...
  await page.waitForTimeout(5_000);
  await expect(aviso).toBeVisible();
  // ...e fora da tela depois dos 8 s (+ 300 ms), sem ninguém tocar nele.
  await expect(aviso).toHaveCount(0, { timeout: 8_000 });
  expect(Date.now() - apareceu).toBeGreaterThanOrEqual(8_000);
  vigia.conferir();
});
