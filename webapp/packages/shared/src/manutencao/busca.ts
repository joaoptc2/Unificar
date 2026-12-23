/**
 * Busca global do módulo (MA90, MA91): até 10 de cada bloco, na unidade.
 * Cada bloco só vem para quem tem o `.view` do recurso (XM8, DM9); nulo =
 * sem permissão (a tela não mostra o cartão).
 */
import { z } from 'zod';
import { IdRegistro } from './comum';
import { LIMITES_MANUTENCAO } from './catalogo';

export const ConsultaBusca = z.object({
  q: z.string().max(255).default(''),
});
export type ConsultaBusca = z.infer<typeof ConsultaBusca>;

const max = LIMITES_MANUTENCAO.buscaPorBloco;

export const EquipamentoAchado = z.object({
  id: IdRegistro,
  nome: z.string(),
  codigoPatrimonial: z.string().nullable(),
  codigo: z.string().nullable(),
  status: z.string(),
  criticidade: z.string(),
});

export const OsAchada = z.object({
  id: IdRegistro,
  numero: z.string(),
  titulo: z.string(),
  status: z.string(),
});

export const PecaAchada = z.object({
  id: IdRegistro,
  nome: z.string(),
  codigo: z.string().nullable(),
  quantidade: z.number().int(),
  minimo: z.number().int(),
});

export const TecnicoAchado = z.object({
  id: IdRegistro,
  nome: z.string(),
  especialidade: z.string().nullable(),
  status: z.string(),
});

/**
 * `curta`: o texto tem menos de 2 caracteres (contados de verdade, XM17) e
 * nenhuma consulta foi feita ("Digite ao menos 2 caracteres.").
 */
export const BuscaResposta = z.object({
  q: z.string(),
  curta: z.boolean(),
  equipamentos: z.array(EquipamentoAchado).max(max).nullable(),
  os: z.array(OsAchada).max(max).nullable(),
  pecas: z.array(PecaAchada).max(max).nullable(),
  tecnicos: z.array(TecnicoAchado).max(max).nullable(),
});
export type BuscaResposta = z.infer<typeof BuscaResposta>;
