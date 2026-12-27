/**
 * Agenda pessoal (modules/meu/pages/agenda.php; MS20–MS35): vistas mês
 * (padrão), semana e ano, o formulário do compromisso ao lado e a volta à
 * mesma vista e referência depois de gravar (no endereço, MS35).
 */
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Meu } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import {
  dataBr,
  diaDaSemana,
  diaMes,
  hojeEmSaoPaulo,
  hora,
  M,
  N,
  SemPermissao,
  somarDias,
  useGravar,
  useMeu,
} from './comum';

const DIAS_SEMANA = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
const INI_SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const VISTAS: [Meu.VisaoAgenda, string][] = [
  ['mes', 'Mês'],
  ['semana', 'Semana'],
  ['ano', 'Ano'],
];
const DIA = /^\d{4}-\d{2}-\d{2}$/;

const urlRef = (v: string, dia: string) => `/meu/agenda?vista=${v}&ref=${dia}`;
const corDoEvento = (e: Meu.ItemAgenda) =>
  ({ '--meu-cor': e.cor ?? 'var(--portal-primary)' }) as CSSProperties;

export function Agenda() {
  useTituloDaTela('Agenda');
  const { pode } = useMeu();
  const [params] = useSearchParams();
  const consulta = new URLSearchParams();
  for (const k of ['vista', 'ref', 'semana'] as const) {
    const v = params.get(k);
    if (v !== null) consulta.set(k, v.slice(0, 20));
  }
  const qs = consulta.toString();
  // Anterior, Próximo, Hoje e a troca de vista mantêm a tela (e o link com o foco) enquanto o
  // período novo carrega; antes, a tela inteira virava "Carregando…" e o foco caía no <body>
  // (revisão 2, web2-08). O rótulo do período fica na região viva, que existe antes da troca.
  const { data, error, isPending, isPlaceholderData } = useQuery({
    queryKey: ['meu', 'agenda', qs],
    queryFn: () => api.get(`/meu/agenda${qs ? `?${qs}` : ''}`, Meu.AgendaResposta),
    enabled: pode('agenda.view'),
    placeholderData: keepPreviousData,
  });
  if (!pode('agenda.view')) return <SemPermissao />;
  if (isPending) return <Carregando />;
  if (error) return <FalhaAoCarregar erro={error} />;
  return <TelaDaAgenda a={data} carregando={isPlaceholderData} />;
}

function TelaDaAgenda({ a, carregando = false }: { a: Meu.AgendaResposta; carregando?: boolean }) {
  const { pode } = useMeu();
  const [params] = useSearchParams();
  const podeMexer = pode('agenda.manage');
  const hoje = hojeEmSaoPaulo();
  const porId = new Map(a.eventos.map((e) => [e.id, e]));
  const doDia = (dia: string) =>
    (a.porDia[dia] ?? []).map((id) => porId.get(id)).filter((e): e is Meu.ItemAgenda => !!e);
  const urlEditar = (id: number) => `/meu/agenda?vista=${a.vista}&ref=${a.ref}&editar=${id}`;
  const editar = /^\d{1,10}$/.test(params.get('editar') ?? '') ? Number(params.get('editar')) : null;
  const diaPedido = params.get('dia') ?? '';
  const diaNovo = DIA.test(diaPedido) ? diaPedido : a.ref;

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <h1 className="h4 mb-0">
          <i className="bi bi-calendar3 me-2" aria-hidden="true" />
          Agenda
        </h1>
        <div className="btn-group btn-group-sm" role="group" aria-label="Modo de visualização">
          {VISTAS.map(([v, rotulo]) => (
            <Link
              key={v}
              className={`btn ${a.vista === v ? 'btn-primary' : 'btn-outline-primary'}`}
              aria-current={a.vista === v ? 'page' : undefined}
              to={urlRef(v, a.base)}
            >
              {rotulo}
            </Link>
          ))}
        </div>
      </div>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div className="btn-group btn-group-sm">
          <Link className="btn btn-outline-secondary" to={urlRef(a.vista, a.anterior)} aria-label="Anterior">
            <i className="bi bi-chevron-left" aria-hidden="true" />
          </Link>
          <Link className="btn btn-outline-secondary" to={urlRef(a.vista, hoje)}>
            Hoje
          </Link>
          <Link className="btn btn-outline-secondary" to={urlRef(a.vista, a.proximo)} aria-label="Próximo">
            <i className="bi bi-chevron-right" aria-hidden="true" />
          </Link>
        </div>
        <span className="fw-semibold text-capitalize" aria-live="polite" aria-busy={carregando || undefined}>
          {a.rotulo}
        </span>
        <span className="text-muted small">{M.compromissos(a.totalNoPeriodo)}</span>
      </div>
      {a.cortado && (
        <div className="alert alert-warning small py-2" role="status">
          {N.periodoCheio(a.eventos.length)}
        </div>
      )}

      <div className="row g-3">
        <div className={`col-12 ${podeMexer ? 'col-xl-8' : ''}`}>
          {a.vista === 'semana' ? (
            <Semana a={a} hoje={hoje} doDia={doDia} podeMexer={podeMexer} urlEditar={urlEditar} />
          ) : a.vista === 'mes' ? (
            <Mes a={a} hoje={hoje} doDia={doDia} podeMexer={podeMexer} urlEditar={urlEditar} />
          ) : (
            <Ano a={a} hoje={hoje} />
          )}
        </div>
        {podeMexer && (
          <div className="col-12 col-xl-4">
            <FormularioDoCompromisso
              key={`${editar ?? 'novo'}:${diaNovo}`}
              a={a}
              editar={editar}
              diaNovo={diaNovo}
              focar={diaPedido !== '' || editar !== null}
            />
          </div>
        )}
      </div>
    </>
  );
}

interface PropsDaVista {
  a: Meu.AgendaResposta;
  hoje: string;
  doDia: (dia: string) => Meu.ItemAgenda[];
  podeMexer: boolean;
  urlEditar: (id: number) => string;
}

function Semana({ a, hoje, doDia, podeMexer, urlEditar }: PropsDaVista) {
  return (
    <div className="row g-2">
      {Array.from({ length: 7 }, (_, i) => {
        const dia = somarDias(a.ref, i);
        const lista = doDia(dia);
        const eHoje = dia === hoje;
        return (
          <div key={dia} className="col-12 col-md-6 col-xl-4">
            <section
              className={`card h-100 ${eHoje ? 'border-primary' : ''}`}
              aria-label={`${DIAS_SEMANA[i]}, ${diaMes(dia)}`}
            >
              <div
                className={`card-header py-2 d-flex justify-content-between align-items-center ${eHoje ? 'fw-semibold' : ''}`}
              >
                <span>
                  {DIAS_SEMANA[diaDaSemana(dia) - 1]}, {diaMes(dia)}
                </span>
                {eHoje && <span className="badge text-bg-primary">hoje</span>}
              </div>
              <div className="card-body p-2">
                {lista.length === 0 && <p className="text-muted small mb-0 text-center py-2">{M.livre}</p>}
                {lista.map((e) => (
                  <div key={e.id} className="d-flex gap-2 align-items-start mb-2">
                    <span
                      className="rounded-pill flex-shrink-0 meu-faixa"
                      style={corDoEvento(e)}
                      aria-hidden="true"
                    />
                    <div className="flex-grow-1 min-w-0">
                      <div className="small fw-semibold text-break">{e.titulo}</div>
                      <div className="text-muted meu-detalhe">
                        {e.diaInteiro ? (
                          'Dia inteiro'
                        ) : (
                          <>
                            {hora(e.inicio)}–{hora(e.fim)}
                            {e.fim.slice(0, 10) !== e.inicio.slice(0, 10) && (
                              <span title="Termina no dia seguinte"> +1</span>
                            )}
                          </>
                        )}
                        {e.local && <> · {e.local}</>}
                      </div>
                    </div>
                    {podeMexer && (
                      <div className="d-flex flex-column gap-1">
                        <Link
                          className="btn btn-sm btn-outline-secondary py-0 px-1"
                          title="Editar"
                          aria-label={`Editar compromisso ${e.titulo}`}
                          to={urlEditar(e.id)}
                        >
                          <i className="bi bi-pencil" aria-hidden="true" />
                        </Link>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        );
      })}
    </div>
  );
}

function Mes({ a, hoje, doDia, podeMexer, urlEditar }: PropsDaVista) {
  const mesAtual = a.base.slice(0, 7);
  const semanas: string[][] = [];
  for (let dia = a.de.slice(0, 10); dia <= a.ate.slice(0, 10); dia = somarDias(dia, 1)) {
    if (diaDaSemana(dia) === 1) semanas.push([]);
    semanas[semanas.length - 1]!.push(dia);
  }
  return (
    <div className="card shadow-sm">
      <div className="table-responsive">
        <table className="table table-bordered mb-0 agenda-mes">
          <caption className="visually-hidden">{a.rotulo}</caption>
          <thead>
            <tr>
              {INI_SEMANA.map((s, i) => (
                <th key={s} className="text-center small" scope="col">
                  <abbr title={DIAS_SEMANA[i]}>{s}</abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {semanas.map((s) => (
              <tr key={s[0]}>
                {s.map((dia) => {
                  const lista = doDia(dia);
                  const eHoje = dia === hoje;
                  const foraMes = dia.slice(0, 7) !== mesAtual;
                  const fds = diaDaSemana(dia) >= 6;
                  return (
                    <td
                      key={dia}
                      className={`agenda-cel${foraMes ? ' agenda-fora' : ''}${fds ? ' agenda-fds' : ''}${eHoje ? ' agenda-hoje' : ''}`}
                    >
                      <div className="d-flex justify-content-between align-items-center">
                        <Link
                          className={`agenda-dianum text-decoration-none ${eHoje ? 'fw-bold' : ''}`}
                          to={urlRef('semana', dia)}
                          title="Ver a semana"
                          aria-label={`Ver a semana de ${dataBr(dia)}`}
                        >
                          {Number(dia.slice(8, 10))}
                        </Link>
                        {podeMexer && !foraMes && (
                          <Link
                            className="agenda-add"
                            title="Novo compromisso neste dia"
                            aria-label={`Novo compromisso em ${dataBr(dia)}`}
                            to={`/meu/agenda?vista=mes&ref=${a.ref}&dia=${dia}`}
                          >
                            <i className="bi bi-plus" aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                      {lista.slice(0, 3).map((e) =>
                        podeMexer ? (
                          <Link
                            key={e.id}
                            className="agenda-chip d-block text-truncate text-decoration-none"
                            style={corDoEvento(e)}
                            to={urlEditar(e.id)}
                            title={e.titulo}
                          >
                            {!e.diaInteiro && <span className="agenda-hora">{hora(e.inicio)}</span>}{' '}
                            {e.titulo}
                          </Link>
                        ) : (
                          <span
                            key={e.id}
                            className="agenda-chip d-block text-truncate"
                            style={corDoEvento(e)}
                            title={e.titulo}
                          >
                            {!e.diaInteiro && <span className="agenda-hora">{hora(e.inicio)}</span>}{' '}
                            {e.titulo}
                          </span>
                        ),
                      )}
                      {lista.length > 3 && (
                        <Link className="agenda-mais small text-decoration-none" to={urlRef('semana', dia)}>
                          +{lista.length - 3} mais
                        </Link>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Ano({ a, hoje }: { a: Meu.AgendaResposta; hoje: string }) {
  const ano = a.ref.slice(0, 4);
  return (
    <div className="row g-3">
      {Meu.MESES_AGENDA.map((nome, i) => {
        const mm = String(i + 1).padStart(2, '0');
        const primeiro = `${ano}-${mm}-01`;
        const seguinte =
          i === 11
            ? `${String(Number(ano) + 1).padStart(4, '0')}-01-01`
            : `${ano}-${String(i + 2).padStart(2, '0')}-01`;
        const fimDoMes = somarDias(seguinte, -1);
        const ini = somarDias(primeiro, 1 - diaDaSemana(primeiro));
        const fim = somarDias(fimDoMes, 7 - diaDaSemana(fimDoMes));
        let tem = 0;
        for (let d = primeiro; d <= fimDoMes; d = somarDias(d, 1)) if ((a.porDia[d] ?? []).length > 0) tem++;
        const semanas: string[][] = [];
        for (let d = ini; d <= fim; d = somarDias(d, 1)) {
          if (diaDaSemana(d) === 1) semanas.push([]);
          semanas[semanas.length - 1]!.push(d);
        }
        return (
          <div key={mm} className="col-12 col-sm-6 col-lg-4 col-xxl-3">
            <section className="card h-100" aria-label={`${nome} de ${ano}`}>
              <div className="card-header py-2 d-flex justify-content-between align-items-center">
                <Link className="fw-semibold text-decoration-none" to={urlRef('mes', primeiro)}>
                  {nome}
                </Link>
                {tem > 0 && (
                  <span
                    className="badge bg-primary rounded-pill"
                    aria-label={`${tem} dia(s) com compromisso`}
                  >
                    {tem}
                  </span>
                )}
              </div>
              <div className="card-body p-2">
                <table className="agenda-mini w-100">
                  <thead>
                    <tr>
                      {INI_SEMANA.map((s, k) => (
                        <th key={s} scope="col">
                          <abbr title={DIAS_SEMANA[k]}>{s.charAt(0)}</abbr>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {semanas.map((s) => (
                      <tr key={s[0]}>
                        {s.map((d) => {
                          const noMes = d.slice(5, 7) === mm;
                          const qtd = noMes ? (a.porDia[d] ?? []).length : 0;
                          return (
                            <td
                              key={d}
                              className={`${noMes ? '' : 'agenda-mini-fora'} ${d === hoje ? 'agenda-mini-hoje' : ''}`}
                            >
                              {qtd > 0 ? (
                                <Link
                                  to={urlRef('semana', d)}
                                  className="agenda-mini-ev text-decoration-none"
                                  title={M.compromissos(qtd)}
                                  aria-label={`${dataBr(d)}: ${M.compromissos(qtd)}`}
                                >
                                  {Number(d.slice(8, 10))}
                                </Link>
                              ) : (
                                Number(d.slice(8, 10))
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        );
      })}
    </div>
  );
}

interface Campos {
  titulo: string;
  dia: string;
  diaInteiro: boolean;
  horaInicio: string;
  horaFim: string;
  local: string;
  cor: string;
  lembrete: string;
  descricao: string;
}

function FormularioDoCompromisso({
  a,
  editar,
  diaNovo,
  focar,
}: {
  a: Meu.AgendaResposta;
  editar: number | null;
  diaNovo: string;
  focar: boolean;
}) {
  const { data: evento, isPending } = useQuery({
    queryKey: ['meu', 'evento', editar],
    queryFn: () => api.get(`/meu/agenda/eventos/${editar}`, Meu.EventoResposta),
    enabled: editar !== null,
    retry: false,
  });
  if (editar !== null && isPending) return <Carregando />;
  // Id de outra pessoa ou inexistente: o PHP mostrava o "Novo compromisso" (meu_registro → null).
  return (
    <Formulario key={evento?.id ?? 'novo'} a={a} evento={evento ?? null} diaNovo={diaNovo} focar={focar} />
  );
}

function Formulario({
  a,
  evento,
  diaNovo,
  focar,
}: {
  a: Meu.AgendaResposta;
  evento: Meu.EventoResposta | null;
  diaNovo: string;
  focar: boolean;
}) {
  const navegar = useNavigate();
  const gravar = useGravar();
  const titulo = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [c, setC] = useState<Campos>(() =>
    evento
      ? {
          titulo: evento.titulo,
          dia: evento.inicio.slice(0, 10),
          diaInteiro: evento.diaInteiro,
          horaInicio: hora(evento.inicio),
          horaFim: hora(evento.fim),
          local: evento.local ?? '',
          cor: evento.cor || Meu.COR_PADRAO_EVENTO,
          lembrete: String(evento.lembreteMin ?? 0),
          descricao: evento.descricao ?? '',
        }
      : {
          titulo: '',
          dia: diaNovo,
          diaInteiro: false,
          horaInicio: '08:00',
          horaFim: '09:00',
          local: '',
          cor: Meu.COR_PADRAO_EVENTO,
          lembrete: '0',
          descricao: '',
        },
  );
  useEffect(() => {
    if (focar) titulo.current?.focus();
  }, [focar]);
  const voltar = `/meu/agenda?vista=${a.vista}&ref=${a.ref}`;
  const mudar = (campo: Partial<Campos>) => setC((x) => ({ ...x, ...campo }));

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    const corpo = {
      titulo: c.titulo,
      dia: c.dia,
      dia_inteiro: c.diaInteiro ? '1' : '',
      hora_inicio: c.horaInicio,
      hora_fim: c.horaFim,
      local: c.local,
      cor: c.cor,
      descricao: c.descricao,
      lembrete_min: c.lembrete,
    };
    const r = await gravar(
      () =>
        evento
          ? api.put(`/meu/agenda/eventos/${evento.id}`, Meu.GravacaoMeuResposta, corpo)
          : api.post('/meu/agenda/eventos', Meu.GravacaoMeuResposta, corpo),
      { rota: '/meu/agenda' },
    );
    setEnviando(false);
    if (r) await navegar(voltar);
  }

  async function excluir() {
    if (!evento || !window.confirm(`Excluir "${evento.titulo}"?`)) return;
    await gravar(() => api.excluir(`/meu/agenda/eventos/${evento.id}`, Meu.GravacaoMeuResposta), {
      rota: '/meu/agenda',
      antesDeRecarregar: () => navegar(voltar, { flushSync: true }),
    });
  }

  return (
    <section className="card" aria-labelledby="form-compromisso-titulo">
      <div className="card-header" id="form-compromisso-titulo">
        {evento ? 'Editar compromisso' : 'Novo compromisso'}
      </div>
      <div className="card-body">
        <form id="form-compromisso" onSubmit={(e) => void salvar(e)}>
          <div className="mb-2">
            <label className="form-label small fw-semibold" htmlFor="e_titulo">
              Título
            </label>
            <input
              ref={titulo}
              className="form-control form-control-sm"
              id="e_titulo"
              maxLength={200}
              required
              value={c.titulo}
              onChange={(e) => mudar({ titulo: e.target.value })}
            />
          </div>
          <div className="mb-2">
            <label className="form-label small fw-semibold" htmlFor="e_dia">
              Dia
            </label>
            <input
              type="date"
              className="form-control form-control-sm"
              id="e_dia"
              required
              min="1000-01-01"
              max="9999-12-31"
              value={c.dia}
              onChange={(e) => mudar({ dia: e.target.value })}
            />
          </div>
          <div className="form-check form-switch mb-2">
            <input
              className="form-check-input"
              type="checkbox"
              role="switch"
              id="e_inteiro"
              checked={c.diaInteiro}
              onChange={(e) => mudar({ diaInteiro: e.target.checked })}
            />
            <label className="form-check-label small" htmlFor="e_inteiro">
              Dia inteiro
            </label>
          </div>
          <div className="row g-2 mb-2">
            <div className="col-6">
              <label className="form-label small fw-semibold" htmlFor="e_hi">
                Início
              </label>
              <input
                type="time"
                className="form-control form-control-sm"
                id="e_hi"
                value={c.horaInicio}
                onChange={(e) => mudar({ horaInicio: e.target.value })}
              />
            </div>
            <div className="col-6">
              <label className="form-label small fw-semibold" htmlFor="e_hf">
                Fim
              </label>
              <input
                type="time"
                className="form-control form-control-sm"
                id="e_hf"
                aria-describedby="e_hf_ajuda"
                value={c.horaFim}
                onChange={(e) => mudar({ horaFim: e.target.value })}
              />
              <div className="form-text small" id="e_hf_ajuda">
                {M.fimViraDiaSeguinte}
              </div>
            </div>
          </div>
          <div className="mb-2">
            <label className="form-label small fw-semibold" htmlFor="e_local">
              Local (opcional)
            </label>
            <input
              className="form-control form-control-sm"
              id="e_local"
              maxLength={200}
              value={c.local}
              onChange={(e) => mudar({ local: e.target.value })}
            />
          </div>
          <div className="row g-2 mb-3">
            <div className="col-6">
              <label className="form-label small fw-semibold" htmlFor="e_cor">
                Cor
              </label>
              <input
                type="color"
                className="form-control form-control-color form-control-sm w-100"
                id="e_cor"
                value={c.cor}
                onChange={(e) => mudar({ cor: e.target.value })}
              />
            </div>
            <div className="col-6">
              <label className="form-label small fw-semibold" htmlFor="e_lemb">
                Lembrete
              </label>
              <select
                className="form-select form-select-sm"
                id="e_lemb"
                value={c.lembrete}
                onChange={(e) => mudar({ lembrete: e.target.value })}
              >
                {Meu.LEMBRETES_AGENDA.map((l) => (
                  <option key={l.minutos} value={l.minutos}>
                    {l.rotulo}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mb-3">
            <label className="form-label small fw-semibold" htmlFor="e_desc">
              Observação
            </label>
            <textarea
              className="form-control form-control-sm"
              id="e_desc"
              rows={2}
              value={c.descricao}
              onChange={(e) => mudar({ descricao: e.target.value })}
            />
          </div>
          <button className="btn btn-primary btn-sm w-100" disabled={enviando}>
            {evento ? 'Salvar' : 'Adicionar'}
          </button>
        </form>
        {evento && (
          <>
            <button
              type="button"
              className="btn btn-outline-danger btn-sm w-100 mt-2"
              onClick={() => void excluir()}
            >
              <i className="bi bi-trash me-1" aria-hidden="true" />
              Excluir
            </button>
            <Link className="btn btn-link btn-sm w-100" to={voltar}>
              Cancelar edição
            </Link>
          </>
        )}
      </div>
    </section>
  );
}
