/**
 * Solicitações ao RH — C/RequestController.php e V/requests/index.php
 * (docs/porte-rh-parte-d.md RHD22-RHD28): os filtros Status e Tipo pela URL,
 * a lista (só as próprias sem requests.respond), as férias ligadas, o texto
 * num "Detalhes" e a resposta na linha das pendentes e em análise.
 *
 * Divergências: a solicitação já respondida não aceita outra resposta (409,
 * XR304) e os tetos dão a recusa com o campo em vez de cortar (XR306) —
 * a mensagem aparece junto da linha, com o que foi digitado. O 409 (outra
 * aba ou outra pessoa já respondeu) tira a linha da lista na recarga, então
 * a recusa e o texto digitado vão para um aviso acima da lista, que fica até
 * ser fechado (revisão 1, web1-03).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { useTituloDaTela } from '../../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  CHAVE,
  dataBr,
  dataHoraBr,
  FalhaNoCartao,
  SemPermissao,
  textoDoErro,
  ucfirst,
  useRh,
} from '../comum';
import { CabecalhoRh } from '../comumParteB';
import { CHAVE_D, D } from '../comumParteD';

/** A resposta que não foi gravada porque a solicitação já tinha sido respondida (409). */
interface RespostaPerdida {
  nome: string;
  mensagem: string;
  texto: string;
}

function Resposta({
  s,
  aoResponder,
  aoPerder,
}: {
  s: RH.LinhaSolicitacao;
  aoResponder: () => Promise<void>;
  aoPerder: (p: RespostaPerdida) => void;
}) {
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const ferias = s.tipo === 'ferias' && s.ferias !== null;

  async function responder(status: RH.RespostaSolicitacaoEntrada['status'], e?: FormEvent) {
    e?.preventDefault();
    if (ocupado) return;
    if (status === 'rejeitada' && !window.confirm('Rejeitar esta solicitação?')) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await api.post(`/rh/solicitacoes/${s.id}/resposta`, RH.MensagemResposta, {
        status,
        resposta: texto,
      });
      avisarRh(r.tipo, r.mensagem);
      setTexto('');
      await aoResponder();
    } catch (falha) {
      // 409: a linha sai da lista na recarga e levaria junto a mensagem e o texto.
      if (falha instanceof ErroDaApi && falha.status === 409)
        aoPerder({ nome: s.funcionario.nome, mensagem: textoDoErro(falha), texto });
      else setErro(textoDoErro(falha));
      await aoResponder();
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form
      className="d-inline-flex gap-1 align-items-center flex-wrap justify-content-end"
      aria-label={`Responder a solicitação de ${s.funcionario.nome}`}
      onSubmit={(e) => void responder('aprovada', e)}
    >
      <input
        type="text"
        className="form-control form-control-sm rh-resposta-curta"
        placeholder="Resposta (opcional)"
        aria-label={`Resposta à solicitação de ${s.funcionario.nome}`}
        maxLength={RH.TETOS_SOLICITACAO.resposta}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />
      <button
        type="submit"
        className="btn btn-outline-success btn-action"
        title={`Aprovar${ferias ? ' (aprova as férias)' : ''}`}
        aria-label={`Aprovar a solicitação de ${s.funcionario.nome}`}
        disabled={ocupado}
      >
        <i className="bi bi-check-lg" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="btn btn-outline-danger btn-action"
        title={`Rejeitar${ferias ? ' (rejeita as férias)' : ''}`}
        aria-label={`Rejeitar a solicitação de ${s.funcionario.nome}`}
        disabled={ocupado}
        onClick={() => void responder('rejeitada')}
      >
        <i className="bi bi-x-lg" aria-hidden="true" />
      </button>
      {s.status === 'pendente' && (
        <button
          type="button"
          className="btn btn-outline-info btn-action"
          title="Marcar em análise"
          aria-label={`Marcar em análise a solicitação de ${s.funcionario.nome}`}
          disabled={ocupado}
          onClick={() => void responder('em_analise')}
        >
          <i className="bi bi-hourglass-split" aria-hidden="true" />
        </button>
      )}
      {erro && (
        <div className="w-100 text-danger small text-end rh-texto-livre" role="alert">
          {erro}
        </div>
      )}
    </form>
  );
}

export function Solicitacoes() {
  const { pode } = useRh();
  useTituloDaTela('Solicitações');
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const statusDaUrl = params.get('status') ?? '';
  const tipoDaUrl = params.get('tipo') ?? '';
  const [status, setStatus] = useState(statusDaUrl);
  const [tipo, setTipo] = useState(tipoDaUrl);
  const [perdida, setPerdida] = useState<RespostaPerdida | null>(null);
  useEffect(() => setStatus(statusDaUrl), [statusDaUrl]);
  useEffect(() => setTipo(tipoDaUrl), [tipoDaUrl]);
  const permitido = pode('requests.view');

  const q = new URLSearchParams();
  if (statusDaUrl) q.set('status', statusDaUrl);
  if (tipoDaUrl) q.set('tipo', tipoDaUrl);
  const consulta = q.toString();
  const lista = useQuery({
    queryKey: [...CHAVE_D.solicitacoes, 'lista', consulta],
    queryFn: () => api.get(`/rh/solicitacoes${consulta ? `?${consulta}` : ''}`, RH.ListaSolicitacoesResposta),
    enabled: permitido,
    placeholderData: keepPreviousData,
  });

  if (!permitido) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const n = new URLSearchParams();
    if (status) n.set('status', status);
    if (tipo) n.set('tipo', tipo);
    const s = n.toString();
    void navegar(s ? `${pathname}?${s}` : pathname);
  }

  const recarregar = async () => {
    await cliente.invalidateQueries({ queryKey: CHAVE_D.solicitacoes });
    await cliente.invalidateQueries({ queryKey: CHAVE_D.minhaArea });
    await cliente.invalidateQueries({ queryKey: CHAVE.ferias });
    await cliente.invalidateQueries({ queryKey: CHAVE.agenda });
  };

  const dados = lista.data;
  return (
    <>
      <CabecalhoRh icone="bi-envelope-paper" titulo="Solicitações">
        {(dados?.podeMinhaArea ?? pode('my.view')) && (
          <Link to="/rh/minha-area#solicitacoes" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-person-badge me-1" aria-hidden="true" /> Minhas solicitações (portal)
          </Link>
        )}
      </CabecalhoRh>
      <div className="filter-panel">
        <form
          className="row g-2 align-items-end"
          onSubmit={filtrar}
          role="search"
          aria-label="Filtrar solicitações"
        >
          <div className="col-md-3">
            <label className="form-label" htmlFor="sol-filtro-status">
              Status
            </label>
            <select
              id="sol-filtro-status"
              className="form-select form-select-sm"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">Todos</option>
              {RH.STATUS_SOLICITACAO.map((s) => (
                <option key={s} value={s}>
                  {RH.ROTULOS_STATUS_SOLICITACAO[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <label className="form-label" htmlFor="sol-filtro-tipo">
              Tipo
            </label>
            <select
              id="sol-filtro-tipo"
              className="form-select form-select-sm"
              value={tipo}
              onChange={(e) => setTipo(e.target.value)}
            >
              <option value="">Todos</option>
              {RH.TIPOS_SOLICITACAO.map((t) => (
                <option key={t} value={t}>
                  {RH.ROTULOS_TIPO_SOLICITACAO[t]}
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
      {perdida && (
        <div className="alert alert-warning d-flex align-items-start gap-2" role="alert">
          <div className="flex-grow-1 rh-texto-livre">
            <div>
              {perdida.mensagem} (solicitação de {perdida.nome})
            </div>
            {perdida.texto && (
              <>
                <div className="small mt-2">A resposta que você digitou não foi gravada:</div>
                <div className="small fst-italic">{perdida.texto}</div>
              </>
            )}
          </div>
          <button
            type="button"
            className="btn-close"
            aria-label="Fechar o aviso"
            onClick={() => setPerdida(null)}
          />
        </div>
      )}
      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending ? (
            <CarregandoNoCartao />
          ) : lista.isError && !dados ? (
            <FalhaNoCartao mensagem={textoDoErro(lista.error)} tentar={() => void lista.refetch()} />
          ) : (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 align-middle" aria-busy={lista.isFetching}>
                <caption className="visually-hidden">Solicitações</caption>
                <thead className="table-light">
                  <tr>
                    <th scope="col">Funcionário</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Assunto / detalhes</th>
                    <th scope="col">Status</th>
                    <th scope="col">Data</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dados && dados.itens.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center text-muted py-4">
                        {D.semSolicitacoes}
                      </td>
                    </tr>
                  ) : (
                    dados?.itens.map((s) => (
                      <tr key={s.id}>
                        <td className="fw-semibold text-break">
                          {s.funcionario.nome}
                          {s.funcionario.departamento && (
                            <small className="text-muted d-block fw-normal">
                              {s.funcionario.departamento}
                            </small>
                          )}
                        </td>
                        <td>
                          <span
                            className={`badge ${s.tipo === 'ferias' ? 'bg-warning text-dark' : 'bg-info text-dark'}`}
                          >
                            {RH.ROTULOS_TIPO_SOLICITACAO[s.tipo]}
                          </span>
                        </td>
                        <td className="text-break rh-coluna-assunto">
                          <div>{s.assunto}</div>
                          {s.tipo === 'ferias' && s.ferias && (
                            <small className="text-muted d-block">
                              <i className="bi bi-sun me-1" aria-hidden="true" />
                              Gozo:{' '}
                              <strong>
                                {dataBr(s.ferias.inicio)} a {dataBr(s.ferias.fim)}
                              </strong>{' '}
                              ({s.ferias.dias} dias
                              {s.ferias.vendidos ? `, ${s.ferias.vendidos} vendidos` : ''}) · aquisitivo{' '}
                              {dataBr(s.ferias.aquisitivoInicio)} – {dataBr(s.ferias.aquisitivoFim)} · férias:{' '}
                              <span className="badge bg-light text-dark border">
                                {ucfirst(s.ferias.status)}
                              </span>
                            </small>
                          )}
                          {s.corpo && (
                            <details className="small text-muted">
                              <summary>Detalhes</summary>
                              <div className="mt-1 rh-texto-livre">{s.corpo}</div>
                            </details>
                          )}
                          {s.resposta && (
                            <small className="text-primary d-block">
                              <i className="bi bi-reply me-1" aria-hidden="true" />
                              {s.resposta}
                              {s.respondidoPor ? ` — ${s.respondidoPor}` : ''}
                            </small>
                          )}
                        </td>
                        <td>
                          <span className={`badge ${RH.classeDoStatusSolicitacao(s.status)}`}>
                            {RH.ROTULOS_STATUS_SOLICITACAO[s.status]}
                          </span>
                          {s.respondidoEm && (
                            <small className="text-muted d-block">{dataHoraBr(s.respondidoEm)}</small>
                          )}
                        </td>
                        <td className="small text-muted text-nowrap">{dataHoraBr(s.criadoEm)}</td>
                        <td className="text-end">
                          {dados.podeResponder && (s.status === 'pendente' || s.status === 'em_analise') && (
                            <Resposta s={s} aoResponder={recarregar} aoPerder={setPerdida} />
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
      </div>
    </>
  );
}
