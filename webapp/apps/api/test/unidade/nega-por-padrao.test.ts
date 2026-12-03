/**
 * O servidor RECUSA subir quando uma rota não declara acesso (config.perm ou
 * config.public), declara os dois, cita permissão inexistente, ou está no
 * contexto errado. Os módulos de teste usam defineModule de verdade.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { criarDependencias, encerrarDependencias } from '../../src/dependencias';
import { defineModule } from '../../src/nucleo/modulos';
import { construirApp } from '../../src/servidor';
import type { Dependencias } from '../../src/tipos';
import { configDeTeste } from '../apoio/ambiente';

let deps: Dependencias;
beforeAll(() => {
  deps = criarDependencias(configDeTeste());
});
afterAll(async () => {
  await encerrarDependencias(deps);
});

async function subir(rotas: {
  rotas?: FastifyPluginAsyncZod;
  rotasPublicas?: FastifyPluginAsyncZod;
  rotasSemRastro?: FastifyPluginAsyncZod;
}) {
  const modulo = defineModule({ slug: 'intranet', menu: () => [], ...rotas });
  const app = await construirApp(deps, { modulos: [modulo], logger: false });
  try {
    await app.ready();
  } finally {
    await app.close();
  }
}

describe('negação por padrão na subida', () => {
  it('sobe quando toda rota declara acesso', async () => {
    await expect(
      subir({
        rotas: async (app) => {
          app.get('/ok', { config: { perm: 'intranet:documents.view' } }, async () => ({}));
        },
        rotasPublicas: async (app) => {
          app.get('/publica', { config: { public: true } }, async () => ({}));
        },
      }),
    ).resolves.toBeUndefined();
  });

  it('recusa rota sem config.perm nem config.public', async () => {
    await expect(
      subir({
        rotas: async (app) => {
          app.get('/esquecida', async () => ({}));
        },
      }),
    ).rejects.toThrow(/GET \/app\/api\/intranet\/esquecida sem declaração de acesso/);
  });

  it('recusa rota que declara as duas coisas', async () => {
    await expect(
      subir({
        rotas: async (app) => {
          app.get(
            '/ambigua',
            { config: { perm: 'intranet:documents.view', public: true } },
            async () => ({}),
          );
        },
      }),
    ).rejects.toThrow(/escolha um/);
  });

  it('recusa permissão fora do catálogo', async () => {
    await expect(
      subir({
        rotas: async (app) => {
          app.get('/x', { config: { perm: 'intranet:documents.voar' as never } }, async () => ({}));
        },
      }),
    ).rejects.toThrow(/inexistente no catálogo: intranet:documents.voar/);
  });

  it('recusa rota pública no contexto autenticado', async () => {
    await expect(
      subir({
        rotas: async (app) => {
          app.get('/x', { config: { public: true } }, async () => ({}));
        },
      }),
    ).rejects.toThrow(/é pública e foi registrada no contexto autenticado/);
  });

  it('recusa rota com permissão nos contextos sem sessão', async () => {
    await expect(
      subir({
        rotasPublicas: async (app) => {
          app.get('/x', { config: { perm: 'intranet:documents.view' } }, async () => ({}));
        },
      }),
    ).rejects.toThrow(/contexto sem sessão/);
    await expect(
      subir({
        rotasSemRastro: async (app) => {
          app.post('/x', { config: { perm: 'intranet:documents.view' } }, async () => ({}));
        },
      }),
    ).rejects.toThrow(/contexto sem sessão/);
  });

  it('recusa rota de módulo que exige permissão de outro módulo', async () => {
    await expect(
      subir({
        rotas: async (app) => {
          app.get('/x', { config: { perm: 'rh:employees.view' } }, async () => ({}));
        },
      }),
    ).rejects.toThrow(/exige permissão de outro módulo: rh:employees.view/);
  });

  it('recusa rota de módulo que se declara liberada na troca obrigatória de senha', async () => {
    await expect(
      subir({
        rotas: async (app) => {
          app.get(
            '/x',
            { config: { perm: 'intranet:documents.view', liberadaNaTrocaDeSenha: true } },
            async () => ({}),
          );
        },
      }),
    ).rejects.toThrow(/não pode ser liberadaNaTrocaDeSenha/);
  });

  it('recusa rota registrada por app.route() ou num plugin aninhado sem declaração', async () => {
    await expect(
      subir({
        rotas: async (app) => {
          await app.register(
            async (filho) => {
              filho.route({ method: 'DELETE', url: '/y', handler: async () => ({}) });
            },
            { prefix: '/aninhado' },
          );
        },
      }),
    ).rejects.toThrow(/DELETE \/app\/api\/intranet\/aninhado\/y sem declaração de acesso/);
  });
});
