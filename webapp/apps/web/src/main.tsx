/**
 * Ponto de entrada do PWA. Bootstrap e Bootstrap Icons vêm do npm e são
 * empacotados pelo Vite (nada de CDN: a CSP só permite 'self').
 *
 * Rotas (docs/piloto-intranet.md, §3.5): o shell (topo + menu lateral)
 * envolve as telas comuns; o papel timbrado (visualizar, imprimir,
 * pré-visualizar layout) abre em tela cheia, sem o shell, como no PHP; a
 * cópia pública não tem sessão nenhuma.
 */
// Antes de tudo: o Zod sem o teste de eval que a CSP recusa (web2-06).
import './zodSemEval';
import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-icons/font/bootstrap-icons.min.css';
import './estilos/portal.css';
import './estilos/telas.css';
import './estilos/chat.css';
import { lazy, StrictMode, Suspense, type ReactElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, Outlet, useParams, useSearchParams } from 'react-router';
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
import { esquecerFiltrosDeTexto } from './paginas/enfermagem/filtros';
import { Entrar } from './paginas/Entrar';
import { Inicio } from './paginas/Inicio';
import { Modulo } from './paginas/Modulo';
import { NaoEncontrada } from './paginas/NaoEncontrada';
import { Notificacoes as NotificacoesGerais } from './paginas/Notificacoes';
import { PreviaLayout } from './paginas/PreviaLayout';
import { TrocarSenha } from './paginas/TrocarSenha';
import { Perfil } from './paginas/conta/Perfil';
import { EsqueciSenha, RedefinirSenha } from './paginas/conta/Recuperacao';
import { AvisoDeEnderecoAntigo, EnderecoMudou, PortalAtualizado } from './paginas/publico/EnderecosAntigos';
import { Seguranca } from './paginas/conta/Seguranca';
import { AreaDoAdmin } from './paginas/admin/comum';
import { Configuracoes } from './paginas/admin/Configuracoes';
import { FichaPermissoes } from './paginas/admin/FichaPermissoes';
import { FormularioGrupo, ListaGrupos } from './paginas/admin/Grupos';
import { Modulos } from './paginas/admin/Modulos';
import { Atualizacoes, Backup, Checkup } from './paginas/admin/Sistema';
import { FormularioUsuario, ListaUsuarios } from './paginas/admin/Usuarios';
import { rotasDoEmail } from './paginas/admin/email/rotas';
import { Auditoria } from './paginas/admin/Auditoria';
import { AmostraDaAparencia, AmostraDeTema } from './paginas/admin/aparencia/Amostra';
import { TelaDeAparencia } from './paginas/admin/aparencia/Aparencia';
import { Galeria } from './paginas/admin/aparencia/Galeria';
import { FormularioLayout } from './paginas/admin/FormularioLayout';
import { ListaLayouts } from './paginas/admin/ListaLayouts';
import { VisaoGeral } from './paginas/admin/VisaoGeral';
import { AreaDaIntranet, PaginaDesconhecida, useIntranet } from './paginas/intranet/AreaDaIntranet';
import { Documentos } from './paginas/intranet/Documentos';
import { Historico } from './paginas/intranet/Historico';
import { VerDocumento } from './paginas/intranet/VerDocumento';
import { CopiaPublica } from './paginas/publico/CopiaPublica';
import { PaginaDeErro, SEM_PERMISSAO } from './componentes/Estados';
import { AreaDosDocumentos, PaginaDesconhecidaDoModulo } from './paginas/documentos/comum';
import { Importacao } from './paginas/documentos/Importacao';
import { Indicador } from './paginas/documentos/Indicador';
import { IndicadorFormulario } from './paginas/documentos/IndicadorFormulario';
import { Indicadores } from './paginas/documentos/Indicadores';
import { Lancamento } from './paginas/documentos/Lancamento';
import { Modelos } from './paginas/documentos/Modelos';
import { EntradaDosDocumentos } from './paginas/documentos/Painel';
import { PlanosDeAcao } from './paginas/documentos/PlanosDeAcao';
import { ListaControlados, ListaNaoControlados } from './paginas/documentos/Listas';
import { Notificacoes } from './paginas/documentos/Notificacoes';
import { PapelDocumento } from './paginas/documentos/Papel';
import { Visualizacao } from './paginas/documentos/Visualizacao';
import { AbaCategorias } from './paginas/admin/documentos/Categorias';
import { PainelDocumentos, PrimeiraAba } from './paginas/admin/documentos/Painel';
import { AbaSetores } from './paginas/admin/documentos/Setores';
import { UsuariosDoSetor } from './paginas/admin/documentos/UsuariosDoSetor';
import {
  AbaCategoriasManutencao,
  AbaDesconhecidaManutencao,
  AbaSetoresManutencao,
  PainelManutencao,
  PrimeiraAbaManutencao,
} from './paginas/admin/manutencao/Configuracao';
import {
  AreaDaManutencao,
  EntradaDaManutencao,
  PaginaDesconhecidaDaManutencao,
} from './paginas/manutencao/comum';
import { Anvisa } from './paginas/manutencao/Anvisa';
import {
  AbaAcessos,
  AbaCargos,
  AbaDepartamentos,
  AbaDesconhecidaRh,
  AbaReenvio,
  FormularioCargo,
  FormularioDepartamento,
  PainelRh,
  PrimeiraAbaRh,
} from './paginas/admin/rh/Configuracao';
import { AbaVacinasDoCatalogo } from './paginas/admin/rh/CatalogoVacinas';
// Vencimentos, Agenda, Férias e Escalas (parte b) num pedaço sob demanda
// (junção da etapa 6c: o pacote principal passava dos 2 MiB do precache).
import {
  Agenda,
  EscalaMensal,
  Escalas,
  Ferias,
  FormularioCompromisso,
  FormularioFerias,
  FormularioVencimento,
  ImpressaoEscalaMensal,
  Vencimentos,
} from './paginas/rh/parteBSobDemanda';
import { PainelVacinas, SolicitacoesVacina } from './paginas/rh/Vacinas';
import { AreaDoRh, EntradaDoRh, PaginaDesconhecidaDoRh } from './paginas/rh/comum';
// parte (d): início
import { ROTAS_RH_PARTE_D } from './paginas/rh/rotasParteD';
// parte (d): fim
import { NovoAtestado, NovoDocumento } from './paginas/rh/Envios';
import { Ficha } from './paginas/rh/Ficha';
import { FormularioFuncionario } from './paginas/rh/FormularioFuncionario';
import { Funcionarios } from './paginas/rh/Funcionarios';
import { ImpressaoFicha } from './paginas/rh/Impressao';
import { Treinamentos } from './paginas/rh/Treinamentos';
// parte (c): início
import {
  ROTAS_ADMIN_RH_PARTE_C,
  ROTAS_FORA_DO_SHELL_PARTE_C,
  ROTAS_RH_PARTE_C,
} from './paginas/rh/rotasParteC';
// parte (c): fim
// Meu espaço e Assistente (etapa 8): início
import { ROTA_ADMIN_ASSISTENTE, ROTA_MEU } from './paginas/meu/rotas';
// Meu espaço e Assistente (etapa 8): fim
import { BuscaManutencao } from './paginas/manutencao/Busca';
import { Calendario } from './paginas/manutencao/Calendario';
import { Calibracao, ExecutarCalibracao } from './paginas/manutencao/Calibracao';
import { Estoque } from './paginas/manutencao/Estoque';
import { ExecutarInspecao, Inspecoes, RotasInspecao } from './paginas/manutencao/Inspecoes';
import { Indicadores as IndicadoresManutencao } from './paginas/manutencao/Indicadores';
import { ChecklistsLimpeza, Limpeza, RegistrarLimpeza } from './paginas/manutencao/Limpeza';
import { MapaDeCalor } from './paginas/manutencao/MapaDeCalor';
import { Painel } from './paginas/manutencao/Painel';
import { Peca } from './paginas/manutencao/Peca';
import { Preventivas } from './paginas/manutencao/Preventivas';
import { Tecnicos } from './paginas/manutencao/Tecnicos';
import { BuscaPorCodigo } from './paginas/manutencao/BuscaPorCodigo';
import { EditarEquipamento } from './paginas/manutencao/EditarEquipamento';
import { Equipamentos } from './paginas/manutencao/Equipamentos';
import { HistoricoEquipamento } from './paginas/manutencao/HistoricoEquipamento';
import { ListaOs } from './paginas/manutencao/ListaOs';
import { LocaisQr } from './paginas/manutencao/LocaisQr';
import { NotificacoesManutencao } from './paginas/manutencao/Notificacoes';
import { PaginaDoServidor } from './paginas/manutencao/PaginaDoServidor';
import { TelaOs } from './paginas/manutencao/TelaOs';
import { LocalPublico, OsAnonimaPublica, RastreamentoPublico } from './paginas/publico/Manutencao';
import { AreaDoPlanejamento, PaginaDesconhecidaDoPlanejamento } from './paginas/planejamento/comum';
import { FormularioPlano } from './paginas/planejamento/FormularioPlano';
import { FormularioQuadro } from './paginas/planejamento/FormularioQuadro';
import { ListaPlanos } from './paginas/planejamento/ListaPlanos';
import { ListaQuadros } from './paginas/planejamento/ListaQuadros';
import { PaginaPlano } from './paginas/planejamento/PaginaPlano';
import { Painel as PainelPlanejamento } from './paginas/planejamento/Painel';
import { PapelPlano } from './paginas/planejamento/PapelPlano';
import { TelaQuadro } from './paginas/planejamento/TelaQuadro';
import { ListaDiagramas } from './paginas/planejamento/ListaDiagramas';
import { NovoDiagrama } from './paginas/planejamento/NovoDiagrama';
import { VerDiagrama } from './paginas/planejamento/VerDiagrama';
import { VersoesDiagrama } from './paginas/planejamento/VersoesDiagrama';
import { ImprimirDiagrama } from './paginas/planejamento/ImprimirDiagrama';
import { ListaModelos } from './paginas/planejamento/ListaModelos';
import { FormularioModelo } from './paginas/planejamento/FormularioModelo';
import { AreaDaEnfermagem } from './paginas/enfermagem/Area';
import { AreaDoChat, PaginaDesconhecidaDoChat } from './paginas/chat/comum';
import { TelaDoChat } from './paginas/chat/TelaDoChat';
import { AbrirDireta, ConfiguracoesCanal, ExplorarCanais, FormularioCanal } from './paginas/chat/Canais';
import { Busca } from './paginas/chat/Busca';
import { PainelChat, PrimeiraAbaChat } from './paginas/admin/chat/Painel';
import { AbaCategoriasChat, AbaEmojisChat, AbaMensagensChat } from './paginas/admin/chat/Abas';

// O editor (com o Quill) só carrega quando alguém abre um documento para editar.
const Editor = lazy(() => import('./paginas/intranet/Editor').then((m) => ({ default: m.Editor })));

// O editor de diagramas do Planejamento só carrega quando alguém abre um diagrama para editar.
const EditorDiagrama = lazy(() =>
  import('./paginas/planejamento/EditorDiagrama').then((m) => ({ default: m.EditorDiagrama })),
);

function EditorDiagramaComChave() {
  // Outro diagrama = outro editor (o desenho e o desfazer recomeçam do zero).
  const { id } = useParams();
  return (
    <Suspense fallback={<Carregando />}>
      <EditorDiagrama key={id} />
    </Suspense>
  );
}

/** Outro plano/quadro/modelo (ou novo) = outro formulário, sem o estado do anterior. */
function ComChave({ children }: { children: (chave: string) => ReactNode }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  return <>{children(`${id ?? 'novo'}:${params.get('modelo') ?? ''}:${params.get('plano') ?? ''}`)}</>;
}

// O formulário de Documentos (com o Quill) também só carrega quando é aberto.
const FormularioDocumento = lazy(() =>
  import('./paginas/documentos/Formulario').then((m) => ({ default: m.Formulario })),
);

// Busca Fonada da CCIH (docs/porte-enfermagem.md §3.2): as telas num pedaço
// próprio, carregado quando alguém abre o módulo (o Suspense está na
// AreaDaEnfermagem). Falha ao baixar o pedaço cai no ErroDaTela (web-20).
const carregarEnfermagem = () => import('./paginas/enfermagem');
const EnfPainel = lazy(() => carregarEnfermagem().then((m) => ({ default: m.Painel })));
const EnfPacientes = lazy(() => carregarEnfermagem().then((m) => ({ default: m.Pacientes })));
const EnfFicha = lazy(() => carregarEnfermagem().then((m) => ({ default: m.Ficha })));
const EnfFormulario = lazy(() => carregarEnfermagem().then((m) => ({ default: m.FormularioCirurgia })));
const EnfRelatorio = lazy(() => carregarEnfermagem().then((m) => ({ default: m.Relatorio })));
const EnfRoteiro = lazy(() => carregarEnfermagem().then((m) => ({ default: m.Roteiro })));
const EnfImportar = lazy(() => carregarEnfermagem().then((m) => ({ default: m.Importar })));
const EnfListas = lazy(() => carregarEnfermagem().then((m) => ({ default: m.Listas })));
const EnfDesconhecida = lazy(() =>
  carregarEnfermagem().then((m) => ({ default: m.PaginaDesconhecidaDaEnfermagem })),
);

function FormularioDaCirurgiaComChave() {
  // Outra cirurgia (ou o cadastro) = outro formulário, do zero.
  const { id } = useParams();
  return <EnfFormulario key={id ?? 'nova'} />;
}

function FichaComChave() {
  const { id } = useParams();
  return <EnfFicha key={id} />;
}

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

function IndicadorFormularioComChave() {
  // Outro indicador ou outro modelo = outro formulário (o que foi digitado não passa de um a outro).
  const { id } = useParams();
  const [params] = useSearchParams();
  return <IndicadorFormulario key={`${id ?? 'novo'}:${id ? '' : (params.get('modelo') ?? '')}`} />;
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

/** Outro equipamento ou outra OS = outra tela (o estado da anterior não passa para ela). */
function ComChaveDoId({ children }: { children: (id: string) => ReactElement }) {
  const { id } = useParams();
  return children(id ?? '');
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
      // Etapa 11 (virada.md V26): o aviso do endereço antigo sem tela
      // equivalente vale em qualquer tela, dentro e fora do shell.
      element: (
        <>
          <AvisoDeEnderecoAntigo />
          <Outlet />
        </>
      ),
      children: [
        { path: '/entrar', element: <Entrar /> },
        // Os endereços antigos sem tela e o POST de um formulário antigo (virada.md V26).
        { path: '/endereco-mudou', element: <EnderecoMudou /> },
        { path: '/portal-atualizado', element: <PortalAtualizado /> },
        { path: '/trocar-senha', element: <TrocarSenha /> },
        // Recuperação de senha, fora do shell (docs/porte-administracao.md AD1–AD7).
        { path: '/esqueci-senha', element: <EsqueciSenha /> },
        { path: '/redefinir-senha', element: <RedefinirSenha /> },
        // Sem sessão e sem shell.
        { path: '/publico/intranet/documento', element: <CopiaPublica /> },
        // Páginas públicas da Manutenção (docs/porte-manutencao.md MA78–MA84): sem sessão.
        { path: '/publico/manutencao/local', element: <LocalPublico /> },
        { path: '/publico/manutencao/os', element: <OsAnonimaPublica /> },
        { path: '/publico/manutencao/rastrear', element: <RastreamentoPublico /> },
        // parte (c): início — RH: canal de denúncias, recrutamento público e cartaz A4 (docs/porte-rh-parte-c.md §15).
        ...ROTAS_FORA_DO_SHELL_PARTE_C,
        // parte (c): fim
        // O papel em tela cheia (com sessão, sem shell).
        { path: '/intranet/documentos/:id/ver', element: <VerDocumento modo="ver" /> },
        { path: '/intranet/documentos/:id/imprimir', element: <VerDocumento modo="imprimir" /> },
        { path: '/intranet/layouts/:id/previa', element: <PreviaLayout origem="intranet" /> },
        { path: '/admin/layouts/:id/previa', element: <PreviaLayout origem="admin" /> },
        { path: '/documentos/:id/papel', element: <PapelDocumento /> },
        // Planejamento: o papel do plano e a impressão do diagrama, em tela cheia.
        { path: '/planejamento/planos/:id/papel', element: <PapelPlano /> },
        { path: '/planejamento/diagramas/:id/imprimir', element: <ImprimirDiagrama /> },
        // RH: a impressão da ficha, em tela cheia (print.php, RHA30).
        {
          path: '/rh/funcionarios/:id/impressao',
          element: <ComChaveDoId>{(id) => <ImpressaoFicha key={id} />}</ComChaveDoId>,
        },
        // RH, parte (b): a escala mensal para imprimir (monthly_print.php, RHB49).
        { path: '/rh/escalas/mensal/imprimir', element: <ImpressaoEscalaMensal /> },
        // A amostra da Aparência (no <iframe> da tela e a prévia de um tema em
        // outra aba): fora do shell, como a página de amostra do PHP.
        { path: '/admin/aparencia/amostra', element: <AmostraDaAparencia /> },
        { path: '/admin/aparencia/temas/:id/amostra', element: <AmostraDeTema /> },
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
                // Administração › Aparência e a galeria de superfícies (docs/porte-aparencia.md §3.2).
                { path: 'admin/aparencia', element: <TelaDeAparencia /> },
                { path: 'admin/aparencia/galeria', element: <Galeria /> },
                // Conta (docs/porte-administracao.md AD8–AD20).
                { path: 'perfil', element: <Perfil /> },
                { path: 'perfil/seguranca', element: <Seguranca /> },
                // Administração do núcleo, só do admin global (AD26–AD112).
                {
                  path: 'admin',
                  element: <AreaDoAdmin />,
                  children: [
                    { path: 'auditoria', element: <Auditoria /> },
                    { path: 'usuarios', element: <ListaUsuarios /> },
                    { path: 'usuarios/novo', element: <FormularioUsuario key="novo" /> },
                    { path: 'usuarios/:id', element: <FormularioUsuario /> },
                    { path: 'usuarios/:id/permissoes', element: <FichaPermissoes /> },
                    { path: 'grupos', element: <ListaGrupos /> },
                    { path: 'grupos/novo', element: <FormularioGrupo key="novo" /> },
                    { path: 'grupos/:id', element: <FormularioGrupo /> },
                    { path: 'modulos', element: <Modulos /> },
                    { path: 'configuracoes', element: <Configuracoes /> },
                    { path: 'atualizacoes', element: <Atualizacoes /> },
                    { path: 'checkup', element: <Checkup /> },
                    { path: 'backup', element: <Backup /> },
                    rotasDoEmail,
                    // Meu espaço e Assistente (etapa 8): início — Administração › Assistente (IA).
                    ROTA_ADMIN_ASSISTENTE,
                    // Meu espaço e Assistente (etapa 8): fim
                  ],
                },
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
                  // Documentos: parte 1 (docs/porte-documentos.md, §3.5) e parte 2
                  // (docs/porte-documentos-parte2.md, §3.2) — a entrada é o Dashboard.
                  path: 'documentos',
                  element: <AreaDosDocumentos />,
                  children: [
                    { index: true, element: <EntradaDosDocumentos /> },
                    { path: 'controlados', element: <ListaControlados /> },
                    { path: 'nao-controlados', element: <ListaNaoControlados /> },
                    { path: 'novo', element: <FormularioComChave /> },
                    { path: 'notificacoes', element: <Notificacoes /> },
                    { path: 'indicadores', element: <Indicadores /> },
                    { path: 'indicadores/modelos', element: <Modelos /> },
                    { path: 'indicadores/novo', element: <IndicadorFormularioComChave /> },
                    { path: 'indicadores/:id', element: <Indicador /> },
                    { path: 'indicadores/:id/editar', element: <IndicadorFormularioComChave /> },
                    { path: 'indicadores/:id/lancamento', element: <Lancamento /> },
                    { path: 'indicadores/:id/importar', element: <Importacao /> },
                    { path: 'indicadores/*', element: <PaginaDesconhecidaDoModulo /> },
                    { path: 'planos-de-acao', element: <PlanosDeAcao /> },
                    { path: 'planos-de-acao/*', element: <PaginaDesconhecidaDoModulo /> },
                    { path: ':id', element: <Visualizacao /> },
                    { path: ':id/editar', element: <FormularioComChave /> },
                    { path: '*', element: <PaginaDesconhecidaDoModulo /> },
                  ],
                },
                {
                  // Planejamento (docs/porte-planejamento.md, §3.3).
                  path: 'planejamento',
                  element: <AreaDoPlanejamento />,
                  children: [
                    { index: true, element: <PainelPlanejamento /> },
                    { path: 'planos', element: <ListaPlanos /> },
                    {
                      path: 'planos/novo',
                      element: <ComChave>{(k) => <FormularioPlano key={k} />}</ComChave>,
                    },
                    { path: 'planos/:id', element: <ComChave>{(k) => <PaginaPlano key={k} />}</ComChave> },
                    {
                      path: 'planos/:id/editar',
                      element: <ComChave>{(k) => <FormularioPlano key={k} />}</ComChave>,
                    },
                    { path: 'quadros', element: <ListaQuadros /> },
                    {
                      path: 'quadros/novo',
                      element: <ComChave>{(k) => <FormularioQuadro key={k} />}</ComChave>,
                    },
                    { path: 'quadros/:id', element: <ComChave>{(k) => <TelaQuadro key={k} />}</ComChave> },
                    {
                      path: 'quadros/:id/configurar',
                      element: <ComChave>{(k) => <FormularioQuadro key={k} />}</ComChave>,
                    },
                    { path: 'diagramas', element: <ListaDiagramas /> },
                    {
                      path: 'diagramas/novo',
                      element: <ComChave>{(k) => <NovoDiagrama key={k} />}</ComChave>,
                    },
                    { path: 'diagramas/:id', element: <ComChave>{(k) => <VerDiagrama key={k} />}</ComChave> },
                    { path: 'diagramas/:id/editar', element: <EditorDiagramaComChave /> },
                    { path: 'diagramas/:id/versoes', element: <VersoesDiagrama /> },
                    { path: 'modelos', element: <ListaModelos /> },
                    {
                      path: 'modelos/novo',
                      element: <ComChave>{(k) => <FormularioModelo key={k} />}</ComChave>,
                    },
                    {
                      path: 'modelos/:id/editar',
                      element: <ComChave>{(k) => <FormularioModelo key={k} />}</ComChave>,
                    },
                    { path: '*', element: <PaginaDesconhecidaDoPlanejamento /> },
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
                  // Manutenção, partes (a) e (b) (docs/porte-manutencao.md §3.2 e §18.3.2).
                  path: 'manutencao',
                  element: <AreaDaManutencao />,
                  children: [
                    { index: true, element: <EntradaDaManutencao /> },
                    { path: 'equipamentos', element: <Equipamentos /> },
                    { path: 'equipamentos/buscar', element: <BuscaPorCodigo /> },
                    // A volta depois do login para as páginas do servidor (fid2-01).
                    { path: 'equipamentos/etiquetas', element: <PaginaDoServidor destino="etiquetas" /> },
                    { path: 'os/csv', element: <PaginaDoServidor destino="csv" /> },
                    { path: 'os/impressao', element: <PaginaDoServidor destino="impressao" /> },
                    {
                      path: 'equipamentos/:id',
                      element: <ComChaveDoId>{(id) => <HistoricoEquipamento key={id} />}</ComChaveDoId>,
                    },
                    {
                      path: 'equipamentos/:id/editar',
                      element: <ComChaveDoId>{(id) => <EditarEquipamento key={id} />}</ComChaveDoId>,
                    },
                    { path: 'os', element: <ListaOs /> },
                    { path: 'os/:id', element: <ComChaveDoId>{(id) => <TelaOs key={id} />}</ComChaveDoId> },
                    { path: 'locais-qr', element: <LocaisQr /> },
                    { path: 'notificacoes', element: <NotificacoesManutencao /> },
                    { path: 'busca', element: <BuscaManutencao /> },
                    { path: 'painel', element: <Painel /> },
                    { path: 'preventivas', element: <Preventivas /> },
                    { path: 'calibracao', element: <Calibracao /> },
                    { path: 'calibracao/executar', element: <ExecutarCalibracao /> },
                    { path: 'calendario', element: <Calendario /> },
                    { path: 'estoque', element: <Estoque /> },
                    {
                      path: 'estoque/:id',
                      element: <ComChaveDoId>{(id) => <Peca key={id} />}</ComChaveDoId>,
                    },
                    { path: 'tecnicos', element: <Tecnicos /> },
                    { path: 'limpeza', element: <Limpeza /> },
                    { path: 'limpeza/checklists', element: <ChecklistsLimpeza /> },
                    { path: 'limpeza/registrar', element: <RegistrarLimpeza /> },
                    { path: 'inspecoes', element: <Inspecoes /> },
                    { path: 'inspecoes/rotas', element: <RotasInspecao /> },
                    { path: 'inspecoes/executar', element: <ExecutarInspecao /> },
                    { path: 'indicadores', element: <IndicadoresManutencao /> },
                    { path: 'mapa-de-calor', element: <MapaDeCalor /> },
                    { path: 'anvisa', element: <Anvisa /> },
                    { path: '*', element: <PaginaDesconhecidaDaManutencao /> },
                  ],
                },
                {
                  // RH, parte (a) (docs/porte-rh.md §3.2): funcionários, ficha e
                  // treinamentos; parte (b) (§21.2): vencimentos, agenda, férias,
                  // escalas e vacinas; parte (d) (porte-rh-parte-d.md §3.2): Minha Área,
                  // Solicitações, Brindes e Dashboard; as telas da parte (c) entram aqui com o porte dela.
                  path: 'rh',
                  element: <AreaDoRh />,
                  children: [
                    { index: true, element: <EntradaDoRh /> },
                    { path: 'funcionarios', element: <Funcionarios /> },
                    { path: 'funcionarios/novo', element: <FormularioFuncionario key="novo" /> },
                    {
                      path: 'funcionarios/:id',
                      element: <ComChaveDoId>{(id) => <Ficha key={id} />}</ComChaveDoId>,
                    },
                    {
                      path: 'funcionarios/:id/editar',
                      element: <ComChaveDoId>{(id) => <FormularioFuncionario key={id} />}</ComChaveDoId>,
                    },
                    {
                      path: 'funcionarios/:id/documentos/novo',
                      element: <ComChaveDoId>{(id) => <NovoDocumento key={id} />}</ComChaveDoId>,
                    },
                    {
                      path: 'funcionarios/:id/atestados/novo',
                      element: <ComChaveDoId>{(id) => <NovoAtestado key={id} />}</ComChaveDoId>,
                    },
                    { path: 'treinamentos', element: <Treinamentos /> },
                    { path: 'vencimentos', element: <Vencimentos /> },
                    { path: 'vencimentos/novo', element: <FormularioVencimento key="novo" /> },
                    {
                      path: 'vencimentos/:id',
                      element: <ComChaveDoId>{(id) => <FormularioVencimento key={id} />}</ComChaveDoId>,
                    },
                    { path: 'agenda', element: <Agenda /> },
                    { path: 'agenda/novo', element: <FormularioCompromisso key="novo" /> },
                    {
                      path: 'agenda/:id',
                      element: <ComChaveDoId>{(id) => <FormularioCompromisso key={id} />}</ComChaveDoId>,
                    },
                    { path: 'ferias', element: <Ferias /> },
                    { path: 'ferias/nova', element: <FormularioFerias key="nova" /> },
                    {
                      path: 'ferias/:id',
                      element: <ComChaveDoId>{(id) => <FormularioFerias key={id} />}</ComChaveDoId>,
                    },
                    { path: 'escalas', element: <Escalas /> },
                    { path: 'escalas/mensal', element: <EscalaMensal /> },
                    { path: 'vacinas', element: <PainelVacinas /> },
                    { path: 'vacinas/solicitacoes', element: <SolicitacoesVacina /> },
                    // parte (c): início
                    ...ROTAS_RH_PARTE_C,
                    // parte (c): fim
                    // parte (d): início — Minha Área, Solicitações, Brindes e Dashboard (rotasParteD.tsx).
                    ...ROTAS_RH_PARTE_D,
                    // parte (d): fim
                    { path: '*', element: <PaginaDesconhecidaDoRh /> },
                  ],
                },
                {
                  // Administração › RH: Departamentos, Cargos, Acessos e Vacinas (admin_panel.php).
                  path: 'admin/rh',
                  element: <PainelRh />,
                  children: [
                    { index: true, element: <PrimeiraAbaRh /> },
                    { path: 'departamentos', element: <AbaDepartamentos /> },
                    { path: 'departamentos/novo', element: <FormularioDepartamento key="novo" /> },
                    {
                      path: 'departamentos/:id/editar',
                      element: <ComChaveDoId>{(id) => <FormularioDepartamento key={id} />}</ComChaveDoId>,
                    },
                    { path: 'cargos', element: <AbaCargos /> },
                    { path: 'cargos/novo', element: <FormularioCargo key="novo" /> },
                    {
                      path: 'cargos/:id/editar',
                      element: <ComChaveDoId>{(id) => <FormularioCargo key={id} />}</ComChaveDoId>,
                    },
                    { path: 'acessos', element: <AbaAcessos /> },
                    { path: 'acessos/reenvio', element: <AbaReenvio /> },
                    { path: 'vacinas', element: <AbaVacinasDoCatalogo /> },
                    // parte (c): início
                    ...ROTAS_ADMIN_RH_PARTE_C,
                    // parte (c): fim
                    { path: '*', element: <AbaDesconhecidaRh /> },
                  ],
                },
                {
                  path: 'admin/manutencao',
                  element: <PainelManutencao />,
                  children: [
                    { index: true, element: <PrimeiraAbaManutencao /> },
                    { path: 'setores', element: <AbaSetoresManutencao /> },
                    { path: 'categorias', element: <AbaCategoriasManutencao /> },
                    { path: '*', element: <AbaDesconhecidaManutencao /> },
                  ],
                },
                {
                  // Busca Fonada da CCIH (docs/porte-enfermagem.md §3.2).
                  path: 'enfermagem',
                  element: <AreaDaEnfermagem />,
                  children: [
                    { index: true, element: <EnfPainel /> },
                    { path: 'pacientes', element: <EnfPacientes /> },
                    { path: 'cirurgias/nova', element: <FormularioDaCirurgiaComChave /> },
                    { path: 'cirurgias/:id', element: <FichaComChave /> },
                    { path: 'cirurgias/:id/editar', element: <FormularioDaCirurgiaComChave /> },
                    { path: 'relatorio', element: <EnfRelatorio /> },
                    { path: 'roteiro', element: <EnfRoteiro /> },
                    { path: 'importar', element: <EnfImportar /> },
                    { path: 'listas', element: <EnfListas /> },
                    { path: '*', element: <EnfDesconhecida /> },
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
                // Meu espaço e Assistente (etapa 8): início — docs/porte-meu-espaco.md §3.2.
                ROTA_MEU,
                // Meu espaço e Assistente (etapa 8): fim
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
// A busca da lista de Pacientes (só na memória, PE4) também era: esquecida
// ANTES de as consultas serem refeitas (web2-02 da Enfermagem).
definirAoTrocarDePessoa(() => {
  limparAvisosDeCanto();
  recomecarNovidades();
  esquecerFiltrosDeTexto();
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
