/**
 * Pré-visualização ao vivo de um formulário de aparência — o PortalPreview do
 * PHP (assets/core/preview.js; docs/porte-aparencia.md AP38, XA6), genérico:
 * a Aparência o usa agora, e o E-mail › Layout (etapa 3) e o RH ›
 * Aniversariantes (etapa 6) vão usar o mesmo.
 *
 * Como no PHP, a amostra é a PÁGINA REAL do app aberta num <iframe> (mesma
 * origem), desenhada em 1280×1000 e reduzida a 56% num quadro de 560 px: numa
 * coluna estreita a página refluiria para o formato de celular. A diferença
 * (XA6): no PHP o formulário era enviado ao servidor por POST a cada pausa;
 * aqui o conteúdo vai por `postMessage` (só para a mesma origem) e a amostra
 * monta as folhas com o módulo único dos Tokens — nada sai da tela, nada é
 * gravado.
 *
 * Protocolo: a amostra avisa que está pronta (`portal:previa-pronta`) e
 * recebe `portal:previa` com o conteúdo; a tela manda de novo a cada mudança,
 * depois de `espera` ms sem mexer (350 ao digitar, 150 numa escolha — o
 * mesmo ritmo do preview.js).
 */
import { useCallback, useEffect, useRef } from 'react';

export const MENSAGEM_PRONTA = 'portal:previa-pronta';
export const MENSAGEM_CONTEUDO = 'portal:previa';

export function PreVisualizacao<T>({
  src,
  titulo,
  conteudo,
  espera,
  atualizacoes = 0,
}: {
  /** A rota da amostra (mesma origem). */
  src: string;
  /** O nome acessível do quadro. */
  titulo: string;
  /** O que a amostra precisa para se desenhar. */
  conteudo: T;
  /** Silêncio antes de mandar (ms). */
  espera: number;
  /** Mudou = manda já (o botão "atualizar"). */
  atualizacoes?: number;
}) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const ultimo = useRef(conteudo);
  useEffect(() => {
    ultimo.current = conteudo;
  }, [conteudo]);

  const enviar = useCallback(() => {
    quadro.current?.contentWindow?.postMessage(
      { tipo: MENSAGEM_CONTEUDO, conteudo: ultimo.current },
      window.location.origin,
    );
  }, []);

  // A amostra carregou (ou recarregou): manda o estado atual.
  useEffect(() => {
    function ouvir(e: MessageEvent) {
      if (e.origin !== window.location.origin || e.source !== quadro.current?.contentWindow) return;
      if ((e.data as { tipo?: unknown } | null)?.tipo === MENSAGEM_PRONTA) enviar();
    }
    window.addEventListener('message', ouvir);
    return () => window.removeEventListener('message', ouvir);
  }, [enviar]);

  useEffect(() => {
    const t = window.setTimeout(enviar, espera);
    return () => window.clearTimeout(t);
  }, [conteudo, espera, enviar]);

  useEffect(() => {
    if (atualizacoes > 0) enviar();
  }, [atualizacoes, enviar]);

  return (
    <div className="portal-previa-quadro">
      <iframe ref={quadro} src={src} title={titulo} tabIndex={-1} />
    </div>
  );
}
