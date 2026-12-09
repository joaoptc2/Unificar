/**
 * O usuário do MariaDB do Node em produção (deploy/vps/mariadb/
 * webapp-privilegios.txt): a lista cobre o schema Drizzle, e com SÓ esses
 * privilégios a API funciona — e não enxerga mais nada.
 *
 * No VPS o Node não usa o usuário do PHP (que tem tudo no banco): tem o
 * dele, com um GRANT por tabela montado a partir dessa lista pelo
 * provisionar.sh (lib/webapp.sh, webapp_sql_privilegios). Este teste monta
 * os MESMOS GRANT num usuário descartável e confere:
 *  - toda tabela do schema Drizzle está na lista (uma tabela nova no schema
 *    sem linha na lista falha aqui, e não em produção com "command denied");
 *  - a lista só concede SELECT/INSERT/UPDATE/DELETE;
 *  - fora da lista, nada: tabela de outro módulo, auditoria para leitura,
 *    coluna de conteúdo dos documentos, DDL;
 *  - a API sobe e atende login e a exclusão de layout com esse usuário;
 *  - permissão negada NÃO vira "tabela ausente": sem o SELECT em
 *    doc_documents, a exclusão de um layout falha em vez de apagá-lo
 *    (nucleo/errosBanco.ts).
 * O e2e no ensaio local (deploy/vps/ensaio/ensaio-local.sh webapp-testar)
 * roda o fluxo inteiro da Intranet com esse usuário.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
import mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { intraLayouts, schema, users } from '@unificar/db';
import { MENSAGENS_SENHA } from '@unificar/shared';
import { provisionarDoMoodle } from '../../src/nucleo/moodle';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar } from '../apoio/http';

const LISTA = new URL('../../../../../deploy/vps/mariadb/webapp-privilegios.txt', import.meta.url);
const VISOES = new URL('../../../../../deploy/vps/mariadb/webapp-visoes.sql', import.meta.url);
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const P = 'tusrdb_';

interface Linha {
  tabela: string;
  privilegios: string;
  origem: 'drizzle' | 'sql-opcional' | 'visao';
}

/** O CREATE VIEW de webapp-visoes.sql, sem os comentários (como o provisionar.sh o aplica). */
function sqlDasVisoes(): string {
  return readFileSync(VISOES, 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .trim()
    .replace(/;$/, '');
}

function lerLista(): Linha[] {
  return readFileSync(LISTA, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
    .map((l) => {
      const [tabela, privilegios, origem] = l.split(/\s+/);
      return { tabela: tabela!, privilegios: privilegios!, origem: origem as Linha['origem'] };
    });
}

/** O mesmo que privilegios_sql do lib/webapp.sh. */
function privilegiosSql(texto: string): string {
  const partes: string[] = [];
  const re = /([A-Z]+)(?:\(([a-z0-9_,]+)\))?(?:,|$)/y;
  let m: RegExpExecArray | null;
  while (re.lastIndex < texto.length && (m = re.exec(texto))) {
    if (!/^(SELECT|INSERT|UPDATE|DELETE)$/.test(m[1]!)) throw new Error(`privilégio não permitido: ${m[1]}`);
    partes.push(
      m[2]
        ? `${m[1]} (${m[2]
            .split(',')
            .map((c) => `\`${c}\``)
            .join(', ')})`
        : m[1]!,
    );
  }
  if (re.lastIndex !== texto.length) throw new Error(`privilégios ilegíveis: ${texto}`);
  return partes.join(', ');
}

const tabelasDrizzle = Object.values(schema as Record<string, unknown>)
  .filter(
    (v): v is MySqlTable => typeof v === 'object' && v !== null && Symbol.for('drizzle:IsDrizzleTable') in v,
  )
  .map((t) => getTableConfig(t).name)
  .sort();

describe('a lista de privilégios do Node', () => {
  const lista = lerLista();

  it('cobre exatamente as tabelas do schema Drizzle (com privilégios ou "-")', () => {
    const daLista = lista
      .filter((l) => l.origem === 'drizzle')
      .map((l) => l.tabela)
      .sort();
    expect(daLista).toEqual(tabelasDrizzle);
    expect(new Set(lista.map((l) => l.tabela)).size).toBe(lista.length);
  });

  it('só concede SELECT, INSERT, UPDATE e DELETE (nada de DDL, GRANT ou FILE)', () => {
    for (const l of lista) {
      expect(['drizzle', 'sql-opcional', 'visao']).toContain(l.origem);
      if (l.privilegios !== '-') expect(() => privilegiosSql(l.privilegios)).not.toThrow();
    }
    expect(() => privilegiosSql('SELECT,DROP')).toThrow();
    expect(() => privilegiosSql('ALL')).toThrow();
    expect(privilegiosSql('SELECT(is_active,deleted_at)')).toBe('SELECT (`is_active`, `deleted_at`)');
  });
});

describe.skipIf(Boolean(process.env.DB_HOST))('a API com SÓ os privilégios da lista', () => {
  const usuarioBanco = `tw_${randomBytes(4).toString('hex')}`;
  const senhaBanco = randomBytes(16).toString('hex');
  let raiz: AmbienteTeste;
  let restrito: AmbienteTeste;
  let conexao: mysql.Connection;

  /** Os GRANT da lista, como o provisionar.sh monta (opcional ausente = pulado). */
  async function aplicarLista(sem: string[] = []): Promise<void> {
    const db = raiz.deps.banco.db;
    const [existentes] = (await db.execute(
      sql`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ${BANCO}`,
    )) as unknown as [{ t: string }[]];
    const nomes = new Set(existentes.map((e) => e.t));
    // as visões antes dos GRANT, como o webapp_sql_privilegios (pdf2-04)
    await db.execute(sql.raw(sqlDasVisoes()));
    nomes.add('unificar_webapp_contas');
    await db.execute(sql.raw(`REVOKE ALL PRIVILEGES, GRANT OPTION FROM '${usuarioBanco}'@'localhost'`));
    for (const l of lerLista()) {
      if (l.privilegios === '-' || sem.includes(l.tabela) || !nomes.has(l.tabela)) continue;
      await db.execute(
        sql.raw(
          `GRANT ${privilegiosSql(l.privilegios)} ON \`${BANCO}\`.\`${l.tabela}\` TO '${usuarioBanco}'@'localhost'`,
        ),
      );
    }
  }

  beforeAll(async () => {
    raiz = await montarAmbiente();
    const db = raiz.deps.banco.db;
    await limparFixtures(db, P);
    await db.execute(sql.raw(`CREATE USER '${usuarioBanco}'@'localhost' IDENTIFIED BY '${senhaBanco}'`));
    await aplicarLista();
    restrito = await montarAmbiente({
      extra: { DB_USER: usuarioBanco, DB_PASSWORD: senhaBanco, DB_CONTAS_PELA_VISAO: '1' },
    });
    conexao = await mysql.createConnection({
      socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
      user: usuarioBanco,
      password: senhaBanco,
      database: BANCO,
    });
  });

  afterAll(async () => {
    await conexao?.end();
    await restrito?.encerrar();
    if (raiz) {
      await raiz.deps.banco.db.execute(sql`DELETE FROM intra_layouts WHERE name LIKE ${`${P}%`}`);
      await limparFixtures(raiz.deps.banco.db, P);
      await raiz.deps.banco.db.execute(sql.raw(`DROP USER IF EXISTS '${usuarioBanco}'@'localhost'`));
      await raiz.encerrar();
    }
  });

  it('fora da lista, o banco recusa: outro módulo, leitura da auditoria, conteúdo dos documentos, DDL', async () => {
    const listadas = new Set(lerLista().map((l) => l.tabela));
    const [outras] = (await raiz.deps.banco.db.execute(
      sql`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ${BANCO} ORDER BY table_name`,
    )) as unknown as [{ t: string }[]];
    const fora = outras.map((o) => o.t).filter((t) => !listadas.has(t));
    expect(fora.length).toBeGreaterThan(50); // o banco do PHP tem ~140 tabelas
    for (const t of fora.slice(0, 40)) {
      await expect(conexao.query(`SELECT 1 FROM \`${t}\` LIMIT 1`), t).rejects.toMatchObject({
        code: 'ER_TABLEACCESS_DENIED_ERROR',
      });
    }
    await expect(conexao.query('SELECT id FROM audit_log LIMIT 1')).rejects.toMatchObject({
      code: 'ER_TABLEACCESS_DENIED_ERROR',
    });
    await expect(conexao.query('DROP TABLE intra_documents')).rejects.toMatchObject({
      code: 'ER_TABLEACCESS_DENIED_ERROR',
    });
    await expect(conexao.query('ALTER TABLE users ADD COLUMN x INT')).rejects.toMatchObject({
      code: 'ER_TABLEACCESS_DENIED_ERROR',
    });
    await expect(conexao.query('DELETE FROM users WHERE id = 0')).rejects.toMatchObject({
      code: 'ER_TABLEACCESS_DENIED_ERROR',
    });
    if (outras.some((o) => o.t === 'doc_documents')) {
      await expect(conexao.query('SELECT title FROM doc_documents LIMIT 1')).rejects.toMatchObject({
        code: 'ER_COLUMNACCESS_DENIED_ERROR',
      });
      const [n] = await conexao.query('SELECT COUNT(*) AS n FROM doc_documents WHERE layout_id = 0');
      expect(n).toEqual([{ n: 0 }]);
    }
  });

  it('a API sobe, faz login (auditoria, tentativas, permissões) e exclui layout com esse usuário', async () => {
    const db = raiz.deps.banco.db;
    const hash = await gerarHashSenha('Senha@Forte1');
    await criarUsuario(db, { username: `${P}admin`, hash, admin: true });
    await limparTentativas(raiz.deps);
    const { sessao } = await entrar(restrito.app, `${P}admin`, 'Senha@Forte1');
    expect(sessao).not.toBeNull();
    const me = await restrito.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(sessao!) });
    expect(me.statusCode).toBe(200);
    const saude = await restrito.app.inject({ method: 'GET', url: `${API}/healthz` });
    expect(saude.json()).toEqual({ ok: true, banco: true, redis: true });

    const [r] = await db.insert(intraLayouts).values({ name: `${P}livre` });
    const del = await restrito.app.inject({
      method: 'DELETE',
      url: `${API}/layouts/${r.insertId}`,
      ...comSessao(sessao!),
    });
    expect(del.json()).toMatchObject({ resultado: 'excluido' });
    expect(await db.select().from(intraLayouts).where(eq(intraLayouts.id, r.insertId))).toEqual([]);
  });

  it('em users, só as colunas que a API grava: is_admin, active e o 2FA ficam de fora (pdf-06)', async () => {
    const db = raiz.deps.banco.db;
    const id = await criarUsuario(db, { username: `${P}alvo`, hash: null });
    for (const coluna of [
      'is_admin = 1',
      'two_factor_enabled = 0',
      'two_factor_secret = NULL',
      'active = 1',
    ]) {
      await expect(
        conexao.query(`UPDATE users SET ${coluna} WHERE id = ?`, [id]),
        coluna,
      ).rejects.toMatchObject({
        code: 'ER_COLUMNACCESS_DENIED_ERROR',
      });
    }
    await expect(
      conexao.query(
        "INSERT INTO users (name, username, email, is_admin, active, auth_source) VALUES ('x', ?, 'x@x.invalid', 1, 1, 'local')",
        [`${P}sonda_admin`],
      ),
    ).rejects.toMatchObject({ code: 'ER_COLUMNACCESS_DENIED_ERROR' });
    // o que a API grava continua passando: o último acesso em users, o resto pela visão
    await conexao.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [id]);
    await conexao.query(
      'UPDATE unificar_webapp_contas SET password_hash = password_hash, force_password_change = 0, password_changed_at = NOW() WHERE id = ?',
      [id],
    );
    const [u] = await db.select().from(users).where(eq(users.id, id));
    expect(u).toMatchObject({ isAdmin: false, active: true });
  });

  it('pdf2-04: o Node não troca a senha, o e-mail nem o vínculo de um administrador do PHP', async () => {
    const db = raiz.deps.banco.db;
    const hashAdmin = await gerarHashSenha('Senha@Forte1');
    const idAdmin = await criarUsuario(db, { username: `${P}adm_alvo`, hash: hashAdmin, admin: true });
    const idComum = await criarUsuario(db, { username: `${P}comum_alvo`, hash: hashAdmin });
    // direto em users: nenhuma coluna de credencial ou vínculo (antes: password_hash, email, moodle_user_id...)
    for (const coluna of [
      "password_hash = 'x'",
      "email = 'atacante@x.invalid'",
      'moodle_user_id = 1',
      "auth_source = 'moodle'",
      'force_password_change = 0',
    ]) {
      await expect(
        conexao.query(`UPDATE users SET ${coluna} WHERE id = ?`, [idAdmin]),
        coluna,
      ).rejects.toMatchObject({ code: 'ER_COLUMNACCESS_DENIED_ERROR' });
    }
    // pela visão: a linha do administrador não existe; a de uma conta comum, sim
    const [ra] = (await conexao.query("UPDATE unificar_webapp_contas SET password_hash = 'x' WHERE id = ?", [
      idAdmin,
    ])) as unknown as [{ affectedRows: number }];
    expect(ra.affectedRows).toBe(0);
    const [rc] = (await conexao.query('UPDATE unificar_webapp_contas SET email = email WHERE id = ?', [
      idComum,
    ])) as unknown as [{ affectedRows: number }];
    expect(rc.affectedRows).toBe(1);
    const [adm] = await db.select().from(users).where(eq(users.id, idAdmin));
    expect(adm!.passwordHash).toBe(hashAdmin);

    // pela API com o usuário do banco de produção: a troca de senha do admin é recusada com mensagem; a da conta comum grava
    await limparTentativas(raiz.deps);
    const sa = (await entrar(restrito.app, `${P}adm_alvo`, 'Senha@Forte1')).sessao!;
    const ta = await restrito.app.inject({
      method: 'POST',
      url: `${API}/auth/senha`,
      ...comSessao(sa, { 'content-type': 'application/json' }),
      payload: JSON.stringify({
        senhaAtual: 'Senha@Forte1',
        novaSenha: 'Outra@Senha2',
        confirmacao: 'Outra@Senha2',
      }),
    });
    expect(ta.statusCode).toBe(403);
    expect(ta.json()).toEqual({ erro: 'administrador', mensagem: MENSAGENS_SENHA.administrador });
    await limparTentativas(raiz.deps);
    const sc = (await entrar(restrito.app, `${P}comum_alvo`, 'Senha@Forte1')).sessao!;
    const tc = await restrito.app.inject({
      method: 'POST',
      url: `${API}/auth/senha`,
      ...comSessao(sc, { 'content-type': 'application/json' }),
      payload: JSON.stringify({
        senhaAtual: 'Senha@Forte1',
        novaSenha: 'Outra@Senha2',
        confirmacao: 'Outra@Senha2',
      }),
    });
    expect(tc.statusCode).toBe(200);
    const [comum] = await db.select().from(users).where(eq(users.id, idComum));
    expect(comum!.passwordHash).not.toBe(hashAdmin);

    // o vínculo pelo Moodle de um administrador sem senha local: recusado (feito no PHP)
    const idAdmSemSenha = await criarUsuario(db, { username: `${P}adm_moodle`, hash: null, admin: true });
    const v = await provisionarDoMoodle(
      restrito.deps.banco.db,
      { id: 990_777, username: `${P}adm_moodle`, fullname: 'Admin Moodle', email: '' },
      null,
      'unificar_webapp_contas',
    );
    expect(v).toMatchObject({
      ok: false,
      recusa: { contaId: idAdmSemSenha, motivo: 'conta_administradora' },
    });
    const [semVinculo] = await db.select().from(users).where(eq(users.id, idAdmSemSenha));
    expect(semVinculo!.moodleUserId).toBeNull();
  });

  it('o primeiro login pelo Moodle cria a conta com esse usuário (INSERT só nas colunas permitidas)', async () => {
    const r = await provisionarDoMoodle(
      restrito.deps.banco.db,
      { id: 990_001, username: `${P}moodle`, fullname: 'Pessoa Moodle', email: `${P}moodle@x.invalid` },
      null,
      'unificar_webapp_contas',
    );
    expect(r).toMatchObject({ ok: true, criado: true });
    if (r.ok)
      expect([r.usuario.isAdmin, r.usuario.authSource, r.usuario.moodleUserId]).toEqual([
        false,
        'moodle',
        990_001,
      ]);
  });

  it('permissão negada não é "tabela ausente": sem SELECT em doc_documents, o layout NÃO é apagado', async () => {
    const db = raiz.deps.banco.db;
    const [tem] = (await db.execute(
      sql`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ${BANCO} AND table_name = 'doc_documents'`,
    )) as unknown as [{ n: number }[]];
    if (Number(tem[0]!.n) === 0) return; // instalação sem o módulo Documentos
    await aplicarLista(['doc_documents']);
    try {
      await limparTentativas(raiz.deps);
      const { sessao } = await entrar(restrito.app, `${P}admin`, 'Senha@Forte1');
      const [r] = await db.insert(intraLayouts).values({ name: `${P}protegido` });
      const del = await restrito.app.inject({
        method: 'DELETE',
        url: `${API}/layouts/${r.insertId}`,
        ...comSessao(sessao!),
      });
      expect(del.statusCode).toBe(500);
      const [l] = await db.select().from(intraLayouts).where(eq(intraLayouts.id, r.insertId));
      expect(l?.name).toBe(`${P}protegido`);
    } finally {
      await aplicarLista();
    }
  });
});
