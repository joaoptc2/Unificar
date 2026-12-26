/**
 * Brindes — C/RewardController.php, V/rewards/index.php e form.php
 * (docs/porte-rh-parte-d.md RHD29-RHD37): os resgates com o filtro de status
 * e a resposta na linha (aprovar, entregar, rejeitar, cancelar), o catálogo
 * completo e o formulário do brinde com a imagem.
 *
 * - Quem tem rewards.view sem responder, cadastrar nem editar vai à aba
 *   Brindes da Minha Área, como o PHP (a rota da gestão responde 403 a essa
 *   pessoa); sem my.view, "sem permissão" — nunca um laço.
 * - A imagem vem pela rota autenticada e aparece como data: (DR311).
 * - O resgate já respondido por outra aba dá a recusa do servidor (409,
 *   XR303) no aviso do topo e a lista se atualiza.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api } from '../../../api';
import { Carregando, FalhaAoCarregar } from '../../../componentes/Estados';
import { useTituloDaTela } from '../../../titulo';
import {
  avisarRh,
  CarregandoNoCartao,
  dataHoraBr,
  ErrosDoFormulario,
  FalhaNoCartao,
  SemPermissao,
  textoDoErro,
  useRh,
} from '../comum';
import { arquivoGrande, BarraDeEnvio, CabecalhoRh, envioCancelado, useEnvioRh } from '../comumParteB';
import { caminhoDaImagem, CHAVE_D, D, useImagemDaApi } from '../comumParteD';

function Miniatura({ id, temImagem }: { id: number; temImagem: boolean }) {
  const imagem = useImagemDaApi(caminhoDaImagem(id, temImagem));
  if (imagem) return <img src={imagem} className="rounded rh-miniatura" alt="" />;
  return (
    <div
      className="rounded bg-light d-flex align-items-center justify-content-center rh-miniatura"
      aria-hidden="true"
    >
      <i className="bi bi-gift text-muted" />
    </div>
  );
}

const PERGUNTA: Partial<Record<RH.AcaoResgate, string>> = {
  rejeitar: 'Rejeitar este resgate?',
  cancelar: 'Cancelar este resgate?',
};

function RespostaDoResgate({ r, aoResponder }: { r: RH.LinhaResgate; aoResponder: () => Promise<void> }) {
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const devolve = r.status === 'aprovada' ? ' (devolve os pontos)' : '';

  async function responder(acao: RH.AcaoResgate, e?: FormEvent) {
    e?.preventDefault();
    if (ocupado) return;
    const pergunta = PERGUNTA[acao];
    if (pergunta && !window.confirm(pergunta)) return;
    setOcupado(true);
    try {
      const resp = await api.post(`/rh/brindes/resgates/${r.id}/resposta`, RH.MensagemResposta, {
        acao,
        resposta: texto,
      });
      avisarRh(resp.tipo, resp.mensagem);
      setTexto('');
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await aoResponder();
    }
  }

  const quem = `o resgate de ${r.funcionario.nome}`;
  return (
    <form
      className="d-inline-flex gap-1 align-items-center flex-wrap justify-content-end"
      aria-label={`Responder ${quem}`}
      onSubmit={(e) => void responder(r.status === 'pendente' ? 'aprovar' : 'entregar', e)}
    >
      <input
        type="text"
        className="form-control form-control-sm rh-resposta-curta"
        placeholder="Resposta (opcional)"
        aria-label={`Resposta a ${quem}`}
        maxLength={RH.TETOS_BRINDES.resposta}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />
      {r.status === 'pendente' ? (
        <button
          type="submit"
          className="btn btn-outline-success btn-action"
          title="Aprovar (lança os pontos)"
          aria-label={`Aprovar ${quem}`}
          disabled={ocupado}
        >
          <i className="bi bi-check-lg" aria-hidden="true" />
        </button>
      ) : (
        <button
          type="submit"
          className="btn btn-outline-primary btn-action"
          title="Marcar como entregue"
          aria-label={`Marcar como entregue ${quem}`}
          disabled={ocupado}
        >
          <i className="bi bi-box-seam" aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="btn btn-outline-danger btn-action"
        title={`Rejeitar${devolve}`}
        aria-label={`Rejeitar ${quem}`}
        disabled={ocupado}
        onClick={() => void responder('rejeitar')}
      >
        <i className="bi bi-x-lg" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="btn btn-outline-secondary btn-action"
        title={`Cancelar${devolve}`}
        aria-label={`Cancelar ${quem}`}
        disabled={ocupado}
        onClick={() => void responder('cancelar')}
      >
        <i className="bi bi-slash-circle" aria-hidden="true" />
      </button>
    </form>
  );
}

export function Brindes() {
  const { pode } = useRh();
  useTituloDaTela('Brindes');
  const [params] = useSearchParams();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const status = params.get('status') ?? '';
  const gestor = pode('rewards.respond') || pode('rewards.create') || pode('rewards.edit');
  const permitido = pode('rewards.view') && gestor;
  const consulta = useQuery({
    queryKey: [...CHAVE_D.brindes, 'gestao', status],
    queryFn: () =>
      api.get(
        `/rh/brindes${status ? `?status=${encodeURIComponent(status)}` : ''}`,
        RH.GestaoBrindesResposta,
      ),
    enabled: permitido,
    placeholderData: keepPreviousData,
  });
  const [excluindo, setExcluindo] = useState(false);

  if (!pode('rewards.view')) return <SemPermissao />;
  if (!gestor) return pode('my.view') ? <Navigate to="/rh/minha-area#brindes" replace /> : <SemPermissao />;

  const recarregar = async () => {
    await cliente.invalidateQueries({ queryKey: CHAVE_D.brindes });
    await cliente.invalidateQueries({ queryKey: CHAVE_D.minhaArea });
  };

  async function excluir(b: RH.LinhaBrindeGestao) {
    if (excluindo) return;
    if (!window.confirm('Excluir este brinde? (se houver resgates, ele será apenas desativado)')) return;
    setExcluindo(true);
    try {
      const r = await api.excluir(`/rh/brindes/${b.id}`, RH.MensagemResposta);
      avisarRh(r.tipo, r.mensagem);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setExcluindo(false);
      await recarregar();
    }
  }

  const dados = consulta.data;
  const pendentes = dados?.resgates.filter((r) => r.status === 'pendente').length ?? 0;
  return (
    <>
      <CabecalhoRh icone="bi-bag-heart" titulo="Brindes">
        {pode('my.view') && (
          <Link to="/rh/minha-area#brindes" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-person-badge me-1" aria-hidden="true" /> Ver como funcionário
          </Link>
        )}
        {pode('rewards.create') && (
          <Link to="/rh/brindes/novo" className="btn btn-primary btn-sm">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo brinde
          </Link>
        )}
      </CabecalhoRh>

      <section className="card border-0 shadow-sm mb-4" aria-labelledby="titulo-resgates">
        <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center flex-wrap gap-2">
          <h2 className="h6 mb-0 fw-semibold" id="titulo-resgates">
            <i className="bi bi-inbox me-1" aria-hidden="true" /> Resgates{' '}
            {pendentes > 0 && <span className="badge bg-warning text-dark">{pendentes} pendente(s)</span>}
          </h2>
          <select
            className="form-select form-select-sm w-auto"
            aria-label="Status dos resgates"
            value={status}
            onChange={(e) =>
              void navegar(
                e.target.value ? `/rh/brindes?status=${encodeURIComponent(e.target.value)}` : '/rh/brindes',
              )
            }
          >
            <option value="">Todos os status</option>
            {RH.STATUS_RESGATE.map((s) => (
              <option key={s} value={s}>
                {RH.ROTULOS_STATUS_RESGATE[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="card-body p-0">
          {consulta.isPending ? (
            <CarregandoNoCartao />
          ) : consulta.isError && !dados ? (
            <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />
          ) : (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 align-middle" aria-busy={consulta.isFetching}>
                <caption className="visually-hidden">Resgates</caption>
                <thead className="table-light">
                  <tr>
                    <th scope="col">Funcionário</th>
                    <th scope="col">Brinde</th>
                    <th scope="col">Pontos</th>
                    <th scope="col">Status</th>
                    <th scope="col">Solicitado em</th>
                    <th scope="col">Observação / resposta</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dados && dados.resgates.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-4">
                        Nenhum resgate{status ? ' com este status' : ''}.
                      </td>
                    </tr>
                  ) : (
                    dados?.resgates.map((r) => (
                      <tr key={r.id}>
                        <td className="fw-semibold text-break">{r.funcionario.nome}</td>
                        <td className="text-break">{r.brinde}</td>
                        <td>
                          <span className="badge bg-primary">{r.pontos}</span>
                        </td>
                        <td>
                          <span className={`badge ${RH.SELOS_STATUS_RESGATE[r.status]}`}>
                            {RH.ROTULOS_STATUS_RESGATE[r.status]}
                          </span>
                          {r.respondidoPor && (
                            <small className="text-muted d-block">
                              {r.respondidoPor} · {dataHoraBr(r.respondidoEm)}
                            </small>
                          )}
                        </td>
                        <td className="small text-muted text-nowrap">{dataHoraBr(r.criadoEm)}</td>
                        <td className="small text-break">
                          {r.observacao && (
                            <div>
                              <i className="bi bi-chat-left-text text-muted me-1" aria-hidden="true" />
                              {r.observacao}
                            </div>
                          )}
                          {r.resposta && (
                            <div className="text-primary">
                              <i className="bi bi-reply me-1" aria-hidden="true" />
                              {r.resposta}
                            </div>
                          )}
                        </td>
                        <td className="text-end">
                          {dados.pode.responder && (r.status === 'pendente' || r.status === 'aprovada') && (
                            <RespostaDoResgate r={r} aoResponder={recarregar} />
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="card border-0 shadow-sm" aria-labelledby="titulo-catalogo">
        <h2 className="card-header bg-white fw-semibold h6 mb-0 py-2" id="titulo-catalogo">
          <i className="bi bi-gift me-1" aria-hidden="true" /> Catálogo de brindes
        </h2>
        <div className="card-body p-0">
          {dados && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 align-middle">
                <caption className="visually-hidden">Catálogo de brindes</caption>
                <thead className="table-light">
                  <tr>
                    <th scope="col" className="rh-col-imagem">
                      <span className="visually-hidden">Imagem</span>
                    </th>
                    <th scope="col">Brinde</th>
                    <th scope="col">Custo</th>
                    <th scope="col">Estoque</th>
                    <th scope="col">Resgatados</th>
                    <th scope="col">Pendentes</th>
                    <th scope="col">Situação</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dados.brindes.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center text-muted py-4">
                        {D.semBrindes}
                      </td>
                    </tr>
                  ) : (
                    dados.brindes.map((b) => (
                      <tr key={b.id} className={b.ativo ? undefined : 'rh-linha-inativa'}>
                        <td>
                          <Miniatura id={b.id} temImagem={b.temImagem} />
                        </td>
                        <td className="text-break">
                          <div className="fw-semibold">{b.nome}</div>
                          {b.descricao && <small className="text-muted">{b.descricao}</small>}
                        </td>
                        <td>
                          <span className="badge bg-primary">{b.custo} pts</span>
                        </td>
                        <td>
                          {b.estoque === null ? (
                            <span className="text-muted">ilimitado</span>
                          ) : b.estoque > 0 ? (
                            b.estoque
                          ) : (
                            <span className="badge bg-danger">esgotado</span>
                          )}
                        </td>
                        <td>{b.resgatados}</td>
                        <td>
                          {b.pendentes ? (
                            <span className="badge bg-warning text-dark">{b.pendentes}</span>
                          ) : (
                            '0'
                          )}
                        </td>
                        <td>
                          {b.ativo ? (
                            <span className="badge bg-success">Ativo</span>
                          ) : (
                            <span className="badge bg-secondary">Inativo</span>
                          )}
                        </td>
                        <td className="text-end text-nowrap">
                          {dados.pode.editar && (
                            <Link
                              to={`/rh/brindes/${b.id}/editar`}
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar o brinde ${b.nome}`}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </Link>
                          )}{' '}
                          {dados.pode.excluir && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir o brinde ${b.nome}`}
                              disabled={excluindo}
                              onClick={() => void excluir(b)}
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Formulário do brinde (V/rewards/form.php; RHD31)

interface CamposBrinde {
  nome: string;
  custo: string;
  descricao: string;
  estoque: string;
  ativo: boolean;
  removerImagem: boolean;
}
const BRINDE_VAZIO: CamposBrinde = {
  nome: '',
  custo: '',
  descricao: '',
  estoque: '',
  ativo: true,
  removerImagem: false,
};

export function FormularioBrinde() {
  const { id: idDaRota } = useParams();
  const id = idDaRota ? Number(idDaRota) : null;
  const editar = id !== null;
  const { pode } = useRh();
  useTituloDaTela(editar ? 'Editar Brinde' : 'Novo Brinde');
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const permitido = editar ? pode('rewards.edit') : pode('rewards.create');
  const valido = !editar || (Number.isSafeInteger(id) && (id ?? 0) > 0);
  const consulta = useQuery({
    queryKey: CHAVE_D.brinde(id ?? 0),
    queryFn: () => api.get(`/rh/brindes/${id}`, RH.BrindeParaEditar),
    enabled: editar && permitido && valido,
  });
  const [campos, setCampos] = useState<CamposBrinde>(BRINDE_VAZIO);
  const [carregado, setCarregado] = useState(!editar);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { enviar, progresso } = useEnvioRh();
  const atual = consulta.data;
  const previa = useImagemDaApi(atual ? caminhoDaImagem(atual.id, atual.temImagem) : null);

  useEffect(() => {
    if (!atual || carregado) return;
    setCampos({
      nome: atual.nome,
      custo: atual.custo ? String(atual.custo) : '',
      descricao: atual.descricao ?? '',
      estoque: atual.estoque === null ? '' : String(atual.estoque),
      ativo: atual.ativo,
      removerImagem: false,
    });
    setCarregado(true);
  }, [atual, carregado]);

  if (!permitido) return <SemPermissao />;
  if (!valido) return <FalhaAoCarregar erro={new Error('id')} />;
  if (editar && consulta.isPending) return <Carregando />;
  if (editar && consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;

  const mudar = <K extends keyof CamposBrinde>(k: K, v: CamposBrinde[K]) =>
    setCampos((c) => ({ ...c, [k]: v }));

  async function gravar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    if (arquivoGrande(arquivo)) {
      setErro(RH.erroDaImagem('Arquivo muito grande. Máximo: 5MB.'));
      return;
    }
    setOcupado(true);
    setErro(null);
    const f = new FormData();
    f.set('nome', campos.nome);
    f.set('custo', campos.custo);
    f.set('descricao', campos.descricao);
    f.set('estoque', campos.estoque);
    if (campos.ativo) f.set('ativo', '1');
    if (campos.removerImagem) f.set('removerImagem', '1');
    if (arquivo) f.set('imagem', arquivo);
    try {
      const r = await enviar(editar ? 'PUT' : 'POST', editar ? `/rh/brindes/${id}` : '/rh/brindes', f);
      await cliente.invalidateQueries({ queryKey: CHAVE_D.brindes });
      await cliente.invalidateQueries({ queryKey: CHAVE_D.minhaArea });
      await cliente.invalidateQueries({ queryKey: ['rh', 'imagem'] });
      avisarRh(r.tipo, r.mensagem, '/rh/brindes');
      void navegar('/rh/brindes');
    } catch (falha) {
      if (!envioCancelado(falha)) setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <CabecalhoRh icone="bi-gift" titulo={editar ? 'Editar Brinde' : 'Novo Brinde'}>
        <Link to="/rh/brindes" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </CabecalhoRh>
      <div className="row justify-content-center">
        <div className="col-lg-7">
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <form onSubmit={(e) => void gravar(e)} aria-label={editar ? 'Editar Brinde' : 'Novo Brinde'}>
                <ErrosDoFormulario erro={erro} rotulo="Erros do brinde" />
                <div className="row g-3">
                  <div className="col-md-8">
                    <label className="form-label required" htmlFor="brinde-nome">
                      Nome
                    </label>
                    <input
                      id="brinde-nome"
                      type="text"
                      className="form-control"
                      required
                      maxLength={RH.TETOS_BRINDES.nome}
                      value={campos.nome}
                      onChange={(e) => mudar('nome', e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label required" htmlFor="brinde-custo">
                      Custo em pontos
                    </label>
                    <input
                      id="brinde-custo"
                      type="number"
                      className="form-control"
                      required
                      min={1}
                      value={campos.custo}
                      onChange={(e) => mudar('custo', e.target.value)}
                    />
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor="brinde-descricao">
                      Descrição
                    </label>
                    <textarea
                      id="brinde-descricao"
                      className="form-control"
                      rows={3}
                      value={campos.descricao}
                      onChange={(e) => mudar('descricao', e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="brinde-estoque">
                      Estoque
                    </label>
                    <input
                      id="brinde-estoque"
                      type="number"
                      className="form-control"
                      min={0}
                      placeholder="ilimitado"
                      aria-describedby="brinde-estoque-ajuda"
                      value={campos.estoque}
                      onChange={(e) => mudar('estoque', e.target.value)}
                    />
                    <div className="form-text" id="brinde-estoque-ajuda">
                      Deixe vazio para estoque ilimitado.
                    </div>
                  </div>
                  <div className="col-md-8">
                    <label className="form-label" htmlFor="brinde-imagem">
                      Imagem (JPG/PNG, até 5 MB)
                    </label>
                    <input
                      id="brinde-imagem"
                      type="file"
                      className="form-control"
                      accept=".jpg,.jpeg,.png"
                      onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
                    />
                    {atual?.temImagem && (
                      <div className="mt-2 d-flex align-items-center gap-3 flex-wrap">
                        {previa && (
                          <img src={previa} className="rh-previa-foto" alt="Imagem atual do brinde" />
                        )}
                        <div className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            id="brinde-remover"
                            checked={campos.removerImagem}
                            onChange={(e) => mudar('removerImagem', e.target.checked)}
                          />
                          <label className="form-check-label" htmlFor="brinde-remover">
                            Remover imagem atual
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="col-12">
                    <div className="form-check form-switch">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        role="switch"
                        id="brinde-ativo"
                        checked={campos.ativo}
                        onChange={(e) => mudar('ativo', e.target.checked)}
                      />
                      <label className="form-check-label" htmlFor="brinde-ativo">
                        Ativo (visível no catálogo do portal)
                      </label>
                    </div>
                  </div>
                  <div className="col-12 text-end">
                    <Link to="/rh/brindes" className="btn btn-outline-secondary me-2">
                      Cancelar
                    </Link>
                    <button type="submit" className="btn btn-primary" disabled={ocupado}>
                      <i className="bi bi-check-lg me-1" aria-hidden="true" />{' '}
                      {editar ? 'Salvar' : 'Cadastrar'}
                    </button>
                  </div>
                </div>
                <BarraDeEnvio progresso={progresso} />
              </form>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
