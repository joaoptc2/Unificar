/**
 * Contratos dos indicadores (lista e painel, cadastro, visualização com
 * análise, série, exportação JSON e modelos) — docs/porte-documentos-parte2.md,
 * §2 (DI7–DI59, DI67–DI70, DI75–DI77) e §3.1.
 *
 * Os campos de entrada chegam como texto e o servidor aplica a semântica do
 * PHP (`clean()`, `sanitize_int`, `is_numeric`, leitura F7): o contrato só
 * limita o tamanho, para não carregar texto enorme na memória. Valores
 * DECIMAL do banco vão como texto ("95.0000"), como o mysql2 os devolve; os
 * calculados (último valor, análise) como número.
 */
import { z } from 'zod';
import { ErroApi } from '../esquemas';
import { DataBanco, DataHoraBanco } from './comum';

/** ENUM de doc_indicators.type: as três primeiras do seletor e as legadas (XI5). */
export const Periodicidade = z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'semester', 'yearly']);
export type Periodicidade = z.infer<typeof Periodicidade>;
/** As que o formulário oferece e a validação aceita (DI30). */
export const PERIODICIDADES_ESCOLHIVEIS = ['daily', 'monthly', 'yearly'] as const;

export const DirecaoMeta = z.enum(['higher_better', 'lower_better', 'target']);
export type DirecaoMeta = z.infer<typeof DirecaoMeta>;

export const TipoGrafico = z.enum(['line', 'bar', 'area']);
export type TipoGrafico = z.infer<typeof TipoGrafico>;

/** stats_goal_status (DI46); nulo = sem lançamento ou sem meta numérica. */
export const SituacaoMeta = z.enum(['met', 'tolerance', 'missed']);
export type SituacaoMeta = z.infer<typeof SituacaoMeta>;

export const DirecaoTendencia = z.enum(['up', 'down', 'stable']);
export type DirecaoTendencia = z.infer<typeof DirecaoTendencia>;

/** DECIMAL como o banco devolve (texto com ponto). */
export const DecimalBanco = z.string().regex(/^-?\d+(\.\d+)?$/);
export type DecimalBanco = z.infer<typeof DecimalBanco>;

const textoFiltro = (max: number) => z.string().max(max).default('');

/** Filtros da lista (DI7), como texto cru na URL. */
export const FiltroIndicadores = z.object({
  periodicidade: textoFiltro(32),
  busca: textoFiltro(500),
  categoria: textoFiltro(500),
  acreditacao: textoFiltro(500),
  responsavel: textoFiltro(32),
  /** met, tolerance, missed, no_data; outro valor é ignorado. */
  meta: textoFiltro(32),
});
export type FiltroIndicadores = z.input<typeof FiltroIndicadores>;

export const Tendencia = z.object({
  direcao: DirecaoTendencia,
  /** stats_trend pct_change (o módulo vai à dica com 1 casa). */
  variacaoPct: z.number(),
});
export type Tendencia = z.infer<typeof Tendencia>;

export const ItemListaIndicador = z.object({
  id: z.number().int().positive(),
  nome: z.string(),
  setor: z.string().nullable(),
  /** O valor cru da coluna (a tela usa ROTULOS_PERIODICIDADE ou o próprio valor). */
  periodicidade: z.string(),
  unidade: z.string().nullable(),
  categoria: z.string().nullable(),
  acreditacao: z.string().nullable(),
  responsavel: z.string().nullable(),
  casas: z.number().int().nonnegative(),
  metaNumerica: DecimalBanco.nullable(),
  ultimoValor: z.number().nullable(),
  ultimaData: DataBanco.nullable(),
  situacao: SituacaoMeta.nullable(),
  /** Com 2 ou mais lançamentos (DI10). */
  tendencia: Tendencia.nullable(),
  /** Os 12 últimos valores, do mais antigo ao mais novo. */
  sparkline: z.array(z.number()).max(12),
  lancamentos: z.number().int().nonnegative(),
});
export type ItemListaIndicador = z.infer<typeof ItemListaIndicador>;

export const CartoesIndicadores = z.object({
  total: z.number().int().nonnegative(),
  naMeta: z.number().int().nonnegative(),
  tolerancia: z.number().int().nonnegative(),
  foraDaMeta: z.number().int().nonnegative(),
  semDados: z.number().int().nonnegative(),
});
export type CartoesIndicadores = z.infer<typeof CartoesIndicadores>;

export const ContagemPorCategoria = CartoesIndicadores.omit({ total: true }).extend({
  categoria: z.string(),
});
export type ContagemPorCategoria = z.infer<typeof ContagemPorCategoria>;

export const UsuarioResumo = z.object({ id: z.number().int().positive(), nome: z.string() });
export type UsuarioResumo = z.infer<typeof UsuarioResumo>;

export const ListaIndicadoresResposta = z.object({
  /** Contados antes do filtro de situação (DI11). */
  cartoes: CartoesIndicadores,
  /** Por categoria ("Sem categoria" para vazia), em ordem ksort (DI12); itens pela ordem do nome. */
  grupos: z.array(
    z.object({
      categoria: z.string(),
      foraDaMeta: z.number().int().nonnegative(),
      itens: z.array(ItemListaIndicador),
    }),
  ),
  porCategoria: z.array(ContagemPorCategoria),
  categorias: z.array(z.string()),
  acreditacoes: z.array(z.string()),
  responsaveis: z.array(UsuarioResumo),
  /** Quantos indicadores o escopo e o foco têm antes do teto de 500 (XI2). */
  totalAntesDoTeto: z.number().int().nonnegative(),
  limitada: z.boolean(),
  /**
   * O setor em foco que o servidor aplicou (0 = todos): a tela o confere com o
   * seletor do topo, que pode ter mudado em outra aba (web-03 da parte 1).
   */
  setorEmFocoId: z.number().int().nonnegative(),
  /**
   * app (carga1-03): a soma das séries passou do teto do pedido
   * (DOCUMENTOS_LISTA_MAX_PONTOS) e as mais longas foram cortadas — quantos
   * lançamentos mais recentes a tendência de cada uma usou; null quando
   * nenhuma foi cortada. A contagem de lançamentos continua a de verdade.
   */
  limiteDasSeries: z.number().int().positive().nullable(),
});
export type ListaIndicadoresResposta = z.infer<typeof ListaIndicadoresResposta>;

export const VariavelIndicador = z.object({
  codigo: z.string().max(1000),
  rotulo: z.string().max(1000),
  unidade: z.string().max(1000).default(''),
});
export type VariavelIndicador = z.input<typeof VariavelIndicador>;

/** Corpo do cadastro e da edição (DI27–DI29): texto cru, a semântica é do servidor. */
export const CamposIndicador = z.object({
  nome: z.string().max(10_000).default(''),
  periodicidade: z.string().max(64).default(''),
  unidade: z.string().max(10_000).default(''),
  meta: z.string().max(10_000).default(''),
  direcao: z.string().max(64).default('higher_better'),
  tolerancia: z.string().max(10_000).default('0'),
  formula: z.string().max(10_000).default(''),
  tipoGrafico: z.string().max(64).default('line'),
  categoria: z.string().max(10_000).default(''),
  /** Ausente = 2, como `input('decimal_places', 2)`; presente passa por sanitize_int e 0..6. */
  casas: z.string().max(64).optional(),
  descricao: z.string().max(100_000).default(''),
  variaveisLegado: z.string().max(10_000).default(''),
  referencia: z.string().max(10_000).default(''),
  fonteReferencia: z.string().max(10_000).default(''),
  responsavelId: z.string().max(64).default(''),
  acreditacao: z.string().max(10_000).default(''),
  modelo: z.string().max(10_000).default(''),
  setorId: z.string().max(64).default(''),
  variaveis: z.array(VariavelIndicador).max(200).default([]),
  /** XI6: sem isto, remover variável com valores responde 409. */
  confirmarRemocaoDeVariaveis: z.boolean().default(false),
});
export type CamposIndicador = z.input<typeof CamposIndicador>;

export const SetorDoFormulario = z.object({
  id: z.number().int().positive(),
  nome: z.string(),
  codigo: z.string().nullable(),
  /** O setor gravado no indicador, mantido mesmo inativo (XI4). */
  inativo: z.boolean().default(false),
});
export type SetorDoFormulario = z.infer<typeof SetorDoFormulario>;

export const ConsultaFormularioIndicador = z.object({ modelo: z.string().max(200).default('') });
export type ConsultaFormularioIndicador = z.input<typeof ConsultaFormularioIndicador>;

/** Quem pode ser responsável; o gravado, mesmo inativo, vem marcado (web1-03, como XI4). */
export const ResponsavelDoFormulario = UsuarioResumo.extend({ inativo: z.boolean() });
export type ResponsavelDoFormulario = z.infer<typeof ResponsavelDoFormulario>;

export const DadosFormularioIndicador = z.object({
  id: z.number().int().positive().nullable(),
  /** Os campos como o formulário os mostra (DI25: meta = goal_numeric quando não nulo, senão o texto). */
  campos: CamposIndicador,
  setores: z.array(SetorDoFormulario),
  responsaveis: z.array(ResponsavelDoFormulario),
  setorSugerido: z.number().int().positive().nullable(),
  /** weekly, quarterly ou semester gravado (XI5). */
  periodicidadeLegada: z.string().nullable(),
  /** "Template carregado: ..." (DI21). */
  aviso: z.string().nullable(),
});
export type DadosFormularioIndicador = z.infer<typeof DadosFormularioIndicador>;

export const GravacaoIndicadorResposta = z.object({
  id: z.number().int().positive(),
  mensagem: z.string(),
});
export type GravacaoIndicadorResposta = z.infer<typeof GravacaoIndicadorResposta>;

/** 409 da remoção de variáveis com valores (XI6). */
export const ErroVariaveisComValores = ErroApi.extend({
  variaveis: z.array(z.object({ codigo: z.string(), lancamentos: z.number().int().positive() })),
});
export type ErroVariaveisComValores = z.infer<typeof ErroVariaveisComValores>;

/** analysis_full (DI44–DI49), com os nomes do app. */
export const Analise = z.object({
  estatisticas: z.object({
    contagem: z.number().int().nonnegative(),
    media: z.number().nullable(),
    mediana: z.number().nullable(),
    minimo: z.number().nullable(),
    maximo: z.number().nullable(),
    soma: z.number(),
    desvio: z.number().nullable(),
    primeiro: z.number().nullable(),
    ultimo: z.number().nullable(),
  }),
  tendencia: z.object({ direcao: DirecaoTendencia, inclinacao: z.number(), variacaoPct: z.number() }),
  comparacao: z.object({
    atual: z.number().nullable(),
    anterior: z.number().nullable(),
    variacao: z.number().nullable(),
    variacaoPct: z.number().nullable(),
  }),
  situacao: SituacaoMeta.nullable(),
  pctNaMeta: z.number().nullable(),
});
export type Analise = z.infer<typeof Analise>;

export const ConfiguracaoIndicador = z.object({
  id: z.number().int().positive(),
  nome: z.string(),
  periodicidade: z.string(),
  unidade: z.string().nullable(),
  categoria: z.string().nullable(),
  casas: z.number().int().nonnegative(),
  meta: z.string().nullable(),
  metaNumerica: DecimalBanco.nullable(),
  direcao: DirecaoMeta,
  tolerancia: DecimalBanco,
  referencia: DecimalBanco.nullable(),
  fonteReferencia: z.string().nullable(),
  acreditacao: z.string().nullable(),
  formula: z.string().nullable(),
  tipoGrafico: TipoGrafico,
  descricao: z.string().nullable(),
  setor: z.string().nullable(),
  responsavel: z.string().nullable(),
  cadastradoPor: z.string().nullable(),
});
export type ConfiguracaoIndicador = z.infer<typeof ConfiguracaoIndicador>;

export const VariavelGravada = z.object({
  id: z.number().int().positive(),
  codigo: z.string(),
  rotulo: z.string(),
  unidade: z.string().nullable(),
});
export type VariavelGravada = z.infer<typeof VariavelGravada>;

/**
 * Um lançamento do histórico da visualização: sem as observações, que a tela
 * não mostra (seg1-02: até 64 KB cada, lidas de 200 lançamentos por visita).
 */
export const LancamentoNoHistorico = z.object({
  id: z.number().int().positive(),
  data: DataBanco,
  valor: DecimalBanco,
  porNome: z.string().nullable(),
  /** Código → valor (DECIMAL 18,6 como texto); código sem valor fica fora. */
  variaveis: z.record(z.string(), DecimalBanco),
  situacao: SituacaoMeta.nullable(),
});
export type LancamentoNoHistorico = z.infer<typeof LancamentoNoHistorico>;

export const DetalheIndicador = z.object({
  indicador: ConfiguracaoIndicador,
  variaveis: z.array(VariavelGravada),
  /** Os 200 mais recentes, da data mais nova à mais antiga (DI36). */
  lancamentos: z.array(LancamentoNoHistorico).max(200),
  /** Da série inteira (até o teto DOCUMENTOS_SERIE_MAX_PONTOS, XI2). */
  analise: Analise,
  /** A série chegou ao teto e a análise usou os pontos mais recentes. */
  serieLimitada: z.boolean(),
});
export type DetalheIndicador = z.infer<typeof DetalheIndicador>;

/** `format` do PHP: 'csv' exporta o CSV; qualquer outro valor (padrão 'json'), o JSON (DI67–DI69). */
export const ConsultaExportacaoIndicador = z.object({ formato: z.string().max(32).default('json') });
export type ConsultaExportacaoIndicador = z.input<typeof ConsultaExportacaoIndicador>;

/**
 * api/indicator-data (DI70, XI21), sem as observações (seg1-02: nenhuma tela
 * as lê daqui; com até 50 000 pontos de 64 KB cada, a série derrubava o
 * processo). As observações saem na exportação, em fluxo.
 */
export const SerieIndicadorResposta = z.object({
  indicadorId: z.number().int().positive(),
  pontos: z.array(
    z.object({
      id: z.number().int().positive(),
      data: DataBanco,
      valor: DecimalBanco,
    }),
  ),
  limitada: z.boolean(),
});
export type SerieIndicadorResposta = z.infer<typeof SerieIndicadorResposta>;

/** Exportação JSON (DI69, XI21): os 10 000 lançamentos mais recentes e a análise. */
export const ExportacaoIndicadorJson = z.object({
  indicador: ConfiguracaoIndicador.extend({
    modelo: z.string().nullable(),
    variaveisLegado: z.string().nullable(),
    criadoEm: DataHoraBanco,
    atualizadoEm: DataHoraBanco,
  }),
  variaveis: z.array(VariavelGravada),
  lancamentos: z.array(
    LancamentoNoHistorico.omit({ situacao: true }).extend({
      observacoes: z.string().nullable(),
      criadoEm: DataHoraBanco,
    }),
  ),
  analise: Analise,
});
export type ExportacaoIndicadorJson = z.infer<typeof ExportacaoIndicadorJson>;

/** Um modelo do catálogo (DI75). Números como no PHP (inteiro ou decimal). */
export const ModeloIndicador = z.object({
  slug: z.string().regex(/^[a-z0-9_]+$/),
  nome: z.string(),
  categoria: z.string(),
  periodicidade: Periodicidade,
  unidade: z.string(),
  descricao: z.string(),
  formula: z.string(),
  variaveis: z.array(z.object({ codigo: z.string(), rotulo: z.string(), unidade: z.string() })),
  meta: z.number().nullable(),
  direcao: DirecaoMeta,
  tolerancia: z.number(),
  referencia: z.number().nullable(),
  fonteReferencia: z.string().nullable(),
  acreditacao: z.string().nullable(),
  tipoGrafico: TipoGrafico,
  casas: z.number().int().nonnegative(),
});
export type ModeloIndicador = z.infer<typeof ModeloIndicador>;

export const FiltroModelos = z.object({ categoria: textoFiltro(200), busca: textoFiltro(500) });
export type FiltroModelos = z.input<typeof FiltroModelos>;

export const ListaModelosResposta = z.object({
  /** Todas as categorias do catálogo, na ordem da primeira aparição. */
  categorias: z.array(z.string()),
  /** Os filtrados, por categoria em ordem ksort. */
  grupos: z.array(z.object({ categoria: z.string(), modelos: z.array(ModeloIndicador) })),
});
export type ListaModelosResposta = z.infer<typeof ListaModelosResposta>;
