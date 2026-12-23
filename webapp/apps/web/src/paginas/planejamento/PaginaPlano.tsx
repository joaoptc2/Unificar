/**
 * Página do plano — pages/plans.php:376-610 (PL32 a PL44): cabeçalho com os
 * botões de cada permissão, o resumo (progresso geral, ações concluídas,
 * atrasados, ativar/concluir), a descrição e as três abas sem recarregar:
 * Árvore de itens, Tabela 5W2H e Gantt. A árvore escreve pela API; depois de
 * cada escrita a página relê o plano (a tabela e o Gantt do PHP só mudavam
 * ao recarregar — aqui ficam em dia).
 */
import { useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar, PaginaDeErro } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { ArvoreDoPlano, emPreOrdem } from './ArvoreDoPlano';
import {
  AvisoDeCanto,
  dataBr,
  M,
  mensagemDoErro,
  moeda,
  periodo,
  quando,
  SeloPrioridade,
  SeloStatus,
  SeloTipoItem,
  SemPermissao,
  useAcaoComAviso,
  usePlanejamento,
} from './comum';

type Aba = 'arvore' | 'tabela' | 'gantt';
const ABAS: { id: Aba; rotulo: string; icone: string }[] = [
  { id: 'arvore', rotulo: 'Árvore de itens', icone: 'bi-diagram-2' },
  { id: 'tabela', rotulo: 'Tabela 5W2H', icone: 'bi-table' },
  { id: 'gantt', rotulo: 'Gantt', icone: 'bi-bar-chart-steps' },
];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export function PaginaPlano() {
  const { id } = useParams();
  const { pode } = usePlanejamento();
  const consulta = useQuery({
    queryKey: ['planejamento', 'plano', id],
    queryFn: () => api.get(`/planejamento/planos/${id}`, Planejamento.DetalhePlanoResposta),
    enabled: pode('plans.view'),
    retry: false,
  });
  useTituloDaTela(consulta.data?.plano.titulo ?? 'Plano');
  if (!pode('plans.view')) return <SemPermissao />;
  if (consulta.isPending) return <Carregando />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return <PaginaDeErro status={404} mensagem={M.planoNaoEncontrado} />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  return <Conteudo d={consulta.data} />;
}

function Conteudo({ d }: { d: Planejamento.DetalhePlanoResposta }) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const { executar, ocupado } = useAcaoComAviso();
  const [aba, setAba] = useState<Aba>('arvore');
  const [progresso, setProgresso] = useState<number | null>(null);
  const p = d.plano;
  const pd = d.pode;
  const prog = progresso ?? p.progresso;
  const arquivado = p.status === 'archived';
  const base = `/planejamento/planos/${p.id}`;

  function aoMudar(r: Planejamento.RespostaItens) {
    setProgresso(r.progresso);
    void cliente.invalidateQueries({ queryKey: ['planejamento', 'plano', String(p.id)] });
  }

  async function excluir() {
    if (!window.confirm(M.confirmarExcluirPlano)) return;
    try {
      const r = await api.excluir(base, Planejamento.AvisoResposta);
      avisar(r.tipo, r.mensagem, '/planejamento/planos');
      // Só marca como velhas: buscar já pediria o plano excluído (404) antes de sair da tela.
      await cliente.invalidateQueries({ queryKey: ['planejamento'], refetchType: 'none' });
      await navegar('/planejamento/planos');
    } catch (e) {
      avisar('erro', mensagemDoErro(e));
    }
  }

  function acao(caminho: string, corpo?: unknown) {
    void executar(async () => {
      const r = await api.post(`${base}/${caminho}`, Planejamento.AvisoResposta, corpo);
      await cliente.invalidateQueries({ queryKey: ['planejamento'] });
      return r;
    }, base);
  }

  // As abas do Bootstrap pelo teclado: setas trocam de aba (padrão WAI-ARIA).
  function teclaNaAba(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const n = (i + (e.key === 'ArrowRight' ? 1 : ABAS.length - 1)) % ABAS.length;
    setAba(ABAS[n]!.id);
    document.getElementById(`aba-${ABAS[n]!.id}`)?.focus();
  }

  const r = d.resumo;
  const quem = p.responsavel;
  const per = periodo(p.inicio, p.fim);

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div>
          <h1 className="h4 mb-1">
            <i className="bi bi-clipboard2-check me-2" aria-hidden="true" />
            {p.titulo}
          </h1>
          <div className="small text-muted">
            <span className="badge text-bg-light border">{Planejamento.ROTULOS_TIPO_PLANO[p.tipo]}</span>{' '}
            <SeloStatus status={p.status} />
            {p.setor && (
              <>
                {' '}
                · <i className="bi bi-building" aria-hidden="true" /> {p.setor}
              </>
            )}
            {quem && (
              <>
                {' '}
                · <i className="bi bi-person" aria-hidden="true" /> {quem}
              </>
            )}
            {(p.inicio || p.fim) && (
              <>
                {' '}
                · <i className="bi bi-calendar3" aria-hidden="true" /> {per}
              </>
            )}
          </div>
        </div>
        <div className="d-flex flex-wrap gap-2">
          {pd.exportar && (
            <Link className="btn btn-outline-secondary btn-sm" target="_blank" to={`${base}/papel`}>
              <i className="bi bi-printer me-1" aria-hidden="true" />
              Imprimir / PDF
            </Link>
          )}
          {pd.criarQuadro && (
            <Link
              className="btn btn-outline-secondary btn-sm"
              to={`/planejamento/quadros/novo?plano=${p.id}`}
            >
              <i className="bi bi-kanban me-1" aria-hidden="true" />
              Quadro deste plano
            </Link>
          )}
          {pd.criarDiagrama && (
            <Link
              className="btn btn-outline-secondary btn-sm"
              to={`/planejamento/diagramas/novo?plano=${p.id}`}
            >
              <i className="bi bi-diagram-3 me-1" aria-hidden="true" />
              Diagrama deste plano
            </Link>
          )}
          {pd.editarDados && (
            <Link className="btn btn-outline-primary btn-sm" to={`${base}/editar`}>
              <i className="bi bi-pencil me-1" aria-hidden="true" />
              Editar dados
            </Link>
          )}
          {pd.arquivarExcluir && (
            <>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                disabled={ocupado}
                onClick={() => acao(arquivado ? 'desarquivar' : 'arquivar')}
              >
                <i className="bi bi-archive me-1" aria-hidden="true" />
                {arquivado ? 'Desarquivar' : 'Arquivar'}
              </button>
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                aria-label="Excluir plano"
                title="Excluir plano"
                onClick={() => void excluir()}
              >
                <i className="bi bi-trash" aria-hidden="true" />
              </button>
            </>
          )}
          <Link className="btn btn-outline-secondary btn-sm" to="/planejamento/planos">
            Voltar
          </Link>
        </div>
      </div>

      <div className="row g-3 mb-3">
        <div className="col-12 col-lg-5">
          <div className="card h-100">
            <div className="card-body">
              <div className="d-flex justify-content-between small mb-1">
                <span>Progresso geral</span>
                <strong data-teste="progresso-do-plano">{prog}%</strong>
              </div>
              <div
                className="progress"
                style={{ height: '12px' }}
                role="progressbar"
                aria-label="Progresso geral"
                aria-valuenow={prog}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="progress-bar bg-success" style={{ width: `${prog}%` }} />
              </div>
              <div className="small text-muted mt-2">
                Média das ações ponderada pela prioridade. Ações concluídas:{' '}
                <span>
                  {r.acoesFeitas}/{r.acoesTotal}
                </span>
                {r.atrasados > 0 && (
                  <>
                    {' '}
                    ·{' '}
                    <span className="text-danger">
                      <i className="bi bi-exclamation-circle" aria-hidden="true" /> {r.atrasados} atrasado(s)
                    </span>
                  </>
                )}
              </div>
              {pd.editar && p.status !== 'completed' && (
                <div className="mt-2 d-flex gap-2 align-items-center">
                  {p.status === 'draft' ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-primary"
                      disabled={ocupado}
                      onClick={() => acao('status', { status: 'active' })}
                    >
                      <i className="bi bi-play me-1" aria-hidden="true" />
                      Ativar plano
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-success"
                      disabled={ocupado}
                      onClick={() => acao('status', { status: 'completed' })}
                    >
                      <i className="bi bi-check2-all me-1" aria-hidden="true" />
                      Marcar plano como concluído
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="col-12 col-lg-7">
          <div className="card h-100">
            <div className="card-body">
              {p.descricao ? (
                <>
                  <div className="small text-muted mb-1">Descrição</div>
                  <div className="plan-desc" style={{ whiteSpace: 'pre-line' }}>
                    {p.descricao}
                  </div>
                </>
              ) : (
                <div className="text-muted small">
                  Sem descrição. {pd.editarDados && <Link to={`${base}/editar`}>Adicionar</Link>}
                </div>
              )}
              {arquivado && (
                <div className="alert alert-secondary py-1 px-2 small mt-2 mb-0">
                  <i className="bi bi-archive me-1" aria-hidden="true" />
                  {M.planoSomenteLeitura}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="nav nav-tabs mb-3" role="tablist" aria-label="Visões do plano">
        {ABAS.map((a, i) => (
          <button
            key={a.id}
            id={`aba-${a.id}`}
            type="button"
            role="tab"
            className={`nav-link${aba === a.id ? ' active' : ''}`}
            aria-selected={aba === a.id}
            aria-controls={`painel-${a.id}`}
            tabIndex={aba === a.id ? 0 : -1}
            onClick={() => setAba(a.id)}
            onKeyDown={(e) => teclaNaAba(e, i)}
          >
            <i className={`bi ${a.icone} me-1`} aria-hidden="true" />
            {a.rotulo}
          </button>
        ))}
      </div>

      <div id="painel-arvore" role="tabpanel" aria-labelledby="aba-arvore" hidden={aba !== 'arvore'}>
        <ArvoreDoPlano planoId={p.id} itensIniciais={d.itens} podeEditar={pd.editar} aoMudar={aoMudar} />
      </div>
      <div id="painel-tabela" role="tabpanel" aria-labelledby="aba-tabela" hidden={aba !== 'tabela'}>
        <Tabela5W2H itens={d.itens} hoje={d.hoje} />
      </div>
      <div id="painel-gantt" role="tabpanel" aria-labelledby="aba-gantt" hidden={aba !== 'gantt'}>
        <Gantt gantt={d.gantt} />
      </div>
      <AvisoDeCanto />
    </>
  );
}

/** A tabela 5W2H em pré-ordem (plans.php:520-552, PL42). */
/**
 * A linha "Hoje" do Gantt, dentro de cada trilha (cabeçalho e linhas), na mesma escala das barras
 * (web2-01). O PHP (plans.php:598) e a 1ª versão daqui a punham no contêiner que rola, com o
 * 100% da parte VISÍVEL: quando a trilha passava da largura da tela (celular, planos longos),
 * a linha caía meses antes de hoje.
 */
function MarcaHoje({ hoje, titulo = false }: { hoje: number | null; titulo?: boolean }) {
  if (hoje === null) return null;
  return (
    <div
      className="plan-gantt-today"
      data-teste={titulo ? 'gantt-hoje' : undefined}
      style={{ left: `${hoje}%` }}
      title={titulo ? 'Hoje' : undefined}
      aria-hidden="true"
    />
  );
}

function Tabela5W2H({ itens, hoje }: { itens: Planejamento.ItemPlano[]; hoje: string }) {
  const lista = emPreOrdem(itens);
  return (
    <div className="card">
      <div className="table-responsive">
        <table className="table table-hover table-sm align-middle mb-0 plan-5w2h">
          <thead>
            <tr>
              <th>O quê</th>
              <th>Por quê</th>
              <th>Onde</th>
              <th>Quando</th>
              <th>Quem</th>
              <th>Como</th>
              <th className="text-end">Quanto</th>
              <th>Prior.</th>
              <th>Status</th>
              <th style={{ minWidth: '90px' }}>Progresso</th>
            </tr>
          </thead>
          <tbody>
            {lista.length === 0 && (
              <tr>
                <td colSpan={10} className="text-center text-muted py-4">
                  {M.nenhumItem}
                </td>
              </tr>
            )}
            {lista.map((it) => {
              const cont = it.tipo === 'objective' || it.tipo === 'goal';
              const atrasado =
                it.status !== 'done' && it.status !== 'cancelled' && it.prazo !== null && it.prazo < hoje;
              return (
                <tr key={it.id} className={cont ? 'table-light fw-semibold' : ''}>
                  <td style={{ paddingLeft: `${8 + it.profundidade * 18}px` }}>
                    <SeloTipoItem tipo={it.tipo} /> {it.titulo}
                    {it.indicador && (
                      <div className="small text-muted fw-normal">Indicador: {it.indicador}</div>
                    )}
                  </td>
                  <td className="small fw-normal" style={{ whiteSpace: 'pre-line' }}>
                    {it.descricao}
                  </td>
                  <td className="small fw-normal">{it.onde}</td>
                  <td className={`small text-nowrap fw-normal ${atrasado ? 'text-danger' : ''}`}>
                    {quando(it.inicio, it.prazo)}
                  </td>
                  <td className="small fw-normal">{it.responsavelRotulo}</td>
                  <td className="small fw-normal" style={{ whiteSpace: 'pre-line' }}>
                    {it.como}
                  </td>
                  <td className="small text-end text-nowrap fw-normal">
                    {it.custo !== null ? moeda(it.custo) : ''}
                  </td>
                  <td>
                    <SeloPrioridade prioridade={it.prioridade} />
                  </td>
                  <td>
                    <SeloStatus status={it.status} />
                  </td>
                  <td>
                    <div className="progress" style={{ height: '8px' }} aria-hidden="true">
                      <div
                        className={`progress-bar ${it.status === 'done' ? 'bg-success' : ''}`}
                        style={{ width: `${it.progresso}%` }}
                      />
                    </div>
                    <div className="small text-muted">{it.progresso}%</div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const COR_BARRA: Record<Planejamento.BarraGantt['classe'], string> = {
  concluido: 'bg-success',
  atrasado: 'bg-danger',
  cancelado: 'bg-secondary',
  andamento: 'bg-primary',
};

/** O cronograma (plans.php:556-604, PL43–PL44): as contas vêm da API. */
function Gantt({ gantt }: { gantt: Planejamento.GanttPlano }) {
  return (
    <div className="card">
      <div className="card-header">
        <i className="bi bi-bar-chart-steps me-1" aria-hidden="true" />
        Cronograma (barras por mês)
      </div>
      <div className="card-body">
        {!gantt || gantt.barras.length === 0 ? (
          <p className="text-muted mb-0">{M.semDatasGantt}</p>
        ) : (
          <>
            <div className="plan-gantt" role="table" aria-label="Cronograma">
              <div className="plan-gantt-row plan-gantt-head" role="row">
                <div className="plan-gantt-label" role="columnheader">
                  <span className="visually-hidden">Item</span>
                </div>
                <div className="plan-gantt-track" role="columnheader">
                  {gantt.meses.map((m) => (
                    <div className="plan-gantt-month" style={{ width: `${m.largura}%` }} key={m.mes}>
                      {MESES[Number(m.mes.slice(5, 7)) - 1]}/{m.mes.slice(2, 4)}
                    </div>
                  ))}
                  <MarcaHoje hoje={gantt.hoje} titulo />
                </div>
              </div>
              {gantt.barras.map((b) => {
                const dica = `${dataBr(b.inicio)} – ${dataBr(b.fim)} · ${b.progresso}%`;
                return (
                  <div className="plan-gantt-row" role="row" key={b.itemId}>
                    <div
                      className="plan-gantt-label"
                      role="cell"
                      style={{ paddingLeft: `${6 + b.profundidade * 12}px` }}
                      title={b.titulo}
                    >
                      <SeloTipoItem tipo={b.tipo} curto /> {b.titulo}
                    </div>
                    <div className="plan-gantt-track" role="cell" aria-label={dica}>
                      {gantt.meses.map((m) => (
                        <div className="plan-gantt-month" style={{ width: `${m.largura}%` }} key={m.mes} />
                      ))}
                      <div
                        className={`plan-gantt-bar ${COR_BARRA[b.classe]}`}
                        style={{ left: `${b.esquerda}%`, width: `${b.largura}%` }}
                        title={dica}
                      >
                        <span style={{ width: `${b.progresso}%` }} />
                      </div>
                      <MarcaHoje hoje={gantt.hoje} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="small text-muted mt-2">
              <span className="badge bg-primary">&nbsp;</span> em andamento ·{' '}
              <span className="badge bg-success">&nbsp;</span> concluído ·{' '}
              <span className="badge bg-danger">&nbsp;</span> atrasado ·{' '}
              <span className="badge bg-secondary">&nbsp;</span> cancelado
            </div>
          </>
        )}
      </div>
    </div>
  );
}
