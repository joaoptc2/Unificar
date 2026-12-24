/**
 * MEDIÇÕES da Manutenção (parte b) com volume realista
 * (docs/porte-manutencao.md §18.16, etapa Integrar 7b) — não rodam no
 * `pnpm test`: só com MEDIR_MANUTENCAO=1.
 *
 *   MEDIR_MANUTENCAO=1 MEDIR_MANUTENCAO_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     [MAN_PHP_PORTA=<porta>] npx vitest run test/integracao/manutencao-medicoes-b.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim), com dados fictícios
 * ("MANMEDB ..."): 30 setores, 5 000 equipamentos, 100 000 OS em três anos,
 * 3 000 planos preventivos (um terço no mês corrente, um terço vencido),
 * 20 000 calibrações (quatro por equipamento, ~800 vencendo no mês), 20 000
 * peças (10% no mínimo) com 50 000 movimentações, 200 técnicos, 50 roteiros e
 * 50 000 execuções de limpeza num ano, 20 rotas e 20 000 inspeções. Mede, no
 * app novo (fastify.inject no mesmo processo) e, onde o gesto existe igual, no
 * PHP vivo (php -S com o memory_limit e o max_execution_time da produção):
 *
 *  - Painel, Indicadores, Mapa de Calor (30 e 365 dias), ANVISA;
 *  - Calendário do mês (~2 000 eventos) e a lista de preventivas (3 000);
 *  - Calibração: a lista inteira (sem paginação, como o PHP), o filtro de
 *    vencidas, o CSV e a impressão no teto (20 000) e a recusa acima dele;
 *  - Estoque (primeira e última página, busca, saldo baixo), Técnicos;
 *  - Limpeza e Inspeções (as 200 mais recentes) e o CSV da limpeza;
 *  - a rotina inteira (passos 0 a 5) numa rodada de recuperação de atraso,
 *    no Node e no cron do PHP, sobre o mesmo estado.
 *
 * Do app novo: tempo (p50, p95, máximo), consultas ao banco por pedido
 * (contadas nas conexões do mysql2 deste processo), o pico de memória do
 * processo durante UM pedido (RSS e heap acima do que estava vivo depois de
 * uma coleta) e o tamanho da resposta; da rotina, o tempo e o pico (VmHWM) do
 * processo do comando. Do PHP: o tempo visto pelo cliente e, por um
 * auto_prepend_file só deste teste, o tempo e o pico de memória do próprio
 * pedido e se ele estourou o memory_limit.
 *
 * O resultado sai num JSON por medição (`MEDICAO {...}` e uma linha no arquivo
 * de MEDIR_MANUTENCAO_SAIDA), só com números.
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
import { manEquipment, type Banco } from '@unificar/db';
import { Manutencao, Nucleo } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo } from '../apoio/intranet';
import { pastasDeTeste } from '../apoio/manutencao';
import {
  apagarBanco,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const MEDIR = process.env.MEDIR_MANUTENCAO === '1';
const COPIA = nomeDaCopia('med_manb');
const PRE = 'MANMEDB ';
const LOGIN = 'man7bmed_gestor';
const SENHA = 'Senha@Ficticia1';
const MAN = `${API}/manutencao`;
const N_SETORES = 30;
const N_EQ = 5_000;
const N_OS = 100_000;
const N_PLANOS = 3_000;
const N_CALIB = 20_000;
const N_PECAS = 20_000;
const N_MOV = 50_000;
const N_TECNICOS = 200;
const N_ROTEIROS = 50;
const N_LIMPEZAS = 50_000;
const N_ROTAS = 20;
const N_INSPECOES = 20_000;

let amb: AmbienteTeste;
let sessao: Sessao;
let php: ServidorPhp | null = null;
let cliente: ClientePhp;
let pasta = '';
let saidaPhp = '';
let pastas: ReturnType<typeof pastasDeTeste>;

// ---------------------------------------------------------------------------
// Apoio (o mesmo medidor da parte a, manutencao-medicoes.test.ts)
// ---------------------------------------------------------------------------

function relatar(nome: string, dados: Record<string, unknown>): void {
  const linha = JSON.stringify({ medicao: nome, ...dados });
  console.log(`MEDICAO ${linha}`);
  if (process.env.MEDIR_MANUTENCAO_SAIDA) appendFileSync(process.env.MEDIR_MANUTENCAO_SAIDA, `${linha}\n`);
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

/** Conta as consultas deste processo (query e execute das conexões do mysql2). */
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

/** Pico de RSS e de heap durante `fn` (amostras a cada 2 ms), acima do que estava vivo antes. */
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
  return amb.app.inject({ method: 'GET', url: `${MAN}${caminho}`, ...comSessao(sessao) });
}

/** N pedidos em sequência (tempo, consultas por pedido, bytes) e mais um sozinho, para o pico de memória. */
async function medirNode(caminho: string, n: number, status = 200): Promise<Record<string, unknown>> {
  for (let i = 0; i < 2; i++) expect((await node(caminho)).statusCode, caminho).toBe(status);
  const tempos: number[] = [];
  let bytes = 0;
  const c0 = consultas;
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const res = await node(caminho);
    tempos.push(performance.now() - a);
    expect(res.statusCode, caminho).toBe(status);
    bytes = res.rawPayload.length;
  }
  const feitas = consultas - c0;
  const { r: unico, picoRssMb, picoHeapMb } = await comPico(() => node(caminho));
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

function linhasPhp(desde: number): { ms: number; picoMb: number; picoRealMb: number; estourou: boolean }[] {
  if (!existsSync(saidaPhp)) return [];
  return readFileSync(saidaPhp, 'utf8')
    .slice(desde)
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as never);
}
const tamanhoPhp = () => (existsSync(saidaPhp) ? readFileSync(saidaPhp, 'utf8').length : 0);

/** N pedidos GET no PHP: o tempo do cliente e o tempo e o pico que o próprio pedido mediu. */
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
    picoRealMb: doServidor.length ? Math.max(...doServidor.map((l) => l.picoRealMb)) : null,
    estourouMemoria: doServidor.some((l) => l.estourou),
    kbResposta: Math.round(bytes / 102.4) / 10,
  };
}

const db = () => amb.deps.banco.db;
async function executar(consulta: string): Promise<void> {
  await db().execute(sql.raw(consulta));
}
async function numero(consulta: string): Promise<number> {
  const r = (await db().execute(sql.raw(consulta))) as unknown as [Record<string, unknown>[]];
  return Number(Object.values(r[0][0]!)[0]);
}
const P = 'index.php?m=manutencao&page=';

// ---------------------------------------------------------------------------
// Preparação: cópia do banco, volume, conta, PHP
// ---------------------------------------------------------------------------

beforeAll(async () => {
  if (!MEDIR) return;
  copiarBanco(COPIA);
  pastas = pastasDeTeste();
  amb = await montarAmbiente({
    extra: { DB_NAME: COPIA, UPLOADS_DIR: pastas.uploads, STORAGE_DIR: pastas.storage },
  });
  await definirModuloAtivo(db(), 'manutencao', true);
  await criarUsuario(db(), {
    username: LOGIN,
    email: `${LOGIN}@example.com`,
    hash: await gerarHashSenha(SENHA),
    admin: true,
  });

  await executar(
    `INSERT INTO man_sectors (hospital_id, name, status) SELECT 1, CONCAT('${PRE}setor ', s), 'active' FROM ${sequencia(N_SETORES)} q`,
  );
  await executar(
    `INSERT INTO man_equipment_categories (hospital_id, name) SELECT 1, CONCAT('${PRE}categoria ', s) FROM ${sequencia(20)} q`,
  );
  const setor0 = await numero(`SELECT MIN(id) FROM man_sectors WHERE name LIKE '${PRE}%'`);
  const cat0 = await numero(`SELECT MIN(id) FROM man_equipment_categories WHERE name LIKE '${PRE}%'`);

  // 5 000 equipamentos, todos com código (a rotina não tem códigos a dar).
  const crit = ['low', 'medium', 'high', 'critical'] as const;
  const stat = ['active', 'active', 'active', 'active', 'maintenance', 'broken'] as const;
  for (let i = 0; i < N_EQ; i += 1000) {
    await db()
      .insert(manEquipment)
      .values(
        Array.from({ length: 1000 }, (_, k) => {
          const s = i + k;
          return {
            hospitalId: 1,
            sectorId: setor0 + (s % N_SETORES),
            categoryId: cat0 + (s % 20),
            code: `MB-${s}`,
            assetCode: Manutencao.comDigitoVerificador(String(40_000_000_000 + s)),
            name: `${PRE}eq ${s}`,
            manufacturer: 'Fabricante fictício',
            model: `Modelo ${s % 13}`,
            serialNumber: `SN-MB-${s}`,
            criticality: crit[s % 4]!,
            status: stat[s % 6]!,
          };
        }),
      );
  }
  const eq0 = await numero(`SELECT MIN(id) FROM man_equipment WHERE name LIKE '${PRE}%'`);

  // 100 000 OS em três anos (as concluídas com tempo parado, horas e custo).
  await executar(`INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title,
               description, solution, scheduled_date, started_at, completed_at, downtime_start, downtime_end,
               labor_hours, labor_cost_per_hour, cost, created_at)
             SELECT 1, ${eq0} + (x.s % ${N_EQ}), CONCAT('OS-MB-', LPAD(x.s, 6, '0')),
                    ELT(1 + x.s % 5, 'preventive', 'corrective', 'predictive', 'calibration', 'inspection'),
                    ELT(1 + x.s % 4, 'low', 'medium', 'high', 'critical'),
                    ELT(1 + x.s % 6, 'open', 'in_progress', 'waiting_part', 'completed', 'completed', 'cancelled'),
                    CONCAT('${PRE}chamado ', x.s), 'Defeito fictício.',
                    IF(x.s % 6 IN (3, 4), 'Solução fictícia.', NULL),
                    DATE(x.c), IF(x.s % 6 >= 1, x.c + INTERVAL 2 HOUR, NULL),
                    IF(x.s % 6 IN (3, 4), x.c + INTERVAL (2 + x.s % 70) HOUR, NULL),
                    IF(x.s % 6 IN (3, 4), x.c, NULL), IF(x.s % 6 IN (3, 4), x.c + INTERVAL (1 + x.s % 48) HOUR, NULL),
                    IF(x.s % 6 IN (3, 4), 1 + x.s % 6, NULL), IF(x.s % 6 IN (3, 4), 80, NULL),
                    IF(x.s % 6 IN (3, 4), 50 + x.s % 900, 0), x.c
               FROM (SELECT s, NOW() - INTERVAL (s % 1095) DAY - INTERVAL (s % 23) HOUR AS c FROM ${sequencia(N_OS)} q) x`);

  // 3 000 planos: um terço no mês corrente, um terço vencido (até 60 dias), o resto adiante; 10% inativos.
  await executar(`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, description, frequency, next_date, status)
             SELECT 1, IF(s % 10 = 9, NULL, ${eq0} + (s % ${N_EQ})), CONCAT('${PRE}plano ', s), 'Plano fictício.',
                    ELT(1 + s % 7, 'daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'semiannual', 'annual'),
                    CASE s % 3
                      WHEN 0 THEN DATE_FORMAT(CURDATE(), '%Y-%m-01') + INTERVAL (s % 28) DAY
                      WHEN 1 THEN CURDATE() - INTERVAL (1 + s % 60) DAY
                      ELSE CURDATE() + INTERVAL (40 + s % 300) DAY END,
                    IF(s % 10 = 7, 'inactive', 'active')
               FROM ${sequencia(N_PLANOS)} q`);

  // 20 000 calibrações: quatro por equipamento, a próxima entre -365 e +365 dias.
  await executar(`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date,
               responsible_body, responsible_person, result, observations, cost)
             SELECT 1, ${eq0} + (s % ${N_EQ}), CURDATE() - INTERVAL (365 + s % 365) DAY + INTERVAL (s DIV ${N_EQ}) * 90 DAY,
                    CURDATE() - INTERVAL 365 DAY + INTERVAL (s * 7919 % 731) DAY,
                    'Laboratório fictício', 'Responsável fictício',
                    ELT(1 + s % 3, 'conforme', 'nao_conforme', 'conforme_com_ressalvas'), 'Observação fictícia.',
                    100 + s % 900
               FROM ${sequencia(N_CALIB)} q`);

  // 20 000 peças (10% no mínimo ou abaixo) e 50 000 movimentações.
  await executar(`INSERT INTO man_parts (hospital_id, code, name, unit, quantity, min_quantity, unit_cost, supplier, location, status)
             SELECT 1, CONCAT('MBP-', s), CONCAT('${PRE}peça ', s), 'un', IF(s % 10 = 0, s % 3, 100 + s % 50), 5,
                    10 + s % 50, 'Fornecedor fictício', CONCAT('Prateleira ', s % 40), IF(s % 50 = 49, 'inactive', 'active')
               FROM ${sequencia(N_PECAS)} q`);
  const peca0 = await numero(`SELECT MIN(id) FROM man_parts WHERE name LIKE '${PRE}%'`);
  await executar(`INSERT INTO man_stock_movements (hospital_id, part_id, type, quantity, reason, created_at)
             SELECT 1, ${peca0} + (s % ${N_PECAS}), ELT(1 + s % 3, 'entry', 'exit', 'adjustment'), 1 + s % 9,
                    'Movimento fictício', NOW() - INTERVAL (s % 700) DAY
               FROM ${sequencia(N_MOV)} q`);

  await executar(`INSERT INTO man_technicians (hospital_id, name, specialty, phone, email, status)
             SELECT 1, CONCAT('${PRE}técnico ', s), 'Elétrica', '(00) 0000-0000', CONCAT('tecnico', s, '@example.com'),
                    ELT(1 + s % 4, 'available', 'busy', 'off', 'inactive')
               FROM ${sequencia(N_TECNICOS)} q`);

  // 50 roteiros e 50 000 execuções de limpeza num ano (~4 000 nos últimos 30 dias).
  await executar(`INSERT INTO man_cleaning_schedules (hospital_id, sector_id, title, type, frequency, checklist_items, status)
             SELECT 1, ${setor0} + (s % ${N_SETORES}), CONCAT('${PRE}roteiro ', s),
                    ELT(1 + s % 3, 'concurrent', 'terminal', 'preparatory'), 'daily',
                    '["Piso","Bancada","Lixeira","Maçanetas","Janela"]', 'active'
               FROM ${sequencia(N_ROTEIROS)} q`);
  const rot0 = await numero(`SELECT MIN(id) FROM man_cleaning_schedules WHERE title LIKE '${PRE}%'`);
  await executar(`INSERT INTO man_cleaning_executions (hospital_id, schedule_id, sector_id, type, executed_by_name,
               executed_at, checked_items, compliance_pct, observation)
             SELECT 1, ${rot0} + (s % ${N_ROTEIROS}), ${setor0} + (s % ${N_SETORES}),
                    ELT(1 + s % 3, 'concurrent', 'terminal', 'preparatory'), CONCAT('${PRE}executor ', s % 40),
                    NOW() - INTERVAL (s * 10) MINUTE,
                    ELT(1 + s % 3, '[1,1,1,1,1]', '[1,0,1,1,0]', '[1,1,0,1,1]'), ELT(1 + s % 3, 100, 60, 80), NULL
               FROM ${sequencia(N_LIMPEZAS)} q`);

  // 20 rotas e 20 000 inspeções num ano.
  await executar(`INSERT INTO man_inspection_routes (hospital_id, title, locations, status)
             SELECT 1, CONCAT('${PRE}rota ', s), '["Casa de máquinas","Subestação","Telhado"]', 'active'
               FROM ${sequencia(N_ROTAS)} q`);
  const rota0 = await numero(`SELECT MIN(id) FROM man_inspection_routes WHERE title LIKE '${PRE}%'`);
  await executar(`INSERT INTO man_inspection_executions (hospital_id, route_id, executed_by_name, results, created_at)
             SELECT 1, ${rota0} + (s % ${N_ROTAS}), CONCAT('${PRE}inspetor ', s % 30),
                    '[{"location":"Casa de máquinas","status":"ok","observation":""},{"location":"Subestação","status":"problem","observation":"Ruído"},{"location":"Telhado","status":"ok","observation":""}]',
                    NOW() - INTERVAL (s * 26 % 525600) MINUTE
               FROM ${sequencia(N_INSPECOES)} q`);

  await instalarContador(amb.deps.banco);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, LOGIN, SENHA)).sessao!;

  // O PHP com os limites da produção e o medidor de cada pedido.
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-manb-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  saidaPhp = join(pasta, 'pedidos.jsonl');
  writeFileSync(
    join(pasta, 'medir.php'),
    `<?php
$GLOBALS['__medir_t0'] = hrtime(true);
memory_reset_peak_usage();
register_shutdown_function(static function (): void {
    $arquivo = getenv('MAN_MEDIR_SAIDA');
    if (!$arquivo) { return; }
    $erro = error_get_last();
    file_put_contents($arquivo, json_encode([
        'ms' => round((hrtime(true) - $GLOBALS['__medir_t0']) / 1e6, 1),
        'picoMb' => round(memory_get_peak_usage() / 1048576, 1),
        'picoRealMb' => round(memory_get_peak_usage(true) / 1048576, 1),
        'estourou' => $erro !== null && str_contains((string) $erro['message'], 'Allowed memory size'),
    ]) . "\\n", FILE_APPEND | LOCK_EX);
});
`,
  );
  writeFileSync(
    join(pasta, 'zz-medicoes.ini'),
    `auto_prepend_file=${join(pasta, 'medir.php')}\nmemory_limit=256M\nmax_execution_time=120\n`,
  );
  const porta = Number(process.env.MAN_PHP_PORTA ?? '') || undefined;
  php = await ServidorPhp.iniciar(
    COPIA,
    { PHP_INI_SCAN_DIR: `:${pasta}`, MAN_MEDIR_SAIDA: saidaPhp },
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
  pastas?.apagar();
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Medições
// ---------------------------------------------------------------------------

describe.runIf(MEDIR)('medições da Manutenção (parte b)', () => {
  it('volume', async () => {
    relatar('b.volume', {
      equipamentos: await numero(`SELECT COUNT(*) FROM man_equipment WHERE name LIKE '${PRE}%'`),
      os: await numero('SELECT COUNT(*) FROM man_service_orders WHERE hospital_id = 1'),
      planos: await numero('SELECT COUNT(*) FROM man_maintenance_plans'),
      planosVencidos: await numero(
        "SELECT COUNT(*) FROM man_maintenance_plans WHERE status = 'active' AND next_date < CURDATE()",
      ),
      calibracoes: await numero('SELECT COUNT(*) FROM man_equipment_calibrations'),
      eventosNoMes: await numero(
        `SELECT (SELECT COUNT(*) FROM man_maintenance_plans WHERE status = 'active'
                   AND next_date BETWEEN DATE_FORMAT(CURDATE(), '%Y-%m-01') AND LAST_DAY(CURDATE()))
              + (SELECT COUNT(*) FROM man_equipment_calibrations
                   WHERE next_date BETWEEN DATE_FORMAT(CURDATE(), '%Y-%m-01') AND LAST_DAY(CURDATE()))`,
      ),
      pecas: await numero('SELECT COUNT(*) FROM man_parts'),
      pecasNoMinimo: await numero(
        "SELECT COUNT(*) FROM man_parts WHERE status = 'active' AND quantity <= min_quantity",
      ),
      movimentacoes: await numero('SELECT COUNT(*) FROM man_stock_movements'),
      limpezas: await numero('SELECT COUNT(*) FROM man_cleaning_executions'),
      limpezas30Dias: await numero(
        'SELECT COUNT(*) FROM man_cleaning_executions WHERE executed_at >= NOW() - INTERVAL 30 DAY',
      ),
      inspecoes: await numero('SELECT COUNT(*) FROM man_inspection_executions'),
    });
  });

  it('Painel, Indicadores, Mapa de Calor e ANVISA (Node e PHP)', async () => {
    relatar('b.node.painel', await medirNode('/painel', 10));
    relatar('b.node.indicadores', await medirNode('/indicadores', 10));
    relatar('b.node.mapa30', await medirNode('/mapa-de-calor', 10));
    relatar('b.node.mapa365', await medirNode('/mapa-de-calor?periodo=365', 10));
    relatar('b.node.anvisa', await medirNode('/anvisa', 10));
    relatar('b.php.painel', await medirPhp(`${P}dashboard`, 5));
    relatar('b.php.indicadores', await medirPhp(`${P}indicators`, 5));
    relatar('b.php.mapa30', await medirPhp(`${P}heatmap`, 5));
    relatar('b.php.mapa365', await medirPhp(`${P}heatmap&period=365`, 5));
    relatar('b.php.anvisa', await medirPhp(`${P}anvisa-report`, 5));
  }, 900_000);

  it('Calendário do mês e lista de preventivas (Node e PHP)', async () => {
    relatar('b.node.calendario', await medirNode('/calendario', 10));
    relatar('b.node.preventivas', await medirNode('/preventivas', 10));
    relatar('b.php.calendario', await medirPhp(`${P}calendar`, 5));
    relatar('b.php.preventivas', await medirPhp(`${P}maintenance`, 5));
  }, 600_000);

  it('Calibração: lista inteira, vencidas, CSV e impressão no teto e acima dele (Node e PHP)', async () => {
    relatar('b.node.calibracoes', await medirNode('/calibracoes', 5));
    relatar('b.node.calibracoes.vencidas', await medirNode('/calibracoes?status=overdue', 5));
    relatar('b.node.calibracoes.csv20000', await medirNode('/calibracoes/csv', 3));
    relatar('b.node.calibracoes.impressao20000', await medirNode('/calibracoes/impressao', 3));
    relatar('b.php.calibracoes', await medirPhp(`${P}calibration`, 3));
    relatar('b.php.calibracoes.csv20000', await medirPhp(`${P}export&type=calibrations&format=csv`, 3));
    const eq0 = await numero(`SELECT MIN(id) FROM man_equipment WHERE name LIKE '${PRE}%'`);
    await executar(`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date)
                    VALUES (1, ${eq0}, CURDATE(), CURDATE() + INTERVAL 1 YEAR)`);
    relatar('b.node.calibracoes.csvAcimaDoTeto', await medirNode('/calibracoes/csv', 5, 413));
    relatar('b.php.calibracoes.csv20001', await medirPhp(`${P}export&type=calibrations&format=csv`, 3));
    await executar(
      `DELETE FROM man_equipment_calibrations WHERE id = (SELECT m FROM (SELECT MAX(id) m FROM man_equipment_calibrations) x)`,
    );
  }, 900_000);

  it('Estoque e Técnicos (Node e PHP)', async () => {
    const ultima = Math.ceil(N_PECAS / Manutencao.LIMITES_MANUTENCAO.porPagina);
    const peca = await numero(`SELECT MIN(id) FROM man_parts WHERE name LIKE '${PRE}%'`);
    relatar('b.node.estoque.p1', await medirNode('/estoque', 20));
    relatar('b.node.estoque.ultima', await medirNode(`/estoque?pagina=${ultima}`, 20));
    relatar('b.node.estoque.busca', await medirNode(`/estoque?busca=${encodeURIComponent('peça 1234')}`, 20));
    relatar('b.node.estoque.saldoBaixo', await medirNode('/estoque?saldo=low', 20));
    relatar('b.node.estoque.detalhe', await medirNode(`/estoque/${peca}`, 20));
    relatar('b.node.tecnicos', await medirNode('/tecnicos', 20));
    relatar('b.php.estoque.p1', await medirPhp(`${P}stock`, 5));
    relatar('b.php.estoque.ultima', await medirPhp(`${P}stock&pg=${ultima}`, 5));
    relatar('b.php.estoque.saldoBaixo', await medirPhp(`${P}stock&filter_stock=low`, 5));
    relatar('b.php.estoque.detalhe', await medirPhp(`${P}stock&action=edit&id=${peca}`, 5));
    relatar('b.php.tecnicos', await medirPhp(`${P}technicians`, 5));
  }, 900_000);

  it('Limpeza e Inspeções (as 200 mais recentes) e o CSV da limpeza (Node e PHP)', async () => {
    relatar('b.node.limpeza', await medirNode('/limpeza/execucoes', 10));
    relatar('b.node.inspecoes', await medirNode('/inspecoes', 10));
    const r = await node('/limpeza/csv');
    relatar('b.node.limpeza.csv.status', { status: r.statusCode });
    relatar('b.node.limpeza.csv', await medirNode('/limpeza/csv', 3, r.statusCode));
    relatar('b.php.limpeza', await medirPhp(`${P}cleaning`, 5));
    relatar('b.php.inspecoes', await medirPhp(`${P}inspections`, 5));
    relatar('b.php.limpeza.csv', await medirPhp(`${P}export&type=cleaning&format=csv`, 3));
  }, 900_000);

  it('rotina inteira (passos 0 a 5) numa recuperação de atraso, no Node e no cron do PHP', async () => {
    // O mesmo estado de partida para os dois: guarda os planos, a última OS,
    // a última notificação e o último e-mail, e volta a eles entre as rodadas.
    await executar('DROP TABLE IF EXISTS med_planos_b');
    await executar(
      'CREATE TABLE med_planos_b AS SELECT id, next_date, last_executed FROM man_maintenance_plans',
    );
    const os0 = await numero('SELECT COALESCE(MAX(id), 0) FROM man_service_orders');
    const av0 = await numero('SELECT COALESCE(MAX(id), 0) FROM notifications');
    const fila0 = await numero('SELECT COALESCE(MAX(id), 0) FROM mail_queue');
    const vencidos = await numero(
      "SELECT COUNT(*) FROM man_maintenance_plans WHERE status = 'active' AND next_date <= CURDATE()",
    );
    const voltar = async () => {
      await executar(`UPDATE man_maintenance_plans p JOIN med_planos_b s ON s.id = p.id
                        SET p.next_date = s.next_date, p.last_executed = s.last_executed`);
      await executar(`DELETE FROM man_os_history WHERE os_id > ${os0}`);
      await executar(`DELETE FROM man_service_orders WHERE id > ${os0}`);
      await executar(`DELETE FROM notifications WHERE id > ${av0}`);
      await executar(`DELETE FROM mail_queue WHERE id > ${fila0}`);
    };

    await definirSettings(db(), { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const compilado = existsSync(resolve(import.meta.dirname, '../../dist/tarefas.js'));
    const base = await rodarComandoDasTarefas(['manutencao-rotina', '--simular'], COPIA, {}, { compilado });
    relatar('b.node.rotina.simular', {
      ms: Math.round(base.ms),
      picoMb: compilado ? Math.round((base.picoKiB / 1024) * 10) / 10 : null,
    });
    const r = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA, {}, { compilado });
    expect(r.codigo, r.saida).toBe(0);
    // Contadas, não pelo MAX(id): o AUTO_INCREMENT pula ids (o INSERT ... SELECT da carga reserva em potências de 2).
    const contarOs = () => numero(`SELECT COUNT(*) FROM man_service_orders WHERE id > ${os0}`);
    const osNode = await contarOs();
    relatar('b.node.rotina', {
      compilado,
      planosVencidos: vencidos,
      ms: Math.round(r.ms),
      picoMb: compilado ? Math.round((r.picoKiB / 1024) * 10) / 10 : null,
      os: osNode,
      avisos: await numero(`SELECT COUNT(*) FROM notifications WHERE id > ${av0}`),
      emails: await numero(`SELECT COUNT(*) FROM mail_queue WHERE id > ${fila0}`),
    });
    const r2 = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA, {}, { compilado });
    expect(r2.codigo, r2.saida).toBe(0);
    relatar('b.node.rotina.seguinte', {
      ms: Math.round(r2.ms),
      picoMb: compilado ? Math.round((r2.picoKiB / 1024) * 10) / 10 : null,
      osNovas: (await contarOs()) - osNode,
    });

    // O mesmo no cron do PHP (CLI, com o memory_limit da produção), do mesmo estado.
    await voltar();
    await definirSettings(db(), { [Nucleo.CHAVE_EXECUTOR]: 'php' });
    const config = join(pasta, 'config.php');
    writeFileSync(
      config,
      `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};\nreturn $c;\n`,
    );
    const a = performance.now();
    execFileSync(
      process.env.PHP_BIN ?? 'php',
      [
        '-d',
        'memory_limit=256M',
        '-d',
        'sendmail_path=/bin/true',
        join(RAIZ, 'cron.php'),
        '--module=manutencao',
      ],
      {
        cwd: RAIZ,
        encoding: 'utf8',
        env: { ...process.env, UNIFICAR_CONFIG: config, UNIFICAR_DB_NAME: COPIA },
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    relatar('b.php.cron', {
      ms: Math.round(performance.now() - a),
      os: await contarOs(),
      avisos: await numero(`SELECT COUNT(*) FROM notifications WHERE id > ${av0}`),
      planosAindaVencidos: await numero(
        "SELECT COUNT(*) FROM man_maintenance_plans WHERE status = 'active' AND next_date <= CURDATE()",
      ),
    });
    await voltar();
    await executar('DROP TABLE IF EXISTS med_planos_b');
  }, 3_600_000);
});
