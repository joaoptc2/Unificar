/**
 * Contas do e2e, criadas pelo preparar.ts direto no banco. Todas com a senha
 * do admin do banco local (o hash é copiado dele). Os perfis seguem os
 * presets do modules/intranet/module.php e casos de borda das permissões.
 */
export const SENHA = 'Admin@12345';

interface Conta {
  usuario: string;
  nome: string;
  /** módulo → chaves concedidas ao usuário (permission_grants, allowed = 1). */
  concessoes: Record<string, string[]>;
  /** Setores de Documentos em que a pessoa está incluída (doc_user_sectors), pelo nome. */
  setoresDoc?: string[];
  /** Troca obrigatória de senha no primeiro acesso (force_password_change = 1). */
  trocarSenha?: boolean;
  /** E-mail fictício (sem ele, `<usuario>@e2e.invalid`). */
  email?: string;
}

/** As chaves de um recurso inteiro de Documentos ('documents.*' do preset). */
const DOC = {
  documents: ['view', 'create', 'edit', 'delete', 'approve', 'acknowledge', 'export'].map(
    (a) => `documents.${a}`,
  ),
  sectors: ['view', 'create', 'edit', 'delete', 'assign', 'view_all'].map((a) => `sectors.${a}`),
  categories: ['view', 'create', 'edit', 'delete'].map((a) => `categories.${a}`),
  layouts: ['view', 'create', 'edit', 'delete'].map((a) => `layouts.${a}`),
};
/** Leitura e ciência (o grupo "Colaboradores" do ambiente de testes). */
const LEITURA_DOC = ['dashboard.view', 'documents.view', 'documents.acknowledge'];
/** Indicadores e planos de ação (parte 2, docs/porte-documentos-parte2.md, DI1). */
const IND = ['view', 'create', 'edit', 'delete', 'record', 'import', 'export'].map((a) => `indicators.${a}`);
const ACOES = ['view', 'create', 'edit', 'delete'].map((a) => `actions.${a}`);

export const CONTAS = {
  /** Admin global do banco local: todas as chaves. */
  admin: { usuario: 'admin', nome: 'Administrador', concessoes: {} },
  /** Preset "editor" da Intranet: sem publicar e sem excluir. */
  editor: {
    usuario: 'e2e_editor',
    nome: 'Edna Editora',
    concessoes: {
      intranet: [
        'documents.view',
        'documents.create',
        'documents.edit',
        'documents.export',
        'history.view',
        'history.restore',
        'layouts.view',
      ],
    },
  },
  /** Preset "leitor": vê e exporta, nada mais. */
  leitor: {
    usuario: 'e2e_leitor',
    nome: 'Lauro Leitor',
    concessoes: { intranet: ['documents.view', 'documents.export'] },
  },
  /** Só documents.view: vê a lista e o papel, mas não imprime nem baixa o PDF. */
  visitante: {
    usuario: 'e2e_visitante',
    nome: 'Vera Visitante',
    concessoes: { intranet: ['documents.view'] },
  },
  /** Layouts pela chave do módulo Documentos (o cadastro é do núcleo, R89). */
  layouts: {
    usuario: 'e2e_layouts',
    nome: 'Lia Layouts',
    concessoes: { documentos: ['layouts.view', 'layouts.create', 'layouts.edit'] },
  },
  /**
   * Documentos (docs/porte-documentos.md, §7.6): os perfis do ambiente de
   * testes (scripts/ambiente-testes.php) recriados aqui. Qualidade = preset
   * Gestor + layouts (vê todos os setores por sectors.view_all).
   */
  docQualidade: {
    usuario: 'e2e_doc_qualidade',
    nome: 'Quézia Qualidade (e2e)',
    concessoes: {
      documentos: [
        'dashboard.view',
        ...DOC.documents,
        ...DOC.sectors,
        ...DOC.categories,
        ...DOC.layouts,
        'indicators.view',
        'actions.view',
      ],
    },
    setoresDoc: ['Qualidade'],
  },
  /** Enfermagem: lê e dá ciência nos setores Enfermagem e Geral. */
  docEnfermagem: {
    usuario: 'e2e_doc_enfermagem',
    nome: 'Enzo Enfermagem (e2e)',
    concessoes: { documentos: LEITURA_DOC },
    setoresDoc: ['Enfermagem', 'Geral'],
  },
  /** RH: lê o setor Geral; tem documents.delete para o teste de X2 (remover fora do escopo). */
  docRh: {
    usuario: 'e2e_doc_rh',
    nome: 'Rita RH (e2e)',
    concessoes: { documentos: [...LEITURA_DOC, 'documents.delete'] },
    setoresDoc: ['Geral'],
  },
  /** Funcionário com o acesso padrão (setor Manutenção). */
  docFuncionario: {
    usuario: 'e2e_doc_funcionario',
    nome: 'Bruno Fictício (e2e)',
    concessoes: { documentos: LEITURA_DOC },
    setoresDoc: ['Manutenção', 'Geral'],
  },
  /** Funcionária no primeiro acesso (troca obrigatória antes de tudo). */
  docPrimeiro: {
    usuario: 'e2e_doc_primeiro',
    nome: 'Ana Primeiro Acesso (e2e)',
    concessoes: { documentos: ['documents.view', 'documents.acknowledge'] },
    setoresDoc: ['Enfermagem'],
    trocarSenha: true,
  },
  /** Preset Operador de Documentos: cria e exporta, sem aprovar, editar nem excluir. */
  docOperador: {
    usuario: 'e2e_doc_operador',
    nome: 'Otto Operador (e2e)',
    concessoes: {
      documentos: [
        'dashboard.view',
        'documents.view',
        'documents.create',
        'documents.acknowledge',
        'documents.export',
        'indicators.view',
        'indicators.record',
        'actions.view',
      ],
    },
    setoresDoc: ['Qualidade'],
  },
  /** Só consulta os setores na configuração (sem sectors.assign nem documents.view). */
  docSetores: {
    usuario: 'e2e_doc_setores',
    nome: 'Sara Setores (e2e)',
    concessoes: { documentos: ['sectors.view'] },
  },
  /**
   * Serviços do núcleo (docs/porte-nucleo.md §7.3): quem recebe as
   * notificações do e2e do sino — lê Documentos e não entra na
   * Administração. Entra no setor Enfermagem (para abrir o POP de exemplo) só
   * durante o nucleo-notificacoes.spec.ts, para não mudar as contagens de
   * usuários do setor que os e2e de Documentos conferem.
   */
  nucleoLeitora: {
    usuario: 'e2e_nucleo_leitora',
    nome: 'Nara Notificada (e2e)',
    email: 'nara.notificada@example.com',
    concessoes: { documentos: LEITURA_DOC },
  },
  /** Entra na Administração pelo painel de Documentos, sem ser admin global: não vê a auditoria. */
  nucleoGestor: {
    usuario: 'e2e_nucleo_gestor',
    nome: 'Gil Gestor (e2e)',
    email: 'gil.gestor@example.com',
    concessoes: { documentos: ['sectors.view', 'categories.view'] },
  },
  /** Nenhuma notificação: o sino e a tela geral vazios. */
  nucleoVazio: {
    usuario: 'e2e_nucleo_vazio',
    nome: 'Vânia Vazia (e2e)',
    email: 'vania.vazia@example.com',
    concessoes: { intranet: ['documents.view'] },
  },
  /**
   * Documentos, parte 2 (docs/porte-documentos-parte2.md, §7.5): contas
   * próprias dos e2e de indicadores, para não dividirem estado (sino,
   * auditoria, setor em foco) com as contas da parte 1 quando o e2e roda com
   * dois workers. Gestor: tudo de indicadores e planos, todos os setores.
   */
  indGestor: {
    usuario: 'e2e_ind_gestor',
    nome: 'Inês Indicadores (e2e)',
    email: 'ines.indicadores@example.com',
    concessoes: { documentos: ['dashboard.view', 'documents.view', 'sectors.view_all', ...IND, ...ACOES] },
  },
  /**
   * Só consulta, todos os setores e exportação: a conta dos e2e que só leem
   * (gráficos, setor em foco, celular, teclado) — separada da indGestor, que
   * grava em outro arquivo ao mesmo tempo.
   */
  indAnalista: {
    usuario: 'e2e_ind_analista',
    nome: 'Ana Analista (e2e)',
    email: 'ana.analista@example.com',
    concessoes: {
      documentos: [
        'dashboard.view',
        'documents.view',
        'sectors.view_all',
        'indicators.view',
        'indicators.export',
        'actions.view',
      ],
    },
  },
  /** Escopo só do setor CCIH: lança e cuida dos planos, não remove nem importa. */
  indRestrito: {
    usuario: 'e2e_ind_restrito',
    nome: 'Renan Restrito (e2e)',
    email: 'renan.restrito@example.com',
    concessoes: {
      documentos: [
        'dashboard.view',
        'indicators.view',
        'indicators.create',
        'indicators.edit',
        'indicators.record',
        'actions.view',
        'actions.create',
        'actions.edit',
      ],
    },
    setoresDoc: ['CCIH'],
  },
  /** Só consulta: Dashboard, indicadores e planos (setor CCIH). */
  indLeitor: {
    usuario: 'e2e_ind_leitor',
    nome: 'Lia Leitora (e2e)',
    email: 'lia.leitora@example.com',
    concessoes: { documentos: ['dashboard.view', 'indicators.view', 'actions.view'] },
    setoresDoc: ['CCIH'],
  },
  /** Funcionário com o acesso padrão (DOC-33): o Dashboard sem as telas de indicadores e planos. */
  indFuncionario: {
    usuario: 'e2e_ind_funcionario',
    nome: 'Fábio Funcionário (e2e)',
    email: 'fabio.funcionario@example.com',
    concessoes: { documentos: LEITURA_DOC },
    setoresDoc: ['Manutenção'],
  },
  /** Só indicators.view: sem o Dashboard, a entrada do módulo leva aos indicadores (XI29). */
  indSoIndicadores: {
    usuario: 'e2e_ind_so_indicadores',
    nome: 'Iago Indicadores (e2e)',
    email: 'iago.indicadores@example.com',
    concessoes: { documentos: ['indicators.view'] },
  },
  /** Nenhuma permissão na Intranet. */
  semAcesso: {
    usuario: 'e2e_sem_acesso',
    nome: 'Saulo Sem Acesso',
    concessoes: { chat: ['chat.view'] },
  },
} satisfies Record<string, Conta>;

export type NomeConta = keyof typeof CONTAS;
