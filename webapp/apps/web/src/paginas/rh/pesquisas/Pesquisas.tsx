/**
 * Pesquisas (RH10; docs/porte-rh-parte-c.md RHC39, RHC45–RHC51, DR213): a
 * lista (V/surveys/index.php), os resultados com o cartão "Responder"
 * (V/surveys/show.php) e a resposta do funcionário (V/my/survey.php, página
 * própria até a Minha Área da parte d).
 *
 * Quem gerencia (surveys.create/edit/delete) vê os cartões com
 * "Resultados"; quem não gerencia e tem my.view vê aqui as pesquisas do
 * portal (DR213: o PHP levava à Minha Área); os demais, a lista sem
 * rascunhos. Os controles, a conferência das obrigatórias e as estatísticas
 * vêm do componente de perguntas (RHC52).
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import {
  EstatisticasDasPerguntas,
  FormularioDeRespostas,
  type Respostas,
} from '../../../componentes/perguntas/Perguntas';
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
import { Cabecalho, CHAVE_C, dataCurta, MC, primeiraMaiuscula } from '../parteC';

function seloSituacao(s: string): string {
  return s === 'ativa' ? 'bg-success' : s === 'encerrada' ? 'bg-secondary' : 'bg-warning text-dark';
}

function Periodo({ inicio, fim }: { inicio: string | null; fim: string | null }) {
  if (!inicio && !fim) return null;
  return (
    <>
      {dataCurta(inicio)} – {dataCurta(fim)}
    </>
  );
}

// ---------------------------------------------------------------------------
// Lista

export function Pesquisas() {
  const { pode } = useRh();
  useTituloDaTela('Pesquisas');
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: CHAVE_C.pesquisas,
    queryFn: () => api.get('/rh/pesquisas', RH.ListaPesquisas),
    enabled: pode('surveys.view'),
  });
  const [ocupado, setOcupado] = useState(false);
  if (!pode('surveys.view')) return <SemPermissao />;
  const d = consulta.data;

  async function excluir(id: number) {
    if (ocupado || !window.confirm('Excluir a pesquisa e todas as respostas?')) return;
    setOcupado(true);
    try {
      const r = await api.excluir(`/rh/pesquisas/${id}`, RH.GravacaoParteC);
      avisarRh('sucesso', r.mensagem);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await cliente.invalidateQueries({ queryKey: CHAVE_C.pesquisas });
    }
  }

  return (
    <>
      <Cabecalho icone="bi-clipboard-data" titulo="Pesquisas">
        {pode('surveys.create') && (
          <Link to="/rh/pesquisas/nova" className="btn btn-primary btn-sm">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Nova pesquisa
          </Link>
        )}
      </Cabecalho>
      {consulta.isPending ? (
        <CarregandoNoCartao />
      ) : consulta.isError || !d ? (
        <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />
      ) : d.portal ? (
        <ListaDoPortal itens={d.portal} />
      ) : (
        <div className="row g-3">
          {(d.itens ?? []).map((s) => (
            <div className="col-md-6 col-lg-4" key={s.id}>
              <article className="card border-0 shadow-sm h-100" aria-labelledby={`pesq-${s.id}`}>
                <div className="card-body">
                  <span className={`badge ${seloSituacao(s.situacao)}`}>{primeiraMaiuscula(s.situacao)}</span>{' '}
                  <span className="badge bg-info text-dark">{RH.ROTULOS_TIPO_PESQUISA[s.tipo]}</span>{' '}
                  {s.anonima && (
                    <span className="badge bg-dark">
                      <i className="bi bi-incognito" aria-hidden="true" /> Anônima
                    </span>
                  )}{' '}
                  {s.portal && <span className="badge bg-light text-dark border">Portal</span>}{' '}
                  {s.email && (
                    <span
                      className={`badge ${s.emailEnviadoEm ? 'bg-success' : 'bg-light text-dark border'}`}
                      title={s.emailEnviadoEm ? 'E-mail enviado' : 'E-mail ao ativar'}
                    >
                      <i className="bi bi-envelope" aria-hidden="true" />
                      <span className="visually-hidden">
                        {s.emailEnviadoEm ? 'E-mail enviado' : 'E-mail ao ativar'}
                      </span>
                      {s.emailEnviadoEm ? ' ✓' : ''}
                    </span>
                  )}
                  <h2 className="h6 fw-semibold mt-2 mb-1" id={`pesq-${s.id}`}>
                    {s.titulo}
                  </h2>
                  <small className="text-muted d-block">
                    <i className="bi bi-people" aria-hidden="true" /> {s.departamento ?? 'Todos'} &middot;{' '}
                    {s.perguntas} pergunta(s) &middot; {s.participacoes} resposta(s)
                  </small>
                  {(s.inicio || s.fim) && (
                    <small className="text-muted d-block">
                      <Periodo inicio={s.inicio} fim={s.fim} />
                    </small>
                  )}
                </div>
                <div className="card-footer bg-transparent d-flex gap-1">
                  {d.gerencia ? (
                    <Link to={`/rh/pesquisas/${s.id}`} className="btn btn-outline-primary btn-sm flex-grow-1">
                      <i className="bi bi-bar-chart me-1" aria-hidden="true" />
                      Resultados
                    </Link>
                  ) : (
                    <span className="text-muted small flex-grow-1 align-self-center">
                      {s.aberta ? 'Aberta para respostas' : 'Encerrada'}
                    </span>
                  )}
                  {s.aberta && pode('my.view') && (
                    <Link
                      to={`/rh/pesquisas/${s.id}/responder`}
                      className="btn btn-primary btn-sm"
                      title="Responder pelo portal"
                      aria-label={`Responder pelo portal: ${s.titulo}`}
                    >
                      <i className="bi bi-pencil-square" aria-hidden="true" />
                    </Link>
                  )}
                  {pode('surveys.edit') && (
                    <Link
                      to={`/rh/pesquisas/${s.id}/editar`}
                      className="btn btn-outline-warning btn-sm"
                      title="Editar"
                      aria-label={`Editar ${s.titulo}`}
                    >
                      <i className="bi bi-pencil" aria-hidden="true" />
                    </Link>
                  )}
                  {pode('surveys.delete') && (
                    <button
                      type="button"
                      className="btn btn-outline-danger btn-sm"
                      title="Excluir"
                      aria-label={`Excluir ${s.titulo}`}
                      disabled={ocupado}
                      onClick={() => void excluir(s.id)}
                    >
                      <i className="bi bi-trash" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </article>
            </div>
          ))}
          {(d.itens ?? []).length === 0 && (
            <div className="col-12">
              <div className="card border-0 shadow-sm">
                <div className="card-body text-center text-muted py-4">Nenhuma pesquisa criada.</div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** As pesquisas do portal (a aba "Pesquisas" de V/my/index.php). */
function ListaDoPortal({ itens }: { itens: RH.PesquisaDoPortal[] }) {
  if (itens.length === 0)
    return (
      <div className="card border-0 shadow-sm">
        <div className="card-body text-center text-muted py-4">Nenhuma pesquisa disponível no momento.</div>
      </div>
    );
  return (
    <div className="row g-3">
      {itens.map((s) => (
        <div className="col-md-6 col-lg-4" key={s.id}>
          <article className="card border-0 shadow-sm h-100" aria-labelledby={`pp-${s.id}`}>
            <div className="card-body">
              <span className="badge bg-info text-dark">{RH.ROTULOS_TIPO_PESQUISA[s.tipo]}</span>{' '}
              {s.anonima ? (
                <span className="badge bg-dark">
                  <i className="bi bi-incognito" aria-hidden="true" /> Anônima
                </span>
              ) : (
                <span className="badge bg-light text-dark border">Identificada</span>
              )}{' '}
              {s.respondida ? (
                <span className="badge bg-success">Respondida</span>
              ) : (
                <span className="badge bg-warning text-dark">Aguardando resposta</span>
              )}
              <h2 className="h6 fw-bold mt-2 mb-1" id={`pp-${s.id}`}>
                {s.titulo}
              </h2>
              {s.descricao && (
                <p className="small text-muted mb-2">{Array.from(s.descricao).slice(0, 140).join('')}</p>
              )}
              <small className="text-muted d-block">
                {s.perguntas} pergunta(s)
                {s.fim ? ` · até ${dataCurta(s.fim)}` : ''}
              </small>
            </div>
            <div className="card-footer bg-transparent">
              {s.respondida ? (
                <span className="small text-success">
                  <i className="bi bi-check-circle me-1" aria-hidden="true" />
                  Respondida
                </span>
              ) : (
                <Link to={`/rh/pesquisas/${s.id}/responder`} className="btn btn-primary btn-sm w-100">
                  <i className="bi bi-pencil-square me-1" aria-hidden="true" /> Responder
                </Link>
              )}
            </div>
          </article>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Responder (o envio é o mesmo nas duas telas)

function useResponder(id: number, depois: () => Promise<void>) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  async function enviar(r: Respostas) {
    if (enviando) return;
    setErro(null);
    setEnviando(true);
    try {
      const ok = await api.post(`/rh/pesquisas/${id}/respostas`, RH.GravacaoParteC, { respostas: r });
      avisarRh('sucesso', ok.mensagem);
      await depois();
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setEnviando(false);
    }
  }
  return { enviando, erro, enviar };
}

// ---------------------------------------------------------------------------
// Resultados

export function ResultadosDaPesquisa() {
  const { pode } = useRh();
  const id = Number(useParams().id ?? 0);
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const gerencia = pode('surveys.create') || pode('surveys.edit');
  const chave = [...CHAVE_C.pesquisas, 'resultados', id];
  const consulta = useQuery({
    queryKey: chave,
    queryFn: () => api.get(`/rh/pesquisas/${id}/resultados`, RH.ResultadosPesquisa),
    enabled: pode('surveys.view') && gerencia && id > 0,
    retry: false,
  });
  useTituloDaTela(consulta.data?.pesquisa.titulo ?? 'Pesquisa');
  const [ocupado, setOcupado] = useState(false);
  const recarregar = async () => {
    await cliente.invalidateQueries({ queryKey: CHAVE_C.pesquisas });
  };
  const resposta = useResponder(id, recarregar);
  if (!pode('surveys.view') || !gerencia) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 403) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return (
      <>
        <div className="alert alert-danger" role="alert">
          {MC.pesquisaNaoEncontrada}
        </div>
        <Link to="/rh/pesquisas" className="btn btn-outline-secondary btn-sm">
          Voltar
        </Link>
      </>
    );
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  const r = consulta.data;
  const p = r.pesquisa;
  const podeResponder = p.aberta && !r.respondida && (r.doPublico || r.podeResponderForaDoPublico);
  const corTaxa =
    r.taxa === null
      ? 'text-muted'
      : r.taxa >= 60
        ? 'text-success'
        : r.taxa >= 30
          ? 'text-warning'
          : 'text-danger';
  const perguntas = r.perguntas.map((x) => x.pergunta);

  async function encerrar() {
    if (ocupado || !window.confirm('Encerrar a pesquisa? Não será mais possível responder.')) return;
    setOcupado(true);
    try {
      const ok = await api.post(`/rh/pesquisas/${id}/encerrar`, RH.GravacaoParteC);
      avisarRh('sucesso', ok.mensagem);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await recarregar();
    }
  }

  return (
    <>
      <Cabecalho icone="bi-clipboard-data" titulo={p.titulo}>
        {pode('surveys.edit') && (
          <>
            <Link to={`/rh/pesquisas/${id}/editar`} className="btn btn-warning btn-sm">
              <i className="bi bi-pencil me-1" aria-hidden="true" /> Editar
            </Link>
            {/* web2-02: btn-outline-secondary (o btn-outline-dark do PHP some no escuro, 1,16:1). */}
            {p.situacao === 'ativa' && (
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                disabled={ocupado}
                onClick={() => void encerrar()}
              >
                <i className="bi bi-lock me-1" aria-hidden="true" /> Encerrar
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm"
          onClick={() => void navegar('/rh/pesquisas')}
        >
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </button>
      </Cabecalho>
      <div className="mb-3">
        <span className={`badge ${seloSituacao(p.situacao)}`}>{primeiraMaiuscula(p.situacao)}</span>{' '}
        <span className="badge bg-info text-dark">{RH.ROTULOS_TIPO_PESQUISA[p.tipo]}</span>{' '}
        {p.anonima ? (
          <span className="badge bg-dark">
            <i className="bi bi-incognito" aria-hidden="true" /> Anônima
          </span>
        ) : (
          <span className="badge bg-light text-dark border">Identificada</span>
        )}{' '}
        <span className="badge bg-light text-dark border">
          <i className="bi bi-people" aria-hidden="true" /> {p.departamento ?? 'Todos os departamentos'}
        </span>{' '}
        {(p.inicio || p.fim) && (
          <span className="badge bg-light text-dark border">
            <Periodo inicio={p.inicio} fim={p.fim} />
          </span>
        )}
        {p.descricao && <p className="text-muted mt-2 mb-0 texto-livre">{p.descricao}</p>}
      </div>
      <div className="row g-3 mb-3">
        {(
          [
            [String(r.participantes), 'Participantes', 'text-primary'],
            [String(r.publico), 'Público-alvo (com acesso)', 'text-secondary'],
            [r.taxa === null ? '—' : `${r.taxa}%`, 'Taxa de participação', corTaxa],
            [String(perguntas.length), 'Perguntas', 'text-info'],
          ] as const
        ).map(([valor, rotulo, cor]) => (
          <div className="col-6 col-md-3" key={rotulo}>
            <div className="card stat-card shadow-sm">
              <div className="card-body text-center">
                <div className={`stat-value ${cor}`}>{valor}</div>
                <div className="stat-label">{rotulo}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <section className="card border-0 shadow-sm mb-3" aria-labelledby="resultados-titulo">
        <div className="card-header bg-white fw-semibold" id="resultados-titulo">
          <i className="bi bi-bar-chart me-1" aria-hidden="true" /> Resultados por pergunta
        </div>
        <div className="card-body">
          <EstatisticasDasPerguntas itens={r.perguntas} />
        </div>
      </section>
      {p.situacao === 'ativa' && perguntas.length > 0 && (
        <section className="card border-0 shadow-sm" id="respond" aria-labelledby="responder-titulo">
          <div className="card-header bg-white fw-semibold" id="responder-titulo">
            <i className="bi bi-pencil-square me-1" aria-hidden="true" /> Responder
          </div>
          <div className="card-body">
            {r.respondida ? (
              <div className="alert alert-success mb-0" role="status">
                <i className="bi bi-check-circle me-1" aria-hidden="true" /> Você já respondeu esta pesquisa.
              </div>
            ) : !podeResponder ? (
              <div className="alert alert-secondary mb-0">
                <i className="bi bi-lock me-1" aria-hidden="true" />{' '}
                {p.aberta ? MC.foraDoDepartamento : 'A pesquisa não está aberta para respostas.'}
              </div>
            ) : (
              <>
                <ErrosDoFormulario erro={resposta.erro} />
                <FormularioDeRespostas
                  key={`r${id}`}
                  perguntas={perguntas}
                  anonima={p.anonima}
                  enviando={resposta.enviando}
                  aoEnviar={(x) => void resposta.enviar(x)}
                />
              </>
            )}
          </div>
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Responder no portal

export function ResponderPesquisa() {
  const { pode } = useRh();
  const id = Number(useParams().id ?? 0);
  const cliente = useQueryClient();
  const chave = [...CHAVE_C.pesquisas, 'portal', id];
  const ok = pode('my.view') && pode('surveys.view');
  const consulta = useQuery({
    queryKey: chave,
    queryFn: () => api.get(`/rh/pesquisas/${id}/portal`, RH.PesquisaNoPortal),
    enabled: ok && id > 0,
    retry: false,
  });
  useTituloDaTela(consulta.data?.pesquisa.titulo ?? 'Pesquisa');
  const resposta = useResponder(id, async () => {
    await cliente.invalidateQueries({ queryKey: CHAVE_C.pesquisas });
  });
  if (!ok) return <SemPermissao />;
  const voltar = (
    <div className="mb-3">
      <Link to="/rh/pesquisas" className="text-decoration-none">
        <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar às pesquisas
      </Link>
    </div>
  );
  if (consulta.error instanceof ErroDaApi && (consulta.error.status === 404 || consulta.error.status === 403))
    return (
      <>
        {voltar}
        <div className="alert alert-danger" role="alert">
          {consulta.error.message || MC.pesquisaIndisponivel}
        </div>
      </>
    );
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  const { pesquisa: s, respondida, aberta, perguntas } = consulta.data;
  const tipo = (RH.ROTULOS_TIPO_PESQUISA as Record<string, string>)[s.tipo] ?? primeiraMaiuscula(s.tipo);
  return (
    <>
      {voltar}
      <div className="row justify-content-center">
        <div className="col-lg-8">
          <article className="card border-0 shadow-sm" aria-labelledby="pesquisa-titulo">
            <div className="card-body p-4">
              <span className="badge bg-info text-dark">{tipo}</span>{' '}
              {s.anonima ? (
                <span className="badge bg-dark">
                  <i className="bi bi-incognito" aria-hidden="true" /> Anônima
                </span>
              ) : (
                <span className="badge bg-light text-dark border">Identificada</span>
              )}
              <h1 className="fw-bold h3 mt-2" id="pesquisa-titulo">
                {s.titulo}
              </h1>
              {s.descricao && <p className="text-muted texto-livre">{s.descricao}</p>}
              {s.fim && <small className="text-muted d-block mb-3">Disponível até {dataCurta(s.fim)}</small>}
              <hr />
              {respondida ? (
                <div className="alert alert-success mb-0" role="status">
                  <i className="bi bi-check-circle me-1" aria-hidden="true" /> Você já respondeu esta
                  pesquisa. Obrigado pela participação!
                </div>
              ) : !aberta ? (
                <div className="alert alert-secondary mb-0">
                  <i className="bi bi-lock me-1" aria-hidden="true" /> Esta pesquisa não está aberta para
                  respostas no momento.
                </div>
              ) : perguntas.length === 0 ? (
                <div className="alert alert-warning mb-0">Esta pesquisa ainda não possui perguntas.</div>
              ) : (
                <>
                  <ErrosDoFormulario erro={resposta.erro} />
                  <FormularioDeRespostas
                    perguntas={perguntas}
                    anonima={s.anonima}
                    enviando={resposta.enviando}
                    aoEnviar={(x) => void resposta.enviar(x)}
                  />
                </>
              )}
            </div>
          </article>
        </div>
      </div>
    </>
  );
}
