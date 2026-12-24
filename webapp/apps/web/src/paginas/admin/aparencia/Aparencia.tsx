/**
 * Administração › Aparência — o `m=admin&a=appearance` do PHP
 * (core/controllers/admin_appearance.php:202-425; docs/porte-aparencia.md
 * AP32–AP61): só o administrador global. Restaurar padrão, temas salvos,
 * identidade por unidade (com mais de uma unidade ativa), o formulário
 * inteiro (identidade, imagens, cores da marca com os selos de contraste,
 * cores de estado, tema claro/escuro, tipografia e formas, menu lateral,
 * página inicial, tela de entrada, CSS do administrador), a barra (salvar,
 * exportar, importar, galeria, ver o portal) e a pré-visualização ao vivo.
 *
 * O formulário manda os MESMOS campos do PHP, com os mesmos valores
 * mostrados (cor vazia aparece como #ffffff; o nome vazio, como o nome
 * resolvido) — "Salvar" grava o que a tela mostra, como lá. A validação
 * campo a campo é a do servidor (AP40).
 *
 * Divergências: imagens enviadas e removidas na hora (XA20); a
 * pré-visualização montada na tela pelo módulo único (XA6); "Cor do topo" e
 * "Cor primária no escuro" vazias (ou iguais à primária) aparecem VAZIAS,
 * com a cor que valerá no lugar do texto e no seletor, e são enviadas vazias
 * (XA36, revisão 2: no PHP elas apareciam com a primária e o "Salvar" a
 * gravava — o escuro deixava de clarear a primária e o topo, de acompanhá-la).
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useBlocker, useOutletContext } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { sanitizarCss } from '@unificar/documentos/css';
import { Aparencia, Nucleo, OkResposta } from '@unificar/shared';
import { haAlteracoesNaoSalvas, registrarAlteracoes } from '../../../sessao';
import { api, BASE, ErroDaApi } from '../../../api';
import { avisar } from '../../../avisos';
import { Carregando, FalhaAoCarregar, PaginaDeErro } from '../../../componentes/Estados';
import { PreVisualizacao } from '../../../componentes/PreVisualizacao';
import type { ContextoShell } from '../../../componentes/Shell';
import { useTituloDaTela } from '../../../titulo';
import type { ConteudoDaAmostra } from './Amostra';
import {
  CampoChave,
  CampoCor,
  corInvalida,
  CampoDeslizante,
  CampoImagem,
  CampoLista,
  type Mudar,
  type Valores,
} from './campos';
import { TemasSalvos } from './Temas';
import { IdentidadePorUnidade } from './Unidades';

const A = Aparencia;

/** A pergunta ao sair com a aparência mexida e não salva (revisão 1, web1-02). */
const AVISO_ALTERACOES_APARENCIA = 'Há alterações não salvas na aparência. Sair mesmo assim?';
const M = A.MENSAGENS_APARENCIA;
export const CHAVE_TELA = ['aparencia', 'tela'] as const;

/** As chaves que o formulário manda: todas menos as imagens (que só chegam pelo envio, AP40). */
const CHAVES_DO_FORMULARIO = A.CHAVES_MARCA.filter(
  (k) => !(A.CAMPOS_IMAGEM as readonly string[]).includes(k),
);

/** As cores com seletor (o $color do PHP): vazia aparece como #ffffff. */
const CORES = [
  'primary',
  'accent',
  'body_bg',
  'sidebar_bg',
  'sidebar_text',
  'topbar_bg',
  'success',
  'warning',
  'danger',
  'info',
  'dark_body_bg',
  'dark_sidebar_bg',
  'dark_primary',
] as const;

/** As listas e o catálogo de cada uma (valor fora do catálogo → a primeira opção, como o <select>). */
const LISTAS: Record<string, Record<string, string>> = {
  topbar_style: A.ESTILOS_TOPO,
  theme_mode: A.MODOS_TEMA,
  font: Object.fromEntries(Object.entries(A.FONTES).map(([k, f]) => [k, f.rotulo])),
  density: Object.fromEntries(Object.entries(A.DENSIDADES).map(([k, d]) => [k, d.rotulo])),
  shadow: Object.fromEntries(Object.entries(A.SOMBRAS).map(([k, s]) => [k, s.rotulo])),
  sidebar_mode: A.MODOS_MENU,
  home_layout: A.FORMATOS_INICIO,
  home_columns: A.COLUNAS_INICIO,
  home_message_tone: A.TONS_MURAL,
  login_layout: A.LAYOUTS_ENTRADA,
};

/** Os valores como a tela do PHP os mostra (admin_appearance.php:216-235, 470-780). */
function valoresDaTela(tela: Aparencia.TelaAparencia): Valores {
  const b = tela.valores;
  const v: Valores = {};
  for (const k of CHAVES_DO_FORMULARIO) v[k] = b[k];
  v.name = b.name !== '' ? b.name : tela.nomeResolvido;
  // XA36: vazias ou iguais à primária, as duas aparecem vazias (seguem a primária).
  for (const k of A.CORES_QUE_SEGUEM_A_PRIMARIA) v[k] = A.corPropria(b[k], b.primary);
  for (const k of CORES) {
    if (v[k] === '' && !(A.CORES_QUE_SEGUEM_A_PRIMARIA as readonly string[]).includes(k)) v[k] = '#ffffff';
  }
  for (const [k, opcoes] of Object.entries(LISTAS)) {
    if (!Object.hasOwn(opcoes, v[k] ?? '')) v[k] = Object.keys(opcoes)[0]!;
  }
  return v;
}

/** Os avisos de contraste do servidor (core_appearance_contrast_warnings, AP36). */
function AvisosDeContraste({ avisos }: { avisos: Aparencia.AvisoDeContraste[] }) {
  if (avisos.length === 0) {
    return <div className="alert alert-light border mt-3 mb-0 small">{M.contrasteSemAviso}</div>;
  }
  return (
    <div className="alert alert-warning mt-3 mb-0 small">
      <strong>Atenção ao contraste</strong>
      <ul className="mb-0 mt-1">
        {avisos.map((a) => (
          <li key={a.par}>{a.texto}</li>
        ))}
      </ul>
    </div>
  );
}

/** "Restaurar padrão" com "manter imagens" (admin_appearance.php:238-249; AP57). */
function Restaurar({ aoRestaurar }: { aoRestaurar: () => Promise<void> }) {
  const [manter, setManter] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  async function restaurar(e: FormEvent) {
    e.preventDefault();
    if (!window.confirm(M.confirmarRestaurar)) return;
    setOcupado(true);
    try {
      await api.post('/aparencia/restaurar', OkResposta, { manterImagens: manter });
      avisar('sucesso', M.restaurada);
      await aoRestaurar();
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível restaurar.');
    } finally {
      setOcupado(false);
    }
  }
  return (
    <form className="d-flex align-items-center gap-2" onSubmit={(e) => void restaurar(e)}>
      <div className="form-check form-check-inline small mb-0">
        <input
          className="form-check-input"
          type="checkbox"
          id="keepImages"
          checked={manter}
          onChange={(e) => setManter(e.target.checked)}
        />
        <label className="form-check-label" htmlFor="keepImages">
          manter imagens
        </label>
      </div>
      <button className="btn btn-outline-secondary btn-sm" disabled={ocupado}>
        <i className="bi bi-arrow-counterclockwise me-1" aria-hidden="true" />
        Restaurar padrão
      </button>
    </form>
  );
}

/** O formulário inteiro e a pré-visualização (o #brandForm do PHP). */
function Formulario({ tela, aoGravar }: { tela: Aparencia.TelaAparencia; aoGravar: () => Promise<void> }) {
  const [valores, setValores] = useState<Valores>(() => valoresDaTela(tela));
  // Revisão 1 (web1-02): sair com o formulário mexido pergunta antes (o
  // botão da galeria, o Sair do menu, recarregar), como o editor da Intranet.
  const salvos = useRef(JSON.stringify(valoresDaTela(tela)));
  const sujo = useRef(false);
  sujo.current = JSON.stringify(valores) !== salvos.current;
  useEffect(() => registrarAlteracoes(() => sujo.current, AVISO_ALTERACOES_APARENCIA), []);
  // haAlteracoesNaoSalvas (não o sujo direto): depois do "sair mesmo assim" do
  // Sair do menu, a ida para a entrada não pergunta de novo.
  const bloqueio = useBlocker(
    ({ currentLocation, nextLocation }) =>
      haAlteracoesNaoSalvas() && sujo.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (bloqueio.state !== 'blocked') return;
    if (window.confirm(AVISO_ALTERACOES_APARENCIA)) bloqueio.proceed();
    else bloqueio.reset();
  }, [bloqueio]);
  useEffect(() => {
    function antesDeSair(ev: BeforeUnloadEvent) {
      if (sujo.current) {
        ev.preventDefault();
        ev.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', antesDeSair);
    return () => window.removeEventListener('beforeunload', antesDeSair);
  }, []);
  const [imagens, setImagens] = useState(tela.imagens);
  const [espera, setEspera] = useState<number>(A.ESPERA_PREVIA_MS.mudanca);
  const [esquema, setEsquema] = useState<'claro' | 'escuro'>('claro');
  const [atualizacoes, setAtualizacoes] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const [importando, setImportando] = useState(false);

  const mudar: Mudar = (chave, valor, tipo) => {
    setEspera(tipo === 'digitando' ? A.ESPERA_PREVIA_MS.digitando : A.ESPERA_PREVIA_MS.mudanca);
    setValores((v) => ({ ...v, [chave]: valor }));
  };
  const texto = (chave: string) => ({
    name: chave,
    id: `f_${chave}`,
    value: valores[chave] ?? '',
    onChange: (e: { target: { value: string } }) => mudar(chave, e.target.value, 'digitando'),
  });

  // A amostra: os valores do formulário pela mesma normalização da prévia do
  // PHP (Branding::normalizeAll, AP42), com as imagens gravadas.
  const conteudo = useMemo<ConteudoDaAmostra>(() => {
    const caminhos = {
      logo: imagens.logo?.caminho ?? '',
      logo_light: imagens.logo_light?.caminho ?? '',
      favicon: imagens.favicon?.caminho ?? '',
      login_bg: imagens.login_bg?.caminho ?? '',
    };
    const normalizados = A.normalizarTudo(valores, caminhos, {
      // O mural não aparece na amostra.
      html: () => '',
      css: sanitizarCss,
    });
    return {
      valores: normalizados,
      esquema,
      nomeCurto: valores.short_name?.trim() || valores.name?.trim() || tela.nomeResolvido,
      baseUploads: tela.baseUploads,
    };
  }, [valores, imagens, esquema, tela.nomeResolvido, tela.baseUploads]);
  // XA36: a cor que vale no lugar de "Cor do topo" e "Cor primária no escuro"
  // vazias — a primária e a primária clareada do escuro (o mesmo módulo da
  // amostra) —, mostrada no texto vazio e no seletor.
  const primariaEfetiva = A.cor(conteudo.valores.primary, A.PADROES_MARCA.primary);
  const primariaNoEscuro = A.paleta({ ...conteudo.valores, dark_primary: '' }, true)['--portal-primary']!;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    // Revisão 1 (web1-01): o PHP não enviava (pattern do campo); aqui o
    // formulário tem noValidate, então a conferência é esta.
    const invalidas = Object.keys(A.ROTULOS_DAS_CORES).filter((k) => corInvalida(valores[k] ?? ''));
    if (invalidas.length > 0) {
      avisar(
        'erro',
        `Corrija ${invalidas.length === 1 ? 'a cor marcada' : 'as cores marcadas'} (formato #rrggbb ou #rgb) antes de salvar.`,
      );
      document.getElementById(`f_${invalidas[0]}`)?.focus();
      return;
    }
    setSalvando(true);
    try {
      const corpo: Record<string, string> = {};
      for (const k of CHAVES_DO_FORMULARIO) corpo[k] = valores[k] ?? '';
      const r = await api.put('/aparencia', A.ResultadoGravacao, corpo);
      salvos.current = JSON.stringify(valores);
      avisar(r.avisos.length > 0 ? 'aviso' : 'sucesso', r.mensagem);
      await aoGravar();
      window.scrollTo({ top: 0 });
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível salvar a aparência.');
      window.scrollTo({ top: 0 });
    } finally {
      setSalvando(false);
    }
  }

  async function exportar() {
    try {
      await api.baixar('/aparencia/exportar', 'tema.json', 'application/json');
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível exportar o tema.');
    }
  }

  async function importar(arquivo: File | undefined, entrada: HTMLInputElement) {
    if (!arquivo) return;
    setImportando(true);
    try {
      const dados = new FormData();
      dados.append('theme_file', arquivo);
      await api.formulario('POST', '/aparencia/importar', OkResposta, dados);
      avisar('sucesso', M.importado);
      await aoGravar();
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : M.importarSemArquivo);
    } finally {
      entrada.value = '';
      setImportando(false);
      window.scrollTo({ top: 0 });
    }
  }

  const props = { valores, mudar };
  return (
    <form id="brandForm" onSubmit={(e) => void salvar(e)} noValidate>
      <div className="row g-3">
        <div className="col-12 col-xl-7">
          <div className="card mb-3">
            <div role="heading" aria-level={2} className="card-header">
              Identidade
            </div>
            <div className="card-body">
              <div className="row g-3">
                <div className="col-12 col-md-7">
                  <label className="form-label" htmlFor="f_name">
                    Nome da organização
                  </label>
                  <input
                    className="form-control"
                    maxLength={120}
                    aria-describedby="f_name_ajuda"
                    {...texto('name')}
                  />
                  <div className="form-text" id="f_name_ajuda">
                    Aparece no título das páginas, nos e-mails e nos documentos.
                  </div>
                </div>
                <div className="col-12 col-md-5">
                  <label className="form-label" htmlFor="f_short_name">
                    Nome curto (topo)
                  </label>
                  <input
                    className="form-control"
                    maxLength={120}
                    placeholder="opcional"
                    {...texto('short_name')}
                  />
                </div>
                <div className="col-12">
                  <label className="form-label" htmlFor="f_login_message">
                    Mensagem da tela de login
                  </label>
                  <input
                    className="form-control"
                    maxLength={300}
                    placeholder="opcional — ex.: Acesso restrito aos colaboradores"
                    {...texto('login_message')}
                  />
                </div>
              </div>

              <hr className="my-4" />
              <p className="text-muted small">
                Cada imagem pode ter até {tela.limiteDeEnvio} (limite deste servidor).
              </p>
              <div className="row g-3">
                {A.CAMPOS_IMAGEM.map((campo) => (
                  <CampoImagem
                    key={campo}
                    campo={campo}
                    imagem={imagens[campo]}
                    aoMudar={(nova) => setImagens((i) => ({ ...i, [campo]: nova }))}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="card mb-3">
            <div role="heading" aria-level={2} className="card-header">
              Cores da marca
            </div>
            <div className="card-body">
              <div className="row g-3">
                <CampoCor
                  chave="primary"
                  rotulo="Cor primária"
                  ajuda="Botões, links e destaques."
                  contra="primary|body_bg"
                  {...props}
                />
                <CampoCor chave="accent" rotulo="Cor de destaque" ajuda="Detalhes e degradês." {...props} />
                <CampoCor
                  chave="body_bg"
                  rotulo="Fundo da área de trabalho"
                  ajuda="O texto do sistema é escuro sobre ele."
                  contra="#212529|body_bg"
                  {...props}
                />
                <CampoCor
                  chave="sidebar_bg"
                  rotulo="Fundo do menu lateral"
                  contra="sidebar_text|sidebar_bg"
                  {...props}
                />
                <CampoCor
                  chave="sidebar_text"
                  rotulo="Texto do menu lateral"
                  contra="sidebar_text|sidebar_bg"
                  {...props}
                />
                <CampoLista
                  chave="topbar_style"
                  rotulo="Estilo do topo"
                  opcoes={A.ESTILOS_TOPO}
                  classe="col-12 col-md-6 col-lg-4"
                  {...props}
                />
                <CampoCor
                  chave="topbar_bg"
                  rotulo="Cor do topo (opcional)"
                  ajuda="Vazio = usa a primária."
                  efetiva={primariaEfetiva}
                  {...props}
                />
              </div>
              <AvisosDeContraste avisos={tela.avisosDeContraste} />
            </div>
          </div>

          <div className="card mb-3">
            <div role="heading" aria-level={2} className="card-header">
              Cores de estado
            </div>
            <div className="card-body">
              <p className="small text-muted">
                São as cores de significado, usadas em mais de oitocentos lugares nos módulos: selos de
                &quot;conforme&quot; e &quot;vencido&quot;, alertas, barras de progresso e as colunas de
                situação das tabelas. Os valores de fábrica são os do Bootstrap.
              </p>
              <div className="row g-3">
                {(Object.keys(A.ESTADOS) as Aparencia.Estado[]).map((k) => (
                  <CampoCor key={k} chave={k} rotulo={A.ESTADOS[k]} contra={`${k}|body_bg`} {...props} />
                ))}
              </div>
            </div>
          </div>

          <div className="card mb-3">
            <div role="heading" aria-level={2} className="card-header">
              Tema claro e escuro
            </div>
            <div className="card-body">
              <div className="row g-3">
                <CampoLista
                  chave="theme_mode"
                  rotulo="Modo"
                  opcoes={A.MODOS_TEMA}
                  ajuda={
                    '"Seguir o aparelho" usa a preferência do celular ou do computador de cada pessoa — plantão ' +
                    'noturno com tela escura, expediente com tela clara.'
                  }
                  {...props}
                />
                <div className="col-12 col-md-6 d-flex align-items-center">
                  <div className="mt-3">
                    <CampoChave
                      chave="theme_toggle"
                      rotulo="Deixar cada pessoa alternar o tema pelo menu do usuário"
                      {...props}
                    />
                  </div>
                </div>
                <CampoCor
                  chave="dark_body_bg"
                  rotulo="Fundo no tema escuro"
                  ajuda="O texto no escuro é claro sobre ele."
                  contra="#e9ecef|dark_body_bg"
                  {...props}
                />
                <CampoCor chave="dark_sidebar_bg" rotulo="Menu no tema escuro" {...props} />
                <CampoCor
                  chave="dark_primary"
                  rotulo="Cor primária no escuro"
                  ajuda="Vazio = o sistema clareia a primária só o quanto for preciso."
                  efetiva={primariaNoEscuro}
                  {...props}
                />
              </div>
            </div>
          </div>

          <div className="card mb-3">
            <div role="heading" aria-level={2} className="card-header">
              Tipografia e formas
            </div>
            <div className="card-body">
              <div className="row g-3">
                <CampoLista chave="font" rotulo="Fonte" opcoes={LISTAS.font!} {...props} />
                <CampoLista
                  chave="density"
                  rotulo="Densidade"
                  opcoes={LISTAS.density!}
                  classe="col-12 col-md-3"
                  {...props}
                />
                <CampoLista
                  chave="shadow"
                  rotulo="Sombras"
                  opcoes={LISTAS.shadow!}
                  classe="col-12 col-md-3"
                  {...props}
                />
                <CampoDeslizante
                  chave="font_size"
                  rotulo="Tamanho da letra"
                  min={13}
                  max={20}
                  passo={A.PASSOS.font_size}
                  ajuda="Vale para o sistema inteiro."
                  {...props}
                />
                <CampoDeslizante
                  chave="radius"
                  rotulo="Cantos"
                  min={0}
                  max={24}
                  passo={A.PASSOS.radius}
                  {...props}
                />
                <CampoDeslizante
                  chave="sidebar_width"
                  rotulo="Largura do menu"
                  min={180}
                  max={360}
                  passo={A.PASSOS.sidebar_width}
                  {...props}
                />
                <CampoDeslizante
                  chave="topbar_height"
                  rotulo="Altura do topo"
                  min={44}
                  max={88}
                  passo={A.PASSOS.topbar_height}
                  {...props}
                />
              </div>
            </div>
          </div>

          <div className="card mb-3">
            <div role="heading" aria-level={2} className="card-header">
              Menu lateral
            </div>
            <div className="card-body">
              <div className="row">
                <CampoLista
                  chave="sidebar_mode"
                  rotulo="Comportamento no computador"
                  opcoes={A.MODOS_MENU}
                  classe="col-12"
                  ajuda={
                    'Em telas de 1366 px — posto de enfermagem, recepção — o menu em ícones devolve espaço útil ' +
                    'para as tabelas. No celular o menu continua deslizando pela lateral, como hoje.'
                  }
                  {...props}
                />
              </div>
            </div>
          </div>

          <div className="card mb-3">
            <div role="heading" aria-level={2} className="card-header">
              Página inicial
            </div>
            <div className="card-body row g-3">
              <CampoLista
                chave="home_layout"
                rotulo="Formato dos módulos"
                opcoes={A.FORMATOS_INICIO}
                {...props}
              />
              <CampoLista
                chave="home_columns"
                rotulo="Colunas em tela grande"
                opcoes={A.COLUNAS_INICIO}
                ajuda="No formato de lista cada módulo ocupa a linha inteira e este ajuste não se aplica."
                {...props}
              />
              <div className="col-12 col-md-4">
                <CampoChave chave="home_greeting" rotulo="Mostrar saudação" {...props} />
              </div>
              <div className="col-12 col-md-4">
                <CampoChave chave="home_show_icons" rotulo="Mostrar ícones" {...props} />
              </div>
              <div className="col-12 col-md-4">
                <CampoChave chave="home_show_desc" rotulo="Mostrar descrição" {...props} />
              </div>
              <div className="col-12 col-md-6">
                <label className="form-label small fw-semibold" htmlFor="f_home_title">
                  Saudação
                </label>
                <input
                  className="form-control form-control-sm"
                  maxLength={120}
                  placeholder="Olá, {nome} 👋"
                  aria-describedby="f_home_title_ajuda"
                  {...texto('home_title')}
                />
                <div className="form-text small" id="f_home_title_ajuda">
                  <code>{'{nome}'}</code> vira o nome completo de quem entrou e{' '}
                  <code>{'{primeiro_nome}'}</code>, só o primeiro nome. Em branco usa o padrão
                  (&quot;Olá,&quot; e o primeiro nome).
                </div>
              </div>
              <div className="col-12 col-md-6">
                <label className="form-label small fw-semibold" htmlFor="f_home_subtitle">
                  Linha de apoio
                </label>
                <input
                  className="form-control form-control-sm"
                  maxLength={200}
                  placeholder="Escolha um módulo para começar."
                  {...texto('home_subtitle')}
                />
              </div>
              <div className="col-12">
                <label className="form-label small fw-semibold" htmlFor="f_home_message">
                  Mural (aviso no topo da página inicial)
                </label>
                <textarea
                  className="form-control form-control-sm"
                  rows={3}
                  placeholder="<strong>Campanha de vacinação</strong> até sexta, no ambulatório."
                  aria-describedby="f_home_message_ajuda"
                  {...texto('home_message')}
                />
                <div className="form-text small" id="f_home_message_ajuda">
                  Aceita negrito, itálico, listas e links; o HTML passa pelo mesmo filtro dos comunicados. Até
                  4 KB. Em branco, o mural não aparece.
                </div>
              </div>
              <CampoLista chave="home_message_tone" rotulo="Tom do mural" opcoes={A.TONS_MURAL} {...props} />
            </div>
          </div>

          <div className="card mb-3">
            <div role="heading" aria-level={2} className="card-header">
              Tela de entrada
            </div>
            <div className="card-body row g-3">
              <CampoLista
                chave="login_layout"
                rotulo="Layout"
                opcoes={A.LAYOUTS_ENTRADA}
                ajuda="O formato lado a lado exige a imagem de fundo enviada acima."
                {...props}
              />
              <CampoDeslizante
                chave="login_card_width"
                rotulo="Largura do cartão"
                min={340}
                max={620}
                passo={A.PASSOS.login_card_width}
                classe="col-12 col-md-6"
                {...props}
              />
              <div className="col-12">
                <label className="form-label small fw-semibold" htmlFor="f_login_footer">
                  Rodapé da tela de entrada
                </label>
                <input
                  className="form-control form-control-sm"
                  maxLength={400}
                  placeholder="Uso restrito aos colaboradores — LGPD (Lei 13.709/2018) · Suporte: ramal 1234"
                  {...texto('login_footer')}
                />
              </div>
            </div>
          </div>

          <div className="card mb-3">
            <div className="card-header d-flex align-items-center gap-2">
              <span role="heading" aria-level={2}>
                CSS do administrador
              </span>
              <span className="badge text-bg-light border">avançado</span>
            </div>
            <div className="card-body">
              <p className="small text-muted mb-2">
                Para o ajuste que nenhum campo cobre: esconder uma coluna na impressão, aumentar a letra de
                uma tela vista de longe no centro cirúrgico, destacar um selo. O texto é servido como folha de
                estilo própria e passa por um filtro que remove <code>@import</code>,{' '}
                <code>expression()</code>, <code>javascript:</code> e endereços externos.
              </p>
              {tela.cssFiltradoAoServir && (
                <div className="alert alert-warning small py-2" role="alert">
                  O CSS gravado abaixo não passa inteiro pelo filtro de segurança atual: as páginas já recebem
                  a versão filtrada (sem <code>@import</code>, endereço externo, <code>image-set()</code> ou
                  escapes com barra invertida). Confira o texto e salve a aparência para gravar a versão
                  filtrada.
                </div>
              )}
              <label className="visually-hidden" htmlFor="f_custom_css">
                CSS do administrador
              </label>
              <textarea
                className="form-control form-control-sm font-monospace"
                rows={6}
                spellCheck={false}
                placeholder=".portal-content { max-width: 1600px; }"
                aria-describedby="f_custom_css_ajuda"
                {...texto('custom_css')}
              />
              <div className="form-text small" id="f_custom_css_ajuda">
                Até 16 KB. Um erro aqui só afeta a aparência: para voltar atrás, limpe o campo e salve.
              </div>
            </div>
          </div>

          <div className="d-flex flex-wrap gap-2 align-items-center">
            <button className="btn btn-primary" disabled={salvando}>
              <i className="bi bi-check2 me-1" aria-hidden="true" />
              Salvar aparência
            </button>
            <button type="button" className="btn btn-outline-secondary" onClick={() => void exportar()}>
              <i className="bi bi-download me-1" aria-hidden="true" />
              Exportar tema
            </button>
            <label className={`btn btn-outline-secondary mb-0${importando ? ' disabled' : ''}`}>
              <i className="bi bi-upload me-1" aria-hidden="true" />
              Importar tema
              <input
                type="file"
                name="theme_file"
                accept="application/json,.json"
                className="visually-hidden"
                disabled={importando}
                onChange={(e) => void importar(e.target.files?.[0], e.target)}
              />
            </label>
            <Link className="btn btn-outline-secondary" to="/admin/aparencia/galeria">
              <i className="bi bi-grid-3x3-gap me-1" aria-hidden="true" />
              Galeria de superfícies
            </Link>
            <Link className="btn btn-link" to="/">
              Ver o portal
            </Link>
          </div>
        </div>

        {/* Pré-visualização: a página real, não um desenho dela. */}
        <div className="col-12 col-xl-5">
          <div className="card position-sticky portal-previa-fixa">
            <div className="card-header d-flex align-items-center gap-2">
              <span id="titulo-previa" role="heading" aria-level={2}>
                Pré-visualização
              </span>
              <div
                className="btn-group btn-group-sm ms-auto"
                role="group"
                aria-label="Esquema da pré-visualização"
              >
                {(['claro', 'escuro'] as const).map((e) => (
                  <button
                    key={e}
                    type="button"
                    className={`btn btn-outline-secondary${esquema === e ? ' active' : ''}`}
                    aria-pressed={esquema === e}
                    onClick={() => {
                      setEspera(0);
                      setEsquema(e);
                    }}
                  >
                    {e}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                aria-label="Atualizar a pré-visualização"
                title="Atualizar a pré-visualização"
                onClick={() => setAtualizacoes((n) => n + 1)}
              >
                <i className="bi bi-arrow-clockwise" aria-hidden="true" />
              </button>
            </div>
            <div className="card-body p-2">
              <PreVisualizacao
                src={`${BASE}/admin/aparencia/amostra`}
                titulo="Pré-visualização da aparência"
                conteudo={conteudo}
                espera={espera}
                atualizacoes={atualizacoes}
              />
              <p className="small text-muted mt-2 mb-0">
                Esta é a página real, montada com as mesmas regras do sistema e com os valores do formulário —
                inclusive tabelas, formulários, alertas, selos de estado e gráfico. Nada é salvo até você
                clicar em <em>Salvar aparência</em>.
              </p>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}

export function TelaDeAparencia() {
  useTituloDaTela('Aparência');
  const { me } = useOutletContext<ContextoShell>();
  const cliente = useQueryClient();
  const [geracao, setGeracao] = useState(0);
  const consulta = useQuery({
    queryKey: CHAVE_TELA,
    queryFn: () => api.get('/aparencia', A.TelaAparencia),
    enabled: me.usuario.admin,
    // O formulário não recomeça sozinho (perderia o que está sendo digitado):
    // só depois de gravar, importar, restaurar ou aplicar um tema.
    refetchOnWindowFocus: false,
  });

  if (!me.usuario.admin) {
    return <PaginaDeErro status={403} mensagem={Nucleo.MENSAGENS_NUCLEO.acessoRestritoAdmin} />;
  }
  if (consulta.error) return <FalhaAoCarregar erro={consulta.error} />;
  if (!consulta.data) return <Carregando />;

  /** Depois de gravar algo que muda a aparência: os dados frescos, o formulário de novo e o shell. */
  async function recomecar() {
    await Promise.all([
      cliente.refetchQueries({ queryKey: CHAVE_TELA }),
      cliente.invalidateQueries({ queryKey: ['me'] }),
      cliente.invalidateQueries({ queryKey: ['marca'] }),
      cliente.invalidateQueries({ queryKey: ['aparencia', 'temas'] }),
    ]);
    setGeracao((g) => g + 1);
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-palette me-2" aria-hidden="true" />
          Aparência
        </h1>
        <Restaurar aoRestaurar={recomecar} />
      </div>

      <p className="text-muted">
        As escolhas abaixo valem para todo o sistema — topo, menus, botões, tabelas e telas de todos os
        módulos — e também para a tela de login. A pré-visualização ao lado acompanha as mudanças antes de
        salvar.
      </p>

      <TemasSalvos aoMudarAparencia={recomecar} />
      {consulta.data.multiUnidade && <IdentidadePorUnidade />}
      <Formulario key={geracao} tela={consulta.data} aoGravar={recomecar} />
    </>
  );
}
