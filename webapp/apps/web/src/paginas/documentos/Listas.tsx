/**
 * Listas de documentos controlados e não controlados —
 * M/views/documents/index.php e uncontrolled.php (D19–D30): filtros na URL
 * (voltar e recarregar repetem o filtro, como o GET do PHP), 20 por página,
 * CSV com os filtros da tela (documents.export), ações por permissão e, nos
 * não controlados, "Remover" com a confirmação do PHP. No celular, cada linha
 * vira um cartão com o rótulo da coluna (sem rolagem lateral da página).
 */
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { avisarDocumentos } from '../../avisos';
import { useConferirFoco } from './SeletorDeSetor';
import { useTituloDaTela } from '../../titulo';
import {
  CHAVE,
  FalhaNaLista,
  IconeDoDocumento,
  M,
  PaginaDeErroDoModulo,
  Paginacao,
  SeloSituacao,
  SeloStatus,
  dataBr,
  dataHoraBr,
  ouTraco,
  useDocumentos,
  vazio,
} from './comum';

type Tipo = 'controlados' | 'nao-controlados';

/** Os parâmetros que a tela põe na URL (os nomes do app novo, §3.5). */
function lerFiltros(params: URLSearchParams) {
  return {
    filtro: params.get('filtro') ?? 'all',
    status: params.get('status') ?? '',
    categoria: params.get('categoria') ?? '',
    busca: params.get('busca') ?? '',
    pagina: params.get('pagina') ?? '1',
  };
}

function consultaDe(tipo: Tipo, f: ReturnType<typeof lerFiltros>, comPagina: boolean): string {
  const q = new URLSearchParams();
  if (tipo === 'controlados') {
    if (f.filtro !== 'all') q.set('filtro', f.filtro);
    if (f.status !== '') q.set('status', f.status);
  }
  if (f.categoria !== '') q.set('categoria', f.categoria);
  if (f.busca !== '') q.set('busca', f.busca);
  if (comPagina && f.pagina !== '1') q.set('pagina', f.pagina);
  return q.toString();
}

export function ListaControlados() {
  return <Lista tipo="controlados" />;
}

export function ListaNaoControlados() {
  return <Lista tipo="nao-controlados" />;
}

/** O formulário de filtros: o GET do PHP só aplica no "Filtrar". */
function PainelDeFiltros({
  controlados,
  inicial,
  categorias,
  aplicar,
}: {
  controlados: boolean;
  inicial: ReturnType<typeof lerFiltros>;
  categorias: string[] | undefined;
  aplicar: (q: URLSearchParams) => void;
}) {
  const [filtro, setFiltro] = useState(inicial.filtro);
  const [status, setStatus] = useState(inicial.status);
  const [categoria, setCategoria] = useState(inicial.categoria);
  const [busca, setBusca] = useState(inicial.busca);

  function filtrar(e: FormEvent) {
    e.preventDefault();
    const q = new URLSearchParams();
    if (controlados) {
      q.set('filtro', filtro);
      if (status !== '') q.set('status', status);
    }
    if (categoria !== '') q.set('categoria', categoria);
    if (busca.trim() !== '') q.set('busca', busca);
    aplicar(q);
  }

  return (
    <div className="filter-panel">
      <form className="row g-2 align-items-end" role="search" aria-label="Filtros" onSubmit={filtrar}>
        {controlados && (
          <>
            <div className="col-6 col-md-2">
              <label className="form-label" htmlFor="doc-filtro-validade">
                Validade
              </label>
              <select
                id="doc-filtro-validade"
                className="form-select form-select-sm"
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
              >
                <option value="all">Todos</option>
                <option value="valid">Válidos</option>
                <option value="expiring">Vencendo</option>
                <option value="expired">Vencidos</option>
                <option value="review_pending">Revisão pendente</option>
              </select>
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label" htmlFor="doc-filtro-status">
                Status
              </label>
              <select
                id="doc-filtro-status"
                className="form-select form-select-sm"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">Todos</option>
                <option value="draft">Rascunho</option>
                <option value="pending_review">Em revisão</option>
                <option value="approved">Aprovado</option>
                <option value="archived">Arquivado</option>
              </select>
            </div>
          </>
        )}
        <div className={controlados ? 'col-12 col-md-2' : 'col-12 col-md-3'}>
          <label className="form-label" htmlFor="doc-filtro-categoria">
            Categoria
          </label>
          <select
            id="doc-filtro-categoria"
            className="form-select form-select-sm"
            value={categoria}
            onChange={(e) => setCategoria(e.target.value)}
          >
            <option value="">Todas</option>
            {(categorias ?? []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
            {categoria !== '' && categorias && !categorias.includes(categoria) && (
              <option value={categoria}>{categoria}</option>
            )}
          </select>
        </div>
        <div className={controlados ? 'col-12 col-md-4' : 'col-12 col-md-7'}>
          <label className="form-label" htmlFor="doc-filtro-busca">
            Buscar
          </label>
          <input
            id="doc-filtro-busca"
            type="text"
            className="form-control form-control-sm"
            placeholder="Título, código, responsável..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <div className="col-12 col-md-2">
          <button type="submit" className="btn btn-outline-primary btn-sm w-100">
            <i className="bi bi-search me-1" aria-hidden="true" />
            Filtrar
          </button>
        </div>
      </form>
    </div>
  );
}

function Lista({ tipo }: { tipo: Tipo }) {
  const { pode } = useDocumentos();
  const controlados = tipo === 'controlados';
  useTituloDaTela(controlados ? 'Documentos controlados' : 'Documentos não controlados');
  const [params, setParams] = useSearchParams();
  const f = lerFiltros(params);
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const [baixandoCsv, setBaixandoCsv] = useState(false);
  const [removendo, setRemovendo] = useState<number | null>(null);

  const qs = consultaDe(tipo, f, true);
  const lista = useQuery({
    queryKey: [...CHAVE, tipo, qs],
    queryFn: () => api.get(`/documentos/${tipo}${qs ? `?${qs}` : ''}`, Documentos.ListaDocumentosResposta),
    enabled: pode('documents.view'),
    placeholderData: keepPreviousData,
  });
  // web-03: o foco aplicado pelo servidor manda no seletor do topo.
  useConferirFoco(lista.isPlaceholderData ? undefined : lista.data?.setorEmFocoId);
  // web-05: enquanto a busca nova não chega, a tabela mostra a anterior marcada como ocupada.
  const atualizando = lista.isPlaceholderData;

  if (!pode('documents.view')) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;

  async function baixarCsv() {
    setBaixandoCsv(true);
    try {
      const q = consultaDe(tipo, f, false);
      await api.baixar(
        `/documentos/${tipo}/csv${q ? `?${q}` : ''}`,
        controlados ? 'documentos_controlados.csv' : 'documentos_nao_controlados.csv',
        'text/csv',
      );
    } catch (e) {
      avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : M.erroExportar);
    } finally {
      setBaixandoCsv(false);
    }
  }

  async function remover(d: Documentos.ItemListaDocumento) {
    if (!window.confirm(M.confirmarRemoverDocumento)) return;
    setRemovendo(d.id);
    try {
      const r = await api.excluir(`/documentos/documentos/${d.id}`, Documentos.ExclusaoDocumentoResposta);
      const destino =
        r.destino === 'nao_controlados' ? '/documentos/nao-controlados' : '/documentos/controlados';
      avisarDocumentos('sucesso', r.mensagem, destino);
      await cliente.invalidateQueries({ queryKey: CHAVE });
      await navegar(destino);
    } catch (e) {
      avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : M.erroRemoverDocumento);
      await cliente.invalidateQueries({ queryKey: CHAVE });
    } finally {
      setRemovendo(null);
    }
  }

  const dados = lista.data;
  const semItens = dados !== undefined && dados.itens.length === 0;
  const novo = controlados ? '/documentos/novo' : '/documentos/novo?tipo=nao-controlado';
  const titulo = controlados ? 'Documentos controlados' : 'Documentos não controlados';
  const icone = controlados ? 'bi-folder2-open' : 'bi-archive';

  return (
    <>
      <div className="page-header">
        <h1>
          <i className={`bi ${icone} me-2`} aria-hidden="true" />
          {titulo}
        </h1>
        <div className="d-flex gap-2">
          {pode('documents.export') && (
            <button
              type="button"
              className="btn btn-outline-primary btn-sm"
              disabled={baixandoCsv}
              onClick={() => void baixarCsv()}
            >
              {baixandoCsv ? (
                <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
              ) : (
                <i className="bi bi-download me-1" aria-hidden="true" />
              )}
              CSV
            </button>
          )}
          {pode('documents.create') && (
            <Link to={novo} className="btn btn-primary btn-sm">
              <i className="bi bi-plus-lg me-1" aria-hidden="true" />
              Novo documento
            </Link>
          )}
        </div>
      </div>

      {controlados ? (
        <p className="text-muted small mb-3">
          <i className="bi bi-shield-check me-1" aria-hidden="true" />
          Documentos com controle de validade, revisão periódica, aprovação e ciência. Os documentos apenas
          armazenados ficam em <Link to="/documentos/nao-controlados">Documentos não controlados</Link>.
        </p>
      ) : (
        <p className="text-muted small mb-3">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          Documentos apenas armazenados para acesso fácil (manuais, materiais de apoio, formulários,
          comunicados): sem validade, sem fluxo de aprovação e sem avisos de vencimento.
        </p>
      )}

      {/* Remontado a cada mudança da URL (voltar/avançar do navegador repõe os campos). */}
      <PainelDeFiltros
        key={params.toString()}
        controlados={controlados}
        inicial={f}
        categorias={dados?.categorias}
        aplicar={setParams}
      />

      <div className="card border-0 shadow-sm">
        <div
          className={`card-body p-0${atualizando ? ' doc-lista-atualizando' : ''}`}
          aria-busy={lista.isPending || atualizando}
        >
          {atualizando && (
            <div className="text-muted small px-3 py-2 border-bottom" role="status">
              <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
              Atualizando…
            </div>
          )}
          {lista.isPending && (
            <div className="text-center text-muted py-5" role="status">
              <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
              Carregando…
            </div>
          )}
          {lista.isError && (
            <FalhaNaLista
              mensagem={
                lista.error instanceof ErroDaApi
                  ? lista.error.message
                  : 'Não foi possível carregar os documentos.'
              }
              tentar={() => void lista.refetch()}
            />
          )}
          {semItens && (
            <div className="text-center py-5">
              <i className={`bi ${icone} display-1 text-muted`} aria-hidden="true" />
              <p className="text-muted mt-2">
                {controlados
                  ? M.listaControladosVazia(dados.comSetorEmFoco)
                  : M.listaNaoControladosVazia(dados.comSetorEmFoco)}
              </p>
              {pode('documents.create') && (
                <Link to={novo} className="btn btn-sm btn-primary">
                  <i className="bi bi-plus-lg me-1" aria-hidden="true" />
                  Cadastrar
                </Link>
              )}
            </div>
          )}
          {dados && dados.itens.length > 0 && (
            <div className="table-responsive">
              <table className="table table-sm table-hover align-middle mb-0 tabela-empilhada">
                <caption className="visually-hidden">{titulo}</caption>
                <thead>
                  <tr>
                    <th scope="col">Documento</th>
                    <th scope="col">Categoria</th>
                    <th scope="col">Setor</th>
                    {controlados ? (
                      <>
                        <th scope="col">Validade</th>
                        <th scope="col">Status</th>
                        <th scope="col">Situação</th>
                      </>
                    ) : (
                      <>
                        <th scope="col">Responsável</th>
                        <th scope="col">Origem</th>
                        <th scope="col">Atualizado</th>
                      </>
                    )}
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dados.itens.map((d) => (
                    <tr key={d.id}>
                      <td data-rotulo="Documento">
                        <IconeDoDocumento origem={d.origem} extensao={d.extensao} />{' '}
                        <Link to={`/documentos/${d.id}`} className="fw-semibold text-decoration-none">
                          {d.titulo}
                        </Link>{' '}
                        {!vazio(d.codigo) && <small className="text-muted ms-1">{d.codigo}</small>}{' '}
                        {controlados && <small className="text-muted ms-1">v{d.versaoAtual}</small>}
                        {!controlados && !vazio(d.observacoes) && (
                          <div className="small text-muted text-truncate doc-observacoes">
                            {d.observacoes}
                          </div>
                        )}
                      </td>
                      <td data-rotulo="Categoria">
                        <span className="badge bg-secondary doc-selo-quebra">{d.categoria}</span>
                      </td>
                      <td className="small text-muted" data-rotulo="Setor">
                        {ouTraco(d.setor)}
                      </td>
                      {controlados ? (
                        <>
                          <td className="small" data-rotulo="Validade">
                            {dataBr(d.validade)}
                          </td>
                          <td data-rotulo="Status">
                            <SeloStatus status={d.status} pequeno />
                          </td>
                          <td data-rotulo="Situação">
                            <SeloSituacao dias={d.diasParaVencer} />
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="small" data-rotulo="Responsável">
                            {ouTraco(d.responsavel)}
                          </td>
                          <td className="small" data-rotulo="Origem">
                            {d.origem === 'editor' ? (
                              <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                                Editor · v{d.versaoAtual}
                              </span>
                            ) : (
                              <span className="badge bg-light text-dark border">
                                {(vazio(d.extensao) ? 'arquivo' : (d.extensao as string)).toUpperCase()}
                              </span>
                            )}
                          </td>
                          <td className="small text-muted" data-rotulo="Atualizado">
                            {dataHoraBr(d.atualizadoEm)}
                          </td>
                        </>
                      )}
                      <td className="text-end text-nowrap acoes">
                        <Link
                          to={`/documentos/${d.id}`}
                          className="btn btn-outline-primary btn-action me-1"
                          title="Ver"
                          aria-label={`Ver ${d.titulo}`}
                        >
                          <i className="bi bi-eye" aria-hidden="true" />
                        </Link>
                        {pode('documents.edit') && (
                          <Link
                            to={`/documentos/${d.id}/editar`}
                            className="btn btn-outline-warning btn-action me-1"
                            title="Editar"
                            aria-label={`Editar ${d.titulo}`}
                          >
                            <i className="bi bi-pencil" aria-hidden="true" />
                          </Link>
                        )}
                        {d.origem === 'editor' ? (
                          <Link
                            to={`/documentos/${d.id}/papel`}
                            target="_blank"
                            className="btn btn-outline-success btn-action me-1"
                            title="Imprimir / PDF"
                            aria-label={`Imprimir / PDF: ${d.titulo}`}
                          >
                            <i className="bi bi-printer" aria-hidden="true" />
                          </Link>
                        ) : (
                          d.temArquivo && (
                            <a
                              href={`${PREFIXO_API}/documentos/documentos/${d.id}/arquivo`}
                              className="btn btn-outline-success btn-action me-1"
                              title="Baixar"
                              aria-label={`Baixar ${d.titulo}`}
                            >
                              <i className="bi bi-download" aria-hidden="true" />
                            </a>
                          )
                        )}
                        {!controlados && pode('documents.delete') && (
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-action"
                            title="Remover"
                            aria-label={`Remover ${d.titulo}`}
                            disabled={removendo === d.id}
                            onClick={() => void remover(d)}
                          >
                            <i className="bi bi-trash" aria-hidden="true" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {dados && dados.itens.length > 0 && (
          <div className="card-footer bg-transparent d-flex flex-wrap justify-content-between align-items-center gap-2">
            <small className="text-muted">
              Total: <strong>{atualizando ? '…' : dados.paginacao.total}</strong>
            </small>
            <Paginacao paginacao={dados.paginacao} rotulo={`Páginas de ${titulo.toLowerCase()}`} />
          </div>
        )}
      </div>
    </>
  );
}
