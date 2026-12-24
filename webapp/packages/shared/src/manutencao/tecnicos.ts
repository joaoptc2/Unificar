/**
 * Equipe técnica (M/pages/technicians.php; docs/porte-manutencao.md
 * MA243-MA245). Nome, telefone, e-mail e CREA são dados pessoais: nunca em
 * log, journal ou auditoria (só o id).
 */
import { z } from 'zod';
import { StatusTecnico } from './catalogo';
import { IdRegistro, textoAparado, textoOuNulo } from './comum';

export const LinhaTecnico = z.object({
  id: IdRegistro,
  nome: z.string(),
  especialidade: z.string().nullable(),
  telefone: z.string().nullable(),
  email: z.string().nullable(),
  crea: z.string().nullable(),
  status: z.string(),
});
export type LinhaTecnico = z.infer<typeof LinhaTecnico>;

export const ListaTecnicosResposta = z.object({ itens: z.array(LinhaTecnico) });
export type ListaTecnicosResposta = z.infer<typeof ListaTecnicosResposta>;

/** Novo técnico (MA244): nasce `available`; o formato do e-mail e do telefone não é conferido (paridade). */
export const TecnicoEntrada = z.object({
  nome: textoAparado(),
  especialidade: textoOuNulo(),
  telefone: textoOuNulo(),
  email: textoOuNulo(),
  crea: textoOuNulo(),
});
export type TecnicoEntrada = z.input<typeof TecnicoEntrada>;

/** Edição (MA244): com o status no ENUM (XM104: o PHP aceitava qualquer valor). */
export const TecnicoEdicaoEntrada = TecnicoEntrada.extend({
  status: StatusTecnico.default('available'),
});
export type TecnicoEdicaoEntrada = z.input<typeof TecnicoEdicaoEntrada>;
