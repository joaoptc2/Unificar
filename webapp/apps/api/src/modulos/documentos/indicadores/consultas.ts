/**
 * Consultas dos indicadores (docs/porte-documentos-parte2.md, DI7–DI16,
 * DI22, DI35–DI36, DI70, DI89) — porte de M/models/indicator.php lendo só as
 * colunas que as telas mostram. As séries não vêm mais inteiras para a
 * memória de uma vez (XI2): a lista lê, em lotes com um teto de pontos por
 * série e por pedido, só a data e o valor; a visualização lê os 200
 * recentes e, para a análise, só os valores (até DOCUMENTOS_SERIE_MAX_PONTOS,
 * os mais recentes). As observações (TEXT, até 64 KB cada) só saem na
 * exportação, em lotes (seg1-02).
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
import { escopoDe, filtroDeSetor, setorPermitido, vinculadaAoSetorAgora } from '../escopo';
import { Permissoes } from '../../../nucleo/permissoes';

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
 * O maior teto por série que faz a soma das séries (cada uma cortada nele)
 * caber em `total` (carga1-03): com contagens [10, 500, 90 000] e total
 * 50 000, o teto é 49 490 (10 + 500 + 49 490). Já cabendo, devolve `teto`.
 */
export function tetoPorSerie(contagens: readonly number[], teto: number, total: number): number {
  const cortadas = contagens.map((n) => Math.min(n, teto)).sort((a, b) => a - b);
  if (cortadas.reduce((s, n) => s + n, 0) <= total) return teto;
  // Da menor para a maior: as que cabem inteiras ficam; o resto divide o que sobra.
  let restante = total;
  for (let k = 0; k < cortadas.length; k++) {
    const nivel = Math.floor(restante / (cortadas.length - k));
    if (cortadas[k]! > nivel) return Math.max(1, nivel);
    restante -= cortadas[k]!;
  }
  return teto;
}

/**
 * As séries de vários indicadores (o indicator_data_series_many sem a carga
 * inteira, XI2): conta os pontos de cada um, junta indicadores em lotes de
 * até `pontosPorLote` pontos e lê cada lote numa consulta (data e valor, em
 * ordem de data). Série com mais de `teto` pontos: os `teto` mais recentes.
 * Com `totalMax`, a soma das séries do pedido também tem teto (carga1-03):
 * acima dele, o teto de cada série baixa até a soma caber (tetoPorSerie).
 * `aoTerminar` recebe a série de um indicador assim que ela fica completa
 * (com a contagem de verdade) e a descarta depois (só um lote fica na
 * memória). Devolve o teto por série aplicado.
 */
export async function percorrerSeries(
  db: Db,
  ids: readonly number[],
  tetoDaSerie: number,
  aoTerminar: (id: number, serie: Ponto[], limitada: boolean, contagem: number) => void,
  pontosPorLote = 100_000,
  totalMax = Number.POSITIVE_INFINITY,
): Promise<number> {
  if (ids.length === 0) return tetoDaSerie;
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
  const teto = tetoPorSerie(
    ids.map((id) => contagens.get(id) ?? 0),
    tetoDaSerie,
    totalMax,
  );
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
      aoTerminar(id, series.get(id) ?? [], limitados.includes(id), contagens.get(id) ?? 0);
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
  return teto;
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

/**
 * A pessoa existe e está inativa (PDI24, decisão do dono de 23/12/2026):
 * escolher um responsável inativo novo é recusado. Um id que não existe
 * segue o caminho do PHP (a chave estrangeira recusa a gravação).
 */
export async function usuarioInativo(db: Db, id: number): Promise<boolean> {
  const [u] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, id), sql`${users.active} = 0`));
  return u !== undefined;
}

/**
 * Os responsáveis do formulário (web1-03): os ativos e, se o indicador tem um
 * responsável inativo gravado, ele também, marcado — sem isso o campo abria em
 * "— Não definido —" e "Atualizar" sem mexer apagava o responsável (como XI4).
 */
export async function responsaveisDoFormulario(
  db: Db,
  gravado: number | null,
): Promise<{ id: number; nome: string; inativo: boolean }[]> {
  const ativos = (await usuariosAtivos(db)).map((u) => ({ ...u, inativo: false }));
  if (gravado === null || ativos.some((u) => u.id === gravado)) return ativos;
  const [u] = await db.select({ id: users.id, nome: users.name }).from(users).where(eq(users.id, gravado));
  return u ? [...ativos, { ...u, inativo: true }] : ativos;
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

/** De quanto em quanto tempo a importação relê as permissões de quem importa (seg2-02). */
export const RELER_PERMISSOES_MS = 1000;

/**
 * A trava e a releitura de XI20 para gravações em série (seg2-02: a
 * importação, uma vez por linha, dentro da transação da linha): a linha do
 * indicador com FOR UPDATE — da unidade, não removido — e o setor dele no
 * escopo de quem grava. Devolve a função que a importação chama a cada linha.
 *
 * Correção das correções: o escopo não é mais o memorizado no começo do
 * pedido (escopoDe). A cada linha, o vínculo com o setor do indicador é
 * relido (vinculadaAoSetorAgora, uma consulta pela chave); a cada
 * `intervaloMs`, as permissões de quem importa também (uma instância nova de
 * Permissoes: `indicators.import`, `sectors.view_all`, admin e conta ativa).
 * Antes, tirar a pessoa do setor no meio de uma importação de 60 s não a
 * parava, enquanto o lançamento avulso no mesmo instante já dava 404.
 */
export function conferenciaDaImportacao(
  req: FastifyRequest,
  id: number,
  opcoes: { intervaloMs?: number; agora?: () => number } = {},
): (tx: Db) => Promise<boolean> {
  const ctx = autenticado(req);
  const uid = ctx.usuario.id;
  const intervalo = opcoes.intervaloMs ?? RELER_PERMISSOES_MS;
  const agora = opcoes.agora ?? (() => Date.now());
  // As do começo do pedido (a rota acabou de conferir `indicators.import`).
  let lidasEm = agora();
  let podeImportar = true;
  let veTodos: boolean | null = null;
  return async (tx) => {
    const [l] = await tx
      .select({ setorId: i.sectorId })
      .from(i)
      .where(and(eq(i.id, id), eq(i.hospitalId, ctx.sessao.hospitalId), isNull(i.deletedAt)))
      .for('update');
    if (!l) return false;
    if (veTodos === null) veTodos = (await escopoDe(req)).total;
    if (agora() - lidasEm >= intervalo) {
      // Na transação da linha, depois da trava: o que já foi gravado antes dela.
      const [ativa] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, uid), eq(users.active, true)))
        .limit(1);
      const p = new Permissoes(tx);
      podeImportar = ativa !== undefined && (await p.pode(uid, 'documentos', 'indicators.import'));
      veTodos = ativa !== undefined && (await p.pode(uid, 'documentos', 'sectors.view_all'));
      lidasEm = agora();
    }
    if (!podeImportar) return false;
    if (!l.setorId || l.setorId <= 0 || veTodos) return true;
    return vinculadaAoSetorAgora(tx, req, l.setorId);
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
  porNome: string | null;
  criadoEm: string;
  /** Código → valor (DECIMAL 18,6 em texto). */
  variaveis: Record<string, string>;
}

/** Um lançamento da exportação: com as observações. */
export interface LancamentoExportado extends LancamentoLido {
  observacoes: string | null;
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
 * por código — sem as observações, que a visualização não mostra (seg1-02).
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
  await preencherValores(db, r);
  return r;
}

/**
 * Os lançamentos da exportação (os `limite` mais recentes, data decrescente,
 * com as observações) em lotes de `lote` (seg1-02, carga1-01): a exportação
 * escreve um lote e lê o próximo, sem juntar os 10 000 na memória. A data
 * é única por indicador (uk_doc_inddata_indicator_date): cada lote começa
 * depois da última data do anterior.
 */
export async function* lancamentosEmLotes(
  db: Db,
  indicadorId: number,
  limite: number,
  lote = 200,
): AsyncGenerator<LancamentoExportado[]> {
  let restam = limite;
  let antesDe: string | null = null;
  while (restam > 0) {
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
      .where(
        and(
          eq(dd.indicatorId, indicadorId),
          isNull(dd.deletedAt),
          antesDe === null ? undefined : sql`${dd.referenceDate} < ${antesDe}`,
        ),
      )
      .orderBy(sql`${dd.referenceDate} DESC`)
      .limit(Math.min(lote, restam));
    if (linhas.length === 0) return;
    const r: LancamentoExportado[] = linhas.map((l) => ({
      ...l,
      variaveis: Object.create(null) as Record<string, string>,
    }));
    await preencherValores(db, r);
    yield r;
    restam -= r.length;
    antesDe = r[r.length - 1]!.data;
    if (r.length < lote) return;
  }
}

/**
 * O tamanho que a exportação teria (carga1-01): os lançamentos, a soma dos
 * bytes das observações e os valores das variáveis dos `limite` mais
 * recentes. Revisão 2 (carga2-01): sem tabela derivada — antes, a derivada
 * `SELECT id, observations ... LIMIT n` levava o texto das observações para
 * uma tabela temporária EM DISCO (o MariaDB não guarda TEXT na memória), nas
 * duas contas, até na que só contava os valores. Agora o corte é a data do
 * `limite`-ésimo lançamento (pelo índice único (indicador, data)) e as contas
 * vão direto à tabela com `reference_date >= corte`. A soma de LENGTH ainda
 * lê os textos no InnoDB (não há como saber o tamanho sem lê-los); por isso a
 * rota só estima depois de ocupar a vaga da exportação.
 */
export async function tamanhoDaExportacao(
  db: Db,
  indicadorId: number,
  limite: number,
): Promise<{ lancamentos: number; bytesObservacoes: number; valores: number }> {
  const [corte] = linhasDe<{ d: string }>(
    await db.execute(
      sql`SELECT DATE_FORMAT(reference_date, '%Y-%m-%d') AS d FROM doc_indicator_data
           WHERE indicator_id = ${indicadorId} AND deleted_at IS NULL
           ORDER BY reference_date DESC LIMIT 1 OFFSET ${Math.max(0, limite - 1)}`,
    ),
  );
  const desde = corte ? sql` AND reference_date >= ${corte.d}` : sql``;
  const [l] = linhasDe<{ n: number | string; b: number | string | null }>(
    await db.execute(
      sql`SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(observations)), 0) AS b FROM doc_indicator_data
           WHERE indicator_id = ${indicadorId} AND deleted_at IS NULL${desde}`,
    ),
  );
  const [v] = linhasDe<{ n: number | string }>(
    await db.execute(
      sql`SELECT COUNT(*) AS n FROM doc_indicator_data d JOIN doc_indicator_data_values v ON v.data_id = d.id
           WHERE d.indicator_id = ${indicadorId} AND d.deleted_at IS NULL${
             corte ? sql` AND d.reference_date >= ${corte.d}` : sql``
           }`,
    ),
  );
  return { lancamentos: Number(l?.n ?? 0), bytesObservacoes: Number(l?.b ?? 0), valores: Number(v?.n ?? 0) };
}

/** Os valores das variáveis de cada lançamento, pelo código (em lotes de LOTE_DOS_VALORES ids). */
async function preencherValores(db: Db, r: LancamentoLido[]): Promise<void> {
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
}

/**
 * A série de um indicador (indicator_data_series, api/indicator-data): id,
 * data e valor em ordem de data; acima do teto, os mais recentes (XI2). Sem
 * as observações (seg1-02): nenhuma tela as lê daqui.
 */
export async function serieDoIndicador(
  db: Db,
  indicadorId: number,
  teto: number,
): Promise<{ pontos: { id: number; data: string; valor: string }[]; limitada: boolean }> {
  const linhas = await db
    .select({ id: dd.id, data: dd.referenceDate, valor: dd.value })
    .from(dd)
    .where(and(eq(dd.indicatorId, indicadorId), isNull(dd.deletedAt)))
    .orderBy(sql`${dd.referenceDate} DESC`)
    .limit(teto + 1);
  const limitada = linhas.length > teto;
  return { pontos: linhas.slice(0, teto).reverse(), limitada };
}

/** Só os valores da série, em ordem de data, para a análise (seg1-02: nada além do valor). */
export async function valoresDaSerie(
  db: Db,
  indicadorId: number,
  teto: number,
): Promise<{ valores: number[]; limitada: boolean }> {
  const linhas = await db
    .select({ valor: dd.value })
    .from(dd)
    .where(and(eq(dd.indicatorId, indicadorId), isNull(dd.deletedAt)))
    .orderBy(sql`${dd.referenceDate} DESC`)
    .limit(teto + 1);
  const limitada = linhas.length > teto;
  const valores = linhas.slice(0, teto).map((l) => D.floatPhp(l.valor));
  return { valores: valores.reverse(), limitada };
}
