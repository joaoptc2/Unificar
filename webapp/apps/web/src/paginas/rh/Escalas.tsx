/**
 * Escalas de plantão — V/shifts/index.php, monthly.php e monthly_print.php
 * (RHB44–RHB52): a semana por setor (o setor é obrigatório para listar; a
 * semana começa na data pedida, DR132), o quadro "Adicionar escala" com os
 * modelos de turno (só leitura, DR111), a remoção com "Remover?", a escala
 * mensal (lista de presença: P plantão, F férias, A afastado) e a impressão
 * em folha deitada, fora do shell, que abre a impressão do navegador ao
 * carregar (DR127).
 *
 * Divergências (docs/porte-rh.md §23): o conflito vê o plantão que vira o dia
 * e os horários são conferidos (XR112); a recusa fica no quadro com o que foi
 * digitado (o PHP voltava ao setor sem a semana); o setor inativo já gravado
 * aparece "(inativo)" (DR114); com dois plantões no dia, a célula da escala
 * mensal mostra o de menor início (XR120). A cor do modelo fica no fundo do
 * selo com o texto escuro ou claro conforme o contraste (WCAG). A troca de
 * plantão não tem tela no RH, como no PHP (DR110): o pedido do funcionário é
 * da Minha Área (parte c).
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, BASE, ErroDaApi } from '../../api';
import { Carregando, PaginaDeErro } from '../../componentes/Estados';
import { useMarcaPublica } from '../../consultas';
import { classeDoCorpo } from '../../marca';
import { useTituloDaTela } from '../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  CHAVE,
  dataBr,
  ErrosDoFormulario,
  FalhaNoCartao,
  LIMITES_DE_DATA,
  SemPermissao,
  textoDoErro,
  ucfirst,
  useRh,
} from './comum';
import { B, mesCorrente, OpcoesRh, useAcaoRh } from './comumParteB';

/** Luminância relativa da WCAG de uma cor #rrggbb (null se não for desse formato). */
function luminancia(cor: string): number | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(cor);
  if (!m) return null;
  const canal = (h: string) => {
    const c = Number.parseInt(h, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(m[1]!) + 0.7152 * canal(m[2]!) + 0.0722 * canal(m[3]!);
}

const TEXTO_ESCURO = '#212529';
const L_ESCURO = luminancia(TEXTO_ESCURO)!;

/**
 * Texto claro ou escuro sobre a cor do modelo: o que der mais contraste
 * contra as DUAS cores que de fato são pintadas (#fff e #212529). Revisão 1,
 * web1-01: a conta antiga comparava com o preto puro e pintava #212529 —
 * no azul #0d6efd do modelo padrão dava 3,43:1 (o branco dá 4,50:1).
 */
export function textoSobre(cor: string): string {
  const l = luminancia(cor);
  if (l === null) return '#fff';
  const contraBranco = 1.05 / (l + 0.05);
  const contraEscuro = (Math.max(l, L_ESCURO) + 0.05) / (Math.min(l, L_ESCURO) + 0.05);
  return contraBranco >= contraEscuro ? '#fff' : TEXTO_ESCURO;
}

/** Selo da situação (V/shifts/index.php:77). */
function corDaSituacao(s: string): string {
  if (s === 'realizado') return 'bg-success';
  if (s === 'falta') return 'bg-danger';
  if (s === 'troca_pendente') return 'bg-warning text-dark';
  return 'bg-secondary';
}

/** "dd/mm" de AAAA-MM-DD. */
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

interface Adicionar {
  employee_id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  template_id: string;
  type: string;
}

export function Escalas() {
  const { pode } = useRh();
  useTituloDaTela('Escalas de Plantao');
  const [params] = useSearchParams();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const departamento = Number(params.get('departamento')) || 0;
  const semana = params.get('semana') ?? '';
  const permitido = pode('shifts.view');
  const consulta = useMemo(() => {
    const q = new URLSearchParams();
    if (departamento > 0) q.set('departamento', String(departamento));
    if (semana) q.set('semana', semana);
    return q.toString();
  }, [departamento, semana]);
  const dados = useQuery({
    queryKey: [...CHAVE.escalas, 'semana', consulta],
    queryFn: () => api.get(`/rh/escalas${consulta ? `?${consulta}` : ''}`, RH.SemanaEscalasResposta),
    enabled: permitido,
    placeholderData: keepPreviousData,
  });
  const { ocupado, fazer } = useAcaoRh([CHAVE.escalas]);
  const [form, setForm] = useState<Adicionar>({
    employee_id: '',
    shift_date: '',
    start_time: RH.HORARIO_PADRAO_ESCALA.inicio,
    end_time: RH.HORARIO_PADRAO_ESCALA.fim,
    template_id: '',
    type: 'regular',
  });
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const inicio = dados.data?.inicio ?? '';
  // A data do quadro começa no início da semana mostrada (V/shifts/index.php:42).
  useEffect(() => {
    if (inicio) setForm((f) => ({ ...f, shift_date: inicio }));
  }, [inicio, departamento]);

  if (!permitido) return <SemPermissao />;
  const d = dados.data;

  const irPara = (dep: number, sem?: string) => {
    const q = new URLSearchParams();
    if (dep > 0) q.set('departamento', String(dep));
    if (sem) q.set('semana', sem);
    const qs = q.toString();
    void navegar(`/rh/escalas${qs ? `?${qs}` : ''}`);
  };

  async function adicionar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (gravando) return;
    setGravando(true);
    setErro(null);
    try {
      const r = await api.post('/rh/escalas', RH.MensagemResposta, {
        ...form,
        department_id: String(departamento),
        template_id: form.template_id || '0',
      });
      avisarRh(r.tipo, r.mensagem);
      await cliente.invalidateQueries({ queryKey: CHAVE.escalas });
      setForm((f) => ({ ...f, employee_id: '' }));
      // O PHP volta ao setor com a semana começando na data da escala (C/ShiftController.php:58).
      irPara(departamento, form.shift_date);
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setGravando(false);
    }
  }

  return (
    <>
      <div className="page-header d-flex flex-wrap justify-content-between align-items-center gap-2">
        <h1 className="mb-0">
          <i className="bi bi-calendar2-week me-2" aria-hidden="true" />
          Escalas de Plantao
        </h1>
        <Link
          className="btn btn-outline-primary btn-sm"
          to={`/rh/escalas/mensal${departamento ? `?departamento=${departamento}` : ''}`}
        >
          <i className="bi bi-calendar2-range me-1" aria-hidden="true" />
          Escala mensal (lista de presença)
        </Link>
      </div>
      <div className="card border-0 shadow-sm mb-3">
        <div className="card-body py-2">
          <div className="row g-2 align-items-end">
            <div className="col-md-4">
              <label className="form-label small" htmlFor="esc-departamento">
                Departamento
              </label>
              <select
                id="esc-departamento"
                className="form-select form-select-sm"
                value={departamento ? String(departamento) : ''}
                onChange={(e) => irPara(Number(e.target.value) || 0)}
              >
                <option value="">Selecione o departamento</option>
                {d && <OpcoesRh opcoes={d.departamentos} />}
              </select>
            </div>
            <div className="col-md-4">
              {d && (
                <nav className="d-flex gap-2 align-items-center" aria-label="Semanas">
                  <Link
                    to={`/rh/escalas?${new URLSearchParams({ ...(departamento ? { departamento: String(departamento) } : {}), semana: d.anterior }).toString()}`}
                    className="btn btn-outline-secondary btn-sm"
                    aria-label="Semana anterior"
                    title="Semana anterior"
                  >
                    <i className="bi bi-chevron-left" aria-hidden="true" />
                  </Link>
                  <span className="fw-semibold small" aria-live="polite">
                    {diaMes(d.inicio)} - {dataBr(d.fim)}
                  </span>
                  <Link
                    to={`/rh/escalas?${new URLSearchParams({ ...(departamento ? { departamento: String(departamento) } : {}), semana: d.proxima }).toString()}`}
                    className="btn btn-outline-secondary btn-sm"
                    aria-label="Próxima semana"
                    title="Próxima semana"
                  >
                    <i className="bi bi-chevron-right" aria-hidden="true" />
                  </Link>
                </nav>
              )}
            </div>
          </div>
        </div>
      </div>

      {dados.isPending ? (
        <CarregandoNoCartao />
      ) : dados.isError && !d ? (
        <FalhaNoCartao mensagem={textoDoErro(dados.error)} tentar={() => void dados.refetch()} />
      ) : !departamento ? (
        <div className="card border-0 shadow-sm">
          <div className="card-body text-center text-muted py-5">
            <i className="bi bi-arrow-up fs-3 d-block mb-2" aria-hidden="true" />
            {B.escalaSelecioneDepartamento}
          </div>
        </div>
      ) : (
        d && (
          <>
            {pode('shifts.create') && (
              <div className="card border-0 shadow-sm mb-3">
                <h2 className="card-header bg-white fw-semibold h6 mb-0 py-2">
                  <i className="bi bi-plus-circle me-1" aria-hidden="true" /> Adicionar escala
                </h2>
                <div className="card-body">
                  <form
                    className="row g-2 align-items-end"
                    onSubmit={(e) => void adicionar(e)}
                    aria-label="Adicionar escala"
                  >
                    <div className="col-12">
                      <ErrosDoFormulario erro={erro} />
                    </div>
                    <div className="col-md-3">
                      <label className="form-label small" htmlFor="esc-funcionario">
                        Funcionario
                      </label>
                      <select
                        id="esc-funcionario"
                        className="form-select form-select-sm"
                        required
                        value={form.employee_id}
                        onChange={(e) => setForm({ ...form, employee_id: e.target.value })}
                      >
                        <option value="">Selecione</option>
                        <OpcoesRh opcoes={d.funcionarios} />
                      </select>
                    </div>
                    <div className="col-md-2">
                      <label className="form-label small" htmlFor="esc-data">
                        Data
                      </label>
                      <input
                        id="esc-data"
                        type="date"
                        className="form-control form-control-sm"
                        required
                        min={LIMITES_DE_DATA.min}
                        max={LIMITES_DE_DATA.max}
                        value={form.shift_date}
                        onChange={(e) => setForm({ ...form, shift_date: e.target.value })}
                      />
                    </div>
                    <div className="col-md-1 col-6">
                      <label className="form-label small" htmlFor="esc-inicio">
                        Inicio
                      </label>
                      <input
                        id="esc-inicio"
                        type="time"
                        className="form-control form-control-sm"
                        required
                        value={form.start_time}
                        onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                      />
                    </div>
                    <div className="col-md-1 col-6">
                      <label className="form-label small" htmlFor="esc-fim">
                        Fim
                      </label>
                      <input
                        id="esc-fim"
                        type="time"
                        className="form-control form-control-sm"
                        required
                        value={form.end_time}
                        onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                      />
                    </div>
                    <div className="col-md-2">
                      <label className="form-label small" htmlFor="esc-modelo">
                        Template
                      </label>
                      <select
                        id="esc-modelo"
                        className="form-select form-select-sm"
                        value={form.template_id}
                        onChange={(e) => setForm({ ...form, template_id: e.target.value })}
                      >
                        <option value="">Nenhum</option>
                        {d.modelos.map((m) => (
                          <option key={m.id} value={String(m.id)}>
                            {m.nome}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-md-2">
                      <label className="form-label small" htmlFor="esc-tipo">
                        Tipo
                      </label>
                      <select
                        id="esc-tipo"
                        className="form-select form-select-sm"
                        value={form.type}
                        onChange={(e) => setForm({ ...form, type: e.target.value })}
                      >
                        {RH.TIPOS_ESCALA.map((t) => (
                          <option key={t} value={t}>
                            {RH.ROTULOS_TIPO_ESCALA[t]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-md-1">
                      <button
                        type="submit"
                        className="btn btn-primary btn-sm w-100"
                        aria-label="Adicionar escala"
                        title="Adicionar escala"
                        disabled={gravando}
                        aria-busy={gravando}
                      >
                        <i className="bi bi-plus-lg" aria-hidden="true" />
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
            <div className="card border-0 shadow-sm">
              <div className="card-body p-0">
                <div className="table-responsive">
                  <table className="table table-sm table-hover mb-0" aria-busy={dados.isFetching}>
                    <caption className="visually-hidden">Escalas da semana</caption>
                    <thead>
                      <tr>
                        <th scope="col">Funcionario</th>
                        <th scope="col">Data</th>
                        <th scope="col">Horario</th>
                        <th scope="col">Template</th>
                        <th scope="col">Tipo</th>
                        <th scope="col">Status</th>
                        <th scope="col">
                          <span className="visually-hidden">Ações</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.escalas.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="text-center text-muted py-4">
                            {B.escalaNenhumaNaSemana}
                          </td>
                        </tr>
                      ) : (
                        d.escalas.map((s) => {
                          const cor = s.cor ?? '#6c757d';
                          return (
                            <tr key={s.id}>
                              <td className="fw-semibold text-break">{s.funcionario}</td>
                              <td className="text-nowrap">{dataBr(s.data)}</td>
                              <td className="text-nowrap">
                                {s.inicio.slice(0, 5)} - {s.fim.slice(0, 5)}
                              </td>
                              <td>
                                <span className="badge" style={{ background: cor, color: textoSobre(cor) }}>
                                  {s.modelo ?? '-'}
                                </span>
                              </td>
                              <td>{ucfirst(s.tipo)}</td>
                              <td>
                                <span className={`badge ${corDaSituacao(s.situacao)}`}>
                                  {RH.rotuloSituacaoEscala(s.situacao)}
                                </span>
                              </td>
                              <td className="text-end">
                                {pode('shifts.delete') && (
                                  <button
                                    type="button"
                                    className="btn btn-outline-danger btn-action"
                                    title="Remover"
                                    aria-label={`Remover a escala de ${s.funcionario} em ${dataBr(s.data)}`}
                                    disabled={ocupado}
                                    onClick={() =>
                                      void fazer(
                                        () => api.excluir(`/rh/escalas/${s.id}`, RH.MensagemResposta),
                                        B.escalaConfirmarRemover,
                                      )
                                    }
                                  >
                                    <i className="bi bi-trash" aria-hidden="true" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        )
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Escala mensal (V/shifts/monthly.php)

function useEscalaMensal(habilitado: boolean) {
  const [params] = useSearchParams();
  const mesPedido = params.get('mes') ?? '';
  const departamento = Number(params.get('departamento')) || 0;
  const q = new URLSearchParams();
  if (mesPedido) q.set('mes', mesPedido.slice(0, 32));
  if (departamento > 0) q.set('departamento', String(departamento));
  const consulta = q.toString();
  return useQuery({
    queryKey: [...CHAVE.escalas, 'mensal', consulta],
    queryFn: () => api.get(`/rh/escalas/mensal${consulta ? `?${consulta}` : ''}`, RH.EscalaMensalResposta),
    enabled: habilitado,
    placeholderData: keepPreviousData,
  });
}

/** Dia da semana ISO (1 = segunda … 7 = domingo) de AAAA-MM-DD. */
function diaDaSemana(mes: string, dia: number): number {
  return new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, dia)).getUTCDay() || 7;
}

const tituloDoPlantao = (c: { modelo: string; inicio: string; fim: string }, sep: string, padrao: string) =>
  `${c.modelo || padrao} ${c.inicio}${sep}${c.fim}`.trim();

export function EscalaMensal() {
  const { pode } = useRh();
  const navegar = useNavigate();
  const permitido = pode('shifts.view');
  const dados = useEscalaMensal(permitido);
  const d = dados.data;
  useTituloDaTela(d ? `Escala mensal — ${d.mesPorExtenso}` : 'Escala mensal');
  const [mes, setMes] = useState('');
  const [dep, setDep] = useState('0');
  useEffect(() => {
    if (d) {
      setMes(d.mes);
      setDep(String(d.departamento));
    }
  }, [d]);
  if (!permitido) return <SemPermissao />;
  if (dados.isPending) return <Carregando />;
  if (dados.isError && !d)
    return <FalhaNoCartao mensagem={textoDoErro(dados.error)} tentar={() => void dados.refetch()} />;
  if (!d) return null;

  const link = (m: string) => `/rh/escalas/mensal?mes=${m}&departamento=${d.departamento}`;
  const impressao = `${BASE}/rh/escalas/mensal/imprimir?mes=${d.mes}&departamento=${d.departamento}`;

  function ver(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void navegar(`/rh/escalas/mensal?mes=${encodeURIComponent(mes)}&departamento=${Number(dep) || 0}`);
  }

  return (
    <div className="rh-escala-mensal">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h1 className="h4 mb-0">
            <i className="bi bi-calendar2-range me-2" aria-hidden="true" />
            Escala mensal
          </h1>
          <div className="text-muted small">
            Lista de presença de <strong>{d.mesPorExtenso}</strong>{' '}
            {d.departamentoNome !== '' ? `· ${d.departamentoNome}` : '· todos os setores'}
          </div>
        </div>
        <nav className="btn-group" aria-label="Meses">
          <Link className="btn btn-outline-secondary" to={link(d.mesAnterior)} aria-label="Mês anterior">
            <i className="bi bi-chevron-left" aria-hidden="true" />
          </Link>
          <Link className="btn btn-outline-secondary" to={link(mesCorrente())}>
            Este mês
          </Link>
          <Link className="btn btn-outline-secondary" to={link(d.mesSeguinte)} aria-label="Próximo mês">
            <i className="bi bi-chevron-right" aria-hidden="true" />
          </Link>
        </nav>
      </div>

      <div className="card shadow-sm mb-3">
        <div className="card-body">
          <form className="row g-2 align-items-end" onSubmit={ver} aria-label="Escolher o mês e o setor">
            <div className="col-sm-4 col-md-3">
              <label className="form-label small mb-1" htmlFor="f_mes">
                Mês
              </label>
              <input
                type="month"
                className="form-control form-control-sm"
                id="f_mes"
                min={LIMITES_DE_DATA.min.slice(0, 7)}
                max={LIMITES_DE_DATA.max.slice(0, 7)}
                value={mes}
                onChange={(e) => setMes(e.target.value)}
              />
            </div>
            <div className="col-sm-5 col-md-4">
              <label className="form-label small mb-1" htmlFor="f_dept">
                Setor
              </label>
              <select
                className="form-select form-select-sm"
                id="f_dept"
                value={dep}
                onChange={(e) => setDep(e.target.value)}
              >
                <option value="0">Todos os setores</option>
                <OpcoesRh opcoes={d.departamentos} />
              </select>
            </div>
            <div className="col-sm-3 col-md-5 d-flex gap-2">
              <button type="submit" className="btn btn-primary btn-sm">
                <i className="bi bi-funnel me-1" aria-hidden="true" />
                Ver
              </button>
              <a className="btn btn-outline-secondary btn-sm" target="_blank" rel="noopener" href={impressao}>
                <i className="bi bi-printer me-1" aria-hidden="true" />
                Imprimir
              </a>
            </div>
          </form>
        </div>
      </div>

      <div className="d-flex flex-wrap gap-3 small mb-2">
        <span>
          <span className="esc-key esc-P">P</span> Plantão
        </span>
        <span>
          <span className="esc-key esc-F">F</span> Férias
        </span>
        <span>
          <span className="esc-key esc-A">A</span> Afastado
        </span>
        <span>
          <span className="esc-key esc-O" aria-hidden="true">
            ·
          </span>{' '}
          Folga
        </span>
      </div>

      {d.linhas.length === 0 ? (
        <div className="alert alert-info">{B.escalaMensalVazia(d.mesPorExtenso)}</div>
      ) : (
        <div className="card shadow-sm">
          <div className="table-responsive esc-wrap">
            <table className="table table-bordered table-sm esc-grade mb-0" aria-busy={dados.isFetching}>
              <caption className="visually-hidden">Escala mensal de {d.mesPorExtenso}</caption>
              <thead>
                <tr>
                  <th className="esc-nome" scope="col">
                    Funcionário
                  </th>
                  {Array.from({ length: d.diasNoMes }, (_, i) => {
                    const dia = i + 1;
                    const dow = diaDaSemana(d.mes, dia);
                    return (
                      <th
                        key={dia}
                        scope="col"
                        className={`esc-dia${dow >= 6 ? ' esc-fds' : ''}`}
                        title={`${String(dia).padStart(2, '0')}/${d.mes.slice(5, 7)}`}
                      >
                        <span className="esc-dianum">{dia}</span>
                        <span className="esc-dow">{RH.INICIAIS_DIA_DA_SEMANA[dow - 1]}</span>
                      </th>
                    );
                  })}
                  <th className="esc-tot" scope="col" title="Plantões">
                    P
                  </th>
                  <th className="esc-tot" scope="col" title="Férias">
                    F
                  </th>
                  <th className="esc-tot" scope="col" title="Afastado">
                    A
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.linhas.map((l) => (
                  <tr key={l.funcionarioId}>
                    <th className="esc-nome" scope="row">
                      {l.funcionario}
                      {l.afastado && <span className="badge bg-warning text-dark ms-1">afastado</span>}
                      <div className="esc-dept text-muted">{l.departamento ?? ''}</div>
                    </th>
                    {l.celulas.map((c, i) => {
                      const fds = diaDaSemana(d.mes, i + 1) >= 6;
                      if (c === null) return <td key={i} className={`esc-cel${fds ? ' esc-fds' : ''}`} />;
                      if (c.tipo === 'P')
                        return (
                          <td
                            key={i}
                            className="esc-cel esc-P"
                            style={{ background: c.cor, color: textoSobre(c.cor) }}
                            title={tituloDoPlantao(c, '–', 'Plantão')}
                          >
                            P
                          </td>
                        );
                      if (c.tipo === 'F')
                        return (
                          <td key={i} className="esc-cel esc-F" title="Férias">
                            F
                          </td>
                        );
                      return (
                        <td key={i} className="esc-cel esc-A" title="Afastado">
                          A
                        </td>
                      );
                    })}
                    <td className="esc-tot fw-semibold">{l.totais.P}</td>
                    <td className="esc-tot">{l.totais.F || ''}</td>
                    <td className="esc-tot">{l.totais.A || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Impressão (V/shifts/monthly_print.php), fora do shell

/** "dd/mm/aaaa HH:MM" de agora em São Paulo (o date('d/m/Y H:i') do servidor). */
function agoraBr(): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

export function ImpressaoEscalaMensal() {
  const dados = useEscalaMensal(true);
  const marca = useMarcaPublica();
  const [emitido] = useState(agoraBr);
  useEffect(() => {
    classeDoCorpo('rh-print-corpo');
  }, []);
  const d = dados.data;
  useEffect(() => {
    if (d)
      document.title = `Escala de plantão — ${d.mesPorExtenso}${d.departamentoNome ? ` — ${d.departamentoNome}` : ''}`;
  }, [d]);
  // A folha abre a impressão do navegador ao carregar (window.print() 250 ms depois do load).
  const pronto = Boolean(d) && !marca.isPending;
  useEffect(() => {
    if (!pronto) return;
    const t = window.setTimeout(() => window.print(), 250);
    return () => window.clearTimeout(t);
  }, [pronto]);

  if (dados.isError) {
    const e = dados.error;
    return (
      <PaginaDeErro
        status={e instanceof ErroDaApi ? e.status : 500}
        mensagem={e instanceof ErroDaApi ? e.message : 'Não foi possível carregar a escala.'}
      />
    );
  }
  if (!d) return <Carregando />;
  return (
    <div className="rh-escala-impressa">
      <div className="cab">
        <div>
          <h1>{marca.data?.marca.nome ?? ''}</h1>
          <div className="sub">
            Escala de plantão · {d.mesPorExtenso} ·{' '}
            {d.departamentoNome !== '' ? d.departamentoNome : 'Todos os setores'}
          </div>
        </div>
        <div className="sub">Emitido em {emitido}</div>
      </div>
      <div className="legenda">
        <span>
          <i className="k p">P</i> Plantão
        </span>
        <span>
          <i className="k f">F</i> Férias
        </span>
        <span>
          <i className="k a">A</i> Afastado
        </span>
        <span>célula vazia = folga</span>
      </div>
      <div className="noprint">
        <button type="button" onClick={() => window.print()}>
          Imprimir
        </button>
      </div>
      {d.linhas.length === 0 ? (
        <p>{B.escalaMensalVazia(d.mesPorExtenso)}</p>
      ) : (
        <>
          <div className="rh-escala-rolagem">
            <table>
              <caption className="visually-hidden">Escala de plantão de {d.mesPorExtenso}</caption>
              <thead>
                <tr>
                  <th className="nome" scope="col">
                    Funcionário
                  </th>
                  {Array.from({ length: d.diasNoMes }, (_, i) => {
                    const dow = diaDaSemana(d.mes, i + 1);
                    return (
                      <th key={i} scope="col" className={dow >= 6 ? 'fds' : ''}>
                        <span className="num">{i + 1}</span>
                        <span className="dow">{RH.INICIAIS_DIA_DA_SEMANA[dow - 1]}</span>
                      </th>
                    );
                  })}
                  <th className="tot" scope="col">
                    P
                  </th>
                  <th className="tot" scope="col">
                    F
                  </th>
                  <th className="tot" scope="col">
                    A
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.linhas.map((l) => (
                  <tr key={l.funcionarioId}>
                    <td className="nome">
                      {l.funcionario}
                      {l.afastado ? ' *' : ''}
                    </td>
                    {l.celulas.map((c, i) => {
                      const fds = diaDaSemana(d.mes, i + 1) >= 6;
                      if (c === null) return <td key={i} className={`cel${fds ? ' fds' : ''}`} />;
                      if (c.tipo === 'P')
                        return (
                          <td key={i} className="cel p" title={tituloDoPlantao(c, '-', '')}>
                            P
                          </td>
                        );
                      return (
                        <td key={i} className={`cel ${c.tipo === 'F' ? 'f' : 'a'}`}>
                          {c.tipo}
                        </td>
                      );
                    })}
                    <td className="tot">{l.totais.P}</td>
                    <td className="tot">{l.totais.F || ''}</td>
                    <td className="tot">{l.totais.A || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rodape">
            <span>* funcionário afastado no período.</span>
            <span>P = plantão · F = férias · A = afastado</span>
          </div>
        </>
      )}
    </div>
  );
}
