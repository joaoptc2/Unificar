/**
 * Rotas do recrutamento e do banco de talentos — {BASE_PATH}/api/rh
 * (docs/porte-rh-parte-c.md §3.1; RHC53–RHC59, RHC66–RHC69, XR212,
 * XR215, XR218, XR219, XR223, DR216).
 */
import { Readable } from 'node:stream';
import { sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { falhou, hoje, linhas, naoEncontrado, recusar, sucesso } from './comum';
import { celulaSegura, linhaCsv } from './funcionarios';
import { conferirDepartamento, opcoesDeDepartamento } from './parteC';
import {
  CABECALHO_CSV_BANCO,
  MENSAGENS_RECRUTAMENTO as MR,
  buscarVaga,
  colunasDoProcesso,
  criarVaga,
  etapaECandidatoDaVaga,
  fichaDoBanco,
  filtroDoBanco,
  linhaDoBanco,
  listaDeVagas,
  listaDoBanco,
} from './recrutamento';

const M = RH.MENSAGENS_RH_PARTE_C;
const ParamId = z.object({ id: z.coerce.number().int().positive().max(4294967295) });
const LOTE_CSV = 500;

interface LinhaCsvBanco {
  id: number;
  full_name: string;
  email: string;
  phone: string | null;
  area: string | null;
  job_title: string | null;
  status: string;
  created_at: string | null;
}

export const rotasDoRecrutamento: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;

  // ------------------------------------------------------------------ vagas (RHC53)
  app.get(
    '/recrutamento/vagas',
    {
      config: { perm: 'rh:recruitment.view' },
      schema: { querystring: z.object({ situacao: z.string().max(20).optional().default('') }) },
    },
    async (req) => ({ itens: await listaDeVagas(db, req.query.situacao) }),
  );

  app.get(
    '/recrutamento/vagas/opcoes',
    {
      config: { perm: ['rh:recruitment.create', 'rh:recruitment.edit'] },
      schema: {
        querystring: z.object({ id: z.coerce.number().int().nonnegative().max(4294967295).optional() }),
      },
    },
    async (req) => {
      const atual = req.query.id ? await buscarVaga(db, req.query.id) : null;
      return {
        departamentos: await opcoesDeDepartamento(db, atual?.department_id ?? null),
      } satisfies RH.OpcoesVaga;
    },
  );

  // ------------------------------------------------------------------ criar (RHC54, XR212)
  app.post(
    '/recrutamento/vagas',
    {
      config: { perm: { todas: ['rh:recruitment.view', 'rh:recruitment.create'] } },
      schema: { body: RH.FormularioVaga },
    },
    async (req, reply) => {
      const f = req.body;
      // `empty()` do PHP: o título "0" conta como vazio (revisão 1, fid1-03).
      if (f.titulo === '' || f.titulo === '0') return recusar(reply, M.tituloDaVaga);
      const recusa = await conferirDepartamento(db, f.departamentoId, null);
      if (recusa) return recusar(reply, recusa, 422, ['departamentoId']);
      let id: number;
      try {
        id = await criarVaga(db, f, autenticado(req).usuario.id);
      } catch (e) {
        return falhou(reply, 'Não foi possível salvar a vaga.', req, e);
      }
      await autenticado(req).auditar('create', 'recruitment_jobs', id);
      return reply.code(201).send(sucesso(M.vagaCriada, { id }));
    },
  );

  // ------------------------------------------------------------------ processo (RHC55, XR223)
  app.get(
    '/recrutamento/vagas/:id',
    { config: { perm: 'rh:recruitment.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const v = await buscarVaga(db, req.params.id);
      if (!v) return naoEncontrado(reply, M.vagaNaoEncontrada);
      const aberta = v.status === 'aberta';
      return {
        vaga: {
          id: v.id,
          titulo: v.title,
          descricao: v.description,
          requisitos: v.requirements,
          departamentoId: v.department_id,
          departamento: v.department_name,
          situacao: aberta ? 'aberta' : 'fechada',
          criadaEm: v.created_at,
        },
        linkPublico: aberta ? `${config.origem}${config.BASE_PATH}/publico/rh/vagas/${v.id}` : null,
        colunas: await colunasDoProcesso(db, v.id),
      };
    },
  );

  // ------------------------------------------------------------------ editar (RHC56, XR212, XR215)
  app.put(
    '/recrutamento/vagas/:id',
    {
      config: { perm: { todas: ['rh:recruitment.view', 'rh:recruitment.edit'] } },
      schema: { params: ParamId, body: RH.FormularioVaga },
    },
    async (req, reply) => {
      const v = await buscarVaga(db, req.params.id);
      if (!v) return naoEncontrado(reply, M.vagaNaoEncontrada);
      const f = req.body;
      // `empty()` do PHP: o título "0" conta como vazio (revisão 1, fid1-03).
      if (f.titulo === '' || f.titulo === '0') return recusar(reply, M.tituloDaVaga);
      const recusa = await conferirDepartamento(db, f.departamentoId, v.department_id);
      if (recusa) return recusar(reply, recusa, 422, ['departamentoId']);
      const situacao = f.situacao ?? (v.status === 'fechada' ? 'fechada' : 'aberta');
      await db.execute(sql`
        UPDATE rh_recruitment_jobs SET title = ${f.titulo}, description = ${f.descricao},
               requirements = ${f.requisitos}, department_id = ${f.departamentoId}, status = ${situacao}
         WHERE id = ${v.id}`);
      await autenticado(req).auditar('update', 'recruitment_jobs', v.id);
      return sucesso(M.vagaAtualizada, { id: v.id });
    },
  );

  // ------------------------------------------------------------------ excluir (RHC59, XR215)
  app.delete(
    '/recrutamento/vagas/:id',
    {
      config: { perm: { todas: ['rh:recruitment.view', 'rh:recruitment.delete'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const v = await buscarVaga(db, req.params.id);
      if (!v) return naoEncontrado(reply, M.vagaNaoEncontrada);
      await db.execute(sql`DELETE FROM rh_recruitment_jobs WHERE id = ${v.id}`);
      await autenticado(req).auditar('delete', 'recruitment_jobs', v.id);
      return sucesso(MR.vagaExcluida);
    },
  );

  // ------------------------------------------------------------------ mover (RHC57)
  app.post(
    '/recrutamento/vagas/:id/mover',
    {
      config: { perm: { todas: ['rh:recruitment.view', 'rh:recruitment.edit'] } },
      schema: {
        params: ParamId,
        body: RH.MoverCandidato.extend({ notas: z.string().max(5000).optional().default('') }),
      },
    },
    async (req, reply) => {
      const vagaId = req.params.id;
      const { candidatoId, etapaId } = req.body;
      if (!(await etapaECandidatoDaVaga(db, vagaId, candidatoId, etapaId))) {
        return reply.code(400).send({ ok: false, erro: 'validacao', mensagem: M.movimentoInvalido });
      }
      const notas = RH.stringRh(req.body.notas);
      await db.transaction(async (tx) => {
        await tx.execute(
          sql`UPDATE rh_candidates SET current_step_id = ${etapaId}, status = 'em_andamento' WHERE id = ${candidatoId}`,
        );
        await tx.execute(sql`
          INSERT INTO rh_candidate_progress (candidate_id, step_id, status, notes, evaluated_by, evaluated_at)
          VALUES (${candidatoId}, ${etapaId}, 'pendente', ${notas}, ${autenticado(req).usuario.id}, NOW())`);
      });
      await autenticado(req).auditar('update', 'candidates', candidatoId);
      return { ok: true, ...sucesso(M.candidatoMovido) };
    },
  );

  // ------------------------------------------------------------------ avaliar (RHC58, XR215)
  app.post(
    '/recrutamento/vagas/:id/avaliar',
    {
      config: { perm: { todas: ['rh:recruitment.view', 'rh:recruitment.edit'] } },
      schema: { params: ParamId, body: RH.AvaliarCandidato },
    },
    async (req, reply) => {
      const vagaId = req.params.id;
      if (!(await buscarVaga(db, vagaId))) return naoEncontrado(reply, M.vagaNaoEncontrada);
      const f = req.body;
      const da = await etapaECandidatoDaVaga(db, vagaId, f.candidatoId, f.etapaId);
      if (!da) return recusar(reply, M.movimentoInvalido);
      const nota =
        f.notas !== ''
          ? f.notas
          : `${f.resultado === 'aprovado' ? 'Aprovado' : 'Reprovado'} na etapa ${da.etapa}`;
      const [d] = linhas<{ dia: string }>(
        await db.execute(sql`SELECT DATE_FORMAT(${hoje()}, '%d/%m/%Y') AS dia`),
      );
      await db.execute(sql`
        UPDATE rh_candidates SET status = ${f.resultado},
               notes = CONCAT(IFNULL(notes, ''), '\n', ${`${d!.dia}: ${nota}`})
               ${f.resultado === 'reprovado' ? sql`, in_talent_pool = 1` : sql``}
         WHERE id = ${f.candidatoId}`);
      await autenticado(req).auditar('evaluate', 'candidates', f.candidatoId);
      return sucesso(M.candidatoAvaliado);
    },
  );

  // ------------------------------------------------------------------ banco de talentos (RHC66–RHC69)
  app.get(
    '/banco-de-talentos',
    { config: { perm: 'rh:talent_pool.view' }, schema: { querystring: RH.FiltroBancoDeTalentos } },
    async (req) => listaDoBanco(db, req.query),
  );

  app.get(
    '/banco-de-talentos/exportar.csv',
    { config: { perm: { todas: ['rh:talent_pool.view', 'rh:talent_pool.export'] } } },
    async (req, reply) => {
      const onde = filtroDoBanco({ busca: '', area: '' });
      const [c] = linhas<{ n: number }>(
        await db.execute(sql`SELECT COUNT(*) AS n FROM rh_candidates c ${onde}`),
      );
      const teto = config.RH_CSV_MAX_LINHAS;
      if (Number(c?.n ?? 0) > teto) {
        return recusar(reply, `A exportação passa de ${teto} linhas. Fale com o administrador.`, 413);
      }
      await autenticado(req).auditar('export', 'candidates', null);
      async function* gerar(): AsyncGenerator<string> {
        yield `\uFEFF${linhaCsv(CABECALHO_CSV_BANCO)}\n`;
        let ultimo: { nome: string; id: number } | null = null;
        let enviadas = 0;
        while (enviadas < teto) {
          const depois: SQL = ultimo
            ? sql`AND (c.full_name > ${ultimo.nome} OR (c.full_name = ${ultimo.nome} AND c.id > ${ultimo.id}))`
            : sql``;
          const lote: LinhaCsvBanco[] = linhas<LinhaCsvBanco>(
            await db.execute(sql`
              SELECT c.id, c.full_name, c.email, c.phone, c.area, rj.title AS job_title, c.status,
                     DATE_FORMAT(c.created_at, '%Y-%m-%d') AS created_at
                FROM rh_candidates c LEFT JOIN rh_recruitment_jobs rj ON c.job_id = rj.id
                ${onde} ${depois}
               ORDER BY c.full_name, c.id
               LIMIT ${Math.min(LOTE_CSV, teto - enviadas)}`),
          );
          if (lote.length === 0) break;
          enviadas += lote.length;
          const fim: LinhaCsvBanco = lote[lote.length - 1]!;
          ultimo = { nome: fim.full_name, id: Number(fim.id) };
          yield `${lote.map((l: LinhaCsvBanco) => linhaCsv(linhaDoBanco(l).map((v) => celulaSegura(v ?? '')))).join('\n')}\n`;
        }
      }
      return reply
        .type('text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="banco_talentos_${hoje()}.csv"`)
        .header('cache-control', 'no-store')
        .header('x-content-type-options', 'nosniff')
        .send(Readable.from(gerar()));
    },
  );

  app.get(
    '/banco-de-talentos/:id',
    { config: { perm: 'rh:talent_pool.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const f = await fichaDoBanco(db, req.params.id);
      if (!f) return naoEncontrado(reply, MR.foraDoBanco);
      return f;
    },
  );

  app.delete(
    '/banco-de-talentos/:id',
    {
      config: { perm: { todas: ['rh:talent_pool.view', 'rh:talent_pool.delete'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const r = await db.execute(
        sql`UPDATE rh_candidates SET in_talent_pool = 0 WHERE id = ${req.params.id} AND in_talent_pool = 1`,
      );
      if (Number((r as unknown as [{ affectedRows: number }])[0].affectedRows) === 0) {
        return naoEncontrado(reply, MR.foraDoBanco);
      }
      await autenticado(req).auditar('update', 'candidates', req.params.id);
      return sucesso(MR.removidoDoBanco);
    },
  );
};
