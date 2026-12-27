/**
 * Contratos do painel (Dashboard) do RH, parte (d) (docs/porte-rh-parte-d.md,
 * RHD38-RHD43): o registro de blocos (DR303) com a política de cache de cada
 * um (DR308) e o rótulo do mês dos gráficos.
 */
import { z } from 'zod';
import type { ParteDoRh } from './minhaArea';

/**
 * `comum`: um valor para todos com `dashboard.view` (chave `rh:painel:global:{dia}`);
 * `proprio`: cache próprio, só para quem tem a chave do bloco;
 * `usuario`: por usuário ou contagem barata fora do cache, nunca guardado.
 */
export const CACHES_PAINEL = ['comum', 'proprio', 'usuario'] as const;
export type CachePainel = (typeof CACHES_PAINEL)[number];

export interface BlocoPainel {
  readonly id: string;
  readonly perm: string | null;
  readonly cache: CachePainel;
  readonly parte: ParteDoRh;
}

/** Os blocos na ordem da tela (V/dashboard/index.php). */
export const BLOCOS_PAINEL_RH = [
  { id: 'contagem_por_status', perm: null, cache: 'comum', parte: 'd' },
  { id: 'vencidos', perm: null, cache: 'comum', parte: 'd' },
  { id: 'vagas_abertas', perm: null, cache: 'comum', parte: 'c' },
  { id: 'vacinas', perm: 'vaccines.view', cache: 'proprio', parte: 'd' },
  { id: 'validacoes_vacina', perm: 'vaccines.view', cache: 'usuario', parte: 'd' },
  { id: 'denuncias_abertas', perm: 'complaints.view', cache: 'usuario', parte: 'c' },
  { id: 'por_departamento', perm: null, cache: 'comum', parte: 'd' },
  { id: 'por_contrato', perm: null, cache: 'comum', parte: 'd' },
  { id: 'vencimentos_por_mes', perm: null, cache: 'comum', parte: 'd' },
  { id: 'proximos_vencimentos', perm: null, cache: 'comum', parte: 'd' },
  { id: 'compromissos_hoje', perm: null, cache: 'comum', parte: 'd' },
  { id: 'aniversariantes', perm: null, cache: 'comum', parte: 'c' },
  { id: 'admissoes_30_dias', perm: null, cache: 'comum', parte: 'd' },
  { id: 'notificacoes_nao_lidas', perm: null, cache: 'usuario', parte: 'd' },
  { id: 'candidatos_por_status', perm: null, cache: 'comum', parte: 'c' },
] as const satisfies readonly BlocoPainel[];
export type IdBlocoPainel = (typeof BLOCOS_PAINEL_RH)[number]['id'];

const MESES_CURTOS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

/** Rótulo do mês do gráfico ("Jan/26"; strftime_safe, C/DashboardController.php:142-148). */
export function rotuloMesCurto(anoMes: string): string {
  const [ano = '', mes = ''] = anoMes.split('-');
  return `${MESES_CURTOS[Number(mes) - 1] ?? mes}/${ano.slice(2)}`;
}

export const ResumoPorStatus = z.strictObject({
  ativo: z.number().int(),
  afastado: z.number().int(),
  desligado: z.number().int(),
  total: z.number().int(),
});

/** Linha de "Vencimentos Próximos": o nome entra porque a tela mostra; nada além. */
export const LinhaProximoVencimento = z.strictObject({
  id: z.number().int(),
  funcionarioId: z.number().int(),
  funcionario: z.string(),
  titulo: z.string(),
  vencimento: z.string(),
});

export const LinhaCompromissoHoje = z.strictObject({
  id: z.number().int(),
  hora: z.string().nullable(),
  titulo: z.string(),
  funcionario: z.string().nullable(),
});

/** Uma barra/fatia dos gráficos por departamento e por contrato (o rótulo como o banco guarda). */
export const ContagemRotulada = z.strictObject({ rotulo: z.string().nullable(), total: z.number().int() });

/** Um ponto do gráfico de vencimentos (Core\Datas::meses: começa no dia 1, rótulo "Jan/26"). */
export const VencimentosDoMes = z.strictObject({
  mes: z.string(),
  rotulo: z.string(),
  total: z.number().int(),
});

/** Vaccine::alertCounts (o cartão "Vacinas dos funcionários", só com vaccines.view). */
export const ContagemVacinasPainel = z.strictObject({
  vencida: z.number().int(),
  vencendo: z.number().int(),
  pendente: z.number().int(),
  funcionarios: z.number().int(),
});

// parte (c): início — os blocos da parte (c) (§12.2 de docs/porte-rh-parte-d.md)
/** Uma fatia de "Candidatos por Status": o rótulo já como o PHP mostra (ucfirst, `_` → espaço). */
export const CandidatosDoStatus = z.strictObject({
  status: z.string(),
  rotulo: z.string(),
  total: z.number().int(),
});
/**
 * Um aniversariante do mês (Employee::birthdaysInMonth): o nome, o dia e o
 * setor — nunca o ano de nascimento (o valor vai para o cache comum).
 */
export const AniversarianteDoPainel = z.strictObject({
  nome: z.string(),
  dia: z.number().int().min(1).max(31),
  departamento: z.string().nullable(),
});
// parte (c): fim

/**
 * Os blocos que o usuário pode ver, pelo id do registro (DR303). Ausente: a
 * pessoa não tem a chave do bloco. `vacinas` null: o bloco está
 * indisponível agora — as vagas das leituras pesadas estavam lotadas
 * (carga1-vc-01); a tela mostra o cartão com "Tentar de novo", e o painel
 * abre com os outros blocos. Os da parte (c) — vagas_abertas,
 * candidatos_por_status, aniversariantes e denuncias_abertas — entraram na
 * junção (§12.2 de docs/porte-rh-parte-d.md).
 */
export const BlocosDoPainel = z.strictObject({
  contagem_por_status: ResumoPorStatus.optional(),
  vencidos: z.number().int().optional(),
  vacinas: ContagemVacinasPainel.nullable().optional(),
  validacoes_vacina: z.number().int().optional(),
  por_departamento: z.array(ContagemRotulada).optional(),
  por_contrato: z.array(ContagemRotulada).optional(),
  vencimentos_por_mes: z.array(VencimentosDoMes).optional(),
  proximos_vencimentos: z.array(LinhaProximoVencimento).optional(),
  compromissos_hoje: z.array(LinhaCompromissoHoje).optional(),
  admissoes_30_dias: z.number().int().optional(),
  notificacoes_nao_lidas: z.number().int().optional(),
  // parte (c): início
  vagas_abertas: z.number().int().optional(),
  denuncias_abertas: z.number().int().optional(),
  aniversariantes: z.array(AniversarianteDoPainel).max(10).optional(),
  candidatos_por_status: z.array(CandidatosDoStatus).optional(),
  // parte (c): fim
});
export type BlocosDoPainel = z.infer<typeof BlocosDoPainel>;

/** A resposta de GET /api/rh/painel. */
export const PainelResposta = z.strictObject({
  /** Data e hora do cabeçalho (São Paulo, 'AAAA-MM-DD HH:MM'). */
  agora: z.string(),
  blocos: BlocosDoPainel,
  /** XR313: os links da tela só para quem tem a chave do destino. */
  links: z.strictObject({
    funcionarios: z.boolean(),
    vencimentos: z.boolean(),
    agenda: z.boolean(),
    vacinas: z.boolean(),
    // parte (c): início — o "Ver Todos" dos aniversariantes só com birthdays.view (XR313)
    aniversariantes: z.boolean(),
    // parte (c): fim
  }),
});
export type PainelResposta = z.infer<typeof PainelResposta>;
