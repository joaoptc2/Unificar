/**
 * O banco do e2e (o mesmo que a API do e2e usa), para o preparo e para os
 * testes que mudam o estado do sistema por fora da tela (módulo desativado,
 * nenhum layout ativo) — sempre devolvendo o estado no fim.
 */
import { criarBanco } from '@unificar/db';

export function abrirBanco() {
  return criarBanco({
    socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? 'unificar_webapp_test',
  });
}

/**
 * Um teste de cada vez, entre os workers do e2e (--workers=2): dois testes que
 * dividem um estado que não dá para separar — as notificações não lidas da
 * mesma conta, que o sino conta inteiras — seguram a mesma trava (GET_LOCK do
 * MariaDB, com o nome do banco do e2e, numa conexão própria) enquanto rodam.
 * Espera até `segundos` pela vez; quem a segura solta no fim, também em erro.
 */
export async function comTrava<T>(nome: string, fn: () => Promise<T>, segundos = 240): Promise<T> {
  const banco = abrirBanco();
  const conexao = await banco.pool.getConnection();
  const chave = `${process.env.DB_NAME ?? 'unificar_webapp_test'}:e2e:${nome}`.slice(0, 64);
  try {
    const [linhas] = (await conexao.query('SELECT GET_LOCK(?, ?) AS ok', [chave, segundos])) as unknown as [
      { ok: number | null }[],
    ];
    if (Number(linhas[0]?.ok) !== 1) throw new Error(`a trava "${nome}" não veio em ${segundos} s`);
    return await fn();
  } finally {
    await conexao.query('SELECT RELEASE_LOCK(?)', [chave]).catch(() => undefined);
    conexao.release();
    await banco.encerrar();
  }
}
