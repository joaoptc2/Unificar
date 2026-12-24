/**
 * Executor das tarefas agendadas (docs/porte-nucleo.md §3.4, §3.5; XN14,
 * XN15, XN19): o que o `node dist/tarefas.js <nome>` faz antes, durante e
 * depois de cada tarefa.
 *
 *  1. Registro: as tarefas do núcleo e as do `jobs` de cada defineModule;
 *     nome fora do padrão ou repetido → recusa subir.
 *  2. Executor único: settings `cron.executor` (sem espaço ASCII nenhum,
 *     minúsculas: Nucleo.executorNormalizado, a mesma regra do deploy —
 *     seg1-08) diferente de `node` — inclusive ausente — → nada a fazer,
 *     código 0, nada gravado (o PHP é quem roda; plano §8.5).
 *  3. Trava: GET_LOCK('unificar:tarefa:<nome>:<md5 do banco, 7>', 0) numa
 *     conexão própria do pool — o nome leva o banco, porque o GET_LOCK vale
 *     para o servidor inteiro (carga1-06) —; ocupada → nada a fazer, código
 *     0. Liberada (e a conexão devolvida) em qualquer saída.
 *  4. Registro de execução: `tarefas.<nome>.ultima_execucao` em settings (o
 *     JSON de Nucleo.RegistroExecucao; em produção, pela visão
 *     unificar_webapp_configuracoes — nucleo/settings.ts) e uma linha no
 *     journal — só nomes fixos e números, nunca dado pessoal nem a mensagem
 *     de um erro. O `--simular` só imprime a linha: o registro é o da última
 *     execução de verdade (ver2-carga-02).
 *
 * Códigos de saída: 0 executou (ou não era a vez), 1 falhou (o erro que sai
 * da tarefa, ou a situação "falha" que ela devolve com as contagens), 2 uso
 * inválido, 3 recusada (a limpeza sem o comprovante do backup do dia).
 */
import type { PoolConnection } from 'mysql2/promise';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../config';
import { agoraSaoPaulo } from '../datas';
import type { ModuloDefinido } from '../modulos';
import { gravarConfiguracao, lerConfiguracao, tabelaDeConfiguracoes } from '../settings';
import { tarefaFilaEmail } from './filaEmail';
import { tarefaLimpeza } from './limpeza';
import type { ContextoTarefa, DeclaracaoTarefa, ResultadoTarefa } from './tipos';

const T = Nucleo;
const M = Nucleo.MENSAGENS_NUCLEO;

export interface TarefaRegistrada {
  tarefa: DeclaracaoTarefa;
  /** 'nucleo' ou o slug do módulo dono. */
  origem: string;
}

/** As tarefas do núcleo e as dos módulos; recusa nome fora do padrão, sem o slug do módulo ou repetido. */
export function registroDeTarefas(modulos: readonly ModuloDefinido[]): Map<string, TarefaRegistrada> {
  const registro = new Map<string, TarefaRegistrada>();
  const incluir = (tarefa: DeclaracaoTarefa, origem: string) => {
    if (!T.NomeTarefa.safeParse(tarefa.nome).success) {
      throw new Error(`Tarefa com nome inválido (${origem}): ${JSON.stringify(tarefa.nome)}`);
    }
    if (origem !== 'nucleo' && !tarefa.nome.startsWith(`${origem}-`)) {
      throw new Error(`A tarefa ${tarefa.nome} do módulo ${origem} precisa começar por "${origem}-".`);
    }
    if (registro.has(tarefa.nome)) throw new Error(`Tarefa repetida: ${tarefa.nome}`);
    registro.set(tarefa.nome, { tarefa, origem });
  };
  incluir(tarefaFilaEmail, 'nucleo');
  incluir(tarefaLimpeza, 'nucleo');
  for (const m of modulos) for (const j of m.jobs ?? []) incluir(j, m.slug);
  return registro;
}

/** A listagem do `--listar` (o provisionar.sh escreve um timer por tarefa a partir dela). */
export function listarTarefas(
  modulos: readonly ModuloDefinido[],
): { nome: string; agenda: string; origem: string }[] {
  return [...registroDeTarefas(modulos).values()].map(({ tarefa, origem }) => ({
    nome: tarefa.nome,
    agenda: tarefa.agenda,
    origem,
  }));
}

export interface OpcoesExecucao {
  banco: Banco;
  config: Config;
  modulos: readonly ModuloDefinido[];
  simular?: boolean;
  /** Uma linha de saída (o journal). */
  saida: (linha: string) => void;
  /** carga2-05: o SIGTERM do comando (tarefas.ts). */
  parar?: AbortSignal;
}

/** A linha do journal: só nomes fixos e números (§3.5). */
function linhaDoJournal(r: Nucleo.RegistroExecucao): string {
  const partes = [`tarefa=${r.tarefa}`, `situacao=${r.situacao}`, `duracao_ms=${r.duracaoMs}`];
  if (r.motivo) partes.push(`motivo=${r.motivo}`);
  for (const [k, v] of Object.entries(r.contagens)) {
    if (typeof v === 'number') partes.push(`${k}=${v}`);
    else if (Array.isArray(v)) partes.push(`${k}=${v.join(',') || '-'}`);
    else if (v && typeof v === 'object') {
      for (const [a, n] of Object.entries(v)) partes.push(`${k}.${a}=${n}`);
    }
  }
  return partes.join(' ');
}

/** Pega a trava da tarefa numa conexão própria; null = ocupada (a conexão já foi devolvida). */
export async function pegarTrava(banco: Banco, nome: string): Promise<PoolConnection | null> {
  const conexao = await banco.pool.getConnection();
  try {
    const [linhas] = await conexao.query(`SELECT GET_LOCK(${T.SQL_NOME_DA_TRAVA}, 0) AS ok`, [
      T.travaDaTarefa(nome),
    ]);
    if (Number((linhas as { ok: number | null }[])[0]?.ok) === 1) return conexao;
  } catch (e) {
    conexao.release();
    throw e;
  }
  conexao.release();
  return null;
}

export async function soltarTrava(conexao: PoolConnection, nome: string): Promise<void> {
  try {
    await conexao.query(`SELECT RELEASE_LOCK(${T.SQL_NOME_DA_TRAVA})`, [T.travaDaTarefa(nome)]);
  } finally {
    conexao.release();
  }
}

/** Executa uma tarefa pelo nome e devolve o código de saída do comando. */
export async function executarTarefa(nome: string, o: OpcoesExecucao): Promise<number> {
  let registro: Map<string, TarefaRegistrada>;
  try {
    registro = registroDeTarefas(o.modulos);
  } catch (e) {
    o.saida(`registro de tarefas inválido: ${(e as Error).message}`);
    return T.SAIDA_TAREFA.usoInvalido;
  }
  const entrada = registro.get(nome);
  if (!entrada) {
    o.saida(`tarefa desconhecida: ${T.NomeTarefa.safeParse(nome).success ? nome : '(nome inválido)'}`);
    return T.SAIDA_TAREFA.usoInvalido;
  }
  const { db } = o.banco;
  const executor = T.executorNormalizado(await lerConfiguracao(db, T.CHAVE_EXECUTOR));
  if (executor !== T.EXECUTOR_NODE) {
    o.saida(M.executorEhPhp);
    return T.SAIDA_TAREFA.ok;
  }
  const trava = await pegarTrava(o.banco, nome);
  if (!trava) {
    o.saida(M.tarefaEmAndamento(nome));
    return T.SAIDA_TAREFA.ok;
  }

  const inicio = agoraSaoPaulo();
  const t0 = performance.now();
  let resultado: ResultadoTarefa;
  let codigo: number;
  try {
    const ctx: ContextoTarefa = {
      banco: o.banco,
      config: o.config,
      simular: o.simular === true,
      linha: o.saida,
      parar: o.parar ?? new AbortController().signal,
    };
    try {
      resultado = await entrada.tarefa.executar(ctx);
      // A falha devolvida pela tarefa (manutenção carga2-04) sai com 1, como o erro que escapa dela.
      codigo =
        resultado.situacao === 'recusada'
          ? T.SAIDA_TAREFA.recusada
          : resultado.situacao === 'falha'
            ? T.SAIDA_TAREFA.falha
            : T.SAIDA_TAREFA.ok;
    } catch (e) {
      // Só a classe do erro e o código do banco: a mensagem pode ter valores.
      const erro = e as { name?: string; code?: string; cause?: { code?: string } };
      o.saida(`tarefa=${nome} erro=${erro.name ?? 'Error'} codigo=${erro.code ?? erro.cause?.code ?? '-'}`);
      resultado = { situacao: 'ok', motivo: 'erro', contagens: {} };
      codigo = T.SAIDA_TAREFA.falha;
    }
    const execucao = T.RegistroExecucao.parse({
      tarefa: nome,
      inicio,
      fim: agoraSaoPaulo(),
      duracaoMs: Math.max(0, Math.round(performance.now() - t0)),
      situacao: codigo === T.SAIDA_TAREFA.falha ? 'falha' : resultado.situacao,
      motivo: resultado.motivo,
      contagens: resultado.contagens,
      versao: o.config.UNIFICAR_VERSAO,
    });
    // ver2-carga-02: o `--simular` só imprime (a linha leva as contagens). O registro é o da última
    // execução de verdade — o que o smoke-test --tarefas, o checkup e o diagnóstico da fila leem; um
    // "ok" simulado escondia uma fila retida ou uma limpeza recusada até a próxima rodada.
    if (!o.simular) {
      await gravarConfiguracao(
        db,
        T.chaveExecucao(nome),
        JSON.stringify(execucao),
        tabelaDeConfiguracoes(o.config),
      );
    }
    o.saida(linhaDoJournal(execucao));
    return codigo;
  } finally {
    await soltarTrava(trava, nome);
  }
}
