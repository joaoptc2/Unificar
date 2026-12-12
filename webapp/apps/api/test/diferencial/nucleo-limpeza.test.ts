/**
 * Diferencial da LIMPEZA contra o PHP (docs/porte-nucleo.md §7.1;
 * NC39–NC45): um banco semeado com linhas antes e depois de cada prazo (e a
 * um minuto do limite), lidas e não lidas, cada status da fila, mais de
 * 2 000 linhas num alvo; prazos variados em settings (0, abaixo do piso,
 * texto). Cleanup::run(false) numa cópia e executarLimpeza noutra cópia do
 * mesmo estado: comparados os ids que sobraram em cada tabela, o retorno por
 * alvo, cleanup.last_run_count e a linha cleanup.run da auditoria. A
 * simulação é comparada com a contagem do PHP (fora backup_tmp, PDN2). Os
 * alvos `logs` e `backup_tmp` rodam sobre pastas de rascunho com datas fixas
 * (o PHP com paths.storage e backup.path apontados para elas).
 */
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
  existsSync,
  readdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { executarLimpeza } from '../../src/nucleo/limpeza';
import { configDeTeste } from '../apoio/ambiente';
import {
  BANCO_TESTE,
  apagarBanco,
  bancoDaCopia,
  consultarNucleoPhp,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const COPIA_PHP = nomeDaCopia('limp_php');
const COPIA_NODE = nomeDaCopia('limp_node');
let base: Banco;
let pasta: string;
let configPhp: string;
const copias: Banco[] = [];
let usuario = 0;
const ANTIGO = new Date('2001-01-01T12:00:00Z');

beforeAll(async () => {
  base = bancoDaCopia(BANCO_TESTE);
  pasta = mkdtempSync(join(tmpdir(), 'limpeza-'));
  for (const lado of ['php', 'node']) {
    mkdirSync(join(pasta, lado, 'logs'), { recursive: true });
    mkdirSync(join(pasta, lado, 'cache'), { recursive: true });
    mkdirSync(join(pasta, lado, 'backups', 'tmp'), { recursive: true });
  }
  configPhp = join(pasta, 'config.php');
  writeFileSync(
    configPhp,
    `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'php'))};
$c['backup']['path'] = ${JSON.stringify(join(pasta, 'php', 'backups'))};
return $c;
`,
  );
  const r = await base.db.execute(sql`SELECT id FROM users ORDER BY id LIMIT 1`);
  usuario = Number((r as unknown as [{ id: number }[]])[0][0]!.id);
});

afterAll(async () => {
  for (const c of copias) await c.encerrar();
  await limparSemeadura();
  await base.db.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'cleanup.%'`);
  await base.encerrar();
  apagarBanco(COPIA_PHP);
  apagarBanco(COPIA_NODE);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

const MARCA = 'limpeza-diferencial';

async function limparSemeadura(): Promise<void> {
  await base.db.execute(
    sql`DELETE FROM audit_log WHERE action LIKE ${`${MARCA}%`} OR action = 'cleanup.run'`,
  );
  await base.db.execute(sql`DELETE FROM notifications WHERE type = ${MARCA}`);
  await base.db.execute(sql`DELETE FROM mail_queue WHERE module = ${MARCA}`);
  await base.db.execute(sql`DELETE FROM mail_tests WHERE user_name = ${MARCA}`);
  await base.db.execute(sql`DELETE FROM login_attempts WHERE identifier LIKE ${`${MARCA}%`}`);
  await base.db.execute(sql`DELETE FROM password_resets WHERE token_hash LIKE ${`${'f'.repeat(10)}%`}`);
}

/** Linhas de um lado e do outro de cada prazo, a um minuto do limite e longe dele. */
async function semear(): Promise<void> {
  await limparSemeadura();
  const idades = (dias: number) => [
    `NOW() - INTERVAL ${dias} DAY - INTERVAL 1 MINUTE`,
    `NOW() - INTERVAL ${dias} DAY + INTERVAL 1 MINUTE`,
    `NOW() - INTERVAL ${dias + 40} DAY`,
    // recente, longe de qualquer limite (nem o de 1 dia)
    `NOW() - INTERVAL 1 HOUR`,
  ];
  for (const quando of [...idades(100), ...idades(365), 'NOW()']) {
    await base.db.execute(
      sql.raw(
        `INSERT INTO audit_log (user_id, module, action, created_at) VALUES (${usuario}, 'core', '${MARCA}', ${quando})`,
      ),
    );
  }
  for (const quando of [...idades(7), ...idades(90)]) {
    for (const lida of ['NULL', 'NOW()']) {
      await base.db.execute(
        sql.raw(`INSERT INTO notifications (user_id, module, type, title, read_at, created_at)
                 VALUES (${usuario}, 'core', '${MARCA}', 'Fictícia', ${lida}, ${quando})`),
      );
    }
  }
  for (const quando of idades(60)) {
    for (const status of ['pending', 'sent', 'failed']) {
      await base.db.execute(
        sql.raw(`INSERT INTO mail_queue (to_email, subject, body_html, module, status, created_at)
                 VALUES ('limpeza@example.com', 'x', 'x', '${MARCA}', '${status}', ${quando})`),
      );
    }
  }
  for (const quando of idades(30)) {
    await base.db.execute(
      sql.raw(
        `INSERT INTO mail_tests (to_email, user_name, created_at) VALUES ('teste@example.com', '${MARCA}', ${quando})`,
      ),
    );
  }
  // Mais de 2 000 linhas velhas num alvo: o lote de 2 000 roda mais de uma vez.
  await base.db.execute(
    sql.raw(`INSERT INTO login_attempts (identifier, attempted_at, success)
             SELECT CONCAT('${MARCA}-', seq), NOW() - INTERVAL 45 DAY, 0
               FROM (SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 AS seq
                       FROM (SELECT 0 n UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) a,
                            (SELECT 0 n UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) b,
                            (SELECT 0 n UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) c,
                            (SELECT 0 n UNION SELECT 1 UNION SELECT 2) d) s
              WHERE seq < 2500`),
  );
  for (const quando of idades(30)) {
    await base.db.execute(
      sql.raw(
        `INSERT INTO login_attempts (identifier, attempted_at, success) VALUES ('${MARCA}-borda', ${quando}, 0)`,
      ),
    );
  }
  for (const quando of idades(1)) {
    await base.db.execute(
      sql.raw(`INSERT INTO password_resets (user_id, token_hash, expires_at, created_at)
               VALUES (${usuario}, CONCAT(REPEAT('f', 10), LPAD(FLOOR(RAND() * 1e9), 54, '0')), NOW(), ${quando})`),
    );
  }
}

/** As mesmas pastas e arquivos (com as mesmas datas) para o PHP e para o Node. */
function semearArquivos(): void {
  for (const lado of ['php', 'node']) {
    const logs = join(pasta, lado, 'logs');
    const tmp = join(pasta, lado, 'backups', 'tmp');
    for (const p of [logs, tmp])
      for (const f of readdirSync(p)) rmSync(join(p, f), { recursive: true, force: true });
    const arquivos: [string, string, Date][] = [
      [join(logs, 'antigo.log'), 'linha antiga\n', ANTIGO],
      [join(logs, 'antigo.log.1'), 'girado\n', ANTIGO],
      [join(logs, 'php_errors.log'), 'em uso\n', ANTIGO],
      [join(logs, 'recente.log'), 'novo\n', new Date()],
      [join(logs, 'outro.txt'), 'não é log\n', ANTIGO],
    ];
    for (const [arq, conteudo, data] of arquivos) {
      writeFileSync(arq, conteudo);
      utimesSync(arq, data, data);
    }
    for (const [dir, data] of [
      ['backup-20010101-000000-abcd', ANTIGO],
      ['restore-ab12', ANTIGO],
      ['backup-recente', new Date()],
      ['outra-coisa', ANTIGO],
    ] as const) {
      mkdirSync(join(tmp, dir));
      writeFileSync(join(tmp, dir, 'database.sql'), 'x'.repeat(100));
      utimesSync(join(tmp, dir, 'database.sql'), data, data);
      utimesSync(join(tmp, dir), data, data);
    }
    writeFileSync(join(tmp, 'solto.tmp'), 'y'.repeat(10));
    utimesSync(join(tmp, 'solto.tmp'), ANTIGO, ANTIGO);
  }
}

const PRAZOS = {
  'cleanup.audit_days': '100',
  'cleanup.notifications_days': '3', // abaixo do piso 7 → 7
  'cleanup.mail_queue_days': '60',
  'cleanup.mail_tests_days': null, // padrão 30
  'cleanup.login_attempts_days': '30 dias', // texto com número → 30
  'cleanup.password_resets_days': '1',
  'cleanup.doc_history_days': '0', // nunca
  'cleanup.logs_days': '3650', // só os arquivos das pastas do teste (de 2001)
  'cleanup.backup_tmp_days': '2',
  'cleanup.enabled': '1',
};

async function sobras(b: Banco) {
  const q = async (s: string) =>
    ((await b.db.execute(sql.raw(s))) as unknown as [{ id: number }[]])[0].map((l) => Number(l.id));
  return {
    audit: await q(`SELECT id FROM audit_log WHERE action = '${MARCA}' ORDER BY id`),
    notifications: await q(`SELECT id FROM notifications WHERE type = '${MARCA}' ORDER BY id`),
    mail_queue: await q(`SELECT id FROM mail_queue WHERE module = '${MARCA}' ORDER BY id`),
    mail_tests: await q(`SELECT id FROM mail_tests WHERE user_name = '${MARCA}' ORDER BY id`),
    login_attempts: await q(`SELECT id FROM login_attempts WHERE identifier LIKE '${MARCA}%' ORDER BY id`),
    password_resets: await q(
      `SELECT id FROM password_resets WHERE token_hash LIKE 'ffffffffff%' ORDER BY id`,
    ),
  };
}

function arvore(lado: string): string[] {
  const saida: string[] = [];
  for (const sub of ['logs', 'backups/tmp']) {
    const p = join(pasta, lado, sub);
    for (const f of readdirSync(p).sort())
      saida.push(`${sub}/${f}:${statSync(join(p, f)).isFile() ? statSync(join(p, f)).size : 'd'}`);
  }
  return saida;
}

describe('limpeza: a mesma cópia do banco e as mesmas pastas para o PHP e para o Node (NC39–NC45)', () => {
  it('execução: os ids que sobram, o retorno por alvo, as marcas e a auditoria', async () => {
    await semear();
    await definirSettings(base.db, PRAZOS);
    semearArquivos();
    const repo = join(RAIZ, 'modules/documentos/logs');
    const antesRepo = existsSync(repo)
      ? readdirSync(repo).map((f) => `${f}:${statSync(join(repo, f)).mtimeMs}`)
      : [];
    copiarBanco(COPIA_PHP);
    copiarBanco(COPIA_NODE);

    const [php] = consultarNucleoPhp<{
      total: number;
      itens: Record<string, Record<string, unknown>>;
      simulado: boolean;
    }>([{ tipo: 'limpeza', simular: false }], { banco: COPIA_PHP, config: configPhp });
    const node = bancoDaCopia(COPIA_NODE);
    const doPhp = bancoDaCopia(COPIA_PHP);
    copias.push(node, doPhp);
    const config = configDeTeste({
      LIMPEZA_LOGS_DIRS: join(pasta, 'node', 'logs'),
      BACKUP_DIR: join(pasta, 'node', 'backups'),
    });
    const r = await executarLimpeza(node.db, config, { simular: false });

    expect(r.total).toBe(php!.total);
    // O cenário cobre o que importa: mais de um lote, arquivos e pastas de backup.
    expect(r.itens.login_attempts!.qtd).toBeGreaterThan(2000);
    expect(r.itens.logs!.qtd).toBe(3);
    expect(r.itens.backup_tmp!.qtd).toBe(2);
    expect(r.itens.doc_history!.pulado).toBe(true);
    expect(r.itens.notifications!.dias).toBe(7);
    for (const [alvo, item] of Object.entries(php!.itens)) {
      const n = r.itens[alvo as keyof typeof r.itens]!;
      expect({
        alvo,
        label: n.rotulo,
        dias: n.dias,
        qtd: n.qtd,
        bytes: n.bytes,
        erro: n.erro,
        pulado: n.pulado,
      }).toEqual({
        alvo,
        label: item.label,
        dias: item.dias,
        qtd: item.qtd,
        bytes: item.bytes,
        erro: item.erro,
        pulado: item.pulado === true,
      });
    }
    expect(await sobras(node)).toEqual(await sobras(doPhp));
    expect(arvore('node')).toEqual(arvore('php'));
    // as pastas do repositório não foram tocadas pelo PHP
    const depoisRepo = existsSync(repo)
      ? readdirSync(repo).map((f) => `${f}:${statSync(join(repo, f)).mtimeMs}`)
      : [];
    expect(depoisRepo).toEqual(antesRepo);

    const marcas = async (b: Banco) =>
      (
        (await b.db.execute(
          sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'cleanup.last_run_count'`,
        )) as unknown as [{ v: string }[]]
      )[0][0]?.v;
    expect(await marcas(node)).toBe(await marcas(doPhp));
    const auditoria = async (b: Banco) =>
      (
        (await b.db.execute(
          sql`SELECT user_id, module, action, entity, entity_id, details, ip_address FROM audit_log WHERE action = 'cleanup.run'`,
        )) as unknown as [unknown[]]
      )[0];
    const audPhp = await auditoria(doPhp);
    expect(audPhp).toHaveLength(1);
    expect(await auditoria(node)).toEqual(audPhp);
  }, 120_000);

  it('simulação: a mesma contagem do PHP (fora backup_tmp, PDN2) e nada apagado', async () => {
    await semear();
    await definirSettings(base.db, PRAZOS);
    semearArquivos();
    const antes = await sobras(base);
    const [php] = consultarNucleoPhp<{
      total: number;
      itens: Record<string, { qtd: number; bytes: number }>;
    }>([{ tipo: 'limpeza', simular: true }], { config: configPhp });
    const config = configDeTeste({
      LIMPEZA_LOGS_DIRS: join(pasta, 'node', 'logs'),
      BACKUP_DIR: join(pasta, 'node', 'backups'),
    });
    const r = await executarLimpeza(base.db, config, { simular: true });
    for (const [alvo, item] of Object.entries(php!.itens)) {
      if (alvo === 'backup_tmp') continue;
      expect([alvo, r.itens[alvo as keyof typeof r.itens]!.qtd]).toEqual([alvo, item.qtd]);
    }
    // PDN2: o PHP conta o arquivo solto do tmp/; o Node conta as pastas que a execução apagaria.
    expect(php!.itens.backup_tmp!.qtd).toBe(1);
    expect(r.itens.backup_tmp!.qtd).toBe(2);
    expect(await sobras(base)).toEqual(antes);
    expect(arvore('node')).toEqual(arvore('php'));
  }, 120_000);

  it('prazos efetivos iguais aos do PHP para valores variados em settings', async () => {
    const valores = ['', '0', '-3', '1', '6', '7', '100', 'abc', '1e2', ' 45', '45 dias', '99999'];
    const { ALVOS_LIMPEZA, NOMES_ALVOS_LIMPEZA, chavePrazo, prazoDoAlvo } = (await import('@unificar/shared'))
      .Nucleo;
    for (const v of valores) {
      await definirSettings(base.db, Object.fromEntries(NOMES_ALVOS_LIMPEZA.map((a) => [chavePrazo(a), v])));
      const [php] = consultarNucleoPhp<Record<string, number>>([{ tipo: 'prazosLimpeza' }]);
      expect(Object.fromEntries(NOMES_ALVOS_LIMPEZA.map((a) => [a, prazoDoAlvo(a, v)]))).toEqual(php);
    }
    expect(Object.keys(ALVOS_LIMPEZA)).toHaveLength(9);
  });
});
