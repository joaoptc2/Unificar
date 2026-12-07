/**
 * Shell autenticado no visual do legado (core/views/layout.php): topo fixo
 * com o seletor de módulos e o menu do usuário, menu lateral do módulo
 * ativo e a área de conteúdo. Tudo montado de /api/auth/me.
 *
 * Os módulos já migrados abrem aqui dentro (React Router); os que ainda
 * vivem no PHP são links normais para lá. Os menus abrem por estado do
 * React — sem o JavaScript do Bootstrap.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { MeResposta, ModuloNoMenu } from '@unificar/shared';
import { OkResposta } from '@unificar/shared';
import { api, ErroDaApi } from '../api';
import { Avisos } from '../avisos';
import { useMe } from '../consultas';
import { aplicarMarca, classeDoCorpo } from '../marca';
import { chaveAtiva, menuDaAdministracao, type SecaoLateral } from '../menus';

export interface ContextoShell {
  me: MeResposta;
  modulo: ModuloNoMenu | null;
}

function LinkDeModulo({
  m,
  className,
  children,
}: {
  m: ModuloNoMenu;
  className: string;
  children: ReactNode;
}) {
  return m.migrado ? (
    <NavLink to={m.url} className={({ isActive }) => `${className}${isActive ? ' active' : ''}`}>
      {children}
    </NavLink>
  ) : (
    <a href={m.url} className={className}>
      {children}
    </a>
  );
}

export function Shell() {
  const { data: me, error, isPending } = useMe();
  const local = useLocation();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [topoAberto, setTopoAberto] = useState(false);
  const [menuUsuario, setMenuUsuario] = useState(false);
  const [lateralAberta, setLateralAberta] = useState(false);

  const slugAtivo = local.pathname.split('/')[1] ?? '';
  const modulo = me?.modulos.find((m) => m.slug === slugAtivo && m.migrado) ?? null;
  // A Administração não é um módulo do catálogo: o menu dela é montado aqui.
  const naAdministracao = slugAtivo === 'admin';

  useEffect(() => {
    classeDoCorpo('portal-body');
  }, []);
  useEffect(() => {
    if (me) aplicarMarca(me.marca, modulo?.nome ?? (naAdministracao ? 'Administração' : 'Início'));
  }, [me, modulo, naAdministracao]);
  useEffect(() => {
    setTopoAberto(false);
    setMenuUsuario(false);
    setLateralAberta(false);
  }, [local.pathname]);

  if (error instanceof ErroDaApi && error.status === 401) return <Navigate to="/entrar" replace />;
  if (error) {
    return (
      <div className="container py-5">
        <div className="alert alert-danger">{error.message}</div>
      </div>
    );
  }
  if (isPending) return null;
  if (me.usuario.trocarSenha) return <Navigate to="/trocar-senha" replace />;

  async function sair() {
    try {
      await api.post('/auth/logout', OkResposta);
    } finally {
      cliente.clear();
      await navegar('/entrar', { replace: true });
    }
  }

  const secoes: SecaoLateral[] = naAdministracao ? menuDaAdministracao(me) : (modulo?.menu ?? []);
  const temLateral = secoes.length > 0;
  const tituloLateral = modulo?.nome ?? 'Administração';
  const ativa = chaveAtiva(local.pathname);
  const inicial = me.usuario.nome.trim().charAt(0).toLocaleUpperCase('pt-BR');

  return (
    <>
      <a className="portal-skip" href="#portal-conteudo">
        Pular para o conteúdo
      </a>

      <nav
        className="navbar navbar-expand-lg portal-topbar fixed-top"
        data-bs-theme={me.marca.topoEscuro ? 'dark' : 'light'}
        aria-label="Módulos"
      >
        <div className="container-fluid">
          {temLateral && (
            <button
              className="btn btn-link d-lg-none px-2"
              aria-label="Menu do módulo"
              onClick={() => setLateralAberta(true)}
            >
              <i className="bi bi-list fs-4" aria-hidden="true" />
            </button>
          )}
          <Link className="navbar-brand" to="/">
            <i className="bi bi-grid-3x3-gap-fill" aria-hidden="true" />
            <span className="fw-semibold">{me.marca.nomeCurto}</span>
          </Link>
          <button
            className="navbar-toggler"
            type="button"
            aria-label="Alternar navegação"
            aria-expanded={topoAberto}
            onClick={() => setTopoAberto((v) => !v)}
          >
            <span className="navbar-toggler-icon" />
          </button>

          <div className={`collapse navbar-collapse${topoAberto ? ' show' : ''}`}>
            <ul className="navbar-nav portal-module-nav me-auto">
              {me.modulos
                .filter((m) => m.noTopo)
                .map((m) => (
                  <li className="nav-item" key={m.slug}>
                    <LinkDeModulo m={m} className="nav-link">
                      <i className={`bi ${m.icone} me-1`} aria-hidden="true" />
                      {m.nome}
                    </LinkDeModulo>
                  </li>
                ))}
              {me.moodle && (
                <li className="nav-item">
                  <a className="nav-link" href={me.moodle.url} target="_blank" rel="noopener noreferrer">
                    <i className="bi bi-mortarboard me-1" aria-hidden="true" />
                    {me.moodle.rotulo} <i className="bi bi-box-arrow-up-right small" aria-hidden="true" />
                  </a>
                </li>
              )}
            </ul>

            <ul className="navbar-nav align-items-lg-center">
              <li className="nav-item dropdown ms-lg-2">
                <button
                  type="button"
                  className="nav-link dropdown-toggle d-flex align-items-center gap-2 btn btn-link"
                  aria-expanded={menuUsuario}
                  onClick={() => setMenuUsuario((v) => !v)}
                >
                  <span className="portal-avatar" aria-hidden="true">
                    {inicial}
                  </span>
                  <span className="d-none d-lg-inline">{me.usuario.nome}</span>
                </button>
                <ul className={`dropdown-menu portal-dropdown-direita${menuUsuario ? ' show' : ''}`}>
                  <li className="dropdown-header">
                    {me.usuario.email}
                    {me.usuario.admin && <span className="badge text-bg-primary ms-1">Admin</span>}
                  </li>
                  <li>
                    <Link className="dropdown-item" to="/trocar-senha">
                      <i className="bi bi-shield-lock me-2" aria-hidden="true" />
                      Alterar senha
                    </Link>
                  </li>
                  <li>
                    <hr className="dropdown-divider" />
                  </li>
                  <li>
                    <button type="button" className="dropdown-item text-danger" onClick={() => void sair()}>
                      <i className="bi bi-box-arrow-right me-2" aria-hidden="true" />
                      Sair
                    </button>
                  </li>
                </ul>
              </li>
            </ul>
          </div>
        </div>
      </nav>

      <div className={`portal-shell${temLateral ? ' has-sidebar' : ''}`}>
        {temLateral && (
          <>
            <aside
              className={`portal-sidebar offcanvas-lg offcanvas-start${lateralAberta ? ' show' : ''}`}
              tabIndex={-1}
              aria-label={`Menu: ${tituloLateral}`}
            >
              <div className="offcanvas-header d-lg-none">
                <strong>{tituloLateral}</strong>
                <button
                  type="button"
                  className="btn-close"
                  aria-label="Fechar"
                  onClick={() => setLateralAberta(false)}
                />
              </div>
              <div className="offcanvas-body d-flex flex-column p-0">
                {modulo && (
                  <div className="portal-sidebar-brand d-none d-lg-flex">
                    <i className={`bi ${modulo.icone} me-2`} aria-hidden="true" />
                    <span>{modulo.nome}</span>
                  </div>
                )}
                <nav className="portal-sidebar-nav flex-grow-1">
                  {secoes.map((s) => (
                    <div key={s.titulo}>
                      {s.titulo && <div className="portal-sidebar-heading">{s.titulo}</div>}
                      <ul className="nav flex-column">
                        {s.itens.map((item) => (
                          <li className="nav-item" key={item.chave}>
                            {item.externo ? (
                              <a className="nav-link" href={item.rota}>
                                <i className={`bi ${item.icone}`} aria-hidden="true" />
                                <span className="portal-sidebar-label">{item.rotulo}</span>
                              </a>
                            ) : (
                              <NavLink
                                to={item.rota}
                                end={ativa !== null}
                                className={({ isActive }) =>
                                  `nav-link${(ativa !== null ? ativa === item.chave : isActive) ? ' active' : ''}`
                                }
                                aria-current={ativa === item.chave ? 'page' : undefined}
                              >
                                <i className={`bi ${item.icone}`} aria-hidden="true" />
                                <span className="portal-sidebar-label">{item.rotulo}</span>
                              </NavLink>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </nav>
              </div>
            </aside>
            {lateralAberta && (
              <div
                className="offcanvas-backdrop fade show d-lg-none"
                onClick={() => setLateralAberta(false)}
              />
            )}
          </>
        )}

        <main className="portal-main">
          <div id="portal-conteudo" className="portal-content">
            <Avisos />
            <Outlet context={{ me, modulo } satisfies ContextoShell} />
          </div>
        </main>
      </div>
    </>
  );
}
