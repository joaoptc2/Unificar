/**
 * Contratos do onboarding e offboarding (RH12; docs/porte-rh-parte-c.md,
 * RHC71–RHC77): modelos de checklist, atribuição e progresso.
 */
import { z } from 'zod';
import { cortarCaracteres } from '../administracao/comum';
import { CampoInteiro, DataHoraBanco, IdRegistro, stringRh } from './comum';
import { LIMITES_RH_PARTE_C, TIPOS_ONBOARDING, type TipoOnboarding } from './parteC';

function texto(max: number) {
  return z
    .unknown()
    .optional()
    .transform((v) => (typeof v === 'string' ? cortarCaracteres(stringRh(v), max) : ''));
}

/** Novo modelo (RHC73): os itens sem título são ignorados. */
export const FormularioModelo = z.object({
  nome: texto(LIMITES_RH_PARTE_C.caracteresNomeModelo),
  tipo: z
    .unknown()
    .optional()
    .transform((v): TipoOnboarding =>
      typeof v === 'string' && (TIPOS_ONBOARDING as readonly string[]).includes(v)
        ? (v as TipoOnboarding)
        : 'onboarding',
    ),
  departamentoId: CampoInteiro.transform((n) => (n > 0 ? n : null)),
  itens: z
    .array(
      z.object({
        titulo: texto(LIMITES_RH_PARTE_C.caracteresTituloItem),
        descricao: texto(20_000),
        responsavel: texto(LIMITES_RH_PARTE_C.caracteresPapelResponsavel),
      }),
    )
    .max(500)
    .default([]),
});
export type FormularioModelo = z.infer<typeof FormularioModelo>;

/** Atribuir um modelo a um funcionário (RHC75). */
export const AtribuirModelo = z.object({
  funcionarioId: z.coerce.number().int().positive().max(4294967295),
  modeloId: z.coerce.number().int().positive().max(4294967295),
});
export type AtribuirModelo = z.infer<typeof AtribuirModelo>;

/** Marcar ou desmarcar um item (RHC76). */
export const MarcarItem = z.object({
  feito: z.boolean(),
  notas: texto(20_000),
});
export type MarcarItem = z.infer<typeof MarcarItem>;

export const ItemDoProgresso = z.object({
  itemId: IdRegistro,
  titulo: z.string(),
  descricao: z.string().nullable(),
  responsavel: z.string().nullable(),
  feito: z.boolean(),
  feitoPor: z.string().nullable(),
  feitoEm: DataHoraBanco.nullable(),
  notas: z.string().nullable(),
});
export type ItemDoProgresso = z.infer<typeof ItemDoProgresso>;
