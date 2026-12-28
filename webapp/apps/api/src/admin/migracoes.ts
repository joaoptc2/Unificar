/**
 * Atualizações de banco (docs/porte-administracao.md AD93–AD102; XA24): os
 * MESMOS arquivos de sql/migrations e a MESMA tabela schema_migrations do
 * PHP (Core\Migrations), com o mesmo split, os mesmos códigos tolerados e as
 * mesmas notas.
 *
 * Duas pastas (migracao-total.md §2, item 1; etapa 11, V1): `sql/migrations/`,
 * as que o PHP também aplica, e `sql/migrations/node/`, as migrações do D (as
 * que o PHP não tolera ou que só o app novo aplica). O PHP não enxerga a
 * subpasta (o glob de Migrations::files() não desce); aqui se leem as duas, a
 * de cima primeiro, e as da subpasta entram em schema_migrations com o nome
 * `node/<arquivo>` (nunca colidem com as de cima nem confundem o PHP, que só
 * compara os nomes dos arquivos dele).
 *
 * A API só LÊ (a tela de Atualizações, o aviso de pendência no topo e o
 * checkup): o usuário do banco do Node não tem DDL (plano §6 item 16). Quem
 * aplica é o comando `node dist/migracoes.js` (src/migracoes.ts), com a conta
 * de DDL do servidor e a trava GET_LOCK('unificar:migracoes:<banco>'), com o
 * banco no nome (Nucleo.SQL_NOME_DA_TRAVA).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { Db } from '@unificar/db';
import { Administracao, trimPhp } from '@unificar/shared';

const A = Administracao;

/**
 * Migrations::split (N/Migrations.php:210-279), igual comando a comando
 * (conferido pelo diferencial em todos os .sql do repositório e num corpus):
 * aspas simples, duplas e crases (barra invertida escapa dentro de aspas,
 * não de crases); comentários `--` (sem exigir espaço), `#` e `/* *\/`
 * (inclusive os condicionais `/*! *\/`) saem; separa em `;`; apara (o trim
 * do PHP) e descarta vazios.
 */
export function dividirSql(texto: string): string[] {
  const comandos: string[] = [];
  let buf = '';
  const n = texto.length;
  let aspa: string | null = null;
  let i = 0;
  const fechar = () => {
    const s = trimPhp(buf);
    if (s !== '') comandos.push(s);
    buf = '';
  };
  while (i < n) {
    const c = texto[i]!;
    const prox = i + 1 < n ? texto[i + 1]! : '';
    if (aspa !== null) {
      buf += c;
      if (c === '\\' && aspa !== '`') {
        buf += prox;
        i += 2;
        continue;
      }
      if (c === aspa) aspa = null;
      i++;
      continue;
    }
    if ((c === '-' && prox === '-') || c === '#') {
      const fim = texto.indexOf('\n', i);
      i = fim === -1 ? n : fim + 1;
      buf += '\n';
      continue;
    }
    if (c === '/' && prox === '*') {
      const fim = texto.indexOf('*/', i + 2);
      i = fim === -1 ? n : fim + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      aspa = c;
      buf += c;
      i++;
      continue;
    }
    if (c === ';') {
      fechar();
      i++;
      continue;
    }
    buf += c;
    i++;
  }
  fechar();
  return comandos;
}

export interface ArquivosDeMigracao {
  /** A pasta existe? Ausente ≠ vazia (Migrations::temSql). */
  pastaEncontrada: boolean;
  /**
   * Os .sql em ordem natural (natsort): primeiro os de cima, depois os da
   * subpasta das migrações do D, com o prefixo `node/` (V1).
   */
  arquivos: string[];
}

/** A subpasta das migrações do D, dentro de sql/migrations (V1). */
export const SUBPASTA_DO_D = 'node';
const PREFIXO_DO_D = `${SUBPASTA_DO_D}/`;

/** A migração é do D (está na subpasta node/)? */
export const ehMigracaoDoD = (arquivo: string): boolean => arquivo.startsWith(PREFIXO_DO_D);

/** O glob('*.sql') + natsort do PHP numa pasta: na ordem do strnatcmp (fid1-01). */
function sqlDaPasta(pasta: string): string[] {
  return A.ordenarComoNatsort(
    readdirSync(pasta).filter((f) => f.endsWith('.sql') && statSync(join(pasta, f)).isFile()),
  );
}

/**
 * Migrations::files + temSql (N/Migrations.php:66-85), mais a subpasta
 * `node/` (V1): as de cima primeiro, depois as do D como `node/<arquivo>`.
 * Subpasta ausente: só as de cima (o caso de antes da etapa 11).
 */
export function arquivosDeMigracao(pasta: string): ArquivosDeMigracao {
  if (pasta === '' || !existsSync(pasta) || !statSync(pasta).isDirectory()) {
    return { pastaEncontrada: false, arquivos: [] };
  }
  const sub = join(pasta, SUBPASTA_DO_D);
  const doD =
    existsSync(sub) && statSync(sub).isDirectory() ? sqlDaPasta(sub).map((f) => `${PREFIXO_DO_D}${f}`) : [];
  return { pastaEncontrada: true, arquivos: [...sqlDaPasta(pasta), ...doD] };
}

/**
 * O conteúdo de um arquivo de migração, só pelo nome (`x.sql` ou
 * `node/x.sql`): nada de caminho de fora da pasta nem de outra subpasta.
 */
export function lerArquivoDeMigracao(pasta: string, arquivo: string): string | null {
  const doD = ehMigracaoDoD(arquivo);
  const nome = basename(doD ? arquivo.slice(PREFIXO_DO_D.length) : arquivo);
  if (nome !== (doD ? arquivo.slice(PREFIXO_DO_D.length) : arquivo)) return null;
  const caminho = doD ? join(pasta, SUBPASTA_DO_D, nome) : join(pasta, nome);
  return existsSync(caminho) && statSync(caminho).isFile() ? readFileSync(caminho, 'utf8') : null;
}

/** Linhas de schema_migrations (tabela ausente → nenhuma, sem criar: a API não tem DDL). */
export async function migracoesAplicadas(
  db: Db,
): Promise<Map<string, { aplicadaEm: string; notas: string | null }>> {
  const mapa = new Map<string, { aplicadaEm: string; notas: string | null }>();
  try {
    const r = (await db.execute(
      sql`SELECT filename, DATE_FORMAT(applied_at, '%Y-%m-%d %H:%i:%s') AS em, notes FROM schema_migrations`,
    )) as unknown as [{ filename: string; em: string; notes: string | null }[]];
    for (const l of r[0]) mapa.set(l.filename, { aplicadaEm: l.em, notas: l.notes });
  } catch (e) {
    // Tabela ausente (1146): nenhuma aplicada. Outro erro sobe.
    if (
      (e as { errno?: number; cause?: { errno?: number } }).cause?.errno !== 1146 &&
      (e as { errno?: number }).errno !== 1146
    ) {
      throw e;
    }
  }
  return mapa;
}

/** A tela de Atualizações (AD93), só leitura (XA24). */
export async function estadoDasMigracoes(db: Db, pasta: string): Promise<Administracao.EstadoMigracoes> {
  const { pastaEncontrada, arquivos } = arquivosDeMigracao(pasta);
  const aplicadas = await migracoesAplicadas(db);
  const lista = arquivos.map((arquivo) => {
    const a = aplicadas.get(arquivo);
    return { arquivo, aplicada: Boolean(a), aplicadaEm: a?.aplicadaEm ?? null, notas: a?.notas ?? null };
  });
  return {
    pastaEncontrada,
    arquivos: lista,
    pendentes: lista.filter((l) => !l.aplicada).length,
    comando: A.COMANDO_APLICAR,
  };
}

const CHAVE_CACHE_PENDENCIA = 'migracoes:pendentes';

/**
 * Migrations::hasPending para o aviso do topo (AD100): o número de
 * pendentes guardado 5 minutos (no PHP, na sessão; aqui no Redis, igual
 * para todos os administradores). Pasta ausente ou erro → null (o aviso não
 * aparece; o PHP tratava o erro como "sem pendentes").
 */
export async function pendentesComCache(db: Db, redis: Redis, pasta: string): Promise<number | null> {
  const guardado = await redis.get(CHAVE_CACHE_PENDENCIA);
  if (guardado !== null) return guardado === '' ? null : Number(guardado);
  let valor: number | null;
  try {
    const e = await estadoDasMigracoes(db, pasta);
    valor = e.pastaEncontrada ? e.pendentes : null;
  } catch {
    valor = null;
  }
  await redis.set(CHAVE_CACHE_PENDENCIA, valor === null ? '' : String(valor), 'EX', A.CACHE_PENDENCIA_S);
  return valor;
}

/** Esquece o número guardado (o comando, depois de aplicar). */
export async function esquecerPendencia(redis: Redis): Promise<void> {
  await redis.del(CHAVE_CACHE_PENDENCIA);
}
