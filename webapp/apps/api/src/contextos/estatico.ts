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
 *
 * Sem log (etapa 11, webapp/docs/virada.md V16; DR221): o contexto inteiro
 * é registrado com logLevel 'silent' (servidor.ts) — os arquivos que a tela
 * do canal de denúncias carrega junto com ela (o build, as folhas da marca,
 * o tema inicial, o manifesto, o service worker) não deixam a linha
 * "incoming request" com o IP e o caminho, que apontaria para o canal logo
 * depois de uma tela que não está no log. E o teto por IP das folhas da
 * marca guarda no Redis uma impressão do endereço, não o endereço.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import fastifyStatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { Aparencia } from '@unificar/shared';
import { exigirRotaPublica } from './acesso';
import { corpoDoCssLivre, cssLivre, folhaDaMarca, TEMA_INICIAL_JS } from '../nucleo/aparencia/folhas';
import { marcaGuardada } from '../nucleo/aparencia/cacheMarca';
import { nomeCurtoDe, nomeDe, PADROES, urlDaImagem } from '../nucleo/aparencia/marca';
import { ipDoCliente } from '../nucleo/auditoria';
import { NAO_ENCONTRADO_API } from '../tipos';

async function arquivoExiste(caminho: string): Promise<boolean> {
  try {
    return (await stat(caminho)).isFile();
  } catch {
    return false;
  }
}

export const contextoEstatico: FastifyPluginAsyncZod = async (app) => {
  const { config, banco, sessoes, redis } = app.deps;
  const base = config.BASE_PATH;
  app.addHook('onRoute', exigirRotaPublica);
  // Nada sob o /app é para buscadores (seg-07): o shell abre a cópia
  // pública com o token na URL e o título do documento na aba (D15).
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-robots-tag', 'noindex, nofollow');
  });

  // Teto por IP das rotas que leem a marca (revisão 1, carga1-02): alto, para
  // não barrar o hospital atrás de um NAT; os arquivos do build não contam.
  // A chave no Redis é o HMAC do endereço com um segredo sorteado a cada
  // partida do processo e nunca gravado (etapa 11, V16): a tela do canal
  // carrega as folhas da marca, e a chave com o IP ficaria um minuto no
  // Redis ao lado da hora do pedido. A impressão serve só para contar; sem o
  // segredo (que morre com o processo), não volta ao endereço.
  const segredoDaContagem = randomBytes(32);
  await app.register(rateLimit, {
    global: false,
    redis,
    nameSpace: 'rl:estatico:',
    keyGenerator: (req) =>
      createHmac('sha256', segredoDaContagem).update(ipDoCliente(req.ip)).digest('hex').slice(0, 32),
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: ctx.statusCode,
      erro: 'muitas_requisicoes',
      mensagem: 'Muitas requisições. Aguarde um minuto e tente novamente.',
    }),
  });
  const daMarca = {
    public: true,
    rateLimit: { max: config.RATE_LIMIT_ESTATICO_PER_MIN, timeWindow: '1 minute' },
  } as const;
  const marca = (unidade: number | null) => marcaGuardada(banco, unidade, config.MARCA_CACHE_MS);

  /**
   * A resposta com ETag (o hash do corpo) e 304 a quem já tem a mesma
   * (revisão 1, carga1-06): as folhas revalidam a cada página aberta, e sem
   * ETag cada revalidação baixava o corpo inteiro de novo.
   */
  const comEtag = (req: FastifyRequest, reply: FastifyReply, tipo: string, cache: string, corpo: string) => {
    const etag = `"${createHash('sha256').update(corpo, 'utf8').digest('hex').slice(0, 24)}"`;
    reply.type(tipo).header('cache-control', cache).header('etag', etag);
    const pedido = req.headers['if-none-match'];
    if (typeof pedido === 'string' && pedido.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) {
      return reply.code(304).send();
    }
    return reply.send(corpo);
  };

  /**
   * Manifesto do PWA gerado a partir da marca (Branding::manifest, AP18):
   * trocar o nome, a cor ou o favicon em Administração > Aparência muda o app
   * instalado, sem rebuild. Ícone: o favicon ou o logo enviado, como no PHP;
   * sem nenhum, os ícones do app (XA17: o PWA precisa de ícone para instalar).
   * Cache: "no-cache" com ETag, onde o PHP mandava "public, max-age=3600"
   * (fid1-06, XA17): o manifesto muda com a marca, e a revalidação custa um
   * 304.
   */
  app.get('/manifest.webmanifest', { config: daMarca }, async (req, reply) => {
    const lida = await marca(null);
    const v = lida.valores;
    const nome = nomeDe(v, lida.orgName, config.APP_NAME);
    const enviado = urlDaImagem(config, v.favicon) ?? urlDaImagem(config, v.logo);
    const ext = (enviado ?? '').toLowerCase().replace(/^.*\./, '');
    const icons = enviado
      ? [
          {
            src: enviado,
            type:
              ext === 'svg'
                ? 'image/svg+xml'
                : ext === 'jpg' || ext === 'jpeg'
                  ? 'image/jpeg'
                  : ext === 'ico'
                    ? 'image/x-icon'
                    : 'image/png',
            sizes: ext === 'svg' ? 'any' : '512x512',
            purpose: 'any',
          },
        ]
      : [
          { src: `${base}/icones/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${base}/icones/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: `${base}/icones/maskable-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ];
    const manifesto = {
      name: nome,
      short_name: nomeCurtoDe(v, nome),
      start_url: `${base}/`,
      scope: `${base}/`,
      display: 'standalone',
      // Como gravado (Branding::get('body_bg') ?: o padrão), sem normalizar.
      background_color: v.body_bg || PADROES.body_bg,
      theme_color: Aparencia.corSolidaDoTopo(v),
      lang: 'pt-BR',
      dir: 'ltr',
      icons,
    };
    return comEtag(
      req,
      reply,
      'application/manifest+json; charset=utf-8',
      'no-cache',
      JSON.stringify(manifesto),
    );
  });

  // ── Folhas da marca (docs/porte-aparencia.md §3.1, XA2, XA5) ────────────

  /** A folha do PORTAL (a entrada e quem não tem sessão): revalida sempre (ETag). */
  app.get('/marca.css', { config: daMarca }, async (req, reply) => {
    const { valores } = await marca(null);
    return comEtag(req, reply, 'text/css; charset=utf-8', 'no-cache', folhaDaMarca(config, valores).css);
  });

  /**
   * A folha com a sobreposição da unidade da SESSÃO (AP3): o cookie é lido
   * sem renovar o prazo da sessão; sem sessão, a do portal. A resposta
   * depende de quem pede: "private, no-cache" (só o navegador guarda, e
   * revalida com o ETag; antes era "no-store" e baixava tudo a cada página).
   */
  app.get('/marca-sessao.css', { config: daMarca }, async (req, reply) => {
    const sessao = await sessoes.ler(req.cookies[config.nomeCookieSessao], { renovar: false });
    const { valores } = await marca(sessao ? sessao.hospitalId : null);
    return comEtag(
      req,
      reply,
      'text/css; charset=utf-8',
      'private, no-cache',
      folhaDaMarca(config, valores).css,
    );
  });

  /**
   * O CSS livre do administrador (auth.php:39-53, AP46): filtrado de novo ao
   * servir; cache longo só quando a versão pedida é a atual; sem versão,
   * revalida com o ETag; versão velha, no-store (uma piscada do banco não
   * fica guardada por uma semana).
   */
  app.get<{ Querystring: { v?: unknown } }>('/css-livre.css', { config: daMarca }, async (req, reply) => {
    const { valores } = await marca(null);
    const css = cssLivre(valores.custom_css);
    const pedida = typeof req.query.v === 'string' ? req.query.v : '';
    const cache = pedida === '' ? 'no-cache' : pedida === css.versao ? 'public, max-age=604800' : 'no-store';
    return comEtag(req, reply, 'text/css; charset=utf-8', cache, corpoDoCssLivre(config, css.servido));
  });

  /** O trecho de antes da primeira pintura (Branding::bootScript, AP19), como arquivo. */
  app.get('/tema-inicial.js', { config: { public: true } }, async (req, reply) =>
    comEtag(req, reply, 'text/javascript; charset=utf-8', 'no-cache', TEMA_INICIAL_JS),
  );

  if (!config.WEB_DIST) return;
  const raiz = resolve(config.WEB_DIST);
  await app.register(fastifyStatic, { root: raiz, serve: false });

  const enviar = (reply: FastifyReply, relativo: string) => {
    const imutavel = relativo.startsWith('assets/');
    reply.header('cache-control', imutavel ? 'public, max-age=31536000, immutable' : 'no-cache');
    return reply.sendFile(relativo, { cacheControl: false });
  };

  app.get('/', { config: { public: true } }, async (_req, reply) => enviar(reply, 'index.html'));

  // parte (c) do RH: início — as telas do canal de denúncias (/app/canal/...;
  // docs/porte-rh-parte-c.md §3.8, XR208). O mesmo shell, mas numa rota
  // própria SEM log nenhum (nem o "incoming request" com o IP e o caminho do
  // contexto estático) e sem o limite por IP do estático, que guardaria o
  // endereço no Redis. Só a tela: nada com ponto no último trecho (arquivo),
  // nada de assets/ (o Nginx manda /app/canal/ inteiro para cá, sem cookie,
  // Referer nem navegador).
  app.get<{ Params: { '*': string } }>(
    '/canal/*',
    { logLevel: 'silent', config: { public: true } },
    async (req, reply) => {
      const resto = req.params['*'];
      if (resto.includes('.') || resto.includes('/') || !/^[a-z-]{1,40}$/.test(resto)) {
        return reply
          .code(404)
          .header('cache-control', 'no-store')
          .type('text/plain; charset=utf-8')
          .send('Não encontrado.');
      }
      reply.header('cache-control', 'no-store');
      return reply.sendFile('index.html', { cacheControl: false });
    },
  );
  // parte (c) do RH: fim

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
