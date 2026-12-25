/**
 * O RH (parte a) inteiro pela API, rota a rota — o percurso que o
 * usuario-do-banco.test.ts roda com SÓ os GRANT de deploy/vps/mariadb/
 * webapp-privilegios.txt (docs/porte-rh.md §8 e §16): configuração
 * (departamentos e cargos, inativos), cadastro e edição com foto, conselho e
 * ASO (vencimentos e agenda), lista, CSV, ficha, impressão, foto, resumo,
 * acesso ao portal (garantir, redefinir, contas livres, vincular), a aba de
 * acessos e o reenvio em massa, documentos, atestados (com CID), salário,
 * pontos, elogios, catálogo e conclusão de treinamento, advertências,
 * dependentes, assinaturas, downloads, anonimização e exclusão.
 *
 * Cada pedido tem de responder o código esperado: um GRANT faltando vira
 * 500 ("command denied") e reprova. Dados fictícios: nomes com o prefixo
 * recebido, CPF 000.000.0XX-XX, e-mails @example.com.
 */
import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { Db } from '@unificar/db';
import type { App } from '../../src/servidor';
import { comSessao, API, type Sessao } from './http';
import { multipart, PNG_1PX } from './intranet';

const RHAPI = `${API}/rh`;

/** CPF fictício válido 000.000.0NN-DV (n de 1 a 99). */
export function cpfFicticioRh(n: number): string {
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

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface PercursoRh {
  app: App;
  /** Conexão com privilégio total (a do teste), só para achar ids e preparar. */
  raiz: Db;
  sessao: Sessao;
  /** Prefixo dos nomes fictícios (o do teste). */
  prefixo: string;
  /** Faixa dos CPFs fictícios: base + 0..9. */
  cpfBase: number;
}

/** Apaga o que o percurso deixou (pela conexão com privilégio total). */
export async function limparPercursoRh(raiz: Db, prefixo: string): Promise<void> {
  const [emps] = (await raiz.execute(
    sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${prefixo}%`} OR (cpf LIKE 'ANON%' AND notes IS NULL AND full_name LIKE 'Anonimizado%')`,
  )) as unknown as [{ id: number }[]];
  const ids = emps.map((e) => Number(e.id));
  if (ids.length) {
    const lista = sql.join(
      ids.map((e) => sql`${e}`),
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
      await raiz.execute(sql`DELETE FROM ${sql.raw(t)} WHERE employee_id IN (${lista})`);
    }
    await raiz.execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await raiz.execute(sql`DELETE FROM rh_training_catalog WHERE title LIKE ${`${prefixo}%`}`);
  await raiz.execute(sql`DELETE FROM rh_job_positions WHERE title LIKE ${`${prefixo}%`}`);
  await raiz.execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${prefixo}%`}`);
  const [contas] = (await raiz.execute(
    sql`SELECT id FROM users WHERE username LIKE '0000000%' OR username LIKE 'anon\\_%' OR username LIKE ${`${prefixo}%`}`,
  )) as unknown as [{ id: number }[]];
  for (const c of contas) {
    await raiz.execute(
      sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${c.id}`,
    );
    await raiz.execute(sql`DELETE FROM users WHERE id = ${c.id}`);
  }
}

/** O percurso inteiro; devolve os ids que o teste confere depois. */
export async function percorrerRh(p: PercursoRh): Promise<{ funcionario: number; anonimizado: number }> {
  const { app, raiz, sessao, prefixo: P, cpfBase } = p;
  const cpf = (i: number) => cpfFicticioRh(cpfBase + i);

  const pedir = async (method: Metodo, url: string, corpo?: unknown, esperado = 200) => {
    const r = await app.inject({
      method,
      url: `${RHAPI}${url}`,
      ...comSessao(sessao, corpo === undefined ? {} : { 'content-type': 'application/json' }),
      ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
    });
    expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
    return r;
  };
  const enviar = async (
    method: 'POST' | 'PUT',
    url: string,
    campos: Record<string, string>,
    arquivo?: { campo: string; nome: string },
    esperado = 200,
  ) => {
    const m = multipart(
      campos,
      arquivo ? { [arquivo.campo]: { nome: arquivo.nome, tipo: 'image/png', bytes: PNG_1PX } } : {},
    );
    const r = await app.inject({
      method,
      url: `${RHAPI}${url}`,
      ...comSessao(sessao, m.headers),
      payload: m.payload,
    });
    expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
    return r;
  };
  const um = async (consulta: ReturnType<typeof sql>): Promise<number> => {
    const [l] = (await raiz.execute(consulta)) as unknown as [{ id: number }[]];
    expect(l[0], 'linha esperada').toBeDefined();
    return Number(l[0]!.id);
  };

  // ---- configuração: departamentos e cargos (um inativo de cada) -----------
  await pedir('POST', '/config/departamentos', { name: `${P}Depto`, description: 'x', active: '1' });
  const depto = await um(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Depto`}`);
  await pedir('POST', '/config/departamentos', { name: `${P}Depto2`, description: '', active: '1' });
  const depto2 = await um(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Depto2`}`);
  await pedir('PUT', `/config/departamentos/${depto2}`, {
    name: `${P}Depto2`,
    description: 'y',
    active: '1',
  });
  await pedir('GET', '/config/departamentos');
  await pedir('GET', `/config/departamentos/${depto}`);
  await pedir('POST', '/config/cargos', {
    title: `${P}Cargo`,
    department_id: String(depto),
    description: 'c',
    active: '1',
  });
  const cargo = await um(sql`SELECT id FROM rh_job_positions WHERE title = ${`${P}Cargo`}`);
  await pedir('POST', '/config/cargos', {
    title: `${P}Cargo2`,
    department_id: String(depto2),
    description: '',
    active: '1',
  });
  const cargo2 = await um(sql`SELECT id FROM rh_job_positions WHERE title = ${`${P}Cargo2`}`);
  await pedir('PUT', `/config/cargos/${cargo2}`, {
    title: `${P}Cargo2`,
    department_id: String(depto2),
    description: 'z',
    active: '1',
  });
  await pedir('GET', '/config/cargos');
  await pedir('GET', `/config/cargos/${cargo}`);

  // ---- cadastro com foto, conselho e ASO (vencimentos, agenda, conta) ------
  const form = (i: number, nome: string, extra: Record<string, string> = {}) => ({
    full_name: `${P}${nome}`,
    cpf: cpf(i),
    birth_date: '01/02/1990',
    gender: 'F',
    email: `${P.toLowerCase()}${nome.toLowerCase()}@example.com`,
    phone: '(11) 3000-0000',
    address_zip: '01001-000',
    address_street: 'Rua Ficticia',
    address_number: '1',
    address_neighborhood: 'Centro',
    address_city: 'Cidade',
    address_state: 'SP',
    department_id: String(depto),
    job_position_id: String(cargo),
    admission_date: '2021-03-01',
    contract_type: 'CLT',
    status: 'ativo',
    regional_council: 'COREN',
    council_number: '000000',
    council_expiry: '2027-06-30',
    aso_admissional_date: '2021-02-20',
    aso_next_date: '2027-02-20',
    notes: 'observação fictícia',
    ...extra,
  });
  await pedir('GET', '/funcionarios/opcoes');
  const criado = await enviar('POST', '/funcionarios', form(0, 'Pessoa'), {
    campo: 'photo',
    nome: 'foto.png',
  });
  const emp = Number(criado.json<{ id: number }>().id);
  await pedir('GET', `/funcionarios/opcoes?id=${emp}`);
  await pedir('GET', `/funcionarios?busca=${encodeURIComponent(P)}`);
  await pedir('GET', `/funcionarios?departamento=${depto}&cargo=${cargo}&status=ativo&contrato=CLT&p=1`);
  await pedir('GET', '/funcionarios/exportar.csv');
  await pedir('GET', `/funcionarios/${emp}`);
  await pedir('GET', `/funcionarios/${emp}/impressao`);
  await pedir('GET', `/funcionarios/${emp}/foto`);
  await pedir('GET', `/funcionarios/${emp}/resumo`);
  // edição: troca o setor, o cargo, o nome e a foto (histórico, conta e setor sincronizados)
  await enviar(
    'PUT',
    `/funcionarios/${emp}`,
    form(0, 'Pessoa', {
      full_name: `${P}Pessoa Editada`,
      department_id: String(depto2),
      job_position_id: String(cargo2),
      council_expiry: '2028-01-31',
      aso_next_date: '2028-02-20',
    }),
    { campo: 'photo', nome: 'foto2.png' },
  );
  // o setor e o cargo inativos já gravados continuam aceitos (XR1)
  await pedir('PUT', `/config/departamentos/${depto2}`, {
    name: `${P}Depto2`,
    description: 'y',
    active: '0',
  });
  await enviar(
    'PUT',
    `/funcionarios/${emp}`,
    form(0, 'Pessoa', {
      full_name: `${P}Pessoa Editada`,
      department_id: String(depto2),
      job_position_id: String(cargo2),
    }),
  );

  // ---- acesso ao portal --------------------------------------------------------
  await pedir('POST', `/funcionarios/${emp}/acesso`, {});
  await pedir('POST', `/funcionarios/${emp}/acesso/redefinir`, {});
  const semConta = Number(
    (await enviar('POST', '/funcionarios', form(1, 'SemConta', { email: '' }))).json<{ id: number }>().id,
  );
  // a conta criada pelo cadastro sai, e uma conta própria do portal entra no lugar (L6)
  await raiz.execute(sql`DELETE FROM rh_user_profile WHERE employee_id = ${semConta}`);
  await raiz.execute(
    sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id IN (SELECT id FROM users WHERE username = ${cpf(1)})`,
  );
  await raiz.execute(sql`DELETE FROM users WHERE username = ${cpf(1)}`);
  await raiz.execute(
    sql`INSERT INTO users (name, username, email, password_hash, is_admin, active) VALUES (${`${P}Conta Livre`}, ${`${P}livre`}, ${`${P.toLowerCase()}livre@example.com`}, '$2y$12$abcdefghijklmnopqrstuuJ6Y7Cq0n1k7m3tM0bY2cJ7VtZb2yW1y', 0, 1)`,
  );
  const livre = await um(sql`SELECT id FROM users WHERE username = ${`${P}livre`}`);
  await pedir('GET', `/funcionarios/${semConta}/acesso/contas-livres`);
  await pedir('POST', `/funcionarios/${semConta}/acesso/vincular`, { user_id: livre });
  await pedir('GET', '/config/acessos');
  await pedir('POST', `/config/acessos/${emp}`, {});
  await pedir('POST', `/config/acessos/${emp}/redefinir`, {});
  await pedir('POST', '/config/acessos/criar-todos', {});
  for (const escopo of ['padrao', 'todos'] as const) {
    const previa = (await pedir('GET', `/config/acessos/reenvio?escopo=${escopo}`)).json<{
      seraoRedefinidas: unknown[];
    }>();
    await pedir('POST', '/config/acessos/reenvio', {
      escopo,
      confirmacao: 'REENVIAR',
      esperado: String(previa.seraoRedefinidas.length),
    });
  }

  // ---- ficha: documentos, atestado, salário, pontos, elogios -------------------
  await enviar(
    'POST',
    `/funcionarios/${emp}/documentos`,
    { employee_id: String(emp), doc_type: 'EPI', title: 'EPI fictício', notes: 'n' },
    { campo: 'file', nome: 'epi.png' },
  );
  await enviar(
    'POST',
    `/funcionarios/${emp}/documentos`,
    { employee_id: String(emp), doc_type: 'Contrato', title: 'Contrato fictício', notes: '' },
    { campo: 'file', nome: 'contrato.png' },
  );
  const docs = (await raiz.execute(
    sql`SELECT id FROM rh_employee_documents WHERE employee_id = ${emp} ORDER BY id`,
  )) as unknown as [{ id: number }[]];
  const [doc1, doc2] = docs[0].map((d) => Number(d.id));
  await pedir('GET', `/arquivos/document/${doc1}`);
  await pedir('DELETE', `/documentos/${doc2}`);
  await enviar(
    'POST',
    `/funcionarios/${emp}/atestados`,
    {
      employee_id: String(emp),
      issue_date: '2026-01-05',
      days: '2',
      cid: 'Z00',
      doctor_name: 'Médica Fictícia',
      doctor_crm: '000000',
      notes: 'n',
    },
    { campo: 'file', nome: 'atestado.png' },
  );
  const atestado = await um(
    sql`SELECT id FROM rh_medical_certificates WHERE employee_id = ${emp} ORDER BY id DESC LIMIT 1`,
  );
  await pedir('GET', `/arquivos/certificate/${atestado}`);
  await pedir('GET', `/funcionarios/${emp}`);
  await pedir('POST', `/funcionarios/${emp}/salarios`, {
    employee_id: String(emp),
    salary: '3.210,50',
    effective_date: '2026-01-01',
    reason: 'reajuste',
  });
  await pedir('POST', `/funcionarios/${emp}/salarios`, {
    employee_id: String(emp),
    salary: '3.500,00',
    effective_date: '2026-02-01',
    reason: 'promoção',
  });
  const sal = await um(
    sql`SELECT id FROM rh_salary_history WHERE employee_id = ${emp} ORDER BY id DESC LIMIT 1`,
  );
  await pedir('DELETE', `/salarios/${sal}`);
  await pedir('POST', `/funcionarios/${emp}/pontos`, {
    employee_id: String(emp),
    points: '5',
    reason: 'pontualidade',
    category: 'geral',
  });
  await pedir('POST', `/funcionarios/${emp}/pontos`, {
    employee_id: String(emp),
    points: '-2',
    reason: 'atraso',
    category: 'geral',
  });
  const pt = await um(
    sql`SELECT id FROM rh_employee_scores WHERE employee_id = ${emp} ORDER BY id DESC LIMIT 1`,
  );
  await pedir('DELETE', `/pontos/${pt}`);
  await pedir('POST', `/funcionarios/${emp}/elogios`, {
    employee_id: String(emp),
    message: 'Bom trabalho',
    compliment_from: 'Equipe',
  });
  await pedir('POST', `/funcionarios/${emp}/elogios`, {
    employee_id: String(emp),
    message: 'Outro',
    compliment_from: '',
  });
  const el = await um(
    sql`SELECT id FROM rh_employee_compliments WHERE employee_id = ${emp} ORDER BY id DESC LIMIT 1`,
  );
  await pedir('DELETE', `/elogios/${el}`);

  // ---- treinamentos: catálogo e conclusão ---------------------------------------
  await pedir('POST', '/treinamentos/catalogo', {
    title: `${P}NR32`,
    description: 'd',
    category: 'NR',
    hours: '4,5',
    validity_months: '12',
    mandatory: '1',
    department_id: String(depto),
  });
  const cat = await um(sql`SELECT id FROM rh_training_catalog WHERE title = ${`${P}NR32`}`);
  await pedir('GET', '/treinamentos');
  await enviar(
    'POST',
    `/funcionarios/${emp}/treinamentos`,
    {
      employee_id: String(emp),
      catalog_id: String(cat),
      title: `${P}NR32`,
      completed_at: '2026-01-10',
      hours: '4',
      notes: 'n',
    },
    { campo: 'certificate', nome: 'cert.png' },
  );
  await enviar('POST', `/funcionarios/${emp}/treinamentos`, {
    employee_id: String(emp),
    catalog_id: '',
    title: `${P}Livre`,
    completed_at: '2026-01-11',
    hours: '',
    notes: '',
  });
  const tr = await um(
    sql`SELECT id FROM rh_training_records WHERE employee_id = ${emp} ORDER BY id DESC LIMIT 1`,
  );
  await pedir('DELETE', `/treinamentos/registros/${tr}`);
  // um título livre com o nome da pessoa: a anonimização o reescreve
  // (seg2-02), o que pede UPDATE(title) em rh_training_records
  await enviar('POST', `/funcionarios/${emp}/treinamentos`, {
    employee_id: String(emp),
    catalog_id: '',
    title: `Reciclagem ${P}Pessoa`,
    completed_at: '2026-01-12',
    hours: '',
    notes: '',
  });

  // ---- rotas sem tela: advertências, dependentes, assinaturas -------------------
  await enviar(
    'POST',
    `/funcionarios/${emp}/advertencias`,
    {
      employee_id: String(emp),
      type: 'escrita',
      reason: 'motivo',
      incident_date: '2026-01-12',
      witnesses: 'ninguém',
    },
    { campo: 'file', nome: 'adv.png' },
  );
  await enviar('POST', `/funcionarios/${emp}/advertencias`, {
    employee_id: String(emp),
    type: '',
    reason: 'outro',
    incident_date: '2026-01-13',
    witnesses: '',
  });
  const adv = await um(sql`SELECT id FROM rh_warnings WHERE employee_id = ${emp} ORDER BY id DESC LIMIT 1`);
  await pedir('DELETE', `/advertencias/${adv}`);
  await pedir('POST', `/funcionarios/${emp}/dependentes`, {
    employee_id: String(emp),
    full_name: 'Dependente Fictício',
    cpf: cpf(2),
    birth_date: '2015-05-05',
    relationship: 'filho',
    for_health_plan: '1',
    for_ir: '1',
    notes: '',
  });
  await pedir('POST', `/funcionarios/${emp}/dependentes`, {
    employee_id: String(emp),
    full_name: 'Outro Dependente',
    cpf: '',
    birth_date: '',
    relationship: '',
    for_health_plan: '',
    for_ir: '',
    notes: '',
  });
  const dep = await um(
    sql`SELECT id FROM rh_employee_dependents WHERE employee_id = ${emp} ORDER BY id DESC LIMIT 1`,
  );
  await pedir('DELETE', `/dependentes/${dep}`);
  await pedir('POST', '/assinaturas', {
    employee_id: emp,
    document_type: 'termo',
    document_id: doc1,
    document_title: 'Termo fictício',
    content_to_sign: 'conteúdo',
  });
  const ass = await um(
    sql`SELECT id FROM rh_digital_signatures WHERE employee_id = ${emp} ORDER BY id DESC LIMIT 1`,
  );
  await pedir('GET', `/assinaturas/${ass}`);
  await pedir('GET', `/funcionarios/${emp}`);
  await pedir('GET', `/funcionarios/${emp}/impressao`);

  // ---- anonimização do desligado e exclusão ------------------------------------
  await enviar(
    'PUT',
    `/funcionarios/${emp}`,
    form(0, 'Pessoa', {
      full_name: `${P}Pessoa Editada`,
      department_id: String(depto2),
      job_position_id: String(cargo2),
      status: 'desligado',
      termination_date: '2026-02-28',
    }),
  );
  // a conta vinculada com o perfil preenchido: a anonimização zera tudo pela
  // visão de contas, com SÓ os privilégios de produção (XR30, seg1-03)
  await raiz.execute(sql`
    UPDATE users u JOIN rh_user_profile p ON p.user_id = u.id
       SET u.phone = '(00) 0000-0000', u.avatar = 'uploads/avatars/rh-banco-ficticio.png',
           u.job_title = 'Cargo fictício', u.sector = 'Setor fictício',
           u.two_factor_secret = 'JBSWY3DPEHPK3PXP', u.two_factor_enabled = 1
     WHERE p.employee_id = ${emp}`);
  await pedir('POST', `/funcionarios/${emp}/anonimizar`, {});
  expect(
    await um(sql`
      SELECT COUNT(*) AS id FROM users u JOIN rh_user_profile p ON p.user_id = u.id
       WHERE p.employee_id = ${emp} AND u.phone IS NULL AND u.avatar IS NULL AND u.job_title IS NULL
         AND u.sector IS NULL AND u.two_factor_secret IS NULL AND u.two_factor_enabled = 0
         AND u.password_hash IS NULL AND u.active = 0`),
  ).toBe(1);
  expect(
    await um(sql`
      SELECT COUNT(*) AS id FROM rh_training_records
       WHERE employee_id = ${emp} AND title LIKE 'Reciclagem %'
         AND title LIKE '%[anonimizado]%' AND title NOT LIKE '%Pessoa%'`),
  ).toBe(1);
  await pedir('GET', `/funcionarios/${emp}`);
  await pedir('DELETE', `/funcionarios/${semConta}`);
  // cargo e departamento sem ninguém saem
  const cargoLivre = await um(sql`SELECT id FROM rh_job_positions WHERE title = ${`${P}Cargo`}`);
  await pedir('DELETE', `/config/cargos/${cargoLivre}`);
  await pedir('DELETE', `/config/departamentos/${depto}`);
  return { funcionario: semConta, anonimizado: emp };
}
