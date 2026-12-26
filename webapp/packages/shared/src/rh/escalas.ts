/**
 * Contratos das escalas de plantão do RH, parte (b): a semana por setor, o
 * cadastro e a remoção, o pedido e a aprovação de troca (o pedido do
 * funcionário pela Minha Área é tela da parte c), os modelos de turno (só
 * leitura, DR111) e a escala mensal com a impressão. Requisitos
 * RHB44-RHB52 de docs/porte-rh.md.
 */
import { z } from 'zod';
import { LIMITES_RH } from './catalogo';
import {
  CampoData,
  CampoInteiro,
  CARACTERES_MAX_TEXTO,
  DataBanco,
  IdRegistro,
  OpcaoRh,
  stringRh,
  textoRh,
} from './comum';
import { HORA_VALIDA } from './agenda';

/** ENUM `rh_shifts.type`, com os rótulos do formulário (V/shifts/index.php:55). */
export const TIPOS_ESCALA = ['regular', 'extra', 'sobreaviso', 'cobertura'] as const;
export type TipoEscala = (typeof TIPOS_ESCALA)[number];
export const ROTULOS_TIPO_ESCALA: Record<TipoEscala, string> = {
  regular: 'Regular',
  extra: 'Extra',
  sobreaviso: 'Sobreaviso',
  cobertura: 'Cobertura',
};

/** ENUM `rh_shifts.status`, na ordem da coluna. */
export const SITUACOES_ESCALA = [
  'agendado',
  'confirmado',
  'realizado',
  'falta',
  'troca_pendente',
  'trocado',
] as const;
export type SituacaoEscala = (typeof SITUACOES_ESCALA)[number];

/** Selo da lista: `ucfirst` com `_` → espaço (V/shifts/index.php:77). */
export const rotuloSituacaoEscala = (s: string) => {
  const t = s.replaceAll('_', ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Não contam no conflito (Shift::hasConflict, M/Shift.php:37). */
export const SITUACOES_FORA_DO_CONFLITO = ['falta', 'trocado'] as const;
/** app (DR110): só estas podem ter troca pedida. */
export const SITUACOES_QUE_ACEITAM_TROCA = ['agendado', 'confirmado'] as const;

/** Padrões do quadro "Adicionar escala" (V/shifts/index.php:43-44). */
export const HORARIO_PADRAO_ESCALA = { inicio: '07:00', fim: '19:00' } as const;

/** Iniciais dos dias da semana na escala mensal, por `date('N')` 1-7 (V/shifts/monthly.php:10). */
export const INICIAIS_DIA_DA_SEMANA = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'] as const;

const MESES_POR_EXTENSO = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

/** "setembro de 2026" a partir de "2026-09" (mesPorExtenso, C/ShiftController.php:299-305). */
export function mesPorExtenso(mes: string): string {
  const [a, m] = mes.split('-').map((x) => Number.parseInt(x, 10));
  return `${MESES_POR_EXTENSO[(m ?? 0) - 1] ?? ''} de ${a}`;
}

/**
 * Mês da escala mensal (D11; C/ShiftController.php:161-164): `AAAA-MM` com
 * ano ≥ 1900 e mês 1-12; senão vale o mês corrente de São Paulo.
 */
export function mesDaEscala(pedido: unknown, mesCorrente: string): string {
  if (typeof pedido !== 'string') return mesCorrente;
  // O `$` do JavaScript (sem a flag m) só casa no fim do texto: é o `\z` do PHP.
  const m = /^(\d{4})-(\d{2})$/.exec(pedido);
  if (!m || Number(m[1]) < LIMITES_RH.anoMinimo || Number(m[2]) < 1 || Number(m[2]) > 12) {
    return mesCorrente;
  }
  return pedido;
}

// ── Conflito (RHB45; XR112) ─────────────────────────────────────────────

const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
const diaAbsoluto = (data: string) =>
  Date.UTC(+data.slice(0, 4), +data.slice(5, 7) - 1, +data.slice(8, 10)) / 86_400_000;

/**
 * Intervalo absoluto (em minutos) de uma escala; fim antes do início vira o
 * dia seguinte (plantão noturno, XR112), e início igual ao fim é o plantão
 * de 24 horas (07:00–07:00, como o PHP grava; revisão 1, fid1-02).
 */
export function intervaloDaEscala(data: string, inicio: string, fim: string): [number, number] {
  const base = diaAbsoluto(data) * 1440;
  const ini = base + minutos(inicio);
  let f = base + minutos(fim);
  if (f <= ini) f += 1440;
  return [ini, f];
}

/**
 * Duas escalas do mesmo funcionário conflitam se os intervalos se cruzam. O
 * PHP compara só o mesmo dia e só horas (`start < fim AND end > início`),
 * e um plantão 19:00–07:00 não conflita com nada (PDR113); o app considera
 * a virada do dia (XR112). Fora disso, o resultado é o do PHP.
 */
export function escalasConflitam(
  a: { data: string; inicio: string; fim: string },
  b: { data: string; inicio: string; fim: string },
): boolean {
  const [ai, af] = intervaloDaEscala(a.data, a.inicio, a.fim);
  const [bi, bf] = intervaloDaEscala(b.data, b.inicio, b.fim);
  return ai < bf && bi < af;
}

// ── Semana por setor (RHB44) ────────────────────────────────────────────

/**
 * `departamento` (0 = nenhum: a tela pede para escolher) e `semana` (início
 * da semana mostrada; vazio = segunda-feira desta semana em São Paulo; DR132).
 */
export const FiltroSemanaEscalas = z.object({
  departamento: z.coerce.number().int().min(0).max(4294967295).optional().default(0),
  semana: z
    .union([z.string().max(32), z.null()])
    .optional()
    .transform((v) => v ?? ''),
});
export type FiltroSemanaEscalas = z.infer<typeof FiltroSemanaEscalas>;

export const ItemEscala = z.object({
  id: IdRegistro,
  funcionarioId: IdRegistro,
  funcionario: z.string(),
  data: DataBanco,
  inicio: z.string(),
  fim: z.string(),
  /** Nome e cor do modelo, ou null ("-" com a cor cinza). */
  modelo: z.string().nullable(),
  cor: z.string().nullable(),
  tipo: z.string(),
  situacao: z.string(),
});
export type ItemEscala = z.infer<typeof ItemEscala>;

/** Modelo de turno (rh_shift_templates; só leitura, DR111). */
export const ModeloEscala = z.object({
  id: IdRegistro,
  nome: z.string(),
  horasTrabalho: z.number().int(),
  horasDescanso: z.number().int(),
  cor: z.string(),
});
export type ModeloEscala = z.infer<typeof ModeloEscala>;

export const SemanaEscalasResposta = z.object({
  departamento: z.number().int().nonnegative(),
  inicio: DataBanco,
  fim: DataBanco,
  anterior: DataBanco,
  proxima: DataBanco,
  /** Setores ativos e, se a escala mostrada é de um inativo, ele marcado (DR114). */
  departamentos: z.array(OpcaoRh),
  /** Funcionários ativos do setor (o select do "Adicionar escala"). */
  funcionarios: z.array(OpcaoRh),
  modelos: z.array(ModeloEscala),
  escalas: z.array(ItemEscala),
});
export type SemanaEscalasResposta = z.infer<typeof SemanaEscalasResposta>;

/** Hora obrigatória da escala: o servidor recusa fora de HH:MM (XR112). */
const CampoHoraEscala = z
  .union([z.string().max(20), z.null()])
  .optional()
  .transform((v) => stringRh(v ?? ''));

/**
 * Entrada do "Adicionar escala" (store, C/ShiftController.php:31-59):
 * funcionário, data, início e fim obrigatórios; setor e modelo 0 viram
 * nulos; tipo vazio vira `regular`. O app recusa tipo fora da lista e
 * horários inválidos ou iguais (XR112), e funcionário fora do setor ou
 * inativo (DR115).
 */
export const EscalaEntrada = z.object({
  employee_id: CampoInteiro,
  shift_date: CampoData,
  start_time: CampoHoraEscala,
  end_time: CampoHoraEscala,
  department_id: CampoInteiro,
  template_id: CampoInteiro,
  type: z
    .union([z.string().max(LIMITES_RH.caracteresFiltro), z.null()])
    .optional()
    .transform((v) => {
      const t = stringRh(v ?? '');
      return t === '' ? 'regular' : t;
    }),
  notes: textoRh(CARACTERES_MAX_TEXTO),
});
export type EscalaEntrada = z.infer<typeof EscalaEntrada>;

/** Hora no formato da escala (HH:MM ou HH:MM:SS). */
export const horaDeEscalaValida = (h: string) => HORA_VALIDA.test(h);

/**
 * Pedido de troca (swap, C/ShiftController.php:74-86): `swap_employee_id` é
 * o FUNCIONÁRIO que assume (a coluna `swap_with_id` guarda o id dele). O
 * app confere dono, situação e colega (XR111, DR110).
 */
export const PedidoTrocaEscalaEntrada = z.object({ swap_employee_id: CampoInteiro });
export type PedidoTrocaEscalaEntrada = z.infer<typeof PedidoTrocaEscalaEntrada>;

// ── Escala mensal (RHB50) ───────────────────────────────────────────────

export const FiltroEscalaMensal = z.object({
  mes: z.string().max(32).optional(),
  /** 0 = todos os setores. */
  departamento: z.coerce.number().int().min(0).max(4294967295).optional().default(0),
});
export type FiltroEscalaMensal = z.infer<typeof FiltroEscalaMensal>;

/** Célula: P (plantão), F (férias), A (afastado) ou null (folga); prioridade P > F > A. */
export const CelulaEscalaMensal = z
  .discriminatedUnion('tipo', [
    z.object({
      tipo: z.literal('P'),
      cor: z.string(),
      inicio: z.string(),
      fim: z.string(),
      /** Nome do modelo ou "" ("Plantão" no title). */
      modelo: z.string(),
      situacao: z.string(),
    }),
    z.object({ tipo: z.literal('F') }),
    z.object({ tipo: z.literal('A') }),
  ])
  .nullable();
export type CelulaEscalaMensal = z.infer<typeof CelulaEscalaMensal>;

export const LinhaEscalaMensal = z.object({
  funcionarioId: IdRegistro,
  funcionario: z.string(),
  afastado: z.boolean(),
  departamento: z.string().nullable(),
  /** Uma por dia do mês, na ordem. */
  celulas: z.array(CelulaEscalaMensal),
  totais: z.object({ P: z.number().int(), F: z.number().int(), A: z.number().int() }),
});
export type LinhaEscalaMensal = z.infer<typeof LinhaEscalaMensal>;

export const EscalaMensalResposta = z.object({
  mes: z.string(),
  mesPorExtenso: z.string(),
  diasNoMes: z.number().int().min(28).max(31),
  mesAnterior: z.string(),
  mesSeguinte: z.string(),
  departamento: z.number().int().nonnegative(),
  /** Nome do setor ou "" ("todos os setores"). */
  departamentoNome: z.string(),
  departamentos: z.array(OpcaoRh),
  linhas: z.array(LinhaEscalaMensal),
});
export type EscalaMensalResposta = z.infer<typeof EscalaMensalResposta>;
