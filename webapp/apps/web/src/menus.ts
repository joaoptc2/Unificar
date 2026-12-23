/**
 * Menus laterais que o shell monta na própria tela.
 *
 * - Administração (core/controllers/admin.php, admin_sidebar): só as telas
 *   que já existem no app (docs/migracao-total.md, §6, item 2), com os
 *   critérios do PHP — a seção "Administração" com a Visão geral (todos que
 *   entram na Administração) e a Auditoria (só o admin global;
 *   docs/porte-nucleo.md NC36); "Layouts de documentos" (núcleo,
 *   compartilhado por Intranet e Documentos); e, da seção "Configuração dos
 *   módulos" (AdminPanel::modulesFor), o painel de Documentos. Os outros
 *   itens do admin global (usuários, grupos, módulos, configurações,
 *   aparência, migrações, backup, e-mail, assistente) entram na mesma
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
  // "Configuração dos módulos" (AdminPanel::modulesFor): os painéis dos
  // módulos já portados que a pessoa alcança; o de cada outro módulo entra
  // com o porte dele.
  const modulos: ItemLateral[] = paineisDosModulos(me).map(({ rotulo, rota, icone, chave }) => ({
    rotulo,
    rota,
    icone,
    chave,
  }));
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
    me.usuario.admin || podeLayouts(me, 'view') || podeConfigurarDocumentos(me) || podeConfigurarChat(me)
  );
}

/**
 * AdminPanel::tabsFor('chat') não vazio: categories.view, emojis.view ou
 * settings.view (modules/chat/module.php, 'admin'), com o módulo ativo.
 */
export function podeConfigurarChat(me: MeResposta): boolean {
  if (me.modulosDesativados.includes('chat')) return false;
  const pode = podeNo(me, 'chat');
  return pode('categories.view') || pode('emojis.view') || pode('settings.view');
}

export interface PainelDeModulo extends ItemLateral {
  slug: string;
  /** As abas que a pessoa alcança (o subtítulo do cartão na Visão geral). */
  abas: string[];
}

/**
 * Os painéis de módulo que a pessoa alcança, na ordem do catálogo
 * (Modules::all, a mesma do /me): hoje Comunicação e Documentos.
 */
export function paineisDosModulos(me: MeResposta): PainelDeModulo[] {
  const lista: PainelDeModulo[] = [];
  if (podeConfigurarChat(me)) {
    lista.push({
      slug: 'chat',
      rotulo: 'Comunicação',
      rota: '/admin/chat',
      icone: 'bi-chat-dots',
      chave: 'mod-chat',
      abas: abasDoPainelDoChat(me),
    });
  }
  if (podeConfigurarDocumentos(me)) {
    lista.push({
      slug: 'documentos',
      rotulo: 'Documentos',
      rota: '/admin/documentos',
      icone: 'bi-file-earmark-text',
      chave: 'mod-documentos',
      abas: abasDoPainelDeDocumentos(me),
    });
  }
  const ordem = (slug: string) => {
    const i = me.modulos.findIndex((m) => m.slug === slug);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return lista.sort((a, b) => ordem(a.slug) - ordem(b.slug));
}

/** As abas do painel da Comunicação que a pessoa alcança (o subtítulo do cartão na Visão geral). */
export function abasDoPainelDoChat(me: MeResposta): string[] {
  if (me.modulosDesativados.includes('chat')) return [];
  const pode = podeNo(me, 'chat');
  const abas: string[] = [];
  if (pode('categories.view')) abas.push('Categorias de canais');
  if (pode('emojis.view')) abas.push('Emojis personalizados');
  if (pode('settings.view')) abas.push('Mensagens');
  return abas;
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

/** A chave do item ativo do menu lateral para o caminho atual (null = pelo caminho do link). */
export function chaveAtiva(caminho: string): string | null {
  if (/^\/admin\/?$/.test(caminho)) return 'index';
  if (/^\/admin\/auditoria(\/|$)/.test(caminho)) return 'audit';
  if (/^\/intranet\/editor\/?$/.test(caminho)) return 'editor';
  if (/^\/intranet\/(documentos|editor)(\/|$)/.test(caminho)) return 'documents';
  if (/^\/admin\/layouts(\/|$)/.test(caminho)) return 'layouts';
  if (/^\/admin\/documentos(\/|$)/.test(caminho)) return 'mod-documentos';
  if (/^\/admin\/chat(\/|$)/.test(caminho)) return 'mod-chat';
  // Comunicação (View::activeKey do PHP): canais → 'channels', busca →
  // 'search', o resto do módulo → 'chat'.
  if (/^\/chat\/canais(\/|$)/.test(caminho)) return 'channels';
  if (/^\/chat\/busca(\/|$)/.test(caminho)) return 'search';
  if (/^\/chat(\/|$)/.test(caminho)) return 'chat';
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
