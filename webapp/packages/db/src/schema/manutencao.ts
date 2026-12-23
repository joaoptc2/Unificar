/**
 * Tabelas do módulo Manutenção que a parte (a) do porte lê ou grava
 * (docs/porte-manutencao.md, §8 e §10): unidade, setores, categorias,
 * equipamentos, ordens de serviço com o histórico e as peças, estoque (o
 * saldo e as movimentações que a OS mexe), técnicos (busca), locais com QR,
 * planos preventivos e calibrações (lidos no histórico do equipamento).
 *
 * Escrito à mão a partir do information_schema de um banco recém-criado
 * (sql/modules/manutencao.sql + migração 007) e conferido por
 * test/schema-confere.test.ts: colunas, tipos, nulidade, padrões, índices
 * (inclusive os que o MariaDB cria para as chaves estrangeiras, fk_man_*) e
 * chaves estrangeiras com as regras de ON DELETE/ON UPDATE.
 *
 * O ON UPDATE CURRENT_TIMESTAMP de updated_at fica de fora de propósito: o
 * banco grava a coluna e o código novo nunca a grava, como o PHP.
 *
 * A parte (b) (docs/porte-manutencao.md §18.10) acrescenta os checklists e as
 * execuções de limpeza e as rotas e execuções de inspeção. Ficam de fora
 * man_os_checklists e man_os_attachments: nenhuma tela do PHP as lê ou grava.
 */
import { sql } from 'drizzle-orm';
import {
  char,
  date,
  datetime,
  decimal,
  index,
  int,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  smallint,
  text,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { users } from './nucleo';

const agora = sql`CURRENT_TIMESTAMP`;
const ativoInativo = ['active', 'inactive'] as const;
const criticidades = ['low', 'medium', 'high', 'critical'] as const;

/** Unidade (unidade única hoje: settings default_hospital_id, padrão 1). */
export const manHospitals = mysqlTable('man_hospitals', {
  id: int('id', { unsigned: true }).autoincrement().primaryKey(),
  name: varchar('name', { length: 200 }).notNull(),
  cnpj: varchar('cnpj', { length: 20 }),
  address: varchar('address', { length: 255 }),
  city: varchar('city', { length: 100 }),
  state: varchar('state', { length: 2 }),
  phone: varchar('phone', { length: 20 }),
  email: varchar('email', { length: 150 }),
  contactPerson: varchar('contact_person', { length: 150 }),
  status: mysqlEnum('status', ativoInativo).notNull().default('active'),
  createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  updatedAt: datetime('updated_at', { mode: 'string' }),
});

/** Setores (configuração na Administração, MA23-MA26). */
export const manSectors = mysqlTable(
  'man_sectors',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),
    status: mysqlEnum('status', ativoInativo).notNull().default('active'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_man_sectors_hospital').on(t.hospitalId)],
);

/** Categorias de equipamentos (MA27). */
export const manEquipmentCategories = mysqlTable(
  'man_equipment_categories',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_man_eqcat_hospital').on(t.hospitalId)],
);

/**
 * Equipamentos. `asset_code` é o código de 12 dígitos com a chave única
 * (migração 007) — a única garantia atômica contra dois códigos iguais
 * (MA46); `code` é o código patrimonial livre.
 */
export const manEquipment = mysqlTable(
  'man_equipment',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    sectorId: int('sector_id', { unsigned: true }).references(() => manSectors.id, { onDelete: 'set null' }),
    categoryId: int('category_id', { unsigned: true }).references(() => manEquipmentCategories.id, {
      onDelete: 'set null',
    }),
    code: varchar('code', { length: 50 }),
    assetCode: char('asset_code', { length: 12 }),
    name: varchar('name', { length: 200 }).notNull(),
    manufacturer: varchar('manufacturer', { length: 150 }),
    model: varchar('model', { length: 150 }),
    serialNumber: varchar('serial_number', { length: 100 }),
    acquisitionDate: date('acquisition_date', { mode: 'string' }),
    installationDate: date('installation_date', { mode: 'string' }),
    usefulLifeYears: smallint('useful_life_years', { unsigned: true }),
    deactivationDate: datetime('deactivation_date', { mode: 'string' }),
    deactivationReason: text('deactivation_reason'),
    criticality: mysqlEnum('criticality', criticidades).notNull().default('medium'),
    status: mysqlEnum('status', ['active', 'maintenance', 'inactive', 'broken']).notNull().default('active'),
    description: text('description'),
    /** Gravado na criação (32 hex); nenhuma tela o lê. */
    qrToken: varchar('qr_token', { length: 64 }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }),
  },
  (t) => [
    index('idx_man_equip_hospital').on(t.hospitalId),
    index('idx_man_equip_sector').on(t.sectorId),
    index('idx_man_equip_category').on(t.categoryId),
    index('idx_man_equip_status').on(t.status),
    uniqueIndex('uk_man_equipment_asset_code').on(t.assetCode),
  ],
);

/**
 * Ordens de serviço. `os_number` tem chave única (o novo sorteio na colisão,
 * MA16); `photo_path` guarda o token `os_photos/<nome>` do serviço de
 * arquivos; `anonymous_token`/`tracking_token` são os das páginas públicas.
 * `estimated_hours`, `actual_hours` e `checklist_*` não são usados nesta
 * parte (o checklist é da parte b).
 */
export const manServiceOrders = mysqlTable(
  'man_service_orders',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    equipmentId: int('equipment_id', { unsigned: true }).references(() => manEquipment.id, {
      onDelete: 'set null',
    }),
    osNumber: varchar('os_number', { length: 30 }).notNull(),
    type: mysqlEnum('type', ['preventive', 'corrective', 'predictive', 'calibration', 'inspection'])
      .notNull()
      .default('corrective'),
    priority: mysqlEnum('priority', criticidades).notNull().default('medium'),
    status: mysqlEnum('status', ['open', 'in_progress', 'waiting_part', 'completed', 'cancelled'])
      .notNull()
      .default('open'),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),
    solution: text('solution'),
    observation: text('observation'),
    photoPath: varchar('photo_path', { length: 255 }),
    signatureData: mediumtext('signature_data'),
    assignedTo: int('assigned_to', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    scheduledDate: date('scheduled_date', { mode: 'string' }),
    startedAt: datetime('started_at', { mode: 'string' }),
    completedAt: datetime('completed_at', { mode: 'string' }),
    downtimeStart: datetime('downtime_start', { mode: 'string' }),
    downtimeEnd: datetime('downtime_end', { mode: 'string' }),
    estimatedHours: decimal('estimated_hours', { precision: 6, scale: 2 }),
    actualHours: decimal('actual_hours', { precision: 6, scale: 2 }),
    laborHours: decimal('labor_hours', { precision: 6, scale: 2 }),
    laborCostPerHour: decimal('labor_cost_per_hour', { precision: 10, scale: 2 }),
    cost: decimal('cost', { precision: 12, scale: 2 }).default('0.00'),
    checklistTemplateId: int('checklist_template_id', { unsigned: true }),
    checklistChecked: text('checklist_checked'),
    anonymousToken: varchar('anonymous_token', { length: 64 }),
    trackingToken: varchar('tracking_token', { length: 64 }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }),
  },
  (t) => [
    uniqueIndex('uk_man_os_number').on(t.osNumber),
    index('idx_man_os_hospital').on(t.hospitalId),
    index('idx_man_os_equipment').on(t.equipmentId),
    index('idx_man_os_status').on(t.status),
    index('idx_man_os_assigned').on(t.assignedTo),
    index('idx_man_os_created_by').on(t.createdBy),
    index('idx_man_os_anonymous').on(t.anonymousToken),
    index('idx_man_os_tracking').on(t.trackingToken),
  ],
);

/** Histórico da OS: sai com a OS (CASCADE). `user_id` não tem chave estrangeira (o nome fica). */
export const manOsHistory = mysqlTable(
  'man_os_history',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    osId: int('os_id', { unsigned: true })
      .notNull()
      .references(() => manServiceOrders.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true }),
    userName: varchar('user_name', { length: 200 }),
    action: varchar('action', { length: 100 }).notNull(),
    details: text('details'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_man_osh_os').on(t.osId)],
);

/** Peças do estoque (esta parte só lê e mexe no saldo). */
export const manParts = mysqlTable(
  'man_parts',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 50 }),
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    unit: varchar('unit', { length: 20 }).default('un'),
    quantity: int('quantity').notNull().default(0),
    minQuantity: int('min_quantity').notNull().default(5),
    unitCost: decimal('unit_cost', { precision: 12, scale: 2 }).default('0.00'),
    supplier: varchar('supplier', { length: 150 }),
    location: varchar('location', { length: 100 }),
    status: mysqlEnum('status', ativoInativo).notNull().default('active'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }),
  },
  (t) => [index('idx_man_parts_hospital').on(t.hospitalId)],
);

/** Peças usadas na OS: saem com a OS (CASCADE); peça usada não sai do estoque (RESTRICT). */
export const manOsParts = mysqlTable(
  'man_os_parts',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    osId: int('os_id', { unsigned: true })
      .notNull()
      .references(() => manServiceOrders.id, { onDelete: 'cascade' }),
    partId: int('part_id', { unsigned: true })
      .notNull()
      .references(() => manParts.id, { onDelete: 'restrict' }),
    quantity: int('quantity').notNull().default(1),
    unitCost: decimal('unit_cost', { precision: 12, scale: 2 }).notNull().default('0.00'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_man_osp_os').on(t.osId), index('idx_man_osp_part').on(t.partId)],
);

/** Movimentações de estoque (a OS grava 'exit' e 'entry'). */
export const manStockMovements = mysqlTable(
  'man_stock_movements',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    partId: int('part_id', { unsigned: true })
      .notNull()
      .references(() => manParts.id, { onDelete: 'cascade' }),
    type: mysqlEnum('type', ['entry', 'exit', 'adjustment']).notNull(),
    quantity: int('quantity').notNull(),
    reason: varchar('reason', { length: 255 }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_man_sm_hospital').on(t.hospitalId),
    index('idx_man_sm_part').on(t.partId),
    index('fk_man_sm_user').on(t.createdBy),
  ],
);

/** Técnicos (lidos só pela busca nesta parte). */
export const manTechnicians = mysqlTable(
  'man_technicians',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 200 }).notNull(),
    specialty: varchar('specialty', { length: 150 }),
    phone: varchar('phone', { length: 20 }),
    email: varchar('email', { length: 150 }),
    crea: varchar('crea', { length: 50 }),
    status: mysqlEnum('status', ['available', 'busy', 'off', 'inactive']).notNull().default('available'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_man_tech_hospital').on(t.hospitalId), index('fk_man_tech_user').on(t.userId)],
);

/** Locais com QR: `token` com chave única, o endereço público do local (MA76). */
export const manQrLocations = mysqlTable(
  'man_qr_locations',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    sectorId: int('sector_id', { unsigned: true }).references(() => manSectors.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    token: varchar('token', { length: 64 }).notNull(),
    status: mysqlEnum('status', ativoInativo).notNull().default('active'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uk_man_qr_token').on(t.token),
    index('idx_man_qr_hospital').on(t.hospitalId),
    index('fk_man_qr_sector').on(t.sectorId),
  ],
);

/** Planos preventivos (lidos no histórico do equipamento e no destaque de MA87). */
export const manMaintenancePlans = mysqlTable(
  'man_maintenance_plans',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    equipmentId: int('equipment_id', { unsigned: true }).references(() => manEquipment.id, {
      onDelete: 'set null',
    }),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    frequency: mysqlEnum('frequency', [
      'daily',
      'weekly',
      'biweekly',
      'monthly',
      'quarterly',
      'semiannual',
      'annual',
    ])
      .notNull()
      .default('monthly'),
    nextDate: date('next_date', { mode: 'string' }),
    lastExecuted: datetime('last_executed', { mode: 'string' }),
    status: mysqlEnum('status', ativoInativo).notNull().default('active'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_man_mp_hospital').on(t.hospitalId),
    index('idx_man_mp_equipment').on(t.equipmentId),
    index('idx_man_mp_next_date').on(t.nextDate),
  ],
);

/** Calibrações (lidas no histórico do equipamento; saem com o equipamento). */
export const manEquipmentCalibrations = mysqlTable(
  'man_equipment_calibrations',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    equipmentId: int('equipment_id', { unsigned: true })
      .notNull()
      .references(() => manEquipment.id, { onDelete: 'cascade' }),
    calibrationDate: date('calibration_date', { mode: 'string' }).notNull(),
    nextDate: date('next_date', { mode: 'string' }).notNull(),
    responsibleBody: varchar('responsible_body', { length: 200 }),
    responsiblePerson: varchar('responsible_person', { length: 200 }),
    result: mysqlEnum('result', ['conforme', 'nao_conforme', 'conforme_com_ressalvas'])
      .notNull()
      .default('conforme'),
    certificatePath: varchar('certificate_path', { length: 255 }),
    observations: text('observations'),
    cost: decimal('cost', { precision: 12, scale: 2 }).default('0.00'),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }),
  },
  (t) => [
    index('idx_man_calib_hospital').on(t.hospitalId),
    index('idx_man_calib_equipment').on(t.equipmentId),
    index('idx_man_calib_next_date').on(t.nextDate),
    index('fk_man_calib_user').on(t.createdBy),
  ],
);

// ── Parte (b): limpeza e inspeções (docs/porte-manutencao.md §18.10) ──────────

/** Checklists de limpeza (MA246-MA248): itens em JSON (`checklist_items`, como o PHP grava). */
export const manCleaningSchedules = mysqlTable(
  'man_cleaning_schedules',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    sectorId: int('sector_id', { unsigned: true }).references(() => manSectors.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 200 }).notNull(),
    type: mysqlEnum('type', ['concurrent', 'terminal', 'preparatory']).notNull().default('concurrent'),
    frequency: mysqlEnum('frequency', ['daily', 'weekly', 'biweekly', 'monthly', 'on_demand'])
      .notNull()
      .default('daily'),
    checklistItems: text('checklist_items'),
    instructions: text('instructions'),
    status: mysqlEnum('status', ativoInativo).notNull().default('active'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_man_cs_hospital').on(t.hospitalId), index('idx_man_cs_sector').on(t.sectorId)],
);

/**
 * Execuções de limpeza (MA249-MA251): `checked_items` nos dois formatos
 * (DM107); `signature_data` é dado pessoal, lido só sob demanda (XM118).
 */
export const manCleaningExecutions = mysqlTable(
  'man_cleaning_executions',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    scheduleId: int('schedule_id', { unsigned: true }).references(() => manCleaningSchedules.id, {
      onDelete: 'set null',
    }),
    sectorId: int('sector_id', { unsigned: true }).references(() => manSectors.id, { onDelete: 'set null' }),
    type: mysqlEnum('type', ['concurrent', 'terminal', 'preparatory']).notNull().default('concurrent'),
    executedByName: varchar('executed_by_name', { length: 200 }).notNull(),
    executedByUser: int('executed_by_user', { unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
    }),
    executedAt: datetime('executed_at', { mode: 'string' }).notNull().default(agora),
    checkedItems: text('checked_items'),
    compliancePct: tinyint('compliance_pct', { unsigned: true }),
    photoPath: varchar('photo_path', { length: 255 }),
    signatureData: mediumtext('signature_data'),
    observation: text('observation'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_man_ce_hospital').on(t.hospitalId),
    index('idx_man_ce_schedule').on(t.scheduleId),
    index('idx_man_ce_sector').on(t.sectorId),
    index('idx_man_ce_executed_at').on(t.executedAt),
    index('fk_man_ce_user').on(t.executedByUser),
  ],
);

/** Rotas de inspeção (MA253-MA254): locais em JSON (`locations`). */
export const manInspectionRoutes = mysqlTable(
  'man_inspection_routes',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    locations: text('locations').notNull(),
    status: mysqlEnum('status', ativoInativo).notNull().default('active'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_man_ir_hospital').on(t.hospitalId)],
);

/** Execuções de inspeção (MA255-MA257): saem com a rota (CASCADE, DM108). */
export const manInspectionExecutions = mysqlTable(
  'man_inspection_executions',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    hospitalId: int('hospital_id', { unsigned: true })
      .notNull()
      .references(() => manHospitals.id, { onDelete: 'cascade' }),
    routeId: int('route_id', { unsigned: true })
      .notNull()
      .references(() => manInspectionRoutes.id, { onDelete: 'cascade' }),
    executedBy: int('executed_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    executedByName: varchar('executed_by_name', { length: 200 }),
    results: text('results').notNull(),
    photoPath: varchar('photo_path', { length: 255 }),
    observation: text('observation'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_man_ie_route').on(t.routeId),
    index('fk_man_ie_hospital').on(t.hospitalId),
    index('fk_man_ie_user').on(t.executedBy),
  ],
);
