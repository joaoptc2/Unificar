/**
 * Dashboard do RH — C/DashboardController.php e V/dashboard/index.php
 * (docs/porte-rh-parte-d.md RHD38-RHD43): os cartões, o cartão das vacinas
 * (vaccines.view), os gráficos (Grafico: chart.js empacotado com as cores do
 * tema, DR315/XR316), os próximos vencimentos, os compromissos de hoje e os
 * indicadores.
 *
 * - A API monta os blocos que a pessoa pode ver (DR303) com o cache por bloco
 *   (DR308); a tela mostra o bloco que veio e esconde o que não veio.
 * - Registro de blocos da web: cada região (cartões, alertas, indicadores) é
 *   uma lista {id, parte, desenhar}; os blocos da parte (c) (vagas abertas,
 *   candidatos por status, aniversariantes, denúncias em aberto) entraram
 *   nessas listas e na coluna da direita na junção, em blocos "parte (c)"
 *   (§12.2). Denúncias em aberto só aparece com mais de zero (como no PHP),
 *   e então o cartão das vacinas passa a col-md-8.
 * - Os links ao funcionário, aos vencimentos e à agenda só aparecem para quem
 *   tem a chave do destino (XR313).
 * - "Buscar" no cabeçalho abre a busca global (Ctrl+K) para quem não tem
 *   teclado (XR325).
 * - O bloco de vacinas pode vir null: as vagas das leituras pesadas estavam
 *   lotadas (carga1-vc-01). O resto do painel abre; o cartão diz que a
 *   contagem está indisponível agora e oferece "Tentar de novo".
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api } from '../../../api';
import { Carregando, FalhaAoCarregar } from '../../../componentes/Estados';
import { comAlfa, Grafico } from '../../../componentes/Grafico';
import { useTituloDaTela } from '../../../titulo';
import { dataBr, dataHoraBr, SemPermissao, useRh } from '../comum';
import { CHAVE_D, D, SeloDePrazo } from '../comumParteD';
import { abrirBuscaRh, CHAVES_DA_BUSCA } from '../busca/AtalhoDaBusca';

type Blocos = RH.BlocosDoPainel;
const APP = RH.MENSAGENS_APP_RH_D;

interface PropsDoBloco {
  blocos: Blocos;
  links: RH.PainelResposta['links'];
  hoje: string;
  /** Pede o painel de novo (o cartão de um bloco indisponível agora). */
  recarregar: () => void;
  recarregando: boolean;
}

interface BlocoDaWeb {
  id: string;
  parte: 'c' | 'd';
  /** null quando o bloco não veio (sem a chave ou sem a parte). */
  desenhar: (p: PropsDoBloco) => ReactNode | null;
}

/**
 * O fundo claro do ícone do cartão. O "bg-primary bg-opacity-10" do PHP
 * (V/dashboard/index.php:13) não funciona com a folha do portal: o
 * .bg-primary de portal.css tem !important e vence o bg-opacity-10, e o
 * ícone some no quadrado da cor cheia (PDR315). Para a primária vai o
 * contorno de estilos/telas.css (.bg-primary-bg-opacity-10, o mesmo de
 * Documentos > Indicador); as outras cores não têm a regra com !important.
 */
function fundoDoIcone(cor: string): string {
  return cor === 'primary' ? 'bg-primary-bg-opacity-10' : `bg-${cor} bg-opacity-10`;
}

function Cartao({
  cor,
  icone,
  valor,
  rotulo,
}: {
  cor: string;
  icone: string;
  valor: number;
  rotulo: string;
}) {
  return (
    <div className="col-6 col-md-3">
      <div className="card stat-card shadow-sm h-100">
        <div className="card-body d-flex align-items-center">
          <div className={`stat-icon ${fundoDoIcone(cor)} text-${cor} me-3`} aria-hidden="true">
            <i className={`bi ${icone}`} />
          </div>
          <div>
            <div className={`stat-value text-${cor}`}>{valor}</div>
            <div className="stat-label">{rotulo}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Os cartões do topo (V/dashboard/index.php:9-60); a (c) acrescenta "Vagas Abertas". */
export const CARTOES_DO_PAINEL: BlocoDaWeb[] = [
  {
    id: 'ativos',
    parte: 'd',
    desenhar: ({ blocos }) =>
      blocos.contagem_por_status ? (
        <Cartao cor="primary" icone="bi-people" valor={blocos.contagem_por_status.ativo} rotulo="Ativos" />
      ) : null,
  },
  {
    id: 'afastados',
    parte: 'd',
    desenhar: ({ blocos }) =>
      blocos.contagem_por_status ? (
        <Cartao
          cor="warning"
          icone="bi-person-dash"
          valor={blocos.contagem_por_status.afastado}
          rotulo="Afastados"
        />
      ) : null,
  },
  {
    id: 'vencidos',
    parte: 'd',
    desenhar: ({ blocos }) =>
      blocos.vencidos !== undefined ? (
        <Cartao cor="danger" icone="bi-exclamation-triangle" valor={blocos.vencidos} rotulo="Vencidos" />
      ) : null,
  },
  // parte (c): início
  {
    id: 'vagas_abertas',
    parte: 'c',
    desenhar: ({ blocos }) =>
      blocos.vagas_abertas !== undefined ? (
        <Cartao cor="success" icone="bi-briefcase" valor={blocos.vagas_abertas} rotulo="Vagas Abertas" />
      ) : null,
  },
  // parte (c): fim
];

/** A linha dos alertas (vacinas; a (c) acrescenta "Denúncias em aberto"). */
export const ALERTAS_DO_PAINEL: BlocoDaWeb[] = [
  {
    id: 'vacinas',
    parte: 'd',
    desenhar: ({ blocos, links, recarregar, recarregando }) => {
      const va = blocos.vacinas;
      if (va === undefined) return null;
      const validar = blocos.validacoes_vacina ?? 0;
      const paraValidar =
        validar > 0 ? (
          <>
            {' '}
            · <span className="badge bg-info text-dark">{validar}</span> comprovante(s) para validar
          </>
        ) : null;
      const icone = (
        <div className="stat-icon bg-danger bg-opacity-10 text-danger" aria-hidden="true">
          <i className="bi bi-shield-plus" />
        </div>
      );
      // parte (c): início — com "Denúncias em aberto" ao lado, as vacinas ficam em col-md-8.
      const largura = blocos.denuncias_abertas ? 'col-md-8' : 'col-md-12';
      // parte (c): fim
      // carga1-vc-01: sem vaga das leituras pesadas, a contagem não veio; o resto do painel, sim.
      if (va === null) {
        return (
          <div className={largura}>
            <div className="card stat-card shadow-sm" data-teste="vacinas-indisponivel">
              <div className="card-body d-flex align-items-center flex-wrap gap-3">
                {icone}
                <div className="flex-grow-1">
                  <div className="stat-label">Vacinas dos funcionários</div>
                  <div className="small" role="status">
                    {APP.vacinasIndisponiveis}
                    {paraValidar}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  onClick={recarregar}
                  disabled={recarregando}
                >
                  <i className="bi bi-arrow-clockwise me-1" aria-hidden="true" />
                  {APP.tentarDeNovo}
                </button>
              </div>
            </div>
          </div>
        );
      }
      const corpo = (
        <div className="card-body d-flex align-items-center flex-wrap gap-3">
          {icone}
          <div className="flex-grow-1">
            <div className="stat-label">Vacinas dos funcionários</div>
            <div className="small">
              <span className="badge bg-danger">{va.vencida}</span> com vacina vencida ·{' '}
              <span className="badge bg-warning text-dark">{va.vencendo}</span> vencendo ·{' '}
              <span className="badge bg-secondary">{va.pendente}</span> com esquema pendente
              {paraValidar}
            </div>
          </div>
        </div>
      );
      return (
        <div className={largura}>
          {links.vacinas ? (
            <Link className="card stat-card shadow-sm text-decoration-none rh-cartao-link" to="/rh/vacinas">
              {corpo}
            </Link>
          ) : (
            <div className="card stat-card shadow-sm">{corpo}</div>
          )}
        </div>
      );
    },
  },
  // parte (c): início
  {
    id: 'denuncias_abertas',
    parte: 'c',
    // Só com mais de zero (V/dashboard/index.php:84); o bloco só vem com complaints.view.
    desenhar: ({ blocos }) =>
      blocos.denuncias_abertas ? (
        <div className="col-md-4">
          <Link
            className="card stat-card shadow-sm text-decoration-none rh-cartao-link h-100"
            to="/rh/denuncias"
          >
            <div className="card-body d-flex align-items-center">
              <div className="stat-icon bg-warning bg-opacity-10 text-warning me-3" aria-hidden="true">
                <i className="bi bi-shield-exclamation" />
              </div>
              <div>
                <div className="stat-value text-warning">{blocos.denuncias_abertas}</div>
                <div className="stat-label">Denúncias em aberto</div>
              </div>
            </div>
          </Link>
        </div>
      ) : null,
  },
  // parte (c): fim
];

/** Os indicadores da coluna da direita; a (c) acrescenta "Vagas abertas". */
export const INDICADORES_DO_PAINEL: BlocoDaWeb[] = [
  {
    id: 'total',
    parte: 'd',
    desenhar: ({ blocos }) =>
      blocos.contagem_por_status ? (
        <Indicador rotulo="Total de funcionários" valor={blocos.contagem_por_status.total} />
      ) : null,
  },
  {
    id: 'admissoes_30_dias',
    parte: 'd',
    desenhar: ({ blocos }) =>
      blocos.admissoes_30_dias !== undefined ? (
        <Indicador rotulo="Admissões (30 dias)" valor={blocos.admissoes_30_dias} classe="text-success" />
      ) : null,
  },
  {
    id: 'notificacoes_nao_lidas',
    parte: 'd',
    desenhar: ({ blocos }) =>
      blocos.notificacoes_nao_lidas !== undefined ? (
        <Indicador
          rotulo="Notificações pendentes"
          valor={blocos.notificacoes_nao_lidas}
          classe="text-warning"
        />
      ) : null,
  },
  // parte (c): início
  {
    id: 'vagas_abertas',
    parte: 'c',
    desenhar: ({ blocos }) =>
      blocos.vagas_abertas !== undefined ? (
        <Indicador rotulo="Vagas abertas" valor={blocos.vagas_abertas} classe="text-info" />
      ) : null,
  },
  // parte (c): fim
];

function Indicador({ rotulo, valor, classe }: { rotulo: string; valor: number; classe?: string }) {
  return (
    <div className="d-flex justify-content-between mb-2 rh-indicador">
      <span className="small">{rotulo}</span>
      <strong className={classe}>{valor}</strong>
    </div>
  );
}

function SemDados() {
  return <p className="text-muted small text-center my-3">Nenhum dado.</p>;
}

function Secao({
  icone,
  titulo,
  children,
  extra,
}: {
  icone: string;
  titulo: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <section className="card border-0 shadow-sm h-100">
      <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
        <h2 className="h6 mb-0 fw-semibold">
          <i className={`bi ${icone} me-1`} aria-hidden="true" /> {titulo}
        </h2>
        {extra}
      </div>
      {children}
    </section>
  );
}

const rotuloDe = (r: string | null) => r ?? '—';

export function Painel() {
  const { pode } = useRh();
  useTituloDaTela('Dashboard');
  const permitido = pode('dashboard.view');
  const consulta = useQuery({
    queryKey: CHAVE_D.painel,
    queryFn: () => api.get('/rh/painel', RH.PainelResposta),
    enabled: permitido,
  });
  if (!permitido) return <SemPermissao />;
  if (consulta.isPending) return <Carregando />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  const { blocos, links, agora } = consulta.data;
  const props: PropsDoBloco = {
    blocos,
    links,
    hoje: agora.slice(0, 10),
    recarregar: () => void consulta.refetch(),
    recarregando: consulta.isFetching,
  };
  const desenhar = (lista: BlocoDaWeb[]) =>
    lista.map((b) => ({ id: b.id, no: b.desenhar(props) })).filter((x) => x.no !== null);
  const cartoes = desenhar(CARTOES_DO_PAINEL);
  const alertas = desenhar(ALERTAS_DO_PAINEL);
  const indicadores = desenhar(INDICADORES_DO_PAINEL);
  const buscar = CHAVES_DA_BUSCA.some((c) => pode(c));

  const dep = blocos.por_departamento;
  const con = blocos.por_contrato;
  const mes = blocos.vencimentos_por_mes;
  const prox = blocos.proximos_vencimentos;
  const hojeEv = blocos.compromissos_hoje;
  // parte (c): início
  const aniv = blocos.aniversariantes;
  const cand = blocos.candidatos_por_status;
  // parte (c): fim

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-speedometer2 me-2" aria-hidden="true" />
          Dashboard
        </h1>
        <div className="d-flex align-items-center gap-2 flex-wrap">
          {buscar && (
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={abrirBuscaRh}>
              <i className="bi bi-search me-1" aria-hidden="true" /> Buscar{' '}
              <kbd className="ms-1" aria-hidden="true">
                Ctrl+K
              </kbd>
            </button>
          )}
          <small className="text-muted">{dataHoraBr(agora)}</small>
        </div>
      </div>

      {cartoes.length > 0 && (
        <div className="row g-3 mb-4">
          {cartoes.map((c) => (
            <Fragmento key={c.id}>{c.no}</Fragmento>
          ))}
        </div>
      )}
      {alertas.length > 0 && (
        <div className="row g-3 mb-4">
          {alertas.map((c) => (
            <Fragmento key={c.id}>{c.no}</Fragmento>
          ))}
        </div>
      )}

      <div className="row g-3">
        <div className="col-lg-8">
          <div className="row g-3 mb-3">
            {dep && (
              <div className="col-md-6">
                <Secao icone="bi-pie-chart" titulo="Funcionários por Departamento">
                  <div className="card-body">
                    {dep.length === 0 ? (
                      <SemDados />
                    ) : (
                      <Grafico
                        rotulo="Funcionários ativos por departamento"
                        altura="medio"
                        tabela={{
                          legenda: 'Funcionários por Departamento',
                          cabecalho: ['Departamento', 'Funcionários'],
                          linhas: dep.map((d) => [rotuloDe(d.rotulo), String(d.total)]),
                        }}
                        montar={(tema) => ({
                          type: 'doughnut',
                          data: {
                            labels: dep.map((d) => rotuloDe(d.rotulo)),
                            datasets: [
                              { data: dep.map((d) => d.total), backgroundColor: tema.paleta, borderWidth: 0 },
                            ],
                          },
                          options: {
                            maintainAspectRatio: false,
                            cutout: '60%',
                            plugins: {
                              legend: { position: 'right', labels: { color: tema.muted, boxWidth: 12 } },
                            },
                          },
                        })}
                      />
                    )}
                  </div>
                </Secao>
              </div>
            )}
            {con && (
              <div className="col-md-6">
                <Secao icone="bi-bar-chart" titulo="Tipos de Contrato (Ativos)">
                  <div className="card-body">
                    {con.length === 0 ? (
                      <SemDados />
                    ) : (
                      <Grafico
                        rotulo="Funcionários ativos por tipo de contrato"
                        altura="medio"
                        tabela={{
                          legenda: 'Tipos de Contrato (Ativos)',
                          cabecalho: ['Contrato', 'Funcionários'],
                          linhas: con.map((d) => [rotuloDe(d.rotulo), String(d.total)]),
                        }}
                        montar={(tema) => ({
                          type: 'bar',
                          data: {
                            labels: con.map((d) => rotuloDe(d.rotulo)),
                            datasets: [
                              {
                                label: 'Funcionários',
                                data: con.map((d) => d.total),
                                backgroundColor: tema.paleta[0],
                              },
                            ],
                          },
                          options: {
                            maintainAspectRatio: false,
                            indexAxis: 'y',
                            plugins: { legend: { display: false } },
                            scales: {
                              x: { ticks: { color: tema.muted, precision: 0 }, grid: { color: tema.grid } },
                              y: { ticks: { color: tema.muted }, grid: { display: false } },
                            },
                          },
                        })}
                      />
                    )}
                  </div>
                </Secao>
              </div>
            )}
          </div>

          {mes && (
            <div className="mb-3">
              <Secao icone="bi-graph-up" titulo="Vencimentos nos Próximos 6 Meses">
                <div className="card-body">
                  <Grafico
                    rotulo="Vencimentos nos próximos 6 meses"
                    altura="baixo"
                    tabela={{
                      legenda: 'Vencimentos nos Próximos 6 Meses',
                      cabecalho: ['Mês', 'Vencimentos'],
                      linhas: mes.map((m) => [m.rotulo, String(m.total)]),
                    }}
                    montar={(tema) => ({
                      type: 'line',
                      data: {
                        labels: mes.map((m) => m.rotulo),
                        datasets: [
                          {
                            label: 'Vencimentos',
                            data: mes.map((m) => m.total),
                            tension: 0.35,
                            borderColor: tema.danger,
                            backgroundColor: comAlfa(tema.danger, 0.1),
                            fill: true,
                            pointBackgroundColor: tema.danger,
                          },
                        ],
                      },
                      options: {
                        maintainAspectRatio: false,
                        plugins: { legend: { display: false } },
                        scales: {
                          x: { ticks: { color: tema.muted }, grid: { display: false } },
                          y: {
                            beginAtZero: true,
                            ticks: { color: tema.muted, precision: 0 },
                            grid: { color: tema.grid },
                          },
                        },
                      },
                    })}
                  />
                </div>
              </Secao>
            </div>
          )}

          {prox && (
            <div className="mb-3">
              <Secao
                icone="bi-clock"
                titulo="Vencimentos Próximos"
                extra={
                  links.vencimentos ? (
                    <Link to="/rh/vencimentos" className="small text-decoration-none">
                      Ver todos
                    </Link>
                  ) : undefined
                }
              >
                <div className="card-body p-0">
                  <div className="table-responsive">
                    <table className="table table-hover mb-0">
                      <caption className="visually-hidden">Vencimentos próximos</caption>
                      <thead className="table-light">
                        <tr>
                          <th scope="col">Funcionário</th>
                          <th scope="col">Item</th>
                          <th scope="col">Vencimento</th>
                          <th scope="col">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {prox.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="text-center text-muted py-3">
                              {D.semVencimentosProximos}
                            </td>
                          </tr>
                        ) : (
                          prox.map((v) => (
                            <tr key={v.id}>
                              <td className="text-break">
                                {links.funcionarios ? (
                                  <Link
                                    to={`/rh/funcionarios/${v.funcionarioId}`}
                                    className="text-decoration-none"
                                  >
                                    {v.funcionario}
                                  </Link>
                                ) : (
                                  v.funcionario
                                )}
                              </td>
                              <td className="text-break">{v.titulo}</td>
                              <td className="text-nowrap">{dataBr(v.vencimento)}</td>
                              <td>
                                <SeloDePrazo
                                  hoje={props.hoje}
                                  data={v.vencimento}
                                  classes={{
                                    vencido: 'badge-vencido',
                                    proximo: 'badge-proximo',
                                    depois: 'badge-valido',
                                  }}
                                />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </Secao>
            </div>
          )}
        </div>

        <div className="col-lg-4">
          {hojeEv && (
            <div className="mb-3">
              <Secao icone="bi-calendar-check" titulo="Hoje">
                <div className="card-body">
                  {hojeEv.length === 0 ? (
                    <p className="text-muted small text-center">{D.semCompromissosHoje}</p>
                  ) : (
                    <ul className="list-unstyled mb-0">
                      {hojeEv.map((ev) => (
                        <li key={ev.id} className="d-flex align-items-start mb-2 pb-2 border-bottom">
                          <div className="me-2">
                            <span className="badge bg-primary">
                              {ev.hora ? ev.hora.slice(0, 5) : '--:--'}
                            </span>
                          </div>
                          <div className="text-break">
                            <div className="small fw-semibold">{ev.titulo}</div>
                            {ev.funcionario && <small className="text-muted">{ev.funcionario}</small>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {links.agenda && (
                    <Link to="/rh/agenda" className="btn btn-outline-primary btn-sm w-100 mt-2">
                      Ver Agenda
                    </Link>
                  )}
                </div>
              </Secao>
            </div>
          )}
          {/* parte (c): início */}
          {aniv && (
            <div className="mb-3">
              <Secao
                icone="bi-gift"
                titulo={`Aniversariantes — ${RH.MESES_RH[Number(agora.slice(5, 7))] ?? ''}`}
              >
                <div className="card-body">
                  {aniv.length === 0 ? (
                    <p className="text-muted small text-center">Nenhum aniversariante este mês.</p>
                  ) : (
                    <ul className="list-unstyled mb-0">
                      {aniv.map((b, i) => {
                        const hoje = b.dia === Number(agora.slice(8, 10));
                        return (
                          <li
                            key={i}
                            className={`d-flex align-items-center mb-2${hoje ? ' bg-warning bg-opacity-10 rounded p-1' : ''}`}
                          >
                            <span
                              className={`badge ${hoje ? 'bg-warning text-dark' : 'bg-light text-dark'} me-2`}
                            >
                              {`${String(b.dia).padStart(2, '0')}/${agora.slice(5, 7)}`}
                            </span>
                            <div className="small text-break">
                              <div className="fw-semibold">{b.nome}</div>
                              <small className="text-muted">{b.departamento ?? ''}</small>
                            </div>
                            {hoje && <span className="badge bg-warning text-dark ms-auto">Hoje!</span>}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {links.aniversariantes && (
                    <Link to="/rh/aniversariantes" className="btn btn-outline-primary btn-sm w-100 mt-2">
                      Ver Todos
                    </Link>
                  )}
                </div>
              </Secao>
            </div>
          )}
          {/* parte (c): fim */}
          {indicadores.length > 0 && (
            <div className="mb-3">
              <Secao icone="bi-graph-up" titulo="Indicadores">
                <div className="card-body">
                  {indicadores.map((i) => (
                    <Fragmento key={i.id}>{i.no}</Fragmento>
                  ))}
                </div>
              </Secao>
            </div>
          )}
          {/* parte (c): início */}
          {cand && (
            <Secao icone="bi-person-lines-fill" titulo="Candidatos por Status">
              <div className="card-body">
                {cand.length === 0 ? (
                  <SemDados />
                ) : (
                  <Grafico
                    rotulo="Candidatos por status"
                    altura="medio"
                    tabela={{
                      legenda: 'Candidatos por Status',
                      cabecalho: ['Status', 'Candidatos'],
                      linhas: cand.map((c) => [c.rotulo, String(c.total)]),
                    }}
                    montar={(tema) => ({
                      type: 'pie',
                      data: {
                        labels: cand.map((c) => c.rotulo),
                        datasets: [
                          { data: cand.map((c) => c.total), backgroundColor: tema.paleta, borderWidth: 0 },
                        ],
                      },
                      options: {
                        maintainAspectRatio: false,
                        plugins: {
                          legend: {
                            position: 'bottom',
                            labels: { color: tema.muted, boxWidth: 10, font: { size: 11 } },
                          },
                        },
                      },
                    })}
                  />
                )}
              </div>
            </Secao>
          )}
          {/* parte (c): fim */}
        </div>
      </div>
    </>
  );
}

function Fragmento({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
