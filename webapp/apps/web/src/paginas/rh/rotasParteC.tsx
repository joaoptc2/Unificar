/**
 * As rotas da parte (c) do RH (docs/porte-rh-parte-c.md §3.2 e §15), num
 * arquivo só para tocar o main.tsx o mínimo (a parte b trabalha nele em
 * paralelo): as telas dentro da área do RH, as de fora do shell (o canal de
 * denúncias, as páginas públicas do recrutamento e o cartaz A4) e a aba da
 * Administração. Os caminhos são os do menu da API (modulo.ts) e os do
 * tradutor dos endereços antigos (enderecosAntigosParteC.ts).
 */
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { useParams, type RouteObject } from 'react-router';
import { Carregando } from '../../componentes/Estados';
import { AbrirDenuncia, AcompanharDenuncia } from './canal/Canal';

// As telas da parte (c) num pedaço próprio do build, baixado quando alguém
// abre uma delas (o pacote principal passava do teto de 2 MB do precache do
// service worker). As duas telas de quem denuncia ficam fora (XR208).
const carregar = () => import('./telasParteC');
type Telas = Awaited<ReturnType<typeof carregar>>;
function tela<K extends keyof Telas>(nome: K) {
  return lazy(() => carregar().then((m) => ({ default: m[nome] as ComponentType })));
}
const AbaAniversariantes = tela('AbaAniversariantes');
const AcompanharCandidatura = tela('AcompanharCandidatura');
const CandidaturaPublica = tela('CandidaturaPublica');
const PoliticaDePrivacidade = tela('PoliticaDePrivacidade');
const VagasPublicas = tela('VagasPublicas');
const Aniversariantes = tela('Aniversariantes');
const CartazDeAniversariantes = tela('CartazDeAniversariantes');
const ApuracaoDenuncia = tela('ApuracaoDenuncia');
const ListaDenuncias = tela('ListaDenuncias');
const Comunicados = tela('Comunicados');
const LerComunicado = tela('LerComunicado');
const LerComunicadoNoPortal = tela('LerComunicadoNoPortal');
const AtribuirChecklist = tela('AtribuirChecklist');
const ModeloOnboarding = tela('ModeloOnboarding');
const NovoModeloOnboarding = tela('NovoModeloOnboarding');
const PainelOnboarding = tela('PainelOnboarding');
const ProgressoOnboarding = tela('ProgressoOnboarding');
const FormularioPesquisa = tela('FormularioPesquisa');
const Pesquisas = tela('Pesquisas');
const ResponderPesquisa = tela('ResponderPesquisa');
const ResultadosDaPesquisa = tela('ResultadosDaPesquisa');
const BancoDeTalentos = tela('BancoDeTalentos');
const FichaDoBanco = tela('FichaDoBanco');
const FormularioVaga = tela('FormularioVaga');
const ProcessoSeletivo = tela('ProcessoSeletivo');
const Vagas = tela('Vagas');

// O formulário do comunicado (com o Quill do editor) só carrega quando alguém o abre.
const FormularioComunicado = lazy(() =>
  import('./comunicados/FormularioComunicado').then((m) => ({ default: m.FormularioComunicado })),
);

/** Outro id = outra tela, sem o estado da anterior. */
function PorId({ children }: { children: (id: string) => ReactNode }) {
  const { id } = useParams();
  return <>{children(id ?? 'novo')}</>;
}

function ComCarga({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Carregando />}>{children}</Suspense>;
}

const RH_C: RouteObject[] = [
  // Canal de denúncias — a comissão (RHC13–RHC18).
  { path: 'denuncias', element: <ListaDenuncias /> },
  { path: 'denuncias/:id', element: <PorId>{(id) => <ApuracaoDenuncia key={id} />}</PorId> },
  // Comunicados (RHC26–RHC36).
  { path: 'comunicados', element: <Comunicados /> },
  {
    path: 'comunicados/novo',
    element: <FormularioComunicado key="novo" />,
  },
  { path: 'comunicados/:id', element: <PorId>{(id) => <LerComunicado key={id} />}</PorId> },
  {
    path: 'comunicados/:id/editar',
    element: <PorId>{(id) => <FormularioComunicado key={id} />}</PorId>,
  },
  { path: 'comunicados/:id/ler', element: <PorId>{(id) => <LerComunicadoNoPortal key={id} />}</PorId> },
  // Pesquisas (RHC39–RHC51).
  { path: 'pesquisas', element: <Pesquisas /> },
  { path: 'pesquisas/nova', element: <FormularioPesquisa key="nova" /> },
  { path: 'pesquisas/:id', element: <PorId>{(id) => <ResultadosDaPesquisa key={id} />}</PorId> },
  { path: 'pesquisas/:id/editar', element: <PorId>{(id) => <FormularioPesquisa key={id} />}</PorId> },
  { path: 'pesquisas/:id/responder', element: <PorId>{(id) => <ResponderPesquisa key={id} />}</PorId> },
  // Processos seletivos e banco de talentos (RHC53–RHC59, RHC66–RHC69).
  { path: 'recrutamento', element: <Vagas /> },
  { path: 'recrutamento/nova', element: <FormularioVaga key="nova" /> },
  { path: 'recrutamento/:id', element: <PorId>{(id) => <ProcessoSeletivo key={id} />}</PorId> },
  { path: 'recrutamento/:id/editar', element: <PorId>{(id) => <FormularioVaga key={id} />}</PorId> },
  { path: 'banco-de-talentos', element: <BancoDeTalentos /> },
  { path: 'banco-de-talentos/:id', element: <PorId>{(id) => <FichaDoBanco key={id} />}</PorId> },
  // Onboarding e offboarding (RHC71–RHC77).
  { path: 'onboarding', element: <PainelOnboarding /> },
  { path: 'onboarding/modelos/novo', element: <NovoModeloOnboarding /> },
  { path: 'onboarding/modelos/:id', element: <PorId>{(id) => <ModeloOnboarding key={id} />}</PorId> },
  { path: 'onboarding/atribuir', element: <AtribuirChecklist /> },
  {
    path: 'onboarding/funcionarios/:id',
    element: <PorId>{(id) => <ProgressoOnboarding key={id} />}</PorId>,
  },
  // Aniversariantes (RHC78).
  { path: 'aniversariantes', element: <Aniversariantes /> },
];

const FORA_C: RouteObject[] = [
  { path: '/canal/denuncia', element: <AbrirDenuncia /> },
  { path: '/canal/acompanhar', element: <AcompanharDenuncia /> },
  { path: '/publico/rh/vagas', element: <VagasPublicas /> },
  { path: '/publico/rh/vagas/acompanhar', element: <AcompanharCandidatura /> },
  { path: '/publico/rh/vagas/:id', element: <PorId>{(id) => <CandidaturaPublica key={id} />}</PorId> },
  { path: '/publico/rh/privacidade', element: <PoliticaDePrivacidade /> },
  { path: '/rh/aniversariantes/cartaz', element: <CartazDeAniversariantes /> },
];

const ADMIN_C: RouteObject[] = [{ path: 'aniversariantes', element: <AbaAniversariantes /> }];

/** Cada tela dentro do seu Suspense (o pedaço das telas baixa na primeira que abrir). */
const comCarga = (rotas: RouteObject[]): RouteObject[] =>
  rotas.map((r) => ({ ...r, element: <ComCarga>{r.element}</ComCarga> }));

/** Dentro de /rh (AreaDoRh). */
export const ROTAS_RH_PARTE_C = comCarga(RH_C);
/** Fora do shell: o canal (com sessão), as páginas públicas (sem sessão) e o cartaz A4 em tela cheia. */
export const ROTAS_FORA_DO_SHELL_PARTE_C = comCarga(FORA_C);
/** Dentro de /admin/rh (PainelRh): a aba "Aniversariantes (A4)" (RHC80). */
export const ROTAS_ADMIN_RH_PARTE_C = comCarga(ADMIN_C);
