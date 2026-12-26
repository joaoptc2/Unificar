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
