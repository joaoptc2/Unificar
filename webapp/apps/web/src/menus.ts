/**
 * Menus laterais que o shell monta na própria tela.
 *
 * - Administração (core/controllers/admin.php, admin_sidebar): o app novo só
 *   tem, por ora, "Layouts de documentos" (núcleo, compartilhado por
 *   Intranet e Documentos). Os demais itens continuam no PHP e apontam para
 *   lá, com os mesmos critérios: "Visão geral" para todos, o resto só para o
 *   admin global. Da seção "Configuração dos módulos" (AdminPanel::modulesFor)
 *   o app novo tem o painel de Documentos (parte 1); os dos outros módulos
 *   dependem do manifesto PHP e continuam na Visão geral do PHP.
 * - Item ativo: a chave que cada página do PHP passa ao layout ('documents'
 *   no editor de um documento existente e no histórico; 'editor' só em
 *   "Novo documento"; 'layouts' em todo o cadastro de layouts).
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { MeResposta } from '@unificar/shared';
import { podeLayouts, podeNo } from './permissoes';

export interface ItemLateral {
  rotulo: string;
  /** Rota do app novo, ou URL absoluta do PHP quando `externo`. */
  rota: string;
  icone: string;
  chave: string;
  externo?: boolean;
}

export interface SecaoLateral {
  titulo: string;
  itens: ItemLateral[];
}

const ITENS_DO_ADMIN_GLOBAL: [string, string, string, string][] = [
  ['Usuários', 'users', 'bi-people', 'users'],
  ['Grupos de permissões', 'groups', 'bi-diagram-3', 'groups'],
  ['Módulos', 'modules', 'bi-grid', 'modules'],
  ['Configurações', 'settings', 'bi-sliders', 'settings'],
  ['Aparência', 'appearance', 'bi-palette', 'appearance'],
  ['Atualizações de banco', 'migrations', 'bi-database-up', 'migrations'],
  ['Backup', 'backup', 'bi-hdd-stack', 'backup'],
  ['E-mail', 'mail', 'bi-envelope-at', 'mail'],
  ['Assistente (IA)', 'assistente', 'bi-stars', 'assistente'],
  ['Auditoria', 'audit', 'bi-journal-text', 'audit'],
];

export function menuDaAdministracao(me: MeResposta): SecaoLateral[] {
  const base = me.legadoUrl.endsWith('/') ? me.legadoUrl : `${me.legadoUrl}/`;
  const admin = `${base}index.php?m=admin`;
  const nucleo: ItemLateral[] = [
    { rotulo: 'Visão geral', rota: admin, icone: 'bi-speedometer2', chave: 'index', externo: true },
  ];
  if (me.usuario.admin) {
    for (const [rotulo, a, icone, chave] of ITENS_DO_ADMIN_GLOBAL) {
      nucleo.push({ rotulo, rota: `${admin}&a=${a}`, icone, chave, externo: true });
    }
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
  // "Configuração dos módulos" (AdminPanel::modulesFor): por ora só o painel
  // de Documentos, que já é do app novo; os dos outros módulos dependem do
  // manifesto PHP e continuam na Visão geral do PHP.
  if (podeConfigurarDocumentos(me)) {
    secoes.push({
      titulo: 'Configuração dos módulos',
      itens: [
        {
          rotulo: 'Documentos',
          rota: '/admin/documentos',
          icone: 'bi-file-earmark-text',
          chave: 'mod-documentos',
        },
      ],
    });
  }
  return secoes;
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

/** A chave do item ativo do menu lateral para o caminho atual (null = pelo caminho do link). */
export function chaveAtiva(caminho: string): string | null {
  if (/^\/intranet\/editor\/?$/.test(caminho)) return 'editor';
  if (/^\/intranet\/(documentos|editor)(\/|$)/.test(caminho)) return 'documents';
  if (/^\/admin\/layouts(\/|$)/.test(caminho)) return 'layouts';
  if (/^\/admin\/documentos(\/|$)/.test(caminho)) return 'mod-documentos';
  // Documentos (o menu_key de cada controller do PHP): a lista dos
  // controlados e a dos não controlados; nas telas de um documento, o tipo
  // dele (a tela informa por useChaveDoMenu); notificações não marcam nada.
  if (/^\/documentos\/nao-controlados\/?$/.test(caminho)) return 'documents-uncontrolled';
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
