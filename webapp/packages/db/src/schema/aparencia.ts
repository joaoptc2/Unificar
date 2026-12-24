/**
 * Tabela da APARÊNCIA (etapa 4 da migração total; docs/porte-aparencia.md,
 * §9): os temas salvos do portal. Escrita à mão conferindo o
 * information_schema de um banco recém-criado por scripts/banco-local.php
 * (sql/schema.sql) e verificada por test/schema-confere.test.ts.
 *
 * A marca em si mora em `settings` (chaves brand.*, org_name), já declarada
 * em ./nucleo; a contagem de unidades lê `doc_hospitals` (./documentos).
 *
 * A tabela é do PHP (Core\Themes). O código novo grava no MESMO formato:
 * `values_json` com TODAS as chaves de Core\Branding::DEFAULTS (o conjunto
 * inteiro, não um delta), `is_snapshot` 1 só no retorno automático gerado
 * antes de aplicar outro tema, datas como texto no fuso -03:00.
 *
 * A chave estrangeira `fk_brand_theme_user` (created_by → users.id,
 * ON DELETE SET NULL) existe só nos bancos que rodaram a migração 014; o
 * sql/schema.sql cria a tabela sem ela. Por isso não é declarada aqui: o
 * código novo nunca depende dela (lê `created_by` como número ou NULL).
 */
import { sql } from 'drizzle-orm';
import { datetime, index, int, mediumtext, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core';
import { flagPhp } from './flag';

export const brandThemes = mysqlTable(
  'brand_themes',
  {
    id: int('id', { unsigned: true }).autoincrement().primaryKey(),
    /** Único: dois temas com o mesmo nome são recusados pelo banco. */
    name: varchar('name', { length: 80 }).notNull(),
    description: varchar('description', { length: 255 }),
    /** JSON (json_encode do PHP) com todas as chaves de Core\Branding::DEFAULTS. */
    valuesJson: mediumtext('values_json').notNull(),
    /**
     * Retorno automático gravado antes de aplicar outro tema (o desfazer).
     * O PHP filtra `= 0`/`= 1` no SQL (lista, poda) e separa a tela por
     * verdade/falso (`!$t['is_snapshot']`): flagPhp dá os dois — eq(…, true)
     * vira `= 1` e a leitura trata qualquer valor diferente de 0 como verdade.
     */
    isSnapshot: flagPhp('is_snapshot').notNull().default(false),
    createdBy: int('created_by', { unsigned: true }),
    createdAt: datetime('created_at', { mode: 'string' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    /** Última vez que foi aplicado. */
    appliedAt: datetime('applied_at', { mode: 'string' }),
  },
  (t) => [
    uniqueIndex('uk_brand_theme_nome').on(t.name),
    index('idx_brand_theme_snap').on(t.isSnapshot, t.id),
  ],
);
