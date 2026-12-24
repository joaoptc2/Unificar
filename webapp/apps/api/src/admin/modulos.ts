/**
 * Administração > Módulos (docs/porte-administracao.md AD48–AD50; XA14).
 *
 * O GET só LÊ (o PHP gravava no banco ao abrir a tela, PDA8): módulo do
 * catálogo ainda sem linha em modules aparece com os padrões (ordem 999,
 * ativo, no topo). A linha é criada ao salvar, com name/icon do catálogo, e
 * a gravação de uma linha que já existe só mexe nas colunas da tela (label,
 * custom_icon, sort_order, active, show_in_topbar), como o UPDATE do PHP.
 * Audita `modules.update` com os slugs alterados (o PHP não auditava).
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { Administracao, CATALOGO, ehSlug } from '@unificar/shared';

const A = Administracao;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

interface LinhaModulos {
  slug: string;
  name: string;
  icon: string | null;
  label: string | null;
  custom_icon: string | null;
  sort_order: number;
  active: number;
  show_in_topbar: number;
}

async function linhasDeModulos(db: Db): Promise<LinhaModulos[]> {
  return linhas<LinhaModulos>(
    await db.execute(sql`
      SELECT slug, name, icon, label, custom_icon, sort_order, active, show_in_topbar
        FROM modules ORDER BY sort_order, slug`),
  );
}

export async function listarModulosAdmin(db: Db): Promise<Administracao.ListaModulosAdmin> {
  const existentes = await linhasDeModulos(db);
  const comLinha = new Set(existentes.map((l) => l.slug));
  const saida: Administracao.LinhaModuloAdmin[] = existentes.map((l) => {
    const c = ehSlug(l.slug) ? CATALOGO[l.slug] : null;
    return {
      slug: l.slug,
      nome: c?.nome ?? l.name,
      icone: c?.icone ?? l.icon ?? 'bi-app',
      descricao: c?.descricao ?? '',
      rotulo: l.label,
      iconeProprio: l.custom_icon,
      ordem: Number(l.sort_order),
      noTopo: Boolean(l.show_in_topbar),
      ativo: Boolean(l.active),
      semCatalogo: c === null,
      semLinha: false,
    };
  });
  for (const slug of Object.keys(CATALOGO)) {
    if (comLinha.has(slug) || !ehSlug(slug)) continue;
    const c = CATALOGO[slug];
    saida.push({
      slug,
      nome: c.nome,
      icone: c.icone,
      descricao: c.descricao,
      rotulo: null,
      iconeProprio: null,
      ordem: 999,
      noTopo: true,
      ativo: true,
      semCatalogo: false,
      semLinha: true,
    });
  }
  // A mesma ordem do PHP depois do GET: sort_order (estável).
  saida.sort((a, b) => a.ordem - b.ordem);
  return { modulos: saida };
}

/**
 * Gravação (C/admin.php:1077-1099): cada linha enviada normalizada como o
 * PHP. Devolve os slugs que mudaram de verdade.
 */
export async function gravarModulos(
  db: Db,
  entradas: readonly Administracao.EntradaModulo[],
): Promise<string[]> {
  const antes = new Map((await linhasDeModulos(db)).map((l) => [l.slug, l]));
  const alterados: string[] = [];
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    for (const cru of entradas) {
      const e = A.EntradaModulo.parse(cru);
      const c = A.normalizarModulo(e);
      const anterior = antes.get(e.slug);
      if (anterior) {
        await t.execute(sql`
          UPDATE modules SET active = ${c.active}, sort_order = ${c.sort_order}, show_in_topbar = ${c.show_in_topbar},
                 label = ${c.label}, custom_icon = ${c.custom_icon}
           WHERE slug = ${e.slug}`);
        const mudou =
          Number(anterior.active) !== c.active ||
          Number(anterior.sort_order) !== c.sort_order ||
          Number(anterior.show_in_topbar) !== c.show_in_topbar ||
          anterior.label !== c.label ||
          anterior.custom_icon !== c.custom_icon;
        if (mudou) alterados.push(e.slug);
      } else if (ehSlug(e.slug)) {
        // XA14: a linha nasce ao salvar, com name/icon do catálogo.
        const cat = CATALOGO[e.slug];
        await t.execute(sql`
          INSERT INTO modules (slug, name, icon, label, custom_icon, sort_order, active, show_in_topbar)
          VALUES (${e.slug}, ${cat.nome}, ${cat.icone}, ${c.label}, ${c.custom_icon}, ${c.sort_order}, ${c.active}, ${c.show_in_topbar})
          ON DUPLICATE KEY UPDATE label = VALUES(label), custom_icon = VALUES(custom_icon),
                 sort_order = VALUES(sort_order), active = VALUES(active), show_in_topbar = VALUES(show_in_topbar)`);
        alterados.push(e.slug);
      }
      // slug fora do catálogo e sem linha: o UPDATE do PHP não acharia nada.
    }
  });
  return alterados;
}
