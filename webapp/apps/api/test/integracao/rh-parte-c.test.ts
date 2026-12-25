/**
 * Integração da parte (c) do RH (docs/porte-rh-parte-c.md §7.4): matriz de
 * permissões por rota, CSRF, 404 do id inexistente (XR215), departamento
 * inativo (XR210–XR212), comunicados com capa e anexo (XR213, XR214, XR230)
 * e despacho, pesquisas (U4: anônima sem ligação por hora, ordem ou
 * contador; XR224), recrutamento com a candidatura pública (isca, carimbo,
 * teto por IP, token inteiro, exclusão com o controle de envio: XR216,
 * XR217), banco de talentos (CSV neutro: XR218), onboarding (XR221),
 * aniversariantes (lista, cartaz, configuração), a anonimização estendida
 * (atacante: XR227) e o tradutor (XR225). Dados fictícios.
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { enderecosAntigosDoRh } from '../../src/modulos/rh/enderecosAntigos';
import { lerConsultaPhp as consultaAntiga } from '../../src/nucleo/tradutor';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart, PNG_1PX } from '../apoio/intranet';

const P = 'rh6c_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
type Quem = 'admin' | 'gestor' | 'comissao' | 'func' | 'nada';
const sessoes = {} as Record<Quem, Sessao>;
const ids = {} as Record<Quem, number>;
let amb: AmbienteTeste;
let pasta = '';
const db = () => amb.deps.banco.db;
type Linha = Record<string, unknown>;
async function q(c: ReturnType<typeof sql>): Promise<Linha[]> {
  return ((await db().execute(c)) as unknown as [Linha[]])[0];
}

const CHAVES_GESTOR = [
  'announcements.view',
  'announcements.create',
  'announcements.edit',
  'announcements.delete',
  'surveys.view',
  'surveys.create',
  'surveys.edit',
  'surveys.delete',
  'recruitment.view',
  'recruitment.create',
  'recruitment.edit',
  'recruitment.delete',
  'talent_pool.view',
  'talent_pool.export',
  'talent_pool.delete',
  'onboarding.view',
  'onboarding.edit',
  'onboarding.manage_templates',
  'birthdays.view',
  'birthdays.export',
  'birthdays.configure',
  'employees.view',
  'employees.delete',
];
const CHAVES = {
  gestor: CHAVES_GESTOR,
  comissao: ['complaints.view', 'complaints.respond'],
  func: ['my.view', 'announcements.view', 'surveys.view', 'complaints.create', 'birthdays.view'],
} as const;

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

let dAtivo = 0;
let dInativo = 0;
let dInativo2 = 0;
let fFunc = 0;
let fInativo = 0;
let fDesligado = 0;
let uInativa = 0;

async function inserirFuncionario(
  nome: string,
  n: number,
  extra: Record<string, string | number | null> = {},
) {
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

async function limpar(): Promise<void> {
  await db().execute(sql`DELETE FROM rh_announcements WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_surveys WHERE title LIKE ${`${P}%`}`);
  await db().execute(
    sql`DELETE FROM rh_candidates WHERE email LIKE ${`${P}%`} OR full_name LIKE ${`${P}%`} OR full_name = '=1+1'`,
  );
  await db().execute(sql`DELETE FROM rh_public_submissions WHERE email LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_recruitment_jobs WHERE title LIKE ${`${P}%`}`);
  await db().execute(sql`DELETE FROM rh_onboarding_templates WHERE name LIKE ${`${P}%`}`);
  await db().execute(
    sql`DELETE FROM notifications WHERE title LIKE ${`%${P}%`} OR title = 'Aniversariante(s) do dia!'`,
  );
  await db().execute(sql`DELETE FROM mail_queue WHERE subject LIKE ${`%${P}%`}`);
  await db().execute(sql`DELETE FROM settings WHERE setting_key LIKE 'rh.birthdays.%'`);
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
    await db().execute(sql`DELETE FROM rh_onboarding_progress WHERE employee_id IN (${lista})`);
    await db().execute(sql`DELETE FROM rh_user_profile WHERE employee_id IN (${lista})`);
    await db().execute(sql`DELETE FROM rh_employee_records WHERE employee_id IN (${lista})`);
    await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6c-'));
  amb = await montarAmbiente({
    extra: {
      UPLOADS_DIR: join(pasta, 'uploads'),
      STORAGE_DIR: join(pasta, 'storage'),
      RH_CANDIDATURAS_POR_HORA: '2',
    },
  });
  await limpar();
  await limparFixtures(db(), P);
  await db().execute(sql`DELETE FROM rh_public_submissions WHERE ip_address = '127.0.0.1'`);
  for (const [nome, ativo] of [
    ['Ativo', 1],
    ['Inativo', 0],
    ['Inativo2', 0],
  ] as const) {
    await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}${nome}`}, ${ativo})`);
  }
  const deps = await q(sql`SELECT id, name FROM rh_departments WHERE name LIKE ${`${P}%`}`);
  const dep = (n: string) => Number(deps.find((d) => d.name === `${P}${n}`)!.id);
  dAtivo = dep('Ativo');
  dInativo = dep('Inativo');
  dInativo2 = dep('Inativo2');
  const hash = await gerarHashSenha(SENHA);
  for (const quem of ['admin', 'gestor', 'comissao', 'func', 'nada'] as Quem[]) {
    const login = `${P}${quem}`;
    ids[quem] = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
      admin: quem === 'admin',
    });
    if (quem === 'nada') await conceder(db(), 'user', ids[quem], 'intranet', ['documents.view']);
    else if (quem !== 'admin') await conceder(db(), 'user', ids[quem], 'rh', [...CHAVES[quem]]);
    await limparTentativas(amb.deps);
    sessoes[quem] = (await entrar(amb.app, login, SENHA)).sessao!;
  }
  const hojeMes = new Date().toLocaleString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(5, 7);
  fFunc = await inserirFuncionario('Funcionaria', 61, {
    department_id: dAtivo,
    birth_date: `1991-${hojeMes}-15`,
  });
  fInativo = await inserirFuncionario('ContaInativa', 62, { department_id: dAtivo });
  fDesligado = await inserirFuncionario('Desligado', 63, { department_id: dAtivo, status: 'desligado' });
  uInativa = await criarUsuario(db(), {
    username: `${P}inativa`,
    hash,
    nome: 'Inativa',
    email: `${P}inativa@example.com`,
    admin: false,
  });
  await db().execute(sql`UPDATE users SET active = 0 WHERE id = ${uInativa}`);
  await db().execute(
    sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${ids.func}, ${fFunc}), (${uInativa}, ${fInativo})`,
  );
}, 120_000);

afterAll(async () => {
  await limpar();
  await db().execute(
    sql`DELETE FROM audit_log WHERE module = 'rh' AND entity IN ('announcements','surveys','recruitment_jobs','candidates','onboarding_templates','onboarding_progress','birthdays')`,
  );
  await limparFixtures(db(), P);
  await amb?.encerrar();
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

const enviar = (
  quem: Quem,
  method: 'POST' | 'PUT',
  url: string,
  campos: Record<string, string>,
  arquivos: Parameters<typeof multipart>[1] = {},
) => {
  const mp = multipart(campos, arquivos);
  return amb.app.inject({
    method,
    url: `${RHAPI}${url}`,
    payload: mp.payload,
    ...comSessao(sessoes[quem], mp.headers),
  });
};

const publico = (
  method: 'GET' | 'POST',
  url: string,
  payload?: unknown,
  headers: Record<string, string> = {},
) =>
  amb.app.inject({
    method,
    url: `${API}/publico/rh${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    headers: { origin: amb.deps.config.origem, ...headers },
  });

// ---------------------------------------------------------------------------
describe('matriz de permissões (amostra por área)', () => {
  const casos: [string, 'GET' | 'POST', string, Quem[]][] = [
    ['lista de comunicados', 'GET', '/comunicados', ['admin', 'gestor', 'func']],
    ['opções do comunicado', 'GET', '/comunicados/opcoes', ['admin', 'gestor']],
    ['lista de pesquisas', 'GET', '/pesquisas', ['admin', 'gestor', 'func']],
    ['vagas', 'GET', '/recrutamento/vagas', ['admin', 'gestor']],
    ['banco de talentos', 'GET', '/banco-de-talentos', ['admin', 'gestor']],
    ['onboarding', 'GET', '/onboarding', ['admin', 'gestor']],
    ['aniversariantes', 'GET', '/aniversariantes', ['admin', 'gestor', 'func']],
    ['configuração do cartaz', 'GET', '/config/aniversariantes', ['admin', 'gestor']],
    ['denúncias', 'GET', '/denuncias', ['admin', 'comissao']],
    ['bilhete do canal', 'POST', '/denuncias/bilhete', ['admin', 'func']],
  ];
  for (const [nome, metodo, url, podem] of casos) {
    it(nome, async () => {
      for (const quem of Object.keys(sessoes) as Quem[]) {
        const r = await chamar(quem, metodo, url, metodo === 'POST' ? {} : undefined);
        if (podem.includes(quem)) expect(r.statusCode, `${quem} ${url}`).not.toBe(403);
        else expect(r.statusCode, `${quem} ${url}`).toBe(403);
      }
      expect((await chamar(null, metodo, url)).statusCode).toBe(401);
    });
  }

  it('CSRF: gravar sem o cabeçalho é recusado', async () => {
    const r = await amb.app.inject({
      method: 'POST',
      url: `${RHAPI}/pesquisas`,
      payload: { titulo: `${P}csrf` },
      cookies: { unificar_sessao: sessoes.gestor.cookie },
    });
    expect(r.statusCode).toBe(403);
    expect(await q(sql`SELECT id FROM rh_surveys WHERE title = ${`${P}csrf`}`)).toHaveLength(0);
  });

  it('XR215: id inexistente → 404', async () => {
    for (const [m, u] of [
      ['DELETE', '/comunicados/999999999'],
      ['POST', '/comunicados/999999999/publicar'],
      ['POST', '/pesquisas/999999999/encerrar'],
      ['DELETE', '/pesquisas/999999999'],
      ['DELETE', '/recrutamento/vagas/999999999'],
      ['DELETE', '/onboarding/modelos/999999999'],
      ['POST', '/onboarding/progresso/999999999/alternar'],
    ] as const) {
      expect((await chamar('gestor', m, u, m === 'POST' ? {} : undefined)).statusCode, u).toBe(404);
    }
  });
});

// ---------------------------------------------------------------------------
describe('comunicados (RHC26–RHC37)', () => {
  let id = 0;
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

  it('cria publicado com capa e anexo e despacha só a contas ativas (XR214), e-mail sem a capa (XR230)', async () => {
    const r = await enviar(
      'gestor',
      'POST',
      '/comunicados',
      {
        titulo: `${P}Aviso geral`,
        tipo: 'urgente',
        resumo: 'Resumo curto',
        corpoHtml: '<p>Corpo <b>forte</b></p>',
        departamentoId: String(dAtivo),
        portal: '1',
        enviarEmail: '1',
        publicarAgora: '1',
      },
      {
        capa: { nome: 'capa.png', tipo: 'image/png', bytes: PNG_1PX },
        anexo: { nome: 'regras.pdf', tipo: 'application/pdf', bytes: PDF },
      },
    );
    expect(r.statusCode, r.body).toBe(201);
    const b = r.json<{ id: number; despacho: RH.DespachoComunicado; mensagem: string }>();
    id = b.id;
    expect(b.despacho).toEqual({ notificados: 1, emailsEnfileirados: 2 });
    expect(b.mensagem).toBe(
      'Comunicado publicado. 1 funcionário(s) notificado(s) no portal. 2 e-mail(s) enfileirado(s).',
    );
    const [a] = await q(
      sql`SELECT body, image_path, attachment_path, attachment_name, notified_at, emailed_at FROM rh_announcements WHERE id = ${id}`,
    );
    expect(a!.body).toBe('Corpo forte');
    expect(String(a!.image_path)).toMatch(/^uploads\/announcements\//);
    expect(String(a!.attachment_path)).toMatch(/^storage\/uploads\/announcement_files\//);
    expect(a!.attachment_name).toBe('regras.pdf');
    const notif = await q(
      sql`SELECT user_id, type, link FROM notifications WHERE title = ${`Comunicado: ${P}Aviso geral`}`,
    );
    expect(notif.map((n) => Number(n.user_id))).toEqual([ids.func]);
    expect(notif[0]!.type).toBe('warning');
    expect(notif[0]!.link).toBe(`index.php?m=rh&page=my&action=announcement&id=${id}`);
    const mails = await q(
      sql`SELECT body_html FROM mail_queue WHERE ref_type = 'announcement' AND ref_id = ${id}`,
    );
    expect(mails).toHaveLength(2);
    for (const m of mails) expect(String(m.body_html)).not.toContain('announcements/');
    const [aud] = await q(
      sql`SELECT details FROM audit_log WHERE entity = 'announcements' AND entity_id = ${String(id)} AND action = 'create'`,
    );
    expect(aud!.details).toBeNull();
  });

  it('salvar de novo não reenvia (marcas tomadas)', async () => {
    const r = await enviar('gestor', 'PUT', `/comunicados/${id}`, {
      titulo: `${P}Aviso geral`,
      tipo: 'urgente',
      corpoHtml: '<p>Corpo novo</p>',
      departamentoId: String(dAtivo),
      portal: '1',
      enviarEmail: '1',
      publicarAgora: '1',
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json<{ despacho: RH.DespachoComunicado }>().despacho).toEqual({
      notificados: 0,
      emailsEnfileirados: 0,
    });
  });

  it('XR213: capa nova válida + anexo inválido → 422, nada muda e a capa antiga fica', async () => {
    const [antes] = await q(
      sql`SELECT image_path, attachment_path, title FROM rh_announcements WHERE id = ${id}`,
    );
    const capaAntiga = join(pasta, 'uploads', 'rh', String(antes!.image_path).replace(/^uploads\//, ''));
    expect(existsSync(capaAntiga)).toBe(true);
    const r = await enviar(
      'gestor',
      'PUT',
      `/comunicados/${id}`,
      { titulo: `${P}Trocado`, corpoHtml: '<p>x</p>', departamentoId: String(dAtivo) },
      {
        capa: { nome: 'nova.png', tipo: 'image/png', bytes: PNG_1PX },
        anexo: { nome: 'virus.exe', tipo: 'application/octet-stream', bytes: Buffer.from('MZ') },
      },
    );
    expect(r.statusCode).toBe(422);
    expect(r.json<{ mensagem: string }>().mensagem).toMatch(/^Anexo: /);
    const [depois] = await q(
      sql`SELECT image_path, attachment_path, title FROM rh_announcements WHERE id = ${id}`,
    );
    expect(depois).toEqual(antes);
    expect(existsSync(capaAntiga)).toBe(true);
  });

  it('XR210: departamento inativo gravado fica; inativo novo é recusado; público continua restrito', async () => {
    await db().execute(sql`UPDATE rh_announcements SET department_id = ${dInativo} WHERE id = ${id}`);
    const ok = await enviar('gestor', 'PUT', `/comunicados/${id}`, {
      titulo: `${P}Aviso geral`,
      corpoHtml: '<p>x</p>',
      departamentoId: String(dInativo),
      portal: '1',
      publicarAgora: '1',
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const [a] = await q(sql`SELECT department_id FROM rh_announcements WHERE id = ${id}`);
    expect(Number(a!.department_id)).toBe(dInativo);
    const opcoes = (
      await chamar('gestor', 'GET', `/comunicados/opcoes?id=${id}`)
    ).json<RH.OpcoesComunicado>();
    expect(opcoes.departamentos.find((d) => d.id === dInativo)?.inativo).toBe(true);
    expect(opcoes.departamentos.find((d) => d.id === dInativo2)).toBeUndefined();
    const nao = await enviar('gestor', 'PUT', `/comunicados/${id}`, {
      titulo: `${P}Aviso geral`,
      corpoHtml: '<p>x</p>',
      departamentoId: String(dInativo2),
    });
    expect(nao.statusCode).toBe(422);
    // A funcionária é do departamento ativo: não lê o do inativo.
    expect((await chamar('func', 'GET', `/comunicados/${id}/portal`)).statusCode).toBe(404);
    await db().execute(sql`UPDATE rh_announcements SET department_id = NULL WHERE id = ${id}`);
  });

  it('leitura no portal registra a leitura; lista do portal (DR213)', async () => {
    const r = await chamar('func', 'GET', `/comunicados/${id}/portal`);
    expect(r.statusCode, r.body).toBe(200);
    expect(
      await q(
        sql`SELECT 1 FROM rh_announcement_reads WHERE announcement_id = ${id} AND user_id = ${ids.func}`,
      ),
    ).toHaveLength(1);
    const l = (await chamar('func', 'GET', '/comunicados')).json<{
      itens: RH.ComunicadoDaLista[];
      gerencia: boolean;
    }>();
    expect(l.gerencia).toBe(false);
    expect(l.itens.find((c) => c.id === id)?.lido).toBe(true);
    expect((await chamar('nada', 'GET', `/comunicados/${id}`)).statusCode).toBe(403);
  });

  it('excluir apaga capa e anexo', async () => {
    const [a] = await q(sql`SELECT image_path FROM rh_announcements WHERE id = ${id}`);
    const capa = join(pasta, 'uploads', 'rh', String(a!.image_path).replace(/^uploads\//, ''));
    const r = await chamar('gestor', 'DELETE', `/comunicados/${id}`);
    expect(r.statusCode).toBe(200);
    expect(existsSync(capa)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe('pesquisas (RHC38–RHC51, U4)', () => {
  let anon = 0;
  let ident = 0;
  const perguntas = [
    { question: 'Nota geral', type: 'rating', required: '1' },
    { question: 'Comentário', type: 'text' },
    { question: 'Quantos anos de casa?', type: 'number' },
  ];

  it('cria anônima e identificada; sem pergunta válida → 422', async () => {
    expect(
      (await chamar('gestor', 'POST', '/pesquisas', { titulo: `${P}vazia`, perguntas: [{ question: '' }] }))
        .statusCode,
    ).toBe(422);
    const r1 = await chamar('gestor', 'POST', '/pesquisas', {
      titulo: `${P}Clima anônima`,
      situacao: 'ativa',
      anonima: '1',
      portal: '1',
      perguntas,
    });
    expect(r1.statusCode, r1.body).toBe(201);
    anon = r1.json<{ id: number }>().id;
    expect(r1.json<{ mensagem: string }>().mensagem).toMatch(
      /^Pesquisa criada com 3 pergunta\(s\)\. 1 funcionário\(s\) notificado\(s\) no portal\.$/,
    );
    const r2 = await chamar('gestor', 'POST', '/pesquisas', {
      titulo: `${P}Identificada`,
      situacao: 'ativa',
      perguntas,
    });
    ident = r2.json<{ id: number }>().id;
  });

  it('as opções da escolha voltam na leitura (coluna JSON entregue já decodificada pelo driver)', async () => {
    const r = await chamar('gestor', 'POST', '/pesquisas', {
      titulo: `${P}Com opções`,
      perguntas: [
        { question: 'Turno', type: 'choice', options: 'Manhã\nTarde' },
        { question: 'Benefícios', type: 'multiple', options: 'Creche\nPlano' },
        { question: 'Nota', type: 'scale' },
      ],
    });
    expect(r.statusCode, r.body).toBe(201);
    const id = r.json<{ id: number }>().id;
    const e = await chamar('gestor', 'GET', `/pesquisas/${id}/edicao`);
    expect(e.statusCode, e.body).toBe(200);
    const corpo = e.json<{ perguntas: RH.PerguntaDaPesquisa[] }>();
    expect(corpo.perguntas.map((x) => x.opcoes)).toEqual([
      { options: ['Manhã', 'Tarde'] },
      { options: ['Creche', 'Plano'] },
      { min: 0, max: 10, min_label: '', max_label: '' },
    ]);
  });

  it('XR224: número fora do inteiro → "Responda corretamente"', async () => {
    const qs = await q(
      sql`SELECT id, type FROM rh_survey_questions WHERE survey_id = ${anon} ORDER BY sort_order`,
    );
    const r = await chamar('func', 'POST', `/pesquisas/${anon}/respostas`, {
      respostas: { [String(qs[0]!.id)]: '4', [String(qs[2]!.id)]: '99999999999' },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json<{ mensagem: string }>().mensagem).toBe('Responda corretamente: Quantos anos de casa?');
  });

  it('U4: a resposta anônima não liga à pessoa (hora, ordem, contador)', async () => {
    const [ai] = await q(
      sql`SELECT AUTO_INCREMENT AS ai FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rh_survey_responses'`,
    );
    if (Number(ai!.ai) < 2 ** 40 + 1) {
      // DR207: sem o contador da migração 023 o app recusa (503) e não grava nada.
      const qs0 = await q(
        sql`SELECT id FROM rh_survey_questions WHERE survey_id = ${anon} ORDER BY sort_order`,
      );
      const r503 = await chamar('func', 'POST', `/pesquisas/${anon}/respostas`, {
        respostas: { [String(qs0[0]!.id)]: '4' },
      });
      expect(r503.statusCode).toBe(503);
      await db().execute(sql.raw(`ALTER TABLE rh_survey_responses AUTO_INCREMENT = ${2 ** 41}`));
    }
    const qs = await q(sql`SELECT id FROM rh_survey_questions WHERE survey_id = ${anon} ORDER BY sort_order`);
    const r = await chamar('func', 'POST', `/pesquisas/${anon}/respostas`, {
      respostas: {
        [String(qs[0]!.id)]: '4',
        [String(qs[1]!.id)]: 'Texto da funcionária',
        [String(qs[2]!.id)]: '3,6',
      },
    });
    expect(r.statusCode, r.body).toBe(200);
    const [s] = await q(
      sql`SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS dia FROM rh_surveys WHERE id = ${anon}`,
    );
    const resp = await q(
      sql`SELECT id, user_id, rating, answer, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS c FROM rh_survey_responses WHERE survey_id = ${anon}`,
    );
    expect(resp).toHaveLength(3);
    for (const x of resp) {
      expect(x.user_id).toBeNull();
      expect(x.c).toBe(`${String(s!.dia)} 00:00:00`);
      expect(BigInt(String(x.id)) <= BigInt(2 ** 40)).toBe(true);
    }
    expect(resp.find((x) => x.answer === '3.6')?.rating).toBe(4);
    const [p] = await q(
      sql`SELECT DATE_FORMAT(completed_at, '%H:%i:%s') AS h FROM rh_survey_participations WHERE survey_id = ${anon} AND user_id = ${ids.func}`,
    );
    expect(p!.h).toBe('00:00:00');
    // A identificada guarda a conta e a hora.
    const qi = await q(
      sql`SELECT id FROM rh_survey_questions WHERE survey_id = ${ident} ORDER BY sort_order`,
    );
    expect(
      (
        await chamar('func', 'POST', `/pesquisas/${ident}/respostas`, {
          respostas: { [String(qi[0]!.id)]: '5' },
        })
      ).statusCode,
    ).toBe(200);
    const [ri] = await q(sql`SELECT user_id FROM rh_survey_responses WHERE survey_id = ${ident}`);
    expect(Number(ri!.user_id)).toBe(ids.func);
    expect(
      (
        await chamar('func', 'POST', `/pesquisas/${ident}/respostas`, {
          respostas: { [String(qi[0]!.id)]: '5' },
        })
      ).statusCode,
    ).toBe(409);
  });

  it('resultados agregados (só quem gerencia); perguntas congeladas com resposta', async () => {
    expect((await chamar('func', 'GET', `/pesquisas/${anon}/resultados`)).statusCode).toBe(403);
    const r = (await chamar('gestor', 'GET', `/pesquisas/${anon}/resultados`)).json<RH.ResultadoPesquisa>();
    expect(r.participantes).toBe(1);
    expect(r.perguntas[0]!.estatistica.media).toBe(4);
    expect(r.perguntas[1]!.estatistica.lista).toEqual(['Texto da funcionária']);
    const ed = await chamar('gestor', 'PUT', `/pesquisas/${anon}`, {
      titulo: `${P}Clima anônima`,
      situacao: 'ativa',
      anonima: '1',
      portal: '1',
      perguntas: [{ question: 'Outra', type: 'rating' }],
    });
    expect(ed.json<{ mensagem: string }>().mensagem).toBe(
      'Pesquisa atualizada. As perguntas não foram alteradas porque já existem respostas.',
    );
    expect(await q(sql`SELECT id FROM rh_survey_questions WHERE survey_id = ${anon}`)).toHaveLength(3);
  });

  it('XR211: departamento inativo gravado fica; inativo novo é recusado', async () => {
    await db().execute(sql`UPDATE rh_surveys SET department_id = ${dInativo} WHERE id = ${ident}`);
    const ok = await chamar('gestor', 'PUT', `/pesquisas/${ident}`, {
      titulo: `${P}Identificada`,
      departamentoId: String(dInativo),
      perguntas,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const nao = await chamar('gestor', 'PUT', `/pesquisas/${ident}`, {
      titulo: `${P}Identificada`,
      departamentoId: String(dInativo2),
      perguntas,
    });
    expect(nao.statusCode).toBe(422);
  });
});

// ---------------------------------------------------------------------------
describe('recrutamento, candidatura pública e banco de talentos (RHC53–RHC70)', () => {
  let vaga = 0;
  let outraVaga = 0;
  let token = '';
  const carimbo = () => String(Math.floor(Date.now() / 1000) - 10);
  const form = (email: string, extra: Record<string, string> = {}) =>
    multipart({
      vagaId: String(vaga),
      nome: `${P}Candidata`,
      email,
      cpf: '',
      aceite: '1',
      carimbo: carimbo(),
      ...extra,
    });

  it('cria a vaga com as cinco etapas; título vazio → 422; XR212', async () => {
    expect((await chamar('gestor', 'POST', '/recrutamento/vagas', { titulo: '' })).statusCode).toBe(422);
    const r = await chamar('gestor', 'POST', '/recrutamento/vagas', {
      titulo: `${P}Enfermeira`,
      departamentoId: String(dAtivo),
    });
    expect(r.statusCode, r.body).toBe(201);
    vaga = r.json<{ id: number }>().id;
    outraVaga = (await chamar('gestor', 'POST', '/recrutamento/vagas', { titulo: `${P}Outra` })).json()
      .id as number;
    const p = (await chamar('gestor', 'GET', `/recrutamento/vagas/${vaga}`)).json<{
      colunas: RH.ColunaDoProcesso[];
    }>();
    expect(p.colunas.map((c) => c.nome)).toEqual(['Inscritos', ...RH.ETAPAS_PADRAO_VAGA]);
    expect(
      (
        await chamar('gestor', 'POST', '/recrutamento/vagas', {
          titulo: `${P}X`,
          departamentoId: String(dInativo),
        })
      ).statusCode,
    ).toBe(422);
  });

  it('isca, carimbo e envio com o token inteiro (XR216); repetido → 409; teto por IP', async () => {
    const isca = form(`${P}isca@example.com`, { site: 'http://spam' });
    const r0 = await publico('POST', '/candidaturas', isca.payload, isca.headers);
    expect(r0.statusCode).toBe(200);
    expect(await q(sql`SELECT id FROM rh_candidates WHERE email = ${`${P}isca@example.com`}`)).toHaveLength(
      0,
    );
    const rapida = form(`${P}rapida@example.com`, { carimbo: String(Math.floor(Date.now() / 1000)) });
    expect((await publico('POST', '/candidaturas', rapida.payload, rapida.headers)).statusCode).toBe(422);
    const ok = form(`${P}ana@example.com`);
    const r = await publico('POST', '/candidaturas', ok.payload, ok.headers);
    expect(r.statusCode, r.body).toBe(201);
    token = r.json<{ token: string }>().token;
    expect(token).toMatch(RH.TOKEN_CANDIDATURA);
    const [c] = await q(
      sql`SELECT lgpd_consent_ip, lgpd_consent_at FROM rh_candidates WHERE access_token = ${token}`,
    );
    expect(c!.lgpd_consent_ip).toBeTruthy();
    expect(c!.lgpd_consent_at).toBeTruthy();
    const rep = form(`${P}ana@example.com`);
    expect((await publico('POST', '/candidaturas', rep.payload, rep.headers)).statusCode).toBe(409);
    const segunda = form(`${P}bia@example.com`);
    expect((await publico('POST', '/candidaturas', segunda.payload, segunda.headers)).statusCode).toBe(201);
    const terceira = form(`${P}cris@example.com`);
    expect((await publico('POST', '/candidaturas', terceira.payload, terceira.headers)).statusCode).toBe(429);
  });

  it('acompanhar só por POST com o token inteiro; GET com token na URL não existe', async () => {
    const r = await publico('POST', '/candidaturas/consulta', { token });
    expect(r.statusCode).toBe(200);
    expect(r.json<RH.CandidaturaAcompanhada>().situacao).toBe('inscrito');
    expect((await publico('POST', '/candidaturas/consulta', { token: token.slice(0, 12) })).statusCode).toBe(
      404,
    );
    expect((await publico('GET', `/candidaturas/consulta?token=${token}`)).statusCode).toBe(404);
  });

  it('XR215: avaliar candidato de outra vaga → 422; mover e avaliar o certo', async () => {
    const [c] = await q(sql`SELECT id FROM rh_candidates WHERE access_token = ${token}`);
    const [etapa] = await q(
      sql`SELECT id FROM rh_recruitment_steps WHERE job_id = ${vaga} ORDER BY step_order LIMIT 1`,
    );
    const [etapaOutra] = await q(
      sql`SELECT id FROM rh_recruitment_steps WHERE job_id = ${outraVaga} ORDER BY step_order LIMIT 1`,
    );
    expect(
      (
        await chamar('gestor', 'POST', `/recrutamento/vagas/${vaga}/avaliar`, {
          candidatoId: c!.id,
          etapaId: etapaOutra!.id,
          resultado: 'aprovado',
        })
      ).statusCode,
    ).toBe(422);
    expect(
      (
        await chamar('gestor', 'POST', `/recrutamento/vagas/${vaga}/mover`, {
          candidatoId: c!.id,
          etapaId: etapa!.id,
        })
      ).statusCode,
    ).toBe(200);
    const av = await chamar('gestor', 'POST', `/recrutamento/vagas/${vaga}/avaliar`, {
      candidatoId: c!.id,
      etapaId: etapa!.id,
      resultado: 'reprovado',
    });
    expect(av.statusCode, av.body).toBe(200);
    const [d] = await q(sql`SELECT status, in_talent_pool, notes FROM rh_candidates WHERE id = ${c!.id}`);
    expect(d!.status).toBe('reprovado');
    expect(Number(d!.in_talent_pool)).toBe(1);
    expect(String(d!.notes)).toMatch(/\d{2}\/\d{2}\/\d{4}: Reprovado na etapa Triagem$/);
  });

  it('XR218: CSV do banco de talentos neutraliza fórmulas e audita a exportação', async () => {
    await db().execute(
      sql`INSERT INTO rh_candidates (job_id, full_name, email, access_token, status, in_talent_pool) VALUES (${vaga}, '=1+1', ${`${P}formula@example.com`}, ${'f'.repeat(64)}, 'banco_talentos', 1)`,
    );
    const r = await chamar('gestor', 'GET', '/banco-de-talentos/exportar.csv');
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("'=1+1");
    expect(r.body).not.toMatch(/(^|;)=1\+1/m);
    expect(
      await q(
        sql`SELECT id FROM audit_log WHERE action = 'export' AND entity = 'candidates' AND user_id = ${ids.gestor}`,
      ),
    ).not.toHaveLength(0);
    // XR219: busca literal.
    const b = (await chamar('gestor', 'GET', '/banco-de-talentos?busca=%25')).json<{ itens: unknown[] }>();
    expect(b.itens).toHaveLength(0);
  });

  it('XR217: excluir pelo token apaga a candidatura e o controle de envio do e-mail', async () => {
    const r = await publico('POST', '/candidaturas/exclusao', { token });
    expect(r.statusCode).toBe(200);
    expect(await q(sql`SELECT id FROM rh_candidates WHERE access_token = ${token}`)).toHaveLength(0);
    expect(
      await q(sql`SELECT id FROM rh_public_submissions WHERE email = ${`${P}ana@example.com`}`),
    ).toHaveLength(0);
    expect(
      await q(sql`SELECT id FROM audit_log WHERE action = 'lgpd_delete_candidate' AND user_id IS NULL`),
    ).not.toHaveLength(0);
  });

  it('política: data fixa da versão (XR226)', async () => {
    const r = (await publico('GET', '/privacidade')).json<{ atualizadaEm: string }>();
    expect(r.atualizadaEm).toBe(amb.deps.config.RH_POLITICA_ATUALIZADA_EM);
  });
});

// ---------------------------------------------------------------------------
describe('onboarding (RHC71–RHC77, XR221)', () => {
  it('modelo, atribuição (não a desligado) e marcar item', async () => {
    const m = await chamar('gestor', 'POST', '/onboarding/modelos', {
      nome: `${P}Admissão`,
      tipo: 'onboarding',
      itens: [{ titulo: 'Crachá' }, { titulo: '' }, { titulo: 'Treinamento', responsavel: 'rh' }],
    });
    expect(m.statusCode, m.body).toBe(201);
    expect(m.json<{ mensagem: string }>().mensagem).toBe('Template criado com 2 itens.');
    const modeloId = m.json<{ id: number }>().id;
    const opcoes = (await chamar('gestor', 'GET', '/onboarding/opcoes')).json<{
      funcionarios: { id: number }[];
    }>();
    expect(opcoes.funcionarios.some((f) => f.id === fDesligado)).toBe(false);
    expect(
      (await chamar('gestor', 'POST', '/onboarding/atribuicoes', { funcionarioId: fDesligado, modeloId }))
        .statusCode,
    ).toBe(422);
    const a = await chamar('gestor', 'POST', '/onboarding/atribuicoes', { funcionarioId: fFunc, modeloId });
    expect(a.json<{ mensagem: string }>().mensagem).toBe('Checklist atribuido com 2 itens.');
    const again = await chamar('gestor', 'POST', '/onboarding/atribuicoes', {
      funcionarioId: fFunc,
      modeloId,
    });
    expect(again.json<{ mensagem: string }>().mensagem).toBe('Checklist atribuido com 0 itens.');
    const p = (await chamar('gestor', 'GET', `/onboarding/funcionarios/${fFunc}`)).json<{
      itens: { progressoId: number; feito: boolean }[];
    }>();
    const t = await chamar('gestor', 'POST', `/onboarding/progresso/${p.itens[0]!.progressoId}/alternar`, {});
    expect(t.json<{ feito: boolean }>().feito).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe('aniversariantes (RHC78–RHC81)', () => {
  it('lista do mês, cartaz e configuração', async () => {
    const mes = Number(new Date().toLocaleString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(5, 7));
    const l = (await chamar('func', 'GET', `/aniversariantes?mes=${mes}&ano=2026`)).json<{
      itens: RH.Aniversariante[];
    }>();
    const ela = l.itens.find((i) => i.id === fFunc);
    expect(ela?.idade).toBe(35);
    expect((await chamar('func', 'GET', `/aniversariantes/cartaz?mes=${mes}`)).statusCode).toBe(403);
    const c = await chamar('gestor', 'GET', `/aniversariantes/cartaz?mes=${mes}&ano=2026`);
    expect(c.statusCode, c.body.slice(0, 300)).toBe(200);
    expect(c.body).toContain(`${P}Funcionaria`);
    expect(String(c.headers['content-security-policy'] ?? '')).toContain('nonce-');
    const cfg = (await chamar('gestor', 'GET', '/config/aniversariantes')).json<{
      config: RH.ConfiguracaoCartaz;
    }>();
    const salvo = await chamar('gestor', 'PUT', '/config/aniversariantes', {
      ...cfg.config,
      titulo: 'Festa <b>{{mes}}</b>',
      css: '.x{} @import url(y); </style>',
    });
    expect(salvo.statusCode, salvo.body).toBe(200);
    const s = await q(
      sql`SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('rh.birthdays.title', 'rh.birthdays.css')`,
    );
    expect(s.find((x) => x.setting_key === 'rh.birthdays.title')?.setting_value).toBe('Festa {{mes}}');
    expect(s.find((x) => x.setting_key === 'rh.birthdays.css')?.setting_value).toBe('.x{}  url(y); >');
    expect((await chamar('gestor', 'POST', '/config/aniversariantes/restaurar-visual', {})).statusCode).toBe(
      200,
    );
  });

  it('prévia: código curto preso a quem pediu, papel por GET, nada gravado (web: iframe sem CSRF)', async () => {
    const mes = Number(new Date().toLocaleString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(5, 7));
    const tela = (await chamar('gestor', 'GET', '/config/aniversariantes')).json<RH.TelaConfigCartaz>();
    expect(tela.exemplo.itemHtml).toContain('{{#cada}}');
    expect(tela.exemplo.css).toContain('.bd-card');
    const antes = await q(sql`SELECT COUNT(*) AS n FROM settings WHERE setting_key LIKE 'rh.birthdays.%'`);
    const p = await chamar('gestor', 'POST', '/config/aniversariantes/previa', {
      ...tela.config,
      titulo: `${P}Previa {{mes}}`,
      mes,
      ano: 2026,
    });
    expect(p.statusCode, p.body).toBe(200);
    const { previa } = RH.PreviaCartaz.parse(p.json());
    const papel = await chamar('gestor', 'GET', `/config/aniversariantes/previa/${previa}`);
    expect(papel.statusCode, papel.body.slice(0, 300)).toBe(200);
    expect(papel.body).toContain(`${P}Previa`);
    expect(String(papel.headers['content-security-policy'] ?? '')).toContain('nonce-');
    // Outra pessoa com a mesma permissão não abre a prévia de quem pediu.
    expect((await chamar('admin', 'GET', `/config/aniversariantes/previa/${previa}`)).statusCode).toBe(404);
    // Código inexistente (ou expirado) e código fora do formato.
    expect(
      (await chamar('gestor', 'GET', `/config/aniversariantes/previa/${'A'.repeat(32)}`)).statusCode,
    ).toBe(404);
    expect(
      (await chamar('gestor', 'GET', '/config/aniversariantes/previa/x%2F..')).statusCode,
    ).toBeGreaterThanOrEqual(400);
    // Sem a permissão de configurar, nem pede nem abre.
    expect((await chamar('func', 'GET', `/config/aniversariantes/previa/${previa}`)).statusCode).toBe(403);
    const depois = await q(sql`SELECT COUNT(*) AS n FROM settings WHERE setting_key LIKE 'rh.birthdays.%'`);
    expect(depois).toEqual(antes);
  });
});

// ---------------------------------------------------------------------------
describe('anonimização estendida (RHC83, DR205, XR227): o atacante não acha a pessoa', () => {
  it('candidatura pelo CPF/e-mail, resposta identificada, notas e leituras', async () => {
    const nome = `${P}Pessoa Anonimizavel`;
    const cpf = cpfFicticio(77);
    const email = `${P}anonimizavel@example.com`;
    const f = await inserirFuncionario('Pessoa Anonimizavel', 77, { status: 'desligado', email });
    const conta = await criarUsuario(db(), {
      username: `${P}anon`,
      hash: await gerarHashSenha(SENHA),
      nome,
      email,
      admin: false,
    });
    await db().execute(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${conta}, ${f})`);
    await db().execute(
      sql`INSERT INTO rh_candidates (job_id, full_name, email, cpf, access_token, status) VALUES (NULL, ${nome}, ${email}, ${cpf}, ${'a'.repeat(64)}, 'inscrito')`,
    );
    await db().execute(
      sql`INSERT INTO rh_public_submissions (ip_address, job_id, email) VALUES ('10.0.0.9', NULL, ${email})`,
    );
    const sid = (
      await chamar('gestor', 'POST', '/pesquisas', {
        titulo: `${P}Ident2`,
        situacao: 'ativa',
        perguntas: [{ question: 'Fale', type: 'text' }],
      })
    ).json().id as number;
    const [qq] = await q(sql`SELECT id FROM rh_survey_questions WHERE survey_id = ${sid}`);
    await db().execute(
      sql`INSERT INTO rh_survey_responses (survey_id, question_id, user_id, answer) VALUES (${sid}, ${qq!.id}, ${conta}, ${`Sou ${nome}`})`,
    );
    const r = await chamar('gestor', 'POST', `/funcionarios/${f}/anonimizar`, {});
    expect(r.statusCode, r.body).toBe(200);
    const achou = await q(sql`
      SELECT 'cand' AS t FROM rh_candidates WHERE full_name = ${nome} OR email = ${email} OR cpf = ${cpf}
      UNION ALL SELECT 'sub' FROM rh_public_submissions WHERE email = ${email}
      UNION ALL SELECT 'resp' FROM rh_survey_responses WHERE answer LIKE ${`%${nome}%`} OR user_id = ${conta}
      UNION ALL SELECT 'leit' FROM rh_announcement_reads WHERE user_id = ${conta}`);
    expect(achou).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe('tradutor da parte (c) (XR225, XR205, XR216)', () => {
  const traduzir = (url: string) => enderecosAntigosDoRh(consultaAntiga(url.split('?')[1] ?? ''), 'modulo');
  it('destinos sem levar protocolo, chave ou token', () => {
    expect(traduzir('index.php?m=rh&page=complaint_track&protocol=DEN-2026-ABCD&key=XYZ')).toEqual({
      caminho: '/canal/acompanhar',
      exato: false,
    });
    expect(traduzir('index.php?m=rh&page=public_recruitment&action=track&token=abc')).toEqual({
      caminho: '/publico/rh/vagas/acompanhar',
      exato: false,
    });
    expect(traduzir('index.php?m=rh&page=my&action=announcement&id=5')).toEqual({
      caminho: '/rh/comunicados/5/ler',
      exato: true,
    });
    expect(traduzir('index.php?m=rh&page=files&action=get&type=announcement&id=9')).toEqual({
      caminho: '/api/rh/arquivos/announcement/9',
      exato: true,
    });
    expect(traduzir('index.php?m=rh&page=complaints&action=show&id=3')).toEqual({
      caminho: '/rh/denuncias/3',
      exato: true,
    });
    expect(enderecosAntigosDoRh(consultaAntiga('m=admin&a=module&slug=rh&tab=birthdays'), 'admin')).toEqual({
      caminho: '/admin/rh/aniversariantes',
      exato: true,
    });
  });
});
