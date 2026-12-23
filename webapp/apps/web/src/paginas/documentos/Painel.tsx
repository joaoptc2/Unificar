/**
 * Dashboard e Conformidade — M/views/dashboard/index.php (DI86–DI95), a
 * entrada /documentos do módulo (DI4, XI29): os cartões dos documentos
 * controlados, dos indicadores e dos planos, os documentos vencidos e
 * vencendo, as notificações recentes do módulo e a seção "Conformidade"
 * (âncora #conformidade, o antigo relatório). O setor em foco do topo filtra
 * tudo.
 *
 * DP-30 / XI25: sem a permissão da tela de destino, o cartão (e o nome)
 * mostra o número sem link — no PHP, os de documentos levavam a um 403.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { useTituloDaTela } from '../../titulo';
import { FalhaNaLista, M, PaginaDeErroDoModulo, dataBr, dataHoraBr, useDocumentos } from './comum';
import { CHAVE_IND, CartaoNumero, corPorFaixa, num, useRotuloDoSetor } from './indicadoresComum';
import { useConferirFoco } from './SeletorDeSetor';

/** O percentual como o PHP o imprime: round($x, 1) ecoado (66.7, 100, 0) — a API já arredonda. */
function pctPainel(v: number): string {
  return String(v);
}

/**
 * /documentos (DI4, XI29): o Dashboard, como o index.php?m=documentos do PHP.
 * Sem dashboard.view o PHP dá 403; o app leva ao primeiro item do menu que a
 * pessoa alcança e que não seja a própria entrada (o "Dashboard" aponta para
 * /documentos; sem esse filtro a entrada redirecionaria para si mesma).
 */
export function EntradaDosDocumentos() {
  const { pode, modulo } = useDocumentos();
  const navegar = useNavigate();
  const comPainel = pode('dashboard.view');
  const destino = comPainel
    ? null
    : modulo?.menu.flatMap((s) => s.itens).find((i) => i.rota !== '/documentos')?.rota;
  useEffect(() => {
    if (destino) void navegar(destino, { replace: true });
  }, [destino, navegar]);
  if (comPainel) return <Painel />;
  if (!destino) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;
  return null;
}

export function Painel() {
  const { pode, me } = useDocumentos();
  useTituloDaTela('Dashboard');
  const rotuloSetor = useRotuloDoSetor();
  const consulta = useQuery({
    queryKey: [...CHAVE_IND, 'painel'],
    queryFn: () => api.get('/documentos/painel', Documentos.PainelResposta),
    enabled: pode('dashboard.view'),
  });
  // web1-02: o foco que o servidor aplicou manda no seletor do topo (trocado em outra aba).
  useConferirFoco(consulta.data?.setorEmFocoId);
  const { hash } = useLocation();
  const ancora = useRef<HTMLDivElement>(null);
  const rolou = useRef(false);
  // reports → dashboard#conformidade (DI95): com os dados na tela, a seção aparece.
  useEffect(() => {
    if (hash === '#conformidade' && consulta.data && !rolou.current) {
      rolou.current = true;
      ancora.current?.scrollIntoView();
    }
  }, [hash, consulta.data]);

  if (!pode('dashboard.view')) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;

  const d = consulta.data;
  const podeDocs = pode('documents.view');
  const podeInd = pode('indicators.view');
  const podeAcoes = pode('actions.view');

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-speedometer2 me-2" aria-hidden="true" />
          Dashboard
        </h1>
        <div className="d-flex align-items-center gap-3 flex-wrap">
          <a href="#conformidade" className="btn btn-outline-primary btn-sm">
            <i className="bi bi-clipboard-check me-1" aria-hidden="true" />
            Conformidade
          </a>
          {d && (
            <div className="text-muted small">
              <i className="bi bi-calendar me-1" aria-hidden="true" />
              {dataHoraBr(d.agora)}
            </div>
          )}
        </div>
      </div>

      <p className="text-muted small mb-4">
        Bem-vindo, {me.usuario.nome}.
        <span className="ms-2">
          <i className="bi bi-diagram-3 me-1" aria-hidden="true" />
          {rotuloSetor}
        </span>
      </p>

      {consulta.isPending && (
        <div className="text-center text-muted py-5" role="status">
          <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
          Carregando…
        </div>
      )}
      {consulta.isError && (
        <div className="card border-0 shadow-sm">
          <FalhaNaLista
            mensagem={
              consulta.error instanceof ErroDaApi
                ? consulta.error.message
                : 'Não foi possível carregar o Dashboard.'
            }
            tentar={() => void consulta.refetch()}
          />
        </div>
      )}
      {d && (
        <Conteudo
          d={d}
          podeDocs={podeDocs}
          podeInd={podeInd}
          podeAcoes={podeAcoes}
          rotuloSetor={rotuloSetor}
          ancora={ancora}
        />
      )}
    </>
  );
}

function TituloDoc({ doc, pode }: { doc: Documentos.DocumentoDoPainel; pode: boolean }) {
  return pode ? (
    <Link className="text-decoration-none" to={`/documentos/${doc.id}`}>
      {doc.titulo}
    </Link>
  ) : (
    <>{doc.titulo}</>
  );
}

function Conteudo({
  d,
  podeDocs,
  podeInd,
  podeAcoes,
  rotuloSetor,
  ancora,
}: {
  d: Documentos.PainelResposta;
  podeDocs: boolean;
  podeInd: boolean;
  podeAcoes: boolean;
  rotuloSetor: string;
  ancora: RefObject<HTMLDivElement | null>;
}) {
  const docs = d.documentos;
  const ind = d.indicadores;
  const docPct = d.percentuais.docsEmDia;
  const indPct = d.percentuais.indicadoresNaMeta;
  return (
    <>
      {/* ── KPIs ── */}
      <div className="row g-3 mb-4">
        <div className="col-6 col-md-4 col-xl-2">
          <CartaoNumero
            icone="bi-folder2-open"
            cor="primary"
            valor={docs.total}
            rotulo="Controlados"
            para={podeDocs ? '/documentos/controlados' : null}
          />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <CartaoNumero
            icone="bi-archive"
            cor="secondary"
            valor={docs.naoControlados}
            rotulo="Não controlados"
            para={podeDocs ? '/documentos/nao-controlados' : null}
          />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <CartaoNumero
            icone="bi-x-circle"
            cor="danger"
            valor={docs.vencidos}
            rotulo="Vencidos"
            para={podeDocs ? '/documentos/controlados?filtro=expired' : null}
          />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <CartaoNumero
            icone="bi-exclamation-triangle"
            cor="warning"
            valor={docs.vencendo}
            rotulo="Vencendo"
            para={podeDocs ? '/documentos/controlados?filtro=expiring' : null}
          />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <CartaoNumero
            icone="bi-graph-up"
            cor="success"
            valor={ind.total}
            rotulo="Indicadores"
            para={podeInd ? '/documentos/indicadores' : null}
          />
        </div>
        <div className="col-6 col-md-4 col-xl-2">
          <CartaoNumero
            icone="bi-list-check"
            cor="info"
            valor={d.planos.abertos}
            rotulo={
              <>
                Ações abertas
                {d.planos.atrasados > 0 && (
                  <>
                    {' '}
                    <span className="text-danger">({d.planos.atrasados} atrasadas)</span>
                  </>
                )}
              </>
            }
            para={podeAcoes ? '/documentos/planos-de-acao' : null}
          />
        </div>
      </div>

      {/* ── Alertas ── */}
      <div className="row g-3">
        <div className="col-lg-6">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center gap-2">
              <h2 className="h6 mb-0 fw-semibold text-danger">
                <i className="bi bi-x-circle me-1" aria-hidden="true" />
                Documentos vencidos
              </h2>
              <span className="badge bg-danger">{d.vencidos.length}</span>
            </div>
            <div className="card-body p-0">
              {d.vencidos.length === 0 ? (
                <p className="text-muted text-center py-4 mb-0 small">Nenhum documento vencido</p>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-hover mb-0 tabela-empilhada">
                    <caption className="visually-hidden">Documentos vencidos</caption>
                    <thead>
                      <tr>
                        <th scope="col">Documento</th>
                        <th scope="col">Categoria</th>
                        <th scope="col">Vencimento</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.vencidos.map((doc) => (
                        <tr key={doc.id}>
                          <td data-rotulo="Documento">
                            <TituloDoc doc={doc} pode={podeDocs} />
                          </td>
                          <td data-rotulo="Categoria">
                            <span className="badge bg-secondary doc-selo-quebra">{doc.categoria}</span>
                          </td>
                          <td data-rotulo="Vencimento">
                            <span className="badge badge-vencido">{dataBr(doc.data)}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="col-lg-6">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center gap-2">
              <h2 className="h6 mb-0 fw-semibold text-warning-emphasis">
                <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
                Documentos vencendo (próximos {d.janelaVencendoDias} dias)
              </h2>
              <span className="badge badge-proximo">{d.vencendo.length}</span>
            </div>
            <div className="card-body p-0">
              {d.vencendo.length === 0 ? (
                <p className="text-muted text-center py-4 mb-0 small">
                  Nenhum documento próximo do vencimento
                </p>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-hover mb-0 tabela-empilhada">
                    <caption className="visually-hidden">Documentos vencendo</caption>
                    <thead>
                      <tr>
                        <th scope="col">Documento</th>
                        <th scope="col">Categoria</th>
                        <th scope="col">Vencimento</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.vencendo.map((doc) => (
                        <tr key={doc.id}>
                          <td data-rotulo="Documento">
                            <TituloDoc doc={doc} pode={podeDocs} />
                          </td>
                          <td data-rotulo="Categoria">
                            <span className="badge bg-secondary doc-selo-quebra">{doc.categoria}</span>
                          </td>
                          <td data-rotulo="Vencimento">
                            <span className="badge badge-proximo">
                              {Documentos.situacaoDaValidade(doc.dias).rotulo}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Notificações ── */}
      <div className="row g-3 mt-1">
        <div className="col-12">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center gap-2">
              <h2 className="h6 mb-0 fw-semibold">
                <i className="bi bi-bell me-1" aria-hidden="true" />
                Notificações recentes
                {d.notificacoes.naoLidas > 0 && (
                  <span className="badge bg-danger ms-1">{d.notificacoes.naoLidas} não lidas</span>
                )}
              </h2>
              <Link to="/documentos/notificacoes" className="btn btn-sm btn-outline-primary">
                Ver todas
              </Link>
            </div>
            <div className="card-body p-0">
              {d.notificacoes.recentes.length === 0 ? (
                <p className="text-muted text-center py-4 mb-0 small">Nenhuma notificação recente</p>
              ) : (
                <ul className="list-group list-group-flush">
                  {d.notificacoes.recentes.map((n) => (
                    <li key={n.id} className={`list-group-item${n.lida ? '' : ' bg-light'}`}>
                      <div className="d-flex justify-content-between gap-2 flex-wrap">
                        <strong className="small portal-quebra">
                          {n.titulo}
                          {!n.lida && <span className="visually-hidden"> (não lida)</span>}
                        </strong>
                        <small className="text-muted">{dataHoraBr(n.em)}</small>
                      </div>
                      <small className="text-muted portal-quebra d-block">{n.mensagem}</small>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ══ Conformidade ══ */}
      <div id="conformidade" className="mt-4 pt-2 doc-ancora" ref={ancora} tabIndex={-1}>
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <h2 className="h5 mb-0">
            <i className="bi bi-clipboard-check me-2" aria-hidden="true" />
            Conformidade{' '}
            <small className="text-muted fw-normal">
              — documentos controlados e indicadores · {rotuloSetor}
            </small>
          </h2>
          <span className="text-muted small">
            <i className="bi bi-info-circle me-1" aria-hidden="true" />
            Documentos não controlados não entram no cálculo.
          </span>
        </div>

        <div className="row g-3 mb-3">
          <div className="col-6 col-md-3">
            <CartaoNumero
              icone="bi-folder-check"
              cor={corPorFaixa(docPct)}
              corDoValor={false}
              valor={`${pctPainel(docPct)}%`}
              rotulo="Docs em dia"
            />
          </div>
          <div className="col-6 col-md-3">
            <CartaoNumero
              icone="bi-bullseye"
              cor={corPorFaixa(indPct)}
              corDoValor={false}
              valor={`${pctPainel(indPct)}%`}
              rotulo="Indicadores na meta"
            />
          </div>
          <div className="col-6 col-md-3">
            <CartaoNumero icone="bi-x-circle" cor="danger" valor={docs.vencidos} rotulo="Docs vencidos" />
          </div>
          <div className="col-6 col-md-3">
            <CartaoNumero
              icone="bi-arrow-repeat"
              cor="warning"
              valor={docs.revisaoVencida}
              rotulo="Revisões pendentes"
            />
          </div>
        </div>

        <div className="row g-3">
          <div className="col-lg-6">
            <div className="card border-0 shadow-sm mb-3 h-100">
              <div className="card-header bg-white fw-semibold">
                <h3 className="h6 mb-0 fw-semibold d-inline">
                  <i className="bi bi-folder2-open me-1" aria-hidden="true" />
                  Documentos controlados
                </h3>{' '}
                <span className="badge bg-primary ms-1">{docs.total}</span>
              </div>
              <div className="card-body">
                <dl className="row g-2 text-center small mb-0">
                  <Contagem cor="text-success" valor={docs.validos} rotulo="Válidos" col="col-4" />
                  <Contagem cor="text-warning" valor={docs.vencendo} rotulo="Vencendo" col="col-4" />
                  <Contagem cor="text-danger" valor={docs.vencidos} rotulo="Vencidos" col="col-4" />
                </dl>
                {(docs.rascunhos > 0 || docs.aguardandoRevisao > 0) && (
                  <>
                    <hr />
                    <dl className="row g-2 text-center small mb-0">
                      <Contagem cor="" valor={docs.rascunhos} rotulo="Rascunhos" col="col-6" />
                      <Contagem
                        cor=""
                        valor={docs.aguardandoRevisao}
                        rotulo="Aguardando revisão"
                        col="col-6"
                      />
                    </dl>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="col-lg-6">
            <div className="card border-0 shadow-sm mb-3 h-100">
              <div className="card-header bg-white fw-semibold">
                <h3 className="h6 mb-0 fw-semibold d-inline">
                  <i className="bi bi-graph-up me-1" aria-hidden="true" />
                  Indicadores
                </h3>{' '}
                <span className="badge bg-primary ms-1">{ind.total}</span>
              </div>
              <div className="card-body">
                <dl className="row g-2 text-center small mb-0">
                  <Contagem cor="text-success" valor={ind.naMeta} rotulo="Na meta" col="col-3" />
                  <Contagem cor="text-warning" valor={ind.tolerancia} rotulo="Tolerância" col="col-3" />
                  <Contagem cor="text-danger" valor={ind.foraDaMeta} rotulo="Fora da meta" col="col-3" />
                  <Contagem cor="text-secondary" valor={ind.semDados} rotulo="Sem dados" col="col-3" />
                </dl>
                {d.planos.abertos + d.planos.atrasados > 0 && (
                  <>
                    <hr />
                    <div className="small text-center text-muted">
                      <TextoDosPlanos planos={d.planos} link={podeAcoes} />
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {ind.limitada && (
          <p className="small text-muted mt-3 mb-0" role="note">
            <i className="bi bi-info-circle me-1" aria-hidden="true" />
            {Documentos.MENSAGENS_INDICADORES.listaLimitada(
              Documentos.TETOS_INDICADORES.indicadoresNaLista,
              ind.total,
            )}
          </p>
        )}

        {ind.foraDaMetaLista.length > 0 && (
          <div className="card border-0 shadow-sm mb-3 mt-3">
            <div className="card-header bg-white fw-semibold">
              <h3 className="h6 mb-0 fw-semibold">
                <i className="bi bi-x-circle text-danger me-1" aria-hidden="true" />
                Indicadores fora da meta (último lançamento)
              </h3>
            </div>
            <div className="card-body p-0">
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0 tabela-empilhada">
                  <caption className="visually-hidden">Indicadores fora da meta</caption>
                  <thead>
                    <tr>
                      <th scope="col">Indicador</th>
                      <th scope="col">Categoria</th>
                      <th scope="col" className="text-end">
                        Último valor
                      </th>
                      <th scope="col" className="text-end">
                        Meta
                      </th>
                      <th scope="col" className="text-end">
                        Ações
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ind.foraDaMetaLista.map((mi) => (
                      <tr key={mi.id}>
                        <td data-rotulo="Indicador">
                          {podeInd ? (
                            <Link to={`/documentos/indicadores/${mi.id}`} className="text-decoration-none">
                              {mi.nome}
                            </Link>
                          ) : (
                            mi.nome
                          )}
                        </td>
                        <td data-rotulo="Categoria">
                          <span className="badge bg-secondary doc-selo-quebra">
                            {mi.categoria || 'Sem categoria'}
                          </span>
                        </td>
                        <td className="text-end fw-bold text-danger" data-rotulo="Último valor">
                          {num(mi.ultimo, mi.casas)} <small className="text-muted">{mi.unidade}</small>
                        </td>
                        <td className="text-end text-muted" data-rotulo="Meta">
                          {num(mi.meta, mi.casas)}
                        </td>
                        <td className="text-end text-nowrap acoes">
                          {podeAcoes && (
                            <Link
                              to={`/documentos/planos-de-acao?indicador=${mi.id}`}
                              className="btn btn-outline-primary btn-action"
                              title="Planos de ação"
                              aria-label={`Planos de ação: ${mi.nome}`}
                            >
                              <i className="bi bi-list-check" aria-hidden="true" />
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {d.revisaoPendente.length > 0 && (
          <div className="card border-0 shadow-sm mb-3 mt-3">
            <div className="card-header bg-white fw-semibold">
              <h3 className="h6 mb-0 fw-semibold">
                <i className="bi bi-arrow-repeat text-info me-1" aria-hidden="true" />
                Documentos com revisão periódica pendente
              </h3>
            </div>
            <div className="card-body p-0">
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0 tabela-empilhada">
                  <caption className="visually-hidden">Documentos com revisão periódica pendente</caption>
                  <thead>
                    <tr>
                      <th scope="col">Documento</th>
                      <th scope="col">Categoria</th>
                      <th scope="col">Revisão prevista</th>
                      <th scope="col">Atraso</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.revisaoPendente.map((doc) => (
                      <tr key={doc.id}>
                        <td data-rotulo="Documento">
                          <TituloDoc doc={doc} pode={podeDocs} />
                        </td>
                        <td data-rotulo="Categoria">
                          <span className="badge bg-secondary doc-selo-quebra">{doc.categoria}</span>
                        </td>
                        <td className="small" data-rotulo="Revisão prevista">
                          {dataBr(doc.data)}
                        </td>
                        <td data-rotulo="Atraso">
                          <span className="badge bg-warning text-dark">{Math.abs(doc.dias)} dias</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function Contagem({ cor, valor, rotulo, col }: { cor: string; valor: number; rotulo: string; col: string }) {
  return (
    <div className={`${col} d-flex flex-column-reverse`}>
      <dt className="text-muted fw-normal">{rotulo}</dt>
      <dd className={`fw-bold ${cor} fs-5 mb-0`}>{valor}</dd>
    </div>
  );
}

function TextoDosPlanos({ planos, link }: { planos: Documentos.PainelResposta['planos']; link: boolean }) {
  const texto = (
    <>
      {planos.abertos} plano(s) de ação em aberto
      {planos.atrasados > 0 && (
        <>
          {' · '}
          <span className="text-danger">{planos.atrasados} atrasado(s)</span>
        </>
      )}
    </>
  );
  return link ? (
    <Link to="/documentos/planos-de-acao" className="text-decoration-none">
      {texto}
    </Link>
  ) : (
    texto
  );
}
