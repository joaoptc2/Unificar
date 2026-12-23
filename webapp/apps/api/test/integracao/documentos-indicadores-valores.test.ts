/**
 * Os valores das variáveis dos lançamentos (lancamentosRecentes; achado da
 * medição, docs/porte-documentos-parte2.md §16.5): com a junção com as
 * variáveis e um IN de 1 000 ids — que o MariaDB troca por uma tabela
 * derivada (in_predicate_conversion_threshold) —, o plano lia a tabela de
 * valores inteira pelo índice da variável, a cada lote: a exportação de
 * 10 000 lançamentos levava 1,4 s só nisso. Aqui: um indicador com 1 200
 * lançamentos e duas variáveis, ao lado de outro com 40 000 valores: as
 * consultas que saem (nenhuma junta valores e variáveis; nenhum IN com 1 000
 * ids ou mais — o plano ruim depende das estatísticas, a consulta não), as
 * linhas lidas pelo servidor (Handler_read_*, numa conexão só) e os valores
 * certos em cada lançamento. Dados fictícios.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { LOTE_DOS_VALORES, lancamentosRecentes } from '../../src/modulos/documentos/indicadores/consultas';

const P = 'tdoc2val_';
let b: Banco;
let alvo = 0;
let outro = 0;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

/** Uma sequência 0..n-1 em SQL (até 10^5), para INSERT ... SELECT em lote. */
function sequencia(n: number): string {
  const d =
    '(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  return `(SELECT s FROM (SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 + e.n * 10000 AS s
            FROM ${d} a, ${d} b, ${d} c, ${d} d, ${d} e) q WHERE s < ${n})`;
}

async function indicador(nome: string, dias: number): Promise<number> {
  const [r] = (await b.db.execute(
    sql`INSERT INTO doc_indicators (hospital_id, name, formula, variables, goal_direction)
        VALUES (1, ${nome}, 'a / b * 100', 'a,b', 'lower_better')`,
  )) as unknown as [{ insertId: number }];
  const id = r.insertId;
  await b.db.execute(
    sql`INSERT INTO doc_indicator_variables (indicator_id, code, label, display_order)
        VALUES (${id}, 'a', 'Eventos fictícios', 0), (${id}, 'b', 'Pacientes-dia fictícios', 1)`,
  );
  await b.db.execute(
    sql.raw(`INSERT INTO doc_indicator_data (indicator_id, reference_date, value)
             SELECT ${id}, DATE_SUB('2026-12-01', INTERVAL s DAY), 1 FROM ${sequencia(dias)} q`),
  );
  // a = dias para trás; b = 100 + dias para trás (o valor confere a linha).
  await b.db.execute(
    sql.raw(`INSERT INTO doc_indicator_data_values (data_id, variable_id, value)
             SELECT d.id, v.id, IF(v.code = 'a', DATEDIFF('2026-12-01', d.reference_date),
                                   100 + DATEDIFF('2026-12-01', d.reference_date))
               FROM doc_indicator_data d JOIN doc_indicator_variables v ON v.indicator_id = d.indicator_id
              WHERE d.indicator_id = ${id}`),
  );
  return id;
}

async function lidas(): Promise<number> {
  const r = linhas<{ Variable_name: string; Value: string }>(
    await b.db.execute(sql`SHOW SESSION STATUS LIKE 'Handler_read%'`),
  );
  return r
    .filter((l) =>
      ['Handler_read_next', 'Handler_read_rnd_next', 'Handler_read_key'].includes(l.Variable_name),
    )
    .reduce((s, l) => s + Number(l.Value), 0);
}

/** As consultas que a conexão manda ao servidor enquanto `f` roda. */
async function consultasDe<T>(f: () => Promise<T>): Promise<{ r: T; consultas: string[] }> {
  const c = await b.pool.getConnection();
  const nucleo = (c as unknown as { connection: object }).connection;
  c.release();
  let proto: Record<string, unknown> | null = Object.getPrototypeOf(nucleo) as Record<string, unknown>;
  while (proto && !(Object.hasOwn(proto, 'query') && Object.hasOwn(proto, 'execute'))) {
    proto = Object.getPrototypeOf(proto) as Record<string, unknown> | null;
  }
  if (!proto) throw new Error('não achei a conexão do mysql2');
  const alvo = proto;
  const consultas: string[] = [];
  const originais = { query: alvo.query, execute: alvo.execute } as Record<
    string,
    (...a: unknown[]) => unknown
  >;
  for (const m of ['query', 'execute'] as const) {
    alvo[m] = function (this: unknown, ...a: unknown[]) {
      const q = a[0];
      consultas.push(typeof q === 'string' ? q : String((q as { sql?: string }).sql ?? ''));
      return originais[m]!.apply(this, a);
    };
  }
  try {
    return { r: await f(), consultas };
  } finally {
    alvo.query = originais.query;
    alvo.execute = originais.execute;
  }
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

beforeAll(async () => {
  // Uma conexão só: os contadores Handler_read_* são da sessão.
  b = criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? 'unificar_webapp_test',
    connectionLimit: 1,
  });
  await limpar();
  outro = await indicador(`${P}outro`, 20000);
  alvo = await indicador(`${P}alvo`, 1200);
  await b.db.execute(
    sql`ANALYZE TABLE doc_indicator_data, doc_indicator_data_values, doc_indicator_variables`,
  );
}, 120_000);

afterAll(async () => {
  if (b) {
    await limpar();
    await b.encerrar();
  }
});

describe('lancamentosRecentes: os valores das variáveis', () => {
  it('lotes abaixo do limite em que o MariaDB troca o IN por tabela derivada', () => {
    expect(LOTE_DOS_VALORES).toBeLessThan(1000);
  });

  it('1 200 lançamentos: os valores certos, sem ler os 40 000 valores do outro indicador', async () => {
    expect(outro).toBeGreaterThan(0);
    const antes = await lidas();
    const { r, consultas } = await consultasDe(() => lancamentosRecentes(b.db, alvo, 1200));
    const lidasNaLeitura = (await lidas()) - antes;
    const dosValores = consultas.filter((q) => /doc_indicator_data_values/.test(q));
    expect(dosValores.length).toBeGreaterThan(0);
    for (const q of dosValores) {
      expect(q, 'valores sem junção com as variáveis').not.toMatch(/\bjoin\b/i);
      expect((q.match(/\?/g) ?? []).length, 'IN abaixo de 1 000 ids').toBeLessThan(1000);
    }
    expect(r).toHaveLength(1200);
    for (const l of r) {
      const dias = Math.round((Date.UTC(2026, 11, 1) - Date.parse(`${l.data}T00:00:00Z`)) / 86_400_000);
      expect(l.variaveis, l.data).toEqual({ a: `${dias}.000000`, b: `${100 + dias}.000000` });
    }
    // 1 200 lançamentos + 2 400 valores + as 2 variáveis (e o SHOW STATUS).
    expect(lidasNaLeitura).toBeLessThan(10_000);
  });
});
