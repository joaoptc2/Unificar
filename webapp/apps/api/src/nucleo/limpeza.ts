/**
 * Limpeza periódica — o Core\Cleanup do PHP (NC39–NC45; N/Cleanup.php): os
 * nove alvos na mesma ordem, com os mesmos prazos, pisos, lotes e tetos, a
 * simulação, as marcas cleanup.last_run_* e a auditoria cleanup.run. A
 * tarefa `limpeza` (nucleo/tarefas/limpeza.ts) e o "Executar agora" da tela
 * (etapa 3) chamam executarLimpeza.
 *
 * Divergências: o alvo `logs` olha as pastas de LIMPEZA_LOGS_DIRS (XN13; os
 * logs do Node vão para o journald) e esvazia o php_errors.log em vez de
 * apagá-lo; o alvo `backup_tmp` conta na simulação as MESMAS pastas que a
 * execução apagaria (PDN2). A falha de um alvo vai para o log só com o nome
 * do alvo e o código do erro — nunca a mensagem, que pode ter valores.
 *
 * Em produção (DB_CONFIGURACOES_PELA_VISAO=1) o usuário do banco do Node não
 * tem DELETE direto em audit_log nem em mail_queue (achado seg1-06): a
 * auditoria e a fila são apagadas pelas visões com o piso do alvo
 * (VISAO_DE_LIMPEZA, deploy/vps/mariadb/webapp-visoes.sql). O WHERE é o
 * mesmo; a visão só garante que nada abaixo do piso seja alcançável.
 */
import { lstat, readdir, rm, stat, truncate, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../config';
import { registrarAuditoria } from './auditoria';
import { agoraSaoPaulo } from './datas';
import { gravarConfiguracao, lerConfiguracoes, tabelaDeConfiguracoes } from './settings';

type Alvo = Nucleo.NomeAlvoLimpeza;
const L = Nucleo.LIMPEZA;

/** Tabela, coluna de data e condição extra de cada alvo de tabela (N/Cleanup.php:192-205). */
const TABELAS: Partial<Record<Alvo, { tabela: string; coluna: string; extra?: string }>> = {
  audit: { tabela: 'audit_log', coluna: 'created_at' },
  notifications: { tabela: 'notifications', coluna: 'created_at', extra: 'read_at IS NOT NULL' },
  // 'cancelled' não existe no ENUM de mail_queue.status: condição morta, mantida como no PHP (NC39).
  mail_queue: {
    tabela: 'mail_queue',
    coluna: 'created_at',
    extra: "status IN ('sent','failed','cancelled')",
  },
  mail_tests: { tabela: 'mail_tests', coluna: 'created_at' },
  login_attempts: { tabela: 'login_attempts', coluna: 'attempted_at' },
  password_resets: { tabela: 'password_resets', coluna: 'created_at' },
  doc_history: { tabela: 'doc_document_history', coluna: 'created_at' },
};

/**
 * Os alvos que, em produção, são apagados por uma visão que só enxerga o que
 * venceu pelo prazo GRAVADO em settings (achados seg1-06, fid2-02 e
 * vc-seg-03; deploy/vps/mariadb/webapp-visoes.sql): a mesma conta de
 * Nucleo.prazoDoAlvo — chave ausente = o padrão do alvo, 0 = nunca, no
 * mínimo o piso —, então, para os valores que a tela grava (só dígitos), o
 * DELETE pela visão apaga exatamente o que o DELETE na tabela apagaria. Um
 * valor posto à mão fora desse formato deixa a visão vazia (a contagem, na
 * tabela, sai maior que o apagado).
 */
export const VISAO_DE_LIMPEZA: Partial<Record<Alvo, string>> = {
  audit: 'unificar_webapp_auditoria_vencida',
  mail_queue: 'unificar_webapp_fila_vencida',
  doc_history: 'unificar_webapp_historico_doc_vencido',
};

/** O log em uso pelo PHP é esvaziado, não apagado (apagar deixaria o PHP escrevendo num descritor órfão). */
const LOG_EM_USO = 'php_errors.log';

function linhasAfetadas(r: unknown): number {
  const cabecalho = (Array.isArray(r) ? r[0] : r) as { affectedRows?: number };
  return cabecalho?.affectedRows ?? 0;
}

async function temTabela(db: Db, tabela: string): Promise<boolean> {
  try {
    const r = await db.execute(
      sql`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ${tabela}`,
    );
    return Number((r as unknown as [{ n: number }[]])[0][0]?.n ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * Cleanup::porData (NC43): conta; na execução, apaga em lotes de 2 000 até
 * 500 000 por alvo. Com `pelaVisao`, o DELETE dos alvos de VISAO_DE_LIMPEZA
 * vai pela visão (seg1-06); a contagem continua na tabela (SELECT nas
 * colunas do WHERE), que dá o mesmo número porque a visão usa o mesmo prazo
 * gravado (vc-seg-03).
 */
async function porData(
  db: Db,
  alvo: Alvo,
  dias: number,
  simular: boolean,
  pelaVisao: boolean,
  parar?: AbortSignal,
): Promise<{ qtd: number; bytes: number }> {
  const t = TABELAS[alvo]!;
  if (!(await temTabela(db, t.tabela))) return { qtd: 0, bytes: 0 };
  const onde = sql`${sql.identifier(t.coluna)} < (NOW() - INTERVAL ${dias} DAY)${t.extra ? sql.raw(` AND (${t.extra})`) : sql``}`;
  const c = await db.execute(sql`SELECT COUNT(*) AS n FROM ${sql.identifier(t.tabela)} WHERE ${onde}`);
  const qtd = Number((c as unknown as [{ n: number }[]])[0][0]?.n ?? 0);
  if (simular || qtd === 0) return { qtd, bytes: 0 };
  const alvoDoDelete = (pelaVisao ? VISAO_DE_LIMPEZA[alvo] : undefined) ?? t.tabela;
  let apagadas = 0;
  let n: number;
  do {
    n = linhasAfetadas(
      await db.execute(
        sql`DELETE FROM ${sql.identifier(alvoDoDelete)} WHERE ${onde} LIMIT ${sql.raw(String(L.lote))}`,
      ),
    );
    apagadas += n;
  } while (n >= L.lote && apagadas < L.tetoPorAlvo && !parar?.aborted);
  return { qtd: apagadas, bytes: 0 };
}

/** Cleanup::logs (NC44, XN13): arquivos *.log* antigos das pastas configuradas. */
async function logs(
  pastas: readonly string[],
  dias: number,
  simular: boolean,
): Promise<{ qtd: number; bytes: number }> {
  const limite = Date.now() - dias * 86_400_000;
  let qtd = 0;
  let bytes = 0;
  for (const pasta of pastas) {
    let nomes: string[];
    try {
      if (!(await stat(pasta)).isDirectory()) continue;
      nomes = await readdir(pasta);
    } catch {
      continue;
    }
    // glob('*.log*'): o nome tem ".log" e não começa por ponto.
    for (const nome of nomes.sort()) {
      if (nome.startsWith('.') || !nome.includes('.log')) continue;
      const arq = join(pasta, nome);
      let tamanho: number;
      try {
        const st = await stat(arq);
        if (!st.isFile() || st.mtimeMs >= limite) continue;
        tamanho = st.size;
      } catch {
        continue;
      }
      if (!simular) {
        try {
          if (basename(arq) === LOG_EM_USO) await truncate(arq, 0);
          else await unlink(arq);
        } catch {
          continue;
        }
      }
      qtd++;
      bytes += tamanho;
    }
  }
  return { qtd, bytes };
}

/** O mtime mais recente da árvore (até 2 000 entradas), como o Backup::mtimeRecente. */
async function mtimeRecente(dir: string, teto = 2000): Promise<number> {
  let maior = (await lstat(dir)).mtimeMs;
  const pilha = [dir];
  let vistos = 0;
  while (pilha.length > 0 && vistos < teto) {
    const d = pilha.pop()!;
    let itens: string[];
    try {
      itens = await readdir(d);
    } catch {
      continue;
    }
    for (const item of itens) {
      vistos++;
      const p = join(d, item);
      try {
        const st = await lstat(p);
        if (st.mtimeMs > maior) maior = st.mtimeMs;
        if (st.isDirectory()) pilha.push(p);
      } catch {
        // sumiu no meio
      }
    }
  }
  return maior;
}

/** A soma dos bytes da árvore (até 20 000 entradas, sem seguir links), como o Backup::pesoDe. */
async function pesoDe(dir: string, teto = 20_000): Promise<number> {
  let bytes = 0;
  const pilha = [dir];
  let vistos = 0;
  while (pilha.length > 0 && vistos < teto) {
    const d = pilha.pop()!;
    let itens: string[];
    try {
      itens = await readdir(d);
    } catch {
      continue;
    }
    for (const item of itens) {
      vistos++;
      const p = join(d, item);
      try {
        const st = await lstat(p);
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) pilha.push(p);
        else bytes += st.size;
      } catch {
        // sumiu no meio
      }
    }
  }
  return bytes;
}

/**
 * Cleanup::backupTmp (NC45): pastas backup-* e restore-* (nunca link) de
 * <BACKUP_DIR>/tmp cujo arquivo mais recente é mais velho que o prazo; a
 * simulação conta as mesmas pastas (PDN2).
 */
async function backupTmp(
  pastaBackup: string,
  dias: number,
  simular: boolean,
): Promise<{ qtd: number; bytes: number }> {
  const tmp = join(pastaBackup, 'tmp');
  let itens: string[];
  try {
    if (!(await stat(tmp)).isDirectory()) return { qtd: 0, bytes: 0 };
    itens = await readdir(tmp);
  } catch {
    return { qtd: 0, bytes: 0 };
  }
  const corte = Date.now() - dias * 86_400_000;
  let qtd = 0;
  let bytes = 0;
  for (const item of itens.sort()) {
    if (!item.startsWith('backup-') && !item.startsWith('restore-')) continue;
    const p = join(tmp, item);
    try {
      const st = await lstat(p);
      if (!st.isDirectory() || st.isSymbolicLink()) continue;
      // O PHP compara em segundos (filemtime): a fração não pode mudar a decisão.
      if (Math.floor((await mtimeRecente(p)) / 1000) > Math.floor(corte / 1000)) continue;
      const peso = await pesoDe(p);
      if (!simular) {
        await rm(p, { recursive: true, force: true });
        try {
          await lstat(p);
          continue; // não conseguiu apagar: não conta
        } catch {
          // sumiu: conta
        }
      }
      qtd++;
      bytes += peso;
    } catch {
      continue;
    }
  }
  return { qtd, bytes };
}

export interface OpcoesLimpeza {
  simular: boolean;
  log?: Pick<FastifyBaseLogger, 'warn'>;
  /** carga2-05: o SIGTERM da tarefa — termina o lote em curso e não começa outro alvo. */
  parar?: AbortSignal;
  /**
   * Quem pediu (o "Limpar agora" da tela, etapa 3): vai para a auditoria
   * cleanup.run como o Audit::log do PHP grava pela web. Sem ele, a linha de
   * comando: usuário nulo e IP vazio (NC34).
   */
  quem?: { usuarioId: number; ip: string };
}

/** Cleanup::run (NC42). */
export async function executarLimpeza(
  db: Db,
  config: Config,
  opcoes: OpcoesLimpeza,
): Promise<Nucleo.ResultadoLimpeza> {
  const t0 = performance.now();
  const simular = opcoes.simular;
  const prazos = await lerConfiguracoes(
    db,
    Nucleo.NOMES_ALVOS_LIMPEZA.map((a) => Nucleo.chavePrazo(a)),
  );
  const pastasDeLog = config.LIMPEZA_LOGS_DIRS.split(':').filter((p) => p !== '');
  const itens: Nucleo.ResultadoLimpeza['itens'] = {};
  let total = 0;

  for (const alvo of Nucleo.NOMES_ALVOS_LIMPEZA) {
    if (opcoes.parar?.aborted) break;
    const def = Nucleo.ALVOS_LIMPEZA[alvo];
    const dias = Nucleo.prazoDoAlvo(alvo, prazos.get(Nucleo.chavePrazo(alvo)));
    const item = { rotulo: def.rotulo, dias, qtd: 0, bytes: 0, erro: '', pulado: false };
    if (dias <= 0) {
      itens[alvo] = { ...item, pulado: true };
      continue;
    }
    try {
      let r: { qtd: number; bytes: number };
      if (alvo === 'logs') {
        r = pastasDeLog.length === 0 ? { qtd: 0, bytes: 0 } : await logs(pastasDeLog, dias, simular);
      } else if (alvo === 'backup_tmp') {
        r =
          config.BACKUP_DIR === '' ? { qtd: 0, bytes: 0 } : await backupTmp(config.BACKUP_DIR, dias, simular);
      } else {
        r = await porData(db, alvo, dias, simular, config.DB_CONFIGURACOES_PELA_VISAO, opcoes.parar);
      }
      item.qtd = r.qtd;
      item.bytes = r.bytes;
      total += r.qtd;
    } catch (e) {
      // Um alvo que falha não impede os outros; a mensagem fica só no resultado.
      item.erro = (e as Error).message ?? 'erro';
      opcoes.log?.warn(
        { alvo, tipo: (e as Error).name, codigo: (e as { code?: string }).code ?? null },
        'limpeza: alvo falhou',
      );
    }
    itens[alvo] = item;
  }

  if (!simular) {
    const tabela = tabelaDeConfiguracoes(config);
    await gravarConfiguracao(db, 'cleanup.last_run_at', agoraSaoPaulo(), tabela);
    await gravarConfiguracao(db, 'cleanup.last_run_count', String(total), tabela);
    if (total > 0) {
      // Pela linha de comando: usuário nulo e IP vazio (NC34), módulo core.
      await registrarAuditoria(
        db,
        {
          acao: 'cleanup.run',
          entidade: 'settings',
          entidadeId: null,
          detalhes: { registros: total },
          usuarioId: opcoes.quem?.usuarioId ?? null,
          modulo: 'core',
          ip: opcoes.quem?.ip ?? '',
        },
        {
          error: (obj: unknown, msg?: string) => opcoes.log?.warn(obj as object, msg ?? ''),
        } as unknown as FastifyBaseLogger,
      );
    }
  }

  return { total, itens, simulado: simular, ms: Math.max(0, Math.round(performance.now() - t0)) };
}
