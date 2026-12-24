/**
 * Calendário (M/pages/calendar.php; docs/porte-manutencao.md MA235-MA236).
 */
import { z } from 'zod';
import { LIMITES_GESTAO_MANUTENCAO } from './catalogo';
import { DataBanco } from './comum';

/**
 * `month=AAAA-MM` (MA235): fora do padrão, mês fora de 1-12 ou ano fora de
 * 2000-2100 → nulo (o servidor usa o mês atual de São Paulo).
 */
export const ConsultaCalendario = z.object({
  mes: z
    .unknown()
    .optional()
    .transform((v): string | null => {
      if (typeof v !== 'string') return null;
      const m = /^(\d{4})-(\d{2})$/.exec(v.trim());
      if (!m) return null;
      const ano = Number(m[1]);
      const mes = Number(m[2]);
      const { anoMinimoCalendario, anoMaximoCalendario } = LIMITES_GESTAO_MANUTENCAO;
      if (mes < 1 || mes > 12 || ano < anoMinimoCalendario || ano > anoMaximoCalendario) return null;
      return `${m[1]}-${m[2]}`;
    }),
});
export type ConsultaCalendario = z.input<typeof ConsultaCalendario>;

/** Um evento (MA236): plano ativo ou calibração com `next_date` no mês. */
export const EventoCalendario = z.object({
  data: DataBanco,
  tipo: z.enum(['manutencao', 'calibracao']),
  titulo: z.string(),
});
export type EventoCalendario = z.infer<typeof EventoCalendario>;

export const CalendarioResposta = z.object({
  /** AAAA-MM do mês mostrado. */
  mes: z.string(),
  /** "Dezembro 2026". */
  rotulo: z.string(),
  hoje: DataBanco,
  eventos: z.array(EventoCalendario),
});
export type CalendarioResposta = z.infer<typeof CalendarioResposta>;

/** Nomes dos meses do calendário (M/pages/calendar.php:31-35). */
export const NOMES_MESES_CALENDARIO = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;
