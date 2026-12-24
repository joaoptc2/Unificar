/**
 * Contratos dos lançamentos e da importação CSV —
 * docs/porte-documentos-parte2.md, DI60–DI66 e DI71–DI74.
 */
import { z } from 'zod';
import { DataBanco } from './comum';
import { DecimalBanco, DirecaoMeta, VariavelGravada } from './indicadores';

/** :id do indicador e :lancamentoId (doc_indicator_data.id). */
export const ParamLancamento = z.object({
  id: z.coerce.number().int().positive().max(4294967295),
  lancamentoId: z.coerce.number().int().positive().max(4294967295),
});
export type ParamLancamento = z.infer<typeof ParamLancamento>;

/** `data_id` do PHP: lançamento a corrigir (outro valor abre em branco). */
export const ConsultaFormularioLancamento = z.object({ lancamento: z.string().max(32).default('') });
export type ConsultaFormularioLancamento = z.input<typeof ConsultaFormularioLancamento>;

export const DadosFormularioLancamento = z.object({
  indicador: z.object({
    id: z.number().int().positive(),
    nome: z.string(),
    unidade: z.string().nullable(),
    formula: z.string().nullable(),
    casas: z.number().int().nonnegative(),
    metaNumerica: DecimalBanco.nullable(),
    direcao: DirecaoMeta,
    tolerancia: DecimalBanco,
  }),
  variaveis: z.array(VariavelGravada),
  lancamento: z
    .object({
      id: z.number().int().positive(),
      data: DataBanco,
      valor: DecimalBanco,
      observacoes: z.string().nullable(),
      /** Código → valor gravado (a tela mostra com 4 casas e vírgula, sem zeros à direita). */
      valoresVariaveis: z.record(z.string(), DecimalBanco),
    })
    .nullable(),
  /** Hoje em São Paulo, quando não há lançamento. */
  dataPadrao: DataBanco,
});
export type DadosFormularioLancamento = z.infer<typeof DadosFormularioLancamento>;

/** Corpo do lançamento (DI62): texto cru; a leitura F7 é do servidor. */
export const CamposLancamento = z.object({
  data: z.string().max(64).default(''),
  /** Sem variáveis: o valor direto. */
  valor: z.string().max(1_000).default(''),
  observacoes: z.string().max(100_000).default(''),
  /** Código → texto digitado. Código ausente vale "" (valor obrigatório). */
  valoresVariaveis: z.record(z.string().max(100), z.string().max(1_000)).default({}),
});
export type CamposLancamento = z.input<typeof CamposLancamento>;

export const GravacaoLancamentoResposta = z.object({
  id: z.number().int().positive(),
  mensagem: z.string(),
  /** XI24: a data tinha um lançamento removido, que foi reaproveitado. */
  reaproveitado: z.boolean(),
});
export type GravacaoLancamentoResposta = z.infer<typeof GravacaoLancamentoResposta>;

export const DadosImportacao = z.object({
  indicador: z.object({ id: z.number().int().positive(), nome: z.string() }),
  variaveis: z.array(VariavelGravada),
  limites: z.object({ bytes: z.number().int().positive(), linhas: z.number().int().positive() }),
});
export type DadosImportacao = z.infer<typeof DadosImportacao>;

/** Resultado do POST da importação (DI74); erro de arquivo vem como ErroApi 422. */
export const ResultadoImportacao = z.object({
  importados: z.number().int().nonnegative(),
  /** Linhas depois do cabeçalho, inclusive as em branco. */
  total: z.number().int().nonnegative(),
  erros: z.array(z.string()),
  /**
   * app (XI13): parou no teto de tempo ou porque a pessoa cancelou; e
   * (revisão 2, seg2-02) porque o indicador foi removido ou saiu do escopo
   * de quem importa no meio da importação — as linhas até ali ficam gravadas.
   */
  interrompida: z.enum(['tempo', 'cancelada', 'indicador']).nullable(),
});
export type ResultadoImportacao = z.infer<typeof ResultadoImportacao>;
