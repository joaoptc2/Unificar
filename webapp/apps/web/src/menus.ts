/**
 * Menus laterais que o shell monta na própria tela.
 *
 * - Administração (core/controllers/admin.php, admin_sidebar;
 *   docs/porte-administracao.md AD27): a seção "Administração" com a Visão
 *   geral (todos que entram na Administração) e, só para o admin global e
 *   nesta ordem, Usuários, Grupos de permissões, Módulos, Configurações,
 *   Aparência (docs/porte-aparencia.md AP32), Atualizações de banco, Backup,
 *   E-mail, Assistente (IA) (etapa 8, entre E-mail e Auditoria, como no
 *   admin.php) e Auditoria; o Checkup fica no item de Atualizações de banco
 *   (chave 'migrations', como o PHP).
 *   Depois, "Padronização" (Layouts de documentos, do núcleo) e
 *   "Configuração dos módulos" com os painéis que a pessoa alcança e que já
 *   têm tela no app (paginas/admin/paineis.tsx).
 * - Item ativo: a chave que cada página do PHP passa ao layout ('documents'
 *   no editor de um documento existente e no histórico; 'editor' só em
 *   "Novo documento"; 'layouts' em todo o cadastro de layouts).
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { MeResposta } from '@unificar/shared';
import { paineisNaTela } from './paginas/admin/paineis';
import { podeLayouts } from './permissoes';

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

/** Os itens do admin global na seção "Administração", na ordem do admin_sidebar. */
const ITENS_DO_ADMIN: readonly ItemLateral[] = [
  { rotulo: 'Usuários', rota: '/admin/usuarios', icone: 'bi-people', chave: 'users' },
  { rotulo: 'Grupos de permissões', rota: '/admin/grupos', icone: 'bi-diagram-3', chave: 'groups' },
  { rotulo: 'Módulos', rota: '/admin/modulos', icone: 'bi-grid', chave: 'modules' },
  { rotulo: 'Configurações', rota: '/admin/configuracoes', icone: 'bi-sliders', chave: 'settings' },
  // Na posição do PHP (admin.php:69): depois de Configurações, antes de Atualizações de banco.
  { rotulo: 'Aparência', rota: '/admin/aparencia', icone: 'bi-palette', chave: 'appearance' },
  {
    rotulo: 'Atualizações de banco',
    rota: '/admin/atualizacoes',
    icone: 'bi-database-up',
    chave: 'migrations',
  },
  { rotulo: 'Backup', rota: '/admin/backup', icone: 'bi-hdd-stack', chave: 'backup' },
  { rotulo: 'E-mail', rota: '/admin/email', icone: 'bi-envelope-at', chave: 'mail' },
  // Meu espaço e Assistente (etapa 8): início — docs/porte-meu-espaco.md MS133.
  { rotulo: 'Assistente (IA)', rota: '/admin/assistente', icone: 'bi-stars', chave: 'assistente' },
  // Meu espaço e Assistente (etapa 8): fim
  { rotulo: 'Auditoria', rota: '/admin/auditoria', icone: 'bi-journal-text', chave: 'audit' },
];

export function menuDaAdministracao(me: MeResposta): SecaoLateral[] {
  // Sem acesso à Administração (a recusa da tela já diz por quê): sem menu.
  if (!podeAdministrar(me)) return [];
  const nucleo: ItemLateral[] = [
    { rotulo: 'Visão geral', rota: '/admin', icone: 'bi-speedometer2', chave: 'index' },
  ];
  if (me.usuario.admin) nucleo.push(...ITENS_DO_ADMIN);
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
  // "Configuração dos módulos" (AdminPanel::modulesFor): os painéis alcançáveis com tela no app.
  const paineis = paineisNaTela(me);
  if (paineis.length > 0) {
    secoes.push({
      titulo: 'Configuração dos módulos',
      itens: paineis.map((p) => ({
        rotulo: p.rotulo,
        rota: `/admin/${p.slug}`,
        icone: p.icone,
        chave: `mod-${p.slug}`,
      })),
    });
  }
  return secoes;
}

/**
 * AdminPanel::canAccess (o link "Administração" do menu do usuário e a Visão
 * geral): admin global, quem gerencia layouts ou quem alcança o painel de
 * algum módulo (dos que já têm tela no app).
 */
export function podeAdministrar(me: MeResposta): boolean {
  return me.usuario.admin || podeLayouts(me, 'view') || paineisNaTela(me).length > 0;
}

/** Caminhos da Administração do núcleo e a chave do item ativo (o 'active' de cada admin_render). */
const CHAVES_DA_ADMINISTRACAO: readonly [RegExp, string][] = [
  [/^\/admin\/?$/, 'index'],
  [/^\/admin\/auditoria(\/|$)/, 'audit'],
  [/^\/admin\/usuarios(\/|$)/, 'users'],
  [/^\/admin\/grupos(\/|$)/, 'groups'],
  [/^\/admin\/modulos(\/|$)/, 'modules'],
  [/^\/admin\/configuracoes(\/|$)/, 'settings'],
  // A Aparência e a galeria de superfícies marcam o mesmo item (admin.php:1529).
  [/^\/admin\/aparencia(\/|$)/, 'appearance'],
  [/^\/admin\/(atualizacoes|checkup)(\/|$)/, 'migrations'],
  [/^\/admin\/backup(\/|$)/, 'backup'],
  [/^\/admin\/email(\/|$)/, 'mail'],
  // Meu espaço e Assistente (etapa 8): início
  [/^\/admin\/assistente(\/|$)/, 'assistente'],
  // Meu espaço e Assistente (etapa 8): fim
  [/^\/admin\/layouts(\/|$)/, 'layouts'],
];

/** A chave do item ativo do menu lateral para o caminho atual (null = pelo caminho do link). */
export function chaveAtiva(caminho: string): string | null {
  for (const [padrao, chave] of CHAVES_DA_ADMINISTRACAO) if (padrao.test(caminho)) return chave;
  // O painel de um módulo ('mod-' + slug, como o PHP).
  const painel = /^\/admin\/([a-z0-9_-]+)(\/|$)/.exec(caminho);
  if (painel) return `mod-${painel[1]}`;
  // Meu espaço e Assistente (etapa 8): início — o 'active' de cada página
  // (hoje, agenda, tarefas, notas, solicitacoes, formularios, email,
  // assistente); preencher um formulário de outra pessoa marca "Formulários".
  const meu = /^\/meu(?:\/([a-z]+))?(\/|$)/.exec(caminho);
  if (meu) {
    const pagina = meu[1] ?? 'hoje';
    return [
      'hoje',
      'agenda',
      'tarefas',
      'notas',
      'solicitacoes',
      'formularios',
      'email',
      'assistente',
    ].includes(pagina)
      ? pagina
      : '';
  }
  // Meu espaço e Assistente (etapa 8): fim
  if (/^\/intranet\/editor\/?$/.test(caminho)) return 'editor';
  if (/^\/intranet\/(documentos|editor)(\/|$)/.test(caminho)) return 'documents';
  // Manutenção (o $currentPage de cada página do PHP, MA6): a busca por código
  // tem item próprio; lista, histórico, edição e etiquetas marcam
  // "Equipamentos"; a busca global não marca nada.
  if (/^\/manutencao\/equipamentos\/buscar\/?$/.test(caminho)) return 'equipment-lookup';
  if (/^\/manutencao\/equipamentos(\/|$)/.test(caminho)) return 'equipment';
  if (/^\/manutencao\/os(\/|$)/.test(caminho)) return 'service-orders';
  if (/^\/manutencao\/locais-qr(\/|$)/.test(caminho)) return 'qr-locations';
  if (/^\/manutencao\/notificacoes(\/|$)/.test(caminho)) return 'notifications';
  // Parte (b): cada tela marca o seu item (o $currentPage das páginas do PHP);
  // a peça marca "Estoque", os checklists e o registro marcam "Limpeza".
  const PARTE_B: [RegExp, string][] = [
    [/^\/manutencao\/painel(\/|$)/, 'dashboard'],
    [/^\/manutencao\/calendario(\/|$)/, 'calendar'],
    [/^\/manutencao\/estoque(\/|$)/, 'stock'],
    [/^\/manutencao\/preventivas(\/|$)/, 'maintenance'],
    [/^\/manutencao\/calibracao(\/|$)/, 'calibration'],
    [/^\/manutencao\/limpeza(\/|$)/, 'cleaning'],
    [/^\/manutencao\/inspecoes(\/|$)/, 'inspections'],
    [/^\/manutencao\/tecnicos(\/|$)/, 'technicians'],
    [/^\/manutencao\/indicadores(\/|$)/, 'indicators'],
    [/^\/manutencao\/mapa-de-calor(\/|$)/, 'heatmap'],
    [/^\/manutencao\/anvisa(\/|$)/, 'anvisa-report'],
  ];
  for (const [er, chave] of PARTE_B) if (er.test(caminho)) return chave;
  if (/^\/manutencao(\/|$)/.test(caminho)) return '';
  // Busca Fonada da CCIH (o 'active' de cada página do PHP): a ficha e o
  // cadastro marcam "Pacientes"; o Painel só na própria rota (senão o link
  // /enfermagem ficaria ativo em todas as telas do módulo).
  if (/^\/enfermagem\/?$/.test(caminho)) return 'painel';
  if (/^\/enfermagem\/(pacientes|cirurgias)(\/|$)/.test(caminho)) return 'pacientes';
  if (/^\/enfermagem\/relatorio\/?$/.test(caminho)) return 'relatorio';
  if (/^\/enfermagem\/roteiro\/?$/.test(caminho)) return 'roteiro';
  if (/^\/enfermagem\/importar\/?$/.test(caminho)) return 'importar';
  if (/^\/enfermagem\/listas\/?$/.test(caminho)) return 'config';
  if (/^\/enfermagem\//.test(caminho)) return '';
  // Comunicação (View::activeKey do PHP): canais → 'channels', busca →
  // 'search', o resto do módulo → 'chat'.
  if (/^\/chat\/canais(\/|$)/.test(caminho)) return 'channels';
  if (/^\/chat\/busca(\/|$)/.test(caminho)) return 'search';
  if (/^\/chat(\/|$)/.test(caminho)) return 'chat';
  // RH, parte (a) (o $currentPage de cada página do PHP): a ficha, o
  // formulário e os envios de documento e atestado marcam "Funcionários".
  if (/^\/rh\/funcionarios(\/|$)/.test(caminho)) return 'employees';
  if (/^\/rh\/treinamentos(\/|$)/.test(caminho)) return 'trainings';
  // parte (c): início — o 'page' de cada tela do PHP (module.php:380-389); a
  // leitura do comunicado e a resposta da pesquisa pelo portal eram
  // page=my&action=announcement|survey: marcam "Minha Área".
  if (/^\/rh\/(comunicados\/\d+\/ler|pesquisas\/\d+\/responder)\/?$/.test(caminho)) return 'my';
  const PARTE_C: [RegExp, string][] = [
    [/^\/rh\/aniversariantes(\/|$)/, 'birthdays'],
    [/^\/rh\/recrutamento(\/|$)/, 'recruitment'],
    [/^\/rh\/banco-de-talentos(\/|$)/, 'talent_pool'],
    [/^\/rh\/comunicados(\/|$)/, 'announcements'],
    [/^\/rh\/pesquisas(\/|$)/, 'surveys'],
    [/^\/rh\/onboarding(\/|$)/, 'onboarding'],
    [/^\/rh\/denuncias(\/|$)/, 'complaints'],
  ];
  for (const [er, chave] of PARTE_C) if (er.test(caminho)) return chave;
  // parte (c): fim
  // parte (d): início — o 'page' de cada controller do PHP (Dashboard,
  // Solicitações, Brindes com o formulário). A Minha Área no PHP abre no
  // layout do portal, sem menu; no app ela fica no menu e marca o seu item.
  if (/^\/rh\/painel(\/|$)/.test(caminho)) return 'dashboard';
  if (/^\/rh\/minha-area(\/|$)/.test(caminho)) return 'my';
  if (/^\/rh\/solicitacoes(\/|$)/.test(caminho)) return 'requests';
  if (/^\/rh\/brindes(\/|$)/.test(caminho)) return 'rewards';
  // parte (d): fim
  if (/^\/rh(\/|$)/.test(caminho)) return '';
  // Documentos (o menu_key de cada controller do PHP): a lista dos
  // controlados e a dos não controlados; nas telas de um documento, o tipo
  // dele (a tela informa por useChaveDoMenu); notificações não marcam nada.
  // Parte 2 (DI3): o Dashboard na entrada; lista, cadastro, edição,
  // visualização, lançamento, importação e modelos em "Indicadores"; os
  // planos em "Planos de Ação".
  if (/^\/documentos\/?$/.test(caminho)) return 'dashboard';
  if (/^\/documentos\/indicadores(\/|$)/.test(caminho)) return 'indicators';
  if (/^\/documentos\/planos-de-acao(\/|$)/.test(caminho)) return 'indicators-actions';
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
