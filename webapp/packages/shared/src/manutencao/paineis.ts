/**
 * Painel, indicadores, mapa de calor e relatório ANVISA (M/pages/dashboard.php,
 * indicators.php, heatmap.php, anvisa_report.php; docs/porte-manutencao.md
 * MA201-MA209, MA258-MA262, DM104).
 */
import { z } from 'zod';
import { LIMITES_GESTAO_MANUTENCAO } from './catalogo';
import { DataBanco, DataHoraBanco, IdRegistro } from './comum';

const Contagem = z.number().int().nonnegative();

/** Uma barra/fatia: rótulo e quantidade (a tela mostra o gráfico e a tabela equivalente, MA209). */
export const PontoGrafico = z.object({ rotulo: z.string(), chave: z.string(), total: Contagem });
export type PontoGrafico = z.infer<typeof PontoGrafico>;

/** Painel (MA201-MA208). `mttrHoras` nulo → "—"; `conformidadeCalibracao` nulo → "—". */
export const PainelResposta = z.object({
  cartoes: z.object({
    equipamentosAtivos: Contagem,
    equipamentosTotal: Contagem,
    osAbertas: Contagem,
    osAtrasadas: Contagem,
    estoqueBaixo: Contagem,
    tecnicos: Contagem,
    pecasAtivas: Contagem,
    osConcluidas: Contagem,
    mttrHoras: z.number().nullable(),
    conformidadeCalibracao: z.number().int().nullable(),
  }),
  calibracoesVencidas: z.object({
    total: Contagem,
    nomes: z.array(z.string()).max(LIMITES_GESTAO_MANUTENCAO.painelUltimas),
  }),
  osPorMes: z.array(PontoGrafico),
  osPorStatus: z.array(PontoGrafico),
  ultimasOs: z.array(
    z.object({
      id: IdRegistro,
      numero: z.string(),
      titulo: z.string(),
      equipamento: z.string().nullable(),
      status: z.string(),
      prioridade: z.string(),
      criadaEm: DataHoraBanco,
    }),
  ),
});
export type PainelResposta = z.infer<typeof PainelResposta>;

/** Indicadores (MA258-MA259). MTTR com a definição do painel (DM104). */
export const IndicadoresResposta = z.object({
  mttrHoras: z.number().nullable(),
  mtbfDias: z.number().nullable(),
  disponibilidade: z.number(),
  totalOs: Contagem,
  planosAtrasados: Contagem,
  estoqueBaixo: Contagem,
  osPorStatus: z.array(PontoGrafico),
  osPorTipo: z.array(PontoGrafico),
  equipamentosPorCriticidade: z.array(PontoGrafico),
  /** Só os meses com OS, rótulo AAAA-MM cru (como o PHP). */
  osPorMes: z.array(PontoGrafico),
});
export type IndicadoresResposta = z.infer<typeof IndicadoresResposta>;

/** Período do mapa de calor (MA260): 30, 90 ou 365; outro → 30. */
export const PeriodoMapa = z.union([z.literal(30), z.literal(90), z.literal(365)]);
export type PeriodoMapa = z.infer<typeof PeriodoMapa>;

export const ConsultaMapaDeCalor = z.object({
  periodo: z
    .unknown()
    .optional()
    .transform((v): PeriodoMapa => {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : NaN;
      return n === 90 || n === 365 ? n : 30;
    }),
});
export type ConsultaMapaDeCalor = z.input<typeof ConsultaMapaDeCalor>;

export const MapaDeCalorResposta = z.object({
  periodo: PeriodoMapa,
  setores: z.array(
    z.object({
      setorId: IdRegistro,
      setor: z.string(),
      os: Contagem,
      locaisQr: Contagem,
      total: Contagem,
      /** round(total * 100 / maior total), com o round do PHP. */
      volumeRelativo: z.number().int().min(0).max(100),
    }),
  ),
  totalOs: Contagem,
  totalLocaisQr: Contagem,
});
export type MapaDeCalorResposta = z.infer<typeof MapaDeCalorResposta>;

const EquipamentoAnvisa = z.object({
  id: IdRegistro,
  identificacao: z.string().nullable(),
  codigo: z.string().nullable(),
  nome: z.string(),
  serie: z.string().nullable(),
  setor: z.string().nullable(),
});

/** Relatório ANVISA (MA261). */
export const AnvisaResposta = z.object({
  calibracoesVencidas: z.array(
    EquipamentoAnvisa.extend({
      ultimaCalibracao: DataBanco,
      vencimento: DataBanco,
      diasAtraso: z.number().int(),
      orgao: z.string().nullable(),
      resultado: z.string(),
    }),
  ),
  manutencoesAtrasadas: z.array(
    z.object({
      planoId: IdRegistro,
      plano: z.string(),
      equipamento: z.string().nullable(),
      equipamentoCodigo: z.string().nullable(),
      setor: z.string().nullable(),
      frequencia: z.string(),
      dataPrevista: DataBanco,
      diasAtraso: z.number().int(),
      ultimaExecucao: DataHoraBanco.nullable(),
    }),
  ),
  semPlano: z.array(EquipamentoAnvisa.extend({ criticidade: z.string() })),
  /**
   * carga2-03 (XM133): o total de cada lista sem o corte (cada uma vai até os
   * tetos das listas inteiras, DM114); maior que o mostrado = cortada.
   */
  totais: z.object({
    calibracoesVencidas: z.number().int().nonnegative(),
    manutencoesAtrasadas: z.number().int().nonnegative(),
    semPlano: z.number().int().nonnegative(),
  }),
});
export type AnvisaResposta = z.infer<typeof AnvisaResposta>;
