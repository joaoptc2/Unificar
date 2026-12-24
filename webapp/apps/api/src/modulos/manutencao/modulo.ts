/**
 * Módulo MANUTENÇÃO, partes (a) e (b) (docs/porte-manutencao.md): base do módulo,
 * equipamentos com o código de 12 dígitos e as etiquetas, ordens de serviço,
 * locais com QR e as páginas públicas, notificações do módulo, busca e a
 * configuração (setores e categorias) na Administração.
 *
 * Menu igual ao 'menu' de modules/manutencao/module.php (MA6, MA265) —
 * mesmos critérios, seções, ordem, rótulos, ícones e chaves —, com os itens
 * das partes (a) e (b): Principal (Dashboard, Equipamentos, Ordens de
 * Serviço, Calendário), Gestão (Estoque, Manutenção, Calibração, Limpeza,
 * Inspeções, Técnicos), Relatórios (Indicadores, Mapa de Calor, ANVISA) e
 * Sistema. "Configurações do módulo" é o link que o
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
  const item = (rotulo: string, rota: string, icone: string, chave: string): ItemMenu => ({
    rotulo,
    rota,
    icone,
    chave,
  });
  const principal: ItemMenu[] = [];
  if (pode('dashboard.view'))
    principal.push(item('Dashboard', '/manutencao/painel', 'bi-speedometer2', 'dashboard'));
  if (pode('equipment.view'))
    principal.push(item('Equipamentos', '/manutencao/equipamentos', 'bi-hdd-rack', 'equipment'));
  if (pode('service_orders.view'))
    principal.push(item('Ordens de Serviço', '/manutencao/os', 'bi-clipboard-check', 'service-orders'));
  if (pode('calendar.view'))
    principal.push(item('Calendário', '/manutencao/calendario', 'bi-calendar3', 'calendar'));
  if (principal.length > 0) secoes.push({ titulo: 'Principal', itens: principal });

  const gestao: ItemMenu[] = [];
  if (pode('stock.view')) gestao.push(item('Estoque', '/manutencao/estoque', 'bi-box-seam', 'stock'));
  if (pode('maintenance.view'))
    gestao.push(item('Manutenção', '/manutencao/preventivas', 'bi-tools', 'maintenance'));
  if (pode('calibration.view'))
    gestao.push(item('Calibração', '/manutencao/calibracao', 'bi-rulers', 'calibration'));
  if (pode('cleaning.view'))
    gestao.push(item('Limpeza', '/manutencao/limpeza', 'bi-droplet-half', 'cleaning'));
  if (pode('inspections.view'))
    gestao.push(item('Inspeções', '/manutencao/inspecoes', 'bi-clipboard2-pulse', 'inspections'));
  if (pode('technicians.view'))
    gestao.push(item('Técnicos', '/manutencao/tecnicos', 'bi-person-badge', 'technicians'));
  if (gestao.length > 0) secoes.push({ titulo: 'Gestão', itens: gestao });

  const relatorios: ItemMenu[] = [];
  if (pode('indicators.view'))
    relatorios.push(item('Indicadores', '/manutencao/indicadores', 'bi-graph-up', 'indicators'));
  if (pode('heatmap.view'))
    relatorios.push(item('Mapa de Calor', '/manutencao/mapa-de-calor', 'bi-fire', 'heatmap'));
  if (pode('anvisa.view'))
    relatorios.push(item('ANVISA', '/manutencao/anvisa', 'bi-shield-check', 'anvisa-report'));
  if (relatorios.length > 0) secoes.push({ titulo: 'Relatórios', itens: relatorios });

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
