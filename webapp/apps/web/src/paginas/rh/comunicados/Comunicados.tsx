/**
 * Comunicados (RH10; docs/porte-rh-parte-c.md RHC26–RHC36, DR213, XR223,
 * XR230): a lista (V/announcements/index.php), a leitura no módulo
 * (V/announcements/show.php) e a leitura do funcionário
 * (V/my/announcement.php, página própria até a Minha Área da parte d).
 *
 * Quem gerencia (announcements.create/edit) vê tudo; quem não gerencia e tem
 * my.view vê a lista do portal aqui mesmo (DR213: o PHP levava à Minha Área);
 * os demais, só o publicado do seu departamento. A capa vem da rota
 * autenticada como data: (a CSP não deixa o <img> apontar para a API); o
 * corpo é o HTML que o servidor sanitizou, mostrado sem violar a CSP.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { HtmlSanitizado } from '../../../componentes/HtmlSanitizado';
import { useTituloDaTela } from '../../../titulo';
import { avisarRh, CarregandoNoCartao, FalhaNoCartao, SemPermissao, textoDoErro, useRh } from '../comum';
import {
  Cabecalho,
  CHAVE_C,
  dataCurta,
  dataHoraCurta,
  MC,
  seloComunicado,
  urlDoArquivoParteC,
  useImagemDaApi,
} from '../parteC';

function Capa({ id, classe, ativo }: { id: number; classe: string; ativo: boolean }) {
  const img = useImagemDaApi(`/rh/comunicados/${id}/capa`, ativo);
  if (!img) return null;
  return <img src={img} className={classe} alt="" />;
}

export function Comunicados() {
  const { pode } = useRh();
  useTituloDaTela('Comunicados');
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: CHAVE_C.comunicados,
    queryFn: () => api.get('/rh/comunicados', RH.ListaComunicados),
    enabled: pode('announcements.view'),
  });
  const [ocupado, setOcupado] = useState(false);
  if (!pode('announcements.view')) return <SemPermissao />;
  const gerencia = consulta.data?.gerencia ?? false;
  const itens = consulta.data?.itens ?? [];
  const lerEm = (id: number) =>
    !gerencia && pode('my.view') ? `/rh/comunicados/${id}/ler` : `/rh/comunicados/${id}`;

  async function acao(fazer: () => Promise<{ mensagem: string }>) {
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await fazer();
      if (r.mensagem) avisarRh('sucesso', r.mensagem);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await cliente.invalidateQueries({ queryKey: CHAVE_C.comunicados });
    }
  }

  return (
    <>
      <Cabecalho icone="bi-megaphone" titulo="Comunicados">
        {pode('announcements.create') && (
          <Link to="/rh/comunicados/novo" className="btn btn-primary btn-sm">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo comunicado
          </Link>
        )}
      </Cabecalho>
      {consulta.isPending ? (
        <CarregandoNoCartao />
      ) : consulta.isError ? (
        <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />
      ) : itens.length === 0 ? (
        <div className="card border-0 shadow-sm">
          <div className="card-body text-center text-muted py-4">Nenhum comunicado publicado.</div>
        </div>
      ) : (
        itens.map((a) => {
          const naoLido = !a.lido && !a.rascunho;
          // O rascunho: o PHP esmaece o cartão inteiro (opacity-75), o que deixava o selo
          // "Rascunho" e o texto abaixo de 4,5:1 (PDR234, XR246; junção da etapa 6d). Aqui o
          // cartão fica com a cor de sempre e ganha uma faixa cinza à esquerda (a do não lido é
          // azul); o selo diz o resto, como no brinde inativo da parte (d) (XR327).
          return (
            <article
              key={a.id}
              className={`card border-0 shadow-sm mb-3${naoLido ? ' border-start border-primary border-3' : ''}${a.rascunho ? ' border-start border-secondary border-3' : ''}`}
              aria-labelledby={`com-${a.id}`}
            >
              <div className="card-body">
                <div className="row g-3">
                  {a.capa && (
                    <div className="col-md-3">
                      <Capa id={a.id} ativo={a.capa} classe="img-fluid rounded rh-capa-lista" />
                    </div>
                  )}
                  <div className="col">
                    <div className="d-flex justify-content-between align-items-start flex-wrap gap-2">
                      <div>
                        {a.rascunho && (
                          <span className="badge bg-secondary me-1">
                            <i className="bi bi-pencil" aria-hidden="true" /> Rascunho
                          </span>
                        )}
                        {a.expirado && <span className="badge bg-dark me-1">Expirado</span>}
                        {a.fixo && (
                          <span className="badge bg-dark me-1">
                            <i className="bi bi-pin" aria-hidden="true" /> Fixo
                          </span>
                        )}
                        <span className={`badge ${seloComunicado(a.tipo)}`}>
                          {RH.ROTULOS_TIPO_COMUNICADO[a.tipo]}
                        </span>
                        {naoLido && <span className="badge bg-primary ms-1">Não lido</span>}
                        <h2 className="h5 fw-bold mt-2 mb-1" id={`com-${a.id}`}>
                          {a.titulo}
                        </h2>
                        <small className="text-muted">
                          {a.autor ?? ''} &middot;{' '}
                          {a.rascunho
                            ? `criado em ${dataHoraCurta(a.criadoEm)}`
                            : dataHoraCurta(a.publicadoEm)}{' '}
                          &middot; <i className="bi bi-people" aria-hidden="true" />{' '}
                          {a.departamento ?? 'Todos'}
                          {a.validade ? ` · válido até ${dataCurta(a.validade)}` : ''}
                        </small>
                      </div>
                      {gerencia && (
                        <div className="text-end small text-muted">
                          <div>
                            <i className="bi bi-eye" aria-hidden="true" /> {a.leituras ?? 0} leitura(s)
                          </div>
                          <div>
                            {a.portal && <span className="badge bg-light text-dark border">Portal</span>}{' '}
                            {a.email && (
                              <span
                                className={`badge ${a.emailEnviadoEm ? 'bg-success' : 'bg-light text-dark border'}`}
                                title={
                                  a.emailEnviadoEm
                                    ? `E-mails enfileirados em ${dataHoraCurta(a.emailEnviadoEm)}`
                                    : 'E-mail será enviado ao publicar'
                                }
                              >
                                <i className="bi bi-envelope" aria-hidden="true" /> E-mail
                                {a.emailEnviadoEm ? ' ✓' : ''}
                              </span>
                            )}{' '}
                            {a.anexo && (
                              <span className="badge bg-light text-dark border" title="Com anexo">
                                <i className="bi bi-paperclip" aria-hidden="true" />
                                <span className="visually-hidden">Com anexo</span>
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                    <p className="mt-2 mb-0">{a.trecho}</p>
                    <div className="mt-2 d-flex flex-wrap gap-1">
                      <Link to={lerEm(a.id)} className="btn btn-outline-primary btn-sm">
                        <i className="bi bi-book me-1" aria-hidden="true" />
                        Ler completo
                      </Link>
                      {pode('announcements.edit') && gerencia && (
                        <Link
                          to={`/rh/comunicados/${a.id}/editar`}
                          className="btn btn-outline-warning btn-sm"
                          aria-label={`Editar ${a.titulo}`}
                          title="Editar"
                        >
                          <i className="bi bi-pencil" aria-hidden="true" />
                        </Link>
                      )}
                      {a.rascunho && pode('announcements.create') && (
                        <button
                          type="button"
                          className="btn btn-outline-success btn-sm"
                          disabled={ocupado}
                          onClick={() =>
                            void acao(() => api.post(`/rh/comunicados/${a.id}/publicar`, RH.GravacaoParteC))
                          }
                        >
                          <i className="bi bi-send me-1" aria-hidden="true" />
                          Publicar
                        </button>
                      )}
                      {pode('announcements.delete') && gerencia && (
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          disabled={ocupado}
                          aria-label={`Excluir ${a.titulo}`}
                          title="Excluir"
                          onClick={() => {
                            if (window.confirm('Excluir este comunicado?'))
                              void acao(() => api.excluir(`/rh/comunicados/${a.id}`, RH.MensagemResposta));
                          }}
                        >
                          <i className="bi bi-trash" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </article>
          );
        })
      )}
    </>
  );
}

/** O corpo do comunicado e o anexo (o mesmo nas duas leituras). */
function Artigo({ c, portal }: { c: RH.ComunicadoLeitura; portal: boolean }) {
  return (
    <div className="row justify-content-center">
      <div className="col-lg-9">
        <article className="card border-0 shadow-sm">
          {c.capa && <Capa id={c.id} ativo={c.capa} classe="card-img-top rh-capa-leitura" />}
          <div className="card-body p-4">
            <div className="mb-2">
              {!portal && c.rascunho && <span className="badge bg-secondary">Rascunho</span>}{' '}
              {c.fixo && (
                <span className="badge bg-dark">
                  <i className="bi bi-pin" aria-hidden="true" /> Fixo
                </span>
              )}{' '}
              <span className={`badge ${seloComunicado(c.tipo)}`}>{RH.ROTULOS_TIPO_COMUNICADO[c.tipo]}</span>
            </div>
            <h2 className="fw-bold h3">{c.titulo}</h2>
            {c.resumo && <p className="lead fs-6 text-muted">{c.resumo}</p>}
            <small className="text-muted d-block mb-3">
              {portal
                ? `Publicado em ${dataHoraCurta(c.publicadoEm ?? c.criadoEm)}`
                : c.publicadoEm
                  ? `Publicado em ${dataHoraCurta(c.publicadoEm)}`
                  : `Criado em ${dataHoraCurta(c.criadoEm)}`}
              {c.validade ? ` · válido até ${dataCurta(c.validade)}` : ''}
            </small>
            <hr />
            {c.corpoHtml ? (
              <HtmlSanitizado html={c.corpoHtml} className="rh-comunicado-corpo" />
            ) : (
              <div className="rh-comunicado-corpo texto-livre">{c.corpoTexto}</div>
            )}
            {c.anexo && (
              <>
                <hr />
                <a
                  href={urlDoArquivoParteC('announcement', c.id)}
                  className="btn btn-outline-primary btn-sm"
                  target="_blank"
                  rel="noopener"
                >
                  <i className="bi bi-paperclip me-1" aria-hidden="true" /> {c.nomeAnexo || 'Anexo'}
                </a>
              </>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}

function Indisponivel({ voltar, mensagem }: { voltar: string; mensagem: string }) {
  return (
    <>
      <div className="alert alert-danger" role="alert">
        {mensagem}
      </div>
      <Link to={voltar} className="btn btn-outline-secondary btn-sm">
        <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
      </Link>
    </>
  );
}

/** Leitura no módulo (RHC34): registra a leitura no servidor. */
export function LerComunicado() {
  const { pode } = useRh();
  const id = Number(useParams().id);
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: [...CHAVE_C.comunicados, 'leitura', id],
    queryFn: async () => {
      const c = await api.get(`/rh/comunicados/${id}`, RH.ComunicadoLeitura);
      // A leitura acabou de ser gravada: a lista mostra "Não lido" de outro jeito.
      void cliente.invalidateQueries({ queryKey: CHAVE_C.comunicados, exact: true });
      return c;
    },
    enabled: pode('announcements.view') && id > 0,
    retry: false,
  });
  useTituloDaTela(consulta.data?.titulo ?? 'Comunicado');
  if (!pode('announcements.view')) return <SemPermissao />;
  if (consulta.error instanceof ErroDaApi && consulta.error.status === 404)
    return <Indisponivel voltar="/rh/comunicados" mensagem={consulta.error.message} />;
  return (
    <>
      <Cabecalho icone="bi-megaphone" titulo="Comunicado">
        {pode('announcements.edit') && consulta.data && (
          <Link to={`/rh/comunicados/${id}/editar`} className="btn btn-warning btn-sm">
            <i className="bi bi-pencil me-1" aria-hidden="true" /> Editar
          </Link>
        )}
        <Link to="/rh/comunicados" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      {consulta.isPending ? (
        <CarregandoNoCartao />
      ) : consulta.data ? (
        <Artigo c={consulta.data} portal={false} />
      ) : (
        <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />
      )}
    </>
  );
}

/**
 * Leitura do funcionário (RHC35; DR213): exige vínculo com funcionário, o
 * comunicado no portal e visível ao departamento dele; registra a leitura.
 */
export function LerComunicadoNoPortal() {
  const { pode } = useRh();
  const id = Number(useParams().id);
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: [...CHAVE_C.comunicados, 'portal', id],
    queryFn: async () => {
      const c = await api.get(`/rh/comunicados/${id}/portal`, RH.ComunicadoLeitura);
      void cliente.invalidateQueries({ queryKey: CHAVE_C.comunicados, exact: true });
      return c;
    },
    enabled: pode('my.view') && pode('announcements.view') && id > 0,
    retry: false,
  });
  useTituloDaTela(consulta.data?.titulo ?? 'Comunicado');
  if (!pode('my.view') || !pode('announcements.view')) return <SemPermissao />;
  const erro = consulta.error;
  if (erro instanceof ErroDaApi && (erro.status === 404 || erro.status === 403 || erro.status === 409))
    return <Indisponivel voltar="/rh/comunicados" mensagem={erro.message || MC.comunicadoIndisponivel} />;
  return (
    <>
      <div className="mb-3">
        <Link to="/rh/comunicados" className="text-decoration-none">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar aos comunicados
        </Link>
      </div>
      {consulta.isPending ? (
        <CarregandoNoCartao />
      ) : consulta.data ? (
        <Artigo c={consulta.data} portal />
      ) : (
        <FalhaNoCartao mensagem={textoDoErro(erro)} tentar={() => void consulta.refetch()} />
      )}
    </>
  );
}
