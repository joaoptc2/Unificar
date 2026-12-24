/**
 * Manutenção Preventiva — M/pages/maintenance.php (MA210–MA216): a lista dos
 * planos (atrasado em destaque de perigo), "Novo Plano", "Editar: <título>",
 * o "Gerar OS" com a confirmação do PHP e a reivindicação atômica (o pedido
 * leva a data que a tela mostrou; se ela mudou em outra aba ou pela rotina,
 * 409 com a mensagem do MA213 — XM103), excluir e o histórico buscado ao
 * abrir (XM117).
 *
 * `?plano=N` (o link da rotina, DM101) destaca a linha do plano;
 * `?novo=1&equipamento=N` (o "Criar plano" do relatório ANVISA, DM111) abre o
 * "Novo Plano" com o equipamento escolhido.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CarregandoNoCartao,
  FalhaNoCartao,
  formatarData,
  LIMITES_DE_DATA,
  SeloAtivo,
  SemPermissao,
  useManutencao,
} from './comum';
import {
  AvisoDeListaCortada,
  CHAVE_GESTAO,
  ErroNaJanela,
  LG,
  mensagemDe,
  rotulo,
  useAlteracoesDoFormulario,
} from './gestao';

const R = Manutencao;

interface Edicao {
  id: number | null;
  titulo: string;
  equipamentoId: string;
  frequencia: string;
  proximaData: string;
  status: string;
  descricao: string;
  /** seg1-02: a descrição de um plano existente vem à parte (GET /preventivas/:id); até chegar, não grava. */
  descricaoCarregada: boolean;
}

/** "código - nome" ou "N/A" (maintenance.php:198). */
function equipamentoDoPlano(p: Manutencao.LinhaPlano): string {
  return `${p.equipamentoCodigo ? `${p.equipamentoCodigo} - ` : ''}${p.equipamento ?? 'N/A'}`;
}

export function Preventivas() {
  const { pode } = useManutencao();
  useTituloDaTela('Manutenção Preventiva');
  const cliente = useQueryClient();
  const [params, setParams] = useSearchParams();
  const destacado = Number(params.get('plano') ?? 0);
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [vezDoErro, setVezDoErro] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const [ocupado, setOcupado] = useState<number | null>(null);
  const [historico, setHistorico] = useState<Manutencao.LinhaPlano | null>(null);
  const linhaDestacada = useRef<HTMLTableRowElement>(null);
  const alteracoes = useAlteracoesDoFormulario();

  const lista = useQuery({
    queryKey: CHAVE_GESTAO.preventivas,
    queryFn: () => api.get('/manutencao/preventivas', R.ListaPlanosResposta),
    enabled: pode('maintenance.view'),
  });
  const opcoes = useQuery({
    queryKey: [...CHAVE_GESTAO.preventivas, 'opcoes'],
    queryFn: () => api.get('/manutencao/preventivas/opcoes', R.OpcoesPlano),
    enabled: edicao !== null && edicao.id === null,
  });

  // DM111: "Criar plano" do relatório ANVISA (e o endereço antigo action=add).
  const pedidoNovo = params.get('novo') === '1';
  const equipamentoPedido = params.get('equipamento') ?? '';
  const podeCriar = pode('maintenance.create');
  useEffect(() => {
    if (!pedidoNovo) return;
    if (podeCriar) {
      setErro(null);
      setEdicao({
        id: null,
        titulo: '',
        equipamentoId: /^\d+$/.test(equipamentoPedido) ? equipamentoPedido : '',
        frequencia: 'monthly',
        proximaData: '',
        status: 'active',
        descricao: '',
        descricaoCarregada: true,
      });
    }
    setParams(
      (atual) => {
        const q = new URLSearchParams(atual);
        q.delete('novo');
        q.delete('equipamento');
        return q;
      },
      { replace: true },
    );
  }, [pedidoNovo, podeCriar, equipamentoPedido, setParams]);

  useEffect(() => {
    if (destacado > 0 && lista.data) linhaDestacada.current?.scrollIntoView({ block: 'center' });
  }, [destacado, lista.data]);

  if (!pode('maintenance.view')) return <SemPermissao />;

  async function abrir(p: Manutencao.LinhaPlano | null) {
    setErro(null);
    alteracoes.limpar();
    if (!p) {
      setEdicao({
        id: null,
        titulo: '',
        equipamentoId: '',
        frequencia: 'monthly',
        proximaData: '',
        status: 'active',
        descricao: '',
        descricaoCarregada: true,
      });
      return;
    }
    setEdicao({
      id: p.id,
      titulo: p.titulo,
      equipamentoId: p.equipamentoId ? String(p.equipamentoId) : '',
      frequencia: p.frequencia,
      proximaData: p.proximaData ?? '',
      status: p.status,
      descricao: '',
      descricaoCarregada: false,
    });
    // seg1-02: a descrição (até 64 KB) saiu da lista; vem só do plano aberto.
    try {
      const d = await api.get(`/manutencao/preventivas/${p.id}`, R.DetalhePlanoResposta);
      setEdicao((atual) =>
        atual && atual.id === p.id
          ? { ...atual, descricao: d.plano.descricao ?? '', descricaoCarregada: true }
          : atual,
      );
    } catch (falha) {
      setErro(mensagemDe(falha, 'Não foi possível carregar o plano. Feche e abra de novo.'));
      setVezDoErro((v) => v + 1);
    }
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!edicao || salvando || !edicao.descricaoCarregada) return;
    setSalvando(true);
    setErro(null);
    try {
      const corpo = {
        titulo: edicao.titulo,
        frequencia: edicao.frequencia,
        proximaData: edicao.proximaData,
        descricao: edicao.descricao,
      };
      const r =
        edicao.id === null
          ? await api.post('/manutencao/preventivas', R.GravacaoPlanoResposta, {
              ...corpo,
              equipamentoId: edicao.equipamentoId,
            })
          : await api.put(`/manutencao/preventivas/${edicao.id}`, R.MensagemResposta, {
              ...corpo,
              status: edicao.status,
            });
      avisarManutencao(r.tipo, r.mensagem);
      alteracoes.limpar();
      setEdicao(null);
      await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.preventivas });
    } catch (falha) {
      setErro(mensagemDe(falha, 'Não foi possível concluir a operação. Tente novamente.'));
      setVezDoErro((v) => v + 1);
    } finally {
      setSalvando(false);
    }
  }

  /** "Gerar OS" (MA213): a data mostrada vai junto; outra aba ou a rotina antes → 409. */
  async function gerarOs(p: Manutencao.LinhaPlano) {
    if (ocupado !== null) return;
    if (!window.confirm(`Gerar OS preventiva para '${p.titulo}'?`)) return;
    setOcupado(p.id);
    try {
      const r = await api.post(`/manutencao/preventivas/${p.id}/executar`, R.ExecucaoPlanoResposta, {
        dataMostrada: p.proximaData,
      });
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao('erro', mensagemDe(falha, 'Não foi possível concluir a operação. Tente novamente.'));
    } finally {
      setOcupado(null);
      await cliente.invalidateQueries({ queryKey: ['manutencao'] });
    }
  }

  async function excluir(p: Manutencao.LinhaPlano) {
    if (ocupado !== null) return;
    if (!window.confirm('Excluir este plano?')) return;
    setOcupado(p.id);
    try {
      const r = await api.excluir(`/manutencao/preventivas/${p.id}`, R.MensagemResposta);
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao('erro', mensagemDe(falha, 'Não foi possível concluir a operação. Tente novamente.'));
    } finally {
      setOcupado(null);
      await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.preventivas });
    }
  }

  const itens = lista.data?.itens ?? [];
  const editando = edicao?.id !== null && edicao?.id !== undefined;
  const pedidoForaDaLista =
    edicao !== null &&
    edicao.id === null &&
    edicao.equipamentoId !== '' &&
    opcoes.data !== undefined &&
    !opcoes.data.equipamentos.some((o) => String(o.id) === edicao.equipamentoId);

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-tools me-2" aria-hidden="true" />
          Manutenção Preventiva
        </h1>
        {pode('maintenance.create') && (
          <div className="d-flex gap-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void abrir(null)}>
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo Plano
            </button>
          </div>
        )}
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={mensagemDe(lista.error, 'Não foi possível carregar os planos.')}
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <AvisoDeListaCortada
              mostradas={itens.length}
              total={lista.data.total}
              cortada={lista.data.cortada}
              coisas="planos"
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Planos de manutenção preventiva</caption>
                <thead>
                  <tr>
                    <th scope="col">Equipamento</th>
                    <th scope="col">Título</th>
                    <th scope="col">Frequência</th>
                    <th scope="col">Próxima Data</th>
                    <th scope="col">Última Execução</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-4">
                        Nenhum plano cadastrado.
                      </td>
                    </tr>
                  )}
                  {itens.map((p) => {
                    const eDestacado = p.id === destacado;
                    return (
                      <tr
                        key={p.id}
                        ref={eDestacado ? linhaDestacada : undefined}
                        className={[p.atrasada ? 'table-danger' : '', eDestacado ? 'man-linha-destacada' : '']
                          .filter(Boolean)
                          .join(' ')}
                        aria-current={eDestacado ? 'true' : undefined}
                      >
                        <td data-rotulo="Equipamento" className="man-quebra">
                          {equipamentoDoPlano(p)}
                        </td>
                        <td data-rotulo="Título" className="man-quebra">
                          <strong>{p.titulo}</strong>
                        </td>
                        <td data-rotulo="Frequência">{rotulo(R.ROTULOS_FREQUENCIA, p.frequencia)}</td>
                        <td data-rotulo="Próxima Data">
                          {formatarData(p.proximaData)}
                          {p.atrasada && <span className="text-danger fw-bold"> (Atrasada)</span>}
                        </td>
                        <td data-rotulo="Última Execução">{formatarData(p.ultimaExecucao ?? '', true)}</td>
                        <td data-rotulo="Status">
                          <SeloAtivo valor={p.status} />
                        </td>
                        <td className="text-end acoes">
                          <div className="d-inline-flex gap-1">
                            <button
                              type="button"
                              className="btn btn-outline-info btn-action"
                              title="Histórico"
                              aria-label={`Histórico do plano ${p.titulo}`}
                              onClick={() => setHistorico(p)}
                            >
                              <i className="bi bi-clock-history" aria-hidden="true" />
                            </button>
                            {pode('maintenance.edit') && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-outline-success btn-action"
                                  title="Gerar OS"
                                  aria-label={`Gerar OS do plano ${p.titulo}`}
                                  aria-disabled={ocupado === p.id}
                                  onClick={() => void gerarOs(p)}
                                >
                                  <i className="bi bi-play-fill" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline-warning btn-action"
                                  title="Editar"
                                  aria-label={`Editar o plano ${p.titulo}`}
                                  onClick={() => void abrir(p)}
                                >
                                  <i className="bi bi-pencil" aria-hidden="true" />
                                </button>
                              </>
                            )}
                            {pode('maintenance.delete') && (
                              <button
                                type="button"
                                className="btn btn-outline-danger btn-action"
                                title="Excluir"
                                aria-label={`Excluir o plano ${p.titulo}`}
                                aria-disabled={ocupado === p.id}
                                onClick={() => void excluir(p)}
                              >
                                <i className="bi bi-trash" aria-hidden="true" />
                              </button>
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

      <HistoricoDoPlano plano={historico} fechar={() => setHistorico(null)} />

      <Janela
        titulo={
          editando
            ? `Editar: ${itens.find((p) => p.id === edicao?.id)?.titulo ?? edicao?.titulo ?? ''}`
            : 'Novo Plano de Manutenção'
        }
        aberta={edicao !== null}
        fechar={() => {
          alteracoes.limpar();
          setEdicao(null);
        }}
      >
        {() =>
          edicao && (
            <form onSubmit={(e) => void salvar(e)} onChange={alteracoes.mexeu}>
              <div className="modal-body">
                <ErroNaJanela erro={erro} vez={vezDoErro} />
                <div className="row g-3">
                  <div className={editando ? 'col-12' : 'col-md-6'}>
                    <label className="form-label required" htmlFor="plano-titulo">
                      Título
                    </label>
                    <input
                      id="plano-titulo"
                      type="text"
                      className="form-control"
                      required
                      maxLength={LG.colunas.tituloPlano}
                      value={edicao.titulo}
                      onChange={(e) => setEdicao({ ...edicao, titulo: e.target.value })}
                    />
                  </div>
                  {!editando && (
                    <div className="col-md-6">
                      <label className="form-label required" htmlFor="plano-equipamento">
                        Equipamento
                      </label>
                      {pedidoForaDaLista && (
                        <div className="alert alert-warning py-2 small mb-2" id="plano-equipamento-aviso">
                          <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />O equipamento
                          escolhido não está ativo e não pode receber plano.
                        </div>
                      )}
                      <select
                        id="plano-equipamento"
                        className="form-select"
                        required
                        value={pedidoForaDaLista ? '' : edicao.equipamentoId}
                        onChange={(e) => setEdicao({ ...edicao, equipamentoId: e.target.value })}
                        aria-describedby={pedidoForaDaLista ? 'plano-equipamento-aviso' : undefined}
                      >
                        <option value="">Selecione</option>
                        {opcoes.data?.equipamentos.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.rotulo}
                          </option>
                        ))}
                      </select>
                      {opcoes.isError && (
                        <div className="form-text text-danger" role="alert">
                          Não foi possível carregar os equipamentos.{' '}
                          <button
                            type="button"
                            className="btn btn-link btn-sm p-0 align-baseline"
                            onClick={() => void opcoes.refetch()}
                          >
                            Tentar de novo
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <div className={editando ? 'col-md-4' : 'col-md-6'}>
                    <label className="form-label" htmlFor="plano-frequencia">
                      Frequência
                    </label>
                    <select
                      id="plano-frequencia"
                      className="form-select"
                      value={edicao.frequencia}
                      onChange={(e) => setEdicao({ ...edicao, frequencia: e.target.value })}
                    >
                      {Object.entries(R.ROTULOS_FREQUENCIA).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className={editando ? 'col-md-4' : 'col-md-6'}>
                    <label className="form-label required" htmlFor="plano-data">
                      Próxima Data
                    </label>
                    <input
                      id="plano-data"
                      type="date"
                      className="form-control"
                      required
                      min={LIMITES_DE_DATA.min}
                      max={LIMITES_DE_DATA.max}
                      value={edicao.proximaData}
                      onChange={(e) => setEdicao({ ...edicao, proximaData: e.target.value })}
                    />
                  </div>
                  {editando && (
                    <div className="col-md-4">
                      <label className="form-label" htmlFor="plano-status">
                        Status
                      </label>
                      <select
                        id="plano-status"
                        className="form-select"
                        value={edicao.status}
                        onChange={(e) => setEdicao({ ...edicao, status: e.target.value })}
                      >
                        <option value="active">Ativo</option>
                        <option value="inactive">Inativo</option>
                      </select>
                    </div>
                  )}
                  <div className="col-12">
                    <label className="form-label" htmlFor="plano-descricao">
                      Descrição
                    </label>
                    <textarea
                      id="plano-descricao"
                      className="form-control"
                      rows={3}
                      value={edicao.descricao}
                      readOnly={!edicao.descricaoCarregada}
                      aria-busy={!edicao.descricaoCarregada}
                      onChange={(e) => setEdicao({ ...edicao, descricao: e.target.value })}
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
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    alteracoes.limpar();
                    setEdicao(null);
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  aria-disabled={salvando || !edicao.descricaoCarregada}
                >
                  {editando ? 'Salvar' : 'Criar Plano'}
                </button>
              </div>
            </form>
          )
        }
      </Janela>
    </>
  );
}

/** Histórico (MA216): as 20 OS preventivas mais recentes do equipamento, buscadas ao abrir (XM117). */
function HistoricoDoPlano({ plano, fechar }: { plano: Manutencao.LinhaPlano | null; fechar: () => void }) {
  const historico = useQuery({
    queryKey: [...CHAVE_GESTAO.preventivas, 'historico', plano?.id],
    queryFn: () => api.get(`/manutencao/preventivas/${plano!.id}/historico`, R.HistoricoPlanoResposta),
    enabled: plano !== null,
  });
  return (
    <Janela
      titulo={`Histórico: ${plano?.titulo ?? ''}`}
      icone="bi-clock-history"
      tamanho="lg"
      aberta={plano !== null}
      fechar={fechar}
    >
      {() => (
        <>
          <div className="modal-body p-0">
            {historico.isPending && <CarregandoNoCartao />}
            {historico.isError && (
              <FalhaNoCartao
                mensagem={
                  historico.error instanceof ErroDaApi
                    ? historico.error.message
                    : 'Não foi possível carregar o histórico.'
                }
                tentar={() => void historico.refetch()}
              />
            )}
            {historico.data &&
              (historico.data.itens.length === 0 ? (
                <p className="text-center text-muted py-4 mb-0">
                  Nenhuma OS preventiva registrada para este equipamento.
                </p>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-hover mb-0 tabela-empilhada">
                    <caption className="visually-hidden">OS preventivas do equipamento</caption>
                    <thead>
                      <tr>
                        <th scope="col">OS</th>
                        <th scope="col">Título</th>
                        <th scope="col">Status</th>
                        <th scope="col">Criada</th>
                        <th scope="col">Concluída</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historico.data.itens.map((o, i) => (
                        <tr key={`${o.numero}-${i}`}>
                          <td data-rotulo="OS">
                            <strong>{o.numero}</strong>
                          </td>
                          <td data-rotulo="Título" className="man-quebra">
                            {o.titulo}
                          </td>
                          <td data-rotulo="Status">
                            <span className={`badge badge-${o.status}`}>
                              {rotulo(R.ROTULOS_STATUS_OS, o.status)}
                            </span>
                          </td>
                          <td data-rotulo="Criada" className="text-muted">
                            {formatarData(o.criadaEm)}
                          </td>
                          <td data-rotulo="Concluída" className="text-muted">
                            {formatarData(o.concluidaEm ?? '')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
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
