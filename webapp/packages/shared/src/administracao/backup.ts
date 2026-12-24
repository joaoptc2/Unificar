/**
 * Status do backup (DA1; AD105–AD112) — docs/porte-administracao.md. O app
 * não gera nem restaura pacote: lê o estado que os scripts do deploy/vps
 * gravam ao lado do comprovante (só números, datas e ids).
 */
import { z } from 'zod';
import { DataHoraBanco } from './comum';
import { LIMITES_CHECKUP } from './checkup';

/** O estado.json (§3.4): cada bloco é opcional até o script correspondente rodar uma vez. */
export const EstadoBackup = z.object({
  backup: z
    .object({
      fim: DataHoraBanco,
      snapshot: z.string().regex(/^[0-9a-f]{8,64}$/),
      bytesBanco: z.number().int().nonnegative(),
      arquivos: z.number().int().nonnegative(),
      bytesAdicionados: z.number().int().nonnegative(),
    })
    .optional(),
  conferencia: z.object({ fim: DataHoraBanco, ok: z.boolean() }).optional(),
  ensaio: z
    .object({ fim: DataHoraBanco, ok: z.boolean(), segundos: z.number().int().nonnegative() })
    .optional(),
});
export type EstadoBackup = z.infer<typeof EstadoBackup>;

export const StatusBackup = z.object({
  /** Sem BACKUP_ESTADO ou sem o arquivo: "Nenhum backup registrado neste servidor." */
  registrado: z.boolean(),
  estado: EstadoBackup.nullable(),
  idadeHoras: z.number().nonnegative().nullable(),
  nivel: z.enum(['ok', 'aviso', 'erro']),
});
export type StatusBackup = z.infer<typeof StatusBackup>;

/** Nível pela idade do último backup (AD103): até 26 h ok, até 50 h aviso, depois erro. */
export function nivelDoBackup(idadeHoras: number | null): 'ok' | 'aviso' | 'erro' {
  if (idadeHoras === null) return 'erro';
  if (idadeHoras <= LIMITES_CHECKUP.backupOkHoras) return 'ok';
  if (idadeHoras <= LIMITES_CHECKUP.backupAvisoHoras) return 'aviso';
  return 'erro';
}

/** Opções da fila de e-mail na restauração (N/BackupRestore.php:1156-1236), padrão cancelar. */
export const FILA_NA_RESTAURACAO = ['cancelar', 'apagar', 'manter'] as const;

/** last_error das mensagens canceladas pela restauração (N/BackupRestore.php). */
export function erroDaRestauracao(id: string, quando: string): string {
  return (
    `Cancelada pela restauração do backup ${id} em ${quando}: ` +
    'a fila voltou do pacote e reenviaria e-mails já entregues.'
  );
}
