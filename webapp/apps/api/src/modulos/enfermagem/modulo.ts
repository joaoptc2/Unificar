/**
 * Módulo ENFERMAGEM — a Busca Fonada da CCIH, vigilância pós-alta de
 * infecção de sítio cirúrgico (docs/porte-enfermagem.md).
 *
 * Menu igual ao 'menu' de modules/enfermagem/module.php (EF3): uma seção
 * "Busca Fonada da CCIH", mesmo vazia (quem só tem ccih.export vê o título
 * sem itens), com os mesmos critérios, ordem, rótulos, ícones e chaves (o
 * teste diferencial compara com o closure do PHP). Os itens apontam para as
 * telas do app (docs/porte-enfermagem.md §3.2).
 *
 * Sem rotas públicas, sem tarefas agendadas, sem notificações e sem e-mail:
 * o módulo do PHP não tem nada disso (EF86).
 */
import type { ChavesDe, ItemMenu, SecaoMenu } from '@unificar/shared';
import { defineModule } from '../../nucleo/modulos';
import { enderecosAntigosDaEnfermagem } from './enderecosAntigos';
import { rotasDaEnfermagem } from './rotas';

export function menuDaEnfermagem(pode: (chave: ChavesDe<'enfermagem'>) => boolean): SecaoMenu[] {
  const itens: ItemMenu[] = [];
  if (pode('ccih.view')) {
    itens.push(
      { rotulo: 'Painel', rota: '/enfermagem', icone: 'bi-speedometer2', chave: 'painel' },
      { rotulo: 'Pacientes', rota: '/enfermagem/pacientes', icone: 'bi-telephone', chave: 'pacientes' },
      { rotulo: 'Relatório', rota: '/enfermagem/relatorio', icone: 'bi-clipboard-data', chave: 'relatorio' },
      { rotulo: 'Roteiro', rota: '/enfermagem/roteiro', icone: 'bi-card-checklist', chave: 'roteiro' },
    );
  }
  if (pode('ccih.import')) {
    itens.push({ rotulo: 'Importar', rota: '/enfermagem/importar', icone: 'bi-upload', chave: 'importar' });
  }
  if (pode('ccih.config')) {
    itens.push({ rotulo: 'Listas', rota: '/enfermagem/listas', icone: 'bi-list-ul', chave: 'config' });
  }
  return [{ titulo: 'Busca Fonada da CCIH', itens }];
}

export const enfermagem = defineModule({
  slug: 'enfermagem',
  menu: menuDaEnfermagem,
  rotas: rotasDaEnfermagem,
  enderecosAntigos: enderecosAntigosDaEnfermagem,
});
