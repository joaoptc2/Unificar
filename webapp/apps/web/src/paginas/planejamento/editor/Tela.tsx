/**
 * A área de desenho do editor de diagramas — o canvas, os gestos e a camada
 * de seleção de assets/planejamento/diagram-editor.js (PL136, PL137):
 * selecionar (clique, Shift, faixa), mover com encaixe na grade (as raias
 * levam o que está dentro), redimensionar pelas alças, conectar pelas portas,
 * reconectar as pontas, editar texto com duplo clique, zoom pela roda e
 * arrastar a tela com espaço, o botão do meio ou Alt.
 *
 * O desenho de cada nó e de cada aresta vem da árvore de @unificar/diagramas
 * (a mesma do SVG do servidor) e é memorizado por objeto: mover um nó
 * redesenha só ele e as arestas dele. A seleção, as alças e as portas ficam
 * numa camada separada, por cima.
 */
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as KeyboardEventReact,
  type MouseEvent as MouseEventReact,
  type PointerEvent as PointerEventReact,
  type WheelEvent as WheelEventReact,
} from 'react';
import {
  caixaTexto,
  contorno,
  estiloNo,
  grupoDaAresta,
  grupoDoNo,
  ladosAutomaticos,
  marcadoresDaCor,
  numeroSvg,
  pontoMedio,
  pontosAresta,
  porta,
  TIPOS_NO,
  type Aresta,
  type Diagrama,
  type Lado,
  type No,
  type TipoNo,
} from '@unificar/diagramas';
import { elementoReact } from '../desenho';
import { ajustarRaias, centroDentro, ladoMaisPerto, LADOS, novoId, trocarNos } from './operacoes';

export interface Vista {
  x: number;
  y: number;
  k: number;
}

export interface TelaApi {
  ajustar(maxK?: number): void;
  zoom(k: number): void;
  zoomPor(fator: number): void;
  centro(): [number, number];
  editarTexto(id: string): void;
  rolar(dx: number, dy: number): void;
}

const f = (v: number) => numeroSvg(v);
const AZUL = '#1a73e8';

const NoDesenhado = memo(function NoDesenhado({ no }: { no: No }) {
  const g = grupoDoNo(no, f);
  return (
    <g className="pde-node" data-id={no.id}>
      {g.filhos?.map((e, i) => elementoReact(e, i))}
    </g>
  );
});

const ArestaDesenhada = memo(function ArestaDesenhada({
  aresta,
  de,
  para,
}: {
  aresta: Aresta;
  de: No;
  para: No;
}) {
  const { grupo, pontos } = grupoDaAresta(aresta, de, para, 'pde', f);
  const d = pontos.map((p, i) => `${i ? ' L' : 'M'}${f(p[0])},${f(p[1])}`).join('');
  return (
    <g className="pde-edge" data-id={aresta.id}>
      <path d={d} fill="none" stroke="transparent" strokeWidth={12} className="pde-edge-hit" />
      {grupo.filhos?.map((e, i) => elementoReact(e, i))}
    </g>
  );
});

type Arrasto =
  | { tipo: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | {
      tipo: 'mover';
      sx: number;
      sy: number;
      origem: Map<string, { x: number; y: number }>;
      antes: Diagrama;
      moveu: boolean;
      shift: boolean;
      clique: string;
    }
  | {
      tipo: 'redimensionar';
      alca: string;
      id: string;
      orig: { x: number; y: number; w: number; h: number };
      sx: number;
      sy: number;
      antes: Diagrama;
    }
  | {
      tipo: 'faixa';
      sx: number;
      sy: number;
      ret: { x: number; y: number; w: number; h: number } | null;
      base: string[];
    }
  | {
      tipo: 'conectar';
      de: string;
      ladoDe: Lado;
      inicio: [number, number];
      atual: [number, number];
      alvo: string | null;
      ladoAlvo: Lado | null;
    }
  | {
      tipo: 'reconectar';
      aresta: string;
      ponta: 'from' | 'to';
      inicio: [number, number];
      atual: [number, number];
      alvo: string | null;
      ladoAlvo: Lado | null;
      antes: Diagrama;
    };

export interface PropsTela {
  doc: Diagrama;
  sel: string[];
  vista: Vista;
  grade: boolean;
  encaixe: boolean;
  somenteLeitura?: boolean;
  /** Troca o documento ao vivo (sem desfazer): os gestos em andamento. */
  mudar: (d: Diagrama) => void;
  /** Troca o documento e guarda o anterior no desfazer. */
  gravar: (d: Diagrama, antes: Diagrama) => void;
  selecionar: (ids: string[]) => void;
  setVista: (v: Vista) => void;
  aoTeclar: (e: KeyboardEventReact<HTMLDivElement>) => void;
  /** Soltar um tipo da paleta num ponto do mundo. */
  paletaArrastando: TipoNo | null;
}

export const Tela = forwardRef<TelaApi, PropsTela>(function Tela(p, ref) {
  const { doc, sel, vista, grade, encaixe, mudar, gravar, selecionar, setVista } = p;
  const svgRef = useRef<SVGSVGElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const arrasto = useRef<Arrasto | null>(null);
  const [, redesenhar] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [espaco, setEspaco] = useState(false);
  const [edicao, setEdicao] = useState<{ id: string; valor: string; antes: Diagrama } | null>(null);
  const areaTexto = useRef<HTMLTextAreaElement>(null);
  const ro = !!p.somenteLeitura;

  const porId = new Map(doc.nodes.map((n) => [n.id, n]));
  const no = (id: string) => porId.get(id) ?? null;
  const aresta = (id: string) => doc.edges.find((e) => e.id === id) ?? null;
  const encaixar = useCallback(
    (v: number) => {
      const g = doc.canvas.grid;
      return encaixe && g > 0 ? Math.round(v / g) * g : Math.round(v);
    },
    [doc.canvas.grid, encaixe],
  );

  const paraMundo = useCallback(
    (cx: number, cy: number): [number, number] => {
      const r = svgRef.current!.getBoundingClientRect();
      return [(cx - r.left - vista.x) / vista.k, (cy - r.top - vista.y) / vista.k];
    },
    [vista],
  );

  const definirZoom = useCallback(
    (k: number, cx?: number, cy?: number) => {
      const r = svgRef.current?.getBoundingClientRect();
      if (!r) return;
      const px = cx ?? r.width / 2;
      const py = cy ?? r.height / 2;
      const nk = Math.min(4, Math.max(0.1, k));
      const wx = (px - vista.x) / vista.k;
      const wy = (py - vista.y) / vista.k;
      setVista({ k: nk, x: px - wx * nk, y: py - wy * nk });
    },
    [vista, setVista],
  );

  const ajustar = useCallback(
    (maxK?: number) => {
      const r = svgRef.current?.getBoundingClientRect();
      if (!r || r.width < 10 || r.height < 10) return;
      const bb = contorno(doc) ?? [0, 0, doc.canvas.w, doc.canvas.h];
      const pad = 40;
      let k = Math.min((r.width - pad) / Math.max(bb[2], 1), (r.height - pad) / Math.max(bb[3], 1));
      k = Math.min(maxK ?? 4, Math.max(0.1, k));
      setVista({ k, x: (r.width - bb[2] * k) / 2 - bb[0] * k, y: (r.height - bb[3] * k) / 2 - bb[1] * k });
    },
    [doc, setVista],
  );

  function comecarEdicao(id: string) {
    const n = no(id);
    const e = aresta(id);
    if (!n && !e) return;
    selecionar([id]);
    setEdicao({ id, valor: n ? n.text : (e?.label ?? ''), antes: doc });
  }

  useImperativeHandle(ref, () => ({
    ajustar,
    zoom: (k) => definirZoom(k),
    zoomPor: (fator) => definirZoom(vista.k * fator),
    centro: () => {
      const r = svgRef.current!.getBoundingClientRect();
      return paraMundo(r.left + r.width / 2, r.top + r.height / 2);
    },
    editarTexto: comecarEdicao,
    rolar: (dx, dy) => setVista({ ...vista, x: vista.x - dx * 20, y: vista.y - dy * 20 }),
  }));

  // Ajusta à janela uma vez, ao abrir (fit(1) do editor do PHP) — depois que a
  // página assume a altura da janela: o primeiro tamanho que o observador vê.
  const ajustado = useRef(false);
  const ajustarAgora = useRef(ajustar);
  ajustarAgora.current = ajustar;
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === 'undefined') {
      ajustado.current = true;
      ajustar(1);
      return;
    }
    const obs = new ResizeObserver(() => {
      if (ajustado.current) return;
      const r = svg.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return;
      ajustado.current = true;
      ajustarAgora.current(1);
      obs.disconnect();
    });
    obs.observe(svg);
    return () => obs.disconnect();
    // Uma vez só, ao montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Espaço segurado = mover a tela.
  useEffect(() => {
    const digitando = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const baixo = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || digitando(e.target)) return;
      setEspaco(true);
      if (document.activeElement === caixa.current) e.preventDefault();
    };
    const cima = (e: KeyboardEvent) => {
      if (e.code === 'Space') setEspaco(false);
    };
    document.addEventListener('keydown', baixo);
    document.addEventListener('keyup', cima);
    return () => {
      document.removeEventListener('keydown', baixo);
      document.removeEventListener('keyup', cima);
    };
  }, []);

  // A roda faz zoom no ponto do cursor (o listener passivo do React não deixa impedir a rolagem).
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const roda = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', roda, { passive: false });
    return () => el.removeEventListener('wheel', roda);
  }, []);

  useEffect(() => {
    if (edicao) {
      areaTexto.current?.focus();
      areaTexto.current?.select();
    }
    // Só quando a edição começa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edicao?.id]);

  function terminarEdicao(gravarTexto: boolean) {
    const ed = edicao;
    if (!ed) return;
    setEdicao(null);
    if (gravarTexto) {
      const n = no(ed.id);
      const e = aresta(ed.id);
      let novo = doc;
      if (n) novo = trocarNos(doc, new Map([[n.id, { ...n, text: ed.valor.slice(0, 2000) }]]));
      else if (e) {
        const { label: _l, ...resto } = e;
        const v = ed.valor;
        const nova: Aresta = v.trim() ? { ...resto, label: v.slice(0, 200) } : resto;
        novo = { ...doc, edges: doc.edges.map((x) => (x.id === e.id ? nova : x)) };
      }
      if (novo !== doc) gravar(novo, ed.antes);
    }
    caixa.current?.focus({ preventScroll: true });
  }

  // ---- gestos
  function aoApertar(ev: PointerEventReact<SVGSVGElement>) {
    if (ev.button === 2) return;
    caixa.current?.focus({ preventScroll: true });
    if (edicao) terminarEdicao(true);
    const w = paraMundo(ev.clientX, ev.clientY);
    const t = ev.target as Element;
    if (ev.button === 1 || espaco || (ev.altKey && ev.button === 0)) {
      ev.preventDefault();
      arrasto.current = { tipo: 'pan', sx: ev.clientX, sy: ev.clientY, vx: vista.x, vy: vista.y };
      svgRef.current?.setPointerCapture(ev.pointerId);
      redesenhar((n) => n + 1);
      return;
    }
    if (ev.button !== 0) return;
    ev.preventDefault();
    if (!ro) {
      const portaEl = t.closest<SVGElement>('.pde-port');
      if (portaEl) {
        const pn = no(portaEl.dataset.node ?? '');
        if (pn) {
          const lado = portaEl.dataset.side as Lado;
          arrasto.current = {
            tipo: 'conectar',
            de: pn.id,
            ladoDe: lado,
            inicio: porta(pn, lado),
            atual: w,
            alvo: null,
            ladoAlvo: null,
          };
          svgRef.current?.setPointerCapture(ev.pointerId);
          return;
        }
      }
      const pontaEl = t.closest<SVGElement>('.pde-edge-end');
      if (pontaEl) {
        const e = aresta(pontaEl.dataset.edge ?? '');
        const de = e ? no(e.from) : null;
        const para = e ? no(e.to) : null;
        if (e && de && para) {
          const ponta = pontaEl.dataset.end as 'from' | 'to';
          const auto = ladosAutomaticos(de, para);
          const outro = ponta === 'from' ? para : de;
          const ladoOutro = ponta === 'from' ? (e.toSide ?? auto[1]) : (e.fromSide ?? auto[0]);
          arrasto.current = {
            tipo: 'reconectar',
            aresta: e.id,
            ponta,
            inicio: porta(outro, ladoOutro),
            atual: w,
            alvo: null,
            ladoAlvo: null,
            antes: doc,
          };
          svgRef.current?.setPointerCapture(ev.pointerId);
          return;
        }
      }
      const alcaEl = t.closest<SVGElement>('.pde-handle');
      const unico = sel.length === 1 ? no(sel[0]!) : null;
      if (alcaEl && unico) {
        arrasto.current = {
          tipo: 'redimensionar',
          alca: alcaEl.dataset.handle ?? 'se',
          id: unico.id,
          orig: { x: unico.x, y: unico.y, w: unico.w, h: unico.h },
          sx: w[0],
          sy: w[1],
          antes: doc,
        };
        svgRef.current?.setPointerCapture(ev.pointerId);
        return;
      }
    }
    const arestaEl = t.closest<SVGElement>('.pde-edge');
    if (arestaEl) {
      const id = arestaEl.dataset.id ?? '';
      selecionar(ev.shiftKey ? alternar(sel, id) : [id]);
      return;
    }
    const noEl = t.closest<SVGElement>('.pde-node');
    if (noEl) {
      const id = noEl.dataset.id ?? '';
      let atual = sel;
      if (ev.shiftKey) atual = alternar(sel, id);
      else if (!sel.includes(id)) atual = [id];
      if (atual !== sel) selecionar(atual);
      if (ro) return;
      const origem = new Map<string, { x: number; y: number }>();
      const escolhidos = new Set(atual);
      for (const n of doc.nodes) {
        if (!escolhidos.has(n.id)) continue;
        origem.set(n.id, { x: n.x, y: n.y });
        if (n.type === 'lane') {
          for (const m of doc.nodes) {
            if (m.id !== n.id && !escolhidos.has(m.id) && centroDentro(m, n))
              origem.set(m.id, { x: m.x, y: m.y });
          }
        }
      }
      arrasto.current = {
        tipo: 'mover',
        sx: w[0],
        sy: w[1],
        origem,
        antes: doc,
        moveu: false,
        shift: ev.shiftKey,
        clique: id,
      };
      svgRef.current?.setPointerCapture(ev.pointerId);
      return;
    }
    // Fundo: faixa de seleção.
    arrasto.current = { tipo: 'faixa', sx: w[0], sy: w[1], ret: null, base: ev.shiftKey ? [...sel] : [] };
    if (!ev.shiftKey) selecionar([]);
    svgRef.current?.setPointerCapture(ev.pointerId);
  }

  function aoMover(ev: PointerEventReact<SVGSVGElement>) {
    const a = arrasto.current;
    if (!a) {
      const t = ev.target as Element;
      const g = t.closest<SVGElement>('.pde-node');
      const pt = t.closest<SVGElement>('.pde-port');
      const id = g ? (g.dataset.id ?? null) : pt ? (pt.dataset.node ?? null) : null;
      if (id !== hover) setHover(id);
      return;
    }
    const w = paraMundo(ev.clientX, ev.clientY);
    if (a.tipo === 'pan') {
      setVista({ ...vista, x: a.vx + (ev.clientX - a.sx), y: a.vy + (ev.clientY - a.sy) });
      return;
    }
    if (a.tipo === 'mover') {
      const dx = w[0] - a.sx;
      const dy = w[1] - a.sy;
      if (!a.moveu && Math.hypot(dx, dy) < 3 / vista.k) return;
      a.moveu = true;
      const mud = new Map<string, No>();
      for (const [id, o] of a.origem) {
        const n = porId.get(id);
        if (!n) continue;
        const x = encaixar(o.x + dx);
        const y = encaixar(o.y + dy);
        if (x !== n.x || y !== n.y) mud.set(id, { ...n, x, y });
      }
      if (mud.size) mudar(trocarNos(doc, mud));
      return;
    }
    if (a.tipo === 'redimensionar') {
      const n = porId.get(a.id);
      if (!n) return;
      const o = a.orig;
      const h = a.alca;
      const rx = w[0] - a.sx;
      const ry = w[1] - a.sy;
      let nx = o.x;
      let ny = o.y;
      let nw = o.w;
      let nh = o.h;
      if (h.includes('e')) nw = Math.max(10, encaixar(o.x + o.w + rx) - o.x);
      if (h.includes('s')) nh = Math.max(10, encaixar(o.y + o.h + ry) - o.y);
      if (h.includes('w')) {
        nx = Math.min(encaixar(o.x + rx), o.x + o.w - 10);
        nw = o.x + o.w - nx;
      }
      if (h.includes('n')) {
        ny = Math.min(encaixar(o.y + ry), o.y + o.h - 10);
        nh = o.y + o.h - ny;
      }
      if (nx !== n.x || ny !== n.y || nw !== n.w || nh !== n.h)
        mudar(trocarNos(doc, new Map([[n.id, { ...n, x: nx, y: ny, w: nw, h: nh }]])));
      return;
    }
    if (a.tipo === 'faixa') {
      a.ret = {
        x: Math.min(a.sx, w[0]),
        y: Math.min(a.sy, w[1]),
        w: Math.abs(w[0] - a.sx),
        h: Math.abs(w[1] - a.sy),
      };
      redesenhar((n) => n + 1);
      return;
    }
    // conectar / reconectar
    a.atual = w;
    const alvo = noNoPonto(doc, w[0], w[1]);
    a.alvo = alvo && alvo.type !== 'lane' ? alvo.id : null;
    a.ladoAlvo = alvo && alvo.type !== 'lane' ? ladoMaisPerto(alvo, w[0], w[1]) : null;
    redesenhar((n) => n + 1);
  }

  function aoSoltar(ev: PointerEventReact<SVGSVGElement>) {
    const a = arrasto.current;
    arrasto.current = null;
    if (svgRef.current?.hasPointerCapture(ev.pointerId)) svgRef.current.releasePointerCapture(ev.pointerId);
    if (!a) return;
    if (a.tipo === 'pan') {
      redesenhar((n) => n + 1);
      return;
    }
    if (a.tipo === 'mover') {
      if (a.moveu) {
        const novo = ajustarRaias(doc, [...a.origem.keys()]);
        gravar(novo, a.antes);
      } else if (!a.shift) selecionar([a.clique]);
      redesenhar((n) => n + 1);
      return;
    }
    if (a.tipo === 'redimensionar') {
      gravar(ajustarRaias(doc, [a.id]), a.antes);
      return;
    }
    if (a.tipo === 'faixa') {
      if (a.ret && (a.ret.w > 2 || a.ret.h > 2)) {
        const r = a.ret;
        const ids = [...a.base];
        for (const n of doc.nodes)
          if (
            n.x >= r.x &&
            n.y >= r.y &&
            n.x + n.w <= r.x + r.w &&
            n.y + n.h <= r.y + r.h &&
            !ids.includes(n.id)
          )
            ids.push(n.id);
        for (const e of doc.edges)
          if (ids.includes(e.from) && ids.includes(e.to) && !ids.includes(e.id)) ids.push(e.id);
        selecionar(ids);
      }
      redesenhar((n) => n + 1);
      return;
    }
    if (a.tipo === 'conectar') {
      if (a.alvo && a.alvo !== a.de) {
        const nova: Aresta = {
          id: novoId(doc, 'e'),
          from: a.de,
          to: a.alvo,
          fromSide: a.ladoDe,
          toSide: a.ladoAlvo ?? undefined,
        };
        if (!nova.toSide) delete nova.toSide;
        gravar({ ...doc, edges: [...doc.edges, nova] }, doc);
        selecionar([nova.id]);
      }
      redesenhar((n) => n + 1);
      return;
    }
    const e = aresta(a.aresta);
    if (e && a.alvo) {
      let nova: Aresta | null = null;
      if (a.ponta === 'from') {
        if (a.alvo !== e.to) nova = { ...e, from: a.alvo, ...(a.ladoAlvo ? { fromSide: a.ladoAlvo } : {}) };
      } else if (a.alvo !== e.from)
        nova = { ...e, to: a.alvo, ...(a.ladoAlvo ? { toSide: a.ladoAlvo } : {}) };
      if (nova) gravar({ ...doc, edges: doc.edges.map((x) => (x.id === e.id ? nova : x)) }, a.antes);
    }
    redesenhar((n) => n + 1);
  }

  function aoRodar(ev: WheelEventReact<SVGSVGElement>) {
    const r = svgRef.current!.getBoundingClientRect();
    definirZoom(vista.k * (ev.deltaY < 0 ? 1.1 : 1 / 1.1), ev.clientX - r.left, ev.clientY - r.top);
  }

  function aoDuploClique(ev: MouseEventReact<SVGSVGElement>) {
    if (ro) return;
    // Com a captura do ponteiro (setPointerCapture no pointerdown), o alvo do dblclick é o
    // próprio <svg>; o alvo do onDblClick do PHP é o elemento sob o ponteiro.
    const t = document.elementFromPoint(ev.clientX, ev.clientY) ?? (ev.target as Element);
    const g = t.closest<SVGElement>('.pde-node') ?? t.closest<SVGElement>('.pde-edge');
    if (g?.dataset.id) comecarEdicao(g.dataset.id);
  }

  // ---- camada de seleção
  const a = arrasto.current;
  const k = vista.k;
  const selNos = sel.map((id) => porId.get(id)).filter((n): n is No => !!n);
  const selArestas = sel.map((id) => aresta(id)).filter((e): e is Aresta => !!e);
  const movendo = a?.tipo === 'mover';
  let noDasPortas: No | null = null;
  if (!ro && !movendo) {
    if (hover && porId.get(hover)) noDasPortas = porId.get(hover)!;
    else if (selNos.length === 1) noDasPortas = selNos[0]!;
  }
  const cores = [...new Set(doc.edges.map((e) => e.color ?? '#495057'))];
  const c = doc.canvas;

  // Posição da caixa de texto em edição (positionTextarea).
  let estiloEdicao: CSSProperties | undefined;
  if (edicao) {
    const n = porId.get(edicao.id);
    const e = aresta(edicao.id);
    let caixaT: [number, number, number, number] | null = null;
    let fs = 14;
    let alinh: 'left' | 'center' | 'right' = 'center';
    let negrito = false;
    let cor = '#212529';
    if (n) {
      const st = estiloNo(n);
      fs = st.fontSize;
      alinh = st.align;
      negrito = st.bold;
      cor = st.color;
      if (n.type === 'lane')
        caixaT =
          n.w >= n.h * 1.5
            ? [n.x + 40, n.y + 4, Math.min(300, n.w - 48), 36]
            : [n.x + 4, n.y + 2, n.w - 8, 32];
      else {
        const tb = caixaTexto(n);
        caixaT = [tb[0], tb[1], tb[2], tb[3]];
      }
      if (caixaT[3] < fs * 2.6) {
        const extra = fs * 2.6 - caixaT[3];
        caixaT = [caixaT[0], caixaT[1] - extra / 2, caixaT[2], fs * 2.6];
      }
    } else if (e) {
      const de = porId.get(e.from);
      const para = porId.get(e.to);
      if (de && para) {
        const mp = pontoMedio(pontosAresta(e, de, para));
        fs = 12;
        caixaT = [mp[0] - 70, mp[1] - 16, 140, 32];
      }
    }
    if (caixaT)
      estiloEdicao = {
        left: `${vista.x + caixaT[0] * k}px`,
        top: `${vista.y + caixaT[1] * k}px`,
        width: `${Math.max(40, caixaT[2] * k)}px`,
        height: `${Math.max(24, caixaT[3] * k)}px`,
        fontSize: `${fs * k}px`,
        textAlign: alinh,
        fontWeight: negrito ? 600 : 400,
        color: cor,
      };
  }

  return (
    <div
      ref={caixa}
      className={`pde-canvas-wrap${espaco ? ' pde-pan-mode' : ''}${a?.tipo === 'pan' ? ' pde-panning' : ''}${p.paletaArrastando ? ' pde-soltando' : ''}`}
      tabIndex={0}
      role="application"
      aria-label="Área de desenho do diagrama"
      aria-describedby="pdeAjudaDaTela"
      onKeyDown={(e) => {
        if (edicao) return;
        p.aoTeclar(e);
      }}
    >
      <svg
        ref={svgRef}
        className="pde-svg"
        width="100%"
        height="100%"
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoSoltar}
        onPointerLeave={() => {
          if (hover && !arrasto.current) setHover(null);
        }}
        onWheel={aoRodar}
        onDoubleClick={aoDuploClique}
        onContextMenu={(e) => e.preventDefault()}
        data-teste="tela-do-editor"
      >
        <defs>
          {cores.flatMap((cor) => marcadoresDaCor('pde', cor)).map((m, i) => elementoReact(m, i))}
          {grade && c.grid > 0 && (
            <>
              <pattern id="pde-grid" width={c.grid} height={c.grid} patternUnits="userSpaceOnUse">
                <path d={`M ${c.grid} 0 L 0 0 0 ${c.grid}`} fill="none" stroke="#dee2e6" strokeWidth={0.6} />
              </pattern>
              <pattern id="pde-grid-big" width={c.grid * 5} height={c.grid * 5} patternUnits="userSpaceOnUse">
                <rect width={c.grid * 5} height={c.grid * 5} fill="url(#pde-grid)" />
                <path
                  d={`M ${c.grid * 5} 0 L 0 0 0 ${c.grid * 5}`}
                  fill="none"
                  stroke="#ced4da"
                  strokeWidth={0.8}
                />
              </pattern>
            </>
          )}
        </defs>
        <g transform={`translate(${f(vista.x)},${f(vista.y)}) scale(${vista.k})`}>
          <g className="pde-bg">
            <rect
              x={0}
              y={0}
              width={c.w}
              height={c.h}
              fill={c.bg === 'none' ? '#ffffff' : c.bg}
              className="pde-page"
            />
            {grade && c.grid > 0 && (
              <rect x={0} y={0} width={c.w} height={c.h} fill="url(#pde-grid-big)" className="pde-gridrect" />
            )}
          </g>
          <g className="pd-lanes">
            {doc.nodes
              .filter((n) => n.type === 'lane')
              .map((n) => (
                <NoDesenhado key={n.id} no={n} />
              ))}
          </g>
          <g className="pd-edges">
            {doc.edges.map((e) => {
              const de = porId.get(e.from);
              const para = porId.get(e.to);
              return de && para ? <ArestaDesenhada key={e.id} aresta={e} de={de} para={para} /> : null;
            })}
          </g>
          <g className="pd-nodes">
            {doc.nodes
              .filter((n) => n.type !== 'lane')
              .map((n) => (
                <NoDesenhado key={n.id} no={n} />
              ))}
          </g>
          <g className="pde-overlay">
            {selNos.map((n) => (
              <rect
                key={`s${n.id}`}
                x={n.x - 2}
                y={n.y - 2}
                width={n.w + 4}
                height={n.h + 4}
                fill="none"
                stroke={AZUL}
                strokeWidth={1.5 / k}
                strokeDasharray={`${4 / k},${3 / k}`}
                pointerEvents="none"
              />
            ))}
            {selArestas.map((e) => {
              const de = porId.get(e.from);
              const para = porId.get(e.to);
              if (!de || !para) return null;
              const pts = pontosAresta(e, de, para);
              const d = pts.map((pt, i) => `${i ? ' L' : 'M'}${pt[0]},${pt[1]}`).join('');
              const pontas: [[number, number], 'from' | 'to'][] = [
                [pts[0]!, 'from'],
                [pts[pts.length - 1]!, 'to'],
              ];
              return (
                <g key={`a${e.id}`}>
                  <path
                    d={d}
                    fill="none"
                    stroke={AZUL}
                    strokeOpacity={0.35}
                    strokeWidth={8 / k}
                    pointerEvents="none"
                  />
                  {!ro &&
                    pontas.map(([pt, ponta]) => (
                      <circle
                        key={ponta}
                        cx={pt[0]}
                        cy={pt[1]}
                        r={6 / k}
                        fill="#fff"
                        stroke={AZUL}
                        strokeWidth={2 / k}
                        className="pde-edge-end"
                        data-edge={e.id}
                        data-end={ponta}
                      />
                    ))}
                </g>
              );
            })}
            {selNos.length === 1 &&
              !ro &&
              (() => {
                const n = selNos[0]!;
                const hs = 8 / k;
                const alcas: Record<string, [number, number]> = {
                  nw: [n.x, n.y],
                  n: [n.x + n.w / 2, n.y],
                  ne: [n.x + n.w, n.y],
                  e: [n.x + n.w, n.y + n.h / 2],
                  se: [n.x + n.w, n.y + n.h],
                  s: [n.x + n.w / 2, n.y + n.h],
                  sw: [n.x, n.y + n.h],
                  w: [n.x, n.y + n.h / 2],
                };
                return Object.entries(alcas).map(([h, [hx, hy]]) => (
                  <rect
                    key={h}
                    x={hx - hs / 2}
                    y={hy - hs / 2}
                    width={hs}
                    height={hs}
                    fill="#fff"
                    stroke={AZUL}
                    strokeWidth={1.5 / k}
                    className={`pde-handle pde-handle-${h}`}
                    data-handle={h}
                  />
                ));
              })()}
            {noDasPortas &&
              noDasPortas.type !== 'lane' &&
              LADOS.map((s) => {
                const pt = porta(noDasPortas, s);
                return (
                  <circle
                    key={s}
                    cx={pt[0]}
                    cy={pt[1]}
                    r={6 / k}
                    fill={AZUL}
                    fillOpacity={0.9}
                    stroke="#fff"
                    strokeWidth={1.5 / k}
                    className="pde-port"
                    data-node={noDasPortas.id}
                    data-side={s}
                  />
                );
              })}
            {a?.tipo === 'faixa' && a.ret && (
              <rect
                x={a.ret.x}
                y={a.ret.y}
                width={a.ret.w}
                height={a.ret.h}
                fill={AZUL}
                fillOpacity={0.08}
                stroke={AZUL}
                strokeWidth={1 / k}
                strokeDasharray={`${4 / k},${3 / k}`}
                pointerEvents="none"
              />
            )}
            {(a?.tipo === 'conectar' || a?.tipo === 'reconectar') &&
              (() => {
                const p1 = a.inicio;
                const alvo = a.alvo ? porId.get(a.alvo) : null;
                const p2: [number, number] = alvo && a.ladoAlvo ? porta(alvo, a.ladoAlvo) : a.atual;
                return (
                  <>
                    {alvo && a.ladoAlvo && (
                      <>
                        <rect
                          x={alvo.x - 3}
                          y={alvo.y - 3}
                          width={alvo.w + 6}
                          height={alvo.h + 6}
                          fill="none"
                          stroke="#2e7d32"
                          strokeWidth={2 / k}
                          pointerEvents="none"
                        />
                        <circle cx={p2[0]} cy={p2[1]} r={7 / k} fill="#2e7d32" pointerEvents="none" />
                      </>
                    )}
                    <line
                      x1={p1[0]}
                      y1={p1[1]}
                      x2={p2[0]}
                      y2={p2[1]}
                      stroke={AZUL}
                      strokeWidth={2 / k}
                      strokeDasharray={`${6 / k},${4 / k}`}
                      pointerEvents="none"
                    />
                  </>
                );
              })()}
          </g>
        </g>
      </svg>
      {edicao && (
        <textarea
          ref={areaTexto}
          className="pde-textedit"
          spellCheck={false}
          aria-label="Texto do elemento"
          style={estiloEdicao}
          value={edicao.valor}
          onChange={(e) => setEdicao({ ...edicao, valor: e.target.value })}
          onBlur={() => terminarEdicao(true)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
              e.preventDefault();
              terminarEdicao(false);
            } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              terminarEdicao(true);
            }
          }}
        />
      )}
    </div>
  );
});

function alternar(sel: string[], id: string): string[] {
  return sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
}

/** O nó sob um ponto: os de cima primeiro, as raias por último (nodeAt). */
export function noNoPonto(d: Diagrama, wx: number, wy: number): No | null {
  for (let i = d.nodes.length - 1; i >= 0; i--) {
    const n = d.nodes[i]!;
    if (n.type !== 'lane' && wx >= n.x && wx <= n.x + n.w && wy >= n.y && wy <= n.y + n.h) return n;
  }
  for (let i = d.nodes.length - 1; i >= 0; i--) {
    const n = d.nodes[i]!;
    if (n.type === 'lane' && wx >= n.x && wx <= n.x + n.w && wy >= n.y && wy <= n.y + n.h) return n;
  }
  return null;
}

/** O desenho de um tipo na paleta (o mesmo código das formas, em miniatura). */
export function DesenhoDaPaleta({ tipo }: { tipo: TipoNo }) {
  const d = TIPOS_NO[tipo];
  const sc = Math.min(84 / d.w, 48 / d.h);
  const n: No = {
    id: 'p',
    type: tipo,
    x: (100 - d.w * sc) / 2,
    y: (64 - d.h * sc) / 2,
    w: d.w * sc,
    h: d.h * sc,
    text: tipo === 'lane' ? 'Raia' : tipo === 'text' ? 'Texto' : '',
    ...(tipo === 'lane' ? { fontSize: 9 } : tipo === 'text' ? { fontSize: 14 } : {}),
  };
  const g = grupoDoNo(n, f);
  return (
    <svg viewBox="0 0 100 64" width={72} height={46} aria-hidden="true">
      <g>{g.filhos?.map((e, i) => elementoReact(e, i))}</g>
    </svg>
  );
}
