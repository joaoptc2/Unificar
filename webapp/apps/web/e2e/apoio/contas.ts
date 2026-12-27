/**
 * Contas do e2e, criadas pelo preparar.ts direto no banco. Todas com a senha
 * do admin do banco local (o hash é copiado dele). Os perfis seguem os
 * presets do modules/intranet/module.php e casos de borda das permissões.
 */
import { RH, chavesDoModulo, expandir } from '@unificar/shared';

export const SENHA = 'Admin@12345';

interface Conta {
  usuario: string;
  nome: string;
  /** módulo → chaves concedidas ao usuário (permission_grants, allowed = 1). */
  concessoes: Record<string, string[]>;
  // Meu espaço e Assistente (etapa 8): início
  /**
   * módulo → chaves NEGADAS ao usuário (permission_grants, allowed = 0): o
   * Meu espaço é de todos ('todos', MS2), então tirar uma página é negar.
   */
  negacoes?: Record<string, string[]>;
  // Meu espaço e Assistente (etapa 8): fim
  /** Setores de Documentos em que a pessoa está incluída (doc_user_sectors), pelo nome. */
  setoresDoc?: string[];
  /** Troca obrigatória de senha no primeiro acesso (force_password_change = 1). */
  trocarSenha?: boolean;
  /** E-mail fictício (sem ele, `<usuario>@e2e.invalid`). */
  email?: string;
}

/** Os presets do RH (modules/rh/module.php) com os curingas abertos em chaves. */
const presetRh = (nome: 'rh' | 'gestor' | 'visualizador' | 'funcionario') =>
  expandir('rh', RH.PRESETS_RH[nome].chaves);

/** As chaves de um recurso inteiro de Documentos ('documents.*' do preset). */
const DOC = {
  documents: ['view', 'create', 'edit', 'delete', 'approve', 'acknowledge', 'export'].map(
    (a) => `documents.${a}`,
  ),
  sectors: ['view', 'create', 'edit', 'delete', 'assign', 'view_all'].map((a) => `sectors.${a}`),
  categories: ['view', 'create', 'edit', 'delete'].map((a) => `categories.${a}`),
  layouts: ['view', 'create', 'edit', 'delete'].map((a) => `layouts.${a}`),
};
/** As chaves da Comunicação (modules/chat/module.php: presets "member" e "admin"). */
const CHAT = {
  membro: [
    'chat.view',
    'chat.create',
    'chat.edit',
    'chat.delete',
    'channels.view',
    'channels.create',
    'search.view',
  ],
  todas: [
    'chat.view',
    'chat.create',
    'chat.edit',
    'chat.delete',
    'chat.moderate',
    'settings.view',
    'settings.edit',
    'channels.view',
    'channels.create',
    'channels.edit',
    'channels.delete',
    'search.view',
    'categories.view',
    'categories.create',
    'categories.edit',
    'categories.delete',
    'emojis.view',
    'emojis.create',
    'emojis.delete',
  ],
};
/** Leitura e ciência (o grupo "Colaboradores" do ambiente de testes). */
const LEITURA_DOC = ['dashboard.view', 'documents.view', 'documents.acknowledge'];
/** Indicadores e planos de ação (parte 2, docs/porte-documentos-parte2.md, DI1). */
const IND = ['view', 'create', 'edit', 'delete', 'record', 'import', 'export'].map((a) => `indicators.${a}`);
const ACOES = ['view', 'create', 'edit', 'delete'].map((a) => `actions.${a}`);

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
  /** RH parte (b), caso RH-45: só vê as escalas e a agenda (o menu mostra só essas duas). */
  rhEscalas: {
    usuario: 'e2e_rh_escalas',
    nome: 'Estela Escalas (e2e)',
    concessoes: { rh: expandir('rh', ['shifts.view', 'schedules.view']) },
  },
  // parte (d): início — RH parte (d) (docs/porte-rh-parte-d.md §15): a funcionária com
  // vínculo (preset "Funcionário": Minha Área, solicitações e brindes do portal; o
  // apoio/rhParteD.ts liga a conta à ficha) e quem tem a Minha Área sem vínculo (com o
  // Dashboard, para o link "Ir para o Dashboard" do aviso, sem laço).
  rhFuncionaria: {
    usuario: 'e2e_rh_funcionaria',
    nome: 'Helena Portal (e2e)',
    email: 'helena.portal@example.com',
    concessoes: { rh: presetRh('funcionario') },
  },
  rhSemVinculo: {
    usuario: 'e2e_rh_sem_vinculo',
    nome: 'Sílvio Sem Vínculo (e2e)',
    concessoes: { rh: [...presetRh('funcionario'), 'dashboard.view'] },
  },
  // parte (d): fim
  // parte (c): início — a entrada /rh (DR304) de quem só tem chaves da parte (c), sem o
  // Dashboard e sem a Minha Área: o 1.º item do menu é Aniversariantes (docs/porte-rh-parte-d.md
  // §12.2).
  rhSoParteC: {
    usuario: 'e2e_rh_so_parte_c',
    nome: 'Conta só da parte c (e2e)',
    concessoes: { rh: expandir('rh', ['birthdays.view', 'announcements.view']) },
  },
  // O preset "RH" (que deixa as denúncias de fora de propósito) mais complaints.view: o
  // Dashboard com o alerta "Denúncias em aberto" ao lado das vacinas (col-md-8), medido nos
  // três temas pelo aparencia-rh-parte-d (junção da etapa 6d).
  rhPainelComissao: {
    usuario: 'e2e_rh_painel_comissao',
    nome: 'Conta do painel com a comissão (e2e)',
    concessoes: { rh: [...presetRh('rh'), 'complaints.view'] },
  },
  // parte (c): fim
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
  /**
   * Busca Fonada da CCIH (docs/porte-enfermagem.md §7.4): os presets do
   * modules/enfermagem/module.php (o "ccih.*" em chaves explícitas) e os
   * casos de uma chave só. Dado de saúde: nenhuma chave é de todos.
   */
  enfCcih: {
    usuario: 'e2e_enf_ccih',
    nome: 'Cida CCIH (e2e)',
    concessoes: {
      enfermagem: ['ccih.view', 'ccih.manage', 'ccih.classify', 'ccih.import', 'ccih.export', 'ccih.config'],
    },
  },
  /** Preset "operador": liga e registra, não classifica, não importa nem mexe nas listas. */
  enfOperador: {
    usuario: 'e2e_enf_operador',
    nome: 'Olga Operadora (e2e)',
    concessoes: { enfermagem: ['ccih.view', 'ccih.manage', 'ccih.export'] },
  },
  /** Preset "visualizador": vê e imprime o relatório, sem mexer nos dados. */
  enfVisualizador: {
    usuario: 'e2e_enf_visualizador',
    nome: 'Vitor Visualizador (e2e)',
    concessoes: { enfermagem: ['ccih.view', 'ccih.export'] },
  },
  /** Só ccih.view: o relatório sem o botão "Imprimir". */
  enfSoVer: {
    usuario: 'e2e_enf_so_ver',
    nome: 'Vânia Só Vê (e2e)',
    concessoes: { enfermagem: ['ccih.view'] },
  },
  /** Só ccih.import: o menu com "Importar" e nada mais. */
  enfImportador: {
    usuario: 'e2e_enf_importador',
    nome: 'Iago Importador (e2e)',
    concessoes: { enfermagem: ['ccih.import'] },
  },
  /** Só ccih.config: as Listas. */
  enfListas: {
    usuario: 'e2e_enf_listas',
    nome: 'Lis Listas (e2e)',
    concessoes: { enfermagem: ['ccih.config'] },
  },
  /** Só ccih.export: a seção do menu sem itens (EF3) e nenhuma tela. */
  enfSoExport: {
    usuario: 'e2e_enf_so_export',
    nome: 'Ênio Só Exporta (e2e)',
    concessoes: { enfermagem: ['ccih.export'] },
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
  /**
   * Comunicação (docs/porte-chat.md, §13): o preset "Membro" do
   * modules/chat/module.php, duas pessoas para conversar entre si. Nomes sem
   * parênteses: o token da menção (o nome com pontos) não os aceita.
   */
  chatAna: {
    usuario: 'e2e_chat_ana',
    nome: 'Ana Conversa',
    concessoes: { chat: CHAT.membro },
  },
  chatBia: {
    usuario: 'e2e_chat_bia',
    nome: 'Bia Conversa',
    concessoes: { chat: CHAT.membro },
  },
  /** Todas as chaves do chat (o preset "Administrador": modera, configura). */
  chatMod: {
    usuario: 'e2e_chat_mod',
    nome: 'Moa Moderadora',
    concessoes: { chat: CHAT.todas },
  },
  /** Só lê: chat.view (sem enviar, sem explorar canais, sem buscar). */
  chatLeitor: {
    usuario: 'e2e_chat_leitor',
    nome: 'Leo Leitor',
    concessoes: { chat: ['chat.view'] },
  },
  /** Só consulta a configuração (as três abas, sem criar nem editar). */
  chatConsulta: {
    usuario: 'e2e_chat_consulta',
    nome: 'Cora Consulta',
    concessoes: { chat: ['categories.view', 'emojis.view', 'settings.view'] },
  },
  /** Nenhuma permissão na Intranet. */
  semAcesso: {
    usuario: 'e2e_sem_acesso',
    nome: 'Saulo Sem Acesso',
    concessoes: { chat: ['chat.view'] },
  },
  /**
   * Nenhuma permissão em módulo nenhum: o Início vazio (AP28). A semAcesso tem
   * chat.view desde o piloto e, com as telas da Comunicação, vê o chat.
   */
  semModulo: {
    usuario: 'e2e_sem_modulo',
    nome: 'Sílvio Sem Módulo',
    concessoes: {},
    // Meu espaço (etapa 8): é de todos; sem nenhum módulo = tudo dele negado.
    negacoes: { meu: chavesDoModulo('meu') },
  },
  // Meu espaço e Assistente (etapa 8): início — e2e/meu-*.spec.ts.
  /** Tudo do Meu espaço (o padrão de todos, sem concessão nenhuma). */
  meuAna: {
    usuario: 'e2e_meu_ana',
    nome: 'Ana Meu Espaço (e2e)',
    concessoes: {},
    email: 'e2e_meu_ana@example.com',
  },
  /** A outra ponta das solicitações e dos formulários. */
  meuBia: {
    usuario: 'e2e_meu_bia',
    nome: 'Bia Meu Espaço (e2e)',
    concessoes: {},
    email: 'e2e_meu_bia@example.com',
  },
  /** Só olha: as chaves de gravar, a caixa de e-mail e o Assistente negados. */
  meuRestrita: {
    usuario: 'e2e_meu_restrita',
    nome: 'Rosa Restrita (e2e)',
    concessoes: {},
    negacoes: {
      meu: [
        'agenda.manage',
        'notas.manage',
        'tarefas.manage',
        'solicitacoes.enviar',
        'solicitacoes.responder',
        'formularios.manage',
        'email.view',
        'email.manage',
        'email.enviar',
        'assistente.usar',
      ],
    },
  },
  // Meu espaço e Assistente (etapa 8): fim
} satisfies Record<string, Conta>;

export type NomeConta = keyof typeof CONTAS;
