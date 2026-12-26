/**
 * Páginas públicas do recrutamento, sem login (RH11; docs/porte-rh-parte-c.md
 * RHC60–RHC65, RHC70, XR216, XR217, XR226): as vagas abertas
 * (V/public_recruitment/index.php), a candidatura (apply.php), o
 * acompanhamento e a exclusão (track.php) e a política de privacidade
 * (V/privacy/index.php).
 *
 * Fora do shell e sem nada de fora (o PHP carregava Bootstrap do CDN). A
 * marca é o nome da instituição (o PHP fixava "RH Hospital"). O código de
 * acompanhamento aparece inteiro uma vez, no recibo (XR216), e nunca vai na
 * URL: a consulta e a exclusão vão por POST com o código no corpo. O
 * carimbo do formulário é a hora do servidor (o cabeçalho Date da resposta
 * da vaga), como o form_ts do PHP, e não o relógio de quem preenche.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import type { z } from 'zod';
import { api, ENVIO_CANCELADO, ErroDaApi, PREFIXO_API } from '../../../api';
import { classeDoCorpo } from '../../../marca';
import { BarraDeEnvioC, dataCurta, useEnvioComProgresso } from '../../rh/parteC';

const MR = RH.MENSAGENS_RH_PARTE_C;
const TETO_CURRICULO = 5 * 1024 * 1024;

function mensagemDe(erro: unknown, reserva: string): string {
  return erro instanceof ErroDaApi ? erro.message : reserva;
}

function usePaginaPublica(titulo: string): void {
  useEffect(() => {
    classeDoCorpo('portal-body', ['rh-publico']);
  }, []);
  useEffect(() => {
    document.title = titulo;
  }, [titulo]);
}

/**
 * A navbar azul do PHP com a marca da instituição. Revisão 1 (web1-02): o
 * texto e o botão da faixa usam a cor "sobre a primária" do tema (no escuro a
 * primária clareia e o branco fixo do navbar-dark/btn-outline-light caía
 * abaixo de 4,5:1); o conteúdo segue a camada de contraste (rh-parte-c.css).
 */
function Moldura({
  instituicao,
  acompanhar = false,
  children,
}: {
  instituicao: string;
  acompanhar?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <nav className="navbar bg-primary rh-faixa-publica" aria-label="Trabalhe conosco">
        <div className="container">
          <Link className="navbar-brand fw-bold text-wrap text-break" to="/publico/rh/vagas">
            <i className="bi bi-hospital me-1" aria-hidden="true" /> {instituicao ? `${instituicao} — ` : ''}
            Trabalhe Conosco
          </Link>
          {acompanhar && (
            <Link to="/publico/rh/vagas/acompanhar" className="btn btn-sm rh-botao-da-faixa">
              <i className="bi bi-search me-1" aria-hidden="true" /> Acompanhar Candidatura
            </Link>
          )}
        </div>
      </nav>
      <main className="container py-4" id="conteudo">
        {children}
      </main>
    </>
  );
}

function Carregando() {
  return (
    <div className="text-center text-muted py-5" role="status">
      <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
      Carregando…
    </div>
  );
}

function Falha({ texto, tentar }: { texto: string; tentar?: () => void }) {
  return (
    <div className="alert alert-danger" role="alert">
      {texto}{' '}
      {tentar && (
        <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={tentar}>
          Tentar de novo
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vagas

export function VagasPublicas() {
  const consulta = useQuery({
    queryKey: ['publico', 'rh', 'vagas'],
    queryFn: () => api.get('/publico/rh/vagas', RH.VagasPublicas),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const instituicao = consulta.data?.instituicao ?? '';
  usePaginaPublica(`Vagas Disponíveis${instituicao ? ` - ${instituicao}` : ''}`);
  return (
    <Moldura instituicao={instituicao} acompanhar>
      <h1 className="h2 fw-bold mb-4">Vagas Disponíveis</h1>
      {consulta.isPending ? (
        <Carregando />
      ) : consulta.isError ? (
        <Falha
          texto={mensagemDe(consulta.error, 'Não foi possível carregar as vagas.')}
          tentar={() => void consulta.refetch()}
        />
      ) : consulta.data.itens.length === 0 ? (
        <div className="card border-0 shadow-sm">
          <div className="card-body text-center py-5 text-muted">
            <i className="bi bi-inbox fs-1 d-block mb-2" aria-hidden="true" />
            Nenhuma vaga disponível no momento.
          </div>
        </div>
      ) : (
        <div className="row g-3">
          {consulta.data.itens.map((v) => (
            <div className="col-md-6" key={v.id}>
              <article className="card border-0 shadow-sm h-100" aria-labelledby={`vp-${v.id}`}>
                <div className="card-body">
                  <h2 className="h5 fw-bold" id={`vp-${v.id}`}>
                    {v.titulo}
                  </h2>
                  <p className="text-muted small mb-2">
                    <i className="bi bi-building me-1" aria-hidden="true" />
                    {v.departamento ?? 'Geral'}
                  </p>
                  {v.descricao && <p className="small texto-livre">{v.descricao}</p>}
                  {v.requisitos && (
                    <p className="small">
                      <strong>Requisitos:</strong>
                      <br />
                      <span className="texto-livre">{v.requisitos}</span>
                    </p>
                  )}
                </div>
                <div className="card-footer bg-transparent">
                  <Link to={`/publico/rh/vagas/${v.id}`} className="btn btn-primary w-100">
                    <i className="bi bi-send me-1" aria-hidden="true" /> Candidatar-se
                  </Link>
                </div>
              </article>
            </div>
          ))}
        </div>
      )}
    </Moldura>
  );
}

// ---------------------------------------------------------------------------
// Candidatura

/** GET público que devolve também a hora do servidor (cabeçalho Date), para o carimbo do formulário. */
async function obterComHora<T>(caminho: string, esquema: z.ZodType<T>): Promise<{ dados: T; hora: number }> {
  let r: Response;
  try {
    r = await fetch(`${PREFIXO_API}${caminho}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
  } catch {
    throw new ErroDaApi(0, 'rede', 'Sem conexão com o servidor. Verifique a rede e tente novamente.');
  }
  const corpo: unknown = await r.json().catch(() => null);
  if (!r.ok) {
    const m = (corpo as { mensagem?: unknown } | null)?.mensagem;
    throw new ErroDaApi(
      r.status,
      'erro',
      typeof m === 'string' ? m : 'Não foi possível concluir. Tente novamente.',
    );
  }
  const data = Date.parse(r.headers.get('date') ?? '');
  return {
    dados: esquema.parse(corpo),
    hora: Number.isFinite(data) ? Math.floor(data / 1000) : Math.floor(Date.now() / 1000),
  };
}

export function CandidaturaPublica() {
  const id = Number(useParams().id ?? 0);
  const consulta = useQuery({
    queryKey: ['publico', 'rh', 'vaga', id],
    queryFn: () => obterComHora(`/publico/rh/vagas/${id}`, RH.VagaPublicaResposta),
    enabled: id > 0,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
  const instituicao = consulta.data?.dados.instituicao ?? '';
  const vaga = consulta.data?.dados.vaga;
  usePaginaPublica(vaga ? `Candidatar-se — ${vaga.titulo}` : 'Candidatar-se');
  return (
    <Moldura instituicao={instituicao}>
      <div className="row justify-content-center">
        <div className="col-md-8">
          {consulta.isPending && id > 0 ? (
            <Carregando />
          ) : !vaga ? (
            <>
              <div className="alert alert-danger" role="alert">
                {consulta.error instanceof ErroDaApi && consulta.error.status !== 0
                  ? consulta.error.message
                  : id > 0
                    ? mensagemDe(consulta.error, MR.vagaEncerrada)
                    : MR.vagaEncerrada}
              </div>
              <VoltarAsVagas texto="Ver outras vagas" />
            </>
          ) : (
            <>
              <div className="card border-0 shadow-sm mb-3">
                <div className="card-body">
                  <h1 className="h4 fw-bold">{vaga.titulo}</h1>
                  <p className="text-muted">
                    <i className="bi bi-building me-1" aria-hidden="true" />
                    {vaga.departamento ?? 'Geral'}
                  </p>
                  {vaga.descricao && <p className="texto-livre">{vaga.descricao}</p>}
                </div>
              </div>
              <FormularioDeInscricao vagaId={vaga.id} carimbo={consulta.data!.hora} />
              <VoltarAsVagas texto="Ver outras vagas" />
            </>
          )}
        </div>
      </div>
    </Moldura>
  );
}

function VoltarAsVagas({ texto }: { texto: string }) {
  return (
    <div className="text-center mt-3">
      <Link to="/publico/rh/vagas" className="text-decoration-none">
        <i className="bi bi-arrow-left me-1" aria-hidden="true" /> {texto}
      </Link>
    </div>
  );
}

function FormularioDeInscricao({ vagaId, carimbo }: { vagaId: number; carimbo: number }) {
  const curriculo = useRef<HTMLInputElement>(null);
  const [v, setV] = useState({
    nome: '',
    email: '',
    telefone: '',
    cpf: '',
    area: '',
    experiencia: '',
    aceite: false,
  });
  const [isca, setIsca] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [recibo, setRecibo] = useState<{ mensagem: string; token?: string; aviso?: string } | null>(null);
  const [copiado, setCopiado] = useState(false);
  // web2-05: o currículo vai com a barra de progresso e o "Cancelar envio".
  const envio = useEnvioComProgresso();
  const alerta = useRef<HTMLDivElement>(null);
  const texto = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((a) => ({ ...a, [k]: e.target.value }));
  useEffect(() => {
    if (erro || recibo) alerta.current?.focus();
  }, [erro, recibo]);

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    setErro(null);
    const arquivo = curriculo.current?.files?.[0];
    if (arquivo && arquivo.size > TETO_CURRICULO) {
      setErro('O currículo passa de 5MB. Escolha um arquivo menor.');
      return;
    }
    const dados = new FormData();
    dados.set('vagaId', String(vagaId));
    dados.set('nome', v.nome);
    dados.set('email', v.email);
    dados.set('telefone', v.telefone);
    dados.set('cpf', v.cpf);
    dados.set('area', v.area);
    dados.set('experiencia', v.experiencia);
    if (v.aceite) dados.set('aceite', '1');
    dados.set('site', isca);
    dados.set('carimbo', String(carimbo));
    if (arquivo) dados.set('curriculo', arquivo);
    setEnviando(true);
    try {
      const r = await envio.enviar('POST', '/publico/rh/candidaturas', RH.RespostaCandidatura, dados);
      if (envio.viva.current) setRecibo(r);
    } catch (falha) {
      if (!envio.viva.current) return;
      setErro(
        falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO
          ? RH.MENSAGENS_RH_PARTE_C.envioCancelado
          : mensagemDe(falha, 'Não foi possível enviar. Tente novamente.'),
      );
    } finally {
      if (envio.viva.current) setEnviando(false);
    }
  }

  async function copiar(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      setCopiado(true);
    } catch {
      (document.getElementById('cand-token') as HTMLTextAreaElement | null)?.select();
    }
  }

  if (recibo)
    return (
      <div ref={alerta} tabIndex={-1} className="card border-0 shadow-sm" role="status" aria-live="polite">
        <div className="card-body">
          <div className="alert alert-success mb-3">
            {recibo.token ? 'Inscrição realizada com sucesso!' : recibo.mensagem}
          </div>
          {recibo.token && (
            <>
              <label className="form-label fw-semibold" htmlFor="cand-token">
                Seu código de acompanhamento:
              </label>
              <div className="input-group mb-2">
                {/* web2-07: os 64 caracteres inteiros também no celular. */}
                <textarea
                  id="cand-token"
                  className="form-control rh-codigo-recibo"
                  readOnly
                  rows={2}
                  value={recibo.token}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  className="btn btn-outline-primary"
                  onClick={() => void copiar(recibo.token!)}
                >
                  <i className="bi bi-clipboard me-1" aria-hidden="true" /> {copiado ? 'Copiado.' : 'Copiar'}
                </button>
              </div>
              {recibo.aviso && <p className="small text-muted mb-3">{recibo.aviso}</p>}
              <Link to="/publico/rh/vagas/acompanhar" className="btn btn-outline-primary btn-sm">
                <i className="bi bi-search me-1" aria-hidden="true" /> Acompanhar Candidatura
              </Link>
            </>
          )}
        </div>
      </div>
    );

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-header bg-white fw-semibold">
        <i className="bi bi-person-plus me-1" aria-hidden="true" /> Formulário de Inscrição
      </div>
      <div className="card-body">
        {erro && (
          <div ref={alerta} tabIndex={-1} className="alert alert-danger" role="alert">
            {erro}
          </div>
        )}
        <form
          onSubmit={(e) => void enviar(e)}
          aria-label="Formulário de inscrição"
          encType="multipart/form-data"
        >
          {/* Isca: escondida de quem enxerga e do leitor de tela; robôs costumam preencher. */}
          <div className="rh-isca" aria-hidden="true">
            <label>
              Não preencha este campo
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                value={isca}
                onChange={(e) => setIsca(e.target.value)}
              />
            </label>
          </div>
          <div className="row g-3">
            <div className="col-md-6">
              <label className="form-label required" htmlFor="cand-nome">
                Nome Completo
              </label>
              <input
                id="cand-nome"
                type="text"
                className="form-control"
                required
                autoComplete="name"
                value={v.nome}
                onChange={texto('nome')}
              />
            </div>
            <div className="col-md-6">
              <label className="form-label required" htmlFor="cand-email">
                E-mail
              </label>
              <input
                id="cand-email"
                type="email"
                className="form-control"
                required
                autoComplete="email"
                value={v.email}
                onChange={texto('email')}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="cand-telefone">
                Telefone
              </label>
              <input
                id="cand-telefone"
                type="tel"
                inputMode="tel"
                className="form-control"
                autoComplete="tel"
                maxLength={20}
                value={v.telefone}
                onChange={texto('telefone')}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="cand-cpf">
                CPF
              </label>
              <input
                id="cand-cpf"
                type="text"
                inputMode="numeric"
                className="form-control"
                maxLength={14}
                value={v.cpf}
                onChange={texto('cpf')}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="cand-area">
                Área de Atuação
              </label>
              <input
                id="cand-area"
                type="text"
                className="form-control"
                placeholder="Ex: Enfermagem"
                maxLength={100}
                value={v.area}
                onChange={texto('area')}
              />
            </div>
            <div className="col-12">
              <label className="form-label" htmlFor="cand-experiencia">
                Experiência Profissional
              </label>
              <textarea
                id="cand-experiencia"
                className="form-control"
                rows={4}
                placeholder="Descreva sua experiência..."
                value={v.experiencia}
                onChange={texto('experiencia')}
              />
            </div>
            <div className="col-12">
              <label className="form-label" htmlFor="cand-curriculo">
                Currículo
              </label>
              <input
                id="cand-curriculo"
                ref={curriculo}
                type="file"
                className="form-control"
                accept=".pdf,.doc,.docx"
                aria-describedby="cand-curriculo-dica"
              />
              <small className="text-muted" id="cand-curriculo-dica">
                Formatos: PDF, DOC, DOCX. Máximo: 5MB.
              </small>
            </div>
            <div className="col-12">
              <div className="form-check border rounded p-3 bg-light ps-5">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="cand-aceite"
                  required
                  checked={v.aceite}
                  onChange={(e) => setV((a) => ({ ...a, aceite: e.target.checked }))}
                />
                <label className="form-check-label small" htmlFor="cand-aceite">
                  Li e concordo com a{' '}
                  <Link to="/publico/rh/privacidade" target="_blank">
                    Política de Privacidade
                  </Link>{' '}
                  e autorizo o tratamento dos meus dados pessoais para fins de processo seletivo, nos termos
                  da Lei Geral de Proteção de Dados (LGPD).
                </label>
              </div>
            </div>
            <div className="col-12">
              <button type="submit" className="btn btn-primary w-100" disabled={enviando}>
                <i className="bi bi-send me-1" aria-hidden="true" />{' '}
                {enviando ? 'Enviando…' : 'Enviar Candidatura'}
              </button>
              <BarraDeEnvioC progresso={envio.progresso} aoCancelar={envio.cancelar} />
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Acompanhar e excluir

function seloSituacao(s: string): string {
  return RH.seloSituacaoCandidato(s);
}

export function AcompanharCandidatura() {
  const marca = useQuery({
    queryKey: ['publico', 'rh', 'vagas'],
    queryFn: () => api.get('/publico/rh/vagas', RH.VagasPublicas),
    retry: false,
    refetchOnWindowFocus: false,
  });
  usePaginaPublica('Acompanhar Candidatura');
  const [token, setToken] = useState('');
  const [consultado, setConsultado] = useState<string | null>(null);
  const [c, setC] = useState<RH.CandidaturaAcompanhada | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // O código não fica na tela depois de sair (pagehide) nem volta pelo histórico.
  useEffect(() => {
    const limpar = () => {
      setToken('');
      setConsultado(null);
      setC(null);
    };
    window.addEventListener('pagehide', limpar);
    return () => window.removeEventListener('pagehide', limpar);
  }, []);

  async function consultar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    const t = token.trim();
    setErro(null);
    setAviso(null);
    setC(null);
    if (!t) return;
    setOcupado(true);
    try {
      const r = await api.post('/publico/rh/candidaturas/consulta', RH.RespostaAcompanhamento, { token: t });
      setC(r);
      setConsultado(t);
    } catch (falha) {
      setConsultado(null);
      setErro(
        falha instanceof ErroDaApi && falha.status === 404
          ? 'Candidatura não encontrada. Verifique o código.'
          : mensagemDe(falha, 'Não foi possível consultar. Tente novamente.'),
      );
    } finally {
      setOcupado(false);
    }
  }

  async function excluir() {
    if (!consultado || ocupado) return;
    if (!window.confirm('Tem certeza? Esta ação remove permanentemente sua candidatura e dados pessoais.'))
      return;
    setOcupado(true);
    try {
      const r = await api.post('/publico/rh/candidaturas/exclusao', RH.GravacaoParteC, { token: consultado });
      setC(null);
      setConsultado(null);
      setToken('');
      setAviso({ tipo: 'sucesso', texto: r.mensagem });
    } catch (falha) {
      setAviso({ tipo: 'erro', texto: mensagemDe(falha, 'Não foi possível concluir. Tente novamente.') });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Moldura instituicao={marca.data?.instituicao ?? ''}>
      <div className="row justify-content-center">
        <div className="col-md-6">
          <div className="card border-0 shadow-sm mb-3">
            <div className="card-header bg-white fw-semibold">
              <h1 className="h6 mb-0 fw-semibold">
                <i className="bi bi-search me-1" aria-hidden="true" /> Acompanhar Candidatura
              </h1>
            </div>
            <div className="card-body">
              <form onSubmit={(e) => void consultar(e)} role="search" aria-label="Acompanhar candidatura">
                <div className="input-group">
                  <label className="visually-hidden" htmlFor="acomp-token">
                    Código de acompanhamento
                  </label>
                  <input
                    id="acomp-token"
                    type="text"
                    className="form-control"
                    placeholder="Insira seu código de acompanhamento"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={200}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary" aria-label="Consultar" disabled={ocupado}>
                    <i className="bi bi-search" aria-hidden="true" />
                  </button>
                </div>
              </form>
            </div>
          </div>
          {erro && (
            <div className="alert alert-warning" role="alert">
              {erro}
            </div>
          )}
          {c && (
            <section className="card border-0 shadow-sm" aria-labelledby="acomp-nome">
              <div className="card-body">
                <h2 className="h5 fw-bold" id="acomp-nome">
                  {c.nome}
                </h2>
                <p className="text-muted mb-1">Vaga: {c.vaga ?? ''}</p>
                <p className="mb-3">
                  Status:{' '}
                  <span className={`badge ${seloSituacao(c.situacao)}`}>
                    {RH.rotuloSituacaoCandidato(c.situacao)}
                  </span>
                  {c.etapaAtual && (
                    <>
                      {' '}
                      — Etapa: <strong>{c.etapaAtual}</strong>
                    </>
                  )}
                </p>
                {c.progresso.length > 0 && (
                  <>
                    <h3 className="h6 fw-semibold">Progresso</h3>
                    <ol className="list-unstyled mb-0">
                      {c.progresso.map((p, i) => (
                        <li className="d-flex mb-2" key={i}>
                          <div className="me-3 rh-data-progresso">
                            <small className="text-muted">
                              {p.quando ? dataCurta(p.quando.slice(0, 10)) : ''}
                            </small>
                          </div>
                          <div className="border-start border-2 border-primary ps-3">
                            <strong>{p.etapa}</strong>{' '}
                            <span className="badge bg-light text-dark ms-1">
                              {p.situacao.charAt(0).toUpperCase() + p.situacao.slice(1)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </div>
              <div className="card-footer bg-light small">
                <details>
                  <summary className="text-danger">
                    <i className="bi bi-shield-lock me-1" aria-hidden="true" /> Direito ao esquecimento (LGPD)
                  </summary>
                  <p className="mt-2 mb-2">
                    Você pode solicitar a exclusão da sua candidatura e dos dados pessoais (incluindo
                    currículo) a qualquer momento. Esta ação é irreversível.
                  </p>
                  <button
                    type="button"
                    className="btn btn-outline-danger btn-sm"
                    disabled={ocupado}
                    onClick={() => void excluir()}
                  >
                    <i className="bi bi-trash me-1" aria-hidden="true" /> Excluir minha candidatura
                  </button>
                </details>
              </div>
            </section>
          )}
          {aviso && (
            <div
              className={`alert ${aviso.tipo === 'sucesso' ? 'alert-success' : 'alert-danger'} mt-3`}
              role="status"
            >
              {aviso.texto}
            </div>
          )}
          <div className="text-center mt-3">
            <Link to="/publico/rh/vagas" className="text-decoration-none">
              <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Ver vagas disponíveis
            </Link>{' '}
            &middot;{' '}
            <Link to="/publico/rh/privacidade" className="text-decoration-none">
              <i className="bi bi-shield-lock me-1" aria-hidden="true" /> Política de Privacidade
            </Link>
          </div>
        </div>
      </div>
    </Moldura>
  );
}

// ---------------------------------------------------------------------------
// Política de privacidade

export function PoliticaDePrivacidade() {
  const consulta = useQuery({
    queryKey: ['publico', 'rh', 'privacidade'],
    queryFn: () => api.get('/publico/rh/privacidade', RH.PoliticaDePrivacidade),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const p = consulta.data;
  usePaginaPublica(`Política de Privacidade${p?.instituicao ? ` — ${p.instituicao}` : ''}`);
  const contato = <strong>{p?.contato ?? p?.contatoReserva ?? ''}</strong>;
  return (
    <>
      <nav className="navbar navbar-dark bg-primary" aria-label="Instituição">
        <div className="container">
          <Link className="navbar-brand fw-bold text-wrap text-break" to="/publico/rh/vagas">
            <i className="bi bi-hospital me-1" aria-hidden="true" /> {p?.instituicao ?? ''}
          </Link>
        </div>
      </nav>
      <main className="container py-5" id="conteudo">
        <div className="row justify-content-center">
          <div className="col-lg-8">
            {consulta.isPending ? (
              <Carregando />
            ) : !p ? (
              <Falha
                texto={mensagemDe(consulta.error, 'Não foi possível carregar a política.')}
                tentar={() => void consulta.refetch()}
              />
            ) : (
              <article className="card border-0 shadow-sm" aria-labelledby="politica-titulo">
                <div className="card-body p-4 p-md-5">
                  <h1 className="h2 fw-bold mb-3" id="politica-titulo">
                    <i className="bi bi-shield-lock me-2 text-primary" aria-hidden="true" />
                    Política de Privacidade
                  </h1>
                  <p className="text-muted small">Última atualização: {dataCurta(p.atualizadaEm)}</p>

                  <h2 className="h5 mt-4">1. Quais dados coletamos</h2>
                  <p>
                    Ao se inscrever em um processo seletivo, coletamos: nome completo, CPF, e-mail, telefone,
                    endereço (opcional), área de atuação, experiência profissional e currículo. Em
                    colaboradores efetivos, coletamos também dados contratuais (cargo, departamento, admissão,
                    contrato), documentos profissionais e atestados médicos quando aplicável.
                  </p>

                  <h2 className="h5 mt-4">2. Finalidade do tratamento</h2>
                  <ul>
                    <li>Avaliação de candidaturas em processos seletivos.</li>
                    <li>Gestão de pessoas (admissão, folha, contratos).</li>
                    <li>
                      Cumprimento de obrigações legais e regulatórias (eSocial, Ministério do Trabalho,
                      conselhos profissionais).
                    </li>
                    <li>Notificações operacionais (vencimentos, treinamentos, agenda).</li>
                  </ul>

                  <h2 className="h5 mt-4">3. Base legal (LGPD art. 7º)</h2>
                  <p>
                    Para candidatos: <strong>consentimento</strong> (art. 7º, I) registrado no momento da
                    inscrição.
                    <br />
                    Para colaboradores: <strong>execução de contrato</strong> (art. 7º, V) e{' '}
                    <strong>cumprimento de obrigação legal</strong> (art. 7º, II).
                  </p>

                  <h2 className="h5 mt-4">4. Compartilhamento</h2>
                  <p>
                    Os dados não são compartilhados com terceiros, exceto para cumprimento de obrigações
                    legais (órgãos públicos) ou mediante seu consentimento explícito.
                  </p>

                  <h2 className="h5 mt-4">5. Tempo de retenção</h2>
                  <ul>
                    <li>
                      Currículos de candidatos: até 12 meses após o encerramento do processo seletivo
                      (incluindo banco de talentos).
                    </li>
                    <li>
                      Dados de colaboradores: pelo período da relação de trabalho, mais o prazo legal de
                      guarda de documentos trabalhistas.
                    </li>
                    <li>Logs de auditoria: 365 dias.</li>
                  </ul>

                  <h2 className="h5 mt-4">6. Seus direitos (LGPD art. 18)</h2>
                  <p>Você pode, a qualquer momento, solicitar:</p>
                  <ul>
                    <li>Confirmação e acesso aos dados que possuímos sobre você;</li>
                    <li>Correção de dados incompletos, inexatos ou desatualizados;</li>
                    <li>
                      <strong>Eliminação</strong> dos dados (direito ao esquecimento);
                    </li>
                    <li>Portabilidade dos dados;</li>
                    <li>Revogação do consentimento.</li>
                  </ul>
                  <p className="alert alert-info">
                    <strong>Candidatos:</strong> use o{' '}
                    <Link to="/publico/rh/vagas/acompanhar">acompanhamento da candidatura</Link> para
                    visualizar e excluir seus dados, ou escreva para {contato}.
                  </p>

                  <h2 className="h5 mt-4">7. Segurança</h2>
                  <p>
                    Adotamos medidas técnicas e administrativas para proteger seus dados: senhas com hash
                    bcrypt, transmissão criptografada (HTTPS), controle de acesso por perfil, registro de
                    auditoria de todas as ações, isolamento de documentos sensíveis (fora da pasta pública do
                    servidor) e revisão periódica.
                  </p>

                  <h2 className="h5 mt-4">8. Encarregado (DPO)</h2>
                  <p>Para questões sobre proteção de dados, entre em contato: {contato}.</p>
                  <hr className="my-4" />
                  <Link to="/publico/rh/vagas" className="btn btn-outline-primary">
                    <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
                  </Link>
                </div>
              </article>
            )}
          </div>
        </div>
      </main>
    </>
  );
}
