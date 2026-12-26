/**
 * As rotas do Meu espaço e da Administração › Assistente (IA)
 * (docs/porte-meu-espaco.md §3.2), num arquivo só para tocar o main.tsx o
 * mínimo (a parte d do RH trabalha nele em paralelo). As telas ficam em
 * pedaços carregados sob demanda (DMS12): `telas.ts` (o Meu espaço) e a da
 * administração, à parte. Os caminhos são os do menu da API
 * (Meu.ITENS_MENU_MEU) e os do tradutor dos endereços antigos.
 */
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { useParams, type RouteObject } from 'react-router';
import { Carregando } from '../../componentes/Estados';

const carregar = () => import('./telas');
type Telas = Awaited<ReturnType<typeof carregar>>;
function tela<K extends keyof Telas>(nome: K) {
  return lazy(() => carregar().then((m) => ({ default: m[nome] as ComponentType })));
}
// A porta do módulo (permissão, desligado) vem no mesmo pedaço das telas.
const AreaDoMeu = tela('AreaDoMeu');
const Hoje = tela('Hoje');
const Agenda = tela('Agenda');
const Notas = tela('Notas');
const Tarefas = tela('Tarefas');
const Solicitacoes = tela('Solicitacoes');
const Formularios = tela('Formularios');
const ResponderFormulario = tela('ResponderFormulario');
const Email = tela('Email');
const Assistente = tela('Assistente');
const PaginaDesconhecidaDoMeu = tela('PaginaDesconhecidaDoMeu');

const AdminAssistente = lazy(() =>
  import('../admin/assistente/Assistente').then((m) => ({ default: m.AdminAssistente })),
);

function ComCarga({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Carregando />}>{children}</Suspense>;
}

/** Outro formulário = outra tela, sem o que foi digitado no anterior. */
function PorId({ children }: { children: (id: string) => ReactNode }) {
  const { id } = useParams();
  return <>{children(id ?? '')}</>;
}

/** /meu: Hoje, agenda, tarefas, notas, solicitações, formulários, e-mail e Assistente. */
export const ROTA_MEU: RouteObject = {
  path: 'meu',
  element: (
    <ComCarga>
      <AreaDoMeu />
    </ComCarga>
  ),
  children: [
    { index: true, element: <Hoje /> },
    { path: 'agenda', element: <Agenda /> },
    { path: 'tarefas', element: <Tarefas /> },
    { path: 'notas', element: <Notas /> },
    { path: 'solicitacoes', element: <Solicitacoes /> },
    { path: 'formularios', element: <Formularios /> },
    {
      path: 'formularios/:id/responder',
      element: <PorId>{(id) => <ResponderFormulario key={id} />}</PorId>,
    },
    { path: 'email', element: <Email /> },
    { path: 'assistente', element: <Assistente /> },
    { path: '*', element: <PaginaDesconhecidaDoMeu /> },
  ].map((r) => ({ ...r, element: <ComCarga>{r.element}</ComCarga> })),
};

/** Administração › Assistente (IA), dentro da AreaDoAdmin (só o admin global). */
export const ROTA_ADMIN_ASSISTENTE: RouteObject = {
  path: 'assistente',
  element: (
    <ComCarga>
      <AdminAssistente />
    </ComCarga>
  ),
};
