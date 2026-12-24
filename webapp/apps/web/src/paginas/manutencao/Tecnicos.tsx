/**
 * Equipe Técnica — M/pages/technicians.php (MA243–MA245): a lista por nome
 * com "N técnico(s) cadastrado(s)", "Novo Técnico", "Editar: <nome>" (com o
 * status no ENUM, XM104) e excluir com a confirmação do PHP. Nome, telefone,
 * e-mail e CREA são dados pessoais: só na tela de quem tem
 * `technicians.view` (nunca em log, rascunho ou endereço). As OS continuam
 * atribuídas a usuários, não a técnicos (DM103).
 */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api } from '../../api';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CarregandoNoCartao,
  FalhaNoCartao,
  ouTraco,
  SemPermissao,
  useManutencao,
} from './comum';
import {
  campoDe,
  CHAVE_GESTAO,
  ErroNaJanela,
  LG,
  mensagemDe,
  rotulo,
  useAlteracoesDoFormulario,
} from './gestao';

const R = Manutencao;

export function Tecnicos() {
  const { pode } = useManutencao();
  useTituloDaTela('Equipe Técnica');
  const cliente = useQueryClient();
  const [edicao, setEdicao] = useState<Manutencao.LinhaTecnico | 'novo' | null>(null);
  const [excluindo, setExcluindo] = useState<number | null>(null);
  const lista = useQuery({
    queryKey: CHAVE_GESTAO.tecnicos,
    queryFn: () => api.get('/manutencao/tecnicos', R.ListaTecnicosResposta),
    enabled: pode('technicians.view'),
  });
  if (!pode('technicians.view')) return <SemPermissao />;

  async function excluir(t: Manutencao.LinhaTecnico) {
    if (excluindo !== null) return;
    if (!window.confirm(`Excluir o técnico '${t.nome}'?`)) return;
    setExcluindo(t.id);
    try {
      const r = await api.excluir(`/manutencao/tecnicos/${t.id}`, R.MensagemResposta);
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao('erro', mensagemDe(falha, 'Não foi possível concluir a operação. Tente novamente.'));
    } finally {
      setExcluindo(null);
      await cliente.invalidateQueries({ queryKey: CHAVE_GESTAO.tecnicos });
    }
  }

  const itens = lista.data?.itens ?? [];
  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-person-badge me-2" aria-hidden="true" />
          Equipe Técnica
        </h1>
        <div className="d-flex gap-2">
          {pode('technicians.create') && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdicao('novo')}>
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo Técnico
            </button>
          )}
        </div>
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-header bg-white fw-semibold">
          <i className="bi bi-people me-1" aria-hidden="true" /> {lista.data ? itens.length : '…'} técnico(s)
          cadastrado(s)
        </div>
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={mensagemDe(lista.error, 'Não foi possível carregar os técnicos.')}
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Equipe técnica</caption>
                <thead>
                  <tr>
                    <th scope="col">Nome</th>
                    <th scope="col">Especialidade</th>
                    <th scope="col">Telefone</th>
                    <th scope="col">Email</th>
                    <th scope="col">CREA</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-4">
                        Nenhum técnico cadastrado.
                      </td>
                    </tr>
                  )}
                  {itens.map((t) => (
                    <tr key={t.id}>
                      <td data-rotulo="Nome" className="man-quebra">
                        <strong>{t.nome}</strong>
                      </td>
                      <td data-rotulo="Especialidade" className="man-quebra">
                        {ouTraco(t.especialidade)}
                      </td>
                      <td data-rotulo="Telefone">{ouTraco(t.telefone)}</td>
                      <td data-rotulo="Email" className="man-quebra">
                        {ouTraco(t.email)}
                      </td>
                      <td data-rotulo="CREA">{ouTraco(t.crea)}</td>
                      <td data-rotulo="Status">
                        <span className={`badge badge-${t.status}`}>
                          {rotulo(R.ROTULOS_STATUS_TECNICO, t.status)}
                        </span>
                      </td>
                      <td className="text-end acoes">
                        <div className="d-inline-flex gap-1">
                          {pode('technicians.edit') && (
                            <button
                              type="button"
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar o técnico ${t.nome}`}
                              onClick={() => setEdicao(t)}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </button>
                          )}
                          {pode('technicians.delete') && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir o técnico ${t.nome}`}
                              aria-disabled={excluindo === t.id}
                              onClick={() => void excluir(t)}
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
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
      </div>

      <Janela
        titulo={edicao === null ? '' : edicao === 'novo' ? 'Novo Técnico' : `Editar: ${edicao.nome}`}
        icone={edicao === 'novo' ? 'bi-person-plus' : 'bi-pencil'}
        aberta={edicao !== null}
        fechar={() => setEdicao(null)}
      >
        {() =>
          edicao !== null && (
            <FormularioDoTecnico
              tecnico={edicao === 'novo' ? null : edicao}
              fechar={() => setEdicao(null)}
              gravado={async () => {
                setEdicao(null);
                await cliente.invalidateQueries({ queryKey: ['manutencao'] });
              }}
            />
          )
        }
      </Janela>
    </>
  );
}

function FormularioDoTecnico({
  tecnico,
  fechar,
  gravado,
}: {
  tecnico: Manutencao.LinhaTecnico | null;
  fechar: () => void;
  gravado: () => Promise<void>;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const alteracoes = useAlteracoesDoFormulario();
  const C = LG.colunas;

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (salvando) return;
    const f = new FormData(e.currentTarget);
    const campo = (n: string) => campoDe(f, n);
    const corpo = {
      nome: campo('nome'),
      especialidade: campo('especialidade'),
      telefone: campo('telefone'),
      email: campo('email'),
      crea: campo('crea'),
    };
    setSalvando(true);
    setErro(null);
    try {
      const r = tecnico
        ? await api.put(`/manutencao/tecnicos/${tecnico.id}`, R.GravacaoGestaoResposta, {
            ...corpo,
            status: campo('status'),
          })
        : await api.post('/manutencao/tecnicos', R.GravacaoGestaoResposta, corpo);
      avisarManutencao(r.tipo, r.mensagem);
      alteracoes.limpar();
      await gravado();
    } catch (falha) {
      setErro(mensagemDe(falha, 'Não foi possível concluir a operação. Tente novamente.'));
      setVez((v) => v + 1);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={(e) => void enviar(e)} onChange={alteracoes.mexeu}>
      <div className="modal-body">
        <ErroNaJanela erro={erro} vez={vez} />
        <div className="row g-3">
          <div className="col-md-6">
            <label className="form-label required" htmlFor="tec-nome">
              Nome
            </label>
            <input
              id="tec-nome"
              type="text"
              className="form-control"
              name="nome"
              required
              maxLength={C.nomeTecnico}
              defaultValue={tecnico?.nome ?? ''}
              autoComplete="off"
            />
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="tec-especialidade">
              Especialidade
            </label>
            <input
              id="tec-especialidade"
              type="text"
              className="form-control"
              name="especialidade"
              maxLength={C.especialidade}
              placeholder={tecnico ? undefined : 'Ex: Eletromecânica'}
              defaultValue={tecnico?.especialidade ?? ''}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="tec-telefone">
              Telefone
            </label>
            <input
              id="tec-telefone"
              type="tel"
              className="form-control"
              name="telefone"
              maxLength={C.telefone}
              defaultValue={tecnico?.telefone ?? ''}
              autoComplete="off"
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="tec-email">
              Email
            </label>
            <input
              id="tec-email"
              type="email"
              className="form-control"
              name="email"
              maxLength={C.emailTecnico}
              defaultValue={tecnico?.email ?? ''}
              autoComplete="off"
            />
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="tec-crea">
              CREA
            </label>
            <input
              id="tec-crea"
              type="text"
              className="form-control"
              name="crea"
              maxLength={C.crea}
              defaultValue={tecnico?.crea ?? ''}
              autoComplete="off"
            />
          </div>
          {tecnico && (
            <div className="col-12">
              <label className="form-label" htmlFor="tec-status">
                Status
              </label>
              <select
                id="tec-status"
                className="form-select"
                name="status"
                defaultValue={
                  Object.hasOwn(R.ROTULOS_STATUS_TECNICO, tecnico.status) ? tecnico.status : 'available'
                }
              >
                {Object.entries(R.ROTULOS_STATUS_TECNICO).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>
      <div className="modal-footer py-2">
        {salvando && (
          <span className="me-auto small text-muted" role="status">
            <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
            Salvando…
          </span>
        )}
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={fechar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary btn-sm" aria-disabled={salvando}>
          <i className="bi bi-check-lg me-1" aria-hidden="true" /> {tecnico ? 'Salvar' : 'Adicionar'}
        </button>
      </div>
    </form>
  );
}
