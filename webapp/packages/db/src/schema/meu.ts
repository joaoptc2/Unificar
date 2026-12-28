/**
 * Tabelas do Meu espaço e do Assistente (docs/porte-meu-espaco.md, §8 e §10):
 * agenda, notas, tarefas, solicitações entre colegas, formulários (perguntas
 * e respostas), a caixa de e-mail pessoal (só a configuração; a senha nunca
 * vai ao banco) e o registro de uso do Assistente (ia_uso).
 *
 * Escrito à mão a partir do information_schema de um banco recém-criado
 * (sql/modules/meu.sql e sql/migrations/018_ia_uso.sql) e conferido por
 * test/schema-confere-meu.test.ts (colunas, tipos, nulidade, padrões,
 * auto_increment, índices — inclusive os fk_meu_* que o MariaDB cria para as
 * chaves estrangeiras sem índice próprio — e chaves estrangeiras com as
 * regras).
 *
 * Fica FORA do objeto `schema` (exportado à parte em src/index.ts) até a
 * etapa Deploy do Meu espaço conceder ao usuário do Node os privilégios por
 * coluna destas tabelas (deploy/vps/mariadb/webapp-privilegios.txt): o
 * checkup, a lista de privilégios e o teste do usuário do banco percorrem
 * `schema`.
 *
 * O ON UPDATE CURRENT_TIMESTAMP de updated_at fica de fora de propósito: o
 * banco grava a coluna (a ordem das notas depende dele, MS40).
 *
 * As flags TINYINT(1) usam flagNumerica (o número gravado): o PHP filtra e
 * ordena por elas no SQL (arquivada = ?, ativo = 1, ORDER BY fixada DESC,
 * dia_inteiro DESC) e alterna com `1 - coluna`; cada leitura do código novo
 * aplica a regra do PHP naquele ponto, descrita no requisito.
 *
 * meu_solicitacoes.formulario_id NÃO tem chave estrangeira (como no PHP):
 * a exclusão de um formulário com pedidos é barrada pela aplicação (MS78).
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  date,
  datetime,
  index,
  int,
  longtext,
  mediumtext,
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

/** Tabelas desta etapa (conferidas em test/schema-confere-meu.test.ts). */
export const TABELAS_MEU = [
  'ia_uso',
  'meu_email_contas',
  'meu_eventos',
  'meu_formulario_campos',
  'meu_formulario_respostas',
  'meu_formularios',
  'meu_notas',
  'meu_solicitacoes',
  'meu_tarefas',
] as const;

/** Compromissos da agenda pessoal (MS20–MS33). */
export const meuEventos = mysqlTable(
  'meu_eventos',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    titulo: varchar('titulo', { length: 200 }).notNull(),
    descricao: text('descricao'),
    local: varchar('local', { length: 200 }),
    inicio: datetime('inicio', { mode: 'string' }).notNull(),
    fim: datetime('fim', { mode: 'string' }).notNull(),
    diaInteiro: flagNumerica('dia_inteiro').notNull().default(0),
    cor: varchar('cor', { length: 7 }),
    lembreteMin: smallint('lembrete_min', { unsigned: true }),
    lembreteEm: datetime('lembrete_em', { mode: 'string' }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('idx_meu_ev_lembrete').on(t.lembreteEm),
    index('idx_meu_ev_user_inicio').on(t.userId, t.inicio),
  ],
);

/** Notas pessoais (MS36–MS45). */
export const meuNotas = mysqlTable(
  'meu_notas',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    titulo: varchar('titulo', { length: 200 }),
    conteudo: mediumtext('conteudo'),
    cor: varchar('cor', { length: 7 }),
    fixada: flagNumerica('fixada').notNull().default(0),
    arquivada: flagNumerica('arquivada').notNull().default(0),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_meu_nt_user').on(t.userId, t.arquivada, t.fixada, t.updatedAt)],
);

/** Tarefas pessoais; as que nascem de solicitação aceita guardam a origem (MS46–MS53). */
export const meuTarefas = mysqlTable(
  'meu_tarefas',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    titulo: varchar('titulo', { length: 200 }).notNull(),
    detalhe: text('detalhe'),
    prazo: date('prazo', { mode: 'string' }),
    prioridade: mysqlEnum('prioridade', ['baixa', 'normal', 'alta']).notNull().default('normal'),
    situacao: mysqlEnum('situacao', ['aberta', 'fazendo', 'concluida']).notNull().default('aberta'),
    concluidaEm: datetime('concluida_em', { mode: 'string' }),
    origem: varchar('origem', { length: 30 }),
    origemId: bigint('origem_id', { mode: 'number', unsigned: true }),
    ordem: int('ordem').notNull().default(0),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_meu_tf_prazo').on(t.prazo), index('idx_meu_tf_user').on(t.userId, t.situacao, t.prazo)],
);

/** Pedidos entre colegas (MS54–MS70). */
export const meuSolicitacoes = mysqlTable(
  'meu_solicitacoes',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    remetenteId: int('remetente_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    destinatarioId: int('destinatario_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    formularioId: bigint('formulario_id', { mode: 'number', unsigned: true }),
    titulo: varchar('titulo', { length: 200 }).notNull(),
    mensagem: text('mensagem'),
    prioridade: mysqlEnum('prioridade', ['baixa', 'normal', 'alta']).notNull().default('normal'),
    prazo: date('prazo', { mode: 'string' }),
    situacao: mysqlEnum('situacao', ['pendente', 'aceita', 'recusada', 'concluida', 'cancelada'])
      .notNull()
      .default('pendente'),
    resposta: text('resposta'),
    respondidaEm: datetime('respondida_em', { mode: 'string' }),
    tarefaId: bigint('tarefa_id', { mode: 'number', unsigned: true }).references(() => meuTarefas.id, {
      onDelete: 'set null',
    }),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [
    index('fk_meu_sol_tarefa').on(t.tarefaId),
    index('idx_meu_sol_de').on(t.remetenteId, t.situacao, t.createdAt),
    index('idx_meu_sol_para').on(t.destinatarioId, t.situacao, t.createdAt),
    // Migração do D 003 (PDMS30; etapa 11, V3): as contagens por formulário
    // de "Meus formulários" e da abertura, gravação e exclusão.
    index('idx_meu_sol_form').on(t.formularioId),
  ],
);

/** Formulários que uma pessoa publica para receber pedidos (MS71–MS84). */
export const meuFormularios = mysqlTable(
  'meu_formularios',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: int('user_id', { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    titulo: varchar('titulo', { length: 200 }).notNull(),
    descricao: text('descricao'),
    ativo: flagNumerica('ativo').notNull().default(1),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
    updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_meu_form_user').on(t.userId, t.ativo)],
);

/** Tipos de pergunta do formulário, na ordem do ENUM do banco. */
export const TIPOS_CAMPO_MEU_BANCO = [
  'text',
  'textarea',
  'choice',
  'multiple',
  'yes_no',
  'number',
  'date',
  'rating',
] as const;

export const meuFormularioCampos = mysqlTable(
  'meu_formulario_campos',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    formularioId: bigint('formulario_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => meuFormularios.id, { onDelete: 'cascade' }),
    rotulo: varchar('rotulo', { length: 500 }).notNull(),
    tipo: mysqlEnum('tipo', TIPOS_CAMPO_MEU_BANCO).notNull().default('text'),
    opcoes: longtext('opcoes'),
    obrigatorio: flagNumerica('obrigatorio').notNull().default(0),
    ajuda: varchar('ajuda', { length: 255 }),
    ordem: int('ordem', { unsigned: true }).notNull().default(0),
  },
  (t) => [index('idx_meu_campo_form').on(t.formularioId, t.ordem)],
);

export const meuFormularioRespostas = mysqlTable(
  'meu_formulario_respostas',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    solicitacaoId: bigint('solicitacao_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => meuSolicitacoes.id, { onDelete: 'cascade' }),
    campoId: bigint('campo_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => meuFormularioCampos.id, { onDelete: 'cascade' }),
    nota: int('nota'),
    resposta: text('resposta'),
  },
  (t) => [
    index('fk_meu_resp_campo').on(t.campoId),
    uniqueIndex('uq_meu_resp').on(t.solicitacaoId, t.campoId),
  ],
);

/**
 * Configuração da caixa de e-mail pessoal (MS85–MS110). A senha de
 * aplicativo nunca vem para cá: vive só na sessão, cifrada (DMS4).
 * 'nenhuma' continua no ENUM porque linhas antigas podem tê-la; o código
 * novo não grava nem conecta com ela (XMS).
 */
export const meuEmailContas = mysqlTable('meu_email_contas', {
  userId: int('user_id', { unsigned: true })
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  host: varchar('host', { length: 190 }).notNull().default('imap.zoho.com'),
  porta: smallint('porta', { unsigned: true }).notNull().default(993),
  seguranca: mysqlEnum('seguranca', ['ssl', 'starttls', 'nenhuma']).notNull().default('ssl'),
  usuario: varchar('usuario', { length: 190 }).notNull(),
  caixa: varchar('caixa', { length: 190 }).notNull().default('INBOX'),
  smtpHost: varchar('smtp_host', { length: 190 }).notNull().default('smtp.zoho.com'),
  smtpPorta: smallint('smtp_porta', { unsigned: true }).notNull().default(465),
  smtpSeg: mysqlEnum('smtp_seg', ['ssl', 'tls', 'nenhuma']).notNull().default('ssl'),
  ativo: flagNumerica('ativo').notNull().default(1),
  ultimoOk: datetime('ultimo_ok', { mode: 'string' }),
  createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  updatedAt: datetime('updated_at', { mode: 'string' }).notNull().default(agora),
});

/**
 * Uma linha por chamada ao Assistente (MS126–MS132): só função, modelo,
 * contagens, custo, duração e a categoria do erro — nunca o texto enviado
 * nem a resposta (N9). milicentavos = milésimos de centavo de dólar.
 */
export const iaUso = mysqlTable(
  'ia_uso',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: int('user_id', { unsigned: true }).references(() => users.id, { onDelete: 'set null' }),
    funcao: varchar('funcao', { length: 40 }).notNull(),
    modelo: varchar('modelo', { length: 60 }).notNull(),
    tokensIn: int('tokens_in', { unsigned: true }).notNull().default(0),
    tokensOut: int('tokens_out', { unsigned: true }).notNull().default(0),
    milicentavos: int('milicentavos', { unsigned: true }).notNull().default(0),
    charsEnviados: int('chars_enviados', { unsigned: true }).notNull().default(0),
    ok: flagNumerica('ok').notNull().default(1),
    erro: varchar('erro', { length: 255 }),
    ms: int('ms', { unsigned: true }).notNull().default(0),
    createdAt: datetime('created_at', { mode: 'string' }).notNull().default(agora),
  },
  (t) => [index('idx_ia_uso_mes').on(t.createdAt), index('idx_ia_uso_user').on(t.userId, t.createdAt)],
);
