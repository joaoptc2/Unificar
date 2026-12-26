/**
 * Conferência final da parte (c) do RH (docs/porte-rh-parte-c.md, §21): o
 * requisito que a crítica de completude achou sem teste próprio.
 *
 *  - RHC25 com a DR19 da parte (a): a conta com o perfil da comissão de
 *    ética (o preset `comissao`: `complaints.view` + `complaints.respond`,
 *    fora do preset `rh`) não é "conta comum". O RH não a vincula pelo CPF a
 *    um funcionário (422, nada gravado, senha intacta) nem lhe redefine a
 *    senha quando já está vinculada (quem age com o perfil `rh` não tem as
 *    chaves do canal: 403), e quem só tem o perfil `rh` não abre o canal
 *    (403 na lista da comissão), como no roteiro RH-48.
 *
 * Dados fictícios: nomes com o prefixo rh6f_, CPF no padrão 000.000.0XX-XX,
 * e-mails @example.com.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expandir, presetsDoModulo, RH } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'rh6f_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
/** Os números dos CPFs fictícios desta suíte (nenhum outro arquivo usa). */
const N_VINCULO = 93;
const N_REDEFINIR = 94;

let amb: AmbienteTeste;
let sessaoRh: Sessao;
const db = () => amb.deps.banco.db;

type Linha = Record<string, unknown>;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}

/** CPF fictício válido 000.000.0NN-DV, só os dígitos. */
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

async function inserirFuncionario(nome: string, n: number): Promise<number> {
  await db().execute(
    sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, admission_date, contract_type, status)
        VALUES (${`${P}${nome}`}, ${cpfFicticio(n)}, '1990-02-01', 'O',
                ${`${P}${nome.toLowerCase()}@example.com`}, '2020-01-01', 'CLT', 'ativo')`,
  );
  const [l] = await q(
    sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticio(n)} ORDER BY id DESC LIMIT 1`,
  );
  return Number(l?.id);
}

async function contaDaComissao(n: number, hash: string): Promise<number> {
  const id = await criarUsuario(db(), {
    username: cpfFicticio(n),
    hash,
    nome: `Comissão ${n}`,
    email: `${P}comissao${n}@example.com`,
  });
  await conceder(db(), 'user', id, 'rh', expandir('rh', presetsDoModulo('rh').comissao!.chaves));
  return id;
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
    await db().execute(sql`DELETE FROM rh_user_profile WHERE employee_id IN (${lista})`);
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  for (const n of [N_VINCULO, N_REDEFINIR]) {
    const cpf = cpfFicticio(n);
    await db().execute(
      sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id IN (SELECT id FROM users WHERE username = ${cpf})`,
    );
    await db().execute(
      sql`DELETE FROM rh_user_profile WHERE user_id IN (SELECT id FROM users WHERE username = ${cpf})`,
    );
    await db().execute(sql`DELETE FROM users WHERE username = ${cpf}`);
  }
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limpar();
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  const rh = await criarUsuario(db(), {
    username: `${P}rh`,
    hash,
    nome: 'Pessoa do RH',
    email: `${P}rh@example.com`,
  });
  await conceder(db(), 'user', rh, 'rh', expandir('rh', presetsDoModulo('rh').rh!.chaves));
  await limparTentativas(amb.deps);
  sessaoRh = (await entrar(amb.app, `${P}rh`, SENHA)).sessao!;
}, 120_000);

afterAll(async () => {
  await limpar();
  await db().execute(
    sql`DELETE FROM audit_log WHERE module = 'rh' AND details LIKE '%conta_com_permissoes%'`,
  );
  await limparFixtures(db(), P);
  await amb?.encerrar();
});

const comoRh = (method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) =>
  amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...(payload !== undefined ? { payload } : {}),
    ...comSessao(sessaoRh),
  });

describe('RHC25 + DR19: a conta da comissão não é conta comum para o RH', () => {
  it('o preset comissao fica fora do rh, e quem só tem o rh não abre o canal', async () => {
    const presets = presetsDoModulo('rh');
    const doRh = new Set(expandir('rh', presets.rh!.chaves));
    for (const chave of expandir('rh', presets.comissao!.chaves)) expect(doRh.has(chave), chave).toBe(false);
    expect((await comoRh('GET', '/denuncias')).statusCode).toBe(403);
  });

  it('pelo CPF, o RH não vincula a conta da comissão nem troca a senha dela', async () => {
    const hash = await gerarHashSenha('Outra@Senha9');
    const comissao = await contaDaComissao(N_VINCULO, hash);
    const funcionario = await inserirFuncionario('ComissaoCpf', N_VINCULO);

    const r = await comoRh('POST', `/funcionarios/${funcionario}/acesso`, {});
    expect(r.statusCode, r.body).toBe(422);
    expect(r.body).toContain(
      RH.MENSAGENS_RH.acessoVinculoRecusadoPermissoes(cpfFicticio(N_VINCULO)).slice(0, 30),
    );
    expect(await q(sql`SELECT 1 FROM rh_user_profile WHERE employee_id = ${funcionario}`)).toHaveLength(0);
    const [u] = await q(sql`SELECT password_hash, active FROM users WHERE id = ${comissao}`);
    expect(u!.password_hash).toBe(hash);
    expect(Number(u!.active)).toBe(1);
    const [a] = await q(
      sql`SELECT details FROM audit_log WHERE action = 'employee_access.link_refused' AND entity_id = ${String(comissao)} ORDER BY id DESC LIMIT 1`,
    );
    expect(String(a?.details)).toContain('conta_com_permissoes');
  });

  it('já vinculada, quem age com o perfil rh não redefine a senha da conta da comissão', async () => {
    const hash = await gerarHashSenha('Outra@Senha9');
    const comissao = await contaDaComissao(N_REDEFINIR, hash);
    const funcionario = await inserirFuncionario('ComissaoRedefinir', N_REDEFINIR);
    await db().execute(
      sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${comissao}, ${funcionario})`,
    );

    const r = await comoRh('POST', `/funcionarios/${funcionario}/acesso/redefinir`, {});
    expect(r.statusCode, r.body).toBe(403);
    const [u] = await q(sql`SELECT password_hash FROM users WHERE id = ${comissao}`);
    expect(u!.password_hash).toBe(hash);
  });
});
