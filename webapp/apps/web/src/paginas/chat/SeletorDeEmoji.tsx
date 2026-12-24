/**
 * Seletor de emoji do chat (#emojiPicker do chat/index.php): a busca, os 40
 * emojis do PHP com as mesmas palavras e os emojis personalizados. Serve ao
 * compositor (insere no texto) e às reações (reage à mensagem). Esc fecha e
 * devolve o foco a quem abriu; clique fora fecha.
 */
import { useEffect, useRef, useState } from 'react';

/** A lista do chat/index.php, na mesma ordem. */
export const EMOJIS_DO_CHAT: readonly (readonly [string, string])[] = [
  ['👍', 'joinha positivo'],
  ['👎', 'negativo'],
  ['❤️', 'coracao amor'],
  ['😂', 'riso'],
  ['😮', 'surpresa'],
  ['😢', 'triste'],
  ['🎉', 'festa comemorar'],
  ['🚀', 'foguete'],
  ['👀', 'olhos'],
  ['✅', 'check ok feito'],
  ['❌', 'erro nao'],
  ['🔥', 'fogo'],
  ['💯', 'cem'],
  ['🙏', 'obrigado'],
  ['👏', 'palmas'],
  ['💪', 'forca'],
  ['🤔', 'pensando'],
  ['😍', 'apaixonado'],
  ['🎯', 'alvo'],
  ['⚡', 'raio'],
  ['📌', 'pin'],
  ['💡', 'ideia'],
  ['📎', 'clipe'],
  ['🔔', 'sino'],
  ['⏰', 'relogio'],
  ['📅', 'calendario'],
  ['✨', 'brilho'],
  ['🌟', 'estrela'],
  ['😀', 'sorriso'],
  ['😅', 'suor'],
  ['😉', 'piscar'],
  ['😎', 'oculos'],
  ['🙌', 'maos'],
  ['🤝', 'aperto de mao'],
  ['☕', 'cafe'],
  ['🍕', 'pizza'],
  ['🎂', 'bolo aniversario'],
  ['🏆', 'trofeu'],
  ['📣', 'megafone'],
  ['🛠️', 'ferramentas'],
];

export function SeletorDeEmoji({
  emojis,
  escolher,
  fechar,
  paraReacao,
}: {
  emojis: readonly { nome: string; url: string | null }[];
  escolher: (emoji: string) => void;
  fechar: () => void;
  paraReacao: boolean;
}) {
  const [busca, setBusca] = useState('');
  const caixa = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const aoFechar = useRef(fechar);
  useEffect(() => {
    aoFechar.current = fechar;
  }, [fechar]);

  useEffect(() => {
    const anterior = document.activeElement;
    campo.current?.focus();
    function tecla(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        aoFechar.current();
      }
    }
    function fora(e: PointerEvent) {
      const alvo = e.target as Element;
      if (caixa.current?.contains(alvo)) return;
      if (alvo.closest?.('[data-abre-emoji]')) return;
      aoFechar.current();
    }
    document.addEventListener('keydown', tecla);
    document.addEventListener('pointerdown', fora);
    return () => {
      document.removeEventListener('keydown', tecla);
      document.removeEventListener('pointerdown', fora);
      if (anterior instanceof HTMLElement && document.contains(anterior)) anterior.focus();
    };
  }, []);

  const q = busca.trim().toLowerCase();
  const casa = (palavras: string, emoji: string) =>
    q === '' || `${palavras} ${emoji}`.toLowerCase().includes(q);

  return (
    <div
      ref={caixa}
      className={`emoji-picker${paraReacao ? ' for-reaction' : ''}`}
      role="dialog"
      aria-label={paraReacao ? 'Reagir com emoji' : 'Inserir emoji'}
    >
      <div className="emoji-picker-header">
        <input
          ref={campo}
          type="text"
          className="form-control form-control-sm"
          placeholder="Buscar emoji..."
          aria-label="Buscar emoji"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      </div>
      <div className="emoji-picker-body">
        {EMOJIS_DO_CHAT.filter(([e, p]) => casa(p, e)).map(([e, p]) => (
          <button
            key={e}
            type="button"
            className="emoji-item"
            title={p}
            aria-label={`${e} ${p}`}
            onClick={() => escolher(e)}
          >
            {e}
          </button>
        ))}
        {emojis
          .filter((x) => x.url && casa(x.nome, `:${x.nome}:`))
          .map((x) => (
            <button
              key={`:${x.nome}:`}
              type="button"
              className="emoji-item emoji-custom"
              title={`:${x.nome}:`}
              onClick={() => escolher(`:${x.nome}:`)}
            >
              <img src={x.url!} alt={`:${x.nome}:`} className="custom-emoji-img" />
            </button>
          ))}
      </div>
    </div>
  );
}
