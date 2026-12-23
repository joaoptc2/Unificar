/**
 * Confirmação da exclusão física de um quadro (PL79, XPL17; padrão a
 * confirmar pelo dono, D4): o PHP só perguntava "Excluir o quadro e todos os
 * cartões?"; aqui a janela diz o que será apagado de vez (colunas, cartões,
 * comentários e membros, de GET /quadros/:id/exclusao) e a exclusão só sai
 * com `confirmar: true`.
 */
import { useEffect, useState } from 'react';
import { Planejamento } from '@unificar/shared';
import { api } from '../../api';
import { Janela } from '../../componentes/Janela';
import { M, mensagemDoErro } from './comum';

export function ExclusaoQuadro({
  quadroId,
  fechar,
  excluido,
}: {
  quadroId: number | null;
  fechar: () => void;
  /** Depois de excluir: o aviso do servidor ("Quadro excluído."). */
  excluido: (r: Planejamento.AvisoResposta) => void;
}) {
  const [resumo, setResumo] = useState<Planejamento.ExclusaoQuadroResumo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    setResumo(null);
    setErro(null);
    if (quadroId === null) return;
    let vivo = true;
    api
      .get(`/planejamento/quadros/${quadroId}/exclusao`, Planejamento.ExclusaoQuadroResumo)
      .then((r) => vivo && setResumo(r))
      .catch((e: unknown) => vivo && setErro(mensagemDoErro(e)));
    return () => {
      vivo = false;
    };
  }, [quadroId]);

  async function excluir() {
    if (quadroId === null) return;
    setOcupado(true);
    try {
      const r = await api.excluir(`/planejamento/quadros/${quadroId}`, Planejamento.AvisoResposta, {
        confirmar: true,
      });
      excluido(r);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Janela titulo="Excluir quadro" aberta={quadroId !== null} fechar={fechar}>
      {() => (
        <>
          <div className="modal-body">
            {erro && (
              <div className="alert alert-danger" role="alert">
                {erro}
              </div>
            )}
            {!resumo && !erro && <p className="text-muted mb-0">Carregando…</p>}
            {resumo && (
              <>
                <p className="fw-semibold">{M.confirmarExcluirQuadro}</p>
                <p className="mb-1">
                  O quadro <strong>{resumo.nome}</strong> será apagado de vez, com:
                </p>
                <ul className="mb-2" data-teste="o-que-sera-apagado">
                  <li>{resumo.colunas} coluna(s)</li>
                  <li>{resumo.cartoes} cartão(ões)</li>
                  <li>{resumo.comentarios} comentário(s)</li>
                  <li>{resumo.membros} membro(s)</li>
                </ul>
                <p className="small text-danger mb-0">
                  <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
                  Esta exclusão não pode ser desfeita. Para guardar o quadro sem uso, prefira Arquivar.
                </p>
              </>
            )}
          </div>
          <div className="modal-footer py-2">
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={fechar}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={!resumo || ocupado}
              onClick={() => void excluir()}
            >
              <i className="bi bi-trash me-1" aria-hidden="true" />
              Excluir definitivamente
            </button>
          </div>
        </>
      )}
    </Janela>
  );
}
