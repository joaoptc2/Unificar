/**
 * Seleção de layouts de documentos — DocLayout::find, findOrDefault e
 * active (core/src/DocLayout.php:73-109), com as mesmas consultas. Os
 * layouts são do núcleo: Intranet, Documentos, RH e Planejamento usam daqui.
 * Diferencial: test/diferencial/documentos-selecao.test.ts.
 */
import { and, asc, desc, eq, or, sql } from 'drizzle-orm';
import { intraDocuments, intraLayouts, type Db } from '@unificar/db';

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

/** Filtro e ordem do DocLayout::active(): ativos; 'page' ou 'cover' também aceitam os de uso 'both'. */
function ondeAtivos(uso?: 'page' | 'cover' | null) {
  const ativo = sql`${intraLayouts.active} = 1`;
  return uso ? and(ativo, or(eq(intraLayouts.kind, uso), eq(intraLayouts.kind, 'both'))) : ativo;
}
const ORDEM_ATIVOS = [desc(intraLayouts.isDefault), asc(intraLayouts.name)] as const;

/**
 * DocLayout::active(): ativos; 'page' ou 'cover' também aceitam os de uso
 * 'both'; ordem is_default DESC, name (collation do banco).
 */
export async function layoutsAtivos(db: Db, uso?: 'page' | 'cover' | null): Promise<LinhaLayout[]> {
  return db
    .select()
    .from(intraLayouts)
    .where(ondeAtivos(uso))
    .orderBy(...ORDEM_ATIVOS);
}

/**
 * As colunas que o editor usa de cada layout (as opções dos selects e o
 * configDoEditor): sem cabeçalho, rodapé, modelo de capa e CSS, que podem
 * ter até 16 MB cada (fid-08) e o editor não mostra. O editor.php lê os
 * layouts ativos inteiros duas vezes (páginas e capa); no Node, alguns
 * layouts com imagem embutida no modelo de capa multiplicavam isso a cada
 * abertura do editor, no heap de 512 MB do processo inteiro.
 */
const COLUNAS_DO_EDITOR = {
  id: intraLayouts.id,
  name: intraLayouts.name,
  kind: intraLayouts.kind,
  pageSize: intraLayouts.pageSize,
  orientation: intraLayouts.orientation,
  marginTop: intraLayouts.marginTop,
  marginRight: intraLayouts.marginRight,
  marginBottom: intraLayouts.marginBottom,
  marginLeft: intraLayouts.marginLeft,
  fonts: intraLayouts.fonts,
  fontSizes: intraLayouts.fontSizes,
  defaultFont: intraLayouts.defaultFont,
  defaultFontSize: intraLayouts.defaultFontSize,
  isDefault: intraLayouts.isDefault,
  active: intraLayouts.active,
};
export type LayoutDoEditor = Pick<LinhaLayout, keyof typeof COLUNAS_DO_EDITOR>;

/** layoutsAtivos() com as colunas do editor: o mesmo filtro e a mesma ordem. */
export async function layoutsAtivosDoEditor(
  db: Db,
  uso?: 'page' | 'cover' | null,
): Promise<LayoutDoEditor[]> {
  return db
    .select(COLUNAS_DO_EDITOR)
    .from(intraLayouts)
    .where(ondeAtivos(uso))
    .orderBy(...ORDEM_ATIVOS);
}

/**
 * A lista da Administração (admin_layouts.php:37-41): as colunas da tabela,
 * a contagem de documentos que usam o layout nas páginas e, do modelo de
 * capa, só o necessário para o ícone "Possui modelo de capa" (o !empty() do
 * PHP: nem NULL, nem '', nem '0') — sem trazer os HTMLs e o CSS de cada
 * layout, que podem ter até 16 MB cada (fid-08).
 */
export function listaDeLayouts(db: Db) {
  return db
    .select({
      id: intraLayouts.id,
      name: intraLayouts.name,
      description: intraLayouts.description,
      kind: intraLayouts.kind,
      pageSize: intraLayouts.pageSize,
      orientation: intraLayouts.orientation,
      marginTop: intraLayouts.marginTop,
      marginRight: intraLayouts.marginRight,
      marginBottom: intraLayouts.marginBottom,
      marginLeft: intraLayouts.marginLeft,
      isDefault: intraLayouts.isDefault,
      active: intraLayouts.active,
      backgroundPath: intraLayouts.backgroundPath,
      capaCaracteres: sql<number | null>`CHAR_LENGTH(${intraLayouts.coverHtml})`,
      capaInicio: sql<string | null>`LEFT(${intraLayouts.coverHtml}, 1)`,
      // A coluna de fora vai qualificada à mão: num select de uma tabela só o
      // Drizzle escreve `id` sem o nome da tabela, e dentro da subconsulta
      // `id` seria o do documento (d.layout_id = d.id) — a contagem saía 0.
      documentos: sql<number>`(SELECT COUNT(*) FROM ${intraDocuments} d WHERE d.layout_id = ${sql.identifier('intra_layouts')}.${sql.identifier('id')})`,
    })
    .from(intraLayouts)
    .orderBy(desc(intraLayouts.active), desc(intraLayouts.isDefault), asc(intraLayouts.name));
}

/** O !empty() do PHP sobre o modelo de capa, pelo tamanho e o primeiro caractere. */
export function temModeloDeCapa(l: { capaCaracteres: number | null; capaInicio: string | null }): boolean {
  const n = l.capaCaracteres === null ? 0 : Number(l.capaCaracteres);
  return n > 0 && !(n === 1 && l.capaInicio === '0');
}
