/**
 * Regressões da revisão 2 da parte (c) do RH fora do canal
 * (docs/porte-rh-parte-c.md, "Revisão, rodada 2"): cada caso falhava com o
 * defeito e passa com a correção.
 *
 *  - seg2-04: a anonimização apaga os avisos de aniversário com o nome da
 *    pessoa e tira da fila de e-mail o que ia para o endereço dela
 *    (destinatário, nome e assunto);
 *
 * Dados fictícios.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { avisoTrazONome } from '../../src/modulos/rh/anonimizacaoParteC';
import { passoAniversarios } from '../../src/modulos/rh/aniversariantes';
import { enfileirar } from '../../src/nucleo/email/fila';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'rh6t_';
const SENHA = 'Senha@Forte1';
type Quem = 'gestor' | 'func';
const CHAVES: Record<Quem, string[]> = {
  gestor: [
    'employees.view',
    'employees.delete',
    'birthdays.view',
    'announcements.view',
    'announcements.create',
    'announcements.edit',
    'surveys.view',
    'surveys.create',
    'surveys.edit',
    'talent_pool.view',
    'talent_pool.export',
    'recruitment.view',
    'recruitment.create',
    'recruitment.edit',
  ],
  func: ['my.view', 'announcements.view', 'surveys.view', 'birthdays.view'],
};
const ids = {} as Record<Quem, number>;
const sessoes = {} as Record<Quem, Sessao>;
let amb: AmbienteTeste;
let pasta = '';
const db = () => amb.deps.banco.db;
type Linha = Record<string, unknown>;
async function q(c: ReturnType<typeof sql>): Promise<Linha[]> {
  return ((await db().execute(c)) as unknown as [Linha[]])[0];
}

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
  extra: Record<string, string | number | null> = {},
): Promise<number> {
  const campos: Record<string, string | number | null> = {
    full_name: `${P}${nome}`,
    cpf: cpfFicticio(n),
    birth_date: '1990-02-01',
    gender: 'O',
    email: `${P}${nome.toLowerCase().replace(/\s+/g, '.')}@example.com`,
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

async function limpar(): Promise<void> {
  await db().execute(sql`DELETE FROM rh_announcements WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_surveys WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_candidates WHERE email LIKE ${`${P}%`} OR full_name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_recruitment_jobs WHERE title LIKE ${`${P}%`}`);
  await db().execute(
    sql`DELETE FROM notifications WHERE title LIKE ${`%${P}%`} OR message LIKE ${`%${P}%`} OR user_id IN (${ids.gestor ?? 0}, ${ids.func ?? 0})`,
  );
  await db().execute(
    sql`DELETE FROM mail_queue WHERE subject LIKE ${`%${P}%`} OR to_email LIKE ${`${P}%`} OR (module = 'rh' AND ref_type IN ('announcement','survey') AND ref_id IN (SELECT id FROM rh_announcements WHERE title LIKE ${`${P}%`}))`,
  );
  const emps = (
    await q(
      sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`} OR email LIKE ${`${P}%`} OR cpf LIKE 'ANON%'`,
    )
  ).map((l) => Number(l.id));
  if (emps.length) {
    const lista = sql.join(
      emps.map((e) => sql`${e}`),
      sql`, `,
    );
    await db().execute(sql`DELETE FROM rh_user_profile WHERE employee_id IN (${lista})`);
    await db().execute(sql`DELETE FROM rh_employee_records WHERE employee_id IN (${lista})`);
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6t-'));
  amb = await montarAmbiente({
    extra: { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') },
  });
  await limparFixtures(db(), P);
  await limpar();
  const hash = await gerarHashSenha(SENHA);
  for (const quem of Object.keys(CHAVES) as Quem[]) {
    const login = `${P}${quem}`;
    ids[quem] = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
      admin: false,
    });
    await conceder(db(), 'user', ids[quem], 'rh', CHAVES[quem]);
    await limparTentativas(amb.deps);
    sessoes[quem] = (await entrar(amb.app, login, SENHA)).sessao!;
  }
}, 120_000);

afterAll(async () => {
  if (amb) {
    await limpar();
    await db().execute(sql`DELETE FROM audit_log WHERE user_id IN (${ids.gestor ?? 0}, ${ids.func ?? 0})`);
    await limparFixtures(db(), P);
    await amb.encerrar();
  }
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

const chamar = (quem: Quem, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  amb.app.inject({
    method,
    url: `${API}/rh${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...comSessao(sessoes[quem]),
  });

// ---------------------------------------------------------------------------
describe('seg2-04: a anonimização alcança os avisos de aniversário e a fila de e-mail', () => {
  it('avisoTrazONome: lista inteira, caixa e acento, aviso cortado e aviso de outro assunto', () => {
    const aviso = 'Hoje fazem aniversário: Ana Souza, Beatriz Lima.';
    expect(avisoTrazONome(aviso, ['Beatriz Lima'])).toBe(true);
    expect(avisoTrazONome('Hoje fazem aniversário: ANA SOUZA.', ['Ána Souza'])).toBe(true);
    expect(avisoTrazONome(aviso, ['Beatriz'])).toBe(false);
    expect(avisoTrazONome(aviso, ['Lima'])).toBe(false);
    // Cortado por caberNoAviso: o último nome pode vir pela metade.
    expect(avisoTrazONome('Hoje fazem aniversário: Ana Souza, Bea…', ['Beatriz Lima'])).toBe(true);
    expect(avisoTrazONome('Hoje fazem aniversário: Ana Souza, Bea…', ['Bernardo Dias'])).toBe(false);
    expect(avisoTrazONome('Outro aviso: Beatriz Lima.', ['Beatriz Lima'])).toBe(false);
    expect(avisoTrazONome(aviso, [''])).toBe(false);
  });

  it('o atacante não acha nome nem endereço em notifications nem em mail_queue', async () => {
    const agora = new Date().toLocaleString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const [mes, dia] = [agora.slice(5, 7), agora.slice(8, 10)];
    const nome = `${P}Aniversariante Hoje`;
    const email = `${P}aniversariante.hoje@example.com`;
    const emailConta = `${P}conta.aniversariante@example.com`;
    const f = await inserirFuncionario('Aniversariante Hoje', 81, { birth_date: `1990-${mes}-${dia}` });
    const conta = await criarUsuario(db(), {
      username: `${P}aniv`,
      hash: await gerarHashSenha(SENHA),
      nome,
      email: emailConta,
      admin: false,
    });
    await db().execute(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${conta}, ${f})`);
    // O aviso do dia, como a rotina grava (o gestor tem birthdays.view).
    await db().execute(
      sql`DELETE FROM notifications WHERE module = 'rh' AND title = 'Aniversariante(s) do dia!' AND user_id = ${ids.gestor}`,
    );
    await passoAniversarios({ db: db(), simular: false });
    const avisos = await q(
      sql`SELECT id, message FROM notifications WHERE user_id = ${ids.gestor} AND message LIKE ${`%${nome}%`}`,
    );
    expect(avisos.length).toBeGreaterThan(0);
    // Um aviso antigo de outra pessoa (outro mês) fica.
    const outroMes = Number(mes) === 1 ? 2 : 1;
    await db().execute(sql`
      INSERT INTO notifications (user_id, module, type, title, message, link)
      VALUES (${ids.gestor}, 'rh', 'info', 'Aniversariante(s) do dia!', ${`Hoje fazem aniversário: ${P}Outra Pessoa.`},
              ${`index.php?m=rh&page=birthdays&month=${outroMes}`})`);
    // A fila: para o e-mail do funcionário, o da conta (com espaço e caixa) e um terceiro.
    for (const [para, nomePara, assunto] of [
      [email, nome, `${P}Comunicado para ${nome}`],
      [emailConta, nome, `${P}Pesquisa`],
      [`${P}terceiro@example.com`, 'Terceira Pessoa', `${P}Outro assunto`],
    ] as const) {
      await enfileirar(db(), { para, nomePara, assunto, html: '<p>x</p>', modulo: 'rh' });
    }
    // enfileirar apara o endereço; grava-se um com espaço e caixa direto, como o PHP gravaria.
    await db().execute(sql`
      INSERT INTO mail_queue (to_email, to_name, subject, body_html, module, status, reserved_by, reserved_at)
      VALUES (${` ${email.toUpperCase()}`}, ${nome}, ${`${P}Lembrete`}, '<p>y</p>', 'rh', 'pending', 'executor-teste', NOW())`);

    await db().execute(sql`UPDATE rh_employees SET status = 'desligado' WHERE id = ${f}`);
    const r = await chamar('gestor', 'POST', `/funcionarios/${f}/anonimizar`, {});
    expect(r.statusCode, r.body).toBe(200);

    const achou = await q(sql`
      SELECT 'aviso' AS t FROM notifications WHERE title LIKE ${`%${nome}%`} OR message LIKE ${`%${nome}%`}
      UNION ALL SELECT 'fila' FROM mail_queue
       WHERE LOWER(TRIM(to_email)) IN (${email}, ${emailConta}) OR to_name LIKE ${`%${nome}%`}
          OR subject LIKE ${`%${nome}%`}`);
    expect(achou).toEqual([]);
    // O que não é da pessoa continua.
    expect(
      await q(
        sql`SELECT id FROM notifications WHERE message = ${`Hoje fazem aniversário: ${P}Outra Pessoa.`}`,
      ),
    ).toHaveLength(1);
    expect(
      await q(sql`SELECT id FROM mail_queue WHERE to_email = ${`${P}terceiro@example.com`}`),
    ).toHaveLength(1);
  });
});
