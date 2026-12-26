/**
 * Contratos da agenda do RH, parte (b): o feed de eventos do mês (o PHP
 * servia o FullCalendar; o app usa a grade do mês da Manutenção, DR112), o
 * compromisso manual (novo, edição e exclusão) e as opções do formulário.
 * Requisitos RHB28-RHB33 de docs/porte-rh.md.
 *
 * A agenda nunca mostra CID nem texto clínico (XR2, XR4, XR29 da parte a):
 * os eventos de afastamento já chegam sem CID e o app não acrescenta dado
 * de saúde a título ou descrição (RHB33).
 */
import { z } from 'zod';
import {
  CampoData,
  CampoInteiro,
  CampoMarcado,
  CARACTERES_MAX_TEXTO,
  DataBanco,
  enumOuVazio,
  IdRegistro,
  OpcaoRh,
  stringRh,
  textoRh,
} from './comum';
import { LIMITES_PARTE_B } from './vencimentos';

/** ENUM `rh_schedules.event_type`, com os rótulos do formulário (V/schedules/form.php:33). */
export const TIPOS_EVENTO_AGENDA = ['compromisso', 'vencimento', 'reuniao', 'treinamento', 'outro'] as const;
export type TipoEventoAgenda = (typeof TIPOS_EVENTO_AGENDA)[number];
export const ROTULOS_TIPO_EVENTO_AGENDA: Record<TipoEventoAgenda, string> = {
  compromisso: 'Compromisso',
  vencimento: 'Vencimento',
  reuniao: 'Reunião',
  treinamento: 'Treinamento',
  outro: 'Outro',
};

/** Cor padrão do evento (coluna `color` e C/ScheduleController.php:198). */
export const COR_PADRAO_AGENDA = '#0d6efd';

/** `#rrggbb` (o `<input type="color">` só manda isso; a coluna tem 7 caracteres). */
export const CorHex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** "HH:MM" ou "HH:MM:SS" de um relógio de 24 horas (TIME do MariaDB). */
export const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/**
 * Intervalo do feed (RHB29): o PHP aceitava qualquer intervalo; o app põe o
 * teto de LIMITES_PARTE_B.diasFeedAgenda (DR131). O fim é inclusivo
 * (`event_date BETWEEN inicio AND fim`).
 */
export const IntervaloAgenda = z
  .object({ inicio: DataBanco, fim: DataBanco })
  .refine((v) => v.inicio <= v.fim, { message: 'O início deve ser antes do fim.' })
  .refine(
    (v) =>
      (Date.UTC(+v.fim.slice(0, 4), +v.fim.slice(5, 7) - 1, +v.fim.slice(8, 10)) -
        Date.UTC(+v.inicio.slice(0, 4), +v.inicio.slice(5, 7) - 1, +v.inicio.slice(8, 10))) /
        86_400_000 <=
      LIMITES_PARTE_B.diasFeedAgenda,
    { message: `Intervalo de até ${LIMITES_PARTE_B.diasFeedAgenda} dias.` },
  );
export type IntervaloAgenda = z.infer<typeof IntervaloAgenda>;

/**
 * Evento do feed (C/ScheduleController.php:33-73): o título leva " — {nome}"
 * quando há funcionário (DR113: quem tem `schedules.view` vê o nome); sem
 * hora, é do dia inteiro. `podeEditar` é `schedules.edit` de quem pediu.
 */
export const EventoAgenda = z.object({
  id: IdRegistro,
  titulo: z.string(),
  data: DataBanco,
  /** "HH:MM" ou null (dia inteiro). */
  inicio: z.string().nullable(),
  fim: z.string().nullable(),
  diaInteiro: z.boolean(),
  cor: z.string(),
  tipo: z.string(),
  descricao: z.string().nullable(),
  funcionario: z.string().nullable(),
});
export type EventoAgenda = z.infer<typeof EventoAgenda>;

export const EventosAgendaResposta = z.object({
  eventos: z.array(EventoAgenda),
  /** true quando o teto de LIMITES_PARTE_B.eventosFeedAgenda cortou a lista. */
  cortado: z.boolean(),
});
export type EventosAgendaResposta = z.infer<typeof EventosAgendaResposta>;

/** Hora opcional do formulário: vazio vira null; fora do formato fica como veio, e o servidor recusa (XR114). */
const CampoHora = z
  .union([z.string().max(20), z.null()])
  .optional()
  .transform((v) => {
    const t = stringRh(v ?? '');
    return t === '' ? null : t;
  });

/**
 * Compromisso (getFormData, C/ScheduleController.php:188-200): funcionário
 * 0 vira "Geral"; tipo vazio vira `compromisso`; cor vazia vira a padrão.
 * Título e data obrigatórios ("Preencha os campos obrigatórios.") também na
 * edição (XR114); hora e cor fora do formato e tipo fora da lista são 422.
 */
export const CompromissoEntrada = z.object({
  employee_id: CampoInteiro,
  title: textoRh(200),
  description: textoRh(CARACTERES_MAX_TEXTO),
  event_date: CampoData,
  event_time: CampoHora,
  end_time: CampoHora,
  event_type: enumOuVazio(TIPOS_EVENTO_AGENDA),
  color: z
    .union([z.string().max(20), z.null()])
    .optional()
    .transform((v) => {
      const t = stringRh(v ?? '');
      return t === '' ? COR_PADRAO_AGENDA : t;
    }),
  /**
   * Caixa "Termina no dia seguinte" (só do app, XR133): confirma que o fim
   * igual ou antes do início é de propósito — o compromisso passa da
   * meia-noite. Não é gravada: a ordem das horas já diz isso.
   */
  dia_seguinte: CampoMarcado,
});
export type CompromissoEntrada = z.infer<typeof CompromissoEntrada>;

/**
 * Com as duas horas, fim igual ou antes do início = o compromisso termina no
 * dia seguinte (passa da meia-noite; com as horas iguais, 24 h, como a escala
 * de 24 h, fid1-02). É assim que o app lê e mostra o compromisso: o PHP grava
 * qualquer ordem (PDR126) e o FullCalendar dele não mostrava o fim do dia
 * seguinte (PDR131). Compara HH:MM.
 */
export function terminaNoDiaSeguinte(inicio: string | null, fim: string | null): boolean {
  return !!inicio && !!fim && fim.slice(0, 5) <= inicio.slice(0, 5);
}

/**
 * web1-07 (XR127, revista na correção das correções, XR133): o fim igual ou
 * antes do início só é aceito com a confirmação "Termina no dia seguinte" —
 * pega o "15:00 – 09:00" digitado por engano sem recusar o compromisso que
 * passa da meia-noite (23:00 – 00:30), que o PHP grava e o app mostrava.
 */
export function ordemDoCompromissoValida(
  inicio: string | null,
  fim: string | null,
  diaSeguinte = false,
): boolean {
  return diaSeguinte || !terminaNoDiaSeguinte(inicio, fim);
}

/**
 * As horas mudaram em relação ao gravado? (HH:MM; vazio = sem hora). Na
 * edição, a ordem só é conferida quando muda (XR133): o registro antigo com o
 * fim antes do início, como o PHP grava, continua editável no título, no
 * funcionário etc. sem obrigar a mexer nas horas.
 */
export function horasDoCompromissoMudaram(
  gravado: { event_time: string | null; end_time: string | null },
  novo: { event_time: string | null; end_time: string | null },
): boolean {
  const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '');
  return hhmm(gravado.event_time) !== hhmm(novo.event_time) || hhmm(gravado.end_time) !== hhmm(novo.end_time);
}

export const CompromissoParaEditar = z.object({
  id: IdRegistro,
  employee_id: IdRegistro.nullable(),
  title: z.string(),
  description: z.string().nullable(),
  event_date: DataBanco,
  event_time: z.string().nullable(),
  end_time: z.string().nullable(),
  event_type: z.string(),
  color: z.string().nullable(),
});
export type CompromissoParaEditar = z.infer<typeof CompromissoParaEditar>;

/** Funcionários do select: "Geral" + os ativos, mais o atual inativo marcado (DR114). */
export const OpcoesAgenda = z.object({ funcionarios: z.array(OpcaoRh) });
export type OpcoesAgenda = z.infer<typeof OpcoesAgenda>;
