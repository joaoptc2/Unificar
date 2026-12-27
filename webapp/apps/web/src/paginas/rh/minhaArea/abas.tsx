/**
 * As abas da Minha Área registradas pela parte (d) (DR302): Início, Férias,
 * Solicitações, Brindes e Vacinas, com os textos e as classes de
 * V/my/index.php e V/my/_vacinas.php. O registro `ABAS_DA_WEB` liga o id
 * canônico (RH.ABAS_MINHA_AREA) ao componente; as da parte (c) —
 * Comunicados, Pesquisas e Denúncias — entraram na junção num bloco próprio
 * (abasParteC.tsx; docs/porte-rh-parte-d.md §12.2).
 *
 * Os pedidos chamam os serviços prontos da parte (b) pela API (pedirFerias,
 * enviarComprovanteDeVacina) e as rotas desta parte (solicitação, resgate);
 * as recusas aparecem no próprio formulário com o que foi digitado, e a
 * resposta do servidor no aviso do topo — o flash do _top.php (XR308: texto,
 * nunca HTML).
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api } from '../../../api';
import type { Pode } from '../../../permissoes';
import {
  avisarRh,
  CHAVE,
  dataBr,
  dataHoraBr,
  ErrosDoFormulario,
  LIMITES_DE_DATA,
  textoDoErro,
  ucfirst,
} from '../comum';
import { arquivoGrande, B, BarraDeEnvio, envioCancelado, useEnvioRh } from '../comumParteB';
import { caminhoDaImagem, CHAVE_D, comSinal, D, useImagemDaApi } from '../comumParteD';
import { seloDaVacina } from '../Vacinas';
// parte (c): início
import { AbaComunicados, AbaDenuncias, AbaPesquisas } from './abasParteC';
// parte (c): fim

export interface PropsDaAba {
  dados: RH.DadosDasAbas;
  hoje: string;
  /** Troca de aba sem recarregar (os links "#ferias" de dentro das abas). */
  irPara: (aba: RH.IdAbaMinhaArea) => void;
  pode: Pode<'rh'>;
}

/** Depois de gravar: a Minha Área (selos, saldo, listas) e as telas do RH que mostram o mesmo dado. */
function useRecarregar() {
  const cliente = useQueryClient();
  return async (...outras: (readonly unknown[])[]) => {
    await cliente.invalidateQueries({ queryKey: CHAVE_D.minhaArea });
    for (const k of outras) await cliente.invalidateQueries({ queryKey: k });
  };
}

function Cartao({
  icone,
  titulo,
  children,
  corpo = 'card-body',
  classe = 'mb-4',
}: {
  icone: string;
  titulo: ReactNode;
  children: ReactNode;
  corpo?: string;
  classe?: string;
}) {
  return (
    <section className={`card border-0 shadow-sm ${classe}`}>
      <h2 className="card-header bg-white fw-semibold h6 mb-0 py-2">
        <i className={`bi ${icone} me-1`} aria-hidden="true" /> {titulo}
      </h2>
      <div className={corpo}>{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Início (V/my/index.php:48-146)

function AbaInicio({ dados }: PropsDaAba) {
  const d = dados.inicio;
  if (!d) return null;
  const { total, reservado } = d.pontos;
  const pend = d.pendenciasDoPortal;
  return (
    <>
      <div className="row g-3 mb-4">
        <div className="col-md-4">
          <div className="score-box text-center h-100">
            <div className="text-muted small">Meus pontos</div>
            <div className={`display-5 fw-bold ${total >= 0 ? 'text-success' : 'text-danger'}`}>
              {comSinal(total)}
            </div>
            <div className="text-muted small">
              acumulados{reservado ? ` · ${reservado} reservados em resgates` : ''}
            </div>
          </div>
        </div>
        <div className="col-md-4">
          <div className="score-box text-center h-100">
            <div className="text-muted small">Elogios recebidos</div>
            <div className="display-5 fw-bold text-warning">
              <i className="bi bi-heart-fill rh-coracao" aria-hidden="true" /> {d.elogios.length}
            </div>
            <div className="text-muted small">no total</div>
          </div>
        </div>
        {/* O cartão "Pendências" (parte c): comunicados não lidos + pesquisas abertas; sempre presente, como no PHP. */}
        {pend && (
          <div className="col-md-4">
            <div className="score-box text-center h-100">
              <div className="text-muted small">Pendências</div>
              <div className="display-5 fw-bold text-primary">{pend.comunicados + pend.pesquisas}</div>
              <div className="text-muted small">
                {pend.comunicados} comunicado(s) não lido(s) · {pend.pesquisas} pesquisa(s) aberta(s)
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="row g-3">
        <div className="col-lg-7">
          <Cartao icone="bi-trophy" titulo="Histórico de pontos">
            {d.historico.length === 0 ? (
              <p className="text-muted text-center py-3 mb-0">{D.semPontos}</p>
            ) : (
              <div className="table-responsive">
                <table className="table table-sm mb-0">
                  <caption className="visually-hidden">Histórico de pontos</caption>
                  <thead className="text-muted small">
                    <tr>
                      <th scope="col">Data</th>
                      <th scope="col">Pontos</th>
                      <th scope="col">Categoria</th>
                      <th scope="col">Motivo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.historico.map((s) => (
                      <tr key={s.id}>
                        <td className="text-muted small text-nowrap">{dataHoraBr(s.data)}</td>
                        <td>
                          <strong className={s.pontos >= 0 ? 'text-success' : 'text-danger'}>
                            {comSinal(s.pontos)}
                          </strong>
                        </td>
                        <td>
                          <span className="badge bg-light text-dark">{s.categoria || '-'}</span>
                        </td>
                        <td className="text-break">{s.motivo}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Cartao>
        </div>
        <div className="col-lg-5">
          <Cartao icone="bi-heart text-warning" titulo="Elogios recebidos">
            {d.elogios.length === 0 ? (
              <p className="text-muted text-center py-3 mb-0">{D.semElogios}</p>
            ) : (
              d.elogios.map((c) => (
                <div key={c.id} className="compliment-card">
                  <div className="d-flex">
                    <span className="quote me-2" aria-hidden="true">
                      “
                    </span>
                    <div className="flex-grow-1">
                      <p className="mb-1 rh-texto-livre text-break">{c.texto}</p>
                      <small className="text-muted">
                        {c.de && (
                          <>
                            de <strong>{c.de}</strong> &middot;{' '}
                          </>
                        )}
                        {dataBr(c.data.slice(0, 10))}
                      </small>
                    </div>
                  </div>
                </div>
              ))
            )}
          </Cartao>
          {d.proximasPendencias.length > 0 && (
            <section className="card border-0 shadow-sm mb-4">
              <h2 className="card-header bg-white fw-semibold h6 mb-0 py-2">
                <i className="bi bi-clock-history me-1" aria-hidden="true" /> Minhas próximas pendências
              </h2>
              <ul className="list-group list-group-flush">
                {d.proximasPendencias.map((u) => {
                  const s = RH.seloDePrazo(u.dias);
                  return (
                    <li
                      key={u.id}
                      className="list-group-item d-flex justify-content-between align-items-center gap-2"
                    >
                      <div className="text-break">
                        <strong>{u.titulo}</strong>
                        <small className="text-muted d-block">{u.tipo.replace(/_/g, ' ')}</small>
                      </div>
                      <span className={`badge ${s.classe}`}>
                        {dataBr(u.vencimento)} &middot; {s.texto}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Férias (V/my/index.php:149-207; serviço pedirFerias da parte b, RHB42)

/** Selo das férias no portal (V/my/index.php:12-17). */
function seloDasFerias(s: string): string {
  if (s === 'aprovada' || s === 'em_gozo' || s === 'concluida') return 'bg-success';
  if (s === 'rejeitada') return 'bg-danger';
  if (s === 'solicitada') return 'bg-warning text-dark';
  return 'bg-secondary';
}
const rotuloDasFerias = (s: string): string =>
  (RH.ROTULOS_STATUS_FERIAS as Record<string, string>)[s] ?? ucfirst(s.replace(/_/g, ' '));

/** O contador "Dias de gozo" do script da página (fim − início + 1; acima de 30, inválido). */
function diasDeGozo(inicio: string, fim: string): { texto: string; invalido: boolean } {
  if (!inicio || !fim) return { texto: '—', invalido: false };
  const diff = Math.round((Date.parse(fim) - Date.parse(inicio)) / 86_400_000) + 1;
  if (!Number.isFinite(diff)) return { texto: '—', invalido: false };
  return { texto: diff > 0 ? `${diff} dia(s)` : 'inválido', invalido: diff <= 0 || diff > 30 };
}

const FERIAS_VAZIO = {
  period_start: '',
  period_end: '',
  start_date: '',
  end_date: '',
  sold_days: '0',
  notes: '',
};

function AbaFerias({ dados, hoje }: PropsDaAba) {
  const d = dados.ferias;
  const recarregar = useRecarregar();
  const [campos, setCampos] = useState(FERIAS_VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  if (!d) return null;
  const mudar = (k: keyof typeof FERIAS_VAZIO) => (v: string) => setCampos((c) => ({ ...c, [k]: v }));
  const gozo = diasDeGozo(campos.start_date, campos.end_date);

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.post('/rh/minha-area/ferias', RH.MensagemResposta, campos);
      avisarRh(r.tipo, r.mensagem);
      setCampos(FERIAS_VAZIO);
      await recarregar(CHAVE.ferias, CHAVE.agenda, CHAVE_D.solicitacoes);
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="row g-3">
      <div className="col-lg-7">
        <Cartao icone="bi-sun" titulo="Minhas férias" corpo="card-body p-0">
          {d.lista.length === 0 ? (
            <p className="text-muted text-center py-4 mb-0">{D.semFerias}</p>
          ) : (
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0">
                <caption className="visually-hidden">Minhas férias</caption>
                <thead className="text-muted small">
                  <tr>
                    <th scope="col">Período de gozo</th>
                    <th scope="col">Dias</th>
                    <th scope="col">Vendidos</th>
                    <th scope="col">Aquisitivo</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {d.lista.map((v) => (
                    <tr key={v.id}>
                      <td className="text-nowrap">
                        {dataBr(v.inicio)} a {dataBr(v.fim)}
                      </td>
                      <td>{v.dias}</td>
                      <td>{v.vendidos}</td>
                      <td className="small text-muted text-nowrap">
                        {dataBr(v.aquisitivoInicio)} – {dataBr(v.aquisitivoFim)}
                      </td>
                      <td>
                        <span className={`badge ${seloDasFerias(v.status)}`}>
                          {rotuloDasFerias(v.status)}
                        </span>
                        {v.decididoPor && (
                          <small className="text-muted d-block">
                            por {v.decididoPor} em {dataHoraBr(v.decididoEm)}
                          </small>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      </div>
      <div className="col-lg-5">
        <Cartao icone="bi-calendar-plus" titulo="Solicitar férias">
          <form onSubmit={(e) => void enviar(e)} aria-label="Solicitar férias" noValidate={false}>
            <ErrosDoFormulario erro={erro} rotulo="Erros do pedido de férias" />
            <div className="row g-2">
              <div className="col-6">
                <label className="form-label small" htmlFor="ferias-aq-inicio">
                  Período aquisitivo — início
                </label>
                <input
                  id="ferias-aq-inicio"
                  type="date"
                  className="form-control form-control-sm"
                  min={LIMITES_DE_DATA.min}
                  max={LIMITES_DE_DATA.max}
                  value={campos.period_start}
                  onChange={(e) => mudar('period_start')(e.target.value)}
                />
              </div>
              <div className="col-6">
                <label className="form-label small" htmlFor="ferias-aq-fim">
                  Período aquisitivo — fim
                </label>
                <input
                  id="ferias-aq-fim"
                  type="date"
                  className="form-control form-control-sm"
                  min={LIMITES_DE_DATA.min}
                  max={LIMITES_DE_DATA.max}
                  value={campos.period_end}
                  onChange={(e) => mudar('period_end')(e.target.value)}
                />
              </div>
              <div className="col-6">
                <label className="form-label small required" htmlFor="ferias-inicio">
                  Início das férias
                </label>
                <input
                  id="ferias-inicio"
                  type="date"
                  className="form-control form-control-sm"
                  required
                  min={hoje}
                  max={LIMITES_DE_DATA.max}
                  value={campos.start_date}
                  onChange={(e) => mudar('start_date')(e.target.value)}
                />
              </div>
              <div className="col-6">
                <label className="form-label small required" htmlFor="ferias-fim">
                  Fim das férias
                </label>
                <input
                  id="ferias-fim"
                  type="date"
                  className="form-control form-control-sm"
                  required
                  min={hoje}
                  max={LIMITES_DE_DATA.max}
                  value={campos.end_date}
                  onChange={(e) => mudar('end_date')(e.target.value)}
                />
              </div>
              <div className="col-6">
                <label className="form-label small" htmlFor="ferias-dias">
                  Dias de gozo
                </label>
                <input
                  id="ferias-dias"
                  type="text"
                  className={`form-control form-control-sm${gozo.invalido ? ' is-invalid' : ''}`}
                  value={gozo.texto}
                  readOnly
                  aria-live="polite"
                />
              </div>
              <div className="col-6">
                <label className="form-label small" htmlFor="ferias-abono">
                  Vender dias (abono)
                </label>
                <input
                  id="ferias-abono"
                  type="number"
                  className="form-control form-control-sm"
                  min={0}
                  max={RH.ABONO_MAXIMO_FERIAS}
                  value={campos.sold_days}
                  onChange={(e) => mudar('sold_days')(e.target.value)}
                />
              </div>
              <div className="col-12">
                <label className="form-label small" htmlFor="ferias-obs">
                  Observação
                </label>
                <textarea
                  id="ferias-obs"
                  className="form-control form-control-sm"
                  rows={2}
                  maxLength={RH.CARACTERES_NOTA_PEDIDO_FERIAS}
                  placeholder="Ex.: viagem em família, preferência por parcelamento…"
                  value={campos.notes}
                  onChange={(e) => mudar('notes')(e.target.value)}
                />
              </div>
              <div className="col-12 d-grid">
                <button type="submit" className="btn btn-primary btn-sm" disabled={enviando}>
                  <i className="bi bi-send me-1" aria-hidden="true" /> Enviar solicitação ao RH
                </button>
              </div>
            </div>
            <small className="text-muted d-block mt-2">
              A solicitação aparece em <em>Solicitações</em> e o RH aprova ou rejeita. Você será notificado.
            </small>
          </form>
        </Cartao>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Solicitações (V/my/index.php:210-268; RHD16, RHD17)

const NOVA_VAZIA = { tipo: RH.TIPOS_SOLICITACAO_DO_FORMULARIO[0] as string, assunto: '', corpo: '' };

function AbaSolicitacoes({ dados, irPara }: PropsDaAba) {
  const d = dados.solicitacoes;
  const recarregar = useRecarregar();
  const [campos, setCampos] = useState(NOVA_VAZIA);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  if (!d) return null;

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await api.post('/rh/solicitacoes', RH.MensagemResposta, campos);
      avisarRh(r.tipo, r.mensagem);
      setCampos(NOVA_VAZIA);
      await recarregar(CHAVE_D.solicitacoes);
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="row g-3">
      <div className="col-lg-7">
        <Cartao icone="bi-envelope-paper" titulo="Minhas solicitações" corpo="card-body p-0">
          {d.lista.length === 0 ? (
            <p className="text-muted text-center py-4 mb-0">{D.semSolicitacoesProprias}</p>
          ) : (
            <ul className="list-group list-group-flush">
              {d.lista.map((r) => (
                <li key={r.id} className="list-group-item">
                  <div className="d-flex justify-content-between align-items-start gap-2">
                    <div className="text-break">
                      <span className="badge bg-light text-dark border">
                        {RH.ROTULOS_TIPO_SOLICITACAO[r.tipo]}
                      </span>
                      <strong className="ms-1">{r.assunto}</strong>
                      <small className="text-muted d-block">{dataHoraBr(r.criadoEm)}</small>
                    </div>
                    <span className={`badge ${RH.classeDoStatusSolicitacao(r.status)}`}>
                      {RH.ROTULOS_STATUS_SOLICITACAO[r.status]}
                    </span>
                  </div>
                  {r.ferias && (
                    <small className="text-muted d-block mt-1">
                      <i className="bi bi-sun me-1" aria-hidden="true" />
                      {dataBr(r.ferias.inicio)} a {dataBr(r.ferias.fim)} ({r.ferias.dias} dias) · férias:{' '}
                      {ucfirst(r.ferias.status)}
                    </small>
                  )}
                  {r.resposta && (
                    <div className="small mt-2 p-2 bg-light rounded text-break">
                      <i className="bi bi-reply me-1" aria-hidden="true" />
                      <strong>Resposta do RH{r.respondidoPor ? ` (${r.respondidoPor})` : ''}:</strong>{' '}
                      <span className="rh-texto-livre">{r.resposta}</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      </div>
      <div className="col-lg-5">
        {d.podeCriar && (
          <Cartao icone="bi-plus-circle" titulo="Nova solicitação">
            <form onSubmit={(e) => void enviar(e)} aria-label="Nova solicitação">
              <ErrosDoFormulario erro={erro} rotulo="Erros da solicitação" />
              <div className="mb-2">
                <label className="form-label small" htmlFor="sol-tipo">
                  Tipo
                </label>
                <select
                  id="sol-tipo"
                  className="form-select form-select-sm"
                  value={campos.tipo}
                  aria-describedby="sol-tipo-ajuda"
                  onChange={(e) => setCampos((c) => ({ ...c, tipo: e.target.value }))}
                >
                  {RH.TIPOS_SOLICITACAO_DO_FORMULARIO.map((t) => (
                    <option key={t} value={t}>
                      {RH.ROTULOS_TIPO_SOLICITACAO[t]}
                    </option>
                  ))}
                </select>
                <div className="form-text" id="sol-tipo-ajuda">
                  Férias são solicitadas na aba{' '}
                  <a
                    href="#ferias"
                    onClick={(e) => {
                      e.preventDefault();
                      irPara('ferias');
                    }}
                  >
                    Férias
                  </a>
                  .
                </div>
              </div>
              <div className="mb-2">
                <label className="form-label small required" htmlFor="sol-assunto">
                  Assunto
                </label>
                <input
                  id="sol-assunto"
                  type="text"
                  className="form-control form-control-sm"
                  required
                  maxLength={RH.TETOS_SOLICITACAO.assunto}
                  value={campos.assunto}
                  onChange={(e) => setCampos((c) => ({ ...c, assunto: e.target.value }))}
                />
              </div>
              <div className="mb-3">
                <label className="form-label small" htmlFor="sol-corpo">
                  Detalhes
                </label>
                <textarea
                  id="sol-corpo"
                  className="form-control form-control-sm"
                  rows={4}
                  maxLength={RH.TETOS_SOLICITACAO.corpo}
                  value={campos.corpo}
                  onChange={(e) => setCampos((c) => ({ ...c, corpo: e.target.value }))}
                />
              </div>
              <div className="d-grid">
                <button type="submit" className="btn btn-primary btn-sm" disabled={enviando}>
                  <i className="bi bi-send me-1" aria-hidden="true" /> Enviar
                </button>
              </div>
            </form>
          </Cartao>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Brindes (V/my/index.php:337-411; RHD18, RHD34)

function ImagemDoCatalogo({ id, temImagem }: { id: number; temImagem: boolean }) {
  const imagem = useImagemDaApi(caminhoDaImagem(id, temImagem));
  if (imagem) return <img src={imagem} className="reward-img" alt="" />;
  return (
    <div className="reward-placeholder" aria-hidden="true">
      <i className="bi bi-gift" />
    </div>
  );
}

function AbaBrindes({ dados }: PropsDaAba) {
  const d = dados.brindes;
  const recarregar = useRecarregar();
  const [ocupado, setOcupado] = useState<number | null>(null);
  if (!d) return null;
  const { total, reservado, disponivel } = d.pontos;

  async function trocar(b: RH.LinhaCatalogo) {
    if (ocupado !== null) return;
    if (!window.confirm(`Trocar ${b.custo} pontos por "${b.nome}"?`)) return;
    setOcupado(b.id);
    try {
      const r = await api.post(`/rh/brindes/${b.id}/resgate`, RH.MensagemResposta, {});
      avisarRh(r.tipo, r.mensagem);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(null);
      await recarregar(CHAVE_D.brindes);
    }
  }

  return (
    <>
      <div className="row g-3 mb-3">
        <div className="col-md-4">
          <div className="score-box text-center h-100">
            <div className="text-muted small">Saldo disponível para troca</div>
            <div className="display-5 fw-bold text-primary">{disponivel}</div>
            <div className="text-muted small">
              {total} acumulados − {reservado} reservados
            </div>
          </div>
        </div>
        <div className="col-md-8">
          <section className="card border-0 shadow-sm h-100">
            <h2 className="card-header bg-white fw-semibold h6 mb-0 py-2">
              <i className="bi bi-clock-history me-1" aria-hidden="true" /> Meus resgates
            </h2>
            <div className="card-body p-0">
              {d.resgates.length === 0 ? (
                <p className="text-muted text-center py-3 mb-0">{D.semResgates}</p>
              ) : (
                <div className="table-responsive rh-meus-resgates" tabIndex={0} aria-label="Meus resgates">
                  <table className="table table-sm mb-0">
                    <caption className="visually-hidden">Meus resgates</caption>
                    <thead className="text-muted small">
                      <tr>
                        <th scope="col">Brinde</th>
                        <th scope="col">Pontos</th>
                        <th scope="col">Status</th>
                        <th scope="col">Data</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.resgates.map((r) => (
                        <tr key={r.id}>
                          <td className="text-break">
                            {r.brinde}
                            {r.resposta && <small className="text-muted d-block">{r.resposta}</small>}
                          </td>
                          <td>{r.pontos}</td>
                          <td>
                            <span className={`badge ${RH.SELOS_STATUS_RESGATE[r.status]}`}>
                              {RH.ROTULOS_STATUS_RESGATE[r.status]}
                            </span>
                          </td>
                          <td className="small text-muted text-nowrap">{dataHoraBr(r.criadoEm)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      <h2 className="h6 fw-semibold mb-2">
        <i className="bi bi-gift me-1" aria-hidden="true" /> Catálogo de brindes
      </h2>
      {d.catalogo.length === 0 ? (
        <div className="card border-0 shadow-sm">
          <div className="card-body text-center text-muted py-4">{D.catalogoVazio}</div>
        </div>
      ) : (
        <ul className="row g-3 list-unstyled mb-0">
          {d.catalogo.map((b) => {
            const pode = disponivel >= b.custo;
            return (
              <li key={b.id} className="col-sm-6 col-md-4 col-lg-3">
                <div className="card border-0 shadow-sm h-100">
                  <ImagemDoCatalogo id={b.id} temImagem={b.temImagem} />
                  <div className="card-body">
                    <h3 className="h6 fw-bold mb-1 text-break">{b.nome}</h3>
                    {b.descricao && (
                      <p className="small text-muted mb-2 text-break">
                        {[...b.descricao].slice(0, RH.TETOS_BRINDES.descricaoNoCatalogo).join('')}
                      </p>
                    )}
                    <div className="d-flex justify-content-between align-items-center gap-1 flex-wrap">
                      <span className="badge bg-primary fs-6">{b.custo} pts</span>
                      {b.estoque !== null && (
                        <small className="text-muted">{b.disponivel ?? b.estoque} disponível(is)</small>
                      )}
                    </div>
                  </div>
                  <div className="card-footer bg-transparent">
                    {pode ? (
                      <button
                        type="button"
                        className="btn btn-sm w-100 btn-success"
                        disabled={ocupado !== null}
                        aria-label={`Trocar ${b.custo} pontos por ${b.nome}`}
                        onClick={() => void trocar(b)}
                      >
                        <i className="bi bi-arrow-left-right me-1" aria-hidden="true" /> Trocar
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm w-100 btn-outline-secondary"
                        disabled
                        title="Saldo insuficiente"
                      >
                        <i className="bi bi-arrow-left-right me-1" aria-hidden="true" /> Faltam{' '}
                        {b.custo - disponivel} pts
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Vacinas (V/my/_vacinas.php; RHD19 — serviço enviarComprovanteDeVacina da parte b, RHB62)

/** A linha de detalhe da vacina, como o _vacinas.php a monta. */
function detalheDaVacina(x: RH.AvaliacaoVacinaPortal): string {
  let t: string;
  if (x.situacao === 'nao_aplica') t = 'Não se aplica';
  else if (x.esquemaPrevio) t = `esquema anterior completo${x.doses ? ` + ${x.doses} dose(s)` : ''}`;
  else if (x.doses > x.dosesTotal) t = `${x.doses} dose(s), esquema completo`;
  else t = `${x.doses} de ${x.dosesTotal} dose(s)`;
  if (x.ultima) t += ` · última em ${dataBr(x.ultima.aplicadaEm)}`;
  if (x.validade && x.situacao !== 'incompleta') t += ` · válida até ${dataBr(x.validade)}`;
  if (x.proximaDose) t += ` · próxima dose: ${dataBr(x.proximaDose)}`;
  if (x.sorologiaPendenteMarcada)
    t += ` · sorologia pendente${x.sorologiaPendente ? ` (a partir de ${dataBr(x.sorologiaPendente)})` : ''}`;
  return t;
}

function AbaVacinas({ dados, hoje }: PropsDaAba) {
  const d = dados.vacinas;
  const recarregar = useRecarregar();
  const { enviar, progresso } = useEnvioRh();
  const [vacina, setVacina] = useState('');
  const [aplicadaEm, setAplicadaEm] = useState('');
  const [notas, setNotas] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [chaveArquivo, setChaveArquivo] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  if (!d) return null;
  const abertas = d.pedidos.filter((p) => p.status === 'aberta');
  const enviadas = d.pedidos.filter((p) => p.status === 'enviada');
  const escolhida = vacina || String(d.selecionada ?? d.opcoes[0]?.id ?? '');

  async function mandar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    if (arquivoGrande(arquivo)) {
      setErro(B.vacinaComprovanteRecusado('Arquivo muito grande. Máximo: 5MB.'));
      return;
    }
    setEnviando(true);
    setErro(null);
    const f = new FormData();
    f.set('vaccine_id', escolhida);
    f.set('applied_at', aplicadaEm);
    f.set('notes', notas);
    if (arquivo) f.set('file', arquivo);
    try {
      const r = await enviar('POST', '/rh/minha-area/vacinas/comprovante', f);
      avisarRh(r.tipo, r.mensagem);
      setVacina('');
      setAplicadaEm('');
      setNotas('');
      setArquivo(null);
      setChaveArquivo((k) => k + 1);
      await recarregar(CHAVE.vacinas);
    } catch (falha) {
      if (!envioCancelado(falha)) setErro(textoDoErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="row g-3">
      <div className="col-lg-7">
        <Cartao icone="bi-shield-plus" titulo="Minhas vacinas" corpo="card-body p-0">
          <ul className="list-group list-group-flush">
            {d.situacao.map((x) => (
              <li
                key={x.vacinaId}
                className="list-group-item d-flex justify-content-between align-items-start gap-2"
              >
                <div className="text-break">
                  <strong>{x.vacina}</strong>
                  <small className="text-muted d-block">{x.esquema ?? ''}</small>
                  <small className="d-block">{detalheDaVacina(x)}</small>
                  {x.nota && <small className="text-danger d-block">{x.nota}</small>}
                  {x.naoVerificados > 0 && (
                    <small className="text-info d-block">
                      <i className="bi bi-hourglass-split me-1" aria-hidden="true" />
                      comprovante enviado, aguardando validação do RH
                    </small>
                  )}
                </div>
                <span className={`badge ${seloDaVacina(x.situacao)}`}>
                  {RH.ROTULOS_SITUACAO_VACINA[x.situacao]}
                </span>
              </li>
            ))}
          </ul>
        </Cartao>
      </div>
      <div className="col-lg-5">
        {(abertas.length > 0 || enviadas.length > 0) && (
          <section className="card border-0 shadow-sm mb-4 border-warning">
            <h2 className="card-header bg-white fw-semibold h6 mb-0 py-2 text-warning-emphasis">
              <i className="bi bi-exclamation-circle me-1" aria-hidden="true" /> O RH pediu comprovantes
            </h2>
            <div className="card-body small">
              {abertas.map((r) => (
                <div key={r.id} className="mb-2 text-break">
                  <strong>{r.vacina}</strong> —{' '}
                  {r.tipo === 'pendente' ? 'regularizar o esquema' : 'renovar (vencida/vencendo)'}
                  {r.prazo ? ` até ${dataBr(r.prazo)}` : ''}
                  {r.mensagem && (
                    <>
                      <br />
                      <span className="text-muted">{r.mensagem}</span>
                    </>
                  )}
                </div>
              ))}
              {enviadas.map((r) => (
                <div key={r.id} className="mb-2 text-muted">
                  <i className="bi bi-check2 me-1" aria-hidden="true" />
                  {r.vacina} — comprovante enviado, aguardando validação.
                </div>
              ))}
            </div>
          </section>
        )}
        <Cartao icone="bi-upload" titulo="Enviar comprovante de vacina">
          <form onSubmit={(e) => void mandar(e)} aria-label="Enviar comprovante de vacina">
            <ErrosDoFormulario erro={erro} rotulo="Erros do envio do comprovante" />
            <div className="mb-2">
              <label className="form-label small required" htmlFor="vac-vacina">
                Vacina
              </label>
              <select
                id="vac-vacina"
                className="form-select form-select-sm"
                required
                value={escolhida}
                onChange={(e) => setVacina(e.target.value)}
              >
                {d.opcoes.map((o) => (
                  <option key={o.id} value={String(o.id)}>
                    {o.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="mb-2">
              <label className="form-label small required" htmlFor="vac-data">
                Data da aplicação
              </label>
              <input
                id="vac-data"
                type="date"
                className="form-control form-control-sm"
                required
                min={LIMITES_DE_DATA.min}
                max={hoje}
                value={aplicadaEm}
                onChange={(e) => setAplicadaEm(e.target.value)}
              />
            </div>
            <div className="mb-2">
              <label className="form-label small required" htmlFor="vac-arquivo">
                Comprovante (foto do cartão ou PDF)
              </label>
              <input
                key={chaveArquivo}
                id="vac-arquivo"
                type="file"
                className="form-control form-control-sm"
                required
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
              />
            </div>
            <div className="mb-3">
              <label className="form-label small" htmlFor="vac-obs">
                Observação
              </label>
              <input
                id="vac-obs"
                className="form-control form-control-sm"
                maxLength={1000}
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
              />
            </div>
            <div className="d-grid">
              <button type="submit" className="btn btn-primary btn-sm" disabled={enviando}>
                <i className="bi bi-send me-1" aria-hidden="true" /> Enviar para o RH
              </button>
            </div>
            <BarraDeEnvio progresso={progresso} />
          </form>
        </Cartao>
      </div>
    </div>
  );
}

/**
 * O registro das abas na web (DR302): o id canônico → o componente. A tela só
 * mostra as abas que o servidor devolveu (permitidas, na ordem do PHP) e que
 * têm componente aqui.
 */
export const ABAS_DA_WEB: Partial<Record<RH.IdAbaMinhaArea, (p: PropsDaAba) => ReactNode>> = {
  inicio: AbaInicio,
  ferias: AbaFerias,
  solicitacoes: AbaSolicitacoes,
  brindes: AbaBrindes,
  vacinas: AbaVacinas,
  // parte (c): início
  comunicados: AbaComunicados,
  pesquisas: AbaPesquisas,
  denuncias: AbaDenuncias,
  // parte (c): fim
};
