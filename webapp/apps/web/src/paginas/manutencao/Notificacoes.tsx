/**
 * Notificações do módulo — M/pages/notifications.php (MA85–MA87): as 100 da
 * pessoa no módulo (as não lidas primeiro), "Marcar todas como lidas" (só com
 * não lidas), "Limpar lidas" (com a confirmação do PHP) e "Marcar como lida"
 * em cada uma. O link de cada uma é o destino já traduzido pelo servidor
 * (XM15): o link cru gravado nunca chega à tela.
 *
 * DM1 (padrão a confirmar pelo dono): o GET do PHP gravava os avisos
 * "Manutenção Atrasada" e "Estoque Baixo" para quem abria a tela; aqui
 * nenhum GET grava — as mesmas frases aparecem só no quadro "Atenção".
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Manutencao, OkResposta } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { atualizarNotificacoes, dataHoraDaNotificacao, rotaDoDestino } from '../../notificacoes';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CarregandoNoCartao,
  CHAVE,
  FalhaNoCartao,
  M,
  SemPermissao,
  useManutencao,
} from './comum';

const R = Manutencao;

const ICONES: Record<string, string> = {
  warning: 'bi-exclamation-triangle-fill text-warning',
  error: 'bi-x-octagon-fill text-danger',
  success: 'bi-check-circle-fill text-success',
  info: 'bi-info-circle-fill text-info',
};

export function NotificacoesManutencao() {
  const { pode } = useManutencao();
  useTituloDaTela('Notificações');
  const cliente = useQueryClient();
  const [ocupado, setOcupado] = useState(false);
  const consulta = useQuery({
    queryKey: CHAVE.notificacoes,
    queryFn: () => api.get('/manutencao/notificacoes', R.NotificacoesDoModulo),
    enabled: pode('notifications.view'),
  });

  if (!pode('notifications.view')) return <SemPermissao />;

  async function agir(
    fazer: () => Promise<{ mensagem: string; tipo: 'sucesso' | 'erro' | 'info' | 'aviso' } | null>,
  ) {
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await fazer();
      if (r) avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao(
        'erro',
        falha instanceof ErroDaApi ? falha.message : 'Não foi possível concluir a operação. Tente novamente.',
      );
    } finally {
      setOcupado(false);
      // O sino, a tela geral e esta tela: tudo que tem 'notificacoes' na chave.
      await atualizarNotificacoes(cliente);
    }
  }

  const dados = consulta.data;
  const naoLidas = dados?.naoLidas ?? 0;
  const d = dados?.destaques;
  const haDestaques = d && (d.planosAtrasados.length > 0 || d.pecasBaixas.length > 0);

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-bell me-2" aria-hidden="true" />
          Notificações
          {naoLidas > 0 && (
            <span className="badge bg-danger ms-2 fs-6 align-middle">{naoLidas} não lida(s)</span>
          )}
        </h1>
        <div className="d-flex flex-wrap gap-2">
          {naoLidas > 0 && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={ocupado}
              onClick={() =>
                void agir(() => api.post('/manutencao/notificacoes/marcar-todas-lidas', R.MensagemResposta))
              }
            >
              <i className="bi bi-check-all me-1" aria-hidden="true" /> Marcar todas como lidas
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline-danger btn-sm"
            disabled={ocupado}
            onClick={() => {
              if (!window.confirm(M.confirmarLimparLidas)) return;
              void agir(() => api.post('/manutencao/notificacoes/limpar-lidas', R.MensagemResposta));
            }}
          >
            <i className="bi bi-trash me-1" aria-hidden="true" /> Limpar lidas
          </button>
        </div>
      </div>

      {haDestaques && (
        <div className="alert alert-warning" role="status" data-teste="destaques">
          <h2 className="h6 fw-semibold">
            <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" /> Atenção
          </h2>
          <ul className="mb-0 small man-quebra">
            {d.planosAtrasados.map((x, i) => (
              <li key={`p${i}`}>
                <strong>{x.titulo}:</strong> {x.mensagem}
              </li>
            ))}
            {d.planosAtrasadosAlem > 0 && <li>e mais {d.planosAtrasadosAlem}</li>}
            {d.pecasBaixas.map((x, i) => (
              <li key={`e${i}`}>
                <strong>{x.titulo}:</strong> {x.mensagem}
              </li>
            ))}
            {d.pecasBaixasAlem > 0 && <li>e mais {d.pecasBaixasAlem}</li>}
          </ul>
        </div>
      )}

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {consulta.isPending && <CarregandoNoCartao />}
          {consulta.isError && (
            <FalhaNoCartao
              mensagem={
                consulta.error instanceof ErroDaApi
                  ? consulta.error.message
                  : 'Não foi possível carregar as notificações.'
              }
              tentar={() => void consulta.refetch()}
            />
          )}
          {dados && dados.itens.length === 0 && (
            <p className="text-center text-muted py-5 mb-0">
              <i className="bi bi-bell-slash fs-1 d-block mb-2" aria-hidden="true" />
              Nenhuma notificação.
            </p>
          )}
          {dados && dados.itens.length > 0 && (
            <ul className="list-group list-group-flush">
              {dados.itens.map((n) => {
                const rota = rotaDoDestino(n.destino);
                return (
                  <li
                    key={n.id}
                    className={`list-group-item ${n.lida ? '' : 'list-group-item-primary'} d-flex align-items-start gap-3`}
                  >
                    <i
                      className={`bi ${ICONES[n.tipo] ?? 'bi-bell text-secondary'} fs-5 mt-1`}
                      aria-hidden="true"
                    />
                    <div className="flex-grow-1 portal-quebra">
                      <div className="fw-semibold small">
                        {rota && 'tela' in rota ? (
                          <Link to={rota.tela} className="text-decoration-none">
                            {n.titulo}
                          </Link>
                        ) : rota && 'api' in rota ? (
                          <a href={rota.api} className="text-decoration-none">
                            {n.titulo}
                          </a>
                        ) : (
                          n.titulo
                        )}
                        {!n.lida && <span className="visually-hidden"> (não lida)</span>}
                      </div>
                      <div className="text-muted small">{n.mensagem}</div>
                      <small className="text-slate-500">{dataHoraDaNotificacao(n.em)}</small>
                    </div>
                    {!n.lida && (
                      <button
                        type="button"
                        className="btn btn-outline-primary btn-action ms-2"
                        title="Marcar como lida"
                        aria-label={`Marcar como lida: ${n.titulo}`}
                        disabled={ocupado}
                        onClick={() =>
                          void agir(async () => {
                            await api.post(`/manutencao/notificacoes/${n.id}/lida`, OkResposta);
                            return null;
                          })
                        }
                      >
                        <i className="bi bi-check-lg" aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
