/**
 * Revisão 1 da parte 2 (Documentos: indicadores), achados de tela:
 *  - web1-01: uma nova busca que falhe (502) com a importação em andamento
 *    não desmonta a tela nem perde o resultado; o mesmo na visualização;
 *  - web1-02: Dashboard e Planos de ação seguem o foco trocado em outra aba
 *    (o seletor do topo acompanha o que o servidor aplicou);
 *  - web1-04: contraste de leitura (>= 4,5:1) nos pontos achados.
 * Revisão 2: o apoio da "volta da aba" passou a chegar ao TanStack Query
 * (web2-03) e o "Ver quais" do alerta, ao contraste (web2-02); os dois
 * `test.fixme` da rodada 1 voltaram a rodar.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { INDICADORES_SEMEADOS as SEM, idDoIndicador } from './apoio/indicadores';
import { entrar, vigiar } from './apoio/telas';
import { focarSetor } from './apoio/telasDocumentos';

async function idCcih(): Promise<number> {
  const banco = abrirBanco();
  try {
    return await idDoIndicador(banco.pool, SEM.ccih);
  } finally {
    await banco.encerrar();
  }
}

/**
 * A aba "some" e "volta" (o que o TanStack Query entende como foco da
 * janela). Revisão 2 (web2-03): o focusManager do TanStack Query ouve
 * 'visibilitychange' na WINDOW; o evento disparado no document sem
 * `bubbles` não chegava lá, e a "volta da aba" deste apoio não acontecia —
 * por isso o e2e de web1-01 passava até sem a correção e o de web1-02 não
 * montava. Agora o evento sobe do document até a window, como o do navegador.
 */
async function voltarParaAba(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const estado of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', { value: estado, configurable: true });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    }
  });
}

/** O contraste do texto com o primeiro fundo opaco atrás dele (WCAG 2.1). */
async function contraste(el: Locator): Promise<number> {
  return el.evaluate((no) => {
    const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    let fundo: number[] = [255, 255, 255];
    for (let e: Element | null = no; e; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c.length >= 3 && (c.length < 4 || c[3]! > 0.5)) {
        fundo = c.slice(0, 3);
        break;
      }
    }
    const [a, b] = [lum(rgba(getComputedStyle(no).color).slice(0, 3)), lum(fundo)].sort((x, y) => y - x);
    return (a! + 0.05) / (b! + 0.05);
  });
}

// Revisão 2 (web2-03): sem o service worker. Com ele, a busca da página passa
// pelo fetch do worker, que o page.route não intercepta: o 502 de teste não
// acontecia e a contagem ficava em 0 mesmo quando a tela buscava de novo —
// o teste não provava o defeito.
test.describe('web1-01', () => {
  test.use({ serviceWorkers: 'block' });

  test('web1-01: na importação, a busca de fundo que falha não desmonta a tela nem perde o resultado', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'indGestor');
    const id = await idCcih();
    await page.goto(`/app/documentos/indicadores/${id}/importar`);
    await expect(page.getByRole('heading', { level: 1, name: 'Importar Dados' })).toBeVisible();

    // Daqui em diante, a leitura dos dados da tela falha; o envio demora.
    let buscas = 0;
    await page.route(`**/api/documentos/indicadores/${id}/importacao`, async (rota) => {
      if (rota.request().method() === 'GET') {
        buscas++;
        return rota.fulfill({ status: 502, contentType: 'text/plain', body: 'falha de teste' });
      }
      await new Promise((r) => setTimeout(r, 1500));
      return rota.continue();
    });
    // Só linhas recusadas: nada é gravado no indicador semeado.
    await page.getByLabel('Arquivo CSV').setInputFiles({
      name: 'falhas.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('data;valor\nxx;1\n', 'utf8'),
    });
    await page.getByRole('button', { name: 'Importar' }).click();
    await voltarParaAba(page);
    const resultado = page.locator('.alert-warning').filter({ hasText: 'lançamentos importados' });
    await expect(resultado).toContainText('0 lançamentos importados de 1 linhas.');
    await expect(resultado).toContainText('Linha 2: data inválida.');
    await voltarParaAba(page);
    await page.waitForTimeout(500);
    await expect(resultado).toBeVisible();
    await expect(page.getByLabel('Arquivo CSV')).toBeVisible();
    expect(buscas).toBe(0);
    vigia.permitir(/502|falha de teste/);
    vigia.conferir();
  });

  test('web1-01: na visualização, a busca de fundo que falha mantém a tela', async ({ page }) => {
    await entrar(page, 'indAnalista');
    const id = await idCcih();
    await page.goto(`/app/documentos/indicadores/${id}`);
    await expect(page.getByRole('heading', { level: 1, name: SEM.ccih })).toBeVisible();
    let buscas = 0;
    await page.route(`**/api/documentos/indicadores/${id}`, (rota) => {
      if (rota.request().method() !== 'GET') return rota.continue();
      buscas++;
      return rota.fulfill({ status: 502, contentType: 'text/plain', body: 'falha de teste' });
    });
    await voltarParaAba(page);
    await page.waitForTimeout(800);
    await expect(page.getByRole('heading', { level: 1, name: SEM.ccih })).toBeVisible();
    await expect(page.getByRole('table', { name: /Histórico/ })).toBeVisible();
    // Revisão 2 (web2-03): com o apoio corrigido, a volta da aba chega ao
    // TanStack Query; sem `refetchOnWindowFocus: false` a visualização buscaria.
    expect(buscas).toBe(0);
  });
});

// Revisão 2 (web2-03): ficou como `test.fixme` na rodada 1 porque o apoio
// voltarParaAba não chegava ao TanStack Query (evento sem `bubbles`), não
// por causa da validade das consultas.
test('web1-02: Dashboard e Planos de ação acompanham o foco trocado em outra aba', async ({ context }) => {
  const a = await context.newPage();
  await entrar(a, 'indAnalista');
  await a.goto('/app/documentos');
  await expect(a.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  const b = await context.newPage();
  await b.goto('/app/documentos/indicadores');
  try {
    await focarSetor(b, 'Enfermagem (ENF)');
    // A aba A volta a ter foco: o Dashboard busca de novo e o topo acompanha.
    // Sem recarregar: o seletor do topo (consulta com 30 s de validade) só
    // acompanha porque o Dashboard confere o foco que o servidor aplicou.
    const painel = a.waitForResponse((r) => r.url().endsWith('/api/documentos/painel'));
    await voltarParaAba(a);
    await painel;
    await expect(a.getByLabel('Setor em foco:').locator('option:checked')).toHaveText('Enfermagem (ENF)');

    // Correção das correções: nos planos, o foco trocado em B é um setor (não
    // "todos"): um setorEmFocoId fixo em 0 deixaria o topo em "Todos os
    // setores" com a lista filtrada pela Enfermagem — e o teste falharia.
    await focarSetor(b, 'Todos os setores');
    await a.goto('/app/documentos/planos-de-acao');
    await expect(a.getByLabel('Setor em foco:').locator('option:checked')).toHaveText('Todos os setores');
    await focarSetor(b, 'Enfermagem (ENF)');
    const planos = a.waitForResponse((r) => r.url().includes('/api/documentos/planos-de-acao'));
    await voltarParaAba(a);
    await planos;
    await expect(a.getByLabel('Setor em foco:').locator('option:checked')).toHaveText('Enfermagem (ENF)');
  } finally {
    await focarSetor(b, 'Todos os setores');
  }
});

// Revisão 2 (web2-02): o ponto que falhava era o "Ver quais" (4,46:1): a cor
// --portal-danger-text é calculada para o --portal-danger-soft, e o alerta
// ainda usava o fundo do Bootstrap (#f8d7da); os alertas de estado passaram a
// usar as cores da marca, como o assets/core/app.css do PHP.
test('web1-04: contraste de leitura nos selos, no "Ver quais", nos códigos e nas linhas atrasadas', async ({
  page,
}) => {
  await entrar(page, 'indGestor');
  await page.goto('/app/documentos/indicadores/modelos');
  const selo = page.locator('.badge.text-bg-info, .badge.bg-info').first();
  await expect(selo).toBeVisible();
  expect(await contraste(selo)).toBeGreaterThanOrEqual(4.5);

  await page.goto('/app/documentos/indicadores');
  const verQuais = page
    .getByRole('link', { name: 'Ver quais' })
    .or(page.getByRole('button', { name: 'Ver quais' }));
  await expect(verQuais.first()).toBeVisible();
  expect(await contraste(verQuais.first())).toBeGreaterThanOrEqual(4.5);

  await page.goto(`/app/documentos/indicadores/${await idCcih()}/importar`);
  for (const codigo of await page.locator('.card code').all()) {
    expect(await contraste(codigo)).toBeGreaterThanOrEqual(4.5);
  }

  await page.goto('/app/documentos/planos-de-acao');
  const atrasada = page.locator('tr.table-danger').first();
  await expect(atrasada).toBeVisible();
  for (const t of await atrasada.locator('.text-muted').all()) {
    expect(await contraste(t)).toBeGreaterThanOrEqual(4.5);
  }
});
