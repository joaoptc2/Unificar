/**
 * A rota pública dos endereços antigos (etapa 11; webapp/docs/virada.md
 * V26–V27, DV13; migracao-total.md §8.7): o Nginx sem PHP manda
 * `/index.php?...` (e a raiz com query, `/?m=...`) para
 * `{BASE}/api/publico/endereco-antigo?...`, com o método e sem o corpo. Sem
 * sessão; nada é lido do banco (o tradutor é uma função pura).
 *
 *  - Pedido do chat.js antigo (`pedidoDoChatJsAntigo`, qualquer método):
 *    401 com o JSON que ele entende (a aba velha vai à entrada; CH46).
 *  - POST (formulário aberto antes da virada): 303 para "o portal foi
 *    atualizado", respondido antes da leitura do corpo (que nem chega pelo
 *    Nginx): nada é gravado nem reenviado.
 *  - GET e HEAD: `a=brand_css` e `a=manifest` → o recurso novo
 *    (`css-livre.css`, `manifest.webmanifest`); destino exato → a tela, com
 *    302 até a limpeza de D+1 e 301 depois (ENDERECOS_ANTIGOS_PERMANENTE);
 *    sem equivalente exato → a tela mais próxima com `?aviso=endereco-antigo`
 *    (sempre 302: o destino pode ganhar uma tela própria); sem destino →
 *    "este endereço mudou" (sempre 302).
 *
 * O Location é sempre um caminho do próprio domínio dentro do BASE_PATH (o
 * tradutor confere cada destino). A resposta é `no-store` (o gancho da API)
 * e a query nunca vai ao log: o log do Fastify grava só o caminho
 * (nucleo/logSeguro.ts), e esta rota não registra nada além dele — a query
 * de um endereço antigo carrega busca, nomes e ids. O canal de denúncias não
 * passa por aqui: o Nginx o desvia antes, sem log (virada.md V29).
 */
import rateLimit from '@fastify/rate-limit';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { exigirRotaPublica } from '../contextos/acesso';
import { ipDoCliente } from '../nucleo/auditoria';
import { pedidoDoChatJsAntigo, respostaAoJsAntigo } from '../modulos/chat/enderecosAntigos';
import type { ModuloDefinido } from '../nucleo/modulos';
import {
  lerConsultaPhp,
  minusculasPhp,
  nomeNormalizadoPhp,
  traduzirEnderecoAntigo,
} from '../nucleo/tradutor';

/** O caminho da rota, dentro de `{BASE}/api` (o Nginx sem PHP chama este; DV13). */
export const ROTA_DOS_ENDERECOS_ANTIGOS = '/publico/endereco-antigo';
/** O parâmetro que marca o destino sem equivalente exato (a tela do app mostra o aviso). */
export const AVISO_DO_ENDERECO_ANTIGO = 'aviso=endereco-antigo';
/** A mensagem do 401 ao chat.js antigo. */
export const MENSAGEM_AO_CHAT_JS_ANTIGO = 'O portal foi atualizado. Entre de novo para continuar.';

/** A query crua do pedido (sem o '?'), como o PHP a receberia; o fragmento nunca chega. */
export function queryCrua(url: string): string {
  const i = url.indexOf('?');
  return i >= 0 ? url.slice(i + 1) : '';
}

/** Acrescenta o aviso à query do destino, antes do fragmento. */
export function comAviso(caminho: string): string {
  const cerquilha = caminho.indexOf('#');
  const semFragmento = cerquilha >= 0 ? caminho.slice(0, cerquilha) : caminho;
  const fragmento = cerquilha >= 0 ? caminho.slice(cerquilha) : '';
  return `${semFragmento}${semFragmento.includes('?') ? '&' : '?'}${AVISO_DO_ENDERECO_ANTIGO}${fragmento}`;
}

export interface RespostaDoEnderecoAntigo {
  codigo: 301 | 302;
  local: string;
}

/**
 * O redirecionamento de um GET/HEAD de endereço antigo: o código e o
 * Location. Função pura, para os testes e para a rota.
 */
export function redirecionamentoDoEnderecoAntigo(
  query: string,
  opcoes: { basePath: string; modulos: readonly ModuloDefinido[]; permanente: boolean },
): RespostaDoEnderecoAntigo {
  const { basePath, modulos, permanente } = opcoes;
  const q = lerConsultaPhp(query);
  const m = nomeNormalizadoPhp(q.texto('m'));
  if (m === '' || m === 'auth') {
    // Os recursos do portal antigo (o start_url do manifesto cai em `index.php`, sem query: o Início).
    const a = minusculasPhp(q.texto('a') ?? '').replace(/[^a-z0-9_]/g, '');
    if (a === 'brand_css') return { codigo: permanente ? 301 : 302, local: `${basePath}/css-livre.css` };
    if (a === 'manifest')
      return { codigo: permanente ? 301 : 302, local: `${basePath}/manifest.webmanifest` };
  }
  const destino = traduzirEnderecoAntigo(query, { basePath, modulos });
  if (destino === null) return { codigo: 302, local: `${basePath}/endereco-mudou` };
  if (!destino.exato) return { codigo: 302, local: comAviso(destino.caminho) };
  return { codigo: permanente ? 301 : 302, local: destino.caminho };
}

export const rotasDosEnderecosAntigos: FastifyPluginAsyncZod<{ modulos: readonly ModuloDefinido[] }> = async (
  app,
  { modulos },
) => {
  const { config } = app.deps;
  const base = config.BASE_PATH;
  app.route({
    method: ['GET', 'HEAD', 'POST'],
    url: ROTA_DOS_ENDERECOS_ANTIGOS,
    config: { public: true },
    // Antes da leitura do corpo: o chat.js e o POST antigo nunca têm o corpo lido.
    onRequest: async (req, reply) => {
      const query = queryCrua(req.url);
      if (pedidoDoChatJsAntigo(query, req.headers)) {
        return reply.code(401).send(respostaAoJsAntigo(MENSAGEM_AO_CHAT_JS_ANTIGO));
      }
      if (req.method === 'POST') {
        return reply.code(303).header('location', `${base}/portal-atualizado`).send();
      }
    },
    handler: async (req, reply) => {
      const { codigo, local } = redirecionamentoDoEnderecoAntigo(queryCrua(req.url), {
        basePath: base,
        modulos,
        permanente: config.ENDERECOS_ANTIGOS_PERMANENTE,
      });
      return reply.code(codigo).header('location', local).header('referrer-policy', 'no-referrer').send();
    },
  });
};

/**
 * O contexto da rota (registrado no escopo da API, ao lado do público): sem
 * sessão e sem a conferência de origem do contexto público — um formulário
 * antigo chega com `Origin: null` (a política de referência da página) e
 * tem de cair em "o portal foi atualizado", não num 403; a rota não grava
 * nada, então não há CSRF a evitar. O teto por IP é o alto das folhas da
 * marca, num contador próprio: o hospital inteiro pode sair por um IP só
 * (NAT) e, no D, cada favorito e cada QR passa por aqui (DV28).
 */
export const contextoDosEnderecosAntigos: FastifyPluginAsyncZod<{
  modulos: readonly ModuloDefinido[];
}> = async (app, { modulos }) => {
  const { config, redis } = app.deps;
  app.addHook('onRoute', exigirRotaPublica);
  await app.register(rateLimit, {
    global: true,
    max: config.RATE_LIMIT_ESTATICO_PER_MIN,
    timeWindow: '1 minute',
    redis,
    nameSpace: 'rl:enderecos-antigos:',
    keyGenerator: (req) => ipDoCliente(req.ip),
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: ctx.statusCode,
      erro: 'muitas_requisicoes',
      mensagem: 'Muitas requisições. Aguarde um minuto e tente novamente.',
    }),
  });
  await app.register(rotasDosEnderecosAntigos, { modulos });
};
