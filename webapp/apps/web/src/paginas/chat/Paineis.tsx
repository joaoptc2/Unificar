/**
 * O painel direito do chat (#chatPanel): a thread de uma mensagem, os
 * membros do canal e as mensagens fixadas — openThread, showMembersPanel e
 * showPinnedPanel do chat.js.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Chat } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisoDoChat, ESTADO_DIRETA_INTERNA, horaDe, iniciais, ROTULO_DA_PRESENCA } from './comum';
import { Conteudo, type OpcoesDoConteudo } from './conteudo';
import { Anexos } from './Mensagem';

export type QualPainel = { tipo: 'thread'; id: number } | { tipo: 'membros' } | { tipo: 'fixadas' };

const TITULOS = { thread: 'Thread', membros: 'Membros', fixadas: 'Mensagens fixadas' } as const;

function erroDe(e: unknown, padrao: string): string {
  return e instanceof ErroDaApi ? e.message : padrao;
}

export function Painel({
  painel,
  fechar,
  canalId,
  meuId,
  opcoes,
  podeResponder,
  aoResponder,
  irPara,
  aoContarMembros,
}: {
  painel: QualPainel;
  fechar: () => void;
  canalId: number;
  meuId: number;
  opcoes: OpcoesDoConteudo;
  podeResponder: boolean;
  aoResponder: (paiId: number) => void;
  irPara: (id: number) => void;
  aoContarMembros: (n: number) => void;
}) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const area = useRef<HTMLElement>(null);
  useEffect(() => {
    titulo.current?.focus();
  }, [painel]);
  // web1-03: Esc fecha o painel só com o foco dentro dele, e só se ninguém
  // tratou a tecla antes (as menções do compositor, a caixa de edição de
  // uma mensagem, o seletor de emoji e as janelas fecham o que é delas).
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const alvo = e.target instanceof Element ? e.target : null;
      if (!alvo || !area.current?.contains(alvo)) return;
      if (alvo.closest('.emoji-picker, .modal')) return;
      fechar();
    }
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [fechar]);
  return (
    <aside ref={area} className="chat-panel" id="chatPanel" aria-labelledby="panelTitle">
      <div className="panel-header">
        <h2 id="panelTitle" ref={titulo} tabIndex={-1} className="h6 mb-0">
          {TITULOS[painel.tipo]}
        </h2>
        <button type="button" className="btn-icon" aria-label="Fechar painel" onClick={fechar}>
          <i className="bi bi-x-lg" aria-hidden="true" />
        </button>
      </div>
      <div className="panel-body">
        {painel.tipo === 'thread' && (
          <Thread
            key={painel.id}
            id={painel.id}
            canalId={canalId}
            opcoes={opcoes}
            podeResponder={podeResponder}
            aoResponder={aoResponder}
          />
        )}
        {painel.tipo === 'membros' && <Membros canalId={canalId} meuId={meuId} aoContar={aoContarMembros} />}
        {painel.tipo === 'fixadas' && <Fixadas canalId={canalId} opcoes={opcoes} irPara={irPara} />}
      </div>
    </aside>
  );
}

function Carregando() {
  return (
    <p className="text-muted small" role="status">
      Carregando...
    </p>
  );
}

function ItemDaThread({ m, opcoes }: { m: Chat.MensagemChat; opcoes: OpcoesDoConteudo }) {
  return (
    <div className="thread-msg">
      <div className="message-avatar" aria-hidden="true">
        <span className="avatar-initials">{iniciais(m.autorNome)}</span>
      </div>
      <div className="message-body">
        <div className="message-header">
          <span className="message-author">{m.autorNome ?? 'Usuário removido'}</span>
          <span className="message-time">{horaDe(m.criadaEm)}</span>
        </div>
        <div className="message-content">
          <Conteudo texto={m.conteudo} opcoes={opcoes} />
        </div>
        <Anexos anexos={m.anexos} />
      </div>
    </div>
  );
}

function Thread({
  id,
  canalId,
  opcoes,
  podeResponder,
  aoResponder,
}: {
  id: number;
  canalId: number;
  opcoes: OpcoesDoConteudo;
  podeResponder: boolean;
  aoResponder: (paiId: number) => void;
}) {
  const [dados, setDados] = useState<Chat.ThreadResposta>();
  const [erro, setErro] = useState('');
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [buscandoAnteriores, setBuscandoAnteriores] = useState(false);
  const caixa = useRef<HTMLTextAreaElement>(null);

  // carga1-06: a thread vem em páginas (as últimas RESPOSTAS_POR_PAGINA);
  // recarregar depois de responder traz a última página de novo e guarda as
  // anteriores já abertas.
  const carregar = useCallback(async () => {
    try {
      const r = await api.get(`/chat/mensagens/${id}/thread`, Chat.ThreadResposta);
      setDados((atual) => {
        if (!atual || r.respostas.length === 0) return r;
        const menor = Math.min(...r.respostas.map((m) => m.id));
        const antigas = atual.respostas.filter((m) => m.id < menor);
        return antigas.length > 0
          ? { pai: r.pai, respostas: [...antigas, ...r.respostas], temMais: atual.temMais }
          : r;
      });
      setErro('');
    } catch (e) {
      setErro(erroDe(e, 'Thread não encontrada.'));
    }
  }, [id]);

  async function anteriores() {
    if (!dados || dados.respostas.length === 0 || buscandoAnteriores) return;
    setBuscandoAnteriores(true);
    try {
      const menor = Math.min(...dados.respostas.map((m) => m.id));
      const r = await api.get(`/chat/mensagens/${id}/thread?antes=${menor}`, Chat.ThreadResposta);
      setDados((atual) => {
        if (!atual) return atual;
        const ja = new Set(atual.respostas.map((m) => m.id));
        return {
          pai: atual.pai,
          respostas: [...r.respostas.filter((m) => !ja.has(m.id)), ...atual.respostas],
          temMais: r.temMais,
        };
      });
    } catch (e) {
      avisoDoChat(erroDe(e, 'Não foi possível carregar.'), true);
    } finally {
      setBuscandoAnteriores(false);
    }
  }
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function responder() {
    const conteudo = texto.trim();
    if (!conteudo || enviando) return;
    setEnviando(true);
    try {
      await api.post(`/chat/canais/${canalId}/mensagens`, Chat.EnviarResposta, { conteudo, respostaA: id });
      setTexto('');
      aoResponder(id);
      await carregar();
    } catch (e) {
      avisoDoChat(erroDe(e, 'Falha ao responder.'), true);
    } finally {
      setEnviando(false);
      caixa.current?.focus();
    }
  }

  if (erro) return <p className="text-muted">{erro}</p>;
  if (!dados) return <Carregando />;
  return (
    <>
      <div className="thread-parent">
        <ItemDaThread m={dados.pai} opcoes={opcoes} />
      </div>
      <div className="thread-replies" id="threadReplies">
        {dados.temMais && (
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary w-100 mb-2"
            disabled={buscandoAnteriores}
            onClick={() => void anteriores()}
          >
            <i className="bi bi-arrow-up-circle me-1" aria-hidden="true" />
            Carregar respostas anteriores
          </button>
        )}
        {dados.respostas.length === 0 ? (
          <p className="text-muted small text-center my-3">Nenhuma resposta ainda.</p>
        ) : (
          dados.respostas.map((r) => <ItemDaThread key={r.id} m={r} opcoes={opcoes} />)
        )}
      </div>
      {podeResponder && (
        <div className="thread-reply-box">
          <textarea
            ref={caixa}
            className="message-input"
            rows={2}
            placeholder="Responder na thread..."
            aria-label="Responder na thread"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void responder();
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm mt-2"
            disabled={enviando}
            onClick={() => void responder()}
          >
            <i className="bi bi-reply me-1" aria-hidden="true" />
            Responder
          </button>
        </div>
      )}
    </>
  );
}

function Membros({
  canalId,
  meuId,
  aoContar,
}: {
  canalId: number;
  meuId: number;
  aoContar: (n: number) => void;
}) {
  const [dados, setDados] = useState<{ membros: Chat.MembroCanal[]; quantos: number; podeGerir: boolean }>();
  const [erro, setErro] = useState('');
  const carregar = useCallback(async () => {
    try {
      const r = await api.get(`/chat/canais/${canalId}/membros`, Chat.MembrosResposta);
      setDados(r);
      aoContar(r.quantos);
      setErro('');
    } catch (e) {
      setErro(erroDe(e, 'Erro ao carregar.'));
    }
  }, [canalId, aoContar]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function remover(u: Chat.MembroCanal) {
    if (!window.confirm('Remover esta pessoa do canal?')) return;
    try {
      await api.excluir(`/chat/canais/${canalId}/membros/${u.id}`, Chat.MensagemResposta);
      avisoDoChat('Membro removido.');
      await carregar();
    } catch (e) {
      avisoDoChat(erroDe(e, 'Falha ao remover.'), true);
    }
  }

  if (erro) return <p className="text-muted">{erro}</p>;
  if (!dados) return <Carregando />;
  return (
    <>
      <div className="small text-muted mb-2">
        {dados.quantos} participante{dados.quantos === 1 ? '' : 's'}
      </div>
      <ul className="list-unstyled mb-0">
        {dados.membros.map((u) => (
          <li key={u.id} className="user-result-item">
            <span className={`dm-status ${u.presenca}`} title={ROTULO_DA_PRESENCA[u.presenca]} />
            <span className="visually-hidden">{ROTULO_DA_PRESENCA[u.presenca]}:</span>
            <div className="flex-grow-1 min-w-0">
              <strong>{u.nome}</strong>
              {u.papel !== 'member' && <span className="badge text-bg-light border ms-1">{u.papel}</span>}
              <br />
              <small className="text-muted">{u.cargo || u.setor || ''}</small>
            </div>
            {u.id !== meuId && (
              <Link
                to={`/chat/direta/${u.id}`}
                state={ESTADO_DIRETA_INTERNA}
                className="btn btn-outline-primary btn-sm"
                title="Mensagem direta"
                aria-label={`Mensagem direta para ${u.nome}`}
              >
                <i className="bi bi-chat" aria-hidden="true" />
              </Link>
            )}
            {dados.podeGerir && u.id !== meuId && (
              <button
                type="button"
                className="btn btn-outline-danger btn-sm ms-1"
                title="Remover do canal"
                aria-label={`Remover ${u.nome} do canal`}
                onClick={() => void remover(u)}
              >
                <i className="bi bi-person-dash" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function Fixadas({
  canalId,
  opcoes,
  irPara,
}: {
  canalId: number;
  opcoes: OpcoesDoConteudo;
  irPara: (id: number) => void;
}) {
  const [dados, setDados] = useState<Chat.FixadasResposta>();
  const [erro, setErro] = useState('');
  useEffect(() => {
    let vivo = true;
    api
      .get(`/chat/canais/${canalId}/fixadas`, Chat.FixadasResposta)
      .then((r) => vivo && setDados(r))
      .catch((e: unknown) => vivo && setErro(erroDe(e, 'Erro ao carregar.')));
    return () => {
      vivo = false;
    };
  }, [canalId]);
  if (erro) return <p className="text-muted">{erro}</p>;
  if (!dados) return <Carregando />;
  if (dados.mensagens.length === 0) {
    return (
      <p className="text-muted text-center py-4">
        <i className="bi bi-pin-angle display-6 d-block mb-2" aria-hidden="true" />
        Nenhuma mensagem fixada.
      </p>
    );
  }
  return (
    <>
      {dados.mensagens.map((m) => (
        // O cartão inteiro leva à mensagem (como o <a href="#msg-N"> do PHP);
        // o botão do cabeçalho é o caminho do teclado e do leitor de tela.
        <div key={m.id} className="pinned-message-card" onClick={() => irPara(m.id)}>
          <button
            type="button"
            className="d-flex align-items-center gap-2 mb-1 w-100 border-0 bg-transparent p-0 text-start text-reset"
            aria-label={`Ir para a mensagem de ${m.autorNome ?? 'Usuário removido'}, ${horaDe(m.criadaEm)}`}
            onClick={(e) => {
              e.stopPropagation();
              irPara(m.id);
            }}
          >
            <span className="avatar-initials-sm" aria-hidden="true">
              {iniciais(m.autorNome)}
            </span>
            <strong className="small">{m.autorNome ?? 'Usuário removido'}</strong>
            <span className="text-muted small ms-auto">{horaDe(m.criadaEm)}</span>
          </button>
          <div className="small">
            <Conteudo texto={m.conteudo} opcoes={opcoes} />
          </div>
          {m.fixadaPorNome && (
            <div className="text-muted small mt-1">
              <i className="bi bi-pin-angle me-1" aria-hidden="true" />
              Fixada por {m.fixadaPorNome}
            </div>
          )}
        </div>
      ))}
    </>
  );
}
