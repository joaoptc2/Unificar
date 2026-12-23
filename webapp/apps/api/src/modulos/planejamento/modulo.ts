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
import type { FastifyReply, FastifyRequest, RouteOptions } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  PERM_KEYS,
  separarPermKey,
  type ChavesDe,
  type ItemMenu,
  type PermKey,
  type SecaoMenu,
} from '@unificar/shared';
import { MENSAGENS_ACESSO } from '../../contextos/autenticado';
import { defineModule } from '../../nucleo/modulos';
import { pode } from './comum';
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

declare module 'fastify' {
  interface FastifyContextConfig {
    /**
     * seg1-01 (PL5): o `.view` da página do PHP de onde a ação vem. No PHP,
     * plans.php, boards.php, diagrams.php e templates.php começam com
     * core_require('<recurso>.view') antes de qualquer ação; só depois vem a
     * chave da ação (config.perm). Exigir só a da ação abriria, na virada, o
     * recurso a quem tem o `.view` negado individualmente (com o resto pelo
     * grupo) ou só chaves de ação. As rotas que vêm do api.php (itens,
     * cartões, colunas) não têm: lá o PHP exige só a chave de cada ação.
     *
     * Padrão local do módulo, para não mexer no núcleo em paralelo com as
     * outras frentes: depois do merge, pode virar o `{ todas: [...] }` do
     * config.perm (etapa 7), com a página antes da ação.
     */
    permPagina?: PermKey;
  }
}

const CHAVES = new Set<string>(PERM_KEYS);

/** Na subida: a chave da página existe no catálogo, é do módulo e é um `.view`. */
function conferirDeclaracaoDaPagina(rota: RouteOptions): void {
  const p = rota.config?.permPagina;
  if (p === undefined) return;
  if (!CHAVES.has(p) || !p.startsWith('planejamento:') || !p.endsWith('.view')) {
    const metodo = Array.isArray(rota.method) ? rota.method.join(',') : rota.method;
    throw new Error(`Rota ${metodo} ${rota.url}: permPagina inválida (${String(p)}).`);
  }
}

/**
 * core_require('<recurso>.view') da página, conferido depois da sessão, do
 * CSRF e da chave da ação (os hooks do contexto autenticado vêm antes).
 * Sem ela, o 403 do app, como sem a chave da ação.
 */
async function exigirPermissaoDaPagina(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | void> {
  const p = req.routeOptions.config.permPagina;
  if (p === undefined) return;
  if (await pode(req, separarPermKey(p)[1])) return;
  return reply.code(403).send({ erro: 'permissao', mensagem: MENSAGENS_ACESSO.permissao });
}

const rotasDoPlanejamento: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRoute', conferirDeclaracaoDaPagina);
  app.addHook('onRequest', exigirPermissaoDaPagina);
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
