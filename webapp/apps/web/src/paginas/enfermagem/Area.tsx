/**
 * Porta das telas da Busca Fonada da CCIH dentro do shell
 * (docs/porte-enfermagem.md §3.2) — o que o index.php da raiz faz antes de
 * entregar a página ao módulo (EF1): módulo desativado → 404, sem nenhuma
 * chave ccih.* → 403. Cada tela confere depois a permissão da própria ação
 * (o core_require de cada página do PHP, EF5).
 *
 * As telas do módulo carregam num pedaço próprio do JavaScript (só quem abre
 * a Enfermagem baixa). Ao sair do módulo, as consultas dele (nomes,
 * celulares, respostas) saem da memória da tela e a busca guardada também
 * (PE4, XE6): o que fica é só o que o servidor mandar de novo.
 */
import { Suspense, useEffect } from 'react';
import { Outlet, useOutletContext } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Enfermagem } from '@unificar/shared';
import { Carregando, PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { podeNo, temAcessoAo, type Pode } from '../../permissoes';
import { esquecerFiltrosDeTexto } from './filtros';

/** Raiz das chaves das consultas do módulo (TanStack Query). */
export const CHAVE_ENFERMAGEM = ['enfermagem'] as const;

export interface ContextoEnfermagem extends ContextoShell {
  pode: Pode<'enfermagem'>;
}

const M = Enfermagem.MENSAGENS_ENFERMAGEM;

export function AreaDaEnfermagem() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  const cliente = useQueryClient();

  useEffect(
    () => () => {
      esquecerFiltrosDeTexto();
      cliente.removeQueries({ queryKey: CHAVE_ENFERMAGEM });
    },
    [cliente],
  );

  if (me.modulosDesativados.includes('enfermagem'))
    return <PaginaDeErro status={404} mensagem={M.moduloDesativado} />;
  if (!temAcessoAo(me, 'enfermagem')) return <PaginaDeErro status={403} mensagem={M.semAcessoAoModulo} />;
  if (!me.modulos.some((m) => m.slug === 'enfermagem'))
    return <PaginaDeErro status={404} mensagem={M.moduloDesativado} />;
  return (
    <div className="enf-modulo">
      <Suspense fallback={<Carregando />}>
        <Outlet context={{ ...ctx, pode: podeNo(me, 'enfermagem') } satisfies ContextoEnfermagem} />
      </Suspense>
    </div>
  );
}
