/**
 * O comprovante do backup do dia (docs/porte-nucleo.md §4.2, XN12): o
 * arquivo que o backup externo (deploy/vps/backup.sh) escreve ao terminar
 * bem, só com a hora de término e o id curto do snapshot. A limpeza só
 * apaga diante dele: com um timer por tarefa, a ordem "backup antes da
 * limpeza" do cron.php deixa de ser garantida.
 */
import { readFile } from 'node:fs/promises';
import { Nucleo } from '@unificar/shared';
import { agoraSaoPaulo } from '../datas';

/** O comprovante lido e conferido; null quando ausente, ilegível ou fora do formato. */
export async function lerComprovante(caminho: string): Promise<Nucleo.ComprovanteBackup | null> {
  if (caminho === '') return null;
  try {
    const bruto = await readFile(caminho, 'utf8');
    if (bruto.length > 4096) return null;
    const r = Nucleo.ComprovanteBackup.safeParse(JSON.parse(bruto));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Há backup do dia? Término no mesmo dia (São Paulo), não no futuro e há menos de 24 h. */
export async function haBackupDoDia(caminho: string, agora = new Date()): Promise<boolean> {
  const c = await lerComprovante(caminho);
  return c !== null && Nucleo.comprovanteValeHoje(c.fim, agoraSaoPaulo(agora));
}
