/**
 * MEDIÇÕES de Conta e Administração com volume realista
 * (docs/porte-administracao.md §16.5, etapa Integrar) — não rodam no
 * `pnpm test`: só com MEDIR_ADMINISTRACAO=1.
 *
 *   MEDIR_ADMINISTRACAO=1 MEDIR_ADMINISTRACAO_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     [ADM_PHP_PORTA=<porta>] npx vitest run test/integracao/administracao-medicoes.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim), com 5 000 contas
 * fictícias ("ADM3MED Pessoa N", e-mails @example.com, uma em dez
 * desativada), 60 grupos com concessões de verdade do catálogo, duas
 * filiações por conta, concessões e negações individuais, 100 000 linhas de
 * auditoria, 20 000 e-mails na fila e 3 000 testes de entrega. Mede, no app
 * novo (fastify.inject no mesmo processo) e no PHP vivo (php -S com o
 * memory_limit e o max_execution_time da produção,
 * deploy/vps/php-fpm/unificar.conf), o MESMO GESTO do administrador:
 *
 *  - a lista de usuários (o PHP mostra todas as contas numa página, AD28; o
 *    app, 50 por página: a primeira, a última e uma busca), o formulário da
 *    conta, a ficha de permissões e a sua gravação;
 *  - a lista de grupos, o formulário do grupo (todas as contas ativas como
 *    membros possíveis, AD45) e a sua gravação;
 *  - a Visão geral, as Configurações, a simulação da limpeza, Módulos, a fila
 *    de e-mail e o histórico de testes, as Atualizações de banco, o checkup;
 *  - o Meu perfil de uma conta com grupos (Meus acessos);
 *  - cargas simultâneas só no app novo (o php -S de teste não representa o
 *    PHP-FPM da produção): 10 listas e 10 formulários de grupo juntos.
 *
 * Do app novo: tempo (p50, p95, máximo), consultas ao banco por pedido
 * (contadas nas conexões do mysql2 deste processo), o pico de memória do
 * processo durante UM pedido (RSS e heap acima do que estava vivo depois de
 * uma coleta, amostrados a cada 2 ms) e o tamanho da resposta. Do PHP: o
 * tempo visto pelo cliente e, por um auto_prepend_file só deste teste, o
 * tempo e o pico de memória do próprio pedido e se ele estourou o
 * memory_limit.
 *
 * O resultado sai num JSON por medição (`MEDICAO {...}` e uma linha no arquivo
 * de MEDIR_ADMINISTRACAO_SAIDA), só com números: nenhum nome nem e-mail,
 * nem fictício.
 */
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { chavesDoModulo } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { apagarBanco, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const MEDIR = process.env.MEDIR_ADMINISTRACAO === '1';
const COPIA = nomeDaCopia('med_adm');
const N_CONTAS = Number(process.env.MEDIR_ADM_CONTAS ?? 5_000);
const N_GRUPOS = 60;
const N_AUDITORIA = 100_000;
const N_FILA = 20_000;
const N_TESTES = 3_000;
const LOGIN = 'adm3med_admin';
const SENHA = 'Senha@Ficticia1';

let amb: AmbienteTeste;
let sessao: Sessao;
let php: ServidorPhp | null = null;
let cliente: ClientePhp;
let pasta = '';
let saidaPhp = '';
/** Uma conta do meio da lista (com grupos, concessões e uma negação) e um grupo com membros. */
let contaAlvo = 0;
let grupoAlvo = 0;

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

function relatar(nome: string, dados: Record<string, unknown>): void {
  const linha = JSON.stringify({ medicao: nome, ...dados });
  console.log(`MEDICAO ${linha}`);
  if (process.env.MEDIR_ADMINISTRACAO_SAIDA)
    appendFileSync(process.env.MEDIR_ADMINISTRACAO_SAIDA, `${linha}\n`);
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

/** Conta as consultas deste processo (query/execute das conexões do mysql2 do pool do app). */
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

type Metodo = 'GET' | 'POST' | 'PUT';
function node(metodo: Metodo, caminho: string, corpo?: unknown) {
  return amb.app.inject({
    method: metodo,
    url: `${API}${caminho}`,
    ...comSessao(sessao),
    ...(corpo !== undefined ? { payload: corpo as object } : {}),
  });
}

/** N pedidos em sequência (tempo, consultas, bytes) e mais um sozinho, para o pico de memória de UM pedido. */
async function medirNode(
  metodo: Metodo,
  caminho: string,
  corpo: unknown,
  n: number,
  status = 200,
): Promise<Record<string, unknown>> {
  for (let i = 0; i < 2; i++) {
    const r = await node(metodo, caminho, corpo);
    expect(r.statusCode, `${caminho}: ${r.body.slice(0, 300)}`).toBe(status);
  }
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

function linhasPhp(
  desde: number,
): { status: number; ms: number; picoMb: number; picoRealMb: number; estourou: boolean }[] {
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
  let bytes = 0;
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const r = await cliente.get(caminho);
    tempos.push(performance.now() - a);
    status = r.status;
    bytes = Buffer.byteLength(r.corpo, 'utf8');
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

// ---------------------------------------------------------------------------
// Preparação: cópia do banco, volume, conta, PHP
// ---------------------------------------------------------------------------

beforeAll(async () => {
  if (!MEDIR) return;
  copiarBanco(COPIA);
  amb = await montarAmbiente({ extra: { DB_NAME: COPIA } });
  const { db } = amb.deps.banco;
  const exec = (s: string) => db.execute(sql.raw(s));
  const hash = await gerarHashSenha(SENHA);
  await criarUsuario(db, { username: LOGIN, email: `${LOGIN}@example.com`, hash, admin: true });

  // 5 000 contas fictícias (uma em dez desativada), todas com a mesma senha.
  await exec(`INSERT INTO users (name, username, email, password_hash, is_admin, active, auth_source, created_at)
              SELECT CONCAT('ADM3MED Pessoa ', LPAD(s, 5, '0')), CONCAT('adm3med.', s), CONCAT('adm3med.', s, '@example.com'),
                     '${hash}', 0, IF(s % 10 = 0, 0, 1), 'local', NOW() - INTERVAL (s % 900) DAY
                FROM ${sequencia(N_CONTAS)} q`);
  const [faixa] = (await db.execute(
    sql.raw(`SELECT MIN(id) AS a, MAX(id) AS b FROM users WHERE username LIKE 'adm3med.%'`),
  )) as unknown as [{ a: number; b: number }[]];
  const primeiro = Number(faixa[0]!.a);

  // 60 grupos, cada um com concessões de verdade de um módulo do catálogo.
  const [mods] = (await db.execute(
    sql.raw('SELECT slug FROM modules ORDER BY sort_order, slug'),
  )) as unknown as [{ slug: string }[]];
  const slugs = mods.map((m) => m.slug).filter((s) => chavesDoModulo(s).length > 0);
  expect(slugs.length).toBeGreaterThan(3);
  await exec(`INSERT INTO user_groups (name, description)
              SELECT CONCAT('ADM3MED Grupo ', LPAD(s, 2, '0')), 'Grupo fictício da medição' FROM ${sequencia(N_GRUPOS)} q`);
  const [gs] = (await db.execute(
    sql.raw(`SELECT id FROM user_groups WHERE name LIKE 'ADM3MED Grupo %' ORDER BY id`),
  )) as unknown as [{ id: number }[]];
  const grupos = gs.map((g) => Number(g.id));
  const valoresGrupo: string[] = [];
  grupos.forEach((g, i) => {
    for (const k of [0, 1]) {
      const slug = slugs[(i + k * 3) % slugs.length]!;
      const chaves = chavesDoModulo(slug);
      for (const chave of chaves.slice(0, 2 + ((i * 7) % Math.max(1, chaves.length - 1)))) {
        valoresGrupo.push(`('group', ${g}, '${slug}', '${chave}', 1)`);
      }
    }
  });
  await exec(
    `INSERT IGNORE INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed) VALUES ${valoresGrupo.join(',')}`,
  );
  // Duas filiações por conta.
  for (const mult of [1, 7]) {
    await exec(`INSERT IGNORE INTO user_group_members (group_id, user_id)
                SELECT ELT(1 + (q.s * ${mult}) % ${grupos.length}, ${grupos.join(',')}), ${primeiro} + q.s
                  FROM ${sequencia(N_CONTAS)} q`);
  }
  // Concessões individuais (duas por conta) e uma negação a cada dez contas.
  const slugA = slugs[0]!;
  const slugB = slugs[1]!;
  const [ka, kb] = [chavesDoModulo(slugA), chavesDoModulo(slugB)];
  await exec(`INSERT IGNORE INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
              SELECT 'user', ${primeiro} + q.s, '${slugA}', ELT(1 + q.s % ${ka.length}, ${ka.map((k) => `'${k}'`).join(',')}), 1
                FROM ${sequencia(N_CONTAS)} q`);
  await exec(`INSERT IGNORE INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
              SELECT 'user', ${primeiro} + q.s, '${slugB}', ELT(1 + q.s % ${kb.length}, ${kb.map((k) => `'${k}'`).join(',')}),
                     IF(q.s % 10 = 3, 0, 1)
                FROM ${sequencia(N_CONTAS)} q`);
  // Auditoria, fila e testes de entrega (o que a Visão geral, a fila e o histórico leem).
  await exec(`INSERT INTO audit_log (user_id, module, action, entity, entity_id, created_at)
              SELECT ${primeiro} + q.s % ${N_CONTAS}, ELT(1 + q.s % 4, 'core', 'documentos', 'intranet', NULL),
                     ELT(1 + q.s % 5, 'user.update', 'perms.user_update', 'login', 'group.save', 'documents.view'),
                     'users', q.s % ${N_CONTAS}, NOW() - INTERVAL (q.s % 200) DAY - INTERVAL (q.s % 1440) MINUTE
                FROM ${sequencia(N_AUDITORIA)} q`);
  await exec(`INSERT INTO mail_queue (to_email, subject, body_html, module, status, attempts, error_code, last_error, created_at)
              SELECT CONCAT('adm3med.', q.s % ${N_CONTAS}, '@example.com'), 'Assunto fictício da medição', '<p>x</p>', 'documentos',
                     ELT(1 + q.s % 4, 'sent', 'sent', 'failed', 'pending'), q.s % 4,
                     IF(q.s % 4 = 2, 'DESTINATARIO_RECUSADO', NULL), IF(q.s % 4 = 2, 'recusado (fictício)', NULL),
                     NOW() - INTERVAL (q.s % 60) DAY
                FROM ${sequencia(N_FILA)} q`);
  await exec(`INSERT INTO mail_tests (to_email, user_id, user_name, path, result, error_code, duration_ms, created_at, finished_at)
              SELECT 'teste.medicao@example.com', ${primeiro}, 'Pessoa Fictícia', ELT(1 + q.s % 2, 'smtp', 'queue'),
                     ELT(1 + q.s % 3, 'ok', 'ok', 'fail'), IF(q.s % 3 = 2, 'CONEXAO_RECUSADA', NULL), 100 + q.s % 900,
                     NOW() - INTERVAL (q.s % 80) DAY, NOW() - INTERVAL (q.s % 80) DAY
                FROM ${sequencia(N_TESTES)} q`);
  await exec(
    'ANALYZE TABLE users, user_groups, user_group_members, permission_grants, audit_log, mail_queue, mail_tests',
  );
  contaAlvo = primeiro + 1234;
  grupoAlvo = grupos[5]!;
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, LOGIN, SENHA)).sessao!;
  expect(sessao).toBeTruthy();
  await instalarContador(amb.deps.banco);

  // O PHP com os limites da produção e o medidor de cada pedido.
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-adm-'));
  saidaPhp = join(pasta, 'pedidos.jsonl');
  writeFileSync(
    join(pasta, 'medir.php'),
    `<?php
$GLOBALS['__medir_t0'] = hrtime(true);
memory_reset_peak_usage();
register_shutdown_function(static function (): void {
    $arquivo = getenv('ADM_MEDIR_SAIDA');
    if (!$arquivo) { return; }
    $erro = error_get_last();
    file_put_contents($arquivo, json_encode([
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
  const porta = Number(process.env.ADM_PHP_PORTA ?? '') || undefined;
  php = await ServidorPhp.iniciar(
    COPIA,
    { PHP_INI_SCAN_DIR: `:${pasta}`, ADM_MEDIR_SAIDA: saidaPhp },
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

describe.skipIf(!MEDIR)('medições de Conta e Administração com 5 mil contas', () => {
  it('volume semeado e linha de base (GET /auth/me)', async () => {
    const [l] = (await amb.deps.banco.db.execute(
      sql.raw(`SELECT (SELECT COUNT(*) FROM users) AS u, (SELECT COUNT(*) FROM user_groups) AS g,
                      (SELECT COUNT(*) FROM user_group_members) AS m, (SELECT COUNT(*) FROM permission_grants) AS p,
                      (SELECT COUNT(*) FROM audit_log) AS a, (SELECT COUNT(*) FROM mail_queue) AS f,
                      (SELECT COUNT(*) FROM mail_tests) AS t`),
    )) as unknown as [Record<string, number>[]];
    relatar('volume', Object.fromEntries(Object.entries(l[0]!).map(([k, v]) => [k, Number(v)])));
    const c0 = consultas;
    for (let i = 0; i < 20; i++) await node('GET', '/auth/me');
    relatar('base-me', { consultasPorPedido: Math.round(((consultas - c0) / 20) * 10) / 10 });
  });

  it('usuários: lista (primeira e última página, busca), formulário', async () => {
    const p1 = (await node('GET', '/admin/usuarios')).json<{ total: number; porPagina: number }>();
    const ultima = Math.ceil(p1.total / p1.porPagina);
    relatar('usuarios-lista-p1', {
      total: p1.total,
      node: await medirNode('GET', '/admin/usuarios', undefined, 10),
      php: await medirPhp('index.php?m=admin&a=users', 3),
    });
    relatar('usuarios-lista-ultima', {
      pagina: ultima,
      node: await medirNode('GET', `/admin/usuarios?pagina=${ultima}`, undefined, 10),
    });
    relatar('usuarios-busca', {
      node: await medirNode('GET', '/admin/usuarios?busca=adm3med.12', undefined, 10),
      php: await medirPhp('index.php?m=admin&a=users&q=adm3med.12', 5),
    });
    relatar('usuarios-formulario', {
      node: await medirNode('GET', `/admin/usuarios/${contaAlvo}`, undefined, 20),
      php: await medirPhp(`index.php?m=admin&a=user_form&id=${contaAlvo}`, 5),
    });
  }, 900_000);

  it('ficha de permissões: abrir e gravar o que mudou', async () => {
    relatar('ficha-abrir', {
      node: await medirNode('GET', `/admin/usuarios/${contaAlvo}/permissoes`, undefined, 20),
      php: await medirPhp(`index.php?m=admin&a=user_perms&id=${contaAlvo}`, 5),
    });
    // O gesto: a ficha como veio, com uma chave a mais marcada em cada gravação (alternando).
    const ficha = (await node('GET', `/admin/usuarios/${contaAlvo}/permissoes`)).json<{
      modulos: { slug: string; marcadas: string[] }[];
    }>();
    const mostradas: Record<string, string[]> = {};
    const marcadas: Record<string, string[]> = {};
    for (const m of ficha.modulos ?? []) {
      mostradas[m.slug] = chavesDoModulo(m.slug);
      marcadas[m.slug] = [...m.marcadas];
    }
    const slug = Object.keys(mostradas)[2]!;
    const extra = chavesDoModulo(slug).find((k) => !marcadas[slug]!.includes(k));
    const comExtra = { ...marcadas, [slug]: [...marcadas[slug]!, ...(extra ? [extra] : [])] };
    relatar('ficha-gravar', {
      node: await medirNode(
        'PUT',
        `/admin/usuarios/${contaAlvo}/permissoes`,
        { marcadas: comExtra, mostradas },
        10,
      ),
    });
    await node('PUT', `/admin/usuarios/${contaAlvo}/permissoes`, { marcadas, mostradas });
  }, 600_000);

  it('grupos: lista, formulário (todas as contas ativas) e gravação', async () => {
    relatar('grupos-lista', {
      node: await medirNode('GET', '/admin/grupos', undefined, 20),
      php: await medirPhp('index.php?m=admin&a=groups', 5),
    });
    relatar('grupos-formulario', {
      node: await medirNode('GET', `/admin/grupos/${grupoAlvo}`, undefined, 10),
      php: await medirPhp(`index.php?m=admin&a=group_form&id=${grupoAlvo}`, 3),
    });
    const form = (await node('GET', `/admin/grupos/${grupoAlvo}`)).json<{
      grupo: { nome: string; descricao: string | null };
      membros: { id: number; marcado: boolean }[];
      concessoes: Record<string, string[]>;
    }>();
    const membros = form.membros.filter((m) => m.marcado).map((m) => m.id);
    const mostradas = Object.fromEntries(Object.keys(form.concessoes).map((s) => [s, chavesDoModulo(s)]));
    relatar('grupos-gravar', {
      membros: membros.length,
      node: await medirNode(
        'PUT',
        `/admin/grupos/${grupoAlvo}`,
        {
          nome: form.grupo.nome,
          descricao: form.grupo.descricao ?? '',
          membros,
          membrosMostrados: membros,
          marcadas: form.concessoes,
          mostradas,
        },
        10,
      ),
    });
  }, 900_000);

  it('Visão geral, Configurações, limpeza, Módulos, e-mail, Atualizações, checkup e perfil', async () => {
    relatar('visao-geral', {
      node: await medirNode('GET', '/admin/visao-geral', undefined, 20),
      php: await medirPhp('index.php?m=admin', 5),
    });
    relatar('configuracoes', {
      node: await medirNode('GET', '/admin/configuracoes', undefined, 20),
      php: await medirPhp('index.php?m=admin&a=settings', 5),
    });
    relatar('limpeza-simular', { node: await medirNode('GET', '/admin/limpeza/simulacao', undefined, 5) });
    relatar('modulos', {
      node: await medirNode('GET', '/admin/modulos', undefined, 20),
      php: await medirPhp('index.php?m=admin&a=modules', 5),
    });
    relatar('email-fila', {
      node: await medirNode('GET', '/admin/email/fila', undefined, 20),
      php: await medirPhp('index.php?m=admin&a=mail&tab=queue', 5),
    });
    relatar('email-historico', {
      node: await medirNode('GET', '/admin/email/testes', undefined, 20),
      php: await medirPhp('index.php?m=admin&a=mail&tab=log', 5),
    });
    relatar('atualizacoes', {
      node: await medirNode('GET', '/admin/migracoes', undefined, 10),
      php: await medirPhp('index.php?m=admin&a=migrations', 5),
    });
    relatar('checkup', {
      node: await medirNode('GET', '/admin/checkup', undefined, 5),
      php: await medirPhp('index.php?m=admin&a=health', 3),
    });
    relatar('perfil', {
      node: await medirNode('GET', '/conta/perfil', undefined, 20),
      php: await medirPhp('index.php?m=auth&a=profile', 5),
    });
  }, 900_000);

  it('cargas simultâneas no app novo: 10 listas e 10 formulários de grupo', async () => {
    const juntos = async (caminho: string) => {
      const t0 = performance.now();
      const { r, picoVivoMb } = await comPicoVivo(() =>
        Promise.all(Array.from({ length: 10 }, () => node('GET', caminho))),
      );
      for (const res of r) expect(res.statusCode).toBe(200);
      return { pedidos: 10, totalMs: Math.round(performance.now() - t0), picoVivoMb };
    };
    relatar('simultaneos-lista', await juntos('/admin/usuarios'));
    relatar('simultaneos-grupo', await juntos(`/admin/grupos/${grupoAlvo}`));
  }, 600_000);
});
