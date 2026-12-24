/**
 * Diferencial do motor de fórmulas (docs/porte-documentos-parte2.md, DI51–
 * DI59, §7.1): o módulo único do app (packages/shared/src/documentos/
 * formula.ts) contra
 *  1. o golden tests/caracterizacao/golden/formula.json (197 casos), com as
 *     saídas aprovadas de excecoes.json (F1–F11) — a especificação
 *     executável (README da caracterização: número por valor, exceção por
 *     mensagem);
 *  2. o formula.php do PHP 8.4 (o da produção; o do PATH sem ele) em 20 000
 *     expressões sorteadas com semente fixa: formula_evaluate,
 *     formula_validate e formula_extract_variables. Valor por igualdade
 *     exata; com potência, até 1 ulp de diferença (o pow() da libm do PHP e o
 *     do V8 podem diferir no último bit), contado e limitado.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Documentos } from '@unificar/shared';
import { sorteador, escolher } from '../apoio/nucleo';
import { RAIZ } from '../apoio/servidorPhp';
import { PHP_84, consultarDocumentos2Php, lerNumeroPhp, ulps, type NumeroPhp } from '../apoio/documentos2';

const { avaliarFormula, validarFormula, variaveisDaFormula, ErroFormula } = Documentos;

interface Caso {
  id: string;
  entrada: {
    expressao: string;
    funcao: 'formula_evaluate' | 'formula_validate' | 'formula_extract_variables';
    variaveis?: Record<string, unknown> | unknown[];
    permitidas?: string[];
  };
  saida: Record<string, unknown>;
}

const golden = JSON.parse(
  readFileSync(resolve(RAIZ, 'tests/caracterizacao/golden/formula.json'), 'utf8'),
) as {
  casos: Caso[];
};
const excecoes = JSON.parse(readFileSync(resolve(RAIZ, 'tests/caracterizacao/excecoes.json'), 'utf8')) as {
  excecoes: { alvo: string; id: string; saida_esperada?: Record<string, unknown> }[];
};
const esperadas = new Map(
  excecoes.excecoes.filter((e) => e.alvo === 'formula').map((e) => [e.id, e.saida_esperada]),
);

/**
 * O `(string) $expression` do PHP para as entradas do golden que não são
 * texto (evaluate/tipo/*): a API só passa texto, então a conversão fica no
 * comparador.
 */
function textoComoPhp(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined || v === false) return '';
  if (v === true) return '1';
  if (typeof v === 'number') return Documentos.floatParaTextoPhp(v);
  // Arrays e objetos do JSON chegam ao PHP como array: (string) dá "Array".
  if (typeof v === 'object') return 'Array';
  return typeof v === 'bigint' ? v.toString() : '';
}

/** O que o porte devolve no formato do golden. */
function saidaDoPorte(c: Caso): Record<string, unknown> {
  const e = c.entrada;
  const expressao = textoComoPhp(e.expressao);
  try {
    if (e.funcao === 'formula_extract_variables') return { retorno: variaveisDaFormula(expressao) };
    if (e.funcao === 'formula_validate') return { retorno: validarFormula(expressao, e.permitidas ?? []) };
    const vars = Array.isArray(e.variaveis) ? {} : ((e.variaveis ?? {}) as Record<string, number | string>);
    const v = avaliarFormula(expressao, vars);
    if (!Number.isFinite(v))
      return { retorno: { $nao_finito: Number.isNaN(v) ? 'NAN' : v > 0 ? 'INF' : '-INF' } };
    return { retorno: v };
  } catch (err) {
    if (err instanceof ErroFormula)
      return { excecao: { classe: 'InvalidArgumentException', mensagem: err.message } };
    throw err;
  }
}

/** Igualdade do golden (README da caracterização): número por valor, objeto sem ordem, [] ≡ {}. */
function igual(a: unknown, b: unknown): boolean {
  const vazio = (x: unknown) => x !== null && typeof x === 'object' && Object.keys(x).length === 0;
  if (vazio(a) && vazio(b)) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => igual(x, b[i]));
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return (
      ka.length === kb.length &&
      ka.every(
        (k) =>
          Object.hasOwn(b, k) && igual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
      )
    );
  }
  return a === b;
}

describe('fórmulas: golden da caracterização (DI58)', () => {
  it('os 197 casos, com as saídas aprovadas de excecoes.json', () => {
    expect(golden.casos).toHaveLength(197);
    const divergentes: string[] = [];
    let comExcecao = 0;
    for (const c of golden.casos) {
      const { avisos: _ignorado, ...saida } = c.saida;
      const esperada = esperadas.get(c.id) ?? saida;
      if (esperadas.has(c.id)) comExcecao++;
      const obtida = saidaDoPorte(c);
      if (!igual(obtida, esperada))
        divergentes.push(`${c.id}: ${JSON.stringify(obtida)} ≠ ${JSON.stringify(esperada)}`);
    }
    expect(divergentes).toEqual([]);
    // F1–F11: os 35 ids aprovados existem no golden e foram cobrados com a saída nova.
    expect(comExcecao).toBe(35);
  });
});

// ---------------------------------------------------------------------------
// Gerador de expressões
// ---------------------------------------------------------------------------

const NOMES = ['a', 'b', 'c', 'x1', 'taxa_b', 'meta', '_y'];
const ESTRANHOS = [
  '%',
  '&',
  '"',
  '#',
  '=',
  '!',
  '<',
  'é',
  'ç',
  '²',
  '×',
  '−',
  '\u00a0',
  '\u200b',
  '\ufeff',
  '\t',
  '\n',
  ';',
  '[',
  'π',
  '中',
  '😀',
];

function gerarNumero(r: () => number): string {
  const tipo = Math.floor(r() * 12);
  switch (tipo) {
    case 0:
      return String(Math.floor(r() * 10));
    case 1:
      return `${Math.floor(r() * 1000)},${Math.floor(r() * 100)}`;
    case 2:
      return `${Math.floor(r() * 100)}.${Math.floor(r() * 1000)}`;
    case 3:
      return escolher(r, ['1.000', '10.000', '1,000', '1.2.3', '1.234,56', '2,5', '.5', '5.', '0', '00.5']);
    case 4:
      return String(Math.floor(r() * 1e6));
    case 5:
      return escolher(r, ['1e5', '1e400', '9'.repeat(400), '0.1', '3.14159', '100', '1.005']);
    default:
      return String(Math.floor(r() * 50));
  }
}

function gerarExpressao(r: () => number, profundidade = 0): string {
  const p = r();
  if (profundidade > 3 || p < 0.3) {
    return r() < 0.5 ? gerarNumero(r) : escolher(r, NOMES);
  }
  if (p < 0.55) {
    const op = escolher(r, ['+', '-', '*', '/', '^', '+', '-', '*', '/']);
    const esp = escolher(r, ['', ' ', ' ', '  ']);
    return `${gerarExpressao(r, profundidade + 1)}${esp}${op}${esp}${gerarExpressao(r, profundidade + 1)}`;
  }
  if (p < 0.65) return `(${gerarExpressao(r, profundidade + 1)})`;
  if (p < 0.72) return `${escolher(r, ['-', '+', '- ', '--'])}${gerarExpressao(r, profundidade + 1)}`;
  if (p < 0.85) {
    const f = escolher(r, ['abs', 'round', 'sqrt', 'min', 'max', 'floor', 'pow']);
    const argc = f === 'min' || f === 'max' || f === 'pow' ? 2 : 1;
    const args = Array.from(
      { length: r() < 0.15 ? argc + 1 : r() < 0.1 ? Math.max(0, argc - 1) : argc },
      () => gerarExpressao(r, profundidade + 1),
    );
    const sep = escolher(r, [', ', ',', ' , ']);
    if (r() < 0.05) return `${f} ${args[0] ?? ''}`;
    return `${f}${r() < 0.1 ? ' ' : ''}(${args.join(sep)})`;
  }
  if (p < 0.9) {
    // ruído: um caractere fora da gramática no meio
    // (pelos pontos de código: partir um par substituto não é texto UTF-8)
    const e = Array.from(gerarExpressao(r, profundidade + 1));
    const i = Math.floor(r() * (e.length + 1));
    return [...e.slice(0, i), escolher(r, ESTRANHOS), ...e.slice(i)].join('');
  }
  if (p < 0.95) return `${gerarExpressao(r, profundidade + 1)} ${gerarExpressao(r, profundidade + 1)}`;
  // parêntese solto, vírgula fora de função
  return (
    escolher(r, ['(', ')', ',', '()', 'a)', '(a', ',a', 'max(1,5)', 'round(x*100,2)']) +
    gerarExpressao(r, profundidade + 1)
  );
}

function gerarVars(r: () => number): Record<string, number | string> {
  const v: Record<string, number | string> = {};
  for (const n of NOMES) {
    const q = r();
    if (q < 0.1) continue; // ausente
    if (q < 0.15) v[n] = escolher(r, ['1,5', 'abc', '', ' 2.5', '1e3', '-0', '7 dias']);
    else if (q < 0.2) v[n] = 0;
    else if (q < 0.25) v[n] = -Math.floor(r() * 100);
    else v[n] = Math.round(r() * 100000) / 100;
  }
  return v;
}

describe('fórmulas: contra o formula.php em expressões sorteadas (DI51–DI57)', () => {
  it('20 000 expressões: avaliar, validar e extrair variáveis', { timeout: 300_000 }, () => {
    const r = sorteador(20261222);
    const casos = Array.from({ length: 20_000 }, () => {
      const expr = r() < 0.03 ? escolher(r, ['', '   ', '\t a + b \n', '\u00a0a']) : gerarExpressao(r);
      const vars = gerarVars(r);
      const nomes = NOMES.filter(() => r() < 0.8);
      return { expr, vars, nomes };
    });
    const resultados: {
      avaliar: { ok: NumeroPhp } | { erro: string; classe: string };
      validar: string | null;
      variaveis: string[];
    }[] = [];
    // Lotes de 2 000: um processo PHP por lote.
    for (let i = 0; i < casos.length; i += 2000) {
      const lote = casos.slice(i, i + 2000).map((c) => ({
        expr: c.expr,
        nomes: c.nomes,
        vars: Object.fromEntries(
          Object.entries(c.vars).map(([k, v]) => [k, typeof v === 'number' ? `n:${String(v)}` : v]),
        ),
      }));
      resultados.push(
        ...consultarDocumentos2Php<(typeof resultados)[number][]>(
          [{ tipo: 'formulas', casos: lote }],
          PHP_84 ?? undefined,
        )[0]!,
      );
    }
    const divergencias: string[] = [];
    let comPotencia = 0;
    let erros = 0;
    for (let i = 0; i < casos.length; i++) {
      const c = casos[i]!;
      const php = resultados[i]!;
      // avaliar
      let porte: { ok: number } | { erro: string };
      try {
        porte = { ok: avaliarFormula(c.expr, c.vars) };
      } catch (e) {
        if (!(e instanceof ErroFormula)) throw e;
        porte = { erro: e.message };
      }
      if ('erro' in php.avaliar) {
        erros++;
        if (!('erro' in porte) || porte.erro !== php.avaliar.erro) {
          divergencias.push(
            `avaliar ${JSON.stringify(c.expr)}: ${JSON.stringify(porte)} ≠ erro ${php.avaliar.erro}`,
          );
        }
      } else {
        const esperado = lerNumeroPhp(php.avaliar.ok)!;
        if (!('ok' in porte)) {
          divergencias.push(`avaliar ${JSON.stringify(c.expr)}: ${porte.erro} ≠ ${esperado}`);
        } else if (porte.ok !== esperado) {
          const d = ulps(porte.ok, esperado);
          if (c.expr.includes('^') && d <= 1) comPotencia++;
          else divergencias.push(`avaliar ${JSON.stringify(c.expr)}: ${porte.ok} ≠ ${esperado} (${d} ulp)`);
        }
      }
      // validar e extrair
      const v = validarFormula(c.expr, c.nomes);
      if (v !== php.validar) divergencias.push(`validar ${JSON.stringify(c.expr)}: ${v} ≠ ${php.validar}`);
      const x = variaveisDaFormula(c.expr);
      if (JSON.stringify(x) !== JSON.stringify(php.variaveis)) {
        divergencias.push(
          `extrair ${JSON.stringify(c.expr)}: ${JSON.stringify(x)} ≠ ${JSON.stringify(php.variaveis)}`,
        );
      }
    }
    expect(divergencias.slice(0, 20)).toEqual([]);
    // O gerador cobre os dois lados: erros e números.
    expect(erros).toBeGreaterThan(5000);
    expect(casos.length - erros).toBeGreaterThan(3000);
    // Diferença de 1 ulp só em potência, e rara.
    expect(comPotencia).toBeLessThan(casos.length / 1000);
  });

  it('roda com o PHP da produção (8.4) quando ele existe', () => {
    if (!PHP_84) return;
    expect(PHP_84).toMatch(/php/);
  });
});
