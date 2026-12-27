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
 * - Fontes empacotadas (docs/porte-aparencia.md §4, item 1; XA1 — padrão a
 *   confirmar pelo dono): os woff2 das cinco fontes da web saem dos
 *   pacotes @fontsource para `{BASE}/fontes/`, nunca do Google Fonts. Ficam
 *   fora do precache do service worker (só a fonte escolhida é baixada, sob
 *   demanda, com o cache do HTTP).
 * - Folhas da marca (XA5): `marca-sessao.css` e `css-livre.css` entram no
 *   <head> DEPOIS do CSS do build — o `:root` da marca precisa vencer o do
 *   Bootstrap e o retrato padrão do portal.css, como no PHP (o bloco de
 *   variáveis vem depois do app.css) — e o `tema-inicial.js` aplica o tema e
 *   o menu recolhido guardados no navegador antes da primeira pintura.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { arquivosDasFontes } from '../../packages/shared/src/aparencia/fontes';

const basePath = process.env.BASE_PATH ?? '/app';
const base = `${basePath}/`;
const api = process.env.API_URL ?? 'http://127.0.0.1:3000';
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Os woff2 das fontes empacotadas, copiados dos pacotes @fontsource (XA1). */
function fontesEmpacotadas(): Plugin {
  const pasta = fileURLToPath(new URL('./node_modules/', import.meta.url));
  const ler = (pacote: string, arquivo: string) => readFileSync(`${pasta}${pacote}/files/${arquivo}`);
  const arquivos = arquivosDasFontes();
  return {
    name: 'unificar:fontes-empacotadas',
    configureServer(servidor) {
      servidor.middlewares.use(`${base}fontes/`, (req, res, seguir) => {
        const nome = (req.url ?? '').replace(/^\//, '').split('?')[0];
        const f = arquivos.find((a) => a.arquivo === nome);
        if (!f) return seguir();
        res.setHeader('content-type', 'font/woff2');
        res.end(ler(f.pacote, f.arquivo));
      });
    },
    generateBundle() {
      // Arquivo que falta quebra o build: a folha da marca aponta para ele.
      for (const f of arquivos) {
        this.emitFile({ type: 'asset', fileName: `fontes/${f.arquivo}`, source: ler(f.pacote, f.arquivo) });
      }
    },
  };
}

/** As folhas da marca e o tema inicial, por último no <head> (depois do CSS do build). */
function folhasDaMarca(): Plugin {
  const tags =
    `    <link id="portal-marca" rel="stylesheet" href="${base}marca-sessao.css" />\n` +
    `    <link id="portal-css-livre" rel="stylesheet" href="${base}css-livre.css" />\n` +
    `    <script src="${base}tema-inicial.js"></script>\n`;
  return {
    name: 'unificar:folhas-da-marca',
    transformIndexHtml: { order: 'post', handler: (html) => html.replace('</head>', `${tags}  </head>`) },
  };
}

export default defineConfig({
  base,
  plugins: [
    react(),
    fontesEmpacotadas(),
    folhasDaMarca(),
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
        // As fontes da marca: só a escolhida é baixada, quando a folha pede.
        globIgnores: ['fontes/**'],
        navigateFallback: `${base}index.html`,
        navigateFallbackDenylist: [
          new RegExp(`^${escapar(basePath)}/api/`),
          /manifest\.webmanifest$/,
          /\.(css|js)$/,
        ],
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
      // As folhas da marca e o tema inicial (contexto estático da API).
      [`${basePath}/marca.css`]: { target: api },
      [`${basePath}/marca-sessao.css`]: { target: api },
      [`${basePath}/css-livre.css`]: { target: api },
      [`${basePath}/tema-inicial.js`]: { target: api },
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
    rolldownOptions: {
      treeshake: {
        // Os módulos do packages/shared não fazem nada ao carregar (só
        // constantes, funções e esquemas do zod). Sem esta regra, cada
        // esquema criado no topo do arquivo conta como efeito, e o barril do
        // `RH` levava os contratos de todas as telas para o pacote principal,
        // que está perto do teto de 2 MiB do precache do service worker. Com
        // ela, o contrato que só uma tela sob demanda usa vai para o pedaço
        // dessa tela (docs/porte-rh-parte-d.md §15.4). Só o build da web: o
        // da API (esbuild) continua como estava.
        moduleSideEffects: [{ test: /\/packages\/shared\/src\//, sideEffects: false }],
      },
    },
  },
});
