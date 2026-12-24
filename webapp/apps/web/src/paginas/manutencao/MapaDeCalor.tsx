/**
 * Mapa de Calor por Setor — M/pages/heatmap.php (MA260): o período no
 * endereço (30, 90 ou 365 dias; outro vale 30), os cartões, o gráfico de
 * barras horizontais "Ordens de Serviço" e "Locais QR" (Chart.js empacotado,
 * com a tabela equivalente) e o detalhamento com o volume relativo. "QR"
 * conta os locais com QR do setor, não os chamados (PDM114, paridade).
 */
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { api } from '../../api';
import { comAlfa, Grafico } from '../../componentes/Grafico';
import { useTituloDaTela } from '../../titulo';
import { CarregandoNoCartao, FalhaNoCartao, SemPermissao, useManutencao } from './comum';
import { Barra, CartaoNumero, CHAVE_GESTAO, LG, mensagemDe } from './gestao';

const R = Manutencao;
const ROTULOS_PERIODO: Record<Manutencao.PeriodoMapa, string> = {
  30: 'Últimos 30 dias',
  90: 'Últimos 90 dias',
  365: 'Último ano',
};
/**
 * web1-05: o botão mostra "30d" e o nome acessível começa pelo mesmo texto
 * (WCAG 2.5.3, quem fala "30d" com o controle por voz acerta); o resto vai
 * escondido para o leitor de tela.
 */
const SUFIXO_PERIODO: Record<Manutencao.PeriodoMapa, string> = {
  30: ' (últimos 30 dias)',
  90: ' (últimos 90 dias)',
  365: ' (último ano)',
};

export function MapaDeCalor() {
  const { pode } = useManutencao();
  useTituloDaTela('Mapa de Calor');
  const [params] = useSearchParams();
  const periodo = R.ConsultaMapaDeCalor.parse({ periodo: params.get('periodo') ?? undefined }).periodo;
  const mapa = useQuery({
    queryKey: [...CHAVE_GESTAO.mapa, periodo],
    queryFn: () => api.get(`/manutencao/mapa-de-calor?periodo=${periodo}`, R.MapaDeCalorResposta),
    enabled: pode('heatmap.view'),
  });
  if (!pode('heatmap.view')) return <SemPermissao />;
  const d = mapa.data;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-fire me-2" aria-hidden="true" />
          Mapa de Calor por Setor
        </h1>
        <nav className="d-flex gap-2" aria-label="Período">
          {LG.periodosMapa.map((p) => (
            <Link
              key={p}
              className={`btn btn-${p === periodo ? 'primary' : 'outline-secondary'} btn-sm`}
              to={`/manutencao/mapa-de-calor?periodo=${p}`}
              aria-current={p === periodo ? 'page' : undefined}
            >
              {p}d<span className="visually-hidden">{SUFIXO_PERIODO[p]}</span>
            </Link>
          ))}
        </nav>
      </div>
      {mapa.isPending && <CarregandoNoCartao />}
      {mapa.isError && (
        <FalhaNoCartao
          mensagem={mensagemDe(mapa.error, 'Não foi possível carregar o mapa de calor.')}
          tentar={() => void mapa.refetch()}
        />
      )}
      {d && <ConteudoDoMapa dados={d} />}
    </>
  );
}

function ConteudoDoMapa({ dados }: { dados: Manutencao.MapaDeCalorResposta }) {
  const setores = dados.setores;
  const altura = Math.max(200, setores.length * 35);
  return (
    <>
      <div className="row g-3 mb-4">
        <CartaoNumero icone="bi-clipboard-data" cor="primary" valor={dados.totalOs} rotulo="OS no período" />
        <CartaoNumero icone="bi-qr-code" cor="success" valor={dados.totalLocaisQr} rotulo="Locais QR" />
        <CartaoNumero icone="bi-building" cor="warning" valor={setores.length} rotulo="Setores ativos" />
      </div>

      <div className="card border-0 shadow-sm mb-4">
        <div className="card-header bg-white fw-semibold">
          <i className="bi bi-bar-chart-line me-1" aria-hidden="true" /> Chamados por Setor —{' '}
          {ROTULOS_PERIODO[dados.periodo]}
        </div>
        <div className="card-body">
          {/* A altura do canvas do PHP cresce com os setores (max(200, n × 35)). */}
          <div className="man-grafico-setores" style={{ ['--altura' as string]: `${altura}px` }}>
            <Grafico
              rotulo={`Gráfico de barras: ordens de serviço e locais QR por setor, ${ROTULOS_PERIODO[dados.periodo].toLowerCase()}`}
              altura="alto"
              versao={String(altura)}
              tabela={{
                legenda: `Chamados por setor — ${ROTULOS_PERIODO[dados.periodo]}`,
                cabecalho: ['Setor', 'Ordens de Serviço', 'Locais QR'],
                linhas: setores.map((s) => [s.setor, String(s.os), String(s.locaisQr)]),
              }}
              montar={(tema) => {
                const corOs = tema.paleta[0] ?? tema.primary;
                const corQr = tema.paleta[1] ?? tema.accent;
                return {
                  type: 'bar',
                  data: {
                    labels: setores.map((s) => s.setor),
                    datasets: [
                      {
                        label: 'Ordens de Serviço',
                        data: setores.map((s) => s.os),
                        backgroundColor: comAlfa(corOs, 0.7),
                        borderColor: corOs,
                        borderWidth: 1,
                      },
                      {
                        label: 'Locais QR',
                        data: setores.map((s) => s.locaisQr),
                        backgroundColor: comAlfa(corQr, 0.7),
                        borderColor: corQr,
                        borderWidth: 1,
                      },
                    ],
                  },
                  options: {
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { position: 'top' } },
                    scales: { x: { beginAtZero: true, ticks: { stepSize: 1 } } },
                  },
                };
              }}
            />
          </div>
        </div>
      </div>

      <div className="card border-0 shadow-sm mb-4">
        <div className="card-header bg-white fw-semibold">
          <i className="bi bi-table me-1" aria-hidden="true" /> Detalhamento por Setor
        </div>
        <div className="card-body p-0">
          <div className="table-responsive">
            <table className="table table-sm table-hover mb-0 tabela-empilhada">
              <caption className="visually-hidden">Detalhamento por setor</caption>
              <thead>
                <tr>
                  <th scope="col">Setor</th>
                  <th scope="col">OS</th>
                  <th scope="col">QR</th>
                  <th scope="col">Total</th>
                  <th scope="col" className="man-col-barra">
                    Volume relativo
                  </th>
                </tr>
              </thead>
              <tbody>
                {setores.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center text-muted py-4">
                      Nenhum setor cadastrado.
                    </td>
                  </tr>
                )}
                {setores.map((s) => (
                  <tr key={s.setorId}>
                    <td data-rotulo="Setor" className="man-quebra">
                      <strong>{s.setor}</strong>
                    </td>
                    <td data-rotulo="OS">{s.os}</td>
                    <td data-rotulo="QR">{s.locaisQr}</td>
                    <td data-rotulo="Total">
                      <strong>{s.total}</strong>
                    </td>
                    <td data-rotulo="Volume relativo">
                      <Barra
                        pct={s.volumeRelativo}
                        cor={
                          s.volumeRelativo >= 75 ? 'danger' : s.volumeRelativo >= 40 ? 'warning' : 'primary'
                        }
                        texto={s.total}
                        rotuloAcessivel={`${s.setor}: volume relativo ${s.volumeRelativo}%`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
