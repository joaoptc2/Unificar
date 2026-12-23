/**
 * Notificações do portal na tela — o window.PortalNotificacoes do PHP
 * (assets/core/app.js:74-205; docs/porte-nucleo.md NC5, NC9, NC12–NC14,
 * §3.2): um só pedido do feed para a aba inteira, numa consulta do TanStack
 * Query com a chave ['nucleo', 'notificacoes', 'feed'].
 *
 *  - Cadência do PHP (NC13): 5 s com a aba à frente e 20 s escondida, trocados
 *    pelos intervalos que o servidor manda (settings, NC6); falha seguida
 *    afasta os pedidos (dobra até 2 min, contada aqui: web1-02); voltar à aba
 *    busca na hora; nunca dois pedidos ao mesmo tempo.
 *  - Sessão: o feed não renova a sessão (XN3); com 401 a consulta para (o
 *    shell mostra a faixa de sessão) e volta sozinha quando o /me volta a
 *    responder (o sino; web1-01: sem laço de pedidos).
 *  - Os módulos leem o MESMO feed por `useFeedDeNotificacoes` (os "ouvintes"
 *    do PHP), sem abrir outro poller.
 *  - As novidades são calculadas aqui, como no app.js: a primeira resposta da
 *    página (ou depois de trocar de pessoa) não anuncia nada; as seguintes
 *    anunciam o que tem id maior que o maior já visto — nunca as do canal de
 *    denúncias (`semAviso`, XN4).
 *  - O destino de cada notificação já vem traduzido do servidor (só rota
 *    interna, ou nulo: XN1, XN5); aqui ele ainda é conferido antes de seguir.
 */
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { Nucleo } from '@unificar/shared';
import { api, BASE, ErroDaApi } from './api';

const N = Nucleo;
const P = N.POLLER_DO_SINO;

const sessaoCaiu = (erro: unknown) => erro instanceof ErroDaApi && erro.status === 401;

/** Toda consulta de notificações do núcleo; as dos módulos também têm 'notificacoes' na chave. */
export const CHAVE_NOTIFICACOES = ['nucleo', 'notificacoes'] as const;
export const CHAVE_FEED = [...CHAVE_NOTIFICACOES, 'feed'] as const;

/**
 * Estado das novidades da aba (o `ultimoId` e o `primeira` do app.js), por
 * pessoa: trocar de pessoa no mesmo navegador recomeça do zero, e a primeira
 * resposta da pessoa nova não anuncia nada (§3.2).
 */
const estado = { usuario: null as number | null, primeira: true, ultimoId: 0, resposta: 0, falhas: 0 };

function estadoDe(usuario: number): typeof estado {
  if (estado.usuario !== usuario) {
    estado.usuario = usuario;
    estado.primeira = true;
    estado.ultimoId = 0;
    estado.resposta = 0;
    estado.falhas = 0;
  }
  return estado;
}

/**
 * Falhas SEGUIDAS do feed (o `falhas` do app.js: soma no erro, até 5, e zera
 * no sucesso). Não dá para usar o fetchFailureCount do TanStack: ele volta a
 * 0 a cada pedido novo, e com retry: false o recuo ficava preso no primeiro
 * degrau — 10 s para sempre, em vez de 10, 20, 40… até 2 min (web1-02).
 */
async function pedirFeed(usuario: number): Promise<Nucleo.FeedNotificacoes> {
  const e = estadoDe(usuario);
  try {
    const feed = await api.get(`/notificacoes/feed?desde=${e.ultimoId}`, Nucleo.FeedNotificacoes);
    e.falhas = 0;
    return feed;
  } catch (erro) {
    if (!sessaoCaiu(erro)) e.falhas = Math.min(e.falhas + 1, P.recuoMaxFalhas);
    throw erro;
  }
}

/**
 * Entrar ou sair nesta aba (ou outra pessoa no mesmo navegador): a próxima
 * resposta do feed é a "primeira da página" e não anuncia nada — o que chegou
 * enquanto a pessoa estava fora não é novidade de quem acabou de entrar.
 */
export function recomecarNovidades(): void {
  estado.usuario = null;
}

/** O intervalo até o próximo pedido (NC13): o da aba, dobrado por falha seguida, até 2 min. */
export function proximoPedidoMs(
  intervalos: Nucleo.FeedNotificacoes['intervalos'] | undefined,
  oculta: boolean,
  falhas: number,
): number {
  const ativo = intervalos ? Math.max(P.minimoAtivoMs, intervalos.ativo * 1000) : P.partidaAtivoMs;
  const oculto = intervalos ? Math.max(P.minimoOcultoMs, intervalos.oculto * 1000) : P.partidaOcultoMs;
  return N.esperaDoPoller(oculta ? oculto : ativo, Math.min(falhas, P.recuoMaxFalhas));
}

/**
 * O feed do sino. Todo componente que o usa divide o mesmo pedido (a mesma
 * chave e as mesmas opções); só o sino anuncia (`novidadesDoFeed`).
 */
export function useFeedDeNotificacoes(usuario: number) {
  return useQuery({
    queryKey: CHAVE_FEED,
    queryFn: () => pedirFeed(usuario),
    // Sem repetição rápida: a próxima tentativa é o próximo pedido, afastado (NC13).
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    // Escondida, a aba continua perguntando, só que mais devagar (20 s no PHP).
    refetchIntervalInBackground: true,
    refetchInterval: (q) => {
      // Sessão encerrada: para de perguntar (o shell já mostra a faixa); volta
      // quando a sessão voltar (foco na aba ou o /me de novo, no sino).
      if (sessaoCaiu(q.state.error)) return false;
      return proximoPedidoMs(q.state.data?.intervalos, document.hidden, q.state.error ? estado.falhas : 0);
    },
  });
}

/**
 * As novidades de uma resposta (NC13): nenhuma na primeira; depois, as de id
 * maior que o maior já visto, sem as que o servidor marca como `semAviso`
 * (canal de denúncias, XN4). Cada resposta conta uma vez só (`em` é o
 * dataUpdatedAt da consulta).
 */
export function novidadesDoFeed(
  usuario: number,
  feed: Nucleo.FeedNotificacoes,
  em: number,
): Nucleo.ItemNotificacao[] {
  const e = estadoDe(usuario);
  if (em === e.resposta) return [];
  e.resposta = em;
  const semAviso = new Set(feed.semAviso);
  const novas = e.primeira ? [] : feed.itens.filter((n) => n.id > e.ultimoId && !semAviso.has(n.id));
  e.ultimoId = Math.max(e.ultimoId, feed.ultimoId);
  e.primeira = false;
  return novas;
}

/**
 * Quem mais quer saber das novidades de cada resposta (os
 * `PortalNotificacoes.aoAtualizar` do PHP): o aviso do sistema operacional
 * das telas da Manutenção (docs/porte-manutencao.md MA89). Só o sino calcula
 * as novidades (`novidadesDoFeed` conta cada resposta uma vez); ele as
 * repassa aqui. Devolve a função que para de ouvir.
 */
const ouvintesDeNovidades = new Set<(itens: Nucleo.ItemNotificacao[]) => void>();
export function ouvirNovidades(ouvinte: (itens: Nucleo.ItemNotificacao[]) => void): () => void {
  ouvintesDeNovidades.add(ouvinte);
  return () => {
    ouvintesDeNovidades.delete(ouvinte);
  };
}
export function anunciarNovidades(itens: Nucleo.ItemNotificacao[]): void {
  if (itens.length === 0) return;
  for (const o of ouvintesDeNovidades) o(itens);
}

/** O tempo relativo do sino (app.js, `quando`): agora, há N min, há N h, depois dd/mm/aaaa. */
export function quando(iso: string, agora = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const seg = Math.max(0, Math.floor((agora - t) / 1000));
  if (seg < 60) return N.MENSAGENS_NUCLEO.agora;
  if (seg < 3600) return N.MENSAGENS_NUCLEO.haMinutos(Math.floor(seg / 60));
  if (seg < 86400) return N.MENSAGENS_NUCLEO.haHoras(Math.floor(seg / 3600));
  // O dia como o servidor gravou (São Paulo), e não no fuso do navegador.
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** date('d/m/Y H:i') do PHP sobre a data ISO com o fuso de São Paulo (recortada, sem Date). */
export function dataHoraDaNotificacao(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}`;
}

/** O contador do topo (NC12): acima de 99, "99+". */
export function textoDoContador(n: number): string {
  return n > 99 ? N.MENSAGENS_NUCLEO.contadorTeto : String(n);
}

/** Rótulo do sino para o leitor de tela: o nome do PHP e, se houver, quantas não lidas. */
export function rotuloDoSino(n: number): string {
  return n === 0
    ? N.MENSAGENS_NUCLEO.notificacoes
    : `${N.MENSAGENS_NUCLEO.notificacoes}: ${n} não lida${n === 1 ? '' : 's'}`;
}

/**
 * Para onde seguir com o destino que o servidor traduziu (XN1): rota da tela
 * (sem o BASE, para o roteador) ou endereço da API (download, CSV: navegação
 * de verdade, no mesmo domínio). Qualquer outra coisa — fora do BASE, `//`,
 * esquema, barra invertida — é tratada como "sem destino".
 */
export function rotaDoDestino(destino: string | null): { tela: string } | { api: string } | null {
  if (!destino || !N.CaminhoInterno.safeParse(destino).success) return null;
  if (!destino.startsWith(`${BASE}/`)) return null;
  if (destino.startsWith(`${BASE}/api/`)) return { api: destino };
  return { tela: destino.slice(BASE.length) };
}

/**
 * Depois de abrir ou marcar: toda consulta de notificações (o sino, a tela
 * geral e as telas dos módulos, que também têm 'notificacoes' na chave) é
 * refeita — o `atualizar()` do PHP.
 *
 * Nunca dois pedidos do feed ao mesmo tempo (NC13; achado web2-01): o
 * padrão do TanStack (cancelRefetch: true) "cancelava" o feed do poller em
 * voo só por dentro — o pedido seguia na rede — e mandava outro. Agora o
 * feed em voo é aproveitado (cancelRefetch: false) e, quando ele chega, sai
 * UM pedido novo, que já enxerga o que a ação acabou de gravar. O PHP
 * (`if (buscando) { agendar(); return; }`) só esperava o próximo ciclo.
 */
export async function atualizarNotificacoes(cliente: QueryClient): Promise<void> {
  const feedEmVoo = cliente.getQueryState(CHAVE_FEED)?.fetchStatus === 'fetching';
  await cliente.invalidateQueries(
    { predicate: (q) => q.queryKey.includes('notificacoes') },
    { cancelRefetch: false },
  );
  if (feedEmVoo)
    await cliente.refetchQueries({ queryKey: CHAVE_FEED, exact: true }, { cancelRefetch: false });
}

/** O contador do sino na hora, com o número que a ação devolveu (antes de o feed voltar). */
export function contadorNaHora(cliente: QueryClient, naoLidas: number, lida?: number | 'todas'): void {
  cliente.setQueryData<Nucleo.FeedNotificacoes>(CHAVE_FEED, (f) =>
    f
      ? {
          ...f,
          naoLidas,
          itens: f.itens.map((i) => (lida === 'todas' || i.id === lida ? { ...i, lida: true } : i)),
        }
      : f,
  );
}

/** Abrir (NC9, XN1): marca como lida e devolve o destino traduzido (ou nulo). */
export async function abrirNotificacao(cliente: QueryClient, id: number): Promise<string | null> {
  const r = await api.post(`/notificacoes/${id}/abrir`, N.AberturaNotificacao);
  contadorNaHora(cliente, r.naoLidas, id);
  void atualizarNotificacoes(cliente);
  return r.destino;
}

/** "Marcar todas como lidas" (NC7, XN2): POST com CSRF; a tela continua onde está. */
export async function marcarTodasComoLidas(cliente: QueryClient): Promise<void> {
  const r = await api.post('/notificacoes/marcar-todas-lidas', N.ContagemNaoLidas);
  contadorNaHora(cliente, r.naoLidas, 'todas');
  await atualizarNotificacoes(cliente);
}
