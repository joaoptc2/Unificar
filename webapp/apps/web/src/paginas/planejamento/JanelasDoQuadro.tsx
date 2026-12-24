/**
 * As janelas da tela do quadro — o modal do cartão e o da coluna de
 * pages/boards.php:410-480 e assets/planejamento/boards.js:254-470 (PL90,
 * PL92 a PL107). Mesmos campos, textos e confirmações do PHP; a janela é a
 * do app (Janela: foco preso, Esc fecha, o foco volta a quem abriu; com algo
 * digitado, Esc e clique fora perguntam antes — o comentário já enviado não
 * conta, só o que ficou escrito no campo sem "Comentar").
 *
 * web1-01: a janela mexida conta como "algo por salvar" para a sessão (a
 * faixa "Outra pessoa entrou" em vez de passar a tela para outra pessoa); com
 * outra pessoa na tela e nada mexido, o envio não sai e a janela fecha.
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Planejamento } from '@unificar/shared';
import { api } from '../../api';
import { Janela } from '../../componentes/Janela';
import {
  dataBr,
  dataHoraBr,
  L,
  M,
  mensagemDoErro,
  notificar,
  opcoesDoRegistro,
  useAlgoPorSalvar,
  rotuloDoUsuario,
} from './comum';

type Detalhe = Planejamento.DetalheQuadroResposta;
type Cartao = Planejamento.CartaoQuadro;
type Coluna = Planejamento.ColunaQuadro;
type Estado = Planejamento.RespostaQuadro;

// ---------------------------------------------------------------- cartão

export function JanelaCartao({
  detalhe,
  colunas,
  cartao,
  colunaInicial,
  aberta,
  fechar,
  aplicar,
  contarComentarios,
}: {
  detalhe: Detalhe;
  colunas: Coluna[];
  /** null = novo cartão. */
  cartao: Cartao | null;
  colunaInicial: number | null;
  aberta: boolean;
  fechar: () => void;
  /** O estado do quadro devolvido pela escrita. */
  aplicar: (r: Estado) => void;
  contarComentarios: (cartaoId: number, n: number) => void;
}) {
  const podeCartoes = detalhe.pode.cartoes;
  const usaPontos = detalhe.quadro.usaPontos;
  const etiquetasDoQuadro = detalhe.etiquetas;
  const [titulo, setTitulo] = useState('');
  const [colunaId, setColunaId] = useState('');
  const [descricao, setDescricao] = useState('');
  const [responsavel, setResponsavel] = useState('');
  const [prioridade, setPrioridade] = useState('medium');
  const [prazo, setPrazo] = useState('');
  const [cor, setCor] = useState('#ffffff');
  const [semCor, setSemCor] = useState(true);
  const [pontos, setPontos] = useState('');
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [etiquetasTexto, setEtiquetasTexto] = useState('');
  const [itemPlano, setItemPlano] = useState('');
  const [checklist, setChecklist] = useState<Planejamento.ItemChecklist[]>([]);
  const [novoItem, setNovoItem] = useState('');
  const [comentarios, setComentarios] = useState<Planejamento.ComentarioCartao[]>([]);
  const [novoComentario, setNovoComentario] = useState('');
  const [info, setInfo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const caixaComentarios = useRef<HTMLDivElement>(null);
  const algo = useAlgoPorSalvar();
  /** web1-01: outra pessoa entrou na tela depois de a janela abrir — fecha sem enviar. */
  const outraPessoa = () => {
    if (!algo.outraPessoa()) return false;
    fechar();
    return true;
  };

  // Abrir (openCard de boards.js): preenche e, num cartão gravado, lê os comentários.
  useEffect(() => {
    if (!aberta) {
      algo.limpar();
      return;
    }
    algo.abrir();
    const c = cartao;
    setTitulo(c?.titulo ?? '');
    setColunaId(String(c?.colunaId ?? colunaInicial ?? colunas[0]?.id ?? ''));
    setDescricao(c?.descricao ?? '');
    setResponsavel(c?.responsavelId ? String(c.responsavelId) : '');
    setPrioridade(c?.prioridade ?? 'medium');
    setPrazo(c?.prazo ?? '');
    setCor(c?.cor ?? '#ffffff');
    setSemCor(!c?.cor);
    setPontos(c && c.pontos !== null ? String(c.pontos) : '');
    setMarcadas(c?.etiquetas ?? []);
    setEtiquetasTexto((c?.etiquetas ?? []).join(', '));
    setItemPlano(c?.itemPlanoId ? String(c.itemPlanoId) : '');
    setChecklist((c?.checklist ?? []).map((k) => ({ ...k })));
    setNovoItem('');
    setComentarios([]);
    setNovoComentario('');
    setInfo('');
    if (!c) return;
    let vivo = true;
    api
      .get(`/planejamento/cartoes/${c.id}`, Planejamento.DetalheCartaoResposta)
      .then((r) => {
        if (!vivo) return;
        setComentarios(r.comentarios);
        setInfo(
          `Criado por ${r.criador || '—'}${r.cartao.criadoEm ? ` em ${dataBr(r.cartao.criadoEm.slice(0, 10))}` : ''}`,
        );
        setChecklist(r.cartao.checklist.map((k) => ({ ...k })));
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
    // Só ao abrir (ou trocar de cartão): editar os campos não pode reabrir a janela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberta, cartao?.id]);

  useEffect(() => {
    const el = caixaComentarios.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [comentarios]);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!podeCartoes || ocupado || outraPessoa()) return;
    const corpo: Planejamento.CartaoEntrada = {
      titulo,
      colunaId: colunaId ? Number(colunaId) : null,
      descricao,
      responsavelId: responsavel ? Number(responsavel) : null,
      prioridade,
      prazo,
      cor: semCor ? '' : cor,
      etiquetas: etiquetasDoQuadro.length ? marcadas.join(',') : etiquetasTexto,
      checklist,
      ...(usaPontos ? { pontos } : {}),
      ...(detalhe.pode.vincularPlano ? { itemPlanoId: itemPlano ? Number(itemPlano) : null } : {}),
    };
    setOcupado(true);
    try {
      const r = cartao
        ? await api.put(`/planejamento/cartoes/${cartao.id}`, Planejamento.RespostaQuadro, corpo)
        : await api.post(
            `/planejamento/quadros/${detalhe.quadro.id}/cartoes`,
            Planejamento.RespostaQuadro,
            corpo,
          );
      algo.limpar();
      aplicar(r);
      fechar();
      notificar(M.cartaoSalvo);
    } catch (err) {
      notificar(mensagemDoErro(err), 'error');
    } finally {
      setOcupado(false);
    }
  }

  async function excluir() {
    if (!cartao || outraPessoa() || !window.confirm(`Excluir o cartão "${cartao.titulo}"?`)) return;
    try {
      const r = await api.excluir(`/planejamento/cartoes/${cartao.id}`, Planejamento.RespostaQuadro);
      aplicar(r);
      fechar();
      notificar(M.cartaoExcluido);
    } catch (err) {
      notificar(mensagemDoErro(err), 'error');
    }
  }

  function marcarItem(i: number, feito: boolean) {
    if (cartao && outraPessoa()) return;
    setChecklist((l) => l.map((k, j) => (j === i ? { ...k, feito } : k)));
    if (cartao) {
      api
        .post(`/planejamento/cartoes/${cartao.id}/checklist/${i}`, Planejamento.RespostaQuadro, { feito })
        .then(aplicar)
        .catch((err: unknown) => notificar(mensagemDoErro(err), 'error'));
    }
  }

  function adicionarItem() {
    const t = novoItem.trim();
    if (!t) return;
    setChecklist((l) => [...l, { texto: t, feito: false }]);
    setNovoItem('');
  }

  async function comentar() {
    const texto = novoComentario.trim();
    if (!texto || !cartao || outraPessoa()) return;
    try {
      const r = await api.post(
        `/planejamento/cartoes/${cartao.id}/comentarios`,
        Planejamento.ComentariosResposta,
        {
          texto,
        },
      );
      setNovoComentario('');
      setComentarios(r.comentarios);
      // O total de comentários do cartão na tela (boards.js:331).
      contarComentarios(cartao.id, r.comentarios.length);
    } catch (err) {
      notificar(mensagemDoErro(err), 'error');
    }
  }

  const enter = (f: () => void) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      f();
    }
  };
  const ro = !podeCartoes;
  const larguraEtiquetas = usaPontos ? '5' : '6';

  return (
    <Janela
      titulo={cartao ? `Cartão #${cartao.id}` : 'Novo cartão'}
      aberta={aberta}
      fechar={fechar}
      tamanho="lg"
    >
      {() => (
        <form onSubmit={(e) => void salvar(e)} onInput={algo.mexeu}>
          <div className="modal-body">
            <div className="row g-2">
              <div className="col-md-9">
                <label className="form-label small mb-0" htmlFor="cartaoTitulo">
                  Título *
                </label>
                <input
                  id="cartaoTitulo"
                  className="form-control"
                  required
                  maxLength={L.tituloCartao}
                  disabled={ro}
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                />
              </div>
              <div className="col-md-3">
                <label className="form-label small mb-0" htmlFor="cartaoColuna">
                  Coluna
                </label>
                <select
                  id="cartaoColuna"
                  className="form-select"
                  disabled={ro}
                  value={colunaId}
                  onChange={(e) => setColunaId(e.target.value)}
                >
                  {colunas.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-12">
                <label className="form-label small mb-0" htmlFor="cartaoDescricao">
                  Descrição
                </label>
                <textarea
                  id="cartaoDescricao"
                  className="form-control"
                  rows={3}
                  disabled={ro}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small mb-0" htmlFor="cartaoResponsavel">
                  Responsável
                </label>
                <select
                  id="cartaoResponsavel"
                  className="form-select"
                  disabled={ro}
                  value={responsavel}
                  onChange={(e) => setResponsavel(e.target.value)}
                >
                  <option value="">—</option>
                  {/* XPL38: o inativo só aparece no cartão em que está gravado (cartão novo: só ativos) */}
                  {opcoesDoRegistro(detalhe.usuarios, cartao?.responsavelId).map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {rotuloDoUsuario(u)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-3">
                <label className="form-label small mb-0" htmlFor="cartaoPrioridade">
                  Prioridade
                </label>
                <select
                  id="cartaoPrioridade"
                  className="form-select"
                  disabled={ro}
                  value={prioridade}
                  onChange={(e) => setPrioridade(e.target.value)}
                >
                  {Planejamento.PrioridadeCartao.options.map((k) => (
                    <option key={k} value={k}>
                      {Planejamento.ROTULOS_PRIORIDADE_CARTAO[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-3">
                <label className="form-label small mb-0" htmlFor="cartaoPrazo">
                  Prazo
                </label>
                <input
                  id="cartaoPrazo"
                  type="date"
                  className="form-control"
                  disabled={ro}
                  value={prazo}
                  onChange={(e) => setPrazo(e.target.value)}
                />
              </div>
              <div className="col-md-2">
                <label className="form-label small mb-0" htmlFor="cartaoCor">
                  Cor
                </label>
                <input
                  id="cartaoCor"
                  type="color"
                  className="form-control form-control-color w-100"
                  disabled={ro}
                  value={cor}
                  onChange={(e) => {
                    setCor(e.target.value);
                    setSemCor(false);
                  }}
                />
                <div className="form-check mt-1">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="cardNoColor"
                    disabled={ro}
                    checked={semCor}
                    onChange={(e) => setSemCor(e.target.checked)}
                  />
                  <label className="form-check-label small" htmlFor="cardNoColor">
                    sem cor
                  </label>
                </div>
              </div>
              {usaPontos && (
                <div className="col-md-2">
                  <label className="form-label small mb-0" htmlFor="cartaoPontos">
                    Pontos
                  </label>
                  <input
                    id="cartaoPontos"
                    type="number"
                    min={0}
                    max={L.pontosMax}
                    className="form-control"
                    disabled={ro}
                    value={pontos}
                    onChange={(e) => setPontos(e.target.value)}
                  />
                </div>
              )}
              <div className={`col-md-${larguraEtiquetas}`}>
                {etiquetasDoQuadro.length ? (
                  <fieldset>
                    <legend className="form-label small mb-0 fs-6">Etiquetas</legend>
                    <div className="d-flex flex-wrap gap-2 pt-1">
                      {etiquetasDoQuadro.map((l, i) => (
                        <div className="form-check form-check-inline m-0" key={l}>
                          <input
                            className="form-check-input"
                            type="checkbox"
                            id={`lbl${i}`}
                            disabled={ro}
                            checked={marcadas.includes(l)}
                            onChange={(e) =>
                              setMarcadas((m) => (e.target.checked ? [...m, l] : m.filter((x) => x !== l)))
                            }
                          />
                          <label className="form-check-label small" htmlFor={`lbl${i}`}>
                            {l}
                          </label>
                        </div>
                      ))}
                    </div>
                  </fieldset>
                ) : (
                  <>
                    <label className="form-label small mb-0" htmlFor="cartaoEtiquetas">
                      Etiquetas
                    </label>
                    <input
                      id="cartaoEtiquetas"
                      className="form-control"
                      placeholder="separadas por vírgula"
                      maxLength={L.colunaEtiquetasCartao}
                      disabled={ro}
                      value={etiquetasTexto}
                      onChange={(e) => setEtiquetasTexto(e.target.value)}
                    />
                  </>
                )}
              </div>
              {detalhe.pode.vincularPlano && (
                <div className={`col-md-${larguraEtiquetas}`}>
                  <label className="form-label small mb-0" htmlFor="cardPlanItem">
                    Ação do plano vinculada
                  </label>
                  <select
                    id="cardPlanItem"
                    className="form-select"
                    disabled={ro}
                    value={itemPlano}
                    onChange={(e) => setItemPlano(e.target.value)}
                  >
                    <option value="">—</option>
                    {detalhe.itensVinculaveis.map((i) => (
                      <option key={i.id} value={String(i.id)}>
                        {i.planoTitulo ? `${i.planoTitulo} › ` : ''}
                        {i.titulo}
                      </option>
                    ))}
                    {cartao?.itemPlanoId &&
                      !detalhe.itensVinculaveis.some((i) => i.id === cartao.itemPlanoId) && (
                        <option value={String(cartao.itemPlanoId)}>{cartao.itemPlanoTitulo}</option>
                      )}
                  </select>
                </div>
              )}
              <div className="col-12">
                <span className="form-label small mb-0 d-block" id="rotuloChecklist">
                  Checklist
                </span>
                <div className="plan-checklist" aria-labelledby="rotuloChecklist" role="group">
                  {checklist.length === 0 && <div className="small text-muted">Sem itens.</div>}
                  {checklist.map((k, i) => (
                    <div className="form-check d-flex align-items-center gap-2" key={i}>
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id={`ck${i}`}
                        disabled={ro}
                        checked={k.feito}
                        onChange={(e) => marcarItem(i, e.target.checked)}
                      />
                      <label
                        className={`form-check-label flex-grow-1${k.feito ? ' text-decoration-line-through text-muted' : ''}`}
                        htmlFor={`ck${i}`}
                      >
                        {k.texto}
                      </label>
                      {podeCartoes && (
                        <button
                          type="button"
                          className="btn btn-sm btn-link text-danger p-0"
                          title="Remover"
                          aria-label={`Remover: ${k.texto}`}
                          onClick={() => setChecklist((l) => l.filter((_, j) => j !== i))}
                        >
                          <i className="bi bi-x" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {podeCartoes && (
                  <div className="input-group input-group-sm mt-1">
                    <input
                      className="form-control"
                      placeholder="Novo item da checklist"
                      aria-label="Novo item da checklist"
                      maxLength={L.checklistTexto}
                      value={novoItem}
                      onChange={(e) => setNovoItem(e.target.value)}
                      onKeyDown={enter(adicionarItem)}
                    />
                    <button
                      type="button"
                      className="btn btn-outline-secondary"
                      aria-label="Adicionar item à checklist"
                      onClick={adicionarItem}
                    >
                      <i className="bi bi-plus" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </div>
            {cartao && (
              <div className="mt-3">
                <span className="form-label small mb-1 d-block" id="rotuloComentarios">
                  <i className="bi bi-chat-dots me-1" aria-hidden="true" />
                  Comentários
                </span>
                <div
                  className="plan-comments border rounded p-2 mb-2"
                  ref={caixaComentarios}
                  role="log"
                  aria-labelledby="rotuloComentarios"
                  tabIndex={0}
                >
                  {comentarios.length === 0 ? (
                    <div className="small text-muted">Nenhum comentário.</div>
                  ) : (
                    comentarios.map((c) => (
                      <div className="plan-comment" key={c.id}>
                        <div className="plan-comment-meta">
                          <strong>{c.autor}</strong> · {dataHoraBr(c.criadoEm)}
                        </div>
                        <div style={{ whiteSpace: 'pre-wrap' }}>{c.texto}</div>
                      </div>
                    ))
                  )}
                </div>
                {podeCartoes && (
                  <div className="input-group input-group-sm">
                    <input
                      className="form-control"
                      placeholder="Escreva um comentário…"
                      aria-label="Escreva um comentário…"
                      data-rascunho="se-preenchido"
                      value={novoComentario}
                      onChange={(e) => setNovoComentario(e.target.value)}
                      onKeyDown={enter(() => void comentar())}
                    />
                    <button type="button" className="btn btn-outline-primary" onClick={() => void comentar()}>
                      Comentar
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="modal-footer py-2">
            <span className="small text-muted me-auto">{info}</span>
            {podeCartoes && cartao && (
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                aria-label="Excluir cartão"
                title="Excluir cartão"
                onClick={() => void excluir()}
              >
                <i className="bi bi-trash" aria-hidden="true" />
              </button>
            )}
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={fechar}>
              Fechar
            </button>
            {podeCartoes && (
              <button className="btn btn-primary btn-sm" disabled={ocupado}>
                <i className="bi bi-check-lg me-1" aria-hidden="true" />
                Salvar
              </button>
            )}
          </div>
        </form>
      )}
    </Janela>
  );
}

// ---------------------------------------------------------------- coluna

export function JanelaColuna({
  quadroId,
  colunas,
  cartoes,
  coluna,
  aberta,
  fechar,
  aplicar,
}: {
  quadroId: number;
  colunas: Coluna[];
  cartoes: Cartao[];
  /** null = nova coluna. */
  coluna: Coluna | null;
  aberta: boolean;
  fechar: () => void;
  aplicar: (r: Estado) => void;
}) {
  const [nome, setNome] = useState('');
  const [cor, setCor] = useState('#0d6efd');
  const [wip, setWip] = useState('0');
  const [concluida, setConcluida] = useState(false);
  const [destino, setDestino] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const algo = useAlgoPorSalvar();
  const n = coluna ? cartoes.filter((c) => c.colunaId === coluna.id).length : 0;
  const outras = coluna ? colunas.filter((c) => c.id !== coluna.id) : [];

  useEffect(() => {
    if (!aberta) {
      algo.limpar();
      return;
    }
    algo.abrir();
    setNome(coluna?.nome ?? '');
    setCor(coluna?.cor ?? '#0d6efd');
    setWip(String(coluna?.wip ?? 0));
    setConcluida(coluna?.concluida ?? false);
    setDestino(coluna && n > 0 ? String(colunas.find((c) => c.id !== coluna.id)?.id ?? '') : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberta, coluna?.id]);

  async function rodar(f: () => Promise<Estado>, sucesso: string | null, fecharDepois: boolean) {
    // web1-01: outra pessoa entrou na tela depois de a janela abrir — fecha sem enviar.
    if (algo.outraPessoa()) {
      fechar();
      return;
    }
    setOcupado(true);
    try {
      const r = await f();
      if (fecharDepois) algo.limpar();
      aplicar(r);
      if (fecharDepois) fechar();
      if (sucesso) notificar(sucesso);
    } catch (e) {
      notificar(mensagemDoErro(e), 'error');
    } finally {
      setOcupado(false);
    }
  }

  function salvar(e: FormEvent) {
    e.preventDefault();
    const corpo = { nome, cor, wip, concluida };
    void rodar(
      () =>
        coluna
          ? api.put(`/planejamento/colunas/${coluna.id}`, Planejamento.RespostaQuadro, corpo)
          : api.post(`/planejamento/quadros/${quadroId}/colunas`, Planejamento.RespostaQuadro, corpo),
      M.colunaSalva,
      true,
    );
  }

  function excluir() {
    if (!coluna) return;
    if (n && !destino) {
      notificar(M.escolhaDestinoColuna, 'error');
      return;
    }
    if (!window.confirm(`Excluir a coluna "${coluna.nome}"${n ? ` e mover ${n} cartão(ões)` : ''}?`)) return;
    void rodar(
      () =>
        api.excluir(
          `/planejamento/colunas/${coluna.id}?moverPara=${encodeURIComponent(destino)}`,
          Planejamento.RespostaQuadro,
        ),
      M.colunaExcluida,
      true,
    );
  }

  function mover(dir: -1 | 1) {
    if (!coluna) return;
    const ids = colunas.map((c) => c.id);
    const i = ids.indexOf(coluna.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    ids[i] = ids[j]!;
    ids[j] = coluna.id;
    void rodar(
      () =>
        api.post(`/planejamento/quadros/${quadroId}/colunas/reordenar`, Planejamento.RespostaQuadro, { ids }),
      null,
      false,
    );
  }

  return (
    <Janela titulo={coluna ? `Coluna: ${coluna.nome}` : 'Nova coluna'} aberta={aberta} fechar={fechar}>
      {() => (
        <form onSubmit={salvar} onInput={algo.mexeu}>
          <div className="modal-body row g-2">
            <div className="col-8">
              <label className="form-label small mb-0" htmlFor="colunaNome">
                Nome *
              </label>
              <input
                id="colunaNome"
                className="form-control"
                required
                maxLength={L.nomeColuna}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
              />
            </div>
            <div className="col-4">
              <label className="form-label small mb-0" htmlFor="colunaCor">
                Cor
              </label>
              <input
                id="colunaCor"
                type="color"
                className="form-control form-control-color w-100"
                value={cor}
                onChange={(e) => setCor(e.target.value)}
              />
            </div>
            <div className="col-6">
              <label className="form-label small mb-0" htmlFor="colunaWip">
                Limite WIP (0 = sem limite)
              </label>
              <input
                id="colunaWip"
                type="number"
                min={0}
                max={L.wipMax}
                className="form-control"
                value={wip}
                onChange={(e) => setWip(e.target.value)}
              />
            </div>
            <div className="col-6">
              <div className="form-check form-switch mt-4">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="colIsDone"
                  checked={concluida}
                  onChange={(e) => setConcluida(e.target.checked)}
                />
                <label className="form-check-label" htmlFor="colIsDone">
                  Coluna de concluídos
                </label>
              </div>
            </div>
            {coluna && (
              <div className="col-12">
                <hr />
                <label className="form-label small mb-0" htmlFor="colMoveTo">
                  Excluir coluna — mover os cartões para:
                </label>
                <div className="input-group input-group-sm">
                  <select
                    id="colMoveTo"
                    className="form-select"
                    disabled={!n}
                    value={destino}
                    onChange={(e) => setDestino(e.target.value)}
                  >
                    {!n && <option value="">(coluna vazia)</option>}
                    {outras.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-outline-danger"
                    disabled={ocupado}
                    onClick={excluir}
                  >
                    <i className="bi bi-trash me-1" aria-hidden="true" />
                    Excluir coluna
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="modal-footer py-2">
            {coluna && (
              <div className="me-auto">
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  title="Mover para a esquerda"
                  aria-label="Mover para a esquerda"
                  disabled={ocupado}
                  onClick={() => mover(-1)}
                >
                  <i className="bi bi-arrow-left" aria-hidden="true" />
                </button>{' '}
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  title="Mover para a direita"
                  aria-label="Mover para a direita"
                  disabled={ocupado}
                  onClick={() => mover(1)}
                >
                  <i className="bi bi-arrow-right" aria-hidden="true" />
                </button>
              </div>
            )}
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={fechar}>
              Fechar
            </button>
            <button className="btn btn-primary btn-sm" disabled={ocupado}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" />
              Salvar
            </button>
          </div>
        </form>
      )}
    </Janela>
  );
}
