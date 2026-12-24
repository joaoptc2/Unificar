/**
 * "Senha e verificação em duas etapas" (docs/porte-administracao.md
 * AD11–AD20; C/auth.php:642-732): dois cartões lado a lado.
 *
 * - "Alterar senha": a gravação é o POST /auth/senha já portado (L7). A
 *   conta só do Moodle, sem senha local, prova quem é com a senha do Moodle
 *   (XA7): o campo "Senha atual" aparece (o PHP o escondia e depois recusava,
 *   PDA3), com a indicação de que é a do Moodle.
 * - "Verificação em duas etapas (2FA)": ativo (código + Desativar), em
 *   configuração (a chave, o QR desenhado AQUI, sem nenhum outro host — U1 —,
 *   e o código para ativar) e desligado ("Configurar 2FA"). O segredo em
 *   configuração fica no servidor, preso à sessão (XA8): recarregar a página
 *   o perde da tela, e "Configurar 2FA" gera outro.
 * - Conta de administrador em produção (DA2): o servidor recusa a gravação;
 *   a tela avisa e desabilita os botões.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao, OkResposta, problemaNaNovaSenha } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { QrCode } from '../../componentes/QrCode';
import { useTituloDaTela } from '../../titulo';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const CHAVE_SEGURANCA = ['conta', 'seguranca'] as const;

function mensagemDe(falha: unknown, reserva: string): string {
  return falha instanceof ErroDaApi ? falha.message : reserva;
}

function CartaoSenha({ estado }: { estado: Administracao.EstadoSeguranca }) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [enviando, setEnviando] = useState(false);
  const soMoodle = !estado.senhaLocal && estado.origem === 'moodle';
  const pedeAtual = !estado.trocaObrigatoria;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const problema = problemaNaNovaSenha(nova, confirmacao);
    if (problema) {
      avisar('erro', problema);
      return;
    }
    setEnviando(true);
    try {
      await api.post('/auth/senha', OkResposta, {
        ...(pedeAtual ? { senhaAtual: atual } : {}),
        novaSenha: nova,
        confirmacao,
      });
      // Como o PHP (C/auth.php:226-227): o aviso e o Início.
      avisar('sucesso', 'Senha alterada com sucesso.', '/');
      await cliente.invalidateQueries({ queryKey: ['me'] });
      await navegar('/');
    } catch (falha) {
      avisar('erro', mensagemDe(falha, 'Não foi possível alterar a senha.'));
      setAtual('');
      setNova('');
      setConfirmacao('');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <h2 className="h6 mb-0 fw-normal">Alterar senha</h2>
      </div>
      <div className="card-body">
        {soMoodle && (
          <p className="text-muted small mb-2">
            <i className="bi bi-info-circle me-1" aria-hidden="true" />
            {M.contaSoMoodle}
          </p>
        )}
        <form onSubmit={(e) => void enviar(e)}>
          {pedeAtual && (
            <div className="mb-3">
              <label className="form-label" htmlFor="seg-atual">
                {soMoodle ? 'Senha atual (a do Moodle)' : 'Senha atual'}
              </label>
              <input
                id="seg-atual"
                type="password"
                className="form-control"
                autoComplete="current-password"
                required
                value={atual}
                onChange={(e) => setAtual(e.target.value)}
              />
            </div>
          )}
          <div className="mb-3">
            <label className="form-label" htmlFor="seg-nova">
              Nova senha (mín. 8 caracteres)
            </label>
            <input
              id="seg-nova"
              type="password"
              className="form-control"
              autoComplete="new-password"
              minLength={8}
              required
              value={nova}
              onChange={(e) => setNova(e.target.value)}
            />
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="seg-confirmacao">
              Confirmar nova senha
            </label>
            <input
              id="seg-confirmacao"
              type="password"
              className="form-control"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmacao}
              onChange={(e) => setConfirmacao(e.target.value)}
            />
          </div>
          <button className="btn btn-primary" disabled={enviando || estado.gravacaoBloqueada}>
            Alterar senha
          </button>
        </form>
      </div>
    </div>
  );
}

function CampoCodigo({
  id,
  valor,
  mudar,
  marcador,
}: {
  id: string;
  valor: string;
  mudar: (v: string) => void;
  marcador: string;
}) {
  return (
    <>
      <label className="visually-hidden" htmlFor={id}>
        Código do aplicativo autenticador
      </label>
      <input
        id={id}
        type="text"
        className="form-control campo-codigo-2fa"
        placeholder={marcador}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        required
        value={valor}
        onChange={(e) => mudar(e.target.value)}
      />
    </>
  );
}

function CartaoDoisFatores({ estado }: { estado: Administracao.EstadoSeguranca }) {
  const cliente = useQueryClient();
  const [configuracao, setConfiguracao] = useState<Administracao.ConfiguracaoDoisFatores | null>(null);
  const [codigo, setCodigo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const bloqueada = estado.gravacaoBloqueada;
  // web1-06: "Configurar 2FA" sai da tela ao gerar a chave; o foco vai para
  // o passo 1 (o leitor de tela o lê), em vez de cair no body em silêncio.
  const passo1 = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (configuracao) passo1.current?.focus();
  }, [configuracao]);

  async function recarregar() {
    await cliente.invalidateQueries({ queryKey: CHAVE_SEGURANCA });
  }

  async function configurar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    try {
      setConfiguracao(await api.post('/conta/2fa/configurar', Administracao.ConfiguracaoDoisFatores));
      setCodigo('');
    } catch (falha) {
      avisar('erro', mensagemDe(falha, 'Não foi possível gerar a chave.'));
    } finally {
      setEnviando(false);
    }
  }

  async function ativar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    try {
      const r = await api.post('/conta/2fa/ativar', Administracao.RespostaComAviso, { codigo });
      avisar('sucesso', r.mensagem);
      setConfiguracao(null);
      await recarregar();
    } catch (falha) {
      avisar('erro', mensagemDe(falha, M.doisFatoresNaoAtivado));
      // A configuração expirou (ou foi aberta em outra sessão): a tela pede de novo.
      if (falha instanceof ErroDaApi && falha.codigo === 'configuracao_expirada') setConfiguracao(null);
    } finally {
      setCodigo('');
      setEnviando(false);
    }
  }

  async function desativar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    try {
      const r = await api.post('/conta/2fa/desativar', Administracao.RespostaComAviso, { codigo });
      avisar('sucesso', r.mensagem);
      await recarregar();
    } catch (falha) {
      avisar('erro', mensagemDe(falha, M.doisFatoresContinuaAtivo));
    } finally {
      setCodigo('');
      setEnviando(false);
    }
  }

  let corpo;
  if (estado.doisFatores === 'ativo') {
    corpo = (
      <>
        <p>
          <span className="badge text-bg-success">Ativo</span> {M.doisFatoresAtivo}
        </p>
        <form className="d-flex gap-2" onSubmit={(e) => void desativar(e)}>
          <CampoCodigo id="seg-codigo-desativar" valor={codigo} mudar={setCodigo} marcador="Código" />
          <button className="btn btn-outline-danger" disabled={enviando || bloqueada}>
            Desativar
          </button>
        </form>
      </>
    );
  } else if (configuracao) {
    corpo = (
      <>
        <p className="small text-muted" tabIndex={-1} ref={passo1} data-teste="passo1-2fa">
          {M.doisFatoresPasso1}
        </p>
        <div
          className="p-2 bg-light border rounded font-monospace small mb-2 text-break"
          data-teste="chave-2fa"
        >
          {configuracao.chave}
        </div>
        <div className="text-center mb-3">
          <div className="d-inline-block">
            <QrCode uri={configuracao.uri} />
          </div>
        </div>
        <p className="small text-muted">{M.doisFatoresPasso2}</p>
        <form className="d-flex gap-2" onSubmit={(e) => void ativar(e)}>
          <CampoCodigo id="seg-codigo-ativar" valor={codigo} mudar={setCodigo} marcador="000000" />
          <button className="btn btn-success" disabled={enviando || bloqueada}>
            Ativar 2FA
          </button>
        </form>
      </>
    );
  } else {
    corpo = (
      <>
        <p className="text-muted small">{M.doisFatoresConvite}</p>
        <form onSubmit={(e) => void configurar(e)}>
          <button className="btn btn-outline-primary" disabled={enviando || bloqueada}>
            <i className="bi bi-qr-code me-1" aria-hidden="true" />
            Configurar 2FA
          </button>
        </form>
      </>
    );
  }

  return (
    <div className="card">
      <div className="card-header">
        <h2 className="h6 mb-0 fw-normal">Verificação em duas etapas (2FA)</h2>
      </div>
      <div className="card-body">{corpo}</div>
    </div>
  );
}

export function Seguranca() {
  useTituloDaTela('Senha e 2FA');
  const seguranca = useQuery({
    queryKey: CHAVE_SEGURANCA,
    queryFn: () => api.get('/conta/seguranca', Administracao.EstadoSeguranca),
    // O segredo em configuração não volta na consulta: buscar de novo ao
    // voltar à aba não pode apagar a chave que está na tela.
    refetchOnWindowFocus: false,
  });
  if (seguranca.isPending) return <Carregando />;
  if (seguranca.isError) return <FalhaAoCarregar erro={seguranca.error} />;
  const estado = seguranca.data;
  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-shield-lock me-2" aria-hidden="true" />
        {M.segurancaTitulo}
      </h1>
      {estado.trocaObrigatoria && (
        <div className="alert alert-warning">
          <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
          {M.trocaObrigatoria}
        </div>
      )}
      {estado.gravacaoBloqueada && (
        <div className="alert alert-info">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          {M.contaDeAdministrador}
        </div>
      )}
      <div className="row g-3">
        <div className="col-12 col-lg-6">
          <CartaoSenha estado={estado} />
        </div>
        <div className="col-12 col-lg-6">
          <CartaoDoisFatores estado={estado} />
        </div>
      </div>
    </>
  );
}
