/**
 * Tarefa `fila-email` (docs/porte-nucleo.md §3.4; NC31, NC33): processa a
 * fila mail_queue com o limite da rodada (TAREFAS_FILA_LIMITE, 300 como o
 * cron.php), a cada 5 minutos. A saída e o registro levam só as contagens.
 * `--simular` só conta (nada é enviado). Com retidas (falha de configuração
 * do e-mail), a rodada fica "retida" e imprime a dica do cron.php
 * (carga2-02); com SIGTERM, termina a mensagem em voo e para (carga2-05).
 * A tarefa respeita a espera entre as tentativas (XN31: a mensagem que falhou
 * só volta 60 min depois); quem pode ignorá-la é só o "Processar agora". A
 * rodada e o `--simular` contam as que esperam (`esperando`) e, com alguma,
 * dizem quando a primeira volta — senão, numa queda do SMTP, a rodada devolve
 * zeros com mensagens pendentes, sem explicação (ver1-carga-02).
 */
import { Nucleo } from '@unificar/shared';
import { ESPERA_ENTRE_TENTATIVAS_MIN, esperaDaFila, estatisticaDaFila, processarFila } from '../email/fila';
import { conferidorDeDestino } from '../email/redeSegura';
import { logDaTarefa } from './log';
import type { ContextoTarefa, DeclaracaoTarefa, ResultadoTarefa } from './tipos';

/** XN31: a linha "N esperando a próxima tentativa…", só quando há alguma. */
function dizerAEspera(ctx: ContextoTarefa, e: { esperando: number; proximaTentativa: string | null }) {
  if (e.esperando > 0) {
    ctx.linha(
      Nucleo.MENSAGENS_NUCLEO.filaEsperando(e.esperando, ESPERA_ENTRE_TENTATIVAS_MIN, e.proximaTentativa),
    );
  }
}

export const tarefaFilaEmail: DeclaracaoTarefa = {
  nome: 'fila-email',
  agenda: Nucleo.TAREFAS_DO_NUCLEO['fila-email'].agenda,
  async executar(ctx): Promise<ResultadoTarefa> {
    if (ctx.simular) {
      const e = await estatisticaDaFila(ctx.banco.db);
      dizerAEspera(ctx, e);
      return {
        situacao: 'ok',
        motivo: null,
        contagens: { pendentes: e.pendentes, retidos: e.retidos, esperando: e.esperando },
      };
    }
    // fid1-04 (XN22): nenhum APP_KEY reproduz a chave de uma app.key presente e vazia no config.php, e o
    // vazio daqui vale "app.key ausente"; em produção, vazio é esquecimento — recusa com o porquê.
    if (ctx.config.NODE_ENV === 'production' && ctx.config.APP_KEY === '') {
      ctx.linha(Nucleo.MENSAGENS_NUCLEO.filaSemAppKey);
      return { situacao: 'recusada', motivo: 'sem_app_key', contagens: {} };
    }
    const r = await processarFila(ctx.banco.db, ctx.config, ctx.config.TAREFAS_FILA_LIMITE, {
      log: logDaTarefa(ctx.linha),
      parar: ctx.parar,
      // XA17 (etapa 3): a cada conexão, o IP conferido pela trava de rede.
      conferirDestino: conferidorDeDestino(ctx.config),
    });
    ctx.linha(
      `fila-email: ${r.enviados} enviado(s), ${r.falhas} falha(s), ${r.reagendados} reagendado(s), ${r.retidos} retida(s)`,
    );
    // XN31 (ver1-carga-02): depois da rodada, as que ficaram esperando a próxima tentativa.
    const espera = await esperaDaFila(ctx.banco.db);
    dizerAEspera(ctx, espera);
    const contagens = { ...r, esperando: espera.esperando };
    if (r.retidos > 0) {
      // carga2-02: retida não é "ok" — nada sai até consertar a configuração (o smoke a reprova).
      ctx.linha(Nucleo.MENSAGENS_NUCLEO.filaRetida);
      return { situacao: 'retida', motivo: 'configuracao_do_email', contagens };
    }
    return { situacao: 'ok', motivo: ctx.parar.aborted ? 'interrompida' : null, contagens };
  },
};
