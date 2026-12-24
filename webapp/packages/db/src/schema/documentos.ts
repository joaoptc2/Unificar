/**
 * Tabelas do módulo Documentos que o porte lê ou grava: a parte 1
 * (docs/porte-documentos.md, §9) — documentos, versões, linha do tempo,
 * ciência, categorias, setores e o vínculo usuário ↔ setor, mais
 * doc_hospitals (destino das chaves estrangeiras) — e a parte 2
 * (docs/porte-documentos-parte2.md, §10) — indicadores, variáveis,
 * lançamentos, valores das variáveis e planos de ação.
 *
 * Escrito à mão a partir do information_schema de um banco recém-criado
 * (sql/modules/documentos.sql + migrações 004, 012 e 013) e conferido por
 * test/schema-confere.test.ts: colunas, tipos, nulidade, padrões, índices
 * (inclusive os que o MariaDB cria para as chaves estrangeiras, fk_doc_*) e
 * chaves estrangeiras com as regras de ON DELETE/ON UPDATE.
 *
 * O ON UPDATE CURRENT_TIMESTAMP de updated_at fica de fora de propósito: o
 * código novo grava updated_at = NOW() exatamente onde o PHP grava.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  date,
  datetime,
  decimal,
  index,
  int,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  text,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { flagPhp } from './flag';
import { intraLayouts } from './intranet';
import { users } from './nucleo';

const agora = sql`CURRENT_TIMESTAMP`;

/** Unidade (a aba "Unidades" foi descontinuada: unidade única, id = 1). */
export const docHospitals = mysqlTable(
  'doc_hospitals',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 200 }).notNull(),
    cnpj: varchar('cnpj', { length: 20 }),
    address: varchar('address', { length: 300 }),
    phone: varchar('phone', { length: 20 }),
    email: varchar('email', { length: 150 }),
    isActive: flagPhp('is_active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
    deletedAt: datetime('deleted_at', { mode: 'string' }),
  },
  (t) => [index('idx_doc_hospitals_active').on(t.isActive, t.deletedAt)],
);

/** Setores: a exclusão é lógica (deleted_at) e não toca os documentos (PD2). */
export const docSectors = mysqlTable(
  'doc_sectors',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => docHospitals.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    name: varchar('name', { length: 150 }).notNull(),
    /** Sigla: UTI, CC, PS... */
    code: varchar('code', { length: 30 }),
    description: text('description'),
    isActive: flagPhp('is_active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
    deletedAt: datetime('deleted_at', { mode: 'string' }),
  },
  (t) => [
    index('idx_doc_sectors_hospital').on(t.hospitalId),
    index('idx_doc_sectors_active').on(t.isActive, t.deletedAt),
  ],
);

/** Quem enxerga cada setor (o escopo de D11). */
export const docUserSectors = mysqlTable(
  'doc_user_sectors',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sectorId: int('sector_id', { unsigned: true })
      .notNull()
      .references(() => docSectors.id, { onDelete: 'cascade' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uk_doc_user_sector').on(t.userId, t.sectorId),
    index('idx_doc_us_sector').on(t.sectorId),
  ],
);

/** Categorias oferecidas no formulário; os documentos guardam o NOME (texto), sem chave estrangeira. */
export const docDocumentCategories = mysqlTable(
  'doc_document_categories',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 100 }).notNull(),
    description: varchar('description', { length: 255 }),
    /** Classe do Bootstrap Icons. */
    icon: varchar('icon', { length: 50 }),
    sortOrder: int('sort_order').notNull().default(0),
    isActive: flagPhp('is_active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [uniqueIndex('uk_doc_cat_name').on(t.name)],
);

/** Documentos controlados (is_controlled = 1) e não controlados (0); exclusão lógica. */
export const docDocuments = mysqlTable(
  'doc_documents',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => docHospitals.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    sectorId: int('sector_id', { unsigned: true }).references(() => docSectors.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    status: mysqlEnum('status', ['draft', 'pending_review', 'approved', 'expired', 'archived'])
      .notNull()
      .default('approved'),
    isControlled: flagPhp('is_controlled').notNull().default(true),
    title: varchar('title', { length: 250 }).notNull(),
    documentCode: varchar('document_code', { length: 50 }),
    category: varchar('category', { length: 100 }).notNull(),
    responsible: varchar('responsible', { length: 150 }),
    issuingBody: varchar('issuing_body', { length: 150 }),
    legalBasis: varchar('legal_basis', { length: 255 }),
    confidentiality: mysqlEnum('confidentiality', ['public', 'internal', 'restricted', 'confidential'])
      .notNull()
      .default('internal'),
    /** Obrigatória só nos controlados; inclui anos de 0001 a 1899 (DP-24). */
    expirationDate: date('expiration_date', { mode: 'string' }),
    notifyDaysBefore: int('notify_days_before', { unsigned: true }).notNull().default(30),
    reviewIntervalMonths: int('review_interval_months', { unsigned: true }).notNull().default(12),
    lastReviewedAt: datetime('last_reviewed_at', { mode: 'string' }),
    nextReviewDate: date('next_review_date', { mode: 'string' }),
    observations: text('observations'),
    /** Nome original do arquivo enviado. */
    fileName: varchar('file_name', { length: 255 }),
    /** Só o nome salvo em uploads/documentos/hospital_<id>/ (doc_<uniqid>.<ext>). */
    filePath: varchar('file_path', { length: 255 }),
    fileSize: bigint('file_size', { mode: 'number', unsigned: true }),
    /** Extensão (minúsculas). */
    fileType: varchar('file_type', { length: 10 }),
    /** MIME real (libmagic). */
    mimeType: varchar('mime_type', { length: 100 }),
    source: mysqlEnum('source', ['upload', 'editor']).notNull().default('upload'),
    contentHtml: mediumtext('content_html'),
    coverHtml: mediumtext('cover_html'),
    layoutId: int('layout_id', { unsigned: true }).references(() => intraLayouts.id, {
      onDelete: 'set null',
    }),
    coverLayoutId: int('cover_layout_id', { unsigned: true }).references(() => intraLayouts.id, {
      onDelete: 'set null',
    }),
    fontFamily: varchar('font_family', { length: 80 }),
    fontSize: varchar('font_size', { length: 10 }),
    currentVersion: int('current_version', { unsigned: true }).notNull().default(1),
    /** Ciclo de ciência: mudar de status ou de versão o incrementa (D98). */
    ackCycle: int('ack_cycle', { unsigned: true }).notNull().default(1),
    ackResetAt: datetime('ack_reset_at', { mode: 'string' }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    approvedBy: int('approved_by', { unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    approvedAt: datetime('approved_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
    deletedAt: datetime('deleted_at', { mode: 'string' }),
  },
  (t) => [
    index('idx_doc_docs_hospital').on(t.hospitalId),
    index('idx_doc_docs_sector').on(t.sectorId),
    index('idx_doc_docs_status').on(t.status),
    index('idx_doc_docs_expiration').on(t.expirationDate),
    index('idx_doc_docs_category').on(t.category),
    index('idx_doc_docs_deleted').on(t.deletedAt),
    index('idx_doc_docs_hosp_del_exp').on(t.hospitalId, t.deletedAt, t.expirationDate),
    index('idx_doc_docs_controlled').on(t.isControlled, t.deletedAt),
    index('fk_doc_docs_layout').on(t.layoutId),
    index('fk_doc_docs_cover_layout').on(t.coverLayoutId),
    index('fk_doc_docs_created_by').on(t.createdBy),
    index('fk_doc_docs_approved_by').on(t.approvedBy),
  ],
);

/**
 * Versões anteriores (o estado guardado antes de cada versão nova). Sem
 * chave estrangeira em layout_id/cover_layout_id: a versão guarda o id mesmo
 * que o layout seja excluído.
 */
export const docDocumentVersions = mysqlTable(
  'doc_document_versions',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    documentId: int('document_id', { unsigned: true })
      .notNull()
      .references(() => docDocuments.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    version: int('version', { unsigned: true }).notNull(),
    fileName: varchar('file_name', { length: 255 }),
    filePath: varchar('file_path', { length: 255 }),
    fileSize: bigint('file_size', { mode: 'number', unsigned: true }),
    fileType: varchar('file_type', { length: 10 }),
    mimeType: varchar('mime_type', { length: 100 }),
    contentHtml: mediumtext('content_html'),
    coverHtml: mediumtext('cover_html'),
    layoutId: int('layout_id', { unsigned: true }),
    coverLayoutId: int('cover_layout_id', { unsigned: true }),
    fontFamily: varchar('font_family', { length: 80 }),
    fontSize: varchar('font_size', { length: 10 }),
    /** Validade no momento desta versão. */
    expirationDate: date('expiration_date', { mode: 'string' }),
    notes: text('notes'),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uk_doc_doc_version').on(t.documentId, t.version),
    index('idx_doc_dv_document').on(t.documentId),
    index('fk_doc_dv_created_by').on(t.createdBy),
  ],
);

/** Linha do tempo do documento (D100): created, updated, status, version, ack_reset, acknowledged, reviewed, deleted. */
export const docDocumentHistory = mysqlTable(
  'doc_document_history',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    documentId: int('document_id', { unsigned: true })
      .notNull()
      .references(() => docDocuments.id, { onDelete: 'cascade' }),
    event: varchar('event', { length: 40 }).notNull(),
    fromStatus: varchar('from_status', { length: 30 }),
    toStatus: varchar('to_status', { length: 30 }),
    version: int('version', { unsigned: true }),
    cycle: int('cycle', { unsigned: true }),
    summary: varchar('summary', { length: 255 }),
    /** JSON (json_encode com JSON_UNESCAPED_UNICODE) dos campos alterados. */
    details: text('details'),
    userId: int('user_id', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_doc_hist_doc').on(t.documentId, t.id), index('fk_doc_hist_user').on(t.userId)],
);

/** Ciência: uma confirmação por usuário e ciclo (as dos ciclos anteriores ficam como histórico). */
export const docDocumentAcknowledgments = mysqlTable(
  'doc_document_acknowledgments',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    documentId: int('document_id', { unsigned: true })
      .notNull()
      .references(() => docDocuments.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    cycle: int('cycle', { unsigned: true }).notNull().default(1),
    documentVersion: int('document_version', { unsigned: true }),
    documentStatus: varchar('document_status', { length: 30 }),
    ipAddress: varchar('ip_address', { length: 45 }),
    acknowledgedAt: datetime('acknowledged_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uk_doc_ack_cycle').on(t.documentId, t.userId, t.cycle),
    index('idx_doc_ack_doc').on(t.documentId),
    index('idx_doc_ack_user').on(t.userId),
  ],
);

/**
 * Indicadores — tabela da parte 2. A parte 1 só conta os não excluídos por
 * setor (aba Setores, D104); declarada inteira porque o schema é conferido
 * coluna a coluna.
 */
export const docIndicators = mysqlTable(
  'doc_indicators',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => docHospitals.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    sectorId: int('sector_id', { unsigned: true }).references(() => docSectors.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    name: varchar('name', { length: 200 }).notNull(),
    type: mysqlEnum('type', ['daily', 'weekly', 'monthly', 'quarterly', 'semester', 'yearly'])
      .notNull()
      .default('monthly'),
    unit: varchar('unit', { length: 50 }),
    goal: varchar('goal', { length: 50 }),
    variables: varchar('variables', { length: 500 }),
    formula: varchar('formula', { length: 500 }),
    goalNumeric: decimal('goal_numeric', { precision: 15, scale: 4 }),
    goalDirection: mysqlEnum('goal_direction', ['higher_better', 'lower_better', 'target'])
      .notNull()
      .default('higher_better'),
    goalTolerance: decimal('goal_tolerance', { precision: 15, scale: 4 }).notNull().default('0.0000'),
    benchmarkValue: decimal('benchmark_value', { precision: 15, scale: 4 }),
    benchmarkSource: varchar('benchmark_source', { length: 200 }),
    responsibleUserId: int('responsible_user_id', { unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    accreditation: varchar('accreditation', { length: 200 }),
    templateSlug: varchar('template_slug', { length: 100 }),
    chartType: mysqlEnum('chart_type', ['line', 'bar', 'area']).notNull().default('line'),
    category: varchar('category', { length: 100 }),
    decimalPlaces: tinyint('decimal_places', { unsigned: true }).notNull().default(2),
    description: text('description'),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
    deletedAt: datetime('deleted_at', { mode: 'string' }),
  },
  (t) => [
    index('idx_doc_ind_hospital').on(t.hospitalId),
    index('idx_doc_ind_sector').on(t.sectorId),
    index('idx_doc_ind_type').on(t.type),
    index('idx_doc_ind_deleted').on(t.deletedAt),
    index('idx_doc_ind_hosp_del_name').on(t.hospitalId, t.deletedAt, t.name),
    index('idx_doc_ind_responsible').on(t.responsibleUserId),
    index('idx_doc_ind_accreditation').on(t.accreditation),
    index('fk_doc_ind_created_by').on(t.createdBy),
  ],
);

/**
 * Variáveis de um indicador (parte 2, docs/porte-documentos-parte2.md §10).
 * Apagar uma variável apaga em cascata os valores dela nos lançamentos
 * (fk_doc_idv_variable): o app pede confirmação antes (XI6).
 */
export const docIndicatorVariables = mysqlTable(
  'doc_indicator_variables',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    indicatorId: int('indicator_id', { unsigned: true })
      .notNull()
      .references(() => docIndicators.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    /** Comparado sem diferenciar maiúsculas pela collation da chave única (XI18). */
    code: varchar('code', { length: 30 }).notNull(),
    label: varchar('label', { length: 150 }).notNull(),
    unit: varchar('unit', { length: 50 }),
    displayOrder: int('display_order').notNull().default(0),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uk_doc_indvar_code').on(t.indicatorId, t.code),
    index('idx_doc_indvar_indicator').on(t.indicatorId),
  ],
);

/**
 * Lançamentos. A exclusão é lógica (deleted_at) e a chave única
 * (indicador, data) conta as linhas removidas: relançar uma data removida
 * reaproveita a linha (XI24, padrão a confirmar). `value` é DECIMAL(15,4)
 * e vai ao banco como o texto do float do PHP (DI64).
 */
export const docIndicatorData = mysqlTable(
  'doc_indicator_data',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    indicatorId: int('indicator_id', { unsigned: true })
      .notNull()
      .references(() => docIndicators.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    referenceDate: date('reference_date', { mode: 'string' }).notNull(),
    value: decimal('value', { precision: 15, scale: 4 }).notNull(),
    observations: text('observations'),
    recordedBy: int('recorded_by', { unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    deletedAt: datetime('deleted_at', { mode: 'string' }),
  },
  (t) => [
    uniqueIndex('uk_doc_inddata_indicator_date').on(t.indicatorId, t.referenceDate),
    index('idx_doc_inddata_indicator').on(t.indicatorId),
    index('idx_doc_inddata_date').on(t.referenceDate),
    index('fk_doc_inddata_recorded_by').on(t.recordedBy),
  ],
);

/** Valores das variáveis de cada lançamento (DECIMAL(18,6), texto do float do PHP). */
export const docIndicatorDataValues = mysqlTable(
  'doc_indicator_data_values',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    dataId: int('data_id', { unsigned: true })
      .notNull()
      .references(() => docIndicatorData.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    variableId: int('variable_id', { unsigned: true })
      .notNull()
      .references(() => docIndicatorVariables.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    value: decimal('value', { precision: 18, scale: 6 }).notNull(),
  },
  (t) => [
    uniqueIndex('uk_doc_datavar').on(t.dataId, t.variableId),
    index('idx_doc_idv_data').on(t.dataId),
    index('idx_doc_idv_variable').on(t.variableId),
  ],
);

/**
 * Planos de ação (PDCA). `data_id` e `created_at` existem e nenhuma tela os
 * usa; a exclusão é lógica e não há tela de exclusão (DI81). O ON UPDATE de
 * updated_at fica de fora: o app grava updated_at = NOW() onde o PHP grava.
 */
export const docIndicatorActions = mysqlTable(
  'doc_indicator_actions',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    indicatorId: int('indicator_id', { unsigned: true })
      .notNull()
      .references(() => docIndicators.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    dataId: int('data_id', { unsigned: true }).references(() => docIndicatorData.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    actionType: mysqlEnum('action_type', ['corrective', 'preventive', 'improvement'])
      .notNull()
      .default('corrective'),
    rootCause: text('root_cause'),
    verification: text('verification'),
    verifiedAt: datetime('verified_at', { mode: 'string' }),
    responsible: varchar('responsible', { length: 150 }),
    dueDate: date('due_date', { mode: 'string' }),
    status: mysqlEnum('status', ['pending', 'in_progress', 'done', 'cancelled']).notNull().default('pending'),
    completedAt: datetime('completed_at', { mode: 'string' }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
    deletedAt: datetime('deleted_at', { mode: 'string' }),
  },
  (t) => [
    index('idx_doc_ia_indicator').on(t.indicatorId),
    index('idx_doc_ia_status').on(t.status),
    index('idx_doc_ia_due').on(t.dueDate),
    index('fk_doc_ia_data').on(t.dataId),
    index('fk_doc_ia_created_by').on(t.createdBy),
  ],
);
