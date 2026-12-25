/**
 * Tabelas do módulo RH que a parte (c) do porte lê ou grava
 * (docs/porte-rh-parte-c.md, §8 e §10): canal de denúncias, comunicados,
 * pesquisas, recrutamento (vagas, etapas, candidatos, progresso e o controle
 * de envio da candidatura pública) e onboarding/offboarding.
 *
 * Escrito à mão a partir do information_schema de um banco recém-criado
 * (sql/modules/rh.sql) e conferido por test/schema-confere-rh-parte-c.test.ts
 * (colunas, tipos, nulidade, padrões, auto_increment, índices — inclusive os
 * fk_rh_* que o MariaDB cria para as chaves estrangeiras sem índice próprio —
 * e chaves estrangeiras com as regras).
 *
 * Faz parte do objeto `schema` (packages/db/src/schema/index.ts) desde a
 * etapa Deploy desta parte, que concedeu ao usuário do Node os privilégios
 * por coluna destas tabelas (deploy/vps/mariadb/webapp-privilegios.txt): o
 * checkup e a lista de privilégios percorrem `schema`.
 *
 * O ON UPDATE CURRENT_TIMESTAMP de updated_at fica de fora de propósito: o
 * banco grava a coluna; o código novo só grava updated_at na abertura da
 * denúncia, com a hora cheia (RHC13).
 *
 * rh_complaints e rh_complaint_messages são do canal de denúncias:
 * anonimato estrutural (RHC9–RHC25). Nenhuma leitura delas entra em log,
 * auditoria ou notificação em tempo real; created_at e updated_at são
 * gravados com a hora cheia pelo código novo (XR202, XR206).
 *
 * rh_survey_responses.id da resposta anônima é sorteado em 1..2^40 e o
 * contador fica em 2^41 (correção U4, migração 023): o código novo confere
 * o AUTO_INCREMENT antes de gravar resposta anônima (DR207).
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  date,
  datetime,
  index,
  int,
  longtext,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { flagPhp } from './flag';
import { users } from './nucleo';
import { rhDepartments, rhEmployees } from './rh';

const agora = sql`CURRENT_TIMESTAMP`;

/** Tabelas desta parte (conferidas em test/schema-confere-rh-parte-c.test.ts). */
export const TABELAS_RH_PARTE_C = [
  'rh_announcement_reads',
  'rh_announcements',
  'rh_candidate_progress',
  'rh_candidates',
  'rh_complaint_messages',
  'rh_complaints',
  'rh_onboarding_progress',
  'rh_onboarding_template_items',
  'rh_onboarding_templates',
  'rh_public_submissions',
  'rh_recruitment_jobs',
  'rh_recruitment_steps',
  'rh_survey_participations',
  'rh_survey_questions',
  'rh_survey_responses',
  'rh_surveys',
] as const;

/** Valores dos ENUM desta parte (sql/modules/rh.sql), na ordem da coluna. */
export const CATEGORIAS_DENUNCIA = [
  'assedio_moral',
  'assedio_sexual',
  'discriminacao',
  'fraude',
  'seguranca',
  'conduta',
  'outro',
] as const;
export const SITUACOES_DENUNCIA = ['nova', 'em_apuracao', 'concluida', 'arquivada'] as const;
export const AUTORES_MENSAGEM_DENUNCIA = ['denunciante', 'comissao'] as const;
export const TIPOS_COMUNICADO = ['informativo', 'urgente', 'celebracao'] as const;
export const TIPOS_PESQUISA = ['clima', 'enps', 'pulse', 'custom'] as const;
export const SITUACOES_PESQUISA = ['rascunho', 'ativa', 'encerrada'] as const;
export const TIPOS_PERGUNTA = [
  'rating',
  'text',
  'choice',
  'multiple',
  'yes_no',
  'scale',
  'number',
  'date',
] as const;
export const SITUACOES_VAGA = ['aberta', 'fechada'] as const;
export const SITUACOES_CANDIDATO = [
  'inscrito',
  'em_andamento',
  'aprovado',
  'reprovado',
  'banco_talentos',
] as const;
export const SITUACOES_PROGRESSO_CANDIDATO = ['pendente', 'aprovado', 'reprovado'] as const;
export const TIPOS_ONBOARDING = ['onboarding', 'offboarding'] as const;

/**
 * Denúncias. `protocol` e `key_hash` (SHA-256 da chave) são a credencial do
 * denunciante; quem abriu não é gravado em lugar nenhum. `created_at` não
 * tem padrão no banco: o código grava a hora cheia.
 */
export const rhComplaints = mysqlTable(
  'rh_complaints',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    protocol: varchar('protocol', { length: 20 }).notNull(),
    keyHash: char('key_hash', { length: 64 }).notNull(),
    category: mysqlEnum('category', CATEGORIAS_DENUNCIA).notNull().default('outro'),
    subject: varchar('subject', { length: 200 }).notNull(),
    body: text('body').notNull(),
    involved: varchar('involved', { length: 300 }),
    occurredAt: date('occurred_at', { mode: 'string' }),
    location: varchar('location', { length: 200 }),
    contact: varchar('contact', { length: 200 }),
    attachmentPath: varchar('attachment_path', { length: 500 }),
    attachmentName: varchar('attachment_name', { length: 255 }),
    status: mysqlEnum('status', SITUACOES_DENUNCIA).notNull().default('nova'),
    response: text('response'),
    internalNotes: text('internal_notes'),
    handledBy: int('handled_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    respondedAt: datetime('responded_at', { mode: 'string' }),
    closedAt: datetime('closed_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uq_rh_cmp_protocol').on(t.protocol),
    index('idx_rh_cmp_status').on(t.status, t.createdAt),
    index('fk_rh_cmp_handler').on(t.handledBy),
  ],
);

/** Conversa da denúncia. A mensagem do denunciante não tem `user_id`. */
export const rhComplaintMessages = mysqlTable(
  'rh_complaint_messages',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    complaintId: int('complaint_id', { unsigned: true })
      .notNull()
      .references(() => rhComplaints.id, { onDelete: 'cascade' }),
    author: mysqlEnum('author', AUTORES_MENSAGEM_DENUNCIA).notNull(),
    userId: int('user_id', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_rh_cmsg_cmp').on(t.complaintId, t.createdAt), index('fk_rh_cmsg_user').on(t.userId)],
);

/** Comunicados (RH10). `body` é o texto puro derivado de `body_html` (sanitizado). */
export const rhAnnouncements = mysqlTable(
  'rh_announcements',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    title: varchar('title', { length: 200 }).notNull(),
    summary: varchar('summary', { length: 300 }),
    body: text('body').notNull(),
    bodyHtml: mediumtext('body_html'),
    type: mysqlEnum('type', TIPOS_COMUNICADO).notNull().default('informativo'),
    departmentId: int('department_id', { unsigned: true }).references(() => rhDepartments.id, {
      onDelete: 'set null',
    }),
    publishedAt: datetime('published_at', { mode: 'string' }),
    expiresAt: date('expires_at', { mode: 'string' }),
    pinned: flagPhp('pinned').notNull().default(false),
    imagePath: varchar('image_path', { length: 500 }),
    attachmentPath: varchar('attachment_path', { length: 500 }),
    attachmentName: varchar('attachment_name', { length: 255 }),
    showInPortal: flagPhp('show_in_portal').notNull().default(true),
    sendEmail: flagPhp('send_email').notNull().default(false),
    emailedAt: datetime('emailed_at', { mode: 'string' }),
    notifiedAt: datetime('notified_at', { mode: 'string' }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_ann_published').on(t.publishedAt),
    index('fk_rh_ann_dept').on(t.departmentId),
    index('fk_rh_ann_creator').on(t.createdBy),
  ],
);

/** Leitura registrada do comunicado (uma por conta). */
export const rhAnnouncementReads = mysqlTable(
  'rh_announcement_reads',
  {
    announcementId: int('announcement_id', { unsigned: true })
      .notNull()
      .references(() => rhAnnouncements.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: datetime('read_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [primaryKey({ columns: [t.announcementId, t.userId] }), index('fk_rh_annr_user').on(t.userId)],
);

/** Pesquisas (RH10). `updated_at` aceita NULL nesta tabela (só nesta). */
export const rhSurveys = mysqlTable(
  'rh_surveys',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    type: mysqlEnum('type', TIPOS_PESQUISA).notNull().default('clima'),
    anonymous: flagPhp('anonymous').notNull().default(true),
    departmentId: int('department_id', { unsigned: true }).references(() => rhDepartments.id, {
      onDelete: 'set null',
    }),
    showInPortal: flagPhp('show_in_portal').notNull().default(true),
    sendEmail: flagPhp('send_email').notNull().default(false),
    emailedAt: datetime('emailed_at', { mode: 'string' }),
    notifiedAt: datetime('notified_at', { mode: 'string' }),
    status: mysqlEnum('status', SITUACOES_PESQUISA).notNull().default('rascunho'),
    startsAt: date('starts_at', { mode: 'string' }),
    endsAt: date('ends_at', { mode: 'string' }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }),
  },
  (t) => [index('fk_rh_survey_dept').on(t.departmentId), index('fk_rh_survey_creator').on(t.createdBy)],
);

/** Perguntas. `options` é JSON (longtext com CHECK json_valid no MariaDB). */
export const rhSurveyQuestions = mysqlTable(
  'rh_survey_questions',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    surveyId: int('survey_id', { unsigned: true })
      .notNull()
      .references(() => rhSurveys.id, { onDelete: 'cascade' }),
    question: text('question').notNull(),
    type: mysqlEnum('type', TIPOS_PERGUNTA).notNull().default('rating'),
    options: longtext('options'),
    required: flagPhp('required').notNull().default(false),
    helpText: varchar('help_text', { length: 255 }),
    sortOrder: int('sort_order', { unsigned: true }).notNull().default(0),
  },
  (t) => [index('fk_rh_sq_survey').on(t.surveyId)],
);

/**
 * Respostas. Na anônima, `user_id` é NULL, `created_at` é o dia da criação
 * da pesquisa às 00:00:00 e o id é sorteado (U4). `user_id` não tem chave
 * estrangeira.
 */
export const rhSurveyResponses = mysqlTable(
  'rh_survey_responses',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    surveyId: int('survey_id', { unsigned: true })
      .notNull()
      .references(() => rhSurveys.id, { onDelete: 'cascade' }),
    questionId: int('question_id', { unsigned: true })
      .notNull()
      .references(() => rhSurveyQuestions.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true }),
    rating: int('rating'),
    answer: text('answer'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_rh_sr_survey').on(t.surveyId), index('fk_rh_sr_question').on(t.questionId)],
);

/** Participação (resposta única por conta). Na anônima, `completed_at` é o dia às 00:00:00 (U4). */
export const rhSurveyParticipations = mysqlTable(
  'rh_survey_participations',
  {
    surveyId: int('survey_id', { unsigned: true })
      .notNull()
      .references(() => rhSurveys.id, { onDelete: 'cascade' }),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    completedAt: datetime('completed_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [primaryKey({ columns: [t.surveyId, t.userId] }), index('fk_rh_sp_user').on(t.userId)],
);

/** Vagas (RH11). */
export const rhRecruitmentJobs = mysqlTable(
  'rh_recruitment_jobs',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    requirements: text('requirements'),
    departmentId: int('department_id', { unsigned: true }).references(() => rhDepartments.id, {
      onDelete: 'set null',
    }),
    status: mysqlEnum('status', SITUACOES_VAGA).notNull().default('aberta'),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_job_status').on(t.status),
    index('fk_rh_job_dept').on(t.departmentId),
    index('fk_rh_job_creator').on(t.createdBy),
  ],
);

/** Etapas da vaga (as 5 padrão são criadas com a vaga). */
export const rhRecruitmentSteps = mysqlTable(
  'rh_recruitment_steps',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    jobId: int('job_id', { unsigned: true })
      .notNull()
      .references(() => rhRecruitmentJobs.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    stepOrder: int('step_order', { unsigned: true }).notNull().default(1),
    description: text('description'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_rh_step_job').on(t.jobId)],
);

/**
 * Candidatos. `access_token` é o código de acompanhamento da candidatura
 * pública (só comparado por igualdade); `lgpd_consent_ip` é o IP do aceite.
 */
export const rhCandidates = mysqlTable(
  'rh_candidates',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    jobId: int('job_id', { unsigned: true }).references(() => rhRecruitmentJobs.id, { onDelete: 'set null' }),
    fullName: varchar('full_name', { length: 200 }).notNull(),
    email: varchar('email', { length: 200 }).notNull(),
    phone: varchar('phone', { length: 20 }),
    cpf: varchar('cpf', { length: 14 }),
    area: varchar('area', { length: 100 }),
    experience: text('experience'),
    resumePath: varchar('resume_path', { length: 500 }),
    currentStepId: int('current_step_id', { unsigned: true }).references(() => rhRecruitmentSteps.id, {
      onDelete: 'set null',
    }),
    status: mysqlEnum('status', SITUACOES_CANDIDATO).notNull().default('inscrito'),
    notes: text('notes'),
    accessToken: varchar('access_token', { length: 64 }),
    inTalentPool: flagPhp('in_talent_pool').notNull().default(false),
    lgpdConsentAt: datetime('lgpd_consent_at', { mode: 'string' }),
    lgpdConsentIp: varchar('lgpd_consent_ip', { length: 45 }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_cand_job').on(t.jobId),
    index('idx_rh_cand_status').on(t.status),
    index('idx_rh_cand_talent').on(t.inTalentPool),
    index('idx_rh_cand_token').on(t.accessToken),
    index('fk_rh_cand_step').on(t.currentStepId),
  ],
);

/** Avaliação do candidato por etapa. */
export const rhCandidateProgress = mysqlTable(
  'rh_candidate_progress',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    candidateId: int('candidate_id', { unsigned: true })
      .notNull()
      .references(() => rhCandidates.id, { onDelete: 'cascade' }),
    stepId: int('step_id', { unsigned: true })
      .notNull()
      .references(() => rhRecruitmentSteps.id, { onDelete: 'cascade' }),
    status: mysqlEnum('status', SITUACOES_PROGRESSO_CANDIDATO).notNull().default('pendente'),
    notes: text('notes'),
    evaluatedBy: int('evaluated_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    evaluatedAt: datetime('evaluated_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_progress_cand').on(t.candidateId),
    index('idx_rh_progress_step').on(t.stepId),
    index('fk_rh_progress_eval').on(t.evaluatedBy),
  ],
);

/** Controle de envio da candidatura pública (limite por IP e repetição); sem chave estrangeira. */
export const rhPublicSubmissions = mysqlTable(
  'rh_public_submissions',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    ipAddress: varchar('ip_address', { length: 45 }).notNull(),
    jobId: int('job_id', { unsigned: true }),
    email: varchar('email', { length: 200 }),
    submittedAt: datetime('submitted_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_pub_ip').on(t.ipAddress, t.submittedAt),
    index('idx_rh_pub_email').on(t.email, t.jobId),
  ],
);

/** Modelos de checklist (o rh.sql já cria dois, com 15 itens). */
export const rhOnboardingTemplates = mysqlTable(
  'rh_onboarding_templates',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 200 }).notNull(),
    type: mysqlEnum('type', TIPOS_ONBOARDING).notNull().default('onboarding'),
    departmentId: int('department_id', { unsigned: true }).references(() => rhDepartments.id, {
      onDelete: 'set null',
    }),
    active: flagPhp('active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('fk_rh_obt_dept').on(t.departmentId)],
);

/** Itens do modelo. */
export const rhOnboardingTemplateItems = mysqlTable(
  'rh_onboarding_template_items',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    templateId: int('template_id', { unsigned: true })
      .notNull()
      .references(() => rhOnboardingTemplates.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    responsibleRole: varchar('responsible_role', { length: 50 }),
    sortOrder: int('sort_order', { unsigned: true }).notNull().default(0),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('fk_rh_obti_template').on(t.templateId)],
);

/** Progresso do funcionário em cada item (um por funcionário e item). */
export const rhOnboardingProgress = mysqlTable(
  'rh_onboarding_progress',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    templateId: int('template_id', { unsigned: true })
      .notNull()
      .references(() => rhOnboardingTemplates.id, { onDelete: 'cascade' }),
    itemId: int('item_id', { unsigned: true })
      .notNull()
      .references(() => rhOnboardingTemplateItems.id, { onDelete: 'cascade' }),
    completed: flagPhp('completed').notNull().default(false),
    completedBy: int('completed_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    completedAt: datetime('completed_at', { mode: 'string' }),
    notes: text('notes'),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    uniqueIndex('uk_rh_ob_progress').on(t.employeeId, t.itemId),
    index('fk_rh_obp_template').on(t.templateId),
    index('fk_rh_obp_item').on(t.itemId),
    index('fk_rh_obp_user').on(t.completedBy),
  ],
);
