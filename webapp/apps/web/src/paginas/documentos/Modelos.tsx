/**
 * Templates de Indicadores — M/views/indicators/templates.php (DI75–DI77):
 * o catálogo fixo de 34 modelos por categoria, com os filtros "Categoria" e
 * "Buscar" pela URL e o "Usar este template", que abre o cadastro já
 * preenchido. A descrição é cortada nos mesmos 120 do PHP, em caracteres
 * (XI10: o PHP corta em bytes e some com um acento partido).
 */
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { useTituloDaTela } from '../../titulo';
import { FalhaNaLista, M, PaginaDeErroDoModulo, useDocumentos } from './comum';
import { CHAVE_IND, cortar } from './indicadoresComum';

const ICONES: Record<string, string> = {
  Gestão: 'bi-building',
  Mortalidade: 'bi-heart-pulse',
  'Controle de Infecção': 'bi-shield-plus',
  'Segurança do Paciente': 'bi-shield-check',
  'Centro Cirúrgico': 'bi-scissors',
  Obstetrícia: 'bi-gender-female',
  'Pronto-Socorro': 'bi-lightning',
  Satisfação: 'bi-emoji-smile',
  Farmácia: 'bi-capsule',
  Financeiro: 'bi-cash-coin',
};

function Filtros({
  categorias,
  categoria,
  busca,
  aplicar,
}: {
  categorias: string[];
  categoria: string;
  busca: string;
  aplicar: (q: URLSearchParams) => void;
}) {
  const [cat, setCat] = useState(categoria);
  const [texto, setTexto] = useState(busca);
  function filtrar(e: FormEvent) {
    e.preventDefault();
    const q = new URLSearchParams();
    if (cat !== '') q.set('categoria', cat);
    if (texto !== '') q.set('busca', texto);
    aplicar(q);
  }
  return (
    <div className="filter-panel mb-3">
      <form className="row g-2 align-items-end" role="search" aria-label="Filtros" onSubmit={filtrar}>
        <div className="col-md-3">
          <label className="form-label" htmlFor="mod-filtro-categoria">
            Categoria
          </label>
          <select
            id="mod-filtro-categoria"
            className="form-select form-select-sm"
            value={categorias.includes(cat) ? cat : ''}
            onChange={(e) => setCat(e.target.value)}
          >
            <option value="">Todas</option>
            {categorias.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="col-md-7">
          <label className="form-label" htmlFor="mod-filtro-busca">
            Buscar
          </label>
          <input
            id="mod-filtro-busca"
            type="text"
            className="form-control form-control-sm"
            placeholder="Nome ou descrição..."
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </div>
        <div className="col-md-2">
          <button type="submit" className="btn btn-outline-primary btn-sm w-100">
            <i className="bi bi-search me-1" aria-hidden="true" />
            Filtrar
          </button>
        </div>
      </form>
    </div>
  );
}

export function Modelos() {
  const { pode } = useDocumentos();
  useTituloDaTela('Templates de Indicadores');
  const [params, setParams] = useSearchParams();
  const categoria = params.get('categoria') ?? '';
  const busca = params.get('busca') ?? '';
  const q = new URLSearchParams();
  if (categoria !== '') q.set('categoria', categoria);
  if (busca !== '') q.set('busca', busca);
  const qs = q.toString();
  const consulta = useQuery({
    queryKey: [...CHAVE_IND, 'modelos', qs],
    queryFn: () =>
      api.get(`/documentos/indicadores/modelos${qs ? `?${qs}` : ''}`, Documentos.ListaModelosResposta),
    enabled: pode('indicators.create'),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });

  if (!pode('indicators.create')) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;
  const dados = consulta.data;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-collection me-2" aria-hidden="true" />
          Templates de Indicadores
        </h1>
        <div className="d-flex gap-2 flex-wrap">
          <Link to="/documentos/indicadores/novo" className="btn btn-primary btn-sm">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" />
            Criar em branco
          </Link>
          <Link to="/documentos/indicadores" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" />
            Voltar
          </Link>
        </div>
      </div>

      <p className="text-muted small mb-3">
        Indicadores pré-configurados baseados em referências nacionais e internacionais (ONA, JCI, ANVISA,
        ANAHP, IHI, OMS), incluindo indicadores financeiros. Selecione um template para criar o indicador com
        variáveis, fórmula e meta já preenchidos.
      </p>

      <Filtros
        key={params.toString()}
        categorias={dados?.categorias ?? Documentos.categoriasDosModelos()}
        categoria={categoria}
        busca={busca}
        aplicar={setParams}
      />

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
              consulta.error instanceof ErroDaApi ? consulta.error.message : 'Não foi possível carregar.'
            }
            tentar={() => void consulta.refetch()}
          />
        </div>
      )}
      {dados && dados.grupos.length === 0 && (
        <div className="card border-0 shadow-sm">
          <div className="card-body text-center py-5 text-muted">
            Nenhum template encontrado para os filtros selecionados.
          </div>
        </div>
      )}
      {dados?.grupos.map((g, i) => (
        <section key={g.categoria} aria-labelledby={`modelos-cat-${i}`}>
          <h2 className="h6 fw-bold text-muted mt-4 mb-2" id={`modelos-cat-${i}`}>
            <i className={`bi ${ICONES[g.categoria] ?? 'bi-tag'} me-1`} aria-hidden="true" />
            {g.categoria}
            <span className="badge bg-secondary ms-1">{g.modelos.length}</span>
          </h2>
          <div className="row g-3 mb-3">
            {g.modelos.map((t) => (
              <div className="col-md-6 col-lg-4" key={t.slug}>
                <div className="card border-0 shadow-sm h-100">
                  <div className="card-body">
                    <h3 className="h6 fw-semibold mb-1">{t.nome}</h3>
                    <p className="text-muted small mb-2">{cortar(t.descricao, 120)}</p>
                    <div className="d-flex flex-wrap gap-1 mb-2">
                      <span className="badge bg-light text-dark doc-selo-pequeno doc-selo-quebra">
                        <i className="bi bi-bullseye me-1" aria-hidden="true" />
                        Meta: {t.meta ?? '—'} {t.unidade}
                      </span>
                      {t.referencia !== null && t.referencia !== 0 && (
                        <span className="badge bg-light text-dark doc-selo-pequeno">
                          <i className="bi bi-bar-chart me-1" aria-hidden="true" />
                          Bench: {t.referencia}
                        </span>
                      )}
                      {t.acreditacao && (
                        <span className="badge bg-info text-white doc-selo-pequeno doc-selo-quebra">
                          {t.acreditacao}
                        </span>
                      )}
                    </div>
                    <div className="small text-muted mb-2 doc-quebra">
                      <strong>Fórmula:</strong> <code className="small">{t.formula}</code>
                    </div>
                    <div className="small text-muted mb-3">
                      <strong>Variáveis:</strong>{' '}
                      {t.variaveis.map((v) => (
                        <span key={v.codigo} className="badge bg-light text-dark font-monospace me-1">
                          {v.codigo}
                        </span>
                      ))}
                    </div>
                    <Link
                      to={`/documentos/indicadores/novo?modelo=${encodeURIComponent(t.slug)}`}
                      className="btn btn-primary btn-sm w-100"
                      aria-label={`Usar este template: ${t.nome}`}
                    >
                      <i className="bi bi-plus-lg me-1" aria-hidden="true" />
                      Usar este template
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
