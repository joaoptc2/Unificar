/**
 * Novo diagrama — pages/diagrams.php:412-511 (PL111, PL112): título, tipo,
 * descrição, plano vinculado (?plano), público e "Começar a partir de" (em
 * branco ou um modelo ativo, com a miniatura como imagem). Escolher um
 * modelo troca o tipo pelo mapa de nomes do PHP (tipoSugerido; PDP6).
 * Criado, vai ao editor (com diagrams.edit) ou à visualização.
 */
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { Cabecalho, L, largura, SemPermissao, useAcaoComAviso, usePlanejamento } from './comum';
import { Miniatura } from './desenho';

export function NovoDiagrama() {
  const { pode } = usePlanejamento();
  useTituloDaTela('Novo diagrama');
  const [params] = useSearchParams();
  const consulta = useQuery({
    queryKey: ['planejamento', 'modelos-de-diagrama'],
    queryFn: () => api.get('/planejamento/diagramas/modelos', Planejamento.ModelosDiagramaResposta),
    enabled: pode('diagrams.create'),
  });
  const tipoPedido = params.get('tipo') ?? '';
  const [titulo, setTitulo] = useState('');
  const [tipo, setTipo] = useState<string>(
    (Planejamento.TipoDiagrama.options as readonly string[]).includes(tipoPedido) ? tipoPedido : 'flowchart',
  );
  const [descricao, setDescricao] = useState('');
  const [plano, setPlano] = useState<string>(String(Number(params.get('plano') ?? 0) || ''));
  const [publico, setPublico] = useState(true);
  const [modelo, setModelo] = useState<number>(Number(params.get('modelo') ?? 0) || 0);
  const { executar, ocupado } = useAcaoComAviso();

  if (!pode('diagrams.create')) return <SemPermissao />;
  if (consulta.isPending) return <Carregando />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  const { modelos, planos } = consulta.data;

  function escolher(m: Planejamento.ModeloDiagramaParaUso | null) {
    setModelo(m ? m.id : 0);
    if (m?.tipoSugerido) setTipo(m.tipoSugerido);
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    void executar(
      () =>
        api.post('/planejamento/diagramas', Planejamento.CriadoResposta, {
          titulo,
          tipo,
          descricao,
          modeloId: modelo || null,
          planoId: plano ? Number(plano) : null,
          publico,
        }),
      (r) =>
        `/planejamento/diagramas/${(r as Planejamento.CriadoResposta).id}${pode('diagrams.edit') ? '/editar' : ''}`,
    );
  }

  return (
    <>
      <Cabecalho icone="bi-diagram-3" titulo="Novo diagrama">
        <Link className="btn btn-outline-secondary btn-sm" to="/planejamento/diagramas">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" />
          Voltar
        </Link>
      </Cabecalho>
      <form onSubmit={enviar}>
        <div className="row g-3">
          <div className="col-lg-4">
            <div className="card">
              <div className="card-body">
                <div className="mb-3">
                  <label className="form-label" htmlFor="pdgTitleInput">
                    Título
                  </label>
                  <input
                    className="form-control"
                    id="pdgTitleInput"
                    maxLength={L.tituloDiagrama}
                    placeholder="Ex.: Fluxo de admissão do paciente"
                    value={titulo}
                    onChange={(e) => setTitulo(e.target.value)}
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="pdgKind">
                    Tipo
                  </label>
                  <select
                    id="pdgKind"
                    className="form-select"
                    value={tipo}
                    onChange={(e) => setTipo(e.target.value)}
                  >
                    {Planejamento.TipoDiagrama.options.map((k) => (
                      <option key={k} value={k}>
                        {Planejamento.ROTULOS_TIPO_DIAGRAMA[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="pdgDesc">
                    Descrição <span className="text-muted">(opcional)</span>
                  </label>
                  <textarea
                    className="form-control"
                    id="pdgDesc"
                    rows={3}
                    value={descricao}
                    onChange={(e) => setDescricao(e.target.value)}
                  />
                </div>
                {planos.length > 0 && (
                  <div className="mb-3">
                    <label className="form-label" htmlFor="pdgPlan">
                      Plano de trabalho vinculado
                    </label>
                    <select
                      id="pdgPlan"
                      className="form-select"
                      value={plano}
                      onChange={(e) => setPlano(e.target.value)}
                    >
                      <option value="">— nenhum —</option>
                      {planos.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.titulo}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="form-check mb-3">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="pdgPublic"
                    checked={publico}
                    aria-describedby="pdgPublicAjuda"
                    onChange={(e) => setPublico(e.target.checked)}
                  />
                  <label className="form-check-label" htmlFor="pdgPublic">
                    Público (visível a todos com acesso aos diagramas)
                  </label>
                  <div className="form-text" id="pdgPublicAjuda">
                    Desmarcado: só você e os gestores do módulo veem este diagrama.
                  </div>
                </div>
                <button className="btn btn-primary" type="submit" disabled={ocupado}>
                  <i className="bi bi-plus-lg me-1" aria-hidden="true" />
                  Criar e abrir no editor
                </button>
              </div>
            </div>
          </div>
          <div className="col-lg-8">
            <fieldset className="card">
              <div className="card-body">
                <legend className="h6 mb-3">Começar a partir de</legend>
                <div className="row g-2">
                  <div className="col-6 col-md-4">
                    <label className={`card h-100 pdg-tpl-pick${modelo === 0 ? ' active' : ''}`}>
                      <input
                        type="radio"
                        name="modelo"
                        className="visually-hidden"
                        checked={modelo === 0}
                        onChange={() => escolher(null)}
                      />
                      <div className="pdg-thumb d-flex align-items-center justify-content-center text-muted">
                        <i className="bi bi-file-earmark fs-1" aria-hidden="true" />
                      </div>
                      <div className="card-body p-2">
                        <div className="fw-semibold small">Em branco</div>
                        <div className="small text-muted">Comece do zero.</div>
                      </div>
                    </label>
                  </div>
                  {modelos.map((t) => (
                    <div className="col-6 col-md-4" key={t.id}>
                      <label
                        className={`card h-100 pdg-tpl-pick pdg-card${modelo === t.id ? ' active' : ''}`}
                      >
                        <input
                          type="radio"
                          name="modelo"
                          className="visually-hidden"
                          checked={modelo === t.id}
                          onChange={() => escolher(t)}
                        />
                        <div className="pdg-thumb">
                          {/* carga2-01 (XPL35): sem miniatura (acima de 256 KB), o ícone do modelo */}
                          {t.miniatura ? (
                            <Miniatura svg={t.miniatura} />
                          ) : (
                            <i
                              className={`bi ${t.icone || 'bi-diagram-3'} fs-1 text-muted`}
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <div className="card-body p-2">
                          <div className="fw-semibold small">
                            <i className={`bi ${t.icone || 'bi-diagram-3'} me-1`} aria-hidden="true" />
                            {t.nome}
                          </div>
                          {t.descricao && (
                            <div className="small text-muted">
                              {largura(t.descricao, L.larguraDescricaoModeloDiagrama)}
                            </div>
                          )}
                        </div>
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            </fieldset>
          </div>
        </div>
      </form>
    </>
  );
}
