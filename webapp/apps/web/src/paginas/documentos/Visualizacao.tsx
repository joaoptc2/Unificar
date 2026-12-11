/**
 * Visualização de um documento — M/views/documents/view.php (D73–D82):
 * cabeçalho com o código, os selos, o quadro "Informações", a
 * pré-visualização do papel (documento do editor), a ciência (controlados),
 * o histórico de modificações, o arquivo ou o documento, as ações do fluxo
 * conforme o status e a permissão, a versão e o histórico de versões.
 *
 * As ações (enviar, aprovar, devolver, marcar revisado, ciência, remover)
 * mostram o aviso do PHP no topo desta mesma tela, como o redirecionamento
 * de volta à visualização; documento inexistente ou fora do escopo volta à
 * lista dos controlados com "Documento não encontrado." (D73).
 */
import { useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { avisarDocumentos, VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useChaveDoMenu } from '../../menus';
import { useTituloDaTela } from '../../titulo';
import {
  CHAVE,
  M,
  PaginaDeErroDoModulo,
  SeloSituacao,
  SeloStatus,
  dataBr,
  dataHoraBr,
  ouTraco,
  useDocumentos,
  vazio,
} from './comum';

const ICONES_CONF: Record<Documentos.Confidencialidade, string> = {
  public: 'bi-globe',
  internal: 'bi-building',
  restricted: 'bi-lock',
  confidential: 'bi-shield-lock',
};

const ICONES_HISTORICO: Record<string, [string, string]> = {
  created: ['bi-plus-circle', 'primary'],
  updated: ['bi-pencil', 'secondary'],
  status: ['bi-arrow-left-right', 'info'],
  version: ['bi-layers', 'warning'],
  ack_reset: ['bi-arrow-clockwise', 'warning'],
  acknowledged: ['bi-check2-circle', 'success'],
  reviewed: ['bi-clipboard-check', 'success'],
  deleted: ['bi-trash', 'danger'],
};

/** document_status_label(): o rótulo, ou o valor gravado quando não é um dos cinco. */
function rotuloDoStatus(s: string): string {
  return (Documentos.ROTULOS_STATUS_DOCUMENTO as Record<string, string>)[s] ?? s;
}

export function chaveDoDetalhe(id: number) {
  return [...CHAVE, 'documento', id] as const;
}

export function Visualizacao() {
  const { pode } = useDocumentos();
  const id = Number(useParams().id);
  const valido = Number.isInteger(id) && id > 0;
  const consulta = useQuery({
    queryKey: chaveDoDetalhe(id),
    queryFn: () => api.get(`/documentos/documentos/${id}`, Documentos.DetalheDocumento),
    enabled: valido && pode('documents.view'),
    retry: false,
  });
  const doc = consulta.data?.documento;
  useTituloDaTela(doc?.titulo);
  useChaveDoMenu(doc ? (doc.controlado ? 'documents' : 'documents-uncontrolled') : null);

  if (!pode('documents.view')) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;
  if (!valido || (consulta.error instanceof ErroDaApi && consulta.error.status === 404)) {
    return (
      <VoltarComAviso
        documentos
        tipo="erro"
        texto={M.documentoNaoEncontrado}
        para="/documentos/controlados"
      />
    );
  }
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  if (consulta.isPending) return <Carregando />;
  return <Detalhe dados={consulta.data} />;
}

function Detalhe({ dados }: { dados: Documentos.DetalheDocumento }) {
  const { pode } = useDocumentos();
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const idHistorico = useId();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const d = dados.documento;
  const ciencia = dados.ciencia;
  const editor = d.origem === 'editor';
  const lista = d.controlado ? '/documentos/controlados' : '/documentos/nao-controlados';
  const papel = `/documentos/${d.id}/papel`;
  const download = `${PREFIXO_API}/documentos/documentos/${d.id}/arquivo`;
  const aqui = `/documentos/${d.id}`;

  async function agir(caminho: string, falha: string) {
    if (ocupado) return;
    setOcupado(caminho);
    try {
      const r = await api.post(`/documentos/documentos/${d.id}/${caminho}`, Documentos.AcaoFluxoResposta);
      avisarDocumentos(r.tipo, r.mensagem, aqui);
    } catch (e) {
      if (e instanceof ErroDaApi && e.status === 404) {
        avisarDocumentos('erro', e.message, '/documentos/controlados');
        await navegar('/documentos/controlados');
      } else if (e instanceof ErroDaApi && e.codigo === 'nao_controlado') {
        avisarDocumentos('aviso', e.message, aqui);
      } else {
        avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : falha, aqui);
      }
    } finally {
      setOcupado(null);
      window.scrollTo(0, 0);
      await cliente.invalidateQueries({ queryKey: CHAVE });
    }
  }

  async function remover() {
    if (!window.confirm(M.confirmarRemoverDocumento)) return;
    setOcupado('remover');
    try {
      const r = await api.excluir(`/documentos/documentos/${d.id}`, Documentos.ExclusaoDocumentoResposta);
      const destino =
        r.destino === 'nao_controlados' ? '/documentos/nao-controlados' : '/documentos/controlados';
      avisarDocumentos('sucesso', r.mensagem, destino);
      await navegar(destino);
      cliente.removeQueries({ queryKey: chaveDoDetalhe(d.id) });
      await cliente.invalidateQueries({ queryKey: CHAVE });
    } catch (e) {
      avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : M.erroRemoverDocumento, aqui);
      setOcupado(null);
      window.scrollTo(0, 0);
    }
  }

  const anteriores = ciencia?.ciclosAnteriores ?? [];

  return (
    <>
      <div className="page-header">
        <h1 className="doc-quebra">
          {!vazio(d.codigo) && (
            <>
              <small className="text-muted me-1">{d.codigo}</small>{' '}
            </>
          )}
          <i
            className={`bi ${editor ? 'bi-file-earmark-richtext' : 'bi-file-earmark-text'} me-2`}
            aria-hidden="true"
          />
          {d.titulo}
        </h1>
        <div className="d-flex gap-2 flex-wrap">
          {editor ? (
            <Link to={papel} target="_blank" className="btn btn-success btn-sm">
              <i className="bi bi-printer me-1" aria-hidden="true" />
              Imprimir / PDF
            </Link>
          ) : (
            d.arquivo && (
              <a href={download} className="btn btn-success btn-sm">
                <i className="bi bi-download me-1" aria-hidden="true" />
                Baixar
              </a>
            )
          )}
          {pode('documents.edit') && (
            <Link to={`/documentos/${d.id}/editar`} className="btn btn-warning btn-sm">
              <i className="bi bi-pencil me-1" aria-hidden="true" />
              Editar
            </Link>
          )}
          <Link to={lista} className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" />
            Voltar
          </Link>
        </div>
      </div>

      <div className="d-flex gap-2 mb-3 flex-wrap" aria-label="Situação do documento">
        <span className={`badge ${d.controlado ? 'bg-primary' : 'bg-secondary'}`}>
          <i className={`bi ${d.controlado ? 'bi-shield-check' : 'bi-archive'} me-1`} aria-hidden="true" />
          {d.controlado ? 'Controlado' : 'Não controlado'}
        </span>
        {d.controlado && (
          <>
            <SeloStatus status={d.status} />
            <SeloSituacao dias={d.diasParaVencer} />
          </>
        )}
        <span className="badge bg-light text-dark">
          <i className={`bi ${ICONES_CONF[d.confidencialidade]} me-1`} aria-hidden="true" />
          {Documentos.ROTULOS_CONFIDENCIALIDADE[d.confidencialidade]}
        </span>
        <span className="badge bg-light text-dark">
          <i className={`bi ${editor ? 'bi-pencil-square' : 'bi-upload'} me-1`} aria-hidden="true" />
          {editor ? 'Escrito no sistema' : 'Arquivo enviado'}
        </span>
        {d.revisaoPendente && (
          <span className="badge bg-warning text-dark">
            <i className="bi bi-arrow-repeat me-1" aria-hidden="true" />
            Revisão pendente
          </span>
        )}
      </div>

      <div className="row g-3">
        <div className="col-lg-8">
          <section className="card border-0 shadow-sm mb-3" aria-labelledby="doc-info-titulo">
            <div className="card-header bg-white fw-semibold" id="doc-info-titulo">
              <i className="bi bi-info-circle me-1" aria-hidden="true" />
              Informações
            </div>
            <div className="card-body">
              <table className="table table-borderless table-sm mb-0 doc-tabela-informacoes">
                <tbody>
                  <tr>
                    <th scope="row" className="text-muted">
                      Categoria
                    </th>
                    <td>
                      <span className="badge bg-secondary doc-selo-quebra">{d.categoria}</span>
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="text-muted">
                      Setor
                    </th>
                    <td>{ouTraco(d.setor)}</td>
                  </tr>
                  <tr>
                    <th scope="row" className="text-muted">
                      Responsável
                    </th>
                    <td>{ouTraco(d.responsavel)}</td>
                  </tr>
                  {d.controlado && (
                    <>
                      {!vazio(d.orgaoEmissor) && (
                        <tr>
                          <th scope="row" className="text-muted">
                            Órgão emissor
                          </th>
                          <td>{d.orgaoEmissor}</td>
                        </tr>
                      )}
                      {!vazio(d.baseLegal) && (
                        <tr>
                          <th scope="row" className="text-muted">
                            Base legal
                          </th>
                          <td>{d.baseLegal}</td>
                        </tr>
                      )}
                      <tr>
                        <th scope="row" className="text-muted">
                          Validade
                        </th>
                        <td>
                          {dataBr(d.validade)}
                          {d.validade && (
                            <small className="text-muted"> (aviso {d.avisoDias} dias antes)</small>
                          )}
                        </td>
                      </tr>
                      {d.proximaRevisao && (
                        <tr>
                          <th scope="row" className="text-muted">
                            Próxima revisão
                          </th>
                          <td>
                            {dataBr(d.proximaRevisao)}{' '}
                            <small className="text-muted">(a cada {d.revisaoMeses} meses)</small>
                          </td>
                        </tr>
                      )}
                      {d.aprovadoPor && (
                        <tr>
                          <th scope="row" className="text-muted">
                            Aprovado por
                          </th>
                          <td>
                            {d.aprovadoPor} em {dataHoraBr(d.aprovadoEm)}
                          </td>
                        </tr>
                      )}
                    </>
                  )}
                  {editor && (
                    <tr>
                      <th scope="row" className="text-muted">
                        Layout / fonte
                      </th>
                      <td className="small">
                        {d.layout ?? 'Layout padrão'}
                        {d.capa && ` · capa: ${d.capa}`}
                        {(!vazio(d.fonte) || !vazio(d.tamanho)) &&
                          ` · ${`${d.fonte ?? ''} ${d.tamanho ?? ''}`.trim()}`}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <th scope="row" className="text-muted">
                      Cadastrado por
                    </th>
                    <td>
                      {d.criadoPor ?? '—'} em {dataHoraBr(d.criadoEm)}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="text-muted">
                      Atualizado em
                    </th>
                    <td>{dataHoraBr(d.atualizadoEm)}</td>
                  </tr>
                  {!vazio(d.observacoes) && (
                    <tr>
                      <th scope="row" className="text-muted">
                        Observações
                      </th>
                      <td className="doc-observacoes-completas">{d.observacoes}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {editor && (
            <section className="card border-0 shadow-sm mb-3" aria-labelledby="doc-previa-titulo">
              <div className="card-header bg-white fw-semibold d-flex flex-wrap gap-2 justify-content-between align-items-center">
                <span id="doc-previa-titulo">
                  <i className="bi bi-file-earmark-richtext me-1" aria-hidden="true" />
                  Pré-visualização (v{d.versaoAtual})
                </span>
                <Link to={papel} target="_blank" className="btn btn-sm btn-outline-success">
                  <i className="bi bi-printer me-1" aria-hidden="true" />
                  Abrir para imprimir / PDF
                </Link>
              </div>
              <div className="card-body p-0">
                <iframe
                  // Documento alterado (versão, data): o quadro recarrega o papel.
                  key={`${d.versaoAtual}:${d.atualizadoEm}`}
                  src={`${PREFIXO_API}/documentos/documentos/${d.id}/papel/pagina`}
                  title="Pré-visualização do documento"
                  className="doc-preview-frame"
                  loading="lazy"
                />
              </div>
            </section>
          )}

          {d.controlado && ciencia && (
            <section className="card border-0 shadow-sm mb-3" aria-labelledby="doc-ciencia-titulo">
              <div className="card-header bg-white fw-semibold d-flex flex-wrap justify-content-between align-items-center gap-2">
                <span id="doc-ciencia-titulo">
                  <i className="bi bi-check2-square me-1" aria-hidden="true" />
                  Ciência do documento{' '}
                  <span
                    className="badge bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle align-middle"
                    title="As confirmações valem para o ciclo atual; mudar o status abre um ciclo novo"
                  >
                    ciclo {ciencia.ciclo}
                  </span>
                </span>
                <span className="badge bg-primary">{ciencia.confirmacoes.length} leitura(s) neste ciclo</span>
              </div>
              <div className="card-body">
                {!ciencia.euConfirmei && pode('documents.acknowledge') ? (
                  <div className="mb-3">
                    <button
                      type="button"
                      className="btn btn-outline-primary btn-sm"
                      disabled={ocupado !== null}
                      onClick={() => void agir('ciencia', M.erroCiencia)}
                    >
                      <i className="bi bi-check2-circle me-1" aria-hidden="true" />
                      Confirmar que li este documento
                    </button>
                  </div>
                ) : (
                  ciencia.euConfirmei && (
                    <div className="alert alert-success py-2 mb-3 small">
                      <i className="bi bi-check-circle me-1" aria-hidden="true" />
                      Você já confirmou ciência deste documento.
                    </div>
                  )
                )}

                {d.cienciaRedefinidaEm && (
                  <p className="small text-muted mb-3">
                    <i className="bi bi-arrow-clockwise me-1" aria-hidden="true" />
                    As confirmações foram redefinidas em {dataHoraBr(d.cienciaRedefinidaEm)} — o documento
                    mudou desde a última leitura. O que foi confirmado antes continua guardado no histórico
                    abaixo.
                  </p>
                )}

                {ciencia.confirmacoes.length > 0 ? (
                  <div className="table-responsive">
                    <table className="table table-sm mb-0 tabela-empilhada">
                      <caption className="visually-hidden">Leituras confirmadas neste ciclo</caption>
                      <thead>
                        <tr>
                          <th scope="col">Usuário</th>
                          <th scope="col">Data</th>
                          <th scope="col" className="text-center">
                            Versão
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {ciencia.confirmacoes.map((c, i) => (
                          <tr key={i}>
                            <td className="small" data-rotulo="Usuário">
                              {c.usuario}
                            </td>
                            <td className="small text-muted" data-rotulo="Data">
                              {dataHoraBr(c.em)}
                            </td>
                            <td className="small text-muted text-center" data-rotulo="Versão">
                              v{c.versao ?? 1}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="small text-muted mb-0">
                    <i className="bi bi-hourglass me-1" aria-hidden="true" />
                    Ninguém confirmou leitura neste ciclo ainda.
                  </p>
                )}

                {anteriores.length > 0 && (
                  <div className="mt-3">
                    <button
                      className="btn btn-link btn-sm p-0 text-decoration-none"
                      type="button"
                      aria-expanded={historicoAberto}
                      aria-controls={idHistorico}
                      onClick={() => setHistoricoAberto((v) => !v)}
                    >
                      <i className="bi bi-clock-history me-1" aria-hidden="true" />
                      Histórico de ciências anteriores ({ciencia.ciclosAnterioresTotal} ciclo(s))
                    </button>
                    <div className="mt-2" id={idHistorico} hidden={!historicoAberto}>
                      {ciencia.confirmacoesAnterioresTotal >
                        Documentos.LIMITE_CIENCIAS_ANTERIORES_NA_TELA && (
                        // v3-carga_pdf-04 (X22): o PHP lista todas; aqui, só as mais recentes.
                        <p className="small text-muted mb-2" data-testid="ciencias-cortadas">
                          <i className="bi bi-info-circle me-1" aria-hidden="true" />
                          Mostrando as {Documentos.LIMITE_CIENCIAS_ANTERIORES_NA_TELA} confirmações mais
                          recentes de {ciencia.confirmacoesAnterioresTotal}.
                        </p>
                      )}
                      {anteriores.map((ciclo) => (
                        <div className="border rounded p-2 mb-2" key={ciclo.ciclo}>
                          <div className="small fw-semibold mb-1">
                            Ciclo {ciclo.ciclo}{' '}
                            <span className="text-muted fw-normal">
                              — {ciclo.confirmacoes.length} leitura(s)
                            </span>
                          </div>
                          <table className="table table-sm table-borderless mb-0">
                            <tbody>
                              {ciclo.confirmacoes.map((c, i) => (
                                <tr key={i}>
                                  <td className="small py-1">{c.usuario}</td>
                                  <td className="small text-muted py-1">{dataHoraBr(c.em)}</td>
                                  <td className="small text-muted py-1 text-end">
                                    v{c.versao ?? 1}
                                    {c.status && ` · ${rotuloDoStatus(c.status)}`}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          <section className="card border-0 shadow-sm mb-3" aria-labelledby="doc-historico-titulo">
            <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
              <span id="doc-historico-titulo">
                <i className="bi bi-clock-history me-1" aria-hidden="true" />
                Histórico de modificações
              </span>
              <span className="badge bg-secondary">{dados.linhaDoTempo.length} registro(s)</span>
            </div>
            <div className="card-body">
              {dados.linhaDoTempo.length === 0 ? (
                <p className="small text-muted mb-0">
                  Nenhuma modificação registrada ainda. O histórico começa a partir desta versão do sistema.
                </p>
              ) : (
                <ol className="list-unstyled mb-0 doc-timeline">
                  {dados.linhaDoTempo.map((h) => {
                    const [icone, cor] = ICONES_HISTORICO[h.evento] ?? ['bi-dot', 'secondary'];
                    const campos = h.detalhes ? Object.entries(h.detalhes) : [];
                    return (
                      <li className="d-flex gap-2 pb-3" key={h.id}>
                        <div className="flex-shrink-0">
                          <span className={`badge rounded-pill text-bg-${cor}`}>
                            <i className={`bi ${icone}`} aria-hidden="true" />
                          </span>
                        </div>
                        <div className="flex-grow-1 small doc-quebra">
                          <div className="fw-semibold">{vazio(h.resumo) ? h.evento : h.resumo}</div>
                          <div className="text-muted">
                            {dataHoraBr(h.em)}
                            {h.usuario && ` · ${h.usuario}`}
                            {h.versao ? ` · v${h.versao}` : ''}
                            {h.ciclo ? ` · ciclo ${h.ciclo}` : ''}
                          </div>
                          {campos.length > 0 && (
                            <ul className="text-muted mb-0 mt-1 ps-3">
                              {campos.map(([campo, v]) => (
                                <li key={campo}>
                                  <strong>{campo}:</strong>{' '}
                                  {v !== null && typeof v === 'object' ? (
                                    <>
                                      <span className="text-decoration-line-through">{ouTraco(v.de)}</span> →{' '}
                                      {ouTraco(v.para)}
                                    </>
                                  ) : // is_scalar() ? valor : json_encode(): nulo vira "null", lógico vira "1" ou "".
                                  v === null ? (
                                    'null'
                                  ) : v === true ? (
                                    '1'
                                  ) : v === false ? (
                                    ''
                                  ) : (
                                    String(v)
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </section>
        </div>

        <div className="col-lg-4">
          <section className="card border-0 shadow-sm mb-3" aria-labelledby="doc-arquivo-titulo">
            <div className="card-header bg-white fw-semibold" id="doc-arquivo-titulo">
              <i className="bi bi-paperclip me-1" aria-hidden="true" />
              {editor ? 'Documento' : 'Arquivo'}
            </div>
            <div className="card-body text-center">
              {editor ? (
                <>
                  <i className="bi bi-file-earmark-richtext display-4 text-primary" aria-hidden="true" />
                  <p className="mb-1 fw-semibold mt-2">Escrito no sistema</p>
                  <small className="text-muted">Impressão/PDF com o layout do hospital</small>
                  <div className="mt-3 d-flex flex-column gap-2">
                    <Link to={papel} target="_blank" className="btn btn-outline-primary btn-sm">
                      <i className="bi bi-eye me-1" aria-hidden="true" />
                      Visualizar
                    </Link>
                    {pode('documents.export') && (
                      <Link to={`${papel}?imprimir=1`} target="_blank" className="btn btn-success btn-sm">
                        <i className="bi bi-printer me-1" aria-hidden="true" />
                        Imprimir / PDF
                      </Link>
                    )}
                  </div>
                </>
              ) : d.arquivo?.nome ? (
                <>
                  <i
                    className={`bi ${Documentos.iconeDoArquivo(d.arquivo?.extensao)} display-4`}
                    aria-hidden="true"
                  />
                  <p className="mb-1 fw-semibold mt-2 doc-quebra">{d.arquivo?.nome}</p>
                  <small className="text-muted">{Documentos.formatarBytes(d.arquivo?.tamanho ?? 0)}</small>
                  <div className="mt-3">
                    <a href={download} className="btn btn-outline-primary btn-sm">
                      <i className="bi bi-download me-1" aria-hidden="true" />
                      Baixar
                    </a>
                  </div>
                </>
              ) : (
                <>
                  <i className="bi bi-file-earmark-x display-4 text-muted" aria-hidden="true" />
                  <p className="text-muted mb-0 mt-2 small">Nenhum arquivo anexado</p>
                </>
              )}
            </div>
          </section>

          <section className="card border-0 shadow-sm mb-3" aria-labelledby="doc-acoes-titulo">
            <div className="card-header bg-white fw-semibold" id="doc-acoes-titulo">
              <i className="bi bi-gear me-1" aria-hidden="true" />
              Ações
            </div>
            <div className="card-body d-flex flex-column gap-2">
              {d.controlado ? (
                <>
                  {d.status === 'draft' && pode('documents.create') && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm w-100"
                      disabled={ocupado !== null}
                      onClick={() => void agir('enviar-para-revisao', M.erroEnviarRevisao)}
                    >
                      <i className="bi bi-send me-1" aria-hidden="true" />
                      Enviar para revisão
                    </button>
                  )}
                  {d.status === 'pending_review' && pode('documents.approve') && (
                    <>
                      <button
                        type="button"
                        className="btn btn-success btn-sm w-100"
                        disabled={ocupado !== null}
                        onClick={() => void agir('aprovar', M.erroAprovar)}
                      >
                        <i className="bi bi-check-lg me-1" aria-hidden="true" />
                        Aprovar
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline-warning btn-sm w-100"
                        disabled={ocupado !== null}
                        onClick={() => void agir('devolver', M.erroRejeitar)}
                      >
                        <i className="bi bi-arrow-return-left me-1" aria-hidden="true" />
                        Devolver para rascunho
                      </button>
                    </>
                  )}
                  {d.revisaoPendente && pode('documents.approve') && (
                    <button
                      type="button"
                      className="btn btn-info text-white btn-sm w-100"
                      disabled={ocupado !== null}
                      onClick={() => void agir('marcar-revisado', M.erroRevisao)}
                    >
                      <i className="bi bi-arrow-repeat me-1" aria-hidden="true" />
                      Marcar como revisado
                    </button>
                  )}
                </>
              ) : (
                <p className="small text-muted mb-0">
                  <i className="bi bi-info-circle me-1" aria-hidden="true" />
                  Documento não controlado: sem fluxo de aprovação, revisão ou ciência.
                </p>
              )}
              {pode('documents.edit') && (
                <Link to={`/documentos/${d.id}/editar`} className="btn btn-warning btn-sm w-100">
                  <i className="bi bi-pencil me-1" aria-hidden="true" />
                  Editar
                </Link>
              )}
              {pode('documents.delete') && (
                <button
                  type="button"
                  className="btn btn-outline-danger btn-sm w-100"
                  disabled={ocupado !== null}
                  onClick={() => void remover()}
                >
                  <i className="bi bi-trash me-1" aria-hidden="true" />
                  Remover
                </button>
              )}
            </div>
          </section>

          <section className="card border-0 shadow-sm" aria-labelledby="doc-versao-titulo">
            <div className="card-header bg-white fw-semibold" id="doc-versao-titulo">
              <i className="bi bi-clock-history me-1" aria-hidden="true" />
              Versão v{d.versaoAtual}
            </div>
            {dados.versoesTotal === 0 && (
              <div className="card-body small text-muted">
                <i className="bi bi-info-circle me-1" aria-hidden="true" />
                Ao editar, a versão anterior é salva automaticamente.
              </div>
            )}
          </section>
        </div>
      </div>

      {dados.versoes.length > 0 && (
        <section className="card border-0 shadow-sm mt-3" aria-labelledby="doc-versoes-titulo">
          <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
            <span id="doc-versoes-titulo">
              <i className="bi bi-clock-history me-1" aria-hidden="true" />
              Histórico de versões
            </span>
            <span className="badge bg-secondary">{dados.versoesTotal} versões anteriores</span>
          </div>
          <div className="card-body p-0">
            {dados.versoesTotal > dados.versoes.length && (
              // carga2-01 (X21): o PHP lista todas; aqui, só as mais recentes.
              <p className="small text-muted px-3 pt-2 mb-1" data-testid="versoes-cortadas">
                <i className="bi bi-info-circle me-1" aria-hidden="true" />
                Mostrando as {dados.versoes.length} versões mais recentes de {dados.versoesTotal}.
              </p>
            )}
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Histórico de versões</caption>
                <thead>
                  <tr>
                    <th scope="col">Versão</th>
                    {d.controlado && <th scope="col">Validade</th>}
                    <th scope="col">Conteúdo</th>
                    <th scope="col">Por</th>
                    <th scope="col">Data</th>
                    <th scope="col">Notas</th>
                    <th scope="col" className="text-end">
                      Ação
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dados.versoes.map((v) => (
                    <tr key={v.id}>
                      <td data-rotulo="Versão">
                        <span className="badge bg-light text-dark">v{v.versao}</span>
                      </td>
                      {d.controlado && (
                        <td className="small" data-rotulo="Validade">
                          {dataBr(v.validade)}
                        </td>
                      )}
                      <td className="small doc-quebra" data-rotulo="Conteúdo">
                        {v.editor ? (
                          <>
                            <i className="bi bi-file-earmark-richtext text-primary me-1" aria-hidden="true" />
                            Editor
                            {!vazio(v.fonte) && (
                              <small className="text-muted">
                                {' '}
                                ({v.fonte} {v.tamanho ?? ''})
                              </small>
                            )}
                          </>
                        ) : (
                          ouTraco(v.nomeArquivo)
                        )}
                      </td>
                      <td className="small" data-rotulo="Por">
                        {v.por ?? '—'}
                      </td>
                      <td className="small text-muted" data-rotulo="Data">
                        {dataHoraBr(v.em)}
                      </td>
                      <td className="small text-muted doc-quebra" data-rotulo="Notas">
                        {ouTraco(v.notas)}
                      </td>
                      <td className="text-end text-nowrap acoes">
                        {v.editor && (
                          <Link
                            to={`${papel}?versao=${v.versao}`}
                            target="_blank"
                            className="btn btn-outline-primary btn-action me-1"
                            title="Visualizar / imprimir esta versão"
                            aria-label={`Visualizar / imprimir a versão v${v.versao}`}
                          >
                            <i className="bi bi-printer" aria-hidden="true" />
                          </Link>
                        )}
                        {v.temArquivo && (
                          <a
                            href={`${PREFIXO_API}/documentos/documentos/${d.id}/versoes/${v.id}/arquivo`}
                            className="btn btn-outline-primary btn-action"
                            title="Baixar arquivo desta versão"
                            aria-label={`Baixar o arquivo da versão v${v.versao}`}
                          >
                            <i className="bi bi-download" aria-hidden="true" />
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
