/**
 * O usuário do MariaDB do Node em produção (deploy/vps/mariadb/
 * webapp-privilegios.txt): a lista cobre o schema Drizzle, e com SÓ esses
 * privilégios a API funciona — e não enxerga mais nada.
 *
 * Documentos (parte 1, porte-documentos.md §16): as colunas da lista foram
 * levantadas pelo próprio MariaDB; aqui o fluxo inteiro de um documento roda
 * com esses GRANT, e o que ficou de fora (a exclusão física dos documentos,
 * reescrever a linha do tempo, trocar a unidade ou o tipo de um documento,
 * ler o IP de quem deu ciência) é recusado.
 *
 * Serviços do núcleo (etapa 1 da migração total, porte-nucleo.md §14): com
 * esses GRANT, notificar() grava, o sino traduz o link, a tela de auditoria
 * lê e revela o IP (auditando), a tarefa fila-email entrega pelo SMTP de
 * teste e a limpeza apaga os nove alvos; o registro de execução e as marcas
 * da limpeza passam pela visão unificar_webapp_configuracoes. O que ficou de
 * fora (ler os detalhes da auditoria, gravar outra chave de settings,
 * reescrever destinatário ou corpo de uma mensagem da fila) é recusado.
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
import { existsSync, readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
import mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  docDocumentAcknowledgments,
  docDocumentHistory,
  docDocumentVersions,
  docDocuments,
  docSectors,
  docUserSectors,
  intraLayouts,
  manEquipment,
  manParts,
  notifications,
  schema,
  users,
} from '@unificar/db';
import { Documentos, MENSAGENS_SENHA, Nucleo } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { enfileirar } from '../../src/nucleo/email/fila';
import { provisionarDoMoodle } from '../../src/nucleo/moodle';
import { notificar } from '../../src/nucleo/notificacoes';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { executarTarefa } from '../../src/nucleo/tarefas/executor';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { limparDocumentos, raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';
import { PNG_1PX, limparManutencao, pastasDeTeste } from '../apoio/manutencao';
import { definirSettings } from '../apoio/nucleo';
import { SmtpFalso } from '../apoio/smtpFalso';

const LISTA = new URL('../../../../../deploy/vps/mariadb/webapp-privilegios.txt', import.meta.url);
const VISOES = new URL('../../../../../deploy/vps/mariadb/webapp-visoes.sql', import.meta.url);
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const P = 'tusrdb_';

interface Linha {
  tabela: string;
  privilegios: string;
  origem: 'drizzle' | 'sql-opcional' | 'visao';
}

/** Os CREATE VIEW de webapp-visoes.sql, sem os comentários, um por item (como o provisionar.sh os aplica). */
function sqlDasVisoes(): string[] {
  return readFileSync(VISOES, 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((c) => c.trim())
    .filter((c) => c !== '');
}

/** As visões que webapp-visoes.sql cria (a coluna "visao" da lista tem de bater). */
const VISOES_CRIADAS = sqlDasVisoes().map((c) => /VIEW `([a-z_]+)`/.exec(c)![1]!);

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

const tabelasDoSchema = Object.values(schema as Record<string, unknown>).filter(
  (v): v is MySqlTable => typeof v === 'object' && v !== null && Symbol.for('drizzle:IsDrizzleTable') in v,
);
const tabelasDrizzle = tabelasDoSchema.map((t) => getTableConfig(t).name).sort();
const colunasDoSchema = new Map(
  tabelasDoSchema.map((t) => {
    const c = getTableConfig(t);
    return [c.name, new Set(c.columns.map((col) => col.name))] as const;
  }),
);

/** "SELECT(a,b),INSERT,DELETE" → { SELECT: ['a','b'], INSERT: 'tabela', DELETE: 'tabela' }. */
function porOperacao(texto: string): Record<string, string[] | 'tabela'> {
  const r: Record<string, string[] | 'tabela'> = {};
  for (const m of texto.matchAll(/([A-Z]+)(?:\(([a-z0-9_,]+)\))?(?:,|$)/g)) {
    r[m[1]!] = m[2] ? m[2].split(',') : 'tabela';
  }
  return r;
}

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

  it('toda visão da lista é criada por webapp-visoes.sql, e vice-versa', () => {
    expect(
      lista
        .filter((l) => l.origem === 'visao')
        .map((l) => l.tabela)
        .sort(),
    ).toEqual([...VISOES_CRIADAS].sort());
    expect(VISOES_CRIADAS).toEqual([
      'unificar_webapp_contas',
      'unificar_webapp_configuracoes',
      'unificar_webapp_auditoria_vencida',
      'unificar_webapp_fila_vencida',
      'unificar_webapp_historico_doc_vencido',
    ]);
  });

  it('núcleo: settings só por leitura direta, a auditoria sem os detalhes, a fila sem reescrever a mensagem', () => {
    const daLista = new Map(lista.map((l) => [l.tabela, porOperacao(l.privilegios)]));
    expect(daLista.get('settings')).toEqual({ SELECT: 'tabela' });
    expect(daLista.get('unificar_webapp_configuracoes')).toEqual({
      INSERT: ['setting_key', 'setting_value'],
      UPDATE: ['setting_key', 'setting_value'],
    });
    const auditoria = daLista.get('audit_log')!;
    expect(auditoria.SELECT).not.toContain('details');
    expect(auditoria.UPDATE).toBeUndefined();
    // seg1-06: nada de DELETE direto na trilha, e o INSERT sem id nem created_at
    expect(auditoria.DELETE).toBeUndefined();
    expect(auditoria.INSERT).toEqual([
      'user_id',
      'module',
      'action',
      'entity',
      'entity_id',
      'details',
      'ip_address',
    ]);
    const fila = daLista.get('mail_queue')!;
    for (const c of ['to_email', 'to_name', 'subject', 'body_html', 'module', 'ref_type', 'ref_id', 'is_test', 'created_at'])
      expect(fila.UPDATE, `mail_queue UPDATE(${c})`).not.toContain(c); // prettier-ignore
    expect(fila.SELECT).not.toContain('to_name');
    expect(fila.DELETE).toBeUndefined();
    // a limpeza apaga a auditoria e a fila só pelas visões com o piso do alvo
    for (const v of ['unificar_webapp_auditoria_vencida', 'unificar_webapp_fila_vencida', 'unificar_webapp_historico_doc_vencido'])
      expect(daLista.get(v), v).toEqual({ SELECT: 'tabela', DELETE: 'tabela' }); // prettier-ignore
    for (const t of ['mail_tests', 'password_resets'])
      expect(daLista.get(t), t).toEqual({ SELECT: ['created_at'], DELETE: 'tabela' });
    // fid2-02: o histórico de documentos também só sai pela visão (piso de 365 dias)
    expect(daLista.get('doc_document_history')!.DELETE).toBeUndefined();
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

  it('toda coluna citada existe na tabela do schema Drizzle (um erro de digitação derrubaria o GRANT no VPS)', () => {
    for (const l of lista) {
      if (l.origem !== 'drizzle' || l.privilegios === '-') continue;
      for (const [op, cols] of Object.entries(porOperacao(l.privilegios))) {
        if (cols === 'tabela') continue;
        for (const c of cols)
          expect(colunasDoSchema.get(l.tabela)?.has(c), `${l.tabela} ${op}(${c})`).toBe(true);
        expect(new Set(cols).size, `${l.tabela} ${op}: coluna repetida`).toBe(cols.length);
      }
    }
  });

  it('Documentos: só por coluna, sem exclusão física onde ela é lógica, sem reescrever a história', () => {
    const daLista = new Map(lista.map((l) => [l.tabela, porOperacao(l.privilegios)]));
    const docs = ['doc_documents', 'doc_document_versions', 'doc_document_history', 'doc_document_acknowledgments',
      'doc_document_categories', 'doc_sectors', 'doc_user_sectors', 'doc_hospitals', 'doc_indicators', 'notifications']; // prettier-ignore
    for (const t of docs)
      for (const [op, cols] of Object.entries(daLista.get(t) ?? {}))
        if (op !== 'DELETE') expect(cols, `${t} ${op} por coluna`).not.toBe('tabela');
    for (const t of ['doc_documents', 'doc_document_versions', 'doc_document_history', 'doc_document_acknowledgments', 'doc_sectors'])
      expect(daLista.get(t)?.DELETE, `${t} sem DELETE`).toBeUndefined(); // prettier-ignore
    for (const t of ['doc_document_history', 'doc_document_acknowledgments'])
      expect(daLista.get(t)?.UPDATE, `${t} sem UPDATE`).toBeUndefined();
    const updDoc = daLista.get('doc_documents')!.UPDATE as string[];
    for (const c of ['id', 'hospital_id', 'is_controlled', 'created_by', 'created_at'])
      expect(updDoc).not.toContain(c);
    expect(daLista.get('doc_document_acknowledgments')!.SELECT).not.toContain('ip_address');
    // Notificações: o UPDATE só alcança read_at, mas a linha não é imutável —
    // o DELETE (remoção por pessoa da tela de Documentos, e a limpeza) mais o
    // INSERT com id trocam uma notificação por outra (seg1-06; esse mesmo SQL
    // já notifica qualquer pessoa, então a troca não dá alcance novo).
    expect(daLista.get('notifications')).toEqual({
      SELECT: ['id', 'user_id', 'module', 'type', 'title', 'message', 'link', 'read_at', 'created_at'],
      INSERT: ['id', 'user_id', 'module', 'type', 'title', 'message', 'link', 'read_at', 'created_at'],
      UPDATE: ['read_at'],
      DELETE: 'tabela',
    });
    expect(daLista.get('doc_indicators')).toEqual({ SELECT: ['sector_id', 'deleted_at'] });
  });
});

describe.skipIf(Boolean(process.env.DB_HOST))('a API com SÓ os privilégios da lista', () => {
  const usuarioBanco = `tw_${randomBytes(4).toString('hex')}`;
  const senhaBanco = randomBytes(16).toString('hex');
  let raiz: AmbienteTeste;
  let restrito: AmbienteTeste;
  let conexao: mysql.Connection;
  let pastas: RaizDeTeste;
  let pastasMan: ReturnType<typeof pastasDeTeste>;

  /** Os GRANT da lista, como o provisionar.sh monta (opcional ausente = pulado). */
  async function aplicarLista(sem: string[] = []): Promise<void> {
    const db = raiz.deps.banco.db;
    const [existentes] = (await db.execute(
      sql`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ${BANCO}`,
    )) as unknown as [{ t: string }[]];
    const nomes = new Set(existentes.map((e) => e.t));
    // as visões antes dos GRANT, como o webapp_sql_privilegios (pdf2-04)
    for (const comando of sqlDasVisoes()) await db.execute(sql.raw(comando));
    for (const v of VISOES_CRIADAS) nomes.add(v);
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
    pastas = raizDeTeste();
    // A raiz privada das fotos da OS (STORAGE_DIR), como no VPS: a foto
    // gravada pela API passa pelo UPDATE de photo_path com esse usuário.
    pastasMan = pastasDeTeste();
    restrito = await montarAmbiente({
      extra: {
        DB_USER: usuarioBanco,
        DB_PASSWORD: senhaBanco,
        DB_CONTAS_PELA_VISAO: '1',
        DB_CONFIGURACOES_PELA_VISAO: '1',
        LIMPEZA_EXIGE_BACKUP: '0',
        UPLOADS_DIR: pastas.uploads,
        STORAGE_DIR: pastasMan.storage,
      },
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
    pastas?.apagar();
    pastasMan?.apagar();
    if (raiz) {
      await limparDocumentos(raiz.deps.banco.db, P);
      await raiz.deps.banco.db.execute(sql`DELETE FROM intra_layouts WHERE name LIKE ${`${P}%`}`);
      await limparFixtures(raiz.deps.banco.db, P);
      await raiz.deps.banco.db.execute(sql.raw(`DROP USER IF EXISTS '${usuarioBanco}'@'localhost'`));
      await raiz.encerrar();
    }
  });

  /**
   * Põe prazos da limpeza em settings só durante `corpo` (null = sem a chave) e devolve os que
   * havia: as visões da limpeza leem o prazo gravado (vc-seg-03).
   */
  async function comPrazos<T>(prazos: Record<string, string | null>, corpo: () => Promise<T>): Promise<T> {
    const db = raiz.deps.banco.db;
    const chaves = Object.keys(prazos);
    const [antes] = (await db.execute(
      sql`SELECT setting_key AS k, setting_value AS v FROM settings WHERE setting_key IN (${sql.join(
        chaves.map((c) => sql`${c}`),
        sql`, `,
      )})`,
    )) as unknown as [{ k: string; v: string | null }[]];
    const gravar = async (valores: Record<string, string | null>) => {
      for (const [k, v] of Object.entries(valores)) {
        await db.execute(sql`DELETE FROM settings WHERE setting_key = ${k}`);
        if (v !== null)
          await db.execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})`);
      }
    };
    try {
      await gravar(prazos);
      return await corpo();
    } finally {
      await gravar(Object.fromEntries(chaves.map((k) => [k, antes.find((a) => a.k === k)?.v ?? null])));
    }
  }

  it('fora da lista, o banco recusa: outro módulo, detalhes da auditoria, conteúdo dos documentos, DDL', async () => {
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
    await expect(conexao.query('SELECT details FROM audit_log LIMIT 1')).rejects.toMatchObject({
      code: 'ER_COLUMNACCESS_DENIED_ERROR',
    });
    await expect(conexao.query("UPDATE audit_log SET action = 'x' WHERE id = 0")).rejects.toMatchObject({
      code: 'ER_TABLEACCESS_DENIED_ERROR',
    });
    // seg1-06: a trilha recente não se apaga, nem se forja uma linha com outra data
    for (const [comando, codigo] of [
      ['DELETE FROM audit_log WHERE created_at > NOW() - INTERVAL 1 DAY', 'ER_TABLEACCESS_DENIED_ERROR'],
      ['DELETE FROM mail_queue WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
      [
        "INSERT INTO audit_log (module, action, created_at) VALUES ('core', 'x', '2025-01-01 03:00:00')",
        'ER_COLUMNACCESS_DENIED_ERROR',
      ],
      ["INSERT INTO audit_log (id, module, action) VALUES (1, 'core', 'x')", 'ER_COLUMNACCESS_DENIED_ERROR'],
      ['INSERT INTO unificar_webapp_auditoria_vencida (id) VALUES (1)', 'ER_TABLEACCESS_DENIED_ERROR'],
      [
        "UPDATE unificar_webapp_fila_vencida SET status = 'pending' WHERE id = 0",
        'ER_TABLEACCESS_DENIED_ERROR',
      ],
    ] as const) {
      await expect(conexao.query(comando), comando).rejects.toMatchObject({ code: codigo });
    }
    // settings: nem direto, nem pela visão com outra chave (CHECK OPTION)
    await expect(
      conexao.query("UPDATE settings SET setting_value = 'x' WHERE setting_key = 'mail.host'"),
    ).rejects.toMatchObject({ code: 'ER_TABLEACCESS_DENIED_ERROR' });
    await expect(
      conexao.query("INSERT INTO settings (setting_key, setting_value) VALUES ('mail.host', 'x')"),
    ).rejects.toMatchObject({ code: 'ER_TABLEACCESS_DENIED_ERROR' });
    for (const chave of ['mail.host', 'security.session_epoch', 'cron.executor', 'brand.logo']) {
      await expect(
        conexao.query(
          'INSERT INTO unificar_webapp_configuracoes (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
          [chave, 'x'],
        ),
        chave,
      ).rejects.toMatchObject({ code: 'ER_VIEW_CHECK_FAILED' });
    }
    // uma chave da visão também não vira outra (renomear para fora dela)
    await conexao.query(
      "INSERT INTO unificar_webapp_configuracoes (setting_key, setting_value) VALUES ('tarefas.sonda-tusrdb', '1')",
    );
    try {
      await expect(
        conexao.query(
          "UPDATE unificar_webapp_configuracoes SET setting_key = 'mail.host' WHERE setting_key = 'tarefas.sonda-tusrdb'",
        ),
      ).rejects.toMatchObject({ code: 'ER_VIEW_CHECK_FAILED' });
    } finally {
      await raiz.deps.banco.db.execute(sql`DELETE FROM settings WHERE setting_key = 'tarefas.sonda-tusrdb'`);
    }
    // a fila: a mensagem enfileirada não é reescrita; o nome do destinatário não é lido
    for (const [comando, codigo] of [
      ["UPDATE mail_queue SET to_email = 'x@example.com' WHERE id = 0", 'ER_COLUMNACCESS_DENIED_ERROR'],
      ["UPDATE mail_queue SET body_html = 'x' WHERE id = 0", 'ER_COLUMNACCESS_DENIED_ERROR'],
      ['SELECT to_name FROM mail_queue LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
      ['SELECT transcript FROM mail_tests LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
      ['SELECT token_hash FROM password_resets LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
      ['DELETE FROM doc_document_history WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
    ] as const) {
      await expect(conexao.query(comando), comando).rejects.toMatchObject({ code: codigo });
    }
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
      // Documentos: o que a parte 1 não faz, o banco recusa.
      for (const [comando, codigo] of [
        ['SELECT ip_address FROM doc_document_acknowledgments LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
        ["UPDATE notifications SET link = 'x' WHERE id = 0", 'ER_COLUMNACCESS_DENIED_ERROR'],
        ["UPDATE notifications SET title = 'x' WHERE id = 0", 'ER_COLUMNACCESS_DENIED_ERROR'],
        ['SELECT name, formula FROM doc_indicators LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
        ['SELECT cnpj FROM doc_hospitals LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
        ['DELETE FROM doc_documents WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
        ['DELETE FROM doc_document_versions WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
        ['DELETE FROM doc_document_history WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
        ["UPDATE doc_document_history SET summary = 'x' WHERE id = 0", 'ER_TABLEACCESS_DENIED_ERROR'],
        ['UPDATE doc_document_acknowledgments SET cycle = 1 WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
        ['DELETE FROM doc_sectors WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
        ['UPDATE doc_documents SET hospital_id = 2 WHERE id = 0', 'ER_COLUMNACCESS_DENIED_ERROR'],
        ['UPDATE doc_documents SET is_controlled = 0 WHERE id = 0', 'ER_COLUMNACCESS_DENIED_ERROR'],
        ['UPDATE doc_documents SET created_by = NULL WHERE id = 0', 'ER_COLUMNACCESS_DENIED_ERROR'],
        ['UPDATE doc_sectors SET hospital_id = 2 WHERE id = 0', 'ER_COLUMNACCESS_DENIED_ERROR'],
      ] as const) {
        await expect(conexao.query(comando), comando).rejects.toMatchObject({ code: codigo });
      }
      const [n] = await conexao.query('SELECT COUNT(*) AS n FROM doc_documents WHERE layout_id = 0');
      expect(n).toEqual([{ n: 0 }]);
    }
  });

  it('seg1-06: pelas visões da limpeza só se apaga o que passou do piso (auditoria 90 dias; fila enviada/falhada 7 dias)', async () => {
    // Os prazos no piso (o mínimo que a tela aceita): o pior caso para a trilha recente.
    await comPrazos({ 'cleanup.audit_days': '90', 'cleanup.mail_queue_days': '7' }, async () => {
      const db = raiz.deps.banco.db;
      const idDe = (r: unknown) => Number((r as [{ insertId: number }])[0].insertId);
      const recente = idDe(
        await db.execute(
          sql`INSERT INTO audit_log (module, action) VALUES ('core', ${`${P}seg106-recente`})`,
        ),
      );
      const velha = idDe(
        await db.execute(
          sql`INSERT INTO audit_log (module, action, created_at) VALUES ('core', ${`${P}seg106-velha`}, NOW() - INTERVAL 100 DAY)`,
        ),
      );
      const fila = async (status: string, dias: number) =>
        idDe(
          await db.execute(
            sql`INSERT INTO mail_queue (to_email, subject, body_html, module, status, created_at)
              VALUES (${`${P}seg106@example.com`}, 'Fictício', '<p>Fictício</p>', 'core', ${status}, NOW() - INTERVAL ${dias} DAY)`,
          ),
        );
      const pendenteVelha = await fila('pending', 30);
      const enviadaRecente = await fila('sent', 3);
      const enviadaVelha = await fila('sent', 30);
      const falhadaVelha = await fila('failed', 30);
      try {
        // o "DELETE recente" do revisor: pela tabela é recusado (teste acima); pela visão, não alcança
        const [a] = (await conexao.query(
          `DELETE FROM unificar_webapp_auditoria_vencida WHERE id IN (${recente}, ${velha})`,
        )) as unknown as [{ affectedRows: number }];
        expect(a.affectedRows).toBe(1);
        const [q] = (await conexao.query(
          `DELETE FROM unificar_webapp_fila_vencida WHERE id IN (${pendenteVelha}, ${enviadaRecente}, ${enviadaVelha}, ${falhadaVelha}) LIMIT 2000`,
        )) as unknown as [{ affectedRows: number }];
        expect(q.affectedRows).toBe(2);
        const [sobra] = (await db.execute(sql`SELECT
          (SELECT GROUP_CONCAT(id ORDER BY id) FROM audit_log WHERE id IN (${recente}, ${velha})) AS a,
          (SELECT GROUP_CONCAT(id ORDER BY id) FROM mail_queue WHERE to_email = ${`${P}seg106@example.com`}) AS q`)) as unknown as [
          { a: string; q: string }[],
        ];
        expect(sobra[0]).toEqual({ a: String(recente), q: `${pendenteVelha},${enviadaRecente}` });
        // e a mensagem pendente não é trocada por outra com o mesmo id
        await expect(
          conexao.query(`DELETE FROM mail_queue WHERE id = ${pendenteVelha}`),
        ).rejects.toMatchObject({ code: 'ER_TABLEACCESS_DENIED_ERROR' });
      } finally {
        await db.execute(sql`DELETE FROM audit_log WHERE action LIKE ${`${P}seg106-%`}`);
        await db.execute(sql`DELETE FROM mail_queue WHERE to_email = ${`${P}seg106@example.com`}`);
      }
    });
  });

  it('fid2-02: com prazo posto na tela, a limpeza apaga o histórico de documentos vencido pela visão (o recente fica)', async () => {
    const db = raiz.deps.banco.db;
    const chaves = ['cron.executor', 'cleanup.enabled', 'cleanup.doc_history_days', Nucleo.chaveExecucao('limpeza'), 'cleanup.last_run_at', 'cleanup.last_run_count']; // prettier-ignore
    const [antes] = (await db.execute(
      sql`SELECT setting_key AS k, setting_value AS v FROM settings WHERE setting_key IN (${sql.join(
        chaves.map((c) => sql`${c}`),
        sql`, `,
      )})`,
    )) as unknown as [{ k: string; v: string | null }[]];
    const [d] = await db.insert(schema.docDocuments).values({
      hospitalId: 1,
      title: `${P}fid202 histórico`,
      category: 'POPs',
      status: 'approved',
      source: 'upload',
    });
    const doc = d.insertId;
    const evento = async (dias: number) => {
      const r = await db.execute(
        sql`INSERT INTO doc_document_history (document_id, event, summary, created_at)
            VALUES (${doc}, 'updated', 'Fictício', NOW() - INTERVAL ${dias} DAY)`,
      );
      return Number((r as unknown as [{ insertId: number }])[0].insertId);
    };
    const velho = await evento(500);
    const entre = await evento(380);
    const recente = await evento(10);
    try {
      // o "DELETE recente" pela visão não alcança o que está dentro do piso de 365 dias
      const [r] = (await conexao.query(
        `DELETE FROM unificar_webapp_historico_doc_vencido WHERE id = ${recente}`,
      )) as unknown as [{ affectedRows: number }];
      expect(r.affectedRows).toBe(0);
      await expect(
        conexao.query(`DELETE FROM doc_document_history WHERE id = ${recente}`),
      ).rejects.toMatchObject({
        code: 'ER_TABLEACCESS_DENIED_ERROR',
      });
      // o prazo que a tela de Limpeza grava (Cleanup::save): 400 dias
      await definirSettings(db, {
        'cron.executor': 'node',
        'cleanup.enabled': '1',
        'cleanup.doc_history_days': '400',
      });
      const linhas: string[] = [];
      const codigo = await executarTarefa('limpeza', {
        banco: restrito.deps.banco,
        config: restrito.deps.config,
        modulos: MODULOS,
        saida: (l) => linhas.push(l),
      });
      expect(codigo, linhas.join('\n')).toBe(Nucleo.SAIDA_TAREFA.ok);
      const [sobra] = (await db.execute(
        sql`SELECT GROUP_CONCAT(id ORDER BY id) AS ids FROM doc_document_history WHERE document_id = ${doc}`,
      )) as unknown as [{ ids: string }[]];
      expect(sobra[0]!.ids).toBe(`${entre},${recente}`);
      const [reg] = (await db.execute(
        sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('limpeza')}`,
      )) as unknown as [{ v: string }[]];
      const registro = Nucleo.RegistroExecucao.parse(JSON.parse(reg[0]!.v));
      expect(registro.contagens).toMatchObject({ comErro: [] });
      expect(velho).toBeGreaterThan(0);
    } finally {
      await db.execute(
        sql`DELETE FROM settings WHERE setting_key IN (${sql.join(
          chaves.map((c) => sql`${c}`),
          sql`, `,
        )})`,
      );
      for (const { k, v } of antes)
        await db.execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})`);
      await db.execute(sql`DELETE FROM doc_documents WHERE id = ${doc}`);
      await db.execute(
        sql`DELETE FROM audit_log WHERE action = 'cleanup.run' AND created_at > NOW() - INTERVAL 1 HOUR`,
      );
    }
  });

  it('seg2-02: nem a pendente antiga é trocada por outra com o mesmo id e a mesma data (UPDATE status → DELETE pela visão → INSERT)', async () => {
    // O prazo da fila no piso (7 dias): o pior caso.
    await comPrazos({ 'cleanup.mail_queue_days': '7' }, async () => {
      const db = raiz.deps.banco.db;
      const destino = `${P}seg202@example.com`;
      const r = await db.execute(
        sql`INSERT INTO mail_queue (to_email, subject, body_html, module, status, created_at)
          VALUES (${destino}, 'Fictício', '<p>Corpo original fictício</p>', 'core', 'pending', NOW() - INTERVAL 8 DAY)`,
      );
      const id = Number((r as unknown as [{ insertId: number }])[0].insertId);
      try {
        const [criada] = (await db.execute(
          sql`SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS em FROM mail_queue WHERE id = ${id}`,
        )) as unknown as [{ em: string }[]];
        // O que o UPDATE por coluna deixa: levar a pendente a 'failed', e a visão a apaga (passou de 7 dias).
        const [u] = (await conexao.query(
          `UPDATE mail_queue SET status = 'failed' WHERE id = ${id}`,
        )) as unknown as [{ affectedRows: number }];
        expect(u.affectedRows).toBe(1);
        const [d] = (await conexao.query(
          `DELETE FROM unificar_webapp_fila_vencida WHERE id = ${id}`,
        )) as unknown as [{ affectedRows: number }];
        expect(d.affectedRows).toBe(1);
        // A volta com o mesmo id ou com a data antiga é recusada pelo banco: sem INSERT em id nem em created_at.
        for (const comando of [
          `INSERT INTO mail_queue (id, to_email, subject, body_html, module, status) VALUES (${id}, '${P}outro@example.com', 'x', '<p>trocado</p>', 'core', 'pending')`,
          `INSERT INTO mail_queue (to_email, subject, body_html, module, created_at) VALUES ('${P}outro@example.com', 'x', '<p>trocado</p>', 'core', '${criada[0]!.em}')`,
        ]) {
          await expect(conexao.query(comando), comando).rejects.toMatchObject({
            code: 'ER_COLUMNACCESS_DENIED_ERROR',
          });
        }
        // O enfileirar do Node (colunas do MailQueue::enqueue) continua gravando: outro id, a hora de agora.
        const novo = await enfileirar(restrito.deps.banco.db, {
          para: `${P}outro@example.com`,
          assunto: 'Fictício',
          html: '<p>Fictício</p>',
          modulo: 'core',
        });
        expect(novo).toBeGreaterThan(id);
        const [linha] = (await db.execute(
          sql`SELECT status, attempts, is_test, created_at > NOW() - INTERVAL 1 MINUTE AS agora FROM mail_queue WHERE id = ${novo}`,
        )) as unknown as [{ status: string; attempts: number; is_test: number; agora: number }[]];
        expect(linha[0]).toEqual({ status: 'pending', attempts: 0, is_test: 0, agora: 1 });
      } finally {
        await db.execute(
          sql`DELETE FROM mail_queue WHERE to_email IN (${destino}, ${`${P}outro@example.com`})`,
        );
      }
    });
  });

  it('vc-seg-03: as visões da limpeza seguem o prazo GRAVADO (padrão do alvo, 0 = nunca, o piso), não um piso fixo', async () => {
    const db = raiz.deps.banco.db;
    const idDe = (r: unknown) => Number((r as [{ insertId: number }])[0].insertId);
    const [d] = await db.insert(schema.docDocuments).values({
      hospitalId: 1,
      title: `${P}vcseg03 histórico`,
      category: 'POPs',
      status: 'approved',
      source: 'upload',
    });
    const doc = d.insertId;
    // Linhas com 10, 200, 366, 380, 420 e 500 dias (+1 h, longe da borda do dia).
    const idades = [10, 200, 366, 380, 420, 500];
    const historico = new Map<number, number>();
    const auditoria = new Map<number, number>();
    for (const dias of idades) {
      historico.set(
        dias,
        idDe(
          await db.execute(
            sql`INSERT INTO doc_document_history (document_id, event, summary, created_at)
                VALUES (${doc}, 'updated', 'Fictício', NOW() - INTERVAL ${dias} DAY - INTERVAL 1 HOUR)`,
          ),
        ),
      );
      auditoria.set(
        dias,
        idDe(
          await db.execute(
            sql`INSERT INTO audit_log (module, action, created_at)
                VALUES ('core', ${`${P}vcseg03-${dias}`}, NOW() - INTERVAL ${dias} DAY - INTERVAL 1 HOUR)`,
          ),
        ),
      );
    }
    /** As idades que a visão enxerga (pelo usuário do Node). */
    const enxerga = async (visao: string, ids: Map<number, number>) => {
      const [linhas] = (await conexao.query(
        `SELECT id FROM \`${visao}\` WHERE id IN (${[...ids.values()].join(',')})`,
      )) as unknown as [{ id: number }[]];
      const vistos = new Set(linhas.map((l) => Number(l.id)));
      return idades.filter((dias) => vistos.has(ids.get(dias)!));
    };
    /** O que o prazo do Node (Nucleo.prazoDoAlvo, o Cleanup::dias do PHP) apagaria. */
    const doPrazo = (alvo: Nucleo.NomeAlvoLimpeza, cru: string | null) => {
      const dias = Nucleo.prazoDoAlvo(alvo, cru ?? undefined);
      return dias <= 0 ? [] : idades.filter((i) => i >= dias); // cada linha tem dias + 1 h
    };
    try {
      // O achado: sem a chave (padrão "nunca"), o histórico de Documentos não se apaga pela visão.
      await comPrazos({ 'cleanup.doc_history_days': null, 'cleanup.audit_days': null }, async () => {
        expect(await enxerga('unificar_webapp_historico_doc_vencido', historico)).toEqual([]);
        const [r] = (await conexao.query(
          `DELETE FROM unificar_webapp_historico_doc_vencido WHERE created_at < NOW() - INTERVAL 400 DAY`,
        )) as unknown as [{ affectedRows: number }];
        expect(r.affectedRows).toBe(0);
        // a auditoria sem a chave: o padrão de 365 dias (não o piso de 90)
        expect(await enxerga('unificar_webapp_auditoria_vencida', auditoria)).toEqual([366, 380, 420, 500]);
      });
      // Cada valor canônico (o que a tela grava): a visão enxerga o mesmo que o prazo apagaria.
      for (const v of ['0', '1', '200', '365', '400', '450', '3650']) {
        await comPrazos({ 'cleanup.doc_history_days': v, 'cleanup.audit_days': v }, async () => {
          expect(await enxerga('unificar_webapp_historico_doc_vencido', historico), `doc ${v}`).toEqual(
            doPrazo('doc_history', v),
          );
          expect(await enxerga('unificar_webapp_auditoria_vencida', auditoria), `audit ${v}`).toEqual(
            doPrazo('audit', v),
          );
        });
      }
      // Fora do formato da tela: a visão nunca enxerga mais do que o prazo apagaria (fica vazia).
      for (const v of [' 400', '400abc', '1e3', '-5', 'abc', '']) {
        await comPrazos({ 'cleanup.doc_history_days': v }, async () => {
          const vistas = await enxerga('unificar_webapp_historico_doc_vencido', historico);
          expect(vistas, JSON.stringify(v)).toEqual([]);
          expect(doPrazo('doc_history', v).length, JSON.stringify(v)).toBeGreaterThanOrEqual(vistas.length);
        });
      }
    } finally {
      await db.execute(sql`DELETE FROM doc_documents WHERE id = ${doc}`);
      await db.execute(sql`DELETE FROM audit_log WHERE action LIKE ${`${P}vcseg03-%`}`);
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

  it('Documentos (parte 1) com esse usuário: configuração, envio, versão, fluxo, ciência, papel, CSV, notificações e remoção', async () => {
    const db = raiz.deps.banco.db;
    const M = Documentos.MENSAGENS_DOCUMENTOS;
    const DOC = `${API}/documentos`;
    const [m] = (await db.execute(
      sql`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ${BANCO} AND table_name = 'doc_documents'`,
    )) as unknown as [{ n: number }[]];
    if (Number(m[0]!.n) === 0) return; // instalação sem o módulo Documentos
    const [ativo] = (await db.execute(
      sql`SELECT active FROM modules WHERE slug = 'documentos'`,
    )) as unknown as [{ active: number }[]];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'documentos', true);
    try {
      const hash = await gerarHashSenha('Senha@Forte1');
      const adminId = await criarUsuario(db, { username: `${P}docadm`, hash, admin: true });
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${P}docadm`, 'Senha@Forte1')).sessao as Sessao;
      const pedir = async (
        method: 'GET' | 'POST' | 'PUT' | 'DELETE',
        url: string,
        corpo?: unknown,
        esperado = 200,
      ) => {
        const multi =
          corpo instanceof Object && 'payload' in (corpo as object) && 'headers' in (corpo as object);
        const r = await restrito.app.inject({
          method,
          url,
          ...comSessao(
            sessao,
            corpo === undefined
              ? {}
              : multi
                ? (corpo as { headers: Record<string, string> }).headers
                : { 'content-type': 'application/json' },
          ),
          ...(corpo === undefined
            ? {}
            : { payload: multi ? (corpo as { payload: Buffer }).payload : JSON.stringify(corpo) }),
        });
        expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
        return r;
      };

      // configuração: categoria, setor e usuários do setor
      const cat = (await pedir('POST', `${DOC}/configuracao/categorias`, { nome: `${P}Categoria`, icone: '', ordem: 1 })).json<{ id: number }>(); // prettier-ignore
      await pedir('PUT', `${DOC}/configuracao/categorias/${cat.id}`, {
        nome: `${P}Categoria Nova`,
        descricao: 'Fictícia',
        icone: '',
        ordem: 2,
        ativa: true,
      });
      const setor = (await pedir('POST', `${DOC}/configuracao/setores`, { nome: `${P}Setor`, codigo: 'TST', descricao: '' })).json<{ id: number }>(); // prettier-ignore
      await pedir('PUT', `${DOC}/configuracao/setores/${setor.id}`, {
        nome: `${P}Setor`,
        codigo: 'TS2',
        descricao: 'x',
        ativo: true,
      });
      const us = await pedir('PUT', `${DOC}/configuracao/setores/${setor.id}/usuarios`, {
        usuarioIds: [adminId],
      });
      expect(us.json()).toMatchObject({ incluidos: 1, removidos: 0 });
      await pedir('GET', `${DOC}/configuracao/setores`);
      await pedir('GET', `${DOC}/configuracao/setores/${setor.id}/usuarios`);
      await pedir('GET', `${DOC}/configuracao/categorias`);

      // envio de um controlado com arquivo, edição com arquivo novo (versão 2)
      const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
      const campos = {
        titulo: `${P}Contrato`,
        categoria: `${P}Categoria Nova`,
        validade: '2031-05-31',
        origem: 'upload',
        setorId: String(setor.id),
        status: 'approved',
      };
      const arquivo = (nome: string, bytes: Buffer, tipo: string) =>
        multipart(campos, { arquivo: { nome, tipo, bytes } });
      const criado = await pedir(
        'POST',
        `${DOC}/documentos`,
        arquivo('Contrato.pdf', PDF, 'application/pdf'),
      );
      const id = criado.json<{ id: number }>().id;
      const novo = Buffer.from('Texto ficticio da versao 2.\n');
      const editado = await pedir('PUT', `${DOC}/documentos/${id}`, {
        ...multipart(
          { ...campos, titulo: `${P}Contrato revisto`, notasVersao: 'Revisão' },
          { arquivo: { nome: 'Contrato v2.txt', tipo: 'text/plain', bytes: novo } },
        ),
      });
      expect(editado.json()).toMatchObject({ novaVersao: true, versaoAtual: 2 });
      const [v1] = await db
        .select({ id: docDocumentVersions.id })
        .from(docDocumentVersions)
        .where(eq(docDocumentVersions.documentId, id));
      expect((await pedir('GET', `${DOC}/documentos/${id}/arquivo`)).rawPayload.equals(novo)).toBe(true);
      expect((await pedir('GET', `${DOC}/documentos/${id}/versoes/${v1!.id}/arquivo`)).rawPayload.equals(PDF)).toBe(true); // prettier-ignore
      await pedir('GET', `${DOC}/documentos/${id}/formulario`);

      // fluxo, revisão e ciência
      for (const acao of [
        'enviar-para-revisao',
        'devolver',
        'enviar-para-revisao',
        'aprovar',
        'marcar-revisado',
      ])
        await pedir('POST', `${DOC}/documentos/${id}/${acao}`);
      expect((await pedir('POST', `${DOC}/documentos/${id}/ciencia`)).json()).toMatchObject({ mensagem: M.cienciaRegistrada }); // prettier-ignore
      const visto = await pedir('GET', `${DOC}/documentos/${id}`);
      expect(visto.body).not.toContain('127.0.0.1');

      // listas, CSV, setor em foco e situação
      expect((await pedir('GET', `${DOC}/controlados?busca=${P}`)).body).toContain(`${P}Contrato revisto`);
      await pedir('GET', `${DOC}/nao-controlados`);
      expect((await pedir('GET', `${DOC}/controlados/csv`)).body).toContain(`${P}Contrato revisto`);
      await pedir('PUT', `${DOC}/setor-em-foco`, { setorId: setor.id });
      await pedir('GET', `${DOC}/setor-em-foco`);
      await pedir('GET', `${DOC}/situacao`);

      // não controlado no editor, com o papel
      const [layout] = await db
        .select({ id: intraLayouts.id })
        .from(intraLayouts)
        .where(sql`${intraLayouts.active} = 1`)
        .limit(1);
      if (layout) {
        const ed = await pedir(
          'POST',
          `${DOC}/documentos`,
          multipart({
            titulo: `${P}Comunicado`,
            categoria: `${P}Categoria Nova`,
            controlado: '0',
            origem: 'editor',
            layoutId: String(layout.id),
            conteudoHtml: '<p>Comunicado fictício</p>',
          }),
        );
        const idEd = ed.json<{ id: number }>().id;
        expect((await pedir('GET', `${DOC}/documentos/${idEd}/papel/pagina?imprimir=1`)).body).toContain('Comunicado fictício'); // prettier-ignore
        await pedir('DELETE', `${DOC}/documentos/${idEd}`);
      }

      // notificações (quem cria é o cron do PHP: aqui, o root)
      await db.insert(notifications).values({
        userId: adminId,
        module: 'documentos',
        type: 'document_expiring',
        title: `${P}Vence em breve`,
        message: 'm',
        link: 'index.php?m=documentos',
      });
      const lista = (await pedir('GET', `${DOC}/notificacoes`)).json<Documentos.ListaNotificacoesResposta>();
      expect(lista.itens.map((i) => i.titulo)).toContain(`${P}Vence em breve`);
      expect((await pedir('GET', `${DOC}/notificacoes/contagem`)).json()).toEqual({ naoLidas: 1 });
      await pedir('POST', `${DOC}/notificacoes/${lista.itens[0]!.id}/lida`);
      await pedir('POST', `${DOC}/notificacoes/marcar-todas-lidas`);
      await pedir('DELETE', `${DOC}/notificacoes/${lista.itens[0]!.id}`);
      expect(await db.select().from(notifications).where(eq(notifications.userId, adminId))).toEqual([]);

      // remoção: lógica para o documento e o setor, física para a categoria
      await pedir('DELETE', `${DOC}/documentos/${id}`);
      await pedir('DELETE', `${DOC}/configuracao/setores/${setor.id}`);
      await pedir('DELETE', `${DOC}/configuracao/categorias/${cat.id}`);

      const [d] = await db.select().from(docDocuments).where(eq(docDocuments.id, id));
      expect(d).toMatchObject({ title: `${P}Contrato revisto`, currentVersion: 2, status: 'approved' });
      expect(d!.deletedAt).not.toBeNull();
      expect(await db.select().from(docDocumentAcknowledgments).where(eq(docDocumentAcknowledgments.documentId, id))).toHaveLength(1); // prettier-ignore
      expect((await db.select().from(docDocumentHistory).where(eq(docDocumentHistory.documentId, id))).length).toBeGreaterThan(5); // prettier-ignore
      const [s] = await db.select().from(docSectors).where(eq(docSectors.id, setor.id));
      expect(s!.deletedAt).not.toBeNull();
      expect(await db.select().from(docUserSectors).where(eq(docUserSectors.sectorId, setor.id))).toEqual([]);
      expect(await readdir(join(pastas.uploads, 'documentos', 'hospital_1'))).toHaveLength(2);
    } finally {
      if (estavaAtivo !== true) await definirModuloAtivo(db, 'documentos', estavaAtivo ?? false);
    }
  });

  it('núcleo (etapa 1) com esse usuário: notificar, sino, auditoria, fila-email, limpeza e o registro pela visão', async () => {
    const db = raiz.deps.banco.db;
    const restritoDb = restrito.deps.banco.db;
    const hash = await gerarHashSenha('Senha@Forte1');
    const admId = await criarUsuario(db, { username: `${P}nucadm`, hash, admin: true });
    const chavesDoTeste = [
      'cron.executor',
      'cleanup.enabled',
      'cleanup.last_run_at',
      'cleanup.last_run_count',
      Nucleo.chaveExecucao('fila-email'),
      Nucleo.chaveExecucao('limpeza'),
    ];
    const settingsAntes = (await db.execute(
      sql`SELECT setting_key AS k, setting_value AS v FROM settings
           WHERE setting_key IN (${sql.join(
             chavesDoTeste.map((c) => sql`${c}`),
             sql`, `,
           )}) OR setting_key LIKE 'mail.%'`,
    )) as unknown as [{ k: string; v: string | null }[]];
    const smtp = await SmtpFalso.iniciar();
    try {
      // notificar() grava com esse usuário; o sino traduz o link antigo
      expect(
        await notificar(restritoDb, {
          destinatarios: [admId],
          modulo: 'documentos',
          tipo: 'document_expiring',
          titulo: `${P}Vence em breve`,
          mensagem: 'Fictícia',
          link: 'index.php?m=documentos&url=documents%2Fview&id=4242',
        }),
      ).toBe(1);
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${P}nucadm`, 'Senha@Forte1')).sessao as Sessao;
      const pedir = async (method: 'GET' | 'POST', url: string) => {
        const r = await restrito.app.inject({ method, url: `${API}${url}`, ...comSessao(sessao) });
        expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(200);
        return r;
      };
      const feed = (await pedir('GET', '/notificacoes/feed?desde=0')).json<Nucleo.FeedNotificacoes>();
      const item = feed.itens.find((i) => i.titulo === `${P}Vence em breve`)!;
      expect(item.destino).toBe('/app/documentos/4242');
      await pedir('GET', '/notificacoes/contagem');
      await pedir('GET', '/notificacoes');
      expect((await pedir('POST', `/notificacoes/${item.id}/abrir`)).json()).toMatchObject({
        destino: '/app/documentos/4242',
      });
      await pedir('POST', '/notificacoes/marcar-todas-lidas');

      // auditoria: a lista, a atividade recente e o "Mostrar IP" (que audita)
      const lista = (await pedir('GET', '/admin/auditoria')).json<Nucleo.PaginaAuditoria>();
      expect(lista.itens.length).toBeGreaterThan(0);
      await pedir('GET', '/admin/auditoria?modulo=core');
      await pedir('GET', '/admin/auditoria/recentes');
      const alvo = lista.itens[0]!.id;
      await pedir('POST', `/admin/auditoria/${alvo}/ip`);
      const [revelado] = (await db.execute(
        sql`SELECT COUNT(*) AS n FROM audit_log WHERE action = ${Nucleo.ACAO_IP_REVELADO} AND entity_id = ${String(alvo)} AND user_id = ${admId}`,
      )) as unknown as [{ n: number }[]];
      expect(Number(revelado[0]!.n)).toBe(1);

      // fila-email pela tarefa, com o SMTP de teste, executor node
      await definirSettings(db, {
        'cron.executor': 'node',
        'mail.enabled': '1',
        'mail.host': '127.0.0.1',
        'mail.port': String(smtp.porta),
        'mail.encryption': '',
        'mail.user': '',
        'mail.pass': '',
        'mail.from': 'portal@example.com',
        'mail.from_name': 'Portal Fictício',
        'mail.ehlo': 'teste.example.com',
        'mail.timeout': '3',
        'mail.fallback_mail': '0',
      });
      const idFila = await enfileirar(restritoDb, {
        para: `${P}destino@example.com`,
        assunto: `${P}Assunto fictício`,
        html: '<p>Corpo fictício</p>',
        modulo: 'core',
      });
      expect(idFila).toBeGreaterThan(0);
      const linhas: string[] = [];
      const rodar = (nome: string) =>
        executarTarefa(nome, {
          banco: restrito.deps.banco,
          config: restrito.deps.config,
          modulos: MODULOS,
          saida: (l) => linhas.push(l),
        });
      expect(await rodar('fila-email')).toBe(Nucleo.SAIDA_TAREFA.ok);
      // A saída da tarefa (só contagens e códigos) explica uma falha intermitente.
      expect(smtp.mensagens.length, linhas.join(' | ')).toBeGreaterThanOrEqual(1);
      const [fila] = (await db.execute(
        sql`SELECT status, attempts FROM mail_queue WHERE id = ${idFila}`,
      )) as unknown as [{ status: string; attempts: number }[]];
      expect(fila[0]).toMatchObject({ status: 'sent', attempts: 1 });
      // XN31 (ver1-carga-02): a contagem das que esperam a próxima tentativa roda com esse usuário (só
      // colunas com SELECT), na rodada e no --simular.
      expect(linhas.at(-1)).toMatch(/^tarefa=fila-email situacao=ok .* esperando=\d+$/);
      const simulado: string[] = [];
      expect(
        await executarTarefa('fila-email', {
          banco: restrito.deps.banco,
          config: restrito.deps.config,
          modulos: MODULOS,
          simular: true,
          saida: (l) => simulado.push(l),
        }),
      ).toBe(Nucleo.SAIDA_TAREFA.ok);
      expect(simulado.at(-1)).toMatch(
        /^tarefa=fila-email situacao=ok .* pendentes=\d+ retidos=\d+ esperando=\d+$/,
      );

      // limpeza: um registro velho de cada alvo de tabela, apagado com esse usuário
      await definirSettings(db, { 'cleanup.enabled': '1' });
      await db.execute(
        sql`INSERT INTO audit_log (user_id, module, action, created_at) VALUES (NULL, 'core', ${`${P}velha`}, NOW() - INTERVAL 400 DAY)`,
      );
      await db.execute(
        sql`INSERT INTO notifications (user_id, module, title, read_at, created_at) VALUES (${admId}, 'core', ${`${P}velha`}, NOW() - INTERVAL 100 DAY, NOW() - INTERVAL 100 DAY)`,
      );
      await db.execute(sql`UPDATE mail_queue SET created_at = NOW() - INTERVAL 70 DAY WHERE id = ${idFila}`);
      await db.execute(
        sql`INSERT INTO mail_tests (to_email, created_at) VALUES (${`${P}t@example.com`}, NOW() - INTERVAL 40 DAY)`,
      );
      await db.execute(
        sql`INSERT INTO password_resets (user_id, token_hash, expires_at, created_at) VALUES (${admId}, ${'0'.repeat(64)}, NOW() - INTERVAL 9 DAY, NOW() - INTERVAL 10 DAY)`,
      );
      expect(await rodar('limpeza')).toBe(Nucleo.SAIDA_TAREFA.ok);
      const [sobra] = (await db.execute(sql`SELECT
          (SELECT COUNT(*) FROM audit_log WHERE action = ${`${P}velha`}) AS a,
          (SELECT COUNT(*) FROM notifications WHERE title = ${`${P}velha`}) AS n,
          (SELECT COUNT(*) FROM mail_queue WHERE id = ${idFila}) AS q,
          (SELECT COUNT(*) FROM mail_tests WHERE to_email = ${`${P}t@example.com`}) AS t,
          (SELECT COUNT(*) FROM password_resets WHERE user_id = ${admId}) AS r`)) as unknown as [
        Record<string, number>[],
      ];
      expect(Object.values(sobra[0]!).map(Number)).toEqual([0, 0, 0, 0, 0]);

      // o registro de execução e as marcas da limpeza passaram pela visão
      const [gravadas] = (await db.execute(
        sql`SELECT setting_key AS k, setting_value AS v FROM settings
             WHERE setting_key IN (${Nucleo.chaveExecucao('fila-email')}, ${Nucleo.chaveExecucao('limpeza')}, 'cleanup.last_run_at', 'cleanup.last_run_count')`,
      )) as unknown as [{ k: string; v: string }[]];
      const porChave = new Map(gravadas.map((g) => [g.k, g.v]));
      expect(JSON.parse(porChave.get(Nucleo.chaveExecucao('fila-email'))!)).toMatchObject({ situacao: 'ok' });
      const reg = Nucleo.RegistroExecucao.parse(JSON.parse(porChave.get(Nucleo.chaveExecucao('limpeza'))!));
      expect(reg.situacao).toBe('ok');
      expect(reg.contagens).toMatchObject({ comErro: [] });
      expect(Number(porChave.get('cleanup.last_run_count'))).toBeGreaterThanOrEqual(5);
      // nada pessoal no que a tarefa escreveu (o journal)
      const saida = linhas.join('\n');
      for (const sensivel of ['@example.com', 'Assunto fictício', 'Corpo fictício', `${P}nucadm`])
        expect(saida).not.toContain(sensivel);
    } finally {
      await smtp.parar();
      await db.execute(
        sql`DELETE FROM settings WHERE setting_key IN (${sql.join(
          chavesDoTeste.map((c) => sql`${c}`),
          sql`, `,
        )}) OR setting_key LIKE 'mail.%'`,
      );
      for (const { k, v } of settingsAntes[0])
        await db.execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})`);
      await db.execute(sql`DELETE FROM notifications WHERE user_id = ${admId}`);
      await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`}`);
      await db.execute(sql`DELETE FROM audit_log WHERE user_id = ${admId} OR action = 'cleanup.run'`);
    }
  });
  it('Manutenção (parte a) com esse usuário: configuração, equipamentos, códigos, OS, peças, públicas, busca, CSV e a rotina', async () => {
    const db = raiz.deps.banco.db;
    const MAN = `${API}/manutencao`;
    const PUB = `${API}/publico/manutencao`;
    const [ativo] = (await db.execute(
      sql`SELECT active FROM modules WHERE slug = 'manutencao'`,
    )) as unknown as [{ active: number }[]];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'manutencao', true);
    const nome = `${P}man`;
    try {
      const hash = await gerarHashSenha('Senha@Forte1');
      await criarUsuario(db, { username: `${P}manadm`, hash, admin: true, email: `${P}manadm@example.com` });
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${P}manadm`, 'Senha@Forte1')).sessao as Sessao;
      const pedir = async (
        method: 'GET' | 'POST' | 'PUT' | 'DELETE',
        url: string,
        corpo?: unknown,
        esperado = 200,
      ) => {
        const r = await restrito.app.inject({
          method,
          url,
          ...comSessao(sessao, corpo === undefined ? {} : { 'content-type': 'application/json' }),
          ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
        });
        expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
        return r;
      };
      const idPorNome = async (tabela: string, valor: string) => {
        const [l] = (await db.execute(
          sql`SELECT id FROM ${sql.raw(tabela)} WHERE name = ${valor} ORDER BY id DESC LIMIT 1`,
        )) as unknown as [{ id: number }[]];
        return { id: Number(l[0]!.id) };
      };
      await pedir('POST', `${MAN}/configuracao/setores`, { nome: `${nome} setor` });
      const setor = await idPorNome('man_sectors', `${nome} setor`);
      await pedir('PUT', `${MAN}/configuracao/setores/${setor.id}`, {
        nome: `${nome} setor`,
        descricao: 'x',
        status: 'active',
      });
      await pedir('POST', `${MAN}/configuracao/categorias`, { nome: `${nome} cat` });
      const cat = await idPorNome('man_equipment_categories', `${nome} cat`);
      await pedir('PUT', `${MAN}/configuracao/categorias/${cat.id}`, { nome: `${nome} cat`, descricao: 'y' });
      await pedir('GET', `${MAN}/configuracao/setores`);
      await pedir('GET', `${MAN}/configuracao/categorias`);
      const eqp = (
        await pedir('POST', `${MAN}/equipamentos`, {
          nome: `${nome} eq`,
          setorId: setor.id,
          categoriaId: cat.id,
        })
      ).json<{ id: number; codigo: string }>();
      await pedir('PUT', `${MAN}/equipamentos/${eqp.id}`, {
        nome: `${nome} eq2`,
        setorId: setor.id,
        codigo: '1000-0000-0008',
      });
      await pedir('GET', `${MAN}/equipamentos?busca=${encodeURIComponent(nome)}&setor=${setor.id}`);
      await pedir('GET', `${MAN}/equipamentos/opcoes`);
      await pedir('GET', `${MAN}/equipamentos/${eqp.id}/formulario`);
      await pedir('GET', `${MAN}/equipamentos/${eqp.id}/historico`);
      await pedir('GET', `${MAN}/equipamentos/buscar?codigo=100000000008`);
      await pedir('GET', `${MAN}/equipamentos/etiquetas?id=${eqp.id}`);
      const [semCodigo] = await db.insert(manEquipment).values({ hospitalId: 1, name: `${nome} sem codigo` });
      await pedir('POST', `${MAN}/equipamentos/${semCodigo.insertId}/codigo`);
      await pedir('POST', `${MAN}/equipamentos/codigos`);
      const [peca] = await db
        .insert(manParts)
        .values({ hospitalId: 1, name: `${nome} peca`, quantity: 5, unitCost: '3.00' });
      const os = (
        await pedir('POST', `${MAN}/os`, { titulo: `${nome} os`, equipamentoId: eqp.id, tipo: 'corrective' })
      ).json<{ id: number }>();
      await pedir('PUT', `${MAN}/os/${os.id}`, {
        titulo: `${nome} os`,
        equipamentoId: eqp.id,
        horasTrabalho: '1',
        custoHora: '2',
      });
      // Com foto (multipart), como a tela: a criação e a edição gravam a
      // foto na raiz privada e o photo_path com esse usuário (carga1-01).
      const comFoto = async (method: 'POST' | 'PUT', url: string, titulo: string) => {
        const mp = multipart(
          { titulo, tipo: 'corrective', prioridade: 'medium', equipamentoId: String(eqp.id) },
          { foto: { nome: 'foto.png', tipo: 'image/png', bytes: PNG_1PX } },
        );
        const r = await restrito.app.inject({
          method,
          url,
          payload: mp.payload,
          ...comSessao(sessao, mp.headers),
        });
        expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(200);
        expect(r.json<{ fotoRecusada?: boolean }>().fotoRecusada ?? false).toBe(false);
        return r;
      };
      const fotoDa = async (id: number) => {
        const [l] = (await db.execute(
          sql`SELECT photo_path AS f FROM man_service_orders WHERE id = ${id}`,
        )) as unknown as [{ f: string | null }[]];
        return l[0]!.f;
      };
      const osFoto = (await comFoto('POST', `${MAN}/os`, `${nome} os foto`)).json<{ id: number }>();
      const primeira = await fotoDa(osFoto.id);
      expect(primeira).toMatch(/^os_photos\/\d{8}_\d{6}_[0-9a-f]{12}\.png$/);
      expect(existsSync(join(pastasMan.storage, 'uploads/manutencao', primeira!))).toBe(true);
      await comFoto('PUT', `${MAN}/os/${osFoto.id}`, `${nome} os foto 2`);
      const segunda = await fotoDa(osFoto.id);
      expect(segunda).toMatch(/^os_photos\//);
      expect(segunda).not.toBe(primeira);
      expect(existsSync(join(pastasMan.storage, 'uploads/manutencao', segunda!))).toBe(true);
      const foto = await restrito.app.inject({
        method: 'GET',
        url: `${MAN}/os/${osFoto.id}/foto`,
        ...comSessao(sessao),
      });
      expect(foto.statusCode).toBe(200);
      expect(foto.rawPayload.equals(PNG_1PX)).toBe(true);
      await pedir('DELETE', `${MAN}/os/${osFoto.id}`);
      await pedir('POST', `${MAN}/os/${os.id}/status`, { status: 'in_progress' });
      await pedir('POST', `${MAN}/os/${os.id}/status`, {
        status: 'completed',
        assinatura: 'data:image/png;base64,AA',
      });
      await pedir('POST', `${MAN}/os/${os.id}/pecas`, { pecaId: peca.insertId, quantidade: 2 });
      const det = (await pedir('GET', `${MAN}/os/${os.id}`)).json<{ pecas: { id: number }[] }>();
      await pedir('DELETE', `${MAN}/os/${os.id}/pecas/${det.pecas[0]!.id}`);
      await pedir('POST', `${MAN}/os/${os.id}/pecas`, { pecaId: peca.insertId, quantidade: 1 });
      await pedir('PUT', `${MAN}/os/${os.id}/assinatura`, { assinatura: 'data:image/png;base64,AB' });
      await pedir('POST', `${MAN}/os/${os.id}/link-anonimo`);
      await pedir('GET', `${MAN}/os?busca=${encodeURIComponent(nome)}`);
      await pedir('GET', `${MAN}/os/opcoes?os=${os.id}`);
      await pedir('GET', `${MAN}/os/csv`);
      await pedir('GET', `${MAN}/os/impressao`);
      await pedir('GET', `${MAN}/busca?q=${encodeURIComponent(nome)}`);
      const local = (
        await pedir('POST', `${MAN}/locais-qr`, { nome: `${nome} local`, setorId: setor.id })
      ).json<{ id: number; token: string }>();
      await pedir('PUT', `${MAN}/locais-qr/${local.id}`, {
        nome: `${nome} local`,
        setorId: setor.id,
        status: 'active',
      });
      await pedir('GET', `${MAN}/locais-qr`);
      const publico = (method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) =>
        restrito.app.inject({ method, url, ...(payload ? { payload } : {}) });
      expect((await publico('GET', `${PUB}/locais?token=${local.token}`)).statusCode).toBe(200);
      const limpeza = await publico('POST', `${PUB}/locais/limpeza`, { token: local.token });
      expect(limpeza.statusCode, limpeza.body).toBe(200);
      const chamado = await publico('POST', `${PUB}/locais/chamado`, {
        token: local.token,
        titulo: `${nome} chamado`,
      });
      expect(chamado.statusCode, chamado.body).toBe(200);
      const [anon] = (await db.execute(
        sql`SELECT anonymous_token AS a FROM man_service_orders WHERE id = ${os.id}`,
      )) as unknown as [{ a: string }[]];
      expect((await publico('GET', `${PUB}/os?token=${anon[0]!.a}`)).statusCode).toBe(200);
      await db.execute(
        sql`UPDATE man_service_orders SET tracking_token = ${'cd'.repeat(16)} WHERE id = ${os.id}`,
      );
      expect((await publico('GET', `${PUB}/rastreamento?token=${'cd'.repeat(16)}`)).statusCode).toBe(200);
      const nots = (await pedir('GET', `${MAN}/notificacoes`)).json<{ itens: { id: number }[] }>();
      if (nots.itens[0]) await pedir('POST', `${MAN}/notificacoes/${nots.itens[0].id}/lida`);
      await pedir('POST', `${MAN}/notificacoes/marcar-todas-lidas`);
      await pedir('POST', `${MAN}/notificacoes/limpar-lidas`);
      await pedir('DELETE', `${MAN}/os/${os.id}`);
      await pedir('POST', `${MAN}/equipamentos/${eqp.id}/desativar`, { motivo: 'teste' });
      await pedir('DELETE', `${MAN}/locais-qr/${local.id}`);
      // A edição tirou a categoria do equipamento: a exclusão passa.
      await pedir('DELETE', `${MAN}/configuracao/categorias/${cat.id}`);
      // A rotina (passo 5) com esse usuário, pelo registro na visão.
      await definirSettings(db, { 'cron.executor': 'node' });
      await db.insert(manEquipment).values({ hospitalId: 1, name: `${nome} rotina` });
      const linhas: string[] = [];
      const codigo = await executarTarefa('manutencao-rotina', {
        banco: restrito.deps.banco,
        config: restrito.deps.config,
        modulos: MODULOS,
        saida: (l) => linhas.push(l),
      });
      expect(codigo, linhas.join('\n')).toBe(Nucleo.SAIDA_TAREFA.ok);
      expect(linhas.join('\n')).toMatch(/Códigos de identificação atribuídos: \d+\./);
      // Fora da lista: apagar equipamento, ler o qr_token, ler o vínculo do técnico com a conta
      // (cadastrar peça passou a valer com a parte b, no teste seguinte).
      await expect(conexao.query('DELETE FROM man_equipment WHERE id = 0')).rejects.toThrow(/denied/);
      await expect(conexao.query('SELECT qr_token FROM man_equipment LIMIT 1')).rejects.toThrow(/denied/);
      await expect(conexao.query('SELECT user_id FROM man_technicians LIMIT 1')).rejects.toThrow(/denied/);
    } finally {
      await definirSettings(db, { 'cron.executor': null });
      await limparManutencao(db, nome);
      await db.execute(sql`DELETE FROM man_service_orders WHERE title LIKE ${`%${nome}%`}`);
      await db.execute(
        sql`DELETE FROM audit_log WHERE module = 'manutencao' AND user_id IN (SELECT id FROM users WHERE username = ${`${P}manadm`})`,
      );
      if (estavaAtivo === false) await definirModuloAtivo(db, 'manutencao', false);
    }
  });

  it('Manutenção (parte b) com esse usuário: painel, preventivas, calibração, estoque, técnicos, limpeza, inspeções, relatórios, exportações e a rotina inteira', async () => {
    const db = raiz.deps.banco.db;
    const MAN = `${API}/manutencao`;
    const [ativo] = (await db.execute(
      sql`SELECT active FROM modules WHERE slug = 'manutencao'`,
    )) as unknown as [{ active: number }[]];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'manutencao', true);
    const nome = `${P}mab`;
    try {
      const hash = await gerarHashSenha('Senha@Forte1');
      await criarUsuario(db, { username: `${P}mabadm`, hash, admin: true, email: `${P}mabadm@example.com` });
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${P}mabadm`, 'Senha@Forte1')).sessao as Sessao;
      const pedir = async (
        method: 'GET' | 'POST' | 'PUT' | 'DELETE',
        url: string,
        corpo?: unknown,
        esperado = 200,
      ) => {
        const r = await restrito.app.inject({
          method,
          url,
          ...comSessao(sessao, corpo === undefined ? {} : { 'content-type': 'application/json' }),
          ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
        });
        expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
        return r;
      };
      const enviar = async (url: string, campos: Record<string, string>, arquivo?: string) => {
        const m = multipart(
          campos,
          arquivo ? { [arquivo]: { nome: 'a.png', tipo: 'image/png', bytes: PNG_1PX } } : {},
        );
        const r = await restrito.app.inject({
          method: 'POST',
          url,
          payload: m.payload,
          ...comSessao(sessao, m.headers),
        });
        expect(r.statusCode, `POST ${url}: ${r.body.slice(0, 300)}`).toBe(200);
        return r.json<{ id: number; avisos?: string[] }>();
      };
      const [se] = (await db.execute(
        sql`INSERT INTO man_sectors (hospital_id, name) VALUES (1, ${`${nome} setor`})`,
      )) as unknown as [{ insertId: number }];
      const [eq] = (await db.execute(
        sql`INSERT INTO man_equipment (hospital_id, name, sector_id) VALUES (1, ${`${nome} eq`}, ${se.insertId})`,
      )) as unknown as [{ insertId: number }];
      const eqId = eq.insertId;
      // Painel e relatórios (só leitura).
      for (const u of [
        'painel',
        'indicadores',
        'mapa-de-calor?periodo=90',
        'anvisa',
        'calendario?mes=2027-02',
      ])
        await pedir('GET', `${MAN}/${u}`);
      // Preventivas: criar, editar, gerar OS (reivindicação + OS), histórico, excluir.
      const plano = (
        await pedir('POST', `${MAN}/preventivas`, {
          titulo: `${nome} plano`,
          equipamentoId: eqId,
          frequencia: 'monthly',
          proximaData: '2027-01-31',
          descricao: null,
        })
      ).json<{ id: number }>();
      await pedir('PUT', `${MAN}/preventivas/${plano.id}`, {
        titulo: `${nome} plano`,
        frequencia: 'monthly',
        proximaData: '2027-01-31',
        descricao: 'd',
        status: 'active',
      });
      await pedir('GET', `${MAN}/preventivas`);
      // seg1-02: a descrição vem do plano aberto, não da lista.
      expect(
        (await pedir('GET', `${MAN}/preventivas/${plano.id}`)).json<{ plano: { descricao: string } }>().plano
          .descricao,
      ).toBe('d');
      await pedir('GET', `${MAN}/preventivas/opcoes`);
      const os = (
        await pedir('POST', `${MAN}/preventivas/${plano.id}/executar`, { dataMostrada: '2027-01-31' })
      ).json<{ proximaData: string }>();
      expect(os.proximaData).toBe('2027-02-28');
      await pedir('GET', `${MAN}/preventivas/${plano.id}/historico`);
      // Calibração com certificado (raiz privada), edição, histórico, exportações e exclusão.
      const cal = await enviar(
        `${MAN}/calibracoes`,
        {
          equipamentoId: String(eqId),
          dataCalibracao: '2026-01-10',
          proximaData: '2026-02-10',
          resultado: 'conforme',
          custo: '12,50',
        },
        'certificado',
      );
      await enviar(`${MAN}/calibracoes/${cal.id}`, {
        equipamentoId: String(eqId),
        dataCalibracao: '2026-01-10',
        proximaData: '2026-02-11',
        resultado: 'nao_conforme',
        custo: '1',
      });
      await pedir('GET', `${MAN}/calibracoes?status=overdue`);
      await pedir('GET', `${MAN}/calibracoes/${cal.id}`);
      await pedir('GET', `${MAN}/calibracoes/opcoes`);
      await pedir('GET', `${MAN}/calibracoes/equipamento/${eqId}`);
      await pedir('GET', `${MAN}/calibracoes/${cal.id}/certificado`);
      await pedir('GET', `${MAN}/calibracoes/csv`);
      await pedir('GET', `${MAN}/calibracoes/impressao?status=overdue`);
      // Estoque: peça com estoque inicial, edição, as três movimentações, detalhe, exclusão.
      const peca = (
        await pedir('POST', `${MAN}/estoque`, {
          nome: `${nome} peça`,
          codigo: null,
          unidade: 'un',
          quantidade: 3,
          minimo: 5,
          custoUnitario: 1.5,
          fornecedor: null,
          localizacao: null,
          descricao: null,
        })
      ).json<{ id: number }>();
      await pedir('PUT', `${MAN}/estoque/${peca.id}`, {
        nome: `${nome} peça`,
        codigo: 'X1',
        unidade: 'un',
        minimo: 5,
        custoUnitario: 2,
        fornecedor: null,
        localizacao: null,
        descricao: null,
        status: 'active',
      });
      for (const tipo of ['entry', 'exit', 'adjustment'])
        await pedir('POST', `${MAN}/estoque/${peca.id}/movimentacoes`, { tipo, quantidade: 2, motivo: null });
      await pedir('GET', `${MAN}/estoque?busca=${encodeURIComponent(nome)}&saldo=low`);
      await pedir('GET', `${MAN}/estoque/${peca.id}`);
      // Técnicos.
      const tec = (
        await pedir('POST', `${MAN}/tecnicos`, {
          nome: `${nome} técnico`,
          especialidade: null,
          telefone: null,
          email: `${P}tec@example.com`,
          crea: null,
        })
      ).json<{ id: number }>();
      await pedir('PUT', `${MAN}/tecnicos/${tec.id}`, {
        nome: `${nome} técnico`,
        especialidade: 'Elétrica',
        telefone: null,
        email: null,
        crea: null,
        status: 'busy',
      });
      await pedir('GET', `${MAN}/tecnicos`);
      await pedir('DELETE', `${MAN}/tecnicos/${tec.id}`);
      // Limpeza: checklist, execução com foto e assinatura, listas, detalhe, anexos, exportação.
      const ck = (
        await pedir('POST', `${MAN}/limpeza/checklists`, {
          titulo: `${nome} checklist`,
          setorId: se.insertId,
          tipo: 'terminal',
          frequencia: 'weekly',
          itens: 'Piso\nJanelas/vidros',
          instrucoes: null,
        })
      ).json<{ id: number }>();
      await pedir('PUT', `${MAN}/limpeza/checklists/${ck.id}`, {
        titulo: `${nome} checklist`,
        setorId: se.insertId,
        tipo: 'terminal',
        frequencia: 'weekly',
        itens: 'Piso\nJanelas/vidros\nLixo',
        instrucoes: 'i',
      });
      const ex = await enviar(
        `${MAN}/limpeza/execucoes`,
        {
          checklistId: String(ck.id),
          responsavel: 'Pessoa da Limpeza',
          marcados: '[0,2]',
          assinatura: 'data:image/png;base64,AA',
        },
        'foto',
      );
      await pedir('GET', `${MAN}/limpeza/checklists`);
      await pedir('GET', `${MAN}/limpeza/execucoes?tipo=terminal`);
      await pedir('GET', `${MAN}/limpeza/execucoes/${ex.id}`);
      await pedir('GET', `${MAN}/limpeza/execucoes/${ex.id}/assinatura`);
      await pedir('GET', `${MAN}/limpeza/execucoes/${ex.id}/foto`);
      await pedir('GET', `${MAN}/limpeza/csv`);
      await pedir('GET', `${MAN}/limpeza/impressao`);
      // Inspeções: rota, execução com foto, lista, detalhe, exclusão com a contagem (cascata).
      const rota = (
        await pedir('POST', `${MAN}/inspecoes/rotas`, {
          titulo: `${nome} rota`,
          descricao: null,
          locais: 'Bloco A\nBloco B',
        })
      ).json<{ id: number }>();
      await pedir('PUT', `${MAN}/inspecoes/rotas/${rota.id}`, {
        titulo: `${nome} rota`,
        descricao: 'd',
        locais: 'Bloco A\nBloco B',
        status: 'active',
      });
      const insp = await enviar(
        `${MAN}/inspecoes`,
        {
          rotaId: String(rota.id),
          executor: 'Pessoa Executora',
          pontos: JSON.stringify([
            { posicao: 0, status: 'pass', observacao: '' },
            { posicao: 1, status: 'fail', observacao: 'x' },
          ]),
        },
        'foto',
      );
      await pedir('GET', `${MAN}/inspecoes/rotas`);
      await pedir('GET', `${MAN}/inspecoes`);
      await pedir('GET', `${MAN}/inspecoes/${insp.id}`);
      await pedir('GET', `${MAN}/inspecoes/${insp.id}/foto`);
      await pedir('DELETE', `${MAN}/inspecoes/rotas/${rota.id}`, { execucoesConfirmadas: 1 });
      await pedir('DELETE', `${MAN}/limpeza/checklists/${ck.id}`);
      await pedir('DELETE', `${MAN}/calibracoes/${cal.id}`);
      await pedir('DELETE', `${MAN}/estoque/${peca.id}`);
      await pedir('DELETE', `${MAN}/preventivas/${plano.id}`);
      // A rotina inteira (passos 0 a 5 e a auditoria cron_run) com esse usuário: um plano
      // vencido vira OS, a calibração vencida e a peça baixa avisam, as lidas antigas saem.
      await definirSettings(db, { 'cron.executor': 'node', 'cleanup.enabled': '1' });
      await db.execute(
        sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date, status)
            VALUES (1, ${eqId}, ${`${nome} vencido`}, 'monthly', DATE_SUB(CURDATE(), INTERVAL 3 DAY), 'active')`,
      );
      await db.execute(
        sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date)
            VALUES (1, ${eqId}, '2025-01-01', DATE_SUB(CURDATE(), INTERVAL 2 DAY))`,
      );
      await db.execute(
        sql`INSERT INTO man_parts (hospital_id, name, quantity, min_quantity) VALUES (1, ${`${nome} baixa`}, 0, 1)`,
      );
      const linhas: string[] = [];
      const codigo = await executarTarefa('manutencao-rotina', {
        banco: restrito.deps.banco,
        config: restrito.deps.config,
        modulos: MODULOS,
        saida: (l) => linhas.push(l),
      });
      const saida = linhas.join('\n');
      expect(codigo, saida).toBe(Nucleo.SAIDA_TAREFA.ok);
      expect(saida).not.toMatch(/ERRO no passo/);
      expect(saida).toMatch(/Preventivas: [1-9]\d* OS criadas\./);
      expect(saida).toMatch(/Calibração: [1-9]\d* notificações geradas\./);
      expect(saida).toMatch(/Estoque: [1-9]\d* notificações geradas\./);
      expect(saida).not.toContain(nome);
      const [aud] = (await db.execute(
        sql`SELECT details FROM audit_log WHERE action = 'cron_run' AND module = 'manutencao' ORDER BY id DESC LIMIT 1`,
      )) as unknown as [{ details: string }[]];
      expect(aud[0]!.details).toMatch(/^os=\d+ calib=\d+ stock=\d+ codes=\d+$/);
      // Fora da lista também na parte (b): apagar execução de limpeza (só a cascata do banco
      // apaga as de inspeção), reescrever a unidade de um plano, ler o executor da inspeção.
      await expect(conexao.query('DELETE FROM man_cleaning_executions WHERE id = 0')).rejects.toThrow(
        /denied/,
      );
      await expect(
        conexao.query('UPDATE man_maintenance_plans SET hospital_id = 1 WHERE id = 0'),
      ).rejects.toThrow(/denied/);
      await expect(
        conexao.query('SELECT executed_by FROM man_inspection_executions LIMIT 1'),
      ).rejects.toThrow(/denied/);
    } finally {
      await definirSettings(db, { 'cron.executor': null, 'cleanup.enabled': null });
      await db.execute(sql`DELETE FROM man_cleaning_executions WHERE executed_by_name = 'Pessoa da Limpeza'`);
      await db.execute(sql`DELETE FROM man_cleaning_schedules WHERE title LIKE ${`${nome}%`}`);
      await db.execute(sql`DELETE FROM man_inspection_routes WHERE title LIKE ${`${nome}%`}`);
      await db.execute(sql`DELETE FROM man_technicians WHERE name LIKE ${`${nome}%`}`);
      await db.execute(sql`DELETE FROM man_maintenance_plans WHERE title LIKE ${`${nome}%`}`);
      await db.execute(
        sql`DELETE FROM man_equipment_calibrations WHERE equipment_id IN (SELECT id FROM man_equipment WHERE name LIKE ${`${nome}%`})`,
      );
      await db.execute(
        sql`DELETE FROM man_service_orders WHERE equipment_id IN (SELECT id FROM man_equipment WHERE name LIKE ${`${nome}%`})`,
      );
      await db.execute(
        sql`DELETE FROM notifications WHERE module = 'manutencao' AND (title LIKE ${`%${nome}%`} OR message LIKE ${`%${nome}%`})`,
      );
      await db.execute(sql`DELETE FROM mail_queue WHERE subject LIKE ${`%${nome}%`}`);
      await limparManutencao(db, nome);
      await db.execute(
        sql`DELETE FROM audit_log WHERE module = 'manutencao' AND user_id IN (SELECT id FROM users WHERE username = ${`${P}mabadm`})`,
      );
      if (estavaAtivo === false) await definirModuloAtivo(db, 'manutencao', false);
    }
  });
});
