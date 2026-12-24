/**
 * Listas dos menus — E/pages/config.php (EF79-EF82): procedimentos (com os
 * selos "90d" e "inativo") e médicos; adicionar, ativar/inativar e remover,
 * este com a confirmação do PHP (`Remover "nome"?`, o data-confirm). As
 * mensagens são as do PHP; alternar não mostra mensagem, como lá.
 *
 * web2-01: um nome digitado e ainda não adicionado conta como "algo por
 * salvar" para a sessão (a faixa de outra pessoa mantém a tela; Sair pergunta).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Enfermagem } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { AVISO_ALTERACOES_DA_TELA, registrarAlteracoes } from '../../sessao';
import { useTituloDaTela } from '../../titulo';
import { avisarERolar, CHAVE, Exige, M, useTravaDeEnvio } from './comum';

export function Listas() {
  return (
    <Exige chave="ccih.config">
      <ListasDosMenus />
    </Exige>
  );
}

type Acao = () => Promise<Enfermagem.AcaoListaResposta>;

/** O nome digitado no "adicionar" e ainda não gravado (web2-01). */
function useNomeNaoAdicionado(nome: string) {
  useEffect(() => registrarAlteracoes(() => nome.trim() !== '', AVISO_ALTERACOES_DA_TELA), [nome]);
}

function ListasDosMenus() {
  useTituloDaTela('Listas');
  const cliente = useQueryClient();
  const listas = useQuery({
    queryKey: [...CHAVE, 'listas'],
    queryFn: () => api.get('/enfermagem/listas', Enfermagem.ListasResposta),
  });
  const trava = useTravaDeEnvio();
  const acao = useMutation({
    mutationFn: (f: Acao) => f(),
    onSuccess: async (r) => {
      // Procedimentos e médicos mudam os menus do cadastro e dos filtros também.
      await cliente.invalidateQueries({ queryKey: CHAVE });
      if (r.mensagem !== null) avisarERolar('sucesso', r.mensagem);
    },
    onError: (e) =>
      avisarERolar('erro', e instanceof ErroDaApi ? e.message : 'Não foi possível gravar. Tente novamente.'),
    onSettled: trava.liberar,
  });
  /** Uma ação por vez (o duplo clique não grava duas). */
  const executar = (f: Acao): Promise<Enfermagem.AcaoListaResposta> =>
    trava.tomar() ? acao.mutateAsync(f) : Promise.reject(new Error('ocupado'));

  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-list-ul me-2" aria-hidden="true" />
        Listas
      </h1>
      <p className="text-muted">
        As opções que aparecem nos menus do cadastro. Procedimentos com prótese entram com 90 dias de
        vigilância (ANVISA).
      </p>
      {listas.isPending ? (
        <Carregando />
      ) : listas.isError ? (
        <FalhaAoCarregar erro={listas.error} />
      ) : (
        <div className="row g-3">
          <div className="col-12 col-lg-7">
            <ListaCortada
              mostrados={listas.data.procedimentos.length}
              total={listas.data.totais.procedimentos}
              oque="procedimentos"
            />
            <Procedimentos itens={listas.data.procedimentos} executar={executar} ocupado={acao.isPending} />
          </div>
          <div className="col-12 col-lg-5">
            <ListaCortada
              mostrados={listas.data.medicos.length}
              total={listas.data.totais.medicos}
              oque="médicos"
            />
            <Medicos itens={listas.data.medicos} executar={executar} ocupado={acao.isPending} />
          </div>
        </div>
      )}
    </>
  );
}

/**
 * seg2-01 (XE23): a lista vem com no máximo TETO_NOMES_POR_RESPOSTA itens;
 * acima disso, a tela diz quantos há e quantos mostra.
 */
function ListaCortada({ mostrados, total, oque }: { mostrados: number; total: number; oque: string }) {
  if (total <= mostrados) return null;
  const n = (v: number) => v.toLocaleString('pt-BR');
  return (
    <div className="alert alert-warning small py-2" role="status">
      Há {n(total)} {oque} na lista; aparecem os primeiros {n(mostrados)} (por ordem e nome).
    </div>
  );
}

interface PropsLista<T> {
  itens: T[];
  executar: (f: Acao) => Promise<Enfermagem.AcaoListaResposta>;
  ocupado: boolean;
}

function BotoesDoItem({
  nome,
  ativo,
  ocupado,
  alternar,
  remover,
}: {
  nome: string;
  ativo: boolean;
  ocupado: boolean;
  alternar: () => void;
  remover: () => void;
}) {
  return (
    <span className="text-nowrap">
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary py-0 px-1 me-1"
        title="Ativar/inativar"
        // web1-06: rótulo de ação, sem aria-pressed (os dois juntos anunciavam
        // "Inativar …, pressionado", como se já estivesse inativo).
        aria-label={`${ativo ? 'Inativar' : 'Ativar'} "${nome}"`}
        disabled={ocupado}
        onClick={alternar}
      >
        <i className={`bi bi-${ativo ? 'toggle-on' : 'toggle-off'}`} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-danger py-0 px-1"
        aria-label={`Remover "${nome}"`}
        title="Remover"
        disabled={ocupado}
        onClick={() => {
          if (window.confirm(M.confirmarRemover(nome))) remover();
        }}
      >
        <i className="bi bi-trash" aria-hidden="true" />
      </button>
    </span>
  );
}

function Procedimentos({ itens, executar, ocupado }: PropsLista<Enfermagem.ProcedimentoNaLista>) {
  const [nome, setNome] = useState('');
  const [protese, setProtese] = useState(false);
  useNomeNaoAdicionado(nome);

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    try {
      await executar(() =>
        api.post('/enfermagem/listas/procedimentos', Enfermagem.AcaoListaResposta, { nome, protese }),
      );
      setNome('');
      setProtese(false);
    } catch {
      // O aviso de erro já apareceu; o que foi digitado fica.
    }
  }

  return (
    <section className="card" aria-labelledby="enf-l-procs">
      <div className="card-header">
        <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-l-procs">
          Procedimentos
        </h2>
      </div>
      <div className="card-body">
        <form className="row g-2 align-items-end mb-3" onSubmit={(e) => void adicionar(e)}>
          <div className="col-12 col-md-7">
            <label className="form-label small mb-1" htmlFor="enf-l-proc-nome">
              Novo procedimento
            </label>
            <input
              id="enf-l-proc-nome"
              className="form-control form-control-sm"
              maxLength={Enfermagem.TAMANHOS.nomeProcedimento}
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
          </div>
          <div className="col-7 col-md-3">
            <div className="form-check form-switch mt-3">
              <input
                className="form-check-input"
                type="checkbox"
                role="switch"
                id="p_prot"
                checked={protese}
                onChange={(e) => setProtese(e.target.checked)}
              />
              <label className="form-check-label small" htmlFor="p_prot">
                Prótese (90d)
              </label>
            </div>
          </div>
          <div className="col-5 col-md-2">
            <button type="submit" className="btn btn-primary btn-sm w-100" disabled={ocupado}>
              Adicionar
            </button>
          </div>
        </form>
        <div className="table-responsive">
          <table className="table table-sm align-middle mb-0">
            <caption className="visually-hidden">Procedimentos</caption>
            <tbody>
              {itens.map((p) => (
                <tr key={p.id} className={p.ativo ? '' : 'text-muted'}>
                  <td>
                    {p.nome}
                    {p.protesePadrao && <span className="badge text-bg-dark ms-1">90d</span>}
                    {!p.ativo && <span className="badge text-bg-light border ms-1">inativo</span>}
                  </td>
                  <td className="text-end text-nowrap">
                    <BotoesDoItem
                      nome={p.nome}
                      ativo={p.ativo}
                      ocupado={ocupado}
                      alternar={() =>
                        void executar(() =>
                          api.post(
                            `/enfermagem/listas/procedimentos/${p.id}/alternar`,
                            Enfermagem.AcaoListaResposta,
                          ),
                        ).catch(() => undefined)
                      }
                      remover={() =>
                        void executar(() =>
                          api.excluir(
                            `/enfermagem/listas/procedimentos/${p.id}`,
                            Enfermagem.AcaoListaResposta,
                          ),
                        ).catch(() => undefined)
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function Medicos({ itens, executar, ocupado }: PropsLista<Enfermagem.MedicoNaLista>) {
  const [nome, setNome] = useState('');
  useNomeNaoAdicionado(nome);

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    try {
      await executar(() => api.post('/enfermagem/listas/medicos', Enfermagem.AcaoListaResposta, { nome }));
      setNome('');
    } catch {
      // O aviso de erro já apareceu; o que foi digitado fica.
    }
  }

  return (
    <section className="card" aria-labelledby="enf-l-meds">
      <div className="card-header">
        <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-l-meds">
          Médicos
        </h2>
      </div>
      <div className="card-body">
        <form className="row g-2 align-items-end mb-3" onSubmit={(e) => void adicionar(e)}>
          <div className="col-8">
            <label className="form-label small mb-1" htmlFor="enf-l-med-nome">
              Novo médico
            </label>
            <input
              id="enf-l-med-nome"
              className="form-control form-control-sm"
              maxLength={Enfermagem.TAMANHOS.nomeMedico}
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
          </div>
          <div className="col-4">
            <button type="submit" className="btn btn-primary btn-sm w-100" disabled={ocupado}>
              Adicionar
            </button>
          </div>
        </form>
        {itens.length === 0 ? (
          <p className="text-muted small mb-0">
            Nenhum médico cadastrado. Os nomes digitados no cadastro de cirurgias também viram sugestões.
          </p>
        ) : (
          <ul className="list-group list-group-flush" aria-label="Médicos">
            {itens.map((m) => (
              <li
                key={m.id}
                className={`list-group-item d-flex justify-content-between align-items-center gap-2${m.ativo ? '' : ' text-muted'}`}
              >
                <span>
                  {m.nome}
                  {!m.ativo && (
                    <>
                      {' '}
                      <span className="badge text-bg-light border">inativo</span>
                    </>
                  )}
                </span>
                <BotoesDoItem
                  nome={m.nome}
                  ativo={m.ativo}
                  ocupado={ocupado}
                  alternar={() =>
                    void executar(() =>
                      api.post(`/enfermagem/listas/medicos/${m.id}/alternar`, Enfermagem.AcaoListaResposta),
                    ).catch(() => undefined)
                  }
                  remover={() =>
                    void executar(() =>
                      api.excluir(`/enfermagem/listas/medicos/${m.id}`, Enfermagem.AcaoListaResposta),
                    ).catch(() => undefined)
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
