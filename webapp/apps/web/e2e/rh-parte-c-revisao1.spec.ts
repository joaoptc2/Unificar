/**
 * RH parte (c), revisão 1 — o lado da tela das correções (docs/porte-rh-parte-c.md,
 * "Revisão, rodada 1"):
 * - seg1-02: o bilhete do canal é pedido ao abrir o formulário, não na hora
 *   do envio; vai como o primeiro campo do POST sem rastro; um bilhete
 *   recusado (403) é trocado uma vez só (e, desde a revisão 2, o reenvio
 *   espera o intervalo sorteado: o teste adianta o relógio do navegador);
 * - web1-03: os formulários de comunicado e de pesquisa perguntam antes de
 *   sair com algo digitado (Voltar, menu, recarregar/fechar) e não perguntam
 *   depois de salvar;
 * - web1-04: as estrelas da avaliação ficam de 1 a 5 na ordem do DOM, num
 *   grupo "Nota de 1 a 5": a seta para a direita sobe a nota.
 * (web1-05, o foco e o anúncio do "Mover para", está no teste do kanban de
 * rh-parte-c-recrutamento.spec.ts; web1-01/web1-02, em aparencia-rh-parte-c.spec.ts.)
 */
import { expect, test, type Page, type Request } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { entrarC, idsRhC } from './apoio/rhParteC';
import { entrar, vigiar } from './apoio/telas';

const sufixo = Date.now().toString(36);
const AVISO = 'Há alterações não salvas nesta tela. Sair mesmo assim?';
const RELATO = 'Relato fictício da revisão com mais de vinte caracteres.';

/** Preenche o mínimo da abertura (assunto, relato, consentimento). */
async function preencherDenuncia(page: Page, assunto: string): Promise<void> {
  const form = page.getByRole('form', { name: 'Abrir denúncia anônima' });
  await form.getByLabel(/^Assunto/).fill(assunto);
  await form.getByLabel(/^Relato/).fill(RELATO);
  await form.getByRole('checkbox').check();
}

test('seg1-02: o bilhete é pedido ao abrir o formulário e vai primeiro no envio', async ({ page }) => {
  const vigia = vigiar(page);
  await entrarC(page, 'func');
  const pedidos: { url: string; quando: number; corpo: Buffer | null }[] = [];
  page.on('request', (r: Request) => {
    if (/\/api\/rh\/denuncias\/bilhete$|\/api\/sem-rastro\/rh\/denuncias$/.test(r.url()))
      pedidos.push({ url: r.url(), quando: Date.now(), corpo: r.postDataBuffer() });
  });
  const bilheteAoAbrir = page.waitForResponse((r) => r.url().endsWith('/api/rh/denuncias/bilhete'));
  await page.goto('/app/canal/denuncia');
  expect((await bilheteAoAbrir).status()).toBe(200);
  await preencherDenuncia(page, `Assunto da revisão ${sufixo}`);
  await page.getByRole('button', { name: /Enviar denúncia/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Denúncia registrada' })).toBeVisible();
  const bilhetes = pedidos.filter((p) => p.url.endsWith('/bilhete'));
  const envios = pedidos.filter((p) => p.url.endsWith('/sem-rastro/rh/denuncias'));
  expect(bilhetes, 'um bilhete só, pedido ao abrir').toHaveLength(1);
  expect(envios).toHaveLength(1);
  expect(bilhetes[0]!.quando).toBeLessThan(envios[0]!.quando);
  // O primeiro campo do multipart é o bilhete (o servidor o confere antes de ler o resto).
  const corpo = envios[0]!.corpo?.toString('latin1') ?? '';
  expect(corpo.indexOf('name="bilhete"')).toBeGreaterThan(-1);
  expect(corpo.indexOf('name="bilhete"')).toBeLessThan(corpo.indexOf('name="categoria"'));
  vigia.conferir();
});

test('seg1-02: um bilhete recusado (403) é trocado uma vez e a denúncia entra', async ({ page }) => {
  const vigia = vigiar(page);
  vigia.permitir(/status of 403/);
  await entrarC(page, 'func');
  let bilhetes = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/api/rh/denuncias/bilhete')) bilhetes += 1;
  });
  let recusou = false;
  await page.route('**/api/sem-rastro/rh/denuncias', async (rota) => {
    if (recusou) return rota.continue();
    recusou = true;
    await rota.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ erro: 'proibido', mensagem: 'Bilhete inválido.' }),
    });
  });
  // Revisão 2 (seg2-01): o bilhete novo da troca espera de 15 a 45 s antes do
  // reenvio; o relógio do navegador é adiantado em vez de esperar de verdade.
  await page.clock.install();
  const aoAbrir = page.waitForResponse((r) => r.url().endsWith('/api/rh/denuncias/bilhete'));
  await page.goto('/app/canal/denuncia');
  await aoAbrir;
  await preencherDenuncia(page, `Assunto da troca ${sufixo}`);
  await page.getByRole('button', { name: /Enviar denúncia/ }).click();
  await expect(page.locator('#den-preparando')).toContainText('Preparando o envio protegido');
  await page.clock.fastForward(50_000);
  await expect(page.getByRole('status').filter({ hasText: 'Denúncia registrada' })).toBeVisible();
  expect(recusou).toBe(true);
  expect(bilhetes, 'o de abrir e o da troca').toBe(2);
  vigia.conferir();
});

test('web1-03: o comunicado com algo digitado pergunta antes de sair e não pergunta depois de salvar', async ({
  page,
}) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/comunicados/novo');
  const form = page.getByRole('form', { name: 'Novo Comunicado' });
  const titulo = `E2E c Revisão aviso ${sufixo}`;
  await form.locator('#com-titulo').fill(titulo);
  // Voltar: a pergunta aparece; "Cancelar" fica na tela com o que foi digitado.
  const perguntas: string[] = [];
  page.on('dialog', (d) => {
    perguntas.push(d.message());
    void d.dismiss();
  });
  await page.getByRole('link', { name: 'Voltar' }).click();
  await expect.poll(() => perguntas.length).toBe(1);
  expect(perguntas[0]).toBe(AVISO);
  await expect(page).toHaveURL(/\/rh\/comunicados\/novo$/);
  await expect(form.locator('#com-titulo')).toHaveValue(titulo);
  // Um link do menu: a mesma pergunta.
  const item = page.getByRole('link', { name: 'Processos Seletivos', exact: true });
  if (!(await item.isVisible())) await page.getByRole('link', { name: 'RH', exact: true }).first().click();
  await item.click();
  await expect.poll(() => perguntas.length).toBe(2);
  await expect(page).toHaveURL(/\/rh\/comunicados\/novo$/);
  // Recarregar ou fechar a aba: o beforeunload pede a confirmação do navegador.
  expect(
    await page.evaluate(() => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    }),
  ).toBe(true);
  // Salvar (setor "Outro", rascunho): a tela vai para a lista sem perguntar.
  const b = abrirBanco();
  const ids = await idsRhC(b.pool).finally(() => b.encerrar());
  await form.getByLabel('Departamento-alvo').selectOption(String(ids.departamentos.outro));
  await page.locator('.ql-editor').click();
  await page.keyboard.type('Corpo fictício do comunicado da revisão.');
  const publicar = form.getByLabel(/Publicar agora/);
  if (await publicar.isChecked()) await publicar.uncheck();
  await form.getByRole('button', { name: 'Salvar comunicado' }).click();
  await expect(page).toHaveURL(/\/rh\/comunicados$/);
  expect(perguntas).toHaveLength(2);
  vigia.conferir();
  // O rascunho não fica para os specs seguintes: a medição de contraste da junção
  // (aparencia-juncao, RH parte c) mede a lista inteira de comunicados com os dados dela.
  const limpeza = abrirBanco();
  await limpeza.pool
    .query('DELETE FROM rh_announcements WHERE title = ?', [titulo])
    .finally(() => limpeza.encerrar());
});

test('web1-03: a pesquisa com algo digitado pergunta antes de sair', async ({ page }) => {
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/pesquisas/nova');
  const perguntas: string[] = [];
  page.on('dialog', (d) => {
    perguntas.push(d.message());
    void d.dismiss();
  });
  // Sem nada digitado, o Voltar sai sem perguntar.
  await page.getByRole('link', { name: 'Voltar' }).click();
  await expect(page).toHaveURL(/\/rh\/pesquisas$/);
  expect(perguntas).toHaveLength(0);
  await page.goto('/app/rh/pesquisas/nova');
  await page
    .getByLabel(/^Título/)
    .first()
    .fill(`E2E c Revisão pesquisa ${sufixo}`);
  await page.getByRole('link', { name: 'Voltar' }).click();
  await expect.poll(() => perguntas.length).toBe(1);
  expect(perguntas[0]).toBe(AVISO);
  await expect(page).toHaveURL(/\/rh\/pesquisas\/nova$/);
  expect(
    await page.evaluate(() => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    }),
  ).toBe(true);
  vigia.conferir();
});

test('web1-04: as estrelas vão de 1 a 5 no grupo "Nota de 1 a 5" e a seta para a direita sobe a nota', async ({
  page,
}) => {
  const banco = abrirBanco();
  const titulo = `E2E c Revisão estrelas ${sufixo}`;
  let id: number;
  try {
    const [r] = (await banco.pool.query(
      `INSERT INTO rh_surveys (title, description, type, anonymous, department_id, show_in_portal, send_email,
         status, starts_at, ends_at)
       VALUES (?, '', 'pulse', 0, NULL, 1, 0, 'ativa', CURDATE() - INTERVAL 1 DAY, CURDATE() + INTERVAL 30 DAY)`,
      [titulo],
    )) as unknown as [{ insertId: number }];
    id = r.insertId;
    await banco.pool.query(
      `INSERT INTO rh_survey_questions (survey_id, question, type, required, sort_order)
       VALUES (?, 'Nota fictícia da semana', 'rating', 0, 1)`,
      [id],
    );
  } finally {
    await banco.encerrar();
  }
  const vigia = vigiar(page);
  await entrarC(page, 'func');
  await page.goto(`/app/rh/pesquisas/${id}/responder`);
  const grupo = page.getByRole('radiogroup', { name: 'Nota de 1 a 5' });
  await expect(grupo).toBeVisible();
  const radios = grupo.getByRole('radio');
  await expect(radios).toHaveCount(5);
  expect(await radios.evaluateAll((l) => l.map((e) => (e as HTMLInputElement).value))).toEqual([
    '1',
    '2',
    '3',
    '4',
    '5',
  ]);
  await grupo.getByText('2 estrela(s)').click({ force: true });
  await expect(radios.nth(1)).toBeChecked();
  await radios.nth(1).focus();
  await page.keyboard.press('ArrowRight');
  await expect(radios.nth(2)).toBeChecked();
  await expect(radios.nth(2)).toBeFocused();
  // O destaque acompanha a nota: as três primeiras acesas, as outras não.
  expect(
    await grupo.locator('label').evaluateAll((l) => l.map((e) => e.classList.contains('acesa'))),
  ).toEqual([true, true, true, false, false]);
  await page.keyboard.press('ArrowLeft');
  await expect(radios.nth(1)).toBeChecked();
  vigia.conferir();
});
