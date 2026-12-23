/**
 * MEDIÇÕES dos Documentos, parte 2 (docs/porte-documentos-parte2.md §16.5,
 * etapa Integrar) — não rodam no `pnpm test`: só com MEDIR_DOC2=1.
 *
 *   MEDIR_DOC2=1 MEDIR_DOC2_SAIDA=<arquivo> DB_NAME=<banco de testes> UNIFICAR_DB_NAME=<banco de testes> \
 *     npx vitest run test/integracao/documentos2-medicoes.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim), com volume de um
 * hospital grande e fictício: 2 000 indicadores com 24 meses cada, um
 * indicador com 60 000 lançamentos diários e duas variáveis (acima do teto
 * DOCUMENTOS_SERIE_MAX_PONTOS), 3 000 ações de planos e 3 000 documentos
 * controlados (300 vencendo, 150 vencidos). Medidos, pela API de verdade
 * (app.inject, a mesma pilha do servidor): o tempo (mediana e máximo de 5
 * pedidos depois de um de aquecimento), a memória do processo (pico de RSS
 * e heap durante os pedidos, acima do repouso) e as consultas ao banco por
 * pedido. Também: 5 visualizações do indicador grande ao mesmo tempo, a
 * importação de 5 000 linhas (o teto) e a rotina de vencimento com 10
 * gestores — no Node (a tarefa, com o envio ligado: enfileira) e no PHP
 * (`cron.php --module=documentos`, que manda cada e-mail na hora a um SMTP
 * de teste local), numa segunda cópia. O resultado sai num JSON por medição
 * (`MEDICAO {...}`, só números) e, com MEDIR_DOC2_SAIDA, também nesse
 * arquivo. Dados fictícios.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { gestoresDosDocumentos } from '../../src/modulos/documentos/indicadores/destinatarios';
import { executarVencimentos } from '../../src/modulos/documentos/indicadores/vencimentos';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';
import { apagarBanco, bancoDaCopia, copiarBanco, definirSettings, nomeDaCopia } from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';

const MEDIR = process.env.MEDIR_DOC2 === '1';
const N_IND = Number(process.env.MEDIR_DOC2_INDICADORES ?? 2000);
const N_GRANDE = Number(process.env.MEDIR_DOC2_SERIE ?? 60000);
const N_ACOES = Number(process.env.MEDIR_DOC2_ACOES ?? 3000);
const N_DOCS = Number(process.env.MEDIR_DOC2_DOCUMENTOS ?? 3000);
const N_VENCENDO = 300;
const N_VENCIDOS = 150;
const N_GESTORES = 10;
const COPIA = nomeDaCopia('med_doc2');
const COPIA_PHP = nomeDaCopia('med_doc2_php');
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const P = 'Medição-doc2 ';

let amb: AmbienteTeste;
let sessao: Sessao;
let grande = 0;
let paraImportar = 0;
let pasta = '';
const abertos: Banco[] = [];

function relatar(nome: string, dados: Record<string, unknown>): void {
  const linha = JSON.stringify({ medicao: nome, ...dados });
  console.log(`MEDICAO ${linha}`);
  if (process.env.MEDIR_DOC2_SAIDA) appendFileSync(process.env.MEDIR_DOC2_SAIDA, `${linha}\n`);
}

/** Uma sequência 0..n-1 em SQL (até 10^6), para INSERT ... SELECT em lote. */
function sequencia(n: number): string {
  const d =
    '(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  return `(SELECT s FROM (SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 + e.n * 10000 + f.n * 100000 AS s
            FROM ${d} a, ${d} b, ${d} c, ${d} d, ${d} e, ${d} f) q WHERE s < ${n})`;
}

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

/** Conta as consultas que o processo manda ao banco (query e execute de toda conexão mysql2). */
const contador = { n: 0 };
async function contarConsultas(b: Banco): Promise<void> {
  const c = await b.pool.getConnection();
  const nucleo = (c as unknown as { connection: object }).connection;
  c.release();
  let proto: Record<string, unknown> | null = Object.getPrototypeOf(nucleo) as Record<string, unknown>;
  while (proto && !(Object.hasOwn(proto, 'query') && Object.hasOwn(proto, 'execute'))) {
    proto = Object.getPrototypeOf(proto) as Record<string, unknown> | null;
  }
  if (!proto) throw new Error('não achei a conexão do mysql2');
  for (const m of ['query', 'execute'] as const) {
    const original = proto[m] as (...a: unknown[]) => unknown;
    if ((original as { contado?: boolean }).contado) continue;
    const contado = function (this: unknown, ...a: unknown[]) {
      contador.n++;
      return original.apply(this, a);
    };
    (contado as { contado?: boolean }).contado = true;
    proto[m] = contado;
  }
}

interface Amostra {
  ms: number[];
  consultas: number;
  rssPicoMb: number;
  heapPicoMb: number;
  status: number;
  bytes: number;
}

const mb = (b: number) => Math.round((b / 1024 / 1024) * 10) / 10;
const mediana = (v: number[]) => {
  const o = [...v].sort((a, b) => a - b);
  return Math.round(o[Math.floor(o.length / 2)]! * 10) / 10;
};

/** Um pedido medido: 1 de aquecimento + `vezes`; tempo, consultas (do último), pico de memória acima do repouso. */
async function medir(
  pedir: () => Promise<{ statusCode: number; rawPayload: Buffer }>,
  vezes = 5,
): Promise<Amostra> {
  await pedir();
  global.gc?.();
  const base = process.memoryUsage();
  let rss = base.rss;
  let heap = base.heapUsed;
  const sonda = setInterval(() => {
    const m = process.memoryUsage();
    rss = Math.max(rss, m.rss);
    heap = Math.max(heap, m.heapUsed);
  }, 5);
  const ms: number[] = [];
  let consultas = 0;
  let status = 0;
  let bytes = 0;
  try {
    for (let i = 0; i < vezes; i++) {
      const antes = contador.n;
      const t = performance.now();
      const r = await pedir();
      ms.push(performance.now() - t);
      consultas = contador.n - antes;
      status = r.statusCode;
      bytes = r.rawPayload.length;
      const m = process.memoryUsage();
      rss = Math.max(rss, m.rss);
      heap = Math.max(heap, m.heapUsed);
    }
  } finally {
    clearInterval(sonda);
  }
  return {
    ms,
    consultas,
    rssPicoMb: mb(rss - base.rss),
    heapPicoMb: mb(heap - base.heapUsed),
    status,
    bytes,
  };
}

function resumo(a: Amostra): Record<string, unknown> {
  return {
    status: a.status,
    medianaMs: mediana(a.ms),
    maximoMs: Math.round(Math.max(...a.ms)),
    consultas: a.consultas,
    rssPicoMb: a.rssPicoMb,
    heapPicoMb: a.heapPicoMb,
    respostaKb: Math.round(a.bytes / 1024),
  };
}

function get(url: string) {
  const s = comSessao(sessao);
  return () => amb.app.inject({ method: 'GET', url, cookies: s.cookies, headers: s.headers });
}

async function semear(b: Banco): Promise<void> {
  const db = b.db;
  const setores: number[] = [];
  for (let i = 0; i < 10; i++) {
    const [r] = (await db.execute(
      sql`INSERT INTO doc_sectors (hospital_id, name, code, description, is_active)
          VALUES (1, ${`${P}Setor ${i}`}, ${`MD${i}`}, '', 1)`,
    )) as unknown as [{ insertId: number }];
    setores.push(r.insertId);
  }
  const s0 = setores[0]!;
  // 2 000 indicadores de valor direto, 24 meses cada.
  await db.execute(
    sql.raw(`INSERT INTO doc_indicators (hospital_id, sector_id, name, type, unit, goal, goal_numeric, goal_direction,
                                         goal_tolerance, chart_type, category, decimal_places)
             SELECT 1, ${s0} + (s MOD 10), CONCAT('${P}Indicador ', LPAD(s, 5, '0')), 'monthly', '%', '90', 90,
                    'higher_better', 2, 'line', CONCAT('${P}Categoria ', s MOD 12), 2
               FROM ${sequencia(N_IND)} q`),
  );
  await db.execute(
    sql.raw(`INSERT INTO doc_indicator_data (indicator_id, reference_date, value)
             SELECT i.id, DATE_SUB('2026-12-01', INTERVAL m.s MONTH), 80 + ((i.id * 7 + m.s * 3) MOD 20)
               FROM doc_indicators i JOIN ${sequencia(24)} m
              WHERE i.name LIKE '${P}Indicador %'`),
  );
  // O indicador grande: fórmula com duas variáveis e 60 000 dias.
  const [g] = (await db.execute(
    sql`INSERT INTO doc_indicators (hospital_id, sector_id, name, type, unit, goal, goal_numeric, goal_direction,
                                    goal_tolerance, formula, variables, chart_type, category, decimal_places)
        VALUES (1, ${s0}, ${`${P}Grande`}, 'daily', '%', '5', 5, 'lower_better', 1, 'a / b * 100', 'a,b', 'line',
                ${`${P}Categoria grande`}, 2)`,
  )) as unknown as [{ insertId: number }];
  grande = g.insertId;
  const varA = linhas<{ insertId: number }>(
    await db.execute(
      sql`INSERT INTO doc_indicator_variables (indicator_id, code, label, unit, display_order)
          VALUES (${grande}, 'a', 'Eventos fictícios', 'eventos', 0)`,
    ),
  );
  const idA = (varA as unknown as { insertId: number }).insertId;
  const varB = linhas<{ insertId: number }>(
    await db.execute(
      sql`INSERT INTO doc_indicator_variables (indicator_id, code, label, unit, display_order)
          VALUES (${grande}, 'b', 'Pacientes-dia fictícios', 'pacientes', 1)`,
    ),
  );
  const idB = (varB as unknown as { insertId: number }).insertId;
  await db.execute(
    sql.raw(`INSERT INTO doc_indicator_data (indicator_id, reference_date, value, observations)
             SELECT ${grande}, DATE_SUB('2026-12-22', INTERVAL s DAY), ROUND(((s MOD 9) + 1) / (100 + (s MOD 50)) * 100, 4),
                    IF(s MOD 10 = 0, 'Observação fictícia', NULL)
               FROM ${sequencia(N_GRANDE)} q`),
  );
  await db.execute(
    sql.raw(`INSERT INTO doc_indicator_data_values (data_id, variable_id, value)
             SELECT d.id, ${idA}, (DATEDIFF('2026-12-22', d.reference_date) MOD 9) + 1
               FROM doc_indicator_data d WHERE d.indicator_id = ${grande}`),
  );
  await db.execute(
    sql.raw(`INSERT INTO doc_indicator_data_values (data_id, variable_id, value)
             SELECT d.id, ${idB}, 100 + (DATEDIFF('2026-12-22', d.reference_date) MOD 50)
               FROM doc_indicator_data d WHERE d.indicator_id = ${grande}`),
  );
  // O indicador que recebe a importação (vazio, as mesmas variáveis).
  const [imp] = (await db.execute(
    sql`INSERT INTO doc_indicators (hospital_id, sector_id, name, type, formula, variables, goal_direction)
        VALUES (1, ${s0}, ${`${P}Importação`}, 'daily', 'a / b * 100', 'a,b', 'lower_better')`,
  )) as unknown as [{ insertId: number }];
  paraImportar = imp.insertId;
  await db.execute(
    sql`INSERT INTO doc_indicator_variables (indicator_id, code, label, display_order)
        VALUES (${paraImportar}, 'a', 'Eventos', 0), (${paraImportar}, 'b', 'Pacientes-dia', 1)`,
  );
  // 3 000 ações de planos, metade atrasadas.
  await db.execute(
    sql.raw(`INSERT INTO doc_indicator_actions (indicator_id, title, description, action_type, responsible, due_date, status)
             SELECT (SELECT MIN(id) FROM doc_indicators WHERE name LIKE '${P}Indicador %') + (s MOD ${N_IND}),
                    CONCAT('${P}Ação ', s), 'Descrição fictícia da ação de melhoria.', 'corrective', 'Qualidade (fictício)',
                    DATE_ADD(CURDATE(), INTERVAL (s MOD 60) - 30 DAY), ELT(1 + (s MOD 3), 'pending', 'in_progress', 'done')
               FROM ${sequencia(N_ACOES)} q`),
  );
  // 3 000 documentos controlados: 300 vencendo em 1..29 dias, 150 vencidos, o resto longe.
  await db.execute(
    sql.raw(`INSERT INTO doc_documents (hospital_id, sector_id, title, category, is_controlled, status, expiration_date,
                                        notify_days_before, source, responsible)
             SELECT 1, ${s0} + (s MOD 10), CONCAT('${P}Documento ', s), 'POPs', 1, 'approved',
                    CASE WHEN s < ${N_VENCENDO} THEN DATE_ADD(CURDATE(), INTERVAL 1 + (s MOD 29) DAY)
                         WHEN s < ${N_VENCENDO + N_VENCIDOS} THEN DATE_SUB(CURDATE(), INTERVAL 1 + (s MOD 40) DAY)
                         ELSE DATE_ADD(CURDATE(), INTERVAL 200 + (s MOD 300) DAY) END,
                    30, 'upload', 'Qualidade (fictício)'
               FROM ${sequencia(N_DOCS)} q`),
  );
}

beforeAll(async () => {
  if (!MEDIR) return;
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-doc2-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  copiarBanco(COPIA);
  const b = bancoDaCopia(COPIA);
  abertos.push(b);
  await semear(b);
  const hash = await gerarHashSenha(SENHA);
  await definirModuloAtivo(b.db, 'documentos', true);
  const admin = await criarUsuario(b.db, {
    username: 'medicao_doc2_admin',
    hash,
    nome: 'Pessoa Fictícia Medição',
    email: 'medicao.doc2@example.com',
    admin: true,
  });
  for (let i = 0; i < N_GESTORES; i++) {
    const id = await criarUsuario(b.db, {
      username: `medicao_doc2_gestor${i}`,
      hash,
      nome: `Gestor Fictício ${i}`,
      email: `medicao.gestor${i}@example.com`,
    });
    await conceder(b.db, 'user', id, 'documentos', ['documents.approve']);
  }
  expect(admin).toBeGreaterThan(0);
  await definirSettings(b.db, {
    'mail.enabled': '1',
    'mail.host': '127.0.0.1',
    'mail.port': '9',
    'mail.encryption': '',
    'mail.user': '',
    'mail.pass': '',
    'mail.from': 'portal@example.com',
    'mail.from_name': 'Portal Fictício',
    'mail.fallback_mail': '0',
  });
  // A cópia do PHP sai daqui, já semeada (a rotina é comparada no mesmo estado).
  copiarBanco(COPIA_PHP, COPIA);
  amb = await montarAmbiente({ extra: { DB_NAME: COPIA } });
  await limparTentativas(amb.deps);
  const r = await entrar(amb.app, 'medicao_doc2_admin', SENHA);
  if (!r.sessao) throw new Error('login da medição falhou');
  sessao = r.sessao;
  await contarConsultas(amb.deps.banco);
}, 600_000);

afterAll(async () => {
  if (amb) await amb.encerrar();
  for (const b of abertos) await b.encerrar();
  if (!MEDIR) return;
  apagarBanco(COPIA);
  apagarBanco(COPIA_PHP);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe.skipIf(!MEDIR)('medições dos Documentos, parte 2 (§16.5)', () => {
  it('telas: lista, Dashboard, visualização, série, exportações e planos', async () => {
    const casos: [string, string][] = [
      ['lista de indicadores (2 001, teto 500)', `${DOC}/indicadores`],
      ['lista filtrada (busca)', `${DOC}/indicadores?busca=${encodeURIComponent('Indicador 0001')}`],
      ['Dashboard', `${DOC}/painel`],
      ['visualização do indicador grande', `${DOC}/indicadores/${grande}`],
      ['série JSON do indicador grande', `${DOC}/indicadores/${grande}/serie`],
      ['exportação CSV (10 000)', `${DOC}/indicadores/${grande}/exportar?formato=csv`],
      ['exportação JSON', `${DOC}/indicadores/${grande}/exportar?formato=json`],
      ['planos de ação (3 000, teto 1 000)', `${DOC}/planos-de-acao`],
      ['formulário de lançamento', `${DOC}/indicadores/${grande}/lancamento`],
      ['modelos', `${DOC}/indicadores/modelos`],
    ];
    for (const [nome, url] of casos) {
      const a = await medir(get(url));
      relatar(nome, resumo(a));
      expect(a.status, nome).toBe(200);
    }
  }, 600_000);

  it('5 visualizações do indicador grande ao mesmo tempo (memória do processo)', async () => {
    global.gc?.();
    const base = process.memoryUsage();
    let rss = base.rss;
    let heap = base.heapUsed;
    const sonda = setInterval(() => {
      const m = process.memoryUsage();
      rss = Math.max(rss, m.rss);
      heap = Math.max(heap, m.heapUsed);
    }, 5);
    const antes = contador.n;
    const t = performance.now();
    const rs = await Promise.all(Array.from({ length: 5 }, () => get(`${DOC}/indicadores/${grande}`)()));
    const ms = performance.now() - t;
    clearInterval(sonda);
    relatar('5 visualizações simultâneas', {
      status: [...new Set(rs.map((r) => r.statusCode))],
      totalMs: Math.round(ms),
      consultas: contador.n - antes,
      rssPicoMb: mb(rss - base.rss),
      heapPicoMb: mb(heap - base.heapUsed),
    });
    expect(rs.every((r) => r.statusCode === 200)).toBe(true);
  }, 300_000);

  it('gravar: um lançamento no indicador grande e a importação de 5 000 linhas', async () => {
    const s = comSessao(sessao);
    let dia = 0;
    const lancar = () => {
      dia++;
      return amb.app.inject({
        method: 'POST',
        url: `${DOC}/indicadores/${grande}/lancamentos`,
        cookies: s.cookies,
        headers: { ...s.headers, 'content-type': 'application/json' },
        payload: JSON.stringify({
          data: `2027-01-${String(dia).padStart(2, '0')}`,
          valoresVariaveis: { a: '3', b: '120' },
          observacoes: 'Lançamento fictício da medição.',
        }),
      });
    };
    const l = await medir(lancar);
    relatar('lançamento no indicador grande', resumo(l));
    expect(l.status).toBe(200);

    const csv = ['data;a;b;observacoes'];
    for (let i = 0; i < 5000; i++) {
      const d = new Date(Date.UTC(2000, 0, 1) + i * 86_400_000);
      const br = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
      csv.push(`${br};${(i % 9) + 1};${100 + (i % 50)};linha fictícia ${i}`);
    }
    const corpo = multipart(
      {},
      { arquivo: { nome: 'medicao.csv', tipo: 'text/csv', bytes: Buffer.from(csv.join('\n'), 'utf8') } },
    );
    const importar = () =>
      amb.app.inject({
        method: 'POST',
        url: `${DOC}/indicadores/${paraImportar}/importacao`,
        cookies: s.cookies,
        headers: { ...s.headers, ...corpo.headers },
        payload: corpo.payload,
      });
    const imp = await medir(importar, 2);
    relatar('importação de 5 000 linhas', {
      ...resumo(imp),
      arquivoKb: Math.round(corpo.payload.length / 1024),
    });
    expect(imp.status).toBe(200);
    const [n] = linhas<{ n: number }>(
      await amb.deps.banco.db.execute(
        sql`SELECT COUNT(*) AS n FROM doc_indicator_data WHERE indicator_id = ${paraImportar} AND deleted_at IS NULL`,
      ),
    );
    expect(Number(n!.n)).toBe(5000);
  }, 300_000);

  it('rotina de vencimento: 300 vencendo × 10 gestores (Node enfileira; PHP manda na hora)', async () => {
    const saida: string[] = [];
    // Os 10 gestores e os administradores do banco de testes (o `admin` do
    // banco-local e o da medição): todos têm documents.approve (DI98).
    const destinatarios = (await gestoresDosDocumentos(amb.deps.banco.db)).length;
    expect(destinatarios).toBeGreaterThanOrEqual(N_GESTORES);
    global.gc?.();
    const base = process.memoryUsage();
    let rss = base.rss;
    const sonda = setInterval(() => (rss = Math.max(rss, process.memoryUsage().rss)), 5);
    const antes = contador.n;
    let t = performance.now();
    const r = await executarVencimentos(amb.deps.banco, amb.deps.config, {
      simular: false,
      linha: (l) => saida.push(l),
    });
    const msNode = performance.now() - t;
    clearInterval(sonda);
    const consultas = contador.n - antes;
    t = performance.now();
    const r2 = await executarVencimentos(amb.deps.banco, amb.deps.config, {
      simular: false,
      linha: () => {},
    });
    const msSegunda = performance.now() - t;
    relatar('rotina de vencimento (Node)', {
      destinatarios,
      ...r.contagens,
      ms: Math.round(msNode),
      consultas,
      rssPicoMb: mb(rss - base.rss),
      segundaRodadaMs: Math.round(msSegunda),
      segundaRodadaNotificacoes: r2.contagens.notificacoes,
    });
    expect(r.contagens.notificacoes).toBe(N_VENCENDO * destinatarios);
    expect(r2.contagens.notificacoes).toBe(0);

    // O cron do PHP na outra cópia, com o SMTP de teste.
    const smtp = await SmtpFalso.iniciar();
    try {
      const b = bancoDaCopia(COPIA_PHP);
      abertos.push(b);
      await definirSettings(b.db, { 'mail.port': String(smtp.porta) });
      const config = join(pasta, 'config.php');
      writeFileSync(
        config,
        `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};
$c['backup']['path'] = ${JSON.stringify(join(pasta, 'backups'))};
return $c;
`,
      );
      t = performance.now();
      const php = await new Promise<{ codigo: number | null; saida: string }>((ok, falha) => {
        const filho = spawn(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'cron.php'), '--module=documentos'], {
          cwd: RAIZ,
          env: { ...process.env, UNIFICAR_CONFIG: config, UNIFICAR_DB_NAME: COPIA_PHP },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let texto = '';
        filho.stdout.on('data', (d: Buffer) => (texto += d.toString('utf8')));
        filho.stderr.on('data', (d: Buffer) => (texto += d.toString('utf8')));
        filho.on('error', falha);
        filho.on('close', (codigo) => ok({ codigo, saida: texto }));
      });
      const msPhp = performance.now() - t;
      const notificacoes = Number(/Notificações criadas: (\d+)/.exec(php.saida)?.[1] ?? -1);
      const emails = Number(/E-mails enviados: (\d+)/.exec(php.saida)?.[1] ?? -1);
      relatar('rotina de vencimento (PHP, cron.php)', {
        codigo: php.codigo,
        ms: Math.round(msPhp),
        notificacoes,
        emails,
        recebidosPeloSmtp: smtp.mensagens.length,
      });
      expect(php.codigo).toBe(0);
      expect(notificacoes).toBe(N_VENCENDO * destinatarios);
    } finally {
      await smtp.parar();
    }
  }, 900_000);
});
