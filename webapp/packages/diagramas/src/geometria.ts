/**
 * Geometria dos diagramas — cópia de modules/planejamento/lib/diagram.php
 * (PL121, PL122): largura estimada do texto (por code point: o editor antigo
 * contava UTF-16 e cortava emoji ao meio — PDP12), quebra de linhas, estilo
 * resolvido, portas, lados automáticos, rota ortogonal ou reta, pontos
 * manuais, simplificação, ponto médio do rótulo, caixa de texto e contorno.
 * As contas são as do PHP, na mesma ordem (a soma em ponto flutuante depende
 * da ordem): o servidor (miniatura, exportação) e o navegador (editor,
 * visualização, impressão, PNG) desenham com este código.
 */
import { PERFIL_PADRAO, maiusculaMb, rtrimPhp, type PerfilPhp } from './php';
import { TIPOS_NO, type Aresta, type Diagrama, type Lado, type No } from './validar';

export type Ponto = [number, number];

/** plan_diagram_char_w: largura de um caractere em "em". */
export function larguraCaractere(ch: string, perfil: PerfilPhp = PERFIL_PADRAO): number {
  if (ch === ' ') return 0.28;
  if (ch.length === 1 && "ijl|!.,:;'".includes(ch)) return 0.28;
  if (ch.length === 1 && 'ftrI()[]-'.includes(ch)) return 0.36;
  if (ch.length === 1 && 'mwMW@'.includes(ch)) return 0.88;
  const cp = ch.codePointAt(0)!;
  if (cp > 0x7f) return maiusculaMb(cp, perfil) ? 0.68 : 0.56;
  if (cp >= 0x41 && cp <= 0x5a) return 0.68;
  return 0.56;
}

/** plan_diagram_text_width: soma das larguras (por code point) × tamanho da fonte. */
export function larguraTexto(s: string, fs: number, perfil: PerfilPhp = PERFIL_PADRAO): number {
  let w = 0.0;
  for (const ch of s) w += larguraCaractere(ch, perfil);
  return w * fs;
}

/**
 * Soma das larguras em "em" de `s` a partir de `inicio`, na ordem dos code
 * points (a mesma sequência de adições de larguraTexto: o resultado é o mesmo
 * número, bit a bit, que somar a cadeia inteira desde o começo).
 */
function somarEm(inicio: number, s: string, perfil: PerfilPhp): number {
  let w = inicio;
  for (const ch of s) w += larguraCaractere(ch, perfil);
  return w;
}

/**
 * plan_diagram_wrap: linhas que cabem em maxW (quebras explícitas respeitadas).
 *
 * carga1-01: o PHP mede a tentativa inteira (`$cur . ' ' . $word`) a cada
 * palavra — custo quadrático numa linha que não quebra (1000 palavras num nó
 * de 20 000 px: ~20 s de laço de eventos por desenho). Aqui a largura da
 * linha atual é acumulada: a tentativa soma só o espaço e a palavra nova,
 * na mesma ordem de adições que a soma desde o começo, então cada
 * comparação dá exatamente o mesmo resultado (o diferencial de SVG confere
 * byte a byte) com custo linear.
 */
export function quebrarTexto(
  texto: string,
  maxW: number,
  fs: number,
  perfil: PerfilPhp = PERFIL_PADRAO,
): string[] {
  const linhas: string[] = [];
  const max = Math.max(maxW, fs);
  for (const bruto of texto.split('\n')) {
    const para = rtrimPhp(bruto);
    if (para === '') {
      linhas.push('');
      continue;
    }
    let atual = '';
    // soma em "em" de `atual`, desde 0.0 (larguraTexto(atual) === emAtual * fs)
    let emAtual = 0.0;
    for (const palavra of para.split(/ +/)) {
      if (palavra === '') continue;
      const emTentativa =
        atual === ''
          ? somarEm(0.0, palavra, perfil)
          : somarEm(emAtual + larguraCaractere(' ', perfil), palavra, perfil);
      if (emTentativa * fs <= max) {
        atual = atual === '' ? palavra : `${atual} ${palavra}`;
        emAtual = emTentativa;
        continue;
      }
      if (atual !== '') linhas.push(atual);
      const emPalavra = somarEm(0.0, palavra, perfil);
      if (emPalavra * fs > max) {
        let pedaco = '';
        let emPedaco = 0.0;
        for (const ch of palavra) {
          const emCom = emPedaco + larguraCaractere(ch, perfil);
          if (pedaco !== '' && emCom * fs > max) {
            // o pedaço recomeça com este caractere (soma desde 0.0, como no PHP)
            linhas.push(pedaco);
            pedaco = ch;
            emPedaco = 0.0 + larguraCaractere(ch, perfil);
            continue;
          }
          pedaco += ch;
          emPedaco = emCom;
        }
        atual = pedaco;
        emAtual = emPedaco;
      } else {
        atual = palavra;
        emAtual = emPalavra;
      }
    }
    linhas.push(atual);
  }
  return linhas;
}

export interface EstiloNo {
  fill: string;
  stroke: string;
  color: string;
  fontSize: number;
  bold: boolean;
  align: 'left' | 'center' | 'right';
  strokeWidth: number;
}

/** plan_diagram_node_style: os padrões do tipo. */
export function estiloNo(n: No): EstiloNo {
  const def = TIPOS_NO[n.type] ?? TIPOS_NO.process;
  return {
    fill: n.fill ?? def.fill,
    stroke: n.stroke ?? def.stroke,
    color: n.color ?? '#212529',
    fontSize: n.fontSize ?? 14,
    bold: Boolean(n.bold) || n.type === 'lane',
    align: n.align ?? (n.type === 'note' ? 'left' : 'center'),
    strokeWidth: n.strokeWidth ?? 2,
  };
}

/** plan_diagram_port: ponto de conexão num lado. */
export function porta(n: No, lado: Lado): Ponto {
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  switch (lado) {
    case 'top':
      return [cx, n.y];
    case 'right':
      return [n.x + n.w, cy];
    case 'bottom':
      return [cx, n.y + n.h];
    default:
      return [n.x, cy];
  }
}

/** plan_diagram_auto_sides: os lados mais próximos entre dois nós. */
export function ladosAutomaticos(a: No, b: No): [Lado, Lado] {
  const dx = b.x + b.w / 2 - (a.x + a.w / 2);
  const dy = b.y + b.h / 2 - (a.y + a.h / 2);
  if (Math.abs(dx) > Math.abs(dy)) return dx >= 0 ? ['right', 'left'] : ['left', 'right'];
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

function saida(p: Ponto, lado: Lado, comp: number): Ponto {
  switch (lado) {
    case 'top':
      return [p[0], p[1] - comp];
    case 'right':
      return [p[0] + comp, p[1]];
    case 'bottom':
      return [p[0], p[1] + comp];
    default:
      return [p[0] - comp, p[1]];
  }
}

/** plan_diagram_edge_points: o caminho de uma aresta. */
export function pontosAresta(e: Aresta, de: No, para: No): Ponto[] {
  const [autoDe, autoPara] = ladosAutomaticos(de, para);
  const s1 = e.fromSide ?? autoDe;
  const s2 = e.toSide ?? autoPara;
  const p1 = porta(de, s1);
  const p2 = porta(para, s2);
  if (e.points && e.points.length > 0) {
    const pts: Ponto[] = [p1];
    for (const p of e.points) pts.push([p.x, p.y]);
    pts.push(p2);
    return simplificar(pts);
  }
  if ((e.route ?? 'ortho') === 'straight') return [p1, p2];
  const stub = 24.0;
  const a = saida(p1, s1, stub);
  const b = saida(p2, s2, stub);
  const v1 = s1 === 'top' || s1 === 'bottom';
  const v2 = s2 === 'top' || s2 === 'bottom';
  const pts: Ponto[] = [p1, a];
  if (v1 && v2) {
    const my = (a[1] + b[1]) / 2;
    pts.push([a[0], my], [b[0], my]);
  } else if (!v1 && !v2) {
    const mx = (a[0] + b[0]) / 2;
    pts.push([mx, a[1]], [mx, b[1]]);
  } else if (v1) {
    pts.push([a[0], b[1]]);
  } else {
    pts.push([b[0], a[1]]);
  }
  pts.push(b, p2);
  return simplificar(pts);
}

/** plan_diagram_simplify: sem pontos repetidos nem colineares na mesma direção. */
export function simplificar(pts: Ponto[]): Ponto[] {
  const out: Ponto[] = [];
  for (const p of pts) {
    const n = out.length;
    if (n > 0 && Math.abs(out[n - 1]![0] - p[0]) < 0.01 && Math.abs(out[n - 1]![1] - p[1]) < 0.01) continue;
    if (n > 1) {
      const a = out[n - 2]!;
      const b = out[n - 1]!;
      const cruz = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      const ponto = (b[0] - a[0]) * (p[0] - b[0]) + (b[1] - a[1]) * (p[1] - b[1]);
      if (Math.abs(cruz) < 0.01 && ponto >= 0) {
        out[n - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

/** hypot() da libc (glibc é correta até meio ulp; a raiz da soma dos quadrados coincide nas escalas do desenho). */
function hipotenusa(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

/** plan_diagram_midpoint: o meio do comprimento da polilinha. */
export function pontoMedio(pts: Ponto[]): Ponto {
  let total = 0.0;
  for (let i = 1; i < pts.length; i++)
    total += hipotenusa(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  if (total <= 0 || pts.length < 2) return pts[0] ?? [0, 0];
  let metade = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const seg = hipotenusa(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    if (metade <= seg) {
      const t = seg > 0 ? metade / seg : 0;
      return [
        pts[i - 1]![0] + (pts[i]![0] - pts[i - 1]![0]) * t,
        pts[i - 1]![1] + (pts[i]![1] - pts[i - 1]![1]) * t,
      ];
    }
    metade -= seg;
  }
  return pts[pts.length - 1]!;
}

export type CaixaTexto = [number, number, number, number, 'left' | 'center' | 'right', 'middle' | 'top'];

/** plan_diagram_text_box: [x, y, w, h, alinhamento, vertical]. */
export function caixaTexto(n: No): CaixaTexto {
  const { x, y, w, h } = n;
  const al = estiloNo(n).align;
  switch (n.type) {
    case 'decision':
      return [x + w * 0.225, y + h * 0.225, w * 0.55, h * 0.55, al, 'middle'];
    case 'io': {
      const off = Math.min(w * 0.2, 30);
      return [x + off + 4, y + 4, w - 2 * off - 8, h - 8, al, 'middle'];
    }
    case 'database': {
      const ry = Math.min(14, h * 0.16);
      return [x + 8, y + 2 * ry, w - 16, h - 3 * ry, al, 'middle'];
    }
    case 'subprocess':
      return [x + 14, y + 4, w - 28, h - 8, al, 'middle'];
    case 'note':
      return [x + 10, y + 10, w - 28, h - 20, al, 'top'];
    case 'actor':
      return [x - 20, y + h * 0.76, w + 40, h * 0.24, 'center', 'top'];
    case 'circle':
      return [x + w * 0.15, y + h * 0.15, w * 0.7, h * 0.7, al, 'middle'];
    case 'text':
      return [x + 4, y + 4, w - 8, h - 8, al, 'middle'];
    default:
      return [x + 8, y + 4, w - 16, h - 8, al, 'middle'];
  }
}

/** plan_diagram_bbox: [x, y, w, h] do conteúdo (nós e pontos manuais); null quando vazio. */
export function contorno(d: Diagrama): [number, number, number, number] | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of d.nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
  for (const e of d.edges) {
    for (const p of e.points ?? []) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return [minX, minY, maxX - minX, maxY - minY];
}
