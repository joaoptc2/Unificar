/**
 * Administração › Padronização › Layouts de documentos — a lista de
 * core/controllers/admin_layouts.php (R89, R90, R96). Layouts são do
 * núcleo: valem para Intranet e Documentos, e qualquer módulo que declare
 * o recurso "layouts" dá acesso (o admin global sempre).
 */
import { Link, useOutletContext } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ExclusaoLayoutResposta,
  ListaLayoutsResposta,
  MENSAGENS_LAYOUTS,
  ROTULOS_USO_LAYOUT,
  type ItemListaLayouts,
} from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { orientacaoBr } from '../../formatos';
import { podeLayouts } from '../../permissoes';
import { TITULOS, useTituloDaTela } from '../../titulo';

export function ListaLayouts() {
  const { me } = useOutletContext<ContextoShell>();
  useTituloDaTela(TITULOS.layouts);
  const cliente = useQueryClient();
  const podeVer = podeLayouts(me, 'view');
  const lista = useQuery({
    queryKey: ['layouts', 'lista'],
    queryFn: () => api.get('/layouts', ListaLayoutsResposta),
    enabled: podeVer,
  });

  if (!podeVer) return <PaginaDeErro status={403} mensagem={MENSAGENS_LAYOUTS.semPermissao} />;

  async function excluir(l: ItemListaLayouts) {
    if (!window.confirm(MENSAGENS_LAYOUTS.confirmarExclusao)) return;
    try {
      const r = await api.excluir(`/layouts/${l.id}`, ExclusaoLayoutResposta);
      avisar(r.resultado === 'excluido' ? 'sucesso' : 'aviso', r.mensagem);
    } catch (e) {
      avisar('erro', e instanceof ErroDaApi ? e.message : 'Não foi possível excluir o layout.');
    }
    window.scrollTo(0, 0);
    await cliente.invalidateQueries({ queryKey: ['layouts'] });
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-layout-text-window-reverse me-2" aria-hidden="true" />
          Layouts de documentos
        </h1>
        {podeLayouts(me, 'create') && (
          <Link className="btn btn-primary" to="/admin/layouts/novo">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" />
            Novo layout
          </Link>
        )}
      </div>
      <p className="text-muted small">
        Papel timbrado do hospital: tamanho da página, margens, cabeçalho e rodapé, imagem de fundo, modelo de
        capa e fontes permitidas. Os layouts são usados pelos documentos editados no sistema (Documentos e
        Intranet) e por impressos de outros módulos.
      </p>
      <div className="card">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0 tabela-empilhada">
            <thead>
              <tr>
                <th>Layout</th>
                <th>Página</th>
                <th>Uso</th>
                <th className="text-center">Documentos</th>
                <th className="text-center">Status</th>
                <th className="text-end">
                  <span className="visually-hidden">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lista.isPending && (
                <tr>
                  <td colSpan={6} className="text-center text-muted py-4" role="status">
                    <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
                    Carregando…
                  </td>
                </tr>
              )}
              {lista.isError && (
                <tr>
                  <td colSpan={6} className="text-center text-danger py-4" role="alert">
                    {lista.error instanceof ErroDaApi
                      ? lista.error.message
                      : 'Não foi possível carregar os layouts.'}{' '}
                    <button
                      type="button"
                      className="btn btn-link btn-sm"
                      onClick={() => void lista.refetch()}
                    >
                      Tentar de novo
                    </button>
                  </td>
                </tr>
              )}
              {lista.data?.itens.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center text-muted py-4">
                    {MENSAGENS_LAYOUTS.listaVazia}
                  </td>
                </tr>
              )}
              {lista.data?.itens.map((l) => (
                <tr key={l.id}>
                  <td data-rotulo="Layout">
                    <div className="fw-semibold">
                      {l.nome} {l.padrao && <span className="badge text-bg-primary">padrão</span>}{' '}
                      {l.temFundo && (
                        <span className="badge text-bg-light border" title="Possui imagem de fundo">
                          <i className="bi bi-image" aria-hidden="true" />
                          <span className="visually-hidden">Possui imagem de fundo</span>
                        </span>
                      )}{' '}
                      {l.temModeloCapa && (
                        <span className="badge text-bg-light border" title="Possui modelo de capa">
                          <i className="bi bi-file-earmark-break" aria-hidden="true" />
                          <span className="visually-hidden">Possui modelo de capa</span>
                        </span>
                      )}
                    </div>
                    <div className="small text-muted">{l.descricao ?? ''}</div>
                  </td>
                  <td className="small" data-rotulo="Página">
                    <span className="badge text-bg-light border">{l.tamanhoPagina}</span>{' '}
                    {orientacaoBr(l.orientacao)}
                    <div className="text-muted">
                      margens {l.margens.superior}/{l.margens.direita}/{l.margens.inferior}/
                      {l.margens.esquerda} mm
                    </div>
                  </td>
                  <td className="small" data-rotulo="Uso">
                    {ROTULOS_USO_LAYOUT[l.uso]}
                  </td>
                  <td className="text-center" data-rotulo="Documentos">
                    <span className="badge text-bg-secondary">{l.documentos}</span>
                  </td>
                  <td className="text-center" data-rotulo="Status">
                    {l.ativo ? (
                      <span className="badge text-bg-success">ativo</span>
                    ) : (
                      <span className="badge text-bg-danger">inativo</span>
                    )}
                  </td>
                  <td className="text-end text-nowrap acoes">
                    <Link
                      className="btn btn-sm btn-outline-secondary me-1"
                      title="Pré-visualizar"
                      aria-label={`Pré-visualizar ${l.nome}`}
                      target="_blank"
                      to={`/admin/layouts/${l.id}/previa`}
                    >
                      <i className="bi bi-eye" aria-hidden="true" />
                    </Link>
                    {podeLayouts(me, 'edit') && (
                      <Link
                        className="btn btn-sm btn-outline-primary me-1"
                        title="Editar"
                        aria-label={`Editar ${l.nome}`}
                        to={`/admin/layouts/${l.id}`}
                      >
                        <i className="bi bi-pencil" aria-hidden="true" />
                      </Link>
                    )}
                    {podeLayouts(me, 'delete') && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        title="Excluir"
                        aria-label={`Excluir ${l.nome}`}
                        onClick={() => void excluir(l)}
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
      </div>
    </>
  );
}
