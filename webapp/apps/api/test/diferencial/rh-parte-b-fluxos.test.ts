/**
 * Fluxos do RH, parte (b), NOS DOIS LADOS (docs/porte-rh.md §25.2): o PHP de
 * verdade (php -S) e o app novo (inject), com a mesma pessoa e as mesmas
 * entradas, no mesmo banco. Depois de cada gesto se comparam, linha a linha,
 * as gravações (menos ids, datas de gravação e o que é por construção
 * diferente de cada lado: o título, o funcionário, a vacina) e a auditoria:
 *
 *  - vencimento: cadastro (rh_expirations e o evento da agenda), renovação
 *    (rh_expiration_history e a auditoria U2 só com nomes de campos) e
 *    exclusão (o evento sai junto);
 *  - agenda: cadastro, edição e exclusão do compromisso;
 *  - férias: cadastro (com o bloco na agenda), aprovação (o bloco refeito) e
 *    exclusão;
 *  - escalas: cadastro, pedido de troca e aprovação;
 *  - vacinação: catálogo (a chave gerada do nome), registro de dose (a
 *    validade calculada), validação, solicitação (aviso e e-mail pela fila),
 *    cancelamento e exclusão — a auditoria do registro sem o `kind` (XR115).
 *
 * Interoperação: o vencimento e as férias gravados de um lado abrem do outro.
 * Dados fictícios (prefixo rh6g_, CPF 000.000.0XX-XX, e-mails @example.com).
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { chaveDaVacina } from '../../src/modulos/rh/vacinas/rotas';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { cpfFicticioRh } from '../apoio/rh-banco';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const P = 'rh6g_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const PHP_RH = 'index.php?m=rh&page=';
const PHP_ADMIN_VAC = 'index.php?m=admin&a=module&slug=rh&tab=vaccines&action=';
const B = RH.MENSAGENS_RH_B;

let amb: AmbienteTeste;
let php: ServidorPhp;
let pessoa: number;
let ts: Sessao;
let cliente: ClientePhp;
let depto = 0;
const emp: number[] = [];
const db = () => amb.deps.banco.db;

type Linha = Record<string, unknown>;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}

/** A linha sem as colunas que se passam (ids, datas de gravação, o que é de cada lado). */
function sem(linha: Linha | undefined, fora: string[]): Linha {
  const r: Linha = {};
  for (const [k, v] of Object.entries(linha ?? {})) {
    if (['id', 'created_at', 'updated_at', ...fora].includes(k)) continue;
    r[k] = v instanceof Date ? v.toISOString() : v;
  }
  return r;
}

const ultimoAudit = async () => Number((await q(sql`SELECT COALESCE(MAX(id), 0) AS m FROM audit_log`))[0]!.m);
type Marca = readonly [nome: string, id: number];
/**
 * A auditoria do gesto, com os ids trocados por nomes POR CHAVE (revisão 1,
 * fid1-06): `alvo` só na coluna entity_id e cada entrada de `chaves` só no
 * campo do JSON de mesmo nome (employee_id, vaccine_id). Antes se trocava
 * qualquer número igual a um id no texto, na ordem do objeto — num banco
 * recém-criado o id do vencimento (ou do registro de vacina) coincidia com o
 * do funcionário e o diferencial falhava sem divergência real.
 */
async function auditoriaDesde(desde: number, alvo: Marca, chaves: Record<string, Marca> = {}) {
  const linhas = await q(
    sql`SELECT action, entity, CAST(entity_id AS CHAR) AS entity_id, CAST(details AS CHAR) AS details FROM audit_log WHERE id > ${desde} AND user_id = ${pessoa} ORDER BY id`,
  );
  const detalhes = (t: string) => {
    let s = t;
    for (const [chave, [nome, id]] of Object.entries(chaves)) {
      s = s.replace(new RegExp(`("${chave}":"?)${id}(?![0-9])`, 'g'), `$1<${nome}>`);
    }
    return s;
  };
  return linhas.map((l) => ({
    acao: l.action,
    entidade: l.entity,
    alvo: l.entity_id === String(alvo[1]) ? `<${alvo[0]}>` : l.entity_id,
    detalhes: detalhes(typeof l.details === 'string' ? l.details : ''),
  }));
}

/**
 * Revisão 1, fid1-06: põe os contadores de rh_employees, rh_expirations e
 * rh_employee_vaccines no MESMO próximo id. Assim o funcionário 0 tem o id do
 * primeiro vencimento e do primeiro registro de vacina (os dois gravados pelo
 * PHP) em TODA execução — o caso de um banco recém-criado, que o normalizador
 * antigo confundia, deixa de depender da ordem dos arquivos da suíte.
 */
async function alinharSequencias(): Promise<void> {
  const tabelas = ['rh_employees', 'rh_expirations', 'rh_employee_vaccines'];
  let proximo = 1;
  for (const t of tabelas) {
    const [l] = await q(sql`SELECT COALESCE(MAX(id), 0) + 1 AS p FROM ${sql.raw(t)}`);
    const [a] = await q(
      sql`SELECT AUTO_INCREMENT AS a FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${t}`,
    );
    proximo = Math.max(proximo, Number(l!.p), Number(a?.a ?? 0));
  }
  for (const t of tabelas) await db().execute(sql.raw(`ALTER TABLE ${t} AUTO_INCREMENT = ${proximo}`));
}

async function limpar(): Promise<void> {
  const ids = (await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`)).map((l) =>
    Number(l.id),
  );
  if (ids.length) {
    const lista = sql.join(
      ids.map((e) => sql`${e}`),
      sql`, `,
    );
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

beforeAll(async () => {
  amb = await montarAmbiente();
  await limpar();
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test');
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
  depto = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
  await alinharSequencias();
  for (let i = 0; i < 5; i++) {
    await db().execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, department_id, status)
      VALUES (${`${P}Pessoa ${i}`}, ${cpfFicticioRh(50 + i)}, '1990-01-01', 'O', '2020-01-01', ${depto}, 'ativo')`);
    emp.push(Number((await q(sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticioRh(50 + i)}`))[0]!.id));
  }
  const hash = await gerarHashSenha(SENHA);
  pessoa = await criarUsuario(db(), {
    username: `${P}adm`,
    hash,
    nome: 'Pessoa do RH',
    email: `${P}adm@example.com`,
    admin: true,
  });
  // A conta do funcionário 0 (recebe o aviso e o e-mail do pedido de vacina).
  const conta = await criarUsuario(db(), {
    username: `${P}func`,
    hash,
    nome: 'Conta fictícia',
    email: `${P}func@example.com`,
  });
  await db().execute(
    sql`INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (${conta}, ${emp[0]!}, ${depto})`,
  );
  await limparTentativas(amb.deps);
  ts = (await entrar(amb.app, `${P}adm`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(`${P}adm`, SENHA);
}, 120_000);

afterAll(async () => {
  await limpar();
  if (pessoa) await db().execute(sql`DELETE FROM audit_log WHERE user_id = ${pessoa}`);
  await limparFixtures(db(), P);
  await php?.parar();
  await amb?.encerrar();
});

const app = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...comSessao(ts, payload === undefined ? {} : { 'content-type': 'application/json' }),
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
  });
const appForm = (method: 'POST' | 'PUT', url: string, campos: Record<string, string>) => {
  const m = multipart(campos);
  return amb.app.inject({ method, url: `${RHAPI}${url}`, ...comSessao(ts, m.headers), payload: m.payload });
};
const idDe = (r: { body: string }) => Number((JSON.parse(r.body) as { id: number }).id);

describe('vencimento', () => {
  it('cadastrar, renovar e excluir: mesmas linhas, mesmo evento na agenda, mesma auditoria; abre do outro lado', async () => {
    const campos = (titulo: string, vence: string) => ({
      employee_id: String(emp[0]),
      type: 'outro',
      title: titulo,
      description: 'Descrição fictícia',
      issue_date: '2026-01-10',
      expiry_date: vence,
      alert_days: '20',
    });
    let desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}expirations&action=store`, campos(`${P}Venc PHP`, '2027-01-10'));
    const [vPhp] = await q(sql`SELECT * FROM rh_expirations WHERE title = ${`${P}Venc PHP`}`);
    const idPhp = Number(vPhp!.id);
    // fid1-06: o id do vencimento do PHP é o do funcionário (alinharSequencias).
    expect(idPhp).toBe(emp[0]);
    const auditPhp = await auditoriaDesde(desde, ['venc', idPhp]);
    desde = await ultimoAudit();
    const rt = await appForm('POST', '/vencimentos', campos(`${P}Venc App`, '2027-01-10'));
    expect(rt.statusCode, rt.body).toBe(200);
    const idApp = idDe(rt);
    const [vApp] = await q(sql`SELECT * FROM rh_expirations WHERE id = ${idApp}`);
    expect(sem(vApp, ['title', 'created_by'])).toEqual(sem(vPhp, ['title', 'created_by']));
    expect(await auditoriaDesde(desde, ['venc', idApp])).toEqual(auditPhp);
    const evento = async (id: number) =>
      (await q(sql`SELECT * FROM rh_schedules WHERE expiration_id = ${id}`))[0];
    expect(sem(await evento(idApp), ['title', 'expiration_id', 'created_by'])).toEqual(
      sem(await evento(idPhp), ['title', 'expiration_id', 'created_by']),
    );
    expect((await evento(idApp))!.title).toBe(`${RH.EVENTO_DO_VENCIMENTO.prefixoTitulo}${P}Venc App`);
    expect((await evento(idPhp))!.title).toBe(`${RH.EVENTO_DO_VENCIMENTO.prefixoTitulo}${P}Venc PHP`);

    // Interoperação: o do PHP abre no app; o do app abre no PHP.
    const noApp = await app('GET', `/vencimentos/${idPhp}`);
    expect(noApp.statusCode).toBe(200);
    expect(noApp.body).toContain(`${P}Venc PHP`);
    const noPhp = await cliente.get(`${PHP_RH}expirations&action=edit&id=${idApp}`);
    expect(noPhp.status).toBe(200);
    expect(noPhp.corpo).toContain(`${P}Venc App`);

    // Renovação: o histórico e a auditoria U2.
    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}expirations&action=update`, {
      id: String(idPhp),
      ...campos(`${P}Venc PHP`, '2028-01-10'),
    });
    const auditPhpE = await auditoriaDesde(desde, ['venc', idPhp], { employee_id: ['emp', emp[0]!] });
    desde = await ultimoAudit();
    const rtE = await appForm('PUT', `/vencimentos/${idApp}`, campos(`${P}Venc App`, '2028-01-10'));
    expect(rtE.statusCode, rtE.body).toBe(200);
    expect(await auditoriaDesde(desde, ['venc', idApp], { employee_id: ['emp', emp[0]!] })).toEqual(
      auditPhpE,
    );
    const hist = async (id: number) =>
      (await q(sql`SELECT * FROM rh_expiration_history WHERE expiration_id = ${id}`)).map((l) =>
        sem(l, ['expiration_id']),
      );
    expect(await hist(idApp)).toEqual(await hist(idPhp));
    expect(await hist(idApp)).toHaveLength(1);
    expect(
      sem((await q(sql`SELECT * FROM rh_expirations WHERE id = ${idApp}`))[0], ['title', 'created_by']),
    ).toEqual(
      sem((await q(sql`SELECT * FROM rh_expirations WHERE id = ${idPhp}`))[0], ['title', 'created_by']),
    );

    // Exclusão: o evento sai junto.
    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}expirations&action=delete`, { id: String(idPhp) });
    const auditPhpD = await auditoriaDesde(desde, ['venc', idPhp]);
    desde = await ultimoAudit();
    expect((await app('DELETE', `/vencimentos/${idApp}`)).statusCode).toBe(200);
    expect(await auditoriaDesde(desde, ['venc', idApp])).toEqual(auditPhpD);
    for (const id of [idPhp, idApp]) {
      expect(await q(sql`SELECT id FROM rh_expirations WHERE id = ${id}`)).toEqual([]);
      expect(await q(sql`SELECT id FROM rh_schedules WHERE expiration_id = ${id}`)).toEqual([]);
    }
  });
});

describe('agenda', () => {
  it('cadastrar, editar e excluir o compromisso: mesmas linhas e auditoria', async () => {
    const campos = (titulo: string) => ({
      employee_id: String(emp[1]),
      title: titulo,
      description: 'Pauta fictícia',
      event_date: '2026-03-12',
      event_time: '09:00',
      end_time: '10:30',
      event_type: 'reuniao',
      color: '#198754',
    });
    let desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}schedules&action=store`, campos(`${P}Comp PHP`));
    const [cPhp] = await q(sql`SELECT * FROM rh_schedules WHERE title = ${`${P}Comp PHP`}`);
    const idPhp = Number(cPhp!.id);
    const auditPhp = await auditoriaDesde(desde, ['c', idPhp]);
    desde = await ultimoAudit();
    const rt = await app('POST', '/agenda', campos(`${P}Comp App`));
    expect(rt.statusCode, rt.body).toBe(200);
    const idApp = idDe(rt);
    const [cApp] = await q(sql`SELECT * FROM rh_schedules WHERE id = ${idApp}`);
    expect(sem(cApp, ['title'])).toEqual(sem(cPhp, ['title']));
    expect(await auditoriaDesde(desde, ['c', idApp])).toEqual(auditPhp);

    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}schedules&action=update`, {
      id: String(idPhp),
      ...campos(`${P}Comp PHP`),
      event_time: '',
      end_time: '',
      event_type: 'outro',
    });
    const auditPhpE = await auditoriaDesde(desde, ['c', idPhp]);
    desde = await ultimoAudit();
    expect(
      (
        await app('PUT', `/agenda/${idApp}`, {
          ...campos(`${P}Comp App`),
          event_time: '',
          end_time: '',
          event_type: 'outro',
        })
      ).statusCode,
    ).toBe(200);
    expect(await auditoriaDesde(desde, ['c', idApp])).toEqual(auditPhpE);
    expect(sem((await q(sql`SELECT * FROM rh_schedules WHERE id = ${idApp}`))[0], ['title'])).toEqual(
      sem((await q(sql`SELECT * FROM rh_schedules WHERE id = ${idPhp}`))[0], ['title']),
    );

    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}schedules&action=delete`, { id: String(idPhp) });
    const auditPhpD = await auditoriaDesde(desde, ['c', idPhp]);
    desde = await ultimoAudit();
    expect((await app('DELETE', `/agenda/${idApp}`)).statusCode).toBe(200);
    expect(await auditoriaDesde(desde, ['c', idApp])).toEqual(auditPhpD);
  });
});

describe('férias', () => {
  it('cadastrar, aprovar e excluir: mesmas linhas, o mesmo bloco na agenda e a mesma auditoria; abre do outro lado', async () => {
    const campos = (e: number) => ({
      employee_id: String(e),
      start_date: '2026-10-05',
      end_date: '2026-10-24',
      period_start: '2025-10-01',
      period_end: '2026-09-30',
      sold_days: '0',
      installment: '1',
      status: 'planejada',
      notes: 'Observação fictícia',
    });
    let desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}vacations&action=store`, campos(emp[2]!));
    const [fPhp] = await q(sql`SELECT * FROM rh_vacations WHERE employee_id = ${emp[2]!}`);
    const idPhp = Number(fPhp!.id);
    const auditPhp = await auditoriaDesde(desde, ['f', idPhp], { employee_id: ['e', emp[2]!] });
    desde = await ultimoAudit();
    const rt = await app('POST', '/ferias', campos(emp[3]!));
    expect(rt.statusCode, rt.body).toBe(200);
    const idApp = idDe(rt);
    const [fApp] = await q(sql`SELECT * FROM rh_vacations WHERE id = ${idApp}`);
    expect(sem(fApp, ['employee_id'])).toEqual(sem(fPhp, ['employee_id']));
    expect(await auditoriaDesde(desde, ['f', idApp], { employee_id: ['e', emp[3]!] })).toEqual(auditPhp);
    const bloco = async (id: number) =>
      await q(sql`SELECT * FROM rh_schedules WHERE title LIKE ${RH.likeDoBlocoDeFerias(id)}`);
    // Divergência da migração do D 002 (DR109; etapa 11, virada.md DV2): o
    // app liga o bloco pela coluna vacation_id, o PHP a deixa nula.
    const ligacao = async (id: number) => (await bloco(id)).map((l) => l.vacation_id);
    expect((await bloco(idApp)).map((l) => sem(l, ['title', 'employee_id', 'vacation_id']))).toEqual(
      (await bloco(idPhp)).map((l) => sem(l, ['title', 'employee_id', 'vacation_id'])),
    );
    expect(await ligacao(idApp)).toEqual([idApp]);
    expect(await ligacao(idPhp)).toEqual([null]);
    expect((await bloco(idApp))[0]?.title).toBe(RH.tituloDoBlocoDeFerias(`${P}Pessoa 3`, idApp));

    // Interoperação.
    expect((await app('GET', `/ferias/${idPhp}`)).statusCode).toBe(200);
    expect((await cliente.get(`${PHP_RH}vacations&action=edit&id=${idApp}`)).status).toBe(200);

    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}vacations&action=approve`, {
      id: String(idPhp),
      decision: 'aprovar',
      response: '',
    });
    const auditPhpA = await auditoriaDesde(desde, ['f', idPhp]);
    desde = await ultimoAudit();
    expect(
      (await app('POST', `/ferias/${idApp}/decisao`, { decision: 'aprovar', response: '' })).statusCode,
    ).toBe(200);
    expect(await auditoriaDesde(desde, ['f', idApp])).toEqual(auditPhpA);
    expect(
      sem((await q(sql`SELECT * FROM rh_vacations WHERE id = ${idApp}`))[0], ['employee_id', 'approved_at']),
    ).toEqual(
      sem((await q(sql`SELECT * FROM rh_vacations WHERE id = ${idPhp}`))[0], ['employee_id', 'approved_at']),
    );
    expect((await bloco(idApp)).map((l) => sem(l, ['title', 'employee_id', 'vacation_id']))).toEqual(
      (await bloco(idPhp)).map((l) => sem(l, ['title', 'employee_id', 'vacation_id'])),
    );
    expect(await ligacao(idApp)).toEqual([idApp]);

    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}vacations&action=delete`, { id: String(idPhp) });
    const auditPhpD = await auditoriaDesde(desde, ['f', idPhp]);
    desde = await ultimoAudit();
    expect((await app('DELETE', `/ferias/${idApp}`)).statusCode).toBe(200);
    expect(await auditoriaDesde(desde, ['f', idApp])).toEqual(auditPhpD);
    expect(await bloco(idApp)).toEqual([]);
    expect(await bloco(idPhp)).toEqual([]);
  });
});

describe('escalas', () => {
  it('cadastrar, pedir a troca e aprovar: mesmas linhas e auditoria', async () => {
    const campos = (e: number) => ({
      employee_id: String(e),
      shift_date: '2026-11-09',
      start_time: '07:00',
      end_time: '19:00',
      department_id: String(depto),
      template_id: '',
      type: 'regular',
      notes: 'Nota fictícia',
    });
    let desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}shifts&action=store`, campos(emp[2]!));
    const [ePhp] = await q(sql`SELECT * FROM rh_shifts WHERE employee_id = ${emp[2]!}`);
    const idPhp = Number(ePhp!.id);
    const auditPhp = await auditoriaDesde(desde, ['s', idPhp]);
    desde = await ultimoAudit();
    const rt = await app('POST', '/escalas', campos(emp[3]!));
    expect(rt.statusCode, rt.body).toBe(200);
    const idApp = idDe(rt);
    expect(sem((await q(sql`SELECT * FROM rh_shifts WHERE id = ${idApp}`))[0], ['employee_id'])).toEqual(
      sem(ePhp, ['employee_id']),
    );
    expect(await auditoriaDesde(desde, ['s', idApp])).toEqual(auditPhp);

    // A troca: o app aprova primeiro (o PHP não confere o conflito do colega).
    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}shifts&action=swap`, {
      shift_id: String(idPhp),
      swap_employee_id: String(emp[4]),
    });
    const auditPhpT = await auditoriaDesde(desde, ['s', idPhp]);
    desde = await ultimoAudit();
    expect(
      (await app('POST', `/escalas/${idApp}/troca`, { swap_employee_id: String(emp[4]) })).statusCode,
    ).toBe(200);
    expect(await auditoriaDesde(desde, ['s', idApp])).toEqual(auditPhpT);
    expect(sem((await q(sql`SELECT * FROM rh_shifts WHERE id = ${idApp}`))[0], ['employee_id'])).toEqual(
      sem((await q(sql`SELECT * FROM rh_shifts WHERE id = ${idPhp}`))[0], ['employee_id']),
    );
    desde = await ultimoAudit();
    expect((await app('POST', `/escalas/${idApp}/troca/aprovar`)).statusCode).toBe(200);
    const auditApp = await auditoriaDesde(desde, ['s', idApp]);
    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}shifts&action=approve_swap`, { shift_id: String(idPhp) });
    expect(auditApp).toEqual(await auditoriaDesde(desde, ['s', idPhp]));
    expect(sem((await q(sql`SELECT * FROM rh_shifts WHERE id = ${idApp}`))[0], [])).toEqual(
      sem((await q(sql`SELECT * FROM rh_shifts WHERE id = ${idPhp}`))[0], []),
    );
  });
});

describe('vacinação', () => {
  it('catálogo, registro, validação, solicitação (aviso e fila), cancelamento e exclusão', async () => {
    const catalogo = (nome: string) => ({
      name: nome,
      category: 'recomendada',
      target: 'Profissionais',
      doses_total: '1',
      schedule: '',
      next_dose_days: '',
      dose_schedule_days: '',
      dose_min_gap_days: '',
      dose_min_from_first_days: '',
      booster_months: '12',
      validity_rule: '',
      serology: '',
      applies_to_all: '1',
      notes: '',
      sort_order: '77',
    });
    let desde = await ultimoAudit();
    await cliente.postar(`${PHP_ADMIN_VAC}catalog_save`, catalogo(`${P}Vacina Ácida PHP`));
    const [vPhp] = await q(sql`SELECT * FROM rh_vaccines WHERE name = ${`${P}Vacina Ácida PHP`}`);
    const vacPhp = Number(vPhp!.id);
    const auditPhp = await auditoriaDesde(desde, ['v', vacPhp]);
    desde = await ultimoAudit();
    const rt = await app('POST', '/config/vacinas', catalogo(`${P}Vacina Ácida App`));
    expect(rt.statusCode, rt.body).toBe(200);
    const vacApp = idDe(rt);
    const [vApp] = await q(sql`SELECT * FROM rh_vaccines WHERE id = ${vacApp}`);
    expect(sem(vApp, ['name', 'key'])).toEqual(sem(vPhp, ['name', 'key']));
    expect(vPhp!.key).toBe(chaveDaVacina(`${P}Vacina Ácida PHP`));
    expect(vApp!.key).toBe(chaveDaVacina(`${P}Vacina Ácida App`));
    expect(await auditoriaDesde(desde, ['v', vacApp])).toEqual(auditPhp);

    // Registro de dose: a validade calculada igual; a auditoria sem o `kind` (XR115).
    const registro = (vac: number) => ({
      employee_id: String(emp[0]),
      vaccine_id: String(vac),
      kind: 'dose',
      applied_at: '2025-03-10',
      dose_number: '1',
      batch: 'L-01',
      manufacturer: 'Fabricante Fictício',
      notes: '',
    });
    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}vaccines&action=store_record`, registro(vacPhp));
    const [rPhp] = await q(sql`SELECT * FROM rh_employee_vaccines WHERE vaccine_id = ${vacPhp}`);
    const regPhp = Number(rPhp!.id);
    expect(regPhp).toBe(emp[0]); // fid1-06: o mesmo id do funcionário 0
    const auditPhpR = await auditoriaDesde(desde, ['r', regPhp], {
      vaccine_id: ['v', vacPhp],
      employee_id: ['e', emp[0]!],
    });
    desde = await ultimoAudit();
    const rr = await appForm('POST', '/vacinas/registros', registro(vacApp));
    expect(rr.statusCode, rr.body).toBe(200);
    const regApp = idDe(rr);
    const [rApp] = await q(sql`SELECT * FROM rh_employee_vaccines WHERE id = ${regApp}`);
    expect(sem(rApp, ['vaccine_id'])).toEqual(sem(rPhp, ['vaccine_id']));
    const auditAppR = await auditoriaDesde(desde, ['r', regApp], {
      vaccine_id: ['v', vacApp],
      employee_id: ['e', emp[0]!],
    });
    expect(auditAppR.map((a) => ({ ...a, detalhes: '' }))).toEqual(
      auditPhpR.map((a) => ({ ...a, detalhes: '' })),
    );
    expect(auditPhpR[0]!.detalhes).toBe('{"new":{"employee_id":<e>,"vaccine_id":<v>,"kind":"dose"}}');
    expect(auditAppR[0]!.detalhes).toBe('{"new":{"employee_id":<e>,"vaccine_id":<v>}}');

    // Solicitação: a linha, o aviso ao funcionário e o e-mail na fila iguais (menos o nome da vacina).
    const solicitacao = (vac: number) => ({
      employee_id: String(emp[0]),
      vaccine_id: String(vac),
      kind: 'renovacao',
      message: 'Traga o cartão.',
      due_date: '2026-12-15',
    });
    const semNome = (t: unknown) => String(t).replace(/rh6g_Vacina Ácida (PHP|App)/g, '<vacina>');
    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}vaccines&action=request`, solicitacao(vacPhp));
    const [sPhp] = await q(sql`SELECT * FROM rh_vaccine_requests WHERE vaccine_id = ${vacPhp}`);
    const auditPhpS = await auditoriaDesde(desde, ['s', Number(sPhp!.id)]);
    desde = await ultimoAudit();
    const rs = await app('POST', '/vacinas/solicitacoes', solicitacao(vacApp));
    expect(rs.statusCode, rs.body).toBe(200);
    const [sApp] = await q(sql`SELECT * FROM rh_vaccine_requests WHERE id = ${idDe(rs)}`);
    expect(sem(sApp, ['vaccine_id', 'notified_at'])).toEqual(sem(sPhp, ['vaccine_id', 'notified_at']));
    expect(sApp!.notified_at === null).toBe(sPhp!.notified_at === null);
    expect(await auditoriaDesde(desde, ['s', Number(sApp!.id)])).toEqual(auditPhpS);
    const avisos = await q(
      sql`SELECT user_id, type, title, message, link FROM notifications WHERE title LIKE ${`%${P}Vacina Ácida%`} ORDER BY id`,
    );
    expect(avisos).toHaveLength(2);
    expect({ ...avisos[1], title: semNome(avisos[1]!.title) }).toEqual({
      ...avisos[0],
      title: semNome(avisos[0]!.title),
    });
    const fila = await q(
      sql`SELECT to_email, subject, body_html, module, ref_type FROM mail_queue WHERE subject LIKE ${`%${P}Vacina Ácida%`} ORDER BY id`,
    );
    expect(fila).toHaveLength(2);
    expect({
      ...fila[1],
      subject: semNome(fila[1]!.subject),
      body_html: semNome(fila[1]!.body_html),
    }).toEqual({
      ...fila[0],
      subject: semNome(fila[0]!.subject),
      body_html: semNome(fila[0]!.body_html),
    });
    expect(String(fila[0]!.subject)).toBe(
      B.emailPedidoVacinaAssunto(B.avisoPedidoVacinaTitulo('renovacao', `${P}Vacina Ácida PHP`)),
    );

    // Cancelar e excluir o registro.
    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}vaccines&action=cancel_request`, { id: String(sPhp!.id) });
    const auditPhpC = await auditoriaDesde(desde, ['s', Number(sPhp!.id)]);
    desde = await ultimoAudit();
    expect((await app('POST', `/vacinas/solicitacoes/${Number(sApp!.id)}/cancelar`)).statusCode).toBe(200);
    expect(await auditoriaDesde(desde, ['s', Number(sApp!.id)])).toEqual(auditPhpC);
    expect(
      sem((await q(sql`SELECT * FROM rh_vaccine_requests WHERE id = ${Number(sApp!.id)}`))[0], [
        'vaccine_id',
        'notified_at',
        'closed_at',
      ]),
    ).toEqual(
      sem((await q(sql`SELECT * FROM rh_vaccine_requests WHERE id = ${Number(sPhp!.id)}`))[0], [
        'vaccine_id',
        'notified_at',
        'closed_at',
      ]),
    );
    desde = await ultimoAudit();
    await cliente.postar(`${PHP_RH}vaccines&action=delete_record`, { id: String(regPhp) });
    const auditPhpX = await auditoriaDesde(desde, ['r', regPhp]);
    desde = await ultimoAudit();
    expect((await app('DELETE', `/vacinas/registros/${regApp}`)).statusCode).toBe(200);
    expect(await auditoriaDesde(desde, ['r', regApp])).toEqual(auditPhpX);
  });
});

// ---------------------------------------------------------------------------
// Revisão 1 (porte-rh.md, "Revisão, rodada 1"): o CSV dos vencimentos em
// bytes (fid1-03, XR128) e a busca literal da lista (fid1-04, XR129), nos dois
// lados, sobre os mesmos vencimentos (longe dos dias de borda da situação).
describe('revisão 1: CSV dos vencimentos e busca da lista, PHP × app', () => {
  const titulos = ['-Exame anual', '=1+1', '@Revisao', '+55 contato', 'Normal', '100% revisado'].map(
    (t) => `${t} ${P}csv`,
  );
  const perigosos = titulos.slice(0, 4);

  beforeAll(async () => {
    for (const t of titulos) {
      await db().execute(sql`
        INSERT INTO rh_expirations (employee_id, type, title, issue_date, expiry_date, alert_days, created_by)
        VALUES (${emp[1]!}, 'outro', ${t}, '2025-01-10', '2030-01-15', 30, ${pessoa})`);
    }
  });

  it('fid1-03: o CSV sai byte a byte igual ao do PHP, menos o apóstrofo nas células que começam com - = @ + (XR128)', async () => {
    const php = await cliente.baixar(`${PHP_RH}expirations&action=export`);
    expect(php.status).toBe(200);
    const textoPhp = php.bytes.toString('utf8');
    const rApp = await app('GET', '/vencimentos/exportar');
    expect(rApp.statusCode).toBe(200);
    const textoApp = rApp.rawPayload.toString('utf8');
    // O PHP grava o valor cru (Export::csv); o app neutraliza a fórmula como no CSV de funcionários (XR11).
    for (const t of perigosos) {
      expect(textoPhp).toContain(`;"${t}";`);
      expect(textoApp).toContain(`;"'${t}";`);
    }
    let esperado = textoPhp;
    for (const t of perigosos) esperado = esperado.replace(`;"${t}";`, `;"'${t}";`);
    expect(Buffer.from(textoApp, 'utf8').equals(Buffer.from(esperado, 'utf8'))).toBe(true);
    // a linha comum e o cabeçalho (com o BOM) idênticos
    const linha = (texto: string, titulo: string) =>
      texto.split('\n').find((l) => l.includes(`;"${titulo}";`));
    expect(linha(textoApp, titulos[4]!)).toBe(linha(textoPhp, titulos[4]!));
    expect(textoApp.split('\n')[0]).toBe(textoPhp.split('\n')[0]);
  });

  it("fid1-04: a busca com '%' é literal no app (só o título com %) e casa tudo no PHP (XR129)", async () => {
    const totalPhp = async (busca: string) => {
      const corpo = (await cliente.get(`${PHP_RH}expirations&search=${encodeURIComponent(busca)}`)).corpo;
      return Number(/(\d+) vencimento\(s\)/.exec(corpo)?.[1] ?? 0);
    };
    const totalApp = async (busca: string) =>
      (
        await app('GET', `/vencimentos?busca=${encodeURIComponent(busca)}`)
      ).json<RH.ListaVencimentosResposta>().paginacao.total;
    const todos = await totalPhp('');
    expect(todos).toBeGreaterThanOrEqual(titulos.length);
    expect(await totalApp('')).toBe(todos);
    // um texto comum: o mesmo nos dois lados
    expect(await totalPhp('Normal')).toBe(1);
    expect(await totalApp('Normal')).toBe(1);
    // '%': curinga no PHP (LIKE '%%%' casa tudo), literal no app
    expect(await totalPhp('%')).toBe(todos);
    expect(await totalApp('%')).toBe(1);
  });
});
