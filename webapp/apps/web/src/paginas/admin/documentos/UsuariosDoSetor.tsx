/**
 * "Usuários do setor" — M/views/admin/sector_users.php (D109, D110): quem
 * estiver marcado enxerga os documentos do setor. Todos os usuários ativos,
 * por nome; filtro por nome, usuário ou e-mail que esconde sem desmarcar;
 * "Marcar visíveis" / "Desmarcar visíveis"; o contador "<marcados> de
 * <total> usuário(s)" (antes de mexer, os vínculos gravados — inclusive de
 * inativos, como o PHP conta: PD12) e "Salvar usuários do setor" com a lista
 * COMPLETA de marcados (sectors.assign). Sem sectors.assign, as caixas ficam
 * desabilitadas e aparece o aviso do PHP.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { avisarDocumentos, VoltarComAviso } from '../../../avisos';
import { Carregando, FalhaAoCarregar } from '../../../componentes/Estados';
import { useChaveDoMenu } from '../../../menus';
import { registrarAlteracoes } from '../../../sessao';
import { useTituloDaTela } from '../../../titulo';
import { ouTraco } from '../../documentos/comum';
import { SemPermissaoNaAba, usePainel } from './Painel';
import { CHAVE_CONFIG } from './Setores';

const M = Documentos.MENSAGENS_DOCUMENTOS;

export function UsuariosDoSetor() {
  const { pode } = usePainel();
  const id = Number(useParams().id);
  const valido = Number.isInteger(id) && id > 0;
  const consulta = useQuery({
    queryKey: [...CHAVE_CONFIG, 'setor', id, 'usuarios'],
    queryFn: () =>
      api.get(`/documentos/configuracao/setores/${id}/usuarios`, Documentos.UsuariosDoSetorResposta),
    enabled: valido && pode('sectors.view'),
    retry: false,
    // web-04: nem o foco da janela nem a volta da rede buscam de novo — a
    // lista seria remontada (key abaixo) e as caixas marcadas, o filtro e o
    // contador voltariam ao que está gravado, sem aviso.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const nome = consulta.data?.setor.nome;
  useTituloDaTela(nome !== undefined ? `Administração — Usuários do setor — ${nome}` : null);
  useChaveDoMenu('mod-documentos');

  if (!pode('sectors.view')) return <SemPermissaoNaAba />;
  if (!valido || (consulta.error instanceof ErroDaApi && consulta.error.status === 404)) {
    return (
      <VoltarComAviso documentos tipo="erro" texto={M.setorNaoEncontrado} para="/admin/documentos/setores" />
    );
  }
  // web-09: com a lista já na tela, um erro de uma busca nova (a sessão caiu)
  // não a troca pela página de erro — a faixa da sessão explica, e as caixas
  // marcadas ficam onde estavam.
  if (consulta.data) return <Lista key={consulta.dataUpdatedAt} dados={consulta.data} />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  return <Carregando />;
}

function Lista({ dados }: { dados: Documentos.UsuariosDoSetorResposta }) {
  const { pode } = usePainel();
  const cliente = useQueryClient();
  const podeAtribuir = pode('sectors.assign');
  const [marcados, setMarcados] = useState(() => new Set(dados.vinculados));
  const [mexeu, setMexeu] = useState(false);
  const [filtro, setFiltro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const total = dados.usuarios.length;
  // A faixa da sessão sabe que há marcações não salvas.
  useEffect(() => registrarAlteracoes(() => mexeu), [mexeu]);

  const termo = filtro.trim().toLowerCase();
  const visiveis = useMemo(
    () =>
      new Set(
        dados.usuarios
          .filter((u) =>
            termo === ''
              ? true
              : `${u.nome} ${u.usuario ?? ''} ${u.email ?? ''}`.toLowerCase().includes(termo),
          )
          .map((u) => u.id),
      ),
    [dados.usuarios, termo],
  );
  // O contador do PHP: antes de mexer, os vínculos gravados (count($linkedSet));
  // depois, as caixas marcadas da tela.
  const contados = mexeu ? dados.usuarios.filter((u) => marcados.has(u.id)).length : dados.vinculados.length;

  function alternar(uid: number, sim: boolean) {
    setMexeu(true);
    setMarcados((m) => {
      const n = new Set(m);
      if (sim) n.add(uid);
      else n.delete(uid);
      return n;
    });
  }

  function emMassa(sim: boolean) {
    setMexeu(true);
    setMarcados((m) => {
      const n = new Set(m);
      for (const u of dados.usuarios) {
        if (!visiveis.has(u.id)) continue; // só as visíveis
        if (sim) n.add(u.id);
        else n.delete(u.id);
      }
      return n;
    });
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (salvando) return;
    setSalvando(true);
    // A lista COMPLETA das caixas marcadas da tela (as escondidas pelo filtro continuam).
    const usuarioIds = dados.usuarios.filter((u) => marcados.has(u.id)).map((u) => u.id);
    let gravou = false;
    try {
      const r = await api.put(
        `/documentos/configuracao/setores/${dados.setor.id}/usuarios`,
        Documentos.SalvarUsuariosDoSetorResposta,
        { usuarioIds },
      );
      gravou = true;
      avisarDocumentos('sucesso', r.mensagem);
    } catch (falha) {
      avisarDocumentos('erro', falha instanceof ErroDaApi ? falha.message : M.erroGravarUsuariosDoSetor);
    } finally {
      setSalvando(false);
      window.scrollTo(0, 0);
    }
    // web-09: só depois de gravar a lista volta ao que está no banco. Com a
    // gravação recusada (a sessão caiu, a rede caiu), as marcações ficam
    // para o Salvar seguinte — a faixa promete que "continua aqui".
    if (gravou) {
      await cliente.invalidateQueries({ queryKey: CHAVE_CONFIG });
      await cliente.invalidateQueries({ queryKey: ['documentos'] });
    }
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h2 className="h5 mb-1">
            <i className="bi bi-people me-2" aria-hidden="true" />
            Usuários do setor{' '}
            <span className="badge bg-primary-subtle text-primary border border-primary-subtle align-middle">
              {dados.setor.nome}
            </span>
          </h2>
          <p className="text-muted small mb-0">
            Quem estiver marcado aqui enxerga os documentos, indicadores e planos de ação deste setor — e
            apenas os dos setores em que estiver incluído.
          </p>
        </div>
        <Link to="/admin/documentos/setores" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" />
          Voltar aos setores
        </Link>
      </div>

      {!podeAtribuir && (
        <div className="alert alert-info py-2 small">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          Você pode consultar os usuários deste setor, mas não alterá-los (permissão{' '}
          <code>sectors.assign</code>).
        </div>
      )}

      <form onSubmit={(e) => void salvar(e)} aria-label={`Usuários do setor ${dados.setor.nome}`}>
        <div className="card border-0 shadow-sm">
          <div className="card-header bg-transparent d-flex flex-wrap gap-2 align-items-center">
            <div className="input-group input-group-sm doc-filtro-usuarios">
              <span className="input-group-text">
                <i className="bi bi-search" aria-hidden="true" />
              </span>
              <input
                type="search"
                className="form-control"
                placeholder="Filtrar por nome, usuário ou e-mail"
                autoComplete="off"
                aria-label="Filtrar usuários"
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
              />
            </div>
            {podeAtribuir && (
              <div className="btn-group btn-group-sm ms-auto">
                <button type="button" className="btn btn-outline-secondary" onClick={() => emMassa(true)}>
                  Marcar visíveis
                </button>
                <button type="button" className="btn btn-outline-secondary" onClick={() => emMassa(false)}>
                  Desmarcar visíveis
                </button>
              </div>
            )}
            <span className={`small text-muted${podeAtribuir ? '' : ' ms-auto'}`} aria-live="polite">
              <span data-teste="contador-usuarios">{contados}</span> de {total} usuário(s)
            </span>
          </div>
          <div className="card-body p-0">
            {total === 0 ? (
              <div className="text-center py-5 text-muted">
                <i className="bi bi-people display-1" aria-hidden="true" />
                <p className="mt-2 mb-0">Nenhum usuário ativo na plataforma.</p>
              </div>
            ) : (
              <div className="table-responsive doc-usuarios-rolagem">
                <table className="table table-sm table-hover align-middle mb-0 tabela-empilhada">
                  <caption className="visually-hidden">Usuários ativos da plataforma</caption>
                  <thead className="sticky-top">
                    <tr>
                      <th scope="col" className="doc-coluna-caixa">
                        <span className="visually-hidden">Incluído</span>
                      </th>
                      <th scope="col">Nome</th>
                      <th scope="col">Usuário</th>
                      <th scope="col">E-mail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dados.usuarios.map((u) => (
                      <tr key={u.id} hidden={!visiveis.has(u.id)}>
                        <td>
                          <input
                            className="form-check-input"
                            type="checkbox"
                            id={`secu${u.id}`}
                            checked={marcados.has(u.id)}
                            disabled={!podeAtribuir}
                            onChange={(e) => alternar(u.id, e.target.checked)}
                          />
                        </td>
                        <td data-rotulo="Nome">
                          <label className="mb-0 fw-semibold" htmlFor={`secu${u.id}`}>
                            {u.nome}
                          </label>
                        </td>
                        <td className="small text-muted font-monospace" data-rotulo="Usuário">
                          {ouTraco(u.usuario)}
                        </td>
                        <td className="small text-muted doc-quebra" data-rotulo="E-mail">
                          {ouTraco(u.email)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {podeAtribuir && total > 0 && (
            <div className="card-footer bg-transparent d-flex justify-content-end gap-2">
              <Link to="/admin/documentos/setores" className="btn btn-outline-secondary">
                Cancelar
              </Link>
              <button type="submit" className="btn btn-primary" disabled={salvando}>
                <i className="bi bi-check-lg me-1" aria-hidden="true" />
                Salvar usuários do setor
              </button>
            </div>
          )}
        </div>
      </form>
    </>
  );
}
