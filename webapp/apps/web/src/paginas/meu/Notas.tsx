/**
 * Notas pessoais (modules/meu/pages/notas.php; MS36–MS45): o formulário em
 * cima (texto simples, a cor da paleta), as notas fixadas primeiro e a vista
 * das arquivadas. O conteúdo volta do servidor já sanitizado e aparece com as
 * quebras de linha (pre-wrap); a edição mostra o texto sem as entidades.
 * A lista vem em páginas por orçamento de bytes, com "Ver mais" (revisão 1,
 * carga1-05 estendido).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Meu } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { HtmlSanitizado } from '../../componentes/HtmlSanitizado';
import { useTituloDaTela } from '../../titulo';
import { dataHoraBr, decodificarEntidades, M, SemPermissao, useGravar, useMeu, fundoDaNota } from './comum';

const NOMES_DAS_CORES: Record<string, string> = {
  '': 'sem cor',
  '#fff8c5': 'amarelo',
  '#dcffe4': 'verde',
  '#dbeafe': 'azul',
  '#fae8ff': 'lilás',
  '#ffe4e6': 'rosa',
};

export function Notas() {
  const { pode } = useMeu();
  const [params] = useSearchParams();
  const arquivadas = (params.get('arquivadas') ?? '') !== '' && params.get('arquivadas') !== '0';
  useTituloDaTela(arquivadas ? 'Notas arquivadas' : 'Notas');
  const {
    data: paginas,
    error,
    isPending,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['meu', 'notas', arquivadas],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams();
      if (arquivadas) q.set('arquivadas', '1');
      if (pageParam > 0) q.set('inicio', String(pageParam));
      const s = q.toString();
      return api.get(`/meu/notas${s ? `?${s}` : ''}`, Meu.ListaNotasResposta);
    },
    getNextPageParam: (ultima) => (ultima.temMais ? ultima.proximo : undefined),
    enabled: pode('notas.view'),
  });
  if (!pode('notas.view')) return <SemPermissao />;
  if (isPending) return <Carregando />;
  if (error) return <FalhaAoCarregar erro={error} />;
  const vistas = new Set<number>();
  const data = {
    totalArquivadas: paginas.pages[0]!.totalArquivadas,
    // Uma nota que mudou de lugar entre duas páginas não aparece duas vezes.
    notas: paginas.pages.flatMap((p) => p.notas).filter((n) => !vistas.has(n.id) && vistas.add(n.id)),
  };
  const podeMexer = pode('notas.manage');
  const editar = /^\d{1,10}$/.test(params.get('editar') ?? '') ? Number(params.get('editar')) : null;
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0" id="notas-titulo" tabIndex={-1}>
          <i className="bi bi-journal-text me-2" aria-hidden="true" />
          {arquivadas ? 'Notas arquivadas' : 'Notas'}
        </h1>
        <div className="visually-hidden" aria-live="polite" id="notas-anuncio" />
        <div className="d-flex gap-2">
          {arquivadas ? (
            <Link className="btn btn-outline-secondary btn-sm" to="/meu/notas">
              <i className="bi bi-arrow-left me-1" aria-hidden="true" />
              Voltar às notas
            </Link>
          ) : (
            data.totalArquivadas > 0 && (
              <Link className="btn btn-outline-secondary btn-sm" to="/meu/notas?arquivadas=1">
                <i className="bi bi-archive me-1" aria-hidden="true" />
                Arquivadas ({data.totalArquivadas})
              </Link>
            )
          )}
        </div>
      </div>

      {podeMexer && !arquivadas && <FormularioDaNota key={editar ?? 'nova'} editar={editar} />}

      {data.notas.length === 0 ? (
        <div className="card">
          <div className="card-body text-center text-muted py-5">
            <i className="bi bi-journal fs-2 d-block mb-2 opacity-50" aria-hidden="true" />
            {arquivadas ? M.nenhumaNotaArquivada : M.nenhumaNota}
          </div>
        </div>
      ) : (
        <div className="row g-3">
          {data.notas.map((n) => (
            <div key={n.id} className="col-12 col-sm-6 col-lg-4">
              <CartaoDaNota n={n} arquivadas={arquivadas} podeMexer={podeMexer} />
            </div>
          ))}
        </div>
      )}
      {hasNextPage && (
        <div className="text-center mt-3">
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
    </>
  );
}

function CartaoDaNota({
  n,
  arquivadas,
  podeMexer,
}: {
  n: Meu.NotaResposta;
  arquivadas: boolean;
  podeMexer: boolean;
}) {
  const gravar = useGravar();
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const titulo = n.titulo || M.semTitulo;
  const alternar = (acao: 'fixar' | 'arquivar') =>
    gravar(() => api.post(`/meu/notas/${n.id}/${acao}`, Meu.NotaResposta), { silencioso: true });
  /**
   * Arquivar (ou restaurar) tira a nota da lista: o foco ia para o <body>.
   * Vai para o mesmo botão da nota seguinte (ou da anterior, ou o título da
   * tela), e a região viva anuncia (revisão 2, web2-09; o padrão do web1-06).
   */
  async function arquivar(botao: HTMLButtonElement) {
    const coluna = botao.closest('.col-12');
    const vizinho = (
      coluna?.nextElementSibling ?? coluna?.previousElementSibling
    )?.querySelector<HTMLElement>('[data-arquivar]');
    const proximo = vizinho?.dataset.arquivar ?? null;
    const r = await alternar('arquivar');
    if (!r) return;
    requestAnimationFrame(() => {
      const anuncio = document.getElementById('notas-anuncio');
      if (anuncio) anuncio.textContent = `${arquivadas ? 'Nota restaurada' : 'Nota arquivada'}: ${titulo}`;
      const alvo =
        (proximo && document.querySelector<HTMLElement>(`[data-arquivar="${proximo}"]`)) ||
        document.getElementById('notas-titulo');
      alvo?.focus();
    });
  }
  async function excluir() {
    if (!window.confirm(M.confirmarExcluirNota)) return;
    // Excluir a nota que está aberta na edição: o formulário volta ao "Nova nota".
    const aberta = params.get('editar') === String(n.id);
    await gravar(() => api.excluir(`/meu/notas/${n.id}`, Meu.GravacaoMeuResposta), {
      antesDeRecarregar: aberta
        ? () => navegar(arquivadas ? '/meu/notas?arquivadas=1' : '/meu/notas', { flushSync: true })
        : undefined,
    });
  }
  return (
    <article
      className="card h-100 meu-nota-cartao"
      data-cor={n.cor ?? ''}
      style={fundoDaNota(n.cor)}
      aria-label={titulo}
    >
      <div className="card-body">
        <div className="d-flex justify-content-between align-items-start gap-2">
          <h2 className="h6 fw-semibold mb-1 text-break">{titulo}</h2>
          {n.fixada && (
            <i className="bi bi-pin-angle-fill text-warning" title="Fixada" role="img" aria-label="Fixada" />
          )}
        </div>
        <HtmlSanitizado className="small meu-nota-corpo" html={n.conteudo ?? ''} />
      </div>
      <div className="card-footer bg-transparent d-flex justify-content-between align-items-center">
        <small className="text-muted">{dataHoraBr(n.atualizadaEm)}</small>
        {podeMexer && (
          <div className="d-flex gap-1">
            {!arquivadas && (
              <>
                <Link
                  className="btn btn-sm btn-outline-secondary py-0 px-1"
                  title="Editar"
                  aria-label={`Editar nota ${titulo}`}
                  to={`/meu/notas?editar=${n.id}`}
                >
                  <i className="bi bi-pencil" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary py-0 px-1"
                  title={n.fixada ? 'Desafixar' : 'Fixar'}
                  aria-label={`${n.fixada ? 'Desafixar' : 'Fixar'} ${titulo}`}
                  onClick={() => void alternar('fixar')}
                >
                  <i className="bi bi-pin-angle" aria-hidden="true" />
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary py-0 px-1"
              title={arquivadas ? 'Restaurar' : 'Arquivar'}
              aria-label={`${arquivadas ? 'Restaurar' : 'Arquivar'} ${titulo}`}
              data-arquivar={n.id}
              onClick={(e) => void arquivar(e.currentTarget)}
            >
              <i
                className={`bi bi-${arquivadas ? 'arrow-counterclockwise' : 'archive'}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger py-0 px-1"
              title="Excluir"
              aria-label={`Excluir ${titulo}`}
              onClick={() => void excluir()}
            >
              <i className="bi bi-trash" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

function FormularioDaNota({ editar }: { editar: number | null }) {
  const { data: nota, isPending } = useQuery({
    queryKey: ['meu', 'nota', editar],
    queryFn: () => api.get(`/meu/notas/${editar}`, Meu.NotaResposta),
    enabled: editar !== null,
    retry: false,
  });
  if (editar !== null && isPending) return <Carregando />;
  return <Formulario key={nota?.id ?? 'nova'} nota={nota ?? null} />;
}

function Formulario({ nota }: { nota: Meu.NotaResposta | null }) {
  const navegar = useNavigate();
  const gravar = useGravar();
  const [titulo, setTitulo] = useState(nota?.titulo ?? '');
  const [conteudo, setConteudo] = useState(nota ? decodificarEntidades(nota.conteudo ?? '') : '');
  const [cor, setCor] = useState(nota?.cor ?? '');
  const [enviando, setEnviando] = useState(false);
  // "Editar" numa nota do fim da lista abria o formulário milhares de pixels acima, com o foco
  // parado no link: leva a pessoa até ele e põe o foco no título (revisão 2, web2-05).
  const cartao = useRef<HTMLElement>(null);
  const campoTitulo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!nota) return;
    cartao.current?.scrollIntoView({ block: 'start' });
    campoTitulo.current?.focus({ preventScroll: true });
  }, [nota]);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    const corpo = { titulo, conteudo, cor };
    const r = await gravar(
      () =>
        nota
          ? api.put(`/meu/notas/${nota.id}`, Meu.GravacaoMeuResposta, corpo)
          : api.post('/meu/notas', Meu.GravacaoMeuResposta, corpo),
      { rota: '/meu/notas' },
    );
    setEnviando(false);
    if (!r) return;
    if (nota) {
      await navegar('/meu/notas');
    } else {
      setTitulo('');
      setConteudo('');
      setCor('');
    }
  }

  return (
    <section className="card mb-3 meu-rolar-ate" aria-labelledby="form-nota-titulo" ref={cartao}>
      <div className="card-header" id="form-nota-titulo">
        {nota ? 'Editar nota' : 'Nova nota'}
      </div>
      <div className="card-body">
        <form onSubmit={(e) => void salvar(e)}>
          <div className="mb-2">
            <label className="form-label small fw-semibold" htmlFor="n_titulo">
              Título (opcional)
            </label>
            <input
              ref={campoTitulo}
              className="form-control"
              id="n_titulo"
              maxLength={200}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
            />
          </div>
          <div className="mb-2">
            <label className="form-label small fw-semibold" htmlFor="n_conteudo">
              Conteúdo
            </label>
            <textarea
              className="form-control"
              id="n_conteudo"
              rows={5}
              aria-describedby="n_conteudo_ajuda"
              value={conteudo}
              onChange={(e) => setConteudo(e.target.value)}
            />
            <div className="form-text small" id="n_conteudo_ajuda">
              Texto simples: as quebras de linha aparecem como você digitou (para listas, comece cada linha
              com um hífen).
            </div>
          </div>
          <fieldset className="mb-3">
            <legend className="form-label small fw-semibold d-block fs-6">Cor</legend>
            {Meu.PALETA_NOTAS.map((c, i) => (
              <div key={c || 'sem'} className="form-check form-check-inline">
                <input
                  className="form-check-input"
                  type="radio"
                  name="cor"
                  id={`n_cor${i}`}
                  value={c}
                  checked={cor === c}
                  onChange={() => setCor(c)}
                />
                <label className="form-check-label small" htmlFor={`n_cor${i}`}>
                  <span
                    className="d-inline-block border rounded meu-amostra-cor"
                    data-cor={c}
                    aria-hidden="true"
                  />
                  <span className="visually-hidden">{NOMES_DAS_CORES[c] ?? c}</span>
                </label>
              </div>
            ))}
          </fieldset>
          <button className="btn btn-primary btn-sm" disabled={enviando}>
            {nota ? 'Salvar' : 'Adicionar'}
          </button>
          {nota && (
            <Link className="btn btn-link btn-sm" to="/meu/notas">
              Cancelar
            </Link>
          )}
        </form>
      </div>
    </section>
  );
}
