/**
 * Contexto ESTÁTICO — o shell do PWA em produção, sob o BASE_PATH.
 *
 * Em desenvolvimento quem serve o web é o Vite (com proxy de /api); em
 * produção a API serve o build (WEB_DIST) — um processo só para o Nginx
 * apontar. @fastify/static entra só como motor de envio (serve: false): as
 * rotas são declaradas aqui, com config.public, e passam pela mesma
 * negação por padrão de todas as outras.
 *
 * Cache: arquivos com hash no nome (assets/) são imutáveis; index.html, o
 * service worker e o manifesto revalidam sempre — é assim que uma versão
 * nova chega ao celular de quem instalou o app.
 */
import { stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { exigirRotaPublica } from './acesso';
import { carregarMarca, PADROES } from '../nucleo/marca';
import { NAO_ENCONTRADO_API } from '../tipos';

async function arquivoExiste(caminho: string): Promise<boolean> {
  try {
    return (await stat(caminho)).isFile();
  } catch {
    return false;
  }
}

export const contextoEstatico: FastifyPluginAsyncZod = async (app) => {
  const { config, banco } = app.deps;
  const base = config.BASE_PATH;
  app.addHook('onRoute', exigirRotaPublica);
  // Nada sob o /app é para buscadores (seg-07): o shell abre a cópia
  // pública com o token na URL e o título do documento na aba (D15).
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-robots-tag', 'noindex, nofollow');
  });

  /**
   * Manifesto do PWA gerado a partir da marca (como Branding::manifest no
   * PHP): trocar o nome ou a cor em Administração > Aparência muda o app
   * instalado, sem rebuild.
   */
  app.get('/manifest.webmanifest', { config: { public: true } }, async (_req, reply) => {
    const marca = await carregarMarca(banco.db, config.APP_NAME, null);
    reply.header('content-type', 'application/manifest+json; charset=utf-8');
    reply.header('cache-control', 'no-cache');
    return {
      name: marca.nome,
      short_name: marca.nomeCurto,
      start_url: `${base}/`,
      scope: `${base}/`,
      display: 'standalone',
      background_color: marca.variaveis['--portal-body-bg'] ?? PADROES.body_bg,
      theme_color: marca.corTema,
      lang: 'pt-BR',
      dir: 'ltr',
      icons: [
        { src: `${base}/icones/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: `${base}/icones/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: `${base}/icones/maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    };
  });

  if (!config.WEB_DIST) return;
  const raiz = resolve(config.WEB_DIST);
  await app.register(fastifyStatic, { root: raiz, serve: false });

  const enviar = (reply: FastifyReply, relativo: string) => {
    const imutavel = relativo.startsWith('assets/');
    reply.header('cache-control', imutavel ? 'public, max-age=31536000, immutable' : 'no-cache');
    return reply.sendFile(relativo, { cacheControl: false });
  };

  app.get('/', { config: { public: true } }, async (_req, reply) => enviar(reply, 'index.html'));

  app.get<{ Params: { '*': string } }>('/*', { config: { public: true } }, async (req, reply) => {
    const pedido = req.params['*'];
    // "/app/api" sem nada depois: o curinga da API (servidor.ts) cuida de
    // "/app/api/..."; este é o único caminho de API que chega aqui. Nunca o
    // shell no lugar de uma resposta de API.
    if (pedido === 'api' || pedido.startsWith('api/')) {
      return reply.code(404).header('cache-control', 'no-store').send(NAO_ENCONTRADO_API);
    }
    const naoEncontrado = () =>
      reply
        .code(404)
        .header('cache-control', 'no-store')
        .type('text/plain; charset=utf-8')
        .send('Não encontrado.');
    const caminho = resolve(raiz, pedido);
    // Mapas de código (.map): nunca servidos — levam o código-fonte inteiro,
    // com os comentários e caminhos internos (pdf-08). O build os gera
    // "hidden" e a publicação não os copia; esta é a última barreira. A
    // conferência é no caminho RESOLVIDO (seg-12): "x.js.map/", "x.js.map%2F"
    // (o roteador decodifica) e "x.js.map/." chegavam ao mesmo arquivo pelo
    // resolve() e saíam com 200.
    if (/\.map$/i.test(caminho) || /\.map(\/|$)/i.test(pedido)) return naoEncontrado();
    const dentro = caminho === raiz || caminho.startsWith(raiz + sep);
    if (dentro && (await arquivoExiste(caminho))) {
      const relativo = caminho.slice(raiz.length + 1);
      // Arquivo só pelo caminho canônico: barra final, "/." e "//" não servem
      // o arquivo por outro nome (seg-12).
      if (relativo.split(sep).join('/') !== pedido) return naoEncontrado();
      return enviar(reply, relativo);
    }
    // Arquivo que não existe (pedaço de uma versão antiga, depois de uma
    // publicação; ícone digitado errado): 404, e não o shell com 200 — o
    // navegador recusava o text/html como módulo e a tela caía no erro em
    // inglês do React Router (web-20). Só as rotas do app (sem extensão no
    // último trecho, fora de assets/) recebem o shell.
    const ultimo = pedido.slice(pedido.lastIndexOf('/') + 1);
    if (pedido.startsWith('assets/') || ultimo.includes('.')) return naoEncontrado();
    // Rota do React Router (ex.: /app/intranet): o shell decide.
    return enviar(reply, 'index.html');
  });
};
