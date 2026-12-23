/**
 * Páginas públicas da Manutenção (sem login) — M/pages/qr_scan.php,
 * anonymous_os.php e track_os.php (MA78–MA84): o QR colado na parede do
 * local (limpeza na hora ou chamado de manutenção com foto), a consulta da
 * OS pelo link anônimo e o rastreamento.
 *
 * Nada aqui chama /auth/me nem usa o contexto sem rastro (não é o canal de
 * denúncias): a API pública tem limite por IP e por local, teto de upload e
 * a mesma resposta para token inválido, inexistente ou de local inativo. O
 * nome "Manutenção Hospitalar" é o APP_NAME fixo das três páginas do PHP.
 *
 * Divergências: o rastreamento não mostra o nome de quem mexeu na OS (DM3,
 * XM6 — padrão a confirmar pelo dono); o token anônimo nunca volta a quem
 * pediu a limpeza (MA80); nada vem de CDN (XM5).
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi } from '../../api';
import { Carregando } from '../../componentes/Estados';
import { classeDoCorpo } from '../../marca';
import { formatarData } from '../manutencao/comum';

const R = Manutencao;
const M = R.MENSAGENS_MANUTENCAO;
const APP_NAME = 'Manutenção Hospitalar';

function usePaginaPublica(titulo: string): void {
  useEffect(() => {
    classeDoCorpo('man-publico');
  }, []);
  useEffect(() => {
    document.title = titulo;
  }, [titulo]);
}

function mensagemDe(erro: unknown, reserva: string): string {
  return erro instanceof ErroDaApi ? erro.message : reserva;
}

// ---------------------------------------------------------------------------
// QR do local (MA78–MA81)

export function LocalPublico() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const visao = params.get('v') === 'manutencao' ? 'manutencao' : 'escolha';
  usePaginaPublica(`Solicitação · ${APP_NAME}`);
  const local = useQuery({
    queryKey: ['publico', 'manutencao', 'local', token],
    queryFn: () =>
      api.get(`/publico/manutencao/locais?${new URLSearchParams({ token }).toString()}`, R.LocalPublico),
    retry: false,
    refetchOnWindowFocus: false,
    // web2-03: a rede voltou, a página tenta de novo sozinha.
    refetchOnReconnect: true,
  });
  // Também quando o navegador avisa que voltou a rede (com o service worker a
  // página abre do cache e o TanStack pode não perceber a volta).
  const { isError: falhou, refetch } = local;
  useEffect(() => {
    if (!falhou) return;
    const voltou = () => void refetch();
    window.addEventListener('online', voltou);
    return () => window.removeEventListener('online', voltou);
  }, [falhou, refetch]);
  const [feito, setFeito] = useState<string | null>(null);
  // web1-07: o botão tocado some quando o "Registrado!" aparece; o foco vai
  // para o título do resultado (senão cairia no corpo da página e o leitor de
  // tela não diria nada), e uma região viva que já está na página desde o
  // começo anuncia o texto (a que nasce junto com o conteúdo não é lida).
  const tituloFeito = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (feito) tituloFeito.current?.focus();
  }, [feito]);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const pedindo = useRef(false);
  // Outra visão (voltar, "Nova solicitação"): a tela recomeça.
  useEffect(() => {
    setFeito(null);
    setErro(null);
  }, [token, visao]);

  const urlDoLocal = (v?: 'manutencao') =>
    `/publico/manutencao/local?${new URLSearchParams(v ? { token, v } : { token }).toString()}`;

  async function pedirLimpeza() {
    // Duplo toque em "Limpeza": o segundo pedido nem sai (§3.2).
    if (pedindo.current) return;
    pedindo.current = true;
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.post('/publico/manutencao/locais/limpeza', R.PedidoPublicoResposta, { token });
      setFeito(r.mensagem);
    } catch (e) {
      setErro(mensagemDe(e, M.falhaLimpeza));
    } finally {
      pedindo.current = false;
      setEnviando(false);
    }
  }

  async function abrirChamado(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pedindo.current) return;
    const dados = new FormData(e.currentTarget);
    dados.set('token', token);
    const foto = dados.get(R.CAMPO_FOTO_OS);
    if (foto instanceof File && foto.size === 0) dados.delete(R.CAMPO_FOTO_OS);
    pedindo.current = true;
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.formulario(
        'POST',
        '/publico/manutencao/locais/chamado',
        R.PedidoPublicoResposta,
        dados,
      );
      setFeito(r.mensagem);
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO) return;
      setErro(mensagemDe(falha, M.falhaChamado));
    } finally {
      pedindo.current = false;
      setEnviando(false);
    }
  }

  let conteudo: ReactNode;
  if (local.isPending) {
    conteudo = <Carregando />;
  } else if (local.isError && local.error instanceof ErroDaApi && local.error.status === 404) {
    // Token vazio, inválido, inexistente ou de local desativado: a resposta do PHP.
    conteudo = (
      <div className="card shadow-sm border-0">
        <div className="card-body text-center py-5">
          <i className="bi bi-qr-code-scan text-danger man-icone-grande" aria-hidden="true" />
          <h1 className="h5 mt-3 mb-2">QR Code inválido</h1>
          <p className="text-muted">{mensagemDe(local.error, M.qrLocalNaoEncontrado)}</p>
        </div>
      </div>
    );
  } else if (local.isError) {
    // web2-03: sem rede, servidor fora (5xx) ou limite (429) não querem dizer
    // que a etiqueta está estragada: título neutro e "Tentar de novo".
    conteudo = (
      <div className="card shadow-sm border-0">
        <div className="card-body text-center py-5" role="alert">
          <i className="bi bi-wifi-off text-warning man-icone-grande" aria-hidden="true" />
          <h1 className="h5 mt-3 mb-2">{M.qrNaoFoiPossivelCarregar}</h1>
          <p className="text-muted">{mensagemDe(local.error, M.qrNaoFoiPossivelCarregar)}</p>
          <button
            type="button"
            className="btn btn-primary"
            aria-disabled={local.isFetching}
            onClick={() => {
              if (!local.isFetching) void local.refetch();
            }}
          >
            <i className="bi bi-arrow-clockwise me-1" aria-hidden="true" /> {M.tentarDeNovo}
          </button>
        </div>
      </div>
    );
  } else if (feito) {
    conteudo = (
      <div className="card shadow-sm border-0">
        <div className="card-body text-center py-5">
          <i className="bi bi-check-circle text-success man-icone-grande" aria-hidden="true" />
          <h1 className="h5 mt-3 mb-2" ref={tituloFeito} tabIndex={-1}>
            Registrado!
          </h1>
          <p className="text-muted">{feito}</p>
          <Link
            to={urlDoLocal()}
            className="btn btn-outline-primary btn-sm mt-2"
            onClick={() => {
              // Do chamado, o endereço muda; da limpeza, é o mesmo: a tela recomeça aqui.
              setFeito(null);
              setErro(null);
            }}
          >
            <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Nova solicitação
          </Link>
        </div>
      </div>
    );
  } else if (visao === 'manutencao') {
    const l = local.data;
    conteudo = (
      <div className="card shadow-sm border-0">
        <div className="card-header bg-white">
          <div className="d-flex align-items-center gap-2">
            <Link to={urlDoLocal()} className="btn btn-outline-secondary btn-sm" aria-label="Voltar">
              <i className="bi bi-arrow-left" aria-hidden="true" />
            </Link>
            <div>
              <h1 className="h5 mb-0 fw-semibold">Abrir chamado de manutenção</h1>
              <small className="text-muted">
                {l.nome} {l.setor ? `— ${l.setor}` : ''}
              </small>
            </div>
          </div>
        </div>
        <div className="card-body">
          {erro && (
            <div className="alert alert-danger" role="alert">
              {erro}
            </div>
          )}
          <form onSubmit={(e) => void abrirChamado(e)} encType="multipart/form-data">
            <div className="mb-3">
              <label className="form-label required" htmlFor="chamado-titulo">
                O que está acontecendo?
              </label>
              <input
                id="chamado-titulo"
                type="text"
                className="form-control"
                name="titulo"
                required
                placeholder="Ex: Ar condicionado não funciona"
              />
            </div>
            <div className="mb-3">
              <label className="form-label" htmlFor="chamado-descricao">
                Detalhes (opcional)
              </label>
              <textarea
                id="chamado-descricao"
                className="form-control"
                name="descricao"
                rows={3}
                placeholder="Descreva o problema com mais detalhes..."
              />
            </div>
            <div className="mb-3">
              <label className="form-label" htmlFor="chamado-foto">
                Foto (opcional)
              </label>
              <input
                id="chamado-foto"
                type="file"
                className="form-control"
                name={R.CAMPO_FOTO_OS}
                accept=".jpg,.jpeg,.png,.webp"
              />
            </div>
            <button type="submit" className="btn btn-primary w-100" disabled={enviando}>
              <i className="bi bi-send me-1" aria-hidden="true" /> Enviar chamado
            </button>
          </form>
        </div>
      </div>
    );
  } else {
    const l = local.data;
    conteudo = (
      <>
        <div className="text-center mb-4">
          <div className="login-icon mb-3" aria-hidden="true">
            <i className="bi bi-qr-code-scan" />
          </div>
          <h1 className="h4 fw-bold">{l.nome}</h1>
          {l.setor && (
            <p className="text-muted mb-0">
              {l.setor} — {l.unidade ?? ''}
            </p>
          )}
        </div>
        {erro && (
          <div className="alert alert-danger" role="alert">
            {erro}
          </div>
        )}
        <div className="row g-3">
          <div className="col-6">
            <button
              type="button"
              className="card border-0 shadow-sm w-100 text-center p-4 btn man-cartao-limpeza"
              disabled={enviando}
              onClick={() => void pedirLimpeza()}
            >
              <i className="bi bi-droplet-half text-success man-icone-medio" aria-hidden="true" />
              <span className="h5 d-block mt-3 mb-1 text-success fw-bold">Limpeza</span>
              <small className="text-muted">Solicitar limpeza deste local</small>
            </button>
          </div>
          <div className="col-6">
            <Link
              to={urlDoLocal('manutencao')}
              className="card border-0 shadow-sm w-100 text-center p-4 text-decoration-none man-cartao-manutencao"
            >
              <i className="bi bi-tools text-primary man-icone-medio" aria-hidden="true" />
              <span className="h5 d-block mt-3 mb-1 text-primary fw-bold">Manutenção</span>
              <small className="text-muted">Reportar problema neste local</small>
            </Link>
          </div>
        </div>
        <p className="text-center text-muted small mt-4">{APP_NAME}</p>
      </>
    );
  }

  return (
    <main className="container py-4">
      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true" id="man-anuncio">
        {feito ? `Registrado! ${feito}` : ''}
      </div>
      <div className="row justify-content-center">
        <div className="col-md-7 col-lg-6">{conteudo}</div>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Consulta anônima (MA82) e rastreamento (MA83)

function CartaoPublico({ rodape, children }: { rodape: string; children: ReactNode }) {
  return (
    <main className="container py-5">
      <div className="row justify-content-center">
        <div className="col-md-8 col-lg-7">
          <div className="card shadow-sm border-0">
            <div className="card-body p-4">{children}</div>
            <div className="card-footer bg-transparent text-center py-3">
              <small className="text-muted">
                {APP_NAME} · {rodape}
              </small>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

function ErroPublico({ mensagem }: { mensagem: string }) {
  return (
    <div className="alert alert-danger text-center mb-0" role="alert">
      <i className="bi bi-exclamation-octagon fs-2 d-block mb-2" aria-hidden="true" />
      {mensagem}
    </div>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="col-sm-6">
      <small className="text-muted d-block">{rotulo}</small>
      <strong className="man-quebra">{children}</strong>
    </div>
  );
}

function TextoLivre({ rotulo, texto, ultimo = false }: { rotulo: string; texto: string; ultimo?: boolean }) {
  return (
    <>
      <small className="text-muted d-block mb-1">{rotulo}</small>
      <p className={`${ultimo ? 'mb-0' : 'mb-2'} man-texto-livre`}>{texto}</p>
    </>
  );
}

export function OsAnonimaPublica() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const os = useQuery({
    queryKey: ['publico', 'manutencao', 'os', token],
    queryFn: () =>
      api.get(`/publico/manutencao/os?${new URLSearchParams({ token }).toString()}`, R.OsAnonima),
    retry: false,
    refetchOnWindowFocus: false,
  });
  usePaginaPublica(`OS ${os.data ? os.data.numero : 'Não encontrada'} · ${APP_NAME}`);
  return (
    <CartaoPublico rodape="Consulta pública">
      {os.isPending && <Carregando />}
      {os.isError && <ErroPublico mensagem={mensagemDe(os.error, M.falhaBuscarOs)} />}
      {os.data && (
        <>
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <div>
              <h1 className="h4 mb-0">
                <i className="bi bi-clipboard-check me-2" aria-hidden="true" />
                OS {os.data.numero}
              </h1>
              <small className="text-muted">{os.data.unidade ?? ''}</small>
            </div>
            <span className={`badge badge-${os.data.status} fs-6`}>
              {R.rotuloOuCru(R.ROTULOS_STATUS_OS_LISTA, os.data.status)}
            </span>
          </div>
          <div className="row g-3 mb-3">
            <Campo rotulo="Título">{os.data.titulo}</Campo>
            <Campo rotulo="Tipo">{R.rotuloOuCru(R.ROTULOS_TIPO_OS, os.data.tipo)}</Campo>
            <Campo rotulo="Equipamento">{os.data.equipamento ?? '—'}</Campo>
            <Campo rotulo="Criada em">{formatarData(os.data.criadaEm, true)}</Campo>
            <Campo rotulo="Data Prevista">{formatarData(os.data.dataPrevista)}</Campo>
          </div>
          {os.data.descricao && (
            <>
              <hr className="my-3" />
              <TextoLivre rotulo="Descrição" texto={os.data.descricao} />
            </>
          )}
          {os.data.observacao && <TextoLivre rotulo="Observação" texto={os.data.observacao} />}
          {os.data.solucao && <TextoLivre rotulo="Solução" texto={os.data.solucao} ultimo />}
        </>
      )}
    </CartaoPublico>
  );
}

export function RastreamentoPublico() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const os = useQuery({
    queryKey: ['publico', 'manutencao', 'rastreamento', token],
    queryFn: () =>
      api.get(`/publico/manutencao/rastreamento?${new URLSearchParams({ token }).toString()}`, R.OsRastreada),
    retry: false,
    refetchOnWindowFocus: false,
  });
  usePaginaPublica(`Rastrear OS ${os.data ? os.data.numero : ''} · ${APP_NAME}`);
  const o = os.data;
  return (
    <CartaoPublico rodape="Rastreamento público">
      {os.isPending && <Carregando />}
      {os.isError && <ErroPublico mensagem={mensagemDe(os.error, M.falhaBuscarOs)} />}
      {o && (
        <>
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <div>
              <h1 className="h4 mb-0">
                <i className="bi bi-geo-alt me-2" aria-hidden="true" />
                OS {o.numero}
              </h1>
              <small className="text-muted">{o.unidade ?? ''}</small>
            </div>
            <span className={`badge badge-${o.status} fs-6`}>
              {R.rotuloOuCru(R.ROTULOS_STATUS_OS_LISTA, o.status)}
            </span>
          </div>
          <div className="row g-3 mb-3">
            <Campo rotulo="Título">{o.titulo}</Campo>
            <Campo rotulo="Tipo">{R.rotuloOuCru(R.ROTULOS_TIPO_OS, o.tipo)}</Campo>
            <Campo rotulo="Equipamento">{o.equipamento ?? '—'}</Campo>
            <Campo rotulo="Setor">{o.setor ?? '—'}</Campo>
            <Campo rotulo="Criada em">{formatarData(o.criadaEm, true)}</Campo>
            <Campo rotulo="Última atualização">{formatarData(o.atualizadaEm, true)}</Campo>
          </div>
          {o.descricao && (
            <>
              <hr className="my-3" />
              <TextoLivre rotulo="Descrição" texto={o.descricao} />
            </>
          )}
          {o.solucao && <TextoLivre rotulo="Solução" texto={o.solucao} ultimo />}
          {o.historico.length > 0 && (
            <>
              <hr className="my-3" />
              <h2 className="h6 fw-semibold mb-3">
                <i className="bi bi-clock-history me-1" aria-hidden="true" /> Histórico
              </h2>
              <ol className="list-unstyled man-rastreio mb-0">
                {o.historico.map((h, i) => (
                  <li key={i} className="mb-3 position-relative">
                    <span className="man-rastreio-ponto" aria-hidden="true" />
                    <div className="ms-2">
                      <strong className="small">{h.acao}</strong>
                      {h.detalhes && <span className="text-muted small"> — {h.detalhes}</span>}
                      <div className="text-muted small">{formatarData(h.em, true)}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
    </CartaoPublico>
  );
}
