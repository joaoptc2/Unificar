/**
 * Progresso do plano — porte de plan_recalc_progress (modules/planejamento/
 * lib.php:443-601; PL56–PL63), com as decisões já tomadas no PHP: P3
 * (ramo cancelado fora da conta), P4 (ação dentro de ação conta uma vez),
 * P5 (concluído acima vale 100), DP-26 (ação cancelada sai; com alguma ação,
 * só as ações contam — padrão a confirmar pelo dono: o filtro `contaComoAcao`
 * é o lugar da troca), DP-40 e DP-46 (round(round(x, 9))). Diferenças, só no
 * app: XPL8 (P2: o progresso dos contêineres é limitado a 0–100) e XPL18
 * (ciclo de pais não derruba o pedido: o item revisitado fica fora da conta).
 *
 * `calcularProgresso` é puro (conferido contra o PHP no diferencial);
 * `recalcularPlano` lê os itens e grava como o PHP: os contêineres que
 * mudaram, um UPDATE cada, na ordem do cálculo, e o progresso do plano.
 */
import { asc, eq, sql } from 'drizzle-orm';
import { planPlanItems, planPlans, type Db } from '@unificar/db';
import { PERFIL_PADRAO, roundPhp, type PerfilPhp } from '@unificar/diagramas';

export interface LinhaProgresso {
  id: number;
  parentId: number | null;
  kind: string;
  status: string;
  priority: string;
  progress: number;
}

export interface MudancaItem {
  id: number;
  tipo: string;
  antes: number;
  depois: number;
}

const PESOS: Record<string, number> = { low: 1, medium: 2, high: 3 };
const peso = (p: string): number => PESOS[p] ?? 2;

/** (int) round(round($v, 9)) do perfil. */
const arredondar = (v: number, perfil: PerfilPhp): number =>
  Math.trunc(roundPhp(roundPhp(v, 9, perfil), 0, perfil)) || 0;

/**
 * DP-26 (padrão a confirmar pelo dono): entra na conta do plano a ação não
 * cancelada sem nada cancelado acima e sem outra ação acima.
 */
function contaComoAcao(
  r: LinhaProgresso,
  acimaE: (pred: (a: LinhaProgresso) => boolean) => boolean,
): boolean {
  return (
    r.kind === 'action' &&
    r.status !== 'cancelled' &&
    !acimaE((a) => a.status === 'cancelled' || a.kind === 'action')
  );
}

/** Linhas na ordem sort_order, id (a ordem decide a ordem das somas em ponto flutuante). */
export function calcularProgresso(
  linhas: readonly LinhaProgresso[],
  perfil: PerfilPhp = PERFIL_PADRAO,
): { progresso: number; mudam: MudancaItem[] } {
  const porId = new Map<number, LinhaProgresso>();
  const filhos = new Map<number, number[]>();
  for (const r of linhas) {
    porId.set(r.id, r);
    const pai = r.parentId ?? 0;
    const l = filhos.get(pai);
    if (l) l.push(r.id);
    else filhos.set(pai, [r.id]);
  }
  const efetivo = new Map<number, number>();
  const naPilha = new Set<number>();
  const calc = (id: number): number | null => {
    const r = porId.get(id)!;
    if (r.status === 'cancelled') return null;
    if (r.status === 'done') return 100.0;
    const kids = filhos.get(id) ?? [];
    if (kids.length === 0) return r.progress;
    // XPL18: ciclo de pais (só por edição direta no banco) — no PHP, recursão sem fim.
    if (naPilha.has(id)) return null;
    naPilha.add(id);
    let soma = 0.0;
    let w = 0;
    for (const k of kids) {
      const v = calc(k);
      if (v === null) continue;
      const wt = peso(porId.get(k)!.priority);
      soma += v * wt;
      w += wt;
    }
    naPilha.delete(id);
    const val = w > 0 ? soma / w : r.progress;
    // a posição é a da primeira vez (o $eff[$id] = do PHP); o valor, o último
    efetivo.set(id, val);
    return val;
  };
  const acimaE = (r: LinhaProgresso, pred: (a: LinhaProgresso) => boolean): boolean => {
    const vistos = new Set<number>();
    let p = r.parentId ?? 0;
    while (p && porId.has(p) && !vistos.has(p)) {
      const a = porId.get(p)!;
      if (pred(a)) return true;
      vistos.add(p);
      p = a.parentId ?? 0;
    }
    return false;
  };

  const acoes = linhas.filter((r) => contaComoAcao(r, (pred) => acimaE(r, pred)));
  const conjunto = acoes.length > 0 ? acoes : linhas.filter((r) => (r.parentId ?? 0) === 0);
  let soma = 0.0;
  let w = 0;
  for (const r of conjunto) {
    let v = calc(r.id);
    if (v !== null && acimaE(r, (a) => a.status === 'done')) v = 100.0;
    if (v === null) continue;
    const wt = peso(r.priority);
    soma += v * wt;
    w += wt;
  }
  for (const id of porId.keys()) {
    if ((filhos.get(id)?.length ?? 0) > 0 && !efetivo.has(id)) calc(id);
  }
  let progresso = w > 0 ? arredondar(soma / w, perfil) : 0;
  progresso = Math.max(0, Math.min(100, progresso));

  const mudam: MudancaItem[] = [];
  for (const [id, val] of efetivo) {
    const r = porId.get(id)!;
    if ((filhos.get(id)?.length ?? 0) > 0 && r.status !== 'done' && r.status !== 'cancelled') {
      // XPL8 (P2): limitado a 0–100 — o PHP grava, por exemplo, 228.
      const p = Math.max(0, Math.min(100, arredondar(val, perfil)));
      if (p !== r.progress) mudam.push({ id, tipo: r.kind, antes: r.progress, depois: p });
    }
  }
  return { progresso, mudam };
}

/** Os itens do plano na ordem do cálculo. */
export async function linhasDoPlano(db: Db, planoId: number): Promise<LinhaProgresso[]> {
  const i = planPlanItems;
  return db
    .select({
      id: i.id,
      parentId: i.parentId,
      kind: i.kind,
      status: i.status,
      priority: i.priority,
      progress: i.progress,
    })
    .from(i)
    .where(eq(i.planId, planoId))
    .orderBy(asc(i.sortOrder), asc(i.id));
}

/** plan_recalc_progress($planId, $gravar). */
export async function recalcularPlano(
  db: Db,
  planoId: number,
  gravar = true,
): Promise<{ progresso: number; mudam: MudancaItem[] }> {
  const r = calcularProgresso(await linhasDoPlano(db, planoId));
  if (gravar) {
    for (const m of r.mudam) {
      await db.update(planPlanItems).set({ progress: m.depois }).where(eq(planPlanItems.id, m.id));
    }
    await db
      .update(planPlans)
      .set({ progress: sql`${r.progresso}` })
      .where(eq(planPlans.id, planoId));
  }
  return r;
}
