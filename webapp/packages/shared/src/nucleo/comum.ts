/**
 * Peças comuns dos contratos dos serviços do núcleo (docs/porte-nucleo.md):
 * datas como o banco as guarda, a data com fuso que o sino recebe e os
 * parâmetros de caminho.
 */
import { z } from 'zod';
import { DataHoraBanco, ParamId } from '../intranet/comum';

export { DataHoraBanco, ParamId };

/**
 * Data e hora ISO-8601 COM o fuso, como o publicRow do sino do PHP manda
 * (date('c'), N/Notifications.php:96-106): "2026-12-12T10:00:00-03:00". Sem o
 * fuso, um navegador em UTC mostrava a notificação recém-criada como "há 3 h".
 */
export const DataHoraIso = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
export type DataHoraIso = z.infer<typeof DataHoraIso>;

/** BIGINT UNSIGNED das chaves de notifications, audit_log e mail_queue (o PHP lê com (int)). */
export const IdLongo = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
