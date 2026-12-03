/**
 * Página 404 dentro do shell, no formato da Layout::renderError do PHP.
 */
import { Link } from 'react-router';

export function NaoEncontrada() {
  return (
    <div className="text-center py-5">
      <div className="display-1 text-secondary">
        <i className="bi bi-signpost-split" aria-hidden="true" />
      </div>
      <h1 className="h3 mt-3">Página não encontrada</h1>
      <p className="text-muted">
        O endereço não existe ou ainda não foi migrado para esta versão do sistema.
      </p>
      <Link className="btn btn-primary" to="/">
        <i className="bi bi-house me-1" aria-hidden="true" /> Início
      </Link>
    </div>
  );
}
