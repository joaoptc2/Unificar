/**
 * Dashboard e Conformidade — porte de dashboard_index e das estatísticas de
 * M/models/document.php:362-429 (docs/porte-documentos-parte2.md,
 * DI86–DI95). Cada parte em seu try: erro numa consulta zera o que faltou e
 * a tela abre assim mesmo (DI86). Só o último lançamento de cada indicador é
 * lido (XI2).
 */
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { docDocuments, docIndicatorActions, docIndicators, notifications } from '@unificar/db';
import { Documentos } from '@unificar/shared';
import { autenticado } from '../../../contextos/autenticado';
import { agoraSaoPaulo, diasAte, hojeSaoPaulo } from '../../../nucleo/datas';
import { escopoDe, filtroDeSetor } from '../escopo';
import { contarIndicadores, listarIndicadores, ultimosValores } from './consultas';

const D = Documentos;
const d = docDocuments;

/**
 * Janela de "vencendo" do Dashboard — **padrão a confirmar pelo dono**
 * (docs/porte-documentos-parte2.md §5, item 6): 30 dias fixos, como o PHP
 * (NOTIFY_DAYS_BEFORE). A rotina usa o notify_days_before de cada
 * documento; unificar muda o número que o gestor vê.
 */
export const JANELA_VENCENDO_DO_PAINEL = 30;

export async function montarPainel(req: FastifyRequest, foco: number): Promise<Documentos.PainelResposta> {
  const ctx = autenticado(req);
  const { db } = req.server.deps.banco;
  const hospital = ctx.sessao.hospitalId;
  const e = await escopoDe(req);
  const setorDoc = filtroDeSetor(e, foco, d.sectorId);
  const hoje = hojeSaoPaulo();
  const janela = JANELA_VENCENDO_DO_PAINEL;
  const avisar = (onde: string, err: unknown) => req.log.error({ err }, `painel: ${onde} falhou`);

  const documentos = {
    total: 0,
    vencidos: 0,
    vencendo: 0,
    validos: 0,
    rascunhos: 0,
    aguardandoRevisao: 0,
    revisaoVencida: 0,
    naoControlados: 0,
  };
  let vencendo: Documentos.DocumentoDoPainel[] = [];
  let vencidos: Documentos.DocumentoDoPainel[] = [];
  let revisaoPendente: Documentos.DocumentoDoPainel[] = [];
  const indicadores = {
    total: 0,
    naMeta: 0,
    tolerancia: 0,
    foraDaMeta: 0,
    semDados: 0,
    foraDaMetaLista: [] as Documentos.IndicadorForaDaMeta[],
    limitada: false,
  };
  const planos = { abertos: 0, atrasados: 0 };
  const notif = { naoLidas: 0, recentes: [] as Documentos.NotificacaoDoModulo[] };

  const controlados = and(
    eq(d.hospitalId, hospital),
    isNull(d.deletedAt),
    sql`${d.isControlled} = 1`,
    setorDoc,
  );
  try {
    // document_stats (M/models/document.php:369-396)
    const [r] = await db
      .select({
        total: sql<number>`COUNT(*)`.mapWith(Number),
        vencidos:
          sql<number>`COALESCE(SUM(CASE WHEN ${d.expirationDate} IS NOT NULL AND ${d.expirationDate} < CURDATE() THEN 1 ELSE 0 END), 0)`.mapWith(
            Number,
          ),
        vencendo:
          sql<number>`COALESCE(SUM(CASE WHEN ${d.expirationDate} BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL ${janela} DAY) THEN 1 ELSE 0 END), 0)`.mapWith(
            Number,
          ),
        validos:
          sql<number>`COALESCE(SUM(CASE WHEN ${d.expirationDate} > DATE_ADD(CURDATE(), INTERVAL ${janela} DAY) THEN 1 ELSE 0 END), 0)`.mapWith(
            Number,
          ),
        rascunhos: sql<number>`COALESCE(SUM(CASE WHEN ${d.status} = 'draft' THEN 1 ELSE 0 END), 0)`.mapWith(
          Number,
        ),
        aguardandoRevisao:
          sql<number>`COALESCE(SUM(CASE WHEN ${d.status} = 'pending_review' THEN 1 ELSE 0 END), 0)`.mapWith(
            Number,
          ),
        revisaoVencida:
          sql<number>`COALESCE(SUM(CASE WHEN ${d.nextReviewDate} IS NOT NULL AND ${d.nextReviewDate} <= CURDATE() THEN 1 ELSE 0 END), 0)`.mapWith(
            Number,
          ),
      })
      .from(d)
      .where(controlados);
    if (r) Object.assign(documentos, r);
    const [u] = await db
      .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
      .from(d)
      .where(and(eq(d.hospitalId, hospital), isNull(d.deletedAt), sql`${d.isControlled} = 0`, setorDoc));
    documentos.naoControlados = u?.n ?? 0;

    const item = (l: { id: number; titulo: string; categoria: string | null; data: string | null }) => ({
      id: l.id,
      titulo: l.titulo,
      categoria: l.categoria,
      data: l.data!,
      dias: diasAte(l.data!, hoje) ?? 0,
    });
    vencendo = (
      await db
        .select({ id: d.id, titulo: d.title, categoria: d.category, data: d.expirationDate })
        .from(d)
        .where(
          and(
            controlados,
            sql`${d.expirationDate} BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL ${janela} DAY)`,
          ),
        )
        .orderBy(asc(d.expirationDate), asc(d.id))
        .limit(10)
    ).map(item);
    vencidos = (
      await db
        .select({ id: d.id, titulo: d.title, categoria: d.category, data: d.expirationDate })
        .from(d)
        .where(and(controlados, sql`${d.expirationDate} IS NOT NULL AND ${d.expirationDate} < CURDATE()`))
        .orderBy(desc(d.expirationDate), asc(d.id))
        .limit(10)
    ).map(item);
    revisaoPendente = (
      await db
        .select({ id: d.id, titulo: d.title, categoria: d.category, data: d.nextReviewDate })
        .from(d)
        .where(and(controlados, sql`${d.nextReviewDate} IS NOT NULL AND ${d.nextReviewDate} <= CURDATE()`))
        .orderBy(asc(d.nextReviewDate), asc(d.id))
        .limit(20)
    ).map(item);
  } catch (err) {
    avisar('documentos', err);
  }

  try {
    const filtro = { tipo: '', busca: '', categoria: '', acreditacao: '', responsavel: 0, foco };
    indicadores.total = await contarIndicadores(req, filtro);
    const lista = await listarIndicadores(req, filtro);
    indicadores.limitada = indicadores.total > lista.length;
    const ultimos = await ultimosValores(
      db,
      lista.map((l) => l.id),
    );
    for (const ind of lista) {
      const ultimo = ultimos.get(ind.id);
      if (ultimo !== undefined && ind.metaNumerica !== null) {
        const st = D.situacaoDaMeta(ultimo, ind.metaNumerica, ind.direcao, D.floatPhp(ind.tolerancia));
        if (st === 'met') indicadores.naMeta++;
        else if (st === 'tolerance') indicadores.tolerancia++;
        else {
          indicadores.foraDaMeta++;
          indicadores.foraDaMetaLista.push({
            id: ind.id,
            nome: ind.nome,
            categoria: ind.categoria,
            ultimo,
            meta: ind.metaNumerica,
            unidade: ind.unidade,
            casas: ind.casas,
          });
        }
      } else {
        indicadores.semDados++;
      }
    }
  } catch (err) {
    avisar('indicadores', err);
  }

  try {
    const ia = docIndicators;
    const a = docIndicatorActions;
    const [r] = await db
      .select({
        abertos:
          sql<number>`COALESCE(SUM(CASE WHEN ${a.status} IN ('pending','in_progress') THEN 1 ELSE 0 END), 0)`.mapWith(
            Number,
          ),
        atrasados:
          sql<number>`COALESCE(SUM(CASE WHEN ${a.status} IN ('pending','in_progress') AND ${a.dueDate} IS NOT NULL AND ${a.dueDate} < CURDATE() THEN 1 ELSE 0 END), 0)`.mapWith(
            Number,
          ),
      })
      .from(a)
      .innerJoin(ia, eq(ia.id, a.indicatorId))
      .where(
        and(
          isNull(a.deletedAt),
          isNull(ia.deletedAt),
          eq(ia.hospitalId, hospital),
          filtroDeSetor(e, foco, ia.sectorId),
        ),
      );
    planos.abertos = r?.abertos ?? 0;
    planos.atrasados = r?.atrasados ?? 0;
  } catch (err) {
    avisar('planos', err);
  }

  try {
    const n = notifications;
    const daPessoa = and(eq(n.module, 'documentos'), eq(n.userId, ctx.usuario.id));
    const [c] = await db
      .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
      .from(n)
      .where(and(daPessoa, isNull(n.readAt)));
    notif.naoLidas = c?.n ?? 0;
    notif.recentes = (
      await db
        .select({
          id: n.id,
          titulo: n.title,
          mensagem: n.message,
          tipo: n.type,
          em: n.createdAt,
          lidaEm: n.readAt,
        })
        .from(n)
        .where(daPessoa)
        .orderBy(desc(n.createdAt), desc(n.id))
        .limit(5)
    ).map((l) => ({
      id: l.id,
      titulo: l.titulo,
      mensagem: l.mensagem,
      tipo: l.tipo,
      em: l.em,
      lida: l.lidaEm !== null,
    }));
  } catch (err) {
    avisar('notificações', err);
  }

  const comDados = indicadores.naMeta + indicadores.tolerancia + indicadores.foraDaMeta;
  return {
    agora: agoraSaoPaulo(),
    janelaVencendoDias: janela,
    documentos,
    vencendo,
    vencidos,
    revisaoPendente,
    indicadores,
    planos,
    notificacoes: notif,
    percentuais: {
      docsEmDia: documentos.total > 0 ? D.roundPhp((documentos.validos * 100) / documentos.total, 1) : 0,
      indicadoresNaMeta:
        comDados > 0 ? D.roundPhp(((indicadores.naMeta + indicadores.tolerancia) * 100) / comDados, 1) : 0,
    },
    setorEmFocoId: foco,
  };
}
