/**
 * Planejamento — correção das correções, nas telas (docs/porte-planejamento.md, "Revisão:
 * correção das correções"):
 *
 * - vc-carga-01: o salvar do desenho recusado por lotação (429 "ocupado" com Retry-After —
 *   outro salvamento da mesma pessoa em andamento, XPL36) espera o tempo indicado e tenta de
 *   novo uma vez, sem perder o desenho. Antes, o editor mostrava "Não foi possível salvar:
 *   Outro diagrama grande seu…" e o desenho ficava sem salvar até a pessoa clicar de novo.
 *
 * A recusa é a do servidor, com o mesmo corpo e o mesmo cabeçalho (o caso real — duas abas da
 * mesma pessoa salvando no mesmo instante — está na integração, planejamento-revisao3.test.ts);
 * aqui ela vem do roteamento do Playwright, com Retry-After de 1 s para o teste não esperar 5.
 */
import { expect, test } from '@playwright/test';
import { chamarApi, entrar, unico, vigiar } from './apoio/telas';

const OCUPADO = {
  erro: 'ocupado',
  mensagem: 'Outro salvamento seu ainda está em andamento. Aguarde alguns segundos e tente de novo.',
};

test('vc-carga-01: salvar recusado com 429 e Retry-After tenta de novo sozinho e grava', async ({ page }) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 429/);
  await entrar(page, 'plaColab');
  const r = await chamarApi(page, 'POST', '/planejamento/diagramas', { titulo: unico('Diagrama 429') });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  const id = (r.json as { id: number }).id;

  const pedidos: number[] = [];
  await page.route(`**/api/planejamento/diagramas/${id}/desenho`, async (rota) => {
    if (rota.request().method() !== 'PUT') return rota.continue();
    pedidos.push(Date.now());
    if (pedidos.length === 1) {
      return rota.fulfill({
        status: 429,
        headers: { 'retry-after': '1', 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify(OCUPADO),
      });
    }
    return rota.continue();
  });

  await page.goto(`/app/planejamento/diagramas/${id}/editar`);
  const estado = page.locator('[data-teste="estado-do-editor"]');
  await expect(estado).toHaveText('Salvo (v1)');
  await page.getByRole('button', { name: 'Inserir Processo' }).click();
  await page.getByRole('button', { name: 'Salvar (Ctrl+S)' }).click();

  // o aviso diz que o editor vai tentar de novo (não "Não foi possível salvar")
  const aviso = page.locator('[data-teste="aviso-de-canto"]');
  await expect(aviso).toContainText('tenta de novo em 1 s');
  await expect(aviso).not.toContainText('Não foi possível salvar');
  // e grava na segunda tentativa, depois do Retry-After
  await expect(estado).toHaveText('Salvo (v2)', { timeout: 10_000 });
  expect(pedidos).toHaveLength(2);
  expect(pedidos[1]! - pedidos[0]!).toBeGreaterThanOrEqual(900);
  const d = await chamarApi(page, 'GET', `/planejamento/diagramas/${id}`);
  expect((d.json as { diagrama: { versao: number } }).diagrama.versao).toBe(2);
  vigia.conferir();
});
