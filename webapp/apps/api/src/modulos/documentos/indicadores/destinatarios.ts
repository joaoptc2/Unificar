/**
 * Quem recebe os avisos de vencimento — o user_managers_of() do PHP
 * (M/models/user.php:42-53, core/src/Perms.php:283-318;
 * docs/porte-documentos-parte2.md, DI98) e o ponto de troca do §5, item 1.
 */
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { docSectors, docUserSectors, users, type Db } from '@unificar/db';
import { Permissoes } from '../../../nucleo/permissoes';

export interface Gestor {
  id: number;
  nome: string;
  email: string | null;
}

/** Os gestores (Perms::usersWith('documentos', 'documents.approve')) ativos, por nome, com id, nome e e-mail. */
export async function gestoresDosDocumentos(db: Db): Promise<Gestor[]> {
  const ids = await new Permissoes(db).usuariosCom('documentos', 'documents.approve');
  if (ids.length === 0) return [];
  return db
    .select({ id: users.id, nome: users.name, email: users.email })
    .from(users)
    .where(and(sql`${users.active} = 1`, inArray(users.id, ids)))
    .orderBy(asc(users.name));
}

/**
 * Avisos a gestores de setores que eles não veem — **padrão a confirmar
 * pelo dono** (plano §10, item 24; docs/porte-documentos-parte2.md §5,
 * item 1):
 *  - 'todos' (padrão, como o PHP): todos os gestores, de todas as unidades
 *    e setores, recebem o aviso de todo documento;
 *  - 'escopo': só os gestores que veem o setor do documento (admin global,
 *    sectors.view_all, ou incluídos no setor); documento sem setor continua
 *    indo a todos.
 * Trocar = mudar esta constante e o teste "destinatariosDoAviso".
 */
export const AVISO_A_GESTORES: 'todos' | 'escopo' = 'todos';

/** Os setores que cada gestor vê (só na política 'escopo'): null = todos. */
export async function setoresDosGestores(
  db: Db,
  gestores: readonly Gestor[],
): Promise<Map<number, Set<number> | null>> {
  const r = new Map<number, Set<number> | null>();
  const perms = new Permissoes(db);
  for (const g of gestores) {
    const total =
      (await perms.ehAdminGlobal(g.id)) || (await perms.pode(g.id, 'documentos', 'sectors.view_all'));
    if (total) {
      r.set(g.id, null);
      continue;
    }
    const linhas = await db
      .select({ id: docSectors.id })
      .from(docUserSectors)
      .innerJoin(docSectors, eq(docSectors.id, docUserSectors.sectorId))
      .where(
        and(eq(docUserSectors.userId, g.id), isNull(docSectors.deletedAt), sql`${docSectors.isActive} = 1`),
      );
    r.set(g.id, new Set(linhas.map((l) => l.id)));
  }
  return r;
}

/**
 * O ponto de troca: dos gestores, quem recebe o aviso deste documento.
 * Com 'todos', a lista inteira (DI98); com 'escopo', o filtro descrito em
 * AVISO_A_GESTORES.
 */
export function destinatariosDoAviso(
  documento: { setorId: number | null },
  gestores: readonly Gestor[],
  politica: 'todos' | 'escopo' = AVISO_A_GESTORES,
  setores?: Map<number, Set<number> | null>,
): Gestor[] {
  if (politica === 'todos' || !documento.setorId) return [...gestores];
  return gestores.filter((g) => {
    const s = setores?.get(g.id);
    return s === null || (s !== undefined && s.has(documento.setorId!));
  });
}
