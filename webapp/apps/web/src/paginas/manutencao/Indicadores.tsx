/**
 * Indicadores e KPIs — M/pages/indicators.php (MA258–MA259): MTTR com a
 * definição do painel (DM104; a do PHP, `started_at` → `completed_at`, fica
 * na XM102), MTBF, disponibilidade, total de OS, manutenções atrasadas e
 * estoque baixo; as tabelas "OS por Status" (com a barra na cor do status),
 * "OS por Tipo", "Equipamentos por Criticidade" e "OS por Mês (Últimos 6
 * Meses)" — a página do PHP não tem gráfico, só barras de progresso.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { api } from '../../api';
import { useTituloDaTela } from '../../titulo';
import {
  CarregandoNoCartao,
  FalhaNoCartao,
  floatComoPhp,
  SemPermissao,
  umaCasa,
  useManutencao,
} from './comum';
import { Barra, CartaoNumero, CHAVE_GESTAO, mensagemDe } from './gestao';

const R = Manutencao;

/** A cor da barra de cada status (indicators.php:87). */
const COR_DO_STATUS: Record<string, string> = {
  open: 'primary',
  in_progress: 'warning',
  waiting_part: 'warning',
  completed: 'success',
  cancelled: 'secondary',
};

/** round($q * 100 / $total, 1) do PHP, impresso como o float do PHP ("12.5", "100"). */
function porcento(q: number, total: number): string {
  return floatComoPhp(total > 0 ? R.arredondarComoPhp((q * 100) / total, 1) : 0);
}

export function Indicadores() {
  const { pode } = useManutencao();
  useTituloDaTela('Indicadores');
  const ind = useQuery({
    queryKey: CHAVE_GESTAO.indicadores,
    queryFn: () => api.get('/manutencao/indicadores', R.IndicadoresResposta),
    enabled: pode('indicators.view'),
  });
  if (!pode('indicators.view')) return <SemPermissao />;
  const d = ind.data;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-graph-up me-2" aria-hidden="true" />
          Indicadores e KPIs
        </h1>
        {pode('dashboard.view') && (
          <Link className="btn btn-outline-secondary btn-sm" to="/manutencao/painel">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Dashboard
          </Link>
        )}
      </div>
      {ind.isPending && <CarregandoNoCartao />}
      {ind.isError && (
        <FalhaNoCartao
          mensagem={mensagemDe(ind.error, 'Não foi possível carregar os indicadores.')}
          tentar={() => void ind.refetch()}
        />
      )}
      {d && (
        <>
          <div className="row g-3 mb-4">
            <CartaoNumero
              coluna="col-6 col-md-4 col-xl-2"
              altura
              icone="bi-clock-history"
              cor="info"
              valor={d.mttrHoras !== null && d.mttrHoras > 0 ? `${umaCasa(d.mttrHoras)}h` : '—'}
              rotulo="MTTR"
            />
            <CartaoNumero
              coluna="col-6 col-md-4 col-xl-2"
              altura
              icone="bi-arrow-repeat"
              cor="primary"
              valor={d.mtbfDias !== null && d.mtbfDias > 0 ? `${floatComoPhp(d.mtbfDias)}d` : '—'}
              rotulo="MTBF"
            />
            <CartaoNumero
              coluna="col-6 col-md-4 col-xl-2"
              altura
              icone="bi-percent"
              cor="success"
              corDoValor="success"
              valor={`${floatComoPhp(d.disponibilidade)}%`}
              rotulo="Disponibilidade"
            />
            <CartaoNumero
              coluna="col-6 col-md-4 col-xl-2"
              altura
              icone="bi-clipboard-data"
              cor="secondary"
              valor={d.totalOs}
              rotulo="Total OS"
            />
            <CartaoNumero
              coluna="col-6 col-md-4 col-xl-2"
              altura
              icone="bi-exclamation-triangle"
              cor="danger"
              corDoValor={d.planosAtrasados > 0 ? 'danger' : 'success'}
              valor={d.planosAtrasados}
              rotulo="Manut. Atrasadas"
            />
            <CartaoNumero
              coluna="col-6 col-md-4 col-xl-2"
              altura
              icone="bi-box-seam"
              cor="warning"
              corDoValor={d.estoqueBaixo > 0 ? 'warning' : 'success'}
              valor={d.estoqueBaixo}
              rotulo="Estoque Baixo"
            />
          </div>

          <div className="card border-0 shadow-sm mb-3">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-bar-chart me-1" aria-hidden="true" /> OS por Status
            </div>
            <div className="card-body p-0">
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0 tabela-empilhada">
                  <caption className="visually-hidden">OS por status</caption>
                  <thead>
                    <tr>
                      <th scope="col">Status</th>
                      <th scope="col">Qtd</th>
                      <th scope="col">%</th>
                      <th scope="col" className="man-col-barra">
                        Barra
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.osPorStatus.map((s) => {
                      const pct = porcento(s.total, d.totalOs);
                      return (
                        <tr key={s.chave}>
                          <td data-rotulo="Status">
                            <span className={`badge badge-${s.chave}`}>{s.rotulo}</span>
                          </td>
                          <td data-rotulo="Qtd">
                            <strong>{s.total}</strong>
                          </td>
                          <td data-rotulo="%">{pct}%</td>
                          <td data-rotulo="Barra">
                            <Barra
                              pct={Number(pct)}
                              cor={COR_DO_STATUS[s.chave] ?? 'secondary'}
                              rotuloAcessivel={`${s.rotulo}: ${pct}%`}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="row g-3 mb-3">
            <div className="col-lg-6">
              <div className="card border-0 shadow-sm h-100">
                <div className="card-header bg-white fw-semibold">
                  <i className="bi bi-tags me-1" aria-hidden="true" /> OS por Tipo
                </div>
                <div className="card-body p-0">
                  <div className="table-responsive">
                    <table className="table table-sm table-hover mb-0 tabela-empilhada">
                      <caption className="visually-hidden">OS por tipo</caption>
                      <thead>
                        <tr>
                          <th scope="col">Tipo</th>
                          <th scope="col">Qtd</th>
                          <th scope="col">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.osPorTipo.map((t) => (
                          <tr key={t.chave}>
                            <td data-rotulo="Tipo">{t.rotulo}</td>
                            <td data-rotulo="Qtd">
                              <strong>{t.total}</strong>
                            </td>
                            <td data-rotulo="%">{porcento(t.total, d.totalOs)}%</td>
                          </tr>
                        ))}
                        {d.osPorTipo.length === 0 && (
                          <tr>
                            <td colSpan={3} className="text-center text-muted">
                              Sem dados.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
            <div className="col-lg-6">
              <div className="card border-0 shadow-sm h-100">
                <div className="card-header bg-white fw-semibold">
                  <i className="bi bi-shield-exclamation me-1" aria-hidden="true" /> Equipamentos por
                  Criticidade
                </div>
                <div className="card-body p-0">
                  <div className="table-responsive">
                    <table className="table table-sm table-hover mb-0 tabela-empilhada">
                      <caption className="visually-hidden">Equipamentos por criticidade</caption>
                      <thead>
                        <tr>
                          <th scope="col">Criticidade</th>
                          <th scope="col">Qtd</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.equipamentosPorCriticidade.map((c) => (
                          <tr key={c.chave}>
                            <td data-rotulo="Criticidade">
                              <span className={`badge badge-${c.chave}`}>{c.rotulo}</span>
                            </td>
                            <td data-rotulo="Qtd">
                              <strong>{c.total}</strong>
                            </td>
                          </tr>
                        ))}
                        {d.equipamentosPorCriticidade.length === 0 && (
                          <tr>
                            <td colSpan={2} className="text-center text-muted">
                              Sem dados.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="card border-0 shadow-sm mb-3">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-calendar3 me-1" aria-hidden="true" /> OS por Mês (Últimos 6 Meses)
            </div>
            <div className="card-body p-0">
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0 tabela-empilhada">
                  <caption className="visually-hidden">OS por mês nos últimos 6 meses</caption>
                  <thead>
                    <tr>
                      <th scope="col">Mês</th>
                      <th scope="col">Qtd</th>
                      <th scope="col" className="man-col-barra-larga">
                        Barra
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const maior = Math.max(1, ...d.osPorMes.map((m) => m.total));
                      return d.osPorMes.map((m) => {
                        const pct = R.arredondarComoPhp((m.total * 100) / maior, 0);
                        return (
                          <tr key={m.chave}>
                            <td data-rotulo="Mês">{m.rotulo}</td>
                            <td data-rotulo="Qtd">
                              <strong>{m.total}</strong>
                            </td>
                            <td data-rotulo="Barra">
                              <Barra
                                pct={pct}
                                texto={m.total}
                                rotuloAcessivel={`${m.rotulo}: ${m.total} OS`}
                              />
                            </td>
                          </tr>
                        );
                      });
                    })()}
                    {d.osPorMes.length === 0 && (
                      <tr>
                        <td colSpan={3} className="text-center text-muted">
                          Sem dados.
                        </td>
                      </tr>
                    )}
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
