/**
 * Planejamento no e2e: apaga o que uma execução anterior deixou (tudo com o
 * prefixo "E2E " — itens, colunas, cartões, comentários, membros e versões
 * vão junto pelas chaves estrangeiras, como na exclusão do PHP) e garante o
 * módulo ativo.
 */
import type { abrirBanco } from './banco';

type Pool = ReturnType<typeof abrirBanco>['pool'];

export async function prepararPlanejamento(pool: Pool): Promise<void> {
  await pool.query("DELETE FROM plan_boards WHERE name LIKE 'E2E %'");
  await pool.query("DELETE FROM plan_diagrams WHERE title LIKE 'E2E %'");
  await pool.query("DELETE FROM plan_plans WHERE title LIKE 'E2E %'");
  await pool.query("DELETE FROM plan_templates WHERE name LIKE 'E2E %'");
  await pool.query("UPDATE modules SET active = 1 WHERE slug = 'planejamento'");
}
