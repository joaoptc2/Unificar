/**
 * Solicitações entre colegas (modules/meu/pages/solicitacoes.php;
 * MS54–MS70): pedir a alguém, o detalhe com a resposta, as abas Recebidas e
 * Enviadas e o filtro das encerradas. Só quem é uma das pontas vê o pedido
 * (o servidor responde 404 para os outros, MS65). A outra ponta inativa
 * aparece com "(inativo)" (decisão de 23/12; XMS1). A lista vem de 200 em
 * 200 com "Ver mais" (revisão 1, carga1-05).
 */
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Meu } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import {
  ComQuebras,
  dataBr,
  dataHoraBr,
  diaMes,
  hojeEmSaoPaulo,
  M,
  SemPermissao,
  textoDoErro,
  useGravar,
  useMeu,
} from './comum';

type Aba = Meu.AbaSolicitacoes;

function url(aba: Aba, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams({ aba, ...extra });
  return `/meu/solicitacoes?${p.toString()}`;
}

export function Solicitacoes() {
  useTituloDaTela('Solicitações');
  const { pode } = useMeu();
  const [params] = useSearchParams();
  const aba: Aba = params.get('aba') === 'enviadas' ? 'enviadas' : 'recebidas';
  const todas = !Meu.vazioPhp(params.get('todas') ?? '');
  const ver = /^\d{1,10}$/.test(params.get('ver') ?? '') ? Number(params.get('ver')) : null;
  const nova = params.has('nova') && pode('solicitacoes.enviar');
  const {
    data: paginas,
    error,
    isPending,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['meu', 'solicitacoes', aba, todas],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api.get(
        `/meu/solicitacoes?aba=${aba}${todas ? '&todas=1' : ''}${pageParam > 1 ? `&pagina=${pageParam}` : ''}`,
        Meu.ListaSolicitacoesResposta,
      ),
    getNextPageParam: (ultima) => (ultima.temMais ? ultima.pagina + 1 : undefined),
    enabled: pode('solicitacoes.view'),
  });
  if (!pode('solicitacoes.view')) return <SemPermissao />;
  if (isPending) return <Carregando />;
  if (error) return <FalhaAoCarregar erro={error} />;
  const primeira = paginas.pages[0]!;
  const vistos = new Set<number>();
  const data = {
    pendentesRecebidas: primeira.pendentesRecebidas,
    // Um pedido que mudou de lugar entre duas páginas não aparece duas vezes.
    itens: paginas.pages.flatMap((p) => p.itens).filter((s) => !vistos.has(s.id) && vistos.add(s.id)),
  };
  const hoje = hojeEmSaoPaulo();
  const comTodas: Record<string, string> = todas ? { todas: '1' } : {};
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-inbox me-2" aria-hidden="true" />
          Solicitações
        </h1>
        {pode('solicitacoes.enviar') && (
          <Link className="btn btn-primary btn-sm" to={url(aba, { nova: '1' })}>
            <i className="bi bi-send me-1" aria-hidden="true" />
            Pedir algo a alguém
          </Link>
        )}
      </div>

      {nova && <NovaSolicitacao key={params.get('q') ?? ''} aba={aba} />}
      {ver !== null && <Detalhe key={ver} id={ver} />}

      <ul className="nav nav-tabs mb-3">
        <li className="nav-item">
          <Link
            className={`nav-link ${aba === 'recebidas' ? 'active' : ''}`}
            aria-current={aba === 'recebidas' ? 'page' : undefined}
            to={url('recebidas', comTodas)}
          >
            Recebidas
            {data.pendentesRecebidas > 0 && (
              <span
                className="badge text-bg-warning ms-1"
                aria-label={`${data.pendentesRecebidas} pendente(s)`}
              >
                {data.pendentesRecebidas}
              </span>
            )}
          </Link>
        </li>
        <li className="nav-item">
          <Link
            className={`nav-link ${aba === 'enviadas' ? 'active' : ''}`}
            aria-current={aba === 'enviadas' ? 'page' : undefined}
            to={url('enviadas', comTodas)}
          >
            Enviadas
          </Link>
        </li>
        <li className="nav-item ms-auto">
          <Link className="nav-link" to={url(aba, todas ? {} : { todas: '1' })}>
            {todas ? 'Só as abertas' : 'Mostrar encerradas'}
          </Link>
        </li>
      </ul>

      <section
        className="card"
        aria-label={aba === 'recebidas' ? 'Solicitações recebidas' : 'Solicitações enviadas'}
      >
        {data.itens.length === 0 ? (
          <div className="card-body text-center text-muted py-5">
            <i className="bi bi-inbox fs-2 d-block mb-2 opacity-50" aria-hidden="true" />
            {aba === 'recebidas' ? M.ninguemPediu : M.voceNaoPediu}
          </div>
        ) : (
          <ul className="list-group list-group-flush">
            {data.itens.map((s) => {
              const selo = Meu.SELOS_SOLICITACAO[s.situacao];
              const estado = Meu.estadoDoPrazo(s.prazo, hoje);
              return (
                <li key={s.id} className="list-group-item d-flex align-items-start gap-2">
                  <div className="flex-grow-1 min-w-0">
                    <Link
                      className="fw-semibold text-decoration-none text-break"
                      to={url(aba, { ...comTodas, ver: String(s.id) })}
                      data-solicitacao={s.id}
                    >
                      {s.prioridade === 'alta' && (
                        <i
                          className="bi bi-exclamation-triangle-fill text-danger me-1"
                          role="img"
                          aria-label="Prioridade alta"
                        />
                      )}
                      {s.titulo}
                    </Link>
                    <div className="small text-muted text-break">
                      {aba === 'recebidas' ? 'de' : 'para'} {s.contraparte} · {dataBr(s.criadaEm)}
                      {s.prazo && (
                        <>
                          {' · '}
                          <span
                            className={
                              estado === 'vencida'
                                ? 'text-danger fw-semibold'
                                : estado === 'hoje'
                                  ? 'text-warning'
                                  : ''
                            }
                          >
                            prazo {diaMes(s.prazo)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <span className={`badge ${selo.classe} flex-shrink-0`}>{selo.rotulo}</span>
                </li>
              );
            })}
          </ul>
        )}
        {hasNextPage && (
          <div className="card-footer text-center">
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              disabled={isFetchingNextPage}
              onClick={() => void fetchNextPage()}
            >
              {isFetchingNextPage ? 'Carregando…' : 'Ver mais'}
            </button>
          </div>
        )}
      </section>
    </>
  );
}

function NovaSolicitacao({ aba }: { aba: Aba }) {
  const navegar = useNavigate();
  const gravar = useGravar();
  const [params] = useSearchParams();
  const termoAtual = params.get('q') ?? '';
  const [termo, setTermo] = useState(termoAtual);
  const [para, setPara] = useState('');
  const [titulo, setTitulo] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [prazo, setPrazo] = useState('');
  const [prioridade, setPrioridade] = useState('normal');
  const [enviando, setEnviando] = useState(false);
  const pessoas = useQuery({
    queryKey: ['meu', 'pessoas', termoAtual],
    queryFn: () =>
      api.get(`/meu/pessoas?q=${encodeURIComponent(termoAtual.slice(0, 100))}`, Meu.PessoaResposta.array()),
  });

  function buscar(e: FormEvent) {
    e.preventDefault();
    const p = new URLSearchParams({ aba, nova: '1' });
    if (termo.trim() !== '') p.set('q', termo);
    void navegar(`/meu/solicitacoes?${p.toString()}`);
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    const r = await gravar(
      () =>
        api.post('/meu/solicitacoes', Meu.GravacaoMeuResposta, {
          destinatario_id: para,
          titulo,
          mensagem,
          prazo,
          prioridade,
        }),
      { rota: '/meu/solicitacoes' },
    );
    setEnviando(false);
    if (r) await navegar(url('enviadas'));
  }

  return (
    <section className="card mb-3" aria-labelledby="nova-solicitacao">
      <div className="card-header" id="nova-solicitacao">
        Nova solicitação
      </div>
      <div className="card-body">
        <form className="mb-3" role="search" onSubmit={buscar}>
          <div className="input-group input-group-sm meu-busca-pessoa">
            <input
              className="form-control"
              value={termo}
              maxLength={100}
              aria-label="Buscar pessoa por nome ou setor"
              placeholder="Buscar pessoa por nome ou setor"
              onChange={(e) => setTermo(e.target.value)}
            />
            <button className="btn btn-outline-secondary" aria-label="Buscar">
              <i className="bi bi-search" aria-hidden="true" />
            </button>
          </div>
        </form>
        <form onSubmit={(e) => void enviar(e)}>
          <div className="row g-3">
            <div className="col-12 col-md-5">
              <label className="form-label small fw-semibold" htmlFor="s_para">
                Para quem
              </label>
              <select
                className="form-select meu-lista-pessoas"
                id="s_para"
                required
                size={6}
                value={para}
                onChange={(e) => setPara(e.target.value)}
              >
                {(pessoas.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                    {p.setor ? ` — ${p.setor}` : ''}
                  </option>
                ))}
              </select>
              {pessoas.isPending && <Carregando texto="Buscando…" />}
              {pessoas.data && pessoas.data.length === 0 && (
                <div className="form-text small">Nenhuma pessoa encontrada com esse termo.</div>
              )}
              {pessoas.error && (
                <div className="form-text small text-danger">{textoDoErro(pessoas.error)}</div>
              )}
            </div>
            <div className="col-12 col-md-7">
              <div className="mb-2">
                <label className="form-label small fw-semibold" htmlFor="s_titulo">
                  O que você precisa
                </label>
                <input
                  className="form-control"
                  id="s_titulo"
                  maxLength={200}
                  required
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                />
              </div>
              <div className="mb-2">
                <label className="form-label small fw-semibold" htmlFor="s_msg">
                  Detalhe (opcional)
                </label>
                <textarea
                  className="form-control form-control-sm"
                  id="s_msg"
                  rows={3}
                  value={mensagem}
                  onChange={(e) => setMensagem(e.target.value)}
                />
              </div>
              <div className="row g-2">
                <div className="col-7">
                  <label className="form-label small fw-semibold" htmlFor="s_prazo">
                    Para quando
                  </label>
                  <input
                    type="date"
                    className="form-control form-control-sm"
                    id="s_prazo"
                    min="1000-01-01"
                    max="9999-12-31"
                    value={prazo}
                    onChange={(e) => setPrazo(e.target.value)}
                  />
                </div>
                <div className="col-5">
                  <label className="form-label small fw-semibold" htmlFor="s_prio">
                    Prioridade
                  </label>
                  <select
                    className="form-select form-select-sm"
                    id="s_prio"
                    value={prioridade}
                    onChange={(e) => setPrioridade(e.target.value)}
                  >
                    {Meu.PRIORIDADES.map((p) => (
                      <option key={p} value={p}>
                        {Meu.ROTULOS_PRIORIDADE[p]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-3">
            <button className="btn btn-primary btn-sm" disabled={enviando}>
              <i className="bi bi-send me-1" aria-hidden="true" />
              Enviar
            </button>
            <Link className="btn btn-link btn-sm" to={url(aba)}>
              Cancelar
            </Link>
          </div>
        </form>
      </div>
    </section>
  );
}

function Detalhe({ id }: { id: number }) {
  const { pode } = useMeu();
  const gravar = useGravar();
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const [resposta, setResposta] = useState('');
  const [enviando, setEnviando] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  const cartao = useRef<HTMLElement>(null);
  const {
    data: s,
    error,
    isPending,
  } = useQuery({
    queryKey: ['meu', 'solicitacao', id],
    queryFn: () => api.get(`/meu/solicitacoes/${id}`, Meu.SolicitacaoResposta),
    retry: false,
  });
  const carregado = s !== undefined;
  // O detalhe abre acima da lista: no celular ficava fora da tela. Leva a
  // pessoa até ele e põe o foco no título (revisão 1, web1-04). Rola o cartão,
  // que para abaixo do topo fixo (.meu-rolar-ate): rolar o título o deixava
  // atrás da barra (revisão 3).
  useEffect(() => {
    if (!carregado || !titulo.current) return;
    (cartao.current ?? titulo.current).scrollIntoView({ block: 'start' });
    titulo.current.focus({ preventScroll: true });
  }, [carregado]);

  function fechar() {
    const p = new URLSearchParams(params);
    p.delete('ver');
    void Promise.resolve(navegar(`/meu/solicitacoes?${p.toString()}`)).then(() => {
      // O foco volta ao pedido na lista (se ele estiver nela).
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-solicitacao="${id}"]`)?.focus());
    });
  }

  if (isPending) return <Carregando />;
  if (error) {
    return (
      <div className="alert alert-danger" role="alert">
        {error instanceof ErroDaApi && error.status === 404 ? M.solicitacaoNaoEncontrada : textoDoErro(error)}
      </div>
    );
  }
  const selo = Meu.SELOS_SOLICITACAO[s.situacao];
  const souDestinatario = s.papel === 'recebidas';
  const podeResponder =
    souDestinatario &&
    (s.situacao === 'pendente' || s.situacao === 'aceita') &&
    pode('solicitacoes.responder');
  const podeCancelar = !souDestinatario && s.situacao === 'pendente' && pode('solicitacoes.enviar');

  async function responder(situacao: Meu.RespostaSolicitacao) {
    if (enviando) return;
    setEnviando(true);
    const r = await gravar(() =>
      api.post(`/meu/solicitacoes/${id}/resposta`, Meu.GravacaoMeuResposta, { situacao, resposta }),
    );
    setEnviando(false);
    if (!r) return;
    setResposta('');
    // Os botões de resposta somem com a situação nova: o foco vai ao título do pedido
    // (não ao <body>), como ao abrir o detalhe (revisão 2, web2-09).
    requestAnimationFrame(() => titulo.current?.focus({ preventScroll: true }));
  }

  async function cancelar() {
    if (!window.confirm('Cancelar esta solicitação?')) return;
    await gravar(() => api.post(`/meu/solicitacoes/${id}/cancelar`, Meu.GravacaoMeuResposta));
  }

  return (
    <section className="card mb-3 meu-rolar-ate" aria-labelledby={`solicitacao-${id}`} ref={cartao}>
      <div className="card-header d-flex justify-content-between align-items-center gap-2">
        <h2 className="h6 fw-normal mb-0 text-break" id={`solicitacao-${id}`} ref={titulo} tabIndex={-1}>
          <i className="bi bi-file-text me-2" aria-hidden="true" />
          {s.titulo}
        </h2>
        <div className="d-flex align-items-center gap-2 flex-shrink-0">
          <span className={`badge ${selo.classe}`}>{selo.rotulo}</span>
          <button type="button" className="btn-close" aria-label="Fechar o pedido" onClick={fechar} />
        </div>
      </div>
      <div className="card-body">
        <p className="small text-muted mb-2 text-break">
          De <strong>{s.remetenteNome}</strong> para <strong>{s.destinatarioNome}</strong> ·{' '}
          {dataHoraBr(s.criadaEm)}
          {s.prazo && <> · para {dataBr(s.prazo)}</>}
          {s.formularioTitulo && <> · formulário &quot;{s.formularioTitulo}&quot;</>}
        </p>
        {s.mensagem && (
          <p className="text-break">
            <ComQuebras texto={s.mensagem} />
          </p>
        )}
        {s.respostasDoFormulario && s.respostasDoFormulario.length > 0 && (
          <dl className="row small mb-0">
            {s.respostasDoFormulario.map((r, i) => (
              <Fragment key={i}>
                <dt className="col-sm-4 text-muted fw-normal">{r.rotulo}</dt>
                <dd className="col-sm-8 text-break">
                  <ComQuebras texto={r.resposta ?? ''} />
                </dd>
              </Fragment>
            ))}
          </dl>
        )}
        {s.resposta && (
          <div className="alert alert-light border mt-3 mb-0">
            <div className="small text-muted mb-1">
              Resposta de {s.destinatarioNome} · {dataHoraBr(s.respondidaEm)}
            </div>
            <span className="text-break">
              <ComQuebras texto={s.resposta} />
            </span>
          </div>
        )}
      </div>
      {podeResponder ? (
        <div className="card-footer bg-transparent">
          <form onSubmit={(e) => e.preventDefault()}>
            <div className="mb-2">
              <label className="form-label small fw-semibold" htmlFor="s_resp">
                Resposta (opcional)
              </label>
              <textarea
                className="form-control form-control-sm"
                id="s_resp"
                rows={2}
                value={resposta}
                onChange={(e) => setResposta(e.target.value)}
              />
            </div>
            <div className="d-flex flex-wrap gap-2">
              {s.situacao === 'pendente' && (
                <>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    aria-disabled={enviando || undefined}
                    onClick={() => void responder('aceita')}
                  >
                    <i className="bi bi-check2 me-1" aria-hidden="true" />
                    Aceitar (vira tarefa minha)
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    aria-disabled={enviando || undefined}
                    onClick={() => void responder('recusada')}
                  >
                    <i className="bi bi-x me-1" aria-hidden="true" />
                    Recusar
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                aria-disabled={enviando || undefined}
                onClick={() => void responder('concluida')}
              >
                <i className="bi bi-check2-all me-1" aria-hidden="true" />
                Concluir
              </button>
            </div>
          </form>
        </div>
      ) : (
        podeCancelar && (
          <div className="card-footer bg-transparent">
            <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => void cancelar()}>
              <i className="bi bi-x-circle me-1" aria-hidden="true" />
              Cancelar solicitação
            </button>
          </div>
        )
      )}
    </section>
  );
}
