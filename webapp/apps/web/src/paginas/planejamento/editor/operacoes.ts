/**
 * As operações do editor de diagramas sobre o documento JSON v1 — as de
 * assets/planejamento/diagram-editor.js (inserir, excluir, copiar/colar,
 * frente/trás, alinhar, distribuir, raias que se ajustam, tela que cresce),
 * escritas como funções puras: cada uma devolve um documento novo e só troca
 * os objetos que mudaram (o desenho redesenha só esses — §5, item 2).
 */
import {
  contorno,
  TIPOS_NO,
  type Aresta,
  type Diagrama,
  type Lado,
  type No,
  type TipoNo,
} from '@unificar/diagramas';

export const ORDEM_DA_PALETA: TipoNo[] = [
  'start',
  'end',
  'process',
  'decision',
  'io',
  'document',
  'database',
  'subprocess',
  'note',
  'text',
  'lane',
  'circle',
  'actor',
];

export const LADOS: Lado[] = ['top', 'right', 'bottom', 'left'];

/** Um id novo com o prefixo, que não colide com nenhum nó nem aresta (uid de diagram-editor.js). */
export function novoId(d: Diagrama, prefixo: 'n' | 'e', tomados: Set<string> = new Set()): string {
  const usados = new Set([...d.nodes.map((n) => n.id), ...d.edges.map((e) => e.id), ...tomados]);
  let id: string;
  do {
    id = prefixo + Math.random().toString(36).slice(2, 8);
  } while (usados.has(id));
  return id;
}

/** O lado de um nó mais perto de um ponto (Geo.nearestSide). */
export function ladoMaisPerto(n: No, px: number, py: number): Lado {
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  const dx = (px - cx) / Math.max(n.w, 1);
  const dy = (py - cy) / Math.max(n.h, 1);
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'bottom' : 'top';
}

/** O centro de m está dentro da raia? */
export function centroDentro(m: No, raia: No): boolean {
  const cx = m.x + m.w / 2;
  const cy = m.y + m.h / 2;
  return cx >= raia.x && cx <= raia.x + raia.w && cy >= raia.y && cy <= raia.y + raia.h;
}

/** A tela cresce para caber o conteúdo (growCanvas). */
export function crescerTela(d: Diagrama): Diagrama {
  const bb = contorno(d);
  if (!bb) return d;
  const c = d.canvas;
  let w = c.w;
  let h = c.h;
  if (bb[0] + bb[2] + 40 > w) w = Math.min(20000, Math.ceil((bb[0] + bb[2] + 40) / 10) * 10);
  if (bb[1] + bb[3] + 40 > h) h = Math.min(20000, Math.ceil((bb[1] + bb[3] + 40) / 10) * 10);
  return w === c.w && h === c.h ? d : { ...d, canvas: { ...c, w, h } };
}

/** Troca nós pelo id (só os que mudaram viram objetos novos). */
export function trocarNos(d: Diagrama, mudancas: Map<string, No>): Diagrama {
  if (mudancas.size === 0) return d;
  return { ...d, nodes: d.nodes.map((n) => mudancas.get(n.id) ?? n) };
}

/** As raias crescem para conter os nós movidos que caíram nelas (fitLanes). */
export function ajustarRaias(d: Diagrama, movidos: readonly string[]): Diagrama {
  const pad = 12;
  const porId = new Map(d.nodes.map((n) => [n.id, n]));
  const novas = new Map<string, No>();
  for (const raia0 of d.nodes) {
    if (raia0.type !== 'lane') continue;
    let raia = raia0;
    for (const id of movidos) {
      const n = porId.get(id);
      if (!n || n.id === raia.id || n.type === 'lane' || !centroDentro(n, raia)) continue;
      const deitada = raia.w >= raia.h * 1.5;
      const faixaX = deitada ? 36 : 0;
      const faixaY = deitada ? 0 : 36;
      let { x, y, w, h } = raia;
      if (n.x < x + faixaX + pad) {
        const dx = x + faixaX + pad - n.x;
        x -= dx;
        w += dx;
      }
      if (n.y < y + faixaY + pad) {
        const dy = y + faixaY + pad - n.y;
        y -= dy;
        h += dy;
      }
      if (n.x + n.w + pad > x + w) w = n.x + n.w + pad - x;
      if (n.y + n.h + pad > y + h) h = n.y + n.h + pad - y;
      if (x !== raia.x || y !== raia.y || w !== raia.w || h !== raia.h) raia = { ...raia, x, y, w, h };
    }
    if (raia !== raia0) novas.set(raia.id, raia);
  }
  return trocarNos(d, novas);
}

/** O texto inicial de um nó inserido pela paleta (insertNode). */
function textoInicial(tipo: TipoNo): string {
  if (tipo === 'text') return 'Texto';
  if (tipo === 'lane') return 'Raia';
  if (tipo === 'note' || tipo === 'circle') return '';
  return TIPOS_NO[tipo].label;
}

/** Insere um nó do tipo na posição (já encaixada); raias vão para trás de tudo. */
export function inserirNo(d: Diagrama, tipo: TipoNo, x: number, y: number): { doc: Diagrama; id: string } {
  const t = TIPOS_NO[tipo];
  const n: No = { id: novoId(d, 'n'), type: tipo, x, y, w: t.w, h: t.h, text: textoInicial(tipo) };
  const nodes = tipo === 'lane' ? [n, ...d.nodes] : [...d.nodes, n];
  return { doc: { ...d, nodes }, id: n.id };
}

/** Exclui os selecionados e as arestas que ficaram sem uma ponta (deleteSelection). */
export function excluirSelecao(d: Diagrama, sel: readonly string[]): Diagrama {
  if (sel.length === 0) return d;
  const fora = new Set(sel);
  const nodes = d.nodes.filter((n) => !fora.has(n.id));
  const removidos = new Set(d.nodes.filter((n) => fora.has(n.id)).map((n) => n.id));
  const edges = d.edges.filter((e) => !fora.has(e.id) && !removidos.has(e.from) && !removidos.has(e.to));
  return { ...d, nodes, edges };
}

export interface Area {
  nodes: No[];
  edges: Aresta[];
}

/** Copia os nós selecionados e as arestas entre eles (copy). */
export function copiar(d: Diagrama, sel: readonly string[]): Area | null {
  const ids = new Set(sel);
  const nodes = d.nodes.filter((n) => ids.has(n.id));
  if (nodes.length === 0) return null;
  const edges = d.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
  return structuredClone({ nodes, edges });
}

/** Cola a área com um deslocamento; devolve o documento e a seleção nova (paste). */
export function colar(d: Diagrama, area: Area, deslocamento: number): { doc: Diagrama; sel: string[] } {
  const copia = structuredClone(area);
  const mapa = new Map<string, string>();
  const tomados = new Set<string>();
  const sel: string[] = [];
  let nodes = [...d.nodes];
  for (const n of copia.nodes) {
    const id = novoId(d, 'n', tomados);
    tomados.add(id);
    mapa.set(n.id, id);
    const novo = { ...n, id, x: n.x + deslocamento, y: n.y + deslocamento };
    nodes = novo.type === 'lane' ? [novo, ...nodes] : [...nodes, novo];
    sel.push(id);
  }
  const edges = [...d.edges];
  for (const e of copia.edges) {
    const from = mapa.get(e.from);
    const to = mapa.get(e.to);
    if (!from || !to) continue;
    const id = novoId(d, 'e', tomados);
    tomados.add(id);
    const nova: Aresta = { ...e, id, from, to };
    if (nova.points) nova.points = nova.points.map((p) => ({ x: p.x + deslocamento, y: p.y + deslocamento }));
    edges.push(nova);
    sel.push(id);
  }
  return { doc: { ...d, nodes, edges }, sel };
}

/** Trazer para frente / enviar para trás, cada um dentro do seu grupo (raias e o resto). */
export function reordenar(d: Diagrama, sel: readonly string[], frente: boolean): Diagrama {
  const ids = new Set(sel);
  if (!d.nodes.some((n) => ids.has(n.id))) return d;
  const mover = (arr: No[]) => {
    const escolhidos = arr.filter((n) => ids.has(n.id));
    const resto = arr.filter((n) => !ids.has(n.id));
    return frente ? [...resto, ...escolhidos] : [...escolhidos, ...resto];
  };
  const raias = d.nodes.filter((n) => n.type === 'lane');
  const outros = d.nodes.filter((n) => n.type !== 'lane');
  return { ...d, nodes: [...mover(raias), ...mover(outros)] };
}

export type ModoAlinhar = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** Alinha dois ou mais nós (align). */
export function alinhar(d: Diagrama, sel: readonly string[], modo: ModoAlinhar): Diagrama {
  const ids = new Set(sel);
  const nos = d.nodes.filter((n) => ids.has(n.id));
  if (nos.length < 2) return d;
  const minX = Math.min(...nos.map((n) => n.x));
  const maxX = Math.max(...nos.map((n) => n.x + n.w));
  const minY = Math.min(...nos.map((n) => n.y));
  const maxY = Math.max(...nos.map((n) => n.y + n.h));
  const mud = new Map<string, No>();
  for (const n of nos) {
    let { x, y } = n;
    if (modo === 'left') x = minX;
    else if (modo === 'center') x = (minX + maxX) / 2 - n.w / 2;
    else if (modo === 'right') x = maxX - n.w;
    else if (modo === 'top') y = minY;
    else if (modo === 'middle') y = (minY + maxY) / 2 - n.h / 2;
    else y = maxY - n.h;
    if (x !== n.x || y !== n.y) mud.set(n.id, { ...n, x, y });
  }
  return trocarNos(d, mud);
}

/** Distribui três ou mais nós com o mesmo espaço entre eles (distribute). */
export function distribuir(d: Diagrama, sel: readonly string[], horizontal: boolean): Diagrama {
  const ids = new Set(sel);
  const nos = d.nodes.filter((n) => ids.has(n.id));
  if (nos.length < 3) return d;
  nos.sort((a, b) => (horizontal ? a.x - b.x : a.y - b.y));
  const primeiro = nos[0]!;
  const ultimo = nos[nos.length - 1]!;
  const total = horizontal ? ultimo.x + ultimo.w - primeiro.x : ultimo.y + ultimo.h - primeiro.y;
  const tamanhos = nos.reduce((s, n) => s + (horizontal ? n.w : n.h), 0);
  const vao = (total - tamanhos) / (nos.length - 1);
  let pos = horizontal ? primeiro.x : primeiro.y;
  const mud = new Map<string, No>();
  for (const n of nos) {
    mud.set(n.id, horizontal ? { ...n, x: pos } : { ...n, y: pos });
    pos += (horizontal ? n.w : n.h) + vao;
  }
  return trocarNos(d, mud);
}

/** #rgb → #rrggbb (os campos de cor do navegador só aceitam 6 dígitos). */
export function corDoCampo(c: string, reserva = '#ffffff'): string {
  if (c === 'none') return reserva;
  if (/^#[0-9a-f]{3}$/i.test(c)) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  return c.slice(0, 7);
}

/** safeLink do editor = o filtro do servidor (PL117): o servidor confere de novo ao salvar. */
export function linkSeguro(v: string): string | null {
  const s = v.trim();
  if (!s || s.length > 500) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f"'<>`]/.test(s)) return null;
  if (/^(\/\/|\\\\|\/\\)/.test(s)) return null;
  if (/^(https?:\/\/|mailto:|\/|\.\/|index\.php|\?)/i.test(s)) return s;
  return null;
}
