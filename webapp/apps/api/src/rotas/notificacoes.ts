/**
 * Rotas do sino e da tela geral de notificações (docs/porte-nucleo.md §3.1;
 * NC5–NC11, XN1–XN5): do núcleo, para qualquer pessoa com sessão
 * (QUALQUER_USUARIO), sobre a tabela única notifications de todos os
 * módulos.
 *
 *  - O feed e a contagem NÃO renovam a sessão (XN3): a tela os pede sozinha
 *    de tempos em tempos.
 *  - O link gravado (formato antigo) nunca sai daqui: vai o destino
 *    traduzido, só para rota interna, ou nulo (XN1, XN5).
 *  - Marcar todas é POST com CSRF (XN2); nada aqui audita (NC38) nem loga
 *    título, mensagem ou link.
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ErroApi, Nucleo, inteiroPhp } from '@unificar/shared';
import { autenticado } from '../contextos/autenticado';
import type { ModuloDefinido } from '../nucleo/modulos';
import {
  abrir,
  contarNaoLidas,
  feed,
  itemParaTela,
  marcarLida,
  marcarTodas,
  ultimas,
} from '../nucleo/notificacoes';
import { destinoDoLink } from '../nucleo/tradutor';
import { NAO_ENCONTRADO_API, QUALQUER_USUARIO } from '../tipos';

const N = Nucleo;

export const rotasDeNotificacoes: FastifyPluginAsyncZod<{ modulos: readonly ModuloDefinido[] }> = async (
  app,
  { modulos },
) => {
  const { db } = app.deps.banco;
  const { config } = app.deps;
  const traduzir = (link: string | null): string | null =>
    destinoDoLink(link, { appUrl: config.APP_URL, basePath: config.BASE_PATH, modulos })?.caminho ?? null;
  const naoEncontrada = { erro: NAO_ENCONTRADO_API.erro, mensagem: NAO_ENCONTRADO_API.mensagem };

  // NC5: feed do sino — `desde` lido com (int) e max(0), como o since do PHP.
  app.get(
    '/feed',
    {
      config: { perm: QUALQUER_USUARIO, naoRenovaSessao: true },
      schema: { querystring: N.ConsultaFeed, response: { 200: N.FeedNotificacoes } },
    },
    async (req) => {
      const desde = Math.max(0, inteiroPhp(req.query.desde));
      return feed(db, autenticado(req).usuario.id, desde, traduzir);
    },
  );

  // NC10: só o número (o topo, sem a lista).
  app.get(
    '/contagem',
    {
      config: { perm: QUALQUER_USUARIO, naoRenovaSessao: true },
      schema: { response: { 200: N.ContagemNaoLidas } },
    },
    async (req) => ({ naoLidas: await contarNaoLidas(db, autenticado(req).usuario.id) }),
  );

  // NC11: a tela geral, as 200 últimas de todos os módulos.
  app.get(
    '/',
    { config: { perm: QUALQUER_USUARIO }, schema: { response: { 200: N.ListaNotificacoesGeral } } },
    async (req) => {
      const linhas = await ultimas(db, autenticado(req).usuario.id, N.ULTIMAS_DA_TELA_GERAL);
      return { itens: linhas.map((l) => itemParaTela(l, traduzir)) };
    },
  );

  // NC9/XN1: abrir marca como lida e devolve o destino interno (ou nulo).
  app.post(
    '/:id/abrir',
    {
      config: { perm: QUALQUER_USUARIO },
      schema: { params: N.ParamIdNotificacao, response: { 200: N.AberturaNotificacao, 404: ErroApi } },
    },
    async (req, reply) => {
      const usuario = autenticado(req).usuario.id;
      const aberta = await abrir(db, usuario, req.params.id);
      if (!aberta) return reply.code(404).send(naoEncontrada);
      return { destino: traduzir(aberta.link), naoLidas: await contarNaoLidas(db, usuario) };
    },
  );

  // NC7: marcar uma (regrava read_at mesmo se já lida).
  app.post(
    '/:id/lida',
    {
      config: { perm: QUALQUER_USUARIO },
      schema: { params: N.ParamIdNotificacao, response: { 200: N.ContagemNaoLidas, 404: ErroApi } },
    },
    async (req, reply) => {
      const usuario = autenticado(req).usuario.id;
      if (!(await marcarLida(db, usuario, req.params.id))) return reply.code(404).send(naoEncontrada);
      return { naoLidas: await contarNaoLidas(db, usuario) };
    },
  );

  // NC7/NC8 (XN2): marcar todas, por POST com CSRF; a tela continua onde está.
  app.post(
    '/marcar-todas-lidas',
    { config: { perm: QUALQUER_USUARIO }, schema: { response: { 200: N.ContagemNaoLidas } } },
    async (req) => {
      const usuario = autenticado(req).usuario.id;
      await marcarTodas(db, usuario);
      return { naoLidas: await contarNaoLidas(db, usuario) };
    },
  );
};
