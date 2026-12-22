/**
 * O SVG estático do diagrama — plan_diagram_svg e as primitivas de
 * modules/planejamento/lib/diagram.php (PL123, PL124), texto igual byte a
 * byte ao do PHP para a mesma entrada e o mesmo PHP (os números passam pelo
 * number_format do perfil: o 8.3 e o 8.4 arredondam diferente nas bordas).
 * O documento é validado de novo aqui, como no PHP.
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
} from './geometria';
import { PERFIL_PADRAO, numberFormatPhp, rtrimPhp, trimPhp, type PerfilPhp } from './php';
import { deJs, type ValorPhp } from './valor';
import { corDiagrama, validarDiagrama, type Diagrama, type No } from './validar';

/** htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8'). */
export function xml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&apos;',
  );
}

/** plan_diagram_f: até 2 casas, sem zeros à direita, "-0" → "0". */
export function numeroSvg(v: number, perfil: PerfilPhp = PERFIL_PADRAO): string {
  const s = rtrimPhp(rtrimPhp(numberFormatPhp(v, 2, perfil), '0'), '.');
  return s === '-0' ? '0' : s;
}

function corpoDoNo(n: No, f: (v: number) => string): string {
  const { x, y, w, h } = n;
  const st = estiloNo(n);
  const sty = `fill="${xml(st.fill)}" stroke="${xml(st.stroke)}" stroke-width="${f(st.strokeWidth)}"`;
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (n.type) {
    case 'start':
    case 'end':
      return `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(h / 2)}" ${sty}/>`;
    case 'decision':
      return `<polygon points="${f(cx)},${f(y)} ${f(x + w)},${f(cy)} ${f(cx)},${f(y + h)} ${f(x)},${f(cy)}" stroke-linejoin="round" ${sty}/>`;
    case 'io': {
      const o = Math.min(w * 0.2, 30);
      return `<polygon points="${f(x + o)},${f(y)} ${f(x + w)},${f(y)} ${f(x + w - o)},${f(y + h)} ${f(x)},${f(y + h)}" stroke-linejoin="round" ${sty}/>`;
    }
    case 'document': {
      const a = Math.min(12, h * 0.18);
      const d =
        `M${f(x)},${f(y)} L${f(x + w)},${f(y)} L${f(x + w)},${f(y + h - a)} ` +
        `C${f(x + w * 0.7)},${f(y + h - 3 * a)} ${f(x + w * 0.3)},${f(y + h + a)} ${f(x)},${f(y + h - a)} Z`;
      return `<path d="${d}" stroke-linejoin="round" ${sty}/>`;
    }
    case 'database': {
      const ry = Math.min(14, h * 0.16);
      const rx = w / 2;
      const d =
        `M${f(x)},${f(y + ry)} A${f(rx)},${f(ry)} 0 0 1 ${f(x + w)},${f(y + ry)} L${f(x + w)},${f(y + h - ry)} ` +
        `A${f(rx)},${f(ry)} 0 0 1 ${f(x)},${f(y + h - ry)} Z`;
      return `<path d="${d}" ${sty}/><ellipse cx="${f(cx)}" cy="${f(y + ry)}" rx="${f(rx)}" ry="${f(ry)}" ${sty}/>`;
    }
    case 'subprocess':
      return (
        `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="4" ${sty}/>` +
        `<line x1="${f(x + 10)}" y1="${f(y)}" x2="${f(x + 10)}" y2="${f(y + h)}" stroke="${xml(st.stroke)}" stroke-width="${f(st.strokeWidth)}"/>` +
        `<line x1="${f(x + w - 10)}" y1="${f(y)}" x2="${f(x + w - 10)}" y2="${f(y + h)}" stroke="${xml(st.stroke)}" stroke-width="${f(st.strokeWidth)}"/>`
      );
    case 'note': {
      const fo = 16;
      return (
        `<polygon points="${f(x)},${f(y)} ${f(x + w - fo)},${f(y)} ${f(x + w)},${f(y + fo)} ${f(x + w)},${f(y + h)} ${f(x)},${f(y + h)}" stroke-linejoin="round" ${sty}/>` +
        `<polygon points="${f(x + w - fo)},${f(y)} ${f(x + w - fo)},${f(y + fo)} ${f(x + w)},${f(y + fo)}" fill="${xml(st.stroke)}" fill-opacity="0.35" stroke="${xml(st.stroke)}" stroke-width="1"/>`
      );
    }
    case 'text':
      return '';
    case 'lane': {
      const faixa = `fill="${xml(st.stroke)}" fill-opacity="0.14" stroke="${xml(st.stroke)}" stroke-width="${f(st.strokeWidth)}"`;
      let out = `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" ${sty}/>`;
      if (w >= h * 1.5) out += `<rect x="${f(x)}" y="${f(y)}" width="36" height="${f(h)}" ${faixa}/>`;
      else out += `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="36" ${faixa}/>`;
      return out;
    }
    case 'circle':
      return `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(w / 2)}" ry="${f(h / 2)}" ${sty}/>`;
    case 'actor': {
      const r = Math.min(w, h) * 0.14;
      const hy = y + r + 2;
      const pescoco = y + 2 * r + 2;
      const quadril = y + h * 0.55;
      const braco = pescoco + h * 0.12;
      const ls = `stroke="${xml(st.stroke)}" stroke-width="${f(st.strokeWidth)}" stroke-linecap="round" fill="none"`;
      return (
        `<circle cx="${f(cx)}" cy="${f(hy)}" r="${f(r)}" ${sty}/>` +
        `<line x1="${f(cx)}" y1="${f(pescoco)}" x2="${f(cx)}" y2="${f(quadril)}" ${ls}/>` +
        `<line x1="${f(cx - w * 0.25)}" y1="${f(braco)}" x2="${f(cx + w * 0.25)}" y2="${f(braco)}" ${ls}/>` +
        `<line x1="${f(cx)}" y1="${f(quadril)}" x2="${f(cx - w * 0.2)}" y2="${f(y + h * 0.75)}" ${ls}/>` +
        `<line x1="${f(cx)}" y1="${f(quadril)}" x2="${f(cx + w * 0.2)}" y2="${f(y + h * 0.75)}" ${ls}/>`
      );
    }
    default:
      return `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="6" ${sty}/>`;
  }
}

function textoDoNo(n: No, f: (v: number) => string, perfil: PerfilPhp): string {
  const st = estiloNo(n);
  const fs = st.fontSize;
  const attrs = `fill="${xml(st.color)}" font-size="${f(fs)}"${st.bold ? ' font-weight="600"' : ''}`;
  const texto = n.text ?? '';
  if (trimPhp(texto) === '') return '';
  if (n.type === 'lane') {
    const { x, y, w, h } = n;
    const lh = fs * 1.25;
    if (w >= h * 1.5) {
      const linhas = quebrarTexto(texto, h - 16, fs, perfil);
      const cx = x + 18;
      const cy = y + h / 2;
      let out = `<text text-anchor="middle" dominant-baseline="central" ${attrs} transform="rotate(-90 ${f(cx)} ${f(cy)})">`;
      const inicio = cy - ((linhas.length - 1) * lh) / 2;
      linhas.forEach((ln, i) => {
        out += `<tspan x="${f(cx)}" y="${f(inicio + i * lh)}">${xml(ln)}</tspan>`;
      });
      return `${out}</text>`;
    }
    const linhas = quebrarTexto(texto, w - 16, fs, perfil);
    const cx = x + w / 2;
    let out = `<text text-anchor="middle" dominant-baseline="central" ${attrs}>`;
    const inicio = y + 18 - ((linhas.length - 1) * lh) / 2;
    linhas.forEach((ln, i) => {
      out += `<tspan x="${f(cx)}" y="${f(inicio + i * lh)}">${xml(ln)}</tspan>`;
    });
    return `${out}</text>`;
  }
  const [tx, ty, tw, th, alinhamento, vertical] = caixaTexto(n);
  const linhas = quebrarTexto(texto, tw, fs, perfil);
  const lh = fs * 1.25;
  const ancora = alinhamento === 'left' ? 'start' : alinhamento === 'right' ? 'end' : 'middle';
  const ax = alinhamento === 'left' ? tx : alinhamento === 'right' ? tx + tw : tx + tw / 2;
  const inicio = vertical === 'top' ? ty + lh / 2 : ty + th / 2 - ((linhas.length - 1) * lh) / 2;
  let out = `<text text-anchor="${ancora}" dominant-baseline="central" ${attrs}>`;
  linhas.forEach((ln, i) => {
    out += `<tspan x="${f(ax)}" y="${f(inicio + i * lh)}">${ln === '' ? ' ' : xml(ln)}</tspan>`;
  });
  return `${out}</text>`;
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

/**
 * plan_diagram_svg($data, $opts). `dados` pode ser o documento já
 * normalizado ou qualquer valor (modelo do PHP ou objeto JavaScript): a
 * validação roda de novo, como no PHP.
 */
export function svgDoDiagrama(
  dados: unknown,
  opcoes: OpcoesSvg = {},
  perfil: PerfilPhp = PERFIL_PADRAO,
): string {
  const d = validarDiagrama(deJsSeNecessario(dados), perfil);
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
  let defs = '<defs>';
  for (const c of cores) {
    const cid = c.replace(/[^0-9a-f]/g, '');
    const col = xml(c);
    defs += `<marker id="${pref}-ae-${cid}" markerWidth="11" markerHeight="11" refX="10" refY="5.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0.5 L10,5.5 L0,10.5 Z" fill="${col}"/></marker>`;
    defs += `<marker id="${pref}-as-${cid}" markerWidth="11" markerHeight="11" refX="1" refY="5.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M11,0.5 L1,5.5 L11,10.5 Z" fill="${col}"/></marker>`;
  }
  defs += '</defs>';

  const classe = opcoes.class !== undefined ? ` class="${xml(opcoes.class)}"` : '';
  let svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `viewBox="${f(vx)} ${f(vy)} ${f(vw)} ${f(vh)}" width="${xml(width)}" height="${xml(height)}" ` +
    `preserveAspectRatio="xMidYMid meet" font-family="'Segoe UI', Roboto, Helvetica, Arial, sans-serif"${classe}>`;
  svg += defs;
  if (bg !== 'none')
    svg += `<rect x="${f(vx)}" y="${f(vy)}" width="${f(vw)}" height="${f(vh)}" fill="${xml(bg)}"/>`;

  const desenharNo = (n: No): string => {
    const g = `<g class="pd-node" data-id="${xml(n.id)}" data-type="${xml(n.type)}">${corpoDoNo(n, f)}${textoDoNo(n, f, perfil)}</g>`;
    if (links && n.link) {
      const href = xml(n.link);
      return `<a href="${href}" xlink:href="${href}" target="_blank" rel="noopener">${g}</a>`;
    }
    return g;
  };

  svg += '<g class="pd-lanes">';
  for (const n of d.nodes) if (n.type === 'lane') svg += desenharNo(n);
  svg += '</g><g class="pd-edges">';
  for (const e of d.edges) {
    const de = porId.get(e.from);
    const para = porId.get(e.to);
    if (!de || !para) continue;
    const pts = pontosAresta(e, de, para);
    const cor = e.color ?? '#495057';
    const cid = cor.replace(/[^0-9a-f]/g, '');
    const sw = e.width ?? 2;
    let caminho = '';
    pts.forEach((p, i) => {
      caminho += `${i === 0 ? 'M' : ' L'}${f(p[0])},${f(p[1])}`;
    });
    const seta = e.arrow ?? 'end';
    let attrs = `fill="none" stroke="${xml(cor)}" stroke-width="${f(sw)}" stroke-linejoin="round"`;
    if ((e.style ?? 'solid') === 'dashed') attrs += ` stroke-dasharray="${f(sw * 4)},${f(sw * 3)}"`;
    if (seta === 'end' || seta === 'both') attrs += ` marker-end="url(#${pref}-ae-${cid})"`;
    if (seta === 'both') attrs += ` marker-start="url(#${pref}-as-${cid})"`;
    svg += `<g class="pd-edge" data-id="${xml(e.id)}"><path d="${caminho}" ${attrs}/>`;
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
      svg += `<rect x="${f(mx - bw / 2)}" y="${f(my - bh / 2)}" width="${f(bw)}" height="${f(bh)}" rx="3" fill="#ffffff" fill-opacity="0.92"/>`;
      svg += `<text text-anchor="middle" dominant-baseline="central" font-size="${f(fs)}" fill="${xml(cor)}">`;
      const inicio = my - ((lns.length - 1) * lh) / 2;
      lns.forEach((ln, i) => {
        svg += `<tspan x="${f(mx)}" y="${f(inicio + i * lh)}">${xml(ln)}</tspan>`;
      });
      svg += '</text>';
    }
    svg += '</g>';
  }
  svg += '</g><g class="pd-nodes">';
  for (const n of d.nodes) if (n.type !== 'lane') svg += desenharNo(n);
  svg += '</g></svg>';
  return svg;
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

/** O limite da miniatura gravada (PDG_THUMB_MAX_BYTES): acima disso, nenhuma. */
export const MINIATURA_MAX_BYTES = 262144;

/** pdg_thumb: miniatura (100% × 100%, sem links, prefixo pdt{id}) ou null acima de 256 KB. */
export function miniaturaDoDiagrama(
  dados: Diagrama,
  id: number,
  perfil: PerfilPhp = PERFIL_PADRAO,
): string | null {
  const svg = svgDoDiagrama(dados, { thumb: true, links: false, id: `pdt${id}` }, perfil);
  return new TextEncoder().encode(svg).length > MINIATURA_MAX_BYTES ? null : svg;
}
