/**
 * Diferencial da LIMPEZA num banco SEMEADO pelo scripts/ambiente-testes.php
 * (docs/porte-nucleo.md §15.3, etapa Integrar): os dados fictícios e
 * coerentes de todos os módulos (usuários, documentos, auditoria, histórico
 * dos documentos) e, por cima, linhas antigas nas tabelas da limpeza — as
 * semeadas envelhecidas e outras acrescentadas com os ids dos usuários e dos
 * documentos semeados, a 5 minutos de cada prazo e longe dele, com mais de
 * um lote de 2 000 num alvo — e prazos abaixo do piso, com texto, negativo e
 * "nunca".
 *
 * Duas cópias do mesmo banco: o Cleanup::run do PHP numa e a tarefa
 * `limpeza` do Node — o comando de verdade, com o comprovante do backup do
 * dia — na outra. Comparados: os ids apagados de cada tabela (iguais entre
 * os dois e iguais aos que o teste calcula à parte com o prazo efetivo de
 * cada alvo — os pisos), o retorno por alvo × o registro da execução,
 * cleanup.last_run_count e a auditoria cleanup.run. Antes, a simulação dos
 * dois (o `--simular` do comando) com as mesmas contagens.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { agoraSaoPaulo } from '../../src/nucleo/datas';
import {
  apagarBanco,
  bancoDaCopia,
  consultarNucleoPhp,
  copiarBanco,
  contagensDoJournal,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const SEMEADO = nomeDaCopia('limpsem');
const COPIA_PHP = nomeDaCopia('limpsem_php');
const COPIA_NODE = nomeDaCopia('limpsem_node');
const BANCOS = [SEMEADO, COPIA_PHP, COPIA_NODE];

let pasta: string;
let configPhp: string;
let semeado: Banco;
const abertos: Banco[] = [];

/** Os prazos gravados pela tela (ou à mão) e o efetivo que os dois lados têm de aplicar. */
const PRAZOS: Record<string, string> = {
  'cleanup.audit_days': '10', // abaixo do piso 90 → 90
  'cleanup.notifications_days': '3', // abaixo do piso 7 → 7
  'cleanup.mail_queue_days': '15 dias', // texto com número → 15
  // mail_tests sem chave: o padrão 30
  'cleanup.login_attempts_days': '1', // abaixo do piso 7 → 7
  'cleanup.password_resets_days': '-5', // negativo = não limpar
  'cleanup.doc_history_days': '100', // abaixo do piso 365 → 365 (o padrão é nunca)
  'cleanup.logs_days': '0', // não limpar: as pastas de log do PHP são as do repositório
  'cleanup.backup_tmp_days': '2',
  'cleanup.enabled': '1',
};

/** Tabela, coluna de data, condição a mais e o prazo efetivo (o piso) de cada alvo de tabela. */
const ALVOS: Record<string, { tabela: string; coluna: string; extra?: string; dias: number }> = {
  audit: { tabela: 'audit_log', coluna: 'created_at', dias: 90 },
  notifications: { tabela: 'notifications', coluna: 'created_at', extra: 'read_at IS NOT NULL', dias: 7 },
  mail_queue: {
    tabela: 'mail_queue',
    coluna: 'created_at',
    extra: "status IN ('sent','failed','cancelled')",
    dias: 15,
  },
  mail_tests: { tabela: 'mail_tests', coluna: 'created_at', dias: 30 },
  login_attempts: { tabela: 'login_attempts', coluna: 'attempted_at', dias: 7 },
  password_resets: { tabela: 'password_resets', coluna: 'created_at', dias: 0 },
  doc_history: { tabela: 'doc_document_history', coluna: 'created_at', dias: 365 },
};

beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), 'limpeza-semeado-'));
  for (const lado of ['php', 'node']) {
    mkdirSync(join(pasta, lado, 'logs'), { recursive: true });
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
  writeFileSync(
    join(pasta, 'comprovante.json'),
    JSON.stringify({ fim: agoraSaoPaulo(), snapshot: 'abcdef12' }),
  );
});

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  for (const b of BANCOS) apagarBanco(b);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

/** Um SELECT que devolve uma coluna de números. */
async function numeros(b: Banco, consulta: string): Promise<number[]> {
  const r = (await b.db.execute(sql.raw(consulta))) as unknown as [Record<string, unknown>[]];
  return r[0].map((l) => Number(Object.values(l)[0]));
}

/** Uma sequência 0..n-1 em SQL (para INSERT ... SELECT em lote). */
function sequencia(n: number): string {
  const d =
    '(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  return `(SELECT s FROM (SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 AS s FROM ${d} a, ${d} b, ${d} c, ${d} d) q WHERE s < ${n})`;
}

/** O banco do ambiente de testes, criado do zero pelo script dos testadores. */
function semearAmbiente(): void {
  apagarBanco(SEMEADO);
  execFileSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/ambiente-testes.php'), SEMEADO], {
    cwd: RAIZ,
    stdio: 'ignore',
    env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
}

/** Linhas antigas nas tabelas da limpeza, a partir do que o ambiente semeou (tudo fictício). */
async function envelhecer(b: Banco): Promise<void> {
  const usuarios = await numeros(b, 'SELECT id FROM users ORDER BY id');
  const documentos = await numeros(b, 'SELECT id FROM doc_documents ORDER BY id');
  expect(usuarios.length).toBeGreaterThan(3);
  expect(documentos.length).toBeGreaterThan(0);
  const u = (expr: string) => `ELT(1 + (${expr}) % ${usuarios.length}, ${usuarios.join(',')})`;
  const doc = (expr: string) => `ELT(1 + (${expr}) % ${documentos.length}, ${documentos.join(',')})`;
  const exec = (s: string) => b.db.execute(sql.raw(s));
  const borda = (dias: number) => [
    `NOW() - INTERVAL ${dias} DAY - INTERVAL 5 MINUTE`,
    `NOW() - INTERVAL ${dias} DAY + INTERVAL 5 MINUTE`,
  ];

  // As semeadas também envelhecem (auditoria e histórico dos documentos de verdade do ambiente).
  await exec('UPDATE audit_log SET created_at = NOW() - INTERVAL ((id * 37) % 400) DAY');
  await exec('UPDATE doc_document_history SET created_at = NOW() - INTERVAL ((id * 211) % 800) DAY');

  // Auditoria: 3 000 linhas de 0 a 499 dias — mais de 2 000 passam do piso de 90 (dois lotes).
  await exec(`INSERT INTO audit_log (user_id, module, action, entity, entity_id, created_at)
              SELECT ${u('s')}, ELT(1 + s % 3, 'core', 'documentos', NULL), 'limpeza-semeado', 'users', s,
                     NOW() - INTERVAL ((s * 7919) % 500) DAY - INTERVAL (s % 1440) MINUTE
                FROM ${sequencia(3000)} x`);
  for (const q of borda(90)) {
    await exec(
      `INSERT INTO audit_log (user_id, module, action, created_at) VALUES (${usuarios[0]}, 'core', 'limpeza-semeado', ${q})`,
    );
  }
  // Notificações lidas e não lidas (as não lidas nunca saem), de 0 a 119 dias.
  await exec(`INSERT INTO notifications (user_id, module, type, title, read_at, created_at)
              SELECT ${u('s')}, 'documentos', 'limpeza-semeado', 'Notificação fictícia',
                     IF(s % 2 = 0, NOW(), NULL), NOW() - INTERVAL ((s * 31) % 120) DAY
                FROM ${sequencia(400)} x`);
  for (const q of borda(7)) {
    for (const lida of ['NOW()', 'NULL']) {
      await exec(`INSERT INTO notifications (user_id, module, type, title, read_at, created_at)
                  VALUES (${usuarios[1]}, 'core', 'limpeza-semeado', 'Fictícia na borda', ${lida}, ${q})`);
    }
  }
  // Fila de e-mail em cada status (as pendentes nunca saem), de 0 a 89 dias.
  await exec(`INSERT INTO mail_queue (to_email, subject, body_html, module, status, attempts, created_at)
              SELECT CONCAT('limpeza.', s, '@example.com'), 'Assunto fictício', '<p>x</p>', 'documentos',
                     ELT(1 + s % 3, 'pending', 'sent', 'failed'), s % 4, NOW() - INTERVAL ((s * 13) % 90) DAY
                FROM ${sequencia(300)} x`);
  for (const q of borda(15)) {
    for (const status of ['pending', 'sent', 'failed']) {
      await exec(`INSERT INTO mail_queue (to_email, subject, body_html, status, created_at)
                  VALUES ('borda@example.com', 'x', 'x', '${status}', ${q})`);
    }
  }
  // Testes de e-mail, de 0 a 59 dias.
  await exec(`INSERT INTO mail_tests (to_email, user_id, user_name, created_at)
              SELECT 'teste@example.com', ${u('s')}, 'Pessoa Fictícia', NOW() - INTERVAL ((s * 17) % 60) DAY
                FROM ${sequencia(100)} x`);
  for (const q of borda(30)) {
    await exec(
      `INSERT INTO mail_tests (to_email, user_name, created_at) VALUES ('teste@example.com', 'Borda', ${q})`,
    );
  }
  // Tentativas de login, de 0 a 29 dias (2 500 linhas: mais de um lote também aqui).
  await exec(`INSERT INTO login_attempts (identifier, attempted_at, success)
              SELECT CONCAT('pessoa.ficticia.', s % 50), NOW() - INTERVAL ((s * 11) % 30) DAY, s % 2
                FROM ${sequencia(2500)} x`);
  for (const q of borda(7)) {
    await exec(`INSERT INTO login_attempts (identifier, attempted_at, success) VALUES ('borda', ${q}, 0)`);
  }
  // Redefinições de senha antigas: o prazo negativo diz "não limpar" — nenhuma sai.
  await exec(`INSERT INTO password_resets (user_id, token_hash, expires_at, created_at)
              SELECT ${u('s')}, SHA2(CONCAT('token-ficticio-', s), 256), NOW(), NOW() - INTERVAL (s * 3) DAY
                FROM ${sequencia(50)} x`);
  // Histórico dos documentos semeados, de 0 a 799 dias.
  await exec(`INSERT INTO doc_document_history (document_id, event, to_status, version, cycle, summary, user_id, created_at)
              SELECT ${doc('s')}, 'edited', 'draft', 1, 1, 'Edição fictícia', ${u('s')}, NOW() - INTERVAL ((s * 29) % 800) DAY
                FROM ${sequencia(200)} x`);
  for (const q of borda(365)) {
    await exec(`INSERT INTO doc_document_history (document_id, event, to_status, version, cycle, summary, user_id, created_at)
                VALUES (${documentos[0]}, 'edited', 'draft', 1, 1, 'Borda', ${usuarios[0]}, ${q})`);
  }
  await definirSettings(b.db, { ...PRAZOS, 'cron.executor': 'node', 'cleanup.mail_tests_days': null });
}

/** Restos de backups interrompidos, iguais nas duas pastas (o alvo backup_tmp). */
function semearPastasDeBackup(): void {
  const antigo = new Date(Date.now() - 10 * 86_400_000);
  for (const lado of ['php', 'node']) {
    const tmp = join(pasta, lado, 'backups', 'tmp');
    for (const [dir, data] of [
      ['backup-20261201-000000-abcd', antigo],
      ['restore-ab12', antigo],
      ['backup-recente', new Date()],
    ] as const) {
      mkdirSync(join(tmp, dir), { recursive: true });
      writeFileSync(join(tmp, dir, 'database.sql'), 'x'.repeat(100));
      utimesSync(join(tmp, dir, 'database.sql'), data, data);
      utimesSync(join(tmp, dir), data, data);
    }
  }
}

async function idsPorAlvo(b: Banco): Promise<Record<string, number[]>> {
  const r: Record<string, number[]> = {};
  for (const [alvo, t] of Object.entries(ALVOS)) {
    r[alvo] = await numeros(b, `SELECT id FROM ${t.tabela} ORDER BY id`);
  }
  return r;
}

/** Os ids que o prazo efetivo (o piso) manda apagar, calculados à parte no banco semeado. */
async function esperadosPorAlvo(b: Banco): Promise<Record<string, number[]>> {
  const r: Record<string, number[]> = {};
  for (const [alvo, t] of Object.entries(ALVOS)) {
    r[alvo] =
      t.dias <= 0
        ? []
        : await numeros(
            b,
            `SELECT id FROM ${t.tabela} WHERE ${t.coluna} < (NOW() - INTERVAL ${t.dias} DAY)${t.extra ? ` AND (${t.extra})` : ''} ORDER BY id`,
          );
  }
  return r;
}

const diferenca = (antes: number[], depois: number[]) => {
  const ficou = new Set(depois);
  return antes.filter((id) => !ficou.has(id));
};

async function registroOuNulo(b: Banco): Promise<string | null> {
  const [v] = (await b.db.execute(
    sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('limpeza')}`,
  )) as unknown as [{ v: string }[]];
  return v[0]?.v ?? null;
}

async function registro(b: Banco): Promise<Nucleo.RegistroExecucao> {
  const [v] = (await b.db.execute(
    sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('limpeza')}`,
  )) as unknown as [{ v: string }[]];
  return Nucleo.RegistroExecucao.parse(JSON.parse(v[0]!.v));
}

async function marcasEAuditoria(b: Banco) {
  const [s] = (await b.db.execute(
    sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'cleanup.last_run_count'`,
  )) as unknown as [{ v: string }[]];
  const [a] = (await b.db.execute(
    sql`SELECT user_id, module, entity, entity_id, details FROM audit_log WHERE action = 'cleanup.run'`,
  )) as unknown as [Record<string, unknown>[]];
  return { ultimaContagem: s[0]?.v ?? null, auditoria: a };
}

type ResultadoPhp = {
  total: number;
  itens: Record<string, { dias: number; qtd: number; erro: string; pulado?: boolean }>;
};

describe('limpeza num banco do ambiente de testes: Cleanup do PHP × tarefa do Node (NC39–NC45)', () => {
  it('a simulação, os ids apagados, os pisos, o retorno, as marcas e a auditoria', async () => {
    semearAmbiente();
    semeado = abrir(SEMEADO);
    await envelhecer(semeado);
    semearPastasDeBackup();
    copiarBanco(COPIA_PHP, SEMEADO);
    copiarBanco(COPIA_NODE, SEMEADO);
    const antes = await idsPorAlvo(semeado);
    const esperados = await esperadosPorAlvo(semeado);
    // O cenário cobre o que importa: dois lotes num alvo, todos os alvos de tabela com linhas.
    expect(esperados.audit!.length).toBeGreaterThan(2000);
    expect(esperados.login_attempts!.length).toBeGreaterThan(1000);
    for (const alvo of ['notifications', 'mail_queue', 'mail_tests', 'doc_history']) {
      expect(esperados[alvo]!.length, alvo).toBeGreaterThan(10);
    }
    expect(antes.password_resets!.length).toBe(50);

    const ambiente = {
      LIMPEZA_EXIGE_BACKUP: '1',
      BACKUP_COMPROVANTE: join(pasta, 'comprovante.json'),
      BACKUP_DIR: join(pasta, 'node', 'backups'),
      LIMPEZA_LOGS_DIRS: '',
    };

    // 1. Simulação: as mesmas contagens (fora backup_tmp, PDN2) e nada apagado.
    const [simPhp] = consultarNucleoPhp<ResultadoPhp>([{ tipo: 'limpeza', simular: true }], {
      banco: COPIA_PHP,
      config: configPhp,
    });
    const bNode = abrir(COPIA_NODE);
    const bPhp = abrir(COPIA_PHP);
    const registroAntes = await registroOuNulo(bNode);
    const sim = await rodarComandoDasTarefas(['limpeza', '--simular'], COPIA_NODE, ambiente);
    expect(sim.codigo, sim.saida).toBe(0);
    // ver2-carga-02: o --simular só imprime as contagens (a linha do journal); o registro não é gravado.
    const contagensSim = contagensDoJournal(sim.saida.split('\n'), 'limpeza');
    for (const alvo of Object.keys(ALVOS)) {
      expect(contagensSim[`porAlvo.${alvo}`], alvo).toBe(simPhp!.itens[alvo]!.qtd);
    }
    expect(contagensSim['porAlvo.backup_tmp']).toBe(2); // PDN2: o Node conta as pastas que apagaria
    expect(await registroOuNulo(bNode)).toBe(registroAntes);
    expect(simPhp!.itens.backup_tmp!.qtd).toBe(0);
    expect(await idsPorAlvo(bNode)).toEqual(antes);
    expect(await idsPorAlvo(bPhp)).toEqual(antes);

    // 2. Execução: o PHP numa cópia, o comando do Node na outra.
    const [php] = consultarNucleoPhp<ResultadoPhp>([{ tipo: 'limpeza', simular: false }], {
      banco: COPIA_PHP,
      config: configPhp,
    });
    const exec = await rodarComandoDasTarefas(['limpeza'], COPIA_NODE, ambiente);
    expect(exec.codigo, exec.saida).toBe(0);
    expect(exec.saida).not.toMatch(/@|Fictíci|Pessoa/);

    const depoisPhp = await idsPorAlvo(bPhp);
    const depoisNode = await idsPorAlvo(bNode);
    for (const alvo of Object.keys(ALVOS)) {
      const apagadosPhp = diferenca(antes[alvo]!, depoisPhp[alvo]!);
      const apagadosNode = diferenca(antes[alvo]!, depoisNode[alvo]!);
      expect(apagadosNode, alvo).toEqual(apagadosPhp);
      // Os pisos: exatamente as linhas mais velhas que o prazo efetivo.
      expect(apagadosPhp, alvo).toEqual(esperados[alvo]);
      expect(php!.itens[alvo]!.dias, alvo).toBe(ALVOS[alvo]!.dias);
    }

    const reg = await registro(bNode);
    expect(reg.situacao).toBe('ok');
    const porAlvo = reg.contagens.porAlvo as Record<string, number>;
    for (const alvo of [...Object.keys(ALVOS), 'logs', 'backup_tmp']) {
      expect(porAlvo[alvo], alvo).toBe(php!.itens[alvo]!.qtd);
    }
    expect(reg.contagens.total).toBe(php!.total);
    expect([...(reg.contagens.pulados as string[])].sort()).toEqual(
      Object.entries(php!.itens)
        .filter(([, i]) => i.pulado)
        .map(([a]) => a)
        .sort(),
    );
    expect(reg.contagens.comErro).toEqual([]);
    expect(await marcasEAuditoria(bNode)).toEqual(await marcasEAuditoria(bPhp));
  }, 180_000);
});
