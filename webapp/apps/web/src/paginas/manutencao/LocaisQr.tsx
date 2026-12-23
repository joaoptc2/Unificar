/**
 * Locais com QR Code — M/pages/qr_locations.php (MA76, MA77): a lista com o
 * link público no formato antigo (o que vai impresso no QR da parede, DM7)
 * e o botão de copiar, as janelas "Novo local" e "Editar: <nome>" e o
 * excluir com a confirmação do PHP. A tela não desenha QR (o PHP só dá o
 * link).
 *
 * XM10: o setor atual de um local, se inativo, continua na lista da janela
 * de edição (marcado); XM20: status no ENUM e nome vazio recusado; XM21:
 * local que não existe mais responde "Local não encontrado.".
 */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { BotaoCopiar } from '../../componentes/BotaoCopiar';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CarregandoNoCartao,
  CHAVE,
  FalhaNoCartao,
  M,
  SeloAtivo,
  SemPermissao,
  useManutencao,
} from './comum';

const R = Manutencao;

interface Edicao {
  id: number | null;
  nome: string;
  setorId: string;
  status: string;
  descricao: string;
}

export function LocaisQr() {
  const { pode } = useManutencao();
  useTituloDaTela('QR Codes');
  const cliente = useQueryClient();
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState<number | null>(null);
  const lista = useQuery({
    queryKey: CHAVE.locais,
    queryFn: () => api.get('/manutencao/locais-qr', R.ListaLocaisQrResposta),
    enabled: pode('qr_locations.view'),
  });

  if (!pode('qr_locations.view')) return <SemPermissao />;

  function abrir(l: Manutencao.LocalQr | null) {
    setErro(null);
    setEdicao(
      l
        ? {
            id: l.id,
            nome: l.nome,
            setorId: l.setorId ? String(l.setorId) : '0',
            status: l.status,
            descricao: l.descricao ?? '',
          }
        : { id: null, nome: '', setorId: '0', status: 'active', descricao: '' },
    );
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!edicao || salvando) return;
    setSalvando(true);
    setErro(null);
    const corpo = { nome: edicao.nome, setorId: edicao.setorId, descricao: edicao.descricao };
    try {
      const r =
        edicao.id === null
          ? await api.post('/manutencao/locais-qr', R.CriacaoLocalQrResposta, corpo)
          : await api.put(`/manutencao/locais-qr/${edicao.id}`, R.MensagemResposta, {
              ...corpo,
              status: edicao.status,
            });
      avisarManutencao(r.tipo, r.mensagem);
      setEdicao(null);
      await cliente.invalidateQueries({ queryKey: CHAVE.locais });
    } catch (falha) {
      setErro(
        falha instanceof ErroDaApi ? falha.message : 'Não foi possível salvar o local. Tente novamente.',
      );
    } finally {
      setSalvando(false);
    }
  }

  async function excluir(l: Manutencao.LocalQr) {
    if (!window.confirm(M.confirmarExcluirLocal(l.nome))) return;
    setExcluindo(l.id);
    try {
      const r = await api.excluir(`/manutencao/locais-qr/${l.id}`, R.MensagemResposta);
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao(
        'erro',
        falha instanceof ErroDaApi ? falha.message : 'Não foi possível excluir o local. Tente novamente.',
      );
    } finally {
      setExcluindo(null);
      await cliente.invalidateQueries({ queryKey: CHAVE.locais });
    }
  }

  const itens = lista.data?.itens ?? [];
  // Novo local: só os setores ativos; edição: os ativos e o atual (mesmo inativo).
  const setoresDaJanela = (lista.data?.setores ?? []).filter(
    (s) => s.ativo || (edicao?.id !== null && String(s.id) === edicao?.setorId),
  );

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-qr-code me-2" aria-hidden="true" />
          Locais com QR Code
        </h1>
        {pode('qr_locations.create') && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => abrir(null)}>
            <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo local
          </button>
        )}
      </div>

      <div className="alert alert-info">
        <i className="bi bi-info-circle me-1" aria-hidden="true" />
        Cada local gera um link único. Imprima o QR Code e cole na parede do ambiente. Qualquer pessoa pode
        escanear para solicitar limpeza ou manutenção sem precisar de login.
      </div>

      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending && <CarregandoNoCartao />}
          {lista.isError && (
            <FalhaNoCartao
              mensagem={
                lista.error instanceof ErroDaApi
                  ? lista.error.message
                  : 'Não foi possível carregar os locais.'
              }
              tentar={() => void lista.refetch()}
            />
          )}
          {lista.data && (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Locais com QR Code</caption>
                <thead>
                  <tr>
                    <th scope="col">Local</th>
                    <th scope="col">Setor</th>
                    <th scope="col">Status</th>
                    <th scope="col">Link</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-center text-muted py-4">
                        Nenhum local cadastrado.
                      </td>
                    </tr>
                  )}
                  {itens.map((l) => (
                    <tr key={l.id}>
                      <td data-rotulo="Local" className="man-quebra">
                        <strong>{l.nome}</strong>
                        {l.descricao && (
                          <>
                            <br />
                            <small className="text-muted">{l.descricao}</small>
                          </>
                        )}
                      </td>
                      <td data-rotulo="Setor">{l.setor ?? '—'}</td>
                      <td data-rotulo="Status">
                        <SeloAtivo valor={l.status} />
                      </td>
                      <td data-rotulo="Link">
                        <div className="input-group input-group-sm man-link-local">
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            value={l.link}
                            readOnly
                            aria-label={`Link do local ${l.nome}`}
                            onFocus={(e) => e.currentTarget.select()}
                          />
                          <BotaoCopiar
                            texto={l.link}
                            className="btn btn-outline-secondary"
                            icone="bi-clipboard"
                            rotulo="Copiar"
                          />
                        </div>
                      </td>
                      <td className="text-end acoes">
                        <div className="d-inline-flex gap-1">
                          {pode('qr_locations.edit') && (
                            <button
                              type="button"
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar o local ${l.nome}`}
                              onClick={() => abrir(l)}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </button>
                          )}
                          {pode('qr_locations.delete') && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir o local ${l.nome}`}
                              disabled={excluindo === l.id}
                              onClick={() => void excluir(l)}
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
        titulo={
          edicao?.id ? `Editar: ${itens.find((l) => l.id === edicao.id)?.nome ?? edicao.nome}` : 'Novo local'
        }
        icone={edicao?.id ? 'bi-pencil' : 'bi-plus-lg'}
        aberta={edicao !== null}
        fechar={() => setEdicao(null)}
      >
        {() =>
          edicao && (
            <form onSubmit={(e) => void salvar(e)}>
              <div className="modal-body">
                {erro && (
                  <div className="alert alert-danger py-2 small" role="alert">
                    {erro}
                  </div>
                )}
                <div className="row g-3">
                  <div className="col-12">
                    <label className="form-label required" htmlFor="local-nome">
                      {edicao.id ? 'Nome' : 'Nome do local'}
                    </label>
                    <input
                      id="local-nome"
                      type="text"
                      className="form-control"
                      required
                      placeholder={edicao.id ? undefined : 'Ex: Quarto 201, Banheiro Ala B'}
                      value={edicao.nome}
                      onChange={(e) => setEdicao({ ...edicao, nome: e.target.value })}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="local-setor">
                      Setor
                    </label>
                    <select
                      id="local-setor"
                      className="form-select"
                      value={edicao.setorId}
                      onChange={(e) => setEdicao({ ...edicao, setorId: e.target.value })}
                    >
                      <option value="0">Nenhum</option>
                      {setoresDaJanela.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.rotulo}
                          {s.ativo ? '' : ' (inativo)'}
                        </option>
                      ))}
                    </select>
                  </div>
                  {edicao.id !== null && (
                    <div className="col-md-6">
                      <label className="form-label" htmlFor="local-status">
                        Status
                      </label>
                      <select
                        id="local-status"
                        className="form-select"
                        value={edicao.status}
                        onChange={(e) => setEdicao({ ...edicao, status: e.target.value })}
                      >
                        <option value="active">Ativo</option>
                        <option value="inactive">Inativo</option>
                      </select>
                    </div>
                  )}
                  <div className="col-12">
                    <label className="form-label" htmlFor="local-descricao">
                      Descrição
                    </label>
                    <input
                      id="local-descricao"
                      type="text"
                      className="form-control"
                      placeholder={edicao.id ? undefined : 'Opcional'}
                      value={edicao.descricao}
                      onChange={(e) => setEdicao({ ...edicao, descricao: e.target.value })}
                    />
                  </div>
                </div>
              </div>
              <div className="modal-footer py-2">
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  onClick={() => setEdicao(null)}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={salvando}>
                  <i className="bi bi-check-lg me-1" aria-hidden="true" /> {edicao.id ? 'Salvar' : 'Criar'}
                </button>
              </div>
            </form>
          )
        }
      </Janela>
    </>
  );
}
