/**
 * Lista de documentos — modules/intranet/pages/documents.php (R9-R17):
 * busca no título, filtro de status, até 300 documentos por atualização
 * mais recente, ações por permissão e a exclusão com confirmação.
 */
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { vazioPhp } from '@unificar/documentos/layout';
import {
  ExclusaoDocumentoResposta,
  ListaDocumentosResposta,
  MENSAGENS_INTRANET,
  type ItemListaDocumentos,
} from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { BotaoCopiar } from '../../componentes/BotaoCopiar';
import { PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import { dataHoraBr, orientacaoBr } from '../../formatos';
import { useIntranet } from './AreaDaIntranet';
import { mensagemDoErro, useBaixarPdf } from './pdf';
import { TITULOS, useTituloDaTela } from '../../titulo';

export function Documentos() {
  const { pode } = useIntranet();
  useTituloDaTela(TITULOS.documentos);
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const [busca, setBusca] = useState(q);
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const pdf = useBaixarPdf();

  const lista = useQuery({
    queryKey: ['intranet', 'documentos', q, status],
    queryFn: () =>
      api.get(
        `/intranet/documentos?${new URLSearchParams({ q, status }).toString()}`,
        ListaDocumentosResposta,
      ),
    enabled: pode('documents.view'),
    // Ao filtrar, a lista anterior fica na tela até a nova chegar (sem piscar "Carregando").
    placeholderData: keepPreviousData,
  });

  if (!pode('documents.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;

  function filtrar(novoStatus = status) {
    const p = new URLSearchParams();
    if (busca !== '') p.set('q', busca);
    if (novoStatus !== '') p.set('status', novoStatus);
    setParams(p);
  }

  function enviarBusca(e: FormEvent) {
    e.preventDefault();
    filtrar();
  }

  async function excluir(d: ItemListaDocumentos) {
    if (!window.confirm(MENSAGENS_INTRANET.confirmarExclusao)) return;
    try {
      const r = await api.excluir(`/intranet/documentos/${d.id}`, ExclusaoDocumentoResposta);
      // R17: volta à lista SEM os filtros; documento inexistente não tem aviso.
      if (r.mensagem) avisar('sucesso', r.mensagem, '/intranet/documentos');
      setBusca('');
      await navegar('/intranet/documentos');
    } catch (e) {
      avisar('erro', e instanceof ErroDaApi ? e.message : 'Não foi possível excluir o documento.');
    }
    await cliente.invalidateQueries({ queryKey: ['intranet'] });
  }

  async function baixarPdf(d: ItemListaDocumentos) {
    try {
      await pdf.baixar(d.id);
    } catch (e) {
      avisar('erro', mensagemDoErro(e));
    }
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-files me-2" aria-hidden="true" />
          Documentos da Intranet
        </h1>
        {pode('documents.create') && (
          <Link className="btn btn-primary" to="/intranet/editor">
            <i className="bi bi-file-earmark-plus me-1" aria-hidden="true" />
            Novo documento
          </Link>
        )}
      </div>

      <form className="row g-2 mb-3" role="search" onSubmit={enviarBusca}>
        <div className="col-12 col-sm-auto">
          <input
            className="form-control"
            name="q"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por título"
            aria-label="Buscar por título"
          />
        </div>
        <div className="col col-sm-auto">
          <select
            className="form-select"
            name="status"
            aria-label="Status"
            value={status === 'draft' || status === 'published' ? status : ''}
            onChange={(e) => filtrar(e.target.value)}
          >
            <option value="">Todos os status</option>
            <option value="draft">Rascunho</option>
            <option value="published">Publicado</option>
          </select>
        </div>
        <div className="col-auto">
          <button className="btn btn-outline-secondary" aria-label="Buscar" title="Buscar">
            <i className="bi bi-search" aria-hidden="true" />
          </button>
        </div>
      </form>

      <div className="card">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0 tabela-empilhada">
            <thead>
              <tr>
                <th>Título</th>
                <th>Layout</th>
                <th className="text-center">Status</th>
                <th className="text-center">Versão</th>
                <th>Atualização</th>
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
                      : 'Não foi possível carregar os documentos.'}{' '}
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
                    {MENSAGENS_INTRANET.listaVazia}
                  </td>
                </tr>
              )}
              {lista.data?.itens.map((d) => (
                <tr key={d.id}>
                  <td data-rotulo="Título">
                    <Link
                      className="fw-semibold text-decoration-none"
                      to={`/intranet/documentos/${d.id}/ver`}
                    >
                      {d.titulo}
                    </Link>{' '}
                    {d.publico && (
                      <span className="badge text-bg-info" title="Possui cópia pública">
                        <i className="bi bi-globe2" aria-hidden="true" /> pública
                      </span>
                    )}
                  </td>
                  <td className="small text-muted" data-rotulo="Layout">
                    {d.layout?.nome ?? '—'}{' '}
                    {/* documents.php:101 testa o nome como verdadeiro: o layout "0" fica sem o selo (fid-05) */}
                    {d.layout && !vazioPhp(d.layout.nome) && (
                      <span className="badge text-bg-light border">
                        {d.layout.tamanhoPagina} {orientacaoBr(d.layout.orientacao)}
                      </span>
                    )}
                  </td>
                  <td className="text-center" data-rotulo="Status">
                    {d.status === 'published' ? (
                      <span className="badge text-bg-success">publicado</span>
                    ) : (
                      <span className="badge text-bg-secondary">rascunho</span>
                    )}
                  </td>
                  <td className="text-center" data-rotulo="Versão">
                    <span className="badge text-bg-light border">v{d.versaoAtual}</span>
                  </td>
                  <td className="small text-muted" data-rotulo="Atualização">
                    {dataHoraBr(d.atualizadoEm)}
                    <br />
                    por {d.atualizadoPor ?? '—'}
                  </td>
                  <td className="text-end text-nowrap acoes">
                    {d.publico && d.linkPublico && (
                      <BotaoCopiar
                        texto={d.linkPublico}
                        className="btn btn-sm btn-outline-info me-1"
                        icone="bi-link-45deg"
                        rotulo="Copiar link público"
                      />
                    )}
                    {pode('documents.export') && (
                      <>
                        <Link
                          className="btn btn-sm btn-outline-secondary me-1"
                          title="Exportar PDF"
                          aria-label="Exportar PDF"
                          target="_blank"
                          to={`/intranet/documentos/${d.id}/imprimir`}
                        >
                          <i className="bi bi-filetype-pdf" aria-hidden="true" />
                        </Link>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary me-1"
                          title="Baixar PDF"
                          aria-label="Baixar PDF"
                          disabled={pdf.baixando === d.id}
                          onClick={() => void baixarPdf(d)}
                        >
                          {pdf.baixando === d.id ? (
                            <span className="spinner-border spinner-border-sm" aria-hidden="true" />
                          ) : (
                            <i className="bi bi-file-earmark-arrow-down" aria-hidden="true" />
                          )}
                        </button>
                      </>
                    )}
                    {pode('history.view') && (
                      <Link
                        className="btn btn-sm btn-outline-secondary me-1"
                        title="Histórico de edições"
                        aria-label="Histórico de edições"
                        to={`/intranet/documentos/${d.id}/historico`}
                      >
                        <i className="bi bi-clock-history" aria-hidden="true" />
                      </Link>
                    )}
                    {pode('documents.edit') && (
                      <Link
                        className="btn btn-sm btn-outline-primary me-1"
                        title="Editar"
                        aria-label="Editar"
                        to={`/intranet/editor/${d.id}`}
                      >
                        <i className="bi bi-pencil" aria-hidden="true" />
                      </Link>
                    )}
                    {pode('documents.delete') && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        title="Excluir"
                        aria-label="Excluir"
                        onClick={() => void excluir(d)}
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
