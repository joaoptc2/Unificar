/**
 * Auditoria do cadastro de funcionários do RH só com ids e nomes de campos
 * (correção urgente U2 da migração total, 12/12/2026), contra o PHP de
 * verdade (php -S).
 *
 * Antes, o cadastro, a edição, a exclusão e a anonimização LGPD gravavam em
 * audit_log a linha inteira do funcionário (old/new com nome, CPF,
 * nascimento, telefone, endereço, e-mail); a troca de CPF gravava o CPF
 * antigo e o novo (employee_access.rename). Depois da anonimização o dado
 * pessoal continuava na auditoria. Agora o RH grava, como o resto do sistema
 * para LGPD, só a ação, os ids e os NOMES dos campos ({"campos": [...]}).
 *
 * O mesmo vale para o que fica em volta da ficha e leva dado dela ou texto
 * digitado sobre a pessoa: a edição de vencimento (o título do vencimento do
 * conselho tem o número do conselho), as férias (observações) e os pontos
 * (motivo). E a anonimização tira o número do conselho do vencimento e da
 * agenda, onde o cadastro o copiou.
 *
 * Também o script de produção scripts/rh-auditoria-reescrever.php (sem
 * --aplicar só conta e lista ids; com --aplicar reescreve as linhas antigas
 * e o título do vencimento do conselho de quem já foi anonimizado) e a
 * consulta somente leitura sql/consultas/rh-auditoria-producao.sql.
 *
 * Dados fictícios (prefixo durgb2_, CPFs 000.000.044-21, 000.000.045-02 e
 * 000.000.052-31, nº de conselho 7654321), apagados no fim. A auditoria é
 * lida inteira (todos os módulos), não só a do RH.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarPhp } from '../apoio/php';
import { CONFIG_PHP, ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'durgb2_';
const SENHA = 'Senha@Forte1';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';

/** Valores pessoais fictícios: nenhum deles pode aparecer na auditoria. */
const PESSOA = {
  nome: 'Pessoa Fictícia Durgbdois',
  nomeNovo: 'Pessoa Fictícia Durgbdois Renomeada',
  cpf: '00000004421',
  cpfNovo: '00000004502',
  nascimento: '1987-03-14',
  telefone: '(11) 93333-4421',
  telefoneNovo: '(11) 94444-4502',
  email: 'pessoa.durgbdois@example.com',
  emailNovo: 'pessoa.durgbdois.nova@example.com',
  rua: 'Rua Imaginária Durgbdois',
  ruaNova: 'Avenida Inventada Durgbdois',
  bairro: 'Bairro Ficção Durgbdois',
  cep: '09999-442',
};
/** Segunda pessoa (conselho, férias e pontos) e o número do conselho dela. */
const CPF_CONSELHO = '00000005231';
const CONSELHO = '7654321';
const formatado = (c: string) => `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
const brasileiro = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
/** Tudo o que não pode aparecer em audit_log, em todas as grafias que o PHP gravaria. */
const PROIBIDOS = [
  PESSOA.nome,
  'Durgbdois',
  PESSOA.cpf,
  PESSOA.cpfNovo,
  formatado(PESSOA.cpf),
  formatado(PESSOA.cpfNovo),
  PESSOA.nascimento,
  brasileiro(PESSOA.nascimento),
  PESSOA.telefone,
  PESSOA.telefoneNovo,
  '93333',
  '94444',
  PESSOA.email,
  PESSOA.emailNovo,
  'pessoa.durgbdois',
  PESSOA.rua,
  PESSOA.ruaNova,
  PESSOA.bairro,
  PESSOA.cep,
];

let amb: AmbienteTeste;
let php: ServidorPhp;
let admin: ClientePhp;
let adminId = 0;
let pastaDados = '';
let empId = 0;
/** Funcionários criados pelos testes: depois de anonimizados, nem o CPF nem o nome os acham. */
const criados = new Set<number>();

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}

function formulario(extra: Record<string, string> = {}): Record<string, string> {
  return {
    full_name: PESSOA.nome,
    cpf: formatado(PESSOA.cpf),
    birth_date: PESSOA.nascimento,
    gender: 'O',
    phone: PESSOA.telefone,
    email: PESSOA.email,
    address_street: PESSOA.rua,
    address_number: '42',
    address_complement: '',
    address_neighborhood: PESSOA.bairro,
    address_city: 'Cidade Fictícia',
    address_state: 'SP',
    address_zip: PESSOA.cep,
    job_position_id: '',
    department_id: '',
    admission_date: '2020-02-03',
    contract_type: 'CLT',
    status: 'ativo',
    regional_council: 'N/A',
    council_number: '',
    council_expiry: '',
    aso_admissional_date: '2026-01-10',
    aso_next_date: '2027-01-10',
    notes: 'Observação fictícia Durgbdois',
    ...extra,
  };
}

async function limpar(): Promise<void> {
  const emps = await consulta(
    sql`SELECT id FROM rh_employees WHERE cpf IN (${PESSOA.cpf}, ${PESSOA.cpfNovo}, ${CPF_CONSELHO}) OR full_name LIKE ${'%Durgbdois%'}`,
  );
  for (const id of [...emps.map((e) => Number(e.id)), ...criados]) {
    await consulta(sql`DELETE FROM users WHERE username LIKE ${`anon\\_${id}\\_%`}`);
    await consulta(sql`DELETE FROM rh_schedules WHERE employee_id = ${id}`);
    await consulta(sql`DELETE FROM rh_employees WHERE id = ${id}`);
  }
  if (empId) await consulta(sql`DELETE FROM users WHERE username LIKE ${`anon\\_${empId}\\_%`}`);
  await consulta(
    sql`DELETE FROM users WHERE username IN (${PESSOA.cpf}, ${PESSOA.cpfNovo}, ${CPF_CONSELHO})`,
  );
  await consulta(sql`DELETE FROM audit_log WHERE module = 'rh' AND details LIKE ${'%durgb2%'}`);
}

/** Linhas de audit_log do RH gravadas depois de `desde`. */
async function auditoriaDesde(desde: number): Promise<Linha[]> {
  return consulta(
    sql`SELECT id, action, entity, entity_id, details FROM audit_log WHERE module = 'rh' AND id > ${desde} ORDER BY id`,
  );
}
/** Todas as linhas de audit_log (de qualquer módulo) gravadas depois de `desde`. */
async function toda(desde: number): Promise<Linha[]> {
  return consulta(
    sql`SELECT id, module, action, entity, entity_id, details FROM audit_log WHERE id > ${desde} ORDER BY id`,
  );
}
async function ultimaAuditoria(): Promise<number> {
  const [l] = await consulta(sql`SELECT COALESCE(MAX(id), 0) AS m FROM audit_log`);
  return Number(l?.m ?? 0);
}
function semPessoal(linhas: Linha[], proibidos: string[] = PROIBIDOS): void {
  for (const l of linhas) {
    expect(l.details === null || typeof l.details === 'string', 'details vem como texto').toBe(true);
    const texto = typeof l.details === 'string' ? l.details : '';
    // Sem imprimir o conteúdo na falha: só a linha e qual dos valores proibidos apareceu.
    const achados = proibidos.map((p, i) => (texto.includes(p) ? i : -1)).filter((i) => i >= 0);
    expect(
      achados,
      `audit_log ${String(l.id)} ${String(l.action)} (${String(l.entity)}): valores pessoais nº`,
    ).toEqual([]);
  }
}
const detalhes = (l: Linha | undefined) =>
  typeof l?.details === 'string' ? (JSON.parse(l.details) as Record<string, unknown>) : null;

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limpar();
  const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]) as [string];
  adminId = await criarUsuario(amb.deps.banco.db, { username: `${P}adm`, hash, admin: true });
  pastaDados = mkdtempSync(join(tmpdir(), 'unificar-rh-auditoria-'));
  mkdirSync(join(pastaDados, 'logs'));
  mkdirSync(join(pastaDados, 'cache'));
  writeFileSync(
    join(pastaDados, 'config.php'),
    `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(pastaDados)};
return $c;
`,
  );
  php = await ServidorPhp.iniciar(
    BANCO,
    { UNIFICAR_CONFIG: join(pastaDados, 'config.php') },
    { sessoesProprias: true },
  );
  admin = new ClientePhp(php.url);
  await admin.entrar(`${P}adm`, SENHA);
});

afterAll(async () => {
  await php?.parar();
  if (pastaDados) rmSync(pastaDados, { recursive: true, force: true });
  if (amb) {
    await limpar();
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

describe('RH, funcionários: auditoria só com ids e nomes de campos (U2)', () => {
  it('cadastrar, editar, desligar, anonimizar e excluir não deixam nenhum valor pessoal em audit_log', async () => {
    const desde = await ultimaAuditoria();

    // 1. Cadastro (cria também o acesso ao portal, login = CPF)
    let r = await admin.postar('index.php?m=rh&page=employees&action=store', formulario());
    expect(
      r.avisos.map((a) => a.tipo),
      r.avisos.map((a) => a.texto).join(' | '),
    ).toContain('success');
    const [emp] = await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${PESSOA.cpf}`);
    empId = Number(emp?.id);
    expect(empId).toBeGreaterThan(0);
    criados.add(empId);

    // 2. Edição: nome, CPF (o login acompanha), telefone, e-mail e endereço
    r = await admin.postar(
      'index.php?m=rh&page=employees&action=update',
      formulario({
        id: String(empId),
        full_name: PESSOA.nomeNovo,
        cpf: formatado(PESSOA.cpfNovo),
        phone: PESSOA.telefoneNovo,
        email: PESSOA.emailNovo,
        address_street: PESSOA.ruaNova,
      }),
    );
    expect(
      r.avisos.map((a) => a.tipo),
      r.avisos.map((a) => a.texto).join(' | '),
    ).toContain('success');

    // 3. Desligamento (desativa o acesso) e 4. anonimização LGPD
    r = await admin.postar(
      'index.php?m=rh&page=employees&action=update',
      formulario({
        id: String(empId),
        full_name: PESSOA.nomeNovo,
        cpf: formatado(PESSOA.cpfNovo),
        phone: PESSOA.telefoneNovo,
        email: PESSOA.emailNovo,
        address_street: PESSOA.ruaNova,
        status: 'desligado',
        termination_date: '2026-11-30',
      }),
    );
    expect(r.avisos.map((a) => a.tipo)).toContain('success');
    r = await admin.postar('index.php?m=rh&page=employees&action=anonymize', { id: String(empId) });
    expect(r.avisos.map((a) => a.texto).join(' | ')).toContain('anonimizado');
    const [anon] = await consulta(
      sql`SELECT full_name, cpf, anonymized_at FROM rh_employees WHERE id = ${empId}`,
    );
    expect(anon?.anonymized_at).not.toBeNull();

    // 5. Exclusão
    r = await admin.postar('index.php?m=rh&page=employees&action=delete', { id: String(empId) });
    expect(r.avisos.map((a) => a.texto).join(' | ')).toContain('excluído');

    const linhas = await auditoriaDesde(desde);
    const acoes = linhas.map((l) => `${String(l.entity)}:${String(l.action)}`);
    // o caminho completo foi auditado...
    expect(acoes).toEqual(
      expect.arrayContaining([
        'users:employee_access.create',
        'employees:create',
        'users:employee_access.rename',
        'employees:update',
        'users:employee_access.deactivate',
        'users:employee_access.anonymize',
        'employees:lgpd_anonymize',
        'employees:delete',
      ]),
    );
    // ...sem nenhum valor pessoal (antes: a linha inteira em old/new)
    semPessoal(linhas);

    // o formato: ids e nomes de campos, nunca old/new
    const daFicha = linhas.filter((l) => l.entity === 'employees');
    for (const l of daFicha) {
      expect(String(l.entity_id)).toBe(String(empId));
      const d = detalhes(l);
      if (d) {
        expect(Object.keys(d)).not.toContain('old');
        expect(Object.keys(d)).not.toContain('new');
      }
    }
    const criacao = detalhes(daFicha.find((l) => l.action === 'create'));
    expect(criacao?.campos).toEqual(
      expect.arrayContaining(['full_name', 'cpf', 'birth_date', 'phone', 'email']),
    );
    const edicao = detalhes(daFicha.find((l) => l.action === 'update'));
    expect([...(edicao?.campos as string[])].sort()).toEqual(
      ['address_street', 'cpf', 'email', 'full_name', 'phone'].sort(),
    );
    const anonimizacao = detalhes(daFicha.find((l) => l.action === 'lgpd_anonymize'));
    expect(anonimizacao?.campos).toEqual(
      expect.arrayContaining(['full_name', 'cpf', 'email', 'phone', 'address_street']),
    );
    const renome = detalhes(linhas.find((l) => l.action === 'employee_access.rename'));
    expect(renome).toEqual({ employee_id: empId, campos: ['username'] });
    // E na auditoria inteira (todos os módulos), não só na do RH.
    semPessoal(await toda(desde));
  });

  it('vencimento do conselho, férias e pontos: nada pessoal na auditoria, e o nº do conselho sai do vencimento e da agenda ao anonimizar', async () => {
    const desde = await ultimaAuditoria();
    const proibidos = [...PROIBIDOS, CONSELHO, formatado(CPF_CONSELHO), CPF_CONSELHO];
    const pessoa = (extra: Record<string, string>) =>
      formulario({
        cpf: formatado(CPF_CONSELHO),
        regional_council: 'COREN',
        council_number: CONSELHO,
        council_expiry: '2027-05-31',
        ...extra,
      });
    let r = await admin.postar('index.php?m=rh&page=employees&action=store', pessoa({}));
    expect(
      r.avisos.map((a) => a.tipo),
      r.avisos.map((a) => a.texto).join(' | '),
    ).toContain('success');
    const [emp] = await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${CPF_CONSELHO}`);
    const id = Number(emp?.id);
    expect(id).toBeGreaterThan(0);
    criados.add(id);

    // O cadastro gera o vencimento do conselho (com o número no título) e o espelha na agenda.
    const [venc] = await consulta(
      sql`SELECT id, type, title, description, expiry_date FROM rh_expirations WHERE employee_id = ${id} AND type = 'conselho_regional'`,
    );
    expect(String(venc?.title)).toContain(CONSELHO);

    // Renovação do vencimento pela tela: só a data muda.
    r = await admin.postar('index.php?m=rh&page=expirations&action=update', {
      id: String(venc!.id),
      employee_id: String(id),
      type: 'conselho_regional',
      title: String(venc!.title),
      description: typeof venc!.description === 'string' ? venc!.description : '',
      issue_date: '',
      expiry_date: '2027-06-30',
      alert_days: '30',
    });
    expect(
      r.avisos.map((a) => a.tipo),
      r.avisos.map((a) => a.texto).join(' | '),
    ).toContain('success');

    // Férias com observação e pontos com motivo (texto digitado sobre a pessoa).
    r = await admin.postar('index.php?m=rh&page=vacations&action=store', {
      employee_id: String(id),
      start_date: '2027-01-04',
      end_date: '2027-01-13',
      notes: 'Observação de férias Durgbdois',
    });
    expect(
      r.avisos.map((a) => a.tipo),
      r.avisos.map((a) => a.texto).join(' | '),
    ).toContain('success');
    r = await admin.postar('index.php?m=rh&page=scores&action=store', {
      employee_id: String(id),
      points: '5',
      reason: 'Motivo fictício Durgbdois',
      category: '',
    });
    expect(
      r.avisos.map((a) => a.tipo),
      r.avisos.map((a) => a.texto).join(' | '),
    ).toContain('success');

    // Desligamento e anonimização.
    r = await admin.postar(
      'index.php?m=rh&page=employees&action=update',
      pessoa({ id: String(id), status: 'desligado', termination_date: '2026-11-30' }),
    );
    expect(r.avisos.map((a) => a.tipo)).toContain('success');
    r = await admin.postar('index.php?m=rh&page=employees&action=anonymize', { id: String(id) });
    expect(r.avisos.map((a) => a.texto).join(' | ')).toContain('anonimizado');

    // Nenhum valor pessoal na auditoria inteira (antes: o título com o nº do conselho na edição
    // do vencimento, a observação das férias e o motivo dos pontos).
    const linhas = await toda(desde);
    semPessoal(linhas, proibidos);
    const daRenovacao = detalhes(linhas.find((l) => l.entity === 'expirations' && l.action === 'update'));
    expect(daRenovacao).toEqual({ employee_id: id, campos: ['expiry_date'] });
    const dasFerias = detalhes(linhas.find((l) => l.entity === 'vacations' && l.action === 'create'));
    expect(dasFerias?.employee_id).toBe(id);
    expect(dasFerias?.campos).toEqual(
      expect.arrayContaining(['employee_id', 'start_date', 'end_date', 'notes']),
    );
    const dosPontos = detalhes(linhas.find((l) => l.entity === 'employee_scores' && l.action === 'create'));
    expect(dosPontos).toEqual({ employee_id: id, campos: ['employee_id', 'points', 'reason'] });

    // O número do conselho não sobra no vencimento nem na agenda (a ficha já o apagou).
    const restos = await consulta(sql`
      SELECT 'rh_expirations' AS t, title, description FROM rh_expirations WHERE employee_id = ${id}
      UNION ALL SELECT 'rh_schedules', title, description FROM rh_schedules WHERE employee_id = ${id}`);
    expect(restos.length).toBeGreaterThanOrEqual(2);
    const texto = (v: unknown) => (typeof v === 'string' ? v : '');
    const comNumero = restos.filter((l) => `${texto(l.title)} ${texto(l.description)}`.includes(CONSELHO));
    expect(comNumero.map((l) => l.t)).toEqual([]);
    const [vencDepois] = await consulta(sql`SELECT title FROM rh_expirations WHERE id = ${venc!.id}`);
    expect(vencDepois?.title).toBe('Conselho Regional');
    const [agenda] = await consulta(sql`SELECT title FROM rh_schedules WHERE expiration_id = ${venc!.id}`);
    expect(agenda?.title).toBe('Vencimento: Conselho Regional');

    r = await admin.postar('index.php?m=rh&page=employees&action=delete', { id: String(id) });
    expect(r.avisos.map((a) => a.texto).join(' | ')).toContain('excluído');
  });
});

describe('Produção: consulta e script que reescrevem a auditoria antiga do RH (U2)', () => {
  /** Grava linhas no formato antigo (o adaptador AuditLog::log com old/new), como estão na produção. */
  function semearAntigas(): void {
    const emp = {
      id: 990442,
      full_name: PESSOA.nome,
      cpf: PESSOA.cpf,
      birth_date: PESSOA.nascimento,
      phone: PESSOA.telefone,
      email: PESSOA.email,
      address_street: PESSOA.rua,
      status: 'ativo',
      job_position_id: null,
      notes: 'durgb2',
    };
    const novo = { ...emp, phone: PESSOA.telefoneNovo, email: PESSOA.emailNovo, job_position_id: 0 };
    execFileSync(
      process.env.PHP_BIN ?? 'php',
      [
        '-r',
        `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
         require_once ${JSON.stringify(join(RAIZ, 'modules/rh/app/helpers/Autoloader.php'))};
         Autoloader::register();
         $e = json_decode($argv[1], true); $n = json_decode($argv[2], true); $u = (int) $argv[3];
         $id = (string) $e['id'];
         Core\\Audit::log('create', 'employees', $id, ['new' => $e], $u, 'rh');
         Core\\Audit::log('update', 'employees', $id, ['old' => $e, 'new' => $n], $u, 'rh');
         Core\\Audit::log('lgpd_anonymize', 'employees', $id, ['old' => $n], $u, 'rh');
         Core\\Audit::log('delete', 'employees', $id, ['old' => $n], $u, 'rh');
         Core\\Audit::log('employee_access.rename', 'users', '1', ['employee_id' => (int) $id, 'from' => $e['cpf'], 'to' => '${PESSOA.cpfNovo}'], $u, 'rh');
         // detalhe cortado (JSON inválido) também tem dado pessoal: vira NULL
         Core\\DB::execute("INSERT INTO audit_log (user_id, module, action, entity, entity_id, details) VALUES (?, 'rh', 'update', 'employees', ?, ?)",
             [$u, $id, '{"old":{"full_name":"' . $e['full_name'] . '","cpf":"' . $e['cpf']]);
         // linhas que o script NÃO toca: a nova (só campos) e outra entidade
         Core\\Audit::log('update', 'employees', $id, ['campos' => ['phone']], $u, 'rh');
         Core\\Audit::log('respond', 'requests', '7', ['new' => ['status' => 'aprovado', 'marca' => 'durgb2']], $u, 'rh');
         // em volta da ficha: vencimento (título com o nº do conselho), férias (observação) e pontos (motivo)
         $v = ['employee_id' => (int) $id, 'type' => 'conselho_regional', 'title' => 'Conselho Regional — COREN ${CONSELHO}', 'expiry_date' => '2027-05-31'];
         Core\\Audit::log('update', 'expirations', '880001', ['old' => $v, 'new' => ['expiry_date' => '2027-06-30'] + $v], $u, 'rh');
         Core\\Audit::log('create', 'vacations', '880002', ['new' => ['employee_id' => (int) $id, 'start_date' => '2027-01-04', 'sold_days' => 0, 'notes' => 'Observação durgb2 ' . $e['full_name']]], $u, 'rh');
         Core\\Audit::log('create', 'employee_scores', '880003', ['new' => ['employee_id' => (int) $id, 'points' => 5, 'reason' => 'Motivo durgb2 ' . $e['full_name']]], $u, 'rh');`,
        JSON.stringify(emp),
        JSON.stringify(novo),
        String(adminId),
      ],
      { cwd: RAIZ, encoding: 'utf8', env: { ...process.env, UNIFICAR_DB_NAME: BANCO } },
    );
  }
  function script(...args: string[]): { codigo: number; saida: string } {
    try {
      const saida = execFileSync(
        process.env.PHP_BIN ?? 'php',
        [join(RAIZ, 'scripts/rh-auditoria-reescrever.php'), ...args],
        {
          cwd: RAIZ,
          encoding: 'utf8',
          env: { ...process.env, UNIFICAR_DB_NAME: BANCO },
        },
      );
      return { codigo: 0, saida };
    } catch (e) {
      const err = e as { status: number; stdout: string; stderr: string };
      return { codigo: err.status, saida: `${err.stdout}${err.stderr}` };
    }
  }
  /** Os comandos da consulta de produção, um a um (sem os comentários). */
  function comandosSql(): string[] {
    const texto = readFileSync(join(RAIZ, 'sql/consultas/rh-auditoria-producao.sql'), 'utf8')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('--'))
      .join('\n');
    return texto
      .split(';')
      .map((c) => c.trim())
      .filter((c) => c !== '' && !/^SET NAMES/i.test(c));
  }
  async function contagemSql(): Promise<number> {
    const [primeiro] = comandosSql();
    const linhas = await consulta(sql.raw(primeiro!));
    return linhas.reduce((s, l) => s + Number(l.linhas ?? 0), 0);
  }

  it('sem --aplicar só conta e lista ids; com --aplicar reescreve para ids e nomes de campos; a consulta zera', async () => {
    const desde = await ultimaAuditoria();
    semearAntigas();
    const semeadas = await auditoriaDesde(desde);
    expect(semeadas).toHaveLength(11);
    const comPessoal = [...semeadas.slice(0, 6), ...semeadas.slice(8)];
    // o problema existe: a linha antiga tem nome e CPF
    expect(comPessoal.map((l) => String(l.details)).join('\n')).toContain(PESSOA.cpf);
    const antesSql = await contagemSql();
    expect(antesSql).toBeGreaterThanOrEqual(9);

    // 1) sem --aplicar: nada muda; a saída tem contagens e ids, nunca o conteúdo
    const previa = script();
    expect(previa.codigo, previa.saida).toBe(0);
    for (const l of comPessoal) expect(previa.saida).toContain(String(l.id));
    for (const p of PROIBIDOS) expect(previa.saida).not.toContain(p);
    expect(previa.saida).toContain('--aplicar');
    expect(await auditoriaDesde(desde)).toEqual(semeadas);

    // 2) com --aplicar
    const aplicado = script('--aplicar');
    expect(aplicado.codigo, aplicado.saida).toBe(0);
    for (const p of PROIBIDOS) expect(aplicado.saida).not.toContain(p);
    const depois = await auditoriaDesde(desde);
    semPessoal(depois);
    const porAcao = (i: number) => detalhes(depois[i]);
    expect([...((porAcao(0)?.campos as string[]) ?? [])].sort()).toEqual(
      ['address_street', 'birth_date', 'cpf', 'email', 'full_name', 'id', 'notes', 'phone', 'status'].sort(),
    );
    // update: só o que mudou (job_position_id null → 0 não conta como mudança)
    expect(porAcao(1)).toEqual({ campos: ['phone', 'email'] });
    expect(porAcao(2)?.campos).toEqual(expect.arrayContaining(['full_name', 'cpf', 'email', 'phone']));
    expect(depois[3]?.details).toBeNull();
    expect(porAcao(4)).toEqual({ employee_id: 990442, campos: ['username'] });
    expect(depois[5]?.details).toBeNull();
    // vencimento: só o que mudou; férias e pontos: os campos preenchidos; o id do funcionário fica
    expect(porAcao(8)).toEqual({ employee_id: 990442, campos: ['expiry_date'] });
    expect(porAcao(9)).toEqual({ employee_id: 990442, campos: ['employee_id', 'start_date', 'notes'] });
    expect(porAcao(10)).toEqual({ employee_id: 990442, campos: ['employee_id', 'points', 'reason'] });
    // as que não tinham dado pessoal ficam como estavam
    expect(depois[6]).toEqual(semeadas[6]);
    expect(depois[7]).toEqual(semeadas[7]);
    // ids, ação, entidade e data preservados
    expect(depois.map((l) => [l.id, l.action, l.entity, l.entity_id])).toEqual(
      semeadas.map((l) => [l.id, l.action, l.entity, l.entity_id]),
    );

    // 3) a consulta de produção conta o que sobrou (as semeadas: zero) e rodar de novo não muda nada
    expect(await contagemSql()).toBe(antesSql - 9);
    const denovo = script('--aplicar');
    expect(denovo.codigo).toBe(0);
    expect(await auditoriaDesde(desde)).toEqual(depois);
  });

  it('a consulta de produção é só leitura (todos os comandos são SELECT)', () => {
    for (const c of comandosSql()) expect(c).toMatch(/^SELECT\b/i);
  });

  it('funcionário já anonimizado: a consulta conta o renome e o vencimento do conselho, e o script tira o nº do título', async () => {
    // Como está na produção: anonimizado pela rotina antiga, com o renome de CPF antigo na
    // auditoria (entidade users) e o vencimento do conselho (e a agenda) com o número no título.
    await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status, anonymized_at)
      VALUES ('Funcionário Anonimizado #durgb2', '00000000999', '1980-01-01', 'O', '2020-01-01', 'desligado', NOW())`);
    const [e] = await consulta(
      sql`SELECT id FROM rh_employees WHERE full_name = 'Funcionário Anonimizado #durgb2'`,
    );
    const id = Number(e?.id);
    try {
      await consulta(sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date)
        VALUES (${id}, 'conselho_regional', ${`Conselho Regional — COREN ${CONSELHO}`}, '2027-05-31')`);
      const [v] = await consulta(sql`SELECT id FROM rh_expirations WHERE employee_id = ${id}`);
      await consulta(sql`INSERT INTO rh_schedules (employee_id, title, event_date, event_type, expiration_id)
        VALUES (${id}, ${`Vencimento: Conselho Regional — COREN ${CONSELHO}`}, '2027-05-31', 'vencimento', ${v!.id})`);
      await consulta(sql`INSERT INTO audit_log (user_id, module, action, entity, entity_id, details)
        VALUES (${adminId}, 'rh', 'employee_access.rename', 'users', '1',
                ${JSON.stringify({ employee_id: id, from: PESSOA.cpf, to: PESSOA.cpfNovo, marca: 'durgb2' })})`);

      // Bloco 2: o renome (entidade users) conta para o funcionário anonimizado; bloco 4: o vencimento.
      const [, bloco2, , bloco4] = comandosSql();
      expect(Number(Object.values((await consulta(sql.raw(bloco2!)))[0]!)[0])).toBeGreaterThanOrEqual(1);
      const venc = await consulta(sql.raw(bloco4!));
      expect(Number(venc[0]?.vencimentos)).toBeGreaterThanOrEqual(1);
      expect(Number(venc[0]?.compromissos_na_agenda)).toBeGreaterThanOrEqual(1);

      const previa = script();
      expect(previa.codigo, previa.saida).toBe(0);
      expect(previa.saida).not.toContain(CONSELHO);
      expect(
        String((await consulta(sql`SELECT title FROM rh_expirations WHERE employee_id = ${id}`))[0]?.title),
      ).toContain(CONSELHO);
      const aplicado = script('--aplicar');
      expect(aplicado.codigo, aplicado.saida).toBe(0);
      expect(aplicado.saida).not.toContain(CONSELHO);
      expect(
        (await consulta(sql`SELECT title FROM rh_expirations WHERE employee_id = ${id}`))[0]?.title,
      ).toBe('Conselho Regional');
      expect((await consulta(sql`SELECT title FROM rh_schedules WHERE employee_id = ${id}`))[0]?.title).toBe(
        'Vencimento: Conselho Regional',
      );
      expect(Number(Object.values((await consulta(sql.raw(bloco2!)))[0]!)[0])).toBe(0);
      expect(Number((await consulta(sql.raw(bloco4!)))[0]?.vencimentos)).toBe(0);
    } finally {
      await consulta(sql`DELETE FROM rh_schedules WHERE employee_id = ${id}`);
      await consulta(sql`DELETE FROM rh_employees WHERE id = ${id}`);
    }
  });

  it('banco errado: o script diz o motivo e sai com erro, sem gravar nada', () => {
    const r = (() => {
      try {
        const saida = execFileSync(
          process.env.PHP_BIN ?? 'php',
          [join(RAIZ, 'scripts/rh-auditoria-reescrever.php')],
          {
            cwd: RAIZ,
            encoding: 'utf8',
            env: { ...process.env, UNIFICAR_DB_NAME: 'information_schema' },
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        );
        return { codigo: 0, saida };
      } catch (e) {
        const err = e as { status: number; stdout: string; stderr: string };
        return { codigo: err.status, saida: `${err.stdout}${err.stderr}` };
      }
    })();
    expect(r.codigo).toBe(1);
    expect(r.saida).toMatch(/não foi possível ler o banco/i);
    expect(r.saida).toMatch(/audit_log/);
  });
});
