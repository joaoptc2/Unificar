/**
 * Aba "Configuração" do e-mail (docs/porte-administracao.md AD66–AD68;
 * C/admin_mail.php:232-399): os três cartões (servidor de saída,
 * identificação da mensagem, comportamento) com o selo da origem de cada
 * valor ("tela", "arquivo" ou "padrão"), "Salvar", "Devolver ao arquivo" e o
 * quadro "Como isto funciona". Com a trava (MAIL_LOCK), os campos ficam
 * desabilitados e os botões somem.
 *
 * O "arquivo" é o bloco MAIL_* do webapp.env (DA5) e os textos dizem isso; a
 * função mail() do PHP não existe no app (XN7); o servidor recusa SMTP em
 * endereço interno fora das redes liberadas (XA17) — a recusa vira o aviso.
 */
import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Administracao, Nucleo } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { avisar } from '../../../avisos';
import { Carregando, FalhaAoCarregar } from '../../../componentes/Estados';
import { useTituloDaTela } from '../../../titulo';
import { CHAVE_CONFIG_EMAIL, useConfiguracaoEmail } from './rotas';

const TITULO_ORIGEM: Record<Administracao.OrigemCampo, string> = {
  tela: 'Definido aqui na tela',
  arquivo: 'Vem do webapp.env',
  padrao: 'Valor padrão',
};

function Origem({ origem }: { origem: Administracao.OrigemCampo | undefined }) {
  if (!origem) return null;
  return (
    <span className="badge text-bg-light border" title={TITULO_ORIGEM[origem]}>
      {Administracao.ROTULOS_ORIGEM[origem]}
      <span className="visually-hidden"> ({TITULO_ORIGEM[origem]})</span>
    </span>
  );
}

export function AbaConfiguracao() {
  useTituloDaTela('E-mail');
  const config = useConfiguracaoEmail();
  if (config.isPending) return <Carregando />;
  if (config.isError) return <FalhaAoCarregar erro={config.error} />;
  return <FormularioEmail key={config.dataUpdatedAt} dados={config.data} />;
}

function FormularioEmail({ dados }: { dados: Administracao.ConfiguracaoEmailTela }) {
  const cliente = useQueryClient();
  const [valores, setValores] = useState<Record<string, string>>(() => ({ ...dados.valores }));
  const [senha, setSenha] = useState('');
  const [apagarSenha, setApagarSenha] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const travada = dados.travada;
  const v = (campo: string) => valores[campo] ?? '';
  const mudar = (campo: string, valor: string) => setValores((atual) => ({ ...atual, [campo]: valor }));
  const o = (campo: string) => dados.origens[campo];

  async function executar(acao: () => Promise<string>) {
    setEnviando(true);
    try {
      avisar('sucesso', await acao());
      setSenha('');
      setApagarSenha(false);
      await cliente.invalidateQueries({ queryKey: CHAVE_CONFIG_EMAIL });
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível gravar a configuração.');
    } finally {
      setEnviando(false);
      window.scrollTo(0, 0);
    }
  }

  const salvar = (e: FormEvent) => {
    e.preventDefault();
    void executar(async () => {
      const r = await api.put('/admin/email/configuracao', Administracao.ResultadoGravacaoEmail, {
        valores,
        senha,
        apagarSenha,
      });
      return r.mensagem;
    });
  };
  const devolver = () => {
    if (!window.confirm('Devolver a configuração ao que está no webapp.env?')) return;
    void executar(async () => {
      const r = await api.post(
        '/admin/email/configuracao/devolver-ao-arquivo',
        Administracao.RespostaComAviso,
      );
      return r.mensagem;
    });
  };

  return (
    <form className="row g-3" onSubmit={salvar}>
      <div className="col-12 col-xl-8">
        <fieldset disabled={travada}>
          <legend className="visually-hidden">Configuração de e-mail</legend>
          <div className="card mb-3">
            <div className="card-header">
              <h2 className="h6 mb-0 fw-normal">Servidor de saída (SMTP)</h2>
            </div>
            <div className="card-body">
              <div className="form-check form-switch mb-3">
                <input
                  className="form-check-input"
                  type="checkbox"
                  role="switch"
                  id="email-ligado"
                  aria-describedby="email-ligado-ajuda"
                  checked={v('enabled') === '1'}
                  onChange={(e) => mudar('enabled', e.target.checked ? '1' : '0')}
                />
                <label className="form-check-label" htmlFor="email-ligado">
                  <strong>Enviar e-mails</strong> <Origem origem={o('enabled')} />
                </label>
                <div className="form-text" id="email-ligado-ajuda">
                  Desligado, nada sai do sistema — comunicados e avisos ficam esperando na fila.
                </div>
              </div>
              <div className="row g-3">
                <div className="col-12 col-md-7">
                  <label className="form-label" htmlFor="email-host">
                    Servidor <Origem origem={o('host')} />
                  </label>
                  <input
                    id="email-host"
                    className="form-control"
                    placeholder="smtp.seudominio.com.br"
                    maxLength={190}
                    aria-describedby="email-host-ajuda"
                    value={v('host')}
                    onChange={(e) => mudar('host', e.target.value)}
                  />
                  <div className="form-text" id="email-host-ajuda">
                    Em branco: nada é enviado — as mensagens ficam retidas na fila até um servidor ser
                    informado.
                  </div>
                </div>
                <div className="col-6 col-md-2">
                  <label className="form-label" htmlFor="email-porta">
                    Porta <Origem origem={o('port')} />
                  </label>
                  <input
                    id="email-porta"
                    className="form-control"
                    type="number"
                    min={1}
                    max={65535}
                    value={v('port')}
                    onChange={(e) => mudar('port', e.target.value)}
                  />
                </div>
                <div className="col-6 col-md-3">
                  <label className="form-label" htmlFor="email-seguranca">
                    Segurança <Origem origem={o('encryption')} />
                  </label>
                  <select
                    id="email-seguranca"
                    className="form-select"
                    value={v('encryption')}
                    onChange={(e) => mudar('encryption', e.target.value)}
                  >
                    {Object.entries(Nucleo.CRIPTOGRAFIAS_EMAIL).map(([valor, rotulo]) => (
                      <option value={valor} key={valor}>
                        {rotulo}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-12 col-md-6">
                  <label className="form-label" htmlFor="email-usuario">
                    Usuário <Origem origem={o('user')} />
                  </label>
                  <input
                    id="email-usuario"
                    className="form-control"
                    autoComplete="off"
                    maxLength={190}
                    aria-describedby="email-usuario-ajuda"
                    value={v('user')}
                    onChange={(e) => mudar('user', e.target.value)}
                  />
                  <div className="form-text" id="email-usuario-ajuda">
                    Em branco quando o servidor interno não exige autenticação.
                  </div>
                </div>
                <div className="col-12 col-md-6">
                  <label className="form-label" htmlFor="email-senha">
                    Senha
                  </label>
                  <input
                    id="email-senha"
                    className="form-control"
                    type="password"
                    autoComplete="new-password"
                    placeholder={dados.senhaGuardada ? '•••••••• (guardada)' : 'não definida'}
                    aria-describedby="email-senha-ajuda"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                  />
                  {dados.senhaGuardada && !travada && (
                    <div className="form-check small mt-1">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id="email-apagar-senha"
                        checked={apagarSenha}
                        onChange={(e) => setApagarSenha(e.target.checked)}
                      />
                      <label className="form-check-label" htmlFor="email-apagar-senha">
                        apagar a senha guardada
                      </label>
                    </div>
                  )}
                  <div className="form-text" id="email-senha-ajuda">
                    Deixe em branco para manter a atual.{' '}
                    {dados.senhaIlegivel ? (
                      <span className="text-warning-emphasis">
                        A senha guardada foi cifrada com outra chave do aplicativo e não pode ser lida:
                        digite-a de novo.
                      </span>
                    ) : dados.chaveDeExemplo ? (
                      <span className="text-warning-emphasis">
                        A chave do aplicativo (APP_KEY) ainda é a de exemplo — troque-a no webapp.env.
                      </span>
                    ) : (
                      'Guardada cifrada no banco.'
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="card mb-3">
            <div className="card-header">
              <h2 className="h6 mb-0 fw-normal">Identificação da mensagem</h2>
            </div>
            <div className="card-body row g-3">
              <div className="col-12 col-md-6">
                <label className="form-label" htmlFor="email-de">
                  Endereço &quot;De&quot; <Origem origem={o('from')} />
                </label>
                <input
                  id="email-de"
                  className="form-control"
                  type="email"
                  placeholder="nao-responda@seudominio.com.br"
                  maxLength={190}
                  aria-describedby="email-de-ajuda"
                  value={v('from')}
                  onChange={(e) => mudar('from', e.target.value)}
                />
                <div className="form-text" id="email-de-ajuda">
                  Quase sempre precisa pertencer ao domínio da conta SMTP.
                </div>
              </div>
              <div className="col-12 col-md-6">
                <label className="form-label" htmlFor="email-nome">
                  Nome do remetente <Origem origem={o('from_name')} />
                </label>
                <input
                  id="email-nome"
                  className="form-control"
                  maxLength={190}
                  value={v('from_name')}
                  onChange={(e) => mudar('from_name', e.target.value)}
                />
              </div>
              <div className="col-12 col-md-6">
                <label className="form-label" htmlFor="email-responder">
                  Responder para <Origem origem={o('reply_to')} />
                </label>
                <input
                  id="email-responder"
                  className="form-control"
                  type="email"
                  placeholder="opcional"
                  maxLength={190}
                  value={v('reply_to')}
                  onChange={(e) => mudar('reply_to', e.target.value)}
                />
              </div>
              <div className="col-12 col-md-6">
                <label className="form-label" htmlFor="email-ehlo">
                  Nome na apresentação (EHLO) <Origem origem={o('ehlo')} />
                </label>
                <input
                  id="email-ehlo"
                  className="form-control"
                  maxLength={190}
                  aria-describedby="email-ehlo-ajuda"
                  value={v('ehlo')}
                  onChange={(e) => mudar('ehlo', e.target.value)}
                />
                <div className="form-text" id="email-ehlo-ajuda">
                  Só mexa se o servidor recusar a apresentação.
                </div>
              </div>
            </div>
          </div>

          <div className="card mb-3">
            <div className="card-header">
              <h2 className="h6 mb-0 fw-normal">Comportamento</h2>
            </div>
            <div className="card-body row g-3">
              <div className="col-12 col-md-4">
                <label className="form-label" htmlFor="email-tempo">
                  Tempo limite (s) <Origem origem={o('timeout')} />
                </label>
                <input
                  id="email-tempo"
                  className="form-control"
                  type="number"
                  min={3}
                  max={60}
                  value={v('timeout')}
                  onChange={(e) => mudar('timeout', e.target.value)}
                />
              </div>
              <div className="col-12 col-md-8">
                <label className="form-label" htmlFor="email-falha">
                  Se o SMTP falhar <Origem origem={o('fallback_mail')} />
                </label>
                <select
                  id="email-falha"
                  className="form-select"
                  aria-describedby="email-falha-ajuda"
                  value={v('fallback_mail')}
                  onChange={(e) => mudar('fallback_mail', e.target.value)}
                >
                  <option value="auto">
                    Automático — só usa mail() quando não há servidor configurado (recomendado)
                  </option>
                  <option value="0">Nunca — a falha do SMTP aparece como falha</option>
                  <option value="1">Sempre tentar mail() depois de uma falha do SMTP</option>
                </select>
                <div className="form-text" id="email-falha-ajuda">
                  A função mail() é do sistema antigo: no app a falha do SMTP sempre aparece como falha, e
                  esta opção só é guardada para ele.
                </div>
              </div>
            </div>
          </div>
        </fieldset>
        {!travada && (
          <div className="d-flex flex-wrap gap-2 mb-4">
            <button className="btn btn-primary" disabled={enviando}>
              <i className="bi bi-save me-1" aria-hidden="true" />
              Salvar
            </button>
            <button
              type="button"
              className="btn btn-outline-secondary"
              disabled={enviando}
              onClick={devolver}
            >
              Devolver ao arquivo
            </button>
          </div>
        )}
      </div>
      <div className="col-12 col-xl-4">
        <div className="card">
          <div className="card-header">
            <h2 className="h6 mb-0 fw-normal">Como isto funciona</h2>
          </div>
          <div className="card-body small">
            <p>
              O que você grava aqui <strong>sobrepõe</strong> o bloco <code>MAIL_*</code> do{' '}
              <code>webapp.env</code>. O selo ao lado de cada campo mostra de onde vem o valor em uso.
            </p>
            <p className="mb-0">
              Para travar tudo no arquivo (quando a hospedagem gerencia o e-mail), use{' '}
              <code>MAIL_LOCK=1</code> no <code>webapp.env</code>. Servidor em rede interna (o relay do
              hospital) só é aceito se a rede estiver liberada no servidor (
              <code>EMAIL_REDES_PERMITIDAS</code>).
            </p>
          </div>
        </div>
      </div>
    </form>
  );
}
