/**
 * Tabelas do módulo Comunicação (chat) que o porte lê ou grava
 * (docs/porte-chat.md, §9): presença, categorias, canais, membros,
 * mensagens, reações, anexos, menções, emojis personalizados e canais
 * favoritos. As tabelas descontinuadas (equipes, tarefas, reuniões,
 * processos, enquetes, exportações), chat_bookmarks e chat_settings não são
 * lidas por nenhuma tela do PHP e ficam de fora.
 *
 * Escrito à mão a partir do information_schema de um banco recém-criado
 * (sql/modules/chat.sql + migração 005) e conferido por
 * packages/db/test/schema-confere.test.ts: colunas, tipos, nulidade,
 * padrões, índices (inclusive os que o MariaDB cria para as chaves
 * estrangeiras) e chaves estrangeiras com as regras de ON DELETE/ON UPDATE.
 *
 * O ON UPDATE CURRENT_TIMESTAMP de updated_at fica de fora de propósito: o
 * banco o aplica sozinho em todo UPDATE da linha, e a sincronização do
 * polling depende disso (edição, exclusão, fixação, respostas e reações
 * mudam updated_at), como no PHP.
 */
import { sql } from 'drizzle-orm';
import {
  type AnyMySqlColumn,
  datetime,
  index,
  int,
  longtext,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { flagPhp } from './flag';
import { users } from './nucleo';

const agora = sql`CURRENT_TIMESTAMP`;

/** Presença por pessoa (o PHP grava status ao escolher e last_seen_at no máximo uma vez por minuto). */
export const chatPresence = mysqlTable(
  'chat_presence',
  {
    userId: int('user_id', { unsigned: true })
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: mysqlEnum('status', ['online', 'offline', 'away', 'dnd']).notNull().default('offline'),
    statusText: varchar('status_text', { length: 200 }),
    statusEmoji: varchar('status_emoji', { length: 10 }),
    timezone: varchar('timezone', { length: 50 }).notNull().default('America/Sao_Paulo'),
    lastSeenAt: datetime('last_seen_at', { mode: 'string' }),
  },
  (t) => [index('idx_presence_status').on(t.status)],
);

/** Categorias de canais (Administração central). */
export const chatChannelCategories = mysqlTable(
  'chat_channel_categories',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 200 }).notNull(),
    orderNum: int('order_num', { unsigned: true }).notNull().default(0),
    isCollapsed: flagPhp('is_collapsed').notNull().default(false),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('fk_chat_cc_creator').on(t.createdBy)],
);

/**
 * Canais públicos, privados e conversas diretas. category_id não tem chave
 * estrangeira (uma categoria excluída deixa o id solto até o PHP zerá-lo).
 */
export const chatChannels = mysqlTable(
  'chat_channels',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 200 }),
    slug: varchar('slug', { length: 200 }),
    description: text('description'),
    type: mysqlEnum('type', ['public', 'private', 'direct']).notNull().default('public'),
    topic: varchar('topic', { length: 500 }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    isArchived: flagPhp('is_archived').notNull().default(false),
    isGeneral: flagPhp('is_general').notNull().default(false),
    isReadonly: flagPhp('is_readonly').notNull().default(false),
    retentionDays: int('retention_days', { unsigned: true }),
    slowModeSeconds: int('slow_mode_seconds', { unsigned: true }).notNull().default(0),
    maxPinned: int('max_pinned', { unsigned: true }).notNull().default(50),
    allowThreads: flagPhp('allow_threads').notNull().default(true),
    categoryId: int('category_id', { unsigned: true }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uk_chat_channels_slug').on(t.slug),
    index('idx_chat_channels_type').on(t.type),
    index('idx_chat_channels_archived').on(t.isArchived),
    index('idx_chat_channels_category').on(t.categoryId),
    index('fk_chat_channels_creator').on(t.createdBy),
  ],
);

/** Quem participa de cada canal; a chave única (canal, pessoa) é o INSERT IGNORE do PHP. */
export const chatChannelMembers = mysqlTable(
  'chat_channel_members',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    channelId: int('channel_id', { unsigned: true })
      .notNull()
      .references(() => chatChannels.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: mysqlEnum('role', ['owner', 'admin', 'member']).notNull().default('member'),
    notifications: mysqlEnum('notifications', ['all', 'mentions', 'none']).notNull().default('all'),
    lastReadMessageId: int('last_read_message_id', { unsigned: true }),
    joinedAt: datetime('joined_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uk_chat_channel_member').on(t.channelId, t.userId),
    index('idx_chat_cm_user').on(t.userId),
  ],
);

/** Mensagens (raiz e respostas de thread). A exclusão é lógica (deleted_at). */
export const chatMessages = mysqlTable(
  'chat_messages',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    channelId: int('channel_id', { unsigned: true })
      .notNull()
      .references(() => chatChannels.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    parentId: int('parent_id', { unsigned: true }).references((): AnyMySqlColumn => chatMessages.id, {
      onDelete: 'cascade',
    }),
    content: text('content').notNull(),
    type: mysqlEnum('type', ['text', 'system', 'task_ref', 'meeting_ref', 'file']).notNull().default('text'),
    isEdited: flagPhp('is_edited').notNull().default(false),
    editedAt: datetime('edited_at', { mode: 'string' }),
    isPinned: flagPhp('is_pinned').notNull().default(false),
    pinnedBy: int('pinned_by', { unsigned: true }),
    pinnedAt: datetime('pinned_at', { mode: 'string' }),
    replyCount: int('reply_count', { unsigned: true }).notNull().default(0),
    reactionCount: int('reaction_count', { unsigned: true }).notNull().default(0),
    /** JSON (CHECK json_valid); nenhuma tela lê nem grava. */
    metadata: longtext('metadata'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
    deletedAt: datetime('deleted_at', { mode: 'string' }),
  },
  (t) => [
    index('idx_chat_msg_channel').on(t.channelId, t.createdAt),
    index('idx_chat_msg_parent').on(t.parentId),
    index('idx_chat_msg_user').on(t.userId),
    index('idx_chat_msg_pinned').on(t.channelId, t.isPinned),
    index('idx_chat_msg_deleted').on(t.deletedAt),
    index('idx_chat_msg_channel_deleted').on(t.channelId, t.deletedAt, t.createdAt),
  ],
);

export const chatMessageReactions = mysqlTable(
  'chat_message_reactions',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    messageId: int('message_id', { unsigned: true })
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    emoji: varchar('emoji', { length: 50 }).notNull(),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uk_chat_reaction').on(t.messageId, t.userId, t.emoji),
    index('fk_chat_react_user').on(t.userId),
  ],
);

/** Anexos: o arquivo mora em uploads/chat/attachments (negado no Nginx), entregue só a membros. */
export const chatMessageAttachments = mysqlTable(
  'chat_message_attachments',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    messageId: int('message_id', { unsigned: true })
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    originalName: varchar('original_name', { length: 500 }).notNull(),
    filePath: varchar('file_path', { length: 500 }).notNull(),
    fileType: varchar('file_type', { length: 100 }).notNull(),
    fileSize: int('file_size', { unsigned: true }).notNull().default(0),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_chat_attach_msg').on(t.messageId), index('fk_chat_attach_user').on(t.userId)],
);

/** Menções: user (individual, com user_id) e channel/here (coletivas, user_id nulo). */
export const chatMentions = mysqlTable(
  'chat_mentions',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    messageId: int('message_id', { unsigned: true })
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true }).references(() => users.id, { onDelete: 'cascade' }),
    teamId: int('team_id', { unsigned: true }),
    type: mysqlEnum('type', ['user', 'team', 'channel', 'here']).notNull().default('user'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_chat_mention_user').on(t.userId),
    index('idx_chat_mention_team').on(t.teamId),
    index('fk_chat_mention_message').on(t.messageId),
  ],
);

/** Emojis personalizados: imagens públicas em uploads/chat/emojis (as migradas em uploads/chat/avatars). */
export const chatCustomEmojis = mysqlTable(
  'chat_custom_emojis',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 50 }).notNull(),
    imagePath: varchar('image_path', { length: 500 }).notNull(),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [uniqueIndex('name').on(t.name), index('fk_chat_ce_creator').on(t.createdBy)],
);

export const chatChannelFavorites = mysqlTable(
  'chat_channel_favorites',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channelId: int('channel_id', { unsigned: true })
      .notNull()
      .references(() => chatChannels.id, { onDelete: 'cascade' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [uniqueIndex('uk_chat_fav').on(t.userId, t.channelId), index('fk_chat_fav_channel').on(t.channelId)],
);
