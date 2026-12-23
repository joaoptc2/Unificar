/**
 * Modelos — pages/templates.php:345-438 (PL142, PL143, PL148 a PL151):
 * abas Todos / Plano / Quadro / Diagrama (?tipo), "Ver desativados" (?inativos=1,
 * só com templates.edit), cartões agrupados por tipo com o resumo do conteúdo
 * (a miniatura do diagrama é uma imagem, XPL11), "Usar modelo", editar,
 * duplicar, ativar/desativar e excluir (os do sistema não se excluem).
 */
import type { CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { Cabecalho, M, SemPermissao, useAcaoComAviso, usePlanejamento } from './comum';
import { Miniatura } from './desenho';

const TIPOS = Planejamento.TipoModelo.options;
const USO: Record<Planejamento.TipoModelo, string> = {
  plan: '/planejamento/planos/novo',
  board: '/planejamento/quadros/novo',
  diagram: '/planejamento/diagramas/novo',
};

/** O endereço da lista com o tipo e o "desativados" (plan_url('templates', …)). */
export function enderecoDosModelos(tipo: string | null, inativos: boolean): string {
  const q = new URLSearchParams();
  if (tipo) q.set('tipo', tipo);
  if (inativos) q.set('inativos', '1');
  const s = q.toString();
  return `/planejamento/modelos${s ? `?${s}` : ''}`;
}

export function ListaModelos() {
  const { pode } = usePlanejamento();
  useTituloDaTela('Modelos');
  const [params] = useSearchParams();
  const tipoPedido = params.get('tipo') ?? '';
  const tipo = (TIPOS as readonly string[]).includes(tipoPedido)
    ? (tipoPedido as Planejamento.TipoModelo)
    : null;
  const pedeInativos = !!params.get('inativos') && params.get('inativos') !== '0';
  const cliente = useQueryClient();
  const { executar, ocupado } = useAcaoComAviso();
  const consulta = useQuery({
    queryKey: ['planejamento', 'modelos', tipo ?? '', pedeInativos],
    queryFn: () =>
      api.get(
        `/planejamento/modelos?${new URLSearchParams({ ...(tipo ? { tipo } : {}), ...(pedeInativos ? { inativos: '1' } : {}) })}`,
        Planejamento.ListaModelosResposta,
      ),
    enabled: pode('templates.view'),
  });
  if (!pode('templates.view')) return <SemPermissao />;
  const inativos = consulta.data?.inativos ?? false;
  const pd = consulta.data?.pode;
  const modelos = consulta.data?.modelos ?? [];
  const grupos = TIPOS.map((k) => [k, modelos.filter((m) => m.tipo === k)] as const).filter(
    ([, l]) => l.length > 0,
  );

  async function agir(m: Planejamento.ItemListaModelos, acao: 'duplicar' | 'alternar' | 'excluir') {
    if (acao === 'excluir' && !window.confirm(M.confirmarExcluirModelo)) return;
    await executar(
      async () => {
        const r =
          acao === 'excluir'
            ? await api.excluir(`/planejamento/modelos/${m.id}`, Planejamento.AvisoResposta)
            : acao === 'duplicar'
              ? await api.post(`/planejamento/modelos/${m.id}/duplicar`, Planejamento.CriadoResposta)
              : await api.post(`/planejamento/modelos/${m.id}/alternar`, Planejamento.AvisoResposta);
        await cliente.invalidateQueries({ queryKey: ['planejamento'] });
        return r;
      },
      (r) =>
        acao === 'duplicar' && 'id' in r
          ? `/planejamento/modelos/${(r as Planejamento.CriadoResposta).id}/editar`
          : acao === 'alternar'
            ? enderecoDosModelos(m.tipo, m.ativo)
            : enderecoDosModelos(m.tipo, false),
    );
  }

  return (
    <>
      <Cabecalho icone="bi-grid-1x2" titulo="Modelos">
        {pd?.editar && (
          <Link className="btn btn-outline-secondary btn-sm" to={enderecoDosModelos(tipo, !inativos)}>
            <i className={`bi ${inativos ? 'bi-eye' : 'bi-eye-slash'} me-1`} aria-hidden="true" />
            {inativos ? 'Ver ativos' : 'Ver desativados'}
          </Link>
        )}
        {pode('templates.create') && (
          <Link
            className="btn btn-primary btn-sm"
            to={`/planejamento/modelos/novo${tipo ? `?tipo=${tipo}` : ''}`}
          >
            <i className="bi bi-plus-lg me-1" aria-hidden="true" />
            Novo modelo
          </Link>
        )}
      </Cabecalho>
      <nav aria-label="Tipo de modelo">
        <ul className="nav nav-pills mb-3">
          <li className="nav-item">
            <Link
              className={`nav-link${tipo === null ? ' active' : ''}`}
              aria-current={tipo === null ? 'page' : undefined}
              to={enderecoDosModelos(null, inativos)}
            >
              Todos
            </Link>
          </li>
          {TIPOS.map((k) => (
            <li className="nav-item" key={k}>
              <Link
                className={`nav-link${tipo === k ? ' active' : ''}`}
                aria-current={tipo === k ? 'page' : undefined}
                to={enderecoDosModelos(k, inativos)}
              >
                <i className={`bi ${Planejamento.ICONES_TIPO_MODELO[k]} me-1`} aria-hidden="true" />
                {Planejamento.ROTULOS_TIPO_MODELO[k]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {consulta.isPending ? (
        <Carregando />
      ) : consulta.isError ? (
        <FalhaAoCarregar erro={consulta.error} />
      ) : (
        <>
          {inativos && (
            <div className="alert alert-secondary py-2 small">
              <i className="bi bi-eye-slash me-1" aria-hidden="true" />
              Exibindo modelos <strong>desativados</strong> (não aparecem para uso).
            </div>
          )}
          {modelos.length === 0 && (
            <div className="card">
              <div className="card-body text-center text-muted py-5">
                Nenhum modelo{inativos ? ' desativado' : ''}
                {tipo ? ' deste tipo' : ''}.
              </div>
            </div>
          )}
          {grupos.map(([k, lista]) => (
            <section key={k} aria-labelledby={`grupo-${k}`}>
              <h2 className="h6 text-muted mt-2 mb-2" id={`grupo-${k}`}>
                <i className={`bi ${Planejamento.ICONES_TIPO_MODELO[k]} me-1`} aria-hidden="true" />
                {Planejamento.TITULOS_GRUPO_MODELO[k]}
              </h2>
              <div className="row g-3 mb-3">
                {lista.map((t) => (
                  <div className="col-12 col-md-6 col-xl-4" key={t.id}>
                    <article className="card h-100 plan-tpl-card" aria-label={t.nome}>
                      <div className="card-body">
                        <div className="d-flex gap-3 align-items-start mb-2">
                          <div className="plan-tpl-icon text-primary">
                            <i
                              className={`bi ${t.icone || Planejamento.ICONES_TIPO_MODELO[k]}`}
                              aria-hidden="true"
                            />
                          </div>
                          <div className="flex-grow-1">
                            <div className="fw-semibold">{t.nome}</div>
                            <div className="small text-muted">
                              {t.sistema ? (
                                <span className="badge text-bg-info fw-normal">sistema</span>
                              ) : (
                                <span className="badge text-bg-light border fw-normal">
                                  {t.criador || 'personalizado'}
                                </span>
                              )}
                              {!t.ativo && (
                                <>
                                  {' '}
                                  <span className="badge text-bg-dark fw-normal">desativado</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        {t.descricao && <p className="small mb-2">{t.descricao}</p>}
                        <ResumoDoModelo resumo={t.resumo} nome={t.nome} />
                      </div>
                      <div className="card-footer bg-white d-flex flex-wrap gap-1 align-items-center">
                        {t.podeUsar && (
                          <Link className="btn btn-sm btn-primary" to={`${USO[t.tipo]}?modelo=${t.id}`}>
                            <i className="bi bi-magic me-1" aria-hidden="true" />
                            Usar modelo
                          </Link>
                        )}
                        <span className="ms-auto" />
                        {pd?.editar && (
                          <Link
                            className="btn btn-sm btn-outline-primary"
                            title="Editar"
                            aria-label={`Editar: ${t.nome}`}
                            to={`/planejamento/modelos/${t.id}/editar`}
                          >
                            <i className="bi bi-pencil" aria-hidden="true" />
                          </Link>
                        )}
                        {pd?.criar && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary"
                            title="Duplicar"
                            aria-label={`Duplicar: ${t.nome}`}
                            disabled={ocupado}
                            onClick={() => void agir(t, 'duplicar')}
                          >
                            <i className="bi bi-files" aria-hidden="true" />
                          </button>
                        )}
                        {pd?.editar && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary"
                            title={t.ativo ? 'Desativar' : 'Ativar'}
                            aria-label={`${t.ativo ? 'Desativar' : 'Ativar'}: ${t.nome}`}
                            disabled={ocupado}
                            onClick={() => void agir(t, 'alternar')}
                          >
                            <i className={`bi ${t.ativo ? 'bi-eye-slash' : 'bi-eye'}`} aria-hidden="true" />
                          </button>
                        )}
                        {pd?.excluir && !t.sistema && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            title="Excluir"
                            aria-label={`Excluir: ${t.nome}`}
                            disabled={ocupado}
                            onClick={() => void agir(t, 'excluir')}
                          >
                            <i className="bi bi-trash" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </article>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </>
  );
}

/** plan_template_summary (templates.php:91-125). */
export function ResumoDoModelo({ resumo, nome }: { resumo: Planejamento.ResumoModelo; nome: string }) {
  if (resumo.tipo === 'plan') {
    return (
      <>
        <div className="small text-muted">
          {resumo.itens} item(ns) · {resumo.tipoPlano}
        </div>
        <ul className="small mb-0 ps-3">
          {resumo.primeiros.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      </>
    );
  }
  if (resumo.tipo === 'board') {
    return (
      <>
        <div className="d-flex flex-wrap gap-1 mb-1">
          {resumo.colunas.map((c, i) => (
            <span
              key={i}
              className="badge text-bg-light border plan-tpl-coluna"
              style={{ '--plan-cor': c.cor } as CSSProperties}
            >
              {c.nome}
              {c.wip > 0 && (
                <>
                  {' '}
                  <small>WIP {c.wip}</small>
                </>
              )}
            </span>
          ))}
        </div>
        <div className="small text-muted">
          {resumo.tipoQuadro}
          {resumo.pontos ? ' · pontos' : ''}
          {resumo.sprintDias > 0 ? ` · sprint ${resumo.sprintDias}d` : ''}
          {resumo.etiquetas.length > 0 ? ` · ${resumo.etiquetas.join(', ')}` : ''}
        </div>
      </>
    );
  }
  if (resumo.miniatura) {
    return (
      <div className="plan-tpl-thumb mb-1">
        <Miniatura svg={resumo.miniatura} rotulo={`Miniatura do modelo ${nome}`} />
      </div>
    );
  }
  return (
    <div className="small text-muted">
      <i className="bi bi-diagram-3" aria-hidden="true" /> {resumo.nos} elemento(s), {resumo.arestas}{' '}
      conexão(ões)
    </div>
  );
}
