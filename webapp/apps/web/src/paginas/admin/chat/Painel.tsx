/**
 * Painel de configuração da Comunicação na Administração central
 * (modules/chat/admin_panel.php, 'admin' do module.php; CH38–CH40): o
 * cabeçalho "Comunicação — configuração" com "Abrir o módulo" e as abas
 * Categorias de canais (categories.view), Emojis personalizados
 * (emojis.view) e Mensagens (settings.view). Módulo desativado → 404; sem
 * aba nenhuma → 403; aba sem permissão → 403.
 */
import { useEffect } from 'react';
import { NavLink, Outlet, useNavigate, useOutletContext } from 'react-router';
import { PaginaDeErro } from '../../../componentes/Estados';
import type { ContextoShell } from '../../../componentes/Shell';
import { podeNo, type Pode } from '../../../permissoes';

export interface ContextoPainelChat extends ContextoShell {
  pode: Pode<'chat'>;
}

export const SEM_PAINEL = 'Este módulo não possui painel de configuração.';
export const SEM_PERMISSAO_MODULO = 'Você não tem permissão para configurar este módulo.';
export const SEM_PERMISSAO_ABA = 'Você não tem permissão para esta configuração.';

export function PainelChat() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  if (me.modulosDesativados.includes('chat')) return <PaginaDeErro status={404} mensagem={SEM_PAINEL} />;
  const pode = podeNo(me, 'chat');
  if (!pode('categories.view') && !pode('emojis.view') && !pode('settings.view'))
    return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO_MODULO} />;
  return (
    <div className="chat-mod">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <h1 className="h5 mb-0 text-muted">
          <i className="bi bi-chat-dots me-1" aria-hidden="true" />
          Comunicação <span className="text-muted fw-normal">— configuração</span>
        </h1>
        <NavLink className="btn btn-sm btn-outline-secondary ms-auto" to="/chat">
          <i className="bi bi-box-arrow-up-right me-1" aria-hidden="true" />
          Abrir o módulo
        </NavLink>
      </div>
      <nav aria-label="Abas da configuração">
        <ul className="nav nav-tabs mb-3 admin-module-tabs">
          {pode('categories.view') && (
            <li className="nav-item">
              <NavLink className="nav-link" to="/admin/chat/categorias" end>
                <i className="bi bi-collection me-1" aria-hidden="true" />
                Categorias de canais
              </NavLink>
            </li>
          )}
          {pode('emojis.view') && (
            <li className="nav-item">
              <NavLink className="nav-link" to="/admin/chat/emojis" end>
                <i className="bi bi-emoji-smile me-1" aria-hidden="true" />
                Emojis personalizados
              </NavLink>
            </li>
          )}
          {pode('settings.view') && (
            <li className="nav-item">
              <NavLink className="nav-link" to="/admin/chat/mensagens" end>
                <i className="bi bi-chat-dots me-1" aria-hidden="true" />
                Mensagens
              </NavLink>
            </li>
          )}
        </ul>
      </nav>
      <Outlet context={{ ...ctx, pode } satisfies ContextoPainelChat} />
    </div>
  );
}

export function usePainelChat(): ContextoPainelChat {
  return useOutletContext<ContextoPainelChat>();
}

/** Sem aba no endereço: a primeira acessível (admin.php: array_key_first). */
export function PrimeiraAbaChat() {
  const { pode } = usePainelChat();
  const navegar = useNavigate();
  useEffect(() => {
    const aba = pode('categories.view') ? 'categorias' : pode('emojis.view') ? 'emojis' : 'mensagens';
    void navegar(`/admin/chat/${aba}`, { replace: true });
  }, [pode, navegar]);
  return null;
}
