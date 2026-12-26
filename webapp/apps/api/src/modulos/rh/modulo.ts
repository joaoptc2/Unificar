/**
 * Módulo RH (docs/porte-rh.md). Parte (a): funcionários, ficha funcional e
 * suas abas, acessos dos funcionários, departamentos e cargos, LGPD e a
 * rotina de limpeza. Parte (b): vencimentos, férias, escalas, agenda e
 * vacinação (com a aba do catálogo na Administração) e os passos
 * `vencimentos` e `vacinas` da rotina. Parte (c) (docs/porte-rh-parte-c.md):
 * canal de denúncias, comunicados, pesquisas, recrutamento, banco de
 * talentos, onboarding e aniversariantes (com a aba na Administração) e os
 * passos `canal` e `aniversarios` da rotina. Parte (d)
 * (docs/porte-rh-parte-d.md): Minha Área, solicitações, brindes, painel e
 * busca global.
 *
 * Menu igual ao 'menu' de modules/rh/module.php (R/module.php:356-395) —
 * mesmos critérios, seção, ordem, rótulos, ícones e chaves —, só com os
 * itens que existem no app (as partes a, b, c e d; RHB1, RHC3 e RHD5), cada
 * um na posição do manifesto.
 * "Configurações do módulo" é o link que o núcleo do PHP acrescenta no fim
 * quando a pessoa alcança uma aba do painel (core/src/Layout.php:57-72):
 * departments.view, positions.view, employee_access.view, vaccines.config ou
 * birthdays.configure.
 */
import { RH, type ChavesDe, type ItemMenu, type SecaoMenu } from '@unificar/shared';
import { defineModule } from '../../nucleo/modulos';
import { enderecosAntigosDoRh } from './enderecosAntigos';
import { rotasDoRh } from './rotas';
import { tarefaRhRotina } from './tarefas';
// parte (c): início
import { rotasDoCanalSemRastro } from './rotasCanalSemRastro';
import { rotasPublicasDoRh } from './rotasPublicasRh';
// parte (c): fim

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
  // parte (c): início — nas posições do manifesto (R/module.php:373-389; RHC3)
  principal.push(
    ...itensDaParteC(pode, ['birthdays', 'recruitment', 'talent_pool', 'announcements', 'surveys']),
  );
  // parte (c): fim
  // parte (d): início — Solicitações e Brindes logo depois de Pesquisas e antes de Onboarding,
  // as duas da parte (c) (R/module.php:385-386; RHD5).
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
  // parte (c): início
  principal.push(...itensDaParteC(pode, ['onboarding']));
  // parte (c): fim
  // Vacinas: depois de Onboarding e antes de Denúncias (R/module.php:388).
  if (pode('vaccines.view')) {
    principal.push({ rotulo: 'Vacinas', rota: '/rh/vacinas', icone: 'bi-shield-plus', chave: 'vaccines' });
  }
  // parte (c): início
  principal.push(...itensDaParteC(pode, ['complaints']));
  // parte (c): fim
  if (principal.length > 0) secoes.push({ titulo: 'RH', itens: principal });

  // O admin global tem todas as chaves do catálogo: pode() já o cobre.
  if (
    pode('departments.view') ||
    pode('positions.view') ||
    pode('employee_access.view') ||
    pode('vaccines.config') ||
    // parte (c): início — a aba Aniversariantes (A4) (RHC4)
    pode('birthdays.configure')
    // parte (c): fim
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

// parte (c): início
const ROTAS_DA_PARTE_C: Record<(typeof RH.MENU_PARTE_C)[number]['pagina'], string> = {
  birthdays: '/rh/aniversariantes',
  recruitment: '/rh/recrutamento',
  talent_pool: '/rh/banco-de-talentos',
  announcements: '/rh/comunicados',
  surveys: '/rh/pesquisas',
  onboarding: '/rh/onboarding',
  complaints: '/rh/denuncias',
};

/** Os itens da parte (c) pedidos, na ordem pedida, para quem tem a chave. */
function itensDaParteC(
  pode: (chave: ChavesDe<'rh'>) => boolean,
  paginas: readonly (typeof RH.MENU_PARTE_C)[number]['pagina'][],
): ItemMenu[] {
  return paginas.flatMap((p) => {
    const m = RH.MENU_PARTE_C.find((x) => x.pagina === p)!;
    return pode(m.perm) ? [{ rotulo: m.rotulo, rota: ROTAS_DA_PARTE_C[p], icone: m.icone, chave: p }] : [];
  });
}
// parte (c): fim

export const rh = defineModule({
  slug: 'rh',
  menu: menuDoRh,
  rotas: rotasDoRh,
  jobs: [tarefaRhRotina],
  enderecosAntigos: enderecosAntigosDoRh,
  // parte (c): início — vagas públicas e política (§3.2) e o canal sem rastro (§3.3)
  rotasPublicas: rotasPublicasDoRh,
  rotasSemRastro: rotasDoCanalSemRastro,
  // parte (c): fim
});
