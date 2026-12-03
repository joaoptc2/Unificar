/**
 * Pool mysql2 + Drizzle, configurados para enxergar o banco do jeito que o
 * PHP enxerga (core/src/DB.php):
 *
 *  - utf8mb4 com collation utf8mb4_unicode_ci (a das tabelas): comparações
 *    de e-mail e usuário sem distinção de maiúsculas, como no login do PHP;
 *  - fuso da SESSÃO do banco em -03:00. No PHP, db.timezone = 'app' alinha
 *    NOW() ao fuso America/Sao_Paulo. A opção `timezone` do mysql2 NÃO faz
 *    isso (ela só converte objetos Date do lado do cliente): sem o
 *    SET time_zone abaixo, NOW() e UNIX_TIMESTAMP() rodariam no fuso do
 *    servidor de banco, e a época de senha calculada aqui divergiria da do
 *    PHP em três horas — sessões derrubadas ou mantidas por engano;
 *  - dateStrings: DATETIME volta como texto, exatamente o que o PHP lê;
 *  - decimalNumbers false: DECIMAL volta como texto (sem perder centavos).
 */
import mysql from 'mysql2/promise';
import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import * as schema from './schema';

export const FUSO_BANCO = '-03:00';

export interface ConfigBanco {
  host?: string;
  port?: number;
  /** Socket Unix (ex.: /run/mysqld/mysqld.sock); quando presente, vence host/porta. */
  socketPath?: string;
  user: string;
  password?: string;
  database: string;
  connectionLimit?: number;
}

export type Db = MySql2Database<typeof schema>;

export interface Banco {
  pool: mysql.Pool;
  db: Db;
  encerrar(): Promise<void>;
}

export function criarBanco(cfg: ConfigBanco): Banco {
  const pool = mysql.createPool({
    ...(cfg.socketPath
      ? { socketPath: cfg.socketPath }
      : { host: cfg.host ?? 'localhost', port: cfg.port ?? 3306 }),
    user: cfg.user,
    password: cfg.password ?? '',
    database: cfg.database,
    // No mysql2, `charset` recebe o nome da COLLATION da conexão.
    charset: 'UTF8MB4_UNICODE_CI',
    timezone: FUSO_BANCO,
    dateStrings: true,
    decimalNumbers: false,
    supportBigNumbers: true,
    connectionLimit: cfg.connectionLimit ?? 10,
    waitForConnections: true,
  });

  // Toda conexão nova do pool recebe o fuso antes de qualquer consulta: o
  // mysql2 enfileira os comandos de uma conexão na ordem em que chegam, e o
  // evento dispara antes de a conexão ser entregue a quem a pediu.
  //
  // Se o SET falhar, a conexão é destruída: as consultas já enfileiradas
  // nela falham com erro, em vez de rodarem caladas no fuso do servidor de
  // banco (época de senha errada em três horas). Sem o callback, o erro
  // virava um evento 'error' sem ouvinte — e derrubava o processo.
  pool.pool.on('connection', (conexao) => {
    conexao.query(`SET time_zone = '${FUSO_BANCO}'`, (erro) => {
      if (erro) conexao.destroy();
    });
  });

  const db = drizzle(pool, { schema, mode: 'default' });
  return {
    pool,
    db,
    encerrar: () => pool.end(),
  };
}
