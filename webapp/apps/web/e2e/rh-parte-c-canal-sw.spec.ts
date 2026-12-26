/**
 * Canal de denúncias × service worker (etapa Deploy da parte c;
 * docs/porte-rh-parte-c.md §16, XR205). Com o service worker ativo e no
 * controle da página, as telas do canal saem do shell do precache (o mesmo
 * index.html de qualquer tela, sem nada do canal) e nada do canal entra no
 * cache: nenhuma chave com /canal/ nem /api/ (o pedido sem rastro passa
 * direto à rede, NetworkOnly), e abrir as duas telas e consultar não
 * acrescenta chave nenhuma.
 */
import { expect, test, type Page } from '@playwright/test';
import { entrarC } from './apoio/rhParteC';
import { vigiar } from './apoio/telas';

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

test('com o service worker no controle, as telas e as respostas do canal não entram no cache', async ({
  page,
}) => {
  const vigia = vigiar(page);
  // A chave errada volta como recusa da consulta (o navegador a escreve no console).
  vigia.permitir(/status of 422 .*\/api\/sem-rastro\/rh\/denuncias\/consulta/);

  // A abertura pede o bilhete da sessão (só a tela de acompanhar é sem conta):
  // entra como a funcionária. O primeiro acesso instala o service worker
  // (precache); recarregar o põe no controle.
  await entrarC(page, 'func');
  await page.goto('/app/canal/acompanhar');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  const antes = await chavesDoCache(page);
  // O Workbox guarda o precache com ?__WB_REVISION__=... na chave.
  expect(antes.some((u) => new URL(u).pathname === '/app/index.html')).toBe(true);

  // A tela vem do shell em cache; a consulta vai à rede e volta recusada.
  const form = page.getByRole('form', { name: 'Acompanhar denúncia' });
  await form.getByLabel('Protocolo').fill('DEN-2026-ABC123');
  await form.getByLabel('Chave').fill('0'.repeat(32));
  await form.getByRole('button', { name: 'Consultar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Protocolo ou chave não conferem.');

  // A outra tela, aberta direto (navegação que o service worker atende).
  await page.goto('/app/canal/denuncia');
  await expect(page.getByRole('form', { name: 'Abrir denúncia anônima' })).toBeVisible();

  const depois = await chavesDoCache(page);
  expect(depois).toEqual(antes);
  expect(depois.filter((u) => /\/canal\/|\/api\//.test(new URL(u).pathname))).toEqual([]);
  vigia.conferir();
});
