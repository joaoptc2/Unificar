/**
 * Permissões do /api/auth/me na tela. Servem SÓ para esconder botões e
 * itens; quem decide é o servidor, rota a rota (uma ação escondida que
 * alguém chame à mão volta 403).
 */
import { CATALOGO, SLUGS, type ChavesDe, type MeResposta, type Slug } from '@unificar/shared';

export type Pode<S extends Slug> = (chave: ChavesDe<S>) => boolean;

export function podeNo<S extends Slug>(me: MeResposta, slug: S): Pode<S> {
  const chaves = new Set(me.permissoes[slug] ?? []);
  return (chave) => chaves.has(chave);
}

/** Tem alguma permissão no módulo (o "ao menos uma" do index.php:71-75). */
export function temAcessoAo(me: MeResposta, slug: Slug): boolean {
  return (me.permissoes[slug] ?? []).length > 0;
}

/**
 * AdminPanel::canManageLayouts: layouts.<ação> em QUALQUER módulo que
 * declare o recurso (hoje Intranet e Documentos). O admin global tem todas
 * as chaves no /me, então entra pela mesma conta.
 */
export function podeLayouts(me: MeResposta, acao: 'view' | 'create' | 'edit' | 'delete'): boolean {
  return SLUGS.some(
    (s) => 'layouts' in CATALOGO[s].permissoes && (me.permissoes[s] ?? []).includes(`layouts.${acao}`),
  );
}
