/**
 * Contas do e2e, criadas pelo preparar.ts direto no banco. Todas com a senha
 * do admin do banco local (o hash é copiado dele). Os perfis seguem os
 * presets do modules/intranet/module.php e casos de borda das permissões.
 */
import { RH, expandir } from '@unificar/shared';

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

/** Os presets do RH (modules/rh/module.php) com os curingas abertos em chaves. */
const presetRh = (nome: 'rh' | 'gestor' | 'visualizador') => expandir('rh', RH.PRESETS_RH[nome].chaves);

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

/** As quatro ações de um recurso da Manutenção ('<recurso>.*' dos presets). */
const tudo = (recurso: string) => ['view', 'create', 'edit', 'delete'].map((a) => `${recurso}.${a}`);
/**
 * Os presets do modules/manutencao/module.php (os curingas abertos em chaves),
 * docs/porte-manutencao.md §7.4: Gestor (o `teste.manutencao` do roteiro),
 * Manutenção, Limpeza e Visualizador.
 */
const MAN = {
  gestor: [
    'dashboard.view',
    ...tudo('equipment'),
    ...tudo('categories'),
    ...tudo('service_orders'),
    ...tudo('stock'),
    ...tudo('maintenance'),
    ...tudo('calibration'),
    ...tudo('cleaning'),
    ...tudo('inspections'),
    ...tudo('technicians'),
    'calendar.view',
    'indicators.view',
    'heatmap.view',
    'anvisa.view',
    ...tudo('qr_locations'),
    'notifications.view',
    'search.view',
    'export.view',
  ],
  tecnico: [
    'service_orders.view',
    'service_orders.create',
    'service_orders.edit',
    'equipment.view',
    'equipment.create',
    'equipment.edit',
    'categories.view',
    'stock.view',
    'stock.create',
    'stock.edit',
    ...['maintenance', 'calibration', 'technicians', 'inspections'].flatMap((r) =>
      ['view', 'create', 'edit'].map((a) => `${r}.${a}`),
    ),
    'dashboard.view',
    'notifications.view',
    'indicators.view',
    'calendar.view',
    'search.view',
    'export.view',
    'anvisa.view',
  ],
  limpeza: [
    ...tudo('cleaning'),
    'dashboard.view',
    'notifications.view',
    'indicators.view',
    'calendar.view',
    'search.view',
    'export.view',
  ],
  visualizador: [
    'dashboard.view',
    'equipment.view',
    'categories.view',
    'service_orders.view',
    'stock.view',
    'maintenance.view',
    'calibration.view',
    'cleaning.view',
    'inspections.view',
    'technicians.view',
    'calendar.view',
    'indicators.view',
    'heatmap.view',
    'anvisa.view',
    'qr_locations.view',
    'notifications.view',
    'search.view',
    'export.view',
  ],
};

/** Presets do modules/planejamento/module.php. */
const PLA_GESTOR = [
  'dashboard.view',
  ...['view', 'create', 'edit', 'delete', 'export'].map((a) => `plans.${a}`),
  ...['view', 'create', 'edit', 'delete', 'cards'].map((a) => `boards.${a}`),
  ...['view', 'create', 'edit', 'delete', 'export'].map((a) => `diagrams.${a}`),
  ...['view', 'create', 'edit', 'delete'].map((a) => `templates.${a}`),
];
const PLA_COLABORADOR = [
  'dashboard.view',
  'plans.view',
  'plans.edit',
  'plans.export',
  'boards.view',
  'boards.create',
  'boards.cards',
  'diagrams.view',
  'diagrams.create',
  'diagrams.edit',
  'diagrams.export',
  'templates.view',
];
const PLA_LEITOR = [
  'dashboard.view',
  'plans.view',
  'plans.export',
  'boards.view',
  'diagrams.view',
  'diagrams.export',
  'templates.view',
];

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
   * Manutenção (docs/porte-manutencao.md §7.4): o Gestor é o `teste.manutencao`
   * do roteiro (MAN-04 a MAN-27); o técnico (preset Manutenção) é quem recebe
   * as OS; a Limpeza não vê equipamentos nem OS (DM9); o Visualizador só lê;
   * o "só QR" tem os locais e as notificações (MAN-24).
   */
  manGestor: {
    usuario: 'e2e_man_gestor',
    nome: 'Gustavo Gestor (e2e)',
    email: 'gustavo.gestor@example.com',
    concessoes: { manutencao: MAN.gestor },
  },
  manTecnico: {
    usuario: 'e2e_man_tecnico',
    nome: 'Tânia Técnica (e2e)',
    email: 'tania.tecnica@example.com',
    concessoes: { manutencao: MAN.tecnico },
  },
  manLimpeza: {
    usuario: 'e2e_man_limpeza',
    nome: 'Lívia Limpeza (e2e)',
    concessoes: { manutencao: MAN.limpeza },
  },
  manVisualizador: {
    usuario: 'e2e_man_visualizador',
    nome: 'Vítor Visualizador (e2e)',
    concessoes: { manutencao: MAN.visualizador },
  },
  manSoQr: {
    usuario: 'e2e_man_so_qr',
    nome: 'Quitéria QR (e2e)',
    concessoes: { manutencao: [...tudo('qr_locations'), 'notifications.view'] },
  },
  /**
   * RH parte (a) (docs/porte-rh.md §15): os presets RH, Gestor (vê CID e
   * atestado, não edita) e Visualizador (só employees.view: o atestado sem o
   * CID, XR4), e quem só cuida dos acessos dos funcionários.
   */
  rhCompleto: {
    usuario: 'e2e_rh_completo',
    nome: 'Renata RH (e2e)',
    email: 'rita.rh@example.com',
    concessoes: { rh: presetRh('rh') },
  },
  rhGestor: {
    usuario: 'e2e_rh_gestor',
    nome: 'Gerson Gestor RH (e2e)',
    concessoes: { rh: presetRh('gestor') },
  },
  rhVisualizador: {
    usuario: 'e2e_rh_visualizador',
    nome: 'Vera Visualizadora (e2e)',
    concessoes: { rh: presetRh('visualizador') },
  },
  rhAcessos: {
    usuario: 'e2e_rh_acessos',
    nome: 'Artur Acessos (e2e)',
    concessoes: { rh: expandir('rh', ['employees.view', 'employee_access.*']) },
  },
  /** Planejamento, preset "Gestor" do modules/planejamento/module.php (as 20 chaves). */
  plaGestor: {
    usuario: 'e2e_pla_gestor',
    nome: 'Gilda Gestora',
    concessoes: { planejamento: PLA_GESTOR },
  },
  /** Planejamento, preset "Colaborador". */
  plaColab: {
    usuario: 'e2e_pla_colab',
    nome: 'Caio Colaborador',
    concessoes: { planejamento: PLA_COLABORADOR },
  },
  /** Outro colaborador: não é membro dos quadros privados dos outros. */
  plaColab2: {
    usuario: 'e2e_pla_colab2',
    nome: 'Cora Colaboradora',
    concessoes: { planejamento: PLA_COLABORADOR },
  },
  /** Planejamento, preset "Leitor". */
  plaLeitor: {
    usuario: 'e2e_pla_leitor',
    nome: 'Lia Leitora',
    concessoes: { planejamento: PLA_LEITOR },
  },
  /**
   * Conta e Administração (docs/porte-administracao.md): quem recupera a
   * senha pelo e-mail, edita o perfil e liga o 2FA — e-mail fictício
   * @example.com, sem a Administração.
   */
  admConta: {
    usuario: 'e2e_adm_conta',
    nome: 'Cora Conta (e2e)',
    email: 'cora.conta@example.com',
    concessoes: { intranet: ['documents.view'] },
  },
  /** A conta que o admin edita pela tela (senha, ativo, permissões individuais). */
  admAlvo: {
    usuario: 'e2e_adm_alvo',
    nome: 'Alice Alvo (e2e)',
    email: 'alice.alvo@example.com',
    concessoes: { intranet: ['documents.view'] },
  },
  /** O membro do grupo que o e2e da Administração cria e exclui. */
  admGrupo: {
    usuario: 'e2e_adm_grupo',
    nome: 'Gil Grupo (e2e)',
    email: 'gil.grupo@example.com',
    concessoes: { intranet: ['documents.view'] },
  },
  /** Nenhuma permissão na Intranet. */
  semAcesso: {
    usuario: 'e2e_sem_acesso',
    nome: 'Saulo Sem Acesso',
    concessoes: { chat: ['chat.view'] },
  },
} satisfies Record<string, Conta>;

export type NomeConta = keyof typeof CONTAS;
