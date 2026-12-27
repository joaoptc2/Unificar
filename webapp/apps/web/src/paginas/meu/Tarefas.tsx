/**
 * Tarefas pessoais (modules/meu/pages/tarefas.php; MS46–MS53): o formulário
 * à direita (embaixo no celular), as abertas na ordem do PHP com o selo do
 * prazo e as 20 concluídas mais recentes com "Reabrir". As abertas vêm em
 * páginas por orçamento de bytes, com "Ver mais" (revisão 1, carga1-05
 * estendido).
 */
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Meu } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import {
  ComQuebras,
  dataBr,
  diaMes,
  hojeEmSaoPaulo,
  hora,
  M,
  SemPermissao,
  useGravar,
  useMeu,
} from './comum';

const SELO: Partial<Record<Meu.EstadoPrazo, [string, string]>> = {
  vencida: ['text-bg-danger', 'Vencida'],
  hoje: ['text-bg-warning', 'Hoje'],
  proxima: ['text-bg-info', 'Em breve'],
};

export function Tarefas() {
  useTituloDaTela('Tarefas');
  const { pode } = useMeu();
  const [params] = useSearchParams();
  const {
    data: paginas,
    error,
    isPending,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['meu', 'tarefas'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api.get(`/meu/tarefas${pageParam > 0 ? `?inicio=${pageParam}` : ''}`, Meu.ListaTarefasResposta),
    getNextPageParam: (ultima) => (ultima.temMais ? ultima.proximo : undefined),
    enabled: pode('tarefas.view'),
  });
  if (!pode('tarefas.view')) return <SemPermissao />;
  if (isPending) return <Carregando />;
  if (error) return <FalhaAoCarregar erro={error} />;
  const primeira = paginas.pages[0]!;
  const vistas = new Set<number>();
  const data = {
    totalAbertas: primeira.totalAbertas,
    concluidas: primeira.concluidas,
    // Uma tarefa que mudou de lugar entre duas páginas não aparece duas vezes.
    abertas: paginas.pages.flatMap((p) => p.abertas).filter((t) => !vistas.has(t.id) && vistas.add(t.id)),
  };
  const podeMexer = pode('tarefas.manage');
  const editar = /^\d{1,10}$/.test(params.get('editar') ?? '') ? Number(params.get('editar')) : null;
  const hoje = hojeEmSaoPaulo();
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-check2-square me-2" aria-hidden="true" />
          Tarefas
        </h1>
        <span className="text-muted small">{M.emAberto(data.totalAbertas)}</span>
      </div>
      <div className="row g-3">
        {podeMexer && (
          <div className="col-12 col-lg-4 order-lg-2">
            <FormularioDaTarefa key={editar ?? 'nova'} editar={editar} />
          </div>
        )}
        <div className={`col-12 ${podeMexer ? 'col-lg-8 order-lg-1' : ''}`}>
          <section className="card" aria-labelledby="tarefas-abertas">
            <h2 className="card-header h6 fw-normal mb-0" id="tarefas-abertas" tabIndex={-1}>
              Em aberto
            </h2>
            <div className="visually-hidden" aria-live="polite" id="tarefas-anuncio" />
            {data.abertas.length === 0 ? (
              <div className="card-body text-center text-muted py-5">
                <i className="bi bi-check2-circle fs-2 d-block mb-2 opacity-50" aria-hidden="true" />
                {M.nadaPendenteAproveite}
              </div>
            ) : (
              <ul className="list-group list-group-flush">
                {data.abertas.map((t) => (
                  <TarefaAberta key={t.id} t={t} hoje={hoje} podeMexer={podeMexer} />
                ))}
              </ul>
            )}
            {hasNextPage && (
              <div className="card-footer text-center">
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={isFetchingNextPage}
                  onClick={() => void fetchNextPage()}
                >
                  {isFetchingNextPage ? 'Carregando…' : 'Ver mais'}
                </button>
              </div>
            )}
          </section>
          {data.concluidas.length > 0 && (
            <section className="card mt-3" aria-labelledby="tarefas-concluidas">
              <div className="card-header d-flex justify-content-between align-items-center">
                <h2 className="h6 fw-normal mb-0" id="tarefas-concluidas">
                  Concluídas recentemente
                </h2>
                <span className="badge text-bg-light border">{data.concluidas.length}</span>
              </div>
              <ul className="list-group list-group-flush">
                {data.concluidas.map((t) => (
                  <TarefaConcluida key={t.id} t={t} podeMexer={podeMexer} />
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function TarefaAberta({ t, hoje, podeMexer }: { t: Meu.TarefaResposta; hoje: string; podeMexer: boolean }) {
  const gravar = useGravar();
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const estado = Meu.estadoDoPrazo(t.prazo, hoje);
  const selo = SELO[estado];
  /**
   * Concluir tira a tarefa da lista: o foco ia para o <body>. Vai para o
   * "Concluir" da tarefa seguinte (ou da anterior, ou o título da lista), e
   * a região viva anuncia a conclusão (revisão 1, web1-06).
   */
  async function concluir(botao: HTMLButtonElement) {
    const item = botao.closest('li');
    const vizinho = (item?.nextElementSibling ?? item?.previousElementSibling)?.querySelector<HTMLElement>(
      '[data-concluir]',
    );
    const proximo = vizinho?.dataset.concluir ?? null;
    const r = await gravar(
      () => api.put(`/meu/tarefas/${t.id}/situacao`, Meu.TarefaResposta, { situacao: 'concluida' }),
      { silencioso: true },
    );
    if (!r) return;
    requestAnimationFrame(() => {
      const anuncio = document.getElementById('tarefas-anuncio');
      if (anuncio) anuncio.textContent = `Tarefa concluída: ${t.titulo}`;
      const alvo =
        (proximo && document.querySelector<HTMLElement>(`[data-concluir="${proximo}"]`)) ||
        document.getElementById('tarefas-abertas');
      alvo?.focus();
    });
  }
  async function excluir() {
    if (!window.confirm(`Excluir a tarefa "${t.titulo}"?`)) return;
    // Excluir a tarefa que está aberta na edição: o formulário volta ao "Nova tarefa".
    const aberta = params.get('editar') === String(t.id);
    await gravar(() => api.excluir(`/meu/tarefas/${t.id}`, Meu.GravacaoMeuResposta), {
      antesDeRecarregar: aberta ? () => navegar('/meu/tarefas', { flushSync: true }) : undefined,
    });
  }
  return (
    <li className="list-group-item d-flex align-items-start gap-2">
      {podeMexer && (
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary py-0 px-1 mt-1"
          title="Concluir"
          aria-label={`Concluir ${t.titulo}`}
          data-concluir={t.id}
          onClick={(e) => void concluir(e.currentTarget)}
        >
          <i className="bi bi-square" aria-hidden="true" />
        </button>
      )}
      <div className="flex-grow-1 min-w-0">
        <div className="fw-semibold text-break">
          {t.titulo}{' '}
          {t.prioridade === 'alta' && (
            <i
              className="bi bi-exclamation-triangle-fill text-danger small"
              title="Prioridade alta"
              role="img"
              aria-label="Prioridade alta"
            />
          )}
        </div>
        {t.detalhe && (
          <div className="small text-muted text-break">
            <ComQuebras texto={t.detalhe} />
          </div>
        )}
        {t.prazo && (
          <span className={`badge ${selo?.[0] ?? 'text-bg-light border'} mt-1`}>
            {selo ? `${selo[1]} · ${diaMes(t.prazo)}` : dataBr(t.prazo)}
          </span>
        )}
      </div>
      {podeMexer && (
        <div className="d-flex gap-1">
          <Link
            className="btn btn-sm btn-outline-secondary py-0 px-1"
            to={`/meu/tarefas?editar=${t.id}`}
            title="Editar"
            aria-label={`Editar ${t.titulo}`}
          >
            <i className="bi bi-pencil" aria-hidden="true" />
          </Link>
          <button
            type="button"
            className="btn btn-sm btn-outline-danger py-0 px-1"
            title="Excluir"
            aria-label={`Excluir ${t.titulo}`}
            onClick={() => void excluir()}
          >
            <i className="bi bi-trash" aria-hidden="true" />
          </button>
        </div>
      )}
    </li>
  );
}

function TarefaConcluida({ t, podeMexer }: { t: Meu.TarefaResposta; podeMexer: boolean }) {
  const gravar = useGravar();
  /**
   * Reabrir leva a tarefa de volta às abertas: o foco ia para o <body>. Vai
   * para o "Concluir" dela na lista de abertas (ou o título da lista), e a
   * região viva anuncia (revisão 2, web2-09; o padrão do web1-06).
   */
  async function reabrir() {
    const r = await gravar(
      () => api.put(`/meu/tarefas/${t.id}/situacao`, Meu.TarefaResposta, { situacao: 'aberta' }),
      { silencioso: true },
    );
    if (!r) return;
    requestAnimationFrame(() => {
      const anuncio = document.getElementById('tarefas-anuncio');
      if (anuncio) anuncio.textContent = `Tarefa reaberta: ${t.titulo}`;
      const alvo =
        document.querySelector<HTMLElement>(`[data-concluir="${t.id}"]`) ||
        document.getElementById('tarefas-abertas');
      alvo?.focus();
    });
  }
  return (
    <li className="list-group-item d-flex align-items-center gap-2 py-2">
      {podeMexer && (
        <button
          type="button"
          className="btn btn-sm btn-link text-success p-0"
          title="Reabrir"
          aria-label={`Reabrir ${t.titulo}`}
          onClick={() => void reabrir()}
        >
          <i className="bi bi-check-square-fill" aria-hidden="true" />
        </button>
      )}
      <span className="flex-grow-1 text-muted text-decoration-line-through small text-break">{t.titulo}</span>
      <small className="text-muted">
        {t.concluidaEm ? `${diaMes(t.concluidaEm)} ${hora(t.concluidaEm)}` : ''}
      </small>
    </li>
  );
}

function FormularioDaTarefa({ editar }: { editar: number | null }) {
  const { data: tarefa, isPending } = useQuery({
    queryKey: ['meu', 'tarefa', editar],
    queryFn: () => api.get(`/meu/tarefas/${editar}`, Meu.TarefaResposta),
    enabled: editar !== null,
    retry: false,
  });
  if (editar !== null && isPending) return <Carregando />;
  return <Formulario key={tarefa?.id ?? 'nova'} tarefa={tarefa ?? null} />;
}

function Formulario({ tarefa }: { tarefa: Meu.TarefaResposta | null }) {
  const navegar = useNavigate();
  const gravar = useGravar();
  const [titulo, setTitulo] = useState(tarefa?.titulo ?? '');
  const [detalhe, setDetalhe] = useState(tarefa?.detalhe ?? '');
  const [prazo, setPrazo] = useState(tarefa?.prazo ?? '');
  const [prioridade, setPrioridade] = useState<string>(tarefa?.prioridade ?? 'normal');
  const [enviando, setEnviando] = useState(false);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    const corpo = { titulo, detalhe, prazo, prioridade };
    const r = await gravar(
      () =>
        tarefa
          ? api.put(`/meu/tarefas/${tarefa.id}`, Meu.GravacaoMeuResposta, corpo)
          : api.post('/meu/tarefas', Meu.GravacaoMeuResposta, corpo),
      { rota: '/meu/tarefas' },
    );
    setEnviando(false);
    if (!r) return;
    if (tarefa) {
      await navegar('/meu/tarefas');
    } else {
      setTitulo('');
      setDetalhe('');
      setPrazo('');
      setPrioridade('normal');
    }
  }

  return (
    <section className="card" aria-labelledby="form-tarefa-titulo">
      <div className="card-header" id="form-tarefa-titulo">
        {tarefa ? 'Editar tarefa' : 'Nova tarefa'}
      </div>
      <div className="card-body">
        <form onSubmit={(e) => void salvar(e)}>
          <div className="mb-2">
            <label className="form-label small fw-semibold" htmlFor="t_titulo">
              O que precisa ser feito
            </label>
            <input
              className="form-control"
              id="t_titulo"
              maxLength={200}
              required
              // tarefas.php:98 abre com o cursor no campo
              autoFocus
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
            />
          </div>
          <div className="mb-2">
            <label className="form-label small fw-semibold" htmlFor="t_detalhe">
              Detalhe (opcional)
            </label>
            <textarea
              className="form-control form-control-sm"
              id="t_detalhe"
              rows={2}
              value={detalhe}
              onChange={(e) => setDetalhe(e.target.value)}
            />
          </div>
          <div className="row g-2 mb-3">
            <div className="col-7">
              <label className="form-label small fw-semibold" htmlFor="t_prazo">
                Prazo
              </label>
              <input
                type="date"
                className="form-control form-control-sm"
                id="t_prazo"
                min="1000-01-01"
                max="9999-12-31"
                value={prazo}
                onChange={(e) => setPrazo(e.target.value)}
              />
            </div>
            <div className="col-5">
              <label className="form-label small fw-semibold" htmlFor="t_prio">
                Prioridade
              </label>
              <select
                className="form-select form-select-sm"
                id="t_prio"
                value={prioridade}
                onChange={(e) => setPrioridade(e.target.value)}
              >
                {Meu.PRIORIDADES.map((p) => (
                  <option key={p} value={p}>
                    {Meu.ROTULOS_PRIORIDADE[p]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button className="btn btn-primary btn-sm w-100" disabled={enviando}>
            {tarefa ? 'Salvar' : 'Adicionar'}
          </button>
          {tarefa && (
            <Link className="btn btn-link btn-sm w-100 mt-1" to="/meu/tarefas">
              Cancelar
            </Link>
          )}
        </form>
      </div>
    </section>
  );
}
