/**
 * Calibração de Equipamentos — M/pages/calibration.php (MA226–MA234, RDC
 * ANVISA 02/2010): os cartões (da maior próxima data de cada equipamento),
 * os filtros de situação e equipamento no endereço, a lista com a situação
 * (calibStatus), "Nova calibração" e "Editar calibração — <nome>" com o
 * certificado (só com login, na raiz privada: DM105), o histórico por
 * equipamento buscado ao abrir (XM117), excluir, "Executar calibração" e os
 * botões CSV e "Imprimir/PDF" (só a quem pode exportar, XM114).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi } from '../../api';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CarregandoNoCartao,
  FalhaNoCartao,
  formatarData,
  LIMITES_DE_DATA,
  ouTraco,
  reais,
  SemPermissao,
  useManutencao,
} from './comum';
import {
  AvisoDeListaCortada,
  BotaoDoArquivo,
  BotoesDeExportar,
  CartaoNumero,
  campoDe,
  CHAVE_GESTAO,
  ErroNaJanela,
  G,
  LG,
  mensagemDe,
  rotulo,
  SeloSituacao,
  useAlteracoesDoFormulario,
} from './gestao';

const R = Manutencao;

/** O selo do resultado no histórico (calibration.php:437): conforme ok, não conforme vencido, ressalvas próximo. */
function classeDoResultado(resultado: string): string {
  return resultado === 'conforme' ? 'ok' : resultado === 'nao_conforme' ? 'vencido' : 'proximo';
}

const hojeEmSaoPaulo = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

export function Calibracao() {
  const { pode } = useManutencao();
  useTituloDaTela('Calibração');
  const cliente = useQueryClient();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'all';
  const equipamento = params.get('equipamento') ?? '0';
  const consulta = new URLSearchParams();
  if (status !== 'all') consulta.set('status', status);
  if (equipamento !== '0' && equipamento !== '') consulta.set('equipamento', equipamento);
  const q = consulta.toString();

  const [edicao, setEdicao] = useState<Manutencao.LinhaCalibracao | 'nova' | null>(null);
  const [historico, setHistorico] = useState<{ id: number; nome: string } | null>(null);
  const [excluindo, setExcluindo] = useState<number | null>(null);

  const lista = useQuery({
    queryKey: [...CHAVE_GESTAO.calibracoes, q],
    queryFn: () => api.get(`/manutencao/calibracoes${q ? `?${q}` : ''}`, R.ListaCalibracoesResposta),
    enabled: pode('calibration.view'),
  });
  const opcoes = useQuery({
    queryKey: [...CHAVE_GESTAO.calibracoes, 'opcoes'],
    queryFn: () => api.get('/manutencao/calibracoes/opcoes', R.OpcoesCalibracao),
    enabled: pode('calibration.view'),
  });

  if (!pode('calibration.view')) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const novo = new URLSearchParams();
    const st = campoDe(d, 'status', 'all');
    const eq = campoDe(d, 'equipamento', '0');
    if (st !== 'all') novo.set('status', st);
    if (eq !== '0') novo.set('equipamento', eq);
    setParams(novo);
  }

  async function excluir(c: Manutencao.LinhaCalibracao) {
    if (excluindo !== null) return;
    if (!window.confirm('Excluir este registro?')) return;
    setExcluindo(c.id);
    try {
      const r = await api.excluir(`/manutencao/calibracoes/${c.id}`, R.MensagemResposta);
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao('erro', mensagemDe(falha, G.calibracaoErro));
    } finally {
      setExcluindo(null);
      await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.calibracoes });
    }
  }

  const exporta = pode('export.view');
  const itens = lista.data?.itens ?? [];
  const k = lista.data?.cartoes;
  const consultaExportacao = status !== 'all' ? `status=${encodeURIComponent(status)}` : '';

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-rulers me-2" aria-hidden="true" />
          Calibração de Equipamentos
        </h1>
        <div className="d-flex flex-wrap gap-2">
          {exporta && (
            <BotoesDeExportar
              caminho="/manutencao/calibracoes"
              consulta={consultaExportacao}
              nomeCsv="calibracoes.csv"
              rotuloImprimir="Imprimir/PDF"
            />
          )}
          {pode('calibration.create') && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdicao('nova')}>
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Nova calibração
            </button>
          )}
        </div>
      </div>

      <div className="row g-3 mb-3">
        <CartaoNumero
          coluna="col-sm-4"
          icone="bi-exclamation-triangle"
          cor="danger"
          corDoValor="danger"
          valor={k ? k.vencidas : '…'}
          rotulo="Vencidas"
        />
        <CartaoNumero
          coluna="col-sm-4"
          icone="bi-clock-history"
          cor="warning"
          corDoValor="warning"
          valor={k ? k.vencemEm30Dias : '…'}
          rotulo="Vencem em 30 dias"
        />
        <CartaoNumero
          coluna="col-sm-4"
          icone="bi-check-circle"
          cor="success"
          corDoValor="success"
          valor={k ? k.equipamentosComHistorico : '…'}
          rotulo="Equipamentos com histórico"
        />
      </div>

      <div className="filter-panel">
        <form className="row g-2 align-items-end" onSubmit={filtrar} key={q}>
          <div className="col-md-3">
            <label className="form-label" htmlFor="calib-status">
              Situação
            </label>
            <select id="calib-status" name="status" className="form-select" defaultValue={status}>
              <option value="all">Todas</option>
              <option value="overdue">Vencidas</option>
              <option value="due_soon">A vencer (30 dias)</option>
              <option value="ok">Em dia</option>
            </select>
          </div>
          <div className="col-md-3">
            <label className="form-label" htmlFor="calib-equipamento">
              Equipamento
            </label>
            <select
              id="calib-equipamento"
              name="equipamento"
              className="form-select"
              defaultValue={equipamento}
            >
              <option value="0">Todos</option>
              {opcoes.data?.equipamentos.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-auto">
            <button type="submit" className="btn btn-primary btn-sm">
              <i className="bi bi-funnel me-1" aria-hidden="true" />
              Filtrar
            </button>
          </div>
          <div className="col-auto">
            <Link className="btn btn-outline-secondary btn-sm" to="/manutencao/calibracao">
              Limpar
            </Link>
          </div>
        </form>
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={mensagemDe(lista.error, 'Não foi possível carregar as calibrações.')}
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <AvisoDeListaCortada
              mostradas={itens.length}
              total={lista.data.total}
              cortada={lista.data.cortada}
              coisas="calibrações"
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Calibrações</caption>
                <thead>
                  <tr>
                    <th scope="col">Equipamento</th>
                    <th scope="col">Calibrado em</th>
                    <th scope="col">Próxima</th>
                    <th scope="col">Situação</th>
                    <th scope="col">Resultado</th>
                    <th scope="col">Órgão</th>
                    <th scope="col">Certificado</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={8} className="text-center text-muted py-4">
                        Nenhuma calibração cadastrada.
                      </td>
                    </tr>
                  )}
                  {itens.map((c) => (
                    <tr key={c.id}>
                      <td data-rotulo="Equipamento" className="man-quebra">
                        <strong>{c.equipamento}</strong>
                        {c.equipamentoCodigo && <div className="text-muted small">{c.equipamentoCodigo}</div>}
                      </td>
                      <td data-rotulo="Calibrado em">{formatarData(c.dataCalibracao)}</td>
                      <td data-rotulo="Próxima">{formatarData(c.proximaData)}</td>
                      <td data-rotulo="Situação">
                        <SeloSituacao situacao={c.situacao} />
                      </td>
                      <td data-rotulo="Resultado">{rotulo(R.ROTULOS_RESULTADO_CALIBRACAO, c.resultado)}</td>
                      <td data-rotulo="Órgão" className="man-quebra">
                        {c.orgao ?? '-'}
                      </td>
                      <td data-rotulo="Certificado">
                        {c.temCertificado ? (
                          <BotaoDoArquivo
                            caminho={`/manutencao/calibracoes/${c.id}/certificado`}
                            titulo={`Certificado — ${c.equipamento}`}
                            alt={`Certificado de calibração de ${c.equipamento}`}
                            className="btn btn-link btn-sm p-0 text-decoration-none"
                            rotuloAcessivel={`Ver o certificado da calibração de ${c.equipamento}`}
                            nomeReserva="certificado"
                          >
                            <i className="bi bi-file-earmark-pdf me-1" aria-hidden="true" />
                            Ver
                          </BotaoDoArquivo>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="text-end acoes">
                        <div className="d-inline-flex gap-1">
                          <button
                            type="button"
                            className="btn btn-outline-info btn-action"
                            title="Histórico"
                            aria-label={`Histórico de calibrações de ${c.equipamento}`}
                            onClick={() => setHistorico({ id: c.equipamentoId, nome: c.equipamento })}
                          >
                            <i className="bi bi-clock-history" aria-hidden="true" />
                          </button>
                          {pode('calibration.create') && (
                            <Link
                              to={`/manutencao/calibracao/executar?equipamento=${c.equipamentoId}`}
                              className="btn btn-outline-success btn-action"
                              title="Executar calibração"
                              aria-label={`Executar calibração de ${c.equipamento}`}
                            >
                              <i className="bi bi-check-circle" aria-hidden="true" />
                            </Link>
                          )}
                          {pode('calibration.edit') && (
                            <button
                              type="button"
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar a calibração de ${c.equipamento}`}
                              onClick={() => setEdicao(c)}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </button>
                          )}
                          {pode('calibration.delete') && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir a calibração de ${c.equipamento}`}
                              aria-disabled={excluindo === c.id}
                              onClick={() => void excluir(c)}
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <HistoricoDeCalibracoes equipamento={historico} fechar={() => setHistorico(null)} />

      <Janela
        titulo={
          edicao === null
            ? ''
            : edicao === 'nova'
              ? 'Nova Calibração'
              : `Editar calibração — ${edicao.equipamento}`
        }
        tamanho="lg"
        aberta={edicao !== null}
        fechar={() => setEdicao(null)}
      >
        {() =>
          edicao !== null &&
          (edicao === 'nova' ? (
            <FormularioDeCalibracao
              calibracao={null}
              equipamentos={opcoes.data?.equipamentos ?? []}
              fechar={() => setEdicao(null)}
              gravado={async () => {
                setEdicao(null);
                await cliente.invalidateQueries({ queryKey: ['manutencao'] });
              }}
            />
          ) : (
            <EdicaoDeCalibracao
              id={edicao.id}
              equipamentos={opcoes.data?.equipamentos ?? []}
              fechar={() => setEdicao(null)}
              gravado={async () => {
                setEdicao(null);
                await cliente.invalidateQueries({ queryKey: ['manutencao'] });
              }}
            />
          ))
        }
      </Janela>
    </>
  );
}

/**
 * seg1-02: as observações (até 64 KB) saíram da lista; a edição busca a
 * calibração aberta (GET /calibracoes/:id) e só então mostra o formulário,
 * para o "Salvar" não apagar o que estava gravado.
 */
function EdicaoDeCalibracao({
  id,
  equipamentos,
  fechar,
  gravado,
}: {
  id: number;
  equipamentos: Manutencao.OpcaoSelect[];
  fechar: () => void;
  gravado: (mensagem: string) => Promise<void>;
}) {
  const detalhe = useQuery({
    queryKey: [...CHAVE_GESTAO.calibracoes, 'detalhe', id],
    queryFn: () => api.get(`/manutencao/calibracoes/${id}`, R.DetalheCalibracaoResposta),
    // A janela aberta não troca o que a pessoa vê enquanto edita.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  if (detalhe.isPending) {
    return (
      <div className="modal-body">
        <CarregandoNoCartao />
      </div>
    );
  }
  if (detalhe.isError) {
    return (
      <div className="modal-body">
        <FalhaNoCartao
          mensagem={mensagemDe(detalhe.error, 'Não foi possível carregar a calibração.')}
          tentar={() => void detalhe.refetch()}
        />
      </div>
    );
  }
  return (
    <FormularioDeCalibracao
      calibracao={detalhe.data.calibracao}
      equipamentos={equipamentos}
      fechar={fechar}
      gravado={gravado}
    />
  );
}

/**
 * O formulário da calibração (MA229–MA231), em multipart: na janela "Nova
 * Calibração" / "Editar calibração — <nome>" e na tela "Executar calibração"
 * (equipamento fixo e a data de hoje, MA232). Fechar no meio do envio cancela.
 */
function FormularioDeCalibracao({
  calibracao,
  equipamentos,
  equipamentoFixo,
  fechar,
  gravado,
}: {
  calibracao: Manutencao.CalibracaoEmEdicao | null;
  equipamentos: Manutencao.OpcaoSelect[];
  equipamentoFixo?: { id: number; rotulo: string };
  fechar?: () => void;
  gravado: (mensagem: string) => Promise<void>;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [controle, setControle] = useState<AbortController | null>(null);
  const alteracoes = useAlteracoesDoFormulario();

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    const dados = new FormData(e.currentTarget);
    const arquivo = dados.get(R.CAMPO_CERTIFICADO);
    if (arquivo instanceof File && arquivo.size === 0) dados.delete(R.CAMPO_CERTIFICADO);
    const c = new AbortController();
    setControle(c);
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.formulario(
        'POST',
        calibracao ? `/manutencao/calibracoes/${calibracao.id}` : '/manutencao/calibracoes',
        R.GravacaoGestaoResposta,
        dados,
        { sinal: c.signal },
      );
      avisarManutencao(r.tipo, r.mensagem, equipamentoFixo ? '/manutencao/calibracao' : undefined);
      alteracoes.limpar();
      await gravado(r.mensagem);
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO) return;
      setErro(mensagemDe(falha, G.calibracaoErro));
      setVez((v) => v + 1);
    } finally {
      setControle(null);
      setEnviando(false);
    }
  }

  function cancelar() {
    controle?.abort();
    alteracoes.limpar();
    fechar?.();
  }

  const fixo = equipamentoFixo !== undefined;
  return (
    <form onSubmit={(e) => void enviar(e)} onChange={alteracoes.mexeu} encType="multipart/form-data">
      <div className={fixo ? '' : 'modal-body'}>
        <ErroNaJanela erro={erro} vez={vez} />
        <div className="row g-3">
          <div className="col-12">
            <label className={`form-label${fixo ? '' : ' required'}`} htmlFor="calib-form-equipamento">
              Equipamento
            </label>
            {fixo ? (
              <>
                <input
                  id="calib-form-equipamento"
                  type="text"
                  className="form-control"
                  value={equipamentoFixo.rotulo}
                  readOnly
                />
                <input type="hidden" name="equipamentoId" value={equipamentoFixo.id} />
              </>
            ) : (
              <select
                id="calib-form-equipamento"
                name="equipamentoId"
                className="form-select"
                required
                defaultValue={calibracao ? String(calibracao.equipamentoId) : ''}
              >
                {!calibracao && <option value="">Selecione...</option>}
                {equipamentos.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.rotulo}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="col-md-6">
            <label className="form-label required" htmlFor="calib-form-data">
              Data da calibração
            </label>
            <input
              id="calib-form-data"
              type="date"
              name="dataCalibracao"
              className="form-control"
              required
              min={LIMITES_DE_DATA.min}
              max={LIMITES_DE_DATA.max}
              defaultValue={calibracao?.dataCalibracao ?? (fixo ? hojeEmSaoPaulo() : '')}
            />
          </div>
          <div className="col-md-6">
            <label className="form-label required" htmlFor="calib-form-proxima">
              Próxima calibração
            </label>
            <input
              id="calib-form-proxima"
              type="date"
              name="proximaData"
              className="form-control"
              required
              min={LIMITES_DE_DATA.min}
              max={LIMITES_DE_DATA.max}
              defaultValue={calibracao?.proximaData ?? ''}
            />
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="calib-form-orgao">
              Órgão/Empresa
            </label>
            <input
              id="calib-form-orgao"
              type="text"
              name="orgao"
              className="form-control"
              maxLength={LG.colunas.orgaoCalibracao}
              defaultValue={calibracao?.orgao ?? ''}
            />
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="calib-form-responsavel">
              Responsável técnico
            </label>
            <input
              id="calib-form-responsavel"
              type="text"
              name="responsavel"
              className="form-control"
              maxLength={LG.colunas.responsavelCalibracao}
              defaultValue={calibracao?.responsavel ?? ''}
            />
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="calib-form-resultado">
              Resultado
            </label>
            <select
              id="calib-form-resultado"
              name="resultado"
              className="form-select"
              defaultValue={calibracao?.resultado ?? 'conforme'}
            >
              {Object.entries(R.ROTULOS_RESULTADO_CALIBRACAO).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="calib-form-custo">
              Custo (R$)
            </label>
            <input
              id="calib-form-custo"
              type="number"
              step="0.01"
              name="custo"
              className="form-control"
              defaultValue={calibracao ? calibracao.custo.toFixed(2) : '0.00'}
            />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="calib-form-certificado">
              {calibracao
                ? 'Substituir certificado (opcional)'
                : fixo
                  ? 'Certificado (PDF/JPG/PNG)'
                  : 'Certificado (PDF/JPG/PNG, máx 5MB)'}
            </label>
            <input
              id="calib-form-certificado"
              type="file"
              name={R.CAMPO_CERTIFICADO}
              className="form-control"
              accept=".pdf,.jpg,.jpeg,.png"
            />
            {calibracao?.temCertificado && (
              <div className="form-text">
                Atual:{' '}
                <BotaoDoArquivo
                  caminho={`/manutencao/calibracoes/${calibracao.id}/certificado`}
                  titulo={`Certificado — ${calibracao.equipamento}`}
                  alt={`Certificado de calibração de ${calibracao.equipamento}`}
                  className="btn btn-link btn-sm p-0 align-baseline"
                  rotuloAcessivel="ver certificado"
                  nomeReserva="certificado"
                >
                  ver certificado
                </BotaoDoArquivo>
              </div>
            )}
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="calib-form-observacoes">
              Observações
            </label>
            <textarea
              id="calib-form-observacoes"
              name="observacoes"
              className="form-control"
              rows={3}
              defaultValue={calibracao?.observacoes ?? ''}
            />
          </div>
        </div>
      </div>
      {fixo ? (
        <div className="d-flex align-items-center gap-2 mt-3">
          <button type="submit" className="btn btn-success" aria-disabled={enviando}>
            <i className="bi bi-check-circle me-1" aria-hidden="true" /> Registrar calibração
          </button>
          {enviando && (
            <span className="small text-muted" role="status">
              <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
              Enviando…
            </span>
          )}
        </div>
      ) : (
        <div className="modal-footer py-2">
          {enviando && (
            <span className="me-auto small text-muted" role="status">
              <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
              Enviando…
            </span>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={cancelar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary btn-sm" aria-disabled={enviando}>
            Salvar
          </button>
        </div>
      )}
    </form>
  );
}

/** Histórico do equipamento (MA233): as 20 calibrações mais recentes, buscadas ao abrir. */
function HistoricoDeCalibracoes({
  equipamento,
  fechar,
}: {
  equipamento: { id: number; nome: string } | null;
  fechar: () => void;
}) {
  const historico = useQuery({
    queryKey: [...CHAVE_GESTAO.calibracoes, 'historico', equipamento?.id],
    queryFn: () =>
      api.get(`/manutencao/calibracoes/equipamento/${equipamento!.id}`, R.HistoricoCalibracaoResposta),
    enabled: equipamento !== null,
  });
  return (
    <Janela
      titulo={`Histórico: ${equipamento?.nome ?? ''}`}
      icone="bi-clock-history"
      tamanho="lg"
      aberta={equipamento !== null}
      fechar={fechar}
    >
      {() => (
        <>
          <div className="modal-body p-0">
            {historico.isPending && <CarregandoNoCartao />}
            {historico.isError && (
              <FalhaNoCartao
                mensagem={mensagemDe(historico.error, 'Não foi possível carregar o histórico.')}
                tentar={() => void historico.refetch()}
              />
            )}
            {historico.data && (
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
                      <th scope="col">Custo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historico.data.itens.map((h, i) => (
                      <tr key={i}>
                        <td data-rotulo="Data">{formatarData(h.dataCalibracao)}</td>
                        <td data-rotulo="Próxima">{formatarData(h.proximaData)}</td>
                        <td data-rotulo="Resultado">
                          <span className={`badge badge-${classeDoResultado(h.resultado)}`}>
                            {rotulo(R.ROTULOS_RESULTADO_CALIBRACAO, h.resultado)}
                          </span>
                        </td>
                        <td data-rotulo="Órgão" className="man-quebra">
                          {ouTraco(h.orgao)}
                        </td>
                        <td data-rotulo="Responsável" className="man-quebra">
                          {ouTraco(h.responsavel)}
                        </td>
                        <td data-rotulo="Custo">R$ {reais(h.custo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="modal-footer py-2">
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={fechar}>
              Fechar
            </button>
          </div>
        </>
      )}
    </Janela>
  );
}

/**
 * "Executar calibração: <nome>" (MA232, `action=execute&equipment_id`): o
 * formulário com o equipamento fixo e a data de hoje. Equipamento que não é
 * da unidade → "Equipamento inválido." e volta à lista, como o PHP.
 */
export function ExecutarCalibracao() {
  const { pode } = useManutencao();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [params] = useSearchParams();
  const id = Number(params.get('equipamento') ?? 0);
  const valido = Number.isInteger(id) && id > 0;
  const eq = useQuery({
    queryKey: [...CHAVE_GESTAO.calibracoes, 'historico', id],
    queryFn: () => api.get(`/manutencao/calibracoes/equipamento/${id}`, R.HistoricoCalibracaoResposta),
    enabled: pode('calibration.create') && valido,
    retry: false,
  });
  const nome = eq.data?.equipamento.nome;
  useTituloDaTela(nome ? `Executar calibração: ${nome}` : 'Executar calibração');
  const invalido = !valido || (eq.isError && eq.error instanceof ErroDaApi && eq.error.status === 404);
  const podeCriar = pode('calibration.create');
  useEffect(() => {
    if (!podeCriar || !invalido) return;
    avisarManutencao('erro', G.equipamentoInvalido, '/manutencao/calibracao');
    void navegar('/manutencao/calibracao', { replace: true });
  }, [podeCriar, invalido, navegar]);
  if (!podeCriar) return <SemPermissao />;
  if (invalido) return null;

  const e = eq.data?.equipamento;
  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-check-circle me-2" aria-hidden="true" />
          Executar calibração{e ? `: ${e.nome}` : ''}
        </h1>
        <Link to="/manutencao/calibracao" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </div>
      <div className="card border-0 shadow-sm">
        <div className="card-body">
          {eq.isPending && <CarregandoNoCartao />}
          {eq.isError && !invalido && (
            <FalhaNoCartao
              mensagem={mensagemDe(eq.error, 'Não foi possível carregar o equipamento.')}
              tentar={() => void eq.refetch()}
            />
          )}
          {e && (
            <FormularioDeCalibracao
              calibracao={null}
              equipamentos={[]}
              equipamentoFixo={{ id: e.id, rotulo: e.codigo ? `${e.nome} (${e.codigo})` : e.nome }}
              gravado={async () => {
                await cliente.invalidateQueries({ queryKey: ['manutencao'] });
                await navegar('/manutencao/calibracao');
              }}
            />
          )}
        </div>
      </div>
    </>
  );
}
