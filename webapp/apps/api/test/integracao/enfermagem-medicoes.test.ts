/**
 * MEDIÇÕES da Busca Fonada da CCIH com volume realista (docs/porte-enfermagem.md,
 * §15.5, etapa Integrar) — não rodam no `pnpm test`: só com MEDIR_ENFERMAGEM=1.
 *
 *   MEDIR_ENFERMAGEM=1 MEDIR_ENFERMAGEM_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     [ENF_PHP_PORTA=<porta>] npx vitest run test/integracao/enfermagem-medicoes.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim), com 25 000 cirurgias e
 * 100 000 tentativas fictícias (pacientes "ENF5MED ...", celulares com DDD 00)
 * espalhadas por dois anos. Mede, no app novo (fastify.inject no mesmo
 * processo) e no PHP vivo (php -S com o memory_limit e o max_execution_time da
 * produção, deploy/vps/php-fpm/unificar.conf), o MESMO GESTO:
 *
 *  - painel; lista padrão (janela de vigilância), lista de todas as datas
 *    (primeira e última página), lista filtrada pelo alerta e pelo status
 *    (calculados), busca por nome; ficha; relatório (mês e acumulado);
 *  - importação de 10 000 linhas (o teto de PE6);
 *  - 10 painéis e 10 relatórios ao mesmo tempo, só no app novo (o php -S de
 *    teste tem 4 processos e trava a sessão por pedido: não compara com o
 *    PHP-FPM da produção), sem as vagas de XE20 (como antes da correção),
 *    com 4 e com as 2 do padrão; além do pico do heap, o pico do que está
 *    VIVO (coleta completa a cada 100 ms), que é o que esgota os 512 MB.
 *
 * Do app novo: tempo (p50, p95, máximo), consultas ao banco por pedido
 * (contadas nas conexões do mysql2 deste processo, sem depender do contador
 * global do MariaDB, que as outras frentes da máquina também mexem), o pico
 * de memória do processo durante UM pedido (RSS e heap acima do que estava
 * vivo depois de uma coleta, amostrados a cada 2 ms) e o tamanho da
 * resposta. Do PHP: o tempo visto pelo cliente e, por um auto_prepend_file
 * só deste teste, o tempo e o pico de memória do próprio pedido
 * (memory_get_peak_usage, alocado e reservado do sistema) e se ele estourou
 * o memory_limit.
 *
 * O resultado sai num JSON por medição (`MEDICAO {...}` e uma linha no arquivo
 * de MEDIR_ENFERMAGEM_SAIDA), só com números: nenhum nome, celular ou dado
 * clínico, nem fictício.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Enfermagem } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { calculos, VagasPorPessoa } from '../../src/modulos/enfermagem/vagas';
import { Vagas } from '../../src/nucleo/documentos/carga';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';
import { apagarBanco, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const MEDIR = process.env.MEDIR_ENFERMAGEM === '1';
const E = Enfermagem;
const COPIA = nomeDaCopia('med_enf');
const N_CIRURGIAS = Number(process.env.MEDIR_ENF_CIRURGIAS ?? 25_000);
const N_TENTATIVAS = Number(process.env.MEDIR_ENF_TENTATIVAS ?? 100_000);
const PAC = 'ENF5MED ';
const LOGIN = 'enf5med_ccih';
const SENHA = 'Senha@Ficticia1';
const BASE = `${API}/enfermagem`;
const TODAS = ['ccih.view', 'ccih.manage', 'ccih.classify', 'ccih.import', 'ccih.export', 'ccih.config'];

let amb: AmbienteTeste;
let sessao: Sessao;
let php: ServidorPhp | null = null;
let cliente: ClientePhp;
let pasta = '';
let saidaPhp = '';

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

/** Uma linha JSON por medição: na saída do teste e, com MEDIR_ENFERMAGEM_SAIDA, também nesse arquivo. */
function relatar(nome: string, dados: Record<string, unknown>): void {
  const linha = JSON.stringify({ medicao: nome, ...dados });
  console.log(`MEDICAO ${linha}`);
  if (process.env.MEDIR_ENFERMAGEM_SAIDA) appendFileSync(process.env.MEDIR_ENFERMAGEM_SAIDA, `${linha}\n`);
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

/**
 * Conta as consultas deste processo: query() e execute() das conexões do
 * mysql2 (o pool chama os dois na conexão que empresta, inclusive nas
 * transações). Instalado no protótipo onde o método mora, a partir de uma
 * conexão do próprio pool do app.
 */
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

/**
 * O coletor de lixo do V8 chamado à mão (o --expose-gc ligado em tempo de
 * execução), para que o pico de memória de um pedido parta do que está vivo
 * e não do lixo dos pedidos anteriores.
 */
setFlagsFromString('--expose-gc');
const coletar = runInNewContext('gc') as () => void;

/**
 * Pico de RSS e de heap durante `fn` (amostras a cada 2 ms), acima do que
 * estava vivo antes (depois de uma coleta completa).
 */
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

/** Pico do que está VIVO durante `fn`: coleta completa e leitura do heap a cada 100 ms. */
async function comPicoVivo<T>(fn: () => Promise<T>): Promise<{ r: T; picoVivoMb: number }> {
  coletar();
  const base = process.memoryUsage().heapUsed;
  let pico = base;
  const t = setInterval(() => {
    coletar();
    pico = Math.max(pico, process.memoryUsage().heapUsed);
  }, 100);
  try {
    const r = await fn();
    return { r, picoVivoMb: mb(pico - base) };
  } finally {
    clearInterval(t);
  }
}

type Metodo = 'GET' | 'POST';
function node(metodo: Metodo, caminho: string, corpo?: unknown, cabecalhos: Record<string, string> = {}) {
  return amb.app.inject({
    method: metodo,
    url: `${BASE}${caminho}`,
    ...comSessao(sessao, cabecalhos),
    ...(corpo !== undefined ? { payload: corpo as object } : {}),
  });
}

/**
 * N pedidos em sequência (tempo, consultas por pedido, bytes da resposta) e
 * mais um sozinho, depois de uma coleta, para o pico de memória de UM pedido.
 */
async function medirNode(
  metodo: Metodo,
  caminho: string,
  corpo: unknown,
  n: number,
  status = 200,
): Promise<Record<string, unknown>> {
  for (let i = 0; i < 3; i++) expect((await node(metodo, caminho, corpo)).statusCode).toBe(status);
  const tempos: number[] = [];
  let bytes = 0;
  const c0 = consultas;
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const res = await node(metodo, caminho, corpo);
    tempos.push(performance.now() - a);
    expect(res.statusCode).toBe(status);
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

/** As linhas do auto_prepend_file do PHP desde a posição `desde` (bytes do arquivo). */
function linhasPhp(desde: number): {
  page: string;
  metodo: string;
  status: number;
  ms: number;
  picoMb: number;
  picoRealMb: number;
  estourou: boolean;
}[] {
  if (!existsSync(saidaPhp)) return [];
  return readFileSync(saidaPhp, 'utf8')
    .slice(desde)
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as never);
}
const tamanhoPhp = () => (existsSync(saidaPhp) ? readFileSync(saidaPhp, 'utf8').length : 0);

/** N pedidos GET no PHP: o tempo do cliente e o tempo e o pico de memória que o próprio pedido mediu. */
async function medirPhp(caminho: string, n: number): Promise<Record<string, unknown>> {
  await cliente.get(caminho);
  const desde = tamanhoPhp();
  const tempos: number[] = [];
  let status = 0;
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const r = await cliente.get(caminho);
    tempos.push(performance.now() - a);
    status = r.status;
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
  };
}

// ---------------------------------------------------------------------------
// Preparação: cópia do banco, volume, conta, PHP
// ---------------------------------------------------------------------------

beforeAll(async () => {
  if (!MEDIR) return;
  copiarBanco(COPIA);
  amb = await montarAmbiente({ modulos: MODULOS, extra: { DB_NAME: COPIA } });
  const { db } = amb.deps.banco;
  await definirModuloAtivo(db, 'enfermagem', true);
  const usuario = await criarUsuario(db, {
    username: LOGIN,
    email: `${LOGIN}@example.com`,
    hash: await gerarHashSenha(SENHA),
  });
  await conceder(db, 'user', usuario, 'enfermagem', TODAS);

  // 25 000 cirurgias em dois anos (uma em cada quatro com prótese), com o
  // questionário de 30 dias em 70% das que já passaram do marco, sinais em
  // algumas, retornos de 60/90 nas com prótese e avaliação da CCIH em 2%.
  await db.execute(
    sql.raw(`INSERT INTO enf_cirurgias (data_cirurgia, medico, paciente, celular, procedimento, protese, prazo_dias,
               contato_data, contato_resultado, febre, vermelhidao, dor, secrecao, ferida_abriu, antibiotico, retorno_medico,
               contato60_data, contato60_resultado, contato60_sinais, contato90_data, contato90_resultado, contato90_sinais,
               classificacao, data_diagnostico, notificado, created_by)
             SELECT x.d, CONCAT('DR. FICTICIO ', x.s % 40), CONCAT('${PAC}', x.s), CONCAT('009', LPAD(x.s, 8, '0')),
                    CONCAT('PROCEDIMENTO FICTICIO ', x.s % 20), IF(x.s % 4 = 0, 1, 0), IF(x.s % 4 = 0, 90, 30),
                    IF(x.idade >= 32 AND x.s % 10 < 7, x.d + INTERVAL 31 DAY, NULL),
                    IF(x.idade >= 32 AND x.s % 10 < 7, 'atendeu', NULL),
                    IF(x.idade >= 32 AND x.s % 10 < 7, IF(x.s % 13 = 0, 1, 0), NULL),
                    IF(x.idade >= 32 AND x.s % 10 < 7, IF(x.s % 11 = 0, 1, 0), NULL),
                    IF(x.idade >= 32 AND x.s % 10 < 7, IF(x.s % 17 = 0, 1, 0), NULL),
                    IF(x.idade >= 32 AND x.s % 10 < 7, IF(x.s % 19 = 0, 'pus', IF(x.s % 23 = 0, 'clara', 'nao')), NULL),
                    IF(x.idade >= 32 AND x.s % 10 < 7, IF(x.s % 29 = 0, 1, 0), NULL),
                    IF(x.idade >= 32 AND x.s % 10 < 7, IF(x.s % 31 = 0, 1, 0), NULL),
                    IF(x.idade >= 32 AND x.s % 10 < 7, IF(x.s % 37 = 0, 'extra', 'nao'), NULL),
                    IF(x.s % 4 = 0 AND x.idade >= 62 AND x.s % 3 <> 0, x.d + INTERVAL 61 DAY, NULL),
                    IF(x.s % 4 = 0 AND x.idade >= 62 AND x.s % 3 <> 0, 'atendeu', NULL),
                    IF(x.s % 4 = 0 AND x.idade >= 62 AND x.s % 3 <> 0, IF(x.s % 41 = 0, 1, 0), NULL),
                    IF(x.s % 4 = 0 AND x.idade >= 92 AND x.s % 3 <> 0, x.d + INTERVAL 91 DAY, NULL),
                    IF(x.s % 4 = 0 AND x.idade >= 92 AND x.s % 3 <> 0, 'atendeu', NULL),
                    IF(x.s % 4 = 0 AND x.idade >= 92 AND x.s % 3 <> 0, 0, NULL),
                    IF(x.s % 50 = 0, ELT(1 + (x.s DIV 50) % 4, 'sem_infeccao', 'em_investigacao', 'isc_superficial', 'outra'), NULL),
                    IF(x.s % 50 = 0 AND x.idade >= 40, x.d + INTERVAL 35 DAY, NULL),
                    IF(x.s % 50 = 0, 'na', NULL),
                    ${usuario}
               FROM (SELECT s, CURDATE() - INTERVAL (s % 730) DAY AS d, s % 730 AS idade FROM ${sequencia(N_CIRURGIAS)} q) x`),
  );
  const [lim] = (await db.execute(
    sql.raw(`SELECT MIN(id) AS a, MAX(id) AS b FROM enf_cirurgias WHERE paciente LIKE '${PAC}%'`),
  )) as unknown as [{ a: number; b: number }[]];
  const primeiro = Number(lim[0]!.a);
  // 100 000 tentativas sem sucesso (quatro por cirurgia, em média), entre a
  // cirurgia e hoje.
  await db.execute(
    sql.raw(`INSERT INTO enf_tentativas (cirurgia_id, fase, data, resultado, sucesso, observacao, created_by)
             SELECT c.id, 'd30', LEAST(CURDATE(), c.data_cirurgia + INTERVAL (q.s % 30) DAY),
                    ELT(1 + q.s % 5, 'nao_atendeu', 'caixa', 'incorreto', 'desligou', 'nao_atendeu'), 0, NULL, ${usuario}
               FROM ${sequencia(N_TENTATIVAS)} q
               JOIN enf_cirurgias c ON c.id = ${primeiro} + (q.s % ${N_CIRURGIAS})`),
  );
  await db.execute(sql`ANALYZE TABLE enf_cirurgias, enf_tentativas`);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, LOGIN, SENHA)).sessao!;
  await instalarContador(amb.deps.banco);

  // O PHP com os limites da produção e o medidor de cada pedido.
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-enf-'));
  saidaPhp = join(pasta, 'pedidos.jsonl');
  writeFileSync(
    join(pasta, 'medir.php'),
    `<?php
$GLOBALS['__medir_t0'] = hrtime(true);
// O pico do pedido, não o do processo do php -S (que atende vários pedidos).
memory_reset_peak_usage();
register_shutdown_function(static function (): void {
    $arquivo = getenv('ENF_MEDIR_SAIDA');
    if (!$arquivo) { return; }
    $erro = error_get_last();
    file_put_contents($arquivo, json_encode([
        'page' => (string) ($_GET['page'] ?? ''),
        'metodo' => (string) ($_SERVER['REQUEST_METHOD'] ?? ''),
        'status' => http_response_code(),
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
  const porta = Number(process.env.ENF_PHP_PORTA ?? '') || undefined;
  php = await ServidorPhp.iniciar(
    COPIA,
    { PHP_INI_SCAN_DIR: `:${pasta}`, ENF_MEDIR_SAIDA: saidaPhp },
    { sessoesProprias: true, porta },
  );
  cliente = new ClientePhp(php.url);
  await cliente.entrar(LOGIN, SENHA);
}, 900_000);

afterAll(async () => {
  if (!MEDIR) return;
  await php?.parar();
  await amb?.encerrar();
  apagarBanco(COPIA);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Medições
// ---------------------------------------------------------------------------

describe.skipIf(!MEDIR)('medições da Busca Fonada com 25 mil cirurgias e 100 mil tentativas', () => {
  it('volume semeado', async () => {
    const [l] = (await amb.deps.banco.db.execute(
      sql.raw(`SELECT (SELECT COUNT(*) FROM enf_cirurgias) AS c, (SELECT COUNT(*) FROM enf_tentativas) AS t,
                      (SELECT COUNT(*) FROM enf_cirurgias WHERE data_cirurgia >= CURDATE() - INTERVAL ${E.JANELA_VIGILANCIA_DIAS} DAY) AS j`),
    )) as unknown as [{ c: number; t: number; j: number }[]];
    relatar('volume', { cirurgias: Number(l[0]!.c), tentativas: Number(l[0]!.t), naJanela: Number(l[0]!.j) });
    expect(Number(l[0]!.c)).toBeGreaterThanOrEqual(N_CIRURGIAS);
  });

  it('linha de base: GET /auth/me (o contexto autenticado sozinho)', async () => {
    for (let i = 0; i < 3; i++) {
      const r = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(sessao) });
      expect(r.statusCode).toBe(200);
    }
    const c0 = consultas;
    const N = 20;
    for (let i = 0; i < N; i++)
      await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(sessao) });
    relatar('base-me', { consultasPorPedido: Math.round(((consultas - c0) / N) * 10) / 10 });
  });

  it('painel', async () => {
    relatar('painel', {
      node: await medirNode('GET', '/painel', undefined, 20),
      php: await medirPhp('index.php?m=enfermagem&page=painel', 5),
    });
  }, 600_000);

  it('lista: padrão (janela), todas as datas (1ª e última página), alerta, status e busca', async () => {
    const todas = (await node('POST', '/cirurgias/consulta', { todasAsDatas: true })).json<{
      paginacao: { paginas: number };
    }>();
    // O padrão do app é a janela de vigilância (PE1); o do PHP, todas as
    // datas. Por isso o PHP entra na comparação das "todas as datas".
    relatar('lista-padrao-janela', { node: await medirNode('POST', '/cirurgias/consulta', {}, 20) });
    relatar('lista-todas-p1', {
      node: await medirNode('POST', '/cirurgias/consulta', { todasAsDatas: true }, 20),
      php: await medirPhp('index.php?m=enfermagem&page=pacientes', 5),
    });
    relatar('lista-todas-ultima', {
      paginas: todas.paginacao.paginas,
      node: await medirNode(
        'POST',
        '/cirurgias/consulta',
        { todasAsDatas: true, pagina: String(todas.paginacao.paginas) },
        20,
      ),
      php: await medirPhp(`index.php?m=enfermagem&page=pacientes&p=${todas.paginacao.paginas}`, 5),
    });
    relatar('lista-alerta-vermelho-janela', {
      node: await medirNode('POST', '/cirurgias/consulta', { alerta: 'vermelho' }, 20),
    });
    relatar('lista-status-fila-janela', {
      node: await medirNode('POST', '/cirurgias/consulta', { status: 'fila' }, 20),
    });
    // Todas as datas com filtro calculado: no app, 25 000 > teto de PE7 → recusa
    // sem ler as linhas; no PHP, lê e calcula todas a cada pedido.
    relatar('lista-alerta-todas', {
      teto: E.TETO_CIRURGIAS_POR_CONSULTA,
      node: await medirNode(
        'POST',
        '/cirurgias/consulta',
        { alerta: 'vermelho', todasAsDatas: true },
        10,
        422,
      ),
      php: await medirPhp('index.php?m=enfermagem&page=pacientes&alerta=vermelho', 5),
    });
    relatar('lista-status-fila-todas', {
      php: await medirPhp('index.php?m=enfermagem&page=pacientes&status=fila', 5),
    });
    const mes = new Date().getMonth() + 1;
    const ano = new Date().getFullYear() - 1;
    relatar('lista-alerta-mes', {
      node: await medirNode(
        'POST',
        '/cirurgias/consulta',
        { alerta: 'vermelho', mes: String(mes), ano: String(ano) },
        20,
      ),
      php: await medirPhp(`index.php?m=enfermagem&page=pacientes&alerta=vermelho&mes=${mes}&ano=${ano}`, 5),
    });
    relatar('lista-busca-todas', {
      node: await medirNode('POST', '/cirurgias/consulta', { busca: `${PAC}1234`, todasAsDatas: true }, 20),
      php: await medirPhp(`index.php?m=enfermagem&page=pacientes&q=${encodeURIComponent(`${PAC}1234`)}`, 5),
    });
  }, 900_000);

  it('ficha (com as tentativas)', async () => {
    const [l] = (await amb.deps.banco.db.execute(
      sql.raw(
        `SELECT cirurgia_id AS id FROM enf_tentativas GROUP BY cirurgia_id ORDER BY COUNT(*) DESC, cirurgia_id LIMIT 1`,
      ),
    )) as unknown as [{ id: number }[]];
    const id = Number(l[0]!.id);
    relatar('ficha', {
      node: await medirNode('GET', `/cirurgias/${id}`, undefined, 20),
      php: await medirPhp(`index.php?m=enfermagem&page=paciente&id=${id}`, 5),
    });
  }, 600_000);

  it('relatório (mês e acumulado: percorre as 25 000)', async () => {
    relatar('relatorio', {
      node: await medirNode('GET', '/relatorio', undefined, 10),
      php: await medirPhp('index.php?m=enfermagem&page=relatorio', 5),
    });
  }, 600_000);

  it('10 painéis e 10 relatórios ao mesmo tempo: sem vagas, com 4 e com as 2 do padrão (XE20)', async () => {
    const original = calculos.vagas;
    const originalPorPessoa = calculos.porPessoa;
    // Os 20 pedidos são de uma sessão só: a fila da pessoa (carga1-03) fica larga para medir só as vagas do processo.
    calculos.porPessoa = new VagasPorPessoa(1000, 0, 600_000);
    const rajada = () =>
      Promise.all([
        ...Array.from({ length: 10 }, () => node('GET', '/painel')),
        ...Array.from({ length: 10 }, () => node('GET', '/relatorio')),
      ]);
    // A espera da fila sobe para 10 min só aqui: a coleta forçada da segunda
    // rajada deixa tudo mais lento e, com os 30 s do padrão, pedidos da fila
    // desistiriam (503) por causa da medição, não do app.
    const espera = 600_000;
    const casos = [
      ['sem-vagas', new Vagas(1000, 0, espera)],
      ['vagas-4', new Vagas(4, E.CALCULOS_NA_FILA, espera)],
      ['vagas-2', new Vagas(E.CALCULOS_SIMULTANEOS, E.CALCULOS_NA_FILA, espera)],
    ] as const;
    try {
      for (const [rotulo, vagas] of casos) {
        calculos.vagas = vagas;
        const c0 = consultas;
        const a = performance.now();
        const { r, picoRssMb, picoHeapMb } = await comPico(rajada);
        const totalMs = Math.round(performance.now() - a);
        expect(r.every((x) => x.statusCode === 200)).toBe(true);
        const feitas = consultas - c0;
        const { r: r2, picoVivoMb } = await comPicoVivo(rajada);
        expect(r2.every((x) => x.statusCode === 200)).toBe(true);
        relatar(`simultaneos-10-painel-10-relatorio-${rotulo}`, {
          node: { totalMs, consultas: feitas, picoRssMb, picoHeapMb, picoVivoMb },
        });
      }
    } finally {
      calculos.vagas = original;
      calculos.porPessoa = originalPorPessoa;
    }
  }, 900_000);

  it('importação de 10 000 linhas (o teto de PE6)', async () => {
    const linhas = ['DATA DA CIRURGIA;MEDICO;PACIENTE;CELULAR;E-MAIL;PROCEDIMENTO;COLOCOU PROTESE'];
    const hoje = new Date();
    for (let i = 0; i < E.TETO_LINHAS_IMPORTACAO; i++) {
      const d = new Date(hoje.getTime() - (5 + (i % 300)) * 86_400_000);
      const data = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
      linhas.push(
        `${data};DR. FICTICIO IMP ${i % 30};${PAC}IMP ${i};009${String(i).padStart(8, '0')};;PROCEDIMENTO FICTICIO ${i % 20};${i % 4 === 0 ? 'SIM' : 'NAO'}`,
      );
    }
    const csv = Buffer.from(`${linhas.join('\r\n')}\r\n`, 'utf8');
    const { db } = amb.deps.banco;
    const apagarImportadas = () =>
      db.execute(sql.raw(`DELETE FROM enf_cirurgias WHERE paciente LIKE '${PAC}IMP %'`));

    // PHP primeiro; depois apaga e mede o app no mesmo estado.
    const desde = tamanhoPhp();
    const a = performance.now();
    const rp = await cliente.postar('index.php?m=enfermagem&page=importar', {
      arquivo: new File([csv], 'medicao.csv', { type: 'text/csv' }),
    });
    const msPhp = performance.now() - a;
    const lp = linhasPhp(desde).filter((l) => l.metodo === 'POST');
    const [np] = (await db.execute(
      sql.raw(`SELECT COUNT(*) AS n FROM enf_cirurgias WHERE paciente LIKE '${PAC}IMP %'`),
    )) as unknown as [{ n: number }[]];
    await apagarImportadas();

    const mp = multipart({}, { arquivo: { nome: 'medicao.csv', tipo: 'text/csv', bytes: csv } });
    const c0 = consultas;
    const b = performance.now();
    const { r, picoRssMb, picoHeapMb } = await comPico(() =>
      node('POST', '/importacao', mp.payload, mp.headers),
    );
    const msNode = performance.now() - b;
    expect(r.statusCode).toBe(200);
    const resultado = r.json<{ inseridos: number; pulados: number }>();
    await apagarImportadas();
    relatar('importacao-10000', {
      kbArquivo: Math.round(csv.length / 1024),
      node: {
        ms: Math.round(msNode),
        inseridos: resultado.inseridos,
        pulados: resultado.pulados,
        consultas: consultas - c0,
        picoRssMb,
        picoHeapMb,
      },
      php: {
        ms: Math.round(msPhp),
        status: rp.status,
        inseridos: Number(np[0]!.n),
        msNoServidor: lp[0]?.ms ?? null,
        picoMemoriaMb: lp[0]?.picoMb ?? null,
        picoRealMb: lp[0]?.picoRealMb ?? null,
        estourouMemoria: lp.some((l) => l.estourou),
      },
    });
  }, 900_000);
});
