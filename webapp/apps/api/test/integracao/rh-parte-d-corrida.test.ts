/**
 * Corrida da parte (d) do RH (docs/porte-rh-parte-d.md §7.3, DR304, XR302,
 * XR304): pedidos simultâneos de verdade (o pool tem 10 conexões; cada pedido
 * abre a sua transação) e, no fim de cada caso, as invariantes:
 *
 *  - saldo: para cada funcionário, total de pontos − reservado (pendentes) ≥ 0;
 *  - estoque: para cada brinde com estoque, stock ≥ 0 e stock − pendentes ≥ 0;
 *  - nenhum resgate a mais: o número de 200 é exatamente o que cabe;
 *  - uma resposta só por resgate e por solicitação (os demais 409).
 *
 * Dados fictícios: prefixo rh6dc_, CPF no padrão 000.000.0XX-XX, e-mails
 * @example.com.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { cpfFicticioRh } from '../apoio/rh-banco';

const P = 'rh6dc_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const D = RH.MENSAGENS_RH_D;
const N = 10;

let amb: AmbienteTeste;
const db = () => amb.deps.banco.db;
let rh: Sessao;
const funcs: { emp: number; sessao: Sessao }[] = [];
let depto = 0;

type Linha = Record<string, unknown>;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}
const um = async (consulta: ReturnType<typeof sql>) => Number((await q(consulta))[0]?.n ?? 0);

async function limpar(): Promise<void> {
  const emps = (await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`)).map((l) =>
    Number(l.id),
  );
  await db().execute(
    sql`DELETE FROM rh_reward_redemptions WHERE reward_id IN (SELECT id FROM rh_rewards WHERE name LIKE ${`${P}%`})`,
  );
  if (emps.length) {
    const lista = sql.join(
      emps.map((e) => sql`${e}`),
      sql`, `,
    );
    for (const t of ['rh_reward_redemptions', 'rh_requests', 'rh_employee_scores', 'rh_user_profile']) {
      await db().execute(sql`DELETE FROM ${sql.raw(t)} WHERE employee_id IN (${lista})`);
    }
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await db().execute(sql`DELETE FROM rh_rewards WHERE name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM notifications WHERE title LIKE ${`%${P}%`} OR message LIKE ${`%${P}%`}`);
}

async function brinde(nome: string, custo: number, estoque: number | null): Promise<number> {
  await db().execute(
    sql`INSERT INTO rh_rewards (name, points_cost, stock, active) VALUES (${`${P}${nome}`}, ${custo}, ${estoque}, 1)`,
  );
  return Number((await q(sql`SELECT id FROM rh_rewards WHERE name = ${`${P}${nome}`}`))[0]!.id);
}

async function pontos(emp: number, n: number): Promise<void> {
  await db().execute(sql`DELETE FROM rh_employee_scores WHERE employee_id = ${emp}`);
  await db().execute(sql`DELETE FROM rh_reward_redemptions WHERE employee_id = ${emp}`);
  if (n) {
    await db().execute(
      sql`INSERT INTO rh_employee_scores (employee_id, points, reason) VALUES (${emp}, ${n}, 'Crédito fictício')`,
    );
  }
}

/** As invariantes do saldo e do estoque, para todos os funcionários e brindes desta corrida. */
async function invariantes(): Promise<void> {
  const saldos = await q(sql`
    SELECT e.id,
           COALESCE((SELECT SUM(points) FROM rh_employee_scores s WHERE s.employee_id = e.id), 0) AS total,
           COALESCE((SELECT SUM(points_spent) FROM rh_reward_redemptions d
                      WHERE d.employee_id = e.id AND d.status = 'pendente'), 0) AS reservado
      FROM rh_employees e WHERE e.full_name LIKE ${`${P}%`}`);
  for (const s of saldos)
    expect(Number(s.total) - Number(s.reservado), `saldo de ${Number(s.id)}`).toBeGreaterThanOrEqual(0);
  const estoques = await q(sql`
    SELECT r.id, r.stock,
           (SELECT COUNT(*) FROM rh_reward_redemptions d WHERE d.reward_id = r.id AND d.status = 'pendente') AS pend
      FROM rh_rewards r WHERE r.name LIKE ${`${P}%`} AND r.stock IS NOT NULL`);
  for (const e of estoques) {
    expect(Number(e.stock), `estoque de ${Number(e.id)}`).toBeGreaterThanOrEqual(0);
    expect(Number(e.stock) - Number(e.pend), `estoque livre de ${Number(e.id)}`).toBeGreaterThanOrEqual(0);
  }
  // Toda aprovação tem o seu ponto negativo, e só ela.
  const semPonto = await um(sql`
    SELECT COUNT(*) AS n FROM rh_reward_redemptions d
      JOIN rh_rewards r ON r.id = d.reward_id AND r.name LIKE ${`${P}%`}
     WHERE (d.status IN ('aprovada','entregue') AND (d.score_id IS NULL OR NOT EXISTS
              (SELECT 1 FROM rh_employee_scores s WHERE s.id = d.score_id AND s.points = -d.points_spent)))
        OR (d.status NOT IN ('aprovada','entregue') AND d.score_id IS NOT NULL)`);
  expect(semPonto).toBe(0);
}

const post = (s: Sessao, url: string, corpo: unknown) =>
  amb.app.inject({
    method: 'POST',
    url: `${RHAPI}${url}`,
    ...comSessao(s, { 'content-type': 'application/json' }),
    payload: JSON.stringify(corpo),
  });

const contar = (rs: { statusCode: number }[]) => {
  const c: Record<number, number> = {};
  for (const r of rs) c[r.statusCode] = (c[r.statusCode] ?? 0) + 1;
  return c;
};

beforeAll(async () => {
  amb = await montarAmbiente();
  await limpar();
  await limparFixtures(db(), P);
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
  depto = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
  const hash = await gerarHashSenha(SENHA);
  const idRh = await criarUsuario(db(), {
    username: `${P}rh`,
    hash,
    nome: 'Pessoa rh',
    email: `${P}rh@example.com`,
  });
  await conceder(db(), 'user', idRh, 'rh', [
    'rewards.view',
    'rewards.respond',
    'requests.view',
    'requests.respond',
  ]);
  await limparTentativas(amb.deps);
  rh = (await entrar(amb.app, `${P}rh`, SENHA)).sessao!;
  for (let i = 0; i < N; i++) {
    await db()
      .execute(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, admission_date, status, department_id)
      VALUES (${`${P}Pessoa ${i}`}, ${cpfFicticioRh(70 + i)}, '1990-01-01', '2020-01-01', 'ativo', ${depto})`);
    const emp = Number(
      (await q(sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticioRh(70 + i)}`))[0]!.id,
    );
    const login = `${P}f${i}`;
    const uid = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${i}`,
      email: `${login}@example.com`,
    });
    await conceder(db(), 'user', uid, 'rh', ['my.view', 'rewards.view', 'requests.view', 'requests.create']);
    await db().execute(
      sql`INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (${uid}, ${emp}, ${depto})`,
    );
    await limparTentativas(amb.deps);
    funcs.push({ emp, sessao: (await entrar(amb.app, login, SENHA)).sessao! });
  }
}, 240_000);

afterAll(async () => {
  await limpar();
  await db().execute(
    sql`DELETE FROM audit_log WHERE module = 'rh' AND user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await limparFixtures(db(), P);
  await amb?.encerrar();
});

describe('corrida dos resgates', () => {
  it(`${N} resgates simultâneos do mesmo funcionário: só os que o saldo paga (3 de 10)`, async () => {
    const f = funcs[0]!;
    await pontos(f.emp, 30);
    const id = await brinde('Ilimitado', 10, null);
    const rs = await Promise.all(
      Array.from({ length: N }, () => post(f.sessao, `/brindes/${id}/resgate`, {})),
    );
    expect(contar(rs)).toEqual({ 200: 3, 409: N - 3 });
    for (const r of rs.filter((x) => x.statusCode === 409)) {
      expect(JSON.parse(r.body).mensagem).toBe(RH.saldoInsuficiente(0, 10));
    }
    expect(await um(sql`SELECT COUNT(*) AS n FROM rh_reward_redemptions WHERE employee_id = ${f.emp}`)).toBe(
      3,
    );
    await invariantes();
  });

  it(`${N} funcionários disputam um brinde com estoque 3: só 3 resgates`, async () => {
    const id = await brinde('Estoque3', 5, 3);
    for (const f of funcs) await pontos(f.emp, 50);
    const rs = await Promise.all(funcs.map((f) => post(f.sessao, `/brindes/${id}/resgate`, {})));
    expect(contar(rs)).toEqual({ 200: 3, 409: N - 3 });
    for (const r of rs.filter((x) => x.statusCode === 409)) {
      expect(JSON.parse(r.body).mensagem).toBe(D.esgotadoReservado);
    }
    expect(await um(sql`SELECT COUNT(*) AS n FROM rh_reward_redemptions WHERE reward_id = ${id}`)).toBe(3);
    await invariantes();
  });

  it('aprovar os 3 pendentes e outros 7 pedidos ao mesmo tempo: o estoque nunca fica negativo', async () => {
    const [b] = await q(sql`SELECT id FROM rh_rewards WHERE name = ${`${P}Estoque3`}`);
    const id = Number(b!.id);
    const pend = (
      await q(sql`SELECT id, employee_id FROM rh_reward_redemptions WHERE reward_id = ${id}`)
    ).map((l) => [Number(l.id), Number(l.employee_id)] as const);
    const quemTem = new Set(pend.map(([, e]) => e));
    const outros = funcs.filter((f) => !quemTem.has(f.emp));
    const rs = await Promise.all([
      ...pend.map(([r]) => post(rh, `/brindes/resgates/${r}/resposta`, { acao: 'aprovar' })),
      ...outros.map((f) => post(f.sessao, `/brindes/${id}/resgate`, {})),
    ]);
    const aprovacoes = rs.slice(0, pend.length);
    const pedidos = rs.slice(pend.length);
    expect(aprovacoes.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    // Cada pedido ou viu os pendentes (esgotado reservado) ou o estoque já baixado (esgotado).
    expect(pedidos.every((r) => r.statusCode === 409)).toBe(true);
    for (const r of pedidos) expect([D.esgotado, D.esgotadoReservado]).toContain(JSON.parse(r.body).mensagem);
    expect(await q(sql`SELECT stock FROM rh_rewards WHERE id = ${id}`)).toEqual([{ stock: 0 }]);
    await invariantes();
  });

  it('a mesma aprovação duas vezes ao mesmo tempo: um 200, um 409, um ponto negativo só', async () => {
    const f = funcs[1]!;
    await pontos(f.emp, 20);
    const id = await brinde('Duplo', 10, 5);
    const r0 = await post(f.sessao, `/brindes/${id}/resgate`, {});
    expect(r0.statusCode, r0.body).toBe(200);
    const red = Number(JSON.parse(r0.body).id);
    const rs = await Promise.all(
      Array.from({ length: 4 }, () => post(rh, `/brindes/resgates/${red}/resposta`, { acao: 'aprovar' })),
    );
    expect(contar(rs)).toEqual({ 200: 1, 409: 3 });
    for (const r of rs.filter((x) => x.statusCode === 409))
      expect(JSON.parse(r.body).mensagem).toBe(D.acaoInvalida);
    expect(
      await um(sql`SELECT COUNT(*) AS n FROM rh_employee_scores WHERE employee_id = ${f.emp} AND points < 0`),
    ).toBe(1);
    expect(await q(sql`SELECT stock FROM rh_rewards WHERE id = ${id}`)).toEqual([{ stock: 4 }]);
    await invariantes();
  });

  it('dois pendentes e estoque 1 aprovados ao mesmo tempo: um aprova, o outro 409 sem estoque', async () => {
    const [a, b] = [funcs[2]!, funcs[3]!];
    await pontos(a.emp, 10);
    await pontos(b.emp, 10);
    const id = await brinde('Ultimo', 10, 2);
    const ra = await post(a.sessao, `/brindes/${id}/resgate`, {});
    const rb = await post(b.sessao, `/brindes/${id}/resgate`, {});
    expect([ra.statusCode, rb.statusCode]).toEqual([200, 200]);
    // O estoque cai para 1 por fora (ajuste do RH), com os dois pendentes ainda abertos.
    await db().execute(sql`UPDATE rh_rewards SET stock = 1 WHERE id = ${id}`);
    const rs = await Promise.all(
      [ra, rb].map((r) =>
        post(rh, `/brindes/resgates/${JSON.parse(r.body).id}/resposta`, { acao: 'aprovar' }),
      ),
    );
    expect(contar(rs)).toEqual({ 200: 1, 409: 1 });
    expect(JSON.parse(rs.find((r) => r.statusCode === 409)!.body).mensagem).toBe(D.semEstoqueParaAprovar);
    expect(await q(sql`SELECT stock FROM rh_rewards WHERE id = ${id}`)).toEqual([{ stock: 0 }]);
    // O que sobrou pendente (o estoque baixado à mão o deixou sem vaga) é rejeitado; o saldo volta.
    const resta = rs.findIndex((r) => r.statusCode === 409);
    const rej = await post(rh, `/brindes/resgates/${JSON.parse([ra, rb][resta]!.body).id}/resposta`, {
      acao: 'rejeitar',
    });
    expect(rej.statusCode).toBe(200);
    expect(await q(sql`SELECT stock FROM rh_rewards WHERE id = ${id}`)).toEqual([{ stock: 0 }]);
    await invariantes();
  });

  it('aprovar, cancelar e rejeitar o mesmo resgate ao mesmo tempo: o estado final bate com os pontos e o estoque', async () => {
    const f = funcs[4]!;
    await pontos(f.emp, 10);
    const id = await brinde('Misto', 10, 3);
    const r0 = await post(f.sessao, `/brindes/${id}/resgate`, {});
    const red = Number(JSON.parse(r0.body).id);
    const rs = await Promise.all(
      (['aprovar', 'rejeitar', 'aprovar', 'cancelar', 'entregar'] as const).map((acao) =>
        post(rh, `/brindes/resgates/${red}/resposta`, { acao }),
      ),
    );
    expect(rs.every((r) => r.statusCode === 200 || r.statusCode === 409)).toBe(true);
    const [g] = await q(sql`SELECT status FROM rh_reward_redemptions WHERE id = ${red}`);
    const [b] = await q(sql`SELECT stock FROM rh_rewards WHERE id = ${id}`);
    const negativos = await um(
      sql`SELECT COUNT(*) AS n FROM rh_employee_scores WHERE employee_id = ${f.emp} AND points < 0`,
    );
    if (g!.status === 'aprovada' || g!.status === 'entregue') {
      expect(b!.stock).toBe(2);
      expect(negativos).toBe(1);
    } else {
      expect(b!.stock).toBe(3);
      expect(negativos).toBe(0);
    }
    await invariantes();
  });
});

describe('corrida das solicitações', () => {
  it('duas respostas à mesma solicitação ao mesmo tempo: uma grava, a outra 409', async () => {
    const f = funcs[5]!;
    const r0 = await post(f.sessao, '/solicitacoes', { tipo: 'outro', assunto: `${P}corrida` });
    expect(r0.statusCode, r0.body).toBe(200);
    const id = Number(JSON.parse(r0.body).id);
    const rs = await Promise.all([
      post(rh, `/solicitacoes/${id}/resposta`, { status: 'aprovada', resposta: 'A' }),
      post(rh, `/solicitacoes/${id}/resposta`, { status: 'rejeitada', resposta: 'B' }),
      post(rh, `/solicitacoes/${id}/resposta`, { status: 'aprovada', resposta: 'C' }),
    ]);
    expect(contar(rs)).toEqual({ 200: 1, 409: 2 });
    for (const r of rs.filter((x) => x.statusCode === 409)) {
      expect(JSON.parse(r.body).mensagem).toBe(RH.MENSAGENS_APP_RH_D.jaRespondida);
    }
    // Um aviso só ao solicitante.
    const avisos = await um(
      sql`SELECT COUNT(*) AS n FROM notifications WHERE title LIKE ${`Solicitação %: ${P}corrida`}`,
    );
    expect(avisos).toBe(1);
  });
});
