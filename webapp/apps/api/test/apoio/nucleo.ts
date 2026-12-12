/**
 * Apoio dos testes dos serviços do núcleo (docs/porte-nucleo.md §7): o
 * harness PHP do núcleo (test/diferencial/php/nucleo.php), as CÓPIAS do
 * banco de testes para os diferenciais que gravam (a fila, a limpeza: o PHP
 * numa cópia, o Node noutra, as duas do mesmo estado) e atalhos de settings.
 *
 * Toda cópia leva o nome do banco de testes mais um sufixo e é apagada no
 * fim do teste; nada aqui toca outro banco.
 */
import { execFileSync, execSync, spawn } from 'node:child_process';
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

/** Apaga as chaves de settings que começam por um dos prefixos. */
export async function apagarSettings(db: Db, ...prefixos: string[]): Promise<void> {
  for (const p of prefixos) await db.execute(sql`DELETE FROM settings WHERE setting_key LIKE ${`${p}%`}`);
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
