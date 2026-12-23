/**
 * Cadastro e edição de indicador — M/views/indicators/form.php (DI21–DI33):
 * informações, variáveis (medidas coletadas), fórmula com o "Testar
 * fórmula", meta, tipo de gráfico, benchmark e acreditação. Com
 * ?modelo=<slug>, vem preenchido pelo modelo ("Template carregado: ...").
 *
 * O testador usa o MESMO motor de fórmulas da API (packages/shared,
 * documentos/formula.ts — DI59): mostra primeiro o que o "Criar" vai dizer
 * da fórmula e depois o valor que o lançamento vai gravar.
 *
 * Divergências do app (docs/porte-documentos-parte2.md, §4): a recusa do
 * servidor deixa na tela o que foi preenchido (DI23); remover uma variável
 * que tem valores lançados pede confirmação antes (XI6); o setor gravado
 * que ficou inativo aparece marcado "(inativo)" e é mantido (XI4); a
 * periodicidade legada aparece "(legado)" e pode ser mantida (XI5).
 */
import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos, trimPhp } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisarDocumentos, VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { registrarAlteracoes } from '../../sessao';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, M, PaginaDeErroDoModulo, useDocumentos } from './comum';
import { aoTrocarFocoNestaAba } from './SeletorDeSetor';
import { CHAVE_IND, MI, rotuloPeriodicidade } from './indicadoresComum';

type Campos = Required<Documentos.DadosFormularioIndicador['campos']>;

interface Variavel {
  chave: number;
  codigo: string;
  rotulo: string;
  unidade: string;
}

let proximaChave = 1;
const novaVariavel = (v?: Partial<Variavel>): Variavel => ({
  chave: proximaChave++,
  codigo: v?.codigo ?? '',
  rotulo: v?.rotulo ?? '',
  unidade: v?.unidade ?? '',
});

const CATEGORIAS_SUGERIDAS = [
  'Qualidade',
  'Segurança do Paciente',
  'Controle de Infecção',
  'Satisfação',
  'Produção',
  'Outros',
];

export function IndicadorFormulario() {
  const { pode } = useDocumentos();
  const params = useParams();
  const [busca] = useSearchParams();
  const id = params.id === undefined ? null : Number(params.id);
  const editando = id !== null;
  const valido = !editando || (Number.isInteger(id) && id > 0);
  const modelo = busca.get('modelo') ?? '';
  const permitido = editando ? pode('indicators.edit') : pode('indicators.create');
  useTituloDaTela(editando ? 'Editar Indicador' : 'Novo Indicador');

  const consulta = useQuery({
    queryKey: [...CHAVE_IND, 'formulario', id ?? 'novo', modelo],
    queryFn: () =>
      editando
        ? api.get(`/documentos/indicadores/${id}/formulario`, Documentos.DadosFormularioIndicador)
        : api.get(
            `/documentos/indicadores/formulario${modelo ? `?modelo=${encodeURIComponent(modelo)}` : ''}`,
            Documentos.DadosFormularioIndicador,
          ),
    enabled: valido && permitido,
    retry: false,
    // O formulário não muda sozinho enquanto a pessoa digita.
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    gcTime: 0,
  });

  if (!permitido) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;
  if (!valido || (consulta.error instanceof ErroDaApi && consulta.error.status === 404)) {
    return (
      <VoltarComAviso
        documentos
        tipo="erro"
        texto={MI.indicadorNaoEncontrado}
        para="/documentos/indicadores"
      />
    );
  }
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  if (consulta.isPending) return <Carregando />;
  return <Formulario dados={consulta.data} />;
}

/** O que o "Testar fórmula" mostra (evaluateFormula do form.php). */
type Teste =
  { tipo: 'vazio' } | { tipo: 'erro'; texto: string } | { tipo: 'falta' } | { tipo: 'ok'; valor: number };

function testar(formula: string, codigos: string[], valores: Record<string, string>): Teste {
  const expr = trimPhp(formula);
  if (!expr) return { tipo: 'vazio' };
  const vars: Record<string, number> = Object.create(null) as Record<string, number>;
  let todos = true;
  for (const c of codigos) {
    const v = Number.parseFloat(valores[c] ?? '');
    if (Number.isNaN(v)) todos = false;
    vars[c] = v;
  }
  const invalida = Documentos.validarFormula(expr, codigos);
  if (invalida !== null) return { tipo: 'erro', texto: invalida };
  if (!todos) return { tipo: 'falta' };
  try {
    return { tipo: 'ok', valor: Documentos.avaliarFormula(expr, vars) };
  } catch (e) {
    return { tipo: 'erro', texto: e instanceof Error ? e.message : String(e) };
  }
}

function Formulario({ dados }: { dados: Documentos.DadosFormularioIndicador }) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const editando = dados.id !== null;
  const c0 = dados.campos as Campos;
  const [campos, setCampos] = useState<Campos>({ ...c0, casas: c0.casas ?? '2' });
  const [setorId, setSetorId] = useState(dados.setorSugerido ? String(dados.setorSugerido) : '');
  const [variaveis, setVariaveis] = useState<Variavel[]>(() =>
    c0.variaveis.length > 0 ? c0.variaveis.map((v) => novaVariavel(v)) : [novaVariavel()],
  );
  const [valoresTeste, setValoresTeste] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const tocado = useRef(false);
  const setorEscolhido = useRef(false);
  const idBase = useId();

  useEffect(() => registrarAlteracoes(() => tocado.current), []);
  // "Template carregado: ..." (DI21): o aviso info do topo, uma vez.
  useEffect(() => {
    if (dados.aviso) avisarDocumentos('info', dados.aviso);
  }, [dados.aviso]);
  // fid-07 da parte 1: no novo, o setor acompanha a troca do foco feita nesta aba.
  useEffect(() => {
    if (editando) return;
    return aoTrocarFocoNestaAba((foco) => {
      if (setorEscolhido.current) return;
      if (foco === 0) setSetorId('');
      else if (dados.setores.some((s) => s.id === foco)) setSetorId(String(foco));
    });
  }, [editando, dados.setores]);

  function mudar<K extends keyof Campos>(k: K, v: Campos[K]) {
    tocado.current = true;
    setCampos((c) => ({ ...c, [k]: v }));
  }
  function mudarVariavel(chave: number, k: 'codigo' | 'rotulo' | 'unidade', v: string) {
    tocado.current = true;
    setVariaveis((vs) => vs.map((x) => (x.chave === chave ? { ...x, [k]: v } : x)));
  }

  const codigos = variaveis.map((v) => trimPhp(v.codigo)).filter((c) => c !== '');
  const teste = testar(campos.formula, codigos, valoresTeste);

  async function salvar(e: FormEvent, confirmarRemocao = false) {
    e.preventDefault();
    if (salvando) return;
    setSalvando(true);
    const corpo: Documentos.CamposIndicador = {
      ...campos,
      setorId,
      variaveis: variaveis.map((v) => ({ codigo: v.codigo, rotulo: v.rotulo, unidade: v.unidade })),
      confirmarRemocaoDeVariaveis: confirmarRemocao,
    };
    try {
      const r = editando
        ? await api.put(`/documentos/indicadores/${dados.id}`, Documentos.GravacaoIndicadorResposta, corpo)
        : await api.post('/documentos/indicadores', Documentos.GravacaoIndicadorResposta, corpo);
      tocado.current = false;
      const destino = `/documentos/indicadores/${r.id}`;
      avisarDocumentos('sucesso', r.mensagem, destino);
      await cliente.invalidateQueries({ queryKey: CHAVE });
      await navegar(destino);
    } catch (falha) {
      setSalvando(false);
      if (falha instanceof ErroDaApi && falha.codigo === 'variaveis_com_valores') {
        // XI6: o PHP apagava os valores sem avisar.
        if (window.confirm(`${falha.message}\n\nContinuar e atualizar o indicador?`)) {
          await salvar(e, true);
        }
        return;
      }
      if (falha instanceof ErroDaApi && falha.status === 404) {
        avisarDocumentos('erro', falha.message, '/documentos/indicadores');
        await navegar('/documentos/indicadores');
        return;
      }
      // DI23 / XI16: o que foi preenchido continua na tela.
      avisarDocumentos(
        'erro',
        falha instanceof ErroDaApi ? falha.message : editando ? MI.erroAtualizar : MI.erroCriar,
      );
      window.scrollTo(0, 0);
    }
  }

  const id = (s: string) => `${idBase}-${s}`;
  const legada = dados.periodicidadeLegada;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className={`bi ${editando ? 'bi-pencil' : 'bi-plus-circle'} me-2`} aria-hidden="true" />
          {editando ? 'Editar Indicador' : 'Novo Indicador'}
        </h1>
        <div className="d-flex gap-2">
          <Link to="/documentos/indicadores" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" />
            Voltar
          </Link>
        </div>
      </div>

      <form onSubmit={(e) => void salvar(e)} aria-label={editando ? 'Editar Indicador' : 'Novo Indicador'}>
        <div className="row g-3">
          {/* Coluna esquerda: dados básicos + variáveis + fórmula */}
          <div className="col-lg-7">
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <h2 className="h6 mb-0 fw-semibold">
                  <i className="bi bi-info-circle me-1" aria-hidden="true" />
                  Informações
                </h2>
              </div>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-8">
                    <label className="form-label required" htmlFor={id('nome')}>
                      Nome
                    </label>
                    <input
                      id={id('nome')}
                      type="text"
                      className="form-control"
                      required
                      placeholder="Ex: Taxa de infecção hospitalar"
                      value={campos.nome}
                      onChange={(e) => mudar('nome', e.target.value)}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label required" htmlFor={id('periodicidade')}>
                      Periodicidade
                    </label>
                    <select
                      id={id('periodicidade')}
                      className="form-select"
                      required
                      value={campos.periodicidade}
                      onChange={(e) => mudar('periodicidade', e.target.value)}
                    >
                      <option value="daily">Diário</option>
                      <option value="monthly">Mensal</option>
                      <option value="yearly">Anual</option>
                      {legada && <option value={legada}>{rotuloPeriodicidade(legada)} (legado)</option>}
                    </select>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor={id('categoria')}>
                      Categoria
                    </label>
                    <input
                      id={id('categoria')}
                      type="text"
                      className="form-control"
                      placeholder="Ex: Qualidade, Segurança"
                      list={id('categorias')}
                      value={campos.categoria}
                      onChange={(e) => mudar('categoria', e.target.value)}
                    />
                    <datalist id={id('categorias')}>
                      {CATEGORIAS_SUGERIDAS.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor={id('unidade')}>
                      Unidade
                    </label>
                    <input
                      id={id('unidade')}
                      type="text"
                      className="form-control"
                      placeholder="%, dias, casos..."
                      value={campos.unidade}
                      onChange={(e) => mudar('unidade', e.target.value)}
                    />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label" htmlFor={id('casas')}>
                      Casas decimais
                    </label>
                    <input
                      id={id('casas')}
                      type="number"
                      className="form-control"
                      min={0}
                      max={6}
                      value={campos.casas}
                      onChange={(e) => mudar('casas', e.target.value)}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor={id('setor')}>
                      Setor
                    </label>
                    <select
                      id={id('setor')}
                      className="form-select"
                      value={setorId}
                      aria-describedby={id('setor-dica')}
                      onChange={(e) => {
                        tocado.current = true;
                        setorEscolhido.current = true;
                        setSetorId(e.target.value);
                      }}
                    >
                      <option value="">— Sem setor —</option>
                      {dados.setores.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.nome}
                          {s.codigo ? ` (${s.codigo})` : ''}
                          {s.inativo ? ' (inativo)' : ''}
                        </option>
                      ))}
                    </select>
                    <small className="text-muted" id={id('setor-dica')}>
                      Usado pelo seletor &quot;Setor em foco&quot; e pelos planos de ação.
                    </small>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor={id('responsavel')}>
                      Responsável
                    </label>
                    <select
                      id={id('responsavel')}
                      className="form-select"
                      value={campos.responsavelId}
                      onChange={(e) => mudar('responsavelId', e.target.value)}
                    >
                      <option value="">— Não definido —</option>
                      {dados.responsaveis.map((u) => (
                        <option key={u.id} value={String(u.id)}>
                          {u.inativo ? `${u.nome} (inativo)` : u.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor={id('descricao')}>
                      Descrição
                    </label>
                    <textarea
                      id={id('descricao')}
                      className="form-control"
                      rows={2}
                      placeholder="O que mede, metodologia, fonte de dados..."
                      value={campos.descricao}
                      onChange={(e) => mudar('descricao', e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center gap-2">
                <h2 className="h6 mb-0 fw-semibold">
                  <i className="bi bi-box me-1" aria-hidden="true" />
                  Variáveis (medidas coletadas)
                </h2>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary"
                  onClick={() => {
                    tocado.current = true;
                    setVariaveis((vs) => [...vs, novaVariavel()]);
                  }}
                >
                  <i className="bi bi-plus-lg me-1" aria-hidden="true" />
                  Adicionar
                </button>
              </div>
              <div className="card-body">
                <p className="small text-muted mb-3">
                  Defina as <strong>medidas brutas</strong> coletadas a cada lançamento. Exemplo:{' '}
                  <em>numerador (casos) e denominador (total)</em>. Use códigos curtos (<code>a</code>,{' '}
                  <code>b</code>, <code>num</code>, <code>den</code>) para referenciá-los na fórmula.
                </p>
                <div>
                  {variaveis.map((v, i) => (
                    <div className="row g-2 mb-2 align-items-end var-row" key={v.chave}>
                      <div className="col-4 col-md-2">
                        <label className="form-label" htmlFor={id(`var-${v.chave}-codigo`)}>
                          Código<span className="visually-hidden"> da variável {i + 1}</span>
                        </label>
                        <input
                          id={id(`var-${v.chave}-codigo`)}
                          type="text"
                          className="form-control form-control-sm"
                          placeholder="a"
                          pattern="[a-zA-Z][a-zA-Z0-9_]*"
                          value={v.codigo}
                          onChange={(e) => mudarVariavel(v.chave, 'codigo', e.target.value)}
                        />
                      </div>
                      <div className="col-8 col-md-6">
                        <label className="form-label" htmlFor={id(`var-${v.chave}-rotulo`)}>
                          Rótulo<span className="visually-hidden"> da variável {i + 1}</span>
                        </label>
                        <input
                          id={id(`var-${v.chave}-rotulo`)}
                          type="text"
                          className="form-control form-control-sm"
                          placeholder="Número de infecções"
                          value={v.rotulo}
                          onChange={(e) => mudarVariavel(v.chave, 'rotulo', e.target.value)}
                        />
                      </div>
                      <div className="col-9 col-md-3">
                        <label className="form-label" htmlFor={id(`var-${v.chave}-unidade`)}>
                          Unidade<span className="visually-hidden"> da variável {i + 1}</span>
                        </label>
                        <input
                          id={id(`var-${v.chave}-unidade`)}
                          type="text"
                          className="form-control form-control-sm"
                          placeholder="casos, dias..."
                          value={v.unidade}
                          onChange={(e) => mudarVariavel(v.chave, 'unidade', e.target.value)}
                        />
                      </div>
                      <div className="col-3 col-md-1">
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-action"
                          title="Remover"
                          aria-label={`Remover a variável ${i + 1}${v.codigo ? ` (${v.codigo})` : ''}`}
                          onClick={() => {
                            tocado.current = true;
                            setVariaveis((vs) => vs.filter((x) => x.chave !== v.chave));
                          }}
                        >
                          <i className="bi bi-x" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <h2 className="h6 mb-0 fw-semibold">
                  <i className="bi bi-calculator me-1" aria-hidden="true" />
                  Fórmula de cálculo
                </h2>
              </div>
              <div className="card-body">
                <label className="form-label" htmlFor={id('formula')}>
                  Expressão
                </label>
                <input
                  id={id('formula')}
                  type="text"
                  className="form-control font-monospace"
                  placeholder="Ex: (a/b)*100"
                  value={campos.formula}
                  aria-describedby={id('formula-ajuda')}
                  onChange={(e) => mudar('formula', e.target.value)}
                />
                <div className="mt-2 small text-muted" id={id('formula-ajuda')}>
                  <strong>Operadores:</strong> <code>+ - * / ^ ( )</code> &nbsp;<strong>Funções:</strong>{' '}
                  <code>abs, sqrt, round, min, max</code> (sempre com parênteses)
                  <br />
                  <strong>Exemplos:</strong> <code>(a/b)*100</code> taxa &nbsp;<code>a-b</code> variação
                  &nbsp;
                  <code>(a+b+c)/3</code> média &nbsp;<code>(a/b)*1000</code> por mil (sem ponto de milhar)
                </div>
                <fieldset className="mt-3">
                  <legend className="form-label mb-1">Testar fórmula</legend>
                  <div className="d-flex flex-wrap gap-2 align-items-end">
                    {codigos.map((c, i) => (
                      <div key={`${c}-${i}`}>
                        <label className="form-label mb-0 font-monospace" htmlFor={id(`teste-${i}`)}>
                          {c}
                        </label>
                        <input
                          id={id(`teste-${i}`)}
                          type="number"
                          step="any"
                          className="form-control form-control-sm doc-teste-var"
                          value={valoresTeste[c] ?? ''}
                          onChange={(e) => setValoresTeste((vs) => ({ ...vs, [c]: e.target.value }))}
                        />
                      </div>
                    ))}
                  </div>
                  <div
                    className={`mt-2 small ${teste.tipo === 'erro' ? 'text-danger' : teste.tipo === 'ok' ? 'text-success' : 'text-muted'}`}
                    role="status"
                    aria-live="polite"
                  >
                    {teste.tipo === 'erro' && `Erro: ${teste.texto}`}
                    {teste.tipo === 'falta' && 'Preencha as variáveis acima para testar.'}
                    {teste.tipo === 'ok' && (
                      <>
                        <i className="bi bi-check-circle me-1" aria-hidden="true" />
                        Resultado: <strong>{teste.valor.toFixed(4)}</strong>
                      </>
                    )}
                  </div>
                </fieldset>
              </div>
            </div>
          </div>

          {/* Coluna direita: meta + visual */}
          <div className="col-lg-5">
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <h2 className="h6 mb-0 fw-semibold">
                  <i className="bi bi-bullseye me-1" aria-hidden="true" />
                  Meta
                </h2>
              </div>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label" htmlFor={id('meta')}>
                      Valor
                    </label>
                    <input
                      id={id('meta')}
                      type="text"
                      className="form-control"
                      placeholder="Ex: 95, 2.5"
                      value={campos.meta}
                      onChange={(e) => mudar('meta', e.target.value)}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor={id('tolerancia')}>
                      Tolerância
                    </label>
                    <input
                      id={id('tolerancia')}
                      type="text"
                      className="form-control"
                      placeholder="0"
                      value={campos.tolerancia}
                      aria-describedby={id('tolerancia-dica')}
                      onChange={(e) => mudar('tolerancia', e.target.value)}
                    />
                    <small className="text-muted" id={id('tolerancia-dica')}>
                      Margem aceitável.
                    </small>
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor={id('direcao')}>
                      Direção
                    </label>
                    <select
                      id={id('direcao')}
                      className="form-select"
                      value={campos.direcao}
                      onChange={(e) => mudar('direcao', e.target.value)}
                    >
                      <option value="higher_better">Quanto MAIOR, melhor (≥ meta)</option>
                      <option value="lower_better">Quanto MENOR, melhor (≤ meta)</option>
                      <option value="target">Alvo exato (|valor − meta| ≤ tol.)</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <h2 className="h6 mb-0 fw-semibold">
                  <i className="bi bi-graph-up me-1" aria-hidden="true" />
                  Visualização
                </h2>
              </div>
              <div className="card-body">
                <fieldset>
                  <legend className="form-label">Tipo de gráfico</legend>
                  <div className="btn-group w-100" role="group">
                    {(
                      [
                        ['line', 'Linha'],
                        ['bar', 'Barras'],
                        ['area', 'Área'],
                      ] as const
                    ).map(([valor, rotulo]) => (
                      <Fragment key={valor}>
                        <input
                          type="radio"
                          className="btn-check"
                          name={id('tipo-grafico')}
                          id={id(`ct-${valor}`)}
                          value={valor}
                          checked={campos.tipoGrafico === valor}
                          onChange={() => mudar('tipoGrafico', valor)}
                        />
                        <label className="btn btn-outline-primary" htmlFor={id(`ct-${valor}`)}>
                          {rotulo}
                        </label>
                      </Fragment>
                    ))}
                  </div>
                </fieldset>
              </div>
            </div>

            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <h2 className="h6 mb-0 fw-semibold">
                  <i className="bi bi-bar-chart me-1" aria-hidden="true" />
                  Benchmark externo
                </h2>
              </div>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-md-5">
                    <label className="form-label" htmlFor={id('referencia')}>
                      Valor de referência
                    </label>
                    <input
                      id={id('referencia')}
                      type="text"
                      className="form-control"
                      placeholder="Ex: 75"
                      value={campos.referencia}
                      onChange={(e) => mudar('referencia', e.target.value)}
                    />
                  </div>
                  <div className="col-md-7">
                    <label className="form-label" htmlFor={id('fonte')}>
                      Fonte
                    </label>
                    <input
                      id={id('fonte')}
                      type="text"
                      className="form-control"
                      placeholder="Ex: ANAHP, ANVISA, OMS"
                      value={campos.fonteReferencia}
                      onChange={(e) => mudar('fonteReferencia', e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <h2 className="h6 mb-0 fw-semibold">
                  <i className="bi bi-award me-1" aria-hidden="true" />
                  Acreditação e Rastreabilidade
                </h2>
              </div>
              <div className="card-body">
                <div className="mb-3">
                  <label className="form-label" htmlFor={id('acreditacao')}>
                    Acreditações / referências
                  </label>
                  <input
                    id={id('acreditacao')}
                    type="text"
                    className="form-control"
                    placeholder="ONA, JCI, ANVISA, ANS..."
                    value={campos.acreditacao}
                    aria-describedby={id('acreditacao-dica')}
                    onChange={(e) => mudar('acreditacao', e.target.value)}
                  />
                  <small className="text-muted" id={id('acreditacao-dica')}>
                    Separe por vírgula.
                  </small>
                </div>
              </div>
            </div>

            <div className="d-flex gap-2">
              <button type="submit" className="btn btn-primary flex-fill" disabled={salvando}>
                {salvando ? (
                  <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                ) : (
                  <i className="bi bi-check-lg me-1" aria-hidden="true" />
                )}
                {editando ? 'Atualizar' : 'Criar'}
              </button>
              <Link
                to={editando ? `/documentos/indicadores/${dados.id}` : '/documentos/indicadores'}
                className="btn btn-outline-secondary"
              >
                Cancelar
              </Link>
            </div>
          </div>
        </div>
      </form>
    </>
  );
}
