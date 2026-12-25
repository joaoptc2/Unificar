/**
 * Revisão 2 da etapa 6a (docs/porte-rh.md, "Revisão, rodada 2"): uma
 * regressão por achado do servidor, cada uma falhando no código de antes.
 *
 *  - seg2-01 (XR31): a edição, o acesso, a redefinição, o vínculo, o "criar
 *    para todos" e a própria anonimização travam a linha do funcionário e
 *    reconferem a situação dentro da transação — a corrida com a anonimização
 *    não devolve nome, CPF, conta nem senha;
 *  - seg2-02 (XR9/DR10, PDR23): o nome (em qualquer caixa, com ou sem acento,
 *    inteiro ou por partes, e os nomes antigos do histórico) e o CPF saem dos
 *    títulos livres dos vencimentos, da agenda e dos treinamentos;
 *  - seg2-03/fid2-05 (XR31, PDR24): nenhuma rota de gravação da ficha aceita
 *    dado novo para o anonimizado; o atestado não o devolve a "afastado";
 *  - seg2-04 (XR21, PDR27): a foto é JPEG ou PNG de verdade, com a extensão
 *    casada e decodificável;
 *  - fid2-01 (XR11): no CSV, só os valores do banco são neutralizados; o '-'
 *    do cargo e do departamento vazios sai como no PHP;
 *  - fid2-02 (RHA24): a busca "0" não filtra (como o `if ($search)` do PHP);
 *  - fid2-03 (XR38, PDR28): a data zero do nascimento conta como "sem
 *    nascimento" (senha = CPF, aviso com a regra do CPF, CSV '00/00/0000');
 *  - carga2-01 (XR39, PDR26): a ficha vem em páginas (100 por aba, texto
 *    cortado em 2000, totais certos, "mostrar mais") e a impressão tem teto;
 *    o motivo dos pontos tem teto de 2000;
 *  - carga2-02 (XR40, PDR25): o reenvio redefine exatamente as contas
 *    conferidas; a conta que entra durante o pré-cálculo desfaz tudo com
 *    "mudou desde a prévia" e nenhum bcrypt roda dentro da transação.
 *
 * Dados fictícios: nomes com o prefixo rh6s_, CPF no padrão 000.000.0XX-XX,
 * e-mails @example.com; pastas de arquivo temporárias.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { expandir, presetsDoModulo, RH } from '@unificar/shared';
import { planoReenvio, regraDaSenha, reenviarSenhaPadrao, senhaPadrao } from '../../src/modulos/rh/acessos';
import { linhaDoFuncionario, type LinhaCsv } from '../../src/modulos/rh/rotasFuncionarios';
import { gravadorDaApi } from '../../src/nucleo/contas';
import { conferirSenha, gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart, PNG_1PX } from '../apoio/intranet';
import type * as Senhas from '../../src/nucleo/senhas';

/**
 * carga2-02: um gancho no bcrypt deixa o teste mudar o banco DURANTE o
 * pré-cálculo dos hashes do reenvio (o que um "criar para todos" ao lado
 * faria) e contar quantos hashes foram calculados.
 */
const gancho = vi.hoisted(() => ({ antes: null as null | (() => Promise<void>), chamadas: 0 }));
vi.mock('../../src/nucleo/senhas', async (importOriginal) => {
  const original = await importOriginal<typeof Senhas>();
  return {
    ...original,
    gerarHashSenha: async (senha: string) => {
      gancho.chamadas++;
      const f = gancho.antes;
      if (f) {
        gancho.antes = null;
        await f();
      }
      return original.gerarHashSenha(senha);
    },
  };
});

const M = RH.MENSAGENS_RH;
const P = 'rh6s_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const HASH_ANTIGO = '$2y$10$abcdefghijklmnopqrstuuJ8l1Xg3Vh7m9Q2QmQd0x0n3o4xJ4yKe';
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n',
);

type Quem = 'admin' | 'rh' | 'editor';
const sessoes = {} as Record<Quem, Sessao>;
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
    email: `${P}f${n}@example.com`,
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
    await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`%${P}%`} OR cpf LIKE 'ANON%'`)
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
  await db().execute(sql`DELETE FROM rh_training_catalog WHERE title LIKE ${`${P}%`}`);
  await db().execute(
    sql`DELETE FROM rh_user_profile WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`} OR username LIKE '000000%' OR username LIKE 'anon\\_%')`,
  );
  await db().execute(sql`DELETE FROM users WHERE username LIKE '000000%' OR username LIKE 'anon\\_%'`);
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6s-'));
  mkdirSync(join(pasta, 'uploads', 'avatars'), { recursive: true });
  amb = await montarAmbiente({
    extra: { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') },
  });
  await limparRh();
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  const presets = presetsDoModulo('rh');
  const chaves: Record<Exclude<Quem, 'admin'>, string[]> = {
    rh: expandir('rh', presets.rh!.chaves),
    editor: ['employees.view', 'employees.edit'],
  };
  for (const quem of ['admin', 'rh', 'editor'] as Quem[]) {
    const login = `${P}${quem}`;
    const id = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
      admin: quem === 'admin',
    });
    if (quem !== 'admin') await conceder(db(), 'user', id, 'rh', chaves[quem]);
    await limparTentativas(amb.deps);
    sessoes[quem] = (await entrar(amb.app, login, SENHA)).sessao!;
  }
}, 120_000);

afterAll(async () => {
  gancho.antes = null;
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

function enviar(
  quem: Quem,
  method: 'POST' | 'PUT',
  url: string,
  campos: Record<string, string>,
  arquivos: Parameters<typeof multipart>[1] = {},
) {
  const corpo = multipart(campos, arquivos);
  return amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    payload: corpo.payload,
    ...comSessao(sessoes[quem], corpo.headers),
  });
}

function formFuncionario(
  n: number,
  nome: string,
  extra: Record<string, string> = {},
): Record<string, string> {
  return {
    full_name: `${P}${nome}`,
    cpf: cpfFicticio(n),
    birth_date: '01/02/1990',
    gender: 'F',
    email: `${P}f${n}@example.com`,
    admission_date: '2021-03-01',
    contract_type: 'CLT',
    status: 'ativo',
    aso_admissional_date: '2021-02-20',
    aso_next_date: '2027-02-20',
    ...extra,
  };
}

async function conta(id: number): Promise<Linha> {
  const [u] = await q(sql`SELECT * FROM users WHERE id = ${id}`);
  return u ?? {};
}

async function vinculoDe(funcionario: number): Promise<number | null> {
  const [l] = await q(sql`SELECT user_id FROM rh_user_profile WHERE employee_id = ${funcionario}`);
  return l ? Number(l.user_id) : null;
}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Espera o pedido ficar preso numa trava do InnoDB (ou terminar, no código sem a trava). */
async function esperarTrava(p: Promise<unknown>, ms = 8000): Promise<void> {
  let terminou = false;
  p.then(
    () => (terminou = true),
    () => (terminou = true),
  );
  const fim = Date.now() + ms;
  while (!terminou && Date.now() < fim) {
    const [l] = await q(
      sql`SELECT COUNT(*) AS n FROM information_schema.INNODB_TRX WHERE trx_state = 'LOCK WAIT'`,
    );
    if (Number(l?.n) > 0) return;
    await pausa(20);
  }
}

/**
 * A anonimização "no meio": outra conexão trava a linha do funcionário (e as
 * contas dadas), dispara o pedido, espera ele ficar preso (ou acabar),
 * anonimiza — desligado, anonymized_at, nome e CPF trocados, contas sem senha
 * e desativadas — e confirma. Só então o pedido segue.
 */
async function comAnonimizacaoNoMeio<T>(
  f: number,
  contas: number[],
  disparar: () => Promise<T>,
  soDesligar = false,
): Promise<T> {
  const c = await amb.deps.banco.pool.getConnection();
  try {
    await c.query('START TRANSACTION');
    await c.query('SELECT id FROM rh_employees WHERE id = ? FOR UPDATE', [f]);
    for (const u of contas) await c.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [u]);
    const p = disparar();
    await esperarTrava(p);
    if (soDesligar) await c.query("UPDATE rh_employees SET status = 'desligado' WHERE id = ?", [f]);
    else
      await c.query(
        "UPDATE rh_employees SET status = 'desligado', anonymized_at = NOW(), full_name = ?, cpf = ? WHERE id = ?",
        [`${P}AnonSimulado${f}`, `ANON${f}`, f],
      );
    for (const u of contas)
      await c.query('UPDATE users SET password_hash = NULL, active = 0 WHERE id = ?', [u]);
    await c.query('COMMIT');
    return await p;
  } finally {
    try {
      await c.query('ROLLBACK');
    } catch {
      // já confirmada
    }
    c.release();
  }
}

/** Sem acento, minúsculas, só as palavras. */
const palavras = (s: string): string[] =>
  s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .match(/[a-z0-9]+/g) ?? [];

// ---------------------------------------------------------------------------
describe('seg2-01 (XR31): a corrida com a anonimização não devolve nada', () => {
  it('a edição que esperava a linha: 409 e o nome anonimizado fica, sem histórico novo', async () => {
    const f = await inserirFuncionario('EditaCorrida', 11);
    const antes = Number(
      (await q(sql`SELECT COUNT(*) AS n FROM rh_employee_records WHERE employee_id = ${f}`))[0]?.n,
    );
    const r = await comAnonimizacaoNoMeio(f, [], () =>
      enviar('rh', 'PUT', `/funcionarios/${f}`, formFuncionario(11, 'NomeDevolvido')),
    );
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json().mensagem).toBe(M.anonimizadoNaoEdita);
    const [e] = await q(sql`SELECT full_name, cpf, email, status FROM rh_employees WHERE id = ${f}`);
    expect(e).toMatchObject({ full_name: `${P}AnonSimulado${f}`, cpf: `ANON${f}`, status: 'desligado' });
    const depois = Number(
      (await q(sql`SELECT COUNT(*) AS n FROM rh_employee_records WHERE employee_id = ${f}`))[0]?.n,
    );
    expect(depois).toBe(antes);
  }, 60_000);

  it('acesso (ficha e configuração), redefinir (ficha e configuração) e vincular esperam e recusam', async () => {
    // acesso pela ficha: nenhuma conta nasce para o anonimizado
    const f1 = await inserirFuncionario('AcessoCorrida', 12);
    const r1 = await comAnonimizacaoNoMeio(f1, [], () =>
      chamar('rh', 'POST', `/funcionarios/${f1}/acesso`, {}),
    );
    expect(r1.statusCode, r1.body).toBe(422);
    expect(await vinculoDe(f1)).toBeNull();
    expect((await q(sql`SELECT id FROM users WHERE username = ${cpfFicticio(12)}`)).length).toBe(0);

    // acesso pela aba de acessos da configuração
    const f2 = await inserirFuncionario('AcessoConfigCorrida', 13);
    const r2 = await comAnonimizacaoNoMeio(f2, [], () => chamar('rh', 'POST', `/config/acessos/${f2}`, {}));
    expect(r2.statusCode, r2.body).toBe(404);
    expect(await vinculoDe(f2)).toBeNull();
    expect((await q(sql`SELECT id FROM users WHERE username = ${cpfFicticio(13)}`)).length).toBe(0);

    // redefinir pela ficha e pela configuração: a senha zerada pela anonimização não volta
    for (const [n, url] of [
      [14, (f: number) => `/funcionarios/${f}/acesso/redefinir`],
      [15, (f: number) => `/config/acessos/${f}/redefinir`],
    ] as const) {
      const f = await inserirFuncionario(`RedefCorrida${n}`, n);
      const u = await criarUsuario(db(), {
        username: cpfFicticio(n),
        hash: HASH_ANTIGO,
        nome: `${P}Conta${n}`,
        email: `${P}c${n}@example.com`,
      });
      await vincularDireto(f, u);
      const r = await comAnonimizacaoNoMeio(f, [u], () => chamar('rh', 'POST', url(f), {}));
      expect(r.statusCode, `${url(f)} ${r.body}`).toBe(409);
      const c = await conta(u);
      expect(c.password_hash, url(f)).toBeNull();
      expect(Number(c.active), url(f)).toBe(0);
    }

    // vincular uma conta livre ao anonimizado
    const f3 = await inserirFuncionario('VincularCorrida', 16);
    const livre = await criarUsuario(db(), {
      username: `${P}livre16`,
      hash: HASH_ANTIGO,
      nome: `${P}Livre`,
      email: `${P}livre16@example.com`,
    });
    const r3 = await comAnonimizacaoNoMeio(f3, [], () =>
      chamar('rh', 'POST', `/funcionarios/${f3}/acesso/vincular`, { user_id: String(livre) }),
    );
    expect(r3.statusCode, r3.body).toBe(409);
    expect(await vinculoDe(f3)).toBeNull();
  }, 120_000);

  it('criar para todos pula quem foi anonimizado (ou só desligado) enquanto esperava', async () => {
    const f = await inserirFuncionario('CriarTodosCorrida', 17);
    const r = await comAnonimizacaoNoMeio(f, [], () =>
      chamar('rh', 'POST', '/config/acessos/criar-todos', {}),
    );
    expect(r.statusCode, r.body).toBe(200);
    expect(await vinculoDe(f)).toBeNull();
    expect((await q(sql`SELECT id FROM users WHERE username = ${cpfFicticio(17)}`)).length).toBe(0);
    // desligado no meio, com o CPF de verdade: a conta não nasce para quem saiu da lista
    const g = await inserirFuncionario('CriarTodosDesligado', 19);
    const r2 = await comAnonimizacaoNoMeio(
      g,
      [],
      () => chamar('rh', 'POST', '/config/acessos/criar-todos', {}),
      true,
    );
    expect(r2.statusCode, r2.body).toBe(200);
    expect(await vinculoDe(g)).toBeNull();
    expect((await q(sql`SELECT id FROM users WHERE username = ${cpfFicticio(19)}`)).length).toBe(0);
  }, 120_000);

  it('a anonimização reconfere a situação com a linha travada (voltou a ativo no meio: recusa)', async () => {
    const f = await inserirFuncionario('AnonCorrida', 18, { status: 'desligado' });
    const c = await amb.deps.banco.pool.getConnection();
    let r;
    try {
      await c.query('START TRANSACTION');
      await c.query('SELECT id FROM rh_employees WHERE id = ? FOR UPDATE', [f]);
      const p = chamar('rh', 'POST', `/funcionarios/${f}/anonimizar`, {});
      await esperarTrava(p);
      await c.query("UPDATE rh_employees SET status = 'ativo' WHERE id = ?", [f]);
      await c.query('COMMIT');
      r = await p;
    } finally {
      c.release();
    }
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().mensagem).toBe(M.soDesligados);
    const [e] = await q(sql`SELECT full_name, anonymized_at, status FROM rh_employees WHERE id = ${f}`);
    expect(e).toMatchObject({ full_name: `${P}AnonCorrida`, anonymized_at: null, status: 'ativo' });
  }, 60_000);
});

// ---------------------------------------------------------------------------
describe('seg2-02 (PDR23): o nome e o CPF fora dos títulos livres', () => {
  it('atacante: caixa, acento, partes, nome antigo do histórico e CPF formatado somem; o resto do título fica', async () => {
    const n = 21;
    const f = await inserirFuncionario('Mária Souza Lima', n, { status: 'desligado' });
    const cpf = RH.formatarCpf(cpfFicticio(n));
    await db().execute(sql`
      INSERT INTO rh_employee_records (employee_id, record_type, description, record_date)
      VALUES (${f}, 'alteracao', ${`Nome: ${P}Joana Prado → ${P}Mária Souza Lima; Telefone:  → (11) 90000-0000`}, '2025-01-02')`);
    for (const t of ['ASO periódico de MARIA SOUZA', 'Exame - souza-lima', 'Renovação Joana']) {
      await db().execute(sql`
        INSERT INTO rh_expirations (employee_id, type, title, expiry_date) VALUES (${f}, 'aso_periodico', ${t}, '2027-01-01')`);
    }
    for (const t of ['Retorno de Mária Lima', 'Reunião com JOANA PRADO', `Entrega do documento ${cpf}`]) {
      await db().execute(sql`
        INSERT INTO rh_schedules (employee_id, title, event_date) VALUES (${f}, ${t}, '2026-05-05')`);
    }
    for (const t of ['NR-35 (Souza)', 'Integração maria de souza lima', `Cadastro ${cpfFicticio(n)}`]) {
      await db().execute(sql`
        INSERT INTO rh_training_records (employee_id, title, completed_at) VALUES (${f}, ${t}, '2025-03-03')`);
    }
    const r = await chamar('rh', 'POST', `/funcionarios/${f}/anonimizar`, {});
    expect(r.statusCode, r.body).toBe(200);

    const proibidas = ['maria', 'souza', 'lima', 'joana', 'prado'];
    const titulos: string[] = [];
    for (const t of ['rh_expirations', 'rh_schedules', 'rh_training_records']) {
      for (const l of await q(sql`SELECT title FROM ${sql.raw(t)} WHERE employee_id = ${f}`)) {
        titulos.push(String(l.title));
      }
    }
    expect(titulos).toHaveLength(9);
    for (const t of titulos) {
      for (const p of proibidas) expect(palavras(t), `${p} em "${t}"`).not.toContain(p);
      expect(t.replace(/\D+/g, ''), t).not.toContain(cpfFicticio(n));
      expect(t).toContain('[anonimizado]');
    }
    // o que não é da pessoa continua (a estatística e o tipo do compromisso)
    expect(titulos).toEqual(
      expect.arrayContaining([
        'ASO periódico de [anonimizado]',
        'Reunião com [anonimizado]',
        'NR-35 ([anonimizado])',
        'Integração [anonimizado]',
        'Entrega do documento [anonimizado]',
      ]),
    );
    // e a ficha do anonimizado não traz nenhuma parte do nome
    const ficha = await chamar('rh', 'GET', `/funcionarios/${f}`);
    expect(ficha.statusCode).toBe(200);
    for (const p of proibidas) expect(palavras(ficha.body)).not.toContain(p);
    expect(ficha.body.replace(/\D+/g, '')).not.toContain(cpfFicticio(n));
  });
});

// ---------------------------------------------------------------------------
describe('seg2-03/fid2-05 (XR31, PDR24): a ficha do anonimizado não recebe dado novo', () => {
  it('cada rota de gravação: 409; nada gravado; o atestado não devolve a "afastado"', async () => {
    const f = await inserirFuncionario('FichaAnon', 31, { status: 'desligado' });
    const cat = await chamar('rh', 'POST', '/treinamentos/catalogo', {
      title: `${P}Curso`,
      validity_months: '12',
    });
    expect(cat.statusCode, cat.body).toBe(200);
    const catalogo = Number(
      (await q(sql`SELECT id FROM rh_training_catalog WHERE title = ${`${P}Curso`}`))[0]?.id,
    );
    expect((await chamar('rh', 'POST', `/funcionarios/${f}/anonimizar`, {})).statusCode).toBe(200);
    const tabelas = [
      'rh_employee_documents',
      'rh_medical_certificates',
      'rh_salary_history',
      'rh_employee_scores',
      'rh_employee_compliments',
      'rh_training_records',
      'rh_warnings',
      'rh_employee_dependents',
      'rh_digital_signatures',
      'rh_schedules',
      'rh_employee_records',
    ];
    const contar = async () => {
      const r: Record<string, number> = {};
      for (const t of tabelas) {
        r[t] = Number((await q(sql`SELECT COUNT(*) AS n FROM ${sql.raw(t)} WHERE employee_id = ${f}`))[0]?.n);
      }
      return r;
    };
    const antes = await contar();
    const id = String(f);
    const respostas = [
      [
        'documento',
        await enviar(
          'rh',
          'POST',
          `/funcionarios/${f}/documentos`,
          { employee_id: id, doc_type: RH.TIPOS_DOCUMENTO[0], title: 'Doc', notes: '' },
          { file: { nome: 'doc.png', tipo: 'image/png', bytes: PNG_1PX } },
        ),
      ],
      [
        'atestado',
        await chamar('rh', 'POST', `/funcionarios/${f}/atestados`, {
          employee_id: id,
          issue_date: '2026-01-05',
          days: '3',
          cid: 'Z00.0',
          doctor_name: 'Médico Fictício',
          doctor_crm: '0000',
          notes: '',
        }),
      ],
      [
        'salário',
        await chamar('rh', 'POST', `/funcionarios/${f}/salarios`, {
          employee_id: id,
          salary: '1.000,00',
          effective_date: '2026-01-01',
          reason: 'x',
        }),
      ],
      [
        'pontos',
        await chamar('rh', 'POST', `/funcionarios/${f}/pontos`, {
          employee_id: id,
          points: '5',
          reason: 'x',
          category: 'geral',
        }),
      ],
      [
        'elogio',
        await chamar('rh', 'POST', `/funcionarios/${f}/elogios`, {
          employee_id: id,
          message: 'Muito bom',
          compliment_from: '',
        }),
      ],
      [
        'treinamento',
        await chamar('rh', 'POST', `/funcionarios/${f}/treinamentos`, {
          employee_id: id,
          catalog_id: String(catalogo),
          title: `${P}Curso`,
          completed_at: '2026-01-02',
          notes: '',
        }),
      ],
      [
        'advertência',
        await chamar('rh', 'POST', `/funcionarios/${f}/advertencias`, {
          employee_id: id,
          type: 'verbal',
          reason: 'x',
          incident_date: '2026-01-02',
          witnesses: '',
        }),
      ],
      [
        'dependente',
        await chamar('rh', 'POST', `/funcionarios/${f}/dependentes`, {
          employee_id: id,
          full_name: 'Dependente Fictício',
          cpf: '',
          birth_date: '2015-01-01',
          relationship: 'filho',
          notes: '',
        }),
      ],
      [
        'assinatura',
        await chamar('rh', 'POST', '/assinaturas', {
          employee_id: id,
          document_type: 'documento',
          document_id: '1',
          document_title: 'Termo',
          content_to_sign: 'Conteúdo',
        }),
      ],
    ] as const;
    for (const [nome, r] of respostas) {
      expect(r.statusCode, `${nome}: ${r.body}`).toBe(409);
      expect(r.json().mensagem, nome).toBe(M.anonimizadoNaoEdita);
    }
    expect(await contar()).toEqual(antes);
    const [e] = await q(sql`SELECT status, leave_date, return_date FROM rh_employees WHERE id = ${f}`);
    expect(e?.status).toBe('desligado');
    expect(e?.return_date).toBeNull();
    // o arquivo do documento recusado não ficou na pasta do RH
    const [arqs] = await q(sql`SELECT COUNT(*) AS n FROM rh_employee_documents WHERE employee_id = ${f}`);
    expect(Number(arqs?.n)).toBe(0);
  }, 60_000);
});

// ---------------------------------------------------------------------------
describe('seg2-04 (XR21, PDR27): a foto é uma imagem de verdade', () => {
  it('PDF com nome de .png e PNG com nome de .jpg: 422 "tipo não permitido"; o PNG de verdade passa', async () => {
    const pdf = await enviar('rh', 'POST', '/funcionarios', formFuncionario(41, 'FotoPdf'), {
      photo: { nome: 'foto.png', tipo: 'image/png', bytes: PDF },
    });
    expect(pdf.statusCode, pdf.body).toBe(422);
    expect(pdf.body).toContain('Tipo de arquivo não permitido');
    expect(
      (await q(sql`SELECT COUNT(*) AS n FROM rh_employees WHERE full_name = ${`${P}FotoPdf`}`))[0]?.n,
    ).toBe(0);

    const f = await inserirFuncionario('FotoEdita', 42);
    const trocado = await enviar('rh', 'PUT', `/funcionarios/${f}`, formFuncionario(42, 'FotoEdita'), {
      photo: { nome: 'foto.jpg', tipo: 'image/jpeg', bytes: PNG_1PX },
    });
    expect(trocado.statusCode, trocado.body).toBe(422);
    expect(trocado.body).toContain('Tipo de arquivo não permitido');
    const pdfJpg = await enviar('rh', 'PUT', `/funcionarios/${f}`, formFuncionario(42, 'FotoEdita'), {
      photo: { nome: 'foto.jpeg', tipo: 'image/jpeg', bytes: PDF },
    });
    expect(pdfJpg.statusCode, pdfJpg.body).toBe(422);
    expect((await q(sql`SELECT photo FROM rh_employees WHERE id = ${f}`))[0]?.photo).toBeNull();

    const ok = await enviar('rh', 'PUT', `/funcionarios/${f}`, formFuncionario(42, 'FotoEdita'), {
      photo: { nome: 'foto.png', tipo: 'image/png', bytes: PNG_1PX },
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await q(sql`SELECT photo FROM rh_employees WHERE id = ${f}`))[0]?.photo).not.toBeNull();
    const foto = await chamar('rh', 'GET', `/funcionarios/${f}/foto`);
    expect(foto.statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe('fid2-01 (XR11): no CSV, só os valores do banco são neutralizados', () => {
  const base: LinhaCsv = {
    id: 1,
    full_name: 'Nome',
    cpf: cpfFicticio(51),
    birth_date: '1990-02-01',
    gender: 'O',
    phone: null,
    email: null,
    position_title: null,
    department_name: null,
    admission_date: '2020-01-01',
    contract_type: 'CLT',
    status: 'ativo',
  };

  it("o '-' do cargo e do departamento vazios sai '-' (como o PHP); '=', '+', '-' e '@' do banco saem neutralizados", () => {
    const vazio = linhaDoFuncionario(base).split(';');
    expect(vazio[6]).toBe('-');
    expect(vazio[7]).toBe('-');
    const perigosa = linhaDoFuncionario({
      ...base,
      full_name: '=1+1',
      email: '@x@example.com',
      position_title: '-Cargo',
      department_name: '+Depto',
    }).split(';');
    expect(perigosa[0]).toBe("'=1+1");
    expect(perigosa[5]).toBe("'@x@example.com");
    expect(perigosa[6]).toBe("'-Cargo");
    expect(perigosa[7]).toBe("'+Depto");
  });

  it('pelo download: a linha sem cargo nem departamento não tem a aspa; a do nome com "=" tem', async () => {
    await inserirFuncionario('SemCargo', 52);
    await inserirFuncionario('x', 53, { full_name: `=${P}Formula` });
    const r = await chamar('rh', 'GET', '/funcionarios/exportar.csv');
    expect(r.statusCode).toBe(200);
    const linhas = r.body.split('\n');
    const sem = linhas.find((l) => l.startsWith(`${P}SemCargo;`));
    expect(sem, r.body.slice(0, 300)).toBeDefined();
    expect(sem!.split(';').slice(6, 8)).toEqual(['-', '-']);
    expect(sem).not.toContain("'-");
    expect(linhas.find((l) => l.includes(`${P}Formula`))?.startsWith(`'=${P}Formula;`)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe('fid2-02 (RHA24): a busca "0" não filtra, como o PHP', () => {
  it('"0" traz o mesmo total que sem busca (o `if ($search)` do PHP ignora "0")', async () => {
    // sem nenhum '0' no nome, no e-mail e no CPF (o marcador do anonimizado):
    // a busca '%0%' do código de antes o deixava de fora
    const f = await inserirFuncionario('BuscaSemZero', 54);
    await db().execute(sql`UPDATE rh_employees SET cpf = 'ANONSEMZERO' WHERE id = ${f}`);
    const sem = (await chamar('rh', 'GET', '/funcionarios')).json<RH.ListaFuncionariosResposta>();
    const zero = (await chamar('rh', 'GET', '/funcionarios?busca=0')).json<RH.ListaFuncionariosResposta>();
    expect(sem.paginacao.total).toBeGreaterThan(0);
    expect(zero.paginacao.total).toBe(sem.paginacao.total);
    expect(zero.itens.map((i) => i.id)).toEqual(sem.itens.map((i) => i.id));
  });
});

// ---------------------------------------------------------------------------
describe('fid2-03 (XR38, PDR28): a data zero do nascimento é "sem nascimento"', () => {
  it('senhaPadrao e regraDaSenha: zero inteiro ou dia zero viram o CPF', () => {
    const cpf = cpfFicticio(55);
    expect(senhaPadrao({ birthDate: '0000-00-00', cpf })).toBe(cpf);
    expect(senhaPadrao({ birthDate: '1990-02-00', cpf })).toBe(cpf);
    expect(senhaPadrao({ birthDate: '1990-00-10', cpf })).toBe(cpf);
    expect(senhaPadrao({ birthDate: '1990-02-01', cpf })).toBe('01021990');
    expect(regraDaSenha({ birthDate: '0000-00-00' })).toBe('cpf');
    expect(regraDaSenha({ birthDate: '1990-02-00' })).toBe('cpf');
    expect(regraDaSenha({ birthDate: null })).toBe('cpf');
    expect(regraDaSenha({ birthDate: '1990-02-01' })).toBe('nascimento');
  });

  it('o acesso de quem tem a data zero: senha = CPF, aviso com a regra do CPF; o CSV mostra 00/00/0000', async () => {
    const f = await inserirFuncionario('DataZero', 56);
    const c = await amb.deps.banco.pool.getConnection();
    try {
      await c.query("SET SESSION sql_mode = ''");
      await c.query("UPDATE rh_employees SET birth_date = '0000-00-00' WHERE id = ?", [f]);
    } finally {
      await c.query('SET SESSION sql_mode = DEFAULT');
      c.release();
    }
    const r = await chamar('rh', 'POST', `/funcionarios/${f}/acesso`, {});
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().mensagem).toBe(M.acessoCriado(cpfFicticio(56), 'cpf'));
    const u = await vinculoDe(f);
    expect(u).not.toBeNull();
    const hash = String((await conta(u!)).password_hash);
    expect(await conferirSenha(cpfFicticio(56), hash)).toBe(true);
    // redefinir também diz a regra do CPF
    const red = await chamar('rh', 'POST', `/funcionarios/${f}/acesso/redefinir`, {});
    expect(red.statusCode, red.body).toBe(200);
    expect(red.json().mensagem).toBe(M.senhaRedefinida('cpf'));
    const csv = await chamar('rh', 'GET', '/funcionarios/exportar.csv');
    const linha = csv.body.split('\n').find((l) => l.startsWith(`${P}DataZero;`));
    expect(linha?.split(';')[2]).toBe('00/00/0000');
  }, 60_000);
});

// ---------------------------------------------------------------------------
describe('carga2-01 (XR39, PDR26): a ficha em páginas e a impressão com teto', () => {
  const N_PONTOS = 250;
  const N_DOCS = 520;
  const MOTIVO = 'm'.repeat(60_000);
  let f = 0;

  beforeAll(async () => {
    f = await inserirFuncionario('FichaGrande', 61);
    await db().execute(sql`
      INSERT INTO rh_employee_scores (employee_id, points, reason, category)
      SELECT ${f}, 1, ${MOTIVO}, 'geral'
        FROM (WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < ${N_PONTOS}) SELECT i FROM s) AS n`);
    await db().execute(sql`
      INSERT INTO rh_employee_documents (employee_id, doc_type, title, file_path, notes)
      SELECT ${f}, ${RH.TIPOS_DOCUMENTO[0]}, CONCAT('Doc ', i), CONCAT('rh6s-', i, '.pdf'), ${'n'.repeat(5000)}
        FROM (WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < ${N_DOCS}) SELECT i FROM s) AS n`);
  }, 60_000);

  it('a ficha traz 100 por aba, o texto cortado em 2000 com "…", os totais e a soma de todos os pontos', async () => {
    // espia o que o banco devolve: o corte é feito no SQL (LEFT), não depois de
    // trazer os 60 mil caracteres de cada motivo para a memória
    type Fn = (...a: unknown[]) => Promise<unknown>;
    const pool = amb.deps.banco.pool as unknown as Record<'query' | 'execute', Fn>;
    const originais = { query: pool.query, execute: pool.execute };
    let maior = 0;
    for (const m of ['query', 'execute'] as const) {
      pool[m] = async function (this: unknown, ...a: unknown[]) {
        const res = await originais[m].apply(this, a);
        const texto = typeof a[0] === 'string' ? a[0] : ((a[0] as { sql?: string })?.sql ?? '');
        const linhasLidas = Array.isArray(res) ? res[0] : null;
        if (texto.includes('rh_employee_scores') && Array.isArray(linhasLidas)) {
          for (const l of linhasLidas)
            for (const v of Object.values((l ?? {}) as object))
              if (typeof v === 'string') maior = Math.max(maior, v.length);
        }
        return res;
      };
    }
    let r;
    try {
      r = await chamar('rh', 'GET', `/funcionarios/${f}`);
    } finally {
      pool.query = originais.query;
      pool.execute = originais.execute;
    }
    expect(maior).toBeGreaterThan(0);
    expect(maior).toBeLessThanOrEqual(RH.LIMITES_RH.caracteresTextoFicha + 1);
    expect(r.statusCode).toBe(200);
    // antes: os 250 motivos inteiros (15 MB); agora, a página de 100 cortada
    expect(Buffer.byteLength(r.body)).toBeLessThan(1_500_000);
    const ficha = r.json<RH.FichaResposta>();
    expect(ficha.pontos.itens).toHaveLength(RH.LIMITES_RH.linhasPorAbaFicha);
    expect(ficha.pontos.total).toBe(N_PONTOS);
    for (const p of ficha.pontos.itens) {
      expect([...p.motivo].length).toBe(RH.LIMITES_RH.caracteresTextoFicha + 1);
      expect(p.motivo.endsWith('…')).toBe(true);
    }
    expect(ficha.documentos).toHaveLength(RH.LIMITES_RH.linhasPorAbaFicha);
    expect(ficha.totais).toMatchObject({ pontos: N_PONTOS, documentos: N_DOCS });
  });

  it('"mostrar mais" pagina cada aba até o fim; aba desconhecida é 400', async () => {
    const vistos = new Set<number>();
    for (let d = 0; d < N_PONTOS; d += RH.LIMITES_RH.linhasPorAbaFicha) {
      const r = await chamar('rh', 'GET', `/funcionarios/${f}/registros/pontos?deslocamento=${d}`);
      expect(r.statusCode, r.body.slice(0, 200)).toBe(200);
      const m = r.json<{ itens: { id: number; motivo: string }[]; total: number; deslocamento: number }>();
      expect(m.total).toBe(N_PONTOS);
      expect(m.deslocamento).toBe(d);
      expect(m.itens.length).toBe(Math.min(RH.LIMITES_RH.linhasPorAbaFicha, N_PONTOS - d));
      for (const i of m.itens) vistos.add(i.id);
    }
    expect(vistos.size).toBe(N_PONTOS);
    const docs = await chamar('rh', 'GET', `/funcionarios/${f}/registros/documentos?deslocamento=500`);
    expect(docs.json().itens).toHaveLength(N_DOCS - 500);
    expect((await chamar('rh', 'GET', `/funcionarios/${f}/registros/xyz`)).statusCode).toBe(400);
    // salário: só quem vê o salário
    expect((await chamar('editor', 'GET', `/funcionarios/${f}/registros/salario`)).statusCode).toBe(403);
  });

  it('a impressão: até 500 por seção, com o total; sem os pontos e os textos longos', async () => {
    const r = await chamar('rh', 'GET', `/funcionarios/${f}/impressao`);
    expect(r.statusCode).toBe(200);
    expect(Buffer.byteLength(r.body)).toBeLessThan(3_000_000);
    const p = r.json<RH.FichaResposta>();
    expect(p.documentos).toHaveLength(RH.LIMITES_RH.linhasPorSecaoImpressao);
    expect(p.totais.documentos).toBe(N_DOCS);
    expect(p.pontos.itens).toHaveLength(0);
  });

  it('o motivo dos pontos tem teto de 2000 caracteres (422 acima, sem gravar)', async () => {
    const antes = Number(
      (await q(sql`SELECT COUNT(*) AS n FROM rh_employee_scores WHERE employee_id = ${f}`))[0]?.n,
    );
    const longo = await chamar('rh', 'POST', `/funcionarios/${f}/pontos`, {
      employee_id: String(f),
      points: '5',
      reason: 'r'.repeat(RH.LIMITES_RH.caracteresMotivoPontos + 1),
      category: '',
    });
    expect(longo.statusCode, longo.body.slice(0, 200)).toBe(422);
    expect(longo.body).toContain(M.textoLongo('Motivo', RH.LIMITES_RH.caracteresMotivoPontos));
    const ok = await chamar('rh', 'POST', `/funcionarios/${f}/pontos`, {
      employee_id: String(f),
      points: '5',
      reason: 'r'.repeat(RH.LIMITES_RH.caracteresMotivoPontos),
      category: '',
    });
    expect(ok.statusCode, ok.body.slice(0, 200)).toBe(200);
    expect(
      Number((await q(sql`SELECT COUNT(*) AS n FROM rh_employee_scores WHERE employee_id = ${f}`))[0]?.n),
    ).toBe(antes + 1);
  });

  it('medição: 8 fichas grandes abertas ao mesmo tempo, cada resposta pequena', async () => {
    const t0 = performance.now();
    const rs = await Promise.all(Array.from({ length: 8 }, () => chamar('rh', 'GET', `/funcionarios/${f}`)));
    const ms = performance.now() - t0;
    for (const r of rs) {
      expect(r.statusCode).toBe(200);
      expect(Buffer.byteLength(r.body)).toBeLessThan(1_500_000);
    }
    // só contagens e tempo (porte-rh.md, "Revisão, rodada 2")
    console.info(`[carga2-01] 8 fichas simultâneas em ${Math.round(ms)} ms`);
  });
});

// ---------------------------------------------------------------------------
describe('carga2-02 (XR40, PDR25): o reenvio redefine exatamente o conferido', () => {
  it('a conta que entra ou troca durante o pré-cálculo: "mudou", nenhuma senha muda, nenhum bcrypt na transação', async () => {
    const f1 = await inserirFuncionario('Reenvio Um', 71, { birth_date: '1991-03-04' });
    const u1 = await criarUsuario(db(), {
      username: cpfFicticio(71),
      hash: HASH_ANTIGO,
      nome: `${P}R71`,
      email: `${P}r71@example.com`,
    });
    await vincularDireto(f1, u1);
    const f2 = await inserirFuncionario('Reenvio Dois', 72, { birth_date: '1992-05-06' });
    const u2 = await criarUsuario(db(), {
      username: cpfFicticio(72),
      hash: HASH_ANTIGO,
      nome: `${P}R72`,
      email: `${P}r72@example.com`,
    });
    const f3 = await inserirFuncionario('Reenvio Tres', 73, { birth_date: '1993-07-08' });
    const u3 = await criarUsuario(db(), {
      username: cpfFicticio(73),
      hash: HASH_ANTIGO,
      nome: `${P}R73`,
      email: `${P}r73@example.com`,
    });
    const gravador = gravadorDaApi(amb.deps.config);
    const reenviar = (esperado: number) =>
      reenviarSenhaPadrao(amb.deps.banco, gravador, false, null, esperado, 'script');

    // 1) uma conta a mais entra no meio (um "criar para todos" ao lado)
    let plano = await planoReenvio(db(), false);
    expect(plano.redefinir.map((c) => c.user_id)).toContain(u1);
    expect(plano.redefinir.map((c) => c.user_id)).not.toContain(u2);
    gancho.chamadas = 0;
    gancho.antes = () => vincularDireto(f2, u2);
    await expect(reenviar(plano.redefinir.length)).rejects.toMatchObject({ motivo: 'mudou' });
    expect(gancho.chamadas).toBe(plano.redefinir.length);
    for (const u of [u1, u2]) expect((await conta(u)).password_hash).toBe(HASH_ANTIGO);

    // 2) troca no meio: sai uma, entra outra, a contagem fica igual
    plano = await planoReenvio(db(), false);
    expect(plano.redefinir.map((c) => c.user_id)).toEqual(expect.arrayContaining([u1, u2]));
    gancho.chamadas = 0;
    gancho.antes = async () => {
      await db().execute(sql`DELETE FROM rh_user_profile WHERE user_id = ${u1}`);
      await vincularDireto(f3, u3);
    };
    await expect(reenviar(plano.redefinir.length)).rejects.toMatchObject({ motivo: 'mudou' });
    expect(gancho.chamadas).toBe(plano.redefinir.length);
    for (const u of [u1, u2, u3]) expect((await conta(u)).password_hash).toBe(HASH_ANTIGO);

    // 3) nada muda no meio: aplica, com um hash por conta e nenhum a mais
    plano = await planoReenvio(db(), false);
    gancho.chamadas = 0;
    const { resultado } = await reenviar(plano.redefinir.length);
    expect(gancho.chamadas).toBe(plano.redefinir.length);
    expect(resultado.redefinidas).toBe(plano.redefinir.length);
    expect(resultado.contas).toEqual(expect.arrayContaining([u2, u3]));
    expect(resultado.contas).not.toContain(u1);
    expect(await conferirSenha('06051992', String((await conta(u2)).password_hash))).toBe(true);
    expect((await conta(u1)).password_hash).toBe(HASH_ANTIGO);
  }, 120_000);
});
