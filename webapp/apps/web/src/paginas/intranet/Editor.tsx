/**
 * Editor de documentos — modules/intranet/pages/editor.php e o script da
 * página (R18-R38): layout de página (papel timbrado), fonte e tamanho só
 * os do layout, capa opcional com conteúdo próprio, publicação conforme
 * permissão e registro da edição. O servidor valida tudo de novo: o que a
 * tela esconde é só apresentação.
 *
 * Carregado sob demanda (o Quill pesa ~200 kB e só esta tela o usa).
 */
// O quill.snow.css ANTES do doc-editor.css: as regras do editor (a caixa de
// link em português, as fontes e tamanhos) têm a mesma especificidade das do
// Quill e só valem se vierem depois (web-10).
import 'quill/dist/quill.snow.css';
import '../../estilos/doc-editor.css';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DadosEditor,
  MENSAGENS_INTRANET,
  SalvarDocumentoResposta,
  type ConfigEditor,
  type SalvarDocumentoEntrada,
} from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar, VoltarComAviso } from '../../avisos';
import { BotaoCopiar } from '../../componentes/BotaoCopiar';
import { EditorDeDocumento, type ControleDoEditor } from '../../componentes/editor/EditorDeDocumento';
import { Carregando, FalhaAoCarregar, PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import { orientacaoBr } from '../../formatos';
import { AVISO_ALTERACOES, haAlteracoesNaoSalvas, registrarAlteracoes } from '../../sessao';
import { useIntranet } from './AreaDaIntranet';
import { TITULOS, useTituloDaTela } from '../../titulo';

const AVISO_SAIDA = AVISO_ALTERACOES;

/** fillSelect do editor.php: o desejado se estiver na lista; senão a reserva; senão o primeiro. */
function escolher(lista: readonly string[], desejado: string, reserva: string): string {
  if (lista.includes(desejado)) return desejado;
  if (reserva && lista.includes(reserva)) return reserva;
  return lista[0] ?? '';
}

export function Editor() {
  const { pode } = useIntranet();
  const { id: param } = useParams();
  const id = param === undefined ? null : Number(param);
  useTituloDaTela(id === null ? TITULOS.novoDocumento : TITULOS.editarDocumento);
  const precisa = id === null ? 'documents.create' : 'documents.edit';
  const valido = id === null || (Number.isInteger(id) && id > 0);

  const consulta = useQuery({
    queryKey: ['intranet', 'editor', id ?? 'novo'],
    queryFn: () => api.get(id === null ? '/intranet/editor' : `/intranet/editor/${id}`, DadosEditor),
    enabled: pode(precisa) && valido,
    retry: false,
    // O formulário é remontado quando os dados mudam: nada de recarregar
    // sozinho por foco ou rede (o texto digitado se perderia).
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // D1: a permissão vem antes da existência do documento.
  if (!pode(precisa)) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  // R18: documento inexistente → aviso de erro e volta à lista.
  if (!valido || (consulta.error instanceof ErroDaApi && consulta.error.status === 404)) {
    return (
      <VoltarComAviso
        tipo="erro"
        texto={MENSAGENS_INTRANET.documentoNaoEncontrado}
        para="/intranet/documentos"
      />
    );
  }
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  if (consulta.isPending) return <Carregando />;
  return <FormularioDoEditor key={`${id ?? 'novo'}:${consulta.dataUpdatedAt}`} dados={consulta.data} />;
}

function FormularioDoEditor({ dados }: { dados: DadosEditor }) {
  const { pode } = useIntranet();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const doc = dados.documento;
  const podePublicar = pode('documents.publish');

  // R22: o layout do documento (ou o padrão); inativo não está na lista e o
  // select fica no primeiro ativo, como o navegador faz no PHP.
  const layoutInicial = dados.layoutsPagina.some((l) => l.id === dados.layoutAtualId)
    ? String(dados.layoutAtualId)
    : dados.layoutsPagina[0]
      ? String(dados.layoutsPagina[0].id)
      : '';
  const configDo = (lid: string): ConfigEditor =>
    dados.layoutsPagina.find((l) => String(l.id) === lid)?.config ?? dados.configAtual;
  const [config0] = useState(() => configDo(layoutInicial));

  const [titulo, setTitulo] = useState(doc?.titulo ?? '');
  const [layoutId, setLayoutId] = useState(layoutInicial);
  const [fonte, setFonte] = useState(() =>
    escolher(config0.fontes, doc?.fonte || config0.fontePadrao, config0.fontePadrao),
  );
  const [tamanho, setTamanho] = useState(() =>
    escolher(config0.tamanhos, doc?.tamanho || config0.tamanhoPadrao, config0.tamanhoPadrao),
  );
  const [capaId, setCapaId] = useState(() =>
    doc?.capaLayoutId && dados.layoutsCapa.some((l) => l.id === doc.capaLayoutId)
      ? String(doc.capaLayoutId)
      : '',
  );
  const [status, setStatus] = useState<string>(doc?.status ?? 'draft');
  const [publico, setPublico] = useState(doc?.publico ?? false);
  const [nota, setNota] = useState('');
  const [salvando, setSalvando] = useState(false);

  const conteudo = useRef<ControleDoEditor>(null);
  const capa = useRef<ControleDoEditor>(null);
  const config = configDo(layoutId);

  // R23: trocar o layout recarrega fontes e tamanhos mantendo a escolha quando possível.
  function trocarLayout(novo: string) {
    const c = configDo(novo);
    setLayoutId(novo);
    setFonte((atual) => escolher(c.fontes, atual, c.fontePadrao));
    setTamanho((atual) => escolher(c.tamanhos, atual, c.tamanhoPadrao));
  }

  // Aviso ao sair com alterações não salvas (só o editor do conteúdo, como o noWarn da capa).
  const bloqueio = useBlocker(
    ({ currentLocation, nextLocation }) =>
      haAlteracoesNaoSalvas() && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (bloqueio.state !== 'blocked') return;
    if (window.confirm(AVISO_SAIDA)) bloqueio.proceed();
    else bloqueio.reset();
  }, [bloqueio]);
  // O shell pergunta antes de Sair (e a faixa de sessão, antes de ir para a entrada) — web-03.
  useEffect(() => registrarAlteracoes(() => conteudo.current?.sujo() ?? false), []);
  useEffect(() => {
    function antesDeSair(e: BeforeUnloadEvent) {
      if (conteudo.current?.sujo()) {
        e.preventDefault();
        e.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', antesDeSair);
    return () => window.removeEventListener('beforeunload', antesDeSair);
  }, []);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (salvando) return;
    const corpo: SalvarDocumentoEntrada = {
      titulo,
      nota,
      conteudoHtml: conteudo.current?.html() ?? '',
      layoutId: layoutId ? Number(layoutId) : null,
      capaLayoutId: capaId ? Number(capaId) : null,
      // Ao enviar, o conteúdo da capa vai vazio quando "Sem capa" (R23).
      capaHtml: capaId ? (capa.current?.html() ?? '') : '',
      fonte,
      tamanho,
      status,
      publico,
    };
    setSalvando(true);
    try {
      const r = doc
        ? await api.put(`/intranet/documentos/${doc.id}`, SalvarDocumentoResposta, corpo)
        : await api.post('/intranet/documentos', SalvarDocumentoResposta, corpo);
      conteudo.current?.marcarLimpo();
      capa.current?.marcarLimpo();
      const destino = `/intranet/editor/${r.id}`;
      avisar('sucesso', r.mensagem, destino);
      await cliente.invalidateQueries({ queryKey: ['intranet'] });
      window.scrollTo(0, 0);
      // Criação: vai para o editor do documento novo. Edição: a consulta
      // invalidada recarrega e o formulário volta com o que foi gravado.
      if (!doc) await navegar(destino);
    } catch (falha) {
      // D11: com erro, o que foi digitado continua na tela.
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível salvar o documento.');
      window.scrollTo(0, 0);
      setSalvando(false);
    }
  }

  const semLayouts = dados.layoutsPagina.length === 0;
  const folha = {
    larguraFolhaMm: config.larguraFolhaMm,
    margemEsquerdaMm: config.margemEsquerdaMm,
    margemDireitaMm: config.margemDireitaMm,
  };

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-file-earmark-richtext me-2" aria-hidden="true" />
          {doc ? 'Editar documento' : 'Novo documento'}{' '}
          {doc && <span className="badge text-bg-light border">v{doc.versaoAtual}</span>}
        </h1>
        <div className="d-flex flex-wrap gap-2">
          {doc && pode('history.view') && (
            <Link
              className="btn btn-outline-secondary btn-sm"
              to={`/intranet/documentos/${doc.id}/historico`}
            >
              <i className="bi bi-clock-history me-1" aria-hidden="true" />
              Histórico
            </Link>
          )}
          {doc && pode('documents.view') && (
            <Link
              className="btn btn-outline-secondary btn-sm"
              target="_blank"
              to={`/intranet/documentos/${doc.id}/ver`}
            >
              <i className="bi bi-eye me-1" aria-hidden="true" />
              Visualizar
            </Link>
          )}
          {doc && pode('documents.export') && (
            <Link
              className="btn btn-outline-secondary btn-sm"
              target="_blank"
              to={`/intranet/documentos/${doc.id}/imprimir`}
            >
              <i className="bi bi-filetype-pdf me-1" aria-hidden="true" />
              Exportar PDF
            </Link>
          )}
          <Link className="btn btn-outline-secondary btn-sm" to="/intranet/documentos">
            Voltar
          </Link>
        </div>
      </div>

      {semLayouts && (
        <div className="alert alert-warning">
          <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
          Nenhum layout de página ativo. Cadastre um em{' '}
          <Link to="/admin/layouts">Administração › Layouts de documentos</Link>.
        </div>
      )}

      <form onSubmit={(e) => void salvar(e)} aria-label={doc ? 'Editar documento' : 'Novo documento'}>
        <div className="row g-3">
          <div className="col-12 col-xl-9">
            <div className="card mb-3">
              <div className="card-body">
                <div className="row g-2">
                  <div className="col-12 col-md-7">
                    <label className="form-label" htmlFor="doc-titulo">
                      Título *
                    </label>
                    <input
                      id="doc-titulo"
                      className="form-control"
                      name="title"
                      required
                      value={titulo}
                      onChange={(e) => setTitulo(e.target.value)}
                    />
                  </div>
                  <div className="col-12 col-md-5">
                    <label className="form-label" htmlFor="doc-layout">
                      Layout de página (papel timbrado)
                    </label>
                    <select
                      id="doc-layout"
                      className="form-select"
                      name="layout_id"
                      value={layoutId}
                      onChange={(e) => trocarLayout(e.target.value)}
                    >
                      {dados.layoutsPagina.map((l) => (
                        <option key={l.id} value={String(l.id)}>
                          {l.nome} — {l.tamanhoPagina} {orientacaoBr(l.orientacao)}
                        </option>
                      ))}
                      {semLayouts && <option value="">(nenhum layout cadastrado)</option>}
                    </select>
                  </div>
                  <div className="col-6 col-md-4">
                    <label className="form-label" htmlFor="doc-fonte">
                      Fonte do texto
                    </label>
                    <select
                      id="doc-fonte"
                      className="form-select"
                      name="font_family"
                      value={fonte}
                      aria-describedby="doc-fonte-ajuda"
                      onChange={(e) => setFonte(e.target.value)}
                    >
                      {config.fontes.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                    <div id="doc-fonte-ajuda" className="form-text">
                      Somente as fontes permitidas pelo layout.
                    </div>
                  </div>
                  <div className="col-6 col-md-3">
                    <label className="form-label" htmlFor="doc-tamanho">
                      Tamanho
                    </label>
                    <select
                      id="doc-tamanho"
                      className="form-select"
                      name="font_size"
                      value={tamanho}
                      onChange={(e) => setTamanho(e.target.value)}
                    >
                      {config.tamanhos.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-12 col-md-5">
                    <label className="form-label" htmlFor="doc-capa">
                      Capa (opcional)
                    </label>
                    <select
                      id="doc-capa"
                      className="form-select"
                      name="cover_layout_id"
                      value={capaId}
                      onChange={(e) => setCapaId(e.target.value)}
                    >
                      <option value="">Sem capa</option>
                      {dados.layoutsCapa.map((l) => (
                        <option key={l.id} value={String(l.id)}>
                          {l.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {/* Capa: conteúdo próprio (vazio = modelo de capa do layout). */}
            <div className="card mb-3" hidden={!capaId}>
              <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-1">
                <span>
                  <i className="bi bi-file-earmark-break me-1" aria-hidden="true" />
                  Conteúdo da capa
                </span>
                <small className="text-muted">
                  Variáveis:{' '}
                  {
                    '{{titulo}} {{codigo}} {{setor}} {{autor}} {{data}} {{versao}} {{subtitulo}} {{org}} {{logo}}'
                  }
                  . Deixe vazio para usar o modelo de capa do layout.
                </small>
              </div>
              <div className="card-body">
                <EditorDeDocumento
                  ref={capa}
                  htmlInicial={doc?.capaHtml ?? ''}
                  fontes={config0.fontes}
                  tamanhos={config0.tamanhos}
                  folha={folha}
                  fonte={fonte}
                  tamanho={tamanho}
                  classeExtra="doc-editor-cover"
                  rotulo="Conteúdo da capa"
                  placeholder="Conteúdo da capa (título, subtítulo, setor...). Vazio = modelo de capa do layout."
                />
              </div>
            </div>

            {/* Editor: a largura acompanha o papel do layout escolhido. */}
            <EditorDeDocumento
              ref={conteudo}
              htmlInicial={doc?.conteudoHtml ?? ''}
              fontes={config0.fontes}
              tamanhos={config0.tamanhos}
              folha={folha}
              fonte={fonte}
              tamanho={tamanho}
              rotulo="Conteúdo do documento"
              placeholder="Escreva o conteúdo do documento..."
            />
          </div>

          <div className="col-12 col-xl-3">
            <div className="card mb-3">
              <div className="card-header">Publicação</div>
              <div className="card-body">
                {podePublicar ? (
                  <>
                    <div className="mb-3">
                      <label className="form-label" htmlFor="doc-status">
                        Status
                      </label>
                      <select
                        id="doc-status"
                        className="form-select"
                        name="status"
                        value={status}
                        onChange={(e) => setStatus(e.target.value)}
                      >
                        <option value="draft">Rascunho</option>
                        <option value="published">Publicado</option>
                      </select>
                    </div>
                    <div className="form-check form-switch mb-2">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        role="switch"
                        name="is_public"
                        id="doc-publico"
                        checked={publico}
                        onChange={(e) => setPublico(e.target.checked)}
                      />
                      <label className="form-check-label" htmlFor="doc-publico">
                        Cópia pública (link sem login)
                      </label>
                    </div>
                    {doc?.publico && doc.linkPublico && (
                      <>
                        <div className="input-group input-group-sm">
                          <input
                            className="form-control"
                            readOnly
                            value={doc.linkPublico}
                            aria-label="Link da cópia pública"
                          />
                          <BotaoCopiar
                            texto={doc.linkPublico}
                            className="btn btn-outline-secondary"
                            icone="bi-clipboard"
                            rotulo="Copiar link público"
                          />
                        </div>
                        <div className="form-text">{MENSAGENS_INTRANET.copiaSoPublicada}</div>
                      </>
                    )}
                  </>
                ) : (
                  <p className="small text-muted mb-0">
                    Status atual: <strong>{doc?.status === 'published' ? 'Publicado' : 'Rascunho'}</strong>.
                    <br />
                    {MENSAGENS_INTRANET.semPermissaoPublicar}
                  </p>
                )}
              </div>
            </div>

            <div className="card mb-3">
              <div className="card-header">Registro da edição</div>
              <div className="card-body">
                <label className="form-label small" htmlFor="doc-nota">
                  O que mudou nesta edição? (opcional)
                </label>
                <input
                  id="doc-nota"
                  className="form-control"
                  name="note"
                  maxLength={255}
                  placeholder="ex.: revisão do item 3.2"
                  aria-describedby="doc-nota-ajuda"
                  value={nota}
                  onChange={(e) => setNota(e.target.value)}
                />
                <div id="doc-nota-ajuda" className="form-text">
                  Cada salvamento com alterações (texto, capa, layout ou fonte) gera uma nova versão no
                  histórico.
                </div>
              </div>
            </div>

            <div className="card mb-3">
              <div className="card-header">Como funciona</div>
              <div className="card-body small text-muted">
                <p className="mb-2">
                  <strong>Layout de página:</strong> define papel timbrado, margens, fundo e as fontes
                  permitidas.
                </p>
                <p className="mb-0">
                  <strong>Capa:</strong> folha própria antes do documento; se o conteúdo ficar vazio, usa o
                  modelo de capa do layout escolhido.
                </p>
              </div>
            </div>

            <button className="btn btn-primary w-100" disabled={semLayouts || salvando}>
              {salvando ? (
                <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
              ) : (
                <i className="bi bi-check-lg me-1" aria-hidden="true" />
              )}
              Salvar documento
            </button>
          </div>
        </div>
      </form>
    </>
  );
}
