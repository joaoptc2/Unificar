/**
 * Tela do quadro (Kanban/Scrum) — pages/boards.php:262-490 e
 * assets/planejamento/boards.js (PL81 a PL99): cabeçalho com sprint e
 * pontos, filtros sem recarregar, burndown, colunas com WIP, cartões
 * arrastáveis, ?cartao=N abre o cartão. A privacidade vale no servidor em
 * todas as rotas (um quadro privado de outra pessoa responde 404).
 *
 * Arrastar (PL88): o arrastar nativo do navegador, com a marca de soltura do
 * PHP; ao soltar, a tela reordena na hora e manda a ordem da coluna de
 * destino; erro → volta ao estado anterior e avisa; o aviso de WIP da API
 * aparece. Pelo teclado (§3.3): com o cartão em foco, ← e → mudam de coluna,
 * ↑ e ↓ mudam de posição — a mesma rota de mover — e um leitor de tela ouve
 * para onde o cartão foi.
 */
import { Fragment, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar, PaginaDeErro } from '../../componentes/Estados';
import { useCoresDoTema } from '../../tema';
import { useTituloDaTela } from '../../titulo';
import {
  AvisoDeCanto,
  dataBr,
  iniciais,
  M,
  mensagemDoErro,
  notificar,
  rotuloDoUsuario,
  SemPermissao,
  useAcaoComAviso,
  usePlanejamento,
} from './comum';
import { ExclusaoQuadro } from './ExclusaoQuadro';
import { JanelaCartao, JanelaColuna } from './JanelasDoQuadro';

type Detalhe = Planejamento.DetalheQuadroResposta;
type Cartao = Planejamento.CartaoQuadro;
type Coluna = Planejamento.ColunaQuadro;

export function TelaQuadro() {
  const { id } = useParams();
  const { pode } = usePlanejamento();
  const consulta = useQuery({
    queryKey: ['planejamento', 'quadro', id],
    queryFn: () => api.get(`/planejamento/quadros/${id}`, Planejamento.DetalheQuadroResposta),
    enabled: pode('boards.view'),
    retry: false,
  });
  useTituloDaTela(consulta.data?.quadro.nome ?? 'Quadro');
  if (!pode('boards.view')) return <SemPermissao />;
  if (consulta.isPending) return <Carregando texto="Carregando quadro…" />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return <PaginaDeErro status={404} mensagem={M.quadroNaoEncontradoOuSemAcesso} />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  return <Quadro d={consulta.data} />;
}

/**
 * "n de m cartão(ões)" — o filtro (visible de boards.js). fid1-03: o termo
 * é aparado antes, como o fS.value.trim() do applyFilters (boards.js:494).
 */
function visivel(c: Cartao, f: { q: string; resp: string; etiqueta: string }, eu: number): boolean {
  const q = f.q.trim().toLowerCase();
  if (q) {
    if (`${c.titulo} ${c.descricao || ''} ${c.etiquetas.join(' ')}`.toLowerCase().indexOf(q) < 0)
      return false;
  }
  if (f.resp === 'me' && c.responsavelId !== eu) return false;
  if (f.resp === 'none' && c.responsavelId) return false;
  if (f.resp && f.resp !== 'me' && f.resp !== 'none' && c.responsavelId !== Number(f.resp)) return false;
  if (f.etiqueta && !c.etiquetas.includes(f.etiqueta)) return false;
  return true;
}

function ordenar(cartoes: Cartao[], colunaId: number): Cartao[] {
  return cartoes.filter((c) => c.colunaId === colunaId).sort((a, b) => a.ordem - b.ordem || a.id - b.id);
}

/**
 * web2-04: a ordem completa da coluna com `id` posto antes (ou depois) de `vizinho` — o vizinho
 * VISÍVEL, como o soltarEm do arrasto faz com o marcador. Os cartões que o filtro esconde ficam
 * onde estão; o servidor recebe a ordem inteira.
 */
function porJuntoDe(ordem: number[], id: number, vizinho: number | null, depois: boolean): number[] {
  const sem = ordem.filter((x) => x !== id);
  if (vizinho === null) return [...sem, id];
  const i = sem.indexOf(vizinho);
  sem.splice(depois ? i + 1 : i, 0, id);
  return sem;
}

/**
 * web2-05: o nome acessível do cartão com o que ele mostra — prioridade, atraso, etiquetas e
 * checklist; o role=button esconde os filhos do leitor de tela.
 */
function rotuloDoCartao(c: Cartao): string {
  const partes = [c.titulo];
  if (c.prioridade === 'urgent') partes.push('prioridade urgente');
  else if (c.prioridade === 'high') partes.push('prioridade alta');
  if (c.prazo) partes.push(`prazo ${dataBr(c.prazo)}${c.atrasado ? ', atrasado' : ''}`);
  if (c.responsavelNome) partes.push(c.responsavelNome);
  if (c.etiquetas.length > 0) partes.push(`etiquetas: ${c.etiquetas.join(', ')}`);
  if (c.checklist.length > 0)
    partes.push(`checklist ${c.checklist.filter((k) => k.feito).length} de ${c.checklist.length}`);
  return partes.join(', ');
}

function Quadro({ d }: { d: Detalhe }) {
  const q = d.quadro;
  const [params, setParams] = useSearchParams();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const { executar, ocupado } = useAcaoComAviso();
  const [colunas, setColunas] = useState<Coluna[]>(d.colunas);
  const [cartoes, setCartoes] = useState<Cartao[]>(d.cartoes);
  const [filtro, setFiltro] = useState({ q: '', resp: '', etiqueta: '' });
  const [burndown, setBurndown] = useState(false);
  const [janelaCartao, setJanelaCartao] = useState<{ cartao: Cartao | null; coluna: number | null } | null>(
    null,
  );
  const [janelaColuna, setJanelaColuna] = useState<{ coluna: Coluna | null } | null>(null);
  const [excluir, setExcluir] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [soltura, setSoltura] = useState<{ coluna: number; antes: number | null } | null>(null);
  const focoDepois = useRef<number | null>(null);
  // web1-03: só a resposta do último movimento vale (as anteriores trariam a coluna intermediária).
  const ultimoMovimento = useRef(0);
  // Os movimentos vão ao servidor um de cada vez, na ordem das teclas: o último é o que fica gravado.
  const filaDeMovimentos = useRef<Promise<unknown>>(Promise.resolve());
  // Movimentos ainda sem resposta: enquanto houver, uma releitura do quadro que chegue (pedida
  // pela resposta de um movimento anterior) é velha e traria o cartão de volta à coluna do meio.
  const movimentosPendentes = useRef(0);
  const podeCartoes = d.pode.cartoes;

  // A resposta do servidor (outra leitura do quadro) substitui o estado local — menos com um
  // movimento a caminho (web1-03): a resposta dele relê o quadro de novo quando chegar.
  useEffect(() => {
    if (movimentosPendentes.current > 0) return;
    setColunas(d.colunas);
    setCartoes(d.cartoes);
  }, [d]);

  // ?cartao=N abre o cartão ao carregar (PL89).
  const pedido = Number(params.get('cartao') ?? 0);
  useEffect(() => {
    if (!pedido) return;
    const c = d.cartoes.find((x) => x.id === pedido);
    if (c) setJanelaCartao({ cartao: c, coluna: null });
    // Uma vez por abertura do endereço.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido]);

  useEffect(() => {
    if (focoDepois.current === null) return;
    document.querySelector<HTMLElement>(`.plan-card[data-id="${focoDepois.current}"]`)?.focus();
    focoDepois.current = null;
  });

  function aplicar(r: Planejamento.RespostaQuadro) {
    setColunas(r.colunas);
    setCartoes(r.cartoes);
    if (r.aviso) notificar(r.aviso, 'warning');
    // O burndown e os pontos do cabeçalho vêm do servidor: relê em segundo plano.
    void cliente.invalidateQueries({ queryKey: ['planejamento', 'quadro', String(q.id)] });
  }

  const pontos = useMemo(() => {
    let total = 0;
    let feitos = 0;
    for (const c of cartoes) {
      total += c.pontos ?? 0;
      if (c.concluidoEm) feitos += c.pontos ?? 0;
    }
    return { total, feitos };
  }, [cartoes]);

  const ativo = !!(filtro.q.trim() || filtro.resp || filtro.etiqueta);
  const mostrados = cartoes.filter((c) => visivel(c, filtro, d.usuarioId)).length;

  async function mover(cartaoId: number, colunaId: number, ids: number[], dizer?: string) {
    const antes = cartoes;
    const c = cartoes.find((x) => x.id === cartaoId);
    if (!c) return;
    const pedido = ++ultimoMovimento.current;
    // Otimista: a coluna e a ordem novas na tela antes da resposta.
    setCartoes((l) =>
      l.map((x) => {
        if (x.id === cartaoId) return { ...x, colunaId, ordem: ids.indexOf(x.id) };
        const i = ids.indexOf(x.id);
        return i >= 0 && x.colunaId === colunaId ? { ...x, ordem: i } : x;
      }),
    );
    const envio = filaDeMovimentos.current.then(() =>
      api.post(`/planejamento/cartoes/${cartaoId}/mover`, Planejamento.RespostaQuadro, {
        colunaId,
        ids,
      }),
    );
    filaDeMovimentos.current = envio.catch(() => undefined);
    movimentosPendentes.current += 1;
    let r: Planejamento.RespostaQuadro;
    try {
      r = await envio;
    } catch (e) {
      movimentosPendentes.current -= 1;
      if (pedido !== ultimoMovimento.current) return;
      setCartoes(antes);
      if (dizer) focoDepois.current = cartaoId;
      notificar(mensagemDoErro(e), 'error');
      void cliente.invalidateQueries({ queryKey: ['planejamento', 'quadro', String(q.id)] });
      return;
    }
    movimentosPendentes.current -= 1;
    if (pedido !== ultimoMovimento.current) return;
    // Pelo teclado, o foco continua no cartão também depois da resposta (web1-03).
    if (dizer) focoDepois.current = cartaoId;
    aplicar(r);
    if (dizer) setAnuncio(dizer);
  }

  // ---- arrastar pelo mouse (boards.js bindDrag)
  function soltarEm(colunaId: number) {
    const id = arrastando;
    setArrastando(null);
    const alvo = soltura;
    setSoltura(null);
    if (id === null) return;
    const lista = ordenar(cartoes, colunaId).filter((c) => c.id !== id);
    const ids: number[] = [];
    let posto = false;
    for (const c of lista) {
      if (alvo && alvo.coluna === colunaId && alvo.antes === c.id) {
        ids.push(id);
        posto = true;
      }
      ids.push(c.id);
    }
    if (!posto) ids.push(id);
    void mover(id, colunaId, ids);
  }

  function sobre(e: DragEvent<HTMLDivElement>, colunaId: number) {
    if (arrastando === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    // A marca de soltura antes do primeiro cartão cujo meio está abaixo do cursor.
    const visiveis = [
      ...e.currentTarget.querySelectorAll<HTMLElement>('.plan-card:not(.dragging):not(.filtered-out)'),
    ];
    let antes: number | null = null;
    for (const el of visiveis) {
      const r = el.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        antes = Number(el.dataset.id);
        break;
      }
    }
    if (!soltura || soltura.coluna !== colunaId || soltura.antes !== antes)
      setSoltura({ coluna: colunaId, antes });
  }

  // ---- mover pelo teclado (§3.3)
  function teclaNoCartao(e: KeyboardEvent<HTMLDivElement>, c: Cartao) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setJanelaCartao({ cartao: c, coluna: null });
      return;
    }
    if (!podeCartoes || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const ci = colunas.findIndex((x) => x.id === c.colunaId);
    // web2-04: vizinho e posição contados nos cartões que a coluna MOSTRA (o filtro esconde os
    // outros); antes, a seta trocava com um cartão escondido e nada mudava na tela
    const visiveis = (colunaId: number) =>
      ordenar(cartoes, colunaId).filter((x) => x.id === c.id || visivel(x, filtro, d.usuarioId));
    const daColuna = visiveis(c.colunaId);
    const pos = daColuna.findIndex((x) => x.id === c.id);
    let alvo = c.colunaId;
    let ids: number[];
    let posicao: number;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const nova = colunas[ci + (e.key === 'ArrowLeft' ? -1 : 1)];
      if (!nova) return;
      alvo = nova.id;
      const destino = visiveis(nova.id);
      const i = Math.min(pos, destino.length);
      const todos = ordenar(cartoes, nova.id).map((x) => x.id);
      ids =
        i < destino.length
          ? porJuntoDe(todos, c.id, destino[i]!.id, false)
          : porJuntoDe(todos, c.id, destino.at(-1)?.id ?? null, true);
      posicao = i + 1;
    } else {
      const j = pos + (e.key === 'ArrowUp' ? -1 : 1);
      if (j < 0 || j >= daColuna.length) return;
      const todos = ordenar(cartoes, c.colunaId).map((x) => x.id);
      ids = porJuntoDe(todos, c.id, daColuna[j]!.id, e.key === 'ArrowDown');
      posicao = j + 1;
    }
    const col = colunas.find((x) => x.id === alvo)!;
    focoDepois.current = c.id;
    void mover(c.id, alvo, ids, `Cartão "${c.titulo}" na coluna ${col.nome}, posição ${posicao}.`);
  }

  function arquivar() {
    void executar(
      async () => {
        const r = await api.post(
          `/planejamento/quadros/${q.id}/${q.arquivado ? 'desarquivar' : 'arquivar'}`,
          Planejamento.AvisoResposta,
        );
        await cliente.invalidateQueries({ queryKey: ['planejamento'] });
        return r;
      },
      q.arquivado ? `/planejamento/quadros/${q.id}` : '/planejamento/quadros?escopo=archived',
    );
  }

  const fimSprint =
    q.sprintInicio && q.sprintDias
      ? dataBr(
          new Date(Date.parse(`${q.sprintInicio}T00:00:00Z`) + (q.sprintDias - 1) * 86_400_000)
            .toISOString()
            .slice(0, 10),
        )
      : null;

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
        <div>
          <h1 className="h4 mb-1">
            <i className="bi bi-kanban me-2" aria-hidden="true" />
            {q.nome}{' '}
            <span className="badge text-bg-light border fw-normal">
              {Planejamento.ROTULOS_TIPO_QUADRO[q.tipo]}
            </span>
            {q.privado && (
              <>
                {' '}
                <span className="badge text-bg-secondary fw-normal" title="Privado">
                  <i className="bi bi-lock" aria-hidden="true" /> privado
                </span>
              </>
            )}
            {q.arquivado && (
              <>
                {' '}
                <span className="badge text-bg-dark fw-normal">
                  <i className="bi bi-archive" aria-hidden="true" /> arquivado
                </span>
              </>
            )}
          </h1>
          <div className="small text-muted">
            {q.descricao && <>{q.descricao} · </>}
            <i className="bi bi-people" aria-hidden="true" /> {d.membros.length} membro(s)
            {q.planoTitulo && q.planoId && (
              <>
                {' '}
                · <i className="bi bi-clipboard2-check" aria-hidden="true" />{' '}
                <Link to={`/planejamento/planos/${q.planoId}`}>{q.planoTitulo}</Link>
              </>
            )}
            {q.tipo === 'scrum' && q.sprintInicio && (
              <>
                {' '}
                · <i className="bi bi-arrow-repeat" aria-hidden="true" /> Sprint: {dataBr(q.sprintInicio)}
                {q.sprintDias ? ` a ${fimSprint} (${q.sprintDias} dias)` : ''}
              </>
            )}
            {q.usaPontos && (
              <>
                {' '}
                · <i className="bi bi-123" aria-hidden="true" /> Pontos: <strong>{pontos.feitos}</strong>/
                <strong>{pontos.total}</strong>
              </>
            )}
          </div>
        </div>
        <div className="d-flex flex-wrap gap-2">
          {podeCartoes && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setJanelaCartao({ cartao: null, coluna: colunas[0]?.id ?? null })}
            >
              <i className="bi bi-plus-lg me-1" aria-hidden="true" />
              Novo cartão
            </button>
          )}
          {d.pode.configurar && (
            <>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                onClick={() => setJanelaColuna({ coluna: null })}
              >
                <i className="bi bi-layout-three-columns me-1" aria-hidden="true" />
                Nova coluna
              </button>
              <Link
                className="btn btn-outline-primary btn-sm"
                to={`/planejamento/quadros/${q.id}/configurar`}
              >
                <i className="bi bi-gear me-1" aria-hidden="true" />
                Configurar
              </Link>
            </>
          )}
          {d.pode.arquivarExcluir && (
            <>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                disabled={ocupado}
                onClick={arquivar}
              >
                <i className="bi bi-archive me-1" aria-hidden="true" />
                {q.arquivado ? 'Desarquivar' : 'Arquivar'}
              </button>
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                aria-label="Excluir quadro"
                title="Excluir quadro"
                onClick={() => setExcluir(true)}
              >
                <i className="bi bi-trash" aria-hidden="true" />
              </button>
            </>
          )}
          <Link className="btn btn-outline-secondary btn-sm" to="/planejamento/quadros">
            Voltar
          </Link>
        </div>
      </div>

      <div
        className="d-flex flex-wrap gap-2 align-items-center mb-3"
        role="search"
        aria-label="Filtrar cartões"
      >
        <input
          className="form-control form-control-sm w-auto"
          placeholder="Buscar cartão…"
          aria-label="Buscar cartão…"
          style={{ minWidth: '200px' }}
          value={filtro.q}
          onChange={(e) => setFiltro((f) => ({ ...f, q: e.target.value }))}
        />
        <select
          className="form-select form-select-sm w-auto"
          aria-label="Responsável"
          value={filtro.resp}
          onChange={(e) => setFiltro((f) => ({ ...f, resp: e.target.value }))}
        >
          <option value="">Todos os responsáveis</option>
          <option value="me">Meus cartões</option>
          <option value="none">Sem responsável</option>
          {d.membros.map((m) => (
            <option key={m.usuarioId} value={String(m.usuarioId)}>
              {rotuloDoUsuario(m)}
            </option>
          ))}
        </select>
        {d.etiquetas.length > 0 && (
          <select
            className="form-select form-select-sm w-auto"
            aria-label="Etiqueta"
            value={filtro.etiqueta}
            onChange={(e) => setFiltro((f) => ({ ...f, etiqueta: e.target.value }))}
          >
            <option value="">Todas as etiquetas</option>
            {d.etiquetas.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        )}
        <span className="small text-muted" aria-live="polite" data-teste="contagem-de-cartoes">
          {ativo ? `${mostrados} de ${cartoes.length} cartão(ões)` : `${cartoes.length} cartão(ões)`}
        </span>
        {q.tipo === 'scrum' && d.burndown && (
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary ms-auto"
            aria-expanded={burndown}
            aria-controls="burndownCard"
            onClick={() => setBurndown((b) => !b)}
          >
            <i className="bi bi-graph-down me-1" aria-hidden="true" />
            Burndown
          </button>
        )}
      </div>

      {q.tipo === 'scrum' && d.burndown && (
        <div className="card mb-3" id="burndownCard" hidden={!burndown}>
          <div className="card-body plan-burndown">
            <div className="d-flex justify-content-between small text-muted mb-1 flex-wrap gap-1">
              <span>
                <strong>Burndown</strong> — pontos restantes por dia da sprint
              </span>
              <span>
                <LegendaBurndown tipo="ideal" /> ideal &nbsp; <LegendaBurndown tipo="real" /> real
              </span>
            </div>
            <GraficoBurndown b={d.burndown} />
          </div>
        </div>
      )}
      {q.tipo === 'scrum' && !d.burndown && (
        <div className="alert alert-light border small py-2">
          Defina o <strong>início</strong> e a <strong>duração da sprint</strong> em Configurar para ver o
          burndown.
        </div>
      )}

      <p className="visually-hidden" id="ajudaDoCartao">
        {podeCartoes
          ? 'Enter abre o cartão. Setas para a esquerda e para a direita mudam o cartão de coluna; para cima e para baixo, de posição.'
          : 'Enter abre o cartão.'}
      </p>
      <div className="visually-hidden" aria-live="assertive" data-teste="anuncio-do-quadro">
        {anuncio}
      </div>

      <div className="plan-board" data-teste="quadro">
        {colunas.length === 0 ? (
          <div className="alert alert-light border m-0">
            {M.quadroSemColunasTela}
            {d.pode.configurar ? ' Use "Nova coluna" para criar a primeira.' : ''}
          </div>
        ) : (
          colunas.map((col) => {
            const lista = ordenar(cartoes, col.id);
            const n = lista.length;
            const excedido = col.wip > 0 && n > col.wip;
            const pts = lista.reduce((s, c) => s + (c.pontos ?? 0), 0);
            return (
              <section
                className={`plan-col${excedido ? ' over-wip' : ''}`}
                key={col.id}
                data-col={col.id}
                style={{ borderTopColor: col.cor || '#adb5bd' }}
                aria-label={`Coluna ${col.nome}`}
              >
                <div className="plan-col-head">
                  <h2
                    className="plan-col-name h6 mb-0 fw-semibold"
                    title={col.nome}
                    style={{ fontSize: 'inherit' }}
                  >
                    {col.nome}
                    {col.concluida && (
                      <>
                        {' '}
                        <i
                          className="bi bi-check2-circle text-success"
                          title="Coluna de concluídos"
                          aria-label="Coluna de concluídos"
                        />
                      </>
                    )}
                  </h2>
                  <span className="plan-col-count" title={col.wip ? `Limite WIP: ${col.wip}` : 'Cartões'}>
                    {n}
                    {col.wip ? `/${col.wip}` : ''}
                  </span>
                  {q.usaPontos && (
                    <span className="plan-col-points" title="Pontos">
                      <i className="bi bi-123" aria-hidden="true" /> {pts}
                    </span>
                  )}
                  {d.pode.configurar && (
                    <button
                      type="button"
                      className="btn btn-sm btn-link"
                      title="Editar coluna"
                      aria-label={`Editar coluna ${col.nome}`}
                      onClick={() => setJanelaColuna({ coluna: col })}
                    >
                      <i className="bi bi-three-dots-vertical" aria-hidden="true" />
                    </button>
                  )}
                </div>
                {excedido && (
                  <div className="small text-danger px-2 pb-1">
                    <i className="bi bi-exclamation-triangle" aria-hidden="true" /> Limite WIP excedido
                  </div>
                )}
                <div
                  className={`plan-col-cards${soltura?.coluna === col.id ? ' drag-over' : ''}`}
                  data-col={col.id}
                  onDragOver={(e) => sobre(e, col.id)}
                  onDragLeave={(e) => {
                    if (
                      !e.currentTarget.contains(e.relatedTarget as Node | null) &&
                      soltura?.coluna === col.id
                    )
                      setSoltura(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    soltarEm(col.id);
                  }}
                >
                  {lista.map((c) => {
                    const escondido = !visivel(c, filtro, d.usuarioId);
                    const feitos = c.checklist.filter((k) => k.feito).length;
                    return (
                      <Fragment key={c.id}>
                        {soltura?.coluna === col.id && soltura.antes === c.id && (
                          <div className="plan-card-drop" />
                        )}
                        <div
                          className={`plan-card${col.concluida || c.concluidoEm ? ' is-done' : ''}${escondido ? ' filtered-out' : ''}${arrastando === c.id ? ' dragging' : ''}`}
                          data-id={c.id}
                          draggable={podeCartoes}
                          tabIndex={escondido ? -1 : 0}
                          role="button"
                          aria-describedby="ajudaDoCartao"
                          aria-label={rotuloDoCartao(c)}
                          style={{ borderLeftColor: c.cor || 'transparent' }}
                          onClick={() => setJanelaCartao({ cartao: c, coluna: null })}
                          onKeyDown={(e) => teclaNoCartao(e, c)}
                          onDragStart={(e) => {
                            setArrastando(c.id);
                            try {
                              e.dataTransfer.setData('text/plain', String(c.id));
                            } catch {
                              /* sem dataTransfer */
                            }
                            e.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragEnd={() => {
                            setArrastando(null);
                            setSoltura(null);
                          }}
                        >
                          {c.etiquetas.length > 0 && (
                            <div className="plan-card-labels">
                              {c.etiquetas.map((l) => (
                                <span className="plan-card-label" key={l}>
                                  {l}
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="plan-card-title">{c.titulo}</div>
                          <div className="plan-card-meta">
                            {c.prioridade === 'urgent' ? (
                              <span className="badge text-bg-danger">Urgente</span>
                            ) : c.prioridade === 'high' ? (
                              <span className="badge text-bg-warning">Alta</span>
                            ) : null}
                            {c.prazo && (
                              <span className={c.atrasado ? 'text-danger' : ''} title="Prazo">
                                <i className="bi bi-calendar-event" aria-hidden="true" /> {dataBr(c.prazo)}
                                {/* web2-05: o atraso também em texto, não só na cor (boards.js:133 usa só a cor) */}
                                {c.atrasado && <span className="plan-card-atrasado"> · atrasado</span>}
                              </span>
                            )}
                            {q.usaPontos && c.pontos !== null && (
                              <span className="plan-card-points" title="Pontos">
                                {c.pontos}
                              </span>
                            )}
                            {c.checklist.length > 0 && (
                              <span
                                title="Checklist"
                                className={feitos === c.checklist.length ? 'text-success' : ''}
                              >
                                <i className="bi bi-check2-square" aria-hidden="true" /> {feitos}/
                                {c.checklist.length}
                              </span>
                            )}
                            {c.comentarios > 0 && (
                              <span title="Comentários">
                                <i className="bi bi-chat" aria-hidden="true" /> {c.comentarios}
                              </span>
                            )}
                            {c.itemPlanoId && (
                              <span title={`Ação do plano: ${c.itemPlanoTitulo}`}>
                                <i className="bi bi-clipboard2-check" aria-hidden="true" />
                              </span>
                            )}
                            {c.responsavelId && (
                              <span className="plan-card-avatar" title={c.responsavelNome}>
                                {iniciais(c.responsavelNome)}
                              </span>
                            )}
                          </div>
                        </div>
                      </Fragment>
                    );
                  })}
                  {soltura?.coluna === col.id && soltura.antes === null && <div className="plan-card-drop" />}
                </div>
                {podeCartoes && (
                  <div className="plan-col-foot">
                    <button
                      type="button"
                      className="btn btn-sm btn-light w-100 text-start text-muted"
                      aria-label={`Novo cartão na coluna ${col.nome}`}
                      onClick={() => setJanelaCartao({ cartao: null, coluna: col.id })}
                    >
                      <i className="bi bi-plus" aria-hidden="true" /> Cartão
                    </button>
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>

      <JanelaCartao
        detalhe={d}
        colunas={colunas}
        cartao={janelaCartao?.cartao ? (cartoes.find((c) => c.id === janelaCartao.cartao!.id) ?? null) : null}
        colunaInicial={janelaCartao?.coluna ?? null}
        aberta={janelaCartao !== null}
        fechar={() => {
          setJanelaCartao(null);
          if (params.has('cartao')) {
            const p = new URLSearchParams(params);
            p.delete('cartao');
            setParams(p, { replace: true });
          }
        }}
        aplicar={aplicar}
        contarComentarios={(idCartao, n) =>
          setCartoes((l) => l.map((c) => (c.id === idCartao ? { ...c, comentarios: n } : c)))
        }
      />
      {d.pode.configurar && (
        <JanelaColuna
          quadroId={q.id}
          colunas={colunas}
          cartoes={cartoes}
          coluna={
            janelaColuna?.coluna ? (colunas.find((c) => c.id === janelaColuna.coluna!.id) ?? null) : null
          }
          aberta={janelaColuna !== null}
          fechar={() => setJanelaColuna(null)}
          aplicar={aplicar}
        />
      )}
      <ExclusaoQuadro
        quadroId={excluir ? q.id : null}
        fechar={() => setExcluir(false)}
        excluido={(r) => {
          setExcluir(false);
          avisar(r.tipo, r.mensagem, '/planejamento/quadros');
          // Só marca como velhas: buscar já pediria o quadro excluído (404) antes de sair da tela.
          void cliente.invalidateQueries({ queryKey: ['planejamento'], refetchType: 'none' });
          void navegar('/planejamento/quadros');
        }}
      />
      <AvisoDeCanto />
    </>
  );
}

/**
 * A amostra da linha na legenda do burndown: as mesmas cores do gráfico
 * (coresDoTema, AP23 da Aparência), não as fixas do PHP.
 */
function LegendaBurndown({ tipo }: { tipo: 'ideal' | 'real' }) {
  const cor = useCoresDoTema();
  return (
    <span
      data-teste={`legenda-burndown-${tipo}`}
      style={{
        borderTop: tipo === 'ideal' ? `2px dashed ${cor.muted}` : `3px solid ${cor.primary}`,
        display: 'inline-block',
        width: '24px',
        verticalAlign: 'middle',
      }}
    />
  );
}

/**
 * O SVG do burndown (boards.php:290-337): 640 × 200, ideal tracejado e real
 * na primária. As cores vêm do tema (coresDoTema, AP23; junção da etapa 4):
 * o PHP fixava #adb5bd, #6c757d, #f1f3f5 e #0d6efd, que no tema escuro
 * deixavam a grade clara e os rótulos apagados sobre o cartão escuro.
 */
function GraficoBurndown({ b }: { b: NonNullable<Planejamento.Burndown> }) {
  const cor = useCoresDoTema();
  const W = 640;
  const H = 200;
  const pl = 36;
  const pr = 12;
  const pt = 12;
  const pb = 26;
  const iw = W - pl - pr;
  const ih = H - pt - pb;
  const dias = b.dias;
  const maxY = Math.max(1, b.totalPontos);
  const x = (dia: number) => pl + (dias > 0 ? (dia / dias) * iw : 0);
  const y = (v: number) => pt + ih - (v / maxY) * ih;
  const um = (v: number) => v.toFixed(1);
  const real = b.restantes.map((r, dia) => `${um(x(dia))},${um(y(r))}`);
  const inicio = Date.parse(`${b.inicio}T00:00:00Z`);
  const passo = Math.max(1, Math.ceil(dias / 14));
  const marcas: number[] = [];
  for (let dia = 0; dia <= dias; dia += passo) marcas.push(dia);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Burndown da sprint"
    >
      <line x1={pl} y1={pt + ih} x2={W - pr} y2={pt + ih} stroke={cor.muted} />
      <line x1={pl} y1={pt} x2={pl} y2={pt + ih} stroke={cor.muted} />
      {[0, 1, 2, 3, 4].map((g) => {
        const v = (maxY * g) / 4;
        return (
          <g key={g}>
            <text x={pl - 4} y={y(v) + 4} fontSize="10" textAnchor="end" fill={cor.muted}>
              {Math.round(v)}
            </text>
            <line x1={pl} y1={y(v)} x2={W - pr} y2={y(v)} stroke={cor.grid} />
          </g>
        );
      })}
      {marcas.map((dia) => {
        const data = new Date(inicio + dia * 86_400_000).toISOString();
        return (
          <text key={dia} x={x(dia)} y={H - 8} fontSize="10" textAnchor="middle" fill={cor.muted}>
            {`${data.slice(8, 10)}/${data.slice(5, 7)}`}
          </text>
        );
      })}
      <line
        x1={x(0)}
        y1={y(b.totalPontos)}
        x2={x(dias)}
        y2={y(0)}
        stroke={cor.muted}
        strokeDasharray="5,4"
        strokeWidth="1.5"
      />
      {real.length > 1 && (
        <polyline points={real.join(' ')} fill="none" stroke={cor.primary} strokeWidth="2.5" />
      )}
      {real.map((p, i) => {
        const [px, py] = p.split(',');
        return <circle key={i} cx={px} cy={py} r="3" fill={cor.primary} />;
      })}
    </svg>
  );
}
