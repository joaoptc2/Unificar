/**
 * Sino de notificações no topo e avisos de canto — core/views/layout.php
 * (102-129) e assets/core/app.js (57-248) do PHP; docs/porte-nucleo.md
 * NC12–NC14, §3.2. Um só sino para o portal inteiro (substitui o contador
 * que Documentos tinha no topo): as não lidas de todos os módulos, as 10
 * últimas, "marcar todas como lidas", "ver todas" e os avisos das que
 * chegam.
 *
 * Divergências (docs/porte-nucleo.md §5):
 *  - XN1: todo item abre pelo servidor desde a primeira pintura (no PHP a
 *    primeira pintura apontava direto para o link gravado), marca como lida e
 *    só segue para rota interna; sem rota, fica na tela geral com o aviso.
 *  - XN2: "marcar todas como lidas" é POST com CSRF; a tela fica onde está.
 *  - XN4: as do canal de denúncias nunca viram aviso de canto.
 *
 * Teclado (o dropdown do Bootstrap 5.3, sem o JavaScript dele): Enter/Espaço
 * no sino abre e busca; seta para baixo no sino abre e vai à primeira
 * notificação, seta para cima abre e vai à última; as setas andam SÓ pelas
 * notificações (os .dropdown-item — "marcar todas" e "ver todas" ficam no
 * Tab: web1-03) e PARAM nas pontas, sem dar a volta (o getNextActiveElement
 * do Bootstrap com o alvo dentro da lista: web2-02); Esc fecha e devolve o
 * foco ao sino; clique fora ou Tab para fora fecha, sem puxar o foco de volta
 * (web1-04). Abrir o sino fecha o menu do usuário e vice-versa (o
 * clearMenus do Bootstrap: o estado dos dois fica no Shell, web2-04).
 *
 * Foco (web1-05, web2-03): "marcar todas" fica com aria-disabled durante o
 * pedido (um botão disabled perde o foco para o <body>); abrir uma
 * notificação que leva à tela onde a pessoa já está (a tela geral, sem
 * endereço) leva o foco ao título dela; Esc num aviso de canto passa o foco
 * ao aviso seguinte, ou ao sino, antes de tirar o aviso. Os avisos clicáveis
 * recebem foco (Tab) e abrem com Enter, como no PHP.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as TeclaReact } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Nucleo } from '@unificar/shared';
import { ErroDaApi } from '../api';
import { avisar } from '../avisos';
import { useMe } from '../consultas';
import {
  abrirNotificacao,
  anunciarNovidades,
  marcarTodasComoLidas,
  novidadesDoFeed,
  quando,
  rotaDoDestino,
  rotuloDoSino,
  textoDoContador,
  useFeedDeNotificacoes,
} from '../notificacoes';

const M = Nucleo.MENSAGENS_NUCLEO;
const P = Nucleo.POLLER_DO_SINO;

/**
 * O foco no título da tela (o h1 de #portal-conteudo, ou o próprio conteúdo),
 * como o Shell faz depois de cada navegação — para quando a navegação não
 * muda de tela e o Shell não tem o que fazer (web2-03).
 */
function focarTituloDaTela(): void {
  const conteudo = document.getElementById('portal-conteudo');
  const alvo = conteudo?.querySelector<HTMLElement>('h1') ?? conteudo;
  if (!alvo) return;
  if (!alvo.hasAttribute('tabindex')) alvo.setAttribute('tabindex', '-1');
  alvo.focus({ preventScroll: true });
}

/**
 * Abrir uma notificação (do sino, de um aviso ou da tela geral): marca como
 * lida pelo servidor e segue para o destino traduzido — rota da tela pelo
 * roteador, endereço da API (download) por navegação; sem destino, a tela
 * geral com o aviso (XN1). Se a tela não muda (já estava na tela geral, ou
 * no próprio destino), o foco vai ao título dela, e não fica no <body>.
 */
export function useAbrirNotificacao(): (id: number) => Promise<void> {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  return async (id) => {
    let destino: string | null;
    try {
      destino = await abrirNotificacao(cliente, id);
    } catch (e) {
      avisar('erro', e instanceof ErroDaApi ? e.message : 'Não foi possível abrir a notificação.');
      return;
    }
    const rota = rotaDoDestino(destino);
    if (rota && !('tela' in rota)) {
      window.location.assign(rota.api);
      return;
    }
    const antes = window.location.pathname;
    if (rota) {
      await navegar(rota.tela);
    } else {
      avisar('info', M.notificacaoSemEndereco, '/notificacoes');
      await navegar('/notificacoes');
    }
    // A mesma tela: o Shell não move o foco (só reage à troca de caminho).
    if (
      window.location.pathname === antes &&
      !document.getElementById('portal-conteudo')?.contains(document.activeElement)
    ) {
      focarTituloDaTela();
    }
  };
}

// ---------------------------------------------------------------------------
// Avisos de canto (window.PortalAvisos do PHP)

interface AvisoDeCanto {
  chave: number;
  item: Nucleo.ItemNotificacao;
}

let avisosDeCanto: AvisoDeCanto[] = [];
let proximaChave = 1;
const ouvintes = new Set<() => void>();

function publicarAvisos(lista: AvisoDeCanto[]): void {
  avisosDeCanto = lista;
  for (const o of ouvintes) o();
}

function mostrarAviso(item: Nucleo.ItemNotificacao): void {
  publicarAvisos([...avisosDeCanto, { chave: proximaChave++, item }]);
}

function tirarAviso(chave: number): void {
  publicarAvisos(avisosDeCanto.filter((a) => a.chave !== chave));
}

/** Ao sair ou trocar de pessoa: os avisos da pessoa anterior não ficam na tela. */
export function limparAvisosDeCanto(): void {
  publicarAvisos([]);
}

function UmAvisoDeCanto({ aviso, abrir }: { aviso: AvisoDeCanto; abrir: (id: number) => Promise<void> }) {
  const [visivel, setVisivel] = useState(false);
  const [pausado, setPausado] = useState(false);
  const { item } = aviso;
  const clicavel = rotaDoDestino(item.destino) !== null;

  // Entra com a transição (o requestAnimationFrame do PHP).
  useEffect(() => {
    const quadro = requestAnimationFrame(() => setVisivel(true));
    return () => cancelAnimationFrame(quadro);
  }, []);
  // Some em 8 s (mais 300 ms de saída). Com o ponteiro em cima ou o foco
  // dentro, espera: quem está lendo ou vai abrir não perde o aviso.
  useEffect(() => {
    if (pausado) return;
    let saida = 0;
    const t = window.setTimeout(() => {
      setVisivel(false);
      saida = window.setTimeout(() => tirarAviso(aviso.chave), P.avisoTransicaoMs);
    }, P.avisoDuracaoMs);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(saida);
    };
  }, [pausado, aviso.chave]);

  const ir = () => {
    tirarAviso(aviso.chave);
    void abrir(item.id);
  };
  return (
    <div
      className={`portal-aviso${clicavel ? ' portal-aviso-link' : ''}${visivel ? ' visivel' : ''}`}
      data-teste="aviso-de-canto"
      onPointerEnter={() => setPausado(true)}
      onPointerLeave={() => setPausado(false)}
      onFocus={() => setPausado(true)}
      onBlur={() => setPausado(false)}
      {...(clicavel
        ? {
            role: 'link',
            tabIndex: 0,
            onClick: ir,
            onKeyDown: (e: TeclaReact<HTMLDivElement>) => {
              if (e.key === 'Enter') ir();
              if (e.key === 'Escape') {
                // O foco não cai no <body> com o aviso que sai (web2-03): vai
                // ao aviso seguinte (ou ao anterior) e, sem outro, ao sino.
                const atual = e.currentTarget;
                const outros = [
                  ...document.querySelectorAll<HTMLElement>('[data-teste="aviso-de-canto"][tabindex="0"]'),
                ].filter((el) => el !== atual);
                const depois = outros.find(
                  (el) => atual.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
                );
                (
                  depois ??
                  outros[outros.length - 1] ??
                  document.querySelector<HTMLElement>('[data-teste="sino"]')
                )?.focus();
                tirarAviso(aviso.chave);
              }
            },
          }
        : {})}
    >
      <div className="portal-aviso-titulo">{item.titulo || M.avisoSemTitulo}</div>
      {item.mensagem && <div className="portal-aviso-corpo">{item.mensagem}</div>}
    </div>
  );
}

/** A caixa dos avisos (aria-live="polite"), no canto inferior direito. */
export function AvisosDeCanto() {
  const lista = useSyncExternalStore(
    (o) => {
      ouvintes.add(o);
      return () => ouvintes.delete(o);
    },
    () => avisosDeCanto,
  );
  const abrir = useAbrirNotificacao();
  return (
    <div className="portal-avisos-canto" aria-live="polite">
      {lista.map((a) => (
        <UmAvisoDeCanto key={a.chave} aviso={a} abrir={abrir} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// O sino

/**
 * O sino. Aberto ou fechado é estado do Shell (`aberto`/`aoMudar`): abrir o
 * sino fecha o menu do usuário e vice-versa, como o clearMenus do Bootstrap
 * (web2-04).
 */
export function Sino({
  usuario,
  aberto,
  aoMudar,
}: {
  usuario: number;
  aberto: boolean;
  aoMudar: (aberto: boolean) => void;
}) {
  const cliente = useQueryClient();
  const feed = useFeedDeNotificacoes(usuario);
  const { data: me, dataUpdatedAt: meAtualizadoEm } = useMe();
  const abrir = useAbrirNotificacao();
  const setAberto = aoMudar;
  const [marcando, setMarcando] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const area = useRef<HTMLLIElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  /** Aberto por uma seta: o foco vai à primeira (seta para baixo) ou à última (para cima) notificação. */
  const focarAoAbrir = useRef<'primeira' | 'ultima' | null>(null);

  // As novidades de cada resposta (a primeira não anuncia): até 3 avisos.
  const { data, dataUpdatedAt } = feed;
  useEffect(() => {
    if (!data) return;
    const novas = novidadesDoFeed(usuario, data, dataUpdatedAt);
    for (const n of novas.slice(0, P.avisosPorResposta)) mostrarAviso(n);
    // As telas que ouvem as novidades (o aviso do sistema da Manutenção, MA89).
    anunciarNovidades(novas);
  }, [usuario, data, dataUpdatedAt]);

  // A sessão voltou (o /me respondeu de novo DEPOIS do 401 do feed): o feed
  // parado recomeça. Só o sucesso do /me conta (web1-01): o `me` antigo fica
  // nos dados mesmo com o /me recusado, e refazer a cada erro novo do feed
  // virava um laço de centenas de pedidos por segundo com a sessão encerrada.
  const { refetch, error, errorUpdatedAt } = feed;
  useEffect(() => {
    if (me && error instanceof ErroDaApi && error.status === 401 && meAtualizadoEm > errorUpdatedAt) {
      // Sem cancelar um feed em voo (o de foco na aba): nunca dois pedidos (web2-01).
      void refetch({ cancelRefetch: false });
    }
  }, [me, meAtualizadoEm, error, errorUpdatedAt, refetch]);

  // Esc fecha (o foco volta ao sino); clique fora fecha.
  useEffect(() => {
    if (!aberto) return;
    function tecla(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      aoMudar(false);
      botao.current?.focus();
    }
    function fora(e: PointerEvent) {
      if (!area.current?.contains(e.target as Node)) aoMudar(false);
    }
    // Tab (ou o foco que vai por outro caminho) para fora da área fecha, como o
    // clearMenus do Bootstrap no keyup do Tab — sem devolver o foco ao sino.
    function focoSaiu(e: FocusEvent) {
      const destino = e.relatedTarget;
      if (destino instanceof Node && !area.current?.contains(destino)) aoMudar(false);
    }
    const li = area.current;
    document.addEventListener('keydown', tecla);
    document.addEventListener('pointerdown', fora);
    li?.addEventListener('focusout', focoSaiu);
    return () => {
      document.removeEventListener('keydown', tecla);
      document.removeEventListener('pointerdown', fora);
      li?.removeEventListener('focusout', focoSaiu);
    };
  }, [aberto, aoMudar]);

  // Aberto por uma seta: o foco vai à primeira ou à última notificação.
  useEffect(() => {
    if (!aberto || !focarAoAbrir.current) return;
    const qual = focarAoAbrir.current;
    focarAoAbrir.current = null;
    const itens = focaveisDoMenu();
    (qual === 'primeira' ? itens[0] : itens[itens.length - 1])?.focus();
  });

  /** O que as setas percorrem: só as notificações (o seletor do dropdown do Bootstrap 5.3). */
  function focaveisDoMenu(): HTMLElement[] {
    return [
      ...(menu.current?.querySelectorAll<HTMLElement>('.dropdown-item:not(.disabled):not(:disabled)') ?? []),
    ];
  }

  function alternar() {
    // Abrir o sino também atualiza antes de mostrar (sem pedido em dobro).
    if (!aberto) void refetch({ cancelRefetch: false });
    setAberto(!aberto);
  }

  /**
   * As setas no menu (o getNextActiveElement do Bootstrap 5.3): dentro da
   * lista, param nas pontas (Math.max(0, Math.min(i ± 1, n − 1))); de fora
   * dela ("marcar todas", "ver todas"), a seta para baixo vai à primeira e a
   * para cima à última.
   */
  function teclaNoMenu(e: TeclaReact) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const itens = focaveisDoMenu();
    if (itens.length === 0) return;
    const i = itens.indexOf(document.activeElement as HTMLElement);
    const desce = e.key === 'ArrowDown';
    const alvo =
      i < 0 ? (desce ? 0 : itens.length - 1) : Math.max(0, Math.min(desce ? i + 1 : i - 1, itens.length - 1));
    itens[alvo]?.focus();
  }

  async function marcarTodas() {
    // aria-disabled, e não disabled: o botão desabilitado perdia o foco para o <body> (web2-03).
    if (marcando) return;
    setMarcando(true);
    try {
      await marcarTodasComoLidas(cliente);
    } catch (e) {
      avisar('erro', e instanceof ErroDaApi ? e.message : 'Não foi possível marcar as notificações.');
    } finally {
      setMarcando(false);
    }
  }

  const n = data?.naoLidas ?? 0;
  const itens = data?.itens ?? [];
  return (
    <li ref={area} className="nav-item dropdown">
      <button
        ref={botao}
        type="button"
        className="nav-link btn btn-link position-relative portal-sino"
        aria-label={rotuloDoSino(n)}
        aria-expanded={aberto}
        aria-haspopup="true"
        aria-controls="portal-sino-menu"
        data-teste="sino"
        onClick={alternar}
        onKeyDown={(e) => {
          // As duas setas no sino abrem (o dataApiKeydownHandler do Bootstrap):
          // para baixo vai à primeira notificação, para cima à última (web2-02).
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          const qual = e.key === 'ArrowDown' ? 'primeira' : 'ultima';
          if (!aberto) {
            focarAoAbrir.current = qual;
            alternar();
          } else {
            const itens = focaveisDoMenu();
            (qual === 'primeira' ? itens[0] : itens[itens.length - 1])?.focus();
          }
        }}
      >
        <i className="bi bi-bell fs-5" aria-hidden="true" />
        {n > 0 && (
          <span
            className="position-absolute badge rounded-pill bg-danger portal-sino-contador"
            aria-hidden="true"
            data-teste="contador-do-sino"
          >
            {textoDoContador(n)}
          </span>
        )}
      </button>
      <div
        ref={menu}
        id="portal-sino-menu"
        className={`dropdown-menu portal-dropdown-direita portal-notif-menu p-0${aberto ? ' show' : ''}`}
        onKeyDown={teclaNoMenu}
      >
        <div className="d-flex justify-content-between align-items-center px-3 py-2 border-bottom">
          <strong>{M.notificacoes}</strong>
          <button
            type="button"
            className={`btn btn-link btn-sm p-0 text-decoration-none portal-sino-acao${marcando ? ' disabled' : ''}`}
            aria-disabled={marcando}
            onClick={() => void marcarTodas()}
          >
            {M.marcarTodasComoLidasDoSino}
          </button>
        </div>
        <div className="portal-notif-list" data-teste="lista-do-sino">
          {!data && feed.isPending && (
            <div className="px-3 py-3 text-muted small" role="status">
              Carregando…
            </div>
          )}
          {!data && feed.isError && (
            <div className="px-3 py-3 small">
              <span className="text-danger">Não foi possível carregar as notificações.</span>{' '}
              <button
                type="button"
                className="btn btn-link btn-sm p-0 align-baseline"
                onClick={() => void refetch()}
              >
                Tentar de novo
              </button>
            </div>
          )}
          {data && itens.length === 0 && (
            <div className="px-3 py-3 text-muted small">{M.nenhumaNotificacao}</div>
          )}
          {itens.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`dropdown-item text-wrap py-2 ${item.lida ? 'text-muted' : 'fw-semibold'}`}
              onClick={() => {
                setAberto(false);
                void abrir(item.id);
              }}
            >
              <span className="badge text-bg-light border me-1">{item.modulo || M.seloSemModulo}</span>
              {item.titulo}
              {!item.lida && <span className="visually-hidden"> (não lida)</span>}
              <span className="d-block small text-muted fw-normal">{quando(item.em)}</span>
            </button>
          ))}
        </div>
        <div className="border-top px-3 py-2 text-center">
          <Link className="small text-decoration-none" to="/notificacoes" onClick={() => setAberto(false)}>
            {M.verTodas}
          </Link>
        </div>
      </div>
    </li>
  );
}
