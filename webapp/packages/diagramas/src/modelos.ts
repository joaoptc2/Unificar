/**
 * Conteúdo dos modelos (PL143–PL147): a normalização dos modelos de plano e
 * de quadro (plan_normalize_template_items e plan_normalize_board_template,
 * modules/planejamento/lib.php:258-343), a lista de etiquetas
 * (plan_labels_list) e a validação do formulário de modelos
 * (plan_template_validate, pages/templates.php:31-88), com as mensagens do
 * PHP. Puras: a API grava, a tela pode pré-visualizar com o mesmo código.
 */
import { codificarJson, decodificarJson, paraTexto } from './json';
import {
  PERFIL_PADRAO,
  bytesUtf8,
  larguraMb,
  mbStrlen,
  mbSubstr,
  roundPhp,
  trimPhp,
  type PerfilPhp,
} from './php';
import { codificarDiagrama, validarDiagrama } from './validar';
import {
  ArrayPhp,
  FloatPhp,
  IntGrande,
  ehArray,
  ehNumerico,
  paraArray,
  paraFloat,
  textoEm,
  vazio,
  type ValorPhp,
} from './valor';

export const MODELO_MAX_BYTES = 524288;
export const MODELO_MAX_NOS = 400;
export const MODELO_MAX_ARESTAS = 800;
export const PROFUNDIDADE_MODELO = 64;

const TIPOS_ITEM = ['objective', 'goal', 'action', 'task'] as const;
const PRIORIDADES = ['low', 'medium', 'high'] as const;
const TIPOS_PLANO = ['work_plan', 'strategic', 'operational', 'project', 'pdca', 'other'] as const;
const TIPOS_QUADRO = ['kanban', 'scrum', 'custom'] as const;

export interface NoModelo {
  kind: string;
  title: string;
  description?: string;
  how_text?: string;
  where_text?: string;
  indicator?: string;
  responsible_name?: string;
  priority?: string;
  cost?: number;
  children?: NoModelo[];
}

export interface ColunaModelo {
  name: string;
  color?: string;
  wip_limit?: number;
  is_done?: 1;
}

export interface ModeloQuadro {
  kind: string;
  columns: ColunaModelo[];
  labels: string[];
  points: boolean;
  sprint_days?: number;
}

const INT_MAX = 9223372036854775807n;
const INT_MIN = -9223372036854775808n;

/** (int) $v do PHP 8 (64 bits). */
export function intPhp(v: ValorPhp): number {
  if (v === null || v === false) return 0;
  if (v === true) return 1;
  if (typeof v === 'number') return v;
  if (v instanceof IntGrande) return Number(v.texto);
  if (v instanceof FloatPhp) return floatParaInt(v.valor);
  if (v instanceof ArrayPhp) return v.tamanho > 0 ? 1 : 0;
  const m =
    /^[ \t\n\r\v\f]*([+-]?\d+)(\.\d*)?([eE][+-]?\d+)?/.exec(v) ??
    /^[ \t\n\r\v\f]*([+-]?)(\.\d+)([eE][+-]?\d+)?/.exec(v);
  if (!m) return 0;
  if (m[2] === undefined && m[3] === undefined) {
    let n = BigInt(m[1]!);
    if (n > INT_MAX) n = INT_MAX;
    if (n < INT_MIN) n = INT_MIN;
    return Number(n) || 0;
  }
  return floatParaInt(Number(m[0].trim()));
}

function floatParaInt(f: number): number {
  if (!Number.isFinite(f)) return 0;
  if (Math.abs(f) < 9.2e18) return Math.trunc(f) || 0;
  // fora do int64: aritmética modular, como o zend_dval_to_lval do 64 bits
  const n = BigInt.asIntN(64, BigInt(Math.trunc(f)));
  return Number(n) || 0;
}

/** plan_color_or_null: #rrggbb em minúsculas, ou null. */
export function corOuNulo(v: ValorPhp): string | null {
  const s = trimPhp(paraTexto(v)).toLowerCase();
  return /^#[0-9a-f]{6}$/.test(s) ? s : null;
}

/**
 * plan_labels_list: texto com vírgulas ou lista → até 30 etiquetas únicas de até 40 caracteres.
 *
 * seg2-01: o PHP confere a repetição com in_array a cada parte e só corta em 30 no fim — custo
 * quadrático no número de partes (199 mil caracteres: ~4 s, ~6 s no PHP 8.4). No processo único do
 * Node isso trava todos os pedidos. Aqui a repetição é conferida num Set e o laço para na 30ª
 * etiqueta: as 30 primeiras distintas são as mesmas do array_slice do PHP, com custo linear.
 */
export function listaEtiquetas(v: ValorPhp): string[] {
  const partes: ValorPhp[] = ehArray(v) ? v.valores() : paraTexto(v).split(',');
  const out: string[] = [];
  const vistas = new Set<string>();
  for (const p of partes) {
    const t = trimPhp(paraTexto(p));
    if (t !== '' && !vistas.has(t) && mbStrlen(t) <= 40) {
      vistas.add(t);
      out.push(t);
      if (out.length >= 30) break;
    }
  }
  return out;
}

/** plan_normalize_template_items($items, $depth). */
export function normalizarItensModelo(
  itens: ArrayPhp,
  nivel = 0,
  perfil: PerfilPhp = PERFIL_PADRAO,
): NoModelo[] {
  const out: NoModelo[] = [];
  if (nivel > 3) return out;
  for (const it of itens.valores()) {
    if (!ehArray(it)) continue;
    const titulo = trimPhp(paraTexto(it.ler('title') ?? ''));
    if (titulo === '') continue;
    const k = paraTexto(it.ler('kind') ?? '');
    const tipo = (TIPOS_ITEM as readonly string[]).includes(k) ? k : TIPOS_ITEM[Math.min(nivel, 3)]!;
    const no: NoModelo = { kind: tipo, title: mbSubstr(titulo, 300) };
    for (const f of ['description', 'how_text', 'where_text', 'indicator', 'responsible_name'] as const) {
      const val = trimPhp(paraTexto(it.ler(f) ?? ''));
      if (val !== '') no[f] = f === 'where_text' ? mbSubstr(val, 200) : mbSubstr(val, 2000);
    }
    const pr = it.ler('priority');
    if (pr !== null && textoEm(pr, PRIORIDADES)) no.priority = pr;
    const custo = it.ler('cost');
    if (custo !== null && ehNumerico(custo)) no.cost = roundPhp(paraFloat(custo), 2, perfil);
    const filhos = it.ler('children');
    if (!vazio(filhos) && ehArray(filhos)) {
      const f = normalizarItensModelo(filhos, nivel + 1, perfil);
      if (f.length > 0) no.children = f;
    }
    out.push(no);
    if (out.length >= 200) break;
  }
  return out;
}

/** plan_normalize_board_template($data). */
export function normalizarModeloQuadro(dados: ArrayPhp): ModeloQuadro {
  const colunas: ColunaModelo[] = [];
  for (const c of paraArray(dados.ler('columns')).valores()) {
    if (!ehArray(c)) continue;
    const nome = trimPhp(paraTexto(c.ler('name') ?? ''));
    if (nome === '') continue;
    const col: ColunaModelo = { name: mbSubstr(nome, 100) };
    const cor = corOuNulo(c.ler('color') ?? '');
    if (cor) col.color = cor;
    const wip = intPhp(c.ler('wip_limit') ?? 0);
    if (wip > 0) col.wip_limit = Math.min(wip, 999);
    if (!vazio(c.ler('is_done'))) col.is_done = 1;
    colunas.push(col);
    if (colunas.length >= 20) break;
  }
  const k = dados.ler('kind') ?? '';
  const out: ModeloQuadro = {
    kind: textoEm(k, TIPOS_QUADRO) ? k : 'kanban',
    columns: colunas,
    labels: listaEtiquetas(dados.ler('labels') ?? new ArrayPhp()),
    points: !vazio(dados.ler('points')),
  };
  const sprint = intPhp(dados.ler('sprint_days') ?? 0);
  if (sprint > 0) out.sprint_days = Math.min(sprint, 365);
  return out;
}

/** plan_json_decode: array do JSON, ou array vazio quando inválido/nulo (profundidade 512 do PHP). */
export function decodificarJsonModelo(json: string | null): ArrayPhp {
  if (json === null || trimPhp(json) === '') return new ArrayPhp();
  const d = decodificarJson(json, 512);
  return d !== undefined && ehArray(d) ? d : new ArrayPhp();
}

export type ResultadoModelo = { json: string } | { erro: string };

/** plan_template_validate($kind, $raw): o JSON normalizado ou a mensagem do PHP. */
export function validarModelo(
  tipo: string,
  bruto: string,
  perfil: PerfilPhp = PERFIL_PADRAO,
): ResultadoModelo {
  const grande = `O conteúdo do modelo é grande demais (máximo de ${MODELO_MAX_BYTES / 1024} KB).`;
  if (bytesUtf8(bruto) > MODELO_MAX_BYTES) return { erro: grande };
  const dados = decodificarJson(bruto, PROFUNDIDADE_MODELO);
  if (dados === undefined || !ehArray(dados)) return { erro: 'O conteúdo do modelo não é um JSON válido.' };
  let saida: unknown;
  if (tipo === 'plan') {
    const itens = normalizarItensModelo(paraArray(dados.ler('items')), 0, perfil);
    if (itens.length === 0)
      return { erro: 'Informe ao menos um item (objetivo/meta/ação) no modelo de plano.' };
    const k = dados.ler('kind') ?? '';
    saida = { kind: textoEm(k, TIPOS_PLANO) ? k : 'work_plan', items: itens };
  } else if (tipo === 'board') {
    const q = normalizarModeloQuadro(dados);
    if (q.columns.length === 0) return { erro: 'Informe ao menos uma coluna no modelo de quadro.' };
    saida = q;
  } else {
    const nos = dados.ler('nodes');
    if (!ehArray(nos)) {
      return { erro: 'O JSON do diagrama deve conter a lista "nodes" (e opcionalmente "edges" e "canvas").' };
    }
    if (nos.tamanho > MODELO_MAX_NOS) {
      return { erro: `O diagrama tem ${nos.tamanho} elementos — o máximo por modelo é ${MODELO_MAX_NOS}.` };
    }
    const arestas = paraArray(dados.ler('edges'));
    if (arestas.tamanho > MODELO_MAX_ARESTAS) {
      return { erro: `O diagrama tem conexões demais — o máximo por modelo é ${MODELO_MAX_ARESTAS}.` };
    }
    for (const [k, n] of nos.entradas()) {
      if (!ehArray(n)) return { erro: `O elemento nº ${intPhp(k) + 1} do diagrama é inválido.` };
    }
    for (const [k, e] of arestas.entradas()) {
      if (!ehArray(e)) return { erro: `A conexão nº ${intPhp(k) + 1} do diagrama é inválida.` };
    }
    const json = codificarDiagrama(validarDiagrama(dados, perfil));
    return bytesUtf8(json) > MODELO_MAX_BYTES ? { erro: grande } : { json };
  }
  const json = codificarJson(saida);
  return bytesUtf8(json) > MODELO_MAX_BYTES ? { erro: grande } : { json };
}

/**
 * mb_strimwidth($s, 0, $largura, '…'): a largura de cada code point é a do
 * mb_strwidth daquele PHP (a tabela gerada dos próprios binários — fid1-01;
 * a lista de faixas escrita à mão contava emoji como ✅ ⭐ 🚀 com 1). O perfil
 * padrão é o 8.4, o da produção.
 */
export function cortarLargura(
  s: string,
  largura: number,
  marca = '…',
  perfil: PerfilPhp = PERFIL_PADRAO,
): string {
  const larg = (cp: number) => larguraMb(cp, perfil);
  const cps = [...s].map((c) => c.codePointAt(0)!);
  const total = cps.reduce((a, c) => a + larg(c), 0);
  if (total <= largura) return s;
  const lm = [...marca].reduce((a, c) => a + larg(c.codePointAt(0)!), 0);
  let w = 0;
  let r = '';
  for (const cp of cps) {
    if (w + larg(cp) > largura - lm) break;
    w += larg(cp);
    r += String.fromCodePoint(cp);
  }
  return r + marca;
}
