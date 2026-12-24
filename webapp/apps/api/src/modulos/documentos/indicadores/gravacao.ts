/**
 * Gravação do indicador e das variáveis — porte de indicator_create,
 * indicator_update, _indicator_sync_variables e indicator_soft_delete
 * (M/models/indicator.php:161-269; docs/porte-documentos-parte2.md,
 * DI31–DI34) com XI1 (remover confere escopo e existência), XI6 (remover
 * variável com valores pede confirmação), XI18 (código que muda só de
 * maiúsculas é a mesma variável) e XI20 (trava e releitura).
 *
 * Os números vão ao banco como o texto do float do PHP (precision 14): é o
 * que o PDO manda, e o MariaDB arredonda igual (DI64).
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  docIndicatorData,
  docIndicatorDataValues,
  docIndicatorVariables,
  docIndicators,
  type Db,
} from '@unificar/db';
import { Documentos } from '@unificar/shared';
import type { DadosDoIndicador, VariavelColetada } from './regras';

const D = Documentos;
const i = docIndicators;
const v = docIndicatorVariables;

/** Um float do PHP como o PDO o manda ao banco (null fica null). */
export const textoDoFloat = (n: number | null): string | null => (n === null ? null : D.floatParaTextoPhp(n));

/** As colunas do INSERT/UPDATE (as da migração 003 incluídas), como o PHP as grava. */
function colunas(d: DadosDoIndicador) {
  return {
    name: d.nome,
    type: d.periodicidade as (typeof i.type.enumValues)[number],
    unit: d.unidade,
    goal: d.meta,
    variables: d.variaveisLegado,
    description: d.descricao,
    formula: d.formula,
    goalNumeric: textoDoFloat(d.metaNumerica),
    goalDirection: d.direcao as (typeof i.goalDirection.enumValues)[number],
    goalTolerance: textoDoFloat(d.tolerancia)!,
    chartType: d.tipoGrafico as (typeof i.chartType.enumValues)[number],
    category: d.categoria,
    decimalPlaces: d.casas,
    benchmarkValue: textoDoFloat(d.referencia),
    benchmarkSource: d.fonteReferencia,
    responsibleUserId: d.responsavelId,
    accreditation: d.acreditacao,
    templateSlug: d.modelo,
    sectorId: d.setorId,
  };
}

/** indicator_create (DI31): o indicador e as variáveis numa transação. Devolve o id. */
export async function criarIndicador(
  db: Db,
  hospital: number,
  d: DadosDoIndicador,
  variaveis: readonly VariavelColetada[],
  criadoPor: number,
): Promise<number> {
  return db.transaction(async (tx) => {
    const [r] = await tx.insert(i).values({
      hospitalId: hospital,
      ...colunas(d),
      createdBy: criadoPor,
      createdAt: sql`NOW()`,
      updatedAt: sql`NOW()`,
    });
    const id = r.insertId;
    await sincronizarVariaveis(tx, id, variaveis);
    return id;
  });
}

/** Variáveis que sairiam e têm valores em lançamentos não removidos (XI6). */
export async function variaveisComValores(
  db: Db,
  indicadorId: number,
  variaveis: readonly VariavelColetada[],
): Promise<{ codigo: string; lancamentos: number }[]> {
  const existentes = await db
    .select({ id: v.id, codigo: v.code })
    .from(v)
    .where(eq(v.indicatorId, indicadorId));
  const ficam = new Set(
    variaveis.filter((x) => x.codigo !== '' && x.rotulo !== '').map((x) => x.codigo.toLowerCase()),
  );
  const saem = existentes.filter((e) => !ficam.has(e.codigo.toLowerCase()));
  if (saem.length === 0) return [];
  const contagens = await db
    .select({
      id: docIndicatorDataValues.variableId,
      n: sql<number>`COUNT(DISTINCT ${docIndicatorDataValues.dataId})`.mapWith(Number),
    })
    .from(docIndicatorDataValues)
    .innerJoin(docIndicatorData, eq(docIndicatorData.id, docIndicatorDataValues.dataId))
    .where(
      and(
        inArray(
          docIndicatorDataValues.variableId,
          saem.map((s) => s.id),
        ),
        isNull(docIndicatorData.deletedAt),
      ),
    )
    .groupBy(docIndicatorDataValues.variableId);
  const porId = new Map(contagens.map((c) => [c.id, c.n]));
  return saem
    .map((s) => ({ codigo: s.codigo, lancamentos: porId.get(s.id) ?? 0 }))
    .filter((s) => s.lancamentos > 0);
}

/**
 * indicator_update (DI32), dentro da transação de quem chama (que já travou
 * a linha e conferiu o escopo, XI20): as colunas, `updated_at = NOW()` e as
 * variáveis. O UPDATE leva `deleted_at IS NULL`.
 */
export async function atualizarIndicador(
  tx: Db,
  id: number,
  hospital: number,
  d: DadosDoIndicador,
  variaveis: readonly VariavelColetada[],
): Promise<void> {
  await tx
    .update(i)
    .set({ ...colunas(d), updatedAt: sql`NOW()` })
    .where(and(eq(i.id, id), eq(i.hospitalId, hospital), isNull(i.deletedAt)));
  await sincronizarVariaveis(tx, id, variaveis);
}

/**
 * _indicator_sync_variables: as que continuam têm rótulo, unidade e ordem
 * atualizados (e o código, quando muda só de maiúsculas — XI18); as novas
 * entram; as que saíram são apagadas, e a chave estrangeira apaga os valores
 * delas (a rota já pediu a confirmação, XI6). `display_order` = posição.
 */
export async function sincronizarVariaveis(
  tx: Db,
  indicadorId: number,
  variaveis: readonly VariavelColetada[],
): Promise<void> {
  const existentes = await tx
    .select({ id: v.id, codigo: v.code })
    .from(v)
    .where(eq(v.indicatorId, indicadorId));
  const porCodigo = new Map(existentes.map((e) => [e.codigo.toLowerCase(), e]));
  const mantidas = new Set<number>();
  let ordem = 0;
  for (const x of variaveis) {
    const posicao = ordem++;
    if (x.codigo === '' || x.rotulo === '') continue;
    const e = porCodigo.get(x.codigo.toLowerCase());
    if (e) {
      mantidas.add(e.id);
      await tx
        .update(v)
        .set({ code: x.codigo, label: x.rotulo, unit: x.unidade, displayOrder: posicao })
        .where(eq(v.id, e.id));
    } else {
      await tx.insert(v).values({
        indicatorId: indicadorId,
        code: x.codigo,
        label: x.rotulo,
        unit: x.unidade,
        displayOrder: posicao,
      });
    }
  }
  const saem = existentes.filter((e) => !mantidas.has(e.id)).map((e) => e.id);
  if (saem.length > 0) await tx.delete(v).where(inArray(v.id, saem));
}

/** indicator_soft_delete, com o escopo já conferido pela rota (XI1). Devolve se removeu. */
export async function removerIndicador(tx: Db, id: number, hospital: number): Promise<boolean> {
  const [r] = await tx
    .update(i)
    .set({ deletedAt: sql`NOW()` })
    .where(and(eq(i.id, id), eq(i.hospitalId, hospital), isNull(i.deletedAt)));
  return r.affectedRows > 0;
}
