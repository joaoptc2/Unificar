/**
 * Aba "Setores" — M/views/admin/sectors.php e M/controllers/admin.php
 * (D104–D108): todos os setores não excluídos da unidade (inclusive os
 * inativos), com as contagens de documentos, indicadores e usuários; "Novo
 * setor" (sectors.create), "Editar" (sectors.edit, com o Status) e remover
 * (sectors.delete, com a confirmação do PHP). A janela é a do PHP (Nome,
 * Sigla, Descrição e, na edição, Status).
 *
 * Diferente do PHP só no gesto de erro: a recusa do servidor ("Nome do setor é
 * obrigatório.") aparece dentro da janela, que continua aberta com o que foi
 * digitado (como X9 no formulário de documento).
 */
import { useCallback, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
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

const M = Documentos.MENSAGENS_DOCUMENTOS;
export const CHAVE_CONFIG = ['documentos', 'configuracao'] as const;

interface Edicao {
  id: number | null;
  nome: string;
  codigo: string;
  descricao: string;
  ativo: boolean;
}

export function AbaSetores() {
  const { pode } = usePainel();
  useTituloDaTela('Administração — Setores');
  useChaveDoMenu('mod-documentos');
  const cliente = useQueryClient();
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [removendo, setRemovendo] = useState<number | null>(null);
  const alteracoes = useAlteracoesDaJanela();

  const lista = useQuery({
    queryKey: [...CHAVE_CONFIG, 'setores'],
    queryFn: () => api.get('/documentos/configuracao/setores', Documentos.ListaSetoresConfigResposta),
    enabled: pode('sectors.view'),
  });
  const fechar = useCallback(() => {
    alteracoes.limpar();
    setEdicao(null);
  }, [alteracoes]);

  if (!pode('sectors.view')) return <SemPermissaoNaAba />;

  async function depois() {
    await cliente.invalidateQueries({ queryKey: CHAVE_CONFIG });
    // O seletor de setor e as listas do módulo dependem dos setores.
    await cliente.invalidateQueries({ queryKey: ['documentos'] });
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
    const corpo = {
      nome: edicao.nome,
      codigo: edicao.codigo,
      descricao: edicao.descricao,
      ativo: edicao.ativo,
    };
    try {
      const r =
        edicao.id === null
          ? await api.post('/documentos/configuracao/setores', Documentos.CriacaoConfigResposta, corpo)
          : await api.put(
              `/documentos/configuracao/setores/${edicao.id}`,
              Documentos.MensagemResposta,
              corpo,
            );
      alteracoes.limpar();
      setEdicao(null);
      avisarDocumentos('sucesso', r.mensagem);
      await depois();
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : M.erroCriarSetor);
    } finally {
      setSalvando(false);
    }
  }

  async function remover(s: Documentos.SetorDaConfiguracao) {
    if (!window.confirm(M.confirmarRemoverSetor)) return;
    setRemovendo(s.id);
    try {
      const r = await api.excluir(`/documentos/configuracao/setores/${s.id}`, Documentos.MensagemResposta);
      avisarDocumentos(r.tipo, r.mensagem);
    } catch (falha) {
      avisarDocumentos('erro', falha instanceof ErroDaApi ? falha.message : M.erroRemoverSetor);
    } finally {
      setRemovendo(null);
      await depois();
    }
  }

  function abrir(s: Documentos.SetorDaConfiguracao | null) {
    setErro(null);
    alteracoes.abrir();
    setEdicao(
      s
        ? { id: s.id, nome: s.nome, codigo: s.codigo ?? '', descricao: s.descricao ?? '', ativo: s.ativo }
        : { id: null, nome: '', codigo: '', descricao: '', ativo: true },
    );
  }

  const setores = lista.data?.setores;

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h2 className="h5 mb-1">
            <i className="bi bi-diagram-3 me-2" aria-hidden="true" />
            Setores da unidade
          </h2>
          <p className="text-muted small mb-0">
            Os setores são <strong>independentes</strong>: cada usuário só enxerga os documentos, indicadores
            e planos de ação dos setores em que foi incluído. Use o botão{' '}
            <i className="bi bi-people" aria-label="Usuários do setor" /> para definir quem participa de cada
            setor.
          </p>
        </div>
        {pode('sectors.create') && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => abrir(null)}>
            <i className="bi bi-plus-lg me-1" aria-hidden="true" />
            Novo setor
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
                : 'Não foi possível carregar os setores.'}{' '}
              <button type="button" className="btn btn-link btn-sm" onClick={() => void lista.refetch()}>
                Tentar de novo
              </button>
            </div>
          )}
          {setores && setores.length === 0 && (
            <div className="text-center py-5">
              <i className="bi bi-diagram-3 display-1 text-muted" aria-hidden="true" />
              <p className="text-muted mt-2">Nenhum setor cadastrado.</p>
              <p className="text-muted small">
                Crie setores como UTI, Centro Cirúrgico, PS, etc. e inclua os usuários de cada um.
              </p>
            </div>
          )}
          {setores && setores.length > 0 && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Setores da unidade</caption>
                <thead>
                  <tr>
                    <th scope="col">Setor</th>
                    <th scope="col">Sigla</th>
                    <th scope="col">Descrição</th>
                    <th scope="col" className="text-center">
                      Documentos
                    </th>
                    <th scope="col" className="text-center">
                      Indicadores
                    </th>
                    <th scope="col" className="text-center">
                      Usuários
                    </th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {setores.map((s) => (
                    <tr key={s.id}>
                      <td className="fw-semibold" data-rotulo="Setor">
                        {s.nome}
                      </td>
                      <td data-rotulo="Sigla">
                        <span className="badge bg-light text-dark font-monospace">{ouTraco(s.codigo)}</span>
                      </td>
                      <td className="text-muted small" data-rotulo="Descrição">
                        {ouTraco(s.descricao)}
                      </td>
                      <td className="text-center" data-rotulo="Documentos">
                        <span className="badge bg-primary">{s.documentos}</span>
                      </td>
                      <td className="text-center" data-rotulo="Indicadores">
                        <span className="badge bg-success">{s.indicadores}</span>
                      </td>
                      <td className="text-center" data-rotulo="Usuários">
                        <Link
                          to={`/admin/documentos/setores/${s.id}/usuarios`}
                          className={`badge ${s.usuarios ? 'bg-info' : 'bg-warning text-dark'} text-decoration-none`}
                          title={
                            s.usuarios
                              ? 'Ver e editar os usuários deste setor'
                              : 'Nenhum usuário enxerga este setor'
                          }
                          aria-label={`${s.usuarios} usuário(s) do setor ${s.nome}`}
                        >
                          <i className="bi bi-people me-1" aria-hidden="true" />
                          {s.usuarios}
                        </Link>
                      </td>
                      <td data-rotulo="Status">
                        <span className={`badge ${s.ativo ? 'badge-ativo' : 'badge-desligado'}`}>
                          {s.ativo ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="text-end text-nowrap acoes">
                        <Link
                          to={`/admin/documentos/setores/${s.id}/usuarios`}
                          className="btn btn-outline-info btn-action me-1"
                          title="Usuários do setor"
                          aria-label={`Usuários do setor ${s.nome}`}
                        >
                          <i className="bi bi-people" aria-hidden="true" />
                        </Link>
                        {pode('sectors.edit') && (
                          <button
                            type="button"
                            className="btn btn-outline-warning btn-action me-1"
                            title="Editar"
                            aria-label={`Editar o setor ${s.nome}`}
                            onClick={() => abrir(s)}
                          >
                            <i className="bi bi-pencil" aria-hidden="true" />
                          </button>
                        )}
                        {pode('sectors.delete') && (
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-action"
                            title="Remover"
                            aria-label={`Remover o setor ${s.nome}`}
                            disabled={removendo === s.id}
                            onClick={() => void remover(s)}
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

      <Janela titulo={edicao?.id ? 'Editar Setor' : 'Novo Setor'} aberta={edicao !== null} fechar={fechar}>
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
                  <label className="form-label required" htmlFor="sec-nome">
                    Nome
                  </label>
                  <input
                    id="sec-nome"
                    type="text"
                    className="form-control"
                    required
                    value={edicao.nome}
                    onChange={(e) => {
                      alteracoes.mexeu();
                      setEdicao({ ...edicao, nome: e.target.value });
                    }}
                    placeholder="UTI Adulto, Centro Cirúrgico..."
                  />
                </div>
                <div className="row g-3">
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="sec-sigla">
                      Sigla
                    </label>
                    <input
                      id="sec-sigla"
                      type="text"
                      className="form-control"
                      value={edicao.codigo}
                      onChange={(e) => {
                        alteracoes.mexeu();
                        setEdicao({ ...edicao, codigo: e.target.value });
                      }}
                      placeholder="UTI, CC, PS..."
                    />
                  </div>
                  <div className="col-md-8">
                    <label className="form-label" htmlFor="sec-descricao">
                      Descrição
                    </label>
                    <input
                      id="sec-descricao"
                      type="text"
                      className="form-control"
                      value={edicao.descricao}
                      onChange={(e) => {
                        alteracoes.mexeu();
                        setEdicao({ ...edicao, descricao: e.target.value });
                      }}
                    />
                  </div>
                </div>
                {edicao.id !== null && (
                  <div className="mt-3">
                    <label className="form-label" htmlFor="sec-status">
                      Status
                    </label>
                    <select
                      id="sec-status"
                      className="form-select"
                      value={edicao.ativo ? '1' : '0'}
                      onChange={(e) => {
                        alteracoes.mexeu();
                        setEdicao({ ...edicao, ativo: e.target.value === '1' });
                      }}
                    >
                      <option value="1">Ativo</option>
                      <option value="0">Inativo</option>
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
