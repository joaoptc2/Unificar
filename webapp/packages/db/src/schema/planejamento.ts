/**
 * Tabelas do módulo Planejamento (docs/porte-planejamento.md, §9 e §11):
 * modelos, planos e itens, quadros com membros, colunas, cartões e
 * comentários, diagramas e versões.
 *
 * Escrito à mão a partir do information_schema de um banco recém-criado
 * (sql/modules/planejamento.sql = sql/migrations/008_planejamento.sql) e
 * conferido por test/schema-confere.test.ts: colunas, tipos, nulidade,
 * padrões, índices (inclusive os que o MariaDB cria para as chaves
 * estrangeiras, fk_plan_*) e chaves estrangeiras com as regras de ON DELETE.
 *
 * O ON UPDATE CURRENT_TIMESTAMP de updated_at fica de fora de propósito: é do
 * banco, e o código novo só grava updated_at onde o PHP grava à mão
 * (plan_boards, pages/api.php:382,406).
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  date,
  datetime,
  decimal,
  foreignKey,
  index,
  int,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  smallint,
  text,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { flagPhp } from './flag';
import { users } from './nucleo';

const agora = sql`CURRENT_TIMESTAMP`;

/** Modelos de plano, quadro e diagrama; os de sistema (is_builtin) não se excluem. */
export const planTemplates = mysqlTable(
  'plan_templates',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    kind: mysqlEnum('kind', ['plan', 'board', 'diagram']).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),
    icon: varchar('icon', { length: 60 }),
    /** JSON normalizado pelo tipo (pages/templates.php:31-88). */
    data: mediumtext('data').notNull(),
    isBuiltin: flagPhp('is_builtin').notNull().default(false),
    active: flagPhp('active').notNull().default(true),
    sortOrder: int('sort_order').notNull().default(0),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('fk_plan_tpl_creator').on(t.createdBy),
    index('idx_plan_tpl_kind').on(t.kind, t.active, t.sortOrder),
  ],
);

/** Planos de trabalho: a exclusão é lógica (deleted_at); sem privacidade (PL32). */
export const planPlans = mysqlTable(
  'plan_plans',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    kind: mysqlEnum('kind', ['work_plan', 'strategic', 'operational', 'project', 'pdca', 'other'])
      .notNull()
      .default('work_plan'),
    status: mysqlEnum('status', ['draft', 'active', 'completed', 'archived']).notNull().default('draft'),
    sector: varchar('sector', { length: 150 }),
    ownerId: int('owner_id', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    startDate: date('start_date', { mode: 'string' }),
    endDate: date('end_date', { mode: 'string' }),
    /** Calculado por plan_recalc_progress (PL56–PL61). */
    progress: tinyint('progress', { unsigned: true }).notNull().default(0),
    templateId: int('template_id', { unsigned: true }).references(() => planTemplates.id, {
      onDelete: 'set null',
    }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    updatedBy: int('updated_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
    deletedAt: datetime('deleted_at', { mode: 'string' }),
  },
  (t) => [
    index('fk_plan_plans_creator').on(t.createdBy),
    index('fk_plan_plans_template').on(t.templateId),
    index('fk_plan_plans_updater').on(t.updatedBy),
    index('idx_plan_plans_owner').on(t.ownerId),
    index('idx_plan_plans_status').on(t.status, t.deletedAt),
  ],
);

/** Itens da árvore 5W2H; excluir apaga a subárvore (CASCADE em parent_id). */
export const planPlanItems = mysqlTable(
  'plan_plan_items',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    planId: int('plan_id', { unsigned: true })
      .notNull()
      .references(() => planPlans.id, { onDelete: 'cascade' }),
    parentId: int('parent_id', { unsigned: true }),
    kind: mysqlEnum('kind', ['objective', 'goal', 'action', 'task']).notNull().default('action'),
    /** O quê. */
    title: varchar('title', { length: 300 }).notNull(),
    /** Por quê. */
    description: text('description'),
    whereText: varchar('where_text', { length: 200 }),
    /** Como. */
    howText: text('how_text'),
    cost: decimal('cost', { precision: 12, scale: 2 }),
    responsibleId: int('responsible_id', { unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
    }),
    /** Nome livre (quando o responsável não é usuário). */
    responsibleName: varchar('responsible_name', { length: 150 }),
    startDate: date('start_date', { mode: 'string' }),
    dueDate: date('due_date', { mode: 'string' }),
    status: mysqlEnum('status', ['pending', 'in_progress', 'done', 'cancelled']).notNull().default('pending'),
    priority: mysqlEnum('priority', ['low', 'medium', 'high']).notNull().default('medium'),
    progress: tinyint('progress', { unsigned: true }).notNull().default(0),
    indicator: varchar('indicator', { length: 255 }),
    sortOrder: int('sort_order').notNull().default(0),
    completedAt: datetime('completed_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    foreignKey({ name: 'fk_plan_items_parent', columns: [t.parentId], foreignColumns: [t.id] }).onDelete(
      'cascade',
    ),
    index('fk_plan_items_parent').on(t.parentId),
    index('idx_plan_items_due').on(t.dueDate, t.status),
    index('idx_plan_items_plan').on(t.planId, t.parentId, t.sortOrder),
    index('idx_plan_items_resp').on(t.responsibleId),
  ],
);

/** Quadros: a exclusão é FÍSICA e leva colunas, cartões, comentários e membros (PL79). */
export const planBoards = mysqlTable(
  'plan_boards',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),
    kind: mysqlEnum('kind', ['kanban', 'scrum', 'custom']).notNull().default('kanban'),
    isPrivate: flagPhp('is_private').notNull().default(false),
    usePoints: flagPhp('use_points').notNull().default(false),
    sprintDays: smallint('sprint_days', { unsigned: true }),
    sprintStart: date('sprint_start', { mode: 'string' }),
    /** Etiquetas disponíveis, unidas por vírgula (VARCHAR(500): XPL7). */
    labels: varchar('labels', { length: 500 }),
    planId: int('plan_id', { unsigned: true }).references(() => planPlans.id, { onDelete: 'set null' }),
    templateId: int('template_id', { unsigned: true }).references(() => planTemplates.id, {
      onDelete: 'set null',
    }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
    archivedAt: datetime('archived_at', { mode: 'string' }),
  },
  (t) => [
    index('fk_plan_boards_creator').on(t.createdBy),
    index('fk_plan_boards_plan').on(t.planId),
    index('fk_plan_boards_template').on(t.templateId),
    index('idx_plan_boards_archived').on(t.archivedAt),
  ],
);

/** Membros (a privacidade do quadro: criador, membros ou boards.delete — PL69). */
export const planBoardMembers = mysqlTable(
  'plan_board_members',
  {
    boardId: int('board_id', { unsigned: true })
      .notNull()
      .references(() => planBoards.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: mysqlEnum('role', ['owner', 'member']).notNull().default('member'),
    addedAt: datetime('added_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.userId] }), index('idx_plan_bm_user').on(t.userId)],
);

export const planBoardColumns = mysqlTable(
  'plan_board_columns',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    boardId: int('board_id', { unsigned: true })
      .notNull()
      .references(() => planBoards.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    color: varchar('color', { length: 7 }),
    /** 0 = sem limite. */
    wipLimit: smallint('wip_limit', { unsigned: true }).notNull().default(0),
    isDone: flagPhp('is_done').notNull().default(false),
    sortOrder: int('sort_order').notNull().default(0),
  },
  (t) => [index('idx_plan_cols_board').on(t.boardId, t.sortOrder)],
);

export const planBoardCards = mysqlTable(
  'plan_board_cards',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    boardId: int('board_id', { unsigned: true })
      .notNull()
      .references(() => planBoards.id, { onDelete: 'cascade' }),
    columnId: int('column_id', { unsigned: true })
      .notNull()
      .references(() => planBoardColumns.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 300 }).notNull(),
    description: text('description'),
    assigneeId: int('assignee_id', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    priority: mysqlEnum('priority', ['low', 'medium', 'high', 'urgent']).notNull().default('medium'),
    points: smallint('points', { unsigned: true }),
    /** Etiquetas unidas por vírgula (VARCHAR(255): XPL7). */
    labels: varchar('labels', { length: 255 }),
    color: varchar('color', { length: 7 }),
    dueDate: date('due_date', { mode: 'string' }),
    /** JSON [{text, done}] (pages/api.php:341-354). */
    checklist: text('checklist'),
    planItemId: int('plan_item_id', { unsigned: true }).references(() => planPlanItems.id, {
      onDelete: 'set null',
    }),
    sortOrder: int('sort_order').notNull().default(0),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    completedAt: datetime('completed_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('fk_plan_cards_creator').on(t.createdBy),
    index('fk_plan_cards_item').on(t.planItemId),
    index('idx_plan_cards_assignee').on(t.assigneeId),
    index('idx_plan_cards_board').on(t.boardId),
    index('idx_plan_cards_col').on(t.columnId, t.sortOrder),
    index('idx_plan_cards_due').on(t.dueDate),
  ],
);

export const planCardComments = mysqlTable(
  'plan_card_comments',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    cardId: int('card_id', { unsigned: true })
      .notNull()
      .references(() => planBoardCards.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('fk_plan_cc_user').on(t.userId), index('idx_plan_cc_card').on(t.cardId, t.createdAt)],
);

/** Diagramas: JSON v1 normalizado; exclusão lógica; privados só do autor ou de diagrams.delete (PL108). */
export const planDiagrams = mysqlTable(
  'plan_diagrams',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    kind: mysqlEnum('kind', ['flowchart', 'process_map', 'diagram', 'org_chart', 'mind_map', 'swot', 'other'])
      .notNull()
      .default('flowchart'),
    data: mediumtext('data').notNull(),
    /** Miniatura gerada no servidor (até 256 KB; PL124). */
    thumbnailSvg: mediumtext('thumbnail_svg'),
    planId: int('plan_id', { unsigned: true }).references(() => planPlans.id, { onDelete: 'set null' }),
    templateId: int('template_id', { unsigned: true }).references(() => planTemplates.id, {
      onDelete: 'set null',
    }),
    isPublic: flagPhp('is_public').notNull().default(false),
    currentVersion: int('current_version', { unsigned: true }).notNull().default(1),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    updatedBy: int('updated_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
    deletedAt: datetime('deleted_at', { mode: 'string' }),
  },
  (t) => [
    index('fk_plan_diag_plan').on(t.planId),
    index('fk_plan_diag_template').on(t.templateId),
    index('fk_plan_diag_updater').on(t.updatedBy),
    index('idx_plan_diag_creator').on(t.createdBy),
    index('idx_plan_diag_kind').on(t.kind, t.deletedAt),
  ],
);

/** Versões: a chave única (diagram_id, version) acusa duas gravações simultâneas (XPL5). */
export const planDiagramVersions = mysqlTable(
  'plan_diagram_versions',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    diagramId: int('diagram_id', { unsigned: true })
      .notNull()
      .references(() => planDiagrams.id, { onDelete: 'cascade' }),
    version: int('version', { unsigned: true }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    data: mediumtext('data').notNull(),
    note: varchar('note', { length: 255 }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uq_plan_diag_version').on(t.diagramId, t.version),
    index('fk_plan_dv_user').on(t.createdBy),
  ],
);
