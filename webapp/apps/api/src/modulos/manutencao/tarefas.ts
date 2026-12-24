/**
 * Tarefa `manutencao-rotina` (docs/porte-manutencao.md MA45, MA99, MA104,
 * MA218-MA225; §3.4, §18.3.3): a rotina do módulo, o `cron` do module.php
 * (M/cron/run.php). Roda pelo comando do núcleo (`node dist/tarefas.js
 * manutencao-rotina`), só com cron.executor = node, com a trava GET_LOCK e o
 * registro de execução do núcleo — as duas rotinas nunca rodam juntas
 * (executor único, §8.5 do plano).
 *
 * Ordem do PHP: passos 0 (aviso de atraso, DM101), 1 (preventivas), 2
 * (calibrações), 3 (estoque) e 4 (notificações lidas) em rotina.ts; o passo
 * 5 (códigos de identificação em lote, até 5 000 por execução) aqui; por
 * fim a auditoria cron_run (os=N calib=N stock=N codes=N), mesmo com
 * passos em erro. `--simular` conta sem gravar nada (nem a auditoria).
 *
 * carga2-04 (XM128): com algum passo em erro (inclusive o erro engolido de um
 * plano ou de um gestor), a rodada termina tudo o que pode, audita e devolve
 * situação "falha" com os passos em `comErro`: o registro diz quais, o
 * comando sai com 1 e o OnFailure da unit dispara. O PHP só registrava o erro
 * no man_cron_log e saía com 0.
 *
 * O registro e a saída levam só contagens (MA223, MA270), nunca nomes.
 */
import { Manutencao } from '@unificar/shared';
import type { DeclaracaoTarefa, ResultadoTarefa } from '../../nucleo/tarefas/tipos';
import { atribuirEmLote, contarSemCodigo } from './codigos';
import { auditarRodada, executarPassos, simularPassos } from './rotina';

/** De hora em hora, aos 5 minutos (o cron.php do PHP roda aos :05). */
export const AGENDA_ROTINA = '*-*-* *:05:00';

export const tarefaManutencaoRotina: DeclaracaoTarefa = {
  nome: 'manutencao-rotina',
  agenda: AGENDA_ROTINA,
  async executar(ctx): Promise<ResultadoTarefa> {
    const { db } = ctx.banco;

    if (ctx.simular) {
      const passos = await simularPassos(db);
      const restam = await contarSemCodigo(db);
      ctx.linha(
        `manutencao-rotina (simulação): ${passos.atrasos} plano(s) atrasado(s), ${passos.os} plano(s) a executar, ` +
          `${passos.calibracoes} calibração(ões) na janela, ${passos.estoque} peça(s) no mínimo, ` +
          `${passos.notificacoesApagadas} notificação(ões) a apagar, ${restam} equipamento(s) sem código.`,
      );
      return { situacao: 'ok', motivo: null, contagens: { ...passos, codigos: 0, restam } };
    }

    // Passos 0 a 4 (M/cron/run.php:122-317), antes do passo 5, na ordem do PHP.
    const { comErro, ...passos } = await executarPassos(db, ctx.config, ctx.linha, ctx.parar);

    // Passo 5 (M/cron/run.php:319-337). carga1-03: depois do SIGTERM não começa
    // (até 5 000 códigos passariam do TimeoutStopSec); a auditoria e o registro
    // saem com o que foi feito e o motivo "interrompida".
    let codigos = 0;
    let restam = 0;
    if (ctx.parar.aborted) {
      ctx.linha('manutencao-rotina: parada pedida; os códigos ficam para a próxima rodada.');
    } else {
      try {
        if ((await contarSemCodigo(db)) > 0) {
          let falhas = 0;
          codigos = await atribuirEmLote(db, Manutencao.LIMITES_MANUTENCAO.codigosPorLoteRotina, () => {
            falhas++;
          });
          if (falhas > 0) {
            ctx.linha(`manutencao-rotina: ${falhas} equipamento(s) sem código por falha.`);
            comErro.push('codigos');
          }
        }
        restam = await contarSemCodigo(db);
        ctx.linha(
          `Códigos de identificação atribuídos: ${codigos}.${restam > 0 ? ` Restam ${restam} para a próxima execução.` : ''}`,
        );
      } catch {
        ctx.linha('manutencao-rotina: ERRO no passo codigos.');
        comErro.push('codigos');
      }
    }

    // Auditoria da rodada (M/cron/run.php:341), uma por rodada.
    if (!(await auditarRodada(db, passos, codigos, ctx.linha))) comErro.push('auditoria');
    const contagens = { ...passos, codigos, restam, ...(comErro.length > 0 ? { comErro } : {}) };
    if (comErro.length > 0) return { situacao: 'falha', motivo: 'erro', contagens };
    return {
      situacao: 'ok',
      motivo: ctx.parar.aborted ? 'interrompida' : null,
      contagens,
    };
  },
};
