/**
 * Módulo MEU ESPAÇO (etapa 8 da migração total; docs/porte-meu-espaco.md):
 * Hoje, agenda, notas, tarefas, solicitações, formulários, a caixa de
 * e-mail pessoal e o Assistente — tudo pessoal (MS3).
 *
 * Menu na ordem do module.php (MS5), com as rotas das telas do app (§3.2).
 * `semTelas`: na etapa da API o módulo fica fora do topo, do menu e do
 * Início, e o tradutor não leva os endereços antigos a telas que ainda não
 * existem; a etapa das telas tira a marca (§12.2).
 *
 * `criarModuloMeu(opcoes)` é o que os testes usam para trocar o relógio, a
 * rede da caixa e o cliente do Assistente; `meu` é o módulo de produção.
 */
import type { ChavesDe, ItemMenu, SecaoMenu } from '@unificar/shared';
import { Meu } from '@unificar/shared';
import { estadoDoAssistente } from '../../nucleo/assistente/configuracao';
import { defineModule, type ContextoDoFiltroDoMenu, type ModuloDefinido } from '../../nucleo/modulos';
import { lerConfiguracao } from '../../nucleo/settings';
import { RELOGIO_REAL } from './comum';
import { enderecosAntigosDoMeu } from './enderecosAntigos';
import { tarefaDeLembretes } from './lembretes';
import type { OpcoesMeu } from './opcoes';
import { rotasDoMeu } from './rotas';

export function menuDoMeu(pode: (chave: ChavesDe<'meu'>) => boolean): SecaoMenu[] {
  const itens: ItemMenu[] = [];
  for (const i of Meu.ITENS_MENU_MEU) {
    if (i.permissao !== null && !pode(i.permissao)) continue;
    itens.push({ rotulo: i.rotulo, rota: i.rota, icone: i.icone, chave: i.chave });
  }
  return itens.length > 0 ? [{ titulo: 'Meu espaço', itens }] : [];
}

/**
 * O menu também consulta a configuração (MS5, MS112; DMS2): "Assistente" só
 * com o Assistente ligado (ia.ativo, chave legível e lista de modelos) e
 * "E-mail" só com o interruptor meu.email.ativo (ausente = ligado, como no
 * PHP).
 */
export async function filtroDoMenuDoMeu(ctx: ContextoDoFiltroDoMenu): Promise<(chave: string) => boolean> {
  const [assistente, email] = await Promise.all([
    estadoDoAssistente(ctx.db, ctx.config),
    lerConfiguracao(ctx.db, 'meu.email.ativo'),
  ]);
  const emailLigado = (email ?? '1') === '1';
  return (chave) => (chave === 'assistente' ? assistente.ligado : chave === 'email' ? emailLigado : true);
}

export function criarModuloMeu(opcoes: OpcoesMeu = {}): ModuloDefinido {
  const relogio = opcoes.relogio ?? RELOGIO_REAL;
  return defineModule({
    slug: 'meu',
    menu: menuDoMeu,
    filtroDoMenu: filtroDoMenuDoMeu,
    rotas: rotasDoMeu({ ...opcoes, relogio }),
    jobs: [tarefaDeLembretes(relogio.agora)],
    enderecosAntigos: enderecosAntigosDoMeu,
    semTelas: true,
  });
}

export const meu = criarModuloMeu();
