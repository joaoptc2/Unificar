/**
 * A consulta de dados da virada (etapa 11, webapp/docs/virada.md V11;
 * sql/consultas/virada-dados-producao.sql), rodada como o dono a roda na
 * produção (o cliente `mariadb` com o arquivo), num banco só do teste com as
 * tabelas do banco do app e sem linha nenhuma:
 *
 *  - banco limpo: todas as contagens 0 (com um nome em caixa alta com "Ã",
 *    que não é dupla codificação);
 *  - cada caso semeado acende só a sua linha;
 *  - o valor semeado nunca aparece na saída (só nome da conferência, tabela,
 *    coluna e quantidade);
 *  - o arquivo só tem SELECT e SET (nada grava).
 *
 * Dados fictícios.
 */
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dividirSql } from '../../src/admin/migracoes';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { BANCO_TESTE, bancoDaCopia, nomeDaCopia } from '../apoio/nucleo';
import { RAIZ } from '../apoio/servidorPhp';

const ARQUIVO = join(RAIZ, 'sql/consultas/virada-dados-producao.sql');
const BANCO = nomeDaCopia(`vdados_${randomBytes(3).toString('hex')}`);
const TEXTO = readFileSync(ARQUIVO, 'utf8');
const TABELAS = [...new Set([...TEXTO.matchAll(/\bFROM ([a-z_]+)\b/g)].map((m) => m[1]!))].filter(
  (t) => t !== 'conferencias',
);

let amb: AmbienteTeste;

/** Roda o arquivo com o cliente mariadb; devolve as linhas "conferencia|tabela|coluna" com quantidade > 0. */
function acesas(): { linhas: string[]; saida: string } {
  const r = spawnSync('mariadb', ['--batch', '--skip-column-names', BANCO], {
    input: TEXTO,
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  const linhas = r.stdout
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => l.split('\t'))
    .filter((c) => Number(c[3]) !== 0)
    .map((c) => `${c[0]}|${c[1]}|${c[2]}`);
  return { linhas, saida: r.stdout };
}

async function executar(comandos: string[]): Promise<void> {
  const b = bancoDaCopia(BANCO);
  const c = await b.pool.getConnection();
  try {
    // Sem o modo estrito: a linha fictícia só preenche a coluna conferida (e aceita a data zerada).
    await c.query("SET SESSION sql_mode = ''");
    for (const s of comandos) await c.query(s);
  } finally {
    c.release();
    await b.encerrar();
  }
}

beforeAll(async () => {
  amb = await montarAmbiente();
  const p = amb.deps.banco.pool;
  await p.query(`DROP DATABASE IF EXISTS \`${BANCO}\``);
  await p.query(`CREATE DATABASE \`${BANCO}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  for (const t of TABELAS)
    await p.query(`CREATE TABLE \`${BANCO}\`.\`${t}\` LIKE \`${BANCO_TESTE}\`.\`${t}\``);
}, 120_000);

afterAll(async () => {
  await amb?.deps.banco.pool.query(`DROP DATABASE IF EXISTS \`${BANCO}\``);
  await amb?.encerrar();
});

describe('virada-dados-producao.sql (V11)', () => {
  it('só SELECT e SET: o arquivo não grava nada', () => {
    for (const c of dividirSql(TEXTO)) expect(c, c.slice(0, 60)).toMatch(/^(SELECT|SET) /);
  });

  it('banco limpo (e um nome em caixa alta com "Ã"): todas as contagens 0', async () => {
    await executar([
      "INSERT INTO users (id, username, name, password_hash) VALUES (1, 'u1', 'JOÃO FICTÍCIO', '')",
    ]);
    expect(acesas().linhas).toEqual([]);
    await executar(['DELETE FROM users']);
  });

  const casos: [string, string[], string][] = [
    ['flag|users|active', ["INSERT INTO users (id, username, active) VALUES (2, 'u2', 2)"], 'u2'],
    [
      'data|rh_employees|birth_date',
      ["INSERT INTO rh_employees (id, birth_date, admission_date) VALUES (1, '0000-00-00', '2020-01-01')"],
      '0000',
    ],
    [
      'texto|users|name',
      ["INSERT INTO users (id, username, name) VALUES (3, 'u3', 'JoÃ£o Fictício')"],
      'JoÃ£o',
    ],
    [
      'hash|users|password_hash (fora de $2y$)',
      ["INSERT INTO users (id, username, password_hash) VALUES (4, 'u4', 'md5-ficticio-abc')"],
      'md5-ficticio',
    ],
    [
      'hash|users|password_hash ($2y$ sem custo 12)',
      [
        "INSERT INTO users (id, username, password_hash) VALUES (5, 'u5', '$2y$10$ficticioficticioficticioficticioficticioficticioficti')",
      ],
      'ficticio',
    ],
    [
      'json|audit_log|details',
      ["INSERT INTO audit_log (action, details) VALUES ('x', '{quebrado-ficticio')"],
      'quebrado',
    ],
    [
      'arquivo|doc_documents|file_path',
      ["INSERT INTO doc_documents (id, file_path) VALUES (1, '../fora-ficticio.pdf')"],
      'fora-ficticio',
    ],
    [
      'arquivo|chat_message_attachments|file_path',
      ["INSERT INTO chat_message_attachments (message_id, file_path) VALUES (1, '/etc/ficticio')"],
      '/etc/',
    ],
    [
      'settings|settings|cleanup.%_days',
      ["INSERT INTO settings (setting_key, setting_value) VALUES ('cleanup.audit_days', ' 400')"],
      ' 400',
    ],
    [
      'settings|settings|default_hospital_id',
      ["INSERT INTO settings (setting_key, setting_value) VALUES ('default_hospital_id', '987654')"],
      '987654',
    ],
    [
      'settings|settings|security.session_epoch',
      ["INSERT INTO settings (setting_key, setting_value) VALUES ('security.session_epoch', 'abc-ficticio')"],
      'abc-ficticio',
    ],
    [
      'settings|settings|brand.primary/accent',
      [
        "INSERT INTO settings (setting_key, setting_value) VALUES ('brand.unit.3.primary', 'vermelho-ficticio')",
      ],
      'vermelho-ficticio',
    ],
    [
      'email|meu_email_contas|seguranca = nenhuma',
      [
        "INSERT INTO meu_email_contas (user_id, usuario, seguranca) VALUES (1, 'caixa-ficticia@example.com', 'nenhuma')",
      ],
      'caixa-ficticia',
    ],
  ];

  for (const [linha, comandos, valor] of casos) {
    it(`acende só: ${linha}`, async () => {
      await executar(comandos);
      try {
        const r = acesas();
        expect(r.linhas).toEqual([linha]);
        expect(r.saida).not.toContain(valor);
      } finally {
        const tabela = /INSERT INTO ([a-z_]+)/.exec(comandos[0]!)![1]!;
        await executar([`DELETE FROM ${tabela}`]);
      }
    });
  }
});
