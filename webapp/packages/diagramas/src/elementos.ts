/**
 * As formas do diagrama como árvore de elementos — a mesma árvore vira o
 * SVG em texto do servidor (svg.ts, byte a byte igual ao plan_diagram_svg do
 * PHP) e os elementos SVG do navegador (editor, visualização, impressão,
 * PNG). É o "um código só" de docs/porte-planejamento.md, §5: o navegador não
 * tem uma cópia própria das formas, dos textos nem das setas.
 *
 * Cada elemento guarda os atributos na ordem em que o PHP os escreve; os
 * valores são texto cru (o escape XML é da serialização, svg.ts).
 */
import { md5, serializePhp } from './serializar';
import {
  caixaTexto,
  contorno,
  estiloNo,
  larguraTexto,
  pontoMedio,
  pontosAresta,
  quebrarTexto,
  type Ponto,
} from './geometria';
import { PERFIL_PADRAO, numberFormatPhp, rtrimPhp, trimPhp, type PerfilPhp } from './php';
import { deJs, type ValorPhp } from './valor';
import { corDiagrama, validarDiagrama, type Aresta, type Diagrama, type No } from './validar';

/** Um elemento SVG: atributos em ordem e, opcionalmente, filhos ou um texto. */
export interface Elemento {
  tag: string;
  attrs: [string, string][];
  filhos?: Elemento[];
  /** Conteúdo de texto (um <tspan>); cru, sem escape. */
  texto?: string;
}

const el = (tag: string, attrs: [string, string][], filhos?: Elemento[]): Elemento =>
  filhos ? { tag, attrs, filhos } : { tag, attrs };

/** plan_diagram_f: até 2 casas, sem zeros à direita, "-0" → "0". */
export function numeroSvg(v: number, perfil: PerfilPhp = PERFIL_PADRAO): string {
  const s = rtrimPhp(rtrimPhp(numberFormatPhp(v, 2, perfil), '0'), '.');
  return s === '-0' ? '0' : s;
}

type Formatar = (v: number) => string;

/** O corpo (a forma) de um nó, sem o texto (plan_diagram_shape). */
export function formaDoNo(n: No, f: Formatar): Elemento[] {
  const { x, y, w, h } = n;
  const st = estiloNo(n);
  const sty: [string, string][] = [
    ['fill', st.fill],
    ['stroke', st.stroke],
    ['stroke-width', f(st.strokeWidth)],
  ];
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (n.type) {
    case 'start':
    case 'end':
      return [
        el('rect', [['x', f(x)], ['y', f(y)], ['width', f(w)], ['height', f(h)], ['rx', f(h / 2)], ...sty]),
      ];
    case 'decision':
      return [
        el('polygon', [
          ['points', `${f(cx)},${f(y)} ${f(x + w)},${f(cy)} ${f(cx)},${f(y + h)} ${f(x)},${f(cy)}`],
          ['stroke-linejoin', 'round'],
          ...sty,
        ]),
      ];
    case 'io': {
      const o = Math.min(w * 0.2, 30);
      return [
        el('polygon', [
          [
            'points',
            `${f(x + o)},${f(y)} ${f(x + w)},${f(y)} ${f(x + w - o)},${f(y + h)} ${f(x)},${f(y + h)}`,
          ],
          ['stroke-linejoin', 'round'],
          ...sty,
        ]),
      ];
    }
    case 'document': {
      const a = Math.min(12, h * 0.18);
      const d =
        `M${f(x)},${f(y)} L${f(x + w)},${f(y)} L${f(x + w)},${f(y + h - a)} ` +
        `C${f(x + w * 0.7)},${f(y + h - 3 * a)} ${f(x + w * 0.3)},${f(y + h + a)} ${f(x)},${f(y + h - a)} Z`;
      return [el('path', [['d', d], ['stroke-linejoin', 'round'], ...sty])];
    }
    case 'database': {
      const ry = Math.min(14, h * 0.16);
      const rx = w / 2;
      const d =
        `M${f(x)},${f(y + ry)} A${f(rx)},${f(ry)} 0 0 1 ${f(x + w)},${f(y + ry)} L${f(x + w)},${f(y + h - ry)} ` +
        `A${f(rx)},${f(ry)} 0 0 1 ${f(x)},${f(y + h - ry)} Z`;
      return [
        el('path', [['d', d], ...sty]),
        el('ellipse', [['cx', f(cx)], ['cy', f(y + ry)], ['rx', f(rx)], ['ry', f(ry)], ...sty]),
      ];
    }
    case 'subprocess': {
      const linha = (lx: number): Elemento =>
        el('line', [
          ['x1', f(lx)],
          ['y1', f(y)],
          ['x2', f(lx)],
          ['y2', f(y + h)],
          ['stroke', st.stroke],
          ['stroke-width', f(st.strokeWidth)],
        ]);
      return [
        el('rect', [['x', f(x)], ['y', f(y)], ['width', f(w)], ['height', f(h)], ['rx', '4'], ...sty]),
        linha(x + 10),
        linha(x + w - 10),
      ];
    }
    case 'note': {
      const fo = 16;
      return [
        el('polygon', [
          [
            'points',
            `${f(x)},${f(y)} ${f(x + w - fo)},${f(y)} ${f(x + w)},${f(y + fo)} ${f(x + w)},${f(y + h)} ${f(x)},${f(y + h)}`,
          ],
          ['stroke-linejoin', 'round'],
          ...sty,
        ]),
        el('polygon', [
          ['points', `${f(x + w - fo)},${f(y)} ${f(x + w - fo)},${f(y + fo)} ${f(x + w)},${f(y + fo)}`],
          ['fill', st.stroke],
          ['fill-opacity', '0.35'],
          ['stroke', st.stroke],
          ['stroke-width', '1'],
        ]),
      ];
    }
    case 'text':
      return [];
    case 'lane': {
      const faixa: [string, string][] = [
        ['fill', st.stroke],
        ['fill-opacity', '0.14'],
        ['stroke', st.stroke],
        ['stroke-width', f(st.strokeWidth)],
      ];
      const out = [el('rect', [['x', f(x)], ['y', f(y)], ['width', f(w)], ['height', f(h)], ...sty])];
      if (w >= h * 1.5)
        out.push(el('rect', [['x', f(x)], ['y', f(y)], ['width', '36'], ['height', f(h)], ...faixa]));
      else out.push(el('rect', [['x', f(x)], ['y', f(y)], ['width', f(w)], ['height', '36'], ...faixa]));
      return out;
    }
    case 'circle':
      return [el('ellipse', [['cx', f(cx)], ['cy', f(cy)], ['rx', f(w / 2)], ['ry', f(h / 2)], ...sty])];
    case 'actor': {
      const r = Math.min(w, h) * 0.14;
      const hy = y + r + 2;
      const pescoco = y + 2 * r + 2;
      const quadril = y + h * 0.55;
      const braco = pescoco + h * 0.12;
      const ls: [string, string][] = [
        ['stroke', st.stroke],
        ['stroke-width', f(st.strokeWidth)],
        ['stroke-linecap', 'round'],
        ['fill', 'none'],
      ];
      const linha = (x1: number, y1: number, x2: number, y2: number): Elemento =>
        el('line', [['x1', f(x1)], ['y1', f(y1)], ['x2', f(x2)], ['y2', f(y2)], ...ls]);
      return [
        el('circle', [['cx', f(cx)], ['cy', f(hy)], ['r', f(r)], ...sty]),
        linha(cx, pescoco, cx, quadril),
        linha(cx - w * 0.25, braco, cx + w * 0.25, braco),
        linha(cx, quadril, cx - w * 0.2, y + h * 0.75),
        linha(cx, quadril, cx + w * 0.2, y + h * 0.75),
      ];
    }
    default:
      return [el('rect', [['x', f(x)], ['y', f(y)], ['width', f(w)], ['height', f(h)], ['rx', '6'], ...sty])];
  }
}

const tspan = (x: string, y: string, texto: string): Elemento => ({
  tag: 'tspan',
  attrs: [
    ['x', x],
    ['y', y],
  ],
  texto,
});

/**
 * Quantas linhas (`<tspan>`) o texto do nó vira no desenho — a mesma quebra e a
 * mesma largura de textoDoNo, sem montar os elementos (o piso da miniatura).
 */
export function linhasDoNo(n: No, perfil: PerfilPhp = PERFIL_PADRAO): number {
  const texto = n.text ?? '';
  if (trimPhp(texto) === '') return 0;
  const fs = estiloNo(n).fontSize;
  if (n.type === 'lane') {
    const largura = n.w >= n.h * 1.5 ? n.h - 16 : n.w - 16;
    return quebrarTexto(texto, largura, fs, perfil).length;
  }
  return quebrarTexto(texto, caixaTexto(n)[2], fs, perfil).length;
}

/** O texto de um nó (plan_diagram_node_text); null quando não há texto. */
export function textoDoNo(n: No, f: Formatar, perfil: PerfilPhp = PERFIL_PADRAO): Elemento | null {
  const st = estiloNo(n);
  const fs = st.fontSize;
  const attrs: [string, string][] = [
    ['fill', st.color],
    ['font-size', f(fs)],
  ];
  if (st.bold) attrs.push(['font-weight', '600']);
  const texto = n.text ?? '';
  if (trimPhp(texto) === '') return null;
  if (n.type === 'lane') {
    const { x, y, w, h } = n;
    const lh = fs * 1.25;
    if (w >= h * 1.5) {
      const linhas = quebrarTexto(texto, h - 16, fs, perfil);
      const cx = x + 18;
      const cy = y + h / 2;
      const inicio = cy - ((linhas.length - 1) * lh) / 2;
      return el(
        'text',
        [
          ['text-anchor', 'middle'],
          ['dominant-baseline', 'central'],
          ...attrs,
          ['transform', `rotate(-90 ${f(cx)} ${f(cy)})`],
        ],
        linhas.map((ln, i) => tspan(f(cx), f(inicio + i * lh), ln)),
      );
    }
    const linhas = quebrarTexto(texto, w - 16, fs, perfil);
    const cx = x + w / 2;
    const inicio = y + 18 - ((linhas.length - 1) * lh) / 2;
    return el(
      'text',
      [['text-anchor', 'middle'], ['dominant-baseline', 'central'], ...attrs],
      linhas.map((ln, i) => tspan(f(cx), f(inicio + i * lh), ln)),
    );
  }
  const [tx, ty, tw, th, alinhamento, vertical] = caixaTexto(n);
  const linhas = quebrarTexto(texto, tw, fs, perfil);
  const lh = fs * 1.25;
  const ancora = alinhamento === 'left' ? 'start' : alinhamento === 'right' ? 'end' : 'middle';
  const ax = alinhamento === 'left' ? tx : alinhamento === 'right' ? tx + tw : tx + tw / 2;
  const inicio = vertical === 'top' ? ty + lh / 2 : ty + th / 2 - ((linhas.length - 1) * lh) / 2;
  return el(
    'text',
    [['text-anchor', ancora], ['dominant-baseline', 'central'], ...attrs],
    linhas.map((ln, i) => tspan(f(ax), f(inicio + i * lh), ln === '' ? ' ' : ln)),
  );
}

/** O grupo de um nó: `<g class="pd-node" data-id data-type>` com a forma e o texto. */
export function grupoDoNo(n: No, f: Formatar, perfil: PerfilPhp = PERFIL_PADRAO): Elemento {
  const texto = textoDoNo(n, f, perfil);
  return el(
    'g',
    [
      ['class', 'pd-node'],
      ['data-id', n.id],
      ['data-type', n.type],
    ],
    texto ? [...formaDoNo(n, f), texto] : formaDoNo(n, f),
  );
}

/** Cor e id (só os dígitos hexadecimais) do marcador de uma aresta. */
export function corDaAresta(e: Aresta): { cor: string; cid: string } {
  const cor = e.color ?? '#495057';
  return { cor, cid: cor.replace(/[^0-9a-f]/g, '') };
}

/** Os dois marcadores de seta (fim e início) de uma cor. */
export function marcadoresDaCor(pref: string, cor: string): Elemento[] {
  const cid = cor.replace(/[^0-9a-f]/g, '');
  const comum = (lado: 'ae' | 'as', refX: string, d: string): Elemento =>
    el(
      'marker',
      [
        ['id', `${pref}-${lado}-${cid}`],
        ['markerWidth', '11'],
        ['markerHeight', '11'],
        ['refX', refX],
        ['refY', '5.5'],
        ['orient', 'auto'],
        ['markerUnits', 'userSpaceOnUse'],
      ],
      [
        el('path', [
          ['d', d],
          ['fill', cor],
        ]),
      ],
    );
  return [comum('ae', '10', 'M0,0.5 L10,5.5 L0,10.5 Z'), comum('as', '1', 'M11,0.5 L1,5.5 L11,10.5 Z')];
}

/** O caminho "M x,y L x,y …" de uma polilinha. */
export function caminhoDosPontos(pts: Ponto[], f: Formatar): string {
  let caminho = '';
  pts.forEach((p, i) => {
    caminho += `${i === 0 ? 'M' : ' L'}${f(p[0])},${f(p[1])}`;
  });
  return caminho;
}

/**
 * Uma aresta: o caminho com as setas e, com rótulo, o fundo branco e o
 * texto no meio do comprimento. Devolve o grupo e os pontos (o editor desenha
 * a seleção e a área de clique sobre eles).
 */
export function grupoDaAresta(
  e: Aresta,
  de: No,
  para: No,
  pref: string,
  f: Formatar,
  perfil: PerfilPhp = PERFIL_PADRAO,
): { grupo: Elemento; pontos: Ponto[] } {
  const pts = pontosAresta(e, de, para);
  const { cor, cid } = corDaAresta(e);
  const sw = e.width ?? 2;
  const seta = e.arrow ?? 'end';
  const attrs: [string, string][] = [
    ['d', caminhoDosPontos(pts, f)],
    ['fill', 'none'],
    ['stroke', cor],
    ['stroke-width', f(sw)],
    ['stroke-linejoin', 'round'],
  ];
  if ((e.style ?? 'solid') === 'dashed') attrs.push(['stroke-dasharray', `${f(sw * 4)},${f(sw * 3)}`]);
  if (seta === 'end' || seta === 'both') attrs.push(['marker-end', `url(#${pref}-ae-${cid})`]);
  if (seta === 'both') attrs.push(['marker-start', `url(#${pref}-as-${cid})`]);
  const filhos: Elemento[] = [el('path', attrs)];
  // !empty(): o rótulo "0" é vazio para o PHP
  if (e.label && e.label !== '0') {
    const fs = 12.0;
    const lns = quebrarTexto(e.label, 220, fs, perfil);
    const lh = fs * 1.25;
    let mw = 0.0;
    for (const ln of lns) mw = Math.max(mw, larguraTexto(ln, fs, perfil));
    const [mx, my] = pontoMedio(pts);
    const bw = mw + 10;
    const bh = lns.length * lh + 4;
    filhos.push(
      el('rect', [
        ['x', f(mx - bw / 2)],
        ['y', f(my - bh / 2)],
        ['width', f(bw)],
        ['height', f(bh)],
        ['rx', '3'],
        ['fill', '#ffffff'],
        ['fill-opacity', '0.92'],
      ]),
    );
    const inicio = my - ((lns.length - 1) * lh) / 2;
    filhos.push(
      el(
        'text',
        [
          ['text-anchor', 'middle'],
          ['dominant-baseline', 'central'],
          ['font-size', f(fs)],
          ['fill', cor],
        ],
        lns.map((ln, i) => tspan(f(mx), f(inicio + i * lh), ln)),
      ),
    );
  }
  return {
    grupo: el(
      'g',
      [
        ['class', 'pd-edge'],
        ['data-id', e.id],
      ],
      filhos,
    ),
    pontos: pts,
  };
}

export interface OpcoesSvg {
  /** Atributo width; ausente = automático (100% na miniatura, a largura da viewBox senão). */
  width?: string;
  height?: string;
  /** Ajusta ao conteúdo, 100% × 100% e sem links por padrão. */
  thumb?: boolean;
  /** Ajusta a viewBox ao conteúdo. */
  fit?: boolean;
  padding?: number;
  /** <a> nos nós com link (padrão: sim, menos na miniatura). */
  links?: boolean;
  /** Prefixo dos ids dos marcadores. */
  id?: string;
  class?: string;
  bg?: string;
}

/** Documento já validado (objeto JavaScript) ou valor do modelo do PHP. */
function deJsSeNecessario(v: unknown): ValorPhp {
  if (
    v === null ||
    typeof v === 'string' ||
    typeof v === 'boolean' ||
    typeof v === 'number' ||
    (typeof v === 'object' && v !== null && 'mapa' in v)
  ) {
    return v as ValorPhp;
  }
  return deJs(v);
}

/**
 * plan_diagram_svg($data, $opts) como árvore: o <svg> inteiro. `dados` pode
 * ser o documento já normalizado ou qualquer valor (modelo do PHP ou objeto
 * JavaScript): a validação roda de novo, como no PHP.
 */
export function arvoreDoDiagrama(
  dados: unknown,
  opcoes: OpcoesSvg = {},
  perfil: PerfilPhp = PERFIL_PADRAO,
): Elemento {
  const d: Diagrama = validarDiagrama(deJsSeNecessario(dados), perfil);
  const f = (v: number) => numeroSvg(v, perfil);
  const thumb = Boolean(opcoes.thumb);
  const fit = thumb || Boolean(opcoes.fit);
  const pad = opcoes.padding ?? 20;
  let pref = (opcoes.id ?? '').replace(/[^A-Za-z0-9_-]/g, '');
  if (pref === '' || !/^[A-Za-z_]/.test(pref)) {
    pref = `pd${pref}${md5(serializePhp(d)).slice(0, 6)}`;
  }
  const links = opcoes.links ?? !thumb;
  const bg = corDiagrama(opcoes.bg ?? null, d.canvas.bg);

  const bbox = fit ? contorno(d) : null;
  let vx: number;
  let vy: number;
  let vw: number;
  let vh: number;
  if (bbox) {
    vx = bbox[0] - pad;
    vy = bbox[1] - pad;
    vw = Math.max(bbox[2] + 2 * pad, 40);
    vh = Math.max(bbox[3] + 2 * pad, 40);
  } else {
    vx = 0;
    vy = 0;
    vw = d.canvas.w;
    vh = d.canvas.h;
  }
  const width = opcoes.width ?? (thumb ? '100%' : f(vw));
  const height = opcoes.height ?? (thumb ? '100%' : f(vh));

  const porId = new Map<string, No>();
  for (const n of d.nodes) porId.set(n.id, n);

  const cores: string[] = [];
  for (const e of d.edges) {
    const c = e.color ?? '#495057';
    if (!cores.includes(c)) cores.push(c);
  }
  const defs = el(
    'defs',
    [],
    cores.flatMap((c) => marcadoresDaCor(pref, c)),
  );

  const raiz: [string, string][] = [
    ['xmlns', 'http://www.w3.org/2000/svg'],
    ['xmlns:xlink', 'http://www.w3.org/1999/xlink'],
    ['viewBox', `${f(vx)} ${f(vy)} ${f(vw)} ${f(vh)}`],
    ['width', width],
    ['height', height],
    ['preserveAspectRatio', 'xMidYMid meet'],
    ['font-family', "'Segoe UI', Roboto, Helvetica, Arial, sans-serif"],
  ];
  if (opcoes.class !== undefined) raiz.push(['class', opcoes.class]);
  const filhos: Elemento[] = [defs];
  if (bg !== 'none') {
    filhos.push(
      el('rect', [
        ['x', f(vx)],
        ['y', f(vy)],
        ['width', f(vw)],
        ['height', f(vh)],
        ['fill', bg],
      ]),
    );
  }

  const desenharNo = (n: No): Elemento => {
    const g = grupoDoNo(n, f, perfil);
    if (links && n.link) {
      return el(
        'a',
        [
          ['href', n.link],
          ['xlink:href', n.link],
          ['target', '_blank'],
          ['rel', 'noopener'],
        ],
        [g],
      );
    }
    return g;
  };

  const raias: Elemento[] = [];
  for (const n of d.nodes) if (n.type === 'lane') raias.push(desenharNo(n));
  const arestas: Elemento[] = [];
  for (const e of d.edges) {
    const de = porId.get(e.from);
    const para = porId.get(e.to);
    if (!de || !para) continue;
    arestas.push(grupoDaAresta(e, de, para, pref, f, perfil).grupo);
  }
  const nos: Elemento[] = [];
  for (const n of d.nodes) if (n.type !== 'lane') nos.push(desenharNo(n));
  filhos.push(
    el('g', [['class', 'pd-lanes']], raias),
    el('g', [['class', 'pd-edges']], arestas),
    el('g', [['class', 'pd-nodes']], nos),
  );
  return el('svg', raiz, filhos);
}
