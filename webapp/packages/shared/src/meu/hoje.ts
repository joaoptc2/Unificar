/**
 * Contrato do "Hoje" (hoje.php; docs/porte-meu-espaco.md MS10–MS13): a
 * saudação, a data por extenso, os alertas e os três cartões. Um cartão é
 * `null` quando a pessoa não tem o `view` do assunto (o PHP nem o monta).
 */
import { z } from 'zod';
import { DataBanco, DataHoraBanco, ESTADOS_PRAZO, IdRegistro, PRIORIDADES } from './comum';
import { EventoResposta } from './agenda';

export const HojeEvento = EventoResposta.extend({
  /** Em curso agora: início ≤ agora < fim, com data e hora (XMS16). */
  agora: z.boolean(),
});

export const HojeTarefa = z.object({
  id: IdRegistro,
  titulo: z.string(),
  prazo: DataBanco.nullable(),
  prioridade: z.enum(PRIORIDADES),
  estadoPrazo: z.enum(ESTADOS_PRAZO),
});

export const HojeNota = z.object({
  id: IdRegistro,
  titulo: z.string().nullable(),
  /** A cor do cartão (hoje.php:138, `background` da nota); etapa Web. */
  cor: z.string().nullable(),
  /** Os 90 primeiros caracteres do texto sem tags, aparado (hoje.php:146). */
  trecho: z.string(),
  fixada: z.boolean(),
  atualizadaEm: DataHoraBanco,
});

export const HojeResposta = z.object({
  saudacao: z.enum(['Bom dia', 'Boa tarde', 'Boa noite']),
  primeiroNome: z.string(),
  /** "Quarta-feira, 16 de setembro de 2026" (meu_data_extenso + ucfirst). */
  data: z.string(),
  dia: DataBanco,
  /** Pedidos recebidos pendentes; null sem `solicitacoes.view`. */
  pendentesRecebidas: z.number().int().nonnegative().nullable(),
  /** Abertas com prazo vencido, todas (XMS16); null sem `tarefas.view`. */
  tarefasVencidas: z.number().int().nonnegative().nullable(),
  agenda: z.array(HojeEvento).nullable(),
  tarefas: z.array(HojeTarefa).nullable(),
  notas: z.array(HojeNota).nullable(),
});
export type HojeResposta = z.infer<typeof HojeResposta>;
