/**
 * MEDIÇÕES do RH (parte c) com volume realista (docs/porte-rh-parte-c.md
 * §17.8, etapa Integrar) — não rodam no `pnpm test`: só com MEDIR_RH_PARTE_C=1.
 *
 *   MEDIR_RH_PARTE_C=1 MEDIR_RH_PARTE_C_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     npx vitest run test/integracao/rh-parte-c-medicoes.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim), com dados fictícios
 * ("RHCMED ...", e-mails @example.com, CPF no padrão 000.000.0XX-XX):
 * 10 000 funcionários (9 000 ativos, 6 000 com conta), 3 000 comunicados e
 * 60 000 leituras, uma pesquisa com os 8 tipos de pergunta e 5 000
 * participantes (40 000 respostas), uma vaga com 5 etapas e 3 000
 * candidatos, 10 000 candidatos no banco de talentos, um modelo de onboarding
 * com 20 itens atribuído a 2 000 funcionários (40 000 linhas de progresso),
 * 2 000 denúncias com 5 100 mensagens (300 abertas e 300 respondidas na hora
 * encerrada, para a rotina). Mede no app novo (fastify.inject no mesmo
 * processo) as telas e gestos mais pesados da parte: listas, a exportação
 * CSV do banco de talentos, os resultados da pesquisa, o processo seletivo,
 * o painel de onboarding, os aniversariantes e o cartaz, a lista e a
 * apuração das denúncias, o despacho de um comunicado para todos, a resposta
 * a uma pesquisa anônima, e a rotina (rh-rotina com os passos canal e
 * aniversarios, pelo comando compilado).
 *
 * De cada medição: tempo (p50, p95, máximo), consultas ao banco por pedido,
 * pico de memória do processo durante UM pedido e o tamanho da resposta; da
 * rotina, o tempo e o pico (VmHWM) do processo do comando. O resultado sai
 * num JSON por medição (`MEDICAO {...}` e uma linha em
 * MEDIR_RH_PARTE_C_SAIDA), só com números.
 */
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo } from '../apoio/intranet';
import {
  apagarBanco,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';

const MEDIR = process.env.MEDIR_RH_PARTE_C === '1';
const COPIA = nomeDaCopia('med_rhc');
const PRE = 'RHCMED ';
const LOGIN = 'rh6cmed_admin';
const SENHA = 'Senha@Ficticia1';
const RHAPI = `${API}/rh`;
const N_FUNC = 10_000;
const N_CONTAS = 6_000;

let amb: AmbienteTeste;
let sessao: Sessao;
let pasta = '';
const ids = { pesquisa: 0, pesquisaAnonima: 0, vaga: 0, modelo: 0, denuncia: 0, comunicado: 0, dep: 0 };

function relatar(nome: string, dados: Record<string, unknown>): void {
  const linha = JSON.stringify({ medicao: nome, ...dados });
  console.log(`MEDICAO ${linha}`);
  if (process.env.MEDIR_RH_PARTE_C_SAIDA) appendFileSync(process.env.MEDIR_RH_PARTE_C_SAIDA, `${linha}\n`);
}

/** Uma sequência 0..n-1 em SQL (até 10^6), para INSERT ... SELECT em lote. */
function sequencia(n: number): string {
  const d =
    '(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  return `(SELECT s FROM (SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 + e.n * 10000 + f.n * 100000 AS s
            FROM ${d} a, ${d} b, ${d} c, ${d} d, ${d} e, ${d} f) q WHERE s < ${n})`;
}

function percentil(valores: number[], p: number): number {
  const ord = [...valores].sort((a, b) => a - b);
  return Math.round(ord[Math.min(ord.length - 1, Math.floor((p / 100) * ord.length))]! * 10) / 10;
}
const mb = (bytes: number) => Math.round((bytes / 1048576) * 10) / 10;

let consultas = 0;
async function instalarContador(banco: Banco): Promise<void> {
  const c = await banco.pool.getConnection();
  const proto = Object.getPrototypeOf((c as unknown as { connection: object }).connection) as Record<
    string,
    unknown
  >;
  c.release();
  for (const nome of ['query', 'execute']) {
    let p = proto;
    while (p && !Object.prototype.hasOwnProperty.call(p, nome)) p = Object.getPrototypeOf(p) as typeof p;
    if (!p) throw new Error(`mysql2 sem ${nome}`);
    const original = p[nome] as (...a: unknown[]) => unknown;
    if ((original as { contado?: boolean }).contado) continue;
    const contado = function (this: unknown, ...a: unknown[]) {
      consultas++;
      return original.apply(this, a);
    };
    (contado as { contado?: boolean }).contado = true;
    p[nome] = contado;
  }
}

setFlagsFromString('--expose-gc');
const coletar = runInNewContext('gc') as () => void;

async function comPico<T>(fn: () => Promise<T>): Promise<{ r: T; picoRssMb: number; picoHeapMb: number }> {
  coletar();
  const antes = process.memoryUsage();
  let rss = antes.rss;
  let heap = antes.heapUsed;
  const t = setInterval(() => {
    const m = process.memoryUsage();
    if (m.rss > rss) rss = m.rss;
    if (m.heapUsed > heap) heap = m.heapUsed;
  }, 2);
  try {
    const r = await fn();
    const m = process.memoryUsage();
    rss = Math.max(rss, m.rss);
    heap = Math.max(heap, m.heapUsed);
    return { r, picoRssMb: mb(rss - antes.rss), picoHeapMb: mb(heap - antes.heapUsed) };
  } finally {
    clearInterval(t);
  }
}

type Metodo = 'GET' | 'POST';
function node(metodo: Metodo, caminho: string, corpo?: unknown, s: Sessao = sessao) {
  return amb.app.inject({
    method: metodo,
    url: `${RHAPI}${caminho}`,
    ...comSessao(s),
    ...(corpo !== undefined ? { payload: corpo as object } : {}),
  });
}

async function medir(caminho: string, n = 20, s: Sessao = sessao) {
  for (let i = 0; i < 2; i++)
    expect((await node('GET', caminho, undefined, s)).statusCode, caminho).toBe(200);
  const tempos: number[] = [];
  let bytes = 0;
  const c0 = consultas;
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const res = await node('GET', caminho, undefined, s);
    tempos.push(performance.now() - a);
    expect(res.statusCode, caminho).toBe(200);
    bytes = res.rawPayload.length;
  }
  const feitas = consultas - c0;
  const { r: unico, picoRssMb, picoHeapMb } = await comPico(() => node('GET', caminho, undefined, s));
  expect(unico.statusCode).toBe(200);
  return {
    pedidos: n,
    p50Ms: percentil(tempos, 50),
    p95Ms: percentil(tempos, 95),
    maxMs: percentil(tempos, 100),
    consultasPorPedido: Math.round((feitas / n) * 10) / 10,
    picoRssMb,
    picoHeapMb,
    kbResposta: Math.round(bytes / 102.4) / 10,
  };
}

/** Um pedido só (os que gravam): tempo, consultas e pico. */
async function medirUmaVez(metodo: Metodo, caminho: string, corpo?: unknown) {
  const c0 = consultas;
  const a = performance.now();
  const { r, picoRssMb, picoHeapMb } = await comPico(() => node(metodo, caminho, corpo));
  return {
    status: r.statusCode,
    ms: Math.round(performance.now() - a),
    consultas: consultas - c0,
    picoRssMb,
    picoHeapMb,
    corpo: r,
  };
}

const db = () => amb.deps.banco.db;
async function numero(consulta: string): Promise<number> {
  const r = (await db().execute(sql.raw(consulta))) as unknown as [Record<string, unknown>[]];
  return Number(Object.values(r[0][0]!)[0]);
}
const exec = (consulta: string) => db().execute(sql.raw(consulta));

beforeAll(async () => {
  if (!MEDIR) return;
  copiarBanco(COPIA);
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-rhc-'));
  const uploads = join(pasta, 'uploads');
  const storage = join(pasta, 'storage');
  for (const raiz of [uploads, join(storage, 'uploads')]) mkdirSync(join(raiz, 'rh'), { recursive: true });
  mkdirSync(join(storage, 'logs'), { recursive: true });
  amb = await montarAmbiente({ extra: { DB_NAME: COPIA, UPLOADS_DIR: uploads, STORAGE_DIR: storage } });
  await definirModuloAtivo(db(), 'rh', true);
  const admin = await criarUsuario(db(), {
    username: LOGIN,
    email: `${LOGIN}@example.com`,
    hash: await gerarHashSenha(SENHA),
    admin: true,
  });

  // Funcionários: 40 departamentos, 10 000 pessoas (5% afastadas, 5% desligadas),
  // nascimentos espalhados pelo ano; 6 000 contas ativas ligadas pelo perfil.
  await exec(
    `INSERT INTO rh_departments (name, description, active) SELECT CONCAT('${PRE}dep ', s), '', 1 FROM ${sequencia(40)} q`,
  );
  ids.dep = await numero(`SELECT MIN(id) FROM rh_departments WHERE name LIKE '${PRE}%'`);
  await exec(`INSERT IGNORE INTO rh_employees (full_name, cpf, birth_date, gender, email, department_id,
                admission_date, status, contract_type)
              SELECT CONCAT('${PRE}func ', s), CONCAT('0000000', LPAD(s, 4, '0')),
                     DATE_ADD('1970-01-01', INTERVAL (s * 7) % 12000 DAY), IF(s % 2, 'F', 'M'),
                     CONCAT('rhcmed', s, '@example.com'), ${ids.dep} + (s % 40),
                     DATE_ADD('2005-01-01', INTERVAL (s % 7000) DAY),
                     ELT(1 + (s % 20 = 0) + (s % 20 = 1) * 2, 'ativo', 'afastado', 'desligado'), 'CLT'
                FROM ${sequencia(N_FUNC)} q`);
  const hash = await gerarHashSenha('Fict@2026senha');
  await exec(`INSERT INTO users (name, username, email, password_hash, active, force_password_change)
              SELECT e.full_name, CONCAT('rhcmed_', e.id), e.email, '${hash}', 1, 0 FROM rh_employees e
               WHERE e.full_name LIKE '${PRE}%' AND e.status = 'ativo' ORDER BY e.id LIMIT ${N_CONTAS}`);
  await exec(`INSERT INTO rh_user_profile (user_id, employee_id, department_id)
              SELECT u.id, e.id, e.department_id FROM rh_employees e JOIN users u ON u.email = e.email
               WHERE e.full_name LIKE '${PRE}%'`);
  await exec(`INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (${admin}, NULL, ${ids.dep})
              ON DUPLICATE KEY UPDATE department_id = ${ids.dep}`);

  // Comunicados: 3 000 publicados (um terço por setor), 60 000 leituras.
  await exec(`INSERT INTO rh_announcements (title, summary, body, type, department_id, published_at, pinned,
                show_in_portal, send_email, notified_at, created_by)
              SELECT CONCAT('${PRE}comunicado ', s), 'Resumo fictício', CONCAT('Texto fictício do comunicado ', s),
                     ELT(1 + s % 3, 'informativo', 'urgente', 'celebracao'),
                     IF(s % 3 = 0, ${ids.dep} + (s % 40), NULL), NOW() - INTERVAL (s % 900) HOUR, s % 50 = 0,
                     1, 0, NOW(), ${admin}
                FROM ${sequencia(3000)} q`);
  await exec(`INSERT IGNORE INTO rh_announcement_reads (announcement_id, user_id, read_at)
              SELECT a.id, u.id, NOW() FROM
                (SELECT id, ROW_NUMBER() OVER (ORDER BY id) AS n FROM rh_announcements WHERE title LIKE '${PRE}%') a
                JOIN (SELECT id, ROW_NUMBER() OVER (ORDER BY id) AS n FROM users WHERE email LIKE 'rhcmed%') u
                  ON u.n <= 20 OR (u.n % 300) = (a.n % 300)
               LIMIT 60000`);
  // O comunicado do despacho: para todos, no portal e por e-mail, ainda não publicado.
  await exec(`INSERT INTO rh_announcements (title, summary, body, type, show_in_portal, send_email, created_by)
              VALUES ('${PRE}despacho', 'Resumo fictício', 'Texto fictício para todos.', 'informativo', 1, 1, ${admin})`);
  ids.comunicado = await numero(`SELECT id FROM rh_announcements WHERE title = '${PRE}despacho'`);

  // Pesquisas pelas rotas (os 8 tipos), respostas por SQL.
  const perguntas = [
    { question: 'Nota geral', type: 'rating' },
    { question: 'Recomendaria?', type: 'scale' },
    { question: 'Comentário', type: 'text' },
    { question: 'Turno', type: 'choice', options: 'Manhã\nTarde\nNoite' },
    { question: 'Benefícios', type: 'multiple', options: 'Creche\nPlano\nVale' },
    { question: 'Gosta do setor?', type: 'yes_no' },
    { question: 'Anos de casa', type: 'number' },
    { question: 'Data de início', type: 'date' },
  ];
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, LOGIN, SENHA)).sessao!;
  await instalarContador(amb.deps.banco);
  const p = await node('POST', '/pesquisas', { titulo: `${PRE}pesquisa`, perguntas });
  expect(p.statusCode, p.body).toBe(201);
  ids.pesquisa = p.json<{ id: number }>().id;
  const pa = await node('POST', '/pesquisas', {
    titulo: `${PRE}pesquisa anônima`,
    anonima: true,
    situacao: 'ativa',
    portal: true,
    perguntas,
  });
  expect(pa.statusCode, pa.body).toBe(201);
  ids.pesquisaAnonima = pa.json<{ id: number }>().id;
  for (const alvo of [ids.pesquisa, ids.pesquisaAnonima]) {
    await exec(`INSERT INTO rh_survey_participations (survey_id, user_id, completed_at)
                SELECT ${alvo}, id, CURDATE() FROM users WHERE email LIKE 'rhcmed%' ORDER BY id LIMIT 5000`);
    await exec(`INSERT INTO rh_survey_responses (survey_id, question_id, user_id, rating, answer, created_at)
                SELECT ${alvo}, q.id, IF(${alvo} = ${ids.pesquisa}, u.id, NULL),
                       CASE q.type WHEN 'rating' THEN 1 + u.id % 5 WHEN 'scale' THEN u.id % 11
                                   WHEN 'number' THEN u.id % 30 ELSE NULL END,
                       CASE q.type WHEN 'text' THEN CONCAT('Comentário fictício ', u.id % 400)
                                   WHEN 'choice' THEN ELT(1 + u.id % 3, 'Manhã', 'Tarde', 'Noite')
                                   WHEN 'multiple' THEN ELT(1 + u.id % 3, '["Creche"]', '["Creche","Plano"]', '["Vale"]')
                                   WHEN 'yes_no' THEN IF(u.id % 4, 'sim', 'nao')
                                   WHEN 'date' THEN DATE_FORMAT(DATE_ADD('2010-01-01', INTERVAL u.id % 5000 DAY), '%Y-%m-%d')
                                   ELSE NULL END,
                       CURDATE()
                  FROM (SELECT user_id AS id FROM rh_survey_participations WHERE survey_id = ${alvo}) u
                  JOIN rh_survey_questions q ON q.survey_id = ${alvo}`);
  }

  // Recrutamento: uma vaga com as 5 etapas padrão e 3 000 candidatos; 10 000 no banco de talentos.
  const v = await node('POST', '/recrutamento/vagas', {
    titulo: `${PRE}vaga`,
    descricao: 'Descrição fictícia',
    requisitos: '',
    situacao: 'aberta',
  });
  expect(v.statusCode, v.body).toBe(201);
  ids.vaga = v.json<{ id: number }>().id;
  const etapa0 = await numero(`SELECT MIN(id) FROM rh_recruitment_steps WHERE job_id = ${ids.vaga}`);
  const etapas = await numero(`SELECT COUNT(*) FROM rh_recruitment_steps WHERE job_id = ${ids.vaga}`);
  await exec(`INSERT INTO rh_candidates (job_id, full_name, email, phone, area, experience, current_step_id, status,
                in_talent_pool, lgpd_consent_at, created_at)
              SELECT ${ids.vaga}, CONCAT('${PRE}candidata ', s), CONCAT('cand', s, '@example.com'), '(00) 0000-0000',
                     'Enfermagem', 'Experiência fictícia', ${etapa0} + (s % ${etapas}),
                     ELT(1 + s % 3, 'inscrito', 'em_andamento', 'reprovado'), 0, NOW(), NOW() - INTERVAL s MINUTE
                FROM ${sequencia(3000)} q`);
  await exec(`INSERT INTO rh_candidate_progress (candidate_id, step_id, status)
              SELECT id, current_step_id, 'pendente' FROM rh_candidates WHERE job_id = ${ids.vaga}`);
  await exec(`INSERT INTO rh_candidates (job_id, full_name, email, phone, area, experience, status, in_talent_pool,
                lgpd_consent_at, created_at)
              SELECT ${ids.vaga}, CONCAT('${PRE}talento ', s), CONCAT('talento', s, '@example.com'), '(00) 0000-0000',
                     ELT(1 + s % 5, 'Enfermagem', 'Administrativo', 'Manutenção', 'Farmácia', 'TI'),
                     'Experiência fictícia', 'banco_talentos', 1, NOW(), NOW() - INTERVAL s MINUTE
                FROM ${sequencia(10_000)} q`);

  // Onboarding: um modelo com 20 itens atribuído a 2 000 funcionários ativos.
  await exec(
    `INSERT INTO rh_onboarding_templates (name, type, active) VALUES ('${PRE}modelo', 'onboarding', 1)`,
  );
  ids.modelo = await numero(`SELECT id FROM rh_onboarding_templates WHERE name = '${PRE}modelo'`);
  await exec(`INSERT INTO rh_onboarding_template_items (template_id, title, description, sort_order)
              SELECT ${ids.modelo}, CONCAT('Item fictício ', s), '', s + 1 FROM ${sequencia(20)} q`);
  await exec(`INSERT INTO rh_onboarding_progress (employee_id, template_id, item_id, completed)
              SELECT e.id, ${ids.modelo}, i.id, (e.id + i.id) % 3 = 0
                FROM (SELECT id FROM rh_employees WHERE full_name LIKE '${PRE}%' AND status = 'ativo' ORDER BY id LIMIT 2000) e
                JOIN rh_onboarding_template_items i ON i.template_id = ${ids.modelo}`);

  // Canal: 2 000 denúncias; 300 abertas e 300 respondidas pelo denunciante na hora encerrada.
  await exec(`INSERT INTO rh_complaints (protocol, key_hash, category, subject, body, status, created_at, updated_at)
              SELECT CONCAT('DEN-2026-M', LPAD(s, 5, '0')), SHA2(CONCAT('chave', s), 256), 'outro',
                     'Assunto fictício', 'Relato fictício para a medição.',
                     ELT(1 + s % 4, 'nova', 'em_apuracao', 'concluida', 'arquivada'),
                     IF(s < 300, DATE_FORMAT(NOW() - INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00'),
                        DATE_FORMAT(NOW() - INTERVAL (2 + s) HOUR, '%Y-%m-%d %H:00:00')),
                     DATE_FORMAT(NOW() - INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00')
                FROM ${sequencia(2000)} q`);
  // As abertas na hora encerrada ainda sem conversa; nas outras, comissão,
  // denunciante e comissão (a resposta do denunciante na hora encerrada em 300).
  await exec(`INSERT INTO rh_complaint_messages (complaint_id, author, body, created_at)
              SELECT c.id, IF(k.s = 1, 'denunciante', 'comissao'), 'Mensagem fictícia.',
                     IF(k.s = 1 AND c.protocol <= 'DEN-2026-M00599',
                        DATE_FORMAT(NOW() - INTERVAL 1 HOUR, '%Y-%m-%d %H:00:00'),
                        c.created_at + INTERVAL k.s MINUTE)
                FROM rh_complaints c JOIN (SELECT 0 s UNION ALL SELECT 1 UNION ALL SELECT 2) k
               WHERE c.protocol BETWEEN 'DEN-2026-M00300' AND 'DEN-2026-M99999'`);
  ids.denuncia = await numero(`SELECT id FROM rh_complaints WHERE protocol = 'DEN-2026-M01000'`);
}, 1_200_000);

afterAll(async () => {
  if (!MEDIR) return;
  await amb?.encerrar();
  apagarBanco(COPIA);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe.runIf(MEDIR)('medições do RH (parte c)', () => {
  it('volume', async () => {
    relatar('volume', {
      funcionarios: await numero(`SELECT COUNT(*) FROM rh_employees WHERE full_name LIKE '${PRE}%'`),
      contas: await numero(`SELECT COUNT(*) FROM users WHERE email LIKE 'rhcmed%'`),
      comunicados: await numero(`SELECT COUNT(*) FROM rh_announcements WHERE title LIKE '${PRE}%'`),
      leituras: await numero(`SELECT COUNT(*) FROM rh_announcement_reads`),
      respostasDaPesquisa: await numero(
        `SELECT COUNT(*) FROM rh_survey_responses WHERE survey_id = ${ids.pesquisa}`,
      ),
      candidatosNaVaga: await numero(
        `SELECT COUNT(*) FROM rh_candidates WHERE job_id = ${ids.vaga} AND in_talent_pool = 0`,
      ),
      bancoDeTalentos: await numero(`SELECT COUNT(*) FROM rh_candidates WHERE in_talent_pool = 1`),
      progressoOnboarding: await numero(`SELECT COUNT(*) FROM rh_onboarding_progress`),
      denuncias: await numero(`SELECT COUNT(*) FROM rh_complaints`),
      mensagens: await numero(`SELECT COUNT(*) FROM rh_complaint_messages`),
    });
  });

  it('listas e leituras', async () => {
    const telas: [string, string, number?][] = [
      ['comunicados.lista', '/comunicados'],
      ['pesquisas.lista', '/pesquisas'],
      ['pesquisas.resultados', `/pesquisas/${ids.pesquisa}/resultados`],
      ['pesquisas.resultadosAnonima', `/pesquisas/${ids.pesquisaAnonima}/resultados`],
      ['recrutamento.vagas', '/recrutamento/vagas'],
      ['recrutamento.processo', `/recrutamento/vagas/${ids.vaga}`],
      ['banco.primeiraPagina', '/banco-de-talentos'],
      ['banco.ultimaPagina', '/banco-de-talentos?pagina=500'],
      ['banco.busca', `/banco-de-talentos?busca=${encodeURIComponent('talento 99')}&area=TI`],
      ['banco.csv', '/banco-de-talentos/exportar.csv', 5],
      ['onboarding.painel', '/onboarding'],
      [
        'onboarding.funcionario',
        `/onboarding/funcionarios/${await numero(`SELECT MIN(employee_id) FROM rh_onboarding_progress`)}`,
      ],
      ['aniversariantes.mes', '/aniversariantes?mes=12'],
      ['aniversariantes.cartaz', '/aniversariantes/cartaz?mes=12', 5],
      ['denuncias.lista', '/denuncias'],
      ['denuncias.apuracao', `/denuncias/${ids.denuncia}`],
    ];
    for (const [nome, caminho, n] of telas) relatar(`node.${nome}`, await medir(caminho, n ?? 20));
  });

  it('portal de um funcionário (comunicados com leituras e pesquisas)', async () => {
    const conta = await numero(`SELECT MIN(id) FROM users WHERE email LIKE 'rhcmed%'`);
    await conceder(db(), 'user', conta, 'rh', ['my.view', 'announcements.view', 'surveys.view']);
    const login = String(
      (
        (await db().execute(sql`SELECT username FROM users WHERE id = ${conta}`)) as unknown as [
          { username: string }[],
        ]
      )[0][0]!.username,
    );
    await limparTentativas(amb.deps);
    const func = (await entrar(amb.app, login, 'Fict@2026senha')).sessao!;
    relatar('node.portal.comunicados', await medir('/comunicados', 20, func));
    relatar('node.portal.pesquisas', await medir('/pesquisas', 20, func));
  });

  it('despacho de um comunicado para todos (notificações e fila de e-mail no pedido)', async () => {
    const m = await medirUmaVez('POST', `/comunicados/${ids.comunicado}/publicar`, {});
    expect(m.status, m.corpo.body).toBe(200);
    const despacho = m.corpo.json<{ despacho: { notificados: number; emailsEnfileirados: number } }>()
      .despacho;
    relatar('node.comunicados.despacho', {
      ms: m.ms,
      consultas: m.consultas,
      picoRssMb: m.picoRssMb,
      picoHeapMb: m.picoHeapMb,
      notificados: despacho.notificados,
      emailsEnfileirados: despacho.emailsEnfileirados,
    });
    expect(m.ms).toBeLessThan(10_000);
  });

  it('resposta a uma pesquisa anônima com 5 000 participantes', async () => {
    const perguntas = (await node('GET', `/pesquisas/${ids.pesquisaAnonima}/edicao`)).json<{
      perguntas: { id: number; tipo: string }[];
    }>().perguntas;
    const respostas = Object.fromEntries(
      perguntas.map((q) => [
        String(q.id),
        q.tipo === 'text'
          ? 'Comentário fictício'
          : q.tipo === 'date'
            ? '2020-01-01'
            : q.tipo === 'choice'
              ? 'Manhã'
              : q.tipo === 'multiple'
                ? ['Creche']
                : q.tipo === 'yes_no'
                  ? 'sim'
                  : '3',
      ]),
    );
    const m = await medirUmaVez('POST', `/pesquisas/${ids.pesquisaAnonima}/respostas`, { respostas });
    relatar('node.pesquisas.respostaAnonima', {
      status: m.status,
      ms: m.ms,
      consultas: m.consultas,
      picoRssMb: m.picoRssMb,
      picoHeapMb: m.picoHeapMb,
    });
    expect(m.status, m.corpo.body).toBeLessThan(300);
  });

  it('rotina: rh-rotina (canal e aniversários) pelo comando compilado', async () => {
    await definirSettings(db(), { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const compilado = existsSync(resolve(import.meta.dirname, '../../dist/tarefas.js'));
    const env = { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') };
    const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA, env, { compilado });
    expect(r.codigo, r.saida).toBe(0);
    const canal = /canal: (\d+) denúncia\(s\), (\d+) resposta\(s\), (\d+) notificação/.exec(r.saida);
    const aniv = /aniversarios: (\d+) aniversariante\(s\), (\d+) aviso/.exec(r.saida);
    relatar('node.rotina', {
      compilado,
      ms: Math.round(r.ms),
      picoMb: compilado ? Math.round((r.picoKiB / 1024) * 10) / 10 : null,
      denunciasDaHora: Number(canal?.[1] ?? -1),
      respostasDaHora: Number(canal?.[2] ?? -1),
      notificacoesDoCanal: Number(canal?.[3] ?? -1),
      aniversariantes: Number(aniv?.[1] ?? -1),
      avisosDeAniversario: Number(aniv?.[2] ?? -1),
    });
    expect(Number(canal?.[1])).toBe(300);
    expect(Number(canal?.[2])).toBe(300);
  });
});
