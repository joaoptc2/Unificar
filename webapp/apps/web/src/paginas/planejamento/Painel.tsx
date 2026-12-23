/**
 * Painel do Planejamento — pages/dashboard.php (PL9 a PL17): os quatro
 * números do topo, minhas ações e cartões pendentes (a privacidade do
 * quadro vale, XPL2), próximos vencimentos, planos em andamento e quadros
 * recentes. Cada bloco só aparece com a permissão de ver o recurso; os
 * números e as listas vêm prontos da API (GET /painel).
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import {
  Cabecalho,
  dataBr,
  largura,
  M,
  SeloPrioridade,
  SeloStatus,
  SeloTipoItem,
  SemPermissao,
  usePlanejamento,
} from './comum';

function Numero({
  icone,
  fundo,
  valor,
  rotulo,
  para,
}: {
  icone: string;
  fundo: string;
  valor: number;
  rotulo: string;
  para: string | null;
}) {
  const dentro = (
    <div className="plan-stat">
      <span className={`plan-stat-icon ${fundo}`}>
        <i className={`bi ${icone}`} aria-hidden="true" />
      </span>
      <div>
        <div className="plan-stat-value">{valor}</div>
        <div className="plan-stat-label">{rotulo}</div>
      </div>
    </div>
  );
  return (
    <div className="col-6 col-xl-3">
      <div className="card h-100">
        <div className="card-body py-3">
          {para ? (
            <Link className="text-decoration-none text-reset" to={para}>
              {dentro}
            </Link>
          ) : (
            dentro
          )}
        </div>
      </div>
    </div>
  );
}

function CartaoDoPainel({
  icone,
  titulo,
  verTodos,
  children,
}: {
  icone: string;
  titulo: string;
  verTodos?: string;
  children: ReactNode;
}) {
  return (
    <div className="col-12 col-xl-6">
      <section className="card h-100" aria-label={titulo}>
        <div className={`card-header${verTodos ? ' d-flex justify-content-between align-items-center' : ''}`}>
          <h2 className="h6 mb-0 fw-normal d-inline">
            <i className={`bi ${icone} me-1`} aria-hidden="true" />
            {titulo}
          </h2>
          {verTodos && (
            <Link className="small" to={verTodos}>
              ver todos
            </Link>
          )}
        </div>
        {children}
      </section>
    </div>
  );
}

export function Painel() {
  const { pode } = usePlanejamento();
  useTituloDaTela('Painel');
  const consulta = useQuery({
    queryKey: ['planejamento', 'painel'],
    queryFn: () => api.get('/planejamento/painel', Planejamento.PainelResposta),
    enabled: pode('dashboard.view'),
  });
  if (!pode('dashboard.view')) return <SemPermissao />;
  if (consulta.isPending) return <Carregando />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  const p = consulta.data;
  const c = p.contagens;
  const hoje = p.hoje;
  const rascunhos = c.planosEmAberto - c.planosAtivos;

  return (
    <>
      <Cabecalho icone="bi-speedometer2" titulo="Painel de planejamento">
        {p.pode.criarPlano && (
          <Link className="btn btn-primary btn-sm" to="/planejamento/planos/novo">
            <i className="bi bi-clipboard2-plus me-1" aria-hidden="true" />
            Novo plano
          </Link>
        )}
        {p.pode.criarQuadro && (
          <Link className="btn btn-outline-primary btn-sm" to="/planejamento/quadros/novo">
            <i className="bi bi-kanban me-1" aria-hidden="true" />
            Novo quadro
          </Link>
        )}
        {p.pode.criarDiagrama && (
          <Link className="btn btn-outline-primary btn-sm" to="/planejamento/diagramas/novo">
            <i className="bi bi-diagram-3 me-1" aria-hidden="true" />
            Novo diagrama
          </Link>
        )}
        {p.pode.verModelos && (
          <Link className="btn btn-outline-secondary btn-sm" to="/planejamento/modelos">
            <i className="bi bi-grid-1x2 me-1" aria-hidden="true" />
            Modelos
          </Link>
        )}
      </Cabecalho>

      <div className="row g-3 mb-3">
        <Numero
          icone="bi-clipboard2-check"
          fundo="bg-primary-subtle text-primary"
          valor={c.planosAtivos}
          rotulo={`Planos ativos${rascunhos > 0 ? ` (+${rascunhos} rascunho)` : ''}`}
          para={p.pode.verPlanos ? '/planejamento/planos?status=active' : null}
        />
        <Numero
          icone="bi-exclamation-circle"
          fundo={c.acoesAtrasadas ? 'bg-danger-subtle text-danger' : 'bg-success-subtle text-success'}
          valor={c.acoesAtrasadas}
          rotulo="Ações atrasadas"
          para={p.pode.verPlanos ? '/planejamento/planos' : null}
        />
        <Numero
          icone="bi-kanban"
          fundo="bg-warning-subtle text-warning"
          valor={c.quadros}
          rotulo="Quadros ativos"
          para={p.pode.verQuadros ? '/planejamento/quadros' : null}
        />
        <Numero
          icone="bi-diagram-3"
          fundo="bg-info-subtle text-info"
          valor={c.diagramas}
          rotulo="Diagramas"
          para={p.pode.verDiagramas ? '/planejamento/diagramas' : null}
        />
      </div>

      <div className="row g-3">
        <CartaoDoPainel icone="bi-person-check" titulo="Minhas ações e cartões pendentes">
          {p.minhasAcoes.length === 0 && p.meusCartoes.length === 0 ? (
            <div className="card-body text-muted small">{M.painelSemPendencias}</div>
          ) : (
            <div className="table-responsive">
              <table className="table table-hover table-sm align-middle mb-0">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Origem</th>
                    <th>Prazo</th>
                    <th className="text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {p.minhasAcoes.map((it) => {
                    const atrasado = it.prazo !== null && it.prazo < hoje;
                    return (
                      <tr key={`i${it.id}`}>
                        <td>
                          <SeloTipoItem tipo={it.tipo} />{' '}
                          <Link className="text-decoration-none" to={`/planejamento/planos/${it.planoId}`}>
                            {it.titulo}
                          </Link>
                          {it.prioridade === 'high' && (
                            <>
                              {' '}
                              <span className="badge text-bg-warning">Alta</span>
                            </>
                          )}
                        </td>
                        <td className="small text-muted">
                          <i className="bi bi-clipboard2-check" aria-hidden="true" />{' '}
                          {largura(it.planoTitulo, 40)}
                        </td>
                        <td className={`small text-nowrap ${atrasado ? 'text-danger fw-semibold' : ''}`}>
                          {dataBr(it.prazo) || '—'}
                        </td>
                        <td className="text-center">
                          <SeloStatus status={it.status} />
                          <div className="small text-muted">{it.progresso}%</div>
                        </td>
                      </tr>
                    );
                  })}
                  {p.meusCartoes.map((ca) => {
                    const atrasado = ca.prazo !== null && ca.prazo < hoje;
                    return (
                      <tr key={`c${ca.id}`}>
                        <td>
                          <span className="badge text-bg-secondary">Cartão</span>{' '}
                          <Link
                            className="text-decoration-none"
                            to={`/planejamento/quadros/${ca.quadroId}?cartao=${ca.id}`}
                          >
                            {ca.titulo}
                          </Link>
                          {(ca.prioridade === 'high' || ca.prioridade === 'urgent') && (
                            <>
                              {' '}
                              <SeloPrioridade prioridade={ca.prioridade} />
                            </>
                          )}
                        </td>
                        <td className="small text-muted">
                          <i className="bi bi-kanban" aria-hidden="true" /> {largura(ca.quadroNome, 40)}
                        </td>
                        <td className={`small text-nowrap ${atrasado ? 'text-danger fw-semibold' : ''}`}>
                          {dataBr(ca.prazo) || '—'}
                        </td>
                        <td className="text-center">
                          <span className="badge text-bg-light border">{ca.colunaNome}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CartaoDoPainel>

        <CartaoDoPainel icone="bi-calendar-event" titulo="Próximos vencimentos (30 dias) e atrasos">
          {p.vencimentos.length === 0 ? (
            <div className="card-body text-muted small">{M.painelSemVencimentos}</div>
          ) : (
            <div className="table-responsive">
              <table className="table table-hover table-sm align-middle mb-0">
                <thead>
                  <tr>
                    <th>Prazo</th>
                    <th>Item</th>
                    <th>Onde</th>
                    <th>Quem</th>
                  </tr>
                </thead>
                <tbody>
                  {p.vencimentos.map((u) => {
                    const atrasado = u.prazo < hoje;
                    const classe = atrasado
                      ? 'text-danger fw-semibold'
                      : u.prazo === hoje
                        ? 'text-warning fw-semibold'
                        : '';
                    const para =
                      u.tipo === 'cartao'
                        ? `/planejamento/quadros/${u.quadroId}?cartao=${u.id}`
                        : `/planejamento/planos/${u.planoId}`;
                    return (
                      <tr key={`${u.tipo}${u.id}`}>
                        <td className={`small text-nowrap ${classe}`}>
                          {dataBr(u.prazo)}
                          {atrasado && (
                            <>
                              {' '}
                              <i className="bi bi-exclamation-triangle" aria-label="atrasado" />
                            </>
                          )}
                        </td>
                        <td>
                          <i
                            className={`bi ${u.tipo === 'cartao' ? 'bi-card-text' : 'bi-check2-square'} text-muted`}
                            aria-hidden="true"
                          />{' '}
                          <Link className="text-decoration-none" to={para}>
                            {u.titulo}
                          </Link>
                        </td>
                        <td className="small text-muted">{largura(u.onde, 36)}</td>
                        <td className="small text-muted">{u.quem || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CartaoDoPainel>

        {p.pode.verPlanos && (
          <CartaoDoPainel
            icone="bi-clipboard2-check"
            titulo="Planos em andamento"
            verTodos="/planejamento/planos"
          >
            {p.planosRecentes.length === 0 ? (
              <div className="card-body text-muted small">
                {M.painelSemPlanos}
                {p.pode.criarPlano && (
                  <>
                    {' '}
                    <Link to="/planejamento/planos/novo">Criar o primeiro</Link>.
                  </>
                )}
              </div>
            ) : (
              <ul className="list-group list-group-flush">
                {p.planosRecentes.map((pl) => (
                  <li className="list-group-item" key={pl.id}>
                    <div className="d-flex justify-content-between align-items-center gap-2">
                      <Link
                        className="text-decoration-none fw-semibold text-truncate"
                        to={`/planejamento/planos/${pl.id}`}
                      >
                        {pl.titulo}
                      </Link>
                      <SeloStatus status={pl.status} />
                    </div>
                    <div className="d-flex align-items-center gap-2 small text-muted flex-wrap">
                      <div className="progress flex-grow-1" style={{ height: '6px' }} aria-hidden="true">
                        <div className="progress-bar bg-success" style={{ width: `${pl.progresso}%` }} />
                      </div>
                      <span>{pl.progresso}%</span>
                      <span>
                        · {pl.acoesFeitas}/{pl.acoesTotal} ações
                      </span>
                      {pl.responsavel && <span>· {pl.responsavel}</span>}
                      {pl.fim && <span>· até {dataBr(pl.fim)}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CartaoDoPainel>
        )}

        {p.pode.verQuadros && (
          <CartaoDoPainel icone="bi-kanban" titulo="Quadros recentes" verTodos="/planejamento/quadros">
            {p.quadrosRecentes.length === 0 ? (
              <div className="card-body text-muted small">
                {M.painelSemQuadros}
                {p.pode.criarQuadro && (
                  <>
                    {' '}
                    <Link to="/planejamento/quadros/novo">Criar o primeiro</Link>.
                  </>
                )}
              </div>
            ) : (
              <ul className="list-group list-group-flush">
                {p.quadrosRecentes.map((b) => {
                  const pct = b.cartoesTotal ? Math.round((b.cartoesFeitos * 100) / b.cartoesTotal) : 0;
                  return (
                    <li className="list-group-item" key={b.id}>
                      <div className="d-flex justify-content-between align-items-center gap-2">
                        <Link
                          className="text-decoration-none fw-semibold text-truncate"
                          to={`/planejamento/quadros/${b.id}`}
                        >
                          {b.nome}
                        </Link>
                        <span className="badge text-bg-light border">
                          {Planejamento.ROTULOS_TIPO_QUADRO[b.tipo]}
                        </span>
                      </div>
                      <div className="d-flex align-items-center gap-2 small text-muted flex-wrap">
                        <div className="progress flex-grow-1" style={{ height: '6px' }} aria-hidden="true">
                          <div className="progress-bar" style={{ width: `${pct}%` }} />
                        </div>
                        <span>
                          {b.cartoesFeitos}/{b.cartoesTotal} cartões
                        </span>
                        <span>· {b.membros} membro(s)</span>
                        {b.privado && (
                          <span>
                            <i className="bi bi-lock" aria-label="privado" />
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CartaoDoPainel>
        )}
      </div>
    </>
  );
}
