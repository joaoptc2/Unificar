/**
 * Limpeza hospitalar — M/pages/cleaning.php (MA246–MA252, MA264):
 *
 * - "Execuções de limpeza": os cartões dos últimos 30 dias, os filtros no
 *   endereço (De e Até padrão hoje − 30 e hoje; o campo esvaziado não
 *   filtra, como o PHP), as 200 mais recentes com o aviso quando há mais
 *   (DM110), a foto e a assinatura abertas só com login e sob demanda
 *   (XM118, DM105), o detalhe da execução (DM109) e CSV/Imprimir (XM114);
 * - "Checklists de Limpeza": lista, "Novo checklist", "Editar: <título>"
 *   (o setor inativo continua marcado "(inativo)", U7) e excluir;
 * - "Registrar execução de limpeza": escolher o checklist e marcar os itens,
 *   com foto e assinatura desenhada. O rascunho não fica guardado no
 *   navegador (MA272).
 */
import { useRef, useState, type FormEvent } from 'react';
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
  classeDaPorcentagem,
  ErroNaJanela,
  G,
  LG,
  mensagemDe,
  QuadroDeAssinatura,
  rotulo,
  useAlteracoesDoFormulario,
  type QuadroDeAssinaturaApi,
} from './gestao';

const R = Manutencao;

/** AAAA-MM-DD de hoje, ou de hoje menos `dias`, em São Paulo. */
function diaEmSaoPaulo(dias = 0): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
    new Date(Date.now() - dias * 86_400_000),
  );
}

/** O `de`/`ate` presente no endereço: "todas" (do tradutor) vale como em branco. */
function dataDoEndereco(v: string | null): string {
  return v === null || v === 'todas' ? '' : v;
}

// ---------------------------------------------------------------------------
// Execuções (MA251)

export function Limpeza() {
  const { pode } = useManutencao();
  useTituloDaTela('Limpeza Hospitalar');
  const [params, setParams] = useSearchParams();
  const setor = params.get('setor') ?? '0';
  const tipo = params.get('tipo') ?? '';
  // Sem o parâmetro, o padrão do PHP; com ele vazio ou "todas" (o marcador que o
  // tradutor põe no lugar do from/to vazio ou inválido, fid1-01), sem filtro (D10/D11).
  const de = params.has('de') ? dataDoEndereco(params.get('de')) : diaEmSaoPaulo(30);
  const ate = params.has('ate') ? dataDoEndereco(params.get('ate')) : diaEmSaoPaulo();
  const consulta = new URLSearchParams();
  if (setor !== '0' && setor !== '') consulta.set('setor', setor);
  if (tipo) consulta.set('tipo', tipo);
  if (de) consulta.set('de', de);
  if (ate) consulta.set('ate', ate);
  const q = consulta.toString();
  const [detalhe, setDetalhe] = useState<Manutencao.LinhaExecucaoLimpeza | null>(null);
  const [assinatura, setAssinatura] = useState<Manutencao.LinhaExecucaoLimpeza | null>(null);

  const lista = useQuery({
    queryKey: [...CHAVE_GESTAO.limpeza, 'execucoes', q],
    queryFn: () => api.get(`/manutencao/limpeza/execucoes?${q}`, R.ListaExecucoesLimpezaResposta),
    enabled: pode('cleaning.view'),
  });
  if (!pode('cleaning.view')) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const novo = new URLSearchParams();
    const s = campoDe(d, 'setor', '0');
    const t = campoDe(d, 'tipo');
    if (s !== '0') novo.set('setor', s);
    if (t) novo.set('tipo', t);
    novo.set('de', campoDe(d, 'de'));
    novo.set('ate', campoDe(d, 'ate'));
    setParams(novo);
  }

  const k = lista.data?.cartoes;
  const itens = lista.data?.itens ?? [];
  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-droplet-half me-2" aria-hidden="true" />
          Execuções de limpeza
        </h1>
        <div className="d-flex flex-wrap gap-2">
          {pode('export.view') && <BotoesDeExportar caminho="/manutencao/limpeza" nomeCsv="limpeza.csv" />}
          <Link className="btn btn-outline-secondary btn-sm" to="/manutencao/limpeza/checklists">
            <i className="bi bi-card-checklist me-1" aria-hidden="true" /> Checklists
          </Link>
          {pode('cleaning.create') && (
            <Link className="btn btn-primary btn-sm" to="/manutencao/limpeza/registrar">
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Registrar
            </Link>
          )}
        </div>
      </div>

      <div className="row g-3 mb-4">
        <CartaoNumero
          icone="bi-clipboard-data"
          cor="primary"
          valor={k ? k.execucoes : '…'}
          rotulo="Execuções (30d)"
        />
        <CartaoNumero
          icone="bi-percent"
          cor="success"
          corDoValor="success"
          valor={k ? (k.conformidadeMedia !== null ? `${k.conformidadeMedia}%` : '—') : '…'}
          rotulo="Conformidade média"
        />
        <CartaoNumero
          icone="bi-check-all"
          cor="info"
          valor={k ? k.totalmenteConformes : '…'}
          rotulo="100% conformes"
        />
      </div>

      <div className="filter-panel">
        <form className="row g-2 align-items-end" onSubmit={filtrar} key={q}>
          <div className="col-md-3">
            <label className="form-label" htmlFor="limp-setor">
              Setor
            </label>
            <select id="limp-setor" className="form-select" name="setor" defaultValue={setor}>
              <option value="0">Todos</option>
              {lista.data?.setores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="limp-tipo">
              Tipo
            </label>
            <select id="limp-tipo" className="form-select" name="tipo" defaultValue={tipo}>
              <option value="">Todos</option>
              {Object.entries(R.ROTULOS_TIPO_LIMPEZA).map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="limp-de">
              De
            </label>
            <input
              id="limp-de"
              type="date"
              className="form-control"
              name="de"
              min={LIMITES_DE_DATA.min}
              max={LIMITES_DE_DATA.max}
              defaultValue={de}
            />
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="limp-ate">
              Até
            </label>
            <input
              id="limp-ate"
              type="date"
              className="form-control"
              name="ate"
              min={LIMITES_DE_DATA.min}
              max={LIMITES_DE_DATA.max}
              defaultValue={ate}
            />
          </div>
          <div className="col-md-3 d-flex gap-1">
            <button type="submit" className="btn btn-primary btn-sm" aria-label="Buscar" title="Buscar">
              <i className="bi bi-search" aria-hidden="true" />
            </button>
            <Link
              className="btn btn-outline-secondary btn-sm"
              to="/manutencao/limpeza"
              aria-label="Limpar filtros"
              title="Limpar filtros"
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
            </Link>
          </div>
        </form>
      </div>

      {lista.data?.cortada && (
        <div className="alert alert-info py-2 small" role="status">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          {G.listaCortada}
        </div>
      )}

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={mensagemDe(lista.error, 'Não foi possível carregar as execuções.')}
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Execuções de limpeza</caption>
                <thead>
                  <tr>
                    <th scope="col">Data/Hora</th>
                    <th scope="col">Setor</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Checklist</th>
                    <th scope="col">Responsável</th>
                    <th scope="col">Conformidade</th>
                    <th scope="col">Anexos</th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-4">
                        Nenhuma execução no período.
                      </td>
                    </tr>
                  )}
                  {itens.map((x) => (
                    <tr key={x.id}>
                      <td data-rotulo="Data/Hora" className="text-muted">
                        {formatarData(x.executadaEm, true)}
                      </td>
                      <td data-rotulo="Setor">{x.setor ?? '—'}</td>
                      <td data-rotulo="Tipo">{rotulo(R.ROTULOS_TIPO_LIMPEZA, x.tipo)}</td>
                      <td data-rotulo="Checklist" className="man-quebra">
                        {x.checklist ?? '—'}
                      </td>
                      <td data-rotulo="Responsável" className="man-quebra">
                        <strong>{x.responsavel}</strong>
                      </td>
                      <td data-rotulo="Conformidade">
                        <span className={`badge ${classeDaPorcentagem(x.conformidade)}`}>
                          {x.conformidade !== null ? `${x.conformidade}%` : '—'}
                        </span>
                      </td>
                      <td data-rotulo="Anexos" className="acoes-inline">
                        <div className="d-inline-flex gap-1">
                          <button
                            type="button"
                            className="btn btn-outline-secondary btn-action"
                            title="Detalhes"
                            aria-label={`Detalhes da execução de ${formatarData(x.executadaEm, true)}`}
                            onClick={() => setDetalhe(x)}
                          >
                            <i className="bi bi-eye" aria-hidden="true" />
                          </button>
                          {x.temFoto && (
                            <BotaoDoArquivo
                              caminho={`/manutencao/limpeza/execucoes/${x.id}/foto`}
                              titulo={`Foto da limpeza de ${formatarData(x.executadaEm, true)}`}
                              alt="Foto da execução de limpeza"
                              className="btn btn-outline-secondary btn-action"
                              title="Foto"
                              rotuloAcessivel={`Foto da execução de ${formatarData(x.executadaEm, true)}`}
                              nomeReserva="foto"
                            >
                              <i className="bi bi-image" aria-hidden="true" />
                            </BotaoDoArquivo>
                          )}
                          {x.temAssinatura && (
                            <button
                              type="button"
                              className="btn btn-outline-secondary btn-action"
                              title="Assinatura"
                              aria-label={`Assinatura da execução de ${formatarData(x.executadaEm, true)}`}
                              onClick={() => setAssinatura(x)}
                            >
                              <i className="bi bi-pen" aria-hidden="true" />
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

      <DetalheDaExecucao execucao={detalhe} fechar={() => setDetalhe(null)} />
      <AssinaturaDaExecucao execucao={assinatura} fechar={() => setAssinatura(null)} />
    </>
  );
}

/** Assinatura (MA271): o PNG lido só ao abrir a janela, com quem tem `cleaning.view`. */
function AssinaturaDaExecucao({
  execucao,
  fechar,
}: {
  execucao: Manutencao.LinhaExecucaoLimpeza | null;
  fechar: () => void;
}) {
  const a = useQuery({
    queryKey: [...CHAVE_GESTAO.limpeza, 'assinatura', execucao?.id],
    queryFn: () => api.get(`/manutencao/limpeza/execucoes/${execucao!.id}/assinatura`, R.AssinaturaPng),
    enabled: execucao !== null,
    staleTime: 0,
    gcTime: 0,
  });
  return (
    <Janela titulo={`Assinatura — ${execucao?.responsavel ?? ''}`} aberta={execucao !== null} fechar={fechar}>
      {() => (
        <>
          <div className="modal-body text-center">
            {a.isPending && <CarregandoNoCartao />}
            {a.isError && (
              <p className="text-danger mb-0" role="alert">
                {mensagemDe(a.error, 'Não foi possível abrir a assinatura.')}
              </p>
            )}
            {a.data && (
              <>
                <img
                  src={a.data.assinatura}
                  alt={`Assinatura de ${a.data.responsavel}`}
                  className="img-fluid rounded border man-assinatura"
                />
                <small className="text-muted d-block mt-2">
                  Registrada em {formatarData(a.data.em, true)}
                </small>
              </>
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

/** Detalhe da execução (DM109): os itens marcados pela cópia da execução; nas do PHP, pelo checklist de hoje. */
function DetalheDaExecucao({
  execucao,
  fechar,
}: {
  execucao: Manutencao.LinhaExecucaoLimpeza | null;
  fechar: () => void;
}) {
  const d = useQuery({
    queryKey: [...CHAVE_GESTAO.limpeza, 'detalhe', execucao?.id],
    queryFn: () => api.get(`/manutencao/limpeza/execucoes/${execucao!.id}`, R.DetalheExecucaoLimpeza),
    enabled: execucao !== null,
  });
  return (
    <Janela
      titulo={execucao ? `Execução de limpeza — ${formatarData(execucao.executadaEm, true)}` : ''}
      icone="bi-list-check"
      aberta={execucao !== null}
      fechar={fechar}
    >
      {() => (
        <>
          <div className="modal-body">
            {d.isPending && <CarregandoNoCartao />}
            {d.isError && (
              <FalhaNoCartao
                mensagem={mensagemDe(d.error, 'Não foi possível carregar a execução.')}
                tentar={() => void d.refetch()}
              />
            )}
            {d.data && (
              <>
                <dl className="row small mb-2">
                  <dt className="col-5">Checklist</dt>
                  <dd className="col-7 man-quebra">{d.data.execucao.checklist ?? '—'}</dd>
                  <dt className="col-5">Responsável</dt>
                  <dd className="col-7 man-quebra">{d.data.execucao.responsavel}</dd>
                  <dt className="col-5">Conformidade</dt>
                  <dd className="col-7">
                    {d.data.execucao.conformidade !== null ? `${d.data.execucao.conformidade}%` : '—'}
                  </dd>
                </dl>
                {d.data.itensDeHoje && d.data.itens.length > 0 && (
                  <p className="small text-muted mb-2">Itens conforme o checklist de hoje.</p>
                )}
                {d.data.itens.length === 0 ? (
                  <p className="text-muted mb-0">Sem itens registrados.</p>
                ) : (
                  <ul className="list-unstyled mb-2">
                    {d.data.itens.map((it, i) => (
                      <li key={i} className="py-1">
                        <i
                          className={`bi ${it.marcado ? 'bi-check-square text-success' : 'bi-square text-muted'} me-2`}
                          aria-hidden="true"
                        />
                        <span className="visually-hidden">{it.marcado ? 'Feito: ' : 'Não feito: '}</span>
                        {it.texto}
                      </li>
                    ))}
                  </ul>
                )}
                {d.data.execucao.observacao && (
                  <p className="mb-0 small man-quebra">
                    <strong>Observação:</strong> {d.data.execucao.observacao}
                  </p>
                )}
              </>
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

// ---------------------------------------------------------------------------
// Checklists (MA246–MA248, MA252)

export function ChecklistsLimpeza() {
  const { pode } = useManutencao();
  useTituloDaTela('Checklists de Limpeza');
  const cliente = useQueryClient();
  const [edicao, setEdicao] = useState<Manutencao.ChecklistLimpeza | 'novo' | null>(null);
  const [excluindo, setExcluindo] = useState<number | null>(null);
  const lista = useQuery({
    queryKey: [...CHAVE_GESTAO.limpeza, 'checklists'],
    queryFn: () => api.get('/manutencao/limpeza/checklists', R.ListaChecklistsResposta),
    enabled: pode('cleaning.view'),
  });
  if (!pode('cleaning.view')) return <SemPermissao />;

  async function excluir(c: Manutencao.ChecklistLimpeza) {
    if (excluindo !== null) return;
    if (!window.confirm('Excluir este checklist?')) return;
    setExcluindo(c.id);
    try {
      const r = await api.excluir(`/manutencao/limpeza/checklists/${c.id}`, R.MensagemResposta);
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao('erro', mensagemDe(falha, 'Não foi possível concluir a operação. Tente novamente.'));
    } finally {
      setExcluindo(null);
      await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.limpeza });
    }
  }

  const itens = lista.data?.itens ?? [];
  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-card-checklist me-2" aria-hidden="true" />
          Checklists de Limpeza
        </h1>
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn btn-outline-secondary btn-sm" to="/manutencao/limpeza">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Execuções
          </Link>
          {pode('cleaning.create') && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdicao('novo')}>
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo checklist
            </button>
          )}
        </div>
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={mensagemDe(lista.error, 'Não foi possível carregar os checklists.')}
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <AvisoDeListaCortada
              mostradas={itens.length}
              total={lista.data.total}
              cortada={lista.data.cortada}
              coisas="checklists"
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Checklists de limpeza</caption>
                <thead>
                  <tr>
                    <th scope="col">Título</th>
                    <th scope="col">Setor</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Frequência</th>
                    <th scope="col">Itens</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-4">
                        Nenhum checklist cadastrado.
                      </td>
                    </tr>
                  )}
                  {itens.map((c) => (
                    <tr key={c.id}>
                      <td data-rotulo="Título" className="man-quebra">
                        <strong>{c.titulo}</strong>
                      </td>
                      <td data-rotulo="Setor">{c.setor ?? 'Qualquer'}</td>
                      <td data-rotulo="Tipo">{rotulo(R.ROTULOS_TIPO_LIMPEZA, c.tipo)}</td>
                      <td data-rotulo="Frequência">{rotulo(R.ROTULOS_FREQUENCIA_LIMPEZA, c.frequencia)}</td>
                      <td data-rotulo="Itens">{c.itens.length}</td>
                      <td data-rotulo="Status">
                        <span className={`badge badge-${c.status}`}>{c.status}</span>
                      </td>
                      <td className="text-end acoes">
                        <div className="d-inline-flex gap-1">
                          {pode('cleaning.create') && (
                            <Link
                              className="btn btn-outline-success btn-action"
                              to={`/manutencao/limpeza/registrar?checklist=${c.id}`}
                              title="Executar"
                              aria-label={`Executar o checklist ${c.titulo}`}
                            >
                              <i className="bi bi-play-fill" aria-hidden="true" />
                            </Link>
                          )}
                          {pode('cleaning.edit') && (
                            <button
                              type="button"
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar o checklist ${c.titulo}`}
                              onClick={() => setEdicao(c)}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </button>
                          )}
                          {pode('cleaning.delete') && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir o checklist ${c.titulo}`}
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

      <Janela
        titulo={edicao === null ? '' : edicao === 'novo' ? 'Novo checklist' : `Editar: ${edicao.titulo}`}
        icone={edicao === 'novo' ? 'bi-plus-lg' : 'bi-pencil'}
        tamanho="lg"
        aberta={edicao !== null}
        fechar={() => setEdicao(null)}
      >
        {() =>
          edicao !== null &&
          lista.data && (
            <FormularioDoChecklist
              checklist={edicao === 'novo' ? null : edicao}
              setores={lista.data.setores}
              setoresInativos={lista.data.setoresInativos}
              fechar={() => setEdicao(null)}
              gravado={async () => {
                setEdicao(null);
                await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.limpeza });
              }}
            />
          )
        }
      </Janela>
    </>
  );
}

function FormularioDoChecklist({
  checklist,
  setores,
  setoresInativos,
  fechar,
  gravado,
}: {
  checklist: Manutencao.ChecklistLimpeza | null;
  setores: Manutencao.OpcaoSelect[];
  setoresInativos: Manutencao.OpcaoSelect[];
  fechar: () => void;
  gravado: () => Promise<void>;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const alteracoes = useAlteracoesDoFormulario();
  // U7/MA252: o setor atual inativo continua na lista, marcado e com "(inativo)".
  const inativoAtual =
    checklist?.setorId !== null && checklist?.setorId !== undefined
      ? setoresInativos.find((s) => s.id === checklist.setorId)
      : undefined;

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (salvando) return;
    const f = new FormData(e.currentTarget);
    const campo = (n: string) => campoDe(f, n);
    const corpo = {
      titulo: campo('titulo'),
      setorId: campo('setorId'),
      tipo: campo('tipo'),
      frequencia: campo('frequencia'),
      itens: campo('itens'),
      instrucoes: campo('instrucoes'),
    };
    setSalvando(true);
    setErro(null);
    try {
      const r = checklist
        ? await api.put(`/manutencao/limpeza/checklists/${checklist.id}`, R.GravacaoGestaoResposta, corpo)
        : await api.post('/manutencao/limpeza/checklists', R.GravacaoGestaoResposta, corpo);
      avisarManutencao(r.tipo, r.mensagem);
      alteracoes.limpar();
      await gravado();
    } catch (falha) {
      setErro(mensagemDe(falha, 'Não foi possível concluir a operação. Tente novamente.'));
      setVez((v) => v + 1);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={(e) => void enviar(e)} onChange={alteracoes.mexeu}>
      <div className="modal-body">
        <ErroNaJanela erro={erro} vez={vez} />
        <div className="row g-3">
          <div className="col-12">
            <label className="form-label required" htmlFor="chk-titulo">
              Título
            </label>
            <input
              id="chk-titulo"
              type="text"
              className="form-control"
              name="titulo"
              required
              maxLength={LG.colunas.tituloChecklist}
              placeholder={checklist ? undefined : 'Ex: Limpeza concorrente — UTI'}
              defaultValue={checklist?.titulo ?? ''}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="chk-setor">
              Setor
            </label>
            <select
              id="chk-setor"
              className="form-select"
              name="setorId"
              defaultValue={checklist?.setorId ? String(checklist.setorId) : '0'}
            >
              <option value="0">Qualquer</option>
              {inativoAtual && <option value={inativoAtual.id}>{inativoAtual.rotulo} (inativo)</option>}
              {setores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="chk-tipo">
              Tipo
            </label>
            <select
              id="chk-tipo"
              className="form-select"
              name="tipo"
              defaultValue={checklist?.tipo ?? 'concurrent'}
            >
              {Object.entries(R.ROTULOS_TIPO_LIMPEZA).map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="chk-frequencia">
              Frequência
            </label>
            <select
              id="chk-frequencia"
              className="form-select"
              name="frequencia"
              defaultValue={checklist?.frequencia ?? 'daily'}
            >
              {Object.entries(R.ROTULOS_FREQUENCIA_LIMPEZA).map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="col-12">
            <label className="form-label required" htmlFor="chk-itens">
              Itens do checklist
            </label>
            <textarea
              id="chk-itens"
              className="form-control"
              name="itens"
              rows={6}
              required
              placeholder={checklist ? undefined : 'Um item por linha'}
              defaultValue={checklist?.itens.join('\n') ?? ''}
            />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="chk-instrucoes">
              Instruções
            </label>
            <textarea
              id="chk-instrucoes"
              className="form-control"
              name="instrucoes"
              rows={2}
              defaultValue={checklist?.instrucoes ?? ''}
            />
          </div>
        </div>
      </div>
      <div className="modal-footer py-2">
        {salvando && (
          <span className="me-auto small text-muted" role="status">
            <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
            Salvando…
          </span>
        )}
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={fechar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary btn-sm" aria-disabled={salvando}>
          <i className="bi bi-check-lg me-1" aria-hidden="true" /> {checklist ? 'Salvar' : 'Criar'}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Registrar execução (MA249–MA250)

export function RegistrarLimpeza() {
  const { pode } = useManutencao();
  useTituloDaTela('Registrar execução de limpeza');
  const [params] = useSearchParams();
  const pedido = Number(params.get('checklist') ?? 0);
  const lista = useQuery({
    queryKey: [...CHAVE_GESTAO.limpeza, 'checklists'],
    queryFn: () => api.get('/manutencao/limpeza/checklists', R.ListaChecklistsResposta),
    enabled: pode('cleaning.create'),
  });
  if (!pode('cleaning.create')) return <SemPermissao />;

  const checklist = lista.data?.itens.find((c) => c.id === pedido) ?? null;
  const ativos = (lista.data?.itens ?? []).filter((c) => c.status === 'active');

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-clipboard-plus me-2" aria-hidden="true" />
          Registrar execução de limpeza
        </h1>
        <Link className="btn btn-outline-secondary btn-sm" to="/manutencao/limpeza">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </div>
      {lista.isPending && <CarregandoNoCartao />}
      {lista.isError && (
        <FalhaNoCartao
          mensagem={mensagemDe(lista.error, 'Não foi possível carregar os checklists.')}
          tentar={() => void lista.refetch()}
        />
      )}
      {lista.data &&
        (checklist ? (
          <FormularioDeExecucao key={checklist.id} checklist={checklist} setores={lista.data.setores} />
        ) : (
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <p className="mb-3">Selecione um checklist:</p>
              {ativos.length === 0 ? (
                <p className="text-muted">
                  Nenhum checklist cadastrado. <Link to="/manutencao/limpeza/checklists">Criar um agora</Link>
                  .
                </p>
              ) : (
                <div className="list-group">
                  {ativos.map((c) => (
                    <Link
                      key={c.id}
                      className="list-group-item list-group-item-action"
                      to={`/manutencao/limpeza/registrar?checklist=${c.id}`}
                    >
                      <i className="bi bi-card-checklist me-2" aria-hidden="true" />
                      {c.titulo}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
    </>
  );
}

function FormularioDeExecucao({
  checklist,
  setores,
}: {
  checklist: Manutencao.ChecklistLimpeza;
  setores: Manutencao.OpcaoSelect[];
}) {
  const { me } = useManutencao();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const assinatura = useRef<QuadroDeAssinaturaApi>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [controle, setControle] = useState<AbortController | null>(null);
  const alteracoes = useAlteracoesDoFormulario();
  const setorDoChecklist = setores.some((s) => s.id === checklist.setorId) ? String(checklist.setorId) : '0';

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    const f = new FormData(e.currentTarget);
    const marcados = checklist.itens.map((_, i) => i).filter((i) => f.get(`item-${i}`) === '1');
    const dados = new FormData();
    dados.set('checklistId', String(checklist.id));
    dados.set('setorId', campoDe(f, 'setorId', '0'));
    dados.set('tipo', checklist.tipo);
    dados.set('responsavel', campoDe(f, 'responsavel'));
    dados.set('marcados', JSON.stringify(marcados));
    const png = assinatura.current?.valor() ?? null;
    if (png) dados.set('assinatura', png);
    dados.set('observacao', campoDe(f, 'observacao'));
    const foto = f.get(R.CAMPO_FOTO_GESTAO);
    if (foto instanceof File && foto.size > 0) dados.set(R.CAMPO_FOTO_GESTAO, foto);
    const c = new AbortController();
    setControle(c);
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.formulario(
        'POST',
        '/manutencao/limpeza/execucoes',
        R.GravacaoGestaoResposta,
        dados,
        {
          sinal: c.signal,
        },
      );
      avisarManutencao(r.tipo, r.mensagem, '/manutencao/limpeza');
      for (const a of r.avisos) avisarManutencao('aviso', a, '/manutencao/limpeza');
      alteracoes.limpar();
      await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.limpeza });
      await navegar('/manutencao/limpeza');
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO) return;
      setErro(mensagemDe(falha, 'Não foi possível concluir a operação. Tente novamente.'));
      setVez((v) => v + 1);
    } finally {
      setControle(null);
      setEnviando(false);
    }
  }

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-header bg-white d-flex justify-content-between align-items-center">
        <span className="fw-semibold">{checklist.titulo}</span>
        <span className={`badge badge-${checklist.status}`}>
          {rotulo(R.ROTULOS_TIPO_LIMPEZA, checklist.tipo)}
        </span>
      </div>
      <div className="card-body">
        {checklist.instrucoes && (
          <div className="alert alert-info man-pre-linha">
            <i className="bi bi-info-circle me-1" aria-hidden="true" /> {checklist.instrucoes}
          </div>
        )}
        <ErroNaJanela erro={erro} vez={vez} />
        <form
          onSubmit={(e) => void enviar(e)}
          onChange={alteracoes.mexeu}
          encType="multipart/form-data"
          autoComplete="off"
        >
          <div className="row g-3 mb-3">
            <div className="col-md-6">
              <label className="form-label" htmlFor="exec-setor">
                Setor
              </label>
              <select id="exec-setor" className="form-select" name="setorId" defaultValue={setorDoChecklist}>
                <option value="0">— (usar setor do checklist)</option>
                {setores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.rotulo}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-6">
              <label className="form-label required" htmlFor="exec-responsavel">
                Responsável pela execução
              </label>
              <input
                id="exec-responsavel"
                type="text"
                className="form-control"
                name="responsavel"
                required
                maxLength={LG.colunas.responsavelLimpeza}
                defaultValue={me.usuario.nome}
              />
            </div>
          </div>
          <fieldset>
            <legend className="h6 fw-semibold mb-2">
              <i className="bi bi-list-check me-1" aria-hidden="true" /> Itens do checklist
            </legend>
            <div className="card bg-light border mb-3">
              <div className="card-body py-2">
                {checklist.itens.map((item, i) => (
                  <div key={i} className="form-check py-1">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      name={`item-${i}`}
                      value="1"
                      id={`chk${i}`}
                    />
                    <label className="form-check-label man-quebra" htmlFor={`chk${i}`}>
                      {item}
                    </label>
                  </div>
                ))}
              </div>
            </div>
          </fieldset>
          <div className="mb-3">
            <label className="form-label" htmlFor="exec-foto">
              Foto (opcional)
            </label>
            <input
              id="exec-foto"
              type="file"
              className="form-control"
              name={R.CAMPO_FOTO_GESTAO}
              accept=".jpg,.jpeg,.png,.webp"
            />
          </div>
          {/* Riscar a assinatura também é algo por salvar (web1-03). */}
          <div className="mb-3" onPointerDown={alteracoes.mexeu}>
            <label className="form-label d-block" htmlFor="sigPad">
              Assinatura do responsável
            </label>
            <QuadroDeAssinatura id="sigPad" ref={assinatura} />
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="exec-observacao">
              Observação
            </label>
            <textarea id="exec-observacao" className="form-control" name="observacao" rows={3} />
          </div>
          <div className="d-flex flex-wrap align-items-center gap-2">
            <button type="submit" className="btn btn-success" aria-disabled={enviando}>
              <i className="bi bi-check-circle me-1" aria-hidden="true" /> Registrar execução
            </button>
            {enviando && (
              <>
                <span className="small text-muted" role="status">
                  <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                  Enviando…
                </span>
                <button type="button" className="btn btn-link btn-sm" onClick={() => controle?.abort()}>
                  Cancelar envio
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
