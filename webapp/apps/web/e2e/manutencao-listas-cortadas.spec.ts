/**
 * Manutenção (parte b) — conferência final (docs/porte-manutencao.md §18.20):
 * os avisos de lista cortada das telas.
 *
 * O servidor já é testado na integração (o campo `cortada` e o `total` de cada
 * lista com teto, seg1-02/DM114, e as listas das 200 execuções mais recentes);
 * faltava ver a TELA dizer isso à pessoa. Aqui a resposta verdadeira da API
 * passa pelo navegador com `cortada: true` (e um total maior) e cada tela tem
 * de mostrar o aviso com os números certos, no texto das mensagens do módulo:
 *
 *  - "Mostrando N de T <coisas> (o limite de tamanho da lista)…" em Planos
 *    Preventivos, Calibração, Checklists de Limpeza, Rotas de Inspeção e nas
 *    três listas do Relatório ANVISA;
 *  - "Mostrando as 200 mais recentes…" nas execuções de Limpeza e Inspeções.
 *
 * Sem o service worker: com ele no meio, page.route não vê o pedido da página.
 */
import { expect, test, type Page } from '@playwright/test';
import { Manutencao } from '@unificar/shared';
import { entrar, vigiar } from './apoio/telas';

const G = Manutencao.MENSAGENS_GESTAO_MANUTENCAO;
const A_MAIS = 4321;

type Corpo = Record<string, unknown> & { itens?: unknown[] };

/**
 * Faz o GET de `caminho` (sem contar a busca) voltar com o corpo mudado por
 * `mudar`; devolve uma função que diz quantas linhas a resposta trouxe.
 */
async function cortar(page: Page, caminho: string, mudar: (corpo: Corpo) => void): Promise<() => number> {
  let linhas = -1;
  await page.route(
    (url) => url.pathname.endsWith(`/api${caminho}`),
    async (rota) => {
      if (rota.request().method() !== 'GET') return rota.fallback();
      const resposta = await rota.fetch();
      const corpo = (await resposta.json()) as Corpo;
      linhas = Array.isArray(corpo.itens) ? corpo.itens.length : -1;
      mudar(corpo);
      await rota.fulfill({ response: resposta, json: corpo });
    },
  );
  return () => linhas;
}

const comTeto = (corpo: Corpo) => {
  corpo.cortada = true;
  corpo.total = (corpo.itens?.length ?? 0) + A_MAIS;
};

const LISTAS_COM_TETO = [
  { tela: '/app/manutencao/preventivas', api: '/manutencao/preventivas', coisas: 'planos' },
  { tela: '/app/manutencao/calibracao', api: '/manutencao/calibracoes', coisas: 'calibrações' },
  { tela: '/app/manutencao/limpeza/checklists', api: '/manutencao/limpeza/checklists', coisas: 'checklists' },
  { tela: '/app/manutencao/inspecoes/rotas', api: '/manutencao/inspecoes/rotas', coisas: 'rotas' },
] as const;

test.describe('avisos de lista cortada (parte b)', () => {
  test.use({ serviceWorkers: 'block' });

  for (const caso of LISTAS_COM_TETO) {
    test(`${caso.tela}: sem corte nada; no teto diz quantas mostra de quantas`, async ({ page }) => {
      const vigia = vigiar(page);
      await entrar(page, 'manGestor');
      const corte = { ligado: false };
      const linhas = await cortar(page, caso.api, (corpo) => {
        if (corte.ligado) comTeto(corpo);
      });
      const aviso = page.getByRole('status').filter({ hasText: 'o limite de tamanho da lista' });
      // A resposta como veio (sem corte): a tela não avisa nada.
      await page.goto(caso.tela);
      await expect.poll(linhas).toBeGreaterThanOrEqual(0);
      await page.waitForLoadState('networkidle');
      await expect(aviso).toHaveCount(0);
      // A mesma lista no teto: o aviso com os números da resposta.
      corte.ligado = true;
      await page.reload();
      await expect(aviso).toBeVisible();
      const n = linhas();
      await expect(aviso).toHaveText(G.listaInteiraCortada(n, n + A_MAIS, caso.coisas));
      vigia.conferir();
    });
  }

  for (const caso of [
    { tela: '/app/manutencao/limpeza', api: '/manutencao/limpeza/execucoes' },
    { tela: '/app/manutencao/inspecoes', api: '/manutencao/inspecoes' },
  ] as const) {
    test(`${caso.tela}: passou de 200 execuções, avisa que mostra as mais recentes`, async ({ page }) => {
      const vigia = vigiar(page);
      await entrar(page, 'manGestor');
      await cortar(page, caso.api, (corpo) => {
        corpo.cortada = true;
      });
      await page.goto(caso.tela);
      await expect(page.getByRole('status').filter({ hasText: G.listaCortada })).toBeVisible();
      vigia.conferir();
    });
  }

  test('/app/manutencao/anvisa: cada uma das três listas no teto avisa com os seus números', async ({
    page,
  }) => {
    const vigia = vigiar(page);
    await entrar(page, 'manGestor');
    const mostradas = { calibracoesVencidas: -1, manutencoesAtrasadas: -1, semPlano: -1 };
    await cortar(page, '/manutencao/anvisa', (corpo) => {
      const totais = corpo.totais as Record<keyof typeof mostradas, number>;
      for (const k of Object.keys(mostradas) as (keyof typeof mostradas)[]) {
        mostradas[k] = (corpo[k] as unknown[]).length;
        totais[k] = mostradas[k] + A_MAIS;
      }
    });
    await page.goto('/app/manutencao/anvisa');
    const avisos = page.getByRole('status').filter({ hasText: 'o limite de tamanho da lista' });
    await expect(avisos).toHaveCount(3);
    await expect(avisos.nth(0)).toHaveText(
      G.listaInteiraCortada(
        mostradas.calibracoesVencidas,
        mostradas.calibracoesVencidas + A_MAIS,
        'calibrações vencidas',
      ),
    );
    await expect(avisos.nth(1)).toHaveText(
      G.listaInteiraCortada(
        mostradas.manutencoesAtrasadas,
        mostradas.manutencoesAtrasadas + A_MAIS,
        'manutenções atrasadas',
      ),
    );
    await expect(avisos.nth(2)).toHaveText(
      G.listaInteiraCortada(mostradas.semPlano, mostradas.semPlano + A_MAIS, 'equipamentos sem plano'),
    );
    vigia.conferir();
  });
});
