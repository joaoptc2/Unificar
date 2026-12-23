/**
 * As três abas do painel da Comunicação (admin/categories.php,
 * admin/emojis.php e admin/settings.php; CH38–CH40), com os textos, os
 * campos e as recusas do PHP. Cada gravação mostra o aviso do PHP (o
 * Session::flash do AdminController) e recarrega a aba.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Chat } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { avisar } from '../../../avisos';
import { Carregando, FalhaAoCarregar, PaginaDeErro } from '../../../componentes/Estados';
import { dataHoraBr } from '../../../formatos';
import { useTituloDaTela } from '../../../titulo';
import { SEM_PERMISSAO_ABA, usePainelChat } from './Painel';

function mensagemDe(e: unknown, padrao: string): string {
  return e instanceof ErroDaApi ? e.message : padrao;
}

// ---------------------------------------------------------------------------
// Categorias de canais (CH38)
// ---------------------------------------------------------------------------

type Categoria = { id: number; nome: string; ordem: number };
type CanalCat = { id: number; nome: string | null; tipo: Chat.TipoCanal; categoriaId: number | null };

function FormCategoria({
  inicial,
  canais,
  salvar,
  compacto,
}: {
  inicial: { nome: string; ordem: number; canais: number[] };
  canais: CanalCat[];
  salvar: (v: { nome: string; ordem: number; canais: number[] }) => Promise<boolean>;
  compacto: boolean;
}) {
  const [nome, setNome] = useState(inicial.nome);
  const [ordem, setOrdem] = useState(String(inicial.ordem));
  const [escolhidos, setEscolhidos] = useState(inicial.canais);
  const [salvando, setSalvando] = useState(false);
  const id = useRef(`cat-${Math.random().toString(36).slice(2, 8)}`).current;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setSalvando(true);
    const ok = await salvar({ nome, ordem: Number.parseInt(ordem, 10) || 0, canais: escolhidos });
    setSalvando(false);
    if (ok && !compacto) {
      setNome('');
      setOrdem('0');
      setEscolhidos([]);
    }
  }

  const tamanho = compacto ? 'form-control form-control-sm' : 'form-control';
  return (
    <form onSubmit={(e) => void enviar(e)} className={compacto ? 'row g-2 align-items-end p-2' : ''}>
      <div className={compacto ? 'col-md-4' : 'row g-3'}>
        <div className={compacto ? '' : 'col-8'}>
          <label
            className={compacto ? 'form-label small mb-1' : 'form-label required'}
            htmlFor={`${id}-nome`}
          >
            Nome
          </label>
          <input
            id={`${id}-nome`}
            type="text"
            className={tamanho}
            required
            maxLength={200}
            placeholder={compacto ? undefined : 'Ex.: Projetos'}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
        </div>
        {!compacto && (
          <div className="col-4">
            <label className="form-label" htmlFor={`${id}-ordem`}>
              Ordem
            </label>
            <input
              id={`${id}-ordem`}
              type="number"
              className="form-control"
              min={0}
              value={ordem}
              onChange={(e) => setOrdem(e.target.value)}
            />
          </div>
        )}
        {!compacto && (
          <div className="col-12">
            <label className="form-label" htmlFor={`${id}-canais`}>
              Canais desta categoria
            </label>
            <select
              id={`${id}-canais`}
              className="form-select"
              multiple
              size={6}
              aria-describedby={`${id}-ajuda`}
              value={escolhidos.map(String)}
              onChange={(e) => setEscolhidos([...e.target.selectedOptions].map((o) => Number(o.value)))}
            >
              {canais.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.nome}
                  {c.tipo === 'private' ? ' (privado)' : ''}
                </option>
              ))}
            </select>
            <div className="form-text" id={`${id}-ajuda`}>
              Segure Ctrl para selecionar vários. Um canal pertence a uma única categoria.
            </div>
          </div>
        )}
        {!compacto && (
          <div className="col-12">
            <button type="submit" className="btn btn-primary btn-sm" disabled={salvando}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" /> Criar categoria
            </button>
          </div>
        )}
      </div>
      {compacto && (
        <>
          <div className="col-md-2">
            <label className="form-label small mb-1" htmlFor={`${id}-ordem`}>
              Ordem
            </label>
            <input
              id={`${id}-ordem`}
              type="number"
              className="form-control form-control-sm"
              min={0}
              value={ordem}
              onChange={(e) => setOrdem(e.target.value)}
            />
          </div>
          <div className="col-md-4">
            <label className="form-label small mb-1" htmlFor={`${id}-canais`}>
              Canais
            </label>
            <select
              id={`${id}-canais`}
              className="form-select form-select-sm"
              multiple
              size={4}
              value={escolhidos.map(String)}
              onChange={(e) => setEscolhidos([...e.target.selectedOptions].map((o) => Number(o.value)))}
            >
              {canais.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.nome}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2 text-end">
            <button type="submit" className="btn btn-primary btn-sm" disabled={salvando}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" />
              Salvar
            </button>
          </div>
        </>
      )}
    </form>
  );
}

export function AbaCategoriasChat() {
  const { pode } = usePainelChat();
  const cliente = useQueryClient();
  useTituloDaTela('Administração — Categorias de canais');
  const consulta = useQuery({
    queryKey: ['chat', 'config', 'categorias'],
    queryFn: () => api.get('/chat/configuracao/categorias', Chat.CategoriasResposta),
    enabled: pode('categories.view'),
  });
  const [editando, setEditando] = useState<number | null>(null);
  if (!pode('categories.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO_ABA} />;
  if (consulta.isPending) return <Carregando />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  const { categorias, canais } = consulta.data;
  const podeCriar = pode('categories.create');

  async function salvar(id: number | null, v: { nome: string; ordem: number; canais: number[] }) {
    try {
      const r = id
        ? await api.put(`/chat/configuracao/categorias/${id}`, Chat.CategoriaSalvaResposta, v)
        : await api.post('/chat/configuracao/categorias', Chat.CategoriaSalvaResposta, v);
      avisar('sucesso', r.mensagem);
      setEditando(null);
      await consulta.refetch();
      void cliente.invalidateQueries({ queryKey: ['chat', 'canais'] });
      return true;
    } catch (e) {
      avisar('erro', mensagemDe(e, 'Não foi possível salvar a categoria.'));
      return false;
    }
  }

  async function remover(c: Categoria) {
    if (!window.confirm(`Remover a categoria "${c.nome}"? Os canais ficam sem categoria.`)) return;
    try {
      const r = await api.excluir(`/chat/configuracao/categorias/${c.id}`, Chat.MensagemResposta);
      avisar('sucesso', r.mensagem);
      await consulta.refetch();
      void cliente.invalidateQueries({ queryKey: ['chat', 'canais'] });
    } catch (e) {
      avisar('erro', mensagemDe(e, 'Não foi possível remover a categoria.'));
    }
  }

  return (
    <>
      <div className="page-header">
        <h2 className="h4">
          <i className="bi bi-collection me-2" aria-hidden="true" />
          Categorias de canais
        </h2>
      </div>
      <p className="text-muted">
        As categorias agrupam os canais na lista lateral do chat, na ordem definida aqui. Canais sem categoria
        aparecem primeiro.
      </p>
      <div className="row g-4">
        {podeCriar && (
          <div className="col-lg-5">
            <section className="card border-0 shadow-sm" aria-labelledby="nova-categoria">
              <h3 className="card-header bg-white fw-semibold h6 mb-0" id="nova-categoria">
                <i className="bi bi-plus-lg me-1" aria-hidden="true" />
                Nova categoria
              </h3>
              <div className="card-body">
                <FormCategoria
                  inicial={{ nome: '', ordem: 0, canais: [] }}
                  canais={canais}
                  compacto={false}
                  salvar={(v) => salvar(null, v)}
                />
              </div>
            </section>
          </div>
        )}
        <div className={podeCriar ? 'col-lg-7' : 'col-12'}>
          {categorias.length === 0 ? (
            <div className="card border-0 shadow-sm">
              <div className="card-body text-center py-5 text-muted">
                <i className="bi bi-collection display-4" aria-hidden="true" />
                <p className="mt-2 mb-0">Nenhuma categoria criada.</p>
              </div>
            </div>
          ) : (
            <div className="card border-0 shadow-sm">
              <div className="table-responsive">
                <table className="table table-hover table-sm align-middle mb-0">
                  <caption className="visually-hidden">Categorias de canais</caption>
                  <thead>
                    <tr>
                      <th style={{ width: 70 }}>Ordem</th>
                      <th>Categoria</th>
                      <th>Canais</th>
                      <th className="text-end" style={{ width: 110 }}>
                        Ações
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {categorias.map((cat) => {
                      const daCategoria = canais.filter((c) => c.categoriaId === cat.id);
                      return [
                        <tr key={cat.id}>
                          <td>{cat.ordem}</td>
                          <td className="fw-semibold text-break">{cat.nome}</td>
                          <td>
                            {daCategoria.map((c) => (
                              <span key={c.id} className="badge text-bg-light border me-1">
                                #{c.nome}
                              </span>
                            ))}
                            {daCategoria.length === 0 && <span className="text-muted small">—</span>}
                          </td>
                          <td className="text-end text-nowrap">
                            {pode('categories.edit') && (
                              <button
                                type="button"
                                className="btn btn-outline-secondary btn-sm"
                                title="Editar"
                                aria-label={`Editar a categoria ${cat.nome}`}
                                aria-expanded={editando === cat.id}
                                onClick={() => setEditando(editando === cat.id ? null : cat.id)}
                              >
                                <i className="bi bi-pencil" aria-hidden="true" />
                              </button>
                            )}{' '}
                            {pode('categories.delete') && (
                              <button
                                type="button"
                                className="btn btn-outline-danger btn-sm"
                                title="Remover"
                                aria-label={`Remover a categoria ${cat.nome}`}
                                onClick={() => void remover(cat)}
                              >
                                <i className="bi bi-trash" aria-hidden="true" />
                              </button>
                            )}
                          </td>
                        </tr>,
                        editando === cat.id && pode('categories.edit') ? (
                          <tr key={`e${cat.id}`}>
                            <td colSpan={4} className="bg-light">
                              <FormCategoria
                                inicial={{
                                  nome: cat.nome,
                                  ordem: cat.ordem,
                                  canais: daCategoria.map((c) => c.id),
                                }}
                                canais={canais}
                                compacto
                                salvar={(v) => salvar(cat.id, v)}
                              />
                            </td>
                          </tr>
                        ) : null,
                      ];
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Emojis personalizados (CH39, D5)
// ---------------------------------------------------------------------------

export function AbaEmojisChat() {
  const { pode } = usePainelChat();
  const cliente = useQueryClient();
  useTituloDaTela('Administração — Emojis personalizados');
  const consulta = useQuery({
    queryKey: ['chat', 'config', 'emojis'],
    queryFn: () => api.get('/chat/configuracao/emojis', Chat.EmojisConfigResposta),
    enabled: pode('emojis.view'),
  });
  const [nome, setNome] = useState('');
  const [imagem, setImagem] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);
  if (!pode('emojis.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO_ABA} />;
  if (consulta.isPending) return <Carregando />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  const { emojis, bytesMaximos } = consulta.data;
  const podeCriar = pode('emojis.create');
  const teto = `${Math.round(bytesMaximos / 1024)} KB`;

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    if (!imagem) {
      avisar('erro', Chat.MENSAGENS_CHAT.nenhumArquivo);
      return;
    }
    setEnviando(true);
    try {
      const fd = new FormData();
      fd.append('nome', nome);
      fd.append('imagem', imagem);
      const r = await api.formulario('POST', '/chat/configuracao/emojis', Chat.MensagemResposta, fd);
      avisar('sucesso', r.mensagem);
      setNome('');
      setImagem(null);
      if (arquivo.current) arquivo.current.value = '';
      await consulta.refetch();
      void cliente.invalidateQueries({ queryKey: ['chat', 'emojis'] });
    } catch (err) {
      avisar('erro', mensagemDe(err, 'Não foi possível adicionar o emoji.'));
    } finally {
      setEnviando(false);
    }
  }

  async function excluir(id: number, n: string) {
    if (!window.confirm(`Excluir o emoji :${n}:?`)) return;
    try {
      const r = await api.excluir(`/chat/configuracao/emojis/${id}`, Chat.MensagemResposta);
      avisar('sucesso', r.mensagem);
      await consulta.refetch();
      void cliente.invalidateQueries({ queryKey: ['chat', 'emojis'] });
    } catch (err) {
      avisar('erro', mensagemDe(err, 'Não foi possível excluir o emoji.'));
    }
  }

  return (
    <>
      <div className="page-header">
        <h2 className="h4">
          <i className="bi bi-emoji-smile me-2" aria-hidden="true" />
          Emojis personalizados
        </h2>
      </div>
      <p className="text-muted">
        Emojis da organização ficam disponíveis no seletor do chat e podem ser usados no texto como{' '}
        <code>:nome:</code> e em reações.
      </p>
      <div className="row g-4">
        {podeCriar && (
          <div className="col-lg-5">
            <section className="card border-0 shadow-sm" aria-labelledby="novo-emoji">
              <h3 className="card-header bg-white fw-semibold h6 mb-0" id="novo-emoji">
                <i className="bi bi-upload me-1" aria-hidden="true" />
                Novo emoji
              </h3>
              <div className="card-body">
                <form onSubmit={(e) => void adicionar(e)}>
                  <div className="row g-3">
                    <div className="col-12">
                      <label className="form-label required" htmlFor="emoji-nome">
                        Nome
                      </label>
                      <div className="input-group">
                        <span className="input-group-text" aria-hidden="true">
                          :
                        </span>
                        <input
                          id="emoji-nome"
                          type="text"
                          className="form-control"
                          required
                          maxLength={50}
                          placeholder="nome_do_emoji"
                          pattern="[A-Za-z0-9_:]+"
                          title="Letras, números e sublinhado"
                          aria-describedby="emoji-nome-ajuda"
                          value={nome}
                          onChange={(e) => setNome(e.target.value)}
                        />
                        <span className="input-group-text" aria-hidden="true">
                          :
                        </span>
                      </div>
                      <div className="form-text" id="emoji-nome-ajuda">
                        Convertido para minúsculas; espaços viram &quot;_&quot;.
                      </div>
                    </div>
                    <div className="col-12">
                      <label className="form-label required" htmlFor="emoji-imagem">
                        Imagem
                      </label>
                      <input
                        ref={arquivo}
                        id="emoji-imagem"
                        type="file"
                        className="form-control"
                        required
                        accept="image/png,image/gif,image/jpeg,image/webp"
                        aria-describedby="emoji-imagem-ajuda"
                        onChange={(e) => setImagem(e.target.files?.[0] ?? null)}
                      />
                      <div className="form-text" id="emoji-imagem-ajuda">
                        PNG, GIF, JPG ou WebP, até {teto}. Recomendado: 128×128 px, fundo transparente.
                      </div>
                    </div>
                    <div className="col-12">
                      <button type="submit" className="btn btn-primary btn-sm" disabled={enviando}>
                        <i className="bi bi-check-lg me-1" aria-hidden="true" /> Adicionar emoji
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </section>
          </div>
        )}
        <div className={podeCriar ? 'col-lg-7' : 'col-12'}>
          {emojis.length === 0 ? (
            <div className="card border-0 shadow-sm">
              <div className="card-body text-center py-5 text-muted">
                <i className="bi bi-emoji-smile display-4" aria-hidden="true" />
                <p className="mt-2 mb-0">Nenhum emoji personalizado cadastrado.</p>
              </div>
            </div>
          ) : (
            <div className="card border-0 shadow-sm">
              <div className="table-responsive">
                <table className="table table-hover table-sm align-middle mb-0">
                  <caption className="visually-hidden">Emojis personalizados</caption>
                  <thead>
                    <tr>
                      <th style={{ width: 70 }}>
                        <span className="visually-hidden">Imagem</span>
                      </th>
                      <th>Código</th>
                      <th>Criado por</th>
                      <th>Em</th>
                      <th className="text-end" style={{ width: 70 }}>
                        <span className="visually-hidden">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {emojis.map((e) => (
                      <tr key={e.id}>
                        <td>
                          {e.url ? (
                            <img src={e.url} alt={`:${e.nome}:`} className="emoji-card-img" />
                          ) : (
                            <span className="text-muted small">—</span>
                          )}
                        </td>
                        <td>
                          <code>:{e.nome}:</code>
                        </td>
                        <td>{e.criadoPor ?? '—'}</td>
                        <td className="text-muted small">{dataHoraBr(e.criadoEm)}</td>
                        <td className="text-end">
                          {pode('emojis.delete') && (
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-sm"
                              title="Excluir"
                              aria-label={`Excluir o emoji :${e.nome}:`}
                              onClick={() => void excluir(e.id, e.nome)}
                            >
                              <i className="bi bi-trash" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Mensagens: janela de exclusão (CH40)
// ---------------------------------------------------------------------------

const OPCOES_DA_JANELA: readonly [number, string][] = [
  [0, 'Não permitir excluir'],
  [30, '30 segundos'],
  [60, '1 minuto'],
  [120, '2 minutos'],
  [300, '5 minutos'],
  [900, '15 minutos'],
  [3600, '1 hora'],
  [86400, '24 horas'],
];

export function AbaMensagensChat() {
  const { pode } = usePainelChat();
  useTituloDaTela('Administração — Mensagens');
  const consulta = useQuery({
    queryKey: ['chat', 'config', 'mensagens'],
    queryFn: () => api.get('/chat/configuracao/mensagens', Chat.MensagensConfigResposta),
    enabled: pode('settings.view'),
  });
  const [janela, setJanela] = useState<number | null>(null);
  const [excecao, setExcecao] = useState(false);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    if (!consulta.data) return;
    setJanela(consulta.data.janelaSegundos);
    setExcecao(consulta.data.excecaoModerador);
  }, [consulta.data]);
  if (!pode('settings.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO_ABA} />;
  if (consulta.isPending || janela === null)
    return consulta.isError ? <FalhaAoCarregar erro={consulta.error} /> : <Carregando />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  const podeEditar = pode('settings.edit');
  // Atalhos comuns + o valor atual, caso tenha sido ajustado para outro número.
  const opcoes = OPCOES_DA_JANELA.some(([s]) => s === consulta.data.janelaSegundos)
    ? OPCOES_DA_JANELA
    : [
        ...OPCOES_DA_JANELA,
        [consulta.data.janelaSegundos, `${consulta.data.janelaSegundos} segundos`] as [number, string],
      ].sort((a, b) => a[0] - b[0]);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (janela === null) return;
    setSalvando(true);
    try {
      const r = await api.put('/chat/configuracao/mensagens', Chat.MensagemResposta, {
        janelaSegundos: janela,
        excecaoModerador: excecao,
      });
      avisar('sucesso', r.mensagem);
      await consulta.refetch();
    } catch (err) {
      avisar('erro', mensagemDe(err, 'Não foi possível salvar.'));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <h2 className="h4">
          <i className="bi bi-chat-dots me-2" aria-hidden="true" />
          Mensagens
        </h2>
      </div>
      <p className="text-muted">Regras que valem para todas as conversas do módulo Comunicação.</p>
      <div className="row g-4">
        <div className="col-lg-7">
          <section className="card border-0 shadow-sm" aria-labelledby="exclusao-de-mensagens">
            <h3 className="card-header bg-white fw-semibold h6 mb-0" id="exclusao-de-mensagens">
              <i className="bi bi-trash me-1" aria-hidden="true" />
              Exclusão de mensagens
            </h3>
            <div className="card-body">
              <p className="small text-muted">
                Depois do prazo abaixo a mensagem passa a ser histórico da conversa: apagá-la reescreveria o
                que as outras pessoas já leram. O botão de excluir desaparece sozinho quando o tempo acaba, e
                o servidor recusa a exclusão mesmo que alguém tente por fora da tela.
              </p>
              <form onSubmit={(e) => void salvar(e)}>
                <div className="mb-3">
                  <label className="form-label" htmlFor="chatDelWindow">
                    Prazo para excluir a própria mensagem
                  </label>
                  <select
                    id="chatDelWindow"
                    className="form-select"
                    disabled={!podeEditar}
                    aria-describedby="chatDelWindow-ajuda"
                    value={janela}
                    onChange={(e) => setJanela(Number(e.target.value))}
                  >
                    {opcoes.map(([s, r]) => (
                      <option key={s} value={s}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <div className="form-text" id="chatDelWindow-ajuda">
                    Contado a partir do envio. O padrão do portal é 1 minuto.
                  </div>
                </div>
                <div className="form-check form-switch mb-3">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    role="switch"
                    id="chatModBypass"
                    aria-describedby="chatModBypass-ajuda"
                    checked={excecao}
                    disabled={!podeEditar}
                    onChange={(e) => setExcecao(e.target.checked)}
                  />
                  <label className="form-check-label" htmlFor="chatModBypass">
                    Moderadores podem excluir a qualquer momento
                  </label>
                  <div className="form-text" id="chatModBypass-ajuda">
                    Desligado, o prazo vale para todo mundo — inclusive para quem tem a permissão{' '}
                    <code>chat.moderate</code>. Ligue apenas se for preciso remover conteúdo impróprio depois
                    do prazo; a exclusão continua registrada na auditoria.
                  </div>
                </div>
                {podeEditar ? (
                  <button type="submit" className="btn btn-primary" disabled={salvando}>
                    <i className="bi bi-check-lg me-1" aria-hidden="true" />
                    Salvar
                  </button>
                ) : (
                  <div className="alert alert-info py-2 small mb-0">
                    <i className="bi bi-info-circle me-1" aria-hidden="true" />
                    Você pode consultar estas regras, mas não alterá-las (permissão <code>settings.edit</code>
                    ).
                  </div>
                )}
              </form>
            </div>
          </section>
        </div>
        <div className="col-lg-5">
          <section className="card border-0 shadow-sm" aria-labelledby="como-funciona">
            <h3 className="card-header bg-white fw-semibold h6 mb-0" id="como-funciona">
              <i className="bi bi-info-circle me-1" aria-hidden="true" />
              Como funciona
            </h3>
            <div className="card-body small text-muted">
              <ul className="mb-0 ps-3">
                <li className="mb-2">
                  O prazo é medido pelo relógio do banco de dados, o mesmo que gravou a mensagem.
                </li>
                <li className="mb-2">
                  Editar a própria mensagem continua permitido sem prazo — a mensagem fica marcada como{' '}
                  <em>(editada)</em>.
                </li>
                <li className="mb-2">
                  Excluir não apaga a linha: a mensagem some da conversa e o registro fica na auditoria.
                </li>
                <li>
                  &quot;Não permitir excluir&quot; bloqueia a exclusão para todos, inclusive moderadores.
                </li>
              </ul>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
