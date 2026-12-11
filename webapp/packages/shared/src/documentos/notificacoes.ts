/**
 * Contratos das notificações do módulo (tabela notifications do núcleo, só
 * module = 'documentos': M/controllers/notifications.php,
 * M/models/notification.php, M/views/notifications/index.php) e da
 * situação do módulo (api_index).
 */
import { z } from 'zod';
import { DataHoraBanco, PaginaPedida, Paginacao } from './comum';

/** all, unread, read; outro valor = todas (D117). */
export const FiltroNotificacoes = z.object({
  filtro: z.string().max(64).default('all'),
  pagina: PaginaPedida,
});
export type FiltroNotificacoes = z.input<typeof FiltroNotificacoes>;

export const NotificacaoDoModulo = z.object({
  id: z.number().int().positive(),
  titulo: z.string(),
  mensagem: z.string().nullable(),
  /** document_expiring, document_expired, info, success, warning, danger ou outro (ícone do sino). */
  tipo: z.string().nullable(),
  em: DataHoraBanco,
  lida: z.boolean(),
});
export type NotificacaoDoModulo = z.infer<typeof NotificacaoDoModulo>;

export const ListaNotificacoesResposta = z.object({
  itens: z.array(NotificacaoDoModulo),
  paginacao: Paginacao,
});
export type ListaNotificacoesResposta = z.infer<typeof ListaNotificacoesResposta>;

/** notifications/count e api/notifications-count: as não lidas do módulo. */
export const ContagemNotificacoesResposta = z.object({
  naoLidas: z.number().int().nonnegative(),
});
export type ContagemNotificacoesResposta = z.infer<typeof ContagemNotificacoesResposta>;

/** api_index: {"app":"Gestão Documental","version":"2.0.0","status":"ok"}. */
export const SituacaoModuloResposta = z.object({
  app: z.literal('Gestão Documental'),
  versao: z.literal('2.0.0'),
  status: z.literal('ok'),
});
export type SituacaoModuloResposta = z.infer<typeof SituacaoModuloResposta>;
