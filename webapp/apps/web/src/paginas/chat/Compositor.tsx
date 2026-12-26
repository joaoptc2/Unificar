/**
 * O compositor do chat (#messageForm do chat/index.php e o chat.js): a caixa
 * que cresce até 160 px, Enter envia e Shift+Enter quebra a linha, o clipe
 * do anexo (com o nome e o tamanho do escolhido e o "x" para tirar), o botão
 * do emoji, o "digitando" e o autocompletar das menções (@ + letras: as
 * coletivas @canal e @here e as pessoas; ↑ ↓ Tab escolhem, Enter confirma,
 * Esc fecha). Os ids escolhidos no autocompletar vão com a mensagem (XC1):
 * o servidor só os usa se o texto ainda tem o nome deles.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { Chat } from '@unificar/shared';
import { api } from '../../api';
import { ROTULO_DA_PRESENCA, tamanhoDoEscolhido } from './comum';

export interface ControleDoCompositor {
  /** Insere no cursor (o emoji escolhido). */
  inserir: (texto: string) => void;
  /** A citação ("> autor: texto…") no começo da caixa. */
  citar: (linha: string) => void;
  focar: () => void;
}

/** O que o seletor de arquivo aceita (o accept do PHP). */
export const ACEITOS = 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.txt,.csv,.md';

const RE_MENCAO_NO_CURSOR = /(^|\s)@([\p{L}\p{N}_.-]{1,30})$/u;
const COLETIVAS = [
  { chave: 'canal', rotulo: 'Todos do canal' },
  { chave: 'here', rotulo: 'Quem está online' },
] as const;

interface Sugestao {
  token: string;
  id: number | null;
  rotulo: string;
  detalhe: string | null;
  presenca: Chat.Presenca | null;
}

/** O token do nome (o data-token do chat.js): os espaços viram pontos. */
export function tokenDoNome(nome: string): string {
  return nome.trim().replace(/\s+/g, '.');
}

export function Compositor({
  placeholder,
  arquivo,
  setArquivo,
  enviar,
  digitando,
  abrirEmojis,
  controle,
  meuId,
  focoInicial,
}: {
  placeholder: string;
  arquivo: File | null;
  setArquivo: (f: File | null) => void;
  enviar: (conteudo: string, arquivo: File | null, mencoes: number[]) => Promise<boolean>;
  digitando: (sim: boolean) => void;
  abrirEmojis: () => void;
  controle: MutableRefObject<ControleDoCompositor | null>;
  meuId: number;
  focoInicial: number;
}) {
  const [texto, setTexto] = useState('');
  const [sugestoes, setSugestoes] = useState<Sugestao[]>([]);
  const [selecionada, setSelecionada] = useState(0);
  const caixa = useRef<HTMLTextAreaElement>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const escolhidas = useRef(new Map<string, number>());
  const seqMencao = useRef(0);
  const idLista = useId();
  const estadoDigitando = useRef({
    ligado: false,
    ultimo: 0,
    timer: 0 as unknown as ReturnType<typeof setTimeout>,
  });
  /**
   * Onde pôr o cursor quando a caixa receber o texto novo da escolha da
   * menção, do emoji ou da citação ('fim': depois do último caractere).
   * Aplicado no commit do React (useLayoutEffect), antes de qualquer tecla
   * seguinte: num requestAnimationFrame, o que se digitasse antes do quadro
   * (aparelho lento) ficava com o cursor puxado para trás, e a mensagem saía
   * embaralhada ("oi @Ana.Conversa o bem?tud"; rev6b-01, porte-chat.md §19.10).
   */
  const cursorPendente = useRef<number | 'fim' | null>(null);
  useLayoutEffect(() => {
    const pos = cursorPendente.current;
    const t = caixa.current;
    if (pos === null || !t) return;
    cursorPendente.current = null;
    const p = pos === 'fim' ? t.value.length : pos;
    t.focus();
    t.setSelectionRange(p, p);
    // Quem fecha no mesmo gesto pode levar o foco depois deste commit (o
    // seletor de emoji o devolve ao botão que o abriu): no próximo quadro o
    // foco volta à caixa, sem mexer no cursor — o que já foi digitado nela
    // fica onde está.
    requestAnimationFrame(() => {
      if (t.isConnected && document.activeElement !== t) t.focus();
    });
  });

  function crescer() {
    const t = caixa.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight, 160)}px`;
  }
  useEffect(crescer, [texto]);

  useEffect(() => {
    controle.current = {
      inserir(s) {
        const t = caixa.current;
        const ini = t?.selectionStart ?? texto.length;
        const fim = t?.selectionEnd ?? texto.length;
        cursorPendente.current = ini + s.length;
        setTexto((v) => v.slice(0, ini) + s + v.slice(fim));
      },
      citar(linha) {
        cursorPendente.current = 'fim';
        setTexto((v) => `${linha}\n${v}`);
      },
      focar() {
        caixa.current?.focus();
      },
    };
  });

  // O autofocus do PHP: ao abrir cada canal (não no celular, onde abriria o teclado).
  useEffect(() => {
    if (focoInicial === 0) return;
    if (window.matchMedia?.('(hover: none)').matches) return;
    caixa.current?.focus();
  }, [focoInicial]);

  // "Digitando" (CH33, XC8): liga ao digitar, renova a cada 3 s enquanto há
  // texto, desliga 3 s depois da última tecla ou ao enviar.
  function pararDeDigitar() {
    const d = estadoDigitando.current;
    clearTimeout(d.timer);
    if (!d.ligado) return;
    d.ligado = false;
    digitando(false);
  }
  function aoDigitar(valor: string) {
    const d = estadoDigitando.current;
    if (!valor.trim()) {
      pararDeDigitar();
      return;
    }
    const agora = Date.now();
    if (!d.ligado || agora - d.ultimo >= Chat.INTERVALOS_CHAT.renovarDigitando) {
      d.ligado = true;
      d.ultimo = agora;
      digitando(true);
    }
    clearTimeout(d.timer);
    d.timer = setTimeout(pararDeDigitar, Chat.INTERVALOS_CHAT.renovarDigitando);
  }
  useEffect(() => () => clearTimeout(estadoDigitando.current.timer), []);

  async function procurarMencao(valor: string, cursor: number) {
    const antes = valor.slice(0, cursor);
    const m = RE_MENCAO_NO_CURSOR.exec(antes);
    if (!m) {
      setSugestoes([]);
      return;
    }
    const busca = m[2]!;
    const seq = ++seqMencao.current;
    let pessoas: Chat.PessoaChat[];
    try {
      pessoas = (await api.get(`/chat/usuarios?q=${encodeURIComponent(busca)}`, Chat.UsuariosResposta))
        .pessoas;
    } catch {
      pessoas = [];
    }
    if (seq !== seqMencao.current) return;
    const grupos: Sugestao[] = COLETIVAS.filter((g) => g.chave.startsWith(busca.toLowerCase())).map((g) => ({
      token: g.chave,
      id: null,
      rotulo: `@${g.chave}`,
      detalhe: g.rotulo,
      presenca: null,
    }));
    const lista: Sugestao[] = [
      ...grupos,
      ...pessoas
        .filter((p) => p.id !== meuId)
        .map((p) => ({
          token: tokenDoNome(p.nome),
          id: p.id,
          rotulo: p.nome,
          detalhe: p.cargo,
          presenca: p.presenca,
        })),
    ];
    setSugestoes(lista);
    setSelecionada(0);
  }

  function escolher(s: Sugestao) {
    const t = caixa.current;
    const cursor = t?.selectionStart ?? texto.length;
    const antes = texto.slice(0, cursor).replace(/@[\p{L}\p{N}_.-]{1,30}$/u, `@${s.token} `);
    const novo = antes + texto.slice(cursor);
    if (s.id !== null) escolhidas.current.set(s.token, s.id);
    cursorPendente.current = antes.length;
    setTexto(novo);
    setSugestoes([]);
  }

  async function mandar() {
    const conteudo = texto.trim();
    if (!conteudo && !arquivo) return;
    setSugestoes([]);
    // XC1: só os ids cujo nome ainda está no texto.
    const mencoes = [...escolhidas.current]
      .filter(([token]) => conteudo.includes(`@${token}`))
      .map(([, id]) => id);
    const anexo = arquivo;
    const escolhidasDoEnvio = new Map(escolhidas.current);
    setTexto('');
    setArquivo(null);
    if (arquivoRef.current) arquivoRef.current.value = '';
    escolhidas.current.clear();
    pararDeDigitar();
    const ok = await enviar(conteudo, anexo, mencoes);
    // O anexo falhou: o texto volta para a caixa (como o chat.js), com as
    // menções escolhidas no autocompletar (web2-06).
    if (!ok && anexo) {
      setTexto((v) => {
        if (v !== '') return v;
        escolhidas.current = escolhidasDoEnvio;
        return conteudo;
      });
    }
  }

  const aberta = sugestoes.length > 0;

  return (
    <form
      id="messageForm"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        void mandar();
      }}
    >
      <div className="input-row">
        <button
          type="button"
          className="btn-icon"
          title="Anexar arquivo"
          aria-label="Anexar arquivo"
          onClick={() => arquivoRef.current?.click()}
        >
          <i className="bi bi-paperclip" aria-hidden="true" />
        </button>
        <input
          ref={arquivoRef}
          type="file"
          hidden
          accept={ACEITOS}
          aria-label="Arquivo do anexo"
          data-teste="anexo-do-chat"
          onChange={(e) => {
            setArquivo(e.target.files?.[0] ?? null);
            caixa.current?.focus();
          }}
        />
        <div className="message-input-wrapper">
          <textarea
            ref={caixa}
            className="message-input"
            rows={1}
            placeholder={placeholder}
            aria-label={placeholder}
            // web1-06: o campo que abre a lista de menções é um combobox
            // (aria-expanded, aria-controls e aria-activedescendant só valem nele).
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={aberta}
            aria-controls={aberta ? idLista : undefined}
            aria-activedescendant={aberta ? `${idLista}-${selecionada}` : undefined}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              aoDigitar(e.target.value);
              void procurarMencao(e.target.value, e.target.selectionStart);
            }}
            onKeyDown={(e) => {
              if (aberta && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Tab')) {
                e.preventDefault();
                const d = e.key === 'ArrowUp' ? -1 : 1;
                setSelecionada((i) => (i + d + sugestoes.length) % sugestoes.length);
                return;
              }
              if (aberta && e.key === 'Enter') {
                e.preventDefault();
                const s = sugestoes[selecionada] ?? sugestoes[0];
                if (s) escolher(s);
                return;
              }
              if (e.key === 'Escape') {
                // web1-03: Esc com as menções abertas fecha só as menções (o
                // painel da direita não fecha junto).
                if (aberta) {
                  e.preventDefault();
                  setSugestoes([]);
                }
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void mandar();
              }
            }}
            // A lista fecha 150 ms depois de sair da caixa — só se o foco não
            // voltou a ela: o fechar de uma saída anterior (o clique no
            // painel, por exemplo) não leva a lista aberta depois da volta.
            onBlur={() =>
              setTimeout(() => {
                if (document.activeElement !== caixa.current) setSugestoes([]);
              }, 150)
            }
          />
        </div>
        <button
          type="button"
          className="btn-icon"
          title="Emoji"
          aria-label="Emoji"
          data-abre-emoji
          onClick={abrirEmojis}
        >
          <i className="bi bi-emoji-smile" aria-hidden="true" />
        </button>
        <button
          type="submit"
          className="btn btn-primary btn-sm btn-send"
          title="Enviar (Enter)"
          aria-label="Enviar"
        >
          <i className="bi bi-send-fill" aria-hidden="true" />
        </button>
      </div>
      {arquivo && (
        <div className="attach-preview">
          <div className="attach-item">
            <i className="bi bi-paperclip me-1" aria-hidden="true" />
            <span className="attach-item-nome">{arquivo.name}</span>
            <small className="text-muted ms-1">{tamanhoDoEscolhido(arquivo.size)}</small>
            <button
              type="button"
              className="btn-close btn-close-sm ms-2"
              aria-label="Remover anexo"
              onClick={() => {
                setArquivo(null);
                if (arquivoRef.current) arquivoRef.current.value = '';
                caixa.current?.focus();
              }}
            />
          </div>
        </div>
      )}
      <div className="composer-hint">
        Enter envia · Shift+Enter quebra linha · @nome menciona · @canal / @here avisam a todos
      </div>
      {aberta && (
        <div className="mention-dropdown">
          <div id={idLista} role="listbox" aria-label="Mencionar">
            {sugestoes.map((s, i) => (
              <div
                key={`${s.token}-${s.id ?? 'g'}`}
                id={`${idLista}-${i}`}
                role="option"
                aria-selected={i === selecionada}
                className={`mention-item${i === selecionada ? ' selected' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  escolher(s);
                }}
              >
                {s.id === null ? (
                  <span className="mention-group-icon">
                    <i className="bi bi-people" aria-hidden="true" />
                  </span>
                ) : (
                  <span
                    className={`dm-status ${s.presenca ?? 'offline'}`}
                    title={ROTULO_DA_PRESENCA[s.presenca ?? 'offline']}
                  />
                )}
                <span>
                  {s.id === null ? <strong>{s.rotulo}</strong> : s.rotulo}
                  {s.detalhe && <small className="text-muted"> {s.detalhe}</small>}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </form>
  );
}
