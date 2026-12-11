/**
 * Contratos do papel (documents_print: impressão, versão do histórico e PDF).
 * A página do papel (text/html) e o PDF não têm contrato de resposta: só a
 * consulta. A barra fica na tela (X12), com os dados de DadosPapelDocumento.
 */
import { z } from 'zod';
import { IdRegistro } from './comum';

/**
 * ?versao=N: número da versão (sanitize_int no PHP — FILTER_VALIDATE_INT, e
 * o que não for inteiro vale 0). 0, vazio ou a versão atual → o documento
 * atual (D83).
 */
export const ConsultaPapel = z.object({
  versao: z.string().max(64).default(''),
});
export type ConsultaPapel = z.input<typeof ConsultaPapel>;

/** A página do papel; imprimir=1 com documents.export grava document_printed (D86). */
export const ConsultaPaginaPapel = ConsultaPapel.extend({
  imprimir: z.string().max(8).default(''),
});
export type ConsultaPaginaPapel = z.input<typeof ConsultaPaginaPapel>;

/** A barra do papel (D85). */
export const DadosPapelDocumento = z.object({
  id: IdRegistro,
  titulo: z.string(),
  /** A versão mostrada ("vN"). */
  versao: z.number().int().nonnegative(),
  /** Versão do histórico: selo "versão do histórico" e o botão "Versão atual". */
  historico: z.boolean(),
  /** Selo "não controlado". */
  naoControlado: z.boolean(),
  /** documents.export: "Imprimir / Salvar em PDF", impressão automática e "Baixar PDF". */
  podeImprimir: z.boolean(),
});
export type DadosPapelDocumento = z.infer<typeof DadosPapelDocumento>;
