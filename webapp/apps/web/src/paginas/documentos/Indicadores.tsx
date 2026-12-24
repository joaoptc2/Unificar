/**
 * Indicadores — a página única de lista e painel, M/views/indicators/index.php
 * (DI7–DI19): filtros pela URL (voltar e recarregar repetem, como o GET do
 * PHP), cartões de situação que filtram, o aviso dos fora da meta, os
 * gráficos "Situação geral" e "Situação por categoria" e a tabela de cada
 * categoria com as ações por permissão. No celular, cada linha vira um
 * cartão com o rótulo da coluna.
 *
 * XI2: a lista para nos 500 primeiros pela ordem do nome, como o PHP, mas
 * avisa quando há mais.
 */
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChartConfiguration } from 'chart.js';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisarDocumentos } from '../../avisos';
import { Grafico, type Tema } from '../../componentes/Grafico';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, FalhaNaLista, M, PaginaDeErroDoModulo, dataBr, useDocumentos } from './comum';
import { useConferirFoco, useSetorEmFoco } from './SeletorDeSetor';
import {
  CHAVE_IND,
  CartaoNumero,
  MI,
  PontoSituacao,
  SetaTendencia,
  Sparkline,
  num,
  rotuloPeriodicidade,
  useRotuloDoSetor,
} from './indicadoresComum';

/** Os filtros da URL (os nomes do app novo, §3.2) — texto cru, como o $_GET do PHP. */
const CAMPOS = ['periodicidade', 'busca', 'categoria', 'acreditacao', 'responsavel'] as const;
type Filtros = Record<(typeof CAMPOS)[number] | 'meta', string>;

function lerFiltros(params: URLSearchParams): Filtros {
  return {
    periodicidade: params.get('periodicidade') ?? '',
    busca: params.get('busca') ?? '',
    categoria: params.get('categoria') ?? '',
    acreditacao: params.get('acreditacao') ?? '',
    responsavel: params.get('responsavel') ?? '',
    meta: params.get('meta') ?? '',
  };
}

/** $base_filters do PHP: os filtros não vazios (responsável "0" não conta). */
function filtrosBase(f: Filtros): URLSearchParams {
  const q = new URLSearchParams();
  for (const c of CAMPOS) {
    const v = f[c];
    if (v === '' || (c === 'responsavel' && !(Number.parseInt(v, 10) > 0))) continue;
    q.set(c, v);
  }
  return q;
}

/** $kpi_url($goal): os filtros da tela com a situação trocada. */
function urlDoCartao(f: Filtros, meta: string): string {
  const q = filtrosBase(f);
  if (meta !== '') q.set('meta', meta);
  const s = q.toString();
  return `/documentos/indicadores${s ? `?${s}` : ''}`;
}

const PERIODICIDADES: [string, string][] = [
  ['daily', 'Diário'],
  ['monthly', 'Mensal'],
  ['yearly', 'Anual'],
];

function PainelDeFiltros({
  inicial,
  dados,
  rotuloSetor,
  temFiltro,
  aplicar,
}: {
  inicial: Filtros;
  dados: Documentos.ListaIndicadoresResposta | undefined;
  rotuloSetor: string;
  temFiltro: boolean;
  aplicar: (q: URLSearchParams) => void;
}) {
  const [f, setF] = useState(inicial);
  const campo = (c: keyof Filtros) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [c]: e.target.value }));

  function filtrar(e: FormEvent) {
    e.preventDefault();
    // O form GET do PHP: todos os campos vão; o de situação vai escondido.
    const q = new URLSearchParams();
    for (const c of CAMPOS) if (f[c] !== '') q.set(c, f[c]);
    if (inicial.meta !== '') q.set('meta', inicial.meta);
    aplicar(q);
  }

  const categorias = dados?.categorias ?? [];
  const acreditacoes = dados?.acreditacoes ?? [];
  return (
    <div className="filter-panel">
      <form className="row g-2 align-items-end" role="search" aria-label="Filtros" onSubmit={filtrar}>
        <div className="col-6 col-md-2">
          <label className="form-label" htmlFor="ind-filtro-setor">
            Setor
          </label>
          <input
            id="ind-filtro-setor"
            type="text"
            className="form-control form-control-sm"
            value={rotuloSetor}
            readOnly
            title="Altere no seletor 'Setor em foco' no topo da página"
            aria-describedby="ind-filtro-setor-dica"
          />
          <span id="ind-filtro-setor-dica" className="visually-hidden">
            Altere no seletor &quot;Setor em foco&quot; no topo da página
          </span>
        </div>
        <div className="col-6 col-md-2">
          <label className="form-label" htmlFor="ind-filtro-periodicidade">
            Periodicidade
          </label>
          <select
            id="ind-filtro-periodicidade"
            className="form-select form-select-sm"
            value={PERIODICIDADES.some(([v]) => v === f.periodicidade) ? f.periodicidade : ''}
            onChange={campo('periodicidade')}
          >
            <option value="">Todas</option>
            {PERIODICIDADES.map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div className="col-6 col-md-2">
          <label className="form-label" htmlFor="ind-filtro-categoria">
            Categoria
          </label>
          <select
            id="ind-filtro-categoria"
            className="form-select form-select-sm"
            value={categorias.includes(f.categoria) ? f.categoria : ''}
            onChange={campo('categoria')}
          >
            <option value="">Todas</option>
            {categorias.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="col-6 col-md-2">
          <label className="form-label" htmlFor="ind-filtro-acreditacao">
            Acreditação
          </label>
          <select
            id="ind-filtro-acreditacao"
            className="form-select form-select-sm"
            value={acreditacoes.includes(f.acreditacao) ? f.acreditacao : ''}
            onChange={campo('acreditacao')}
          >
            <option value="">Todas</option>
            {acreditacoes.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
        <div className="col-6 col-md-2">
          <label className="form-label" htmlFor="ind-filtro-responsavel">
            Responsável
          </label>
          <select
            id="ind-filtro-responsavel"
            className="form-select form-select-sm"
            value={dados?.responsaveis.some((u) => String(u.id) === f.responsavel) ? f.responsavel : ''}
            onChange={campo('responsavel')}
          >
            <option value="">Todos</option>
            {(dados?.responsaveis ?? []).map((u) => (
              <option key={u.id} value={String(u.id)}>
                {u.nome}
              </option>
            ))}
          </select>
        </div>
        <div className="col-6 col-md-2">
          <label className="form-label" htmlFor="ind-filtro-busca">
            Buscar
          </label>
          <input
            id="ind-filtro-busca"
            type="text"
            className="form-control form-control-sm"
            placeholder="Nome ou descrição..."
            value={f.busca}
            onChange={campo('busca')}
          />
        </div>
        <div className="col-12 d-flex gap-2">
          <button type="submit" className="btn btn-outline-primary btn-sm">
            <i className="bi bi-search me-1" aria-hidden="true" />
            Filtrar
          </button>
          {temFiltro && (
            <Link to="/documentos/indicadores" className="btn btn-outline-secondary btn-sm">
              <i className="bi bi-x-lg me-1" aria-hidden="true" />
              Limpar
            </Link>
          )}
        </div>
      </form>
    </div>
  );
}

export function Indicadores() {
  const { pode } = useDocumentos();
  useTituloDaTela('Indicadores');
  const [params, setParams] = useSearchParams();
  const f = lerFiltros(params);
  const cliente = useQueryClient();
  const rotuloSetor = useRotuloDoSetor();
  const foco = useSetorEmFoco().data?.setorId ?? 0;
  const [removendo, setRemovendo] = useState<number | null>(null);

  const q = filtrosBase(f);
  if (f.meta !== '') q.set('meta', f.meta);
  const qs = q.toString();
  const lista = useQuery({
    queryKey: [...CHAVE_IND, 'lista', qs],
    queryFn: () =>
      api.get(`/documentos/indicadores${qs ? `?${qs}` : ''}`, Documentos.ListaIndicadoresResposta),
    enabled: pode('indicators.view'),
    placeholderData: keepPreviousData,
  });
  const atualizando = lista.isPlaceholderData;
  // web-03 da parte 1: o foco que o servidor aplicou manda no seletor do topo
  // (trocado em outra aba, a lista chega filtrada e o topo acompanha).
  useConferirFoco(lista.isPlaceholderData ? undefined : lista.data?.setorEmFocoId);

  if (!pode('indicators.view')) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;

  const temFiltro = filtrosBase(f).toString() !== '' || f.meta !== '';
  const dados = lista.data;
  const k = dados?.cartoes;

  async function remover(ind: Documentos.ItemListaIndicador) {
    if (!window.confirm('Remover este indicador e seus lançamentos?')) return;
    setRemovendo(ind.id);
    try {
      const r = await api.excluir(`/documentos/indicadores/${ind.id}`, Documentos.MensagemResposta);
      avisarDocumentos(r.tipo, r.mensagem);
    } catch (e) {
      avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : MI.erroRemover);
    } finally {
      setRemovendo(null);
      window.scrollTo(0, 0);
      await cliente.invalidateQueries({ queryKey: CHAVE });
    }
  }

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-graph-up me-2" aria-hidden="true" />
          Indicadores
        </h1>
        <div className="d-flex gap-2 flex-wrap">
          {pode('actions.view') && (
            <Link to="/documentos/planos-de-acao" className="btn btn-outline-secondary btn-sm">
              <i className="bi bi-list-check me-1" aria-hidden="true" />
              Planos de ação
            </Link>
          )}
          {pode('indicators.create') && (
            <>
              <Link to="/documentos/indicadores/modelos" className="btn btn-outline-primary btn-sm">
                <i className="bi bi-collection me-1" aria-hidden="true" />
                Criar a partir de modelo
              </Link>
              <Link to="/documentos/indicadores/novo" className="btn btn-primary btn-sm">
                <i className="bi bi-plus-lg me-1" aria-hidden="true" />
                Novo indicador
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Remontado a cada mudança da URL (voltar/avançar do navegador repõe os campos). */}
      <PainelDeFiltros
        key={params.toString()}
        inicial={f}
        dados={dados}
        rotuloSetor={rotuloSetor}
        temFiltro={temFiltro}
        aplicar={(novos) => {
          // "Filtrar" sem mudar nada: como o formulário GET do PHP, a lista é
          // lida de novo (o foco pode ter mudado em outra aba).
          if (novos.toString() === params.toString()) void lista.refetch();
          else setParams(novos);
        }}
      />

      {lista.isPending && (
        <div className="text-center text-muted py-5" role="status">
          <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
          Carregando…
        </div>
      )}
      {lista.isError && (
        <div className="card border-0 shadow-sm">
          <FalhaNaLista
            mensagem={
              lista.error instanceof ErroDaApi
                ? lista.error.message
                : 'Não foi possível carregar os indicadores.'
            }
            tentar={() => void lista.refetch()}
          />
        </div>
      )}

      {dados && k && (
        <div className={atualizando ? 'doc-lista-atualizando' : undefined} aria-busy={atualizando}>
          {atualizando && (
            <div className="text-muted small mb-2" role="status">
              <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
              Atualizando…
            </div>
          )}
          {/* ── Cartões de situação (clique para filtrar) ── */}
          <div className="row g-3 mb-4">
            <div className="col-6 col-md-3">
              <CartaoNumero
                icone="bi-graph-up"
                cor="primary"
                valor={k.total}
                rotulo={
                  <>
                    Total
                    {k.semDados > 0 && (
                      <>
                        {' '}
                        <small className="text-muted">({k.semDados} sem dados/meta)</small>
                      </>
                    )}
                  </>
                }
                para={urlDoCartao(f, '')}
                ativo={f.meta === ''}
              />
            </div>
            <div className="col-6 col-md-3">
              <CartaoNumero
                icone="bi-check-circle"
                cor="success"
                valor={k.naMeta}
                rotulo="Na meta"
                para={urlDoCartao(f, 'met')}
                ativo={f.meta === 'met'}
              />
            </div>
            <div className="col-6 col-md-3">
              <CartaoNumero
                icone="bi-x-circle"
                cor="danger"
                valor={k.foraDaMeta}
                rotulo="Fora da meta"
                para={urlDoCartao(f, 'missed')}
                ativo={f.meta === 'missed'}
              />
            </div>
            <div className="col-6 col-md-3">
              <CartaoNumero
                icone="bi-exclamation-triangle"
                cor="warning"
                valor={k.tolerancia}
                rotulo="Dentro da tolerância"
                para={urlDoCartao(f, 'tolerance')}
                ativo={f.meta === 'tolerance'}
              />
            </div>
          </div>

          {k.foraDaMeta > 0 && f.meta === '' ? (
            <div
              className="alert alert-danger py-2 small d-flex align-items-center gap-2 flex-wrap"
              role="status"
            >
              <i className="bi bi-exclamation-octagon" aria-hidden="true" />
              <span>
                <strong>{k.foraDaMeta}</strong> indicador(es) fora da meta no último lançamento.
              </span>
              <Link to={urlDoCartao(f, 'missed')} className="ms-auto btn btn-sm btn-outline-danger">
                Ver quais
              </Link>
            </div>
          ) : k.total > 0 && k.foraDaMeta === 0 && f.meta === '' ? (
            <div className="alert alert-success py-2 small" role="status">
              <i className="bi bi-check-circle me-1" aria-hidden="true" />
              Nenhum indicador fora da meta
              {k.tolerancia > 0 ? ` (${k.tolerancia} dentro da tolerância)` : ''}.
            </div>
          ) : null}

          {dados.limitada && (
            <div className="alert alert-info py-2 small" role="note">
              <i className="bi bi-info-circle me-1" aria-hidden="true" />
              {MI.listaLimitada(Documentos.TETOS_INDICADORES.indicadoresNaLista, dados.totalAntesDoTeto)}
            </div>
          )}
          {/* carga1-03: as séries mais longas foram cortadas no teto do pedido. */}
          {dados.limiteDasSeries !== null && (
            <div className="alert alert-info py-2 small" role="note">
              <i className="bi bi-info-circle me-1" aria-hidden="true" />
              {MI.seriesLimitadas(dados.limiteDasSeries)}
            </div>
          )}

          {dados.grupos.length === 0 ? (
            <div className="card border-0 shadow-sm">
              <div className="card-body text-center py-5">
                <i className="bi bi-graph-up display-1 text-muted" aria-hidden="true" />
                <p className="text-muted mt-2">
                  Nenhum indicador encontrado
                  {temFiltro ? ' para os filtros selecionados' : foco > 0 ? ' no setor em foco' : ''}.
                </p>
                {pode('indicators.create') && !temFiltro && (
                  <div className="d-flex gap-2 justify-content-center flex-wrap">
                    <Link to="/documentos/indicadores/modelos" className="btn btn-sm btn-outline-primary">
                      <i className="bi bi-collection me-1" aria-hidden="true" />
                      Criar a partir de modelo
                    </Link>
                    <Link to="/documentos/indicadores/novo" className="btn btn-sm btn-primary">
                      <i className="bi bi-plus-lg me-1" aria-hidden="true" />
                      Cadastrar indicador
                    </Link>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              <Graficos dados={dados} />
              {dados.grupos.map((g) => (
                <TabelaDaCategoria
                  key={g.categoria}
                  grupo={g}
                  limiteDasSeries={dados.limiteDasSeries}
                  removendo={removendo}
                  remover={(ind) => void remover(ind)}
                />
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}

function Graficos({ dados }: { dados: Documentos.ListaIndicadoresResposta }) {
  const k = dados.cartoes;
  const rotulos = ['Na meta', 'Dentro da tolerância', 'Fora da meta', 'Sem dados'];
  const valores = [k.naMeta, k.tolerancia, k.foraDaMeta, k.semDados];
  const geral = (t: Tema): ChartConfiguration => ({
    type: 'doughnut',
    data: {
      labels: rotulos,
      datasets: [{ data: valores, backgroundColor: [t.success, t.warning, t.danger, t.muted] }],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } },
  });
  const cats = dados.porCategoria;
  const porCategoria = (t: Tema): ChartConfiguration => ({
    type: 'bar',
    data: {
      labels: cats.map((c) => c.categoria),
      datasets: [
        { label: 'Na meta', data: cats.map((c) => c.naMeta), backgroundColor: t.success },
        { label: 'Tolerância', data: cats.map((c) => c.tolerancia), backgroundColor: t.warning },
        { label: 'Fora da meta', data: cats.map((c) => c.foraDaMeta), backgroundColor: t.danger },
        { label: 'Sem dados', data: cats.map((c) => c.semDados), backgroundColor: t.muted },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom' } },
      scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } },
    },
  });
  return (
    <div className="row g-3 mb-4">
      <div className="col-lg-4">
        <div className="card border-0 shadow-sm h-100">
          <div className="card-header bg-white fw-semibold">
            <h2 className="h6 mb-0 fw-semibold">
              <i className="bi bi-pie-chart me-1" aria-hidden="true" />
              Situação geral
            </h2>
          </div>
          <div className="card-body">
            <Grafico
              rotulo="Situação geral dos indicadores"
              altura="medio"
              montar={geral}
              tabela={{
                legenda: 'Situação geral dos indicadores',
                cabecalho: ['Situação', 'Indicadores'],
                linhas: rotulos.map((r, i) => [r, String(valores[i])]),
              }}
            />
          </div>
        </div>
      </div>
      <div className="col-lg-8">
        <div className="card border-0 shadow-sm h-100">
          <div className="card-header bg-white fw-semibold">
            <h2 className="h6 mb-0 fw-semibold">
              <i className="bi bi-bar-chart-steps me-1" aria-hidden="true" />
              Situação por categoria
            </h2>
          </div>
          <div className="card-body">
            <Grafico
              rotulo="Situação dos indicadores por categoria"
              altura="medio"
              montar={porCategoria}
              tabela={{
                legenda: 'Situação dos indicadores por categoria',
                cabecalho: ['Categoria', 'Na meta', 'Tolerância', 'Fora da meta', 'Sem dados'],
                linhas: cats.map((c) => [
                  c.categoria,
                  String(c.naMeta),
                  String(c.tolerancia),
                  String(c.foraDaMeta),
                  String(c.semDados),
                ]),
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function TabelaDaCategoria({
  grupo,
  limiteDasSeries,
  removendo,
  remover,
}: {
  grupo: Documentos.ListaIndicadoresResposta['grupos'][number];
  limiteDasSeries: number | null;
  removendo: number | null;
  remover: (ind: Documentos.ItemListaIndicador) => void;
}) {
  const { pode } = useDocumentos();
  return (
    <div className="card border-0 shadow-sm mb-3">
      <div className="card-header bg-white fw-semibold d-flex align-items-center flex-wrap gap-1">
        <h2 className="h6 mb-0 fw-semibold doc-quebra">
          <i className="bi bi-tag me-1" aria-hidden="true" />
          {grupo.categoria}
        </h2>
        <span className="badge bg-secondary ms-1">{grupo.itens.length}</span>
        {grupo.foraDaMeta > 0 && (
          <span className="badge bg-danger ms-2" title="Fora da meta">
            {grupo.foraDaMeta} fora da meta
          </span>
        )}
      </div>
      <div className="card-body p-0">
        <div className="table-responsive">
          <table className="table table-sm table-hover align-middle mb-0 tabela-empilhada">
            <caption className="visually-hidden">Indicadores: {grupo.categoria}</caption>
            <thead>
              <tr>
                <th scope="col" className="doc-col-indicador">
                  Indicador
                </th>
                <th scope="col">Setor</th>
                <th scope="col" className="text-center">
                  Período
                </th>
                <th scope="col" className="text-end">
                  Último
                </th>
                <th scope="col" className="text-end">
                  Meta
                </th>
                <th scope="col" className="text-center">
                  Status
                </th>
                <th scope="col" className="text-center">
                  Tendência
                </th>
                <th scope="col" className="doc-col-evolucao">
                  Evolução
                </th>
                <th scope="col" className="text-center">
                  N
                </th>
                <th scope="col" className="text-end">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody>
              {grupo.itens.map((ind) => (
                <tr key={ind.id}>
                  <td data-rotulo="Indicador">
                    <Link
                      to={`/documentos/indicadores/${ind.id}`}
                      className="text-decoration-none fw-semibold"
                    >
                      {ind.nome}
                    </Link>{' '}
                    {ind.acreditacao && (
                      <span className="badge bg-info doc-selo-acreditacao doc-selo-quebra">
                        {ind.acreditacao}
                      </span>
                    )}
                    {ind.responsavel && (
                      <div className="small text-muted">
                        <i className="bi bi-person me-1" aria-hidden="true" />
                        {ind.responsavel}
                      </div>
                    )}
                  </td>
                  <td className="small text-muted" data-rotulo="Setor">
                    {ind.setor || '—'}
                  </td>
                  <td className="text-center" data-rotulo="Período">
                    <span className="badge bg-light text-dark">{rotuloPeriodicidade(ind.periodicidade)}</span>
                  </td>
                  <td className="text-end fw-bold" data-rotulo="Último">
                    {ind.ultimoValor !== null ? (
                      num(ind.ultimoValor, ind.casas)
                    ) : (
                      <span className="text-muted">—</span>
                    )}{' '}
                    <small className="text-muted doc-quebra">{ind.unidade ?? ''}</small>
                    {ind.ultimaData && (
                      <div className="small text-muted fw-normal">{dataBr(ind.ultimaData)}</div>
                    )}
                  </td>
                  <td className="text-end text-muted" data-rotulo="Meta">
                    {ind.metaNumerica !== null ? num(ind.metaNumerica, ind.casas) : '—'}
                  </td>
                  <td className="text-center" data-rotulo="Status">
                    <PontoSituacao situacao={ind.situacao} />
                  </td>
                  <td className="text-center" data-rotulo="Tendência">
                    <SetaTendencia
                      tendencia={ind.tendencia}
                      recorte={
                        limiteDasSeries !== null && ind.lancamentos > limiteDasSeries ? limiteDasSeries : null
                      }
                    />
                  </td>
                  <td data-rotulo="Evolução">
                    <Sparkline valores={ind.sparkline} situacao={ind.situacao} casas={ind.casas} />
                  </td>
                  <td className="text-center text-muted small" data-rotulo="N">
                    {ind.lancamentos}
                  </td>
                  <td className="text-end text-nowrap acoes">
                    <Link
                      to={`/documentos/indicadores/${ind.id}`}
                      className="btn btn-outline-primary btn-action me-1"
                      title="Ver / análise"
                      aria-label={`Ver / análise: ${ind.nome}`}
                    >
                      <i className="bi bi-bar-chart" aria-hidden="true" />
                    </Link>
                    {pode('indicators.record') && (
                      <Link
                        to={`/documentos/indicadores/${ind.id}/lancamento`}
                        className="btn btn-outline-success btn-action me-1"
                        title="Lançar dados"
                        aria-label={`Lançar dados: ${ind.nome}`}
                      >
                        <i className="bi bi-plus-lg" aria-hidden="true" />
                      </Link>
                    )}
                    {pode('actions.view') && (
                      <Link
                        to={`/documentos/planos-de-acao?indicador=${ind.id}`}
                        className="btn btn-outline-secondary btn-action me-1"
                        title="Planos de ação"
                        aria-label={`Planos de ação: ${ind.nome}`}
                      >
                        <i className="bi bi-list-check" aria-hidden="true" />
                      </Link>
                    )}
                    {pode('indicators.edit') && (
                      <Link
                        to={`/documentos/indicadores/${ind.id}/editar`}
                        className="btn btn-outline-warning btn-action me-1"
                        title="Editar"
                        aria-label={`Editar ${ind.nome}`}
                      >
                        <i className="bi bi-pencil" aria-hidden="true" />
                      </Link>
                    )}
                    {pode('indicators.delete') && (
                      <button
                        type="button"
                        className="btn btn-outline-danger btn-action"
                        title="Remover"
                        aria-label={`Remover ${ind.nome}`}
                        disabled={removendo === ind.id}
                        onClick={() => remover(ind)}
                      >
                        <i className="bi bi-trash" aria-hidden="true" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
