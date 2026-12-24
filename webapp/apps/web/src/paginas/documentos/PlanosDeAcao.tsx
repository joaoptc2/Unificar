/**
 * Planos de Ação (PDCA) — M/views/indicators/actions.php (DI78–DI85): os
 * cartões (pendentes, em andamento, concluídas, atrasadas), a lista com o
 * tipo, o responsável, o prazo e a situação, "Iniciar" e "Concluir", o
 * "Vincular a outro indicador" e a "Nova Ação". Com ?indicador=<id>, só os
 * planos daquele indicador.
 *
 * Do app (§4): atrasada é prazo antes de hoje, como no Dashboard (XI17; a
 * lista do PHP marcava desde as 00:00 do próprio prazo); a recusa ao
 * registrar deixa a janela aberta com o que foi preenchido (XI16); a lista
 * para em 1 000 com aviso (XI2).
 */
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisarDocumentos } from '../../avisos';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, FalhaNaLista, M, PaginaDeErroDoModulo, dataBr, useDocumentos } from './comum';
import { CHAVE_IND, CartaoNumero, MI, cortar } from './indicadoresComum';
import { useConferirFoco } from './SeletorDeSetor';

const CORES_TIPO: Record<string, string> = {
  corrective: 'danger',
  preventive: 'warning',
  improvement: 'info',
};
const CLASSES_SITUACAO: Record<string, string> = {
  pending: 'bg-secondary',
  in_progress: 'bg-primary',
  done: 'bg-success',
  cancelled: 'bg-dark',
};

type IndicadorDoSeletor = Documentos.ListaPlanosResposta['indicadores'][number];

/** Os indicadores agrupados por setor ("Sem setor"), em ksort, como o seletor do PHP. */
function porSetor(indicadores: IndicadorDoSeletor[]): [string, IndicadorDoSeletor[]][] {
  const grupos = new Map<string, IndicadorDoSeletor[]>();
  for (const i of indicadores) {
    const s = i.setor || 'Sem setor';
    let g = grupos.get(s);
    if (!g) grupos.set(s, (g = []));
    g.push(i);
  }
  return Documentos.ordenarComoKsort([...grupos.keys()], (k) => k).map((k) => [k, grupos.get(k)!]);
}

function OpcoesDosIndicadores({ indicadores }: { indicadores: IndicadorDoSeletor[] }) {
  return (
    <>
      {porSetor(indicadores).map(([setor, lista]) => (
        <optgroup key={setor} label={setor}>
          {lista.map((i) => (
            <option key={i.id} value={String(i.id)}>
              {i.nome}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

export function PlanosDeAcao() {
  const { pode } = useDocumentos();
  useTituloDaTela('Planos de Ação');
  const [params] = useSearchParams();
  const indicadorPedido = params.get('indicador') ?? '';
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const [novaAberta, setNovaAberta] = useState(false);
  const [vinculo, setVinculo] = useState<Documentos.ItemPlano | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);

  const consulta = useQuery({
    queryKey: [...CHAVE_IND, 'planos', indicadorPedido],
    queryFn: () =>
      api.get(
        `/documentos/planos-de-acao${indicadorPedido ? `?indicador=${encodeURIComponent(indicadorPedido)}` : ''}`,
        Documentos.ListaPlanosResposta,
      ),
    enabled: pode('actions.view'),
  });
  // web1-02: o foco que o servidor aplicou manda no seletor do topo (trocado em outra aba).
  useConferirFoco(consulta.data?.setorEmFocoId);

  if (!pode('actions.view')) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;
  const dados = consulta.data;
  const ind = dados?.indicador ?? null;

  async function trocarSituacao(a: Documentos.ItemPlano, situacao: Documentos.SituacaoAcao) {
    setOcupado(a.id);
    try {
      const r = await api.post(
        `/documentos/planos-de-acao/${a.id}/situacao`,
        Documentos.MensagemResposta.extend({ indicadorId: Documentos.IdRegistro }),
        { situacao } satisfies Documentos.TrocaSituacaoAcaoEntrada,
      );
      avisarDocumentos(r.tipo, r.mensagem, '/documentos/planos-de-acao');
      await navegar(`/documentos/planos-de-acao?indicador=${r.indicadorId}`);
    } catch (e) {
      avisarDocumentos(
        'erro',
        e instanceof ErroDaApi ? e.message : MI.erroSituacao,
        '/documentos/planos-de-acao',
      );
      if (e instanceof ErroDaApi && e.status === 404) await navegar('/documentos/planos-de-acao');
    } finally {
      setOcupado(null);
      window.scrollTo(0, 0);
      await cliente.invalidateQueries({ queryKey: CHAVE });
    }
  }

  const podeCriar =
    pode('actions.create') && dados !== undefined && (ind !== null || dados.indicadores.length > 0);
  const podeVincular = pode('actions.edit') && (dados?.indicadores.length ?? 0) > 0;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-list-check me-2" aria-hidden="true" />
          Planos de Ação
        </h1>
        <div className="d-flex gap-2 flex-wrap">
          {podeCriar && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setNovaAberta(true)}>
              <i className="bi bi-plus-lg me-1" aria-hidden="true" />
              Nova Ação
            </button>
          )}
          {ind ? (
            <Link to={`/documentos/indicadores/${ind.id}`} className="btn btn-outline-secondary btn-sm">
              <i className="bi bi-arrow-left me-1" aria-hidden="true" />
              Voltar ao indicador
            </Link>
          ) : (
            <Link to="/documentos/indicadores" className="btn btn-outline-secondary btn-sm">
              <i className="bi bi-arrow-left me-1" aria-hidden="true" />
              Voltar
            </Link>
          )}
        </div>
      </div>

      {ind && (
        <p className="text-muted small mb-3 doc-quebra">
          Indicador: <strong>{ind.nome}</strong>
        </p>
      )}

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
                : 'Não foi possível carregar os planos de ação.'
            }
            tentar={() => void consulta.refetch()}
          />
        </div>
      )}

      {dados && (
        <>
          <div className="row g-3 mb-4">
            <div className="col-6 col-md-3">
              <CartaoNumero
                icone="bi-hourglass"
                cor="secondary"
                corDoValor={false}
                valor={dados.cartoes.pendentes}
                rotulo="Pendentes"
              />
            </div>
            <div className="col-6 col-md-3">
              <CartaoNumero
                icone="bi-gear"
                cor="primary"
                corDoValor={false}
                valor={dados.cartoes.emAndamento}
                rotulo="Em andamento"
              />
            </div>
            <div className="col-6 col-md-3">
              <CartaoNumero
                icone="bi-check-circle"
                cor="success"
                corDoValor={false}
                valor={dados.cartoes.concluidas}
                rotulo="Concluídas"
              />
            </div>
            <div className="col-6 col-md-3">
              <CartaoNumero
                icone="bi-clock"
                cor="danger"
                valor={dados.cartoes.atrasadas}
                rotulo="Atrasadas"
              />
            </div>
          </div>

          {dados.limitada && (
            <div className="alert alert-info py-2 small" role="note">
              <i className="bi bi-info-circle me-1" aria-hidden="true" />
              Mostrando os {Documentos.TETOS_INDICADORES.planosNaLista} primeiros de {dados.total} planos de
              ação.
            </div>
          )}

          <div className="card border-0 shadow-sm">
            <div className="card-body p-0">
              {dados.itens.length === 0 ? (
                <div className="text-center py-5 text-muted">
                  <i className="bi bi-list-check display-1" aria-hidden="true" />
                  <p className="mt-2">Nenhuma ação registrada.</p>
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-hover mb-0 tabela-empilhada">
                    <caption className="visually-hidden">Planos de ação</caption>
                    <thead>
                      <tr>
                        <th scope="col">Ação</th>
                        {!ind && <th scope="col">Indicador</th>}
                        <th scope="col">Tipo</th>
                        <th scope="col">Responsável</th>
                        <th scope="col">Prazo</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="text-end">
                          Ações
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {dados.itens.map((a) => (
                        <tr key={a.id} className={a.atrasada ? 'table-danger' : undefined}>
                          <td data-rotulo="Ação">
                            <div className="fw-semibold doc-quebra">{a.titulo}</div>
                            {a.descricao && (
                              <small className="text-muted doc-quebra">{cortar(a.descricao, 80)}</small>
                            )}
                          </td>
                          {!ind && (
                            <td className="small" data-rotulo="Indicador">
                              <Link
                                to={`/documentos/indicadores/${a.indicadorId}`}
                                className="text-decoration-none"
                              >
                                <i className="bi bi-graph-up me-1" aria-hidden="true" />
                                {a.indicadorNome}
                              </Link>
                            </td>
                          )}
                          <td data-rotulo="Tipo">
                            <span className={`badge bg-${CORES_TIPO[a.tipo] ?? 'secondary'}`}>
                              {Documentos.ROTULOS_TIPO_ACAO[a.tipo] ?? '?'}
                            </span>
                          </td>
                          <td className="small" data-rotulo="Responsável">
                            {a.responsavel || '—'}
                          </td>
                          <td className="small" data-rotulo="Prazo">
                            {a.prazo ? dataBr(a.prazo) : '—'}
                            {a.atrasada && (
                              <>
                                <br />
                                <small className="text-danger fw-bold">ATRASADA</small>
                              </>
                            )}
                          </td>
                          <td data-rotulo="Status">
                            <span className={`badge ${CLASSES_SITUACAO[a.situacao] ?? 'bg-secondary'}`}>
                              {Documentos.ROTULOS_SITUACAO_ACAO[a.situacao] ?? a.situacao}
                            </span>
                          </td>
                          <td className="text-end text-nowrap acoes">
                            {podeVincular && (
                              <button
                                type="button"
                                className="btn btn-outline-secondary btn-action me-1"
                                title="Vincular a outro indicador"
                                aria-label={`Vincular a outro indicador: ${a.titulo}`}
                                onClick={() => setVinculo(a)}
                              >
                                <i className="bi bi-link-45deg" aria-hidden="true" />
                              </button>
                            )}
                            {pode('actions.edit') && a.situacao === 'pending' && (
                              <button
                                type="button"
                                className="btn btn-outline-primary btn-action"
                                title="Iniciar"
                                aria-label={`Iniciar: ${a.titulo}`}
                                disabled={ocupado === a.id}
                                onClick={() => void trocarSituacao(a, 'in_progress')}
                              >
                                <i className="bi bi-play" aria-hidden="true" />
                              </button>
                            )}
                            {pode('actions.edit') && a.situacao === 'in_progress' && (
                              <button
                                type="button"
                                className="btn btn-outline-success btn-action"
                                title="Concluir"
                                aria-label={`Concluir: ${a.titulo}`}
                                disabled={ocupado === a.id}
                                onClick={() => void trocarSituacao(a, 'done')}
                              >
                                <i className="bi bi-check-lg" aria-hidden="true" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <NovaAcao
            aberta={novaAberta}
            fechar={() => setNovaAberta(false)}
            indicador={ind}
            indicadores={dados.indicadores}
          />
          <Vinculo acao={vinculo} fechar={() => setVinculo(null)} indicadores={dados.indicadores} />
        </>
      )}
    </>
  );
}

function NovaAcao({
  aberta,
  fechar,
  indicador,
  indicadores,
}: {
  aberta: boolean;
  fechar: () => void;
  indicador: { id: number; nome: string } | null;
  indicadores: IndicadorDoSeletor[];
}) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const idBase = useId();
  const id = (s: string) => `${idBase}-${s}`;
  const vazio = {
    indicadorId: '',
    titulo: '',
    tipo: 'corrective',
    prazo: '',
    responsavel: '',
    causaRaiz: '',
    descricao: '',
  };
  const [f, setF] = useState(vazio);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const semIndicador = !indicador && indicadores.length === 0;
  const campo = (k: keyof typeof vazio) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  async function registrar(e: FormEvent) {
    e.preventDefault();
    if (salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      const r = await api.post(
        '/documentos/planos-de-acao',
        Documentos.MensagemResposta.extend({ indicadorId: Documentos.IdRegistro }),
        {
          ...f,
          indicadorId: indicador ? String(indicador.id) : f.indicadorId,
        } satisfies Documentos.NovaAcaoEntrada,
      );
      setF(vazio);
      fechar();
      avisarDocumentos(r.tipo, r.mensagem, '/documentos/planos-de-acao');
      await navegar(`/documentos/planos-de-acao?indicador=${r.indicadorId}`);
      await cliente.invalidateQueries({ queryKey: CHAVE });
    } catch (falha) {
      // XI16: a janela continua aberta com o que foi preenchido.
      setErro(falha instanceof ErroDaApi ? falha.message : MI.erroRegistrarAcao);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Janela titulo="Nova Ação" aberta={aberta} fechar={fechar}>
      {() => (
        <form onSubmit={(e) => void registrar(e)}>
          <div className="modal-body">
            {erro && (
              <div className="alert alert-danger py-2 small" role="alert">
                {erro.split('\n').map((l, i) => (
                  <span key={i}>
                    {i > 0 && <br />}
                    {l}
                  </span>
                ))}
              </div>
            )}
            {indicador ? (
              <div className="mb-3">
                <label className="form-label" htmlFor={id('vinculado')}>
                  Indicador vinculado
                </label>
                <input
                  id={id('vinculado')}
                  type="text"
                  className="form-control"
                  value={indicador.nome}
                  disabled
                />
                <div className="form-text">
                  Para vincular a ação a outro indicador, abra{' '}
                  <Link to="/documentos/planos-de-acao" onClick={fechar}>
                    todos os planos de ação
                  </Link>
                  .
                </div>
              </div>
            ) : semIndicador ? (
              <div className="alert alert-warning py-2 small">
                <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
                Nenhum indicador disponível nos seus setores. Cadastre um indicador antes de criar o plano de
                ação.
              </div>
            ) : (
              <div className="mb-3">
                <label className="form-label required" htmlFor={id('indicador')}>
                  Indicador
                </label>
                <select
                  id={id('indicador')}
                  className="form-select"
                  required
                  value={f.indicadorId}
                  aria-describedby={id('indicador-dica')}
                  onChange={campo('indicadorId')}
                >
                  <option value="">— Selecione o indicador —</option>
                  <OpcoesDosIndicadores indicadores={indicadores} />
                </select>
                <div className="form-text" id={id('indicador-dica')}>
                  O plano de ação sempre pertence a um indicador — é dele que sai a meta que a ação persegue.
                </div>
              </div>
            )}
            <div className="mb-3">
              <label className="form-label required" htmlFor={id('titulo')}>
                Título da ação
              </label>
              <input
                id={id('titulo')}
                type="text"
                className="form-control"
                required
                placeholder="O que será feito?"
                value={f.titulo}
                onChange={campo('titulo')}
              />
            </div>
            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label" htmlFor={id('tipo')}>
                  Tipo
                </label>
                <select id={id('tipo')} className="form-select" value={f.tipo} onChange={campo('tipo')}>
                  <option value="corrective">Corretiva</option>
                  <option value="preventive">Preventiva</option>
                  <option value="improvement">Melhoria</option>
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor={id('prazo')}>
                  Prazo
                </label>
                <input
                  id={id('prazo')}
                  type="date"
                  className="form-control"
                  value={f.prazo}
                  onChange={campo('prazo')}
                />
              </div>
            </div>
            <div className="mb-3 mt-3">
              <label className="form-label" htmlFor={id('responsavel')}>
                Responsável
              </label>
              <input
                id={id('responsavel')}
                type="text"
                className="form-control"
                placeholder="Quem vai executar?"
                value={f.responsavel}
                onChange={campo('responsavel')}
              />
            </div>
            <div className="mb-3">
              <label className="form-label" htmlFor={id('causa')}>
                Causa raiz
              </label>
              <textarea
                id={id('causa')}
                className="form-control"
                rows={2}
                placeholder="Por que o indicador saiu da meta?"
                value={f.causaRaiz}
                onChange={campo('causaRaiz')}
              />
            </div>
            <div className="mb-3">
              <label className="form-label" htmlFor={id('descricao')}>
                Descrição da ação
              </label>
              <textarea
                id={id('descricao')}
                className="form-control"
                rows={2}
                placeholder="Detalhes do que será feito"
                value={f.descricao}
                onChange={campo('descricao')}
              />
            </div>
          </div>
          <div className="modal-footer py-2">
            <button type="button" className="btn btn-outline-secondary" onClick={fechar}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={semIndicador || salvando}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" />
              Registrar
            </button>
          </div>
        </form>
      )}
    </Janela>
  );
}

function Vinculo({
  acao,
  fechar,
  indicadores,
}: {
  acao: Documentos.ItemPlano | null;
  fechar: () => void;
  indicadores: IndicadorDoSeletor[];
}) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const idSelect = useId();
  const [destino, setDestino] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const valor = destino ?? (acao ? String(acao.indicadorId) : '');

  function sair() {
    setDestino(null);
    fechar();
  }

  async function vincular(e: FormEvent) {
    e.preventDefault();
    if (!acao || salvando) return;
    setSalvando(true);
    try {
      const r = await api.post(`/documentos/planos-de-acao/${acao.id}/vinculo`, Documentos.MensagemResposta, {
        indicadorId: valor,
      } satisfies Documentos.TrocaVinculoAcaoEntrada);
      avisarDocumentos(r.tipo, r.mensagem, '/documentos/planos-de-acao');
    } catch (falha) {
      avisarDocumentos(
        'erro',
        falha instanceof ErroDaApi ? falha.message : MI.erroVinculo,
        '/documentos/planos-de-acao',
      );
    } finally {
      setSalvando(false);
      sair();
      await navegar('/documentos/planos-de-acao');
      window.scrollTo(0, 0);
      await cliente.invalidateQueries({ queryKey: CHAVE });
    }
  }

  return (
    <Janela titulo="Vincular indicador" aberta={acao !== null} fechar={sair}>
      {() => (
        <form onSubmit={(e) => void vincular(e)}>
          <div className="modal-body">
            <p className="small text-muted doc-quebra">
              Ação: <strong>{acao?.titulo}</strong>
            </p>
            <label className="form-label required" htmlFor={idSelect}>
              Indicador
            </label>
            <select
              id={idSelect}
              className="form-select"
              required
              value={valor}
              onChange={(e) => setDestino(e.target.value)}
            >
              <OpcoesDosIndicadores indicadores={indicadores} />
            </select>
          </div>
          <div className="modal-footer py-2">
            <button type="button" className="btn btn-outline-secondary" onClick={sair}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={salvando}>
              <i className="bi bi-link-45deg me-1" aria-hidden="true" />
              Vincular
            </button>
          </div>
        </form>
      )}
    </Janela>
  );
}
