/**
 * Consultas dos indicadores (docs/porte-documentos-parte2.md, DI7–DI16,
 * DI22, DI35–DI36, DI70, DI89) — porte de M/models/indicator.php lendo só as
 * colunas que as telas mostram. As séries não vêm mais inteiras para a
 * memória de uma vez (XI2): a lista lê, em lotes com um teto de pontos, só
 * a data e o valor; a visualização lê os 200 recentes e, para a análise, só
 * os valores (até DOCUMENTOS_SERIE_MAX_PONTOS, os mais recentes).
 */
import { and, asc, count, eq, inArray, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { FastifyRequest } from 'fastify';
import {
  docIndicatorData,
  docIndicatorDataValues,
  docIndicatorVariables,
  docIndicators,
  docSectors,
  users,
  type Db,
} from '@unificar/db';
import { Documentos, trimPhp } from '@unificar/shared';
import { autenticado } from '../../../contextos/autenticado';
import { escopoDe, filtroDeSetor, setorPermitido } from '../escopo';

const D = Documentos;
const i = docIndicators;
const dd = docIndicatorData;

/** Linhas de um db.execute() do drizzle/mysql2 ([linhas, campos]). */
export function linhasDe<T>(resultado: unknown): T[] {
  return (resultado as [T[], unknown])[0];
}

/** affectedRows de um UPDATE/DELETE do drizzle/mysql2. */
export function afetadas(resultado: unknown): number {
  const cab = (Array.isArray(resultado) ? resultado[0] : resultado) as { affectedRows?: number };
  return cab?.affectedRows ?? 0;
}

/** O `!empty($x)` do PHP sobre um texto: '' e '0' são vazios. */
export const vazioPhp = (v: string | null | undefined) =>
  v === null || v === undefined || v === '' || v === '0';

/** Filtros da lista (DI7) já com a semântica do PHP aplicada pela rota. */
export interface FiltroDaLista {
  tipo: string;
  busca: string;
  categoria: string;
  acreditacao: string;
  responsavel: number;
  /** Setor em foco (0 = todos). */
  foco: number;
}

/** _indicator_filter_where (M/models/indicator.php:43-59): unidade, não removidos, escopo e foco, filtros. */
export async function ondeDaLista(req: FastifyRequest, f: FiltroDaLista): Promise<SQL> {
  const ctx = autenticado(req);
  const e = await escopoDe(req);
  return and(
    eq(i.hospitalId, ctx.sessao.hospitalId),
    isNull(i.deletedAt),
    vazioPhp(f.tipo) ? undefined : sql`${i.type} = ${f.tipo}`,
    vazioPhp(f.categoria) ? undefined : eq(i.category, f.categoria),
    filtroDeSetor(e, f.foco, i.sectorId),
    vazioPhp(f.acreditacao) ? undefined : like(i.accreditation, `%${f.acreditacao}%`),
    f.responsavel > 0 ? eq(i.responsibleUserId, f.responsavel) : undefined,
    vazioPhp(f.busca) ? undefined : or(like(i.name, `%${f.busca}%`), like(i.description, `%${f.busca}%`)),
  )!;
}

/** indicator_count: todos do escopo e do foco com os filtros (sem o teto da lista). */
export async function contarIndicadores(req: FastifyRequest, f: FiltroDaLista): Promise<number> {
  const { db } = req.server.deps.banco;
  const [r] = await db
    .select({ n: count() })
    .from(i)
    .where(await ondeDaLista(req, f));
  return Number(r?.n ?? 0);
}

export interface IndicadorDaLista {
  id: number;
  nome: string;
  setor: string | null;
  periodicidade: string;
  unidade: string | null;
  categoria: string | null;
  acreditacao: string | null;
  responsavel: string | null;
  casas: number;
  metaNumerica: string | null;
  direcao: string;
  tolerancia: string;
}

/**
 * indicator_list (M/models/indicator.php:70-86): pela ordem do nome (o id
 * desempata, o que o PHP deixa ao acaso), até `limite`, com o nome do setor
 * e do responsável — só as colunas da tela.
 */
export async function listarIndicadores(
  req: FastifyRequest,
  f: FiltroDaLista,
  limite: number = D.TETOS_INDICADORES.indicadoresNaLista,
): Promise<IndicadorDaLista[]> {
  const { db } = req.server.deps.banco;
  const ru = alias(users, 'ru');
  const linhas = await db
    .select({
      id: i.id,
      nome: i.name,
      setor: docSectors.name,
      periodicidade: i.type,
      unidade: i.unit,
      categoria: i.category,
      acreditacao: i.accreditation,
      responsavel: ru.name,
      casas: i.decimalPlaces,
      metaNumerica: i.goalNumeric,
      direcao: i.goalDirection,
      tolerancia: i.goalTolerance,
    })
    .from(i)
    .leftJoin(docSectors, eq(docSectors.id, i.sectorId))
    .leftJoin(ru, eq(ru.id, i.responsibleUserId))
    .where(await ondeDaLista(req, f))
    .orderBy(asc(i.name), asc(i.id))
    .limit(limite);
  return linhas.map((l) => ({ ...l, casas: Number(l.casas), direcao: l.direcao ?? 'higher_better' }));
}

/** Um ponto de série: a data e o valor DECIMAL convertido pelo (float) do PHP. */
export interface Ponto {
  data: string;
  valor: number;
}

/**
 * As séries de vários indicadores (o indicator_data_series_many sem a carga
 * inteira, XI2): conta os pontos de cada um, junta indicadores em lotes de
 * até `pontosPorLote` pontos e lê cada lote numa consulta (data e valor, em
 * ordem de data). Série com mais de `teto` pontos: os `teto` mais recentes.
 * `aoTerminar` recebe a série de um indicador assim que ela fica completa e
 * a descarta depois (só um lote fica na memória).
 */
export async function percorrerSeries(
  db: Db,
  ids: readonly number[],
  teto: number,
  aoTerminar: (id: number, serie: Ponto[], limitada: boolean) => void,
  pontosPorLote = 100_000,
): Promise<void> {
  if (ids.length === 0) return;
  const contagens = new Map<number, number>();
  for (let k = 0; k < ids.length; k += 500) {
    const parte = ids.slice(k, k + 500);
    const r = await db
      .select({ id: dd.indicatorId, n: count() })
      .from(dd)
      .where(and(inArray(dd.indicatorId, parte), isNull(dd.deletedAt)))
      .groupBy(dd.indicatorId);
    for (const l of r) contagens.set(l.id, Number(l.n));
  }
  let lote: number[] = [];
  let pontos = 0;
  const lerLote = async (doLote: number[]) => {
    if (doLote.length === 0) return;
    const limitados = doLote.filter((id) => (contagens.get(id) ?? 0) > teto);
    const inteiros = doLote.filter((id) => (contagens.get(id) ?? 0) <= teto);
    const series = new Map<number, Ponto[]>();
    if (inteiros.length > 0) {
      const r = await db
        .select({ id: dd.indicatorId, data: dd.referenceDate, valor: dd.value })
        .from(dd)
        .where(and(inArray(dd.indicatorId, inteiros), isNull(dd.deletedAt)))
        .orderBy(asc(dd.indicatorId), asc(dd.referenceDate));
      for (const l of r) {
        let s = series.get(l.id);
        if (!s) series.set(l.id, (s = []));
        s.push({ data: l.data, valor: D.floatPhp(l.valor) });
      }
    }
    for (const id of limitados) {
      const r = await db
        .select({ data: dd.referenceDate, valor: dd.value })
        .from(dd)
        .where(and(eq(dd.indicatorId, id), isNull(dd.deletedAt)))
        .orderBy(sql`${dd.referenceDate} DESC`)
        .limit(teto);
      series.set(
        id,
        r.reverse().map((l) => ({ data: l.data, valor: D.floatPhp(l.valor) })),
      );
    }
    for (const id of doLote) {
      aoTerminar(id, series.get(id) ?? [], limitados.includes(id));
      series.delete(id);
    }
  };
  for (const id of ids) {
    const n = Math.min(contagens.get(id) ?? 0, teto);
    if (lote.length > 0 && pontos + n > pontosPorLote) {
      await lerLote(lote);
      lote = [];
      pontos = 0;
    }
    lote.push(id);
    pontos += n;
  }
  await lerLote(lote);
}

/** O último valor de cada indicador (Dashboard, DI89): uma consulta, só o lançamento mais recente. */
export async function ultimosValores(db: Db, ids: readonly number[]): Promise<Map<number, number>> {
  const r = new Map<number, number>();
  for (let k = 0; k < ids.length; k += 500) {
    const parte = ids.slice(k, k + 500);
    const m = db
      .select({ id: dd.indicatorId, ultima: sql<string>`MAX(${dd.referenceDate})`.as('ultima') })
      .from(dd)
      .where(and(inArray(dd.indicatorId, parte), isNull(dd.deletedAt)))
      .groupBy(dd.indicatorId)
      .as('m');
    const linhas = await db
      .select({ id: dd.indicatorId, valor: dd.value })
      .from(dd)
      .innerJoin(m, and(eq(m.id, dd.indicatorId), eq(dd.referenceDate, m.ultima)))
      .where(isNull(dd.deletedAt));
    for (const l of linhas) r.set(l.id, D.floatPhp(l.valor));
  }
  return r;
}

/** indicator_distinct_categories, só do escopo da pessoa (XI9; sem o foco, como o PHP), por ordem do banco. */
export async function categoriasDosIndicadores(req: FastifyRequest): Promise<string[]> {
  const { db } = req.server.deps.banco;
  const ctx = autenticado(req);
  const e = await escopoDe(req);
  const r = await db
    .selectDistinct({ c: i.category })
    .from(i)
    .where(
      and(
        eq(i.hospitalId, ctx.sessao.hospitalId),
        isNull(i.deletedAt),
        sql`${i.category} IS NOT NULL AND ${i.category} <> ''`,
        filtroDeSetor(e, 0, i.sectorId),
      ),
    )
    .orderBy(asc(i.category));
  return r.map((l) => l.c!).filter((c) => c !== null);
}

/** indicator_distinct_accreditations, só do escopo (XI9): partidas por vírgula, aparadas, em ksort. */
export async function acreditacoesDosIndicadores(req: FastifyRequest): Promise<string[]> {
  const { db } = req.server.deps.banco;
  const ctx = autenticado(req);
  const e = await escopoDe(req);
  const r = await db
    .selectDistinct({ a: i.accreditation })
    .from(i)
    .where(
      and(
        eq(i.hospitalId, ctx.sessao.hospitalId),
        isNull(i.deletedAt),
        sql`${i.accreditation} IS NOT NULL AND ${i.accreditation} <> ''`,
        filtroDeSetor(e, 0, i.sectorId),
      ),
    );
  const vistas = new Set<string>();
  for (const l of r) {
    for (const parte of String(l.a).split(',')) {
      const a = trimPhp(parte);
      if (a !== '') vistas.add(a);
    }
  }
  return D.ordenarComoKsort([...vistas], (a) => a);
}

/** user_list_active(): os usuários ativos por nome (o campo "responsável"). */
export async function usuariosAtivos(db: Db): Promise<{ id: number; nome: string }[]> {
  return db
    .select({ id: users.id, nome: users.name })
    .from(users)
    .where(sql`${users.active} = 1`)
    .orderBy(asc(users.name));
}

export interface IndicadorEncontrado {
  id: number;
  nome: string;
  setorId: number | null;
  periodicidade: string;
  unidade: string | null;
  meta: string | null;
  variaveisLegado: string | null;
  formula: string | null;
  metaNumerica: string | null;
  direcao: string;
  tolerancia: string;
  referencia: string | null;
  fonteReferencia: string | null;
  responsavelId: number | null;
  acreditacao: string | null;
  modelo: string | null;
  tipoGrafico: string;
  categoria: string | null;
  casas: number;
  descricao: string | null;
  criadoEm: string;
  atualizadoEm: string;
  setor: string | null;
  responsavel: string | null;
  cadastradoPor: string | null;
}

/**
 * indicator_find (M/models/indicator.php:108-124): da unidade, não removido
 * e com o setor no escopo da pessoa (senão "não existe"). Com `tx`, lê com
 * `FOR UPDATE` (XI20: a gravação relê com a trava).
 */
export async function acharIndicador(
  req: FastifyRequest,
  id: number,
  opcoes: { tx?: Db; travar?: boolean } = {},
): Promise<IndicadorEncontrado | null> {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 4294967295) return null;
  const db = opcoes.tx ?? req.server.deps.banco.db;
  const ctx = autenticado(req);
  const ru = alias(users, 'ru');
  const uc = alias(users, 'uc');
  const consulta = db
    .select({
      id: i.id,
      nome: i.name,
      setorId: i.sectorId,
      periodicidade: i.type,
      unidade: i.unit,
      meta: i.goal,
      variaveisLegado: i.variables,
      formula: i.formula,
      metaNumerica: i.goalNumeric,
      direcao: i.goalDirection,
      tolerancia: i.goalTolerance,
      referencia: i.benchmarkValue,
      fonteReferencia: i.benchmarkSource,
      responsavelId: i.responsibleUserId,
      acreditacao: i.accreditation,
      modelo: i.templateSlug,
      tipoGrafico: i.chartType,
      categoria: i.category,
      casas: i.decimalPlaces,
      descricao: i.description,
      criadoEm: i.createdAt,
      atualizadoEm: i.updatedAt,
      setor: docSectors.name,
      responsavel: ru.name,
      cadastradoPor: uc.name,
    })
    .from(i)
    .leftJoin(docSectors, eq(docSectors.id, i.sectorId))
    .leftJoin(ru, eq(ru.id, i.responsibleUserId))
    .leftJoin(uc, eq(uc.id, i.createdBy))
    .where(and(eq(i.id, id), eq(i.hospitalId, ctx.sessao.hospitalId), isNull(i.deletedAt)))
    .limit(1);
  // A trava só na linha do indicador (o MariaDB não tem FOR UPDATE OF): os
  // setores e as pessoas do JOIN ficam livres.
  if (opcoes.travar) await db.select({ id: i.id }).from(i).where(eq(i.id, id)).for('update');
  const [l] = await consulta;
  if (!l) return null;
  if (!setorPermitido(await escopoDe(req), l.setorId)) return null;
  return {
    ...l,
    casas: Number(l.casas),
    direcao: l.direcao ?? 'higher_better',
    tipoGrafico: l.tipoGrafico ?? 'line',
    tolerancia: l.tolerancia ?? '0.0000',
  };
}

export interface VariavelDoIndicador {
  id: number;
  codigo: string;
  rotulo: string;
  unidade: string | null;
}

/** indicator_variables_list: pela ordem de exibição e id. */
export async function variaveisDoIndicador(db: Db, indicadorId: number): Promise<VariavelDoIndicador[]> {
  return db
    .select({
      id: docIndicatorVariables.id,
      codigo: docIndicatorVariables.code,
      rotulo: docIndicatorVariables.label,
      unidade: docIndicatorVariables.unit,
    })
    .from(docIndicatorVariables)
    .where(eq(docIndicatorVariables.indicatorId, indicadorId))
    .orderBy(asc(docIndicatorVariables.displayOrder), asc(docIndicatorVariables.id));
}

export interface LancamentoLido {
  id: number;
  data: string;
  valor: string;
  observacoes: string | null;
  porNome: string | null;
  criadoEm: string;
  /** Código → valor (DECIMAL 18,6 em texto). */
  variaveis: Record<string, string>;
}

/**
 * Tamanho dos lotes de ids nos IN dos valores: abaixo do
 * `in_predicate_conversion_threshold` do MariaDB (1 000), a partir do qual o
 * IN vira junção com uma tabela derivada e o otimizador pode trocar o
 * índice de data_id por uma varredura.
 */
export const LOTE_DOS_VALORES = 500;

/**
 * indicator_data_list (M/models/indicator.php:299-337): os `limite` mais
 * recentes (data decrescente), com quem lançou e os valores das variáveis
 * por código.
 */
export async function lancamentosRecentes(
  db: Db,
  indicadorId: number,
  limite: number,
): Promise<LancamentoLido[]> {
  const linhas = await db
    .select({
      id: dd.id,
      data: dd.referenceDate,
      valor: dd.value,
      observacoes: dd.observations,
      porNome: users.name,
      criadoEm: dd.createdAt,
    })
    .from(dd)
    .leftJoin(users, eq(users.id, dd.recordedBy))
    .where(and(eq(dd.indicatorId, indicadorId), isNull(dd.deletedAt)))
    .orderBy(sql`${dd.referenceDate} DESC`)
    .limit(limite);
  const r: LancamentoLido[] = linhas.map((l) => ({
    ...l,
    variaveis: Object.create(null) as Record<string, string>,
  }));
  const porId = new Map(r.map((l) => [l.id, l]));
  // Os valores pelo índice de data_id, sem a junção com as variáveis: com a
  // junção (e um IN de 1 000 ids, que o MariaDB troca por tabela derivada),
  // o plano lia a tabela de valores inteira pela variável — 1,4 s para os
  // 10 000 lançamentos da exportação (§16.5). O código vem depois, numa
  // consulta pelos ids das variáveis que apareceram (o mesmo INNER JOIN).
  const brutos: { dataId: number; variavelId: number; valor: string }[] = [];
  for (let k = 0; k < r.length; k += LOTE_DOS_VALORES) {
    const ids = r.slice(k, k + LOTE_DOS_VALORES).map((l) => l.id);
    brutos.push(
      ...(await db
        .select({
          dataId: docIndicatorDataValues.dataId,
          variavelId: docIndicatorDataValues.variableId,
          valor: docIndicatorDataValues.value,
        })
        .from(docIndicatorDataValues)
        .where(inArray(docIndicatorDataValues.dataId, ids))),
    );
  }
  const idsDasVariaveis = [...new Set(brutos.map((b) => b.variavelId))];
  const codigos = new Map<number, string>();
  for (let k = 0; k < idsDasVariaveis.length; k += LOTE_DOS_VALORES) {
    const parte = idsDasVariaveis.slice(k, k + LOTE_DOS_VALORES);
    for (const v of await db
      .select({ id: docIndicatorVariables.id, codigo: docIndicatorVariables.code })
      .from(docIndicatorVariables)
      .where(inArray(docIndicatorVariables.id, parte)))
      codigos.set(v.id, v.codigo);
  }
  for (const b of brutos) {
    const l = porId.get(b.dataId);
    const codigo = codigos.get(b.variavelId);
    if (l && codigo !== undefined) l.variaveis[codigo] = b.valor;
  }
  return r;
}

/**
 * A série de um indicador para a análise (indicator_data_series): os
 * valores em ordem de data; acima do teto, os mais recentes (XI2).
 */
export async function serieDoIndicador(
  db: Db,
  indicadorId: number,
  teto: number,
): Promise<{
  pontos: { id: number; data: string; valor: string; observacoes: string | null }[];
  limitada: boolean;
}> {
  const linhas = await db
    .select({ id: dd.id, data: dd.referenceDate, valor: dd.value, observacoes: dd.observations })
    .from(dd)
    .where(and(eq(dd.indicatorId, indicadorId), isNull(dd.deletedAt)))
    .orderBy(sql`${dd.referenceDate} DESC`)
    .limit(teto + 1);
  const limitada = linhas.length > teto;
  return { pontos: linhas.slice(0, teto).reverse(), limitada };
}
