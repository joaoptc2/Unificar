/**
 * Processo filho dos testes dos tetos do cliente IMAP
 * (test/unidade/meu-imap-tetos.test.ts): roda o ClienteImap do Meu espaço
 * contra o servidor hostil, com o heap que a unit da produção dá ao Node
 * (ou menor), e diz em JSON como terminou e quanto a memória cresceu. Com
 * os defeitos seg1-01/carga1-02/carga1-03, o filho morria ("FATAL ERROR:
 * Reached heap limit") ou passava das centenas de MB.
 *
 * argv: porta, modo ('conectar' | 'listar'), conexões simultâneas, caminho da CA (só 'listar').
 */
import { readFileSync } from 'node:fs';
import { ClienteImap } from '../../src/modulos/meu/email/imap';

const porta = Number(process.argv[2]);
const modo = process.argv[3] ?? 'conectar';
const conexoes = Number(process.argv[4] ?? 1);
const ca = process.argv[5] ? readFileSync(process.argv[5], 'utf8') : undefined;

const antes = process.memoryUsage();
let picoRss = antes.rss;
let picoHeap = antes.heapUsed;
const amostra = setInterval(() => {
  const m = process.memoryUsage();
  picoRss = Math.max(picoRss, m.rss);
  picoHeap = Math.max(picoHeap, m.heapUsed);
}, 20);

async function uma(): Promise<string> {
  const cli = new ClienteImap({
    host: 'imap.hostil.example',
    endereco: '127.0.0.1',
    porta,
    seguranca: 'starttls',
    tempoLimite: 10,
    ...(ca ? { ca } : {}),
  });
  try {
    await cli.conectar();
    if (modo === 'listar') {
      await cli.autenticar('pessoa@example.com', 'senha-ficticia');
      const total = await cli.selecionar('INBOX');
      const lista = await cli.listar(total, 25);
      return `ok ${lista.length}`;
    }
    return 'ok';
  } catch (e) {
    return (e as Error).message;
  } finally {
    cli.fechar();
  }
}

const inicio = Date.now();
const resultados = await Promise.all(Array.from({ length: conexoes }, () => uma()));
clearInterval(amostra);
const m = process.memoryUsage();
process.stdout.write(
  JSON.stringify({
    resultados,
    ms: Date.now() - inicio,
    rssMb: Math.round((Math.max(picoRss, m.rss) - antes.rss) / 1_048_576),
    heapMb: Math.round((Math.max(picoHeap, m.heapUsed) - antes.heapUsed) / 1_048_576),
  }) + '\n',
);
