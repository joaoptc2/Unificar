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
  /** `--simular`: só conta, não grava nada além do registro (a "Simulação" do PHP). */
  simular: boolean;
  /**
   * Uma linha na saída do comando (o journal da unit). Só nomes fixos e
   * números: nunca e-mail, assunto, título, nome nem mensagem de erro com
   * valores (§3.5).
   */
  linha: (texto: string) => void;
  /**
   * Abortado quando o comando recebe SIGTERM ou SIGINT (o systemd parando a
   * unit, o desligamento): a tarefa que trabalha em lotes para entre um lote
   * e outro, sem deixar nada pela metade (porte-chat.md, carga1-01). Ausente
   * fora do comando (testes que chamam a tarefa direto).
   */
  sinal?: AbortSignal;
}

export interface ResultadoTarefa {
  situacao: 'ok' | 'recusada';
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
