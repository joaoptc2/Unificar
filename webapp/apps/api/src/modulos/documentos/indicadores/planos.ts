/**
 * Planos de ação (PDCA) — porte de indicators_actions, _action_list,
 * _action_create, _action_set_status e indicators_action_relink
 * (M/controllers/indicators.php:783-1016; docs/porte-documentos-parte2.md,
 * DI78–DI85) com XI2 (lista até 1 000 com os cartões contados no banco),
 * XI10 (descrição cortada em caracteres), XI17 (atrasada = prazo < hoje),
 * XI20 (trava) e XI28 (tipo e prazo conferidos antes de gravar).
 */
import { and, asc, count, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { docIndicatorActions, docIndicators, type Db } from '@unificar/db';
import { Documentos } from '@unificar/shared';
import { autenticado } from '../../../contextos/autenticado';
import { hojeSaoPaulo } from '../../../nucleo/datas';
import { escopoDe, filtroDeSetor } from '../escopo';

const D = Documentos;
const a = docIndicatorActions;
const i = docIndicators;

/** Ordem da lista: situação (pendente, em andamento, concluída, cancelada) e prazo (nulos primeiro). */
const ORDEM_SITUACAO = sql`FIELD(${a.status}, 'pending', 'in_progress', 'done', 'cancelled')`;

/** Ações não removidas de indicadores não removidos da unidade, no escopo e no foco (_action_list). */
async function ondeDosPlanos(req: FastifyRequest, foco: number, indicadorId: number): Promise<SQL> {
  const ctx = autenticado(req);
  const e = await escopoDe(req);
  return and(
    isNull(a.deletedAt),
    isNull(i.deletedAt),
    indicadorId > 0 ? eq(a.indicatorId, indicadorId) : undefined,
    eq(i.hospitalId, ctx.sessao.hospitalId),
    filtroDeSetor(e, foco, i.sectorId),
  )!;
}

/** Os 80 caracteres da descrição que a lista mostra (XI10: o PHP corta em bytes e perde o acento cortado). */
const CARACTERES_DA_DESCRICAO = 80;

/** Os `n` primeiros caracteres (code points, como o LEFT() do MariaDB em utf8mb4). */
function cortar(t: string | null, n: number): string | null {
  if (t === null) return null;
  const cps = Array.from(t);
  return cps.length <= n ? t : cps.slice(0, n).join('');
}

export async function listarPlanos(req: FastifyRequest, foco: number, indicadorId: number) {
  const { db } = req.server.deps.banco;
  const onde = await ondeDosPlanos(req, foco, indicadorId);
  const hoje = hojeSaoPaulo();
  const teto = D.TETOS_INDICADORES.planosNaLista;
  const linhas = await db
    .select({
      id: a.id,
      indicadorId: a.indicatorId,
      indicadorNome: i.name,
      titulo: a.title,
      // seg1-03: cortada no banco — a coluna inteira (TEXT, até 64 KB) de até
      // 1 001 ações não vem para a memória para mostrar 80 caracteres.
      descricao: sql<string | null>`LEFT(${a.description}, ${CARACTERES_DA_DESCRICAO})`,
      tipo: a.actionType,
      responsavel: a.responsible,
      prazo: a.dueDate,
      situacao: a.status,
    })
    .from(a)
    .innerJoin(i, eq(i.id, a.indicatorId))
    .where(onde)
    .orderBy(ORDEM_SITUACAO, asc(a.dueDate), asc(a.id))
    .limit(teto + 1);
  const [c] = await db
    .select({
      total: count(),
      pendentes: sql<number>`SUM(${a.status} = 'pending')`.mapWith(Number),
      emAndamento: sql<number>`SUM(${a.status} = 'in_progress')`.mapWith(Number),
      concluidas: sql<number>`SUM(${a.status} = 'done')`.mapWith(Number),
      atrasadas:
        sql<number>`SUM(${a.dueDate} IS NOT NULL AND ${a.dueDate} < ${hoje} AND ${a.status} NOT IN ('done', 'cancelled'))`.mapWith(
          Number,
        ),
    })
    .from(a)
    .innerJoin(i, eq(i.id, a.indicatorId))
    .where(onde);
  const itens = linhas.slice(0, teto).map((l) => ({
    ...l,
    descricao: cortar(l.descricao, CARACTERES_DA_DESCRICAO),
    tipo: l.tipo ?? 'corrective',
    situacao: l.situacao ?? 'pending',
    atrasada: l.prazo !== null && l.prazo < hoje && l.situacao !== 'done' && l.situacao !== 'cancelled',
  }));
  return {
    itens,
    total: Number(c?.total ?? 0),
    limitada: linhas.length > teto,
    cartoes: {
      pendentes: c?.pendentes ?? 0,
      emAndamento: c?.emAndamento ?? 0,
      concluidas: c?.concluidas ?? 0,
      atrasadas: c?.atrasadas ?? 0,
    },
  };
}

/**
 * A ação de um indicador da unidade, no escopo e no foco (o SELECT de
 * indicators_action_update_status e _relink), com trava na transação (XI20).
 */
export async function acharAcao(
  tx: Db,
  req: FastifyRequest,
  id: number,
  foco: number,
): Promise<{ id: number; indicadorId: number; titulo: string } | null> {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 4294967295) return null;
  const onde = await ondeDosPlanos(req, foco, 0);
  // A trava só na linha da ação (o MariaDB não tem FOR UPDATE OF).
  await tx.select({ id: a.id }).from(a).where(eq(a.id, id)).for('update');
  const [r] = await tx
    .select({ id: a.id, indicadorId: a.indicatorId, titulo: a.title })
    .from(a)
    .innerJoin(i, eq(i.id, a.indicatorId))
    .where(and(eq(a.id, id), onde))
    .limit(1);
  return r ?? null;
}

/** _action_create (DI83). */
export async function criarAcao(
  tx: Db,
  indicadorId: number,
  d: {
    titulo: string;
    descricao: string;
    responsavel: string;
    prazo: string | null;
    tipo: string;
    causaRaiz: string;
  },
  criadoPor: number,
): Promise<number> {
  const [r] = await tx.insert(a).values({
    indicatorId: indicadorId,
    title: d.titulo,
    description: d.descricao,
    responsible: d.responsavel,
    dueDate: d.prazo,
    status: 'pending',
    createdBy: criadoPor,
    actionType: d.tipo as (typeof a.actionType.enumValues)[number],
    rootCause: d.causaRaiz,
  });
  return r.insertId;
}

/** _action_set_status (DI84): concluída grava completed_at e, com verificação, verified_at. */
export async function mudarSituacao(
  tx: Db,
  id: number,
  situacao: string,
  verificacao: string,
): Promise<void> {
  const concluida = situacao === 'done';
  await tx
    .update(a)
    .set({
      status: situacao as (typeof a.status.enumValues)[number],
      updatedAt: sql`NOW()`,
      ...(concluida ? { completedAt: sql`NOW()` } : {}),
      ...(concluida && verificacao !== '' ? { verification: verificacao, verifiedAt: sql`NOW()` } : {}),
    })
    .where(and(eq(a.id, id), isNull(a.deletedAt)));
}

/** indicators_action_relink (DI85): o novo indicador e updated_at. */
export async function mudarVinculo(tx: Db, id: number, indicadorId: number): Promise<void> {
  await tx
    .update(a)
    .set({ indicatorId: indicadorId, updatedAt: sql`NOW()` })
    .where(and(eq(a.id, id), isNull(a.deletedAt)));
}
