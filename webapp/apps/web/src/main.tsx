/**
 * Ponto de entrada do PWA. Bootstrap e Bootstrap Icons vêm do npm e são
 * empacotados pelo Vite (nada de CDN: a CSP só permite 'self').
 *
 * Rotas (docs/piloto-intranet.md, §3.5): o shell (topo + menu lateral)
 * envolve as telas comuns; o papel timbrado (visualizar, imprimir,
 * pré-visualizar layout) abre em tela cheia, sem o shell, como no PHP; a
 * cópia pública não tem sessão nenhuma.
 */
import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-icons/font/bootstrap-icons.min.css';
import './estilos/portal.css';
import './estilos/telas.css';
import './estilos/chat.css';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, useParams, useSearchParams } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { registerSW } from 'virtual:pwa-register';
import { BASE, definirAo401, definirAoOutraPessoa, ErroDaApi } from './api';
import { definirAoTrocarDePessoa } from './consultas';
import { AvisoDeVersao, avisarVersaoNova } from './componentes/AvisoDeVersao';
import { Carregando } from './componentes/Estados';
import { ErroDaTela } from './componentes/ErroDaTela';
import { Shell } from './componentes/Shell';
import { limparAvisosDeCanto } from './componentes/Sino';
import { recomecarNovidades } from './notificacoes';
import { Entrar } from './paginas/Entrar';
import { Inicio } from './paginas/Inicio';
import { Modulo } from './paginas/Modulo';
import { NaoEncontrada } from './paginas/NaoEncontrada';
import { Notificacoes as NotificacoesGerais } from './paginas/Notificacoes';
import { PreviaLayout } from './paginas/PreviaLayout';
import { TrocarSenha } from './paginas/TrocarSenha';
import { Auditoria } from './paginas/admin/Auditoria';
import { FormularioLayout } from './paginas/admin/FormularioLayout';
import { ListaLayouts } from './paginas/admin/ListaLayouts';
import { VisaoGeral } from './paginas/admin/VisaoGeral';
import { AreaDaIntranet, PaginaDesconhecida, useIntranet } from './paginas/intranet/AreaDaIntranet';
import { Documentos } from './paginas/intranet/Documentos';
import { Historico } from './paginas/intranet/Historico';
import { VerDocumento } from './paginas/intranet/VerDocumento';
import { CopiaPublica } from './paginas/publico/CopiaPublica';
import { PaginaDeErro, SEM_PERMISSAO } from './componentes/Estados';
import {
  AreaDosDocumentos,
  EntradaDosDocumentos,
  PaginaDesconhecidaDoModulo,
} from './paginas/documentos/comum';
import { ListaControlados, ListaNaoControlados } from './paginas/documentos/Listas';
import { Notificacoes } from './paginas/documentos/Notificacoes';
import { PapelDocumento } from './paginas/documentos/Papel';
import { Visualizacao } from './paginas/documentos/Visualizacao';
import { AbaCategorias } from './paginas/admin/documentos/Categorias';
import { PainelDocumentos, PrimeiraAba } from './paginas/admin/documentos/Painel';
import { AbaSetores } from './paginas/admin/documentos/Setores';
import { UsuariosDoSetor } from './paginas/admin/documentos/UsuariosDoSetor';
import { AreaDoChat, PaginaDesconhecidaDoChat } from './paginas/chat/comum';
import { TelaDoChat } from './paginas/chat/TelaDoChat';
import { AbrirDireta, ConfiguracoesCanal, ExplorarCanais, FormularioCanal } from './paginas/chat/Canais';
import { Busca } from './paginas/chat/Busca';
import { PainelChat, PrimeiraAbaChat } from './paginas/admin/chat/Painel';
import { AbaCategoriasChat, AbaEmojisChat, AbaMensagensChat } from './paginas/admin/chat/Abas';

// O editor (com o Quill) só carrega quando alguém abre um documento para editar.
const Editor = lazy(() => import('./paginas/intranet/Editor').then((m) => ({ default: m.Editor })));

// O formulário de Documentos (com o Quill) também só carrega quando é aberto.
const FormularioDocumento = lazy(() =>
  import('./paginas/documentos/Formulario').then((m) => ({ default: m.Formulario })),
);

function FormularioComChave() {
  // Outro documento ou outro tipo (controlado/não controlado) = outro formulário.
  const { id } = useParams();
  const [params] = useSearchParams();
  return (
    <Suspense fallback={<Carregando />}>
      <FormularioDocumento key={`${id ?? 'novo'}:${id ? '' : (params.get('tipo') ?? '')}`} />
    </Suspense>
  );
}

function EditorComChave() {
  // Outro documento = outra tela (o formulário recomeça do zero).
  const { id } = useParams();
  return (
    <Suspense fallback={<Carregando />}>
      <Editor key={id ?? 'novo'} />
    </Suspense>
  );
}

/** page=layouts da Intranet: exige intranet:layouts.view e leva à Administração (R59). */
function LayoutsDaIntranet() {
  const { pode } = useIntranet();
  if (!pode('layouts.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  return <Navigate to="/admin/layouts" replace />;
}

const roteador = createBrowserRouter(
  [
    {
      // web-20: erro ao montar uma tela (pedaço que não carrega, falha
      // inesperada) cai numa página em português, com "Recarregar".
      errorElement: <ErroDaTela />,
      children: [
        { path: '/entrar', element: <Entrar /> },
        { path: '/trocar-senha', element: <TrocarSenha /> },
        // Sem sessão e sem shell.
        { path: '/publico/intranet/documento', element: <CopiaPublica /> },
        // O papel em tela cheia (com sessão, sem shell).
        { path: '/intranet/documentos/:id/ver', element: <VerDocumento modo="ver" /> },
        { path: '/intranet/documentos/:id/imprimir', element: <VerDocumento modo="imprimir" /> },
        { path: '/intranet/layouts/:id/previa', element: <PreviaLayout origem="intranet" /> },
        { path: '/admin/layouts/:id/previa', element: <PreviaLayout origem="admin" /> },
        { path: '/documentos/:id/papel', element: <PapelDocumento /> },
        {
          path: '/',
          element: <Shell />,
          children: [
            {
              // Dentro do shell, o erro aparece no lugar do conteúdo: o topo e o menu ficam.
              errorElement: <ErroDaTela />,
              children: [
                { index: true, element: <Inicio /> },
                // Serviços do núcleo (docs/porte-nucleo.md, §3.2): a tela geral de
                // notificações, a Visão geral da Administração e a auditoria.
                { path: 'notificacoes', element: <NotificacoesGerais /> },
                { path: 'admin', element: <VisaoGeral /> },
                { path: 'admin/auditoria', element: <Auditoria /> },
                {
                  path: 'intranet',
                  element: <AreaDaIntranet />,
                  children: [
                    { index: true, element: <Navigate to="documentos" replace /> },
                    { path: 'documentos', element: <Documentos /> },
                    { path: 'editor', element: <EditorComChave /> },
                    { path: 'editor/:id', element: <EditorComChave /> },
                    { path: 'documentos/:id/historico', element: <Historico /> },
                    { path: 'layouts', element: <LayoutsDaIntranet /> },
                    { path: '*', element: <PaginaDesconhecida /> },
                  ],
                },
                {
                  // Documentos, parte 1 (docs/porte-documentos.md, §3.5); as telas da
                  // parte 2 entram aqui com o porte dela (etapa 2 da migração total).
                  path: 'documentos',
                  element: <AreaDosDocumentos />,
                  children: [
                    { index: true, element: <EntradaDosDocumentos /> },
                    { path: 'controlados', element: <ListaControlados /> },
                    { path: 'nao-controlados', element: <ListaNaoControlados /> },
                    { path: 'novo', element: <FormularioComChave /> },
                    { path: 'notificacoes', element: <Notificacoes /> },
                    { path: ':id', element: <Visualizacao /> },
                    { path: ':id/editar', element: <FormularioComChave /> },
                    { path: '*', element: <PaginaDesconhecidaDoModulo /> },
                  ],
                },
                {
                  path: 'admin/documentos',
                  element: <PainelDocumentos />,
                  children: [
                    { index: true, element: <PrimeiraAba /> },
                    { path: 'setores', element: <AbaSetores /> },
                    { path: 'setores/:id/usuarios', element: <UsuariosDoSetor /> },
                    { path: 'categorias', element: <AbaCategorias /> },
                    {
                      path: '*',
                      element: <PaginaDeErro status={404} mensagem="Aba de configuração desconhecida." />,
                    },
                  ],
                },
                {
                  // Comunicação (docs/porte-chat.md, §13): a tela do chat (o canal
                  // aberto pelo endereço, ou o primeiro da lista), os canais, a
                  // conversa direta e a busca.
                  path: 'chat',
                  element: <AreaDoChat />,
                  children: [
                    {
                      // A mesma tela para /chat e /chat/canal/:id: trocar de canal não a desmonta.
                      element: <TelaDoChat />,
                      children: [{ index: true }, { path: 'canal/:id' }],
                    },
                    { path: 'canais', element: <ExplorarCanais /> },
                    { path: 'canais/novo', element: <FormularioCanal key="novo" /> },
                    { path: 'canal/:id/editar', element: <FormularioCanal /> },
                    { path: 'canal/:id/configuracoes', element: <ConfiguracoesCanal /> },
                    { path: 'direta/:usuarioId', element: <AbrirDireta /> },
                    { path: 'busca', element: <Busca /> },
                    { path: '*', element: <PaginaDesconhecidaDoChat /> },
                  ],
                },
                {
                  path: 'admin/chat',
                  element: <PainelChat />,
                  children: [
                    { index: true, element: <PrimeiraAbaChat /> },
                    { path: 'categorias', element: <AbaCategoriasChat /> },
                    { path: 'emojis', element: <AbaEmojisChat /> },
                    { path: 'mensagens', element: <AbaMensagensChat /> },
                    {
                      path: '*',
                      element: <PaginaDeErro status={404} mensagem="Aba de configuração desconhecida." />,
                    },
                  ],
                },
                { path: 'admin/layouts', element: <ListaLayouts /> },
                { path: 'admin/layouts/novo', element: <FormularioLayout /> },
                { path: 'admin/layouts/:id', element: <FormularioLayout /> },
                { path: ':slug', element: <Modulo /> },
                { path: '*', element: <NaoEncontrada /> },
              ],
            },
          ],
        },
      ],
    },
  ],
  { basename: BASE },
);

const cliente = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      // Recusa da API (4xx: sem permissão, não existe) não melhora tentando de
      // novo; falha de rede ou do servidor, sim — duas vezes.
      retry: (falhas, erro) =>
        !(erro instanceof ErroDaApi && erro.status >= 400 && erro.status < 500) && falhas < 2,
    },
  },
});

// Um 401 de qualquer consulta ou gravação revalida o /me: a sessão acabou, e
// o shell mostra a faixa "Sua sessão terminou" sem desmontar a tela (web-06).
// Uma vez só: com o /me já em erro (a faixa já está na tela, e ele se repete
// sozinho a cada 15 s) ou já a caminho, outro 401 não pede o /me de novo —
// senão cada consulta da tela que recebe 401 vira um /me, e o /me que volta
// faz as consultas tentarem de novo (web1-01).
definirAo401(() => {
  const me = cliente.getQueryState(['me']);
  if (me?.status === 'error' || me?.fetchStatus === 'fetching') return;
  void cliente.invalidateQueries({ queryKey: ['me'] }, { cancelRefetch: false });
});
// web-15: a renovação do token achou outra pessoa na sessão — o /me de novo
// decide (com algo por salvar, a faixa; sem nada, a tela troca de pessoa).
definirAoOutraPessoa(() => void cliente.invalidateQueries({ queryKey: ['me'] }));
// Trocou de pessoa sem nada por salvar: as outras consultas eram da anterior.
definirAoTrocarDePessoa(() => {
  limparAvisosDeCanto();
  recomecarNovidades();
  void cliente.resetQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
});

// Service worker só no build de produção (em dev o Vite serve tudo). Modo
// "prompt": a versão nova espera a pessoa clicar em "Atualizar" (web-11).
if (import.meta.env.PROD) {
  const trocar = registerSW({
    immediate: true,
    onNeedRefresh: () => avisarVersaoNova(() => trocar(true)),
  });
}

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <QueryClientProvider client={cliente}>
      <RouterProvider router={roteador} />
      <AvisoDeVersao />
    </QueryClientProvider>
  </StrictMode>,
);
