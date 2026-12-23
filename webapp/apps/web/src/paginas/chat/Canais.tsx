/**
 * As telas dos canais (channels/browse.php, channels/form.php e
 * channels/settings.php) e a conversa direta pelo endereço
 * (ChannelController::direct, que no app é um POST — XC22):
 *
 *  - Explorar canais (channels.view): os públicos, com categoria, membros e
 *    Abrir/Entrar;
 *  - Novo canal (channels.create) e Editar canal (channels.view + gestão);
 *  - Configurações do canal (channels.view + gestão) e Arquivar;
 *  - /chat/direta/:id: abre (ou cria) a conversa e leva a ela — sozinha só
 *    vindo de um link do app; de fora, depois da confirmação (seg1-05).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Chat } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar, VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar, PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { ehDiretaInterna, useChat } from './comum';
import { CHAVE_CANAIS } from './TelaDoChat';

const M = Chat.MENSAGENS_CHAT;

function mensagemDe(e: unknown, padrao: string): string {
  return e instanceof ErroDaApi ? e.message : padrao;
}

// ---------------------------------------------------------------------------
// Explorar canais (CH6)
// ---------------------------------------------------------------------------

export function ExplorarCanais() {
  const { pode } = useChat();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  // O <title> do PHP é "Canais" (ChannelController::browse); o título da página é "Explorar canais".
  useTituloDaTela('Canais');
  const consulta = useQuery({
    queryKey: ['chat', 'explorar'],
    queryFn: () => api.get('/chat/canais/explorar', Chat.ExplorarResposta),
    enabled: pode('channels.view'),
  });
  const [entrando, setEntrando] = useState<number | null>(null);
  if (!pode('channels.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;

  async function entrar(id: number) {
    setEntrando(id);
    try {
      const r = await api.post(`/chat/canais/${id}/entrar`, Chat.MensagemResposta);
      avisar('sucesso', r.mensagem, `/chat/canal/${id}`);
      await cliente.invalidateQueries({ queryKey: CHAVE_CANAIS });
      void navegar(`/chat/canal/${id}`);
    } catch (e) {
      avisar('erro', mensagemDe(e, M.canalNaoPublico));
      setEntrando(null);
      void consulta.refetch();
    }
  }

  return (
    <div className="chat-mod">
      <div className="page-header">
        <h1 className="h4">
          <i className="bi bi-hash me-2" aria-hidden="true" />
          Explorar canais
        </h1>
        <div className="d-flex gap-2">
          {pode('channels.create') && (
            <Link to="/chat/canais/novo" className="btn btn-primary btn-sm">
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Novo canal
            </Link>
          )}
          <Link to="/chat" className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar ao chat
          </Link>
        </div>
      </div>
      <p className="text-muted">
        Canais públicos da organização. Entre em um canal para acompanhar e participar da conversa.
      </p>
      {consulta.isPending ? (
        <Carregando />
      ) : consulta.isError ? (
        <FalhaAoCarregar erro={consulta.error} />
      ) : consulta.data.canais.length === 0 ? (
        <div className="card border-0 shadow-sm">
          <div className="card-body text-center py-5">
            <i className="bi bi-hash display-4 text-muted" aria-hidden="true" />
            <p className="mt-2 text-muted">Nenhum canal público disponível.</p>
            {pode('channels.create') && (
              <Link to="/chat/canais/novo" className="btn btn-primary btn-sm">
                <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Criar canal
              </Link>
            )}
          </div>
        </div>
      ) : (
        <ul className="row g-3 list-unstyled">
          {consulta.data.canais.map((c) => (
            <li key={c.id} className="col-md-6 col-lg-4">
              <div className="card border-0 shadow-sm h-100">
                <div className="card-body">
                  <h2 className="h5 mb-1 d-flex align-items-center gap-1 text-break">
                    <i className="bi bi-hash text-muted" aria-hidden="true" />
                    {c.nome}
                    {c.geral && <span className="badge text-bg-primary ms-1">geral</span>}
                  </h2>
                  {c.categoria && (
                    <div className="small text-muted mb-1">
                      <i className="bi bi-collection me-1" aria-hidden="true" />
                      {c.categoria}
                    </div>
                  )}
                  {c.descricao && (
                    <p className="text-muted small mb-2 text-break">
                      {Array.from(c.descricao).slice(0, 100).join('')}
                    </p>
                  )}
                  <div className="small text-muted mb-3">
                    <i className="bi bi-people me-1" aria-hidden="true" />
                    {c.membros} membro{c.membros === 1 ? '' : 's'}
                  </div>
                  {c.participa ? (
                    <Link to={`/chat/canal/${c.id}`} className="btn btn-outline-primary btn-sm w-100">
                      <i className="bi bi-chat me-1" aria-hidden="true" /> Abrir
                      <span className="visually-hidden"> #{c.nome}</span>
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm w-100"
                      disabled={entrando === c.id}
                      onClick={() => void entrar(c.id)}
                    >
                      <i className="bi bi-box-arrow-in-right me-1" aria-hidden="true" /> Entrar
                      <span className="visually-hidden"> em #{c.nome}</span>
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Novo e editar canal (CH7, CH8)
// ---------------------------------------------------------------------------

interface CanalDoForm {
  nome: string;
  descricao: string;
  topico: string;
  tipo: 'public' | 'private';
  categoriaId: number | null;
}

export function FormularioCanal() {
  const { id: idTexto } = useParams();
  const id = idTexto ? Number(idTexto) : null;
  const edicao = id !== null;
  const { pode, me } = useChat();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  useTituloDaTela(edicao ? 'Editar canal' : 'Novo canal');
  // ChannelController::create: pessoas ativas e categorias; ::edit: o canal e as categorias.
  const novo = useQuery({
    queryKey: ['chat', 'formulario-novo'],
    enabled: !edicao && pode('channels.create'),
    queryFn: () => api.get('/chat/canais/formulario', Chat.FormularioCanalResposta),
    gcTime: 0,
  });
  const existente = useQuery({
    queryKey: ['chat', 'formulario-edicao', id],
    enabled: edicao && pode('channels.view'),
    queryFn: () => api.get(`/chat/canais/${id}/edicao`, Chat.EdicaoCanalResposta),
    retry: false,
    gcTime: 0,
  });
  const [form, setForm] = useState<CanalDoForm | null>(
    edicao ? null : { nome: '', descricao: '', topico: '', tipo: 'public', categoriaId: null },
  );
  const [membros, setMembros] = useState<number[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (!edicao || !existente.data || form) return;
    const c = existente.data.canal;
    setForm({
      nome: c.nome ?? '',
      descricao: c.descricao ?? '',
      topico: c.topico ?? '',
      tipo: c.tipo === 'private' ? 'private' : 'public',
      categoriaId: c.categoriaId,
    });
  }, [edicao, existente.data, form]);

  const categorias = (edicao ? existente.data?.categorias : novo.data?.categorias) ?? [];

  if (!edicao && !pode('channels.create')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  if (edicao && !pode('channels.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  if (edicao && existente.isError) {
    // ChannelController::edit: sem o canal ou sem a gestão, volta ao chat com o aviso.
    const e = existente.error;
    const texto =
      e instanceof ErroDaApi && e.status === 403 ? M.semPermissaoEditarCanal : M.canalNaoEncontrado;
    return (
      <VoltarComAviso
        tipo="erro"
        texto={texto}
        para={e instanceof ErroDaApi && e.status === 403 ? `/chat/canal/${id}` : '/chat'}
      />
    );
  }
  if (!edicao && novo.isError) return <FalhaAoCarregar erro={novo.error} />;
  if (!form || (!edicao && novo.isPending)) return <Carregando />;

  const voltar = edicao ? `/chat/canal/${id}` : '/chat';

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!form || salvando) return;
    if (!form.nome.trim() && !edicao) {
      setErro(M.nomeCanalObrigatorio);
      return;
    }
    setSalvando(true);
    setErro('');
    try {
      if (edicao) {
        const r = await api.put(`/chat/canais/${id}`, Chat.MensagemResposta, {
          nome: form.nome,
          descricao: form.descricao,
          topico: form.topico,
          categoriaId: form.categoriaId,
        });
        avisar('sucesso', r.mensagem, `/chat/canal/${id}`);
        await cliente.invalidateQueries({ queryKey: CHAVE_CANAIS });
        void navegar(`/chat/canal/${id}`);
      } else {
        const r = await api.post('/chat/canais', Chat.CriarCanalResposta, {
          nome: form.nome,
          descricao: form.descricao,
          tipo: form.tipo,
          categoriaId: form.categoriaId,
          membros,
        });
        avisar('sucesso', r.mensagem, `/chat/canal/${r.id}`);
        await cliente.invalidateQueries({ queryKey: CHAVE_CANAIS });
        void navegar(`/chat/canal/${r.id}`);
      }
    } catch (err) {
      setErro(mensagemDe(err, 'Não foi possível salvar o canal.'));
      setSalvando(false);
    }
  }

  const lista = (novo.data?.pessoas ?? []).filter((p) => p.id !== me.usuario.id);
  return (
    <div className="chat-mod">
      <div className="page-header">
        <h1 className="h4">
          <i className="bi bi-hash me-2" aria-hidden="true" />
          {edicao ? 'Editar canal' : 'Novo canal'}
        </h1>
        <Link to={voltar} className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </div>
      <div className="row justify-content-center">
        <div className="col-md-8">
          {erro && (
            <div className="alert alert-danger" role="alert">
              {erro}
            </div>
          )}
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <form onSubmit={(e) => void salvar(e)} noValidate>
                <div className="row g-3">
                  <div className="col-md-8">
                    <label className="form-label required" htmlFor="canal-nome">
                      Nome do canal
                    </label>
                    <div className="input-group">
                      <span className="input-group-text" aria-hidden="true">
                        #
                      </span>
                      <input
                        id="canal-nome"
                        type="text"
                        className="form-control"
                        required={!edicao}
                        aria-describedby="canal-nome-ajuda"
                        placeholder="ex: projetos-marketing"
                        value={form.nome}
                        onChange={(e) => setForm({ ...form, nome: e.target.value })}
                      />
                    </div>
                    <div className="form-text" id="canal-nome-ajuda">
                      Nome curto e descritivo (ex.: projetos-marketing).
                    </div>
                  </div>
                  <div className="col-md-4">
                    <label className="form-label" htmlFor="canal-tipo">
                      Tipo
                    </label>
                    <select
                      id="canal-tipo"
                      className="form-select"
                      disabled={edicao}
                      value={form.tipo}
                      onChange={(e) => setForm({ ...form, tipo: e.target.value as CanalDoForm['tipo'] })}
                    >
                      <option value="public">Público</option>
                      <option value="private">Privado</option>
                    </select>
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor="canal-descricao">
                      Descrição
                    </label>
                    <textarea
                      id="canal-descricao"
                      className="form-control"
                      rows={2}
                      placeholder="Sobre o que é este canal?"
                      value={form.descricao}
                      onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                    />
                  </div>
                  {categorias.length > 0 && (
                    <div className="col-md-6">
                      <label className="form-label" htmlFor="canal-categoria">
                        Categoria
                      </label>
                      <select
                        id="canal-categoria"
                        className="form-select"
                        value={form.categoriaId ?? ''}
                        onChange={(e) =>
                          setForm({ ...form, categoriaId: e.target.value ? Number(e.target.value) : null })
                        }
                      >
                        <option value="">Sem categoria</option>
                        {categorias.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {edicao && (
                    <div className="col-12">
                      <label className="form-label" htmlFor="canal-topico">
                        Tópico
                      </label>
                      <input
                        id="canal-topico"
                        type="text"
                        className="form-control"
                        placeholder="Tópico atual do canal"
                        value={form.topico}
                        onChange={(e) => setForm({ ...form, topico: e.target.value })}
                      />
                    </div>
                  )}
                  {!edicao && (
                    <div className="col-12">
                      <label className="form-label" htmlFor="canal-membros">
                        Adicionar membros
                      </label>
                      <select
                        id="canal-membros"
                        className="form-select"
                        multiple
                        size={5}
                        aria-describedby="canal-membros-ajuda"
                        value={membros.map(String)}
                        onChange={(e) =>
                          setMembros([...e.target.selectedOptions].map((o) => Number(o.value)))
                        }
                      >
                        {lista.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nome}
                            {p.cargo ? ` (${p.cargo})` : ''}
                          </option>
                        ))}
                      </select>
                      <div className="form-text" id="canal-membros-ajuda">
                        Segure Ctrl para selecionar múltiplos. Você será adicionado automaticamente.
                      </div>
                    </div>
                  )}
                  <div className="col-12 text-end">
                    <Link to={voltar} className="btn btn-outline-secondary me-2">
                      Cancelar
                    </Link>
                    <button type="submit" className="btn btn-primary" disabled={salvando}>
                      <i className="bi bi-check-lg me-1" aria-hidden="true" />{' '}
                      {edicao ? 'Salvar' : 'Criar canal'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Configurações do canal (CH9) e arquivar (CH10)
// ---------------------------------------------------------------------------

const MODOS_LENTOS: readonly [number, string][] = [
  [0, 'Desativado'],
  [5, '5 segundos'],
  [10, '10 segundos'],
  [30, '30 segundos'],
  [60, '1 minuto'],
  [300, '5 minutos'],
];

export function ConfiguracoesCanal() {
  const { id: idTexto } = useParams();
  const id = Number(idTexto);
  const { pode } = useChat();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  useTituloDaTela('Configurações do canal');
  const consulta = useQuery({
    queryKey: ['chat', 'configuracoes', id],
    queryFn: () => api.get(`/chat/canais/${id}/configuracoes`, Chat.ConfiguracoesCanalResposta),
    enabled: pode('channels.view'),
    retry: false,
    gcTime: 0,
  });
  const [form, setForm] = useState<{
    somenteLeitura: boolean;
    retencao: string;
    modoLento: number;
    threads: boolean;
    maxFixadas: string;
  } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const carregado = useRef(false);

  useEffect(() => {
    if (!consulta.data || carregado.current) return;
    carregado.current = true;
    const c = consulta.data;
    setForm({
      somenteLeitura: c.somenteLeitura,
      retencao: c.retencaoDias ? String(c.retencaoDias) : '',
      modoLento: c.modoLentoSegundos,
      threads: c.threads,
      maxFixadas: String(c.maxFixadas),
    });
  }, [consulta.data]);

  if (!pode('channels.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  if (consulta.isError) {
    // ChannelController::settings: sem a gestão (ou sem o canal), "Sem permissão." e o chat.
    return <VoltarComAviso tipo="erro" texto={M.semPermissaoCurta} para="/chat" />;
  }
  if (!consulta.data || !form) return <Carregando />;
  const canal = consulta.data;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!form || salvando) return;
    setSalvando(true);
    setErro('');
    try {
      const retencao = form.retencao.trim() === '' ? null : Number(form.retencao);
      const r = await api.put(`/chat/canais/${id}/configuracoes`, Chat.MensagemResposta, {
        somenteLeitura: form.somenteLeitura,
        retencaoDias:
          retencao !== null && Number.isFinite(retencao) && retencao > 0 ? Math.trunc(retencao) : null,
        modoLentoSegundos: form.modoLento,
        maxFixadas: Number.parseInt(form.maxFixadas, 10) || 50,
        threads: form.threads,
      });
      // updateSettings do PHP: aviso e a mesma tela de novo.
      avisar('sucesso', r.mensagem);
      carregado.current = false;
      await consulta.refetch();
      await cliente.invalidateQueries({ queryKey: CHAVE_CANAIS });
    } catch (err) {
      setErro(mensagemDe(err, 'Não foi possível salvar as configurações.'));
    } finally {
      setSalvando(false);
    }
  }

  async function arquivar() {
    if (!window.confirm(`Arquivar o canal #${canal.nome ?? ''}?`)) return;
    try {
      const r = await api.post(`/chat/canais/${id}/arquivar`, Chat.MensagemResposta);
      avisar('sucesso', r.mensagem, '/chat');
      await cliente.invalidateQueries({ queryKey: CHAVE_CANAIS });
      void navegar('/chat');
    } catch (err) {
      avisar('erro', mensagemDe(err, 'Não foi possível arquivar o canal.'));
    }
  }

  return (
    <div className="chat-mod">
      <div className="page-header">
        <h1 className="h4 text-break">
          <i className="bi bi-gear me-2" aria-hidden="true" />
          Configurações — #{canal.nome}
        </h1>
        <Link to={`/chat/canal/${id}`} className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar ao canal
        </Link>
      </div>
      <div className="row justify-content-center">
        <div className="col-md-8">
          {erro && (
            <div className="alert alert-danger" role="alert">
              {erro}
            </div>
          )}
          <div className="card border-0 shadow-sm">
            <div className="card-body">
              <form onSubmit={(e) => void salvar(e)}>
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="cfg-leitura">
                      Modo somente leitura
                    </label>
                    <select
                      id="cfg-leitura"
                      className="form-select"
                      aria-describedby="cfg-leitura-ajuda"
                      value={form.somenteLeitura ? '1' : '0'}
                      onChange={(e) => setForm({ ...form, somenteLeitura: e.target.value === '1' })}
                    >
                      <option value="0">Desativado — todos podem enviar</option>
                      <option value="1">Ativado — somente moderadores enviam</option>
                    </select>
                    <div className="form-text" id="cfg-leitura-ajuda">
                      Quando ativado, apenas quem tem a permissão &quot;Moderar&quot; do chat envia mensagens.
                    </div>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="cfg-retencao">
                      Retenção de mensagens (dias)
                    </label>
                    <input
                      id="cfg-retencao"
                      type="number"
                      className="form-control"
                      min={0}
                      placeholder="Ilimitado"
                      aria-describedby="cfg-retencao-ajuda"
                      value={form.retencao}
                      onChange={(e) => setForm({ ...form, retencao: e.target.value })}
                    />
                    <div className="form-text" id="cfg-retencao-ajuda">
                      Deixe vazio para manter mensagens indefinidamente.
                    </div>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="cfg-lento">
                      Slow mode (segundos entre mensagens)
                    </label>
                    <select
                      id="cfg-lento"
                      className="form-select"
                      aria-describedby="cfg-lento-ajuda"
                      value={form.modoLento}
                      onChange={(e) => setForm({ ...form, modoLento: Number(e.target.value) })}
                    >
                      {MODOS_LENTOS.map(([v, r]) => (
                        <option key={v} value={v}>
                          {r}
                        </option>
                      ))}
                      {!MODOS_LENTOS.some(([v]) => v === form.modoLento) && (
                        <option value={form.modoLento}>Desativado</option>
                      )}
                    </select>
                    <div className="form-text" id="cfg-lento-ajuda">
                      Intervalo mínimo entre mensagens de cada usuário.
                    </div>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="cfg-threads">
                      Permitir threads
                    </label>
                    <select
                      id="cfg-threads"
                      className="form-select"
                      value={form.threads ? '1' : '0'}
                      onChange={(e) => setForm({ ...form, threads: e.target.value === '1' })}
                    >
                      <option value="1">Sim</option>
                      <option value="0">Não</option>
                    </select>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="cfg-fixadas">
                      Máximo de mensagens fixadas
                    </label>
                    <input
                      id="cfg-fixadas"
                      type="number"
                      className="form-control"
                      min={1}
                      max={200}
                      value={form.maxFixadas}
                      onChange={(e) => setForm({ ...form, maxFixadas: e.target.value })}
                    />
                  </div>
                  <div className="col-12 text-end mt-3">
                    <Link to={`/chat/canal/${id}`} className="btn btn-outline-secondary me-2">
                      Cancelar
                    </Link>
                    <button type="submit" className="btn btn-primary" disabled={salvando}>
                      <i className="bi bi-check-lg me-1" aria-hidden="true" /> Salvar configurações
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
          {canal.podeArquivar && (
            <div className="card border-0 shadow-sm mt-3 border-danger-subtle">
              <div className="card-body d-flex justify-content-between align-items-center flex-wrap gap-2">
                <div>
                  <strong className="text-danger">
                    <i className="bi bi-archive me-1" aria-hidden="true" />
                    Arquivar canal
                  </strong>
                  <div className="small text-muted">
                    O canal deixa de aparecer para todos; as mensagens são preservadas.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline-danger btn-sm"
                  onClick={() => void arquivar()}
                >
                  <i className="bi bi-archive me-1" aria-hidden="true" /> Arquivar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Conversa direta pelo endereço (CH14, XC2, XC22)
// ---------------------------------------------------------------------------

export function AbrirDireta() {
  const { usuarioId } = useParams();
  const estado: unknown = useLocation().state;
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const feito = useRef(false);
  const [falha, setFalha] = useState<unknown>(null);
  // seg1-05: o POST cria a conversa (e a notificação de quem foi chamado).
  // Sozinho, só vindo de um link do app; de fora (outro site, o endereço
  // antigo traduzido), a pessoa confirma antes — uma navegação não cria
  // conversa em nome dela.
  const [confirmada, setConfirmada] = useState(() => ehDiretaInterna(estado));
  useTituloDaTela('Mensagem direta');
  useEffect(() => {
    if (!confirmada || feito.current) return;
    feito.current = true;
    const id = Number(usuarioId);
    api
      .post('/chat/diretas', Chat.DiretaResposta, { usuarioId: Number.isSafeInteger(id) ? id : 0 })
      .then(async (r) => {
        await cliente.invalidateQueries({ queryKey: CHAVE_CANAIS });
        void navegar(`/chat/canal/${r.canalId}`, { replace: true });
      })
      .catch((e: unknown) => {
        if (e instanceof ErroDaApi && (e.status === 400 || e.status === 404 || e.status === 422)) {
          // ChannelController::direct: "Usuário inválido." / "Usuário não encontrado." e o chat.
          avisar('erro', e.message, '/chat');
          void navegar('/chat', { replace: true });
          return;
        }
        setFalha(e);
      });
  }, [confirmada, usuarioId, navegar, cliente]);
  if (falha) return <FalhaAoCarregar erro={falha} />;
  if (!confirmada) {
    return (
      <div className="chat-mod container py-4">
        <h1 className="h4 mb-3">Mensagem direta</h1>
        <p>Abrir uma conversa direta com esta pessoa?</p>
        <div className="d-flex gap-2 flex-wrap">
          <button type="button" className="btn btn-primary" onClick={() => setConfirmada(true)}>
            <i className="bi bi-chat me-1" aria-hidden="true" />
            Abrir conversa
          </button>
          <Link to="/chat" className="btn btn-outline-secondary">
            Voltar ao chat
          </Link>
        </div>
      </div>
    );
  }
  return <Carregando texto="Abrindo a conversa…" />;
}
