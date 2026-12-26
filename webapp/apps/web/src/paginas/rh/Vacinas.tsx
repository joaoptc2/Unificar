/**
 * Vacinação dos funcionários — V/vaccines/index.php, requests.php e
 * V/employees/_vaccines_tab.php (RHB53–RHB64): o painel com os totais por
 * situação, os filtros pelo endereço e uma coluna por vacina que vale para
 * todos; as solicitações; e a aba Vacinas da ficha (situação por vacina,
 * histórico, registrar dose/dispensa/sorologia/esquema anterior, validar ou
 * recusar o comprovante enviado pelo funcionário, pedir e cancelar).
 *
 * A situação vem pronta do servidor (o motor é um só, DR119); a tela só a
 * desenha, com os símbolos, selos e textos do PHP. Dado de saúde (sorologia,
 * motivo da dispensa) só aparece a quem tem vaccines.view, como no PHP, e
 * nunca vai para aviso de canto ou título da página. O envio do comprovante
 * pelo próprio funcionário (Minha Área) é tela da parte (c).
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, BASE } from '../../api';
import { useTituloDaTela } from '../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  CHAVE,
  dataBr,
  dataHoraBr,
  ErrosDoFormulario,
  FalhaNoCartao,
  hojeIso,
  LIMITES_DE_DATA,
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
  useAcaoRh,
  useEnvioRh,
} from './comumParteB';

const S = RH.ROTULOS_SITUACAO_VACINA;

/** Vaccine::badge (M/Vaccine.php:68-79). */
export function seloDaVacina(s: RH.SituacaoVacina): string {
  switch (s) {
    case 'em_dia':
      return 'bg-success';
    case 'vencendo':
      return 'bg-warning text-dark';
    case 'vencida':
      return 'bg-danger';
    case 'incompleta':
      return 'bg-info text-dark';
    case 'pendente':
      return 'bg-secondary';
    case 'nao_respondedor':
      return 'bg-dark';
    default:
      return 'bg-light text-muted border';
  }
}

/** Vaccine::categoryBadge (M/Vaccine.php:81-88). */
export function seloDaCategoria(c: string): string {
  if (c === 'obrigatoria') return 'bg-danger';
  if (c === 'pni_rotina') return 'bg-primary';
  return 'bg-light text-dark border';
}

/** VaccineRequest::badge (M/VaccineRequest.php:22-30). */
function seloDaSolicitacao(s: RH.StatusSolicitacaoVacina): string {
  if (s === 'enviada') return 'bg-info text-dark';
  if (s === 'concluida') return 'bg-success';
  if (s === 'cancelada') return 'bg-secondary';
  return 'bg-warning text-dark';
}

/** Cartões do painel com a cor do número (V/vaccines/index.php:21). */
const COR_DO_CARTAO: Record<(typeof RH.CARTOES_DO_PAINEL_VACINAS)[number], string> = {
  vencida: 'danger',
  vencendo: 'warning',
  incompleta: 'info',
  pendente: 'secondary',
  em_dia: 'success',
  nao_respondedor: 'dark',
};

const M = RH.MOTOR_VACINAS;

const linkDaFicha = (id: number) => `/rh/funcionarios/${id}#vacinas`;

// ---------------------------------------------------------------------------
// Painel (V/vaccines/index.php)

export function PainelVacinas() {
  const { pode } = useRh();
  useTituloDaTela('Vacinas dos funcionários');
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navegar = useNavigate();
  const permitido = pode('vaccines.view');
  const situacao = params.get('situacao') ?? '';
  const vacina = params.get('vacina') ?? '';
  const departamento = params.get('departamento') ?? '';
  const [f, setF] = useState({ situacao, vacina, departamento });
  useEffect(() => setF({ situacao, vacina, departamento }), [situacao, vacina, departamento]);
  const consulta = useMemo(() => {
    const q = new URLSearchParams();
    if ((RH.SITUACOES_VACINA as readonly string[]).includes(situacao)) q.set('status', situacao);
    if (Number(vacina) > 0) q.set('vacina', String(Number(vacina)));
    if (Number(departamento) > 0) q.set('departamento', String(Number(departamento)));
    return q.toString();
  }, [situacao, vacina, departamento]);
  const painel = useQuery({
    queryKey: [...CHAVE.vacinas, 'painel', consulta],
    queryFn: () => api.get(`/rh/vacinas${consulta ? `?${consulta}` : ''}`, RH.PainelVacinasResposta),
    enabled: permitido,
    placeholderData: keepPreviousData,
  });
  const { ocupado, fazer } = useAcaoRh([CHAVE.vacinas]);

  if (!permitido) return <SemPermissao />;
  const d = painel.data;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = new URLSearchParams();
    if (f.situacao) q.set('situacao', f.situacao);
    if (f.vacina) q.set('vacina', f.vacina);
    if (f.departamento) q.set('departamento', f.departamento);
    const qs = q.toString();
    void navegar(`${pathname}${qs ? `?${qs}` : ''}`);
  }

  return (
    <>
      <CabecalhoRh icone="bi-shield-plus" titulo="Vacinas dos funcionários">
        <Link to="/rh/vacinas/solicitacoes" className="btn btn-outline-primary btn-sm">
          <i className="bi bi-envelope-paper me-1" aria-hidden="true" /> Solicitações
          {d && d.paraValidar > 0 && (
            <span className="badge bg-info text-dark ms-1">{d.paraValidar} p/ validar</span>
          )}
        </Link>
        {pode('vaccines.config') && (
          <Link to="/admin/rh/vacinas" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-list-ul me-1" aria-hidden="true" /> Catálogo
          </Link>
        )}
        {pode('vaccines.edit') && (
          <button
            type="button"
            className="btn btn-warning btn-sm"
            disabled={ocupado}
            onClick={() =>
              void fazer(
                () =>
                  api.post('/rh/vacinas/solicitacoes/lote', RH.MensagemResposta, {
                    employee_id: '0',
                    include_pending: '',
                  }),
                B.vacinaConfirmarSolicitarTodos,
              )
            }
          >
            <i className="bi bi-send me-1" aria-hidden="true" /> Solicitar renovações
          </button>
        )}
      </CabecalhoRh>

      {d && (
        <div className="row g-2 mb-3">
          {RH.CARTOES_DO_PAINEL_VACINAS.map((k) => (
            <div key={k} className="col-6 col-md">
              <Link
                className="card stat-card shadow-sm text-decoration-none"
                to={`/rh/vacinas?situacao=${k}`}
              >
                <div className="card-body py-2 text-center">
                  <div className={`stat-value text-${COR_DO_CARTAO[k]} fs-4`}>{d.totais[k] ?? 0}</div>
                  <div className="stat-label">{S[k]}</div>
                </div>
              </Link>
            </div>
          ))}
        </div>
      )}

      <div className="filter-panel">
        <form
          className="row g-2 align-items-end"
          onSubmit={filtrar}
          role="search"
          aria-label="Filtrar vacinas"
        >
          <div className="col-md-3">
            <label className="form-label" htmlFor="vac-situacao">
              Status
            </label>
            <select
              id="vac-situacao"
              className="form-select form-select-sm"
              value={f.situacao}
              onChange={(e) => setF({ ...f, situacao: e.target.value })}
            >
              <option value="">Todos</option>
              {RH.SITUACOES_VACINA.map((s) => (
                <option key={s} value={s}>
                  {S[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="vac-vacina">
              Vacina
            </label>
            <select
              id="vac-vacina"
              className="form-select form-select-sm"
              value={f.vacina}
              onChange={(e) => setF({ ...f, vacina: e.target.value })}
            >
              <option value="">Qualquer</option>
              {d?.vacinas.map((v) => (
                <option key={v.id} value={String(v.id)}>
                  {v.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <label className="form-label" htmlFor="vac-departamento">
              Departamento
            </label>
            <select
              id="vac-departamento"
              className="form-select form-select-sm"
              value={f.departamento}
              onChange={(e) => setF({ ...f, departamento: e.target.value })}
            >
              <option value="">Todos</option>
              {d?.departamentos.map((x) => (
                <option key={x.id} value={String(x.id)}>
                  {x.rotulo}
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
          {painel.isPending ? (
            <CarregandoNoCartao />
          ) : painel.isError && !d ? (
            <FalhaNoCartao mensagem={textoDoErro(painel.error)} tentar={() => void painel.refetch()} />
          ) : (
            d && (
              <div className="table-responsive">
                <table
                  className="table table-sm table-hover mb-0 align-middle rh-painel-vacinas"
                  aria-busy={painel.isFetching}
                >
                  <caption className="visually-hidden">Vacinas dos funcionários</caption>
                  <thead className="table-light">
                    <tr>
                      <th scope="col">Funcionário</th>
                      {d.colunas.map((c) => (
                        <th key={c.id} scope="col" className="text-center" title={c.nome}>
                          <span aria-hidden="true">{RH.nomeCurtoDaVacina(c.nome)}</span>
                          <span className="visually-hidden">{c.nome}</span>
                        </th>
                      ))}
                      <th scope="col" className="text-center">
                        Outras
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.linhas.map((l) => (
                      <tr key={l.funcionarioId}>
                        <td className="text-nowrap">
                          <Link
                            to={linkDaFicha(l.funcionarioId)}
                            className="fw-semibold text-decoration-none"
                          >
                            {l.funcionario}
                          </Link>
                          {l.departamento && <small className="text-muted d-block">{l.departamento}</small>}
                        </td>
                        {l.celulas.map((c, i) => {
                          const rotulo = `${S[c.situacao]}${c.validade ? ` · válida até ${dataBr(c.validade)}` : ''}`;
                          return (
                            <td key={i} className="text-center">
                              <span className={`badge ${seloDaVacina(c.situacao)}`} title={rotulo}>
                                <span aria-hidden="true">
                                  {RH.simboloDaSituacaoVacina(c.situacao, c.doses, c.dosesTotal)}
                                </span>
                                <span className="visually-hidden">{rotulo}</span>
                              </span>
                              {c.naoVerificados > 0 && (
                                <>
                                  {' '}
                                  <span
                                    className="badge bg-info text-dark"
                                    title="comprovante enviado pelo funcionário, aguardando validação"
                                  >
                                    validar
                                  </span>
                                </>
                              )}
                            </td>
                          );
                        })}
                        <td className="text-center small text-muted">{l.outras > 0 ? l.outras : '—'}</td>
                      </tr>
                    ))}
                    {d.linhas.length === 0 && (
                      <tr>
                        <td colSpan={d.colunas.length + 2} className="text-center text-muted py-4">
                          {B.vacinaNenhumFuncionario}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
        <div className="card-footer small text-muted">
          Legenda: ✓ em dia · ! vencendo (≤ {M.diasAlerta} dias; reforços de 5/10 anos: ≤ {M.diasAlertaLongo})
          · ✗ vencida · n/n esquema incompleto (ou sorologia pendente) · — pendente · n/a não se aplica
          (dispensa) · NR não respondedor (suscetível: não vacinar mais; conduta pós-exposição em acidente).
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Solicitações (V/vaccines/requests.php)

export function SolicitacoesVacina() {
  const { pode } = useRh();
  useTituloDaTela('Solicitações de vacina');
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navegar = useNavigate();
  const permitido = pode('vaccines.view');
  const statusDaUrl = params.get('status') ?? '';
  const [status, setStatus] = useState(statusDaUrl);
  useEffect(() => setStatus(statusDaUrl), [statusDaUrl]);
  const valido = (RH.STATUS_SOLICITACAO_VACINA as readonly string[]).includes(statusDaUrl);
  const lista = useQuery({
    queryKey: [...CHAVE.vacinas, 'solicitacoes', valido ? statusDaUrl : ''],
    queryFn: () =>
      api.get(
        `/rh/vacinas/solicitacoes${valido ? `?status=${statusDaUrl}` : ''}`,
        RH.SolicitacoesVacinaResposta,
      ),
    enabled: permitido,
    placeholderData: keepPreviousData,
  });
  const { ocupado, fazer } = useAcaoRh([CHAVE.vacinas]);
  if (!permitido) return <SemPermissao />;
  const d = lista.data;

  return (
    <>
      <CabecalhoRh icone="bi-envelope-paper" titulo="Solicitações de vacina">
        <Link to="/rh/vacinas" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Painel de vacinas
        </Link>
      </CabecalhoRh>
      <div className="filter-panel">
        <form
          className="row g-2 align-items-end"
          role="search"
          aria-label="Filtrar solicitações"
          onSubmit={(e) => {
            e.preventDefault();
            void navegar(status ? `${pathname}?status=${status}` : pathname);
          }}
        >
          <div className="col-md-3">
            <label className="form-label" htmlFor="sol-status">
              Status
            </label>
            <select
              id="sol-status"
              className="form-select form-select-sm"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">Todas</option>
              {RH.STATUS_SOLICITACAO_VACINA.map((s) => (
                <option key={s} value={s}>
                  {RH.ROTULOS_STATUS_SOLICITACAO_VACINA[s]}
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
          ) : lista.isError && !d ? (
            <FalhaNoCartao mensagem={textoDoErro(lista.error)} tentar={() => void lista.refetch()} />
          ) : (
            d && (
              <>
                {d.cortado && (
                  <p className="small text-muted px-3 pt-2 mb-0" role="status">
                    Mostrando as {RH.LIMITES_PARTE_B.solicitacoesVacina} primeiras; use o filtro de status.
                  </p>
                )}
                <div className="table-responsive">
                  <table
                    className="table table-sm table-hover mb-0 align-middle"
                    aria-busy={lista.isFetching}
                  >
                    <caption className="visually-hidden">Solicitações de vacina</caption>
                    <thead className="table-light">
                      <tr>
                        <th scope="col">Funcionário</th>
                        <th scope="col">Vacina</th>
                        <th scope="col">Tipo</th>
                        <th scope="col">Prazo</th>
                        <th scope="col">Status</th>
                        <th scope="col">Aberta em</th>
                        <th scope="col" className="text-end">
                          <span className="visually-hidden">Ações</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.itens.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <Link
                              to={linkDaFicha(r.funcionarioId)}
                              className="fw-semibold text-decoration-none"
                            >
                              {r.funcionario}
                            </Link>
                            {r.departamento && <small className="text-muted d-block">{r.departamento}</small>}
                          </td>
                          <td>{r.vacina}</td>
                          <td>
                            <span
                              className={`badge ${r.tipo === 'pendente' ? 'bg-secondary' : 'bg-warning text-dark'}`}
                            >
                              {RH.ROTULOS_TIPO_SOLICITACAO_VACINA[r.tipo]}
                            </span>
                            {r.automatica && <small className="text-muted d-block">automática</small>}
                          </td>
                          <td className="small">{r.prazo ? dataBr(r.prazo) : '—'}</td>
                          <td>
                            <span className={`badge ${seloDaSolicitacao(r.status)}`}>
                              {RH.ROTULOS_STATUS_SOLICITACAO_VACINA[r.status]}
                            </span>
                          </td>
                          <td className="small text-muted text-nowrap">{dataHoraBr(r.abertaEm)}</td>
                          <td className="text-end text-nowrap">
                            {pode('vaccines.edit') &&
                              (RH.STATUS_SOLICITACAO_EM_ABERTO as readonly string[]).includes(r.status) && (
                                <button
                                  type="button"
                                  className="btn btn-outline-secondary btn-action"
                                  title="Cancelar"
                                  aria-label={`Cancelar a solicitação de ${r.vacina} de ${r.funcionario}`}
                                  disabled={ocupado}
                                  onClick={() =>
                                    void fazer(
                                      () =>
                                        api.post(
                                          `/rh/vacinas/solicitacoes/${r.id}/cancelar`,
                                          RH.MensagemResposta,
                                        ),
                                      B.vacinaConfirmarCancelar,
                                    )
                                  }
                                >
                                  <i className="bi bi-x-lg" aria-hidden="true" />
                                </button>
                              )}
                          </td>
                        </tr>
                      ))}
                      {d.itens.length === 0 && (
                        <tr>
                          <td colSpan={7} className="text-center text-muted py-4">
                            {B.vacinaNenhumaSolicitacao}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )
          )}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Aba Vacinas da ficha (V/employees/_vaccines_tab.php)

/** Quantas vacinas pedem atenção (o selo da aba, C/EmployeeController.php:323-325). */
export function alertasDeVacina(d: RH.FichaVacinasResposta | undefined): number {
  if (!d) return 0;
  return d.avaliacoes.filter((a) => (RH.SITUACOES_ALERTA_VACINA as readonly string[]).includes(a.situacao))
    .length;
}

export function useVacinasDaFicha(id: number, habilitado: boolean) {
  return useQuery({
    queryKey: CHAVE.vacinasDaFicha(id),
    queryFn: () => api.get(`/rh/funcionarios/${id}/vacinas`, RH.FichaVacinasResposta),
    enabled: habilitado,
  });
}

const ROTULO_CATEGORIA_CURTO: Record<string, string> = {
  obrigatoria: 'Obrigatória',
  pni_rotina: 'PNI',
};

/** A coluna "Doses" (V/employees/_vaccines_tab.php:58). */
function colunaDoses(a: RH.AvaliacaoVacinaDaFicha) {
  if (a.situacao === 'nao_aplica') return '—';
  if (a.esquemaPrevio) return `esquema anterior${a.doses ? ` + ${a.doses} dose(s)` : ''}`;
  if (a.doses > a.dosesTotal)
    return (
      <>
        {a.doses}{' '}
        <small className="text-muted">
          (esquema {a.dosesTotal}
          {a.reforcoMeses ? ' + reforço' : ' + dose(s) extra'})
        </small>
      </>
    );
  return `${a.doses} / ${a.dosesTotal}`;
}

/** A coluna "Validade / próxima" (V/employees/_vaccines_tab.php:69). */
function colunaValidade(a: RH.AvaliacaoVacinaDaFicha): string {
  if (a.sorologiaPendenteMarcada)
    return `sorologia pendente${a.sorologiaPendente ? ` (colher a partir de ${dataBr(a.sorologiaPendente)})` : ''}`;
  if (a.situacao === 'incompleta' && a.proximaDose) return `próxima dose: ${dataBr(a.proximaDose)}`;
  if (a.validade) return `válida até ${dataBr(a.validade)}`;
  if (a.proximaDose) return `próxima dose: ${dataBr(a.proximaDose)}`;
  if (a.situacao === 'em_dia') return 'sem reforço';
  if (a.situacao === 'nao_respondedor') return 'não aplicar mais doses';
  return '—';
}

/** O rótulo de um registro no histórico (V/employees/_vaccines_tab.php:90). */
function rotuloDoRegistro(r: RH.RegistroVacinaDaFicha): string {
  if (r.tipo === 'dose') return r.rotuloDose || `${r.dose ?? 0}ª dose`;
  if (r.tipo === 'sorologia') return 'Sorologia';
  if (r.tipo === 'esquema_previo') return 'Esquema anterior';
  return 'Dispensa';
}

function detalheDoRegistro(r: RH.RegistroVacinaDaFicha): string {
  if (r.tipo === 'sorologia') return r.resultado ?? '';
  if (r.tipo === 'dispensa' || r.tipo === 'esquema_previo') return r.motivo ?? '';
  return r.validade ? `até ${dataBr(r.validade)}` : '';
}

export function AbaVacinas({ funcionarioId, anonimizado }: { funcionarioId: number; anonimizado: boolean }) {
  const { pode } = useRh();
  const consulta = useVacinasDaFicha(funcionarioId, pode('vaccines.view'));
  const cliente = useQueryClient();
  const chaves = [CHAVE.vacinasDaFicha(funcionarioId), CHAVE.vacinas];
  const { ocupado, fazer } = useAcaoRh(chaves);
  const [historico, setHistorico] = useState<Set<number>>(new Set());
  const [registrar, setRegistrar] = useState(false);
  const podeEditar = pode('vaccines.edit') && !anonimizado;
  const podeExcluir = pode('vaccines.delete') && !anonimizado;

  if (consulta.isPending) return <CarregandoNoCartao />;
  if (consulta.isError)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  const d = consulta.data;
  const aguardando = d.avaliacoes.reduce((n, a) => n + a.naoVerificados, 0);
  const abertas = d.solicitacoes.filter((s) =>
    (RH.STATUS_SOLICITACAO_EM_ABERTO as readonly string[]).includes(s.status),
  );
  const registrosDe = (vacinaId: number) => d.registros.filter((r) => r.vacinaId === vacinaId);
  const visiveis = d.avaliacoes.filter((a) => a.aplicaATodos || registrosDe(a.vacinaId).length > 0);
  const outras = d.avaliacoes.filter((a) => !a.aplicaATodos && registrosDe(a.vacinaId).length === 0);
  const alternarHistorico = (id: number) =>
    setHistorico((h) => {
      const n = new Set(h);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const atualizar = async () => {
    for (const k of chaves) await cliente.invalidateQueries({ queryKey: k });
  };

  return (
    <div>
      {aguardando > 0 && (
        <div className="alert alert-info py-2 small">
          <i className="bi bi-hourglass-split me-1" aria-hidden="true" /> {aguardando} comprovante(s)
          enviado(s) pelo funcionário aguardando validação.
        </div>
      )}
      {podeEditar && (
        <>
          <div className="d-flex flex-wrap gap-2 mb-3">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              aria-expanded={registrar}
              aria-controls="rh-vac-registro"
              onClick={() => setRegistrar((v) => !v)}
            >
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Registrar dose / dispensa / sorologia /
              esquema anterior
            </button>
            <button
              type="button"
              className="btn btn-outline-warning btn-sm"
              disabled={ocupado}
              onClick={() =>
                void fazer(
                  () =>
                    api.post('/rh/vacinas/solicitacoes/lote', RH.MensagemResposta, {
                      employee_id: String(funcionarioId),
                      include_pending: '1',
                    }),
                  'Solicitar ao funcionário os comprovantes de todas as vacinas vencidas, vencendo ou pendentes?',
                )
              }
            >
              <i className="bi bi-send me-1" aria-hidden="true" /> Solicitar regularização de tudo
            </button>
          </div>
          <div id="rh-vac-registro" hidden={!registrar} className="mb-3">
            <RegistroDeVacina funcionarioId={funcionarioId} avaliacoes={d.avaliacoes} aoGravar={atualizar} />
          </div>
        </>
      )}

      <div className="table-responsive">
        <table className="table table-sm table-hover align-middle">
          <caption className="visually-hidden">Vacinas do funcionário</caption>
          <thead>
            <tr>
              <th scope="col">Vacina</th>
              <th scope="col">Doses</th>
              <th scope="col">Última</th>
              <th scope="col">Validade / próxima</th>
              <th scope="col">Status</th>
              <th scope="col" className="text-end">
                <span className="visually-hidden">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visiveis.map((a) => {
              const regs = registrosDe(a.vacinaId);
              const req = abertas.find((s) => s.vacinaId === a.vacinaId);
              const aberto = historico.has(a.vacinaId);
              const u = a.ultimaAplicada;
              const sorologiaQueNaoConta =
                !a.sorologia && !a.sorologiaNoCatalogo && regs.some((r) => r.tipo === 'sorologia');
              const podePedir =
                podeEditar && !req && (RH.SITUACOES_ALERTA_VACINA as readonly string[]).includes(a.situacao);
              return [
                <tr key={a.vacinaId}>
                  <td>
                    <span className="fw-semibold">{a.vacina}</span>{' '}
                    <span className={`badge ${seloDaCategoria(a.categoria)} ms-1 rh-selo-mini`}>
                      {ROTULO_CATEGORIA_CURTO[a.categoria] ?? 'Recomendada'}
                    </span>
                    {a.inativa && (
                      <>
                        {' '}
                        <span className="badge bg-light text-muted border rh-selo-mini">
                          inativa no catálogo
                        </span>
                      </>
                    )}
                    <small className="text-muted d-block">{a.esquema ?? ''}</small>
                    {a.sorologia && (
                      <small className={`d-block ${a.sorologia.reagente ? 'text-success' : 'text-danger'}`}>
                        Sorologia {dataBr(a.sorologia.aplicadaEm)}:{' '}
                        {a.sorologia.reagente ? 'reagente (imune)' : 'não reagente'}
                      </small>
                    )}
                    {sorologiaQueNaoConta && (
                      <small className="d-block text-muted">
                        Sorologia registrada não conta: esta vacina não tem sorologia associada no catálogo.
                      </small>
                    )}
                    {a.nota && (
                      <small
                        className={`d-block text-danger${a.situacao === 'nao_respondedor' ? ' fw-semibold' : ''}`}
                      >
                        {a.nota}
                      </small>
                    )}
                  </td>
                  <td>{colunaDoses(a)}</td>
                  <td className="small">
                    {u ? (
                      <>
                        {dataBr(u.aplicadaEm)}
                        {u.naoConta && (
                          <>
                            {' '}
                            <span className="badge bg-danger-subtle text-danger-emphasis border">
                              não conta
                            </span>
                          </>
                        )}
                        {u.lote && (
                          <>
                            <br />
                            <span className="text-muted">lote {u.lote}</span>
                          </>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="small">{colunaValidade(a)}</td>
                  <td>
                    <span className={`badge ${seloDaVacina(a.situacao)}`}>{S[a.situacao]}</span>
                    {a.naoVerificados > 0 && (
                      <>
                        {' '}
                        <span
                          className="badge bg-info text-dark"
                          title="comprovante enviado pelo funcionário"
                        >
                          validar
                        </span>
                      </>
                    )}
                    {req && (
                      <small className="d-block text-muted">
                        solicitação: {RH.ROTULOS_STATUS_SOLICITACAO_VACINA[req.status]}
                      </small>
                    )}
                  </td>
                  <td className="text-end text-nowrap">
                    <button
                      type="button"
                      className="btn btn-outline-secondary btn-action"
                      title="Histórico"
                      aria-label={`Histórico de ${a.vacina}`}
                      aria-expanded={aberto}
                      aria-controls={`rh-vac-hist-${a.vacinaId}`}
                      onClick={() => alternarHistorico(a.vacinaId)}
                    >
                      <i className="bi bi-clock-history" aria-hidden="true" />
                    </button>
                    {podePedir && (
                      <>
                        {' '}
                        <button
                          type="button"
                          className="btn btn-outline-warning btn-action"
                          title="Solicitar ao funcionário"
                          aria-label={`Solicitar ao funcionário o comprovante de ${a.vacina}`}
                          disabled={ocupado}
                          onClick={() =>
                            void fazer(() =>
                              api.post('/rh/vacinas/solicitacoes', RH.MensagemResposta, {
                                employee_id: String(funcionarioId),
                                vaccine_id: String(a.vacinaId),
                                kind:
                                  a.situacao === 'vencida' || a.situacao === 'vencendo'
                                    ? 'renovacao'
                                    : 'pendente',
                                message: '',
                                due_date: '',
                              }),
                            )
                          }
                        >
                          <i className="bi bi-send" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </td>
                </tr>,
                <tr key={`h${a.vacinaId}`} id={`rh-vac-hist-${a.vacinaId}`} hidden={!aberto}>
                  <td colSpan={6} className="bg-light small">
                    {regs.length === 0 ? (
                      <span className="text-muted">Sem registros.</span>
                    ) : (
                      <table className="table table-sm mb-0">
                        <caption className="visually-hidden">Histórico de {a.vacina}</caption>
                        <tbody>
                          {regs.map((r) => (
                            <LinhaDoHistorico
                              key={r.id}
                              r={r}
                              naoConta={a.idsNaoContam.includes(r.id)}
                              podeEditar={podeEditar}
                              podeExcluir={podeExcluir}
                              ocupado={ocupado}
                              fazer={fazer}
                            />
                          ))}
                        </tbody>
                      </table>
                    )}
                  </td>
                </tr>,
              ];
            })}
          </tbody>
        </table>
      </div>

      {outras.length > 0 && (
        <div className="small text-muted">
          Outras vacinas disponíveis para registro: {outras.map((a) => a.vacina).join(', ')}.
          {pode('vaccines.config') && (
            <>
              {' '}
              <Link to="/admin/rh/vacinas">Gerenciar catálogo</Link>.
            </>
          )}
        </div>
      )}

      {d.solicitacoes.length > 0 && (
        <>
          <h3 className="h6 fw-semibold mt-3 mb-2">Solicitações</h3>
          <ul className="list-group list-group-flush small">
            {d.solicitacoes.map((s) => (
              <li
                key={s.id}
                className="list-group-item d-flex justify-content-between align-items-center px-0 flex-wrap gap-1"
              >
                <span>
                  {s.vacina} · {s.tipo === 'pendente' ? 'regularização' : 'renovação'} ·{' '}
                  {dataHoraBr(s.abertaEm)}
                  {s.pedidoPor ? ` por ${s.pedidoPor}` : s.automatica ? ' (automática)' : ''}
                </span>
                <span>
                  <span className={`badge ${seloDaSolicitacao(s.status)}`}>
                    {RH.ROTULOS_STATUS_SOLICITACAO_VACINA[s.status]}
                  </span>
                  {podeEditar &&
                    (RH.STATUS_SOLICITACAO_EM_ABERTO as readonly string[]).includes(s.status) && (
                      <button
                        type="button"
                        className="btn btn-outline-secondary btn-action ms-1"
                        title="Cancelar"
                        aria-label={`Cancelar a solicitação de ${s.vacina}`}
                        disabled={ocupado}
                        onClick={() =>
                          void fazer(() =>
                            api.post(`/rh/vacinas/solicitacoes/${s.id}/cancelar`, RH.MensagemResposta),
                          )
                        }
                      >
                        <i className="bi bi-x-lg" aria-hidden="true" />
                      </button>
                    )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function LinhaDoHistorico({
  r,
  naoConta,
  podeEditar,
  podeExcluir,
  ocupado,
  fazer,
}: {
  r: RH.RegistroVacinaDaFicha;
  naoConta: boolean;
  podeEditar: boolean;
  podeExcluir: boolean;
  ocupado: boolean;
  fazer: (executar: () => Promise<RH.MensagemResposta>, pergunta?: string) => Promise<boolean>;
}) {
  const [aplicada, setAplicada] = useState(r.aplicadaEm ?? '');
  const [dose, setDose] = useState(String(r.dose ?? 0));
  const validar = (rejeitar: boolean) =>
    fazer(
      () =>
        api.post(`/rh/vacinas/registros/${r.id}/validacao`, RH.MensagemResposta, {
          reject: rejeitar ? '1' : '',
          applied_at: aplicada,
          dose_number: dose,
          valid_until: '',
        }),
      rejeitar
        ? 'Recusar este comprovante? O registro será apagado e a solicitação volta a aguardar.'
        : undefined,
    );
  const detalhe = detalheDoRegistro(r);
  return (
    <tr>
      <td className="rh-vac-rotulo">{rotuloDoRegistro(r)}</td>
      <td className="text-nowrap">{r.aplicadaEm ? dataBr(r.aplicadaEm) : '—'}</td>
      <td className="text-break">
        {detalhe}
        {naoConta && (
          <>
            {' '}
            <span className="badge bg-danger-subtle text-danger-emphasis border">
              não conta: antes do intervalo mínimo
            </span>
          </>
        )}
        {r.lote ? ` · lote ${r.lote}` : ''}
        {r.observacoes ? ` · ${r.observacoes}` : ''}
      </td>
      <td className="text-end text-nowrap">
        {r.temArquivo && (
          <a
            className="btn btn-outline-secondary btn-action"
            href={urlDoArquivo(BASE, 'vaccine', r.id)}
            title="Comprovante"
            aria-label={`Comprovante de ${rotuloDoRegistro(r)}`}
          >
            <i className="bi bi-paperclip" aria-hidden="true" />
          </a>
        )}{' '}
        {!r.verificado && podeEditar ? (
          <form
            className="d-inline-flex gap-1 align-items-center"
            aria-label={`Validar o comprovante de ${rotuloDoRegistro(r)}`}
            onSubmit={(e) => {
              e.preventDefault();
              void validar(false);
            }}
          >
            <input
              type="date"
              className="form-control form-control-sm rh-vac-data"
              min={LIMITES_DE_DATA.min}
              max={LIMITES_DE_DATA.max}
              title="Data de aplicação"
              aria-label="Data de aplicação"
              value={aplicada}
              onChange={(e) => setAplicada(e.target.value)}
            />
            <input
              type="number"
              className="form-control form-control-sm rh-vac-dose"
              min={1}
              max={20}
              title="Dose nº"
              aria-label="Dose nº"
              value={dose}
              onChange={(e) => setDose(e.target.value)}
            />
            <button type="submit" className="btn btn-success btn-action" title="Validar" disabled={ocupado}>
              <i className="bi bi-check-lg" aria-hidden="true" />
              <span className="visually-hidden">Validar</span>
            </button>
            <button
              type="button"
              className="btn btn-outline-danger btn-action"
              title="Recusar comprovante"
              disabled={ocupado}
              onClick={() => void validar(true)}
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
              <span className="visually-hidden">Recusar comprovante</span>
            </button>
          </form>
        ) : (
          podeExcluir && (
            <button
              type="button"
              className="btn btn-outline-danger btn-action"
              title="Excluir"
              aria-label={`Excluir o registro ${rotuloDoRegistro(r)}`}
              disabled={ocupado}
              onClick={() =>
                void fazer(
                  () => api.excluir(`/rh/vacinas/registros/${r.id}`, RH.MensagemResposta),
                  'Excluir este registro?',
                )
              }
            >
              <i className="bi bi-trash" aria-hidden="true" />
            </button>
          )
        )}
      </td>
    </tr>
  );
}

/** O formulário recolhível de registro (dose, sorologia, dispensa, esquema anterior). */
function RegistroDeVacina({
  funcionarioId,
  avaliacoes,
  aoGravar,
}: {
  funcionarioId: number;
  avaliacoes: RH.AvaliacaoVacinaDaFicha[];
  aoGravar: () => Promise<void>;
}) {
  const vazio = {
    vaccine_id: avaliacoes[0] ? String(avaliacoes[0].vacinaId) : '',
    kind: 'dose' as RH.TipoRegistroVacina,
    applied_at: '',
    dose_number: '',
    batch: '',
    manufacturer: '',
    valid_until: '',
    dose_label: '',
    result: '',
    reason: '',
    notes: '',
  };
  const [c, setC] = useState(vazio);
  const arquivo = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { enviar, progresso } = useEnvioRh();
  const previo = c.kind === 'esquema_previo';
  const mudar = (k: keyof typeof vazio) => (v: string) => setC((x) => ({ ...x, [k]: v }));

  async function gravar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    const f = arquivo.current?.files?.[0];
    if (arquivoGrande(f)) {
      setErro(B.vacinaComprovanteRecusado('Arquivo muito grande. Máximo: 5MB.'));
      return;
    }
    setOcupado(true);
    setErro(null);
    const dados = new FormData();
    dados.append('employee_id', String(funcionarioId));
    for (const [k, v] of Object.entries(c)) dados.append(k, v);
    if (f) dados.append('file', f, f.name);
    try {
      const r = await enviar('POST', '/rh/vacinas/registros', dados);
      avisarRh(r.tipo, r.mensagem);
      setC({ ...vazio, vaccine_id: c.vaccine_id });
      if (arquivo.current) arquivo.current.value = '';
      await aoGravar();
    } catch (falha) {
      if (envioCancelado(falha)) return;
      setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="card card-body bg-light">
      <form
        className="row g-2"
        encType="multipart/form-data"
        onSubmit={(e) => void gravar(e)}
        aria-label="Registrar vacina"
      >
        <div className="col-12">
          <ErrosDoFormulario erro={erro} />
        </div>
        <div className="col-md-5">
          <label className="form-label small required" htmlFor="vac-r-vacina">
            Vacina
          </label>
          <select
            id="vac-r-vacina"
            className="form-select form-select-sm"
            required
            value={c.vaccine_id}
            onChange={(e) => mudar('vaccine_id')(e.target.value)}
          >
            {avaliacoes.map((a) => (
              <option key={a.vacinaId} value={String(a.vacinaId)}>
                {a.vacina}
              </option>
            ))}
          </select>
        </div>
        <div className="col-md-3">
          <label className="form-label small" htmlFor="vac-r-tipo">
            Tipo
          </label>
          <select
            id="vac-r-tipo"
            className="form-select form-select-sm"
            value={c.kind}
            onChange={(e) => mudar('kind')(e.target.value)}
          >
            <option value="dose">Dose aplicada</option>
            <option value="sorologia">Sorologia (exame)</option>
            <option value="dispensa">Dispensa / não se aplica</option>
            <option value="esquema_previo">{RH.ROTULO_ESQUEMA_PREVIO}</option>
          </select>
        </div>
        <div className="col-md-2">
          <label className="form-label small" htmlFor="vac-r-data">
            Data
          </label>
          <input
            id="vac-r-data"
            type="date"
            className="form-control form-control-sm"
            min={LIMITES_DE_DATA.min}
            max={hojeIso()}
            value={c.applied_at}
            onChange={(e) => mudar('applied_at')(e.target.value)}
          />
        </div>
        <div className="col-md-2">
          <label className="form-label small" htmlFor="vac-r-dose">
            Dose nº
          </label>
          <input
            id="vac-r-dose"
            type="number"
            className="form-control form-control-sm"
            min={1}
            max={20}
            placeholder="auto"
            value={c.dose_number}
            onChange={(e) => mudar('dose_number')(e.target.value)}
          />
        </div>
        <div className="col-md-3">
          <label className="form-label small" htmlFor="vac-r-lote">
            Lote
          </label>
          <input
            id="vac-r-lote"
            className="form-control form-control-sm"
            maxLength={60}
            value={c.batch}
            onChange={(e) => mudar('batch')(e.target.value)}
          />
        </div>
        <div className="col-md-3">
          <label className="form-label small" htmlFor="vac-r-fabricante">
            Fabricante
          </label>
          <input
            id="vac-r-fabricante"
            className="form-control form-control-sm"
            maxLength={80}
            value={c.manufacturer}
            onChange={(e) => mudar('manufacturer')(e.target.value)}
          />
        </div>
        <div className="col-md-3">
          <label className="form-label small" htmlFor="vac-r-validade">
            Validade (se diferente)
          </label>
          <input
            id="vac-r-validade"
            type="date"
            className="form-control form-control-sm"
            min={LIMITES_DE_DATA.min}
            max={LIMITES_DE_DATA.max}
            value={c.valid_until}
            onChange={(e) => mudar('valid_until')(e.target.value)}
          />
        </div>
        <div className="col-md-3">
          <label className="form-label small" htmlFor="vac-r-rotulo">
            Rótulo (ex.: Reforço)
          </label>
          <input
            id="vac-r-rotulo"
            className="form-control form-control-sm"
            maxLength={40}
            value={c.dose_label}
            onChange={(e) => mudar('dose_label')(e.target.value)}
          />
        </div>
        {c.kind === 'sorologia' && (
          <div className="col-md-3">
            <label className="form-label small required" htmlFor="vac-r-resultado">
              Resultado
            </label>
            <select
              id="vac-r-resultado"
              className="form-select form-select-sm"
              required
              value={c.result}
              onChange={(e) => mudar('result')(e.target.value)}
            >
              <option value="">— escolha —</option>
              <option value="reagente">Reagente (imune)</option>
              <option value="nao_reagente">Não reagente</option>
            </select>
          </div>
        )}
        {(c.kind === 'dispensa' || previo) && (
          <div className="col-md-6">
            <label className="form-label small" htmlFor="vac-r-motivo">
              {previo ? 'Comprovação' : 'Motivo da dispensa'}
            </label>
            <input
              id="vac-r-motivo"
              className="form-control form-control-sm"
              maxLength={200}
              placeholder={
                previo
                  ? 'ex.: cartão de vacina da infância'
                  : 'ex.: já teve a doença / contraindicação médica'
              }
              value={c.reason}
              onChange={(e) => mudar('reason')(e.target.value)}
            />
          </div>
        )}
        {previo && (
          <div className="col-12 small text-muted">
            Use quando o comprovante mostra o esquema básico completo (ex.: dT da infância) sem as datas das
            doses: conta como esquema completo e o reforço segue a data da última dose registrada. Não precisa
            de data.
          </div>
        )}
        <div className="col-md-4">
          <label className="form-label small" htmlFor="vac-r-arquivo">
            Comprovante (PDF/imagem)
          </label>
          <input
            id="vac-r-arquivo"
            ref={arquivo}
            type="file"
            className="form-control form-control-sm"
            accept=".pdf,.jpg,.jpeg,.png"
          />
          <BarraDeEnvio progresso={progresso} />
        </div>
        <div className="col-md-8">
          <label className="form-label small" htmlFor="vac-r-obs">
            Observações
          </label>
          <input
            id="vac-r-obs"
            className="form-control form-control-sm"
            maxLength={2000}
            value={c.notes}
            onChange={(e) => mudar('notes')(e.target.value)}
          />
        </div>
        <div className="col-12">
          <button type="submit" className="btn btn-primary btn-sm" disabled={ocupado} aria-busy={ocupado}>
            <i className="bi bi-check-lg me-1" aria-hidden="true" /> Salvar
          </button>
        </div>
      </form>
    </div>
  );
}
