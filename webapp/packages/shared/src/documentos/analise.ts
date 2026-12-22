/**
 * Análise estatística das séries de indicadores — porte de
 * M/includes/analysis.php (docs/porte-documentos-parte2.md, DI44–DI50).
 * Funções puras sobre números (os DECIMAL do banco já convertidos pelo
 * `(float)` do PHP), com a MESMA ordem de operações do PHP, para dar os
 * mesmos doubles. Não há golden: o diferencial
 * (apps/api/test/diferencial/documentos-analise.test.ts) compara com o
 * analysis.php em séries sorteadas.
 *
 * Única diferença numérica (XI30): o desvio padrão soma `(v - média) * (v -
 * média)`; o PHP soma `($v - $mean) ** 2`, que passa pelo pow() da libm e
 * erra o último bit em cerca de 0,08% dos quadrados. O produto é o valor
 * correto; a diferença fica abaixo de 1e-15 relativo, invisível nas casas
 * mostradas.
 */
import type { DirecaoTendencia, SituacaoMeta } from './indicadores';

export interface Estatisticas {
  contagem: number;
  media: number | null;
  mediana: number | null;
  minimo: number | null;
  maximo: number | null;
  soma: number;
  desvio: number | null;
  primeiro: number | null;
  ultimo: number | null;
}

/** array_sum do PHP: soma da esquerda para a direita a partir de 0. */
function somar(valores: readonly number[]): number {
  let s = 0;
  for (const v of valores) s += v;
  return s;
}

/** stats_describe (DI44): desvio AMOSTRAL (0 com um valor), mediana da cópia ordenada. */
export function estatisticas(valores: readonly number[]): Estatisticas {
  const n = valores.length;
  if (n === 0) {
    return {
      contagem: 0,
      media: null,
      mediana: null,
      minimo: null,
      maximo: null,
      soma: 0,
      desvio: null,
      primeiro: null,
      ultimo: null,
    };
  }
  const soma = somar(valores);
  const media = soma / n;
  let variancia = 0;
  for (const v of valores) {
    const d = v - media;
    variancia += d * d;
  }
  const desvio = n > 1 ? Math.sqrt(variancia / (n - 1)) : 0;
  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(n / 2);
  const mediana = n % 2 ? ordenados[meio]! : (ordenados[meio - 1]! + ordenados[meio]!) / 2;
  let minimo = valores[0]!;
  let maximo = valores[0]!;
  // min()/max() de um array no PHP: o primeiro em caso de empate.
  for (const v of valores) {
    if (v < minimo) minimo = v;
    if (v > maximo) maximo = v;
  }
  return {
    contagem: n,
    media,
    mediana,
    minimo,
    maximo,
    soma,
    desvio,
    primeiro: valores[0]!,
    ultimo: valores[n - 1]!,
  };
}

export interface TendenciaCalculada {
  direcao: DirecaoTendencia;
  inclinacao: number;
  variacaoPct: number;
}

/**
 * stats_trend (DI45): regressão linear com x = posição; estável se
 * |inclinação| < 1% de |média|; variação % do primeiro ao último (0 se o
 * primeiro é 0).
 */
export function tendencia(valores: readonly number[]): TendenciaCalculada {
  const n = valores.length;
  if (n < 2) return { direcao: 'stable', inclinacao: 0, variacaoPct: 0 };
  const xMedia = (n - 1) / 2;
  const yMedia = somar(valores) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xMedia;
    num += dx * (valores[i]! - yMedia);
    den += dx * dx;
  }
  const inclinacao = den !== 0 ? num / den : 0;
  const primeiro = valores[0]!;
  const ultimo = valores[n - 1]!;
  const variacaoPct = primeiro !== 0 ? ((ultimo - primeiro) / Math.abs(primeiro)) * 100 : 0;
  const limiar = Math.abs(yMedia) * 0.01;
  const direcao: DirecaoTendencia = Math.abs(inclinacao) < limiar ? 'stable' : inclinacao > 0 ? 'up' : 'down';
  return { direcao, inclinacao, variacaoPct };
}

/** A meta como o PHP a recebe: o DECIMAL em texto, um número ou nulo/vazio (sem meta). */
export type MetaDaAnalise = string | number | null | undefined;

const semMeta = (meta: MetaDaAnalise) => meta === null || meta === undefined || meta === '';

/** `(float)` do PHP para a meta e a tolerância que chegam como texto DECIMAL ou número. */
function comoFloat(v: string | number | null | undefined): number {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined || v === '') return 0;
  const m = /^[ \t\n\r\v\f]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(v);
  return m ? Number(m[0].trim()) : 0;
}

/**
 * stats_goal_status (DI46): sem meta → nulo; higher_better, lower_better e
 * target com a tolerância (target com tolerância 0 só o valor exato); outra
 * direção → nulo.
 */
export function situacaoDaMeta(
  valor: number,
  meta: MetaDaAnalise,
  direcao: string = 'higher_better',
  tolerancia: string | number = 0,
): SituacaoMeta | null {
  if (semMeta(meta)) return null;
  const v = valor;
  const g = comoFloat(meta);
  const t = comoFloat(tolerancia);
  switch (direcao) {
    case 'higher_better':
      if (v >= g) return 'met';
      if (t > 0 && v >= g - t) return 'tolerance';
      return 'missed';
    case 'lower_better':
      if (v <= g) return 'met';
      if (t > 0 && v <= g + t) return 'tolerance';
      return 'missed';
    case 'target':
      if (Math.abs(v - g) <= t) return 'met';
      if (Math.abs(v - g) <= t * 2) return 'tolerance';
      return 'missed';
  }
  return null;
}

/** stats_goal_attainment (DI47): % dos valores na meta ou na tolerância; nulo sem valores ou sem meta. */
export function pctNaMeta(
  valores: readonly number[],
  meta: MetaDaAnalise,
  direcao: string = 'higher_better',
  tolerancia: string | number = 0,
): number | null {
  if (valores.length === 0 || semMeta(meta)) return null;
  let naMeta = 0;
  for (const v of valores) {
    const s = situacaoDaMeta(v, meta, direcao, tolerancia);
    if (s === 'met' || s === 'tolerance') naMeta++;
  }
  return (naMeta / valores.length) * 100;
}

export interface Comparacao {
  atual: number | null;
  anterior: number | null;
  variacao: number | null;
  variacaoPct: number | null;
}

/** stats_period_comparison (DI48): o último contra o penúltimo (ignora a periodicidade). */
export function comparacaoComAnterior(valores: readonly number[]): Comparacao {
  const n = valores.length;
  if (n < 2) return { atual: null, anterior: null, variacao: null, variacaoPct: null };
  const atual = valores[n - 1]!;
  const anterior = valores[n - 2]!;
  const variacao = atual - anterior;
  const variacaoPct = anterior !== 0 ? (variacao / Math.abs(anterior)) * 100 : null;
  return { atual, anterior, variacao, variacaoPct };
}

export interface AnaliseCompleta {
  estatisticas: Estatisticas;
  tendencia: TendenciaCalculada;
  comparacao: Comparacao;
  situacao: SituacaoMeta | null;
  pctNaMeta: number | null;
}

/**
 * analysis_full (DI49): os quatro acima sobre a série (valores em ordem de
 * data), mais a situação do último valor e o % na meta só com meta.
 */
export function analiseCompleta(
  valores: readonly number[],
  meta: MetaDaAnalise,
  direcao: string = 'higher_better',
  tolerancia: string | number = 0,
): AnaliseCompleta {
  const e = estatisticas(valores);
  const t = tendencia(valores);
  const c = comparacaoComAnterior(valores);
  let situacao: SituacaoMeta | null = null;
  let pct: number | null = null;
  if (!semMeta(meta)) {
    if (e.ultimo !== null) situacao = situacaoDaMeta(e.ultimo, meta, direcao, tolerancia);
    pct = pctNaMeta(valores, meta, direcao, tolerancia);
  }
  return { estatisticas: e, tendencia: t, comparacao: c, situacao, pctNaMeta: pct };
}
