/**
 * Menus laterais que o shell monta na própria tela.
 *
 * - Administração (core/controllers/admin.php, admin_sidebar): o app novo só
 *   tem, por ora, "Layouts de documentos" (núcleo, compartilhado por
 *   Intranet e Documentos). Os demais itens continuam no PHP e apontam para
 *   lá, com os mesmos critérios: "Visão geral" para todos, o resto só para o
 *   admin global. A seção "Configuração dos módulos" (AdminPanel::modulesFor)
 *   depende de dados que o /me não traz e fica no PHP, na Visão geral.
 * - Item ativo: a chave que cada página do PHP passa ao layout ('documents'
 *   no editor de um documento existente e no histórico; 'editor' só em
 *   "Novo documento"; 'layouts' em todo o cadastro de layouts).
 */
import type { MeResposta } from '@unificar/shared';
import { podeLayouts } from './permissoes';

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
  return secoes;
}

/** A chave do item ativo do menu lateral para o caminho atual (null = pelo caminho do link). */
export function chaveAtiva(caminho: string): string | null {
  if (/^\/intranet\/editor\/?$/.test(caminho)) return 'editor';
  if (/^\/intranet\/(documentos|editor)(\/|$)/.test(caminho)) return 'documents';
  if (/^\/admin\/layouts(\/|$)/.test(caminho)) return 'layouts';
  return null;
}
