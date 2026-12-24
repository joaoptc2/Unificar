/**
 * Painel da Busca Fonada (EF25-EF30, painel.php): os seis cartões, a fila de
 * ligações do dia, os alertas vermelhos e os retornos de 60/90 vencidos,
 * dentro da janela de vigilância (XE2, PE1). Os cartões levam à lista com o
 * mesmo filtro e a mesma janela, então o número do cartão é o da lista
 * (XE13).
 */
import { z } from 'zod';
import { DataIso, IdCirurgia, JanelaVigilancia, StatusVigilancia } from './comum';

/** Um item da fila "Ligações do dia" (painel.php:82-91). */
export const ItemFilaPainel = z.object({
  id: IdCirurgia,
  paciente: z.string(),
  dataCirurgia: DataIso,
  procedimento: z.string(),
  /** Só dígitos (EF20); o botão de ligar usa tel:. */
  celular: z.string().nullable(),
  status: StatusVigilancia,
});
export type ItemFilaPainel = z.infer<typeof ItemFilaPainel>;

/** Um item de "Avisar CCIH" (painel.php:111-114). */
export const ItemVermelhoPainel = z.object({
  id: IdCirurgia,
  paciente: z.string(),
  contatoData: DataIso.nullable(),
});
export type ItemVermelhoPainel = z.infer<typeof ItemVermelhoPainel>;

/** Um item de "Retornos 60/90 vencidos" (painel.php:130-136). */
export const ItemRetornoPainel = z.object({
  id: IdCirurgia,
  paciente: z.string(),
  r60Vencido: z.boolean(),
  r90Vencido: z.boolean(),
});
export type ItemRetornoPainel = z.infer<typeof ItemRetornoPainel>;

export const PainelResposta = z.object({
  janela: JanelaVigilancia,
  /** Os seis cartões (painel.php:33-40), na ordem do PHP. */
  cartoes: z.object({
    ligar: z.number().int().nonnegative(),
    emAndamento: z.number().int().nonnegative(),
    aguardando: z.number().int().nonnegative(),
    avisarCcih: z.number().int().nonnegative(),
    retornosVencidos: z.number().int().nonnegative(),
    naoLocalizados: z.number().int().nonnegative(),
  }),
  /** "ligar" + "em andamento", por "Ligar a partir de"; os 30 primeiros e o total (XE13). */
  fila: z.object({ total: z.number().int().nonnegative(), itens: z.array(ItemFilaPainel) }),
  /** Alerta vermelho; os 10 primeiros e o total. */
  vermelhos: z.object({ total: z.number().int().nonnegative(), itens: z.array(ItemVermelhoPainel) }),
  /** Com prótese e retorno de 60 ou 90 vencido; os 10 primeiros e o total. */
  retornos: z.object({ total: z.number().int().nonnegative(), itens: z.array(ItemRetornoPainel) }),
});
export type PainelResposta = z.infer<typeof PainelResposta>;
