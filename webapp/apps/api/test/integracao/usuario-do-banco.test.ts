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
 * Enfermagem / CCIH (etapa 5, porte-enfermagem.md §8; revisão 1,
 * carga1-04/05): dado de saúde só por coluna. Com esses GRANT, todos os
 * gestos do módulo (painel, lista, relatório, opções, ficha, cadastro,
 * edição, tentativa, questionário, retornos, avaliação, exclusão,
 * importação e as listas) respondem; reescrever quem gravou ou apagar
 * tentativa por fora da cascata é recusado.
 * Comunicação (etapa 10, porte-chat.md §14.2): com esses GRANT (por coluna,
 * levantados pelo próprio MariaDB) o chat inteiro roda — canais, membros,
 * mensagens, thread, menção, reação, fixar, anexo, exclusão, conversa
 * direta, presença, busca, a configuração (as duas chaves chat.* pela visão)
 * e a rotina de retenção; o que ficou de fora (reescrever o autor, o canal ou
 * a data de uma mensagem, ler o metadata, apagar canal, ler as menções, as
 * tabelas do chat que o Node não usa) é recusado.
 * O e2e no ensaio local (deploy/vps/ensaio/ensaio-local.sh webapp-testar)
 * roda o fluxo inteiro da Intranet com esse usuário.
 *
 * Conta e Administração (etapa 3, porte-administracao.md §3.7 e "Estado na
 * publicação"): as colunas novas da lista foram levantadas pelo próprio
 * MariaDB (o SQL do e2e repetido por um usuário-sonda); aqui, com esses
 * GRANT, a criação e a edição de conta comum, a ficha de permissões, os
 * grupos, os módulos, as configurações, o layout e a caixa do e-mail, a
 * recuperação de senha, o perfil, o 2FA, as atualizações de banco, o checkup
 * e o status do backup funcionam — e o que fica de fora (criar ou alterar
 * administrador pelo Node, gravar o SMTP com a trava MAIL_LOCK, apagar
 * chave de settings fora da visão, reescrever um pedido de senha) é
 * recusado.
 *
 * RH, parte (a) (porte-rh.md §16): as colunas das rh_* foram levantadas pelo
 * próprio MariaDB (o percurso de test/apoio/rh-banco.ts com um usuário de
 * privilégio total, cada forma de comando repetida por um usuário-sonda que
 * só ganhava o que o banco recusava, depois minimizado); aqui o mesmo
 * percurso e a rotina rh-rotina rodam com esses GRANT, e o que fica de fora
 * (ler o IP de quem assinou, o canal de denúncias, as tabelas das partes b e
 * c fora da anonimização, reescrever o autor ou apagar a história da ficha)
 * é recusado.
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  TABELAS_RH_PARTE_C,
  users,
} from '@unificar/db';
import { Administracao, Documentos, Enfermagem, MENSAGENS_SENHA, Nucleo } from '@unificar/shared';
import { TABELAS_FORA_DO_NODE, tabelasEsperadas } from '../../src/admin/checkup';
import { MODULOS } from '../../src/modulos';
import { enfileirar } from '../../src/nucleo/email/fila';
import { provisionarDoMoodle } from '../../src/nucleo/moodle';
import { notificar } from '../../src/nucleo/notificacoes';
import { conferirSenha, gerarHashSenha } from '../../src/nucleo/senhas';
import { codigoTotp, passoAtual } from '../../src/nucleo/totp';
import { executarTarefa } from '../../src/nucleo/tarefas/executor';
import { executarVencimentos } from '../../src/modulos/documentos/indicadores/vencimentos';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { CHAVES_MEMBRO, criarMensagem, limparChat, pessoaDoChat } from '../apoio/chat';
import { limparDocumentos, raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { diasAtras, limparEnfermagem } from '../apoio/enfermagem';
import { conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';
import { PNG_1PX, limparManutencao, pastasDeTeste } from '../apoio/manutencao';
import { definirSettings } from '../apoio/nucleo';
import { limparPercursoRh, percorrerRh } from '../apoio/rh-banco';
import { limparPercursoRhB, percorrerRhParteB } from '../apoio/rh-parte-b-banco';
import { limparPercursoRhParteC, percorrerRhParteC } from '../apoio/rh-banco-parte-c';
// parte (d): início
import { limparPercursoRhD, percorrerRhParteD } from '../apoio/rh-parte-d-banco';
// parte (d): fim
import { colunasCitadas, juntarPorTabela, ORIGENS, type OrigemDoPrivilegio } from '../apoio/privilegios';
import { SmtpFalso } from '../apoio/smtpFalso';

const LISTA = new URL('../../../../../deploy/vps/mariadb/webapp-privilegios.txt', import.meta.url);
const VISOES = new URL('../../../../../deploy/vps/mariadb/webapp-visoes.sql', import.meta.url);
const MIGRACOES = new URL('../../../../../sql/migrations/', import.meta.url);
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const P = 'tusrdb_';
/** As tabelas que a parte (b) do RH lê e grava (docs/porte-rh.md §26). */
const TABELAS_DA_PARTE_B = new Set([
  'rh_expirations',
  'rh_expiration_history',
  'rh_schedules',
  'rh_vacations',
  'rh_shift_templates',
  'rh_shifts',
  'rh_vaccines',
  'rh_employee_vaccines',
  'rh_vaccine_requests',
  'rh_requests',
]);

interface Linha {
  tabela: string;
  privilegios: string;
  origem: OrigemDoPrivilegio;
}

/**
 * Os CREATE VIEW de webapp-visoes.sql, sem os comentários, um por item (como
 * o provisionar.sh os aplica). Com a trava MAIL_LOCK (o padrão do VPS), sem a
 * linha das chaves do SMTP — o mesmo que webapp_visoes_sql do lib/webapp.sh.
 */
function sqlDasVisoes(trava = true): string[] {
  return readFileSync(VISOES, 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .filter((l) => !trava || !l.includes('-- só com MAIL_LOCK=0'))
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
    // uma linha por tabela; a "migracao-do-d" é a única que repete a tabela (V6)
    const principais = lista.filter((l) => l.origem !== 'migracao-do-d');
    expect(new Set(principais.map((l) => l.tabela)).size).toBe(principais.length);
    const doD = lista.filter((l) => l.origem === 'migracao-do-d');
    expect(new Set(doD.map((l) => l.tabela)).size).toBe(doD.length);
  });

  it('origem "migracao-do-d" (etapa 11, V6): só o que nasce numa migração de sql/migrations/node/, de tabela do schema', () => {
    const doD = lista.filter((l) => l.origem === 'migracao-do-d');
    expect(doD.map((l) => l.tabela)).toEqual(['rh_schedules']);
    const textoDoD = readdirSync(new URL('node/', MIGRACOES))
      .filter((f) => f.endsWith('.sql'))
      .map((f) => readFileSync(new URL(`node/${f}`, MIGRACOES), 'utf8'))
      .join('\n');
    // o CREATE TABLE da tabela no sql/ do PHP (schema.sql e sql/modules), que não tem as do D
    const sqlDoPhp = [
      '../schema.sql',
      ...readdirSync(new URL('../modules/', MIGRACOES)).map((f) => `../modules/${f}`),
    ]
      .filter((f) => f.endsWith('.sql'))
      .map((f) => readFileSync(new URL(f, MIGRACOES), 'utf8'))
      .join('\n');
    const criacao = (t: string) =>
      new RegExp(`CREATE TABLE (?:IF NOT EXISTS )?\`?${t}\`? \\(([^]*?)\\) ENGINE`).exec(sqlDoPhp)?.[1] ?? '';
    for (const l of doD) {
      expect(tabelasDrizzle, l.tabela).toContain(l.tabela);
      const cols = colunasCitadas(l.privilegios);
      expect(cols.length, `${l.tabela}: a linha do D é por coluna`).toBeGreaterThan(0);
      for (const c of cols) {
        expect(textoDoD, `${l.tabela}.${c} nasce numa migração do D`).toMatch(new RegExp(`\\b${c}\\b`));
        expect(criacao(l.tabela), `CREATE TABLE ${l.tabela} no sql/ do PHP`).not.toBe('');
        expect(criacao(l.tabela), `${l.tabela}.${c} não está no sql/ do PHP`).not.toMatch(
          new RegExp(`^\\s*\`?${c}\`?\\s`, 'm'),
        );
      }
    }
    // a 002 (vacation_id): o bloco de férias é criado com ela e achado por ela; ninguém a altera
    expect(juntarPorTabela(doD).get('rh_schedules')).toEqual({
      SELECT: ['vacation_id'],
      INSERT: ['vacation_id'],
    });
  });

  it('o checkup não procura as tabelas do schema que a lista deixa sem acesso ("-") (rev3-02)', () => {
    const semAcesso = lista
      .filter((l) => l.origem === 'drizzle' && l.privilegios === '-')
      .map((l) => l.tabela)
      .sort();
    expect([...TABELAS_FORA_DO_NODE].sort()).toEqual(semAcesso);
    expect(tabelasEsperadas()).toEqual(tabelasDrizzle.filter((t) => !semAcesso.includes(t)));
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
      'unificar_webapp_redefinicoes',
      'unificar_webapp_configuracoes',
      'unificar_webapp_auditoria_vencida',
      'unificar_webapp_fila_vencida',
      'unificar_webapp_historico_doc_vencido',
      // parte (c) do RH, revisão 2 (seg2-04): a anonimização apaga a fila da pessoa
      'unificar_webapp_fila_anonimizada',
    ]);
  });

  it('núcleo: settings só por leitura direta, a auditoria sem os detalhes, a fila sem reescrever a mensagem', () => {
    const daLista = juntarPorTabela(lista);
    expect(daLista.get('settings')).toEqual({ SELECT: 'tabela' });
    expect(daLista.get('unificar_webapp_configuracoes')).toEqual({
      SELECT: ['setting_key'],
      INSERT: ['setting_key', 'setting_value'],
      UPDATE: ['setting_key', 'setting_value'],
      DELETE: 'tabela',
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
    // fid2-02: o histórico de documentos também só sai pela visão (piso de 365 dias)
    expect(daLista.get('doc_document_history')!.DELETE).toBeUndefined();
  });

  it('Conta e Administração: o Node não cria nem promove administrador, e o resto é por coluna', () => {
    const daLista = juntarPorTabela(lista);
    const users = daLista.get('users')!;
    for (const c of ['is_admin', 'two_factor_secret', 'two_factor_enabled', 'id'])
      expect(users.INSERT, `users INSERT(${c})`).not.toContain(c);
    expect(users.UPDATE).toEqual(['last_login_at']);
    expect(users.DELETE).toBeUndefined();
    const contas = daLista.get('unificar_webapp_contas')!;
    expect(contas.UPDATE).not.toContain('is_admin');
    expect(contas.DELETE).toBeUndefined();
    expect(contas.INSERT).toBeUndefined();
    // o pedido de senha: lê, só marca como usado e apaga na tabela; grava o
    // resumo só pela visão, que não aceita administrador (carga_deploy2-02)
    expect(daLista.get('password_resets')).toEqual({
      SELECT: ['id', 'user_id', 'token_hash', 'expires_at', 'used_at', 'created_at'],
      UPDATE: ['used_at'],
      DELETE: 'tabela',
    });
    expect(daLista.get('unificar_webapp_redefinicoes')).toEqual({
      INSERT: ['user_id', 'token_hash', 'expires_at'],
    });
    expect(daLista.get('mail_tests')!.SELECT).not.toContain('user_id');
    expect(daLista.get('schema_migrations')).toEqual({ SELECT: ['filename', 'applied_at', 'notes'] });
    for (const t of ['user_group_members', 'permission_grants'])
      expect(daLista.get(t)!.UPDATE, `${t} sem UPDATE`).toBeUndefined();
    // a visão de configurações com a trava não tem as chaves do SMTP; sem ela, tem
    const comTrava = sqlDasVisoes(true).join('\n');
    const semTrava = sqlDasVisoes(false).join('\n');
    expect(comTrava).not.toContain("'mail.host'");
    expect(semTrava).toContain("'mail.host'");
    for (const proibida of ['security.', 'cron.executor']) expect(semTrava).not.toContain(proibida);
    // Aparência (etapa 11, virada.md V7): a marca grava pela visão
    expect(comTrava).toContain("setting_key LIKE 'brand.%'");
  });

  it('só concede SELECT, INSERT, UPDATE e DELETE (nada de DDL, GRANT ou FILE)', () => {
    for (const l of lista) {
      expect(ORIGENS).toContain(l.origem);
      if (l.privilegios !== '-') expect(() => privilegiosSql(l.privilegios)).not.toThrow();
    }
    expect(() => privilegiosSql('SELECT,DROP')).toThrow();
    expect(() => privilegiosSql('ALL')).toThrow();
    expect(privilegiosSql('SELECT(is_active,deleted_at)')).toBe('SELECT (`is_active`, `deleted_at`)');
  });

  it('toda coluna citada existe na tabela do schema Drizzle (um erro de digitação derrubaria o GRANT no VPS)', () => {
    for (const l of lista) {
      if ((l.origem !== 'drizzle' && l.origem !== 'migracao-do-d') || l.privilegios === '-') continue;
      for (const [op, cols] of Object.entries(porOperacao(l.privilegios))) {
        if (cols === 'tabela') continue;
        for (const c of cols)
          expect(colunasDoSchema.get(l.tabela)?.has(c), `${l.tabela} ${op}(${c})`).toBe(true);
        expect(new Set(cols).size, `${l.tabela} ${op}: coluna repetida`).toBe(cols.length);
      }
    }
  });

  it('Documentos: só por coluna, sem exclusão física onde ela é lógica, sem reescrever a história', () => {
    const daLista = juntarPorTabela(lista);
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
    // Parte 2 (porte-documentos-parte2.md §8): por coluna, sem exclusão física
    // onde ela é lógica, e a unidade e o autor do indicador não mudam.
    for (const t of ['doc_indicators', 'doc_indicator_variables', 'doc_indicator_data', 'doc_indicator_data_values', 'doc_indicator_actions'])
      for (const [op, cols] of Object.entries(daLista.get(t) ?? {}))
        if (op !== 'DELETE') expect(cols, `${t} ${op} por coluna`).not.toBe('tabela'); // prettier-ignore
    for (const t of ['doc_indicators', 'doc_indicator_data', 'doc_indicator_actions'])
      expect(daLista.get(t)?.DELETE, `${t} sem DELETE`).toBeUndefined();
    for (const c of ['id', 'hospital_id', 'created_by', 'created_at'])
      expect(daLista.get('doc_indicators')!.UPDATE).not.toContain(c);
    expect(daLista.get('doc_indicator_actions')!.UPDATE).toEqual([
      'status', 'updated_at', 'completed_at', 'verification', 'verified_at', 'indicator_id',
    ]); // prettier-ignore
  });

  it('carga1-04: Planejamento por coluna, sem DELETE onde a exclusão é lógica, sem regravar quem criou', () => {
    const daLista = juntarPorTabela(lista);
    const tabelas = ['plan_templates', 'plan_plans', 'plan_plan_items', 'plan_boards', 'plan_board_members',
      'plan_board_columns', 'plan_board_cards', 'plan_card_comments', 'plan_diagrams', 'plan_diagram_versions']; // prettier-ignore
    for (const t of tabelas) {
      const ops = daLista.get(t) ?? {};
      expect(Object.keys(ops).length, `${t} com privilégios (não "-")`).toBeGreaterThan(0);
      for (const [op, cols] of Object.entries(ops))
        if (op !== 'DELETE') expect(cols, `${t} ${op} por coluna`).not.toBe('tabela');
      const upd = ops.UPDATE;
      if (Array.isArray(upd))
        for (const c of ['id', 'created_by', 'created_at', 'template_id'])
          expect(upd, `${t} UPDATE ${c}`).not.toContain(c);
    }
    for (const t of ['plan_plans', 'plan_diagrams', 'plan_diagram_versions', 'plan_card_comments'])
      expect(daLista.get(t)?.DELETE, `${t} sem DELETE`).toBeUndefined();
    for (const t of ['plan_diagram_versions', 'plan_card_comments', 'plan_board_members'])
      expect(daLista.get(t)?.UPDATE, `${t} sem UPDATE`).toBeUndefined();
  });

  it('Enfermagem (carga1-04/05): só por coluna, sem ler quem gravou, tentativas só acrescentadas', () => {
    const daLista = juntarPorTabela(lista);
    const todas = (t: string) => [...colunasDoSchema.get(t)!].sort();
    for (const t of ['enf_cirurgias', 'enf_tentativas', 'enf_procedimentos', 'enf_medicos']) {
      const ops = daLista.get(t)!;
      expect(ops.SELECT, `${t}: a rota lê`).toBeDefined();
      for (const [op, cols] of Object.entries(ops))
        if (op !== 'DELETE') expect(cols, `${t} ${op} por coluna`).not.toBe('tabela');
    }
    const cir = daLista.get('enf_cirurgias')!;
    // o INSERT do Drizzle cita todas as colunas (DEFAULT nas que não recebem valor)
    expect([...(cir.INSERT as string[])].sort()).toEqual(todas('enf_cirurgias'));
    for (const c of ['created_by', 'created_at', 'updated_at']) expect(cir.SELECT).not.toContain(c);
    for (const c of ['id', 'created_by', 'created_at', 'updated_at']) expect(cir.UPDATE).not.toContain(c);
    expect(cir.DELETE).toBe('tabela');
    const ten = daLista.get('enf_tentativas')!;
    expect([...(ten.INSERT as string[])].sort()).toEqual(todas('enf_tentativas'));
    expect(ten.UPDATE).toBeUndefined();
    expect(ten.DELETE).toBeUndefined();
    expect(ten.SELECT).not.toContain('created_by');
    // INSERT … ON DUPLICATE KEY UPDATE exige UPDATE em todas as colunas do INSERT
    const proc = daLista.get('enf_procedimentos')!;
    for (const c of proc.INSERT as string[]) expect(proc.UPDATE, `UPDATE(${c})`).toContain(c);
    // …e SELECT nas colunas que o UPDATE lê por VALUES()
    for (const c of ['protese_padrao', 'prazo_padrao']) expect(proc.SELECT, `SELECT(${c})`).toContain(c);
    expect(daLista.get('enf_medicos')).toEqual({
      SELECT: ['id', 'nome', 'ativo', 'ordem'],
      INSERT: ['nome'],
      UPDATE: ['ativo'],
      DELETE: 'tabela',
    });
  });

  it('Comunicação: só por coluna, sem DELETE onde não há exclusão física, sem reescrever autor, canal ou data', () => {
    const daLista = juntarPorTabela(lista);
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

  it('RH (parte a): por coluna, sem ler o IP de quem assinou, sem reescrever a história nem o autor', () => {
    const daLista = juntarPorTabela(lista);
    // As tabelas que a parte (b) lê e grava seguem a §26 (o teste seguinte); as regras daqui são as da parte (a).
    const rh = lista.filter(
      (l) =>
        l.tabela.startsWith('rh_') &&
        !TABELAS_FORA_DO_NODE.includes(l.tabela) &&
        !TABELAS_DA_PARTE_B.has(l.tabela),
    );
    for (const l of rh) {
      expect(l.privilegios, `${l.tabela} com privilégios (não "-")`).not.toBe('-');
      for (const [op, cols] of Object.entries(daLista.get(l.tabela)!))
        if (op !== 'DELETE') expect(cols, `${l.tabela} ${op} por coluna`).not.toBe('tabela');
      const upd = daLista.get(l.tabela)!.UPDATE;
      // A única exceção: a resposta identificada da pesquisa, que a
      // anonimização desliga sorteando o id e truncando created_at ao dia da
      // pesquisa (parte c, revisão 1, seg1-06) — conferida logo abaixo.
      const desligaResposta = l.tabela === 'rh_survey_responses';
      if (Array.isArray(upd))
        for (const c of ['id', 'created_by', 'created_at', 'uploaded_by'])
          if (!desligaResposta || !['id', 'created_at'].includes(c))
            expect(upd, `${l.tabela} UPDATE ${c}`).not.toContain(c);
      // a ficha não muda de dono (o vínculo conta ↔ funcionário é o único que troca de funcionário)
      if (Array.isArray(upd) && l.tabela !== 'rh_user_profile')
        expect(upd, `${l.tabela} UPDATE employee_id`).not.toContain('employee_id');
    }
    expect([...(daLista.get('rh_survey_responses')!.UPDATE as string[])].sort()).toEqual(
      ['answer', 'created_at', 'id', 'user_id'].sort(),
    );
    expect(daLista.get('rh_survey_participations')!.UPDATE).toEqual(['completed_at']);
    // o IP e o navegador de quem assinou: só gravados
    const ass = daLista.get('rh_digital_signatures')!;
    expect(ass.SELECT).not.toContain('signer_ip');
    expect(ass.SELECT).not.toContain('signer_user_agent');
    expect(ass.INSERT).toContain('signer_ip');
    // a história da ficha e os atestados não se apagam pelo Node (vencimentos e agenda: parte b, §26)
    for (const t of ['rh_employee_records', 'rh_medical_certificates', 'rh_user_profile'])
      expect(daLista.get(t)?.DELETE, `${t} sem DELETE`).toBeUndefined(); // prettier-ignore
    // trocar salário, advertência, dependente e documento é apagar e lançar de novo (como o PHP)
    for (const t of ['rh_salary_history', 'rh_warnings', 'rh_employee_dependents', 'rh_employee_documents', 'rh_digital_signatures'])
      expect(daLista.get(t)?.UPDATE, `${t} sem UPDATE`).toBeUndefined(); // prettier-ignore
    // nenhuma tabela do RH ficou só no SQL à mão: as da parte (b) entraram no schema com a
    // especificação dela, as da (c) na etapa Deploy dela (teste abaixo) e as da (d) com a dela
    for (const l of lista.filter((x) => x.tabela.startsWith('rh_')))
      expect(l.origem, l.tabela).not.toBe('sql-opcional');
    // solicitações e brindes entraram no schema com a especificação da parte (d) (DR301)
    for (const t of ['rh_requests', 'rh_rewards', 'rh_reward_redemptions'])
      expect(lista.find((l) => l.tabela === t)?.origem, t).toBe('drizzle'); // prettier-ignore
    // as duas de vacina entraram no schema com a especificação da parte (b):
    // "drizzle"; o que a anonimização estendida e os órfãos pedem continua lá
    for (const c of ['file_path', 'file_original_name', 'batch', 'manufacturer', 'notes', 'reason'])
      expect(daLista.get('rh_employee_vaccines')!.UPDATE, c).toContain(c);
    for (const c of ['message', 'employee_note', 'status', 'closed_at'])
      expect(daLista.get('rh_vaccine_requests')!.UPDATE, c).toContain(c);
    for (const t of ['rh_employee_vaccines', 'rh_vaccine_requests'])
      expect(lista.find((l) => l.tabela === t)?.origem, t).toBe('drizzle');
    // a rotina só LÊ as colunas de arquivo dessas tabelas (referência dos órfãos, U3)
    // Parte (c) (docs/porte-rh-parte-c.md §8): as linhas que a limpeza já usava foram estendidas.
    expect(daLista.get('rh_candidates')!.SELECT).toEqual(expect.arrayContaining(['resume_path']));
    expect(daLista.get('rh_announcements')!.SELECT).toEqual(
      expect.arrayContaining(['attachment_path', 'image_path']),
    );
    // parte (d): início — o catálogo dos brindes é gravado pela API da parte (d) (RHD31, RHD32, RHD35)
    expect(daLista.get('rh_rewards')!.SELECT).toContain('image_path');
    expect(daLista.get('rh_rewards')!.UPDATE).not.toContain('created_by');
    // parte (d): fim
  });

  // parte (d): início
  it('RH (parte d, §8): solicitações e resgates sem reescrever autor, funcionário nem custo; resgate não se apaga', () => {
    const daLista = juntarPorTabela(lista);
    const sol = daLista.get('rh_requests')!;
    for (const c of ['employee_id', 'type', 'vacation_id', 'requested_by', 'created_at'])
      expect(sol.UPDATE, `rh_requests.${c}`).not.toContain(c);
    expect(sol.DELETE).toBeUndefined();
    const res = daLista.get('rh_reward_redemptions')!;
    for (const c of ['reward_id', 'employee_id', 'points_spent', 'created_at'])
      expect(res.UPDATE, `rh_reward_redemptions.${c}`).not.toContain(c);
    expect(res.DELETE).toBeUndefined();
    // o brinde sem resgates é apagado (RHD32); o autor do cadastro não se reescreve
    expect(daLista.get('rh_rewards')!.DELETE).toBeDefined();
    for (const c of ['name', 'points_cost', 'stock', 'active', 'image_path'])
      expect(daLista.get('rh_rewards')!.UPDATE, `rh_rewards.${c}`).toContain(c);
  });
  // parte (d): fim

  it('RH (parte b, §26): sem reescrever id, autor nem data de criação; histórico de renovação só acrescenta; modelos de turno só leitura', () => {
    const daLista = juntarPorTabela(lista);
    for (const t of TABELAS_DA_PARTE_B) {
      const l = lista.find((x) => x.tabela === t);
      expect(l, `${t} na lista`).toBeDefined();
      expect(l!.privilegios, `${t} com privilégios`).not.toBe('-');
      const ops = daLista.get(t)!;
      // SELECT também por coluna desde a etapa 6b (Deploy, porte-rh.md §31)
      for (const [op, cols] of Object.entries(ops))
        if (op !== 'DELETE') expect(cols, `${t} ${op} por coluna`).not.toBe('tabela');
      // as datas de alteração da linha nenhuma tela nem a rotina lê
      expect(ops.SELECT, `${t} SELECT updated_at`).not.toContain('updated_at');
      const upd = ops.UPDATE;
      if (Array.isArray(upd))
        for (const c of [
          'id',
          'created_by',
          'created_at',
          'requested_by',
          'renewed_by',
          'submitted_by_employee',
        ])
          expect(upd, `${t} UPDATE ${c}`).not.toContain(c);
    }
    expect(daLista.get('rh_expiration_history')!.UPDATE).toBeUndefined();
    expect(daLista.get('rh_expiration_history')!.DELETE).toBeUndefined();
    expect(daLista.get('rh_shift_templates')).toEqual({
      SELECT: ['id', 'name', 'work_hours', 'rest_hours', 'color', 'active'],
    });
    // a vacinação lê com lista explícita (vacinas/servico.ts), sem as fontes do
    // catálogo nem as datas de criação; o histórico de renovação e as
    // solicitações mostram a data (created_at fica nelas)
    expect(daLista.get('rh_vaccines')!.SELECT).not.toContain('sources');
    for (const t of ['rh_vaccines', 'rh_employee_vaccines', 'rh_expirations', 'rh_schedules', 'rh_vacations', 'rh_shifts'])
      expect(daLista.get(t)!.SELECT, `${t} SELECT created_at`).not.toContain('created_at'); // prettier-ignore
    expect(daLista.get('rh_expirations')!.SELECT).not.toContain('renewed');
    for (const t of ['rh_expiration_history', 'rh_vaccine_requests'])
      expect(daLista.get(t)!.SELECT, `${t} SELECT created_at`).toContain('created_at'); // prettier-ignore
    // a chave do catálogo nasce na criação e não muda (DR126)
    expect(daLista.get('rh_vaccines')!.UPDATE).not.toContain('key');
    // o pedido de férias e a decisão; rh_requests declarada no Drizzle pela parte (d) (DR301)
    expect(lista.find((l) => l.tabela === 'rh_requests')?.origem).toBe('drizzle');
    expect(daLista.get('rh_requests')!.DELETE).toBeUndefined();
    // a rotina reserva as marcas de aviso (XR104)
    for (const c of ['notified_at', 'notified_expired_at'])
      expect(daLista.get('rh_expirations')!.UPDATE).toContain(c);
    for (const c of ['alert_notified_at', 'expired_notified_at'])
      expect(daLista.get('rh_employee_vaccines')!.UPDATE).toContain(c);
  });

  // parte (c) do RH: início (docs/porte-rh-parte-c.md §8 e §16)
  it('RH (parte c): tabelas do schema Drizzle, por coluna, e o canal de denúncias só com o que a abertura, a consulta e a comissão usam', () => {
    const daLista = juntarPorTabela(lista);
    // as 16 tabelas da parte (c) estão no objeto `schema` (o checkup e a lista as percorrem)
    for (const t of TABELAS_RH_PARTE_C) expect(tabelasDrizzle, t).toContain(t);
    for (const t of TABELAS_RH_PARTE_C) {
      const l = lista.find((x) => x.tabela === t);
      expect(l?.origem, `${t} (schema Drizzle desde a etapa Deploy)`).toBe('drizzle');
      for (const [op, cols] of Object.entries(daLista.get(t)!))
        if (op !== 'DELETE') expect(cols, `${t} ${op} por coluna`).not.toBe('tabela');
    }
    const canal = daLista.get('rh_complaints')!;
    const msgs = daLista.get('rh_complaint_messages')!;
    // nada se apaga nem se reescreve na abertura: só a apuração da comissão muda
    expect(canal.DELETE).toBeUndefined();
    expect(msgs.DELETE).toBeUndefined();
    expect(msgs.UPDATE).toBeUndefined();
    expect([...(canal.UPDATE as string[])].sort()).toEqual(
      // updated_at gravado com a hora cheia (revisão 1, seg1-03): sem ele o ON UPDATE punha o segundo
      [
        'closed_at',
        'handled_by',
        'internal_notes',
        'response',
        'responded_at',
        'status',
        'updated_at',
      ].sort(),
    );
    // a abertura não grava quem abriu: o schema não tem IP, navegador nem usuário
    for (const c of canal.INSERT as string[]) expect(c).not.toMatch(/ip|agent|user|handled_by/);
    expect(msgs.INSERT).toContain('user_id'); // só a mensagem da comissão leva quem respondeu
    // o anexo e o protocolo nunca mudam pelo Node
    for (const c of ['protocol', 'key_hash', 'body', 'attachment_path', 'attachment_name', 'created_at'])
      expect(canal.UPDATE, `rh_complaints UPDATE ${c}`).not.toContain(c);
    // as linhas de controle da candidatura pública guardam o IP, que só a limpeza e o teto leem
    expect(daLista.get('rh_public_submissions')!.INSERT).toContain('ip_address');
  });
  // parte (c) do RH: fim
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
  async function aplicarLista(sem: string[] = [], trava = true): Promise<void> {
    const db = raiz.deps.banco.db;
    const [existentes] = (await db.execute(
      sql`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ${BANCO}`,
    )) as unknown as [{ t: string }[]];
    const nomes = new Set(existentes.map((e) => e.t));
    const [cols] = (await db.execute(
      sql`SELECT CONCAT(table_name, '.', column_name) AS c FROM information_schema.columns WHERE table_schema = ${BANCO}`,
    )) as unknown as [{ c: string }[]];
    const colunas = new Set(cols.map((c) => c.c));
    // as visões antes dos GRANT, como o webapp_sql_privilegios (pdf2-04)
    for (const comando of sqlDasVisoes(trava)) await db.execute(sql.raw(comando));
    for (const v of VISOES_CRIADAS) nomes.add(v);
    await db.execute(sql.raw(`REVOKE ALL PRIVILEGES, GRANT OPTION FROM '${usuarioBanco}'@'localhost'`));
    for (const l of lerLista()) {
      if (l.privilegios === '-' || sem.includes(l.tabela) || !nomes.has(l.tabela)) continue;
      // "migracao-do-d" (V6): só com a tabela e as colunas já criadas (o modo "auto")
      if (
        l.origem === 'migracao-do-d' &&
        !colunasCitadas(l.privilegios).every((c) => colunas.has(`${l.tabela}.${c}`))
      )
        continue;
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
        MIGRACOES_DIR: fileURLToPath(MIGRACOES),
        BACKUP_ESTADO: join(pastas.uploads, '..', 'estado-backup.json'),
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
    // O banco do PHP tem ~140 tabelas, e a lista cresce a cada módulo que
    // passa ao Node: com o RH parte (a) (junção da etapa 6a) ficaram 48 de
    // fora, e o piso de 50 de antes deixou de valer; com a parte (d) do RH e
    // o Meu espaço (junção da etapa 8) ficaram 20 (as do chat, de Documentos
    // e da Manutenção que o app não usa, e user_module_access), e o piso de
    // 20 também. O piso só confere que a lista não cobre o banco inteiro; a
    // recusa é conferida nas 40 primeiras.
    expect(fora.length).toBeGreaterThan(10);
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
    for (const chave of ['mail.host', 'security.session_epoch', 'cron.executor', 'cron.secret']) {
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
      ['SELECT user_id FROM mail_tests LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
      ["UPDATE mail_tests SET to_email = 'x@example.com' WHERE id = 0", 'ER_COLUMNACCESS_DENIED_ERROR'],
      ["UPDATE password_resets SET token_hash = 'x' WHERE id = 0", 'ER_COLUMNACCESS_DENIED_ERROR'],
      ['UPDATE password_resets SET expires_at = NOW() WHERE id = 0', 'ER_COLUMNACCESS_DENIED_ERROR'],
      ["DELETE FROM settings WHERE setting_key = 'security.session_epoch'", 'ER_TABLEACCESS_DENIED_ERROR'],
      ["INSERT INTO schema_migrations (filename) VALUES ('999_x.sql')", 'ER_TABLEACCESS_DENIED_ERROR'],
      ['UPDATE user_group_members SET group_id = 0 WHERE user_id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
      ['UPDATE permission_grants SET allowed = 1 WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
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
        // Parte 2: exclusão lógica (sem DELETE), a unidade e o autor não mudam,
        // a ação não é reescrita e só a parte 2 lê as tabelas dela.
        ['DELETE FROM doc_indicators WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
        ['DELETE FROM doc_indicator_data WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
        ['DELETE FROM doc_indicator_actions WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
        ['UPDATE doc_indicators SET hospital_id = 2 WHERE id = 0', 'ER_COLUMNACCESS_DENIED_ERROR'],
        ['UPDATE doc_indicators SET created_by = NULL WHERE id = 0', 'ER_COLUMNACCESS_DENIED_ERROR'],
        ["UPDATE doc_indicator_actions SET title = 'x' WHERE id = 0", 'ER_COLUMNACCESS_DENIED_ERROR'],
        ['UPDATE doc_indicator_data SET indicator_id = 1 WHERE id = 0', 'ER_COLUMNACCESS_DENIED_ERROR'],
        ['UPDATE doc_indicator_data_values SET value = 1 WHERE id = 0', 'ER_TABLEACCESS_DENIED_ERROR'],
        ['SELECT root_cause FROM doc_indicator_actions LIMIT 1', 'ER_COLUMNACCESS_DENIED_ERROR'],
        ['SELECT COUNT(*) FROM doc_indicator_imports', 'ER_TABLEACCESS_DENIED_ERROR'],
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
    // web2-01: o "Meu perfil" sabe antes do envio que a conta é só do comando
    // (gravacaoBloqueada, como a "Senha e 2FA"); a conta comum, não.
    const pa = await restrito.app.inject({ method: 'GET', url: `${API}/conta/perfil`, ...comSessao(sa) });
    expect(pa.json()).toMatchObject({ gravacaoBloqueada: true });
    const sga = await restrito.app.inject({ method: 'GET', url: `${API}/conta/seguranca`, ...comSessao(sa) });
    expect(sga.json()).toMatchObject({ gravacaoBloqueada: true });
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
    const pc = await restrito.app.inject({ method: 'GET', url: `${API}/conta/perfil`, ...comSessao(sc) });
    expect(pc.json()).toMatchObject({ gravacaoBloqueada: false });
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

  it('RH (parte a) com esse usuário: o percurso inteiro, a rotina rh-rotina e as recusas', async () => {
    const db = raiz.deps.banco.db;
    const PRH = `${P}rh_`;
    const [ativo] = (await db.execute(sql`SELECT active FROM modules WHERE slug = 'rh'`)) as unknown as [
      { active: number }[],
    ];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'rh', true);
    try {
      await limparPercursoRh(db, PRH);
      const hash = await gerarHashSenha('Senha@Forte1');
      await criarUsuario(db, { username: `${P}rhadm`, hash, admin: true, email: `${P}rhadm@example.com` });
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${P}rhadm`, 'Senha@Forte1')).sessao as Sessao;
      const { anonimizado } = await percorrerRh({
        app: restrito.app,
        raiz: db,
        sessao,
        prefixo: PRH,
        cpfBase: 70,
      });
      const [anon] = (await db.execute(
        sql`SELECT anonymized_at AS a FROM rh_employees WHERE id = ${anonimizado}`,
      )) as unknown as [{ a: string | null }[]];
      expect(anon[0]?.a).toBeTruthy();
      // a rotina com esse usuário: notificação lida antiga, rate-limit antigo e um órfão
      await definirSettings(db, {
        'cron.executor': 'node',
        'cleanup.enabled': '1',
        'cleanup.notifications_days': '30',
      });
      await db.execute(
        sql`INSERT INTO notifications (user_id, module, type, title, message, read_at, created_at)
            SELECT id, 'rh', 'info', 't', 'm', NOW(), NOW() - INTERVAL 400 DAY FROM users WHERE username = ${`${P}rhadm`}`,
      );
      await db.execute(
        sql`INSERT INTO rh_public_submissions (ip_address, submitted_at) VALUES ('192.0.2.70', NOW() - INTERVAL 40 DAY)`,
      );
      const orfao = join(pastasMan.storage, 'uploads', 'rh', 'documents', `${'b'.repeat(32)}_1700000000.pdf`);
      mkdirSync(join(orfao, '..'), { recursive: true });
      writeFileSync(orfao, 'x');
      utimesSync(orfao, new Date(2020, 1, 1), new Date(2020, 1, 1));
      const linhas: string[] = [];
      const codigo = await executarTarefa('rh-rotina', {
        banco: restrito.deps.banco,
        config: restrito.deps.config,
        modulos: MODULOS,
        saida: (l) => linhas.push(l),
      });
      const saida = linhas.join('\n');
      expect(codigo, saida).toBe(Nucleo.SAIDA_TAREFA.ok);
      expect(saida).toMatch(/Notificações antigas removidas: [1-9]/);
      expect(saida).toMatch(/Registros de rate-limit removidos: [1-9]/);
      expect(saida).toMatch(/Arquivos órfãos removidos: [1-9]/);
      expect(saida).not.toMatch(/suspensa|\[ERRO\]/);
      expect(existsSync(orfao)).toBe(false);
      // fora da lista: o IP de quem assinou, o canal de denúncias, reescrever o autor ou a história
      await expect(conexao.query('SELECT signer_ip FROM rh_digital_signatures LIMIT 1')).rejects.toThrow(
        /denied/,
      );
      // parte (c): o canal tem colunas próprias (teste seguinte); apagar denúncia continua fora
      await expect(conexao.query('DELETE FROM rh_complaints WHERE id = 0')).rejects.toThrow(/denied/);
      await expect(conexao.query('DELETE FROM rh_complaint_messages WHERE id = 0')).rejects.toThrow(/denied/);
      await expect(
        conexao.query('UPDATE rh_employee_documents SET uploaded_by = NULL WHERE id = 0'),
      ).rejects.toThrow(/denied/);
      await expect(conexao.query('DELETE FROM rh_employee_records WHERE id = 0')).rejects.toThrow(/denied/);
      await expect(conexao.query('DELETE FROM rh_medical_certificates WHERE id = 0')).rejects.toThrow(
        /denied/,
      );
      await expect(conexao.query('UPDATE rh_salary_history SET salary = 0 WHERE id = 0')).rejects.toThrow(
        /denied/,
      );
      // parte (b): sem reescrever o autor das férias, a chave do catálogo nem o histórico de renovação
      await expect(conexao.query('UPDATE rh_vacations SET created_by = NULL WHERE id = 0')).rejects.toThrow(
        /denied/,
      );
      await expect(conexao.query("UPDATE rh_vaccines SET `key` = 'x' WHERE id = 0")).rejects.toThrow(
        /denied/,
      );
      await expect(conexao.query('DELETE FROM rh_expiration_history WHERE id = 0')).rejects.toThrow(/denied/);
      // conta de administrador continua fora do alcance (a visão não a enxerga; XR10/DR12)
      await expect(conexao.query("UPDATE users SET password_hash = 'x' WHERE id = 0")).rejects.toThrow(
        /denied/,
      );
    } finally {
      await definirSettings(db, {
        'cron.executor': null,
        'cleanup.enabled': null,
        'cleanup.notifications_days': null,
      });
      await limparPercursoRh(db, PRH);
      await db.execute(sql`DELETE FROM rh_public_submissions WHERE ip_address = '192.0.2.70'`);
      await db.execute(
        sql`DELETE FROM audit_log WHERE module = 'rh' AND user_id IN (SELECT id FROM users WHERE username = ${`${P}rhadm`})`,
      );
      if (estavaAtivo === false) await definirModuloAtivo(db, 'rh', false);
    }
  });

  it('RH (parte b) com esse usuário: vencimentos, agenda, férias, escalas, vacinação e a rotina com os avisos', async () => {
    const db = raiz.deps.banco.db;
    const PRB = `${P}rhb_`;
    const [ativo] = (await db.execute(sql`SELECT active FROM modules WHERE slug = 'rh'`)) as unknown as [
      { active: number }[],
    ];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'rh', true);
    try {
      await limparPercursoRhB(db, PRB);
      await limparPercursoRh(db, PRB);
      const hash = await gerarHashSenha('Senha@Forte1');
      await criarUsuario(db, { username: `${PRB}adm`, hash, admin: true, email: `${PRB}adm@example.com` });
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${PRB}adm`, 'Senha@Forte1')).sessao as Sessao;
      const f = await percorrerRhParteB({ app: restrito.app, raiz: db, sessao, prefixo: PRB, cpfBase: 80 });
      // A rotina com esse usuário: um vencimento na janela e uma dose vencida
      // (avisos, marcas reservadas, e-mail pela fila, renovação automática).
      await definirSettings(db, { 'cron.executor': 'node', 'mail.enabled': '1' });
      await db.execute(sql`
        INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days)
        VALUES (${f.funcionario}, 'outro', ${`${PRB}VencRotina`}, CURDATE() + INTERVAL 5 DAY, 30)`);
      const [vac] = (await db.execute(
        sql`SELECT id FROM rh_vaccines WHERE name = ${`${PRB}Vacina`}`,
      )) as unknown as [{ id: number }[]];
      await db.execute(sql`DELETE FROM rh_vaccine_requests WHERE employee_id = ${f.colega}`);
      await db.execute(sql`
        INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified)
        VALUES (${f.colega}, ${Number(vac[0]!.id)}, 'dose', 1, CURDATE() - INTERVAL 400 DAY, 1)`);
      const linhas: string[] = [];
      const codigo = await executarTarefa('rh-rotina', {
        banco: restrito.deps.banco,
        config: restrito.deps.config,
        modulos: MODULOS,
        saida: (l) => linhas.push(l),
      });
      const saida = linhas.join('\n');
      expect(codigo, saida).toBe(Nucleo.SAIDA_TAREFA.ok);
      expect(saida).toMatch(/vencimentos: próximos [1-9]/);
      expect(saida).toMatch(/com erro 0/);
      expect(saida).toMatch(/vacinas: avaliados [1-9]\d*, avisos [1-9]/);
      expect(saida).not.toContain(PRB);
      const [marca] = (await db.execute(
        sql`SELECT notified_at FROM rh_expirations WHERE title = ${`${PRB}VencRotina`}`,
      )) as unknown as [{ notified_at: string | null }[]];
      expect(marca[0]?.notified_at).toBeTruthy();
      const [fila] = (await db.execute(
        sql`SELECT COUNT(*) AS n FROM mail_queue WHERE subject LIKE ${`%${PRB}VencRotina%`}`,
      )) as unknown as [{ n: number }[]];
      expect(Number(fila[0]!.n)).toBeGreaterThan(0);
      const [renov] = (await db.execute(
        sql`SELECT COUNT(*) AS n FROM rh_vaccine_requests WHERE employee_id = ${f.colega} AND requested_by IS NULL AND status = 'aberta'`,
      )) as unknown as [{ n: number }[]];
      expect(Number(renov[0]!.n)).toBe(1);
    } finally {
      await definirSettings(db, { 'cron.executor': null, 'mail.enabled': null });
      await limparPercursoRhB(db, PRB);
      await limparPercursoRh(db, PRB);
      await db.execute(
        sql`DELETE FROM audit_log WHERE module = 'rh' AND user_id IN (SELECT id FROM users WHERE username = ${`${PRB}adm`})`,
      );
      if (estavaAtivo === false) await definirModuloAtivo(db, 'rh', false);
    }
  });

  // parte (c) do RH: início (docs/porte-rh-parte-c.md §8 e §16)
  it('RH (parte c) com esse usuário: comunicados, pesquisas, recrutamento, onboarding, aniversariantes, canal, anonimização e a rotina', async () => {
    const db = raiz.deps.banco.db;
    const PRC = `${P}rhc_`;
    const [ativo] = (await db.execute(sql`SELECT active FROM modules WHERE slug = 'rh'`)) as unknown as [
      { active: number }[],
    ];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'rh', true);
    try {
      await limparPercursoRhParteC(db, PRC);
      const hash = await gerarHashSenha('Senha@Forte1');
      await criarUsuario(db, { username: `${PRC}adm`, hash, admin: true, email: `${PRC}adm@example.com` });
      const contaFunc = await criarUsuario(db, {
        username: `${PRC}func`,
        hash,
        admin: false,
        email: `${PRC}funcc@example.com`,
      });
      await conceder(db, 'user', contaFunc, 'rh', ['my.view', 'announcements.view', 'surveys.view']);
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${PRC}adm`, 'Senha@Forte1')).sessao as Sessao;
      await limparTentativas(raiz.deps);
      const sessaoFunc = (await entrar(restrito.app, `${PRC}func`, 'Senha@Forte1')).sessao as Sessao;
      const { denuncia, funcionario, conta } = await percorrerRhParteC({
        app: restrito.app,
        raiz: db,
        sessao,
        prefixo: PRC,
        cpfBase: 80,
        funcionaria: { sessao: sessaoFunc, conta: contaFunc },
      });
      // a anonimização levou a pessoa das tabelas desta parte (DR205), da fila e dos avisos (seg2-04)
      const [achou] = (await db.execute(sql`
        SELECT 'leit' AS t FROM rh_announcement_reads WHERE user_id = ${conta}
        UNION ALL SELECT 'resp' FROM rh_survey_responses WHERE user_id = ${conta}
        UNION ALL SELECT 'cand' FROM rh_candidates WHERE email = ${`${PRC}funcc@example.com`}
        UNION ALL SELECT 'sub' FROM rh_public_submissions WHERE email = ${`${PRC}funcc@example.com`}
        UNION ALL SELECT 'fila' FROM mail_queue WHERE to_email = ${`${PRC}funcc@example.com`}
        UNION ALL SELECT 'aviso' FROM notifications WHERE message LIKE ${`%${PRC}Funcionaria C%`}`)) as unknown as [
        unknown[],
      ];
      expect(achou).toEqual([]);
      const [anon] = (await db.execute(
        sql`SELECT anonymized_at AS a FROM rh_employees WHERE id = ${funcionario}`,
      )) as unknown as [{ a: string | null }[]];
      expect(anon[0]?.a).toBeTruthy();
      // a rotina com esse usuário: o passo do canal (hora cheia encerrada) e o dos aniversários
      await db.execute(
        sql`UPDATE rh_complaints SET created_at = DATE_FORMAT(NOW() - INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00') WHERE id = ${denuncia}`,
      );
      await definirSettings(db, { 'cron.executor': 'node' });
      // sem o marcador de outro arquivo: o passo do canal olha as últimas 72 horas (carga1-03)
      await db.execute(sql`DELETE FROM settings WHERE setting_key = 'tarefas.rh-rotina.canal_ate_hora'`);
      const linhas: string[] = [];
      const codigo = await executarTarefa('rh-rotina', {
        banco: restrito.deps.banco,
        config: restrito.deps.config,
        modulos: MODULOS,
        saida: (l) => linhas.push(l),
      });
      const saida = linhas.join('\n');
      expect(codigo, saida).toBe(Nucleo.SAIDA_TAREFA.ok);
      expect(saida).toMatch(/canal: [1-9]\d* denúncia\(s\)/);
      expect(saida).toMatch(/aniversarios: \d+ aniversariante\(s\)/);
      expect(saida).not.toMatch(/\[ERRO\]|canal.*sem acesso/i);
      // fora da lista: apagar ou reescrever a abertura, apagar ou reescrever mensagem
      await expect(conexao.query('DELETE FROM rh_complaints WHERE id = 0')).rejects.toThrow(/denied/);
      await expect(conexao.query("UPDATE rh_complaints SET body = 'x' WHERE id = 0")).rejects.toThrow(
        /denied/,
      );
      await expect(conexao.query("UPDATE rh_complaints SET key_hash = 'x' WHERE id = 0")).rejects.toThrow(
        /denied/,
      );
      await expect(conexao.query("UPDATE rh_complaint_messages SET body = 'x' WHERE id = 0")).rejects.toThrow(
        /denied/,
      );
      await expect(conexao.query('DELETE FROM rh_survey_responses WHERE id = 0')).rejects.toThrow(/denied/);
    } finally {
      await definirSettings(db, { 'cron.executor': null });
      await db.execute(
        sql`DELETE FROM audit_log WHERE module = 'rh' AND user_id IN (SELECT id FROM users WHERE username LIKE ${`${PRC}%`})`,
      );
      await db.execute(
        sql`DELETE FROM audit_log WHERE module = 'rh' AND entity IN ('complaints', 'candidates') AND user_id IS NULL`,
      );
      await limparPercursoRhParteC(db, PRC);
      await db.execute(
        sql`DELETE FROM rh_public_submissions WHERE ip_address IN ('192.0.2.71', '127.0.0.1')`,
      );
      if (estavaAtivo === false) await definirModuloAtivo(db, 'rh', false);
    }
  });
  // parte (c) do RH: fim

  // parte (d): início
  it('RH (parte d) com esse usuário: Minha Área, solicitações, brindes (resgate com trava), painel e busca', async () => {
    const db = raiz.deps.banco.db;
    const PRD = `${P}rhd_`;
    const [ativo] = (await db.execute(sql`SELECT active FROM modules WHERE slug = 'rh'`)) as unknown as [
      { active: number }[],
    ];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'rh', true);
    try {
      await limparPercursoRhD(db, PRD);
      const hash = await gerarHashSenha('Senha@Forte1');
      const usuarioId = await criarUsuario(db, {
        username: `${PRD}adm`,
        hash,
        admin: true,
        email: `${PRD}adm@example.com`,
      });
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${PRD}adm`, 'Senha@Forte1')).sessao as Sessao;
      const f = await percorrerRhParteD({
        app: restrito.app,
        raiz: db,
        sessao,
        usuarioId,
        prefixo: PRD,
        cpf: 86,
      });
      // O que o percurso gravou com esse usuário: o resgate cancelado devolveu o ponto e o estoque.
      const [r] = (await db.execute(
        sql`SELECT status, score_id, response FROM rh_reward_redemptions WHERE id = ${f.resgate}`,
      )) as unknown as [{ status: string; score_id: number | null; response: string | null }[]];
      expect(r[0]).toEqual({ status: 'cancelada', score_id: null, response: 'Sem retirada' });
      const [b] = (await db.execute(
        sql`SELECT stock, active FROM rh_rewards WHERE id = ${f.brinde}`,
      )) as unknown as [{ stock: number; active: number }[]];
      expect(b[0]).toEqual({ stock: 2, active: 0 });
      const [s] = (await db.execute(
        sql`SELECT status, responded_by FROM rh_requests WHERE id = ${f.solicitacao}`,
      )) as unknown as [{ status: string; responded_by: number }[]];
      expect(s[0]).toEqual({ status: 'aprovada', responded_by: usuarioId });
      // O que fica de fora da lista é recusado: apagar resgate, reescrever o funcionário da solicitação.
      await expect(
        conexao.query('DELETE FROM rh_reward_redemptions WHERE id = ?', [f.resgate]),
      ).rejects.toMatchObject({ code: 'ER_TABLEACCESS_DENIED_ERROR' });
      await expect(
        conexao.query('UPDATE rh_requests SET employee_id = employee_id WHERE id = ?', [f.solicitacao]),
      ).rejects.toMatchObject({ code: 'ER_COLUMNACCESS_DENIED_ERROR' });
    } finally {
      await limparPercursoRhD(db, PRD);
      await db.execute(
        sql`DELETE FROM audit_log WHERE module = 'rh' AND user_id IN (SELECT id FROM users WHERE username = ${`${PRD}adm`})`,
      );
      if (estavaAtivo === false) await definirModuloAtivo(db, 'rh', false);
    }
  });
  // parte (d): fim

  it('carga1-04: Planejamento com esse usuário — planos, itens, quadros, cartões, colunas, diagramas, versões e modelos', async () => {
    const db = raiz.deps.banco.db;
    const PLA = `${API}/planejamento`;
    const [ativo] = (await db.execute(
      sql`SELECT active FROM modules WHERE slug = 'planejamento'`,
    )) as unknown as [{ active: number }[]];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'planejamento', true);
    const hash = await gerarHashSenha('Senha@Forte1');
    const admId = await criarUsuario(db, { username: `${P}plaadm`, hash, admin: true });
    const outroId = await criarUsuario(db, { username: `${P}plaoutro`, hash });
    const criados = { planos: [] as number[], quadros: [] as number[], diagramas: [] as number[], modelos: [] as number[] }; // prettier-ignore
    try {
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${P}plaadm`, 'Senha@Forte1')).sessao as Sessao;
      const pedir = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, corpo?: unknown) => {
        const r = await restrito.app.inject({
          method,
          url,
          ...comSessao(sessao, corpo === undefined ? {} : { 'content-type': 'application/json' }),
          ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
        });
        expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(200);
        return r;
      };
      // listas e painel
      for (const u of ['/painel', '/planos', '/quadros', '/diagramas', '/modelos'])
        await pedir('GET', `${PLA}${u}`);

      // plano, itens (adicionar, editar, mover, concluir, reordenar, excluir), status, arquivar e excluir
      const plano = (await pedir('POST', `${PLA}/planos`, { titulo: `${P}Plano`, descricao: 'Fictício' })).json<{ id: number }>().id; // prettier-ignore
      criados.planos.push(plano);
      const add = async (titulo: string, paiId: number | null, tipo: string) =>
        (await pedir('POST', `${PLA}/planos/${plano}/itens`, { titulo, paiId, tipo }))
          .json<{ itens: { id: number; titulo: string }[] }>()
          .itens.find((i) => i.titulo === titulo)!.id;
      const obj1 = await add(`${P}Objetivo 1`, null, 'objective');
      const obj2 = await add(`${P}Objetivo 2`, null, 'objective');
      const meta = await add(`${P}Meta`, obj1, 'goal');
      await pedir('PUT', `${PLA}/itens/${meta}`, { titulo: `${P}Meta editada`, descricao: 'x', como: 'y', onde: 'z', responsavelId: outroId, responsavelNome: '', inicio: '2026-01-05', prazo: '2026-02-05', custo: '10,50', status: 'in_progress', prioridade: 'high', progresso: 40, indicador: 'i' }); // prettier-ignore
      await pedir('POST', `${PLA}/itens/${meta}/concluir`, { concluido: true });
      await pedir('POST', `${PLA}/itens/${meta}/concluir`, { concluido: false });
      await pedir('POST', `${PLA}/itens/${obj1}/mover`, { direcao: 'down' });
      await pedir('POST', `${PLA}/planos/${plano}/itens/reordenar`, { paiId: null, ids: [obj1, obj2] });
      await pedir('DELETE', `${PLA}/itens/${obj2}`);
      await pedir('GET', `${PLA}/planos/${plano}`);
      await pedir('GET', `${PLA}/planos/${plano}/edicao`);
      await pedir('PUT', `${PLA}/planos/${plano}`, { titulo: `${P}Plano editado`, descricao: 'd', tipo: 'work_plan', status: 'active', setor: 'S', responsavelId: outroId, inicio: '2026-01-01', fim: '2026-12-31' }); // prettier-ignore
      await pedir('POST', `${PLA}/planos/${plano}/status`, { status: 'completed' });

      // quadro com membros, colunas, cartões (mover, checklist, comentário) e exclusão física
      const quadro = (await pedir('POST', `${PLA}/quadros`, { nome: `${P}Quadro`, privado: true, usaPontos: true, membros: [admId, outroId], planoId: plano, etiquetas: 'a, b' })).json<{ id: number }>().id; // prettier-ignore
      criados.quadros.push(quadro);
      await pedir('GET', `${PLA}/quadros/${quadro}/configuracao`);
      await pedir('PUT', `${PLA}/quadros/${quadro}`, { nome: `${P}Quadro editado`, descricao: 'd', tipo: 'scrum', privado: true, usaPontos: true, sprintDias: '14', sprintInicio: '2026-01-05', etiquetas: 'a', planoId: plano, membros: [admId] }); // prettier-ignore
      const estado = (await pedir('GET', `${PLA}/quadros/${quadro}`)).json<{ colunas: { id: number }[] }>();
      const [c1, c2] = estado.colunas;
      const nova = (await pedir('POST', `${PLA}/quadros/${quadro}/colunas`, { nome: `${P}Coluna`, cor: '#123456', wip: 2 }))
        .json<{ colunas: { id: number; nome: string }[] }>().colunas.find((c) => c.nome === `${P}Coluna`)!.id; // prettier-ignore
      await pedir('PUT', `${PLA}/colunas/${nova}`, {
        nome: `${P}Coluna feita`,
        cor: '#654321',
        wip: 0,
        concluida: true,
      });
      await pedir('POST', `${PLA}/quadros/${quadro}/colunas/reordenar`, { ids: [nova, c1!.id, c2!.id] });
      const cartao = (await pedir('POST', `${PLA}/quadros/${quadro}/cartoes`, { titulo: `${P}Cartão`, colunaId: c1!.id, pontos: 3, itemPlanoId: meta, checklist: [{ texto: 'passo', feito: false }] }))
        .json<{ cartoes: { id: number; titulo: string }[] }>().cartoes.find((c) => c.titulo === `${P}Cartão`)!.id; // prettier-ignore
      await pedir('PUT', `${PLA}/cartoes/${cartao}`, { titulo: `${P}Cartão editado`, colunaId: c1!.id, descricao: 'd', responsavelId: outroId, prioridade: 'high', prazo: '2026-03-01', cor: '#ff0000', etiquetas: 'a', checklist: [{ texto: 'passo', feito: false }] }); // prettier-ignore
      await pedir('POST', `${PLA}/cartoes/${cartao}/checklist/0`, { feito: true });
      await pedir('POST', `${PLA}/cartoes/${cartao}/comentarios`, { texto: 'Comentário fictício' });
      await pedir('GET', `${PLA}/cartoes/${cartao}`);
      await pedir('POST', `${PLA}/cartoes/${cartao}/mover`, { colunaId: nova, ids: [cartao] });
      await pedir('DELETE', `${PLA}/colunas/${nova}?moverPara=${c2!.id}`);
      const segundo = (await pedir('POST', `${PLA}/quadros/${quadro}/cartoes`, { titulo: `${P}Cartão 2`, colunaId: c1!.id }))
        .json<{ cartoes: { id: number; titulo: string }[] }>().cartoes.find((c) => c.titulo === `${P}Cartão 2`)!.id; // prettier-ignore
      await pedir('DELETE', `${PLA}/cartoes/${segundo}`);
      await pedir('POST', `${PLA}/quadros/${quadro}/arquivar`);
      await pedir('POST', `${PLA}/quadros/${quadro}/desarquivar`);
      await pedir('GET', `${PLA}/quadros/${quadro}/exclusao`);
      await pedir('DELETE', `${PLA}/quadros/${quadro}`, { confirmar: true });

      // diagrama: criar, salvar, propriedades, versões, restaurar, exportar, modelo e excluir (lógica)
      const diag = (await pedir('POST', `${PLA}/diagramas`, { titulo: `${P}Diagrama`, planoId: plano })).json<{ id: number }>().id; // prettier-ignore
      criados.diagramas.push(diag);
      await pedir('PUT', `${PLA}/diagramas/${diag}/desenho`, { versaoBase: 1, nota: 'n', dados: { nodes: [{ id: 'a', type: 'process', text: 'Etapa' }] } }); // prettier-ignore
      await pedir('PUT', `${PLA}/diagramas/${diag}/propriedades`, { titulo: `${P}Diagrama editado`, tipo: 'process', descricao: 'd', planoId: plano, publico: false }); // prettier-ignore
      await pedir('GET', `${PLA}/diagramas/${diag}/versoes`);
      await pedir('GET', `${PLA}/diagramas/${diag}/versoes/1`);
      await pedir('POST', `${PLA}/diagramas/${diag}/restaurar`, { versao: 1 });
      await pedir('GET', `${PLA}/diagramas/${diag}/exportar?formato=svg`);
      await pedir('GET', `${PLA}/diagramas`);
      const doDiagrama = (await pedir('POST', `${PLA}/diagramas/${diag}/modelo`, { nome: `${P}Modelo do diagrama`, descricao: 'm' })).json<{ id?: number }>(); // prettier-ignore
      if (doDiagrama.id) criados.modelos.push(doDiagrama.id);
      await pedir('DELETE', `${PLA}/diagramas/${diag}`);

      // modelos: criar, editar, duplicar, alternar e excluir
      const conteudo = JSON.stringify({
        kind: 'work_plan',
        items: [{ kind: 'objective', title: 'Objetivo do modelo' }],
      });
      const modelo = (await pedir('POST', `${PLA}/modelos`, { tipo: 'plan', nome: `${P}Modelo`, conteudo })).json<{ id: number }>().id; // prettier-ignore
      criados.modelos.push(modelo);
      await pedir('PUT', `${PLA}/modelos/${modelo}`, { tipo: 'plan', nome: `${P}Modelo editado`, descricao: 'd', icone: 'bi-star', ordem: 3, conteudo }); // prettier-ignore
      const copia = (await pedir('POST', `${PLA}/modelos/${modelo}/duplicar`)).json<{ id: number }>().id;
      criados.modelos.push(copia);
      await pedir('POST', `${PLA}/modelos/${modelo}/alternar`);
      await pedir('DELETE', `${PLA}/modelos/${copia}`);
      // plano a partir do modelo (itens copiados com esse usuário), arquivar e excluir (lógica)
      const doModelo = (await pedir('POST', `${PLA}/planos`, { titulo: `${P}Plano do modelo`, modeloId: modelo, modeloAplicado: modelo })).json<{ id: number }>().id; // prettier-ignore
      criados.planos.push(doModelo);
      await pedir('POST', `${PLA}/planos/${plano}/arquivar`);
      await pedir('POST', `${PLA}/planos/${plano}/desarquivar`);
      await pedir('DELETE', `${PLA}/planos/${plano}`);

      // o que ficou de fora: apagar plano ou diagrama de verdade, regravar quem criou, apagar versão ou comentário
      for (const [consulta, codigo] of [
        [`DELETE FROM plan_plans WHERE id = ${plano}`, 'ER_TABLEACCESS_DENIED_ERROR'],
        [`DELETE FROM plan_diagrams WHERE id = ${diag}`, 'ER_TABLEACCESS_DENIED_ERROR'],
        [`DELETE FROM plan_diagram_versions WHERE diagram_id = ${diag}`, 'ER_TABLEACCESS_DENIED_ERROR'],
        [`DELETE FROM plan_card_comments WHERE id = 0`, 'ER_TABLEACCESS_DENIED_ERROR'],
        [`UPDATE plan_plans SET created_by = ${outroId} WHERE id = ${plano}`, 'ER_COLUMNACCESS_DENIED_ERROR'],
        [
          `UPDATE plan_diagrams SET created_by = ${outroId} WHERE id = ${diag}`,
          'ER_COLUMNACCESS_DENIED_ERROR',
        ],
        [`UPDATE plan_boards SET template_id = NULL WHERE id = 0`, 'ER_COLUMNACCESS_DENIED_ERROR'],
        [
          `UPDATE plan_diagram_versions SET data = '{}' WHERE diagram_id = ${diag}`,
          'ER_TABLEACCESS_DENIED_ERROR',
        ],
      ] as const)
        await expect(conexao.query(consulta), consulta).rejects.toMatchObject({ code: codigo });
      const [linha] = (await db.execute(
        sql`SELECT deleted_at FROM plan_plans WHERE id = ${plano}`,
      )) as unknown as [{ deleted_at: string | null }[]];
      expect(linha[0]?.deleted_at).not.toBeNull();
    } finally {
      for (const id of criados.quadros) await db.execute(sql`DELETE FROM plan_boards WHERE id = ${id}`);
      for (const id of criados.diagramas) await db.execute(sql`DELETE FROM plan_diagrams WHERE id = ${id}`);
      await db.execute(sql`DELETE FROM plan_boards WHERE created_by = ${admId}`);
      await db.execute(sql`DELETE FROM plan_diagrams WHERE created_by = ${admId}`);
      await db.execute(sql`DELETE FROM plan_plans WHERE created_by = ${admId}`);
      await db.execute(sql`DELETE FROM plan_templates WHERE created_by = ${admId}`);
      await db.execute(sql`DELETE FROM notifications WHERE user_id IN (${admId}, ${outroId})`);
      await db.execute(sql`DELETE FROM audit_log WHERE user_id = ${admId}`);
      if (estavaAtivo === false) await definirModuloAtivo(db, 'planejamento', false);
    }
  });

  it('Conta e Administração (etapa 3) com esse usuário: contas comuns, ficha, grupos, módulos, configurações, e-mail, conta, sistema', async () => {
    const db = raiz.deps.banco.db;
    const A = Administracao;
    const M = A.MENSAGENS_ADMINISTRACAO;
    const settingsAntes = (await db.execute(
      sql`SELECT setting_key AS k, setting_value AS v FROM settings
           WHERE setting_key IN ('org_name','default_hospital_id','notifications.poll_active','notifications.poll_idle')
              OR setting_key LIKE 'mail.layout.%' OR setting_key LIKE 'mail.inbox.%'`,
    )) as unknown as [{ k: string; v: string | null }[]];
    const [modAntes] = (await db.execute(
      sql`SELECT label, custom_icon, sort_order, active, show_in_topbar FROM modules WHERE slug = 'intranet'`,
    )) as unknown as [Record<string, unknown>[]];
    const hash = await gerarHashSenha('Senha@Forte1');
    await criarUsuario(db, {
      username: `${P}etapa3adm`,
      hash,
      admin: true,
      email: `${P}etapa3adm@example.com`,
    });
    await limparTentativas(raiz.deps);
    const sessao = (await entrar(restrito.app, `${P}etapa3adm`, 'Senha@Forte1')).sessao as Sessao;
    const pedir = async (
      method: 'GET' | 'POST' | 'PUT' | 'DELETE',
      url: string,
      payload?: unknown,
      esperado = 200,
    ) => {
      const r = await restrito.app.inject({
        method,
        url: `${API}${url}`,
        ...comSessao(sessao, payload === undefined ? {} : { 'content-type': 'application/json' }),
        ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
      });
      expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
      return r;
    };
    try {
      // contas comuns: cria (troca obrigatória e data da senha no INSERT), edita, desativa
      const criada = await pedir('POST', '/admin/usuarios', {
        nome: 'Pessoa Ficticia Etapa3',
        usuario: `${P}etapa3comum`,
        email: `${P}etapa3comum@example.com`,
        senha: 'SenhaInicial9',
        ativo: true,
      });
      const idComum = criada.json<{ id: number }>().id;
      const grupo = await criarGrupo(db, `${P}grupoEtapa3`);
      await pedir('PUT', `/admin/usuarios/${idComum}`, {
        nome: 'Outra Pessoa Ficticia',
        usuario: `${P}etapa3comum`,
        email: `${P}etapa3comum@example.com`,
        senha: 'SenhaNova12345',
        ativo: true,
        grupos: [grupo],
      });
      const ficha = (await pedir('GET', `/admin/usuarios/${idComum}/permissoes`)).json<{
        modulos: { slug: string; marcadas: string[] }[];
      }>();
      const intra = ficha.modulos.find((m) => m.slug === 'intranet')!;
      await pedir('PUT', `/admin/usuarios/${idComum}/permissoes`, {
        marcadas: { intranet: ['documents.view'] },
        mostradas: { intranet: intra.marcadas },
      });
      // grupos: cria com membro e permissão, edita, apaga
      const g = (
        await pedir('POST', '/admin/grupos', {
          nome: `${P}GrupoNovoEtapa3`,
          descricao: 'fictício',
          membros: [idComum],
          marcadas: { intranet: ['documents.view'] },
        })
      ).json<{ id: number }>().id;
      await pedir('PUT', `/admin/grupos/${g}`, {
        nome: `${P}GrupoNovoEtapa3b`,
        membros: [],
        membrosMostrados: [idComum],
        marcadas: { intranet: [] },
        mostradas: { intranet: ['documents.view'] },
      });
      await pedir('DELETE', `/admin/grupos/${g}`);
      await pedir('POST', `/admin/usuarios/${idComum}/desativar`);
      const [u] = (await db.execute(
        sql`SELECT is_admin, active, force_password_change, password_changed_at, password_hash FROM users WHERE id = ${idComum}`,
      )) as unknown as [
        { is_admin: number; active: number; password_changed_at: string | null; password_hash: string }[],
      ];
      expect(u[0]).toMatchObject({ is_admin: 0, active: 0 });
      expect(u[0]!.password_changed_at).not.toBeNull();
      expect(await conferirSenha('SenhaNova12345', u[0]!.password_hash)).toBe(true);

      // módulos, configurações, e-mail (layout e caixa: as chaves apagadas pela visão)
      await pedir('PUT', '/admin/modulos', {
        modulos: [
          { slug: 'intranet', rotulo: 'Intranet Fictícia', icone: '', ordem: 3, ativo: true, noTopo: false },
        ],
      });
      await pedir('PUT', '/admin/configuracoes/geral', {
        nomeOrganizacao: 'Hospital Ficticio',
        unidadePadrao: '0',
        sinoAtivo: '15',
        sinoOculto: '60',
      });
      await pedir('PUT', '/admin/email/layout', { valores: { header_bg: '#114477' } });
      expect((await pedir('POST', '/admin/email/layout/restaurar')).statusCode).toBe(200);
      const [layout] = (await db.execute(
        sql`SELECT COUNT(*) AS n FROM settings WHERE setting_key LIKE 'mail.layout.%'`,
      )) as unknown as [{ n: number }[]];
      expect(Number(layout[0]!.n)).toBe(0);
      await definirSettings(db, { 'mail.inbox.password': 'segredo-ficticio' });
      await pedir('POST', '/admin/email/recebimento/esquecer-senha');
      const [caixa] = (await db.execute(
        sql`SELECT COUNT(*) AS n FROM settings WHERE setting_key = 'mail.inbox.password'`,
      )) as unknown as [{ n: number }[]];
      expect(Number(caixa[0]!.n)).toBe(0);
      // "Devolver ao arquivo" com a trava: as chaves do SMTP não estão na visão — nada é apagado, nada quebra
      await definirSettings(db, { 'mail.host': 'smtp.example.com' });
      await pedir('POST', '/admin/email/configuracao/devolver-ao-arquivo');
      const [smtp] = (await db.execute(
        sql`SELECT COUNT(*) AS n FROM settings WHERE setting_key = 'mail.host'`,
      )) as unknown as [{ n: number }[]];
      expect(Number(smtp[0]!.n)).toBe(1);
      await definirSettings(db, { 'mail.host': null });

      // sistema: atualizações de banco, checkup e status do backup (só leitura)
      const mig = (await pedir('GET', '/admin/migracoes')).json<{ pendentes: number }>();
      expect(mig.pendentes).toBe(0);
      const checkup = (await pedir('GET', '/admin/checkup')).body;
      expect(checkup).toContain('Tabelas esperadas');
      expect(checkup).not.toMatch(/Faltam \d+ tabela/);
      writeFileSync(
        join(pastas.uploads, '..', 'estado-backup.json'),
        JSON.stringify({
          backup: {
            fim: '2026-12-22 02:58:00',
            snapshot: 'a1b2c3d4',
            bytesBanco: 10,
            arquivos: 2,
            bytesAdicionados: 1,
          },
        }),
      );
      expect((await pedir('GET', '/admin/backup')).json()).toMatchObject({ registrado: true });

      // conta: perfil (telefone pela visão), 2FA de uma conta comum, recuperação de senha
      const idDois = await criarUsuario(db, {
        username: `${P}etapa3dois`,
        hash,
        email: `${P}etapa3dois@example.com`,
      });
      await limparTentativas(raiz.deps);
      const s2 = (await entrar(restrito.app, `${P}etapa3dois`, 'Senha@Forte1')).sessao as Sessao;
      const comoDois = (method: 'POST' | 'PUT', url: string, payload?: unknown) =>
        restrito.app.inject({
          method,
          url: `${API}${url}`,
          ...comSessao(s2, payload === undefined ? {} : { 'content-type': 'application/json' }),
          ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
        });
      expect(
        (
          await comoDois('PUT', '/conta/perfil', { nome: 'Nome Ficticio', telefone: '(00) 0000-0000' })
        ).json(),
      ).toEqual({
        ok: true,
        mensagem: M.perfilAtualizado,
      });
      const cfg = (await comoDois('POST', '/conta/2fa/configurar')).json<{ chave: string }>();
      expect(
        (
          await comoDois('POST', '/conta/2fa/ativar', {
            codigo: codigoTotp(cfg.chave, passoAtual(Date.now())),
          })
        ).json(),
      ).toEqual({
        ok: true,
        mensagem: M.doisFatoresAtivado,
      });
      const [dois] = (await db.execute(
        sql`SELECT phone, two_factor_enabled FROM users WHERE id = ${idDois}`,
      )) as unknown as [{ phone: string; two_factor_enabled: number }[]];
      expect(dois[0]).toEqual({ phone: '(00) 0000-0000', two_factor_enabled: 1 });
      const pedido = await restrito.app.inject({
        method: 'POST',
        url: `${API}/auth/recuperar-senha`,
        payload: { email: `${P}etapa3dois@example.com` },
      });
      expect(pedido.statusCode).toBe(200);
      // o pedido é gravado depois da resposta, pela visão de redefinições
      // (carga_deploy2-02): com o INSERT direto recusado, nenhuma linha
      let gravados = 0;
      for (let i = 0; i < 50 && gravados === 0; i++) {
        await new Promise((r) => setTimeout(r, 100));
        const [c] = (await db.execute(
          sql`SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ${idDois}`,
        )) as unknown as [{ n: number }[]];
        gravados = Number(c[0]!.n);
      }
      expect(gravados).toBe(1);
      const token = 'd'.repeat(64);
      await db.execute(sql`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES
        (${idDois}, ${createHash('sha256').update(token).digest('hex')}, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`);
      const red = await restrito.app.inject({
        method: 'POST',
        url: `${API}/auth/redefinir-senha`,
        payload: { token, nova: 'Nova@Senha12', confirmacao: 'Nova@Senha12' },
      });
      expect(red.json()).toEqual({ ok: true });

      // e o que o Node não faz: criar administrador, promover pelo banco, mexer num administrador
      await expect(
        conexao.query(
          "INSERT INTO users (name, username, email, is_admin) VALUES ('x', ?, 'x@example.com', 1)",
          [`${P}sonda3`],
        ),
      ).rejects.toMatchObject({ code: 'ER_COLUMNACCESS_DENIED_ERROR' });
      const [idAdm] = (await db.execute(
        sql`SELECT id FROM users WHERE username = ${`${P}etapa3adm`}`,
      )) as unknown as [{ id: number }[]];
      const [ra] = (await conexao.query(
        "UPDATE unificar_webapp_contas SET phone = 'x', active = 0 WHERE id = ?",
        [idAdm[0]!.id],
      )) as unknown as [{ affectedRows: number }];
      expect(ra.affectedRows).toBe(0);
      // carga_deploy2-02: nenhum pedido de redefinição para o administrador
      // (que o PHP no ar até a virada aceitaria, trocando a senha dele), nem pedido
      // com validade além dos 30 minutos do PHP, nem INSERT direto na tabela
      const resumo = createHash('sha256').update('e'.repeat(64)).digest('hex');
      await expect(
        conexao.query('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)', [
          idAdm[0]!.id,
          resumo,
          '2099-12-31 00:00:00',
        ]),
      ).rejects.toMatchObject({ code: 'ER_TABLEACCESS_DENIED_ERROR' });
      await expect(
        conexao.query(
          'INSERT INTO unificar_webapp_redefinicoes (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))',
          [idAdm[0]!.id, resumo],
        ),
      ).rejects.toMatchObject({ code: 'ER_VIEW_CHECK_FAILED' });
      await expect(
        conexao.query(
          'INSERT INTO unificar_webapp_redefinicoes (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
          [idDois, resumo, '2099-12-31 00:00:00'],
        ),
      ).rejects.toMatchObject({ code: 'ER_VIEW_CHECK_FAILED' });
      const [pa2] = (await db.execute(
        sql`SELECT COUNT(*) AS n FROM password_resets WHERE token_hash = ${resumo}`,
      )) as unknown as [{ n: number }[]];
      expect(Number(pa2[0]!.n)).toBe(0);
    } finally {
      await db.execute(
        sql`DELETE FROM settings WHERE setting_key IN ('org_name','default_hospital_id','notifications.poll_active','notifications.poll_idle')
             OR setting_key LIKE 'mail.layout.%' OR setting_key LIKE 'mail.inbox.%'`,
      );
      for (const { k, v } of settingsAntes[0])
        await db.execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})`);
      if (modAntes[0])
        await db.execute(sql`UPDATE modules SET label = ${modAntes[0].label as string | null}, custom_icon = ${modAntes[0].custom_icon as string | null},
          sort_order = ${Number(modAntes[0].sort_order)}, active = ${Number(modAntes[0].active)}, show_in_topbar = ${Number(modAntes[0].show_in_topbar)}
          WHERE slug = 'intranet'`);
      await db.execute(sql`DELETE FROM user_groups WHERE name LIKE ${`${P}%`}`);
      await db.execute(
        sql`DELETE FROM password_resets WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}etapa3%`})`,
      );
      await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`}`);
    }
  });

  it('sem a trava MAIL_LOCK, a visão aceita as chaves do SMTP (e só elas além das de sempre)', async () => {
    await aplicarLista([], false);
    try {
      await conexao.query(
        "INSERT INTO unificar_webapp_configuracoes (setting_key, setting_value) VALUES ('mail.host', 'smtp.example.com')",
      );
      await expect(
        conexao.query(
          "INSERT INTO unificar_webapp_configuracoes (setting_key, setting_value) VALUES ('security.force_https', '0')",
        ),
      ).rejects.toMatchObject({ code: 'ER_VIEW_CHECK_FAILED' });
      await conexao.query("DELETE FROM unificar_webapp_configuracoes WHERE setting_key = 'mail.host'");
    } finally {
      await raiz.deps.banco.db.execute(sql`DELETE FROM settings WHERE setting_key = 'mail.host'`);
      await aplicarLista();
    }
    await expect(
      conexao.query(
        "INSERT INTO unificar_webapp_configuracoes (setting_key, setting_value) VALUES ('mail.host', 'x')",
      ),
    ).rejects.toMatchObject({ code: 'ER_VIEW_CHECK_FAILED' });
  });
  it('Enfermagem (etapa 5, carga1-04/05) com esse usuário: todos os gestos do módulo respondem', async () => {
    const db = raiz.deps.banco.db;
    const E = Enfermagem;
    const ENF = `${API}/enfermagem`;
    const PAC = `${P}ENF `;
    const [m] = (await db.execute(
      sql`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ${BANCO} AND table_name = 'enf_cirurgias'`,
    )) as unknown as [{ n: number }[]];
    if (Number(m[0]!.n) === 0) return; // instalação sem o módulo Enfermagem
    const [ativo] = (await db.execute(
      sql`SELECT active FROM modules WHERE slug = 'enfermagem'`,
    )) as unknown as [{ active: number }[]];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'enfermagem', true);
    try {
      await limparEnfermagem(db, PAC);
      const hash = await gerarHashSenha('Senha@Forte1');
      await criarUsuario(db, { username: `${P}enfadm`, hash, admin: true });
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${P}enfadm`, 'Senha@Forte1')).sessao as Sessao;
      const pedir = async (
        method: 'GET' | 'POST' | 'PUT' | 'DELETE',
        url: string,
        corpo?: unknown,
        esperado = 200,
      ) => {
        const r = await restrito.app.inject({
          method,
          url: `${ENF}${url}`,
          ...comSessao(sessao, corpo === undefined ? {} : { 'content-type': 'application/json' }),
          ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
        });
        expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
        return r;
      };

      // as listas: procedimento novo e o mesmo de novo (o ON DUPLICATE KEY UPDATE), médico
      await pedir('POST', '/listas/procedimentos', { nome: `${PAC}PROC`, protese: true });
      await pedir('POST', '/listas/procedimentos', { nome: `${PAC}PROC`, protese: false });
      await pedir('POST', '/listas/medicos', { nome: `${PAC}DR LISTA` });
      const listas = (await pedir('GET', '/listas')).json<Enfermagem.ListasResposta>();
      const proc = listas.procedimentos.find((p) => p.nome === `${PAC}PROC`)!;
      const med = listas.medicos.find((x) => x.nome === `${PAC}DR LISTA`)!;
      expect(proc.protesePadrao).toBe(false);
      await pedir('POST', `/listas/procedimentos/${proc.id}/alternar`);
      await pedir('POST', `/listas/medicos/${med.id}/alternar`);

      // cadastro, ficha, edição e cada ação da ficha
      const cad = await pedir(
        'POST',
        '/cirurgias',
        {
          dataCirurgia: diasAtras(40),
          paciente: `${PAC}PACIENTE`,
          medico: `${PAC}DR CADASTRO`,
          celular: '(00) 9 0000-0001',
          email: 'paciente@example.com',
          procedimento: `${PAC}PROC`,
          protese: false,
        },
        201,
      );
      const { id } = cad.json<{ id: number }>();
      await pedir('GET', '/opcoes');
      await pedir('GET', `/cirurgias/${id}`);
      await pedir('PUT', `/cirurgias/${id}`, {
        dataCirurgia: diasAtras(41),
        paciente: `${PAC}PACIENTE`,
        medico: `${PAC}DR CADASTRO`,
        celular: '',
        email: '',
        procedimento: `${PAC}PROC`,
        protese: true,
      });
      await pedir('POST', `/cirurgias/${id}/tentativas`, {
        resultado: 'nao_atendeu',
        observacao: 'Fictícia',
      });
      await pedir('PUT', `/cirurgias/${id}/questionario`, {
        contatoResultado: 'atendeu',
        febre: '0',
        vermelhidao: '0',
        dor: '0',
        secrecao: 'nao',
        feridaAbriu: '0',
        antibiotico: '0',
        retornoMedico: 'rotina',
        observacoes: 'Fictícia',
      });
      await pedir('PUT', `/cirurgias/${id}/retornos/60`, { resultado: 'atendeu', sinais: '0' });
      await pedir('PUT', `/cirurgias/${id}/retornos/90`, { resultado: 'atendeu', sinais: '0' });
      await pedir('PUT', `/cirurgias/${id}/avaliacao`, {
        classificacao: 'sem_infeccao',
        notificado: 'na',
        responsavelCcih: 'Fictícia',
      });
      const ficha = (await pedir('GET', `/cirurgias/${id}`)).json<Enfermagem.FichaResposta>();
      expect(ficha.totalTentativas).toBe(4);

      // as telas de leitura
      await pedir('GET', '/painel');
      await pedir('POST', '/cirurgias/consulta', {});
      await pedir('GET', '/relatorio');
      await pedir('GET', '/importacao/modelo');

      // importação (cirurgia nova, médico sugerido)
      const csv = Buffer.from(
        [
          'DATA DA CIRURGIA;MÉDICO;PACIENTE;CELULAR;E-MAIL;PROCEDIMENTO;COLOCOU PRÓTESE',
          `${diasAtras(20)};${PAC}DR IMPORTADO;${PAC}IMPORTADA;;;${PAC}PROC;NÃO`,
        ].join('\r\n'),
        'utf8',
      );
      const mp = multipart({}, { arquivo: { nome: 'planilha.csv', tipo: 'text/csv', bytes: csv } });
      const imp = await restrito.app.inject({
        method: 'POST',
        url: `${ENF}/importacao`,
        ...comSessao(sessao, mp.headers),
        payload: mp.payload,
      });
      expect(imp.statusCode, imp.body.slice(0, 300)).toBe(200);
      expect(imp.json<Enfermagem.ResultadoImportacao>()).toMatchObject({ inseridos: 1 });

      // exclusão (as tentativas saem pela cascata) e as listas
      await pedir('DELETE', `/cirurgias/${id}`, { confirmacao: E.CONFIRMACAO_EXCLUSAO });
      await pedir('DELETE', `/listas/procedimentos/${proc.id}`);
      await pedir('DELETE', `/listas/medicos/${med.id}`);
      const [sobra] = (await db.execute(
        sql`SELECT (SELECT COUNT(*) FROM enf_cirurgias WHERE id = ${id}) AS c,
                   (SELECT COUNT(*) FROM enf_tentativas WHERE cirurgia_id = ${id}) AS t`,
      )) as unknown as [{ c: number; t: number }[]];
      expect([Number(sobra[0]!.c), Number(sobra[0]!.t)]).toEqual([0, 0]);

      // fora da lista: quem gravou não se reescreve, tentativa não se apaga por fora
      const [outra] = (await db.execute(
        sql`SELECT id FROM enf_cirurgias WHERE paciente = ${`${PAC}IMPORTADA`}`,
      )) as unknown as [{ id: number }[]];
      const idImportada = outra[0]!.id;
      await expect(
        conexao.query('UPDATE enf_cirurgias SET created_by = NULL WHERE id = ?', [idImportada]),
      ).rejects.toMatchObject({ code: 'ER_COLUMNACCESS_DENIED_ERROR' });
      await expect(
        conexao.query('SELECT created_by FROM enf_cirurgias WHERE id = ?', [idImportada]),
      ).rejects.toMatchObject({ code: 'ER_COLUMNACCESS_DENIED_ERROR' });
      await expect(
        conexao.query('DELETE FROM enf_tentativas WHERE cirurgia_id = ?', [idImportada]),
      ).rejects.toMatchObject({ code: 'ER_TABLEACCESS_DENIED_ERROR' });
    } finally {
      await limparEnfermagem(db, PAC);
      await db.execute(sql`DELETE FROM audit_log WHERE module = 'enfermagem' AND user_id IN
        (SELECT id FROM users WHERE username = ${`${P}enfadm`})`);
      if (estavaAtivo === false) await definirModuloAtivo(db, 'enfermagem', false);
      if (estavaAtivo === null) await db.execute(sql`DELETE FROM modules WHERE slug = 'enfermagem'`);
    }
  });

  it('Aparência (etapa 11, virada.md V7) com esse usuário: marca, imagem, temas, aplicar, excluir e unidade', async () => {
    const db = raiz.deps.banco.db;
    const AP = `${API}/aparencia`;
    // aplicar um tema grava um "retorno" (snapshot) com nome próprio: sai pelo id no fim
    const [[maiorTema]] = (await db.execute(
      sql`SELECT COALESCE(MAX(id), 0) AS m FROM brand_themes`,
    )) as unknown as [[{ m: number }]];
    const [antes] = (await db.execute(
      sql`SELECT setting_key AS k, setting_value AS v FROM settings WHERE setting_key LIKE 'brand.%' OR setting_key = 'org_name'`,
    )) as unknown as [{ k: string; v: string | null }[]];
    // o cartão das unidades só aparece com duas ou mais unidades ativas
    const ativas = async () =>
      (
        (await db.execute(
          sql`SELECT id FROM doc_hospitals WHERE deleted_at IS NULL AND is_active = 1 ORDER BY id`,
        )) as unknown as [{ id: number }[]]
      )[0].map((l) => Number(l.id));
    const criadas: number[] = [];
    while ((await ativas()).length < 2) {
      await db.execute(
        sql`INSERT INTO doc_hospitals (name, is_active) VALUES (${`${P}Unidade ${criadas.length}`}, 1)`,
      );
      criadas.push(
        Number(
          (
            (await db.execute(sql`SELECT MAX(id) AS id FROM doc_hospitals`)) as unknown as [{ id: number }[]]
          )[0][0]!.id,
        ),
      );
    }
    const unidade = (await ativas())[0]!;
    await criarUsuario(db, {
      username: `${P}aparencia`,
      hash: await gerarHashSenha('Senha@Forte1'),
      admin: true,
      email: `${P}aparencia@example.com`,
    });
    await limparTentativas(raiz.deps);
    const sessao = (await entrar(restrito.app, `${P}aparencia`, 'Senha@Forte1')).sessao as Sessao;
    const pedir = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => {
      const r = await restrito.app.inject({
        method,
        url: `${AP}${url}`,
        ...comSessao(sessao, payload === undefined ? {} : { 'content-type': 'application/json' }),
        ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
      });
      expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(200);
      return r;
    };
    try {
      await pedir('GET', '');
      // salvar a marca (brand.% pela visão de configurações)
      await pedir('PUT', '', { home_subtitle: `${P}subtítulo` });
      const [salvo] = (await db.execute(
        sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'brand.home_subtitle'`,
      )) as unknown as [{ v: string }[]];
      expect(salvo[0]?.v).toBe(`${P}subtítulo`);
      // a imagem (uploads/branding) e a retirada dela
      const m = multipart({}, { arquivo: { nome: 'l.png', tipo: 'image/png', bytes: PNG_1PX } });
      const img = await restrito.app.inject({
        method: 'POST',
        url: `${AP}/imagens/logo`,
        ...comSessao(sessao, m.headers),
        payload: m.payload,
      });
      expect(img.statusCode, img.body.slice(0, 300)).toBe(200);
      await pedir('DELETE', '/imagens/logo');
      // temas: salvar, listar, aplicar (UPDATE applied_at e brand.theme_id) e excluir
      const tema = (await pedir('POST', '/temas', { nome: `${P}tema` })).json<{ id: number }>();
      expect((await pedir('GET', '/temas')).body).toContain(`${P}tema`);
      await pedir('GET', `/temas/${tema.id}/valores`);
      await pedir('POST', `/temas/${tema.id}/aplicar`);
      await pedir('DELETE', `/temas/${tema.id}`);
      // unidades: a lista (id e nome de doc_hospitals) e a cor de uma
      expect((await pedir('GET', '/unidades')).body).toContain(`"id":${unidade}`);
      await pedir('PUT', `/unidades/${unidade}`, { primary: '#0d5c8f' });
      await pedir('POST', '/restaurar', { manterImagens: true });
    } finally {
      await db.execute(
        sql`DELETE FROM settings WHERE setting_key LIKE 'brand.%' OR setting_key = 'org_name'`,
      );
      for (const l of antes)
        await db.execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES (${l.k}, ${l.v})`);
      await db.execute(sql`DELETE FROM brand_themes WHERE id > ${Number(maiorTema.m)}`);
      for (const id of criadas) await db.execute(sql`DELETE FROM doc_hospitals WHERE id = ${id}`);
    }
  });
  it('Documentos (parte 2) com esse usuário: indicadores, lançamentos, importação, exportação, planos, painel e a tarefa de vencimento', async () => {
    const db = raiz.deps.banco.db;
    const DOC = `${API}/documentos`;
    const [m] = (await db.execute(
      sql`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ${BANCO} AND table_name = 'doc_indicators'`,
    )) as unknown as [{ n: number }[]];
    if (Number(m[0]!.n) === 0) return; // instalação sem o módulo Documentos
    const [ativo] = (await db.execute(
      sql`SELECT active FROM modules WHERE slug = 'documentos'`,
    )) as unknown as [{ active: number }[]];
    const estavaAtivo = ativo[0] ? Number(ativo[0].active) === 1 : null;
    if (estavaAtivo !== true) await definirModuloAtivo(db, 'documentos', true);
    const nome = `${P}Indicador fictício`;
    try {
      const hash = await gerarHashSenha('Senha@Forte1');
      const adminId = await criarUsuario(db, {
        username: `${P}indadm`,
        hash,
        admin: true,
        email: `${P}indadm@example.com`,
      });
      await limparTentativas(raiz.deps);
      const sessao = (await entrar(restrito.app, `${P}indadm`, 'Senha@Forte1')).sessao as Sessao;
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
      const campos = {
        nome,
        periodicidade: 'monthly',
        unidade: '%',
        meta: '90',
        formula: 'a / b * 100',
        variaveis: [
          { codigo: 'a', rotulo: 'A', unidade: '' },
          { codigo: 'b', rotulo: 'B', unidade: '' },
        ],
      };
      await pedir('GET', `${DOC}/indicadores/modelos`);
      await pedir('GET', `${DOC}/indicadores/formulario`);
      const id = (await pedir('POST', `${DOC}/indicadores`, campos)).json<{ id: number }>().id;
      await pedir('GET', `${DOC}/indicadores/${id}/formulario`);
      await pedir('PUT', `${DOC}/indicadores/${id}`, { ...campos, unidade: 'pontos' });
      const l = (
        await pedir('POST', `${DOC}/indicadores/${id}/lancamentos`, {
          data: '2026-01-01',
          valoresVariaveis: { a: '1', b: '2' },
        })
      ).json<{ id: number }>();
      await pedir('POST', `${DOC}/indicadores/${id}/lancamentos`, {
        data: '2026-01-01',
        valoresVariaveis: { a: '2', b: '2' },
      });
      await pedir('GET', `${DOC}/indicadores/${id}/lancamento?lancamento=${l.id}`);
      await pedir('DELETE', `${DOC}/indicadores/${id}/lancamentos/${l.id}`);
      // XI24: relançar a data removida reaproveita a linha (UPDATE de deleted_at)
      const reuso = await pedir('POST', `${DOC}/indicadores/${id}/lancamentos`, {
        data: '2026-01-01',
        valoresVariaveis: { a: '3', b: '4' },
      });
      expect(reuso.json()).toMatchObject({ id: l.id, reaproveitado: true });
      // XI6: remover a variável com valores pede confirmação; confirmada, apaga
      await pedir(
        'PUT',
        `${DOC}/indicadores/${id}`,
        { ...campos, formula: 'a', variaveis: [campos.variaveis[0]] },
        409,
      );
      await pedir('PUT', `${DOC}/indicadores/${id}`, {
        ...campos,
        formula: 'a',
        variaveis: [campos.variaveis[0]],
        confirmarRemocaoDeVariaveis: true,
      });
      const csv = multipart(
        {},
        { arquivo: { nome: 'd.csv', tipo: 'text/csv', bytes: Buffer.from('data;a\n2026-02-01;5\n') } },
      );
      await pedir('GET', `${DOC}/indicadores/${id}/importacao`);
      await pedir('POST', `${DOC}/indicadores/${id}/importacao`, csv);
      await pedir('GET', `${DOC}/indicadores/${id}`);
      await pedir('GET', `${DOC}/indicadores/${id}/serie`);
      await pedir('GET', `${DOC}/indicadores/${id}/exportar?formato=csv`);
      await pedir('GET', `${DOC}/indicadores/${id}/exportar`);
      await pedir('GET', `${DOC}/indicadores`);
      await pedir('POST', `${DOC}/planos-de-acao`, {
        indicadorId: String(id),
        titulo: `${P}Ação fictícia`,
        prazo: '2027-01-01',
      });
      const planos = (await pedir('GET', `${DOC}/planos-de-acao?indicador=${id}`)).json<{
        itens: { id: number }[];
      }>();
      const acao = planos.itens[0]!.id;
      await pedir('POST', `${DOC}/planos-de-acao/${acao}/situacao`, {
        situacao: 'done',
        verificacao: 'Fictícia',
      });
      const outro = (await pedir('POST', `${DOC}/indicadores`, { ...campos, nome: `${nome} 2` })).json<{
        id: number;
      }>().id;
      await pedir('POST', `${DOC}/planos-de-acao/${acao}/vinculo`, { indicadorId: String(outro) });
      await pedir('GET', `${DOC}/painel`);
      await pedir('DELETE', `${DOC}/indicadores/${outro}`);

      // A tarefa de vencimento com esse usuário, simulando (as gravações dela — notificar() e
      // enfileirar() — já passam pelo teste do núcleo acima; aqui, sem efeito no banco
      // compartilhado): lê gestores (e-mail, is_admin, concessões), documentos e o dedupe.
      await db.execute(
        sql`INSERT INTO doc_documents (hospital_id, title, category, is_controlled, status, expiration_date, notify_days_before, source)
            VALUES (1, ${`${P}Documento fictício`}, 'POPs', 1, 'approved', CURDATE(), 30, 'upload')`,
      );
      const r = await executarVencimentos(restrito.deps.banco, restrito.deps.config, {
        simular: true,
        linha: () => {},
      });
      expect(r.contagens.falhas).toBe(0);
      expect(r.contagens.vencendo).toBeGreaterThanOrEqual(1);
      expect(r.contagens.notificacoes).toBeGreaterThanOrEqual(1);
      expect(adminId).toBeGreaterThan(0);
    } finally {
      await db.execute(sql`DELETE FROM doc_documents WHERE title LIKE ${`${P}%`}`);
      await db.execute(sql`DELETE v FROM doc_indicator_data_values v JOIN doc_indicator_data d ON d.id = v.data_id
                            JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${`${P}%`}`);
      await db.execute(
        sql`DELETE d FROM doc_indicator_data d JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${`${P}%`}`,
      );
      await db.execute(
        sql`DELETE a FROM doc_indicator_actions a JOIN doc_indicators i ON i.id = a.indicator_id WHERE i.name LIKE ${`${P}%`}`,
      );
      await db.execute(
        sql`DELETE v FROM doc_indicator_variables v JOIN doc_indicators i ON i.id = v.indicator_id WHERE i.name LIKE ${`${P}%`}`,
      );
      await db.execute(sql`DELETE FROM doc_indicators WHERE name LIKE ${`${P}%`}`);
      await db.execute(sql`DELETE FROM notifications WHERE message LIKE ${`%${P}%`}`);
      await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`}`);
      if (estavaAtivo === null) await db.execute(sql`DELETE FROM modules WHERE slug = 'documentos'`);
      else if (estavaAtivo === false) await definirModuloAtivo(db, 'documentos', false);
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
