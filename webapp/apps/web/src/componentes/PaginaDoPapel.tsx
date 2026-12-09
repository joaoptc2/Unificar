/**
 * Tela do papel timbrado: a barra de ações (a .intra-toolbar do
 * DocLayout::renderHtml) e, abaixo, o documento num <iframe> servido pela
 * API com CSP própria (docs/piloto-intranet.md, §3.4 e D7). A barra fica
 * aqui, e não dentro do papel, porque a CSP do app não aceita os onclick
 * embutidos do PHP; o visual e as ações são os mesmos.
 *
 * "Salvar em PDF / Imprimir" chama print() do iframe: o navegador imprime
 * o documento com o @page dele, depois de o script do papel ter rodado
 * (cabeçalho/rodapé promovidos, R65). Ctrl+P nesta tela faz o mesmo — sem
 * isso, sairia a moldura com o papel cortado. Pelo menu do navegador (que o
 * JavaScript não intercepta), a moldura impressa é só um aviso que manda
 * usar o botão (web-16): nunca um documento truncado. A autoimpressão
 * (page=print e &pdf=1) espera 400 ms depois do load, como o PHP (R54).
 */
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { classeDoCorpo } from '../marca';

export function PaginaDoPapel({
  src,
  titulo,
  autoImprimir = false,
  barra,
}: {
  src: string;
  /** Nome acessível do quadro do documento. */
  titulo: string;
  autoImprimir?: boolean;
  barra: (imprimir: () => void) => ReactNode;
}) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const jaImprimiu = useRef(false);

  useEffect(() => {
    classeDoCorpo('papel-corpo');
  }, []);

  const imprimir = useCallback(() => {
    const janela = quadro.current?.contentWindow;
    if (!janela) return;
    janela.focus();
    janela.print();
  }, []);

  // Ctrl+P na moldura ou dentro do papel (depois de um clique no documento,
  // o foco fica no iframe) imprime o papel.
  const teclado = useCallback(
    (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        imprimir();
      }
    },
    [imprimir],
  );

  useEffect(() => {
    window.addEventListener('keydown', teclado);
    return () => window.removeEventListener('keydown', teclado);
  }, [teclado]);

  function carregou() {
    // A cada carga do papel (o iframe é da mesma origem).
    quadro.current?.contentWindow?.addEventListener('keydown', teclado);
    if (!autoImprimir || jaImprimiu.current) return;
    jaImprimiu.current = true;
    setTimeout(imprimir, 400);
  }

  return (
    <div className="papel-tela">
      <div className="intra-toolbar" role="toolbar" aria-label="Ações do documento">
        {barra(imprimir)}
      </div>
      <iframe ref={quadro} className="papel-quadro" src={src} title={titulo} onLoad={carregou} />
      <div className="papel-aviso-impressao" data-teste="aviso-impressao">
        <p>
          <strong>
            Para imprimir ou salvar em PDF este documento, use o botão “Salvar em PDF / Imprimir” da barra do
            documento
          </strong>{' '}
          (ou Ctrl+P na tela do documento).
        </p>
        <p>Pelo menu do navegador sai só esta moldura: o documento ficaria cortado na primeira folha.</p>
      </div>
    </div>
  );
}

/** O ".spacer" da barra do PHP. */
export function Espaco() {
  return <span className="spacer" />;
}
