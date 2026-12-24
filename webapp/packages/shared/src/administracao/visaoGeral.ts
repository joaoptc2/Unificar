/**
 * Visão geral da Administração e os painéis de configuração dos módulos
 * (AD51–AD56) — docs/porte-administracao.md.
 */
import { z } from 'zod';

/** Os quatro números e a fila (AD52, AD53); só para o admin global. */
export const VisaoGeral = z.object({
  usuarios: z.number().int().nonnegative(),
  ativos: z.number().int().nonnegative(),
  grupos: z.number().int().nonnegative(),
  contasMoodle: z.number().int().nonnegative(),
  fila: z.object({
    pendentes: z.number().int().nonnegative(),
    falhas: z.number().int().nonnegative(),
  }),
});
export type VisaoGeral = z.infer<typeof VisaoGeral>;

/**
 * Uma aba de painel como o module.php declara em 'admin' (N/AdminPanel.php:
 * 160-185): `perm` é uma chave ou uma lista ("qualquer uma"); escondida só
 * aparece quando é a aba atual.
 */
export const AbaPainel = z.object({
  chave: z.string().regex(/^[a-z0-9_-]{1,50}$/),
  rotulo: z.string(),
  icone: z.string(),
  perm: z.union([z.string(), z.array(z.string())]).nullable(),
  escondida: z.boolean().default(false),
});
export type AbaPainel = z.input<typeof AbaPainel>;

/** O painel de um módulo: rótulo e ícone próprios (ou os do módulo) e as abas. */
export const PainelModulo = z.object({
  slug: z.string(),
  rotulo: z.string(),
  icone: z.string(),
  abas: z.array(AbaPainel),
});
export type PainelModulo = z.infer<typeof PainelModulo>;

/** O que o /auth/me manda para o menu e os cartões (AD54): só as abas alcançáveis. */
export const PainelDaPessoa = z.object({
  slug: z.string(),
  rotulo: z.string(),
  icone: z.string(),
  abas: z.array(
    z.object({ chave: z.string(), rotulo: z.string(), icone: z.string(), escondida: z.boolean() }),
  ),
});
export type PainelDaPessoa = z.infer<typeof PainelDaPessoa>;

/**
 * Abas alcançáveis (AdminPanel::tabsFor, N/AdminPanel.php:160-185): o admin
 * global vê todas; os demais, as abas com ao menos uma das chaves que eles
 * têm no módulo. Aba sem `perm` vira lista vazia no PHP ((array) null) e só
 * o admin global a alcança.
 */
export function abasAlcancaveis<A extends AbaPainel>(
  abas: readonly A[],
  adminGlobal: boolean,
  tem: (chave: string) => boolean,
): A[] {
  if (adminGlobal) return [...abas];
  return abas.filter((a) => {
    if (a.perm === null || a.perm === undefined) return false;
    const chaves = Array.isArray(a.perm) ? a.perm : [a.perm];
    return chaves.some((c) => tem(c));
  });
}

/** Separador das abas no cartão do painel (C/admin.php:229). */
export const SEPARADOR_ABAS = ' · ';
