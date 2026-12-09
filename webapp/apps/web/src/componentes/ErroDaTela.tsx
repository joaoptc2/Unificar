/**
 * Erro ao montar uma tela (errorElement do React Router) — web-20. Sem ele,
 * a falha ao baixar o pedaço preguiçoso do editor (versão nova publicada,
 * rede caindo, service worker ausente) caía na tela padrão do React Router,
 * em inglês, com a pilha, sem o shell e sem botão nenhum.
 *
 * Pedaço de código que não carrega (import dinâmico): recarrega a página uma
 * vez sozinho — depois de uma publicação, o index.html novo aponta para os
 * pedaços novos. Se continuar falhando, a tela diz o que houve e oferece
 * "Recarregar".
 */
import { useEffect } from 'react';
import { Link, useRouteError } from 'react-router';

const CHAVE = 'unificar:recarregou-por-pedaco';

function ehPedacoQueNaoCarregou(erro: unknown): boolean {
  const msg = erro instanceof Error ? `${erro.name} ${erro.message}` : String(erro);
  return /dynamically imported module|Importing a module script failed|ChunkLoadError|module script/i.test(
    msg,
  );
}

/** Já recarregou por isto há pouco? (sessionStorage pode faltar: navegação privada, bloqueio.) */
function recarregouHaPouco(): boolean {
  try {
    const t = Number(sessionStorage.getItem(CHAVE) ?? '0');
    return Date.now() - t < 30_000;
  } catch {
    return true; // sem como lembrar: não arrisca um laço de recargas
  }
}

function marcarRecarga(): void {
  try {
    sessionStorage.setItem(CHAVE, String(Date.now()));
  } catch {
    // sem armazenamento: recarrega mesmo assim (recarregouHaPouco devolve true na volta)
  }
}

export function ErroDaTela() {
  const erro = useRouteError();
  const pedaco = ehPedacoQueNaoCarregou(erro);
  const recarregarSozinho = pedaco && !recarregouHaPouco();

  useEffect(() => {
    if (!recarregarSozinho) return;
    marcarRecarga();
    window.location.reload();
  }, [recarregarSozinho]);

  if (recarregarSozinho) return null;
  return (
    <div className="text-center py-5" role="alert">
      <div className="display-1 text-secondary">
        <i className="bi bi-exclamation-triangle" aria-hidden="true" />
      </div>
      <h1 className="h3 mt-3">Não foi possível abrir esta tela</h1>
      <p className="text-muted">
        {pedaco
          ? 'Uma parte do sistema não pôde ser carregada (versão nova publicada ou falha de rede). Recarregue a página.'
          : 'Ocorreu um erro inesperado ao montar a tela. Recarregue a página; se continuar, avise o suporte de TI.'}
      </p>
      <div className="d-flex justify-content-center gap-2">
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          <i className="bi bi-arrow-clockwise me-1" aria-hidden="true" /> Recarregar
        </button>
        <Link className="btn btn-outline-secondary" to="/">
          <i className="bi bi-house me-1" aria-hidden="true" /> Início
        </Link>
      </div>
    </div>
  );
}
