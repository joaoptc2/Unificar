/**
 * Administração > Usuários (docs/porte-administracao.md AD28–AD35;
 * C/admin.php:477-760): a lista, o formulário (novo e edição, com os grupos
 * e "Desativar usuário") e a ficha de permissões fica em FichaPermissoes.tsx.
 *
 * Divergências da tela (§5): a lista é paginada, 50 por página, com o total
 * (XA9; o PHP mostrava até 500); a busca vai no endereço (?busca=, o mesmo
 * que o tradutor gera de m=admin&a=users&q=); uma recusa do servidor fica no
 * formulário, com o que foi digitado (o PHP voltava à lista ou ao formulário
 * vazio).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar, VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { CHAVES_ADMIN, OPCOES_DE_FORMULARIO } from './comum';

const M = Administracao.MENSAGENS_ADMINISTRACAO;

function Paginacao({
  pagina,
  total,
  porPagina,
  ir,
}: {
  pagina: number;
  total: number;
  porPagina: number;
  ir: (p: number) => void;
}) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  if (paginas <= 1) return null;
  // web1-05: aria-disabled (e o clique ignorado) em vez de disabled — com
  // disabled, o botão que tinha o foco (Enter em "Próxima" até a última
  // página) o perdia e ele caía no body. A troca é anunciada na região viva.
  const primeira = pagina <= 1;
  const ultima = pagina >= paginas;
  return (
    <nav aria-label="Páginas da lista de usuários" className="mt-3">
      <p className="visually-hidden" aria-live="polite" aria-atomic="true" data-teste="anuncio-pagina">
        Página {pagina} de {paginas}
      </p>
      <ul className="pagination pagination-sm flex-wrap mb-0">
        <li className={`page-item${primeira ? ' disabled' : ''}`}>
          <button
            type="button"
            className="page-link"
            aria-disabled={primeira}
            onClick={() => {
              if (!primeira) ir(pagina - 1);
            }}
          >
            Anterior
          </button>
        </li>
        <li className="page-item active" aria-current="page">
          <span className="page-link">
            Página {pagina} de {paginas}
          </span>
        </li>
        <li className={`page-item${pagina >= paginas ? ' disabled' : ''}`}>
          <button
            type="button"
            className="page-link"
            aria-disabled={ultima}
            onClick={() => {
              if (!ultima) ir(pagina + 1);
            }}
          >
            Próxima
          </button>
        </li>
      </ul>
    </nav>
  );
}

export function ListaUsuarios() {
  useTituloDaTela(M.usuarios);
  const [params, setParams] = useSearchParams();
  const busca = params.get('busca') ?? '';
  const pagina = Math.max(1, Number.parseInt(params.get('pagina') ?? '1', 10) || 1);
  const [texto, setTexto] = useState(busca);
  useEffect(() => setTexto(busca), [busca]);
  const lista = useQuery({
    queryKey: [...CHAVES_ADMIN.usuarios, 'lista', busca, pagina],
    queryFn: () =>
      api.get(
        `/admin/usuarios?${new URLSearchParams({ busca, pagina: String(pagina) }).toString()}`,
        Administracao.PaginaUsuarios,
      ),
    placeholderData: (anterior) => anterior,
  });
  // web1-05: ?pagina= além do total (uma lista que encolheu, um endereço
  // velho) cai na última página, em vez de "Nenhum usuário encontrado" com o
  // total ao lado.
  const ultimaPagina = lista.data ? Math.max(1, Math.ceil(lista.data.total / lista.data.porPagina)) : 1;
  useEffect(() => {
    if (lista.data && !lista.isPlaceholderData && pagina > ultimaPagina) {
      const novo: Record<string, string> = {};
      if (busca) novo.busca = busca;
      if (ultimaPagina > 1) novo.pagina = String(ultimaPagina);
      setParams(novo, { replace: true });
    }
  }, [lista.data, lista.isPlaceholderData, pagina, ultimaPagina, busca, setParams]);

  function buscar(e: FormEvent) {
    e.preventDefault();
    const q = texto.trim();
    setParams(q ? { busca: q } : {});
  }

  function irPara(p: number) {
    const novo: Record<string, string> = {};
    if (busca) novo.busca = busca;
    if (p > 1) novo.pagina = String(p);
    setParams(novo);
    window.scrollTo(0, 0);
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-people me-2" aria-hidden="true" />
          {M.usuarios}
        </h1>
        <Link className="btn btn-primary" to="/admin/usuarios/novo">
          <i className="bi bi-plus-lg me-1" aria-hidden="true" />
          {M.novoUsuario}
        </Link>
      </div>
      <form className="mb-3" role="search" onSubmit={buscar}>
        <div className="input-group campo-busca">
          <label className="visually-hidden" htmlFor="busca-usuarios">
            {M.buscarUsuarios}
          </label>
          <input
            id="busca-usuarios"
            className="form-control"
            type="search"
            maxLength={190}
            placeholder={M.buscarUsuarios}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
          <button className="btn btn-outline-secondary" aria-label="Buscar">
            <i className="bi bi-search" aria-hidden="true" />
          </button>
        </div>
      </form>
      {lista.isPending ? (
        <Carregando />
      ) : lista.isError ? (
        <FalhaAoCarregar erro={lista.error} />
      ) : (
        <TabelaUsuarios dados={lista.data} irPara={irPara} />
      )}
    </>
  );
}

function TabelaUsuarios({
  dados,
  irPara,
}: {
  dados: Administracao.PaginaUsuarios;
  irPara: (p: number) => void;
}) {
  const colunas = 3 + dados.modulos.length + 2;
  return (
    <>
      <div className="card">
        <div className="table-responsive">
          <table className="table table-hover mb-0 align-middle tabela-empilhada" data-teste="lista-usuarios">
            <thead>
              <tr>
                <th scope="col">Usuário</th>
                <th scope="col">Grupos</th>
                <th scope="col" className="d-md-none">
                  Acessos
                </th>
                {dados.modulos.map((m) => (
                  <th
                    scope="col"
                    className="text-center small d-none d-md-table-cell"
                    title={m.nome}
                    key={m.slug}
                  >
                    <i className={`bi ${m.icone}`} aria-hidden="true" />
                    <span className="visually-hidden">{m.nome}</span>
                  </th>
                ))}
                <th scope="col" className="text-center">
                  Status
                </th>
                <th scope="col">
                  <span className="visually-hidden">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {dados.itens.length === 0 && (
                <tr>
                  <td colSpan={colunas} className="text-center text-muted py-4">
                    Nenhum usuário encontrado.
                  </td>
                </tr>
              )}
              {dados.itens.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="fw-semibold">
                      {u.nome} {u.admin && <span className="badge text-bg-primary">Admin</span>}{' '}
                      {u.origem === 'moodle' && (
                        <span className="badge text-bg-info" title="Autentica via Moodle">
                          <i className="bi bi-mortarboard" aria-hidden="true" />
                          <span className="visually-hidden">Autentica via Moodle</span>
                        </span>
                      )}
                    </div>
                    <div className="small text-muted text-break">
                      {u.email} · {u.usuario}
                    </div>
                  </td>
                  <td data-rotulo="Grupos" className={u.grupos.length === 0 ? 'vazia-no-celular' : undefined}>
                    {u.grupos.map((g) => (
                      <span className="badge text-bg-light border me-1" key={g}>
                        {g}
                      </span>
                    ))}
                  </td>
                  {/* web1-04: no celular, uma linha de selos só com os módulos em
                      que a conta tem permissão (no lugar de uma linha por módulo) */}
                  <td className="d-md-none" data-rotulo="Acessos" data-teste="acessos-celular">
                    {dados.modulos.some((m) => (u.permissoesPorModulo[m.slug] ?? 0) > 0) ? (
                      dados.modulos
                        .filter((m) => (u.permissoesPorModulo[m.slug] ?? 0) > 0)
                        .map((m) => (
                          <span className="badge text-bg-light border me-1 mb-1" key={m.slug}>
                            {m.nome} {u.permissoesPorModulo[m.slug]}
                          </span>
                        ))
                    ) : (
                      <span className="text-muted small">nenhum</span>
                    )}
                  </td>
                  {dados.modulos.map((m) => {
                    const n = u.permissoesPorModulo[m.slug] ?? 0;
                    return (
                      <td className="text-center d-none d-md-table-cell" data-rotulo={m.nome} key={m.slug}>
                        {n > 0 ? (
                          <span className="badge text-bg-success" title={`${n} permissões`}>
                            {n}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="text-center" data-rotulo="Status">
                    {u.ativo ? (
                      <span className="badge text-bg-success">ativo</span>
                    ) : (
                      <span className="badge text-bg-danger">inativo</span>
                    )}
                  </td>
                  <td className="text-end text-nowrap">
                    <Link
                      className="btn btn-sm btn-outline-secondary me-1"
                      title="Permissões"
                      aria-label={`Permissões de ${u.nome}`}
                      to={`/admin/usuarios/${u.id}/permissoes`}
                    >
                      <i className="bi bi-shield-check" aria-hidden="true" />
                    </Link>
                    <Link
                      className="btn btn-sm btn-outline-primary"
                      title="Editar"
                      aria-label={`Editar ${u.nome}`}
                      to={`/admin/usuarios/${u.id}`}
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
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <Paginacao pagina={dados.pagina} total={dados.total} porPagina={dados.porPagina} ir={irPara} />
        <span className="small text-muted mt-3" data-teste="total-usuarios">
          {dados.total} usuário(s)
        </span>
      </div>
    </>
  );
}

export function FormularioUsuario() {
  const { id } = useParams();
  const novo = id === undefined;
  useTituloDaTela(novo ? M.novoUsuario : M.editarUsuario);
  const formulario = useQuery({
    queryKey: [...CHAVES_ADMIN.usuarios, 'formulario', id ?? 'novo'],
    queryFn: () => api.get(`/admin/usuarios/${id ?? 'novo'}`, Administracao.FormularioUsuario),
    // O que a pessoa digita não é trocado por uma busca ao voltar à aba, e a
    // conta reaberta vem sempre do banco (web1-01/02): com a cópia do cache, um
    // grupo incluído pela tela de Grupos (ou a conta desativada em outra aba)
    // voltava ao estado antigo ao salvar só o nome.
    ...OPCOES_DE_FORMULARIO,
  });
  if (formulario.isPending) return <Carregando />;
  if (formulario.isError) {
    if (formulario.error instanceof ErroDaApi && formulario.error.status === 404) {
      return <VoltarComAviso tipo="erro" texto={formulario.error.message} para="/admin/usuarios" />;
    }
    return <FalhaAoCarregar erro={formulario.error} />;
  }
  return <CamposDoUsuario key={`${id ?? 'novo'}:${formulario.dataUpdatedAt}`} dados={formulario.data} />;
}

function CamposDoUsuario({ dados }: { dados: Administracao.FormularioUsuario }) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const u = dados.usuario;
  const [nome, setNome] = useState(u?.nome ?? '');
  const [usuario, setUsuario] = useState(u?.usuario ?? '');
  const [email, setEmail] = useState(u?.email ?? '');
  const [senha, setSenha] = useState('');
  const [trocaObrigatoria, setTrocaObrigatoria] = useState(u?.trocaObrigatoria ?? false);
  const [ativo, setAtivo] = useState(u?.ativo ?? true);
  const [admin, setAdmin] = useState(u?.admin ?? false);
  const mostrados = dados.grupos.filter((g) => g.marcado).map((g) => g.id);
  const [grupos, setGrupos] = useState<Set<number>>(() => new Set(mostrados));
  const [enviando, setEnviando] = useState(false);
  // DA2 (AD113, AD115): em produção, a conta de administrador (e a promoção) é do comando do servidor.
  const contaBloqueada = dados.gravacaoDeAdminBloqueada && (u?.admin ?? false);
  const promocaoBloqueada = dados.gravacaoDeAdminBloqueada;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    const corpo = {
      nome,
      usuario,
      email,
      senha,
      admin,
      ativo,
      trocaObrigatoria,
      grupos: [...grupos],
    };
    try {
      const r = u
        ? await api.put(`/admin/usuarios/${u.id}`, Administracao.UsuarioGravado, {
            ...corpo,
            gruposMostrados: mostrados,
          })
        : await api.post('/admin/usuarios', Administracao.UsuarioGravado, corpo);
      await cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.usuarios });
      // A criação leva à ficha de permissões da conta nova; a edição, à lista (AD32).
      const destino = r.destino === 'permissoes' ? `/admin/usuarios/${r.id}/permissoes` : '/admin/usuarios';
      avisar('sucesso', r.mensagem, destino);
      await navegar(destino);
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível salvar o usuário.');
      window.scrollTo(0, 0);
    } finally {
      setEnviando(false);
    }
  }

  async function desativar() {
    if (!u || !window.confirm(M.confirmarDesativar)) return;
    try {
      const r = await api.post(`/admin/usuarios/${u.id}/desativar`, Administracao.RespostaComAviso);
      await cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.usuarios });
      avisar('sucesso', r.mensagem, '/admin/usuarios');
      await navegar('/admin/usuarios');
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível desativar o usuário.');
      window.scrollTo(0, 0);
    }
  }

  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-person-gear me-2" aria-hidden="true" />
        {u ? M.editarUsuario : M.novoUsuario}
      </h1>
      {contaBloqueada && (
        <div className="alert alert-info">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          {M.contaDeAdministrador}
        </div>
      )}
      <form onSubmit={(e) => void salvar(e)}>
        <fieldset disabled={contaBloqueada} className="row g-3">
          <legend className="visually-hidden">{u ? M.editarUsuario : M.novoUsuario}</legend>
          <div className="col-12 col-lg-6">
            <div className="card h-100">
              <div className="card-header">
                <h2 className="h6 mb-0 fw-normal">Dados do usuário</h2>
              </div>
              <div className="card-body">
                <div className="mb-3">
                  <label className="form-label" htmlFor="usuario-nome">
                    Nome *
                  </label>
                  <input
                    id="usuario-nome"
                    className="form-control"
                    required
                    maxLength={Administracao.LIMITES_CONTA.nome}
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                  />
                </div>
                <div className="row">
                  <div className="col-md-6 mb-3">
                    <label className="form-label" htmlFor="usuario-usuario">
                      Usuário *
                    </label>
                    <input
                      id="usuario-usuario"
                      className="form-control"
                      required
                      autoComplete="off"
                      maxLength={Administracao.LIMITES_CONTA.usuario}
                      value={usuario}
                      onChange={(e) => setUsuario(e.target.value)}
                    />
                  </div>
                  <div className="col-md-6 mb-3">
                    <label className="form-label" htmlFor="usuario-email">
                      E-mail *
                    </label>
                    <input
                      id="usuario-email"
                      type="email"
                      className="form-control"
                      required
                      autoComplete="off"
                      maxLength={Administracao.LIMITES_CONTA.email}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="usuario-senha">
                    Senha {u ? '(em branco = não alterar)' : '*'}
                  </label>
                  <input
                    id="usuario-senha"
                    type="password"
                    className="form-control"
                    autoComplete="new-password"
                    minLength={8}
                    required={!u}
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                  />
                  {u?.origem === 'moodle' && (
                    <div className="form-text">
                      <i className="bi bi-mortarboard me-1" aria-hidden="true" />
                      Conta vinculada ao Moodle — senha local é opcional.
                    </div>
                  )}
                </div>
                <div className="form-check form-switch mb-2">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    role="switch"
                    id="usuario-fpc"
                    checked={trocaObrigatoria}
                    onChange={(e) => setTrocaObrigatoria(e.target.checked)}
                  />
                  <label className="form-check-label" htmlFor="usuario-fpc">
                    Exigir troca de senha no próximo login
                  </label>
                </div>
                <div className="form-check form-switch mb-2">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    role="switch"
                    id="usuario-ativo"
                    checked={ativo}
                    onChange={(e) => setAtivo(e.target.checked)}
                  />
                  <label className="form-check-label" htmlFor="usuario-ativo">
                    Ativo
                  </label>
                </div>
                <div className="form-check form-switch">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    role="switch"
                    id="usuario-admin"
                    checked={admin}
                    disabled={promocaoBloqueada}
                    aria-describedby={promocaoBloqueada ? 'usuario-admin-aviso' : undefined}
                    onChange={(e) => setAdmin(e.target.checked)}
                  />
                  <label className="form-check-label" htmlFor="usuario-admin">
                    Administrador global{' '}
                    <span className="text-muted small">(todas as permissões em todos os módulos)</span>
                  </label>
                  {promocaoBloqueada && !contaBloqueada && (
                    <div className="form-text" id="usuario-admin-aviso">
                      {M.contaDeAdministrador}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="col-12 col-lg-6">
            <div className="card h-100">
              <div className="card-header">
                <h2 className="h6 mb-0 fw-normal">Grupos</h2>
              </div>
              <div className="card-body">
                <p className="small text-muted">
                  O usuário herda todas as permissões dos grupos marcados. Ajustes finos são feitos em{' '}
                  <strong>Permissões</strong> após salvar.
                </p>
                {dados.grupos.length === 0 && (
                  <p className="text-muted small">
                    Nenhum grupo criado ainda — <Link to="/admin/grupos/novo">criar grupo</Link>.
                  </p>
                )}
                {dados.grupos.map((g) => (
                  <div className="form-check" key={g.id}>
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id={`usuario-grupo-${g.id}`}
                      checked={grupos.has(g.id)}
                      onChange={(e) => {
                        const novo = new Set(grupos);
                        if (e.target.checked) novo.add(g.id);
                        else novo.delete(g.id);
                        setGrupos(novo);
                      }}
                    />
                    <label className="form-check-label" htmlFor={`usuario-grupo-${g.id}`}>
                      {g.nome}
                      {g.descricao && <span className="text-muted small"> — {g.descricao}</span>}
                    </label>
                  </div>
                ))}
                {u && (
                  <>
                    <hr />
                    <Link
                      className="btn btn-outline-secondary btn-sm"
                      to={`/admin/usuarios/${u.id}/permissoes`}
                    >
                      <i className="bi bi-shield-check me-1" aria-hidden="true" />
                      Editar permissões individuais
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        </fieldset>
        <div className="mt-3 d-flex gap-2">
          <button className="btn btn-primary" disabled={enviando || contaBloqueada}>
            <i className="bi bi-check-lg me-1" aria-hidden="true" />
            Salvar
          </button>
          <Link className="btn btn-outline-secondary" to="/admin/usuarios">
            Cancelar
          </Link>
        </div>
      </form>
      {u && !u.propriaConta && !contaBloqueada && (
        <div className="mt-2">
          <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => void desativar()}>
            <i className="bi bi-person-x me-1" aria-hidden="true" />
            Desativar usuário
          </button>
        </div>
      )}
    </>
  );
}
