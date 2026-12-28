/**
 * Tabelas do NÚCLEO (sql/schema.sql), escritas à mão conferindo o
 * SHOW CREATE TABLE do banco local e verificadas pelo teste
 * test/schema-confere.test.ts contra o information_schema.
 *
 * Estas tabelas são do PHP. O código novo lê e grava nelas com o MESMO
 * formato que o PHP usa (datas como texto 'AAAA-MM-DD HH:MM:SS' no fuso
 * -03:00, flags 0/1 lidas como o PHP lê (./flag.ts), JSON de auditoria como o json_encode produz) e nunca
 * altera a estrutura: nenhuma migração daqui toca tabela legada.
 *
 * Datas ficam em modo 'string' de propósito: o pool usa dateStrings, e um
 * Date do JavaScript reinterpretaria o horário no fuso do processo — o
 * mesmo DATETIME que o PHP grava como horário de Brasília viraria outra hora.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  datetime,
  index,
  int,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { flagPhp } from './flag';

const agora = sql`CURRENT_TIMESTAMP`;

export const users = mysqlTable(
  'users',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 150 }).notNull(),
    username: varchar('username', { length: 100 }).notNull(),
    email: varchar('email', { length: 190 }).notNull(),
    /** NULL quando o usuário autentica apenas via Moodle. Bcrypt $2y$ (PHP). */
    passwordHash: varchar('password_hash', { length: 255 }),
    /** Admin global da plataforma. */
    isAdmin: flagPhp('is_admin').notNull().default(false),
    active: flagPhp('active').notNull().default(true),
    authSource: mysqlEnum('auth_source', ['local', 'moodle']).notNull().default('local'),
    moodleUserId: bigint('moodle_user_id', { mode: 'number', unsigned: true }),
    avatar: varchar('avatar', { length: 255 }),
    phone: varchar('phone', { length: 40 }),
    jobTitle: varchar('job_title', { length: 120 }),
    sector: varchar('sector', { length: 120 }),
    /** Segredo TOTP em base32, EM CLARO como o PHP grava (ver docs/adr/0002). */
    twoFactorSecret: varchar('two_factor_secret', { length: 64 }),
    twoFactorEnabled: flagPhp('two_factor_enabled').notNull().default(false),
    forcePasswordChange: flagPhp('force_password_change').notNull().default(false),
    /** Época da última troca de senha; invalida sessões antigas (migração 019). */
    passwordChangedAt: datetime('password_changed_at', { mode: 'string' }),
    lastLoginAt: datetime('last_login_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uq_users_username').on(t.username),
    uniqueIndex('uq_users_email').on(t.email),
    index('idx_users_moodle').on(t.moodleUserId),
  ],
);

export const userGroups = mysqlTable(
  'user_groups',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 100 }).notNull(),
    description: varchar('description', { length: 255 }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [uniqueIndex('uq_group_name').on(t.name)],
);

export const userGroupMembers = mysqlTable(
  'user_group_members',
  {
    groupId: int('group_id', { unsigned: true })
      .notNull()
      .references(() => userGroups.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    addedAt: datetime('added_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index('idx_ugm_user').on(t.userId)],
);

export const permissionGrants = mysqlTable(
  'permission_grants',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    subjectType: mysqlEnum('subject_type', ['user', 'group']).notNull(),
    subjectId: int('subject_id', { unsigned: true }).notNull(),
    moduleSlug: varchar('module_slug', { length: 40 }).notNull(),
    permKey: varchar('perm_key', { length: 80 }).notNull(),
    /**
     * 1 concede; qualquer outro valor NEGA (só tem efeito em registro de
     * usuário). boolean() de propósito, e não flagPhp: o PHP compara
     * `(int) allowed === 1`, a mesma leitura do Drizzle (ver ./flag.ts).
     */
    allowed: boolean('allowed').notNull().default(true),
    grantedBy: int('granted_by', { unsigned: true }),
    grantedAt: datetime('granted_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uq_grant').on(t.subjectType, t.subjectId, t.moduleSlug, t.permKey),
    index('idx_grant_module').on(t.moduleSlug, t.permKey),
    index('idx_grant_subject').on(t.subjectType, t.subjectId),
  ],
);

export const modules = mysqlTable('modules', {
  slug: varchar('slug', { length: 40 }).primaryKey(),
  /** Nome do manifesto (reescrito pelo PHP a cada abertura de Administração > Módulos). */
  name: varchar('name', { length: 100 }).notNull(),
  /** Nome escolhido pelo hospital (vazio = o do manifesto). */
  label: varchar('label', { length: 100 }),
  icon: varchar('icon', { length: 60 }),
  customIcon: varchar('custom_icon', { length: 60 }),
  sortOrder: int('sort_order').notNull().default(0),
  active: flagPhp('active').notNull().default(true),
  showInTopbar: flagPhp('show_in_topbar').notNull().default(true),
});

export const settings = mysqlTable('settings', {
  settingKey: varchar('setting_key', { length: 120 }).primaryKey(),
  settingValue: text('setting_value'),
  updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
});

export const auditLog = mysqlTable(
  'audit_log',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: int('user_id', { unsigned: true }),
    module: varchar('module', { length: 40 }),
    action: varchar('action', { length: 80 }).notNull(),
    entity: varchar('entity', { length: 80 }),
    entityId: varchar('entity_id', { length: 40 }),
    details: text('details'),
    ipAddress: varchar('ip_address', { length: 45 }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_audit_user').on(t.userId),
    index('idx_audit_module').on(t.module),
    index('idx_audit_created').on(t.createdAt),
  ],
);

export const loginAttempts = mysqlTable(
  'login_attempts',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    /** Chave do limite de login: "conta:<id>", "login:<texto sem conta>", IP, "2fa:<id>" ou "senha:<id>". */
    identifier: varchar('identifier', { length: 190 }).notNull(),
    attemptedAt: datetime('attempted_at', { mode: 'string' }).notNull().default(agora),
    success: boolean('success').notNull().default(false),
  },
  (t) => [index('idx_la_identifier').on(t.identifier, t.attemptedAt)],
);

export const notifications = mysqlTable(
  'notifications',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    module: varchar('module', { length: 40 }),
    type: varchar('type', { length: 60 }),
    title: varchar('title', { length: 190 }).notNull(),
    message: text('message'),
    link: varchar('link', { length: 255 }),
    readAt: datetime('read_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_notif_user').on(t.userId, t.readAt),
    // Migração do D 004 (etapa 11, V5; sql/migrations/node/): a conferência
    // "este aviso já foi dado?" do conselho do RH (user_id IN, module, title,
    // link, created_at; rotinaParteB.ts) e a da repetição dos avisos da
    // Manutenção (user_id, module, type, link, title, faixa de created_at;
    // manutencao/rotina.ts). O título no lugar do tipo serve às duas: o RH
    // não filtra o tipo, e na Manutenção o título também vai por igualdade.
    index('idx_notif_dedup').on(t.userId, t.module, t.title, t.createdAt),
  ],
);

/**
 * Fila de e-mail (Core\MailQueue; docs/porte-nucleo.md NC30–NC32). O corpo
 * é gravado SEM a casca, que é aplicada na hora do envio. `to_email`,
 * `to_name`, `subject`, `body_html` e `last_error` (que costuma repetir o
 * destinatário na resposta do servidor) são dado pessoal: nunca vão para log,
 * journal ou auditoria — só o id e o código.
 */
export const mailQueue = mysqlTable(
  'mail_queue',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    toEmail: varchar('to_email', { length: 190 }).notNull(),
    toName: varchar('to_name', { length: 150 }),
    subject: varchar('subject', { length: 250 }).notNull(),
    bodyHtml: mediumtext('body_html').notNull(),
    module: varchar('module', { length: 40 }),
    refType: varchar('ref_type', { length: 60 }),
    refId: int('ref_id', { unsigned: true }),
    /** O ENUM do banco tem só estes três: a condição 'cancelled' da limpeza do PHP é morta (NC39). */
    status: mysqlEnum('status', ['pending', 'sent', 'failed']).notNull().default('pending'),
    attempts: tinyint('attempts', { unsigned: true }).notNull().default(0),
    /** Bilhete da rodada (16 hex) e, durante o envio, o da linha (NC31). */
    reservedBy: varchar('reserved_by', { length: 40 }),
    reservedAt: datetime('reserved_at', { mode: 'string' }),
    lastError: varchar('last_error', { length: 500 }),
    errorCode: varchar('error_code', { length: 40 }),
    /** smtp ou mail (o caminho do envio que deu certo). */
    delivery: varchar('delivery', { length: 10 }),
    isTest: flagPhp('is_test').notNull().default(false),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    sentAt: datetime('sent_at', { mode: 'string' }),
  },
  (t) => [
    index('idx_mq_status').on(t.status, t.id),
    index('idx_mq_ref').on(t.module, t.refType, t.refId),
    index('idx_mq_reserved').on(t.reservedBy),
  ],
);

/**
 * Histórico dos testes de envio da tela de e-mail. Na etapa 1 só a limpeza
 * mexia nela (NC39); a etapa 3 lê e grava (teste de entrega e histórico,
 * porte-administracao.md AD69–AD74). Sem chave estrangeira em user_id: o
 * histórico fica mesmo depois que o usuário sai.
 */
export const mailTests = mysqlTable(
  'mail_tests',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    finishedAt: datetime('finished_at', { mode: 'string' }),
    userId: int('user_id', { unsigned: true }),
    userName: varchar('user_name', { length: 150 }),
    toEmail: varchar('to_email', { length: 190 }).notNull(),
    path: mysqlEnum('path', ['smtp', 'mail', 'queue']).notNull().default('smtp'),
    result: mysqlEnum('result', ['running', 'ok', 'fail']).notNull().default('running'),
    errorCode: varchar('error_code', { length: 40 }),
    errorMessage: varchar('error_message', { length: 500 }),
    durationMs: int('duration_ms', { unsigned: true }),
    steps: text('steps'),
    transcript: mediumtext('transcript'),
    queueId: bigint('queue_id', { mode: 'number', unsigned: true }),
    ip: varchar('ip', { length: 45 }),
  },
  (t) => [index('idx_mt_created').on(t.createdAt), index('idx_mt_user').on(t.userId, t.createdAt)],
);

/**
 * Pedidos de redefinição de senha. Na etapa 1 só a limpeza mexia nela
 * (NC39); a recuperação da etapa 3 grava e lê (porte-administracao.md
 * AD3–AD6). Guarda o sha256 do token, nunca o token.
 */
export const passwordResets = mysqlTable(
  'password_resets',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'string' }).notNull(),
    usedAt: datetime('used_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_pr_token').on(t.tokenHash), index('fk_pr_user').on(t.userId)],
);

/**
 * Migrações aplicadas (N/Migrations.php:56-65): o nome do arquivo de
 * sql/migrations, quando foi aplicado e a nota ("N statements; N pulados" ou
 * "instalação"). A tela de Atualizações de banco lê (etapa 3,
 * porte-administracao.md AD93–AD101); só o comando de migrações, com a conta
 * de DDL, grava.
 */
export const schemaMigrations = mysqlTable('schema_migrations', {
  filename: varchar('filename', { length: 150 }).primaryKey(),
  appliedAt: datetime('applied_at', { mode: 'string' }).notNull().default(agora),
  notes: text('notes'),
});
