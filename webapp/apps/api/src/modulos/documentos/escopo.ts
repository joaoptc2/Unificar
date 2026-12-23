/**
 * Escopo de setores e setor em foco — porte de modules/documentos/models/
 * sector.php (doc_sector_scope, doc_sector_allowed, doc_sector_where,
 * sector_list_for_user) e de doc_sectors_ensure_loaded
 * (includes/session.php:72-96). Requisitos D11–D15 de
 * docs/porte-documentos.md.
 *
 *  - Admin global ou sectors.view_all → todos os setores (escopo total).
 *  - Senão, só os setores em que a pessoa está incluída (doc_user_sectors),
 *    contados só os ativos, não excluídos e da unidade da sessão.
 *  - Documento sem setor é institucional e aparece para todos.
 *  - O setor em foco só ESTREITA a visão, nunca a amplia.
 *
 * O foco mora na sessão do app (DadosSessao.setorDocumentos), com as mesmas
 * regras do $_SESSION['doc_sector_id'] do PHP.
 */
import { and, asc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { MySqlColumn } from 'drizzle-orm/mysql-core';
import type { FastifyRequest } from 'fastify';
import { docSectors, docUserSectors, type Db } from '@unificar/db';
import { autenticado } from '../../contextos/autenticado';

export interface Escopo {
  /** Admin global ou sectors.view_all. */
  total: boolean;
  /** Setores da pessoa (ativos, não excluídos, da unidade), por nome. Vazio no escopo total. */
  ids: number[];
}

const escopos = new WeakMap<FastifyRequest, Promise<Escopo>>();

/** doc_sector_scope(): calculado uma vez por pedido (o cache de requisição do PHP). */
export function escopoDe(req: FastifyRequest): Promise<Escopo> {
  let e = escopos.get(req);
  if (!e) {
    e = calcularEscopo(req);
    escopos.set(req, e);
  }
  return e;
}

/** Depois de mexer em setores ou vínculos, o escopo do pedido é recalculado (doc_sector_scope_reset). */
export function esquecerEscopo(req: FastifyRequest): void {
  escopos.delete(req);
}

async function calcularEscopo(req: FastifyRequest): Promise<Escopo> {
  const ctx = autenticado(req);
  const total =
    ctx.usuario.isAdmin || (await ctx.permissoes.pode(ctx.usuario.id, 'documentos', 'sectors.view_all'));
  if (total) return { total: true, ids: [] };
  const { db } = req.server.deps.banco;
  const linhas = await db
    .select({ id: docSectors.id })
    .from(docUserSectors)
    .innerJoin(docSectors, eq(docSectors.id, docUserSectors.sectorId))
    .where(
      and(
        eq(docUserSectors.userId, ctx.usuario.id),
        isNull(docSectors.deletedAt),
        sql`${docSectors.isActive} = 1`,
        eq(docSectors.hospitalId, ctx.sessao.hospitalId),
      ),
    )
    .orderBy(asc(docSectors.name));
  return { total: false, ids: linhas.map((l) => l.id) };
}

/**
 * O vínculo da pessoa com UM setor, lido agora (sem o memo do pedido): as
 * mesmas condições de calcularEscopo — o vínculo em doc_user_sectors e o
 * setor ativo, não excluído e da unidade da sessão. É a releitura das
 * gravações em série (a importação, uma por linha; seg2-02 da correção das
 * correções), que não podem seguir no escopo do começo do pedido.
 */
export async function vinculadaAoSetorAgora(db: Db, req: FastifyRequest, setorId: number): Promise<boolean> {
  const ctx = autenticado(req);
  const [l] = await db
    .select({ id: docSectors.id })
    .from(docUserSectors)
    .innerJoin(docSectors, eq(docSectors.id, docUserSectors.sectorId))
    .where(
      and(
        eq(docUserSectors.userId, ctx.usuario.id),
        eq(docUserSectors.sectorId, setorId),
        isNull(docSectors.deletedAt),
        sql`${docSectors.isActive} = 1`,
        eq(docSectors.hospitalId, ctx.sessao.hospitalId),
      ),
    )
    .limit(1);
  return l !== undefined;
}

/** doc_sector_allowed(): setor nulo ou ≤ 0 (institucional) sempre; senão, escopo total ou o setor no escopo. */
export function setorPermitido(e: Escopo, setorId: number | null | undefined): boolean {
  if (!setorId || setorId <= 0) return true;
  return e.total || e.ids.includes(setorId);
}

/**
 * doc_sector_where(): o escopo e o foco juntos, como condição da consulta
 * (undefined = sem filtro).
 */
export function filtroDeSetor(e: Escopo, foco: number, coluna: MySqlColumn): SQL | undefined {
  if (e.total) return foco > 0 ? eq(coluna, foco) : undefined;
  if (foco > 0) {
    // Fora do escopo, a consulta não pode devolver nada.
    return e.ids.includes(foco) ? eq(coluna, foco) : sql`${coluna} IS NULL AND 1 = 0`;
  }
  // Sem setor algum: só o institucional.
  if (e.ids.length === 0) return isNull(coluna);
  return or(inArray(coluna, e.ids), isNull(coluna));
}

/** sector_find(): não excluído, de qualquer unidade e situação. */
export async function acharSetor(db: Db, id: number) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [s] = await db
    .select({
      id: docSectors.id,
      hospitalId: docSectors.hospitalId,
      name: docSectors.name,
      code: docSectors.code,
      isActive: docSectors.isActive,
    })
    .from(docSectors)
    .where(and(eq(docSectors.id, id), isNull(docSectors.deletedAt)))
    .limit(1);
  return s ?? null;
}

/**
 * sector_find_active(): ativo, da unidade e não excluído. Com
 * `aceitarInativo` (X4), basta existir na unidade.
 */
export async function acharSetorAtivo(
  db: Db,
  id: number,
  hospital: number,
  opcoes: { aceitarInativo?: boolean } = {},
) {
  const s = await acharSetor(db, id);
  if (!s || s.hospitalId !== hospital) return null;
  if (!s.isActive && !opcoes.aceitarInativo) return null;
  return s;
}

/** sector_list_for_user(): os setores ativos da unidade, por nome, filtrados pelo escopo (D14). */
export async function setoresOferecidos(req: FastifyRequest) {
  const ctx = autenticado(req);
  const { db } = req.server.deps.banco;
  const todos = await db
    .select({ id: docSectors.id, nome: docSectors.name, codigo: docSectors.code })
    .from(docSectors)
    .where(
      and(
        eq(docSectors.hospitalId, ctx.sessao.hospitalId),
        isNull(docSectors.deletedAt),
        sql`${docSectors.isActive} = 1`,
      ),
    )
    .orderBy(asc(docSectors.name));
  const e = await escopoDe(req);
  return e.total ? todos : todos.filter((s) => e.ids.includes(s.id));
}

export interface SetorEmFoco {
  id: number;
  nome: string;
}

/**
 * O setor em foco revalidado (D15, doc_sectors_ensure_loaded): setor
 * inexistente, inativo, de outra unidade ou fora do escopo volta o foco a 0
 * — e a sessão é regravada, como o PHP regrava $_SESSION.
 */
export async function setorEmFoco(req: FastifyRequest): Promise<SetorEmFoco> {
  const ctx = autenticado(req);
  const foco = ctx.sessao.setorDocumentos ?? 0;
  if (foco <= 0) return { id: 0, nome: '' };
  const s = await acharSetor(req.server.deps.banco.db, foco);
  if (
    !s ||
    !s.isActive ||
    s.hospitalId !== ctx.sessao.hospitalId ||
    !setorPermitido(await escopoDe(req), foco)
  ) {
    await gravarFoco(req, 0);
    return { id: 0, nome: '' };
  }
  return { id: foco, nome: s.name };
}

/** switch_sector_context(): grava o foco na sessão do Node. */
export async function gravarFoco(req: FastifyRequest, setorId: number): Promise<void> {
  const ctx = autenticado(req);
  const valor = setorId > 0 ? setorId : 0;
  if ((ctx.sessao.setorDocumentos ?? 0) === valor) return;
  ctx.sessao.setorDocumentos = valor;
  await req.server.deps.sessoes.gravar(ctx.idSessao, ctx.sessao);
}
