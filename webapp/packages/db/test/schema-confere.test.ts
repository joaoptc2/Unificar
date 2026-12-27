/**
 * O schema Drizzle escrito à mão confere com o banco real?
 *
 * O schema é a promessa de que o código novo lê e grava as tabelas do PHP
 * no formato delas. Este teste compara cada tabela declarada com o
 * information_schema do banco de testes (criado por scripts/banco-local.php
 * a partir de sql/schema.sql e sql/modules/*.sql): mesmas colunas, mesmo
 * tipo, mesma nulidade. Uma coluna nova no SQL do PHP, ou um tipo trocado
 * aqui, falha o teste em vez de virar um erro em produção.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { SQL, is, type Column } from 'drizzle-orm';
import { MySqlDialect, getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
import {
  brandThemes,
  chatChannelCategories,
  chatChannelFavorites,
  chatChannelMembers,
  chatChannels,
  chatCustomEmojis,
  chatMentions,
  chatMessageAttachments,
  chatMessageReactions,
  chatMessages,
  chatPresence,
  criarBanco,
  docDocumentAcknowledgments,
  docDocumentCategories,
  docDocumentHistory,
  docDocumentVersions,
  docDocuments,
  docHospitals,
  docIndicatorActions,
  docIndicatorData,
  docIndicatorDataValues,
  docIndicatorVariables,
  docIndicators,
  docSectors,
  docUserSectors,
  enfCirurgias,
  enfMedicos,
  enfProcedimentos,
  enfTentativas,
  intraDocumentVersions,
  intraDocuments,
  intraLayouts,
  mailQueue,
  mailTests,
  manCleaningExecutions,
  manCleaningSchedules,
  manEquipment,
  manEquipmentCalibrations,
  manEquipmentCategories,
  manHospitals,
  manInspectionExecutions,
  manInspectionRoutes,
  manMaintenancePlans,
  manOsHistory,
  manOsParts,
  manParts,
  manQrLocations,
  manSectors,
  manServiceOrders,
  manStockMovements,
  manTechnicians,
  notifications,
  passwordResets,
  planBoardCards,
  planBoardColumns,
  planBoardMembers,
  planBoards,
  planCardComments,
  planDiagramVersions,
  planDiagrams,
  planPlanItems,
  planPlans,
  planTemplates,
  rhEmployeeVaccines,
  rhExpirationHistory,
  rhRequests,
  rhRewardRedemptions,
  rhRewards,
  rhShiftTemplates,
  rhShifts,
  rhVacations,
  rhVaccineRequests,
  rhVaccines,
  schema,
  schemaMigrations,
  TABELAS_RH_PARTE_C,
  // Meu espaço e Assistente (etapa 8): a lista das tabelas deles
  TABELAS_MEU,
} from '../src';

const banco = criarBanco({
  ...(process.env.DB_HOST
    ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
    : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
  user: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'unificar_webapp_test',
});

afterAll(async () => {
  await banco.encerrar();
});

interface ColunaBanco {
  COLUMN_NAME: string;
  COLUMN_TYPE: string;
  IS_NULLABLE: 'YES' | 'NO';
}

/** Tipo do banco sem largura de exibição (int(10) → int) e com BOOLEAN = tinyint(1). */
function tipoDoBanco(columnType: string): string {
  if (columnType === 'tinyint(1)') return 'boolean';
  return columnType.replace(/^(tinyint|smallint|int|bigint)\(\d+\)/, '$1');
}

const tabelas = Object.values(schema as Record<string, unknown>).filter(
  (v): v is MySqlTable => typeof v === 'object' && v !== null && Symbol.for('drizzle:IsDrizzleTable') in v,
);

describe('schema Drizzle × information_schema', () => {
  it('declara as tabelas da fundação, do piloto, de Documentos (partes 1 e 2), do núcleo, da Manutenção (parte a), do Planejamento, da Aparência, da Administração, da Enfermagem, do chat e do RH (partes a e b)', () => {
    // parte (c) do RH: início (no objeto `schema` desde a etapa Deploy dela; a
    // lista e o resto da conferência estão em schema-confere-rh-parte-c.test.ts)
    const todas = tabelas.map((t) => getTableConfig(t).name).sort();
    for (const t of TABELAS_RH_PARTE_C) expect(todas).toContain(t);
    const nomes = todas.filter((n) => !(TABELAS_RH_PARTE_C as readonly string[]).includes(n));
    // parte (c) do RH: fim
    // Meu espaço e Assistente (etapa 8): início — no objeto `schema` desde a
    // etapa Deploy deles; a lista e o resto em schema-confere-meu.test.ts
    for (const t of TABELAS_MEU) expect(todas).toContain(t);
    nomes.splice(0, nomes.length, ...nomes.filter((n) => !(TABELAS_MEU as readonly string[]).includes(n)));
    // Meu espaço e Assistente: fim
    expect(nomes).toEqual([
      'audit_log',
      'brand_themes',
      'chat_channel_categories',
      'chat_channel_favorites',
      'chat_channel_members',
      'chat_channels',
      'chat_custom_emojis',
      'chat_mentions',
      'chat_message_attachments',
      'chat_message_reactions',
      'chat_messages',
      'chat_presence',
      'doc_document_acknowledgments',
      'doc_document_categories',
      'doc_document_history',
      'doc_document_versions',
      'doc_documents',
      'doc_hospitals',
      'doc_indicator_actions',
      'doc_indicator_data',
      'doc_indicator_data_values',
      'doc_indicator_variables',
      'doc_indicators',
      'doc_sectors',
      'doc_user_sectors',
      'enf_cirurgias',
      'enf_medicos',
      'enf_procedimentos',
      'enf_tentativas',
      'intra_document_versions',
      'intra_documents',
      'intra_layouts',
      'login_attempts',
      'mail_queue',
      'mail_tests',
      'man_cleaning_executions',
      'man_cleaning_schedules',
      'man_equipment',
      'man_equipment_calibrations',
      'man_equipment_categories',
      'man_hospitals',
      'man_inspection_executions',
      'man_inspection_routes',
      'man_maintenance_plans',
      'man_os_history',
      'man_os_parts',
      'man_parts',
      'man_qr_locations',
      'man_sectors',
      'man_service_orders',
      'man_stock_movements',
      'man_technicians',
      'modules',
      'notifications',
      'password_resets',
      'permission_grants',
      'plan_board_cards',
      'plan_board_columns',
      'plan_board_members',
      'plan_boards',
      'plan_card_comments',
      'plan_diagram_versions',
      'plan_diagrams',
      'plan_plan_items',
      'plan_plans',
      'plan_templates',
      'rh_departments',
      'rh_digital_signatures',
      'rh_employee_compliments',
      'rh_employee_dependents',
      'rh_employee_documents',
      'rh_employee_records',
      'rh_employee_scores',
      'rh_employee_vaccines',
      'rh_employees',
      'rh_expiration_history',
      'rh_expirations',
      'rh_job_positions',
      'rh_medical_certificates',
      'rh_requests',
      'rh_reward_redemptions',
      'rh_rewards',
      'rh_salary_history',
      'rh_schedules',
      'rh_shift_templates',
      'rh_shifts',
      'rh_training_catalog',
      'rh_training_records',
      'rh_user_profile',
      'rh_vacations',
      'rh_vaccine_requests',
      'rh_vaccines',
      'rh_warnings',
      'schema_migrations',
      'settings',
      'user_group_members',
      'user_groups',
      'users',
    ]);
  });

  for (const tabela of tabelas) {
    const cfg = getTableConfig(tabela);
    it(`${cfg.name}: mesmas colunas, tipos e nulidade`, async () => {
      const [linhas] = await banco.pool.query(
        `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
        [cfg.name],
      );
      const doBanco = (linhas as ColunaBanco[]).map((c) => ({
        nome: c.COLUMN_NAME,
        tipo: tipoDoBanco(c.COLUMN_TYPE),
        nulo: c.IS_NULLABLE === 'YES',
      }));
      const doSchema = cfg.columns.map((c) => ({
        nome: c.name,
        tipo: c.getSQLType(),
        nulo: !c.notNull,
      }));
      expect(doSchema).toEqual(doBanco);
    });
  }

  it('a conexão usa o fuso -03:00 e a collation das tabelas', async () => {
    const [linhas] = await banco.pool.query(
      'SELECT @@session.time_zone AS fuso, @@collation_connection AS collation',
    );
    expect((linhas as { fuso: string; collation: string }[])[0]).toEqual({
      fuso: '-03:00',
      collation: 'utf8mb4_unicode_ci',
    });
  });
});

/**
 * As tabelas do piloto (documentos, versões e layouts da Intranet) e as de
 * Documentos (docs/porte-documentos.md, §9) são conferidas também nos
 * padrões, nos índices e nas chaves estrangeiras: o
 * porte depende deles — o ON DELETE CASCADE apaga o histórico junto com o
 * documento, o SET NULL de layout_id/cover_layout_id é o que deixa excluir
 * um layout usado só como capa, a chave única (document_id, version) é o que
 * acusa dois salvamentos simultâneos, e a falta de chave estrangeira em
 * intra_document_versions.layout_id é o que permite restaurar uma versão
 * cujo layout já foi excluído (docs/piloto-intranet.md, R47 e D9).
 *
 * Do núcleo (docs/porte-nucleo.md, §9): o ON DELETE CASCADE de
 * notifications e de password_resets é o que leva as linhas junto com o
 * usuário; os padrões de mail_queue (status 'pending', attempts 0) são o que
 * faz uma linha gravada pelo PHP ou pelo Node entrar na fila do outro; e
 * mail_tests não tem chave estrangeira (o histórico fica depois que o
 * usuário sai).
 *
 * Do Planejamento (docs/porte-planejamento.md, §11): o CASCADE de
 * plan_plan_items.parent_id é o que apaga a subárvore junto com o item, o de
 * plan_boards o que leva colunas, cartões, comentários e membros na exclusão
 * física do quadro, o SET NULL de plan_item_id o que deixa o cartão sem
 * vínculo quando a ação some, e a chave única (diagram_id, version) é o que
 * acusa duas gravações simultâneas do mesmo diagrama.
 *
 * Da Aparência (docs/porte-aparencia.md, §9): brand_themes.
 *
 * O ON UPDATE CURRENT_TIMESTAMP de updated_at é do banco e não aparece no
 * Drizzle de propósito: o código novo nunca grava updated_at, para o valor
 * só mudar quando a linha muda, como no PHP (no Planejamento, a exceção é a
 * do PHP: o updated_at do quadro gravado à mão nas ações de cartão).
 */
describe('tabelas do piloto, de Documentos, do núcleo, da Manutenção, do Planejamento, da Aparência, do chat e do RH (parte b): padrões, índices e chaves estrangeiras', () => {
  const dialeto = new MySqlDialect();
  const piloto = [
    intraLayouts,
    intraDocuments,
    intraDocumentVersions,
    // Documentos, parte 1: as regras de ON DELETE/ON UPDATE contam — o CASCADE
    // leva versões, linha do tempo e ciência junto com o documento (que só é
    // apagado de verdade fora do sistema: a exclusão é lógica), o SET NULL de
    // sector_id não dispara na exclusão lógica do setor (PD2) e a chave única
    // (document_id, user_id, cycle) é o INSERT IGNORE da ciência repetida.
    docHospitals,
    docSectors,
    docUserSectors,
    docDocumentCategories,
    docDocuments,
    docDocumentVersions,
    docDocumentHistory,
    docDocumentAcknowledgments,
    docIndicators,
    docIndicatorVariables,
    docIndicatorData,
    docIndicatorDataValues,
    docIndicatorActions,
    // Núcleo (etapas 0 e 1 da migração total).
    notifications,
    mailQueue,
    mailTests,
    passwordResets,
    // Manutenção, parte (a) (docs/porte-manutencao.md, §10): o CASCADE leva o
    // histórico e as peças junto com a OS, o RESTRICT de man_os_parts.part_id
    // impede excluir peça usada, o SET NULL solta equipamento, setor,
    // categoria e pessoas, e as chaves únicas de asset_code, os_number e do
    // token do local são a garantia atômica contra duplicados (MA16, MA46).
    manHospitals,
    manSectors,
    manEquipmentCategories,
    manEquipment,
    manServiceOrders,
    manOsHistory,
    manParts,
    manOsParts,
    manStockMovements,
    manTechnicians,
    manQrLocations,
    manMaintenancePlans,
    manEquipmentCalibrations,
    // Parte (b) (§18.10): o SET NULL solta checklist, setor e pessoa da
    // execução de limpeza; o CASCADE leva as inspeções com a rota (DM108).
    manCleaningSchedules,
    manCleaningExecutions,
    manInspectionRoutes,
    manInspectionExecutions,
    // Planejamento (etapa 9 da migração total).
    planTemplates,
    planPlans,
    planPlanItems,
    planBoards,
    planBoardMembers,
    planBoardColumns,
    planBoardCards,
    planCardComments,
    planDiagrams,
    planDiagramVersions,
    // Aparência (etapa 4; docs/porte-aparencia.md, §9): a chave única do nome
    // é o que recusa dois temas com o mesmo nome, e o padrão 0 de is_snapshot
    // é o que faz um tema gravado sem a coluna entrar como tema próprio. A
    // chave estrangeira fk_brand_theme_user só existe nos bancos migrados
    // (014), não no banco recém-criado: aqui ela não aparece dos dois lados.
    brandThemes,
    // Conta e Administração (etapa 3): o padrão de applied_at é o que marca
    // a hora quando o comando de migrações insere só o nome e a nota.
    schemaMigrations,
    // Enfermagem (etapa 5, docs/porte-enfermagem.md §10): o CASCADE leva as
    // tentativas junto com a cirurgia (EF53), o SET NULL de created_by deixa a
    // linha quando o usuário sai, e as chaves únicas dos nomes (sem caixa nem
    // acento, pela collation) são o INSERT IGNORE / ON DUPLICATE KEY das
    // listas (EF60, EF79, EF81).
    enfProcedimentos,
    enfMedicos,
    enfCirurgias,
    enfTentativas,
    // Comunicação (etapa 10, docs/porte-chat.md §9): o CASCADE leva membros,
    // mensagens, reações, anexos, menções e favoritos junto com o canal (e as
    // respostas junto com a raiz, o que a rotina de retenção usa); as chaves
    // únicas são o INSERT IGNORE de membros, reações e favoritos; category_id
    // e pinned_by não têm chave estrangeira.
    chatPresence,
    chatChannelCategories,
    chatChannels,
    chatChannelMembers,
    chatMessages,
    chatMessageReactions,
    chatMessageAttachments,
    chatMentions,
    chatCustomEmojis,
    chatChannelFavorites,
    // RH, parte (b) (docs/porte-rh.md §27): o CASCADE leva o histórico de
    // renovação com o vencimento, as férias, as escalas, os registros e os
    // pedidos de vacina com o funcionário (e registros e pedidos com a vacina
    // do catálogo); o SET NULL solta setor, modelo, quem aprovou, quem criou e
    // a dose ligada ao pedido; a chave única de rh_vaccines.key é a garantia
    // contra duas vacinas com a mesma chave (DR123); swap_with_id, verified_by
    // e closed_by não têm chave estrangeira; os padrões (planejada, agendado,
    // aberta, verified 1, applies_to_all 1) são o que faz uma linha gravada
    // pelo PHP ou pelo Node sem a coluna valer igual nos dois.
    rhExpirationHistory,
    rhVacations,
    rhShiftTemplates,
    rhShifts,
    rhVaccines,
    rhRequests,
    rhRewards,
    rhRewardRedemptions,
    rhEmployeeVaccines,
    rhVaccineRequests,
  ];

  /** COLUMN_DEFAULT do MariaDB → forma comparável (sem aspas; NULL = sem padrão). */
  function padraoDoBanco(v: string | null): string | null {
    if (v === null || v === 'NULL') return null;
    if (v === 'current_timestamp()') return 'CURRENT_TIMESTAMP';
    return v.replace(/^'(.*)'$/, '$1');
  }

  function padraoDoSchema(c: Column): string | null {
    const d: unknown = c.default;
    if (d === undefined || d === null) return null;
    if (is(d, SQL)) return dialeto.sqlToQuery(d).sql.toUpperCase();
    if (typeof d === 'boolean') return d ? '1' : '0';
    if (typeof d === 'number' || typeof d === 'string') return String(d);
    throw new Error(`padrão de tipo inesperado na coluna ${c.name}`);
  }

  for (const tabela of piloto) {
    const cfg = getTableConfig(tabela);

    it(`${cfg.name}: mesmos padrões e auto_increment`, async () => {
      const [linhas] = await banco.pool.query(
        `SELECT COLUMN_NAME, COLUMN_DEFAULT, EXTRA FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
        [cfg.name],
      );
      const doBanco = (linhas as { COLUMN_NAME: string; COLUMN_DEFAULT: string | null; EXTRA: string }[]).map(
        (c) => ({
          nome: c.COLUMN_NAME,
          padrao: padraoDoBanco(c.COLUMN_DEFAULT),
          autoIncremento: c.EXTRA.includes('auto_increment'),
        }),
      );
      const doSchema = cfg.columns.map((c) => ({
        nome: c.name,
        padrao: padraoDoSchema(c),
        autoIncremento: 'autoIncrement' in c && c.autoIncrement === true,
      }));
      expect(doSchema).toEqual(doBanco);
    });

    it(`${cfg.name}: mesmos índices (nome, unicidade e colunas)`, async () => {
      const [linhas] = await banco.pool.query(
        `SELECT INDEX_NAME AS nome, NON_UNIQUE = 0 AS unico,
                GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS colunas
           FROM information_schema.STATISTICS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME <> 'PRIMARY'
          GROUP BY INDEX_NAME, NON_UNIQUE ORDER BY INDEX_NAME`,
        [cfg.name],
      );
      // Ordenados dos dois lados pela mesma comparação: o ORDER BY do banco
      // põe "hosp_del" antes de "hospital" ('_' < 'i'), o localeCompare não.
      const doBanco = (linhas as { nome: string; unico: number; colunas: string }[])
        .map((i) => ({
          nome: i.nome,
          unico: Number(i.unico) === 1,
          colunas: i.colunas,
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome));
      const doSchema = cfg.indexes
        .map((i) => ({
          nome: i.config.name,
          unico: i.config.unique === true,
          colunas: i.config.columns.map((c) => (c as Column).name).join(','),
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome));
      expect(doSchema).toEqual(doBanco);
    });

    it(`${cfg.name}: mesmas chaves estrangeiras (coluna, destino e regras)`, async () => {
      const [linhas] = await banco.pool.query(
        `SELECT k.COLUMN_NAME AS coluna, k.REFERENCED_TABLE_NAME AS tabela,
                k.REFERENCED_COLUMN_NAME AS colunaDestino, r.DELETE_RULE AS aoExcluir, r.UPDATE_RULE AS aoAtualizar
           FROM information_schema.REFERENTIAL_CONSTRAINTS r
           JOIN information_schema.KEY_COLUMN_USAGE k
             ON k.CONSTRAINT_SCHEMA = r.CONSTRAINT_SCHEMA AND k.CONSTRAINT_NAME = r.CONSTRAINT_NAME
            AND k.TABLE_NAME = r.TABLE_NAME
          WHERE r.CONSTRAINT_SCHEMA = DATABASE() AND r.TABLE_NAME = ? ORDER BY k.COLUMN_NAME`,
        [cfg.name],
      );
      const doSchema = cfg.foreignKeys
        .map((fk) => {
          const ref = fk.reference();
          return {
            coluna: ref.columns.map((c) => c.name).join(','),
            tabela: getTableConfig(ref.foreignTable).name,
            colunaDestino: ref.foreignColumns.map((c) => c.name).join(','),
            aoExcluir: (fk.onDelete ?? 'restrict').toUpperCase(),
            aoAtualizar: (fk.onUpdate ?? 'restrict').toUpperCase(),
          };
        })
        .sort((a, b) => a.coluna.localeCompare(b.coluna));
      expect(doSchema).toEqual(linhas);
    });
  }
});
