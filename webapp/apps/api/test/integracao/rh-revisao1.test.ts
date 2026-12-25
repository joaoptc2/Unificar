/**
 * Revisão 1 da etapa 6a (docs/porte-rh.md, "Revisão, rodada 1"): uma
 * regressão por achado do servidor, cada uma falhando no código de antes.
 *
 *  - seg1-01 (DR19): vincular ou ganhar pelo CPF só a conta comum; a que tem
 *    permissão além do perfil de funcionário pede employee_access.manage e
 *    confirmação; redefinir recusa a conta com permissão que quem age não tem
 *    e nunca reativa a conta desativada (cenários A, A2 e A3);
 *  - seg1-02 (XR29): o CID gravado pelo PHP no histórico some da ficha e da
 *    impressão para quem só vê a ficha; a migração do dia D limpa as linhas;
 *  - seg1-03 (XR30): a anonimização zera a conta vinculada inteira e apaga o
 *    avatar depois do COMMIT;
 *  - seg1-04 (XR31): anonimizado não é editado, não tem senha redefinida nem
 *    conta reativada;
 *  - seg1-05/carga1-02/carga1-03 (XR32): criar para todos audita cada conta,
 *    conta a falha de um sem parar, corta o nome em 150 e tem trava própria;
 *  - seg1-06 (XR33): o login igual ao CPF sai mascarado na aba de acessos;
 *  - web1-04 (XR35): a prévia do reenvio sem o login, com propriaConta;
 *  - fid1-03 (XR34) e fid1-04: busca literal e o filtro de situação como o PHP;
 *  - carga1-01 (XR36): o CSV com vagas (429 da mesma pessoa, 503 lotado) e
 *    a medição de 60 pedidos simultâneos;
 *  - carga1-05 (DR20): o comando do servidor do reenvio acima de 800.
 *
 * Dados fictícios: nomes com o prefixo rh6r_, CPF no padrão 000.000.0XX-XX,
 * e-mails @example.com; pastas de arquivo temporárias.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expandir, presetsDoModulo, RH } from '@unificar/shared';
import { dividirSql } from '../../src/admin/migracoes';
import { gravadorDaApi } from '../../src/nucleo/contas';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { reenviarPelaLinhaDeComando } from '../../src/rhSenhasReenviar';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';

const P = 'rh6r_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const MIGRACAO_CID = new URL(
  '../../../../packages/db/migracoes-do-d/001_rh_cid_fora_do_historico_e_da_agenda.sql',
  import.meta.url,
);

type Quem = 'admin' | 'rh' | 'editor' | 'soFicha';
const sessoes = {} as Record<Quem, Sessao>;
const ids = {} as Record<Quem, number>;
let amb: AmbienteTeste;
let pasta = '';
const db = () => amb.deps.banco.db;

type Linha = Record<string, unknown>;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}

/** CPF fictício válido 000.000.0NN-DV (n de 1 a 99). */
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

async function inserirFuncionario(
  nome: string,
  n: number,
  extra: Partial<Record<string, string | number | null>> = {},
): Promise<number> {
  const campos: Record<string, string | number | null> = {
    full_name: `${P}${nome}`,
    cpf: cpfFicticio(n),
    birth_date: '1990-02-01',
    gender: 'O',
    email: `${P}${nome.toLowerCase().replace(/[^a-z0-9]/g, '')}@example.com`,
    admission_date: '2020-01-01',
    contract_type: 'CLT',
    status: 'ativo',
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
  return Number(l?.id);
}

async function vincularDireto(funcionario: number, conta: number): Promise<void> {
  await db().execute(
    sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${conta}, ${funcionario})
        ON DUPLICATE KEY UPDATE employee_id = VALUES(employee_id)`,
  );
}

async function limparRh(): Promise<void> {
  const emps = (
    await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`} OR cpf LIKE 'ANON%'`)
  ).map((l) => Number(l.id));
  if (emps.length) {
    const lista = sql.join(
      emps.map((e) => sql`${e}`),
      sql`, `,
    );
    for (const t of [
      'rh_employee_documents',
      'rh_medical_certificates',
      'rh_employee_records',
      'rh_salary_history',
      'rh_employee_scores',
      'rh_employee_compliments',
      'rh_training_records',
      'rh_warnings',
      'rh_employee_dependents',
      'rh_digital_signatures',
      'rh_expirations',
      'rh_schedules',
      'rh_user_profile',
    ]) {
      await db().execute(sql`DELETE FROM ${sql.raw(t)} WHERE employee_id IN (${lista})`);
    }
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await db().execute(
    sql`DELETE FROM rh_user_profile WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`} OR username LIKE '000000%' OR username LIKE 'anon\\_%')`,
  );
  await db().execute(sql`DELETE FROM users WHERE username LIKE '000000%' OR username LIKE 'anon\\_%'`);
  await db().execute(sql`DROP TRIGGER IF EXISTS rh6r_falha_conta`);
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6r-'));
  mkdirSync(join(pasta, 'uploads', 'avatars'), { recursive: true });
  amb = await montarAmbiente({
    extra: {
      UPLOADS_DIR: join(pasta, 'uploads'),
      STORAGE_DIR: join(pasta, 'storage'),
      RH_CSV_POR_PESSOA: '1',
      RH_CSV_SIMULTANEOS: '2',
      RH_CSV_FILA: '2',
      RH_CSV_ESPERA_MS: '300',
    },
  });
  await limparRh();
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  const presets = presetsDoModulo('rh');
  const chaves: Record<Exclude<Quem, 'admin'>, string[]> = {
    rh: expandir('rh', presets.rh!.chaves),
    editor: ['employees.view', 'employees.edit'],
    soFicha: ['employees.view'],
  };
  for (const quem of ['admin', 'rh', 'editor', 'soFicha'] as Quem[]) {
    const login = `${P}${quem}`;
    ids[quem] = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
      admin: quem === 'admin',
    });
    if (quem !== 'admin') await conceder(db(), 'user', ids[quem], 'rh', chaves[quem]);
    await limparTentativas(amb.deps);
    sessoes[quem] = (await entrar(amb.app, login, SENHA)).sessao!;
  }
}, 120_000);

afterAll(async () => {
  await limparRh();
  await db().execute(sql`DELETE FROM audit_log WHERE module = 'rh'`);
  await limparFixtures(db(), P);
  await amb?.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});

const chamar = (quem: Quem, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...comSessao(sessoes[quem]),
  });

async function conta(id: number): Promise<Linha> {
  const [u] = await q(sql`SELECT * FROM users WHERE id = ${id}`);
  return u ?? {};
}

async function vinculoDe(funcionario: number): Promise<number | null> {
  const [l] = await q(sql`SELECT user_id FROM rh_user_profile WHERE employee_id = ${funcionario}`);
  return l ? Number(l.user_id) : null;
}

// ---------------------------------------------------------------------------
describe('seg1-01 (DR19): vincular, CPF e redefinir só com a conta comum ou com quem pode', () => {
  it('A: a conta com permissão além do perfil não aparece para quem não gerencia; 403 sem gerência, 409 sem confirmação', async () => {
    const hash = await gerarHashSenha('Outra@Senha9');
    const comum = await criarUsuario(db(), {
      username: `${P}comum`,
      hash,
      nome: 'Conta Comum',
      email: `${P}comum@example.com`,
    });
    const forte = await criarUsuario(db(), {
      username: `${P}forte`,
      hash,
      nome: 'Conta Forte',
      email: `${P}forte@example.com`,
    });
    await conceder(db(), 'user', forte, 'rh', ['employees.delete']);
    const deGrupo = await criarUsuario(db(), {
      username: `${P}grupo`,
      hash,
      nome: 'Conta Grupo',
      email: `${P}grupo@example.com`,
    });
    await adicionarAoGrupo(db(), await criarGrupo(db(), `${P}grupo`), deGrupo);
    const f1 = await inserirFuncionario('VincularA', 70);
    const f2 = await inserirFuncionario('VincularB', 71);

    const doEditor = (
      await chamar('editor', 'GET', `/funcionarios/${f1}/acesso/contas-livres`)
    ).json<RH.ContasLivres>();
    expect(doEditor.podeConfirmar).toBe(false);
    const idsEditor = doEditor.contas.map((c) => c.id);
    expect(idsEditor).toContain(comum);
    expect(idsEditor).not.toContain(forte);
    expect(idsEditor).not.toContain(deGrupo);
    const doRh = (
      await chamar('rh', 'GET', `/funcionarios/${f1}/acesso/contas-livres`)
    ).json<RH.ContasLivres>();
    expect(doRh.podeConfirmar).toBe(true);
    expect(doRh.contas.find((c) => c.id === forte)?.exigeConfirmacao).toBe(true);
    expect(doRh.contas.find((c) => c.id === deGrupo)?.exigeConfirmacao).toBe(true);
    expect(doRh.contas.find((c) => c.id === comum)?.exigeConfirmacao).toBe(false);

    // quem só edita a ficha não toma a conta forte
    const r403 = await chamar('editor', 'POST', `/funcionarios/${f1}/acesso/vincular`, {
      user_id: String(forte),
    });
    expect(r403.statusCode, r403.body).toBe(403);
    expect(await vinculoDe(f1)).toBeNull();
    // quem gerencia precisa confirmar
    const r409 = await chamar('rh', 'POST', `/funcionarios/${f1}/acesso/vincular`, {
      user_id: String(forte),
    });
    expect(r409.statusCode).toBe(409);
    expect(r409.json()).toMatchObject({ exigeConfirmacao: true });
    expect(await vinculoDe(f1)).toBeNull();
    const ok = await chamar('rh', 'POST', `/funcionarios/${f1}/acesso/vincular`, {
      user_id: String(forte),
      confirmar: true,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(await vinculoDe(f1)).toBe(forte);
    const [a] = await q(
      sql`SELECT details FROM audit_log WHERE action = 'employee_access.link' AND entity_id = ${String(forte)} ORDER BY id DESC LIMIT 1`,
    );
    expect(String(a?.details)).toContain('"confirmado":true');
    // a conta comum continua livre para quem só edita
    const comumOk = await chamar('editor', 'POST', `/funcionarios/${f2}/acesso/vincular`, {
      user_id: String(comum),
    });
    expect(comumOk.statusCode, comumOk.body).toBe(200);
    expect(await vinculoDe(f2)).toBe(comum);
  });

  it('A2: pelo CPF, a conta com permissões ou desativada não é vinculada nem tem a senha trocada', async () => {
    const hash = await gerarHashSenha('Outra@Senha9');
    const f3 = await inserirFuncionario('CpfForte', 72);
    const forte = await criarUsuario(db(), {
      username: cpfFicticio(72),
      hash,
      nome: 'Conta CPF',
      email: `${P}cpf72@example.com`,
    });
    await conceder(db(), 'user', forte, 'rh', ['employees.delete']);
    const r = await chamar('rh', 'POST', `/funcionarios/${f3}/acesso`, {});
    expect(r.statusCode).toBe(422);
    expect(r.body).toContain(RH.MENSAGENS_RH.acessoVinculoRecusadoPermissoes(cpfFicticio(72)).slice(0, 30));
    expect(await vinculoDe(f3)).toBeNull();
    expect((await conta(forte)).password_hash).toBe(hash);
    const [a] = await q(
      sql`SELECT details FROM audit_log WHERE action = 'employee_access.link_refused' AND entity_id = ${String(forte)} ORDER BY id DESC LIMIT 1`,
    );
    expect(String(a?.details)).toContain('conta_com_permissoes');

    const f4 = await inserirFuncionario('CpfInativa', 73);
    const inativa = await criarUsuario(db(), {
      username: cpfFicticio(73),
      hash,
      nome: 'Conta Inativa',
      ativo: false,
      email: `${P}x1@example.com`,
    });
    const r2 = await chamar('rh', 'POST', `/funcionarios/${f4}/acesso`, {});
    expect(r2.statusCode).toBe(422);
    expect(await vinculoDe(f4)).toBeNull();
    expect(Number((await conta(inativa)).active)).toBe(0);
    const [b] = await q(
      sql`SELECT details FROM audit_log WHERE action = 'employee_access.link_refused' AND entity_id = ${String(inativa)} ORDER BY id DESC LIMIT 1`,
    );
    expect(String(b?.details)).toContain('conta_inativa');
  });

  it('A3: redefinir recusa a conta com permissão que quem age não tem; a conta desativada continua desativada', async () => {
    const hash = await gerarHashSenha('Outra@Senha9');
    const f5 = await inserirFuncionario('RedefForte', 74);
    const forte = await criarUsuario(db(), {
      username: cpfFicticio(74),
      hash,
      nome: 'Conta Forte 2',
      email: `${P}x2@example.com`,
    });
    await conceder(db(), 'user', forte, 'rh', ['employees.delete']);
    await vincularDireto(f5, forte);
    const r = await chamar('editor', 'POST', `/funcionarios/${f5}/acesso/redefinir`, {});
    expect(r.statusCode, r.body).toBe(403);
    expect((await conta(forte)).password_hash).toBe(hash);
    // quem tem a permissão (o preset rh tem employees.*) redefine
    expect((await chamar('rh', 'POST', `/funcionarios/${f5}/acesso/redefinir`, {})).statusCode).toBe(200);
    expect((await conta(forte)).password_hash).not.toBe(hash);

    const f6 = await inserirFuncionario('RedefInativa', 75);
    const inativa = await criarUsuario(db(), {
      username: cpfFicticio(75),
      hash,
      nome: 'Conta Bloqueada',
      ativo: false,
      email: `${P}x3@example.com`,
    });
    await vincularDireto(f6, inativa);
    const r2 = await chamar('rh', 'POST', `/funcionarios/${f6}/acesso/redefinir`, {});
    expect(r2.statusCode, r2.body).toBe(200);
    const depois = await conta(inativa);
    expect(Number(depois.active)).toBe(0);
    expect(depois.password_hash).not.toBe(hash);
    const r3 = await chamar('rh', 'POST', `/config/acessos/${f6}/redefinir`, {});
    expect(r3.statusCode).toBe(200);
    expect(Number((await conta(inativa)).active)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
const REGISTRO_PHP = (cid: string) =>
  `Afastado por atestado médico de 3 dia(s) (CID ${cid}). Retorno previsto: 05/01/2026.`;

describe('seg1-02 (XR29): o CID gravado pelo PHP fora do histórico e da impressão', () => {
  it('quem só vê a ficha não lê o CID no histórico nem na impressão; o resto do texto fica', async () => {
    const f = await inserirFuncionario('CidPhp', 76);
    await db().execute(
      sql`INSERT INTO rh_employee_records (employee_id, record_type, description, record_date)
          VALUES (${f}, 'afastamento', ${REGISTRO_PHP('F32.1 (episódio)\nlinha')}, '2026-01-02'),
                 (${f}, 'alteracao', 'Texto livre com (CID Z99) que não é do atestado.', '2026-01-03')`,
    );
    const ficha = await chamar('soFicha', 'GET', `/funcionarios/${f}`);
    expect(ficha.statusCode).toBe(200);
    const hist = ficha.json<RH.FichaResposta>().historico;
    const afast = hist.find((h) => h.tipo === 'afastamento');
    expect(afast?.descricao).toBe('Afastado por atestado médico de 3 dia(s). Retorno previsto: 05/01/2026.');
    expect(ficha.body).not.toContain('F32.1');
    // o texto que não é do atestado não é mexido
    expect(hist.find((h) => h.tipo === 'alteracao')?.descricao).toContain('(CID Z99)');
    const impressao = await chamar('soFicha', 'GET', `/funcionarios/${f}/impressao`);
    expect(impressao.statusCode).toBe(200);
    expect(impressao.body).not.toContain('F32.1');
    expect(impressao.body).toContain(
      'Afastado por atestado médico de 3 dia(s). Retorno previsto: 05/01/2026.',
    );
  });

  it('a migração do dia D tira o CID das duas tabelas, só nas linhas do atestado, e pode rodar de novo', async () => {
    const f = await inserirFuncionario('CidMigracao', 77);
    await db().execute(
      sql`INSERT INTO rh_employee_records (employee_id, record_type, description, record_date) VALUES
          (${f}, 'afastamento', ${REGISTRO_PHP('A00')}, '2026-01-02'),
          (${f}, 'afastamento', ${REGISTRO_PHP('B01 (obs) )x')}, '2026-01-02'),
          (${f}, 'afastamento', ${REGISTRO_PHP('C02\ncom quebra')}, '2026-01-02'),
          (${f}, 'afastamento', 'Afastado por atestado médico de 2 dia(s). Retorno previsto: 01/01/2026.', '2026-01-02'),
          (${f}, 'alteracao', ${REGISTRO_PHP('D03')}, '2026-01-02')`,
    );
    await db().execute(
      sql`INSERT INTO rh_schedules (employee_id, title, description, event_date) VALUES
          (${f}, 'Retorno de afastamento', 'Fim previsto do atestado médico (3 dia(s)) — CID E04 (x)', '2026-01-05'),
          (${f}, 'Retorno de afastamento', 'Fim previsto do atestado médico (1 dia(s))', '2026-01-05'),
          (${f}, 'Outro evento', 'Fim previsto do atestado médico (3 dia(s)) — CID F05', '2026-01-05')`,
    );
    const comandos = dividirSql(readFileSync(MIGRACAO_CID, 'utf8'));
    expect(comandos).toHaveLength(2);
    const inicio = performance.now();
    for (const c of comandos) await db().execute(sql.raw(c));
    const ms = performance.now() - inicio;
    const reg = (
      await q(
        sql`SELECT record_type, description FROM rh_employee_records WHERE employee_id = ${f} ORDER BY id`,
      )
    ).map((l) => `${String(l.record_type)}|${String(l.description)}`);
    const limpo = 'Afastado por atestado médico de 3 dia(s). Retorno previsto: 05/01/2026.';
    expect(reg).toEqual([
      `afastamento|${limpo}`,
      `afastamento|${limpo}`,
      `afastamento|${limpo}`,
      'afastamento|Afastado por atestado médico de 2 dia(s). Retorno previsto: 01/01/2026.',
      `alteracao|${REGISTRO_PHP('D03')}`,
    ]);
    const ag = (
      await q(sql`SELECT title, description FROM rh_schedules WHERE employee_id = ${f} ORDER BY id`)
    ).map((l) => `${String(l.title)}|${String(l.description)}`);
    expect(ag).toEqual([
      'Retorno de afastamento|Fim previsto do atestado médico (3 dia(s))',
      'Retorno de afastamento|Fim previsto do atestado médico (1 dia(s))',
      'Outro evento|Fim previsto do atestado médico (3 dia(s)) — CID F05',
    ]);
    // de novo: nada muda
    for (const c of comandos) await db().execute(sql.raw(c));
    expect(
      (await q(sql`SELECT description FROM rh_employee_records WHERE employee_id = ${f} ORDER BY id`)).map(
        (l) => l.description,
      ),
    ).toEqual(reg.map((r) => r.slice(r.indexOf('|') + 1)));
    expect(ms).toBeLessThan(5000);
  });
});

// ---------------------------------------------------------------------------
describe('seg1-03 (XR30): a anonimização zera a conta vinculada inteira', () => {
  it('telefone, avatar (e o arquivo), cargo, setor, 2FA e senha saem; o avatar de outra conta fica', async () => {
    const f = await inserirFuncionario('AnonPerfil', 78, { status: 'desligado' });
    const u = await criarUsuario(db(), {
      username: cpfFicticio(78),
      hash: await gerarHashSenha('Outra@Senha9'),
      nome: 'Pessoa Anon',
      email: `${P}anon78@example.com`,
      segredo2fa: 'JBSWY3DPEHPK3PXP',
    });
    const outro = await criarUsuario(db(), {
      username: `${P}outroavatar`,
      hash: null,
      nome: 'Outra',
      email: `${P}outro@example.com`,
    });
    const arquivo = join(pasta, 'uploads', 'avatars', 'rh6r-anon.png');
    const compartilhado = join(pasta, 'uploads', 'avatars', 'rh6r-comum.png');
    writeFileSync(arquivo, 'x');
    writeFileSync(compartilhado, 'x');
    await db().execute(
      sql`UPDATE users SET phone = '(11) 90000-0001', avatar = 'uploads/avatars/rh6r-anon.png', job_title = 'Cargo Pessoal',
                           sector = 'Setor Pessoal', moodle_user_id = 77, auth_source = 'moodle' WHERE id = ${u}`,
    );
    await db().execute(sql`UPDATE users SET avatar = '/uploads/avatars/rh6r-comum.png' WHERE id = ${outro}`);
    await vincularDireto(f, u);
    const r = await chamar('rh', 'POST', `/funcionarios/${f}/anonimizar`, {});
    expect(r.statusCode, r.body).toBe(200);
    const depois = await conta(u);
    expect(depois).toMatchObject({
      phone: null,
      avatar: null,
      job_title: null,
      sector: null,
      two_factor_secret: null,
      password_hash: null,
      moodle_user_id: null,
      auth_source: 'local',
    });
    expect(Number(depois.two_factor_enabled)).toBe(0);
    expect(Number(depois.active)).toBe(0);
    expect(existsSync(arquivo)).toBe(false);
    expect(existsSync(compartilhado)).toBe(true);
    // atacante: nenhuma marca da pessoa sobra em users
    for (const marca of [
      '(11) 90000-0001',
      'Cargo Pessoal',
      'Setor Pessoal',
      'JBSWY3DPEHPK3PXP',
      'rh6r-anon.png',
    ]) {
      const [l] = await q(
        sql`SELECT COUNT(*) AS n FROM users WHERE CONCAT_WS('|', phone, avatar, job_title, sector, two_factor_secret, name, email, username) LIKE ${`%${marca}%`}`,
      );
      expect(Number(l?.n), marca).toBe(0);
    }
  });
});

// ---------------------------------------------------------------------------
describe('seg1-04 (XR31): anonimizado não volta', () => {
  it('editar para ativo é 409 e a conta continua desativada e sem senha', async () => {
    const f = await inserirFuncionario('AnonEdit', 79, { status: 'desligado' });
    const u = await criarUsuario(db(), {
      username: cpfFicticio(79),
      hash: await gerarHashSenha('Outra@Senha9'),
      nome: 'Pessoa',
      email: `${P}x4@example.com`,
    });
    await vincularDireto(f, u);
    expect((await chamar('rh', 'POST', `/funcionarios/${f}/anonimizar`, {})).statusCode).toBe(200);
    const corpo = multipart({
      full_name: `${P}Volta`,
      cpf: cpfFicticio(79),
      birth_date: '01/02/1990',
      gender: 'F',
      email: `${P}volta@example.com`,
      admission_date: '2021-03-01',
      contract_type: 'CLT',
      status: 'ativo',
    });
    const r = await amb.app.inject({
      method: 'PUT',
      url: `${RHAPI}/funcionarios/${f}`,
      payload: corpo.payload,
      cookies: comSessao(sessoes.rh).cookies,
      headers: { ...comSessao(sessoes.rh).headers, ...corpo.headers },
    });
    expect(r.statusCode, r.body).toBe(409);
    const [e] = await q(sql`SELECT status, full_name FROM rh_employees WHERE id = ${f}`);
    expect(e?.status).toBe('desligado');
    const c = await conta(u);
    expect(Number(c.active)).toBe(0);
    expect(c.password_hash).toBeNull();
  });

  it('as duas rotas de redefinir, o vínculo e o acesso recusam; a senha 01011900 nunca é gravada', async () => {
    const f = await inserirFuncionario('AnonRedef', 80, { status: 'desligado' });
    const u = await criarUsuario(db(), {
      username: cpfFicticio(80),
      hash: await gerarHashSenha('Outra@Senha9'),
      nome: 'Pessoa',
      email: `${P}x5@example.com`,
    });
    await vincularDireto(f, u);
    expect((await chamar('rh', 'POST', `/funcionarios/${f}/anonimizar`, {})).statusCode).toBe(200);
    expect((await chamar('rh', 'POST', `/funcionarios/${f}/acesso/redefinir`, {})).statusCode).toBe(409);
    expect((await chamar('rh', 'POST', `/config/acessos/${f}/redefinir`, {})).statusCode).toBe(409);
    const livre = await criarUsuario(db(), {
      username: `${P}livreanon`,
      hash: null,
      nome: 'Livre',
      email: `${P}livre@example.com`,
    });
    expect(
      (await chamar('rh', 'POST', `/funcionarios/${f}/acesso/vincular`, { user_id: String(livre) }))
        .statusCode,
    ).toBe(409);
    expect((await chamar('rh', 'POST', `/funcionarios/${f}/acesso`, {})).statusCode).toBe(422);
    const c = await conta(u);
    expect(Number(c.active)).toBe(0);
    expect(c.password_hash).toBeNull();
  });
});

// ---------------------------------------------------------------------------
describe('seg1-05/carga1-02/carga1-03 (XR32): criar para todos', () => {
  it('nome de 180 caracteres, uma falha no meio: as outras contas saem, cada uma auditada, e o resumo também', async () => {
    const longo = `Nome ${'Muito'.repeat(35)}`.slice(0, 176);
    const fLongo = await inserirFuncionario(longo, 81, { email: `${P}longo@example.com` });
    const fFalha = await inserirFuncionario('CriarFalha', 82);
    const fBom = await inserirFuncionario('CriarBom', 83);
    // um gatilho faz o INSERT da conta deste CPF falhar (erro do banco no meio do laço)
    await db().execute(
      sql.raw(`CREATE TRIGGER rh6r_falha_conta BEFORE INSERT ON users FOR EACH ROW
               BEGIN IF NEW.username = '${cpfFicticio(82)}' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falha de teste'; END IF; END`),
    );
    try {
      const antes = Number((await q(sql`SELECT COALESCE(MAX(id), 0) AS m FROM audit_log`))[0]?.m);
      const r = await chamar('rh', 'POST', '/config/acessos/criar-todos', {});
      expect(r.statusCode, r.body).toBe(200);
      const res = r.json<{ resultado: RH.ResultadoCriarTodos }>().resultado;
      expect(res.falhas).toBeGreaterThanOrEqual(1);
      expect(res.criados).toBeGreaterThanOrEqual(2);
      const longoConta = await vinculoDe(fLongo);
      expect(longoConta).not.toBeNull();
      expect([...String((await conta(longoConta!)).name)].length).toBe(150);
      expect(await vinculoDe(fFalha)).toBeNull();
      const bom = await vinculoDe(fBom);
      expect(bom).not.toBeNull();
      const auditadas = (
        await q(
          sql`SELECT entity_id FROM audit_log WHERE id > ${antes} AND action = 'employee_access.create'`,
        )
      ).map((l) => Number(l.entity_id));
      expect(auditadas).toEqual(expect.arrayContaining([longoConta, bom]));
      const [resumo] = await q(
        sql`SELECT details FROM audit_log WHERE id > ${antes} AND action = 'employee_access.create_all' ORDER BY id DESC LIMIT 1`,
      );
      expect(JSON.parse(String(resumo?.details))).toMatchObject({ new: { errors: res.falhas } });
    } finally {
      await db().execute(sql`DROP TRIGGER IF EXISTS rh6r_falha_conta`);
    }
  });

  it('com outro "criar para todos" em andamento, 409 sem tocar em nada', async () => {
    const f = await inserirFuncionario('CriarTrava', 84);
    const conexao = await amb.deps.banco.pool.getConnection();
    try {
      await conexao.query("SELECT GET_LOCK(CONCAT('unificar.rh_criar_acessos.', MD5(DATABASE())), 0)");
      const r = await chamar('rh', 'POST', '/config/acessos/criar-todos', {});
      expect(r.statusCode).toBe(409);
      expect(r.body).toContain(RH.MENSAGENS_RH.criarTodosEmAndamento);
      expect(await vinculoDe(f)).toBeNull();
    } finally {
      await conexao.query("SELECT RELEASE_LOCK(CONCAT('unificar.rh_criar_acessos.', MD5(DATABASE())))");
      conexao.release();
    }
  });
});

// ---------------------------------------------------------------------------
describe('seg1-06 (XR33) e web1-04 (XR35): o CPF fora da aba de acessos e da prévia', () => {
  it('o login igual ao CPF sai mascarado; a prévia não traz login e marca a própria conta', async () => {
    const f = await inserirFuncionario('Mascara', 85);
    const u = await criarUsuario(db(), {
      username: cpfFicticio(85),
      hash: '$2y$10$abcdefghijklmnopqrstuuJ8l1Xg3Vh7m9Q2QmQd0x0n3o4xJ4yKe',
      nome: 'Pessoa',
      email: `${P}m85@example.com`,
    });
    await vincularDireto(f, u);
    const acessos = (await chamar('rh', 'GET', '/config/acessos')).json<RH.VisaoGeralAcessos>();
    const linha = acessos.linhas.find((l) => l.funcionarioId === f);
    expect(linha?.login).toBe(RH.mascararCpf(cpfFicticio(85)));
    expect(JSON.stringify(acessos)).not.toContain(cpfFicticio(85));

    // quem age com o próprio login = CPF, vinculado a um funcionário ativo
    const eu = await inserirFuncionario('EuMesmo', 86);
    const loginEu = cpfFicticio(86);
    const meu = await criarUsuario(db(), {
      username: loginEu,
      hash: await gerarHashSenha(SENHA),
      nome: 'Eu',
      email: `${P}eu86@example.com`,
    });
    await conceder(db(), 'user', meu, 'rh', expandir('rh', presetsDoModulo('rh').rh!.chaves));
    await vincularDireto(eu, meu);
    await limparTentativas(amb.deps);
    const sessaoEu = (await entrar(amb.app, loginEu, SENHA)).sessao!;
    const previa = await amb.app.inject({
      method: 'GET',
      url: `${RHAPI}/config/acessos/reenvio?escopo=todos`,
      ...comSessao(sessaoEu),
    });
    expect(previa.statusCode).toBe(200);
    const p = previa.json<RH.PreviaReenvio>();
    expect(previa.body).not.toContain(loginEu);
    expect(previa.body).not.toContain(cpfFicticio(85));
    for (const s of p.seraoRedefinidas)
      expect(Object.keys(s).sort()).toEqual(['funcionarioId', 'nome', 'propriaConta']);
    expect(p.seraoRedefinidas.find((s) => s.funcionarioId === eu)?.propriaConta).toBe(true);
    expect(p.seraoRedefinidas.find((s) => s.funcionarioId === f)?.propriaConta).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe('fid1-03 (XR34) e fid1-04: a busca literal e o filtro de situação como o PHP', () => {
  it("'%' e '_' não trazem todo mundo; a situação desconhecida filtra (nada), em maiúsculas vale", async () => {
    await inserirFuncionario('Busca Um', 87, { status: 'desligado' });
    await inserirFuncionario('Busca Dois', 88);
    const porcento = (
      await chamar('rh', 'GET', `/funcionarios?busca=${encodeURIComponent('%')}`)
    ).json<RH.ListaFuncionariosResposta>();
    expect(porcento.itens).toHaveLength(0);
    // com '_' curinga, "Busca_Um" acharia "Busca Um"; literal, não acha nada
    const sub = (
      await chamar('rh', 'GET', `/funcionarios?busca=${encodeURIComponent(`${P}Busca_Um`)}`)
    ).json<RH.ListaFuncionariosResposta>();
    expect(sub.itens).toHaveLength(0);
    const literal = (
      await chamar('rh', 'GET', `/funcionarios?busca=${encodeURIComponent(`${P}Busca Um`)}`)
    ).json<RH.ListaFuncionariosResposta>();
    expect(literal.itens).toHaveLength(1);
    const desl = (
      await chamar('rh', 'GET', `/funcionarios?status=DESLIGADO&busca=${P}Busca`)
    ).json<RH.ListaFuncionariosResposta>();
    expect(desl.itens.map((i) => i.nome)).toEqual([`${P}Busca Um`]);
    const nada = (
      await chamar('rh', 'GET', `/funcionarios?status=xyz&busca=${P}Busca`)
    ).json<RH.ListaFuncionariosResposta>();
    expect(nada.itens).toHaveLength(0);
    const csvNada = await chamar('rh', 'GET', '/funcionarios/exportar.csv?status=xyz');
    expect(csvNada.statusCode).toBe(200);
    expect(csvNada.body.trim().split('\n')).toHaveLength(1);
    const csvDesl = await chamar('rh', 'GET', '/funcionarios/exportar.csv?status=DESLIGADO');
    expect(csvDesl.body).toContain(`${P}Busca Um`);
    expect(csvDesl.body).not.toContain(`${P}Busca Dois`);
  });
});

// ---------------------------------------------------------------------------
describe('carga1-01 (XR36): o CSV com vagas', () => {
  const extras: Sessao[] = [];

  beforeAll(async () => {
    const d =
      '(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
    await db().execute(
      sql.raw(`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, admission_date, status, contract_type)
               SELECT CONCAT('${P}carga ', s), CONCAT('0000000', LPAD(s, 4, '0')), '1980-01-01', 'O',
                      CONCAT('rh6rcarga', s, '@example.com'), '2010-01-01', 'ativo', 'CLT'
                 FROM (SELECT 1000 + a.n + b.n * 10 + c.n * 100 + e.n * 1000 AS s FROM ${d} a, ${d} b, ${d} c, ${d} e) q
                WHERE s < 3000`),
    );
    const hash = await gerarHashSenha(SENHA);
    const chaves = expandir('rh', presetsDoModulo('rh').rh!.chaves);
    for (let i = 0; i < 12; i++) {
      const login = `${P}csv${i}`;
      const id = await criarUsuario(db(), {
        username: login,
        hash,
        nome: `Csv ${i}`,
        email: `${login}@example.com`,
      });
      await conceder(db(), 'user', id, 'rh', chaves);
      await limparTentativas(amb.deps);
      extras.push((await entrar(amb.app, login, SENHA)).sessao!);
    }
  }, 120_000);

  const csv = (s: Sessao) =>
    amb.app.inject({ method: 'GET', url: `${RHAPI}/funcionarios/exportar.csv`, ...comSessao(s) });

  it('o segundo CSV da mesma pessoa, ao mesmo tempo, é 429; com as vagas e a fila cheias, 503', async () => {
    const mesma = await Promise.all([csv(sessoes.rh), csv(sessoes.rh)]);
    expect(mesma.map((r) => r.statusCode).sort()).toEqual([200, 429]);
    const recusa = mesma.find((r) => r.statusCode === 429)!;
    expect(recusa.headers['retry-after']).toBe('5');
    expect(recusa.json()).toMatchObject({ erro: 'ocupado', mensagem: RH.MENSAGENS_RH.csvOcupado });
    const seis = await Promise.all(extras.slice(0, 6).map(csv));
    const codigos = seis.map((r) => r.statusCode);
    expect(codigos.filter((c) => c === 503).length).toBeGreaterThanOrEqual(1);
    expect(codigos.every((c) => c === 200 || c === 503)).toBe(true);
    // o que saiu inteiro tem as 2000 linhas e mais o cabeçalho
    const inteiro = seis.find((r) => r.statusCode === 200)!;
    expect(inteiro.body.split('\n').filter((l) => l.includes(`${P}carga`))).toHaveLength(2000);
  });

  it('medição (§17.6): 60 pedidos ao mesmo tempo de 12 pessoas, memória e tempo', async () => {
    (globalThis as { gc?: () => void }).gc?.();
    const heapAntes = process.memoryUsage().heapUsed;
    let pico = heapAntes;
    const amostrar = setInterval(() => {
      pico = Math.max(pico, process.memoryUsage().heapUsed);
    }, 5);
    const inicio = performance.now();
    const todos = await Promise.all(Array.from({ length: 60 }, (_, i) => csv(extras[i % 12]!)));
    const ms = Math.round(performance.now() - inicio);
    clearInterval(amostrar);
    const conta = (c: number) => todos.filter((r) => r.statusCode === c).length;
    const medido = {
      pedidos: 60,
      ok: conta(200),
      porPessoa429: conta(429),
      lotado503: conta(503),
      ms,
      heapPicoMB: Math.round((pico - heapAntes) / 1048576),
    };
    console.log(`[rh-revisao1] csv60 ${JSON.stringify(medido)}`);
    expect(medido.ok + medido.porPessoa429 + medido.lotado503).toBe(60);
    expect(medido.porPessoa429 + medido.lotado503).toBeGreaterThanOrEqual(40);
    expect(medido.heapPicoMB).toBeLessThan(200);
  }, 60_000);
});

// ---------------------------------------------------------------------------
describe('carga1-05 (DR20): o reenvio acima de 800 pelo comando do servidor', () => {
  it('prévia sem gravar; --aplicar redefine, audita sem usuário e derruba as sessões; só ids e contagens', async () => {
    const f = await inserirFuncionario('Comando', 89, { birth_date: '1993-04-05' });
    const u = await criarUsuario(db(), {
      username: cpfFicticio(89),
      hash: '$2y$10$abcdefghijklmnopqrstuuJ8l1Xg3Vh7m9Q2QmQd0x0n3o4xJ4yKe',
      nome: `${P}Comando`,
      email: `${P}c89@example.com`,
    });
    await vincularDireto(f, u);
    const saida: string[] = [];
    const erros: string[] = [];
    const derrubadas: number[][] = [];
    const deps = {
      banco: amb.deps.banco,
      gravador: gravadorDaApi(amb.deps.config),
      derrubarSessoes: async (contas: readonly number[]) => {
        derrubadas.push([...contas]);
        return contas.length;
      },
      linha: (t: string) => saida.push(t),
      erro: (t: string) => erros.push(t),
    };
    expect(await reenviarPelaLinhaDeComando(deps, ['--xyz'])).toBe(2);
    expect(await reenviarPelaLinhaDeComando(deps, [])).toBe(0);
    expect(saida.join('\n')).toContain(`${u}/${f}`);
    expect(saida.join('\n')).toContain('Somente leitura');
    expect((await conta(u)).password_hash).toMatch(/^\$2y\$10\$/);
    const antes = Number((await q(sql`SELECT COALESCE(MAX(id), 0) AS m FROM audit_log`))[0]?.m);
    expect(await reenviarPelaLinhaDeComando(deps, ['--aplicar'])).toBe(0);
    expect((await conta(u)).password_hash).not.toMatch(/^\$2y\$10\$/);
    expect(derrubadas.flat()).toContain(u);
    const aud = await q(sql`SELECT user_id, action, details FROM audit_log WHERE id > ${antes} ORDER BY id`);
    expect(aud.map((a) => a.action)).toEqual(
      expect.arrayContaining(['employee_access.reset', 'employee_access.reset_bulk']),
    );
    expect(aud.every((a) => a.user_id === null)).toBe(true);
    expect(aud.some((a) => String(a.details).includes('"origem":"script"'))).toBe(true);
    const tudo = `${saida.join('\n')}\n${erros.join('\n')}`;
    expect(tudo).not.toContain(cpfFicticio(89));
    expect(tudo).not.toContain(`${P}Comando`);
    expect(tudo).not.toContain('05041993');
  });
});
