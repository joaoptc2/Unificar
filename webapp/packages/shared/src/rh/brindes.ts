/**
 * Contratos dos brindes e resgates, parte (d) (docs/porte-rh-parte-d.md,
 * RHD18, RHD29-RHD37): status e selos de M/RewardRedemption.php, as
 * transições de C/RewardController.php:166-173, o formulário do brinde e as
 * respostas com tetos (XR306, XR318).
 */
import { z } from 'zod';
import { stringRh } from './comum';

/** ENUM `rh_reward_redemptions.status`, na ordem da coluna. */
export const STATUS_RESGATE = ['pendente', 'aprovada', 'entregue', 'rejeitada', 'cancelada'] as const;
export type StatusResgate = (typeof STATUS_RESGATE)[number];

/** RewardRedemption::STATUS (M/RewardRedemption.php:14-20). */
export const ROTULOS_STATUS_RESGATE: Record<StatusResgate, string> = {
  pendente: 'Pendente',
  aprovada: 'Aprovada',
  entregue: 'Entregue',
  rejeitada: 'Rejeitada',
  cancelada: 'Cancelada',
};
export const SELOS_STATUS_RESGATE: Record<StatusResgate, string> = {
  pendente: 'bg-warning text-dark',
  aprovada: 'bg-primary',
  entregue: 'bg-success',
  rejeitada: 'bg-danger',
  cancelada: 'bg-secondary',
};

export const ACOES_RESGATE = ['aprovar', 'rejeitar', 'cancelar', 'entregar'] as const;
export type AcaoResgate = (typeof ACOES_RESGATE)[number];

/** Transições (C/RewardController.php:166-170). */
export const TRANSICOES_RESGATE: Partial<Record<StatusResgate, Partial<Record<AcaoResgate, StatusResgate>>>> =
  {
    pendente: { aprovar: 'aprovada', rejeitar: 'rejeitada', cancelar: 'cancelada' },
    aprovada: { entregar: 'entregue', rejeitar: 'rejeitada', cancelar: 'cancelada' },
  };

/** Próximo status, ou null ("Ação inválida para o status atual."). */
export function proximoStatusDoResgate(status: string, acao: string): StatusResgate | null {
  const tem = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  if (!tem(TRANSICOES_RESGATE, status)) return null;
  const porAcao = TRANSICOES_RESGATE[status as StatusResgate] ?? {};
  return tem(porAcao, acao) ? (porAcao[acao as AcaoResgate] ?? null) : null;
}

/** Palavra do aviso ao funcionário (C/RewardController.php:211). */
export const SITUACAO_DO_AVISO_DE_RESGATE: Record<
  'aprovada' | 'entregue' | 'rejeitada' | 'cancelada',
  string
> = {
  aprovada: 'aprovado',
  entregue: 'entregue',
  rejeitada: 'recusado',
  cancelada: 'cancelado',
};

export const TETOS_BRINDES = {
  nome: 150,
  resposta: 1000,
  imagemBytes: 5 * 1024 * 1024,
  listaResgates: 300,
  descricaoNoCatalogo: 120,
} as const;
export const EXTENSOES_IMAGEM_BRINDE = ['jpg', 'jpeg', 'png'] as const;

const cabe = (n: number) => (s: string) => [...s].length <= n;
const tetoMsg = (n: number) => `O texto passa do limite de ${n} caracteres.`;
const marcado = (v: unknown) => v === true || v === '1' || v === 'on' || v === 'true';
const MSG_NOME_CUSTO = 'Informe o nome e o custo em pontos (maior que zero).';

/** Campos do formulário (multipart; C/RewardController.php:95-116). */
export const BrindeEntrada = z.strictObject({
  nome: z
    .string()
    .max(TETOS_BRINDES.nome * 4 + 64)
    .transform(stringRh)
    .refine((s) => s !== '', { error: MSG_NOME_CUSTO })
    .refine(cabe(TETOS_BRINDES.nome), { error: tetoMsg(TETOS_BRINDES.nome) }),
  custo: z.coerce
    .number({ error: MSG_NOME_CUSTO })
    .int({ error: MSG_NOME_CUSTO })
    .min(1, { error: MSG_NOME_CUSTO }),
  /** Sanitize::post('description') ?: null; o teto é o da coluna TEXT (65 535 bytes, na rota). */
  descricao: z.string().max(65_535).transform(stringRh).default(''),
  /** Vazio = ilimitado (NULL); negativo vira 0 (`max(0, …)`). */
  estoque: z.preprocess(
    (v) => (v === undefined || v === null || (typeof v === 'string' && v.trim() === '') ? null : v),
    z.coerce
      .number()
      .int()
      .transform((n) => Math.max(0, n))
      .nullable(),
  ),
  ativo: z.preprocess(marcado, z.boolean()),
  removerImagem: z.preprocess(marcado, z.boolean()),
});
export type BrindeEntrada = z.infer<typeof BrindeEntrada>;

export const RespostaResgateEntrada = z.strictObject({
  acao: z.enum(ACOES_RESGATE),
  resposta: z
    .string()
    .max(TETOS_BRINDES.resposta * 4 + 64)
    .transform(stringRh)
    .refine(cabe(TETOS_BRINDES.resposta), { error: tetoMsg(TETOS_BRINDES.resposta) })
    .default(''),
});
export type RespostaResgateEntrada = z.infer<typeof RespostaResgateEntrada>;

/** O resgate não recebe campos (XR318: sem `notes`). */
export const ResgateEntrada = z.strictObject({});

/** Filtro de status dos resgates (`Sanitize::get('status')`): fora da lista, nenhuma linha (como o PHP). */
export const FiltroResgates = z.object({
  status: z.string().max(64).optional().default('').transform(stringRh),
});

/** Item do catálogo do portal (Reward::catalog). */
export const LinhaCatalogo = z.strictObject({
  id: z.number().int(),
  nome: z.string(),
  descricao: z.string().nullable(),
  custo: z.number().int(),
  estoque: z.number().int().nullable(),
  disponivel: z.number().int().nullable(),
  temImagem: z.boolean(),
});
export type LinhaCatalogo = z.infer<typeof LinhaCatalogo>;

/** Resgate na tela de gestão (RewardRedemption::listAll; V/rewards/index.php). */
export const LinhaResgate = z.strictObject({
  id: z.number().int(),
  brindeId: z.number().int(),
  brinde: z.string(),
  pontos: z.number().int(),
  status: z.enum(STATUS_RESGATE),
  resposta: z.string().nullable(),
  observacao: z.string().nullable(),
  criadoEm: z.string(),
  funcionario: z.strictObject({ id: z.number().int(), nome: z.string() }),
  respondidoPor: z.string().nullable(),
  respondidoEm: z.string().nullable(),
});
export type LinhaResgate = z.infer<typeof LinhaResgate>;

/** Resgate na aba Brindes da Minha Área (RewardRedemption::forEmployee; V/my/index.php:337-411). */
export const LinhaResgatePortal = z.strictObject({
  id: z.number().int(),
  brinde: z.string(),
  pontos: z.number().int(),
  status: z.enum(STATUS_RESGATE),
  resposta: z.string().nullable(),
  criadoEm: z.string(),
});
export type LinhaResgatePortal = z.infer<typeof LinhaResgatePortal>;

/** Brinde no catálogo da gestão (Reward::listAll): descrição já cortada como a tela (mb_strimwidth 90). */
export const LinhaBrindeGestao = z.strictObject({
  id: z.number().int(),
  nome: z.string(),
  descricao: z.string().nullable(),
  custo: z.number().int(),
  estoque: z.number().int().nullable(),
  resgatados: z.number().int(),
  pendentes: z.number().int(),
  ativo: z.boolean(),
  temImagem: z.boolean(),
});
export type LinhaBrindeGestao = z.infer<typeof LinhaBrindeGestao>;

/** A tela de gestão (C/RewardController.php:20-34). */
export const GestaoBrindesResposta = z.strictObject({
  resgates: z.array(LinhaResgate),
  brindes: z.array(LinhaBrindeGestao),
  pode: z.strictObject({
    responder: z.boolean(),
    criar: z.boolean(),
    editar: z.boolean(),
    excluir: z.boolean(),
    minhaArea: z.boolean(),
  }),
});
export type GestaoBrindesResposta = z.infer<typeof GestaoBrindesResposta>;

/** O brinde no formulário de edição (V/rewards/form.php). */
export const BrindeParaEditar = z.strictObject({
  id: z.number().int(),
  nome: z.string(),
  descricao: z.string().nullable(),
  custo: z.number().int(),
  estoque: z.number().int().nullable(),
  ativo: z.boolean(),
  temImagem: z.boolean(),
});
export type BrindeParaEditar = z.infer<typeof BrindeParaEditar>;
