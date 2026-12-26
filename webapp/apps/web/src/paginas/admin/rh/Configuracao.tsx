/**
 * Administração › RH — o painel de configuração do módulo (admin_panel.php,
 * RHA31–RHA38, RHA67–RHA70): Departamentos, Cargos e Acessos dos
 * funcionários (com "Reenviar a senha padrão"). A aba Vacinas (parte b) fica
 * em CatalogoVacinas.tsx; Aniversários é da parte (c) e entra com o porte
 * dela (a moldura só mostra a aba que tem tela).
 *
 * Divergências (docs/porte-rh.md §5):
 *  - XR1: o departamento inativo já gravado no cargo aparece com "(inativo)"
 *    e continua aceito; um inativo novo não aparece para escolher.
 *  - XR15: o cargo exige o título ("Título é obrigatório.").
 *  - XR25/XR33: a coluna "Login (CPF)" da aba de acessos mostra o login da
 *    conta; o login igual ao CPF do funcionário vem mascarado do servidor
 *    como o CPF da lista (o PHP repetia o CPF inteiro; sem conta, "—").
 *  - XR35: a prévia do reenvio não traz login; "a sua conta está na lista"
 *    vem do servidor (propriaConta).
 *  - A senha inicial não aparece em confirmação nem em aviso (XR6): a regra
 *    "data de nascimento (ddmmaaaa)" é a que se mostra.
 *  - A recusa do servidor (nome repetido, 409 com funcionários) fica no
 *    formulário com o que foi digitado, ou num aviso na lista.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { Carregando, FalhaAoCarregar, PaginaDeErro, SEM_PERMISSAO } from '../../../componentes/Estados';
import { useTituloDaTela } from '../../../titulo';
import { useAindaNaTela } from '../../../naTela';
import {
  avisarRh,
  CarregandoNoCartao,
  dataHoraBr,
  ErrosDoFormulario,
  FalhaNoCartao,
  rotuloDaOpcao,
  textoDoErro,
} from '../../rh/comum';
import { MolduraDoPainel, PrimeiraAbaDoPainel, useContextoPainel } from '../paineis';

const CHAVE_CONFIG = ['rh', 'configuracao'] as const;
const usePainelRh = () => useContextoPainel<'rh'>();

export function PainelRh() {
  return <MolduraDoPainel slug="rh" classe="rh-modulo" />;
}

export function PrimeiraAbaRh() {
  return <PrimeiraAbaDoPainel slug="rh" />;
}

export function AbaDesconhecidaRh() {
  return <PaginaDeErro status={404} mensagem="Aba de configuração desconhecida." />;
}

function SemPermissao() {
  return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
}

function Cabecalho({ icone, titulo, children }: { icone: string; titulo: string; children?: ReactNode }) {
  return (
    <div className="page-header">
      <h1 className="h5">
        <i className={`bi ${icone} me-2`} aria-hidden="true" />
        {titulo}
      </h1>
      {children}
    </div>
  );
}

function SeloAtivo({ ativo }: { ativo: boolean }) {
  return (
    <span className={`badge ${ativo ? 'bg-success' : 'bg-secondary'}`}>{ativo ? 'Ativo' : 'Inativo'}</span>
  );
}

// ---------------------------------------------------------------------------
// Departamentos (views/departments)

const ListaDepartamentos = z.object({
  itens: z.array(RH.ItemDepartamento),
  podeCriar: z.boolean(),
  podeEditar: z.boolean(),
  podeExcluir: z.boolean(),
});
const Departamento = z.object({
  id: z.number().int(),
  nome: z.string(),
  descricao: z.string().nullable(),
  ativo: z.boolean(),
});

/** A exclusão da lista: confirma, avisa e atualiza (a recusa 409 vira aviso). */
function useExcluir(chave: readonly unknown[]) {
  const cliente = useQueryClient();
  const [ocupado, setOcupado] = useState(false);
  return {
    ocupado,
    excluir: async (caminho: string, pergunta: string) => {
      if (ocupado || !window.confirm(pergunta)) return;
      setOcupado(true);
      try {
        const r = await api.excluir(caminho, RH.MensagemResposta);
        avisarRh('sucesso', r.mensagem);
      } catch (falha) {
        avisarRh('erro', textoDoErro(falha));
      } finally {
        setOcupado(false);
        await cliente.invalidateQueries({ queryKey: chave });
      }
    },
  };
}

export function AbaDepartamentos() {
  const { pode } = usePainelRh();
  useTituloDaTela('Departamentos');
  const chave = [...CHAVE_CONFIG, 'departamentos'];
  const lista = useQuery({
    queryKey: chave,
    queryFn: () => api.get('/rh/config/departamentos', ListaDepartamentos),
    enabled: pode('departments.view'),
  });
  const { ocupado, excluir } = useExcluir(chave);
  if (!pode('departments.view')) return <SemPermissao />;
  const d = lista.data;
  return (
    <>
      <Cabecalho icone="bi-building" titulo="Departamentos">
        {(d?.podeCriar ?? pode('departments.create')) && (
          <Link to="/admin/rh/departamentos/novo" className="btn btn-primary btn-sm">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo Departamento
          </Link>
        )}
      </Cabecalho>
      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending ? (
            <CarregandoNoCartao />
          ) : lista.isError ? (
            <FalhaNoCartao mensagem={textoDoErro(lista.error)} tentar={() => void lista.refetch()} />
          ) : (
            <div className="table-responsive">
              <table className="table table-hover mb-0">
                <caption className="visually-hidden">Departamentos</caption>
                <thead className="table-light">
                  <tr>
                    <th scope="col">Nome</th>
                    <th scope="col">Descrição</th>
                    <th scope="col">Funcionários</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d!.itens.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center text-muted py-4">
                        Nenhum departamento cadastrado.
                      </td>
                    </tr>
                  ) : (
                    d!.itens.map((x) => (
                      <tr key={x.id}>
                        <td className="fw-semibold text-break">{x.nome}</td>
                        <td className="small text-muted text-break">{x.descricao || '-'}</td>
                        <td>
                          <span className="badge bg-primary">{x.funcionarios}</span>
                        </td>
                        <td>
                          <SeloAtivo ativo={x.ativo} />
                        </td>
                        <td className="text-end text-nowrap">
                          {d!.podeEditar && (
                            <Link
                              to={`/admin/rh/departamentos/${x.id}/editar`}
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar ${x.nome}`}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </Link>
                          )}{' '}
                          {d!.podeExcluir && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir ${x.nome}`}
                              disabled={ocupado}
                              onClick={() =>
                                void excluir(`/rh/config/departamentos/${x.id}`, 'Excluir departamento?')
                              }
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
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

function CartaoDoFormulario({ children }: { children: ReactNode }) {
  return (
    <div className="row justify-content-center">
      <div className="col-md-6">
        <div className="card border-0 shadow-sm">
          <div className="card-body">{children}</div>
        </div>
      </div>
    </div>
  );
}

function idDaRota(valor: string | undefined): number | null {
  if (valor === undefined) return null;
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : -1;
}

export function FormularioDepartamento() {
  const { pode } = usePainelRh();
  const id = idDaRota(useParams().id);
  const edicao = id !== null;
  const permitido = edicao ? pode('departments.edit') : pode('departments.create');
  useTituloDaTela(edicao ? 'Editar Departamento' : 'Novo Departamento');
  const atual = useQuery({
    queryKey: [...CHAVE_CONFIG, 'departamento', id],
    queryFn: () => api.get(`/rh/config/departamentos/${id}`, Departamento),
    enabled: permitido && edicao && (id ?? 0) > 0,
  });
  if (!permitido) return <SemPermissao />;
  if (id === -1)
    return (
      <FalhaAoCarregar
        erro={new ErroDaApi(404, 'nao_encontrado', RH.MENSAGENS_RH.departamentoNaoEncontrado)}
      />
    );
  if (edicao && atual.isError) return <FalhaAoCarregar erro={atual.error} />;
  if (edicao && !atual.data) return <Carregando />;
  return <CamposDoDepartamento key={id ?? 'novo'} id={id} inicial={atual.data ?? null} />;
}

function CamposDoDepartamento({
  id,
  inicial,
}: {
  id: number | null;
  inicial: z.infer<typeof Departamento> | null;
}) {
  const edicao = id !== null;
  const navegar = useNavigate();
  const aindaAqui = useAindaNaTela();
  const cliente = useQueryClient();
  const [nome, setNome] = useState(inicial?.nome ?? '');
  const [descricao, setDescricao] = useState(inicial?.descricao ?? '');
  const [ativo, setAtivo] = useState(inicial?.ativo ?? true);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function gravar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    const naTela = aindaAqui();
    const corpo = { name: nome, description: descricao, active: ativo ? '1' : '' };
    try {
      const r = edicao
        ? await api.put(`/rh/config/departamentos/${id}`, RH.MensagemResposta, corpo)
        : await api.post('/rh/config/departamentos', RH.MensagemResposta, corpo);
      await cliente.invalidateQueries({ queryKey: ['rh'] });
      // web1-01: quem saiu da tela enquanto gravava fica onde está e vê o aviso lá.
      if (naTela()) {
        avisarRh('sucesso', r.mensagem, '/admin/rh/departamentos');
        void navegar('/admin/rh/departamentos');
      } else avisarRh('sucesso', r.mensagem);
    } catch (falha) {
      if (naTela()) setErro(textoDoErro(falha));
      else avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <Cabecalho icone="bi-building" titulo={edicao ? 'Editar Departamento' : 'Novo Departamento'}>
        <Link to="/admin/rh/departamentos" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      <CartaoDoFormulario>
        <form
          onSubmit={(e) => void gravar(e)}
          aria-label={edicao ? 'Editar Departamento' : 'Novo Departamento'}
        >
          <ErrosDoFormulario erro={erro} />
          <div className="mb-3">
            <label className="form-label required" htmlFor="rh-dep-nome">
              Nome
            </label>
            <input
              id="rh-dep-nome"
              type="text"
              className="form-control"
              required
              maxLength={100}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="rh-dep-descricao">
              Descrição
            </label>
            <textarea
              id="rh-dep-descricao"
              className="form-control"
              rows={3}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
            />
          </div>
          <div className="mb-3 form-check">
            <input
              id="rh-dep-ativo"
              type="checkbox"
              className="form-check-input"
              checked={ativo}
              onChange={(e) => setAtivo(e.target.checked)}
            />
            <label className="form-check-label" htmlFor="rh-dep-ativo">
              Ativo
            </label>
          </div>
          <div className="text-end">
            <button type="submit" className="btn btn-primary" disabled={ocupado}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" /> {edicao ? 'Atualizar' : 'Cadastrar'}
            </button>
          </div>
        </form>
      </CartaoDoFormulario>
    </>
  );
}

// ---------------------------------------------------------------------------
// Cargos (views/positions)

const ListaCargos = RH.ListaCargosResposta.extend({
  podeCriar: z.boolean(),
  podeEditar: z.boolean(),
  podeExcluir: z.boolean(),
});
const Cargo = z.object({
  id: z.number().int(),
  titulo: z.string(),
  departamentoId: z.number().int().nullable(),
  descricao: z.string().nullable(),
  ativo: z.boolean(),
  departamentos: z.array(RH.OpcaoRh),
});

export function AbaCargos() {
  const { pode } = usePainelRh();
  useTituloDaTela('Cargos');
  const chave = [...CHAVE_CONFIG, 'cargos'];
  const lista = useQuery({
    queryKey: chave,
    queryFn: () => api.get('/rh/config/cargos', ListaCargos),
    enabled: pode('positions.view'),
  });
  const { ocupado, excluir } = useExcluir(chave);
  if (!pode('positions.view')) return <SemPermissao />;
  const d = lista.data;
  return (
    <>
      <Cabecalho icone="bi-person-workspace" titulo="Cargos">
        {(d?.podeCriar ?? pode('positions.create')) && (
          <Link to="/admin/rh/cargos/novo" className="btn btn-primary btn-sm">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo Cargo
          </Link>
        )}
      </Cabecalho>
      <div className="card border-0 shadow-sm">
        <div className="card-body p-0">
          {lista.isPending ? (
            <CarregandoNoCartao />
          ) : lista.isError ? (
            <FalhaNoCartao mensagem={textoDoErro(lista.error)} tentar={() => void lista.refetch()} />
          ) : (
            <div className="table-responsive">
              <table className="table table-hover mb-0">
                <caption className="visually-hidden">Cargos</caption>
                <thead className="table-light">
                  <tr>
                    <th scope="col">Título</th>
                    <th scope="col">Departamento</th>
                    <th scope="col">Funcionários</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-end">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d!.itens.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center text-muted py-4">
                        Nenhum cargo cadastrado.
                      </td>
                    </tr>
                  ) : (
                    d!.itens.map((x) => (
                      <tr key={x.id}>
                        <td className="fw-semibold text-break">{x.titulo}</td>
                        <td>
                          {x.departamento
                            ? rotuloDaOpcao({ rotulo: x.departamento, inativo: x.departamentoInativo })
                            : '-'}
                        </td>
                        <td>
                          <span className="badge bg-primary">{x.funcionarios}</span>
                        </td>
                        <td>
                          <SeloAtivo ativo={x.ativo} />
                        </td>
                        <td className="text-end text-nowrap">
                          {d!.podeEditar && (
                            <Link
                              to={`/admin/rh/cargos/${x.id}/editar`}
                              className="btn btn-outline-warning btn-action"
                              title="Editar"
                              aria-label={`Editar ${x.titulo}`}
                            >
                              <i className="bi bi-pencil" aria-hidden="true" />
                            </Link>
                          )}{' '}
                          {d!.podeExcluir && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-action"
                              title="Excluir"
                              aria-label={`Excluir ${x.titulo}`}
                              disabled={ocupado}
                              onClick={() => void excluir(`/rh/config/cargos/${x.id}`, 'Excluir cargo?')}
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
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

export function FormularioCargo() {
  const { pode } = usePainelRh();
  const id = idDaRota(useParams().id);
  const edicao = id !== null;
  const permitido = edicao ? pode('positions.edit') : pode('positions.create');
  useTituloDaTela(edicao ? 'Editar Cargo' : 'Novo Cargo');
  const atual = useQuery({
    queryKey: [...CHAVE_CONFIG, 'cargo', id],
    queryFn: () => api.get(`/rh/config/cargos/${id}`, Cargo),
    enabled: permitido && edicao && (id ?? 0) > 0,
  });
  // No cadastro, os departamentos ativos vêm da lista.
  const lista = useQuery({
    queryKey: [...CHAVE_CONFIG, 'cargos'],
    queryFn: () => api.get('/rh/config/cargos', ListaCargos),
    enabled: permitido && !edicao,
  });
  if (!permitido) return <SemPermissao />;
  if (id === -1)
    return (
      <FalhaAoCarregar erro={new ErroDaApi(404, 'nao_encontrado', RH.MENSAGENS_RH.cargoNaoEncontrado)} />
    );
  const consulta = edicao ? atual : lista;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  if (!consulta.data) return <Carregando />;
  return (
    <CamposDoCargo
      key={id ?? 'novo'}
      id={id}
      inicial={atual.data ?? null}
      departamentos={atual.data?.departamentos ?? lista.data?.departamentos ?? []}
    />
  );
}

function CamposDoCargo({
  id,
  inicial,
  departamentos,
}: {
  id: number | null;
  inicial: z.infer<typeof Cargo> | null;
  departamentos: RH.OpcaoRh[];
}) {
  const edicao = id !== null;
  const navegar = useNavigate();
  const aindaAqui = useAindaNaTela();
  const cliente = useQueryClient();
  const [titulo, setTitulo] = useState(inicial?.titulo ?? '');
  const [departamento, setDepartamento] = useState(
    inicial?.departamentoId ? String(inicial.departamentoId) : '',
  );
  const [descricao, setDescricao] = useState(inicial?.descricao ?? '');
  const [ativo, setAtivo] = useState(inicial?.ativo ?? true);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function gravar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    const naTela = aindaAqui();
    const corpo = {
      title: titulo,
      department_id: departamento,
      description: descricao,
      active: ativo ? '1' : '',
    };
    try {
      const r = edicao
        ? await api.put(`/rh/config/cargos/${id}`, RH.MensagemResposta, corpo)
        : await api.post('/rh/config/cargos', RH.MensagemResposta, corpo);
      await cliente.invalidateQueries({ queryKey: ['rh'] });
      // web1-01: quem saiu da tela enquanto gravava fica onde está e vê o aviso lá.
      if (naTela()) {
        avisarRh('sucesso', r.mensagem, '/admin/rh/cargos');
        void navegar('/admin/rh/cargos');
      } else avisarRh('sucesso', r.mensagem);
    } catch (falha) {
      if (naTela()) setErro(textoDoErro(falha));
      else avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <Cabecalho icone="bi-person-workspace" titulo={edicao ? 'Editar Cargo' : 'Novo Cargo'}>
        <Link to="/admin/rh/cargos" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </Cabecalho>
      <CartaoDoFormulario>
        <form onSubmit={(e) => void gravar(e)} aria-label={edicao ? 'Editar Cargo' : 'Novo Cargo'}>
          <ErrosDoFormulario erro={erro} />
          <div className="mb-3">
            <label className="form-label required" htmlFor="rh-cargo-titulo">
              Título do Cargo
            </label>
            <input
              id="rh-cargo-titulo"
              type="text"
              className="form-control"
              required
              maxLength={100}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
            />
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="rh-cargo-departamento">
              Departamento
            </label>
            <select
              id="rh-cargo-departamento"
              className="form-select"
              value={departamento}
              onChange={(e) => setDepartamento(e.target.value)}
            >
              <option value="">Nenhum</option>
              {departamentos.map((o) => (
                <option key={o.id} value={String(o.id)}>
                  {rotuloDaOpcao(o)}
                </option>
              ))}
            </select>
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="rh-cargo-descricao">
              Descrição
            </label>
            <textarea
              id="rh-cargo-descricao"
              className="form-control"
              rows={3}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
            />
          </div>
          <div className="mb-3 form-check">
            <input
              id="rh-cargo-ativo"
              type="checkbox"
              className="form-check-input"
              checked={ativo}
              onChange={(e) => setAtivo(e.target.checked)}
            />
            <label className="form-check-label" htmlFor="rh-cargo-ativo">
              Ativo
            </label>
          </div>
          <div className="text-end">
            <button type="submit" className="btn btn-primary" disabled={ocupado}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" /> {edicao ? 'Atualizar' : 'Cadastrar'}
            </button>
          </div>
        </form>
      </CartaoDoFormulario>
    </>
  );
}

// ---------------------------------------------------------------------------
// Acessos dos funcionários (views/admin/access.php)

const RespostaCriarTodos = RH.MensagemResposta.extend({ resultado: RH.ResultadoCriarTodos });

function Cartao({
  valor,
  rotulo,
  cor,
  marca,
}: {
  valor: number;
  rotulo: string;
  cor: string;
  marca?: string;
}) {
  return (
    <div className="col-6 col-md-3">
      <div className="card stat-card shadow-sm">
        <div className="card-body text-center">
          <div className={`stat-value ${cor}`} data-reenvio={marca}>
            {valor}
          </div>
          <div className="stat-label">{rotulo}</div>
        </div>
      </div>
    </div>
  );
}

export function AbaAcessos() {
  const { pode } = usePainelRh();
  useTituloDaTela('Acessos dos funcionários');
  const cliente = useQueryClient();
  const chave = [...CHAVE_CONFIG, 'acessos'];
  const visao = useQuery({
    queryKey: chave,
    queryFn: () => api.get('/rh/config/acessos', RH.VisaoGeralAcessos),
    enabled: pode('employee_access.view'),
  });
  const [ocupado, setOcupado] = useState(false);
  // web2-03 (revisão 2): "criar para todos" mostra que está trabalhando.
  const [criando, setCriando] = useState(false);
  if (!pode('employee_access.view')) return <SemPermissao />;

  async function agir(fazer: () => Promise<{ mensagem: string; tipo?: string }>) {
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await fazer();
      avisarRh(r.tipo === 'aviso' || r.tipo === 'erro' || r.tipo === 'info' ? r.tipo : 'sucesso', r.mensagem);
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await cliente.invalidateQueries({ queryKey: chave });
      await cliente.invalidateQueries({ queryKey: ['rh', 'funcionarios'] });
    }
  }

  const d = visao.data;
  const gerencia = d?.podeGerenciar ?? pode('employee_access.manage');
  return (
    <>
      <Cabecalho icone="bi-person-lock" titulo="Acessos dos funcionários">
        {gerencia && (
          <div className="d-flex flex-wrap gap-2">
            {d && d.semAcesso > 0 && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={ocupado}
                aria-busy={criando}
                onClick={() => {
                  if (
                    !window.confirm(
                      `Criar o acesso padrão (login = CPF, senha = data de nascimento ou, sem ela, o CPF) para ${d.semAcesso} funcionário(s) sem login?`,
                    )
                  )
                    return;
                  setCriando(true);
                  void agir(() => api.post('/rh/config/acessos/criar-todos', RespostaCriarTodos)).finally(
                    () => setCriando(false),
                  );
                }}
              >
                {criando ? (
                  <>
                    <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                    Criando {d.semAcesso} acesso(s)…
                  </>
                ) : (
                  <>
                    <i className="bi bi-people-fill me-1" aria-hidden="true" /> Criar acessos padrão para
                    todos sem login ({d.semAcesso})
                  </>
                )}
              </button>
            )}
            <Link
              to="/admin/rh/acessos/reenvio"
              className="btn btn-outline-warning btn-sm"
              title="Mostra quantas contas serão redefinidas antes de confirmar"
            >
              <i className="bi bi-key-fill me-1" aria-hidden="true" /> Reenviar a senha padrão (CPF +
              nascimento)
            </Link>
          </div>
        )}
      </Cabecalho>
      {criando && (
        <div className="alert alert-warning small py-2" role="status" data-rh="progresso-criar-todos">
          <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
          Criando os acessos: cada conta leva um instante (a senha é cifrada uma a uma). Pode levar alguns
          minutos; não feche esta página.
        </div>
      )}
      <div className="alert alert-info small py-2">
        <i className="bi bi-info-circle me-1" aria-hidden="true" />
        Login padrão do funcionário: <strong>CPF</strong> (com ou sem pontuação) · senha inicial:{' '}
        <strong>data de nascimento</strong> no formato <code>ddmmaaaa</code> (sem data de nascimento válida no
        cadastro, o CPF só com números), com troca obrigatória no primeiro acesso. O acesso recebe o preset de
        permissões &quot;Funcionário&quot; (portal, solicitações, comunicados, pesquisas e brindes).
      </div>
      {visao.isPending ? (
        <CarregandoNoCartao />
      ) : visao.isError ? (
        <FalhaNoCartao mensagem={textoDoErro(visao.error)} tentar={() => void visao.refetch()} />
      ) : (
        <>
          <div className="row g-3 mb-3">
            <Cartao valor={d!.comAcesso} rotulo="Com acesso" cor="text-success" />
            <Cartao valor={d!.semAcesso} rotulo="Sem acesso" cor="text-warning" />
          </div>
          <div className="card border-0 shadow-sm">
            <div className="card-body p-0">
              <div className="table-responsive">
                <table className="table table-hover table-sm mb-0">
                  <caption className="visually-hidden">Acessos dos funcionários</caption>
                  <thead className="table-light">
                    <tr>
                      <th scope="col">Funcionário</th>
                      <th scope="col">Departamento</th>
                      <th scope="col">Login (CPF)</th>
                      <th scope="col">Situação</th>
                      <th scope="col">Último acesso</th>
                      <th scope="col" className="text-end">
                        Ações
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d!.linhas.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="text-center text-muted py-4">
                          Nenhum funcionário ativo.
                        </td>
                      </tr>
                    ) : (
                      d!.linhas.map((r) => (
                        <tr key={r.funcionarioId}>
                          <td className="text-break">
                            <Link
                              to={`/rh/funcionarios/${r.funcionarioId}`}
                              className="fw-semibold text-decoration-none"
                            >
                              {r.nome}
                            </Link>
                            {r.email && <div className="text-muted small">{r.email}</div>}
                          </td>
                          <td>{r.departamento ?? '-'}</td>
                          <td>{r.login ? <code>{r.login}</code> : '—'}</td>
                          <td>
                            {r.login === null ? (
                              <span className="badge bg-warning text-dark">Sem acesso</span>
                            ) : !r.contaAtiva ? (
                              <span className="badge bg-secondary">Usuário inativo</span>
                            ) : r.trocaObrigatoria ? (
                              <span className="badge bg-info text-dark">Senha padrão (troca pendente)</span>
                            ) : (
                              <span className="badge bg-success">Ativo</span>
                            )}
                          </td>
                          <td className="small text-muted text-nowrap">
                            {r.ultimoAcesso ? dataHoraBr(r.ultimoAcesso) : '—'}
                          </td>
                          <td className="text-end text-nowrap">
                            {d!.podeGerenciar &&
                              (r.login === null ? (
                                <button
                                  type="button"
                                  className="btn btn-outline-primary btn-sm"
                                  title="Criar acesso padrão"
                                  disabled={ocupado}
                                  onClick={() =>
                                    void agir(() =>
                                      api.post(`/rh/config/acessos/${r.funcionarioId}`, RH.MensagemResposta),
                                    )
                                  }
                                >
                                  <i className="bi bi-person-plus me-1" aria-hidden="true" />
                                  Criar acesso
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-outline-warning btn-sm"
                                  title="Redefinir senha padrão"
                                  disabled={ocupado}
                                  onClick={() => {
                                    if (
                                      !window.confirm(
                                        `Redefinir a senha de ${r.nome} para a data de nascimento?`,
                                      )
                                    )
                                      return;
                                    void agir(() =>
                                      api.post(
                                        `/rh/config/acessos/${r.funcionarioId}/redefinir`,
                                        RH.MensagemResposta,
                                      ),
                                    );
                                  }}
                                >
                                  <i className="bi bi-key me-1" aria-hidden="true" />
                                  Redefinir senha
                                </button>
                              ))}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Reenviar a senha padrão (views/admin/access_reenvio.php)

function Nomes({ pessoas }: { pessoas: { nome: string }[] }) {
  return (
    <details className="small mt-1">
      <summary>ver nomes ({pessoas.length})</summary>
      <ul className="mb-0">
        {pessoas.map((p, i) => (
          <li key={i}>{p.nome}</li>
        ))}
      </ul>
    </details>
  );
}

export function AbaReenvio() {
  const { pode } = usePainelRh();
  useTituloDaTela('Reenviar a senha padrão');
  const [params] = useSearchParams();
  const todos = params.get('escopo') === 'todos';
  const navegar = useNavigate();
  const aindaAqui = useAindaNaTela();
  const cliente = useQueryClient();
  const previa = useQuery({
    queryKey: [...CHAVE_CONFIG, 'reenvio', todos],
    queryFn: () => api.get(`/rh/config/acessos/reenvio${todos ? '?escopo=todos' : ''}`, RH.PreviaReenvio),
    enabled: pode('employee_access.view'),
    refetchOnWindowFocus: false,
  });
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // web2-01 (revisão 2): a confirmação vale para um escopo e uma contagem; se
  // um dos dois muda (outra aba, prévia refeita), o campo volta vazio.
  const [confirmacaoPara, setConfirmacaoPara] = useState('');
  if (!pode('employee_access.view')) return <SemPermissao />;

  const p = previa.data;
  const nRedefinir = p?.seraoRedefinidas.length ?? 0;
  const alvoDaConfirmacao = `${todos ? 'todos' : 'padrao'}:${p ? nRedefinir : '-'}`;
  if (confirmacaoPara !== alvoDaConfirmacao) {
    setConfirmacaoPara(alvoDaConfirmacao);
    setConfirmacao('');
  }
  const nFora = p ? p.fora.reduce((t, f) => t + f.pessoas.length, 0) : 0;
  // O servidor diz qual linha é a conta de quem está na tela (sem mandar o login de ninguém).
  const minhaConta = p?.seraoRedefinidas.some((c) => c.propriaConta) ?? false;

  async function reenviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setErro(null);
    const naTela = aindaAqui();
    try {
      const r = await api.post('/rh/config/acessos/reenvio', RH.ReenvioResposta, {
        escopo: todos ? 'todos' : 'padrao',
        confirmacao,
        esperado: String(nRedefinir),
      });
      await cliente.invalidateQueries({ queryKey: CHAVE_CONFIG });
      // A própria conta foi redefinida: o /me pede a senha nova na hora.
      if (r.propriaConta) await cliente.invalidateQueries({ queryKey: ['me'] });
      // web1-01: quem saiu da tela enquanto o reenvio corria fica onde está e vê o aviso lá.
      if (naTela()) {
        avisarRh('sucesso', r.mensagem, '/admin/rh/acessos');
        void navegar('/admin/rh/acessos');
      } else avisarRh('sucesso', r.mensagem);
    } catch (falha) {
      if (!naTela()) {
        avisarRh('erro', textoDoErro(falha));
        return;
      }
      setErro(textoDoErro(falha));
      await previa.refetch();
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <Cabecalho icone="bi-key-fill" titulo="Reenviar a senha padrão (CPF + nascimento)">
        <Link to="/admin/rh/acessos" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" />
          Voltar
        </Link>
      </Cabecalho>
      <div className="alert alert-warning small py-2">
        <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
        Cada conta redefinida passa a entrar com o <strong>CPF</strong> e a senha{' '}
        <strong>data de nascimento</strong> (<code>ddmmaaaa</code>; sem data de nascimento válida, o CPF só
        com números), com troca obrigatória no primeiro acesso, e as sessões abertas dela são encerradas.{' '}
        <strong>Até a pessoa entrar e trocar, a senha dela é a data de nascimento (ou o CPF)</strong>: combine
        com o RH como avisar as pessoas antes de confirmar. Depois de 3 senhas erradas, a conta com troca
        pendente fica bloqueada por alguns minutos.
      </div>
      <ul className="nav nav-pills small mb-3">
        <li className="nav-item">
          <Link
            className={`nav-link${todos ? '' : ' active'}${ocupado ? ' disabled' : ''}`}
            to="/admin/rh/acessos/reenvio"
            aria-current={todos ? undefined : 'page'}
            aria-disabled={ocupado || undefined}
            tabIndex={ocupado ? -1 : undefined}
            onClick={(e) => ocupado && e.preventDefault()}
          >
            Senha no formato antigo ou sem senha (recomendado)
          </Link>
        </li>
        <li className="nav-item">
          <Link
            className={`nav-link${todos ? ' active' : ''}${ocupado ? ' disabled' : ''}`}
            to="/admin/rh/acessos/reenvio?escopo=todos"
            aria-current={todos ? 'page' : undefined}
            aria-disabled={ocupado || undefined}
            tabIndex={ocupado ? -1 : undefined}
            onClick={(e) => ocupado && e.preventDefault()}
          >
            Todas as contas de funcionários ativos
          </Link>
        </li>
      </ul>
      {todos && (
        <div className="alert alert-danger small py-2">
          <i className="bi bi-exclamation-octagon me-1" aria-hidden="true" />
          Neste escopo, quem já trocou a senha também volta para a data de nascimento. Use só para um reenvio
          geral combinado com o RH.
        </div>
      )}
      {previa.isPending ? (
        <CarregandoNoCartao />
      ) : previa.isError ? (
        <FalhaNoCartao mensagem={textoDoErro(previa.error)} tentar={() => void previa.refetch()} />
      ) : (
        <>
          <div className="row g-3 mb-3">
            <Cartao valor={nRedefinir} rotulo="Serão redefinidas" cor="text-warning" marca="redefinir" />
            <Cartao valor={nFora} rotulo="Ficam de fora" cor="text-secondary" marca="fora" />
          </div>
          <div className="card border-0 shadow-sm mb-3">
            <div className="card-body p-0">
              <table className="table table-sm mb-0">
                <caption className="visually-hidden">Contas que ficam de fora, por motivo</caption>
                <thead className="table-light">
                  <tr>
                    <th scope="col">Ficam de fora, por motivo</th>
                    <th scope="col" className="text-end">
                      Contas
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {p!.fora.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="text-muted">
                        Nenhuma conta fica de fora.
                      </td>
                    </tr>
                  ) : (
                    p!.fora.map((f) => (
                      <tr key={f.motivo} data-motivo={f.motivo}>
                        <td>
                          {f.texto}
                          {p!.podeGerenciar && f.motivo !== 'ja_custo_12' && <Nomes pessoas={f.pessoas} />}
                        </td>
                        <td className="text-end">{f.pessoas.length}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
          {p!.semVinculoFormatoAntigo > 0 && (
            <p className="small text-muted">
              <i className="bi bi-info-circle me-1" aria-hidden="true" />
              Fora do alcance desta ação: {p!.semVinculoFormatoAntigo} conta(s) sem funcionário vinculado
              ainda com a senha no formato antigo (administradores e outras contas da Administração &gt;
              Usuários): cada uma troca a própria senha.
            </p>
          )}
          {p!.podeGerenciar && (
            <>
              {nRedefinir > 0 && (
                <div className="card border-0 shadow-sm mb-3">
                  <div className="card-body small">
                    <strong>Quem será redefinido</strong> (para avisar):{' '}
                    <Nomes pessoas={p!.seraoRedefinidas} />
                  </div>
                </div>
              )}
              {minhaConta && (
                <div className="alert alert-info small py-2" data-reenvio="propria-conta">
                  <i className="bi bi-person-exclamation me-1" aria-hidden="true" />A{' '}
                  <strong>sua conta</strong> está na lista. Depois de confirmar, você continua conectado e o
                  sistema pede na hora uma senha nova para você.
                </div>
              )}
              {nRedefinir === 0 ? (
                <div className="alert alert-info small py-2">Nenhuma conta para redefinir neste escopo.</div>
              ) : nRedefinir > p!.limiteTela ? (
                <div className="alert alert-danger small py-2">
                  São {nRedefinir} contas: mais do que a tela redefine de uma vez ({p!.limiteTela}). Peça ao
                  suporte o comando do servidor <code>rh-senhas-reenviar</code> (deploy/vps/README.md, §20,
                  &quot;RH no servidor&quot;).
                </div>
              ) : (
                <form
                  className="card border-warning shadow-sm"
                  onSubmit={(e) => void reenviar(e)}
                  aria-label="Confirmar o reenvio"
                  aria-busy={ocupado}
                >
                  <div className="card-body">
                    <ErrosDoFormulario erro={erro} />
                    <label className="form-label small" htmlFor="confirmacao-reenvio">
                      Para redefinir a senha de <strong>{nRedefinir}</strong> conta(s), digite{' '}
                      <strong>{RH.CONFIRMACAO_REENVIO}</strong>:
                    </label>
                    <div className="d-flex gap-2 flex-wrap">
                      <input
                        type="text"
                        id="confirmacao-reenvio"
                        className="form-control form-control-sm rh-confirmacao"
                        autoComplete="off"
                        required
                        readOnly={ocupado}
                        value={confirmacao}
                        onChange={(e) => setConfirmacao(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="btn btn-warning btn-sm"
                        disabled={ocupado}
                        aria-busy={ocupado}
                      >
                        {ocupado ? (
                          <>
                            <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                            Redefinindo {nRedefinir} conta(s)…
                          </>
                        ) : (
                          <>
                            <i className="bi bi-key-fill me-1" aria-hidden="true" />
                            Reenviar a senha padrão
                          </>
                        )}
                      </button>
                    </div>
                    {ocupado && (
                      <div className="small text-muted mt-2" role="status" data-reenvio="progresso">
                        Redefinindo as senhas: cada conta leva um instante (a senha é cifrada uma a uma). Pode
                        levar até 2 minutos; não feche esta página.
                      </div>
                    )}
                  </div>
                </form>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
