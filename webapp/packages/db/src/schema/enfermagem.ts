/**
 * Tabelas da Busca Fonada da CCIH (docs/porte-enfermagem.md, §10): as
 * cirurgias sob vigilância, as tentativas de ligação e as duas listas dos
 * menus. Dado de saúde (LGPD): nada destas tabelas vai para log, auditoria
 * ou URL.
 *
 * Escrito à mão a partir do information_schema de um banco recém-criado
 * (sql/modules/enfermagem.sql = sql/migrations/020_enfermagem.sql) e
 * conferido por test/schema-confere.test.ts: colunas, tipos, nulidade,
 * padrões, índices (inclusive os que o MariaDB cria para as chaves
 * estrangeiras, fk_enf_*) e chaves estrangeiras com as regras de ON DELETE.
 *
 * As colunas TINYINT(1) usam flagNumerica: o PHP compara `(int) … === 1`
 * (prótese, sinais, sucesso, ativo), e um 2 gravado por SQL não é "sim".
 * O ON UPDATE CURRENT_TIMESTAMP de enf_cirurgias.updated_at fica de fora de
 * propósito: o app nunca grava essa coluna.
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
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { flagNumerica } from './flag';
import { users } from './nucleo';

const agora = sql`CURRENT_TIMESTAMP`;

/** Procedimentos do menu (aba LISTAS); escolher um com prótese sugere 90 dias. */
export const enfProcedimentos = mysqlTable(
  'enf_procedimentos',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    nome: varchar('nome', { length: 200 }).notNull(),
    protesePadrao: flagNumerica('protese_padrao').notNull().default(0),
    prazoPadrao: smallint('prazo_padrao', { unsigned: true }).notNull().default(30),
    ativo: flagNumerica('ativo').notNull().default(1),
    ordem: int('ordem').notNull().default(0),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [uniqueIndex('uq_enf_proc_nome').on(t.nome)],
);

/** Médicos sugeridos no cadastro (os nomes digitados também entram aqui). */
export const enfMedicos = mysqlTable(
  'enf_medicos',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    nome: varchar('nome', { length: 160 }).notNull(),
    ativo: flagNumerica('ativo').notNull().default(1),
    ordem: int('ordem').notNull().default(0),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [uniqueIndex('uq_enf_med_nome').on(t.nome)],
);

/**
 * Uma linha por CIRURGIA (o mesmo paciente operado duas vezes tem duas): a
 * identificação, o contato de 30 dias (questionário), os retornos de 60/90
 * (só com prótese) e a avaliação da CCIH. Status e alerta são calculados,
 * nunca gravados.
 */
export const enfCirurgias = mysqlTable(
  'enf_cirurgias',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    dataCirurgia: date('data_cirurgia', { mode: 'string' }).notNull(),
    medico: varchar('medico', { length: 160 }).notNull(),
    paciente: varchar('paciente', { length: 200 }).notNull(),
    celular: varchar('celular', { length: 20 }),
    email: varchar('email', { length: 190 }),
    procedimento: varchar('procedimento', { length: 200 }).notNull(),
    protese: flagNumerica('protese').notNull().default(0),
    /** 30 ou 90, gravado no cadastro; decide o "Vigiar até". */
    prazoDias: smallint('prazo_dias', { unsigned: true }).notNull().default(30),

    contatoData: date('contato_data', { mode: 'string' }),
    contatoResultado: varchar('contato_resultado', { length: 60 }),
    /** Sim/Não (1/0); NULL = não perguntado. */
    febre: flagNumerica('febre'),
    vermelhidao: flagNumerica('vermelhidao'),
    dor: flagNumerica('dor'),
    secrecao: mysqlEnum('secrecao', ['nao', 'clara', 'pus']),
    feridaAbriu: flagNumerica('ferida_abriu'),
    antibiotico: flagNumerica('antibiotico'),
    retornoMedico: mysqlEnum('retorno_medico', ['nao', 'rotina', 'extra', 'reinternacao', 'reoperacao']),
    observacoes: text('observacoes'),

    contato60Data: date('contato60_data', { mode: 'string' }),
    contato60Resultado: varchar('contato60_resultado', { length: 60 }),
    contato60Sinais: flagNumerica('contato60_sinais'),
    contato90Data: date('contato90_data', { mode: 'string' }),
    contato90Resultado: varchar('contato90_resultado', { length: 60 }),
    contato90Sinais: flagNumerica('contato90_sinais'),

    classificacao: mysqlEnum('classificacao', [
      'sem_infeccao',
      'em_investigacao',
      'isc_superficial',
      'isc_profunda',
      'isc_orgao',
      'outra',
    ]),
    dataDiagnostico: date('data_diagnostico', { mode: 'string' }),
    notificado: mysqlEnum('notificado', ['sim', 'nao', 'na']),
    responsavelCcih: varchar('responsavel_ccih', { length: 160 }),

    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_enf_cir_data').on(t.dataCirurgia),
    index('idx_enf_cir_protese').on(t.protese, t.dataCirurgia),
    index('idx_enf_cir_paciente').on(t.paciente),
    index('fk_enf_cir_user').on(t.createdBy),
  ],
);

/**
 * Cada ligação é uma linha; 'fase' diz a janela (30/60/90 dias) e 'sucesso'
 * se falou com o paciente. Saem junto com a cirurgia (ON DELETE CASCADE).
 */
export const enfTentativas = mysqlTable(
  'enf_tentativas',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    cirurgiaId: bigint('cirurgia_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => enfCirurgias.id, { onDelete: 'cascade' }),
    fase: mysqlEnum('fase', ['d30', 'd60', 'd90']).notNull().default('d30'),
    data: date('data', { mode: 'string' }).notNull(),
    resultado: varchar('resultado', { length: 60 }).notNull(),
    sucesso: flagNumerica('sucesso').notNull().default(0),
    observacao: varchar('observacao', { length: 500 }),
    createdBy: int('created_by', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_enf_tent_cir').on(t.cirurgiaId, t.fase, t.data),
    index('fk_enf_tent_user').on(t.createdBy),
  ],
);
