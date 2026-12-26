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

/** Só roda quando settings cron.executor (normalizado, abaixo) é este valor. */
export const EXECUTOR_NODE = 'node';
export const CHAVE_EXECUTOR = 'cron.executor';

/**
 * A regra ÚNICA de leitura do cron.executor (seg1-08): minúsculas ASCII e
 * sem nenhum espaço ASCII (espaço, tab, quebra de linha, CR, VT, FF), em
 * qualquer posição. É a mesma do deploy (executor_normalizado em
 * deploy/vps/lib/comum.sh, usada pelo unificar-executor e pelo
 * provisionar.sh, e a do smoke-test.sh): antes o Node aparava com o trim()
 * do JS e rodava com "node\t", enquanto o TRIM do MariaDB e o `mariadb -B`
 * (que escapa o tab) davam "node\t" ao deploy — os dois lados discordavam
 * sobre quem roda as rotinas.
 */
export function executorNormalizado(valor: string | null | undefined): string {
  return (valor ?? '').replace(/[ \t\n\r\v\f]/g, '').replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/**
 * Começo do nome da trava do MariaDB de uma tarefa (GET_LOCK(..., 0)). O
 * GET_LOCK vale para o SERVIDOR inteiro: o executor acrescenta
 * `:<7 primeiros hex do MD5(DATABASE())>` (carga1-06; a regra do
 * EmployeeAccess.php do RH), para que instalações no mesmo MariaDB (testes,
 * ensaio, VPS de testes) não se bloqueiem. Até 64 caracteres: 16 + 40 + 1 + 7.
 */
export const travaDaTarefa = (nome: NomeTarefa): string => `unificar:tarefa:${nome}`;

/**
 * A expressão SQL do nome completo da trava (o `?` é o travaDaTarefa, ou a
 * base do nome de outra trava do app: migrações, teste de e-mail, Aparência,
 * importação da Enfermagem, conversa direta do chat). O GET_LOCK vale para o
 * servidor inteiro; o banco no nome faz dois bancos no mesmo MariaDB não se
 * barrarem, e o mesmo banco continua exclusivo.
 */
export const SQL_NOME_DA_TRAVA = "CONCAT(?, ':', LEFT(MD5(DATABASE()), 7))";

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
  /** Recusada (a limpeza sem o comprovante do backup do dia; a fila em produção sem APP_KEY). */
  recusada: 3,
} as const;

/**
 * retida (carga2-02): a fila parou numa falha de CONFIGURAÇÃO do e-mail
 * (CODIGOS_RETIDA — senha, servidor, envio desligado): a rodada rodou, mas
 * nada sai até alguém consertar a Administração > E-mail. O smoke-test
 * --tarefas a reprova.
 */
export const SituacaoTarefa = z.enum(['ok', 'falha', 'recusada', 'retida']);
export type SituacaoTarefa = z.infer<typeof SituacaoTarefa>;

/**
 * sem_app_key: a fila em produção com o APP_KEY vazio (fid1-04);
 * configuracao_do_email: a fila retida (carga2-02); interrompida: a tarefa
 * recebeu SIGTERM e parou depois da mensagem em voo (carga2-05).
 */
export const MotivoTarefa = z.enum([
  'sem_backup_do_dia',
  'sem_app_key',
  'erro',
  'configuracao_do_email',
  'interrompida',
]);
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
