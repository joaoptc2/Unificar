/**
 * Antes do e2e: zera as tentativas de login do IP local e do admin (os
 * testes de integração acumulam falhas de 127.0.0.1 em login_attempts, e o
 * limite do PHP bloquearia o login do e2e).
 */
import { criarBanco } from '@unificar/db';

export default async function preparar(): Promise<void> {
  const banco = criarBanco({
    socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? 'unificar_webapp_test',
  });
  try {
    await banco.pool.query("DELETE FROM login_attempts WHERE identifier IN ('admin', '127.0.0.1', '::1')");
  } finally {
    await banco.encerrar();
  }
}
