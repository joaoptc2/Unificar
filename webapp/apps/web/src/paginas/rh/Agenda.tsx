/**
 * Agenda do RH — V/schedules/index.php e form.php (RHB28–RHB33). O PHP
 * desenhava o mês com o FullCalendar de CDN, que a CSP do app bloqueia: o app
 * usa a grade do mês comum à Manutenção (DR112, XR106), com o mês no
 * endereço (`?mes=AAAA-MM`; fora do padrão, o mês corrente de São Paulo, D11),
 * a lista do mês embaixo e a janela do compromisso (Data, Funcionário, Tipo,
 * Descrição e "Editar" para quem tem schedules.edit). Clicar num dia abre o
 * novo com a data para quem tem schedules.create (o número do dia é o link,
 * para o teclado).
 *
 * A agenda não mostra CID nem texto clínico (RHB33): os eventos chegam do
 * servidor como estão gravados, e os de afastamento já são gravados sem CID
 * (XR2, XR4, XR29 da parte a). O nome do funcionário aparece a quem tem
 * schedules.view, como no PHP (DR113).
 *
 * Divergências: o formulário de edição tem "Excluir" para quem tem
 * schedules.delete (XR116, DR126); a edição valida título e data (XR114); o
 * fim igual ou antes do início pede "Termina no dia seguinte" e a agenda
 * mostra "(dia seguinte)" (XR127, XR133).
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { GradeDoMes } from '../../componentes/GradeDoMes';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  CHAVE,
  foraDoFormulario,
  dataBr,
  ErrosDoFormulario,
  FalhaNoCartao,
  hojeIso,
  LIMITES_DE_DATA,
  SemPermissao,
  textoDoErro,
  useRh,
} from './comum';
import { B, CabecalhoRh, diasNoMes, mesCorrente, OpcoesRh, somarMes } from './comumParteB';

/** Até 3 eventos por dia na grade, como o Calendário da Manutenção; a lista embaixo traz todos. */
const EVENTOS_POR_DIA = 3;

const rotuloDoTipo = (t: string) => RH.ROTULOS_TIPO_EVENTO_AGENDA[t as RH.TipoEventoAgenda] ?? t;

/** "dd/mm/aaaa" ou "dd/mm/aaaa, HH:MM" (a janela do PHP mostrava o `toLocaleString` do início). */
function quando(ev: RH.EventoAgenda): string {
  return ev.inicio ? `${dataBr(ev.data)}, ${ev.inicio}` : dataBr(ev.data);
}

/** "HH:MM – HH:MM", com "(dia seguinte)" quando o compromisso passa da meia-noite (XR133). */
function horario(ev: RH.EventoAgenda): string {
  if (!ev.inicio) return 'Dia inteiro';
  if (!ev.fim) return ev.inicio;
  const seguinte = RH.terminaNoDiaSeguinte(ev.inicio, ev.fim) ? ` ${B.agendaSufixoDiaSeguinte}` : '';
  return `${ev.inicio} – ${ev.fim}${seguinte}`;
}

const anoDentro = (mes: string) =>
  Number(mes.slice(0, 4)) >= Number(LIMITES_DE_DATA.min.slice(0, 4)) &&
  Number(mes.slice(0, 4)) <= Number(LIMITES_DE_DATA.max.slice(0, 4));

export function Agenda() {
  const { pode } = useRh();
  const [params] = useSearchParams();
  const navegar = useNavigate();
  const mes = RH.mesDaEscala(params.get('mes') ?? undefined, mesCorrente());
  const rotulo = RH.mesPorExtenso(mes);
  useTituloDaTela(`Agenda — ${rotulo}`);
  const permitido = pode('schedules.view');
  const podeCriar = pode('schedules.create');
  const fim = `${mes}-${String(diasNoMes(mes)).padStart(2, '0')}`;
  const eventos = useQuery({
    queryKey: [...CHAVE.agenda, 'eventos', mes],
    queryFn: () => api.get(`/rh/agenda/eventos?inicio=${mes}-01&fim=${fim}`, RH.EventosAgendaResposta),
    enabled: permitido,
  });
  const [aberto, setAberto] = useState<RH.EventoAgenda | null>(null);

  const porDia = useMemo(() => {
    const m = new Map<string, RH.EventoAgenda[]>();
    for (const ev of eventos.data?.eventos ?? []) {
      const l = m.get(ev.data) ?? [];
      l.push(ev);
      m.set(ev.data, l);
    }
    return m;
  }, [eventos.data]);

  if (!permitido) return <SemPermissao />;

  const anterior = somarMes(mes, -1);
  const proximo = somarMes(mes, 1);
  const hoje = hojeIso();
  const lista = eventos.data?.eventos ?? [];

  return (
    <>
      <CabecalhoRh icone="bi-calendar3" titulo="Agenda">
        {podeCriar && (
          <Link to="/rh/agenda/novo" className="btn btn-primary btn-sm">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo Compromisso
          </Link>
        )}
      </CabecalhoRh>

      <div className="card border-0 shadow-sm mb-4">
        <div className="card-body">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <nav className="d-flex gap-1" aria-label="Meses">
              {anoDentro(anterior) && (
                <Link
                  className="btn btn-outline-secondary btn-sm"
                  to={`/rh/agenda?mes=${anterior}`}
                  aria-label="Mês anterior"
                  title="Mês anterior"
                >
                  <i className="bi bi-chevron-left" aria-hidden="true" />
                </Link>
              )}
              {anoDentro(proximo) && (
                <Link
                  className="btn btn-outline-secondary btn-sm"
                  to={`/rh/agenda?mes=${proximo}`}
                  aria-label="Próximo mês"
                  title="Próximo mês"
                >
                  <i className="bi bi-chevron-right" aria-hidden="true" />
                </Link>
              )}
              <Link
                className={`btn btn-outline-secondary btn-sm${mes === mesCorrente() ? ' disabled' : ''}`}
                to="/rh/agenda"
                aria-disabled={mes === mesCorrente() || undefined}
              >
                Hoje
              </Link>
            </nav>
            <h2 className="h5 mb-0 rh-agenda-titulo" aria-live="polite">
              {rotulo}
            </h2>
            <span className="d-none d-md-inline" aria-hidden="true" />
          </div>
          {eventos.isPending ? (
            <CarregandoNoCartao />
          ) : eventos.isError ? (
            <FalhaNoCartao mensagem={textoDoErro(eventos.error)} tentar={() => void eventos.refetch()} />
          ) : (
            <>
              {eventos.data.cortado && (
                <div className="alert alert-warning small" role="status">
                  Este mês tem mais de {RH.LIMITES_PARTE_B.eventosFeedAgenda} eventos; a grade mostra os
                  primeiros.
                </div>
              )}
              <div className="rh-agenda-grade">
                <GradeDoMes
                  mes={mes}
                  hoje={hoje}
                  legenda={`Agenda de ${rotulo}`}
                  classe="man-calendario"
                  aoClicarNoDia={
                    podeCriar ? (d) => void navegar(`/rh/agenda/novo?data=${d.data}`) : undefined
                  }
                  conteudo={({ data, numero, hoje: ehHoje }) => {
                    const evs = porDia.get(data) ?? [];
                    return (
                      <>
                        <div className={`fw-semibold small${ehHoje ? ' text-primary' : ''}`}>
                          {podeCriar ? (
                            <Link
                              to={`/rh/agenda/novo?data=${data}`}
                              className="rh-agenda-dia text-reset text-decoration-none"
                              aria-label={`${numero}: novo compromisso em ${dataBr(data)}`}
                            >
                              {numero}
                            </Link>
                          ) : (
                            numero
                          )}
                          {evs.length > 0 && (
                            <span className="visually-hidden">, {evs.length} evento(s)</span>
                          )}
                        </div>
                        {evs.slice(0, EVENTOS_POR_DIA).map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            className="calendar-event rh-agenda-evento small text-truncate mb-1 d-block w-100 text-start"
                            style={{ borderLeftColor: ev.cor }}
                            title={ev.titulo}
                            onClick={() => setAberto(ev)}
                          >
                            {ev.inicio && <span className="fw-semibold me-1">{ev.inicio}</span>}
                            {ev.titulo}
                          </button>
                        ))}
                        {evs.length > EVENTOS_POR_DIA && (
                          <div className="text-muted small man-evento-mais">
                            +{evs.length - EVENTOS_POR_DIA} mais
                          </div>
                        )}
                      </>
                    );
                  }}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {lista.length > 0 && (
        <div className="card border-0 shadow-sm">
          <h2 className="card-header bg-white fw-semibold h6 mb-0 py-2">
            <i className="bi bi-list-ul me-1" aria-hidden="true" /> Compromissos de {rotulo} ({lista.length})
          </h2>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0">
                <caption className="visually-hidden">Compromissos de {rotulo}</caption>
                <thead>
                  <tr>
                    <th scope="col">Data</th>
                    <th scope="col">Horário</th>
                    <th scope="col">Compromisso</th>
                    <th scope="col">Tipo</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.map((ev) => (
                    <tr key={ev.id}>
                      <td className="text-nowrap">{dataBr(ev.data)}</td>
                      <td className="text-nowrap small">{horario(ev)}</td>
                      <td className="text-break">
                        <span
                          className="rh-agenda-cor me-1"
                          style={{ background: ev.cor }}
                          aria-hidden="true"
                        />
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 text-start"
                          onClick={() => setAberto(ev)}
                        >
                          {ev.titulo}
                        </button>
                      </td>
                      <td className="small">{rotuloDoTipo(ev.tipo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <Janela
        titulo={aberto?.titulo ?? 'Compromisso'}
        aberta={aberto !== null}
        fechar={() => setAberto(null)}
      >
        {() =>
          aberto && (
            <>
              <div className="modal-body">
                <p className="mb-2">
                  <strong>Data:</strong> {quando(aberto)}
                </p>
                <p className="mb-2">
                  <strong>Funcionário:</strong> {aberto.funcionario || '-'}
                </p>
                <p className="mb-2">
                  <strong>Tipo:</strong> {rotuloDoTipo(aberto.tipo) || '-'}
                </p>
                {aberto.descricao && (
                  <p className="mb-0 rh-texto-livre">
                    <strong>Descrição:</strong> {aberto.descricao}
                  </p>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setAberto(null)}>
                  Fechar
                </button>
                {pode('schedules.edit') && (
                  <Link to={`/rh/agenda/${aberto.id}`} className="btn btn-primary">
                    <i className="bi bi-pencil me-1" aria-hidden="true" /> Editar
                  </Link>
                )}
              </div>
            </>
          )
        }
      </Janela>
    </>
  );
}

// ---------------------------------------------------------------------------
// Novo e editar (V/schedules/form.php)

interface Campos {
  title: string;
  event_type: string;
  employee_id: string;
  color: string;
  event_date: string;
  event_time: string;
  end_time: string;
  description: string;
  /** "Termina no dia seguinte" (XR133): não é gravada, confirma o fim igual ou antes do início. */
  dia_seguinte: boolean;
}

export function FormularioCompromisso() {
  const { id: idDaRota } = useParams();
  const editar = idDaRota !== undefined;
  const id = Number(idDaRota);
  const [params] = useSearchParams();
  const { pode } = useRh();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const permitido = pode('schedules.view') && pode(editar ? 'schedules.edit' : 'schedules.create');
  useTituloDaTela(editar ? 'Editar Compromisso' : 'Novo Compromisso');

  const registro = useQuery({
    queryKey: [...CHAVE.agenda, 'editar', id],
    queryFn: () => api.get(`/rh/agenda/${id}`, RH.CompromissoParaEditar),
    enabled: permitido && editar && Number.isInteger(id) && id > 0,
  });
  const opcoes = useQuery({
    queryKey: [...CHAVE.agenda, 'opcoes', editar ? id : 0],
    queryFn: () => api.get(`/rh/agenda/opcoes${editar ? `?id=${id}` : ''}`, RH.OpcoesAgenda),
    enabled: permitido && (!editar || (Number.isInteger(id) && id > 0)),
  });

  const dataPedida = RH.dataRh(params.get('data') ?? '') ?? hojeIso();
  const [campos, setCampos] = useState<Campos>({
    title: '',
    event_type: 'compromisso',
    employee_id: '',
    color: RH.COR_PADRAO_AGENDA,
    event_date: dataPedida,
    event_time: '',
    end_time: '',
    description: '',
    dia_seguinte: false,
  });
  const carregado = useRef(false);
  useEffect(() => {
    const r = registro.data;
    if (!r || carregado.current) return;
    carregado.current = true;
    setCampos({
      title: r.title,
      event_type: r.event_type,
      employee_id: r.employee_id ? String(r.employee_id) : '',
      color: r.color && /^#[0-9a-fA-F]{6}$/.test(r.color) ? r.color : RH.COR_PADRAO_AGENDA,
      event_date: r.event_date,
      event_time: (r.event_time ?? '').slice(0, 5),
      end_time: (r.end_time ?? '').slice(0, 5),
      description: r.description ?? '',
      // O gravado com o fim igual ou antes do início é lido como "termina no dia seguinte" (XR133).
      dia_seguinte: RH.terminaNoDiaSeguinte(r.event_time, r.end_time),
    });
  }, [registro.data]);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  if (!permitido) return <SemPermissao />;
  if (editar && (!Number.isInteger(id) || id <= 0))
    return <FalhaAoCarregar erro={new ErroDaApi(404, 'nao_encontrado', B.compromissoNaoEncontrado)} />;
  if (registro.isError) return <FalhaAoCarregar erro={registro.error} />;
  if (opcoes.isError) return <FalhaAoCarregar erro={opcoes.error} />;
  if ((editar && !registro.data) || !opcoes.data) return <Carregando />;

  const mudar = (campo: Exclude<keyof Campos, 'dia_seguinte'>) => (valor: string) =>
    setCampos((c) => ({ ...c, [campo]: valor }));
  const voltar = `/rh/agenda?mes=${campos.event_date.slice(0, 7)}`;
  const passaDaMeiaNoite = RH.terminaNoDiaSeguinte(campos.event_time || null, campos.end_time || null);
  // Na edição, a ordem só é conferida quando as horas mudam (XR133), como no servidor.
  const horasMudaram =
    !editar ||
    !registro.data ||
    RH.horasDoCompromissoMudaram(registro.data, {
      event_time: campos.event_time || null,
      end_time: campos.end_time || null,
    });

  async function gravar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    // web1-07 (PDR126/XR127, XR133): fim igual ou antes do início só com "Termina no dia
    // seguinte" (o servidor confere de novo).
    if (
      horasMudaram &&
      campos.event_time &&
      campos.end_time &&
      !RH.ordemDoCompromissoValida(campos.event_time, campos.end_time, campos.dia_seguinte)
    ) {
      setErro(B.agendaFimAntesDoInicio);
      return;
    }
    setOcupado(true);
    setErro(null);
    try {
      const corpo = {
        ...campos,
        employee_id: campos.employee_id || '0',
        dia_seguinte: passaDaMeiaNoite && campos.dia_seguinte ? '1' : '',
      };
      const r = editar
        ? await api.put(`/rh/agenda/${id}`, RH.MensagemResposta, corpo)
        : await api.post('/rh/agenda', RH.MensagemResposta, corpo);
      avisarRh(r.tipo, r.mensagem, '/rh/agenda');
      await cliente.invalidateQueries({ queryKey: CHAVE.agenda });
      // O PHP volta para a agenda com a data do compromisso (C/ScheduleController.php:119, :170).
      void navegar(voltar);
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  async function excluir() {
    if (ocupado || !window.confirm(B.compromissoConfirmarExcluir)) return;
    setOcupado(true);
    try {
      const r = await api.excluir(`/rh/agenda/${id}`, RH.MensagemResposta);
      avisarRh(r.tipo, r.mensagem, '/rh/agenda');
      await cliente.invalidateQueries({ queryKey: CHAVE.agenda, predicate: foraDoFormulario });
      void navegar(voltar);
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <CabecalhoRh icone="bi-calendar-plus" titulo={editar ? 'Editar Compromisso' : 'Novo Compromisso'}>
        <Link to="/rh/agenda" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </CabecalhoRh>
      <div className="row justify-content-center">
        <div className="col-md-8">
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <form
                onSubmit={(e) => void gravar(e)}
                aria-label={editar ? 'Editar Compromisso' : 'Novo Compromisso'}
              >
                <ErrosDoFormulario erro={erro} />
                <div className="row g-3">
                  <div className="col-md-8">
                    <label className="form-label required" htmlFor="ag-titulo">
                      Título
                    </label>
                    <input
                      id="ag-titulo"
                      type="text"
                      className="form-control"
                      required
                      maxLength={200}
                      value={campos.title}
                      onChange={(e) => mudar('title')(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="ag-tipo">
                      Tipo
                    </label>
                    <select
                      id="ag-tipo"
                      className="form-select"
                      value={campos.event_type}
                      onChange={(e) => mudar('event_type')(e.target.value)}
                    >
                      {RH.TIPOS_EVENTO_AGENDA.map((t) => (
                        <option key={t} value={t}>
                          {RH.ROTULOS_TIPO_EVENTO_AGENDA[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="ag-funcionario">
                      Funcionário
                    </label>
                    <select
                      id="ag-funcionario"
                      className="form-select"
                      value={campos.employee_id}
                      onChange={(e) => mudar('employee_id')(e.target.value)}
                    >
                      <option value="">{B.agendaSemFuncionario}</option>
                      <OpcoesRh opcoes={opcoes.data.funcionarios} />
                    </select>
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor="ag-cor">
                      Cor
                    </label>
                    <input
                      id="ag-cor"
                      type="color"
                      className="form-control form-control-color w-100"
                      value={campos.color}
                      onChange={(e) => mudar('color')(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label required" htmlFor="ag-data">
                      Data
                    </label>
                    <input
                      id="ag-data"
                      type="date"
                      className="form-control"
                      required
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      value={campos.event_date}
                      onChange={(e) => mudar('event_date')(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="ag-inicio">
                      Hora Início
                    </label>
                    <input
                      id="ag-inicio"
                      type="time"
                      className="form-control"
                      value={campos.event_time}
                      onChange={(e) => mudar('event_time')(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="ag-fim">
                      Hora Fim
                    </label>
                    <input
                      id="ag-fim"
                      type="time"
                      className="form-control"
                      value={campos.end_time}
                      onChange={(e) => mudar('end_time')(e.target.value)}
                    />
                  </div>
                  {passaDaMeiaNoite && (
                    <div className="col-12">
                      <div className="form-check">
                        <input
                          id="ag-dia-seguinte"
                          type="checkbox"
                          className="form-check-input"
                          checked={campos.dia_seguinte}
                          onChange={(e) => setCampos((c) => ({ ...c, dia_seguinte: e.target.checked }))}
                        />
                        <label className="form-check-label" htmlFor="ag-dia-seguinte">
                          {B.agendaTerminaNoDiaSeguinte}
                        </label>
                      </div>
                    </div>
                  )}
                  <div className="col-12">
                    <label className="form-label" htmlFor="ag-descricao">
                      Descrição
                    </label>
                    <textarea
                      id="ag-descricao"
                      className="form-control"
                      rows={3}
                      value={campos.description}
                      onChange={(e) => mudar('description')(e.target.value)}
                    />
                  </div>
                  <div className="col-12 d-flex flex-wrap justify-content-end gap-2">
                    {editar && pode('schedules.delete') && (
                      <button
                        type="button"
                        className="btn btn-outline-danger me-auto"
                        disabled={ocupado}
                        onClick={() => void excluir()}
                      >
                        <i className="bi bi-trash me-1" aria-hidden="true" /> Excluir
                      </button>
                    )}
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
