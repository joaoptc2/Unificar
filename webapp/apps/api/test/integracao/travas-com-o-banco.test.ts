/**
 * As travas GET_LOCK do app levam o banco no nome (Nucleo.SQL_NOME_DA_TRAVA,
 * o padrão das tarefas do núcleo): o GET_LOCK vale para o servidor MariaDB
 * inteiro, e sem o banco no nome dois bancos do Unificar no mesmo servidor
 * (as frentes de teste desta máquina; na produção, um banco de testes ao lado
 * do de produção) se barravam — as migrações, o "Testar entrega" do e-mail, a
 * gravação da Aparência, a importação da Enfermagem e a conversa direta do
 * chat (porte-rh.md §32.9, achado da rodada limpa da etapa 6b).
 *
 * Para cada uma: a trava presa por uma conexão em OUTRO banco
 * (information_schema, que existe sempre) não barra a deste; presa por uma
 * conexão NESTE banco, continua exclusiva. As migrações e a importação da
 * Enfermagem têm os casos ao lado dos que já existiam
 * (administracao-comandos e enfermagem-rotas), pelo comando e pela rota.
 */
import { createConnection, type Connection } from 'mysql2/promise';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Nucleo } from '@unificar/shared';
import { TRAVA_EMAIL_TESTE, executarTeste } from '../../src/admin/email/configuracao';
import { TRAVA_MIGRACOES } from '../../src/migracoes';
import { abrirDireta, travaDaDireta } from '../../src/modulos/chat/canais';
import { TRAVA_IMPORTACAO } from '../../src/modulos/enfermagem/rotas';
import { comTravaDaMarca, TRAVA_APARENCIA } from '../../src/nucleo/aparencia/gravacao';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';

const P = 'int6btrava_';
const T = Nucleo.SQL_NOME_DA_TRAVA;
let amb: AmbienteTeste;

async function conectar(banco: string): Promise<Connection> {
  const cfg = amb.deps.config;
  return createConnection({
    socketPath: cfg.DB_SOCKET || undefined,
    host: cfg.DB_SOCKET ? undefined : cfg.DB_HOST,
    port: cfg.DB_PORT,
    user: cfg.DB_USER,
    password: cfg.DB_PASSWORD,
    database: banco,
  });
}

async function pegar(c: Connection, base: string, espera = 0): Promise<number> {
  const [l] = await c.query(`SELECT GET_LOCK(${T}, ?) AS ok`, [base, espera]);
  return Number((l as { ok: number | null }[])[0]?.ok);
}

/** Resolve com o valor, ou com 'pendente' se a promessa não terminou em `ms`. */
function emAte<V>(p: Promise<V>, ms: number): Promise<V | 'pendente'> {
  return Promise.race([p, new Promise<'pendente'>((r) => setTimeout(() => r('pendente'), ms))]);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
});

afterAll(async () => {
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
});

describe('o nome completo: CONCAT(base, ":", LEFT(MD5(DATABASE()), 7))', () => {
  for (const base of [
    TRAVA_MIGRACOES,
    TRAVA_EMAIL_TESTE,
    TRAVA_APARENCIA,
    TRAVA_IMPORTACAO,
    travaDaDireta(1, 2),
  ]) {
    it(`${base}: o mesmo banco é exclusivo; outro banco não bloqueia`, async () => {
      const a = await conectar(amb.deps.config.DB_NAME);
      const b = await conectar(amb.deps.config.DB_NAME);
      const outro = await conectar('information_schema');
      try {
        expect(await pegar(a, base)).toBe(1);
        expect(await pegar(b, base)).toBe(0);
        expect(await pegar(outro, base)).toBe(1);
        const [nome] = await a.query(`SELECT ${T} AS n`, [base]);
        const n = String((nome as { n: string }[])[0]!.n);
        expect(n.startsWith(`${base}:`)).toBe(true);
        expect(n.length).toBeLessThanOrEqual(64); // o teto do nome no MariaDB
      } finally {
        await Promise.all([a.end(), b.end(), outro.end()]);
      }
    });
  }
});

describe('Aparência: comTravaDaMarca', () => {
  it('com a trava presa em outro banco, a gravação segue; presa neste banco, espera a vez', async () => {
    const outro = await conectar('information_schema');
    try {
      expect(await pegar(outro, TRAVA_APARENCIA)).toBe(1);
      expect(
        await emAte(
          comTravaDaMarca(amb.deps.banco, async () => 'gravou'),
          3_000,
        ),
      ).toBe('gravou');
    } finally {
      await outro.end();
    }
    const aqui = await conectar(amb.deps.config.DB_NAME);
    try {
      expect(await pegar(aqui, TRAVA_APARENCIA)).toBe(1);
      const gravacao = comTravaDaMarca(amb.deps.banco, async () => 'gravou');
      expect(await emAte(gravacao, 1_500)).toBe('pendente');
      await aqui.query(`SELECT RELEASE_LOCK(${T})`, [TRAVA_APARENCIA]);
      expect(await emAte(gravacao, 5_000)).toBe('gravou');
    } finally {
      await aqui.end();
    }
  }, 20_000);
});

describe('Chat: abrirDireta', () => {
  it('com a trava do par presa em outro banco, a conversa abre; presa neste banco, espera a vez', async () => {
    const { db } = amb.deps.banco;
    const ana = await criarUsuario(db, { username: `${P}ana` });
    const bia = await criarUsuario(db, { username: `${P}bia` });
    const caio = await criarUsuario(db, { username: `${P}caio` });
    const canais: number[] = [];
    const outro = await conectar('information_schema');
    try {
      expect(await pegar(outro, travaDaDireta(Math.min(ana, bia), Math.max(ana, bia)))).toBe(1);
      const r = await emAte(abrirDireta(amb.deps.banco, { id: ana, nome: 'Ana' }, bia), 3_000);
      expect(typeof r).toBe('number');
      canais.push(r as number);
    } finally {
      await outro.end();
    }
    const aqui = await conectar(amb.deps.config.DB_NAME);
    try {
      const par = travaDaDireta(Math.min(ana, caio), Math.max(ana, caio));
      expect(await pegar(aqui, par)).toBe(1);
      const abrindo = abrirDireta(amb.deps.banco, { id: ana, nome: 'Ana' }, caio);
      expect(await emAte(abrindo, 1_500)).toBe('pendente');
      await aqui.query(`SELECT RELEASE_LOCK(${T})`, [par]);
      const r = await emAte(abrindo, 5_000);
      expect(typeof r).toBe('number');
      canais.push(r as number);
    } finally {
      await aqui.end();
      for (const id of canais) {
        await db.execute(sql`DELETE FROM chat_channel_members WHERE channel_id = ${id}`);
        await db.execute(sql`DELETE FROM chat_channels WHERE id = ${id}`);
      }
    }
  }, 20_000);
});

describe('E-mail: "Testar entrega" (executarTeste)', () => {
  const pedido = (para: string) => ({
    para,
    caminho: 'queue',
    usuario: { id: 0, nome: 'dono do sistema' },
    ip: '127.0.0.1',
  });
  const conexao = () =>
    amb.deps.banco.pool.getConnection() as unknown as Promise<{
      query: (s: string, p?: unknown[]) => Promise<unknown>;
      release: () => void;
    }>;

  it('com a trava presa em outro banco, o teste não fica OCUPADO; presa neste banco, fica (após 5 s)', async () => {
    const { db } = amb.deps.banco;
    const cfg = amb.deps.config;
    await db.execute(sql`DELETE FROM mail_tests WHERE to_email LIKE ${`${P}%`}`);
    const outro = await conectar('information_schema');
    try {
      expect(await pegar(outro, TRAVA_EMAIL_TESTE)).toBe(1);
      const r = await executarTeste(db, cfg, pedido(`${P}outro@example.com`), conexao);
      expect(r.codigo).not.toBe('OCUPADO');
    } finally {
      await outro.end();
    }
    const aqui = await conectar(cfg.DB_NAME);
    try {
      expect(await pegar(aqui, TRAVA_EMAIL_TESTE)).toBe(1);
      const r = await executarTeste(db, cfg, pedido(`${P}aqui@example.com`), conexao);
      expect(r.codigo).toBe('OCUPADO');
    } finally {
      await aqui.end();
      await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`}`);
      await db.execute(sql`DELETE FROM mail_tests WHERE to_email LIKE ${`${P}%`}`);
    }
  }, 20_000);
});
