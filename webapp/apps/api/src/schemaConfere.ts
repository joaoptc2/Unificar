/**
 * O schema-confere de produção (etapa 11, webapp/docs/virada.md V9;
 * migracao-total.md §8.11, passo 10, e §8.2, item 1): a mesma comparação dos
 * testes do vitest (packages/db/src/conferir.ts) — cada tabela do schema
 * Drizzle × o information_schema do banco: colunas, tipos, nulidade, os
 * índices declarados, a colação e, nas tabelas conferidas por inteiro,
 * padrões, índices exatos, chave primária e chaves estrangeiras.
 *
 *   node dist/schema-confere.js           # no servidor: sudo unificar-schema-confere
 *
 * Conecta com a conta de DDL do servidor (MIGRACOES_DB_USER e
 * MIGRACOES_DB_PASSWORD, de /etc/unificar/migracoes.env), nunca com a do Node
 * (que não enxerga as tabelas fora da lista dela); o banco e o socket vêm do
 * webapp.env. Só lê o information_schema: nenhuma linha de dado.
 *
 * Saída só com nomes de tabela, coluna, índice e chave (nunca um valor), uma
 * linha por diferença. Códigos: 0 o banco confere, 1 alguma diferença,
 * 2 uso ou configuração inválidos, 3 recusada (sem a conta).
 */
import { createPool } from 'mysql2/promise';
import { z } from 'zod';
import { conferirSchema, TABELAS_DO_SCHEMA, type Diferenca } from '@unificar/db';

export const SAIDA_SCHEMA_CONFERE = { ok: 0, diferente: 1, uso: 2, recusada: 3 } as const;
const USO = 'uso: node dist/schema-confere.js';

const Ambiente = z.object({
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_SOCKET: z.string().optional(),
  DB_NAME: z.string().regex(/^[A-Za-z0-9_]{1,64}$/),
  MIGRACOES_DB_USER: z.string().default(''),
  MIGRACOES_DB_PASSWORD: z.string().default(''),
});

const ROTULO: Record<Diferenca['aspecto'], string> = {
  tabela: 'tabela ausente',
  colunas: 'colunas (nome, ordem, tipo ou nulidade)',
  padroes: 'padrões ou auto_increment',
  indices: 'índices',
  indicesDeclarados: 'índices declarados',
  chavePrimaria: 'chave primária',
  chaves: 'chaves estrangeiras',
  colacao: 'colação (utf8mb4_unicode_ci)',
};

/** Uma linha por diferença: a tabela, o aspecto e os nomes (nunca valores). */
export function linhasDaConferencia(dif: readonly Diferenca[]): string[] {
  return dif.map((d) => `  ${d.tabela}: ${ROTULO[d.aspecto]}: ${d.nomes.join(', ')}`);
}

export async function principal(
  argumentos: string[],
  saida: (l: string) => void,
  env = process.env,
): Promise<number> {
  if (argumentos.length > 0) {
    saida(USO);
    return SAIDA_SCHEMA_CONFERE.uso;
  }
  const amb = Ambiente.safeParse(env);
  if (!amb.success) {
    saida('configuração inválida: confira DB_NAME e DB_SOCKET/DB_HOST no webapp.env');
    return SAIDA_SCHEMA_CONFERE.uso;
  }
  const a = amb.data;
  if (a.MIGRACOES_DB_USER === '') {
    saida('recusada: sem a conta de DDL (MIGRACOES_DB_USER em /etc/unificar/migracoes.env)');
    return SAIDA_SCHEMA_CONFERE.recusada;
  }
  const pool = createPool({
    ...(a.DB_SOCKET ? { socketPath: a.DB_SOCKET } : { host: a.DB_HOST, port: a.DB_PORT }),
    user: a.MIGRACOES_DB_USER,
    password: a.MIGRACOES_DB_PASSWORD,
    database: a.DB_NAME,
    charset: 'utf8mb4',
    connectionLimit: 1,
  });
  try {
    const inicio = performance.now();
    const dif = await conferirSchema(pool);
    const segundos = ((performance.now() - inicio) / 1000).toFixed(1);
    if (dif.length === 0) {
      saida(`schema-confere: ${a.DB_NAME} confere (${TABELAS_DO_SCHEMA.length} tabelas, ${segundos} s)`);
      return SAIDA_SCHEMA_CONFERE.ok;
    }
    saida(`schema-confere: ${a.DB_NAME} DIFERE em ${dif.length} ponto(s) (${segundos} s):`);
    for (const l of linhasDaConferencia(dif)) saida(l);
    return SAIDA_SCHEMA_CONFERE.diferente;
  } finally {
    await pool.end();
  }
}

// Ponto de entrada (só quando executado como comando, não quando importado por um teste).
if (process.argv[1] && /schema-?[cC]onfere\.(js|ts)$/.test(process.argv[1])) {
  principal(process.argv.slice(2), (l) => process.stdout.write(`${l}\n`)).then(
    (codigo) => process.exit(codigo),
    (e: unknown) => {
      const erro = e as { name?: string; code?: string };
      process.stdout.write(`falha: ${erro.name ?? 'Error'} codigo=${erro.code ?? '-'}\n`);
      process.exit(SAIDA_SCHEMA_CONFERE.diferente);
    },
  );
}
