/**
 * "Hoje" (modules/meu/pages/hoje.php; MS10–MS13): a saudação, a data por
 * extenso, os alertas e os três cartões. Cartão sem a permissão do assunto
 * não aparece (o servidor devolve null).
 */
import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Meu } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { diaMes, hora, M, fundoDaNota } from './comum';

const COR_DO_PRAZO: Partial<Record<Meu.EstadoPrazo, string>> = {
  vencida: 'text-danger',
  hoje: 'text-warning',
};

export function Hoje() {
  useTituloDaTela('Hoje');
  const { data, error, isPending } = useQuery({
    queryKey: ['meu', 'hoje'],
    queryFn: () => api.get('/meu/hoje', Meu.HojeResposta),
  });
  if (isPending) return <Carregando />;
  if (error) return <FalhaAoCarregar erro={error} />;
  const h = data;
  return (
    <>
      <div className="mb-4">
        <h1 className="h4 mb-1">
          {h.saudacao}
          {h.primeiroNome !== '' ? `, ${h.primeiroNome}` : ''}.
        </h1>
        <p className="text-muted mb-0">{h.data}</p>
      </div>

      {h.pendentesRecebidas !== null && h.pendentesRecebidas > 0 && (
        <div className="alert alert-info d-flex align-items-center gap-2">
          <i className="bi bi-inbox-fill" aria-hidden="true" />
          <div>
            <strong>{h.pendentesRecebidas}</strong> pessoa(s) estão esperando sua resposta.{' '}
            <Link to="/meu/solicitacoes" className="alert-link">
              Ver
            </Link>
          </div>
        </div>
      )}
      {h.tarefasVencidas !== null && h.tarefasVencidas > 0 && (
        <div className="alert alert-warning d-flex align-items-center gap-2">
          <i className="bi bi-exclamation-triangle-fill" aria-hidden="true" />
          <div>
            <strong>{h.tarefasVencidas}</strong> tarefa(s) com prazo vencido.{' '}
            <Link to="/meu/tarefas" className="alert-link">
              Ver
            </Link>
          </div>
        </div>
      )}

      <div className="row g-3">
        {h.agenda !== null && (
          <div className="col-12 col-lg-6">
            <section className="card h-100" aria-labelledby="hoje-agenda">
              <div className="card-header d-flex justify-content-between align-items-center">
                <h2 className="h6 mb-0 fw-normal" id="hoje-agenda">
                  <i className="bi bi-calendar3 me-2" aria-hidden="true" />
                  Hoje na agenda
                </h2>
                <Link className="btn btn-sm btn-outline-secondary py-0" to="/meu/agenda">
                  Semana
                </Link>
              </div>
              <div className="card-body">
                {h.agenda.length === 0 ? (
                  <p className="text-muted text-center py-4 mb-0">{M.semCompromissoHoje}</p>
                ) : (
                  h.agenda.map((e) => (
                    <div key={e.id} className="d-flex gap-2 align-items-start mb-3">
                      <span
                        className="rounded-pill flex-shrink-0 meu-faixa"
                        style={{ '--meu-cor': e.cor ?? 'var(--portal-primary)' } as CSSProperties}
                        aria-hidden="true"
                      />
                      <div className="flex-grow-1 min-w-0">
                        <div className="fw-semibold text-break">
                          {e.titulo}
                          {e.agora && <span className="badge text-bg-success ms-1">agora</span>}
                        </div>
                        <div className="small text-muted">
                          {e.diaInteiro ? 'Dia inteiro' : `${hora(e.inicio)}–${hora(e.fim)}`}
                          {e.local && <> · {e.local}</>}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {h.tarefas !== null && (
          <div className="col-12 col-lg-6">
            <section className="card h-100" aria-labelledby="hoje-tarefas">
              <div className="card-header d-flex justify-content-between align-items-center">
                <h2 className="h6 mb-0 fw-normal" id="hoje-tarefas">
                  <i className="bi bi-check2-square me-2" aria-hidden="true" />
                  Próximas tarefas
                </h2>
                <Link className="btn btn-sm btn-outline-secondary py-0" to="/meu/tarefas">
                  Todas
                </Link>
              </div>
              {h.tarefas.length === 0 ? (
                <div className="card-body">
                  <p className="text-muted text-center py-4 mb-0">{M.nadaPendente}</p>
                </div>
              ) : (
                <ul className="list-group list-group-flush">
                  {h.tarefas.map((t) => (
                    <li
                      key={t.id}
                      className="list-group-item d-flex justify-content-between align-items-center gap-2 py-2"
                    >
                      <span className="text-break small">
                        {t.prioridade === 'alta' && (
                          <i
                            className="bi bi-exclamation-triangle-fill text-danger me-1"
                            role="img"
                            aria-label="Prioridade alta"
                          />
                        )}
                        {t.titulo}
                      </span>
                      {t.prazo && (
                        <small className={`${COR_DO_PRAZO[t.estadoPrazo] ?? 'text-muted'} flex-shrink-0`}>
                          {diaMes(t.prazo)}
                        </small>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {h.notas !== null && h.notas.length > 0 && (
          <div className="col-12">
            <section className="card" aria-labelledby="hoje-notas">
              <div className="card-header d-flex justify-content-between align-items-center">
                <h2 className="h6 mb-0 fw-normal" id="hoje-notas">
                  <i className="bi bi-journal-text me-2" aria-hidden="true" />
                  Notas recentes
                </h2>
                <Link className="btn btn-sm btn-outline-secondary py-0" to="/meu/notas">
                  Todas
                </Link>
              </div>
              <div className="card-body">
                <div className="row g-2">
                  {h.notas.map((n) => (
                    <div key={n.id} className="col-12 col-sm-6 col-lg-3">
                      <Link
                        className="card h-100 text-decoration-none meu-nota-cartao"
                        data-cor={n.cor ?? ''}
                        style={fundoDaNota(n.cor)}
                        to={`/meu/notas?editar=${n.id}`}
                      >
                        <div className="card-body p-2">
                          <div className="small fw-semibold text-body text-break">
                            {n.fixada && (
                              <>
                                <i
                                  className="bi bi-pin-angle-fill text-warning"
                                  role="img"
                                  aria-label="Fixada"
                                />{' '}
                              </>
                            )}
                            {n.titulo || M.semTitulo}
                          </div>
                          <div className="text-muted text-break meu-trecho">{n.trecho}</div>
                        </div>
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </>
  );
}
