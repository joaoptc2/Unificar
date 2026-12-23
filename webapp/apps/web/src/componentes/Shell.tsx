/**
 * Shell autenticado no visual do legado (core/views/layout.php): topo fixo
 * com o seletor de módulos e o menu do usuário, menu lateral do módulo
 * ativo e a área de conteúdo. Tudo montado de /api/auth/me.
 *
 * O topo e os menus mostram só os módulos e as telas que existem no app
 * (docs/migracao-total.md, §6, item 2): tudo abre aqui dentro, pelo React
 * Router. Os menus abrem por estado do React — sem o JavaScript do
 * Bootstrap, mas com o comportamento dele
 * (web-08): Esc e clique fora fecham o menu do usuário e o do topo, e o
 * lateral do celular é um diálogo (role="dialog", aria-modal) com o foco
 * dentro, Esc para fechar e o foco devolvido ao botão.
 *
 * No topo, o sino unificado (componentes/Sino.tsx; docs/porte-nucleo.md
 * §13): as notificações de todos os módulos em qualquer tela, com os avisos
 * de canto; e, no menu do usuário, "Administração" para quem alcança alguma
 * tela dela (AdminPanel::canAccess, o admin_link do layout.php).
 *
 * Sessão (web-01, web-02, web-07): sem /me na memória, a falha leva à
 * entrada (com a volta) ou à página de erro; com o /me na memória, uma
 * falha da busca em segundo plano mostra a faixa de sessão e NÃO desmonta a
 * tela (o editor, com o texto digitado).
 */
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { MeResposta, ModuloNoMenu } from '@unificar/shared';
import { Administracao, OkResposta } from '@unificar/shared';
import { api, ErroDaApi } from '../api';
import { Avisos } from '../avisos';
import { esquecerPessoaDaTela, useMe } from '../consultas';
import { aplicarMarca, classeDoCorpo } from '../marca';
import { tituloAtualDaTela } from '../titulo';
import {
  chaveAtiva,
  menuDaAdministracao,
  podeAdministrar,
  useChaveDaTela,
  type SecaoLateral,
} from '../menus';
import {
  AVISO_ALTERACOES,
  comVolta,
  confirmarSaida,
  entradaComVolta,
  haAlteracoesNaoSalvas,
} from '../sessao';
import { paineisNaTela } from '../paginas/admin/paineis';
import { AvisoDeSessao } from './AvisoDeSessao';
import { AvisosDeCanto, limparAvisosDeCanto, Sino } from './Sino';

export interface ContextoShell {
  me: MeResposta;
  modulo: ModuloNoMenu | null;
}

export function Shell() {
  const { data: me, error } = useMe();
  const local = useLocation();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [topoAberto, setTopoAberto] = useState(false);
  const [menuUsuario, setMenuUsuario] = useState(false);
  const [lateralAberta, setLateralAberta] = useState(false);
  const chaveDaTela = useChaveDaTela();

  const slugAtivo = local.pathname.split('/')[1] ?? '';
  const modulo = me?.modulos.find((m) => m.slug === slugAtivo) ?? null;
  // A Administração não é um módulo do catálogo: o menu dela é montado aqui.
  const naAdministracao = slugAtivo === 'admin';

  useEffect(() => {
    classeDoCorpo('portal-body');
  }, []);
  // O título da tela (web-18) ou, sem ele, o nome do módulo; reaplicado a cada navegação.
  useEffect(() => {
    if (me)
      aplicarMarca(
        me.marca,
        tituloAtualDaTela() ?? modulo?.nome ?? (naAdministracao ? 'Administração' : 'Início'),
      );
  }, [me, modulo, naAdministracao, local.pathname]);

  // Depois de cada navegação (não na primeira carga), o foco vai para o
  // título da tela, e a região viva anuncia o título da aba (web-18): antes
  // o foco ficava no <body> e o leitor de tela não dizia nada.
  const [anuncio, setAnuncio] = useState('');
  const primeiraCarga = useRef(true);
  useEffect(() => {
    if (primeiraCarga.current) {
      primeiraCarga.current = false;
      return;
    }
    let tentativas = 0;
    const focar = () => {
      const conteudo = document.getElementById('portal-conteudo');
      const titulo = conteudo?.querySelector<HTMLElement>('h1');
      if (titulo || tentativas >= 20) {
        const alvo = titulo ?? conteudo;
        if (alvo) {
          if (!alvo.hasAttribute('tabindex')) alvo.setAttribute('tabindex', '-1');
          alvo.focus({ preventScroll: true });
        }
        setAnuncio(document.title);
        return;
      }
      tentativas++;
      timer = window.setTimeout(focar, 50);
    };
    let timer = window.setTimeout(focar, 0);
    return () => window.clearTimeout(timer);
  }, [local.pathname]);
  useEffect(() => {
    setTopoAberto(false);
    setMenuUsuario(false);
    setLateralAberta(false);
  }, [local.pathname]);

  // Menu do usuário e colapso do topo: Esc fecha (o foco volta ao botão) e
  // clique fora fecha — como o dropdown do Bootstrap no PHP.
  const botaoUsuario = useRef<HTMLButtonElement>(null);
  const areaUsuario = useRef<HTMLLIElement>(null);
  const areaTopo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuUsuario && !topoAberto) return;
    function tecla(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (menuUsuario) {
        setMenuUsuario(false);
        botaoUsuario.current?.focus();
      } else {
        setTopoAberto(false);
      }
    }
    function fora(e: PointerEvent) {
      const alvo = e.target as Node;
      if (menuUsuario && !areaUsuario.current?.contains(alvo)) setMenuUsuario(false);
      if (topoAberto && !areaTopo.current?.contains(alvo)) setTopoAberto(false);
    }
    document.addEventListener('keydown', tecla);
    document.addEventListener('pointerdown', fora);
    return () => {
      document.removeEventListener('keydown', tecla);
      document.removeEventListener('pointerdown', fora);
    };
  }, [menuUsuario, topoAberto]);

  // Menu lateral do celular como diálogo: foco dentro ao abrir, Tab preso
  // nele, Esc fecha e devolve o foco ao botão "Menu do módulo".
  const botaoLateral = useRef<HTMLButtonElement>(null);
  const lateral = useRef<HTMLElement>(null);
  const lateralFoiAberta = useRef(false);
  useEffect(() => {
    if (!lateralAberta) {
      if (lateralFoiAberta.current) botaoLateral.current?.focus();
      lateralFoiAberta.current = false;
      return;
    }
    lateralFoiAberta.current = true;
    const caixa = lateral.current;
    caixa?.querySelector<HTMLElement>('.btn-close')?.focus();
    function tecla(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setLateralAberta(false);
        return;
      }
      if (e.key !== 'Tab' || !caixa) return;
      const focaveis = [...caixa.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')].filter(
        (el) => el.offsetParent !== null,
      );
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (!primeiro || !ultimo) return;
      if (e.shiftKey && (document.activeElement === primeiro || !caixa.contains(document.activeElement))) {
        e.preventDefault();
        ultimo.focus();
      } else if (
        !e.shiftKey &&
        (document.activeElement === ultimo || !caixa.contains(document.activeElement))
      ) {
        e.preventDefault();
        primeiro.focus();
      }
    }
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [lateralAberta]);

  if (!me) {
    // Ainda sem /me na memória (a primeira carga): aqui uma falha decide a tela.
    if (error instanceof ErroDaApi && error.status === 401)
      return <Navigate to={entradaComVolta(local)} replace />;
    if (error) {
      return (
        <div className="container py-5">
          <div className="alert alert-danger">{error.message}</div>
        </div>
      );
    }
    return null; // carregando
  }
  if (me.usuario.trocarSenha) return <Navigate to={comVolta('/trocar-senha', local)} replace />;

  /**
   * Sair com texto não salvo pergunta ANTES de encerrar a sessão (web-03): no
   * PHP o Sair é um link e o beforeunload do editor pergunta; Cancelar deixa
   * a pessoa no editor, com o texto e a sessão.
   */
  async function sair() {
    setMenuUsuario(false);
    if (haAlteracoesNaoSalvas()) {
      if (!window.confirm(AVISO_ALTERACOES)) return;
      confirmarSaida();
    }
    try {
      await api.post('/auth/logout', OkResposta);
    } finally {
      esquecerPessoaDaTela();
      limparAvisosDeCanto();
      cliente.clear();
      await navegar('/entrar', { replace: true });
    }
  }

  const secoes: SecaoLateral[] = naAdministracao ? menuDaAdministracao(me) : (modulo?.menu ?? []);
  const temLateral = secoes.length > 0;
  const tituloLateral = modulo?.nome ?? 'Administração';
  // O painel de um módulo na Administração mostra a marca do módulo no topo do
  // menu (no PHP o painel define MODULE_SLUG; paginas/admin/paineis.tsx).
  const slugDoPainel = naAdministracao ? (/^\/admin\/([a-z0-9_-]+)/.exec(local.pathname)?.[1] ?? '') : '';
  const painelAberto = paineisNaTela(me).find((p) => p.slug === slugDoPainel);
  const marcaLateral =
    modulo ??
    (painelAberto
      ? (me.modulos.find((m) => m.slug === painelAberto.slug) ?? {
          nome: painelAberto.rotulo,
          icone: painelAberto.icone,
        })
      : null);
  const ativa = chaveDaTela ?? chaveAtiva(local.pathname);
  const inicial = me.usuario.nome.trim().charAt(0).toLocaleUpperCase('pt-BR');

  return (
    <>
      <a className="portal-skip" href="#portal-conteudo">
        Pular para o conteúdo
      </a>
      <div className="visually-hidden" aria-live="polite" aria-atomic="true" data-teste="anuncio-da-tela">
        {anuncio}
      </div>

      <nav
        className="navbar navbar-expand-lg portal-topbar fixed-top"
        data-bs-theme={me.marca.topoEscuro ? 'dark' : 'light'}
        aria-label="Módulos"
      >
        <div className="container-fluid">
          {temLateral && (
            <button
              ref={botaoLateral}
              className="btn btn-link d-lg-none px-2"
              aria-label="Menu do módulo"
              aria-expanded={lateralAberta}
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

          <div ref={areaTopo} className={`collapse navbar-collapse${topoAberto ? ' show' : ''}`}>
            <ul className="navbar-nav portal-module-nav me-auto">
              {me.modulos
                .filter((m) => m.noTopo)
                .map((m) => (
                  <li className="nav-item" key={m.slug}>
                    <NavLink
                      to={`/${m.slug}`}
                      className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
                    >
                      <i className={`bi ${m.icone} me-1`} aria-hidden="true" />
                      {m.nome}
                    </NavLink>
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
              {/* O sino unificado (NC12): as notificações de todos os módulos, em qualquer tela. */}
              <Sino usuario={me.usuario.id} />
              <li ref={areaUsuario} className="nav-item dropdown ms-lg-2">
                <button
                  ref={botaoUsuario}
                  type="button"
                  className="nav-link dropdown-toggle d-flex align-items-center gap-2 btn btn-link"
                  aria-expanded={menuUsuario}
                  aria-haspopup="true"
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
                  {/* core/views/layout.php:142-143 */}
                  <li>
                    <Link className="dropdown-item" to="/perfil">
                      <i className="bi bi-person me-2" aria-hidden="true" />
                      Meu perfil
                    </Link>
                  </li>
                  <li>
                    <Link className="dropdown-item" to="/perfil/seguranca">
                      <i className="bi bi-shield-lock me-2" aria-hidden="true" />
                      Senha e 2FA
                    </Link>
                  </li>
                  {podeAdministrar(me) && (
                    <>
                      <li>
                        <hr className="dropdown-divider" />
                      </li>
                      <li>
                        <Link className="dropdown-item" to="/admin">
                          <i className="bi bi-gear me-2" aria-hidden="true" />
                          Administração
                        </Link>
                      </li>
                    </>
                  )}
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
              ref={lateral}
              className={`portal-sidebar offcanvas-lg offcanvas-start${lateralAberta ? ' show' : ''}`}
              tabIndex={-1}
              aria-label={`Menu: ${tituloLateral}`}
              {...(lateralAberta ? { role: 'dialog', 'aria-modal': true } : {})}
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
                {marcaLateral && (
                  <div className="portal-sidebar-brand d-none d-lg-flex">
                    <i className={`bi ${marcaLateral.icone} me-2`} aria-hidden="true" />
                    <span>{marcaLateral.nome}</span>
                  </div>
                )}
                <nav className="portal-sidebar-nav flex-grow-1">
                  {secoes.map((s) => (
                    <div key={s.titulo}>
                      {s.titulo && <div className="portal-sidebar-heading">{s.titulo}</div>}
                      <ul className="nav flex-column">
                        {s.itens.map((item) => (
                          <li className="nav-item" key={item.chave}>
                            <NavLink
                              to={item.rota}
                              end={ativa !== null}
                              // Tocar no item da página em que se está também fecha o menu do
                              // celular (no PHP o link recarrega a página): sem isto, o caminho
                              // não muda e o menu ficava aberto por cima da tela.
                              onClick={() => setLateralAberta(false)}
                              className={({ isActive }) =>
                                `nav-link${(ativa !== null ? ativa === item.chave : isActive) ? ' active' : ''}`
                              }
                              aria-current={ativa === item.chave ? 'page' : undefined}
                            >
                              <i className={`bi ${item.icone}`} aria-hidden="true" />
                              <span className="portal-sidebar-label">{item.rotulo}</span>
                            </NavLink>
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
            {error && <AvisoDeSessao erro={error} />}
            {/* AD100 (core/views/layout.php:215-224): só o admin global, com pendentes.
                O app não aplica (XA24): o botão leva à tela, que mostra o
                comando, e não promete "Aplicar agora" como o PHP (web2-02). */}
            {(me.migracoesPendentes ?? 0) > 0 && (
              <div className="alert alert-warning d-flex align-items-center gap-2" role="alert">
                <i className="bi bi-database-exclamation fs-5" aria-hidden="true" />
                <div className="flex-grow-1">
                  <strong>{Administracao.MENSAGENS_ADMINISTRACAO.pendentesNoTopo}</strong>{' '}
                  {Administracao.MENSAGENS_ADMINISTRACAO.pendentesNoTopoTexto}{' '}
                  {Administracao.MENSAGENS_ADMINISTRACAO.pendentesNoTopoServidor}{' '}
                  <code>{Administracao.COMANDO_APLICAR}</code>
                </div>
                <Link className="btn btn-sm btn-warning text-nowrap" to="/admin/atualizacoes">
                  {Administracao.MENSAGENS_ADMINISTRACAO.verAtualizacoes}
                </Link>
              </div>
            )}
            <Avisos />
            <Outlet context={{ me, modulo } satisfies ContextoShell} />
          </div>
        </main>
      </div>
      <AvisosDeCanto />
    </>
  );
}
