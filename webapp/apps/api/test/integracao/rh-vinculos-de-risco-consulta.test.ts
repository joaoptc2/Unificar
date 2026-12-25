/**
 * sql/consultas/rh-vinculos-de-risco-producao.sql (PDR1; junção da etapa 6a,
 * 25/12/2026): a consulta somente leitura da etapa 11 que acha o que o PDR1
 * já pode ter feito em produção — quem opera o RH no PHP vincula a um
 * funcionário a conta de um administrador sem 2FA, ou a de uma pessoa com
 * grupos e permissões, e redefine a senha dela para a data de nascimento
 * (docs/porte-rh.md §6).
 *
 * No banco de testes, com contas e funcionários fictícios: o caso do PDR1 (o
 * administrador sem 2FA vinculado, com a troca pendente) aparece nos blocos 1
 * e 2; o administrador com 2FA, não; o administrador sem vínculo com a troca
 * pendente, só no bloco 2; a conta comum vinculada (só o preset funcionario
 * do RH e o módulo de uso pessoal), não; a vinculada num grupo e a vinculada
 * com concessão fora do preset, no bloco 3; a negação não conta. Sem nenhum
 * desses casos, as contas daqui não aparecem em bloco nenhum. A saída só tem
 * ids, contagens e marcas 0/1: nenhum nome, login ou e-mail.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { RAIZ } from '../apoio/servidorPhp';

const P = 'int6avr_';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const CPFS = ['00000008371', '00000008372', '00000008373', '00000008374', '00000008375', '00000008376'];

let banco: Banco;
const contas = {
  pdr1: 0,
  adminCom2fa: 0,
  adminSemVinculo: 0,
  comum: 0,
  noGrupo: 0,
  comConcessao: 0,
  soNegacao: 0,
};
const funcionarios: Partial<Record<keyof typeof contas, number>> = {};
let grupo = 0;

type Linha = Record<string, unknown>;
async function executar(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}
async function inserir(q: ReturnType<typeof sql>): Promise<number> {
  const [r] = (await banco.db.execute(q)) as unknown as [{ insertId: number }];
  return Number(r.insertId);
}

async function limpar(): Promise<void> {
  await executar(
    sql`DELETE FROM rh_user_profile WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await executar(sql`DELETE FROM permission_grants WHERE subject_type = 'user'
                       AND subject_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`);
  await executar(sql`DELETE FROM user_groups WHERE name LIKE ${`${P}%`}`);
  await executar(sql`DELETE FROM users WHERE username LIKE ${`${P}%`}`);
  await executar(
    sql`DELETE FROM rh_employees WHERE cpf IN (${sql.join(
      CPFS.map((c) => sql`${c}`),
      sql`, `,
    )})`,
  );
}

async function conta(nome: string, admin: boolean, com2fa: boolean, trocaPendente: boolean): Promise<number> {
  return inserir(sql`
    INSERT INTO users (name, username, email, password_hash, is_admin, active, two_factor_enabled, force_password_change)
    VALUES (${`${P}${nome}`}, ${`${P}${nome}`}, ${`${P}${nome}@example.com`}, NULL, ${admin ? 1 : 0}, 1,
            ${com2fa ? 1 : 0}, ${trocaPendente ? 1 : 0})`);
}

async function vincular(chave: keyof typeof contas, cpf: string): Promise<void> {
  const f = await inserir(sql`
    INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, contract_type, status)
    VALUES (${`${P}funcionario ${chave}`}, ${cpf}, '1990-05-10', 'O', '2020-01-01', 'CLT', 'ativo')`);
  funcionarios[chave] = f;
  await executar(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${contas[chave]}, ${f})`);
}

async function conceder(
  chave: keyof typeof contas,
  modulo: string,
  perm: string,
  permitido = true,
): Promise<void> {
  await executar(sql`
    INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
    VALUES ('user', ${contas[chave]}, ${modulo}, ${perm}, ${permitido ? 1 : 0})`);
}

beforeAll(async () => {
  banco = criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: BANCO,
  });
  await limpar();
});

afterAll(async () => {
  await limpar();
  await banco.encerrar();
});

function rodarConsulta(): { saida: string; linhas: string[] } {
  const conexao = [
    ...(process.env.DB_HOST ? ['-h', process.env.DB_HOST, '-P', process.env.DB_PORT ?? '3306'] : []),
    '-u',
    process.env.DB_USER ?? 'root',
    ...(process.env.DB_PASSWORD ? [`-p${process.env.DB_PASSWORD}`] : []),
  ];
  const saida = execFileSync('mariadb', [...conexao, BANCO], {
    input: readFileSync(join(RAIZ, 'sql/consultas/rh-vinculos-de-risco-producao.sql')),
    encoding: 'utf8',
  });
  return { saida, linhas: saida.split('\n') };
}

/**
 * As linhas de um bloco (depois do cabeçalho), como números. O cliente
 * `mariadb` em lote não escreve nada para um resultado vazio, nem o
 * cabeçalho: sem ele, o bloco não tem linha.
 */
function bloco(linhas: string[], cabecalho: string): number[][] {
  const inicio = linhas.indexOf(cabecalho);
  if (inicio < 0) return [];
  const fim = linhas.findIndex(
    (l, i) => i > inicio && (l.trim() === '' || /^[a-z_]+(\t[a-z_0-9]+)+$/.test(l)),
  );
  return linhas.slice(inicio + 1, fim < 0 ? undefined : fim).map((l) => l.split('\t').map(Number));
}

const CAB1 = 'conta_id\tfuncionario_id\tativa\ttroca_pendente\tcom_2fa';
const CAB2 = 'conta_id\tativa\tvinculada\tja_entrou';
const CAB3 = 'conta_id\tfuncionario_id\tativa\tgrupos\tconcessoes\ttroca_pendente';

describe('sql/consultas/rh-vinculos-de-risco-producao.sql (PDR1)', () => {
  it('sem os casos do PDR1, nenhuma conta daqui aparece', async () => {
    contas.comum = await conta('comum', false, false, false);
    await vincular('comum', CPFS[0]!);
    await conceder('comum', 'rh', 'my.view');
    await conceder('comum', 'rh', 'requests.create');
    await conceder('comum', 'meu', 'profile.view');
    contas.adminCom2fa = await conta('admin2fa', true, true, false);
    const { saida, linhas } = rodarConsulta();
    const nossas = new Set(Object.values(contas).filter((x) => x > 0));
    for (const cab of [CAB1, CAB2, CAB3]) {
      expect(bloco(linhas, cab).filter(([id]) => nossas.has(id!))).toEqual([]);
    }
    // O resumo sai sempre, mesmo com os três blocos vazios.
    expect(linhas).toContain(
      'vinculos_com_administrador\tadministradores_sem_2fa_com_troca_pendente\tvinculadas_nao_comuns',
    );
    expect(saida).not.toContain(P);
  });

  it('o caso do PDR1 nos blocos 1 e 2; o sem vínculo só no 2; grupo e concessão no 3; a negação não', async () => {
    // PDR1: o administrador sem 2FA ligado a um funcionário, senha redefinida (troca pendente).
    contas.pdr1 = await conta('pdr1', true, false, true);
    await vincular('pdr1', CPFS[1]!);
    contas.adminSemVinculo = await conta('adminsemvinculo', true, false, true);
    contas.noGrupo = await conta('nogrupo', false, false, true);
    await vincular('noGrupo', CPFS[2]!);
    grupo = await inserir(sql`INSERT INTO user_groups (name) VALUES (${`${P}gestores`})`);
    await executar(
      sql`INSERT INTO user_group_members (group_id, user_id) VALUES (${grupo}, ${contas.noGrupo})`,
    );
    contas.comConcessao = await conta('comconcessao', false, false, false);
    await vincular('comConcessao', CPFS[3]!);
    await conceder('comConcessao', 'rh', 'my.view');
    await conceder('comConcessao', 'documentos', 'documents.view');
    contas.soNegacao = await conta('sonegacao', false, false, false);
    await vincular('soNegacao', CPFS[4]!);
    await conceder('soNegacao', 'documentos', 'documents.view', false);

    const { saida, linhas } = rodarConsulta();
    const contagem =
      linhas[
        linhas.indexOf(
          'vinculos_com_administrador\tadministradores_sem_2fa_com_troca_pendente\tvinculadas_nao_comuns',
        ) + 1
      ]!.split('\t').map(Number);
    expect(contagem[0]).toBeGreaterThanOrEqual(1);
    expect(contagem[1]).toBeGreaterThanOrEqual(2);
    expect(contagem[2]).toBeGreaterThanOrEqual(2);

    const nossas = new Set(Object.values(contas).filter((x) => x > 0));
    const daqui = (cab: string) => bloco(linhas, cab).filter(([id]) => nossas.has(id!));
    expect(daqui(CAB1)).toEqual([[contas.pdr1, funcionarios.pdr1!, 1, 1, 0]]);
    expect(daqui(CAB2).sort((a, b) => a[0]! - b[0]!)).toEqual(
      [
        [contas.pdr1, 1, 1, 0],
        [contas.adminSemVinculo, 1, 0, 0],
      ].sort((a, b) => a[0]! - b[0]!),
    );
    expect(daqui(CAB3).sort((a, b) => a[0]! - b[0]!)).toEqual(
      [
        [contas.noGrupo, funcionarios.noGrupo!, 1, 1, 0, 1],
        [contas.comConcessao, funcionarios.comConcessao!, 1, 0, 1, 0],
      ].sort((a, b) => a[0]! - b[0]!),
    );
    // LGPD: nenhum nome, login ou e-mail na saída.
    expect(saida).not.toContain(P);
    expect(saida).not.toContain('@example.com');
  });
});
