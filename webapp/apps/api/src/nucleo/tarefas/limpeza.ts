/**
 * Tarefa `limpeza` (docs/porte-nucleo.md §3.4, §4.2; NC40–NC45, XN12): a
 * limpeza do núcleo uma vez por dia, só diante do comprovante do backup do
 * dia. Sem ele, roda SÓ a simulação, registra "recusada"
 * (sem_backup_do_dia) com as contagens simuladas e sai com 3 — a unit fica
 * em failed e aparece no monitoramento. Com cleanup.enabled desligado,
 * imprime o aviso do PHP e não faz nada.
 */
import { Nucleo } from '@unificar/shared';
import { executarLimpeza } from '../limpeza';
import { lerConfiguracao } from '../settings';
import { haBackupDoDia } from './comprovante';
import { logDaTarefa } from './log';
import type { DeclaracaoTarefa, ResultadoTarefa } from './tipos';

const M = Nucleo.MENSAGENS_NUCLEO;

export const tarefaLimpeza: DeclaracaoTarefa = {
  nome: 'limpeza',
  agenda: Nucleo.TAREFAS_DO_NUCLEO.limpeza.agenda,
  async executar(ctx): Promise<ResultadoTarefa> {
    const { db } = ctx.banco;
    if (!Nucleo.limpezaLigada(await lerConfiguracao(db, 'cleanup.enabled'))) {
      ctx.linha(M.limpezaDesativada);
      return { situacao: 'ok', motivo: null, contagens: { total: 0, desligada: 1 } };
    }
    const comBackup =
      !ctx.config.LIMPEZA_EXIGE_BACKUP || (await haBackupDoDia(ctx.config.BACKUP_COMPROVANTE));
    const simular = ctx.simular || !comBackup;
    const r = await executarLimpeza(db, ctx.config, {
      simular,
      log: logDaTarefa(ctx.linha),
      parar: ctx.parar,
    });
    const porAlvo: Record<string, number> = {};
    const pulados: string[] = [];
    const comErro: string[] = [];
    for (const [alvo, item] of Object.entries(r.itens)) {
      if (!item) continue;
      porAlvo[alvo] = item.qtd;
      if (item.pulado) pulados.push(alvo);
      if (item.erro !== '') comErro.push(alvo);
    }
    const contagens = { total: r.total, porAlvo, pulados, comErro };
    if (!comBackup && !ctx.simular) {
      ctx.linha(M.limpezaSemBackup);
      return { situacao: 'recusada', motivo: 'sem_backup_do_dia', contagens };
    }
    return { situacao: 'ok', motivo: ctx.parar.aborted ? 'interrompida' : null, contagens };
  },
};
