/**
 * Rotas da Administração de contas (contexto autenticado, ADMIN_GLOBAL;
 * docs/porte-administracao.md §3.1): usuários, ficha de permissões e grupos.
 * Toda gravação audita com o módulo 'admin' (config.modulo), como o PHP.
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { Administracao, ErroApi } from '@unificar/shared';
import {
  excluirGrupo,
  fichaPermissoes,
  formularioGrupo,
  gravarFicha,
  gravarGrupo,
  listarGrupos,
} from '../../admin/fichaPermissoes';
import { desativarUsuario, formularioUsuario, gravarUsuario, listarUsuarios } from '../../admin/usuarios';
import { autenticado } from '../../contextos/autenticado';
import { epocaDaSenha } from '../../nucleo/autenticacao';
import { gravadorDaApi } from '../../nucleo/contas';
import { ADMIN_GLOBAL, type ContextoAutenticado } from '../../tipos';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;
const doAdmin = { perm: ADMIN_GLOBAL, modulo: 'admin' } as const;

export const rotasDeContasAdmin: FastifyPluginAsyncZod = async (app) => {
  const { config, sessoes } = app.deps;
  const { db } = app.deps.banco;
  const gravador = gravadorDaApi(config);

  const auditor =
    (ctx: ContextoAutenticado) => (acao: string, id: number, detalhes?: Record<string, unknown> | null) =>
      ctx.auditar(acao, 'users', id, detalhes ?? null);

  /** Senha redefinida ou conta desativada: as sessões caem na hora; a própria sessão fica (XA11). */
  async function derrubarSessoes(ctx: ContextoAutenticado, id: number): Promise<void> {
    if (id === ctx.usuario.id) {
      ctx.sessao.pwdEpoch = await epocaDaSenha(db, id);
      await sessoes.gravar(ctx.idSessao, ctx.sessao);
      await sessoes.destruirTodasDoUsuario(id, ctx.idSessao);
    } else {
      await sessoes.destruirTodasDoUsuario(id);
    }
  }

  // ── Usuários ─────────────────────────────────────────────────────────
  app.get(
    '/usuarios',
    { config: doAdmin, schema: { querystring: A.FiltroUsuarios, response: { 200: A.PaginaUsuarios } } },
    async (req) => listarUsuarios(db, req.query),
  );

  app.get(
    '/usuarios/novo',
    { config: doAdmin, schema: { response: { 200: A.FormularioUsuario } } },
    async (req) => (await formularioUsuario(db, gravador, null, autenticado(req).usuario.id))!,
  );

  app.get(
    '/usuarios/:id',
    {
      config: doAdmin,
      schema: { params: A.ParamIdUsuario, response: { 200: A.FormularioUsuario, 404: ErroApi } },
    },
    async (req, reply) => {
      const f = await formularioUsuario(db, gravador, req.params.id, autenticado(req).usuario.id);
      if (!f) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.usuarioNaoEncontrado });
      return f;
    },
  );

  app.post(
    '/usuarios',
    {
      config: doAdmin,
      schema: {
        body: A.NovoUsuario,
        response: { 200: A.UsuarioGravado, 400: ErroApi, 403: ErroApi, 404: ErroApi },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const r = await gravarUsuario(db, gravador, req.body, {
        id: null,
        ator: ctx.usuario.id,
        auditar: auditor(ctx),
      });
      if (!r.ok) return reply.code(r.status).send({ erro: r.erro, mensagem: r.mensagem });
      return { id: r.id, mensagem: M.usuarioSalvo, destino: 'permissoes' as const };
    },
  );

  app.put(
    '/usuarios/:id',
    {
      config: doAdmin,
      schema: {
        params: A.ParamIdUsuario,
        body: A.EdicaoUsuario,
        response: { 200: A.UsuarioGravado, 400: ErroApi, 403: ErroApi, 404: ErroApi },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const r = await gravarUsuario(db, gravador, req.body, {
        id: req.params.id,
        ator: ctx.usuario.id,
        auditar: auditor(ctx),
      });
      if (!r.ok) return reply.code(r.status).send({ erro: r.erro, mensagem: r.mensagem });
      if (r.derrubarSessoes) await derrubarSessoes(ctx, r.id);
      return { id: r.id, mensagem: M.usuarioSalvo, destino: 'lista' as const };
    },
  );

  app.post(
    '/usuarios/:id/desativar',
    {
      config: doAdmin,
      schema: {
        params: A.ParamIdUsuario,
        response: { 200: A.RespostaComAviso, 400: ErroApi, 403: ErroApi, 404: ErroApi },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const r = await desativarUsuario(db, gravador, req.params.id, ctx.usuario.id);
      if (!r.ok) return reply.code(r.status).send({ erro: r.erro, mensagem: r.mensagem });
      await ctx.auditar('user.deactivate', 'users', req.params.id);
      await sessoes.destruirTodasDoUsuario(req.params.id);
      return { ok: true as const, mensagem: M.usuarioDesativado };
    },
  );

  // ── Ficha de permissões ──────────────────────────────────────────────
  app.get(
    '/usuarios/:id/permissoes',
    {
      config: doAdmin,
      schema: { params: A.ParamIdUsuario, response: { 200: A.FichaPermissoes, 404: ErroApi } },
    },
    async (req, reply) => {
      const f = await fichaPermissoes(db, req.params.id);
      if (!f) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.usuarioNaoEncontrado });
      return f;
    },
  );

  app.put(
    '/usuarios/:id/permissoes',
    {
      config: doAdmin,
      schema: {
        params: A.ParamIdUsuario,
        body: A.GravacaoFicha,
        response: { 200: A.ResultadoFicha, 404: ErroApi },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const corpo = A.GravacaoFicha.parse(req.body);
      const r = await gravarFicha(db, req.params.id, ctx.usuario.id, corpo);
      if (!r.ok) return reply.code(r.status).send({ erro: r.erro, mensagem: r.mensagem });
      await ctx.auditar('perms.user_update', 'users', req.params.id, r.detalhes);
      return { concedidas: r.concedidas, revogadas: r.revogadas, avisos: r.avisos };
    },
  );

  // ── Grupos ───────────────────────────────────────────────────────────
  app.get('/grupos', { config: doAdmin, schema: { response: { 200: A.ListaGrupos } } }, async () =>
    listarGrupos(db),
  );

  app.get(
    '/grupos/novo',
    { config: doAdmin, schema: { response: { 200: A.FormularioGrupo } } },
    async () => (await formularioGrupo(db, null))!,
  );

  app.get(
    '/grupos/:id',
    {
      config: doAdmin,
      schema: { params: A.ParamIdGrupo, response: { 200: A.FormularioGrupo, 404: ErroApi } },
    },
    async (req, reply) => {
      const f = await formularioGrupo(db, req.params.id);
      if (!f) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.grupoNaoEncontrado });
      return f;
    },
  );

  const gravar = async (
    ctx: ContextoAutenticado,
    id: number | null,
    corpo: Administracao.GravacaoGrupo,
  ): Promise<{ status: 200 | 400 | 404; corpo: unknown }> => {
    const e = A.GravacaoGrupo.parse(corpo);
    const r = await gravarGrupo(db, id, ctx.usuario.id, e);
    if (!r.ok) return { status: r.status, corpo: { erro: r.erro, mensagem: r.mensagem } };
    await ctx.auditar('perms.group_save', 'user_groups', r.id, r.detalhes);
    return { status: 200, corpo: { id: r.id, mensagem: M.grupoSalvo } };
  };

  app.post(
    '/grupos',
    {
      config: doAdmin,
      schema: { body: A.GravacaoGrupo, response: { 200: A.ResultadoGrupo, 400: ErroApi, 404: ErroApi } },
    },
    async (req, reply) => {
      const r = await gravar(autenticado(req), null, req.body);
      return reply.code(r.status).send(r.corpo as never);
    },
  );

  app.put(
    '/grupos/:id',
    {
      config: doAdmin,
      schema: {
        params: A.ParamIdGrupo,
        body: A.GravacaoGrupo,
        response: { 200: A.ResultadoGrupo, 400: ErroApi, 404: ErroApi },
      },
    },
    async (req, reply) => {
      const r = await gravar(autenticado(req), req.params.id, req.body);
      return reply.code(r.status).send(r.corpo as never);
    },
  );

  app.delete(
    '/grupos/:id',
    {
      config: doAdmin,
      schema: { params: A.ParamIdGrupo, response: { 200: A.RespostaComAviso, 404: ErroApi } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      if (!(await excluirGrupo(db, req.params.id))) {
        return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.grupoNaoEncontrado });
      }
      await ctx.auditar('perms.group_delete', 'user_groups', req.params.id);
      return { ok: true as const, mensagem: M.grupoExcluido };
    },
  );
};
