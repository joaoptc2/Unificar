/**
 * Vite do PWA.
 *
 * - base = BASE_PATH (/app nesta fase): o app novo vive sob um prefixo e o
 *   PHP fica com o resto do domínio.
 * - Em dev, /app/api e o manifesto vão por proxy para a API (porta 3000), na
 *   mesma origem do navegador — o cookie de sessão e a checagem de Origin
 *   funcionam como em produção.
 * - Service worker (vite-plugin-pwa/Workbox): precache SÓ do shell e dos
 *   estáticos. Nada de /api é guardado: NetworkOnly para a API e a API
 *   responde Cache-Control: no-store. O manifesto vem da API (nome e cor da
 *   marca), por isso manifest: false aqui.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const basePath = process.env.BASE_PATH ?? '/app';
const base = `${basePath}/`;
const api = process.env.API_URL ?? 'http://127.0.0.1:3000';
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      // "prompt": o worker novo espera; a tela oferece "Atualizar" e só então
      // manda o SKIP_WAITING e recarrega — nunca no meio de uma edição. Com
      // "autoUpdate" e injectRegister: false, o plugin não liga o skipWaiting
      // e ninguém mandava a mensagem: a versão nova só valia depois de fechar
      // todas as abas (web-11).
      registerType: 'prompt',
      injectRegister: false,
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2}'],
        navigateFallback: `${base}index.html`,
        navigateFallbackDenylist: [new RegExp(`^${escapar(basePath)}/api/`), /manifest\.webmanifest$/],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Expressão regular, e não função: o Workbox copia o padrão para
            // dentro do sw.js, onde as variáveis deste arquivo não existem.
            urlPattern: new RegExp(`^https?://[^/]+${escapar(basePath)}/api/`),
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      [`${basePath}/api`]: { target: api },
      [`${basePath}/manifest.webmanifest`]: { target: api },
    },
  },
  build: {
    // "hidden": os .map são gerados (para depurar um erro de produção com o
    // build em mãos), mas o JS não aponta para eles, e a publicação não os
    // copia nem a API os serve (pdf-08: o código-fonte com os comentários
    // saía sem login em /app/assets/*.map).
    sourcemap: 'hidden',
    // As fontes do Bootstrap Icons entram como arquivo (font-src 'self'),
    // nunca como data: embutido no CSS.
    assetsInlineLimit: 0,
  },
});
