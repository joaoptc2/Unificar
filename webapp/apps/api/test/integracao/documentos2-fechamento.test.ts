/**
 * Conferência final da parte 2 (docs/porte-documentos-parte2.md §20): o
 * ponto de troca do padrão a confirmar "relançar uma data removida" (§5,
 * item 4; XI24) provado nos DOIS caminhos, sem mudar a constante.
 *
 *  - REUSAR_LANCAMENTO_REMOVIDO = true (o padrão): a linha removida daquela
 *    data é reaproveitada — mesmo id, `deleted_at` limpo, valor, observações,
 *    quem lançou e os valores das variáveis trocados;
 *  - false (como o PHP, PDI2): a gravação recusa com DataJaUsada (a rota
 *    responde "Erro ao salvar dados.") e a transação volta inteira — a linha
 *    continua removida, com o valor e as variáveis de antes.
 *
 * Direto no banco (gravarLancamento dentro de uma transação, como a rota e a
 * importação o chamam). Também fixa o valor dos outros pontos de troca da §5
 * que são constantes (a janela de 30 dias do Dashboard, item 6, e o CSV sem
 * coluna de valor aceito, item 9): o comportamento de cada um contra o PHP
 * está em documentos-indicadores-telas e documentos-importacao (PDI12).
 * Dados fictícios.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import {
  DataJaUsada,
  gravarLancamento,
  REUSAR_LANCAMENTO_REMOVIDO,
} from '../../src/modulos/documentos/indicadores/lancamentos';
import { RECUSAR_CSV_SEM_VALOR } from '../../src/modulos/documentos/indicadores/importacao';
import { JANELA_VENCENDO_DO_PAINEL } from '../../src/modulos/documentos/indicadores/painel';

const P = 'tdoc2fech_';
const DATA = '2026-11-01';
let b: Banco;
let indicador = 0;
let lancamento = 0;
let usuario = 0;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

async function limpar(): Promise<void> {
  await b.db.execute(sql`
    DELETE v FROM doc_indicator_data_values v JOIN doc_indicator_data d ON d.id = v.data_id
      JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${`${P}%`}`);
  await b.db.execute(sql`
    DELETE d FROM doc_indicator_data d JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${`${P}%`}`);
  await b.db.execute(sql`
    DELETE v FROM doc_indicator_variables v JOIN doc_indicators i ON i.id = v.indicator_id WHERE i.name LIKE ${`${P}%`}`);
  await b.db.execute(sql`DELETE FROM doc_indicators WHERE name LIKE ${`${P}%`}`);
}

/** O lançamento da data, como está no banco (valor como texto do DECIMAL). */
async function estado(): Promise<{
  linhas: { id: number; value: string; observations: string | null; removido: number }[];
  valores: { code: string; value: string }[];
}> {
  const l = linhas<{ id: number; value: string; observations: string | null; removido: number }>(
    await b.db.execute(sql`
      SELECT id, value, observations, deleted_at IS NOT NULL AS removido
        FROM doc_indicator_data WHERE indicator_id = ${indicador} AND reference_date = ${DATA}`),
  );
  const v = linhas<{ code: string; value: string }>(
    await b.db.execute(sql`
      SELECT var.code, dv.value FROM doc_indicator_data_values dv
        JOIN doc_indicator_variables var ON var.id = dv.variable_id
       WHERE dv.data_id = ${lancamento} ORDER BY var.display_order`),
  );
  return { linhas: l.map((x) => ({ ...x, removido: Number(x.removido) })), valores: v };
}

beforeAll(async () => {
  b = criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? 'unificar_webapp_test',
    connectionLimit: 2,
  });
  await limpar();
  const [u] = linhas<{ id: number | null }>(await b.db.execute(sql`SELECT MIN(id) AS id FROM users`));
  usuario = Number(u?.id ?? 0);
  expect(usuario).toBeGreaterThan(0);
  const [r] = (await b.db.execute(
    sql`INSERT INTO doc_indicators (hospital_id, name, formula, variables, goal_direction)
        VALUES (1, ${`${P}relancar`}, 'a / b * 100', 'a,b', 'lower_better')`,
  )) as unknown as [{ insertId: number }];
  indicador = r.insertId;
  await b.db.execute(
    sql`INSERT INTO doc_indicator_variables (indicator_id, code, label, display_order)
        VALUES (${indicador}, 'a', 'Eventos fictícios', 0), (${indicador}, 'b', 'Pacientes-dia fictícios', 1)`,
  );
  // O lançamento da data, já removido (a chave única conta os removidos: DI63).
  const [d] = (await b.db.execute(
    sql`INSERT INTO doc_indicator_data (indicator_id, reference_date, value, observations, recorded_by, deleted_at)
        VALUES (${indicador}, ${DATA}, 12.5, 'antes', ${usuario}, NOW())`,
  )) as unknown as [{ insertId: number }];
  lancamento = d.insertId;
  await b.db.execute(sql`
    INSERT INTO doc_indicator_data_values (data_id, variable_id, value)
    SELECT ${lancamento}, id, IF(code = 'a', 1, 8) FROM doc_indicator_variables WHERE indicator_id = ${indicador}`);
});

afterAll(async () => {
  if (b) {
    await limpar();
    await b.encerrar();
  }
});

describe('relançar uma data removida (§5, item 4; XI24): o ponto de troca nos dois caminhos', () => {
  it('o padrão adotado é reaproveitar a linha', () => {
    expect(REUSAR_LANCAMENTO_REMOVIDO).toBe(true);
  });

  it('como o PHP (reusarRemovido = false): recusa com DataJaUsada e não muda nada', async () => {
    const antes = await estado();
    await expect(
      b.db.transaction((tx) =>
        gravarLancamento(tx, indicador, DATA, 5, 'depois', usuario, { a: 2, b: 40 }, undefined, false),
      ),
    ).rejects.toBeInstanceOf(DataJaUsada);
    const depois = await estado();
    expect(depois).toEqual(antes);
    expect(depois.linhas).toEqual([{ id: lancamento, value: '12.5000', observations: 'antes', removido: 1 }]);
    expect(depois.valores).toEqual([
      { code: 'a', value: '1.000000' },
      { code: 'b', value: '8.000000' },
    ]);
  });

  it('o padrão (sem o parâmetro): reaproveita a mesma linha, sem DELETE nem linha nova', async () => {
    const r = await b.db.transaction((tx) =>
      gravarLancamento(tx, indicador, DATA, 5, 'depois', usuario, { a: 2, b: 40 }),
    );
    expect(r).toEqual({ id: lancamento, reaproveitado: true });
    const depois = await estado();
    expect(depois.linhas).toEqual([{ id: lancamento, value: '5.0000', observations: 'depois', removido: 0 }]);
    expect(depois.valores).toEqual([
      { code: 'a', value: '2.000000' },
      { code: 'b', value: '40.000000' },
    ]);
  });
});

describe('os outros pontos de troca que são constantes (§5, itens 6 e 9)', () => {
  it('Dashboard: "vencendo" em 30 dias fixos, como o PHP (DI87)', () => {
    expect(JANELA_VENCENDO_DO_PAINEL).toBe(30);
  });

  it('importação: CSV sem coluna de variável nem de valor aceito com valor 0, como o PHP (PDI12)', () => {
    expect(RECUSAR_CSV_SEM_VALOR).toBe(false);
  });
});
