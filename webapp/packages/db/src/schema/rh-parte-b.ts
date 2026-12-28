/**
 * Tabelas que a parte (b) do porte do RH lê ou grava e que a parte (a) não
 * declarou (docs/porte-rh.md, §26 e §27): histórico de renovação dos
 * vencimentos, férias, modelos de turno e escalas, catálogo de vacinas,
 * registros de vacina por funcionário e pedidos de vacina.
 *
 * Escrito à mão a partir do information_schema de um banco recém-criado
 * (sql/modules/rh.sql e as migrações do RH, por scripts/banco-local.php) e
 * conferido por test/schema-confere.test.ts: colunas, tipos, nulidade,
 * padrões, índices (inclusive os que o MariaDB cria para as chaves
 * estrangeiras, fk_rh_*) e chaves estrangeiras com as regras.
 *
 * O ON UPDATE CURRENT_TIMESTAMP de updated_at fica de fora de propósito: o
 * banco grava a coluna e o código novo nunca a grava, como o PHP.
 *
 * As flags que o motor de vacinas compara com `(int) coluna === 1` (ou
 * `=== 0`) — serology_required, applies_to_all e active do catálogo,
 * verified e submitted_by_employee do registro (Vaccine.php:175, :183, :219,
 * :221, :273) — e o active dos modelos de turno (filtrado por `active = 1`
 * no SQL, ShiftTemplate.php:9) usam flagNumerica: um 2 gravado por SQL manual
 * não é "sim" ali, e o flagPhp diria que é. O "Ativar/inativar" do catálogo
 * grava `1 - active` (VaccineController.php:446).
 *
 * rh_requests (pedido de férias pelo funcionário, coluna vacation_id) é
 * declarada com a parte (c), dona das solicitações ao RH (DR129); a coluna
 * vacation_id de rh_schedules (DR109) entra com a migração do D 002 (etapa 11,
 * V4) e está declarada em rhSchedules (rh.ts), cobrada pelo schema-confere.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  date,
  datetime,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  smallint,
  text,
  time,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { flagNumerica } from './flag';
import { users } from './nucleo';
import { rhDepartments, rhEmployees, rhExpirations } from './rh';

const agora = sql`CURRENT_TIMESTAMP`;

/** Valores dos ENUM da parte (b) (sql/modules/rh.sql e migrações), na ordem da coluna. */
export const STATUS_FERIAS_RH = [
  'planejada',
  'solicitada',
  'aprovada',
  'em_gozo',
  'concluida',
  'rejeitada',
] as const;
export const TIPOS_ESCALA_RH = ['regular', 'extra', 'sobreaviso', 'cobertura'] as const;
export const SITUACOES_ESCALA_RH = [
  'agendado',
  'confirmado',
  'realizado',
  'falta',
  'troca_pendente',
  'trocado',
] as const;
export const CATEGORIAS_VACINA_RH = ['obrigatoria', 'pni_rotina', 'recomendada'] as const;
export const TIPOS_REGISTRO_VACINA_RH = ['dose', 'dispensa', 'sorologia', 'esquema_previo'] as const;
export const TIPOS_SOLICITACAO_VACINA_RH = ['renovacao', 'pendente'] as const;
export const STATUS_SOLICITACAO_VACINA_RH = ['aberta', 'enviada', 'concluida', 'cancelada'] as const;

/** Histórico das renovações de vencimento (RHB15, RHB16): uma linha por renovação, levada junto com o vencimento. */
export const rhExpirationHistory = mysqlTable(
  'rh_expiration_history',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    expirationId: int('expiration_id', { unsigned: true })
      .notNull()
      .references(() => rhExpirations.id, { onDelete: 'cascade' }),
    oldExpiryDate: date('old_expiry_date', { mode: 'string' }).notNull(),
    newExpiryDate: date('new_expiry_date', { mode: 'string' }).notNull(),
    notes: text('notes'),
    renewedBy: int('renewed_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_rh_exphist_exp').on(t.expirationId), index('fk_rh_exphist_user').on(t.renewedBy)],
);

/**
 * Férias (RHB34 a RHB43). start_date/end_date nulos numa "planejada" sem
 * datas; o bloco na agenda (rh_schedules) é ligado pela coluna
 * rh_schedules.vacation_id (migração do D 002, DR109); as linhas antigas que
 * o preenchimento não ligou continuam reconhecidas pelo título
 * `Ferias: <nome> [vac:<id>]`.
 */
export const rhVacations = mysqlTable(
  'rh_vacations',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    periodStart: date('period_start', { mode: 'string' }).notNull(),
    periodEnd: date('period_end', { mode: 'string' }).notNull(),
    startDate: date('start_date', { mode: 'string' }),
    endDate: date('end_date', { mode: 'string' }),
    days: int('days', { unsigned: true }).notNull().default(30),
    soldDays: int('sold_days', { unsigned: true }).notNull().default(0),
    installment: tinyint('installment', { unsigned: true }).notNull().default(1),
    status: mysqlEnum('status', STATUS_FERIAS_RH).notNull().default('planejada'),
    approvedBy: int('approved_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    approvedAt: datetime('approved_at', { mode: 'string' }),
    notes: text('notes'),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_vac_employee').on(t.employeeId, t.periodStart),
    index('idx_rh_vac_status').on(t.status),
    index('idx_rh_vac_dates').on(t.startDate, t.endDate),
    index('fk_rh_vac_approver').on(t.approvedBy),
    index('fk_rh_vac_creator').on(t.createdBy),
  ],
);

/** Modelos de turno (RHB51; sem tela no PHP, lidos pelo formulário de escala, DR111). */
export const rhShiftTemplates = mysqlTable('rh_shift_templates', {
  id: int('id', { unsigned: true }).autoincrement().primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  workHours: int('work_hours', { unsigned: true }).notNull().default(12),
  restHours: int('rest_hours', { unsigned: true }).notNull().default(36),
  color: varchar('color', { length: 7 }).notNull().default('#0d6efd'),
  active: flagNumerica('active').notNull().default(1),
  createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
});

/**
 * Escalas (RHB44 a RHB52). swap_with_id aponta para outra escala sem chave
 * estrangeira (a troca sobrevive à exclusão da outra ponta, como no PHP).
 */
export const rhShifts = mysqlTable(
  'rh_shifts',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    departmentId: int('department_id', { unsigned: true }).references(() => rhDepartments.id, {
      onDelete: 'set null',
    }),
    templateId: int('template_id', { unsigned: true }).references(() => rhShiftTemplates.id, {
      onDelete: 'set null',
    }),
    shiftDate: date('shift_date', { mode: 'string' }).notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    type: mysqlEnum('type', TIPOS_ESCALA_RH).notNull().default('regular'),
    status: mysqlEnum('status', SITUACOES_ESCALA_RH).notNull().default('agendado'),
    swapWithId: bigint('swap_with_id', { mode: 'number', unsigned: true }),
    notes: text('notes'),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_shift_emp_date').on(t.employeeId, t.shiftDate),
    index('idx_rh_shift_dept_date').on(t.departmentId, t.shiftDate),
    index('idx_rh_shift_status').on(t.status),
    index('fk_rh_shift_template').on(t.templateId),
    index('fk_rh_shift_creator').on(t.createdBy),
  ],
);

/**
 * Catálogo de vacinas (RHB55, RHB63). `key` é única (o catálogo novo
 * gera a chave como o PHP, DR123); as listas de dias (dose_schedule_days,
 * dose_min_gap_days, dose_min_from_first_days) são texto "0,30,180"
 * normalizado (normalizarListaDeDias no contrato).
 */
export const rhVaccines = mysqlTable(
  'rh_vaccines',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    key: varchar('key', { length: 40 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    category: mysqlEnum('category', CATEGORIAS_VACINA_RH).notNull().default('recomendada'),
    target: varchar('target', { length: 200 }),
    dosesTotal: tinyint('doses_total', { unsigned: true }).notNull().default(1),
    schedule: varchar('schedule', { length: 200 }),
    nextDoseDays: smallint('next_dose_days', { unsigned: true }),
    doseScheduleDays: varchar('dose_schedule_days', { length: 100 }),
    doseMinGapDays: varchar('dose_min_gap_days', { length: 100 }),
    doseMinFromFirstDays: varchar('dose_min_from_first_days', { length: 100 }),
    boosterMonths: smallint('booster_months', { unsigned: true }),
    validityRule: varchar('validity_rule', { length: 255 }),
    serology: varchar('serology', { length: 120 }),
    serologyRequired: flagNumerica('serology_required'),
    appliesToAll: flagNumerica('applies_to_all').notNull().default(1),
    notes: text('notes'),
    sources: text('sources'),
    active: flagNumerica('active').notNull().default(1),
    sortOrder: int('sort_order').notNull().default(0),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [uniqueIndex('uq_rh_vac_key').on(t.key)],
);

/**
 * Registros de vacina por funcionário (dose, dispensa, sorologia, esquema
 * prévio; RHB55 a RHB62). Dado de saúde: nada destas colunas vai a log,
 * auditoria ou saída de rotina (só ids e contagens). verified_by não tem
 * chave estrangeira nem índice (como no PHP); file_path é o token privado
 * `storage/uploads/vaccines/<nome>`.
 */
export const rhEmployeeVaccines = mysqlTable(
  'rh_employee_vaccines',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    vaccineId: int('vaccine_id', { unsigned: true })
      .notNull()
      .references(() => rhVaccines.id, { onDelete: 'cascade' }),
    kind: mysqlEnum('kind', TIPOS_REGISTRO_VACINA_RH).notNull().default('dose'),
    doseNumber: tinyint('dose_number', { unsigned: true }),
    doseLabel: varchar('dose_label', { length: 40 }),
    appliedAt: date('applied_at', { mode: 'string' }),
    validUntil: date('valid_until', { mode: 'string' }),
    batch: varchar('batch', { length: 60 }),
    manufacturer: varchar('manufacturer', { length: 80 }),
    result: varchar('result', { length: 60 }),
    reason: varchar('reason', { length: 200 }),
    filePath: varchar('file_path', { length: 500 }),
    fileOriginalName: varchar('file_original_name', { length: 255 }),
    notes: text('notes'),
    verified: flagNumerica('verified').notNull().default(1),
    verifiedBy: int('verified_by', { unsigned: true }),
    submittedByEmployee: flagNumerica('submitted_by_employee').notNull().default(0),
    alertNotifiedAt: datetime('alert_notified_at', { mode: 'string' }),
    expiredNotifiedAt: datetime('expired_notified_at', { mode: 'string' }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_ev_emp').on(t.employeeId, t.vaccineId, t.appliedAt),
    index('idx_rh_ev_valid').on(t.validUntil),
    index('fk_rh_ev_vac').on(t.vaccineId),
    index('fk_rh_ev_user').on(t.createdBy),
  ],
);

/**
 * Pedidos de vacina ao funcionário (renovação ou pendente; RHB54,
 * RHB59 a RHB62, RHB65). closed_by não tem chave estrangeira (como no PHP).
 */
export const rhVaccineRequests = mysqlTable(
  'rh_vaccine_requests',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    vaccineId: int('vaccine_id', { unsigned: true })
      .notNull()
      .references(() => rhVaccines.id, { onDelete: 'cascade' }),
    kind: mysqlEnum('kind', TIPOS_SOLICITACAO_VACINA_RH).notNull().default('renovacao'),
    requestedBy: int('requested_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    dueDate: date('due_date', { mode: 'string' }),
    message: text('message'),
    status: mysqlEnum('status', STATUS_SOLICITACAO_VACINA_RH).notNull().default('aberta'),
    employeeVaccineId: int('employee_vaccine_id', { unsigned: true }).references(
      () => rhEmployeeVaccines.id,
      {
        onDelete: 'set null',
      },
    ),
    employeeNote: text('employee_note'),
    respondedAt: datetime('responded_at', { mode: 'string' }),
    closedBy: int('closed_by', { unsigned: true }),
    closedAt: datetime('closed_at', { mode: 'string' }),
    notifiedAt: datetime('notified_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_vr_emp').on(t.employeeId, t.status),
    index('idx_rh_vr_status').on(t.status, t.createdAt),
    index('fk_rh_vr_vac').on(t.vaccineId),
    index('fk_rh_vr_ev').on(t.employeeVaccineId),
    index('fk_rh_vr_req').on(t.requestedBy),
  ],
);
