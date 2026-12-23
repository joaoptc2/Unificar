/**
 * "Temas salvos" (admin_appearance.php:255-381; docs/porte-aparencia.md
 * AP48–AP54): salvar a aparência atual como tema, os próprios em cartões
 * (três bolinhas, "em uso", Aplicar, ver em outra aba, excluir) e o
 * "Desfazer" com os estados guardados automaticamente a cada aplicação.
 * As confirmações e os avisos são os do PHP.
 */
import { useId, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Aparencia, OkResposta } from '@unificar/shared';
import { api, BASE, ErroDaApi } from '../../../api';
import { avisar } from '../../../avisos';
import { Carregando } from '../../../componentes/Estados';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;
export const CHAVE_TEMAS = ['aparencia', 'temas'] as const;

function Bolinhas({ cores }: { cores: readonly string[] }) {
  return (
    <span className="d-inline-flex gap-1" aria-hidden="true">
      {cores.map((c, i) => (
        // A cor do tema é dado (vem do banco): por CSSOM, que a CSP permite.
        <span key={i} className="portal-bolinha" style={{ background: c }} />
      ))}
    </span>
  );
}

export function TemasSalvos({ aoMudarAparencia }: { aoMudarAparencia: () => Promise<void> }) {
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: CHAVE_TEMAS,
    queryFn: () => api.get('/aparencia/temas', A.ListaTemas),
  });
  const [novoAberto, setNovoAberto] = useState(false);
  const [retornosAbertos, setRetornosAbertos] = useState(false);
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const idNovo = useId();
  const idRetornos = useId();

  async function recarregar() {
    await cliente.invalidateQueries({ queryKey: CHAVE_TEMAS });
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    try {
      await api.post('/aparencia/temas', A.TemaCriado, { nome, descricao });
      avisar('sucesso', M.temaSalvo);
      setNome('');
      setDescricao('');
      setNovoAberto(false);
      await recarregar();
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : M.temaNaoSalvo);
    } finally {
      setOcupado(false);
    }
  }

  async function aplicar(t: Aparencia.TemaNaLista, pergunta: string) {
    if (!window.confirm(pergunta)) return;
    setOcupado(true);
    try {
      await api.post(`/aparencia/temas/${t.id}/aplicar`, A.TemaAplicado);
      avisar('sucesso', M.temaAplicado);
      await Promise.all([recarregar(), aoMudarAparencia()]);
      window.scrollTo({ top: 0 });
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : M.temaNaoAplicado);
    } finally {
      setOcupado(false);
    }
  }

  async function excluir(t: Aparencia.TemaNaLista) {
    if (!window.confirm(M.confirmarExcluir(t.nome))) return;
    setOcupado(true);
    try {
      await api.excluir(`/aparencia/temas/${t.id}`, OkResposta);
      avisar('sucesso', M.temaExcluido);
      await recarregar();
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : M.temaNaoEncontrado);
    } finally {
      setOcupado(false);
    }
  }

  const lista = consulta.data;
  return (
    <div className="card mb-3">
      <div className="card-header d-flex flex-wrap align-items-center gap-2">
        <span role="heading" aria-level={2}>
          <i className="bi bi-collection me-1" aria-hidden="true" />
          Temas salvos
        </span>
        <span className="small text-muted">
          Aplicar troca a aparência inteira — e o que estava valendo é guardado para desfazer.
        </span>
        <button
          className="btn btn-sm btn-outline-primary ms-auto"
          type="button"
          aria-expanded={novoAberto}
          aria-controls={idNovo}
          onClick={() => setNovoAberto((v) => !v)}
        >
          <i className="bi bi-plus-lg me-1" aria-hidden="true" />
          Salvar a aparência atual como tema
        </button>
      </div>

      <div className={`collapse${novoAberto ? ' show' : ''}`} id={idNovo}>
        <div className="card-body border-bottom bg-body-tertiary">
          <form className="row g-2 align-items-end" onSubmit={(e) => void salvar(e)}>
            <div className="col-12 col-md-4">
              <label className="form-label small" htmlFor="tmNome">
                Nome do tema
              </label>
              <input
                className="form-control form-control-sm"
                name="nome"
                id="tmNome"
                maxLength={80}
                placeholder="Ex.: Campanha Outubro Rosa"
                required
                value={nome}
                onChange={(e) => setNome(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-6">
              <label className="form-label small" htmlFor="tmDesc">
                Descrição (opcional)
              </label>
              <input
                className="form-control form-control-sm"
                name="descricao"
                id="tmDesc"
                maxLength={255}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-2">
              <button className="btn btn-primary btn-sm w-100" disabled={ocupado}>
                <i className="bi bi-check-lg me-1" aria-hidden="true" />
                Salvar
              </button>
            </div>
            <div className="col-12">
              <div className="form-text">
                Guarda TODOS os valores de aparência que estão valendo agora — não só as cores.
              </div>
            </div>
          </form>
        </div>
      </div>

      <div className="card-body">
        {consulta.isPending ? (
          <Carregando texto="Carregando os temas…" />
        ) : consulta.error ? (
          <div className="alert alert-danger small mb-0" role="alert">
            {consulta.error instanceof ErroDaApi
              ? consulta.error.message
              : 'Não foi possível carregar os temas.'}
          </div>
        ) : !lista || lista.proprios.length === 0 ? (
          <p className="text-muted small mb-0">{M.nenhumTema}</p>
        ) : (
          <div className="row g-2">
            {lista.proprios.map((t) => (
              <div className="col-12 col-md-6 col-xl-4" key={t.id}>
                <div
                  className={`border rounded p-2 h-100 d-flex flex-column gap-2${t.emUso ? ' border-primary bg-primary-subtle' : ''}`}
                  data-teste="tema"
                >
                  <div className="d-flex align-items-center gap-2 min-w-0">
                    <Bolinhas cores={t.bolinhas} />
                    <strong className="small text-truncate" title={t.nome}>
                      {t.nome}
                    </strong>
                    {t.emUso && <span className="badge text-bg-primary ms-auto">em uso</span>}
                  </div>
                  {t.descricao && <div className="small text-muted">{t.descricao}</div>}
                  <div className="d-flex flex-wrap gap-1 mt-auto">
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={t.emUso || ocupado}
                      onClick={() => void aplicar(t, M.confirmarAplicar(t.nome))}
                    >
                      <i className="bi bi-check2-circle me-1" aria-hidden="true" />
                      Aplicar<span className="visually-hidden"> o tema {t.nome}</span>
                    </button>
                    <a
                      className="btn btn-sm btn-outline-secondary"
                      href={`${BASE}/admin/aparencia/temas/${t.id}/amostra`}
                      target="_blank"
                      rel="noopener"
                      title="Ver antes de aplicar"
                      aria-label={`Ver antes de aplicar: ${t.nome} (abre em outra aba)`}
                    >
                      <i className="bi bi-eye" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger"
                      title="Excluir"
                      aria-label={`Excluir o tema ${t.nome}`}
                      disabled={ocupado}
                      onClick={() => void excluir(t)}
                    >
                      <i className="bi bi-trash" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {lista && lista.retornos.length > 0 && (
          <div className="mt-3">
            <button
              className="btn btn-link btn-sm p-0 text-decoration-none"
              type="button"
              aria-expanded={retornosAbertos}
              aria-controls={idRetornos}
              onClick={() => setRetornosAbertos((v) => !v)}
            >
              <i className="bi bi-clock-history me-1" aria-hidden="true" />
              {M.desfazer(lista.retornos.length)}
            </button>
            <div className={`collapse mt-2${retornosAbertos ? ' show' : ''}`} id={idRetornos}>
              <p className="small text-muted mb-2">
                Cada vez que um tema é aplicado, a aparência anterior é guardada aqui. Ficam os{' '}
                {lista.retornos.length} mais recentes.
              </p>
              <div className="d-flex flex-wrap gap-2">
                {lista.retornos.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-2"
                    disabled={ocupado}
                    onClick={() => void aplicar(t, M.confirmarVoltar)}
                  >
                    <Bolinhas cores={t.bolinhas} />
                    <span className="small">{t.nome}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
