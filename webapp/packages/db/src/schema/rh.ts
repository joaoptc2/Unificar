/**
 * Tabelas do módulo RH que a parte (a) do porte lê ou grava
 * (docs/porte-rh.md, §8 e §10): departamentos, cargos, funcionários, o
 * vínculo usuário ↔ funcionário, a ficha funcional (documentos, histórico,
 * atestados, vencimentos e agenda gravados pelo cadastro e pelo atestado,
 * pontos, elogios, catálogo e registros de treinamento, histórico salarial,
 * assinaturas, dependentes e advertências).
 *
 * Escrito à mão a partir do information_schema de um banco recém-criado
 * (sql/modules/rh.sql) e conferido por test/schema-confere.test.ts: colunas,
 * tipos, nulidade, padrões, índices (inclusive os que o MariaDB cria para as
 * chaves estrangeiras, fk_rh_*) e chaves estrangeiras com as regras.
 *
 * O ON UPDATE CURRENT_TIMESTAMP de updated_at fica de fora de propósito: o
 * banco grava a coluna e o código novo nunca a grava, como o PHP.
 *
 * As tabelas das partes (b) e (c) (férias, escalas, vacinas, comunicados,
 * pesquisas, recrutamento, onboarding, brindes, solicitações, denúncias...)
 * entram com elas; o encaixe está no §12 da especificação.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  date,
  datetime,
  decimal,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  time,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { flagPhp } from './flag';
import { users } from './nucleo';
// Só dentro das referências (preguiçosas): o import circular com rh-parte-b não pesa.
import { rhVacations } from './rh-parte-b';

const agora = sql`CURRENT_TIMESTAMP`;

/** Valores dos ENUM do RH (sql/modules/rh.sql), na ordem da coluna. */
export const GENEROS_RH = ['M', 'F', 'O'] as const;
export const CONTRATOS_RH = ['CLT', 'PJ', 'Temporario', 'Estagio', 'Terceirizado'] as const;
export const STATUS_FUNCIONARIO = ['ativo', 'afastado', 'desligado'] as const;
export const TIPOS_DOCUMENTO_RH = [
  'RG',
  'CPF',
  'Contrato',
  'Certificado',
  'Atestado',
  'Treinamento',
  'EPI',
  'Outro',
] as const;
export const TIPOS_REGISTRO_RH = [
  'admissao',
  'promocao',
  'transferencia',
  'afastamento',
  'retorno',
  'desligamento',
  'alteracao',
  'observacao',
] as const;
export const TIPOS_VENCIMENTO_RH = [
  'exame_periodico',
  'aso_admissional',
  'aso_demissional',
  'aso_periodico',
  'certificacao',
  'treinamento',
  'conselho_regional',
  'outro',
] as const;
export const STATUS_VENCIMENTO_RH = ['valido', 'proximo_vencimento', 'vencido'] as const;
export const TIPOS_EVENTO_AGENDA_RH = [
  'compromisso',
  'vencimento',
  'reuniao',
  'treinamento',
  'outro',
] as const;
export const PARENTESCOS_RH = ['conjuge', 'filho', 'filha', 'pai', 'mae', 'outro'] as const;
export const TIPOS_ADVERTENCIA_RH = ['verbal', 'escrita', 'suspensao'] as const;

/** Departamentos (setores do RH): nome único na collation do banco (RHA31). */
export const rhDepartments = mysqlTable(
  'rh_departments',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),
    active: flagPhp('active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [uniqueIndex('uk_rh_department_name').on(t.name)],
);

/** Cargos (RHA35). */
export const rhJobPositions = mysqlTable(
  'rh_job_positions',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    title: varchar('title', { length: 150 }).notNull(),
    departmentId: int('department_id', { unsigned: true }).references(() => rhDepartments.id, {
      onDelete: 'set null',
    }),
    description: text('description'),
    active: flagPhp('active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_rh_position_dept').on(t.departmentId)],
);

/**
 * Funcionários. `cpf` é gravado só com dígitos e tem chave única (a
 * anonimização do app grava um marcador que não colide, XR9); `photo` guarda
 * o token `uploads/employees/<nome>` do serviço de arquivos.
 */
export const rhEmployees = mysqlTable(
  'rh_employees',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    fullName: varchar('full_name', { length: 200 }).notNull(),
    cpf: varchar('cpf', { length: 14 }).notNull(),
    birthDate: date('birth_date', { mode: 'string' }).notNull(),
    gender: mysqlEnum('gender', GENEROS_RH).notNull(),
    phone: varchar('phone', { length: 20 }),
    email: varchar('email', { length: 200 }),
    addressStreet: varchar('address_street', { length: 255 }),
    addressNumber: varchar('address_number', { length: 20 }),
    addressComplement: varchar('address_complement', { length: 100 }),
    addressNeighborhood: varchar('address_neighborhood', { length: 100 }),
    addressCity: varchar('address_city', { length: 100 }),
    addressState: varchar('address_state', { length: 2 }),
    addressZip: varchar('address_zip', { length: 10 }),
    jobPositionId: int('job_position_id', { unsigned: true }).references(() => rhJobPositions.id, {
      onDelete: 'set null',
    }),
    departmentId: int('department_id', { unsigned: true }).references(() => rhDepartments.id, {
      onDelete: 'set null',
    }),
    admissionDate: date('admission_date', { mode: 'string' }).notNull(),
    contractType: mysqlEnum('contract_type', CONTRATOS_RH).notNull().default('CLT'),
    status: mysqlEnum('status', STATUS_FUNCIONARIO).notNull().default('ativo'),
    terminationDate: date('termination_date', { mode: 'string' }),
    leaveDate: date('leave_date', { mode: 'string' }),
    returnDate: date('return_date', { mode: 'string' }),
    regionalCouncil: varchar('regional_council', { length: 50 }),
    councilNumber: varchar('council_number', { length: 50 }),
    councilExpiry: date('council_expiry', { mode: 'string' }),
    asoAdmissionalDate: date('aso_admissional_date', { mode: 'string' }),
    asoNextDate: date('aso_next_date', { mode: 'string' }),
    photo: varchar('photo', { length: 255 }),
    notes: text('notes'),
    anonymizedAt: datetime('anonymized_at', { mode: 'string' }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uk_rh_employee_cpf').on(t.cpf),
    index('idx_rh_employee_name').on(t.fullName),
    index('idx_rh_employee_status').on(t.status),
    index('idx_rh_employee_dept').on(t.departmentId),
    index('idx_rh_employee_position').on(t.jobPositionId),
    index('idx_rh_employee_admission').on(t.admissionDate),
    index('fk_rh_employee_creator').on(t.createdBy),
  ],
);

/** Vínculo da conta global com o funcionário (RHA67): um funcionário por conta, uma conta por funcionário. */
export const rhUserProfile = mysqlTable(
  'rh_user_profile',
  {
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    employeeId: int('employee_id', { unsigned: true }).references(() => rhEmployees.id, {
      onDelete: 'set null',
    }),
    departmentId: int('department_id', { unsigned: true }).references(() => rhDepartments.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    primaryKey({ columns: [t.userId] }),
    uniqueIndex('uk_rh_profile_employee').on(t.employeeId),
    index('idx_rh_profile_dept').on(t.departmentId),
  ],
);

/** Documentos e EPIs da ficha (token privado `storage/uploads/documents/<nome>`). */
export const rhEmployeeDocuments = mysqlTable(
  'rh_employee_documents',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    docType: mysqlEnum('doc_type', TIPOS_DOCUMENTO_RH).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    filePath: varchar('file_path', { length: 500 }).notNull(),
    fileOriginalName: varchar('file_original_name', { length: 255 }),
    fileSize: int('file_size', { unsigned: true }),
    notes: text('notes'),
    uploadedBy: int('uploaded_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_doc_employee').on(t.employeeId),
    index('idx_rh_doc_type').on(t.docType),
    index('fk_rh_doc_uploader').on(t.uploadedBy),
  ],
);

/** Histórico funcional (aba Histórico e impressão). old_value/new_value: nenhuma tela grava; a anonimização zera. */
export const rhEmployeeRecords = mysqlTable(
  'rh_employee_records',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    recordType: mysqlEnum('record_type', TIPOS_REGISTRO_RH).notNull(),
    description: text('description').notNull(),
    oldValue: text('old_value'),
    newValue: text('new_value'),
    recordDate: date('record_date', { mode: 'string' }).notNull(),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_record_employee').on(t.employeeId),
    index('idx_rh_record_type').on(t.recordType),
    index('idx_rh_record_date').on(t.recordDate),
    index('fk_rh_record_creator').on(t.createdBy),
  ],
);

/** Atestados médicos (CID, médico e arquivo só para quem tem certificates.view, XR4). */
export const rhMedicalCertificates = mysqlTable(
  'rh_medical_certificates',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    issueDate: date('issue_date', { mode: 'string' }).notNull(),
    days: int('days', { unsigned: true }).notNull().default(1),
    cid: varchar('cid', { length: 20 }),
    doctorName: varchar('doctor_name', { length: 200 }),
    doctorCrm: varchar('doctor_crm', { length: 50 }),
    notes: text('notes'),
    filePath: varchar('file_path', { length: 500 }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_cert_employee').on(t.employeeId),
    index('idx_rh_cert_date').on(t.issueDate),
    index('fk_rh_cert_creator').on(t.createdBy),
  ],
);

/**
 * Vencimentos. Esta parte só grava os automáticos do cadastro (ASO e
 * conselho, RHA55), lê na ficha e na impressão e limpa o conselho na
 * anonimização; a tela, a rotina e as marcas notified_* são da parte (b).
 */
export const rhExpirations = mysqlTable(
  'rh_expirations',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    type: mysqlEnum('type', TIPOS_VENCIMENTO_RH).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    issueDate: date('issue_date', { mode: 'string' }),
    expiryDate: date('expiry_date', { mode: 'string' }).notNull(),
    status: mysqlEnum('status', STATUS_VENCIMENTO_RH).notNull().default('valido'),
    alertDays: int('alert_days', { unsigned: true }).notNull().default(30),
    filePath: varchar('file_path', { length: 500 }),
    renewed: flagPhp('renewed').notNull().default(false),
    notifiedAt: datetime('notified_at', { mode: 'string' }),
    notifiedExpiredAt: datetime('notified_expired_at', { mode: 'string' }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_exp_employee').on(t.employeeId),
    index('idx_rh_exp_type').on(t.type),
    index('idx_rh_exp_expiry').on(t.expiryDate),
    index('idx_rh_exp_status').on(t.status),
    index('fk_rh_exp_creator').on(t.createdBy),
  ],
);

/**
 * Agenda do RH. Esta parte só grava os compromissos que o cadastro, o
 * atestado e o treinamento criam (RHA55, RHA75, RHA86) e limpa na
 * anonimização; a tela é da parte (b).
 */
export const rhSchedules = mysqlTable(
  'rh_schedules',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true }).references(() => rhEmployees.id, {
      onDelete: 'cascade',
    }),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    eventDate: date('event_date', { mode: 'string' }).notNull(),
    eventTime: time('event_time'),
    endTime: time('end_time'),
    eventType: mysqlEnum('event_type', TIPOS_EVENTO_AGENDA_RH).notNull().default('compromisso'),
    expirationId: int('expiration_id', { unsigned: true }).references(() => rhExpirations.id, {
      onDelete: 'set null',
    }),
    /**
     * As férias do bloco (DR109; migração do D 002, etapa 11, V4): a chave
     * apaga o bloco junto com as férias. Nula nos compromissos comuns e nos
     * blocos antigos que o preenchimento não ligou (férias já apagadas).
     */
    vacationId: int('vacation_id', { unsigned: true }).references(() => rhVacations.id, {
      onDelete: 'cascade',
    }),
    color: varchar('color', { length: 7 }).default('#0d6efd'),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_sched_date').on(t.eventDate),
    index('idx_rh_sched_employee').on(t.employeeId),
    index('fk_rh_sched_expiration').on(t.expirationId),
    index('fk_rh_sched_creator').on(t.createdBy),
    index('idx_rh_sched_vacation').on(t.vacationId),
  ],
);

/** Pontuação (saldo = soma dos pontos; os resgates de brindes da parte (c) lançam negativos). */
export const rhEmployeeScores = mysqlTable(
  'rh_employee_scores',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    points: int('points').notNull(),
    reason: text('reason').notNull(),
    category: varchar('category', { length: 50 }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_score_employee').on(t.employeeId, t.createdAt),
    index('fk_rh_score_creator').on(t.createdBy),
  ],
);

/** Elogios. */
export const rhEmployeeCompliments = mysqlTable(
  'rh_employee_compliments',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    message: text('message').notNull(),
    complimentFrom: varchar('compliment_from', { length: 200 }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_compliment_employee').on(t.employeeId, t.createdAt),
    index('fk_rh_compliment_creator').on(t.createdBy),
  ],
);

/** Catálogo de treinamentos (RHA84). */
export const rhTrainingCatalog = mysqlTable(
  'rh_training_catalog',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    category: varchar('category', { length: 100 }),
    hours: decimal('hours', { precision: 5, scale: 1 }),
    mandatory: flagPhp('mandatory').notNull().default(false),
    validityMonths: int('validity_months', { unsigned: true }),
    departmentId: int('department_id', { unsigned: true }).references(() => rhDepartments.id, {
      onDelete: 'set null',
    }),
    active: flagPhp('active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('fk_rh_tc_dept').on(t.departmentId)],
);

/** Conclusões de treinamento (rota sem tela, RHA86; certificado em `storage/uploads/documents/`). */
export const rhTrainingRecords = mysqlTable(
  'rh_training_records',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    catalogId: int('catalog_id', { unsigned: true }).references(() => rhTrainingCatalog.id, {
      onDelete: 'set null',
    }),
    title: varchar('title', { length: 200 }).notNull(),
    completedAt: date('completed_at', { mode: 'string' }).notNull(),
    expiresAt: date('expires_at', { mode: 'string' }),
    hours: decimal('hours', { precision: 5, scale: 1 }),
    certificatePath: varchar('certificate_path', { length: 500 }),
    notes: text('notes'),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_tr_employee').on(t.employeeId),
    index('idx_rh_tr_expires').on(t.expiresAt),
    index('fk_rh_tr_catalog').on(t.catalogId),
    index('fk_rh_tr_creator').on(t.createdBy),
  ],
);

/** Histórico salarial (só para quem tem salary_history.*, RHA79). */
export const rhSalaryHistory = mysqlTable(
  'rh_salary_history',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    salary: decimal('salary', { precision: 12, scale: 2 }).notNull(),
    reason: varchar('reason', { length: 200 }),
    effectiveDate: date('effective_date', { mode: 'string' }).notNull(),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_sh_employee').on(t.employeeId, t.effectiveDate),
    index('fk_rh_sh_creator').on(t.createdBy),
  ],
);

/** Assinaturas digitais (sha256 do conteúdo, IP e navegador; rota sem tela, RHA89). */
export const rhDigitalSignatures = mysqlTable(
  'rh_digital_signatures',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    documentType: varchar('document_type', { length: 100 }).notNull(),
    documentId: int('document_id', { unsigned: true }),
    documentTitle: varchar('document_title', { length: 200 }).notNull(),
    contentHash: char('content_hash', { length: 64 }).notNull(),
    signerIp: varchar('signer_ip', { length: 45 }).notNull(),
    signerUserAgent: varchar('signer_user_agent', { length: 500 }),
    signedAt: datetime('signed_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_sig_employee').on(t.employeeId),
    index('idx_rh_sig_doctype').on(t.documentType, t.documentId),
  ],
);

/** Dependentes (rota sem tela, RHA88). */
export const rhEmployeeDependents = mysqlTable(
  'rh_employee_dependents',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    fullName: varchar('full_name', { length: 200 }).notNull(),
    cpf: varchar('cpf', { length: 14 }),
    birthDate: date('birth_date', { mode: 'string' }),
    relationship: mysqlEnum('relationship', PARENTESCOS_RH).notNull(),
    forHealthPlan: flagPhp('for_health_plan').notNull().default(false),
    forIr: flagPhp('for_ir').notNull().default(false),
    notes: text('notes'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_rh_dep_employee').on(t.employeeId)],
);

/** Advertências (rota sem tela, RHA87; anexo em `storage/uploads/documents/`). */
export const rhWarnings = mysqlTable(
  'rh_warnings',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    type: mysqlEnum('type', TIPOS_ADVERTENCIA_RH).notNull(),
    reason: text('reason').notNull(),
    incidentDate: date('incident_date', { mode: 'string' }).notNull(),
    witnesses: varchar('witnesses', { length: 500 }),
    filePath: varchar('file_path', { length: 500 }),
    signatureId: bigint('signature_id', { mode: 'number', unsigned: true }).references(
      () => rhDigitalSignatures.id,
      {
        onDelete: 'set null',
      },
    ),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_warn_employee').on(t.employeeId),
    index('fk_rh_warn_creator').on(t.createdBy),
    index('fk_rh_warn_sig').on(t.signatureId),
  ],
);
