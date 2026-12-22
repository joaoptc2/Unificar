/**
 * Diferencial da análise estatística e dos modelos de indicador
 * (docs/porte-documentos-parte2.md, DI44–DI50, DI75–DI77, §7.1). Não há
 * golden da análise: o analysis.php roda sobre séries sorteadas (vazia, 1,
 * 2, constante, zeros, negativas, grandes, DECIMAL vindo como texto) com
 * metas, tolerâncias e direções sorteadas — inclusive target com tolerância
 * 0 e direção desconhecida — e cada campo é comparado com o analise.ts por
 * igualdade exata do double. Única exceção (XI30): o desvio padrão, que o
 * PHP calcula com `** 2` (o pow() da libm erra o último bit em ~0,08% dos
 * quadrados) e o app com o produto — diferença de poucos ulps, contada.
 */
import { describe, expect, it } from 'vitest';
import { Documentos } from '@unificar/shared';
import { escolher, sorteador } from '../apoio/nucleo';
import { consultarDocumentos2Php, numerosDoPhp, ulps } from '../apoio/documentos2';

const D = Documentos;

interface CasoAnalise {
  valores: string[];
  meta: string | null;
  direcao: string;
  tolerancia: string;
}

function serieSorteada(r: () => number): string[] {
  const tipo = Math.floor(r() * 10);
  const n = escolher(r, [0, 1, 2, 3, 5, 12, 30, 100, 400]);
  const valores: number[] = [];
  for (let i = 0; i < n; i++) {
    switch (tipo) {
      case 0:
        valores.push(42.5);
        break; // constante
      case 1:
        valores.push(0);
        break;
      case 2:
        valores.push(-Math.floor(r() * 1e6) / 1e4);
        break;
      case 3:
        valores.push(Math.floor(r() * 1e14) / 1e4); // grandes (DECIMAL 15,4)
        break;
      case 4:
        valores.push(Math.floor(r() * 3) - 1);
        break;
      default:
        valores.push(Math.floor(r() * 200000) / 1e4 + (r() < 0.1 ? 1000 : 0));
    }
  }
  // Como o banco devolve: DECIMAL(15,4) em texto.
  return valores.map((v) => v.toFixed(4));
}

describe('análise estatística: analysis.php × analise.ts (DI44–DI49)', () => {
  it('3 000 séries sorteadas com metas, tolerâncias e direções', () => {
    const r = sorteador(4449);
    const casos: CasoAnalise[] = Array.from({ length: 3000 }, () => ({
      valores: serieSorteada(r),
      meta: escolher(r, [null, '', '95.0000', '0.0000', '10.5000', '-3.0000', '1000.0000', '42.5000']),
      direcao: escolher(r, ['higher_better', 'lower_better', 'target', 'target', 'desconhecida']),
      tolerancia: escolher(r, ['0.0000', '0.0000', '1.0000', '2.5000', '0.0001', '100.0000']),
    }));
    const [php] = consultarDocumentos2Php<unknown[]>([{ tipo: 'analise', casos }]);
    const divergentes: string[] = [];
    let desvioComUlps = 0;
    casos.forEach((c, i) => {
      const valores = c.valores.map((v) => D.floatPhp(v));
      const a = D.analiseCompleta(valores, c.meta, c.direcao, c.tolerancia);
      const p = numerosDoPhp(php![i]) as {
        stats: Record<string, number | null>;
        trend: { direction: string; slope: number; pct_change: number };
        compare: Record<string, number | null>;
        goal_status: string | null;
        goal_pct: number | null;
      };
      const comparar = (nome: string, x: number | null, y: number | null) => {
        if (x === null || y === null ? x !== y : x !== y) divergentes.push(`${i} ${nome}: ${x} ≠ ${y}`);
      };
      const e = a.estatisticas;
      comparar('count', e.contagem, p.stats.count!);
      comparar('mean', e.media, p.stats.mean ?? null);
      comparar('median', e.mediana, p.stats.median ?? null);
      comparar('min', e.minimo, p.stats.min ?? null);
      comparar('max', e.maximo, p.stats.max ?? null);
      comparar('sum', e.soma, p.stats.sum!);
      comparar('first', e.primeiro, p.stats.first ?? null);
      comparar('last', e.ultimo, p.stats.last ?? null);
      const dp = p.stats.stddev ?? null;
      if (e.desvio !== dp) {
        if (e.desvio !== null && dp !== null && ulps(e.desvio, dp) <= 8) desvioComUlps++;
        else divergentes.push(`${i} stddev: ${e.desvio} ≠ ${dp}`);
      }
      if (a.tendencia.direcao !== p.trend.direction) divergentes.push(`${i} direction`);
      comparar('slope', a.tendencia.inclinacao, p.trend.slope);
      comparar('pct_change', a.tendencia.variacaoPct, p.trend.pct_change);
      comparar('current', a.comparacao.atual, p.compare.current ?? null);
      comparar('previous', a.comparacao.anterior, p.compare.previous ?? null);
      comparar('delta', a.comparacao.variacao, p.compare.delta ?? null);
      comparar('delta_pct', a.comparacao.variacaoPct, p.compare.delta_pct ?? null);
      if (a.situacao !== p.goal_status)
        divergentes.push(`${i} goal_status: ${a.situacao} ≠ ${p.goal_status}`);
      comparar('goal_pct', a.pctNaMeta, p.goal_pct);
    });
    expect(divergentes.slice(0, 20)).toEqual([]);
    // XI30: o desvio difere em poucos ulps numa fração pequena das séries.
    expect(desvioComUlps).toBeLessThan(casos.length / 10);
  });

  it('stats_goal_status como o controller chama (valor float, meta em texto ou nula, tolerância float)', () => {
    const r = sorteador(46);
    const casos = Array.from<unknown, [string, string | null, string, number]>({ length: 2000 }, () => [
      String(Math.floor(r() * 2000) / 10 - 50),
      escolher(r, [null, '', '50.0000', '0.0000', '-10.0000', '99.9999']),
      escolher(r, ['higher_better', 'lower_better', 'target', 'outra', '']),
      escolher(r, [0, 0.5, 1, 10, -1]),
    ]);
    const [php] = consultarDocumentos2Php<(string | null)[]>([{ tipo: 'situacao', casos }]);
    const divergentes = casos.filter(([v, m, d, t], i) => D.situacaoDaMeta(Number(v), m, d, t) !== php![i]);
    expect(divergentes).toEqual([]);
  });
});

describe('modelos de indicador (DI75–DI77)', () => {
  it('o catálogo é o indicator_templates() do PHP: os mesmos 34, na mesma ordem e com os mesmos números', () => {
    const [php] = consultarDocumentos2Php<{
      modelos: Record<string, Record<string, unknown>>;
      categorias: string[];
    }>([{ tipo: 'modelos' }]);
    const slugs = Object.keys(php!.modelos);
    expect(D.MODELOS_INDICADOR.map((m) => m.slug)).toEqual(slugs);
    expect(D.MODELOS_INDICADOR).toHaveLength(34);
    expect(D.categoriasDosModelos()).toEqual(php!.categorias);
    expect(D.categoriasDosModelos()).toHaveLength(10);
    for (const m of D.MODELOS_INDICADOR) {
      const t = php!.modelos[m.slug]!;
      expect({
        nome: m.nome,
        categoria: m.categoria,
        periodicidade: m.periodicidade,
        unidade: m.unidade,
        descricao: m.descricao,
        formula: m.formula,
        variaveis: m.variaveis,
        meta: m.meta,
        direcao: m.direcao,
        tolerancia: m.tolerancia,
        referencia: m.referencia,
        fonteReferencia: m.fonteReferencia,
        acreditacao: m.acreditacao,
        tipoGrafico: m.tipoGrafico,
        casas: m.casas,
      }).toEqual({
        nome: t.name,
        categoria: t.category,
        periodicidade: t.type,
        unidade: t.unit,
        descricao: t.description,
        formula: t.formula,
        variaveis: (t.variables as { code: string; label: string; unit?: string }[]).map((v) => ({
          codigo: v.code,
          rotulo: v.label,
          unidade: v.unit ?? '',
        })),
        meta: t.goal ?? null,
        direcao: t.goal_direction ?? 'higher_better',
        tolerancia: t.goal_tolerance ?? 0,
        referencia: t.benchmark ?? null,
        fonteReferencia: t.benchmark_source ?? null,
        acreditacao: t.accreditation ?? null,
        tipoGrafico: t.chart_type ?? 'line',
        casas: t.decimal_places ?? 2,
      });
      expect(D.ModeloIndicador.safeParse(m).success).toBe(true);
    }
  });

  it('cada fórmula de modelo passa em validarFormula com as variáveis do próprio modelo (DI77)', () => {
    const recusadas = D.MODELOS_INDICADOR.filter(
      (m) =>
        D.validarFormula(
          m.formula,
          m.variaveis.map((v) => v.codigo),
        ) !== null,
    ).map((m) => m.slug);
    expect(recusadas).toEqual([]);
    expect(D.acharModelo('taxa_ocupacao')?.nome).toBe('Taxa de Ocupação Hospitalar');
    expect(D.acharModelo('TAXA_OCUPACAO')).toBeNull();
  });
});
