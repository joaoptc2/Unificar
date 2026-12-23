/**
 * O painel esquerdo do chat (#chatSidebar do chat/index.php): a própria
 * pessoa com o seletor de status, o filtro das conversas e as três seções —
 * Favoritos (canais favoritos), Canais (os sem categoria e depois cada
 * categoria, na ordem da lista) e Mensagens diretas, com as não lidas e a
 * presença do interlocutor. No celular é uma gaveta sobre a conversa.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Chat } from '@unificar/shared';
import type { Pode } from '../../permissoes';
import { iniciais, ROTULO_DA_PRESENCA } from './comum';

type Escolhido = 'online' | 'away' | 'dnd';

function Item({ c, ativo, fechar }: { c: Chat.CanalDaLista; ativo: boolean; fechar: () => void }) {
  const direta = c.tipo === 'direct';
  const rotulo = direta ? (c.interlocutor?.nome ?? 'Usuário') : (c.nome ?? '');
  const presenca = c.interlocutor?.presenca ?? 'offline';
  return (
    <Link
      to={`/chat/canal/${c.id}`}
      className={`channel-item${ativo ? ' active' : ''}${c.naoLidas ? ' has-unread' : ''}`}
      aria-current={ativo ? 'page' : undefined}
      data-channel-id={c.id}
      onClick={fechar}
    >
      {direta ? (
        <span className={`dm-status ${presenca}`} title={ROTULO_DA_PRESENCA[presenca]} />
      ) : (
        <i className={`bi bi-${c.tipo === 'private' ? 'lock' : 'hash'}`} aria-hidden="true" />
      )}
      <span className="channel-name">
        {direta && <span className="visually-hidden">{ROTULO_DA_PRESENCA[presenca]}: </span>}
        {!direta && c.tipo === 'private' && <span className="visually-hidden">Privado: </span>}
        {rotulo}
      </span>
      {c.naoLidas > 0 && (
        <span className="badge-unread">
          {/* carga1-03: o servidor conta até o teto (Chat.TETO_NAO_LIDAS). */}
          {c.naoLidas >= Chat.TETO_NAO_LIDAS ? (
            <>
              {Chat.TETO_NAO_LIDAS - 1}+
              <span className="visually-hidden"> (mais de {Chat.TETO_NAO_LIDAS - 1} não lidas)</span>
            </>
          ) : (
            <>
              {c.naoLidas}
              <span className="visually-hidden"> não lida{c.naoLidas === 1 ? '' : 's'}</span>
            </>
          )}
        </span>
      )}
    </Link>
  );
}

export function ListaDeCanais({
  canais,
  atual,
  meuNome,
  status,
  mudarStatus,
  pode,
  aberta,
  fechar,
  novaDireta,
}: {
  canais: Chat.CanalDaLista[];
  atual: number | null;
  meuNome: string;
  status: Escolhido;
  mudarStatus: (s: Escolhido) => void;
  pode: Pode<'chat'>;
  aberta: boolean;
  fechar: () => void;
  novaDireta: () => void;
}) {
  const [filtro, setFiltro] = useState('');
  const fecharRef = useRef<HTMLButtonElement>(null);
  const q = filtro.trim().toLowerCase();
  const passa = (c: Chat.CanalDaLista) => {
    if (q === '') return true;
    const nome = c.tipo === 'direct' ? (c.interlocutor?.nome ?? 'Usuário') : (c.nome ?? '');
    return nome.toLowerCase().includes(q);
  };

  // Gaveta do celular: o foco entra no "Fechar" e Esc fecha; ao fechar, o
  // foco volta ao botão que a abriu (web1-05), se ele ainda estiver na tela.
  useEffect(() => {
    if (!aberta) return;
    const quemAbriu = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    fecharRef.current?.focus();
    function tecla(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        fechar();
        return;
      }
      // web2-09: o Tab fica dentro da gaveta (a conversa atrás está inert).
      if (e.key !== 'Tab') return;
      const gaveta = document.getElementById('chatSidebar');
      if (!gaveta) return;
      const focaveis = [
        ...gaveta.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => el.getClientRects().length > 0);
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (!primeiro || !ultimo) return;
      const atual = document.activeElement;
      if (!(atual instanceof Node) || !gaveta.contains(atual)) {
        e.preventDefault();
        primeiro.focus();
      } else if (e.shiftKey && atual === primeiro) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && atual === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
    }
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('keydown', tecla);
      if (quemAbriu?.isConnected && !quemAbriu.closest('#chatSidebar')) quemAbriu.focus();
    };
  }, [aberta, fechar]);

  const favoritos: Chat.CanalDaLista[] = [];
  const semCategoria: Chat.CanalDaLista[] = [];
  const porCategoria = new Map<string, Chat.CanalDaLista[]>();
  const diretas: Chat.CanalDaLista[] = [];
  for (const c of canais) {
    if (c.tipo === 'direct') {
      diretas.push(c);
      continue;
    }
    if (c.favorito) favoritos.push(c);
    if (c.categoria) {
      const lista = porCategoria.get(c.categoria) ?? [];
      lista.push(c);
      porCategoria.set(c.categoria, lista);
    } else {
      semCategoria.push(c);
    }
  }

  return (
    <aside
      className={`chat-sidebar${aberta ? ' open' : ''}`}
      id="chatSidebar"
      aria-label="Canais e conversas"
    >
      <div className="sidebar-user">
        <div className={`user-avatar-sm ${status}`} aria-hidden="true">
          <span className="avatar-initials">{iniciais(meuNome)}</span>
        </div>
        <div className="user-info">
          <span className="user-name">{meuNome}</span>
          <select
            className="user-status-select"
            aria-label="Meu status"
            value={status}
            onChange={(e) => mudarStatus(e.target.value as Escolhido)}
          >
            <option value="online">Disponível</option>
            <option value="away">Ausente</option>
            <option value="dnd">Não perturbe</option>
          </select>
        </div>
        <button
          ref={fecharRef}
          type="button"
          className="btn btn-sm btn-icon d-lg-none"
          aria-label="Fechar lista"
          onClick={fechar}
        >
          <i className="bi bi-x-lg" aria-hidden="true" />
        </button>
      </div>

      <div className="sidebar-search">
        <div className="input-group input-group-sm">
          <span className="input-group-text">
            <i className="bi bi-search" aria-hidden="true" />
          </span>
          <input
            type="text"
            className="form-control"
            placeholder="Filtrar conversas"
            aria-label="Filtrar conversas"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
          />
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="Conversas">
        {favoritos.length > 0 && (
          <div className="nav-section" data-section="favorites">
            <div className="nav-section-header">
              <h2 className="section-title">
                <i className="bi bi-star-fill" aria-hidden="true" /> Favoritos
              </h2>
            </div>
            {favoritos.filter(passa).map((c) => (
              <Item key={`f${c.id}`} c={c} ativo={c.id === atual} fechar={fechar} />
            ))}
          </div>
        )}

        <div className="nav-section">
          <div className="nav-section-header">
            <h2 className="section-title">
              <i className="bi bi-hash" aria-hidden="true" /> Canais
            </h2>
            <span className="section-actions">
              {pode('channels.view') && (
                <Link
                  to="/chat/canais"
                  className="btn-icon"
                  title="Explorar canais"
                  aria-label="Explorar canais"
                >
                  <i className="bi bi-compass" aria-hidden="true" />
                </Link>
              )}
              {pode('channels.create') && (
                <Link
                  to="/chat/canais/novo"
                  className="btn-icon"
                  title="Criar canal"
                  aria-label="Criar canal"
                >
                  <i className="bi bi-plus-lg" aria-hidden="true" />
                </Link>
              )}
            </span>
          </div>
          {semCategoria.filter(passa).map((c) => (
            <Item key={c.id} c={c} ativo={c.id === atual} fechar={fechar} />
          ))}
          {[...porCategoria].map(([categoria, lista]) => {
            const visiveis = lista.filter(passa);
            return (
              <div key={categoria} role="group" aria-label={categoria}>
                {visiveis.length > 0 && <div className="category-header">{categoria}</div>}
                {visiveis.map((c) => (
                  <Item key={c.id} c={c} ativo={c.id === atual} fechar={fechar} />
                ))}
              </div>
            );
          })}
          {semCategoria.length === 0 && porCategoria.size === 0 && (
            <div className="sidebar-empty">Você ainda não participa de nenhum canal.</div>
          )}
        </div>

        <div className="nav-section">
          <div className="nav-section-header">
            <h2 className="section-title">
              <i className="bi bi-person" aria-hidden="true" /> Mensagens diretas
            </h2>
            <span className="section-actions">
              <button
                type="button"
                className="btn-icon"
                title="Nova mensagem direta"
                aria-label="Nova mensagem direta"
                onClick={novaDireta}
              >
                <i className="bi bi-plus-lg" aria-hidden="true" />
              </button>
            </span>
          </div>
          {diretas.filter(passa).map((c) => (
            <Item key={c.id} c={c} ativo={c.id === atual} fechar={fechar} />
          ))}
          {diretas.length === 0 && <div className="sidebar-empty">Nenhuma conversa direta.</div>}
        </div>
      </nav>
    </aside>
  );
}
