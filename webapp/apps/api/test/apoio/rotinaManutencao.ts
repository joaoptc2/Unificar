/**
 * Apoio dos diferenciais da rotina da Manutenção contra o cron do PHP
 * (docs/porte-manutencao.md §16.2, §18.7.3 e §18.16.2): o `php cron.php
 * --module=manutencao` de verdade com o mail() num sendmail de teste (a
 * mensagem fica numa pasta, nunca sai da máquina), a leitura dessas
 * mensagens decodificadas (destinatário, assunto e o HTML) e o retrato por
 * id das tabelas que a rotina pode tocar, com a diferença antes × depois.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import type { Banco } from '@unificar/db';
import { CONFIG_PHP, RAIZ } from './servidorPhp';

export type Linha = Record<string, unknown>;

export async function linhas<T = Linha>(b: Banco, consulta: string): Promise<T[]> {
  return ((await b.db.execute(sql.raw(consulta))) as unknown as [T[]])[0];
}

export interface EmailCapturado {
  para: string;
  assunto: string;
  html: string;
}

/** A pasta do cron do PHP: config com storage próprio e o sendmail de teste. */
export interface CronDeTeste {
  pasta: string;
  config: string;
  /** O `php cron.php --module=manutencao` no banco dado; devolve a saída. */
  rodar(banco: string): string;
  /** Lê e esvazia a caixa do sendmail de teste (ordenada por destinatário e assunto). */
  esvaziarCaixa(): EmailCapturado[];
  apagar(): void;
}

export function prepararCronDeTeste(prefixo: string): CronDeTeste {
  const pasta = mkdtempSync(join(tmpdir(), prefixo));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  const caixa = join(pasta, 'caixa');
  mkdirSync(caixa);
  const config = join(pasta, 'config.php');
  writeFileSync(
    config,
    `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};\n$c['backup']['path'] = ${JSON.stringify(join(pasta, 'backups'))};\nreturn $c;\n`,
  );
  const sendmail = join(pasta, 'sendmail.sh');
  writeFileSync(sendmail, `#!/bin/sh\nf=$(mktemp "${caixa}/msg.XXXXXX") && cat > "$f"\n`);
  chmodSync(sendmail, 0o755);
  return {
    pasta,
    config,
    rodar: (banco) =>
      execFileSync(
        process.env.PHP_BIN ?? 'php',
        ['-d', `sendmail_path=${sendmail}`, join(RAIZ, 'cron.php'), '--module=manutencao'],
        {
          cwd: RAIZ,
          encoding: 'utf8',
          env: { ...process.env, UNIFICAR_CONFIG: config, UNIFICAR_DB_NAME: banco },
          maxBuffer: 64 * 1024 * 1024,
        },
      ),
    esvaziarCaixa: () => {
      const lidos: EmailCapturado[] = [];
      for (const nome of readdirSync(caixa).sort()) {
        const bruto = readFileSync(join(caixa, nome), 'utf8');
        rmSync(join(caixa, nome));
        const fim = /\r?\n\r?\n/.exec(bruto)!;
        const cabecalho = bruto.slice(0, fim.index);
        const corpo = bruto.slice(fim.index + fim[0].length);
        const para = /^To: (.*)$/m.exec(cabecalho)![1]!.trim();
        const b64 = /^Subject: =\?UTF-8\?B\?([^?]*)\?=/m.exec(cabecalho)![1]!;
        const html =
          /Content-Type: text\/html; charset=UTF-8\r?\nContent-Transfer-Encoding: 8bit\r?\n\r?\n([\s\S]*?)\r?\n\r?\n--=_b_/.exec(
            corpo,
          )![1]!;
        lidos.push({ para, assunto: Buffer.from(b64, 'base64').toString('utf8'), html });
      }
      return lidos.sort((a, b) => `${a.para}|${a.assunto}`.localeCompare(`${b.para}|${b.assunto}`));
    },
    apagar: () => rmSync(pasta, { recursive: true, force: true }),
  };
}

// ---------------------------------------------------------------------------
// Retrato do banco por id e diferença antes × depois
// ---------------------------------------------------------------------------

export type Retrato = Map<string, Map<string, Linha>>;

/** Todas as tabelas man_* e as do núcleo que a rotina pode tocar, por id (settings: pela chave). */
export async function retratar(b: Banco): Promise<Retrato> {
  const tabelas = (
    await linhas<{ t: string }>(
      b,
      "SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND (TABLE_NAME LIKE 'man\\_%' OR TABLE_NAME IN ('notifications','mail_queue','audit_log','settings')) ORDER BY TABLE_NAME",
    )
  ).map((l) => l.t);
  const retrato: Retrato = new Map();
  for (const t of tabelas) {
    const chave = t === 'settings' ? 'setting_key' : 'id';
    const mapa = new Map<string, Linha>();
    for (const l of await linhas(b, `SELECT * FROM \`${t}\``)) mapa.set(String(l[chave]), l);
    retrato.set(t, mapa);
  }
  return retrato;
}

export interface Mudancas {
  inseridas: string[];
  apagadas: string[];
  /** id → colunas que mudaram. */
  alteradas: Record<string, string[]>;
}

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function diferenca(antes: Retrato, depois: Retrato): Record<string, Mudancas> {
  const r: Record<string, Mudancas> = {};
  for (const [t, d] of depois) {
    const a = antes.get(t) ?? new Map<string, Linha>();
    const m: Mudancas = { inseridas: [], apagadas: [], alteradas: {} };
    for (const id of d.keys()) if (!a.has(id)) m.inseridas.push(id);
    for (const id of a.keys()) if (!d.has(id)) m.apagadas.push(id);
    for (const [id, la] of a) {
      const ld = d.get(id);
      if (!ld) continue;
      const cols = Object.keys(ld).filter((c) => !igual(la[c], ld[c]));
      if (cols.length > 0) m.alteradas[id] = cols.sort();
    }
    m.inseridas.sort((x, y) => Number(x) - Number(y) || x.localeCompare(y));
    m.apagadas.sort((x, y) => Number(x) - Number(y) || x.localeCompare(y));
    if (m.inseridas.length || m.apagadas.length || Object.keys(m.alteradas).length) r[t] = m;
  }
  return r;
}
