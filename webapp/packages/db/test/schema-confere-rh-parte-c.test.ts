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
import { getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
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
  compararChavePrimaria,
  compararChaves,
  compararColunas,
  compararIndices,
  compararPadroes,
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

    // As comparações são as do schema-confere de produção (src/conferir.ts;
    // etapa 11, virada.md V9).
    it(`${cfg.name}: mesmas colunas, tipos e nulidade`, async () => {
      const c = await compararColunas(banco.pool, tabela);
      expect(c.doSchema).toEqual(c.doBanco);
    });

    it(`${cfg.name}: mesmos padrões e auto_increment`, async () => {
      const c = await compararPadroes(banco.pool, tabela);
      expect(c.doSchema).toEqual(c.doBanco);
    });

    it(`${cfg.name}: mesmos índices (nome, unicidade e colunas)`, async () => {
      const c = await compararIndices(banco.pool, tabela);
      expect(c.doSchema).toEqual(c.doBanco);
    });

    it(`${cfg.name}: mesma chave primária`, async () => {
      const c = await compararChavePrimaria(banco.pool, tabela);
      expect(c.doSchema).toBe(c.doBanco);
    });

    it(`${cfg.name}: mesmas chaves estrangeiras (coluna, destino e regras)`, async () => {
      const c = await compararChaves(banco.pool, tabela);
      expect(c.doSchema).toEqual(c.doBanco);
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
