/**
 * Inspeções — M/pages/inspections.php (MA253–MA257):
 *
 * - "Inspeções": o cartão dos últimos 30 dias, as 200 mais recentes com o
 *   aviso quando há mais (DM110), "% OK" com o round do PHP, a observação
 *   cortada em 40 colunas como o `mb_strimwidth`, a foto só com login
 *   (DM105) e o detalhe de cada ponto (DM109: o PHP gravava e não mostrava);
 * - "Rotas de Inspeção": lista, "Nova rota de inspeção", "Editar: <título>"
 *   e excluir com a contagem das inspeções que saem junto (DM108, XM120);
 * - "Executar Inspeção": OK/Falha/N/A e a observação de cada ponto; o local
 *   de cada ponto vem da rota, não do formulário (XM110). O formulário guarda
 *   a rota que mostrou (uma volta da consulta não troca os pontos debaixo do
 *   que foi digitado) e manda os locais vistos; se a rota mudou, o servidor
 *   recusa (409) e o preenchimento fica, com "Carregar a rota atual" (web1-01).
 */
import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi } from '../../api';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CarregandoNoCartao,
  FalhaNoCartao,
  formatarData,
  SemPermissao,
  useManutencao,
} from './comum';
import {
  AvisoDeListaCortada,
  BotaoDoArquivo,
  CartaoNumero,
  campoDe,
  CHAVE_GESTAO,
  classeDaPorcentagem,
  ErroNaJanela,
  G,
  LG,
  mensagemDe,
  rotulo,
  useAlteracoesDoFormulario,
} from './gestao';

const R = Manutencao;

/** "% OK" (inspections.php:470): round(ok * 100 / pontos), 0 sem pontos. */
function porcentagemOk(i: Manutencao.LinhaInspecao): number {
  return i.pontos > 0 ? R.arredondarComoPhp((i.ok * 100) / i.pontos, 0) : 0;
}

const CLASSE_DO_PONTO: Record<Manutencao.ResultadoPonto, string> = {
  pass: 'text-success',
  fail: 'text-danger',
  na: 'text-muted',
};
const ICONE_DO_PONTO: Record<Manutencao.ResultadoPonto, string> = {
  pass: 'bi-check-circle',
  fail: 'bi-x-circle',
  na: 'bi-dash-circle',
};

// ---------------------------------------------------------------------------
// Lista (MA257)

export function Inspecoes() {
  const { pode } = useManutencao();
  useTituloDaTela('Inspeções');
  const [detalhe, setDetalhe] = useState<Manutencao.LinhaInspecao | null>(null);
  const lista = useQuery({
    queryKey: [...CHAVE_GESTAO.inspecoes, 'lista'],
    queryFn: () => api.get('/manutencao/inspecoes', R.ListaInspecoesResposta),
    enabled: pode('inspections.view'),
  });
  if (!pode('inspections.view')) return <SemPermissao />;
  const itens = lista.data?.itens ?? [];

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-clipboard2-pulse me-2" aria-hidden="true" />
          Inspeções
        </h1>
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn btn-outline-secondary btn-sm" to="/manutencao/inspecoes/rotas">
            <i className="bi bi-signpost-2 me-1" aria-hidden="true" /> Rotas
          </Link>
          {pode('inspections.create') && (
            <Link className="btn btn-primary btn-sm" to="/manutencao/inspecoes/executar">
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Nova inspeção
            </Link>
          )}
        </div>
      </div>

      <div className="row g-3 mb-4">
        <CartaoNumero
          icone="bi-clipboard-data"
          cor="primary"
          valor={lista.data ? lista.data.inspecoes30Dias : '…'}
          rotulo="Inspeções (30d)"
        />
      </div>

      {lista.data?.cortada && (
        <div className="alert alert-info py-2 small" role="status">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          {G.listaCortada}
        </div>
      )}

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={mensagemDe(lista.error, 'Não foi possível carregar as inspeções.')}
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Inspeções registradas</caption>
                <thead>
                  <tr>
                    <th scope="col">Data</th>
                    <th scope="col">Rota</th>
                    <th scope="col">Executor</th>
                    <th scope="col">% OK</th>
                    <th scope="col">Obs</th>
                    <th scope="col">Anexos</th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-center text-muted py-4">
                        Nenhuma inspeção registrada.
                      </td>
                    </tr>
                  )}
                  {itens.map((i) => {
                    const pct = porcentagemOk(i);
                    return (
                      <tr key={i.id}>
                        <td data-rotulo="Data" className="text-muted">
                          {formatarData(i.em, true)}
                        </td>
                        <td data-rotulo="Rota" className="man-quebra">
                          <strong>{i.rota ?? '—'}</strong>
                        </td>
                        <td data-rotulo="Executor" className="man-quebra">
                          {i.executor ?? '—'}
                        </td>
                        <td data-rotulo="% OK">
                          <span className={`badge ${classeDaPorcentagem(pct)}`}>
                            {pct}% ({i.ok}/{i.pontos})
                          </span>
                        </td>
                        <td
                          data-rotulo="Obs"
                          className="text-muted man-quebra"
                          title={i.observacao ?? undefined}
                        >
                          {R.cortarComoMbStrimwidth(i.observacao ?? '', 40, '...')}
                        </td>
                        <td data-rotulo="Anexos" className="acoes-inline">
                          <div className="d-inline-flex gap-1">
                            <button
                              type="button"
                              className="btn btn-outline-secondary btn-action"
                              title="Detalhes"
                              aria-label={`Detalhes da inspeção de ${formatarData(i.em, true)}`}
                              onClick={() => setDetalhe(i)}
                            >
                              <i className="bi bi-eye" aria-hidden="true" />
                            </button>
                            {i.temFoto && (
                              <BotaoDoArquivo
                                caminho={`/manutencao/inspecoes/${i.id}/foto`}
                                titulo={`Foto da inspeção de ${formatarData(i.em, true)}`}
                                alt="Foto da inspeção"
                                className="btn btn-outline-secondary btn-action"
                                title="Foto"
                                rotuloAcessivel={`Foto da inspeção de ${formatarData(i.em, true)}`}
                                nomeReserva="foto"
                              >
                                <i className="bi bi-image" aria-hidden="true" />
                              </BotaoDoArquivo>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <DetalheDaInspecao inspecao={detalhe} fechar={() => setDetalhe(null)} />
    </>
  );
}

function DetalheDaInspecao({
  inspecao,
  fechar,
}: {
  inspecao: Manutencao.LinhaInspecao | null;
  fechar: () => void;
}) {
  const d = useQuery({
    queryKey: [...CHAVE_GESTAO.inspecoes, 'detalhe', inspecao?.id],
    queryFn: () => api.get(`/manutencao/inspecoes/${inspecao!.id}`, R.DetalheInspecao),
    enabled: inspecao !== null,
  });
  return (
    <Janela
      titulo={inspecao ? `Inspeção — ${inspecao.rota ?? '—'} — ${formatarData(inspecao.em, true)}` : ''}
      icone="bi-geo-alt"
      tamanho="lg"
      aberta={inspecao !== null}
      fechar={fechar}
    >
      {() => (
        <>
          <div className="modal-body">
            {d.isPending && <CarregandoNoCartao />}
            {d.isError && (
              <FalhaNoCartao
                mensagem={mensagemDe(d.error, 'Não foi possível carregar a inspeção.')}
                tentar={() => void d.refetch()}
              />
            )}
            {d.data && (
              <>
                <p className="small mb-2">
                  <strong>Executor:</strong> {d.data.inspecao.executor ?? '—'}
                </p>
                {d.data.pontos.length === 0 ? (
                  <p className="text-muted mb-0">Sem pontos registrados.</p>
                ) : (
                  <ol className="list-group list-group-numbered mb-2">
                    {d.data.pontos.map((p, i) => (
                      <li key={i} className="list-group-item">
                        <span className="man-quebra">{p.local}</span>{' '}
                        <span className={`ms-1 ${CLASSE_DO_PONTO[p.status]}`}>
                          <i className={`bi ${ICONE_DO_PONTO[p.status]} me-1`} aria-hidden="true" />
                          {rotulo(R.ROTULOS_RESULTADO_PONTO, p.status)}
                        </span>
                        {p.observacao && <div className="small text-muted man-quebra">{p.observacao}</div>}
                      </li>
                    ))}
                  </ol>
                )}
                {d.data.inspecao.observacao && (
                  <p className="mb-0 small man-quebra">
                    <strong>Observação geral:</strong> {d.data.inspecao.observacao}
                  </p>
                )}
              </>
            )}
          </div>
          <div className="modal-footer py-2">
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={fechar}>
              Fechar
            </button>
          </div>
        </>
      )}
    </Janela>
  );
}

// ---------------------------------------------------------------------------
// Rotas (MA253–MA254)

export function RotasInspecao() {
  const { pode } = useManutencao();
  useTituloDaTela('Rotas de Inspeção');
  const cliente = useQueryClient();
  const [edicao, setEdicao] = useState<Manutencao.RotaInspecao | 'nova' | null>(null);
  const [excluindo, setExcluindo] = useState<number | null>(null);
  const lista = useQuery({
    queryKey: [...CHAVE_GESTAO.inspecoes, 'rotas'],
    queryFn: () => api.get('/manutencao/inspecoes/rotas', R.ListaRotasResposta),
    enabled: pode('inspections.view'),
  });
  if (!pode('inspections.view')) return <SemPermissao />;

  const confirmacao = (n: number) =>
    n > 0 ? `Excluir esta rota e as ${n} inspeções registradas nela?` : 'Excluir esta rota?';

  /** DM108: a contagem confirmada vai junto; se mudou no meio (409), a tela pergunta de novo uma vez. */
  async function excluir(r: Manutencao.RotaInspecao) {
    if (excluindo !== null) return;
    if (!window.confirm(confirmacao(r.execucoes))) return;
    setExcluindo(r.id);
    try {
      let n = r.execucoes;
      for (let tentativa = 0; ; tentativa++) {
        try {
          const resp = await api.excluir(`/manutencao/inspecoes/rotas/${r.id}`, R.MensagemResposta, {
            execucoesConfirmadas: n,
          });
          avisarManutencao(resp.tipo, resp.mensagem);
          return;
        } catch (falha) {
          if (!(falha instanceof ErroDaApi) || falha.status !== 409 || tentativa > 0) throw falha;
          const nova = await lista.refetch();
          const agora = nova.data?.itens.find((x) => x.id === r.id)?.execucoes;
          if (agora === undefined || !window.confirm(confirmacao(agora))) return;
          n = agora;
        }
      }
    } catch (falha) {
      avisarManutencao('erro', mensagemDe(falha, 'Erro ao remover rota.'));
    } finally {
      setExcluindo(null);
      await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.inspecoes });
    }
  }

  const itens = lista.data?.itens ?? [];
  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-signpost-2 me-2" aria-hidden="true" />
          Rotas de Inspeção
        </h1>
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn btn-outline-secondary btn-sm" to="/manutencao/inspecoes">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Execuções
          </Link>
          {pode('inspections.create') && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdicao('nova')}>
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Nova rota
            </button>
          )}
        </div>
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={mensagemDe(lista.error, 'Não foi possível carregar as rotas.')}
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <AvisoDeListaCortada
              mostradas={itens.length}
              total={lista.data.total}
              cortada={lista.data.cortada}
              coisas="rotas"
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Rotas de inspeção</caption>
                <thead>
                  <tr>
                    <th scope="col">Título</th>
                    <th scope="col">Descrição</th>
                    <th scope="col">Locais</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-center text-muted py-4">
                        Nenhuma rota cadastrada.
                      </td>
                    </tr>
                  )}
                  {itens.map((r) => (
                    <tr key={r.id}>
                      <td data-rotulo="Título" className="man-quebra">
                        <strong>{r.titulo}</strong>
                      </td>
                      <td data-rotulo="Descrição" className="text-muted man-quebra">
                        {R.cortarComoMbStrimwidth(r.descricao ?? '—', 60, '...')}
                      </td>
                      <td data-rotulo="Locais">
                        <span className="badge bg-secondary">{r.locais.length}</span>
                      </td>
                      <td data-rotulo="Status">
                        <span className={`badge badge-${r.status}`}>{r.status}</span>
                      </td>
                      <td className="text-end acoes">
                        <div className="d-inline-flex gap-1">
                          {pode('inspections.create') && (
                            <Link
                              className="btn btn-outline-success btn-action"
                              to={`/manutencao/inspecoes/executar?rota=${r.id}`}
                              title="Executar"
                              aria-label={`Executar a rota ${r.titulo}`}
                            >
                              <i className="bi bi-play-fill" aria-hidden="true" />
                            </Link>
                          )}
                          {pode('inspections.edit') && (
                            <button
                              type="button"
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar a rota ${r.titulo}`}
                              onClick={() => setEdicao(r)}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </button>
                          )}
                          {pode('inspections.delete') && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir a rota ${r.titulo}`}
                              aria-disabled={excluindo === r.id}
                              onClick={() => void excluir(r)}
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <Janela
        titulo={
          edicao === null ? '' : edicao === 'nova' ? 'Nova rota de inspeção' : `Editar: ${edicao.titulo}`
        }
        icone={edicao === 'nova' ? 'bi-plus-lg' : 'bi-pencil'}
        tamanho="lg"
        aberta={edicao !== null}
        fechar={() => setEdicao(null)}
      >
        {() =>
          edicao !== null && (
            <FormularioDaRota
              rota={edicao === 'nova' ? null : edicao}
              fechar={() => setEdicao(null)}
              gravada={async () => {
                setEdicao(null);
                await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.inspecoes });
              }}
            />
          )
        }
      </Janela>
    </>
  );
}

function FormularioDaRota({
  rota,
  fechar,
  gravada,
}: {
  rota: Manutencao.RotaInspecao | null;
  fechar: () => void;
  gravada: () => Promise<void>;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const alteracoes = useAlteracoesDoFormulario();

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (salvando) return;
    const f = new FormData(e.currentTarget);
    const campo = (n: string) => campoDe(f, n);
    const corpo = { titulo: campo('titulo'), descricao: campo('descricao'), locais: campo('locais') };
    setSalvando(true);
    setErro(null);
    try {
      const r = rota
        ? await api.put(`/manutencao/inspecoes/rotas/${rota.id}`, R.GravacaoGestaoResposta, {
            ...corpo,
            status: campo('status'),
          })
        : await api.post('/manutencao/inspecoes/rotas', R.GravacaoGestaoResposta, corpo);
      avisarManutencao(r.tipo, r.mensagem);
      alteracoes.limpar();
      await gravada();
    } catch (falha) {
      setErro(mensagemDe(falha, G.rotaErro));
      setVez((v) => v + 1);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={(e) => void enviar(e)} onChange={alteracoes.mexeu}>
      <div className="modal-body">
        <ErroNaJanela erro={erro} vez={vez} />
        <div className="row g-3">
          <div className="col-12">
            <label className="form-label required" htmlFor="rota-titulo">
              Título
            </label>
            <input
              id="rota-titulo"
              type="text"
              className="form-control"
              name="titulo"
              required
              maxLength={LG.colunas.tituloRota}
              placeholder={rota ? undefined : 'Ex: Ronda noturna - Bloco A'}
              defaultValue={rota?.titulo ?? ''}
            />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="rota-descricao">
              Descrição
            </label>
            <textarea
              id="rota-descricao"
              className="form-control"
              name="descricao"
              rows={2}
              defaultValue={rota?.descricao ?? ''}
            />
          </div>
          {rota && (
            <div className="col-md-6">
              <label className="form-label" htmlFor="rota-status">
                Status
              </label>
              <select id="rota-status" className="form-select" name="status" defaultValue={rota.status}>
                <option value="active">Ativa</option>
                <option value="inactive">Inativa</option>
              </select>
            </div>
          )}
          <div className="col-12">
            <label className="form-label required" htmlFor="rota-locais">
              Locais (um por linha)
            </label>
            <textarea
              id="rota-locais"
              className="form-control"
              name="locais"
              rows={6}
              required
              placeholder={
                rota ? undefined : 'Recepção principal\nCorredor UTI\nSala de equipamentos\nAlmoxarifado'
              }
              defaultValue={rota?.locais.join('\n') ?? ''}
            />
          </div>
        </div>
      </div>
      <div className="modal-footer py-2">
        {salvando && (
          <span className="me-auto small text-muted" role="status">
            <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
            Salvando…
          </span>
        )}
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={fechar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary btn-sm" aria-disabled={salvando}>
          <i className="bi bi-check-lg me-1" aria-hidden="true" /> {rota ? 'Salvar' : 'Criar'}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Executar (MA255–MA256)

export function ExecutarInspecao() {
  const { pode } = useManutencao();
  useTituloDaTela('Executar Inspeção');
  const [params] = useSearchParams();
  const pedida = Number(params.get('rota') ?? 0);
  const lista = useQuery({
    queryKey: [...CHAVE_GESTAO.inspecoes, 'rotas'],
    queryFn: () => api.get('/manutencao/inspecoes/rotas', R.ListaRotasResposta),
    enabled: pode('inspections.create'),
    // web1-01: começa da rota de agora (não da lista guardada) e não volta sozinha
    // com o formulário aberto; quem recarrega é o "Carregar a rota atual".
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
  const [rascunho, setRascunho] = useState<RascunhoDaInspecao | null>(null);
  const [versao, setVersao] = useState(0);
  if (!pode('inspections.create')) return <SemPermissao />;
  const rota = lista.data?.itens.find((r) => r.id === pedida) ?? null;

  async function recarregar(r: RascunhoDaInspecao) {
    setRascunho(r);
    await lista.refetch();
    setVersao((v) => v + 1);
  }
  const ativas = (lista.data?.itens ?? []).filter((r) => r.status === 'active');

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-clipboard2-pulse me-2" aria-hidden="true" />
          Executar Inspeção
        </h1>
        <Link className="btn btn-outline-secondary btn-sm" to="/manutencao/inspecoes">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </div>
      {(lista.isPending || (lista.isFetching && !lista.isFetchedAfterMount)) && <CarregandoNoCartao />}
      {lista.isError && (
        <FalhaNoCartao
          mensagem={mensagemDe(lista.error, 'Não foi possível carregar as rotas.')}
          tentar={() => void lista.refetch()}
        />
      )}
      {lista.data &&
        lista.isFetchedAfterMount &&
        (rota ? (
          <FormularioDeInspecao
            key={`${rota.id}-${versao}`}
            rota={rota}
            inicial={rascunho?.rotaId === rota.id ? rascunho : null}
            recarregar={recarregar}
          />
        ) : (
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <p className="mb-3">Selecione uma rota de inspeção:</p>
              {ativas.length === 0 ? (
                <p className="text-muted">
                  Nenhuma rota ativa. <Link to="/manutencao/inspecoes/rotas">Criar uma agora</Link>.
                </p>
              ) : (
                <div className="list-group">
                  {ativas.map((r) => (
                    <Link
                      key={r.id}
                      className="list-group-item list-group-item-action"
                      to={`/manutencao/inspecoes/executar?rota=${r.id}`}
                    >
                      <i className="bi bi-signpost-2 me-2" aria-hidden="true" />
                      {r.titulo}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
    </>
  );
}

/** O que foi digitado, para não perder ao carregar a rota atual (os pontos casam pelo nome do local). */
interface RascunhoDaInspecao {
  rotaId: number;
  executor: string;
  observacao: string;
  pontos: { local: string; status: string; observacao: string }[];
}

function lerRascunho(form: HTMLFormElement, rota: Manutencao.RotaInspecao): RascunhoDaInspecao {
  const f = new FormData(form);
  const locais = rota.locais;
  return {
    rotaId: rota.id,
    executor: campoDe(f, 'executor'),
    observacao: campoDe(f, 'observacao'),
    pontos: locais.map((local, i) => ({
      local,
      status: campoDe(f, `ponto-${i}`, 'pass'),
      observacao: campoDe(f, `obs-${i}`),
    })),
  };
}

/** O que o rascunho tinha para cada local da rota nova (o primeiro ainda não usado com o mesmo nome). */
function pontosDoRascunho(
  rascunho: RascunhoDaInspecao | null,
  locais: readonly string[],
): ({ status: string; observacao: string } | undefined)[] {
  const sobra = [...(rascunho?.pontos ?? [])];
  return locais.map((local) => {
    const i = sobra.findIndex((p) => p.local === local);
    return i < 0 ? undefined : sobra.splice(i, 1)[0];
  });
}

function FormularioDeInspecao({
  rota: rotaRecebida,
  inicial,
  recarregar,
}: {
  rota: Manutencao.RotaInspecao;
  inicial: RascunhoDaInspecao | null;
  recarregar: (r: RascunhoDaInspecao) => Promise<void>;
}) {
  const { me } = useManutencao();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  // web1-01: a rota que este formulário mostrou fica com ele (é ela que vai no envio).
  const [rota] = useState(rotaRecebida);
  const [anteriores] = useState(() => pontosDoRascunho(inicial, rota.locais));
  const formulario = useRef<HTMLFormElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const [mudou, setMudou] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [controle, setControle] = useState<AbortController | null>(null);
  // O que veio do rascunho continua por salvar.
  const alteracoes = useAlteracoesDoFormulario(inicial !== null);

  async function carregarAtual() {
    if (!formulario.current) return;
    await recarregar(lerRascunho(formulario.current, rota));
  }

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    const f = new FormData(e.currentTarget);
    const pontos = rota.locais.map((_, i) => ({
      posicao: i,
      status: campoDe(f, `ponto-${i}`, 'pass'),
      observacao: campoDe(f, `obs-${i}`),
    }));
    const dados = new FormData();
    dados.set('rotaId', String(rota.id));
    dados.set('executor', campoDe(f, 'executor'));
    dados.set('pontos', JSON.stringify(pontos));
    dados.set('locais', JSON.stringify(rota.locais));
    dados.set('observacao', campoDe(f, 'observacao'));
    const foto = f.get(R.CAMPO_FOTO_GESTAO);
    if (foto instanceof File && foto.size > 0) dados.set(R.CAMPO_FOTO_GESTAO, foto);
    const c = new AbortController();
    setControle(c);
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.formulario('POST', '/manutencao/inspecoes', R.GravacaoGestaoResposta, dados, {
        sinal: c.signal,
      });
      avisarManutencao(r.tipo, r.mensagem, '/manutencao/inspecoes');
      for (const a of r.avisos) avisarManutencao('aviso', a, '/manutencao/inspecoes');
      alteracoes.limpar();
      await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.inspecoes });
      await navegar('/manutencao/inspecoes');
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO) return;
      setMudou(falha instanceof ErroDaApi && falha.status === 409);
      setErro(mensagemDe(falha, G.inspecaoErro));
      setVez((v) => v + 1);
    } finally {
      setControle(null);
      setEnviando(false);
    }
  }

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-header bg-white d-flex justify-content-between align-items-center">
        <span className="fw-semibold">{rota.titulo}</span>
        <span className="badge bg-secondary">{rota.locais.length} locais</span>
      </div>
      <div className="card-body">
        {rota.descricao && (
          <div className="alert alert-info man-pre-linha">
            <i className="bi bi-info-circle me-1" aria-hidden="true" /> {rota.descricao}
          </div>
        )}
        <ErroNaJanela erro={erro} vez={vez} />
        {mudou && (
          <p>
            <button
              type="button"
              className="btn btn-outline-primary btn-sm"
              onClick={() => void carregarAtual()}
            >
              <i className="bi bi-arrow-clockwise me-1" aria-hidden="true" /> Carregar a rota atual
            </button>{' '}
            <span className="small text-muted">
              O que você marcou nos pontos que continuam na rota vem junto.
            </span>
          </p>
        )}
        <form
          ref={formulario}
          onSubmit={(e) => void enviar(e)}
          onChange={alteracoes.mexeu}
          encType="multipart/form-data"
          autoComplete="off"
        >
          <div className="mb-3">
            <label className="form-label required" htmlFor="insp-executor">
              Executor
            </label>
            <input
              id="insp-executor"
              type="text"
              className="form-control"
              name="executor"
              required
              maxLength={LG.colunas.executorInspecao}
              defaultValue={inicial?.executor ?? me.usuario.nome}
            />
          </div>
          <h2 className="h6 fw-semibold mb-3">
            <i className="bi bi-geo-alt me-1" aria-hidden="true" /> Pontos de inspeção
          </h2>
          {rota.locais.map((local, i) => (
            <fieldset key={i} className="card bg-light border mb-3">
              {/* A legenda é filha direta do fieldset: é ela que dá o nome do grupo ao leitor de tela. */}
              <legend className="fs-6 mb-0 px-3 pt-3">
                <strong>
                  {i + 1}. {local}
                </strong>
              </legend>
              <div className="card-body pt-2 pb-3">
                <div className="d-flex flex-wrap gap-3 mb-2">
                  <div className="form-check">
                    <input
                      className="form-check-input"
                      type="radio"
                      name={`ponto-${i}`}
                      value="pass"
                      id={`r${i}_pass`}
                      defaultChecked={(anteriores[i]?.status ?? 'pass') === 'pass'}
                    />
                    <label className="form-check-label text-success" htmlFor={`r${i}_pass`}>
                      <i className="bi bi-check-circle me-1" aria-hidden="true" />
                      OK
                    </label>
                  </div>
                  <div className="form-check">
                    <input
                      className="form-check-input"
                      type="radio"
                      name={`ponto-${i}`}
                      value="fail"
                      id={`r${i}_fail`}
                      defaultChecked={anteriores[i]?.status === 'fail'}
                    />
                    <label className="form-check-label text-danger" htmlFor={`r${i}_fail`}>
                      <i className="bi bi-x-circle me-1" aria-hidden="true" />
                      Falha
                    </label>
                  </div>
                  <div className="form-check">
                    <input
                      className="form-check-input"
                      type="radio"
                      name={`ponto-${i}`}
                      value="na"
                      id={`r${i}_na`}
                      defaultChecked={anteriores[i]?.status === 'na'}
                    />
                    <label className="form-check-label text-muted" htmlFor={`r${i}_na`}>
                      <i className="bi bi-dash-circle me-1" aria-hidden="true" />
                      N/A
                    </label>
                  </div>
                </div>
                <textarea
                  className="form-control form-control-sm"
                  name={`obs-${i}`}
                  rows={1}
                  placeholder="Observação (opcional)"
                  aria-label={`Observação do ponto ${i + 1}`}
                  defaultValue={anteriores[i]?.observacao ?? ''}
                />
              </div>
            </fieldset>
          ))}
          <div className="mb-3">
            <label className="form-label" htmlFor="insp-foto">
              Foto (opcional)
            </label>
            <input
              id="insp-foto"
              type="file"
              className="form-control"
              name={R.CAMPO_FOTO_GESTAO}
              accept=".jpg,.jpeg,.png,.webp"
            />
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="insp-observacao">
              Observação geral
            </label>
            <textarea
              id="insp-observacao"
              className="form-control"
              name="observacao"
              rows={3}
              defaultValue={inicial?.observacao ?? ''}
            />
          </div>
          <div className="d-flex flex-wrap align-items-center gap-2">
            <button type="submit" className="btn btn-success" aria-disabled={enviando}>
              <i className="bi bi-check-circle me-1" aria-hidden="true" /> Registrar inspeção
            </button>
            {enviando && (
              <>
                <span className="small text-muted" role="status">
                  <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                  Enviando…
                </span>
                <button type="button" className="btn btn-link btn-sm" onClick={() => controle?.abort()}>
                  Cancelar envio
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
