/**
 * Tabelas que o piloto (módulo Intranet) toca: os documentos e o histórico
 * de versões (sql/modules/intranet.sql) e os layouts de documentos, que são
 * do NÚCLEO (sql/schema.sql) e compartilhados com o módulo Documentos.
 *
 * Conferidas contra o information_schema por test/schema-confere.test.ts.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  datetime,
  index,
  int,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  smallint,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { flagPhp } from './flag';
import { users } from './nucleo';

const agora = sql`CURRENT_TIMESTAMP`;

export const intraLayouts = mysqlTable(
  'intra_layouts',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 120 }).notNull(),
    description: varchar('description', { length: 255 }),
    /** Uso: capa e/ou páginas. */
    kind: mysqlEnum('kind', ['both', 'page', 'cover']).notNull().default('both'),
    /** A4, A3, A5, Letter, Oficio. */
    pageSize: varchar('page_size', { length: 20 }).notNull().default('A4'),
    orientation: mysqlEnum('orientation', ['portrait', 'landscape']).notNull().default('portrait'),
    /** Margens em mm. */
    marginTop: smallint('margin_top', { unsigned: true }).notNull().default(20),
    marginRight: smallint('margin_right', { unsigned: true }).notNull().default(15),
    marginBottom: smallint('margin_bottom', { unsigned: true }).notNull().default(20),
    marginLeft: smallint('margin_left', { unsigned: true }).notNull().default(15),
    /** Aceita {{logo}} {{org}} {{titulo}} {{codigo}} {{setor}} {{autor}} {{data}} {{versao}}. */
    headerHtml: mediumtext('header_html'),
    footerHtml: mediumtext('footer_html'),
    /** mm; > 0 repete em todas as páginas. */
    headerHeight: smallint('header_height', { unsigned: true }).notNull().default(0),
    footerHeight: smallint('footer_height', { unsigned: true }).notNull().default(0),
    coverHtml: mediumtext('cover_html'),
    customCss: text('custom_css'),
    /** JSON: fontes permitidas no editor. */
    fonts: text('fonts'),
    /** JSON: tamanhos permitidos (ex.: ["10pt","12pt"]). */
    fontSizes: text('font_sizes'),
    defaultFont: varchar('default_font', { length: 80 }),
    defaultFontSize: varchar('default_font_size', { length: 10 }),
    logoPath: varchar('logo_path', { length: 255 }),
    backgroundPath: varchar('background_path', { length: 255 }),
    coverBackgroundPath: varchar('cover_background_path', { length: 255 }),
    isDefault: flagPhp('is_default').notNull().default(false),
    active: flagPhp('active').notNull().default(true),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('fk_intral_user').on(t.createdBy)],
);

export const intraDocuments = mysqlTable(
  'intra_documents',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    title: varchar('title', { length: 200 }).notNull(),
    layoutId: int('layout_id', { unsigned: true }).references(() => intraLayouts.id, {
      onDelete: 'set null',
    }),
    /** Layout de capa (opcional). */
    coverLayoutId: int('cover_layout_id', { unsigned: true }).references(() => intraLayouts.id, {
      onDelete: 'set null',
    }),
    contentHtml: mediumtext('content_html'),
    /** Conteúdo da capa (vazio = modelo do layout). */
    coverHtml: mediumtext('cover_html'),
    fontFamily: varchar('font_family', { length: 80 }),
    fontSize: varchar('font_size', { length: 10 }),
    status: mysqlEnum('status', ['draft', 'published']).notNull().default('draft'),
    /** Cópia pública via public_token. */
    isPublic: flagPhp('is_public').notNull().default(false),
    publicToken: char('public_token', { length: 32 }).notNull(),
    currentVersion: int('current_version', { unsigned: true }).notNull().default(1),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    updatedBy: int('updated_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uq_intradoc_token').on(t.publicToken),
    index('idx_intradoc_status').on(t.status),
    index('fk_intrad_layout').on(t.layoutId),
    index('fk_intrad_cover_layout').on(t.coverLayoutId),
    index('fk_intrad_cby').on(t.createdBy),
    index('fk_intrad_uby').on(t.updatedBy),
  ],
);

export const intraDocumentVersions = mysqlTable(
  'intra_document_versions',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    documentId: int('document_id', { unsigned: true })
      .notNull()
      .references(() => intraDocuments.id, { onDelete: 'cascade' }),
    version: int('version', { unsigned: true }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    layoutId: int('layout_id', { unsigned: true }),
    coverLayoutId: int('cover_layout_id', { unsigned: true }),
    contentHtml: mediumtext('content_html'),
    coverHtml: mediumtext('cover_html'),
    fontFamily: varchar('font_family', { length: 80 }),
    fontSize: varchar('font_size', { length: 10 }),
    /** Descrição da alteração. */
    note: varchar('note', { length: 255 }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [uniqueIndex('uq_intraver').on(t.documentId, t.version), index('fk_intrav_usr').on(t.createdBy)],
);
