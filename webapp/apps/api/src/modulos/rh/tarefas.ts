/**
 * Tarefa `rh-rotina` (docs/porte-rh.md §3.3, RHA102–RHA107): a rotina do
 * módulo, o `cron` do R/module.php:418-428. Roda pelo comando do núcleo
 * (`node dist/tarefas.js rh-rotina`), só com cron.executor = node, com a
 * trava GET_LOCK e o registro de execução do núcleo — as duas rotinas nunca
 * rodam juntas (executor único).
 *
 * Nesta parte (a), só o passo `limpeza` (R/cron/cleanup.php), que no cron
 * do PHP é o ÚLTIMO; as partes (b) e (c) acrescentam aniversários,
 * vencimentos e vacinas ANTES dele, na ordem do module.php.
 *
 * Cadência: a do cron do PHP, que chama o `cron` de cada módulo a cada
 * execução do cron.php (de hora em hora, aos :05, no unificar-cron.timer).
 *
 * O registro e a saída levam só contagens; o motivo de uma suspensão é um
 * nome fixo (`comErro: ['orfaos']`). Com algum `comErro` (um passo que
 * parou por erro do banco, a varredura de órfãos suspensa), a situação é
 * 'falha' e o comando sai com 1 (carga1-04 da revisão 1): antes saía com 0
 * e "ok", e nem o systemd nem o smoke-test --tarefas viam a rotina parada.
 *
 * Pasta de órfãos que existe mas não se lê, ou órfão que não sai (etapa 6a,
 * Deploy): o resto do passo roda, a saída leva as contagens e a tarefa sai
 * com erro (FalhaDaLimpezaRh: código 1, a unit em "failed", o aviso de falha
 * e o "FALHOU" do smoke-test --tarefas). Antes do modo "sem PHP" do
 * permissoes.sh (etapa 11) as pastas do RH são do usuário do PHP; ligar o
 * executor node antes disso dá esse erro de hora em hora, sem apagar arquivo.
 */
import type { DeclaracaoTarefa, ResultadoTarefa } from '../../nucleo/tarefas/tipos';
import { limpezaRh } from './limpeza';
// parte (c): início
import { passosDaParteC } from './tarefasParteC';
// parte (c): fim

/** A limpeza de órfãos não conseguiu ler uma pasta ou apagar um arquivo (só o código, nunca o caminho). */
export class FalhaDaLimpezaRh extends Error {
  override readonly name = 'LimpezaRh';
  constructor(readonly code: 'PASTA_SEM_ACESSO' | 'ORFAOS_NAO_APAGADOS') {
    super(code);
  }
}

/** De hora em hora, aos 5 minutos (o cron.php do PHP roda aos :05). */
export const AGENDA_ROTINA_RH = '*-*-* *:05:00';

export const tarefaRhRotina: DeclaracaoTarefa = {
  nome: 'rh-rotina',
  agenda: AGENDA_ROTINA_RH,
  async executar(ctx): Promise<ResultadoTarefa> {
    // Passos das partes (b) e (c) entram aqui, antes da limpeza.
    // parte (c): início — `canal` e `aniversarios`, no começo (docs/porte-rh-parte-c.md §3.6)
    const parteC = await passosDaParteC(ctx);
    // parte (c): fim
    if (ctx.parar.aborted) return { situacao: 'ok', motivo: null, contagens: {} };
    const { relatorio, erro } = await limpezaRh({
      db: ctx.banco.db,
      config: ctx.config,
      simular: ctx.simular,
      linha: ctx.linha,
    });
    const comErro: string[] = [];
    // parte (c): início
    comErro.push(...parteC.comErro);
    // parte (c): fim
    if (erro) comErro.push('limpeza');
    if (relatorio.orfaosSuspensa) comErro.push('orfaos');
    const contagens: ResultadoTarefa['contagens'] = {
      // parte (c): início
      ...parteC.contagens,
      // parte (c): fim
      notificacoesApagadas: relatorio.notificacoesApagadas,
      marcasDeVencimentoZeradas: relatorio.marcasDeVencimentoZeradas,
      envioPublicoApagados: relatorio.envioPublicoApagados,
      orfaosRemovidos: relatorio.orfaosRemovidos,
      orfaosNaDuvida: relatorio.orfaosNaDuvida,
      cacheExpiradoApagado: relatorio.cacheExpiradoApagado,
    };
    if (comErro.length) contagens.comErro = comErro;
    // Depois do passo inteiro (as linhas do banco já foram tratadas e a saída
    // leva as contagens): a falha de pasta não fica em silêncio.
    if (relatorio.orfaosPastasSemAcesso > 0) throw new FalhaDaLimpezaRh('PASTA_SEM_ACESSO');
    if (relatorio.orfaosNaoApagados > 0) throw new FalhaDaLimpezaRh('ORFAOS_NAO_APAGADOS');
    if (comErro.length) return { situacao: 'falha', motivo: 'erro', contagens };
    return { situacao: 'ok', motivo: null, contagens };
  },
};
