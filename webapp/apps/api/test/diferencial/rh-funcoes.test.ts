/**
 * Diferenciais das funções do RH, parte (a) (docs/porte-rh.md §7.1): cada
 * cálculo do porte contra o PHP de verdade (test/diferencial/php/rh.php):
 * Sanitize::string/cpf/isValidCpf/formatCpf/date/email/phone/int, o (int)
 * dos pontos, a conversão do salário, a senha padrão, a janela de
 * nascimento (14 a 100 anos) e o motivo de ficar fora do reenvio, com
 * entradas fixas e sorteadas.
 *
 * Só dados fictícios (CPF no padrão 000.000.0XX-XX, e-mails @example.com).
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import {
  motivoForaDoReenvio,
  nascimentoValido,
  senhaPadrao,
  type ContaParaReenvio,
} from '../../src/modulos/rh/acessos';
import { escolher, sorteador } from '../apoio/nucleo';
import { CONFIG_PHP } from '../apoio/servidorPhp';

const aqui = dirname(fileURLToPath(import.meta.url));
const HARNESS = resolve(aqui, 'php/rh.php');

function php<T = unknown>(consultas: Record<string, unknown>[]): T[] {
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [HARNESS], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: {
      ...process.env,
      UNIFICAR_CONFIG: CONFIG_PHP,
      UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
      TZ: 'America/Sao_Paulo',
    },
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

const r = sorteador(6101);
const PEDACOS = [
  ' ',
  '\t',
  '\n',
  '\r\n',
  '\0',
  '0',
  '1',
  '9',
  '.',
  ',',
  '-',
  '/',
  '(',
  ')',
  '+',
  'a',
  'Z',
  'ç',
  'R$',
  '2026',
  '02',
  '31',
  '13',
  '@',
  'example.com',
  '<b>',
  '%',
  ':',
];
const sorteados = (n: number) =>
  Array.from({ length: n }, () =>
    Array.from({ length: 1 + Math.floor(r() * 8) }, () => escolher(r, PEDACOS)).join(''),
  );

const CPFS = [
  '000.000.001-91',
  '00000000191',
  '000.000.002-72',
  '000.000.001-90',
  '000.000.000-00',
  '',
  'abc',
  '000.000.0011-91',
  ' 000 000 001 91 ',
];
const DATAS = [
  '2026-02-28',
  '2026-02-29',
  '2024-02-29',
  '28/02/2026',
  '31/04/2026',
  '1/2/2026',
  '01/02/26',
  '2026-13-01',
  '0000-00-00',
  '',
  'x',
  ' 2026-01-05 ',
  '05/01/2026 10:00',
  '2026-1-5',
];
const EMAILS = [
  ' TESTE@EXAMPLE.COM ',
  'teste@example.com',
  'sem-arroba',
  'a@b',
  'pessoa.ficticia+rh@example.com',
  '',
  '<x>@example.com',
  // fid1-01 (revisão 1): os caracteres raros que o FILTER_VALIDATE_EMAIL aceita
  // ou recusa e o z.email() decidia diferente
  'a&b@example.com',
  "o'brien@example.com",
  'a!b#c$d%e@example.com',
  'x*y=z?^_`{|}~@example.com',
  'abc.@example.com',
  '.abc@example.com',
  'a..b@example.com',
  '"aspas"@example.com',
  'a@exa_mple.com',
  'a@-example.com',
  'a@example',
  'a@[127.0.0.1]',
  'ção@example.com',
  'a b@example.com',
  `${'l'.repeat(64)}@example.com`,
  `${'l'.repeat(65)}@example.com`,
  `a@${'d'.repeat(63)}.example.com`,
  `a@${'d'.repeat(64)}.example.com`,
];
const FONES = ['(11) 9999-0000 ramal', '+55 11 90000-0000', 'abc', '', '1a2b3c'];
const INTS = ['R$ 1.234', '12abc3', '-5', '--5', '5-3', '', 'abc', ' 42 ', '1e3', '0x1A', '9999999999'];
const SALARIOS = [
  '1.234,56',
  '1234.56',
  '1234,5',
  'abc',
  '',
  '1.234.567,89',
  ',5',
  '12,',
  'R$ 10,00',
  '1e3',
  ' 7 ',
];

describe('Sanitize (H/Sanitize.php) × porte', () => {
  it('string, cpf, data, e-mail, telefone, int e o (int) dos pontos — fixos e sorteados', () => {
    const extra = sorteados(300);
    const [s, cpf, data, email, fone, int, intCast, sal] = php<unknown[]>([
      { tipo: 'string', valores: [...extra, ' a ', 'a\r\nb', 'x\0y'] },
      { tipo: 'cpf', valores: [...CPFS, ...extra] },
      { tipo: 'data', valores: [...DATAS, ...extra] },
      { tipo: 'email', valores: [...EMAILS, ...extra] },
      { tipo: 'telefone', valores: [...FONES, ...extra] },
      { tipo: 'int', valores: [...INTS, ...extra] },
      { tipo: 'intCast', valores: [...INTS, ...extra] },
      { tipo: 'salario', valores: [...SALARIOS, ...extra] },
    ]);
    expect(s).toEqual([...extra, ' a ', 'a\r\nb', 'x\0y'].map((v) => RH.stringRh(v)));
    expect(cpf).toEqual(
      [...CPFS, ...extra].map((v) => ({
        digitos: RH.cpfDigitos(v),
        valido: RH.cpfValido(v),
        formatado: RH.formatarCpf(v),
      })),
    );
    expect(data).toEqual([...DATAS, ...extra].map((v) => RH.dataRh(v)));
    expect(email).toEqual([...EMAILS, ...extra].map((v) => RH.CampoEmail.parse(v)));
    expect(fone).toEqual([...FONES, ...extra].map((v) => RH.CampoTelefone.parse(v)));
    expect(int).toEqual([...INTS, ...extra].map((v) => RH.intRh(v)));
    expect(intCast).toEqual([...INTS, ...extra].map((v) => RH.intCastPhp(v)));
    expect(sal).toEqual([...SALARIOS, ...extra].map((v) => RH.salarioPhp(v)));
  });
});

describe('EmployeeAccess (H/EmployeeAccess.php) × acessos.ts', () => {
  it('senha padrão: ddmmaaaa do nascimento, senão os dígitos do CPF', () => {
    const funcionarios = [
      { birth_date: '1990-02-01', cpf: '000.000.001-91' },
      { birth_date: null, cpf: '000.000.001-91' },
      { birth_date: '', cpf: '00000000272' },
      { birth_date: '2000-12-31', cpf: '' },
    ];
    const [p] = php<string[]>([{ tipo: 'senhaPadrao', funcionarios }]);
    expect(p).toEqual(funcionarios.map((f) => senhaPadrao({ birthDate: f.birth_date, cpf: f.cpf })));
  });

  it('nascimento válido: entre 14 e 100 anos, data exata (meses curtos, 29/02)', () => {
    const dias = ['2026-12-24', '2026-02-28', '2024-02-29', '2027-03-31'];
    const valores = [
      null,
      '',
      '2012-12-24',
      '2012-12-25',
      '1926-12-24',
      '1926-12-23',
      '2010-02-28',
      '2010-02-29',
      '1924-02-29',
      '2013-03-31',
      '2013-02-28',
      '24/12/2000',
      '2000-1-1',
      '0000-00-00',
      ...Array.from({ length: 60 }, () => {
        const ano = 1915 + Math.floor(r() * 115);
        const mes = 1 + Math.floor(r() * 12);
        const dia = 1 + Math.floor(r() * 31);
        return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
      }),
    ];
    for (const hoje of dias) {
      const [p] = php<boolean[]>([{ tipo: 'nascimentoValido', valores, hoje }]);
      expect(p, hoje).toEqual(valores.map((v) => nascimentoValido(v, hoje)));
    }
  });

  it('motivo de ficar fora do reenvio, na ordem do PHP, com os dois escopos', () => {
    const base: ContaParaReenvio = {
      user_id: 1,
      username: '00000000191',
      is_admin: 0,
      active: 1,
      auth_source: 'local',
      moodle_user_id: null,
      senha: 'outro',
      employee_id: 1,
      full_name: 'Pessoa Fictícia',
      cpf: '000.000.001-91',
      birth_date: '1990-02-01',
      status: 'ativo',
      anonymized_at: null,
      department_id: null,
    };
    const variacoes: Partial<ContaParaReenvio>[] = [
      {},
      { senha: 'custo_12' },
      { is_admin: 1 },
      { anonymized_at: '2026-01-01 00:00:00' },
      { username: 'anon_5_1' },
      { active: 0 },
      { status: 'afastado' },
      { status: 'desligado' },
      { status: '' },
      { senha: 'sem_senha', moodle_user_id: 9 },
      { senha: 'sem_senha', auth_source: 'moodle' },
      { senha: 'sem_senha' },
      { username: 'outro.login' },
      { cpf: '123' },
      { birth_date: null },
      { birth_date: '2020-01-01' },
      { is_admin: 1, active: 0, status: 'afastado' },
    ];
    const contas = variacoes.map((v) => ({ ...base, ...v }));
    for (const todos of [false, true]) {
      const [p] = php<(string | null)[]>([
        { tipo: 'motivoForaDoReenvio', contas, todos, hoje: '2026-12-24' },
      ]);
      expect(p, String(todos)).toEqual(contas.map((c) => motivoForaDoReenvio(c, todos, '2026-12-24')));
    }
  });
});
