/**
 * Painel de configuração do módulo Documentos na Administração —
 * core/controllers/admin.php (a=module), M/admin_panel.php e
 * M/module.php ('admin'), D102: o cabeçalho "Documentos — configuração" com
 * "Abrir o módulo", as abas Setores (sectors.view) e Categorias
 * (categories.view) e a aba escondida "Usuários do setor", que só aparece na
 * barra quando aberta. Módulo desativado → 404; sem aba nenhuma → 403; aba
 * sem permissão → 403. Sem o seletor de setor (D16).
 */
import { useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router';
import { Documentos } from '@unificar/shared';
import { PaginaDeErro } from '../../../componentes/Estados';
import type { ContextoShell } from '../../../componentes/Shell';
import { podeNo, type Pode } from '../../../permissoes';

const M = Documentos.MENSAGENS_DOCUMENTOS;

export interface ContextoPainel extends ContextoShell {
  pode: Pode<'documentos'>;
}

export function PainelDocumentos() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  const { pathname } = useLocation();
  // A aba 'hidden' ("Usuários do setor") só ocupa a barra quando é a aberta.
  const usuariosAbertos = /^\/admin\/documentos\/setores\/[^/]+\/usuarios\/?$/.test(pathname);
  if (me.modulosDesativados.includes('documentos'))
    return <PaginaDeErro status={404} mensagem={M.semPainel} />;
  const pode = podeNo(me, 'documentos');
  if (!pode('sectors.view') && !pode('categories.view'))
    return <PaginaDeErro status={403} mensagem={M.semPermissaoConfigurarModulo} />;
  return (
    <div className="doc-modulo">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <h1 className="h5 mb-0 text-muted">
          <i className="bi bi-file-earmark-text me-1" aria-hidden="true" />
          Documentos <span className="text-muted fw-normal">— configuração</span>
        </h1>
        <NavLink className="btn btn-sm btn-outline-secondary ms-auto" to="/documentos">
          <i className="bi bi-box-arrow-up-right me-1" aria-hidden="true" />
          Abrir o módulo
        </NavLink>
      </div>
      <nav aria-label="Abas da configuração">
        <ul className="nav nav-tabs mb-3 admin-module-tabs">
          {pode('sectors.view') && (
            <li className="nav-item">
              <NavLink className="nav-link" to="/admin/documentos/setores" end>
                <i className="bi bi-diagram-3 me-1" aria-hidden="true" />
                Setores
              </NavLink>
            </li>
          )}
          {pode('categories.view') && (
            <li className="nav-item">
              <NavLink className="nav-link" to="/admin/documentos/categorias" end>
                <i className="bi bi-tags me-1" aria-hidden="true" />
                Categorias
              </NavLink>
            </li>
          )}
          {usuariosAbertos && (
            <li className="nav-item">
              <NavLink className="nav-link" to={pathname} end>
                <i className="bi bi-people me-1" aria-hidden="true" />
                Usuários do setor
              </NavLink>
            </li>
          )}
        </ul>
      </nav>
      <Outlet context={{ ...ctx, pode } satisfies ContextoPainel} />
    </div>
  );
}

export function usePainel(): ContextoPainel {
  return useOutletContext<ContextoPainel>();
}

/** Sem aba no endereço: a primeira acessível (admin.php: array_key_first). */
export function PrimeiraAba() {
  const { pode } = usePainel();
  const navegar = useNavigate();
  useEffect(() => {
    void navegar(pode('sectors.view') ? '/admin/documentos/setores' : '/admin/documentos/categorias', {
      replace: true,
    });
  }, [pode, navegar]);
  return null;
}

/** Aba sem a permissão dela (o 403 do admin.php). */
export function SemPermissaoNaAba() {
  return <PaginaDeErro status={403} mensagem={M.semPermissaoConfiguracao} />;
}
