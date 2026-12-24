/**
 * Integração do RH, parte (a) — docs/porte-rh.md §7.4: a matriz de
 * permissões de cada rota com os presets, o admin global e quem não tem
 * nada; o CSRF; os 404/409/422; os tetos (XR13); o departamento/cargo
 * inativo (XR1, decisão do dono); CID e arquivo do atestado só com
 * certificates.view e nada de CID no registro e na agenda (XR4); a
 * anonimização estendida com ids 5 e 1005 e o teste de atacante (XR9); a
 * senha inicial fora de todo aviso; a falha do envio como erro (XR5); o
 * reenvio (confirmação, esperado); o CEP pelo servidor (DR1: só o CEP sai,
 * teto, nada no log); nada de dado pessoal no log nem na auditoria.
 *
 * Dados fictícios: nomes com o prefixo rh6t_, CPF no padrão 000.000.0XX-XX,
 * e-mails @example.com; pastas de arquivo temporárias.
 */
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expandir, presetsDoModulo, RH } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart, PNG_1PX } from '../apoio/intranet';

const P = 'rh6t_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;

type Quem = 'admin' | 'rh' | 'gestor' | 'visualizador' | 'funcionario' | 'nada' | 'soFicha' | 'soAtestado';
const sessoes = {} as Record<Quem, Sessao>;
const ids = {} as Record<Quem, number>;
let amb: AmbienteTeste;
let pasta = '';
let cep: Server;
let cepPedidos: string[] = [];
const logs: string[] = [];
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
  const d2 = dv(base + d1);
  return `${base}${d1}${d2}`;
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
    email: `${P}${nome.toLowerCase()}@example.com`,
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
  await db().execute(sql`DELETE FROM rh_job_positions WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_training_catalog WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM users WHERE username LIKE '000000%' OR username LIKE 'anon\\_%'`);
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6t-'));
  cep = createServer((req, res) => {
    cepPedidos.push(req.url ?? '');
    const m = /^\/ws\/(\d{8})\/json\/$/.exec(req.url ?? '');
    res.setHeader('content-type', 'application/json');
    if (!m) return res.writeHead(404).end('{}');
    if (m[1] === '99999999') return res.end(JSON.stringify({ erro: true }));
    res.end(
      JSON.stringify({
        cep: '01001-000',
        logradouro: 'Praça Fictícia',
        bairro: 'Centro',
        localidade: 'Cidade',
        uf: 'SP',
      }),
    );
  });
  await new Promise<void>((ok) => cep.listen(0, '127.0.0.1', ok));
  const porta = (cep.address() as { port: number }).port;
  const destino = new Writable({
    write(c, _e, feito) {
      logs.push(c.toString());
      feito();
    },
  });
  amb = await montarAmbiente({
    extra: {
      UPLOADS_DIR: join(pasta, 'uploads'),
      STORAGE_DIR: join(pasta, 'storage'),
      RH_CEP_URL: `http://127.0.0.1:${porta}/ws`,
      RH_CEP_POR_MINUTO: '3',
      RH_CSV_MAX_LINHAS: '50000',
    },
    logger: { level: 'info', stream: destino },
  });
  await limparRh();
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  const presets = presetsDoModulo('rh');
  const chaves: Record<Exclude<Quem, 'admin' | 'nada'>, string[]> = {
    rh: expandir('rh', presets.rh!.chaves),
    gestor: expandir('rh', presets.gestor!.chaves),
    visualizador: expandir('rh', presets.visualizador!.chaves),
    funcionario: expandir('rh', presets.funcionario!.chaves),
    soFicha: ['employees.view'],
    soAtestado: ['employees.view', 'certificates.view'],
  };
  for (const quem of Object.keys({ admin: 1, nada: 1, ...chaves }) as Quem[]) {
    const login = `${P}${quem}`;
    ids[quem] = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
      admin: quem === 'admin',
    });
    if (quem === 'nada') await conceder(db(), 'user', ids[quem], 'intranet', ['documents.view']);
    else if (quem !== 'admin') await conceder(db(), 'user', ids[quem], 'rh', chaves[quem]);
    await limparTentativas(amb.deps);
    sessoes[quem] = (await entrar(amb.app, login, SENHA)).sessao!;
  }
}, 120_000);

afterAll(async () => {
  await limparRh();
  await db().execute(sql`DELETE FROM audit_log WHERE module = 'rh'`);
  await limparFixtures(db(), P);
  await amb?.encerrar();
  await new Promise<void>((ok) => cep.close(() => ok()));
  rmSync(pasta, { recursive: true, force: true });
});

const chamar = (
  quem: Quem | null,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: unknown,
  extra: Record<string, string> = {},
) =>
  amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...(quem ? comSessao(sessoes[quem], extra) : { headers: extra }),
  });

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
    email: `${P}${nome.toLowerCase()}@example.com`,
    admission_date: '2021-03-01',
    contract_type: 'CLT',
    status: 'ativo',
    aso_admissional_date: '2021-02-20',
    aso_next_date: '2027-02-20',
    ...extra,
  };
}

// ---------------------------------------------------------------------------
describe('matriz de permissões (nega por padrão; portão do roteador + ação)', () => {
  it('cada rota com os presets, o admin global, quem tem uma chave só e quem não tem nada', async () => {
    const emp = await inserirFuncionario('Matriz', 11);
    const rotas: [string, 'GET' | 'POST' | 'PUT' | 'DELETE', string, Quem[]][] = [
      ['lista', 'GET', '/funcionarios', ['admin', 'rh', 'gestor', 'visualizador', 'soFicha', 'soAtestado']],
      [
        'ficha',
        'GET',
        `/funcionarios/${emp}`,
        ['admin', 'rh', 'gestor', 'visualizador', 'soFicha', 'soAtestado'],
      ],
      ['csv', 'GET', '/funcionarios/exportar.csv', ['admin', 'rh']],
      ['opções', 'GET', '/funcionarios/opcoes', ['admin', 'rh']],
      [
        'impressão',
        'GET',
        `/funcionarios/${emp}/impressao`,
        ['admin', 'rh', 'gestor', 'visualizador', 'soFicha', 'soAtestado'],
      ],
      ['treinamentos', 'GET', '/treinamentos', ['admin', 'rh', 'gestor']],
      ['departamentos', 'GET', '/config/departamentos', ['admin', 'rh']],
      ['cargos', 'GET', '/config/cargos', ['admin', 'rh']],
      ['acessos', 'GET', '/config/acessos', ['admin', 'rh']],
      ['reenvio', 'GET', '/config/acessos/reenvio', ['admin', 'rh']],
      ['resumo', 'GET', `/funcionarios/${emp}/resumo`, ['admin', 'rh']],
      ['cep', 'GET', '/cep?cep=01001000', ['admin', 'rh']],
    ];
    const todos: Quem[] = [
      'admin',
      'rh',
      'gestor',
      'visualizador',
      'funcionario',
      'nada',
      'soFicha',
      'soAtestado',
    ];
    for (const [nome, metodo, url, passam] of rotas) {
      for (const quem of todos) {
        const r = await chamar(quem, metodo, url);
        if (passam.includes(quem)) expect(r.statusCode, `${nome} × ${quem}`).not.toBe(403);
        else expect(r.statusCode, `${nome} × ${quem}`).toBe(403);
      }
      expect((await chamar(null, metodo, url)).statusCode, `${nome} sem sessão`).toBe(401);
    }
    cepPedidos = [];
    await amb.deps.redis.del(`rh:cep:limite:${ids.admin}`, `rh:cep:limite:${ids.rh}`, 'rh:cep:01001000');
  });

  it('gravações: quem não tem a chave da ação recebe 403 antes de qualquer gravação', async () => {
    const emp = await inserirFuncionario('MatrizGrava', 12);
    const casos: [string, 'POST' | 'PUT' | 'DELETE', string, unknown][] = [
      ['cadastro', 'POST', '/funcionarios', formFuncionario(13, 'Nunca')],
      ['edição', 'PUT', `/funcionarios/${emp}`, formFuncionario(12, 'MatrizGrava')],
      ['exclusão', 'DELETE', `/funcionarios/${emp}`, undefined],
      [
        'salário',
        'POST',
        `/funcionarios/${emp}/salarios`,
        { employee_id: String(emp), salary: '1.000,00', effective_date: '2026-01-01', reason: 'x' },
      ],
      [
        'pontos',
        'POST',
        `/funcionarios/${emp}/pontos`,
        { employee_id: String(emp), points: '5', reason: 'x', category: 'geral' },
      ],
      [
        'atestado',
        'POST',
        `/funcionarios/${emp}/atestados`,
        { employee_id: String(emp), issue_date: '2026-01-05', days: '2' },
      ],
      ['departamento', 'POST', '/config/departamentos', { name: `${P}Nunca` }],
      ['criar todos', 'POST', '/config/acessos/criar-todos', {}],
    ];
    for (const [nome, metodo, url, corpo] of casos) {
      for (const quem of ['gestor', 'visualizador', 'funcionario', 'nada', 'soFicha'] as Quem[]) {
        const r = await chamar(quem, metodo, url, corpo);
        expect(r.statusCode, `${nome} × ${quem}`).toBe(403);
      }
    }
    expect(
      (await q(sql`SELECT COUNT(*) AS n FROM rh_employees WHERE full_name = ${`${P}Nunca`}`))[0]?.n,
    ).toBe(0);
    expect((await q(sql`SELECT COUNT(*) AS n FROM rh_employees WHERE id = ${emp}`))[0]?.n).toBe(1);
  });

  it('CSRF: gravação sem o token é recusada e nada é gravado', async () => {
    const r = await amb.app.inject({
      method: 'POST',
      url: `${RHAPI}/config/departamentos`,
      cookies: { unificar_sessao: sessoes.rh.cookie },
      payload: { name: `${P}SemCsrf` },
    });
    expect(r.statusCode).toBe(403);
    expect((await q(sql`SELECT COUNT(*) AS n FROM rh_departments WHERE name = ${`${P}SemCsrf`}`))[0]?.n).toBe(
      0,
    );
  });
});

// ---------------------------------------------------------------------------
describe('cadastro, ficha e lista', () => {
  it('cadastra com as mensagens do PHP; a lista mascara o CPF; 404 para id que não existe', async () => {
    const r = await chamar('rh', 'POST', '/funcionarios', formFuncionario(21, 'Cadastro'));
    expect(r.statusCode, r.body).toBe(200);
    const id = Number(r.json().id);
    expect(id).toBeGreaterThan(0);
    const [linha] = await q(sql`SELECT cpf, birth_date, gender, email FROM rh_employees WHERE id = ${id}`);
    expect(linha?.cpf).toBe(cpfFicticio(21));
    const lista = (await chamar('rh', 'GET', `/funcionarios?busca=${P}Cadastro`)).json();
    const item = lista.itens.find((i: { id: number }) => i.id === id);
    expect(item.cpfMascarado).toBe(RH.mascararCpf(cpfFicticio(21)));
    expect(JSON.stringify(lista)).not.toContain(cpfFicticio(21));
    expect((await chamar('rh', 'GET', '/funcionarios/99999999')).statusCode).toBe(404);
    // CPF repetido: recusa com a mensagem do PHP
    const dup = await chamar('rh', 'POST', '/funcionarios', formFuncionario(21, 'Duplicado'));
    expect(dup.statusCode).toBe(422);
  });

  it('gênero, contrato e situação fora da lista: 422 (XR14); tetos de texto (XR13)', async () => {
    expect(
      (await chamar('rh', 'POST', '/funcionarios', formFuncionario(22, 'Genero', { gender: 'X' })))
        .statusCode,
    ).toBe(422);
    expect(
      (
        await chamar(
          'rh',
          'POST',
          '/funcionarios',
          formFuncionario(23, 'Teto', { notes: 'a'.repeat(70_000) }),
        )
      ).statusCode,
    ).toBe(422);
    expect(
      (
        await chamar(
          'rh',
          'POST',
          '/funcionarios',
          formFuncionario(24, 'Teto2', { address_street: 'b'.repeat(300) }),
        )
      ).statusCode,
    ).toBe(422);
  });

  it('foto com extensão recusada: o envio falha como erro e nada é gravado (XR5)', async () => {
    const corpo = multipart(formFuncionario(25, 'FotoRuim'), {
      photo: { nome: 'foto.gif', tipo: 'image/gif', bytes: Buffer.from('GIF89a') },
    });
    const r = await amb.app.inject({
      method: 'POST',
      url: `${RHAPI}/funcionarios`,
      ...comSessao(sessoes.rh, corpo.headers),
      payload: corpo.payload,
    });
    expect(r.statusCode).toBe(422);
    expect(
      (await q(sql`SELECT COUNT(*) AS n FROM rh_employees WHERE full_name = ${`${P}FotoRuim`}`))[0]?.n,
    ).toBe(0);
    const ok = multipart(formFuncionario(26, 'FotoBoa'), {
      photo: { nome: 'foto.png', tipo: 'image/png', bytes: PNG_1PX },
    });
    const r2 = await amb.app.inject({
      method: 'POST',
      url: `${RHAPI}/funcionarios`,
      ...comSessao(sessoes.rh, ok.headers),
      payload: ok.payload,
    });
    expect(r2.statusCode, r2.body).toBe(200);
    const foto = await chamar('soFicha', 'GET', `/funcionarios/${r2.json().id}/foto`);
    expect(foto.statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe('histórico de alteração (XR20, PDR18)', () => {
  it('editar só o telefone de quem não tem departamento nem cargo não grava "Departamento:  → 0"', async () => {
    const r = await chamar('rh', 'POST', '/funcionarios', formFuncionario(44, 'SemDepto'));
    expect(r.statusCode, r.body).toBe(200);
    const emp = Number(r.json().id);
    const ed = await chamar(
      'rh',
      'PUT',
      `/funcionarios/${emp}`,
      formFuncionario(44, 'SemDepto', { phone: '(11) 3000-0001' }),
    );
    expect(ed.statusCode, ed.body).toBe(200);
    const alteracoes = await q(
      sql`SELECT description FROM rh_employee_records WHERE employee_id = ${emp} AND record_type = 'alteracao'`,
    );
    expect(alteracoes).toHaveLength(1);
    expect(String(alteracoes[0]!.description)).toContain('Telefone');
    expect(String(alteracoes[0]!.description)).not.toContain('Departamento');
    expect(String(alteracoes[0]!.description)).not.toContain('Cargo');
  });
});

describe('departamento e cargo inativos (XR1, decisão do dono)', () => {
  it('o já gravado continua aceito na edição e sai marcado; escolher um inativo novo é recusado', async () => {
    await db().execute(
      sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}DepAtivo`}, 1), (${`${P}DepInativo`}, 0)`,
    );
    const deps = await q(sql`SELECT id, name FROM rh_departments WHERE name LIKE ${`${P}Dep%`}`);
    const ativo = Number(deps.find((d) => d.name === `${P}DepAtivo`)?.id);
    const inativo = Number(deps.find((d) => d.name === `${P}DepInativo`)?.id);
    // novo com departamento inativo: recusado
    const novo = await chamar(
      'rh',
      'POST',
      '/funcionarios',
      formFuncionario(31, 'NovoInativo', { department_id: String(inativo) }),
    );
    expect(novo.statusCode).toBe(422);
    // gravado antes (o departamento ficou inativo depois): a edição mantém
    const emp = await inserirFuncionario('JaInativo', 32, { department_id: inativo });
    const ed = await chamar(
      'rh',
      'PUT',
      `/funcionarios/${emp}`,
      formFuncionario(32, 'JaInativo', { department_id: String(inativo) }),
    );
    expect(ed.statusCode, ed.body).toBe(200);
    const opcoes = (await chamar('rh', 'GET', `/funcionarios/opcoes?id=${emp}`)).json();
    const marcado = opcoes.departamentos.find((d: { id: number }) => d.id === inativo);
    expect(marcado?.inativo).toBe(true);
    // trocar para outro inativo (que não era o gravado): recusado; para um ativo: aceito
    await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}DepInativo2`}, 0)`);
    const [i2] = await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}DepInativo2`}`);
    expect(
      (
        await chamar(
          'rh',
          'PUT',
          `/funcionarios/${emp}`,
          formFuncionario(32, 'JaInativo', { department_id: String(i2?.id) }),
        )
      ).statusCode,
    ).toBe(422);
    expect(
      (
        await chamar(
          'rh',
          'PUT',
          `/funcionarios/${emp}`,
          formFuncionario(32, 'JaInativo', { department_id: String(ativo) }),
        )
      ).statusCode,
    ).toBe(200);
  });

  it('cargo: departamento inativo novo é recusado; o gravado continua', async () => {
    const [d] = await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}DepInativo`}`);
    const r = await chamar('rh', 'POST', '/config/cargos', {
      title: `${P}CargoX`,
      department_id: String(d?.id),
    });
    expect(r.statusCode).toBe(422);
  });
});

// ---------------------------------------------------------------------------
describe('atestado: CID e arquivo só com certificates.view; nada de CID no histórico e na agenda (XR4)', () => {
  it('quem só vê a ficha sabe que existe e o período; o CID não aparece em lugar nenhum fora da aba', async () => {
    const emp = await inserirFuncionario('Atestado', 41);
    const r = await chamar('rh', 'POST', `/funcionarios/${emp}/atestados`, {
      employee_id: String(emp),
      issue_date: '2026-01-05',
      days: '3',
      cid: 'Z00.0',
      doctor_name: 'Médico Fictício',
      doctor_crm: '0000',
      notes: '',
    });
    expect(r.statusCode, r.body).toBe(200);
    const so = (await chamar('soFicha', 'GET', `/funcionarios/${emp}`)).body;
    expect(so).not.toContain('Z00.0');
    const com = (await chamar('soAtestado', 'GET', `/funcionarios/${emp}`)).body;
    expect(com).toContain('Z00.0');
    const registros = await q(sql`SELECT description FROM rh_employee_records WHERE employee_id = ${emp}`);
    const agenda = await q(sql`SELECT title, description FROM rh_schedules WHERE employee_id = ${emp}`);
    expect(JSON.stringify([registros, agenda])).not.toContain('Z00.0');
    const audit = await q(
      sql`SELECT details FROM audit_log WHERE module = 'rh' AND entity = 'medical_certificates' ORDER BY id DESC LIMIT 1`,
    );
    expect(String(audit[0]?.details)).not.toContain('Z00.0');
  });
});

// ---------------------------------------------------------------------------
describe('anonimização estendida (XR9, DR10): ids 5 e 1005, teste de atacante', () => {
  it('apaga ou troca cada dado da pessoa; os CPFs anônimos não colidem', async () => {
    const livres = await q(sql`SELECT COUNT(*) AS n FROM rh_employees WHERE id IN (5, 1005)`);
    if (Number(livres[0]?.n) > 0) return; // banco já tem esses ids: o teste roda no banco de testes vazio
    const marcas = { nome: 'Fulana Ficticia Anon', cpf5: cpfFicticio(51), cpf1005: cpfFicticio(52) };
    for (const [id, cpf] of [
      [5, marcas.cpf5],
      [1005, marcas.cpf1005],
    ] as const) {
      await db()
        .execute(sql`INSERT INTO rh_employees (id, full_name, cpf, birth_date, gender, email, phone, address_street, admission_date, status, notes, regional_council, council_number)
        VALUES (${id}, ${`${P}${marcas.nome} ${id}`}, ${cpf}, '1985-05-05', 'F', ${`${P}anon${id}@example.com`}, '(11) 90000-0000', 'Rua Fictícia', '2010-01-01', 'desligado', 'nota pessoal', 'COREN', '123')`);
      await db().execute(
        sql`INSERT INTO rh_employee_dependents (employee_id, full_name, cpf) VALUES (${id}, 'Dependente Ficticio', ${cpfFicticio(53)})`,
      );
      await db().execute(
        sql`INSERT INTO rh_salary_history (employee_id, salary, effective_date) VALUES (${id}, 1234.56, '2020-01-01')`,
      );
      await db().execute(
        sql`INSERT INTO rh_warnings (employee_id, type, reason, incident_date) VALUES (${id}, 'verbal', 'motivo pessoal', '2020-02-02')`,
      );
      await db().execute(
        sql`INSERT INTO rh_digital_signatures (employee_id, document_type, document_title, content_hash, signer_ip, signer_user_agent) VALUES (${id}, 'outro', 'termo', 'abc', '', '')`,
      );
      await db().execute(
        sql`INSERT INTO rh_employee_compliments (employee_id, message, compliment_from) VALUES (${id}, 'elogio pessoal', 'colega')`,
      );
      await db().execute(
        sql`INSERT INTO rh_schedules (employee_id, title, description, event_date) VALUES (${id}, ${`Afastamento: ${P}${marcas.nome} ${id}`}, 'CID Y98.7', '2020-03-03')`,
      );
      await db().execute(
        sql`INSERT INTO rh_medical_certificates (employee_id, issue_date, days, cid, doctor_name) VALUES (${id}, '2020-03-03', 2, 'Y98.7', 'Médico Fictício Anon')`,
      );
      const r = await chamar('rh', 'POST', `/funcionarios/${id}/anonimizar`, {});
      expect(r.statusCode, r.body).toBe(200);
    }
    const [a, b] = await q(
      sql`SELECT id, cpf, full_name FROM rh_employees WHERE id IN (5, 1005) ORDER BY id`,
    );
    expect(a?.cpf).toBe('ANON5');
    expect(b?.cpf).toBe('ANON1005');
    // atacante: procura as marcas em todas as tabelas rh_* e em users
    const tabelas = (
      await q(sql`SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE() AND (TABLE_NAME LIKE 'rh\\_%' OR TABLE_NAME = 'users')
                    AND DATA_TYPE IN ('varchar','text','mediumtext','longtext','char','tinytext')`)
    ).map((l) => [String(l.t), String(l.c)] as const);
    for (const marca of [
      marcas.nome,
      marcas.cpf5,
      marcas.cpf1005,
      cpfFicticio(53),
      'Dependente Ficticio',
      'motivo pessoal',
      'elogio pessoal',
      'Y98.7',
      'Médico Fictício Anon',
      `${P}anon5@example.com`,
    ]) {
      for (const [t, c] of tabelas) {
        const [l] = await q(
          sql`SELECT COUNT(*) AS n FROM ${sql.raw(`\`${t}\``)} WHERE ${sql.raw(`\`${c}\``)} LIKE ${`%${marca}%`}`,
        );
        expect(Number(l?.n), `${marca} em ${t}.${c}`).toBe(0);
      }
    }
    // só desligado; nunca duas vezes
    expect((await chamar('rh', 'POST', '/funcionarios/5/anonimizar', {})).statusCode).toBe(422);
  });
});

// ---------------------------------------------------------------------------
describe('acesso do funcionário: a senha inicial nunca aparece em aviso', () => {
  it('criar o acesso devolve só a mensagem; a senha (ddmmaaaa) não sai na resposta nem no log', async () => {
    const emp = await inserirFuncionario('Acesso', 61, { birth_date: '1991-07-08' });
    const r = await chamar('rh', 'POST', `/funcionarios/${emp}/acesso`, {});
    expect(r.statusCode, r.body).toBe(200);
    expect(r.body).not.toContain('08071991');
    const [u] = await q(
      sql`SELECT u.username, u.is_admin FROM rh_user_profile p JOIN users u ON u.id = p.user_id WHERE p.employee_id = ${emp}`,
    );
    expect(u?.username).toBe(cpfFicticio(61));
    expect(logs.join('')).not.toContain('08071991');
  });

  it('conta de administrador com o CPF como login: recusada no acesso, sem vínculo nem senha nova (DR12, XR10)', async () => {
    const hash = await gerarHashSenha(SENHA);
    const admin = await criarUsuario(db(), {
      username: cpfFicticio(62),
      hash,
      nome: 'Admin Fictício',
      admin: true,
    });
    const emp = await inserirFuncionario('AcessoAdmin', 62);
    const r = await chamar('rh', 'POST', `/funcionarios/${emp}/acesso`, {});
    expect(r.body).toContain(RH.MENSAGENS_RH.contaAdministrador);
    expect(await q(sql`SELECT 1 FROM rh_user_profile WHERE user_id = ${admin}`)).toHaveLength(0);
    const [u] = await q(sql`SELECT is_admin, password_hash FROM users WHERE id = ${admin}`);
    expect(Number(u?.is_admin)).toBe(1);
    expect(u?.password_hash).toBe(hash);
    const [a] = await q(
      sql`SELECT details FROM audit_log WHERE action = 'employee_access.link_refused' AND entity_id = ${String(admin)} ORDER BY id DESC LIMIT 1`,
    );
    expect(String(a?.details)).toContain('conta_administrador');
    await db().execute(sql`DELETE FROM users WHERE id = ${admin}`);
  });

  it('redefinir a senha pelo RH derruba as sessões abertas da conta (DR14)', async () => {
    const emp = await inserirFuncionario('Sessao', 63, { birth_date: '1992-03-04' });
    expect((await chamar('rh', 'POST', `/funcionarios/${emp}/acesso`, {})).statusCode).toBe(200);
    await limparTentativas(amb.deps);
    const dele = (await entrar(amb.app, cpfFicticio(63), '04031992')).sessao!;
    const antes = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(dele) });
    expect(antes.statusCode).toBe(200);
    const r = await chamar('rh', 'POST', `/config/acessos/${emp}/redefinir`, {});
    expect(r.statusCode, `${r.statusCode} ${r.body}`).toBe(200);
    expect(r.body).not.toContain('04031992');
    const depois = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(dele) });
    expect(depois.statusCode).toBe(401);
  });

  it('reenvio: confirmação errada é 422; esperado diferente da prévia é 409', async () => {
    const previa = await chamar('rh', 'GET', '/config/acessos/reenvio');
    expect(previa.statusCode).toBe(200);
    expect(
      (
        await chamar('rh', 'POST', '/config/acessos/reenvio', {
          escopo: 'padrao',
          confirmacao: 'reenvia',
          esperado: '0',
        })
      ).statusCode,
    ).toBe(422);
    const n = Number(previa.json().redefinir?.length ?? previa.json().total ?? 0);
    expect(
      (
        await chamar('rh', 'POST', '/config/acessos/reenvio', {
          escopo: 'padrao',
          confirmacao: 'REENVIAR',
          esperado: String(n + 7),
        })
      ).statusCode,
    ).toBe(409);
  });
});

// ---------------------------------------------------------------------------
/** As linhas do log sem os campos numéricos do pino (o que sobra é o que o código escreveu). */
function semNumerosDoLog(linhas: string[]): string {
  return linhas
    .join('')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        const { time: _t, pid: _p, responseTime: _r, ...resto } = JSON.parse(l) as Record<string, unknown>;
        return JSON.stringify(resto);
      } catch {
        return l;
      }
    })
    .join('\n');
}

describe('CEP pelo servidor (DR1)', () => {
  it('só os 8 dígitos saem; não encontrado é 404; teto por pessoa; o CEP não vai para o log', async () => {
    await amb.deps.redis.del(`rh:cep:limite:${ids.rh}`, 'rh:cep:01001000', 'rh:cep:99999999');
    cepPedidos = [];
    const antes = logs.length;
    const r = await chamar('rh', 'GET', '/cep?cep=01001-000');
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ rua: 'Praça Fictícia', cidade: 'Cidade', uf: 'SP' });
    expect(cepPedidos).toEqual(['/ws/01001000/json/']);
    expect((await chamar('rh', 'GET', '/cep?cep=99999999')).statusCode).toBe(404);
    expect((await chamar('rh', 'GET', '/cep?cep=123')).statusCode).toBe(422);
    // o terceiro passou do teto de 3 por minuto (o 422 não conta: não consultou)
    await chamar('rh', 'GET', '/cep?cep=01001000');
    expect((await chamar('rh', 'GET', '/cep?cep=01001000')).statusCode).toBe(429);
    // Os números do próprio log (time, pid, responseTime) saem antes da busca:
    // um responseTime como 24.54908599999999 tem "99999999" por acaso e fazia
    // o teste falhar de vez em quando sem vazamento nenhum.
    expect(semNumerosDoLog(logs.slice(antes))).not.toMatch(/01001|99999999/);
    expect(semNumerosDoLog(['{"time":1,"responseTime":24.54908599999999,"msg":"x"}\n'])).not.toMatch(
      /99999999/,
    );
    expect(semNumerosDoLog(['{"time":1,"msg":"cep 99999999"}\n'])).toMatch(/99999999/);
    await amb.deps.redis.del(`rh:cep:limite:${ids.rh}`, 'rh:cep:01001000', 'rh:cep:99999999');
  });
});

// ---------------------------------------------------------------------------
describe('nada de dado pessoal no log nem na auditoria', () => {
  it('a auditoria do RH leva ids e nomes de campos (U2); o log não tem nome, CPF nem e-mail', async () => {
    const auditorias = await q(sql`SELECT details FROM audit_log WHERE module = 'rh'`);
    const texto = JSON.stringify(auditorias);
    expect(texto).not.toMatch(new RegExp(`${P}|(?<![\\d.])000000\\d{5}(?!\\d)|@example\\.com`));
    const vazados = logs
      .join('')
      .split('\n')
      .filter((l) => new RegExp(`${P}[A-Z]|(?<![\\d.])000000\\d{5}(?!\\d)`).test(l));
    expect(vazados.map((l) => l.slice(0, 400))).toEqual([]);
  });
});
