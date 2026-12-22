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
 * Teclado (o dropdown do Bootstrap, sem o JavaScript dele): Enter/Espaço no
 * sino abre e busca; seta para baixo abre e vai à primeira notificação; as
 * setas andam SÓ pelas notificações (os .dropdown-item, como o Bootstrap —
 * "marcar todas" e "ver todas" ficam no Tab: web1-03); Esc fecha e devolve o
 * foco ao sino; clique fora ou Tab para fora fecha, sem puxar o foco de volta
 * (web1-04). Os avisos clicáveis recebem foco (Tab) e abrem com Enter, como
 * no PHP.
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
 * Abrir uma notificação (do sino, de um aviso ou da tela geral): marca como
 * lida pelo servidor e segue para o destino traduzido — rota da tela pelo
 * roteador, endereço da API (download) por navegação; sem destino, a tela
 * geral com o aviso (XN1).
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
    if (rota && 'tela' in rota) {
      await navegar(rota.tela);
    } else if (rota) {
      window.location.assign(rota.api);
    } else {
      avisar('info', M.notificacaoSemEndereco, '/notificacoes');
      await navegar('/notificacoes');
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
            onKeyDown: (e: TeclaReact) => {
              if (e.key === 'Enter') ir();
              if (e.key === 'Escape') tirarAviso(aviso.chave);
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

export function Sino({ usuario }: { usuario: number }) {
  const cliente = useQueryClient();
  const feed = useFeedDeNotificacoes(usuario);
  const { data: me, dataUpdatedAt: meAtualizadoEm } = useMe();
  const abrir = useAbrirNotificacao();
  const [aberto, setAberto] = useState(false);
  const [marcando, setMarcando] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const area = useRef<HTMLLIElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const focarPrimeiro = useRef(false);

  // As novidades de cada resposta (a primeira não anuncia): até 3 avisos.
  const { data, dataUpdatedAt } = feed;
  useEffect(() => {
    if (!data) return;
    for (const n of novidadesDoFeed(usuario, data, dataUpdatedAt).slice(0, P.avisosPorResposta)) {
      mostrarAviso(n);
    }
  }, [usuario, data, dataUpdatedAt]);

  // A sessão voltou (o /me respondeu de novo DEPOIS do 401 do feed): o feed
  // parado recomeça. Só o sucesso do /me conta (web1-01): o `me` antigo fica
  // nos dados mesmo com o /me recusado, e refazer a cada erro novo do feed
  // virava um laço de centenas de pedidos por segundo com a sessão encerrada.
  const { refetch, error, errorUpdatedAt } = feed;
  useEffect(() => {
    if (me && error instanceof ErroDaApi && error.status === 401 && meAtualizadoEm > errorUpdatedAt) {
      void refetch();
    }
  }, [me, meAtualizadoEm, error, errorUpdatedAt, refetch]);

  // Esc fecha (o foco volta ao sino); clique fora fecha.
  useEffect(() => {
    if (!aberto) return;
    function tecla(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      setAberto(false);
      botao.current?.focus();
    }
    function fora(e: PointerEvent) {
      if (!area.current?.contains(e.target as Node)) setAberto(false);
    }
    // Tab (ou o foco que vai por outro caminho) para fora da área fecha, como o
    // clearMenus do Bootstrap no keyup do Tab — sem devolver o foco ao sino.
    function focoSaiu(e: FocusEvent) {
      const destino = e.relatedTarget;
      if (destino instanceof Node && !area.current?.contains(destino)) setAberto(false);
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
  }, [aberto]);

  // Aberto pela seta para baixo: o foco vai à primeira notificação.
  useEffect(() => {
    if (!aberto || !focarPrimeiro.current) return;
    focarPrimeiro.current = false;
    focaveisDoMenu()[0]?.focus();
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
    setAberto((v) => !v);
  }

  function teclaNoMenu(e: TeclaReact) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const itens = focaveisDoMenu();
    if (itens.length === 0) return;
    const i = itens.indexOf(document.activeElement as HTMLElement);
    const proximo = e.key === 'ArrowDown' ? (i + 1) % itens.length : (i - 1 + itens.length) % itens.length;
    itens[i < 0 ? 0 : proximo]?.focus();
  }

  async function marcarTodas() {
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
          if (e.key !== 'ArrowDown') return;
          e.preventDefault();
          focarPrimeiro.current = true;
          if (!aberto) alternar();
          else focaveisDoMenu()[0]?.focus();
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
            className="btn btn-link btn-sm p-0 text-decoration-none portal-sino-acao"
            disabled={marcando}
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
