/**
 * Troca de senha — obrigatória no primeiro acesso (force_password_change) ou
 * voluntária. Na obrigatória a senha atual é dispensada, como no PHP. As
 * regras (8 bytes, confirmação) são as do pacote compartilhado: o aviso
 * aparece antes do envio com o mesmo texto que o servidor devolveria.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { OkResposta, problemaNaNovaSenha } from '@unificar/shared';
import { api, ErroDaApi } from '../api';
import { useMe } from '../consultas';
import { aplicarMarca, classeDoCorpo } from '../marca';
import { textoDoCampo, voltaValida } from '../sessao';

export function TrocarSenha() {
  const { data: me, error, isPending } = useMe();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  // Para onde ir depois da troca obrigatória: o endereço pedido antes de entrar (web-07).
  const [params] = useSearchParams();
  const volta = voltaValida(params.get('volta'));
  // As senhas NÃO são estado do React (revisão 1, seg1-01): campo controlado
  // copia cada tecla para o atributo value, que o CSS livre do administrador
  // conseguia ler. Os valores saem do formulário no envio.
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    classeDoCorpo('portal-bare');
  }, []);
  useEffect(() => {
    if (me) aplicarMarca(me, 'Senha');
  }, [me]);

  if (error instanceof ErroDaApi && error.status === 401)
    return <Navigate to={volta === '/' ? '/entrar' : `/entrar?volta=${encodeURIComponent(volta)}`} replace />;
  if (isPending || !me) return null;
  const obrigatoria = me.usuario.trocarSenha;

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const atual = textoDoCampo(dados, 'atual');
    const nova = textoDoCampo(dados, 'nova');
    const confirmacao = textoDoCampo(dados, 'confirmacao');
    setErro(null);
    const problema = problemaNaNovaSenha(nova, confirmacao);
    if (problema) {
      setErro(problema);
      return;
    }
    setEnviando(true);
    try {
      await api.post('/auth/senha', OkResposta, {
        ...(obrigatoria ? {} : { senhaAtual: atual }),
        novaSenha: nova,
        confirmacao,
      });
      await cliente.invalidateQueries({ queryKey: ['me'] });
      await navegar(volta, { replace: true });
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : 'Não foi possível alterar a senha.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="d-flex flex-column align-items-center justify-content-center min-vh-100">
      <div className="portal-bare-card card shadow-sm">
        <div className="card-body p-4 p-md-5">
          <h1 className="h5 mb-3">
            <i className="bi bi-shield-lock me-2" aria-hidden="true" />
            Alterar senha
          </h1>
          {obrigatoria && (
            <div className="alert alert-warning">
              <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
              Você precisa definir uma nova senha antes de continuar.
            </div>
          )}
          {erro && (
            <div className="alert alert-danger py-2" role="alert">
              {erro}
            </div>
          )}
          <form onSubmit={(e) => void enviar(e)} noValidate>
            {!obrigatoria && (
              <div className="mb-3">
                <label className="form-label" htmlFor="atual">
                  Senha atual
                </label>
                <input
                  id="atual"
                  name="atual"
                  type="password"
                  className="form-control"
                  autoComplete="current-password"
                />
              </div>
            )}
            <div className="mb-3">
              <label className="form-label" htmlFor="nova">
                Nova senha
              </label>
              <input
                id="nova"
                name="nova"
                type="password"
                className="form-control"
                autoComplete="new-password"
              />
              <div className="form-text">Pelo menos 8 caracteres.</div>
            </div>
            <div className="mb-3">
              <label className="form-label" htmlFor="confirmacao">
                Confirme a nova senha
              </label>
              <input
                id="confirmacao"
                name="confirmacao"
                type="password"
                className="form-control"
                autoComplete="new-password"
              />
            </div>
            <button className="btn btn-primary w-100" disabled={enviando}>
              Salvar nova senha
            </button>
            {!obrigatoria && (
              <div className="text-center mt-3">
                <button type="button" className="btn btn-link btn-sm" onClick={() => void navegar('/')}>
                  Voltar
                </button>
              </div>
            )}
          </form>
        </div>
      </div>
    </main>
  );
}
