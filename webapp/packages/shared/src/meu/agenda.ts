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
  FUSO_MEU,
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

/** Soma minutos a 'AAAA-MM-DD HH:MM:SS' no relógio de parede (sem fuso). */
export function somarMinutos(dataHora: string, minutos: number): string {
  const [d, h] = dataHora.split(' ') as [string, string];
  const [a, m, dia] = d.split('-').map(Number) as [number, number, number];
  const [hh, mm, ss] = h.split(':').map(Number) as [number, number, number];
  return paraTextoUtc(Date.UTC(a, m - 1, dia, hh, mm + minutos, ss));
}

function paraTextoUtc(ms: number): string {
  const t = new Date(ms);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${String(t.getUTCFullYear()).padStart(4, '0')}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())} ${p2(t.getUTCHours())}:${p2(t.getUTCMinutes())}:${p2(t.getUTCSeconds())}`;
}

let formatoSaoPaulo: Intl.DateTimeFormat | null = null;

/** Deslocamento (ms) do relógio de São Paulo no instante dado, com o histórico de horário de verão do tzdata. */
function deslocamentoEmSaoPaulo(ms: number): number {
  formatoSaoPaulo ??= new Intl.DateTimeFormat('en-US', {
    timeZone: FUSO_MEU,
    hourCycle: 'h23',
    era: 'short',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  const p: Record<string, string> = {};
  for (const x of formatoSaoPaulo.formatToParts(new Date(ms))) p[x.type] = x.value;
  const ano = p.era === 'BC' ? 1 - Number(p.year) : Number(p.year);
  const parede = new Date(0);
  parede.setUTCFullYear(ano, Number(p.month) - 1, Number(p.day));
  parede.setUTCHours(Number(p.hour), Number(p.minute), Number(p.second), 0);
  return parede.getTime() - (ms - (((ms % 1000) + 1000) % 1000));
}

/**
 * strtotime('AAAA-MM-DD HH:MM:SS') no fuso de São Paulo, em ms: a hora que
 * não existe (o salto do início do horário de verão) usa o deslocamento de
 * antes do salto, e a hora repetida (o fim) fica com a primeira, como o PHP.
 */
export function instanteEmSaoPaulo(dataHora: string): number {
  const parede = Date.parse(`${dataHora.replace(' ', 'T')}Z`);
  const dia = 86_400_000;
  const candidatos = [
    deslocamentoEmSaoPaulo(parede - dia),
    deslocamentoEmSaoPaulo(parede),
    deslocamentoEmSaoPaulo(parede + dia),
  ]
    .map((d) => parede - d)
    .filter((t) => parede - deslocamentoEmSaoPaulo(t) === t);
  if (candidatos.length > 0) return Math.min(...candidatos);
  return parede - deslocamentoEmSaoPaulo(parede - dia);
}

/** date('Y-m-d H:i:s', t) no fuso de São Paulo. */
export function dataHoraEmSaoPaulo(ms: number): string {
  return paraTextoUtc(ms + deslocamentoEmSaoPaulo(ms));
}

/**
 * date('Y-m-d H:i:s', strtotime(início) − minutos × 60) do PHP (revisão 1,
 * fid1-02): o lembrete é um INSTANTE antes do início, no fuso de São Paulo.
 * Sem horário de verão (desde 2019) é o mesmo que o relógio de parede; num
 * dia de troca do horário (datas antigas, ou se voltar) a conta segue o PHP.
 */
export function lembreteEmComoPhp(inicio: string, minutos: number): string {
  return dataHoraEmSaoPaulo(instanteEmSaoPaulo(inicio) - minutos * 60_000);
}

/** date('Y-m-d H:i:s', strtotime(fim . ' +1 day')) do PHP: o dia seguinte no relógio, a hora do salto resolvida como o PHP. */
export function diaSeguinteComoPhp(dataHora: string): string {
  return dataHoraEmSaoPaulo(instanteEmSaoPaulo(somarMinutos(dataHora, 24 * 60)));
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
  if (!inteiro && fim <= inicio) fim = diaSeguinteComoPhp(fim);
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
      lembreteEm: lembrete > 0 ? lembreteEmComoPhp(inicio, lembrete) : null,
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

/**
 * Compromisso nas listas (agenda e Hoje): sem a descrição (TEXT), que nenhuma
 * das duas mostra — o formulário de edição lê o compromisso inteiro pelo id
 * (revisão 1, carga1-05 estendido: milhares de compromissos com 64 KB de
 * descrição no período davam centenas de MB numa resposta).
 */
export const ItemAgenda = EventoResposta.omit({ descricao: true });
export type ItemAgenda = z.infer<typeof ItemAgenda>;

/** Período pedido: os compromissos que TOCAM o intervalo (inicio ≤ até e fim ≥ de; meu_eventos). */
export const AgendaResposta = z.object({
  vista: z.enum(VISOES_AGENDA),
  /** O dia pedido (ou hoje): âncora dos botões Mês/Semana/Ano. */
  base: DataBanco,
  ref: DataBanco,
  de: DataHoraBanco,
  ate: DataHoraBanco,
  /** Âncoras dos botões anterior e próximo (uma unidade da vista; MS22). */
  anterior: DataBanco,
  proximo: DataBanco,
  rotulo: z.string(),
  totalNoPeriodo: z.number().int().nonnegative(),
  /** Mais compromissos do que o teto da resposta: vieram os primeiros (revisão 2, carga2-02; XMS36). */
  cortado: z.boolean(),
  eventos: z.array(ItemAgenda),
  /** Ids dos compromissos de cada dia da faixa (MS24). */
  porDia: z.record(DataBanco, z.array(IdRegistro)),
});
export type AgendaResposta = z.infer<typeof AgendaResposta>;

/** Nomes dos meses do rótulo da vista mês (agenda.php, $mesesNome). */
export const MESES_AGENDA = [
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

/** Período de uma vista (agenda.php:81-197): a faixa consultada, a âncora, a navegação e o rótulo. */
export interface PeriodoAgenda {
  vista: VisaoAgenda;
  /** O dia pedido (ref válido) ou hoje: a âncora dos botões de vista. */
  base: string;
  /** A âncora que o formulário usa como dia padrão ($refAtual). */
  ref: string;
  de: string;
  ate: string;
  /** Só na vista mês: o mês real, que conta o total ($mesIniTs..$mesFimTs). */
  mesDe: string | null;
  mesAte: string | null;
  anterior: string;
  proximo: string;
  rotulo: string;
}

function somarDiasIso(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

/** strtotime('monday this week'): a segunda da semana ISO (domingo volta seis dias). */
function segundaDaSemana(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return somarDiasIso(iso, -((dia + 6) % 7));
}

function ultimoDoMes(a: number, m: number): string {
  const d = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** strtotime("Y-m-01 ±1 month"): o dia 1 do mês vizinho. */
function primeiroDoMesVizinho(a: number, m: number, delta: number): string {
  const t = new Date(Date.UTC(a, m - 1 + delta, 1));
  return t.toISOString().slice(0, 10);
}

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * A vista e a âncora como o PHP: `semana=` antigo sem `vista` abre a
 * semana; vista desconhecida vira mês; a âncora é `ref` (ou `semana`) só
 * quando é AAAA-MM-DD de calendário real (XMS3), senão hoje.
 */
export function periodoDaAgenda(consulta: ConsultaAgenda, hoje: string): PeriodoAgenda {
  let vista = consulta.vista ?? '';
  if (vista === '' && consulta.semana !== undefined) vista = 'semana';
  const v: VisaoAgenda = (VISOES_AGENDA as readonly string[]).includes(vista)
    ? (vista as VisaoAgenda)
    : 'mes';
  const pedido = consulta.ref ?? consulta.semana ?? '';
  const base = diaValido(pedido) ? pedido : hoje;
  const [a, m] = base.split('-').map(Number) as [number, number, number];
  const ano = String(a).padStart(4, '0');
  if (v === 'semana') {
    const seg = segundaDaSemana(base);
    const dom = somarDiasIso(seg, 6);
    return {
      vista: v,
      base,
      ref: seg,
      de: `${seg} 00:00:00`,
      ate: `${dom} 23:59:59`,
      mesDe: null,
      mesAte: null,
      anterior: somarDiasIso(seg, -7),
      proximo: somarDiasIso(seg, 7),
      rotulo: `${dm(seg)} a ${dm(dom)}`,
    };
  }
  if (v === 'ano') {
    return {
      vista: v,
      base,
      ref: `${ano}-01-01`,
      de: `${ano}-01-01 00:00:00`,
      ate: `${ano}-12-31 23:59:59`,
      mesDe: null,
      mesAte: null,
      anterior: `${String(a - 1).padStart(4, '0')}-01-01`,
      proximo: `${String(a + 1).padStart(4, '0')}-01-01`,
      rotulo: ano,
    };
  }
  const primeiro = `${base.slice(0, 7)}-01`;
  const ultimo = ultimoDoMes(a, m);
  const gradeIni = segundaDaSemana(primeiro);
  const gradeFim = somarDiasIso(segundaDaSemana(ultimo), 6);
  return {
    vista: v,
    base,
    ref: primeiro,
    de: `${gradeIni} 00:00:00`,
    ate: `${gradeFim} 23:59:59`,
    mesDe: `${primeiro} 00:00:00`,
    mesAte: `${ultimo} 23:59:59`,
    anterior: primeiroDoMesVizinho(a, m, -1),
    proximo: primeiroDoMesVizinho(a, m, 1),
    rotulo: `${MESES_AGENDA[m - 1]} de ${ano}`,
  };
}

/**
 * Cada compromisso em TODOS os dias que ele cobre dentro da faixa
 * (agenda.php:132-140): do dia do início (ou do começo da faixa) até o fim
 * (ou o fim da faixa); o dia entra quando a meia-noite dele não passa do fim.
 */
export function distribuirPorDia(
  eventos: readonly { id: number; inicio: string; fim: string }[],
  de: string,
  ate: string,
): Record<string, number[]> {
  const porDia: Record<string, number[]> = {};
  for (const e of eventos) {
    const d = e.inicio > de ? e.inicio : de;
    const f = e.fim < ate ? e.fim : ate;
    for (let dia = d.slice(0, 10); `${dia} 00:00:00` <= f; dia = somarDiasIso(dia, 1)) {
      (porDia[dia] ??= []).push(e.id);
    }
  }
  return porDia;
}

/** Total do período nomeado (agenda.php:171-197): no mês, só os que tocam o mês real. */
export function totalDoPeriodo(
  eventos: readonly { inicio: string; fim: string }[],
  p: Pick<PeriodoAgenda, 'mesDe' | 'mesAte'>,
): number {
  if (p.mesDe === null || p.mesAte === null) return eventos.length;
  return eventos.filter((e) => e.inicio <= p.mesAte! && e.fim >= p.mesDe!).length;
}
