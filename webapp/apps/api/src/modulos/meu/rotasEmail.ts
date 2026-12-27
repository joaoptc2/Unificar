/**
 * Rotas da caixa de e-mail pessoal (§3.1; MS85–MS110). Atrás do interruptor
 * `meu.email.ativo` (DMS2; ausente = ligado, como no PHP). A senha entra só
 * pelo POST de abrir e vive cifrada na sessão; nenhuma rota a devolve. A
 * auditoria de abrir e responder grava só ids e o resultado (XMS2).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ErroApi, Meu } from '@unificar/shared';
import type { Config } from '../../config';
import { autenticado } from '../../contextos/autenticado';
import { lerConfiguracao } from '../../nucleo/settings';
import { RecusaMeu, agoraDe, euDe, recusar, type Relogio } from './comum';
import type { RedeEmailPessoal } from './email/rede';
import type { CofreDaSessao } from './email/senhaNaSessao';
import { esquecerSenha, lerSenha } from './email/senhaNaSessao';
import * as E from './email/servico';
import { limiteNoRedis, MuitasTentativas } from './email/tentativas';

const M = Meu.MENSAGENS_MEU;
const erros = {
  400: ErroApi,
  403: ErroApi,
  404: ErroApi,
  409: ErroApi,
  422: ErroApi,
  429: ErroApi,
  502: ErroApi,
};
const ParamUid = z.object({ uid: z.coerce.number().int().positive().max(4294967295) });
const Aviso = Meu.MensagemResposta;

/**
 * A senha só entra por https (email.php:77, `Https::requestIsSecure() ||
 * Https::baseUrlIsLocal()`). Divergência deliberada (revisão 2, fid2-04;
 * XMS38): a exceção de endereço local vale só para a própria máquina
 * (localhost, 127.0.0.1, [::1]); o baseUrlIsLocal do PHP aceita também
 * qualquer 127.*, *.local, *.test e *.localhost por http — um `.local` do
 * mDNS é outra máquina da rede, e a senha trafegaria em texto claro.
 * Produção e ensaio são sempre https.
 */
export function requisicaoSegura(protocolo: string, config: Pick<Config, 'APP_URL'>): boolean {
  if (protocolo === 'https') return true;
  const host = new URL(config.APP_URL).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function rotasDoEmail(relogio: Relogio, rede: RedeEmailPessoal): FastifyPluginAsyncZod {
  return async (app) => {
    const { db } = app.deps.banco;
    const { config, sessoes } = app.deps;
    const tentativas = limiteNoRedis(app.deps.redis, config.APP_KEY);

    app.addHook('preHandler', async (_req, reply) => {
      const ativo = (await lerConfiguracao(db, 'meu.email.ativo')) ?? '1';
      if (ativo !== '1')
        return reply
          .code(404)
          .send({ erro: 'nao_encontrado', mensagem: Meu.NOVAS_MENSAGENS_MEU.emailDesligado });
    });

    const cofreDe = (req: Parameters<typeof autenticado>[0]): CofreDaSessao => ({
      sessoes,
      appKey: config.APP_KEY,
      idSessao: autenticado(req).idSessao,
      userId: euDe(req).id,
    });

    app.get(
      '/email',
      { config: { perm: 'meu:email.view' }, schema: { response: { 200: Meu.ContaResposta, ...erros } } },
      async (req) => {
        const cofre = cofreDe(req);
        const c = await E.conta(db, cofre.userId);
        const aberta = c !== null && (await lerSenha(cofre)) !== '';
        return E.respostaDaConta(c, aberta, requisicaoSegura(req.protocol, config));
      },
    );

    app.put(
      '/email/conta',
      {
        config: { perm: { todas: ['meu:email.view', 'meu:email.manage'] } },
        schema: { body: Meu.ContaEntrada, response: { 200: Aviso, ...erros } },
      },
      async (req, reply) => {
        try {
          await E.salvarConta(db, rede, euDe(req).id, req.body);
          return { mensagem: M.caixaConfigurada, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );

    app.post(
      '/email/abrir',
      {
        config: { perm: 'meu:email.view' },
        schema: { body: Meu.DestrancarEntrada, response: { 200: Aviso, ...erros } },
      },
      async (req, reply) => {
        const cofre = cofreDe(req);
        const auditar = (ok: boolean) =>
          autenticado(req).auditar('meu.email.abrir', 'meu_email_contas', String(cofre.userId), { ok });
        try {
          const mensagem = await E.abrir(
            db,
            rede,
            cofre,
            req.body.senha,
            requisicaoSegura(req.protocol, config),
            agoraDe(relogio),
            tentativas,
          );
          await auditar(true);
          return { mensagem, tipo: 'sucesso' as const };
        } catch (e) {
          // A falha de conexão ou de LOGIN também vai à auditoria, só com o id e ok=false (seg2-01).
          if (e instanceof E.FalhaAoAbrir) await auditar(false);
          if (e instanceof MuitasTentativas) reply.header('retry-after', String(e.segundos));
          return recusar(reply, e);
        }
      },
    );

    app.post(
      '/email/trancar',
      { config: { perm: 'meu:email.view' }, schema: { response: { 200: Aviso, ...erros } } },
      async (req) => {
        await esquecerSenha(cofreDe(req));
        return { mensagem: M.senhaEsquecida, tipo: 'sucesso' as const };
      },
    );

    app.get(
      '/email/mensagens',
      { config: { perm: 'meu:email.view' }, schema: { response: { 200: Meu.ListaEmailResposta, ...erros } } },
      async (req, reply) => {
        try {
          return await E.listar(db, rede, cofreDe(req));
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );

    app.get(
      '/email/mensagens/:uid',
      {
        config: { perm: 'meu:email.view' },
        schema: { params: ParamUid, response: { 200: Meu.MensagemLida, ...erros } },
      },
      async (req, reply) => {
        try {
          return await E.ler(db, rede, cofreDe(req), req.params.uid);
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );

    app.post(
      '/email/mensagens/:uid/resposta',
      {
        config: { perm: { todas: ['meu:email.view', 'meu:email.enviar'] } },
        schema: { params: ParamUid, body: Meu.ResponderEmailEntrada, response: { 200: Aviso, ...erros } },
      },
      async (req, reply) => {
        try {
          const cofre = cofreDe(req);
          const r = await E.responder(db, rede, cofre, euDe(req).nome, req.body);
          await autenticado(req).auditar('meu.email.responder', 'meu_email_contas', String(cofre.userId), {
            ok: r.ok,
          });
          if (!r.ok) throw new RecusaMeu(422, 'envio', r.mensagem);
          return { mensagem: r.mensagem, tipo: 'sucesso' as const };
        } catch (e) {
          return recusar(reply, e);
        }
      },
    );
  };
}
