/**
 * Relatório ANVISA — M/pages/anvisa_report.php (MA261–MA262): os cartões e
 * as três seções (calibrações vencidas pela maior data de calibração de cada
 * equipamento, manutenções preventivas atrasadas e equipamentos ativos sem
 * plano preventivo), os botões "CSV Calibrações" e "Imprimir" (só a quem
 * pode exportar e ver calibrações, XM114) e o "Criar plano", que abre o
 * "Novo Plano" com o equipamento escolhido (DM111; o PHP ignorava, PDM115).
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { api } from '../../api';
import { useTituloDaTela } from '../../titulo';
import { CarregandoNoCartao, FalhaNoCartao, formatarData, SemPermissao, useManutencao } from './comum';
import {
  AvisoDeListaCortada,
  BotoesDeExportar,
  CartaoNumero,
  CHAVE_GESTAO,
  mensagemDe,
  rotulo,
} from './gestao';

const R = Manutencao;

function Identificacao({ e }: { e: { identificacao: string | null; codigo: string | null } }) {
  return (
    <>
      <span className="font-monospace text-nowrap">{e.identificacao || '—'}</span>
      {e.codigo && (
        <>
          <br />
          <small className="text-muted">{e.codigo}</small>
        </>
      )}
    </>
  );
}

export function Anvisa() {
  const { pode } = useManutencao();
  useTituloDaTela('Relatório ANVISA');
  const rel = useQuery({
    queryKey: CHAVE_GESTAO.anvisa,
    queryFn: () => api.get('/manutencao/anvisa', R.AnvisaResposta),
    enabled: pode('anvisa.view'),
  });
  if (!pode('anvisa.view')) return <SemPermissao />;
  const d = rel.data;
  const verHistorico = pode('equipment.view');
  const linkDoEquipamento = (id: number, nome: string) =>
    verHistorico ? <Link to={`/manutencao/equipamentos/${id}`}>{nome}</Link> : nome;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-shield-check me-2" aria-hidden="true" />
          Relatório ANVISA
        </h1>
        {pode('export.view') && pode('calibration.view') && (
          <div className="d-flex flex-wrap gap-2">
            <BotoesDeExportar
              caminho="/manutencao/calibracoes"
              consultaImpressao="status=overdue"
              nomeCsv="calibracoes.csv"
              rotuloCsv="CSV Calibrações"
            />
          </div>
        )}
      </div>
      {rel.isPending && <CarregandoNoCartao />}
      {rel.isError && (
        <FalhaNoCartao
          mensagem={mensagemDe(rel.error, 'Não foi possível carregar o relatório.')}
          tentar={() => void rel.refetch()}
        />
      )}
      {d && (
        <>
          <div className="row g-3 mb-4">
            <CartaoNumero
              icone="bi-rulers"
              cor="danger"
              corDoValor="danger"
              valor={d.totais.calibracoesVencidas}
              rotulo="Calibrações Vencidas"
            />
            <CartaoNumero
              icone="bi-exclamation-triangle"
              cor="warning"
              corDoValor="warning"
              valor={d.totais.manutencoesAtrasadas}
              rotulo="Manutenções Atrasadas"
            />
            <CartaoNumero
              icone="bi-clipboard-x"
              cor="info"
              corDoValor="info"
              valor={d.totais.semPlano}
              rotulo="Sem Plano Preventivo"
            />
          </div>

          <h2 className="alert alert-danger fw-semibold mb-2 fs-6">
            <i className="bi bi-rulers me-1" aria-hidden="true" /> Calibrações Vencidas (
            {d.totais.calibracoesVencidas})
          </h2>
          <div className="card border-0 shadow-sm mb-4">
            <div className="card-body p-0">
              <AvisoDeListaCortada
                mostradas={d.calibracoesVencidas.length}
                total={d.totais.calibracoesVencidas}
                cortada={d.calibracoesVencidas.length < d.totais.calibracoesVencidas}
                coisas="calibrações vencidas"
              />
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0 tabela-empilhada">
                  <caption className="visually-hidden">Calibrações vencidas</caption>
                  <thead>
                    <tr>
                      <th scope="col">Identificação</th>
                      <th scope="col">Equipamento</th>
                      <th scope="col">N/S</th>
                      <th scope="col">Setor</th>
                      <th scope="col">Última Calibração</th>
                      <th scope="col">Vencimento</th>
                      <th scope="col">Dias Atraso</th>
                      <th scope="col">Órgão</th>
                      <th scope="col">Resultado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.calibracoesVencidas.length === 0 && (
                      <tr>
                        <td colSpan={9} className="text-center text-muted py-4">
                          <i className="bi bi-check-circle text-success me-1" aria-hidden="true" /> Nenhuma
                          calibração vencida.
                        </td>
                      </tr>
                    )}
                    {d.calibracoesVencidas.map((c) => (
                      <tr key={c.id}>
                        <td data-rotulo="Identificação">
                          <Identificacao e={c} />
                        </td>
                        <td data-rotulo="Equipamento" className="man-quebra">
                          {linkDoEquipamento(c.id, c.nome)}
                        </td>
                        <td data-rotulo="N/S" className="text-muted">
                          {c.serie ?? '—'}
                        </td>
                        <td data-rotulo="Setor">{c.setor ?? '—'}</td>
                        <td data-rotulo="Última Calibração">{formatarData(c.ultimaCalibracao)}</td>
                        <td data-rotulo="Vencimento">
                          <span className="text-danger fw-semibold">{formatarData(c.vencimento)}</span>
                        </td>
                        <td data-rotulo="Dias Atraso">
                          <span className="badge bg-danger">{c.diasAtraso}d</span>
                        </td>
                        <td data-rotulo="Órgão" className="man-quebra">
                          {c.orgao ?? '—'}
                        </td>
                        <td data-rotulo="Resultado">{rotulo(R.ROTULOS_RESULTADO_CALIBRACAO, c.resultado)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <h2 className="alert alert-warning fw-semibold mb-2 fs-6">
            <i className="bi bi-tools me-1" aria-hidden="true" /> Manutenções Preventivas Atrasadas (
            {d.totais.manutencoesAtrasadas})
          </h2>
          <div className="card border-0 shadow-sm mb-4">
            <div className="card-body p-0">
              <AvisoDeListaCortada
                mostradas={d.manutencoesAtrasadas.length}
                total={d.totais.manutencoesAtrasadas}
                cortada={d.manutencoesAtrasadas.length < d.totais.manutencoesAtrasadas}
                coisas="manutenções atrasadas"
              />
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0 tabela-empilhada">
                  <caption className="visually-hidden">Manutenções preventivas atrasadas</caption>
                  <thead>
                    <tr>
                      <th scope="col">Plano</th>
                      <th scope="col">Equipamento</th>
                      <th scope="col">Setor</th>
                      <th scope="col">Frequência</th>
                      <th scope="col">Data Prevista</th>
                      <th scope="col">Dias Atraso</th>
                      <th scope="col">Última Execução</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.manutencoesAtrasadas.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-center text-muted py-4">
                          <i className="bi bi-check-circle text-success me-1" aria-hidden="true" /> Nenhuma
                          manutenção atrasada.
                        </td>
                      </tr>
                    )}
                    {d.manutencoesAtrasadas.map((m) => (
                      <tr key={m.planoId}>
                        <td data-rotulo="Plano" className="man-quebra">
                          <strong>{m.plano}</strong>
                        </td>
                        <td data-rotulo="Equipamento" className="man-quebra">
                          {m.equipamento ?? '—'}
                        </td>
                        <td data-rotulo="Setor">{m.setor ?? '—'}</td>
                        <td data-rotulo="Frequência">{rotulo(R.ROTULOS_FREQUENCIA, m.frequencia)}</td>
                        <td data-rotulo="Data Prevista">
                          <span className="text-warning fw-semibold">{formatarData(m.dataPrevista)}</span>
                        </td>
                        <td data-rotulo="Dias Atraso">
                          <span className="badge bg-warning text-dark">{m.diasAtraso}d</span>
                        </td>
                        <td data-rotulo="Última Execução" className="text-muted">
                          {m.ultimaExecucao ? formatarData(m.ultimaExecucao, true) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <h2 className="alert alert-info fw-semibold mb-2 fs-6">
            <i className="bi bi-clipboard-x me-1" aria-hidden="true" /> Equipamentos sem Plano Preventivo (
            {d.totais.semPlano})
          </h2>
          <div className="card border-0 shadow-sm mb-4">
            <div className="card-body p-0">
              <AvisoDeListaCortada
                mostradas={d.semPlano.length}
                total={d.totais.semPlano}
                cortada={d.semPlano.length < d.totais.semPlano}
                coisas="equipamentos sem plano"
              />
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0 tabela-empilhada">
                  <caption className="visually-hidden">Equipamentos sem plano preventivo</caption>
                  <thead>
                    <tr>
                      <th scope="col">Identificação</th>
                      <th scope="col">Equipamento</th>
                      <th scope="col">N/S</th>
                      <th scope="col">Setor</th>
                      <th scope="col">Criticidade</th>
                      <th scope="col" className="text-end">
                        Ação
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.semPlano.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-center text-muted py-4">
                          <i className="bi bi-check-circle text-success me-1" aria-hidden="true" /> Todos os
                          equipamentos possuem plano preventivo.
                        </td>
                      </tr>
                    )}
                    {d.semPlano.map((e) => (
                      <tr key={e.id}>
                        <td data-rotulo="Identificação">
                          <Identificacao e={e} />
                        </td>
                        <td data-rotulo="Equipamento" className="man-quebra">
                          {linkDoEquipamento(e.id, e.nome)}
                        </td>
                        <td data-rotulo="N/S" className="text-muted">
                          {e.serie ?? '—'}
                        </td>
                        <td data-rotulo="Setor">{e.setor ?? '—'}</td>
                        <td data-rotulo="Criticidade">
                          <span className={`badge badge-${e.criticidade}`}>
                            {rotulo(R.ROTULOS_CRITICIDADE, e.criticidade)}
                          </span>
                        </td>
                        <td className="text-end acoes">
                          {pode('maintenance.create') && (
                            <Link
                              className="btn btn-outline-primary btn-sm"
                              to={`/manutencao/preventivas?novo=1&equipamento=${e.id}`}
                              aria-label={`Criar plano para ${e.nome}`}
                            >
                              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Criar plano
                            </Link>
                          )}
                        </td>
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
