/**
 * Progresso dos planos (docs/porte-planejamento.md PL56–PL63): o cálculo do
 * app (progresso.ts) contra o golden da caracterização (27 casos, com as
 * exceções P3/P4/P5 de tests/caracterizacao/excecoes.json e a XPL8) e contra
 * o plan_recalc_progress do PHP de agora, rodado no 8.3 e no 8.4 com planos
 * aleatórios (árvores com pai de outro plano, cancelados, concluídos, ação
 * dentro de ação, prioridades desconhecidas e médias na borda do round).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { calcularProgresso, type LinhaProgresso } from '../../src/modulos/planejamento/progresso';
import { aleatorio, phpsDoTeste, rodarHarness, type Aleatorio } from '../apoio/planejamento';

const RAIZ = join(import.meta.dirname, '..', '..', '..', '..', '..');

interface ItemGolden {
  id: number;
  kind: string;
  parent_id: number | null;
  priority: string;
  progress: number;
  sort_order: number;
  status: string;
}

interface CasoGolden {
  id: string;
  entrada: { itens?: ItemGolden[] };
  saida: {
    retorno: number;
    estado_depois?: { itens_progress: Record<string, number> | []; plano_progress: number };
  };
}

const golden = JSON.parse(
  readFileSync(join(RAIZ, 'tests/caracterizacao/golden/planejamento.json'), 'utf8'),
) as {
  casos: CasoGolden[];
};
const excecoes = (
  JSON.parse(readFileSync(join(RAIZ, 'tests/caracterizacao/excecoes.json'), 'utf8')) as {
    excecoes: { alvo: string; id: string; saida_esperada: CasoGolden['saida'] }[];
  }
).excecoes.filter((e) => e.alvo === 'planejamento');

/** A ordem da consulta (sort_order, id) e o formato das linhas do app. */
function linhas(itens: readonly ItemGolden[]): LinhaProgresso[] {
  return [...itens]
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
    .map((i) => ({
      id: i.id,
      parentId: i.parent_id,
      kind: i.kind,
      status: i.status,
      priority: i.priority,
      progress: i.progress,
    }));
}

describe('golden da caracterização (PL62)', () => {
  it('tem os 27 casos e as 3 exceções do planejamento', () => {
    expect(golden.casos).toHaveLength(27);
    expect(excecoes.map((e) => e.id).sort()).toEqual([
      'plan_recalc_progress/acao_dentro_de_acao',
      'plan_recalc_progress/acao_dentro_de_acao_concluida',
      'plan_recalc_progress/acao_dentro_de_objetivo_cancelado',
    ]);
  });

  for (const caso of golden.casos) {
    it(caso.id, () => {
      const esperado = excecoes.find((e) => e.id === caso.id)?.saida_esperada ?? caso.saida;
      const itens = caso.entrada.itens ?? [];
      const r = calcularProgresso(linhas(itens));
      expect(r.progresso).toBe(esperado.retorno);
      if (!esperado.estado_depois) return;
      expect(esperado.estado_depois.plano_progress).toBe(r.progresso);
      const depois: Record<string, number> = Object.fromEntries(itens.map((i) => [String(i.id), i.progress]));
      for (const m of r.mudam) depois[String(m.id)] = m.depois;
      const gabarito = Array.isArray(esperado.estado_depois.itens_progress)
        ? {}
        : { ...esperado.estado_depois.itens_progress };
      // XPL8 (P2): contêiner limitado a 0–100 no app; o PHP grava 228.
      if (caso.id === 'plan_recalc_progress/progress_acima_de_100') {
        expect(gabarito['1']).toBe(228);
        gabarito['1'] = 100;
      }
      expect(depois).toEqual(gabarito);
    });
  }
});

// ------------------------------------------------------------------ aleatórios

const TIPOS = ['objective', 'goal', 'action', 'task'] as const;
const STATUS = ['pending', 'in_progress', 'done', 'cancelled'] as const;
const PRIORIDADES = ['low', 'medium', 'high'] as const;

/** Um plano aleatório sem ciclo (pai sempre anterior), às vezes com pai de outro plano. */
function planoAleatorio(g: Aleatorio): ItemGolden[] {
  const n = g.inteiro(0, 14);
  const itens: ItemGolden[] = [];
  let id = 100;
  for (let k = 0; k < n; k++) {
    // ids únicos e crescentes: id repetido seria um ciclo (XPL18), que derruba o PHP
    id += g.inteiro(1, 3);
    const anteriores = itens.map((i) => i.id);
    let pai: number | null = null;
    if (anteriores.length > 0 && g.chance(0.65)) pai = g.escolher(anteriores);
    else if (g.chance(0.08)) pai = -1;
    // progressos que dão médias na borda do round (x,5 e x,4999…)
    const progresso = g.chance(0.3)
      ? g.escolher([0, 1, 33, 40, 41, 50, 62, 63, 66, 67, 99, 100])
      : g.inteiro(0, 100);
    itens.push({
      id,
      kind: g.escolher(TIPOS),
      parent_id: pai,
      priority: g.chance(0.05) ? 'urgent' : g.escolher(PRIORIDADES),
      progress: progresso,
      sort_order: g.inteiro(0, 5),
      status: g.chance(0.6) ? g.escolher(['pending', 'in_progress'] as const) : g.escolher(STATUS),
    });
  }
  return itens;
}

describe('plan_recalc_progress do PHP × app, planos aleatórios', () => {
  for (const php of phpsDoTeste()) {
    it(`PHP ${php.perfil.versao}: 2000 planos`, () => {
      const g = aleatorio(php.perfil.versao === '8.3' ? 83 : 84);
      const planos = Array.from({ length: 2000 }, () => planoAleatorio(g));
      const casos = planos.map((itens) => ({
        tipo: 'progresso',
        itens: linhas(itens).map((l) => ({
          id: l.id,
          parent_id: l.parentId,
          kind: l.kind,
          status: l.status,
          priority: l.priority,
          progress: l.progress,
        })),
      }));
      const doPhp = rodarHarness<{
        progresso: number;
        mudam: { id: number; tipo: string; antes: number; depois: number }[];
      }>(php.bin, casos);
      let diferentes = 0;
      const primeiras: string[] = [];
      planos.forEach((itens, k) => {
        const r = calcularProgresso(linhas(itens), php.perfil);
        const p = doPhp[k]!;
        if (r.progresso !== p.progresso || JSON.stringify(r.mudam) !== JSON.stringify(p.mudam)) {
          diferentes++;
          if (primeiras.length < 3) primeiras.push(JSON.stringify({ itens, app: r, php: p }));
        }
      });
      expect(primeiras).toEqual([]);
      expect(diferentes).toBe(0);
    });
  }
});

describe('XPL18: ciclo de pais (só por edição direta no banco)', () => {
  it('o cálculo termina e o ciclo não entra na conta (no PHP, recursão sem fim — PDP15)', () => {
    const item = (id: number, parentId: number | null, kind: string, progress = 0): LinhaProgresso => ({
      id,
      parentId,
      kind,
      status: kind === 'action' ? 'in_progress' : 'pending',
      priority: 'medium',
      progress,
    });
    const r = calcularProgresso([
      item(1, 2, 'objective', 10),
      item(2, 1, 'goal', 20),
      item(4, 4, 'goal', 30),
      item(3, null, 'action', 40),
    ]);
    expect(r.progresso).toBe(40);
    // o ciclo 1 ⇄ 2 para no primeiro item repetido: 2 fica com o próprio valor e 1 com o de 2
    expect(r.mudam).toEqual([{ id: 1, tipo: 'objective', antes: 10, depois: 20 }]);
  });
});
