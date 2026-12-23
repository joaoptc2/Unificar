/**
 * Lista de equipamentos — M/pages/equipment.php, ação list (MA29–MA38):
 * filtros pela URL (busca, setor, categoria, status, criticidade, página),
 * seleção para as etiquetas, "Novo Equipamento" (janela) e "Desativar"
 * (janela com o motivo).
 *
 * Divergências de tela (docs/porte-manutencao.md §5):
 *  - XM1: a lista não grava código nenhum ao abrir; mostra quantos faltam e
 *    oferece "Gerar códigos agora" (equipment.edit, até 200 por vez, MA44).
 *  - A recusa do servidor ao cadastrar (nome vazio, código inválido ou em uso,
 *    data inválida) aparece dentro da janela, que continua aberta com o que
 *    foi digitado (no PHP a tela volta à lista e o que foi digitado se perde),
 *    como X9 de Documentos.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CarregandoNoCartao,
  CHAVE,
  FalhaNoCartao,
  LIMITES_DE_DATA,
  M,
  ouTraco,
  PaginacaoManutencao,
  SeloCriticidade,
  SeloStatusEquipamento,
  SemPermissao,
  urlDasEtiquetas,
  useManutencao,
  textoDoCampo as texto,
} from './comum';

const R = Manutencao;
const FILTROS = ['busca', 'setor', 'categoria', 'status', 'criticidade'] as const;
type Seletores = Record<'setor' | 'categoria' | 'status' | 'criticidade', string>;
const seletoresDa = (p: URLSearchParams): Seletores => ({
  setor: p.get('setor') ?? '',
  categoria: p.get('categoria') ?? '',
  status: p.get('status') ?? '',
  criticidade: p.get('criticidade') ?? '',
});

export function Equipamentos() {
  const { pode } = useManutencao();
  useTituloDaTela('Equipamentos');
  const [params] = useSearchParams();
  const { pathname, search } = useLocation();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [selecionados, setSelecionados] = useState<Set<number>>(new Set());
  const [novo, setNovo] = useState(false);
  const [desativar, setDesativar] = useState<Manutencao.LinhaEquipamento | null>(null);
  const [gerando, setGerando] = useState(false);
  // web1-03: os seletores do filtro são controlados pelo que está na URL. Com
  // `defaultValue`, o setor e a categoria (cujas opções chegam depois) ficavam
  // em "Todos" na tela, e a próxima busca apagava o filtro em silêncio.
  const [seletores, setSeletores] = useState<Seletores>(() => seletoresDa(params));
  useEffect(() => setSeletores(seletoresDa(params)), [params]);

  const consulta = useMemo(() => {
    const q = new URLSearchParams();
    for (const f of [...FILTROS, 'pagina'] as const) {
      const v = params.get(f);
      if (v) q.set(f, v);
    }
    return q.toString();
  }, [params]);

  const lista = useQuery({
    queryKey: [...CHAVE.equipamentos, 'lista', consulta],
    queryFn: () =>
      api.get(`/manutencao/equipamentos${consulta ? `?${consulta}` : ''}`, R.ListaEquipamentosResposta),
    enabled: pode('equipment.view'),
    placeholderData: keepPreviousData,
  });
  const opcoes = useQuery({
    queryKey: CHAVE.opcoesEquipamento,
    queryFn: () => api.get('/manutencao/equipamentos/opcoes', R.OpcoesEquipamento),
    enabled: pode('equipment.view'),
  });

  // Outra página ou outro filtro: a seleção é da página que estava na tela (como o PHP).
  useEffect(() => setSelecionados(new Set()), [consulta]);

  const caixaTodos = useRef<HTMLInputElement>(null);
  const itens = lista.data?.itens ?? [];
  const marcados = itens.filter((e) => selecionados.has(e.id)).map((e) => e.id);
  useEffect(() => {
    if (caixaTodos.current)
      caixaTodos.current.indeterminate = marcados.length > 0 && marcados.length < itens.length;
  }, [marcados.length, itens.length]);

  if (!pode('equipment.view')) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const q = new URLSearchParams();
    for (const f of FILTROS) {
      // Os seletores pelo estado (a opção pode ainda não ter chegado ao DOM).
      const v = f === 'busca' ? texto(dados.get(f)) : seletores[f].trim();
      if (v !== '' && v !== '0') q.set(f, v);
    }
    const qs = q.toString();
    void navegar(`${pathname}${qs ? `?${qs}` : ''}`);
  }

  function alternar(id: number) {
    setSelecionados((atual) => {
      const novoConjunto = new Set(atual);
      if (novoConjunto.has(id)) novoConjunto.delete(id);
      else novoConjunto.add(id);
      return novoConjunto;
    });
  }

  async function gerarCodigos() {
    if (gerando) return;
    setGerando(true);
    try {
      const r = await api.post('/manutencao/equipamentos/codigos', R.LoteDeCodigosResposta);
      avisarManutencao(
        'sucesso',
        `Códigos de identificação atribuídos: ${r.atribuidos}.${r.restam > 0 ? ` Restam ${r.restam} para a próxima execução.` : ''}`,
      );
    } catch (falha) {
      avisarManutencao(
        'erro',
        falha instanceof ErroDaApi ? falha.message : 'Não foi possível gerar os códigos. Tente novamente.',
      );
    } finally {
      setGerando(false);
      await cliente.invalidateQueries({ queryKey: CHAVE.equipamentos });
    }
  }

  const n = marcados.length;
  const semCodigo = lista.data?.semCodigo ?? 0;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-hdd-rack me-2" aria-hidden="true" />
          Equipamentos
        </h1>
        <div className="d-flex flex-wrap gap-2">
          <Link to="/manutencao/equipamentos/buscar" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-upc-scan me-1" aria-hidden="true" /> Buscar por código
          </Link>
          {pode('categories.view') && (
            <Link to="/admin/manutencao/categorias" className="btn btn-outline-secondary btn-sm">
              <i className="bi bi-tags me-1" aria-hidden="true" /> Categorias
            </Link>
          )}
          <button
            type="button"
            className="btn btn-outline-primary btn-sm"
            disabled={n === 0}
            title={n ? `Abrir etiquetas de ${n} equipamento(s)` : 'Selecione equipamentos na lista'}
            onClick={() => window.open(urlDasEtiquetas(PREFIXO_API, marcados), '_blank', 'noopener')}
          >
            <i className="bi bi-printer me-1" aria-hidden="true" /> Etiquetas dos selecionados{' '}
            <span className="badge text-bg-primary ms-1">{n}</span>
          </button>
          {pode('equipment.create') && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setNovo(true)}>
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo Equipamento
            </button>
          )}
        </div>
      </div>

      {semCodigo > 0 && (
        <div className="alert alert-info d-flex flex-wrap align-items-center gap-2" role="status">
          <i className="bi bi-hourglass-split" aria-hidden="true" />
          <span className="flex-grow-1">
            Ainda faltam <strong>{semCodigo}</strong> equipamento(s) sem código de identificação. Eles recebem
            o código pela rotina automática do módulo.
          </span>
          {pode('equipment.edit') && (
            <button
              type="button"
              className="btn btn-sm btn-outline-primary"
              disabled={gerando}
              onClick={() => void gerarCodigos()}
            >
              <i className="bi bi-upc me-1" aria-hidden="true" />
              Gerar códigos agora
            </button>
          )}
        </div>
      )}

      <div className="filter-panel">
        <form key={search} className="row g-2 align-items-end" onSubmit={filtrar} role="search">
          <div className="col-md-3">
            <label className="form-label" htmlFor="eq-busca">
              Buscar
            </label>
            <input
              id="eq-busca"
              type="text"
              className="form-control"
              name="busca"
              defaultValue={params.get('busca') ?? ''}
              placeholder="Nome, código, identificação ou série..."
            />
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="eq-setor">
              Setor
            </label>
            <select
              id="eq-setor"
              className="form-select"
              name="setor"
              value={seletores.setor}
              onChange={(e) => setSeletores((s) => ({ ...s, setor: e.target.value }))}
            >
              <option value="">Todos</option>
              {opcoes.data?.setores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="eq-categoria">
              Categoria
            </label>
            <select
              id="eq-categoria"
              className="form-select"
              name="categoria"
              value={seletores.categoria}
              onChange={(e) => setSeletores((s) => ({ ...s, categoria: e.target.value }))}
            >
              <option value="">Todas</option>
              {opcoes.data?.categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="eq-status">
              Status
            </label>
            <select
              id="eq-status"
              className="form-select"
              name="status"
              value={seletores.status}
              onChange={(e) => setSeletores((s) => ({ ...s, status: e.target.value }))}
            >
              <option value="">Todos</option>
              {Object.entries(R.ROTULOS_STATUS_EQUIPAMENTO).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label" htmlFor="eq-criticidade">
              Criticidade
            </label>
            <select
              id="eq-criticidade"
              className="form-select"
              name="criticidade"
              value={seletores.criticidade}
              onChange={(e) => setSeletores((s) => ({ ...s, criticidade: e.target.value }))}
            >
              <option value="">Todas</option>
              {Object.entries(R.ROTULOS_CRITICIDADE).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-1 d-flex gap-1">
            <button type="submit" className="btn btn-primary btn-sm" aria-label="Buscar" title="Buscar">
              <i className="bi bi-search" aria-hidden="true" />
            </button>
            <Link
              to={pathname}
              className="btn btn-outline-secondary btn-sm"
              aria-label="Limpar filtros"
              title="Limpar"
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
            </Link>
          </div>
        </form>
      </div>

      <div className={`card border-0 shadow-sm${lista.isPlaceholderData ? ' man-lista-atualizando' : ''}`}>
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={
                lista.error instanceof ErroDaApi ? lista.error.message : 'Não foi possível carregar a lista.'
              }
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 align-middle tabela-empilhada">
                <caption className="visually-hidden">Equipamentos</caption>
                <thead>
                  <tr>
                    <th scope="col" className="man-coluna-caixa">
                      <input
                        ref={caixaTodos}
                        type="checkbox"
                        className="form-check-input"
                        title="Selecionar todos"
                        aria-label="Selecionar todos"
                        checked={itens.length > 0 && marcados.length === itens.length}
                        onChange={(e) =>
                          setSelecionados(e.target.checked ? new Set(itens.map((i) => i.id)) : new Set())
                        }
                      />
                    </th>
                    <th scope="col">Identificação</th>
                    <th scope="col">Nome</th>
                    <th scope="col">Cód. patrimonial</th>
                    <th scope="col">Setor</th>
                    <th scope="col">Categoria</th>
                    <th scope="col">Criticidade</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={9} className="text-center text-muted py-4">
                        Nenhum equipamento encontrado.
                      </td>
                    </tr>
                  )}
                  {itens.map((e) => (
                    <tr key={e.id}>
                      <td data-rotulo="Selecionar">
                        <input
                          type="checkbox"
                          className="form-check-input"
                          aria-label={`Selecionar ${e.nome}`}
                          checked={selecionados.has(e.id)}
                          onChange={() => alternar(e.id)}
                        />
                      </td>
                      <td data-rotulo="Identificação">
                        <Link
                          to={`/manutencao/equipamentos/${e.id}`}
                          className="font-monospace text-decoration-none fw-semibold text-nowrap"
                        >
                          {/* Sem código (DM6: a rotina ou o botão dão depois), o travessão da
                              Busca: um link sem texto não tem nome nem área de toque. */}
                          {R.formatarCodigo(e.codigo ?? '') || '—'}
                        </Link>
                      </td>
                      <td data-rotulo="Nome" className="man-quebra">
                        <strong>{e.nome}</strong>
                        {e.modelo && (
                          <>
                            <br />
                            <small className="text-muted">
                              {e.fabricante ? `${e.fabricante} · ` : ''}
                              {e.modelo}
                            </small>
                          </>
                        )}
                      </td>
                      <td className="text-muted" data-rotulo="Cód. patrimonial">
                        {ouTraco(e.codigoPatrimonial)}
                      </td>
                      <td data-rotulo="Setor">{ouTraco(e.setor)}</td>
                      <td data-rotulo="Categoria">{ouTraco(e.categoria)}</td>
                      <td data-rotulo="Criticidade">
                        <SeloCriticidade valor={e.criticidade} />
                      </td>
                      <td data-rotulo="Status">
                        <SeloStatusEquipamento valor={e.status} />
                      </td>
                      <td className="text-end acoes">
                        <div className="d-inline-flex gap-1">
                          <Link
                            to={`/manutencao/equipamentos/${e.id}`}
                            className="btn btn-outline-primary btn-action"
                            title="Histórico"
                            aria-label={`Histórico de ${e.nome}`}
                          >
                            <i className="bi bi-clock-history" aria-hidden="true" />
                          </Link>
                          <a
                            href={urlDasEtiquetas(PREFIXO_API, [e.id])}
                            className="btn btn-outline-secondary btn-action"
                            title="Etiqueta"
                            aria-label={`Etiqueta de ${e.nome} (abre em nova aba)`}
                            target="_blank"
                            rel="noopener"
                          >
                            <i className="bi bi-upc" aria-hidden="true" />
                          </a>
                          {pode('equipment.edit') && (
                            <Link
                              to={`/manutencao/equipamentos/${e.id}/editar`}
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar ${e.nome}`}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </Link>
                          )}
                          {pode('equipment.delete') && e.status !== 'inactive' && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Desativar"
                              aria-label={`Desativar ${e.nome}`}
                              onClick={() => setDesativar(e)}
                            >
                              <i className="bi bi-x-circle" aria-hidden="true" />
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
        {lista.data && lista.data.paginacao.paginas > 1 && (
          <div className="card-footer bg-transparent text-center">
            <PaginacaoManutencao paginacao={lista.data.paginacao} />
          </div>
        )}
      </div>

      {pode('equipment.create') && (
        <NovoEquipamento aberta={novo} fechar={() => setNovo(false)} opcoes={opcoes.data} />
      )}
      {pode('equipment.delete') && (
        <DesativarEquipamento
          equipamento={desativar}
          fechar={() => setDesativar(null)}
          depois={() => void cliente.invalidateQueries({ queryKey: CHAVE.raiz })}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Novo equipamento (MA34, MA35)

/** Os campos do cadastro e da edição, como o formulário do PHP os envia. */
export interface CamposEquipamento {
  nome: string;
  codigo: string;
  codigoPatrimonial: string;
  fabricante: string;
  modelo: string;
  numeroSerie: string;
  dataAquisicao: string;
  dataInstalacao: string;
  setorId: string;
  categoriaId: string;
  criticidade: string;
  status: string;
  vidaUtilAnos: string;
  descricao: string;
}

export const CAMPOS_VAZIOS: CamposEquipamento = {
  nome: '',
  codigo: '',
  codigoPatrimonial: '',
  fabricante: '',
  modelo: '',
  numeroSerie: '',
  dataAquisicao: '',
  dataInstalacao: '',
  setorId: '',
  categoriaId: '',
  criticidade: 'medium',
  status: 'active',
  vidaUtilAnos: '',
  descricao: '',
};

function NovoEquipamento({
  aberta,
  fechar,
  opcoes,
}: {
  aberta: boolean;
  fechar: () => void;
  opcoes: Manutencao.OpcoesEquipamento | undefined;
}) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [campos, setCampos] = useState<CamposEquipamento>(CAMPOS_VAZIOS);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  function sair() {
    setCampos(CAMPOS_VAZIOS);
    setErro(null);
    fechar();
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      const r = await api.post('/manutencao/equipamentos', R.GravacaoEquipamentoResposta, campos);
      await cliente.invalidateQueries({ queryKey: CHAVE.equipamentos });
      setCampos(CAMPOS_VAZIOS);
      fechar();
      const destino = `/manutencao/equipamentos/${r.id}`;
      avisarManutencao('sucesso', r.mensagem, destino);
      void navegar(destino);
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : M.falhaSalvarEquipamento);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Janela titulo="Novo Equipamento" icone="bi-plus-lg" tamanho="lg" aberta={aberta} fechar={sair}>
      {() => (
        <form onSubmit={(e) => void salvar(e)}>
          <div className="modal-body">
            {erro && (
              <div className="alert alert-danger py-2 small" role="alert">
                {erro}
              </div>
            )}
            <CamposDoEquipamento campos={campos} mudar={setCampos} opcoes={opcoes} prefixo="novo" novo />
          </div>
          <div className="modal-footer py-2">
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={sair}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={salvando}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" /> Adicionar
            </button>
          </div>
        </form>
      )}
    </Janela>
  );
}

/**
 * Os campos do equipamento, na ordem e com os textos do PHP: a janela "Novo
 * Equipamento" (MA34) e a tela "Editar Equipamento" (MA36) diferem só nas
 * colunas e na ajuda do código.
 */
export function CamposDoEquipamento({
  campos,
  mudar,
  opcoes,
  prefixo,
  novo = false,
  aoMexer,
}: {
  campos: CamposEquipamento;
  mudar: (c: CamposEquipamento) => void;
  opcoes: Manutencao.OpcoesEquipamento | undefined;
  prefixo: string;
  novo?: boolean;
  aoMexer?: () => void;
}) {
  const id = (c: string) => `${prefixo}-${c}`;
  const campo = (c: keyof CamposEquipamento) => ({
    id: id(c),
    value: campos[c],
    onChange: (e: { target: { value: string } }) => {
      aoMexer?.();
      mudar({ ...campos, [c]: e.target.value });
    },
  });
  const nome = (
    <div className={novo ? 'col-md-6' : 'col-md-4'}>
      <label className="form-label required" htmlFor={id('nome')}>
        Nome
      </label>
      <input type="text" className="form-control" required {...campo('nome')} />
    </div>
  );
  const codigo = (
    <div className={novo ? 'col-md-3' : 'col-md-4'}>
      <label className="form-label" htmlFor={id('codigo')}>
        {novo ? 'Código de identificação' : 'Código de identificação (12 dígitos)'}
      </label>
      <input
        type="text"
        className="form-control font-monospace"
        placeholder={novo ? 'Automático' : 'Gerado automaticamente'}
        inputMode="numeric"
        maxLength={15}
        pattern="[0-9 ]*"
        title={novo ? '12 dígitos (deixe em branco para gerar)' : undefined}
        aria-describedby={id('codigo-ajuda')}
        {...campo('codigo')}
      />
      <div className="form-text" id={id('codigo-ajuda')}>
        {novo
          ? '12 dígitos; em branco = gerado.'
          : 'Impresso no código de barras/QR da etiqueta. Só altere se for necessário reaproveitar uma etiqueta já impressa.'}
      </div>
    </div>
  );
  const patrimonial = (
    <div className={novo ? 'col-md-3' : 'col-md-4'}>
      <label className="form-label" htmlFor={id('codigoPatrimonial')}>
        {novo ? 'Cód. patrimonial' : 'Código patrimonial'}
      </label>
      <input type="text" className="form-control" maxLength={50} {...campo('codigoPatrimonial')} />
    </div>
  );
  const texto = (c: keyof CamposEquipamento, rotulo: string) => (
    <div className="col-md-4">
      <label className="form-label" htmlFor={id(c)}>
        {rotulo}
      </label>
      <input type="text" className="form-control" {...campo(c)} />
    </div>
  );
  const data = (c: 'dataAquisicao' | 'dataInstalacao', rotulo: string, classe: string) => (
    <div className={classe}>
      <label className="form-label" htmlFor={id(c)}>
        {rotulo}
      </label>
      <input
        type="date"
        className="form-control"
        min={LIMITES_DE_DATA.min}
        max={LIMITES_DE_DATA.max}
        {...campo(c)}
      />
    </div>
  );
  const select = (
    c: 'setorId' | 'categoriaId',
    rotulo: string,
    lista: Manutencao.OpcaoSelect[] | undefined,
  ) => (
    <div className="col-md-4">
      <label className="form-label" htmlFor={id(c)}>
        {rotulo}
      </label>
      <select className="form-select" {...campo(c)}>
        <option value="">Selecione...</option>
        {lista?.map((o) => (
          <option key={o.id} value={o.id}>
            {o.rotulo}
          </option>
        ))}
      </select>
    </div>
  );
  const criticidade = (
    <div className={novo ? 'col-md-4' : 'col-md-2'}>
      <label className="form-label" htmlFor={id('criticidade')}>
        Criticidade
      </label>
      <select className="form-select" {...campo('criticidade')}>
        {Object.entries(R.ROTULOS_CRITICIDADE).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </div>
  );
  const status = (
    <div className={novo ? 'col-md-4' : 'col-md-2'}>
      <label className="form-label" htmlFor={id('status')}>
        Status
      </label>
      <select className="form-select" {...campo('status')}>
        {Object.entries(R.ROTULOS_STATUS_EQUIPAMENTO).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </div>
  );
  const vidaUtil = (
    <div className={novo ? 'col-md-2' : 'col-md-4'}>
      <label className="form-label" htmlFor={id('vidaUtilAnos')}>
        {novo ? 'Vida útil (anos)' : 'Vida Útil (anos)'}
      </label>
      <input type="number" className="form-control" min={0} {...campo('vidaUtilAnos')} />
    </div>
  );
  const descricao = (
    <div className="col-12">
      <label className="form-label" htmlFor={id('descricao')}>
        Descrição
      </label>
      <textarea className="form-control" rows={3} {...campo('descricao')} />
    </div>
  );
  // A ordem de cada formulário do PHP (equipment.php:248-306 e 499-542).
  return novo ? (
    <div className="row g-3">
      {nome}
      {codigo}
      {patrimonial}
      {texto('fabricante', 'Fabricante')}
      {texto('modelo', 'Modelo')}
      {texto('numeroSerie', 'Nº Série')}
      {data('dataAquisicao', 'Data Aquisição', 'col-md-4')}
      {select('setorId', 'Setor', opcoes?.setores)}
      {select('categoriaId', 'Categoria', opcoes?.categorias)}
      {criticidade}
      {status}
      {data('dataInstalacao', 'Instalação', 'col-md-2')}
      {vidaUtil}
      {descricao}
    </div>
  ) : (
    <div className="row g-3">
      {nome}
      {codigo}
      {patrimonial}
      {texto('fabricante', 'Fabricante')}
      {texto('modelo', 'Modelo')}
      {texto('numeroSerie', 'Nº Série')}
      {data('dataAquisicao', 'Data Aquisição', 'col-md-4')}
      {select('setorId', 'Setor', opcoes?.setores)}
      {select('categoriaId', 'Categoria', opcoes?.categorias)}
      {criticidade}
      {status}
      {descricao}
      {data('dataInstalacao', 'Data de Instalação', 'col-md-4')}
      {vidaUtil}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Desativar (MA38)

function DesativarEquipamento({
  equipamento,
  fechar,
  depois,
}: {
  equipamento: Manutencao.LinhaEquipamento | null;
  fechar: () => void;
  depois: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function sair() {
    setMotivo('');
    setErro(null);
    fechar();
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!equipamento || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.post(`/manutencao/equipamentos/${equipamento.id}/desativar`, R.MensagemResposta, {
        motivo,
      });
      avisarManutencao(r.tipo, r.mensagem);
      sair();
      depois();
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : M.falhaDesativarEquipamento);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Janela titulo="Desativar Equipamento" icone="bi-x-circle" aberta={equipamento !== null} fechar={sair}>
      {() =>
        equipamento && (
          <form onSubmit={(e) => void enviar(e)}>
            <div className="modal-body">
              {erro && (
                <div className="alert alert-danger py-2 small" role="alert">
                  {erro}
                </div>
              )}
              <p>
                Deseja desativar o equipamento <strong>{equipamento.nome}</strong>?
              </p>
              <div className="mb-3">
                <label className="form-label" htmlFor="desativar-motivo">
                  Motivo da desativação
                </label>
                <textarea
                  id="desativar-motivo"
                  className="form-control"
                  rows={3}
                  placeholder="Informe o motivo da desativação..."
                  required
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer py-2">
              <button type="button" className="btn btn-outline-secondary btn-sm" onClick={sair}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-danger btn-sm" disabled={enviando}>
                <i className="bi bi-x-circle me-1" aria-hidden="true" /> Desativar
              </button>
            </div>
          </form>
        )
      }
    </Janela>
  );
}
