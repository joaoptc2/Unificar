/**
 * O atalho da busca global do RH (V/layout/footer.php e A/global-search.js;
 * docs/porte-rh-parte-d.md RHD44): Ctrl+K (Cmd+K no Mac) abre a janela em
 * qualquer tela do RH. Fica no pacote principal e é pequeno; a janela em si
 * carrega no pedaço da parte (d) na primeira vez que alguém a abre.
 *
 * Só para quem tem uma das chaves dos grupos (employees.view,
 * expirations.view, schedules.view e, desde a junção com a parte (c),
 * recruitment.view e talent_pool.view): sem nenhuma, a rota responde 403
 * (XR322) e o atalho não faz nada.
 *
 * Este arquivo não importa o comumParteD.tsx: um módulo importado pelo pacote
 * principal fica inteiro nele, com tudo o que ele importa (os textos e os
 * contratos das telas da parte d), e o pacote está perto do teto do precache
 * (docs/porte-rh-parte-d.md §15.4).
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { RH } from '@unificar/shared';
import type { Pode } from '../../../permissoes';

/** As chaves que liberam a busca global (C/SearchController.php; DR309, XR322). */
export const CHAVES_DA_BUSCA = [
  ...RH.GRUPOS_BUSCA_RH.filter((g) => g.parte === 'd').flatMap((g) => g.perms),
  // parte (c): início — o grupo "Candidatos" da busca (docs/porte-rh-parte-d.md §12.2).
  ...RH.GRUPOS_BUSCA_RH.filter((g) => g.parte === 'c').flatMap((g) => g.perms),
  // parte (c): fim
];

const JanelaDeBusca = lazy(() => import('./JanelaDeBusca').then((m) => ({ default: m.JanelaDeBusca })));

const EVENTO = 'rh:busca';

/** Abre a busca global (o botão "Buscar" do Dashboard, para quem não tem teclado; XR325). */
export function abrirBuscaRh(): void {
  window.dispatchEvent(new Event(EVENTO));
}

export function AtalhoDaBuscaRh({ pode }: { pode: Pode<'rh'> }) {
  const [aberta, setAberta] = useState(false);
  const permitido = CHAVES_DA_BUSCA.some((c) => pode(c));
  useEffect(() => {
    if (!permitido) return;
    const tecla = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAberta(true);
      }
    };
    const abrir = () => setAberta(true);
    document.addEventListener('keydown', tecla);
    window.addEventListener(EVENTO, abrir);
    return () => {
      document.removeEventListener('keydown', tecla);
      window.removeEventListener(EVENTO, abrir);
    };
  }, [permitido]);
  if (!permitido || !aberta) return null;
  return (
    <Suspense fallback={null}>
      <JanelaDeBusca fechar={() => setAberta(false)} />
    </Suspense>
  );
}
