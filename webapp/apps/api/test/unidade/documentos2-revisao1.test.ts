/**
 * Revisão 1 da parte 2 dos Documentos (docs/porte-documentos-parte2.md,
 * §17): as funções puras das correções.
 *  - seg1-01: o cabeçalho do CSV indexado uma vez com o `==` do PHP 8
 *    (indiceDoCabecalho × o array_search de antes), o teto de colunas do
 *    leitor e o teto de tempo contando desde o começo;
 *  - fid1-03: as datas da importação que o PHP grava certas;
 *  - carga1-03: o teto por série que faz a soma das séries caber;
 *  - seg1-02/seg1-03: o tamanho em bytes UTF-8 (colunas TEXT);
 *  - seg1-04: o semFormula da parte 1 e da parte 2 (o mesmo).
 * Dados fictícios.
 */
import { describe, expect, it } from 'vitest';
import type { Db } from '@unificar/db';
import { Documentos } from '@unificar/shared';
import { semFormula } from '../../src/modulos/documentos/csv';
import { tetoPorSerie } from '../../src/modulos/documentos/indicadores/consultas';
import {
  CsvColunasDemais,
  LeitorCsvPhp,
  dataDaImportacao,
  importarCsv,
  indiceDoCabecalho,
} from '../../src/modulos/documentos/indicadores/importacao';

const D = Documentos;
const M = D.MENSAGENS_INDICADORES;

/** O array_search($agulha, $cabecalho) de antes da correção (O(n) por agulha), a referência. */
function procurarAntigo(cabecalho: readonly string[], agulha: string): number {
  const igual = (a: string, b: string) =>
    D.numericoPhp(a) && D.numericoPhp(b) ? D.floatPhp(a) === D.floatPhp(b) : a === b;
  return cabecalho.findIndex((h) => igual(h, agulha));
}

describe('seg1-01: cabeçalho indexado uma vez, com o == do PHP 8', () => {
  it('a mesma posição do array_search de antes, com rótulos numéricos e textos parecidos', () => {
    const cabecalho = [
      'data', ' 1', '1.0', '100', '1e2', 'valor', 'abc', '0', '-0', '00', 'inf', 'nan', '', '  ', '1e999',
      '0x1a', '.5', '0.50', 'data', 'Valor', 'valor ', '1 ', '+1', ' 1e2 ',
    ]; // prettier-ignore
    const agulhas = [
      'data', '1', '01', '100.0', '1E2', '100', 'valor', 'abc', '0.0', '0', '-0', 'inf', 'nan', '', ' ',
      '1e9999', '0x1a', '0.5', '5e-1', 'Valor', 'valor ', 'x', '1', '2e2', 'observacoes',
    ]; // prettier-ignore
    const procurar = indiceDoCabecalho(cabecalho);
    for (const a of agulhas) expect(procurar(a), JSON.stringify(a)).toBe(procurarAntigo(cabecalho, a));
  });

  it('o leitor para no teto de colunas sem montar o resto do registro', () => {
    const leitor = new LeitorCsvPhp(`${';'.repeat(50)}data\n01/01/2026\n`, 10);
    expect(() => leitor.proximo()).toThrow(CsvColunasDemais);
    const certo = new LeitorCsvPhp(`a;b;c\n1;2;3\n`, 3);
    expect(certo.proximo()).toEqual(['a', 'b', 'c']);
    expect(certo.proximo()).toEqual(['1', '2', '3']);
  });

  it('cabeçalho e linha com colunas demais: o arquivo é recusado antes de gravar, com a linha', async () => {
    const contexto = {
      db: {} as Db, // nada é gravado: a recusa vem antes
      indicador: { id: 1, formula: null },
      variaveis: [],
      lancadoPor: 1,
      limites: { linhas: 100, tempoMs: 60_000, colunas: 5 },
      cancelada: () => false,
    };
    expect(await importarCsv(`${';'.repeat(10)}data\n01/01/2026\n`, contexto)).toEqual({
      ok: false,
      erro: M.csvColunasDemais(1, 5),
      status: 422,
    });
    expect(await importarCsv(`data;valor\n01/01/2026;1\n02/01/2026;1;;;;;;;\n`, contexto)).toEqual({
      ok: false,
      erro: M.csvColunasDemais(3, 5),
      status: 422,
    });
  });

  it('o teto de tempo conta desde o começo (o cabeçalho e a leitura também entram)', async () => {
    let chamadas = 0;
    // A primeira leitura do relógio é a do começo; daí em diante, o teto já passou.
    const agora = () => (chamadas++ === 0 ? 0 : 1_000_000);
    const r = await importarCsv(`data;valor\n01/01/2026;1\n02/01/2026;2\n03/01/2026;3\n`, {
      db: {} as Db,
      indicador: { id: 1, formula: null },
      variaveis: [],
      lancadoPor: 1,
      limites: { linhas: 100, tempoMs: 60_000 },
      cancelada: () => false,
      agora,
    });
    // Parou na leitura, na primeira linha, sem gravar nada (antes contava só a gravação).
    expect(r).toEqual({ ok: true, importados: 0, total: 1, erros: [], interrompida: 'tempo' });
  });
});

describe('fid1-03: as datas da importação que o PHP grava certas', () => {
  it.each([
    ['2026-01-05', '2026-01-05'],
    ['05/01/2026', '2026-01-05'],
    [' 2026-01-13 ', '2026-01-13'],
    ['2026-1-5', '2026-01-05'],
    ['2026/01/07', '2026-01-07'],
    ['2026/1/7', '2026-01-07'],
    ['2026-01-9', '2026-01-09'],
    ['2026-02-3', '2026-02-03'],
    ['20260112', '2026-01-12'],
    ['2026-01-11 10:00', '2026-01-11'],
    ['2026-01-11 10:00:59', '2026-01-11'],
    ['2026-01-11T10:00', '2026-01-11'],
    ['2026-01-11 10:00:00.5', '2026-01-11'],
    ['2024-2-29', '2024-02-29'],
    // Correção das correções: o ano de 2 dígitos com hífen, com a regra de
    // século do MariaDB e do strtotime (00–69 → 20xx, 70–99 → 19xx).
    ['26-01-05', '2026-01-05'],
    ['26-1-5', '2026-01-05'],
    ['00-01-01', '2000-01-01'],
    ['69-12-31', '2069-12-31'],
    ['70-01-01', '1970-01-01'],
    ['99-12-31', '1999-12-31'],
    ['24-2-29', '2024-02-29'],
    ['26-01-05 10:00', '2026-01-05'],
    ['26-01-05T10:00:59', '2026-01-05'],
    // ... o de 3 dígitos com hífen, como o ano que é, e a hora com 1 dígito
    // em cada parte, depois de espaços ou de T (o strtotime e o MariaDB leem
    // a mesma data).
    ['126-1-5', '0126-01-05'],
    ['999-12-31', '0999-12-31'],
    ['126-01-05 10:00', '0126-01-05'],
    ['2026-1-09 1:2', '2026-01-09'],
    ['2026/1/9 1:2', '2026-01-09'],
    ['2026-01-09 7:5:9', '2026-01-09'],
    ['2026-01-09 1:2:03', '2026-01-09'],
    ['2026-01-09T7', '2026-01-09'],
    ['2026/01/09T10:00', '2026-01-09'],
    ['2026-01-09  10:00', '2026-01-09'],
    ['26-01-09 1:2', '2026-01-09'],
  ])('%j → %s', (texto, data) => {
    expect(dataDaImportacao(texto)).toBe(data);
  });

  it.each([
    '05-01-2026', // o PHP manda ao banco e falha
    '1/8/2026',
    '2026-02-30',
    '2026-1-32',
    '2026-13-01',
    '2026-00-05', // o PHP grava a data zero (XI8)
    '2026-01-00',
    '0000-00-00',
    '2026/01-07', // separadores misturados (o strtotime recusa)
    '2026.01.10',
    '2026-01-11 25:00',
    '2026-01-11 10:60',
    '2025-2-29',
    'tomorrow',
    '+2026-01-05',
    '26/01/05', // ano de 2 dígitos com barra ou ponto: o strtotime lê outra data (XI8)
    '12/01/05',
    '26.01.05',
    '6-01-05', // ano de 1 dígito: o strtotime lê 2006 e o MariaDB grava 0006
    '1-1-1',
    '126/01/05', // ano de 3 dígitos com barra (o strtotime recusa)
    '000-01-01',
    '2026-01-09 10', // hora sem minutos depois de espaço (o strtotime recusa)
    '2026-01-09T25',
    '2026-01-09t10:00', // t minúsculo: o MariaDB recusa
    '2026-01-09 24:00',
    '2026-01-09 23:60',
    '26-02-29',
    '26-13-01',
    '26-00-05',
    '00-00-00',
    '26-01-05 25:00',
    '2026-01',
    '',
  ])('%j é "data inválida"', (texto) => {
    expect(dataDaImportacao(texto)).toBeNull();
  });
});

describe('carga1-03: teto por série para a soma caber no pedido', () => {
  it('já cabendo, o teto da série; senão, o maior nível em que a soma cabe', () => {
    expect(tetoPorSerie([10, 20, 30], 50_000, 1000)).toBe(50_000);
    expect(tetoPorSerie([10, 500, 90_000], 50_000, 50_000)).toBe(49_490);
    expect(tetoPorSerie([900, 900, 900, 10], 50_000, 1000)).toBe(330);
    expect(tetoPorSerie([], 50_000, 1000)).toBe(50_000);
    // nunca zero: com 2 000 séries e teto 1 000, cada uma fica com 1 ponto
    expect(tetoPorSerie(Array(2000).fill(5), 50_000, 1000)).toBe(1);
    // a soma com o teto achado cabe, e com um a mais não caberia
    const cs = [3, 7000, 12, 450, 980, 22000, 1, 64];
    const t = tetoPorSerie(cs, 50_000, 10_000);
    const soma = (x: number) => cs.reduce((s, n) => s + Math.min(n, x), 0);
    expect(soma(t)).toBeLessThanOrEqual(10_000);
    expect(soma(t + 1)).toBeGreaterThan(10_000);
  });
});

describe('seg1-02/seg1-03: bytes UTF-8 (o limite das colunas TEXT)', () => {
  it('conta como o MariaDB guarda: ASCII 1, acentos 2, demais BMP 3, fora do BMP 4', () => {
    for (const t of ['', 'abc', 'ação', '€', '😀', 'x\u{10FFFF}y', '\ud800', 'ç'.repeat(40_000)]) {
      expect(D.bytesUtf8(t), JSON.stringify(t.slice(0, 10))).toBe(new TextEncoder().encode(t).length);
    }
    expect(D.LIMITES_INDICADOR.textoBytes).toBe(65_535);
  });
});

describe('seg1-04: semFormula (CSV da parte 1 e da parte 2)', () => {
  it.each([
    ['=1+2', "'=1+2"],
    ['+SUM(1)', "'+SUM(1)"],
    ['-3', "'-3"],
    ['@SUM(1+1)', "'@SUM(1+1)"],
    ['\tx', "'\tx"],
    ['\rx', "'\rx"],
    ['Título comum', 'Título comum'],
    [' =1', ' =1'],
    ['', ''],
  ])('%j → %j', (entrada, saida) => {
    expect(semFormula(entrada)).toBe(saida);
  });
});
