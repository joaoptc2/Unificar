/**
 * HTML que o servidor já sanitizou (o corpo do comunicado, gravado pelo
 * sanitizador de Documentos) mostrado na própria tela.
 *
 * Por que não `dangerouslySetInnerHTML`: o editor grava cores e alinhamentos
 * no atributo `style`, e a CSP do app (style-src 'self') recusa o atributo
 * escrito no HTML — cada um viraria uma violação no console e o estilo
 * sumiria. Aqui o HTML é lido num documento inerte (DOMParser, sem scripts
 * nem CSP), o atributo sai e o mesmo estilo volta pelo CSSOM
 * (`style.cssText`), que a CSP não barra — o caminho do editor (quill.ts).
 * O servidor continua sendo a barreira contra script: aqui não se confia
 * no conteúdo, só se evita a recusa do estilo.
 */
import { useEffect, useRef } from 'react';

export function HtmlSanitizado({ html, className }: { html: string; className?: string }) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const destino = caixa.current;
    if (!destino) return;
    const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html');
    // Por segurança extra: nada executável nem ligado a eventos chega à tela.
    doc.querySelectorAll('script, iframe, object, embed, style, link, meta').forEach((n) => n.remove());
    const estilos = new Map<Element, string>();
    doc.body.querySelectorAll('*').forEach((el) => {
      for (const a of Array.from(el.attributes)) {
        if (a.name.toLowerCase().startsWith('on')) el.removeAttribute(a.name);
      }
      const s = el.getAttribute('style');
      if (s !== null) {
        estilos.set(el, s);
        el.removeAttribute('style');
      }
    });
    const nos = Array.from(doc.body.childNodes).map((n) => document.importNode(n, true));
    destino.replaceChildren(...nos);
    // Os mesmos elementos, na mesma ordem: reaplica o estilo pelo CSSOM.
    const vivos = destino.querySelectorAll('*');
    const originais = Array.from(doc.body.querySelectorAll('*'));
    vivos.forEach((el, i) => {
      const s = estilos.get(originais[i]!);
      if (s && el instanceof HTMLElement) el.style.cssText = s;
    });
    return () => destino.replaceChildren();
  }, [html]);
  return <div ref={caixa} className={className} />;
}
