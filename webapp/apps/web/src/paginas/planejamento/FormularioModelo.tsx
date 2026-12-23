/**
 * Novo modelo e editar modelo — pages/templates.php:222-336 e o editor
 * estruturado de assets/planejamento/plans.js:272-517 (PL144 a PL147).
 *
 * À esquerda, tipo (fixo ao editar), nome, descrição, ícone (com a lista
 * sugerida e a prévia) e ordem; à direita, o editor do tipo: a árvore do
 * plano (objetivo → meta → ação → tarefa, com os detalhes 5W2H), as colunas
 * e as configurações do quadro, ou o JSON do diagrama ("Validar / formatar",
 * "Abrir no editor de diagramas" e a prévia da versão salva). Ao gravar, o
 * conteúdo vai como o texto JSON que o PHP montava no campo escondido.
 *
 * Diferença do PHP: um erro do servidor aparece no próprio formulário, sem
 * perder o que foi digitado (o PHP voltava ao formulário recarregado).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { svgDoDiagrama } from '@unificar/diagramas';
import { Planejamento } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { Cabecalho, L, M, SemPermissao, useAcaoComAviso, useAlgoPorSalvar, usePlanejamento } from './comum';
import { Miniatura } from './desenho';
import { enderecoDosModelos } from './ListaModelos';

type TipoModelo = Planejamento.TipoModelo;
const TIPOS = Planejamento.TipoModelo.options;

export function FormularioModelo() {
  const { id } = useParams();
  const edicao = id !== undefined;
  const { pode } = usePlanejamento();
  useTituloDaTela(edicao ? 'Editar modelo' : 'Novo modelo');
  const consulta = useQuery({
    queryKey: ['planejamento', 'modelo', id],
    queryFn: () => api.get(`/planejamento/modelos/${id}`, Planejamento.DetalheModeloResposta),
    enabled: edicao && pode('templates.edit'),
    retry: false,
  });
  if (!pode(edicao ? 'templates.edit' : 'templates.create')) return <SemPermissao />;
  if (edicao && consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return <VoltarComAviso tipo="erro" texto={M.modeloNaoEncontrado} para="/planejamento/modelos" />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  if (edicao && consulta.isPending) return <Carregando />;
  return <Formulario detalhe={edicao ? (consulta.data ?? null) : null} />;
}

// ---------------------------------------------------------------- estado dos editores

interface NoEdicao {
  k: number;
  kind: Planejamento.TipoItem;
  title: string;
  description: string;
  how_text: string;
  where_text: string;
  responsible_name: string;
  indicator: string;
  cost: string;
  priority: Planejamento.PrioridadeItem;
  aberto: boolean;
  children: NoEdicao[];
}

interface ColunaEdicao {
  k: number;
  name: string;
  color: string;
  wip_limit: number;
  is_done: boolean;
}

let proximaChave = 1;
const chave = () => proximaChave++;

function noVazio(kind: Planejamento.TipoItem): NoEdicao {
  return {
    k: chave(),
    kind,
    title: '',
    description: '',
    how_text: '',
    where_text: '',
    responsible_name: '',
    indicator: '',
    cost: '',
    priority: 'medium',
    aberto: false,
    children: [],
  };
}

function temDetalhes(n: Planejamento.NoModeloPlano): boolean {
  return !!(
    n.description ||
    n.how_text ||
    n.where_text ||
    n.indicator ||
    n.responsible_name ||
    n.cost ||
    (n.priority && n.priority !== 'medium')
  );
}

function paraEdicao(lista: Planejamento.NoModeloPlano[] | undefined): NoEdicao[] {
  return (lista ?? []).map((n) => ({
    k: chave(),
    kind: n.kind,
    title: n.title,
    description: n.description ?? '',
    how_text: n.how_text ?? '',
    where_text: n.where_text ?? '',
    responsible_name: n.responsible_name ?? '',
    indicator: n.indicator ?? '',
    cost: n.cost === undefined ? '' : String(n.cost),
    priority: n.priority ?? 'medium',
    aberto: temDetalhes(n),
    children: paraEdicao(n.children),
  }));
}

/** cleanItems (plans.js:378-392): sem título some; campos vazios e prioridade média saem. */
function limparItens(lista: NoEdicao[]): Planejamento.NoModeloPlano[] {
  const saida: Planejamento.NoModeloPlano[] = [];
  for (const n of lista) {
    if (!n.title.trim()) continue;
    const o: Planejamento.NoModeloPlano = { kind: n.kind, title: n.title.trim() };
    for (const f of ['description', 'how_text', 'where_text', 'responsible_name', 'indicator'] as const) {
      if (n[f].trim()) o[f] = n[f].trim();
    }
    if (n.priority !== 'medium') o.priority = n.priority;
    if (n.cost !== '' && !Number.isNaN(parseFloat(n.cost))) o.cost = parseFloat(n.cost);
    const filhos = limparItens(n.children);
    if (filhos.length) o.children = filhos;
    saida.push(o);
  }
  return saida;
}

/** Troca o nó no caminho (índices) por f(nó); f devolve null para excluir. */
function noCaminho(lista: NoEdicao[], caminho: number[], f: (n: NoEdicao) => NoEdicao | null): NoEdicao[] {
  const [i, ...resto] = caminho;
  return lista.flatMap((n, j) => {
    if (j !== i) return [n];
    if (resto.length === 0) {
      const novo = f(n);
      return novo ? [novo] : [];
    }
    return [{ ...n, children: noCaminho(n.children, resto, f) }];
  });
}

/** Troca a lista que contém o último índice do caminho (listAt do PHP). */
function listaDoCaminho(lista: NoEdicao[], caminho: number[], f: (l: NoEdicao[]) => NoEdicao[]): NoEdicao[] {
  if (caminho.length === 1) return f(lista);
  return noCaminho(lista, caminho.slice(0, -1), (pai) => ({ ...pai, children: f(pai.children) }));
}

function trocar<T>(l: T[], i: number, j: number): T[] {
  if (j < 0 || j >= l.length) return l;
  const c = [...l];
  [c[i], c[j]] = [c[j]!, c[i]!];
  return c;
}

/** O exemplo do JSON de diagrama para um modelo novo (templates.php:236-240), com 4 espaços. */
const EXEMPLO_DIAGRAMA = JSON.stringify(
  {
    v: 1,
    canvas: { w: 1400, h: 900, grid: 20 },
    nodes: [
      { id: 'n1', type: 'start', x: 560, y: 60, w: 180, h: 56, text: 'Início' },
      { id: 'n2', type: 'process', x: 540, y: 180, w: 220, h: 70, text: 'Etapa' },
      { id: 'n3', type: 'end', x: 560, y: 320, w: 180, h: 56, text: 'Fim' },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n2', to: 'n3' },
    ],
  },
  null,
  4,
);

function comoTexto(v: unknown): string {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
    ? String(v)
    : JSON.stringify(v);
}

/** validateDiagram (plans.js:465-489): confere a forma; o servidor normaliza o resto. */
function conferirDiagrama(
  texto: string,
): { ok: true; dados: { nodes: unknown[]; edges?: unknown[] } } | { ok: false; erro: string } {
  try {
    const d: unknown = JSON.parse(texto.trim());
    if (!d || typeof d !== 'object' || !Array.isArray((d as { nodes?: unknown }).nodes))
      throw new Error(M.modeloJsonSemNos);
    const obj = d as { nodes: unknown[]; edges?: unknown };
    if (obj.edges !== undefined && obj.edges !== null && !Array.isArray(obj.edges))
      throw new Error(M.modeloJsonArestasNaoLista);
    const ids = new Set<unknown>();
    obj.nodes.forEach((n, i) => {
      if (!n || typeof n !== 'object') throw new Error(M.modeloJsonNoInvalido(i + 1));
      const nid = (n as { id?: unknown }).id;
      if (nid) ids.add(nid);
    });
    ((obj.edges as unknown[] | undefined) ?? []).forEach((e, i) => {
      if (!e || typeof e !== 'object') throw new Error(M.modeloJsonConexaoInvalida(i + 1));
      const { from, to } = e as { from?: unknown; to?: unknown };
      if (from && !ids.has(from)) throw new Error(M.modeloJsonSemOrigem(i + 1, comoTexto(from)));
      if (to && !ids.has(to)) throw new Error(M.modeloJsonSemDestino(i + 1, comoTexto(to)));
    });
    return { ok: true, dados: obj as { nodes: unknown[]; edges?: unknown[] } };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------- formulário

function Formulario({ detalhe }: { detalhe: Planejamento.DetalheModeloResposta | null }) {
  const { pode } = usePlanejamento();
  const [params] = useSearchParams();
  const cliente = useQueryClient();
  const t = detalhe?.modelo ?? null;
  const pedido = params.get('tipo') ?? '';
  const [tipo, setTipo] = useState<TipoModelo>(
    t ? t.tipo : (TIPOS as readonly string[]).includes(pedido) ? (pedido as TipoModelo) : 'plan',
  );
  const [nome, setNome] = useState(t?.nome ?? '');
  const [descricao, setDescricao] = useState(t?.descricao ?? '');
  const [icone, setIcone] = useState(t?.icone ?? 'bi-clipboard2-check');
  const [ordem, setOrdem] = useState(String(t?.ordem ?? 0));
  const [erro, setErro] = useState<string | null>(null);
  const algo = useAlgoPorSalvar();
  const { executar, ocupado } = useAcaoComAviso(algo);

  // plano
  const plano = t?.tipo === 'plan' ? (detalhe?.conteudo as Planejamento.ConteudoModeloPlano) : null;
  const [tipoPlano, setTipoPlano] = useState<string>(plano?.kind ?? 'work_plan');
  const [itens, setItens] = useState<NoEdicao[]>(() => paraEdicao(plano?.items));
  const arvore = useRef<HTMLUListElement>(null);
  const focar = useRef<string | null>(null);
  useEffect(() => {
    if (focar.current === null) return;
    arvore.current
      ?.querySelector<HTMLInputElement>(`li[data-caminho="${focar.current}"] input[data-f="title"]`)
      ?.focus();
    focar.current = null;
  });

  // quadro
  const quadro =
    t?.tipo === 'board'
      ? (detalhe?.conteudo as Planejamento.ConteudoModeloQuadro)
      : {
          kind: 'kanban' as const,
          columns: Planejamento.COLUNAS_PADRAO_MODELO_QUADRO,
          labels: [],
          points: false,
        };
  const [tipoQuadro, setTipoQuadro] = useState<string>(quadro.kind);
  const [colunas, setColunas] = useState<ColunaEdicao[]>(() =>
    quadro.columns.map((c) => ({
      k: chave(),
      name: c.name,
      color: c.color ?? '#adb5bd',
      wip_limit: c.wip_limit ?? 0,
      is_done: !!c.is_done,
    })),
  );
  const [etiquetas, setEtiquetas] = useState(quadro.labels.join(', '));
  const [pontos, setPontos] = useState(quadro.points);
  const [sprint, setSprint] = useState(String(('sprint_days' in quadro ? quadro.sprint_days : 0) ?? 0));
  const tabelaColunas = useRef<HTMLTableSectionElement>(null);
  const focarColuna = useRef(false);
  useEffect(() => {
    if (!focarColuna.current) return;
    tabelaColunas.current?.querySelector<HTMLInputElement>('tr:last-child input[data-f="name"]')?.focus();
    focarColuna.current = false;
  });

  // diagrama
  const conteudoDiagrama = t?.tipo === 'diagram' ? detalhe?.conteudo : null;
  const [json, setJson] = useState(
    conteudoDiagrama ? JSON.stringify(conteudoDiagrama, null, 4) : EXEMPLO_DIAGRAMA,
  );
  const [infoJson, setInfoJson] = useState<{ ok: boolean; texto: string } | null>(null);
  const previa =
    t?.tipo === 'diagram' ? svgDoDiagrama(conteudoDiagrama ?? {}, { thumb: true, id: 'tplprev' }) : null;

  function validarJson(formatar: boolean): boolean {
    const r = conferirDiagrama(json);
    if (!r.ok) {
      setInfoJson({ ok: false, texto: `Erro: ${r.erro}` });
      return false;
    }
    if (formatar) setJson(JSON.stringify(r.dados, null, 2));
    setInfoJson({ ok: true, texto: M.modeloJsonValido(r.dados.nodes.length, (r.dados.edges ?? []).length) });
    return true;
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    let conteudo: string;
    if (tipo === 'plan') {
      const limpos = limparItens(itens);
      if (!limpos.length) {
        window.alert(M.modeloPlanoSemTitulo);
        return;
      }
      conteudo = JSON.stringify({ kind: tipoPlano, items: limpos });
    } else if (tipo === 'board') {
      const cols = colunas
        .filter((c) => c.name.trim())
        .map((c) => ({
          name: c.name.trim(),
          color: c.color,
          wip_limit: c.wip_limit || 0,
          is_done: c.is_done ? 1 : 0,
        }));
      if (!cols.length) {
        window.alert(M.modeloQuadroSemColunas);
        return;
      }
      conteudo = JSON.stringify({
        kind: tipoQuadro,
        columns: cols,
        labels: etiquetas
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        points: pontos,
        sprint_days: parseInt(sprint, 10) || 0,
      });
    } else {
      if (!validarJson(false)) return;
      conteudo = json;
    }
    setErro(null);
    const corpo = { tipo, nome, descricao, icone, ordem, conteudo };
    void executar(
      async () => {
        const r = t
          ? await api.put(`/planejamento/modelos/${t.id}`, Planejamento.CriadoResposta, corpo)
          : await api.post('/planejamento/modelos', Planejamento.CriadoResposta, corpo);
        await cliente.invalidateQueries({ queryKey: ['planejamento'] });
        return r;
      },
      enderecoDosModelos(tipo, false),
      setErro,
    );
  }

  return (
    <>
      <Cabecalho
        icone="bi-grid-1x2"
        titulo={
          <>
            {t ? 'Editar modelo' : 'Novo modelo'}
            {t?.sistema && (
              <>
                {' '}
                <span className="badge text-bg-info fw-normal">modelo do sistema</span>
              </>
            )}
          </>
        }
      >
        <Link className="btn btn-outline-secondary btn-sm" to={enderecoDosModelos(tipo, false)}>
          Voltar
        </Link>
      </Cabecalho>
      {erro && (
        <div className="alert alert-danger" role="alert">
          {erro}
        </div>
      )}
      <form className="row g-3" onSubmit={enviar} onInput={algo.mexeu}>
        <div className="col-12 col-xl-4">
          <div className="card">
            <div className="card-body row g-3">
              <div className="col-12">
                <label className="form-label" htmlFor="tplKind">
                  Tipo
                </label>
                {t ? (
                  <input
                    id="tplKind"
                    className="form-control"
                    value={Planejamento.ROTULOS_TIPO_MODELO[tipo]}
                    disabled
                  />
                ) : (
                  <select
                    className="form-select"
                    id="tplKind"
                    value={tipo}
                    onChange={(e) => setTipo(e.target.value as TipoModelo)}
                  >
                    {TIPOS.map((k) => (
                      <option key={k} value={k}>
                        {Planejamento.ROTULOS_TIPO_MODELO[k]}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="tplName">
                  Nome *
                </label>
                <input
                  className="form-control"
                  id="tplName"
                  required
                  maxLength={L.nomeModelo}
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                />
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="tplDesc">
                  Descrição
                </label>
                <textarea
                  className="form-control"
                  id="tplDesc"
                  rows={3}
                  maxLength={L.descricaoModelo}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                />
              </div>
              <div className="col-8">
                <label className="form-label" htmlFor="tplIcon">
                  Ícone (Bootstrap Icons)
                </label>
                <div className="input-group">
                  <span className="input-group-text">
                    <i
                      className={`bi ${icone.replace(/[^a-z0-9-]/g, '')}`}
                      id="tplIconPreview"
                      aria-hidden="true"
                    />
                  </span>
                  <input
                    className="form-control"
                    id="tplIcon"
                    list="tplIcons"
                    maxLength={60}
                    pattern="bi-[a-z0-9\-]+"
                    placeholder="bi-..."
                    value={icone}
                    onChange={(e) => setIcone(e.target.value)}
                  />
                </div>
                <datalist id="tplIcons">
                  {Planejamento.ICONES_SUGERIDOS.map((ic) => (
                    <option key={ic} value={ic} />
                  ))}
                </datalist>
              </div>
              <div className="col-4">
                <label className="form-label" htmlFor="tplOrder">
                  Ordem
                </label>
                <input
                  type="number"
                  className="form-control"
                  id="tplOrder"
                  value={ordem}
                  onChange={(e) => setOrdem(e.target.value)}
                />
              </div>
              <div className="col-12">
                <button className="btn btn-primary w-100" disabled={ocupado}>
                  <i className="bi bi-check-lg me-1" aria-hidden="true" />
                  {t ? 'Salvar modelo' : 'Criar modelo'}
                </button>
              </div>
            </div>
          </div>
        </div>
        <div className="col-12 col-xl-8">
          {tipo === 'plan' && (
            <div className="card plan-tpl-editor" data-kind="plan">
              <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                <span>
                  <i className="bi bi-diagram-2 me-1" aria-hidden="true" />
                  Árvore de itens do plano
                </span>
                <div className="d-flex gap-2 align-items-center">
                  <label className="small mb-0" htmlFor="tplPlanKind">
                    Tipo de plano
                  </label>
                  <select
                    className="form-select form-select-sm w-auto"
                    id="tplPlanKind"
                    value={tipoPlano}
                    onChange={(e) => setTipoPlano(e.target.value)}
                  >
                    {Planejamento.TipoPlano.options.map((k) => (
                      <option key={k} value={k}>
                        {Planejamento.ROTULOS_TIPO_PLANO[k]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      focar.current = String(itens.length);
                      setItens([...itens, noVazio('objective')]);
                    }}
                  >
                    <i className="bi bi-plus-lg" aria-hidden="true" /> Objetivo
                  </button>
                </div>
              </div>
              <div className="card-body">
                <div className="form-text mb-2">
                  Objetivo → meta → ação → tarefa. Clique em &quot;detalhes&quot; para preencher os campos
                  5W2H sugeridos (por quê, como, onde, indicador).
                </div>
                <ul className="plan-tpl-tree" ref={arvore}>
                  {itens.length === 0 ? (
                    <li className="text-muted small">
                      Nenhum item. Clique em &quot;Objetivo&quot; para começar.
                    </li>
                  ) : (
                    <NosDoModelo
                      lista={itens}
                      base={[]}
                      mudar={(caminho, f) => setItens((l) => noCaminho(l, caminho, f))}
                      mudarLista={(caminho, f) => setItens((l) => listaDoCaminho(l, caminho, f))}
                      focar={(p) => (focar.current = p)}
                    />
                  )}
                </ul>
              </div>
            </div>
          )}
          {tipo === 'board' && (
            <div className="card plan-tpl-editor" data-kind="board">
              <div className="card-header">
                <i className="bi bi-layout-three-columns me-1" aria-hidden="true" />
                Colunas e configurações do quadro
              </div>
              <div className="card-body">
                <div className="table-responsive">
                  <table className="table table-sm align-middle mb-2" id="tplBoardCols">
                    <thead>
                      <tr>
                        <th>Coluna</th>
                        <th style={{ width: '70px' }}>Cor</th>
                        <th style={{ width: '90px' }}>WIP</th>
                        <th className="text-center" style={{ width: '90px' }}>
                          Concluída
                        </th>
                        <th style={{ width: '110px' }}>
                          <span className="visually-hidden">Operações</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody ref={tabelaColunas}>
                      {colunas.length === 0 && (
                        <tr>
                          <td colSpan={5} className="text-muted small">
                            Nenhuma coluna.
                          </td>
                        </tr>
                      )}
                      {colunas.map((c, i) => {
                        const mudar = (p: Partial<ColunaEdicao>) =>
                          setColunas((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));
                        const rotulo = c.name || `coluna ${i + 1}`;
                        return (
                          <tr key={c.k}>
                            <td>
                              <input
                                className="form-control form-control-sm"
                                data-f="name"
                                maxLength={L.nomeColuna}
                                placeholder="Nome da coluna"
                                aria-label={`Nome da coluna ${i + 1}`}
                                required
                                value={c.name}
                                onChange={(e) => mudar({ name: e.target.value })}
                              />
                            </td>
                            <td>
                              <input
                                type="color"
                                className="form-control form-control-color form-control-sm"
                                aria-label={`Cor: ${rotulo}`}
                                value={c.color}
                                onChange={(e) => mudar({ color: e.target.value })}
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                min={0}
                                max={L.wipMax}
                                className="form-control form-control-sm"
                                title="Limite WIP (0 = sem limite)"
                                aria-label={`Limite WIP (0 = sem limite): ${rotulo}`}
                                value={c.wip_limit}
                                onChange={(e) => mudar({ wip_limit: parseInt(e.target.value, 10) || 0 })}
                              />
                            </td>
                            <td className="text-center">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                aria-label={`Concluída: ${rotulo}`}
                                checked={c.is_done}
                                onChange={(e) => mudar({ is_done: e.target.checked })}
                              />
                            </td>
                            <td className="text-end text-nowrap">
                              <span className="btn-group btn-group-sm">
                                <button
                                  type="button"
                                  className="btn btn-outline-secondary"
                                  aria-label={`Mover para cima: ${rotulo}`}
                                  onClick={() => setColunas((l) => trocar(l, i, i - 1))}
                                >
                                  <i className="bi bi-arrow-up" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline-secondary"
                                  aria-label={`Mover para baixo: ${rotulo}`}
                                  onClick={() => setColunas((l) => trocar(l, i, i + 1))}
                                >
                                  <i className="bi bi-arrow-down" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline-danger"
                                  aria-label={`Excluir: ${rotulo}`}
                                  onClick={() => setColunas((l) => l.filter((_, j) => j !== i))}
                                >
                                  <i className="bi bi-trash" aria-hidden="true" />
                                </button>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary mb-3"
                  onClick={() => {
                    focarColuna.current = true;
                    setColunas((l) => [
                      ...l,
                      { k: chave(), name: '', color: '#0d6efd', wip_limit: 0, is_done: false },
                    ]);
                  }}
                >
                  <i className="bi bi-plus-lg" aria-hidden="true" /> Coluna
                </button>
                <div className="row g-2">
                  <div className="col-md-4">
                    <label className="form-label small mb-0" htmlFor="tplBoardKind">
                      Tipo de quadro
                    </label>
                    <select
                      className="form-select form-select-sm"
                      id="tplBoardKind"
                      value={tipoQuadro}
                      onChange={(e) => setTipoQuadro(e.target.value)}
                    >
                      {Planejamento.TipoQuadro.options.map((k) => (
                        <option key={k} value={k}>
                          {Planejamento.ROTULOS_TIPO_QUADRO[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-8">
                    <label className="form-label small mb-0" htmlFor="tplBoardLabels">
                      Etiquetas (separadas por vírgula)
                    </label>
                    <input
                      className="form-control form-control-sm"
                      id="tplBoardLabels"
                      value={etiquetas}
                      onChange={(e) => setEtiquetas(e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <div className="form-check form-switch mt-3">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id="tplBoardPoints"
                        checked={pontos}
                        onChange={(e) => setPontos(e.target.checked)}
                      />
                      <label className="form-check-label" htmlFor="tplBoardPoints">
                        Usar pontos (story points)
                      </label>
                    </div>
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small mb-0" htmlFor="tplBoardSprint">
                      Duração da sprint (dias, 0 = sem sprint)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={L.sprintDiasMax}
                      className="form-control form-control-sm"
                      id="tplBoardSprint"
                      value={sprint}
                      onChange={(e) => setSprint(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
          {tipo === 'diagram' && (
            <div className="card plan-tpl-editor" data-kind="diagram">
              <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                <span>
                  <i className="bi bi-diagram-3 me-1" aria-hidden="true" />
                  JSON do diagrama
                </span>
                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    onClick={() => validarJson(true)}
                  >
                    <i className="bi bi-check2-circle" aria-hidden="true" /> Validar / formatar
                  </button>
                  {t && pode('diagrams.create') && (
                    <Link
                      className="btn btn-sm btn-outline-primary"
                      to={`/planejamento/diagramas/novo?modelo=${t.id}`}
                    >
                      <i className="bi bi-pencil-square me-1" aria-hidden="true" />
                      Abrir no editor de diagramas
                    </Link>
                  )}
                </div>
              </div>
              <div className="card-body">
                <div className="form-text mb-2" id="tplDiagAjuda">
                  Formato:{' '}
                  <code>
                    {
                      '{"v":1,"canvas":{"w","h","grid"},"nodes":[{"id","type","x","y","w","h","text"}],"edges":[{"id","from","to","label"}]}'
                    }
                  </code>
                  . Tipos de nó: start, end, process, decision, lane, note, ...{' '}
                  {t
                    ? 'Para desenhar visualmente, abra no editor de diagramas e use "Salvar como modelo".'
                    : 'Depois de criar, você poderá abrir o modelo no editor visual de diagramas.'}
                </div>
                <textarea
                  className={`form-control font-monospace${infoJson && !infoJson.ok ? ' is-invalid' : ''}`}
                  id="tplDiagJson"
                  rows={18}
                  spellCheck={false}
                  aria-label="JSON do diagrama"
                  aria-describedby="tplDiagAjuda tplDiagInfo"
                  value={json}
                  onChange={(e) => setJson(e.target.value)}
                />
                <div
                  className={`small mt-1${infoJson ? (infoJson.ok ? ' text-success' : ' text-danger') : ''}`}
                  id="tplDiagInfo"
                  role="status"
                >
                  {infoJson?.texto}
                </div>
                {previa && (
                  <div className="mt-2">
                    <div className="small text-muted mb-1">Pré-visualização (última versão salva)</div>
                    <div className="plan-tpl-thumb" style={{ height: '220px' }}>
                      <Miniatura svg={previa} rotulo="Pré-visualização do modelo" />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------- árvore do plano

function NosDoModelo({
  lista,
  base,
  mudar,
  mudarLista,
  focar,
}: {
  lista: NoEdicao[];
  base: number[];
  mudar: (caminho: number[], f: (n: NoEdicao) => NoEdicao | null) => void;
  mudarLista: (caminho: number[], f: (l: NoEdicao[]) => NoEdicao[]) => void;
  focar: (caminho: string) => void;
}) {
  return (
    <>
      {lista.map((n, i) => {
        const caminho = [...base, i];
        const p = caminho.join('.');
        const campo = (f: keyof NoEdicao) => (v: string) => mudar(caminho, (x) => ({ ...x, [f]: v }));
        const rotulo = n.title || Planejamento.ROTULOS_TIPO_ITEM[n.kind];
        return (
          <li key={n.k} data-caminho={p}>
            <div className="plan-tpl-node">
              <select
                className="form-select form-select-sm w-auto"
                aria-label={`Tipo: ${rotulo}`}
                value={n.kind}
                onChange={(e) => campo('kind')(e.target.value)}
              >
                {Planejamento.TipoItem.options.map((k) => (
                  <option key={k} value={k}>
                    {Planejamento.ROTULOS_TIPO_ITEM[k]}
                  </option>
                ))}
              </select>
              <input
                className="form-control form-control-sm plan-tpl-titulo"
                data-f="title"
                maxLength={L.tituloItem}
                placeholder="Título (o quê)"
                aria-label={`Título (o quê) — ${Planejamento.ROTULOS_TIPO_ITEM[n.kind]}`}
                required
                value={n.title}
                onChange={(e) => campo('title')(e.target.value)}
              />
              <span className="btn-group btn-group-sm">
                {n.kind !== 'task' && (
                  <button
                    type="button"
                    className="btn btn-outline-primary"
                    title="Adicionar subitem"
                    aria-label={`Adicionar subitem: ${rotulo}`}
                    onClick={() => {
                      focar(`${p}.${n.children.length}`);
                      mudar(caminho, (x) => ({
                        ...x,
                        children: [...x.children, noVazio(Planejamento.PROXIMO_TIPO[x.kind] ?? 'action')],
                      }));
                    }}
                  >
                    <i className="bi bi-plus-lg" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  title="Mover para cima"
                  aria-label={`Mover para cima: ${rotulo}`}
                  onClick={() => mudarLista(caminho, (l) => trocar(l, i, i - 1))}
                >
                  <i className="bi bi-arrow-up" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  title="Mover para baixo"
                  aria-label={`Mover para baixo: ${rotulo}`}
                  onClick={() => mudarLista(caminho, (l) => trocar(l, i, i + 1))}
                >
                  <i className="bi bi-arrow-down" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-outline-danger"
                  title="Excluir"
                  aria-label={`Excluir: ${rotulo}`}
                  onClick={() => {
                    if (!n.title || window.confirm(M.confirmarExcluirItemModelo(n.title)))
                      mudar(caminho, () => null);
                  }}
                >
                  <i className="bi bi-trash" aria-hidden="true" />
                </button>
              </span>
              <details
                open={n.aberto}
                onToggle={(e) => {
                  const aberto = e.currentTarget.open;
                  if (aberto !== n.aberto) mudar(caminho, (x) => ({ ...x, aberto }));
                }}
              >
                <summary className="small text-muted">detalhes 5W2H</summary>
                <div>
                  {(
                    [
                      ['description', 'Por quê (justificativa)', undefined],
                      ['how_text', 'Como (passos)', undefined],
                      ['where_text', 'Onde', L.ondeItem],
                      ['responsible_name', 'Quem (sugestão de responsável)', L.responsavelLivre],
                      ['indicator', 'Indicador / evidência', L.indicadorItem],
                    ] as const
                  ).map(([f, rot, max]) => (
                    <input
                      key={f}
                      className="form-control form-control-sm"
                      placeholder={rot}
                      aria-label={rot}
                      maxLength={max}
                      value={n[f]}
                      onChange={(e) => campo(f)(e.target.value)}
                    />
                  ))}
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    className="form-control form-control-sm"
                    placeholder="Quanto custa (R$)"
                    aria-label="Quanto custa (R$)"
                    value={n.cost}
                    onChange={(e) => campo('cost')(e.target.value)}
                  />
                  <select
                    className="form-select form-select-sm"
                    aria-label="Prioridade"
                    value={n.priority}
                    onChange={(e) => campo('priority')(e.target.value)}
                  >
                    {Planejamento.PrioridadeItem.options.map((k) => (
                      <option key={k} value={k}>
                        {Planejamento.ROTULOS_PRIORIDADE_ITEM[k]}
                      </option>
                    ))}
                  </select>
                </div>
              </details>
            </div>
            {n.children.length > 0 && (
              <ul>
                <NosDoModelo
                  lista={n.children}
                  base={caminho}
                  mudar={mudar}
                  mudarLista={mudarLista}
                  focar={focar}
                />
              </ul>
            )}
          </li>
        );
      })}
    </>
  );
}
