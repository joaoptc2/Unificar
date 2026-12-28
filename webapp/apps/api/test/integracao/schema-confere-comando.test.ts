/**
 * O schema-confere de produção (etapa 11, webapp/docs/virada.md V9;
 * dist/schema-confere.js, `sudo unificar-schema-confere`): sai 0 no banco do
 * app (com as migrações do D), 1 nomeando a coluna numa cópia com uma coluna
 * alterada de propósito, 1 nomeando o que falta no banco sem as migrações do
 * D, 3 sem a conta; a saída só tem nomes de tabela, coluna e índice.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { principal } from '../../src/schemaConfere';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { BANCO_TESTE, nomeDaCopia } from '../apoio/nucleo';

const SOQUETE = process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock';
const COPIA = nomeDaCopia(`scc_${randomBytes(3).toString('hex')}`);
const env = (banco: string) => ({
  DB_SOCKET: SOQUETE,
  DB_NAME: banco,
  MIGRACOES_DB_USER: process.env.DB_USER ?? 'root',
  MIGRACOES_DB_PASSWORD: process.env.DB_PASSWORD ?? '',
});

let amb: AmbienteTeste;

beforeAll(async () => {
  amb = await montarAmbiente();
  const p = amb.deps.banco.pool;
  await p.query(`DROP DATABASE IF EXISTS \`${COPIA}\``);
  await p.query(`CREATE DATABASE \`${COPIA}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  // A estrutura do banco do app (sem linha nenhuma), como o dump --no-data de T-7.
  const [tabelas] = (await p.query(
    `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE'`,
    [BANCO_TESTE],
  )) as unknown as [{ t: string }[]];
  await p.query('SET SESSION foreign_key_checks = 0');
  for (const { t } of tabelas)
    await p.query(`CREATE TABLE \`${COPIA}\`.\`${t}\` LIKE \`${BANCO_TESTE}\`.\`${t}\``);
}, 120_000);

afterAll(async () => {
  await amb?.deps.banco.pool.query(`DROP DATABASE IF EXISTS \`${COPIA}\``);
  await amb?.encerrar();
});

describe('dist/schema-confere.js (V9)', () => {
  it('0 no banco do app, com as migrações do D', async () => {
    const saida: string[] = [];
    expect(await principal([], (l) => saida.push(l), env(BANCO_TESTE))).toBe(0);
    expect(saida.join('\n')).toMatch(/confere \(\d+ tabelas, [\d.]+ s\)/);
  });

  it('1 nomeando a coluna alterada de propósito (só nomes na saída)', async () => {
    await amb.deps.banco.pool.query(`ALTER TABLE \`${COPIA}\`.meu_notas MODIFY titulo VARCHAR(10) NULL`);
    const saida: string[] = [];
    expect(await principal([], (l) => saida.push(l), env(COPIA))).toBe(1);
    // as chaves estrangeiras não vêm no CREATE TABLE LIKE: só elas e a coluna alterada diferem
    expect(saida).toContain('  meu_notas: colunas (nome, ordem, tipo ou nulidade): titulo');
    for (const l of saida.slice(1)) expect(l).toMatch(/^ {2}[a-z_]+: [^:]+: [a-z_0-9, ()]+$/);
  });

  it('1 no banco sem as migrações do D, nomeando a coluna e os índices delas', async () => {
    const dif = process.env.DB_NAME_DIFERENCIAL;
    if (!dif) return;
    const saida: string[] = [];
    expect(await principal([], (l) => saida.push(l), env(dif))).toBe(1);
    const texto = saida.join('\n');
    expect(texto).toContain('rh_schedules: colunas (nome, ordem, tipo ou nulidade): vacation_id');
    expect(texto).toContain('meu_solicitacoes: índices: idx_meu_sol_form');
    expect(texto).toContain('notifications: índices: idx_notif_dedup');
  });

  it('3 sem a conta de DDL; 2 com argumento', async () => {
    const saida: string[] = [];
    expect(await principal([], (l) => saida.push(l), { DB_SOCKET: SOQUETE, DB_NAME: BANCO_TESTE })).toBe(3);
    expect(await principal(['--x'], (l) => saida.push(l), env(BANCO_TESTE))).toBe(2);
  });
});
