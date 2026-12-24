/**
 * Árvore de itens do plano — assets/planejamento/plans.js (PL37 a PL41,
 * PL45 a PL54): objetivo → meta → ação → tarefa, com o "concluído" de cada
 * item, adicionar o próximo tipo, editar (formulário 5W2H), subir, descer,
 * excluir e, sem edição, "Detalhes". Cada escrita devolve os itens e o
 * progresso recalculados (a API grava como o PHP); o aviso de canto é o do
 * PHP ("Item adicionado.", "Item salvo."...).
 *
 * Teclado e leitor de tela: os botões têm nome com o título do item, o
 * alternar diz se está aberto (aria-expanded) e o formulário aberto recebe o
 * foco no primeiro campo.
 *
 * web1-04: durante a escrita os controles ficam com aria-disabled (o
 * disabled tirava o foco do botão apertado); ao fechar o formulário, o foco
 * volta ao "Editar" (ou ao "Adicionar") do item, e depois de mover ou marcar
 * concluído volta ao mesmo controle do item — no PHP o foco também se perde
 * (o renderPlan refaz a lista com innerHTML), defeito anotado em §7.
 * web1-01: os formulários de item contam como "algo por salvar".
 */
import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Planejamento } from '@unificar/shared';
import { api } from '../../api';
import {
  dataBr,
  L,
  M,
  mensagemDoErro,
  moeda,
  notificar,
  opcoesDoRegistro,
  SeloTipoItem,
  useAlgoPorSalvar,
  rotuloDoUsuario,
} from './comum';

type Item = Planejamento.ItemPlano;
type Painel = { tipo: 'editar' | 'adicionar' | 'detalhes'; id: number } | { tipo: 'raiz' } | null;

const ROT_TIPO = Planejamento.ROTULOS_TIPO_ITEM;
const ROT_STATUS = Planejamento.ROTULOS_STATUS_ITEM;
const ROT_PRIO = Planejamento.ROTULOS_PRIORIDADE_ITEM;
const PROXIMO = Planejamento.PROXIMO_TIPO;

/** Os filhos de um pai, por sort_order e id (byParent de plans.js). */
export function filhosDe(itens: readonly Item[], pai: number | null): Item[] {
  return itens.filter((i) => (i.paiId ?? 0) === (pai ?? 0)).sort((a, b) => a.ordem - b.ordem || a.id - b.id);
}

/** plan_items_flat_ordered: pré-ordem com a profundidade. */
export function emPreOrdem(itens: readonly Item[]): (Item & { profundidade: number })[] {
  const out: (Item & { profundidade: number })[] = [];
  const vistos = new Set<number>();
  const andar = (pai: number | null, prof: number) => {
    for (const it of filhosDe(itens, pai)) {
      if (vistos.has(it.id)) continue;
      vistos.add(it.id);
      out.push({ ...it, profundidade: prof });
      andar(it.id, prof + 1);
    }
  };
  andar(null, 0);
  return out;
}

function contarDescendentes(itens: readonly Item[], id: number): number {
  let n = 0;
  for (const k of filhosDe(itens, id)) n += 1 + contarDescendentes(itens, k.id);
  return n;
}

export function ArvoreDoPlano({
  planoId,
  itensIniciais,
  podeEditar,
  aoMudar,
}: {
  planoId: number;
  itensIniciais: Item[];
  podeEditar: boolean;
  /** Depois de cada escrita: o progresso recalculado (a página atualiza o resumo, a tabela e o Gantt). */
  aoMudar: (r: Planejamento.RespostaItens) => void;
}) {
  const [itens, setItens] = useState<Item[]>(itensIniciais);
  const [recolhidos, setRecolhidos] = useState<Set<number>>(new Set());
  const [painel, setPainel] = useState<Painel>(null);
  const [usuarios, setUsuarios] = useState<Planejamento.UsuarioAtivo[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  // web1-04: o controle que recebe o foco quando a escrita termina e a lista se refaz.
  const focoDepois = useRef<{ id: number | null; acao: string } | null>(null);
  const focar = (id: number | null, acao: string) => {
    focoDepois.current = { id, acao };
  };
  useEffect(() => {
    const f = focoDepois.current;
    if (!f || ocupado) return;
    focoDepois.current = null;
    const seletor =
      f.id === null
        ? `[data-acao="${f.acao}"]`
        : `li[data-id="${f.id}"] > .plan-item-row [data-acao="${f.acao}"]`;
    caixa.current?.querySelector<HTMLElement>(seletor)?.focus();
  });

  useEffect(() => {
    setItens(itensIniciais);
  }, [itensIniciais]);

  useEffect(() => {
    if (!podeEditar || usuarios) return;
    let vivo = true;
    void api
      // XPL38: os responsáveis já gravados no plano vêm mesmo inativos (marcados).
      .get(`/planejamento/usuarios?plano=${planoId}`, Planejamento.UsuariosAtivosResposta)
      .then((r) => vivo && setUsuarios(r.usuarios))
      .catch(() => vivo && setUsuarios([]));
    return () => {
      vivo = false;
    };
  }, [podeEditar, usuarios, planoId]);

  async function escrever(
    acao: () => Promise<Planejamento.RespostaItens>,
    sucesso: string | null,
  ): Promise<boolean> {
    if (ocupado) return false;
    setOcupado(true);
    try {
      const r = await acao();
      setItens(r.itens);
      aoMudar(r);
      if (sucesso) notificar(sucesso);
      return true;
    } catch (e) {
      notificar(mensagemDoErro(e), 'error');
      return false;
    } finally {
      setOcupado(false);
    }
  }

  const raizes = filhosDe(itens, null);
  const comFilhos = useMemo(() => new Set(itens.filter((i) => i.paiId).map((i) => i.paiId!)), [itens]);

  return (
    <div className="card" ref={caixa}>
      <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
        <span>
          <i className="bi bi-diagram-2 me-1" aria-hidden="true" />
          Objetivos → metas → ações → tarefas
        </span>
        <div className="d-flex gap-2 flex-wrap">
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() => setRecolhidos(new Set())}
          >
            <i className="bi bi-arrows-expand" aria-hidden="true" /> Expandir
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() => setRecolhidos(new Set(comFilhos))}
          >
            <i className="bi bi-arrows-collapse" aria-hidden="true" /> Recolher
          </button>
          {podeEditar && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              data-acao="novo-objetivo"
              onClick={() => setPainel({ tipo: 'raiz' })}
            >
              <i className="bi bi-plus-lg me-1" aria-hidden="true" />
              Novo objetivo
            </button>
          )}
        </div>
      </div>
      {painel?.tipo === 'raiz' && (
        <div className="mb-2 px-3 pt-3">
          <FormAdicionar
            pai={null}
            ocupado={ocupado}
            cancelar={() => {
              focar(null, 'novo-objetivo');
              setPainel(null);
            }}
            enviar={async (tipo, titulo) => {
              const ok = await escrever(
                () =>
                  api.post(`/planejamento/planos/${planoId}/itens`, Planejamento.RespostaItens, {
                    paiId: null,
                    tipo,
                    titulo,
                  }),
                M.itemAdicionado,
              );
              if (ok) {
                focar(null, 'novo-objetivo');
                setPainel(null);
              }
            }}
          />
        </div>
      )}
      <div className="card-body" data-teste="arvore-do-plano">
        {raizes.length === 0 ? (
          <div className="text-muted py-3 text-center">
            Nenhum item. {podeEditar ? 'Use "Novo objetivo" para começar.' : ''}
          </div>
        ) : (
          <ul className="list-unstyled mb-0" aria-label="Itens do plano">
            {raizes.map((it) => (
              <NoDaArvore
                key={it.id}
                item={it}
                itens={itens}
                podeEditar={podeEditar}
                recolhidos={recolhidos}
                alternar={(id) =>
                  setRecolhidos((r) => {
                    const n = new Set(r);
                    if (n.has(id)) n.delete(id);
                    else n.add(id);
                    return n;
                  })
                }
                painel={painel}
                abrir={(p) => {
                  if (p && p.tipo === 'adicionar')
                    setRecolhidos((r) => {
                      const n = new Set(r);
                      n.delete(p.id);
                      return n;
                    });
                  setPainel(p);
                }}
                usuarios={usuarios ?? []}
                ocupado={ocupado}
                escrever={escrever}
                focar={focar}
                planoId={planoId}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

interface PropsNo {
  item: Item;
  itens: Item[];
  podeEditar: boolean;
  recolhidos: Set<number>;
  alternar: (id: number) => void;
  painel: Painel;
  abrir: (p: Painel) => void;
  usuarios: Planejamento.UsuarioAtivo[];
  ocupado: boolean;
  escrever: (acao: () => Promise<Planejamento.RespostaItens>, sucesso: string | null) => Promise<boolean>;
  /** O controle do item (data-acao) que recebe o foco depois da escrita. */
  focar: (id: number | null, acao: string) => void;
  planoId: number;
}

function NoDaArvore(props: PropsNo) {
  const {
    item: it,
    itens,
    podeEditar,
    recolhidos,
    alternar,
    painel,
    abrir,
    escrever,
    focar,
    planoId,
  } = props;
  const ocupado = props.ocupado;
  const filhos = filhosDe(itens, it.id);
  const recolhido = recolhidos.has(it.id);
  const aberto = painel && 'id' in painel && painel.id === it.id ? painel.tipo : null;
  const classe = `plan-item plan-item-${it.tipo}${it.status === 'done' ? ' is-done' : ''}${it.atrasado ? ' is-overdue' : ''}`;

  function concluir(feito: boolean) {
    if (ocupado) return;
    focar(it.id, 'concluir');
    void escrever(
      () =>
        api.post(`/planejamento/itens/${it.id}/concluir`, Planejamento.RespostaItens, { concluido: feito }),
      feito ? M.itemConcluido : M.itemReaberto,
    );
  }
  function mover(direcao: 'up' | 'down') {
    if (ocupado) return;
    focar(it.id, direcao === 'up' ? 'subir' : 'descer');
    void escrever(
      () => api.post(`/planejamento/itens/${it.id}/mover`, Planejamento.RespostaItens, { direcao }),
      null,
    );
  }
  function excluir() {
    if (ocupado) return;
    const n = contarDescendentes(itens, it.id);
    if (!window.confirm(M.confirmarExcluirItem(it.titulo, n))) return;
    void escrever(
      () => api.excluir(`/planejamento/itens/${it.id}`, Planejamento.RespostaItens),
      M.itemExcluido,
    );
  }

  return (
    <li className={classe} data-id={it.id}>
      <div className="plan-item-row">
        {filhos.length > 0 ? (
          <button
            type="button"
            className="plan-toggle"
            title="Expandir/recolher"
            aria-label={`${recolhido ? 'Expandir' : 'Recolher'}: ${it.titulo}`}
            aria-expanded={!recolhido}
            onClick={() => alternar(it.id)}
          >
            <i className={`bi ${recolhido ? 'bi-chevron-right' : 'bi-chevron-down'}`} aria-hidden="true" />
          </button>
        ) : (
          <span className="plan-toggle" />
        )}
        {podeEditar && (
          <input
            type="checkbox"
            className="form-check-input plan-done"
            title="Marcar concluído"
            aria-label={`Marcar concluído: ${it.titulo}`}
            data-acao="concluir"
            checked={it.status === 'done'}
            disabled={it.status === 'cancelled'}
            aria-disabled={ocupado || undefined}
            onChange={(e) => concluir(e.target.checked)}
          />
        )}
        <SeloTipoItem tipo={it.tipo} />
        <span className="plan-title">{it.titulo}</span>
        <span className="plan-meta">
          {it.responsavelRotulo && (
            <span className="plan-chip" title="Quem">
              <i className="bi bi-person" aria-hidden="true" /> {it.responsavelRotulo}
            </span>
          )}
          {it.prazo && (
            <span className={`plan-chip${it.atrasado ? ' text-danger' : ''}`} title="Prazo">
              <i className="bi bi-calendar-event" aria-hidden="true" /> {dataBr(it.prazo)}
            </span>
          )}
          {it.prioridade === 'high' && <span className="badge text-bg-warning">Alta</span>}
          {it.status === 'cancelled' ? (
            <span className="badge text-bg-dark">Cancelado</span>
          ) : it.status === 'in_progress' ? (
            <span className="badge text-bg-primary">Em andamento</span>
          ) : null}
          <span className="plan-progress" title={`${it.progresso}%`} aria-hidden="true">
            <span
              className={`plan-progress-bar${it.status === 'done' ? ' bg-success' : ''}`}
              style={{ width: `${it.progresso}%` }}
            />
          </span>
          <span className="plan-pct">{it.progresso}%</span>
        </span>
        {podeEditar ? (
          <span className="plan-actions">
            {it.tipo !== 'task' && (
              <button
                type="button"
                className="btn btn-sm btn-link"
                title={`Adicionar ${ROT_TIPO[PROXIMO[it.tipo]].toLowerCase()}`}
                aria-label={`Adicionar ${ROT_TIPO[PROXIMO[it.tipo]].toLowerCase()} em: ${it.titulo}`}
                data-acao="adicionar"
                onClick={() => abrir({ tipo: 'adicionar', id: it.id })}
              >
                <i className="bi bi-plus-circle" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-link"
              title="Editar"
              aria-label={`Editar: ${it.titulo}`}
              data-acao="editar"
              onClick={() => abrir({ tipo: 'editar', id: it.id })}
            >
              <i className="bi bi-pencil" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-link"
              title="Mover para cima"
              aria-label={`Mover para cima: ${it.titulo}`}
              data-acao="subir"
              aria-disabled={ocupado || undefined}
              onClick={() => mover('up')}
            >
              <i className="bi bi-arrow-up" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-link"
              title="Mover para baixo"
              aria-label={`Mover para baixo: ${it.titulo}`}
              data-acao="descer"
              aria-disabled={ocupado || undefined}
              onClick={() => mover('down')}
            >
              <i className="bi bi-arrow-down" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-link text-danger"
              title="Excluir"
              aria-label={`Excluir: ${it.titulo}`}
              aria-disabled={ocupado || undefined}
              onClick={excluir}
            >
              <i className="bi bi-trash" aria-hidden="true" />
            </button>
          </span>
        ) : (
          <span className="plan-actions">
            <button
              type="button"
              className="btn btn-sm btn-link"
              title="Detalhes"
              aria-label={`Detalhes: ${it.titulo}`}
              aria-expanded={aberto === 'detalhes'}
              onClick={() => abrir(aberto === 'detalhes' ? null : { tipo: 'detalhes', id: it.id })}
            >
              <i className="bi bi-eye" aria-hidden="true" />
            </button>
          </span>
        )}
      </div>
      <div className="plan-item-panel">
        {aberto === 'editar' && (
          <FormEditar
            item={it}
            usuarios={props.usuarios}
            ocupado={ocupado}
            cancelar={() => {
              focar(it.id, 'editar');
              abrir(null);
            }}
            enviar={async (dados) => {
              const ok = await escrever(
                () => api.put(`/planejamento/itens/${it.id}`, Planejamento.RespostaItens, dados),
                M.itemSalvo,
              );
              if (ok) {
                focar(it.id, 'editar');
                abrir(null);
              }
            }}
          />
        )}
        {aberto === 'adicionar' && (
          <FormAdicionar
            pai={it}
            ocupado={ocupado}
            cancelar={() => {
              focar(it.id, 'adicionar');
              abrir(null);
            }}
            enviar={async (tipo, titulo) => {
              const ok = await escrever(
                () =>
                  api.post(`/planejamento/planos/${planoId}/itens`, Planejamento.RespostaItens, {
                    paiId: it.id,
                    tipo,
                    titulo,
                  }),
                M.itemAdicionado,
              );
              if (ok) {
                focar(it.id, 'adicionar');
                abrir(null);
              }
            }}
          />
        )}
        {aberto === 'detalhes' && <Detalhes item={it} fechar={() => abrir(null)} />}
      </div>
      {filhos.length > 0 && (
        <ul className="plan-children list-unstyled mb-0" hidden={recolhido}>
          {filhos.map((k) => (
            <NoDaArvore key={k.id} {...props} item={k} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** O formulário de adicionar (addForm de plans.js): sob um pai, "Objetivo" não é oferecido. */
function FormAdicionar({
  pai,
  ocupado,
  cancelar,
  enviar,
}: {
  pai: Item | null;
  ocupado: boolean;
  cancelar: () => void;
  enviar: (tipo: string, titulo: string) => Promise<void>;
}) {
  const [tipo, setTipo] = useState<string>(pai ? PROXIMO[pai.tipo] : 'objective');
  const [titulo, setTitulo] = useState('');
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => campo.current?.focus(), []);
  const algo = useAlgoPorSalvar();
  const tipos = Planejamento.TipoItem.options.filter((k) => !pai || k !== 'objective');
  function submeter(e: FormEvent) {
    e.preventDefault();
    if (ocupado) return;
    // web1-01: outra pessoa entrou na tela depois de o formulário abrir — não envia.
    if (algo.outraPessoa()) {
      cancelar();
      return;
    }
    void enviar(tipo, titulo);
  }
  return (
    <form
      className="plan-add-form d-flex flex-wrap gap-2 align-items-center"
      onSubmit={submeter}
      onInput={algo.mexeu}
    >
      <select
        className="form-select form-select-sm w-auto"
        aria-label="Tipo do novo item"
        value={tipo}
        onChange={(e) => setTipo(e.target.value)}
      >
        {tipos.map((k) => (
          <option key={k} value={k}>
            {ROT_TIPO[k]}
          </option>
        ))}
      </select>
      <input
        ref={campo}
        className="form-control form-control-sm flex-grow-1"
        required
        maxLength={L.tituloItem}
        placeholder="Título do novo item (o quê)"
        aria-label="Título do novo item (o quê)"
        value={titulo}
        onChange={(e) => setTitulo(e.target.value)}
        style={{ minWidth: '12rem' }}
      />
      <button className="btn btn-sm btn-primary" aria-disabled={ocupado || undefined}>
        <i className="bi bi-plus-lg" aria-hidden="true" /> Adicionar
      </button>
      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={cancelar}>
        Cancelar
      </button>
    </form>
  );
}

/** O formulário 5W2H do item (editForm de plans.js, PL38). */
function FormEditar({
  item: it,
  usuarios,
  ocupado,
  cancelar,
  enviar,
}: {
  item: Item;
  usuarios: Planejamento.UsuarioAtivo[];
  ocupado: boolean;
  cancelar: () => void;
  enviar: (dados: Planejamento.ItemEntrada) => Promise<void>;
}) {
  const [v, setV] = useState({
    titulo: it.titulo,
    tipo: it.tipo,
    prioridade: it.prioridade,
    descricao: it.descricao,
    como: it.como,
    onde: it.onde,
    responsavelId: it.responsavelId ? String(it.responsavelId) : '',
    responsavelNome: it.responsavelNome,
    inicio: it.inicio ?? '',
    prazo: it.prazo ?? '',
    custo: it.custo === null ? '' : String(it.custo),
    status: it.status,
    progresso: it.progresso,
    indicador: it.indicador,
  });
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => campo.current?.focus(), []);
  const id = `it${it.id}`;
  const muda =
    <K extends keyof typeof v>(k: K) =>
    (e: { target: { value: string } }) =>
      setV((a) => ({ ...a, [k]: k === 'progresso' ? Number(e.target.value) : e.target.value }));
  const algo = useAlgoPorSalvar();
  function submeter(e: FormEvent) {
    e.preventDefault();
    if (ocupado) return;
    // web1-01: outra pessoa entrou na tela depois de o formulário abrir — não envia.
    if (algo.outraPessoa()) {
      cancelar();
      return;
    }
    void enviar({
      titulo: v.titulo,
      tipo: v.tipo,
      prioridade: v.prioridade,
      descricao: v.descricao,
      como: v.como,
      onde: v.onde,
      responsavelId: v.responsavelId ? Number(v.responsavelId) : null,
      responsavelNome: v.responsavelNome,
      inicio: v.inicio,
      prazo: v.prazo,
      custo: v.custo,
      status: v.status,
      progresso: v.progresso,
      indicador: v.indicador,
    });
  }
  return (
    <form
      className="plan-edit-form row g-2"
      onSubmit={submeter}
      onInput={algo.mexeu}
      aria-label={`Editar item: ${it.titulo}`}
    >
      <div className="col-md-8">
        <label className="form-label small mb-0" htmlFor={`${id}-titulo`}>
          O quê (título) *
        </label>
        <input
          ref={campo}
          id={`${id}-titulo`}
          className="form-control form-control-sm"
          required
          maxLength={L.tituloItem}
          value={v.titulo}
          onChange={muda('titulo')}
        />
      </div>
      <div className="col-md-2">
        <label className="form-label small mb-0" htmlFor={`${id}-tipo`}>
          Tipo
        </label>
        <select
          id={`${id}-tipo`}
          className="form-select form-select-sm"
          value={v.tipo}
          onChange={muda('tipo')}
        >
          {Planejamento.TipoItem.options.map((k) => (
            <option key={k} value={k}>
              {ROT_TIPO[k]}
            </option>
          ))}
        </select>
      </div>
      <div className="col-md-2">
        <label className="form-label small mb-0" htmlFor={`${id}-prio`}>
          Prioridade
        </label>
        <select
          id={`${id}-prio`}
          className="form-select form-select-sm"
          value={v.prioridade}
          onChange={muda('prioridade')}
        >
          {Planejamento.PrioridadeItem.options.map((k) => (
            <option key={k} value={k}>
              {ROT_PRIO[k]}
            </option>
          ))}
        </select>
      </div>
      <div className="col-md-6">
        <label className="form-label small mb-0" htmlFor={`${id}-porque`}>
          Por quê (justificativa)
        </label>
        <textarea
          id={`${id}-porque`}
          className="form-control form-control-sm"
          rows={2}
          value={v.descricao}
          onChange={muda('descricao')}
        />
      </div>
      <div className="col-md-6">
        <label className="form-label small mb-0" htmlFor={`${id}-como`}>
          Como (passos)
        </label>
        <textarea
          id={`${id}-como`}
          className="form-control form-control-sm"
          rows={2}
          value={v.como}
          onChange={muda('como')}
        />
      </div>
      <div className="col-md-4">
        <label className="form-label small mb-0" htmlFor={`${id}-onde`}>
          Onde
        </label>
        <input
          id={`${id}-onde`}
          className="form-control form-control-sm"
          maxLength={L.ondeItem}
          value={v.onde}
          onChange={muda('onde')}
        />
      </div>
      <div className="col-md-4">
        <label className="form-label small mb-0" htmlFor={`${id}-quem`}>
          Quem (usuário)
        </label>
        <select
          id={`${id}-quem`}
          className="form-select form-select-sm"
          value={v.responsavelId}
          onChange={muda('responsavelId')}
        >
          <option value="">— (nome livre abaixo)</option>
          {/* XPL38: o inativo só aparece no item em que está gravado */}
          {opcoesDoRegistro(usuarios, it.responsavelId).map((u) => (
            <option key={u.id} value={String(u.id)}>
              {rotuloDoUsuario(u)}
            </option>
          ))}
        </select>
      </div>
      <div className="col-md-4">
        <label className="form-label small mb-0" htmlFor={`${id}-nome`}>
          Quem (nome livre)
        </label>
        <input
          id={`${id}-nome`}
          className="form-control form-control-sm"
          maxLength={L.responsavelLivre}
          placeholder="se não for usuário do sistema"
          value={v.responsavelNome}
          onChange={muda('responsavelNome')}
        />
      </div>
      <div className="col-md-3">
        <label className="form-label small mb-0" htmlFor={`${id}-inicio`}>
          Início
        </label>
        <input
          id={`${id}-inicio`}
          type="date"
          className="form-control form-control-sm"
          value={v.inicio}
          onChange={muda('inicio')}
        />
      </div>
      <div className="col-md-3">
        <label className="form-label small mb-0" htmlFor={`${id}-prazo`}>
          Prazo
        </label>
        <input
          id={`${id}-prazo`}
          type="date"
          className="form-control form-control-sm"
          value={v.prazo}
          onChange={muda('prazo')}
        />
      </div>
      <div className="col-md-3">
        <label className="form-label small mb-0" htmlFor={`${id}-custo`}>
          Quanto custa (R$)
        </label>
        <input
          id={`${id}-custo`}
          type="number"
          step="0.01"
          min="0"
          className="form-control form-control-sm"
          value={v.custo}
          onChange={muda('custo')}
        />
      </div>
      <div className="col-md-3">
        <label className="form-label small mb-0" htmlFor={`${id}-status`}>
          Status
        </label>
        <select
          id={`${id}-status`}
          className="form-select form-select-sm"
          value={v.status}
          onChange={muda('status')}
        >
          {Planejamento.StatusItem.options.map((k) => (
            <option key={k} value={k}>
              {ROT_STATUS[k]}
            </option>
          ))}
        </select>
      </div>
      <div className="col-md-6">
        <label className="form-label small mb-0" htmlFor={`${id}-progresso`}>
          Progresso: <output htmlFor={`${id}-progresso`}>{v.progresso}</output>%
        </label>
        <input
          id={`${id}-progresso`}
          type="range"
          className="form-range"
          min={0}
          max={100}
          step={5}
          value={v.progresso}
          onChange={muda('progresso')}
        />
      </div>
      <div className="col-md-6">
        <label className="form-label small mb-0" htmlFor={`${id}-indicador`}>
          Indicador / evidência
        </label>
        <input
          id={`${id}-indicador`}
          className="form-control form-control-sm"
          maxLength={L.indicadorItem}
          value={v.indicador}
          onChange={muda('indicador')}
        />
      </div>
      <div className="col-12 d-flex gap-2 justify-content-end">
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={cancelar}>
          Cancelar
        </button>
        <button className="btn btn-sm btn-primary" aria-disabled={ocupado || undefined}>
          <i className="bi bi-check-lg me-1" aria-hidden="true" />
          Salvar
        </button>
      </div>
    </form>
  );
}

/** Os detalhes do item, só os campos preenchidos (showPanel de plans.js, PL39). */
function Detalhes({ item: it, fechar }: { item: Item; fechar: () => void }) {
  const linhas: [string, string][] = [
    ['Por quê', it.descricao],
    ['Onde', it.onde],
    ['Como', it.como],
    ['Quem', it.responsavelRotulo],
    ['Quando', [dataBr(it.inicio), dataBr(it.prazo)].filter(Boolean).join(' – ')],
    ['Quanto custa', it.custo === null ? '' : moeda(it.custo)],
    ['Indicador', it.indicador],
    ['Status', `${ROT_STATUS[it.status]} (${it.progresso}%)`],
    ['Prioridade', ROT_PRIO[it.prioridade]],
  ];
  return (
    <>
      <dl className="row small mb-0 plan-show">
        {linhas
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <Fragment key={k}>
              <dt className="col-sm-3">{k}</dt>
              <dd className="col-sm-9 mb-1" style={{ whiteSpace: 'pre-wrap' }}>
                {v}
              </dd>
            </Fragment>
          ))}
      </dl>
      <div className="text-end">
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={fechar}>
          Fechar
        </button>
      </div>
    </>
  );
}
