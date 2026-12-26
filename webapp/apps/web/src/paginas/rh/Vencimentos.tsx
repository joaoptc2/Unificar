/**
 * Vencimentos e Obrigações — V/expirations/index.php e form.php (RHB7–RHB19):
 * a lista com os filtros pelo endereço (busca, tipo, situação, página), o
 * CSV ("Exportar", RHB18), o novo (com `?funcionario=` vindo da ficha), a
 * edição com o "Histórico de Renovações" e a exclusão com a confirmação do
 * PHP. O anexo sobe com progresso e a falha é erro (XR113).
 *
 * Divergências (docs/porte-rh.md §23): o selo e o CSV pela data de São Paulo,
 * sem hora (XR101); o select da edição traz os ativos e o atual inativo
 * marcado "(inativo)" (DR130, decisão de 23/12/2026 item 1); a recusa do
 * servidor fica no formulário com o que foi digitado (o PHP voltava vazio).
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, BASE, ErroDaApi } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  CHAVE,
  dataBr,
  dataHoraBr,
  ErrosDoFormulario,
  FalhaNoCartao,
  L,
  LIMITES_DE_DATA,
  PaginacaoRh,
  SemPermissao,
  textoDoErro,
  urlDoArquivo,
  useRh,
} from './comum';
import {
  arquivoGrande,
  B,
  BarraDeEnvio,
  CabecalhoRh,
  envioCancelado,
  OpcoesRh,
  useAcaoRh,
  useEnvioRh,
} from './comumParteB';

const SELO: Record<RH.SituacaoVencimento, string> = {
  valido: 'badge-valido',
  proximo: 'badge-proximo',
  vencido: 'badge-vencido',
};

type Filtros = { busca: string; tipo: string; situacao: string };
const filtrosDa = (p: URLSearchParams): Filtros => ({
  busca: p.get('busca') ?? '',
  tipo: p.get('tipo') ?? '',
  situacao: p.get('situacao') ?? '',
});

export function Vencimentos() {
  const { pode } = useRh();
  useTituloDaTela('Vencimentos e Obrigações');
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navegar = useNavigate();
  const [filtros, setFiltros] = useState<Filtros>(() => filtrosDa(params));
  const [baixando, setBaixando] = useState(false);
  useEffect(() => setFiltros(filtrosDa(params)), [params]);
  const permitido = pode('expirations.view');

  const consulta = useMemo(() => {
    const q = new URLSearchParams();
    const f = filtrosDa(params);
    if (f.busca) q.set('busca', f.busca.slice(0, L.caracteresBusca));
    if ((RH.TIPOS_VENCIMENTO as readonly string[]).includes(f.tipo)) q.set('tipo', f.tipo);
    if ((RH.SITUACOES_VENCIMENTO as readonly string[]).includes(f.situacao)) q.set('status', f.situacao);
    const p = Number(params.get('pagina'));
    if (Number.isInteger(p) && p > 1) q.set('p', String(p));
    return q.toString();
  }, [params]);

  const lista = useQuery({
    queryKey: [...CHAVE.vencimentos, 'lista', consulta],
    queryFn: () => api.get(`/rh/vencimentos${consulta ? `?${consulta}` : ''}`, RH.ListaVencimentosResposta),
    enabled: permitido,
    placeholderData: keepPreviousData,
  });
  const { ocupado, fazer } = useAcaoRh([CHAVE.vencimentos, CHAVE.raiz]);

  if (!permitido) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = new URLSearchParams();
    if (filtros.busca.trim() !== '') q.set('busca', filtros.busca.trim());
    if (filtros.tipo) q.set('tipo', filtros.tipo);
    if (filtros.situacao) q.set('situacao', filtros.situacao);
    const qs = q.toString();
    void navegar(`${pathname}${qs ? `?${qs}` : ''}`);
  }

  async function exportar() {
    if (baixando) return;
    setBaixando(true);
    try {
      await api.baixar('/rh/vencimentos/exportar', 'vencimentos.csv', 'text/csv');
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha, 'Não foi possível exportar. Tente novamente.'));
    } finally {
      setBaixando(false);
    }
  }

  const dados = lista.data;
  return (
    <>
      <CabecalhoRh icone="bi-clock-history" titulo="Vencimentos e Obrigações">
        {pode('expirations.export') && (
          <a
            href={`${BASE}/api/rh/vencimentos/exportar`}
            className="btn btn-outline-success btn-sm"
            aria-busy={baixando}
            onClick={(e) => {
              // Pelo cliente da API: a recusa (teto de linhas) vira aviso, não um arquivo .json.
              e.preventDefault();
              void exportar();
            }}
          >
            <i className="bi bi-file-earmark-excel me-1" aria-hidden="true" /> Exportar
          </a>
        )}
        {pode('expirations.create') && (
          <Link to="/rh/vencimentos/novo" className="btn btn-primary btn-sm">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo Vencimento
          </Link>
        )}
      </CabecalhoRh>

      <div className="filter-panel">
        <form
          className="row g-2 align-items-end"
          onSubmit={filtrar}
          role="search"
          aria-label="Filtrar vencimentos"
        >
          <div className="col-md-3">
            <label className="form-label" htmlFor="venc-busca">
              Buscar
            </label>
            <input
              id="venc-busca"
              type="text"
              className="form-control form-control-sm"
              placeholder="Funcionário ou título..."
              maxLength={L.caracteresBusca}
              value={filtros.busca}
              onChange={(e) => setFiltros({ ...filtros, busca: e.target.value })}
            />
          </div>
          <div className="col-md-3">
            <label className="form-label" htmlFor="venc-tipo">
              Tipo
            </label>
            <select
              id="venc-tipo"
              className="form-select form-select-sm"
              value={filtros.tipo}
              onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value })}
            >
              <option value="">Todos</option>
              {RH.TIPOS_VENCIMENTO.map((t) => (
                <option key={t} value={t}>
                  {RH.ROTULOS_TIPO_VENCIMENTO[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="venc-situacao">
              Status
            </label>
            <select
              id="venc-situacao"
              className="form-select form-select-sm"
              value={filtros.situacao}
              onChange={(e) => setFiltros({ ...filtros, situacao: e.target.value })}
            >
              <option value="">Todos</option>
              {RH.SITUACOES_VENCIMENTO.map((s) => (
                <option key={s} value={s}>
                  {RH.ROTULOS_SITUACAO_VENCIMENTO[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-4 d-flex gap-1">
            <button type="submit" className="btn btn-primary btn-sm">
              <i className="bi bi-search me-1" aria-hidden="true" />
              Filtrar
            </button>
            <Link to="/rh/vencimentos" className="btn btn-outline-secondary btn-sm">
              Limpar
            </Link>
          </div>
        </form>
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending ? (
            <CarregandoNoCartao />
          ) : lista.isError && !dados ? (
            <FalhaNoCartao mensagem={textoDoErro(lista.error)} tentar={() => void lista.refetch()} />
          ) : (
            <div className="table-responsive">
              <table className="table table-hover mb-0" aria-busy={lista.isFetching}>
                <caption className="visually-hidden">Vencimentos e Obrigações</caption>
                <thead className="table-light">
                  <tr>
                    <th scope="col">Funcionário</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Título</th>
                    <th scope="col">Vencimento</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dados && dados.itens.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center text-muted py-4">
                        {B.vencimentoNenhum}
                      </td>
                    </tr>
                  ) : (
                    dados?.itens.map((v) => (
                      <tr key={v.id}>
                        <td className="text-break">
                          <Link to={`/rh/funcionarios/${v.funcionarioId}`} className="text-decoration-none">
                            {v.funcionario}
                          </Link>
                        </td>
                        <td>
                          <small>{RH.tipoNaLista(v.tipo)}</small>
                        </td>
                        <td className="text-break">{v.titulo}</td>
                        <td className="text-nowrap">{dataBr(v.vence)}</td>
                        <td>
                          <span className={`badge ${SELO[v.situacao]}`}>{RH.seloDoVencimento(v)}</span>
                        </td>
                        <td className="text-end text-nowrap">
                          {v.temAnexo && (
                            <a
                              href={urlDoArquivo(BASE, 'expiration', v.id)}
                              target="_blank"
                              rel="noopener"
                              className="btn btn-outline-secondary btn-action"
                              title="Arquivo"
                              aria-label={`Arquivo de ${v.titulo}`}
                            >
                              <i className="bi bi-download" aria-hidden="true" />
                            </a>
                          )}{' '}
                          {pode('expirations.edit') && (
                            <Link
                              to={`/rh/vencimentos/${v.id}`}
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar ${v.titulo}`}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </Link>
                          )}{' '}
                          {pode('expirations.delete') && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir ${v.titulo}`}
                              disabled={ocupado}
                              onClick={() =>
                                void fazer(
                                  () => api.excluir(`/rh/vencimentos/${v.id}`, RH.MensagemResposta),
                                  B.vencimentoConfirmarExcluir,
                                )
                              }
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {dados && dados.paginacao.total > 0 && (
          <div className="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
            <small className="text-muted">{B.vencimentoContagem(dados.paginacao.total)}</small>
            <PaginacaoRh pagina={dados.paginacao.pagina} paginas={dados.paginacao.paginas} />
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Novo e editar (V/expirations/form.php)

interface Campos {
  employee_id: string;
  type: string;
  title: string;
  description: string;
  issue_date: string;
  expiry_date: string;
  alert_days: string;
}

const VAZIO: Campos = {
  employee_id: '',
  type: '',
  title: '',
  description: '',
  issue_date: '',
  expiry_date: '',
  alert_days: String(L.diasAlertaVencimento),
};

export function FormularioVencimento() {
  const { id: idDaRota } = useParams();
  const editar = idDaRota !== undefined;
  const id = Number(idDaRota);
  const [params] = useSearchParams();
  const { pode } = useRh();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const permitido = pode('expirations.view') && pode(editar ? 'expirations.edit' : 'expirations.create');
  useTituloDaTela(editar ? 'Editar Vencimento' : 'Novo Vencimento');

  const registro = useQuery({
    queryKey: [...CHAVE.vencimentos, 'editar', id],
    queryFn: () => api.get(`/rh/vencimentos/${id}`, RH.VencimentoParaEditar),
    enabled: permitido && editar && Number.isInteger(id) && id > 0,
  });
  const opcoes = useQuery({
    queryKey: [...CHAVE.vencimentos, 'opcoes', editar ? id : 0],
    queryFn: () => api.get(`/rh/vencimentos/opcoes${editar ? `?id=${id}` : ''}`, RH.OpcoesVencimento),
    enabled: permitido && (!editar || (Number.isInteger(id) && id > 0)),
  });

  const pedido = Number(params.get('funcionario'));
  const [campos, setCampos] = useState<Campos>(() => ({
    ...VAZIO,
    employee_id: !editar && Number.isInteger(pedido) && pedido > 0 ? String(pedido) : '',
  }));
  const carregado = useRef(false);
  useEffect(() => {
    const r = registro.data;
    if (!r || carregado.current) return;
    carregado.current = true;
    setCampos({
      employee_id: String(r.employee_id),
      type: r.type,
      title: r.title,
      description: r.description ?? '',
      issue_date: r.issue_date ?? '',
      expiry_date: r.expiry_date,
      alert_days: String(r.alert_days),
    });
  }, [registro.data]);

  const arquivo = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { enviar, progresso } = useEnvioRh();

  if (!permitido) return <SemPermissao />;
  if (editar && (!Number.isInteger(id) || id <= 0))
    return <FalhaAoCarregar erro={new ErroDaApi(404, 'nao_encontrado', B.vencimentoNaoEncontrado)} />;
  if (registro.isError) return <FalhaAoCarregar erro={registro.error} />;
  if (opcoes.isError) return <FalhaAoCarregar erro={opcoes.error} />;
  if ((editar && !registro.data) || !opcoes.data) return <Carregando />;

  const r = registro.data;
  const funcionarios = opcoes.data.funcionarios;
  const mudar = (campo: keyof Campos) => (valor: string) => setCampos((c) => ({ ...c, [campo]: valor }));

  async function gravar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    // web1-07 (PDR125/XR127): a emissão não pode ser depois do vencimento (o servidor confere de
    // novo). Na edição, só quando uma das datas muda (XR133): o gravado pelo PHP continua editável.
    const datasMudaram =
      !r || (r.issue_date ?? '') !== campos.issue_date || r.expiry_date !== campos.expiry_date;
    if (datasMudaram && !RH.ordemDoVencimentoValida(campos.issue_date, campos.expiry_date)) {
      setErro(B.vencimentoEmissaoDepois);
      return;
    }
    const f = arquivo.current?.files?.[0];
    if (arquivoGrande(f)) {
      setErro(RH.MENSAGENS_RH.falhaNoEnvio('Arquivo muito grande. Máximo: 5MB.'));
      return;
    }
    setOcupado(true);
    setErro(null);
    const dados = new FormData();
    for (const [k, v] of Object.entries(campos)) dados.append(k, String(v));
    if (f) dados.append('file', f, f.name);
    try {
      const resp = await enviar(
        editar ? 'PUT' : 'POST',
        editar ? `/rh/vencimentos/${id}` : '/rh/vencimentos',
        dados,
      );
      avisarRh(resp.tipo, resp.mensagem, '/rh/vencimentos');
      await cliente.invalidateQueries({ queryKey: CHAVE.vencimentos });
      await cliente.invalidateQueries({ queryKey: CHAVE.funcionarios });
      void navegar('/rh/vencimentos');
    } catch (falha) {
      if (envioCancelado(falha)) return;
      setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <CabecalhoRh icone="bi-clock" titulo={editar ? 'Editar Vencimento' : 'Novo Vencimento'}>
        <Link to="/rh/vencimentos" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </CabecalhoRh>
      <div className="row g-3">
        <div className={editar ? 'col-md-8' : 'col-md-12'}>
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <form
                onSubmit={(e) => void gravar(e)}
                encType="multipart/form-data"
                aria-label={editar ? 'Editar Vencimento' : 'Novo Vencimento'}
              >
                <ErrosDoFormulario erro={erro} />
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label required" htmlFor="venc-funcionario">
                      Funcionário
                    </label>
                    <select
                      id="venc-funcionario"
                      className="form-select"
                      required
                      value={campos.employee_id}
                      onChange={(e) => mudar('employee_id')(e.target.value)}
                    >
                      <option value="">Selecione</option>
                      <OpcoesRh opcoes={funcionarios} />
                    </select>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label required" htmlFor="venc-tipo-form">
                      Tipo
                    </label>
                    <select
                      id="venc-tipo-form"
                      className="form-select"
                      required
                      value={campos.type}
                      onChange={(e) => mudar('type')(e.target.value)}
                    >
                      <option value="">Selecione</option>
                      {RH.TIPOS_VENCIMENTO.map((t) => (
                        <option key={t} value={t}>
                          {RH.ROTULOS_TIPO_VENCIMENTO[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-12">
                    <label className="form-label required" htmlFor="venc-titulo">
                      Título
                    </label>
                    <input
                      id="venc-titulo"
                      type="text"
                      className="form-control"
                      required
                      maxLength={200}
                      value={campos.title}
                      onChange={(e) => mudar('title')(e.target.value)}
                    />
                  </div>
                  <div className="col-md-12">
                    <label className="form-label" htmlFor="venc-descricao">
                      Descrição
                    </label>
                    <textarea
                      id="venc-descricao"
                      className="form-control"
                      rows={2}
                      value={campos.description}
                      onChange={(e) => mudar('description')(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="venc-emissao">
                      Data de Emissão
                    </label>
                    <input
                      id="venc-emissao"
                      type="date"
                      className="form-control"
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      value={campos.issue_date}
                      onChange={(e) => mudar('issue_date')(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label required" htmlFor="venc-vencimento">
                      Data de Vencimento
                    </label>
                    <input
                      id="venc-vencimento"
                      type="date"
                      className="form-control"
                      required
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      value={campos.expiry_date}
                      onChange={(e) => mudar('expiry_date')(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="venc-alerta">
                      Dias para Alerta
                    </label>
                    <input
                      id="venc-alerta"
                      type="number"
                      className="form-control"
                      min={1}
                      max={RH.LIMITES_PARTE_B.diasAlertaMaximo}
                      value={campos.alert_days}
                      onChange={(e) => mudar('alert_days')(e.target.value)}
                    />
                  </div>
                  <div className="col-md-12">
                    <label className="form-label" htmlFor="venc-arquivo">
                      Arquivo
                    </label>
                    <input
                      id="venc-arquivo"
                      ref={arquivo}
                      type="file"
                      className="form-control"
                      accept=".pdf,.jpg,.jpeg,.png"
                    />
                    {editar && r?.temAnexo && (
                      <small className="text-muted">
                        Arquivo atual:{' '}
                        <a href={urlDoArquivo(BASE, 'expiration', id)} target="_blank" rel="noopener">
                          Baixar
                        </a>
                      </small>
                    )}
                    <BarraDeEnvio progresso={progresso} />
                  </div>
                  <div className="col-12 text-end">
                    <button type="submit" className="btn btn-primary" disabled={ocupado} aria-busy={ocupado}>
                      <i className="bi bi-check-lg me-1" aria-hidden="true" />{' '}
                      {editar ? 'Atualizar' : 'Cadastrar'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
        {editar && r && r.historico.length > 0 && (
          <div className="col-md-4">
            <div className="card border-0 shadow-sm">
              <h2 className="card-header bg-white fw-semibold h6 mb-0 py-2">
                <i className="bi bi-arrow-repeat me-1" aria-hidden="true" /> Histórico de Renovações
              </h2>
              <div className="card-body">
                <ul className="list-unstyled mb-0">
                  {r.historico.map((h, i) => (
                    <li key={i} className="border-bottom pb-2 mb-2">
                      <small className="text-muted">{dataHoraBr(h.quando)}</small>
                      <div className="small">
                        {dataBr(h.antiga)} <span aria-label="para">&rarr;</span>{' '}
                        <strong>{dataBr(h.nova)}</strong>
                      </div>
                      {h.por && <small className="text-muted">por {h.por}</small>}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
