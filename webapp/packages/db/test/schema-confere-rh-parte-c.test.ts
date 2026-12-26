/**
 * Schema Drizzle da parte (c) do RH × information_schema
 * (docs/porte-rh-parte-c.md, §10).
 *
 * Estas tabelas ficaram fora do objeto `schema` até a etapa Deploy desta
 * parte conceder os privilégios (o checkup, a lista de privilégios e o teste
 * comum percorrem `schema`); desde então estão nele, e o teste comum as
 * confere também. Aqui fica o que é desta parte: a lista das tabelas, as
 * colunas, os tipos e a nulidade, os padrões e o auto_increment,
 * os índices (inclusive os fk_rh_* que o MariaDB cria para as chaves
 * estrangeiras sem índice próprio), as chaves estrangeiras com as regras —
 * o CASCADE que leva a conversa junto com a denúncia, as respostas junto com
 * a pesquisa e o progresso junto com o funcionário; o SET NULL que deixa a
 * vaga, o comunicado e a pesquisa sem departamento quando ele é excluído — e
 * o contador de rh_survey_responses acima de 2^40 (correção U4, DR207).
 *
 * Arquivo próprio para não tocar o teste comum, que a parte (b) muda ao mesmo
 * tempo.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { SQL, is, type Column } from 'drizzle-orm';
import { MySqlDialect, getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
import {
  TABELAS_RH_PARTE_C,
  criarBanco,
  rhAnnouncementReads,
  rhAnnouncements,
  rhCandidateProgress,
  rhCandidates,
  rhComplaintMessages,
  rhComplaints,
  rhOnboardingProgress,
  rhOnboardingTemplateItems,
  rhOnboardingTemplates,
  rhPublicSubmissions,
  rhRecruitmentJobs,
  rhRecruitmentSteps,
  rhSurveyParticipations,
  rhSurveyQuestions,
  rhSurveyResponses,
  rhSurveys,
  schema,
} from '../src';

const banco = criarBanco({
  ...(process.env.DB_HOST
    ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
    : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
  user: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'unificar_webapp_test',
});

afterAll(async () => {
  await banco.encerrar();
});

const TABELAS: MySqlTable[] = [
  rhComplaints,
  rhComplaintMessages,
  rhAnnouncements,
  rhAnnouncementReads,
  rhSurveys,
  rhSurveyQuestions,
  rhSurveyResponses,
  rhSurveyParticipations,
  rhRecruitmentJobs,
  rhRecruitmentSteps,
  rhCandidates,
  rhCandidateProgress,
  rhPublicSubmissions,
  rhOnboardingTemplates,
  rhOnboardingTemplateItems,
  rhOnboardingProgress,
];

const dialeto = new MySqlDialect();

/** COLUMN_DEFAULT do MariaDB → forma comparável (sem aspas; NULL = sem padrão). */
function padraoDoBanco(v: string | null): string | null {
  if (v === null || v === 'NULL') return null;
  if (v === 'current_timestamp()') return 'CURRENT_TIMESTAMP';
  return v.replace(/^'(.*)'$/, '$1');
}

function padraoDoSchema(c: Column): string | null {
  const d: unknown = c.default;
  if (d === undefined || d === null) return null;
  if (is(d, SQL)) return dialeto.sqlToQuery(d).sql.toUpperCase();
  if (typeof d === 'boolean') return d ? '1' : '0';
  if (typeof d === 'number' || typeof d === 'string') return String(d);
  throw new Error(`padrão de tipo inesperado na coluna ${c.name}`);
}

/** Tipo do banco sem largura de exibição (int(10) → int) e com BOOLEAN = tinyint(1). */
function tipoDoBanco(columnType: string): string {
  if (columnType === 'tinyint(1)') return 'boolean';
  return columnType.replace(/^(tinyint|smallint|int|bigint)\(\d+\)/, '$1');
}

describe('RH parte (c): schema Drizzle × information_schema', () => {
  it('a lista TABELAS_RH_PARTE_C é a das tabelas declaradas, e todas existem no banco', async () => {
    const nomes = TABELAS.map((t) => getTableConfig(t).name).sort();
    expect(nomes).toEqual([...TABELAS_RH_PARTE_C].sort());
    const [linhas] = await banco.pool.query(
      `SELECT TABLE_NAME AS nome FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?) ORDER BY TABLE_NAME`,
      [nomes],
    );
    expect((linhas as { nome: string }[]).map((l) => l.nome).sort()).toEqual(nomes);
  });

  it('está no objeto schema desde a etapa Deploy (o checkup e a lista de privilégios as conhecem)', () => {
    const doSchema = Object.values(schema as Record<string, unknown>)
      .filter(
        (v): v is MySqlTable =>
          typeof v === 'object' && v !== null && Symbol.for('drizzle:IsDrizzleTable') in v,
      )
      .map((t) => getTableConfig(t).name);
    for (const nome of TABELAS_RH_PARTE_C) expect(doSchema).toContain(nome);
  });

  for (const tabela of TABELAS) {
    const cfg = getTableConfig(tabela);

    it(`${cfg.name}: mesmas colunas, tipos e nulidade`, async () => {
      const [linhas] = await banco.pool.query(
        `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
        [cfg.name],
      );
      const doBanco = (linhas as { COLUMN_NAME: string; COLUMN_TYPE: string; IS_NULLABLE: string }[]).map(
        (c) => ({
          nome: c.COLUMN_NAME,
          tipo: tipoDoBanco(c.COLUMN_TYPE),
          nulo: c.IS_NULLABLE === 'YES',
        }),
      );
      const doSchema = cfg.columns.map((c) => ({ nome: c.name, tipo: c.getSQLType(), nulo: !c.notNull }));
      expect(doSchema).toEqual(doBanco);
    });

    it(`${cfg.name}: mesmos padrões e auto_increment`, async () => {
      const [linhas] = await banco.pool.query(
        `SELECT COLUMN_NAME, COLUMN_DEFAULT, EXTRA FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
        [cfg.name],
      );
      const doBanco = (linhas as { COLUMN_NAME: string; COLUMN_DEFAULT: string | null; EXTRA: string }[]).map(
        (c) => ({
          nome: c.COLUMN_NAME,
          padrao: padraoDoBanco(c.COLUMN_DEFAULT),
          autoIncremento: c.EXTRA.includes('auto_increment'),
        }),
      );
      const doSchema = cfg.columns.map((c) => ({
        nome: c.name,
        padrao: padraoDoSchema(c),
        autoIncremento: 'autoIncrement' in c && c.autoIncrement === true,
      }));
      expect(doSchema).toEqual(doBanco);
    });

    it(`${cfg.name}: mesmos índices (nome, unicidade e colunas)`, async () => {
      const [linhas] = await banco.pool.query(
        `SELECT INDEX_NAME AS nome, NON_UNIQUE = 0 AS unico,
                GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS colunas
           FROM information_schema.STATISTICS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME <> 'PRIMARY'
          GROUP BY INDEX_NAME, NON_UNIQUE ORDER BY INDEX_NAME`,
        [cfg.name],
      );
      const doBanco = (linhas as { nome: string; unico: number; colunas: string }[])
        .map((i) => ({ nome: i.nome, unico: Number(i.unico) === 1, colunas: i.colunas }))
        .sort((a, b) => a.nome.localeCompare(b.nome));
      const doSchema = cfg.indexes
        .map((i) => ({
          nome: i.config.name,
          unico: i.config.unique === true,
          colunas: i.config.columns.map((c) => (c as Column).name).join(','),
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome));
      expect(doSchema).toEqual(doBanco);
    });

    it(`${cfg.name}: mesma chave primária`, async () => {
      const [linhas] = await banco.pool.query(
        `SELECT GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS colunas
           FROM information_schema.STATISTICS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = 'PRIMARY'`,
        [cfg.name],
      );
      const composta = cfg.primaryKeys[0]?.columns.map((c) => c.name);
      const simples = cfg.columns.filter((c) => c.primary).map((c) => c.name);
      expect((composta ?? simples).join(',')).toBe((linhas as { colunas: string }[])[0]?.colunas);
    });

    it(`${cfg.name}: mesmas chaves estrangeiras (coluna, destino e regras)`, async () => {
      const [linhas] = await banco.pool.query(
        `SELECT k.COLUMN_NAME AS coluna, k.REFERENCED_TABLE_NAME AS tabela,
                k.REFERENCED_COLUMN_NAME AS colunaDestino, r.DELETE_RULE AS aoExcluir, r.UPDATE_RULE AS aoAtualizar
           FROM information_schema.REFERENTIAL_CONSTRAINTS r
           JOIN information_schema.KEY_COLUMN_USAGE k
             ON k.CONSTRAINT_SCHEMA = r.CONSTRAINT_SCHEMA AND k.CONSTRAINT_NAME = r.CONSTRAINT_NAME
            AND k.TABLE_NAME = r.TABLE_NAME
          WHERE r.CONSTRAINT_SCHEMA = DATABASE() AND r.TABLE_NAME = ? ORDER BY k.COLUMN_NAME`,
        [cfg.name],
      );
      const doSchema = cfg.foreignKeys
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
        .sort((a, b) => a.coluna.localeCompare(b.coluna));
      expect(doSchema).toEqual(linhas);
    });
  }

  it('rh_survey_responses: o contador começa acima de 2^40 (U4; o id da resposta anônima é sorteado abaixo)', async () => {
    const [linhas] = await banco.pool.query(
      `SELECT AUTO_INCREMENT AS proximo FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rh_survey_responses'`,
    );
    const proximo = Number((linhas as { proximo: number | string | null }[])[0]?.proximo ?? 0);
    expect(proximo).toBeGreaterThan(2 ** 40);
  });
});
