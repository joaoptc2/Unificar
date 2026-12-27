/**
 * Caixa de e-mail pessoal (modules/meu/pages/email.php; MS85–MS110): a
 * configuração, a senha de aplicativo (só na sessão, cifrada no servidor;
 * DMS4), a lista das 25 mais recentes, a leitura (HTML sanitizado, imagens
 * externas bloqueadas, anexos só listados) e a resposta pelo SMTP da própria
 * pessoa. A senha nunca fica no estado da tela depois do envio nem vai para
 * o navegador de volta.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Meu } from '@unificar/shared';
import { api } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { HtmlSanitizado } from '../../componentes/HtmlSanitizado';
import { useTituloDaTela } from '../../titulo';
import { N, SemPermissao, textoDoErro, useGravar, useMeu } from './comum';

/** A data do cabeçalho (já sem o dia da semana) no relógio de São Paulo: d/m H:i ou d/m/Y H:i (email.php). */
function quando(data: string, completo: boolean): string {
  const t = Date.parse(data);
  if (Number.isNaN(t)) return '';
  const p = new Intl.DateTimeFormat('pt-BR', {
    timeZone: Meu.FUSO_MEU,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(t));
  const v = (tipo: string) => p.find((x) => x.type === tipo)?.value ?? '';
  return completo
    ? `${v('day')}/${v('month')}/${v('year')} ${v('hour')}:${v('minute')}`
    : `${v('day')}/${v('month')} ${v('hour')}:${v('minute')}`;
}

/** Core\HealthCheck::bytes: B, KB, MB, GB com uma casa (vírgula). */
function bytes(n: number): string {
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : v.toFixed(1).replace('.', ',')} ${u[i]}`;
}

export function Email() {
  useTituloDaTela('E-mail');
  const { pode } = useMeu();
  const [params] = useSearchParams();
  const {
    data: conta,
    error,
    isPending,
  } = useQuery({
    queryKey: ['meu', 'email', 'conta'],
    queryFn: () => api.get('/meu/email', Meu.ContaResposta),
    enabled: pode('email.view'),
  });
  if (!pode('email.view')) return <SemPermissao />;
  if (isPending) return <Carregando />;
  if (error) return <FalhaAoCarregar erro={error} />;
  const configurar = params.has('config') || !conta.configurada;
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-envelope me-2" aria-hidden="true" />
          Minha caixa de e-mail
        </h1>
        <div className="d-flex gap-2">
          {conta.configurada && !configurar && (
            <Link className="btn btn-outline-secondary btn-sm" to="/meu/email?config=1">
              <i className="bi bi-gear me-1" aria-hidden="true" />
              Configuração
            </Link>
          )}
          {conta.aberta && <Trancar />}
        </div>
      </div>
      {configurar ? (
        pode('email.manage') ? (
          <Configuracao conta={conta} />
        ) : (
          <SemPermissao />
        )
      ) : !conta.aberta ? (
        <Abrir conta={conta} />
      ) : (
        <Caixa conta={conta} />
      )}
    </>
  );
}

function Trancar() {
  const gravar = useGravar();
  return (
    <button
      type="button"
      className="btn btn-outline-secondary btn-sm"
      onClick={() => void gravar(() => api.post('/meu/email/trancar', Meu.MensagemResposta))}
    >
      <i className="bi bi-lock me-1" aria-hidden="true" />
      Trancar
    </button>
  );
}

function Configuracao({ conta }: { conta: Meu.ContaResposta }) {
  const navegar = useNavigate();
  const gravar = useGravar();
  const { me } = useMeu();
  const [c, setC] = useState({
    // Sem caixa configurada, o e-mail do cadastro (email.php:239).
    usuario: conta.configurada ? conta.usuario : me.usuario.email,
    caixa: conta.configurada ? conta.caixa : 'INBOX',
    host: conta.configurada ? conta.host : 'imap.zoho.com',
    porta: String(conta.configurada ? conta.porta : 993),
    seguranca: conta.seguranca === 'starttls' ? 'starttls' : 'ssl',
    smtp_host: conta.configurada ? conta.smtpHost : 'smtp.zoho.com',
    smtp_porta: String(conta.configurada ? conta.smtpPorta : 465),
    smtp_seg: conta.smtpSeg === 'tls' ? 'tls' : 'ssl',
  });
  const [enviando, setEnviando] = useState(false);
  const mudar = (campo: Partial<typeof c>) => setC((x) => ({ ...x, ...campo }));
  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    const r = await gravar(() => api.put('/meu/email/conta', Meu.MensagemResposta, c), {
      rota: '/meu/email',
    });
    setEnviando(false);
    if (r) await navegar('/meu/email');
  }
  return (
    <section className="card mb-3" aria-labelledby="config-caixa">
      <div className="card-header" id="config-caixa">
        Configuração da caixa
      </div>
      <div className="card-body">
        {(conta.seguranca === 'nenhuma' || conta.smtpSeg === 'nenhuma') && (
          <div className="alert alert-warning small">{N.semCriptografia}</div>
        )}
        <div className="alert alert-info small">
          <strong>A senha não fica guardada.</strong> Você a digita uma vez por sessão e ela some quando você
          sai. O hospital não guarda a chave da sua caixa: nem no banco, nem no backup. No Zoho, gere uma{' '}
          <strong>senha de aplicativo</strong> (Minha Conta › Segurança) — a senha normal é recusada quando há
          verificação em duas etapas.
        </div>
        <form onSubmit={(e) => void salvar(e)}>
          <div className="row g-2">
            <div className="col-12 col-md-6">
              <label className="form-label small fw-semibold" htmlFor="e_user">
                Seu endereço de e-mail
              </label>
              <input
                className="form-control"
                id="e_user"
                type="email"
                required
                maxLength={190}
                autoComplete="email"
                value={c.usuario}
                onChange={(e) => mudar({ usuario: e.target.value })}
              />
            </div>
            <div className="col-12 col-md-6">
              <label className="form-label small fw-semibold" htmlFor="e_caixa">
                Pasta
              </label>
              <input
                className="form-control"
                id="e_caixa"
                maxLength={190}
                value={c.caixa}
                onChange={(e) => mudar({ caixa: e.target.value })}
              />
            </div>
            <div className="col-12 col-md-4">
              <label className="form-label small fw-semibold" htmlFor="e_host">
                Servidor de leitura (IMAP)
              </label>
              <input
                className="form-control form-control-sm"
                id="e_host"
                maxLength={190}
                value={c.host}
                onChange={(e) => mudar({ host: e.target.value })}
              />
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small fw-semibold" htmlFor="e_porta">
                Porta
              </label>
              <input
                className="form-control form-control-sm"
                id="e_porta"
                type="number"
                min={1}
                max={65535}
                value={c.porta}
                onChange={(e) => mudar({ porta: e.target.value })}
              />
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small fw-semibold" htmlFor="e_seg">
                Cripto
              </label>
              <select
                className="form-select form-select-sm"
                id="e_seg"
                value={c.seguranca}
                onChange={(e) => mudar({ seguranca: e.target.value })}
              >
                <option value="ssl">SSL/TLS</option>
                <option value="starttls">STARTTLS</option>
              </select>
            </div>
            <div className="col-12 col-md-4">
              <label className="form-label small fw-semibold" htmlFor="e_shost">
                Servidor de envio (SMTP)
              </label>
              <input
                className="form-control form-control-sm"
                id="e_shost"
                maxLength={190}
                value={c.smtp_host}
                onChange={(e) => mudar({ smtp_host: e.target.value })}
              />
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small fw-semibold" htmlFor="e_sporta">
                Porta
              </label>
              <input
                className="form-control form-control-sm"
                id="e_sporta"
                type="number"
                min={1}
                max={65535}
                value={c.smtp_porta}
                onChange={(e) => mudar({ smtp_porta: e.target.value })}
              />
            </div>
            <div className="col-6 col-md-2">
              <label className="form-label small fw-semibold" htmlFor="e_sseg">
                Cripto
              </label>
              <select
                className="form-select form-select-sm"
                id="e_sseg"
                value={c.smtp_seg}
                onChange={(e) => mudar({ smtp_seg: e.target.value })}
              >
                <option value="ssl">SSL</option>
                <option value="tls">TLS</option>
              </select>
            </div>
          </div>
          <button className="btn btn-primary btn-sm mt-3" disabled={enviando}>
            Salvar
          </button>
          {conta.configurada && (
            <Link className="btn btn-link btn-sm mt-3" to="/meu/email">
              Voltar
            </Link>
          )}
        </form>
      </div>
    </section>
  );
}

function Abrir({ conta }: { conta: Meu.ContaResposta }) {
  const cliente = useQueryClient();
  const [senha, setSenha] = useState('');
  const [enviando, setEnviando] = useState(false);
  const seguro = conta.conexaoSegura;
  async function abrir(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    try {
      const r = await api.post('/meu/email/abrir', Meu.MensagemResposta, { senha });
      avisar('sucesso', r.mensagem);
    } catch (erro) {
      avisar('erro', textoDoErro(erro));
    } finally {
      // A senha não fica na memória da tela, nem quando o servidor a recusa.
      setSenha('');
      setEnviando(false);
      await cliente.invalidateQueries({ queryKey: ['meu', 'email'] });
    }
  }
  return (
    <section className="card mb-3 meu-abrir-caixa" aria-labelledby="abrir-caixa">
      <div className="card-header" id="abrir-caixa">
        <i className="bi bi-lock me-2" aria-hidden="true" />
        Abrir a caixa
      </div>
      <div className="card-body">
        {!seguro && (
          <div className="alert alert-danger">
            <strong>Esta página chegou por http.</strong> Digitar aqui mandaria a senha da sua caixa de e-mail
            em texto claro pela rede — quem estiver no caminho consegue ler. Acesse o portal por{' '}
            <code>https://</code> e volte.
          </div>
        )}
        <p className="small text-muted text-break">
          {conta.usuario} · {conta.host}
        </p>
        <div className="alert alert-info small py-2">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          Se a conta tem <strong>verificação em duas etapas</strong> (o normal no Zoho), a senha comum da
          conta <strong>é recusada</strong> aqui. Use uma <strong>senha de aplicativo</strong>:
          <ol className="mb-1 mt-1 ps-3">
            <li>
              Zoho Mail › <em>Minha Conta</em> › <em>Segurança</em> › <em>Senhas de aplicativo</em>.
            </li>
            <li>
              Gere uma para <em>IMAP</em> (ou &quot;Mail&quot;) e copie o código.
            </li>
            <li>
              Cole abaixo <strong>sem os espaços</strong> que aparecem só para facilitar a leitura.
            </li>
          </ol>
          <a
            href="https://mail.zoho.com/zm/#settings/security/apppasswords"
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir as senhas de aplicativo do Zoho{' '}
            <i className="bi bi-box-arrow-up-right small" aria-hidden="true" />
            <span className="visually-hidden"> (abre em nova aba)</span>
          </a>
        </div>
        <form onSubmit={(e) => void abrir(e)}>
          <div className="mb-3">
            <label className="form-label small fw-semibold" htmlFor="e_senha">
              Senha de aplicativo
            </label>
            <input
              type="password"
              className="form-control"
              id="e_senha"
              required
              // email.php:320 abre com o cursor no campo
              autoFocus
              autoComplete="off"
              aria-describedby="e_senha_ajuda"
              disabled={!seguro}
              maxLength={1000}
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
            />
            <div className="form-text small" id="e_senha_ajuda">
              Ela <strong>não é guardada</strong>: vale só nesta sessão e some quando você sair. Não é a senha
              normal do Zoho, e vai <strong>sem espaços</strong>.
            </div>
          </div>
          <button className="btn btn-primary" disabled={!seguro || enviando}>
            <i className="bi bi-unlock me-1" aria-hidden="true" />
            Abrir
          </button>
        </form>
      </div>
    </section>
  );
}

function Caixa({ conta }: { conta: Meu.ContaResposta }) {
  const cliente = useQueryClient();
  const [params] = useSearchParams();
  const ver = /^\d{1,10}$/.test(params.get('ver') ?? '') ? Number(params.get('ver')) : null;
  const lista = useQuery({
    queryKey: ['meu', 'email', 'mensagens'],
    queryFn: async () => {
      const r = await api.get('/meu/email/mensagens', Meu.ListaEmailResposta);
      if (r.trancou) void cliente.invalidateQueries({ queryKey: ['meu', 'email', 'conta'] });
      return r;
    },
    refetchOnWindowFocus: false,
  });
  if (lista.isPending) return <Carregando texto="Abrindo a caixa…" />;
  if (lista.error) return <div className="alert alert-danger">{textoDoErro(lista.error)}</div>;
  const { mensagens, erro } = lista.data;
  return (
    <>
      {erro && (
        <div className="alert alert-danger" role="alert">
          {erro}
        </div>
      )}
      <div className="row g-3">
        <div className={`col-12 ${ver !== null ? 'col-lg-5' : ''}`}>
          <section className="card" aria-label="Mensagens">
            <div className="card-header d-flex justify-content-between align-items-center">
              <span className="text-break">{conta.caixa}</span>
              <span className="badge text-bg-light border">{mensagens.length}</span>
            </div>
            {mensagens.length === 0 ? (
              <div className="card-body text-center text-muted py-4">Nenhuma mensagem.</div>
            ) : (
              <ul className="list-group list-group-flush">
                {mensagens.map((m) => {
                  const ativa = ver === m.uid;
                  return (
                    <li key={m.uid} className={`list-group-item ${ativa ? 'active' : ''}`}>
                      <Link
                        className={`text-decoration-none d-block ${ativa ? 'text-white' : ''}`}
                        to={`/meu/email?ver=${m.uid}`}
                        aria-current={ativa ? 'true' : undefined}
                      >
                        <div className="d-flex justify-content-between gap-2">
                          <span className={`${m.lida ? '' : 'fw-bold'} text-truncate`}>
                            {m.de.nome || m.de.email}
                          </span>
                          <small className="flex-shrink-0">{m.data ? quando(m.data, false) : ''}</small>
                        </div>
                        <div
                          className={`small text-truncate ${m.lida ? (ativa ? '' : 'text-muted') : 'fw-semibold'}`}
                        >
                          {m.assunto}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
        {ver !== null && (
          <div className="col-12 col-lg-7">
            <Mensagem key={ver} uid={ver} />
          </div>
        )}
      </div>
    </>
  );
}

function Mensagem({ uid }: { uid: number }) {
  const { pode } = useMeu();
  const {
    data: m,
    error,
    isPending,
  } = useQuery({
    queryKey: ['meu', 'email', 'mensagem', uid],
    queryFn: () => api.get(`/meu/email/mensagens/${uid}`, Meu.MensagemLida),
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (isPending) return <Carregando />;
  if (error) return <div className="alert alert-danger">{textoDoErro(error)}</div>;
  return (
    <article className="card" aria-labelledby="mensagem-assunto">
      <div className="card-header">
        <h2 className="h6 fw-semibold mb-0 text-break" id="mensagem-assunto">
          {m.assunto}
        </h2>
        <div className="small text-muted text-break">
          {m.de.nome || m.de.email} &lt;{m.de.email}&gt; · {m.data ? quando(m.data, true) : ''}
        </div>
      </div>
      <div className="card-body">
        {m.imagensBloqueadas && (
          <div className="alert alert-secondary small py-1">
            <i className="bi bi-image me-1" aria-hidden="true" />
            {N.imagensBloqueadas}
          </div>
        )}
        {m.html !== null ? (
          <HtmlSanitizado className="meu-email-corpo" html={m.html} />
        ) : (
          <div className="meu-email-texto">{m.texto}</div>
        )}
        {m.truncada && (
          <div className="alert alert-warning small mt-2 mb-0">
            Esta mensagem é grande demais para abrir inteira aqui — o corpo foi cortado. Veja pelo webmail.
          </div>
        )}
        {m.anexos.length > 0 && (
          <>
            <hr />
            <p className="small text-muted mb-1">Anexos (baixe pelo webmail):</p>
            <ul className="small mb-0">
              {m.anexos.map((a, i) => (
                <li key={i} className="text-break">
                  {a.nome || 'sem nome'} <span className="text-muted">({bytes(a.bytes)})</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {pode('email.enviar') && (
        <div className="card-footer bg-transparent">
          <Responder m={m} />
        </div>
      )}
    </article>
  );
}

function Responder({ m }: { m: Meu.MensagemLida }) {
  const cliente = useQueryClient();
  const [para, setPara] = useState(m.de.email);
  const [assunto, setAssunto] = useState(m.assuntoResposta);
  const [corpo, setCorpo] = useState(m.citacao);
  const [enviando, setEnviando] = useState(false);
  // O resultado fica junto do formulário (no celular o aviso do topo ficava
  // fora da tela), e a resposta enviada sai do campo (revisão 1, web1-05).
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);
  const aviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (resultado) aviso.current?.scrollIntoView({ block: 'nearest' });
  }, [resultado]);
  async function responder(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setResultado(null);
    try {
      const r = await api.post(`/meu/email/mensagens/${m.uid}/resposta`, Meu.MensagemResposta, {
        para,
        assunto,
        corpo,
      });
      setResultado({ ok: true, texto: r.mensagem });
      setCorpo('');
      await cliente.invalidateQueries({ queryKey: ['meu'] });
    } catch (erro) {
      setResultado({ ok: false, texto: textoDoErro(erro) });
    } finally {
      setEnviando(false);
    }
  }
  return (
    <form onSubmit={(e) => void responder(e)} aria-label="Responder">
      <div className="row g-2 mb-2">
        <div className="col-12 col-md-5">
          <input
            className="form-control form-control-sm"
            type="email"
            required
            aria-label="Para"
            value={para}
            onChange={(e) => setPara(e.target.value)}
          />
        </div>
        <div className="col-12 col-md-7">
          <input
            className="form-control form-control-sm"
            aria-label="Assunto"
            value={assunto}
            onChange={(e) => setAssunto(e.target.value)}
          />
        </div>
      </div>
      <textarea
        className="form-control form-control-sm mb-2"
        rows={5}
        aria-label="Resposta"
        maxLength={Meu.LIMITES_EMAIL.caracteresResposta}
        value={corpo}
        onChange={(e) => setCorpo(e.target.value)}
      />
      <button className="btn btn-primary btn-sm" disabled={enviando}>
        <i className="bi bi-reply me-1" aria-hidden="true" />
        Responder
      </button>
      {resultado && (
        <div
          ref={aviso}
          className={`alert ${resultado.ok ? 'alert-success' : 'alert-danger'} small mt-2 mb-0`}
          role={resultado.ok ? 'status' : 'alert'}
        >
          {resultado.texto}
        </div>
      )}
    </form>
  );
}
