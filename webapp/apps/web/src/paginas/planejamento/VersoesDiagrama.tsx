/**
 * Versões de um diagrama — pages/diagrams.php:738-802 (PL126, PL130): a
 * lista por versão (nota, título quando diferente do atual, data, autor e
 * tamanho "N,N KB"), "atual", ver uma versão (?v), baixar o SVG dela e
 * restaurar (uma versão nova, com o título atual).
 */
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { avisar, VoltarComAviso } from '../../avisos';
import { Carregando } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { dataHoraBr, M, mensagemDoErro, SemPermissao, usePlanejamento } from './comum';
import { DesenhoDoDiagrama } from './desenho';
import { RecusaDoDiagrama, useDiagrama } from './VerDiagrama';

/** number_format($bytes / 1024, 1, ',', '.'). */
function kb(bytes: number): string {
  const [i, d] = (bytes / 1024).toFixed(1).split('.') as [string, string];
  return `${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
}

export function VersoesDiagrama() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const v = Number(params.get('v') ?? 0) || 0;
  const { pode } = usePlanejamento();
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const versoes = useQuery({
    queryKey: ['planejamento', 'diagrama-versoes', id],
    queryFn: () => api.get(`/planejamento/diagramas/${id}/versoes`, Planejamento.ListaVersoesResposta),
    enabled: pode('diagrams.view'),
    retry: false,
  });
  const atual = useDiagrama(id, pode('diagrams.view') && v === 0);
  const escolhida = useQuery({
    queryKey: ['planejamento', 'diagrama-versao', id, v],
    queryFn: () => api.get(`/planejamento/diagramas/${id}/versoes/${v}`, Planejamento.VersaoDiagramaResposta),
    enabled: pode('diagrams.view') && v > 0,
    retry: false,
  });
  useTituloDaTela(versoes.data ? `Versões — ${versoes.data.titulo}` : 'Versões');
  if (!pode('diagrams.view')) return <SemPermissao />;
  if (versoes.isError) return <RecusaDoDiagrama erro={versoes.error} />;
  if (v > 0 && escolhida.error instanceof ErroDaApi && escolhida.error.status === 404)
    return (
      <VoltarComAviso
        tipo="erro"
        texto={M.versaoNaoEncontrada}
        para={`/planejamento/diagramas/${id}/versoes`}
      />
    );
  if (versoes.isPending) return <Carregando />;
  const l = versoes.data;
  const dados = v > 0 ? escolhida.data?.dados : atual.data?.dados;

  async function restaurar(versao: number) {
    if (!window.confirm(M.confirmarRestaurar(versao))) return;
    try {
      const r = await api.post(`/planejamento/diagramas/${id}/restaurar`, Planejamento.AvisoResposta, {
        versao,
      });
      await cliente.invalidateQueries({ queryKey: ['planejamento'] });
      avisar(r.tipo, r.mensagem, `/planejamento/diagramas/${id}/versoes`);
      await navegar(`/planejamento/diagramas/${id}/versoes`);
    } catch (e) {
      avisar('erro', mensagemDoErro(e));
    }
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-clock-history me-2" aria-hidden="true" />
          Versões — {l.titulo} <span className="badge text-bg-secondary">atual v{l.versaoAtual}</span>
        </h1>
        <div className="d-flex gap-1 flex-wrap">
          <Link className="btn btn-sm btn-outline-secondary" to={`/planejamento/diagramas/${id}`}>
            <i className="bi bi-eye me-1" aria-hidden="true" />
            Visualizar
          </Link>
          {pode('diagrams.edit') && (
            <Link className="btn btn-sm btn-primary" to={`/planejamento/diagramas/${id}/editar`}>
              <i className="bi bi-pencil me-1" aria-hidden="true" />
              Editar
            </Link>
          )}
          <Link className="btn btn-sm btn-outline-secondary" to="/planejamento/diagramas">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" />
            Voltar
          </Link>
        </div>
      </div>
      <div className="row g-3">
        <div className="col-lg-4">
          <div className="card">
            <div className="table-responsive">
              <table className="table table-sm table-hover align-middle mb-0">
                <thead>
                  <tr>
                    <th>Versão</th>
                    <th>Quando / quem</th>
                    <th className="text-end">
                      <span className="visually-hidden">Operações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {l.versoes.length === 0 && (
                    <tr>
                      <td colSpan={3} className="text-center text-muted py-3">
                        {M.nenhumaVersao}
                      </td>
                    </tr>
                  )}
                  {l.versoes.map((x) => {
                    const ehAtual = x.versao === l.versaoAtual;
                    return (
                      <tr key={x.versao} className={v === x.versao ? 'table-primary' : ''}>
                        <td>
                          <Link
                            className="fw-semibold text-decoration-none"
                            to={`/planejamento/diagramas/${id}/versoes?v=${x.versao}`}
                            aria-current={v === x.versao ? 'true' : undefined}
                          >
                            v{x.versao}
                          </Link>
                          {ehAtual && <span className="badge text-bg-success ms-1">atual</span>}
                          {x.nota && <div className="small text-muted">{x.nota}</div>}
                          {x.titulo !== l.titulo && (
                            <div className="small text-muted fst-italic">{x.titulo}</div>
                          )}
                        </td>
                        <td className="small text-muted">
                          {dataHoraBr(x.criadoEm)}
                          <br />
                          {x.autor || '—'} · {kb(x.bytes)} KB
                        </td>
                        <td className="text-end text-nowrap">
                          {l.pode.exportar && (
                            <a
                              className="btn btn-sm btn-outline-secondary"
                              title="Baixar SVG desta versão"
                              aria-label={`Baixar SVG da versão ${x.versao}`}
                              href={`${PREFIXO_API}/planejamento/diagramas/${id}/exportar?formato=svg&v=${x.versao}`}
                              download
                            >
                              <i className="bi bi-download" aria-hidden="true" />
                            </a>
                          )}{' '}
                          {l.pode.restaurar && !ehAtual && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary"
                              title="Restaurar esta versão"
                              aria-label={`Restaurar a versão ${x.versao}`}
                              onClick={() => void restaurar(x.versao)}
                            >
                              <i className="bi bi-arrow-counterclockwise" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div className="col-lg-8">
          <div className="small text-muted mb-1">
            {v > 0 && escolhida.data
              ? `Versão ${escolhida.data.versao.versao} — ${dataHoraBr(escolhida.data.versao.criadoEm)}`
              : `Versão atual (v${l.versaoAtual})`}
          </div>
          <div className="pdg-view">
            {dados ? (
              <DesenhoDoDiagrama
                dados={dados}
                opcoes={{ fit: true, width: '100%', height: '100%', links: false, id: 'pdv' }}
                rotulo={`Diagrama, ${v > 0 ? `versão ${v}` : 'versão atual'}`}
              />
            ) : (
              <Carregando />
            )}
          </div>
        </div>
      </div>
    </>
  );
}
