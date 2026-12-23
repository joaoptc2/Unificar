/**
 * Buscar mensagens (search/index.php, SearchController::index; CH35):
 * mensagens dos canais e conversas de que a pessoa participa, pessoas e
 * canais públicos, com o termo destacado. O termo fica no endereço
 * (/chat/busca?q=...), como o ?query= do PHP: voltar e recarregar repetem a
 * busca.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Chat } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar, PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { dataHoraBr, ESTADO_DIRETA_INTERNA, ROTULO_DA_PRESENCA, useChat } from './comum';

/** mb_substr(texto, 0, n). */
function corte(texto: string, n: number): string {
  return Array.from(texto).slice(0, n).join('');
}

/** O destaque do termo (o $highlight da view): sem diferença de caixa, nunca HTML. */
export function Destaque({ texto, termo }: { texto: string; termo: string }) {
  if (termo === '') return <>{texto}</>;
  const re = new RegExp(termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const nos: ReactNode[] = [];
  let ultimo = 0;
  for (const m of texto.matchAll(re)) {
    if (m[0] === '') break;
    if (m.index > ultimo) nos.push(texto.slice(ultimo, m.index));
    nos.push(<mark key={m.index}>{m[0]}</mark>);
    ultimo = m.index + m[0].length;
  }
  if (ultimo < texto.length) nos.push(texto.slice(ultimo));
  return <>{nos}</>;
}

export function Busca() {
  const { pode, me } = useChat();
  const [params] = useSearchParams();
  const navegar = useNavigate();
  const q = corte((params.get('q') ?? '').trim(), 200);
  const [campo, setCampo] = useState(q);
  useEffect(() => setCampo(q), [q]);
  useTituloDaTela('Buscar mensagens');
  // O autofocus do campo (search/index.php), ao abrir a tela.
  const campoRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const quadro = requestAnimationFrame(() => campoRef.current?.focus());
    return () => cancelAnimationFrame(quadro);
  }, []);
  const consulta = useQuery({
    queryKey: ['chat', 'busca', q],
    queryFn: () => api.get(`/chat/busca?q=${encodeURIComponent(q)}`, Chat.BuscaResposta),
    enabled: pode('search.view') && q !== '',
  });
  if (!pode('search.view')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;

  function buscar(e: FormEvent) {
    e.preventDefault();
    const t = campo.trim();
    void navegar(t ? `/chat/busca?q=${encodeURIComponent(t)}` : '/chat/busca');
  }

  const r = consulta.data;
  const vazio = r && r.mensagens.length === 0 && r.pessoas.length === 0 && r.canais.length === 0;

  return (
    <div className="chat-mod">
      <div className="page-header">
        <h1 className="h4">
          <i className="bi bi-search me-2" aria-hidden="true" />
          Buscar mensagens
        </h1>
        <Link to="/chat" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar ao chat
        </Link>
      </div>
      <div className="row justify-content-center">
        <div className="col-lg-9">
          <form className="mb-4" role="search" onSubmit={buscar}>
            <div className="input-group">
              <span className="input-group-text" aria-hidden="true">
                <i className="bi bi-search" />
              </span>
              <input
                type="search"
                className="form-control"
                placeholder="Buscar mensagens, pessoas ou canais..."
                aria-label="Buscar mensagens, pessoas ou canais"
                aria-describedby="busca-ajuda"
                ref={campoRef}
                maxLength={200}
                value={campo}
                onChange={(e) => setCampo(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                Buscar
              </button>
            </div>
            <div className="form-text" id="busca-ajuda">
              A busca de mensagens considera apenas os canais e conversas de que você participa.
            </div>
          </form>

          {q !== '' &&
            (consulta.isPending ? (
              <Carregando />
            ) : consulta.isError ? (
              <FalhaAoCarregar erro={consulta.error} />
            ) : (
              <div aria-live="polite">
                {r!.mensagens.length > 0 && (
                  <section className="card border-0 shadow-sm mb-3" aria-labelledby="busca-mensagens">
                    <h2 className="card-header bg-white fw-semibold h6 mb-0" id="busca-mensagens">
                      <i className="bi bi-chat me-2" aria-hidden="true" />
                      Mensagens ({r!.mensagens.length})
                    </h2>
                    <div className="card-body p-0">
                      {r!.mensagens.map((m) => (
                        <Link
                          key={m.id}
                          to={`/chat/canal/${m.canalId}#msg-${m.paiId ?? m.id}`}
                          className="search-result-item"
                        >
                          <div className="d-flex justify-content-between flex-wrap gap-1">
                            <strong>{m.autorNome ?? 'Usuário removido'}</strong>
                            <span className="text-muted small">
                              {m.tipoCanal === 'direct' ? 'Mensagem direta' : `#${m.canal ?? ''}`} ·{' '}
                              {dataHoraBr(m.criadaEm)}
                            </span>
                          </div>
                          <p className="mb-0 text-muted text-break">
                            <Destaque texto={corte(m.conteudo, 200)} termo={q} />
                          </p>
                        </Link>
                      ))}
                    </div>
                  </section>
                )}
                {r!.pessoas.length > 0 && (
                  <section className="card border-0 shadow-sm mb-3" aria-labelledby="busca-pessoas">
                    <h2 className="card-header bg-white fw-semibold h6 mb-0" id="busca-pessoas">
                      <i className="bi bi-people me-2" aria-hidden="true" />
                      Pessoas ({r!.pessoas.length})
                    </h2>
                    <div className="card-body p-0">
                      {r!.pessoas.map((p) => (
                        <div key={p.id} className="search-result-item d-flex align-items-center gap-2">
                          <span
                            className={`dm-status ${p.presenca}`}
                            title={ROTULO_DA_PRESENCA[p.presenca]}
                          />
                          <div className="min-w-0">
                            <strong>{p.nome}</strong>
                            <span className="text-muted small ms-1">{p.cargo || p.setor || ''}</span>
                          </div>
                          {p.id !== me.usuario.id && (
                            <Link
                              to={`/chat/direta/${p.id}`}
                              state={ESTADO_DIRETA_INTERNA}
                              className="btn btn-outline-primary btn-sm ms-auto"
                              title="Mensagem direta"
                              aria-label={`Mensagem direta para ${p.nome}`}
                            >
                              <i className="bi bi-chat" aria-hidden="true" />
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {r!.canais.length > 0 && (
                  <section className="card border-0 shadow-sm mb-3" aria-labelledby="busca-canais">
                    <h2 className="card-header bg-white fw-semibold h6 mb-0" id="busca-canais">
                      <i className="bi bi-hash me-2" aria-hidden="true" />
                      Canais ({r!.canais.length})
                    </h2>
                    <div className="card-body p-0">
                      {r!.canais.map((c) => (
                        <Link key={c.id} to={`/chat/canal/${c.id}`} className="search-result-item">
                          <strong>#{c.nome}</strong>
                          {c.descricao && (
                            <p className="mb-0 text-muted small text-break">{corte(c.descricao, 120)}</p>
                          )}
                        </Link>
                      ))}
                    </div>
                  </section>
                )}
                {vazio && (
                  <div className="card border-0 shadow-sm">
                    <div className="card-body text-center py-5 text-muted">
                      <i className="bi bi-search display-4" aria-hidden="true" />
                      <p className="mt-2 mb-0">Nenhum resultado para &quot;{q}&quot;.</p>
                    </div>
                  </div>
                )}
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
