/**
 * Goldens da caracterização da Enfermagem (docs/porte-enfermagem.md, §7.1):
 * tests/caracterizacao/golden/enf_alerta.json (17.514 casos) e
 * golden/enfermagem.json (387 casos) comparados caso a caso com as funções
 * de src/modulos/enfermagem/regras.ts, com as exceções aprovadas de
 * tests/caracterizacao/excecoes.json (C1, C4, C6, C10, C11, D8: vale a
 * saida_esperada, o comportamento do PHP atual) e as divergências só do app
 * de ./enfermagem-divergencias.ts (conferidas dos dois lados).
 *
 * Comparador do README da caracterização: [] ≡ {} vazios, número por valor,
 * objeto sem ordem de chaves, lista com ordem, `avisos` ignorados, exceção =
 * "recusou a entrada". Adaptação: data derivada null no app ↔ '' no PHP.
 *
 * O "hoje" vem do caso (ou de cada uma das seis datas de referência, quando
 * o caso não depende da data) como parâmetro das funções — sem relógio
 * falso. A segunda parte grava a fixture enf_base num banco de teste, numa
 * transação desfeita no fim, e refaz a ficha, a contagem e os indicadores
 * pelas consultas do módulo (lotes, colunas mínimas).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enfCirurgias, enfTentativas, type Db } from '@unificar/db';
import {
  fichaDaCirurgia,
  percorrerParaRelatorio,
  tentativasDaFicha,
  tentativasParaRegras,
} from '../../src/modulos/enfermagem/consultas';
import {
  alertaDe,
  contar,
  derivar,
  lerResultadosQueEncerram,
  MesInvalido,
  periodoDoMes,
  somarDias,
  statusDe,
  type CirurgiaRegras,
  type TentativaRegras,
} from '../../src/modulos/enfermagem/regras';
import { indicadores } from '../../src/modulos/enfermagem/relatorio';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { RAIZ } from '../apoio/servidorPhp';
import { DIVERGENCIAS_DO_APP } from './enfermagem-divergencias';

type Json = Record<string, unknown>;
interface Caso {
  id: string;
  hoje?: string;
  entrada: Json | unknown[];
  saida: Json;
}
interface Golden {
  datas_referencia: string[];
  fixtures?: { enf_base: { enf_cirurgias: Json[]; enf_tentativas: Json[] } };
  casos: Caso[];
}

const lerJson = <T>(rel: string): T =>
  JSON.parse(readFileSync(resolve(RAIZ, 'tests/caracterizacao', rel), 'utf8')) as T;

const goldenAlerta = lerJson<Golden>('golden/enf_alerta.json');
const goldenEnf = lerJson<Golden>('golden/enfermagem.json');
const excecoes = lerJson<{ excecoes: { alvo: string; id: string; saida_esperada?: Json }[] }>(
  'excecoes.json',
);

function esperadaDe(alvo: string): Map<string, Json> {
  return new Map(
    excecoes.excecoes
      .filter((e) => e.alvo === alvo && e.saida_esperada)
      .map((e) => [e.id, e.saida_esperada!] as const),
  );
}

/** Igualdade do golden (README da caracterização). */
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
      ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && igual((a as Json)[k], (b as Json)[k]))
    );
  }
  return a === b;
}

function semAvisos(s: Json): Json {
  const { avisos: _ignorado, ...resto } = s;
  return resto;
}

/** snake_case do PHP → os nomes do schema Drizzle. */
const camel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

function cirurgiaDe(linha: unknown): CirurgiaRegras {
  if (!linha || typeof linha !== 'object' || Array.isArray(linha)) return {};
  return Object.fromEntries(Object.entries(linha).map(([k, v]) => [camel(k), v]));
}

function tentativasDe(lista: unknown): TentativaRegras[] {
  return Array.isArray(lista) ? lista.map((t) => cirurgiaDe(t) as TentativaRegras) : [];
}

const vazioSeNulo = (v: string | null) => v ?? '';
const ENCERRAM_PADRAO = lerResultadosQueEncerram(undefined).validos;
const hojeDo = (iso: string) => iso.slice(0, 10);

// ---------------------------------------------------------------------------
// enf_alerta: os 17.514 casos (nenhum depende de hoje)
// ---------------------------------------------------------------------------

describe('golden enf_alerta × alertaDe', () => {
  it('confere os 17.514 casos com as 55 saídas de excecoes.json', () => {
    const esperada = esperadaDe('enf_alerta');
    expect(goldenAlerta.casos).toHaveLength(17514);
    expect(esperada.size).toBe(55);
    const falhas: string[] = [];
    for (const caso of goldenAlerta.casos) {
      const app = { retorno: alertaDe(cirurgiaDe(caso.entrada)) };
      const alvo = esperada.get(caso.id) ?? semAvisos(caso.saida);
      if (!igual(app, alvo)) falhas.push(`${caso.id}: app ${JSON.stringify(app)} × ${JSON.stringify(alvo)}`);
    }
    expect(falhas.slice(0, 20)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// enfermagem: os 387 casos em memória (a fixture vem do próprio golden)
// ---------------------------------------------------------------------------

const fixture = goldenEnf.fixtures!.enf_base;
const cirurgiasDaFixture = new Map(fixture.enf_cirurgias.map((c) => [Number(c.id), c]));
function tentativasDaFixture(id: number): Json[] {
  return fixture.enf_tentativas
    .filter((t) => Number(t.cirurgia_id) === id)
    .sort((a, b) => String(a.data).localeCompare(String(b.data)) || Number(a.id) - Number(b.id));
}

/** A linha do PHP com as chaves derivadas (o retorno de enf_derivar). */
function linhaDerivada(linha: Json, tentativas: Json[], hoje: string): Json {
  const d = derivar(cirurgiaDe(linha), tentativasDe(tentativas), hoje, ENCERRAM_PADRAO);
  return {
    ...linha,
    _protese: d.protese,
    _ligar_a_partir: vazioSeNulo(d.ligarAPartir),
    _vigiar_ate: vazioSeNulo(d.vigiarAte),
    _ligar_60: vazioSeNulo(d.ligar60),
    _ligar_90: vazioSeNulo(d.ligar90),
    _tentativas: tentativas,
    _status: d.status,
    _alerta: d.alerta,
    _r60: d.r60,
    _r90: d.r90,
  };
}

/** O que o app devolve para um caso, no formato do golden; { recusa } quando recusa a entrada. */
function saidaDoApp(caso: Caso, hoje: string): Json | { recusa: true } {
  const e = caso.entrada as Json;
  switch (e.funcao) {
    case 'enf_add_dias':
      return { retorno: vazioSeNulo(somarDias(e.data as string, e.dias as number)) };
    case 'enf_status':
      return { retorno: statusDe(cirurgiaDe(e.cirurgia), tentativasDe(e.tentativas), hoje, ENCERRAM_PADRAO) };
    case 'enf_derivar': {
      if (e.fixture) {
        const id = Number(e.cirurgia_id);
        return { retorno: linhaDerivada(cirurgiasDaFixture.get(id)!, tentativasDaFixture(id), hoje) };
      }
      return { retorno: linhaDerivada(e.cirurgia as Json, (e.tentativas as Json[]) ?? [], hoje) };
    }
    case 'enf_contar': {
      const linhas = e.fixture
        ? (e.cirurgia_ids as number[]).map((id) => ({
            cirurgia: cirurgiaDe(cirurgiasDaFixture.get(id)),
            tentativas: tentativasDe(tentativasDaFixture(id)),
          }))
        : (e.linhas as Json[]).map((l) => ({ cirurgia: cirurgiaDe(l), tentativas: [] }));
      return { retorno: contar(linhas, hoje, ENCERRAM_PADRAO) };
    }
    case 'enf_indicadores': {
      let periodo;
      try {
        periodo = periodoDoMes(e.mes as number, e.ano as number);
      } catch (erro) {
        if (erro instanceof MesInvalido) return { recusa: true };
        throw erro;
      }
      const todas = fixture.enf_cirurgias.map((c) => ({
        cirurgia: cirurgiaDe(c),
        tentativas: tentativasDe(tentativasDaFixture(Number(c.id))),
        data: String(c.data_cirurgia),
      }));
      const doMes = todas.filter((l) => l.data >= periodo.inicio && l.data <= periodo.fim);
      return {
        retorno: {
          mes: e.mes,
          ano: e.ano,
          periodo: [periodo.inicio, periodo.fim],
          do_mes: contar(doMes, hoje, ENCERRAM_PADRAO),
          acumulado: contar(todas, hoje, ENCERRAM_PADRAO),
        },
      };
    }
    default:
      throw new Error(`função sem porte no teste: ${String(e.funcao)}`);
  }
}

/** A saída do golden normalizada: exceção do PHP vira "recusou a entrada". */
function saidaDoGolden(s: Json): Json | { recusa: true } {
  return 'excecao' in s ? { recusa: true } : semAvisos(s);
}

describe('golden enfermagem × regras.ts', () => {
  const esperada = esperadaDe('enfermagem');
  const divergencias = new Map(DIVERGENCIAS_DO_APP.map((d) => [d.id, d]));

  it('tem os 387 casos, as 119 exceções e as 17 divergências só do app (todas com caso no golden)', () => {
    expect(goldenEnf.casos).toHaveLength(387);
    expect(esperada.size).toBe(119);
    expect(DIVERGENCIAS_DO_APP).toHaveLength(17);
    const ids = new Set(goldenEnf.casos.map((c) => c.id));
    expect(DIVERGENCIAS_DO_APP.filter((d) => !ids.has(d.id)).map((d) => d.id)).toEqual([]);
    // nenhuma divergência do app em caso que já tem exceção aprovada com outra saída
    for (const d of DIVERGENCIAS_DO_APP) {
      const exc = esperada.get(d.id);
      if (exc) expect(igual(exc, d.saidaDoApp), d.id).toBe(false);
    }
  });

  it('confere caso a caso (com hoje do caso ou em cada data de referência)', () => {
    const falhas: string[] = [];
    for (const caso of goldenEnf.casos) {
      const datas = caso.hoje ? [hojeDo(caso.hoje)] : goldenEnf.datas_referencia.map(hojeDo);
      const php = saidaDoGolden(caso.saida);
      const div = divergencias.get(caso.id);
      const alvo = div ? div.saidaDoApp : (esperada.get(caso.id) ?? php);
      if (div) {
        // os dois lados: o PHP faz o que o golden diz, o app faz outra coisa
        expect(igual(php, div.saidaDoApp), `${caso.id}: a divergência não diverge do PHP`).toBe(false);
      }
      for (const hoje of datas) {
        const app = saidaDoApp(caso, hoje);
        if (!igual(app, alvo)) {
          falhas.push(`${caso.id} (hoje ${hoje}): app ${JSON.stringify(app).slice(0, 400)}`);
        }
      }
    }
    expect(falhas.slice(0, 10)).toEqual([]);
  });

  it('casos novos que o golden não tem (C7, óbito no retorno de 90, configuração, PE8)', () => {
    const hoje = '2027-06-30';
    const base: CirurgiaRegras = { dataCirurgia: '2027-01-10', protese: 1, prazoDias: 90 };
    // C7: retorno de 60 com "NÃO ATENDEU" não fecha o retorno
    expect(
      derivar(
        { ...base, contato60Data: '2027-03-15', contato60Resultado: 'nao_atendeu' },
        [],
        hoje,
        ENCERRAM_PADRAO,
      ).r60,
    ).toBe('vencido');
    // óbito só no retorno de 90: alerta vermelho e vigilância encerrada
    const obito = derivar({ ...base, contato90Resultado: 'faleceu' }, [], hoje, ENCERRAM_PADRAO);
    expect([obito.alerta, obito.status, obito.r60]).toEqual(['vermelho', 'encerrado', 'encerrado']);
    // configuração vazia: nada encerra, mas o óbito continua vermelho
    const nada = lerResultadosQueEncerram('');
    expect(nada.validos).toEqual([]);
    const semEncerrar = derivar({ ...base, contato90Resultado: 'faleceu' }, [], hoje, nada.validos);
    expect([semEncerrar.alerta, semEncerrar.status]).toEqual(['vermelho', 'ligar']);
    // item ignorado e nao_atendeu valendo
    const cfg = lerResultadosQueEncerram(' Recusou , atendeu ,xyz,NAO_ATENDEU,recusou');
    expect(cfg).toEqual({
      lidos: ['recusou', 'atendeu', 'xyz', 'nao_atendeu'],
      validos: ['recusou', 'nao_atendeu'],
      ignorados: ['atendeu', 'xyz'],
    });
    const tentativa = [{ fase: 'd30', data: '2027-02-15', resultado: 'nao_atendeu', sucesso: 0 }];
    expect(statusDe(base, tentativa, hoje, cfg.validos)).toBe('encerrado');
    // PE8: data da cirurgia 0000-00-00 → datas vazias, "Ligar", retornos vencidos
    const zerada = derivar({ ...base, dataCirurgia: '0000-00-00' }, [], hoje, ENCERRAM_PADRAO);
    expect(zerada).toMatchObject({
      ligarAPartir: null,
      vigiarAte: null,
      status: 'ligar',
      r60: 'vencido',
      r90: 'vencido',
      dataCirurgiaInvalida: true,
    });
  });
});

// ---------------------------------------------------------------------------
// A fixture no banco: ficha, contagem e indicadores pelas consultas do módulo
// ---------------------------------------------------------------------------

describe('golden enfermagem × consultas no banco (fixture enf_base gravada e desfeita)', () => {
  let amb: AmbienteTeste;
  beforeAll(async () => {
    amb = await montarAmbiente();
  });
  afterAll(async () => {
    await amb.encerrar();
  });

  class Desfazer extends Error {}

  async function comFixture(fazer: (tx: Db) => Promise<void>): Promise<void> {
    try {
      await amb.deps.banco.db.transaction(async (tx) => {
        // Só nesta transação (desfeita no fim): o acumulado conta a fixture e nada mais.
        await tx.execute(sql`DELETE FROM enf_cirurgias`);
        for (const c of fixture.enf_cirurgias) {
          await tx.insert(enfCirurgias).values(cirurgiaDe(c) as typeof enfCirurgias.$inferInsert);
        }
        for (const t of fixture.enf_tentativas) {
          await tx.insert(enfTentativas).values(cirurgiaDe(t) as typeof enfTentativas.$inferInsert);
        }
        await fazer(tx);
        throw new Desfazer();
      });
    } catch (e) {
      if (!(e instanceof Desfazer)) throw e;
    }
  }

  it('ficha (enf_derivar/fixture) e contagem (enf_contar por ids) iguais ao golden', async () => {
    const esperada = esperadaDe('enfermagem');
    await comFixture(async (tx) => {
      const falhas: string[] = [];
      for (const caso of goldenEnf.casos) {
        const e = caso.entrada as Json;
        const datas = caso.hoje ? [hojeDo(caso.hoje)] : goldenEnf.datas_referencia.map(hojeDo);
        const alvo = (esperada.get(caso.id) ?? semAvisos(caso.saida)) as { retorno: Json };
        if (e.funcao === 'enf_derivar' && e.fixture) {
          const id = Number(e.cirurgia_id);
          const c = (await fichaDaCirurgia(tx, id))!;
          const ts = await tentativasDaFicha(tx, id);
          // carga1-02/carga2-03: a ficha deriva do agregado das tentativas no banco; o derivado tem de ser o mesmo.
          const agrupadas = (await tentativasParaRegras(tx, id, ENCERRAM_PADRAO)).regras;
          for (const hoje of datas) {
            const d = derivar(c, ts, hoje, ENCERRAM_PADRAO);
            if (!igual(derivar(c, agrupadas, hoje, ENCERRAM_PADRAO), d))
              falhas.push(`${caso.id} ${hoje}: derivado das tentativas agrupadas difere`);
            const r = alvo.retorno;
            const app = [
              d.status,
              d.alerta,
              d.r60,
              d.r90,
              vazioSeNulo(d.ligarAPartir),
              vazioSeNulo(d.vigiarAte),
            ];
            const php = [r._status, r._alerta, r._r60, r._r90, r._ligar_a_partir, r._vigiar_ate];
            if (!igual(app, php))
              falhas.push(`${caso.id} ${hoje}: ${JSON.stringify(app)} × ${JSON.stringify(php)}`);
            const idsTentativas = (r._tentativas as Json[]).map((t) => Number(t.id));
            if (
              !igual(
                ts.map((t) => t.id),
                idsTentativas,
              )
            )
              falhas.push(`${caso.id}: ordem das tentativas`);
          }
        }
        if (e.funcao === 'enf_contar' && e.fixture) {
          const ids = e.cirurgia_ids as number[];
          // As tentativas vêm agrupadas (carga1-02), com o total à parte para o tent_total.
          const linhas: { cirurgia: CirurgiaRegras; tentativas: TentativaRegras[]; total: number }[] = [];
          await percorrerParaRelatorio(tx, ENCERRAM_PADRAO, (c, t) => {
            if (ids.includes(c.id)) linhas.push({ cirurgia: c, tentativas: t.regras, total: t.total });
          });
          for (const hoje of datas) {
            const app = contar(linhas, hoje, ENCERRAM_PADRAO);
            if (!igual(app, alvo.retorno)) falhas.push(`${caso.id} ${hoje}: ${JSON.stringify(app)}`);
          }
        }
      }
      expect(falhas.slice(0, 10)).toEqual([]);
    });
  });

  it('indicadores (enf_indicadores) pelo relatório em lotes iguais ao golden; mês 0 e 13 recusados', async () => {
    const esperada = esperadaDe('enfermagem');
    const divergencias = new Set(DIVERGENCIAS_DO_APP.map((d) => d.id));
    await comFixture(async (tx) => {
      const falhas: string[] = [];
      for (const caso of goldenEnf.casos) {
        const e = caso.entrada as Json;
        if (e.funcao !== 'enf_indicadores') continue;
        const datas = caso.hoje ? [hojeDo(caso.hoje)] : goldenEnf.datas_referencia.map(hojeDo);
        for (const hoje of datas) {
          let app: Json | { recusa: true };
          try {
            const r = await indicadores(tx, e.mes as number, e.ano as number, hoje, ENCERRAM_PADRAO);
            app = {
              retorno: {
                mes: r.mes,
                ano: r.ano,
                periodo: [r.periodo.inicio, r.periodo.fim],
                do_mes: r.doMes,
                acumulado: r.acumulado,
              },
            };
          } catch (erro) {
            if (!(erro instanceof MesInvalido)) throw erro;
            app = { recusa: true };
          }
          const alvo = divergencias.has(caso.id)
            ? { recusa: true }
            : (esperada.get(caso.id) ?? saidaDoGolden(caso.saida));
          if (!igual(app, alvo)) falhas.push(`${caso.id} ${hoje}: ${JSON.stringify(app).slice(0, 300)}`);
        }
      }
      expect(falhas.slice(0, 10)).toEqual([]);
    });
  });
});
