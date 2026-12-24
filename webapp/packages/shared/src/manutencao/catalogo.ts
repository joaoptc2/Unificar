/**
 * Catálogos do módulo Manutenção que não dependem do banco: micropermissões e
 * presets (MA2, MA3), os ENUMs das colunas com os rótulos das telas (MA33,
 * MA52, MA53, MA59, MA82), os tamanhos e elementos das etiquetas (MA54,
 * MA55) e os limites. Valores copiados do PHP; o arquivo e a linha de origem
 * de cada um estão em docs/porte-manutencao.md.
 */
import { z } from 'zod';

/**
 * Micropermissões do módulo (M/module.php, 'permissions'): recurso → rótulo e
 * ações, na ordem do manifesto. É a fonte do catálogo da Manutenção no app;
 * o teste confere que é igual ao exportado do module.php (CATALOGO.manutencao)
 * enquanto o gerador ainda lê o PHP.
 */
export const PERMISSOES_MANUTENCAO = {
  dashboard: { rotulo: 'Dashboard', acoes: { view: 'Visualizar' } },
  equipment: {
    rotulo: 'Equipamentos',
    acoes: {
      view: 'Visualizar (inclui histórico, busca por código e etiquetas)',
      create: 'Criar',
      edit: 'Editar',
      delete: 'Excluir',
    },
  },
  service_orders: {
    rotulo: 'Ordens de Serviço',
    acoes: { view: 'Visualizar', create: 'Criar', edit: 'Editar', delete: 'Excluir' },
  },
  stock: {
    rotulo: 'Estoque',
    acoes: { view: 'Visualizar', create: 'Criar/Movimentar', edit: 'Editar', delete: 'Excluir' },
  },
  maintenance: {
    rotulo: 'Manutenção Preventiva',
    acoes: { view: 'Visualizar', create: 'Criar', edit: 'Editar', delete: 'Excluir' },
  },
  calibration: {
    rotulo: 'Calibração',
    acoes: { view: 'Visualizar', create: 'Criar', edit: 'Editar', delete: 'Excluir' },
  },
  cleaning: {
    rotulo: 'Limpeza',
    acoes: { view: 'Visualizar', create: 'Criar/Executar', edit: 'Editar', delete: 'Excluir' },
  },
  inspections: {
    rotulo: 'Inspeções',
    acoes: { view: 'Visualizar', create: 'Criar/Executar', edit: 'Editar', delete: 'Excluir' },
  },
  technicians: {
    rotulo: 'Técnicos',
    acoes: { view: 'Visualizar', create: 'Criar', edit: 'Editar', delete: 'Excluir' },
  },
  calendar: { rotulo: 'Calendário', acoes: { view: 'Visualizar' } },
  indicators: { rotulo: 'Indicadores', acoes: { view: 'Visualizar' } },
  heatmap: { rotulo: 'Mapa de Calor', acoes: { view: 'Visualizar' } },
  anvisa: { rotulo: 'Relatório ANVISA', acoes: { view: 'Visualizar' } },
  qr_locations: {
    rotulo: 'QR Codes (locais)',
    acoes: { view: 'Visualizar', create: 'Criar', edit: 'Editar', delete: 'Excluir' },
  },
  notifications: { rotulo: 'Notificações', acoes: { view: 'Visualizar' } },
  search: { rotulo: 'Busca Global', acoes: { view: 'Visualizar' } },
  export: { rotulo: 'Exportação (CSV/Impressão)', acoes: { view: 'Visualizar' } },
  sectors: {
    rotulo: 'Setores (configuração)',
    acoes: { view: 'Visualizar', create: 'Criar', edit: 'Editar', delete: 'Excluir' },
  },
  categories: {
    rotulo: 'Categorias de equipamentos (configuração)',
    acoes: { view: 'Visualizar', create: 'Criar', edit: 'Editar', delete: 'Excluir' },
  },
} as const;

/** Presets do módulo (M/module.php, 'presets'): chave → rótulo e padrões (com curingas). */
export const PRESETS_MANUTENCAO = {
  admin: { rotulo: 'Administrador', chaves: ['*'] },
  manager: {
    rotulo: 'Gestor',
    chaves: [
      'dashboard.view',
      'equipment.*',
      'categories.*',
      'service_orders.*',
      'stock.*',
      'maintenance.*',
      'calibration.*',
      'cleaning.*',
      'inspections.*',
      'technicians.*',
      'calendar.view',
      'indicators.view',
      'heatmap.view',
      'anvisa.view',
      'qr_locations.*',
      'notifications.view',
      'search.view',
      'export.view',
    ],
  },
  maintenance: {
    rotulo: 'Manutenção',
    chaves: [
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
      'maintenance.view',
      'maintenance.create',
      'maintenance.edit',
      'calibration.view',
      'calibration.create',
      'calibration.edit',
      'technicians.view',
      'technicians.create',
      'technicians.edit',
      'inspections.view',
      'inspections.create',
      'inspections.edit',
      'dashboard.view',
      'notifications.view',
      'indicators.view',
      'calendar.view',
      'search.view',
      'export.view',
      'anvisa.view',
    ],
  },
  cleaning: {
    rotulo: 'Limpeza',
    chaves: [
      'cleaning.*',
      'dashboard.view',
      'notifications.view',
      'indicators.view',
      'calendar.view',
      'search.view',
      'export.view',
    ],
  },
  viewer: {
    rotulo: 'Visualizador',
    chaves: [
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
  },
} as const;

// ── ENUMs das colunas (sql/modules/manutencao.sql) e rótulos das telas ─────

/** man_equipment.criticality e man_service_orders.priority. */
export const Criticidade = z.enum(['low', 'medium', 'high', 'critical']);
export type Criticidade = z.infer<typeof Criticidade>;

/** Rótulos de criticidade e de prioridade (M/pages/equipment.php:172-176). */
export const ROTULOS_CRITICIDADE: Record<Criticidade, string> = {
  low: 'Baixa',
  medium: 'Média',
  high: 'Alta',
  critical: 'Crítica',
};

/** man_equipment.status. */
export const StatusEquipamento = z.enum(['active', 'maintenance', 'inactive', 'broken']);
export type StatusEquipamento = z.infer<typeof StatusEquipamento>;

export const ROTULOS_STATUS_EQUIPAMENTO: Record<StatusEquipamento, string> = {
  active: 'Ativo',
  maintenance: 'Em Manutenção',
  inactive: 'Inativo',
  broken: 'Quebrado',
};

/** man_service_orders.type. A ordem é a do select (o primeiro vem escolhido na Nova OS, MA61). */
export const TipoOs = z.enum(['preventive', 'corrective', 'predictive', 'calibration', 'inspection']);
export type TipoOs = z.infer<typeof TipoOs>;

export const ROTULOS_TIPO_OS: Record<TipoOs, string> = {
  preventive: 'Preventiva',
  corrective: 'Corretiva',
  predictive: 'Preditiva',
  calibration: 'Calibração',
  inspection: 'Inspeção',
};

/** man_service_orders.priority (os mesmos valores e rótulos da criticidade). */
export const PrioridadeOs = Criticidade;
export type PrioridadeOs = Criticidade;

/** man_service_orders.status. */
export const StatusOs = z.enum(['open', 'in_progress', 'waiting_part', 'completed', 'cancelled']);
export type StatusOs = z.infer<typeof StatusOs>;

/** Rótulos do status da OS no histórico, na busca e nos selos (com "Ag. Peça", MA33, MA63). */
export const ROTULOS_STATUS_OS: Record<StatusOs, string> = {
  open: 'Aberta',
  in_progress: 'Em Andamento',
  waiting_part: 'Ag. Peça',
  completed: 'Concluída',
  cancelled: 'Cancelada',
};

/** Rótulos da lista de OS, da consulta anônima e do rastreamento ("Aguardando Peça", MA59, MA82). */
export const ROTULOS_STATUS_OS_LISTA: Record<StatusOs, string> = {
  ...ROTULOS_STATUS_OS,
  waiting_part: 'Aguardando Peça',
};

/** Status de man_sectors, man_qr_locations, man_parts, man_maintenance_plans e man_hospitals. */
export const StatusAtivo = z.enum(['active', 'inactive']);
export type StatusAtivo = z.infer<typeof StatusAtivo>;

export const ROTULOS_STATUS_ATIVO: Record<StatusAtivo, string> = {
  active: 'Ativo',
  inactive: 'Inativo',
};

/** man_equipment_calibrations.result (histórico, MA52-MA53). */
export const ResultadoCalibracao = z.enum(['conforme', 'nao_conforme', 'conforme_com_ressalvas']);
export type ResultadoCalibracao = z.infer<typeof ResultadoCalibracao>;

export const ROTULOS_RESULTADO_CALIBRACAO: Record<ResultadoCalibracao, string> = {
  conforme: 'Conforme',
  nao_conforme: 'Não conforme',
  conforme_com_ressalvas: 'Com ressalvas',
};

/** man_maintenance_plans.frequency (histórico, MA52-MA53). */
export const FrequenciaPlano = z.enum([
  'daily',
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
  'semiannual',
  'annual',
]);
export type FrequenciaPlano = z.infer<typeof FrequenciaPlano>;

export const ROTULOS_FREQUENCIA: Record<FrequenciaPlano, string> = {
  daily: 'Diária',
  weekly: 'Semanal',
  biweekly: 'Quinzenal',
  monthly: 'Mensal',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
};

/** man_stock_movements.type (esta parte grava 'exit' e 'entry'). */
export const TipoMovimentacao = z.enum(['entry', 'exit', 'adjustment']);
export type TipoMovimentacao = z.infer<typeof TipoMovimentacao>;

/**
 * Rótulo de um valor de ENUM; valor fora da lista aparece cru, como no PHP
 * (`$labels[$v] ?? $v`).
 */
export function rotuloOuCru(rotulos: Readonly<Record<string, string>>, valor: string): string {
  return Object.hasOwn(rotulos, valor) ? (rotulos[valor] as string) : valor;
}

// ── Etiquetas (M/pages/equipment_label.php:51-98) ──────────────────────────

/** Tamanhos da etiqueta: largura e altura em mm, grade A4 (3 colunas, 24 por folha). */
export const TAMANHOS_ETIQUETA = {
  '50x30': { rotulo: '50 × 30 mm', largura: 50, altura: 30, grade: false, colunas: 1 },
  '70x40': { rotulo: '70 × 40 mm', largura: 70, altura: 40, grade: false, colunas: 1 },
  '100x50': { rotulo: '100 × 50 mm', largura: 100, altura: 50, grade: false, colunas: 1 },
  a4: { rotulo: 'A4 — grade 3 × 8', largura: 70, altura: 37, grade: true, colunas: 3 },
} as const;
export type TamanhoEtiqueta = keyof typeof TAMANHOS_ETIQUETA;
/** Tamanho desconhecido → o padrão. */
export const TAMANHO_ETIQUETA_PADRAO: TamanhoEtiqueta = '50x30';

/** Elementos que podem ser ocultados, na ordem da barra. Todos ocultos → o código volta. */
export const ELEMENTOS_ETIQUETA = {
  logo: 'Logotipo',
  org: 'Organização',
  name: 'Nome do equipamento',
  sector: 'Setor e código interno',
  qr: 'QR Code',
  bar: 'Código de barras',
  code: 'Código em texto',
} as const;
export type ElementoEtiqueta = keyof typeof ELEMENTOS_ETIQUETA;

/** Tinta: cores da marca ou preto puro (padrão: preto nos térmicos, cor na A4). */
export const TintaEtiqueta = z.enum(['cor', 'preto']);
export type TintaEtiqueta = z.infer<typeof TintaEtiqueta>;

/** Chave do localStorage com os elementos ocultos guardados (assets da etiqueta). */
export const CHAVE_OCULTOS_ETIQUETA = 'manEtiquetaOcultos';

// ── Limites ────────────────────────────────────────────────────────────────

/** Limites do módulo (docs/porte-manutencao.md: MA20, MA44, MA45, MA54, MA66, MA73, MA85, MA87, MA90, §3.3, XM7). */
export const LIMITES_MANUTENCAO = {
  /** Linhas por página das listas (MA20). */
  porPagina: 20,
  /**
   * Teto da página pedida nas listas (seg1-03): acima, vale este número e a
   * lista vem vazia, como em qualquer página depois da última. O PHP responde
   * 200 vazio até ~4,6e17 e 500 acima (o OFFSET vira float); o app dava 500 a
   * partir de 2^53.
   */
  paginaMaxima: 1_000_000,
  /** Códigos atribuídos por pedido na tela (MAN_ASSET_CODE_BATCH, MA44). */
  codigosPorLoteTela: 200,
  /** Códigos atribuídos por execução da rotina (MA45). */
  codigosPorLoteRotina: 5000,
  /** Tentativas de sortear um código que não exista (MA41). */
  tentativasGerarCodigo: 50,
  /** Novas tentativas na colisão da chave única do código (MA42, MA46). */
  tentativasChaveUnicaCodigo: 5,
  /** Novos sorteios do número da OS na colisão da chave única (MA16, XM9). */
  tentativasNumeroOs: 5,
  /** Equipamentos numa página de etiquetas (MA54). */
  etiquetasMax: 500,
  /**
   * Teto do histórico do equipamento (carga2-01, XM30): OS, eventos da linha
   * do tempo, calibrações e planos mostrados (os mais recentes); os totais
   * somam todas as OS.
   */
  historicoItensMax: 500,
  /** OS lidas por consulta na soma dos totais do histórico (o resto não fica na memória). */
  historicoOsPorConsulta: 1000,
  /** Linhas de cada bloco da busca global (MA90). */
  buscaPorBloco: 10,
  /** Caracteres mínimos da busca global (MA91). */
  buscaMinimo: 2,
  /** Notificações da tela do módulo (MA85). */
  notificacoesDaTela: 100,
  /** Linhas de cada destaque da tela de notificações (MA87). */
  destaquesMax: 50,
  /** Prefixo e tamanho máximo da assinatura (MA63, MA73). */
  prefixoAssinatura: 'data:image/png;base64,',
  assinaturaMaxCaracteres: 150_000,
  /** Foto da OS e do chamado público (MA66, MA84). */
  fotoBytesMax: 5 * 1024 * 1024,
  /** Pedido inteiro do chamado público com foto (MA84). */
  pedidoChamadoBytesMax: 6 * 1024 * 1024,
  /** Teto padrão do CSV e da impressão das OS (MAN_CSV_MAX_LINHAS, MA95, XM7). */
  csvMaxLinhas: 20_000,
  /** Faixa dos anos das datas digitadas (MA14). */
  anoMinimo: 1900,
  anoMaximo: 2100,
  dataMinima: '1900-01-01',
  dataMaxima: '2100-12-31',
} as const;

/** MIME aceito na foto da OS → extensão canônica (M/config.php:309-375, MA66). */
export const TIPOS_FOTO_OS = {
  'image/jpeg': 'jpg',
  'image/pjpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
} as const;
/** Extensões declaradas aceitas na foto da OS (MA66). */
export const EXTENSOES_FOTO_OS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf'] as const;

/**
 * Tetos das colunas (XM9): acima disso o PHP cai no modo estrito do banco e
 * mostra o erro genérico; o app recusa antes, com a mensagem do campo
 * (MENSAGENS_MANUTENCAO). Textos em caracteres; TEXT em bytes UTF-8.
 */
export const LIMITES_COLUNAS_MANUTENCAO = {
  nomeEquipamento: 200,
  codigoPatrimonial: 50,
  fabricante: 150,
  modelo: 150,
  numeroSerie: 100,
  vidaUtilMax: 65_535,
  tituloOs: 255,
  horasTrabalhoMax: 9999.99,
  custoHoraMax: 99_999_999.99,
  textoBytes: 65_535,
  nomeSetor: 150,
  nomeCategoria: 150,
  nomeLocal: 200,
} as const;

/** Formato do número da OS (`OS-AAAAMMDD-XXXX`, MA16). */
export const FORMATO_NUMERO_OS = /^OS-\d{8}-[0-9A-F]{4}$/;

// ── Parte (b): estoque, técnicos, limpeza e inspeções (docs/porte-manutencao.md §18) ──

/** Rótulos das movimentações de estoque (M/pages/stock.php:250-280, MA240-MA241). */
export const ROTULOS_TIPO_MOVIMENTACAO: Record<TipoMovimentacao, string> = {
  entry: 'Entrada',
  exit: 'Saída',
  adjustment: 'Ajuste',
};

/** man_technicians.status (MA243-MA244). */
export const StatusTecnico = z.enum(['available', 'busy', 'off', 'inactive']);
export type StatusTecnico = z.infer<typeof StatusTecnico>;

export const ROTULOS_STATUS_TECNICO: Record<StatusTecnico, string> = {
  available: 'Disponível',
  busy: 'Ocupado',
  off: 'Folga',
  inactive: 'Inativo',
};

/** man_cleaning_schedules.type e man_cleaning_executions.type (MA246). */
export const TipoLimpeza = z.enum(['concurrent', 'terminal', 'preparatory']);
export type TipoLimpeza = z.infer<typeof TipoLimpeza>;

export const ROTULOS_TIPO_LIMPEZA: Record<TipoLimpeza, string> = {
  concurrent: 'Concorrente',
  terminal: 'Terminal',
  preparatory: 'Preparatória',
};

/** man_cleaning_schedules.frequency (MA246). */
export const FrequenciaLimpeza = z.enum(['daily', 'weekly', 'biweekly', 'monthly', 'on_demand']);
export type FrequenciaLimpeza = z.infer<typeof FrequenciaLimpeza>;

export const ROTULOS_FREQUENCIA_LIMPEZA: Record<FrequenciaLimpeza, string> = {
  daily: 'Diária',
  weekly: 'Semanal',
  biweekly: 'Quinzenal',
  monthly: 'Mensal',
  on_demand: 'Sob demanda',
};

/** Resultado de um ponto da inspeção (M/pages/inspections.php:114, MA255-MA256). */
export const ResultadoPonto = z.enum(['pass', 'fail', 'na']);
export type ResultadoPonto = z.infer<typeof ResultadoPonto>;

export const ROTULOS_RESULTADO_PONTO: Record<ResultadoPonto, string> = {
  pass: 'OK',
  fail: 'Falha',
  na: 'N/A',
};

/**
 * Limites da parte (b) (§18): listas de 200 (DM110), históricos de 20,
 * tetos das colunas (XM9) e o que o PHP aceita na assinatura e nos arquivos.
 */
export const LIMITES_GESTAO_MANUTENCAO = {
  /** Listas de execuções de limpeza e de inspeções (M/pages/cleaning.php:520, inspections.php:421). */
  listaRecentes: 200,
  /** Históricos de planos, calibrações e movimentações (MA216, MA233, MA241). */
  historico: 20,
  /** Últimas OS e alerta de calibrações do painel (MA205, MA208). */
  painelUltimas: 5,
  /** Janela das calibrações "a vencer" (dias, MA219, MA226). */
  janelaCalibracaoDias: 30,
  /** Limite de "Urgente" (dias, MA219, MA227). */
  urgenteCalibracaoDias: 15,
  /** Janela do MTTR do painel (dias, MA203, DM104). */
  janelaMttrDias: 90,
  /** Janela dos cartões de limpeza e inspeção (dias, MA251, MA257). */
  janelaCartoesDias: 30,
  /** Períodos do mapa de calor (MA260). */
  periodosMapa: [30, 90, 365] as const,
  /** Faixa do mês do calendário (MA235). */
  anoMinimoCalendario: 2000,
  anoMaximoCalendario: 2100,
  /** Eventos por célula do calendário e o corte do título (MA236). */
  eventosPorDia: 3,
  larguraEventoCalendario: 25,
  /** Itens e locais de um checklist ou rota (barreira de abuso; o PHP não tem teto). */
  itensMax: 500,
  /**
   * Teto das listas que o PHP mostra inteiras (calibrações, planos, checklists e
   * rotas; seg1-02, carga1-01): no PHP o memory_limit derrubava só o pedido
   * (PDM122), no Node o heap esgotado derruba o processo inteiro. Acima de um dos
   * dois tetos a lista mostra as primeiras e avisa do corte (como a DM110).
   */
  listaInteiraLinhas: 5_000,
  /** Soma dos textos longos das linhas mostradas (bytes UTF-8, com a folga fixa por linha). */
  listaInteiraBytes: 8 * 1024 * 1024,
  /** Soma dos textos de uma exportação de calibrações ou de limpeza (bytes; acima, 413). */
  exportacaoBytes: 32 * 1024 * 1024,
  /** Assinatura da limpeza (M/pages/cleaning.php:94-99). */
  prefixoAssinatura: 'data:image/png;base64,',
  assinaturaMaxCaracteres: 150_000,
  /** Arquivos (certificado, fotos): 5 MB (M/config.php:29). */
  arquivoBytesMax: 5 * 1024 * 1024,
  /** Tetos das colunas (sql/modules/manutencao.sql:146-296, 372-402). */
  colunas: {
    tituloPlano: 200,
    orgaoCalibracao: 200,
    responsavelCalibracao: 200,
    custoMax: 9_999_999_999.99,
    codigoPeca: 50,
    nomePeca: 200,
    unidadePeca: 20,
    fornecedor: 150,
    localizacao: 100,
    motivoMovimentacao: 255,
    quantidadeMax: 2_147_483_647,
    nomeTecnico: 200,
    especialidade: 150,
    telefone: 20,
    emailTecnico: 150,
    crea: 50,
    tituloChecklist: 200,
    responsavelLimpeza: 200,
    tituloRota: 200,
    executorInspecao: 200,
    textoBytes: 65_535,
  },
} as const;

/** MIME aceito no certificado e nas fotos (M/config.php:309-375): o mesmo da foto da OS. */
export const TIPOS_ARQUIVO_GESTAO = TIPOS_FOTO_OS;
