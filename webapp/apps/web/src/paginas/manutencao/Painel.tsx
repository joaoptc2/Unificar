/**
 * Painel da Manutenção — M/pages/dashboard.php (MA201–MA209): o alerta das
 * calibrações vencidas (todas contadas, sem repetir, até 5 nomes: XM113), os
 * seis cartões (MTTR de 90 dias com uma casa e vírgula, DM104), os gráficos
 * "OS por mês" (rótulos em português, XM101) e "OS por status" (a cor do
 * estado de cada status) pelo Chart.js empacotado com a tabela equivalente
 * (MA209), as últimas OS e o resumo. Nada aqui grava (DM101).
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { api } from '../../api';
import { Grafico, type Tema } from '../../componentes/Grafico';
import { useTituloDaTela } from '../../titulo';
import {
  CarregandoNoCartao,
  FalhaNoCartao,
  formatarData,
  SemPermissao,
  umaCasa,
  useManutencao,
} from './comum';
import { CartaoNumero, CHAVE_GESTAO, mensagemDe, rotulo } from './gestao';

/** Os rótulos do painel, no plural (dashboard.php:91), no gráfico e na tabela das últimas OS. */
const ROTULOS_STATUS_PAINEL: Record<string, string> = {
  open: 'Abertas',
  in_progress: 'Em andamento',
  waiting_part: 'Aguardando peça',
  completed: 'Concluídas',
  cancelled: 'Canceladas',
};

/** A cor de cada status da OS vem do estado que ele significa (dashboard.php:309-318). */
const ESTADO_DO_STATUS: Record<string, keyof Tema> = {
  open: 'info',
  in_progress: 'primary',
  waiting_part: 'warning',
  completed: 'success',
  cancelled: 'muted',
};

export function Painel() {
  const { pode } = useManutencao();
  useTituloDaTela('Dashboard');
  const painel = useQuery({
    queryKey: CHAVE_GESTAO.painel,
    queryFn: () => api.get('/manutencao/painel', Manutencao.PainelResposta),
    enabled: pode('dashboard.view'),
  });
  if (!pode('dashboard.view')) return <SemPermissao />;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-speedometer2 me-2" aria-hidden="true" />
          Dashboard
        </h1>
        <div className="d-flex gap-2">
          {pode('indicators.view') && (
            <Link className="btn btn-outline-primary btn-sm" to="/manutencao/indicadores">
              <i className="bi bi-graph-up me-1" aria-hidden="true" /> Indicadores
            </Link>
          )}
        </div>
      </div>
      {painel.isPending && <CarregandoNoCartao />}
      {painel.isError && (
        <FalhaNoCartao
          mensagem={mensagemDe(painel.error, 'Não foi possível carregar o painel.')}
          tentar={() => void painel.refetch()}
        />
      )}
      {painel.data && <ConteudoDoPainel dados={painel.data} />}
    </>
  );
}

function ConteudoDoPainel({ dados }: { dados: Manutencao.PainelResposta }) {
  const { pode } = useManutencao();
  const c = dados.cartoes;
  const vencidas = dados.calibracoesVencidas;
  return (
    <>
      {vencidas.total > 0 && (
        <div className="alert alert-danger d-flex align-items-center" role="alert">
          <i className="bi bi-exclamation-octagon fs-4 me-2" aria-hidden="true" />
          <div>
            <strong>{vencidas.total} equipamento(s) com calibração vencida:</strong>{' '}
            {vencidas.nomes.join(', ')}
            {vencidas.total > vencidas.nomes.length && ', …'}
            {pode('calibration.view') && (
              <Link to="/manutencao/calibracao?status=overdue" className="alert-link ms-2">
                ver detalhes
              </Link>
            )}
          </div>
        </div>
      )}

      <div className="row g-3 mb-4">
        <CartaoNumero
          coluna="col-6 col-md-4 col-xl-2"
          altura
          icone="bi-hdd-rack"
          cor="primary"
          valor={c.equipamentosTotal}
          rotulo="Equipamentos"
        />
        <CartaoNumero
          coluna="col-6 col-md-4 col-xl-2"
          altura
          icone="bi-clipboard-check"
          cor="info"
          valor={c.osAbertas}
          rotulo="OS Abertas"
        />
        <CartaoNumero
          coluna="col-6 col-md-4 col-xl-2"
          altura
          icone="bi-exclamation-triangle"
          cor="danger"
          valor={c.osAtrasadas}
          corDoValor={c.osAtrasadas > 0 ? 'danger' : 'success'}
          rotulo="OS Atrasadas"
        />
        <CartaoNumero
          coluna="col-6 col-md-4 col-xl-2"
          altura
          icone="bi-box-seam"
          cor="warning"
          valor={c.estoqueBaixo}
          corDoValor={c.estoqueBaixo > 0 ? 'warning' : 'success'}
          rotulo="Estoque Baixo"
        />
        <CartaoNumero
          coluna="col-6 col-md-4 col-xl-2"
          altura
          icone="bi-clock-history"
          cor="secondary"
          valor={c.mttrHoras !== null && c.mttrHoras > 0 ? `${umaCasa(c.mttrHoras)}h` : '—'}
          rotulo="MTTR 90d"
        />
        <CartaoNumero
          coluna="col-6 col-md-4 col-xl-2"
          altura
          icone="bi-rulers"
          cor="success"
          valor={c.conformidadeCalibracao !== null ? `${c.conformidadeCalibracao}%` : '—'}
          corDoValor={
            c.conformidadeCalibracao !== null && c.conformidadeCalibracao < 80 ? 'warning' : 'success'
          }
          rotulo="Conformidade Calib."
        />
      </div>

      <div className="row g-3 mb-4">
        <div className="col-lg-8">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-bar-chart me-1" aria-hidden="true" /> OS por mês (últimos 6 meses)
            </div>
            <div className="card-body">
              <Grafico
                rotulo="Gráfico de barras: ordens de serviço criadas por mês nos últimos 6 meses"
                altura="alto"
                tabela={{
                  legenda: 'OS por mês (últimos 6 meses)',
                  cabecalho: ['Mês', 'OS criadas'],
                  linhas: dados.osPorMes.map((m) => [m.rotulo, String(m.total)]),
                }}
                montar={(tema) => ({
                  type: 'bar',
                  data: {
                    labels: dados.osPorMes.map((m) => m.rotulo),
                    datasets: [
                      {
                        label: 'OS criadas',
                        data: dados.osPorMes.map((m) => m.total),
                        backgroundColor: tema.paleta[0],
                        borderRadius: 6,
                      },
                    ],
                  },
                  options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
                  },
                })}
              />
            </div>
          </div>
        </div>
        <div className="col-lg-4">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-pie-chart me-1" aria-hidden="true" /> OS por status
            </div>
            <div className="card-body">
              {dados.osPorStatus.length === 0 ? (
                <p className="text-center text-muted py-4 mb-0">Nenhuma OS registrada.</p>
              ) : (
                <Grafico
                  rotulo="Gráfico de rosca: ordens de serviço por status"
                  altura="alto"
                  tabela={{
                    legenda: 'OS por status',
                    cabecalho: ['Status', 'OS'],
                    linhas: dados.osPorStatus.map((s) => [s.rotulo, String(s.total)]),
                  }}
                  montar={(tema) => ({
                    type: 'doughnut',
                    data: {
                      labels: dados.osPorStatus.map((s) => s.rotulo),
                      datasets: [
                        {
                          data: dados.osPorStatus.map((s) => s.total),
                          backgroundColor: dados.osPorStatus.map(
                            (s) => tema[ESTADO_DO_STATUS[s.chave] ?? 'muted'] as string,
                          ),
                        },
                      ],
                    },
                    options: {
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { position: 'bottom' } },
                    },
                  })}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="row g-3">
        <div className="col-lg-8">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white d-flex justify-content-between align-items-center">
              <span className="fw-semibold">
                <i className="bi bi-clipboard2-pulse me-1" aria-hidden="true" /> Últimas Ordens de Serviço
              </span>
              {pode('service_orders.view') && (
                <Link className="btn btn-outline-secondary btn-sm" to="/manutencao/os">
                  <i className="bi bi-arrow-right me-1" aria-hidden="true" /> Ver todas
                </Link>
              )}
            </div>
            <div className="card-body p-0">
              {dados.ultimasOs.length === 0 ? (
                <p className="text-center text-muted py-4 mb-0">Nenhuma OS registrada.</p>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-hover mb-0 tabela-empilhada">
                    <caption className="visually-hidden">Últimas ordens de serviço</caption>
                    <thead>
                      <tr>
                        <th scope="col">OS</th>
                        <th scope="col">Título</th>
                        <th scope="col">Status</th>
                        <th scope="col">Data</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dados.ultimasOs.map((o) => (
                        <tr key={o.id}>
                          <td data-rotulo="OS">
                            <strong>{o.numero}</strong>
                          </td>
                          <td data-rotulo="Título" className="man-quebra">
                            {o.titulo}
                          </td>
                          <td data-rotulo="Status">
                            <span className={`badge badge-${o.status}`}>
                              {rotulo(ROTULOS_STATUS_PAINEL, o.status)}
                            </span>
                          </td>
                          <td data-rotulo="Data" className="text-muted">
                            {formatarData(o.criadaEm)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="col-lg-4">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-info-circle me-1" aria-hidden="true" /> Resumo
            </div>
            <div className="card-body p-0">
              <table className="table table-sm mb-0">
                <caption className="visually-hidden">Resumo</caption>
                <tbody>
                  <tr>
                    <th scope="row" className="fw-normal man-th-linha">
                      Equipamentos Ativos
                    </th>
                    <td className="text-end">
                      <strong>{c.equipamentosAtivos}</strong>
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="fw-normal man-th-linha">
                      OS Concluídas
                    </th>
                    <td className="text-end">
                      <strong>{c.osConcluidas}</strong>
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="fw-normal man-th-linha">
                      Técnicos Ativos
                    </th>
                    <td className="text-end">
                      <strong>{c.tecnicos}</strong>
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="fw-normal man-th-linha">
                      Peças em Estoque
                    </th>
                    <td className="text-end">
                      <strong>{c.pecasAtivas}</strong>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
