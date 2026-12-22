/**
 * Tarefa `manutencao-rotina` (docs/porte-manutencao.md MA45, MA99, MA104;
 * §3.4): a rotina do módulo, o `cron` do module.php (M/cron/run.php). Roda
 * pelo comando do núcleo (`node dist/tarefas.js manutencao-rotina`), só com
 * cron.executor = node, com a trava GET_LOCK e o registro de execução do
 * núcleo — as duas rotinas nunca rodam juntas (executor único, §8.5 do
 * plano).
 *
 * Nesta parte (a), só o PASSO 5: os códigos de identificação em lote, até
 * 5 000 por execução, só quando falta algum, com "Restam M" na saída. A
 * parte (b) acrescenta os passos 1 a 4 ANTES dele, na ordem do PHP, e a
 * auditoria cron_run da rotina inteira (§12).
 *
 * O registro e a saída levam só contagens (codigos, restam), nunca nomes.
 */
import { Manutencao } from '@unificar/shared';
import type { DeclaracaoTarefa, ResultadoTarefa } from '../../nucleo/tarefas/tipos';
import { atribuirEmLote, contarSemCodigo } from './codigos';

/** De hora em hora, aos 5 minutos (o cron.php do PHP roda aos :05). */
export const AGENDA_ROTINA = '*-*-* *:05:00';

export const tarefaManutencaoRotina: DeclaracaoTarefa = {
  nome: 'manutencao-rotina',
  agenda: AGENDA_ROTINA,
  async executar(ctx): Promise<ResultadoTarefa> {
    const { db } = ctx.banco;
    // Passos 1–4 (parte b) entram aqui, antes do passo 5.

    // Passo 5 (M/cron/run.php:289-308).
    let codigos = 0;
    if (ctx.simular) {
      const restam = await contarSemCodigo(db);
      ctx.linha(`manutencao-rotina (simulação): ${restam} equipamento(s) sem código.`);
      return { situacao: 'ok', motivo: null, contagens: { codigos: 0, restam } };
    }
    if ((await contarSemCodigo(db)) > 0) {
      let falhas = 0;
      codigos = await atribuirEmLote(db, Manutencao.LIMITES_MANUTENCAO.codigosPorLoteRotina, () => {
        falhas++;
      });
      if (falhas > 0) ctx.linha(`manutencao-rotina: ${falhas} equipamento(s) sem código por falha.`);
    }
    const restam = await contarSemCodigo(db);
    ctx.linha(
      `Códigos de identificação atribuídos: ${codigos}.${restam > 0 ? ` Restam ${restam} para a próxima execução.` : ''}`,
    );
    return { situacao: 'ok', motivo: null, contagens: { codigos, restam } };
  },
};
