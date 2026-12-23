/**
 * Painel da Manutenção na Administração central — core/controllers/admin.php
 * (a=module), M/admin_panel.php e M/lib/admin_actions.php (MA22–MA28): o
 * cabeçalho "Manutenção — configuração" com "Abrir o módulo" e as abas
 * Setores (sectors.view) e Categorias de equipamentos (categories.view); o
 * admin global vê as duas. Em cada aba, o cartão "Adicionar ..." (create), a
 * lista com a contagem de equipamentos, a edição na própria linha (salvar ✓,
 * cancelar ✕) e o excluir — desabilitado quando há equipamento ligado.
 *
 * Diferente do PHP só no gesto de erro: a recusa do servidor aparece no
 * próprio cartão (adicionar) ou na própria linha (editar), com o que foi
 * digitado, em vez de recarregar a aba.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useNavigate, useOutletContext } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { avisar } from '../../../avisos';
import { PaginaDeErro, SEM_PERMISSAO } from '../../../componentes/Estados';
import type { ContextoShell } from '../../../componentes/Shell';
import { podeNo, type Pode } from '../../../permissoes';
import { useTituloDaTela } from '../../../titulo';
import { CHAVE } from '../../manutencao/comum';

const R = Manutencao;

interface ContextoPainel extends ContextoShell {
  pode: Pode<'manutencao'>;
}

export function PainelManutencao() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  if (me.modulosDesativados.includes('manutencao'))
    return <PaginaDeErro status={404} mensagem="Módulo não encontrado ou desativado." />;
  const pode = podeNo(me, 'manutencao');
  if (!pode('sectors.view') && !pode('categories.view'))
    return <PaginaDeErro status={403} mensagem="Você não tem permissão para configurar este módulo." />;
  return (
    <div className="man-modulo">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <h1 className="h5 mb-0 text-muted">
          <i className="bi bi-tools me-1" aria-hidden="true" />
          Manutenção <span className="text-muted fw-normal">— configuração</span>
        </h1>
        <Link className="btn btn-sm btn-outline-secondary ms-auto" to="/manutencao">
          <i className="bi bi-box-arrow-up-right me-1" aria-hidden="true" />
          Abrir o módulo
        </Link>
      </div>
      <nav aria-label="Abas da configuração">
        <ul className="nav nav-tabs mb-3 admin-module-tabs">
          {pode('sectors.view') && (
            <li className="nav-item">
              <NavLink className="nav-link" to="/admin/manutencao/setores" end>
                <i className="bi bi-diagram-3 me-1" aria-hidden="true" />
                Setores
              </NavLink>
            </li>
          )}
          {pode('categories.view') && (
            <li className="nav-item">
              <NavLink className="nav-link" to="/admin/manutencao/categorias" end>
                <i className="bi bi-tags me-1" aria-hidden="true" />
                Categorias de equipamentos
              </NavLink>
            </li>
          )}
        </ul>
      </nav>
      <Outlet context={{ ...ctx, pode } satisfies ContextoPainel} />
    </div>
  );
}

function usePainel(): ContextoPainel {
  return useOutletContext<ContextoPainel>();
}

/** Sem aba no endereço (ou desconhecida): a primeira que a pessoa alcança (MA22: a de Setores). */
export function PrimeiraAbaManutencao() {
  const { pode } = usePainel();
  const navegar = useNavigate();
  useEffect(() => {
    void navegar(pode('sectors.view') ? '/admin/manutencao/setores' : '/admin/manutencao/categorias', {
      replace: true,
    });
  }, [pode, navegar]);
  return null;
}

/** O aviso das ações do painel (MA12: some em 5 s). */
function avisarPainel(tipo: Manutencao.TipoAviso, texto: string) {
  avisar(tipo, texto, undefined, { ms: 5000 });
}

// ---------------------------------------------------------------------------

interface ItemDoCadastro {
  id: number;
  nome: string;
  descricao: string | null;
  status?: string;
  equipamentos: number;
}

interface Definicao {
  tipo: 'setores' | 'categorias';
  titulo: string;
  iconeLista: string;
  rotuloLista: string;
  adicionar: string;
  rotuloNome: string;
  placeholderNome: string;
  vazio: string;
  confirmar: (nome: string) => string;
  falha: string;
}

const SETORES: Definicao = {
  tipo: 'setores',
  titulo: 'Setores',
  iconeLista: 'bi-diagram-3',
  rotuloLista: 'Setores',
  adicionar: 'Adicionar setor',
  rotuloNome: 'Nome do setor',
  placeholderNome: 'Ex: UTI, Centro Cirúrgico...',
  vazio: 'Nenhum setor cadastrado.',
  confirmar: (nome) => `Excluir o setor '${nome}'?`,
  falha: 'Não foi possível salvar o setor. Tente novamente.',
};

const CATEGORIAS: Definicao = {
  tipo: 'categorias',
  titulo: 'Categorias de equipamentos',
  iconeLista: 'bi-tags',
  rotuloLista: 'Categorias',
  adicionar: 'Adicionar categoria',
  rotuloNome: 'Nome da categoria',
  placeholderNome: 'Ex: Monitores, Ventiladores, Bombas de infusão...',
  vazio: 'Nenhuma categoria cadastrada.',
  confirmar: (nome) => `Excluir a categoria '${nome}'?`,
  falha: 'Não foi possível salvar a categoria. Tente novamente.',
};

export function AbaSetoresManutencao() {
  return <AbaDoCadastro def={SETORES} />;
}

export function AbaCategoriasManutencao() {
  return <AbaDoCadastro def={CATEGORIAS} />;
}

function AbaDoCadastro({ def }: { def: Definicao }) {
  const { pode: podeNoModulo } = usePainel();
  const recurso = def.tipo === 'setores' ? 'sectors' : 'categories';
  const pode = (acao: 'view' | 'create' | 'edit' | 'delete') => podeNoModulo(`${recurso}.${acao}`);
  useTituloDaTela(def.titulo);
  const cliente = useQueryClient();
  const chave = [...CHAVE.configuracao, def.tipo];
  const lista = useQuery({
    queryKey: chave,
    queryFn: async (): Promise<ItemDoCadastro[]> =>
      def.tipo === 'setores'
        ? (await api.get('/manutencao/configuracao/setores', R.ListaSetoresResposta)).itens
        : (await api.get('/manutencao/configuracao/categorias', R.ListaCategoriasResposta)).itens,
    enabled: pode('view'),
  });
  const [novoNome, setNovoNome] = useState('');
  const [novaDescricao, setNovaDescricao] = useState('');
  const [erroNovo, setErroNovo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [editando, setEditando] = useState<{
    id: number;
    nome: string;
    descricao: string;
    status: string;
  } | null>(null);
  const [erroEdicao, setErroEdicao] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<number | null>(null);

  if (!pode('view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;

  const base = `/manutencao/configuracao/${def.tipo}`;
  async function depois() {
    await cliente.invalidateQueries({ queryKey: CHAVE.configuracao });
    // Os selects de setor e categoria das telas do módulo.
    await cliente.invalidateQueries({ queryKey: CHAVE.raiz });
  }

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setErroNovo(null);
    try {
      const r = await api.post(base, R.MensagemResposta, { nome: novoNome, descricao: novaDescricao });
      avisarPainel(r.tipo, r.mensagem);
      setNovoNome('');
      setNovaDescricao('');
      await depois();
    } catch (falha) {
      setErroNovo(falha instanceof ErroDaApi ? falha.message : def.falha);
    } finally {
      setEnviando(false);
    }
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!editando || enviando) return;
    setEnviando(true);
    setErroEdicao(null);
    try {
      const corpo =
        def.tipo === 'setores'
          ? { nome: editando.nome, descricao: editando.descricao, status: editando.status }
          : { nome: editando.nome, descricao: editando.descricao };
      const r = await api.put(`${base}/${editando.id}`, R.MensagemResposta, corpo);
      avisarPainel(r.tipo, r.mensagem);
      setEditando(null);
      await depois();
    } catch (falha) {
      setErroEdicao(falha instanceof ErroDaApi ? falha.message : def.falha);
    } finally {
      setEnviando(false);
    }
  }

  async function excluir(item: ItemDoCadastro) {
    if (!window.confirm(def.confirmar(item.nome))) return;
    setExcluindo(item.id);
    try {
      const r = await api.excluir(`${base}/${item.id}`, R.MensagemResposta);
      avisarPainel(r.tipo, r.mensagem);
    } catch (falha) {
      avisarPainel('erro', falha instanceof ErroDaApi ? falha.message : def.falha);
    } finally {
      setExcluindo(null);
      await depois();
    }
  }

  const itens = lista.data;
  const setores = def.tipo === 'setores';

  return (
    <>
      {pode('create') && (
        <div className="card border-0 shadow-sm mb-3">
          <div className="card-header bg-white fw-semibold">
            <h2 className="fs-6 fw-semibold mb-0">
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> {def.adicionar}
            </h2>
          </div>
          <div className="card-body">
            {erroNovo && (
              <div className="alert alert-danger py-2 small" role="alert">
                {erroNovo}
              </div>
            )}
            <form className="row g-2 align-items-end" onSubmit={(e) => void adicionar(e)}>
              <div className="col-md-5">
                <label className="form-label required" htmlFor={`${def.tipo}-novo-nome`}>
                  {def.rotuloNome}
                </label>
                <input
                  id={`${def.tipo}-novo-nome`}
                  type="text"
                  className="form-control"
                  placeholder={def.placeholderNome}
                  required
                  maxLength={150}
                  value={novoNome}
                  onChange={(e) => setNovoNome(e.target.value)}
                />
              </div>
              <div className="col-md-5">
                <label className="form-label" htmlFor={`${def.tipo}-nova-descricao`}>
                  Descrição
                </label>
                <input
                  id={`${def.tipo}-nova-descricao`}
                  type="text"
                  className="form-control"
                  placeholder="Descrição (opcional)"
                  value={novaDescricao}
                  onChange={(e) => setNovaDescricao(e.target.value)}
                />
              </div>
              <div className="col-md-2">
                <button type="submit" className="btn btn-primary btn-sm w-100" disabled={enviando}>
                  <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Adicionar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="card border-0 shadow-sm">
        <div className="card-header bg-white fw-semibold">
          <h2 className="fs-6 fw-semibold mb-0">
            <i className={`bi ${def.iconeLista} me-1`} aria-hidden="true" /> {def.rotuloLista} (
            {itens?.length ?? 0})
          </h2>
        </div>
        <div className="card-body p-0">
          {lista.isPending && (
            <div className="text-center text-muted py-4" role="status">
              <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
              Carregando…
            </div>
          )}
          {lista.isError && (
            <div className="text-center text-danger py-4" role="alert">
              {lista.error instanceof ErroDaApi ? lista.error.message : 'Não foi possível carregar a lista.'}{' '}
              <button type="button" className="btn btn-link btn-sm" onClick={() => void lista.refetch()}>
                Tentar de novo
              </button>
            </div>
          )}
          {itens && itens.length === 0 && <p className="text-center text-muted py-4 mb-0">{def.vazio}</p>}
          {itens && itens.length > 0 && (
            <form onSubmit={(e) => void salvar(e)}>
              {erroEdicao && (
                <div className="alert alert-danger py-2 small m-2" role="alert">
                  {erroEdicao}
                </div>
              )}
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0 align-middle tabela-empilhada">
                  <caption className="visually-hidden">{def.titulo}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Nome</th>
                      <th scope="col">Descrição</th>
                      {setores && <th scope="col">Status</th>}
                      <th scope="col" className="text-center">
                        Equipamentos
                      </th>
                      <th scope="col" className="text-end">
                        Ações
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {itens.map((item) =>
                      editando?.id === item.id ? (
                        <tr key={item.id} className="table-info">
                          <td data-rotulo="Nome">
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              aria-label="Nome"
                              required
                              maxLength={150}
                              autoFocus
                              value={editando.nome}
                              onChange={(e) => setEditando({ ...editando, nome: e.target.value })}
                            />
                          </td>
                          <td data-rotulo="Descrição">
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              aria-label="Descrição"
                              value={editando.descricao}
                              onChange={(e) => setEditando({ ...editando, descricao: e.target.value })}
                            />
                          </td>
                          {setores && (
                            <td data-rotulo="Status">
                              <select
                                className="form-select form-select-sm"
                                aria-label="Status"
                                value={editando.status}
                                onChange={(e) => setEditando({ ...editando, status: e.target.value })}
                              >
                                <option value="active">Ativo</option>
                                <option value="inactive">Inativo</option>
                              </select>
                            </td>
                          )}
                          <td className="text-center text-muted" data-rotulo="Equipamentos">
                            {item.equipamentos}
                          </td>
                          <td className="text-end acoes">
                            <div className="d-inline-flex gap-1">
                              <button
                                type="submit"
                                className="btn btn-outline-primary btn-sm"
                                title="Salvar"
                                aria-label="Salvar"
                                disabled={enviando}
                              >
                                <i className="bi bi-check-lg" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline-secondary btn-sm"
                                title="Cancelar"
                                aria-label="Cancelar"
                                onClick={() => {
                                  setEditando(null);
                                  setErroEdicao(null);
                                }}
                              >
                                <i className="bi bi-x-lg" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        <tr key={item.id}>
                          <td data-rotulo="Nome" className="man-quebra">
                            <strong>{item.nome}</strong>
                          </td>
                          <td className="text-muted man-quebra" data-rotulo="Descrição">
                            {item.descricao ?? '—'}
                          </td>
                          {setores && (
                            <td data-rotulo="Status">
                              <span className={`badge badge-${item.status ?? ''}`}>
                                {item.status === 'active' ? 'Ativo' : 'Inativo'}
                              </span>
                            </td>
                          )}
                          <td className="text-center" data-rotulo="Equipamentos">
                            {!setores && item.equipamentos > 0 ? (
                              <Link
                                className="badge text-bg-light border text-decoration-none"
                                to={`/manutencao/equipamentos?categoria=${item.id}`}
                                title="Ver equipamentos"
                              >
                                {item.equipamentos}
                              </Link>
                            ) : (
                              <span className="badge text-bg-light border">{item.equipamentos}</span>
                            )}
                          </td>
                          <td className="text-end acoes">
                            <div className="d-inline-flex gap-1">
                              {pode('edit') && (
                                <button
                                  type="button"
                                  className="btn btn-outline-warning btn-sm"
                                  title="Editar"
                                  aria-label={`Editar ${item.nome}`}
                                  onClick={() => {
                                    setErroEdicao(null);
                                    setEditando({
                                      id: item.id,
                                      nome: item.nome,
                                      descricao: item.descricao ?? '',
                                      status: item.status ?? 'active',
                                    });
                                  }}
                                >
                                  <i className="bi bi-pencil" aria-hidden="true" />
                                </button>
                              )}
                              {pode('delete') && (
                                <button
                                  type="button"
                                  className="btn btn-outline-danger btn-sm"
                                  title={
                                    item.equipamentos > 0
                                      ? `Em uso por ${item.equipamentos} equipamento(s)`
                                      : 'Excluir'
                                  }
                                  aria-label={
                                    item.equipamentos > 0
                                      ? `${item.nome}: em uso por ${item.equipamentos} equipamento(s)`
                                      : `Excluir ${item.nome}`
                                  }
                                  disabled={item.equipamentos > 0 || excluindo === item.id}
                                  onClick={() => void excluir(item)}
                                >
                                  <i className="bi bi-trash" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
}

/** Aba desconhecida no endereço (o PHP cai em Setores, MA22). */
export function AbaDesconhecidaManutencao() {
  return <PrimeiraAbaManutencao />;
}
