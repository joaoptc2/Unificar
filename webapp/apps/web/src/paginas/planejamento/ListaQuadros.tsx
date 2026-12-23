/**
 * Lista dos quadros — pages/boards.php:494-539 (PL69, PL70): abas Todos,
 * Meus quadros, Públicos e Arquivados (?escopo), só os quadros que a pessoa
 * vê (privacidade, PL69); configurar, arquivar/desarquivar e excluir com a
 * permissão de cada um. A exclusão é física e passa pela confirmação de
 * ExclusaoQuadro.
 */
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { Cabecalho, dataHoraBr, largura, M, SemPermissao, useAcaoComAviso, usePlanejamento } from './comum';
import { ExclusaoQuadro } from './ExclusaoQuadro';

const ABAS: [Planejamento.EscopoQuadros, string][] = [
  ['all', 'Todos'],
  ['mine', 'Meus quadros'],
  ['public', 'Públicos'],
  ['archived', 'Arquivados'],
];

export function ListaQuadros() {
  const { pode } = usePlanejamento();
  useTituloDaTela('Quadros');
  const [params] = useSearchParams();
  const escopo = params.get('escopo') ?? '';
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const [excluir, setExcluir] = useState<number | null>(null);
  const { executar, ocupado } = useAcaoComAviso();
  const consulta = useQuery({
    queryKey: ['planejamento', 'quadros', escopo],
    queryFn: () =>
      api.get(
        `/planejamento/quadros${escopo ? `?escopo=${encodeURIComponent(escopo)}` : ''}`,
        Planejamento.ListaQuadrosResposta,
      ),
    enabled: pode('boards.view'),
  });
  if (!pode('boards.view')) return <SemPermissao />;
  const atual = consulta.data?.escopo ?? (ABAS.some(([k]) => k === escopo) ? escopo : 'all');
  const quadros = consulta.data?.quadros ?? [];
  const pd = consulta.data?.pode;

  function arquivar(q: Planejamento.ItemListaQuadros) {
    void executar(
      async () => {
        const r = await api.post(
          `/planejamento/quadros/${q.id}/${q.arquivado ? 'desarquivar' : 'arquivar'}`,
          Planejamento.AvisoResposta,
        );
        await cliente.invalidateQueries({ queryKey: ['planejamento'] });
        return r;
      },
      q.arquivado ? `/planejamento/quadros/${q.id}` : '/planejamento/quadros?escopo=archived',
    );
  }

  return (
    <>
      <Cabecalho icone="bi-kanban" titulo="Quadros">
        {pode('boards.create') && (
          <Link className="btn btn-primary" to="/planejamento/quadros/novo">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" />
            Novo quadro
          </Link>
        )}
      </Cabecalho>
      <nav aria-label="Escopo">
        <ul className="nav nav-pills mb-3">
          {ABAS.map(([k, rotulo]) => (
            <li className="nav-item" key={k}>
              <Link
                className={`nav-link${atual === k ? ' active' : ''}`}
                aria-current={atual === k ? 'page' : undefined}
                to={`/planejamento/quadros?escopo=${k}`}
              >
                {rotulo}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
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
                  <th>Quadro</th>
                  <th>Tipo</th>
                  <th className="text-center">Cartões</th>
                  <th className="text-center">Membros</th>
                  <th>Criado por</th>
                  <th>Atualização</th>
                  <th className="text-end">
                    <span className="visually-hidden">Operações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {quadros.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center text-muted py-4">
                      {M.nenhumQuadro(atual === 'archived')}
                    </td>
                  </tr>
                )}
                {quadros.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <Link className="fw-semibold text-decoration-none" to={`/planejamento/quadros/${b.id}`}>
                        {b.nome}
                      </Link>
                      {b.privado && (
                        <>
                          {' '}
                          <span className="badge text-bg-secondary" title="Privado">
                            <i className="bi bi-lock" aria-label="Privado" />
                          </span>
                        </>
                      )}
                      {b.descricao && <div className="small text-muted">{largura(b.descricao, 90)}</div>}
                      {b.planoTitulo && (
                        <div className="small text-muted">
                          <i className="bi bi-clipboard2-check" aria-hidden="true" /> {b.planoTitulo}
                        </div>
                      )}
                    </td>
                    <td className="small">{Planejamento.ROTULOS_TIPO_QUADRO[b.tipo]}</td>
                    <td className="text-center small">
                      {b.cartoesFeitos}/{b.cartoesTotal}
                    </td>
                    <td className="text-center small">{b.membros}</td>
                    <td className="small">{b.criador || '—'}</td>
                    <td className="small text-muted">{dataHoraBr(b.atualizadoEm)}</td>
                    <td className="text-end text-nowrap">
                      {pd?.configurar && !b.arquivado && (
                        <Link
                          className="btn btn-sm btn-outline-primary"
                          title="Configurar"
                          aria-label={`Configurar: ${b.nome}`}
                          to={`/planejamento/quadros/${b.id}/configurar`}
                        >
                          <i className="bi bi-gear" aria-hidden="true" />
                        </Link>
                      )}{' '}
                      {pd?.arquivarExcluir && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary"
                            title={b.arquivado ? 'Desarquivar' : 'Arquivar'}
                            aria-label={`${b.arquivado ? 'Desarquivar' : 'Arquivar'}: ${b.nome}`}
                            disabled={ocupado}
                            onClick={() => arquivar(b)}
                          >
                            <i className="bi bi-archive" aria-hidden="true" />
                          </button>{' '}
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            title="Excluir"
                            aria-label={`Excluir: ${b.nome}`}
                            onClick={() => setExcluir(b.id)}
                          >
                            <i className="bi bi-trash" aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <ExclusaoQuadro
        quadroId={excluir}
        fechar={() => setExcluir(null)}
        excluido={(r) => {
          setExcluir(null);
          avisar(r.tipo, r.mensagem, '/planejamento/quadros');
          void cliente.invalidateQueries({ queryKey: ['planejamento'] });
          void navegar('/planejamento/quadros');
        }}
      />
    </>
  );
}
