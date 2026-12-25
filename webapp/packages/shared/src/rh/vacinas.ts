/**
 * Contratos da vacinação dos funcionários, parte (b): catálogo (aba
 * `vaccines` da Administração), situação calculada por funcionário (o
 * motor fica no servidor, DR119), registros (dose, dispensa, sorologia,
 * esquema anterior), validação de comprovantes, solicitações de
 * regularização e o relatório do passo `vacinas` da rotina. O envio do
 * comprovante pelo funcionário é serviço da parte (b) com tela da parte
 * (c). Requisitos RHB53-RHB65 de docs/porte-rh.md.
 *
 * Dado de saúde: resultado de sorologia, motivo de dispensa e o tipo do
 * registro nunca vão para auditoria, log ou registro da rotina (XR115,
 * DR120, DR122); as respostas abaixo só os levam a quem tem `vaccines.view`.
 */
import { z } from 'zod';
import { trimPhp } from '../login';
import {
  CampoData,
  CampoInteiro,
  CampoMarcado,
  DataBanco,
  DataHoraBanco,
  IdRegistro,
  intRh,
  OpcaoRh,
} from './comum';

/** Categorias do catálogo (Vaccine::CATEGORIES, M/Vaccine.php:52-56); vazio ou fora vira `recomendada`. */
export const CATEGORIAS_VACINA = ['obrigatoria', 'pni_rotina', 'recomendada'] as const;
export type CategoriaVacina = (typeof CATEGORIAS_VACINA)[number];
export const ROTULOS_CATEGORIA_VACINA: Record<CategoriaVacina, string> = {
  obrigatoria: 'Obrigatória (NR-32 / PNI)',
  pni_rotina: 'Calendário nacional (PNI)',
  recomendada: 'Recomendada (SBIm / ocupacional)',
};

/** Situações calculadas (Vaccine::STATUS_LABELS, M/Vaccine.php:58-66), na ordem do PHP. */
export const SITUACOES_VACINA = [
  'em_dia',
  'vencendo',
  'vencida',
  'incompleta',
  'pendente',
  'nao_aplica',
  'nao_respondedor',
] as const;
export type SituacaoVacina = (typeof SITUACOES_VACINA)[number];
export const ROTULOS_SITUACAO_VACINA: Record<SituacaoVacina, string> = {
  em_dia: 'Em dia',
  vencendo: 'Vencendo',
  vencida: 'Vencida',
  incompleta: 'Esquema incompleto',
  pendente: 'Pendente',
  nao_aplica: 'Não se aplica',
  nao_respondedor: 'Não respondedor (suscetível)',
};

/** Ordem dos cartões de totais do painel (V/vaccines/index.php:21). */
export const CARTOES_DO_PAINEL_VACINAS = [
  'vencida',
  'vencendo',
  'incompleta',
  'pendente',
  'em_dia',
  'nao_respondedor',
] as const satisfies readonly SituacaoVacina[];

/** Símbolo da célula do painel (V/vaccines/index.php:50). */
export function simboloDaSituacaoVacina(situacao: SituacaoVacina, doses: number, dosesTotal: number): string {
  switch (situacao) {
    case 'nao_aplica':
      return 'n/a';
    case 'incompleta':
      return `${doses}/${dosesTotal}`;
    case 'em_dia':
      return '✓';
    case 'pendente':
      return '—';
    case 'vencendo':
      return '!';
    case 'nao_respondedor':
      return 'NR';
    default:
      return '✗';
  }
}

/**
 * Nome da vacina na coluna do painel: `mb_strimwidth(nome, 0, 14, '…')`
 * (V/vaccines/index.php:42). A largura conta um por caractere latino (os
 * nomes do catálogo); caracteres de largura dupla do leste asiático não
 * ocorrem no catálogo.
 */
export function nomeCurtoDaVacina(nome: string): string {
  const letras = [...nome];
  return letras.length <= 14 ? nome : `${letras.slice(0, 13).join('')}…`;
}

/** ENUM `rh_employee_vaccines.kind`. */
export const TIPOS_REGISTRO_VACINA = ['dose', 'dispensa', 'sorologia', 'esquema_previo'] as const;
export type TipoRegistroVacina = (typeof TIPOS_REGISTRO_VACINA)[number];
/** Resultados aceitos da sorologia (V9: sem resultado é recusado, C/VaccineController.php:98). */
export const RESULTADOS_SOROLOGIA = ['reagente', 'nao_reagente'] as const;

/** ENUM `rh_vaccine_requests.kind`, com os rótulos da lista (V/vaccines/requests.php:20). */
export const TIPOS_SOLICITACAO_VACINA = ['renovacao', 'pendente'] as const;
export type TipoSolicitacaoVacina = (typeof TIPOS_SOLICITACAO_VACINA)[number];
export const ROTULOS_TIPO_SOLICITACAO_VACINA: Record<TipoSolicitacaoVacina, string> = {
  renovacao: 'Renovação',
  pendente: 'Regularização',
};

/** ENUM `rh_vaccine_requests.status` e os rótulos (VaccineRequest::STATUS_LABELS, M/VaccineRequest.php:15-20). */
export const STATUS_SOLICITACAO_VACINA = ['aberta', 'enviada', 'concluida', 'cancelada'] as const;
export type StatusSolicitacaoVacina = (typeof STATUS_SOLICITACAO_VACINA)[number];
export const ROTULOS_STATUS_SOLICITACAO_VACINA: Record<StatusSolicitacaoVacina, string> = {
  aberta: 'Aguardando o funcionário',
  enviada: 'Comprovante enviado — validar',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
};
/** Ordem da lista: `FIELD(status, 'enviada','aberta','concluida','cancelada')` (M/VaccineRequest.php:126). */
export const ORDEM_STATUS_SOLICITACAO_VACINA = ['enviada', 'aberta', 'concluida', 'cancelada'] as const;
/** Solicitação "em aberto" (VaccineRequest::open, M/VaccineRequest.php:36). */
export const STATUS_SOLICITACAO_EM_ABERTO = ['aberta', 'enviada'] as const;

/** Constantes do motor (M/Vaccine.php:35-50). */
export const MOTOR_VACINAS = {
  /** Janela de "vencendo" (dias). */
  diasAlerta: 60,
  /** Janela dos reforços longos (booster_months ≥ 60). */
  diasAlertaLongo: 180,
  mesesReforcoLongo: 60,
  /** Folga do intervalo mínimo (V10). */
  folgaIntervaloMinimo: 4,
  /** Sorologia obrigatória a partir de N dias da última dose (V7). */
  diasSorologia: 30,
} as const;

/**
 * Lista de dias digitada no catálogo → "0,30,180" normalizado; vazio → '';
 * fora do formato (até 10 números de até 4 dígitos) → null
 * (Vaccine::normalizeDayList, M/Vaccine.php:596-604). O `\s` do PCRE sem a
 * flag u é o espaço ASCII, \t, \n, \v, \f e \r.
 */
export function normalizarListaDeDias(texto: string): string | null {
  const t = texto.replace(/[ \t\n\v\f\r]+/g, '');
  if (t === '') return '';
  if (!/^\d{1,4}(,\d{1,4}){0,9}$/.test(t)) return null;
  return t
    .split(',')
    .map((n) => String(Number.parseInt(n, 10)))
    .join(',');
}

/** "0,30,180" gravado → [0, 30, 180]; vazio ou fora do formato → null (Vaccine::dayList, M/Vaccine.php:587-593). */
export function listaDeDias(gravado: unknown): number[] | null {
  if (
    typeof gravado !== 'string' ||
    !/^[ \t\n\v\f\r]*\d{1,4}([ \t\n\v\f\r]*,[ \t\n\v\f\r]*\d{1,4})*[ \t\n\v\f\r]*$/.test(gravado)
  ) {
    return null;
  }
  return gravado.split(',').map((n) => Number.parseInt(n.trim(), 10));
}

// ── Situação calculada (motor no servidor; RHB55) ───────────────────────

/** Última dose verificada que conta (a que a rotina marca: alert/expired_notified_at). */
export const UltimaDoseVacina = z.object({
  id: IdRegistro,
  aplicadaEm: DataBanco.nullable(),
  validade: DataBanco.nullable(),
});

/**
 * Situação de uma vacina para um funcionário (Vaccine::evaluate): a forma
 * que a API devolve à tela. `nota` é o texto do motor (D6, V3, V10),
 * `dosesInvalidas` conta as doses fora do intervalo mínimo (V10),
 * `sorologiaPendente` é a data a partir da qual colher (V7).
 */
export const AvaliacaoVacina = z.object({
  vacinaId: IdRegistro,
  vacina: z.string(),
  categoria: z.string(),
  inativa: z.boolean(),
  aplicaATodos: z.boolean(),
  situacao: z.enum(SITUACOES_VACINA),
  doses: z.number().int().nonnegative(),
  dosesTotal: z.number().int().positive(),
  ultima: UltimaDoseVacina.nullable(),
  validade: DataBanco.nullable(),
  proximaDose: DataBanco.nullable(),
  diasAlerta: z.number().int().nullable(),
  naoVerificados: z.number().int().nonnegative(),
  dosesInvalidas: z.number().int().nonnegative(),
  sorologiaPendente: DataBanco.nullable(),
  esquemaPrevio: z.boolean(),
  nota: z.string().nullable(),
});
export type AvaliacaoVacina = z.infer<typeof AvaliacaoVacina>;

/** Filtros do painel (C/VaccineController.php:25-27). */
export const FiltroPainelVacinas = z.object({
  status: z.enum(SITUACOES_VACINA).or(z.literal('')).optional().default(''),
  vacina: z.coerce.number().int().min(0).max(4294967295).optional().default(0),
  departamento: z.coerce.number().int().min(0).max(4294967295).optional().default(0),
});
export type FiltroPainelVacinas = z.infer<typeof FiltroPainelVacinas>;

export const ColunaPainelVacinas = z.object({ id: IdRegistro, nome: z.string() });

export const LinhaPainelVacinas = z.object({
  funcionarioId: IdRegistro,
  funcionario: z.string(),
  departamento: z.string().nullable(),
  /** Na ordem das colunas (vacinas ativas com applies_to_all = 1). */
  celulas: z.array(
    z.object({
      situacao: z.enum(SITUACOES_VACINA),
      doses: z.number().int(),
      dosesTotal: z.number().int(),
      validade: DataBanco.nullable(),
      naoVerificados: z.number().int(),
    }),
  ),
  /** Vacinas applies_to_all = 0 fora de nao_aplica (coluna "Outras"). */
  outras: z.number().int().nonnegative(),
});

export const PainelVacinasResposta = z.object({
  colunas: z.array(ColunaPainelVacinas),
  linhas: z.array(LinhaPainelVacinas),
  /** Totais por situação de todos os funcionários ativos, antes do filtro. */
  totais: z.record(z.enum(SITUACOES_VACINA), z.number().int().nonnegative()),
  /** Solicitações `enviada` ("N p/ validar"). */
  paraValidar: z.number().int().nonnegative(),
  vacinas: z.array(OpcaoRh),
  departamentos: z.array(OpcaoRh),
});
export type PainelVacinasResposta = z.infer<typeof PainelVacinasResposta>;

export const FiltroSolicitacoesVacina = z.object({
  status: z.enum(STATUS_SOLICITACAO_VACINA).or(z.literal('')).optional().default(''),
});

export const ItemSolicitacaoVacina = z.object({
  id: IdRegistro,
  funcionarioId: IdRegistro,
  funcionario: z.string(),
  departamento: z.string().nullable(),
  vacina: z.string(),
  tipo: z.enum(TIPOS_SOLICITACAO_VACINA),
  automatica: z.boolean(),
  prazo: DataBanco.nullable(),
  status: z.enum(STATUS_SOLICITACAO_VACINA),
  abertaEm: DataHoraBanco,
});
export type ItemSolicitacaoVacina = z.infer<typeof ItemSolicitacaoVacina>;

/** Até 300 linhas (M/VaccineRequest.php:126). */
export const SolicitacoesVacinaResposta = z.object({
  itens: z.array(ItemSolicitacaoVacina),
  cortado: z.boolean(),
});

// ── Entradas (RHB56-RHB63) ──────────────────────────────────────────────

/**
 * `mb_substr(trim((string) $_POST[x]), 0, N)` do PHP: o trim do PHP e o corte
 * por caractere, sem o Sanitize::string (o \r\n fica como veio).
 */
function textoCortado(max: number) {
  return z
    .union([z.string().max(max * 4 + 100), z.number(), z.null()])
    .optional()
    .transform((v) => [...trimPhp(v === undefined || v === null ? '' : String(v))].slice(0, max).join(''));
}

/** `Sanitize::int($_POST[x] ?? 0) ?: null` (0 vira nulo; negativo o servidor recusa). */
const CampoInteiroOuNulo = CampoInteiro.transform((n) => (n === 0 ? null : n));

/**
 * Registro de vacina pelo RH (store_record, C/VaccineController.php:75-165):
 * tipo fora da lista vira `dose`; número da dose preso entre 0 e 20 (0 =
 * conta as registradas + 1); textos cortados como o PHP. As regras e a
 * ordem das mensagens (vacina/funcionário, data, resultado, sorologia sem
 * associação, esquema anterior repetido, comprovante) são do serviço.
 */
export const RegistroVacinaEntrada = z.object({
  employee_id: CampoInteiro,
  vaccine_id: CampoInteiro,
  kind: z
    .union([z.string().max(40), z.null()])
    .optional()
    .transform((v): TipoRegistroVacina =>
      (TIPOS_REGISTRO_VACINA as readonly string[]).includes(v ?? '') ? (v as TipoRegistroVacina) : 'dose',
    ),
  applied_at: CampoData,
  result: z
    .union([z.string().max(40), z.null()])
    .optional()
    .transform((v) => v ?? ''),
  dose_number: CampoInteiro.transform((n) => Math.max(0, Math.min(20, n))),
  dose_label: textoCortado(40),
  valid_until: CampoData,
  batch: textoCortado(60),
  manufacturer: textoCortado(80),
  reason: textoCortado(200),
  notes: textoCortado(2000),
});
export type RegistroVacinaEntrada = z.infer<typeof RegistroVacinaEntrada>;

/**
 * Validação do comprovante enviado (verify_record, :167-197): `reject`
 * marcado recusa (apaga registro e arquivo, devolve a solicitação); senão
 * valida com a data, a dose (mínimo 1) e a validade informada ou calculada.
 */
export const ValidacaoComprovanteEntrada = z.object({
  reject: CampoMarcado,
  applied_at: CampoData,
  dose_number: CampoInteiro,
  valid_until: CampoData,
});
export type ValidacaoComprovanteEntrada = z.infer<typeof ValidacaoComprovanteEntrada>;

/** Pedido de comprovante (request, :217-234): tipo `pendente` ou `renovacao`; mensagem até 2000. */
export const SolicitacaoVacinaEntrada = z.object({
  employee_id: CampoInteiro,
  vaccine_id: CampoInteiro,
  kind: z
    .union([z.string().max(40), z.null()])
    .optional()
    .transform((v): TipoSolicitacaoVacina => (v === 'pendente' ? 'pendente' : 'renovacao')),
  message: textoCortado(2000),
  due_date: CampoData,
});
export type SolicitacaoVacinaEntrada = z.infer<typeof SolicitacaoVacinaEntrada>;

/** Pedido a todos (request_all, :236-258): um funcionário ou 0 = todos os ativos. */
export const SolicitarTodasVacinasEntrada = z.object({
  employee_id: CampoInteiro,
  include_pending: CampoMarcado,
});
export type SolicitarTodasVacinasEntrada = z.infer<typeof SolicitarTodasVacinasEntrada>;

/**
 * Catálogo (catalog_save, :372-441): nome obrigatório até 120; doses 1-10;
 * as três listas de dias normalizadas (null = recusada com a mensagem do
 * rótulo); números vazios ou 0 viram nulos; caixas de marcar como o PHP. O
 * app sempre manda o formulário novo (o marcador `calendario_por_dose` do
 * PHP só protegia formulários abertos antes da publicação da 022).
 */
export const VacinaCatalogoEntrada = z.object({
  name: textoCortado(120),
  category: z
    .union([z.string().max(40), z.null()])
    .optional()
    .transform((v): CategoriaVacina =>
      (CATEGORIAS_VACINA as readonly string[]).includes(v ?? '') ? (v as CategoriaVacina) : 'recomendada',
    ),
  target: textoCortado(200),
  doses_total: z
    .union([z.string().max(64), z.number(), z.null()])
    .optional()
    .transform((v) => Math.max(1, Math.min(10, intRh(v === undefined || v === null ? 1 : v)))),
  schedule: textoCortado(200),
  next_dose_days: CampoInteiroOuNulo,
  dose_schedule_days: z
    .union([z.string().max(200), z.null()])
    .optional()
    .transform((v) => normalizarListaDeDias(v ?? '')),
  dose_min_gap_days: z
    .union([z.string().max(200), z.null()])
    .optional()
    .transform((v) => normalizarListaDeDias(v ?? '')),
  dose_min_from_first_days: z
    .union([z.string().max(200), z.null()])
    .optional()
    .transform((v) => normalizarListaDeDias(v ?? '')),
  booster_months: CampoInteiroOuNulo,
  validity_rule: textoCortado(255),
  serology: textoCortado(120),
  serology_required: CampoMarcado,
  applies_to_all: CampoMarcado,
  notes: textoCortado(2000),
  sort_order: CampoInteiro,
});
export type VacinaCatalogoEntrada = z.infer<typeof VacinaCatalogoEntrada>;

export const VacinaDoCatalogo = z.object({
  id: IdRegistro,
  key: z.string(),
  name: z.string(),
  category: z.string(),
  target: z.string().nullable(),
  doses_total: z.number().int(),
  schedule: z.string().nullable(),
  next_dose_days: z.number().int().nullable(),
  dose_schedule_days: z.string().nullable(),
  dose_min_gap_days: z.string().nullable(),
  dose_min_from_first_days: z.string().nullable(),
  booster_months: z.number().int().nullable(),
  validity_rule: z.string().nullable(),
  serology: z.string().nullable(),
  serology_required: z.boolean().nullable(),
  applies_to_all: z.boolean(),
  notes: z.string().nullable(),
  active: z.boolean(),
  sort_order: z.number().int(),
});
export type VacinaDoCatalogo = z.infer<typeof VacinaDoCatalogo>;

/**
 * Envio do comprovante pelo funcionário (my_submit, :275-320; serviço da
 * parte b, tela da parte c): vacina, data não futura e arquivo
 * obrigatórios; observação até 1000.
 */
export const EnvioComprovanteVacinaEntrada = z.object({
  vaccine_id: CampoInteiro,
  applied_at: CampoData,
  notes: textoCortado(1000),
});
export type EnvioComprovanteVacinaEntrada = z.infer<typeof EnvioComprovanteVacinaEntrada>;

// ── Rotina (RHB65; §21.4) ───────────────────────────────────────────────

/**
 * Relatório do passo `vacinas`: só números e ids das doses marcadas (nada de
 * nome, vacina, situação de saúde ou e-mail; DR108, DR120). `ms` é o tempo
 * do passo (DR121: funcionários × vacinas).
 */
export const RelatorioVacinasRh = z.object({
  avaliados: z.number().int().nonnegative(),
  avisos: z.number().int().nonnegative(),
  renovacoesAbertas: z.number().int().nonnegative(),
  emails: z.number().int().nonnegative(),
  ignoradosPorMarca: z.number().int().nonnegative(),
  comErro: z.number().int().nonnegative(),
  ms: z.number().int().nonnegative(),
  idsMarcados: z.array(IdRegistro),
});
export type RelatorioVacinasRh = z.infer<typeof RelatorioVacinasRh>;

// ── Aba Vacinas da ficha (RHB64; V/employees/_vaccines_tab.php) ─────────

/**
 * A avaliação como a aba da ficha a mostra: a do painel mais o que a view do
 * PHP lê de `$x` e do catálogo (esquema em texto, reforço, sorologia
 * associada, a sorologia que conta, as doses que não contam pelo intervalo
 * mínimo — V10 — e a última dose aplicada, mesmo a que não conta). Só sai
 * para quem tem `vaccines.view`, como no PHP.
 */
export const AvaliacaoVacinaDaFicha = AvaliacaoVacina.extend({
  esquema: z.string().nullable(),
  reforcoMeses: z.number().int().nullable(),
  /** A vacina tem sorologia associada no catálogo (`trim(serology) !== ''`). */
  sorologiaNoCatalogo: z.boolean(),
  /** A sorologia verificada que o motor usou (`$x['serology']`). */
  sorologia: z.object({ aplicadaEm: DataBanco.nullable(), reagente: z.boolean() }).nullable(),
  /** `array_key_exists('serology_due', $x)`: "sorologia pendente" mesmo sem data. */
  sorologiaPendenteMarcada: z.boolean(),
  /** Ids das doses fora do intervalo mínimo (V10): "não conta" no histórico. */
  idsNaoContam: z.array(IdRegistro),
  /** A dose aplicada mais recente, mesmo a que não conta (coluna "Última"). */
  ultimaAplicada: z
    .object({
      id: IdRegistro,
      aplicadaEm: DataBanco.nullable(),
      lote: z.string().nullable(),
      naoConta: z.boolean(),
    })
    .nullable(),
});
export type AvaliacaoVacinaDaFicha = z.infer<typeof AvaliacaoVacinaDaFicha>;

export const RegistroVacinaDaFicha = z.object({
  id: IdRegistro,
  vacinaId: IdRegistro,
  vacina: z.string(),
  tipo: z.enum(TIPOS_REGISTRO_VACINA),
  dose: z.number().int().nullable(),
  rotuloDose: z.string().nullable(),
  aplicadaEm: DataBanco.nullable(),
  validade: DataBanco.nullable(),
  lote: z.string().nullable(),
  fabricante: z.string().nullable(),
  resultado: z.string().nullable(),
  motivo: z.string().nullable(),
  temArquivo: z.boolean(),
  observacoes: z.string().nullable(),
  verificado: z.boolean(),
  enviadoPeloFuncionario: z.boolean(),
  criadoPor: z.string().nullable(),
});
export type RegistroVacinaDaFicha = z.infer<typeof RegistroVacinaDaFicha>;

export const SolicitacaoVacinaDaFicha = z.object({
  id: IdRegistro,
  vacinaId: IdRegistro,
  vacina: z.string(),
  tipo: z.enum(TIPOS_SOLICITACAO_VACINA),
  prazo: DataBanco.nullable(),
  status: z.enum(STATUS_SOLICITACAO_VACINA),
  abertaEm: DataHoraBanco,
  pedidoPor: z.string().nullable(),
  automatica: z.boolean(),
});
export type SolicitacaoVacinaDaFicha = z.infer<typeof SolicitacaoVacinaDaFicha>;

export const FichaVacinasResposta = z.object({
  funcionarioId: IdRegistro,
  avaliacoes: z.array(AvaliacaoVacinaDaFicha),
  registros: z.array(RegistroVacinaDaFicha),
  solicitacoes: z.array(SolicitacaoVacinaDaFicha),
});
export type FichaVacinasResposta = z.infer<typeof FichaVacinasResposta>;

/** Lista do catálogo na aba `vaccines` da Administração (RHB63). */
export const CatalogoVacinasResposta = z.object({ itens: z.array(VacinaDoCatalogo) });
export type CatalogoVacinasResposta = z.infer<typeof CatalogoVacinasResposta>;

/** Situações que contam no selo da aba Vacinas da ficha (C/EmployeeController.php:323-325). */
export const SITUACOES_ALERTA_VACINA = ['vencida', 'vencendo', 'pendente', 'incompleta'] as const;
