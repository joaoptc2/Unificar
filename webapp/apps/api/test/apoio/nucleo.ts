/**
 * Apoio dos testes dos serviços do núcleo (docs/porte-nucleo.md §7): o
 * harness PHP do núcleo (test/diferencial/php/nucleo.php), as CÓPIAS do
 * banco de testes para os diferenciais que gravam (a fila, a limpeza: o PHP
 * numa cópia, o Node noutra, as duas do mesmo estado) e atalhos de settings.
 *
 * Toda cópia leva o nome do banco de testes mais um sufixo e é apagada no
 * fim do teste; nada aqui toca outro banco.
 */
import { type ChildProcess, execFileSync, execSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { criarBanco, type Banco, type Db } from '@unificar/db';
import { CONFIG_PHP } from './servidorPhp';

const aqui = dirname(fileURLToPath(import.meta.url));
const HARNESS_NUCLEO = resolve(aqui, '../diferencial/php/nucleo.php');

/** O banco de testes da execução (DB_NAME; o mesmo que o PHP lê por UNIFICAR_DB_NAME). */
export const BANCO_TESTE = process.env.DB_NAME ?? 'unificar_webapp_test';

/** A app.key do config de teste do PHP: o APP_KEY do Node nos diferenciais da cifra. */
export const APP_KEY_TESTE = 'chave-fixa-dos-testes-do-webapp-nao-usar-em-producao';

export interface OpcoesPhp {
  /** Banco que o PHP lê (padrão: o de testes). */
  banco?: string;
  /** Outro config.php (UNIFICAR_CONFIG). */
  config?: string;
  /** Opções a mais para o php (ex.: ['-d', 'openssl.cafile=...']). */
  argumentos?: string[];
}

export function consultarNucleoPhp<T = unknown>(
  consultas: ({ tipo: string } & Record<string, unknown>)[],
  o: OpcoesPhp = {},
): T[] {
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [...(o.argumentos ?? []), HARNESS_NUCLEO], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: {
      ...process.env,
      UNIFICAR_CONFIG: o.config ?? CONFIG_PHP,
      UNIFICAR_DB_NAME: o.banco ?? BANCO_TESTE,
    },
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

/**
 * O mesmo harness sem bloquear o processo: os diferenciais do SMTP precisam
 * que o servidor de teste (neste processo) responda enquanto o PHP conversa.
 */
export function consultarNucleoPhpAssincrono<T = unknown>(
  consultas: ({ tipo: string } & Record<string, unknown>)[],
  o: OpcoesPhp = {},
): Promise<T[]> {
  return new Promise((ok, falha) => {
    const filho = spawn(process.env.PHP_BIN ?? 'php', [...(o.argumentos ?? []), HARNESS_NUCLEO], {
      env: {
        ...process.env,
        UNIFICAR_CONFIG: o.config ?? CONFIG_PHP,
        UNIFICAR_DB_NAME: o.banco ?? BANCO_TESTE,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let saida = '';
    let erros = '';
    filho.stdout.on('data', (d: Buffer) => (saida += d.toString('utf8')));
    filho.stderr.on('data', (d: Buffer) => (erros += d.toString('utf8')));
    filho.on('error', falha);
    filho.on('close', (codigo) => {
      if (codigo !== 0) return falha(new Error(`php saiu com ${codigo}: ${erros.slice(0, 2000)}`));
      try {
        ok((JSON.parse(saida) as { resultados: T[] }).resultados);
      } catch (e) {
        falha(e instanceof Error ? e : new Error(String(e)));
      }
    });
    filho.stdin.end(JSON.stringify({ consultas }));
  });
}

/** Opções de conexão do mysql/mariadb-dump (o socket local ou DB_HOST). */
function argumentosDoCliente(): string[] {
  const args = [`--user=${process.env.DB_USER ?? 'root'}`];
  if (process.env.DB_PASSWORD) args.push(`--password=${process.env.DB_PASSWORD}`);
  if (process.env.DB_HOST)
    args.push(`--host=${process.env.DB_HOST}`, `--port=${process.env.DB_PORT ?? '3306'}`);
  else args.push(`--socket=${process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock'}`);
  return args;
}

/** Nome de uma cópia do banco de testes (só [A-Za-z0-9_]). */
export function nomeDaCopia(sufixo: string): string {
  const nome = `${BANCO_TESTE}_${sufixo}`.replace(/[^A-Za-z0-9_]/g, '_');
  if (nome.length > 64) throw new Error('nome de cópia longo demais');
  return nome;
}

/** Cria (ou recria) uma cópia do banco de testes no estado atual. */
export function copiarBanco(destino: string, origem = BANCO_TESTE): void {
  if (!/^[A-Za-z0-9_]+$/.test(destino) || !/^[A-Za-z0-9_]+$/.test(origem) || destino === origem) {
    throw new Error('nome de banco inválido para a cópia');
  }
  const cliente = argumentosDoCliente().join(' ');
  execSync(
    `mariadb ${cliente} -e "DROP DATABASE IF EXISTS \\\`${destino}\\\`; CREATE DATABASE \\\`${destino}\\\`"`,
  );
  execSync(`mariadb-dump ${cliente} --single-transaction ${origem} | mariadb ${cliente} ${destino}`, {
    maxBuffer: 256 * 1024 * 1024,
  });
}

export function apagarBanco(nome: string): void {
  if (!/^[A-Za-z0-9_]+$/.test(nome) || nome === BANCO_TESTE) return;
  execSync(`mariadb ${argumentosDoCliente().join(' ')} -e "DROP DATABASE IF EXISTS \\\`${nome}\\\`"`);
}

/** Um pool para outro banco (as cópias), com a mesma conexão dos testes. */
export function bancoDaCopia(nome: string): Banco {
  return criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: nome,
  });
}

/** Grava (ou apaga, com null) chaves de settings. */
export async function definirSettings(db: Db, valores: Record<string, string | null>): Promise<void> {
  for (const [k, v] of Object.entries(valores)) {
    if (v === null) await db.execute(sql`DELETE FROM settings WHERE setting_key = ${k}`);
    else
      await db.execute(
        sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      );
  }
}

/**
 * O tempo passa para a fila (XN31): recua `reserved_at` de toda linha que o tem em `minutos` — as
 * reservas e as marcas da última tentativa ficam tão velhas quanto ficariam com o relógio do banco
 * adiantado. A fila compara tudo com o NOW() do banco; nada aqui mexe no relógio de verdade.
 */
export async function passarTempoNaFila(db: Db, minutos: number): Promise<void> {
  await db.execute(
    sql`UPDATE mail_queue SET reserved_at = reserved_at - INTERVAL ${minutos} MINUTE WHERE reserved_at IS NOT NULL`,
  );
}

/**
 * A consulta pronta do operador no `deploy/vps/README.md` ("Mensagens esperando a próxima
 * tentativa"; XN31), sem o `sudo mariadb <DB_NOME> -e "SET time_zone = ...;` da frente: o SELECT só
 * de contagem e hora, como o README o publica. Os testes a conferem contra as constantes da fila e
 * contra o `esperaDaFila` — o README tem uma cópia dos números, e ela não pode se afastar do código.
 */
export function consultaDasQueEsperam(): string {
  const readme = readFileSync(resolve(aqui, '../../../../../deploy/vps/README.md'), 'utf8');
  const m = /sudo mariadb <DB_NOME> -e "SET time_zone = '-03:00';\s*(SELECT[^"]+)"\n```/.exec(readme);
  if (!m) throw new Error('sem a consulta "Mensagens esperando a próxima tentativa" no deploy/vps/README.md');
  return m[1]!.trim();
}

/**
 * As contagens numéricas da linha do journal de uma tarefa (`tarefa=<nome> situacao=... chave=n
 * porAlvo.audit=n ...`): o que o `--simular` deixa, já que ele não grava o registro (ver2-carga-02).
 */
export function contagensDoJournal(linhas: readonly string[], tarefa: string): Record<string, number> {
  const linha = linhas.findLast((l) => l.startsWith(`tarefa=${tarefa} `));
  if (!linha) throw new Error(`sem a linha do journal da tarefa ${tarefa}`);
  const contagens: Record<string, number> = {};
  for (const [, chave, valor] of linha.matchAll(/(?:^| )([A-Za-z_.]+)=(\d+)(?= |$)/g)) {
    if (chave !== 'duracao_ms') contagens[chave!] = Number(valor);
  }
  return contagens;
}

/** Apaga as chaves de settings que começam por um dos prefixos. */
export async function apagarSettings(db: Db, ...prefixos: string[]): Promise<void> {
  for (const p of prefixos) await db.execute(sql`DELETE FROM settings WHERE setting_key LIKE ${`${p}%`}`);
}

/** Decodifica quoted-printable (RFC 2045 §6.7): tira as quebras suaves e troca "=XX" pelo byte; o resto é UTF-8. */
export function decodificarQuotedPrintable(texto: string): string {
  const semQuebras = texto.replace(/=\r\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < semQuebras.length; i++) {
    const c = semQuebras[i]!;
    if (c === '=' && /^[0-9A-F]{2}$/.test(semQuebras.slice(i + 1, i + 3))) {
      bytes.push(parseInt(semQuebras.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(...Buffer.from(c, 'utf8'));
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/**
 * A mensagem que chegou ao SMTP de teste num formato comparável entre o PHP
 * e o Node: o ponto dobrado da conversa desfeito, as partes em
 * quoted-printable (o Node, PDN11) decodificadas e marcadas "8bit" como as
 * do PHP, e Date, Message-ID e a fronteira trocados (são aleatórios).
 */
export function normalizarMensagemSmtp(dados: string): string {
  const qp = 'Content-Transfer-Encoding: quoted-printable';
  const semPonto = dados.replace(/(^|\n)\.\./g, '$1.');
  const fim = semPonto.indexOf('\r\n\r\n');
  let cabecalho = semPonto.slice(0, fim);
  let corpo = semPonto.slice(fim + 4);
  const fronteira = /boundary="([^"]+)"/.exec(cabecalho)?.[1];
  if (cabecalho.includes(qp)) {
    cabecalho = cabecalho.replace(qp, 'Content-Transfer-Encoding: 8bit');
    corpo = decodificarQuotedPrintable(corpo);
  } else if (fronteira) {
    corpo = corpo
      .split(`--${fronteira}`)
      .map((parte) => {
        const i = parte.indexOf('\r\n\r\n');
        if (i < 0 || !parte.slice(0, i).includes(qp)) return parte;
        return `${parte.slice(0, i).replace(qp, 'Content-Transfer-Encoding: 8bit')}\r\n\r\n${decodificarQuotedPrintable(parte.slice(i + 4))}`;
      })
      .join(`--${fronteira}`);
  }
  let m = `${cabecalho}\r\n\r\n${corpo}`
    .replace(/^Date: .*$/m, 'Date: X')
    .replace(/^Message-ID: <[0-9a-f]{24}@/m, 'Message-ID: <X@');
  if (fronteira) m = m.split(fronteira).join('=_Portal_X');
  return m;
}

/** A linha mais longa da mensagem, em bytes (sem o CRLF). */
export function linhaMaisLonga(dados: string): number {
  return Math.max(...dados.split('\r\n').map((l) => Buffer.byteLength(l, 'utf8')));
}

export interface ExecucaoDoComando {
  codigo: number | null;
  /** A saída inteira do comando (o que o journal guardaria). */
  saida: string;
  /** Tempo de parede, do spawn ao fim (ms). */
  ms: number;
  /** Pico de memória residente do processo (VmHWM, KiB), lido do /proc enquanto roda; 0 sem /proc. */
  picoKiB: number;
}

/**
 * O comando das tarefas de verdade (`src/tarefas.ts` pelo tsx, ou o
 * `dist/tarefas.js` do build com `compilado`), num processo à parte, contra
 * o banco `banco`: lê a configuração do ambiente como em produção
 * (carregarConfig). Assíncrono: o SMTP de teste roda neste processo e
 * precisa do laço livre. Nenhuma variável MAIL_* do ambiente de quem testa
 * passa adiante. O pico de memória só vale para o compilado (o tsx abre um
 * segundo processo).
 */
export function rodarComandoDasTarefas(
  argumentos: string[],
  banco: string,
  extra: Record<string, string> = {},
  opcoes: {
    compilado?: boolean;
    /**
     * Um processo só (`node --import tsx`), sem o processo do tsx na frente: o sinal do teste
     * (SIGTERM, SIGKILL) chega ao próprio comando (carga2-01, carga2-05).
     */
    umProcesso?: boolean;
    aoIniciar?: (filho: ChildProcess) => void;
  } = {},
): Promise<ExecucaoDoComando> {
  const api = resolve(aqui, '../..');
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !k.startsWith('MAIL_')) env[k] = v;
  }
  Object.assign(env, {
    NODE_ENV: 'test',
    APP_URL: 'http://localhost:5173',
    BASE_PATH: '/app',
    LOG_LEVEL: 'silent',
    ...(process.env.DB_HOST
      ? { DB_HOST: process.env.DB_HOST, DB_PORT: process.env.DB_PORT ?? '3306' }
      : { DB_SOCKET: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    DB_USER: process.env.DB_USER ?? 'root',
    DB_PASSWORD: process.env.DB_PASSWORD ?? '',
    DB_NAME: banco,
    SESSION_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres-0123456789',
    APP_KEY: APP_KEY_TESTE,
    ...extra,
  });
  const [programa, args] = opcoes.compilado
    ? [process.execPath, ['dist/tarefas.js', ...argumentos]]
    : opcoes.umProcesso
      ? [process.execPath, ['--import', 'tsx', 'src/tarefas.ts', ...argumentos]]
      : [resolve(api, 'node_modules/.bin/tsx'), ['src/tarefas.ts', ...argumentos]];
  return new Promise((ok, falha) => {
    const t0 = performance.now();
    const filho = spawn(programa, args, { cwd: api, env, stdio: ['ignore', 'pipe', 'pipe'] });
    opcoes.aoIniciar?.(filho);
    let saida = '';
    let picoKiB = 0;
    const amostrar = () => {
      try {
        const m = /VmHWM:\s+(\d+) kB/.exec(readFileSync(`/proc/${filho.pid}/status`, 'utf8'));
        if (m) picoKiB = Math.max(picoKiB, Number(m[1]));
      } catch {
        // o processo acabou (ou não há /proc)
      }
    };
    const relogio = setInterval(amostrar, 20);
    filho.stdout.on('data', (d: Buffer) => (saida += d.toString('utf8')));
    filho.stderr.on('data', (d: Buffer) => (saida += d.toString('utf8')));
    filho.on('error', (e) => {
      clearInterval(relogio);
      falha(e);
    });
    filho.on('exit', amostrar);
    filho.on('close', (codigo) => {
      clearInterval(relogio);
      ok({ codigo, saida, ms: Math.round(performance.now() - t0), picoKiB });
    });
  });
}

/** Gerador pseudoaleatório com semente fixa (mulberry32): os sorteios dos diferenciais se repetem. */
export function sorteador(semente: number): () => number {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function escolher<T>(r: () => number, lista: readonly T[]): T {
  return lista[Math.floor(r() * lista.length)]!;
}
