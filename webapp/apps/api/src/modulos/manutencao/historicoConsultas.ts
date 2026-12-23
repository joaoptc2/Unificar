/**
 * As consultas do histórico do equipamento com TETO (carga2-01, XM30): o PHP
 * trazia todas as OS, peças e mudanças de status e montava tudo na memória
 * (com milhares de OS num equipamento, o PHP-FPM derrubava só o pedido, 500
 * por memory_limit; o Node segurava o laço de eventos de todos e, com pedidos
 * simultâneos, morria por falta de heap).
 *
 * Aqui:
 *  - os totais (custo, tempo parado, MTBF, contagens) somam TODAS as OS, lidas
 *    em páginas na ordem do PHP (created_at DESC), só com as colunas da conta,
 *    e as peças de cada página; nada fica guardado além das somas;
 *  - a lista de OS e a linha do tempo trazem só os `itens` mais recentes,
 *    com a contagem do que ficou de fora; a linha do tempo junta os mais
 *    recentes de cada fonte e corta (a ordem tem a chave de desempate do
 *    PHP, montarLinhaDoTempo);
 *  - calibrações e planos (parte b) com o mesmo teto.
 */
import { and, asc, desc, eq, inArray, isNotNull, lt, or, sql } from 'drizzle-orm';
import {
  manEquipmentCalibrations,
  manMaintenancePlans,
  manOsHistory,
  manOsParts,
  manParts,
  manServiceOrders,
  users,
  type Db,
} from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import {
  SomaDoHistorico,
  montarLinhaDoTempo,
  type EquipamentoDoHistorico,
  type OsDaLinhaDoTempo,
  type PecaParaCusto,
} from './historico';

const T = Manutencao.TEXTOS_GRAVADOS_MANUTENCAO;

export interface TetosDoHistorico {
  /** Linhas de cada lista e eventos da linha do tempo. */
  itens: number;
  /** OS lidas por consulta na soma dos totais. */
  pagina: number;
}

const contar = sql<number>`COUNT(*)`.mapWith(Number);

interface Cursor {
  createdAt: string;
  id: number;
}
type OsDaPagina = Omit<OsDaLinhaDoTempo, 'custo'>;

/** Os dados do histórico do equipamento `id` (já conferido na unidade `hid`). */
export async function dadosDoHistorico(
  db: Db,
  hid: number,
  id: number,
  eq0: EquipamentoDoHistorico,
  agora: number,
  tetos: TetosDoHistorico,
) {
  const so = manServiceOrders;
  const doEquipamento = and(eq(so.equipmentId, id), eq(so.hospitalId, hid));

  // ── Totais: todas as OS, em páginas, na ordem do PHP ────────────────────
  const soma = new SomaDoHistorico(agora);
  const primeiras: OsDaLinhaDoTempo[] = [];
  let totalPecas = 0;
  let depoisDe: Cursor | null = null;
  for (;;) {
    const cursor: Cursor | null = depoisDe;
    const pagina: OsDaPagina[] = await db
      .select({
        id: so.id,
        osNumber: so.osNumber,
        title: so.title,
        type: so.type,
        status: so.status,
        priority: so.priority,
        createdAt: so.createdAt,
        completedAt: so.completedAt,
        downtimeStart: so.downtimeStart,
        downtimeEnd: so.downtimeEnd,
        cost: so.cost,
        laborHours: so.laborHours,
        laborCostPerHour: so.laborCostPerHour,
        techName: users.name,
      })
      .from(so)
      .leftJoin(users, eq(users.id, so.assignedTo))
      .where(
        cursor
          ? and(
              doEquipamento,
              or(
                lt(so.createdAt, cursor.createdAt),
                and(eq(so.createdAt, cursor.createdAt), lt(so.id, cursor.id)),
              ),
            )
          : doEquipamento,
      )
      .orderBy(desc(so.createdAt), desc(so.id))
      .limit(tetos.pagina);
    if (pagina.length === 0) break;
    // As peças da página (o JOIN com man_parts é o do PHP: peça apagada não conta).
    const pecas = await db
      .select({ osId: manOsParts.osId, quantity: manOsParts.quantity, unitCost: manOsParts.unitCost })
      .from(manOsParts)
      .innerJoin(manParts, eq(manParts.id, manOsParts.partId))
      .where(
        inArray(
          manOsParts.osId,
          pagina.map((o) => o.id),
        ),
      )
      .orderBy(asc(manOsParts.createdAt), asc(manOsParts.id));
    totalPecas += pecas.length;
    const porOs = new Map<number, PecaParaCusto[]>();
    for (const p of pecas) {
      const lista = porOs.get(p.osId);
      if (lista) lista.push(p);
      else porOs.set(p.osId, [p]);
    }
    for (const o of pagina) {
      const custo = soma.somar(o, porOs.get(o.id) ?? []);
      if (primeiras.length < tetos.itens) primeiras.push({ ...o, custo });
    }
    if (pagina.length < tetos.pagina) break;
    const ultima: OsDaPagina = pagina[pagina.length - 1]!;
    depoisDe = { createdAt: ultima.createdAt, id: ultima.id };
  }

  // Os custos das calibrações na ordem do PHP (só a coluna da conta).
  const ec = manEquipmentCalibrations;
  const daCalibracao = and(eq(ec.equipmentId, id), eq(ec.hospitalId, hid));
  const custosDasCalibracoes = (
    await db
      .select({ cost: ec.cost })
      .from(ec)
      .where(daCalibracao)
      .orderBy(desc(ec.calibrationDate), desc(ec.id))
  ).map((c) => c.cost);
  const totais = soma.totais(eq0, custosDasCalibracoes);

  // ── As fontes da linha do tempo: os mais recentes de cada uma ──────────
  const n = tetos.itens;
  const pecasRecentes = await db
    .select({
      id: manOsParts.id,
      osId: manOsParts.osId,
      quantity: manOsParts.quantity,
      unitCost: manOsParts.unitCost,
      createdAt: manOsParts.createdAt,
      partName: manParts.name,
      partCode: manParts.code,
      osNumber: so.osNumber,
      osCreatedAt: so.createdAt,
    })
    .from(manOsParts)
    .innerJoin(manParts, eq(manParts.id, manOsParts.partId))
    .innerJoin(so, eq(so.id, manOsParts.osId))
    .where(doEquipamento)
    .orderBy(desc(manOsParts.createdAt), desc(so.createdAt), desc(so.id), asc(manOsParts.id))
    .limit(n);
  const h = manOsHistory;
  const statusDoEquipamento = and(doEquipamento, eq(h.action, T.historicoStatusAlterado));
  const statusRecentes = await db
    .select({
      id: h.id,
      osId: h.osId,
      action: h.action,
      details: h.details,
      userName: h.userName,
      createdAt: h.createdAt,
      osNumber: so.osNumber,
    })
    .from(h)
    .innerJoin(so, eq(so.id, h.osId))
    .where(statusDoEquipamento)
    .orderBy(desc(h.createdAt), asc(h.id))
    .limit(n);
  const [nStatus] = await db
    .select({ n: contar })
    .from(h)
    .innerJoin(so, eq(so.id, h.osId))
    .where(statusDoEquipamento);

  const calibracoes = await db
    .select({
      id: ec.id,
      calibrationDate: ec.calibrationDate,
      nextDate: ec.nextDate,
      result: ec.result,
      responsibleBody: ec.responsibleBody,
      responsiblePerson: ec.responsiblePerson,
      cost: ec.cost,
    })
    .from(ec)
    .where(daCalibracao)
    .orderBy(desc(ec.calibrationDate), desc(ec.id))
    .limit(n);

  const mp = manMaintenancePlans;
  const doPlano = and(eq(mp.equipmentId, id), eq(mp.hospitalId, hid));
  const colunasDoPlano = {
    id: mp.id,
    title: mp.title,
    frequency: mp.frequency,
    nextDate: mp.nextDate,
    lastExecuted: mp.lastExecuted,
    status: mp.status,
    createdAt: mp.createdAt,
  };
  const planos = await db
    .select(colunasDoPlano)
    .from(mp)
    .where(doPlano)
    .orderBy(asc(mp.nextDate), asc(mp.id))
    .limit(n);
  const planosCriados = await db
    .select(colunasDoPlano)
    .from(mp)
    .where(doPlano)
    .orderBy(desc(mp.createdAt), asc(mp.nextDate), asc(mp.id))
    .limit(n);
  const planosExecutados = await db
    .select(colunasDoPlano)
    .from(mp)
    .where(and(doPlano, isNotNull(mp.lastExecuted)))
    .orderBy(desc(mp.lastExecuted), asc(mp.nextDate), asc(mp.id))
    .limit(n);
  const [nPlanos] = await db
    .select({ n: contar, executados: sql<number>`COUNT(${mp.lastExecuted})`.mapWith(Number) })
    .from(mp)
    .where(doPlano);

  const eventos = montarLinhaDoTempo(
    eq0,
    {
      os: primeiras,
      pecas: pecasRecentes,
      status: statusRecentes,
      calibracoes,
      planosCriados,
      planosExecutados,
    },
    n,
  );
  const totalDeEventos =
    1 +
    (eq0.deactivationDate !== null && eq0.deactivationDate !== '' && eq0.deactivationDate !== '0' ? 1 : 0) +
    totais.totalOs +
    totalPecas +
    (nStatus?.n ?? 0) +
    custosDasCalibracoes.length +
    (nPlanos?.n ?? 0) +
    (nPlanos?.executados ?? 0);

  return {
    totais,
    eventos,
    os: primeiras,
    calibracoes,
    planos,
    omitidos: {
      eventos: Math.max(0, totalDeEventos - eventos.length),
      os: Math.max(0, totais.totalOs - primeiras.length),
      calibracoes: Math.max(0, custosDasCalibracoes.length - calibracoes.length),
      planos: Math.max(0, (nPlanos?.n ?? 0) - planos.length),
    },
  };
}
