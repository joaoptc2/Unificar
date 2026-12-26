/**
 * As rotas da parte (d) do RH (docs/porte-rh-parte-d.md §3.2), num arquivo só
 * para tocar o main.tsx o mínimo (a parte c faz o mesmo em rotasParteC.tsx):
 * as telas entram dentro de /rh (AreaDoRh), num pedaço próprio do build —
 * o pacote principal está no teto de 2 MB do precache do service worker.
 * Os caminhos são os do menu da API (modulo.ts) e os do tradutor dos
 * endereços antigos (enderecosAntigosParteD.ts).
 */
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { useParams, type RouteObject } from 'react-router';
import { Carregando } from '../../componentes/Estados';

const carregar = () => import('./telasParteD');
type Telas = Awaited<ReturnType<typeof carregar>>;
function tela<K extends keyof Telas>(nome: K) {
  return lazy(() => carregar().then((m) => ({ default: m[nome] as ComponentType })));
}
const MinhaArea = tela('MinhaArea');
const Solicitacoes = tela('Solicitacoes');
const Brindes = tela('Brindes');
const FormularioBrinde = tela('FormularioBrinde');
const Painel = tela('Painel');

/** Outro id = outra tela, sem o estado da anterior. */
function PorId({ children }: { children: (id: string) => ReactNode }) {
  const { id } = useParams();
  return <>{children(id ?? 'novo')}</>;
}

function ComCarga({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Carregando />}>{children}</Suspense>;
}

const RH_D: RouteObject[] = [
  // Minha Área (RHD7–RHD21): a aba pelo #hash ou pelo ?aba=.
  { path: 'minha-area', element: <MinhaArea /> },
  // Solicitações ao RH (RHD22–RHD28).
  { path: 'solicitacoes', element: <Solicitacoes /> },
  // Brindes e resgates (RHD29–RHD37).
  { path: 'brindes', element: <Brindes /> },
  { path: 'brindes/novo', element: <FormularioBrinde key="novo" /> },
  { path: 'brindes/:id/editar', element: <PorId>{(id) => <FormularioBrinde key={id} />}</PorId> },
  // Dashboard (RHD38–RHD43).
  { path: 'painel', element: <Painel /> },
];

/** Dentro de /rh (AreaDoRh). */
export const ROTAS_RH_PARTE_D: RouteObject[] = RH_D.map((r) => ({
  ...r,
  element: <ComCarga>{r.element}</ComCarga>,
}));
