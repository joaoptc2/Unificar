/**
 * Contratos das solicitações ao RH, parte (d) (docs/porte-rh-parte-d.md,
 * RHD16, RHD17, RHD22-RHD28): tipos e status de M/EmployeeRequest.php, as
 * entradas com tetos em caracteres (XR306) e valores fechados (XR305).
 */
import { z } from 'zod';
import { stringRh } from './comum';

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
/** Sanitize::post: sem NUL, \r\n → \n e aparado como o PHP (stringRh); o teto vem depois (XR306). */
const texto = (max: number) =>
  z
    .string()
    .max(max * 4 + 64)
    .transform(stringRh)
    .refine(cabe(max), { error: tetoMsg(max) });

export const NovaSolicitacaoEntrada = z.strictObject({
  tipo: z.enum(TIPOS_SOLICITACAO_DO_FORMULARIO),
  assunto: texto(TETOS_SOLICITACAO.assunto).refine((s) => s !== '', {
    error: 'Informe o assunto da solicitação.',
  }),
  corpo: texto(TETOS_SOLICITACAO.corpo).default(''),
});
export type NovaSolicitacaoEntrada = z.infer<typeof NovaSolicitacaoEntrada>;

export const RespostaSolicitacaoEntrada = z.strictObject({
  status: z.enum(STATUS_DA_RESPOSTA),
  resposta: texto(TETOS_SOLICITACAO.resposta).default(''),
});
export type RespostaSolicitacaoEntrada = z.infer<typeof RespostaSolicitacaoEntrada>;

/**
 * Filtros da lista (`Sanitize::get('status')`, `Sanitize::get('type')`): o PHP
 * põe o valor como veio no `WHERE` — fora da lista, nenhuma linha. O app faz
 * o mesmo (a rota devolve a lista vazia), sem recusar o pedido.
 */
export const FiltroSolicitacoes = z.object({
  status: z.string().max(64).optional().default('').transform(stringRh),
  tipo: z.string().max(64).optional().default('').transform(stringRh),
});
export type FiltroSolicitacoes = z.infer<typeof FiltroSolicitacoes>;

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
      aquisitivoInicio: z.string().nullable(),
      aquisitivoFim: z.string().nullable(),
      status: z.string(),
    })
    .nullable(),
});
export type LinhaSolicitacao = z.infer<typeof LinhaSolicitacao>;

/** A lista da tela Solicitações (V/requests/index.php). */
export const ListaSolicitacoesResposta = z.strictObject({
  itens: z.array(LinhaSolicitacao),
  /** requests.respond: o formulário de resposta nas pendentes e em análise. */
  podeResponder: z.boolean(),
  /** my.view: o link "Minhas solicitações (portal)". */
  podeMinhaArea: z.boolean(),
});
export type ListaSolicitacoesResposta = z.infer<typeof ListaSolicitacoesResposta>;

/**
 * Linha da aba Solicitações da Minha Área (EmployeeRequest::forEmployee e
 * V/my/index.php:210-245): o portal não mostra o texto da solicitação, só o
 * assunto, a resposta e as férias ligadas.
 */
export const LinhaSolicitacaoPortal = z.strictObject({
  id: z.number().int(),
  tipo: z.enum(TIPOS_SOLICITACAO),
  assunto: z.string(),
  status: z.enum(STATUS_SOLICITACAO),
  resposta: z.string().nullable(),
  respondidoPor: z.string().nullable(),
  criadoEm: z.string(),
  ferias: z
    .strictObject({
      inicio: z.string().nullable(),
      fim: z.string().nullable(),
      dias: z.number().int(),
      status: z.string(),
    })
    .nullable(),
});
export type LinhaSolicitacaoPortal = z.infer<typeof LinhaSolicitacaoPortal>;
