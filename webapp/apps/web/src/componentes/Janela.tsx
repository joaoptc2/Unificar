/**
 * Janela (o modal do Bootstrap das telas do PHP, sem o JavaScript dele):
 * role="dialog" com aria-modal e o título como nome, o foco no primeiro
 * campo ao abrir, Tab preso dentro, Esc ou clique no fundo fecham e o foco
 * volta para quem abriu.
 *
 * web1-04: depois que a pessoa digitou ou escolheu algo dentro da janela, o
 * Esc e o clique no fundo (gestos fáceis de fazer sem querer: um clique fora
 * ao arrastar, o Esc do leitor de código) perguntam antes de fechar e, se a
 * pessoa disser que não, a janela fica aberta com o que foi digitado. Os
 * botões "Fechar" e "Cancelar" continuam fechando direto.
 *
 * Campo com envio próprio dentro da janela (o comentário do cartão do
 * Planejamento, que vai para o servidor no "Comentar" e se esvazia): marcado
 * com `data-rascunho="se-preenchido"`, conta como rascunho só enquanto tiver
 * texto. Enviado, o Esc fecha sem perguntar; escrito e não enviado, pergunta.
 */
import { useEffect, useId, useRef, type ReactNode } from 'react';

export const DESCARTAR_RASCUNHO = 'Descartar o que foi digitado nesta janela?';

/** O que a pessoa mexeu nesta abertura ainda se perderia ao fechar. */
function temRascunho(mexidos: Set<EventTarget>): boolean {
  for (const el of mexidos) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (el.dataset.rascunho === 'se-preenchido') {
        if (el.isConnected && el.value.trim() !== '') return true;
        continue;
      }
    }
    return true;
  }
  return false;
}

export function Janela({
  titulo,
  aberta,
  fechar,
  children,
  tamanho,
  icone,
}: {
  titulo: string;
  aberta: boolean;
  fechar: () => void;
  children: (idTitulo: string) => ReactNode;
  /** O tamanho do modal do PHP ('lg' = modal-lg). */
  tamanho?: 'lg';
  /** O ícone antes do título (bi-...), como nos modais do PHP. */
  icone?: string;
}) {
  const id = useId();
  const caixa = useRef<HTMLDivElement>(null);
  const anterior = useRef<Element | null>(null);
  // Quem usa a janela recria `fechar` a cada render (cada tecla num campo):
  // o efeito abaixo depende só de `aberta`, senão devolveria o foco a quem
  // abriu e o poria de novo no primeiro campo a cada letra digitada.
  const aoFechar = useRef(fechar);
  useEffect(() => {
    aoFechar.current = fechar;
  }, [fechar]);
  /** Os campos em que a pessoa já digitou ou escolheu algo nesta abertura. */
  const mexidos = useRef(new Set<EventTarget>());
  /** Esc e clique no fundo: com rascunho, só fecha se a pessoa confirmar. */
  const fecharPorFora = useRef(() => {
    if (temRascunho(mexidos.current) && !window.confirm(DESCARTAR_RASCUNHO)) return;
    aoFechar.current();
  });

  useEffect(() => {
    if (!aberta) return;
    mexidos.current.clear();
    anterior.current = document.activeElement;
    const el = caixa.current;
    // O primeiro campo do formulário (o "Fechar" do cabeçalho vem antes no DOM).
    const primeiro =
      el?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea') ??
      el?.querySelector<HTMLElement>('button');
    primeiro?.focus();
    function tecla(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        fecharPorFora.current();
        return;
      }
      if (e.key !== 'Tab' || !el) return;
      const focaveis = [
        ...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, select, textarea'),
      ].filter((x) => x.offsetParent !== null);
      const p = focaveis[0];
      const u = focaveis[focaveis.length - 1];
      if (!p || !u) return;
      if (e.shiftKey && document.activeElement === p) {
        e.preventDefault();
        u.focus();
      } else if (!e.shiftKey && document.activeElement === u) {
        e.preventDefault();
        p.focus();
      }
    }
    document.addEventListener('keydown', tecla);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', tecla);
      document.body.classList.remove('modal-open');
      if (anterior.current instanceof HTMLElement) anterior.current.focus();
    };
  }, [aberta]);

  if (!aberta) return null;
  return (
    <>
      <div
        className="modal d-block"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) fecharPorFora.current();
        }}
        onInput={(e) => {
          mexidos.current.add(e.target);
        }}
        onChange={(e) => {
          mexidos.current.add(e.target);
        }}
      >
        <div className={`modal-dialog${tamanho ? ` modal-${tamanho}` : ''}`} ref={caixa}>
          <div className="modal-content">
            <div className="modal-header py-2">
              <h2 className="modal-title fs-5 fw-semibold" id={id}>
                {icone && <i className={`bi ${icone} me-1`} aria-hidden="true" />}
                {titulo}
              </h2>
              <button type="button" className="btn-close" aria-label="Fechar" onClick={fechar} />
            </div>
            {children(id)}
          </div>
        </div>
      </div>
      <div className="modal-backdrop fade show" />
    </>
  );
}
