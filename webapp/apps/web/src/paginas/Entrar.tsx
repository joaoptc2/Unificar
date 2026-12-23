/**
 * Tela de entrada: CPF, e-mail ou usuário + senha; depois, se a conta tiver
 * verificação em duas etapas, o código de 6 dígitos. Mesmo visual e mesmos
 * textos da tela de login do PHP (core/controllers/auth.php).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Administracao, DoisFatoresResposta, LoginResposta } from '@unificar/shared';
import { api, definirCsrf, ErroDaApi } from '../api';
import { Avisos } from '../avisos';
import { esquecerPessoaDaTela, useMarcaPublica } from '../consultas';
import { aplicarMarca, classeDoCorpo } from '../marca';
import { voltaValida } from '../sessao';

/** Orientação fixa da tela de entrada (core/controllers/auth.php tem o mesmo texto). */
export const AJUDA_LOGIN =
  'Não consegue entrar? Depois de algumas tentativas erradas, o acesso fica bloqueado por alguns minutos. Se continuar sem conseguir, procure o RH.';

export function Entrar() {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  // O endereço pedido sem sessão (o intended_url do PHP, core/src/Auth.php): validado, interno (web-07).
  const [params] = useSearchParams();
  const volta = voltaValida(params.get('volta'));
  const { data: publica } = useMarcaPublica();
  const [etapa, setEtapa] = useState<'senha' | '2fa'>('senha');
  const [login, setLogin] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    classeDoCorpo('portal-bare');
  }, []);
  useEffect(() => {
    if (publica) aplicarMarca(publica.marca, etapa === '2fa' ? 'Verificação em duas etapas' : 'Entrar');
  }, [publica, etapa]);

  async function concluir(resposta: { csrf: string; trocarSenha: boolean }) {
    // Entrar nesta aba é escolher quem a tela mostra (web-15).
    esquecerPessoaDaTela();
    definirCsrf(resposta.csrf);
    await cliente.invalidateQueries({ queryKey: ['me'] });
    const troca = volta === '/' ? '/trocar-senha' : `/trocar-senha?volta=${encodeURIComponent(volta)}`;
    await navegar(resposta.trocarSenha ? troca : volta, { replace: true });
  }

  async function enviarSenha(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post('/auth/login', LoginResposta, { login, senha });
      if (r.etapa === '2fa') {
        setEtapa('2fa');
        setSenha('');
      } else {
        await concluir(r);
      }
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : 'Falha no login.');
    } finally {
      setEnviando(false);
    }
  }

  async function enviarCodigo(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      await concluir(await api.post('/auth/2fa', DoisFatoresResposta, { codigo }));
    } catch (falha) {
      if (
        falha instanceof ErroDaApi &&
        (falha.codigo === 'verificacao_expirada' || falha.codigo === 'bloqueado')
      ) {
        setEtapa('senha');
        setCodigo('');
      }
      setErro(falha instanceof ErroDaApi ? falha.message : 'Falha na verificação.');
    } finally {
      setEnviando(false);
    }
  }

  const nome = publica?.marca.nome ?? '';

  return (
    <main className="d-flex flex-column align-items-center justify-content-center min-vh-100">
      <div className="portal-bare-card card shadow-sm">
        <div className="card-body p-4 p-md-5">
          <div className="text-center mb-4">
            <div className="portal-bare-logo">
              <i className="bi bi-grid-3x3-gap-fill" aria-hidden="true" />
            </div>
            <h1 className="fw-semibold fs-5 mt-2 mb-0">{nome}</h1>
          </div>

          {/* Os avisos de uma tela para a outra: "Se o e-mail existir…" e
              "Senha redefinida. Faça login." (docs/porte-administracao.md AD3, AD6). */}
          <Avisos />
          {erro && (
            <div className="alert alert-danger py-2" role="alert">
              {erro}
            </div>
          )}

          {etapa === 'senha' ? (
            <form onSubmit={(e) => void enviarSenha(e)} noValidate>
              <div className="mb-3">
                <label className="form-label" htmlFor="login">
                  CPF, e-mail ou usuário
                </label>
                <input
                  id="login"
                  name="login"
                  className="form-control"
                  autoComplete="username"
                  autoFocus
                  required
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  placeholder={
                    publica?.moodle ? 'usuário do Moodle, e-mail ou CPF' : 'seu CPF, e-mail ou usuário'
                  }
                />
              </div>
              <div className="mb-3">
                <label className="form-label" htmlFor="senha">
                  Senha
                </label>
                <input
                  id="senha"
                  name="senha"
                  type="password"
                  className="form-control"
                  autoComplete="current-password"
                  required
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                />
              </div>
              <button className="btn btn-primary w-100" disabled={enviando}>
                <i className="bi bi-box-arrow-in-right me-1" aria-hidden="true" /> Entrar
              </button>
              {/* AD1 (C/auth.php:434-436): abaixo do botão, antes do aviso do Moodle. */}
              <div className="text-center mt-3">
                <Link className="small text-decoration-none" to="/esqueci-senha">
                  {Administracao.MENSAGENS_ADMINISTRACAO.esqueciMinhaSenha}
                </Link>
              </div>
              {publica?.moodle && (
                <div className="text-center mt-2 small text-muted">
                  <i className="bi bi-mortarboard me-1" aria-hidden="true" />
                  Você pode entrar com suas credenciais do Moodle.
                </div>
              )}
              {/* Texto FIXO, igual para todos (o mesmo da tela de login do PHP): a
                  recusa é sempre "Credenciais inválidas.", para não revelar de fora
                  qual conta existe, está desativada ou ainda usa a senha inicial. */}
              <div className="text-center mt-3 small text-muted">{AJUDA_LOGIN}</div>
            </form>
          ) : (
            <form onSubmit={(e) => void enviarCodigo(e)} noValidate>
              <p className="text-muted small">Digite o código de 6 dígitos do seu aplicativo autenticador.</p>
              <div className="mb-3">
                <label className="visually-hidden" htmlFor="codigo">
                  Código
                </label>
                <input
                  id="codigo"
                  name="codigo"
                  className="form-control form-control-lg text-center"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  placeholder="000000"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                />
              </div>
              <button className="btn btn-primary w-100" disabled={enviando}>
                Verificar
              </button>
              <div className="text-center mt-3">
                <button
                  type="button"
                  className="btn btn-link btn-sm text-decoration-none"
                  onClick={() => {
                    setEtapa('senha');
                    setErro(null);
                  }}
                >
                  Voltar ao login
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
