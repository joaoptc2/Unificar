/**
 * Todas as rotas do Meu espaço sob {BASE_PATH}/api/meu (§3.1). Toda resposta
 * sai com `Cache-Control: no-store` (DMS11): o que é da pessoa não fica em
 * cache de navegador, de proxy nem do service worker.
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { OpcoesMeu } from './opcoes';
import { redePadrao } from './email/rede';
import { rotasDaOrganizacao } from './rotasOrganizacao';
import { rotasDoEmail } from './rotasEmail';
import { rotasDoAssistente } from './rotasAssistente';

export function rotasDoMeu(opcoes: Required<Pick<OpcoesMeu, 'relogio'>> & OpcoesMeu): FastifyPluginAsyncZod {
  return async (app) => {
    app.addHook('onSend', async (_req, reply, corpo) => {
      reply.header('cache-control', 'no-store');
      return corpo;
    });
    await app.register(rotasDaOrganizacao(opcoes.relogio));
    await app.register(rotasDoEmail(opcoes.relogio, opcoes.rede ?? redePadrao(app.deps.config)));
    await app.register(rotasDoAssistente(opcoes.relogio));
  };
}
