/**
 * Módulo MANUTENÇÃO, parte (a) (docs/porte-manutencao.md): base do módulo,
 * equipamentos com o código de 12 dígitos e as etiquetas, ordens de serviço,
 * locais com QR e as páginas públicas, notificações do módulo, busca e a
 * configuração (setores e categorias) na Administração.
 *
 * Menu igual ao 'menu' de modules/manutencao/module.php (MA6) — mesmos
 * critérios, seções, ordem, rótulos, ícones e chaves —, só com os itens que
 * existem no app nesta parte (Equipamentos, Ordens de Serviço, Buscar por
 * código, QR Codes, Notificações); os da parte (b) (Dashboard, Calendário,
 * Estoque, Manutenção, Calibração, Limpeza, Inspeções, Técnicos,
 * Indicadores, Mapa de Calor, ANVISA) entram nas MESMAS posições quando forem
 * portados (plano §6, item 2). "Configurações do módulo" é o link que o
 * núcleo do PHP acrescenta no fim quando a pessoa alcança uma aba do painel
 * (core/src/Layout.php:57-72): admin global, sectors.view ou categories.view.
 */
import type { ChavesDe, ItemMenu, SecaoMenu } from '@unificar/shared';
import { defineModule } from '../../nucleo/modulos';
import { enderecosAntigosDaManutencao } from './enderecosAntigos';
import { rotasDaManutencao } from './rotas';
import { rotasPublicasDaManutencao } from './rotasPublicas';
import { tarefaManutencaoRotina } from './tarefas';

export function menuDaManutencao(pode: (chave: ChavesDe<'manutencao'>) => boolean): SecaoMenu[] {
  const secoes: SecaoMenu[] = [];
  const principal: ItemMenu[] = [];
  if (pode('equipment.view')) {
    principal.push({
      rotulo: 'Equipamentos',
      rota: '/manutencao/equipamentos',
      icone: 'bi-hdd-rack',
      chave: 'equipment',
    });
  }
  if (pode('service_orders.view')) {
    principal.push({
      rotulo: 'Ordens de Serviço',
      rota: '/manutencao/os',
      icone: 'bi-clipboard-check',
      chave: 'service-orders',
    });
  }
  if (principal.length > 0) secoes.push({ titulo: 'Principal', itens: principal });

  const sistema: ItemMenu[] = [];
  if (pode('equipment.view')) {
    sistema.push({
      rotulo: 'Buscar por código',
      rota: '/manutencao/equipamentos/buscar',
      icone: 'bi-upc-scan',
      chave: 'equipment-lookup',
    });
  }
  if (pode('qr_locations.view')) {
    sistema.push({
      rotulo: 'QR Codes',
      rota: '/manutencao/locais-qr',
      icone: 'bi-qr-code',
      chave: 'qr-locations',
    });
  }
  if (pode('notifications.view')) {
    sistema.push({
      rotulo: 'Notificações',
      rota: '/manutencao/notificacoes',
      icone: 'bi-bell',
      chave: 'notifications',
    });
  }
  if (sistema.length > 0) secoes.push({ titulo: 'Sistema', itens: sistema });

  // O admin global tem todas as chaves do catálogo: pode() já o cobre.
  if (pode('sectors.view') || pode('categories.view')) {
    secoes.push({
      titulo: 'Configuração',
      itens: [
        {
          rotulo: 'Configurações do módulo',
          rota: '/admin/manutencao',
          icone: 'bi-gear',
          chave: 'module-settings',
        },
      ],
    });
  }
  return secoes;
}

export const manutencao = defineModule({
  slug: 'manutencao',
  menu: menuDaManutencao,
  rotas: rotasDaManutencao,
  rotasPublicas: rotasPublicasDaManutencao,
  jobs: [tarefaManutencaoRotina],
  enderecosAntigos: enderecosAntigosDaManutencao,
});
