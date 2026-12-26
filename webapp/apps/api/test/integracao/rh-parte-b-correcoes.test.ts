/**
 * Correção das correções da parte (b) do RH (docs/porte-rh.md §34): os testes
 * que pegam a volta dos defeitos que a revisão 1 corrigiu pela metade.
 *
 *  - seg1-03 (XR123, XR132): a solicitação de vacina não duplica nem quando
 *    `abrirSolicitacao` roda dentro de uma transação que já leu (a rotina das
 *    vacinas) e outra conexão grava o pedido enquanto ela espera a trava do
 *    funcionário. A correção da revisão 1 travava o funcionário mas
 *    reconferia com uma leitura comum, que numa transação REPEATABLE READ já
 *    aberta lê a foto antiga e não vê o pedido recém-gravado;
 *  - web1-07 (XR127 revista, XR133, PDR131): o compromisso que passa da
 *    meia-noite (23:00 às 00:30) grava quando a pessoa confirma "Termina no
 *    dia seguinte", e o registro antigo com o fim antes do início (como o PHP
 *    grava) continua editável quando as horas não mudam; o mesmo vale para o
 *    vencimento antigo com a emissão depois do vencimento.
 *
 * Dados fictícios: prefixo rh6bC_, CPF no padrão 000.000.0XX-XX, e-mails @example.com.
 */
import { sql } from 'drizzle-orm';
import type { PoolConnection } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { passoVacinas } from '../../src/modulos/rh/rotinaParteB';
import { abrirSolicitacao, solicitacaoEmAberto } from '../../src/modulos/rh/vacinas/servico';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { espiarBanco } from '../apoio/espiaoDoBanco';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { definirSettings } from '../apoio/nucleo';
import { cpfFicticioRh } from '../apoio/rh-banco';

const P = 'rh6bC_';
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
const NOME_VACINA = `${P}Vacina`;

async function funcionario(nome: string, n: number) {
  const campos: Record<string, string | number | null> = {
    full_name: `${P}${nome}`,
    cpf: cpfFicticioRh(n),
    birth_date: '1990-02-01',
    gender: 'O',
    email: `${P}${nome.toLowerCase().replace(/\s+/g, '')}@example.com`,
    admission_date: '2020-01-01',
    status: 'ativo',
    department_id: departamento,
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
    for (const t of [
      'rh_vaccine_requests',
      'rh_employee_vaccines',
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
  editaVacinas: { rh: ['vaccines.view', 'vaccines.edit'] },
  agenda: { rh: ['schedules.view', 'schedules.create', 'schedules.edit'] },
  vencimentos: { rh: ['expirations.view', 'expirations.create', 'expirations.edit'] },
  // A funcionária vinculada (Bia): recebe os avisos e e-mails das solicitações.
  bia: { rh: [] },
};

beforeAll(async () => {
  amb = await montarAmbiente();
  await limpar();
  await limparFixtures(db(), P);
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
  departamento = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
  ana = await funcionario('Ana Correcao', 71);
  bia = await funcionario('Bia Correcao', 72);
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
  // applies_to_all = 0: só conta para quem tem registro (a rotina não mexe nos outros funcionários do banco).
  await db()
    .execute(sql`INSERT INTO rh_vaccines (\`key\`, name, category, doses_total, booster_months, applies_to_all, active, sort_order)
    VALUES (${`${P}vac`}, ${NOME_VACINA}, 'recomendada', 1, 12, 0, 1, 99)`);
  vacina = Number((await q(sql`SELECT id FROM rh_vaccines WHERE name = ${NOME_VACINA}`))[0]!.id);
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
  JSON.parse(r.body) as Record<string, unknown> & { id?: number; erros?: string[] };

// ---------------------------------------------------------------------------
// seg1-03: corrida da solicitação de vacina dentro de uma transação de fora
// ---------------------------------------------------------------------------

describe('seg1-03: solicitação de vacina sem duplicar, também dentro da rotina (XR123, XR132)', () => {
  const ABERTAS = ['aberta', 'enviada'];
  const contar = async () => {
    const [s] = await q(
      sql`SELECT COUNT(*) AS n FROM rh_vaccine_requests
           WHERE employee_id = ${bia} AND vaccine_id = ${vacina} AND status IN (${sql.join(
             ABERTAS.map((a) => sql`${a}`),
             sql`, `,
           )})`,
    );
    // Só os avisos de pedido de comprovante (a rotina também manda o "vencida"
    // à funcionária, com o mesmo link: esse não conta aqui).
    const titulos = (['renovacao', 'pendente'] as const).map((k) =>
      B.avisoPedidoVacinaTitulo(k, NOME_VACINA),
    );
    const [a] = await q(
      sql`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ${usuarios.get('bia')!} AND title IN (${sql.join(
        titulos.map((t) => sql`${t}`),
        sql`, `,
      )})`,
    );
    const [e] =
      await q(sql`SELECT COUNT(*) AS n FROM mail_queue WHERE ref_type = 'vaccine_request' AND ref_id IN (
      SELECT id FROM rh_vaccine_requests WHERE employee_id = ${bia} AND vaccine_id = ${vacina})`);
    return { abertas: Number(s!.n), avisos: Number(a!.n), emails: Number(e!.n) };
  };
  const zerar = async () => {
    await db().execute(sql`DELETE FROM mail_queue WHERE ref_type = 'vaccine_request' AND ref_id IN (
      SELECT id FROM rh_vaccine_requests WHERE employee_id = ${bia})`);
    await db().execute(sql`DELETE FROM rh_vaccine_requests WHERE employee_id = ${bia}`);
    await db().execute(sql`DELETE FROM rh_employee_vaccines WHERE employee_id = ${bia}`);
    await db().execute(sql`DELETE FROM notifications WHERE user_id = ${usuarios.get('bia')!}`);
  };
  /** Dose vencida há meses e ainda sem aviso: a rotina avisa e abre a renovação. */
  const doseVencida = async (): Promise<number> => {
    await db()
      .execute(sql`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified, submitted_by_employee)
      VALUES (${bia}, ${vacina}, 'dose', 1, CURDATE() - INTERVAL 500 DAY, 1, 0)`);
    const [l] = await q(sql`SELECT MAX(id) AS id FROM rh_employee_vaccines WHERE employee_id = ${bia}`);
    return Number(l!.id);
  };
  /**
   * Espera até `n` conexões deste banco estarem paradas no `SELECT … FOR
   * UPDATE` da linha da Bia. Pela lista de processos, e não pelo INNODB_TRX:
   * a leitura por chave primária espera a trava ainda na fase de otimização
   * ("Statistics") e a transação só de leitura não aparece como LOCK WAIT.
   */
  const esperarPresas = async (n: number) => {
    for (let i = 0; i < 400; i++) {
      const [l] = (await amb.deps.banco.pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.PROCESSLIST
          WHERE DB = DATABASE() AND COMMAND = 'Query' AND ID <> CONNECTION_ID() AND INFO LIKE ?`,
        [`%FROM rh_employees WHERE id = ${bia} FOR UPDATE%`],
      )) as unknown as [{ n: number }[]];
      if (Number(l[0]?.n) >= n) return;
      await new Promise((ok) => setTimeout(ok, 25));
    }
    throw new Error(`esperava ${n} conexão(ões) presa(s) na trava do funcionário`);
  };
  const travarFuncionario = async (): Promise<PoolConnection> => {
    const c = await amb.deps.banco.pool.getConnection();
    await c.query('BEGIN');
    await c.query('SELECT id FROM rh_employees WHERE id = ? FOR UPDATE', [bia]);
    return c;
  };
  const ctxRotina = (saida: string[]) => ({
    db: db(),
    config: amb.deps.config,
    simular: false,
    linha: (l: string) => saida.push(l),
  });

  it('dentro de uma transação que já leu (savepoint): vê o pedido gravado por outra conexão durante a espera', async () => {
    await definirSettings(db(), { 'mail.enabled': '1' });
    await zerar();
    const trava = await travarFuncionario();
    try {
      const corrida = db().transaction(async (tx) => {
        const t = tx as unknown as Db;
        // Leitura comum antes: abre a foto da transação (REPEATABLE READ), como a rotina faz.
        expect(await solicitacaoEmAberto(t, bia, vacina)).toBeNull();
        return abrirSolicitacao(t, {
          funcionarioId: bia,
          vacinaId: vacina,
          tipo: 'renovacao',
          por: null,
          mensagem: null,
          prazo: null,
        });
      });
      await esperarPresas(1);
      const [ins] = (await trava.query(
        "INSERT INTO rh_vaccine_requests (employee_id, vaccine_id, kind, status) VALUES (?, ?, 'pendente', 'aberta')",
        [bia, vacina],
      )) as unknown as [{ insertId: number }];
      await trava.query('COMMIT');
      const r = await corrida;
      expect(r).toEqual({ id: Number(ins.insertId), nova: false, email: false });
    } finally {
      trava.release();
    }
    expect(await contar()).toEqual({ abertas: 1, avisos: 0, emails: 0 });
  });

  it('rotina × outra conexão que grava o pedido enquanto a rotina espera: um pedido, nenhum e-mail da rotina', async () => {
    await zerar();
    const dose = await doseVencida();
    const saida: string[] = [];
    const trava = await travarFuncionario();
    let r: Awaited<ReturnType<typeof passoVacinas>>;
    try {
      const rodada = passoVacinas(ctxRotina(saida));
      await esperarPresas(1);
      await trava.query(
        "INSERT INTO rh_vaccine_requests (employee_id, vaccine_id, kind, status) VALUES (?, ?, 'pendente', 'aberta')",
        [bia, vacina],
      );
      await trava.query('COMMIT');
      r = await rodada;
    } finally {
      trava.release();
    }
    // A rotina passa pelo banco inteiro (os contadores dela somam outros
    // funcionários que estejam no banco de testes): o que vale aqui é a dose
    // da Bia marcada e as contagens da Bia.
    expect(r.comErro).toBe(0);
    expect(r.idsMarcados).toContain(dose);
    expect(await contar()).toEqual({ abertas: 1, avisos: 0, emails: 0 });
  });

  it('rotina × "Pedir comprovante" (POST) na fila da mesma trava: uma solicitação, um aviso, um e-mail', async () => {
    await zerar();
    const dose = await doseVencida();
    const saida: string[] = [];
    const trava = await travarFuncionario();
    try {
      // O pedido manual entra primeiro na fila da trava do funcionário…
      const pedido = chamar('editaVacinas', 'POST', '/vacinas/solicitacoes', {
        employee_id: String(bia),
        vaccine_id: String(vacina),
        kind: 'pendente',
        message: '',
        due_date: '',
      });
      await esperarPresas(1);
      // …e a rotina, que já leu "nenhuma solicitação aberta", entra atrás dele.
      const rodada = passoVacinas(ctxRotina(saida));
      await esperarPresas(2);
      await trava.query('COMMIT');
      const [resp, r] = await Promise.all([pedido, rodada]);
      expect(resp.statusCode, resp.body).toBe(200);
      expect(r.comErro).toBe(0);
      expect(r.idsMarcados).toContain(dose);
    } finally {
      trava.release();
    }
    expect(await contar()).toEqual({ abertas: 1, avisos: 1, emails: 1 });
    await zerar();
  });

  it('o pedido sozinho e a transação da rotina rodam em READ COMMITTED; a reconferência trava', async () => {
    await zerar();
    await doseVencida();
    const sozinho = await espiarBanco(amb.deps.banco, () =>
      abrirSolicitacao(db(), {
        funcionarioId: bia,
        vacinaId: vacina,
        tipo: 'pendente',
        por: null,
        mensagem: null,
        prazo: null,
      }),
    );
    expect(sozinho.resultado.nova).toBe(true);
    const c = sozinho.consultas.map((x) => x.replace(/\s+/g, ' ').trim().toLowerCase());
    const iso = c.indexOf('set transaction isolation level read committed');
    expect(iso, c.join('\n')).toBeGreaterThanOrEqual(0);
    expect(c[iso + 1]).toBe('begin');
    const reconferencia = c.findIndex(
      (x) => x.includes('from rh_vaccine_requests') && x.endsWith('for update'),
    );
    expect(reconferencia, c.join('\n')).toBeGreaterThan(iso);
    await db().execute(sql`DELETE FROM mail_queue WHERE ref_type = 'vaccine_request' AND ref_id IN (
      SELECT id FROM rh_vaccine_requests WHERE employee_id = ${bia})`);
    await db().execute(sql`DELETE FROM rh_vaccine_requests WHERE employee_id = ${bia}`);
    const rotina = await espiarBanco(amb.deps.banco, () => passoVacinas(ctxRotina([])));
    expect(rotina.resultado.renovacoesAbertas).toBeGreaterThanOrEqual(1);
    const cr = rotina.consultas.map((x) => x.replace(/\s+/g, ' ').trim().toLowerCase());
    const marca = cr.findIndex((x) => x.startsWith('update rh_employee_vaccines set expired_notified_at'));
    expect(marca, cr.join('\n')).toBeGreaterThan(1);
    expect(cr[marca - 1]).toBe('begin');
    expect(cr[marca - 2]).toBe('set transaction isolation level read committed');
    await zerar();
  });
});

// ---------------------------------------------------------------------------
// web1-07: compromisso que passa da meia-noite e registros antigos editáveis
// ---------------------------------------------------------------------------

describe('web1-07: ordem das horas e das datas sem travar o que é legítimo (XR127, XR133, PDR131)', () => {
  const base = {
    employee_id: '0',
    title: `${P}Plantao noturno`,
    description: '',
    event_date: '2031-04-21',
    event_type: 'reuniao',
    color: '',
  };

  it('23:00 às 00:30: sem a confirmação, 422 com a orientação; com "Termina no dia seguinte", grava', async () => {
    const sem = await chamar('agenda', 'POST', '/agenda', {
      ...base,
      event_time: '23:00',
      end_time: '00:30',
    });
    expect(sem.statusCode, sem.body).toBe(422);
    expect(corpo(sem).erros).toContain(B.agendaFimAntesDoInicio);
    const com = await chamar('agenda', 'POST', '/agenda', {
      ...base,
      event_time: '23:00',
      end_time: '00:30',
      dia_seguinte: '1',
    });
    expect(com.statusCode, com.body).toBe(200);
    const id = Number(corpo(com).id);
    expect(await q(sql`SELECT event_time, end_time FROM rh_schedules WHERE id = ${id}`)).toEqual([
      { event_time: '23:00:00', end_time: '00:30:00' },
    ]);
    // O feed mostra o fim do dia seguinte (o dia do evento continua o do início).
    const feed = await chamar('agenda', 'GET', '/agenda/eventos?inicio=2031-04-01&fim=2031-04-30');
    const ev = (JSON.parse(feed.body) as RH.EventosAgendaResposta).eventos.find((e) => e.id === id);
    expect(ev).toMatchObject({ data: '2031-04-21', inicio: '23:00', fim: '00:30' });
    expect(RH.terminaNoDiaSeguinte(ev!.inicio, ev!.fim)).toBe(true);
    // Fim depois do início continua sem confirmação; a ordem invertida de dia (15:00 às 09:00) também pede a confirmação.
    expect(
      (await chamar('agenda', 'POST', '/agenda', { ...base, event_time: '09:00', end_time: '15:00' }))
        .statusCode,
    ).toBe(200);
    expect(
      (await chamar('agenda', 'POST', '/agenda', { ...base, event_time: '15:00', end_time: '09:00' }))
        .statusCode,
    ).toBe(422);
  });

  it('registro gravado como o PHP grava (fim antes do início): renomear sem mexer nas horas grava; trocar as horas confere de novo', async () => {
    await db()
      .execute(sql`INSERT INTO rh_schedules (employee_id, title, event_date, event_time, end_time, event_type, color)
      VALUES (${ana}, ${`${P}Antigo do PHP`}, '2031-04-22', '15:00:00', '09:00:00', 'compromisso', '#0d6efd')`);
    const [l] = await q(sql`SELECT id FROM rh_schedules WHERE title = ${`${P}Antigo do PHP`}`);
    const id = Number(l!.id);
    const editado = {
      employee_id: String(ana),
      title: `${P}Antigo renomeado`,
      description: '',
      event_date: '2031-04-22',
      event_type: 'compromisso',
      color: '#0d6efd',
    };
    // As horas como vêm do formulário (HH:MM) e como o banco guarda (HH:MM:SS): as duas contam como "sem mudança".
    const r1 = await chamar('agenda', 'PUT', `/agenda/${id}`, {
      ...editado,
      event_time: '15:00',
      end_time: '09:00',
    });
    expect(r1.statusCode, r1.body).toBe(200);
    expect(await q(sql`SELECT title, event_time, end_time FROM rh_schedules WHERE id = ${id}`)).toEqual([
      { title: `${P}Antigo renomeado`, event_time: '15:00:00', end_time: '09:00:00' },
    ]);
    expect(
      (
        await chamar('agenda', 'PUT', `/agenda/${id}`, {
          ...editado,
          employee_id: '0',
          event_time: '15:00:00',
          end_time: '09:00:00',
        })
      ).statusCode,
    ).toBe(200);
    // Trocar uma das horas para outra ordem invertida, sem a confirmação: 422 e nada muda.
    const r3 = await chamar('agenda', 'PUT', `/agenda/${id}`, {
      ...editado,
      event_time: '16:00',
      end_time: '09:00',
    });
    expect(r3.statusCode).toBe(422);
    expect(corpo(r3).erros).toContain(B.agendaFimAntesDoInicio);
    expect(await q(sql`SELECT event_time FROM rh_schedules WHERE id = ${id}`)).toEqual([
      { event_time: '15:00:00' },
    ]);
    // Com a confirmação, grava.
    expect(
      (
        await chamar('agenda', 'PUT', `/agenda/${id}`, {
          ...editado,
          event_time: '16:00',
          end_time: '09:00',
          dia_seguinte: '1',
        })
      ).statusCode,
    ).toBe(200);
  });

  it('vencimento gravado com a emissão depois do vencimento (como o PHP grava): renomear sem mexer nas datas grava', async () => {
    await db()
      .execute(sql`INSERT INTO rh_expirations (employee_id, type, title, issue_date, expiry_date, alert_days)
      VALUES (${ana}, 'outro', ${`${P}Venc antigo`}, '2027-05-01', '2027-01-01', 30)`);
    const [l] = await q(sql`SELECT id FROM rh_expirations WHERE title = ${`${P}Venc antigo`}`);
    const id = Number(l!.id);
    const campos = {
      employee_id: String(ana),
      type: 'outro',
      title: `${P}Venc renomeado`,
      description: '',
      issue_date: '2027-05-01',
      expiry_date: '2027-01-01',
      alert_days: '30',
    };
    const r = await enviar('vencimentos', 'PUT', `/vencimentos/${id}`, campos);
    expect(r.statusCode, r.body).toBe(200);
    expect(await q(sql`SELECT title FROM rh_expirations WHERE id = ${id}`)).toEqual([
      { title: `${P}Venc renomeado` },
    ]);
    // Mexer numa das datas mantendo a ordem invertida: 422.
    const r2 = await enviar('vencimentos', 'PUT', `/vencimentos/${id}`, {
      ...campos,
      issue_date: '2027-06-01',
    });
    expect(r2.statusCode).toBe(422);
    expect(corpo(r2).erros).toContain(B.vencimentoEmissaoDepois);
  });
});
