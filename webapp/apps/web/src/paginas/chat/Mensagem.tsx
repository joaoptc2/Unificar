/**
 * Uma mensagem do canal — o partial chat/_message.php e o renderMessage do
 * chat.js: avatar com as iniciais, autor, hora, "(editada)", "fixada", o
 * conteúdo (conteudo.tsx, nunca HTML), os anexos (só pela API), o link da
 * thread, as reações e as ações (reagir, citar, thread, fixar, editar,
 * excluir). A edição é no lugar: Enter salva, Shift+Enter quebra a linha,
 * Esc cancela.
 */
import { memo, useEffect, useRef, useState } from 'react';
import type { Chat } from '@unificar/shared';
import type { Pode } from '../../permissoes';
import { dataHoraBr, horaDe, iniciais, tamanhoEmTexto, urlDoAnexo } from './comum';
import { Conteudo, type OpcoesDoConteudo } from './conteudo';
import type { MensagemTela } from './estado';

export interface AcoesDaMensagem {
  reagir: (id: number, emoji: string) => void;
  escolherReacao: (id: number) => void;
  citar: (m: MensagemTela) => void;
  abrirThread: (id: number) => void;
  fixar: (id: number) => void;
  editar: (id: number, conteudo: string) => Promise<boolean>;
  excluir: (id: number) => void;
  reenviar: (m: MensagemTela) => void;
}

export interface ContextoDaMensagem {
  meuId: number;
  pode: Pode<'chat'>;
  opcoes: OpcoesDoConteudo;
  /** Um emoji personalizado (':nome:') → imagem; os outros, o próprio texto. */
  emojis: ReadonlyMap<string, string>;
}

export function ImagemOuEmoji({ emoji, emojis }: { emoji: string; emojis: ReadonlyMap<string, string> }) {
  const m = /^:([a-z0-9_]+):$/.exec(emoji);
  const url = m ? emojis.get(m[1]!) : undefined;
  if (url) return <img src={url} alt={emoji} className="custom-emoji-img" />;
  return <>{emoji}</>;
}

export function Anexos({ anexos }: { anexos: Chat.AnexoMensagem[] }) {
  if (anexos.length === 0) return null;
  return (
    <div className="message-attachments">
      {anexos.map((a) =>
        a.imagem ? (
          <a
            key={a.id}
            href={urlDoAnexo(a.id)}
            target="_blank"
            rel="noopener noreferrer"
            className="msg-image-link"
            title={a.nome}
          >
            <img src={urlDoAnexo(a.id)} alt={a.nome} className="msg-image-preview" loading="lazy" />
          </a>
        ) : (
          <a
            key={a.id}
            href={urlDoAnexo(a.id)}
            target="_blank"
            rel="noopener noreferrer"
            className="attachment-card"
            download
          >
            <i className="bi bi-file-earmark-arrow-down" aria-hidden="true" />
            <span className="attachment-name">{a.nome}</span>
            <span className="attachment-size">{tamanhoEmTexto(a.bytes)}</span>
          </a>
        ),
      )}
    </div>
  );
}

function rotuloDasRespostas(n: number): string {
  return `${n} resposta${n === 1 ? '' : 's'}`;
}

export function MensagemDeSistema({ m }: { m: MensagemTela }) {
  return (
    <div className="message-system" id={`msg-${m.id}`} data-message-id={m.id}>
      <i className="bi bi-info-circle me-1" aria-hidden="true" />
      {m.conteudo}
      <small className="text-muted ms-2">{horaDe(m.criadaEm)}</small>
    </div>
  );
}

/**
 * `podeExcluir` vem de fora: quem desenha a lista recalcula a janela de
 * exclusão a cada segundo, e só a mensagem cujo botão some se redesenha.
 */
export const Mensagem = memo(function Mensagem({
  m,
  compacta,
  destacada,
  podeExcluir,
  ctx,
  acoes,
}: {
  m: MensagemTela;
  compacta: boolean;
  destacada: boolean;
  podeExcluir: boolean;
  ctx: ContextoDaMensagem;
  acoes: AcoesDaMensagem;
}) {
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState('');
  const [salvando, setSalvando] = useState(false);
  const caixa = useRef<HTMLTextAreaElement>(null);
  // web2-07: depois de salvar ou cancelar a edição, o foco volta ao "Editar"
  // (a caixa sai da tela e o foco caía no <body>).
  const botaoEditar = useRef<HTMLButtonElement>(null);
  const voltarAoEditar = useRef(false);
  const terminarEdicao = () => {
    voltarAoEditar.current = true;
    setEditando(false);
  };
  useEffect(() => {
    if (editando || !voltarAoEditar.current) return;
    voltarAoEditar.current = false;
    botaoEditar.current?.focus();
  }, [editando]);
  const minha = m.autorId === ctx.meuId;
  const local = m.id < 0;
  const podeEditar = !local && minha && ctx.pode('chat.edit') && m.tipo !== 'system';
  const autor = m.autorNome ?? 'Usuário removido';

  useEffect(() => {
    if (!editando) return;
    const t = caixa.current;
    if (!t) return;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }, [editando]);

  function crescer(t: HTMLTextAreaElement) {
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight, 160)}px`;
  }

  async function salvar() {
    const v = rascunho.trim();
    if (!v || salvando) return;
    if (v === m.conteudo) {
      terminarEdicao();
      return;
    }
    setSalvando(true);
    await acoes.editar(m.id, v);
    setSalvando(false);
    terminarEdicao();
  }

  const classes = ['message'];
  if (compacta) classes.push('message-compact');
  if (minha) classes.push('message-mine');
  if (m.fixada) classes.push('message-pinned');
  if (m.respostas > 0) classes.push('has-thread');
  if (m.pendente) classes.push('message-pending');
  if (m.falha) classes.push('message-failed');
  if (destacada) classes.push('message-highlight');

  return (
    <div
      className={classes.join(' ')}
      id={`msg-${m.id}`}
      data-message-id={m.id}
      data-mine={minha ? 1 : 0}
      role="article"
      aria-label={`${autor}, ${horaDe(m.criadaEm)}`}
    >
      <div className="message-avatar" aria-hidden="true">
        <span className="avatar-initials">{iniciais(m.autorNome)}</span>
      </div>
      <div className="message-body">
        <div className="message-header">
          <span className="message-author">{autor}</span>
          <span className="message-time" title={local ? undefined : dataHoraBr(m.criadaEm)}>
            {horaDe(m.criadaEm)}
          </span>
          {m.editada && <span className="message-edited">(editada)</span>}
          {m.fixada && (
            <span className="message-pin-flag">
              <i className="bi bi-pin-angle-fill" aria-hidden="true" /> fixada
            </span>
          )}
        </div>
        <div className="message-content">
          {editando ? (
            <>
              <textarea
                ref={caixa}
                className="message-input edit-box"
                rows={2}
                aria-label="Editar mensagem"
                value={rascunho}
                onChange={(e) => {
                  setRascunho(e.target.value);
                  crescer(e.target);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    terminarEdicao();
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void salvar();
                  }
                }}
              />
              <div className="edit-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm save-edit"
                  disabled={salvando}
                  onClick={() => void salvar()}
                >
                  Salvar
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm cancel-edit ms-1"
                  onClick={() => terminarEdicao()}
                >
                  Cancelar
                </button>
                <small className="text-muted ms-2">Enter salva · Esc cancela</small>
              </div>
            </>
          ) : (
            <Conteudo texto={m.conteudo} opcoes={ctx.opcoes} />
          )}
          {m.falha && (
            <div className="send-error" role="alert">
              <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
              {m.falha}{' '}
              <button type="button" className="btn btn-link btn-sm p-0" onClick={() => acoes.reenviar(m)}>
                Reenviar
              </button>
            </div>
          )}
        </div>
        <Anexos anexos={m.anexos} />
        {m.respostas > 0 && (
          <button type="button" className="thread-link" onClick={() => acoes.abrirThread(m.id)}>
            <i className="bi bi-chat-right-text me-1" aria-hidden="true" />
            <span className="thread-count">{rotuloDasRespostas(m.respostas)}</span>
          </button>
        )}
        <div className="message-reactions">
          {m.reacoes.map((r) => (
            <button
              key={r.emoji}
              type="button"
              className={`reaction-badge${r.usuarios.includes(ctx.meuId) ? ' active' : ''}`}
              title={r.nomes.join(', ')}
              aria-pressed={r.usuarios.includes(ctx.meuId)}
              aria-label={`${r.emoji} ${r.quantos}: ${r.nomes.join(', ')}`}
              disabled={local}
              onClick={() => acoes.reagir(m.id, r.emoji)}
            >
              <span className="reaction-emoji">
                <ImagemOuEmoji emoji={r.emoji} emojis={ctx.emojis} />
              </span>{' '}
              <small>{r.quantos}</small>
            </button>
          ))}
        </div>
      </div>
      {!local && !editando && (
        <div className="message-actions" role="toolbar" aria-label="Ações da mensagem">
          <button
            type="button"
            className="btn-action-sm"
            title="Reagir"
            aria-label="Reagir"
            data-abre-emoji
            onClick={() => acoes.escolherReacao(m.id)}
          >
            <i className="bi bi-emoji-smile" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn-action-sm"
            title="Citar"
            aria-label="Citar"
            onClick={() => acoes.citar(m)}
          >
            <i className="bi bi-quote" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn-action-sm"
            title="Responder em thread"
            aria-label="Responder em thread"
            onClick={() => acoes.abrirThread(m.id)}
          >
            <i className="bi bi-chat-right-text" aria-hidden="true" />
          </button>
          {ctx.pode('chat.moderate') && (
            <button
              type="button"
              className="btn-action-sm"
              title={m.fixada ? 'Desafixar' : 'Fixar'}
              aria-label={m.fixada ? 'Desafixar' : 'Fixar'}
              onClick={() => acoes.fixar(m.id)}
            >
              <i className="bi bi-pin-angle" aria-hidden="true" />
            </button>
          )}
          {podeEditar && (
            <button
              ref={botaoEditar}
              type="button"
              className="btn-action-sm"
              title="Editar"
              aria-label="Editar"
              onClick={() => {
                setRascunho(m.conteudo);
                setEditando(true);
              }}
            >
              <i className="bi bi-pencil" aria-hidden="true" />
            </button>
          )}
          {podeExcluir && !local && (
            <button
              type="button"
              className="btn-action-sm text-danger"
              title="Excluir"
              aria-label="Excluir"
              onClick={() => acoes.excluir(m.id)}
            >
              <i className="bi bi-trash" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
});
