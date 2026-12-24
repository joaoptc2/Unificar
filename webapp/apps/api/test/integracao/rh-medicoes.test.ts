/**
 * MEDIÇÕES do RH (parte a) com volume realista (docs/porte-rh.md §17.6,
 * etapa Integrar) — não rodam no `pnpm test`: só com MEDIR_RH=1.
 *
 *   MEDIR_RH=1 MEDIR_RH_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     [RH_PHP_PORTA=<porta>] npx vitest run test/integracao/rh-medicoes.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim): 10 000 funcionários
 * fictícios ("RHMED ...", 40 departamentos, 120 cargos; o CPF no padrão
 * fictício 000.000.0XX-XX, quase todos com dígito verificador errado), 800 deles com conta de login (o teto do reenvio
 * pela tela), um funcionário "pesado" com 1 000 linhas de histórico e 300 de
 * documentos, atestados e treinamentos, 30 000 notificações velhas do RH,
 * 5 000 envios públicos velhos e 3 000 arquivos órfãos nas raízes do RH.
 * Mede, no app novo (fastify.inject no mesmo processo) e, onde o gesto existe
 * igual, no PHP vivo (php -S com o memory_limit e o max_execution_time da
 * produção): a lista (primeira e última página, busca por nome e por
 * código, status e departamento), a exportação CSV, a ficha e a impressão do
 * funcionário pesado, a visão geral dos acessos, a prévia e a confirmação do
 * reenvio da senha padrão (800 contas, bcrypt custo 12), o "criar acessos
 * para todos" (os sem conta de CPF válido) e a rotina (rh-rotina no Node e o cron.php
 * --module=rh do PHP).
 *
 * Do app novo: tempo (p50, p95, máximo), consultas ao banco por pedido, pico
 * de memória do processo durante UM pedido e o tamanho da resposta; da rotina,
 * o tempo e o pico (VmHWM) do processo do comando. Do PHP: o tempo do
 * cliente e, por um auto_prepend_file só deste teste, o tempo e o pico de
 * memória do próprio pedido. O resultado sai num JSON por medição (`MEDICAO
 * {...}` e uma linha em MEDIR_RH_SAIDA), só com números.
 */
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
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
const COPIA = nomeDaCopia('med_rh');
const PRE = 'RHMED ';
const LOGIN = 'rh6med_admin';
const SENHA = 'Senha@Ficticia1';
const RHAPI = `${API}/rh`;
const N_FUNC = 10_000;
const N_CONTAS = 800;
/** Os CPFs válidos do padrão fictício 000.000.0XX-DV (o criar-acesso confere o dígito). */
const CPFS_VALIDOS = Array.from({ length: 100 }, (_, n) => {
  const base = `0000000${String(n).padStart(2, '0')}`;
  const dv = (b: string) => {
    const r = ([...b].reduce((t, d, i) => t + Number(d) * (b.length + 1 - i), 0) * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(base);
  return `${base}${d1}${dv(base + d1)}`;
});

let amb: AmbienteTeste;
let sessao: Sessao;
let php: ServidorPhp | null = null;
let cliente: ClientePhp;
let pasta = '';
let saidaPhp = '';
let pesado = 0;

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

type Metodo = 'GET' | 'POST';
function node(metodo: Metodo, caminho: string, corpo?: unknown) {
  return amb.app.inject({
    method: metodo,
    url: `${RHAPI}${caminho}`,
    ...comSessao(sessao),
    ...(corpo !== undefined ? { payload: corpo as object } : {}),
  });
}

async function medirNode(metodo: Metodo, caminho: string, n: number, status = 200, corpo?: unknown) {
  for (let i = 0; i < 2; i++) expect((await node(metodo, caminho, corpo)).statusCode, caminho).toBe(status);
  const tempos: number[] = [];
  let bytes = 0;
  const c0 = consultas;
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const res = await node(metodo, caminho, corpo);
    tempos.push(performance.now() - a);
    expect(res.statusCode, caminho).toBe(status);
    bytes = res.rawPayload.length;
  }
  const feitas = consultas - c0;
  const { r: unico, picoRssMb, picoHeapMb } = await comPico(() => node(metodo, caminho, corpo));
  expect(unico.statusCode).toBe(status);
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

beforeAll(async () => {
  if (!MEDIR) return;
  copiarBanco(COPIA);
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-rh-'));
  const uploads = join(pasta, 'uploads');
  const storage = join(pasta, 'storage');
  for (const d of ['rh/documents', 'rh/certificates', 'rh/resumes'])
    for (const raiz of [uploads, join(storage, 'uploads')]) mkdirSync(join(raiz, d), { recursive: true });
  mkdirSync(join(storage, 'logs'), { recursive: true });
  amb = await montarAmbiente({ extra: { DB_NAME: COPIA, UPLOADS_DIR: uploads, STORAGE_DIR: storage } });
  await definirModuloAtivo(db(), 'rh', true);
  await criarUsuario(db(), {
    username: LOGIN,
    email: `${LOGIN}@example.com`,
    hash: await gerarHashSenha(SENHA),
    admin: true,
  });

  await exec(
    `INSERT INTO rh_departments (name, description, active) SELECT CONCAT('${PRE}dep ', s), '', 1 FROM ${sequencia(40)} q`,
  );
  const dep0 = await numero(`SELECT MIN(id) FROM rh_departments WHERE name LIKE '${PRE}%'`);
  await exec(`INSERT INTO rh_job_positions (title, department_id, active)
              SELECT CONCAT('${PRE}cargo ', s), ${dep0} + (s % 40), 1 FROM ${sequencia(120)} q`);
  const car0 = await numero(`SELECT MIN(id) FROM rh_job_positions WHERE title LIKE '${PRE}%'`);
  // 10 000 funcionários; o CPF no padrão fictício 000.000.0XX-XX (só 100 têm o dígito certo).
  await exec(`INSERT IGNORE INTO rh_employees (full_name, cpf, birth_date, gender, email, department_id, job_position_id,
                admission_date, status, contract_type)
              SELECT CONCAT('${PRE}func ', s), CONCAT('0000000', LPAD(s, 4, '0')),
                     DATE_ADD('1970-01-01', INTERVAL (s % 12000) DAY), IF(s % 2, 'F', 'M'),
                     CONCAT('rhmed', s, '@example.com'), ${dep0} + (s % 40), ${car0} + (s % 120),
                     DATE_ADD('2005-01-01', INTERVAL (s % 7000) DAY),
                     ELT(1 + (s % 20 = 0) + (s % 20 = 1) * 2, 'ativo', 'afastado', 'desligado'), 'CLT'
                FROM ${sequencia(N_FUNC)} q`);
  const f0 = await numero(`SELECT MIN(id) FROM rh_employees WHERE full_name LIKE '${PRE}%'`);
  pesado = f0 + 2; // ativo (s = 2)
  // 800 contas (ativas, login = o CPF, senha de custo 12) para o reenvio.
  const hash = await gerarHashSenha('Fict@2026senha');
  await exec(`INSERT INTO users (name, username, email, password_hash, active, force_password_change)
              SELECT e.full_name, e.cpf, e.email, '${hash}', 1, 0 FROM rh_employees e
               WHERE e.full_name LIKE '${PRE}%' AND e.status = 'ativo' ORDER BY e.id LIMIT ${N_CONTAS}`);
  await exec(
    `INSERT INTO rh_user_profile (user_id, employee_id, department_id)
     SELECT u.id, e.id, e.department_id FROM rh_employees e JOIN users u ON u.username = e.cpf
      WHERE e.full_name LIKE '${PRE}%'`,
  );
  // O funcionário pesado: 1 000 linhas de histórico, 300 documentos, atestados e treinamentos.
  await exec(`INSERT INTO rh_employee_records (employee_id, record_type, description, record_date)
              SELECT ${pesado}, 'alteracao', CONCAT('Alteração fictícia ', s), DATE_ADD('2010-01-01', INTERVAL s DAY) FROM ${sequencia(1000)} q`);
  await exec(`INSERT INTO rh_employee_documents (employee_id, doc_type, title, file_path)
              SELECT ${pesado}, 'Outro', CONCAT('Documento fictício ', s), CONCAT('storage/uploads/rh/documents/rhmed_', s, '.pdf') FROM ${sequencia(300)} q`);
  await exec(`INSERT INTO rh_medical_certificates (employee_id, issue_date, days, cid, doctor_name)
              SELECT ${pesado}, DATE_ADD('2015-01-01', INTERVAL s DAY), 1 + s % 5, 'Z00.0', 'Médico fictício' FROM ${sequencia(300)} q`);
  await exec(`INSERT INTO rh_training_records (employee_id, title, completed_at, hours)
              SELECT ${pesado}, CONCAT('Treinamento fictício ', s), DATE_ADD('2015-01-01', INTERVAL s DAY), 2 FROM ${sequencia(300)} q`);
  // Rotina: 30 000 notificações velhas do RH, 5 000 envios públicos velhos, 3 000 órfãos.
  const admin = await numero(`SELECT id FROM users WHERE username = '${LOGIN}'`);
  await exec(`INSERT INTO notifications (user_id, module, type, title, message, link, read_at, created_at)
              SELECT ${admin}, 'rh', 'info', 'Aviso fictício', 'Texto fictício', 'index.php?m=rh',
                     NOW() - INTERVAL 400 DAY, NOW() - INTERVAL 400 DAY FROM ${sequencia(30_000)} q`);
  await exec(`INSERT INTO rh_public_submissions (ip_address, submitted_at)
              SELECT '192.0.2.10', NOW() - INTERVAL 40 DAY FROM ${sequencia(5000)} q`);
  const velho = new Date(Date.now() - 3 * 86_400_000);
  for (let i = 0; i < 3000; i++) {
    const arq = join(storage, 'uploads', 'rh', 'documents', `orfao_rhmed_${i}.pdf`);
    writeFileSync(arq, '%PDF-1.4\n');
    utimesSync(arq, velho, velho);
  }
  await definirSettings(db(), { 'cleanup.enabled': '1', 'cleanup.notifications_days': '60' });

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
}, 1_200_000);

afterAll(async () => {
  if (!MEDIR) return;
  await php?.parar();
  await amb?.encerrar();
  apagarBanco(COPIA);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe.runIf(MEDIR)('medições do RH (parte a)', () => {
  it('volume', async () => {
    relatar('volume', {
      funcionarios: await numero(`SELECT COUNT(*) FROM rh_employees WHERE full_name LIKE '${PRE}%'`),
      contas: await numero(
        `SELECT COUNT(*) FROM rh_employees WHERE full_name LIKE '${PRE}%' AND id IN (SELECT employee_id FROM rh_user_profile WHERE employee_id IS NOT NULL)`,
      ),
      historicoDoPesado: await numero(
        `SELECT COUNT(*) FROM rh_employee_records WHERE employee_id = ${pesado}`,
      ),
      notificacoes: await numero(`SELECT COUNT(*) FROM notifications WHERE module = 'rh'`),
    });
  });

  it('lista de funcionários e exportação (Node e PHP)', async () => {
    const ultima = Math.ceil((await numero('SELECT COUNT(*) FROM rh_employees')) / 20);
    relatar('node.lista.p1', await medirNode('GET', '/funcionarios', 20));
    relatar('node.lista.ultima', await medirNode('GET', `/funcionarios?pagina=${ultima}`, 20));
    relatar(
      'node.lista.buscaNome',
      await medirNode('GET', `/funcionarios?busca=${encodeURIComponent('func 1234')}`, 20),
    );
    relatar('node.lista.buscaCodigo', await medirNode('GET', '/funcionarios?busca=0000004321', 20));
    relatar(
      'node.lista.statusDepartamento',
      await medirNode(
        'GET',
        `/funcionarios?situacao=afastado&departamento=${await numero(`SELECT MIN(id) FROM rh_departments WHERE name LIKE '${PRE}%'`)}`,
        20,
      ),
    );
    relatar('node.csv.10000', await medirNode('GET', '/funcionarios/exportar.csv', 3));
    relatar('php.lista.p1', await medirPhp('index.php?m=rh&page=employees', 10));
    relatar('php.lista.ultima', await medirPhp(`index.php?m=rh&page=employees&p=${ultima}`, 10));
    relatar(
      'php.lista.buscaNome',
      await medirPhp(`index.php?m=rh&page=employees&search=${encodeURIComponent('func 1234')}`, 10),
    );
    relatar('php.csv.10000', await medirPhp('index.php?m=rh&page=employees&action=export', 3));
  }, 900_000);

  it('ficha e impressão do funcionário pesado (Node e PHP)', async () => {
    relatar('node.ficha.pesado', await medirNode('GET', `/funcionarios/${pesado}`, 10));
    relatar('node.impressao.pesado', await medirNode('GET', `/funcionarios/${pesado}/impressao`, 5));
    relatar('php.ficha.pesado', await medirPhp(`index.php?m=rh&page=employees&action=show&id=${pesado}`, 5));
    relatar(
      'php.impressao.pesado',
      await medirPhp(`index.php?m=rh&page=employees&action=print&id=${pesado}`, 5),
    );
  }, 600_000);

  it('acessos: visão geral, prévia e confirmação do reenvio (800 contas)', async () => {
    relatar('node.acessos.visao', await medirNode('GET', '/config/acessos', 5));
    relatar('node.reenvio.previaTodos', await medirNode('GET', '/config/acessos/reenvio?escopo=todos', 5));
    relatar('php.acessos.visao', await medirPhp('index.php?m=admin&a=module&slug=rh&tab=access', 3));
    relatar(
      'php.reenvio.previaTodos',
      await medirPhp('index.php?m=admin&a=module&slug=rh&tab=access&action=reenvio&escopo=todos', 3),
    );
    const previa = (await node('GET', '/config/acessos/reenvio?escopo=todos')).json<{
      seraoRedefinidas: unknown[];
    }>();
    const esperado = previa.seraoRedefinidas.length;
    // A visão do evento: enquanto o reenvio roda, a lista continua respondendo?
    const atrasos: number[] = [];
    let rodando = true;
    const sonda = (async () => {
      while (rodando) {
        const a = performance.now();
        await node('GET', '/funcionarios');
        atrasos.push(performance.now() - a);
        await new Promise((r) => setTimeout(r, 500));
      }
    })();
    const r = await medirUmaVez('POST', '/config/acessos/reenvio', {
      escopo: 'todos',
      confirmacao: 'REENVIAR',
      esperado: String(esperado),
    });
    rodando = false;
    await sonda;
    expect(r.status, r.corpo.body).toBe(200);
    relatar('node.reenvio.confirmar', {
      contas: esperado,
      ms: r.ms,
      msPorConta: Math.round((r.ms / Math.max(1, esperado)) * 10) / 10,
      consultas: r.consultas,
      picoRssMb: r.picoRssMb,
      listaDuranteP50Ms: percentil(atrasos, 50),
      listaDuranteMaxMs: percentil(atrasos, 100),
    });
  }, 1_800_000);

  it('criar acessos para todos sem login (os do CPF válido)', async () => {
    // Só os sem conta de CPF válido ficam ativos; os outros sem conta saem por um instante.
    await exec(
      `CREATE TEMPORARY TABLE IF NOT EXISTS rhmed_status AS SELECT id, status FROM rh_employees WHERE full_name LIKE '${PRE}%'`,
    );
    await exec(
      `UPDATE rh_employees SET status = 'desligado' WHERE full_name LIKE '${PRE}%' AND id NOT IN (SELECT employee_id FROM rh_user_profile WHERE employee_id IS NOT NULL)`,
    );
    await exec(
      `UPDATE rh_employees SET status = 'ativo' WHERE full_name LIKE '${PRE}%' AND cpf IN (${CPFS_VALIDOS.map((c) => `'${c}'`).join(',')})
         AND id NOT IN (SELECT employee_id FROM rh_user_profile WHERE employee_id IS NOT NULL)`,
    );
    const semConta = await numero(
      `SELECT COUNT(*) FROM rh_employees WHERE status = 'ativo' AND id NOT IN (SELECT employee_id FROM rh_user_profile WHERE employee_id IS NOT NULL)`,
    );
    const r = await medirUmaVez('POST', '/config/acessos/criar-todos', {});
    expect(r.status, r.corpo.body).toBe(200);
    relatar('node.criarTodos', {
      semConta,
      ms: r.ms,
      msPorConta: Math.round((r.ms / Math.max(1, semConta)) * 10) / 10,
      consultas: r.consultas,
      picoRssMb: r.picoRssMb,
      criados: r.corpo.json<{ resultado: { criados: number } }>().resultado.criados,
    });
  }, 1_800_000);

  it('rotina: rh-rotina no Node e o cron do PHP', async () => {
    await definirSettings(db(), { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const compilado = existsSync(resolve(import.meta.dirname, '../../dist/tarefas.js'));
    const env = { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') };
    const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA, env, { compilado });
    expect(r.codigo, r.saida).toBe(0);
    relatar('node.rotina', {
      compilado,
      ms: Math.round(r.ms),
      picoMb: compilado ? Math.round((r.picoKiB / 1024) * 10) / 10 : null,
      notificacoesRestantes: await numero(`SELECT COUNT(*) FROM notifications WHERE module = 'rh'`),
    });
    // O mesmo volume de novo para o PHP.
    const admin = await numero(`SELECT id FROM users WHERE username = '${LOGIN}'`);
    await exec(`INSERT INTO notifications (user_id, module, type, title, message, link, read_at, created_at)
                SELECT ${admin}, 'rh', 'info', 'Aviso fictício', 'Texto fictício', 'index.php?m=rh',
                       NOW() - INTERVAL 400 DAY, NOW() - INTERVAL 400 DAY FROM ${sequencia(30_000)} q`);
    await exec(
      `INSERT INTO rh_public_submissions (ip_address, submitted_at) SELECT '192.0.2.10', NOW() - INTERVAL 40 DAY FROM ${sequencia(5000)} q`,
    );
    const velho = new Date(Date.now() - 3 * 86_400_000);
    for (let i = 0; i < 3000; i++) {
      const arq = join(pasta, 'storage', 'uploads', 'rh', 'documents', `orfao_rhmed_${i}.pdf`);
      writeFileSync(arq, '%PDF-1.4\n');
      utimesSync(arq, velho, velho);
    }
    await definirSettings(db(), { [Nucleo.CHAVE_EXECUTOR]: 'php' });
    const config = join(pasta, 'config.php');
    writeFileSync(
      config,
      `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};\nreturn $c;\n`,
    );
    const prepend = join(pasta, 'rh-uploads.php');
    writeFileSync(
      prepend,
      `<?php define('RH_UPLOADS_PATH', ${JSON.stringify(join(pasta, 'uploads', 'rh'))});\n`,
    );
    const a = performance.now();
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
        env: { ...process.env, UNIFICAR_CONFIG: config, UNIFICAR_DB_NAME: COPIA },
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    relatar('php.cron', {
      ms: Math.round(performance.now() - a),
      notificacoesRestantes: await numero(
        `SELECT COUNT(*) FROM notifications WHERE module = 'rh' AND read_at IS NOT NULL`,
      ),
    });
  }, 900_000);
});
