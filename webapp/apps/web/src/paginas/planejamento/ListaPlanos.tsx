/**
 * Lista dos planos de trabalho — pages/plans.php:618-720 (PL18 a PL20):
 * busca, status (padrão "Em aberto"), tipo e responsável; a tabela com
 * progresso, ações feitas/total e atrasados; imprimir, editar e excluir
 * conforme a permissão. Os filtros ficam no endereço (?busca&status&tipo&
 * responsavel), como os do PHP ficavam na query string.
 */
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import {
  Barra,
  Cabecalho,
  M,
  mensagemDoErro,
  periodo,
  SeloStatus,
  SemPermissao,
  usePlanejamento,
} from './comum';

export function ListaPlanos() {
  const { pode } = usePlanejamento();
  useTituloDaTela('Planos de trabalho');
  const [params, setParams] = useSearchParams();
  const cliente = useQueryClient();
  const busca = params.get('busca') ?? '';
  const status = params.get('status');
  const tipo = params.get('tipo') ?? '';
  const responsavel = params.get('responsavel') ?? '';
  const [texto, setTexto] = useState(busca);
  const [excluindo, setExcluindo] = useState<number | null>(null);

  const qs = new URLSearchParams();
  if (busca) qs.set('busca', busca);
  if (status !== null) qs.set('status', status);
  if (tipo) qs.set('tipo', tipo);
  if (responsavel) qs.set('responsavel', responsavel);
  const consulta = useQuery({
    queryKey: ['planejamento', 'planos', qs.toString()],
    queryFn: () => api.get(`/planejamento/planos?${qs.toString()}`, Planejamento.ListaPlanosResposta),
    enabled: pode('plans.view'),
  });
  const usuarios = useQuery({
    queryKey: ['planejamento', 'usuarios'],
    queryFn: () => api.get('/planejamento/usuarios', Planejamento.UsuariosAtivosResposta),
    enabled: pode('plans.view'),
    staleTime: 60_000,
  });
  if (!pode('plans.view')) return <SemPermissao />;

  function filtrar(mudar: Record<string, string | null>) {
    const novo = new URLSearchParams(params);
    for (const [k, v] of Object.entries(mudar)) {
      if (v === null) novo.delete(k);
      else novo.set(k, v);
    }
    setParams(novo);
  }

  function buscar(e: FormEvent) {
    e.preventDefault();
    filtrar({ busca: texto.trim() === '' ? null : texto });
  }

  async function excluir(id: number) {
    if (!window.confirm(M.confirmarExcluirPlano)) return;
    setExcluindo(id);
    try {
      const r = await api.excluir(`/planejamento/planos/${id}`, Planejamento.AvisoResposta);
      avisar(r.tipo, r.mensagem);
      await cliente.invalidateQueries({ queryKey: ['planejamento'] });
    } catch (e) {
      avisar('erro', mensagemDoErro(e));
    } finally {
      setExcluindo(null);
    }
  }

  const planos = consulta.data?.planos ?? [];
  const pd = consulta.data?.pode;

  return (
    <>
      <Cabecalho icone="bi-clipboard2-check" titulo="Planos de trabalho">
        {pode('plans.create') && (
          <Link className="btn btn-primary" to="/planejamento/planos/novo">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" />
            Novo plano
          </Link>
        )}
      </Cabecalho>
      <form className="row g-2 mb-3" onSubmit={buscar} role="search" aria-label="Filtrar planos">
        <div className="col-12 col-md-3">
          <input
            className="form-control"
            name="busca"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Buscar por título, setor ou descrição"
            aria-label="Buscar por título, setor ou descrição"
          />
        </div>
        <div className="col-6 col-md-2">
          <select
            className="form-select"
            aria-label="Status"
            value={status ?? 'open'}
            onChange={(e) => filtrar({ status: e.target.value === 'open' ? null : e.target.value })}
          >
            <option value="open">Em aberto (rascunho/ativo)</option>
            <option value="">Todos os status</option>
            {Planejamento.StatusPlano.options.map((s) => (
              <option key={s} value={s}>
                {Planejamento.ROTULOS_STATUS_PLANO[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="col-6 col-md-2">
          <select
            className="form-select"
            aria-label="Tipo"
            value={tipo}
            onChange={(e) => filtrar({ tipo: e.target.value || null })}
          >
            <option value="">Todos os tipos</option>
            {Planejamento.TipoPlano.options.map((k) => (
              <option key={k} value={k}>
                {Planejamento.ROTULOS_TIPO_PLANO[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="col-6 col-md-2">
          <select
            className="form-select"
            aria-label="Responsável"
            value={responsavel}
            onChange={(e) => filtrar({ responsavel: e.target.value || null })}
          >
            <option value="">Todos os responsáveis</option>
            {(usuarios.data?.usuarios ?? []).map((u) => (
              <option key={u.id} value={String(u.id)}>
                {u.nome}
              </option>
            ))}
          </select>
        </div>
        <div className="col-auto">
          <button className="btn btn-outline-secondary" aria-label="Buscar">
            <i className="bi bi-search" aria-hidden="true" />
          </button>
        </div>
      </form>
      <div className="card">
        {consulta.isPending ? (
          <div className="card-body">
            <Carregando />
          </div>
        ) : consulta.isError ? (
          <FalhaAoCarregar erro={consulta.error} />
        ) : (
          <div className="table-responsive">
            <table className="table table-hover align-middle mb-0">
              <thead>
                <tr>
                  <th>Plano</th>
                  <th>Tipo</th>
                  <th>Responsável</th>
                  <th>Período</th>
                  <th style={{ minWidth: '140px' }}>Progresso</th>
                  <th className="text-center">Ações</th>
                  <th className="text-center">Status</th>
                  <th className="text-end">
                    <span className="visually-hidden">Operações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {planos.length === 0 && (
                  <tr>
                    <td colSpan={8} className="text-center text-muted py-4">
                      {M.nenhumPlano}
                    </td>
                  </tr>
                )}
                {planos.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link className="fw-semibold text-decoration-none" to={`/planejamento/planos/${p.id}`}>
                        {p.titulo}
                      </Link>
                      {p.setor && <div className="small text-muted">{p.setor}</div>}
                    </td>
                    <td className="small">{Planejamento.ROTULOS_TIPO_PLANO[p.tipo]}</td>
                    <td className="small">{p.responsavel || '—'}</td>
                    <td className="small text-nowrap">{periodo(p.inicio, p.fim) || '—'}</td>
                    <td>
                      <Barra pct={p.progresso} rotulo={`Progresso de ${p.titulo}: ${p.progresso}%`} />
                      <div className="small text-muted">{p.progresso}%</div>
                    </td>
                    <td className="text-center small">
                      {p.acoesFeitas}/{p.acoesTotal}
                      {p.atrasados > 0 && (
                        <>
                          {' '}
                          <span className="badge text-bg-danger" title="atrasadas">
                            {p.atrasados}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="text-center">
                      <SeloStatus status={p.status} />
                    </td>
                    <td className="text-end text-nowrap">
                      {pd?.exportar && (
                        <Link
                          className="btn btn-sm btn-outline-secondary"
                          title="Imprimir / PDF"
                          aria-label={`Imprimir / PDF: ${p.titulo}`}
                          target="_blank"
                          to={`/planejamento/planos/${p.id}/papel`}
                        >
                          <i className="bi bi-printer" aria-hidden="true" />
                        </Link>
                      )}{' '}
                      {pd?.editar && (
                        <Link
                          className="btn btn-sm btn-outline-primary"
                          title="Editar"
                          aria-label={`Editar: ${p.titulo}`}
                          to={`/planejamento/planos/${p.id}/editar`}
                        >
                          <i className="bi bi-pencil" aria-hidden="true" />
                        </Link>
                      )}{' '}
                      {pd?.excluir && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          title="Excluir"
                          aria-label={`Excluir: ${p.titulo}`}
                          disabled={excluindo === p.id}
                          onClick={() => void excluir(p.id)}
                        >
                          <i className="bi bi-trash" aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
