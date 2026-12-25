/**
 * Onboarding e offboarding (RH12; docs/porte-rh-parte-c.md RHC71–RHC77,
 * XR221, DR211): o painel (V/onboarding/index.php), o modelo
 * (show.php), o novo modelo (template_form.php), a atribuição (assign.php)
 * e o progresso do funcionário (progress.php). Não há edição de modelo
 * (decisão de produto do PHP, DR211).
 */
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { useTituloDaTela } from '../../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  ErrosDoFormulario,
  FalhaNoCartao,
  SemPermissao,
  textoDoErro,
  ucfirst,
  useRh,
} from '../comum';
import { Cabecalho, CHAVE_C, dataHoraCurta, LC, OpcoesDeDepartamento } from '../parteC';

const seloTipo = (t: string) => (t === 'onboarding' ? 'bg-success' : 'bg-warning text-dark');
const GERIR = 'onboarding.manage_templates';

// ---------------------------------------------------------------------------
// Painel

export function PainelOnboarding() {
  const { pode } = useRh();
  useTituloDaTela('Onboarding / Offboarding');
  const consulta = useQuery({
    queryKey: CHAVE_C.onboarding,
    queryFn: () => api.get('/rh/onboarding', RH.PainelOnboarding),
    enabled: pode('onboarding.view'),
  });
  if (!pode('onboarding.view')) return <SemPermissao />;
  const d = consulta.data;
  const abertos = d ? d.checklists.filter((a) => a.feitos < a.total).length : 0;
  return (
    <>
      <Cabecalho icone="bi-list-check" titulo="Onboarding / Offboarding">
        {pode(GERIR) && (
          <>
            <Link to="/rh/onboarding/modelos/novo" className="btn btn-primary btn-sm">
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo Template
            </Link>
            <Link to="/rh/onboarding/atribuir" className="btn btn-outline-primary btn-sm">
              <i className="bi bi-person-plus me-1" aria-hidden="true" /> Atribuir Checklist
            </Link>
          </>
        )}
      </Cabecalho>
      {consulta.isPending ? (
        <CarregandoNoCartao />
      ) : consulta.isError || !d ? (
        <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />
      ) : (
        <>
          <section className="card border-0 shadow-sm mb-4" aria-labelledby="onb-andamento">
            <div className="card-header bg-transparent d-flex justify-content-between align-items-center flex-wrap gap-2">
              <h2 className="h6 fw-semibold mb-0" id="onb-andamento">
                <i className="bi bi-person-check me-2" aria-hidden="true" />
                Checklists em andamento
              </h2>
              {d.checklists.length > 0 && (
                <span className="badge text-bg-secondary">
                  {abertos} em aberto de {d.checklists.length}
                </span>
              )}
            </div>
            {d.checklists.length === 0 ? (
              <div className="card-body text-center text-muted py-4">
                Nenhum checklist atribuído ainda.{' '}
                {pode(GERIR) && (
                  <>
                    <Link to="/rh/onboarding/atribuir">Atribuir a um funcionário</Link>.
                  </>
                )}
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table table-sm table-hover align-middle mb-0">
                  <caption className="visually-hidden">Checklists em andamento</caption>
                  <thead>
                    <tr>
                      <th scope="col">Funcionário</th>
                      <th scope="col">Tipo</th>
                      <th scope="col" className="rh-col-progresso">
                        Progresso
                      </th>
                      <th scope="col">Última baixa</th>
                      <th scope="col">
                        <span className="visually-hidden">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.checklists.map((a) => {
                      const pct = a.total > 0 ? Math.round((a.feitos * 100) / a.total) : 0;
                      const fim = a.feitos >= a.total;
                      return (
                        <tr key={`${a.funcionarioId}-${a.tipo}`}>
                          <td className="fw-semibold">
                            {a.nome}
                            {a.situacaoFuncionario !== 'ativo' && (
                              <span className="badge text-bg-light border ms-1">{a.situacaoFuncionario}</span>
                            )}
                          </td>
                          <td>
                            <span className={`badge ${seloTipo(a.tipo)}`}>{ucfirst(a.tipo)}</span>
                          </td>
                          <td>
                            <div
                              className="progress rh-barra-alta"
                              role="progressbar"
                              aria-valuenow={pct}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`${a.feitos} de ${a.total} itens concluídos`}
                            >
                              <div
                                className={`progress-bar${fim ? ' bg-success' : ''}`}
                                style={{ width: `${pct}%` }}
                              >
                                {a.feitos}/{a.total}
                              </div>
                            </div>
                          </td>
                          <td className="text-muted small">
                            {a.ultimaBaixa ? dataHoraCurta(a.ultimaBaixa) : '—'}
                          </td>
                          <td className="text-end">
                            <Link
                              to={`/rh/onboarding/funcionarios/${a.funcionarioId}`}
                              className={`btn btn-sm ${fim ? 'btn-outline-secondary' : 'btn-outline-primary'}`}
                              aria-label={`Abrir o checklist de ${a.nome}`}
                            >
                              <i className="bi bi-list-check me-1" aria-hidden="true" /> Abrir
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <h2 className="h6 text-muted text-uppercase mb-2">Templates</h2>
          <div className="row g-3">
            {d.modelos.map((t) => (
              <div className="col-md-4" key={t.id}>
                <article className="card border-0 shadow-sm h-100" aria-labelledby={`modelo-${t.id}`}>
                  <div className="card-body">
                    <span className={`badge ${seloTipo(t.tipo)} mb-2`}>{ucfirst(t.tipo)}</span>
                    <h3 className="h6 fw-semibold" id={`modelo-${t.id}`}>
                      {t.nome}
                    </h3>
                    <small className="text-muted">{t.ativo ? 'Ativo' : 'Inativo'}</small>
                  </div>
                  <div className="card-footer bg-transparent">
                    <Link
                      to={`/rh/onboarding/modelos/${t.id}`}
                      className="btn btn-outline-primary btn-sm w-100"
                    >
                      <i className="bi bi-eye me-1" aria-hidden="true" /> Ver itens
                    </Link>
                  </div>
                </article>
              </div>
            ))}
            {d.modelos.length === 0 && (
              <div className="col-12">
                <div className="card border-0 shadow-sm">
                  <div className="card-body text-center text-muted py-4">Nenhum template criado ainda.</div>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Modelo

export function ModeloOnboarding() {
  const { pode } = useRh();
  const id = Number(useParams().id ?? 0);
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: [...CHAVE_C.onboarding, 'modelo', id],
    queryFn: () => api.get(`/rh/onboarding/modelos/${id}`, RH.ModeloOnboarding),
    enabled: pode('onboarding.view') && id > 0,
    retry: false,
  });
  useTituloDaTela(consulta.data?.modelo.nome ?? 'Template');
  const [ocupado, setOcupado] = useState(false);
  if (!pode('onboarding.view')) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return (
      <>
        <div className="alert alert-danger" role="alert">
          {consulta.error.message}
        </div>
        <Link to="/rh/onboarding" className="btn btn-outline-secondary btn-sm">
          Voltar
        </Link>
      </>
    );
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  const { modelo, itens, atribuidos } = consulta.data;

  async function excluir() {
    if (
      ocupado ||
      !window.confirm(
        `Excluir o template "${modelo.nome}"? Isto apaga também os itens E o histórico de ${atribuidos} checklist(s) já atribuído(s) a funcionários, inclusive as baixas já feitas. Não é reversível.`,
      )
    )
      return;
    setOcupado(true);
    try {
      const r = await api.excluir(`/rh/onboarding/modelos/${modelo.id}`, RH.GravacaoParteC);
      await cliente.invalidateQueries({ queryKey: CHAVE_C.onboarding });
      avisarRh('sucesso', r.mensagem, '/rh/onboarding');
      void navegar('/rh/onboarding');
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
      setOcupado(false);
    }
  }

  return (
    <>
      <Cabecalho icone="bi-list-check" titulo={modelo.nome}>
        {pode(GERIR) && (
          <button
            type="button"
            className="btn btn-outline-danger btn-sm"
            disabled={ocupado}
            onClick={() => void excluir()}
          >
            <i className="bi bi-trash me-1" aria-hidden="true" /> Excluir
          </button>
        )}
        <Link to="/rh/onboarding" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      <div className="card border-0 shadow-sm">
        <div className="card-body">
          <span className={`badge ${seloTipo(modelo.tipo)} mb-3`}>{ucfirst(modelo.tipo)}</span>
          {itens.length > 0 ? (
            <ol className="list-group list-group-numbered">
              {itens.map((i) => (
                <li className="list-group-item d-flex justify-content-between align-items-start" key={i.id}>
                  <div className="ms-2 me-auto">
                    <div className="fw-semibold">{i.titulo}</div>
                    {i.descricao && <small className="text-muted">{i.descricao}</small>}
                  </div>
                  {i.responsavel && <span className="badge bg-primary">{ucfirst(i.responsavel)}</span>}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted">Nenhum item neste template.</p>
          )}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Novo modelo

interface ItemEditado {
  chave: number;
  titulo: string;
  descricao: string;
  responsavel: string;
}

let proximaChave = 1;
const novoItem = (): ItemEditado => ({ chave: proximaChave++, titulo: '', descricao: '', responsavel: '' });

export function NovoModeloOnboarding() {
  const { pode } = useRh();
  useTituloDaTela('Novo Template');
  const consulta = useQuery({
    queryKey: [...CHAVE_C.onboarding, 'opcoes'],
    queryFn: () => api.get('/rh/onboarding/opcoes', RH.OpcoesOnboarding),
    enabled: pode(GERIR),
    refetchOnWindowFocus: false,
  });
  if (!pode(GERIR)) return <SemPermissao />;
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  return <FormNovoModelo departamentos={consulta.data.departamentos} />;
}

function FormNovoModelo({ departamentos }: { departamentos: RH.OpcaoRh[] }) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const base = useId();
  const [nome, setNome] = useState('');
  const [tipo, setTipo] = useState('onboarding');
  const [departamentoId, setDepartamentoId] = useState('');
  const [itens, setItens] = useState<ItemEditado[]>(() => [novoItem()]);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const mudar = (chave: number, campo: Partial<ItemEditado>) =>
    setItens((l) => l.map((i) => (i.chave === chave ? { ...i, ...campo } : i)));

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post('/rh/onboarding/modelos', RH.GravacaoParteC, {
        nome,
        tipo,
        departamentoId,
        itens: itens.map((i) => ({ titulo: i.titulo, descricao: i.descricao, responsavel: i.responsavel })),
      });
      await cliente.invalidateQueries({ queryKey: CHAVE_C.onboarding });
      const destino = r.id ? `/rh/onboarding/modelos/${r.id}` : '/rh/onboarding';
      avisarRh('sucesso', r.mensagem, destino);
      void navegar(destino);
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <Cabecalho icone="bi-list-check" titulo="Novo Template">
        <Link to="/rh/onboarding" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      <div className="row justify-content-center">
        <div className="col-md-10">
          <ErrosDoFormulario erro={erro} />
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <form onSubmit={(e) => void salvar(e)} aria-label="Novo template">
                <div className="row g-3 mb-4">
                  <div className="col-md-5">
                    <label className="form-label required" htmlFor={`${base}-nome`}>
                      Nome do template
                    </label>
                    <input
                      id={`${base}-nome`}
                      type="text"
                      className="form-control"
                      required
                      placeholder="Ex: Admissao Enfermagem"
                      maxLength={LC.caracteresNomeModelo}
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                    />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor={`${base}-tipo`}>
                      Tipo
                    </label>
                    <select
                      id={`${base}-tipo`}
                      className="form-select"
                      value={tipo}
                      onChange={(e) => setTipo(e.target.value)}
                    >
                      <option value="onboarding">Onboarding</option>
                      <option value="offboarding">Offboarding</option>
                    </select>
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor={`${base}-departamento`}>
                      Departamento (opcional)
                    </label>
                    <select
                      id={`${base}-departamento`}
                      className="form-select"
                      value={departamentoId}
                      onChange={(e) => setDepartamentoId(e.target.value)}
                    >
                      <option value="">Todos</option>
                      <OpcoesDeDepartamento opcoes={departamentos} />
                    </select>
                  </div>
                </div>
                <fieldset>
                  <legend className="h6 fw-semibold mb-3">Itens do checklist</legend>
                  {itens.map((i, n) => (
                    <div className="row g-2 mb-2" key={i.chave}>
                      <div className="col-md-5">
                        <label className="visually-hidden" htmlFor={`${base}-t${i.chave}`}>
                          Título do item {n + 1}
                        </label>
                        <input
                          id={`${base}-t${i.chave}`}
                          type="text"
                          className="form-control form-control-sm"
                          placeholder="Titulo do item"
                          required
                          maxLength={LC.caracteresTituloItem}
                          value={i.titulo}
                          onChange={(e) => mudar(i.chave, { titulo: e.target.value })}
                        />
                      </div>
                      <div className="col-md-4">
                        <label className="visually-hidden" htmlFor={`${base}-d${i.chave}`}>
                          Descrição do item {n + 1}
                        </label>
                        <input
                          id={`${base}-d${i.chave}`}
                          type="text"
                          className="form-control form-control-sm"
                          placeholder="Descricao (opcional)"
                          value={i.descricao}
                          onChange={(e) => mudar(i.chave, { descricao: e.target.value })}
                        />
                      </div>
                      <div className="col-8 col-md-2">
                        <label className="visually-hidden" htmlFor={`${base}-r${i.chave}`}>
                          Responsável pelo item {n + 1}
                        </label>
                        <select
                          id={`${base}-r${i.chave}`}
                          className="form-select form-select-sm"
                          value={i.responsavel}
                          onChange={(e) => mudar(i.chave, { responsavel: e.target.value })}
                        >
                          <option value="">Qualquer</option>
                          <option value="rh">RH</option>
                          <option value="gestor">Gestor</option>
                          <option value="admin">Admin</option>
                        </select>
                      </div>
                      <div className="col-4 col-md-1">
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm w-100"
                          aria-label={`Remover o item ${n + 1}`}
                          onClick={() => setItens((l) => l.filter((x) => x.chave !== i.chave))}
                        >
                          <i className="bi bi-trash" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </fieldset>
                <button
                  type="button"
                  className="btn btn-outline-primary btn-sm mb-3"
                  onClick={() => setItens((l) => [...l, novoItem()])}
                >
                  <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Adicionar item
                </button>
                <div className="text-end">
                  <button type="submit" className="btn btn-primary" disabled={enviando}>
                    <i className="bi bi-check-lg me-1" aria-hidden="true" />{' '}
                    {enviando ? 'Salvando…' : 'Criar Template'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Atribuir

export function AtribuirChecklist() {
  const { pode } = useRh();
  useTituloDaTela('Atribuir Checklist');
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: [...CHAVE_C.onboarding, 'opcoes'],
    queryFn: () => api.get('/rh/onboarding/opcoes', RH.OpcoesOnboarding),
    enabled: pode(GERIR),
    refetchOnWindowFocus: false,
  });
  const [funcionarioId, setFuncionarioId] = useState('');
  const [modeloId, setModeloId] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  if (!pode(GERIR)) return <SemPermissao />;
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  const op = consulta.data;

  async function atribuir(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.post('/rh/onboarding/atribuicoes', RH.AtribuicaoFeita, {
        funcionarioId: Number(funcionarioId),
        modeloId: Number(modeloId),
      });
      await cliente.invalidateQueries({ queryKey: CHAVE_C.onboarding });
      const destino = `/rh/onboarding/funcionarios/${r.funcionarioId}`;
      avisarRh('sucesso', r.mensagem, destino);
      void navegar(destino);
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <Cabecalho icone="bi-person-plus" titulo="Atribuir Checklist">
        <Link to="/rh/onboarding" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      <div className="row justify-content-center">
        <div className="col-md-6">
          <ErrosDoFormulario erro={erro} />
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <form onSubmit={(e) => void atribuir(e)} aria-label="Atribuir checklist">
                <div className="mb-3">
                  <label className="form-label required" htmlFor="atr-funcionario">
                    Funcionario
                  </label>
                  <select
                    id="atr-funcionario"
                    className="form-select"
                    required
                    value={funcionarioId}
                    onChange={(e) => setFuncionarioId(e.target.value)}
                  >
                    <option value="">Selecione</option>
                    {op.funcionarios.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.rotulo}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mb-3">
                  <label className="form-label required" htmlFor="atr-modelo">
                    Template
                  </label>
                  <select
                    id="atr-modelo"
                    className="form-select"
                    required
                    value={modeloId}
                    onChange={(e) => setModeloId(e.target.value)}
                  >
                    <option value="">Selecione</option>
                    {op.modelos
                      .filter((m) => m.ativo)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.nome} ({ucfirst(m.tipo)})
                        </option>
                      ))}
                  </select>
                </div>
                <button type="submit" className="btn btn-primary w-100" disabled={enviando}>
                  <i className="bi bi-check-lg me-1" aria-hidden="true" />{' '}
                  {enviando ? 'Atribuindo…' : 'Atribuir'}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Progresso do funcionário

export function ProgressoOnboarding() {
  const { pode } = useRh();
  const id = Number(useParams().id ?? 0);
  const cliente = useQueryClient();
  const chave = [...CHAVE_C.onboarding, 'funcionario', id];
  const consulta = useQuery({
    queryKey: chave,
    queryFn: () => api.get(`/rh/onboarding/funcionarios/${id}`, RH.ProgressoOnboarding),
    enabled: pode('onboarding.view') && id > 0,
    retry: false,
  });
  useTituloDaTela(consulta.data ? `Checklist: ${consulta.data.funcionario.nome}` : 'Checklist');
  const [marcando, setMarcando] = useState<number | null>(null);
  if (!pode('onboarding.view')) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return (
      <>
        <div className="alert alert-danger" role="alert">
          {consulta.error.message}
        </div>
        <Link to="/rh/onboarding" className="btn btn-outline-secondary btn-sm">
          Voltar
        </Link>
      </>
    );
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  const p = consulta.data;
  const podeMarcar = pode('onboarding.edit');

  async function alternar(item: RH.ProgressoOnboarding['itens'][number]) {
    if (marcando !== null) return;
    setMarcando(item.progressoId);
    try {
      await api.post(`/rh/onboarding/progresso/${item.progressoId}/alternar`, RH.AlternarItem);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      await cliente.invalidateQueries({ queryKey: CHAVE_C.onboarding });
      setMarcando(null);
    }
  }

  return (
    <>
      <Cabecalho icone="bi-list-check" titulo={`Checklist: ${p.funcionario.nome}`}>
        <Link to={`/rh/funcionarios/${p.funcionario.id}`} className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      {p.itens.length === 0 ? (
        <div className="card border-0 shadow-sm">
          <div className="card-body text-center text-muted py-5">
            <i className="bi bi-list-check fs-2 d-block mb-2 opacity-50" aria-hidden="true" />
            Nenhum checklist atribuído a {p.funcionario.nome}.
            {pode(GERIR) && (
              <div className="mt-3">
                <Link to="/rh/onboarding/atribuir" className="btn btn-primary btn-sm">
                  <i className="bi bi-person-plus me-1" aria-hidden="true" /> Atribuir checklist
                </Link>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="mb-3">
            <div
              className="progress rh-barra-progresso"
              role="progressbar"
              aria-valuenow={p.percentual}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${p.feitos} de ${p.total} itens concluídos`}
            >
              <div className="progress-bar bg-success" style={{ width: `${p.percentual}%` }}>
                {p.feitos}/{p.total} ({p.percentual}%)
              </div>
            </div>
          </div>
          <div className="card border-0 shadow-sm">
            <div className="card-body p-0">
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0">
                  <caption className="visually-hidden">Itens do checklist</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="rh-col-marca">
                        <span className="visually-hidden">Concluído</span>
                      </th>
                      <th scope="col">Item</th>
                      <th scope="col">Template</th>
                      <th scope="col">Responsavel</th>
                      <th scope="col">Concluido por</th>
                      <th scope="col">Data</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.itens.map((i) => (
                      <tr key={i.progressoId} className={i.feito ? 'table-success' : ''}>
                        <td className="text-center">
                          {podeMarcar ? (
                            <button
                              type="button"
                              className={`btn btn-sm ${i.feito ? 'btn-success' : 'btn-outline-secondary'}`}
                              aria-pressed={i.feito}
                              aria-label={`${i.feito ? 'Desmarcar' : 'Marcar'} "${i.titulo}"`}
                              disabled={marcando !== null}
                              onClick={() => void alternar(i)}
                            >
                              <i
                                className={`bi ${i.feito ? 'bi-check-square' : 'bi-square'}`}
                                aria-hidden="true"
                              />
                            </button>
                          ) : (
                            <i
                              className={`bi ${i.feito ? 'bi-check-square text-success' : 'bi-square text-muted'}`}
                              role="img"
                              aria-label={i.feito ? 'Concluído' : 'Pendente'}
                            />
                          )}
                        </td>
                        <td className="fw-semibold">
                          {i.titulo}
                          {i.descricao && (
                            <>
                              <br />
                              <small className="text-muted">{i.descricao}</small>
                            </>
                          )}
                        </td>
                        <td>
                          <span className={`badge ${seloTipo(i.tipo)}`}>{i.modelo}</span>
                        </td>
                        <td>{i.responsavel ? ucfirst(i.responsavel) : 'Qualquer'}</td>
                        <td>{i.feitoPor ?? '-'}</td>
                        <td>{i.feitoEm ? dataHoraCurta(i.feitoEm) : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
