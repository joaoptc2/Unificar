/**
 * Processos seletivos (RH11; docs/porte-rh-parte-c.md RHC53–RHC59, XR212,
 * XR215): a lista de vagas (V/recruitment/index.php), o formulário
 * (V/recruitment/form.php) e o processo em kanban (V/recruitment/show.php).
 *
 * O kanban troca o SortableJS do CDN (o app não carrega nada de fora) pelo
 * arrastar do próprio navegador e, para teclado, toque e leitor de tela,
 * por um "Mover para" em cada cartão; soltar em "Inscritos" não é aceito
 * (como no PHP); em erro, o aviso e o cartão volta.
 */
import { useEffect, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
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
  useRh,
} from '../comum';
import {
  Cabecalho,
  CHAVE_C,
  dataCurta,
  LC,
  MC,
  OpcoesDeDepartamento,
  primeiraMaiuscula,
  urlDoArquivoParteC,
} from '../parteC';

// ---------------------------------------------------------------------------
// Lista de vagas

export function Vagas() {
  const { pode } = useRh();
  useTituloDaTela('Processos Seletivos');
  const [params] = useSearchParams();
  const situacao = params.get('situacao') ?? '';
  const consulta = useQuery({
    queryKey: [...CHAVE_C.vagas, 'lista', situacao],
    queryFn: () =>
      api.get(
        `/rh/recrutamento/vagas${situacao ? `?situacao=${encodeURIComponent(situacao)}` : ''}`,
        RH.ListaVagas,
      ),
    enabled: pode('recruitment.view'),
  });
  if (!pode('recruitment.view')) return <SemPermissao />;
  const filtro = (valor: string, rotulo: string, cor: string) => (
    <Link
      to={valor ? `/rh/recrutamento?situacao=${valor}` : '/rh/recrutamento'}
      className={`btn btn-outline-${cor} btn-sm${situacao === valor ? ' active' : ''}`}
      aria-current={situacao === valor ? 'page' : undefined}
    >
      {rotulo}
    </Link>
  );
  const itens = consulta.data?.itens ?? [];
  return (
    <>
      <Cabecalho icone="bi-briefcase" titulo="Processos Seletivos">
        {filtro('aberta', 'Abertas', 'success')}
        {filtro('fechada', 'Fechadas', 'secondary')}
        {filtro('', 'Todas', 'primary')}
        {pode('recruitment.create') && (
          <Link to="/rh/recrutamento/nova" className="btn btn-primary btn-sm">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Nova Vaga
          </Link>
        )}
      </Cabecalho>
      {consulta.isPending ? (
        <CarregandoNoCartao />
      ) : consulta.isError ? (
        <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />
      ) : itens.length === 0 ? (
        <div className="card border-0 shadow-sm">
          <div className="card-body text-center text-muted py-5">Nenhuma vaga encontrada.</div>
        </div>
      ) : (
        <div className="row g-3">
          {itens.map((v) => (
            <div className="col-md-6 col-lg-4" key={v.id}>
              <article className="card border-0 shadow-sm h-100" aria-labelledby={`vaga-${v.id}`}>
                <div className="card-body">
                  <div className="d-flex justify-content-between align-items-start mb-2 gap-2">
                    <h2 className="h6 fw-bold mb-0" id={`vaga-${v.id}`}>
                      <Link to={`/rh/recrutamento/${v.id}`} className="text-decoration-none">
                        {v.titulo}
                      </Link>
                    </h2>
                    <span className={`badge ${v.situacao === 'aberta' ? 'bg-success' : 'bg-secondary'}`}>
                      {primeiraMaiuscula(v.situacao)}
                    </span>
                  </div>
                  <p className="text-muted small mb-2">{v.departamento ?? 'Sem departamento'}</p>
                  {v.descricao && <p className="small rh-duas-linhas mb-2">{v.descricao}</p>}
                  <div className="d-flex justify-content-between align-items-center">
                    <span className="badge bg-light text-dark">
                      <i className="bi bi-people me-1" aria-hidden="true" />
                      {v.candidatos} candidato(s)
                    </span>
                    <small className="text-muted">{dataCurta(v.criadaEm.slice(0, 10))}</small>
                  </div>
                </div>
                <div className="card-footer bg-transparent">
                  <Link to={`/rh/recrutamento/${v.id}`} className="btn btn-outline-primary btn-sm w-100">
                    <i className="bi bi-kanban me-1" aria-hidden="true" /> Ver Processo
                  </Link>
                </div>
              </article>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Formulário

export function FormularioVaga() {
  const { pode } = useRh();
  const id = Number(useParams().id ?? 0);
  const edicao = id > 0;
  const permitido =
    pode('recruitment.view') && (edicao ? pode('recruitment.edit') : pode('recruitment.create'));
  const consulta = useQuery({
    queryKey: [...CHAVE_C.vagas, 'formulario', id],
    queryFn: async () => ({
      vaga: edicao ? (await api.get(`/rh/recrutamento/vagas/${id}`, RH.ProcessoSeletivo)).vaga : null,
      opcoes: await api.get(`/rh/recrutamento/vagas/opcoes${edicao ? `?id=${id}` : ''}`, RH.OpcoesVaga),
    }),
    enabled: permitido,
    retry: false,
    refetchOnWindowFocus: false,
  });
  useTituloDaTela(edicao ? 'Editar Vaga' : 'Nova Vaga');
  if (!permitido) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return (
      <>
        <div className="alert alert-danger" role="alert">
          {MC.vagaNaoEncontrada}
        </div>
        <Link to="/rh/recrutamento" className="btn btn-outline-secondary btn-sm">
          Voltar
        </Link>
      </>
    );
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  return <FormVaga vaga={consulta.data.vaga} departamentos={consulta.data.opcoes.departamentos} />;
}

function FormVaga({
  vaga,
  departamentos,
}: {
  vaga: RH.ProcessoSeletivo['vaga'] | null;
  departamentos: RH.OpcaoRh[];
}) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [v, setV] = useState({
    titulo: vaga?.titulo ?? '',
    departamentoId: vaga?.departamentoId ? String(vaga.departamentoId) : '',
    descricao: vaga?.descricao ?? '',
    requisitos: vaga?.requisitos ?? '',
    situacao: vaga?.situacao ?? 'aberta',
  });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const texto = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((a) => ({ ...a, [k]: e.target.value }));

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    setErro(null);
    setEnviando(true);
    try {
      const corpo = {
        titulo: v.titulo,
        departamentoId: v.departamentoId,
        descricao: v.descricao,
        requisitos: v.requisitos,
        ...(vaga ? { situacao: v.situacao } : {}),
      };
      const r = vaga
        ? await api.put(`/rh/recrutamento/vagas/${vaga.id}`, RH.GravacaoParteC, corpo)
        : await api.post('/rh/recrutamento/vagas', RH.GravacaoParteC, corpo);
      await cliente.invalidateQueries({ queryKey: CHAVE_C.vagas });
      const destino = `/rh/recrutamento/${r.id ?? vaga?.id ?? ''}`;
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
      <Cabecalho icone="bi-briefcase" titulo={vaga ? 'Editar Vaga' : 'Nova Vaga'}>
        <Link
          to={vaga ? `/rh/recrutamento/${vaga.id}` : '/rh/recrutamento'}
          className="btn btn-outline-secondary btn-sm"
        >
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      <div className="row justify-content-center">
        <div className="col-md-8">
          <ErrosDoFormulario erro={erro} />
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <form onSubmit={(e) => void salvar(e)} aria-label={vaga ? 'Editar vaga' : 'Nova vaga'}>
                <div className="row g-3">
                  <div className="col-md-8">
                    <label className="form-label required" htmlFor="vaga-titulo">
                      Título da Vaga
                    </label>
                    <input
                      id="vaga-titulo"
                      type="text"
                      className="form-control"
                      required
                      maxLength={LC.caracteresTituloVaga}
                      value={v.titulo}
                      onChange={texto('titulo')}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="vaga-departamento">
                      Departamento
                    </label>
                    <select
                      id="vaga-departamento"
                      className="form-select"
                      value={v.departamentoId}
                      onChange={texto('departamentoId')}
                    >
                      <option value="">Selecione</option>
                      <OpcoesDeDepartamento opcoes={departamentos} />
                    </select>
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor="vaga-descricao">
                      Descrição
                    </label>
                    <textarea
                      id="vaga-descricao"
                      className="form-control"
                      rows={4}
                      value={v.descricao}
                      onChange={texto('descricao')}
                    />
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor="vaga-requisitos">
                      Requisitos
                    </label>
                    <textarea
                      id="vaga-requisitos"
                      className="form-control"
                      rows={3}
                      value={v.requisitos}
                      onChange={texto('requisitos')}
                    />
                  </div>
                  {vaga && (
                    <div className="col-md-4">
                      <label className="form-label" htmlFor="vaga-situacao">
                        Status
                      </label>
                      <select
                        id="vaga-situacao"
                        className="form-select"
                        value={v.situacao}
                        onChange={texto('situacao')}
                      >
                        <option value="aberta">Aberta</option>
                        <option value="fechada">Fechada</option>
                      </select>
                    </div>
                  )}
                  <div className="col-12 text-end">
                    <button type="submit" className="btn btn-primary" disabled={enviando}>
                      <i className="bi bi-check-lg me-1" aria-hidden="true" />{' '}
                      {enviando ? 'Salvando…' : vaga ? 'Atualizar' : 'Criar Vaga'}
                    </button>
                  </div>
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
// Processo (kanban)

type Colunas = RH.ProcessoSeletivo['colunas'];
type Cartao = Colunas[number]['candidatos'][number];

/** Tira o candidato da coluna em que está e o põe no fim da coluna da etapa. */
function moverLocal(colunas: Colunas, candidatoId: number, etapaId: number): Colunas {
  let achado: Cartao | undefined;
  const sem = colunas.map((c) => {
    const i = c.candidatos.findIndex((x) => x.id === candidatoId);
    if (i < 0) return c;
    achado = c.candidatos[i];
    return { ...c, candidatos: c.candidatos.filter((x) => x.id !== candidatoId) };
  });
  if (!achado) return colunas;
  const cartao = achado;
  return sem.map((c) => (c.etapaId === etapaId ? { ...c, candidatos: [...c.candidatos, cartao] } : c));
}

export function ProcessoSeletivo() {
  const { pode } = useRh();
  const id = Number(useParams().id ?? 0);
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const chave = [...CHAVE_C.vagas, 'processo', id];
  const consulta = useQuery({
    queryKey: chave,
    queryFn: () => api.get(`/rh/recrutamento/vagas/${id}`, RH.ProcessoSeletivo),
    enabled: pode('recruitment.view') && id > 0,
    retry: false,
  });
  useTituloDaTela(consulta.data?.vaga.titulo ?? 'Processo Seletivo');
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [alvo, setAlvo] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [copiado, setCopiado] = useState(false);
  // web1-05: depois de mover, o foco vai para o cartão na coluna nova e a
  // região viva anuncia para onde ele foi (o "Mover para" some com o cartão).
  const [anuncio, setAnuncio] = useState('');
  const [focar, setFocar] = useState<number | null>(null);
  useEffect(() => {
    if (focar === null) return;
    document.querySelector<HTMLElement>(`.rh-kanban [data-candidate-id="${focar}"]`)?.focus();
    setFocar(null);
  }, [focar, consulta.data]);
  if (!pode('recruitment.view')) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return (
      <>
        <div className="alert alert-danger" role="alert">
          {MC.vagaNaoEncontrada}
        </div>
        <Link to="/rh/recrutamento" className="btn btn-outline-secondary btn-sm">
          Voltar
        </Link>
      </>
    );
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  const { vaga, linkPublico, colunas } = consulta.data;
  const podeEditar = pode('recruitment.edit');
  const etapas = colunas.filter((c) => c.etapaId !== null);

  async function mover(candidatoId: number, etapaId: number) {
    const antes = consulta.data;
    if (!antes) return;
    const daColuna = antes.colunas.find((c) => c.candidatos.some((x) => x.id === candidatoId));
    if (!daColuna || daColuna.etapaId === etapaId) return;
    cliente.setQueryData(chave, { ...antes, colunas: moverLocal(antes.colunas, candidatoId, etapaId) });
    const destino = antes.colunas.find((c) => c.etapaId === etapaId)?.nome ?? '';
    setAnuncio(`Candidato movido para ${destino}`);
    setFocar(candidatoId);
    try {
      await api.post(`/rh/recrutamento/vagas/${id}/mover`, RH.MovimentoNoKanban, {
        candidatoId,
        etapaId,
        notas: 'Movido via Kanban',
      });
    } catch (falha) {
      // Em erro, o aviso e o cartão volta (RHC55).
      cliente.setQueryData(chave, antes);
      setAnuncio(`Candidato voltou para ${daColuna.nome}`);
      setFocar(candidatoId);
      avisarRh('erro', textoDoErro(falha, 'Falha ao mover.'));
    }
  }

  async function avaliar(c: Cartao, etapaId: number, resultado: 'aprovado' | 'reprovado') {
    if (ocupado) return;
    if (resultado === 'reprovado' && !window.confirm('Reprovar candidato?')) return;
    setOcupado(true);
    try {
      const r = await api.post(`/rh/recrutamento/vagas/${id}/avaliar`, RH.GravacaoParteC, {
        candidatoId: c.id,
        etapaId,
        resultado,
        notas: '',
      });
      avisarRh('sucesso', r.mensagem);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await cliente.invalidateQueries({ queryKey: chave });
    }
  }

  async function excluir() {
    if (
      ocupado ||
      !window.confirm(
        'Excluir esta vaga? Esta ação é irreversível e remove também o Kanban e as candidaturas vinculadas não desassociadas.',
      )
    )
      return;
    setOcupado(true);
    try {
      const r = await api.excluir(`/rh/recrutamento/vagas/${id}`, RH.GravacaoParteC);
      await cliente.invalidateQueries({ queryKey: CHAVE_C.vagas });
      avisarRh('sucesso', r.mensagem, '/rh/recrutamento');
      void navegar('/rh/recrutamento');
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
      setOcupado(false);
    }
  }

  async function copiar() {
    if (!linkPublico) return;
    try {
      await navigator.clipboard.writeText(linkPublico);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2000);
    } catch {
      const campo = document.getElementById('publicJobUrl') as HTMLInputElement | null;
      campo?.select();
    }
  }

  const soltar = (etapaId: number | null) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setAlvo(null);
    const candidatoId = Number(e.dataTransfer.getData('text/plain') || arrastando || 0);
    setArrastando(null);
    // Soltar em "Inscritos" não é aceito: o cartão fica onde estava (RHC55).
    if (!podeEditar || etapaId === null || !candidatoId) return;
    void mover(candidatoId, etapaId);
  };

  return (
    <>
      <Cabecalho icone="bi-kanban" titulo={vaga.titulo}>
        <span
          className={`badge ${vaga.situacao === 'aberta' ? 'bg-success' : 'bg-secondary'} fs-6 align-self-center`}
        >
          {primeiraMaiuscula(vaga.situacao)}
        </span>
        {podeEditar && (
          <Link to={`/rh/recrutamento/${vaga.id}/editar`} className="btn btn-outline-warning btn-sm">
            <i className="bi bi-pencil me-1" aria-hidden="true" /> Editar
          </Link>
        )}
        {pode('recruitment.delete') && (
          <button
            type="button"
            className="btn btn-outline-danger btn-sm"
            disabled={ocupado}
            onClick={() => void excluir()}
          >
            <i className="bi bi-trash me-1" aria-hidden="true" /> Excluir vaga
          </button>
        )}
        <Link to="/rh/recrutamento" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>

      <div className="card border-0 shadow-sm mb-3">
        <div className="card-body">
          <div className="row g-2">
            <div className="col-md-4">
              <small className="text-muted">Departamento</small>
              <div>{vaga.departamento ?? '-'}</div>
            </div>
            <div className="col-md-8">
              {vaga.descricao && (
                <>
                  <small className="text-muted">Descrição</small>
                  <div className="small texto-livre">{vaga.descricao}</div>
                </>
              )}
            </div>
          </div>
          {linkPublico && (
            <div className="mt-3 p-2 bg-light rounded rh-link-publico">
              <label className="small text-muted d-block mb-1" htmlFor="publicJobUrl">
                <i className="bi bi-link-45deg me-1" aria-hidden="true" />
                Link público para candidatos (compartilhe em redes sociais, sites, etc.):
              </label>
              <div className="input-group input-group-sm">
                <input type="text" className="form-control" id="publicJobUrl" readOnly value={linkPublico} />
                <button type="button" className="btn btn-outline-primary" onClick={() => void copiar()}>
                  <i className="bi bi-clipboard me-1" aria-hidden="true" /> {copiado ? 'Copiado.' : 'Copiar'}
                </button>
                <a
                  href={linkPublico}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline-secondary"
                  title="Abrir o link público"
                  aria-label="Abrir o link público em nova aba"
                >
                  <i className="bi bi-box-arrow-up-right" aria-hidden="true" />
                </a>
              </div>
              <span className="visually-hidden" role="status" aria-live="polite">
                {copiado ? 'Link copiado.' : ''}
              </span>
            </div>
          )}
        </div>
      </div>

      {podeEditar && (
        <div className="alert alert-info py-2 small mb-2">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          Arraste os cartões entre as colunas para atualizar a etapa do candidato.
        </div>
      )}

      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {anuncio}
      </div>
      <div className="rh-kanban" aria-label="Etapas do processo" role="region" tabIndex={0}>
        {colunas.map((col) => {
          const chaveCol = col.etapaId ?? 0;
          return (
            <section className="rh-kanban-coluna" key={chaveCol} aria-labelledby={`col-${chaveCol}`}>
              <div className="column-header d-flex justify-content-between">
                <h2 className="h6 mb-0 fw-semibold" id={`col-${chaveCol}`}>
                  {col.nome}
                </h2>
                <span className="badge bg-secondary" aria-label={`${col.candidatos.length} candidato(s)`}>
                  {col.candidatos.length}
                </span>
              </div>
              <div
                className={`rh-kanban-lista p-2${alvo === chaveCol ? ' rh-alvo' : ''}`}
                data-step-id={chaveCol}
                onDragOver={(e) => {
                  if (!podeEditar || col.etapaId === null || arrastando === null) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (alvo !== chaveCol) setAlvo(chaveCol);
                }}
                onDragLeave={() => setAlvo((a) => (a === chaveCol ? null : a))}
                onDrop={soltar(col.etapaId)}
              >
                {col.candidatos.map((c) => (
                  <article
                    key={c.id}
                    className={`rh-kanban-cartao mb-2 p-2 border rounded shadow-sm${arrastando === c.id ? ' rh-escolhido' : ''}`}
                    data-candidate-id={c.id}
                    tabIndex={-1}
                    draggable={podeEditar}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', String(c.id));
                      e.dataTransfer.effectAllowed = 'move';
                      setArrastando(c.id);
                    }}
                    onDragEnd={() => {
                      setArrastando(null);
                      setAlvo(null);
                    }}
                    aria-label={c.nome}
                  >
                    <div className="fw-semibold">{c.nome}</div>
                    <small className="text-muted text-break">{c.email}</small>
                    {c.curriculo && (
                      <div>
                        <a
                          href={urlDoArquivoParteC('resume', c.id)}
                          target="_blank"
                          rel="noopener"
                          className="small"
                        >
                          <i className="bi bi-file-earmark-pdf me-1" aria-hidden="true" />
                          Currículo
                        </a>
                      </div>
                    )}
                    {podeEditar && etapas.length > 0 && (
                      <details className="mt-2 small">
                        <summary>Mover para</summary>
                        <div
                          className="d-flex flex-wrap gap-1 mt-1"
                          role="group"
                          aria-label={`Mover ${c.nome} para`}
                        >
                          {etapas
                            .filter((d) => d.etapaId !== col.etapaId)
                            .map((d) => (
                              <button
                                key={d.etapaId}
                                type="button"
                                className="btn btn-outline-secondary btn-sm"
                                onClick={() => void mover(c.id, d.etapaId!)}
                              >
                                {d.nome}
                              </button>
                            ))}
                        </div>
                      </details>
                    )}
                    {podeEditar && col.etapaId !== null && (
                      <div className="mt-2 d-flex gap-1">
                        <button
                          type="button"
                          className="btn btn-success btn-sm flex-grow-1"
                          disabled={ocupado}
                          aria-label={`Aprovar ${c.nome}`}
                          onClick={() => void avaliar(c, col.etapaId!, 'aprovado')}
                        >
                          <i className="bi bi-check" aria-hidden="true" /> Aprovar
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={ocupado}
                          title="Reprovar"
                          aria-label={`Reprovar ${c.nome}`}
                          onClick={() => void avaliar(c, col.etapaId!, 'reprovado')}
                        >
                          <i className="bi bi-x" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
