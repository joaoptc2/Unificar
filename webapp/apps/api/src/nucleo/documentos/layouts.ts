/**
 * Seleção de layouts de documentos — DocLayout::find, findOrDefault e
 * active (core/src/DocLayout.php:73-109), com as mesmas consultas. Os
 * layouts são do núcleo: Intranet, Documentos, RH e Planejamento usam daqui.
 * Diferencial: test/diferencial/documentos-selecao.test.ts.
 */
import { and, asc, desc, eq, or, sql } from 'drizzle-orm';
import { intraLayouts, type Db } from '@unificar/db';

export type LinhaLayout = typeof intraLayouts.$inferSelect;

/** DocLayout::find(): por id, ativo ou não; id vazio (0/null) → null. */
export async function acharLayout(db: Db, id: number | null | undefined): Promise<LinhaLayout | null> {
  if (!id) return null;
  const [l] = await db.select().from(intraLayouts).where(eq(intraLayouts.id, id)).limit(1);
  return l ?? null;
}

/**
 * DocLayout::findOrDefault(): o pedido; senão o padrão ativo (a consulta do
 * PHP não tem ORDER BY: vale a primeira linha que o banco devolver); senão o
 * primeiro ativo por id.
 */
export async function layoutOuPadrao(db: Db, id: number | null | undefined): Promise<LinhaLayout | null> {
  const pedido = await acharLayout(db, id);
  if (pedido) return pedido;
  const [padrao] = await db
    .select()
    .from(intraLayouts)
    .where(sql`${intraLayouts.isDefault} = 1 AND ${intraLayouts.active} = 1`)
    .limit(1);
  if (padrao) return padrao;
  const [primeiro] = await db
    .select()
    .from(intraLayouts)
    .where(sql`${intraLayouts.active} = 1`)
    .orderBy(asc(intraLayouts.id))
    .limit(1);
  return primeiro ?? null;
}

/**
 * DocLayout::active(): ativos; 'page' ou 'cover' também aceitam os de uso
 * 'both'; ordem is_default DESC, name (collation do banco).
 */
export async function layoutsAtivos(db: Db, uso?: 'page' | 'cover' | null): Promise<LinhaLayout[]> {
  const ativo = sql`${intraLayouts.active} = 1`;
  return db
    .select()
    .from(intraLayouts)
    .where(uso ? and(ativo, or(eq(intraLayouts.kind, uso), eq(intraLayouts.kind, 'both'))) : ativo)
    .orderBy(desc(intraLayouts.isDefault), asc(intraLayouts.name));
}
