/**
 * Catálogo de micropermissões — a parte de Core\Perms que não depende do
 * banco (catalog, allKeys, expand). O catálogo em si (recursos, ações,
 * rótulos, presets, 'todos') mora em ./catalogo.ts, escrito à mão (AD119). A resolução do conjunto efetivo de um
 * usuário (grupos, concessões, negações, admin global) mora na API, em
 * apps/api/src/nucleo/permissoes.ts.
 */
import { CATALOGO, SLUGS, type PermKey } from './catalogo';

export { CATALOGO, SLUGS, PERM_KEYS, type PermKey } from './catalogo';

export type Slug = (typeof SLUGS)[number];

type Catalogo = typeof CATALOGO;
/** As chaves que o CATALOGO declara, derivadas do próprio tipo (sem lista à mão). */
type ChavesDoCatalogo = {
  [S in keyof Catalogo]: {
    [R in keyof Catalogo[S]['permissoes']]: Catalogo[S]['permissoes'][R] extends { acoes: infer A }
      ? `${S & string}:${R & string}.${keyof A & string}`
      : never;
  }[keyof Catalogo[S]['permissoes']];
}[keyof Catalogo];
type Igual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Afirmar<T extends true> = T;
/**
 * Conferência de tipos do catálogo escrito à mão (AD119): a união PermKey do
 * catalogo.ts é exatamente o que o CATALOGO declara. Quem acrescenta uma ação
 * ao CATALOGO e esquece a união (ou o contrário) quebra o typecheck aqui; a
 * lista PERM_KEYS é conferida em tempo de execução pelo teste do pacote e
 * pelo `pnpm conferir:catalogo`.
 */
export type PermKeyConfereComOCatalogo = Afirmar<Igual<PermKey, ChavesDoCatalogo>>;

/** Chaves "<recurso>.<ação>" de um módulo, derivadas de PermKey. */
export type ChavesDe<S extends Slug> = PermKey extends infer K
  ? K extends `${S}:${infer C}`
    ? C
    : never
  : never;

export function ehSlug(valor: string): valor is Slug {
  return (SLUGS as readonly string[]).includes(valor);
}

export function permKey<S extends Slug>(slug: S, chave: ChavesDe<S>): PermKey {
  return `${slug}:${chave}` as PermKey;
}

/** "intranet:documents.view" → ["intranet", "documents.view"]. */
export function separarPermKey(pk: PermKey): [Slug, string] {
  const i = pk.indexOf(':');
  return [pk.slice(0, i) as Slug, pk.slice(i + 1)];
}

/**
 * Perms::allKeys(): todas as chaves válidas do módulo, na ordem do
 * manifesto. Módulo desconhecido → lista vazia (o PHP faz o mesmo: o
 * manifesto nulo vira catálogo vazio).
 */
export function chavesDoModulo(slug: string): string[] {
  if (!ehSlug(slug)) return [];
  const permissoes = CATALOGO[slug].permissoes as Record<string, { acoes: Record<string, string> }>;
  const chaves: string[] = [];
  for (const [recurso, def] of Object.entries(permissoes)) {
    for (const acao of Object.keys(def.acoes)) {
      chaves.push(`${recurso}.${acao}`);
    }
  }
  return chaves;
}

/**
 * Perms::expand(): expande curingas contra o catálogo.
 *   '*'           → tudo (e encerra, mesmo depois de outros padrões);
 *   'recurso.*'   → todas as ações do recurso;
 *   chave exata   → só se existir no catálogo.
 * A ordem do resultado é a de inserção, como no array associativo do PHP.
 */
export function expandir(slug: string, padroes: readonly string[]): string[] {
  const todas = chavesDoModulo(slug);
  const saida = new Set<string>();
  for (const p of padroes) {
    if (p === '*') {
      return todas;
    }
    if (p.endsWith('.*')) {
      const prefixo = p.slice(0, -1); // mantém o ponto
      for (const k of todas) {
        if (k.startsWith(prefixo)) saida.add(k);
      }
    } else if (todas.includes(p)) {
      saida.add(p);
    }
  }
  return [...saida];
}

/** Presets do módulo (modelos de concessão da tela de permissões). */
export function presetsDoModulo(slug: string): Record<string, { rotulo: string; chaves: readonly string[] }> {
  if (!ehSlug(slug)) return {};
  return CATALOGO[slug].presets;
}
