/**
 * Minha Área × service worker (etapa Deploy da parte d; docs/porte-rh-parte-d.md
 * §16). Com o service worker ativo e no controle da página, a Minha Área sai
 * do shell do precache (o mesmo index.html de qualquer tela) e os dados
 * pessoais dela — nome, CPF, e-mail, pontos, elogios, solicitações, férias,
 * vacinas — vêm só da API, que passa direto à rede (NetworkOnly) e responde
 * no-store: abrir as cinco abas e recarregar não acrescenta chave nenhuma ao
 * Cache Storage, nenhuma chave tem /api/ e nenhum corpo guardado contém um
 * dado da funcionária.
 */
import { expect, test, type Page } from '@playwright/test';
import { RH_D_E2E } from './apoio/rhParteD';
import { entrar, vigiar } from './apoio/telas';

async function chavesDoCache(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const urls: string[] = [];
    for (const nome of await caches.keys()) {
      const cache = await caches.open(nome);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls.sort();
  });
}

/** As chaves do Cache Storage cujo corpo contém algum dos textos. */
async function corposComTexto(page: Page, textos: string[]): Promise<string[]> {
  return page.evaluate(async (procurados) => {
    const achados: string[] = [];
    for (const nome of await caches.keys()) {
      const cache = await caches.open(nome);
      for (const req of await cache.keys()) {
        const resp = await cache.match(req);
        const corpo = resp ? await resp.text() : '';
        if (procurados.some((t) => corpo.includes(t))) achados.push(req.url);
      }
    }
    return achados;
  }, textos);
}

const aba = (page: Page, nome: string) =>
  page.getByRole('tablist', { name: 'Minha Área' }).getByRole('tab', { name: new RegExp(`^${nome}`) });

test('com o service worker no controle, os dados da Minha Área não entram no cache', async ({ page }) => {
  const vigia = vigiar(page);
  const F = RH_D_E2E.funcionaria;
  const pessoais = [
    F.nome,
    F.cpf,
    F.cpf.replace(/\D/g, ''),
    'helena.portal@example.com',
    RH_D_E2E.pontos[0].motivo,
    RH_D_E2E.elogio.mensagem,
  ];
  // Toda resposta da API do RH, com o Cache-Control de cada uma. No contexto e
  // não na página: com o service worker no controle, o pedido à rede é dele
  // (NetworkOnly), e o Chromium o reporta no contexto.
  const daApi: { url: string; cache: string }[] = [];
  page.context().on('response', (r) => {
    if (new URL(r.url()).pathname.startsWith('/app/api/rh/'))
      daApi.push({ url: r.url(), cache: r.headers()['cache-control'] ?? '' });
  });

  // O primeiro acesso instala o service worker (precache); recarregar o põe no controle.
  await entrar(page, 'rhFuncionaria');
  await page.goto('/app/rh/minha-area');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  const antes = await chavesDoCache(page);
  // O Workbox guarda o precache com ?__WB_REVISION__=... na chave.
  expect(antes.some((u) => new URL(u).pathname === '/app/index.html')).toBe(true);

  // A tela vem do shell em cache; os dados, da rede.
  await expect(page.getByRole('heading', { name: F.nome, level: 2 })).toBeVisible();
  await expect(page.getByText(RH_D_E2E.elogio.mensagem)).toBeVisible();
  for (const nome of ['Férias', 'Solicitações', 'Brindes', 'Vacinas', 'Início']) {
    await aba(page, nome).click();
    await expect(aba(page, nome)).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByText('Meus pontos')).toBeVisible();

  // Reabrir pelo endereço com o #hash (navegação que o service worker atende).
  await page.goto('/app/rh/minha-area#brindes');
  await expect(aba(page, 'Brindes')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Saldo disponível para troca')).toBeVisible();

  const depois = await chavesDoCache(page);
  expect(depois).toEqual(antes);
  expect(depois.filter((u) => new URL(u).pathname.includes('/api/'))).toEqual([]);
  expect(await corposComTexto(page, pessoais)).toEqual([]);

  // Os dados vieram da API (duas vezes: antes e depois de recarregar), e
  // toda resposta dela é no-store (nem o cache HTTP do navegador guarda) —
  // menos a imagem do brinde (catálogo, sem dado de pessoa), que sai com
  // `private, no-cache` e validadores (revisão 1, carga1-02; XR319).
  expect(
    daApi.filter((r) => new URL(r.url).pathname === '/app/api/rh/minha-area').length,
  ).toBeGreaterThanOrEqual(2);
  const imagemDoBrinde = (r: { url: string }) =>
    /^\/app\/api\/rh\/brindes\/\d+\/imagem$/.test(new URL(r.url).pathname);
  expect(daApi.filter((r) => !imagemDoBrinde(r) && !r.cache.includes('no-store'))).toEqual([]);
  expect(daApi.filter((r) => imagemDoBrinde(r) && r.cache !== 'private, no-cache')).toEqual([]);
  vigia.conferir();
});
