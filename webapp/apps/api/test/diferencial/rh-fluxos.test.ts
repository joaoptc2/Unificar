/**
 * Fluxos do RH, parte (a), NOS DOIS LADOS (docs/porte-rh.md §7.2): o PHP de
 * verdade (php -S, porta da etapa) e o app novo (inject), com a mesma pessoa
 * e as mesmas entradas, no mesmo banco. Depois de cada gesto se comparam,
 * linha a linha, as gravações (menos ids, datas de gravação e o que é por
 * construção diferente: CPF, nome e e-mail de cada lado):
 *
 *  - departamento criado (rh_departments) e a auditoria;
 *  - cargo criado e editado (rh_job_positions) e a auditoria (correção das
 *    correções, fid1-02: a §7.2 dava o cargo por coberto sem caso nenhum);
 *  - funcionário cadastrado: rh_employees, o histórico de admissão
 *    (rh_employee_records), os vencimentos automáticos (rh_expirations), a
 *    conta de acesso (users, rh_user_profile, permission_grants, a senha
 *    inicial) e a auditoria (U2: só nomes de campos); o aviso, menos a senha
 *    inicial, que o app nunca mostra (decisão do dono, XR17);
 *  - salário (rh_salary_history) e a auditoria;
 *  - atestado: rh_medical_certificates, o status "afastado" com as datas, o
 *    histórico e a agenda de retorno — iguais menos o CID, que o PHP põe no
 *    histórico e na agenda e o app não (XR4, decisão do dono).
 *
 * Revisão 1 (porte-rh.md, "Revisão, rodada 1"):
 *  - fid1-01: cadastro e edição com e-mail de caractere raro
 *    (a&b@example.com, o'brien@example.com) aceitos e gravados iguais nos
 *    dois lados (o CampoEmail era o z.email() e recusava);
 *  - edição: a mesma linha, o mesmo histórico de alteração e a mesma auditoria;
 *  - seg1-02 (XR29): o atestado gravado pelo PHP, lido no app por quem só vê
 *    a ficha: o histórico e a impressão sem o CID.
 *
 * Interoperação: o funcionário cadastrado no PHP abre no app (ficha e
 * histórico) e o do app abre no PHP (a página do funcionário). Dados
 * fictícios (prefixo rh6f_, CPF 000.000.0XX-XX, e-mails @example.com).
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expandir, presetsDoModulo, RH } from '@unificar/shared';
import { senhaPadrao } from '../../src/modulos/rh/acessos';
import { conferirSenha, gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const M = RH.MENSAGENS_RH;
const P = 'rh6f_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const PHP_RH = 'index.php?m=rh&page=';

let amb: AmbienteTeste;
let php: ServidorPhp;
let pessoa: number;
let ts: Sessao;
let cliente: ClientePhp;
const db = () => amb.deps.banco.db;

type Linha = Record<string, unknown>;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}

/** CPF fictício válido 000.000.0NN-DV. */
function cpfFicticio(n: number): string {
  const base = `000000${String(n).padStart(3, '0')}`;
  const dv = (b: string) => {
    const soma = [...b].reduce((s, d, i) => s + Number(d) * (b.length + 1 - i), 0);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(base);
  return `${base}${d1}${dv(base + d1)}`;
}

/** A linha sem as colunas que se passam (ids, datas de gravação, identidade de cada lado). */
function sem(linha: Linha | undefined, fora: string[]): Linha {
  const r: Linha = {};
  for (const [k, v] of Object.entries(linha ?? {})) {
    if (['id', 'created_at', 'updated_at', ...fora].includes(k)) continue;
    r[k] = v instanceof Date ? v.toISOString() : v;
  }
  return r;
}

const ultimoAudit = async () => Number((await q(sql`SELECT COALESCE(MAX(id), 0) AS m FROM audit_log`))[0]!.m);
/** Auditoria da pessoa depois de `desde`, com os ids trocados por nomes (`ids`). */
async function auditoriaDesde(desde: number, ids: Record<string, number>) {
  const linhas = await q(
    sql`SELECT module, action, entity, CAST(entity_id AS CHAR) AS entity_id, CAST(details AS CHAR) AS details FROM audit_log WHERE id > ${desde} AND user_id = ${pessoa} ORDER BY id`,
  );
  const troca = (t: string) => {
    let s = t;
    for (const [nome, id] of Object.entries(ids)) s = s.replace(new RegExp(`\\b${id}\\b`, 'g'), `<${nome}>`);
    return s;
  };
  return linhas.map((l) => ({
    modulo: l.module,
    acao: l.action,
    entidade: l.entity,
    alvo: troca(typeof l.entity_id === 'string' ? l.entity_id : ''),
    detalhes: troca(typeof l.details === 'string' ? l.details : ''),
  }));
}

const avisoPhp = (r: { avisos: { texto: string }[] }) => r.avisos.map((a) => a.texto).join(' | ');

async function limparRh(): Promise<void> {
  const emps = (await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`)).map((l) =>
    Number(l.id),
  );
  if (emps.length) {
    const lista = sql.join(
      emps.map((e) => sql`${e}`),
      sql`, `,
    );
    const contas = (await q(sql`SELECT user_id FROM rh_user_profile WHERE employee_id IN (${lista})`)).map(
      (l) => Number(l.user_id),
    );
    for (const t of [
      'rh_medical_certificates',
      'rh_employee_records',
      'rh_salary_history',
      'rh_expirations',
      'rh_schedules',
      'rh_user_profile',
    ]) {
      await db().execute(sql`DELETE FROM ${sql.raw(t)} WHERE employee_id IN (${lista})`);
    }
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
    for (const c of contas) {
      await db().execute(
        sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${c}`,
      );
      await db().execute(sql`DELETE FROM users WHERE id = ${c} AND is_admin = 0`);
    }
  }
  await db().execute(sql`DELETE FROM rh_job_positions WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparRh();
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test');
  const hash = await gerarHashSenha(SENHA);
  pessoa = await criarUsuario(db(), {
    username: `${P}rh`,
    hash,
    nome: 'Pessoa do RH',
    email: `${P}rh@example.com`,
  });
  await conceder(db(), 'user', pessoa, 'rh', expandir('rh', presetsDoModulo('rh').rh!.chaves));
  await limparTentativas(amb.deps);
  ts = (await entrar(amb.app, `${P}rh`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(`${P}rh`, SENHA);
}, 90_000);

afterAll(async () => {
  await limparRh();
  if (pessoa) await db().execute(sql`DELETE FROM audit_log WHERE user_id = ${pessoa}`);
  await limparFixtures(db(), P);
  await php?.parar();
  await amb?.encerrar();
});

const app = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...comSessao(ts),
  });

let depto = 0;

describe('departamento', () => {
  it('criar: mesma linha, mesma auditoria, mesmo aviso', async () => {
    let desde = await ultimoAudit();
    const rp = await cliente.postar(`${PHP_RH}departments&action=store`, {
      name: `${P}Enfermagem PHP`,
      description: 'Setor fictício',
      active: '1',
    });
    const [dPhp] = await q(sql`SELECT * FROM rh_departments WHERE name = ${`${P}Enfermagem PHP`}`);
    const auditPhp = await auditoriaDesde(desde, { depto: Number(dPhp?.id) });
    desde = await ultimoAudit();
    const rt = await app('POST', '/config/departamentos', {
      name: `${P}Enfermagem App`,
      description: 'Setor fictício',
      active: '1',
    });
    expect(rt.statusCode, rt.body).toBe(200);
    const [dApp] = await q(sql`SELECT * FROM rh_departments WHERE name = ${`${P}Enfermagem App`}`);
    depto = Number(dApp?.id);
    expect(sem(dApp, ['name'])).toEqual(sem(dPhp, ['name']));
    expect(await auditoriaDesde(desde, { depto })).toEqual(auditPhp);
    expect(auditPhp.map((a) => a.acao)).toEqual(['create']);
    expect(rt.json().mensagem).toBe(avisoPhp(rp));
  });
});

describe('cargo', () => {
  it('criar e editar: mesma linha, mesma auditoria, mesmo aviso', async () => {
    // Criar, com o departamento ativo do caso anterior.
    let desde = await ultimoAudit();
    const rp = await cliente.postar(`${PHP_RH}positions&action=store`, {
      title: `${P}Técnico PHP`,
      department_id: String(depto),
      description: 'Cargo fictício',
      active: '1',
    });
    const [cPhp] = await q(sql`SELECT * FROM rh_job_positions WHERE title = ${`${P}Técnico PHP`}`);
    const idPhp = Number(cPhp?.id);
    const auditPhp = await auditoriaDesde(desde, { cargo: idPhp });
    desde = await ultimoAudit();
    const rt = await app('POST', '/config/cargos', {
      title: `${P}Técnico App`,
      department_id: String(depto),
      description: 'Cargo fictício',
      active: '1',
    });
    expect(rt.statusCode, rt.body).toBe(200);
    const [cApp] = await q(sql`SELECT * FROM rh_job_positions WHERE title = ${`${P}Técnico App`}`);
    const idApp = Number(cApp?.id);
    expect(cApp?.department_id).toBe(depto);
    expect(sem(cApp, ['title'])).toEqual(sem(cPhp, ['title']));
    expect(await auditoriaDesde(desde, { cargo: idApp })).toEqual(auditPhp);
    expect(auditPhp.map((a) => a.acao)).toEqual(['create']);
    expect(rt.json().mensagem).toBe(avisoPhp(rp));

    // Editar: sem departamento, outra descrição e desmarcado (o checkbox
    // desmarcado não vai no formulário do PHP).
    desde = await ultimoAudit();
    const rpE = await cliente.postar(`${PHP_RH}positions&action=update`, {
      id: String(idPhp),
      title: `${P}Técnico PHP editado`,
      department_id: '',
      description: 'Cargo fictício editado',
    });
    const [ePhp] = await q(sql`SELECT * FROM rh_job_positions WHERE id = ${idPhp}`);
    const auditPhpE = await auditoriaDesde(desde, { cargo: idPhp });
    desde = await ultimoAudit();
    const rtE = await app('PUT', `/config/cargos/${idApp}`, {
      title: `${P}Técnico App editado`,
      department_id: '',
      description: 'Cargo fictício editado',
    });
    expect(rtE.statusCode, rtE.body).toBe(200);
    const [eApp] = await q(sql`SELECT * FROM rh_job_positions WHERE id = ${idApp}`);
    expect(eApp).toMatchObject({ department_id: null, active: 0 });
    expect(sem(eApp, ['title'])).toEqual(sem(ePhp, ['title']));
    expect(await auditoriaDesde(desde, { cargo: idApp })).toEqual(auditPhpE);
    expect(auditPhpE.map((a) => a.acao)).toEqual(['update']);
    expect(rtE.json().mensagem).toBe(avisoPhp(rpE));
  });
});

describe('funcionário', () => {
  const campos = (n: number, lado: string) => ({
    full_name: `${P}Pessoa ${lado}`,
    cpf: cpfFicticio(n),
    birth_date: '1990-02-01',
    gender: 'F',
    phone: '(11) 3000-0000',
    email: `${P}${lado.toLowerCase()}@example.com`,
    address_street: 'Rua Fictícia',
    address_number: '10',
    address_complement: '',
    address_neighborhood: 'Centro',
    address_city: 'Cidade',
    address_state: 'SP',
    address_zip: '01001-000',
    job_position_id: '',
    department_id: String(depto),
    admission_date: '2021-03-01',
    contract_type: 'CLT',
    status: 'ativo',
    termination_date: '',
    leave_date: '',
    return_date: '',
    regional_council: 'COREN',
    council_number: '123456',
    council_expiry: '2027-05-31',
    aso_admissional_date: '2021-02-20',
    aso_next_date: '2027-02-20',
    notes: 'Observação fictícia',
  });

  let empPhp = 0;
  let empApp = 0;

  it('cadastrar: mesmas linhas (funcionário, histórico, vencimentos, conta, auditoria) e o aviso sem a senha', async () => {
    let desde = await ultimoAudit();
    const cPhp = campos(61, 'Php');
    const rp = await cliente.postar(`${PHP_RH}employees&action=store`, cPhp);
    const [ePhp] = await q(sql`SELECT * FROM rh_employees WHERE cpf = ${cPhp.cpf}`);
    expect(ePhp, avisoPhp(rp)).toBeDefined();
    empPhp = Number(ePhp!.id);
    const contaPhp = Number(
      (await q(sql`SELECT user_id FROM rh_user_profile WHERE employee_id = ${empPhp}`))[0]?.user_id,
    );
    const auditPhp = await auditoriaDesde(desde, { emp: empPhp, conta: contaPhp });

    desde = await ultimoAudit();
    const cApp = campos(62, 'App');
    const rt = await app('POST', '/funcionarios', cApp);
    expect(rt.statusCode, rt.body).toBe(200);
    empApp = Number(rt.json().id);
    const [eApp] = await q(sql`SELECT * FROM rh_employees WHERE id = ${empApp}`);
    const contaApp = Number(
      (await q(sql`SELECT user_id FROM rh_user_profile WHERE employee_id = ${empApp}`))[0]?.user_id,
    );
    const auditApp = await auditoriaDesde(desde, { emp: empApp, conta: contaApp });

    // O funcionário: tudo igual menos o que é de cada lado.
    expect(sem(eApp, ['full_name', 'cpf', 'email'])).toEqual(sem(ePhp, ['full_name', 'cpf', 'email']));

    // Histórico de admissão e vencimentos automáticos (ASO e conselho).
    const historico = async (e: number) =>
      (await q(sql`SELECT * FROM rh_employee_records WHERE employee_id = ${e} ORDER BY id`)).map((l) =>
        sem(l, ['employee_id']),
      );
    expect(await historico(empApp)).toEqual(await historico(empPhp));
    const vencimentos = async (e: number) =>
      (await q(sql`SELECT * FROM rh_expirations WHERE employee_id = ${e} ORDER BY type, id`)).map((l) =>
        sem(l, ['employee_id']),
      );
    const vPhp = await vencimentos(empPhp);
    expect(vPhp.length).toBeGreaterThanOrEqual(2);
    expect(await vencimentos(empApp)).toEqual(vPhp);

    // A conta de acesso: mesmas colunas, mesmo vínculo, mesmas permissões, mesma senha inicial.
    expect(contaPhp).toBeGreaterThan(0);
    expect(contaApp).toBeGreaterThan(0);
    const conta = async (u: number) => (await q(sql`SELECT * FROM users WHERE id = ${u}`))[0];
    const uPhp = await conta(contaPhp);
    const uApp = await conta(contaApp);
    const fora = ['name', 'username', 'email', 'password_hash', 'password_changed_at', 'last_login_at'];
    expect(sem(uApp, fora)).toEqual(sem(uPhp, fora));
    expect(uPhp!.username).toBe(cPhp.cpf);
    expect(uApp!.username).toBe(cApp.cpf);
    expect(uApp!.password_changed_at).not.toBeNull();
    expect(uPhp!.password_changed_at).not.toBeNull();
    const inicial = senhaPadrao({ birthDate: '1990-02-01', cpf: cApp.cpf });
    expect(await conferirSenha(inicial, String(uPhp!.password_hash))).toBe(true);
    expect(await conferirSenha(inicial, String(uApp!.password_hash))).toBe(true);
    const perfil = async (e: number) =>
      (await q(sql`SELECT department_id FROM rh_user_profile WHERE employee_id = ${e}`))[0];
    expect(await perfil(empApp)).toEqual(await perfil(empPhp));
    const permissoes = async (u: number) =>
      (
        await q(
          sql`SELECT module_slug, perm_key, allowed FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${u} ORDER BY module_slug, perm_key`,
        )
      ).map((l) => `${String(l.module_slug)}:${String(l.perm_key)}=${Number(l.allowed)}`);
    const pPhp = await permissoes(contaPhp);
    expect(pPhp.length).toBeGreaterThan(0);
    expect(await permissoes(contaApp)).toEqual(pPhp);

    // Auditoria: as mesmas linhas, na mesma ordem (U2: nomes de campos, nunca valores).
    expect(auditApp).toEqual(auditPhp);
    for (const a of auditApp) {
      expect(a.detalhes).not.toContain(cApp.cpf);
      expect(a.detalhes).not.toContain('@example.com');
      expect(a.detalhes).not.toContain(P);
    }

    // O aviso: o mesmo começo; o PHP mostra a senha inicial, o app nunca (XR17).
    expect(avisoPhp(rp)).toContain(inicial);
    expect(rt.body).not.toContain(inicial);
    expect(rt.json().mensagem.startsWith(M.cadastrado)).toBe(true);
    expect(avisoPhp(rp).startsWith(M.cadastrado)).toBe(true);
  });

  it('interoperação: o do PHP abre no app; o do app abre no PHP', async () => {
    const ficha = await app('GET', `/funcionarios/${empPhp}`);
    expect(ficha.statusCode, ficha.body).toBe(200);
    expect(ficha.body).toContain(`${P}Pessoa Php`);
    const pagina = await cliente.get(`${PHP_RH}employees&action=show&id=${empApp}`);
    expect(pagina.status).toBe(200);
    expect(pagina.corpo).toContain(`${P}Pessoa App`);
  });

  it('salário: mesma linha, mesma auditoria, mesmo aviso', async () => {
    let desde = await ultimoAudit();
    const rp = await cliente.postar(`${PHP_RH}salary_history&action=store`, {
      employee_id: String(empPhp),
      salary: '2.345,67',
      effective_date: '2026-01-01',
      reason: 'Reajuste fictício',
    });
    const [sPhp] = await q(sql`SELECT * FROM rh_salary_history WHERE employee_id = ${empPhp}`);
    const auditPhp = await auditoriaDesde(desde, { salario: Number(sPhp?.id) });
    desde = await ultimoAudit();
    const rt = await app('POST', `/funcionarios/${empApp}/salarios`, {
      employee_id: String(empApp),
      salary: '2.345,67',
      effective_date: '2026-01-01',
      reason: 'Reajuste fictício',
    });
    expect(rt.statusCode, rt.body).toBe(200);
    const [sApp] = await q(sql`SELECT * FROM rh_salary_history WHERE employee_id = ${empApp}`);
    expect(sem(sApp, ['employee_id'])).toEqual(sem(sPhp, ['employee_id']));
    expect(await auditoriaDesde(desde, { salario: Number(sApp?.id) })).toEqual(auditPhp);
    expect(rt.json().mensagem).toBe(avisoPhp(rp));
  });

  it('fid1-01 e edição: e-mail de caractere raro aceito nos dois lados; mesma linha, histórico e auditoria', async () => {
    // cadastro com a&b@example.com: o PHP aceita (FILTER_VALIDATE_EMAIL); o app também
    const cPhp = { ...campos(63, 'RaroPhp'), email: 'a&b.php@example.com' };
    const rp = await cliente.postar(`${PHP_RH}employees&action=store`, cPhp);
    const [ePhp] = await q(sql`SELECT * FROM rh_employees WHERE cpf = ${cPhp.cpf}`);
    expect(ePhp, avisoPhp(rp)).toBeDefined();
    const cApp = { ...campos(64, 'RaroApp'), email: 'a&b.app@example.com' };
    const rt = await app('POST', '/funcionarios', cApp);
    expect(rt.statusCode, rt.body).toBe(200);
    const idPhp = Number(ePhp!.id);
    const idApp = Number(rt.json().id);
    const [eApp] = await q(sql`SELECT * FROM rh_employees WHERE id = ${idApp}`);
    expect(ePhp!.email).toBe('a&b.php@example.com');
    expect(eApp!.email).toBe('a&b.app@example.com');
    const emailDaConta = async (e: number) =>
      (
        await q(
          sql`SELECT u.email FROM rh_user_profile p JOIN users u ON u.id = p.user_id WHERE p.employee_id = ${e}`,
        )
      )[0]?.email;
    expect(await emailDaConta(idPhp)).toBe('a&b.php@example.com');
    expect(await emailDaConta(idApp)).toBe('a&b.app@example.com');

    // edição: troca o e-mail (apóstrofo) e o telefone; mesma linha, mesmo histórico, mesma auditoria
    let desde = await ultimoAudit();
    const rpe = await cliente.postar(`${PHP_RH}employees&action=update`, {
      ...cPhp,
      id: String(idPhp),
      email: "o'brien.php@example.com",
      phone: '(11) 3000-0001',
    });
    const auditPhp = await auditoriaDesde(desde, { emp: idPhp });
    desde = await ultimoAudit();
    const rte = await app('PUT', `/funcionarios/${idApp}`, {
      ...cApp,
      email: "o'brien.app@example.com",
      phone: '(11) 3000-0001',
    });
    expect(rte.statusCode, rte.body).toBe(200);
    const auditApp = await auditoriaDesde(desde, { emp: idApp });
    const [ePhp2] = await q(sql`SELECT * FROM rh_employees WHERE id = ${idPhp}`);
    const [eApp2] = await q(sql`SELECT * FROM rh_employees WHERE id = ${idApp}`);
    expect(ePhp2!.email, avisoPhp(rpe)).toBe("o'brien.php@example.com");
    expect(eApp2!.email).toBe("o'brien.app@example.com");
    expect(sem(eApp2, ['full_name', 'cpf', 'email'])).toEqual(sem(ePhp2, ['full_name', 'cpf', 'email']));
    const alteracoes = async (e: number) =>
      (
        await q(
          sql`SELECT record_type, description FROM rh_employee_records WHERE employee_id = ${e} AND record_type = 'alteracao' ORDER BY id`,
        )
      ).map((l) =>
        `${String(l.record_type)}|${String(l.description)}`
          // XR20: o PHP grava "Departamento:  → 0" / "Cargo:  → 0" quando o campo vazio vira 0 no formulário
          .split('; ')
          .filter((parte) => !/^(Departamento|Cargo): {2}→ 0$/.test(parte.replace(/^alteracao\|/, '')))
          .join('; ')
          // cada lado tem o seu e-mail; o resto do texto tem de ser igual
          .replace(/\.(php|app)@example\.com/g, '.LADO@example.com'),
      );
    const hApp = await alteracoes(idApp);
    expect(hApp).toHaveLength(1);
    expect(hApp[0]).toContain("E-mail: a&b.LADO@example.com → o'brien.LADO@example.com");
    expect(hApp).toEqual(await alteracoes(idPhp));
    expect(auditApp).toEqual(auditPhp);
    expect(rte.json().mensagem.startsWith(M.atualizado)).toBe(true);
  });

  it('atestado: mesmas linhas menos o CID no histórico e na agenda (XR4)', async () => {
    const atestado = (emp: number) => ({
      employee_id: String(emp),
      issue_date: '2026-03-10',
      days: '3',
      cid: 'J11.1',
      doctor_name: 'Médico Fictício',
      doctor_crm: 'CRM 0000',
      notes: 'Nota fictícia',
    });
    const rp = await cliente.postar(`${PHP_RH}certificates&action=store`, atestado(empPhp));
    const rt = await app('POST', `/funcionarios/${empApp}/atestados`, atestado(empApp));
    expect(rt.statusCode, rt.body).toBe(200);
    expect(rt.json().mensagem).toBe(avisoPhp(rp));

    const cert = async (e: number) =>
      sem((await q(sql`SELECT * FROM rh_medical_certificates WHERE employee_id = ${e}`))[0], ['employee_id']);
    expect(await cert(empApp)).toEqual(await cert(empPhp));
    const situacao = async (e: number) =>
      (await q(sql`SELECT status, leave_date, return_date FROM rh_employees WHERE id = ${e}`))[0];
    expect(await situacao(empApp)).toEqual(await situacao(empPhp));
    expect((await situacao(empApp))!.status).toBe('afastado');

    const semCid = (t: unknown) => String(t).replace(' (CID J11.1)', '').replace(' — CID J11.1', '');
    const afastamento = async (e: number) =>
      (
        await q(
          sql`SELECT record_type, description, record_date FROM rh_employee_records WHERE employee_id = ${e} AND record_type = 'afastamento'`,
        )
      ).map((l) => ({ ...l, record_date: String(l.record_date), description: String(l.description) }));
    const hPhp = await afastamento(empPhp);
    const hApp = await afastamento(empApp);
    expect(hPhp).toHaveLength(1);
    expect(hPhp[0]!.description).toContain('J11.1');
    expect(hApp[0]!.description).not.toContain('J11.1');
    expect(hApp.map((l) => ({ ...l, description: semCid(l.description) }))).toEqual(
      hPhp.map((l) => ({ ...l, description: semCid(l.description) })),
    );
    const agenda = async (e: number) =>
      (
        await q(
          sql`SELECT title, description, event_date, event_type, color FROM rh_schedules WHERE employee_id = ${e} ORDER BY event_date, title, id`,
        )
      ).map((l) => ({ ...l, event_date: String(l.event_date), description: String(l.description) }));
    // A agenda inteira (a do cadastro e a do retorno): igual menos o CID no retorno.
    const aPhp = await agenda(empPhp);
    const aApp = await agenda(empApp);
    const retorno = (a: Linha[]) => a.filter((l) => l.title === 'Retorno de afastamento');
    expect(retorno(aPhp)).toHaveLength(1);
    expect(retorno(aPhp)[0]!.description).toContain('J11.1');
    expect(retorno(aApp)[0]!.description).not.toContain('J11.1');
    for (const l of aApp) expect(String(l.description)).not.toContain('J11.1');
    expect(aApp.map((l) => ({ ...l, description: semCid(l.description) }))).toEqual(
      aPhp.map((l) => ({ ...l, description: semCid(l.description) })),
    );
  });
  it('seg1-02 (XR29): o atestado gravado pelo PHP, lido no app por quem só vê a ficha, sem o CID', async () => {
    // o atestado do PHP do teste anterior está no histórico do empPhp com " (CID J11.1)"
    const [h] = await q(
      sql`SELECT description FROM rh_employee_records WHERE employee_id = ${empPhp} AND record_type = 'afastamento'`,
    );
    expect(String(h?.description)).toContain('(CID J11.1)');
    const login = `${P}soficha`;
    const leitor = await criarUsuario(db(), {
      username: login,
      hash: await gerarHashSenha(SENHA),
      nome: 'Só a ficha',
      email: `${login}@example.com`,
    });
    await conceder(db(), 'user', leitor, 'rh', ['employees.view']);
    await limparTentativas(amb.deps);
    const sessao = (await entrar(amb.app, login, SENHA)).sessao!;
    for (const url of [`/funcionarios/${empPhp}`, `/funcionarios/${empPhp}/impressao`]) {
      const r = await amb.app.inject({ method: 'GET', url: `${RHAPI}${url}`, ...comSessao(sessao) });
      expect(r.statusCode, url).toBe(200);
      expect(r.body, url).not.toContain('J11.1');
      expect(r.body, url).toContain(String(h?.description).replace(' (CID J11.1)', ''));
    }
  });
});

// ---------------------------------------------------------------------------
// Revisão 2 (porte-rh.md, "Revisão, rodada 2"): o CSV de quem não tem cargo
// nem departamento (fid2-01) e a busca "0" (fid2-02), nos dois lados.
describe('revisão 2: CSV sem cargo/departamento e busca "0" iguais ao PHP', () => {
  it("fid2-01: a linha sem cargo nem departamento sai igual nos dois CSVs (o '-' sem aspa)", async () => {
    await db().execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, admission_date, contract_type, status)
      VALUES (${`${P}SemCargoCsv`}, ${cpfFicticio(91)}, '1990-02-01', 'O', ${`${P}csv91@example.com`},
              '2020-01-01', 'CLT', 'ativo')`);
    const php = await cliente.baixar(`${PHP_RH}employees&action=export`);
    expect(php.status).toBe(200);
    const deLinhas = (texto: string) =>
      texto.split(/\r?\n/).find((l) => l.replace(/^\uFEFF/, '').startsWith(`${P}SemCargoCsv;`));
    const linhaPhp = deLinhas(php.bytes.toString('utf8'));
    const csvApp = await app('GET', '/funcionarios/exportar.csv');
    expect(csvApp.statusCode).toBe(200);
    const linhaApp = deLinhas(csvApp.body);
    expect(linhaPhp, 'linha no CSV do PHP').toBeDefined();
    expect(linhaApp).toBe(linhaPhp);
    expect(linhaApp!.split(';').slice(6, 8)).toEqual(['-', '-']);
  });

  it('fid2-02: a busca "0" traz o mesmo total no PHP e no app, igual ao sem busca', async () => {
    const totalPhp = async (extra: string) => {
      const corpo = (await cliente.get(`${PHP_RH}employees${extra}`)).corpo;
      return Number(/(\d+) funcionário\(s\) encontrado\(s\)/.exec(corpo)?.[1] ?? -1);
    };
    const totalApp = async (extra: string) =>
      (await app('GET', `/funcionarios${extra}`)).json<RH.ListaFuncionariosResposta>().paginacao.total;
    const semBuscaPhp = await totalPhp('');
    expect(semBuscaPhp).toBeGreaterThan(0);
    expect(await totalPhp('&search=0')).toBe(semBuscaPhp);
    expect(await totalApp('?busca=0')).toBe(semBuscaPhp);
    expect(await totalApp('')).toBe(semBuscaPhp);
  });
});
