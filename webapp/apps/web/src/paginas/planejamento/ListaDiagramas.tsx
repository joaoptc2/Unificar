/**
 * Fluxogramas e diagramas — a lista de pages/diagrams.php:886-1012 (PL108
 * a PL110): Todos/Meus diagramas, tipo, busca e ?plano; cartões com a
 * miniatura (como imagem, XPL11), título, cadeado, tipo, "vN", plano,
 * descrição, autor e data; visualizar, editar, versões e excluir.
 */
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { Cabecalho, dataHoraBr, largura, L, M, mensagemDoErro, SemPermissao, usePlanejamento } from './comum';
import { Miniatura } from './desenho';

export function ListaDiagramas() {
  const { pode } = usePlanejamento();
  useTituloDaTela('Fluxogramas e diagramas');
  const [params, setParams] = useSearchParams();
  const cliente = useQueryClient();
  const tipo = params.get('tipo') ?? '';
  const busca = params.get('busca') ?? '';
  const escopo = params.get('escopo') === 'mine' ? 'mine' : 'all';
  const plano = Number(params.get('plano') ?? 0) || 0;
  const [texto, setTexto] = useState(busca);
  const qs = new URLSearchParams();
  if (tipo) qs.set('tipo', tipo);
  if (busca) qs.set('busca', busca);
  if (escopo === 'mine') qs.set('escopo', 'mine');
  if (plano) qs.set('plano', String(plano));
  const consulta = useQuery({
    queryKey: ['planejamento', 'diagramas', qs.toString()],
    queryFn: () => api.get(`/planejamento/diagramas?${qs.toString()}`, Planejamento.ListaDiagramasResposta),
    enabled: pode('diagrams.view'),
  });
  if (!pode('diagrams.view')) return <SemPermissao />;

  function filtrar(mudar: Record<string, string | null>) {
    const novo = new URLSearchParams(params);
    for (const [k, v] of Object.entries(mudar)) {
      if (v === null || v === '') novo.delete(k);
      else novo.set(k, v);
    }
    setParams(novo);
  }

  function buscar(e: FormEvent) {
    e.preventDefault();
    filtrar({ busca: [...texto.trim()].slice(0, L.buscaDiagramas).join('') });
  }

  async function excluir(d: Planejamento.ItemListaDiagramas) {
    if (!window.confirm(`Excluir o diagrama "${d.titulo}"?`)) return;
    try {
      const r = await api.excluir(`/planejamento/diagramas/${d.id}`, Planejamento.AvisoResposta);
      avisar(r.tipo, r.mensagem);
      await cliente.invalidateQueries({ queryKey: ['planejamento'] });
    } catch (e) {
      avisar('erro', mensagemDoErro(e));
    }
  }

  const lista = consulta.data?.diagramas ?? [];
  const pd = consulta.data?.pode;
  const comEscopo = (e: 'all' | 'mine') => {
    const q = new URLSearchParams(qs);
    if (e === 'mine') q.set('escopo', 'mine');
    else q.delete('escopo');
    return `/planejamento/diagramas${q.size ? `?${q.toString()}` : ''}`;
  };

  return (
    <>
      <Cabecalho icone="bi-diagram-3" titulo="Fluxogramas e diagramas">
        {pode('diagrams.create') && (
          <Link
            className="btn btn-primary"
            to={`/planejamento/diagramas/novo${plano ? `?plano=${plano}` : ''}`}
          >
            <i className="bi bi-plus-lg me-1" aria-hidden="true" />
            Novo diagrama
          </Link>
        )}
      </Cabecalho>
      <form className="card mb-3" onSubmit={buscar} role="search" aria-label="Filtrar diagramas">
        <div className="card-body py-2">
          <div className="row g-2 align-items-center">
            <div className="col-auto">
              <ul className="nav nav-pills nav-sm mb-0">
                <li className="nav-item">
                  <Link className={`nav-link py-1${escopo === 'all' ? ' active' : ''}`} to={comEscopo('all')}>
                    Todos
                  </Link>
                </li>
                <li className="nav-item">
                  <Link
                    className={`nav-link py-1${escopo === 'mine' ? ' active' : ''}`}
                    to={comEscopo('mine')}
                  >
                    Meus diagramas
                  </Link>
                </li>
              </ul>
            </div>
            <div className="col-sm-3 col-lg-2">
              <select
                className="form-select form-select-sm"
                aria-label="Tipo"
                value={tipo}
                onChange={(e) => filtrar({ tipo: e.target.value })}
              >
                <option value="">Todos os tipos</option>
                {Planejamento.TipoDiagrama.options.map((k) => (
                  <option key={k} value={k}>
                    {Planejamento.ROTULOS_TIPO_DIAGRAMA[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-sm-4 col-lg-3">
              <div className="input-group input-group-sm">
                <input
                  className="form-control"
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  placeholder="Buscar por título ou descrição"
                  aria-label="Buscar por título ou descrição"
                />
                <button className="btn btn-outline-secondary" type="submit" aria-label="Buscar">
                  <i className="bi bi-search" aria-hidden="true" />
                </button>
              </div>
            </div>
            {plano > 0 && (
              <div className="col-auto small text-muted">
                <i className="bi bi-clipboard2-check" aria-hidden="true" /> Diagramas do plano #{plano} ·{' '}
                <Link to="/planejamento/diagramas">ver todos</Link>
              </div>
            )}
            <div className="col-auto ms-auto small text-muted">
              {lista.length} diagrama{lista.length === 1 ? '' : 's'}
            </div>
          </div>
        </div>
      </form>
      {consulta.isPending ? (
        <Carregando />
      ) : consulta.isError ? (
        <FalhaAoCarregar erro={consulta.error} />
      ) : lista.length === 0 ? (
        <div className="card">
          <div className="card-body text-center text-muted py-5">
            <i className="bi bi-diagram-3 fs-1 d-block mb-2" aria-hidden="true" />
            {M.nenhumDiagrama}
            {pode('diagrams.create') && (
              <div className="mt-3">
                <Link className="btn btn-outline-primary btn-sm" to="/planejamento/diagramas/novo">
                  <i className="bi bi-plus-lg me-1" aria-hidden="true" />
                  Criar o primeiro diagrama
                </Link>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="row g-3">
          {lista.map((d) => {
            const abrir = `/planejamento/diagramas/${d.id}${pd?.editar ? '/editar' : ''}`;
            return (
              <div className="col-sm-6 col-lg-4 col-xxl-3" key={d.id}>
                <div className="card h-100 pdg-card">
                  <Link className="pdg-thumb" to={abrir} title="Abrir" aria-label={`Abrir: ${d.titulo}`}>
                    {d.miniatura ? (
                      <Miniatura svg={d.miniatura} />
                    ) : (
                      <span className="pdg-empty">
                        <i className="bi bi-diagram-3" aria-hidden="true" />
                      </span>
                    )}
                  </Link>
                  <div className="card-body p-2 pb-1">
                    <div className="card-title fw-semibold mb-1">
                      <Link className="text-decoration-none" to={abrir}>
                        {d.titulo}
                      </Link>
                      {!d.publico && (
                        <span className="badge text-bg-warning ms-1" title="Privado">
                          <i className="bi bi-lock" aria-label="Privado" />
                        </span>
                      )}
                    </div>
                    <div className="small text-muted">
                      <span className="badge text-bg-light border">
                        {Planejamento.ROTULOS_TIPO_DIAGRAMA[d.tipo]}
                      </span>{' '}
                      <span className="badge text-bg-secondary">v{d.versao}</span>
                      {d.planoTitulo && (
                        <span className="d-block text-truncate" title="Plano vinculado">
                          <i className="bi bi-clipboard2-check" aria-hidden="true" /> {d.planoTitulo}
                        </span>
                      )}
                    </div>
                    {d.descricao && <div className="small text-muted mt-1">{largura(d.descricao, 90)}</div>}
                  </div>
                  <div className="card-footer bg-white p-2 d-flex align-items-center gap-1">
                    <span className="small text-muted flex-grow-1 text-truncate">
                      {d.autor || '—'} · {dataHoraBr(d.atualizadoEm)}
                    </span>
                    <Link
                      className="btn btn-sm btn-outline-secondary"
                      title="Visualizar"
                      aria-label={`Visualizar: ${d.titulo}`}
                      to={`/planejamento/diagramas/${d.id}`}
                    >
                      <i className="bi bi-eye" aria-hidden="true" />
                    </Link>
                    {pd?.editar && (
                      <Link
                        className="btn btn-sm btn-outline-primary"
                        title="Editar"
                        aria-label={`Editar: ${d.titulo}`}
                        to={`/planejamento/diagramas/${d.id}/editar`}
                      >
                        <i className="bi bi-pencil" aria-hidden="true" />
                      </Link>
                    )}
                    <Link
                      className="btn btn-sm btn-outline-secondary"
                      title="Versões"
                      aria-label={`Versões: ${d.titulo}`}
                      to={`/planejamento/diagramas/${d.id}/versoes`}
                    >
                      <i className="bi bi-clock-history" aria-hidden="true" />
                    </Link>
                    {pd?.excluir && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        title="Excluir"
                        aria-label={`Excluir: ${d.titulo}`}
                        onClick={() => void excluir(d)}
                      >
                        <i className="bi bi-trash" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
