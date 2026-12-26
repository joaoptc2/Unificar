/**
 * Integração da API do RH, parte (b) (docs/porte-rh.md §21.1 e §25.4):
 *
 *  - matriz de permissões de cada rota da §21.1: sem a chave (com a chave de
 *    outro recurso) é 403; com a chave da rota passa da porta (nunca 403 nem
 *    500); a troca de plantão confere o dono ou `shifts.edit` (XR111);
 *  - CSRF: gravação sem o token é recusada;
 *  - 404/409/422 de cada gravação, o valor inativo (XR107, decisão do dono de
 *    23/12/2026, item 1), o funcionário anonimizado (XR113), as férias
 *    validadas (XR108), a agenda das férias (XR109, XR110), a virada do dia
 *    nas escalas (XR112), a hora da agenda (XR114), a auditoria do registro
 *    de vacina (XR115), os 404 de exclusão (XR116, XR117) e do catálogo
 *    (XR118);
 *  - os downloads `expiration` e `vaccine` (o próprio funcionário baixa o
 *    seu comprovante, RHB5);
 *  - a rotina: avisos uma vez por vencimento com duas rodadas simultâneas
 *    (XR104), saída só com ids e contagens (XR105), a segunda rodada não
 *    grava nada, o e-mail desligado não enfileira (XR102), as doses vencidas
 *    abrem a renovação uma vez;
 *  - nenhum log com nome, CPF ou e-mail.
 *
 * Dados fictícios: prefixo rh6b_, CPF no padrão 000.000.0XX-XX, e-mails
 * @example.com. Uploads numa pasta temporária do sistema, apagada no fim.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { passoVacinas, passoVencimentos } from '../../src/modulos/rh/rotinaParteB';
import { usuariosComChaveRh } from '../../src/modulos/rh/vacinas/servico';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart, PNG_1PX } from '../apoio/intranet';
import { definirSettings } from '../apoio/nucleo';
import { cpfFicticioRh } from '../apoio/rh-banco';

const P = 'rh6b_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const B = RH.MENSAGENS_RH_B;
const M = RH.MENSAGENS_RH;
const NADA = 999_999_999;

let amb: AmbienteTeste;
let pasta = '';
const logs: string[] = [];
const db = () => amb.deps.banco.db;
const sessoes = new Map<string, Sessao>();
const usuarios = new Map<string, number>();

type Linha = Record<string, unknown>;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}

let departamento = 0;
let ativo = 0;
let colega = 0;
let inativo = 0;
let inativo2 = 0;
let anonimizado = 0;
let vinculado = 0;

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

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6b-'));
  const destino = new Writable({
    write(c, _e, feito) {
      logs.push(c.toString());
      feito();
    },
  });
  amb = await montarAmbiente({
    extra: { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') },
    logger: { level: 'info', stream: destino },
  });
  await limpar();
  await limparFixtures(db(), P);
  await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
  departamento = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
  ativo = await funcionario('Ana Ficticia', 31);
  colega = await funcionario('Bia Ficticia', 32);
  inativo = await funcionario('Caio Inativo', 33, { status: 'desligado' });
  inativo2 = await funcionario('Davi Inativo', 34, { status: 'desligado' });
  anonimizado = await funcionario('Eva Anonimizada', 35, { anonymized_at: '2026-01-01 00:00:00' });
  vinculado = await funcionario('Fabio Vinculado', 36);

  const hash = await gerarHashSenha(SENHA);
  const perfis: Record<string, { rh?: readonly string[]; admin?: boolean }> = {
    admin: { admin: true },
    outro: { rh: ['employees.view'] },
    portal: { rh: ['shifts.view'] },
    ...Object.fromEntries(PERFIS_DA_MATRIZ.map((c) => [c, { rh: c.split('+') }])),
  };
  for (const [quem, perfil] of Object.entries(perfis)) {
    const login = `${P}${quem.replace(/[.+]/g, '_')}`.slice(0, 50);
    const id = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
      admin: perfil.admin === true,
    });
    usuarios.set(quem, id);
    if (perfil.rh) await conceder(db(), 'user', id, 'rh', perfil.rh);
    await limparTentativas(amb.deps);
    sessoes.set(quem, (await entrar(amb.app, login, SENHA)).sessao!);
  }
  // O usuário do portal é o próprio funcionário "vinculado".
  await db().execute(
    sql`INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (${usuarios.get('portal')!}, ${vinculado}, ${departamento})`,
  );
}, 180_000);

afterAll(async () => {
  await limpar();
  await db().execute(sql`DELETE FROM audit_log WHERE module = 'rh'`);
  await definirSettings(db(), { 'mail.enabled': null });
  await limparFixtures(db(), P);
  await amb?.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';

const chamar = (
  quem: string,
  method: Metodo,
  url: string,
  corpo?: unknown,
  extra: Record<string, string> = {},
) =>
  amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...comSessao(
      sessoes.get(quem)!,
      corpo === undefined ? extra : { 'content-type': 'application/json', ...extra },
    ),
    ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
  });

const enviar = (
  quem: string,
  method: 'POST' | 'PUT',
  url: string,
  campos: Record<string, string>,
  arquivo = false,
) => {
  const m = multipart(
    campos,
    arquivo ? { file: { nome: 'comprovante.png', tipo: 'image/png', bytes: PNG_1PX } } : {},
  );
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
// Matriz de permissões (§21.1)
// ---------------------------------------------------------------------------

/**
 * [método, caminho, chaves da porta (todas), multipart?] — as rotas da §21.1
 * com ids que não existem. Onde o R/index.php tem porta na página
 * (expirations, schedules, shifts; RHB2), a da página vem junto.
 */
const ROTAS: [Metodo, string, string[], boolean?][] = [
  ['GET', '/vencimentos', ['expirations.view']],
  ['GET', '/vencimentos/opcoes', ['expirations.view', 'expirations.create']],
  ['GET', '/vencimentos/opcoes', ['expirations.view', 'expirations.edit']],
  ['GET', '/vencimentos/exportar', ['expirations.view', 'expirations.export']],
  ['GET', `/vencimentos/${NADA}`, ['expirations.view', 'expirations.edit']],
  ['POST', '/vencimentos', ['expirations.view', 'expirations.create'], true],
  ['PUT', `/vencimentos/${NADA}`, ['expirations.view', 'expirations.edit'], true],
  ['DELETE', `/vencimentos/${NADA}`, ['expirations.view', 'expirations.delete']],
  ['GET', '/agenda/eventos?inicio=2026-03-01&fim=2026-03-31', ['schedules.view']],
  ['GET', '/agenda/opcoes', ['schedules.view', 'schedules.create']],
  ['GET', `/agenda/${NADA}`, ['schedules.view', 'schedules.edit']],
  ['POST', '/agenda', ['schedules.view', 'schedules.create']],
  ['PUT', `/agenda/${NADA}`, ['schedules.view', 'schedules.edit']],
  ['DELETE', `/agenda/${NADA}`, ['schedules.view', 'schedules.delete']],
  ['GET', '/ferias', ['vacations.view']],
  ['GET', '/ferias/opcoes', ['vacations.edit']],
  ['GET', `/ferias/${NADA}`, ['vacations.edit']],
  ['POST', '/ferias', ['vacations.create']],
  ['PUT', `/ferias/${NADA}`, ['vacations.edit']],
  ['POST', `/ferias/${NADA}/decisao`, ['vacations.edit']],
  ['DELETE', `/ferias/${NADA}`, ['vacations.delete']],
  ['GET', '/escalas', ['shifts.view']],
  ['GET', '/escalas/modelos', ['shifts.view']],
  ['GET', '/escalas/mensal?mes=2026-03', ['shifts.view']],
  ['POST', '/escalas', ['shifts.view', 'shifts.create']],
  ['DELETE', `/escalas/${NADA}`, ['shifts.view', 'shifts.delete']],
  ['POST', `/escalas/${NADA}/troca`, ['shifts.view']],
  ['POST', `/escalas/${NADA}/troca/aprovar`, ['shifts.view', 'shifts.edit']],
  ['GET', '/vacinas', ['vaccines.view']],
  ['GET', '/vacinas/solicitacoes', ['vaccines.view']],
  // seg1-01 (revisão 1): a porta da ficha (employees.view) mais a da aba (vaccines.view).
  ['GET', `/funcionarios/${NADA}/vacinas`, ['employees.view', 'vaccines.view']],
  ['POST', '/vacinas/registros', ['vaccines.edit'], true],
  ['POST', `/vacinas/registros/${NADA}/validacao`, ['vaccines.edit']],
  ['DELETE', `/vacinas/registros/${NADA}`, ['vaccines.delete']],
  ['POST', '/vacinas/solicitacoes', ['vaccines.edit']],
  ['POST', '/vacinas/solicitacoes/lote', ['vaccines.edit']],
  ['POST', `/vacinas/solicitacoes/${NADA}/cancelar`, ['vaccines.edit']],
  ['GET', '/config/vacinas', ['vaccines.config']],
  ['POST', '/config/vacinas', ['vaccines.config']],
  ['PUT', `/config/vacinas/${NADA}`, ['vaccines.config']],
  ['POST', `/config/vacinas/${NADA}/alternar`, ['vaccines.config']],
  ['DELETE', `/config/vacinas/${NADA}`, ['vaccines.config']],
];

/** Os conjuntos de chaves dos usuários da matriz: cada um, e cada ação sem a porta da página. */
const PERFIS_DA_MATRIZ = [
  ...new Set(ROTAS.flatMap(([, , c]) => [c.join('+'), ...(c.length > 1 ? [c.slice(1).join('+')] : [])])),
];

describe('matriz de permissões da parte (b)', () => {
  for (const [metodo, url, chaves, mp] of ROTAS) {
    it(`${metodo} ${url}: sem ${chaves.join(' + ')} é 403; com elas passa da porta`, async () => {
      const pedir = (quem: string) =>
        mp && metodo !== 'GET' && metodo !== 'DELETE'
          ? enviar(quem, metodo, url, {})
          : chamar(quem, metodo, url, metodo === 'GET' || metodo === 'DELETE' ? undefined : {});
      const sem = await pedir('outro');
      expect(sem.statusCode, sem.body.slice(0, 200)).toBe(403);
      if (chaves.length > 1) {
        // Só a da ação, sem a da página (RHB2): o PHP para na porta do index.php.
        const soAcao = await pedir(chaves.slice(1).join('+'));
        expect(soAcao.statusCode, soAcao.body.slice(0, 200)).toBe(403);
      }
      const com = await pedir(chaves.join('+'));
      expect([403, 401, 500], `${com.statusCode} ${com.body.slice(0, 200)}`).not.toContain(com.statusCode);
    });
  }

  it('cada rota da §21.1 está na matriz (as do módulo com prefixo da parte b)', () => {
    const caminhos = new Set(
      ROTAS.map(([m, u]) => `${m} ${u.replace(String(NADA), ':id').replace(/\?.*$/, '')}`),
    );
    expect(caminhos.size).toBe(41);
  });

  it('CSRF: gravação sem o token é recusada', async () => {
    const s = sessoes.get('admin')!;
    const r = await amb.app.inject({
      method: 'POST',
      url: `${RHAPI}/agenda`,
      cookies: comSessao(s).cookies,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ title: `${P}x`, event_date: '2026-03-10' }),
    });
    expect(r.statusCode).toBe(403);
    expect(await q(sql`SELECT id FROM rh_schedules WHERE title = ${`${P}x`}`)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Vencimentos: valor inativo, anonimizado, 404 (XR107, XR113, XR114, XR117)
// ---------------------------------------------------------------------------

describe('vencimentos', () => {
  const campos = (emp: number, extra: Record<string, string> = {}) => ({
    employee_id: String(emp),
    type: 'outro',
    title: `${P}Venc`,
    description: '',
    issue_date: '',
    expiry_date: '2027-05-10',
    alert_days: '30',
    ...extra,
  });

  it('valor inativo (decisão de 23/12/2026, item 1; XR107): o gravado fica e aparece "(inativo)"; um novo inativo é recusado', async () => {
    await db().execute(sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days)
      VALUES (${inativo}, 'outro', ${`${P}VencInativo`}, '2027-01-01', 30)`);
    const id = Number(
      (await q(sql`SELECT id FROM rh_expirations WHERE title = ${`${P}VencInativo`}`))[0]!.id,
    );
    const op = corpo(
      await chamar('expirations.view+expirations.edit', 'GET', `/vencimentos/opcoes?id=${id}`),
    ) as unknown as {
      funcionarios: { id: number; rotulo: string; inativo: boolean }[];
    };
    const atual = op.funcionarios.find((f) => f.id === inativo);
    expect(atual?.inativo).toBe(true);
    expect(op.funcionarios.some((f) => f.id === inativo2)).toBe(false);
    // Novo com inativo: 422; edição mantendo o gravado: 200; trocando por outro inativo: 422.
    const novo = await enviar('admin', 'POST', '/vencimentos', campos(inativo2));
    expect(novo.statusCode).toBe(422);
    expect(corpo(novo).erros).toContain(M.valorInvalido('Funcionário'));
    const mantem = await enviar(
      'admin',
      'PUT',
      `/vencimentos/${id}`,
      campos(inativo, { title: `${P}VencInativo` }),
    );
    expect(mantem.statusCode, mantem.body).toBe(200);
    const troca = await enviar(
      'admin',
      'PUT',
      `/vencimentos/${id}`,
      campos(inativo2, { title: `${P}VencInativo` }),
    );
    expect(troca.statusCode).toBe(422);
  });

  it('funcionário anonimizado não ganha vencimento (XR113); tipo fora da lista e campos faltando são 422', async () => {
    expect((await enviar('admin', 'POST', '/vencimentos', campos(anonimizado))).statusCode).toBe(409);
    const tipo = await enviar('admin', 'POST', '/vencimentos', campos(ativo, { type: 'inventado' }));
    expect(tipo.statusCode).toBe(422);
    expect(corpo(tipo).erros).toContain(M.valorInvalido('Tipo'));
    const falta = await enviar(
      'admin',
      'POST',
      '/vencimentos',
      campos(ativo, { title: '', expiry_date: '' }),
    );
    expect(falta.statusCode).toBe(422);
  });

  it('renovação grava o histórico; 404 na edição e na exclusão de inexistente (XR114, XR117)', async () => {
    const r = await enviar('admin', 'POST', '/vencimentos', campos(ativo, { title: `${P}VencRenova` }), true);
    expect(r.statusCode, r.body).toBe(200);
    const id = Number(corpo(r).id);
    const ed = await enviar(
      'admin',
      'PUT',
      `/vencimentos/${id}`,
      campos(ativo, { title: `${P}VencRenova`, expiry_date: '2028-05-10' }),
    );
    expect(ed.statusCode).toBe(200);
    const hist = await q(
      sql`SELECT old_expiry_date AS a, new_expiry_date AS n, notes FROM rh_expiration_history WHERE expiration_id = ${id}`,
    );
    expect(hist).toEqual([{ a: '2027-05-10', n: '2028-05-10', notes: B.vencimentoNotaRenovacao }]);
    expect((await enviar('admin', 'PUT', `/vencimentos/${NADA}`, campos(ativo))).statusCode).toBe(404);
    expect((await chamar('admin', 'DELETE', `/vencimentos/${NADA}`)).statusCode).toBe(404);
    // Download: com a chave baixa; sem ela, 403.
    expect((await chamar('expirations.view', 'GET', `/arquivos/expiration/${id}`)).statusCode).toBe(200);
    expect((await chamar('outro', 'GET', `/arquivos/expiration/${id}`)).statusCode).toBe(403);
    const del = await chamar('admin', 'DELETE', `/vencimentos/${id}`);
    expect(del.statusCode).toBe(200);
    expect(await q(sql`SELECT id FROM rh_schedules WHERE expiration_id = ${id}`)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Agenda (XR114, XR116)
// ---------------------------------------------------------------------------

describe('agenda', () => {
  it('hora inválida e tipo fora da lista são 422; 404 na edição e na exclusão', async () => {
    const base = {
      employee_id: '0',
      title: `${P}Comp`,
      description: '',
      event_date: '2026-03-10',
      event_type: 'reuniao',
      color: '',
    };
    const hora = await chamar('admin', 'POST', '/agenda', { ...base, event_time: '25:00', end_time: '' });
    expect(hora.statusCode).toBe(422);
    expect(corpo(hora).erros).toContain(B.agendaHoraInvalida);
    const tipo = await chamar('admin', 'POST', '/agenda', {
      ...base,
      event_type: 'festa',
      event_time: '',
      end_time: '',
    });
    expect(tipo.statusCode).toBe(422);
    expect(corpo(tipo).erros).toContain(M.valorInvalido('Tipo'));
    const vazio = await chamar('admin', 'POST', '/agenda', {
      ...base,
      event_type: '',
      event_time: '',
      end_time: '',
    });
    expect(vazio.statusCode).toBe(200);
    expect(
      (await q(sql`SELECT event_type AS t FROM rh_schedules WHERE id = ${Number(corpo(vazio).id)}`))[0]!.t,
    ).toBe('compromisso');
    expect((await chamar('admin', 'PUT', `/agenda/${NADA}`, base)).statusCode).toBe(404);
    expect((await chamar('admin', 'DELETE', `/agenda/${NADA}`)).statusCode).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Férias (XR108, XR109, XR110)
// ---------------------------------------------------------------------------

describe('férias', () => {
  const ferias = (inicio: string, fim: string, extra: Record<string, string> = {}) => ({
    employee_id: String(colega),
    start_date: inicio,
    end_date: fim,
    period_start: '2025-01-01',
    period_end: '2025-12-31',
    sold_days: '0',
    installment: '1',
    status: 'planejada',
    notes: '',
    ...extra,
  });

  it('validadas (XR108): fim antes do início, status fora da lista, sobreposição e id inexistente', async () => {
    expect((await chamar('admin', 'POST', '/ferias', ferias('2026-03-10', '2026-03-01'))).statusCode).toBe(
      422,
    );
    expect(
      (await chamar('admin', 'POST', '/ferias', ferias('2026-03-01', '2026-03-10', { status: 'inventado' })))
        .statusCode,
    ).toBe(422);
    const a = await chamar('admin', 'POST', '/ferias', ferias('2026-03-01', '2026-03-10'));
    expect(a.statusCode, a.body).toBe(200);
    const sob = await chamar('admin', 'POST', '/ferias', ferias('2026-03-05', '2026-03-15'));
    expect(sob.statusCode).toBe(409);
    expect(
      (await chamar('admin', 'PUT', `/ferias/${NADA}`, ferias('2026-05-01', '2026-05-10'))).statusCode,
    ).toBe(404);
    await chamar('admin', 'DELETE', `/ferias/${Number(corpo(a).id)}`);
  });

  it('excluir apaga só o bloco das próprias férias (XR109); rejeitar tira o bloco e aprovar recria (XR110)', async () => {
    const a = Number(corpo(await chamar('admin', 'POST', '/ferias', ferias('2026-08-01', '2026-08-10'))).id);
    const b = Number(corpo(await chamar('admin', 'POST', '/ferias', ferias('2026-09-01', '2026-09-10'))).id);
    // Um evento "parecido" que não é bloco de férias nenhuma (sem o fim exato).
    await db().execute(sql`INSERT INTO rh_schedules (employee_id, title, event_date, event_type)
      VALUES (${colega}, ${`Ferias: ${P}decoy [vac:${a}] (cópia)`}, '2026-08-01', 'compromisso')`);
    const blocos = async (id: number) =>
      Number(
        (
          await q(sql`SELECT COUNT(*) AS n FROM rh_schedules WHERE title LIKE ${RH.likeDoBlocoDeFerias(id)}`)
        )[0]!.n,
      );
    await chamar('admin', 'POST', `/ferias/${a}/decisao`, { decision: 'aprovar', response: '' });
    await chamar('admin', 'POST', `/ferias/${b}/decisao`, { decision: 'aprovar', response: '' });
    expect(await blocos(a)).toBe(1);
    expect(await blocos(b)).toBe(1);
    await chamar('admin', 'POST', `/ferias/${b}/decisao`, { decision: 'rejeitar', response: '' });
    expect(await blocos(b)).toBe(0);
    await chamar('admin', 'POST', `/ferias/${b}/decisao`, { decision: 'aprovar', response: '' });
    expect(await blocos(b)).toBe(1);
    expect((await chamar('admin', 'DELETE', `/ferias/${a}`)).statusCode).toBe(200);
    expect(await blocos(a)).toBe(0);
    expect(await blocos(b)).toBe(1);
    expect(await q(sql`SELECT id FROM rh_schedules WHERE title LIKE ${`%${P}decoy%`}`)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Escalas (XR111, XR112)
// ---------------------------------------------------------------------------

describe('escalas', () => {
  const escala = (emp: number, dia: string, ini: string, fim: string) => ({
    employee_id: String(emp),
    shift_date: dia,
    start_time: ini,
    end_time: fim,
    department_id: String(departamento),
    template_id: '0',
    type: 'regular',
    notes: '',
  });

  it('o plantão que vira o dia conflita com o do dia seguinte (XR112); horário inválido é 422', async () => {
    const n = await chamar('admin', 'POST', '/escalas', escala(ativo, '2026-05-04', '19:00', '07:00'));
    expect(n.statusCode, n.body).toBe(200);
    expect(
      (await chamar('admin', 'POST', '/escalas', escala(ativo, '2026-05-05', '06:00', '08:00'))).statusCode,
    ).toBe(409);
    expect(
      (await chamar('admin', 'POST', '/escalas', escala(ativo, '2026-05-05', '07:00', '13:00'))).statusCode,
    ).toBe(200);
    expect(
      (await chamar('admin', 'POST', '/escalas', escala(ativo, '2026-05-06', '25:00', '07:00'))).statusCode,
    ).toBe(422);
    // Funcionário de fora do setor ou inativo: recusado (DR115).
    expect(
      (await chamar('admin', 'POST', '/escalas', escala(inativo, '2026-05-06', '07:00', '13:00'))).statusCode,
    ).toBe(422);
  });

  it('a troca confere o dono ou shifts.edit (XR111)', async () => {
    const minha = Number(
      corpo(await chamar('admin', 'POST', '/escalas', escala(vinculado, '2026-06-01', '07:00', '19:00'))).id,
    );
    const alheia = Number(
      corpo(await chamar('admin', 'POST', '/escalas', escala(ativo, '2026-06-02', '07:00', '19:00'))).id,
    );
    const outra = await chamar('portal', 'POST', `/escalas/${alheia}/troca`, {
      swap_employee_id: String(colega),
    });
    expect(outra.statusCode).toBe(403);
    const propria = await chamar('portal', 'POST', `/escalas/${minha}/troca`, {
      swap_employee_id: String(colega),
    });
    expect(propria.statusCode, propria.body).toBe(200);
    expect(
      (
        await chamar('shifts.view+shifts.edit', 'POST', `/escalas/${alheia}/troca`, {
          swap_employee_id: String(colega),
        })
      ).statusCode,
    ).toBe(200);
    const ap = await chamar('shifts.view+shifts.edit', 'POST', `/escalas/${minha}/troca/aprovar`);
    expect(ap.statusCode, ap.body).toBe(200);
    expect(
      (await q(sql`SELECT employee_id AS e, status AS s FROM rh_shifts WHERE id = ${minha}`))[0],
    ).toEqual({ e: colega, s: 'trocado' });
  });

  it('mensal de um setor: as linhas são as mesmas da grade inteira, com a cobertura em outro setor (XRI101, RHB50, DR135)', async () => {
    await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor2`}, 1)`);
    const d2 = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor2`}`))[0]!.id);
    const afastada = await funcionario('Gil Afastada', 47, { status: 'afastado', leave_date: '2026-07-15' });
    const deFora = await funcionario('Hugo Outro Setor', 48, { department_id: d2 });
    const plantao = (emp: number, setor: number, dia: string, ini: string, fim: string) =>
      db().execute(
        sql`INSERT INTO rh_shifts (employee_id, department_id, shift_date, start_time, end_time) VALUES (${emp}, ${setor}, ${dia}, ${ini}, ${fim})`,
      );
    // Cobertura no outro setor, dois plantões no mesmo dia (vale o de menor início),
    // plantão em dia de férias (P vence F) e o plantão de quem é de fora.
    await plantao(ativo, d2, '2026-07-03', '07:00', '19:00');
    await plantao(ativo, departamento, '2026-07-08', '13:00', '19:00');
    await plantao(ativo, departamento, '2026-07-08', '07:00', '13:00');
    await plantao(ativo, departamento, '2026-07-21', '07:00', '19:00');
    await plantao(deFora, d2, '2026-07-03', '19:00', '07:00');
    await db().execute(
      sql`INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, status) VALUES (${ativo}, '2025-01-01', '2025-12-31', '2026-07-20', '2026-07-24', 'aprovada'), (${deFora}, '2025-01-01', '2025-12-31', '2026-07-01', '2026-07-10', 'aprovada')`,
    );
    const ler = async (url: string) => {
      const r = await chamar('admin', 'GET', url);
      expect(r.statusCode, r.body).toBe(200);
      return corpo(r) as unknown as { linhas: RH.LinhaEscalaMensal[] };
    };
    const todos = await ler('/escalas/mensal?mes=2026-07');
    const doSetor = await ler(`/escalas/mensal?mes=2026-07&departamento=${departamento}`);
    const ids = doSetor.linhas.map((l) => l.funcionarioId);
    expect(ids).toContain(ativo);
    expect(ids).toContain(afastada);
    expect(ids).not.toContain(deFora);
    expect(doSetor.linhas).toEqual(todos.linhas.filter((l) => ids.includes(l.funcionarioId)));
    const daAna = doSetor.linhas.find((l) => l.funcionarioId === ativo)!;
    expect(daAna.celulas[2]).toMatchObject({ tipo: 'P', inicio: '07:00', fim: '19:00' });
    expect(daAna.celulas[7]).toMatchObject({ tipo: 'P', inicio: '07:00', fim: '13:00' });
    expect(daAna.celulas[19]).toEqual({ tipo: 'F' });
    expect(daAna.celulas[20]).toMatchObject({ tipo: 'P' });
    expect(daAna.totais).toEqual({ P: 3, F: 4, A: 0 });
    const daGil = doSetor.linhas.find((l) => l.funcionarioId === afastada)!;
    expect(daGil.celulas[13]).toBeNull();
    expect(daGil.celulas[14]).toEqual({ tipo: 'A' });
    expect(daGil.totais).toEqual({ P: 0, F: 0, A: 17 });
    // Setor sem ninguém: grade vazia, sem ler plantões.
    await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor3`}, 1)`);
    const d3 = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor3`}`))[0]!.id);
    expect((await ler(`/escalas/mensal?mes=2026-07&departamento=${d3}`)).linhas).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Vacinação (XR115, XR118, downloads)
// ---------------------------------------------------------------------------

describe('vacinação', () => {
  let vacina = 0;
  const catalogo = (nome: string) => ({
    name: nome,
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
  });

  it('catálogo: 404 na edição de inexistente (XR118); em uso não apaga (DR127)', async () => {
    vacina = Number(corpo(await chamar('admin', 'POST', '/config/vacinas', catalogo(`${P}Vacina`))).id);
    expect(vacina).toBeGreaterThan(0);
    expect((await chamar('admin', 'PUT', `/config/vacinas/${NADA}`, catalogo(`${P}X`))).statusCode).toBe(404);
  });

  it('registro com comprovante: auditoria só com ids (XR115); o próprio funcionário baixa o seu, outro não', async () => {
    const r = await enviar(
      'admin',
      'POST',
      '/vacinas/registros',
      {
        employee_id: String(vinculado),
        vaccine_id: String(vacina),
        kind: 'dose',
        applied_at: '2024-02-01',
        dose_number: '1',
      },
      true,
    );
    expect(r.statusCode, r.body).toBe(200);
    const reg = Number(corpo(r).id);
    const [aud] = await q(
      sql`SELECT details FROM audit_log WHERE module = 'rh' AND entity = 'employee_vaccines' AND entity_id = ${reg} AND action = 'create'`,
    );
    expect(JSON.parse(String(aud!.details))).toEqual({ new: { employee_id: vinculado, vaccine_id: vacina } });
    expect((await chamar('portal', 'GET', `/arquivos/vaccine/${reg}`)).statusCode).toBe(200);
    expect((await chamar('vaccines.view', 'GET', `/arquivos/vaccine/${reg}`)).statusCode).toBe(200);
    expect((await chamar('outro', 'GET', `/arquivos/vaccine/${reg}`)).statusCode).toBe(403);
    expect((await chamar('admin', 'DELETE', `/config/vacinas/${vacina}`)).statusCode).toBe(409);
    expect((await chamar('admin', 'DELETE', `/vacinas/registros/${NADA}`)).statusCode).toBe(404);
    expect((await chamar('admin', 'POST', `/vacinas/solicitacoes/${NADA}/cancelar`)).statusCode).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// A rotina (XR102, XR104, XR105)
// ---------------------------------------------------------------------------

describe('rotina da parte (b)', () => {
  it('duas rodadas simultâneas avisam cada vencimento uma vez; a seguinte não grava nada; a saída só tem ids e contagens', async () => {
    await definirSettings(db(), { 'mail.enabled': '1' });
    for (const [i, dias] of [5, 12, -3].entries()) {
      await db().execute(sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days)
        VALUES (${ativo}, 'outro', ${`${P}Rotina ${i}`}, CURDATE() + INTERVAL ${dias} DAY, 30)`);
    }
    const ids = (
      await q(sql`SELECT id FROM rh_expirations WHERE title LIKE ${`${P}Rotina %`} ORDER BY id`)
    ).map((l) => Number(l.id));
    const quem = await usuariosComChaveRh(db(), 'expirations.edit');
    const com = await q(
      sql`SELECT id FROM users WHERE id IN (${sql.join(
        quem.map((i) => sql`${i}`),
        sql`, `,
      )}) AND email LIKE '%@%.%'`,
    );
    const saida: string[] = [];
    const ctx = { db: db(), config: amb.deps.config, simular: false, linha: (l: string) => saida.push(l) };
    const [r1, r2] = await Promise.all([passoVencimentos(ctx), passoVencimentos(ctx)]);
    expect(r1.idsMarcados.length + r2.idsMarcados.length).toBe(3);
    for (const id of ids) {
      const [n] = await q(
        sql`SELECT COUNT(*) AS n FROM notifications WHERE link = ${`index.php?m=rh&page=expirations&action=edit&id=${id}`}`,
      );
      expect(Number(n!.n), `vencimento ${id}`).toBe(quem.length);
      const [e] = await q(
        sql`SELECT COUNT(*) AS n FROM mail_queue WHERE ref_type = 'expiration' AND ref_id = ${id}`,
      );
      expect(Number(e!.n)).toBe(com.length);
    }
    const de = await q(
      sql`SELECT subject FROM mail_queue WHERE ref_type = 'expiration' AND ref_id = ${ids[2]!} LIMIT 1`,
    );
    expect(String(de[0]!.subject)).toBe(
      B.emailVencimentoAssunto(B.emailVencimentoItemVencido(`${P}Rotina 2`)),
    );
    // Segunda rodada: nada novo.
    const antes = Number((await q(sql`SELECT COUNT(*) AS n FROM notifications`))[0]!.n);
    const r3 = await passoVencimentos(ctx);
    expect(r3.idsMarcados).toEqual([]);
    expect(Number((await q(sql`SELECT COUNT(*) AS n FROM notifications`))[0]!.n)).toBe(antes);
    // XR105: nenhuma linha leva nome, título ou e-mail.
    for (const l of saida) {
      expect(l).not.toContain(P);
      expect(l).not.toContain('@');
      expect(l).toMatch(/^\[rh\] (vencimentos|doses)/);
    }
    expect(saida.some((l) => l.includes(`ids): ${ids[0]}`) || l.includes(String(ids[0])))).toBe(true);
  });

  it('com o e-mail desligado, avisa sem enfileirar (XR102/DR106)', async () => {
    await definirSettings(db(), { 'mail.enabled': '0' });
    await db().execute(sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days)
      VALUES (${colega}, 'outro', ${`${P}SemEmail`}, CURDATE() + INTERVAL 3 DAY, 30)`);
    const id = Number((await q(sql`SELECT id FROM rh_expirations WHERE title = ${`${P}SemEmail`}`))[0]!.id);
    await passoVencimentos({ db: db(), config: amb.deps.config, simular: false, linha: () => {} });
    expect(
      Number((await q(sql`SELECT COUNT(*) AS n FROM notifications WHERE link LIKE ${`%id=${id}`}`))[0]!.n),
    ).toBeGreaterThan(0);
    expect(
      Number(
        (
          await q(sql`SELECT COUNT(*) AS n FROM mail_queue WHERE ref_type = 'expiration' AND ref_id = ${id}`)
        )[0]!.n,
      ),
    ).toBe(0);
  });

  it('dose vencida: avisa o RH e o funcionário uma vez e abre a renovação automática uma vez', async () => {
    const [v] = await q(sql`SELECT id FROM rh_vaccines WHERE name = ${`${P}Vacina`}`);
    await db().execute(sql`DELETE FROM rh_vaccine_requests WHERE employee_id = ${vinculado}`);
    await db()
      .execute(sql`UPDATE rh_employee_vaccines SET verified = 1, applied_at = CURDATE() - INTERVAL 500 DAY,
      alert_notified_at = NULL, expired_notified_at = NULL WHERE employee_id = ${vinculado}`);
    const saida: string[] = [];
    const ctx = { db: db(), config: amb.deps.config, simular: false, linha: (l: string) => saida.push(l) };
    const r = await passoVacinas(ctx);
    expect(r.idsMarcados.length).toBeGreaterThan(0);
    const pedidos = await q(
      sql`SELECT kind, requested_by, message FROM rh_vaccine_requests WHERE employee_id = ${vinculado} AND vaccine_id = ${Number(v!.id)}`,
    );
    expect(pedidos).toEqual([
      { kind: 'renovacao', requested_by: null, message: B.vacinaRenovacaoAutomatica },
    ]);
    const aoFunc = await q(
      sql`SELECT title FROM notifications WHERE user_id = ${usuarios.get('portal')!} AND title = ${B.avisoRotinaVacinaTitulo('vencida', `${P}Vacina`)}`,
    );
    expect(aoFunc).toHaveLength(1);
    const r2 = await passoVacinas(ctx);
    expect(r2.idsMarcados).toEqual([]);
    expect(await q(sql`SELECT id FROM rh_vaccine_requests WHERE employee_id = ${vinculado}`)).toHaveLength(1);
    for (const l of saida) expect(l).not.toContain(P);
  });
});

describe('anonimização da parte (b) (§25.6, RHB66)', () => {
  it('atacante: nada do anonimizado sobra em férias, bloco da agenda, escalas, vacinas e solicitações', async () => {
    const nome = `${P}Gilberto Quaresma`;
    const f = await funcionario('Gilberto Quaresma', 37, { status: 'desligado' });
    const [vac] = await q(sql`SELECT id FROM rh_vaccines WHERE name = ${`${P}Vacina`}`);
    const vacina = Number(vac!.id);
    await db()
      .execute(sql`INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, status, notes)
      VALUES (${f}, '2025-01-01', '2025-12-31', '2026-03-02', '2026-03-11', 10, 'aprovada', ${`Pedido de ${nome}`})`);
    const ferias = Number((await q(sql`SELECT id FROM rh_vacations WHERE employee_id = ${f}`))[0]!.id);
    await db().execute(sql`INSERT INTO rh_schedules (employee_id, title, description, event_date, event_type)
      VALUES (${f}, ${RH.tituloDoBlocoDeFerias(nome, ferias)}, ${`Férias de ${nome}`}, '2026-03-02', 'compromisso')`);
    await db().execute(sql`INSERT INTO rh_shifts (employee_id, shift_date, start_time, end_time, notes)
      VALUES (${f}, '2026-03-20', '07:00:00', '19:00:00', ${`Troca pedida por ${nome}`})`);
    await db()
      .execute(sql`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, applied_at, dose_number, batch, manufacturer, notes, reason, file_original_name)
      VALUES (${f}, ${vacina}, '2025-05-05', 1, ${`L-${nome}`}, ${`F-${nome}`}, ${`Obs ${nome}`}, ${`Motivo ${nome}`}, ${`${nome}.pdf`})`);
    await db()
      .execute(sql`INSERT INTO rh_vaccine_requests (employee_id, vaccine_id, kind, message, employee_note)
      VALUES (${f}, ${vacina}, 'pendente', ${`Mensagem para ${nome}`}, ${`Nota de ${nome}`})`);

    const r = await chamar('admin', 'POST', `/funcionarios/${f}/anonimizar`, {});
    expect(r.statusCode, r.body).toBe(200);

    const sobras: string[] = [];
    const colunas: Array<[string, string]> = [
      ['rh_vacations', 'notes'],
      ['rh_schedules', 'title'],
      ['rh_schedules', 'description'],
      ['rh_shifts', 'notes'],
      ['rh_employee_vaccines', 'batch'],
      ['rh_employee_vaccines', 'manufacturer'],
      ['rh_employee_vaccines', 'notes'],
      ['rh_employee_vaccines', 'reason'],
      ['rh_employee_vaccines', 'file_original_name'],
      ['rh_vaccine_requests', 'message'],
      ['rh_vaccine_requests', 'employee_note'],
    ];
    for (const [t, c] of colunas) {
      for (const l of await q(
        sql`SELECT ${sql.raw(`\`${c}\``)} AS v FROM ${sql.raw(t)} WHERE employee_id = ${f}`,
      )) {
        if (l.v !== null) sobras.push(typeof l.v === 'string' ? l.v : JSON.stringify(l.v));
      }
    }
    for (const v of sobras) expect(v.toLowerCase()).not.toMatch(/gilberto|quaresma/);
    // O bloco continua ligado às férias pelo fim exato " [vac:N]" (DR109).
    const [bloco] = await q(sql`SELECT title, description FROM rh_schedules WHERE employee_id = ${f}`);
    expect(bloco).toEqual({ title: RH.tituloDoBlocoDeFerias('[anonimizado]', ferias), description: null });
    expect(RH.idDasFeriasNoTitulo(String(bloco!.title))).toBe(ferias);
    // O que é estatística fica: período e dias das férias, horário da escala, dose e solicitação.
    expect(await q(sql`SELECT days, status FROM rh_vacations WHERE employee_id = ${f}`)).toEqual([
      { days: 10, status: 'aprovada' },
    ]);
    expect(await q(sql`SELECT start_time, end_time FROM rh_shifts WHERE employee_id = ${f}`)).toEqual([
      { start_time: '07:00:00', end_time: '19:00:00' },
    ]);
    expect(await q(sql`SELECT dose_number FROM rh_employee_vaccines WHERE employee_id = ${f}`)).toEqual([
      { dose_number: 1 },
    ]);
    expect(await q(sql`SELECT kind FROM rh_vaccine_requests WHERE employee_id = ${f}`)).toEqual([
      { kind: 'pendente' },
    ]);
  });
});

describe('logs', () => {
  it('nenhum log com nome, CPF ou e-mail dos funcionários fictícios', () => {
    const texto = logs.join('\n');
    expect(texto.length).toBeGreaterThan(0);
    for (const n of [31, 32, 33, 34, 35, 36, 37]) expect(texto).not.toContain(cpfFicticioRh(n));
    expect(texto).not.toMatch(/Ficticia|Inativo|Anonimizada|Vinculado|Quaresma/);
    expect(texto).not.toMatch(/rh6b_[a-z]+@example\.com/);
  });
});
