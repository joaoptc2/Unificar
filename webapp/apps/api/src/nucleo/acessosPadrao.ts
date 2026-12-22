/**
 * Acessos padrão das contas criadas pelo login do Moodle (AD118; decisão
 * DA3 de docs/porte-administracao.md, padrão a confirmar pelo dono).
 *
 * No PHP, `moodle.default_access` (`módulo => nível`) grava uma linha em
 * user_module_access (o RBAC antigo, que nenhuma tela lê) e o efeito em
 * micropermissões só aparece quando scripts/migrate_role_grants.php converte
 * o nível no preset do manifesto (Perms::setUserGrants com o preset
 * expandido). No app, o mesmo efeito vai direto para permission_grants: na
 * criação da conta pelo Moodle, cada `slug:preset` de MOODLE_DEFAULT_ACCESS
 * vira as concessões individuais do preset expandido, como o setUserGrants
 * grava para quem não herda nada (allowed = 1, granted_by nulo), na mesma
 * transação da criação.
 *
 * Para trocar pela outra opção do plano (um grupo padrão em vez das
 * concessões individuais), troque acessosPadraoDoMoodle: o resto não muda.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { expandir, presetsDoModulo, SLUGS } from '@unificar/shared';

export interface AcessoPadrao {
  slug: string;
  preset: string;
  /** O preset expandido contra o catálogo (Perms::expand). */
  chaves: string[];
}

/**
 * Lê "slug:preset[,slug:preset]". Módulo fora do catálogo, preset que o
 * módulo não declara ou item malformado → erro (a API recusa partir).
 * Módulo repetido: vale o último, como a chave repetida de um array do PHP.
 */
export function lerAcessosPadrao(texto: string): AcessoPadrao[] {
  const porSlug = new Map<string, AcessoPadrao>();
  for (const bruto of texto.split(',')) {
    const item = bruto.trim();
    if (item === '') continue;
    const m = /^([a-z0-9_-]{1,50}):([a-z0-9_-]{1,50})$/.exec(item);
    if (!m)
      throw new Error(`item inválido em MOODLE_DEFAULT_ACCESS: ${JSON.stringify(item)} (use slug:preset)`);
    const [, slug, preset] = m as unknown as [string, string, string];
    if (!(SLUGS as readonly string[]).includes(slug)) {
      throw new Error(`módulo desconhecido em MOODLE_DEFAULT_ACCESS: ${slug}`);
    }
    const presets = presetsDoModulo(slug);
    const def = presets[preset];
    if (!def) {
      throw new Error(
        `o módulo ${slug} não tem o preset ${preset} (MOODLE_DEFAULT_ACCESS); presets: ${Object.keys(presets).join(', ') || 'nenhum'}`,
      );
    }
    porSlug.set(slug, { slug, preset, chaves: expandir(slug, def.chaves) });
  }
  return [...porSlug.values()];
}

/**
 * Grava as concessões dos acessos padrão para a conta recém-criada (o `db`
 * é o da transação da criação). A conta é nova: não tem grupo nem registro
 * individual, então o setUserGrants gravaria exatamente estas linhas.
 */
export async function acessosPadraoDoMoodle(
  db: Db,
  userId: number,
  acessos: readonly AcessoPadrao[],
): Promise<number> {
  let n = 0;
  for (const a of acessos) {
    for (const chave of a.chaves) {
      await db.execute(sql`
        INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed, granted_by)
        VALUES ('user', ${userId}, ${a.slug}, ${chave}, 1, NULL)`);
      n++;
    }
  }
  return n;
}
