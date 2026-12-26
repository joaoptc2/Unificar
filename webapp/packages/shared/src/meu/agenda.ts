/**
 * Agenda pessoal (modules/meu/pages/agenda.php; docs/porte-meu-espaco.md
 * MS20–MS33): o formulário do compromisso com a normalização do PHP, as
 * vistas e o lembrete.
 */
import { z } from 'zod';
import { cor } from '../aparencia/tokens';
import { intCastPhp } from '../rh/comum';
import {
  CampoAparado,
  CampoMarcadoMeu,
  CampoMeu,
  DataBanco,
  DataHoraBanco,
  IdRegistro,
  LIMITES_MEU,
  bytesUtf8,
  cortarCaracteres,
  cortarOuNulo,
  textoDoCampo,
  vazioPhp,
} from './comum';
import { MENSAGENS_MEU, NOVAS_MENSAGENS_MEU } from './mensagens';

/** Vistas da agenda; sem vista (ou `semana=` antigo) cai no mês (MS21). */
export const VISOES_AGENDA = ['mes', 'semana', 'ano'] as const;
export type VisaoAgenda = (typeof VISOES_AGENDA)[number];

/** Lembretes aceitos, em minutos antes do início (agenda.php:45-46). */
export const LEMBRETES_AGENDA = [
  { minutos: 0, rotulo: 'Sem lembrete' },
  { minutos: 10, rotulo: '10 min antes' },
  { minutos: 30, rotulo: '30 min antes' },
  { minutos: 60, rotulo: '1 hora antes' },
  { minutos: 1440, rotulo: '1 dia antes' },
] as const;
const MINUTOS_LEMBRETE: readonly number[] = LEMBRETES_AGENDA.map((l) => l.minutos);

/** Cor padrão do seletor (agenda.php, campo Cor). */
export const COR_PADRAO_EVENTO = '#0d5c8f';

/** Consulta da agenda: vista e referência (AAAA-MM-DD; inválida → hoje). */
export const ConsultaAgenda = z.object({
  vista: z.string().max(10).optional(),
  ref: z.string().max(20).optional(),
  /** Endereço antigo `semana=AAAA-MM-DD` → vista semana. */
  semana: z.string().max(20).optional(),
});
export type ConsultaAgenda = z.infer<typeof ConsultaAgenda>;

/** O compromisso como o formulário manda (mesmos nomes do POST do PHP). */
export const EventoEntrada = z.object({
  titulo: CampoAparado,
  dia: CampoAparado,
  dia_inteiro: CampoMarcadoMeu,
  hora_inicio: CampoAparado,
  hora_fim: CampoAparado,
  local: CampoAparado,
  cor: CampoMeu,
  descricao: CampoAparado,
  lembrete_min: CampoMeu,
});
export type EventoEntrada = z.infer<typeof EventoEntrada>;

/** Valores prontos para gravar em meu_eventos (as colunas do INSERT do PHP). */
export interface EventoNormalizado {
  titulo: string;
  descricao: string | null;
  local: string | null;
  inicio: string;
  fim: string;
  diaInteiro: 0 | 1;
  cor: string | null;
  lembreteMin: number | null;
  lembreteEm: string | null;
}

export type ResultadoEvento = { ok: true; valores: EventoNormalizado } | { ok: false; erro: string };

function diaValido(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (a < 1000 || mes < 1 || mes > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(a, mes, 0)).getUTCDate();
}

/** HH:MM de 00:00 a 23:59 (o PHP concatenava qualquer texto; XMS3). */
export function horaValida(h: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(h);
}

/** Soma minutos a 'AAAA-MM-DD HH:MM:SS' sem fuso (relógio de parede de São Paulo, sem horário de verão desde 2019). */
export function somarMinutos(dataHora: string, minutos: number): string {
  const [d, h] = dataHora.split(' ') as [string, string];
  const [a, m, dia] = d.split('-').map(Number) as [number, number, number];
  const [hh, mm, ss] = h.split(':').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(a, m - 1, dia, hh, mm + minutos, ss));
  return t.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Normalização do POST criar/editar (agenda.php:23-50): título obrigatório e
 * dia válido ("Informe ao menos o título e o dia."); horas vazias → 08:00 e
 * 09:00; dia inteiro → 00:00:00 a 23:59:59; fim ≤ início fora do dia inteiro
 * → fim no dia seguinte (plantão); cor por Tokens::color (inválida → sem
 * cor); local cortado em 200; lembrete fora da lista → 0; lembrete_em =
 * início − minutos.
 *
 * Divergências (XMS3): o dia aceita só AAAA-MM-DD de calendário real (o
 * strtotime aceitava "amanhã" e rolava 30/02 para março); hora fora de HH:MM
 * é recusada (o PHP gravava lixo ou dava erro do banco); descrição acima de
 * 65 535 bytes é recusada (o banco recusava com erro).
 */
export function normalizarEvento(e: EventoEntrada): ResultadoEvento {
  const titulo = e.titulo;
  if (titulo === '' || !diaValido(e.dia)) return { ok: false, erro: MENSAGENS_MEU.informeTituloEDia };
  const inteiro = e.dia_inteiro;
  const hIni = vazioPhp(e.hora_inicio) ? '08:00' : e.hora_inicio;
  const hFim = vazioPhp(e.hora_fim) ? '09:00' : e.hora_fim;
  if (!inteiro && (!horaValida(hIni) || !horaValida(hFim))) {
    return { ok: false, erro: NOVAS_MENSAGENS_MEU.horaInvalida };
  }
  const inicio = inteiro ? `${e.dia} 00:00:00` : `${e.dia} ${hIni}:00`;
  let fim = inteiro ? `${e.dia} 23:59:59` : `${e.dia} ${hFim}:00`;
  if (!inteiro && fim <= inicio) fim = somarMinutos(fim, 24 * 60);
  const corLida = cor(textoDoCampo(e.cor), '');
  const lido = intCastPhp(textoDoCampo(e.lembrete_min));
  const lembrete = MINUTOS_LEMBRETE.includes(lido) ? lido : 0;
  if (bytesUtf8(e.descricao) > LIMITES_MEU.bytesTexto) {
    return { ok: false, erro: NOVAS_MENSAGENS_MEU.textoLongoDemais };
  }
  return {
    ok: true,
    valores: {
      titulo: cortarCaracteres(titulo, LIMITES_MEU.caracteresTitulo),
      descricao: vazioPhp(e.descricao) ? null : e.descricao,
      local: cortarOuNulo(e.local, LIMITES_MEU.caracteresLocal),
      inicio,
      fim,
      diaInteiro: inteiro ? 1 : 0,
      cor: corLida === '' ? null : corLida,
      lembreteMin: lembrete > 0 ? lembrete : null,
      lembreteEm: lembrete > 0 ? somarMinutos(inicio, -lembrete) : null,
    },
  };
}

/** Compromisso como a API devolve (só do dono; MS3). */
export const EventoResposta = z.object({
  id: IdRegistro,
  titulo: z.string(),
  descricao: z.string().nullable(),
  local: z.string().nullable(),
  inicio: DataHoraBanco,
  fim: DataHoraBanco,
  diaInteiro: z.boolean(),
  cor: z.string().nullable(),
  lembreteMin: z.number().int().nullable(),
  lembreteEm: DataHoraBanco.nullable(),
});
export type EventoResposta = z.infer<typeof EventoResposta>;

/** Período pedido: os compromissos que TOCAM o intervalo (inicio ≤ até e fim ≥ de; meu_eventos). */
export const AgendaResposta = z.object({
  vista: z.enum(VISOES_AGENDA),
  ref: DataBanco,
  de: DataHoraBanco,
  ate: DataHoraBanco,
  rotulo: z.string(),
  totalNoPeriodo: z.number().int().nonnegative(),
  eventos: z.array(EventoResposta),
});
export type AgendaResposta = z.infer<typeof AgendaResposta>;
