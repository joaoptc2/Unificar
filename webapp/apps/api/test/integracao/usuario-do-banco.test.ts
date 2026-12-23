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
 * Comunicação (etapa 10, porte-chat.md §14.2): com esses GRANT (por coluna,
 * levantados pelo próprio MariaDB) o chat inteiro roda — canais, membros,
 * mensagens, thread, menção, reação, fixar, anexo, exclusão, conversa
 * direta, presença, busca, a configuração (as duas chaves chat.* pela visão)
 * e a rotina de retenção; o que ficou de fora (reescrever o autor, o canal ou
 * a data de uma mensagem, ler o metadata, apagar canal, ler as menções, as
 * tabelas do chat que o Node não usa) é recusado.
 * O e2e no ensaio local (deploy/vps/ensaio/ensaio-local.sh webapp-testar)
 * roda o fluxo inteiro da Intranet com esse usuário.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
import { CHAVES_MEMBRO, criarMensagem, limparChat, pessoaDoChat } from '../apoio/chat';
import { limparDocumentos, raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart, PNG_1PX } from '../apoio/intranet';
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
    expect(VISOES_CRIADAS).toEqual(['unificar_webapp_contas', 'unificar_webapp_configuracoes']);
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
    const fila = daLista.get('mail_queue')!;
    for (const c of ['to_email', 'to_name', 'subject', 'body_html', 'module', 'ref_type', 'ref_id', 'is_test', 'created_at'])
      expect(fila.UPDATE, `mail_queue UPDATE(${c})`).not.toContain(c); // prettier-ignore
    expect(fila.SELECT).not.toContain('to_name');
    for (const t of ['mail_tests', 'password_resets'])
      expect(daLista.get(t), t).toEqual({ SELECT: ['created_at'], DELETE: 'tabela' });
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
    expect(daLista.get('notifications')).toEqual({
      SELECT: ['id', 'user_id', 'module', 'type', 'title', 'message', 'link', 'read_at', 'created_at'],
      INSERT: ['id', 'user_id', 'module', 'type', 'title', 'message', 'link', 'read_at', 'created_at'],
      UPDATE: ['read_at'],
      DELETE: 'tabela',
    });
    expect(daLista.get('doc_indicators')).toEqual({ SELECT: ['sector_id', 'deleted_at'] });
  });

  it('Comunicação: só por coluna, sem DELETE onde não há exclusão física, sem reescrever autor, canal ou data', () => {
    const daLista = new Map(lista.map((l) => [l.tabela, porOperacao(l.privilegios)]));
    const usadas = ['chat_channels', 'chat_channel_members', 'chat_messages', 'chat_message_reactions',
      'chat_message_attachments', 'chat_mentions', 'chat_channel_categories', 'chat_custom_emojis',
      'chat_channel_favorites', 'chat_presence']; // prettier-ignore
    for (const t of usadas)
      for (const [op, cols] of Object.entries(daLista.get(t) ?? {}))
        if (op !== 'DELETE') expect(cols, `${t} ${op} por coluna`).not.toBe('tabela');
    // canais nunca são apagados; menções só nascem (e a exclusão lê quem foi mencionado,
    // seg2-01/carga2-03); presença não é apagada
    for (const t of ['chat_channels', 'chat_mentions', 'chat_presence'])
      expect(daLista.get(t)?.DELETE, `${t} sem DELETE`).toBeUndefined();
    expect(daLista.get('chat_mentions')).toEqual({
      SELECT: ['message_id', 'user_id'],
      INSERT: ['message_id', 'user_id', 'type', 'created_at'],
    });
    const msg = daLista.get('chat_messages')!;
    for (const c of ['id', 'channel_id', 'user_id', 'parent_id', 'type', 'created_at', 'metadata'])
      expect(msg.UPDATE, `chat_messages UPDATE(${c})`).not.toContain(c);
    expect(msg.SELECT).not.toContain('metadata');
    const canais = daLista.get('chat_channels')!;
    for (const c of ['id', 'slug', 'type', 'created_by', 'is_general', 'created_at'])
      expect(canais.UPDATE, `chat_channels UPDATE(${c})`).not.toContain(c);
    expect(daLista.get('chat_channel_members')!.UPDATE).toEqual(['last_read_message_id']);
    for (const t of ['chat_message_reactions', 'chat_message_attachments', 'chat_custom_emojis', 'chat_channel_favorites'])
      expect(daLista.get(t)?.UPDATE, `${t} sem UPDATE`).toBeUndefined(); // prettier-ignore
    // as tabelas do chat que o Node não usa (enquetes, tarefas, reuniões...) ficam fora da lista
    const doChat = lista.filter((l) => l.tabela.startsWith('chat_')).map((l) => l.tabela);
    expect(doChat.sort()).toEqual([...usadas].sort());
  });
});

describe.skipIf(Boolean(process.env.DB_HOST))('a API com SÓ os privilégios da lista', () => {
  const usuarioBanco = `tw_${randomBytes(4).toString('hex')}`;
  const senhaBanco = randomBytes(16).toString('hex');
  let raiz: AmbienteTeste;
  let restrito: AmbienteTeste;
  let conexao: mysql.Connection;
  let pastas: RaizDeTeste;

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
    restrito = await montarAmbiente({
      extra: {
        DB_USER: usuarioBanco,
        DB_PASSWORD: senhaBanco,
        DB_CONTAS_PELA_VISAO: '1',
        DB_CONFIGURACOES_PELA_VISAO: '1',
        LIMPEZA_EXIGE_BACKUP: '0',
        UPLOADS_DIR: pastas.uploads,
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
    if (raiz) {
      await limparDocumentos(raiz.deps.banco.db, P);
      await raiz.deps.banco.db.execute(sql`DELETE FROM intra_layouts WHERE name LIKE ${`${P}%`}`);
      await limparFixtures(raiz.deps.banco.db, P);
      await raiz.deps.banco.db.execute(sql.raw(`DROP USER IF EXISTS '${usuarioBanco}'@'localhost'`));
      await raiz.encerrar();
    }
  });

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
      expect(smtp.mensagens.length).toBeGreaterThanOrEqual(1);
      const [fila] = (await db.execute(
        sql`SELECT status, attempts FROM mail_queue WHERE id = ${idFila}`,
      )) as unknown as [{ status: string; attempts: number }[]];
      expect(fila[0]).toMatchObject({ status: 'sent', attempts: 1 });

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

  it('Comunicação (chat) com esse usuário: canais, mensagens, thread, menção, reação, anexo, diretas, presença, configuração e retenção', async () => {
    const db = raiz.deps.banco.db;
    const CH = `${API}/chat`;
    const [m] = (await db.execute(
      sql`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ${BANCO} AND table_name = 'chat_channels'`,
    )) as unknown as [{ n: number }[]];
    if (Number(m[0]!.n) === 0) return; // instalação sem o módulo do chat
    const [ativo] = (await db.execute(sql`SELECT active FROM modules WHERE slug = 'chat'`)) as unknown as [
      { active: number }[],
    ];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'chat', true);
    const chavesDoTeste = [
      'chat.delete_window_seconds',
      'chat.moderator_bypass_delete_window',
      'cron.executor',
      Nucleo.chaveExecucao('chat-retencao'),
    ];
    const settingsAntes = (await db.execute(
      sql`SELECT setting_key AS k, setting_value AS v FROM settings WHERE setting_key IN (${sql.join(
        chavesDoTeste.map((c) => sql`${c}`),
        sql`, `,
      )})`,
    )) as unknown as [{ k: string; v: string | null }[]];
    /** O que o fluxo lê da mensagem enviada. */
    type Enviada = { mensagem: { id: number; anexos: { id: number }[] } };
    const ids: number[] = [];
    try {
      const hash = await gerarHashSenha('Senha@Forte1');
      const admId = await criarUsuario(db, { username: `${P}chatadm`, hash, admin: true });
      const memId = await pessoaDoChat(db, P, 'chatmem', CHAVES_MEMBRO, {
        hash,
        nomeCompleto: 'Membro Ficticio Chat',
      });
      ids.push(admId, memId);
      await limparTentativas(raiz.deps);
      const adm = (await entrar(restrito.app, `${P}chatadm`, 'Senha@Forte1')).sessao as Sessao;
      const mem = (await entrar(restrito.app, `${P}chatmem`, 'Senha@Forte1')).sessao as Sessao;
      const pedir = async (
        quem: Sessao,
        method: 'GET' | 'POST' | 'PUT' | 'DELETE',
        url: string,
        corpo?: unknown,
      ) => {
        const multi = corpo instanceof Object && 'payload' in corpo && 'headers' in corpo;
        const r = await restrito.app.inject({
          method,
          url: `${CH}${url}`,
          ...comSessao(
            quem,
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
        expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(200);
        return r;
      };

      // a lista (com a entrada automática nos canais gerais), categorias e canais
      await pedir(adm, 'GET', '/canais');
      await pedir(mem, 'GET', '/canais');
      const cat = (await pedir(adm, 'POST', '/configuracao/categorias', { nome: `${P}Categoria`, ordem: 1 })).json<{ id: number }>(); // prettier-ignore
      const pub = (await pedir(adm, 'POST', '/canais', { nome: `${P}Publico`, categoriaId: cat.id })).json<{ id: number }>(); // prettier-ignore
      const priv = (await pedir(adm, 'POST', '/canais', { nome: `${P}Privado`, tipo: 'private' })).json<{ id: number }>(); // prettier-ignore
      await pedir(adm, 'PUT', `/configuracao/categorias/${cat.id}`, {
        nome: `${P}Categoria Nova`,
        ordem: 2,
        canais: [pub.id],
      });
      await pedir(adm, 'GET', '/configuracao/categorias');
      await pedir(adm, 'PUT', `/canais/${pub.id}`, {
        nome: `${P}Publico Novo`,
        descricao: 'Fictício',
        topico: 'Tópico fictício',
        categoriaId: cat.id,
      });
      await pedir(adm, 'PUT', `/canais/${pub.id}/configuracoes`, {
        somenteLeitura: false,
        retencaoDias: 1,
        modoLentoSegundos: 0,
        maxFixadas: 50,
        threads: true,
      });
      await pedir(adm, 'GET', `/canais/${pub.id}/configuracoes`);
      await pedir(mem, 'GET', '/canais/explorar');

      // membros: entrar e sair do público; adicionar e remover no privado
      await pedir(mem, 'POST', `/canais/${pub.id}/entrar`);
      await pedir(adm, 'POST', `/canais/${priv.id}/membros`, { usuarioId: memId });
      await pedir(adm, 'GET', `/canais/${priv.id}/membros`);
      await pedir(adm, 'DELETE', `/canais/${priv.id}/membros/${memId}`);

      // mensagens: envio com menção, resposta na thread, edição, reação, fixar
      const raizMsg = (await pedir(adm, 'POST', `/canais/${pub.id}/mensagens`, { conteudo: `Olá @${P}chatmem agulha`, mencoes: [memId] })).json<Enviada>(); // prettier-ignore
      const resposta = (await pedir(mem, 'POST', `/canais/${pub.id}/mensagens`, { conteudo: 'Resposta fictícia', respostaA: raizMsg.mensagem.id })).json<Enviada>(); // prettier-ignore
      await pedir(mem, 'PUT', `/mensagens/${resposta.mensagem.id}`, { conteudo: 'Resposta editada' });
      await pedir(mem, 'POST', `/mensagens/${raizMsg.mensagem.id}/reacoes`, { emoji: '👍' });
      await pedir(mem, 'POST', `/mensagens/${raizMsg.mensagem.id}/reacoes`, { emoji: '👍' });
      await pedir(adm, 'POST', `/mensagens/${raizMsg.mensagem.id}/reacoes`, { emoji: '🎉' });
      await pedir(adm, 'POST', `/mensagens/${raizMsg.mensagem.id}/fixar`);
      await pedir(adm, 'GET', `/canais/${pub.id}/fixadas`);
      await pedir(mem, 'GET', `/mensagens/${raizMsg.mensagem.id}/thread`);
      await pedir(mem, 'GET', `/canais/${pub.id}/mensagens?depois=0`);
      await pedir(mem, 'GET', `/canais/${pub.id}/mensagens/anteriores?antes=${resposta.mensagem.id}`);
      await pedir(mem, 'GET', `/canais/${pub.id}`);
      await pedir(mem, 'POST', `/canais/${pub.id}/lido`);
      await pedir(mem, 'POST', `/canais/${pub.id}/favorito`);
      await pedir(mem, 'POST', `/canais/${pub.id}/digitando`, { digitando: true });
      const [mencoes] = (await db.execute(
        sql`SELECT COUNT(*) AS n FROM chat_mentions WHERE message_id = ${raizMsg.mensagem.id} AND user_id = ${memId}`,
      )) as unknown as [{ n: number }[]];
      expect(Number(mencoes[0]!.n)).toBe(1);

      // anexo: envio, download e a exclusão da mensagem (apaga a linha e o arquivo)
      const corpo = multipart({ conteudo: '' }, { anexo: { nome: 'foto.png', tipo: 'image/png', bytes: PNG_1PX } }); // prettier-ignore
      const comAnexo = (await pedir(mem, 'POST', `/canais/${pub.id}/mensagens/anexo`, corpo)).json<Enviada>(); // prettier-ignore
      const anexo = comAnexo.mensagem.anexos[0]!;
      await pedir(adm, 'GET', `/anexos/${anexo.id}`);
      const [linhaAnexo] = (await db.execute(
        sql`SELECT file_path AS f FROM chat_message_attachments WHERE id = ${anexo.id}`,
      )) as unknown as [{ f: string }[]];
      const arquivo = join(pastas.uploads, linhaAnexo[0]!.f.slice('uploads/'.length));
      expect((await readdir(join(pastas.uploads, 'chat', 'attachments'))).length).toBeGreaterThan(0);
      await pedir(mem, 'DELETE', `/mensagens/${comAnexo.mensagem.id}`);
      const [sobraAnexo] = (await db.execute(
        sql`SELECT COUNT(*) AS n FROM chat_message_attachments WHERE id = ${anexo.id}`,
      )) as unknown as [{ n: number }[]];
      expect(Number(sobraAnexo[0]!.n)).toBe(0);
      expect((await readdir(join(pastas.uploads, 'chat', 'attachments'))).map((n) => join(pastas.uploads, 'chat', 'attachments', n))).not.toContain(arquivo); // prettier-ignore

      // seg2-01/carga2-03: a exclusão lê os mencionados em chat_mentions (message_id, user_id)
      // e apaga o aviso da menção só deles, pelo índice de notifications
      const avisoDaMencao = sql`SELECT COUNT(*) AS n FROM notifications
        WHERE user_id = ${memId} AND module = 'chat' AND type = 'mention' AND link LIKE ${`%#msg-${raizMsg.mensagem.id}`}`;
      const [antesDaExclusao] = (await db.execute(avisoDaMencao)) as unknown as [{ n: number }[]];
      expect(Number(antesDaExclusao[0]!.n)).toBe(1);
      await pedir(adm, 'DELETE', `/mensagens/${raizMsg.mensagem.id}`);
      const [depoisDaExclusao] = (await db.execute(avisoDaMencao)) as unknown as [{ n: number }[]];
      expect(Number(depoisDaExclusao[0]!.n)).toBe(0);

      // conversa direta, presença, busca e pessoas
      const direta = (await pedir(adm, 'POST', '/diretas', { usuarioId: memId })).json<{ canalId: number }>(); // prettier-ignore
      await pedir(adm, 'POST', `/canais/${direta.canalId}/mensagens`, { conteudo: 'Direta fictícia' });
      await pedir(mem, 'PUT', '/status', { status: 'dnd' });
      await pedir(mem, 'GET', '/status');
      await pedir(mem, 'GET', '/pulso');
      await pedir(mem, 'GET', '/busca?q=agulha');
      await pedir(mem, 'GET', '/usuarios?q=Membro');

      // emojis e a janela de exclusão (pela visão de configurações)
      const emoji = multipart({ nome: `${P}festa` }, { imagem: { nome: 'e.png', tipo: 'image/png', bytes: PNG_1PX } }); // prettier-ignore
      await pedir(adm, 'POST', '/configuracao/emojis', emoji);
      await pedir(mem, 'GET', '/emojis');
      const emojis = (await pedir(adm, 'GET', '/configuracao/emojis')).json<{ emojis: { id: number; nome: string }[] }>(); // prettier-ignore
      const meu = emojis.emojis.find((e) => e.nome === `${P}festa`)!;
      await pedir(adm, 'DELETE', `/configuracao/emojis/${meu.id}`);
      await pedir(adm, 'PUT', '/configuracao/mensagens', { janelaSegundos: 600, excecaoModerador: true });
      expect((await pedir(adm, 'GET', '/configuracao/mensagens')).json()).toEqual({
        janelaSegundos: 600,
        excecaoModerador: true,
      });

      // sair, arquivar e apagar a categoria
      await pedir(mem, 'POST', `/canais/${pub.id}/sair`);
      await pedir(adm, 'POST', `/canais/${priv.id}/arquivar`);
      await pedir(adm, 'DELETE', `/configuracao/categorias/${cat.id}`);

      // retenção pela tarefa, com esse usuário: a mensagem velha do canal com prazo sai
      const velha = await criarMensagem(db, {
        canal: pub.id,
        autor: admId,
        conteudo: 'Velha fictícia',
        idadeSegundos: 3 * 86_400,
      });
      await definirSettings(db, { 'cron.executor': 'node' });
      const linhas: string[] = [];
      expect(
        await executarTarefa('chat-retencao', {
          banco: restrito.deps.banco,
          config: restrito.deps.config,
          modulos: MODULOS,
          saida: (l) => linhas.push(l),
        }),
      ).toBe(Nucleo.SAIDA_TAREFA.ok);
      const [sobra] = (await db.execute(
        sql`SELECT COUNT(*) AS n FROM chat_messages WHERE id = ${velha}`,
      )) as unknown as [{ n: number }[]];
      expect(Number(sobra[0]!.n)).toBe(0);
      expect(linhas.join('\n')).not.toContain('fictícia');

      // o que o recorte por coluna deixa de fora, o banco recusa
      const coluna = { code: 'ER_COLUMNACCESS_DENIED_ERROR' };
      const tabela = { code: 'ER_TABLEACCESS_DENIED_ERROR' };
      await expect(conexao.query('UPDATE chat_messages SET user_id = 0 WHERE id = 0')).rejects.toMatchObject(
        coluna,
      );
      await expect(conexao.query('UPDATE chat_messages SET created_at = NOW() WHERE id = 0')).rejects.toMatchObject(coluna); // prettier-ignore
      await expect(conexao.query('SELECT metadata FROM chat_messages LIMIT 1')).rejects.toMatchObject(coluna);
      await expect(conexao.query("UPDATE chat_channels SET type = 'public' WHERE id = 0")).rejects.toMatchObject(coluna); // prettier-ignore
      await expect(conexao.query('DELETE FROM chat_channels WHERE id = 0')).rejects.toMatchObject(tabela);
      await expect(conexao.query('SELECT type FROM chat_mentions LIMIT 1')).rejects.toMatchObject(coluna);
      await expect(conexao.query('UPDATE chat_mentions SET user_id = 0 WHERE message_id = 0')).rejects.toMatchObject(tabela); // prettier-ignore
      await expect(conexao.query('DELETE FROM chat_mentions WHERE message_id = 0')).rejects.toMatchObject(
        tabela,
      );
      await expect(conexao.query('UPDATE chat_message_attachments SET file_path = 0 WHERE id = 0')).rejects.toMatchObject(tabela); // prettier-ignore
      await expect(conexao.query('SELECT status_text FROM chat_presence LIMIT 1')).rejects.toMatchObject(
        coluna,
      );
      for (const t of ['chat_polls', 'chat_tasks', 'chat_settings', 'chat_bookmarks']) {
        const [existe] = (await db.execute(
          sql`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ${BANCO} AND table_name = ${t}`,
        )) as unknown as [{ n: number }[]];
        if (Number(existe[0]!.n) > 0)
          await expect(conexao.query(`SELECT 1 FROM \`${t}\` LIMIT 1`), t).rejects.toMatchObject(tabela);
      }
    } finally {
      await limparChat(db, P);
      await db.execute(
        sql`DELETE FROM settings WHERE setting_key IN (${sql.join(
          chavesDoTeste.map((c) => sql`${c}`),
          sql`, `,
        )})`,
      );
      for (const { k, v } of settingsAntes[0])
        await db.execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})`);
      if (ids.length > 0) {
        await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`); // prettier-ignore
        await db.execute(sql`DELETE FROM audit_log WHERE user_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`); // prettier-ignore
      }
      if (estavaAtivo !== true) await definirModuloAtivo(db, 'chat', estavaAtivo ?? false);
    }
  });
});
