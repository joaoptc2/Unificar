/**
 * Módulo INTRANET — o piloto da migração (docs/piloto-intranet.md).
 *
 * Menu igual ao de modules/intranet/module.php (o teste diferencial do menu
 * compara rótulos, ícones, chaves e seções com o closure do PHP para vários
 * conjuntos de permissão); rotas autenticadas em ./rotas.ts (documentos,
 * editor, histórico, visualização, PDF, pré-visualização de layout) e a
 * cópia pública em ./rotasPublicas.ts. O cadastro de layouts é do núcleo
 * (src/rotas/layouts.ts).
 *
 * Diferença de destino, não de conteúdo: no PHP os itens apontam para
 * index.php?m=intranet&page=...; aqui apontam para as rotas do app novo.
 * O item "Layouts de documentos" aponta para a Administração (os layouts são
 * do núcleo), como no PHP.
 */
import type { ChavesDe, SecaoMenu } from '@unificar/shared';
import { defineModule } from '../../nucleo/modulos';
import { enderecosAntigosDaIntranet } from './enderecosAntigos';
import { rotasDaIntranet } from './rotas';
import { rotasPublicasDaIntranet } from './rotasPublicas';

/** O 'menu' do module.php: mesmos critérios de permissão, mesma ordem. */
export function menuDaIntranet(pode: (chave: ChavesDe<'intranet'>) => boolean): SecaoMenu[] {
  const itens = [];
  if (pode('documents.view')) {
    itens.push({ rotulo: 'Documentos', rota: '/intranet/documentos', icone: 'bi-files', chave: 'documents' });
  }
  if (pode('documents.create')) {
    itens.push({
      rotulo: 'Novo documento',
      rota: '/intranet/editor',
      icone: 'bi-file-earmark-plus',
      chave: 'editor',
    });
  }
  const secoes = [{ titulo: 'Intranet', itens }];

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
  return secoes;
}

export const intranet = defineModule({
  slug: 'intranet',
  menu: menuDaIntranet,
  rotas: rotasDaIntranet,
  rotasPublicas: rotasPublicasDaIntranet,
  enderecosAntigos: enderecosAntigosDaIntranet,
});
