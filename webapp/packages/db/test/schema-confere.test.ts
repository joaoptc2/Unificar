/**
 * O schema Drizzle escrito à mão confere com o banco real?
 *
 * O schema é a promessa de que o código novo lê e grava as tabelas do PHP
 * no formato delas. Este teste compara cada tabela declarada com o
 * information_schema do banco de testes (criado por scripts/banco-local.php
 * a partir de sql/schema.sql e sql/modules/*.sql): mesmas colunas, mesmo
 * tipo, mesma nulidade. Uma coluna nova no SQL do PHP, ou um tipo trocado
 * aqui, falha o teste em vez de virar um erro em produção.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
import { criarBanco, schema } from '../src';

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

interface ColunaBanco {
  COLUMN_NAME: string;
  COLUMN_TYPE: string;
  IS_NULLABLE: 'YES' | 'NO';
}

/** Tipo do banco sem largura de exibição (int(10) → int) e com BOOLEAN = tinyint(1). */
function tipoDoBanco(columnType: string): string {
  if (columnType === 'tinyint(1)') return 'boolean';
  return columnType.replace(/^(tinyint|smallint|int|bigint)\(\d+\)/, '$1');
}

const tabelas = Object.values(schema as Record<string, unknown>).filter(
  (v): v is MySqlTable => typeof v === 'object' && v !== null && Symbol.for('drizzle:IsDrizzleTable') in v,
);

describe('schema Drizzle × information_schema', () => {
  it('declara as tabelas da fundação e do piloto', () => {
    const nomes = tabelas.map((t) => getTableConfig(t).name).sort();
    expect(nomes).toEqual([
      'audit_log',
      'intra_document_versions',
      'intra_documents',
      'intra_layouts',
      'login_attempts',
      'modules',
      'notifications',
      'permission_grants',
      'settings',
      'user_group_members',
      'user_groups',
      'users',
    ]);
  });

  for (const tabela of tabelas) {
    const cfg = getTableConfig(tabela);
    it(`${cfg.name}: mesmas colunas, tipos e nulidade`, async () => {
      const [linhas] = await banco.pool.query(
        `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
        [cfg.name],
      );
      const doBanco = (linhas as ColunaBanco[]).map((c) => ({
        nome: c.COLUMN_NAME,
        tipo: tipoDoBanco(c.COLUMN_TYPE),
        nulo: c.IS_NULLABLE === 'YES',
      }));
      const doSchema = cfg.columns.map((c) => ({
        nome: c.name,
        tipo: c.getSQLType(),
        nulo: !c.notNull,
      }));
      expect(doSchema).toEqual(doBanco);
    });
  }

  it('a conexão usa o fuso -03:00 e a collation das tabelas', async () => {
    const [linhas] = await banco.pool.query(
      'SELECT @@session.time_zone AS fuso, @@collation_connection AS collation',
    );
    expect((linhas as { fuso: string; collation: string }[])[0]).toEqual({
      fuso: '-03:00',
      collation: 'utf8mb4_unicode_ci',
    });
  });
});
