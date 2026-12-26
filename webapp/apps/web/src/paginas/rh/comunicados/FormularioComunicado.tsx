/**
 * Novo e editar comunicado — V/announcements/form.php (RHC28–RHC31, RHC33;
 * XR210, XR213). Carregado à parte (o Quill do editor só vem quando alguém
 * abre o formulário), como o formulário de Documentos.
 *
 * O corpo usa o editor do app (EditorDeDocumento, o DocEditor do PHP) e vai
 * em HTML para o servidor, que o sanitiza e deriva o texto puro; capa e
 * anexo vão no mesmo envio (multipart). O departamento inativo já gravado
 * aparece "(inativo)" e continua aceito; um inativo novo não aparece (XR210,
 * decisão do dono de 23/12/2026). A recusa do servidor fica no formulário,
 * com o que foi digitado.
 */
// As folhas do editor, como no formulário de Documentos: o quill.snow.css
// ANTES do doc-editor.css (web-10). Sem elas, quando o Comunicados era a
// primeira tela com editor aberta, a barra saía sem estilo (as listas de fonte
// e de tamanho sem "Padrão" e abertas) — XRI204, etapa Integrar.
import 'quill/dist/quill.snow.css';
import '../../../estilos/doc-editor.css';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi } from '../../../api';
import { EditorDeDocumento, type ControleDoEditor } from '../../../componentes/editor/EditorDeDocumento';
import { useTituloDaTela } from '../../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  ErrosDoFormulario,
  FalhaNoCartao,
  LIMITES_DE_DATA,
  SemPermissao,
  textoDoErro,
  useRh,
} from '../comum';
import {
  BarraDeEnvioC,
  Cabecalho,
  CHAVE_C,
  dataHoraCurta,
  LC,
  MC,
  OpcoesDeDepartamento,
  urlDoArquivoParteC,
  useAvisoAoSair,
  useEnvioComProgresso,
  useImagemDaApi,
} from '../parteC';

/** A folha do editor (o DocEditor do PHP com o layout padrão): A4 com margens de 15 mm. */
const FOLHA = { larguraFolhaMm: 210, margemEsquerdaMm: 15, margemDireitaMm: 15 };

export function FormularioComunicado() {
  const { pode } = useRh();
  const id = Number(useParams().id ?? 0);
  const edicao = id > 0;
  const consulta = useQuery({
    queryKey: [...CHAVE_C.comunicados, 'formulario', id],
    queryFn: async () =>
      edicao
        ? api.get(`/rh/comunicados/${id}/edicao`, RH.EdicaoComunicado)
        : { comunicado: null, opcoes: await api.get('/rh/comunicados/opcoes', RH.OpcoesComunicado) },
    enabled: edicao ? pode('announcements.edit') : pode('announcements.create'),
    retry: false,
    refetchOnWindowFocus: false,
  });
  useTituloDaTela(edicao ? 'Editar Comunicado' : 'Novo Comunicado');
  if (edicao ? !pode('announcements.edit') : !pode('announcements.create')) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404) {
    return (
      <>
        <div className="alert alert-danger" role="alert">
          {MC.comunicadoNaoEncontrado}
        </div>
        <Link to="/rh/comunicados" className="btn btn-outline-secondary btn-sm">
          Voltar
        </Link>
      </>
    );
  }
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  return <Formulario c={consulta.data.comunicado} opcoes={consulta.data.opcoes.departamentos} />;
}

function Formulario({ c, opcoes }: { c: RH.ComunicadoEdicao | null; opcoes: RH.OpcaoRh[] }) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const editor = useRef<ControleDoEditor>(null);
  const capa = useRef<HTMLInputElement>(null);
  const anexo = useRef<HTMLInputElement>(null);
  const publicado = !!c?.publicadoEm;
  const [v, setV] = useState({
    titulo: c?.titulo ?? '',
    tipo: String(c?.tipo ?? 'informativo'),
    resumo: c?.resumo ?? '',
    departamentoId: c?.departamentoId ? String(c.departamentoId) : '',
    validade: c?.validade ?? '',
    fixar: c?.fixo ?? false,
    portal: c ? c.portalMarcado : true,
    enviarEmail: c?.enviarEmail ?? false,
    publicarAgora: true,
    despublicar: false,
    removerCapa: false,
    removerAnexo: false,
  });
  // web1-03: o que foi digitado (campos, corpo ou arquivo escolhido) pergunta antes de sair.
  const [inicial] = useState(() => JSON.stringify(v));
  const aviso = useAvisoAoSair(
    () =>
      JSON.stringify(v) !== inicial ||
      !!editor.current?.sujo() ||
      !!capa.current?.files?.length ||
      !!anexo.current?.files?.length,
  );
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Revisão 2 (web2-04, web2-05): progresso, "Cancelar envio" e o envio
  // abortado ao sair da tela; nada de aviso nem navegação com a tela fechada.
  const envio = useEnvioComProgresso();
  const capaAtual = useImagemDaApi(`/rh/comunicados/${c?.id ?? 0}/capa`, !!c?.capa);

  const marca = (k: keyof typeof v) => (e: { target: { checked: boolean } }) =>
    setV((a) => ({ ...a, [k]: e.target.checked }));
  const texto = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((a) => ({ ...a, [k]: e.target.value }));

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    setErro(null);
    const dados = new FormData();
    dados.set('titulo', v.titulo);
    dados.set('tipo', v.tipo);
    dados.set('resumo', v.resumo);
    dados.set('corpoHtml', editor.current?.html() ?? '');
    dados.set('corpoTexto', '');
    dados.set('departamentoId', v.departamentoId);
    dados.set('validade', v.validade);
    if (v.fixar) dados.set('fixar', '1');
    if (v.portal) dados.set('portal', '1');
    if (v.enviarEmail) dados.set('enviarEmail', '1');
    if (publicado) {
      if (!v.despublicar) dados.set('publicarAgora', '1');
      if (v.despublicar) dados.set('despublicar', '1');
    } else if (v.publicarAgora) {
      dados.set('publicarAgora', '1');
    }
    if (v.removerCapa) dados.set('removerCapa', '1');
    if (v.removerAnexo) dados.set('removerAnexo', '1');
    const fCapa = capa.current?.files?.[0];
    const fAnexo = anexo.current?.files?.[0];
    if (fCapa) dados.set('capa', fCapa);
    if (fAnexo) dados.set('anexo', fAnexo);
    setEnviando(true);
    try {
      const r = c
        ? await envio.enviar('PUT', `/rh/comunicados/${c.id}`, RH.GravacaoParteC, dados)
        : await envio.enviar('POST', '/rh/comunicados', RH.GravacaoParteC, dados);
      await cliente.invalidateQueries({ queryKey: CHAVE_C.comunicados });
      if (!envio.viva.current) return;
      editor.current?.marcarLimpo();
      aviso.liberar();
      avisarRh('sucesso', r.mensagem, '/rh/comunicados');
      void navegar('/rh/comunicados');
    } catch (falha) {
      if (!envio.viva.current) return;
      setErro(
        falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO
          ? MC.envioCancelado
          : textoDoErro(falha),
      );
    } finally {
      if (envio.viva.current) setEnviando(false);
    }
  }

  return (
    <>
      <Cabecalho icone="bi-megaphone" titulo={c ? 'Editar Comunicado' : 'Novo Comunicado'}>
        <Link to="/rh/comunicados" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      <ErrosDoFormulario erro={erro} />
      <form onSubmit={(e) => void salvar(e)} aria-label={c ? 'Editar Comunicado' : 'Novo Comunicado'}>
        <div className="row g-3">
          <div className="col-lg-8">
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-9">
                    <label className="form-label required" htmlFor="com-titulo">
                      Título
                    </label>
                    <input
                      id="com-titulo"
                      type="text"
                      className="form-control"
                      required
                      maxLength={LC.caracteresTituloComunicado}
                      value={v.titulo}
                      onChange={texto('titulo')}
                    />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="com-tipo">
                      Tipo
                    </label>
                    <select id="com-tipo" className="form-select" value={v.tipo} onChange={texto('tipo')}>
                      {RH.TIPOS_COMUNICADO.map((t) => (
                        <option key={t} value={t}>
                          {RH.ROTULOS_TIPO_COMUNICADO[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor="com-resumo">
                      Resumo
                    </label>
                    <input
                      id="com-resumo"
                      type="text"
                      className="form-control"
                      maxLength={LC.caracteresResumoComunicado}
                      placeholder="Uma frase curta exibida na lista, na notificação e no e-mail"
                      value={v.resumo}
                      onChange={texto('resumo')}
                    />
                  </div>
                  <div className="col-12">
                    <span className="form-label required d-block" id="com-corpo-rotulo">
                      Corpo do comunicado
                    </span>
                    <EditorDeDocumento
                      ref={editor}
                      htmlInicial={c?.corpoHtml ?? ''}
                      fontes={['Arial']}
                      tamanhos={['12pt']}
                      folha={FOLHA}
                      fonte="Arial"
                      tamanho="12pt"
                      placeholder="Texto do comunicado"
                      rotulo="Corpo do comunicado"
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <i className="bi bi-image me-1" aria-hidden="true" /> Imagem de capa e anexo
              </div>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="com-capa">
                      Imagem de capa (JPG/PNG, até 5 MB)
                    </label>
                    <input
                      id="com-capa"
                      ref={capa}
                      type="file"
                      className="form-control"
                      accept=".jpg,.jpeg,.png"
                    />
                    {c?.capa && (
                      <div className="mt-2 d-flex align-items-center gap-3 flex-wrap">
                        {capaAtual && (
                          <img src={capaAtual} className="ann-cover-preview rh-capa-lista" alt="" />
                        )}
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            id="com-rm-capa"
                            checked={v.removerCapa}
                            onChange={marca('removerCapa')}
                          />
                          <label className="form-check-label" htmlFor="com-rm-capa">
                            Remover imagem atual
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="com-anexo">
                      Anexo (PDF, imagem, Word ou Excel, até 5 MB)
                    </label>
                    <input
                      id="com-anexo"
                      ref={anexo}
                      type="file"
                      className="form-control"
                      accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx"
                    />
                    {c?.anexo && (
                      <div className="mt-2 d-flex align-items-center gap-3 flex-wrap">
                        <a href={urlDoArquivoParteC('announcement', c.id)} target="_blank" rel="noopener">
                          <i className="bi bi-paperclip me-1" aria-hidden="true" />
                          {c.nomeAnexo || 'Anexo'}
                        </a>
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            id="com-rm-anexo"
                            checked={v.removerAnexo}
                            onChange={marca('removerAnexo')}
                          />
                          <label className="form-check-label" htmlFor="com-rm-anexo">
                            Remover anexo atual
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="col-lg-4">
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <i className="bi bi-people me-1" aria-hidden="true" /> Público e divulgação
              </div>
              <div className="card-body">
                <div className="mb-3">
                  <label className="form-label" htmlFor="com-departamento">
                    Departamento-alvo
                  </label>
                  <select
                    id="com-departamento"
                    className="form-select"
                    value={v.departamentoId}
                    onChange={texto('departamentoId')}
                  >
                    <option value="">Todos os departamentos</option>
                    <OpcoesDeDepartamento opcoes={opcoes} />
                  </select>
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="com-validade">
                    Validade (exibir até)
                  </label>
                  <input
                    id="com-validade"
                    type="date"
                    className="form-control"
                    min={LIMITES_DE_DATA.min}
                    max={LIMITES_DE_DATA.max}
                    value={v.validade}
                    onChange={texto('validade')}
                  />
                </div>
                <div className="form-check form-switch mb-2">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="com-fixar"
                    checked={v.fixar}
                    onChange={marca('fixar')}
                  />
                  <label className="form-check-label" htmlFor="com-fixar">
                    <i className="bi bi-pin me-1" aria-hidden="true" />
                    Fixar no topo
                  </label>
                </div>
                <div className="form-check form-switch mb-2">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="com-portal"
                    checked={v.portal}
                    onChange={marca('portal')}
                  />
                  <label className="form-check-label" htmlFor="com-portal">
                    <i className="bi bi-person-badge me-1" aria-hidden="true" />
                    Exibir na Minha Área (portal)
                  </label>
                </div>
                <div className="form-check form-switch mb-2">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="com-email"
                    checked={v.enviarEmail}
                    disabled={!!c?.enviadoEm}
                    onChange={marca('enviarEmail')}
                    aria-describedby="com-email-ajuda"
                  />
                  <label className="form-check-label" htmlFor="com-email">
                    <i className="bi bi-envelope me-1" aria-hidden="true" />
                    Enviar por e-mail ao publicar
                  </label>
                  {c?.enviadoEm ? (
                    <div className="form-text text-success" id="com-email-ajuda">
                      E-mails enfileirados em {dataHoraCurta(c.enviadoEm)}.
                    </div>
                  ) : (
                    <div className="form-text" id="com-email-ajuda">
                      Somente funcionários ativos do público-alvo com e-mail real.
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <i className="bi bi-send me-1" aria-hidden="true" /> Publicação
              </div>
              <div className="card-body">
                {publicado ? (
                  <>
                    <p className="small text-muted mb-2">Publicado em {dataHoraCurta(c?.publicadoEm)}.</p>
                    <div className="form-check mb-3">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id="com-despublicar"
                        checked={v.despublicar}
                        onChange={marca('despublicar')}
                      />
                      <label className="form-check-label" htmlFor="com-despublicar">
                        Voltar para rascunho (despublicar)
                      </label>
                    </div>
                  </>
                ) : (
                  <div className="form-check form-switch mb-3">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id="com-publicar"
                      checked={v.publicarAgora}
                      onChange={marca('publicarAgora')}
                      aria-describedby="com-publicar-ajuda"
                    />
                    <label className="form-check-label" htmlFor="com-publicar">
                      Publicar agora
                    </label>
                    <div className="form-text" id="com-publicar-ajuda">
                      Desmarque para salvar como rascunho.
                    </div>
                  </div>
                )}
                <div className="d-grid gap-2">
                  <button type="submit" className="btn btn-primary" disabled={enviando}>
                    <i className="bi bi-check-lg me-1" aria-hidden="true" />{' '}
                    {enviando ? 'Salvando…' : c ? 'Salvar alterações' : 'Salvar comunicado'}
                  </button>
                  <BarraDeEnvioC progresso={envio.progresso} aoCancelar={envio.cancelar} />
                  <Link to="/rh/comunicados" className="btn btn-outline-secondary">
                    Cancelar
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>
    </>
  );
}
