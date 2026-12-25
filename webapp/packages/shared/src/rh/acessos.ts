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

/**
 * app (seg1-01 da revisão 1, DR19): o motivo que só o app tem, depois dos do
 * PHP — a conta tem permissões além do perfil de funcionário que quem executa
 * o reenvio não tem (redefinir a senha dela entregaria essas permissões a
 * quem sabe a data de nascimento).
 */
export const MOTIVO_FORA_SO_DO_APP = {
  permissoes_alem_de_quem_age:
    'Contas com permissões que você não tem (quem tem essas permissões, ou o administrador, redefine na ficha)',
} as const;
export type MotivoDaPrevia = MotivoForaDoReenvio | keyof typeof MOTIVO_FORA_SO_DO_APP;
/** Os motivos da prévia, na ordem: os do PHP e o do app por último. */
export const MOTIVOS_DA_PREVIA = [
  ...MOTIVOS_EM_ORDEM,
  ...(Object.keys(MOTIVO_FORA_SO_DO_APP) as (keyof typeof MOTIVO_FORA_SO_DO_APP)[]),
] as MotivoDaPrevia[];
export const TEXTOS_DA_PREVIA: Record<MotivoDaPrevia, string> = {
  ...MOTIVOS_FORA_DO_REENVIO,
  ...MOTIVO_FORA_SO_DO_APP,
};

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

/**
 * Vincular conta existente (link_user): o select lista só contas não
 * administradoras (XR10). `confirmar` (app, seg1-01/DR19): a conta com
 * permissões ou grupos além do perfil de funcionário, ou desativada, só é
 * vinculada por quem gerencia os acessos e com a confirmação.
 */
export const VincularUsuarioEntrada = z.object({
  user_id: z.coerce.number().int().nonnegative().max(4294967295),
  confirmar: z.boolean().optional().default(false),
});
export type VincularUsuarioEntrada = z.infer<typeof VincularUsuarioEntrada>;

/** As contas que a ficha oferece para vincular (unlinkedUsers, sem administradores: XR10). */
export const ContasLivres = z.object({
  contas: z.array(
    z.object({
      id: IdRegistro,
      nome: z.string(),
      login: z.string(),
      /** app (DR19): conta com permissões ou grupos além do perfil de funcionário. */
      exigeConfirmacao: z.boolean(),
    }),
  ),
  /** Quem pede gerencia os acessos (employee_access.manage) e pode confirmar o vínculo. */
  podeConfirmar: z.boolean(),
});
export type ContasLivres = z.infer<typeof ContasLivres>;

/** Linha da aba (overview, EmployeeAccess.php:655-669): funcionários ativos e não anonimizados. */
export const LinhaAcesso = z.object({
  funcionarioId: IdRegistro,
  nome: z.string(),
  /** O e-mail da conta embaixo do nome (o substituto não aparece). */
  email: z.string().nullable(),
  departamento: z.string().nullable(),
  /** O login da conta; o login que é o CPF sai mascarado como o CPF da lista (seg1-06, DR16). */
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
  /** Sem o login (que é o CPF): `propriaConta` vem calculado pela sessão (web1-04). */
  seraoRedefinidas: z.array(
    z.object({ funcionarioId: IdRegistro, nome: z.string(), propriaConta: z.boolean() }),
  ),
  fora: z.array(
    z.object({
      motivo: z.enum(MOTIVOS_DA_PREVIA as [MotivoDaPrevia, ...MotivoDaPrevia[]]),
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
