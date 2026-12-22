/**
 * Tela de notificações do módulo (MA85-MA87): as 100 da pessoa no módulo,
 * no formato do núcleo (o link cru não sai do servidor: vai o destino
 * traduzido), e os destaques que o PHP gravava no GET e o app só mostra
 * (DM1, XM1).
 */
import { z } from 'zod';
import { ItemNotificacao } from '../nucleo/notificacoes';
import { LIMITES_MANUTENCAO } from './catalogo';

/** Uma linha do quadro "Atenção": as frases do PHP e o destino interno (as preventivas ou a peça). */
export const Destaque = z.object({
  titulo: z.string(),
  mensagem: z.string(),
  destino: z.string().nullable(),
});
export type Destaque = z.infer<typeof Destaque>;

export const NotificacoesDoModulo = z.object({
  itens: z.array(ItemNotificacao).max(LIMITES_MANUTENCAO.notificacoesDaTela),
  naoLidas: z.number().int().nonnegative(),
  destaques: z.object({
    planosAtrasados: z.array(Destaque).max(LIMITES_MANUTENCAO.destaquesMax),
    /** Quantos planos atrasados ficaram de fora ("e mais N"). */
    planosAtrasadosAlem: z.number().int().nonnegative(),
    pecasBaixas: z.array(Destaque).max(LIMITES_MANUTENCAO.destaquesMax),
    pecasBaixasAlem: z.number().int().nonnegative(),
  }),
});
export type NotificacoesDoModulo = z.infer<typeof NotificacoesDoModulo>;
