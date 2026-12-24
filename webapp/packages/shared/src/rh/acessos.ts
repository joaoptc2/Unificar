/**
 * Contratos do acesso do funcionário ao portal (EmployeeAccess) e da aba
 * "Acessos dos funcionários" com o reenvio em massa da senha padrão
 * (RHA67-RHA72, RHA90-RHA96 de docs/porte-rh.md). Nenhuma resposta traz
 * senha (XR6); os resultados de rotina e auditoria levam só ids e contagens.
 */
import { z } from 'zod';
import { IdRegistro } from './comum';

/** Motivos de ficar de fora do reenvio, NA ORDEM do PHP (EmployeeAccess.php:240-250). */
export const MOTIVOS_FORA_DO_REENVIO = {
  ja_custo_12: 'Senha já gravada com custo 12, o do formato atual (entram só com "todas as contas")',
  administrador:
    'Administradores globais (trocam a própria senha: senha de administrador não pode ser a data de nascimento)',
  conta_anonimizada: 'Contas anonimizadas pela LGPD',
  conta_inativa: 'Contas desativadas',
  funcionario_desligado: 'Funcionário desligado',
  funcionario_afastado: 'Funcionário afastado (redefinir na ficha quando voltar)',
  conta_so_moodle: 'Conta só do Moodle, sem senha do portal',
  login_diferente_do_cpf:
    'Login diferente do CPF do funcionário (redefinir na ficha e avisar qual é o login)',
  sem_nascimento_valido: 'Sem data de nascimento válida (corrigir o cadastro e redefinir na ficha)',
} as const;
export type MotivoForaDoReenvio = keyof typeof MOTIVOS_FORA_DO_REENVIO;
export const MOTIVOS_EM_ORDEM = Object.keys(MOTIVOS_FORA_DO_REENVIO) as MotivoForaDoReenvio[];

/** Palavra digitada para confirmar (REENVIO_CONFIRMACAO); conferida com trim + maiúsculas do PHP. */
export const CONFIRMACAO_REENVIO = 'REENVIAR';

/** Prefixos que contam como custo 12 (REENVIO_PREFIXOS_CUSTO_12). */
export const PREFIXOS_CUSTO_12 = ['$2y$12$', '$2a$12$', '$2b$12$'] as const;

/** Resultado de EmployeeAccess::ensure (status do PHP) para a tela. */
export const ResultadoAcesso = z.object({
  status: z.enum(['created', 'exists', 'linked', 'error']),
  mensagem: z.string(),
});
export type ResultadoAcesso = z.infer<typeof ResultadoAcesso>;

/** Vincular conta existente (link_user): o select lista só contas não administradoras (XR10). */
export const VincularUsuarioEntrada = z.object({
  user_id: z.coerce.number().int().nonnegative().max(4294967295),
});
export type VincularUsuarioEntrada = z.infer<typeof VincularUsuarioEntrada>;

/** Linha da aba (overview, EmployeeAccess.php:655-669): funcionários ativos e não anonimizados. */
export const LinhaAcesso = z.object({
  funcionarioId: IdRegistro,
  nome: z.string(),
  /** O e-mail da conta embaixo do nome (o substituto não aparece). */
  email: z.string().nullable(),
  departamento: z.string().nullable(),
  login: z.string().nullable(),
  contaAtiva: z.boolean().nullable(),
  ultimoAcesso: z.string().nullable(),
  trocaObrigatoria: z.boolean().nullable(),
});
export type LinhaAcesso = z.infer<typeof LinhaAcesso>;

export const VisaoGeralAcessos = z.object({
  linhas: z.array(LinhaAcesso),
  comAcesso: z.number().int().nonnegative(),
  semAcesso: z.number().int().nonnegative(),
  podeGerenciar: z.boolean(),
});
export type VisaoGeralAcessos = z.infer<typeof VisaoGeralAcessos>;

/** Resultado do "criar para todos" (create_all): só contagens e as primeiras 5 mensagens. */
export const ResultadoCriarTodos = z.object({
  criados: z.number().int().nonnegative(),
  vinculados: z.number().int().nonnegative(),
  falhas: z.number().int().nonnegative(),
  mensagens: z.array(z.string()).max(5),
});
export type ResultadoCriarTodos = z.infer<typeof ResultadoCriarTodos>;

export const EscopoReenvio = z.enum(['padrao', 'todos']);
export type EscopoReenvio = z.infer<typeof EscopoReenvio>;

/** Prévia (GET reenvio): o que será redefinido e o que fica de fora, por motivo, na ordem. */
export const PreviaReenvio = z.object({
  escopo: EscopoReenvio,
  seraoRedefinidas: z.array(z.object({ funcionarioId: IdRegistro, nome: z.string(), login: z.string() })),
  fora: z.array(
    z.object({
      motivo: z.enum(MOTIVOS_EM_ORDEM as [MotivoForaDoReenvio, ...MotivoForaDoReenvio[]]),
      texto: z.string(),
      pessoas: z.array(z.object({ funcionarioId: IdRegistro.nullable(), nome: z.string() })),
    }),
  ),
  semVinculoFormatoAntigo: z.number().int().nonnegative(),
  limiteTela: z.number().int().positive(),
  podeGerenciar: z.boolean(),
});
export type PreviaReenvio = z.infer<typeof PreviaReenvio>;

/**
 * Confirmação (POST reenviar). Campo que não é texto vale como inválido (o
 * PHP recusa array sem converter); `esperado` só com dígitos, senão -1.
 */
export const ReenvioEntrada = z.object({
  escopo: z
    .union([z.string(), z.array(z.unknown())])
    .optional()
    .transform((v) => (v === 'todos' ? 'todos' : 'padrao')),
  confirmacao: z
    .union([z.string().max(100), z.array(z.unknown()), z.number()])
    .optional()
    .transform((v) => (typeof v === 'string' ? v : '')),
  esperado: z
    .union([z.string().max(20), z.array(z.unknown()), z.number()])
    .optional()
    .transform((v) => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : -1)),
});
export type ReenvioEntrada = z.infer<typeof ReenvioEntrada>;

export const ReenvioResposta = z.object({
  redefinidas: z.number().int().nonnegative(),
  fora: z.number().int().nonnegative(),
  propriaConta: z.boolean(),
  mensagem: z.string(),
});
export type ReenvioResposta = z.infer<typeof ReenvioResposta>;
