/**
 * MEDIÇÕES da Manutenção (parte a) com volume realista
 * (docs/porte-manutencao.md §16.6, etapa Integrar) — não rodam no
 * `pnpm test`: só com MEDIR_MANUTENCAO=1.
 *
 *   MEDIR_MANUTENCAO=1 MEDIR_MANUTENCAO_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     [MAN_PHP_PORTA=<porta>] npx vitest run test/integracao/manutencao-medicoes.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim): 25 000 equipamentos
 * fictícios ("MANMED ...", 20 000 com código e 5 000 sem), 50 setores, 30
 * categorias, 60 000 OS (20 000 da unidade 1, das quais 2 000 de um mesmo
 * equipamento, e 40 000 de outra unidade, para a tabela ter o tamanho de anos
 * de uso), 26 000 linhas de histórico e 4 000 peças usadas nas OS do
 * equipamento "pesado". Mede, no app novo (fastify.inject no mesmo processo)
 * e, onde o gesto existe igual, no PHP vivo (php -S com o memory_limit e o
 * max_execution_time da produção, deploy/vps/php-fpm/unificar.conf):
 *
 *  - lista de equipamentos (primeira e última página, busca, setor e
 *    criticidade) e de OS (primeira e última página, status, busca);
 *  - histórico do equipamento com 2 000 OS (custo, tempo parado, MTBF, linha
 *    do tempo, peças);
 *  - etiquetas de 500 equipamentos (o teto, MA54) e 501 pedidos (cortados em 500, como o PHP);
 *  - exportação CSV e impressão no teto (20 000 OS da unidade) e a recusa
 *    (413) com uma a mais;
 *  - busca global; o lote de códigos do botão (200) e a rotina (5 000), no
 *    Node e no cron do PHP.
 *
 * Do app novo: tempo (p50, p95, máximo), consultas ao banco por pedido
 * (contadas nas conexões do mysql2 deste processo), o pico de memória do
 * processo durante UM pedido (RSS e heap acima do que estava vivo depois de
 * uma coleta) e o tamanho da resposta; da rotina, o tempo e o pico (VmHWM)
 * do processo do comando. Do PHP: o tempo visto pelo cliente e, por um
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
const COPIA = nomeDaCopia('med_man');
const PRE = 'MANMED ';
const LOGIN = 'man7med_gestor';
const SENHA = 'Senha@Ficticia1';
const MAN = `${API}/manutencao`;
const N_COM_CODIGO = 20_000;
const N_SEM_CODIGO = 5_000;
const N_OS_UNIDADE = 20_000;
const N_OS_OUTRA = 40_000;
const N_OS_PESADO = 2_000;
const N_PECAS_PESADO = 4_000;

let amb: AmbienteTeste;
let sessao: Sessao;
let php: ServidorPhp | null = null;
let cliente: ClientePhp;
let pasta = '';
let saidaPhp = '';
let pastas: ReturnType<typeof pastasDeTeste>;
let pesado = 0;
let primeiroEq = 0;

// ---------------------------------------------------------------------------
// Apoio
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

type Metodo = 'GET' | 'POST';
function node(metodo: Metodo, caminho: string, corpo?: unknown) {
  return amb.app.inject({
    method: metodo,
    url: `${MAN}${caminho}`,
    ...comSessao(sessao),
    ...(corpo !== undefined ? { payload: corpo as object } : {}),
  });
}

/** N pedidos em sequência (tempo, consultas por pedido, bytes) e mais um sozinho, para o pico de memória. */
async function medirNode(
  metodo: Metodo,
  caminho: string,
  n: number,
  status = 200,
  corpo?: unknown,
): Promise<Record<string, unknown>> {
  for (let i = 0; i < 2; i++) expect((await node(metodo, caminho, corpo)).statusCode).toBe(status);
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
async function numero(consulta: string): Promise<number> {
  const r = (await db().execute(sql.raw(consulta))) as unknown as [Record<string, unknown>[]];
  return Number(Object.values(r[0][0]!)[0]);
}

/** Tira o código de `n` equipamentos (os primeiros com código): a fila da rotina e do lote. */
async function tirarCodigos(n: number): Promise<void> {
  await db().execute(
    sql.raw(`UPDATE man_equipment SET asset_code = NULL WHERE name LIKE '${PRE}%' AND asset_code IS NOT NULL
             ORDER BY id LIMIT ${n}`),
  );
}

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

  // Setores e categorias.
  await db().execute(
    sql.raw(
      `INSERT INTO man_sectors (hospital_id, name, status) SELECT 1, CONCAT('${PRE}setor ', s), 'active' FROM ${sequencia(50)} q`,
    ),
  );
  await db().execute(
    sql.raw(
      `INSERT INTO man_equipment_categories (hospital_id, name) SELECT 1, CONCAT('${PRE}categoria ', s) FROM ${sequencia(30)} q`,
    ),
  );
  const setor0 = await numero(`SELECT MIN(id) FROM man_sectors WHERE name LIKE '${PRE}%'`);
  const cat0 = await numero(`SELECT MIN(id) FROM man_equipment_categories WHERE name LIKE '${PRE}%'`);

  // 20 000 equipamentos com código (válido e único) e 5 000 sem.
  const crit = ['low', 'medium', 'high', 'critical'] as const;
  const stat = ['active', 'active', 'active', 'maintenance', 'broken', 'inactive'] as const;
  for (let i = 0; i < N_COM_CODIGO + N_SEM_CODIGO; i += 1000) {
    await db()
      .insert(manEquipment)
      .values(
        Array.from({ length: 1000 }, (_, k) => {
          const s = i + k;
          return {
            hospitalId: 1,
            sectorId: setor0 + (s % 50),
            categoryId: cat0 + (s % 30),
            code: `MM-${s}`,
            assetCode: s < N_COM_CODIGO ? Manutencao.comDigitoVerificador(String(30_000_000_000 + s)) : null,
            name: `${PRE}eq ${s}`,
            manufacturer: 'Fabricante fictício',
            model: `Modelo ${s % 17}`,
            serialNumber: `SN-MM-${s}`,
            criticality: crit[s % 4]!,
            status: stat[s % 6]!,
          };
        }),
      );
  }
  primeiroEq = await numero(`SELECT MIN(id) FROM man_equipment WHERE name LIKE '${PRE}%'`);
  pesado = primeiroEq;

  // 20 000 OS da unidade 1 (2 000 do equipamento pesado) e 40 000 de outra unidade.
  await db().execute(
    sql.raw(`INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title,
               description, solution, scheduled_date, started_at, completed_at, downtime_start, downtime_end, labor_hours, labor_cost_per_hour, cost, created_at)
             SELECT 1, IF(x.s < ${N_OS_PESADO}, ${pesado}, ${primeiroEq} + (x.s % ${N_COM_CODIGO})),
                    CONCAT('OS-MM-', LPAD(x.s, 6, '0')),
                    ELT(1 + x.s % 5, 'preventive', 'corrective', 'predictive', 'calibration', 'inspection'),
                    ELT(1 + x.s % 4, 'low', 'medium', 'high', 'critical'),
                    ELT(1 + x.s % 5, 'open', 'in_progress', 'waiting_part', 'completed', 'completed'),
                    CONCAT('${PRE}chamado ', x.s), 'Defeito fictício.', IF(x.s % 5 >= 3, 'Solução fictícia.', NULL),
                    DATE(x.c), IF(x.s % 5 >= 1, x.c + INTERVAL 2 HOUR, NULL),
                    IF(x.s % 5 >= 3, x.c + INTERVAL (2 + x.s % 70) HOUR, NULL),
                    IF(x.s % 5 >= 3, x.c, NULL), IF(x.s % 5 >= 3, x.c + INTERVAL (1 + x.s % 48) HOUR, NULL),
                    IF(x.s % 5 >= 3, 1 + x.s % 6, NULL), IF(x.s % 5 >= 3, 80, NULL),
                    IF(x.s % 5 >= 3, 50 + x.s % 900, NULL), x.c
               FROM (SELECT s, NOW() - INTERVAL (s % 1095) DAY - INTERVAL (s % 23) HOUR AS c FROM ${sequencia(N_OS_UNIDADE)} q) x`),
  );
  await db().execute(sql.raw(`INSERT IGNORE INTO man_hospitals (id, name) VALUES (2, '${PRE}unidade 2')`));
  await db().execute(
    sql.raw(`INSERT INTO man_service_orders (hospital_id, os_number, type, priority, status, title, created_at)
             SELECT 2, CONCAT('OS-MM2-', LPAD(s, 6, '0')), 'corrective', 'medium', 'completed', CONCAT('${PRE}outra ', s),
                    NOW() - INTERVAL (s % 1095) DAY
               FROM ${sequencia(N_OS_OUTRA)} q`),
  );
  const os0 = await numero(`SELECT MIN(id) FROM man_service_orders WHERE os_number LIKE 'OS-MM-%'`);
  await db().execute(
    sql.raw(`INSERT INTO man_os_history (os_id, user_id, user_name, action, details, created_at)
             SELECT id, NULL, 'Sistema', 'OS criada', 'Histórico fictício', created_at
               FROM man_service_orders WHERE os_number LIKE 'OS-MM-%'`),
  );
  await db().execute(
    sql.raw(`INSERT INTO man_os_history (os_id, user_id, user_name, action, details, created_at)
             SELECT ${os0} + (s % ${N_OS_PESADO}), NULL, 'Sistema', 'Status alterado', 'Para: Em Andamento', NOW() - INTERVAL s MINUTE
               FROM ${sequencia(3 * N_OS_PESADO)} q`),
  );
  await db().execute(
    sql.raw(`INSERT INTO man_parts (hospital_id, code, name, unit, quantity, min_quantity, unit_cost, status)
             SELECT 1, CONCAT('MMP-', s), CONCAT('${PRE}peça ', s), 'un', 1000, 5, 10 + s % 50, 'active' FROM ${sequencia(300)} q`),
  );
  const peca0 = await numero(`SELECT MIN(id) FROM man_parts WHERE name LIKE '${PRE}%'`);
  await db().execute(
    sql.raw(`INSERT INTO man_os_parts (os_id, part_id, quantity, unit_cost)
             SELECT ${os0} + (s % ${N_OS_PESADO}), ${peca0} + (s % 300), 1 + s % 3, 10 + s % 50
               FROM ${sequencia(N_PECAS_PESADO)} q`),
  );

  await instalarContador(amb.deps.banco);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, LOGIN, SENHA)).sessao!;

  // O PHP com os limites da produção e o medidor de cada pedido.
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-man-'));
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

describe.runIf(MEDIR)('medições da Manutenção (parte a)', () => {
  it('volume', async () => {
    relatar('volume', {
      equipamentos: await numero(`SELECT COUNT(*) FROM man_equipment WHERE name LIKE '${PRE}%'`),
      semCodigo: await numero(`SELECT COUNT(*) FROM man_equipment WHERE asset_code IS NULL`),
      osTabela: await numero('SELECT COUNT(*) FROM man_service_orders'),
      osUnidade: await numero('SELECT COUNT(*) FROM man_service_orders WHERE hospital_id = 1'),
      osDoPesado: await numero(`SELECT COUNT(*) FROM man_service_orders WHERE equipment_id = ${pesado}`),
      historico: await numero('SELECT COUNT(*) FROM man_os_history'),
      pecasNasOs: await numero('SELECT COUNT(*) FROM man_os_parts'),
    });
  });

  it('listas de equipamentos e de OS (Node e PHP)', async () => {
    const ultimaEq = Math.ceil((N_COM_CODIGO + N_SEM_CODIGO) / Manutencao.LIMITES_MANUTENCAO.porPagina);
    relatar('node.equipamentos.p1', await medirNode('GET', '/equipamentos', 20));
    relatar('node.equipamentos.ultima', await medirNode('GET', `/equipamentos?pagina=${ultimaEq}`, 20));
    relatar(
      'node.equipamentos.busca',
      await medirNode('GET', `/equipamentos?busca=${encodeURIComponent('eq 1234')}`, 20),
    );
    relatar(
      'node.equipamentos.setorCriticidade',
      await medirNode(
        'GET',
        `/equipamentos?setor=${await numero(`SELECT MIN(id) FROM man_sectors WHERE name LIKE '${PRE}%'`)}&criticidade=critical`,
        20,
      ),
    );
    const ultimaOs = Math.ceil(N_OS_UNIDADE / Manutencao.LIMITES_MANUTENCAO.porPagina);
    relatar('node.os.p1', await medirNode('GET', '/os', 20));
    relatar('node.os.ultima', await medirNode('GET', `/os?pagina=${ultimaOs}`, 20));
    relatar('node.os.status', await medirNode('GET', '/os?status=completed', 20));
    relatar('node.os.busca', await medirNode('GET', `/os?busca=${encodeURIComponent('chamado 1999')}`, 20));
    relatar('node.busca', await medirNode('GET', `/busca?q=${encodeURIComponent('MANMED eq 12')}`, 10));

    // PHP: a lista de equipamentos dá o código a quem não tem no GET (até 200
    // por pedido, DM6). Os 5 000 sem código são da rotina: aqui o primeiro
    // GET do PHP grava 200 e os outros também — mede-se como está.
    relatar('php.equipamentos.p1', await medirPhp('index.php?m=manutencao&page=equipment', 10));
    relatar('php.os.p1', await medirPhp('index.php?m=manutencao&page=service-orders', 10));
    relatar('php.os.ultima', await medirPhp(`index.php?m=manutencao&page=service-orders&pg=${ultimaOs}`, 10));
  }, 900_000);

  it('histórico do equipamento com 2 000 OS (Node e PHP)', async () => {
    relatar('node.historico.pesado', await medirNode('GET', `/equipamentos/${pesado}/historico`, 10));
    relatar(
      'php.historico.pesado',
      await medirPhp(`index.php?m=manutencao&page=equipment&action=history&id=${pesado}`, 5),
    );
  }, 600_000);

  it('etiquetas de 500 equipamentos (o teto) e 501 pedidos, cortados em 500 (Node e PHP)', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => primeiroEq + i);
    const q500 = ids.slice(0, 500).join(',');
    relatar('node.etiquetas.500', await medirNode('GET', `/equipamentos/etiquetas?ids=${q500}`, 5));
    // 501 pedidos: como o PHP (array_slice), só os 500 primeiros saem.
    const r501 = await node('GET', `/equipamentos/etiquetas?ids=${ids.join(',')}`);
    relatar('node.etiquetas.501', { status: r501.statusCode });
    expect(r501.statusCode).toBe(200);
    expect(r501.body).toContain('500 etiqueta(s)');
    relatar(
      'php.etiquetas.500',
      await medirPhp(`index.php?m=manutencao&page=equipment&action=label&ids=${q500}`, 3),
    );
  }, 600_000);

  it('exportação CSV e impressão no teto, e a recusa acima dele (Node e PHP)', async () => {
    relatar('node.csv.20000', await medirNode('GET', '/os/csv', 3));
    relatar('node.impressao.20000', await medirNode('GET', '/os/impressao', 3));
    relatar(
      'php.csv.20000',
      await medirPhp('index.php?m=manutencao&page=export&type=service_orders&format=csv', 3),
    );
    await db().execute(
      sql.raw(`INSERT INTO man_service_orders (hospital_id, os_number, type, priority, status, title)
               VALUES (1, 'OS-MM-EXTRA', 'corrective', 'low', 'open', '${PRE}a mais')`),
    );
    relatar('node.csv.acimaDoTeto', await medirNode('GET', '/os/csv', 5, 413));
    relatar(
      'php.csv.20001',
      await medirPhp('index.php?m=manutencao&page=export&type=service_orders&format=csv', 3),
    );
    await db().execute(sql.raw("DELETE FROM man_service_orders WHERE os_number = 'OS-MM-EXTRA'"));
  }, 900_000);

  it('códigos: o lote do botão (200) e a rotina (5 000), no Node e no cron do PHP', async () => {
    await tirarCodigos(600);
    relatar('node.codigos.lote200', await medirNode('POST', '/equipamentos/codigos', 1, 200, {}));

    // A rotina: 5 000 sem código, o comando de verdade (compilado, se houver build).
    const semAntes = await numero('SELECT COUNT(*) FROM man_equipment WHERE asset_code IS NULL');
    await tirarCodigos(Math.max(0, 5000 - semAntes));
    await definirSettings(db(), { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const compilado = existsSync(resolve(import.meta.dirname, '../../dist/tarefas.js'));
    // O processo do comando sem trabalho (só conta): a base do pico de memória.
    const base = await rodarComandoDasTarefas(['manutencao-rotina', '--simular'], COPIA, {}, { compilado });
    relatar('node.rotina.simular', {
      ms: Math.round(base.ms),
      picoMb: compilado ? Math.round((base.picoKiB / 1024) * 10) / 10 : null,
    });
    const r = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA, {}, { compilado });
    expect(r.codigo, r.saida).toBe(0);
    relatar('node.rotina.5000', {
      compilado,
      ms: Math.round(r.ms),
      picoMb: compilado ? Math.round((r.picoKiB / 1024) * 10) / 10 : null,
      restam: await numero('SELECT COUNT(*) FROM man_equipment WHERE asset_code IS NULL'),
    });

    // O mesmo no cron do PHP (CLI, com o memory_limit da produção).
    await tirarCodigos(5000);
    await definirSettings(db(), { [Nucleo.CHAVE_EXECUTOR]: 'php' });
    const config = join(pasta, 'config.php');
    writeFileSync(
      config,
      `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};\nreturn $c;\n`,
    );
    const a = performance.now();
    const saida = execFileSync(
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
    relatar('php.cron.5000', {
      ms: Math.round(performance.now() - a),
      atribuiu: /Códigos de identificação atribuídos: (\d+)/.exec(saida)?.[1] ?? null,
    });
  }, 900_000);
});
