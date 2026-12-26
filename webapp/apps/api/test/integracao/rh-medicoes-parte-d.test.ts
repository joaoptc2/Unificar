/**
 * MEDIÇÕES do RH (parte d) com volume realista (docs/porte-rh-parte-d.md §17,
 * etapa Integrar) — não rodam no `pnpm test`: só com MEDIR_RH=1.
 *
 *   MEDIR_RH=1 MEDIR_RH_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     [RH_PHP_PORTA=<porta>] npx vitest run test/integracao/rh-medicoes-parte-d.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim), com dados fictícios
 * ("RHMEDD ...", CPF no padrão 000.000.0XX-XX, e-mails @example.com):
 * 10 000 funcionários em 40 setores e 120 cargos (90% ativos, 5% afastados,
 * 5% desligados; ~300 admitidos nos últimos 30 dias), 20 000 vencimentos,
 * ~72 000 registros de vacina dos ativos (o bloco de alertas do painel), 6 000
 * compromissos em ±30 dias (200 hoje), 50 000 solicitações ao RH, 200 brindes,
 * 30 000 resgates, 100 000 lançamentos de pontos e 20 000 elogios, e 3 000
 * notificações não lidas do RH para quem mede. Um funcionário "pesado",
 * vinculado a quem mede, tem 2 000 lançamentos de pontos, 500 elogios, 500
 * solicitações, 300 resgates, 100 férias e 60 registros de vacina.
 *
 * Mede, no app (fastify.inject no mesmo processo) e, onde a tela existe igual,
 * no PHP vivo (php -S com o memory_limit e o max_execution_time da
 * produção): o painel (frio, sem cache, e quente), a Minha Área do pesado, a
 * lista de solicitações (todas e filtradas), a gestão de brindes (todas e
 * pendentes) e a busca (nome, CPF exato, termo que casa com todos e termo que
 * não casa com nenhum); e o resgate: 30 seguidos do pesado e 50 ao mesmo
 * tempo de 50 pessoas diferentes num brinde com estoque 20 (o tempo e as
 * invariantes de estoque e saldo).
 *
 * Do app: tempo (p50, p95, máximo), consultas ao banco por pedido, pico de
 * memória do processo durante UM pedido e o tamanho da resposta. Do PHP: o
 * tempo do cliente e, por um auto_prepend_file só deste teste, o tempo e o
 * pico do próprio pedido. A saída é um JSON por medição (`MEDICAO {...}` e
 * uma linha em MEDIR_RH_SAIDA), só com números.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { esquecerPainel } from '../../src/modulos/rh/comum';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo } from '../apoio/intranet';
import { apagarBanco, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { CONFIG_PHP, ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const MEDIR = process.env.MEDIR_RH === '1';
const COPIA = nomeDaCopia('med_rhd');
const PRE = 'RHMEDD ';
const LOGIN = 'rh6dmed_admin';
const SENHA = 'Senha@Ficticia1';
const RHAPI = `${API}/rh`;
const N_FUNC = 10_000;
const N_RAJADA = 50;
const ESTOQUE_RAJADA = 20;
/** Pedidos do painel ao mesmo tempo com o cache vazio (MEDIR_RH_PAINEIS_JUNTOS muda; padrão 20). */
const N_PAINEIS_JUNTOS = Number(process.env.MEDIR_RH_PAINEIS_JUNTOS ?? 20);

type Resposta = Awaited<ReturnType<AmbienteTeste['app']['inject']>>;

let amb: AmbienteTeste;
let sessao: Sessao;
let php: ServidorPhp | null = null;
let cliente: ClientePhp;
let pasta = '';
let saidaPhp = '';
let pesado = 0;
let f0 = 0;
let brinde0 = 0;
const rajada: Sessao[] = [];

function relatar(nome: string, dados: Record<string, unknown>): void {
  const linha = JSON.stringify({ medicao: nome, ...dados });
  console.log(`MEDICAO ${linha}`);
  if (process.env.MEDIR_RH_SAIDA) appendFileSync(process.env.MEDIR_RH_SAIDA, `${linha}\n`);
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

async function comPico<T>(
  fn: () => Promise<T>,
): Promise<{ r: T; picoRssMb: number; picoHeapMb: number; heapMaximoMb: number }> {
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
    return {
      r,
      picoRssMb: mb(rss - antes.rss),
      picoHeapMb: mb(heap - antes.heapUsed),
      heapMaximoMb: mb(heap),
    };
  } finally {
    clearInterval(t);
  }
}

const get = (caminho: string, s: Sessao = sessao) =>
  amb.app.inject({ method: 'GET', url: `${RHAPI}${caminho}`, ...comSessao(s) });
const post = (caminho: string, corpo: unknown, s: Sessao = sessao) =>
  amb.app.inject({
    method: 'POST',
    url: `${RHAPI}${caminho}`,
    ...comSessao(s, { 'content-type': 'application/json' }),
    payload: JSON.stringify(corpo),
  });

/**
 * Mede um pedido do app: `antes` roda antes de cada pedido (fora do tempo
 * medido, mas dentro da contagem de consultas só o que o pedido fizer).
 */
async function medirNode(
  rotulo: string,
  pedido: () => Promise<Resposta>,
  n: number,
  antes: () => Promise<unknown> = async () => {},
) {
  for (let i = 0; i < 2; i++) {
    await antes();
    expect((await pedido()).statusCode, rotulo).toBe(200);
  }
  const tempos: number[] = [];
  let bytes = 0;
  let feitas = 0;
  for (let i = 0; i < n; i++) {
    await antes();
    const c0 = consultas;
    const a = performance.now();
    const res = await pedido();
    tempos.push(performance.now() - a);
    feitas += consultas - c0;
    expect(res.statusCode, rotulo).toBe(200);
    bytes = res.rawPayload.length;
  }
  await antes();
  const { r: unico, picoRssMb, picoHeapMb } = await comPico(pedido);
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

function linhasPhp(desde: number): { ms: number; picoMb: number; estourou: boolean }[] {
  if (!existsSync(saidaPhp)) return [];
  return readFileSync(saidaPhp, 'utf8')
    .slice(desde)
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as never);
}
const tamanhoPhp = () => (existsSync(saidaPhp) ? readFileSync(saidaPhp, 'utf8').length : 0);

async function medirPhp(caminho: string, n: number, antes: () => void = () => {}) {
  antes();
  await cliente.baixar(caminho);
  const desde = tamanhoPhp();
  const tempos: number[] = [];
  let status = 0;
  let bytes = 0;
  for (let i = 0; i < n; i++) {
    antes();
    const a = performance.now();
    const r = await cliente.baixar(caminho);
    tempos.push(performance.now() - a);
    status = r.status;
    bytes = r.bytes.length;
  }
  const doServidor = linhasPhp(desde);
  return {
    pedidos: n,
    status,
    p50Ms: percentil(tempos, 50),
    p95Ms: percentil(tempos, 95),
    maxMs: percentil(tempos, 100),
    picoMemoriaMb: doServidor.length ? Math.max(...doServidor.map((l) => l.picoMb)) : null,
    estourouMemoria: doServidor.some((l) => l.estourou),
    kbResposta: Math.round(bytes / 102.4) / 10,
  };
}

const db = () => amb.deps.banco.db;
async function numero(consulta: string): Promise<number> {
  const r = (await db().execute(sql.raw(consulta))) as unknown as [Record<string, unknown>[]];
  return Number(Object.values(r[0][0]!)[0]);
}
const exec = (consulta: string) => db().execute(sql.raw(consulta));
const vacina = (chave: string) => numero(`SELECT id FROM rh_vaccines WHERE \`key\` = '${chave}'`);
/** O CPF fictício (só dígitos) do funcionário s: 0000000 + s com 4 dígitos (000.000.0XX-XX). */
const cpfDe = (s: number) => `0000000${String(s).padStart(4, '0')}`;
/** O cache do painel do PHP (FileCache em STORAGE_PATH/cache/rh), apagado para medir frio. */
const esvaziarCachePhp = () => {
  const dir = join(pasta, 'storage', 'cache', 'rh');
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) rmSync(join(dir, f), { force: true });
};

beforeAll(async () => {
  if (!MEDIR) return;
  copiarBanco(COPIA);
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-rh-d-'));
  const uploads = join(pasta, 'uploads');
  const storage = join(pasta, 'storage');
  for (const d of ['rh/documents', 'rh/certificates', 'rh/resumes', 'rh/rewards'])
    for (const raiz of [uploads, join(storage, 'uploads')]) mkdirSync(join(raiz, d), { recursive: true });
  mkdirSync(join(storage, 'uploads', 'vaccines'), { recursive: true });
  mkdirSync(join(storage, 'logs'), { recursive: true });
  mkdirSync(join(storage, 'cache', 'rh'), { recursive: true });
  amb = await montarAmbiente({ extra: { DB_NAME: COPIA, UPLOADS_DIR: uploads, STORAGE_DIR: storage } });
  await definirModuloAtivo(db(), 'rh', true);
  const hash = await gerarHashSenha(SENHA);
  const eu = await criarUsuario(db(), { username: LOGIN, email: `${LOGIN}@example.com`, hash, admin: true });

  // 40 setores, 120 cargos e 10 000 funcionários (90% ativos; ~300 admitidos nos últimos 30 dias).
  await exec(
    `INSERT INTO rh_departments (name, description, active) SELECT CONCAT('${PRE}dep ', LPAD(s, 2, '0')), '', 1 FROM ${sequencia(40)} q`,
  );
  const dep0 = await numero(`SELECT MIN(id) FROM rh_departments WHERE name LIKE '${PRE}%'`);
  await exec(
    `INSERT INTO rh_job_positions (title, department_id, active) SELECT CONCAT('${PRE}cargo ', s), ${dep0} + (s % 40), 1 FROM ${sequencia(120)} q`,
  );
  const cargo0 = await numero(`SELECT MIN(id) FROM rh_job_positions WHERE title LIKE '${PRE}%'`);
  await exec(`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, department_id, job_position_id,
                admission_date, status, contract_type, leave_date)
              SELECT CONCAT('${PRE}func ', s), CONCAT('0000000', LPAD(s, 4, '0')),
                     DATE_ADD('1970-01-01', INTERVAL (s % 12000) DAY), IF(s % 2, 'F', 'M'),
                     CONCAT('rhmedd', s, '@example.com'), ${dep0} + (s % 40), ${cargo0} + (s % 120),
                     IF(s % 33 = 7, CURDATE() - INTERVAL (s % 30) DAY, DATE_ADD('2005-01-01', INTERVAL (s % 7000) DAY)),
                     ELT(1 + (s % 20 = 0) + (s % 20 = 1) * 2, 'ativo', 'afastado', 'desligado'),
                     ELT(1 + (s % 5), 'CLT', 'PJ', 'Temporario', 'Estagio', 'Terceirizado'),
                     IF(s % 20 = 0, CURDATE() - INTERVAL 10 DAY, NULL)
                FROM ${sequencia(N_FUNC)} q`);
  f0 = await numero(`SELECT MIN(id) FROM rh_employees WHERE full_name LIKE '${PRE}%'`);
  expect(await numero(`SELECT MAX(id) - MIN(id) + 1 FROM rh_employees WHERE full_name LIKE '${PRE}%'`)).toBe(
    N_FUNC,
  );
  pesado = f0 + 2; // ativo (s = 2)
  const doFunc = `(SELECT id, CAST(id AS SIGNED) - ${f0} AS s, status FROM rh_employees WHERE full_name LIKE '${PRE}%')`;
  const ativos = `${doFunc} f WHERE f.status = 'ativo'`;

  // 20 000 vencimentos, de 120 dias atrás a 610 à frente.
  await exec(`INSERT INTO rh_expirations (employee_id, type, title, issue_date, expiry_date, alert_days)
              SELECT f.id,
                     ELT(1 + ((f.s + k.k) % 6), 'exame_periodico', 'aso_admissional', 'aso_periodico', 'certificacao',
                         'treinamento', 'outro'),
                     CONCAT('${PRE}vencimento ', f.s, '-', k.k), CURDATE() - INTERVAL 400 DAY,
                     CURDATE() + INTERVAL (((f.s * 7 + k.k * 13) % 730) - 120) DAY, 30
                FROM ${doFunc} f, (SELECT 0 k UNION ALL SELECT 1) k`);

  // Vacinas dos ativos (o bloco de alertas do painel lê todas).
  const [hb, dt, flu, cov] = await Promise.all(['hepatite_b', 'dt_dtpa', 'influenza', 'covid19'].map(vacina));
  const comDoses = (doses: number) =>
    `${doFunc} f, ${sequencia(doses + 1)} d WHERE f.status = 'ativo' AND d.s >= 1`;
  await exec(`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified)
              SELECT f.id, ${hb}, 'dose', d.s, DATE_ADD('2015-01-10', INTERVAL (d.s - 1) * 200 DAY), 1
                FROM ${comDoses(3)} AND (f.s % 10 < 7 OR d.s = 1)`);
  await exec(`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified)
              SELECT f.id, ${dt}, 'dose', d.s, DATE_ADD('2018-03-01', INTERVAL (d.s - 1) * 90 DAY), 1
                FROM ${comDoses(3)}`);
  for (const [v, desloca] of [
    [flu, 0],
    [cov, 137],
  ] as const) {
    await exec(`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, valid_until, verified)
                SELECT f.id, ${v}, 'dose', 1, CURDATE() - INTERVAL ((f.s + ${desloca}) % 430) DAY,
                       CURDATE() - INTERVAL ((f.s + ${desloca}) % 430) DAY + INTERVAL 12 MONTH, 1
                  FROM ${ativos}`);
  }
  await exec(`INSERT INTO rh_vaccine_requests (employee_id, vaccine_id, kind, due_date, message, status)
              SELECT f.id, ${cov}, 'renovacao', CURDATE() + INTERVAL 30 DAY, 'Pedido fictício', 'enviada'
                FROM ${ativos} AND f.s % 30 = 0`);

  // 6 000 compromissos em ±30 dias (200 hoje).
  await exec(`INSERT INTO rh_schedules (employee_id, title, event_date, event_time, event_type, color)
              SELECT ${f0} + (s % ${N_FUNC}), CONCAT('${PRE}compromisso ', s),
                     IF(s % 30 = 0, CURDATE(), CURDATE() + INTERVAL ((s % 61) - 30) DAY),
                     IF(s % 3 = 0, NULL, ADDTIME('07:00:00', SEC_TO_TIME((s % 40) * 900))), 'compromisso', '#0d6efd'
                FROM ${sequencia(6000)} q`);

  // 50 000 solicitações (30% pendentes, 20% em análise, 30% aprovadas, 20% rejeitadas) em ~2 anos.
  await exec(`INSERT INTO rh_requests (employee_id, type, subject, body, status, created_at)
              SELECT ${f0} + (s % ${N_FUNC}),
                     ELT(1 + (s % 5), 'declaracao', 'alteracao_cadastral', 'treinamento', 'ferias', 'outro'),
                     CONCAT('${PRE}solicitação ', s), 'Texto fictício da solicitação.',
                     ELT(1 + (s % 10 >= 3) + (s % 10 >= 5) + (s % 10 >= 8), 'pendente', 'em_analise', 'aprovada', 'rejeitada'),
                     NOW() - INTERVAL (s % 700) DAY - INTERVAL (s % 86400) SECOND
                FROM ${sequencia(50_000)} q`);

  // 200 brindes (um terço sem estoque definido, 5% inativos) e 30 000 resgates.
  await exec(`INSERT INTO rh_rewards (name, description, points_cost, stock, active)
              SELECT CONCAT('${PRE}brinde ', s), 'Descrição fictícia.', 1 + (s % 50), IF(s % 3 = 0, NULL, 1000),
                     IF(s % 20 = 19, 0, 1)
                FROM ${sequencia(200)} q`);
  brinde0 = await numero(`SELECT MIN(id) FROM rh_rewards WHERE name LIKE '${PRE}%'`);

  // 100 000 lançamentos de pontos (10 por funcionário) e 20 000 elogios.
  await exec(`INSERT INTO rh_employee_scores (employee_id, points, reason, category, created_at)
              SELECT ${f0} + (s % ${N_FUNC}), 5 + (s % 16), 'Motivo fictício.', 'desempenho',
                     NOW() - INTERVAL (s % 900) DAY
                FROM ${sequencia(100_000)} q`);
  await exec(`INSERT INTO rh_employee_compliments (employee_id, message, compliment_from, created_at)
              SELECT ${f0} + (s % ${N_FUNC}), 'Elogio fictício.', 'Equipe fictícia', NOW() - INTERVAL (s % 900) DAY
                FROM ${sequencia(20_000)} q`);
  await exec(`INSERT INTO rh_reward_redemptions (reward_id, employee_id, points_spent, status, created_at)
              SELECT ${brinde0} + (s % 190), ${f0} + (s % ${N_FUNC}), 1 + (s % 5),
                     ELT(1 + (s % 10 >= 2) + (s % 10 >= 4) + (s % 10 >= 7) + (s % 10 >= 9),
                         'pendente', 'aprovada', 'entregue', 'rejeitada', 'cancelada'),
                     NOW() - INTERVAL (s % 700) DAY
                FROM ${sequencia(30_000)} q`);

  // O pesado, vinculado a quem mede.
  await exec(`INSERT INTO rh_user_profile (user_id, employee_id, department_id)
              VALUES (${eu}, ${pesado}, ${dep0 + 2})`);
  await exec(`INSERT INTO rh_employee_scores (employee_id, points, reason, category, created_at)
              SELECT ${pesado}, 10, 'Motivo fictício do pesado.', 'desempenho', NOW() - INTERVAL s HOUR
                FROM ${sequencia(2000)} q`);
  await exec(`INSERT INTO rh_employee_compliments (employee_id, message, compliment_from, created_at)
              SELECT ${pesado}, 'Elogio fictício do pesado.', 'Equipe fictícia', NOW() - INTERVAL s HOUR
                FROM ${sequencia(500)} q`);
  await exec(`INSERT INTO rh_requests (employee_id, type, subject, body, status, response, created_at)
              SELECT ${pesado}, ELT(1 + (s % 5), 'declaracao', 'alteracao_cadastral', 'treinamento', 'ferias', 'outro'),
                     CONCAT('${PRE}pedido do pesado ', s), 'Texto fictício.',
                     ELT(1 + (s % 4), 'pendente', 'em_analise', 'aprovada', 'rejeitada'),
                     IF(s % 4 >= 2, 'Resposta fictícia.', NULL), NOW() - INTERVAL s HOUR
                FROM ${sequencia(500)} q`);
  await exec(`INSERT INTO rh_reward_redemptions (reward_id, employee_id, points_spent, status, created_at)
              SELECT ${brinde0} + (s % 190), ${pesado}, 1,
                     ELT(1 + (s % 5), 'pendente', 'aprovada', 'entregue', 'rejeitada', 'cancelada'), NOW() - INTERVAL s HOUR
                FROM ${sequencia(300)} q`);
  await exec(`INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, status)
              SELECT ${pesado}, CURDATE() - INTERVAL (s + 1) YEAR, CURDATE() - INTERVAL s YEAR - INTERVAL 1 DAY,
                     CURDATE() - INTERVAL s YEAR + INTERVAL 10 DAY, CURDATE() - INTERVAL s YEAR + INTERVAL 39 DAY, 30,
                     ELT(1 + (s % 6), 'planejada', 'solicitada', 'aprovada', 'em_gozo', 'concluida', 'rejeitada')
                FROM ${sequencia(100)} q`);
  await exec(`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, valid_until, verified)
              SELECT ${pesado}, ${flu}, 'dose', 1, CURDATE() - INTERVAL (s + 1) YEAR, CURDATE() - INTERVAL s YEAR, 1
                FROM ${sequencia(60)} q`);

  // 3 000 notificações não lidas do RH para quem mede.
  await exec(`INSERT INTO notifications (user_id, module, type, title, message, link)
              SELECT ${eu}, 'rh', 'info', 'Aviso fictício', 'Mensagem fictícia.', '/app/rh/painel'
                FROM ${sequencia(3000)} q`);

  // Rajada: 50 pessoas (funcionários ativos com 10 lançamentos cada), um brinde com estoque 20.
  const idsRajada: number[] = [];
  for (let s = 100; idsRajada.length < N_RAJADA; s++) if (s % 20 > 1) idsRajada.push(s);
  for (const [i, s] of idsRajada.entries()) {
    const login = `rh6dmed_r${i}`;
    const uid = await criarUsuario(db(), { username: login, email: `${login}@example.com`, hash });
    await conceder(db(), 'user', uid, 'rh', ['my.view', 'rewards.view']);
    await exec(`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${uid}, ${f0 + s})`);
  }
  await exec(`INSERT INTO rh_rewards (name, description, points_cost, stock, active)
              VALUES ('${PRE}brinde da rajada', 'Descrição fictícia.', 1, ${ESTOQUE_RAJADA}, 1)`);

  await instalarContador(amb.deps.banco);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, LOGIN, SENHA)).sessao!;
  for (let i = 0; i < N_RAJADA; i++) {
    await limparTentativas(amb.deps);
    rajada.push((await entrar(amb.app, `rh6dmed_r${i}`, SENHA)).sessao!);
  }

  saidaPhp = join(pasta, 'pedidos.jsonl');
  writeFileSync(
    join(pasta, 'medir.php'),
    `<?php
$GLOBALS['__medir_t0'] = hrtime(true);
memory_reset_peak_usage();
register_shutdown_function(static function (): void {
    $arquivo = getenv('RH_MEDIR_SAIDA');
    if (!$arquivo) { return; }
    $erro = error_get_last();
    file_put_contents($arquivo, json_encode([
        'ms' => round((hrtime(true) - $GLOBALS['__medir_t0']) / 1e6, 1),
        'picoMb' => round(memory_get_peak_usage() / 1048576, 1),
        'estourou' => $erro !== null && str_contains((string) $erro['message'], 'Allowed memory size'),
    ]) . "\\n", FILE_APPEND | LOCK_EX);
});
`,
  );
  writeFileSync(
    join(pasta, 'zz-medicoes.ini'),
    `auto_prepend_file=${join(pasta, 'medir.php')}\nmemory_limit=256M\nmax_execution_time=120\n`,
  );
  // O cache do painel do PHP vai para a pasta desta medição (nunca para o storage/ do repositório).
  const config = join(pasta, 'config.php');
  writeFileSync(
    config,
    `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(storage)};\nreturn $c;\n`,
  );
  const porta = Number(process.env.RH_PHP_PORTA ?? '') || undefined;
  php = await ServidorPhp.iniciar(
    COPIA,
    { PHP_INI_SCAN_DIR: `:${pasta}`, RH_MEDIR_SAIDA: saidaPhp, UNIFICAR_CONFIG: config },
    { sessoesProprias: true, porta },
  );
  cliente = new ClientePhp(php.url);
  await cliente.entrar(LOGIN, SENHA);
}, 1_800_000);

afterAll(async () => {
  if (!MEDIR) return;
  await php?.parar();
  await amb?.encerrar();
  apagarBanco(COPIA);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe.runIf(MEDIR)('medições do RH (parte d)', () => {
  it('volume', async () => {
    relatar('volume', {
      funcionarios: await numero(`SELECT COUNT(*) FROM rh_employees WHERE full_name LIKE '${PRE}%'`),
      vencimentos: await numero('SELECT COUNT(*) FROM rh_expirations'),
      registrosVacina: await numero('SELECT COUNT(*) FROM rh_employee_vaccines'),
      compromissos: await numero('SELECT COUNT(*) FROM rh_schedules'),
      compromissosHoje: await numero('SELECT COUNT(*) FROM rh_schedules WHERE event_date = CURDATE()'),
      solicitacoes: await numero('SELECT COUNT(*) FROM rh_requests'),
      solicitacoesPendentes: await numero(`SELECT COUNT(*) FROM rh_requests WHERE status = 'pendente'`),
      brindes: await numero('SELECT COUNT(*) FROM rh_rewards'),
      resgates: await numero('SELECT COUNT(*) FROM rh_reward_redemptions'),
      lancamentosDePontos: await numero('SELECT COUNT(*) FROM rh_employee_scores'),
      elogios: await numero('SELECT COUNT(*) FROM rh_employee_compliments'),
      notificacoesNaoLidas: await numero(`SELECT COUNT(*) FROM notifications WHERE read_at IS NULL`),
    });
  });

  it('painel: frio e quente (app e PHP)', async () => {
    const painel = (await get('/painel')).json<{ blocos: Record<string, unknown> }>();
    relatar('node.painel.blocos', { blocos: Object.keys(painel.blocos).length });
    const frio = () => esquecerPainel(amb.deps.redis);
    relatar('node.painel.frio', await medirNode('painel frio', () => get('/painel'), 10, frio));
    relatar('node.painel.quente', await medirNode('painel quente', () => get('/painel'), 30));
    // N_PAINEIS_JUNTOS pedidos ao mesmo tempo com o cache vazio (a manhã, ou logo depois de uma gravação que
    // esquece o painel): quantas vezes o bloco de vacinas é calculado e o pico do processo.
    await frio();
    const c0 = consultas;
    const a = performance.now();
    const {
      r: rs,
      picoRssMb,
      picoHeapMb,
      heapMaximoMb,
    } = await comPico(() => Promise.all(Array.from({ length: N_PAINEIS_JUNTOS }, () => get('/painel'))));
    const ms = performance.now() - a;
    for (const r of rs) expect(r.statusCode).toBe(200);
    relatar('node.painel.frioJuntos', {
      pedidos: N_PAINEIS_JUNTOS,
      ms: Math.round(ms),
      consultas: consultas - c0,
      picoRssMb,
      picoHeapMb,
      // o heap inteiro do processo no pico (o teto da unit é --max-old-space-size=512)
      heapMaximoMb,
    });
    relatar('php.painel.frio', await medirPhp('index.php?m=rh&page=dashboard', 5, esvaziarCachePhp));
    relatar('php.painel.quente', await medirPhp('index.php?m=rh&page=dashboard', 10));
  }, 900_000);

  it('Minha Área do pesado (app e PHP)', async () => {
    const r = (await get('/minha-area')).json<{
      vinculo: { ok: boolean };
      abas: unknown[];
      dados: Record<string, unknown>;
    }>();
    expect(r.vinculo.ok).toBe(true);
    const tamanhos = Object.fromEntries(
      Object.entries(r.dados).map(([k, v]) => [
        k,
        Array.isArray(v)
          ? v.length
          : v && typeof v === 'object'
            ? Object.fromEntries(
                Object.entries(v as Record<string, unknown>)
                  .filter(([, x]) => Array.isArray(x))
                  .map(([c, x]) => [c, (x as unknown[]).length]),
              )
            : null,
      ]),
    );
    relatar('node.minhaArea.contagem', { abas: r.abas.length, tamanhos });
    relatar('node.minhaArea.pesado', await medirNode('minha área', () => get('/minha-area'), 20));
    relatar('php.minhaArea.pesado', await medirPhp('index.php?m=rh&page=my', 10));
  }, 900_000);

  it('solicitações e brindes: listas (app e PHP)', async () => {
    const todas = (await get('/solicitacoes')).json<{ itens: unknown[] }>();
    relatar('node.solicitacoes.contagem', { itens: todas.itens.length });
    relatar('node.solicitacoes.todas', await medirNode('solicitações', () => get('/solicitacoes'), 20));
    relatar(
      'node.solicitacoes.pendentes',
      await medirNode('pendentes', () => get('/solicitacoes?status=pendente'), 20),
    );
    relatar(
      'node.solicitacoes.ferias',
      await medirNode('férias', () => get('/solicitacoes?tipo=ferias'), 20),
    );
    const gestao = (await get('/brindes')).json<{ resgates: unknown[]; brindes: unknown[] }>();
    relatar('node.brindes.contagem', { resgates: gestao.resgates.length, brindes: gestao.brindes.length });
    relatar('node.brindes.gestao', await medirNode('brindes', () => get('/brindes'), 20));
    relatar(
      'node.brindes.pendentes',
      await medirNode('pendentes', () => get('/brindes?status=pendente'), 20),
    );
    relatar('php.solicitacoes.todas', await medirPhp('index.php?m=rh&page=requests', 10));
    relatar('php.solicitacoes.pendentes', await medirPhp('index.php?m=rh&page=requests&status=pendente', 10));
    relatar('php.brindes.gestao', await medirPhp('index.php?m=rh&page=rewards', 10));
  }, 900_000);

  it('busca: nome, CPF exato, termo comum a todos e termo sem resultado (app e PHP)', async () => {
    const termos = {
      nome: 'func 1234',
      cpf: cpfDe(1234),
      todos: PRE.trim(),
      nenhum: 'zzzz inexistente',
    };
    for (const [rotulo, termo] of Object.entries(termos)) {
      const r = (await post('/busca', { termo })).json<{ grupos: { itens: unknown[] }[] }>();
      relatar(`node.busca.${rotulo}.contagem`, { itens: r.grupos.reduce((n, g) => n + g.itens.length, 0) });
      relatar(`node.busca.${rotulo}`, await medirNode(rotulo, () => post('/busca', { termo }), 20));
    }
    for (const [rotulo, termo] of Object.entries(termos)) {
      relatar(
        `php.busca.${rotulo}`,
        await medirPhp(`index.php?m=rh&page=search&action=q&q=${encodeURIComponent(termo)}`, 10),
      );
    }
  }, 900_000);

  it('resgate: 30 seguidos do pesado e 50 ao mesmo tempo num brinde com estoque 20', async () => {
    const barato = brinde0 + 3; // estoque NULL (s % 3 = 0), custo 4, ativo
    const tempos: number[] = [];
    const c0 = consultas;
    for (let i = 0; i < 30; i++) {
      const a = performance.now();
      const r = await post(`/brindes/${barato}/resgate`, {});
      tempos.push(performance.now() - a);
      expect(r.statusCode, r.body).toBe(200);
    }
    relatar('node.resgate.seguidos', {
      pedidos: 30,
      p50Ms: percentil(tempos, 50),
      p95Ms: percentil(tempos, 95),
      maxMs: percentil(tempos, 100),
      consultasPorPedido: Math.round(((consultas - c0) / 30) * 10) / 10,
    });

    const id = await numero(`SELECT id FROM rh_rewards WHERE name = '${PRE}brinde da rajada'`);
    const a = performance.now();
    const {
      r: rs,
      picoRssMb,
      picoHeapMb,
    } = await comPico(() => Promise.all(rajada.map((s) => post(`/brindes/${id}/resgate`, {}, s))));
    const ms = performance.now() - a;
    const porStatus: Record<number, number> = {};
    for (const r of rs) porStatus[r.statusCode] = (porStatus[r.statusCode] ?? 0) + 1;
    expect(porStatus[200]).toBe(ESTOQUE_RAJADA);
    expect(porStatus[409]).toBe(N_RAJADA - ESTOQUE_RAJADA);
    const pendentes = await numero(
      `SELECT COUNT(*) FROM rh_reward_redemptions WHERE reward_id = ${id} AND status = 'pendente'`,
    );
    expect(pendentes).toBe(ESTOQUE_RAJADA);
    // Saldo de ninguém negativo (total − reservado nos pendentes − gasto nos aprovados/entregues).
    const negativos = await numero(`SELECT COUNT(*) FROM (
        SELECT e.id,
               COALESCE((SELECT SUM(points) FROM rh_employee_scores s WHERE s.employee_id = e.id), 0)
             - COALESCE((SELECT SUM(points_spent) FROM rh_reward_redemptions d
                          WHERE d.employee_id = e.id AND d.status = 'pendente'), 0) AS livre
          FROM rh_employees e WHERE e.full_name LIKE '${PRE}%') x WHERE livre < 0`);
    expect(negativos).toBe(0);
    relatar('node.resgate.rajada50', {
      pedidos: N_RAJADA,
      ms: Math.round(ms),
      aceitos: porStatus[200],
      recusados409: porStatus[409],
      pendentesNoBrinde: pendentes,
      estoque: ESTOQUE_RAJADA,
      saldosNegativos: negativos,
      picoRssMb,
      picoHeapMb,
    });
  }, 900_000);
});
