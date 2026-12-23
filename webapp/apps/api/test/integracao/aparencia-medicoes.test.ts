/**
 * MEDIÇÕES da Aparência, da marca e do portal inicial com volume realista
 * (docs/porte-aparencia.md §15.6, etapa Integrar) — não rodam no `pnpm
 * test`: só com MEDIR_APARENCIA=1.
 *
 *   MEDIR_APARENCIA=1 MEDIR_APARENCIA_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     [APA_PHP_PORTA=<porta>] npx vitest run test/integracao/aparencia-medicoes.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim) e com a pasta de
 * uploads temporária, com a marca inteira preenchida (CSS do administrador
 * de 16 KB, mural de 4 000 caracteres), 50 unidades ativas com a
 * identidade própria, 5 000 temas salvos (um em cada dez com o CSS de 16 KB)
 * e 2 000 outras linhas em `settings`. Mede, no app novo (fastify.inject no
 * mesmo processo), e no PHP vivo (php -S com o memory_limit e o
 * max_execution_time da produção) para o MESMO GESTO:
 *
 *  - o que TODA página pede (o /me, a folha da marca da sessão, o CSS livre,
 *    a marca pública e o manifesto) — o portal inicial do PHP desenha a
 *    marca dentro de cada página, então a comparação é com o index.php;
 *  - a tela de Aparência (valores, temas com 5 000 linhas, unidades, galeria,
 *    exportar) contra a página do PHP;
 *  - gravar (PUT com o CSS e o mural cheios, de/para na auditoria), aplicar
 *    tema (retorno e poda na transação, com a trava), importar (arquivo
 *    realista e o de 256 KB), enviar imagem (PNG de 2 MB e SVG de 2 MB com
 *    cerca de 23 000 elementos, que passa pelo leitor restrito);
 *  - 100 páginas abertas ao mesmo tempo (troca de plantão) e 10 aplicações
 *    de tema ao mesmo tempo (a trava em fila).
 *
 * Do app novo: tempo (p50, p95, máximo), consultas ao banco por pedido
 * (contadas nas conexões do mysql2 deste processo, sem o contador global do
 * MariaDB, que as outras frentes da máquina também mexem), o pico de memória
 * do processo durante UM pedido (RSS e heap acima do que estava vivo depois
 * de uma coleta, amostrados a cada 2 ms) e o tamanho da resposta. Do PHP: o
 * tempo visto pelo cliente e, por um auto_prepend_file só deste teste, o
 * tempo e o pico de memória do próprio pedido.
 *
 * O resultado sai num JSON por medição (`MEDICAO {...}` e uma linha no
 * arquivo de MEDIR_APARENCIA_SAIDA), só com números: nenhum nome, CSS ou
 * mural, nem fictício.
 */
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Aparencia } from '@unificar/shared';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { PNG_1X1 } from '../apoio/aparencia';
import { raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { apagarBanco, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const MEDIR = process.env.MEDIR_APARENCIA === '1';
const A = Aparencia;
const COPIA = nomeDaCopia('med_apa');
const N_TEMAS = Number(process.env.MEDIR_APA_TEMAS ?? 5_000);
const N_UNIDADES = Number(process.env.MEDIR_APA_UNIDADES ?? 50);
const P = 'apa4med_';
const SENHA = 'Senha@Ficticia1';
const AP = `${API}/aparencia`;

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let admin: Sessao;
let comum: Sessao;
let php: ServidorPhp | null = null;
let cliente: ClientePhp;
let pasta = '';
let saidaPhp = '';

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

function relatar(nome: string, dados: Record<string, unknown>): void {
  const linha = JSON.stringify({ medicao: nome, ...dados });
  console.log(`MEDICAO ${linha}`);
  if (process.env.MEDIR_APARENCIA_SAIDA) appendFileSync(process.env.MEDIR_APARENCIA_SAIDA, `${linha}\n`);
}

/** Uma sequência 0..n-1 em SQL (até 10^5), para INSERT ... SELECT em lote. */
function sequencia(n: number): string {
  const d =
    '(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  return `(SELECT s FROM (SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 + e.n * 10000 AS s
            FROM ${d} a, ${d} b, ${d} c, ${d} d, ${d} e) q WHERE s < ${n})`;
}

function percentil(valores: number[], p: number): number {
  const ord = [...valores].sort((a, b) => a - b);
  return Math.round(ord[Math.min(ord.length - 1, Math.floor((p / 100) * ord.length))]! * 10) / 10;
}

const mb = (bytes: number) => Math.round((bytes / 1048576) * 10) / 10;

/** Conta as consultas deste processo: query() e execute() das conexões do mysql2. */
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

type Metodo = 'GET' | 'PUT' | 'POST' | 'DELETE';
interface Pedido {
  metodo: Metodo;
  url: string;
  sessao?: Sessao | null;
  corpo?: unknown;
  cabecalhos?: Record<string, string>;
}
function node(p: Pedido) {
  return amb.app.inject({
    method: p.metodo,
    url: p.url,
    ...(p.sessao ? comSessao(p.sessao, p.cabecalhos) : { headers: p.cabecalhos ?? {} }),
    ...(p.corpo !== undefined ? { payload: p.corpo as string } : {}),
  });
}

/** N pedidos em sequência e mais um sozinho, depois de uma coleta, para o pico de UM pedido. */
async function medirNode(pedido: Pedido | (() => Pedido), n: number, status = 200) {
  const dar = typeof pedido === 'function' ? pedido : () => pedido;
  for (let i = 0; i < 2; i++) {
    const r = await node(dar());
    expect(r.statusCode, r.body.slice(0, 300)).toBe(status);
  }
  const tempos: number[] = [];
  let bytes = 0;
  const c0 = consultas;
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const res = await node(dar());
    tempos.push(performance.now() - a);
    expect(res.statusCode, res.body.slice(0, 300)).toBe(status);
    bytes = res.rawPayload.length;
  }
  const feitas = consultas - c0;
  const { r: unico, picoRssMb, picoHeapMb } = await comPico(() => node(dar()));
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

async function medirPhp(caminho: string, n: number) {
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
    bytes = r.corpo.length;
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

/**
 * Um CSS de administrador realista: regras de verdade até ~16 KB (o teto de
 * AP41), sem o combinador `>` — que esvazia o CSS inteiro no PHP e no app
 * (PDA15).
 */
function cssRealista(): string {
  const partes: string[] = [];
  for (let i = 0; partes.join('\n').length < A.LIMITES.cssCaracteres - 200; i++) {
    partes.push(
      `.portal-module-card.cartao-${i} .card-body h3 { color: #0d5c8f; margin: 0 0 ${i % 9}px; ` +
        `border-left: 3px solid rgba(13, 92, 143, .${(i % 9) + 1}); background: url('uploads/branding/fundo-${i % 4}.png') no-repeat; }`,
    );
  }
  return partes.join('\n');
}

/** Um mural realista: parágrafos, listas, links e negrito até ~4 000 caracteres. */
function muralRealista(): string {
  const partes: string[] = [];
  for (let i = 0; partes.join('').length < A.LIMITES.muralAntesDoFiltro - 300; i++) {
    partes.push(
      `<p><strong>Aviso ${i}:</strong> texto fictício do mural com <a href="https://example.com/aviso-${i}">um link</a> ` +
        `e <em>ênfase</em>.</p><ul><li>item ${i}a</li><li>item ${i}b</li></ul>`,
    );
  }
  return partes.join('');
}

/** SVG de quase 2 MB (o teto) com elementos simples — o tipo que um editor exporta de um mapa ou ícone grande. */
function svgGrande(): Buffer {
  const partes = [
    '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">',
  ];
  let tamanho = partes[0]!.length;
  for (let i = 0; tamanho < A.LIMITES.imagemBytes - 4096; i++) {
    const p = `<path d="M${i % 1000} ${(i * 7) % 1000}l10 0 0 10z" fill="#0d5c8f" stroke="#ffffff" stroke-width="0.5"/>`;
    partes.push(p);
    tamanho += p.length + 1;
  }
  partes.push('</svg>');
  return Buffer.from(partes.join('\n'));
}

/** PNG de verdade com ~2 MB (o teto): o PNG 1×1 seguido de bytes depois do IEND, que o MIME real aceita. */
function pngGrande(): Buffer {
  return Buffer.concat([PNG_1X1, Buffer.alloc(A.LIMITES.imagemBytes - PNG_1X1.length - 1024, 7)]);
}

// ---------------------------------------------------------------------------
// Preparação: cópia do banco, volume, contas, PHP
// ---------------------------------------------------------------------------

let valoresCheios: Record<string, string> = {};

beforeAll(async () => {
  if (!MEDIR) return;
  copiarBanco(COPIA);
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { DB_NAME: COPIA, UPLOADS_DIR: raiz.uploads } });
  const { db } = amb.deps.banco;
  await criarUsuario(db, { username: `${P}adm`, senha: SENHA, admin: true, email: `${P}adm@example.com` });
  await criarUsuario(db, { username: `${P}comum`, senha: SENHA, email: `${P}comum@example.com` });

  // A marca inteira preenchida: todas as chaves com valor, o CSS e o mural cheios.
  valoresCheios = {
    ...A.PADROES_MARCA,
    ...A.TEMAS_PRONTOS[Object.keys(A.TEMAS_PRONTOS)[1] as keyof typeof A.TEMAS_PRONTOS].valores,
    name: 'Hospital Fictício da Medição',
    short_name: 'Medição',
    theme_mode: 'auto',
    theme_toggle: '1',
    sidebar_mode: 'recolhivel',
    home_greeting: '1',
    home_title: 'Bom plantão, {primeiro_nome}!',
    home_subtitle: 'Linha de apoio fictícia',
    home_layout: 'lista',
    home_message: muralRealista(),
    home_message_tone: 'aviso',
    login_message: 'Mensagem fictícia da entrada',
    login_footer: 'Rodapé fictício',
    custom_css: cssRealista(),
  };
  for (const k of A.CAMPOS_IMAGEM) delete valoresCheios[k];
  for (const [k, v] of Object.entries(valoresCheios)) {
    await db.execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES (${`brand.${k}`}, ${v})
                         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`);
  }
  // 2 000 outras linhas em settings (o LIKE 'brand.%' tem de passar por elas).
  await db.execute(
    sql.raw(`INSERT IGNORE INTO settings (setting_key, setting_value)
             SELECT CONCAT('${P}outra.', s), REPEAT('x', 40) FROM ${sequencia(2000)} q`),
  );
  // 50 unidades ativas, cada uma com as 7 chaves da identidade própria.
  await db.execute(
    sql.raw(`INSERT IGNORE INTO doc_hospitals (id, name, is_active)
             SELECT 9100 + s, CONCAT('Unidade Fictícia ', s), 1 FROM ${sequencia(N_UNIDADES)} q`),
  );
  const [hospitais] = (await db.execute(
    sql`SELECT id FROM doc_hospitals WHERE deleted_at IS NULL AND is_active = 1`,
  )) as unknown as [{ id: number }[]];
  for (const { id } of hospitais) {
    for (const k of A.CHAVES_POR_UNIDADE) {
      const v = k === 'name' ? `Unidade ${id}` : k === 'short_name' ? `U${id}` : '#9d174d';
      await db.execute(sql`INSERT INTO settings (setting_key, setting_value)
                           VALUES (${`${A.SETTINGS_MARCA.prefixoUnidade}${id}.${k}`}, ${v})
                           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`);
    }
  }
  // 5 000 temas salvos: valores completos, um em cada dez com o CSS de 16 KB.
  const pequeno = JSON.stringify({ ...valoresCheios, custom_css: '', home_message: '' });
  const grande = JSON.stringify(valoresCheios);
  await db.execute(
    sql.raw(`INSERT INTO brand_themes (name, description, values_json, is_snapshot)
             SELECT CONCAT('${P}tema ', s), 'Tema fictício da medição',
                    IF(s % 10 = 0, ${amb.deps.banco.pool.escape(grande)}, ${amb.deps.banco.pool.escape(pequeno)}), 0
               FROM ${sequencia(N_TEMAS)} q`),
  );

  admin = (await entrar(amb.app, `${P}adm`, SENHA)).sessao!;
  comum = (await entrar(amb.app, `${P}comum`, SENHA)).sessao!;
  await instalarContador(amb.deps.banco);

  // O PHP com os limites da produção e o medidor de cada pedido.
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-apa-'));
  saidaPhp = join(pasta, 'pedidos.jsonl');
  writeFileSync(
    join(pasta, 'medir.php'),
    `<?php
$GLOBALS['__medir_t0'] = hrtime(true);
memory_reset_peak_usage();
register_shutdown_function(static function (): void {
    $arquivo = getenv('APA_MEDIR_SAIDA');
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
  php = await ServidorPhp.iniciar(
    COPIA,
    { ...raiz.ambientePhp, PHP_INI_SCAN_DIR: `:${pasta}`, APA_MEDIR_SAIDA: saidaPhp },
    {
      raizPublica: raiz.publica,
      sessoesProprias: true,
      porta: Number(process.env.APA_PHP_PORTA ?? '') || undefined,
    },
  );
  cliente = new ClientePhp(php.url);
  await cliente.entrar(`${P}adm`, SENHA);
}, 900_000);

afterAll(async () => {
  if (!MEDIR) return;
  await php?.parar();
  await amb?.encerrar();
  raiz?.apagar();
  apagarBanco(COPIA);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Medições
// ---------------------------------------------------------------------------

describe.skipIf(!MEDIR)('medições da Aparência com a marca cheia, 50 unidades e 5 000 temas', () => {
  it('volume semeado', async () => {
    const [l] = (await amb.deps.banco.db.execute(
      sql`SELECT (SELECT COUNT(*) FROM brand_themes) AS t,
                 (SELECT COUNT(*) FROM settings) AS s,
                 (SELECT COUNT(*) FROM settings WHERE setting_key LIKE 'brand.%') AS b,
                 (SELECT COUNT(*) FROM doc_hospitals WHERE deleted_at IS NULL AND is_active = 1) AS u,
                 (SELECT LENGTH(setting_value) FROM settings WHERE setting_key = 'brand.custom_css') AS css,
                 (SELECT CHAR_LENGTH(setting_value) FROM settings WHERE setting_key = 'brand.home_message') AS mural`,
    )) as unknown as [{ t: number; s: number; b: number; u: number; css: number; mural: number }[]];
    const v = l[0]!;
    relatar('volume', {
      temas: Number(v.t),
      linhasSettings: Number(v.s),
      linhasBrand: Number(v.b),
      unidadesAtivas: Number(v.u),
      bytesCss: Number(v.css),
      caracteresMural: Number(v.mural),
    });
    expect(Number(v.t)).toBeGreaterThanOrEqual(N_TEMAS);
  });

  it('toda página: /me, folha da sessão, CSS livre, marca pública, manifesto (e o index.php do PHP)', async () => {
    const me = (await node({ metodo: 'GET', url: `${API}/auth/me`, sessao: comum })).json<{
      tela: Aparencia.MarcaDaTela;
    }>();
    expect(me.tela.versaoCssLivre).not.toBe('');
    relatar('pagina', {
      me: await medirNode({ metodo: 'GET', url: `${API}/auth/me`, sessao: comum }, 200),
      folhaDaSessao: await medirNode({ metodo: 'GET', url: '/app/marca-sessao.css', sessao: comum }, 200),
      folhaDoPortal: await medirNode({ metodo: 'GET', url: '/app/marca.css' }, 200),
      cssLivre: await medirNode(
        { metodo: 'GET', url: `/app/css-livre.css?v=${me.tela.versaoCssLivre}` },
        200,
      ),
      marcaPublica: await medirNode({ metodo: 'GET', url: `${API}/marca` }, 200),
      manifesto: await medirNode({ metodo: 'GET', url: '/app/manifest.webmanifest' }, 200),
      php: {
        inicio: await medirPhp('index.php', 30),
        cssLivre: await medirPhp('index.php?m=auth&a=brand_css', 30),
      },
    });
  }, 600_000);

  it('a tela de Aparência: valores, temas (5 000), unidades (50), galeria, exportar, valores de um tema', async () => {
    const [t] = (await amb.deps.banco.db.execute(
      sql`SELECT id FROM brand_themes WHERE values_json LIKE '%portal-module-card%' ORDER BY id DESC LIMIT 1`,
    )) as unknown as [{ id: number }[]];
    const lista = (await node({ metodo: 'GET', url: `${AP}/temas`, sessao: admin })).json<{
      proprios: unknown[];
      retornos: unknown[];
    }>();
    relatar('tela', {
      temasListados: lista.proprios.length + lista.retornos.length,
      valores: await medirNode({ metodo: 'GET', url: AP, sessao: admin }, 50),
      temas: await medirNode({ metodo: 'GET', url: `${AP}/temas`, sessao: admin }, 50),
      unidades: await medirNode({ metodo: 'GET', url: `${AP}/unidades`, sessao: admin }, 50),
      galeria: await medirNode({ metodo: 'GET', url: `${AP}/galeria`, sessao: admin }, 50),
      exportar: await medirNode({ metodo: 'GET', url: `${AP}/exportar`, sessao: admin }, 50),
      valoresDeUmTema: await medirNode(
        { metodo: 'GET', url: `${AP}/temas/${t[0]!.id}/valores`, sessao: admin },
        50,
      ),
      php: {
        aparencia: await medirPhp('index.php?m=admin&a=appearance', 10),
        galeria: await medirPhp('index.php?m=admin&a=surfaces', 10),
      },
    });
  }, 600_000);

  it('gravar: PUT com o CSS e o mural cheios (filtro, de/para, auditoria) e o "Salvar" do PHP', async () => {
    let i = 0;
    const res = await medirNode(
      () => ({
        metodo: 'PUT',
        url: AP,
        sessao: admin,
        // Uma mudança de verdade a cada pedido (o de/para não fica vazio).
        corpo: { ...valoresCheios, home_subtitle: `Linha de apoio ${i++}` },
      }),
      30,
    );
    relatar('gravar', { node: res });
  }, 600_000);

  it('aplicar tema (retorno e poda na transação) e excluir', async () => {
    const [ids] = (await amb.deps.banco.db.execute(
      sql`SELECT id FROM brand_themes WHERE is_snapshot = 0 ORDER BY id DESC LIMIT 40`,
    )) as unknown as [{ id: number }[]];
    let k = 0;
    const aplicar = await medirNode(
      () => ({ metodo: 'POST', url: `${AP}/temas/${ids[k++ % ids.length]!.id}/aplicar`, sessao: admin }),
      30,
    );
    const [ret] = (await amb.deps.banco.db.execute(
      sql`SELECT COUNT(*) AS n FROM brand_themes WHERE is_snapshot = 1`,
    )) as unknown as [{ n: number }[]];
    expect(Number(ret[0]!.n)).toBe(A.LIMITES.retornosGuardados);
    relatar('aplicar', { node: aplicar, retornosNoFim: Number(ret[0]!.n) });
  }, 600_000);

  it('importar: arquivo realista (o exportado) e o de 256 KB', async () => {
    const exportado = (await node({ metodo: 'GET', url: `${AP}/exportar`, sessao: admin })).rawPayload;
    const arquivo = (bytes: Buffer) => {
      const m = multipart({}, { theme_file: { nome: 'tema.json', tipo: 'application/json', bytes } });
      return (): Pedido => ({
        metodo: 'POST',
        url: `${AP}/importar`,
        sessao: admin,
        corpo: m.payload,
        cabecalhos: m.headers,
      });
    };
    // 256 KB: o exportado com espaços até o teto (JSON válido, o maior que passa).
    const cheio = Buffer.concat([
      exportado.subarray(0, exportado.length - 1),
      Buffer.alloc(A.LIMITES.arquivoTemaBytes - exportado.length - 16, 0x20),
      Buffer.from('}'),
    ]);
    relatar('importar', {
      kbRealista: Math.round(exportado.length / 102.4) / 10,
      realista: await medirNode(arquivo(exportado), 20),
      teto256Kb: await medirNode(arquivo(cheio), 20),
    });
  }, 600_000);

  it('enviar imagem: PNG de 2 MB e SVG de 2 MB (cerca de 23 000 elementos)', async () => {
    const enviar = (campo: string, nome: string, bytes: Buffer, tipo: string) => {
      const m = multipart({}, { arquivo: { nome, tipo, bytes } });
      return (): Pedido => ({
        metodo: 'POST',
        url: `${AP}/imagens/${campo}`,
        sessao: admin,
        corpo: m.payload,
        cabecalhos: m.headers,
      });
    };
    const svg = svgGrande();
    relatar('imagens', {
      kbPng: Math.round(pngGrande().length / 102.4) / 10,
      kbSvg: Math.round(svg.length / 102.4) / 10,
      elementosSvg: svg.toString('utf8').split('<path ').length - 1,
      png: await medirNode(enviar('login_bg', 'fundo.png', pngGrande(), 'image/png'), 10),
      svg: await medirNode(enviar('logo', 'logo.svg', svg, 'image/svg+xml'), 10),
    });
  }, 600_000);

  it('100 páginas ao mesmo tempo (troca de plantão): /me + folha da sessão + CSS livre', async () => {
    const me = (await node({ metodo: 'GET', url: `${API}/auth/me`, sessao: comum })).json<{
      tela: Aparencia.MarcaDaTela;
    }>();
    const pagina = () =>
      Promise.all([
        node({ metodo: 'GET', url: `${API}/auth/me`, sessao: comum }),
        node({ metodo: 'GET', url: '/app/marca-sessao.css', sessao: comum }),
        node({ metodo: 'GET', url: `/app/css-livre.css?v=${me.tela.versaoCssLivre}` }),
      ]);
    const c0 = consultas;
    const a = performance.now();
    const { r, picoRssMb, picoHeapMb } = await comPico(() =>
      Promise.all(Array.from({ length: 100 }, pagina)),
    );
    const total = performance.now() - a;
    expect(r.flat().every((x) => x.statusCode === 200)).toBe(true);
    relatar('cem-paginas', {
      pedidos: 300,
      totalMs: Math.round(total),
      consultas: consultas - c0,
      picoRssMb,
      picoHeapMb,
    });
  }, 600_000);

  it('10 aplicações de tema ao mesmo tempo (a trava em fila)', async () => {
    const [ids] = (await amb.deps.banco.db.execute(
      sql`SELECT id FROM brand_themes WHERE is_snapshot = 0 ORDER BY id LIMIT 10`,
    )) as unknown as [{ id: number }[]];
    const a = performance.now();
    const respostas = await Promise.all(
      ids.map(({ id }) => node({ metodo: 'POST', url: `${AP}/temas/${id}/aplicar`, sessao: admin })),
    );
    const total = performance.now() - a;
    expect(respostas.map((r) => r.statusCode)).toEqual(respostas.map(() => 200));
    const [ret] = (await amb.deps.banco.db.execute(
      sql`SELECT COUNT(*) AS n FROM brand_themes WHERE is_snapshot = 1`,
    )) as unknown as [{ n: number }[]];
    expect(Number(ret[0]!.n)).toBeLessThanOrEqual(A.LIMITES.retornosGuardados);
    relatar('dez-aplicacoes', { totalMs: Math.round(total), retornosNoFim: Number(ret[0]!.n) });
  }, 600_000);

  it('o "Salvar aparência" do PHP com a marca cheia, para comparar com o PUT', async () => {
    const pagina = await cliente.get('index.php?m=admin&a=appearance');
    expect(pagina.status).toBe(200);
    const desde = tamanhoPhp();
    const tempos: number[] = [];
    for (let i = 0; i < 10; i++) {
      const a = performance.now();
      const r = await cliente.postar('index.php?m=admin&a=appearance_save', {
        op: 'save',
        ...valoresCheios,
        home_subtitle: `Linha de apoio PHP ${i}`,
      });
      tempos.push(performance.now() - a);
      expect(r.status).toBeLessThan(500);
    }
    const doServidor = linhasPhp(desde);
    relatar('gravar-php', {
      pedidos: 10,
      p50Ms: percentil(tempos, 50),
      p95Ms: percentil(tempos, 95),
      picoMemoriaMb: doServidor.length ? Math.max(...doServidor.map((l) => l.picoMb)) : null,
    });
  }, 600_000);
});
