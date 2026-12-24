/**
 * Próxima data do plano preventivo (docs/porte-manutencao.md MA217, DM102,
 * XM122; §18.7.1): `proximaDataDoPlano` contra o golden da caracterização
 * (tests/caracterizacao/golden/manutencao.json, 1 040 casos em 6 datas de
 * referência) com as 86 saídas corrigidas do D1 (tests/caracterizacao/
 * excecoes.json), e contra o `calcNextDate` de M/config.php de hoje (o PHP
 * de verdade, pelo harness).
 *
 * Os casos são separados pela entrada: 'AAAA-MM-DD' de calendário real
 * compara o retorno (golden, exceção e PHP atual dão a mesma data); o resto —
 * data vazia, relativa ("now", "+1 month"), com hora ou fuso, fora do
 * formato, dia ou mês inexistente (D3–D5) — o app recusa com erro (XM122),
 * enquanto o PHP devolve uma data.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DataDoPlanoInvalida, proximaDataDoPlano } from '../../src/modulos/manutencao/proximaData';
import { consultarManutencaoPhp } from '../apoio/manutencao';
import { RAIZ } from '../apoio/servidorPhp';

interface CasoGolden {
  id: string;
  hoje?: string;
  entrada: { data: string; frequencia: string };
  saida: { retorno: string };
}
interface Excecao {
  alvo: string;
  id: string;
  saida_esperada: { retorno: string };
}

const golden = JSON.parse(
  readFileSync(join(RAIZ, 'tests/caracterizacao/golden/manutencao.json'), 'utf8'),
) as {
  casos: CasoGolden[];
};
const excecoes = new Map(
  (
    JSON.parse(readFileSync(join(RAIZ, 'tests/caracterizacao/excecoes.json'), 'utf8')) as {
      excecoes: Excecao[];
    }
  ).excecoes
    .filter((e) => e.alvo === 'manutencao')
    .map((e) => [e.id, e.saida_esperada.retorno]),
);

/** 'AAAA-MM-DD' de calendário real (o que a tela e o banco estrito mandam). */
function dataDeCalendario(d: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return false;
  const [a, me, di] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(a, me - 1, di));
  return a >= 1 && t.getUTCFullYear() === a && t.getUTCMonth() === me - 1 && t.getUTCDate() === di;
}

const validos = golden.casos.filter((c) => dataDeCalendario(c.entrada.data));
const recusados = golden.casos.filter((c) => !dataDeCalendario(c.entrada.data));

describe('proximaDataDoPlano × golden do calcNextDate (MA217, XM122)', () => {
  it('o corpus inteiro: 1 040 casos e as 86 exceções do D1, todas em datas de calendário', () => {
    expect(golden.casos).toHaveLength(1040);
    expect(excecoes.size).toBe(86);
    const ids = new Set(validos.map((c) => c.id));
    for (const id of excecoes.keys()) expect(ids.has(id), id).toBe(true);
    // Os relativos (os 468 que dependem do relógio) ficam todos do lado recusado.
    expect(golden.casos.filter((c) => c.hoje).every((c) => !dataDeCalendario(c.entrada.data))).toBe(true);
    expect(validos.length + recusados.length).toBe(1040);
    // 27 datas de calendário × 13 frequências; o resto (23 entradas × 13, 468 delas com relógio) é recusado.
    expect(validos.length).toBe(27 * 13);
  });

  it('data de calendário: o app = golden (com a saída corrigida do D1 onde há exceção) = calcNextDate de hoje', () => {
    const esperado = validos.map((c) => excecoes.get(c.id) ?? c.saida.retorno);
    const app = validos.map((c) => proximaDataDoPlano(c.entrada.data, c.entrada.frequencia));
    const divergentes = validos.filter((_, i) => app[i] !== esperado[i]).map((c) => c.id);
    expect(divergentes).toEqual([]);
    const [doPhp] = consultarManutencaoPhp<string[]>([
      { tipo: 'calcNextDate', casos: validos.map((c) => [c.entrada.data, c.entrada.frequencia]) },
    ]);
    expect(doPhp).toEqual(app);
  });

  it('fora de AAAA-MM-DD de calendário (D3–D5): o app recusa; o PHP devolve uma data qualquer', () => {
    for (const c of recusados) {
      expect(() => proximaDataDoPlano(c.entrada.data, c.entrada.frequencia), c.id).toThrow(
        DataDoPlanoInvalida,
      );
    }
    const entradas = [...new Set(recusados.map((c) => c.entrada.data))].sort();
    expect(entradas).toEqual(
      expect.arrayContaining([
        '',
        'now',
        '+1 month',
        '0000-00-00',
        '2027-02-30',
        '2027-13-01',
        '2027-01-31 23:59:59',
      ]),
    );
  });

  it('o calendário inteiro de 2027 e 2028, nas 13 frequências do golden: o app = calcNextDate de hoje', () => {
    const frequencias = [...new Set(golden.casos.map((c) => c.entrada.frequencia))];
    const casos: [string, string][] = [];
    for (let t = Date.UTC(2027, 0, 1); t <= Date.UTC(2028, 11, 31); t += 86_400_000) {
      const d = new Date(t).toISOString().slice(0, 10);
      for (const f of frequencias) casos.push([d, f]);
    }
    const [doPhp] = consultarManutencaoPhp<string[]>([{ tipo: 'calcNextDate', casos }]);
    expect(casos.filter(([d, f], i) => proximaDataDoPlano(d, f) !== doPhp![i])).toEqual([]);
  });
});
