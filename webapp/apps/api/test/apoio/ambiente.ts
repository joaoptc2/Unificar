/**
 * Ambiente dos testes de integração: banco unificar_webapp_test (criado por
 * `php scripts/banco-local.php unificar_webapp_test --recriar`) e Redis
 * local com um prefixo de chaves próprio por execução — os testes não
 * enxergam nem apagam chaves de outra instalação no mesmo Redis.
 *
 * Variáveis aceitas para apontar outro ambiente: DB_HOST/DB_PORT ou
 * DB_SOCKET, DB_USER, DB_PASSWORD, DB_NAME, REDIS_URL.
 */
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { carregarConfig, type Config } from '../../src/config';
import { criarDependencias, encerrarDependencias } from '../../src/dependencias';
import { MODULOS } from '../../src/modulos';
import type { ModuloDefinido } from '../../src/nucleo/modulos';
import { construirApp, type App, type OpcoesApp } from '../../src/servidor';
import type { Dependencias } from '../../src/tipos';
import type { DestinoIa } from '../../src/nucleo/assistente/cliente';

export const ORIGEM_TESTE = 'http://localhost:5173';

export function configDeTeste(extra: Record<string, string> = {}): Config {
  return carregarConfig({
    NODE_ENV: 'test',
    APP_URL: ORIGEM_TESTE,
    BASE_PATH: '/app',
    LOG_LEVEL: 'silent',
    ...(process.env.DB_HOST
      ? { DB_HOST: process.env.DB_HOST, DB_PORT: process.env.DB_PORT ?? '3306' }
      : { DB_SOCKET: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    DB_USER: process.env.DB_USER ?? 'root',
    DB_PASSWORD: process.env.DB_PASSWORD ?? '',
    DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
    REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
    // PREFIXO_REDIS_TESTE: o prefixo das chaves numa máquina compartilhada (o padrão é teste-webapp)
    REDIS_PREFIX: `${process.env.PREFIXO_REDIS_TESTE ?? 'teste-webapp'}:${randomBytes(4).toString('hex')}:`,
    SESSION_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres-0123456789',
    RATE_LIMIT_LOGIN_PER_MIN: '1000',
    RATE_LIMIT_PUBLIC_PER_MIN: '1000',
    RATE_LIMIT_ESTATICO_PER_MIN: '100000',
    // Os testes gravam a marca direto no banco e leem a folha logo depois;
    // a validade é ligada só no teste do cache (aparencia-revisao1).
    MARCA_CACHE_MS: '0',
    ...extra,
  });
}

export interface AmbienteTeste {
  deps: Dependencias;
  app: App;
  encerrar(): Promise<void>;
}

export async function montarAmbiente(
  opcoes: {
    extra?: Record<string, string>;
    modulos?: readonly ModuloDefinido[];
    logger?: OpcoesApp['logger'];
    /** Destino da API do Assistente (o servidor falso do teste; etapa 8). */
    ia?: DestinoIa;
  } = {},
): Promise<AmbienteTeste> {
  const config = configDeTeste(opcoes.extra);
  const deps = criarDependencias(config);
  if (opcoes.ia) deps.ia = opcoes.ia;
  const app = await construirApp(deps, {
    modulos: opcoes.modulos ?? MODULOS,
    ...(opcoes.logger ? { logger: opcoes.logger } : {}),
  });
  await app.ready();
  return {
    deps,
    app,
    encerrar: async () => {
      await app.close();
      // Só as chaves deste prefixo (o keyPrefix do ioredis não vale para KEYS).
      const chaves = await deps.redis.keys(`${config.REDIS_PREFIX}*`);
      if (chaves.length > 0) {
        await deps.redis.del(...chaves.map((c) => c.slice(config.REDIS_PREFIX.length)));
      }
      await encerrarDependencias(deps);
    },
  };
}

/** Zera as tentativas de login (o IP 127.0.0.1 é compartilhado por todos os testes). */
export async function limparTentativas(deps: Dependencias): Promise<void> {
  await deps.banco.db.execute(sql`DELETE FROM login_attempts`);
}
