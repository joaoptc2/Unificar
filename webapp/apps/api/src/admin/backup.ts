/**
 * Status do backup (decisão DA1 de docs/porte-administracao.md, padrão a
 * confirmar pelo dono; AD106): o app NÃO gera nem restaura pacote. Lê o
 * estado.json que os scripts do deploy/vps gravam ao lado do comprovante
 * (backup.sh, backup.sh --conferir e restaurar-ensaio.sh): só números,
 * datas e o id curto do snapshot. Sem BACKUP_ESTADO ou sem o arquivo:
 * "Nenhum backup registrado neste servidor.". A restauração é pela linha de
 * comando (deploy/vps/restaurar.sh, AD107).
 */
import { readFile } from 'node:fs/promises';
import { Administracao } from '@unificar/shared';
import { agoraSaoPaulo } from '../nucleo/datas';

const A = Administracao;

/** Horas entre duas datas "AAAA-MM-DD hh:mm:ss" do mesmo fuso (São Paulo). */
export function horasEntre(de: string, ate: string): number {
  const ms = (t: string) => Date.parse(`${t.replace(' ', 'T')}Z`);
  return Math.max(0, (ms(ate) - ms(de)) / 3_600_000);
}

export async function lerEstadoBackup(caminho: string): Promise<Administracao.EstadoBackup | null> {
  if (caminho === '') return null;
  try {
    const bruto = await readFile(caminho, 'utf8');
    if (bruto.length > 65_536) return null;
    const r = A.EstadoBackup.safeParse(JSON.parse(bruto));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export async function statusDoBackup(
  caminho: string,
  agora = new Date(),
): Promise<Administracao.StatusBackup> {
  const estado = await lerEstadoBackup(caminho);
  const idade = estado?.backup
    ? Math.round(horasEntre(estado.backup.fim, agoraSaoPaulo(agora)) * 10) / 10
    : null;
  return {
    registrado: estado !== null,
    estado,
    idadeHoras: idade,
    nivel: A.nivelDoBackup(idade),
  };
}
