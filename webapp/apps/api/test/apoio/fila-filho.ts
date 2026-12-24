/**
 * Processo filho do teste da fila com corpos grandes
 * (test/integracao/fila-envio-por-linha.test.ts; carga1-01/02 da revisão da
 * etapa 3): roda UMA rodada de processarFila com o heap curto, contra o SMTP
 * falso do processo pai (mail.* em settings), e escreve o resultado em JSON.
 *
 * Modos:
 *   rodada <limite>   uma rodada de verdade (corpo lido linha a linha)
 *   controle          a leitura do defeito: os corpos de todas as pendentes de
 *                     uma vez (o SELECT do lote inteiro). TEM de estourar o
 *                     heap — sem isso, o teste não provaria nada.
 */
import { eq } from 'drizzle-orm';
import { criarBanco, mailQueue } from '@unificar/db';
import { carregarConfig } from '../../src/config';
import { processarFila } from '../../src/nucleo/email/fila';

const [modo = 'rodada', limite = '300'] = process.argv.slice(2);
const banco = criarBanco({
  ...(process.env.DB_HOST
    ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
    : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
  user: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'unificar_webapp_test',
  connectionLimit: 1,
});
const config = carregarConfig({
  NODE_ENV: 'test',
  APP_URL: 'http://localhost:5173',
  BASE_PATH: '/app',
  LOG_LEVEL: 'silent',
  ...(process.env.DB_HOST
    ? { DB_HOST: process.env.DB_HOST, DB_PORT: process.env.DB_PORT ?? '3306' }
    : { DB_SOCKET: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
  DB_USER: process.env.DB_USER ?? 'root',
  DB_PASSWORD: process.env.DB_PASSWORD ?? '',
  DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
  REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  REDIS_PREFIX: 'adm3:fila-filho:',
  SESSION_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres-0123456789',
  APP_KEY: process.env.APP_KEY ?? '',
});

async function principal(): Promise<unknown> {
  if (modo === 'controle') {
    const corpos = await banco.db
      .select({ html: mailQueue.bodyHtml })
      .from(mailQueue)
      .where(eq(mailQueue.status, 'pending'));
    return { lidos: corpos.length, bytes: corpos.reduce((n, c) => n + c.html.length, 0) };
  }
  return processarFila(banco.db, config, Number(limite));
}

principal()
  .then(async (r) => {
    process.stdout.write(`${JSON.stringify(r)}\n`);
    await banco.encerrar();
  })
  .catch(async (e: unknown) => {
    process.stdout.write(`erro ${(e as Error).name}\n`);
    await banco.encerrar();
    process.exit(1);
  });
