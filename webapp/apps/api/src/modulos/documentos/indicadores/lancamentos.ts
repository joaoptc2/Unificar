/**
 * Lançamentos — porte de indicators_store_data e indicator_data_upsert
 * (M/controllers/indicators.php:434-520, M/models/indicator.php:406-454;
 * docs/porte-documentos-parte2.md, DI60–DI66) com XI8 (data só de
 * calendário), XI24 (relançar uma data removida reaproveita a linha —
 * padrão a confirmar pelo dono), XI27 (valor fora da coluna conferido
 * antes) e XI20 (trava do indicador).
 */
import { and, eq, sql } from 'drizzle-orm';
import { docIndicatorData, docIndicatorDataValues, docIndicatorVariables, type Db } from '@unificar/db';
import { Documentos, trimPhp } from '@unificar/shared';
import { diaValido } from '../../../nucleo/datas';
import type { VariavelDoIndicador } from './consultas';
import { vazioPhp } from './consultas';
import { textoDoFloat } from './gravacao';

const D = Documentos;
const M = D.MENSAGENS_INDICADORES;
const dd = docIndicatorData;

/**
 * Relançar uma data removida — **padrão a confirmar pelo dono**
 * (docs/porte-documentos-parte2.md §5, item 4; XI24):
 *  - true (padrão): a linha removida daquela data é reaproveitada
 *    (`deleted_at = NULL`, novos valor, observações, quem lançou e valores
 *    das variáveis) — sem DELETE e sem mexer na chave única;
 *  - false: como o PHP — o INSERT bate na chave única (indicador, data) e o
 *    lançamento falha com "Erro ao salvar dados." (PDI2).
 * Trocar = mudar esta constante e o teste "REUSAR_LANCAMENTO_REMOVIDO" do
 * diferencial de fluxo.
 */
export const REUSAR_LANCAMENTO_REMOVIDO = true;

/** DECIMAL(15,4) e DECIMAL(18,6): o maior valor que cabe (XI27). */
const MAX_VALOR = 1e11;
const MAX_VARIAVEL = 1e12;

/** A data de referência aceita (XI8): 'AAAA-MM-DD' de calendário real e ano ≥ 1. */
export function dataDeReferencia(texto: string): string | null {
  const t = trimPhp(texto);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  return diaValido(t) ? t : null;
}

export interface CalculoDoLancamento {
  valor: number | null;
  valoresVariaveis: Record<string, number>;
  erros: string[];
}

/**
 * Os valores digitados e o valor calculado (DI61, DI62): por variável, a
 * leitura F7; com fórmula e variáveis, a fórmula (só com todas válidas);
 * sem variáveis, o valor direto; com variáveis e sem fórmula, a soma.
 */
export function calcularLancamento(
  formula: string | null,
  variaveis: readonly VariavelDoIndicador[],
  valoresDigitados: Readonly<Record<string, string>>,
  valorDireto: string,
): CalculoDoLancamento {
  const erros: string[] = [];
  const valoresVariaveis: Record<string, number> = Object.create(null) as Record<string, number>;
  let variaveisOk = true;
  for (const v of variaveis) {
    const bruto = Object.hasOwn(valoresDigitados, v.codigo) ? valoresDigitados[v.codigo]! : '';
    const n = D.lerNumero(bruto);
    if (n.valor === null) {
      variaveisOk = false;
      erros.push(n.ambiguo ? M.variavelComMilhar(v.rotulo, trimPhp(bruto)) : M.variavelObrigatoria(v.rotulo));
    } else {
      valoresVariaveis[v.codigo] = n.valor;
    }
  }
  let valor: number | null = null;
  if (!vazioPhp(formula) && variaveis.length > 0) {
    if (variaveisOk) {
      try {
        valor = D.avaliarFormula(formula, valoresVariaveis);
      } catch (e) {
        if (!(e instanceof D.ErroFormula)) throw e;
        erros.push(M.erroNaFormula(e.message));
      }
    }
  } else if (variaveis.length === 0) {
    const n = D.lerNumero(valorDireto);
    valor = n.valor;
    if (valor === null) erros.push(n.ambiguo ? M.valorComMilhar(trimPhp(valorDireto)) : M.valorObrigatorio);
  } else if (variaveisOk) {
    // array_sum na ordem das variáveis
    let s = 0;
    for (const v of variaveis) s += valoresVariaveis[v.codigo]!;
    valor = s;
  }
  return { valor, valoresVariaveis, erros };
}

/**
 * XI27: o valor (DECIMAL 15,4) e cada variável (DECIMAL 18,6) cabem na
 * coluna? O PHP só descobre no banco ("Erro ao salvar dados.").
 */
export function cabeNaColuna(valor: number, valoresVariaveis: Readonly<Record<string, number>>): boolean {
  if (!Number.isFinite(valor) || Math.abs(D.roundPhp(valor, 4)) >= MAX_VALOR) return false;
  return Object.values(valoresVariaveis).every(
    (x) => Number.isFinite(x) && Math.abs(D.roundPhp(x, 6)) < MAX_VARIAVEL,
  );
}

export interface ResultadoDoUpsert {
  id: number;
  reaproveitado: boolean;
}

/** Recusa do upsert pela chave única com REUSAR_LANCAMENTO_REMOVIDO = false (o PDI2 do PHP). */
export class DataJaUsada extends Error {
  constructor() {
    super('data já usada por um lançamento removido');
    this.name = 'DataJaUsada';
  }
}

/**
 * indicator_data_upsert (DI63), dentro da transação de quem chama: procura
 * o lançamento daquela data (com a trava); não removido → UPDATE de valor,
 * observações e quem lançou e apaga os valores das variáveis; removido →
 * reaproveita (XI24) ou recusa (PHP); nenhum → INSERT. Depois, um valor por
 * variável do indicador (código desconhecido é ignorado), todos num INSERT
 * só (carga1-06: o PHP faz um por variável; com 200 variáveis a importação
 * fazia 200 por linha). `idDasVariaveis` (código → id) poupa reler as
 * variáveis a cada linha da importação; sem ele, são lidas aqui.
 */
export async function gravarLancamento(
  tx: Db,
  indicadorId: number,
  data: string,
  valor: number,
  observacoes: string,
  lancadoPor: number,
  valoresVariaveis: Readonly<Record<string, number>>,
  idDasVariaveis?: ReadonlyMap<string, number>,
): Promise<ResultadoDoUpsert> {
  const [existente] = await tx
    .select({ id: dd.id, removidoEm: dd.deletedAt })
    .from(dd)
    .where(and(eq(dd.indicatorId, indicadorId), eq(dd.referenceDate, data)))
    .limit(1)
    .for('update');
  const texto = textoDoFloat(valor)!;
  let id: number;
  let reaproveitado = false;
  if (existente && existente.removidoEm === null) {
    id = existente.id;
    await tx
      .update(dd)
      .set({ value: texto, observations: observacoes, recordedBy: lancadoPor })
      .where(eq(dd.id, id));
    await tx.delete(docIndicatorDataValues).where(eq(docIndicatorDataValues.dataId, id));
  } else if (existente) {
    if (!REUSAR_LANCAMENTO_REMOVIDO) throw new DataJaUsada();
    id = existente.id;
    reaproveitado = true;
    await tx
      .update(dd)
      .set({ value: texto, observations: observacoes, recordedBy: lancadoPor, deletedAt: null })
      .where(eq(dd.id, id));
    await tx.delete(docIndicatorDataValues).where(eq(docIndicatorDataValues.dataId, id));
  } else {
    const [r] = await tx.insert(dd).values({
      indicatorId: indicadorId,
      referenceDate: data,
      value: texto,
      observations: observacoes,
      recordedBy: lancadoPor,
      createdAt: sql`NOW()`,
    });
    id = r.insertId;
  }
  const codigos = Object.keys(valoresVariaveis);
  if (codigos.length > 0) {
    let porCodigo = idDasVariaveis;
    if (!porCodigo) {
      const vars = await tx
        .select({ id: docIndicatorVariables.id, codigo: docIndicatorVariables.code })
        .from(docIndicatorVariables)
        .where(eq(docIndicatorVariables.indicatorId, indicadorId));
      porCodigo = new Map(vars.map((x) => [x.codigo, x.id]));
    }
    const linhas: { dataId: number; variableId: number; value: string }[] = [];
    for (const codigo of codigos) {
      const variavelId = porCodigo.get(codigo);
      if (variavelId === undefined) continue;
      linhas.push({ dataId: id, variableId: variavelId, value: textoDoFloat(valoresVariaveis[codigo]!)! });
    }
    // Na ordem das variáveis, como os INSERTs um a um do PHP (os ids saem na mesma ordem).
    if (linhas.length > 0) await tx.insert(docIndicatorDataValues).values(linhas);
  }
  return { id, reaproveitado };
}
