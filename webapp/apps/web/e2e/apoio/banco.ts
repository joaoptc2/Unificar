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
