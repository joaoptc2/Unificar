/**
 * Férias — V/vacations/index.php e form.php (RHB34–RHB41): a lista com o
 * filtro de status (os rótulos crus do PHP, "Em_gozo", "Concluida"), editar,
 * aprovar e rejeitar só em planejada/solicitada e com vacations.edit, o
 * cadastro e a edição pelo RH.
 *
 * Divergências (docs/porte-rh.md §23): "Excluir" no formulário de edição para
 * quem tem vacations.delete, que apaga só o bloco destas férias na agenda
 * (XR119, XR109, DR134); a edição confere fim antes do início, status,
 * abono e sobreposição (XR108); o funcionário inativo já gravado aparece
 * "(inativo)" e continua aceito (XR107, decisão de 23/12/2026 item 1); a
 * decisão sempre sincroniza a agenda (XR110). O pedido feito pelo próprio
 * funcionário na Minha Área é tela da parte (c) (o serviço já existe).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  CHAVE,
  foraDoFormulario,
  dataBr,
  ErrosDoFormulario,
  FalhaNoCartao,
  LIMITES_DE_DATA,
  PaginacaoRh,
  SemPermissao,
  textoDoErro,
  useRh,
} from './comum';
import { B, CabecalhoRh, OpcoesRh, useAcaoRh } from './comumParteB';

/** Selo do status (V/vacations/index.php:38). */
function corDoStatus(s: RH.StatusFerias): string {
  if (s === 'aprovada' || s === 'em_gozo' || s === 'concluida') return 'bg-success';
  if (s === 'rejeitada') return 'bg-danger';
  if (s === 'solicitada') return 'bg-warning text-dark';
  return 'bg-secondary';
}

export function Ferias() {
  const { pode } = useRh();
  useTituloDaTela('Férias');
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navegar = useNavigate();
  const statusDaUrl = params.get('status') ?? '';
  const [status, setStatus] = useState(statusDaUrl);
  useEffect(() => setStatus(statusDaUrl), [statusDaUrl]);
  const permitido = pode('vacations.view');

  const q = new URLSearchParams();
  if ((RH.STATUS_FERIAS as readonly string[]).includes(statusDaUrl)) q.set('status', statusDaUrl);
  const p = Number(params.get('pagina'));
  if (Number.isInteger(p) && p > 1) q.set('p', String(p));
  const consulta = q.toString();
  const lista = useQuery({
    queryKey: [...CHAVE.ferias, 'lista', consulta],
    queryFn: () => api.get(`/rh/ferias${consulta ? `?${consulta}` : ''}`, RH.ListaFeriasResposta),
    enabled: permitido,
    placeholderData: keepPreviousData,
  });
  const { ocupado, fazer } = useAcaoRh([CHAVE.ferias, CHAVE.agenda]);

  if (!permitido) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void navegar(status ? `${pathname}?status=${encodeURIComponent(status)}` : pathname);
  }

  const decidir = (id: number, decision: 'aprovar' | 'rejeitar') =>
    fazer(
      () => api.post(`/rh/ferias/${id}/decisao`, RH.MensagemResposta, { decision, response: '' }),
      decision === 'rejeitar' ? B.feriasConfirmarRejeitar : undefined,
    );

  const dados = lista.data;
  const podeDecidir = pode('vacations.edit');
  return (
    <>
      <CabecalhoRh icone="bi-sun" titulo="Férias">
        {pode('vacations.create') && (
          <Link to="/rh/ferias/nova" className="btn btn-primary btn-sm">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Nova
          </Link>
        )}
      </CabecalhoRh>
      <div className="filter-panel">
        <form
          className="row g-2 align-items-end"
          onSubmit={filtrar}
          role="search"
          aria-label="Filtrar férias"
        >
          <div className="col-md-3">
            <select
              className="form-select form-select-sm"
              aria-label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">Todos os status</option>
              {RH.STATUS_FERIAS.map((s) => (
                <option key={s} value={s}>
                  {RH.rotuloCruDoStatus(s)}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <button type="submit" className="btn btn-primary btn-sm w-100">
              Filtrar
            </button>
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
              <table className="table table-sm table-hover mb-0" aria-busy={lista.isFetching}>
                <caption className="visually-hidden">Férias</caption>
                <thead>
                  <tr>
                    <th scope="col">Funcionario</th>
                    <th scope="col">Departamento</th>
                    <th scope="col">Inicio</th>
                    <th scope="col">Fim</th>
                    <th scope="col">Dias</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      <span className="visually-hidden">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dados && dados.itens.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-4">
                        {B.feriasNenhumRegistro}
                      </td>
                    </tr>
                  ) : (
                    dados?.itens.map((v) => (
                      <tr key={v.id}>
                        <td className="fw-semibold text-break">{v.funcionario}</td>
                        <td className="text-break">{v.departamento ?? '-'}</td>
                        <td className="text-nowrap">{dataBr(v.inicio)}</td>
                        <td className="text-nowrap">{dataBr(v.fim)}</td>
                        <td>{v.dias}</td>
                        <td>
                          <span className={`badge ${corDoStatus(v.status)}`}>
                            {RH.ROTULOS_STATUS_FERIAS[v.status]}
                          </span>
                        </td>
                        <td className="text-end text-nowrap">
                          {podeDecidir &&
                            (RH.STATUS_DECIDIVEIS_FERIAS as readonly string[]).includes(v.status) && (
                              <>
                                <Link
                                  to={`/rh/ferias/${v.id}`}
                                  className="btn btn-outline-warning btn-action"
                                  title="Editar"
                                  aria-label={`Editar as férias de ${v.funcionario}`}
                                >
                                  <i className="bi bi-pencil" aria-hidden="true" />
                                </Link>{' '}
                                <button
                                  type="button"
                                  className="btn btn-outline-success btn-action"
                                  title="Aprovar"
                                  aria-label={`Aprovar as férias de ${v.funcionario}`}
                                  disabled={ocupado}
                                  onClick={() => void decidir(v.id, 'aprovar')}
                                >
                                  <i className="bi bi-check-lg" aria-hidden="true" />
                                </button>{' '}
                                <button
                                  type="button"
                                  className="btn btn-outline-danger btn-action"
                                  title="Rejeitar"
                                  aria-label={`Rejeitar as férias de ${v.funcionario}`}
                                  disabled={ocupado}
                                  onClick={() => void decidir(v.id, 'rejeitar')}
                                >
                                  <i className="bi bi-x-lg" aria-hidden="true" />
                                </button>
                              </>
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
        {dados && dados.paginacao.paginas > 1 && (
          <div className="card-footer bg-transparent">
            <PaginacaoRh pagina={dados.paginacao.pagina} paginas={dados.paginacao.paginas} />
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Novas e editar (V/vacations/form.php)

interface Campos {
  employee_id: string;
  installment: string;
  sold_days: string;
  start_date: string;
  end_date: string;
  period_start: string;
  period_end: string;
  status: string;
  notes: string;
}

export function FormularioFerias() {
  const { id: idDaRota } = useParams();
  const editar = idDaRota !== undefined;
  const id = Number(idDaRota);
  const { pode } = useRh();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const permitido = pode(editar ? 'vacations.edit' : 'vacations.create');
  useTituloDaTela(editar ? 'Editar Férias' : 'Novas Férias');

  const registro = useQuery({
    queryKey: [...CHAVE.ferias, 'editar', id],
    queryFn: () => api.get(`/rh/ferias/${id}`, RH.FeriasParaEditar),
    enabled: permitido && editar && Number.isInteger(id) && id > 0,
  });
  const opcoes = useQuery({
    queryKey: [...CHAVE.ferias, 'opcoes', editar ? id : 0],
    queryFn: () => api.get(`/rh/ferias/opcoes${editar ? `?id=${id}` : ''}`, RH.OpcoesFerias),
    enabled: permitido && (!editar || (Number.isInteger(id) && id > 0)),
  });
  const [campos, setCampos] = useState<Campos>({
    employee_id: '',
    installment: '1',
    sold_days: '0',
    start_date: '',
    end_date: '',
    period_start: '',
    period_end: '',
    status: 'planejada',
    notes: '',
  });
  const carregado = useRef(false);
  useEffect(() => {
    const r = registro.data;
    if (!r || carregado.current) return;
    carregado.current = true;
    setCampos({
      employee_id: String(r.employee_id),
      installment: String(r.installment),
      sold_days: String(r.sold_days),
      start_date: r.start_date ?? '',
      end_date: r.end_date ?? '',
      period_start: r.period_start,
      period_end: r.period_end,
      status: r.status,
      notes: r.notes ?? '',
    });
  }, [registro.data]);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  if (!permitido) return <SemPermissao />;
  if (editar && (!Number.isInteger(id) || id <= 0))
    return <FalhaAoCarregar erro={new ErroDaApi(404, 'nao_encontrado', B.feriasNaoEncontradas)} />;
  if (registro.isError) return <FalhaAoCarregar erro={registro.error} />;
  if (opcoes.isError) return <FalhaAoCarregar erro={opcoes.error} />;
  if ((editar && !registro.data) || !opcoes.data) return <Carregando />;

  const mudar = (campo: keyof Campos) => (valor: string) => setCampos((c) => ({ ...c, [campo]: valor }));
  // O status gravado fora da lista do formulário (rejeitada) continua escolhido, em vez de virar "planejada".
  const statusDoForm: readonly string[] = (RH.STATUS_DO_FORMULARIO_FERIAS as readonly string[]).includes(
    campos.status,
  )
    ? RH.STATUS_DO_FORMULARIO_FERIAS
    : [...RH.STATUS_DO_FORMULARIO_FERIAS, campos.status];

  async function terminar(r: RH.MensagemResposta) {
    avisarRh(r.tipo, r.mensagem, '/rh/ferias');
    await cliente.invalidateQueries({ queryKey: CHAVE.ferias, predicate: foraDoFormulario });
    await cliente.invalidateQueries({ queryKey: CHAVE.agenda });
    void navegar('/rh/ferias');
  }

  async function gravar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    try {
      await terminar(
        editar
          ? await api.put(`/rh/ferias/${id}`, RH.MensagemResposta, campos)
          : await api.post('/rh/ferias', RH.MensagemResposta, campos),
      );
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  async function excluir() {
    if (ocupado || !window.confirm(B.feriasConfirmarExcluir)) return;
    setOcupado(true);
    try {
      await terminar(await api.excluir(`/rh/ferias/${id}`, RH.MensagemResposta));
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  const data = (
    campo: 'start_date' | 'end_date' | 'period_start' | 'period_end',
    rotulo: string,
    req = false,
  ) => (
    <div className="col-md-3">
      <label className={`form-label${req ? ' required' : ''}`} htmlFor={`fer-${campo}`}>
        {rotulo}
      </label>
      <input
        id={`fer-${campo}`}
        type="date"
        className="form-control"
        required={req}
        min={LIMITES_DE_DATA.min}
        max={LIMITES_DE_DATA.max}
        value={campos[campo]}
        onChange={(e) => mudar(campo)(e.target.value)}
      />
    </div>
  );

  return (
    <>
      <CabecalhoRh icone="bi-sun" titulo={editar ? 'Editar Férias' : 'Novas Férias'}>
        <Link to="/rh/ferias" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </CabecalhoRh>
      <div className="row justify-content-center">
        <div className="col-md-8">
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <form onSubmit={(e) => void gravar(e)} aria-label={editar ? 'Editar Férias' : 'Novas Férias'}>
                <ErrosDoFormulario erro={erro} />
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label required" htmlFor="fer-funcionario">
                      Funcionario
                    </label>
                    <select
                      id="fer-funcionario"
                      className="form-select"
                      required
                      value={campos.employee_id}
                      onChange={(e) => mudar('employee_id')(e.target.value)}
                    >
                      <option value="">Selecione</option>
                      <OpcoesRh opcoes={opcoes.data.funcionarios} />
                    </select>
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="fer-parcela">
                      Parcela
                    </label>
                    <select
                      id="fer-parcela"
                      className="form-select"
                      value={campos.installment}
                      onChange={(e) => mudar('installment')(e.target.value)}
                    >
                      {RH.PARCELAS_FERIAS.map((i) => (
                        <option key={i} value={String(i)}>
                          {i}a parcela
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="fer-abono">
                      Abono pecuniario (dias)
                    </label>
                    <input
                      id="fer-abono"
                      type="number"
                      className="form-control"
                      min={0}
                      max={RH.ABONO_MAXIMO_FERIAS}
                      value={campos.sold_days}
                      onChange={(e) => mudar('sold_days')(e.target.value)}
                    />
                  </div>
                  {data('start_date', 'Inicio gozo', true)}
                  {data('end_date', 'Fim gozo', true)}
                  {data('period_start', 'Per. aquisitivo inicio')}
                  {data('period_end', 'Per. aquisitivo fim')}
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="fer-status">
                      Status
                    </label>
                    <select
                      id="fer-status"
                      className="form-select"
                      value={campos.status}
                      onChange={(e) => mudar('status')(e.target.value)}
                    >
                      {statusDoForm.map((s) => (
                        <option key={s} value={s}>
                          {RH.rotuloCruDoStatus(s)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor="fer-notas">
                      Observacoes
                    </label>
                    <textarea
                      id="fer-notas"
                      className="form-control"
                      rows={2}
                      value={campos.notes}
                      onChange={(e) => mudar('notes')(e.target.value)}
                    />
                  </div>
                  <div className="col-12 d-flex flex-wrap justify-content-end gap-2">
                    {editar && pode('vacations.delete') && (
                      <button
                        type="button"
                        className="btn btn-outline-danger me-auto"
                        disabled={ocupado}
                        onClick={() => void excluir()}
                      >
                        <i className="bi bi-trash me-1" aria-hidden="true" /> Excluir
                      </button>
                    )}
                    <Link to="/rh/ferias" className="btn btn-outline-secondary">
                      Cancelar
                    </Link>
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
      </div>
    </>
  );
}
