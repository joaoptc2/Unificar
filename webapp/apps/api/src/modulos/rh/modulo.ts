/**
 * Módulo RH, parte (a) (docs/porte-rh.md): funcionários, ficha funcional e
 * suas abas, acessos dos funcionários, departamentos e cargos, LGPD e a
 * rotina de limpeza.
 *
 * Menu igual ao 'menu' de modules/rh/module.php (R/module.php:356-395) —
 * mesmos critérios, seção, ordem, rótulos, ícones e chaves —, só com os
 * itens que existem no app nesta parte (Funcionários e Treinamentos); os das
 * partes (b) e (c) entram nas MESMAS posições quando forem portados.
 * "Configurações do módulo" é o link que o núcleo do PHP acrescenta no fim
 * quando a pessoa alcança uma aba do painel (core/src/Layout.php:57-72):
 * departments.view, positions.view ou employee_access.view nesta parte.
 */
import type { ChavesDe, ItemMenu, SecaoMenu } from '@unificar/shared';
import { defineModule } from '../../nucleo/modulos';
import { enderecosAntigosDoRh } from './enderecosAntigos';
import { rotasDoRh } from './rotas';
import { tarefaRhRotina } from './tarefas';

export function menuDoRh(pode: (chave: ChavesDe<'rh'>) => boolean): SecaoMenu[] {
  const secoes: SecaoMenu[] = [];
  const principal: ItemMenu[] = [];
  if (pode('employees.view')) {
    principal.push({
      rotulo: 'Funcionários',
      rota: '/rh/funcionarios',
      icone: 'bi-people',
      chave: 'employees',
    });
  }
  if (pode('trainings.view')) {
    principal.push({
      rotulo: 'Treinamentos',
      rota: '/rh/treinamentos',
      icone: 'bi-mortarboard',
      chave: 'trainings',
    });
  }
  if (principal.length > 0) secoes.push({ titulo: 'RH', itens: principal });

  // O admin global tem todas as chaves do catálogo: pode() já o cobre.
  if (pode('departments.view') || pode('positions.view') || pode('employee_access.view')) {
    secoes.push({
      titulo: 'Configuração',
      itens: [
        { rotulo: 'Configurações do módulo', rota: '/admin/rh', icone: 'bi-gear', chave: 'module-settings' },
      ],
    });
  }
  return secoes;
}

export const rh = defineModule({
  slug: 'rh',
  menu: menuDoRh,
  rotas: rotasDoRh,
  jobs: [tarefaRhRotina],
  enderecosAntigos: enderecosAntigosDoRh,
});
