/**
 * Tela de entrada: CPF, e-mail ou usuário + senha; depois, se a conta tiver
 * verificação em duas etapas, o código de 6 dígitos. Mesmo visual e mesmos
 * textos da tela de login do PHP (core/controllers/auth.php).
 *
 * A moldura é a do core/views/bare.php com a marca do PORTAL (sem unidade,
 * AP3/AP25): logo enviado ou o ícone, nome, mensagem da entrada, rodapé, e o
 * layout "lado a lado" (imagem de um lado, formulário do outro) quando há
 * fundo enviado; o fundo e as cores vêm de {BASE}/marca.css.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Administracao, DoisFatoresResposta, LoginResposta, type Aparencia } from '@unificar/shared';
import { api, definirCsrf, ErroDaApi } from '../api';
import { Avisos } from '../avisos';
import { esquecerPessoaDaTela, useMarcaPublica } from '../consultas';
import { aplicarMarca, classeDoCorpo } from '../marca';
import { textoDoCampo, voltaValida } from '../sessao';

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
  // Login, senha e código NÃO são estado do React (revisão 1, seg1-01;
  // revisão 2, seg2-02 para o login): num campo controlado o React copia
  // cada tecla para o atributo value, e o CSS livre do administrador
  // (input[value$="a"] { background: url(…) }) lia o que se digita tecla a
  // tecla pelos pedidos de imagem — o CPF do login ia para o log de pedidos.
  // O valor sai do formulário no envio; o login enviado volta ao campo quando
  // a verificação em duas etapas devolve para a senha (o campo remonta).
  const loginEnviado = useRef('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const entrada = publica?.entrada;
  const lado = entrada?.layout === 'lado_a_lado';
  useEffect(() => {
    classeDoCorpo('portal-bare', lado ? ['is-split'] : []);
  }, [lado]);
  useEffect(() => {
    if (publica) aplicarMarca(publica, etapa === '2fa' ? 'Verificação em duas etapas' : 'Entrar', 'marca');
  }, [publica, etapa]);

  async function concluir(resposta: { csrf: string; trocarSenha: boolean }) {
    // Entrar nesta aba é escolher quem a tela mostra (web-15).
    esquecerPessoaDaTela();
    definirCsrf(resposta.csrf);
    await cliente.invalidateQueries({ queryKey: ['me'] });
    const troca = volta === '/' ? '/trocar-senha' : `/trocar-senha?volta=${encodeURIComponent(volta)}`;
    await navegar(resposta.trocarSenha ? troca : volta, { replace: true });
  }

  async function enviarSenha(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const login = textoDoCampo(dados, 'login');
    const senha = textoDoCampo(dados, 'senha');
    loginEnviado.current = login;
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post('/auth/login', LoginResposta, { login, senha });
      if (r.etapa === '2fa') {
        setEtapa('2fa');
      } else {
        await concluir(r);
      }
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : 'Falha no login.');
    } finally {
      setEnviando(false);
    }
  }

  async function enviarCodigo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const codigo = textoDoCampo(new FormData(e.currentTarget), 'codigo');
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
      }
      setErro(falha instanceof ErroDaApi ? falha.message : 'Falha na verificação.');
    } finally {
      setEnviando(false);
    }
  }

  const nome = publica?.tela.nome ?? '';

  const formularios = (
    <>
      {/* Os avisos de uma tela para a outra: "Se o e-mail existir…" e
          "Senha redefinida. Faça login." (docs/porte-administracao.md AD3, AD6). */}
      <Avisos />
      {erro && (
        <div className="alert alert-danger py-2" role="alert">
          {erro}
        </div>
      )}

      {/* As chaves "senha" e "2fa" fazem o React montar um formulário novo na
          troca de etapa: sem elas, o <input> da senha era reaproveitado como o
          do código (mesma posição na árvore), com a senha digitada dentro, à
          mostra (o campo do código não é type="password") e enviada no lugar
          do código (revisão da junção da etapa 3, rev3-05). */}
      {etapa === 'senha' ? (
        <form key="senha" onSubmit={(e) => void enviarSenha(e)} noValidate>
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
              defaultValue={loginEnviado.current}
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
        <form key="2fa" onSubmit={(e) => void enviarCodigo(e)} noValidate>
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
    </>
  );

  return (
    <MolduraDaEntrada nome={nome} entrada={entrada}>
      {formularios}
    </MolduraDaEntrada>
  );
}

/**
 * A moldura da entrada (core/views/bare.php): "centralizado" (o cartão no
 * meio, a mensagem embaixo do nome e o rodapé abaixo do cartão) ou "lado a
 * lado" (a imagem com o nome e a mensagem; o cartão com o formulário e o
 * rodapé). O servidor só manda "lado a lado" com fundo enviado.
 */
export function MolduraDaEntrada({
  nome,
  entrada,
  children,
}: {
  nome: string;
  entrada: Aparencia.EntradaDaMarca | undefined;
  children: ReactNode;
}) {
  const logo = entrada?.logo ?? null;
  const mensagem = entrada?.mensagem ?? '';
  const rodape = entrada?.rodape ?? '';
  const cabecalho = (comMensagem: boolean) => (
    <div className="text-center mb-4">
      {logo ? (
        <div className="portal-bare-logo has-image">
          {/* alt vazio: o nome vem logo abaixo, no h1 (revisão 1, web1-08; XA25). */}
          <img src={logo} alt="" />
        </div>
      ) : (
        <div className="portal-bare-logo">
          <i className="bi bi-grid-3x3-gap-fill" aria-hidden="true" />
        </div>
      )}
      <h1 className="fw-semibold fs-5 mt-2 mb-0">{nome}</h1>
      {comMensagem && mensagem !== '' && <div className="text-muted small mt-1">{mensagem}</div>}
    </div>
  );

  if (entrada?.layout === 'lado_a_lado') {
    return (
      <main className="portal-bare-split">
        <div className="portal-bare-visual">
          <div>
            <div className="fs-3 fw-semibold" aria-hidden="true">
              {nome}
            </div>
            {mensagem !== '' && <div className="mt-1">{mensagem}</div>}
          </div>
        </div>
        <div className="portal-bare-panel">
          <div className="portal-bare-card card">
            <div className="card-body p-4 p-md-5">
              {cabecalho(false)}
              {children}
              {rodape !== '' && <div className="portal-bare-footer">{rodape}</div>}
            </div>
          </div>
        </div>
      </main>
    );
  }
  return (
    <main className="d-flex flex-column align-items-center justify-content-center min-vh-100">
      <div className="portal-bare-card card shadow-sm">
        <div className="card-body p-4 p-md-5">
          {cabecalho(true)}
          {children}
        </div>
      </div>
      {rodape !== '' && <div className="portal-bare-footer">{rodape}</div>}
    </main>
  );
}
