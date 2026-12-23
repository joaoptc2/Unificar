/**
 * Novo quadro e configurar quadro — pages/boards.php:136-260 (PL71 a PL77).
 * No novo, "Modelo de quadro" (os modelos ativos; ?modelo pré-seleciona;
 * trocar preenche nome vazio, tipo, etiquetas, pontos e sprint) e ?plano
 * pré-seleciona o plano. Ao configurar, as colunas aparecem só para leitura
 * (são mexidas no próprio quadro). Quadro arquivado volta ao quadro com o
 * aviso; quadro que não existe ou que a pessoa não vê volta à lista.
 */
import { useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Planejamento } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import {
  Cabecalho,
  L,
  M,
  SemPermissao,
  useAcaoComAviso,
  useAlgoPorSalvar,
  usePlanejamento,
  rotuloDoUsuario,
} from './comum';

export function FormularioQuadro() {
  const { id } = useParams();
  const edicao = id !== undefined;
  const { pode } = usePlanejamento();
  useTituloDaTela(edicao ? 'Configurar quadro' : 'Novo quadro');
  const config = useQuery({
    queryKey: ['planejamento', 'quadro-configuracao', id],
    queryFn: () =>
      api.get(`/planejamento/quadros/${id}/configuracao`, Planejamento.ConfiguracaoQuadroResposta),
    enabled: edicao && pode('boards.edit'),
    retry: false,
  });
  const estado = useQuery({
    queryKey: ['planejamento', 'quadro-estado', id],
    queryFn: () => api.get(`/planejamento/quadros/${id}/estado`, Planejamento.EstadoQuadro),
    enabled: edicao && pode('boards.edit') && config.isSuccess,
  });
  const modelos = useQuery({
    queryKey: ['planejamento', 'modelos-de-quadro'],
    queryFn: () => api.get('/planejamento/quadros/modelos', Planejamento.ModelosQuadroResposta),
    enabled: !edicao && pode('boards.create'),
  });
  const usuarios = useQuery({
    queryKey: ['planejamento', 'usuarios'],
    queryFn: () => api.get('/planejamento/usuarios', Planejamento.UsuariosAtivosResposta),
    enabled: !edicao && pode('boards.view'),
    staleTime: 60_000,
  });

  if (!pode(edicao ? 'boards.edit' : 'boards.create')) return <SemPermissao />;
  if (edicao && config.error instanceof ErroDaApi) {
    if (config.error.status === 404)
      return <VoltarComAviso tipo="erro" texto={M.quadroNaoEncontrado} para="/planejamento/quadros" />;
    if (config.error.status === 409)
      return (
        <VoltarComAviso
          tipo="aviso"
          texto={M.quadroArquivadoConfigurar}
          para={`/planejamento/quadros/${id}`}
        />
      );
  }
  const falha = config.error ?? modelos.error ?? usuarios.error;
  if (falha) return <FalhaAoCarregar erro={falha} />;
  if (edicao ? config.isPending : modelos.isPending || usuarios.isPending) return <Carregando />;
  if (edicao && config.data)
    return (
      <Formulario
        config={config.data}
        colunas={estado.data?.colunas ?? null}
        modelos={[]}
        usuarios={config.data.usuarios}
        planos={config.data.planos}
      />
    );
  return (
    <Formulario
      config={null}
      colunas={null}
      modelos={modelos.data?.modelos ?? []}
      usuarios={usuarios.data?.usuarios ?? []}
      planos={modelos.data?.planos ?? []}
    />
  );
}

function Formulario({
  config,
  colunas,
  modelos,
  usuarios,
  planos,
}: {
  config: Planejamento.ConfiguracaoQuadroResposta | null;
  colunas: Planejamento.ColunaQuadro[] | null;
  modelos: Planejamento.ModeloQuadroParaUso[];
  usuarios: Planejamento.UsuarioAtivo[];
  planos: { id: number; titulo: string }[];
}) {
  const { me } = usePlanejamento();
  const [params] = useSearchParams();
  const q = config?.quadro ?? null;
  const pedido = Number(params.get('modelo') ?? 0);
  const tplSel = modelos.find((m) => m.id === pedido) ?? null;
  const [nome, setNome] = useState(q?.nome ?? tplSel?.nome ?? '');
  const [tipo, setTipo] = useState<string>(q?.tipo ?? tplSel?.tipo ?? 'kanban');
  const [descricao, setDescricao] = useState(q?.descricao ?? '');
  const [etiquetas, setEtiquetas] = useState(q ? (q.etiquetas ?? '') : (tplSel?.etiquetas ?? ''));
  const [plano, setPlano] = useState<string>(
    String(Number(params.get('plano') ?? 0) || (q?.planoId ?? '') || ''),
  );
  const [pontos, setPontos] = useState(q ? q.usaPontos : (tplSel?.pontos ?? false));
  const [sprintDias, setSprintDias] = useState<string>(
    q
      ? q.sprintDias !== null
        ? String(q.sprintDias)
        : ''
      : tplSel?.sprintDias
        ? String(tplSel.sprintDias)
        : '',
  );
  const [sprintInicio, setSprintInicio] = useState(q?.sprintInicio ?? '');
  const [privado, setPrivado] = useState(q?.privado ?? false);
  const [membros, setMembros] = useState<number[]>(config ? config.membros : [me.usuario.id]);
  const [modelo, setModelo] = useState<number>(tplSel ? tplSel.id : 0);
  const [aplicado, setAplicado] = useState<number>(tplSel ? tplSel.id : 0);
  const algo = useAlgoPorSalvar();
  const { executar, ocupado } = useAcaoComAviso(algo);

  function escolherModelo(idModelo: number) {
    setModelo(idModelo);
    const t = modelos.find((m) => m.id === idModelo);
    setAplicado(t ? t.id : 0);
    if (!t) return;
    if (!nome.trim()) setNome(t.nome);
    setTipo(t.tipo);
    setEtiquetas(t.etiquetas);
    setPontos(t.pontos);
    setSprintDias(t.sprintDias ? String(t.sprintDias) : '');
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    const dados = {
      nome,
      descricao,
      tipo,
      privado,
      usaPontos: pontos,
      sprintDias,
      sprintInicio,
      etiquetas,
      planoId: plano ? Number(plano) : null,
      membros,
    };
    if (q) {
      void executar(
        () => api.put(`/planejamento/quadros/${q.id}`, Planejamento.AvisoResposta, dados),
        `/planejamento/quadros/${q.id}`,
      );
    } else {
      void executar(
        () =>
          api.post('/planejamento/quadros', Planejamento.CriadoResposta, {
            ...dados,
            modeloId: modelo || null,
            modeloAplicado: aplicado,
          }),
        (r) => `/planejamento/quadros/${(r as Planejamento.CriadoResposta).id}`,
      );
    }
  }

  return (
    <>
      <Cabecalho icone="bi-kanban" titulo={q ? 'Configurar quadro' : 'Novo quadro'}>
        <Link
          className="btn btn-outline-secondary btn-sm"
          to={q ? `/planejamento/quadros/${q.id}` : '/planejamento/quadros'}
        >
          Voltar
        </Link>
      </Cabecalho>
      <form className="row g-3" onSubmit={enviar} onInput={algo.mexeu}>
        <div className="col-12 col-xl-8">
          <div className="card mb-3">
            <div className="card-body row g-3">
              <div className="col-md-8">
                <label className="form-label" htmlFor="quadroNome">
                  Nome *
                </label>
                <input
                  id="quadroNome"
                  className="form-control"
                  required
                  maxLength={L.nomeQuadro}
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="quadroTipo">
                  Tipo
                </label>
                <select
                  id="quadroTipo"
                  className="form-select"
                  value={tipo}
                  onChange={(e) => setTipo(e.target.value)}
                >
                  {Planejamento.TipoQuadro.options.map((k) => (
                    <option key={k} value={k}>
                      {Planejamento.ROTULOS_TIPO_QUADRO[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="quadroDescricao">
                  Descrição
                </label>
                <textarea
                  id="quadroDescricao"
                  className="form-control"
                  rows={2}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="quadroEtiquetas">
                  Etiquetas disponíveis (separadas por vírgula)
                </label>
                <input
                  id="quadroEtiquetas"
                  className="form-control"
                  maxLength={L.colunaEtiquetasQuadro}
                  placeholder="urgente, melhoria, rotina"
                  value={etiquetas}
                  onChange={(e) => setEtiquetas(e.target.value)}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="quadroPlano">
                  Plano de trabalho vinculado
                </label>
                <select
                  id="quadroPlano"
                  className="form-select"
                  value={plano}
                  onChange={(e) => setPlano(e.target.value)}
                >
                  <option value="">—</option>
                  {planos.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.titulo}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-4">
                <div className="form-check form-switch mt-2">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="usePoints"
                    checked={pontos}
                    onChange={(e) => setPontos(e.target.checked)}
                  />
                  <label className="form-check-label" htmlFor="usePoints">
                    Usar pontos (story points)
                  </label>
                </div>
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="quadroSprint">
                  Duração da sprint (dias)
                </label>
                <input
                  id="quadroSprint"
                  type="number"
                  min={1}
                  max={L.sprintDiasMax}
                  className="form-control"
                  value={sprintDias}
                  onChange={(e) => setSprintDias(e.target.value)}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="quadroSprintInicio">
                  Início da sprint atual
                </label>
                <input
                  id="quadroSprintInicio"
                  type="date"
                  className="form-control"
                  value={sprintInicio}
                  onChange={(e) => setSprintInicio(e.target.value)}
                />
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-body row g-3">
              <div className="col-12">
                <div className="form-check form-switch">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="isPrivate"
                    checked={privado}
                    onChange={(e) => setPrivado(e.target.checked)}
                  />
                  <label className="form-check-label" htmlFor="isPrivate">
                    Quadro privado (somente membros, autor e gestores)
                  </label>
                </div>
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="quadroMembros">
                  Membros
                </label>
                <select
                  id="quadroMembros"
                  className="form-select"
                  multiple
                  size={8}
                  value={membros.map(String)}
                  aria-describedby="quadroMembrosAjuda"
                  onChange={(e) => setMembros([...e.target.selectedOptions].map((o) => Number(o.value)))}
                >
                  {usuarios.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {rotuloDoUsuario(u)}
                    </option>
                  ))}
                </select>
                <div className="form-text" id="quadroMembrosAjuda">
                  Segure Ctrl (ou Cmd) para selecionar vários. O autor do quadro é sempre membro.
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="col-12 col-xl-4">
          {!q ? (
            <fieldset className="card mb-3">
              <legend className="card-header fs-6 mb-0 w-100">
                <i className="bi bi-grid-1x2 me-1" aria-hidden="true" />
                Modelo de quadro
              </legend>
              <div className="card-body">
                <div className="form-check mb-2">
                  <input
                    className="form-check-input"
                    type="radio"
                    name="modelo"
                    id="tpl0"
                    checked={modelo === 0}
                    onChange={() => escolherModelo(0)}
                  />
                  <label className="form-check-label" htmlFor="tpl0">
                    Em branco (A fazer / Em andamento / Concluído)
                  </label>
                </div>
                {modelos.map((t) => (
                  <div className="form-check mb-2" key={t.id}>
                    <input
                      className="form-check-input"
                      type="radio"
                      name="modelo"
                      id={`tpl${t.id}`}
                      checked={modelo === t.id}
                      onChange={() => escolherModelo(t.id)}
                    />
                    <label className="form-check-label" htmlFor={`tpl${t.id}`}>
                      <i className={`bi ${t.icone || 'bi-kanban'} me-1`} aria-hidden="true" />
                      {t.nome}
                      {t.descricao && <div className="form-text mt-0">{t.descricao}</div>}
                    </label>
                  </div>
                ))}
                <div className="form-text">
                  O modelo define as colunas iniciais, etiquetas, pontos e sprint. Você pode ajustar as
                  colunas depois no próprio quadro.
                </div>
              </div>
            </fieldset>
          ) : (
            <div className="card mb-3">
              <div className="card-header">
                <i className="bi bi-layout-three-columns me-1" aria-hidden="true" />
                Colunas
              </div>
              <div className="card-body small">
                {(colunas ?? []).map((c) => (
                  <div className="d-flex align-items-center gap-2 mb-1" key={c.id}>
                    <span
                      className="d-inline-block rounded"
                      style={{ width: '12px', height: '12px', background: c.cor || '#adb5bd' }}
                      aria-hidden="true"
                    />
                    {c.nome}
                    {c.wip > 0 && <span className="badge text-bg-light border">WIP {c.wip}</span>}
                    {c.concluida && <span className="badge text-bg-success">concluída</span>}
                  </div>
                ))}
                <div className="text-muted mt-2">
                  Adicione, renomeie, reordene ou exclua colunas diretamente no quadro (menu de cada coluna).
                </div>
              </div>
            </div>
          )}
          <button className="btn btn-primary w-100" disabled={ocupado}>
            <i className="bi bi-check-lg me-1" aria-hidden="true" />
            {q ? 'Salvar configurações' : 'Criar quadro'}
          </button>
        </div>
      </form>
    </>
  );
}
