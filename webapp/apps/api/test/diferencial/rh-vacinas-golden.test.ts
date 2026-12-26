/**
 * Golden da vacinação (docs/porte-rh.md RHB55, §25.1; DR119): os 2 576 casos
 * de tests/caracterizacao/golden/vacina.json (Vaccine::evaluate,
 * ::computeDates, ::addDays) comparados um a um com o motor portado
 * (src/modulos/rh/vacinas/motor.ts), com as 23 saídas aprovadas de
 * tests/caracterizacao/excecoes.json (V10 e o sinal dos dias do addDays: vale
 * a saida_esperada) e as divergências só do app (V3, V6) de
 * ./rh-vacinas-divergencias.ts, conferidas dos dois lados: com as correções
 * desligadas o motor devolve o golden; ligadas, o que a divergência diz.
 * Paridade total é condição para o painel e a rotina (qualquer diferença
 * muda quem é cobrado).
 *
 * Comparador do README da caracterização: [] ≡ {} vazios, número por valor,
 * objeto sem ordem de chaves, lista com ordem. O "hoje" vem do caso (ou da
 * primeira data de referência, quando o caso não depende dela).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  avaliarVacina,
  calcularDatas,
  somarDiasPhp,
  type RegistroMotor,
  type VacinaMotor,
} from '../../src/modulos/rh/vacinas/motor';
import { RAIZ } from '../apoio/servidorPhp';
import { DIVERGENCIAS_VACINA } from './rh-vacinas-divergencias';

type Json = Record<string, unknown>;
interface Caso {
  id: string;
  hoje?: string;
  entrada: Json;
  saida: Json;
}
interface Golden {
  datas_referencia: string[];
  casos: Caso[];
}

const lerJson = <T>(rel: string): T =>
  JSON.parse(readFileSync(resolve(RAIZ, 'tests/caracterizacao', rel), 'utf8')) as T;
const golden = lerJson<Golden>('golden/vacina.json');
const excecoes = lerJson<{ excecoes: { alvo: string; id: string; saida_esperada?: Json }[] }>(
  'excecoes.json',
);
const esperadas = new Map(
  excecoes.excecoes
    .filter((e) => e.alvo === 'vacina' && e.saida_esperada)
    .map((e) => [e.id, e.saida_esperada!] as const),
);

/** Igualdade do golden (README da caracterização). */
export function igual(a: unknown, b: unknown): boolean {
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
      ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && igual((a as Json)[k], (b as Json)[k]))
    );
  }
  return a === b;
}

/** Os `avisos` (Warning do PHP) não entram na comparação (README da caracterização). */
function semAvisos(s: Json): Json {
  const { avisos: _ignorado, ...resto } = s;
  return resto;
}

const hojeDo = (c: Caso) => (c.hoje ?? golden.datas_referencia[0]!).slice(0, 10);

/** O retorno do motor no formato do golden (records/vaccine pelas referências da entrada). */
function rodar(c: Caso, corrigir: boolean): Json {
  const e = c.entrada;
  switch (e.funcao) {
    case 'Vaccine::addDays':
      return { retorno: somarDiasPhp(String(e.data), Number(e.dias)) };
    case 'Vaccine::computeDates':
      return { retorno: calcularDatas(e.vacina as VacinaMotor, Number(e.dose), String(e.aplicada_em)) };
    case 'Vaccine::evaluate': {
      const r = avaliarVacina(e.vacina as VacinaMotor, e.registros as RegistroMotor[], hojeDo(c), {
        corrigirV3: corrigir,
        corrigirV6: corrigir,
      }) as unknown as Json;
      return {
        retorno: { ...r, records: '=entrada.registros', vaccine: '=entrada.vacina' },
      };
    }
    default:
      throw new Error(`função desconhecida no golden: ${String(e.funcao)}`);
  }
}

describe('golden vacina × motor do RH', () => {
  it('tem os 2 576 casos, as 23 exceções e as divergências V3/V6 apontando para casos que existem', () => {
    expect(golden.casos).toHaveLength(2576);
    expect(esperadas.size).toBe(23);
    const ids = new Set(golden.casos.map((c) => c.id));
    for (const d of DIVERGENCIAS_VACINA) expect(ids.has(d.id), d.id).toBe(true);
  });

  it('PHP puro (V3 e V6 desligadas): todos os casos batem com o golden ou com a exceção aprovada', () => {
    const falhas: string[] = [];
    for (const c of golden.casos) {
      const app = rodar(c, false);
      const alvo = esperadas.get(c.id) ?? semAvisos(c.saida);
      if (!igual(app, alvo)) falhas.push(`${c.id}: app ${JSON.stringify(app)} × ${JSON.stringify(alvo)}`);
    }
    expect(falhas.slice(0, 10)).toEqual([]);
  });

  it('com V3 e V6 (o app): só os casos da lista de divergências mudam, e para o que ela diz', () => {
    const divergentes = new Map(DIVERGENCIAS_VACINA.map((d) => [d.id, d] as const));
    const falhas: string[] = [];
    for (const c of golden.casos) {
      const app = rodar(c, true);
      const d = divergentes.get(c.id);
      const alvo = d ? d.saidaDoApp : (esperadas.get(c.id) ?? semAvisos(c.saida));
      if (!igual(app, alvo)) falhas.push(`${c.id}: app ${JSON.stringify(app)} × ${JSON.stringify(alvo)}`);
      if (d && igual(app, esperadas.get(c.id) ?? semAvisos(c.saida)))
        falhas.push(`${c.id}: a divergência não diverge`);
    }
    expect(falhas.slice(0, 10)).toEqual([]);
  });
});
