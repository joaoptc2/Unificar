/**
 * As abas da parte (c) na Minha Área (junção da etapa 6d;
 * docs/porte-rh-parte-d.md §12.2): Comunicados, Pesquisas e Denúncias, com os
 * textos e as classes de V/my/index.php:270-336 e V/my/_denuncias.php.
 * Registradas em `ABAS_DA_WEB` (abas.tsx) num bloco "parte (c)".
 *
 * - Comunicados: a lista do portal (Announcement::forPortal pela lista da
 *   parte c), "Novo" nos não lidos e "Ler" → a leitura do portal
 *   (/rh/comunicados/:id/ler, que registra a leitura). A capa vem da rota
 *   autenticada como data: (a CSP não deixa o <img> apontar para a API). O
 *   não lido ganha a borda à esquerda do .ann-card.unread do PHP
 *   (V/my/_top.php:32), que lá o .border-0 do Bootstrap apagava.
 * - Pesquisas: as abertas e as respondidas; na anônima (ou quando a hora
 *   gravada é 00:00:00) "Respondida em" só com o dia (U4); "Responder" →
 *   /rh/pesquisas/:id/responder.
 * - Denúncias: só o texto e dois links às páginas do canal (XR201 e DR213 da
 *   parte c). A aba não chama o canal: o bilhete e o envio são da página
 *   /canal/denuncia, fora do shell; os links são navegação de verdade (sai do
 *   shell, como o link da comissão), não troca de rota.
 */
import { Link } from 'react-router';
import { RH } from '@unificar/shared';
import { dataCurta, dataHoraCurta, seloComunicado, useImagemDaApi } from '../parteC';
import type { PropsDaAba } from './abas';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

function Vazio({ texto }: { texto: string }) {
  return (
    <div className="card border-0 shadow-sm">
      <div className="card-body text-center text-muted py-4">{texto}</div>
    </div>
  );
}

function Capa({ id }: { id: number }) {
  const img = useImagemDaApi(`/rh/comunicados/${id}/capa`, true);
  if (!img) return null;
  return <img src={img} className="card-img-top rh-capa-lista" alt="" />;
}

// ---------------------------------------------------------------------------
// Comunicados (V/my/index.php:270-301)

export function AbaComunicados({ dados }: PropsDaAba) {
  const lista = dados.comunicados?.lista;
  if (!lista) return null;
  if (lista.length === 0) return <Vazio texto="Nenhum comunicado no momento." />;
  return (
    <div className="row g-3">
      {lista.map((a) => (
        <div className="col-md-6" key={a.id}>
          <article
            className={`card border-0 shadow-sm h-100 ann-card${a.lido ? '' : ' unread border-start border-primary border-3'}`}
            aria-labelledby={`ma-com-${a.id}`}
          >
            {a.capa && <Capa id={a.id} />}
            <div className="card-body">
              <div className="mb-1">
                {a.fixo && (
                  <>
                    <span className="badge bg-dark">
                      <i className="bi bi-pin" aria-hidden="true" /> Fixo
                    </span>{' '}
                  </>
                )}
                <span className={`badge ${seloComunicado(a.tipo)}`}>
                  {RH.ROTULOS_TIPO_COMUNICADO[a.tipo]}
                </span>
                {!a.lido && (
                  <>
                    {' '}
                    <span className="badge bg-primary">Novo</span>
                  </>
                )}
                {a.anexo && (
                  <>
                    {' '}
                    <span className="badge bg-light text-dark border">
                      <i className="bi bi-paperclip" aria-hidden="true" /> Anexo
                    </span>
                  </>
                )}
              </div>
              <h2 className="h6 fw-bold mb-1" id={`ma-com-${a.id}`}>
                {a.titulo}
              </h2>
              <small className="text-muted d-block mb-2">
                {dataHoraCurta(a.publicadoEm)}
                {a.validade ? ` · válido até ${dataCurta(a.validade)}` : ''}
              </small>
              <p className="small mb-2 text-break">{a.trecho}</p>
              <Link to={`/rh/comunicados/${a.id}/ler`} className="btn btn-outline-primary btn-sm">
                <i className="bi bi-book me-1" aria-hidden="true" /> Ler
                <span className="visually-hidden"> {a.titulo}</span>
              </Link>
            </div>
          </article>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pesquisas (V/my/index.php:303-336)

/** "Respondida em": só o dia quando o servidor mandou só o dia (anônima ou 00:00:00, U4). */
function respondidaEm(v: string | null): string {
  if (!v) return '';
  return v.length <= 10 ? dataCurta(v) : dataHoraCurta(v);
}

export function AbaPesquisas({ dados }: PropsDaAba) {
  const lista = dados.pesquisas?.lista;
  if (!lista) return null;
  if (lista.length === 0) return <Vazio texto="Nenhuma pesquisa disponível no momento." />;
  return (
    <div className="row g-3">
      {lista.map((s) => (
        <div className="col-md-6 col-lg-4" key={s.id}>
          <article className="card border-0 shadow-sm h-100" aria-labelledby={`ma-pes-${s.id}`}>
            <div className="card-body">
              <span className="badge bg-info text-dark">{RH.ROTULOS_TIPO_PESQUISA[s.tipo]}</span>{' '}
              {s.anonima ? (
                <span className="badge bg-dark">
                  <i className="bi bi-incognito" aria-hidden="true" /> Anônima
                </span>
              ) : (
                <span className="badge bg-light text-dark border">Identificada</span>
              )}{' '}
              {s.respondida ? (
                <span className="badge bg-success">Respondida</span>
              ) : (
                <span className="badge bg-warning text-dark">Aguardando resposta</span>
              )}
              <h2 className="h6 fw-bold mt-2 mb-1" id={`ma-pes-${s.id}`}>
                {s.titulo}
              </h2>
              {s.descricao && (
                <p className="small text-muted mb-2 text-break">
                  {Array.from(s.descricao).slice(0, 140).join('')}
                </p>
              )}
              <small className="text-muted d-block">
                {s.perguntas} pergunta(s)
                {s.fim ? ` · até ${dataCurta(s.fim)}` : ''}
              </small>
            </div>
            <div className="card-footer bg-transparent">
              {s.respondida ? (
                <span className="small text-success">
                  <i className="bi bi-check-circle me-1" aria-hidden="true" />
                  Respondida em {respondidaEm(s.respondidaEm)}
                </span>
              ) : (
                <Link to={`/rh/pesquisas/${s.id}/responder`} className="btn btn-primary btn-sm w-100">
                  <i className="bi bi-pencil-square me-1" aria-hidden="true" /> Responder
                  <span className="visually-hidden"> {s.titulo}</span>
                </Link>
              )}
            </div>
          </article>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Denúncias (V/my/_denuncias.php; o formulário e a consulta são do canal)

export function AbaDenuncias({ dados }: PropsDaAba) {
  if (!dados.denuncias) return null;
  return (
    <div className="row g-3">
      <div className="col-lg-7">
        <section className="card border-0 shadow-sm mb-4">
          <h2 className="card-header bg-white fw-semibold h6 mb-0 py-2">
            <i className="bi bi-shield-exclamation me-1" aria-hidden="true" /> Abrir denúncia anônima
          </h2>
          <div className="card-body">
            <div className="alert alert-light border small">
              <i className="bi bi-incognito me-1" aria-hidden="true" /> <strong>Como funciona:</strong> o
              sistema <u>não grava</u> quem abriu a denúncia (nem seu usuário, nem o computador). Ao enviar,
              você recebe um <strong>protocolo</strong> e uma <strong>chave</strong> — guarde-os: são a única
              forma de acompanhar a apuração e de conversar com a comissão. Evite colocar no texto ou no anexo
              algo que identifique você, a menos que queira se identificar.
            </div>
            <div className="d-grid">
              <a href={`${BASE}/canal/denuncia`} className="btn btn-danger btn-sm">
                <i className="bi bi-send me-1" aria-hidden="true" /> Abrir denúncia anônima
              </a>
            </div>
          </div>
        </section>
      </div>
      <div className="col-lg-5">
        <section className="card border-0 shadow-sm mb-4">
          <h2 className="card-header bg-white fw-semibold h6 mb-0 py-2">
            <i className="bi bi-search me-1" aria-hidden="true" /> Acompanhar uma denúncia
          </h2>
          <div className="card-body">
            <p className="small text-muted">
              Informe o protocolo e a chave na página de acompanhamento. A consulta também pode ser feita sem
              login.
            </p>
            <div className="d-grid">
              <a href={`${BASE}/canal/acompanhar`} className="btn btn-outline-primary btn-sm">
                <i className="bi bi-search me-1" aria-hidden="true" /> Acompanhar
              </a>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
