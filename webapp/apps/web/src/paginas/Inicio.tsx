/**
 * Página inicial: saudação e os módulos da pessoa em cartões — o portal do
 * PHP (core_auth_render_portal) no formato padrão "cartões com descrição".
 */
import type { ReactNode } from 'react';
import { Link, useOutletContext } from 'react-router';
import type { ModuloNoMenu } from '@unificar/shared';
import type { ContextoShell } from '../componentes/Shell';

function Cartao({ m, children }: { m: ModuloNoMenu; children: ReactNode }) {
  const classe = 'card portal-module-card h-100';
  return m.migrado ? (
    <Link className={classe} to={m.url}>
      {children}
    </Link>
  ) : (
    <a className={classe} href={m.url}>
      {children}
    </a>
  );
}

export function Inicio() {
  const { me } = useOutletContext<ContextoShell>();
  const primeiro = me.usuario.nome.trim().split(' ')[0] ?? '';

  return (
    <>
      <div className="mb-4">
        <h1 className="h4 mb-1">Olá, {primeiro} 👋</h1>
        <p className="text-muted mb-0">Escolha um módulo para começar.</p>
      </div>
      {me.modulos.length === 0 && (
        <div className="alert alert-warning">
          Você ainda não tem acesso a nenhum módulo. Solicite a liberação ao administrador da plataforma.
        </div>
      )}
      <div className="row g-3">
        {me.modulos.map((m) => (
          <div className="col-12 col-sm-6 col-lg-3" key={m.slug}>
            <Cartao m={m}>
              <div className="card-body d-flex flex-column gap-3">
                <div className="module-icon">
                  <i className={`bi ${m.icone}`} aria-hidden="true" />
                </div>
                <div>
                  <div className="fw-semibold text-body">{m.nome}</div>
                  {m.descricao && <div className="small text-muted">{m.descricao}</div>}
                </div>
              </div>
            </Cartao>
          </div>
        ))}
      </div>
    </>
  );
}
