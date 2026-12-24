/**
 * Painel da Busca Fonada — E/pages/painel.php (EF25-EF30): os seis cartões
 * com o link para a lista filtrada, a fila das ligações do dia, os alertas
 * vermelhos e os retornos de 60/90 vencidos. Tudo dentro da janela de
 * vigilância (XE2, PE1), que a tela diz qual é; os cartões levam a filtros
 * que dão o mesmo número na lista (XE13: "Retornos vencidos" vai a
 * retorno=vencido, e "Ver todas" e o número da fila contam ligar + em
 * andamento).
 */
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Enfermagem } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, Exige, M, SeloStatus, dataBr, useEnfermagem } from './comum';
import { SEM_BUSCA } from './filtros';

type Cartoes = Enfermagem.PainelResposta['cartoes'];

/** Os cartões na ordem do PHP (painel.php:33-40): título, contagem, ícone, cor, filtro da lista. */
const CARTOES: [string, keyof Cartoes, string, string, string][] = [
  ['Ligar (30 dias)', 'ligar', 'bi-telephone-outbound', 'warning', 'status=ligar'],
  ['Em andamento', 'emAndamento', 'bi-telephone', 'info', 'status=em_andamento'],
  ['Aguardando 30 dias', 'aguardando', 'bi-hourglass-split', 'primary', 'status=aguardando'],
  ['Avisar CCIH', 'avisarCcih', 'bi-exclamation-octagon', 'danger', 'alerta=vermelho'],
  ['Retornos vencidos', 'retornosVencidos', 'bi-shield-exclamation', 'dark', 'retorno=vencido'],
  ['Não localizados', 'naoLocalizados', 'bi-question-circle', 'secondary', 'status=nao_localizado'],
];

const ficha = (id: number) => `/enfermagem/cirurgias/${id}`;

export function Painel() {
  return (
    <Exige chave="ccih.view">
      <PainelDaBusca />
    </Exige>
  );
}

function PainelDaBusca() {
  const { pode } = useEnfermagem();
  useTituloDaTela('Painel');
  const painel = useQuery({
    queryKey: [...CHAVE, 'painel'],
    queryFn: () => api.get('/enfermagem/painel', Enfermagem.PainelResposta),
  });

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-speedometer2 me-2" aria-hidden="true" />
          Painel — Busca Fonada
        </h1>
        <div className="d-flex gap-2">
          <Link className="btn btn-outline-secondary btn-sm" to="/enfermagem/roteiro">
            <i className="bi bi-card-checklist me-1" aria-hidden="true" />
            Roteiro
          </Link>
          {pode('ccih.manage') && (
            <Link className="btn btn-primary btn-sm" to="/enfermagem/cirurgias/nova">
              <i className="bi bi-plus-lg me-1" aria-hidden="true" />
              Nova cirurgia
            </Link>
          )}
        </div>
      </div>

      {painel.isPending ? (
        <Carregando />
      ) : painel.isError ? (
        <FalhaAoCarregar erro={painel.error} />
      ) : (
        <ConteudoDoPainel dados={painel.data} />
      )}
    </>
  );
}

function ConteudoDoPainel({ dados }: { dados: Enfermagem.PainelResposta }) {
  const { cartoes, fila, vermelhos, retornos, janela } = dados;
  return (
    <>
      <p className="small text-muted mb-3" data-teste="nota-janela">
        <i className="bi bi-calendar-range me-1" aria-hidden="true" />
        {M.notaJanela(dataBr(janela.desde))}
      </p>

      <div className="row g-2 g-md-3 mb-3">
        {CARTOES.map(([titulo, chave, icone, cor, filtro]) => (
          <div className="col-6 col-md-4 col-xl-2" key={chave}>
            <Link
              className={`card text-decoration-none h-100 border-${cor}-subtle`}
              to={`/enfermagem/pacientes?${filtro}`}
              state={SEM_BUSCA}
              aria-label={`${titulo}: ${cartoes[chave]}`}
            >
              <div className="card-body text-center py-3">
                <i className={`bi ${icone} fs-3 text-${cor}`} aria-hidden="true" />
                <div className="fs-3 fw-bold lh-1 mt-1 text-body">{cartoes[chave]}</div>
                <div className="small text-muted">{titulo}</div>
              </div>
            </Link>
          </div>
        ))}
      </div>

      <div className="row g-3">
        {/* Fila de ligações do dia */}
        <div className="col-12 col-lg-7">
          <section className="card h-100" aria-labelledby="enf-fila-titulo">
            <div className="card-header d-flex justify-content-between align-items-center">
              <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-fila-titulo">
                <i className="bi bi-telephone-outbound me-1" aria-hidden="true" />
                Ligações do dia (30 dias)
              </h2>
              <span className="badge text-bg-warning">{fila.total}</span>
            </div>
            {fila.itens.length === 0 ? (
              <div className="card-body text-center text-muted py-5">
                <i className="bi bi-check2-circle fs-2 d-block mb-2 opacity-50" aria-hidden="true" />
                {M.filaVazia}
              </div>
            ) : (
              <>
                <ul className="list-group list-group-flush">
                  {fila.itens.map((c) => (
                    <li
                      key={c.id}
                      className="list-group-item d-flex justify-content-between align-items-center gap-2"
                    >
                      <div className="min-w-0">
                        <Link
                          to={ficha(c.id)}
                          // web2-03: o nome inteiro, quebrando a linha (era cortado no celular).
                          className="fw-semibold text-decoration-none d-block portal-quebra"
                        >
                          {c.paciente}
                        </Link>
                        <div className="small text-muted">
                          Operada em {dataBr(c.dataCirurgia)} · {c.procedimento}
                        </div>
                      </div>
                      <div className="text-end flex-shrink-0">
                        {c.celular && (
                          <a
                            className="btn btn-sm btn-outline-success py-0 px-2 me-1"
                            href={`tel:${c.celular}`}
                            aria-label="Ligar"
                            title="Ligar"
                          >
                            <i className="bi bi-telephone" aria-hidden="true" />
                          </a>
                        )}
                        <SeloStatus status={c.status} />
                      </div>
                    </li>
                  ))}
                </ul>
                {fila.total > fila.itens.length && (
                  <div className="card-footer text-center small">
                    <Link to="/enfermagem/pacientes?status=fila" state={SEM_BUSCA}>
                      Ver todas
                    </Link>
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        {/* Alertas e retornos */}
        <div className="col-12 col-lg-5">
          <section className="card mb-3" aria-labelledby="enf-vermelhos-titulo">
            <div className="card-header d-flex justify-content-between align-items-center">
              <h2 className="fs-6 mb-0 fw-normal lh-base text-danger" id="enf-vermelhos-titulo">
                <i className="bi bi-exclamation-octagon me-1" aria-hidden="true" />
                Avisar CCIH
              </h2>
              <span className="badge text-bg-danger">{vermelhos.total}</span>
            </div>
            {vermelhos.itens.length === 0 ? (
              <div className="card-body text-center text-muted py-4 small">{M.semVermelhos}</div>
            ) : (
              <ul className="list-group list-group-flush">
                {vermelhos.itens.map((c) => (
                  <li
                    key={c.id}
                    className="list-group-item d-flex justify-content-between align-items-center gap-2"
                  >
                    <Link to={ficha(c.id)} className="text-decoration-none portal-quebra">
                      {c.paciente}
                    </Link>
                    <span className="small text-muted text-nowrap">{dataBr(c.contatoData)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="enf-retornos-titulo">
            <div className="card-header d-flex justify-content-between align-items-center">
              <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-retornos-titulo">
                <i className="bi bi-shield-exclamation me-1" aria-hidden="true" />
                Retornos 60/90 vencidos
              </h2>
              <span className="badge text-bg-dark">{retornos.total}</span>
            </div>
            {retornos.itens.length === 0 ? (
              <div className="card-body text-center text-muted py-4 small">{M.semRetornosVencidos}</div>
            ) : (
              <ul className="list-group list-group-flush">
                {retornos.itens.map((c) => (
                  <li
                    key={c.id}
                    className="list-group-item d-flex justify-content-between align-items-center gap-2"
                  >
                    <Link to={ficha(c.id)} className="text-decoration-none portal-quebra">
                      {c.paciente}
                    </Link>
                    <span className="small text-nowrap">
                      {c.r60Vencido && <span className="badge text-bg-warning">60d</span>}{' '}
                      {c.r90Vencido && <span className="badge text-bg-warning">90d</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
