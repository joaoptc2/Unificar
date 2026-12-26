/**
 * Contratos das solicitações ao RH, parte (d) (docs/porte-rh-parte-d.md,
 * RHD16, RHD17, RHD22-RHD28): tipos e status de M/EmployeeRequest.php, as
 * entradas com tetos em caracteres (XR306) e valores fechados (XR305).
 */
import { z } from 'zod';

/** ENUM `rh_requests.type`, na ordem da coluna e de EmployeeRequest::TYPES. */
export const TIPOS_SOLICITACAO = [
  'declaracao',
  'alteracao_cadastral',
  'treinamento',
  'ferias',
  'outro',
] as const;
export type TipoSolicitacao = (typeof TIPOS_SOLICITACAO)[number];
export const ROTULOS_TIPO_SOLICITACAO: Record<TipoSolicitacao, string> = {
  declaracao: 'Declaração',
  alteracao_cadastral: 'Alteração cadastral',
  treinamento: 'Treinamento',
  ferias: 'Férias',
  outro: 'Outro',
};
/** O formulário da Minha Área não oferece "Férias" (V/my/index.php:247-268). */
export const TIPOS_SOLICITACAO_DO_FORMULARIO = [
  'declaracao',
  'alteracao_cadastral',
  'treinamento',
  'outro',
] as const;

/** ENUM `rh_requests.status` e EmployeeRequest::STATUS_LABELS. */
export const STATUS_SOLICITACAO = ['pendente', 'em_analise', 'aprovada', 'rejeitada'] as const;
export type StatusSolicitacao = (typeof STATUS_SOLICITACAO)[number];
export const ROTULOS_STATUS_SOLICITACAO: Record<StatusSolicitacao, string> = {
  pendente: 'Pendente',
  em_analise: 'Em análise',
  aprovada: 'Aprovada',
  rejeitada: 'Rejeitada',
};
/** Status que a resposta aceita (C/RequestController.php:49). */
export const STATUS_DA_RESPOSTA = ['aprovada', 'rejeitada', 'em_analise'] as const;

/** Selo do status (V/my/index.php:19). */
export function classeDoStatusSolicitacao(s: string): string {
  if (s === 'aprovada') return 'bg-success';
  if (s === 'rejeitada') return 'bg-danger';
  if (s === 'em_analise') return 'bg-info text-dark';
  return 'bg-warning text-dark';
}

/** Tetos em caracteres (mb_substr do PHP; no app, 422 acima — XR306). */
export const TETOS_SOLICITACAO = { assunto: 200, corpo: 4000, resposta: 2000, lista: 200 } as const;

const cabe = (n: number) => (s: string) => [...s].length <= n;
const tetoMsg = (n: number) => `O texto passa do limite de ${n} caracteres.`;

export const NovaSolicitacaoEntrada = z.strictObject({
  tipo: z.enum(TIPOS_SOLICITACAO_DO_FORMULARIO),
  assunto: z
    .string()
    .trim()
    .min(1, { error: 'Informe o assunto da solicitação.' })
    .refine(cabe(TETOS_SOLICITACAO.assunto), { error: tetoMsg(TETOS_SOLICITACAO.assunto) }),
  corpo: z
    .string()
    .trim()
    .refine(cabe(TETOS_SOLICITACAO.corpo), { error: tetoMsg(TETOS_SOLICITACAO.corpo) })
    .default(''),
});
export type NovaSolicitacaoEntrada = z.infer<typeof NovaSolicitacaoEntrada>;

export const RespostaSolicitacaoEntrada = z.strictObject({
  status: z.enum(STATUS_DA_RESPOSTA),
  resposta: z
    .string()
    .trim()
    .refine(cabe(TETOS_SOLICITACAO.resposta), { error: tetoMsg(TETOS_SOLICITACAO.resposta) })
    .default(''),
});
export type RespostaSolicitacaoEntrada = z.infer<typeof RespostaSolicitacaoEntrada>;

const vazioComoAusente = (v: unknown) => (v === '' || v === null ? undefined : v);
export const FiltroSolicitacoes = z.object({
  status: z.preprocess(vazioComoAusente, z.enum(STATUS_SOLICITACAO).optional()),
  tipo: z.preprocess(vazioComoAusente, z.enum(TIPOS_SOLICITACAO).optional()),
});

export const LinhaSolicitacao = z.strictObject({
  id: z.number().int(),
  tipo: z.enum(TIPOS_SOLICITACAO),
  assunto: z.string(),
  corpo: z.string().nullable(),
  status: z.enum(STATUS_SOLICITACAO),
  resposta: z.string().nullable(),
  respondidoPor: z.string().nullable(),
  respondidoEm: z.string().nullable(),
  criadoEm: z.string(),
  funcionario: z.strictObject({
    id: z.number().int(),
    nome: z.string(),
    departamento: z.string().nullable(),
  }),
  ferias: z
    .strictObject({
      inicio: z.string().nullable(),
      fim: z.string().nullable(),
      dias: z.number().int(),
      vendidos: z.number().int(),
      aquisitivoInicio: z.string(),
      aquisitivoFim: z.string(),
      status: z.string(),
    })
    .nullable(),
});
export type LinhaSolicitacao = z.infer<typeof LinhaSolicitacao>;
