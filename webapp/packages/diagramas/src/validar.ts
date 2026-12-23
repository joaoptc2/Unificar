/**
 * Validação e normalização do JSON v1 — cópia de plan_diagram_validate e das
 * funções de apoio de modules/planejamento/lib/diagram.php (PL113–PL120). A
 * validação nunca recusa: o que é inválido vira o padrão (ids gerados sem
 * colidir com os declarados, números limitados e arredondados com o round
 * do PHP, cores e links seguros, arestas órfãs fora).
 *
 * A entrada está no modelo do PHP (valor.ts): o corpo JSON lido por
 * decodificarJson, o texto gravado no banco ou um objeto do editor passado
 * por deJs. A saída é o documento normalizado (tipos do contrato), na ordem
 * de chaves do PHP — o texto canônico (codificarDiagrama) sai igual ao
 * plan_diagram_encode.
 */
import { codificarJson, decodificarJson, paraTexto } from './json';
import { PERFIL_PADRAO, bytesUtf8, categoriaC, mbSubstr, roundPhp, trimPhp, type PerfilPhp } from './php';
import {
  ArrayPhp,
  ehArray,
  ehEscalar,
  ehNumerico,
  ehString,
  paraArray,
  paraFloat,
  textoEm,
  truncarInt,
  vazio,
  IntGrande,
  type ValorPhp,
} from './valor';

// ---------------------------------------------------------------- formato v1

export const TIPOS_DIAGRAMA = {
  flowchart: 'Fluxograma',
  process_map: 'Mapa de processo',
  diagram: 'Diagrama',
  org_chart: 'Organograma',
  mind_map: 'Mapa mental',
  swot: 'SWOT',
  other: 'Outro',
} as const;

export type TipoNo =
  | 'start'
  | 'end'
  | 'process'
  | 'decision'
  | 'io'
  | 'document'
  | 'database'
  | 'subprocess'
  | 'note'
  | 'text'
  | 'lane'
  | 'circle'
  | 'actor';

/** plan_diagram_node_types(): rótulo, tamanho e cores de cada tipo de nó, na ordem do PHP. */
export const TIPOS_NO: Record<TipoNo, { label: string; w: number; h: number; fill: string; stroke: string }> =
  {
    start: { label: 'Início', w: 160, h: 56, fill: '#e8f5e9', stroke: '#2e7d32' },
    end: { label: 'Fim', w: 160, h: 56, fill: '#ffebee', stroke: '#c62828' },
    process: { label: 'Processo', w: 200, h: 70, fill: '#ffffff', stroke: '#1565c0' },
    decision: { label: 'Decisão', w: 180, h: 110, fill: '#fff8e1', stroke: '#ef6c00' },
    io: { label: 'Entrada / saída', w: 200, h: 70, fill: '#ede7f6', stroke: '#5e35b1' },
    document: { label: 'Documento', w: 200, h: 80, fill: '#ffffff', stroke: '#546e7a' },
    database: { label: 'Banco de dados', w: 160, h: 90, fill: '#e0f2f1', stroke: '#00695c' },
    subprocess: { label: 'Subprocesso', w: 220, h: 70, fill: '#e3f2fd', stroke: '#1565c0' },
    note: { label: 'Nota', w: 200, h: 90, fill: '#fff9c4', stroke: '#f9a825' },
    text: { label: 'Texto', w: 200, h: 40, fill: 'none', stroke: 'none' },
    lane: { label: 'Raia', w: 800, h: 220, fill: '#f8f9fa', stroke: '#adb5bd' },
    circle: { label: 'Conector', w: 60, h: 60, fill: '#ffffff', stroke: '#1565c0' },
    actor: { label: 'Ator', w: 100, h: 120, fill: '#ffffff', stroke: '#37474f' },
  };

export type Lado = 'top' | 'right' | 'bottom' | 'left';
const LADOS: readonly Lado[] = ['top', 'right', 'bottom', 'left'];

export interface Tela {
  w: number;
  h: number;
  grid: number;
  bg: string;
}

export interface No {
  id: string;
  type: TipoNo;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  fill?: string;
  stroke?: string;
  color?: string;
  fontSize?: number;
  bold?: true;
  align?: 'left' | 'center' | 'right';
  strokeWidth?: number;
  link?: string;
}

export interface Aresta {
  id: string;
  from: string;
  to: string;
  label?: string;
  fromSide?: Lado;
  toSide?: Lado;
  style?: 'dashed';
  arrow?: 'end' | 'both' | 'none';
  route?: 'straight';
  color?: string;
  width?: number;
  points?: { x: number; y: number }[];
}

export interface Diagrama {
  v: 1;
  canvas: Tela;
  nodes: No[];
  edges: Aresta[];
}

/** plan_diagram_default(). */
export function diagramaEmBranco(): Diagrama {
  return { v: 1, canvas: { w: 1600, h: 1000, grid: 20, bg: '#ffffff' }, nodes: [], edges: [] };
}

/** PLAN_DIAGRAM_MAX_BYTES. */
export const DIAGRAMA_MAX_BYTES = 2 * 1024 * 1024;
/** Profundidade do json_decode do diagrama (31 níveis de lista/objeto). */
export const PROFUNDIDADE_DIAGRAMA = 32;
export const MAX_NOS = 2000;
export const MAX_ARESTAS = 4000;
export const MAX_PONTOS = 50;

// ---------------------------------------------------------------- campos

/** plan_diagram_color: #rgb, #rrggbb, #rrggbbaa ou none/transparent → "none"; senão o padrão. */
export function corDiagrama<T extends string | null>(v: ValorPhp, padrao: T): string | T {
  if (!ehString(v)) return padrao;
  const s = trimPhp(v).toLowerCase();
  if (s === 'none' || s === 'transparent') return 'none';
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(s)) return s;
  return padrao;
}

/** plan_diagram_link: http(s), mailto ou relativo ao portal; sem protocolo relativo, aspas e marcação. */
export function linkDiagrama(v: ValorPhp): string | null {
  if (!ehString(v)) return null;
  const s = trimPhp(v);
  // eslint-disable-next-line no-control-regex
  if (s === '' || bytesUtf8(s) > 500 || /[\x00-\x1f\x7f]/.test(s)) return null;
  if (s.replace(/\\/g, '/').slice(0, 2) === '//') return null;
  if (/["'<>`]/.test(s)) return null;
  if (/^(?:https?:\/\/|mailto:)/i.test(s) || /^(?:\/|\.\/|index\.php|\?)/.test(s)) return s;
  return null;
}

/**
 * plan_diagram_text: escalar como texto, CRLF/CR → LF, sem os caracteres da
 * categoria C do PCRE (menos \n e \t), cortado em `max` code points.
 */
export function textoDiagrama(v: ValorPhp, max = 2000, perfil: PerfilPhp = PERFIL_PADRAO): string {
  if (!ehEscalar(v)) return '';
  let s = paraTexto(v).replace(/\r\n|\r/g, '\n');
  let r = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x0a || cp === 0x09 || !categoriaC(cp, perfil)) r += ch;
  }
  s = r;
  return mbSubstr(s, max);
}

/** plan_diagram_line: texto de uma linha (título, nota, nome): sem \n/\t, espaços repetidos → um, trim. */
export function linhaDiagrama(v: ValorPhp, max = 200, perfil: PerfilPhp = PERFIL_PADRAO): string {
  let s = textoDiagrama(v, max * 4, perfil).replace(/[\n\t]/g, ' ');
  s = trimPhp(s.replace(/ {2,}/g, ' '));
  return mbSubstr(s, max);
}

/** plan_diagram_num: numérico pelo is_numeric do PHP, finito, limitado e com 2 casas (round do PHP). */
export function numDiagrama(
  v: ValorPhp,
  padrao: number,
  min: number,
  max: number,
  perfil: PerfilPhp = PERFIL_PADRAO,
): number {
  if (!ehNumerico(v)) return padrao;
  const f = paraFloat(v);
  if (!Number.isFinite(f)) return padrao;
  return roundPhp(Math.max(min, Math.min(max, f)), 2, perfil);
}

/**
 * O `/^[A-Za-z0-9_\-]{1,40}$/` do preg_match do PHP: sem o modificador D, o `$`
 * do PCRE também casa antes de um "\n" final (fid2-02) — 'a\n' é um id válido
 * e fica como está, com o "\n". O `$` do JavaScript não faz isso.
 */
export const ID_DIAGRAMA = /^[A-Za-z0-9_-]{1,40}\n?$/;

/** plan_diagram_id: texto ou int que case com ^[A-Za-z0-9_-]{1,40}$ (com a regra do PCRE). */
export function idDiagrama(v: ValorPhp): string {
  let s: string;
  if (typeof v === 'string') s = v;
  else if (typeof v === 'number') s = String(v);
  else if (v instanceof IntGrande) s = v.texto;
  else return '';
  return ID_DIAGRAMA.test(s) ? s : '';
}

// ---------------------------------------------------------------- validação

/** plan_diagram_validate($data): nunca lança; o que é inválido vira o padrão. */
export function validarDiagrama(dados: ValorPhp, perfil: PerfilPhp = PERFIL_PADRAO): Diagrama {
  const d = ehArray(dados) ? dados : new ArrayPhp();
  const out = diagramaEmBranco();
  const num = (v: ValorPhp, padrao: number, min: number, max: number) =>
    numDiagrama(v, padrao, min, max, perfil);

  const cv = d.ler('canvas');
  const c = ehArray(cv) ? cv : new ArrayPhp();
  out.canvas = {
    w: truncarInt(num(c.ler('w'), 1600, 200, 20000)),
    h: truncarInt(num(c.ler('h'), 1000, 200, 20000)),
    grid: truncarInt(num(c.ler('grid'), 20, 0, 200)),
    bg: corDiagrama(c.ler('bg'), '#ffffff'),
  };

  const listaNos = paraArray(d.ler('nodes')).valores();
  const reservados = new Set<string>();
  for (const n of listaNos) {
    if (ehArray(n)) {
      const rid = idDiagrama(n.ler('id'));
      if (rid !== '') reservados.add(rid);
    }
  }
  const ids = new Set<string>();
  const nos: No[] = [];
  let seq = 0;
  for (const n of listaNos) {
    if (!ehArray(n)) continue;
    if (nos.length >= MAX_NOS) break;
    const t = n.ler('type');
    const tipo: TipoNo = ehString(t) && Object.hasOwn(TIPOS_NO, t) ? (t as TipoNo) : 'process';
    const def = TIPOS_NO[tipo];
    let id = idDiagrama(n.ler('id'));
    while (id === '' || ids.has(id)) {
      seq++;
      id = `n${seq}`;
      if (reservados.has(id)) id = '';
    }
    ids.add(id);
    const no: No = {
      id,
      type: tipo,
      x: num(n.ler('x'), 0, -100000, 100000),
      y: num(n.ler('y'), 0, -100000, 100000),
      w: num(n.ler('w'), def.w, 10, 20000),
      h: num(n.ler('h'), def.h, 10, 20000),
      text: textoDiagrama(n.ler('text') ?? '', 2000, perfil),
    };
    for (const k of ['fill', 'stroke', 'color'] as const) {
      const cor = corDiagrama(n.ler(k), null);
      if (cor !== null) no[k] = cor;
    }
    const fs = n.ler('fontSize');
    if (fs !== null && ehNumerico(fs)) no.fontSize = truncarInt(num(fs, 14, 6, 120));
    if (!vazio(n.ler('bold'))) no.bold = true;
    const al = n.ler('align');
    if (textoEm(al, ['left', 'center', 'right'])) no.align = al as 'left' | 'center' | 'right';
    const sw = n.ler('strokeWidth');
    if (sw !== null && ehNumerico(sw)) no.strokeWidth = num(sw, 2, 0, 20);
    const link = linkDiagrama(n.ler('link'));
    if (link !== null) no.link = link;
    nos.push(no);
  }

  const arestas: Aresta[] = [];
  const eids = new Set<string>();
  let eseq = 0;
  for (const e of paraArray(d.ler('edges')).valores()) {
    if (!ehArray(e)) continue;
    if (arestas.length >= MAX_ARESTAS) break;
    const de = idDiagrama(e.ler('from'));
    const para = idDiagrama(e.ler('to'));
    if (de === '' || para === '' || !ids.has(de) || !ids.has(para)) continue;
    let id = idDiagrama(e.ler('id'));
    while (id === '' || eids.has(id)) {
      eseq++;
      id = `e${eseq}`;
    }
    eids.add(id);
    const a: Aresta = { id, from: de, to: para };
    const rotulo = textoDiagrama(e.ler('label') ?? '', 200, perfil);
    if (rotulo !== '') a.label = rotulo;
    for (const k of ['fromSide', 'toSide'] as const) {
      const lado = e.ler(k);
      if (lado !== null && textoEm(lado, LADOS)) a[k] = lado as Lado;
    }
    if (e.ler('style') === 'dashed') a.style = 'dashed';
    const seta = e.ler('arrow');
    if (seta !== null && textoEm(seta, ['end', 'both', 'none'])) a.arrow = seta as 'end' | 'both' | 'none';
    if (e.ler('route') === 'straight') a.route = 'straight';
    const cor = corDiagrama(e.ler('color'), null);
    if (cor !== null && cor !== 'none') a.color = cor;
    const larg = e.ler('width');
    if (larg !== null && ehNumerico(larg)) a.width = num(larg, 2, 0.5, 12);
    const pts: { x: number; y: number }[] = [];
    for (const p of paraArray(e.ler('points')).valores()) {
      if (pts.length >= MAX_PONTOS) break;
      if (
        ehArray(p) &&
        p.definido('x') &&
        p.definido('y') &&
        ehNumerico(p.ler('x')) &&
        ehNumerico(p.ler('y'))
      ) {
        pts.push({ x: num(p.ler('x'), 0, -100000, 100000), y: num(p.ler('y'), 0, -100000, 100000) });
      } else if (
        ehArray(p) &&
        p.definido(0) &&
        p.definido(1) &&
        ehNumerico(p.ler(0)) &&
        ehNumerico(p.ler(1))
      ) {
        pts.push({ x: num(p.ler(0), 0, -100000, 100000), y: num(p.ler(1), 0, -100000, 100000) });
      }
    }
    if (pts.length > 0) a.points = pts;
    arestas.push(a);
  }

  out.nodes = nos;
  out.edges = arestas;
  return out;
}

/** plan_diagram_decode: texto inválido, vazio ou fundo demais → diagrama em branco; sempre validado. */
export function decodificarDiagrama(json: string | null, perfil: PerfilPhp = PERFIL_PADRAO): Diagrama {
  if (json === null || json === '') return diagramaEmBranco();
  const d = decodificarJson(json, PROFUNDIDADE_DIAGRAMA);
  if (d === undefined) return diagramaEmBranco();
  return validarDiagrama(ehArray(d) ? d : new ArrayPhp(), perfil);
}

/** plan_diagram_encode: o texto canônico (comparar versões e gravar). */
export function codificarDiagrama(d: Diagrama): string {
  return codificarJson(ordenado(d));
}

/** JSON com 4 espaços (exportar, JSON_PRETTY_PRINT). */
export function codificarDiagramaBonito(d: Diagrama): string {
  return codificarJson(ordenado(d), true);
}

/** O documento com as chaves na ordem do PHP (independente de como o objeto foi montado). */
function ordenado(d: Diagrama): unknown {
  return {
    v: 1,
    canvas: { w: d.canvas.w, h: d.canvas.h, grid: d.canvas.grid, bg: d.canvas.bg },
    nodes: d.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      x: n.x,
      y: n.y,
      w: n.w,
      h: n.h,
      text: n.text,
      fill: n.fill,
      stroke: n.stroke,
      color: n.color,
      fontSize: n.fontSize,
      bold: n.bold,
      align: n.align,
      strokeWidth: n.strokeWidth,
      link: n.link,
    })),
    edges: d.edges.map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      label: e.label,
      fromSide: e.fromSide,
      toSide: e.toSide,
      style: e.style,
      arrow: e.arrow,
      route: e.route,
      color: e.color,
      width: e.width,
      points: e.points?.map((p) => ({ x: p.x, y: p.y })),
    })),
  };
}
