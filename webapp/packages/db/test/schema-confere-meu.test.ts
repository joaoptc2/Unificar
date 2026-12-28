/**
 * Schema Drizzle do Meu espaço e do Assistente × information_schema
 * (docs/porte-meu-espaco.md, §10).
 *
 * Estas tabelas ficaram fora do objeto `schema` até a etapa Deploy do Meu
 * espaço conceder os privilégios (o checkup, a lista de privilégios e o
 * teste comum percorrem `schema`); desde então estão nele, e o teste comum
 * as confere também. Aqui fica o que é desta etapa: a lista
 * das tabelas, as colunas, os tipos e a nulidade, os padrões e o
 * auto_increment, os índices (inclusive os fk_meu_* que o MariaDB cria para
 * as chaves estrangeiras sem índice próprio) e as chaves estrangeiras com as
 * regras — o CASCADE que leva a organização pessoal junto com o usuário e as
 * respostas junto com a solicitação; o SET NULL que solta a solicitação da
 * tarefa excluída e guarda o uso do Assistente sem o usuário excluído.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
import {
  TABELAS_MEU,
  criarBanco,
  iaUso,
  meuEmailContas,
  meuEventos,
  meuFormularioCampos,
  meuFormularioRespostas,
  meuFormularios,
  meuNotas,
  meuSolicitacoes,
  meuTarefas,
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
  meuEventos,
  meuNotas,
  meuTarefas,
  meuSolicitacoes,
  meuFormularios,
  meuFormularioCampos,
  meuFormularioRespostas,
  meuEmailContas,
  iaUso,
];

describe('Meu espaço e Assistente: schema Drizzle × information_schema', () => {
  it('a lista TABELAS_MEU é a das tabelas declaradas, e todas existem no banco', async () => {
    const nomes = TABELAS.map((t) => getTableConfig(t).name).sort();
    expect(nomes).toEqual([...TABELAS_MEU].sort());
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
    for (const nome of TABELAS_MEU) expect(doSchema).toContain(nome);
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
});
