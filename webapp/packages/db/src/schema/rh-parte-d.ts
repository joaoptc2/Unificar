/**
 * Tabelas que a parte (d) do porte do RH lê ou grava e que as partes (a) e
 * (b) não declararam (docs/porte-rh-parte-d.md, §8 e §10): solicitações ao
 * RH, catálogo de brindes e resgates. `rh_requests` fica aqui (DR301: o
 * DR129 de docs/porte-rh.md dizia "parte (c)" antes da divisão em c e d).
 *
 * Escrito à mão a partir do information_schema de um banco recém-criado
 * (sql/modules/rh.sql e as migrações do RH, por scripts/banco-local.php) e
 * conferido por test/schema-confere.test.ts: colunas, tipos, nulidade,
 * padrões, índices (inclusive os que o MariaDB cria para as chaves
 * estrangeiras: fk_rh_req_responder, fk_rh_rewards_creator,
 * fk_rh_redeem_reward, fk_rh_redeem_score, fk_rh_redeem_responder) e chaves
 * estrangeiras com as regras. `requested_by` não tem chave estrangeira.
 *
 * O ON UPDATE CURRENT_TIMESTAMP de updated_at fica de fora de propósito: o
 * banco grava a coluna e o código novo nunca a grava, como o PHP.
 *
 * `rh_rewards.active` usa flagNumerica: o PHP compara `(int) active` e o
 * catálogo filtra `active = 1` (M/Reward.php).
 */
import { sql } from 'drizzle-orm';
import { bigint, datetime, index, int, mysqlEnum, mysqlTable, text, varchar } from 'drizzle-orm/mysql-core';
import { flagNumerica } from './flag';
import { users } from './nucleo';
import { rhEmployeeScores, rhEmployees } from './rh';
import { rhVacations } from './rh-parte-b';

const agora = sql`CURRENT_TIMESTAMP`;

/** Valores dos ENUM da parte (d) (sql/modules/rh.sql), na ordem da coluna. */
export const TIPOS_SOLICITACAO_RH = [
  'declaracao',
  'alteracao_cadastral',
  'treinamento',
  'ferias',
  'outro',
] as const;
export const STATUS_SOLICITACAO_RH = ['pendente', 'em_analise', 'aprovada', 'rejeitada'] as const;
export const STATUS_RESGATE_RH = ['pendente', 'aprovada', 'entregue', 'rejeitada', 'cancelada'] as const;

/** Solicitações ao RH (RHD22-RHD28); o pedido de férias grava `vacation_id` (RHB42). */
export const rhRequests = mysqlTable(
  'rh_requests',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    type: mysqlEnum('type', TIPOS_SOLICITACAO_RH).notNull(),
    vacationId: int('vacation_id', { unsigned: true }).references(() => rhVacations.id, {
      onDelete: 'set null',
    }),
    subject: varchar('subject', { length: 200 }).notNull(),
    body: text('body'),
    requestedBy: int('requested_by', { unsigned: true }),
    status: mysqlEnum('status', STATUS_SOLICITACAO_RH).notNull().default('pendente'),
    response: text('response'),
    respondedBy: int('responded_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    respondedAt: datetime('responded_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_req_employee').on(t.employeeId),
    index('idx_rh_req_status').on(t.status),
    index('idx_rh_req_vacation').on(t.vacationId),
    index('fk_rh_req_responder').on(t.respondedBy),
  ],
);

/** Catálogo de brindes (RHD29-RHD33); `stock` NULL = ilimitado. */
export const rhRewards = mysqlTable(
  'rh_rewards',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),
    pointsCost: int('points_cost', { unsigned: true }).notNull().default(0),
    stock: int('stock'),
    imagePath: varchar('image_path', { length: 500 }),
    active: flagNumerica('active').notNull().default(1),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_rewards_active').on(t.active, t.pointsCost),
    index('fk_rh_rewards_creator').on(t.createdBy),
  ],
);

/** Resgates de brinde (RHD34, RHD35); `score_id` aponta o ponto negativo da aprovação. */
export const rhRewardRedemptions = mysqlTable(
  'rh_reward_redemptions',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    rewardId: int('reward_id', { unsigned: true })
      .notNull()
      .references(() => rhRewards.id, { onDelete: 'restrict' }),
    employeeId: int('employee_id', { unsigned: true })
      .notNull()
      .references(() => rhEmployees.id, { onDelete: 'cascade' }),
    pointsSpent: int('points_spent', { unsigned: true }).notNull(),
    status: mysqlEnum('status', STATUS_RESGATE_RH).notNull().default('pendente'),
    notes: text('notes'),
    response: text('response'),
    scoreId: bigint('score_id', { mode: 'number', unsigned: true }).references(() => rhEmployeeScores.id, {
      onDelete: 'set null',
    }),
    respondedBy: int('responded_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    respondedAt: datetime('responded_at', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_rh_redeem_employee').on(t.employeeId, t.createdAt),
    index('idx_rh_redeem_status').on(t.status),
    index('fk_rh_redeem_reward').on(t.rewardId),
    index('fk_rh_redeem_score').on(t.scoreId),
    index('fk_rh_redeem_responder').on(t.respondedBy),
  ],
);
