/**
 * Módulo DOCUMENTOS, parte 1 (docs/porte-documentos.md): documentos
 * controlados e não controlados, papel e PDF, fluxo de aprovação, ciência,
 * setor em foco, configuração (setores, usuários do setor, categorias) e
 * notificações.
 *
 * Menu igual ao 'menu' de modules/documentos/module.php (D4) — mesmos
 * critérios, ordem, rótulos, ícones e chaves (o teste diferencial compara
 * com o closure do PHP). Os itens da PARTE 2 (Dashboard, Indicadores, Planos
 * de Ação) continuam no PHP: vão marcados com `externo` e o caminho do
 * index.php, e o registro de módulos os completa com o LEGACY_URL
 * (nucleo/modulos.ts). "Configurações do módulo" é o link que o núcleo do PHP
 * acrescenta no fim do menu quando a pessoa alcança alguma aba do painel
 * (core/src/Layout.php:57-72): admin global, sectors.view ou categories.view.
 */
import type { ChavesDe, ItemMenu, SecaoMenu } from '@unificar/shared';
import { defineModule } from '../../nucleo/modulos';
import { rotasDosDocumentos } from './rotas';

/** Caminho de uma tela da parte 2, no PHP (completado com o LEGACY_URL no /me). */
const noPhp = (url: string) => `index.php?m=documentos&url=${encodeURIComponent(url).replace(/%2F/g, '/')}`;

export function menuDosDocumentos(pode: (chave: ChavesDe<'documentos'>) => boolean): SecaoMenu[] {
  const principal: ItemMenu[] = [];
  if (pode('dashboard.view')) {
    principal.push({
      rotulo: 'Dashboard',
      rota: noPhp('dashboard'),
      icone: 'bi-speedometer2',
      chave: 'dashboard',
      externo: true,
    });
  }
  if (pode('documents.view')) {
    principal.push(
      {
        rotulo: 'Documentos controlados',
        rota: '/documentos/controlados',
        icone: 'bi-folder2-open',
        chave: 'documents',
      },
      {
        rotulo: 'Documentos não controlados',
        rota: '/documentos/nao-controlados',
        icone: 'bi-archive',
        chave: 'documents-uncontrolled',
      },
    );
  }
  if (pode('indicators.view')) {
    principal.push({
      rotulo: 'Indicadores',
      rota: noPhp('indicators'),
      icone: 'bi-graph-up',
      chave: 'indicators',
      externo: true,
    });
  }
  if (pode('actions.view')) {
    principal.push({
      rotulo: 'Planos de Ação',
      rota: noPhp('indicators/actions'),
      icone: 'bi-list-check',
      chave: 'indicators-actions',
      externo: true,
    });
  }

  const secoes: SecaoMenu[] = [];
  if (principal.length > 0) secoes.push({ titulo: 'Principal', itens: principal });
  if (pode('layouts.view')) {
    secoes.push({
      titulo: 'Padronização',
      itens: [
        {
          rotulo: 'Layouts de documentos',
          rota: '/admin/layouts',
          icone: 'bi-layout-text-window-reverse',
          chave: 'layouts',
        },
      ],
    });
  }
  // O admin global tem todas as chaves do catálogo: pode() já o cobre.
  if (pode('sectors.view') || pode('categories.view')) {
    secoes.push({
      titulo: 'Configuração',
      itens: [
        {
          rotulo: 'Configurações do módulo',
          rota: '/admin/documentos',
          icone: 'bi-gear',
          chave: 'module-settings',
        },
      ],
    });
  }
  return secoes;
}

export const documentos = defineModule({
  slug: 'documentos',
  menu: menuDosDocumentos,
  rotas: rotasDosDocumentos,
});
