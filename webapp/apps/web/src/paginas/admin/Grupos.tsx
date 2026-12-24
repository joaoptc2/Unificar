/**
 * Administração > Grupos de permissões (docs/porte-administracao.md
 * AD44–AD47; C/admin.php:898-1072): a lista e o formulário (dados, membros
 * com o filtro, a árvore de permissões e "Excluir grupo").
 *
 * A gravação manda o diff do que ESTA tela mostrou (XA12): as concessões
 * mostradas por módulo e os membros mostrados; o servidor aplica só o que
 * mudou aqui, então uma concessão dada por outra aba não some. Depois de
 * salvar, volta ao formulário do grupo (AD46), relido do servidor. Uma
 * recusa (nome vazio ou repetido) fica no formulário, com o que foi
 * digitado (o PHP voltava à lista).
 */
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar, VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { ArvoreDePermissoes, naOrdemDoCatalogo, type MarcadasPorModulo } from './ArvoreDePermissoes';
import { CHAVES_ADMIN, modulosDaArvore, OPCOES_DE_FORMULARIO, useModulosAdmin } from './comum';

const M = Administracao.MENSAGENS_ADMINISTRACAO;

export function ListaGrupos() {
  useTituloDaTela('Grupos');
  const lista = useQuery({
    queryKey: [...CHAVES_ADMIN.grupos, 'lista'],
    queryFn: () => api.get('/admin/grupos', Administracao.ListaGrupos),
  });
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-diagram-3 me-2" aria-hidden="true" />
          {M.grupos}
        </h1>
        <Link className="btn btn-primary" to="/admin/grupos/novo">
          <i className="bi bi-plus-lg me-1" aria-hidden="true" />
          Novo grupo
        </Link>
      </div>
      <p className="text-muted small">{M.gruposTexto}</p>
      {lista.isPending ? (
        <Carregando />
      ) : lista.isError ? (
        <FalhaAoCarregar erro={lista.error} />
      ) : (
        <div className="card">
          <div className="table-responsive">
            <table className="table table-hover mb-0 align-middle tabela-empilhada" data-teste="lista-grupos">
              <thead>
                <tr>
                  <th scope="col">Grupo</th>
                  <th scope="col" className="text-center">
                    Membros
                  </th>
                  <th scope="col" className="text-center">
                    Permissões
                  </th>
                  <th scope="col">
                    <span className="visually-hidden">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {lista.data.grupos.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center text-muted py-4">
                      {M.nenhumGrupo}
                    </td>
                  </tr>
                )}
                {lista.data.grupos.map((g) => (
                  <tr key={g.id}>
                    <td>
                      <div className="fw-semibold">{g.nome}</div>
                      <div className="small text-muted">{g.descricao ?? ''}</div>
                    </td>
                    <td className="text-center" data-rotulo="Membros">
                      <span className="badge text-bg-secondary">{g.membros}</span>
                    </td>
                    <td className="text-center" data-rotulo="Permissões">
                      <span className="badge text-bg-light border">{g.permissoes}</span>
                    </td>
                    <td className="text-end">
                      <Link
                        className="btn btn-sm btn-outline-primary"
                        title="Editar"
                        aria-label={`Editar o grupo ${g.nome}`}
                        to={`/admin/grupos/${g.id}`}
                      >
                        <i className="bi bi-pencil" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

export function FormularioGrupo() {
  const { id } = useParams();
  const novo = id === undefined;
  useTituloDaTela(novo ? 'Novo grupo' : 'Editar grupo');
  const formulario = useQuery({
    queryKey: [...CHAVES_ADMIN.grupos, 'formulario', id ?? 'novo'],
    queryFn: () => api.get(`/admin/grupos/${id ?? 'novo'}`, Administracao.FormularioGrupo),
    ...OPCOES_DE_FORMULARIO,
  });
  const modulos = useModulosAdmin();
  if (formulario.isPending) return <Carregando />;
  if (formulario.isError) {
    if (formulario.error instanceof ErroDaApi && formulario.error.status === 404) {
      return <VoltarComAviso tipo="erro" texto={formulario.error.message} para="/admin/grupos" />;
    }
    return <FalhaAoCarregar erro={formulario.error} />;
  }
  return (
    <CamposDoGrupo
      key={`${id ?? 'novo'}:${formulario.dataUpdatedAt}`}
      dados={formulario.data}
      ordem={modulosDaArvore(modulos.data?.modulos)}
    />
  );
}

function CamposDoGrupo({
  dados,
  ordem,
}: {
  dados: Administracao.FormularioGrupo;
  ordem: ReturnType<typeof modulosDaArvore>;
}) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const g = dados.grupo;
  const [nome, setNome] = useState(g?.nome ?? '');
  const [descricao, setDescricao] = useState(g?.descricao ?? '');
  const membrosMostrados = useMemo(() => dados.membros.filter((m) => m.marcado).map((m) => m.id), [dados]);
  const [membros, setMembros] = useState<Set<number>>(() => new Set(membrosMostrados));
  const [filtro, setFiltro] = useState('');
  // As concessões que a tela mostrou, por módulo da árvore (XA12).
  const mostradas = useMemo(() => {
    const saida: Record<string, string[]> = {};
    for (const m of ordem) saida[m.slug] = naOrdemDoCatalogo(m.slug, new Set(dados.concessoes[m.slug] ?? []));
    return saida;
  }, [dados, ordem]);
  const [marcadas, setMarcadas] = useState<MarcadasPorModulo>(() => {
    const saida: Record<string, Set<string>> = {};
    for (const [slug, chaves] of Object.entries(dados.concessoes)) saida[slug] = new Set(chaves);
    return saida;
  });
  const [enviando, setEnviando] = useState(false);

  const f = filtro.toLocaleLowerCase('pt-BR');
  const visiveis = dados.membros.filter((m) => `${m.nome} ${m.email}`.toLocaleLowerCase('pt-BR').includes(f));

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    const corpo: Administracao.GravacaoGrupo = {
      nome,
      descricao,
      membros: [...membros],
      membrosMostrados,
      marcadas: {},
      mostradas,
    };
    for (const m of ordem) corpo.marcadas![m.slug] = naOrdemDoCatalogo(m.slug, marcadas[m.slug] ?? new Set());
    try {
      const r = g
        ? await api.put(`/admin/grupos/${g.id}`, Administracao.ResultadoGrupo, corpo)
        : await api.post('/admin/grupos', Administracao.ResultadoGrupo, corpo);
      const destino = `/admin/grupos/${r.id}`;
      avisar('sucesso', r.mensagem, destino);
      await cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.grupos });
      await cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.usuarios });
      await navegar(destino, { replace: !g });
      window.scrollTo(0, 0);
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível salvar o grupo.');
      window.scrollTo(0, 0);
    } finally {
      setEnviando(false);
    }
  }

  async function excluir() {
    if (!g || !window.confirm(M.confirmarExcluirGrupo)) return;
    try {
      const r = await api.excluir(`/admin/grupos/${g.id}`, Administracao.RespostaComAviso);
      avisar('sucesso', r.mensagem, '/admin/grupos');
      // Sai do formulário antes de atualizar a lista: o grupo excluído não é
      // buscado de novo (seria um 404 na tela que está fechando).
      await navegar('/admin/grupos');
      cliente.removeQueries({ queryKey: [...CHAVES_ADMIN.grupos, 'formulario', String(g.id)], exact: true });
      await cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.grupos });
      await cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.usuarios });
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível excluir o grupo.');
      window.scrollTo(0, 0);
    }
  }

  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-diagram-3 me-2" aria-hidden="true" />
        {g ? 'Editar grupo' : 'Novo grupo'}
      </h1>
      <form onSubmit={(e) => void salvar(e)}>
        <div className="row g-3 mb-3">
          <div className="col-12 col-lg-6">
            <div className="card h-100">
              <div className="card-header">
                <h2 className="h6 mb-0 fw-normal">Dados do grupo</h2>
              </div>
              <div className="card-body">
                <div className="mb-3">
                  <label className="form-label" htmlFor="grupo-nome">
                    Nome *
                  </label>
                  <input
                    id="grupo-nome"
                    className="form-control"
                    required
                    maxLength={100}
                    placeholder="ex.: Gestores de RH"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                  />
                </div>
                <div className="mb-0">
                  <label className="form-label" htmlFor="grupo-descricao">
                    Descrição
                  </label>
                  <input
                    id="grupo-descricao"
                    className="form-control"
                    maxLength={255}
                    value={descricao}
                    onChange={(e) => setDescricao(e.target.value)}
                  />
                </div>
              </div>
            </div>
          </div>
          <div className="col-12 col-lg-6">
            <div className="card h-100">
              <div className="card-header d-flex align-items-center gap-2">
                <h2 className="h6 mb-0 fw-normal">Membros</h2>
                <label className="visually-hidden" htmlFor="grupo-filtro">
                  Filtrar membros
                </label>
                <input
                  id="grupo-filtro"
                  type="search"
                  className="form-control form-control-sm ms-auto filtro-membros"
                  placeholder="filtrar..."
                  value={filtro}
                  onChange={(e) => setFiltro(e.target.value)}
                />
              </div>
              <div className="card-body lista-membros" data-teste="membros-do-grupo">
                {visiveis.map((m) => (
                  <div className="form-check" key={m.id}>
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id={`grupo-membro-${m.id}`}
                      checked={membros.has(m.id)}
                      onChange={(e) => {
                        const novo = new Set(membros);
                        if (e.target.checked) novo.add(m.id);
                        else novo.delete(m.id);
                        setMembros(novo);
                      }}
                    />
                    <label className="form-check-label" htmlFor={`grupo-membro-${m.id}`}>
                      {m.inativo ? `${m.nome} (inativo)` : m.nome}{' '}
                      <span className="text-muted small">{m.email}</span>
                    </label>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        <h2 className="h6 text-uppercase text-muted">Permissões do grupo</h2>
        <ArvoreDePermissoes
          modulos={ordem}
          marcadas={marcadas}
          mudar={(slug, chaves) => setMarcadas((atual) => ({ ...atual, [slug]: chaves }))}
        />
        <div className="d-flex gap-2">
          <button className="btn btn-primary" disabled={enviando}>
            <i className="bi bi-check-lg me-1" aria-hidden="true" />
            Salvar grupo
          </button>
          <Link className="btn btn-outline-secondary" to="/admin/grupos">
            Cancelar
          </Link>
        </div>
      </form>
      {g && (
        <div className="mt-2">
          <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => void excluir()}>
            <i className="bi bi-trash me-1" aria-hidden="true" />
            Excluir grupo
          </button>
        </div>
      )}
    </>
  );
}
