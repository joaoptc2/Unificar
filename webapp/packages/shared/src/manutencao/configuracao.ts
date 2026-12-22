/**
 * Configuração do módulo na Administração central (MA22-MA28): setores e
 * categorias de equipamentos da unidade, com a contagem de equipamentos.
 */
import { z } from 'zod';
import { CARACTERES_MAX_TEXTO, IdRegistro, textoAparado, textoOuNulo } from './comum';

export const SetorConfig = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  status: z.string(),
  equipamentos: z.number().int().nonnegative(),
});
export type SetorConfig = z.infer<typeof SetorConfig>;

export const ListaSetoresResposta = z.object({
  itens: z.array(SetorConfig),
});
export type ListaSetoresResposta = z.infer<typeof ListaSetoresResposta>;

/** Criar setor (MA24): nome aparado (obrigatório no servidor), descrição vazia → nula. */
export const SetorEntrada = z.object({
  nome: textoAparado(),
  descricao: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type SetorEntrada = z.input<typeof SetorEntrada>;

/** Editar setor (MA25): `inactive` só se pedido; qualquer outro valor vira `active`, como o PHP. */
export const SetorEdicaoEntrada = SetorEntrada.extend({
  status: z
    .unknown()
    .optional()
    .transform((v): 'active' | 'inactive' => (v === 'inactive' ? 'inactive' : 'active')),
});
export type SetorEdicaoEntrada = z.input<typeof SetorEdicaoEntrada>;

export const CategoriaConfig = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  equipamentos: z.number().int().nonnegative(),
});
export type CategoriaConfig = z.infer<typeof CategoriaConfig>;

export const ListaCategoriasResposta = z.object({
  itens: z.array(CategoriaConfig),
});
export type ListaCategoriasResposta = z.infer<typeof ListaCategoriasResposta>;

/** Criar e editar categoria (MA27). */
export const CategoriaEntrada = SetorEntrada;
export type CategoriaEntrada = z.input<typeof CategoriaEntrada>;
