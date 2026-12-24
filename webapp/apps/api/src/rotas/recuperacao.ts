/**
 * Recuperação de senha (contexto PÚBLICO; docs/porte-administracao.md
 * AD3–AD6, XA1–XA4): POST /auth/recuperar-senha e POST
 * /auth/redefinir-senha. Só JSON e com a checagem de origem do contexto.
 *
 * O pedido responde SEMPRE o mesmo corpo, com o mesmo status, antes de
 * procurar a conta; o trabalho (conta, token, e-mail pela fila ou na hora,
 * conforme o executor da fila: nucleo/recuperacao.ts) roda depois da
 * resposta. Os trabalhos em andamento são esperados no fechamento do
 * servidor (onClose): uma parada do serviço não corta um pedido no meio.
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { Administracao, ErroApi, OkResposta } from '@unificar/shared';
import { ipDoCliente } from '../nucleo/auditoria';
import { gravadorDaApi } from '../nucleo/contas';
import { listaDeIpsIsentos } from '../nucleo/ipsIsentos';
import { ipPassouDoLimite, processarPedido, redefinirSenha } from '../nucleo/recuperacao';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;

export const rotasDeRecuperacao: FastifyPluginAsyncZod = async (app) => {
  const { config, redis, sessoes } = app.deps;
  const { db } = app.deps.banco;
  const gravador = gravadorDaApi(config);
  // O IP de saída do hospital (NAT) sem o teto do IP, como no login (seg2-01).
  const isentos = listaDeIpsIsentos(config.LOGIN_IP_EXEMPT);
  const emAndamento = new Set<Promise<unknown>>();
  app.addHook('onClose', async () => {
    await Promise.allSettled([...emAndamento]);
  });

  app.post(
    '/recuperar-senha',
    {
      config: { public: true },
      schema: { body: A.PedidoRecuperacao, response: { 200: A.RespostaRecuperacao, 429: ErroApi } },
    },
    async (req, reply) => {
      if (await ipPassouDoLimite(redis, ipDoCliente(req.ip), config, isentos)) {
        return reply.code(429).send({
          erro: 'bloqueado',
          mensagem: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
        });
      }
      const email = req.body.email;
      const log = req.log;
      // Depois da resposta: o tempo dela não diz se o e-mail tem conta (XA1).
      const trabalho = new Promise<void>((pronto) => setImmediate(pronto))
        .then(() => processarPedido({ db, redis, config, gravador, log }, email))
        .catch((e: unknown) => {
          const erro = e as { name?: string; code?: string };
          log.error({ tipo: erro.name ?? 'Error', codigo: erro.code ?? null }, 'recuperação de senha falhou');
        })
        .finally(() => emAndamento.delete(trabalho));
      emAndamento.add(trabalho);
      return { mensagem: M.recuperacaoEnviada };
    },
  );

  app.post(
    '/redefinir-senha',
    {
      config: { public: true },
      schema: { body: A.RedefinicaoSenha, response: { 200: OkResposta, 400: ErroApi, 403: ErroApi } },
    },
    async (req, reply) => {
      const r = await redefinirSenha(
        { db, redis, config, gravador, log: req.log, sessoes, ip: ipDoCliente(req.ip) },
        req.body,
      );
      if (!r.ok) return reply.code(r.status).send({ erro: r.erro, mensagem: r.mensagem });
      return { ok: true as const };
    },
  );
};
