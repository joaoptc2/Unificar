/**
 * Rotas autenticadas da Manutenção, partes (a) e (b) (§18.3.1) — {BASE_PATH}/api/manutencao
 * (docs/porte-manutencao.md §3.1). Toda rota declara config.perm (nega por
 * padrão); a recusa de CSRF das rotas do módulo grava a auditoria
 * csrf_rejected (MA11, XM2) — menos as da configuração (setores e
 * categorias), como no PHP.
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { rotasDaConfiguracao } from './rotasConfiguracao';
import { rotasDiversas } from './rotasDiversas';
import { rotasDosEquipamentos } from './rotasEquipamentos';
import { rotasDasOs } from './rotasOs';
import { rotasDaGestao } from './rotasGestao';

export const rotasDaManutencao: FastifyPluginAsyncZod = async (app) => {
  await app.register(async (escopo) => {
    escopo.addHook('onRoute', (rota) => {
      (rota.config ??= {}).auditarRecusaDeCsrf = true;
    });
    await escopo.register(rotasDosEquipamentos, { prefix: '/equipamentos' });
    await escopo.register(rotasDasOs, { prefix: '/os' });
    await escopo.register(rotasDiversas);
    await escopo.register(rotasDaGestao);
  });
  await app.register(rotasDaConfiguracao, { prefix: '/configuracao' });
};
