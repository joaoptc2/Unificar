/**
 * Contratos dos vencimentos do RH, parte (b): a lista com os filtros do PHP,
 * o formulário (o anexo vai no multipart à parte), a edição com o histórico
 * de renovações, a situação calculada pela data (DR101) e o relatório do
 * passo `vencimentos` da rotina (só ids e contagens, XR105). Requisitos
 * RHB7-RHB27 de docs/porte-rh.md.
 */
import { z } from 'zod';
import { LIMITES_RH } from './catalogo';
import {
  CampoData,
  CampoInteiro,
  CARACTERES_MAX_TEXTO,
  DataBanco,
  DataHoraBanco,
  enumOuVazio,
  IdRegistro,
  intRh,
  OpcaoRh,
  Paginacao,
  textoRh,
} from './comum';

/** ENUM `rh_expirations.type`, na ordem das telas (V/expirations/index.php:30-37). */
export const TIPOS_VENCIMENTO = [
  'exame_periodico',
  'aso_admissional',
  'aso_demissional',
  'aso_periodico',
  'certificacao',
  'treinamento',
  'conselho_regional',
  'outro',
] as const;
export type TipoVencimento = (typeof TIPOS_VENCIMENTO)[number];

/** Rótulos do filtro e do formulário (V/expirations/form.php:42-49). */
export const ROTULOS_TIPO_VENCIMENTO: Record<TipoVencimento, string> = {
  exame_periodico: 'Exame Periódico',
  aso_admissional: 'ASO Admissional',
  aso_demissional: 'ASO Demissional',
  aso_periodico: 'ASO Periódico',
  certificacao: 'Certificação',
  treinamento: 'Treinamento',
  conselho_regional: 'Conselho Regional',
  outro: 'Outro',
};

/** Coluna "Tipo" da lista e do CSV: `ucfirst(str_replace('_', ' ', type))` (RHB10, RHB18). */
export function tipoNaLista(tipo: string): string {
  const t = tipo.replaceAll('_', ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Coluna "Tipo" do CSV: só `_` → espaço, sem `ucfirst` (C/ExpirationController.php:312). */
export const tipoNoCsv = (tipo: string) => tipo.replaceAll('_', ' ');

/** Filtro de situação da lista (RHB8), com os rótulos de V/expirations/index.php:44-46. */
export const SITUACOES_VENCIMENTO = ['valido', 'proximo', 'vencido'] as const;
export type SituacaoVencimento = (typeof SITUACOES_VENCIMENTO)[number];
export const ROTULOS_SITUACAO_VENCIMENTO: Record<SituacaoVencimento, string> = {
  valido: 'Válido',
  proximo: 'Próximo do Vencimento',
  vencido: 'Vencido',
};

/** Dias de calendário de `de` até `ate` (AAAA-MM-DD), sem hora: negativo se `ate` já passou. */
export function diasEntre(de: string, ate: string): number {
  const ms =
    Date.UTC(+ate.slice(0, 4), +ate.slice(5, 7) - 1, +ate.slice(8, 10)) -
    Date.UTC(+de.slice(0, 4), +de.slice(5, 7) - 1, +de.slice(8, 10));
  return Math.round(ms / 86_400_000);
}

/**
 * Situação de um vencimento pela regra DR6/DR101 (XR101): `hoje` é a data de
 * São Paulo; vencido só DEPOIS do dia; próximo de hoje até hoje + alerta;
 * válido depois disso. O PHP usa o DateTime com hora (PDR101, PDR102).
 */
export function situacaoDoVencimento(
  vence: string,
  diasAlerta: number,
  hoje: string,
): { situacao: SituacaoVencimento; dias: number } {
  const dias = diasEntre(hoje, vence);
  if (dias < 0) return { situacao: 'vencido', dias };
  if (dias <= diasAlerta) return { situacao: 'proximo', dias };
  return { situacao: 'valido', dias };
}

/** Texto do selo da lista (V/expirations/index.php:76-82): "Vencido", "Vence em {N}d" ou "Válido". */
export function seloDoVencimento(s: { situacao: SituacaoVencimento; dias: number }): string {
  if (s.situacao === 'vencido') return 'Vencido';
  if (s.situacao === 'proximo') return `Vence em ${s.dias}d`;
  return 'Válido';
}

/** Coluna "Status" do CSV (C/ExpirationController.php:303-306). */
export const STATUS_CSV_VENCIMENTO: Record<SituacaoVencimento, string> = {
  vencido: 'Vencido',
  proximo: 'Próximo',
  valido: 'Válido',
};

/** Cabeçalho do CSV (C/ExpirationController.php:300). */
export const CABECALHO_CSV_VENCIMENTOS = [
  'Funcionário',
  'Tipo',
  'Título',
  'Emissão',
  'Vencimento',
  'Status',
] as const;

/** Nome do arquivo do CSV: `vencimentos_AAAA-MM-DD.csv` (data de São Paulo). */
export const nomeCsvVencimentos = (hoje: string) => `vencimentos_${hoje}.csv`;

/** Filtros da lista (RHB8): os do PHP (`search`, `type`, `status`, `p`) com nome em português. */
export const FiltroVencimentos = z.object({
  busca: z.string().max(LIMITES_RH.caracteresBusca).optional().default(''),
  tipo: z.enum(TIPOS_VENCIMENTO).or(z.literal('')).optional().default(''),
  status: z.enum(SITUACOES_VENCIMENTO).or(z.literal('')).optional().default(''),
  p: z.coerce.number().int().min(1).max(1_000_000).optional().default(1),
});
export type FiltroVencimentos = z.infer<typeof FiltroVencimentos>;

export const ItemVencimento = z.object({
  id: IdRegistro,
  funcionarioId: IdRegistro,
  funcionario: z.string(),
  tipo: z.string(),
  titulo: z.string(),
  vence: DataBanco,
  diasAlerta: z.number().int(),
  situacao: z.enum(SITUACOES_VENCIMENTO),
  /** Dias de calendário até o vencimento (negativo depois dele). */
  dias: z.number().int(),
  temAnexo: z.boolean(),
});
export type ItemVencimento = z.infer<typeof ItemVencimento>;

export const ListaVencimentosResposta = z.object({
  itens: z.array(ItemVencimento),
  paginacao: Paginacao,
});
export type ListaVencimentosResposta = z.infer<typeof ListaVencimentosResposta>;

/**
 * Entrada do formulário (getFormData, C/ExpirationController.php:323-334):
 * `alert_days` = max(1, Sanitize::int), padrão 30 só quando ausente; o app
 * põe o teto de LIMITES_PARTE_B.diasAlertaMaximo. Funcionário, título e vencimento
 * obrigatórios são conferidos pelo servidor ("Preencha todos os campos
 * obrigatórios.") também na edição (XR114). O tipo fora da lista é 422.
 */
export const VencimentoEntrada = z.object({
  employee_id: CampoInteiro,
  type: enumOuVazio(TIPOS_VENCIMENTO),
  title: textoRh(200),
  description: textoRh(CARACTERES_MAX_TEXTO),
  issue_date: CampoData,
  expiry_date: CampoData,
  alert_days: z
    .union([z.string().max(20), z.number(), z.null()])
    .optional()
    .transform((v) => {
      // `$_POST['alert_days'] ?? 30`: só o campo AUSENTE vale 30; o vazio é
      // Sanitize::int('') = 0, e o max(1, …) o leva a 1 (como o PHP).
      if (v === undefined || v === null) return LIMITES_RH.diasAlertaVencimento;
      return Math.min(LIMITES_PARTE_B.diasAlertaMaximo, Math.max(1, intRh(v)));
    }),
});
export type VencimentoEntrada = z.infer<typeof VencimentoEntrada>;

/**
 * Revisão 1, web1-07 (XR127; o PHP aceitava, PDR125): a emissão, quando
 * informada, não pode ser depois do vencimento. Datas AAAA-MM-DD comparadas
 * como texto (a mesma ordem do calendário).
 */
export function ordemDoVencimentoValida(emissao: string | null, vencimento: string | null): boolean {
  return !emissao || !vencimento || emissao <= vencimento;
}

/** Linha do "Histórico de Renovações" (V/expirations/form.php:100-122). */
export const RenovacaoDoVencimento = z.object({
  quando: DataHoraBanco,
  antiga: DataBanco,
  nova: DataBanco,
  /** Nome de quem renovou (null se o usuário saiu). */
  por: z.string().nullable(),
});

export const VencimentoParaEditar = z.object({
  id: IdRegistro,
  employee_id: IdRegistro,
  type: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  issue_date: DataBanco.nullable(),
  expiry_date: DataBanco,
  alert_days: z.number().int(),
  temAnexo: z.boolean(),
  historico: z.array(RenovacaoDoVencimento),
});
export type VencimentoParaEditar = z.infer<typeof VencimentoParaEditar>;

/** Funcionários do select: ativos, mais o atual inativo marcado (DR114, DR130). */
export const OpcoesVencimento = z.object({ funcionarios: z.array(OpcaoRh) });
export type OpcoesVencimento = z.infer<typeof OpcoesVencimento>;

/** Evento que o vencimento cria ou atualiza na agenda (syncToSchedule, RHB14). */
export const EVENTO_DO_VENCIMENTO = {
  prefixoTitulo: 'Vencimento: ',
  cor: '#dc3545',
  tipo: 'vencimento',
} as const;

/** Janela do aviso de conselho regional (cron/check_expirations.php:134). */
export const DIAS_AVISO_CONSELHO = 30;

/**
 * Relatório do passo `vencimentos` da rotina (§21.4): só números e ids
 * (decisão de 23/12/2026, item 2). Nada de nome, título ou e-mail.
 */
export const RelatorioVencimentosRh = z.object({
  proximos: z.number().int().nonnegative(),
  vencidos: z.number().int().nonnegative(),
  conselhos: z.number().int().nonnegative(),
  notificacoes: z.number().int().nonnegative(),
  emails: z.number().int().nonnegative(),
  /** Linhas que outra rodada (ou o PHP) já tinha marcado entre a leitura e a reserva (XR104). */
  ignoradosPorMarca: z.number().int().nonnegative(),
  comErro: z.number().int().nonnegative(),
  idsMarcados: z.array(IdRegistro),
});
export type RelatorioVencimentosRh = z.infer<typeof RelatorioVencimentosRh>;

/** Limites da parte (b) (tetos explícitos do app, padrão XR13 da parte a). */
export const LIMITES_PARTE_B = {
  /** app: teto dos dias de alerta (coluna INT; o PHP não limita). */
  diasAlertaMaximo: 3650,
  /** app: teto de linhas do CSV de vencimentos (DR102). */
  linhasCsvVencimentos: 20_000,
  /** app: intervalo máximo do feed da agenda (DR131). */
  diasFeedAgenda: 62,
  /** app: teto de eventos por pedido do feed da agenda (DR131). */
  eventosFeedAgenda: 2000,
  /** Solicitações de vacina por lista (M/VaccineRequest.php:126). */
  solicitacoesVacina: 300,
  /** Mensagem da solicitação de vacina (C/VaccineController.php:217-234). */
  caracteresMensagemVacina: 2000,
} as const;
