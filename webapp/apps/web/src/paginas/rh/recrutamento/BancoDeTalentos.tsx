/**
 * Banco de talentos (RH11; docs/porte-rh-parte-c.md RHC66–RHC69, XR219):
 * a lista com busca, área e páginas (V/talent_pool/index.php), o CSV pelo
 * cliente da API (a recusa acima do teto vira aviso, não um arquivo) e a
 * ficha (V/talent_pool/show.php). O currículo vem pela rota autenticada.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { useTituloDaTela } from '../../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  FalhaNoCartao,
  PaginacaoRh,
  SemPermissao,
  textoDoErro,
  useRh,
} from '../comum';
import { Cabecalho, CHAVE_C, dataCurta, urlDoArquivoParteC } from '../parteC';

export function BancoDeTalentos() {
  const { pode } = useRh();
  useTituloDaTela('Banco de Talentos');
  const cliente = useQueryClient();
  const [params, setParams] = useSearchParams();
  const busca = params.get('busca') ?? '';
  const area = params.get('area') ?? '';
  const pagina = Math.max(1, Number(params.get('pagina') ?? 1) || 1);
  const [buscaDigitada, setBuscaDigitada] = useState(busca);
  const [areaEscolhida, setAreaEscolhida] = useState(area);
  const [ocupado, setOcupado] = useState(false);
  const consulta = useQuery({
    queryKey: [...CHAVE_C.banco, busca, area, pagina],
    queryFn: () => {
      const q = new URLSearchParams();
      if (busca) q.set('busca', busca);
      if (area) q.set('area', area);
      if (pagina > 1) q.set('pagina', String(pagina));
      return api.get(`/rh/banco-de-talentos${q.toString() ? `?${q.toString()}` : ''}`, RH.BancoDeTalentos);
    },
    enabled: pode('talent_pool.view'),
  });
  if (!pode('talent_pool.view')) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = new URLSearchParams();
    if (buscaDigitada.trim()) q.set('busca', buscaDigitada.trim());
    if (areaEscolhida) q.set('area', areaEscolhida);
    setParams(q);
  }

  async function exportar() {
    if (ocupado) return;
    setOcupado(true);
    try {
      await api.baixar('/rh/banco-de-talentos/exportar.csv', 'banco_talentos.csv', 'text/csv');
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha, 'Não foi possível exportar. Tente novamente.'));
    } finally {
      setOcupado(false);
    }
  }

  async function remover(id: number) {
    if (ocupado || !window.confirm('Remover do banco de talentos?')) return;
    setOcupado(true);
    try {
      const r = await api.excluir(`/rh/banco-de-talentos/${id}`, RH.GravacaoParteC);
      avisarRh('sucesso', r.mensagem);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await cliente.invalidateQueries({ queryKey: CHAVE_C.banco });
    }
  }

  const d = consulta.data;
  return (
    <>
      <Cabecalho icone="bi-person-lines-fill" titulo="Banco de Talentos">
        {pode('talent_pool.export') && (
          <button
            type="button"
            className="btn btn-outline-success btn-sm"
            aria-busy={ocupado}
            onClick={() => void exportar()}
          >
            <i className="bi bi-file-earmark-excel me-1" aria-hidden="true" /> Exportar
          </button>
        )}
      </Cabecalho>
      <div className="filter-panel">
        <form
          className="row g-2 align-items-end"
          onSubmit={filtrar}
          role="search"
          aria-label="Filtrar o banco de talentos"
        >
          <div className="col-md-4">
            <label className="form-label" htmlFor="banco-busca">
              Buscar
            </label>
            <input
              id="banco-busca"
              type="search"
              className="form-control form-control-sm"
              placeholder="Nome, e-mail ou área..."
              maxLength={200}
              value={buscaDigitada}
              onChange={(e) => setBuscaDigitada(e.target.value)}
            />
          </div>
          <div className="col-md-3">
            <label className="form-label" htmlFor="banco-area">
              Área
            </label>
            <select
              id="banco-area"
              className="form-select form-select-sm"
              value={areaEscolhida}
              onChange={(e) => setAreaEscolhida(e.target.value)}
            >
              <option value="">Todas</option>
              {(d?.areas ?? []).map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-3 d-flex gap-1">
            <button type="submit" className="btn btn-primary btn-sm">
              <i className="bi bi-search me-1" aria-hidden="true" />
              Filtrar
            </button>
            <Link
              to="/rh/banco-de-talentos"
              className="btn btn-outline-secondary btn-sm"
              onClick={() => {
                setBuscaDigitada('');
                setAreaEscolhida('');
              }}
            >
              Limpar
            </Link>
          </div>
        </form>
      </div>
      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {consulta.isPending ? (
            <CarregandoNoCartao />
          ) : consulta.isError || !d ? (
            <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />
          ) : (
            <div className="table-responsive">
              <table className="table table-hover mb-0">
                <caption className="visually-hidden">Candidatos no banco de talentos</caption>
                <thead className="table-light">
                  <tr>
                    <th scope="col">Nome</th>
                    <th scope="col">E-mail</th>
                    <th scope="col">Telefone</th>
                    <th scope="col">Área</th>
                    <th scope="col">Vaga Original</th>
                    <th scope="col">Currículo</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.itens.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-4">
                        Nenhum candidato no banco de talentos.
                      </td>
                    </tr>
                  ) : (
                    d.itens.map((c) => (
                      <tr key={c.id}>
                        <td className="fw-semibold">{c.nome}</td>
                        <td className="text-break">{c.email}</td>
                        <td>{c.telefone || '-'}</td>
                        <td>{c.area || '-'}</td>
                        <td>
                          <small>{c.vaga ?? '-'}</small>
                        </td>
                        <td>
                          {c.curriculo ? (
                            <a
                              href={urlDoArquivoParteC('resume', c.id)}
                              target="_blank"
                              rel="noopener"
                              className="btn btn-outline-primary btn-action"
                              aria-label={`Baixar o currículo de ${c.nome}`}
                            >
                              <i className="bi bi-download" aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="text-muted">-</span>
                          )}
                        </td>
                        <td className="text-end text-nowrap">
                          <Link
                            to={`/rh/banco-de-talentos/${c.id}`}
                            className="btn btn-outline-primary btn-action"
                            title="Ver"
                            aria-label={`Ver ${c.nome}`}
                          >
                            <i className="bi bi-eye" aria-hidden="true" />
                          </Link>{' '}
                          {pode('talent_pool.delete') && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Remover"
                              aria-label={`Remover ${c.nome} do banco de talentos`}
                              disabled={ocupado}
                              onClick={() => void remover(c.id)}
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {d && d.paginacao.total > 0 && (
          <div className="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
            <small className="text-muted">{d.paginacao.total} candidato(s)</small>
            <PaginacaoRh pagina={d.paginacao.pagina} paginas={d.paginacao.paginas} />
          </div>
        )}
      </div>
    </>
  );
}

export function FichaDoBanco() {
  const { pode } = useRh();
  const id = Number(useParams().id ?? 0);
  const navegar = useNavigate();
  const consulta = useQuery({
    queryKey: [...CHAVE_C.banco, 'ficha', id],
    queryFn: () => api.get(`/rh/banco-de-talentos/${id}`, RH.FichaDoBanco),
    enabled: pode('talent_pool.view') && id > 0,
    retry: false,
  });
  useTituloDaTela(consulta.data?.nome ?? 'Banco de Talentos');
  if (!pode('talent_pool.view')) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return (
      <>
        <div className="alert alert-danger" role="alert">
          {consulta.error.message}
        </div>
        <Link to="/rh/banco-de-talentos" className="btn btn-outline-secondary btn-sm">
          Voltar
        </Link>
      </>
    );
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  const c = consulta.data;
  const campo = (rotulo: string, valor: ReactNode, forte = false) => (
    <div className="col-6">
      <small className="text-muted">{rotulo}</small>
      <div className={`${forte ? 'fw-semibold ' : ''}text-break`}>{valor}</div>
    </div>
  );
  return (
    <>
      <Cabecalho icone="bi-person-lines-fill" titulo={c.nome}>
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm"
          onClick={() => void navegar('/rh/banco-de-talentos')}
        >
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </button>
      </Cabecalho>
      <div className="row g-3">
        <div className="col-md-6">
          <section className="card border-0 shadow-sm" aria-labelledby="ficha-dados">
            <div className="card-header bg-white fw-semibold" id="ficha-dados">
              Dados do Candidato
            </div>
            <div className="card-body">
              <div className="row g-2">
                {campo('Nome', c.nome, true)}
                {campo('E-mail', c.email)}
                {campo('Telefone', c.telefone || '-')}
                {campo('CPF', c.cpf || '-')}
                {campo('Área', c.area || '-')}
                {campo('Vaga Original', c.vaga ?? '-')}
                {campo(
                  'Status',
                  <span className="badge bg-secondary">{RH.rotuloSituacaoCandidato(c.situacao)}</span>,
                )}
                {campo('Data de Inscrição', dataCurta(c.inscritoEm.slice(0, 10)))}
              </div>
            </div>
          </section>
        </div>
        <div className="col-md-6">
          <section className="card border-0 shadow-sm" aria-labelledby="ficha-experiencia">
            <div className="card-header bg-white fw-semibold" id="ficha-experiencia">
              Experiência
            </div>
            <div className="card-body">
              {c.experiencia ? (
                <p className="texto-livre">{c.experiencia}</p>
              ) : (
                <p className="text-muted">Nenhuma experiência informada.</p>
              )}
            </div>
          </section>
          {c.curriculo && (
            <div className="card border-0 shadow-sm mt-3">
              <div className="card-body text-center">
                <a
                  href={urlDoArquivoParteC('resume', c.id)}
                  target="_blank"
                  rel="noopener"
                  className="btn btn-primary"
                >
                  <i className="bi bi-file-earmark-pdf me-1" aria-hidden="true" /> Baixar Currículo
                </a>
              </div>
            </div>
          )}
          {c.notas && (
            <section className="card border-0 shadow-sm mt-3" aria-labelledby="ficha-notas">
              <div className="card-header bg-white fw-semibold" id="ficha-notas">
                Notas
              </div>
              <div className="card-body">
                <p className="small texto-livre">{c.notas}</p>
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
