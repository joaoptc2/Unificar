/**
 * MEDIÇÕES do RH (parte b) com volume realista (docs/porte-rh.md §32.6,
 * etapa Integrar) — não rodam no `pnpm test`: só com MEDIR_RH=1.
 *
 *   MEDIR_RH=1 MEDIR_RH_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     [RH_PHP_PORTA=<porta>] npx vitest run test/integracao/rh-medicoes-parte-b.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim), com dados fictícios
 * ("RHMEDB ...", CPF no padrão 000.000.0XX-XX, e-mails @example.com):
 * 10 000 funcionários em 40 setores (90% ativos, 5% afastados, 5%
 * desligados; 200 com conselho vencendo), 20 000 vencimentos (o teto do CSV),
 * ~75 000 registros de vacina dos ativos (hepatite B, dT, tríplice, influenza
 * e covid com doses de 0 a 14 meses atrás: parte vencendo, parte vencida),
 * 3 000 solicitações de vacina, ~75 000 plantões no mês corrente (metade dos
 * funcionários, dia sim, dia não), 6 000 compromissos na agenda em ±30 dias,
 * 10 000 férias e um funcionário "pesado" com 120 registros de vacina e 30
 * solicitações. Quatro administradores recebem os avisos da rotina, com o
 * e-mail ligado (a rotina do app enfileira; o cron do PHP entrega ao
 * sendmail_path=/bin/true do teste).
 *
 * Mede, no app (fastify.inject no mesmo processo) e, onde a tela existe igual,
 * no PHP vivo (php -S com o memory_limit e o max_execution_time da
 * produção): a lista de vencimentos (primeira e última página, busca,
 * vencidos) e o CSV, o painel de vacinas (todos, por situação, por setor), as
 * solicitações, a aba Vacinas da ficha do pesado, a semana da escala de um
 * setor, a escala mensal (todos e um setor), o feed da agenda de 60 dias e a
 * lista de férias; e a rotina (rh-rotina compilada, duas rodadas, com o
 * --max-old-space-size da unit) contra o cron.php --module=rh numa cópia
 * igual.
 *
 * Do app: tempo (p50, p95, máximo), consultas ao banco por pedido, pico de
 * memória do processo durante UM pedido e o tamanho da resposta; da rotina,
 * o tempo e o pico (VmHWM) do processo. Do PHP: o tempo do cliente e, por um
 * auto_prepend_file só deste teste, o tempo e o pico do próprio pedido. A
 * saída é um JSON por medição (`MEDICAO {...}` e uma linha em
 * MEDIR_RH_SAIDA), só com números.
 */
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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
import { criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo } from '../apoio/intranet';
import {
  apagarBanco,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const MEDIR = process.env.MEDIR_RH === '1';
const COPIA = nomeDaCopia('med_rhb');
const COPIA_PHP = nomeDaCopia('med_rhb_php');
const PRE = 'RHMEDB ';
const LOGIN = 'rh6bmed_admin';
const SENHA = 'Senha@Ficticia1';
const RHAPI = `${API}/rh`;
const N_FUNC = 10_000;
const N_VENC = 20_000;

let amb: AmbienteTeste;
let sessao: Sessao;
let php: ServidorPhp | null = null;
let cliente: ClientePhp;
let pasta = '';
let saidaPhp = '';
let pesado = 0;
let dep0 = 0;
/**
 * O setor medido: o de s % 40 = 4, só de ativos e com plantões (o de s % 40 = 0
 * só tem afastados; os de s % 4 = 2 ou 3 não têm plantão).
 */
let depMed = 0;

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

function node(caminho: string) {
  return amb.app.inject({ method: 'GET', url: `${RHAPI}${caminho}`, ...comSessao(sessao) });
}

async function medirNode(caminho: string, n: number) {
  for (let i = 0; i < 2; i++) expect((await node(caminho)).statusCode, caminho).toBe(200);
  const tempos: number[] = [];
  let bytes = 0;
  const c0 = consultas;
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const res = await node(caminho);
    tempos.push(performance.now() - a);
    expect(res.statusCode, caminho).toBe(200);
    bytes = res.rawPayload.length;
  }
  const feitas = consultas - c0;
  const { r: unico, picoRssMb, picoHeapMb } = await comPico(() => node(caminho));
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

async function medirPhp(caminho: string, n: number): Promise<Record<string, unknown>> {
  await cliente.baixar(caminho);
  const desde = tamanhoPhp();
  const tempos: number[] = [];
  let status = 0;
  let bytes = 0;
  for (let i = 0; i < n; i++) {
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
/** "YYYY-MM-DD" a n dias de hoje (relógio do banco, como a rotina). */
const daqui = (n: number) =>
  numero(`SELECT DATE_FORMAT(CURDATE() + INTERVAL ${n} DAY, '%Y%m%d')`).then((v) => {
    const s = String(v);
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  });

beforeAll(async () => {
  if (!MEDIR) return;
  copiarBanco(COPIA);
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-rh-b-'));
  const uploads = join(pasta, 'uploads');
  const storage = join(pasta, 'storage');
  for (const d of ['rh/documents', 'rh/certificates', 'rh/resumes'])
    for (const raiz of [uploads, join(storage, 'uploads')]) mkdirSync(join(raiz, d), { recursive: true });
  mkdirSync(join(storage, 'uploads', 'vaccines'), { recursive: true });
  mkdirSync(join(storage, 'logs'), { recursive: true });
  amb = await montarAmbiente({ extra: { DB_NAME: COPIA, UPLOADS_DIR: uploads, STORAGE_DIR: storage } });
  await definirModuloAtivo(db(), 'rh', true);
  await criarUsuario(db(), {
    username: LOGIN,
    email: `${LOGIN}@example.com`,
    hash: await gerarHashSenha(SENHA),
    admin: true,
  });
  for (let i = 1; i <= 3; i++)
    await criarUsuario(db(), {
      username: `rh6bmed_gestor${i}`,
      email: `rh6bmed_gestor${i}@example.com`,
      senha: SENHA,
      admin: true,
    });

  // 40 setores e 10 000 funcionários (90% ativos; 200 com conselho vencendo nos próximos 30 dias).
  await exec(
    `INSERT INTO rh_departments (name, description, active) SELECT CONCAT('${PRE}dep ', LPAD(s, 2, '0')), '', 1 FROM ${sequencia(40)} q`,
  );
  dep0 = await numero(`SELECT MIN(id) FROM rh_departments WHERE name LIKE '${PRE}%'`);
  depMed = dep0 + 4;
  await exec(`INSERT IGNORE INTO rh_employees (full_name, cpf, birth_date, gender, email, department_id,
                admission_date, status, contract_type, leave_date, regional_council, council_number, council_expiry)
              SELECT CONCAT('${PRE}func ', s), CONCAT('0000000', LPAD(s, 4, '0')),
                     DATE_ADD('1970-01-01', INTERVAL (s % 12000) DAY), IF(s % 2, 'F', 'M'),
                     CONCAT('rhmedb', s, '@example.com'), ${dep0} + (s % 40),
                     DATE_ADD('2005-01-01', INTERVAL (s % 7000) DAY),
                     ELT(1 + (s % 20 = 0) + (s % 20 = 1) * 2, 'ativo', 'afastado', 'desligado'), 'CLT',
                     IF(s % 20 = 0, CURDATE() - INTERVAL 10 DAY, NULL),
                     IF(s % 50 = 3, 'COREN', NULL), IF(s % 50 = 3, 'FICT-0', NULL),
                     IF(s % 50 = 3, CURDATE() + INTERVAL (s % 29) DAY, NULL)
                FROM ${sequencia(N_FUNC)} q`);
  const f0 = await numero(`SELECT MIN(id) FROM rh_employees WHERE full_name LIKE '${PRE}%'`);
  expect(await numero(`SELECT MAX(id) - MIN(id) + 1 FROM rh_employees WHERE full_name LIKE '${PRE}%'`)).toBe(
    N_FUNC,
  );
  pesado = f0 + 2; // ativo (s = 2)
  const doFunc = `(SELECT id, CAST(id AS SIGNED) - ${f0} AS s, status, department_id FROM rh_employees WHERE full_name LIKE '${PRE}%')`;

  // 20 000 vencimentos (o teto do CSV), de 120 dias atrás a 610 à frente; metade dos com
  // conselho tem o vencimento `conselho_regional` na mesma data (o aviso do conselho fica coberto).
  await exec(`INSERT INTO rh_expirations (employee_id, type, title, issue_date, expiry_date, alert_days)
              SELECT f.id,
                     ELT(1 + ((f.s + k.k) % 7), 'exame_periodico', 'aso_admissional', 'aso_periodico', 'certificacao',
                         'treinamento', 'outro', 'aso_demissional'),
                     CONCAT('${PRE}vencimento ', f.s, '-', k.k), CURDATE() - INTERVAL 400 DAY,
                     CURDATE() + INTERVAL (((f.s * 7 + k.k * 13) % 730) - 120) DAY, 30
                FROM ${doFunc} f, (SELECT 0 k UNION ALL SELECT 1) k`);
  await exec(`UPDATE rh_expirations ex JOIN rh_employees e ON e.id = ex.employee_id
                 SET ex.type = 'conselho_regional', ex.expiry_date = e.council_expiry
               WHERE e.full_name LIKE '${PRE}%' AND e.council_expiry IS NOT NULL
                 AND MOD(e.id - ${f0}, 100) = 3 AND ex.title LIKE '%-0'`);
  expect(
    await numero(`SELECT COUNT(*) FROM rh_expirations ex JOIN rh_employees e ON e.id = ex.employee_id`),
  ).toBe(N_VENC);

  // Vacinas dos ativos.
  const [hb, dt, tv, flu, cov] = await Promise.all(
    ['hepatite_b', 'dt_dtpa', 'triplice_viral', 'influenza', 'covid19'].map(vacina),
  );
  const ativos = `${doFunc} f WHERE f.status = 'ativo'`;
  const comDoses = (doses: number) =>
    `${doFunc} f, ${sequencia(doses + 1)} d WHERE f.status = 'ativo' AND d.s >= 1`;
  await exec(`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified)
              SELECT f.id, ${hb}, 'dose', d.s, DATE_ADD('2015-01-10', INTERVAL (d.s - 1) * 200 DAY), 1
                FROM ${comDoses(3)} AND (f.s % 10 < 7 OR d.s = 1)`);
  await exec(`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified)
              SELECT f.id, ${dt}, 'dose', d.s, DATE_ADD('2018-03-01', INTERVAL (d.s - 1) * 90 DAY), 1
                FROM ${comDoses(3)}`);
  await exec(`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified)
              SELECT f.id, ${tv}, 'dose', d.s, DATE_ADD('2012-05-01', INTERVAL (d.s - 1) * 60 DAY), 1
                FROM ${comDoses(2)} AND f.s % 2 = 0`);
  for (const [v, desloca] of [
    [flu, 0],
    [cov, 137],
  ] as const) {
    await exec(`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, valid_until, verified)
                SELECT f.id, ${v}, 'dose', 1, CURDATE() - INTERVAL ((f.s + ${desloca}) % 430) DAY,
                       CURDATE() - INTERVAL ((f.s + ${desloca}) % 430) DAY + INTERVAL 12 MONTH, 1
                  FROM ${ativos}`);
  }
  // O pesado: 120 registros e 30 solicitações.
  await exec(`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, valid_until, verified)
              SELECT ${pesado}, ${flu}, 'dose', 1, CURDATE() - INTERVAL (s + 1) YEAR, CURDATE() - INTERVAL s YEAR, 1
                FROM ${sequencia(120)} q`);
  await exec(`INSERT INTO rh_vaccine_requests (employee_id, vaccine_id, kind, due_date, message, status)
              SELECT ${pesado}, ${flu}, 'renovacao', CURDATE() + INTERVAL s DAY, 'Pedido fictício',
                     ELT(1 + s % 2, 'concluida', 'cancelada')
                FROM ${sequencia(30)} q`);
  // 3 000 solicitações dos ativos (40% abertas, 10% enviadas, 40% concluídas, 10% canceladas).
  await exec(`INSERT INTO rh_vaccine_requests (employee_id, vaccine_id, kind, due_date, message, status, created_at)
              SELECT f.id, ${cov}, 'renovacao', CURDATE() + INTERVAL 30 DAY, 'Pedido fictício',
                     ELT(1 + (f.s % 10 >= 4) + (f.s % 10 >= 5) + (f.s % 10 >= 9), 'aberta', 'enviada', 'concluida', 'cancelada'),
                     NOW() - INTERVAL (f.s % 300) DAY
                FROM ${ativos} AND f.s % 3 = 0 LIMIT 3000`);

  // Plantões do mês corrente: metade dos funcionários, dia sim, dia não (12x36).
  await exec(`INSERT INTO rh_shift_templates (name, work_hours, rest_hours, color) VALUES
                ('${PRE}12x36 dia', 12, 36, '#0d6efd'), ('${PRE}12x36 noite', 12, 36, '#6f42c1')`);
  const modelo = await numero(`SELECT MIN(id) FROM rh_shift_templates WHERE name LIKE '${PRE}%'`);
  await exec(`INSERT INTO rh_shifts (employee_id, department_id, template_id, shift_date, start_time, end_time, type, status)
              SELECT f.id, f.department_id, ${modelo} + (f.s % 2),
                     DATE_FORMAT(CURDATE(), '%Y-%m-01') + INTERVAL (d.s * 2 + f.s % 2) DAY,
                     IF(f.s % 2, '19:00:00', '07:00:00'), IF(f.s % 2, '07:00:00', '19:00:00'), 'regular', 'agendado'
                FROM ${doFunc} f, ${sequencia(16)} d
               WHERE f.s % 4 IN (0, 1)`);
  await exec(`DELETE FROM rh_shifts WHERE shift_date > LAST_DAY(CURDATE())`);

  // 6 000 compromissos em ±30 dias e 10 000 férias.
  await exec(`INSERT INTO rh_schedules (employee_id, title, event_date, event_time, event_type, color)
              SELECT ${f0} + (s % ${N_FUNC}), CONCAT('${PRE}compromisso ', s), CURDATE() + INTERVAL ((s % 61) - 30) DAY,
                     IF(s % 3 = 0, NULL, '09:00:00'), 'compromisso', '#0d6efd'
                FROM ${sequencia(6000)} q`);
  await exec(`INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, status)
              SELECT f.id, CURDATE() - INTERVAL 1 YEAR, CURDATE() - INTERVAL 1 DAY,
                     CURDATE() + INTERVAL (((f.s * 11) % 400) - 200) DAY,
                     CURDATE() + INTERVAL (((f.s * 11) % 400) - 171) DAY, 30,
                     ELT(1 + f.s % 6, 'planejada', 'solicitada', 'aprovada', 'em_gozo', 'concluida', 'rejeitada')
                FROM ${doFunc} f`);

  await definirSettings(db(), { 'mail.enabled': '1' });
  await instalarContador(amb.deps.banco);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, LOGIN, SENHA)).sessao!;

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
  const porta = Number(process.env.RH_PHP_PORTA ?? '') || undefined;
  php = await ServidorPhp.iniciar(
    COPIA,
    { PHP_INI_SCAN_DIR: `:${pasta}`, RH_MEDIR_SAIDA: saidaPhp },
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
  apagarBanco(COPIA_PHP);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe.runIf(MEDIR)('medições do RH (parte b)', () => {
  it('volume', async () => {
    const hoje = await daqui(0);
    relatar('volume', {
      funcionarios: await numero(`SELECT COUNT(*) FROM rh_employees WHERE full_name LIKE '${PRE}%'`),
      ativos: await numero(
        `SELECT COUNT(*) FROM rh_employees WHERE full_name LIKE '${PRE}%' AND status = 'ativo'`,
      ),
      vencimentos: await numero('SELECT COUNT(*) FROM rh_expirations'),
      vencidos: await numero(`SELECT COUNT(*) FROM rh_expirations WHERE expiry_date < '${hoje}'`),
      registrosVacina: await numero('SELECT COUNT(*) FROM rh_employee_vaccines'),
      solicitacoes: await numero('SELECT COUNT(*) FROM rh_vaccine_requests'),
      plantoesNoMes: await numero(
        `SELECT COUNT(*) FROM rh_shifts WHERE shift_date BETWEEN DATE_FORMAT(CURDATE(), '%Y-%m-01') AND LAST_DAY(CURDATE())`,
      ),
      compromissos: await numero('SELECT COUNT(*) FROM rh_schedules'),
      ferias: await numero('SELECT COUNT(*) FROM rh_vacations'),
      conselhosNaJanela: await numero(
        `SELECT COUNT(*) FROM rh_employees WHERE status = 'ativo' AND council_expiry BETWEEN CURDATE() AND CURDATE() + INTERVAL 30 DAY`,
      ),
    });
  });

  it('vencimentos: lista e CSV (app e PHP)', async () => {
    const primeira = (await node('/vencimentos')).json<{ paginacao: { paginas: number } }>();
    const ultima = primeira.paginacao.paginas;
    relatar('node.vencimentos.p1', await medirNode('/vencimentos', 20));
    relatar('node.vencimentos.ultima', await medirNode(`/vencimentos?p=${ultima}`, 20));
    relatar(
      'node.vencimentos.busca',
      await medirNode(`/vencimentos?busca=${encodeURIComponent('func 1234')}`, 20),
    );
    relatar('node.vencimentos.vencidos', await medirNode('/vencimentos?status=vencido', 20));
    const csv = await node('/vencimentos/exportar');
    expect(csv.statusCode).toBe(200);
    expect(csv.body.trim().split('\n')).toHaveLength(N_VENC + 1);
    relatar('node.vencimentos.csv20000', await medirNode('/vencimentos/exportar', 3));
    relatar('php.vencimentos.p1', await medirPhp('index.php?m=rh&page=expirations', 10));
    relatar('php.vencimentos.ultima', await medirPhp(`index.php?m=rh&page=expirations&p=${ultima}`, 10));
    relatar('php.vencimentos.csv20000', await medirPhp('index.php?m=rh&page=expirations&action=export', 3));
  }, 900_000);

  it('vacinas: painel, solicitações e ficha (app e PHP)', async () => {
    const painel = (await node('/vacinas')).json<{ linhas: unknown[]; totais: Record<string, number> }>();
    relatar('node.vacinas.contagem', { linhas: painel.linhas.length, totais: painel.totais });
    relatar('node.vacinas.painel', await medirNode('/vacinas', 5));
    relatar('node.vacinas.vencidas', await medirNode('/vacinas?status=vencida', 5));
    const doSetor = (await node(`/vacinas?departamento=${depMed}`)).json<{ linhas: unknown[] }>();
    expect(doSetor.linhas.length).toBeGreaterThan(200);
    relatar('node.vacinas.setor.contagem', { linhas: doSetor.linhas.length });
    relatar('node.vacinas.setor', await medirNode(`/vacinas?departamento=${depMed}`, 10));
    relatar('node.vacinas.solicitacoes', await medirNode('/vacinas/solicitacoes', 20));
    relatar('node.ficha.vacinasPesado', await medirNode(`/funcionarios/${pesado}/vacinas`, 20));
    relatar('php.vacinas.painel', await medirPhp('index.php?m=rh&page=vaccines', 3));
    relatar('php.vacinas.setor', await medirPhp(`index.php?m=rh&page=vaccines&department_id=${depMed}`, 5));
    relatar('php.vacinas.solicitacoes', await medirPhp('index.php?m=rh&page=vaccines&action=requests', 10));
  }, 900_000);

  it('escalas, agenda e férias (app e PHP)', async () => {
    const semana = (await node(`/escalas?departamento=${depMed}`)).json<{
      funcionarios: unknown[];
      escalas: unknown[];
    }>();
    expect(semana.funcionarios.length).toBeGreaterThan(200);
    expect(semana.escalas.length).toBeGreaterThan(100);
    relatar('node.escalas.semanaSetor.contagem', {
      funcionarios: semana.funcionarios.length,
      plantoes: semana.escalas.length,
    });
    relatar('node.escalas.semanaSetor', await medirNode(`/escalas?departamento=${depMed}`, 20));
    const mensal = (await node('/escalas/mensal')).json<{ linhas: unknown[] }>();
    relatar('node.escalas.mensal.contagem', { linhas: mensal.linhas.length });
    relatar('node.escalas.mensal', await medirNode('/escalas/mensal', 5));
    relatar('node.escalas.mensalSetor', await medirNode(`/escalas/mensal?departamento=${depMed}`, 10));
    const inicio = await daqui(-30);
    const fim = await daqui(30);
    const feed = (await node(`/agenda/eventos?inicio=${inicio}&fim=${fim}`)).json<{
      cortado: boolean;
      eventos: unknown[];
    }>();
    relatar('node.agenda.contagem', { eventos: feed.eventos.length, cortado: feed.cortado });
    relatar('node.agenda.feed60dias', await medirNode(`/agenda/eventos?inicio=${inicio}&fim=${fim}`, 10));
    const ferias = (await node('/ferias')).json<{ paginacao: { paginas: number } }>();
    relatar('node.ferias.p1', await medirNode('/ferias', 20));
    relatar('node.ferias.ultima', await medirNode(`/ferias?p=${ferias.paginacao.paginas}`, 20));
    relatar('node.ferias.aprovadas', await medirNode('/ferias?status=aprovada', 20));
    relatar('php.escalas.semanaSetor', await medirPhp(`index.php?m=rh&page=shifts&department=${depMed}`, 10));
    relatar('php.escalas.mensal', await medirPhp('index.php?m=rh&page=shifts&action=monthly', 3));
    relatar(
      'php.escalas.mensalSetor',
      await medirPhp(`index.php?m=rh&page=shifts&action=monthly&department=${depMed}`, 5),
    );
    relatar(
      'php.agenda.feed60dias',
      await medirPhp(`index.php?m=rh&page=schedules&action=events&start=${inicio}&end=${fim}`, 10),
    );
    relatar('php.ferias.p1', await medirPhp('index.php?m=rh&page=vacations', 10));
  }, 900_000);

  it('rotina: rh-rotina no Node (duas rodadas) e o cron do PHP numa cópia igual', async () => {
    // A cópia do PHP sai do mesmo estado, com o executor do PHP.
    await definirSettings(db(), { [Nucleo.CHAVE_EXECUTOR]: 'php' });
    copiarBanco(COPIA_PHP, COPIA);
    await definirSettings(db(), { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const compilado = existsSync(resolve(import.meta.dirname, '../../dist/tarefas.js'));
    const env = {
      UPLOADS_DIR: join(pasta, 'uploads'),
      STORAGE_DIR: join(pasta, 'storage'),
      NODE_OPTIONS: '--max-old-space-size=256',
    };
    const efeito = async () => ({
      notificacoes: await numero(`SELECT COUNT(*) FROM notifications WHERE module = 'rh'`),
      emailsNaFila: await numero(`SELECT COUNT(*) FROM mail_queue`),
      pedidosAbertos: await numero(`SELECT COUNT(*) FROM rh_vaccine_requests WHERE status = 'aberta'`),
      marcasVencimento: await numero(
        'SELECT COUNT(*) FROM rh_expirations WHERE notified_at IS NOT NULL OR notified_expired_at IS NOT NULL',
      ),
      marcasVacina: await numero(
        'SELECT COUNT(*) FROM rh_employee_vaccines WHERE alert_notified_at IS NOT NULL OR expired_notified_at IS NOT NULL',
      ),
    });
    const antes = await efeito();
    for (const rodada of [1, 2]) {
      const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA, env, { compilado });
      // A limpeza de órfãos pode lançar PASTA_SEM_ACESSO nas pastas do PHP (§31.4); os passos (b) rodam antes.
      expect(r.saida).toMatch(/\[rh\] vencimentos: /);
      expect(r.saida).toMatch(/\[rh\] vacinas: /);
      expect(r.saida).not.toMatch(/@example\.com|RHMEDB|000\.000\./);
      relatar(`node.rotina.rodada${rodada}`, {
        compilado,
        codigo: r.codigo,
        ms: Math.round(r.ms),
        picoMb: compilado ? Math.round((r.picoKiB / 1024) * 10) / 10 : null,
        ...Object.fromEntries(
          Object.entries(await efeito()).map(([k, v]) => [k, v - antes[k as keyof typeof antes]]),
        ),
      });
    }

    const config = join(pasta, 'config.php');
    writeFileSync(
      config,
      `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};\nreturn $c;\n`,
    );
    const saidaCron = join(pasta, 'cron.jsonl');
    const prepend = join(pasta, 'rh-cron.php');
    writeFileSync(
      prepend,
      `<?php define('RH_UPLOADS_PATH', ${JSON.stringify(join(pasta, 'uploads', 'rh'))});
memory_reset_peak_usage();
register_shutdown_function(static function (): void {
    $erro = error_get_last();
    file_put_contents(${JSON.stringify(saidaCron)}, json_encode([
        'picoMb' => round(memory_get_peak_usage() / 1048576, 1),
        'estourou' => $erro !== null && str_contains((string) $erro['message'], 'Allowed memory size'),
    ]) . "\\n", FILE_APPEND);
});
`,
    );
    for (const rodada of [1, 2]) {
      const a = performance.now();
      let falhou = false;
      try {
        execFileSync(
          process.env.PHP_BIN ?? 'php',
          [
            '-d',
            'memory_limit=256M',
            '-d',
            'sendmail_path=/bin/true',
            '-d',
            `auto_prepend_file=${prepend}`,
            join(RAIZ, 'cron.php'),
            '--module=rh',
          ],
          {
            cwd: RAIZ,
            encoding: 'utf8',
            env: { ...process.env, UNIFICAR_CONFIG: config, UNIFICAR_DB_NAME: COPIA_PHP },
            maxBuffer: 64 * 1024 * 1024,
            timeout: 900_000,
          },
        );
      } catch {
        falhou = true;
      }
      const linhas = readFileSync(saidaCron, 'utf8').trim().split('\n');
      const ultima = JSON.parse(linhas[linhas.length - 1]!) as { picoMb: number; estourou: boolean };
      relatar(`php.cron.rodada${rodada}`, {
        ms: Math.round(performance.now() - a),
        falhou,
        picoMb: ultima.picoMb,
        estourouMemoria: ultima.estourou,
      });
    }
  }, 3_600_000);
});
