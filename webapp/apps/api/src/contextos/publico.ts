/**
 * Contexto PÚBLICO — rotas sem login: entrada (login, 2FA), saúde, marca e
 * as rotas públicas dos módulos (o 'is_public' do module.php).
 *
 * Não carrega sessão. Tem teto de requisições por IP (@fastify/rate-limit,
 * contadores no Redis), além do limite de FALHAS de login que mora em
 * login_attempts e é o mesmo do PHP. E confere a origem dos métodos que
 * mudam estado (login CSRF).
 */
import rateLimit from '@fastify/rate-limit';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { exigirRotaPublica } from './acesso';
import { conferirOrigem } from './origem';
import { ipDoCliente } from '../nucleo/auditoria';
import { exigirModuloAtivo, type ModuloDefinido } from '../nucleo/modulos';
import { rotasDeEntrada } from '../rotas/entrada';
import { rotasDeRecuperacao } from '../rotas/recuperacao';
import { rotasPublicasDoNucleo } from '../rotas/publicas';

export const contextoPublico: FastifyPluginAsyncZod<{ modulos: readonly ModuloDefinido[] }> = async (
  app,
  { modulos },
) => {
  const { config, redis } = app.deps;
  app.addHook('onRoute', exigirRotaPublica);

  await app.register(rateLimit, {
    global: true,
    max: config.RATE_LIMIT_PUBLIC_PER_MIN,
    timeWindow: '1 minute',
    redis,
    nameSpace: 'rl:publico:',
    keyGenerator: (req) => ipDoCliente(req.ip),
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: ctx.statusCode,
      erro: 'muitas_requisicoes',
      mensagem: 'Muitas requisições. Aguarde um minuto e tente novamente.',
    }),
  });
  app.addHook('onRequest', conferirOrigem);

  await app.register(rotasDeEntrada, { prefix: '/auth' });
  // Recuperação de senha (etapa 3, docs/porte-administracao.md AD3–AD6).
  await app.register(rotasDeRecuperacao, { prefix: '/auth' });
  await app.register(rotasPublicasDoNucleo);
  for (const m of modulos) {
    if (m.rotasPublicas) {
      await app.register(
        async (escopo) => {
          escopo.addHook('onRoute', (rota) => {
            (rota.config ??= {}).modulo = m.slug;
          });
          // R5: módulo desativado → 404 também na parte pública (a cópia pública).
          escopo.addHook('onRequest', exigirModuloAtivo(m.slug));
          await escopo.register(m.rotasPublicas!);
        },
        { prefix: `/publico/${m.slug}` },
      );
    }
  }
};
