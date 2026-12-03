/**
 * Conexões do processo (banco, Redis) e o armazém de sessões, criados a
 * partir da configuração. Separado de construirApp() para que os testes
 * possam montar o app com um prefixo de Redis próprio e encerrar tudo no fim.
 */
import { Redis } from 'ioredis';
import { criarBanco } from '@unificar/db';
import type { Config } from './config';
import { ArmazemSessoes } from './nucleo/sessao';
import type { Dependencias } from './tipos';

export function criarDependencias(config: Config): Dependencias {
  const banco = criarBanco({
    ...(config.DB_SOCKET ? { socketPath: config.DB_SOCKET } : { host: config.DB_HOST, port: config.DB_PORT }),
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
  });
  const redis = new Redis(config.REDIS_URL, {
    keyPrefix: config.REDIS_PREFIX,
    maxRetriesPerRequest: 2,
  });
  const sessoes = new ArmazemSessoes(redis, config.SESSION_SECRET, {
    inatividadeSeg: config.SESSION_IDLE_SECONDS,
    tetoSeg: config.SESSION_MAX_SECONDS,
  });
  return { config, banco, redis, sessoes };
}

export async function encerrarDependencias(deps: Dependencias): Promise<void> {
  await Promise.allSettled([deps.banco.encerrar(), deps.redis.quit()]);
}
