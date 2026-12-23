/**
 * Painel do Planejamento — porte de pages/dashboard.php
 * (docs/porte-planejamento.md, PL9–PL17) — e a lista de usuários ativos das
 * listas de escolha (PL8). Cada bloco só com a permissão de ver o recurso;
 * sem ela, contagens 0 e listas vazias, como no PHP.
 *
 * Divergência aplicada aqui: XPL2 ("Meus cartões" respeita a privacidade do
 * quadro: o PHP listava cartão de quadro privado de outra pessoa).
 */
import { and, asc, count, eq, inArray, isNotNull, isNull, lt, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  planBoardCards,
  planBoardColumns,
  planBoards,
  planDiagrams,
  planPlanItems,
  planPlans,
  users,
} from '@unificar/db';
import { Planejamento as P } from '@unificar/shared';
import { col as qualificada, hoje, L, pode, usuarioId, usuariosAtivos } from './comum';
import { quadrosVisiveis, sqlQuadroVisivel } from './quadros';

/** date('Y-m-d', strtotime('+N days')) a partir de hoje em São Paulo (sem horário de verão desde 2019). */
function maisDias(dia: string, n: number): string {
  const [a, m, d] = dia.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

export const rotasDoPainel: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  app.get(
    '/usuarios',
    {
      config: { perm: ['planejamento:plans.view', 'planejamento:boards.view'] },
      schema: { querystring: P.ConsultaUsuarios, response: { 200: P.UsuariosAtivosResposta } },
    },
    async (req) => {
      // XPL38: com ?plano=, o responsável geral e os dos itens já gravados entram mesmo
      // inativos (marcados), para o formulário do plano e o dos itens não os perderem.
      const planoId = Number(req.query.plano ?? '');
      if (!Number.isInteger(planoId) || planoId <= 0 || !(await pode(req, 'plans.view'))) {
        return { usuarios: await usuariosAtivos(db) };
      }
      const [plano] = await db
        .select({ dono: planPlans.ownerId })
        .from(planPlans)
        .where(and(eq(planPlans.id, planoId), isNull(planPlans.deletedAt)))
        .limit(1);
      if (!plano) return { usuarios: await usuariosAtivos(db) };
      const itens = await db
        .selectDistinct({ r: planPlanItems.responsibleId })
        .from(planPlanItems)
        .where(and(eq(planPlanItems.planId, planoId), isNotNull(planPlanItems.responsibleId)));
      return { usuarios: await usuariosAtivos(db, [plano.dono, ...itens.map((i) => i.r)]) };
    },
  );

  app.get(
    '/painel',
    { config: { perm: 'planejamento:dashboard.view' }, schema: { response: { 200: P.PainelResposta } } },
    async (req) => {
      const uid = usuarioId(req);
      const dia = hoje();
      const [
        verPlanos,
        verQuadros,
        verDiagramas,
        verModelos,
        criarPlano,
        criarQuadro,
        criarDiagrama,
        todosDiagramas,
        todosQuadros,
      ] = await Promise.all([
        pode(req, 'plans.view'),
        pode(req, 'boards.view'),
        pode(req, 'diagrams.view'),
        pode(req, 'templates.view'),
        pode(req, 'plans.create'),
        pode(req, 'boards.create'),
        pode(req, 'diagrams.create'),
        pode(req, 'diagrams.delete'),
        pode(req, 'boards.delete'),
      ]);
      const p = planPlans;
      const i = planPlanItems;
      const abertos = inArray(p.status, ['draft', 'active']);
      const pendentes = inArray(i.status, ['pending', 'in_progress']);

      // ---- contagens (PL9)
      const contar = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
      const planosAtivos = verPlanos
        ? await contar(
            db
              .select({ n: count() })
              .from(p)
              .where(and(isNull(p.deletedAt), eq(p.status, 'active'))),
          )
        : 0;
      const planosEmAberto = verPlanos
        ? await contar(
            db
              .select({ n: count() })
              .from(p)
              .where(and(isNull(p.deletedAt), abertos)),
          )
        : 0;
      const acoesAtrasadas = verPlanos
        ? await contar(
            db
              .select({ n: count() })
              .from(i)
              .innerJoin(p, eq(p.id, i.planId))
              .where(
                and(
                  isNull(p.deletedAt),
                  abertos,
                  inArray(i.kind, ['action', 'task']),
                  pendentes,
                  isNotNull(i.dueDate),
                  lt(i.dueDate, dia),
                ),
              ),
          )
        : 0;
      const visiveis = verQuadros ? await quadrosVisiveis(db, uid, todosQuadros, false, 'all') : [];
      let diagramas = 0;
      if (verDiagramas) {
        const conds: SQL[] = [isNull(planDiagrams.deletedAt)];
        if (!todosDiagramas)
          conds.push(or(eq(planDiagrams.isPublic, true), eq(planDiagrams.createdBy, uid))!);
        diagramas = await contar(
          db
            .select({ n: count() })
            .from(planDiagrams)
            .where(and(...conds)),
        );
      }

      // ---- minhas ações (PL12)
      const minhasAcoes = verPlanos
        ? await db
            .select({
              id: i.id,
              titulo: i.title,
              tipo: i.kind,
              status: i.status,
              prioridade: i.priority,
              progresso: i.progress,
              prazo: i.dueDate,
              planoId: p.id,
              planoTitulo: p.title,
            })
            .from(i)
            .innerJoin(p, eq(p.id, i.planId))
            .where(and(isNull(p.deletedAt), ne(p.status, 'archived'), eq(i.responsibleId, uid), pendentes))
            .orderBy(
              sql`(${i.dueDate} IS NULL)`,
              asc(i.dueDate),
              sql`FIELD(${i.priority},'high','medium','low')`,
              asc(i.id),
            )
            .limit(L.painelMinhas)
        : [];

      // ---- meus cartões (PL13; XPL2: só de quadros que a pessoa vê)
      const c = planBoardCards;
      const b = planBoards;
      const col = planBoardColumns;
      const meusCartoes = verQuadros
        ? await db
            .select({
              id: c.id,
              titulo: c.title,
              prioridade: c.priority,
              prazo: c.dueDate,
              pontos: c.points,
              quadroId: b.id,
              quadroNome: b.name,
              colunaNome: col.name,
            })
            .from(c)
            .innerJoin(b, eq(b.id, c.boardId))
            .innerJoin(col, eq(col.id, c.columnId))
            .where(
              and(
                isNull(b.archivedAt),
                eq(c.assigneeId, uid),
                isNull(c.completedAt),
                eq(col.isDone, false),
                todosQuadros ? undefined : sqlQuadroVisivel(uid),
              ),
            )
            .orderBy(
              sql`(${c.dueDate} IS NULL)`,
              asc(c.dueDate),
              sql`FIELD(${c.priority},'urgent','high','medium','low')`,
              asc(c.id),
            )
            .limit(L.painelMinhas)
        : [];

      // ---- próximos vencimentos e atrasos (PL15)
      const limite = maisDias(dia, L.painelDiasVencimento);
      const vencimentos: P.Vencimento[] = [];
      if (verPlanos) {
        const linhas = await db
          .select({
            id: i.id,
            titulo: i.title,
            prazo: i.dueDate,
            responsavelId: i.responsibleId,
            responsavelNome: i.responsibleName,
            responsavelUsuario: users.name,
            planoId: p.id,
            planoTitulo: p.title,
          })
          .from(i)
          .innerJoin(p, eq(p.id, i.planId))
          .leftJoin(users, eq(users.id, i.responsibleId))
          .where(and(isNull(p.deletedAt), abertos, pendentes, isNotNull(i.dueDate), lte(i.dueDate, limite)))
          .orderBy(asc(i.dueDate), asc(i.id))
          .limit(L.painelVencimentosPorFonte);
        for (const r of linhas) {
          vencimentos.push({
            tipo: 'item',
            id: r.id,
            titulo: r.titulo,
            prazo: r.prazo!,
            onde: r.planoTitulo,
            quem: r.responsavelId ? (r.responsavelUsuario ?? '') : (r.responsavelNome ?? ''),
            planoId: r.planoId,
            quadroId: null,
          });
        }
      }
      if (verQuadros) {
        const linhas = await db
          .select({
            id: c.id,
            titulo: c.title,
            prazo: c.dueDate,
            responsavel: users.name,
            quadroId: b.id,
            quadroNome: b.name,
          })
          .from(c)
          .innerJoin(b, eq(b.id, c.boardId))
          .leftJoin(users, eq(users.id, c.assigneeId))
          .where(
            and(
              isNull(b.archivedAt),
              isNull(c.completedAt),
              isNotNull(c.dueDate),
              lte(c.dueDate, limite),
              todosQuadros ? undefined : sqlQuadroVisivel(uid),
            ),
          )
          .orderBy(asc(c.dueDate), asc(c.id))
          .limit(L.painelVencimentosPorFonte);
        for (const r of linhas) {
          vencimentos.push({
            tipo: 'cartao',
            id: r.id,
            titulo: r.titulo,
            prazo: r.prazo!,
            onde: r.quadroNome,
            quem: r.responsavel ?? '',
            planoId: null,
            quadroId: r.quadroId,
          });
        }
      }
      // usort com strcmp (estável desde o PHP 8: no empate, a ordem de chegada)
      vencimentos.sort((x, y) => (x.prazo < y.prazo ? -1 : x.prazo > y.prazo ? 1 : 0));

      // ---- planos em andamento (PL16)
      const planosRecentes = verPlanos
        ? await db
            .select({
              id: p.id,
              titulo: p.title,
              status: p.status,
              progresso: p.progress,
              fim: p.endDate,
              responsavel: users.name,
              acoesTotal:
                sql<number>`(SELECT COUNT(*) FROM plan_plan_items i WHERE i.plan_id = ${qualificada(p.id)} AND i.kind = 'action')`.mapWith(
                  Number,
                ),
              acoesFeitas:
                sql<number>`(SELECT COUNT(*) FROM plan_plan_items i WHERE i.plan_id = ${qualificada(p.id)} AND i.kind = 'action' AND i.status = 'done')`.mapWith(
                  Number,
                ),
            })
            .from(p)
            .leftJoin(users, eq(users.id, p.ownerId))
            .where(and(isNull(p.deletedAt), abertos))
            .orderBy(sql`${p.updatedAt} DESC`)
            .limit(L.painelRecentes)
        : [];

      return {
        hoje: dia,
        contagens: { planosAtivos, planosEmAberto, acoesAtrasadas, quadros: visiveis.length, diagramas },
        minhasAcoes,
        meusCartoes,
        vencimentos: vencimentos.slice(0, L.painelVencimentos),
        planosRecentes,
        quadrosRecentes: visiveis.slice(0, L.painelRecentes).map((q) => ({
          id: q.id,
          nome: q.nome,
          tipo: q.tipo,
          privado: q.privado,
          cartoesTotal: q.cartoesTotal,
          cartoesFeitos: q.cartoesFeitos,
          membros: q.membros,
        })),
        pode: { verPlanos, verQuadros, verDiagramas, verModelos, criarPlano, criarQuadro, criarDiagrama },
      };
    },
  );
};
