/**
 * Novo plano e editar plano — pages/plans.php:236-375 (PL21 a PL26). No
 * novo, "Começar a partir de um modelo" (os modelos de plano ativos; ?modelo
 * pré-seleciona); trocar o modelo põe o nome no título vazio e o tipo do
 * modelo no tipo, e `modeloAplicado` diz qual modelo o formulário já
 * refletiu (o tpl_applied do PHP). Plano arquivado não abre: volta à página
 * dele com o aviso amarelo; plano que não existe volta à lista.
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
  opcoesDoRegistro,
  SemPermissao,
  useAcaoComAviso,
  useAlgoPorSalvar,
  usePlanejamento,
  rotuloDoUsuario,
} from './comum';

export function FormularioPlano() {
  const { id } = useParams();
  const edicao = id !== undefined;
  const { pode } = usePlanejamento();
  useTituloDaTela(edicao ? 'Editar plano' : 'Novo plano');
  const plano = useQuery({
    queryKey: ['planejamento', 'plano-edicao', id],
    queryFn: () => api.get(`/planejamento/planos/${id}/edicao`, Planejamento.PlanoEmEdicao),
    enabled: edicao && pode('plans.edit'),
    retry: false,
  });
  const modelos = useQuery({
    queryKey: ['planejamento', 'modelos-de-plano'],
    queryFn: () => api.get('/planejamento/planos/modelos', Planejamento.ModelosPlanoResposta),
    enabled: !edicao && pode('plans.create'),
  });
  // XPL38: na edição, o responsável já gravado vem mesmo inativo (marcado).
  const usuarios = useQuery({
    queryKey: ['planejamento', 'usuarios', edicao ? id : ''],
    queryFn: () =>
      api.get(
        edicao ? `/planejamento/usuarios?plano=${encodeURIComponent(id ?? '')}` : '/planejamento/usuarios',
        Planejamento.UsuariosAtivosResposta,
      ),
    enabled: pode('plans.view'),
    staleTime: 60_000,
  });

  if (!pode(edicao ? 'plans.edit' : 'plans.create')) return <SemPermissao />;
  if (edicao && plano.error instanceof ErroDaApi) {
    if (plano.error.status === 404)
      return <VoltarComAviso tipo="erro" texto={M.planoNaoEncontrado} para="/planejamento/planos" />;
    if (plano.error.status === 409)
      return (
        <VoltarComAviso tipo="aviso" texto={M.planoArquivadoEditar} para={`/planejamento/planos/${id}`} />
      );
  }
  if (plano.isError) return <FalhaAoCarregar erro={plano.error} />;
  if ((edicao && plano.isPending) || (!edicao && modelos.isPending) || usuarios.isPending)
    return <Carregando />;
  if (modelos.isError) return <FalhaAoCarregar erro={modelos.error} />;
  if (usuarios.isError) return <FalhaAoCarregar erro={usuarios.error} />;
  return (
    <Formulario
      plano={edicao ? (plano.data ?? null) : null}
      modelos={modelos.data?.modelos ?? []}
      usuarios={usuarios.data.usuarios}
    />
  );
}

function Formulario({
  plano,
  modelos,
  usuarios,
}: {
  plano: Planejamento.PlanoEmEdicao | null;
  modelos: Planejamento.ModeloPlanoParaUso[];
  usuarios: Planejamento.UsuarioAtivo[];
}) {
  const { me } = usePlanejamento();
  const [params] = useSearchParams();
  const pedido = Number(params.get('modelo') ?? 0);
  const valido = modelos.find((m) => m.id === pedido) ?? null;
  const [titulo, setTitulo] = useState(plano?.titulo ?? '');
  const [tipo, setTipo] = useState<string>(plano?.tipo ?? valido?.tipoPlano ?? 'work_plan');
  const [status, setStatus] = useState<string>(plano?.status ?? 'draft');
  const [setor, setSetor] = useState(plano?.setor ?? '');
  const [responsavel, setResponsavel] = useState<string>(
    plano ? (plano.responsavelId ? String(plano.responsavelId) : '') : String(me.usuario.id),
  );
  const [inicio, setInicio] = useState(plano?.inicio ?? '');
  const [fim, setFim] = useState(plano?.fim ?? '');
  const [descricao, setDescricao] = useState(plano?.descricao ?? '');
  const [modelo, setModelo] = useState<number>(plano ? 0 : pedido);
  const [aplicado, setAplicado] = useState<number>(valido ? valido.id : 0);
  const algo = useAlgoPorSalvar();
  const { executar, ocupado } = useAcaoComAviso(algo);

  function escolherModelo(idModelo: number) {
    setModelo(idModelo);
    const t = modelos.find((m) => m.id === idModelo);
    setAplicado(t ? t.id : 0);
    if (!t) return;
    if (!titulo.trim()) setTitulo(t.nome);
    setTipo(t.tipoPlano);
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    const dados = {
      titulo,
      descricao,
      tipo,
      setor,
      responsavelId: responsavel ? Number(responsavel) : null,
      inicio,
      fim,
      ...(plano?.status === 'archived' ? {} : { status }),
    };
    if (plano) {
      void executar(
        () => api.put(`/planejamento/planos/${plano.id}`, Planejamento.AvisoResposta, dados),
        `/planejamento/planos/${plano.id}`,
      );
    } else {
      void executar(
        () =>
          api.post('/planejamento/planos', Planejamento.CriadoResposta, {
            ...dados,
            modeloId: modelo || null,
            modeloAplicado: aplicado,
          }),
        (r) => `/planejamento/planos/${(r as Planejamento.CriadoResposta).id}`,
      );
    }
  }

  return (
    <>
      <Cabecalho icone="bi-clipboard2-check" titulo={plano ? 'Editar plano' : 'Novo plano'}>
        <Link
          className="btn btn-outline-secondary btn-sm"
          to={plano ? `/planejamento/planos/${plano.id}` : '/planejamento/planos'}
        >
          Voltar
        </Link>
      </Cabecalho>
      <form className="row g-3" onSubmit={enviar} onInput={algo.mexeu}>
        <div className="col-12 col-xl-8">
          <div className="card">
            <div className="card-body row g-3">
              <div className="col-12">
                <label className="form-label" htmlFor="planoTitulo">
                  Título *
                </label>
                <input
                  id="planoTitulo"
                  className="form-control"
                  required
                  maxLength={L.tituloPlano}
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="planoTipo">
                  Tipo
                </label>
                <select
                  id="planoTipo"
                  className="form-select"
                  value={tipo}
                  onChange={(e) => setTipo(e.target.value)}
                >
                  {Planejamento.TipoPlano.options.map((k) => (
                    <option key={k} value={k}>
                      {Planejamento.ROTULOS_TIPO_PLANO[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="planoStatus">
                  Status
                </label>
                {plano?.status === 'archived' ? (
                  <input id="planoStatus" className="form-control" value="Arquivado" disabled />
                ) : (
                  <select
                    id="planoStatus"
                    className="form-select"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    {Planejamento.StatusPlanoEditavel.options.map((s) => (
                      <option key={s} value={s}>
                        {Planejamento.ROTULOS_STATUS_PLANO[s]}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="planoSetor">
                  Setor / área
                </label>
                <input
                  id="planoSetor"
                  className="form-control"
                  maxLength={L.setorPlano}
                  value={setor}
                  onChange={(e) => setSetor(e.target.value)}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="planoResponsavel">
                  Responsável geral
                </label>
                <select
                  id="planoResponsavel"
                  className="form-select"
                  value={responsavel}
                  onChange={(e) => setResponsavel(e.target.value)}
                >
                  <option value="">—</option>
                  {/* XPL38: só o inativo gravado no plano (não os dos itens; plano novo: só ativos) */}
                  {opcoesDoRegistro(usuarios, plano?.responsavelId).map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {rotuloDoUsuario(u)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="planoInicio">
                  Início
                </label>
                <input
                  id="planoInicio"
                  type="date"
                  className="form-control"
                  value={inicio}
                  onChange={(e) => setInicio(e.target.value)}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="planoFim">
                  Término previsto
                </label>
                <input
                  id="planoFim"
                  type="date"
                  className="form-control"
                  value={fim}
                  onChange={(e) => setFim(e.target.value)}
                />
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="planoDescricao">
                  Descrição / contexto
                </label>
                <textarea
                  id="planoDescricao"
                  className="form-control"
                  rows={4}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>
        <div className="col-12 col-xl-4">
          {!plano && (
            <fieldset className="card mb-3">
              <legend className="card-header fs-6 mb-0 w-100">
                <i className="bi bi-grid-1x2 me-1" aria-hidden="true" />
                Começar a partir de um modelo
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
                    Em branco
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
                      <i className={`bi ${t.icone || 'bi-file-earmark'} me-1`} aria-hidden="true" />
                      {t.nome}
                      {t.descricao && <div className="form-text mt-0">{t.descricao}</div>}
                    </label>
                  </div>
                ))}
              </div>
            </fieldset>
          )}
          <button className="btn btn-primary w-100" disabled={ocupado}>
            <i className="bi bi-check-lg me-1" aria-hidden="true" />
            {plano ? 'Salvar alterações' : 'Criar plano'}
          </button>
        </div>
      </form>
    </>
  );
}
