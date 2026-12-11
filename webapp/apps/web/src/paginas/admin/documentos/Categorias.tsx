/**
 * Aba "Categorias" — M/views/admin/categories.php e M/controllers/admin.php
 * (D111–D115): todas as categorias por ordem e nome, "Nova categoria"
 * (categories.create), "Editar" (categories.edit, com o Status) e remover
 * (categories.delete, exclusão física, com a confirmação do PHP). Como na aba
 * Setores, a recusa do servidor aparece dentro da janela.
 */
import { useCallback, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { avisarDocumentos } from '../../../avisos';
import { Janela } from '../../../componentes/Janela';
import { useChaveDoMenu } from '../../../menus';
import { useTituloDaTela } from '../../../titulo';
import { ouTraco } from '../../documentos/comum';
import { useAlteracoesDaJanela } from './alteracoesDaJanela';
import { SemPermissaoNaAba, usePainel } from './Painel';
import { CHAVE_CONFIG } from './Setores';

const M = Documentos.MENSAGENS_DOCUMENTOS;

interface Edicao {
  id: number | null;
  nome: string;
  descricao: string;
  icone: string;
  ordem: string;
  ativa: boolean;
}

export function AbaCategorias() {
  const { pode } = usePainel();
  useTituloDaTela('Administração — Categorias de documentos');
  useChaveDoMenu('mod-documentos');
  const cliente = useQueryClient();
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [removendo, setRemovendo] = useState<number | null>(null);
  const alteracoes = useAlteracoesDaJanela();

  const lista = useQuery({
    queryKey: [...CHAVE_CONFIG, 'categorias'],
    queryFn: () => api.get('/documentos/configuracao/categorias', Documentos.ListaCategoriasConfigResposta),
    enabled: pode('categories.view'),
  });
  const fechar = useCallback(() => {
    alteracoes.limpar();
    setEdicao(null);
  }, [alteracoes]);

  if (!pode('categories.view')) return <SemPermissaoNaAba />;

  async function depois() {
    await cliente.invalidateQueries({ queryKey: CHAVE_CONFIG });
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!edicao || salvando) return;
    // web-07: outra pessoa entrou na tela depois de a janela abrir — não envia.
    if (alteracoes.outraPessoa()) {
      fechar();
      return;
    }
    setSalvando(true);
    setErro(null);
    // A ordem vai como foi digitada: o servidor aplica o sanitize_int() do PHP
    // (FILTER_VALIDATE_INT), em que "05", "1e1" e texto viram 0 (fid-03).
    const corpo = {
      nome: edicao.nome,
      descricao: edicao.descricao,
      icone: edicao.icone,
      ordem: edicao.ordem,
      ativa: edicao.ativa,
    };
    try {
      const r =
        edicao.id === null
          ? await api.post('/documentos/configuracao/categorias', Documentos.CriacaoConfigResposta, corpo)
          : await api.put(
              `/documentos/configuracao/categorias/${edicao.id}`,
              Documentos.MensagemResposta,
              corpo,
            );
      alteracoes.limpar();
      setEdicao(null);
      avisarDocumentos('sucesso', r.mensagem);
      await depois();
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : M.erroCriarCategoria);
    } finally {
      setSalvando(false);
    }
  }

  async function remover(c: Documentos.CategoriaDaConfiguracao) {
    if (!window.confirm(M.confirmarRemoverCategoria)) return;
    setRemovendo(c.id);
    try {
      const r = await api.excluir(`/documentos/configuracao/categorias/${c.id}`, Documentos.MensagemResposta);
      avisarDocumentos(r.tipo, r.mensagem);
    } catch (falha) {
      avisarDocumentos('erro', falha instanceof ErroDaApi ? falha.message : M.erroRemoverCategoria);
    } finally {
      setRemovendo(null);
      await depois();
    }
  }

  function abrir(c: Documentos.CategoriaDaConfiguracao | null) {
    setErro(null);
    alteracoes.abrir();
    setEdicao(
      c
        ? {
            id: c.id,
            nome: c.nome,
            descricao: c.descricao ?? '',
            icone: c.icone ?? '',
            ordem: String(c.ordem || 0),
            ativa: c.ativa,
          }
        : { id: null, nome: '', descricao: '', icone: '', ordem: '0', ativa: true },
    );
  }

  const categorias = lista.data?.categorias;

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h2 className="h5 mb-1">
            <i className="bi bi-tags me-2" aria-hidden="true" />
            Categorias de documentos
          </h2>
          <p className="text-muted small mb-0">
            Categorias oferecidas no cadastro de documentos controlados e não controlados.
          </p>
        </div>
        {pode('categories.create') && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => abrir(null)}>
            <i className="bi bi-plus-lg me-1" aria-hidden="true" />
            Nova categoria
          </button>
        )}
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending && (
            <div className="text-center text-muted py-5" role="status">
              <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
              Carregando…
            </div>
          )}
          {lista.isError && (
            <div className="text-center text-danger py-5" role="alert">
              {lista.error instanceof ErroDaApi
                ? lista.error.message
                : 'Não foi possível carregar as categorias.'}{' '}
              <button type="button" className="btn btn-link btn-sm" onClick={() => void lista.refetch()}>
                Tentar de novo
              </button>
            </div>
          )}
          {categorias && categorias.length === 0 && (
            <div className="text-center py-5">
              <i className="bi bi-tags display-1 text-muted" aria-hidden="true" />
              <p className="text-muted mt-2">Nenhuma categoria cadastrada.</p>
            </div>
          )}
          {categorias && categorias.length > 0 && (
            <div className="table-responsive">
              <table className="table table-sm table-hover align-middle mb-0 tabela-empilhada">
                <caption className="visually-hidden">Categorias de documentos</caption>
                <thead>
                  <tr>
                    <th scope="col" className="doc-coluna-icone">
                      Ícone
                    </th>
                    <th scope="col">Categoria</th>
                    <th scope="col">Descrição</th>
                    <th scope="col" className="text-center">
                      Ordem
                    </th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {categorias.map((c) => (
                    <tr key={c.id}>
                      <td data-rotulo="Ícone">
                        <i className={`bi ${c.icone || 'bi-folder'} fs-5 text-primary`} aria-hidden="true" />
                      </td>
                      <td className="fw-semibold" data-rotulo="Categoria">
                        {c.nome}
                      </td>
                      <td className="text-muted small" data-rotulo="Descrição">
                        {ouTraco(c.descricao)}
                      </td>
                      <td className="text-center" data-rotulo="Ordem">
                        <span className="badge bg-light text-dark">{c.ordem}</span>
                      </td>
                      <td data-rotulo="Status">
                        <span className={`badge ${c.ativa ? 'badge-ativo' : 'badge-desligado'}`}>
                          {c.ativa ? 'Ativa' : 'Inativa'}
                        </span>
                      </td>
                      <td className="text-end text-nowrap acoes">
                        {pode('categories.edit') && (
                          <button
                            type="button"
                            className="btn btn-outline-warning btn-action me-1"
                            title="Editar"
                            aria-label={`Editar a categoria ${c.nome}`}
                            onClick={() => abrir(c)}
                          >
                            <i className="bi bi-pencil" aria-hidden="true" />
                          </button>
                        )}
                        {pode('categories.delete') && (
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-action"
                            title="Remover"
                            aria-label={`Remover a categoria ${c.nome}`}
                            disabled={removendo === c.id}
                            onClick={() => void remover(c)}
                          >
                            <i className="bi bi-trash" aria-hidden="true" />
                          </button>
                        )}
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
        titulo={edicao?.id ? 'Editar Categoria' : 'Nova Categoria'}
        aberta={edicao !== null}
        fechar={fechar}
      >
        {() =>
          edicao && (
            <form onSubmit={(e) => void salvar(e)}>
              <div className="modal-body">
                {erro && (
                  <div className="alert alert-danger py-2 small" role="alert">
                    <i className="bi bi-exclamation-circle me-2" aria-hidden="true" />
                    {erro}
                  </div>
                )}
                <div className="mb-3">
                  <label className="form-label required" htmlFor="cat-nome">
                    Nome
                  </label>
                  <input
                    id="cat-nome"
                    type="text"
                    className="form-control"
                    required
                    value={edicao.nome}
                    onChange={(e) => {
                      alteracoes.mexeu();
                      setEdicao({ ...edicao, nome: e.target.value });
                    }}
                    placeholder="POPs, Protocolos Clínicos..."
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="cat-descricao">
                    Descrição
                  </label>
                  <input
                    id="cat-descricao"
                    type="text"
                    className="form-control"
                    value={edicao.descricao}
                    onChange={(e) => {
                      alteracoes.mexeu();
                      setEdicao({ ...edicao, descricao: e.target.value });
                    }}
                  />
                </div>
                <div className="row g-3">
                  <div className="col-md-8">
                    <label className="form-label" htmlFor="cat-icone">
                      Ícone (Bootstrap Icons)
                    </label>
                    <input
                      id="cat-icone"
                      type="text"
                      className="form-control"
                      value={edicao.icone}
                      onChange={(e) => {
                        alteracoes.mexeu();
                        setEdicao({ ...edicao, icone: e.target.value });
                      }}
                      placeholder="bi-list-check, bi-shield-check..."
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="cat-ordem">
                      Ordem
                    </label>
                    <input
                      id="cat-ordem"
                      type="number"
                      className="form-control"
                      min={0}
                      value={edicao.ordem}
                      onChange={(e) => {
                        alteracoes.mexeu();
                        setEdicao({ ...edicao, ordem: e.target.value });
                      }}
                    />
                  </div>
                </div>
                {edicao.id !== null && (
                  <div className="mt-3">
                    <label className="form-label" htmlFor="cat-status">
                      Status
                    </label>
                    <select
                      id="cat-status"
                      className="form-select"
                      value={edicao.ativa ? '1' : '0'}
                      onChange={(e) => {
                        alteracoes.mexeu();
                        setEdicao({ ...edicao, ativa: e.target.value === '1' });
                      }}
                    >
                      <option value="1">Ativa</option>
                      <option value="0">Inativa</option>
                    </select>
                  </div>
                )}
              </div>
              <div className="modal-footer py-2">
                <button type="button" className="btn btn-outline-secondary" onClick={fechar}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={salvando}>
                  <i className="bi bi-check-lg me-1" aria-hidden="true" />
                  Salvar
                </button>
              </div>
            </form>
          )
        }
      </Janela>
    </>
  );
}
