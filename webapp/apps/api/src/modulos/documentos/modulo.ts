/**
 * Módulo DOCUMENTOS, parte 1 (docs/porte-documentos.md): documentos
 * controlados e não controlados, papel e PDF, fluxo de aprovação, ciência,
 * setor em foco, configuração (setores, usuários do setor, categorias) e
 * notificações.
 *
 * Menu igual ao 'menu' de modules/documentos/module.php (D4) — mesmos
 * critérios, ordem, rótulos, ícones e chaves (o teste diferencial compara
 * com o closure do PHP) —, sem os itens da PARTE 2 (Dashboard, Indicadores,
 * Planos de Ação): o menu mostra só o que existe no app, e eles entram aqui,
 * nas mesmas posições, quando a parte 2 for portada (etapa 2 da migração
 * total, docs/migracao-total.md §5 e §6, item 2). "Configurações do módulo"
 * é o link que o núcleo do PHP acrescenta no fim do menu quando a pessoa
 * alcança alguma aba do painel (core/src/Layout.php:57-72): admin global,
 * sectors.view ou categories.view.
 */
import type { ChavesDe, ItemMenu, SecaoMenu } from '@unificar/shared';
import { defineModule } from '../../nucleo/modulos';
import { enderecosAntigosDosDocumentos } from './enderecosAntigos';
import { rotasDosDocumentos } from './rotas';

export function menuDosDocumentos(pode: (chave: ChavesDe<'documentos'>) => boolean): SecaoMenu[] {
  const principal: ItemMenu[] = [];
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
  enderecosAntigos: enderecosAntigosDosDocumentos,
});
