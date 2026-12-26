/**
 * RH parte (c), revisão 2 — o lado da tela das correções (docs/porte-rh-parte-c.md,
 * "Revisão, rodada 2"):
 * - seg2-01: quando o bilhete do canal precisa ser pedido na hora do envio, o
 *   POST sem rastro espera um intervalo sorteado ("Preparando o envio
 *   protegido…") e não sai colado ao pedido autenticado (relógio do
 *   navegador adiantado com page.clock);
 * - web2-04: quem sai do formulário de comunicado no meio de um envio lento
 *   cancela o envio — nada é gravado e a tela não volta sozinha para a lista;
 * - web2-05: comunicado, candidatura e denúncia mostram a barra do envio
 *   (com a porcentagem nos dois primeiros; sem ela no canal, que envia por
 *   fetch para não mandar cookie) e o "Cancelar envio";
 * - web2-06: os grupos de opções da pesquisa (estrelas, escala, sim/não) têm o
 *   nome da pergunta;
 * - web2-07: a 390 px, a chave da denúncia e o código da candidatura aparecem
 *   inteiros, sem rolar dentro do campo.
 * (web2-01/02/03, o contraste, está em aparencia-rh-parte-c-revisao2.spec.ts.)
 *
 * O canal usa a conta "outro" (o preset Funcionário também abre denúncia): a
 * "func" já gasta boa parte da cota de bilhetes por hora nos outros specs.
 * A rede lenta é a do Chromium (CDP, 60 KiB/s de subida), só nesta página, e
 * fica lenta até o fim do teste: devolver a rede normal logo depois de um
 * cancelamento faz o Chromium terminar de mandar o pedido já cancelado (um
 * efeito da emulação, não do app; visto numa sonda: com a rede devolvida, o
 * servidor recebia o envio cancelado; sem isso, nunca).
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { entrarC, idsRhC } from './apoio/rhParteC';
import { entrar, vigiar } from './apoio/telas';

const sufixo = Date.now().toString(36);
const RELATO = 'Relato fictício da revisão 2 com mais de vinte caracteres.';
const AVISO = 'Há alterações não salvas nesta tela. Sair mesmo assim?';
const VAGA = `E2E c Vaga da revisão 2 ${sufixo}`;
let idVaga = 0;

/** Um PDF de ~1 MB (o cabeçalho e o fim de um PDF; o meio, espaços). */
function pdfGrande(nome: string) {
  return {
    name: nome,
    mimeType: 'application/pdf',
    buffer: Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n'),
      Buffer.alloc(1024 * 1024, 0x20),
      Buffer.from('\ntrailer<<>>\n%%EOF\n'),
    ]),
  };
}

/** Subida a 60 KiB/s nesta página (o envio de 1 MB leva uns 17 s). */
async function redeLenta(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: 60 * 1024,
  });
}

async function contar(sqlTexto: string, valores: unknown[]): Promise<number> {
  const b = abrirBanco();
  try {
    const [l] = (await b.pool.query(sqlTexto, valores)) as unknown as [{ n: number }[]];
    return Number(l[0]!.n);
  } finally {
    await b.encerrar();
  }
}

/** Preenche o mínimo da abertura da denúncia. */
async function preencherDenuncia(page: Page, assunto: string): Promise<void> {
  const form = page.getByRole('form', { name: 'Abrir denúncia anônima' });
  await form.getByLabel(/^Assunto/).fill(assunto);
  await form.getByLabel(/^Relato/).fill(RELATO);
  await form.getByRole('checkbox').check();
}

test.beforeAll(async () => {
  const b = abrirBanco();
  try {
    const ids = await idsRhC(b.pool);
    const [r] = (await b.pool.query(
      `INSERT INTO rh_recruitment_jobs (title, description, requirements, department_id, status)
       VALUES (?, 'Descrição fictícia da vaga.', 'Requisito fictício.', ?, 'aberta')`,
      [VAGA, ids.departamentos.comunicacao],
    )) as unknown as [{ insertId: number }];
    idVaga = r.insertId;
  } finally {
    await b.encerrar();
  }
});

test.afterAll(async () => {
  const b = abrirBanco();
  try {
    await b.pool.query("DELETE FROM rh_complaints WHERE subject LIKE 'Assunto da revisão 2 %'");
    await b.pool.query("DELETE FROM rh_public_submissions WHERE email LIKE 'e2e.c.r2.%@example.com'");
    await b.pool.query("DELETE FROM rh_candidates WHERE email LIKE 'e2e.c.r2.%@example.com'");
    await b.pool.query('DELETE FROM rh_recruitment_jobs WHERE id = ?', [idVaga]);
  } finally {
    await b.encerrar();
  }
});

test('seg2-01: com o bilhete pedido na hora, o envio espera o intervalo sorteado antes de sair', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // O bilhete pedido ao abrir falha (simulado): o envio tem de pedir outro na hora.
  vigia.permitir(/status of 503/);
  await entrarC(page, 'outro');
  await page.clock.install();
  let falhou = false;
  await page.route('**/api/rh/denuncias/bilhete', async (rota) => {
    if (falhou) return rota.continue();
    falhou = true;
    await rota.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ erro: 'indisponivel', mensagem: 'Indisponível.' }),
    });
  });
  const envios: number[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/sem-rastro/rh/denuncias')) envios.push(Date.now());
  });
  const aoAbrir = page.waitForResponse((r) => r.url().endsWith('/api/rh/denuncias/bilhete'));
  await page.goto('/app/canal/denuncia');
  expect((await aoAbrir).status()).toBe(503);
  await preencherDenuncia(page, `Assunto da revisão 2 espera ${sufixo}`);
  const naHora = page.waitForResponse((r) => r.url().endsWith('/api/rh/denuncias/bilhete'));
  await page.getByRole('button', { name: /Enviar denúncia/ }).click();
  expect((await naHora).status()).toBe(200);
  await expect(page.locator('#den-preparando')).toContainText('Preparando o envio protegido');
  // Nada sai logo depois do bilhete, nem com o relógio 10 s adiante (o
  // intervalo sorteado é de 15 a 45 s).
  await page.waitForTimeout(1_500);
  expect(envios, 'o POST sem rastro não sai colado ao bilhete').toHaveLength(0);
  await page.clock.fastForward(10_000);
  await page.waitForTimeout(500);
  expect(envios, 'nada sai antes de 15 s').toHaveLength(0);
  // Passado o intervalo, o envio sai e a denúncia entra.
  await page.clock.fastForward(40_000);
  await expect(page.getByRole('status').filter({ hasText: 'Denúncia registrada' })).toBeVisible();
  expect(envios).toHaveLength(1);
  vigia.conferir();
});

test('web2-04: quem sai no meio de um envio lento do comunicado cancela o envio; nada é gravado nem a tela volta sozinha', async ({
  page,
}) => {
  test.slow();
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/comunicados/novo');
  const form = page.getByRole('form', { name: 'Novo Comunicado' });
  const titulo = `E2E c Revisão 2 envio lento ${sufixo}`;
  await form.locator('#com-titulo').fill(titulo);
  const b = abrirBanco();
  const ids = await idsRhC(b.pool).finally(() => b.encerrar());
  await form.getByLabel('Departamento-alvo').selectOption(String(ids.departamentos.outro));
  await page.locator('.ql-editor').click();
  await page.keyboard.type('Corpo fictício do comunicado do envio lento.');
  await form.locator('#com-anexo').setInputFiles(pdfGrande('anexo-grande.pdf'));
  await redeLenta(page);
  const perguntas: string[] = [];
  page.on('dialog', (d) => {
    perguntas.push(d.message());
    void d.accept();
  });
  const urls: string[] = [];
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) urls.push(new URL(f.url()).pathname);
  });
  const envio = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/rh/comunicados'));
  const cancelado = page.waitForEvent('requestfailed', {
    predicate: (r) => r.method() === 'POST' && r.url().endsWith('/api/rh/comunicados'),
    timeout: 8_000,
  });
  await form.getByRole('button', { name: /Salvar comunicado/ }).click();
  await envio;
  // Sai pelo menu no meio do envio e confirma o "Sair mesmo assim?".
  await page.waitForTimeout(1_500);
  const item = page.getByRole('link', { name: 'Aniversariantes', exact: true });
  if (!(await item.isVisible())) await page.getByRole('link', { name: 'RH', exact: true }).first().click();
  await item.click();
  await expect(page).toHaveURL(/\/app\/rh\/aniversariantes$/);
  expect(perguntas).toEqual([AVISO]);
  // O envio é cortado na saída (não segue até o fim por trás da outra tela).
  await cancelado;
  // O tempo que o envio de 1 MB levaria até o fim, e mais um pouco: nada
  // gravado, e a tela continua onde a pessoa foi.
  await page.waitForTimeout(18_000);
  await expect(page).toHaveURL(/\/app\/rh\/aniversariantes$/);
  expect(urls.filter((u) => u.endsWith('/rh/comunicados'))).toEqual([]);
  expect(await contar('SELECT COUNT(*) AS n FROM rh_announcements WHERE title = ?', [titulo])).toBe(0);
  vigia.conferir();
});

test('web2-05: o comunicado mostra a porcentagem do envio e o "Cancelar envio" corta sem gravar', async ({
  page,
}) => {
  test.slow();
  const vigia = vigiar(page);
  await entrar(page, 'rhCompleto');
  await page.goto('/app/rh/comunicados/novo');
  const form = page.getByRole('form', { name: 'Novo Comunicado' });
  const titulo = `E2E c Revisão 2 cancelar ${sufixo}`;
  await form.locator('#com-titulo').fill(titulo);
  const b = abrirBanco();
  const ids = await idsRhC(b.pool).finally(() => b.encerrar());
  await form.getByLabel('Departamento-alvo').selectOption(String(ids.departamentos.outro));
  await page.locator('.ql-editor').click();
  await page.keyboard.type('Corpo fictício do comunicado cancelado.');
  await form.locator('#com-anexo').setInputFiles(pdfGrande('anexo-grande.pdf'));
  await redeLenta(page);
  await form.getByRole('button', { name: /Salvar comunicado/ }).click();
  const barra = page.getByRole('progressbar', { name: 'Envio' });
  await expect(barra).toBeVisible();
  await expect
    .poll(() => barra.getAttribute('aria-valuenow').then(Number), { timeout: 10_000 })
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Cancelar envio' }).click();
  await expect(page.getByText('Envio cancelado.', { exact: false })).toBeVisible();
  await expect(barra).toHaveCount(0);
  await expect(page).toHaveURL(/\/rh\/comunicados\/novo$/);
  await expect(form.locator('#com-titulo')).toHaveValue(titulo);
  await page.waitForTimeout(1_000);
  expect(await contar('SELECT COUNT(*) AS n FROM rh_announcements WHERE title = ?', [titulo])).toBe(0);
  vigia.conferir();
});

test('web2-05: a candidatura mostra a porcentagem do envio do currículo e cancela sem gravar', async ({
  browser,
}) => {
  test.slow();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const vigia = vigiar(page);
  const email = `e2e.c.r2.cancelada.${sufixo}@example.com`;
  await page.goto(`/app/publico/rh/vagas/${idVaga}`);
  const form = page.getByRole('form', { name: 'Formulário de inscrição' });
  await form.getByLabel(/^Nome Completo/).fill('Cândida Cancelada (e2e c)');
  await form.getByLabel(/^E-mail/).fill(email);
  await form.getByLabel('Currículo').setInputFiles(pdfGrande('curriculo.pdf'));
  await form.getByLabel(/Li e concordo com a/).check();
  await page.waitForTimeout(3_200);
  await redeLenta(page);
  await form.getByRole('button', { name: 'Enviar Candidatura' }).click();
  const barra = page.getByRole('progressbar', { name: 'Envio' });
  await expect(barra).toBeVisible();
  await expect
    .poll(() => barra.getAttribute('aria-valuenow').then(Number), { timeout: 10_000 })
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Cancelar envio' }).click();
  await expect(page.getByText('Envio cancelado.', { exact: false })).toBeVisible();
  await expect(page.getByText('Inscrição realizada com sucesso!')).toHaveCount(0);
  await page.waitForTimeout(1_000);
  expect(await contar('SELECT COUNT(*) AS n FROM rh_candidates WHERE email = ?', [email])).toBe(0);
  vigia.conferir();
  await ctx.close();
});

test('web2-05: a denúncia com anexo mostra a barra do envio (sem porcentagem) e o "Cancelar envio"', async ({
  page,
}) => {
  test.slow();
  const vigia = vigiar(page);
  await entrarC(page, 'outro');
  const aoAbrir = page.waitForResponse((r) => r.url().endsWith('/api/rh/denuncias/bilhete'));
  await page.goto('/app/canal/denuncia');
  await aoAbrir;
  const assunto = `Assunto da revisão 2 cancelada ${sufixo}`;
  await preencherDenuncia(page, assunto);
  await page
    .getByRole('form', { name: 'Abrir denúncia anônima' })
    .getByLabel('Anexo (opcional)')
    .setInputFiles(pdfGrande('anexo.pdf'));
  await redeLenta(page);
  await page.getByRole('button', { name: /Enviar denúncia/ }).click();
  const barra = page.getByRole('progressbar', { name: 'Envio' });
  await expect(barra).toBeVisible();
  // Sem porcentagem: o fetch não informa o progresso da subida (XR245).
  await expect(barra).not.toHaveAttribute('aria-valuenow', /.*/);
  await page.getByRole('button', { name: 'Cancelar envio' }).click();
  await expect(page.getByRole('alert')).toContainText('Envio cancelado.');
  await expect(page.getByText('Denúncia registrada')).toHaveCount(0);
  await page.waitForTimeout(1_000);
  expect(await contar('SELECT COUNT(*) AS n FROM rh_complaints WHERE subject = ?', [assunto])).toBe(0);
  vigia.conferir();
});

test('web2-06: os grupos de opções da pesquisa têm o nome da pergunta', async ({ page }) => {
  const b = abrirBanco();
  const titulo = `E2E c Revisão 2 nomes ${sufixo}`;
  const PERGUNTAS = {
    rating: 'Nota fictícia da revisão 2',
    scale: 'Escala fictícia da revisão 2',
    yes_no: 'Sim ou não fictício da revisão 2',
  } as const;
  let id: number;
  try {
    const [r] = (await b.pool.query(
      `INSERT INTO rh_surveys (title, description, type, anonymous, department_id, show_in_portal, send_email,
         status, starts_at, ends_at)
       VALUES (?, '', 'pulse', 0, NULL, 1, 0, 'ativa', CURDATE() - INTERVAL 1 DAY, CURDATE() + INTERVAL 30 DAY)`,
      [titulo],
    )) as unknown as [{ insertId: number }];
    id = r.insertId;
    let ordem = 1;
    for (const [tipo, texto] of Object.entries(PERGUNTAS)) {
      await b.pool.query(
        `INSERT INTO rh_survey_questions (survey_id, question, type, required, sort_order) VALUES (?, ?, ?, 0, ?)`,
        [id, texto, tipo, ordem++],
      );
    }
  } finally {
    await b.encerrar();
  }
  try {
    const vigia = vigiar(page);
    await entrarC(page, 'func');
    await page.goto(`/app/rh/pesquisas/${id}/responder`);
    for (const texto of Object.values(PERGUNTAS)) {
      const grupo = page.getByRole('radiogroup', { name: texto });
      await expect(grupo, `radiogroup com o nome "${texto}"`).toHaveCount(1);
      expect(await grupo.getByRole('radio').count()).toBeGreaterThan(1);
    }
    // As estrelas continuam dizendo a escala (o teste da rodada 1 as acha por ela).
    await expect(page.getByRole('radiogroup', { name: 'Nota de 1 a 5' })).toHaveCount(1);
    vigia.conferir();
  } finally {
    const c = abrirBanco();
    await c.pool.query('DELETE FROM rh_surveys WHERE id = ?', [id]).finally(() => c.encerrar());
  }
});

/** O campo mostra o valor inteiro: nada a rolar nem na largura nem na altura. */
async function cabeInteiro(page: Page, seletor: string): Promise<void> {
  const m = await page.locator(seletor).evaluate((e) => ({
    valor: (e as HTMLTextAreaElement | HTMLInputElement).value.length,
    sw: e.scrollWidth,
    cw: e.clientWidth,
    sh: e.scrollHeight,
    ch: e.clientHeight,
  }));
  expect(m.valor, `${seletor} tem valor`).toBeGreaterThan(10);
  expect(m.sw, `${seletor}: largura do conteúdo ${m.sw} > ${m.cw}`).toBeLessThanOrEqual(m.cw);
  expect(m.sh, `${seletor}: altura do conteúdo ${m.sh} > ${m.ch}`).toBeLessThanOrEqual(m.ch);
}

test('web2-07: a 390 px a chave da denúncia e o código da candidatura aparecem inteiros', async ({
  page,
  browser,
}) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  const vigia = vigiar(page);
  await entrarC(page, 'outro');
  const aoAbrir = page.waitForResponse((r) => r.url().endsWith('/api/rh/denuncias/bilhete'));
  await page.goto('/app/canal/denuncia');
  await aoAbrir;
  await preencherDenuncia(page, `Assunto da revisão 2 celular ${sufixo}`);
  await page.getByRole('button', { name: /Enviar denúncia/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Denúncia registrada' })).toBeVisible();
  expect(await page.getByLabel('Chave de acompanhamento').inputValue()).toMatch(/^[0-9a-f]{32}$/);
  await cabeInteiro(page, '#den-protocolo');
  await cabeInteiro(page, '#den-chave');
  vigia.conferir();

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const p = await ctx.newPage();
  const vigiaPublico = vigiar(p);
  await p.goto(`/app/publico/rh/vagas/${idVaga}`);
  const form = p.getByRole('form', { name: 'Formulário de inscrição' });
  await form.getByLabel(/^Nome Completo/).fill('Celeste Celular (e2e c)');
  await form.getByLabel(/^E-mail/).fill(`e2e.c.r2.celular.${sufixo}@example.com`);
  await form.getByLabel(/Li e concordo com a/).check();
  await p.waitForTimeout(3_200);
  await form.getByRole('button', { name: 'Enviar Candidatura' }).click();
  await expect(p.getByText('Inscrição realizada com sucesso!')).toBeVisible();
  expect(await p.getByLabel('Seu código de acompanhamento:').inputValue()).toMatch(/^[0-9a-f]{32,}$/);
  await cabeInteiro(p, '#cand-token');
  vigiaPublico.conferir();
  await ctx.close();
});
