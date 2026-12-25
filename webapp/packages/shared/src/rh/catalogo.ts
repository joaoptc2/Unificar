/**
 * Catálogos do RH que não dependem do banco: micropermissões e presets
 * (RHA1; 29 recursos), o mapa rota → permissão mínima do roteador (RHA2), as abas da
 * Administração desta parte (RHA9), os ENUMs das colunas com os rótulos das
 * telas (RHA39) e os limites. Valores copiados do PHP; o arquivo e a linha de
 * origem de cada um estão em docs/porte-rh.md.
 */
import { CATALOGO } from '../permissoes/catalogo';

/**
 * Micropermissões do RH (modules/rh/module.php, 'permissions'): a fonte é o
 * catálogo escrito à mão (permissoes/catalogo.ts); o teste confere que é igual
 * ao exportado do module.php enquanto o PHP existir.
 */
export const PERMISSOES_RH = CATALOGO.rh.permissoes;
/** Presets do RH (module.php, 'presets'): admin, rh, gestor, visualizador, funcionario, comissao. */
export const PRESETS_RH = CATALOGO.rh.presets;

/**
 * Mapa do roteador (modules/rh/index.php:84-119): página → permissão mínima
 * exigida ANTES do despacho. `null` = a ação decide (cada método do controller
 * chama core_require com a sua chave). São 34 páginas; as das partes (b) e (c)
 * entram no mesmo mapa, cada uma no porte da sua parte.
 */
export const ROTAS_RH = {
  dashboard: 'dashboard.view',
  employees: 'employees.view',
  documents: 'employee_documents.view',
  certificates: 'certificates.create',
  expirations: 'expirations.view',
  schedules: 'schedules.view',
  birthdays: 'birthdays.view',
  recruitment: 'recruitment.view',
  talent_pool: 'talent_pool.view',
  notifications: null,
  departments: 'departments.view',
  positions: 'positions.view',
  public_recruitment: null,
  privacy: null,
  search: null,
  scores: null,
  compliments: null,
  my: 'my.view',
  vacations: null,
  shifts: 'shifts.view',
  onboarding: 'onboarding.view',
  announcements: 'announcements.view',
  surveys: 'surveys.view',
  trainings: 'trainings.view',
  salary_history: null,
  dependents: null,
  requests: null,
  rewards: 'rewards.view',
  warnings: null,
  signatures: null,
  files: null,
  vaccines: null,
  complaints: null,
  complaint_track: null,
} as const satisfies Record<string, string | null>;
export type PaginaRh = keyof typeof ROTAS_RH;

/** Páginas do mapa que esta parte (a) porta (as demais são das partes b e c, §12 de docs/porte-rh.md). */
export const PAGINAS_PARTE_A = [
  'employees',
  'documents',
  'certificates',
  'departments',
  'positions',
  'trainings',
  'scores',
  'compliments',
  'salary_history',
  'dependents',
  'warnings',
  'signatures',
  'files',
] as const satisfies readonly PaginaRh[];

/**
 * Abas da Administração central desta parte (module.php:405-407 e
 * admin_panel.php:35-39): permissão para ver a aba e as ações permitidas,
 * na ordem (a ação desconhecida cai na primeira).
 */
export const ABAS_ADMIN_RH = {
  departments: {
    rotulo: 'Departamentos',
    icone: 'bi-building',
    perm: 'departments.view',
    acoes: ['index', 'create', 'edit'],
  },
  positions: {
    rotulo: 'Cargos',
    icone: 'bi-diagram-3',
    perm: 'positions.view',
    acoes: ['index', 'create', 'edit'],
  },
  access: {
    rotulo: 'Acessos dos funcionários',
    icone: 'bi-person-lock',
    perm: 'employee_access.view',
    acoes: ['index', 'ensure', 'reset', 'create_all', 'reenvio', 'reenviar'],
  },
} as const;
export type AbaAdminRh = keyof typeof ABAS_ADMIN_RH;

// ── ENUMs das colunas (sql/modules/rh.sql), na ordem das telas ─────────────

/** Sexo (rh_employees.gender; views/employees/form.php:46-49). */
export const ROTULOS_GENERO = { M: 'Masculino', F: 'Feminino', O: 'Outro' } as const;
export const GENEROS = ['M', 'F', 'O'] as const;
export type Genero = (typeof GENEROS)[number];

/** Contratos (views/employees/form.php:179): o rótulo é o próprio valor. */
export const CONTRATOS = ['CLT', 'PJ', 'Temporario', 'Estagio', 'Terceirizado'] as const;
export type Contrato = (typeof CONTRATOS)[number];

/** Situação do funcionário (rh_employees.status). */
export const STATUS_FUNCIONARIO = ['ativo', 'afastado', 'desligado'] as const;
export type StatusFuncionario = (typeof STATUS_FUNCIONARIO)[number];

/** Conselhos aceitos (EmployeeController.php:796; form.php:225). */
export const CONSELHOS = ['N/A', 'COREN', 'CRM', 'CRF'] as const;
export type Conselho = (typeof CONSELHOS)[number];

/** Tipos de documento da ficha (rh_employee_documents.doc_type; documents/form.php). */
export const TIPOS_DOCUMENTO = [
  'RG',
  'CPF',
  'Contrato',
  'Certificado',
  'Atestado',
  'Treinamento',
  'EPI',
  'Outro',
] as const;
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];

/** Tipos de registro do histórico funcional (rh_employee_records.record_type, na ordem do ENUM). */
export const TIPOS_REGISTRO = [
  'admissao',
  'promocao',
  'transferencia',
  'afastamento',
  'retorno',
  'desligamento',
  'alteracao',
  'observacao',
] as const;
export type TipoRegistro = (typeof TIPOS_REGISTRO)[number];

/** Tipos de advertência (rh_warnings.warning_type; padrão 'verbal', WarningController.php:5-19). */
export const TIPOS_ADVERTENCIA = ['verbal', 'escrita', 'suspensao'] as const;
export type TipoAdvertencia = (typeof TIPOS_ADVERTENCIA)[number];

/** Parentesco do dependente (rh_employee_dependents.relationship). */
export const PARENTESCOS = ['conjuge', 'filho', 'filha', 'pai', 'mae', 'outro'] as const;
export type Parentesco = (typeof PARENTESCOS)[number];

/** UFs do select de endereço (views/employees/form.php). */
export const UFS = [
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
] as const;

/** Tipos de arquivo que a rota de download serve (DownloadController.php:51-121). */
export const TIPOS_DOWNLOAD = [
  'document',
  'certificate',
  'expiration',
  'announcement',
  'resume',
  'vaccine',
  'complaint',
] as const;
export type TipoDownload = (typeof TIPOS_DOWNLOAD)[number];
/** Os tipos desta parte; os outros entram nas partes (b) e (c) (§12). */
export const TIPOS_DOWNLOAD_PARTE_A = ['document', 'certificate'] as const satisfies readonly TipoDownload[];

/**
 * Limites. Os do PHP (config/app.php, controllers) e os tetos explícitos do
 * app (XR13: o que no PHP só derrubava o pedido vira teto com mensagem).
 */
export const LIMITES_RH = {
  /** items_per_page (config/app.php). */
  porPagina: 20,
  /** upload.max_size (config/app.php): 5 MB. */
  bytesUpload: 5 * 1024 * 1024,
  /** upload.allowed_extensions (config/app.php). */
  extensoes: ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx', 'xls', 'xlsx'] as const,
  /** expiry_alert_days (config/app.php) e o alert_days dos vencimentos automáticos. */
  diasAlertaVencimento: 30,
  /** Busca por CPF sem pontuação a partir de 3 dígitos (EmployeeController.php:17-87). */
  digitosBuscaCpf: 3,
  /** REENVIO_LIMITE_TELA (EmployeeAccess.php:234). */
  reenvioLimiteTela: 800,
  /** Elogio (ComplimentController.php:35). */
  caracteresElogio: 2000,
  /** Pontuação (ScoreController.php:40): |pontos| ≤ 1000 e diferente de zero. */
  pontosMaximo: 1000,
  /** Treinamentos que vencem nos próximos N dias (TrainingController.php:6-12). */
  diasTreinamentoVencendo: 30,
  /** Ano mínimo das datas (Sanitize::date, Sanitize.php: DATE_MIN). */
  anoMinimo: 1900,
  /** app (XR13): teto de linhas do CSV de funcionários. */
  linhasCsv: 20_000,
  /** app (XR13): teto do texto da busca. */
  caracteresBusca: 100,
  /** Situação e contrato do filtro da lista (app, teto explícito; fid1-04): a coluna maior tem 20. */
  caracteresFiltro: 50,
  /** app (XR13): teto de dias de um atestado (o PHP aceita qualquer inteiro). */
  diasAtestado: 365,
  /** app (XR13): validade de treinamento em meses (coluna INT; o PHP não limita). */
  mesesValidadeTreinamento: 600,
  /**
   * app (XR39, carga2-01 da revisão 2): a ficha traz os N registros mais
   * recentes de cada aba ("Mostrar mais" traz os próximos N); a impressão,
   * até `linhasPorSecaoImpressao` por seção. O PHP lia tudo e um funcionário
   * com milhares de lançamentos derrubava o processo do Node inteiro.
   */
  linhasPorAbaFicha: 100,
  linhasPorSecaoImpressao: 500,
  /** app (XR39): o texto livre longo (motivo dos pontos, elogio, histórico) sai cortado na lista da ficha. */
  caracteresTextoFicha: 2000,
  /** app (XR39): o motivo dos pontos tem o teto do elogio (a coluna TEXT aceitava 65 535 bytes). */
  caracteresMotivoPontos: 2000,
} as const;
