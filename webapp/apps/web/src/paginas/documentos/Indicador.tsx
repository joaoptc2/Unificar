/**
 * Visualização e análise de um indicador — M/views/indicators/view.php
 * (DI35–DI43): cartões (último valor, média e desvio, mínimo e máximo,
 * % dentro da meta ou tendência) sobre a série inteira, o período anterior,
 * a configuração, o gráfico "Evolução" dos 200 mais recentes (com meta,
 * tolerância, benchmark e os limites de controle de 3σ), a "Distribuição" e
 * o "Histórico" com editar e remover lançamento.
 *
 * Do app (§4): "Por variável" alinha cada variável aos mesmos lançamentos do
 * gráfico, pela data (XI7); "Importar CSV" na própria tela (XI13; no PHP só
 * pela barra de endereço); cada gráfico com a tabela equivalente (XI3).
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChartConfiguration, ChartDataset } from 'chart.js';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { avisarDocumentos, VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { comAlfa, Grafico, type Tema } from '../../componentes/Grafico';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, M, PaginaDeErroDoModulo, dataBr, useDocumentos } from './comum';
import { CHAVE_IND, MI, SeloMeta, corPorFaixa, num, pct1 } from './indicadoresComum';

/** $type_labels da visualização: só as três do seletor; o resto, o valor cru. */
const PERIODICIDADE_NA_VISUALIZACAO: Record<string, string> = {
  daily: 'Diário',
  monthly: 'Mensal',
  yearly: 'Anual',
};

export function chaveDoIndicador(id: number) {
  return [...CHAVE_IND, 'detalhe', id] as const;
}

export function Indicador() {
  const { pode } = useDocumentos();
  const id = Number(useParams().id);
  const valido = Number.isInteger(id) && id > 0;
  const consulta = useQuery({
    queryKey: chaveDoIndicador(id),
    queryFn: () => api.get(`/documentos/indicadores/${id}`, Documentos.DetalheIndicador),
    enabled: valido && pode('indicators.view'),
    retry: false,
    // web1-01: a volta do foco não busca de novo (e uma busca que falhe mantém a tela).
    refetchOnWindowFocus: false,
  });
  useTituloDaTela(consulta.data?.indicador.nome);

  if (!pode('indicators.view')) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;
  if (!valido || (consulta.error instanceof ErroDaApi && consulta.error.status === 404)) {
    return (
      <VoltarComAviso
        documentos
        tipo="erro"
        texto={MI.indicadorNaoEncontrado}
        para="/documentos/indicadores"
      />
    );
  }
  if (consulta.isError && !consulta.data) return <FalhaAoCarregar erro={consulta.error} />;
  if (consulta.isPending) return <Carregando />;
  return <Detalhe dados={consulta.data} />;
}

function Detalhe({ dados }: { dados: Documentos.DetalheIndicador }) {
  const { pode } = useDocumentos();
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const ind = dados.indicador;
  const dec = ind.casas;
  const est = dados.analise.estatisticas;
  const tend = dados.analise.tendencia;
  const cmp = dados.analise.comparacao;
  const pctMeta = dados.analise.pctNaMeta;
  const situacao = dados.analise.situacao;
  const meta = ind.metaNumerica;
  const tol = Documentos.floatPhp(ind.tolerancia);
  const aqui = `/documentos/indicadores/${ind.id}`;

  async function removerIndicador() {
    if (!window.confirm('Remover este indicador e TODOS os seus dados?')) return;
    setOcupado('indicador');
    try {
      const r = await api.excluir(`/documentos/indicadores/${ind.id}`, Documentos.MensagemResposta);
      avisarDocumentos(r.tipo, r.mensagem, '/documentos/indicadores');
      await navegar('/documentos/indicadores');
      cliente.removeQueries({ queryKey: chaveDoIndicador(ind.id) });
      await cliente.invalidateQueries({ queryKey: CHAVE });
    } catch (e) {
      avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : MI.erroRemover);
      setOcupado(null);
      window.scrollTo(0, 0);
    }
  }

  async function removerLancamento(l: Documentos.LancamentoNoHistorico) {
    if (!window.confirm('Remover este lançamento?')) return;
    setOcupado(`lancamento-${l.id}`);
    try {
      const r = await api.excluir(
        `/documentos/indicadores/${ind.id}/lancamentos/${l.id}`,
        Documentos.MensagemResposta,
      );
      avisarDocumentos(r.tipo, r.mensagem, aqui);
    } catch (e) {
      avisarDocumentos('erro', e instanceof ErroDaApi ? e.message : MI.erroRemoverLancamento, aqui);
    } finally {
      setOcupado(null);
      window.scrollTo(0, 0);
      await cliente.invalidateQueries({ queryKey: CHAVE });
    }
  }

  const corPct = pctMeta !== null ? corPorFaixa(pctMeta) : null;
  const corTend = tend.direcao === 'up' ? 'success' : tend.direcao === 'down' ? 'danger' : 'secondary';

  return (
    <>
      <div className="page-header">
        <h1 className="doc-quebra">
          <i className="bi bi-bar-chart me-2" aria-hidden="true" />
          {ind.nome}
        </h1>
        <div className="d-flex gap-2 flex-wrap">
          {pode('indicators.record') && (
            <Link to={`${aqui}/lancamento`} className="btn btn-primary btn-sm">
              <i className="bi bi-plus-lg me-1" aria-hidden="true" />
              Lançar Dados
            </Link>
          )}
          {pode('indicators.import') && (
            <Link to={`${aqui}/importar`} className="btn btn-outline-primary btn-sm">
              <i className="bi bi-upload me-1" aria-hidden="true" />
              Importar CSV
            </Link>
          )}
          {dados.lancamentos.length > 0 && pode('indicators.export') && (
            <a
              href={`${PREFIXO_API}/documentos/indicadores/${ind.id}/exportar?formato=csv`}
              className="btn btn-outline-primary btn-sm"
            >
              <i className="bi bi-download me-1" aria-hidden="true" />
              CSV
            </a>
          )}
          {pode('indicators.edit') && (
            <Link to={`${aqui}/editar`} className="btn btn-warning btn-sm">
              <i className="bi bi-pencil me-1" aria-hidden="true" />
              Editar
            </Link>
          )}
          <Link to="/documentos/indicadores" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" />
            Voltar
          </Link>
        </div>
      </div>

      <p className="text-muted small mb-3">
        {PERIODICIDADE_NA_VISUALIZACAO[ind.periodicidade] ?? ind.periodicidade}
        {ind.categoria && (
          <>
            {' · '}
            <span className="badge bg-secondary doc-selo-quebra doc-quebra">{ind.categoria}</span>
          </>
        )}
        {ind.unidade && (
          <>
            {' · '}Unidade: <strong className="doc-quebra">{ind.unidade}</strong>
          </>
        )}
      </p>

      {dados.serieLimitada && (
        <div className="alert alert-info py-2 small" role="note">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />A série deste indicador é muito longa: os
          cartões e a análise usam os lançamentos mais recentes.
        </div>
      )}

      {/* ── KPIs ── */}
      {est.contagem > 0 && (
        <>
          <div className="row g-3 mb-4">
            <div className="col-6 col-md-3">
              <div className="card stat-card shadow-sm">
                <div className="card-body d-flex align-items-center">
                  <div className="stat-icon bg-primary-bg-opacity-10 text-primary me-3">
                    <i className="bi bi-speedometer2" aria-hidden="true" />
                  </div>
                  <div className="doc-cartao-texto">
                    <div className="stat-value text-primary">{num(est.ultimo, dec)}</div>
                    <div className="stat-label">Último valor</div>
                    {situacao && (
                      <span className="mt-1 d-inline-block">
                        <SeloMeta situacao={situacao} />
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="card stat-card shadow-sm">
                <div className="card-body d-flex align-items-center">
                  <div className="stat-icon bg-info-bg-opacity-10 text-info me-3">
                    <i className="bi bi-calculator" aria-hidden="true" />
                  </div>
                  <div className="doc-cartao-texto">
                    <div className="stat-value text-info">{num(est.media, dec)}</div>
                    <div className="stat-label">Média (n={est.contagem})</div>
                    <small className="text-muted">
                      <span aria-hidden="true">σ</span>
                      <span className="visually-hidden">Desvio padrão</span> {num(est.desvio, dec)}
                    </small>
                  </div>
                </div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="card stat-card shadow-sm">
                <div className="card-body d-flex align-items-center">
                  <div className="stat-icon bg-secondary-bg-opacity-10 text-secondary me-3">
                    <i className="bi bi-arrows-collapse" aria-hidden="true" />
                  </div>
                  <div className="doc-cartao-texto">
                    <div className="stat-value doc-valor-menor">
                      <span className="text-danger">{num(est.minimo, dec)}</span> —{' '}
                      <span className="text-success">{num(est.maximo, dec)}</span>
                    </div>
                    <div className="stat-label">Mín / Máx</div>
                  </div>
                </div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              {pctMeta !== null && corPct ? (
                <div className="card stat-card shadow-sm">
                  <div className="card-body d-flex align-items-center">
                    <div className={`stat-icon bg-${corPct}-bg-opacity-10 text-${corPct} me-3`}>
                      <i className="bi bi-bullseye" aria-hidden="true" />
                    </div>
                    <div className="doc-cartao-texto">
                      <div className={`stat-value text-${corPct}`}>{pct1(pctMeta)}%</div>
                      <div className="stat-label">Dentro da meta</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="card stat-card shadow-sm">
                  <div className="card-body d-flex align-items-center">
                    <div className={`stat-icon bg-${corTend}-bg-opacity-10 text-${corTend} me-3`}>
                      <i
                        className={`bi bi-${tend.direcao === 'up' ? 'arrow-up' : tend.direcao === 'down' ? 'arrow-down' : 'dash'}`}
                        aria-hidden="true"
                      />
                    </div>
                    <div className="doc-cartao-texto">
                      <div className="stat-value">{pct1(Math.abs(tend.variacaoPct))}%</div>
                      <div className="stat-label">
                        Tendência
                        <span className="visually-hidden">
                          :{' '}
                          {tend.direcao === 'up'
                            ? 'subindo'
                            : tend.direcao === 'down'
                              ? 'descendo'
                              : 'estável'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {cmp.anterior !== null && cmp.atual !== null && cmp.variacao !== null && (
            <div className={`alert alert-${cmp.variacao >= 0 ? 'success' : 'danger'} py-2 mb-4 small`}>
              <i className="bi bi-arrow-left-right me-2" aria-hidden="true" />
              <strong>Período anterior:</strong> {num(cmp.anterior, dec)} → {num(cmp.atual, dec)} (
              {cmp.variacao >= 0 ? '+' : ''}
              {num(cmp.variacao, dec)}
              {cmp.variacaoPct !== null && (
                <>
                  {' · '}
                  {cmp.variacaoPct >= 0 ? '+' : ''}
                  {pct1(cmp.variacaoPct)}%
                </>
              )}
              )
            </div>
          )}
        </>
      )}

      <div className="row g-3">
        {/* Esquerda: configuração */}
        <div className="col-lg-4">
          <div className="card border-0 shadow-sm mb-3">
            <div className="card-header bg-white fw-semibold">
              <h2 className="h6 mb-0 fw-semibold">
                <i className="bi bi-gear me-1" aria-hidden="true" />
                Configuração
              </h2>
            </div>
            <div className="card-body">
              <table className="table table-borderless table-sm mb-0 small doc-tabela-configuracao">
                <tbody>
                  <tr>
                    <th scope="row" className="text-muted">
                      Meta
                    </th>
                    <td>
                      {meta !== null ? (
                        <>
                          {num(meta, dec)} {ind.unidade}
                          {tol > 0 && <> (± {num(tol, 2)})</>}
                          <br />
                          <small className="text-muted">
                            {Documentos.ROTULOS_DIRECAO[ind.direcao] ?? ''}
                          </small>
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                  </tr>
                  {ind.referencia !== null && (
                    <tr>
                      <th scope="row" className="text-muted">
                        Benchmark
                      </th>
                      <td>
                        {num(ind.referencia, dec)} {ind.unidade}
                        {ind.fonteReferencia && (
                          <>
                            <br />
                            <small className="text-muted">{ind.fonteReferencia}</small>
                          </>
                        )}
                      </td>
                    </tr>
                  )}
                  {ind.acreditacao && (
                    <tr>
                      <th scope="row" className="text-muted">
                        Acreditação
                      </th>
                      <td>
                        {ind.acreditacao.split(',').map((a, i) => (
                          <span key={i} className="badge bg-info doc-selo-pequeno me-1 doc-selo-quebra">
                            {a.trim()}
                          </span>
                        ))}
                      </td>
                    </tr>
                  )}
                  {ind.formula && (
                    <tr>
                      <th scope="row" className="text-muted">
                        Fórmula
                      </th>
                      <td className="doc-quebra">
                        <code>{ind.formula}</code>
                      </td>
                    </tr>
                  )}
                  {dados.variaveis.length > 0 && (
                    <tr>
                      <th scope="row" className="text-muted">
                        Variáveis
                      </th>
                      <td>
                        {dados.variaveis.map((v) => (
                          <div key={v.id} className="doc-quebra">
                            <span className="badge bg-light text-dark font-monospace">{v.codigo}</span>{' '}
                            {v.rotulo} {v.unidade && <small className="text-muted">({v.unidade})</small>}
                          </div>
                        ))}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <th scope="row" className="text-muted">
                      Cadastrado por
                    </th>
                    <td>{ind.cadastradoPor ?? '—'}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {ind.descricao && (
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <h2 className="h6 mb-0 fw-semibold">
                  <i className="bi bi-info-circle me-1" aria-hidden="true" />
                  Descrição
                </h2>
              </div>
              <div className="card-body">
                <p className="mb-0 small doc-observacoes-completas">{ind.descricao}</p>
              </div>
            </div>
          )}

          {pode('indicators.delete') && (
            <div className="card border-0 shadow-sm">
              <div className="card-body">
                <button
                  type="button"
                  className="btn btn-outline-danger btn-sm w-100"
                  disabled={ocupado !== null}
                  onClick={() => void removerIndicador()}
                >
                  <i className="bi bi-trash me-1" aria-hidden="true" />
                  Remover Indicador
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Direita: gráfico + tabela */}
        <div className="col-lg-8">
          <Evolucao dados={dados} />

          {est.contagem >= 5 && <Distribuicao dados={dados} />}

          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center gap-2">
              <h2 className="h6 mb-0 fw-semibold">
                <i className="bi bi-table me-1" aria-hidden="true" />
                Histórico
              </h2>
              <span className="badge bg-primary">{dados.lancamentos.length} registros</span>
            </div>
            <div className="card-body p-0">
              {dados.lancamentos.length === 0 ? (
                <p className="text-muted text-center py-4 mb-0">Nenhum dado lançado.</p>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-hover mb-0 tabela-empilhada">
                    <caption className="visually-hidden">Histórico de lançamentos</caption>
                    <thead>
                      <tr>
                        <th scope="col">Data</th>
                        <th scope="col" className="text-end">
                          Valor
                        </th>
                        {dados.variaveis.map((v) => (
                          <th scope="col" key={v.id} className="text-end">
                            {v.codigo}
                          </th>
                        ))}
                        <th scope="col">Status</th>
                        <th scope="col">Por</th>
                        <th scope="col" className="text-end">
                          Ações
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {dados.lancamentos.map((l) => (
                        <tr key={l.id}>
                          <td data-rotulo="Data">{dataBr(l.data)}</td>
                          <td className="fw-bold text-end" data-rotulo="Valor">
                            {num(l.valor, dec)}
                          </td>
                          {dados.variaveis.map((v) => {
                            const vv = l.variaveis[v.codigo];
                            return (
                              <td key={v.id} className="text-end small text-muted" data-rotulo={v.codigo}>
                                {vv !== undefined ? num(vv, 2) : '—'}
                              </td>
                            );
                          })}
                          <td data-rotulo="Status">
                            {l.situacao ? <SeloMeta situacao={l.situacao} curto /> : '—'}
                          </td>
                          <td className="small" data-rotulo="Por">
                            {l.porNome ?? '—'}
                          </td>
                          <td className="text-end text-nowrap acoes">
                            {pode('indicators.record') && (
                              <>
                                <Link
                                  to={`${aqui}/lancamento?lancamento=${l.id}`}
                                  className="btn btn-outline-warning btn-action me-1"
                                  title="Editar"
                                  aria-label={`Editar o lançamento de ${dataBr(l.data)}`}
                                >
                                  <i className="bi bi-pencil" aria-hidden="true" />
                                </Link>
                                <button
                                  type="button"
                                  className="btn btn-outline-danger btn-action"
                                  title="Remover"
                                  aria-label={`Remover o lançamento de ${dataBr(l.data)}`}
                                  disabled={ocupado !== null}
                                  onClick={() => void removerLancamento(l)}
                                >
                                  <i className="bi bi-trash" aria-hidden="true" />
                                </button>
                              </>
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
        </div>
      </div>
    </>
  );
}

/** Os pontos do gráfico: os 200 mais recentes, do mais antigo ao mais novo (array_reverse do PHP). */
function pontosDoGrafico(dados: Documentos.DetalheIndicador) {
  const linhas = [...dados.lancamentos].reverse();
  return {
    linhas,
    rotulos: linhas.map((l) => dataBr(l.data)),
    valores: linhas.map((l) => Documentos.floatPhp(l.valor)),
  };
}

/** Média e limites de controle (±3σ, desvio amostral) dos pontos do gráfico, com 3 ou mais pontos. */
function controle(valores: number[]) {
  if (valores.length < 3) return null;
  const media = valores.reduce((a, b) => a + b, 0) / valores.length;
  const variancia = valores.reduce((a, v) => a + (v - media) * (v - media), 0) / (valores.length - 1);
  const dp = Math.sqrt(variancia);
  return { media, lsc: media + 3 * dp, lic: media - 3 * dp };
}

function Evolucao({ dados }: { dados: Documentos.DetalheIndicador }) {
  const [modo, setModo] = useState<'resultado' | 'variaveis'>('resultado');
  const ind = dados.indicador;
  const dec = ind.casas;
  const unidade = ind.unidade ?? '';
  const temVariaveis = dados.variaveis.length > 0;
  if (dados.lancamentos.length === 0) {
    return (
      <div className="card border-0 shadow-sm mb-3">
        <div className="card-header bg-white fw-semibold">
          <h2 className="h6 mb-0 fw-semibold">
            <i className="bi bi-graph-up me-1" aria-hidden="true" />
            Evolução
          </h2>
        </div>
        <div className="card-body">
          <p className="text-muted text-center py-4 mb-0">Nenhum dado lançado ainda.</p>
        </div>
      </div>
    );
  }
  const { linhas, rotulos, valores } = pontosDoGrafico(dados);
  const meta = ind.metaNumerica !== null ? Documentos.floatPhp(ind.metaNumerica) : null;
  const tol = Documentos.floatPhp(ind.tolerancia);
  const bench = ind.referencia !== null ? Documentos.floatPhp(ind.referencia) : null;
  const spc = controle(valores);
  const constante = (v: number) => rotulos.map(() => v);

  function resultado(t: Tema): ChartDataset<'line' | 'bar', (number | null)[]>[] {
    const ds: ChartDataset<'line' | 'bar', (number | null)[]>[] = [
      {
        label: 'Valor',
        data: valores,
        borderColor: t.primary,
        backgroundColor: ind.tipoGrafico === 'area' ? comAlfa(t.primary, 0.15) : comAlfa(t.primary, 0.5),
        fill: ind.tipoGrafico === 'area',
        tension: 0.3,
        pointRadius: 4,
        pointBackgroundColor: valores.map((v) =>
          spc && (v > spc.lsc || v < spc.lic) ? t.danger : t.primary,
        ),
      },
    ];
    const linha = (rotulo: string, v: number, cor: string, tracejado: number[], largura?: number) =>
      ({
        label: rotulo,
        data: constante(v),
        borderColor: cor,
        borderDash: tracejado,
        ...(largura !== undefined ? { borderWidth: largura } : {}),
        pointRadius: 0,
        fill: false,
        type: 'line',
      }) as ChartDataset<'line' | 'bar', (number | null)[]>;
    if (meta !== null) {
      ds.push(linha('Meta', meta, t.danger, [6, 4]));
      if (tol > 0) {
        ds.push(linha('Meta+tol', meta + tol, comAlfa(t.danger, 0.25), [2, 3]));
        ds.push(linha('Meta-tol', meta - tol, comAlfa(t.danger, 0.25), [2, 3]));
      }
    }
    if (bench !== null) ds.push(linha('Benchmark', bench, t.info, [8, 4], 1.5));
    if (spc) {
      ds.push(linha('Média', spc.media, t.muted, [3, 3], 1));
      ds.push(linha('LSC (3σ)', spc.lsc, comAlfa(t.danger, 0.3), [2, 2], 1));
      ds.push(linha('LIC (3σ)', spc.lic, comAlfa(t.danger, 0.3), [2, 2], 1));
    }
    return ds;
  }

  /** XI7: cada variável nos mesmos lançamentos do gráfico, pela data; sem valor, lacuna. */
  const seriesDasVariaveis = dados.variaveis.map((v) => ({
    v,
    pontos: linhas.map((l) => {
      const x = l.variaveis[v.codigo];
      return x === undefined ? null : Documentos.floatPhp(x);
    }),
  }));
  function porVariavel(t: Tema): ChartDataset<'line' | 'bar', (number | null)[]>[] {
    return seriesDasVariaveis.map(({ v, pontos }, i) => ({
      label: `${v.rotulo} (${v.codigo})`,
      data: pontos,
      borderColor: t.paleta[i % t.paleta.length],
      tension: 0.3,
      fill: false,
      type: 'line',
    }));
  }

  const montar = (t: Tema): ChartConfiguration => ({
    type: ind.tipoGrafico === 'bar' ? 'bar' : 'line',
    data: { labels: rotulos, datasets: modo === 'variaveis' ? porVariavel(t) : resultado(t) },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top' },
        tooltip: {
          callbacks: {
            label: (ctx: { dataset: { label?: string }; parsed: { y: number | null } }) =>
              `${ctx.dataset.label ?? ''}: ${Number(ctx.parsed.y).toFixed(dec)}${unidade ? ` ${unidade}` : ''}`,
          },
        },
      },
      scales: {
        y: { beginAtZero: false, title: { display: !!unidade, text: unidade } },
        x: { title: { display: true, text: 'Período' } },
      },
    },
  });

  const referencias = [
    meta !== null ? `meta ${num(meta, dec)}${tol > 0 ? ` (± ${num(tol, 2)})` : ''}` : null,
    bench !== null ? `benchmark ${num(bench, dec)}` : null,
    spc ? `média ${num(spc.media, dec)}, LSC ${num(spc.lsc, dec)}, LIC ${num(spc.lic, dec)}` : null,
  ].filter((x): x is string => x !== null);
  const tabela =
    modo === 'variaveis'
      ? {
          legenda: `Evolução por variável: ${ind.nome}`,
          cabecalho: ['Data', ...dados.variaveis.map((v) => `${v.rotulo} (${v.codigo})`)],
          linhas: rotulos.map((r, i) => [
            r,
            ...seriesDasVariaveis.map(({ pontos }) => {
              const p = pontos[i];
              return p === null || p === undefined ? '—' : num(p, 2);
            }),
          ]),
        }
      : {
          legenda: `Evolução: ${ind.nome}${unidade ? ` (${unidade})` : ''}${referencias.length ? ` — ${referencias.join('; ')}` : ''}`,
          cabecalho: ['Data', 'Valor'],
          linhas: rotulos.map((r, i) => [r, num(valores[i], dec)]),
        };

  return (
    <div className="card border-0 shadow-sm mb-3">
      <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center gap-2 flex-wrap">
        <h2 className="h6 mb-0 fw-semibold">
          <i className="bi bi-graph-up me-1" aria-hidden="true" />
          Evolução
        </h2>
        {temVariaveis && (
          <div className="btn-group btn-group-sm" role="group" aria-label="Mostrar no gráfico">
            <input
              type="radio"
              className="btn-check"
              name="modoDoGrafico"
              id="cm_result"
              checked={modo === 'resultado'}
              onChange={() => setModo('resultado')}
            />
            <label className="btn btn-outline-primary" htmlFor="cm_result">
              Resultado
            </label>
            <input
              type="radio"
              className="btn-check"
              name="modoDoGrafico"
              id="cm_vars"
              checked={modo === 'variaveis'}
              onChange={() => setModo('variaveis')}
            />
            <label className="btn btn-outline-primary" htmlFor="cm_vars">
              Por variável
            </label>
          </div>
        )}
      </div>
      <div className="card-body">
        <Grafico
          rotulo={`Evolução de ${ind.nome}`}
          altura="alto"
          montar={montar}
          tabela={tabela}
          versao={`${modo}|${ind.tipoGrafico}`}
        />
      </div>
    </div>
  );
}

function Distribuicao({ dados }: { dados: Documentos.DetalheIndicador }) {
  const dec = dados.indicador.casas;
  const { valores } = pontosDoGrafico(dados);
  if (valores.length < 5) return null;
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  const faixas = Math.min(10, Math.ceil(Math.sqrt(valores.length)));
  const largura = (max - min) / faixas || 1;
  const contagens = Array<number>(faixas).fill(0);
  const rotulos: string[] = [];
  for (let b = 0; b < faixas; b++)
    rotulos.push(`${(min + b * largura).toFixed(dec)}–${(min + (b + 1) * largura).toFixed(dec)}`);
  for (const v of valores) {
    let i = Math.min(faixas - 1, Math.floor((v - min) / largura));
    if (i < 0) i = 0;
    contagens[i]!++;
  }
  const montar = (t: Tema): ChartConfiguration => ({
    type: 'bar',
    data: {
      labels: rotulos,
      datasets: [
        {
          label: 'Frequência',
          data: contagens,
          backgroundColor: comAlfa(t.primary, 0.3),
          borderColor: t.primary,
          borderWidth: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
    },
  });
  return (
    <div className="card border-0 shadow-sm mb-3">
      <div className="card-header bg-white fw-semibold">
        <h2 className="h6 mb-0 fw-semibold">
          <i className="bi bi-bar-chart me-1" aria-hidden="true" />
          Distribuição
        </h2>
      </div>
      <div className="card-body">
        <Grafico
          rotulo={`Distribuição dos valores de ${dados.indicador.nome}`}
          altura="baixo"
          montar={montar}
          tabela={{
            legenda: `Distribuição dos valores de ${dados.indicador.nome}`,
            cabecalho: ['Faixa', 'Frequência'],
            linhas: rotulos.map((r, i) => [r, String(contagens[i])]),
          }}
        />
      </div>
    </div>
  );
}
