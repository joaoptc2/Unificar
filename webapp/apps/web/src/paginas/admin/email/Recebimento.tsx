/**
 * Aba "Recebimento" do e-mail (docs/porte-administracao.md AD84–AD89;
 * C/admin_mail.php:1113-1310): o resultado do último teste, o formulário do
 * servidor de recebimento (IMAP ou POP3) e o cartão "Testar" (ciclo
 * completo: envia uma mensagem com um código no assunto e procura por ela).
 *
 * Divergências (XA22): o resultado mostra só o total da caixa, se a
 * mensagem do ciclo chegou e a data dela — nada de remetente nem assunto de
 * outras mensagens; o resultado vem na resposta, não na sessão; o envio do
 * ciclo conta no limite de 12 testes por hora. O servidor recusa caixa em
 * endereço interno fora das redes liberadas (XA17) — a recusa vira o aviso.
 */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { avisar } from '../../../avisos';
import { Carregando, FalhaAoCarregar } from '../../../componentes/Estados';
import { useTituloDaTela } from '../../../titulo';
import { CHAVES_ADMIN, OPCOES_DE_FORMULARIO } from '../comum';

const CHAVE_CAIXA = [...CHAVES_ADMIN.email, 'recebimento'] as const;

export function AbaRecebimento() {
  useTituloDaTela('E-mail — recebimento');
  const caixa = useQuery({
    queryKey: CHAVE_CAIXA,
    queryFn: () => api.get('/admin/email/recebimento', Administracao.ConfiguracaoCaixaTela),
    ...OPCOES_DE_FORMULARIO,
  });
  const [resultado, setResultado] = useState<Administracao.ResultadoTesteCaixa | null>(null);
  if (caixa.isPending) return <Carregando />;
  if (caixa.isError) return <FalhaAoCarregar erro={caixa.error} />;
  return (
    <>
      <p className="text-muted">
        Confere se a caixa do portal <strong>recebe</strong> mensagens. O teste de entrega, na aba ao lado,
        mostra que o servidor de saída aceitou o e-mail; este abre a caixa e lê o que chegou. Juntos respondem
        a pergunta inteira: saiu e chegou.
      </p>
      {resultado && <ResultadoDaCaixa r={resultado} />}
      <div className="row g-3">
        <div className="col-12 col-lg-7">
          <FormularioCaixa key={caixa.dataUpdatedAt} dados={caixa.data} />
        </div>
        <div className="col-12 col-lg-5">
          <CartaoTestar sugestao={caixa.data.valores.user ?? ''} mostrar={setResultado} />
        </div>
      </div>
    </>
  );
}

function ResultadoDaCaixa({ r }: { r: Administracao.ResultadoTesteCaixa }) {
  const ciclo = r.codigoProcurado !== null && r.codigoProcurado !== '';
  const classe = !r.ok ? 'danger' : ciclo && !r.encontrada ? 'warning' : 'success';
  return (
    <>
      <div className={`alert alert-${classe}`} role="status" data-teste="resultado-caixa">
        <h2 className="h6 mb-2">
          {!r.ok ? (
            <>
              <i className="bi bi-x-octagon me-1" aria-hidden="true" />
              Não foi possível ler a caixa
            </>
          ) : !ciclo ? (
            <>
              <i className="bi bi-check-circle me-1" aria-hidden="true" />
              Caixa acessada com sucesso
            </>
          ) : r.encontrada ? (
            <>
              <i className="bi bi-check-circle me-1" aria-hidden="true" />
              Ciclo completo: a mensagem enviada chegou
            </>
          ) : (
            <>
              <i className="bi bi-hourglass-split me-1" aria-hidden="true" />A caixa abriu, mas a mensagem
              ainda não apareceu
            </>
          )}
          <span className="small fw-normal ms-1">({r.ms} ms)</span>
        </h2>
        {!r.ok ? (
          <>
            <p className="mb-1">
              <strong>{r.codigo}</strong> — {r.mensagem}
            </p>
            {r.dica && <p className="mb-0 small">{r.dica}</p>}
          </>
        ) : (
          <p className="mb-1 small">
            {r.total ?? 0} mensagem(ns) na caixa.
            {ciclo && r.encontrada && r.dataDaEncontrada && (
              <> A mensagem do teste chegou em {r.dataDaEncontrada}.</>
            )}
            {ciclo && !r.encontrada && (
              <>
                {' '}
                A procura foi pelo código <code>{r.codigoProcurado}</code> — a entrega pode levar alguns
                segundos a mais. Repita o teste em instantes.
              </>
            )}
          </p>
        )}
      </div>
      {r.transcricao.length > 0 && (
        <details className="mb-3">
          <summary className="small text-muted">Conversa com o servidor</summary>
          <pre className="small bg-body-tertiary border rounded p-2 mt-2 mb-0 transcricao-caixa">
            {r.transcricao.join('\n')}
          </pre>
        </details>
      )}
    </>
  );
}

function FormularioCaixa({ dados }: { dados: Administracao.ConfiguracaoCaixaTela }) {
  const cliente = useQueryClient();
  const [valores, setValores] = useState<Record<string, string>>(() => ({
    ...Administracao.PADROES_CAIXA,
    ...dados.valores,
  }));
  const [senha, setSenha] = useState('');
  const [enviando, setEnviando] = useState(false);
  const v = (c: string) => valores[c] ?? '';
  const mudar = (c: string, valor: string) => setValores((atual) => ({ ...atual, [c]: valor }));

  async function executar(acao: () => Promise<string>) {
    setEnviando(true);
    try {
      avisar('sucesso', await acao());
      setSenha('');
      await cliente.invalidateQueries({ queryKey: CHAVE_CAIXA });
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
      const r = await api.put('/admin/email/recebimento', Administracao.RespostaComAviso, { valores, senha });
      return r.mensagem;
    });
  };
  const esquecer = () => {
    if (!window.confirm('Remover a senha guardada desta caixa?')) return;
    void executar(async () => {
      const r = await api.post('/admin/email/recebimento/esquecer-senha', Administracao.RespostaComAviso);
      return r.mensagem;
    });
  };

  return (
    <form onSubmit={salvar}>
      <div className="card">
        <div className="card-header">
          <h2 className="h6 mb-0 fw-normal">Servidor de recebimento</h2>
        </div>
        <div className="card-body">
          <div className="row g-3">
            <div className="col-12 col-md-4">
              <label className="form-label" htmlFor="mi-proto">
                Protocolo
              </label>
              <select
                className="form-select"
                id="mi-proto"
                aria-describedby="mi-proto-ajuda"
                value={v('protocol')}
                onChange={(e) => mudar('protocol', e.target.value)}
              >
                <option value="imap">IMAP</option>
                <option value="pop3">POP3</option>
              </select>
              <div className="form-text" id="mi-proto-ajuda">
                IMAP mantém as mensagens no servidor; prefira-o.
              </div>
            </div>
            <div className="col-12 col-md-8">
              <label className="form-label" htmlFor="mi-host">
                Servidor
              </label>
              <input
                className="form-control"
                id="mi-host"
                maxLength={200}
                placeholder="imap.seudominio.com.br"
                value={v('host')}
                onChange={(e) => mudar('host', e.target.value)}
              />
            </div>
            <div className="col-6 col-md-4">
              <label className="form-label" htmlFor="mi-sec">
                Segurança
              </label>
              <select
                className="form-select"
                id="mi-sec"
                value={v('security')}
                onChange={(e) => mudar('security', e.target.value)}
              >
                <option value="ssl">SSL/TLS direto</option>
                <option value="starttls">STARTTLS</option>
                <option value="none">Sem criptografia</option>
              </select>
            </div>
            <div className="col-6 col-md-4">
              <label className="form-label" htmlFor="mi-porta">
                Porta
              </label>
              <input
                type="number"
                className="form-control"
                id="mi-porta"
                min={1}
                max={65535}
                aria-describedby="mi-porta-ajuda"
                value={v('port')}
                onChange={(e) => mudar('port', e.target.value)}
              />
              <div className="form-text" id="mi-porta-ajuda">
                993/143 IMAP · 995/110 POP3
              </div>
            </div>
            <div className="col-12 col-md-4">
              <label className="form-label" htmlFor="mi-tempo">
                Tempo limite (s)
              </label>
              <input
                type="number"
                className="form-control"
                id="mi-tempo"
                min={3}
                max={60}
                value={v('timeout')}
                onChange={(e) => mudar('timeout', e.target.value)}
              />
            </div>
            <div className="col-12 col-md-6">
              <label className="form-label" htmlFor="mi-usuario">
                Usuário
              </label>
              <input
                className="form-control"
                id="mi-usuario"
                autoComplete="off"
                maxLength={200}
                placeholder="portal@seudominio.com.br"
                value={v('user')}
                onChange={(e) => mudar('user', e.target.value)}
              />
            </div>
            <div className="col-12 col-md-6">
              <label className="form-label" htmlFor="mi-senha">
                Senha
              </label>
              <input
                type="password"
                className="form-control"
                id="mi-senha"
                autoComplete="new-password"
                placeholder={
                  dados.senhaGuardada ? 'já configurada — deixe em branco para manter' : 'senha da caixa'
                }
                aria-describedby="mi-senha-ajuda"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
              />
              <div className="form-text" id="mi-senha-ajuda">
                Guardada cifrada, como a do SMTP. Em contas com verificação em duas etapas, use senha de
                aplicativo.
                {dados.senhaIlegivel && (
                  <span className="text-warning-emphasis">
                    {' '}
                    A senha guardada foi cifrada com outra chave do aplicativo e não pode ser lida: digite-a
                    de novo.
                  </span>
                )}
              </div>
            </div>
            <div className="col-12 col-md-6">
              <label className="form-label" htmlFor="mi-caixa">
                Caixa (IMAP)
              </label>
              <input
                className="form-control"
                id="mi-caixa"
                maxLength={100}
                placeholder="INBOX"
                value={v('mailbox')}
                onChange={(e) => mudar('mailbox', e.target.value)}
              />
            </div>
            <div className="col-12 col-md-6 d-flex align-items-end">
              <div className="form-check">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="mi-verificar"
                  checked={v('verify_peer') === '1'}
                  onChange={(e) => mudar('verify_peer', e.target.checked ? '1' : '0')}
                />
                <label className="form-check-label" htmlFor="mi-verificar">
                  Verificar o certificado do servidor
                </label>
              </div>
            </div>
          </div>
        </div>
        <div className="card-footer d-flex flex-wrap gap-2">
          <button className="btn btn-primary" disabled={enviando}>
            <i className="bi bi-check-lg me-1" aria-hidden="true" />
            Salvar
          </button>
          {dados.senhaGuardada && (
            <button
              type="button"
              className="btn btn-outline-secondary"
              disabled={enviando}
              onClick={esquecer}
            >
              Esquecer a senha
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

function CartaoTestar({
  sugestao,
  mostrar,
}: {
  sugestao: string;
  mostrar: (r: Administracao.ResultadoTesteCaixa) => void;
}) {
  const [ciclo, setCiclo] = useState(true);
  const [para, setPara] = useState(sugestao);
  const [testando, setTestando] = useState(false);

  async function testar(e: FormEvent) {
    e.preventDefault();
    setTestando(true);
    try {
      mostrar(
        await api.post('/admin/email/recebimento/teste', Administracao.ResultadoTesteCaixa, { ciclo, para }),
      );
      window.scrollTo(0, 0);
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível testar a caixa.');
    } finally {
      setTestando(false);
    }
  }

  return (
    <form onSubmit={(e) => void testar(e)}>
      <div className="card">
        <div className="card-header">
          <h2 className="h6 mb-0 fw-normal">Testar</h2>
        </div>
        <div className="card-body">
          <div className="form-check form-switch mb-3">
            <input
              className="form-check-input"
              type="checkbox"
              role="switch"
              id="mi-ciclo"
              aria-describedby="mi-ciclo-ajuda"
              checked={ciclo}
              onChange={(e) => setCiclo(e.target.checked)}
            />
            <label className="form-check-label" htmlFor="mi-ciclo">
              Ciclo completo (enviar e procurar)
            </label>
            <div className="form-text" id="mi-ciclo-ajuda">
              Envia uma mensagem com um código no assunto e procura por ela na caixa. Desligado, apenas abre a
              caixa e conta o que já está lá.
            </div>
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="mi-para">
              Enviar para
            </label>
            <input
              className="form-control"
              id="mi-para"
              maxLength={320}
              placeholder="a própria caixa"
              aria-describedby="mi-para-ajuda"
              value={para}
              onChange={(e) => setPara(e.target.value)}
            />
            <div className="form-text" id="mi-para-ajuda">
              Normalmente o próprio endereço da caixa ao lado.
            </div>
          </div>
          <p className="small text-muted mb-0">
            O teste usa os valores <strong>salvos</strong>. Altere e salve o formulário ao lado antes de
            testar.
          </p>
        </div>
        <div className="card-footer">
          <button className="btn btn-primary w-100" disabled={testando}>
            <i className="bi bi-inbox me-1" aria-hidden="true" />
            {testando ? 'Testando…' : 'Testar recebimento'}
          </button>
        </div>
      </div>
    </form>
  );
}
