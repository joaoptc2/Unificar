/**
 * Notificações do módulo — M/views/notifications/index.php (D117–D120): só as
 * da pessoa com module = 'documentos' (as que o cron do PHP grava), abas
 * Todas / Não lidas / Lidas, 20 por página, "Marcar como lida", "Remover"
 * (com a confirmação do PHP) e "Marcar todas como lidas". O link gravado pelo
 * cron não aparece (como no PHP).
 */
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos, OkResposta } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisarDocumentos } from '../../avisos';
import { atualizarNotificacoes } from '../../notificacoes';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, FalhaNaLista, M, Paginacao, dataHoraBr } from './comum';

const ICONES: Record<string, string> = {
  document_expiring: 'bi-exclamation-triangle text-warning',
  document_expired: 'bi-x-circle text-danger',
  info: 'bi-info-circle text-info',
  success: 'bi-check-circle text-success',
  warning: 'bi-exclamation-triangle text-warning',
  danger: 'bi-x-circle text-danger',
};

const ABAS = [
  ['all', 'Todas'],
  ['unread', 'Não lidas'],
  ['read', 'Lidas'],
] as const;

export function Notificacoes() {
  useTituloDaTela('Notificações');
  const [params] = useSearchParams();
  const filtroUrl = params.get('filtro') ?? 'all';
  // notifications_index: outro valor = todas (a aba "Todas" acesa).
  const filtro = ABAS.some(([v]) => v === filtroUrl) ? filtroUrl : 'all';
  const pagina = params.get('pagina') ?? '1';
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const [ocupado, setOcupado] = useState<string | null>(null);

  const qs = new URLSearchParams({ filtro: filtroUrl, pagina }).toString();
  const lista = useQuery({
    queryKey: [...CHAVE, 'notificacoes', qs],
    queryFn: () => api.get(`/documentos/notificacoes?${qs}`, Documentos.ListaNotificacoesResposta),
    placeholderData: keepPreviousData,
  });

  // As listas do módulo e o sino do topo (o `PortalNotificacoes.atualizar()`
  // do assets/documentos/app.js): o contador do topo agora é o do sino unificado.
  async function depois() {
    await atualizarNotificacoes(cliente);
  }

  async function marcarTodas() {
    setOcupado('todas');
    try {
      const r = await api.post('/documentos/notificacoes/marcar-todas-lidas', Documentos.MensagemResposta);
      avisarDocumentos(r.tipo, r.mensagem, '/documentos/notificacoes');
      await navegar('/documentos/notificacoes');
    } catch (e) {
      avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : M.erroAtualizarNotificacoes);
    } finally {
      setOcupado(null);
      await depois();
    }
  }

  async function marcarLida(id: number) {
    setOcupado(`l${id}`);
    try {
      await api.post(`/documentos/notificacoes/${id}/lida`, OkResposta);
      // D118: sem aviso; volta à lista sem filtro.
      await navegar('/documentos/notificacoes');
    } catch (e) {
      avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : M.erroAtualizarNotificacoes);
    } finally {
      setOcupado(null);
      await depois();
    }
  }

  async function remover(id: number) {
    if (!window.confirm(M.confirmarRemoverNotificacao)) return;
    setOcupado(`r${id}`);
    try {
      await api.excluir(`/documentos/notificacoes/${id}`, OkResposta);
      await navegar('/documentos/notificacoes');
    } catch (e) {
      avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : M.erroAtualizarNotificacoes);
    } finally {
      setOcupado(null);
      await depois();
    }
  }

  const dados = lista.data;
  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-bell me-2" aria-hidden="true" />
          Notificações
        </h1>
        <div className="d-flex gap-2">
          <button
            type="button"
            className="btn btn-outline-primary btn-sm"
            disabled={ocupado !== null}
            onClick={() => void marcarTodas()}
          >
            <i className="bi bi-check2-all me-1" aria-hidden="true" />
            Marcar todas como lidas
          </button>
        </div>
      </div>

      <div className="mb-3">
        <div className="btn-group btn-group-sm" role="group" aria-label="Filtrar notificações">
          {ABAS.map(([v, rotulo]) => (
            <Link
              key={v}
              to={`/documentos/notificacoes?filtro=${v}`}
              className={`btn ${filtro === v ? 'btn-primary' : 'btn-outline-primary'}`}
              aria-current={filtro === v ? 'page' : undefined}
            >
              {rotulo}
            </Link>
          ))}
        </div>
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending && (
            <div className="text-center text-muted py-5" role="status">
              <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
              Carregando…
            </div>
          )}
          {lista.isError && (
            <FalhaNaLista
              mensagem={
                lista.error instanceof ErroDaApi
                  ? lista.error.message
                  : 'Não foi possível carregar as notificações.'
              }
              tentar={() => void lista.refetch()}
            />
          )}
          {dados && dados.itens.length === 0 && (
            <div className="text-center py-5">
              <i className="bi bi-bell-slash display-1 text-muted" aria-hidden="true" />
              <p className="text-muted mt-2">{M.notificacoesVazia}</p>
            </div>
          )}
          {dados && dados.itens.length > 0 && (
            <>
              <ul className="list-group list-group-flush">
                {dados.itens.map((n) => (
                  <li key={n.id} className={`list-group-item${n.lida ? '' : ' bg-light'}`}>
                    <div className="d-flex align-items-start">
                      <i
                        className={`bi ${ICONES[n.tipo ?? ''] ?? 'bi-bell text-primary'} fs-5 me-3 mt-1`}
                        aria-hidden="true"
                      />
                      <div className="flex-grow-1 doc-quebra">
                        <div className="d-flex flex-wrap justify-content-between gap-1">
                          <h2 className={`h6 mb-1 small${n.lida ? '' : ' fw-bold'}`}>
                            {n.titulo}
                            {!n.lida && <span className="visually-hidden"> (não lida)</span>}
                          </h2>
                          <small className="text-muted">{dataHoraBr(n.em)}</small>
                        </div>
                        <p className="mb-1 small text-muted">{n.mensagem}</p>
                        <div className="d-flex gap-2">
                          {!n.lida && (
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-action"
                              disabled={ocupado !== null}
                              onClick={() => void marcarLida(n.id)}
                            >
                              <i className="bi bi-check me-1" aria-hidden="true" />
                              Marcar como lida
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-action"
                            disabled={ocupado !== null}
                            onClick={() => void remover(n.id)}
                          >
                            <i className="bi bi-trash me-1" aria-hidden="true" />
                            Remover
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              {dados.paginacao.paginas > 1 && (
                <div className="card-footer bg-transparent">
                  <Paginacao paginacao={dados.paginacao} rotulo="Páginas de notificações" />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
