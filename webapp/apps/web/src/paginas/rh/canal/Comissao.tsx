/**
 * Canal de denúncias — a comissão (RHC17–RHC20, RHC25; DR204, DR209,
 * XR206, XR209): a lista (V/complaints/index.php) e a apuração
 * (V/complaints/show.php), dentro do shell, com `complaints.view`; salvar a
 * apuração e escrever ao denunciante com `complaints.respond`.
 *
 * O servidor ainda confere a chave do canal (com RH_CANAL_ADMIN_GLOBAL=nao,
 * o administrador sem a chave dada recebe 403): a recusa vira a página de
 * sem permissão. As mensagens da comissão aparecem com a data e "por volta
 * das HH h" (gravadas na hora cheia, DR209); as do denunciante, só com a data.
 */
import { useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, BASE, ErroDaApi } from '../../../api';
import { useTituloDaTela } from '../../../titulo';
import { avisarRh, CarregandoNoCartao, FalhaNoCartao, SemPermissao, textoDoErro, useRh } from '../comum';
import {
  Cabecalho,
  CHAVE_C,
  dataCurta,
  dataHoraCurta,
  LC,
  quandoDaComissao,
  seloDenuncia,
  urlDoArquivoParteC,
} from '../parteC';

function recusado(e: unknown): boolean {
  return e instanceof ErroDaApi && e.status === 403;
}

export function ListaDenuncias() {
  const { pode } = useRh();
  useTituloDaTela('Canal de denúncias');
  const [params, setParams] = useSearchParams();
  const situacao = params.get('situacao') ?? '';
  const categoria = params.get('categoria') ?? '';
  const [filtro, setFiltro] = useState({ situacao, categoria });
  const consulta = useQuery({
    queryKey: [...CHAVE_C.denuncias, situacao, categoria],
    queryFn: () =>
      api.get(`/rh/denuncias?${new URLSearchParams({ situacao, categoria }).toString()}`, RH.ListaDenuncias),
    enabled: pode('complaints.view'),
  });
  if (!pode('complaints.view') || recusado(consulta.error)) return <SemPermissao />;

  function filtrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = new URLSearchParams();
    if (filtro.situacao) q.set('situacao', filtro.situacao);
    if (filtro.categoria) q.set('categoria', filtro.categoria);
    setParams(q);
  }

  const itens = consulta.data?.denuncias ?? [];
  return (
    <>
      <Cabecalho icone="bi-shield-exclamation" titulo="Canal de denúncias">
        <a
          href={`${BASE}/canal/acompanhar`}
          className="btn btn-outline-secondary btn-sm"
          target="_blank"
          rel="noopener noreferrer"
        >
          <i className="bi bi-box-arrow-up-right me-1" aria-hidden="true" /> Página pública de acompanhamento
        </a>
      </Cabecalho>
      <div className="alert alert-light border small">
        <i className="bi bi-incognito me-1" aria-hidden="true" /> As denúncias são{' '}
        <strong>anônimas por construção</strong>: o sistema não guarda quem abriu (nem usuário, nem IP). A
        conversa com o denunciante acontece pelo protocolo. Trate o conteúdo como sigiloso.
      </div>
      <div className="filter-panel">
        <form className="row g-2 align-items-end" onSubmit={filtrar} aria-label="Filtrar denúncias">
          <div className="col-md-3">
            <label className="form-label" htmlFor="den-f-status">
              Status
            </label>
            <select
              id="den-f-status"
              className="form-select form-select-sm"
              value={filtro.situacao}
              onChange={(e) => setFiltro((f) => ({ ...f, situacao: e.target.value }))}
            >
              <option value="">Todos</option>
              {RH.SITUACOES_DENUNCIA.map((s) => (
                <option key={s} value={s}>
                  {RH.ROTULOS_SITUACAO_DENUNCIA[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-4">
            <label className="form-label" htmlFor="den-f-categoria">
              Categoria
            </label>
            <select
              id="den-f-categoria"
              className="form-select form-select-sm"
              value={filtro.categoria}
              onChange={(e) => setFiltro((f) => ({ ...f, categoria: e.target.value }))}
            >
              <option value="">Todas</option>
              {RH.CATEGORIAS_DENUNCIA.map((c) => (
                <option key={c} value={c}>
                  {RH.ROTULOS_CATEGORIA_DENUNCIA[c]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <button type="submit" className="btn btn-primary btn-sm w-100">
              Filtrar
            </button>
          </div>
        </form>
      </div>
      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {consulta.isPending ? (
            <CarregandoNoCartao />
          ) : consulta.isError ? (
            <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />
          ) : (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 align-middle">
                <thead className="table-light">
                  <tr>
                    <th scope="col">Protocolo</th>
                    <th scope="col">Categoria</th>
                    <th scope="col">Assunto</th>
                    <th scope="col">Status</th>
                    <th scope="col">Responsável</th>
                    <th scope="col">Aberta em</th>
                    <th scope="col" className="text-end">
                      <span className="visually-hidden">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((c) => (
                    <tr key={c.id} className={c.situacao === 'nova' ? 'fw-semibold' : ''}>
                      <td className="text-nowrap">
                        <code>{c.protocolo}</code>
                        {c.aguardando && (
                          <span
                            className="badge bg-danger ms-1"
                            title="Mensagem do denunciante aguardando resposta da comissão"
                          >
                            <i className="bi bi-chat-dots" aria-hidden="true" />
                            <span className="visually-hidden">
                              Mensagem do denunciante aguardando resposta da comissão
                            </span>
                          </span>
                        )}
                        {c.comAnexo && (
                          <i
                            className="bi bi-paperclip text-muted ms-1"
                            title="Com anexo"
                            aria-label="Com anexo"
                          />
                        )}
                      </td>
                      <td>
                        <span className="badge bg-light text-dark border">
                          {RH.rotuloCategoriaDenuncia(c.categoria)}
                        </span>
                      </td>
                      <td>
                        {c.assunto}
                        {c.mensagens > 0 && (
                          <small className="text-muted d-block">{c.mensagens} mensagem(ns)</small>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${seloDenuncia(c.situacao)}`}>
                          {RH.ROTULOS_SITUACAO_DENUNCIA[c.situacao]}
                        </span>
                      </td>
                      <td className="small text-muted">{c.responsavel ?? '—'}</td>
                      <td className="small text-muted text-nowrap">{dataCurta(c.abertaEm)}</td>
                      <td className="text-end">
                        <Link
                          to={`/rh/denuncias/${c.id}`}
                          className="btn btn-outline-primary btn-action"
                          title="Abrir"
                          aria-label={`Abrir a denúncia ${c.protocolo}`}
                        >
                          <i className="bi bi-folder2-open" aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {itens.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center text-muted py-4">
                        Nenhuma denúncia.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export function ApuracaoDenuncia() {
  const { pode } = useRh();
  const id = Number(useParams().id);
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: CHAVE_C.denuncia(id),
    queryFn: () => api.get(`/rh/denuncias/${id}`, RH.DenunciaDaComissao),
    enabled: pode('complaints.view') && Number.isInteger(id) && id > 0,
    retry: false,
  });
  const d = consulta.data;
  useTituloDaTela(d ? `Denúncia ${d.protocolo}` : 'Denúncia');
  if (!pode('complaints.view') || recusado(consulta.error)) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404) {
    return (
      <>
        <div className="alert alert-danger" role="alert">
          {RH.MENSAGENS_RH_PARTE_C.denunciaNaoEncontrada}
        </div>
        <Link to="/rh/denuncias" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </>
    );
  }
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!d)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  const atualizar = () => cliente.invalidateQueries({ queryKey: CHAVE_C.denuncias });
  return (
    <>
      <Cabecalho
        icone="bi-shield-exclamation"
        titulo={
          <>
            Denúncia <code>{d.protocolo}</code>{' '}
            <span className={`badge ${seloDenuncia(d.situacao)} fs-6 align-middle ms-2`}>
              {RH.ROTULOS_SITUACAO_DENUNCIA[d.situacao]}
            </span>
          </>
        }
      >
        <Link to="/rh/denuncias" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      <div className="row g-3">
        <div className="col-lg-7">
          <div className="card border-0 shadow-sm mb-3">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-file-text me-1" aria-hidden="true" /> Relato
            </div>
            <div className="card-body">
              <div className="row small mb-3">
                <div className="col-sm-6">
                  <span className="text-muted">Categoria:</span> {RH.rotuloCategoriaDenuncia(d.categoria)}
                </div>
                <div className="col-sm-6">
                  <span className="text-muted">Aberta em:</span> {dataCurta(d.abertaEm)}
                </div>
                {d.ocorridoEm && (
                  <div className="col-sm-6">
                    <span className="text-muted">Ocorreu em:</span> {dataCurta(d.ocorridoEm)}
                  </div>
                )}
                {d.local && (
                  <div className="col-sm-6">
                    <span className="text-muted">Local:</span> {d.local}
                  </div>
                )}
                {d.envolvidos && (
                  <div className="col-12">
                    <span className="text-muted">Envolvidos:</span> {d.envolvidos}
                  </div>
                )}
                {d.contato ? (
                  <div className="col-12">
                    <span className="text-muted">Identificação voluntária:</span> {d.contato}
                  </div>
                ) : (
                  <div className="col-12 text-muted">
                    <i className="bi bi-incognito me-1" aria-hidden="true" />
                    Denunciante anônimo.
                  </div>
                )}
              </div>
              <h2 className="h6 fw-semibold">{d.assunto}</h2>
              <div className="border rounded p-3 bg-light texto-livre">{d.relato}</div>
              {d.comAnexo && (
                <a
                  className="btn btn-outline-secondary btn-sm mt-2"
                  href={urlDoArquivoParteC('complaint', d.id)}
                >
                  <i className="bi bi-paperclip me-1" aria-hidden="true" /> Baixar anexo
                </a>
              )}
            </div>
          </div>
          <Conversa d={d} aoMudar={atualizar} />
        </div>
        <div className="col-lg-5">
          {/* A mensagem da comissão muda a situação e o responsável (RHC20): o formulário
              recomeça com o que o servidor gravou, como o PHP, que recarrega a página. */}
          <Apuracao
            key={`${d.situacao}|${d.responsavel ?? ''}|${d.encerradaEm ?? ''}`}
            d={d}
            aoMudar={atualizar}
          />
        </div>
      </div>
    </>
  );
}

function Conversa({ d, aoMudar }: { d: RH.DenunciaDaComissao; aoMudar: () => Promise<void> }) {
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await api.post(`/rh/denuncias/${d.id}/mensagens`, RH.MensagemResposta, { mensagem: texto });
      avisarRh('sucesso', r.mensagem);
      setTexto('');
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await aoMudar();
    }
  }
  return (
    <div className="card border-0 shadow-sm mb-3">
      <div className="card-header bg-white fw-semibold">
        <i className="bi bi-chat-dots me-1" aria-hidden="true" /> Conversa pelo protocolo
      </div>
      <div className="card-body">
        {d.mensagens.length === 0 ? (
          <p className="text-muted small mb-0">
            Nenhuma mensagem. Use este espaço para pedir detalhes ao denunciante — ele lê ao consultar o
            protocolo.
          </p>
        ) : (
          d.mensagens.map((m, i) => {
            const daComissao = m.autor === 'comissao';
            return (
              <div
                key={i}
                className={`mb-2 p-2 rounded ${daComissao ? 'bg-primary bg-opacity-10 ms-4' : 'bg-light me-4'}`}
              >
                <div className="small text-muted">
                  {daComissao ? (
                    <>
                      <i className="bi bi-person-badge me-1" aria-hidden="true" />
                      {m.nome ?? 'Comissão'}
                    </>
                  ) : (
                    <>
                      <i className="bi bi-incognito me-1" aria-hidden="true" />
                      Denunciante
                    </>
                  )}{' '}
                  · {daComissao ? quandoDaComissao(m.quando) : dataCurta(m.quando)}
                </div>
                <div className="texto-livre">{m.corpo}</div>
              </div>
            );
          })
        )}
        {d.aceitaMensagem && (
          <form className="mt-3" onSubmit={(e) => void enviar(e)}>
            <label className="visually-hidden" htmlFor="den-msg">
              Mensagem ao denunciante
            </label>
            <textarea
              id="den-msg"
              className="form-control form-control-sm"
              rows={3}
              maxLength={LC.caracteresMensagemDenuncia}
              required
              placeholder="Mensagem ao denunciante (ex.: pedir mais detalhes, informar andamento)"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
            />
            <button type="submit" className="btn btn-outline-primary btn-sm mt-2" disabled={ocupado}>
              <i className="bi bi-send me-1" aria-hidden="true" /> Enviar ao denunciante
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function Apuracao({ d, aoMudar }: { d: RH.DenunciaDaComissao; aoMudar: () => Promise<void> }) {
  const pode = d.podeApurar;
  const [v, setV] = useState({
    situacao: String(d.situacao),
    notas: d.notasInternas ?? '',
    conclusao: d.conclusao ?? '',
  });
  const [ocupado, setOcupado] = useState(false);
  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado || !pode) return;
    setOcupado(true);
    try {
      const r = await api.put(`/rh/denuncias/${d.id}/apuracao`, RH.MensagemResposta, {
        situacao: v.situacao,
        notasInternas: v.notas,
        conclusao: v.conclusao,
      });
      avisarRh('sucesso', r.mensagem);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await aoMudar();
    }
  }
  return (
    <div className="card border-0 shadow-sm">
      <div className="card-header bg-white fw-semibold">
        <i className="bi bi-clipboard-check me-1" aria-hidden="true" /> Apuração
      </div>
      <div className="card-body">
        <form onSubmit={(e) => void salvar(e)} aria-label="Apuração">
          <div className="mb-2">
            <label className="form-label small fw-semibold" htmlFor="den-a-status">
              Status
            </label>
            <select
              id="den-a-status"
              className="form-select form-select-sm"
              disabled={!pode}
              value={v.situacao}
              onChange={(e) => setV((a) => ({ ...a, situacao: e.target.value }))}
            >
              {RH.SITUACOES_DENUNCIA.map((s) => (
                <option key={s} value={s}>
                  {RH.ROTULOS_SITUACAO_DENUNCIA[s]}
                </option>
              ))}
            </select>
            {d.responsavel && <div className="form-text">Responsável atual: {d.responsavel}</div>}
          </div>
          <div className="mb-2">
            <label className="form-label small fw-semibold" htmlFor="den-a-notas">
              Notas internas <span className="text-muted fw-normal">(só a comissão vê)</span>
            </label>
            <textarea
              id="den-a-notas"
              className="form-control form-control-sm"
              rows={6}
              maxLength={LC.caracteresNotasInternas}
              disabled={!pode}
              value={v.notas}
              onChange={(e) => setV((a) => ({ ...a, notas: e.target.value }))}
            />
          </div>
          <div className="mb-3">
            <label className="form-label small fw-semibold" htmlFor="den-a-conclusao">
              Conclusão ao denunciante <span className="text-muted fw-normal">(visível pelo protocolo)</span>
            </label>
            <textarea
              id="den-a-conclusao"
              className="form-control form-control-sm"
              rows={4}
              maxLength={LC.caracteresConclusao}
              disabled={!pode}
              value={v.conclusao}
              onChange={(e) => setV((a) => ({ ...a, conclusao: e.target.value }))}
            />
          </div>
          {pode ? (
            <button type="submit" className="btn btn-primary btn-sm w-100" disabled={ocupado}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" /> Salvar apuração
            </button>
          ) : (
            <p className="small text-muted mb-0">
              Você pode ver, mas não apurar (permissão <code>complaints.respond</code>).
            </p>
          )}
        </form>
        {d.encerradaEm && (
          <div className="small text-muted mt-2">Encerrada em {dataHoraCurta(d.encerradaEm)}.</div>
        )}
      </div>
    </div>
  );
}
