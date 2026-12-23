/**
 * A tela do chat — chat/index.php e o ChatApp do chat.js reescritos em
 * React (docs/porte-chat.md, §13): à esquerda os canais e as conversas
 * diretas, no meio as mensagens do canal aberto e o compositor, à direita o
 * painel da thread, dos membros ou das fixadas.
 *
 * Tempo real por polling HTTP (D2, padrão a confirmar pelo dono): as
 * mensagens a cada 2 s com a aba visível e 8 s em segundo plano, o pulso
 * (não lidas e presença) a cada 30 s (INTERVALOS_CHAT, CH34). O polling e o
 * pulso não renovam a sessão (XC10); com 401 o polling para e volta quando a
 * sessão volta (o /me de novo). O status escolhido é lido do servidor ao
 * abrir (XC8: o "Não perturbe" sobrevive ao recarregar); esconder a aba põe
 * "Ausente" (salvo "Não perturbe"), e sair da tela põe "offline" (XC11).
 *
 * Nada do conteúdo vira HTML (conteudo.tsx); os anexos só saem pela API, a
 * quem participa do canal (CH29).
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Chat, OkResposta } from '@unificar/shared';
import { api, enviarAoSair, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import { useMe } from '../../consultas';
import { useTituloDaTela } from '../../titulo';
import { avisoDoChat, dataBr, diaDe, msDoBanco, ROTULO_DA_PRESENCA, useChat } from './comum';
import { Compositor, type ControleDoCompositor } from './Compositor';
import type { OpcoesDoConteudo } from './conteudo';
import { reduzir, segundosParaExcluir, type MensagemTela } from './estado';
import { ListaDeCanais } from './ListaDeCanais';
import { Mensagem, MensagemDeSistema, type AcoesDaMensagem, type ContextoDaMensagem } from './Mensagem';
import { Convidar, NovaDireta } from './Modais';
import { Painel, type QualPainel } from './Paineis';
import { SeletorDeEmoji } from './SeletorDeEmoji';
import { pedirPermissaoDeAviso, prepararSom, tocarSom, avisarNoNavegador } from './somEAviso';

const I = Chat.INTERVALOS_CHAT;
export const CHAVE_CANAIS = ['chat', 'canais'] as const;
export const CHAVE_EMOJIS = ['chat', 'emojis'] as const;
const NAO_ENCONTRADO = Chat.MENSAGENS_CHAT.canalNaoEncontradoOuNaoParticipa;

type Escolhido = 'online' | 'away' | 'dnd';
type Seletor = null | { tipo: 'compositor' } | { tipo: 'reacao'; id: number };

/** 'AAAA-MM-DD hh:mm:ss' no relógio do banco (desvio), para a mensagem recém-enviada. */
function dataDoBanco(desvio: number): string {
  const d = new Date(Date.now() + desvio);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

function mensagemDe(e: unknown, padrao: string): string {
  return e instanceof ErroDaApi ? e.message : padrao;
}

export function TelaDoChat() {
  const { pode, me } = useChat();
  if (!pode('chat.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  // web2-03: outra pessoa entrou neste navegador (outra aba) — a tela do chat
  // é montada de novo, do zero: nada da conversa, do rascunho ou do canal
  // aberto da pessoa anterior fica na tela com o nome da nova.
  return <Chat_ key={me.usuario.id} />;
}

let seqLocal = 0;

/** A largura em que a lista de conversas vira gaveta sobre a conversa (o @media do chat.css). */
const LARGURA_DA_GAVETA = '(max-width: 991.98px)';

function Chat_() {
  const { me, pode } = useChat();
  const { dataUpdatedAt: meAtualizado } = useMe();
  const { pathname, hash, search } = useLocation();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const meuId = me.usuario.id;
  const meuNome = me.usuario.nome;

  // O conteúdo "fluid" abaixo do topo (View::renderChat: body.chat-app).
  useEffect(() => {
    document.body.classList.add('chat-app');
    return () => document.body.classList.remove('chat-app');
  }, []);

  // ---------------------------------------------------------------------
  // Canais da pessoa e emojis personalizados
  // ---------------------------------------------------------------------
  // carga1-03: a lista não volta a cada foco na aba — as não lidas chegam
  // pelo pulso (30 s), e cada volta à aba refazia a contagem de todos os
  // canais da pessoa.
  const canaisQ = useQuery({
    queryKey: CHAVE_CANAIS,
    queryFn: () => api.get('/chat/canais', Chat.ListaCanaisResposta).then((r) => r.canais),
    refetchOnWindowFocus: false,
  });
  const emojisQ = useQuery({
    queryKey: CHAVE_EMOJIS,
    queryFn: () => api.get('/chat/emojis', Chat.EmojisResposta).then((r) => r.emojis),
    staleTime: 5 * 60_000,
  });
  const canais = useMemo(() => canaisQ.data ?? [], [canaisQ.data]);
  const mapaEmojis = useMemo(
    () => new Map((emojisQ.data ?? []).flatMap((e) => (e.url ? [[e.nome, e.url] as const] : []))),
    [emojisQ.data],
  );
  const opcoes = useMemo<OpcoesDoConteudo>(() => ({ meuNome, emojis: mapaEmojis }), [meuNome, mapaEmojis]);

  const idDaUrl = /^\/chat\/canal\/(\d+)\/?$/.exec(pathname)?.[1];
  // /chat sem canal: o primeiro da lista (o index do ChatController).
  const canalId = idDaUrl ? Number(idDaUrl) : (canais[0]?.id ?? null);
  // fid1-02 (XC35): o link antigo da lista do chat (`page=chat&channel_id=N`:
  // notificações, favoritos, busca) chega com `entrar=0` pelo tradutor — no
  // PHP ele só abre o canal de que a pessoa participa; fora dele, o aviso e o
  // primeiro canal, sem entrar no canal público.
  const semEntrar = new URLSearchParams(search).get('entrar') === '0';

  const atualizarCanal = useCallback(
    (id: number, f: (c: Chat.CanalDaLista) => Chat.CanalDaLista) =>
      cliente.setQueryData<Chat.CanalDaLista[]>(CHAVE_CANAIS, (lista) =>
        lista?.map((c) => (c.id === id ? f(c) : c)),
      ),
    [cliente],
  );

  // ---------------------------------------------------------------------
  // O canal aberto
  // ---------------------------------------------------------------------
  const [estado, despachar] = useReducer(reduzir, null);
  const [carga, setCarga] = useState<'carregando' | 'pronto' | 'erro'>('carregando');
  const [erroCarga, setErroCarga] = useState('');
  const [versao, setVersao] = useState(0);
  // web2-05: o `recarregar` do polling abre o canal de novo sem desmontar a
  // tela (o rascunho e o anexo do compositor ficam).
  const recargaSilenciosa = useRef(false);
  const [focoInicial, setFocoInicial] = useState(0);
  const estadoRef = useRef(estado);
  estadoRef.current = estado;
  const container = useRef<HTMLDivElement>(null);
  const rolarAoFim = useRef(false);
  const alturaAntes = useRef<number | null>(null);

  // A lista do momento, sem reabrir o canal a cada atualização dela; o canal
  // só abre depois da primeira leitura da lista nesta tela (a do cache pode
  // não ter ainda o canal ou a conversa que acabou de ser criada).
  const canaisRef = useRef(canais);
  canaisRef.current = canais;
  const [listaPronta, setListaPronta] = useState(false);
  useEffect(() => {
    if (!listaPronta && canaisQ.isSuccess && !canaisQ.isFetching) setListaPronta(true);
  }, [listaPronta, canaisQ.isSuccess, canaisQ.isFetching]);

  // web1-02: o efeito que abre o canal lê o `pode`, o navegar e o
  // atualizarCanal pelo ref — só a troca de canal (ou o "Tentar de novo" e o
  // `recarregar` do polling) o abre de novo: um GET por navegação, e o
  // rascunho do compositor fica.
  const podeRef = useRef(pode);
  podeRef.current = pode;
  const navegarRef = useRef(navegar);
  navegarRef.current = navegar;
  const atualizarCanalRef = useRef(atualizarCanal);
  atualizarCanalRef.current = atualizarCanal;
  const semEntrarRef = useRef(semEntrar);
  semEntrarRef.current = semEntrar;

  useEffect(() => {
    if (canalId === null || !listaPronta) return;
    let vivo = true;
    const entrar = podeRef.current('channels.view') && !semEntrarRef.current;
    const silenciosa = recargaSilenciosa.current && estadoRef.current?.id === canalId;
    recargaSilenciosa.current = false;
    if (!silenciosa) setCarga('carregando');
    void (async () => {
      let r: Chat.AbrirCanalResposta;
      try {
        // CH12: fora da lista e quem explora canais — entra antes de abrir (o
        // action=channel do PHP), sem passar por um 403 do GET; 404 é canal
        // que não é público (ou não existe): segue para o GET, que decide.
        if (entrar && !canaisRef.current.some((c) => c.id === canalId)) {
          const entrou = await api.post(`/chat/canais/${canalId}/entrar`, Chat.MensagemResposta).then(
            () => true,
            (e: unknown) => {
              if (e instanceof ErroDaApi && e.status === 404) return false;
              throw e;
            },
          );
          if (entrou) void cliente.invalidateQueries({ queryKey: CHAVE_CANAIS });
        }
        try {
          r = await api.get(`/chat/canais/${canalId}`, Chat.AbrirCanalResposta);
        } catch (e) {
          // CH12: canal público de que a pessoa não participa — abrir faz entrar.
          if (!(e instanceof ErroDaApi && e.status === 403 && e.codigo === 'nao_membro' && entrar)) throw e;
          await api.post(`/chat/canais/${canalId}/entrar`, Chat.MensagemResposta);
          void cliente.invalidateQueries({ queryKey: CHAVE_CANAIS });
          r = await api.get(`/chat/canais/${canalId}`, Chat.AbrirCanalResposta);
        }
      } catch (e) {
        if (!vivo) return;
        if (e instanceof ErroDaApi && [403, 404, 422].includes(e.status)) {
          // O index do ChatController: aviso e o primeiro canal.
          avisar('aviso', NAO_ENCONTRADO, '/chat');
          void navegarRef.current('/chat', { replace: true });
          return;
        }
        setErroCarga(mensagemDe(e, 'Não foi possível carregar o canal. Tente novamente.'));
        setCarga('erro');
        return;
      }
      if (!vivo) return;
      rolarAoFim.current = true;
      despachar({ tipo: 'aberto', r, agora: Date.now() });
      setCarga('pronto');
      if (!silenciosa) setFocoInicial((n) => n + 1);
      atualizarCanalRef.current(r.canal.id, (c) => ({ ...c, naoLidas: 0 }));
      // markCurrentChannelRead do chat.js.
      void api.post(`/chat/canais/${r.canal.id}/lido`, Chat.LidoResposta).catch(() => undefined);
    })();
    return () => {
      vivo = false;
    };
  }, [canalId, listaPronta, versao, cliente]);

  // Ao trocar de canal: fecha o painel, o seletor e a gaveta.
  const [painel, setPainel] = useState<QualPainel | null>(null);
  const abridorDoPainel = useRef<HTMLElement | null>(null);
  const abrirPainel = useCallback((p: QualPainel) => {
    if (document.activeElement instanceof HTMLElement && !document.activeElement.closest('#chatPanel'))
      abridorDoPainel.current = document.activeElement;
    setPainel(p);
  }, []);
  const [seletor, setSeletor] = useState<Seletor>(null);
  const [gaveta, setGaveta] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);
  const [novaDireta, setNovaDireta] = useState(false);
  const [convidar, setConvidar] = useState(false);
  const [naoVistas, setNaoVistas] = useState(0);
  const [arquivo, setArquivo] = useState<File | null>(null);
  // web1-04/web2-02: o mesmo texto de novo na região viva (a mesma pessoa
  // mandou outra) precisa ser anunciado de novo. Cada anúncio é um nó novo
  // (a chave conta os anúncios): o leitor de tela vê o nó trocado mesmo com o
  // texto igual, sem depender de um quadro de animação entre o vazio e o
  // texto (fora de um gesto, as duas atualizações caíam na mesma renderização
  // e o DOM não mudava).
  const [anuncio, setAnuncio] = useState<{ n: number; texto: string }>({ n: 0, texto: '' });
  const anunciar = useCallback((texto: string) => setAnuncio((a) => ({ n: a.n + 1, texto })), []);
  // web2-09: a gaveta do celular cobre a conversa — enquanto ela está aberta
  // (na largura em que ela cobre), a conversa sai da ordem do Tab (inert).
  const [estreita, setEstreita] = useState(() => window.matchMedia(LARGURA_DA_GAVETA).matches);
  useEffect(() => {
    const mq = window.matchMedia(LARGURA_DA_GAVETA);
    const mudou = () => setEstreita(mq.matches);
    mq.addEventListener('change', mudou);
    return () => mq.removeEventListener('change', mudou);
  }, []);
  useEffect(() => {
    setPainel(null);
    setSeletor(null);
    setGaveta(false);
    setMenuAberto(false);
    setNaoVistas(0);
    setArquivo(null);
    setAnuncio((a) => ({ n: a.n + 1, texto: '' }));
  }, [canalId]);

  // Rolagem: ao abrir e quando chega mensagem com a lista no fim; e, ao
  // carregar as anteriores, a posição de leitura fica onde estava.
  useLayoutEffect(() => {
    const c = container.current;
    if (!c) return;
    if (alturaAntes.current !== null) {
      c.scrollTop += c.scrollHeight - alturaAntes.current;
      alturaAntes.current = null;
    } else if (rolarAoFim.current) {
      c.scrollTop = c.scrollHeight;
    }
    rolarAoFim.current = false;
  }, [estado?.mensagens]);

  // #msg-N (links da busca): destaca a mensagem.
  const [destacada, setDestacada] = useState<number | null>(null);
  const irPara = useCallback((id: number) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setDestacada(id);
    window.setTimeout(() => setDestacada((d) => (d === id ? null : d)), 2500);
  }, []);
  useEffect(() => {
    if (carga !== 'pronto') return;
    const m = /^#msg-(\d+)$/.exec(hash);
    if (m) window.setTimeout(() => irPara(Number(m[1])), 50);
  }, [carga, hash, irPara]);

  const noFim = () => {
    const c = container.current;
    return !c || c.scrollHeight - c.scrollTop - c.clientHeight < 120;
  };

  // ---------------------------------------------------------------------
  // Polling das mensagens (CH18, XC6)
  // ---------------------------------------------------------------------
  const idAberto = carga === 'pronto' ? (estado?.id ?? null) : null;
  useEffect(() => {
    if (idAberto === null) return;
    let parado = false;
    let emCurso = false;
    let falhas = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const intervalo = () =>
      (document.hidden ? I.pollingEmSegundoPlano : I.pollingVisivel) * 2 ** Math.min(falhas, 3);
    async function ciclo() {
      const e = estadoRef.current;
      if (parado || !e || e.id !== idAberto) return;
      emCurso = true;
      try {
        const qs = new URLSearchParams({ depois: String(e.cursor), desde: e.desde });
        // A menor mensagem exibida (as pendentes têm id negativo): o servidor
        // procura as alterações só na janela da tela.
        const menor = e.mensagens.reduce((n, m) => (m.id > 0 && (n === 0 || m.id < n) ? m.id : n), 0);
        if (menor > 0) qs.set('aPartirDe', String(menor));
        const r = await api.get(`/chat/canais/${idAberto}/mensagens?${qs}`, Chat.PollingResposta);
        if (parado) return;
        falhas = 0;
        if (r.recarregar) {
          recargaSilenciosa.current = true;
          setVersao((v) => v + 1);
          return;
        }
        const conhecidas = new Set(estadoRef.current?.mensagens.map((m) => m.id));
        const chegadas = r.novas.filter((m) => !conhecidas.has(m.id));
        const deOutros = chegadas.filter((m) => m.autorId !== meuId && m.tipo !== 'system');
        const estavaNoFim = noFim();
        if (chegadas.length > 0 && estavaNoFim) rolarAoFim.current = true;
        despachar({ tipo: 'polling', r, agora: Date.now() });
        if (deOutros.length > 0) {
          tocarSom();
          const ultima = deOutros[deOutros.length - 1]!;
          avisarNoNavegador(ultima.autorNome ?? 'Nova mensagem', ultima.conteudo.slice(0, 80));
          anunciar(`Nova mensagem de ${ultima.autorNome ?? 'Usuário removido'}.`);
          if (!estavaNoFim) setNaoVistas((n) => n + deOutros.length);
        }
      } catch (erro) {
        if (erro instanceof ErroDaApi && erro.status === 401) {
          parado = true;
          return;
        }
        falhas++;
      } finally {
        emCurso = false;
      }
      if (!parado) timer = setTimeout(() => void ciclo(), intervalo());
    }
    timer = setTimeout(() => void ciclo(), intervalo());
    function aoMudarVisibilidade() {
      if (emCurso || parado) return;
      clearTimeout(timer);
      timer = setTimeout(() => void ciclo(), intervalo());
    }
    document.addEventListener('visibilitychange', aoMudarVisibilidade);
    return () => {
      parado = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
    };
  }, [idAberto, meuId, meAtualizado, anunciar]);

  // ---------------------------------------------------------------------
  // Pulso (CH32): não lidas e presença dos interlocutores, a cada 30 s
  // ---------------------------------------------------------------------
  const canalAbertoRef = useRef<number | null>(null);
  canalAbertoRef.current = idAberto;
  useEffect(() => {
    let parado = false;
    const timer = setInterval(() => {
      if (parado) return;
      api
        .get('/chat/pulso', Chat.PulsoResposta)
        .then((r) => {
          const lista = cliente.getQueryData<Chat.CanalDaLista[]>(CHAVE_CANAIS) ?? [];
          // Alguém abriu uma conversa direta comigo ou me pôs num canal: a lista volta do servidor.
          if (Object.keys(r.naoLidas).some((id) => !lista.some((c) => String(c.id) === id))) {
            void cliente.invalidateQueries({ queryKey: CHAVE_CANAIS });
            return;
          }
          cliente.setQueryData<Chat.CanalDaLista[]>(CHAVE_CANAIS, (atual) =>
            atual?.map((c) => ({
              ...c,
              naoLidas: c.id === canalAbertoRef.current ? 0 : (r.naoLidas[String(c.id)] ?? 0),
              interlocutor: c.interlocutor
                ? { ...c.interlocutor, presenca: r.presenca[String(c.interlocutor.id)] ?? 'offline' }
                : null,
            })),
          );
        })
        .catch((e: unknown) => {
          if (e instanceof ErroDaApi && e.status === 401) parado = true;
        });
    }, I.pulso);
    return () => {
      parado = true;
      clearInterval(timer);
    };
  }, [cliente, meAtualizado]);

  // ---------------------------------------------------------------------
  // Presença: o status escolhido (CH30, CH34, XC8, XC11)
  // ---------------------------------------------------------------------
  const [status, setStatus] = useState<Escolhido>('online');
  const statusRef = useRef(status);
  statusRef.current = status;
  useEffect(() => {
    api
      .get('/chat/status', Chat.StatusResposta)
      .then((r) => setStatus(r.status === 'offline' ? 'online' : r.status))
      .catch(() => undefined);
    function aoMudarVisibilidade() {
      if (statusRef.current === 'dnd') return;
      const novo: Escolhido = document.hidden ? 'away' : 'online';
      setStatus(novo);
      void api.put('/chat/status', Chat.StatusResposta, { status: novo }).catch(() => undefined);
    }
    const sair = () => enviarAoSair('PUT', '/chat/status', { status: 'offline' });
    document.addEventListener('visibilitychange', aoMudarVisibilidade);
    window.addEventListener('pagehide', sair);
    return () => {
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      window.removeEventListener('pagehide', sair);
      // Sair da tela do chat (para outra tela do app) é sair da página do PHP.
      sair();
    };
  }, []);

  async function mudarStatus(s: Escolhido) {
    try {
      await api.put('/chat/status', Chat.StatusResposta, { status: s });
      setStatus(s);
      avisoDoChat('Status atualizado.');
    } catch (e) {
      avisoDoChat(mensagemDe(e, 'Não foi possível atualizar o status.'), true);
    }
  }

  // ---------------------------------------------------------------------
  // Janela de exclusão: o botão some quando o tempo acaba (sweepDeleteButtons)
  // ---------------------------------------------------------------------
  const [agora, setAgora] = useState(() => Date.now());
  const janela = estado?.exclusao.janelaSegundos ?? 0;
  const ignoraJanela = pode('chat.moderate') && (estado?.exclusao.excecaoModerador ?? false);
  useEffect(() => {
    if (janela <= 0 || ignoraJanela) return;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [janela, ignoraJanela]);

  // ---------------------------------------------------------------------
  // Ações
  // ---------------------------------------------------------------------
  const controle = useRef<ControleDoCompositor | null>(null);
  const podeEnviar =
    !!estado && pode('chat.create') && !(estado.canal.somenteLeitura && !pode('chat.moderate'));

  const enviar = useCallback(
    async (conteudo: string, anexo: File | null, mencoes: number[]): Promise<boolean> => {
      const e = estadoRef.current;
      if (!e) return false;
      prepararSom();
      pedirPermissaoDeAviso();
      const idLocal = -++seqLocal;
      rolarAoFim.current = true;
      despachar({
        tipo: 'local',
        m: {
          id: idLocal,
          canalId: e.id,
          autorId: meuId,
          autorNome: meuNome,
          autorAvatar: null,
          autorPresenca: 'online',
          paiId: null,
          conteudo: conteudo || (anexo?.name ?? ''),
          tipo: 'text',
          editada: false,
          editadaEm: null,
          fixada: false,
          respostas: 0,
          criadaEm: dataDoBanco(e.desvio),
          anexos: [],
          reacoes: [],
          pendente: true,
          reenvio: { conteudo, arquivo: anexo, mencoes },
        },
      });
      try {
        let r: { mensagem: Chat.MensagemChat };
        if (anexo) {
          const fd = new FormData();
          fd.append('conteudo', conteudo);
          if (mencoes.length > 0) fd.append('mencoes', mencoes.join(','));
          fd.append('anexo', anexo);
          r = await api.formulario('POST', `/chat/canais/${e.id}/mensagens/anexo`, Chat.EnviarResposta, fd);
        } else {
          r = await api.post(`/chat/canais/${e.id}/mensagens`, Chat.EnviarResposta, { conteudo, mencoes });
        }
        despachar({ tipo: 'confirmada', idLocal, m: r.mensagem });
        return true;
      } catch (erro) {
        despachar({ tipo: 'falhou', idLocal, erro: mensagemDe(erro, 'Falha ao enviar a mensagem.') });
        return false;
      }
    },
    [meuId, meuNome],
  );

  const digitando = useCallback((sim: boolean) => {
    const e = estadoRef.current;
    if (!e) return;
    void api.post(`/chat/canais/${e.id}/digitando`, OkResposta, { digitando: sim }).catch(() => undefined);
  }, []);

  const acoes = useMemo<AcoesDaMensagem>(
    () => ({
      reagir: (id, emoji) => {
        api
          .post(`/chat/mensagens/${id}/reacoes`, Chat.ReacaoResposta, { emoji })
          .then((r) => despachar({ tipo: 'reacoes', id, reacoes: r.reacoes }))
          .catch((e: unknown) => avisoDoChat(mensagemDe(e, 'Não foi possível reagir.'), true));
      },
      escolherReacao: (id) =>
        setSeletor((s) => (s?.tipo === 'reacao' && s.id === id ? null : { tipo: 'reacao', id })),
      citar: (m) => {
        const texto = m.conteudo.trim().replace(/\n/g, ' ');
        const pontos = Array.from(texto);
        const trecho = pontos.slice(0, 140).join('') + (pontos.length > 140 ? '…' : '');
        controle.current?.citar(`> ${m.autorNome ?? 'Usuário removido'}: ${trecho}`);
      },
      abrirThread: (id) => abrirPainel({ tipo: 'thread', id }),
      fixar: (id) => {
        api
          .post(`/chat/mensagens/${id}/fixar`, Chat.FixarResposta)
          .then((r) => {
            despachar({ tipo: 'fixada', id, fixada: r.fixada, total: r.fixadas });
            avisoDoChat(r.fixada ? 'Mensagem fixada.' : 'Mensagem desafixada.');
          })
          .catch((e: unknown) => avisoDoChat(mensagemDe(e, 'Não foi possível fixar.'), true));
      },
      editar: async (id, conteudo) => {
        try {
          const r = await api.put(`/chat/mensagens/${id}`, Chat.EditarMensagemResposta, { conteudo });
          despachar({ tipo: 'editada', id, conteudo: r.conteudo });
          return true;
        } catch (e) {
          avisoDoChat(mensagemDe(e, 'Não foi possível editar.'), true);
          return false;
        }
      },
      excluir: (id) => {
        if (!window.confirm('Excluir esta mensagem?')) return;
        api
          .excluir(`/chat/mensagens/${id}`, Chat.ExcluirMensagemResposta)
          .then(() => {
            despachar({ tipo: 'excluida', id });
            avisoDoChat('Mensagem excluída.');
          })
          .catch((e: unknown) => avisoDoChat(mensagemDe(e, 'Não foi possível excluir.'), true));
      },
      reenviar: (m) => {
        despachar({ tipo: 'descartar', id: m.id });
        // web2-06: com as menções escolhidas no autocompletar (XC1).
        if (m.reenvio) void enviar(m.reenvio.conteudo, m.reenvio.arquivo, m.reenvio.mencoes);
      },
    }),
    [enviar, abrirPainel],
  );

  async function alternarFavorito() {
    if (!estado) return;
    try {
      const r = await api.post(`/chat/canais/${estado.id}/favorito`, Chat.FavoritoResposta);
      atualizarCanal(estado.id, (c) => ({ ...c, favorito: r.favorito }));
      avisoDoChat(r.favorito ? 'Canal adicionado aos favoritos.' : 'Canal removido dos favoritos.');
    } catch (e) {
      avisoDoChat(mensagemDe(e, 'Falha ao favoritar.'), true);
    }
  }

  async function sair() {
    setMenuAberto(false);
    if (!estado || !window.confirm('Sair deste canal?')) return;
    try {
      const r = await api.post(`/chat/canais/${estado.id}/sair`, Chat.MensagemResposta);
      avisar('sucesso', r.mensagem, '/chat');
      await cliente.invalidateQueries({ queryKey: CHAVE_CANAIS });
      void navegar('/chat');
    } catch (e) {
      avisar('erro', mensagemDe(e, 'Não foi possível sair do canal.'));
    }
  }

  async function carregarAnteriores() {
    const e = estadoRef.current;
    const primeira = e?.mensagens.find((m) => m.id > 0);
    if (!e || !primeira) return;
    try {
      const r = await api.get(
        `/chat/canais/${e.id}/mensagens/anteriores?antes=${primeira.id}`,
        Chat.AnterioresResposta,
      );
      alturaAntes.current = container.current?.scrollHeight ?? null;
      despachar({ tipo: 'anteriores', mensagens: r.mensagens, temMais: r.temMais });
    } catch (erro) {
      avisoDoChat(mensagemDe(erro, 'Não foi possível carregar.'), true);
    }
  }

  // ---------------------------------------------------------------------
  // Desenho
  // ---------------------------------------------------------------------
  const daLista = estado ? (canais.find((c) => c.id === estado.id) ?? estado.canal) : null;
  const direta = daLista?.tipo === 'direct';
  const parceiro = daLista?.interlocutor ?? null;
  const titulo = daLista
    ? direta
      ? (parceiro?.nome ?? 'Mensagem direta')
      : `#${daLista.nome ?? ''}`
    : 'Chat';
  useTituloDaTela(titulo);

  const ctxMensagem = useMemo<ContextoDaMensagem>(
    () => ({ meuId, pode, opcoes, emojis: mapaEmojis }),
    [meuId, pode, opcoes, mapaEmojis],
  );

  const aoContarMembros = useCallback((n: number) => despachar({ tipo: 'membros', quantos: n }), []);
  const aoAdicionarMembro = useCallback(() => despachar({ tipo: 'membroAdicionado' }), []);
  const fecharGaveta = useCallback(() => setGaveta(false), []);
  // web2-07: ao fechar o painel, o foco volta a quem o abriu (o botão do
  // cabeçalho ou a ação da mensagem) — ou à conversa, se ele saiu da tela.
  const fecharPainel = useCallback(() => {
    setPainel(null);
    const quem = abridorDoPainel.current;
    abridorDoPainel.current = null;
    requestAnimationFrame(() => {
      if (quem?.isConnected) quem.focus();
      else container.current?.focus();
    });
  }, []);

  function lista(): ReactNode[] {
    if (!estado) return [];
    const nos: ReactNode[] = [];
    let ultimoDia = '';
    let anterior: MensagemTela | null = null;
    const podeApagarDeOutros = pode('chat.moderate');
    for (const m of estado.mensagens) {
      const dia = diaDe(m.criadaEm);
      if (dia !== ultimoDia) {
        ultimoDia = dia;
        anterior = null;
        nos.push(
          <div key={`d${dia}`} className="message-date-divider" role="separator" aria-label={dataBr(dia)}>
            <span>{dataBr(dia)}</span>
          </div>,
        );
      }
      if (m.tipo === 'system') {
        nos.push(<MensagemDeSistema key={m.id} m={m} />);
        anterior = null;
        continue;
      }
      const compacta =
        anterior !== null &&
        anterior.autorId === m.autorId &&
        msDoBanco(m.criadaEm) - msDoBanco(anterior.criadaEm) < 300_000;
      const minha = m.autorId === meuId;
      const podeApagar = podeApagarDeOutros || (minha && pode('chat.delete'));
      const restam = ignoraJanela ? Infinity : segundosParaExcluir(m, janela, estado.desvio, agora);
      nos.push(
        <Mensagem
          key={m.id}
          m={m}
          compacta={compacta}
          destacada={destacada === m.id}
          podeExcluir={podeApagar && restam > 0}
          ctx={ctxMensagem}
          acoes={acoes}
        />,
      );
      anterior = m;
    }
    return nos;
  }

  function soltar(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.classList.remove('drag-over');
    const f = e.dataTransfer?.files?.[0];
    if (f && podeEnviar) setArquivo(f);
  }

  const semCanais = canaisQ.isSuccess && canais.length === 0 && !idDaUrl;

  return (
    <div className="chat-mod chat-wrapper" id="chatWrapper">
      <ListaDeCanais
        canais={canais}
        atual={estado?.id ?? canalId}
        meuNome={meuNome}
        status={status}
        mudarStatus={(s) => void mudarStatus(s)}
        pode={pode}
        aberta={gaveta}
        fechar={fecharGaveta}
        novaDireta={() => setNovaDireta(true)}
      />

      <section className="chat-main" id="chatMain" aria-label="Conversa" inert={gaveta && estreita}>
        <h1 className="visually-hidden">{titulo}</h1>
        <div className="visually-hidden" aria-live="polite" aria-atomic="true">
          {anuncio.texto && (
            <p key={anuncio.n} className="m-0">
              {anuncio.texto}
            </p>
          )}
        </div>
        {canaisQ.isError && !estado ? (
          <div className="no-channel-selected">
            <div className="alert alert-danger" role="alert">
              {mensagemDe(canaisQ.error, 'Não foi possível carregar as conversas.')}{' '}
              <button type="button" className="btn btn-link p-0" onClick={() => void canaisQ.refetch()}>
                Tentar de novo
              </button>
            </div>
          </div>
        ) : semCanais ? (
          <div className="no-channel-selected">
            <button
              type="button"
              className="btn btn-sm btn-icon d-lg-none mb-3"
              aria-label="Abrir lista de conversas"
              onClick={() => setGaveta(true)}
            >
              <i className="bi bi-list fs-4" aria-hidden="true" />
            </button>
            <div className="empty-state">
              <i className="bi bi-chat-dots display-1 text-muted" aria-hidden="true" />
              <h2 className="h4 mt-3">Comunicação — {me.marca.nome}</h2>
              <p className="text-muted">Selecione um canal ou inicie uma conversa direta.</p>
              <div className="d-flex gap-2 mt-3 justify-content-center flex-wrap">
                {pode('channels.view') && (
                  <Link to="/chat/canais" className="btn btn-primary btn-sm">
                    <i className="bi bi-hash me-1" aria-hidden="true" /> Explorar canais
                  </Link>
                )}
                {pode('channels.create') && (
                  <Link to="/chat/canais/novo" className="btn btn-outline-primary btn-sm">
                    <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Criar canal
                  </Link>
                )}
              </div>
            </div>
          </div>
        ) : carga === 'erro' ? (
          <div className="no-channel-selected">
            <div className="alert alert-danger" role="alert">
              {erroCarga}{' '}
              <button type="button" className="btn btn-link p-0" onClick={() => setVersao((v) => v + 1)}>
                Tentar de novo
              </button>
            </div>
          </div>
        ) : !estado || carga === 'carregando' || !daLista ? (
          <div className="no-channel-selected">
            <div className="d-flex align-items-center gap-2 text-muted" role="status">
              <span className="spinner-border spinner-border-sm" aria-hidden="true" />
              <span>Carregando…</span>
            </div>
          </div>
        ) : (
          <>
            <div className="channel-header">
              <button
                type="button"
                className="btn btn-sm btn-icon d-lg-none me-1"
                aria-label="Abrir lista de conversas"
                aria-expanded={gaveta}
                aria-controls="chatSidebar"
                onClick={() => setGaveta(true)}
              >
                <i className="bi bi-list" aria-hidden="true" />
              </button>
              <div className="channel-header-info">
                {direta ? (
                  <>
                    <h2 className="channel-title">
                      <span
                        className={`dm-status ${parceiro?.presenca ?? 'offline'}`}
                        title={ROTULO_DA_PRESENCA[parceiro?.presenca ?? 'offline']}
                      />
                      <span className="visually-hidden">
                        {ROTULO_DA_PRESENCA[parceiro?.presenca ?? 'offline']}:{' '}
                      </span>
                      <span className="channel-title-texto">{parceiro?.nome ?? 'Mensagem direta'}</span>
                    </h2>
                    {parceiro?.cargo && <span className="channel-meta">{parceiro.cargo}</span>}
                  </>
                ) : (
                  <>
                    <h2 className="channel-title">
                      <i
                        className={`bi bi-${daLista.tipo === 'private' ? 'lock' : 'hash'} me-1`}
                        aria-hidden="true"
                      />
                      <span className="channel-title-texto">{daLista.nome}</span>
                    </h2>
                    <span className="channel-meta">{daLista.topico || daLista.descricao || ''}</span>
                  </>
                )}
              </div>
              <div className="channel-header-actions">
                <button
                  type="button"
                  className={`btn-icon${daLista.favorito ? ' is-favorite' : ''}`}
                  title="Favorito"
                  aria-label="Favorito"
                  aria-pressed={daLista.favorito}
                  onClick={() => void alternarFavorito()}
                >
                  <i className={`bi ${daLista.favorito ? 'bi-star-fill' : 'bi-star'}`} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  title="Mensagens fixadas"
                  aria-label={`Mensagens fixadas${estado.fixadas ? ` (${estado.fixadas})` : ''}`}
                  onClick={() => abrirPainel({ tipo: 'fixadas' })}
                >
                  <i className="bi bi-pin-angle" aria-hidden="true" />
                  {estado.fixadas > 0 && (
                    <span className="badge-count" aria-hidden="true">
                      {estado.fixadas}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  title="Membros"
                  aria-label={`Membros (${estado.quantosMembros})`}
                  onClick={() => abrirPainel({ tipo: 'membros' })}
                >
                  <i className="bi bi-people" aria-hidden="true" />
                  <span className="badge-count" aria-hidden="true">
                    {estado.quantosMembros}
                  </span>
                </button>
                {!direta && (
                  <MenuDoCanal
                    aberto={menuAberto}
                    setAberto={setMenuAberto}
                    canalId={estado.id}
                    podeGerir={estado.podeGerir}
                    geral={daLista.geral}
                    convidar={() => {
                      setMenuAberto(false);
                      setConvidar(true);
                    }}
                    sair={() => void sair()}
                  />
                )}
              </div>
            </div>

            <div
              className="messages-container"
              id="messagesContainer"
              ref={container}
              onScroll={() => {
                if (naoVistas > 0 && noFim()) setNaoVistas(0);
              }}
              onDragOver={(e) => {
                if (!podeEnviar) return;
                e.preventDefault();
                e.currentTarget.classList.add('drag-over');
              }}
              onDragLeave={(e) => e.currentTarget.classList.remove('drag-over')}
              onDrop={soltar}
            >
              <div className="messages-list" id="messagesList">
                {estado.temMais && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary load-older"
                    onClick={() => void carregarAnteriores()}
                  >
                    <i className="bi bi-arrow-up-circle me-1" aria-hidden="true" />
                    Carregar mensagens anteriores
                  </button>
                )}
                {estado.mensagens.length === 0 && (
                  <div className="messages-empty" id="messagesEmpty">
                    <div className="empty-icon" aria-hidden="true">
                      <i className={`bi bi-${direta ? 'chat-heart' : 'hash'}`} />
                    </div>
                    <h3>
                      {direta
                        ? `Início da conversa com ${parceiro?.nome ?? 'Usuário'}`
                        : `Bem-vindo ao #${daLista.nome ?? ''}`}
                    </h3>
                    <p className="text-muted">
                      {!direta && daLista.descricao
                        ? daLista.descricao
                        : 'Envie a primeira mensagem para iniciar a conversa.'}
                    </p>
                  </div>
                )}
                {lista()}
              </div>
              {estado.digitando.length > 0 && (
                <div className="typing-indicator" id="typingIndicator">
                  <div className="typing-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </div>
                  <span id="typingText">
                    {estado.digitando.map((d) => d.nome).join(', ')}
                    {estado.digitando.length > 1 ? ' estão digitando...' : ' está digitando...'}
                  </span>
                </div>
              )}
            </div>
            {naoVistas > 0 && (
              <button
                type="button"
                className="unread-bar"
                onClick={() => {
                  const c = container.current;
                  if (c) c.scrollTop = c.scrollHeight;
                  setNaoVistas(0);
                }}
              >
                <i className="bi bi-arrow-down me-1" aria-hidden="true" /> {naoVistas} nova
                {naoVistas > 1 ? 's' : ''} mensage{naoVistas > 1 ? 'ns' : 'm'}
              </button>
            )}

            <div className="message-input-area">
              {!podeEnviar ? (
                <div className="readonly-notice">
                  <i className="bi bi-lock-fill me-2" aria-hidden="true" />
                  {!pode('chat.create')
                    ? 'Você não tem permissão para enviar mensagens.'
                    : 'Este canal está em modo somente leitura.'}
                </div>
              ) : (
                <Compositor
                  placeholder={
                    direta ? `Mensagem para ${parceiro?.nome ?? ''}` : `Mensagem para #${daLista.nome ?? ''}`
                  }
                  arquivo={arquivo}
                  setArquivo={setArquivo}
                  enviar={enviar}
                  digitando={digitando}
                  abrirEmojis={() =>
                    setSeletor((s) => (s?.tipo === 'compositor' ? null : { tipo: 'compositor' }))
                  }
                  controle={controle}
                  meuId={meuId}
                  focoInicial={focoInicial}
                />
              )}
              {seletor && (
                <SeletorDeEmoji
                  emojis={emojisQ.data ?? []}
                  paraReacao={seletor.tipo === 'reacao'}
                  fechar={() => setSeletor(null)}
                  escolher={(emoji) => {
                    if (seletor.tipo === 'reacao') acoes.reagir(seletor.id, emoji);
                    else controle.current?.inserir(`${emoji} `);
                    setSeletor(null);
                  }}
                />
              )}
            </div>
          </>
        )}
      </section>

      {painel && estado && (
        <Painel
          painel={painel}
          fechar={fecharPainel}
          canalId={estado.id}
          meuId={meuId}
          opcoes={opcoes}
          podeResponder={podeEnviar}
          aoResponder={(paiId) => despachar({ tipo: 'respostas', id: paiId, mais: 1 })}
          irPara={irPara}
          aoContarMembros={aoContarMembros}
        />
      )}

      <NovaDireta aberta={novaDireta} fechar={() => setNovaDireta(false)} meuId={meuId} />
      {estado && (
        <Convidar
          aberta={convidar}
          fechar={() => setConvidar(false)}
          meuId={meuId}
          canalId={estado.id}
          aoAdicionar={aoAdicionarMembro}
        />
      )}
    </div>
  );
}

/** O "Mais opções" do cabeçalho de um canal (o dropdown do chat/index.php). */
function MenuDoCanal({
  aberto,
  setAberto,
  canalId,
  podeGerir,
  geral,
  convidar,
  sair,
}: {
  aberto: boolean;
  setAberto: (v: boolean) => void;
  canalId: number;
  podeGerir: boolean;
  geral: boolean;
  convidar: () => void;
  sair: () => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!aberto) return;
    area.current?.querySelector<HTMLElement>('.dropdown-item')?.focus();
    function tecla(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setAberto(false);
        botao.current?.focus();
      }
    }
    function fora(e: PointerEvent) {
      if (!area.current?.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener('keydown', tecla);
    document.addEventListener('pointerdown', fora);
    return () => {
      document.removeEventListener('keydown', tecla);
      document.removeEventListener('pointerdown', fora);
    };
  }, [aberto, setAberto]);
  return (
    <div className="dropdown" ref={area}>
      <button
        ref={botao}
        type="button"
        className="btn-icon"
        title="Mais opções"
        aria-label="Mais opções"
        aria-expanded={aberto}
        aria-haspopup="true"
        onClick={() => setAberto(!aberto)}
      >
        <i className="bi bi-three-dots-vertical" aria-hidden="true" />
      </button>
      <ul className={`dropdown-menu dropdown-menu-end${aberto ? ' show' : ''}`}>
        {podeGerir && (
          <>
            <li>
              <Link className="dropdown-item" to={`/chat/canal/${canalId}/editar`}>
                <i className="bi bi-pencil me-2" aria-hidden="true" />
                Editar canal
              </Link>
            </li>
            <li>
              <Link className="dropdown-item" to={`/chat/canal/${canalId}/configuracoes`}>
                <i className="bi bi-gear me-2" aria-hidden="true" />
                Configurações do canal
              </Link>
            </li>
            <li>
              <button type="button" className="dropdown-item" onClick={convidar}>
                <i className="bi bi-person-plus me-2" aria-hidden="true" />
                Convidar pessoas
              </button>
            </li>
            <li>
              <hr className="dropdown-divider" />
            </li>
          </>
        )}
        {!geral ? (
          <li>
            <button type="button" className="dropdown-item text-danger" onClick={sair}>
              <i className="bi bi-box-arrow-left me-2" aria-hidden="true" />
              Sair do canal
            </button>
          </li>
        ) : (
          <li>
            <span className="dropdown-item-text text-muted small">Canal geral: todos participam.</span>
          </li>
        )}
      </ul>
    </div>
  );
}
