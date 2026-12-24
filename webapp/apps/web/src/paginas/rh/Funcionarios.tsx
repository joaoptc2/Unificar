/**
 * Lista de funcionários — views/employees/index.php (RHA23–RHA27): filtros
 * pela URL (busca, situação, departamento, contrato, página), "Exportar CSV"
 * com a situação e o departamento (XR11), "Novo Funcionário", a foto
 * pequena, o nome com o e-mail embaixo, o CPF mascarado (XR7) e a paginação
 * do Pagination.php.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, BASE } from '../../api';
import { useTituloDaTela } from '../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  CHAVE,
  dataBr,
  FalhaNoCartao,
  L,
  PaginacaoRh,
  SeloSituacao,
  SemPermissao,
  textoDoErro,
  useRh,
} from './comum';
import { FotoDoFuncionario } from './Foto';

const FILTROS = ['busca', 'situacao', 'departamento', 'contrato'] as const;
type Filtros = Record<(typeof FILTROS)[number], string>;
const filtrosDa = (p: URLSearchParams): Filtros => ({
  busca: p.get('busca') ?? '',
  situacao: p.get('situacao') ?? '',
  departamento: p.get('departamento') ?? '',
  contrato: p.get('contrato') ?? '',
});

/** Rótulos do select de contrato (index.php). */
export const ROTULOS_CONTRATO: Record<RH.Contrato, string> = {
  CLT: 'CLT',
  PJ: 'PJ',
  Temporario: 'Temporário',
  Estagio: 'Estágio',
  Terceirizado: 'Terceirizado',
};

export function Funcionarios() {
  const { pode } = useRh();
  useTituloDaTela('Funcionários');
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navegar = useNavigate();
  // Os seletores seguem a URL (o departamento chega depois da lista).
  const [filtros, setFiltros] = useState<Filtros>(() => filtrosDa(params));
  const [baixando, setBaixando] = useState(false);
  useEffect(() => setFiltros(filtrosDa(params)), [params]);

  const consulta = useMemo(() => {
    const q = new URLSearchParams();
    const f = filtrosDa(params);
    if (f.busca) q.set('busca', f.busca.slice(0, L.caracteresBusca));
    if (f.situacao) q.set('status', f.situacao);
    if (f.departamento) q.set('departamento', f.departamento);
    if (f.contrato) q.set('contrato', f.contrato);
    const pagina = params.get('pagina');
    if (pagina) q.set('p', pagina);
    return q.toString();
  }, [params]);

  const lista = useQuery({
    queryKey: [...CHAVE.funcionarios, 'lista', consulta],
    queryFn: () => api.get(`/rh/funcionarios${consulta ? `?${consulta}` : ''}`, RH.ListaFuncionariosResposta),
    enabled: pode('employees.view'),
    placeholderData: keepPreviousData,
  });

  if (!pode('employees.view')) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = new URLSearchParams();
    for (const f of FILTROS) {
      const v = filtros[f].trim();
      if (v !== '') q.set(f, v);
    }
    const qs = q.toString();
    void navegar(`${pathname}${qs ? `?${qs}` : ''}`);
  }

  // O CSV leva só a situação e o departamento (como o link do PHP).
  const csv = new URLSearchParams();
  const atuais = filtrosDa(params);
  if (atuais.situacao) csv.set('status', atuais.situacao);
  if (atuais.departamento) csv.set('departamento', atuais.departamento);
  const urlCsv = `${BASE}/api/rh/funcionarios/exportar.csv${csv.toString() ? `?${csv.toString()}` : ''}`;

  async function exportar() {
    if (baixando) return;
    setBaixando(true);
    try {
      await api.baixar(urlCsv.slice(BASE.length + 4), 'funcionarios.csv', 'text/csv');
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha, 'Não foi possível exportar. Tente novamente.'));
    } finally {
      setBaixando(false);
    }
  }

  const dados = lista.data;
  const podeEditar = pode('employees.edit');

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-people me-2" aria-hidden="true" />
          Funcionários
        </h1>
        <div className="d-flex gap-2 flex-wrap">
          {(dados?.podeExportar ?? pode('employees.export')) && (
            <a
              href={urlCsv}
              className="btn btn-outline-success btn-sm"
              aria-busy={baixando}
              onClick={(e) => {
                // Pelo cliente da API: a recusa (mais de 20 mil linhas) vira aviso, não um arquivo .json.
                e.preventDefault();
                void exportar();
              }}
            >
              <i className="bi bi-file-earmark-excel me-1" aria-hidden="true" /> Exportar CSV
            </a>
          )}
          {(dados?.podeCriar ?? pode('employees.create')) && (
            <Link to="/rh/funcionarios/novo" className="btn btn-primary btn-sm">
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo Funcionário
            </Link>
          )}
        </div>
      </div>

      <div className="filter-panel">
        <form
          className="row g-2 align-items-end"
          onSubmit={filtrar}
          role="search"
          aria-label="Filtrar funcionários"
        >
          <div className="col-md-3">
            <label className="form-label" htmlFor="rh-busca">
              Buscar
            </label>
            <input
              id="rh-busca"
              type="text"
              name="busca"
              className="form-control form-control-sm"
              placeholder="Nome, CPF ou e-mail..."
              maxLength={L.caracteresBusca}
              value={filtros.busca}
              onChange={(e) => setFiltros({ ...filtros, busca: e.target.value })}
            />
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="rh-situacao">
              Status
            </label>
            <select
              id="rh-situacao"
              className="form-select form-select-sm"
              value={filtros.situacao}
              onChange={(e) => setFiltros({ ...filtros, situacao: e.target.value })}
            >
              <option value="">Todos</option>
              <option value="ativo">Ativo</option>
              <option value="afastado">Afastado</option>
              <option value="desligado">Desligado</option>
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="rh-departamento">
              Departamento
            </label>
            <select
              id="rh-departamento"
              className="form-select form-select-sm"
              value={filtros.departamento}
              onChange={(e) => setFiltros({ ...filtros, departamento: e.target.value })}
            >
              <option value="">Todos</option>
              {dados?.departamentos.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.rotulo}
                </option>
              ))}
              {/* O departamento da URL que ainda não chegou (ou ficou inativo) continua escolhido. */}
              {filtros.departamento !== '' &&
                dados &&
                !dados.departamentos.some((d) => String(d.id) === filtros.departamento) && (
                  <option value={filtros.departamento}>—</option>
                )}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="rh-contrato">
              Contrato
            </label>
            <select
              id="rh-contrato"
              className="form-select form-select-sm"
              value={filtros.contrato}
              onChange={(e) => setFiltros({ ...filtros, contrato: e.target.value })}
            >
              <option value="">Todos</option>
              {RH.CONTRATOS.map((c) => (
                <option key={c} value={c}>
                  {ROTULOS_CONTRATO[c]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-3 d-flex gap-1">
            <button type="submit" className="btn btn-primary btn-sm">
              <i className="bi bi-search me-1" aria-hidden="true" />
              Filtrar
            </button>
            <Link to="/rh/funcionarios" className="btn btn-outline-secondary btn-sm">
              Limpar
            </Link>
          </div>
        </form>
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending ? (
            <CarregandoNoCartao />
          ) : lista.isError && !dados ? (
            <FalhaNoCartao mensagem={textoDoErro(lista.error)} tentar={() => void lista.refetch()} />
          ) : (
            <div className="table-responsive">
              <table className="table table-hover mb-0" aria-busy={lista.isFetching}>
                <caption className="visually-hidden">Funcionários</caption>
                <thead className="table-light">
                  <tr>
                    <th scope="col">Funcionário</th>
                    <th scope="col">CPF</th>
                    <th scope="col">Departamento</th>
                    <th scope="col">Cargo</th>
                    <th scope="col">Admissão</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dados && dados.itens.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-4">
                        Nenhum funcionário encontrado.
                      </td>
                    </tr>
                  ) : (
                    dados?.itens.map((f) => (
                      <tr key={f.id}>
                        <td>
                          <div className="d-flex align-items-center">
                            <FotoDoFuncionario id={f.id} temFoto={f.temFoto} />
                            <div className="text-break">
                              <Link
                                to={`/rh/funcionarios/${f.id}`}
                                className="fw-semibold text-decoration-none"
                              >
                                {f.nome}
                              </Link>
                              {f.email && <div className="text-muted small">{f.email}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="text-nowrap">{f.cpfMascarado}</td>
                        <td>{f.departamento ?? '-'}</td>
                        <td>{f.cargo ?? '-'}</td>
                        <td>{dataBr(f.admissao)}</td>
                        <td>
                          <SeloSituacao status={f.status} />
                        </td>
                        <td className="text-end text-nowrap">
                          <Link
                            to={`/rh/funcionarios/${f.id}`}
                            className="btn btn-outline-primary btn-action"
                            title="Ver"
                            aria-label={`Ver ${f.nome}`}
                          >
                            <i className="bi bi-eye" aria-hidden="true" />
                          </Link>{' '}
                          {podeEditar && (
                            <Link
                              to={`/rh/funcionarios/${f.id}/editar`}
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar ${f.nome}`}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </Link>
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
        {dados && dados.paginacao.total > 0 && (
          <div className="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
            <small className="text-muted">{dados.paginacao.total} funcionário(s) encontrado(s)</small>
            <PaginacaoRh pagina={dados.paginacao.pagina} paginas={dados.paginacao.paginas} />
          </div>
        )}
      </div>
    </>
  );
}
