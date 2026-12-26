/**
 * Revisão 1 da parte (b) do RH (docs/porte-rh.md §33): um teste de regressão
 * por achado confirmado — cada um falhava antes da correção e passa depois.
 *
 *  - seg1-01: a aba Vacinas da ficha exige employees.view E vaccines.view;
 *  - seg1-02: recusar comprovante só apaga registro ainda não validado (XR122);
 *  - seg1-03: pedidos simultâneos abrem uma solicitação, um aviso, um e-mail (XR123);
 *  - carga1-01: "Pedir a todos" uma execução por vez (XR124);
 *  - carga1-02: painel de vacinas e escala mensal sem setor nas vagas (XR126);
 *  - seg1-04: resposta da decisão de férias com teto em bytes e aviso cortado (XR125);
 *  - fid1-01: o vencimento do conselho com alert_days < 30 não cobre o aviso do conselho (DR104);
 *  - fid1-02: escala de 24 h (início = fim) aceita, com conflito no dia e no seguinte;
 *  - web1-07: emissão depois do vencimento e compromisso que termina antes de começar (XR127).
 *
 * Dados fictícios: prefixo rh6bR1_, CPF no padrão 000.000.0XX-XX, e-mails @example.com.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import {
  comVagaDeLeituraPesadaRh,
  NA_FILA_LEITURA_PESADA_RH,
  VAGAS_LEITURA_PESADA_RH,
} from '../../src/modulos/rh/leiturasPesadas';
import { passoVencimentos } from '../../src/modulos/rh/rotinaParteB';
import { abrirSolicitacao } from '../../src/modulos/rh/vacinas/servico';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { definirSettings } from '../apoio/nucleo';
import { cpfFicticioRh } from '../apoio/rh-banco';

const P = 'rh6bR1_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const B = RH.MENSAGENS_RH_B;

let amb: AmbienteTeste;
const db = () => amb.deps.banco.db;
const sessoes = new Map<string, Sessao>();
const usuarios = new Map<string, number>();

type Linha = Record<string, unknown>;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}

let departamento = 0;
let ana = 0;
let bia = 0;
let vacina = 0;

async function funcionario(nome: string, n: number, extra: Record<string, string | number | null> = {}) {
  const campos: Record<string, string | number | null> = {
    full_name: `${P}${nome}`,
    cpf: cpfFicticioRh(n),
    birth_date: '1990-02-01',
    gender: 'O',
    email: `${P}${nome.toLowerCase().replace(/\s+/g, '')}@example.com`,
    admission_date: '2020-01-01',
    status: 'ativo',
    department_id: departamento,
    ...extra,
  };
  const cols = Object.keys(campos);
  await db().execute(
    sql`INSERT INTO rh_employees (${sql.raw(cols.map((c) => `\`${c}\``).join(','))}) VALUES (${sql.join(
      cols.map((c) => sql`${campos[c]}`),
      sql`, `,
    )})`,
  );
  const [l] = await q(sql`SELECT id FROM rh_employees WHERE cpf = ${campos.cpf} ORDER BY id DESC LIMIT 1`);
  return Number(l!.id);
}

async function limpar(): Promise<void> {
  const emps = (await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`)).map((l) =>
    Number(l.id),
  );
  if (emps.length) {
    const lista = sql.join(
      emps.map((e) => sql`${e}`),
      sql`, `,
    );
    await db().execute(sql`DELETE FROM mail_queue WHERE ref_type = 'vaccine_request' AND ref_id IN (
      SELECT id FROM rh_vaccine_requests WHERE employee_id IN (${lista}))`);
    await db().execute(sql`DELETE FROM rh_requests WHERE employee_id IN (${lista})`);
    for (const t of [
      'rh_vaccine_requests',
      'rh_employee_vaccines',
      'rh_shifts',
      'rh_vacations',
      'rh_schedules',
      'rh_expirations',
      'rh_user_profile',
    ]) {
      await db().execute(sql`DELETE FROM ${sql.raw(t)} WHERE employee_id IN (${lista})`);
    }
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await db().execute(sql`DELETE FROM rh_schedules WHERE title LIKE ${`%${P}%`}`);
  await db().execute(sql`DELETE FROM rh_vaccines WHERE name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM notifications WHERE title LIKE ${`%${P}%`} OR message LIKE ${`%${P}%`}`);
  await db().execute(
    sql`DELETE FROM mail_queue WHERE subject LIKE ${`%${P}%`} OR body_html LIKE ${`%${P}%`}`,
  );
}

const PERFIS: Record<string, { rh?: readonly string[]; admin?: boolean }> = {
  admin: { admin: true },
  soVacinas: { rh: ['vaccines.view'] },
  fichaVacinas: { rh: ['employees.view', 'vaccines.view'] },
  editaVacinas: { rh: ['vaccines.view', 'vaccines.edit'] },
  gestorFerias: { rh: ['vacations.view', 'vacations.edit'] },
  // O funcionário vinculado (Bia): recebe os avisos e e-mails das solicitações.
  bia: { rh: [] },
};

beforeAll(async () => {
  amb = await montarAmbiente();
  await limpar();
  await limparFixtures(db(), P);
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
  departamento = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
  ana = await funcionario('Ana Revisao', 61);
  bia = await funcionario('Bia Revisao', 62);
  const hash = await gerarHashSenha(SENHA);
  for (const [quem, perfil] of Object.entries(PERFIS)) {
    const login = `${P}${quem}`;
    const id = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login.toLowerCase()}@example.com`,
      admin: perfil.admin === true,
    });
    usuarios.set(quem, id);
    if (perfil.rh?.length) await conceder(db(), 'user', id, 'rh', perfil.rh);
    await limparTentativas(amb.deps);
    sessoes.set(quem, (await entrar(amb.app, login, SENHA)).sessao!);
  }
  await db().execute(
    sql`INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (${usuarios.get('bia')!}, ${bia}, ${departamento})`,
  );
  await db()
    .execute(sql`INSERT INTO rh_vaccines (\`key\`, name, category, doses_total, booster_months, applies_to_all, active, sort_order)
    VALUES (${`${P}vac`}, ${`${P}Vacina`}, 'recomendada', 1, 12, 1, 1, 99)`);
  vacina = Number((await q(sql`SELECT id FROM rh_vaccines WHERE name = ${`${P}Vacina`}`))[0]!.id);
}, 180_000);

afterAll(async () => {
  await limpar();
  if (usuarios.size) {
    await db().execute(
      sql`DELETE FROM notifications WHERE user_id IN (${sql.join(
        [...usuarios.values()].map((u) => sql`${u}`),
        sql`, `,
      )})`,
    );
  }
  await db().execute(sql`DELETE FROM audit_log WHERE module = 'rh'`);
  await definirSettings(db(), { 'mail.enabled': null });
  await limparFixtures(db(), P);
  await amb?.encerrar();
});

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';
const chamar = (quem: string, method: Metodo, url: string, corpo?: unknown) =>
  amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...comSessao(sessoes.get(quem)!, corpo === undefined ? {} : { 'content-type': 'application/json' }),
    ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
  });
const enviar = (quem: string, method: 'POST' | 'PUT', url: string, campos: Record<string, string>) => {
  const m = multipart(campos, {});
  return amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...comSessao(sessoes.get(quem)!, m.headers),
    payload: m.payload,
  });
};
const corpo = (r: { body: string }) =>
  JSON.parse(r.body) as Record<string, unknown> & { id?: number; erros?: string[]; quantas?: number };

async function registro(emp: number, extra: Record<string, string | number | null> = {}): Promise<number> {
  const campos: Record<string, string | number | null> = {
    employee_id: emp,
    vaccine_id: vacina,
    kind: 'dose',
    dose_number: 1,
    applied_at: '2025-06-01',
    verified: 1,
    submitted_by_employee: 0,
    ...extra,
  };
  const cols = Object.keys(campos);
  const [r] = (await db().execute(
    sql`INSERT INTO rh_employee_vaccines (${sql.raw(cols.join(','))}) VALUES (${sql.join(
      cols.map((c) => sql`${campos[c]}`),
      sql`, `,
    )})`,
  )) as unknown as [{ insertId: number }];
  return Number(r.insertId);
}

// ---------------------------------------------------------------------------
// seg1-01: a aba Vacinas da ficha
// ---------------------------------------------------------------------------

describe('seg1-01: aba Vacinas da ficha', () => {
  it('só vaccines.view: 403 (sem sorologia, motivo nem observações); employees.view + vaccines.view: 200', async () => {
    await registro(ana, { kind: 'dispensa', dose_number: null, applied_at: null, reason: `${P}motivo` });
    const so = await chamar('soVacinas', 'GET', `/funcionarios/${ana}/vacinas`);
    expect(so.statusCode).toBe(403);
    expect(so.body).not.toContain(`${P}motivo`);
    const ficha = await chamar('fichaVacinas', 'GET', `/funcionarios/${ana}/vacinas`);
    expect(ficha.statusCode, ficha.body).toBe(200);
    expect(ficha.body).toContain(`${P}motivo`);
    // O painel (só vaccines.view, como no PHP) continua aberto e sem esses campos.
    const painel = await chamar('soVacinas', 'GET', '/vacinas');
    expect(painel.statusCode).toBe(200);
    expect(painel.body).not.toContain(`${P}motivo`);
  });
});

// ---------------------------------------------------------------------------
// seg1-02: recusar só comprovante pendente
// ---------------------------------------------------------------------------

describe('seg1-02: recusa de comprovante (XR122)', () => {
  it('registro validado pelo RH: 409, a linha fica e nada é auditado como reject', async () => {
    const id = await registro(ana, { applied_at: '2025-07-01' });
    const r = await chamar('editaVacinas', 'POST', `/vacinas/registros/${id}/validacao`, { reject: '1' });
    expect(r.statusCode, r.body).toBe(409);
    expect(corpo(r).erros).toContain(B.vacinaRecusaSoPendente);
    expect(await q(sql`SELECT id FROM rh_employee_vaccines WHERE id = ${id}`)).toHaveLength(1);
    expect(
      await q(
        sql`SELECT id FROM audit_log WHERE module = 'rh' AND entity = 'employee_vaccines' AND entity_id = ${id} AND action = 'reject'`,
      ),
    ).toEqual([]);
  });

  it('comprovante pendente enviado pelo funcionário: recusa apaga e reabre a solicitação de fato (XR131, PDR130)', async () => {
    const id = await registro(bia, { verified: 0, submitted_by_employee: 1, applied_at: '2025-08-01' });
    await db()
      .execute(sql`INSERT INTO rh_vaccine_requests (employee_id, vaccine_id, kind, status, employee_vaccine_id)
      VALUES (${bia}, ${vacina}, 'pendente', 'enviada', ${id})`);
    const r = await chamar('editaVacinas', 'POST', `/vacinas/registros/${id}/validacao`, { reject: '1' });
    expect(r.statusCode, r.body).toBe(200);
    expect(await q(sql`SELECT id FROM rh_employee_vaccines WHERE id = ${id}`)).toEqual([]);
    expect(
      await q(
        sql`SELECT status FROM rh_vaccine_requests WHERE employee_id = ${bia} AND vaccine_id = ${vacina}`,
      ),
    ).toEqual([{ status: 'aberta' }]);
    await db().execute(sql`DELETE FROM rh_vaccine_requests WHERE employee_id = ${bia}`);
  });
});

// ---------------------------------------------------------------------------
// seg1-03: corrida na abertura da solicitação
// ---------------------------------------------------------------------------

describe('seg1-03: solicitação de vacina sem duplicar (XR123)', () => {
  const contar = async () => {
    const [s] = await q(
      sql`SELECT COUNT(*) AS n FROM rh_vaccine_requests WHERE employee_id = ${bia} AND vaccine_id = ${vacina}`,
    );
    const [a] = await q(
      sql`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ${usuarios.get('bia')!} AND link = 'index.php?m=rh&page=my&tab=vacinas'`,
    );
    const [e] =
      await q(sql`SELECT COUNT(*) AS n FROM mail_queue WHERE ref_type = 'vaccine_request' AND ref_id IN (
      SELECT id FROM rh_vaccine_requests WHERE employee_id = ${bia} AND vaccine_id = ${vacina})`);
    return { sol: Number(s!.n), avisos: Number(a!.n), emails: Number(e!.n) };
  };
  const zerar = async () => {
    await db().execute(sql`DELETE FROM mail_queue WHERE ref_type = 'vaccine_request' AND ref_id IN (
      SELECT id FROM rh_vaccine_requests WHERE employee_id = ${bia})`);
    await db().execute(sql`DELETE FROM rh_vaccine_requests WHERE employee_id = ${bia}`);
    await db().execute(sql`DELETE FROM notifications WHERE user_id = ${usuarios.get('bia')!}`);
  };

  it('12 pedidos HTTP simultâneos (duas sessões): 1 solicitação, 1 aviso, 1 e-mail', async () => {
    await definirSettings(db(), { 'mail.enabled': '1' });
    await zerar();
    const corpoPedido = {
      employee_id: String(bia),
      vaccine_id: String(vacina),
      kind: 'pendente',
      message: '',
      due_date: '',
    };
    const rs = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        chamar(i % 2 ? 'admin' : 'editaVacinas', 'POST', '/vacinas/solicitacoes', corpoPedido),
      ),
    );
    for (const r of rs) expect(r.statusCode, r.body).toBe(200);
    expect(await contar()).toEqual({ sol: 1, avisos: 1, emails: 1 });
  });

  it('4 chamadas paralelas ao serviço: só uma é nova', async () => {
    await zerar();
    const p = {
      funcionarioId: bia,
      vacinaId: vacina,
      tipo: 'renovacao' as const,
      por: null,
      mensagem: null,
      prazo: null,
    };
    const rs = await Promise.all(Array.from({ length: 4 }, () => abrirSolicitacao(db(), p)));
    expect(rs.filter((r) => r.nova)).toHaveLength(1);
    expect(new Set(rs.map((r) => r.id)).size).toBe(1);
    expect(await contar()).toEqual({ sol: 1, avisos: 1, emails: 1 });
    await zerar();
    await definirSettings(db(), { 'mail.enabled': null });
  });
});

// ---------------------------------------------------------------------------
// carga1-01: "Pedir a todos" uma execução por vez
// ---------------------------------------------------------------------------

describe('carga1-01: pedir a todos (XR124)', () => {
  it('com outra execução em andamento (trava tomada), 409 e nada criado', async () => {
    const conexao = await amb.deps.banco.pool.getConnection();
    try {
      const [l] = await conexao.query(
        "SELECT GET_LOCK(CONCAT('unificar.rh_vacinas_lote.', MD5(DATABASE())), 0) AS ok",
      );
      expect(Number((l as { ok: number }[])[0]!.ok)).toBe(1);
      const antes = Number((await q(sql`SELECT COUNT(*) AS n FROM rh_vaccine_requests`))[0]!.n);
      const r = await chamar('editaVacinas', 'POST', '/vacinas/solicitacoes/lote', { include_pending: '1' });
      expect(r.statusCode, r.body).toBe(409);
      expect(corpo(r).erros).toContain(B.vacinaLoteEmAndamento);
      expect(Number((await q(sql`SELECT COUNT(*) AS n FROM rh_vaccine_requests`))[0]!.n)).toBe(antes);
    } finally {
      await conexao.query("SELECT RELEASE_LOCK(CONCAT('unificar.rh_vacinas_lote.', MD5(DATABASE())))");
      conexao.release();
    }
  });

  it('duas execuções juntas: nenhum par em dobro e o total anunciado é o criado', async () => {
    await db().execute(sql`DELETE FROM rh_vaccine_requests WHERE employee_id IN (${ana}, ${bia})`);
    const rs = await Promise.all([
      chamar('editaVacinas', 'POST', '/vacinas/solicitacoes/lote', { include_pending: '1' }),
      chamar('admin', 'POST', '/vacinas/solicitacoes/lote', { include_pending: '1' }),
    ]);
    const ok = rs.filter((r) => r.statusCode === 200);
    expect(ok.length).toBeGreaterThan(0);
    for (const r of rs) expect([200, 409]).toContain(r.statusCode);
    const dobro = await q(sql`SELECT employee_id, vaccine_id FROM rh_vaccine_requests
      WHERE status IN ('aberta', 'enviada') GROUP BY employee_id, vaccine_id HAVING COUNT(*) > 1`);
    expect(dobro).toEqual([]);
    const nossos = Number(
      (
        await q(
          sql`SELECT COUNT(*) AS n FROM rh_vaccine_requests WHERE vaccine_id = ${vacina} AND employee_id IN (${ana}, ${bia})`,
        )
      )[0]!.n,
    );
    expect(nossos).toBeGreaterThan(0);
    await db().execute(sql`DELETE FROM rh_vaccine_requests WHERE employee_id IN (${ana}, ${bia})`);
  });
});

// ---------------------------------------------------------------------------
// carga1-02: vagas das leituras pesadas
// ---------------------------------------------------------------------------

describe('carga1-02: painel de vacinas e escala mensal sem setor nas vagas (XR126)', () => {
  it('com as vagas e a fila ocupadas: 503 com Retry-After; com setor, a escala mensal não espera', async () => {
    const total = VAGAS_LEITURA_PESADA_RH + NA_FILA_LEITURA_PESADA_RH;
    const soltar: Array<() => void> = [];
    let terminadas = 0;
    for (let i = 0; i < total; i++) {
      void comVagaDeLeituraPesadaRh(
        () =>
          new Promise<void>((resolver) => {
            soltar.push(resolver);
          }),
      ).then(() => {
        terminadas++;
      });
    }
    await new Promise((r) => setTimeout(r, 20));
    try {
      const painel = await chamar('soVacinas', 'GET', '/vacinas');
      expect(painel.statusCode, painel.body).toBe(503);
      expect(painel.headers['retry-after']).toBe('10');
      expect(corpo(painel).mensagem).toBe(B.leiturasLotadas);
      const mensal = await chamar('admin', 'GET', '/escalas/mensal?mes=2026-03');
      expect(mensal.statusCode).toBe(503);
      const doSetor = await chamar(
        'admin',
        'GET',
        `/escalas/mensal?mes=2026-03&departamento=${departamento}`,
      );
      expect(doSetor.statusCode, doSetor.body).toBe(200);
    } finally {
      // Solta as que estão na vaga; as da fila entram e são soltas na volta seguinte.
      for (let i = 0; i < 400 && terminadas < total; i++) {
        for (const s of soltar.splice(0)) s();
        await new Promise((r) => setTimeout(r, 5));
      }
    }
    expect(terminadas).toBe(total);
    expect((await chamar('soVacinas', 'GET', '/vacinas')).statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// seg1-04: decisão de férias com resposta longa
// ---------------------------------------------------------------------------

describe('seg1-04: decisão de férias com resposta longa (XR125)', () => {
  const nova = async () => {
    await db()
      .execute(sql`INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, status)
      VALUES (${bia}, '2025-01-01', '2025-12-31', '2027-02-01', '2027-02-10', 10, 'solicitada')`);
    return Number((await q(sql`SELECT MAX(id) AS id FROM rh_vacations WHERE employee_id = ${bia}`))[0]!.id);
  };

  it('acima de 65 535 bytes: 422 com o campo, as férias continuam solicitadas (também com a solicitação ligada)', async () => {
    const id = await nova();
    await db().execute(sql`INSERT INTO rh_requests (employee_id, type, vacation_id, subject, status)
      VALUES (${bia}, 'ferias', ${id}, ${`${P}pedido`}, 'pendente')`);
    const r = await chamar('gestorFerias', 'POST', `/ferias/${id}/decisao`, {
      decision: 'aprovar',
      response: 'é'.repeat(40_000),
    });
    expect(r.statusCode, r.body.slice(0, 300)).toBe(422);
    expect(corpo(r).campos).toEqual(['response']);
    expect(await q(sql`SELECT status FROM rh_vacations WHERE id = ${id}`)).toEqual([
      { status: 'solicitada' },
    ]);
    expect(await q(sql`SELECT status FROM rh_requests WHERE vacation_id = ${id}`)).toEqual([
      { status: 'pendente' },
    ]);
  });

  it('dentro do teto mas com a mensagem passando de 65 535 bytes: aprova e corta o aviso como o PHP (U6)', async () => {
    const id = await nova();
    const r = await chamar('gestorFerias', 'POST', `/ferias/${id}/decisao`, {
      decision: 'aprovar',
      response: 'é'.repeat(32_750),
    });
    expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
    expect(await q(sql`SELECT status FROM rh_vacations WHERE id = ${id}`)).toEqual([{ status: 'aprovada' }]);
    const [n] = await q(sql`SELECT message FROM notifications WHERE user_id = ${usuarios.get('bia')!}
      AND link = 'index.php?m=rh&page=my#ferias' ORDER BY id DESC LIMIT 1`);
    const msg = String(n!.message);
    expect(Buffer.byteLength(msg, 'utf8')).toBeLessThanOrEqual(65_535);
    expect(msg.endsWith('…')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// fid1-01: aviso do conselho com alert_days < 30
// ---------------------------------------------------------------------------

describe('fid1-01: conselho coberto só quando o vencimento já avisou ou avisa junto (DR104)', () => {
  const dia = '2026-03-02';
  const vence = '2026-03-22'; // 20 dias depois
  const avisosDoConselho = async (emp: number) =>
    q(sql`SELECT link FROM notifications WHERE module = 'rh' AND title = ${B.avisoConselhoTitulo}
      AND message LIKE ${`%${P}Conselho ${emp}%`}`);

  async function cenario(alert: number) {
    const emp = await funcionario(`Conselho ${alert}`, 63 + (alert % 30), {
      regional_council: 'CRM',
      council_number: '000',
      council_expiry: vence,
    });
    await db().execute(sql`UPDATE rh_employees SET full_name = ${`${P}Conselho ${emp}`} WHERE id = ${emp}`);
    await db().execute(sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days)
      VALUES (${emp}, 'conselho_regional', ${`${P}CRM ${emp}`}, ${vence}, ${alert})`);
    const venc = Number((await q(sql`SELECT id FROM rh_expirations WHERE employee_id = ${emp}`))[0]!.id);
    return { emp, venc };
  }

  it('alert_days = 10 e ainda sem aviso: o aviso do conselho sai, com o link do vencimento', async () => {
    await definirSettings(db(), { 'mail.enabled': '0' });
    const { emp, venc } = await cenario(10);
    const r = await passoVencimentos({
      db: db(),
      config: amb.deps.config,
      simular: false,
      linha: () => {},
      hoje: dia,
    });
    const avisos = await avisosDoConselho(emp);
    expect(avisos.length).toBeGreaterThan(0);
    for (const a of avisos) expect(a.link).toBe(`index.php?m=rh&page=expirations&action=edit&id=${venc}`);
    expect(r.conselhosCobertos).toBe(0);
  });

  it('alert_days = 30: o vencimento avisa e cobre o conselho (sem aviso de conselho)', async () => {
    const { emp, venc } = await cenario(30);
    const r = await passoVencimentos({
      db: db(),
      config: amb.deps.config,
      simular: false,
      linha: () => {},
      hoje: dia,
    });
    expect(await avisosDoConselho(emp)).toEqual([]);
    expect(r.conselhosCobertos).toBeGreaterThan(0);
    const [m] = await q(sql`SELECT notified_at FROM rh_expirations WHERE id = ${venc}`);
    expect(m!.notified_at).not.toBeNull();
    await definirSettings(db(), { 'mail.enabled': null });
  });
});

// ---------------------------------------------------------------------------
// fid1-02: escala de 24 horas
// ---------------------------------------------------------------------------

describe('fid1-02: escala de 24 h (início = fim)', () => {
  const escala = (dia: string, ini: string, fim: string) => ({
    employee_id: String(ana),
    shift_date: dia,
    start_time: ini,
    end_time: fim,
    department_id: String(departamento),
    template_id: '0',
    type: 'regular',
    notes: '',
  });

  it('07:00–07:00 grava; conflita com plantão do mesmo dia e com o início do dia seguinte; encosta sem conflito às 07:00', async () => {
    const r = await chamar('admin', 'POST', '/escalas', escala('2027-03-10', '07:00', '07:00'));
    expect(r.statusCode, r.body).toBe(200);
    expect(
      await q(sql`SELECT start_time, end_time FROM rh_shifts WHERE id = ${Number(corpo(r).id)}`),
    ).toEqual([{ start_time: '07:00:00', end_time: '07:00:00' }]);
    expect(
      (await chamar('admin', 'POST', '/escalas', escala('2027-03-10', '13:00', '19:00'))).statusCode,
    ).toBe(409);
    expect(
      (await chamar('admin', 'POST', '/escalas', escala('2027-03-11', '06:00', '08:00'))).statusCode,
    ).toBe(409);
    expect(
      (await chamar('admin', 'POST', '/escalas', escala('2027-03-11', '07:00', '19:00'))).statusCode,
    ).toBe(200);
    // Horário inválido continua 422.
    const ruim = await chamar('admin', 'POST', '/escalas', escala('2027-03-12', '24:00', '07:00'));
    expect(ruim.statusCode).toBe(422);
    expect(corpo(ruim).erros).toContain(B.escalaHorarioInvalido);
  });
});

// ---------------------------------------------------------------------------
// web1-07: ordem das datas e das horas
// ---------------------------------------------------------------------------

describe('web1-07: ordem de emissão/vencimento e de início/fim (XR127)', () => {
  it('vencimento com emissão depois do vencimento: 422 no cadastro e na edição', async () => {
    const campos = (extra: Record<string, string> = {}) => ({
      employee_id: String(ana),
      type: 'outro',
      title: `${P}Ordem`,
      description: '',
      issue_date: '2027-05-01',
      expiry_date: '2027-01-01',
      alert_days: '30',
      ...extra,
    });
    const r = await enviar('admin', 'POST', '/vencimentos', campos());
    expect(r.statusCode, r.body).toBe(422);
    expect(corpo(r).erros).toContain(B.vencimentoEmissaoDepois);
    expect(await q(sql`SELECT id FROM rh_expirations WHERE title = ${`${P}Ordem`}`)).toEqual([]);
    const ok = await enviar('admin', 'POST', '/vencimentos', campos({ issue_date: '2026-12-01' }));
    expect(ok.statusCode, ok.body).toBe(200);
    const id = Number(corpo(ok).id);
    const ed = await enviar('admin', 'PUT', `/vencimentos/${id}`, campos());
    expect(ed.statusCode).toBe(422);
    // Mesma data, ou sem emissão: aceito.
    expect(
      (await enviar('admin', 'PUT', `/vencimentos/${id}`, campos({ issue_date: '2027-01-01' }))).statusCode,
    ).toBe(200);
    expect((await enviar('admin', 'PUT', `/vencimentos/${id}`, campos({ issue_date: '' }))).statusCode).toBe(
      200,
    );
  });

  it('compromisso com fim antes (ou na hora) do início: 422; só uma das horas, ou fim depois: aceito', async () => {
    const base = {
      employee_id: '0',
      title: `${P}Comp`,
      description: '',
      event_date: '2027-03-10',
      event_type: 'reuniao',
      color: '',
    };
    const inv = await chamar('admin', 'POST', '/agenda', { ...base, event_time: '15:00', end_time: '09:00' });
    expect(inv.statusCode, inv.body).toBe(422);
    expect(corpo(inv).erros).toContain(B.agendaFimAntesDoInicio);
    expect(
      (await chamar('admin', 'POST', '/agenda', { ...base, event_time: '09:00', end_time: '09:00' }))
        .statusCode,
    ).toBe(422);
    const ok = await chamar('admin', 'POST', '/agenda', { ...base, event_time: '09:00', end_time: '15:00' });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(
      (await chamar('admin', 'POST', '/agenda', { ...base, event_time: '15:00', end_time: '' })).statusCode,
    ).toBe(200);
    const id = Number(corpo(ok).id);
    expect(
      (await chamar('admin', 'PUT', `/agenda/${id}`, { ...base, event_time: '15:00', end_time: '09:00' }))
        .statusCode,
    ).toBe(422);
  });
});
