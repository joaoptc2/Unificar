/**
 * Tela geral de notificações — core_auth_render_notifications do PHP
 * (core/controllers/auth.php:776-814; docs/porte-nucleo.md NC11): as 200
 * últimas da pessoa, de todos os módulos, com o selo do módulo (ou
 * "portal"), o título, a data e a mensagem; não lida em negrito; sem menu
 * lateral de módulo.
 *
 *  - Abrir (NC9, XN1) marca como lida pelo servidor e só segue para rota
 *    interna; sem rota (sem link, ou de módulo ainda não portado), fica aqui
 *    com o aviso "Esta notificação não tem um endereço no sistema.".
 *  - "Marcar todas como lidas" é POST com CSRF e a tela continua aqui (XN2).
 *  - Nem esta tela nem o sino removem notificações: remover existe só nas
 *    telas dos módulos (Documentos), restrito à pessoa e ao módulo (NC11).
 *  - Durante o pedido, os botões ficam com aria-disabled (não `disabled`):
 *    um botão desabilitado perde o foco para o <body> e o leitor de tela não
 *    diz nada (web1-05); quem fica na tela continua com o foco onde estava.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Nucleo } from '@unificar/shared';
import { api, ErroDaApi } from '../api';
import { avisar } from '../avisos';
import { useAbrirNotificacao } from '../componentes/Sino';
import { Carregando, FalhaAoCarregar } from '../componentes/Estados';
import { CHAVE_NOTIFICACOES, dataHoraDaNotificacao, marcarTodasComoLidas } from '../notificacoes';
import { useTituloDaTela } from '../titulo';

const M = Nucleo.MENSAGENS_NUCLEO;

export function Notificacoes() {
  useTituloDaTela(M.notificacoes);
  const cliente = useQueryClient();
  const abrir = useAbrirNotificacao();
  const [ocupado, setOcupado] = useState<number | 'todas' | null>(null);
  const lista = useQuery({
    queryKey: [...CHAVE_NOTIFICACOES, 'geral'],
    queryFn: () => api.get('/notificacoes', Nucleo.ListaNotificacoesGeral),
  });

  async function marcarTodas() {
    if (ocupado !== null) return;
    setOcupado('todas');
    try {
      await marcarTodasComoLidas(cliente);
    } catch (e) {
      avisar('erro', e instanceof ErroDaApi ? e.message : 'Não foi possível marcar as notificações.');
    } finally {
      setOcupado(null);
    }
  }

  async function abrirItem(id: number) {
    if (ocupado !== null) return;
    setOcupado(id);
    try {
      await abrir(id);
    } finally {
      setOcupado(null);
    }
  }

  if (lista.isError && !lista.data) return <FalhaAoCarregar erro={lista.error} />;

  const itens = lista.data?.itens ?? [];
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-bell me-2" aria-hidden="true" />
          {M.notificacoes}
        </h1>
        <button
          type="button"
          className={`btn btn-sm btn-outline-secondary${ocupado === 'todas' ? ' disabled' : ''}`}
          aria-disabled={ocupado !== null}
          onClick={() => void marcarTodas()}
        >
          <i className="bi bi-check2-all me-1" aria-hidden="true" />
          {M.marcarTodasComoLidas}
        </button>
      </div>
      <div className="card">
        {lista.isPending ? (
          <div className="px-3">
            <Carregando />
          </div>
        ) : (
          <div className="list-group list-group-flush" data-teste="lista-de-notificacoes">
            {itens.length === 0 && (
              <div className="list-group-item text-muted text-center py-4">{M.nenhumaNotificacao}</div>
            )}
            {itens.map((n) => (
              <button
                key={n.id}
                type="button"
                className={`list-group-item list-group-item-action${n.lida ? '' : ' fw-semibold'}`}
                aria-disabled={ocupado === n.id}
                onClick={() => void abrirItem(n.id)}
              >
                <span className="d-flex justify-content-between gap-2">
                  <span className="portal-quebra">
                    <span className="badge text-bg-light border me-1">{n.modulo || M.seloSemModulo}</span>{' '}
                    {n.titulo}
                    {!n.lida && <span className="visually-hidden"> (não lida)</span>}
                  </span>
                  <small className="text-muted text-nowrap">{dataHoraDaNotificacao(n.em)}</small>
                </span>
                {n.mensagem && (
                  <span className="d-block small text-muted fw-normal mt-1 portal-quebra">{n.mensagem}</span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
