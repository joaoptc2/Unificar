/**
 * A janela da busca global do RH (o modal de V/layout/footer.php e o
 * A/global-search.js; docs/porte-rh-parte-d.md RHD44, RHD45, DR309):
 *
 * - o termo vai no corpo de um POST (fora da URL e do log de acesso, XR309);
 *   menos de 2 caracteres não consulta ("Digite ao menos 2 caracteres para
 *   buscar."); acima de 100, o campo não aceita (o teto da rota, XR310);
 * - 200 ms depois da última tecla, como o script; a consulta anterior é
 *   cancelada quando a pessoa continua digitando;
 * - setas e Enter andam pelos resultados (combobox ARIA), Esc fecha e o
 *   foco volta para onde estava; o termo aparece destacado com <mark>,
 *   montado como texto (nunca HTML);
 * - a janela vai num portal no <body> e o resto da página fica inerte
 *   enquanto ela está aberta: o Tab não sai dela, nem com resultados na
 *   tela, e o Esc fecha de onde estiver o foco (revisão 1, web1-01);
 * - uma região role="status" sempre montada anuncia o estado ao leitor de
 *   tela: o mínimo, "Buscando…", "N resultados" ou o vazio (web1-05);
 * - os itens só trazem título, subtítulo e destino (nunca CPF, e-mail,
 *   telefone ou nascimento — a API nem os manda).
 */
import '../../../estilos/rh-parte-d.css';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { BUSCA } from '../comumParteD';

type Estado =
  | { tipo: 'minimo' }
  | { tipo: 'buscando' }
  | { tipo: 'erro'; texto: string }
  | { tipo: 'resultado'; dados: RH.BuscaResposta };

/** O termo destacado (a função highlight do script), como texto. */
function destacar(texto: string, termo: string): ReactNode {
  if (!termo) return texto;
  const seguro = termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const partes = texto.split(new RegExp(`(${seguro})`, 'gi'));
  return partes.map((p, i) => (i % 2 === 1 ? <mark key={i}>{p}</mark> : p));
}

export function JanelaDeBusca({ fechar }: { fechar: () => void }) {
  const navegar = useNavigate();
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const janela = useRef<HTMLDivElement>(null);
  const anterior = useRef<Element | null>(null);
  const ultimo = useRef('');
  const controle = useRef<AbortController | null>(null);
  const [termo, setTermo] = useState('');
  const [estado, setEstado] = useState<Estado>({ tipo: 'minimo' });
  const [ativo, setAtivo] = useState(-1);

  useEffect(() => {
    anterior.current = document.activeElement;
    // O resto da página fica inerte (fora do Tab e do leitor de tela) enquanto a
    // janela, num portal fora da raiz, está aberta (web1-01).
    const raiz = document.getElementById('raiz');
    const jaInerte = raiz?.inert ?? false;
    if (raiz) raiz.inert = true;
    campo.current?.focus();
    document.body.classList.add('modal-open');
    // O foco que escapar (um clique no fundo, uma extensão) volta ao campo.
    const prender = (e: FocusEvent) => {
      if (e.target instanceof Node && janela.current && !janela.current.contains(e.target))
        campo.current?.focus();
    };
    document.addEventListener('focusin', prender);
    return () => {
      document.removeEventListener('focusin', prender);
      controle.current?.abort();
      document.body.classList.remove('modal-open');
      if (raiz) raiz.inert = jaInerte;
      if (anterior.current instanceof HTMLElement) anterior.current.focus();
    };
  }, []);

  // O Esc fecha de onde estiver o foco, não só de dentro da janela (web1-01).
  useEffect(() => {
    const tecla = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      fechar();
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [fechar]);

  useEffect(() => {
    const q = termo.trim();
    if ([...q].length < RH.LIMITES_BUSCA_RH.minimo) {
      controle.current?.abort();
      ultimo.current = '';
      setEstado({ tipo: 'minimo' });
      setAtivo(-1);
      return;
    }
    if (q === ultimo.current) return;
    const espera = window.setTimeout(() => {
      ultimo.current = q;
      controle.current?.abort();
      const c = new AbortController();
      controle.current = c;
      setEstado({ tipo: 'buscando' });
      api
        .post('/rh/busca', RH.BuscaResposta, { termo: q }, c.signal)
        .then((dados) => {
          if (c.signal.aborted) return;
          setEstado({ tipo: 'resultado', dados });
          setAtivo(dados.grupos.some((g) => g.itens.length > 0) ? 0 : -1);
        })
        .catch((e: unknown) => {
          if (c.signal.aborted) return;
          ultimo.current = '';
          setEstado({
            tipo: 'erro',
            texto: e instanceof ErroDaApi && e.status === 422 ? e.message : BUSCA.erro,
          });
        });
    }, 200);
    return () => window.clearTimeout(espera);
  }, [termo]);

  const itens =
    estado.tipo === 'resultado'
      ? estado.dados.grupos.flatMap((g) => g.itens.map((it) => ({ ...it, grupo: g.id })))
      : [];

  function ir(url: string) {
    fechar();
    void navegar(url);
  }

  function teclas(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Tab') {
      // O foco fica dentro da janela. Os resultados têm tabIndex -1 (anda-se
      // por eles com as setas): contá-los aqui deixava o Tab sair (web1-01).
      const focaveis = [
        ...(caixa.current?.querySelectorAll<HTMLElement>('input, a[href], button') ?? []),
      ].filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled);
      const p = focaveis[0];
      const u = focaveis[focaveis.length - 1];
      if (p && u && e.shiftKey && document.activeElement === p) {
        e.preventDefault();
        u.focus();
      } else if (p && u && !e.shiftKey && document.activeElement === u) {
        e.preventDefault();
        p.focus();
      }
      return;
    }
    if (document.activeElement !== campo.current || itens.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setAtivo((a) => Math.min(itens.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setAtivo((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter' && ativo >= 0 && itens[ativo]) {
      e.preventDefault();
      ir(itens[ativo].url);
    }
  }

  useEffect(() => {
    if (ativo < 0) return;
    document.getElementById(`${id}-item-${ativo}`)?.scrollIntoView({ block: 'nearest' });
  }, [ativo, id]);

  const termoMarcado = estado.tipo === 'resultado' ? estado.dados.termo : '';
  // O que a região de status diz (e mostra, fora a contagem dos resultados, que
  // fica só para o leitor de tela: a lista já está na tela).
  const anuncio =
    estado.tipo === 'minimo'
      ? BUSCA.minimo
      : estado.tipo === 'buscando'
        ? BUSCA.buscando
        : estado.tipo === 'resultado'
          ? itens.length === 0
            ? BUSCA.nada
            : itens.length === 1
              ? '1 resultado'
              : `${itens.length} resultados`
          : '';
  const statusVisivel = estado.tipo !== 'erro' && !(estado.tipo === 'resultado' && itens.length > 0);
  let indice = -1;
  // Portal no <body>, dentro de um .rh-modulo para as classes da parte (d).
  return createPortal(
    <div className="rh-modulo" ref={janela}>
      <div
        className="modal d-block rh-busca"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Busca global do RH"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) fechar();
        }}
        onKeyDown={teclas}
      >
        <div className="modal-dialog modal-lg" ref={caixa}>
          <div className="modal-content">
            <div className="modal-header py-2">
              <div className="input-group">
                <span className="input-group-text border-end-0" aria-hidden="true">
                  <i className="bi bi-search" />
                </span>
                <input
                  ref={campo}
                  type="text"
                  className="form-control border-start-0"
                  placeholder="Buscar funcionário, vencimento, candidato, compromisso..."
                  aria-label="Buscar no RH"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={itens.length > 0}
                  aria-controls={`${id}-lista`}
                  aria-autocomplete="list"
                  aria-activedescendant={ativo >= 0 ? `${id}-item-${ativo}` : undefined}
                  maxLength={RH.LIMITES_BUSCA_RH.maximo}
                  value={termo}
                  onChange={(e) => setTermo(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-body p-0 rh-busca-corpo">
              {/* Sempre montada, para o leitor de tela ouvir cada mudança (web1-05). */}
              <div
                className={statusVisivel ? 'p-3 text-muted small text-center' : 'visually-hidden'}
                role="status"
              >
                {estado.tipo === 'buscando' && (
                  <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
                )}
                {anuncio}
              </div>
              {estado.tipo === 'erro' && (
                <div className="p-3 text-danger small text-center" role="alert">
                  {estado.texto}
                </div>
              )}
              <div
                id={`${id}-lista`}
                role="listbox"
                aria-label="Resultados"
                className="list-group list-group-flush"
              >
                {estado.tipo === 'resultado' &&
                  estado.dados.grupos.map((g) =>
                    g.itens.length === 0 ? null : (
                      <div key={g.id} role="group" aria-labelledby={`${id}-grupo-${g.id}`}>
                        <div
                          className="px-3 py-1 small fw-bold text-muted bg-light"
                          id={`${id}-grupo-${g.id}`}
                        >
                          <i className={`bi ${g.icone} me-1`} aria-hidden="true" /> {g.rotulo}
                        </div>
                        {g.itens.map((it) => {
                          indice += 1;
                          const n = indice;
                          return (
                            <Link
                              key={`${g.id}-${it.url}`}
                              id={`${id}-item-${n}`}
                              role="option"
                              aria-selected={n === ativo}
                              to={it.url}
                              tabIndex={-1}
                              className={`list-group-item list-group-item-action search-item py-2${n === ativo ? ' active' : ''}`}
                              onMouseEnter={() => setAtivo(n)}
                              onClick={fechar}
                            >
                              <div className="fw-semibold text-break">
                                {destacar(it.titulo, termoMarcado)}
                              </div>
                              <small className="rh-busca-sub text-break">
                                {destacar(it.subtitulo, termoMarcado)}
                              </small>
                            </Link>
                          );
                        })}
                      </div>
                    ),
                  )}
              </div>
            </div>
            <div className="modal-footer py-2">
              <small className="text-muted">
                Atalhos: <kbd>Ctrl</kbd>+<kbd>K</kbd> para abrir, <kbd>Esc</kbd> para fechar,{' '}
                <kbd>&uarr;</kbd>/<kbd>&darr;</kbd> + <kbd>Enter</kbd> para navegar.
              </small>
            </div>
          </div>
        </div>
      </div>
      <div className="modal-backdrop fade show" />
    </div>,
    document.body,
  );
}
