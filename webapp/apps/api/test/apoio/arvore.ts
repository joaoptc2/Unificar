/**
 * Árvore em JSON para o diferencial da caminhada do sanitizador (consulta
 * htmlWalk do harness): o mesmo formato dos dois lados.
 */
import type { DefaultTreeAdapterTypes as T } from 'parse5';

export type NoJson =
  { t: 'e'; n: string; a: [string, string][]; c: NoJson[] } | { t: 'x'; v: string } | { t: 'c'; v: string };

/** Exporta os filhos de um nó do parse5, juntando textos vizinhos. */
export function exportarArvore(pai: T.ParentNode): NoJson[] {
  const r: NoJson[] = [];
  for (const n of pai.childNodes) {
    if ('tagName' in n) {
      // <template> do HTML guarda os filhos em content; o do SVG, não.
      const filhos = (n as Partial<T.Template>).content ?? n;
      r.push({ t: 'e', n: n.tagName, a: n.attrs.map((a) => [a.name, a.value]), c: exportarArvore(filhos) });
    } else if (n.nodeName === '#text') {
      const v = n.value;
      const ultimo = r[r.length - 1];
      if (ultimo?.t === 'x') ultimo.v += v;
      else r.push({ t: 'x', v });
    } else if (n.nodeName === '#comment') {
      r.push({ t: 'c', v: n.data });
    }
  }
  return r;
}
