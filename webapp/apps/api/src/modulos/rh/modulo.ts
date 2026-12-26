/**
 * Módulo RH (docs/porte-rh.md). Parte (a): funcionários, ficha funcional e
 * suas abas, acessos dos funcionários, departamentos e cargos, LGPD e a
 * rotina de limpeza. Parte (b): vencimentos, férias, escalas, agenda e
 * vacinação (com a aba do catálogo na Administração) e os passos
 * `vencimentos` e `vacinas` da rotina.
 *
 * Menu igual ao 'menu' de modules/rh/module.php (R/module.php:356-395) —
 * mesmos critérios, seção, ordem, rótulos, ícones e chaves —, só com os
 * itens que existem no app (as partes a, b e d: RHB1, RHD5); os da parte (c)
 * entram nas MESMAS posições quando forem portados.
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
  // parte (d): início — o portal do funcionário, seção antes da do RH (R/module.php:363-370; RHD5)
  if (pode('my.view')) {
    secoes.push({
      titulo: 'Minha Área',
      itens: [{ rotulo: 'Minha Área', rota: '/rh/minha-area', icone: 'bi-person-badge', chave: 'my' }],
    });
  }
  // parte (d): fim
  const principal: ItemMenu[] = [];
  // parte (d): início — o Dashboard é o primeiro item da seção do RH (R/module.php:373)
  if (pode('dashboard.view')) {
    principal.push({ rotulo: 'Dashboard', rota: '/rh/painel', icone: 'bi-speedometer2', chave: 'dashboard' });
  }
  // parte (d): fim
  if (pode('employees.view')) {
    principal.push({
      rotulo: 'Funcionários',
      rota: '/rh/funcionarios',
      icone: 'bi-people',
      chave: 'employees',
    });
  }
  // Parte (b), na ordem de R/module.php:375-378 (RHB1).
  if (pode('expirations.view')) {
    principal.push({
      rotulo: 'Vencimentos',
      rota: '/rh/vencimentos',
      icone: 'bi-clock-history',
      chave: 'expirations',
    });
  }
  if (pode('vacations.view')) {
    principal.push({ rotulo: 'Férias', rota: '/rh/ferias', icone: 'bi-sun', chave: 'vacations' });
  }
  if (pode('shifts.view')) {
    principal.push({ rotulo: 'Escalas', rota: '/rh/escalas', icone: 'bi-calendar2-week', chave: 'shifts' });
  }
  if (pode('schedules.view')) {
    principal.push({ rotulo: 'Agenda', rota: '/rh/agenda', icone: 'bi-calendar3', chave: 'schedules' });
  }
  if (pode('trainings.view')) {
    principal.push({
      rotulo: 'Treinamentos',
      rota: '/rh/treinamentos',
      icone: 'bi-mortarboard',
      chave: 'trainings',
    });
  }
  // parte (d): início — Solicitações e Brindes logo depois de Pesquisas (parte c) e antes de
  // Onboarding (parte c) (R/module.php:385-386; RHD5): a junção põe Aniversariantes..Pesquisas
  // antes deste bloco e Onboarding logo depois dele.
  if (pode('requests.view')) {
    principal.push({
      rotulo: 'Solicitações',
      rota: '/rh/solicitacoes',
      icone: 'bi-envelope-paper',
      chave: 'requests',
    });
  }
  if (pode('rewards.view')) {
    principal.push({ rotulo: 'Brindes', rota: '/rh/brindes', icone: 'bi-bag-heart', chave: 'rewards' });
  }
  // parte (d): fim
  // Vacinas: depois de Onboarding e antes de Denúncias (R/module.php:388), itens da parte (c).
  if (pode('vaccines.view')) {
    principal.push({ rotulo: 'Vacinas', rota: '/rh/vacinas', icone: 'bi-shield-plus', chave: 'vaccines' });
  }
  if (principal.length > 0) secoes.push({ titulo: 'RH', itens: principal });

  // O admin global tem todas as chaves do catálogo: pode() já o cobre.
  if (
    pode('departments.view') ||
    pode('positions.view') ||
    pode('employee_access.view') ||
    pode('vaccines.config')
  ) {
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
