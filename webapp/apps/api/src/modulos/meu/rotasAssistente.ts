/**
 * Rotas do Assistente na tela da pessoa (§3.1; MS111–MS125). Desligado (sem
 * ia.ativo, sem chave legível ou sem lista de modelos) → 404 com o texto do
 * PHP (MS111, DMS2, DMS6). O corpo da prévia e do envio (o texto) nunca vai a
 * log, auditoria nem ia_uso (MS125); a auditoria do envio com marca leva só a
 * função e as marcas (MS118).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ErroApi, Meu } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { destinoDe } from '../../nucleo/assistente/cliente';
import { estadoDoAssistente } from '../../nucleo/assistente/configuracao';
import { perguntar } from '../../nucleo/assistente/perguntar';
import { saldoParaTela } from '../../nucleo/assistente/uso';
import { previa, previaValida, telaDoAssistente } from './assistente';
import { RecusaMeu, euDe, recusar, type Relogio } from './comum';

const M = Meu.MENSAGENS_MEU;
const N = Meu.NOVAS_MENSAGENS_MEU;
const E = Meu.ERROS_ASSISTENTE;
const erros = { 403: ErroApi, 404: ErroApi, 409: ErroApi, 422: ErroApi, 502: ErroApi };
const perm = { perm: 'meu:assistente.usar' } as const;

export function rotasDoAssistente(relogio: Relogio): FastifyPluginAsyncZod {
  return async (app) => {
    const { banco, config } = app.deps;
    const { db } = banco;

    /** Assistente::ligado (+ a lista, DMS6); desligado → 404 da tela. */
    async function ligado() {
      const estado = await estadoDoAssistente(db, config);
      if (!estado.ligado) throw new RecusaMeu(404, 'nao_encontrado', M.assistenteDesligado);
      return estado;
    }

    app.get(
      '/assistente',
      { config: perm, schema: { response: { 200: Meu.AssistenteTela, ...erros } } },
      async (_req, reply) => {
        try {
          const estado = await ligado();
          return telaDoAssistente(await saldoParaTela(db, estado.tetoCentavos));
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );

    app.post(
      '/assistente/previa',
      { config: perm, schema: { body: Meu.PreviaEntrada, response: { 200: Meu.PreviaResposta, ...erros } } },
      async (req, reply) => {
        try {
          const estado = await ligado();
          const saldo = await saldoParaTela(db, estado.tetoCentavos);
          return await previa(db, config.APP_KEY, euDe(req).id, req.body, relogio.agora().getTime(), saldo);
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );

    app.post(
      '/assistente/envio',
      { config: perm, schema: { body: Meu.EnvioEntrada, response: { 200: Meu.EnvioResposta, ...erros } } },
      async (req, reply) => {
        try {
          await ligado();
          const eu = euDe(req).id;
          const { funcao, texto, assinatura, confirmo } = req.body;
          if (!previaValida(config.APP_KEY, eu, funcao, texto, assinatura, relogio.agora().getTime())) {
            throw new RecusaMeu(409, 'previa_vencida', N.previaVencida);
          }
          // A trava age ANTES de sair: recusa, não redige por cima (assistente.php:118-128).
          const marcas = Meu.marcasSensiveis(texto);
          if (marcas.length > 0 && !confirmo) throw new RecusaMeu(422, 'confirmar_marcas', N.confirmeMarcas);
          if (marcas.length > 0) {
            await autenticado(req).auditar('ia.envio_com_marca', 'ia_uso', null, { funcao, marcas });
          }
          const r = await perguntar(
            { banco, config, destino: destinoDe(app.deps) },
            {
              userId: eu,
              funcao,
              sistema: Meu.DEFINICOES_FUNCOES[funcao].sistema,
              texto,
              maxTokens: Meu.MAX_TOKENS_FUNCOES,
            },
          );
          if (!r.ok) {
            if (r.erro === E.teto) throw new RecusaMeu(409, 'teto', r.erro);
            if (r.erro === E.desligado) throw new RecusaMeu(404, 'nao_encontrado', M.assistenteDesligado);
            throw new RecusaMeu(502, 'assistente', r.erro);
          }
          const estado = await estadoDoAssistente(db, config);
          return {
            resposta: r.texto,
            enviado: texto,
            saldoCentavos: await saldoParaTela(db, estado.tetoCentavos),
          };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
  };
}
