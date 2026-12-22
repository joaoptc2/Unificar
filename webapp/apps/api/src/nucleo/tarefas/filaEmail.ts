/**
 * Tarefa `fila-email` (docs/porte-nucleo.md §3.4; NC31, NC33): processa a
 * fila mail_queue com o limite da rodada (TAREFAS_FILA_LIMITE, 300 como o
 * cron.php), a cada 5 minutos. A saída e o registro levam só as contagens.
 * `--simular` só conta (nada é enviado).
 */
import { Nucleo } from '@unificar/shared';
import { estatisticaDaFila, processarFila } from '../email/fila';
import { conferidorDeDestino } from '../email/redeSegura';
import { logDaTarefa } from './log';
import type { DeclaracaoTarefa, ResultadoTarefa } from './tipos';

export const tarefaFilaEmail: DeclaracaoTarefa = {
  nome: 'fila-email',
  agenda: Nucleo.TAREFAS_DO_NUCLEO['fila-email'].agenda,
  async executar(ctx): Promise<ResultadoTarefa> {
    if (ctx.simular) {
      const e = await estatisticaDaFila(ctx.banco.db);
      return { situacao: 'ok', motivo: null, contagens: { pendentes: e.pendentes, retidos: e.retidos } };
    }
    const r = await processarFila(ctx.banco.db, ctx.config, ctx.config.TAREFAS_FILA_LIMITE, {
      log: logDaTarefa(ctx.linha),
      // XA17 (etapa 3): a cada conexão, o IP conferido pela trava de rede.
      conferirDestino: conferidorDeDestino(ctx.config),
    });
    ctx.linha(
      `fila-email: ${r.enviados} enviado(s), ${r.falhas} falha(s), ${r.reagendados} reagendado(s), ${r.retidos} retida(s)`,
    );
    return { situacao: 'ok', motivo: null, contagens: { ...r } };
  },
};
