/**
 * Estados comuns das telas: carregando, falha ao carregar e as páginas de
 * erro no formato da Layout::renderError do PHP ("Acesso negado",
 * "Página não encontrada", "Erro interno" + botão Início).
 */
import { Link } from 'react-router';
import { ErroDaApi } from '../api';

export function Carregando({ texto = 'Carregando…' }: { texto?: string }) {
  return (
    <div className="d-flex align-items-center gap-2 text-muted py-4" role="status">
      <span className="spinner-border spinner-border-sm" aria-hidden="true" />
      <span>{texto}</span>
    </div>
  );
}

const TITULOS: Record<number, string> = {
  403: 'Acesso negado',
  404: 'Página não encontrada',
  500: 'Erro interno',
};

/** Layout::renderError dentro do shell. */
export function PaginaDeErro({ status, mensagem }: { status: number; mensagem: string }) {
  const titulo = TITULOS[status] ?? (status ? `Erro ${status}` : 'Sem conexão');
  return (
    <div className="text-center py-5">
      <div className="display-1 text-secondary">
        <i className="bi bi-shield-lock" aria-hidden="true" />
      </div>
      <h1 className="h3 mt-3">{titulo}</h1>
      <p className="text-muted">{mensagem}</p>
      <Link className="btn btn-primary" to="/">
        <i className="bi bi-house me-1" aria-hidden="true" /> Início
      </Link>
    </div>
  );
}

/** Falha de uma consulta: página de erro com o status e o texto da API. */
export function FalhaAoCarregar({ erro }: { erro: unknown }) {
  if (erro instanceof ErroDaApi) return <PaginaDeErro status={erro.status} mensagem={erro.message} />;
  return <PaginaDeErro status={500} mensagem="Não foi possível carregar a página. Tente novamente." />;
}

/** Recusa da tela (o core_require do PHP). */
export const SEM_PERMISSAO = 'Você não tem permissão para esta ação. Solicite ao administrador.';
