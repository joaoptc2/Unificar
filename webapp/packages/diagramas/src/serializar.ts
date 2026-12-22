/**
 * serialize() e md5() do PHP, só para o prefixo dos marcadores quando o SVG
 * é pedido sem `id` (plan_diagram_svg: 'pd' . substr(md5(serialize($data)), 0, 6)).
 * O documento validado tem tipos fixos: v, w, h, grid e fontSize são int; as
 * coordenadas, tamanhos, espessuras e pontos são float.
 */
import { floatSerialize } from './json';
import type { Diagrama } from './validar';

const enc = new TextEncoder();
const s = (t: string): string => `s:${enc.encode(t).length}:"${t}";`;
const i = (n: number): string => `i:${n};`;
const d = (n: number): string => `d:${floatSerialize(n)};`;
const arr = (partes: string[]): string => `a:${partes.length / 2}:{${partes.join('')}}`;

export function serializePhp(doc: Diagrama): string {
  const nos = doc.nodes.map((n, k) => {
    const p = [s('id'), s(n.id), s('type'), s(n.type), s('x'), d(n.x), s('y'), d(n.y)];
    p.push(s('w'), d(n.w), s('h'), d(n.h), s('text'), s(n.text));
    if (n.fill !== undefined) p.push(s('fill'), s(n.fill));
    if (n.stroke !== undefined) p.push(s('stroke'), s(n.stroke));
    if (n.color !== undefined) p.push(s('color'), s(n.color));
    if (n.fontSize !== undefined) p.push(s('fontSize'), i(n.fontSize));
    if (n.bold) p.push(s('bold'), 'b:1;');
    if (n.align !== undefined) p.push(s('align'), s(n.align));
    if (n.strokeWidth !== undefined) p.push(s('strokeWidth'), d(n.strokeWidth));
    if (n.link !== undefined) p.push(s('link'), s(n.link));
    return i(k) + arr(p);
  });
  const arestas = doc.edges.map((e, k) => {
    const p = [s('id'), s(e.id), s('from'), s(e.from), s('to'), s(e.to)];
    if (e.label !== undefined) p.push(s('label'), s(e.label));
    if (e.fromSide !== undefined) p.push(s('fromSide'), s(e.fromSide));
    if (e.toSide !== undefined) p.push(s('toSide'), s(e.toSide));
    if (e.style !== undefined) p.push(s('style'), s(e.style));
    if (e.arrow !== undefined) p.push(s('arrow'), s(e.arrow));
    if (e.route !== undefined) p.push(s('route'), s(e.route));
    if (e.color !== undefined) p.push(s('color'), s(e.color));
    if (e.width !== undefined) p.push(s('width'), d(e.width));
    if (e.points !== undefined) {
      const pts = e.points.map((pt, j) => i(j) + arr([s('x'), d(pt.x), s('y'), d(pt.y)]));
      p.push(s('points'), `a:${pts.length}:{${pts.join('')}}`);
    }
    return i(k) + arr(p);
  });
  const c = doc.canvas;
  return arr([
    s('v'),
    i(1),
    s('canvas'),
    arr([s('w'), i(c.w), s('h'), i(c.h), s('grid'), i(c.grid), s('bg'), s(c.bg)]),
    s('nodes'),
    `a:${nos.length}:{${nos.join('')}}`,
    s('edges'),
    `a:${arestas.length}:{${arestas.join('')}}`,
  ]);
}

// ---------------------------------------------------------------- md5 (RFC 1321)

const K = new Int32Array(64);
for (let j = 0; j < 64; j++) K[j] = Math.floor(Math.abs(Math.sin(j + 1)) * 2 ** 32) | 0;
const R = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9,
  14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15,
  21, 6, 10, 15, 21,
];

/** md5 em hexadecimal do texto em UTF-8. */
export function md5(texto: string): string {
  const msg = enc.encode(texto);
  const len = msg.length;
  const total = (((len + 8) >> 6) + 1) * 64;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[len] = 0x80;
  const bits = len * 8;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, bits >>> 0, true);
  dv.setUint32(total - 4, Math.floor(bits / 2 ** 32), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89 | 0;
  let c0 = 0x98badcfe | 0;
  let d0 = 0x10325476;
  const m = new Int32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let j = 0; j < 16; j++) m[j] = dv.getInt32(off + j * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let dd = d0;
    for (let j = 0; j < 64; j++) {
      let f: number;
      let g: number;
      if (j < 16) {
        f = (b & c) | (~b & dd);
        g = j;
      } else if (j < 32) {
        f = (dd & b) | (~dd & c);
        g = (5 * j + 1) % 16;
      } else if (j < 48) {
        f = b ^ c ^ dd;
        g = (3 * j + 5) % 16;
      } else {
        f = c ^ (b | ~dd);
        g = (7 * j) % 16;
      }
      const tmp = dd;
      dd = c;
      c = b;
      const x = (a + f + K[j]! + m[g]!) | 0;
      b = (b + ((x << R[j]!) | (x >>> (32 - R[j]!)))) | 0;
      a = tmp;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + dd) | 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  out.setInt32(0, a0, true);
  out.setInt32(4, b0, true);
  out.setInt32(8, c0, true);
  out.setInt32(12, d0, true);
  return [...new Uint8Array(out.buffer)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
