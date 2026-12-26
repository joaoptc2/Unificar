/**
 * Rotas autenticadas da parte (d) do RH — {BASE_PATH}/api/rh
 * (docs/porte-rh-parte-d.md §3.1): Minha Área, solicitações, brindes, painel e
 * busca. Cada grupo é um plugin próprio (o multipart só onde há envio de
 * arquivo). Não há rota de notificações do RH: o sino e a tela geral do
 * núcleo cobrem o NotificationController (DR310, XR314).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { rotasDosBrindes } from './brindes';
import { rotasDaBusca } from './busca';
import { rotasDaMinhaArea } from './minhaArea';
import { rotasDoPainel } from './painel';
import { rotasDasSolicitacoes } from './solicitacoes';

export const rotasDaParteD: FastifyPluginAsyncZod = async (app) => {
  await app.register(rotasDaMinhaArea);
  await app.register(rotasDasSolicitacoes);
  await app.register(rotasDosBrindes);
  await app.register(rotasDoPainel);
  await app.register(rotasDaBusca);
};
