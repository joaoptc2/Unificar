/*
 * Plataforma Unificada — service worker de DESREGISTRO (contingência R2, só
 * até a manhã de D+1; webapp/docs/migracao-total.md §8.12, passo 8).
 * Servido em /app/sw.js pelo Nginx do modo PHP (unificar-r2.conf) no lugar
 * do service worker do app: instala na hora, apaga os caches do app, se
 * desregistra e recarrega as abas abertas, que pedem /app/ de novo à rede e
 * caem no portal (o PHP). Sem "fetch": nada é respondido do cache.
 * versao: r2-desregistrar-1
 */
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    (async () => {
      const nomes = await caches.keys();
      await Promise.all(nomes.map((nome) => caches.delete(nome)));
      await self.registration.unregister();
      const abas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const aba of abas) {
        aba.navigate(aba.url).catch(() => undefined);
      }
    })(),
  );
});
