/**
 * A comparação do schema-confere (etapa 11, webapp/docs/virada.md V9): cada
 * tabela declarada no schema Drizzle × o information_schema do banco.
 *
 * Usada pelos testes do vitest (packages/db/test/schema-confere*.test.ts) e
 * pelo comando de produção `node dist/schema-confere.js` (apps/api/src/
 * schemaConfere.ts; no servidor, `sudo unificar-schema-confere`, pela conta de
 * DDL), que roda no passo 10 do runbook do dia D, depois das migrações do D,
 * e em T-7 contra um `mariadb-dump --no-data` da produção importado numa
 * cópia. Mesma lista de tabelas nos dois lugares.
 *
 * O que se confere:
 *  - em TODAS as tabelas do schema: colunas (nome, ordem, tipo sem a largura
 *    de exibição, nulidade), os índices declarados (cada um existe, com a
 *    mesma unicidade e as mesmas colunas) e a colação utf8mb4_unicode_ci (da
 *    tabela e de cada coluna de texto; utf8mb4_bin só nas colunas JSON do
 *    MariaDB, as que têm o CHECK json_valid);
 *  - nas TABELAS_CONFERIDAS_POR_INTEIRO, também os padrões e o
 *    auto_increment, os índices exatamente iguais (nenhum a mais no banco), a
 *    chave primária e as chaves estrangeiras com as regras.
 *
 * As diferenças levam só NOMES de tabela, coluna, índice e chave — nunca um
 * valor de linha (o comando roda sobre a produção).
 */
import { SQL, is, type Column } from 'drizzle-orm';
import { MySqlDialect, getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
import type { Pool } from 'mysql2/promise';
import * as schema from './schema';

export type Aspecto =
  'tabela' | 'colunas' | 'padroes' | 'indices' | 'indicesDeclarados' | 'chavePrimaria' | 'chaves' | 'colacao';

/** Uma diferença: a tabela, o aspecto e os nomes envolvidos (colunas, índices, chaves). */
export interface Diferenca {
  tabela: string;
  aspecto: Aspecto;
  nomes: string[];
}

/** Os dois lados de uma comparação, na mesma forma (os testes usam toEqual neles). */
export interface Comparacao<T> {
  doSchema: T;
  doBanco: T;
}

export const COLACAO = 'utf8mb4_unicode_ci';
const COLACAO_JSON = 'utf8mb4_bin';

const ehTabela = (v: unknown): v is MySqlTable =>
  typeof v === 'object' && v !== null && Symbol.for('drizzle:IsDrizzleTable') in v;

/** Todas as tabelas do schema Drizzle (o objeto `schema`, que o checkup e a lista de privilégios percorrem). */
export const TABELAS_DO_SCHEMA: readonly MySqlTable[] = Object.values(
  schema as Record<string, unknown>,
).filter(ehTabela);

const porNome = new Map(TABELAS_DO_SCHEMA.map((t) => [getTableConfig(t).name, t]));
const daLista = (nomes: readonly string[]) =>
  nomes.map((n) => {
    const t = porNome.get(n);
    if (!t) throw new Error(`tabela ${n} não está no objeto schema`);
    return t;
  });

/**
 * As tabelas conferidas também nos padrões, nos índices exatos, na chave
 * primária e nas chaves estrangeiras: as do piloto, de Documentos, do
 * núcleo, da Manutenção, do Planejamento, da Aparência, da Administração, da
 * Enfermagem, do chat e do RH (partes b e c), e as do Meu espaço — o porte
 * depende das regras delas (os CASCADE, os SET NULL, as chaves únicas que
 * acusam gravação dupla; ver os comentários de cada teste).
 */
export const TABELAS_CONFERIDAS_POR_INTEIRO: readonly MySqlTable[] = [
  schema.intraLayouts,
  schema.intraDocuments,
  schema.intraDocumentVersions,
  schema.docHospitals,
  schema.docSectors,
  schema.docUserSectors,
  schema.docDocumentCategories,
  schema.docDocuments,
  schema.docDocumentVersions,
  schema.docDocumentHistory,
  schema.docDocumentAcknowledgments,
  schema.docIndicators,
  schema.docIndicatorVariables,
  schema.docIndicatorData,
  schema.docIndicatorDataValues,
  schema.docIndicatorActions,
  schema.notifications,
  schema.mailQueue,
  schema.mailTests,
  schema.passwordResets,
  schema.manHospitals,
  schema.manSectors,
  schema.manEquipmentCategories,
  schema.manEquipment,
  schema.manServiceOrders,
  schema.manOsHistory,
  schema.manParts,
  schema.manOsParts,
  schema.manStockMovements,
  schema.manTechnicians,
  schema.manQrLocations,
  schema.manMaintenancePlans,
  schema.manEquipmentCalibrations,
  schema.manCleaningSchedules,
  schema.manCleaningExecutions,
  schema.manInspectionRoutes,
  schema.manInspectionExecutions,
  schema.planTemplates,
  schema.planPlans,
  schema.planPlanItems,
  schema.planBoards,
  schema.planBoardMembers,
  schema.planBoardColumns,
  schema.planBoardCards,
  schema.planCardComments,
  schema.planDiagrams,
  schema.planDiagramVersions,
  schema.brandThemes,
  schema.schemaMigrations,
  schema.enfProcedimentos,
  schema.enfMedicos,
  schema.enfCirurgias,
  schema.enfTentativas,
  schema.chatPresence,
  schema.chatChannelCategories,
  schema.chatChannels,
  schema.chatChannelMembers,
  schema.chatMessages,
  schema.chatMessageReactions,
  schema.chatMessageAttachments,
  schema.chatMentions,
  schema.chatCustomEmojis,
  schema.chatChannelFavorites,
  schema.rhExpirationHistory,
  schema.rhVacations,
  schema.rhShiftTemplates,
  schema.rhShifts,
  schema.rhVaccines,
  schema.rhRequests,
  schema.rhRewards,
  schema.rhRewardRedemptions,
  schema.rhEmployeeVaccines,
  schema.rhVaccineRequests,
  ...daLista(schema.TABELAS_RH_PARTE_C),
  ...daLista(schema.TABELAS_MEU),
];

const dialeto = new MySqlDialect();

/** Tipo do banco sem largura de exibição (int(10) → int) e com BOOLEAN = tinyint(1). */
export function tipoDoBanco(columnType: string): string {
  if (columnType === 'tinyint(1)') return 'boolean';
  return columnType.replace(/^(tinyint|smallint|int|bigint)\(\d+\)/, '$1');
}

/** COLUMN_DEFAULT do MariaDB → forma comparável (sem aspas; NULL = sem padrão). */
export function padraoDoBanco(v: string | null): string | null {
  if (v === null || v === 'NULL') return null;
  if (v === 'current_timestamp()') return 'CURRENT_TIMESTAMP';
  return v.replace(/^'(.*)'$/, '$1');
}

export function padraoDoSchema(c: Column): string | null {
  const d: unknown = c.default;
  if (d === undefined || d === null) return null;
  if (is(d, SQL)) return dialeto.sqlToQuery(d).sql.toUpperCase();
  if (typeof d === 'boolean') return d ? '1' : '0';
  if (typeof d === 'number' || typeof d === 'string') return String(d);
  throw new Error(`padrão de tipo inesperado na coluna ${c.name}`);
}

async function consultar<T>(pool: Pool, texto: string, valores: unknown[]): Promise<T[]> {
  const [linhas] = await pool.query(texto, valores);
  return linhas as T[];
}

export interface ColunaComparada {
  nome: string;
  tipo: string;
  nulo: boolean;
}

export async function compararColunas(
  pool: Pool,
  tabela: MySqlTable,
): Promise<Comparacao<ColunaComparada[]>> {
  const cfg = getTableConfig(tabela);
  const linhas = await consultar<{ COLUMN_NAME: string; COLUMN_TYPE: string; IS_NULLABLE: string }>(
    pool,
    `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
    [cfg.name],
  );
  return {
    doSchema: cfg.columns.map((c) => ({ nome: c.name, tipo: c.getSQLType(), nulo: !c.notNull })),
    doBanco: linhas.map((c) => ({
      nome: c.COLUMN_NAME,
      tipo: tipoDoBanco(c.COLUMN_TYPE),
      nulo: c.IS_NULLABLE === 'YES',
    })),
  };
}

export interface PadraoComparado {
  nome: string;
  padrao: string | null;
  autoIncremento: boolean;
}

export async function compararPadroes(
  pool: Pool,
  tabela: MySqlTable,
): Promise<Comparacao<PadraoComparado[]>> {
  const cfg = getTableConfig(tabela);
  const linhas = await consultar<{ COLUMN_NAME: string; COLUMN_DEFAULT: string | null; EXTRA: string }>(
    pool,
    `SELECT COLUMN_NAME, COLUMN_DEFAULT, EXTRA FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
    [cfg.name],
  );
  return {
    doSchema: cfg.columns.map((c) => ({
      nome: c.name,
      padrao: padraoDoSchema(c),
      autoIncremento: 'autoIncrement' in c && c.autoIncrement === true,
    })),
    doBanco: linhas.map((c) => ({
      nome: c.COLUMN_NAME,
      padrao: padraoDoBanco(c.COLUMN_DEFAULT),
      autoIncremento: c.EXTRA.includes('auto_increment'),
    })),
  };
}

export interface IndiceComparado {
  nome: string;
  unico: boolean;
  colunas: string;
}

/**
 * Os índices (menos a chave primária), ordenados dos dois lados pela mesma
 * comparação: o ORDER BY do banco põe "hosp_del" antes de "hospital" ('_' <
 * 'i'), o localeCompare não.
 */
export async function compararIndices(
  pool: Pool,
  tabela: MySqlTable,
): Promise<Comparacao<IndiceComparado[]>> {
  const cfg = getTableConfig(tabela);
  const linhas = await consultar<{ nome: string; unico: number; colunas: string }>(
    pool,
    `SELECT INDEX_NAME AS nome, NON_UNIQUE = 0 AS unico,
            GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS colunas
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME <> 'PRIMARY'
      GROUP BY INDEX_NAME, NON_UNIQUE ORDER BY INDEX_NAME`,
    [cfg.name],
  );
  return {
    doSchema: cfg.indexes
      .map((i) => ({
        nome: i.config.name,
        unico: i.config.unique === true,
        colunas: i.config.columns.map((c) => (c as Column).name).join(','),
      }))
      .sort((a, b) => a.nome.localeCompare(b.nome)),
    doBanco: linhas
      .map((i) => ({ nome: i.nome, unico: Number(i.unico) === 1, colunas: i.colunas }))
      .sort((a, b) => a.nome.localeCompare(b.nome)),
  };
}

export async function compararChavePrimaria(pool: Pool, tabela: MySqlTable): Promise<Comparacao<string>> {
  const cfg = getTableConfig(tabela);
  const linhas = await consultar<{ colunas: string | null }>(
    pool,
    `SELECT GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS colunas
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = 'PRIMARY'`,
    [cfg.name],
  );
  const composta = cfg.primaryKeys[0]?.columns.map((c) => c.name);
  const simples = cfg.columns.filter((c) => c.primary).map((c) => c.name);
  return { doSchema: (composta ?? simples).join(','), doBanco: linhas[0]?.colunas ?? '' };
}

export interface ChaveComparada {
  coluna: string;
  tabela: string;
  colunaDestino: string;
  aoExcluir: string;
  aoAtualizar: string;
}

export async function compararChaves(pool: Pool, tabela: MySqlTable): Promise<Comparacao<ChaveComparada[]>> {
  const cfg = getTableConfig(tabela);
  const linhas = await consultar<ChaveComparada>(
    pool,
    `SELECT k.COLUMN_NAME AS coluna, k.REFERENCED_TABLE_NAME AS tabela,
            k.REFERENCED_COLUMN_NAME AS colunaDestino, r.DELETE_RULE AS aoExcluir, r.UPDATE_RULE AS aoAtualizar
       FROM information_schema.REFERENTIAL_CONSTRAINTS r
       JOIN information_schema.KEY_COLUMN_USAGE k
         ON k.CONSTRAINT_SCHEMA = r.CONSTRAINT_SCHEMA AND k.CONSTRAINT_NAME = r.CONSTRAINT_NAME
        AND k.TABLE_NAME = r.TABLE_NAME
      WHERE r.CONSTRAINT_SCHEMA = DATABASE() AND r.TABLE_NAME = ? ORDER BY k.COLUMN_NAME`,
    [cfg.name],
  );
  return {
    doSchema: cfg.foreignKeys
      .map((fk) => {
        const ref = fk.reference();
        return {
          coluna: ref.columns.map((c) => c.name).join(','),
          tabela: getTableConfig(ref.foreignTable).name,
          colunaDestino: ref.foreignColumns.map((c) => c.name).join(','),
          aoExcluir: (fk.onDelete ?? 'restrict').toUpperCase(),
          aoAtualizar: (fk.onUpdate ?? 'restrict').toUpperCase(),
        };
      })
      .sort((a, b) => a.coluna.localeCompare(b.coluna)),
    doBanco: linhas.map((l) => ({ ...l })),
  };
}

/**
 * A colação: a da tabela e a de cada coluna de texto têm de ser
 * utf8mb4_unicode_ci; utf8mb4_bin só numa coluna JSON do MariaDB (LONGTEXT
 * com o CHECK json_valid, como chat_messages.metadata). Devolve os nomes
 * fora disso ("(tabela)" para a colação da própria tabela).
 */
export async function colacoesErradas(pool: Pool, tabela: MySqlTable): Promise<string[]> {
  const nome = getTableConfig(tabela).name;
  const [t] = await consultar<{ c: string | null }>(
    pool,
    `SELECT TABLE_COLLATION AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [nome],
  );
  const erradas: string[] = [];
  if (t && t.c !== COLACAO) erradas.push('(tabela)');
  const colunas = await consultar<{ coluna: string; c: string }>(
    pool,
    `SELECT COLUMN_NAME AS coluna, COLLATION_NAME AS c FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLLATION_NAME IS NOT NULL ORDER BY ORDINAL_POSITION`,
    [nome],
  );
  const checagens = (
    await consultar<{ clausula: string }>(
      pool,
      `SELECT CHECK_CLAUSE AS clausula FROM information_schema.CHECK_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [nome],
    )
  ).map((l) => l.clausula.replace(/`/g, ''));
  for (const c of colunas) {
    if (c.c === COLACAO) continue;
    if (c.c === COLACAO_JSON && checagens.includes(`json_valid(${c.coluna})`)) continue;
    erradas.push(c.coluna);
  }
  return erradas;
}

/** Os nomes que diferem entre duas listas por nome (faltando, sobrando ou com outro valor). */
function nomesDiferentes<T extends { nome: string }>(a: T[], b: T[], ordemConta: boolean): string[] {
  const mapaB = new Map(b.map((x) => [x.nome, JSON.stringify(x)]));
  const mapaA = new Map(a.map((x) => [x.nome, JSON.stringify(x)]));
  const nomes = new Set<string>();
  for (const [n, v] of mapaA) if (mapaB.get(n) !== v) nomes.add(n);
  for (const n of mapaB.keys()) if (!mapaA.has(n)) nomes.add(n);
  if (ordemConta && nomes.size === 0) {
    a.forEach((x, i) => {
      if (b[i]?.nome !== x.nome) nomes.add(x.nome);
    });
  }
  return [...nomes];
}

/**
 * Confere uma tabela nos aspectos pedidos. A tabela ausente vira uma
 * diferença só ("tabela"), sem os outros aspectos.
 */
export async function conferirTabela(
  pool: Pool,
  tabela: MySqlTable,
  aspectos: readonly Aspecto[],
): Promise<Diferenca[]> {
  const nome = getTableConfig(tabela).name;
  const existe = await consultar<{ n: number }>(
    pool,
    `SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [nome],
  );
  if (Number(existe[0]?.n) === 0) return [{ tabela: nome, aspecto: 'tabela', nomes: [nome] }];
  const r: Diferenca[] = [];
  const anotar = (aspecto: Aspecto, nomes: string[]) => {
    if (nomes.length > 0) r.push({ tabela: nome, aspecto, nomes });
  };
  for (const aspecto of aspectos) {
    if (aspecto === 'colunas') {
      const c = await compararColunas(pool, tabela);
      anotar(aspecto, nomesDiferentes(c.doSchema, c.doBanco, true));
    } else if (aspecto === 'padroes') {
      const c = await compararPadroes(pool, tabela);
      anotar(aspecto, nomesDiferentes(c.doSchema, c.doBanco, false));
    } else if (aspecto === 'indices') {
      const c = await compararIndices(pool, tabela);
      anotar(aspecto, nomesDiferentes(c.doSchema, c.doBanco, false));
    } else if (aspecto === 'indicesDeclarados') {
      const c = await compararIndices(pool, tabela);
      const doBanco = new Map(c.doBanco.map((i) => [i.nome, JSON.stringify(i)]));
      anotar(
        aspecto,
        c.doSchema.filter((i) => doBanco.get(i.nome) !== JSON.stringify(i)).map((i) => i.nome),
      );
    } else if (aspecto === 'chavePrimaria') {
      const c = await compararChavePrimaria(pool, tabela);
      if (c.doSchema !== c.doBanco) anotar(aspecto, [c.doSchema || '(nenhuma)']);
    } else if (aspecto === 'chaves') {
      const c = await compararChaves(pool, tabela);
      const chave = (k: ChaveComparada) => ({ ...k, nome: k.coluna });
      anotar(aspecto, nomesDiferentes(c.doSchema.map(chave), c.doBanco.map(chave), false));
    } else if (aspecto === 'colacao') {
      anotar(aspecto, await colacoesErradas(pool, tabela));
    }
  }
  return r;
}

export const ASPECTOS_DE_TODAS: readonly Aspecto[] = ['colunas', 'indicesDeclarados', 'colacao'];
export const ASPECTOS_DAS_INTEIRAS: readonly Aspecto[] = ['padroes', 'indices', 'chavePrimaria', 'chaves'];

/**
 * O schema-confere inteiro: todas as tabelas do schema nos aspectos de todas
 * e as TABELAS_CONFERIDAS_POR_INTEIRO também nos outros. Lista vazia = o
 * banco confere.
 */
export async function conferirSchema(pool: Pool): Promise<Diferenca[]> {
  const inteiras = new Set(TABELAS_CONFERIDAS_POR_INTEIRO);
  const r: Diferenca[] = [];
  for (const t of TABELAS_DO_SCHEMA) {
    const dif = await conferirTabela(
      pool,
      t,
      inteiras.has(t) ? [...ASPECTOS_DE_TODAS, ...ASPECTOS_DAS_INTEIRAS] : ASPECTOS_DE_TODAS,
    );
    r.push(...dif);
  }
  return r;
}
