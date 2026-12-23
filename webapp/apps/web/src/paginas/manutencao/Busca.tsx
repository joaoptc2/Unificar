/**
 * Busca global do módulo — M/pages/search.php (MA90, MA91): equipamentos,
 * OS, peças e técnicos, até 10 de cada. Cada bloco só aparece a quem tem o
 * `.view` do recurso (XM8, DM9): o servidor manda `null` no lugar do bloco.
 * As peças e os técnicos não têm tela no app até a parte (b): aparecem sem
 * o botão de abrir.
 */
import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { useTituloDaTela } from '../../titulo';
import {
  CarregandoNoCartao,
  CHAVE,
  FalhaNoCartao,
  M,
  ouTraco,
  SeloCriticidade,
  SeloStatusEquipamento,
  SeloStatusOs,
  SemPermissao,
  urlDasEtiquetas,
  useManutencao,
  textoDoCampo as texto,
} from './comum';

const R = Manutencao;

export function BuscaManutencao() {
  const { pode } = useManutencao();
  useTituloDaTela('Busca');
  const [params] = useSearchParams();
  const navegar = useNavigate();
  const q = (params.get('q') ?? '').trim();
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => campo.current?.focus(), []);
  const busca = useQuery({
    queryKey: [...CHAVE.busca, q],
    queryFn: () => api.get(`/manutencao/busca?${new URLSearchParams({ q }).toString()}`, R.BuscaResposta),
    enabled: pode('search.view') && q !== '',
    placeholderData: keepPreviousData,
  });

  if (!pode('search.view')) return <SemPermissao />;

  function buscar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const termo = texto(new FormData(e.currentTarget).get('q'));
    void navegar(`/manutencao/busca?${new URLSearchParams({ q: termo }).toString()}`);
  }

  const r = busca.data;
  const total = r
    ? (r.equipamentos?.length ?? 0) + (r.os?.length ?? 0) + (r.pecas?.length ?? 0) + (r.tecnicos?.length ?? 0)
    : 0;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-search me-2" aria-hidden="true" />
          Busca
        </h1>
      </div>

      <div className="filter-panel mb-3">
        <form key={q} className="row g-2 align-items-end" onSubmit={buscar} role="search">
          <div className="col">
            <input
              ref={campo}
              type="text"
              className="form-control"
              name="q"
              defaultValue={q}
              aria-label="Buscar"
              placeholder="Buscar equipamentos (nome, código de identificação, série), OS, peças, técnicos..."
            />
          </div>
          <div className="col-auto">
            <button type="submit" className="btn btn-primary btn-sm">
              <i className="bi bi-search me-1" aria-hidden="true" /> Buscar
            </button>
          </div>
        </form>
      </div>

      {q !== '' && busca.isPending && <CarregandoNoCartao />}
      {q !== '' && busca.isError && (
        <FalhaNoCartao
          mensagem={busca.error instanceof ErroDaApi ? busca.error.message : 'Não foi possível buscar.'}
          tentar={() => void busca.refetch()}
        />
      )}
      {q !== '' && r && r.curta && (
        <div className="alert alert-info">
          <i className="bi bi-info-circle me-1" aria-hidden="true" /> {M.buscaCurta}
        </div>
      )}
      {q !== '' && r && !r.curta && total === 0 && (
        <div className="text-center py-5">
          <i className="bi bi-search text-muted display-4" aria-hidden="true" />
          <h2 className="h5 mt-3 text-muted">Nenhum resultado para &quot;{r.q}&quot;</h2>
          <p className="text-muted">Tente termos diferentes ou mais curtos.</p>
        </div>
      )}
      {q !== '' && r && !r.curta && total > 0 && (
        <div className={busca.isPlaceholderData ? 'man-lista-atualizando' : undefined}>
          <p className="text-muted small mb-3" role="status">
            {total} resultado(s) para &quot;{r.q}&quot;
          </p>

          {r.equipamentos && r.equipamentos.length > 0 && (
            <Bloco icone="bi-hdd-rack" titulo={`Equipamentos (${r.equipamentos.length})`}>
              <thead>
                <tr>
                  <th scope="col">Identificação</th>
                  <th scope="col">Nome</th>
                  <th scope="col">Cód. patrimonial</th>
                  <th scope="col">Criticidade</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="visually-hidden">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {r.equipamentos.map((e) => (
                  <tr key={e.id}>
                    <td data-rotulo="Identificação">
                      <Link
                        to={`/manutencao/equipamentos/${e.id}`}
                        className="font-monospace fw-semibold text-decoration-none text-nowrap"
                      >
                        {R.formatarCodigo(e.codigo ?? '') || '—'}
                      </Link>
                    </td>
                    <td data-rotulo="Nome" className="man-quebra">
                      <strong>{e.nome}</strong>
                    </td>
                    <td className="text-muted" data-rotulo="Cód. patrimonial">
                      {ouTraco(e.codigoPatrimonial)}
                    </td>
                    <td data-rotulo="Criticidade">
                      <SeloCriticidade valor={e.criticidade} />
                    </td>
                    <td data-rotulo="Status">
                      <SeloStatusEquipamento valor={e.status} />
                    </td>
                    <td className="text-end acoes">
                      <Link
                        to={`/manutencao/equipamentos/${e.id}`}
                        className="btn btn-outline-primary btn-action me-1"
                        title="Histórico"
                        aria-label={`Histórico de ${e.nome}`}
                      >
                        <i className="bi bi-clock-history" aria-hidden="true" />
                      </Link>
                      <a
                        href={urlDasEtiquetas(PREFIXO_API, [e.id])}
                        className="btn btn-outline-secondary btn-action"
                        title="Etiqueta"
                        aria-label={`Etiqueta de ${e.nome} (abre em nova aba)`}
                        target="_blank"
                        rel="noopener"
                      >
                        <i className="bi bi-upc" aria-hidden="true" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Bloco>
          )}

          {r.os && r.os.length > 0 && (
            <Bloco icone="bi-clipboard-check" titulo={`Ordens de Serviço (${r.os.length})`}>
              <thead>
                <tr>
                  <th scope="col">OS</th>
                  <th scope="col">Título</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="visually-hidden">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {r.os.map((o) => (
                  <tr key={o.id}>
                    <td data-rotulo="OS">
                      <strong>{o.numero}</strong>
                    </td>
                    <td data-rotulo="Título" className="man-quebra">
                      {o.titulo}
                    </td>
                    <td data-rotulo="Status">
                      <SeloStatusOs valor={o.status} />
                    </td>
                    <td className="text-end acoes">
                      <Link
                        to={`/manutencao/os/${o.id}`}
                        className="btn btn-outline-primary btn-action"
                        title="Abrir"
                        aria-label={`Abrir a OS ${o.numero}`}
                      >
                        <i className="bi bi-eye" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Bloco>
          )}

          {r.pecas && r.pecas.length > 0 && (
            <Bloco icone="bi-box-seam" titulo={`Peças (${r.pecas.length})`}>
              <thead>
                <tr>
                  <th scope="col">Nome</th>
                  <th scope="col">Código</th>
                  <th scope="col">Estoque</th>
                </tr>
              </thead>
              <tbody>
                {r.pecas.map((p) => (
                  <tr key={p.id}>
                    <td data-rotulo="Nome" className="man-quebra">
                      <strong>{p.nome}</strong>
                    </td>
                    <td className="text-muted" data-rotulo="Código">
                      {ouTraco(p.codigo)}
                    </td>
                    <td data-rotulo="Estoque">
                      <span className={`badge ${p.quantidade <= p.minimo ? 'bg-danger' : 'bg-success'}`}>
                        {p.quantidade}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Bloco>
          )}

          {r.tecnicos && r.tecnicos.length > 0 && (
            <Bloco icone="bi-person-badge" titulo={`Técnicos (${r.tecnicos.length})`}>
              <thead>
                <tr>
                  <th scope="col">Nome</th>
                  <th scope="col">Especialidade</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {r.tecnicos.map((t) => (
                  <tr key={t.id}>
                    <td data-rotulo="Nome" className="man-quebra">
                      <strong>{t.nome}</strong>
                    </td>
                    <td data-rotulo="Especialidade">{ouTraco(t.especialidade)}</td>
                    <td data-rotulo="Status">
                      <span className={`badge badge-${t.status}`}>{t.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Bloco>
          )}
        </div>
      )}
    </>
  );
}

function Bloco({ icone, titulo, children }: { icone: string; titulo: string; children: ReactNode }) {
  return (
    <div className="card border-0 shadow-sm mb-3">
      <div className="card-header bg-white fw-semibold">
        <h2 className="fs-6 fw-semibold mb-0">
          <i className={`bi ${icone} me-1`} aria-hidden="true" /> {titulo}
        </h2>
      </div>
      <div className="card-body p-0">
        <div className="table-responsive">
          <table className="table table-sm table-hover mb-0 tabela-empilhada">{children}</table>
        </div>
      </div>
    </div>
  );
}
