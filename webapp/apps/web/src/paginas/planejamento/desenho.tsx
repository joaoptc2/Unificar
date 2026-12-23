/**
 * O diagrama no navegador — a árvore de @unificar/diagramas (elementos.ts,
 * a mesma que o servidor escreve como SVG em texto) virando elementos SVG do
 * React. Nenhum HTML é inserido como texto: cada atributo vai pelo DOM.
 *
 * - DesenhoDoDiagrama: o SVG inteiro (visualização, versões, impressão).
 * - elementoReact: um elemento solto (o editor desenha nó a nó).
 * - Miniatura: o SVG do servidor mostrado como imagem (XPL11).
 * - baixarPng / baixarSvg / svgEmTexto: exportações no navegador (PL134, PL141).
 */
import { createElement, type ReactElement, type ReactNode } from 'react';
import {
  arvoreDoDiagrama,
  nomeArquivoNavegador,
  svgDoDiagrama,
  type Elemento,
  type OpcoesSvg,
} from '@unificar/diagramas';
import type { Planejamento } from '@unificar/shared';
import { BASE } from '../../api';

/** 'stroke-width' → 'strokeWidth', 'class' → 'className', 'xlink:href' → 'xlinkHref'. */
function nomeReact(nome: string): string {
  if (nome === 'class') return 'className';
  if (nome === 'xlink:href') return 'xlinkHref';
  if (nome === 'xmlns:xlink') return 'xmlnsXlink';
  if (nome.startsWith('data-')) return nome;
  return nome.replace(/-([a-z])/g, (_, l: string) => l.toUpperCase());
}

/** Troca de atributos na conversão (o href resolvido dos links dos nós, XPL12). */
export type AjusteDeAtributo = (tag: string, nome: string, valor: string) => string | null;

export function elementoReact(e: Elemento, chave?: string | number, ajuste?: AjusteDeAtributo): ReactNode {
  const props: Record<string, unknown> = {};
  if (chave !== undefined) props.key = chave;
  for (const [nome, valor] of e.attrs) {
    const v = ajuste ? ajuste(e.tag, nome, valor) : valor;
    if (v === null) continue;
    props[nomeReact(nome)] = v;
  }
  const filhos =
    e.texto !== undefined ? e.texto : (e.filhos?.map((f, i) => elementoReact(f, i, ajuste)) ?? undefined);
  return createElement(e.tag, props, filhos);
}

/**
 * O href de um link de nó no app (XPL12): os relativos vêm do mapa que a API
 * traduziu (sem tela equivalente → o Início); os absolutos ficam.
 */
export function hrefDoNo(link: string, links: Record<string, string | null>): string {
  if (Object.prototype.hasOwnProperty.call(links, link)) return links[link] ?? `${BASE}/`;
  return link;
}

/** O SVG inteiro do diagrama, com as opções do plan_diagram_svg. */
export function DesenhoDoDiagrama({
  dados,
  opcoes,
  links,
  rotulo,
}: {
  dados: Planejamento.DiagramaV1;
  opcoes: OpcoesSvg;
  /** O mapa de links traduzidos (só na visualização, que mostra os links). */
  links?: Record<string, string | null>;
  rotulo: string;
}) {
  const arvore = arvoreDoDiagrama(dados, opcoes);
  const ajuste: AjusteDeAtributo = (tag, nome, valor) => {
    if (tag === 'svg' && (nome === 'xmlns' || nome === 'xmlns:xlink')) return null;
    if (tag === 'a' && (nome === 'href' || nome === 'xlink:href'))
      return links ? hrefDoNo(valor, links) : valor;
    return valor;
  };
  const raiz = elementoReact(arvore, undefined, ajuste) as ReactElement<Record<string, unknown>>;
  return createElement('svg', { ...raiz.props, role: 'img', 'aria-label': rotulo });
}

/** A miniatura do servidor como imagem (XPL11): nunca entra no HTML. */
export function Miniatura({ svg, rotulo = '' }: { svg: string | null; rotulo?: string }) {
  if (!svg) return null;
  return (
    <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={rotulo} loading="lazy" />
  );
}

/** O SVG do desenho atual em texto (o mesmo do exportar do servidor, ajustado e com links). */
export function svgEmTexto(dados: unknown): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${svgDoDiagrama(dados, { fit: true, links: true, id: 'pd' })}`;
}

function baixar(blob: Blob, nome: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** web1-05: o JSON do desenho que está na tela (não o gravado), para guardar o trabalho no conflito. */
export function baixarJson(dados: unknown, titulo: string): void {
  baixar(
    new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json;charset=utf-8' }),
    nomeArquivoNavegador(titulo, 'json'),
  );
}

/** Baixa o SVG do desenho atual (exportSvg do editor). */
export function baixarSvg(dados: unknown, titulo: string): void {
  baixar(
    new Blob([svgEmTexto(dados)], { type: 'image/svg+xml;charset=utf-8' }),
    nomeArquivoNavegador(titulo, 'svg'),
  );
}

/**
 * PNG no navegador (PL134): escala min(3, max(1, 2400/largura)), fundo
 * branco. A imagem do SVG entra por data: (a CSP do app aceita data: em
 * img-src; blob: não).
 */
export function baixarPng(dados: unknown, titulo: string): Promise<boolean> {
  const svg = svgDoDiagrama(dados, { fit: true, links: false, id: 'pdpng' });
  const vb = /viewBox="([^"]+)"/.exec(svg)?.[1]?.split(' ').map(Number) ?? [0, 0, 800, 600];
  const w = vb[2] ?? 800;
  const h = vb[3] ?? 600;
  const escala = Math.min(3, Math.max(1, 2400 / Math.max(1, w)));
  return new Promise((resolver) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(w * escala);
        canvas.height = Math.round(h * escala);
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolver(false);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          if (blob) baixar(blob, nomeArquivoNavegador(titulo, 'png'));
          resolver(!!blob);
        }, 'image/png');
      } catch {
        resolver(false);
      }
    };
    img.onerror = () => resolver(false);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      svg.replace(/width="[^"]*" height="[^"]*"/, `width="${w}" height="${h}"`),
    )}`;
  });
}
