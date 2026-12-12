/**
 * Tarefas agendadas do Node (§3.4–§3.5 de docs/porte-nucleo.md): nome,
 * códigos de saída e o registro de execução gravado em settings. O executor
 * mora em apps/api/src/nucleo/tarefas/ e a entrada do comando em
 * apps/api/src/tarefas.ts.
 */
import { z } from 'zod';
import { DataHoraBanco } from './comum';

/** Nome de tarefa: o do núcleo ou `<slug do módulo>-<nome>`. */
export const NomeTarefa = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
export type NomeTarefa = z.infer<typeof NomeTarefa>;

/** As tarefas do núcleo desta etapa e a agenda proposta (OnCalendar do systemd). */
export const TAREFAS_DO_NUCLEO = {
  'fila-email': { agenda: '*:0/5' },
  limpeza: { agenda: '*-*-* 04:20' },
} as const;

/** Só roda quando settings cron.executor (aparado, minúsculas) é este valor. */
export const EXECUTOR_NODE = 'node';
export const CHAVE_EXECUTOR = 'cron.executor';

/** Nome da trava do MariaDB de uma tarefa (GET_LOCK(..., 0)). */
export const travaDaTarefa = (nome: NomeTarefa): string => `unificar:tarefa:${nome}`;

/** Chave de settings do registro da última execução. */
export const chaveExecucao = (nome: NomeTarefa): string => `tarefas.${nome}.ultima_execucao`;

/** Códigos de saída do comando (§3.4). */
export const SAIDA_TAREFA = {
  /** Executou, ou não era a vez (executor é o PHP; trava ocupada). */
  ok: 0,
  /** Erro não tratado. */
  falha: 1,
  /** Tarefa ou opção desconhecida. */
  usoInvalido: 2,
  /** Recusada (a limpeza sem o comprovante do backup do dia). */
  recusada: 3,
} as const;

export const SituacaoTarefa = z.enum(['ok', 'falha', 'recusada']);
export type SituacaoTarefa = z.infer<typeof SituacaoTarefa>;

export const MotivoTarefa = z.enum(['sem_backup_do_dia', 'erro']);
export type MotivoTarefa = z.infer<typeof MotivoTarefa>;

/**
 * Contagens: só números com nomes fixos. A limpeza acrescenta `porAlvo`,
 * `pulados` e `comErro` (nomes de alvo, nunca a mensagem do erro).
 */
const Contagem = z.number().int().nonnegative();
const NomeFixo = z.string().regex(/^[a-z][a-zA-Z0-9_]{0,39}$/);
export const ContagensTarefa = z
  .object({
    porAlvo: z.record(NomeFixo, Contagem).optional(),
    pulados: z.array(NomeFixo).optional(),
    comErro: z.array(NomeFixo).optional(),
  })
  .catchall(Contagem);
export type ContagensTarefa = z.infer<typeof ContagensTarefa>;

/**
 * O JSON de settings `tarefas.<nome>.ultima_execucao` (§3.5). Sem dado
 * pessoal: nenhum texto livre além do nome da tarefa e da versão.
 */
export const RegistroExecucao = z.strictObject({
  tarefa: NomeTarefa,
  inicio: DataHoraBanco,
  fim: DataHoraBanco,
  duracaoMs: z.number().int().nonnegative(),
  situacao: SituacaoTarefa,
  motivo: MotivoTarefa.nullable(),
  contagens: ContagensTarefa,
  versao: z.string().regex(/^[0-9a-zA-Z._-]{0,40}$/),
});
export type RegistroExecucao = z.infer<typeof RegistroExecucao>;
