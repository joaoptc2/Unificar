/**
 * Diferenciais prometidos na §25.1 do docs/porte-rh.md que faltavam (revisão
 * 1, fid1-05), contra o PHP de verdade (test/diferencial/php/rh-parte-b.php):
 *
 *  - lote SORTEADO de vacinas e registros: o motor (avaliarVacina, com V3/V6
 *    desligadas — o PHP puro) × Vaccine::evaluate vivo, com o relógio do PHP
 *    parado pela libfaketime em 29/02/2028, 31/12/2027 e 01/01/2028 (o golden
 *    da caracterização só tem os casos escritos à mão);
 *  - Vacation::overlapping × feriasSobrepostas e Shift::hasConflict ×
 *    temConflito em casos sorteados sobre as mesmas linhas (escalas no mesmo
 *    dia; a virada da meia-noite é divergência declarada, XR112);
 *  - a escala mensal (ShiftController::buildMonthly × escalaMensal): célula
 *    P/F/A, cor, horas, modelo, situação e totais, em meses de 28, 29, 30 e 31
 *    dias, com afastados, férias por data e só por período, e plantões no
 *    primeiro e no último dia (um por pessoa e dia: dois no mesmo dia é a
 *    DR135).
 *
 * Dados fictícios (prefixo rh6m_, CPF 000.000.0XX-XX), apagados no fim.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { feriasSobrepostas } from '../../src/modulos/rh/ferias';
import { escalaMensal, temConflito } from '../../src/modulos/rh/escalas';
import { avaliarVacina, type RegistroMotor, type VacinaMotor } from '../../src/modulos/rh/vacinas/motor';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { escolher, sorteador } from '../apoio/nucleo';
import { cpfFicticioRh } from '../apoio/rh-banco';
import { CONFIG_PHP } from '../apoio/servidorPhp';

const P = 'rh6m_';

/** Igualdade do golden (README da caracterização): [] ≡ {} vazios, número por valor, objeto sem ordem. */
function igual(a: unknown, b: unknown): boolean {
  const vazio = (x: unknown) => x !== null && typeof x === 'object' && Object.keys(x).length === 0;
  if (vazio(a) && vazio(b)) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => igual(x, b[i]));
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return (
      ka.length === kb.length &&
      ka.every((k) => Object.hasOwn(b, k) && igual((a as Linha)[k], (b as Linha)[k]))
    );
  }
  return a === b;
}
const aqui = dirname(fileURLToPath(import.meta.url));
const HARNESS = resolve(aqui, 'php/rh-parte-b.php');

let amb: AmbienteTeste;
const db = () => amb.deps.banco.db;
type Linha = Record<string, unknown>;
async function q(c: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(c)) as unknown as [Linha[]];
  return l;
}

function libfaketime(): string {
  const candidatos = [
    process.env.CARAC_LIBFAKETIME ?? '',
    '/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1',
    '/usr/lib/aarch64-linux-gnu/faketime/libfaketime.so.1',
    '/usr/lib/faketime/libfaketime.so.1',
  ];
  const achada = candidatos.find((c) => c !== '' && existsSync(c));
  if (!achada) throw new Error('libfaketime não encontrada (apt install faketime)');
  return achada;
}

/** Roda o harness; com `agora` ("AAAA-MM-DD HH:MM:SS", hora de São Paulo), sob libfaketime. */
function php<T = unknown>(consultas: Record<string, unknown>[], agora?: string): T[] {
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    UNIFICAR_CONFIG: CONFIG_PHP,
    UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
    TZ: 'America/Sao_Paulo',
  };
  if (agora)
    Object.assign(env, {
      LD_PRELOAD: libfaketime(),
      FAKETIME: `@${agora}`,
      FAKETIME_DONT_FAKE_MONOTONIC: '1',
    });
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [HARNESS], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env,
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

const somar = (data: string, dias: number) =>
  new Date(Date.parse(`${data}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Vacinas: lote sorteado × Vaccine::evaluate vivo
// ---------------------------------------------------------------------------

function sortearVacina(r: () => number, id: number): VacinaMotor {
  return {
    id,
    key: `sintetica_${id}`,
    name: 'Regra sintética',
    active: 1,
    applies_to_all: escolher(r, [1, 1, 1, 0, '1', '0']),
    doses_total: escolher(r, [null, 0, 1, 1, 2, 3, 3]),
    next_dose_days: escolher(r, [null, null, 0, 30, 60, 180]),
    booster_months: escolher(r, [null, null, 12, 60, 120]),
    dose_schedule_days: escolher(r, [null, null, '0,30', '0,30,180', '0,60,180', '0;30;180']),
    dose_min_gap_days: escolher(r, [null, null, '0,28', '0,30,60', 'abc']),
    dose_min_from_first_days: escolher(r, [null, null, '0,30,120', '0,0,120']),
    serology: escolher(r, [null, null, 'Sorologia sintética']),
    serology_required: escolher(r, [null, null, 1]),
  };
}

function sortearRegistros(r: () => number, hoje: string): RegistroMotor[] {
  const n = escolher(r, [0, 1, 1, 2, 2, 3, 4]);
  const lista: RegistroMotor[] = [];
  for (let i = 0; i < n; i++) {
    const kind = escolher(r, ['dose', 'dose', 'dose', 'reforco', 'sorologia', 'dispensa', 'esquema_previo']);
    const aplicada = r() < 0.06 ? null : somar(hoje, -Math.floor(r() * 1500) + Math.floor(r() * 40));
    lista.push({
      id: i + 1,
      kind,
      dose_number: kind === 'dose' ? escolher(r, [null, 1, 2, 3, 4, i + 1, i + 1]) : null,
      applied_at: aplicada,
      valid_until: r() < 0.25 ? somar(hoje, Math.floor(r() * 800) - 400) : null,
      result:
        kind === 'sorologia'
          ? escolher(r, ['reagente', 'nao_reagente', 'inconclusivo', 'REAGENTE', null])
          : null,
      verified: escolher(r, [1, 1, 1, 0, '1', '0']),
    });
  }
  return lista;
}

// ---------------------------------------------------------------------------
// Banco: funcionários, férias e escalas fictícios
// ---------------------------------------------------------------------------

const emp: number[] = [];
let depto = 0;
const MESES = ['2027-02', '2028-02', '2027-04', '2027-01'] as const; // 28, 29, 30 e 31 dias

async function limpar(): Promise<void> {
  const ids = (await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`)).map((l) =>
    Number(l.id),
  );
  if (ids.length) {
    const lista = sql.join(
      ids.map((i) => sql`${i}`),
      sql`, `,
    );
    await db().execute(sql`DELETE FROM rh_shifts WHERE employee_id IN (${lista})`);
    await db().execute(sql`DELETE FROM rh_vacations WHERE employee_id IN (${lista})`);
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await db().execute(sql`DELETE FROM rh_shift_templates WHERE name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limpar();
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
  depto = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
  await db().execute(
    sql`INSERT INTO rh_shift_templates (name, work_hours, rest_hours, color, active) VALUES (${`${P}Diurno`}, 12, 36, '#198754', 1)`,
  );
  const modelo = Number(
    (await q(sql`SELECT id FROM rh_shift_templates WHERE name = ${`${P}Diurno`}`))[0]!.id,
  );
  // [status, leave_date, return_date]
  const pessoas: [string, string | null, string | null][] = [
    ['ativo', null, null],
    ['ativo', null, null],
    ['afastado', '2027-02-10', '2027-04-20'],
    ['afastado', null, null], // afastado sem data: o mês inteiro
    ['afastado', '2028-02-28', null],
    ['ativo', null, null],
  ];
  for (const [i, [status, saida, volta]] of pessoas.entries()) {
    await db().execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, department_id, status, leave_date, return_date)
      VALUES (${`${P}Pessoa ${i}`}, ${cpfFicticioRh(80 + i)}, '1990-01-01', 'O', '2020-01-01', ${depto}, ${status}, ${saida}, ${volta})`);
    emp.push(Number((await q(sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticioRh(80 + i)}`))[0]!.id));
  }
  const r = sorteador(6202);
  // Férias: por data e só por período, em todos os status.
  const status = ['solicitada', 'aprovada', 'em_gozo', 'concluida', 'rejeitada'];
  for (let i = 0; i < 24; i++) {
    const quem = escolher(r, emp);
    const ini = somar('2026-12-01', Math.floor(r() * 500));
    const fim = somar(ini, Math.floor(r() * 25));
    const soPeriodo = r() < 0.2;
    await db().execute(sql`
      INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, status)
      VALUES (${quem}, ${ini}, ${fim}, ${soPeriodo ? null : ini}, ${soPeriodo ? null : fim}, 10, ${escolher(r, status)})`);
  }
  // Escalas: no máximo uma por pessoa e dia, sem virar a meia-noite; algumas em falta/trocado.
  const usados = new Set<string>();
  const dias: string[] = [];
  for (const m of MESES) {
    const [a, mm] = m.split('-').map(Number) as [number, number];
    const n = new Date(Date.UTC(a, mm, 0)).getUTCDate();
    dias.push(`${m}-01`, `${m}-${String(n).padStart(2, '0')}`);
    for (let k = 0; k < 18; k++) dias.push(`${m}-${String(1 + Math.floor(r() * n)).padStart(2, '0')}`);
  }
  for (const d of dias) {
    const quem = escolher(r, emp);
    if (usados.has(`${quem}:${d}`)) continue;
    usados.add(`${quem}:${d}`);
    const h = 6 + Math.floor(r() * 10);
    const dur = 2 + Math.floor(r() * 6);
    await db().execute(sql`
      INSERT INTO rh_shifts (employee_id, department_id, template_id, shift_date, start_time, end_time, type, status)
      VALUES (${quem}, ${depto}, ${r() < 0.5 ? modelo : null}, ${d}, ${`${String(h).padStart(2, '0')}:00:00`},
              ${`${String(h + dur).padStart(2, '0')}:30:00`}, 'regular',
              ${escolher(r, ['agendado', 'agendado', 'confirmado', 'realizado', 'falta', 'trocado'])})`);
  }
}, 120_000);

afterAll(async () => {
  await limpar();
  await amb?.encerrar();
});

describe('vacinas: lote sorteado × Vaccine::evaluate vivo (libfaketime)', () => {
  for (const [agora, semente] of [
    ['2028-02-29 10:00:00', 7101],
    ['2027-12-31 23:30:00', 7102],
    ['2028-01-01 00:30:00', 7103],
  ] as const) {
    it(`relógio do PHP em ${agora}: 300 casos iguais ao motor`, () => {
      const hoje = agora.slice(0, 10);
      expect(php<string>([{ tipo: 'hoje' }], agora)[0]).toBe(hoje);
      const r = sorteador(semente);
      const casos = Array.from({ length: 300 }, (_, i) => ({
        vacina: sortearVacina(r, 100 + i),
        registros: sortearRegistros(r, hoje),
      }));
      const doPhp = php<Record<string, unknown>>(
        casos.map((c) => ({ tipo: 'evaluate', ...c })),
        agora,
      );
      const falhas: string[] = [];
      casos.forEach((c, i) => {
        const {
          records: _r,
          vaccine: _v,
          ...app
        } = avaliarVacina(c.vacina, c.registros, hoje, {
          corrigirV3: false,
          corrigirV6: false,
        }) as unknown as Record<string, unknown>;
        if (!igual(app, doPhp[i]))
          falhas.push(
            `${i}: ${JSON.stringify(c)} → app ${JSON.stringify(app)} × php ${JSON.stringify(doPhp[i])}`,
          );
      });
      expect(falhas.slice(0, 3)).toEqual([]);
    });
  }
});

describe('férias e escalas: sobreposição e conflito sorteados, PHP × app', () => {
  it('Vacation::overlapping × feriasSobrepostas: 400 casos', async () => {
    const r = sorteador(7201);
    const feriasIds = (
      await q(
        sql`SELECT id FROM rh_vacations WHERE employee_id IN (${sql.join(
          emp.map((e) => sql`${e}`),
          sql`, `,
        )})`,
      )
    ).map((l) => Number(l.id));
    const casos = Array.from({ length: 400 }, () => {
      const inicio = somar('2026-11-15', Math.floor(r() * 540));
      return {
        funcionario: escolher(r, emp),
        inicio,
        fim: somar(inicio, Math.floor(r() * 30) - 3),
        exceto: r() < 0.3 ? escolher(r, feriasIds) : 0,
      };
    });
    const doPhp = php<boolean>(casos.map((c) => ({ tipo: 'overlapping', ...c })));
    const app = [];
    for (const c of casos) app.push(await feriasSobrepostas(db(), c.funcionario, c.inicio, c.fim, c.exceto));
    expect(app).toEqual(doPhp);
    expect(app.filter(Boolean).length).toBeGreaterThan(20);
    expect(app.filter((x) => !x).length).toBeGreaterThan(20);
  });

  it('Shift::hasConflict × temConflito: 400 casos no mesmo dia (sem virar a meia-noite)', async () => {
    const r = sorteador(7202);
    const escalas = await q(
      sql`SELECT id, employee_id, shift_date FROM rh_shifts WHERE employee_id IN (${sql.join(
        emp.map((e) => sql`${e}`),
        sql`, `,
      )})`,
    );
    const casos = Array.from({ length: 400 }, () => {
      const base = escolher(r, escalas);
      const h = 4 + Math.floor(r() * 16);
      const fim = Math.min(23, h + 1 + Math.floor(r() * 6));
      return {
        funcionario: r() < 0.8 ? Number(base.employee_id) : escolher(r, emp),
        data: r() < 0.85 ? String(base.shift_date) : somar(String(base.shift_date), escolher(r, [-1, 1])),
        inicio: `${String(h).padStart(2, '0')}:${escolher(r, ['00', '30'])}`,
        fim: `${String(fim).padStart(2, '0')}:${escolher(r, ['00', '30', '59'])}`,
        exceto: r() < 0.3 ? Number(base.id) : 0,
      };
    });
    const doPhp = php<boolean>(casos.map((c) => ({ tipo: 'conflito', ...c })));
    const app = [];
    for (const c of casos)
      app.push(await temConflito(db(), c.funcionario, c.data, c.inicio, c.fim, c.exceto));
    expect(app).toEqual(doPhp);
    expect(app.filter(Boolean).length).toBeGreaterThan(20);
    expect(app.filter((x) => !x).length).toBeGreaterThan(20);
  });
});

describe('escala mensal: buildMonthly × escalaMensal em meses de 28 a 31 dias', () => {
  for (const mes of MESES) {
    it(`${mes}: as mesmas pessoas, células e totais`, async () => {
      const [doPhp] = php<{
        mes: string;
        diasNoMes: number;
        ids: number[];
        grade: Record<string, Record<string, Record<string, string> | null>>;
        totais: Record<string, { P: number; F: number; A: number }>;
      }>([{ tipo: 'mensal', mes, setor: depto }]);
      const app = await escalaMensal(db(), mes, depto, '2027-06-15');
      expect(app.mes).toBe(doPhp!.mes);
      expect(app.diasNoMes).toBe(doPhp!.diasNoMes);
      expect(app.linhas.map((l) => l.funcionarioId)).toEqual(doPhp!.ids);
      let celulas = 0;
      for (const l of app.linhas) {
        const g = doPhp!.grade[String(l.funcionarioId)]!;
        const comoPhp = l.celulas.map((c) =>
          c === null
            ? null
            : c.tipo === 'P'
              ? { tipo: 'P', cor: c.cor, ini: c.inicio, fim: c.fim, tpl: c.modelo, stt: c.situacao }
              : { tipo: c.tipo },
        );
        const doPhpLinha = Array.from({ length: doPhp!.diasNoMes }, (_, i) => g[String(i + 1)] ?? null);
        expect(comoPhp, `funcionário ${l.funcionarioId}`).toEqual(doPhpLinha);
        expect(l.totais).toEqual(doPhp!.totais[String(l.funcionarioId)]);
        celulas += comoPhp.filter((c) => c !== null).length;
      }
      expect(celulas).toBeGreaterThan(10);
    });
  }
});
