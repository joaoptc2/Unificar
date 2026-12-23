/**
 * Ordens de serviço — M/pages/service_orders.php, lista (MA59–MA63, MA68,
 * MA95, MA97): filtros pela URL, troca de status no próprio seletor
 * (service_orders.edit), excluir com a confirmação do PHP, "CSV" e
 * "Imprimir" (só a quem tem export.view e service_orders.view, XM23) e a
 * janela "Nova Ordem de Serviço" com a foto. Com ?nova=1&equipamento=N (o
 * botão "Nova OS" do histórico, MA61), a janela abre sozinha com o
 * equipamento escolhido.
 *
 * O que a SPA precisa e o PHP tem de graça (§3.2): o envio com foto pode ser
 * cancelado (nada é gravado); "Criar OS" trava durante o pedido; o seletor
 * de status volta ao valor gravado quando o pedido falha; ao voltar o foco
 * à aba, a lista é refeita.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi, PREFIXO_API } from '../../api';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  AvisoDaAcao,
  CarregandoNoCartao,
  CHAVE,
  FalhaNoCartao,
  formatarData,
  LIMITES_DE_DATA,
  M,
  PaginacaoManutencao,
  resultado,
  SeloCriticidade,
  SeloStatusOs,
  SemPermissao,
  useManutencao,
  textoDoCampo as texto,
  type ResultadoDaAcao,
} from './comum';

const R = Manutencao;
const FILTROS = ['busca', 'status', 'tipo'] as const;

export function ListaOs() {
  const { pode } = useManutencao();
  useTituloDaTela('Ordens de Serviço');
  const [params, setParams] = useSearchParams();
  const { pathname, search } = useLocation();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [excluindo, setExcluindo] = useState<number | null>(null);
  const [baixando, setBaixando] = useState(false);

  const consulta = useMemo(() => {
    const q = new URLSearchParams();
    for (const f of [...FILTROS, 'pagina'] as const) {
      const v = params.get(f);
      if (v) q.set(f, v);
    }
    return q.toString();
  }, [params]);
  const lista = useQuery({
    queryKey: [...CHAVE.os, 'lista', consulta],
    queryFn: () => api.get(`/manutencao/os${consulta ? `?${consulta}` : ''}`, R.ListaOsResposta),
    enabled: pode('service_orders.view'),
    placeholderData: keepPreviousData,
  });

  const novaAberta = params.get('nova') === '1' && pode('service_orders.create');
  const equipamentoPedido = Number.parseInt(params.get('equipamento') ?? '', 10);

  if (!pode('service_orders.view')) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const q = new URLSearchParams();
    for (const f of FILTROS) {
      const v = texto(dados.get(f));
      if (v !== '') q.set(f, v);
    }
    const qs = q.toString();
    void navegar(`${pathname}${qs ? `?${qs}` : ''}`);
  }

  function abrirNova() {
    const q = new URLSearchParams(params);
    q.set('nova', '1');
    setParams(q);
  }
  function fecharNova() {
    const q = new URLSearchParams(params);
    q.delete('nova');
    q.delete('equipamento');
    setParams(q, { replace: true });
  }

  async function mudarStatus(o: Manutencao.LinhaOs, status: string): Promise<ResultadoDaAcao> {
    try {
      const r = await api.post(`/manutencao/os/${o.id}/status`, R.MensagemResposta, { status });
      return resultado(r.tipo, r.mensagem);
    } catch (falha) {
      return resultado('erro', falha instanceof ErroDaApi ? falha.message : M.falhaOperacao);
    } finally {
      // Sucesso ou falha: o seletor mostra o que está gravado.
      await cliente.invalidateQueries({ queryKey: CHAVE.os });
    }
  }

  async function excluir(o: Manutencao.LinhaOs) {
    if (!window.confirm(M.confirmarExcluirOs(o.numero))) return;
    setExcluindo(o.id);
    try {
      const r = await api.excluir(`/manutencao/os/${o.id}`, R.MensagemResposta);
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao('erro', falha instanceof ErroDaApi ? falha.message : M.falhaExcluirOs);
    } finally {
      setExcluindo(null);
      await cliente.invalidateQueries({ queryKey: CHAVE.raiz });
    }
  }

  async function baixarCsv() {
    if (baixando) return;
    setBaixando(true);
    try {
      await api.baixar('/manutencao/os/csv', 'ordens_servico.csv', 'text/csv');
    } catch (falha) {
      avisarManutencao(
        'erro',
        falha instanceof ErroDaApi ? falha.message : 'Não foi possível gerar o arquivo.',
      );
    } finally {
      setBaixando(false);
    }
  }

  const exporta = pode('export.view');
  const edita = pode('service_orders.edit');
  const itens = lista.data?.itens ?? [];

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-clipboard-check me-2" aria-hidden="true" />
          Ordens de Serviço
        </h1>
        <div className="d-flex flex-wrap gap-2">
          {exporta && (
            <>
              <button
                type="button"
                className="btn btn-outline-primary btn-sm"
                disabled={baixando}
                onClick={() => void baixarCsv()}
              >
                <i className="bi bi-download me-1" aria-hidden="true" /> CSV
              </button>
              <a
                className="btn btn-outline-primary btn-sm"
                href={`${PREFIXO_API}/manutencao/os/impressao`}
                target="_blank"
                rel="noopener"
              >
                <i className="bi bi-printer me-1" aria-hidden="true" /> Imprimir
              </a>
            </>
          )}
          {pode('service_orders.create') && (
            <button type="button" className="btn btn-primary btn-sm" onClick={abrirNova}>
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Nova OS
            </button>
          )}
        </div>
      </div>

      <div className="filter-panel">
        <form key={search} className="row g-2 align-items-end" onSubmit={filtrar} role="search">
          <div className="col-md-4">
            <label className="form-label" htmlFor="os-busca">
              Buscar
            </label>
            <input
              id="os-busca"
              type="text"
              className="form-control"
              name="busca"
              defaultValue={params.get('busca') ?? ''}
              placeholder="Número ou título..."
            />
          </div>
          <div className="col-md-3">
            <label className="form-label" htmlFor="os-status">
              Status
            </label>
            <select
              id="os-status"
              className="form-select"
              name="status"
              defaultValue={params.get('status') ?? ''}
            >
              <option value="">Todos</option>
              {Object.entries(R.ROTULOS_STATUS_OS_LISTA).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <label className="form-label" htmlFor="os-tipo">
              Tipo
            </label>
            <select id="os-tipo" className="form-select" name="tipo" defaultValue={params.get('tipo') ?? ''}>
              <option value="">Todos</option>
              {Object.entries(R.ROTULOS_TIPO_OS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2 d-flex gap-1">
            <button type="submit" className="btn btn-primary btn-sm" aria-label="Buscar" title="Buscar">
              <i className="bi bi-search" aria-hidden="true" />
            </button>
            <Link
              to={pathname}
              className="btn btn-outline-secondary btn-sm"
              aria-label="Limpar filtros"
              title="Limpar"
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
            </Link>
          </div>
        </form>
      </div>

      <div className={`card border-0 shadow-sm${lista.isPlaceholderData ? ' man-lista-atualizando' : ''}`}>
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={
                lista.error instanceof ErroDaApi ? lista.error.message : 'Não foi possível carregar a lista.'
              }
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Ordens de serviço</caption>
                <thead>
                  <tr>
                    <th scope="col">OS</th>
                    <th scope="col">Título</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Prioridade</th>
                    <th scope="col">Status</th>
                    <th scope="col">Responsável</th>
                    <th scope="col">Data</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={8} className="text-center text-muted py-4">
                        Nenhuma OS encontrada.
                      </td>
                    </tr>
                  )}
                  {itens.map((o) => (
                    <tr key={o.id}>
                      <td data-rotulo="OS">
                        <strong>{o.numero}</strong>
                      </td>
                      <td data-rotulo="Título" className="man-quebra">
                        {o.titulo}
                      </td>
                      <td data-rotulo="Tipo">{R.rotuloOuCru(R.ROTULOS_TIPO_OS, o.tipo)}</td>
                      <td data-rotulo="Prioridade">
                        <SeloCriticidade valor={o.prioridade} />
                      </td>
                      <td data-rotulo="Status">
                        {edita ? (
                          <StatusDaLinha os={o} aplicar={mudarStatus} />
                        ) : (
                          <SeloStatusOs valor={o.status} lista />
                        )}
                      </td>
                      <td data-rotulo="Responsável">{o.responsavel ?? '-'}</td>
                      <td data-rotulo="Data">{formatarData(o.criadaEm)}</td>
                      <td className="text-end acoes">
                        <div className="d-inline-flex gap-1">
                          <Link
                            to={`/manutencao/os/${o.id}`}
                            className="btn btn-outline-warning btn-action"
                            title="Editar"
                            aria-label={`Abrir a OS ${o.numero}`}
                          >
                            <i className="bi bi-pencil" aria-hidden="true" />
                          </Link>
                          {pode('service_orders.delete') && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir a OS ${o.numero}`}
                              disabled={excluindo === o.id}
                              onClick={() => void excluir(o)}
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
        {lista.data && lista.data.paginacao.paginas > 1 && (
          <div className="card-footer bg-transparent">
            <PaginacaoManutencao paginacao={lista.data.paginacao} />
          </div>
        )}
      </div>

      {pode('service_orders.create') && (
        <NovaOs
          aberta={novaAberta}
          equipamentoInicial={
            Number.isFinite(equipamentoPedido) && equipamentoPedido > 0 ? equipamentoPedido : null
          }
          fechar={fecharNova}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Nova OS (MA61, MA62, MA66)

function NovaOs({
  aberta,
  equipamentoInicial,
  fechar,
}: {
  aberta: boolean;
  equipamentoInicial: number | null;
  fechar: () => void;
}) {
  const cliente = useQueryClient();
  const opcoes = useQuery({
    queryKey: [...CHAVE.os, 'opcoes'],
    queryFn: () => api.get('/manutencao/os/opcoes', R.OpcoesOs),
    enabled: aberta,
  });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const envio = useRef<AbortController | null>(null);
  const [equipamento, setEquipamento] = useState('');
  // web2-02: o erro aparece no topo da janela; o foco (e a rolagem) vão até
  // ele, que no celular ficava fora da vista, acima do botão "Criar OS".
  const alertaDeErro = useRef<HTMLDivElement>(null);
  const [vezDoErro, setVezDoErro] = useState(0);
  useEffect(() => {
    if (erro) alertaDeErro.current?.focus();
  }, [erro, vezDoErro]);

  useEffect(() => {
    if (aberta) setEquipamento(equipamentoInicial ? String(equipamentoInicial) : '');
  }, [aberta, equipamentoInicial]);
  // web1-06: pedido de um equipamento que não está na lista (não está ativo):
  // o seletor mostrava "Nenhum", o estado guardava o id e a OS saía sem
  // equipamento sem aviso. Agora a tela avisa e o seletor fica em "Nenhum" de fato.
  const pedidoForaDaLista =
    equipamentoInicial !== null &&
    opcoes.data !== undefined &&
    !opcoes.data.equipamentos.some((o) => o.id === equipamentoInicial);
  useEffect(() => {
    if (aberta && pedidoForaDaLista) setEquipamento('');
  }, [aberta, pedidoForaDaLista]);

  function sair() {
    // Fechar no meio do envio cancela o envio: nada é gravado.
    envio.current?.abort();
    setErro(null);
    fechar();
  }

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Duplo clique em "Criar OS": o segundo pedido nem sai (§3.2).
    if (enviando || envio.current) return;
    const dados = new FormData(e.currentTarget);
    const foto = dados.get(R.CAMPO_FOTO_OS);
    if (foto instanceof File && foto.size === 0) dados.delete(R.CAMPO_FOTO_OS);
    const controle = new AbortController();
    envio.current = controle;
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.formulario('POST', '/manutencao/os', R.GravacaoOsResposta, dados, {
        sinal: controle.signal,
      });
      avisarManutencao(r.tipo, r.mensagem);
      if (r.fotoRecusada) avisarManutencao('aviso', M.fotoRecusada);
      await cliente.invalidateQueries({ queryKey: CHAVE.raiz });
      fechar();
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO) return;
      setErro(falha instanceof ErroDaApi ? falha.message : M.falhaCriarOs);
      setVezDoErro((v) => v + 1);
    } finally {
      envio.current = null;
      setEnviando(false);
    }
  }

  return (
    <Janela
      titulo="Nova Ordem de Serviço"
      icone="bi-clipboard-plus"
      tamanho="lg"
      aberta={aberta}
      fechar={sair}
    >
      {() => (
        <form onSubmit={(e) => void enviar(e)} encType="multipart/form-data">
          <div className="modal-body">
            {erro && (
              <div ref={alertaDeErro} tabIndex={-1} className="alert alert-danger py-2 small" role="alert">
                {erro}
              </div>
            )}
            {opcoes.isError && (
              <div className="alert alert-warning py-2 small" role="alert">
                Não foi possível carregar as listas de equipamentos e responsáveis.{' '}
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0"
                  onClick={() => void opcoes.refetch()}
                >
                  Tentar de novo
                </button>
              </div>
            )}
            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label required" htmlFor="nova-titulo">
                  Título
                </label>
                <input id="nova-titulo" type="text" className="form-control" name="titulo" required />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="nova-tipo">
                  Tipo
                </label>
                <select id="nova-tipo" className="form-select" name="tipo" defaultValue="preventive">
                  {Object.entries(R.ROTULOS_TIPO_OS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="nova-prioridade">
                  Prioridade
                </label>
                <select id="nova-prioridade" className="form-select" name="prioridade" defaultValue="medium">
                  {Object.entries(R.ROTULOS_CRITICIDADE).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="nova-equipamento">
                  Equipamento (opcional)
                </label>
                {pedidoForaDaLista && (
                  <div className="alert alert-warning py-2 small mb-2" id="nova-equipamento-aviso">
                    <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
                    {M.equipamentoNaoAtivoNaNovaOs}
                  </div>
                )}
                <select
                  id="nova-equipamento"
                  className="form-select"
                  name="equipamentoId"
                  value={equipamento}
                  onChange={(e) => setEquipamento(e.target.value)}
                  aria-describedby={pedidoForaDaLista ? 'nova-equipamento-aviso' : undefined}
                >
                  <option value="">Nenhum</option>
                  {opcoes.data?.equipamentos.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.rotulo}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="nova-responsavel">
                  Responsável
                </label>
                <select id="nova-responsavel" className="form-select" name="responsavelId" defaultValue="">
                  <option value="">Nenhum</option>
                  {opcoes.data?.responsaveis.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="nova-data">
                  Data Prevista
                </label>
                <input
                  id="nova-data"
                  type="date"
                  className="form-control"
                  name="dataPrevista"
                  min={LIMITES_DE_DATA.min}
                  max={LIMITES_DE_DATA.max}
                />
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="nova-descricao">
                  Descrição
                </label>
                <textarea id="nova-descricao" className="form-control" name="descricao" rows={3} />
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="nova-observacao">
                  Observação
                </label>
                <textarea id="nova-observacao" className="form-control" name="observacao" rows={2} />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="nova-foto">
                  Foto
                </label>
                <input
                  id="nova-foto"
                  type="file"
                  className="form-control"
                  name={R.CAMPO_FOTO_OS}
                  accept="image/*"
                />
              </div>
            </div>
          </div>
          <div className="modal-footer py-2">
            {enviando && (
              <span className="me-auto small text-muted" role="status">
                <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                Enviando…
              </span>
            )}
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={sair}>
              Cancelar
            </button>
            {/* Sem `disabled` no envio: o foco fica no botão (web2-02); o envio repetido é barrado em enviar(). */}
            <button type="submit" className="btn btn-primary btn-sm" aria-disabled={enviando}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" /> Criar OS
            </button>
          </div>
        </form>
      )}
    </Janela>
  );
}

/**
 * O status na lista (MA63, web2-04): escolher no seletor não grava — o
 * "Aplicar" que aparece ao lado grava. No PHP o seletor submetia o formulário
 * no onchange: a primeira seta do teclado já gravava o status seguinte (com
 * histórico e as datas de início e conclusão) e o foco ia para o body (WCAG
 * 3.2.2; PDM25, XMW9). O resultado aparece na própria linha, com o foco (web2-02).
 */
function StatusDaLinha({
  os,
  aplicar,
}: {
  os: Manutencao.LinhaOs;
  aplicar: (o: Manutencao.LinhaOs, status: string) => Promise<ResultadoDaAcao>;
}) {
  const [escolhido, setEscolhido] = useState(os.status);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<ResultadoDaAcao | null>(null);
  useEffect(() => setEscolhido(os.status), [os.status]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (enviando || escolhido === os.status) return;
    setEnviando(true);
    const r = await aplicar(os, escolhido);
    setEnviando(false);
    setAviso(r);
  }

  return (
    <form className="man-status-da-linha" onSubmit={(e) => void enviar(e)}>
      <div className="d-flex flex-wrap align-items-center gap-1">
        <select
          className="form-select form-select-sm man-status-os"
          aria-label={`Status da OS ${os.numero}`}
          value={escolhido}
          onChange={(e) => {
            setEscolhido(e.target.value);
            setAviso(null);
          }}
        >
          {Object.entries(R.ROTULOS_STATUS_OS_LISTA).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {escolhido !== os.status && (
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            aria-disabled={enviando}
            aria-label={`${M.aplicarStatus} o status da OS ${os.numero}`}
          >
            {M.aplicarStatus}
          </button>
        )}
      </div>
      <AvisoDaAcao resultado={aviso} fechar={() => setAviso(null)} />
    </form>
  );
}
