/**
 * RH parte (c), revisão 1 (web1-01, web1-02): as páginas sem o shell — o
 * canal de denúncias (abrir e acompanhar) e as públicas do recrutamento
 * (vagas, candidatura, acompanhamento, política de privacidade) — e o
 * "Copiar" do link público da vaga passam pelo tema que a Aparência publica
 * no modo escuro e no "seguir o aparelho" com o aparelho escuro, em 1280 e
 * em 390 px, sem texto abaixo de 4,5:1 (3:1 no texto grande). Antes: o
 * título "Canal de denúncias" a 1,24:1 (branco do navbar-dark sobre o fundo
 * claro que o .bg-dark ganha no escuro), o "Acompanhar Candidatura"
 * (btn-outline-light) e os links do conteúdo fora da camada de contraste.
 * Na junção da etapa 6c (com o portal.css da 6b), o modo claro entrou no
 * laço: as mesmas páginas passam nos três modos, como as telas com shell da
 * parte (c) no aparencia-juncao.spec.ts. Na revisão da junção (rev6c-01)
 * entrou o recibo que a tela mostra depois do envio (só no estado da tela,
 * XR201): o cabeçalho "Denúncia registrada" (verde sobre o cabeçalho branco
 * do cartão) ficava a 3,44:1 no escuro e no automático com o aparelho escuro.
 * A denúncia enviada para isso é apagada no fim pelo protocolo.
 *
 * Muda a marca do banco do e2e (theme_mode): roda no projeto `exclusivos` (o
 * nome começa por "aparencia"), guarda a marca antes e a devolve no fim.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { devolverAparencia, gravarChaveDaMarca, guardarAparencia, marcaPadrao } from './apoio/aparencia';
import { abrirBanco } from './apoio/banco';
import { abaixoDoMinimo, medirContraste } from './apoio/contraste';
import { entrarC, idsRhC } from './apoio/rhParteC';
import { entrar, vigiar } from './apoio/telas';

const banco = abrirBanco();
const sufixo = Date.now().toString(36);
const VAGA = `E2E c Vaga do contraste ${sufixo}`;
let idVaga = 0;
/** Protocolos das denúncias enviadas para medir o recibo (apagadas no afterAll). */
const protocolos: string[] = [];

test.beforeAll(async () => {
  await guardarAparencia(banco.pool);
  await marcaPadrao(banco.pool);
  const ids = await idsRhC(banco.pool);
  const [r] = (await banco.pool.query(
    `INSERT INTO rh_recruitment_jobs (title, description, requirements, department_id, status)
     VALUES (?, 'Descrição fictícia da vaga.', 'Requisito fictício.', ?, 'aberta')`,
    [VAGA, ids.departamentos.comunicacao],
  )) as unknown as [{ insertId: number }];
  idVaga = r.insertId;
});

test.afterAll(async () => {
  try {
    await banco.pool.query('DELETE FROM rh_recruitment_jobs WHERE id = ?', [idVaga]);
    for (const protocolo of protocolos)
      await banco.pool.query('DELETE FROM rh_complaints WHERE protocol = ?', [protocolo]);
    await devolverAparencia(banco.pool);
  } finally {
    await banco.encerrar();
  }
});

const MODOS = [
  { modo: 'claro', aparelho: 'light' },
  { modo: 'escuro', aparelho: 'light' },
  { modo: 'auto', aparelho: 'dark' },
] as const;

/** Abre a página e mede em 1280 e em 390 px; devolve as peças abaixo do mínimo. */
async function medir(page: Page, caminho: string, espera: string): Promise<string[]> {
  const falhas: string[] = [];
  for (const largura of [1280, 390]) {
    await page.setViewportSize({ width: largura, height: 900 });
    await page.goto(caminho);
    await page.waitForLoadState('networkidle');
    await expect(page.locator(espera).first()).toBeVisible();
    for (const m of abaixoDoMinimo(await medirContraste(page, 'body')))
      falhas.push(`${caminho} (${largura}px): ${m.onde} ${m.razao}:1`);
  }
  return falhas;
}

/**
 * rev6c-01: envia a denúncia no formulário que o medir() deixou aberto a 390 px
 * (com o bilhete já pedido ao abrir: nenhum outro sai da cota da conta) e mede
 * o recibo a 390 e a 1280 px, sem recarregar (o recibo vive só no estado da
 * tela). Guarda o protocolo para o afterAll apagar a denúncia.
 */
async function medirRecibo(page: Page): Promise<string[]> {
  const falhas: string[] = [];
  const form = page.getByRole('form', { name: 'Abrir denúncia anônima' });
  await form.getByLabel(/^Assunto/).fill(`E2E c Contraste do recibo ${sufixo}`);
  await form.getByLabel(/^Relato/).fill('Relato fictício para medir o contraste do recibo da denúncia.');
  await form.getByRole('checkbox').check();
  await page.getByRole('button', { name: /Enviar denúncia/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Denúncia registrada' })).toBeVisible();
  protocolos.push(await page.locator('#den-protocolo').inputValue());
  for (const largura of [390, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    for (const m of abaixoDoMinimo(await medirContraste(page, 'body')))
      falhas.push(`recibo da denúncia (${largura}px): ${m.onde} ${m.razao}:1`);
  }
  return falhas;
}

async function contexto(browser: Browser, aparelho: 'light' | 'dark') {
  return browser.newContext({
    viewport: { width: 1280, height: 900 },
    colorScheme: aparelho,
    deviceScaleFactor: 1,
  });
}

for (const { modo, aparelho } of MODOS) {
  test(`canal (com o recibo), públicas do recrutamento e o "Copiar" no tema ${modo} (aparelho ${aparelho}): nada abaixo de 4,5:1`, async ({
    browser,
  }) => {
    test.slow();
    await gravarChaveDaMarca(banco.pool, 'theme_mode', modo);
    const falhas: string[] = [];

    // As públicas, sem sessão.
    const publico = await contexto(browser, aparelho);
    const vigiaPublico = vigiar(publico);
    const p = await publico.newPage();
    falhas.push(...(await medir(p, '/app/publico/rh/vagas', 'nav .navbar-brand')));
    falhas.push(...(await medir(p, `/app/publico/rh/vagas/${idVaga}`, 'form')));
    falhas.push(...(await medir(p, '/app/publico/rh/vagas/acompanhar', 'main a')));
    falhas.push(...(await medir(p, '/app/publico/rh/privacidade', 'main a')));
    vigiaPublico.conferir();
    await publico.close();

    // O canal, com a funcionária (abrir e o recibo do envio) e sem sessão (acompanhar).
    const func = await contexto(browser, aparelho);
    const vigiaFunc = vigiar(func);
    const f = await func.newPage();
    await entrarC(f, 'func');
    falhas.push(...(await medir(f, '/app/canal/denuncia', 'form')));
    falhas.push(...(await medirRecibo(f)));
    falhas.push(...(await medir(f, '/app/canal/acompanhar', 'form')));
    vigiaFunc.conferir();
    await func.close();

    // O "Copiar" do link público, no cartão da vaga (RH completo).
    const rh = await contexto(browser, aparelho);
    const vigiaRh = vigiar(rh);
    const r = await rh.newPage();
    await entrar(r, 'rhCompleto');
    for (const largura of [1280, 390]) {
      await r.setViewportSize({ width: largura, height: 900 });
      await r.goto(`/app/rh/recrutamento/${idVaga}`);
      await expect(r.getByRole('button', { name: 'Copiar' })).toBeVisible();
      for (const m of abaixoDoMinimo(await medirContraste(r, 'main')))
        falhas.push(`/app/rh/recrutamento/${idVaga} (${largura}px): ${m.onde} ${m.razao}:1`);
    }
    vigiaRh.conferir();
    await rh.close();

    expect(falhas, `textos abaixo do mínimo no tema ${modo}`).toEqual([]);
  });
}
