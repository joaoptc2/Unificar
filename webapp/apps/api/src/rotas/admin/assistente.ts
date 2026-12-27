/**
 * Rotas da Administração › Assistente (IA) (contexto autenticado,
 * ADMIN_GLOBAL; docs/porte-meu-espaco.md §3.1, MS133–MS139). O corpo do PUT
 * (a chave) nunca vai a log nem volta na resposta; o "Testar a conexão"
 * entra em ia_uso e no teto como qualquer chamada (MS135).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ErroApi, Meu } from '@unificar/shared';
import { configuracaoDoAssistente, salvarAssistente, testarAssistente } from '../../admin/assistente';
import { autenticado } from '../../contextos/autenticado';
import { tabelaDeConfiguracoes } from '../../nucleo/settings';
import { ADMIN_GLOBAL } from '../../tipos';

const doAdmin = { perm: ADMIN_GLOBAL, modulo: 'admin' } as const;
const erros = { 403: ErroApi, 422: ErroApi };

export const rotasDoAssistenteAdmin: FastifyPluginAsyncZod = async (app) => {
  const { config, banco } = app.deps;
  const { db } = banco;
  const tabela = tabelaDeConfiguracoes(config);

  app.get(
    '/',
    { config: doAdmin, schema: { response: { 200: Meu.ConfiguracaoAssistenteResposta, ...erros } } },
    async () => configuracaoDoAssistente(db, config),
  );

  app.put(
    '/',
    {
      config: doAdmin,
      schema: {
        body: Meu.ConfiguracaoAssistenteEntrada,
        response: { 200: Meu.GravacaoAssistenteResposta, ...erros },
      },
    },
    async (req) => salvarAssistente(db, config, tabela, req.body, autenticado(req).auditar),
  );

  app.post(
    '/teste',
    { config: doAdmin, schema: { response: { 200: Meu.TesteAssistenteResposta, ...erros } } },
    async (req) => testarAssistente(app.deps, autenticado(req).usuario.id),
  );
};
