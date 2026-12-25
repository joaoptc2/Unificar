/**
 * Contrato das tarefas agendadas (docs/porte-nucleo.md §3.4): o que o
 * executor entrega a cada tarefa e o que ela devolve. As do núcleo moram em
 * ./filaEmail.ts e ./limpeza.ts; as dos módulos chegam pelo `jobs` do
 * defineModule (nucleo/modulos.ts).
 */
import type { Banco } from '@unificar/db';
import type { Nucleo } from '@unificar/shared';
import type { Config } from '../../config';

export interface ContextoTarefa {
  banco: Banco;
  config: Config;
  /**
   * `--simular`: só conta e imprime (a "Simulação" do PHP); não grava nada, nem o registro da
   * execução, que continua o da última de verdade (ver2-carga-02).
   */
  simular: boolean;
  /**
   * Uma linha na saída do comando (o journal da unit). Só nomes fixos e
   * números: nunca e-mail, assunto, título, nome nem mensagem de erro com
   * valores (§3.5).
   */
  linha: (texto: string) => void;
  /**
   * carga2-05: o SIGTERM do systemd (parada, prazo da unit) ou o SIGINT de
   * quem roda à mão. A tarefa termina o que está em voo (a mensagem da fila,
   * o lote da limpeza ou da chat-retencao, porte-chat.md carga1-01), não
   * começa mais nada e devolve o que fez.
   */
  parar: AbortSignal;
}

export interface ResultadoTarefa {
  /**
   * falha (núcleo, manutenção carga2-04; carga1-04 da revisão 1 da etapa
   * 6a): a tarefa terminou o que pôde, mas uma parte deu erro (erro do banco
   * num passo, varredura suspensa) — o registro guarda as contagens e o
   * comando sai com 1 (o OnFailure da unit; o smoke-test --tarefas reprova);
   * um erro que sai da tarefa também vira falha, sem contagens.
   */
  situacao: 'ok' | 'recusada' | 'retida' | 'falha';
  motivo: Nucleo.MotivoTarefa | null;
  /**
   * Só números com nomes fixos; a limpeza acrescenta `porAlvo`, `pulados` e
   * `comErro` (nomes de alvo). Conferido por Nucleo.ContagensTarefa antes de
   * gravar.
   */
  contagens: Record<string, number | Record<string, number> | string[]>;
}

export interface DeclaracaoTarefa {
  /** `^[a-z][a-z0-9-]{0,39}$`; as dos módulos começam pelo slug. */
  nome: string;
  /** Expressão OnCalendar do systemd (fuso do servidor), lida pelo provisionar.sh. */
  agenda: string;
  executar(ctx: ContextoTarefa): Promise<ResultadoTarefa>;
}
