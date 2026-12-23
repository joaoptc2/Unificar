/**
 * Entrada do comando das tarefas agendadas (docs/porte-nucleo.md §3.4):
 *
 *   node dist/tarefas.js --listar            # JSON: nome, agenda e origem de cada tarefa
 *   node dist/tarefas.js <nome>              # executa uma tarefa
 *   node dist/tarefas.js limpeza --simular   # só conta (a "Simulação" do PHP)
 *
 * Um timer do systemd por tarefa chama este comando (a unit modelo
 * deploy/vps/systemd/unificar-tarefa@.service, ligada só no dia da
 * virada). Ele só roda quando settings cron.executor = node, segura
 * GET_LOCK('unificar:tarefa:<nome>') durante a execução e grava o registro
 * sem dado pessoal (nucleo/tarefas/executor.ts).
 * Códigos de saída: 0 executou ou não era a vez, 1 falhou, 2 uso inválido,
 * 3 recusada.
 *
 * SIGTERM e SIGINT (o systemd parando a unit, o desligamento) não matam o
 * processo no meio de um lote: abortam o `sinal` do contexto, e a tarefa
 * que trabalha em lotes para entre um e outro (o executor grava o registro
 * e solta a trava como em qualquer saída). Um segundo sinal encerra na hora.
 */
import { criarBanco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { carregarConfig } from './config';
import { MODULOS } from './modulos';
import { executarTarefa, listarTarefas } from './nucleo/tarefas/executor';

const USO = 'uso: node dist/tarefas.js --listar | <nome> [--simular]';

async function principal(argumentos: string[]): Promise<number> {
  const saida = (linha: string) => process.stdout.write(`${linha}\n`);
  if (argumentos.length === 1 && argumentos[0] === '--listar') {
    saida(JSON.stringify(listarTarefas(MODULOS)));
    return Nucleo.SAIDA_TAREFA.ok;
  }
  const opcoes = argumentos.filter((a) => a.startsWith('-'));
  const nomes = argumentos.filter((a) => !a.startsWith('-'));
  const desconhecidas = opcoes.filter((o) => o !== '--simular');
  if (nomes.length !== 1 || desconhecidas.length > 0) {
    saida(USO);
    return Nucleo.SAIDA_TAREFA.usoInvalido;
  }

  const parada = new AbortController();
  const parar = () => {
    if (parada.signal.aborted) process.exit(Nucleo.SAIDA_TAREFA.falha);
    saida('sinal de parada recebido: a tarefa termina no fim do lote em andamento');
    parada.abort();
  };
  process.on('SIGTERM', parar);
  process.on('SIGINT', parar);

  const config = carregarConfig();
  const banco = criarBanco({
    ...(config.DB_SOCKET ? { socketPath: config.DB_SOCKET } : { host: config.DB_HOST, port: config.DB_PORT }),
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    connectionLimit: 4,
  });
  try {
    return await executarTarefa(nomes[0]!, {
      banco,
      config,
      modulos: MODULOS,
      simular: opcoes.includes('--simular'),
      saida,
      sinal: parada.signal,
    });
  } finally {
    await banco.encerrar();
  }
}

principal(process.argv.slice(2)).then(
  (codigo) => process.exit(codigo),
  (e: unknown) => {
    // Só a classe e o código do erro: a mensagem pode trazer valores (LGPD).
    const erro = e as { name?: string; code?: string };
    process.stdout.write(`falha: ${erro.name ?? 'Error'} codigo=${erro.code ?? '-'}\n`);
    process.exit(Nucleo.SAIDA_TAREFA.falha);
  },
);
