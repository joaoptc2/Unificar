/**
 * Diferencial dos números com a semântica do PHP (docs/porte-documentos-
 * parte2.md, DI28, DI52, DI61, DI64, DI105–DI108, §7.1) contra o PHP de
 * verdade, em entradas sorteadas e nas bordas:
 *  - `_indicators_parse_decimal` (F7) × lerNumero;
 *  - `(float) $texto` × floatPhp; `is_numeric` × numericoPhp;
 *  - `(string) $float` (precision 14) × floatParaTextoPhp;
 *  - `round()` e `number_format()` do PHP 8.4 (o da produção) × roundPhp e
 *    numberFormatPhp;
 *  - `ksort()` × ordenarComoKsort;
 *  - a leitura da meta (LEITURA_DA_META, padrão a confirmar pelo dono, §5
 *    item 3): a lista das entradas em que 'f7' e 'php' divergem.
 */
import { describe, expect, it } from 'vitest';
import { Documentos } from '@unificar/shared';
import { escolher, sorteador } from '../apoio/nucleo';
import { PHP_84, consultarDocumentos2Php, lerNumeroPhp, type NumeroPhp } from '../apoio/documentos2';

const D = Documentos;

const BORDAS_TEXTO = [
  '',
  ' ',
  '0',
  '-0',
  '1',
  '1,5',
  '1.5',
  '1.250',
  '6.000',
  '1.250,5',
  '-1.250,5',
  '+1.250,50',
  '12.345.678,9',
  '1.000.000',
  '0.500',
  '1,000',
  '1.2.3',
  '1e3',
  '1E-3',
  '1e400',
  '-1e400',
  '.5',
  '5.',
  '+.5',
  '-.5',
  '  7  ',
  '\t8\n',
  '\f9',
  '9\f',
  '\v1',
  '1\u00a0',
  '\u00a01',
  'abc',
  '7 dias',
  '0x1A',
  '1_000',
  '١٢',
  '0012',
  '00.5',
  '123.4567',
  '999.999,99',
  '1.23',
  '12.34',
  '123.456',
  '1234.567',
  'NaN',
  'INF',
  '--1',
  '+-1',
  '1e',
  'e1',
  '.',
  ',',
  ',5',
  '5,',
];

function textoSorteado(r: () => number): string {
  const partes = ['', '-', '+', ' ', '\t'];
  const corpo = escolher(r, [
    () => String(Math.floor(r() * 10 ** Math.floor(r() * 8))),
    () => `${Math.floor(r() * 1000)}.${String(Math.floor(r() * 1000)).padStart(3, '0')}`,
    () => `${Math.floor(r() * 1000)},${Math.floor(r() * 1000)}`,
    () =>
      `${Math.floor(r() * 1000)}.${String(Math.floor(r() * 1000)).padStart(3, '0')},${Math.floor(r() * 100)}`,
    () => (r() * 10 ** (Math.floor(r() * 30) - 15)).toString(),
    () => `${Math.floor(r() * 100)}e${Math.floor(r() * 40) - 20}`,
    () => escolher(r, BORDAS_TEXTO),
  ])();
  return escolher(r, partes) + corpo + escolher(r, ['', '', ' ', 'x', '\n']);
}

function doubleSorteado(r: () => number): number {
  const q = r();
  if (q < 0.2) return Math.floor(r() * 1e6) / 10 ** Math.floor(r() * 7);
  if (q < 0.3) return -Math.floor(r() * 1e6) / 10 ** Math.floor(r() * 7);
  if (q < 0.4) return (Math.floor(r() * 2000) + 0.5) / 10 ** Math.floor(r() * 5);
  if (q < 0.5) return 1 / (Math.floor(r() * 50) + 1);
  if (q < 0.6) return r() * 10 ** (Math.floor(r() * 44) - 22);
  if (q < 0.65)
    return escolher(r, [
      0,
      -0,
      1e14,
      1e15,
      99999999999999,
      1e-4,
      1e-5,
      0.1 + 0.2,
      1.005,
      2.675,
      1e16,
      1e21,
      1e22,
    ]);
  // os valores que um DECIMAL(15,4) e as contas da análise produzem
  return (Math.floor(r() * 1e9) / 1e4) * (r() < 0.5 ? -1 : 1);
}

describe('números: leitura (F7, (float), is_numeric) contra o PHP', () => {
  it('lerNumero, floatPhp e numericoPhp em bordas e 5 000 sorteados', () => {
    const r = sorteador(714);
    const textos = [...BORDAS_TEXTO, ...Array.from({ length: 5000 }, () => textoSorteado(r))];
    const [lidos, floats, numericos] = consultarDocumentos2Php<unknown[]>([
      { tipo: 'lerNumero', textos },
      { tipo: 'floatDeTexto', textos },
      { tipo: 'numerico', textos },
    ]) as [{ valor: NumeroPhp; ambiguo: boolean }[], NumeroPhp[], boolean[]];
    const divergentes: string[] = [];
    textos.forEach((t, i) => {
      const porte = D.lerNumero(t);
      const php = lidos[i]!;
      const v = lerNumeroPhp(php.valor);
      if (porte.ambiguo !== php.ambiguo || !Object.is(porte.valor, v)) {
        divergentes.push(`lerNumero ${JSON.stringify(t)}: ${JSON.stringify(porte)} ≠ ${v}/${php.ambiguo}`);
      }
      if (!Object.is(D.floatPhp(t), lerNumeroPhp(floats[i]!))) {
        divergentes.push(`floatPhp ${JSON.stringify(t)}: ${D.floatPhp(t)} ≠ ${lerNumeroPhp(floats[i]!)}`);
      }
      if (D.numericoPhp(t) !== numericos[i]) divergentes.push(`numericoPhp ${JSON.stringify(t)}`);
    });
    expect(divergentes.slice(0, 20)).toEqual([]);
  });

  it('LEITURA_DA_META: o padrão é a leitura F7 (XI23) e as entradas que divergem do PHP são só as de milhar', () => {
    expect(D.LEITURA_DA_META).toBe('f7');
    const divergem = BORDAS_TEXTO.filter((t) => {
      const f7 = D.lerMeta(t, 'f7');
      const php = D.lerMeta(t, 'php');
      return !Object.is(f7.valor, php.valor);
    });
    // As que mudam de valor: o ponto de milhar (ambíguo ou com vírgula) e o
    // que a leitura F7 recusa por não ser finito.
    expect(divergem).toEqual([
      '1.250',
      '6.000',
      '1.250,5',
      '-1.250,5',
      '+1.250,50',
      '12.345.678,9',
      '1e400',
      '-1e400',
      '999.999,99',
      '123.456',
    ]);
    // A leitura 'php' é a do controller do PHP (str_replace + is_numeric).
    expect(D.lerMeta('1.000', 'php').valor).toBe(1);
    expect(D.lerMeta('1.000', 'f7')).toEqual({ valor: null, ambiguo: true });
  });
});

describe('números: texto do float (precision 14) contra o PHP', () => {
  it('floatParaTextoPhp em bordas e 5 000 sorteados', () => {
    const r = sorteador(1414);
    const numeros = [
      0,
      -0,
      1,
      -1,
      0.1,
      1 / 3,
      2 / 3,
      25,
      1e14,
      1e15,
      99999999999999,
      999999999999999,
      1e-4,
      1e-5,
      0.0001234,
      1e16,
      1e21,
      1e100,
      1e-300,
      5e-324,
      1.7976931348623157e308,
      10000000000000.5,
      0.30000000000000004,
      123456789012345680,
      1.005,
      2.675,
      100.49999999999999,
      ...Array.from({ length: 5000 }, () => doubleSorteado(r)),
    ];
    const [php] = consultarDocumentos2Php<string[]>([
      { tipo: 'textoDoFloat', numeros: numeros.map((n) => (Object.is(n, -0) ? '-0' : String(n))) },
    ]);
    const divergentes = numeros
      .map((n, i) => [n, D.floatParaTextoPhp(n), php![i]] as const)
      .filter(([, a, b]) => a !== b);
    expect(divergentes.slice(0, 20)).toEqual([]);
  });
});

describe.skipIf(!PHP_84)('números: round() e number_format() do PHP 8.4', () => {
  it('roundPhp e numberFormatPhp em bordas e 8 000 sorteados', () => {
    const r = sorteador(8484);
    const pares: [number, number][] = [
      [100.49999999999999, 0],
      [1.955, 2],
      [-2.5, 0],
      [2.5, 0],
      [0.285, 2],
      [1.005, 2],
      [-1.005, 2],
      [40.5, 0],
      [0.49999999999999994, 0],
      [5.055, 2],
      [1234567.891, 2],
      [-0.0001, 2],
      [0, 2],
      [-0, 0],
      [1e16, 2],
      [1e21, 0],
      [123.456, 9],
      [0.5, 1],
      [1e-10, 9],
      ...Array.from({ length: 8000 }, (): [number, number] => [doubleSorteado(r), Math.floor(r() * 7)]),
    ];
    const enviados = pares.map(([x, c]) => [Object.is(x, -0) ? '-0' : String(x), c]);
    const [rounds, formatos] = consultarDocumentos2Php<unknown[]>(
      [
        { tipo: 'round', pares: enviados },
        { tipo: 'numberFormat', pares: enviados },
      ],
      PHP_84!,
    ) as [NumeroPhp[], string[]];
    const divergentes: string[] = [];
    pares.forEach(([x, c], i) => {
      const r1 = D.roundPhp(x, c);
      const p1 = lerNumeroPhp(rounds[i]!)!;
      if (r1 !== p1 && !(Number.isNaN(r1) && Number.isNaN(p1)))
        divergentes.push(`round(${x}, ${c}): ${r1} ≠ ${p1}`);
      const f = D.numberFormatPhp(x, c, ',', '.');
      if (f !== formatos[i]) divergentes.push(`number_format(${x}, ${c}): ${f} ≠ ${formatos[i]}`);
    });
    expect(divergentes.slice(0, 20)).toEqual([]);
  });
});

describe('números: ksort (SORT_REGULAR) contra o PHP', () => {
  it('ordenarComoKsort em 500 listas sorteadas', () => {
    const r = sorteador(55);
    const palavras = [
      'Qualidade',
      'qualidade',
      'Segurança do Paciente',
      'Sem categoria',
      'Gestão',
      'ONA',
      'JCI',
      'ANVISA',
      'Ácido',
      'Zebra',
      'zebra',
      '10',
      '9',
      '2024',
      '02',
      '1.5',
      '1e3',
      '1000',
      ' 12',
      '12 ',
      '-3',
      '-0',
      'abc',
      'Controle de Infecção',
      'Óbitos',
      'É',
      'e',
      'ç',
      '中文',
      '😀',
      '',
      '0',
      '00',
      'a b',
      'a',
      'A',
      'b',
      'B',
      // fid2-01 (revisão 2): textos não numéricos começados por dígito, que
      // fecham ciclo com os inteiros (10 < "5S" < 9 < 10).
      '5S',
      '1a',
      '2º turno',
      '10A',
    ];
    const listas = Array.from({ length: 500 }, () => {
      const n = 1 + Math.floor(r() * 25);
      const set = new Set<string>();
      while (set.size < Math.min(n, palavras.length)) set.add(escolher(r, palavras));
      return [...set];
    });
    const [php] = consultarDocumentos2Php<number[][]>([{ tipo: 'ksort', listas }]);
    const divergentes: string[] = [];
    listas.forEach((lista, i) => {
      const porte = D.ordenarComoKsort(
        lista.map((k, j) => ({ k, j })),
        (x) => x.k,
      ).map((x) => x.j);
      if (JSON.stringify(porte) !== JSON.stringify(php![i])) {
        divergentes.push(`${JSON.stringify(lista)}: ${JSON.stringify(porte)} ≠ ${JSON.stringify(php![i])}`);
      }
    });
    expect(divergentes.slice(0, 10)).toEqual([]);
  });

  it('fid2-01: chaves em ciclo (inteiros e "5S") na ordem do zend_sort, de 3 a 60 itens', () => {
    const r = sorteador(12345);
    const nomes = ['10', '9', '11', '12', '5S', 'Qualidade', 'Farmácia', 'Gestão', '2024', '100', '8'];
    const extras = Array.from({ length: 60 }, (_, k) => (k % 3 === 0 ? String(k * 7) : `${k % 10}${k}x`));
    const listas: string[][] = [['11', '9', '5S', '10']];
    for (let k = 0; k < 3000; k++) {
      const n = 3 + Math.floor(r() * 7);
      const set = new Set<string>();
      while (set.size < n) set.add(escolher(r, nomes));
      listas.push([...set]);
    }
    // acima de 16 itens o zend_sort deixa a inserção e particiona (o híbrido da libc++)
    for (let k = 0; k < 300; k++) {
      const n = 17 + Math.floor(r() * 44);
      const set = new Set<string>();
      while (set.size < n) set.add(escolher(r, [...nomes, ...extras]));
      listas.push([...set]);
    }
    const [php] = consultarDocumentos2Php<number[][]>([{ tipo: 'ksort', listas }]);
    const divergentes: string[] = [];
    listas.forEach((lista, i) => {
      const porte = D.ordenarComoKsort(
        lista.map((k, j) => ({ k, j })),
        (x) => x.k,
      ).map((x) => x.j);
      if (JSON.stringify(porte) !== JSON.stringify(php![i])) {
        divergentes.push(`${JSON.stringify(lista)}: ${JSON.stringify(porte)} ≠ ${JSON.stringify(php![i])}`);
      }
    });
    expect(divergentes.slice(0, 5)).toEqual([]);
    // o caso do achado, explícito
    expect(D.ordenarComoKsort(['11', '9', '5S', '10'], (x) => x)).toEqual(['5S', '9', '10', '11']);
  });
});
