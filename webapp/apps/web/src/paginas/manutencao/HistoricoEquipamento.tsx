/**
 * Histórico do equipamento — M/pages/equipment_history.php (MA48–MA53):
 * dados, o cartão "Identificação" (QR da URL antiga da etiqueta e Code 128,
 * gerados pelo mesmo gerador da API, byte a byte iguais ao PHP), os totais
 * (custo, tempo parado, MTBF, OS), a linha do tempo com os filtros e as
 * tabelas de OS, calibrações e planos.
 *
 * XM1/DM6: sem código, o PHP grava um ao abrir a tela; aqui a tela mostra
 * "Código de identificação não gerado." e o botão "Gerar código" (POST).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CHAVE,
  formatarData,
  M,
  ouTraco,
  reais,
  SeloAtivo,
  SeloCriticidade,
  SeloStatusEquipamento,
  SeloStatusOs,
  SemPermissao,
  umaCasa,
  urlDasEtiquetas,
  useManutencao,
} from './comum';

const R = Manutencao;

const GRUPOS: [Manutencao.GrupoEvento, string][] = [
  ['equipamento', 'Equipamento'],
  ['os', 'OS'],
  ['peca', 'Peças'],
  ['status', 'Status'],
  ['calibracao', 'Calibração'],
  ['preventiva', 'Preventiva'],
];

/** $fmtDuration (equipment_history.php:107-115). */
function duracao(segundos: number): string {
  const s = Math.trunc(segundos);
  if (s <= 0) return '0 h';
  const horas = Math.trunc(s / 3600);
  const d = Math.trunc(horas / 24);
  const h = horas % 24;
  const m = Math.trunc((s % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  return `${h} h ${String(m).padStart(2, '0')} min`;
}

export function HistoricoEquipamento() {
  const { pode } = useManutencao();
  const { id } = useParams();
  const cliente = useQueryClient();
  const [grupo, setGrupo] = useState<Manutencao.GrupoEvento | ''>('');
  const [gerando, setGerando] = useState(false);
  const historico = useQuery({
    queryKey: [...CHAVE.equipamentos, 'historico', id],
    queryFn: () => api.get(`/manutencao/equipamentos/${id}/historico`, R.HistoricoEquipamento),
    enabled: pode('equipment.view'),
  });
  const dados = historico.data;
  useTituloDaTela(dados?.equipamento.nome);

  const codigo = dados?.equipamento.codigo ?? '';
  const qr = useMemo(() => (dados?.urlEtiqueta ? R.svgQr(dados.urlEtiqueta, 160) : ''), [dados?.urlEtiqueta]);
  const barras = useMemo(() => (codigo ? R.svgCode128(codigo, 40, false) : ''), [codigo]);

  if (!pode('equipment.view')) return <SemPermissao />;
  if (historico.isPending) return <Carregando />;
  if (historico.isError) {
    const e = historico.error;
    if (e instanceof ErroDaApi && e.status === 404)
      return (
        <VoltarComAviso tipo="erro" texto={M.equipamentoNaoEncontrado} para="/manutencao/equipamentos" />
      );
    return <FalhaAoCarregar erro={e} />;
  }

  const { equipamento: eq, totais: t, eventos, os, calibracoes, planos, omitidos } = historico.data;
  const etiqueta = urlDasEtiquetas(PREFIXO_API, [eq.id]);

  async function gerarCodigo() {
    if (gerando) return;
    setGerando(true);
    try {
      await api.post(`/manutencao/equipamentos/${eq.id}/codigo`, R.CodigoGarantidoResposta);
    } catch (falha) {
      avisarManutencao('erro', falha instanceof ErroDaApi ? falha.message : M.codigoUnicoFalhou);
    } finally {
      setGerando(false);
      await cliente.invalidateQueries({ queryKey: CHAVE.equipamentos });
    }
  }

  const visiveis = grupo === '' ? eventos : eventos.filter((e) => e.grupo === grupo);

  return (
    <>
      <div className="page-header">
        <h1 className="man-quebra">
          <i className="bi bi-hdd-rack me-2" aria-hidden="true" />
          {eq.nome} <SeloStatusEquipamento valor={eq.status} classe="align-middle fs-6" />
        </h1>
        <div className="d-flex flex-wrap gap-2">
          <a href={etiqueta} className="btn btn-outline-primary btn-sm" target="_blank" rel="noopener">
            <i className="bi bi-printer me-1" aria-hidden="true" /> Etiqueta
          </a>
          {pode('equipment.edit') && (
            <Link to={`/manutencao/equipamentos/${eq.id}/editar`} className="btn btn-warning btn-sm">
              <i className="bi bi-pencil me-1" aria-hidden="true" /> Editar
            </Link>
          )}
          {pode('service_orders.create') && (
            <Link
              to={`/manutencao/os?nova=1&equipamento=${eq.id}`}
              className="btn btn-outline-secondary btn-sm"
            >
              <i className="bi bi-clipboard-plus me-1" aria-hidden="true" /> Nova OS
            </Link>
          )}
          <Link to="/manutencao/equipamentos" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
          </Link>
        </div>
      </div>

      <div className="row g-3 mb-3">
        <div className="col-lg-8">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-info-circle me-1" aria-hidden="true" /> Dados do equipamento
            </div>
            <div className="card-body">
              <dl className="row g-2 mb-0 man-dados">
                <Dado rotulo="Código de identificação">
                  <strong className="font-monospace fs-6">{R.formatarCodigo(codigo)}</strong>
                </Dado>
                <Dado rotulo="Código patrimonial">
                  <strong>{ouTraco(eq.codigoPatrimonial)}</strong>
                </Dado>
                <Dado rotulo="Nº Série">
                  <strong>{ouTraco(eq.numeroSerie)}</strong>
                </Dado>
                <Dado rotulo="Fabricante">
                  <strong>{ouTraco(eq.fabricante)}</strong>
                </Dado>
                <Dado rotulo="Modelo">
                  <strong>{ouTraco(eq.modelo)}</strong>
                </Dado>
                <Dado rotulo="Categoria">
                  <strong>{ouTraco(eq.categoria)}</strong>
                </Dado>
                <Dado rotulo="Setor">
                  <strong>{ouTraco(eq.setor)}</strong>
                </Dado>
                <Dado rotulo="Unidade">
                  <strong>{eq.unidade}</strong>
                </Dado>
                <Dado rotulo="Criticidade">
                  <SeloCriticidade valor={eq.criticidade} />
                </Dado>
                <Dado rotulo="Aquisição">
                  <strong>{formatarData(eq.dataAquisicao)}</strong>
                </Dado>
                <Dado rotulo="Instalação">
                  <strong>{formatarData(eq.dataInstalacao)}</strong>
                </Dado>
                <Dado rotulo="Vida útil (anos)">
                  <strong>{eq.vidaUtilAnos ?? '—'}</strong>
                </Dado>
                {eq.desativadoEm && (
                  <>
                    <Dado rotulo="Desativado em">
                      <strong>{formatarData(eq.desativadoEm, true)}</strong>
                    </Dado>
                    <Dado rotulo="Motivo da desativação" largo>
                      <strong className="man-quebra">{ouTraco(eq.motivoDesativacao)}</strong>
                    </Dado>
                  </>
                )}
              </dl>
              {eq.descricao && (
                <>
                  <hr />
                  <small className="text-muted d-block mb-1">Descrição</small>
                  <p className="mb-0 small man-texto-livre">{eq.descricao}</p>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="col-lg-4">
          <div className="card border-0 shadow-sm text-center h-100">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-qr-code me-1" aria-hidden="true" /> Identificação
            </div>
            <div className="card-body d-flex flex-column align-items-center justify-content-center">
              {codigo !== '' ? (
                <>
                  <div className="man-qr mb-2" dangerouslySetInnerHTML={{ __html: qr }} />
                  <div
                    className="man-barcode mb-1 man-barcode-historico"
                    dangerouslySetInnerHTML={{ __html: barras }}
                  />
                  <div className="font-monospace fw-bold fs-5">{R.formatarCodigo(codigo)}</div>
                  <p className="small text-muted mb-2">
                    Escaneie o QR ou leia o código de barras para abrir esta página.
                  </p>
                  <a
                    href={etiqueta}
                    className="btn btn-outline-primary btn-sm"
                    target="_blank"
                    rel="noopener"
                  >
                    <i className="bi bi-printer me-1" aria-hidden="true" /> Imprimir etiqueta
                  </a>
                </>
              ) : (
                <>
                  <p className="text-muted">{M.codigoNaoGerado}</p>
                  <button
                    type="button"
                    className="btn btn-outline-primary btn-sm"
                    disabled={gerando}
                    onClick={() => void gerarCodigo()}
                  >
                    <i className="bi bi-upc me-1" aria-hidden="true" /> Gerar código
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="row g-3 mb-3">
        <Total rotulo="Custo acumulado" valor={`R$ ${reais(t.custoAcumulado)}`}>
          OS: R$ {reais(t.custoOs)} · Peças: R$ {reais(t.custoPecas)} · Calibração: R${' '}
          {reais(t.custoCalibracao)}
        </Total>
        <Total rotulo="Tempo parado" valor={duracao(t.segundosParado)}>
          Disponibilidade: {t.disponibilidade !== null ? `${umaCasa(t.disponibilidade)}%` : '—'}
        </Total>
        <Total rotulo="MTBF (simples)" valor={t.mtbfDias !== null ? `${umaCasa(t.mtbfDias)} dias` : '—'}>
          {t.falhas} falha(s) corretiva(s) desde {formatarData(t.inicioPeriodo.slice(0, 10))}
        </Total>
        <Total rotulo="Ordens de serviço" valor={String(t.totalOs)}>
          {t.abertas} aberta(s) · {t.concluidas} concluída(s) · {t.calibracoes} calibração(ões)
        </Total>
      </div>

      <div className="card border-0 shadow-sm mb-3">
        <div className="card-header bg-white d-flex flex-wrap align-items-center gap-2">
          <h2 className="fw-semibold fs-6 mb-0">
            <i className="bi bi-clock-history me-1" aria-hidden="true" /> Linha do tempo (
            {eventos.length + omitidos.eventos})
          </h2>
          <div className="ms-auto d-flex flex-wrap gap-1" role="group" aria-label="Filtrar a linha do tempo">
            <button
              type="button"
              className={`btn btn-sm ${grupo === '' ? 'btn-primary' : 'btn-outline-secondary'}`}
              aria-pressed={grupo === ''}
              onClick={() => setGrupo('')}
            >
              Tudo
            </button>
            {GRUPOS.map(([g, rotulo]) => (
              <button
                key={g}
                type="button"
                className={`btn btn-sm ${grupo === g ? 'btn-primary' : 'btn-outline-secondary'}`}
                aria-pressed={grupo === g}
                onClick={() => setGrupo(g)}
              >
                {rotulo}
              </button>
            ))}
          </div>
        </div>
        <div className="card-body">
          {eventos.length === 0 ? (
            <p className="text-center text-muted py-3 mb-0">Nenhum evento registrado.</p>
          ) : (
            <ul className="man-timeline list-unstyled mb-0">
              {visiveis.map((ev, i) => (
                <li key={i} className="man-timeline-item">
                  <span className={`man-timeline-dot bg-${ev.cor}`} aria-hidden="true">
                    <i className={`bi ${ev.icone}`} />
                  </span>
                  <div className="man-timeline-body">
                    <div className="d-flex flex-wrap justify-content-between gap-2">
                      <strong className="man-quebra">
                        {ev.osId && pode('service_orders.view') ? (
                          <Link to={`/manutencao/os/${ev.osId}`} className="text-decoration-none">
                            {ev.titulo}
                          </Link>
                        ) : (
                          ev.titulo
                        )}
                        {ev.statusOs && (
                          <span className="ms-1">
                            <SeloStatusOs valor={ev.statusOs} />
                          </span>
                        )}
                      </strong>
                      <small className="text-muted text-nowrap">{formatarData(ev.em, true)}</small>
                    </div>
                    {ev.detalhe !== '' && <div className="small text-muted man-quebra">{ev.detalhe}</div>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Omitidos quantos={omitidos.eventos} mostrados={eventos.length} oQue="eventos" />
        </div>
      </div>

      <div className="card border-0 shadow-sm mb-3">
        <div className="card-header bg-white fw-semibold">
          <i className="bi bi-clipboard-check me-1" aria-hidden="true" /> Ordens de Serviço (
          {os.length + omitidos.os})
        </div>
        <div className="card-body p-0">
          {os.length === 0 ? (
            <p className="text-center text-muted py-4 mb-0">Nenhuma OS registrada para este equipamento.</p>
          ) : (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Ordens de serviço do equipamento</caption>
                <thead>
                  <tr>
                    <th scope="col">OS</th>
                    <th scope="col">Título</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Prioridade</th>
                    <th scope="col">Status</th>
                    <th scope="col">Técnico</th>
                    <th scope="col">Criada</th>
                    <th scope="col">Concluída</th>
                    <th scope="col" className="text-end">
                      Custo
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {os.map((o) => (
                    <tr key={o.id}>
                      <td data-rotulo="OS">
                        <strong>
                          {pode('service_orders.view') ? (
                            <Link to={`/manutencao/os/${o.id}`} className="text-decoration-none">
                              {o.numero}
                            </Link>
                          ) : (
                            o.numero
                          )}
                        </strong>
                      </td>
                      <td data-rotulo="Título" className="man-quebra">
                        {o.titulo}
                      </td>
                      <td data-rotulo="Tipo">{R.rotuloOuCru(R.ROTULOS_TIPO_OS, o.tipo)}</td>
                      <td data-rotulo="Prioridade">
                        <SeloCriticidade valor={o.prioridade} />
                      </td>
                      <td data-rotulo="Status">
                        <SeloStatusOs valor={o.status} />
                      </td>
                      <td data-rotulo="Técnico">{ouTraco(o.tecnico)}</td>
                      <td className="text-muted" data-rotulo="Criada">
                        {formatarData(o.criadaEm)}
                      </td>
                      <td className="text-muted" data-rotulo="Concluída">
                        {formatarData(o.concluidaEm)}
                      </td>
                      <td className="text-end" data-rotulo="Custo">
                        R$ {reais(o.custo)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Omitidos quantos={omitidos.os} mostrados={os.length} oQue="OS" />
        </div>
      </div>

      {calibracoes.length > 0 && (
        <div className="card border-0 shadow-sm mb-3">
          <div className="card-header bg-white fw-semibold">
            <i className="bi bi-rulers me-1" aria-hidden="true" /> Calibrações (
            {calibracoes.length + omitidos.calibracoes})
          </div>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Calibrações do equipamento</caption>
                <thead>
                  <tr>
                    <th scope="col">Data</th>
                    <th scope="col">Próxima</th>
                    <th scope="col">Resultado</th>
                    <th scope="col">Órgão</th>
                    <th scope="col">Responsável</th>
                    <th scope="col" className="text-end">
                      Custo
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {calibracoes.map((c, i) => (
                    <tr key={i}>
                      <td data-rotulo="Data">{formatarData(c.data)}</td>
                      <td data-rotulo="Próxima">{formatarData(c.proxima)}</td>
                      <td data-rotulo="Resultado">
                        <span
                          className={`badge badge-${c.resultado === 'conforme' ? 'ok' : c.resultado === 'nao_conforme' ? 'vencido' : 'proximo'}`}
                        >
                          {R.rotuloOuCru(R.ROTULOS_RESULTADO_CALIBRACAO, c.resultado)}
                        </span>
                      </td>
                      <td data-rotulo="Órgão">{ouTraco(c.orgao)}</td>
                      <td data-rotulo="Responsável">{ouTraco(c.responsavel)}</td>
                      <td className="text-end" data-rotulo="Custo">
                        R$ {reais(c.custo)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {planos.length > 0 && (
        <div className="card border-0 shadow-sm mb-3">
          <div className="card-header bg-white fw-semibold">
            <i className="bi bi-tools me-1" aria-hidden="true" /> Planos de manutenção preventiva
          </div>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Planos de manutenção preventiva</caption>
                <thead>
                  <tr>
                    <th scope="col">Plano</th>
                    <th scope="col">Frequência</th>
                    <th scope="col">Próxima</th>
                    <th scope="col">Última execução</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {planos.map((p) => (
                    <tr key={p.id}>
                      <td data-rotulo="Plano">
                        <strong>{p.titulo}</strong>
                      </td>
                      <td data-rotulo="Frequência">{R.rotuloOuCru(R.ROTULOS_FREQUENCIA, p.frequencia)}</td>
                      <td data-rotulo="Próxima">{formatarData(p.proxima)}</td>
                      <td data-rotulo="Última execução">{formatarData(p.ultimaExecucao, true)}</td>
                      <td data-rotulo="Status">
                        <SeloAtivo valor={p.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * O aviso do teto do histórico (carga2-01, XM30): a lista mostra os mais
 * recentes e diz quantos ficaram de fora; os totais acima contam tudo.
 */
function Omitidos({ quantos, mostrados, oQue }: { quantos: number; mostrados: number; oQue: string }) {
  if (quantos <= 0) return null;
  return (
    <p className="small text-muted mb-0 px-3 py-2 border-top">
      <i className="bi bi-info-circle me-1" aria-hidden="true" />
      Mostrando {oQue === 'OS' ? 'as' : 'os'} {mostrados.toLocaleString('pt-BR')} {oQue} mais recentes;{' '}
      {quantos.toLocaleString('pt-BR')} {oQue === 'OS' ? 'mais antigas' : 'mais antigos'} não aparecem aqui
      (os totais acima contam todos).
    </p>
  );
}

function Dado({ rotulo, children, largo = false }: { rotulo: string; children: ReactNode; largo?: boolean }) {
  return (
    <div className={largo ? 'col-sm-8' : 'col-sm-4'}>
      <dt className="small text-muted fw-normal">{rotulo}</dt>
      <dd className="mb-0">{children}</dd>
    </div>
  );
}

function Total({ rotulo, valor, children }: { rotulo: string; valor: string; children: ReactNode }) {
  return (
    <div className="col-6 col-md-3">
      <div className="card border-0 shadow-sm h-100">
        <div className="card-body py-3">
          <small className="text-muted d-block">{rotulo}</small>
          <div className="fs-5 fw-bold">{valor}</div>
          <small className="text-muted">{children}</small>
        </div>
      </div>
    </div>
  );
}
