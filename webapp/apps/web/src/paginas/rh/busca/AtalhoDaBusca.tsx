/**
 * O atalho da busca global do RH (V/layout/footer.php e A/global-search.js;
 * docs/porte-rh-parte-d.md RHD44): Ctrl+K (Cmd+K no Mac) abre a janela em
 * qualquer tela do RH. Fica no pacote principal e é pequeno; a janela em si
 * carrega no pedaço da parte (d) na primeira vez que alguém a abre.
 *
 * Só para quem tem uma das chaves dos grupos (employees.view,
 * expirations.view, schedules.view): sem nenhuma, a rota responde 403
 * (XR322) e o atalho não faz nada.
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import type { Pode } from '../../../permissoes';
import { CHAVES_DA_BUSCA } from '../comumParteD';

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
