/**
 * Revisão 2 da parte 2 (Documentos: indicadores), achados de tela:
 *  - web2-01: o link "CSV" aberto com a sessão encerrada em outra aba vai à
 *    entrada (com a volta para a visualização), em vez do JSON 401 na aba;
 *  - web2-04: a 390 px, palavras longas sem espaço (categoria, unidade,
 *    rótulo e unidade de variável, nome) não fazem a página rolar de lado na
 *    lista, na visualização, no lançamento e nos planos de ação.
 * web2-02 e web2-03 estão em documentos-revisao1-parte2.spec.ts (o contraste
 * de web1-04 e o foco de web1-01/web1-02).
 */
import { expect, test, type Page } from '@playwright/test';
import { abrirBanco } from './apoio/banco';
import { idDoSetor } from './apoio/documentos';
import { INDICADORES_SEMEADOS as SEM, idDoIndicador } from './apoio/indicadores';
import { chamarApi, entrar, semRolagemHorizontal, unico } from './apoio/telas';

async function ids(): Promise<{ ccih: number; qualidade: number }> {
  const banco = abrirBanco();
  try {
    return {
      ccih: await idDoIndicador(banco.pool, SEM.ccih),
      qualidade: await idDoSetor(banco.pool, 'Qualidade'),
    };
  } finally {
    await banco.encerrar();
  }
}

test('web2-01: o CSV com a sessão encerrada em outra aba vai à entrada e volta à visualização', async ({
  context,
}) => {
  const { ccih } = await ids();
  const a = await context.newPage();
  await entrar(a, 'indGestor');
  await a.goto(`/app/documentos/indicadores/${ccih}`);
  await expect(a.getByRole('heading', { level: 1, name: SEM.ccih })).toBeVisible();
  // Nome exato: "Importar CSV" também é um link na mesma barra.
  const csv = a.getByRole('link', { name: 'CSV', exact: true });
  await expect(csv).toBeVisible();

  // Na aba B (mesma sessão), Sair.
  const b = await context.newPage();
  await b.goto('/app/');
  expect((await chamarApi(b, 'POST', '/auth/logout')).status).toBe(200);
  await b.close();

  // A aba A ainda mostra a tela; o clique no CSV é uma navegação do navegador.
  // Antes: a aba mostrava {"erro":"sessao",...} (401 em JSON).
  await csv.click();
  await expect(a).toHaveURL(
    (u) => u.pathname === '/app/entrar' && u.searchParams.get('volta') === `/documentos/indicadores/${ccih}`,
  );
  await expect(a.getByLabel('CPF, e-mail ou usuário')).toBeVisible();
});

test.describe('web2-04: a 390 px, palavras longas não fazem a página rolar de lado', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

  test('lista, visualização, lançamento e planos de ação', async ({ page }) => {
    const { qualidade } = await ids();
    await entrar(page, 'indGestor');
    // Os tetos das colunas: unidade 50, categoria 100, rótulo 150 (LIMITES_INDICADOR).
    const longa = (letra: string, n = 70) => letra.repeat(n);
    const nome = `${unico('Longo')} ${longa('N')}`;
    const categoria = `E2ECat${longa('C')}`;
    const r = await chamarApi(page, 'POST', '/documentos/indicadores', {
      nome,
      periodicidade: 'monthly',
      unidade: longa('U', 48),
      meta: '10',
      direcao: 'higher_better',
      tolerancia: '0',
      formula: 'a',
      tipoGrafico: 'line',
      categoria,
      casas: '1',
      descricao: longa('D'),
      setorId: String(qualidade),
      variaveis: [{ codigo: 'a', rotulo: longa('R'), unidade: longa('V', 48) }],
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const id = (r.json as { id: number }).id;
    try {
      const lancou = await chamarApi(page, 'POST', `/documentos/indicadores/${id}/lancamentos`, {
        data: '2026-01-01',
        observacoes: longa('O'),
        valoresVariaveis: { a: '12' },
      });
      expect(lancou.status, JSON.stringify(lancou.json)).toBe(200);
      const acao = await chamarApi(page, 'POST', '/documentos/planos-de-acao', {
        indicadorId: String(id),
        titulo: longa('T'),
        descricao: longa('E'),
        responsavel: longa('P'),
        tipo: 'corrective',
        prazo: '',
      });
      expect(acao.status, JSON.stringify(acao.json)).toBe(200);

      const conferir = async (caminho: string, pronto: (p: Page) => Promise<void>) => {
        await page.goto(caminho);
        await pronto(page);
        // Antes: a lista rolava (categoria e unidade), a visualização (tabela de
        // configuração e variáveis) e o lançamento (rótulo da variável).
        await semRolagemHorizontal(page);
      };
      await conferir(
        `/app/documentos/indicadores?busca=${encodeURIComponent(nome.slice(0, 30))}`,
        async (p) => {
          await expect(p.getByRole('heading', { level: 2, name: categoria })).toBeVisible();
        },
      );
      await conferir(`/app/documentos/indicadores/${id}`, async (p) => {
        await expect(p.getByRole('heading', { level: 1 })).toContainText(longa('N'));
        await expect(p.getByText(longa('R')).first()).toBeAttached();
      });
      await conferir(`/app/documentos/indicadores/${id}/lancamento`, async (p) => {
        await expect(p.getByText(longa('R')).first()).toBeVisible();
      });
      await conferir(`/app/documentos/planos-de-acao?indicador=${id}`, async (p) => {
        await expect(p.getByText(longa('T')).first()).toBeVisible();
      });
    } finally {
      await chamarApi(page, 'DELETE', `/documentos/indicadores/${id}`);
    }
  });
});
