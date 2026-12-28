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
import { getTableConfig } from 'drizzle-orm/mysql-core';
import {
  colacoesErradas,
  compararChaves,
  compararColunas,
  compararIndices,
  compararPadroes,
  conferirSchema,
  criarBanco,
  TABELAS_CONFERIDAS_POR_INTEIRO,
  TABELAS_DO_SCHEMA,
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

const tabelas = TABELAS_DO_SCHEMA;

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
      const c = await compararColunas(banco.pool, tabela);
      expect(c.doSchema).toEqual(c.doBanco);
    });
  }

  // Etapa 11 (virada.md V9): a colação de toda tabela do schema e de cada
  // coluna de texto (utf8mb4_bin só nas colunas JSON do MariaDB).
  it('colação utf8mb4_unicode_ci em todas as tabelas e colunas de texto', async () => {
    const erradas: string[] = [];
    for (const t of tabelas)
      for (const c of await colacoesErradas(banco.pool, t)) erradas.push(`${getTableConfig(t).name}.${c}`);
    expect(erradas).toEqual([]);
  });

  // Etapa 11 (virada.md V9): a comparação inteira, a mesma do comando de
  // produção (dist/schema-confere.js), não acha diferença no banco do app.
  it('conferirSchema (o comando de produção): nenhuma diferença no banco do app', async () => {
    expect(await conferirSchema(banco.pool)).toEqual([]);
  });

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
  // A lista é a do comando de produção (TABELAS_CONFERIDAS_POR_INTEIRO, em
  // src/conferir.ts, com os comentários de cada grupo); as do Meu espaço e
  // da parte (c) do RH são conferidas nos testes delas.
  const deOutroArquivo = new Set<string>([...TABELAS_MEU, ...TABELAS_RH_PARTE_C]);
  const piloto = TABELAS_CONFERIDAS_POR_INTEIRO.filter((t) => !deOutroArquivo.has(getTableConfig(t).name));

  for (const tabela of piloto) {
    const cfg = getTableConfig(tabela);

    it(`${cfg.name}: mesmos padrões e auto_increment`, async () => {
      const c = await compararPadroes(banco.pool, tabela);
      expect(c.doSchema).toEqual(c.doBanco);
    });

    it(`${cfg.name}: mesmos índices (nome, unicidade e colunas)`, async () => {
      const c = await compararIndices(banco.pool, tabela);
      expect(c.doSchema).toEqual(c.doBanco);
    });

    it(`${cfg.name}: mesmas chaves estrangeiras (coluna, destino e regras)`, async () => {
      const c = await compararChaves(banco.pool, tabela);
      expect(c.doSchema).toEqual(c.doBanco);
    });
  }
});

/**
 * Etapa 11 (virada.md V2 e V9): no banco SEM as migrações do D (o dos
 * diferenciais, criado por scripts/bancos-de-teste.mjs), o schema-confere
 * reprova, nomeando o que cada migração do D cria — a garantia de que o
 * banco do app (onde os testes acima passam) tem as migrações aplicadas.
 * Sem DB_NAME_DIFERENCIAL, nada a conferir.
 */
const BANCO_SEM_AS_DO_D = process.env.DB_NAME_DIFERENCIAL ?? '';
describe.skipIf(BANCO_SEM_AS_DO_D === '')('sem as migrações do D, o schema-confere reprova', () => {
  const semAsDoD = criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: BANCO_SEM_AS_DO_D,
  });

  afterAll(async () => {
    await semAsDoD.encerrar();
  });

  it('a coluna da 002 e os índices da 003 e da 004 aparecem nas diferenças, e nada mais', async () => {
    const dif = await conferirSchema(semAsDoD.pool);
    expect(dif).toEqual(
      expect.arrayContaining([
        { tabela: 'rh_schedules', aspecto: 'colunas', nomes: ['vacation_id'] },
        { tabela: 'rh_schedules', aspecto: 'indicesDeclarados', nomes: ['idx_rh_sched_vacation'] },
        { tabela: 'meu_solicitacoes', aspecto: 'indices', nomes: ['idx_meu_sol_form'] },
        { tabela: 'notifications', aspecto: 'indices', nomes: ['idx_notif_dedup'] },
      ]),
    );
    expect(new Set(dif.map((d) => d.tabela))).toEqual(
      new Set(['rh_schedules', 'meu_solicitacoes', 'notifications']),
    );
  });
});
