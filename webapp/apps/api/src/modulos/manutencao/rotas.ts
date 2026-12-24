/**
 * Rotas autenticadas da Manutenção, partes (a) e (b) (§18.3.1) — {BASE_PATH}/api/manutencao
 * (docs/porte-manutencao.md §3.1). Toda rota declara config.perm (nega por
 * padrão); a recusa de CSRF das rotas do módulo grava a auditoria
 * csrf_rejected (MA11, XM2) — menos as da configuração (setores e
 * categorias), como no PHP. Toda escrita exige o `.view` do recurso E a
 * ação (comView, MA5, seg1-01): a guarda abaixo recusa, no registro, a rota
 * que esquecer o `.view` — menos as de setores e categorias, que exigem só a
 * ação, como a rota legada page=admin do PHP (ESCRITAS_SO_COM_A_ACAO, vc-fid-01).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { exigirViewNaEscrita } from './comum';
import { rotasDaConfiguracao } from './rotasConfiguracao';
import { rotasDiversas } from './rotasDiversas';
import { rotasDosEquipamentos } from './rotasEquipamentos';
import { rotasDasOs } from './rotasOs';
import { rotasDaGestao } from './rotasGestao';

export const rotasDaManutencao: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRoute', exigirViewNaEscrita);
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
