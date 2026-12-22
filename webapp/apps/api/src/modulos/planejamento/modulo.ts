/**
 * Módulo PLANEJAMENTO (docs/porte-planejamento.md): Painel, planos de
 * trabalho com a árvore 5W2H, quadros Kanban/Scrum, fluxogramas e diagramas
 * (JSON v1, pacote @unificar/diagramas) e modelos.
 *
 * Menu igual ao 'menu' de modules/planejamento/module.php:87-99 (PL2):
 * seção "Planejamento" com os cinco itens, cada um só com o `view` do
 * recurso, nessa ordem; sem nenhum, sem seção. Sem rotina agendada: o
 * recálculo em lote é o script apps/api/scripts/planejamento-recalcular.mjs
 * (PL155).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { ChavesDe, ItemMenu, SecaoMenu } from '@unificar/shared';
import { defineModule } from '../../nucleo/modulos';
import { rotasDosDiagramas } from './diagramas';
import { enderecosAntigosDoPlanejamento } from './enderecosAntigos';
import { rotasDosModelos } from './modelos';
import { rotasDoPainel } from './painel';
import { rotasDoPapel } from './papel';
import { rotasDosPlanos } from './planos';
import { rotasDosQuadros } from './quadros';

export function menuDoPlanejamento(pode: (chave: ChavesDe<'planejamento'>) => boolean): SecaoMenu[] {
  const itens: ItemMenu[] = [];
  if (pode('dashboard.view')) {
    itens.push({ rotulo: 'Painel', rota: '/planejamento', icone: 'bi-speedometer2', chave: 'dashboard' });
  }
  if (pode('plans.view')) {
    itens.push({
      rotulo: 'Planos de trabalho',
      rota: '/planejamento/planos',
      icone: 'bi-clipboard2-check',
      chave: 'plans',
    });
  }
  if (pode('boards.view')) {
    itens.push({ rotulo: 'Quadros', rota: '/planejamento/quadros', icone: 'bi-kanban', chave: 'boards' });
  }
  if (pode('diagrams.view')) {
    itens.push({
      rotulo: 'Fluxogramas e diagramas',
      rota: '/planejamento/diagramas',
      icone: 'bi-diagram-3',
      chave: 'diagrams',
    });
  }
  if (pode('templates.view')) {
    itens.push({
      rotulo: 'Modelos',
      rota: '/planejamento/modelos',
      icone: 'bi-grid-1x2',
      chave: 'templates',
    });
  }
  return itens.length > 0 ? [{ titulo: 'Planejamento', itens }] : [];
}

const rotasDoPlanejamento: FastifyPluginAsyncZod = async (app) => {
  await app.register(rotasDoPainel);
  await app.register(rotasDosPlanos);
  await app.register(rotasDoPapel);
  await app.register(rotasDosQuadros);
  await app.register(rotasDosDiagramas);
  await app.register(rotasDosModelos);
};

export const planejamento = defineModule({
  slug: 'planejamento',
  menu: menuDoPlanejamento,
  rotas: rotasDoPlanejamento,
  enderecosAntigos: enderecosAntigosDoPlanejamento,
});
