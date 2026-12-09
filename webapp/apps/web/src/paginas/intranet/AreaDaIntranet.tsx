/**
 * Porta das telas da Intranet dentro do shell — o que o index.php da raiz
 * faz antes de entregar a página ao módulo (R5): módulo desativado → 404
 * "Módulo não encontrado ou desativado."; sem nenhuma permissão no módulo →
 * 403 "Você não tem acesso a este módulo.". Cada tela confere depois a
 * permissão da própria ação (o core_require de cada página).
 *
 * A ordem é a do index.php (fid-07): desativado antes de sem acesso — o /me
 * traz os módulos desativados. O /me só lista módulos ativos e com
 * permissão; com permissão e fora da lista, o módulo também está desativado.
 */
import { Outlet, useOutletContext } from 'react-router';
import { MENSAGENS_INTRANET } from '@unificar/shared';
import { PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { podeNo, temAcessoAo, type Pode } from '../../permissoes';

export interface ContextoIntranet extends ContextoShell {
  pode: Pode<'intranet'>;
}

export function AreaDaIntranet() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  if (me.modulosDesativados.includes('intranet'))
    return <PaginaDeErro status={404} mensagem={MENSAGENS_INTRANET.moduloDesativado} />;
  if (!temAcessoAo(me, 'intranet'))
    return <PaginaDeErro status={403} mensagem={MENSAGENS_INTRANET.semAcessoAoModulo} />;
  if (!me.modulos.some((m) => m.slug === 'intranet'))
    return <PaginaDeErro status={404} mensagem={MENSAGENS_INTRANET.moduloDesativado} />;
  return <Outlet context={{ ...ctx, pode: podeNo(me, 'intranet') } satisfies ContextoIntranet} />;
}

export function useIntranet(): ContextoIntranet {
  return useOutletContext<ContextoIntranet>();
}

/** page= desconhecida (modules/intranet/index.php:27). */
export function PaginaDesconhecida() {
  return <PaginaDeErro status={404} mensagem={MENSAGENS_INTRANET.paginaNaoEncontrada} />;
}
