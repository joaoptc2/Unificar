/**
 * Rotas de ENTRADA (contexto público): POST /auth/login e POST /auth/2fa.
 *
 * Ficam no contexto público porque ainda não há sessão — mas abrem uma, de
 * forma explícita, só depois de a pessoa provar quem é. Resistem a login
 * CSRF pela checagem de origem do contexto (contextos/origem.ts) e só
 * aceitam JSON: um formulário de outro site não consegue mandar
 * application/json sem preflight de CORS, que este servidor não atende.
 */
import { eq, and } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { users } from '@unificar/db';
import {
  DoisFatoresEntrada,
  DoisFatoresResposta,
  ErroApi,
  LoginEntrada,
  LoginResposta,
} from '@unificar/shared';
import { lerAcessosPadrao } from '../nucleo/acessosPadrao';
import { ipDoCliente } from '../nucleo/auditoria';
import { MENSAGENS_LOGIN, tentarLogin } from '../nucleo/autenticacao';
import { tabelaDeContas } from '../nucleo/contas';
import { estabelecerSessao } from '../nucleo/estabelecer';
import { limiteDaConfig } from '../nucleo/limiteLogin';
import { AntiReplayTotp, passoDoCodigo } from '../nucleo/totp';
import { opcoesCookie } from './cookies';

export const rotasDeEntrada: FastifyPluginAsyncZod = async (app) => {
  const deps = app.deps;
  const { config, sessoes } = deps;
  const { db } = deps.banco;
  const limite = limiteDaConfig(db, config);
  const antiReplay = new AntiReplayTotp(deps.redis);
  const moodle = config.MOODLE_ENABLED
    ? {
        url: config.MOODLE_URL,
        servico: config.MOODLE_SERVICE,
        tokenAdmin: config.MOODLE_ADMIN_TOKEN,
        usuarioEstendido: config.MOODLE_EXTENDED_USERNAME_CHARS,
      }
    : null;
  const tetoPorMinuto = { max: config.RATE_LIMIT_LOGIN_PER_MIN, timeWindow: '1 minute' };
  // DA3: validado na partida (config.ts); aqui só expandido uma vez.
  const acessosPadrao = lerAcessosPadrao(config.MOODLE_DEFAULT_ACCESS);

  app.post(
    '/login',
    {
      config: { public: true, rateLimit: tetoPorMinuto },
      schema: {
        body: LoginEntrada,
        response: { 200: LoginResposta, 400: ErroApi, 401: ErroApi, 429: ErroApi },
      },
    },
    async (req, reply) => {
      const ip = ipDoCliente(req.ip);
      const r = await tentarLogin(
        { db, limite, moodle, log: req.log, tabelaContas: tabelaDeContas(config), acessosPadrao },
        req.body.login,
        req.body.senha,
        ip,
      );
      if (!r.ok) {
        const status = r.motivo === 'vazio' ? 400 : r.motivo === 'bloqueado' ? 429 : 401;
        return reply.code(status).send({ erro: r.motivo, mensagem: r.mensagem });
      }

      // Anti-fixation: o que quer que o navegador trouxesse morre aqui. A
      // sessão (ou a etapa de 2FA) que nasce é sempre nova.
      await sessoes.destruir(req.cookies[config.nomeCookieSessao]);
      await sessoes.apagarPendente2fa(req.cookies[config.nomeCookie2fa]);
      reply.clearCookie(config.nomeCookieSessao, opcoesCookie(config));

      if (r.usuario.twoFactorEnabled) {
        const pendente = await sessoes.criarPendente2fa(r.usuario.id);
        reply.setCookie(config.nomeCookie2fa, pendente, opcoesCookie(config, 300));
        return { etapa: '2fa' as const };
      }

      const { id, sessao } = await estabelecerSessao(deps, r.usuario, ip, req.log);
      reply.setCookie(config.nomeCookieSessao, id, opcoesCookie(config));
      return { etapa: 'ok' as const, trocarSenha: r.usuario.forcePasswordChange, csrf: sessao.csrf };
    },
  );

  app.post(
    '/2fa',
    {
      config: { public: true, rateLimit: tetoPorMinuto },
      schema: {
        body: DoisFatoresEntrada,
        response: { 200: DoisFatoresResposta, 401: ErroApi, 429: ErroApi },
      },
    },
    async (req, reply) => {
      const ip = ipDoCliente(req.ip);
      const idPendente = req.cookies[config.nomeCookie2fa];
      const pendente = await sessoes.lerPendente2fa(idPendente);
      if (!pendente) {
        return reply
          .code(401)
          .send({ erro: 'verificacao_expirada', mensagem: MENSAGENS_LOGIN.verificacaoExpirada });
      }

      // O código tem 6 dígitos e a janela aceita 3 por vez: sem limite, quem
      // já tem a senha adivinharia o segundo fator. Conta como o PHP conta
      // (chave "2fa:<id>" + IP) e, bloqueado, descarta a etapa: volta à senha.
      // A falha é reservada ANTES de conferir o código: códigos mandados em
      // rajada não passam todos pela mesma contagem (RateLimit::reservar).
      const chave = `2fa:${pendente.userId}`;
      const reserva = await limite.reservar([chave], ip);
      if (reserva.bloqueado) {
        await sessoes.apagarPendente2fa(idPendente);
        reply.clearCookie(config.nomeCookie2fa, opcoesCookie(config));
        return reply.code(429).send({ erro: 'bloqueado', mensagem: MENSAGENS_LOGIN.codigoBloqueado });
      }

      const [usuario] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, pendente.userId), eq(users.active, true)))
        .limit(1);
      const passo = usuario?.twoFactorSecret
        ? passoDoCodigo(usuario.twoFactorSecret, req.body.codigo, Date.now())
        : null;
      const aceito =
        usuario !== undefined && passo !== null && (await antiReplay.reivindicar(usuario.id, passo));
      if (!aceito) {
        // a reserva fica: é a falha
        return reply.code(401).send({ erro: 'codigo', mensagem: MENSAGENS_LOGIN.codigoInvalido });
      }

      await limite.sucesso(reserva, chave);
      await sessoes.apagarPendente2fa(idPendente);
      reply.clearCookie(config.nomeCookie2fa, opcoesCookie(config));
      const { id, sessao } = await estabelecerSessao(deps, usuario, ip, req.log);
      reply.setCookie(config.nomeCookieSessao, id, opcoesCookie(config));
      return { etapa: 'ok' as const, trocarSenha: usuario.forcePasswordChange, csrf: sessao.csrf };
    },
  );
};
