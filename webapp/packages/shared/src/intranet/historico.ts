/**
 * Contratos do histórico de edições (modules/intranet/pages/history.php):
 * lista de versões e restauração.
 */
import { z } from 'zod';
import { DataHoraBanco, IdRegistro } from './comum';

export const VersaoDocumento = z.object({
  versao: z.number().int().positive(),
  titulo: z.string(),
  /** "O que mudou"; null → "—". */
  nota: z.string().nullable(),
  /** null → "Layout padrão" (layout excluído ou nunca definido). */
  layoutNome: z.string().nullable(),
  /** "capa: <nome>" só quando há. */
  capaNome: z.string().nullable(),
  fonte: z.string().nullable(),
  tamanho: z.string().nullable(),
  /** Nome de created_by; null → "—". */
  autor: z.string().nullable(),
  criadoEm: DataHoraBanco,
});
export type VersaoDocumento = z.infer<typeof VersaoDocumento>;

export const HistoricoResposta = z.object({
  documento: z.object({
    id: IdRegistro,
    titulo: z.string(),
    versaoAtual: z.number().int().nonnegative(),
  }),
  /** ORDER BY version DESC. */
  versoes: z.array(VersaoDocumento),
});
export type HistoricoResposta = z.infer<typeof HistoricoResposta>;

/** POST /intranet/documentos/:id/versoes/:versao/restaurar */
export const ParamVersao = z.object({
  id: z.coerce.number().int().positive().max(4294967295),
  versao: z.coerce.number().int().positive().max(4294967295),
});
export type ParamVersao = z.infer<typeof ParamVersao>;

/**
 * Versão inexistente não é erro no PHP: volta ao histórico sem mensagem.
 * Aqui: restaurado false e mensagem null.
 */
export const RestauracaoResposta = z.discriminatedUnion('restaurado', [
  z.object({
    restaurado: z.literal(true),
    versaoRestaurada: z.number().int().positive(),
    novaVersao: z.number().int().positive(),
    mensagem: z.string(),
  }),
  z.object({ restaurado: z.literal(false), mensagem: z.null() }),
]);
export type RestauracaoResposta = z.infer<typeof RestauracaoResposta>;
