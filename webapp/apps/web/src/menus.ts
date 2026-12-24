/**
 * Menus laterais que o shell monta na própria tela.
 *
 * - Administração (core/controllers/admin.php, admin_sidebar): só as telas
 *   que já existem no app (docs/migracao-total.md, §6, item 2), com os
 *   critérios do PHP — a seção "Administração" com a Visão geral (todos que
 *   entram na Administração), a Aparência (só o admin global;
 *   docs/porte-aparencia.md AP32) e a Auditoria (só o admin global;
 *   docs/porte-nucleo.md NC36); "Layouts de documentos" (núcleo,
 *   compartilhado por Intranet e Documentos); e, da seção "Configuração dos
 *   módulos" (AdminPanel::modulesFor), o painel de Documentos. Os outros
 *   itens do admin global (usuários, grupos, módulos, configurações,
 *   migrações, backup, e-mail, assistente) entram na mesma
 *   posição quando cada tela for portada (etapa 3).
 * - Item ativo: a chave que cada página do PHP passa ao layout ('documents'
 *   no editor de um documento existente e no histórico; 'editor' só em
 *   "Novo documento"; 'layouts' em todo o cadastro de layouts).
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { MeResposta } from '@unificar/shared';
import { podeLayouts, podeNo } from './permissoes';

export interface ItemLateral {
  rotulo: string;
  /** Rota do app (relativa ao BASE_PATH). */
  rota: string;
  icone: string;
  chave: string;
}

export interface SecaoLateral {
  titulo: string;
  itens: ItemLateral[];
}

export function menuDaAdministracao(me: MeResposta): SecaoLateral[] {
  // Sem acesso à Administração (a recusa da tela já diz por quê): sem menu.
  if (!podeAdministrar(me)) return [];
  const nucleo: ItemLateral[] = [
    { rotulo: 'Visão geral', rota: '/admin', icone: 'bi-speedometer2', chave: 'index' },
  ];
  if (me.usuario.admin) {
    // Na posição do PHP (admin.php:69): depois de Configurações, antes de Atualizações de banco.
    nucleo.push({ rotulo: 'Aparência', rota: '/admin/aparencia', icone: 'bi-palette', chave: 'appearance' });
    nucleo.push({ rotulo: 'Auditoria', rota: '/admin/auditoria', icone: 'bi-journal-text', chave: 'audit' });
  }
  const secoes: SecaoLateral[] = [{ titulo: 'Administração', itens: nucleo }];
  if (podeLayouts(me, 'view')) {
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
  // "Configuração dos módulos" (AdminPanel::modulesFor): os painéis de
  // Documentos e da Manutenção, na ordem do catálogo; o de cada outro módulo
  // entra com o porte dele.
  const modulos: ItemLateral[] = [];
  if (podeConfigurarDocumentos(me)) {
    modulos.push({
      rotulo: 'Documentos',
      rota: '/admin/documentos',
      icone: 'bi-file-earmark-text',
      chave: 'mod-documentos',
    });
  }
  if (podeConfigurarManutencao(me)) {
    modulos.push({
      rotulo: 'Manutenção',
      rota: '/admin/manutencao',
      icone: 'bi-tools',
      chave: 'mod-manutencao',
    });
  }
  if (modulos.length > 0) secoes.push({ titulo: 'Configuração dos módulos', itens: modulos });
  return secoes;
}

/**
 * AdminPanel::canAccess (o link "Administração" do menu do usuário e a Visão
 * geral): admin global, quem gerencia layouts ou quem alcança o painel de
 * algum módulo.
 */
export function podeAdministrar(me: MeResposta): boolean {
  return (
    me.usuario.admin ||
    podeLayouts(me, 'view') ||
    podeConfigurarDocumentos(me) ||
    podeConfigurarManutencao(me)
  );
}

/**
 * As abas do painel de Documentos que a pessoa alcança (AdminPanel::tabsFor:
 * todas para o admin global; a escondida "Usuários do setor" conta, como no
 * PHP) — o subtítulo do cartão do módulo na Visão geral.
 */
export function abasDoPainelDeDocumentos(me: MeResposta): string[] {
  if (me.modulosDesativados.includes('documentos')) return [];
  const pode = podeNo(me, 'documentos');
  const abas: string[] = [];
  if (pode('sectors.view')) abas.push('Setores');
  if (pode('categories.view')) abas.push('Categorias');
  if (pode('sectors.view')) abas.push('Usuários do setor');
  return abas;
}

/**
 * AdminPanel::tabsFor('documentos') não vazio: alguma aba do painel do módulo
 * (sectors.view ou categories.view; o admin global tem todas as chaves) e o
 * módulo ativo.
 */
export function podeConfigurarDocumentos(me: MeResposta): boolean {
  if (me.modulosDesativados.includes('documentos')) return false;
  const pode = podeNo(me, 'documentos');
  return pode('sectors.view') || pode('categories.view');
}

/**
 * AdminPanel::tabsFor('manutencao') não vazio (M/module.php 'admin'; MA22):
 * Setores (sectors.view) ou Categorias de equipamentos (categories.view), e
 * o módulo ativo. O admin global tem todas as chaves no /me.
 */
export function podeConfigurarManutencao(me: MeResposta): boolean {
  if (me.modulosDesativados.includes('manutencao')) return false;
  const pode = podeNo(me, 'manutencao');
  return pode('sectors.view') || pode('categories.view');
}

/** As abas do painel da Manutenção que a pessoa alcança (o subtítulo do cartão na Visão geral). */
export function abasDoPainelDaManutencao(me: MeResposta): string[] {
  if (me.modulosDesativados.includes('manutencao')) return [];
  const pode = podeNo(me, 'manutencao');
  const abas: string[] = [];
  if (pode('sectors.view')) abas.push('Setores');
  if (pode('categories.view')) abas.push('Categorias de equipamentos');
  return abas;
}

/** A chave do item ativo do menu lateral para o caminho atual (null = pelo caminho do link). */
export function chaveAtiva(caminho: string): string | null {
  if (/^\/admin\/?$/.test(caminho)) return 'index';
  if (/^\/admin\/auditoria(\/|$)/.test(caminho)) return 'audit';
  // A Aparência e a galeria de superfícies marcam o mesmo item (admin.php:1529).
  if (/^\/admin\/aparencia(\/|$)/.test(caminho)) return 'appearance';
  if (/^\/intranet\/editor\/?$/.test(caminho)) return 'editor';
  if (/^\/intranet\/(documentos|editor)(\/|$)/.test(caminho)) return 'documents';
  if (/^\/admin\/layouts(\/|$)/.test(caminho)) return 'layouts';
  if (/^\/admin\/documentos(\/|$)/.test(caminho)) return 'mod-documentos';
  if (/^\/admin\/manutencao(\/|$)/.test(caminho)) return 'mod-manutencao';
  // Manutenção (o $currentPage de cada página do PHP, MA6): a busca por código
  // tem item próprio; lista, histórico, edição e etiquetas marcam
  // "Equipamentos"; a busca global não marca nada.
  if (/^\/manutencao\/equipamentos\/buscar\/?$/.test(caminho)) return 'equipment-lookup';
  if (/^\/manutencao\/equipamentos(\/|$)/.test(caminho)) return 'equipment';
  if (/^\/manutencao\/os(\/|$)/.test(caminho)) return 'service-orders';
  if (/^\/manutencao\/locais-qr(\/|$)/.test(caminho)) return 'qr-locations';
  if (/^\/manutencao\/notificacoes(\/|$)/.test(caminho)) return 'notifications';
  if (/^\/manutencao(\/|$)/.test(caminho)) return '';
  // Documentos (o menu_key de cada controller do PHP): a lista dos
  // controlados e a dos não controlados; nas telas de um documento, o tipo
  // dele (a tela informa por useChaveDoMenu); notificações não marcam nada.
  if (/^\/documentos\/nao-controlados\/?$/.test(caminho)) return 'documents-uncontrolled';
  // Planejamento (o 'active' de cada página do PHP: dashboard, plans, boards, diagrams, templates).
  if (/^\/planejamento\/?$/.test(caminho)) return 'dashboard';
  if (/^\/planejamento\/planos(\/|$)/.test(caminho)) return 'plans';
  if (/^\/planejamento\/quadros(\/|$)/.test(caminho)) return 'boards';
  if (/^\/planejamento\/diagramas(\/|$)/.test(caminho)) return 'diagrams';
  if (/^\/planejamento\/modelos(\/|$)/.test(caminho)) return 'templates';
  if (/^\/documentos(\/|$)/.test(caminho)) {
    return /^\/documentos\/notificacoes\/?$/.test(caminho) ? '' : 'documents';
  }
  return null;
}

/**
 * Item ativo pedido pela tela montada (o 'menu_key' que cada controller do
 * PHP passa ao layout): a visualização e o formulário de Documentos marcam
 * "Documentos controlados" ou "não controlados" conforme o documento.
 */
let chaveDaTela: string | null = null;
const ouvintesDaChave = new Set<() => void>();

function publicarChave(chave: string | null): void {
  chaveDaTela = chave;
  for (const o of ouvintesDaChave) o();
}

export function useChaveDoMenu(chave: string | null | undefined): void {
  useEffect(() => {
    if (chave === undefined || chave === null) return;
    publicarChave(chave);
    return () => {
      if (chaveDaTela === chave) publicarChave(null);
    };
  }, [chave]);
}

/** Para o shell redesenhar o menu quando a tela troca a chave. */
export function useChaveDaTela(): string | null {
  return useSyncExternalStore(
    (o) => {
      ouvintesDaChave.add(o);
      return () => ouvintesDaChave.delete(o);
    },
    () => chaveDaTela,
  );
}
