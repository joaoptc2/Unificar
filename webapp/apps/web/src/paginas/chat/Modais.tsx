/**
 * As duas janelas do chat (chat/index.php): "Nova mensagem direta" e
 * "Convidar para o canal" — a busca por nome com pelo menos 2 letras
 * (searchUsersForDm / searchUsersForInvite do chat.js), sem a própria
 * pessoa. D7: o cargo (ou o setor) no lugar do e-mail.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Chat } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { Janela } from '../../componentes/Janela';
import { avisoDoChat, ESTADO_DIRETA_INTERNA, ROTULO_DA_PRESENCA } from './comum';

function usePesquisa(meuId: number) {
  const [termo, setTermo] = useState('');
  const [pessoas, setPessoas] = useState<Chat.PessoaChat[] | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const t = termo.trim();
    if (t.length < 2) {
      setPessoas(null);
      return;
    }
    const n = ++seq.current;
    const timer = setTimeout(() => {
      api
        .get(`/chat/usuarios?q=${encodeURIComponent(t)}`, Chat.UsuariosResposta)
        .then((r) => {
          if (n === seq.current) setPessoas(r.pessoas.filter((p) => p.id !== meuId));
        })
        .catch(() => {
          if (n === seq.current) setPessoas([]);
        });
    }, 200);
    return () => clearTimeout(timer);
  }, [termo, meuId]);
  return { termo, setTermo, pessoas };
}

function Resultado({
  pessoas,
  children,
}: {
  pessoas: Chat.PessoaChat[] | null;
  children: (p: Chat.PessoaChat) => ReactNode;
}) {
  if (pessoas === null) return <p className="text-muted small px-2">Digite ao menos 2 letras.</p>;
  if (pessoas.length === 0) return <p className="text-muted small px-2">Ninguém encontrado.</p>;
  return <div className="user-results-list">{pessoas.map((p) => children(p))}</div>;
}

export function NovaDireta({
  aberta,
  fechar,
  meuId,
}: {
  aberta: boolean;
  fechar: () => void;
  meuId: number;
}) {
  const { termo, setTermo, pessoas } = usePesquisa(meuId);
  useEffect(() => {
    if (!aberta) setTermo('');
  }, [aberta, setTermo]);
  return (
    <Janela titulo="Nova mensagem direta" aberta={aberta} fechar={fechar}>
      {() => (
        <div className="modal-body chat-mod">
          <input
            type="text"
            className="form-control mb-3"
            placeholder="Buscar pessoa por nome ou e-mail..."
            aria-label="Buscar pessoa por nome ou e-mail"
            autoComplete="off"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
          />
          <div aria-live="polite">
            <Resultado pessoas={pessoas}>
              {(p) => (
                <Link
                  key={p.id}
                  to={`/chat/direta/${p.id}`}
                  state={ESTADO_DIRETA_INTERNA}
                  className="user-result-item"
                  onClick={fechar}
                >
                  <span className={`dm-status ${p.presenca}`} title={ROTULO_DA_PRESENCA[p.presenca]} />
                  <div>
                    <strong>{p.nome}</strong>
                    <br />
                    <small className="text-muted">{p.cargo || p.setor || ''}</small>
                  </div>
                  <i className="bi bi-chevron-right ms-auto text-muted" aria-hidden="true" />
                </Link>
              )}
            </Resultado>
          </div>
        </div>
      )}
    </Janela>
  );
}

export function Convidar({
  aberta,
  fechar,
  meuId,
  canalId,
  aoAdicionar,
}: {
  aberta: boolean;
  fechar: () => void;
  meuId: number;
  canalId: number;
  /** O contador "Membros (n)" do cabeçalho sobe na hora (o PHP só no recarregar). */
  aoAdicionar: () => void;
}) {
  const { termo, setTermo, pessoas } = usePesquisa(meuId);
  const [adicionados, setAdicionados] = useState<Set<number>>(new Set());
  const [enviando, setEnviando] = useState<number | null>(null);
  useEffect(() => {
    if (!aberta) {
      setTermo('');
      setAdicionados(new Set());
    }
  }, [aberta, setTermo]);

  async function convidar(p: Chat.PessoaChat) {
    setEnviando(p.id);
    try {
      await api.post(`/chat/canais/${canalId}/membros`, Chat.MensagemResposta, { usuarioId: p.id });
      setAdicionados((s) => new Set(s).add(p.id));
      aoAdicionar();
    } catch (e) {
      avisoDoChat(e instanceof ErroDaApi ? e.message : 'Falha ao convidar.', true);
    } finally {
      setEnviando(null);
    }
  }

  return (
    <Janela titulo="Convidar para o canal" aberta={aberta} fechar={fechar}>
      {() => (
        <div className="modal-body chat-mod">
          <input
            type="text"
            className="form-control mb-3"
            placeholder="Buscar pessoa por nome ou e-mail..."
            aria-label="Buscar pessoa por nome ou e-mail"
            autoComplete="off"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
          />
          <div aria-live="polite">
            <Resultado pessoas={pessoas}>
              {(p) => {
                const feito = adicionados.has(p.id);
                return (
                  <div key={p.id} className="user-result-item">
                    <span className={`dm-status ${p.presenca}`} title={ROTULO_DA_PRESENCA[p.presenca]} />
                    <div>
                      <strong>{p.nome}</strong>
                      <br />
                      <small className="text-muted">{p.cargo || p.setor || ''}</small>
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm ms-auto ${feito ? 'btn-success' : 'btn-outline-primary'}`}
                      disabled={feito || enviando === p.id}
                      aria-label={feito ? `${p.nome} adicionado` : `Convidar ${p.nome}`}
                      onClick={() => void convidar(p)}
                    >
                      {feito ? 'Adicionado' : 'Convidar'}
                    </button>
                  </div>
                );
              }}
            </Resultado>
          </div>
        </div>
      )}
    </Janela>
  );
}
