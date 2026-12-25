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
  // parte (c): início — nas posições do manifesto (R/module.php:373-389; RHC3)
  principal.push(
    ...itensDaParteC(pode, ['birthdays', 'recruitment', 'talent_pool', 'announcements', 'surveys']),
  );
  principal.push(...itensDaParteC(pode, ['onboarding']));
  principal.push(...itensDaParteC(pode, ['complaints']));
  // parte (c): fim
  if (principal.length > 0) secoes.push({ titulo: 'RH', itens: principal });

  // O admin global tem todas as chaves do catálogo: pode() já o cobre.
  if (
    pode('departments.view') ||
    pode('positions.view') ||
    pode('employee_access.view') ||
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
