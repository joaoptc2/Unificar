/**
 * O RH parte (b) inteiro pela API, rota a rota (docs/porte-rh.md §21.1) — o
 * percurso que o usuario-do-banco.test.ts roda com SÓ os GRANT de
 * deploy/vps/mariadb/webapp-privilegios.txt (§26) e que a integração roda com
 * o usuário de testes: vencimentos (cadastro e renovação com anexo, lista,
 * CSV, download, exclusão), agenda, férias (cadastro, edição, decisão com o
 * bloco na agenda, exclusão), escalas (modelos, semana, mensal, troca pedida
 * e aprovada, remoção), catálogo de vacinas, registros (com comprovante),
 * validação, painel, ficha, solicitações (uma, todas, cancelar) e as
 * exclusões.
 *
 * Cada pedido tem de responder o código esperado: um GRANT faltando vira 500
 * ("command denied") e reprova. Dados fictícios: nomes com o prefixo
 * recebido, CPF 000.000.0XX-XX, sem e-mail de pessoa real.
 */
import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { Db } from '@unificar/db';
import type { App } from '../../src/servidor';
import { API, comSessao, type Sessao } from './http';
import { multipart, PNG_1PX } from './intranet';
import { cpfFicticioRh } from './rh-banco';

const RHAPI = `${API}/rh`;

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface PercursoRhB {
  app: App;
  /** Conexão com privilégio total (a do teste), só para preparar e achar ids. */
  raiz: Db;
  sessao: Sessao;
  /** Prefixo dos nomes fictícios. */
  prefixo: string;
  /** Faixa dos CPFs fictícios: base + 0..3. */
  cpfBase: number;
}

export interface FixturaRhB {
  departamento: number;
  funcionario: number;
  colega: number;
}

const linhas = async <T>(raiz: Db, q: ReturnType<typeof sql>): Promise<T[]> =>
  ((await raiz.execute(q)) as unknown as [T[]])[0];

/** Setor e dois funcionários ativos dele (pela conexão com privilégio total). */
export async function prepararRhB(raiz: Db, prefixo: string, cpfBase: number): Promise<FixturaRhB> {
  await raiz.execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${prefixo}SetorB`}, 1)`);
  const [d] = await linhas<{ id: number }>(
    raiz,
    sql`SELECT id FROM rh_departments WHERE name = ${`${prefixo}SetorB`}`,
  );
  const departamento = Number(d!.id);
  const ids: number[] = [];
  for (const [i, nome] of ['Pessoa B', 'Colega B'].entries()) {
    await raiz.execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, department_id, status)
      VALUES (${`${prefixo}${nome}`}, ${cpfFicticioRh(cpfBase + i)}, '1990-01-01', 'O', '2020-01-01', ${departamento}, 'ativo')`);
    const [e] = await linhas<{ id: number }>(
      raiz,
      sql`SELECT id FROM rh_employees WHERE full_name = ${`${prefixo}${nome}`}`,
    );
    ids.push(Number(e!.id));
  }
  return { departamento, funcionario: ids[0]!, colega: ids[1]! };
}

/** Apaga o que o percurso deixou (pela conexão com privilégio total). */
export async function limparPercursoRhB(raiz: Db, prefixo: string): Promise<void> {
  const emps = await linhas<{ id: number }>(
    raiz,
    sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${prefixo}%`}`,
  );
  const ids = emps.map((e) => Number(e.id));
  if (ids.length) {
    const lista = sql.join(
      ids.map((e) => sql`${e}`),
      sql`, `,
    );
    await raiz.execute(sql`DELETE FROM rh_requests WHERE employee_id IN (${lista})`);
    for (const t of [
      'rh_vaccine_requests',
      'rh_employee_vaccines',
      'rh_shifts',
      'rh_vacations',
      'rh_schedules',
      'rh_expirations',
      'rh_user_profile',
    ]) {
      await raiz.execute(sql`DELETE FROM ${sql.raw(t)} WHERE employee_id IN (${lista})`);
    }
    await raiz.execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await raiz.execute(sql`DELETE FROM rh_schedules WHERE title LIKE ${`%${prefixo}%`}`);
  await raiz.execute(sql`DELETE FROM rh_vaccines WHERE name LIKE ${`${prefixo}%`}`);
  await raiz.execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${prefixo}%`}`);
  await raiz.execute(
    sql`DELETE FROM notifications WHERE title LIKE ${`%${prefixo}%`} OR message LIKE ${`%${prefixo}%`}`,
  );
  await raiz.execute(
    sql`DELETE FROM mail_queue WHERE subject LIKE ${`%${prefixo}%`} OR body_html LIKE ${`%${prefixo}%`}`,
  );
}

/** O percurso inteiro; devolve a fixtura (os ids) para o teste conferir depois. */
export async function percorrerRhParteB(p: PercursoRhB): Promise<FixturaRhB> {
  const { app, raiz, sessao, prefixo: P } = p;
  const f = await prepararRhB(raiz, P, p.cpfBase);

  const pedir = async (method: Metodo, url: string, corpo?: unknown, esperado = 200) => {
    const r = await app.inject({
      method,
      url: `${RHAPI}${url}`,
      ...comSessao(sessao, corpo === undefined ? {} : { 'content-type': 'application/json' }),
      ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
    });
    expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
    return r;
  };
  const enviar = async (
    method: 'POST' | 'PUT',
    url: string,
    campos: Record<string, string>,
    comArquivo: boolean,
    esperado = 200,
  ) => {
    const m = multipart(
      campos,
      comArquivo ? { file: { nome: 'comprovante.png', tipo: 'image/png', bytes: PNG_1PX } } : {},
    );
    const r = await app.inject({
      method,
      url: `${RHAPI}${url}`,
      ...comSessao(sessao, m.headers),
      payload: m.payload,
    });
    expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
    return r;
  };
  const id = (r: { body: string }) => Number((JSON.parse(r.body) as { id: number }).id);

  // ---- vencimentos (RHB7–RHB19) ----------------------------------------------
  await pedir('GET', '/vencimentos/opcoes');
  const venc = id(
    await enviar(
      'POST',
      '/vencimentos',
      {
        employee_id: String(f.funcionario),
        type: 'outro',
        title: `${P}Venc`,
        description: 'descrição fictícia',
        issue_date: '2026-01-10',
        expiry_date: '2027-01-10',
        alert_days: '30',
      },
      true,
    ),
  );
  expect(venc).toBeGreaterThan(0);
  await pedir('GET', `/vencimentos?busca=${encodeURIComponent(P)}`);
  await pedir('GET', `/vencimentos/${venc}`);
  await enviar(
    'PUT',
    `/vencimentos/${venc}`,
    {
      employee_id: String(f.funcionario),
      type: 'outro',
      title: `${P}Venc`,
      description: 'renovado',
      issue_date: '2027-01-10',
      expiry_date: '2028-01-10',
      alert_days: '45',
    },
    true,
  );
  const [hist] = await linhas<{ n: number }>(
    raiz,
    sql`SELECT COUNT(*) AS n FROM rh_expiration_history WHERE expiration_id = ${venc}`,
  );
  expect(Number(hist!.n)).toBe(1);
  await pedir('GET', '/vencimentos/exportar');
  await pedir('GET', `/arquivos/expiration/${venc}`);
  const venc2 = id(
    await enviar(
      'POST',
      '/vencimentos',
      {
        employee_id: String(f.funcionario),
        type: 'outro',
        title: `${P}Venc2`,
        description: '',
        issue_date: '',
        expiry_date: '2026-06-01',
        alert_days: '30',
      },
      false,
    ),
  );
  await pedir('DELETE', `/vencimentos/${venc2}`);

  // ---- agenda (RHB28–RHB33) --------------------------------------------------
  await pedir('GET', '/agenda/opcoes');
  const comp = id(
    await pedir('POST', '/agenda', {
      employee_id: String(f.funcionario),
      title: `${P}Compromisso`,
      description: '',
      event_date: '2026-03-10',
      event_time: '09:00',
      end_time: '10:00',
      event_type: 'reuniao',
      color: '#0d6efd',
    }),
  );
  await pedir('GET', '/agenda/eventos?inicio=2026-03-01&fim=2026-03-31');
  await pedir('GET', `/agenda/${comp}`);
  await pedir('PUT', `/agenda/${comp}`, {
    employee_id: '0',
    title: `${P}Compromisso`,
    description: 'x',
    event_date: '2026-03-11',
    event_time: '',
    end_time: '',
    event_type: 'outro',
    color: '',
  });
  await pedir('DELETE', `/agenda/${comp}`);

  // ---- férias (RHB34–RHB43) --------------------------------------------------
  await pedir('GET', '/ferias/opcoes');
  const fer = id(
    await pedir('POST', '/ferias', {
      employee_id: String(f.funcionario),
      start_date: '2026-07-01',
      end_date: '2026-07-20',
      period_start: '2025-07-01',
      period_end: '2026-06-30',
      sold_days: '0',
      installment: '1',
      status: 'planejada',
      notes: '',
    }),
  );
  await pedir('GET', '/ferias');
  await pedir('GET', `/ferias/${fer}`);
  await pedir('PUT', `/ferias/${fer}`, {
    employee_id: String(f.funcionario),
    start_date: '2026-07-02',
    end_date: '2026-07-21',
    period_start: '2025-07-01',
    period_end: '2026-06-30',
    sold_days: '0',
    installment: '1',
    status: 'planejada',
    notes: 'ajuste',
  });
  await pedir('POST', `/ferias/${fer}/decisao`, { decision: 'aprovar', response: '' });
  const blocos = await linhas<{ n: number }>(
    raiz,
    sql`SELECT COUNT(*) AS n FROM rh_schedules WHERE title LIKE ${`Ferias: % [vac:${fer}]`}`,
  );
  expect(Number(blocos[0]!.n)).toBe(1);
  await pedir('DELETE', `/ferias/${fer}`);

  // ---- escalas (RHB44–RHB51) -------------------------------------------------
  await pedir('GET', '/escalas/modelos');
  const esc = id(
    await pedir('POST', '/escalas', {
      employee_id: String(f.funcionario),
      shift_date: '2026-04-06',
      start_time: '07:00',
      end_time: '19:00',
      department_id: String(f.departamento),
      template_id: '0',
      type: 'regular',
      notes: '',
    }),
  );
  await pedir('GET', `/escalas?departamento=${f.departamento}&semana=2026-04-06`);
  await pedir('GET', `/escalas/mensal?mes=2026-04&departamento=${f.departamento}`);
  await pedir('POST', `/escalas/${esc}/troca`, { swap_employee_id: String(f.colega) });
  await pedir('POST', `/escalas/${esc}/troca/aprovar`);
  await pedir('DELETE', `/escalas/${esc}`);

  // ---- vacinação (RHB52–RHB64) -----------------------------------------------
  await pedir('GET', '/config/vacinas');
  const vac = id(
    await pedir('POST', '/config/vacinas', {
      name: `${P}Vacina`,
      category: 'recomendada',
      target: '',
      doses_total: '1',
      schedule: '',
      next_dose_days: '',
      dose_schedule_days: '',
      dose_min_gap_days: '',
      dose_min_from_first_days: '',
      booster_months: '12',
      validity_rule: '',
      serology: '',
      serology_required: '',
      applies_to_all: '1',
      notes: '',
      sort_order: '99',
    }),
  );
  await pedir('PUT', `/config/vacinas/${vac}`, {
    name: `${P}Vacina`,
    category: 'recomendada',
    target: 'todos',
    doses_total: '1',
    schedule: '',
    next_dose_days: '',
    dose_schedule_days: '',
    dose_min_gap_days: '',
    dose_min_from_first_days: '',
    booster_months: '12',
    validity_rule: '',
    serology: '',
    serology_required: '',
    applies_to_all: '1',
    notes: '',
    sort_order: '99',
  });
  await pedir('POST', `/config/vacinas/${vac}/alternar`);
  await pedir('POST', `/config/vacinas/${vac}/alternar`);
  const reg = id(
    await enviar(
      'POST',
      '/vacinas/registros',
      {
        employee_id: String(f.funcionario),
        vaccine_id: String(vac),
        kind: 'dose',
        applied_at: '2024-01-10',
        dose_number: '1',
        result: '',
        dose_label: '',
        valid_until: '',
        batch: 'L1',
        manufacturer: '',
        reason: '',
        notes: '',
      },
      true,
    ),
  );
  await pedir('GET', `/funcionarios/${f.funcionario}/vacinas`);
  await pedir('GET', '/vacinas');
  await pedir('GET', `/vacinas?status=vencida&vacina=${vac}&departamento=${f.departamento}`);
  await pedir('POST', `/vacinas/registros/${reg}/validacao`, {
    reject: '',
    applied_at: '2024-01-10',
    dose_number: '1',
    valid_until: '',
  });
  await pedir('GET', `/arquivos/vaccine/${reg}`);
  const sol = id(
    await pedir('POST', '/vacinas/solicitacoes', {
      employee_id: String(f.funcionario),
      vaccine_id: String(vac),
      kind: 'renovacao',
      message: '',
      due_date: '2026-12-31',
    }),
  );
  await pedir('GET', '/vacinas/solicitacoes?status=aberta');
  await pedir('POST', `/vacinas/solicitacoes/${sol}/cancelar`);
  await pedir('POST', '/vacinas/solicitacoes/lote', {
    employee_id: String(f.funcionario),
    include_pending: '',
  });
  await pedir('DELETE', `/vacinas/registros/${reg}`);
  // Com solicitações da vacina, o catálogo não apaga (DR127).
  await pedir('DELETE', `/config/vacinas/${vac}`, undefined, 409);
  return f;
}
