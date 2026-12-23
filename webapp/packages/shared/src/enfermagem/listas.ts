/**
 * Listas de procedimentos e médicos (EF79-EF82, config.php). Nome vazio não
 * faz nada e não tem mensagem, como no PHP (o formulário exige o campo);
 * remover um id inexistente responde a mesma mensagem.
 */
import { z } from 'zod';
import { TEXTO_CURTO_MAX_CONTRATO } from './catalogo';
import { IdLista } from './comum';

export const ProcedimentoNaLista = z.object({
  id: IdLista,
  nome: z.string(),
  protesePadrao: z.boolean(),
  ativo: z.boolean(),
});
export type ProcedimentoNaLista = z.infer<typeof ProcedimentoNaLista>;

export const MedicoNaLista = z.object({
  id: IdLista,
  nome: z.string(),
  ativo: z.boolean(),
});
export type MedicoNaLista = z.infer<typeof MedicoNaLista>;

/**
 * Ativos e inativos, por ordem e nome (config.php:56-57), cada lista com até
 * TETO_NOMES_POR_RESPOSTA itens (seg2-01, XE23); `totais` conta todos.
 */
export const ListasResposta = z.object({
  procedimentos: z.array(ProcedimentoNaLista),
  medicos: z.array(MedicoNaLista),
  totais: z.object({
    procedimentos: z.number().int().nonnegative(),
    medicos: z.number().int().nonnegative(),
  }),
});
export type ListasResposta = z.infer<typeof ListasResposta>;

export const ProcedimentoEntrada = z.object({
  /** Aparado e cortado em 200. */
  nome: z.string().max(TEXTO_CURTO_MAX_CONTRATO).default(''),
  protese: z.boolean().default(false),
});
export type ProcedimentoEntrada = z.infer<typeof ProcedimentoEntrada>;

export const MedicoEntrada = z.object({
  /** Aparado e cortado em 160. */
  nome: z.string().max(TEXTO_CURTO_MAX_CONTRATO).default(''),
});
export type MedicoEntrada = z.infer<typeof MedicoEntrada>;

/** A mensagem do PHP, ou null onde o PHP não mostra nada (alternar; nome vazio). */
export const AcaoListaResposta = z.object({
  mensagem: z.string().nullable(),
});
export type AcaoListaResposta = z.infer<typeof AcaoListaResposta>;
