/**
 * Histórico de edições — modules/intranet/pages/history.php (R40-R47):
 * versões da mais nova para a mais antiga, a atual em destaque, "Visualizar
 * esta versão" em nova aba e "Restaurar" (history.restore) nas outras.
 */
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { vazioPhp } from '@unificar/documentos/layout';
import { HistoricoResposta, MENSAGENS_INTRANET, RestauracaoResposta } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar, VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar, PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import { dataHoraBr } from '../../formatos';
import { useIntranet } from './AreaDaIntranet';
import { TITULOS, useTituloDaTela } from '../../titulo';

export function Historico() {
  const { pode } = useIntranet();
  const id = Number(useParams().id);
  useTituloDaTela(TITULOS.historico);
  const cliente = useQueryClient();
  const valido = Number.isInteger(id) && id > 0;

  const consulta = useQuery({
    queryKey: ['intranet', 'historico', id],
    queryFn: () => api.get(`/intranet/documentos/${id}/historico`, HistoricoResposta),
    enabled: pode('history.view') && valido,
    retry: false,
  });

  if (!pode('history.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  // R40: documento inexistente → aviso de erro e volta à lista.
  if (!valido || (consulta.error instanceof ErroDaApi && consulta.error.status === 404)) {
    return (
      <VoltarComAviso
        tipo="erro"
        texto={MENSAGENS_INTRANET.documentoNaoEncontrado}
        para="/intranet/documentos"
      />
    );
  }
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  if (consulta.isPending) return <Carregando />;

  const { documento: doc, versoes } = consulta.data;

  async function restaurar(versao: number) {
    if (!window.confirm(MENSAGENS_INTRANET.confirmarRestauracao(versao))) return;
    try {
      const r = await api.post(`/intranet/documentos/${id}/versoes/${versao}/restaurar`, RestauracaoResposta);
      if (r.restaurado) avisar('sucesso', r.mensagem);
    } catch (e) {
      avisar('erro', e instanceof ErroDaApi ? e.message : 'Não foi possível restaurar a versão.');
    }
    window.scrollTo(0, 0);
    await cliente.invalidateQueries({ queryKey: ['intranet'] });
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0 text-break">
          <i className="bi bi-clock-history me-2" aria-hidden="true" />
          Histórico — {doc.titulo}
        </h1>
        <div className="d-flex gap-2">
          {pode('documents.edit') && (
            <Link className="btn btn-outline-primary btn-sm" to={`/intranet/editor/${doc.id}`}>
              <i className="bi bi-pencil me-1" aria-hidden="true" />
              Editar
            </Link>
          )}
          <Link className="btn btn-outline-secondary btn-sm" to="/intranet/documentos">
            Voltar
          </Link>
        </div>
      </div>

      <div className="card">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0 tabela-empilhada">
            <thead>
              <tr>
                <th className="text-center">Versão</th>
                <th>O que mudou</th>
                <th>Layout / capa / fonte</th>
                <th>Autor</th>
                <th>Quando</th>
                <th className="text-end">
                  <span className="visually-hidden">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {versoes.map((v) => {
                const atual = v.versao === doc.versaoAtual;
                const fonte = `${v.fonte ?? ''} ${v.tamanho ?? ''}`.trim();
                return (
                  <tr key={v.versao} className={atual ? 'table-primary' : ''}>
                    <td className="text-center" data-rotulo="Versão">
                      <span className={`badge ${atual ? 'text-bg-primary' : 'text-bg-light border'}`}>
                        v{v.versao}
                      </span>
                      {atual && <div className="small text-muted">atual</div>}
                    </td>
                    <td data-rotulo="O que mudou">
                      <div className="fw-semibold small">{v.titulo}</div>
                      <div className="small text-muted">{v.nota ?? '—'}</div>
                    </td>
                    <td className="small text-muted" data-rotulo="Layout / capa / fonte">
                      {v.layoutNome ?? 'Layout padrão'}
                      {/* history.php:103-104 usa !empty(): "0" conta como vazio (fid-05) */}
                      {!vazioPhp(v.capaNome) && (
                        <>
                          <br />
                          <i className="bi bi-file-earmark-break me-1" aria-hidden="true" />
                          capa: {v.capaNome}
                        </>
                      )}
                      {(!vazioPhp(v.fonte) || !vazioPhp(v.tamanho)) && (
                        <>
                          <br />
                          <i className="bi bi-fonts me-1" aria-hidden="true" />
                          {fonte}
                        </>
                      )}
                    </td>
                    <td className="small" data-rotulo="Autor">
                      {v.autor ?? '—'}
                    </td>
                    <td className="small text-muted" data-rotulo="Quando">
                      {dataHoraBr(v.criadoEm)}
                    </td>
                    <td className="text-end text-nowrap acoes">
                      <Link
                        className="btn btn-sm btn-outline-secondary me-1"
                        title="Visualizar esta versão"
                        aria-label={`Visualizar a versão v${v.versao}`}
                        target="_blank"
                        to={`/intranet/documentos/${doc.id}/ver?v=${v.versao}`}
                      >
                        <i className="bi bi-eye" aria-hidden="true" />
                      </Link>
                      {!atual && pode('history.restore') && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-warning"
                          title="Restaurar"
                          aria-label={`Restaurar a versão v${v.versao}`}
                          onClick={() => void restaurar(v.versao)}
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
    </>
  );
}
