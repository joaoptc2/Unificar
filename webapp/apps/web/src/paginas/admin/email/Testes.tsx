/**
 * Abas "Teste de entrega" e "Histórico de testes" do e-mail
 * (docs/porte-administracao.md AD69–AD74; C/admin_mail.php:402-464,
 * 628-764): o formulário (destino, caminho, "N de 12 testes restantes nesta
 * hora"), o quadro do que o teste prova, a lista dos 30 últimos e o detalhe
 * de um teste (resultado, dica pelo código, tempo de cada etapa e a conversa
 * com o servidor, com usuário e senha mascarados).
 *
 * Como o PHP: com o teste registrado, a tela vai ao detalhe dele; sem
 * registro (endereço inválido, limite), o erro fica na aba. O IP de quem
 * pediu aparece mascarado (XA19); a função mail() do PHP não existe no app
 * (o caminho responde SEM_SERVIDOR, XN7).
 */
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { avisar, VoltarComAviso } from '../../../avisos';
import { Carregando, FalhaAoCarregar } from '../../../componentes/Estados';
import { useTituloDaTela } from '../../../titulo';
import { CHAVES_ADMIN } from '../comum';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const CHAVE_TESTES = [...CHAVES_ADMIN.email, 'testes'] as const;

/** date('d/m H:i'). */
function quandoCurto(em: string): string {
  return `${em.slice(8, 10)}/${em.slice(5, 7)} ${em.slice(11, 16)}`;
}

/** date('d/m/Y H:i:s'). */
function quandoCompleto(em: string): string {
  return `${em.slice(8, 10)}/${em.slice(5, 7)}/${em.slice(0, 4)} ${em.slice(11, 19)}`;
}

export function LimitesDoTeste() {
  return (
    <ul className="mb-2">
      {Administracao.LIMITES_DO_TESTE.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  );
}

export function AbaTeste() {
  useTituloDaTela('E-mail — teste de entrega');
  const estado = useQuery({
    queryKey: [...CHAVE_TESTES, 'estado'],
    queryFn: () => api.get('/admin/email/teste', Administracao.EstadoTesteEntrega),
  });
  if (estado.isPending) return <Carregando />;
  if (estado.isError) return <FalhaAoCarregar erro={estado.error} />;
  return <FormularioTeste estado={estado.data} />;
}

function FormularioTeste({ estado }: { estado: Administracao.EstadoTesteEntrega }) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [para, setPara] = useState(estado.sugestao);
  const [caminho, setCaminho] = useState<Administracao.CaminhoTeste>('smtp');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    try {
      const r = await api.post('/admin/email/teste', Administracao.ResultadoTesteEntrega, { para, caminho });
      await cliente.invalidateQueries({ queryKey: CHAVE_TESTES });
      if (r.id !== null) {
        await navegar(`/admin/email/historico/${r.id}`);
        return;
      }
      avisar('erro', r.mensagem || 'Não foi possível executar o teste.');
      window.scrollTo(0, 0);
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível executar o teste.');
      window.scrollTo(0, 0);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="row g-3">
      <div className="col-12 col-lg-7">
        <div className="card">
          <div className="card-header">
            <h2 className="h6 mb-0 fw-normal">Enviar mensagem de teste</h2>
          </div>
          <div className="card-body">
            <form onSubmit={(e) => void enviar(e)}>
              <div className="mb-3">
                <label className="form-label" htmlFor="teste-para">
                  Enviar para
                </label>
                <input
                  id="teste-para"
                  className="form-control"
                  type="email"
                  required
                  maxLength={320}
                  placeholder="seu.email@exemplo.com.br"
                  aria-describedby="teste-para-ajuda"
                  value={para}
                  onChange={(e) => setPara(e.target.value)}
                />
                <div className="form-text" id="teste-para-ajuda">
                  Use um endereço que você consiga abrir agora.
                </div>
              </div>
              <fieldset className="mb-3">
                <legend className="form-label fs-6">Caminho</legend>
                {Object.entries(Administracao.CAMINHOS_TESTE).map(([chave, rotulo]) => (
                  <div className="form-check" key={chave}>
                    <input
                      className="form-check-input"
                      type="radio"
                      name="caminho"
                      id={`caminho-${chave}`}
                      value={chave}
                      checked={caminho === chave}
                      onChange={() => setCaminho(chave as Administracao.CaminhoTeste)}
                    />
                    <label className="form-check-label" htmlFor={`caminho-${chave}`}>
                      {rotulo}
                    </label>
                  </div>
                ))}
                <div className="form-text">
                  A função mail() é do sistema antigo: no app, esse caminho responde que não há servidor.
                </div>
              </fieldset>
              <button className="btn btn-primary" disabled={enviando || estado.restantes <= 0}>
                <i className="bi bi-send me-1" aria-hidden="true" />
                Enviar teste
              </button>
              <span className="small text-muted ms-2" data-teste="testes-restantes">
                {M.testesRestantes(estado.restantes)}
              </span>
            </form>
          </div>
        </div>
      </div>
      <div className="col-12 col-lg-5">
        <div className="card">
          <div className="card-header">
            <h2 className="h6 mb-0 fw-normal">O que o teste prova (e o que não prova)</h2>
          </div>
          <div className="card-body small">
            <p>
              <strong>Prova:</strong> que o servidor de saída aceitou a mensagem, e mostra em qual etapa a
              conversa parou quando não aceita.
            </p>
            <p>
              <strong>Não prova:</strong>
            </p>
            <LimitesDoTeste />
            <p className="mb-0 text-muted">
              O assunto e o corpo são fixos, escritos pelo próprio sistema — o formulário não envia texto
              livre para ninguém.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function SeloDoResultado({ t }: { t: Administracao.LinhaTeste }) {
  if (t.resultado === 'ok') return <span className="badge text-bg-success">aceito</span>;
  if (t.resultado === 'running') return <span className="badge text-bg-secondary">em andamento</span>;
  return <span className="badge text-bg-danger">{t.codigo || 'falhou'}</span>;
}

export function AbaHistorico() {
  useTituloDaTela('E-mail — histórico de testes');
  const lista = useQuery({
    queryKey: [...CHAVE_TESTES, 'lista'],
    queryFn: () => api.get('/admin/email/testes', Administracao.HistoricoTestes),
  });
  if (lista.isPending) return <Carregando />;
  if (lista.isError) return <FalhaAoCarregar erro={lista.error} />;
  return (
    <>
      <div className="table-responsive">
        <table className="table table-sm align-middle tabela-empilhada" data-teste="historico-testes">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Quando</th>
              <th scope="col">Para</th>
              <th scope="col">Caminho</th>
              <th scope="col">Resultado</th>
              <th scope="col">Tempo</th>
              <th scope="col">Quem</th>
              <th scope="col">
                <span className="visually-hidden">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lista.data.testes.length === 0 && (
              <tr>
                <td colSpan={8} className="text-center text-muted py-4">
                  {M.nenhumTeste}
                </td>
              </tr>
            )}
            {lista.data.testes.map((t) => (
              <tr key={t.id}>
                <td className="text-muted">{t.id}</td>
                <td className="small text-nowrap" data-rotulo="Quando">
                  {quandoCurto(t.quando)}
                </td>
                <td className="small text-break" data-rotulo="Para">
                  {t.para}
                </td>
                <td className="small" data-rotulo="Caminho">
                  {t.caminho}
                </td>
                <td data-rotulo="Resultado">
                  <SeloDoResultado t={t} />
                </td>
                <td className="small" data-rotulo="Tempo">
                  {t.ms ?? 0} ms
                </td>
                <td className="small text-muted" data-rotulo="Quem">
                  {t.quem ?? ''}
                </td>
                <td className="text-end">
                  <Link
                    className="btn btn-sm btn-outline-secondary"
                    to={`/admin/email/historico/${t.id}`}
                    aria-label={`Ver o teste ${t.id}`}
                  >
                    ver
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small text-muted">{M.historicoExpurgo}</p>
    </>
  );
}

export function DetalheDoTeste() {
  const { id } = useParams();
  useTituloDaTela(`Teste #${id ?? ''}`);
  const detalhe = useQuery({
    queryKey: [...CHAVE_TESTES, 'detalhe', id],
    queryFn: () => api.get(`/admin/email/testes/${id}`, Administracao.DetalheTeste),
    // Um teste em andamento (o da fila) muda: a tela pergunta de novo.
    refetchInterval: (q) => (q.state.data?.resultado === 'running' ? 5000 : false),
  });
  if (detalhe.isPending) return <Carregando />;
  if (detalhe.isError) {
    if (detalhe.error instanceof ErroDaApi && detalhe.error.status === 404) {
      return <VoltarComAviso tipo="erro" texto={detalhe.error.message} para="/admin/email/historico" />;
    }
    return <FalhaAoCarregar erro={detalhe.error} />;
  }
  const t = detalhe.data;
  const ok = t.resultado === 'ok';
  const etapas = Object.entries(t.etapas);
  return (
    <>
      <div className="card mb-3" data-teste="detalhe-teste">
        <div className="card-header d-flex flex-wrap align-items-center gap-2">
          <h2 className="h6 mb-0 fw-normal">Teste #{t.id}</h2>
          {ok ? (
            <span className="badge text-bg-success">aceito pelo servidor</span>
          ) : t.resultado === 'running' ? (
            <span className="badge text-bg-secondary">em andamento</span>
          ) : (
            <span className="badge text-bg-danger">falhou</span>
          )}
          <Link className="btn btn-sm btn-outline-secondary ms-auto" to="/admin/email/historico">
            todos os testes
          </Link>
        </div>
        <div className="card-body">
          <dl className="row mb-0 small">
            <dt className="col-sm-3">Quando</dt>
            <dd className="col-sm-9">
              {quandoCompleto(t.quando)} · {t.ms ?? 0} ms
            </dd>
            <dt className="col-sm-3">Para</dt>
            <dd className="col-sm-9 text-break">{t.para}</dd>
            <dt className="col-sm-3">Caminho</dt>
            <dd className="col-sm-9">{Administracao.CAMINHOS_TESTE[t.caminho] ?? t.caminho}</dd>
            <dt className="col-sm-3">Solicitado por</dt>
            <dd className="col-sm-9">
              {t.quem ?? '—'} <span className="text-muted">{t.ipMascarado}</span>
            </dd>
          </dl>
          {t.caminho === 'queue' && t.fila && (
            <>
              <hr />
              <p className="mb-1">
                <strong>Estado na fila:</strong> {t.fila.status}
                {t.fila.status === 'pending' && (
                  <span className="text-muted">
                    {' '}
                    — ainda não processada. Se continuar assim, a rotina da fila não está agendada no
                    servidor.
                  </span>
                )}
              </p>
            </>
          )}
          {!ok && t.resultado !== 'running' && (
            <>
              <hr />
              <div className="alert alert-danger mb-2" role="alert">
                <div className="fw-semibold">{t.codigo}</div>
                <div>{t.mensagemErro}</div>
              </div>
              {t.dica && (
                <div className="alert alert-info mb-0">
                  <i className="bi bi-lightbulb me-1" aria-hidden="true" />
                  {t.dica}
                </div>
              )}
            </>
          )}
          {ok && (
            <>
              <hr />
              <div className="alert alert-success mb-0">
                O servidor de saída aceitou a mensagem. Confira agora a caixa de <strong>{t.para}</strong> —
                inclusive a pasta de spam.
              </div>
            </>
          )}
        </div>
      </div>
      {etapas.length > 0 && (
        <div className="card mb-3">
          <div className="card-header">
            <h3 className="h6 mb-0 fw-normal">Tempo de cada etapa</h3>
          </div>
          <div className="card-body">
            {etapas.map(([nome, ms]) => (
              <div className="d-flex align-items-center gap-2 mb-1" key={nome}>
                <div className="small etapa-nome">{nome}</div>
                <div
                  className="progress flex-grow-1 etapa-barra"
                  role="progressbar"
                  aria-label={nome}
                  aria-valuenow={ms}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="progress-bar" style={{ width: `${Math.min(100, ms)}%` }} />
                </div>
                <div className="small text-muted etapa-ms">{ms} ms</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {t.transcricao && (
        <div className="card">
          <div className="card-header">
            <h3 className="h6 mb-0 fw-normal">Conversa com o servidor</h3>
          </div>
          <div className="card-body">
            <pre className="small mb-0 transcricao">{t.transcricao}</pre>
            <div className="form-text mt-2">
              C: o que o sistema enviou · S: o que o servidor respondeu. Usuário e senha aparecem mascarados.
            </div>
          </div>
        </div>
      )}
    </>
  );
}
