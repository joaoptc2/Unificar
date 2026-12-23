/**
 * Recuperação de senha, fora do shell (docs/porte-administracao.md AD1–AD7,
 * XA1–XA4): "Recuperar senha" (C/auth.php:734-753) e "Redefinir senha"
 * (C/auth.php:755-774), com os textos do PHP.
 *
 * - O pedido responde SEMPRE o mesmo aviso e volta à entrada (AD3); o 429
 *   por IP é a única recusa visível (XA1).
 * - O token chega no fragmento do endereço (/redefinir-senha#token=…, XA2):
 *   nunca vai em query de rota nem ao log do servidor. A tela não confere o
 *   token antes de aparecer (AD5): a conferência é na gravação. Link
 *   inválido ou expirado → "Recuperar senha" com o aviso; senha curta ou
 *   divergente → a mesma tela, com o token; sucesso → a entrada, sem destino
 *   de volta (AD25).
 */
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Administracao, OkResposta } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { TelaAvulsa } from '../../componentes/TelaAvulsa';

const M = Administracao.MENSAGENS_ADMINISTRACAO;

export function EsqueciSenha() {
  const navegar = useNavigate();
  const [email, setEmail] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post('/auth/recuperar-senha', Administracao.RespostaRecuperacao, { email });
      avisar('sucesso', r.mensagem, '/entrar');
      await navegar('/entrar', { replace: true });
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : 'Não foi possível enviar o pedido.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <TelaAvulsa titulo={M.recuperarTitulo}>
      {erro && (
        <div className="alert alert-danger py-2" role="alert">
          {erro}
        </div>
      )}
      <p className="text-muted small">{M.recuperarTexto}</p>
      <form onSubmit={(e) => void enviar(e)}>
        <div className="mb-3">
          <label className="visually-hidden" htmlFor="recuperar-email">
            E-mail
          </label>
          <input
            id="recuperar-email"
            name="email"
            type="email"
            className="form-control"
            placeholder="seu@email.com"
            autoComplete="email"
            required
            autoFocus
            maxLength={320}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <button className="btn btn-primary w-100" disabled={enviando}>
          {M.enviarLink}
        </button>
        <div className="text-center mt-3">
          <Link className="small text-decoration-none" to="/entrar">
            {M.voltarAoLogin}
          </Link>
        </div>
      </form>
    </TelaAvulsa>
  );
}

/** O token do fragmento (#token=<64 hexadecimais>); qualquer outra coisa vai como veio e o servidor recusa. */
function tokenDoFragmento(hash: string): string {
  const m = /(?:^#|&)token=([^&]*)/.exec(hash);
  return m?.[1] ? decodeURIComponent(m[1]).slice(0, 128) : '';
}

export function RedefinirSenha() {
  const navegar = useNavigate();
  const { hash } = useLocation();
  const [token] = useState(() => tokenDoFragmento(hash));
  const [nova, setNova] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      await api.post('/auth/redefinir-senha', OkResposta, { token, nova, confirmacao });
      avisar('sucesso', M.senhaRedefinida, '/entrar');
      await navegar('/entrar', { replace: true });
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.codigo === 'link_invalido') {
        avisar('erro', falha.message, '/esqueci-senha');
        await navegar('/esqueci-senha', { replace: true });
        return;
      }
      setErro(falha instanceof ErroDaApi ? falha.message : 'Não foi possível redefinir a senha.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <TelaAvulsa titulo={M.redefinirTitulo}>
      {erro && (
        <div className="alert alert-danger py-2" role="alert">
          {erro}
        </div>
      )}
      <p className="text-muted small">{M.redefinirTexto}</p>
      <form onSubmit={(e) => void enviar(e)}>
        <div className="mb-3">
          <label className="form-label" htmlFor="redefinir-nova">
            Nova senha (mín. 8 caracteres)
          </label>
          <input
            id="redefinir-nova"
            type="password"
            className="form-control"
            autoComplete="new-password"
            minLength={8}
            required
            autoFocus
            value={nova}
            onChange={(e) => setNova(e.target.value)}
          />
        </div>
        <div className="mb-3">
          <label className="form-label" htmlFor="redefinir-confirmacao">
            Confirmar nova senha
          </label>
          <input
            id="redefinir-confirmacao"
            type="password"
            className="form-control"
            autoComplete="new-password"
            minLength={8}
            required
            value={confirmacao}
            onChange={(e) => setConfirmacao(e.target.value)}
          />
        </div>
        <button className="btn btn-primary w-100" disabled={enviando}>
          Redefinir senha
        </button>
      </form>
    </TelaAvulsa>
  );
}
