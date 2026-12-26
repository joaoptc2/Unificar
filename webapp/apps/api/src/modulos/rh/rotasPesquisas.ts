/**
 * Rotas das pesquisas — {BASE_PATH}/api/rh/pesquisas (docs/porte-rh-parte-c.md
 * §3.1; RHC38–RHC51, XR211, XR215, XR223, XR224, DR206, DR207, DR213).
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { falhou, idInserido, naoEncontrado, recusar, sucesso } from './comum';
import { despachoSemDerrubar, mensagemComDespacho } from './comunicados';
import {
  CODIGO_CONTADOR,
  JaRespondeu,
  MENSAGEM_CONTADOR,
  aberta,
  buscarPesquisa,
  contadorPronto,
  contarParticipacoes,
  despacharPesquisa,
  doPublico,
  gravarPerguntas,
  gravarResposta,
  listaDePesquisas,
  participou,
  perguntasDaPesquisa,
  pesquisasDoPortal,
  resultados,
  type LinhaPesquisa,
} from './pesquisas';
import {
  conferirDepartamento,
  departamentoDaConta,
  opcoesDeDepartamento,
  podeAlgumaRh,
  podeRh,
  vinculoDoPortal,
} from './parteC';
import { semPermissao } from './rotasFuncionarios';

const M = RH.MENSAGENS_RH_PARTE_C;
const GERENCIA = ['surveys.create', 'surveys.edit', 'surveys.delete'] as const;
const ParamId = z.object({ id: z.coerce.number().int().positive().max(4294967295) });

/** O formulário de edição como a tela o carrega. */
export interface PesquisaEdicao {
  id: number;
  titulo: string;
  descricao: string | null;
  tipo: RH.TipoPesquisa;
  situacao: RH.SituacaoPesquisa;
  anonima: boolean;
  departamentoId: number | null;
  portal: boolean;
  enviarEmail: boolean;
  emailEnviadoEm: string | null;
  inicio: string | null;
  fim: string | null;
}

export const rotasDasPesquisas: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;

  // ------------------------------------------------------------------ lista (RHC39, DR213, XR223)
  app.get('/pesquisas', { config: { perm: 'rh:surveys.view' } }, async (req) => {
    const usuarioId = autenticado(req).usuario.id;
    if (await podeAlgumaRh(req, GERENCIA)) {
      return { itens: await listaDePesquisas(db, true), gerencia: true };
    }
    if (await podeRh(req, 'my.view')) {
      return {
        portal: await pesquisasDoPortal(db, usuarioId, await departamentoDaConta(db, usuarioId)),
        gerencia: false,
      };
    }
    return { itens: await listaDePesquisas(db, false), gerencia: false };
  });

  // ------------------------------------------------------------------ opções (XR211)
  app.get(
    '/pesquisas/opcoes',
    {
      config: { perm: ['rh:surveys.create', 'rh:surveys.edit'] },
      schema: {
        querystring: z.object({ id: z.coerce.number().int().nonnegative().max(4294967295).optional() }),
      },
    },
    async (req) => {
      const atual = req.query.id ? await buscarPesquisa(db, req.query.id) : null;
      return {
        departamentos: await opcoesDeDepartamento(db, atual?.department_id ?? null),
      } satisfies RH.OpcoesPesquisa;
    },
  );

  // ------------------------------------------------------------------ edição (RHC40)
  app.get(
    '/pesquisas/:id/edicao',
    { config: { perm: { todas: ['rh:surveys.view', 'rh:surveys.edit'] } }, schema: { params: ParamId } },
    async (req, reply) => {
      const p = await buscarPesquisa(db, req.params.id);
      if (!p) return naoEncontrado(reply, M.pesquisaNaoEncontrada);
      const pesquisa: PesquisaEdicao = {
        id: p.id,
        titulo: p.title,
        descricao: p.description,
        tipo: (RH.TIPOS_PESQUISA as readonly string[]).includes(p.type)
          ? (p.type as RH.TipoPesquisa)
          : 'clima',
        situacao: (RH.SITUACOES_PESQUISA as readonly string[]).includes(p.status)
          ? (p.status as RH.SituacaoPesquisa)
          : 'rascunho',
        anonima: p.anonymous === 1,
        departamentoId: p.department_id,
        portal: p.show_in_portal === 1,
        enviarEmail: p.send_email === 1,
        emailEnviadoEm: p.emailed_at,
        inicio: p.starts_at,
        fim: p.ends_at,
      };
      return {
        pesquisa,
        perguntas: await perguntasDaPesquisa(db, p.id),
        congeladas: (await contarParticipacoes(db, p.id)) > 0,
        opcoes: { departamentos: await opcoesDeDepartamento(db, p.department_id) },
      };
    },
  );

  // ------------------------------------------------------------------ criar e editar (RHC40–RHC44)
  app.post(
    '/pesquisas',
    {
      config: { perm: { todas: ['rh:surveys.view', 'rh:surveys.create'] } },
      schema: { body: RH.FormularioPesquisa },
    },
    async (req, reply) => {
      const f = req.body;
      if (f.titulo === '') return recusar(reply, M.tituloObrigatorio);
      const perguntas = RH.normalizarPerguntas(f.perguntas);
      if (perguntas.length === 0) return recusar(reply, M.semPerguntaValida);
      const recusa = await conferirDepartamento(db, f.departamentoId, null);
      if (recusa) return recusar(reply, recusa, 422, ['departamentoId']);
      let id = 0;
      let n = 0;
      try {
        await db.transaction(async (tx) => {
          id = idInserido(
            await tx.execute(sql`
              INSERT INTO rh_surveys (title, description, type, anonymous, department_id, show_in_portal,
                                      send_email, status, starts_at, ends_at, created_by)
              VALUES (${f.titulo}, ${f.descricao}, ${f.tipo}, ${f.anonima ? 1 : 0}, ${f.departamentoId},
                      ${f.portal ? 1 : 0}, ${f.enviarEmail ? 1 : 0}, ${f.situacao}, ${f.inicio || null},
                      ${f.fim || null}, ${autenticado(req).usuario.id})`),
          );
          n = await gravarPerguntas(
            tx,
            id,
            perguntas.map((q) => ({ ...q, id: 0 })),
          );
        });
      } catch (e) {
        return falhou(reply, 'Não foi possível salvar a pesquisa.', req, e);
      }
      await autenticado(req).auditar('create', 'surveys', id);
      const { despacho, pendente } =
        f.situacao === 'ativa'
          ? await despachoSemDerrubar(req.log, () => despacharPesquisa(db, config, id))
          : { despacho: { notificados: 0, emailsEnfileirados: 0 }, pendente: false };
      return reply.code(201).send(
        sucesso(mensagemComDespacho(`Pesquisa criada com ${n} pergunta(s).`, despacho, pendente), {
          id,
          despacho,
        }),
      );
    },
  );

  app.put(
    '/pesquisas/:id',
    {
      config: { perm: { todas: ['rh:surveys.view', 'rh:surveys.edit'] } },
      schema: { params: ParamId, body: RH.FormularioPesquisa },
    },
    async (req, reply) => {
      const antiga = await buscarPesquisa(db, req.params.id);
      if (!antiga) return naoEncontrado(reply, M.pesquisaNaoEncontrada);
      const f = req.body;
      if (f.titulo === '') return recusar(reply, M.tituloObrigatorio);
      const perguntas = RH.normalizarPerguntas(f.perguntas);
      if (perguntas.length === 0) return recusar(reply, M.semPerguntaValida);
      const recusa = await conferirDepartamento(db, f.departamentoId, antiga.department_id);
      if (recusa) return recusar(reply, recusa, 422, ['departamentoId']);
      const enviarEmail = antiga.emailed_at ? antiga.send_email === 1 : f.enviarEmail;
      let mensagem: string = M.pesquisaAtualizada;
      try {
        await db.transaction(async (tx) => {
          await tx.execute(sql`
            UPDATE rh_surveys SET title = ${f.titulo}, description = ${f.descricao}, type = ${f.tipo},
                   anonymous = ${f.anonima ? 1 : 0}, department_id = ${f.departamentoId},
                   show_in_portal = ${f.portal ? 1 : 0}, send_email = ${enviarEmail ? 1 : 0},
                   status = ${f.situacao}, starts_at = ${f.inicio || null}, ends_at = ${f.fim || null}
             WHERE id = ${antiga.id}`);
          // Com participação, as perguntas ficam congeladas (RHC43).
          const [c] = (
            (await tx.execute(
              sql`SELECT COUNT(*) AS n FROM rh_survey_participations WHERE survey_id = ${antiga.id} FOR UPDATE`,
            )) as unknown as [{ n: number }[]]
          )[0];
          if (Number(c?.n ?? 0) === 0) await gravarPerguntas(tx, antiga.id, perguntas);
          else mensagem += M.perguntasCongeladas;
        });
      } catch (e) {
        return falhou(reply, 'Não foi possível salvar a pesquisa.', req, e);
      }
      await autenticado(req).auditar('update', 'surveys', antiga.id);
      const { despacho, pendente } =
        f.situacao === 'ativa'
          ? await despachoSemDerrubar(req.log, () => despacharPesquisa(db, config, antiga.id))
          : { despacho: { notificados: 0, emailsEnfileirados: 0 }, pendente: false };
      return sucesso(mensagemComDespacho(mensagem, despacho, pendente), { id: antiga.id, despacho });
    },
  );

  // ------------------------------------------------------------------ encerrar e excluir (RHC45, RHC46, XR215)
  app.post(
    '/pesquisas/:id/encerrar',
    { config: { perm: { todas: ['rh:surveys.view', 'rh:surveys.edit'] } }, schema: { params: ParamId } },
    async (req, reply) => {
      const p = await buscarPesquisa(db, req.params.id);
      if (!p) return naoEncontrado(reply, M.pesquisaNaoEncontrada);
      await db.execute(sql`UPDATE rh_surveys SET status = 'encerrada' WHERE id = ${p.id}`);
      await autenticado(req).auditar('close', 'surveys', p.id);
      return sucesso(M.pesquisaEncerrada, { id: p.id });
    },
  );

  app.delete(
    '/pesquisas/:id',
    { config: { perm: { todas: ['rh:surveys.view', 'rh:surveys.delete'] } }, schema: { params: ParamId } },
    async (req, reply) => {
      const p = await buscarPesquisa(db, req.params.id);
      if (!p) return naoEncontrado(reply, M.pesquisaNaoEncontrada);
      await db.execute(sql`DELETE FROM rh_surveys WHERE id = ${p.id}`);
      await autenticado(req).auditar('delete', 'surveys', p.id);
      return sucesso(M.pesquisaExcluida);
    },
  );

  // ------------------------------------------------------------------ resultados (RHC48)
  app.get(
    '/pesquisas/:id/resultados',
    { config: { perm: { todas: ['rh:surveys.view'] } }, schema: { params: ParamId } },
    async (req, reply) => {
      if (!(await podeAlgumaRh(req, ['surveys.create', 'surveys.edit']))) return semPermissao(reply);
      const p = await buscarPesquisa(db, req.params.id);
      if (!p) return naoEncontrado(reply, M.pesquisaNaoEncontrada);
      const usuarioId = autenticado(req).usuario.id;
      return {
        ...(await resultados(db, p)),
        respondida: await participou(db, p.id, usuarioId),
        doPublico: doPublico(p, await departamentoDaConta(db, usuarioId)),
        podeResponderForaDoPublico: await podeRh(req, 'surveys.create'),
      };
    },
  );

  // ------------------------------------------------------------------ portal (RHC51)
  app.get(
    '/pesquisas/:id/portal',
    { config: { perm: { todas: ['rh:my.view', 'rh:surveys.view'] } }, schema: { params: ParamId } },
    async (req, reply) => {
      const v = await vinculoDoPortal(req, reply, db);
      if ('resposta' in v) return v.resposta;
      const p = await buscarPesquisa(db, req.params.id);
      if (!p || p.show_in_portal !== 1 || !doPublico(p, v.departamento)) {
        return naoEncontrado(reply, M.pesquisaIndisponivel);
      }
      return {
        pesquisa: {
          id: p.id,
          titulo: p.title,
          descricao: p.description,
          tipo: p.type,
          anonima: p.anonymous === 1,
          fim: p.ends_at,
        },
        respondida: await participou(db, p.id, autenticado(req).usuario.id),
        aberta: aberta(p),
        perguntas: await perguntasDaPesquisa(db, p.id),
      };
    },
  );

  // ------------------------------------------------------------------ responder (RHC49, RHC50, XR224, DR207)
  app.post(
    '/pesquisas/:id/respostas',
    { config: { perm: 'rh:surveys.view' }, schema: { params: ParamId, body: RH.RespostaPesquisa } },
    async (req, reply) => {
      const usuarioId = autenticado(req).usuario.id;
      const p = await buscarPesquisa(db, req.params.id);
      if (!p || !aberta(p)) return recusar(reply, M.pesquisaIndisponivel, 404);
      if (!doPublico(p, await departamentoDaConta(db, usuarioId)) && !(await podeRh(req, 'surveys.create'))) {
        return recusar(reply, M.foraDoDepartamento, 403);
      }
      if (await participou(db, p.id, usuarioId)) return recusar(reply, M.jaRespondeu, 409);
      const r = await conferir(p, req.body.respostas);
      if ('erros' in r) {
        return recusar(reply, M.responderCorretamente + r.erros.map(RH.trechoDaPergunta).join('; '));
      }
      // DR207: o contador da tabela acima da faixa dos anônimos, conferido antes de gravar.
      if (!(await contadorPronto(db))) {
        req.log.error({ codigo: CODIGO_CONTADOR }, 'rh: pesquisa sem o contador da U4');
        return recusar(reply, MENSAGEM_CONTADOR, 503);
      }
      try {
        await gravarResposta(db, p, usuarioId, r.linhas);
      } catch (e) {
        if (e instanceof JaRespondeu) return recusar(reply, M.jaRespondeu, 409);
        const err = e as { name?: string; code?: string };
        req.log.error(
          { tipo: err?.name ?? 'Error', codigo: err?.code ?? null },
          'rh: resposta de pesquisa falhou',
        );
        return recusar(reply, M.erroAoRegistrar, 500);
      }
      return sucesso(M.respostaRegistrada);
    },
  );

  async function conferir(
    p: LinhaPesquisa,
    respostas: Record<string, unknown>,
  ): Promise<
    { linhas: { perguntaId: number; rating: number | null; answer: string | null }[] } | { erros: string[] }
  > {
    const linhas: { perguntaId: number; rating: number | null; answer: string | null }[] = [];
    const erros: string[] = [];
    for (const q of await perguntasDaPesquisa(db, p.id)) {
      const v = RH.conferirResposta(
        { tipo: q.tipo, obrigatoria: q.obrigatoria, opcoes: q.opcoes },
        Object.hasOwn(respostas, String(q.id)) ? respostas[String(q.id)] : undefined,
      );
      if (v === false) erros.push(q.pergunta);
      else if (v !== null) linhas.push({ perguntaId: q.id, rating: v.rating, answer: v.answer });
    }
    return erros.length > 0 ? { erros } : { linhas };
  }
};
