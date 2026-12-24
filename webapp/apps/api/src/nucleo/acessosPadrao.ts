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
 * vira os registros individuais que o setUserGrants gravaria para a conta
 * nova (granted_by nulo), na mesma transação da criação. A conta nova não
 * tem grupo; num módulo 'todos' (o Meu espaço) ela herda tudo, então o
 * setUserGrants não grava as chaves do preset (a herança já resolve) e grava
 * negação (allowed = 0) para as que o preset deixa de fora — o diferencial
 * test/diferencial/admin-acessos-padrao.test.ts confere contra o PHP.
 *
 * Para trocar pela outra opção do plano (um grupo padrão em vez das
 * concessões individuais), troque acessosPadraoDoMoodle: o resto não muda.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import {
  Administracao,
  CATALOGO,
  chavesDoModulo,
  ehSlug,
  expandir,
  presetsDoModulo,
  SLUGS,
} from '@unificar/shared';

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
 * Os registros que o Perms::setUserGrants gravaria para a conta recém-criada
 * (sem grupo nem registro individual): herdado é nada, ou tudo num módulo
 * 'todos'; grava-se só o que difere da herança, na ordem do catálogo.
 */
export function registrosDoAcessoPadrao(a: AcessoPadrao): { chave: string; permitido: boolean }[] {
  if (!ehSlug(a.slug)) return [];
  const validas = chavesDoModulo(a.slug);
  const herdadas = CATALOGO[a.slug].todos ? validas : [];
  return Administracao.registrosDoUsuario(validas, a.chaves, herdadas);
}

/**
 * Grava os registros dos acessos padrão para a conta recém-criada (o `db` é
 * o da transação da criação). Devolve quantos registros gravou.
 */
export async function acessosPadraoDoMoodle(
  db: Db,
  userId: number,
  acessos: readonly AcessoPadrao[],
): Promise<number> {
  let n = 0;
  for (const a of acessos) {
    for (const r of registrosDoAcessoPadrao(a)) {
      await db.execute(sql`
        INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed, granted_by)
        VALUES ('user', ${userId}, ${a.slug}, ${r.chave}, ${r.permitido ? 1 : 0}, NULL)`);
      n++;
    }
  }
  return n;
}
