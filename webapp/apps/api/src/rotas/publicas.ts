/**
 * Rotas públicas do núcleo: saúde do serviço e a marca (a tela de login
 * precisa do nome e das cores antes de haver sessão).
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { MarcaPublica, SaudeResposta } from '@unificar/shared';
import { carregarMarca } from '../nucleo/marca';

export const rotasPublicasDoNucleo: FastifyPluginAsyncZod = async (app) => {
  const { banco, redis, config } = app.deps;

  /** Banco e Redis respondendo? 503 quando não — é o que o monitor e o Nginx consultam. */
  app.get(
    '/healthz',
    { config: { public: true }, schema: { response: { 200: SaudeResposta, 503: SaudeResposta } } },
    async (_req, reply) => {
      const [bancoOk, redisOk] = await Promise.all([
        banco.db.execute(sql`SELECT 1`).then(
          () => true,
          () => false,
        ),
        redis.ping().then(
          (r) => r === 'PONG',
          () => false,
        ),
      ]);
      const ok = bancoOk && redisOk;
      return reply.code(ok ? 200 : 503).send({ ok, banco: bancoOk, redis: redisOk });
    },
  );

  app.get('/marca', { config: { public: true }, schema: { response: { 200: MarcaPublica } } }, async () => ({
    marca: await carregarMarca(banco.db, config.APP_NAME, null),
    moodle: config.MOODLE_ENABLED,
  }));
};
