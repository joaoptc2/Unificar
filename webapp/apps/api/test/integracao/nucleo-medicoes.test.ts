/**
 * MEDIÇÕES dos serviços do núcleo (docs/porte-nucleo.md §15.5, etapa
 * Integrar) — não rodam no `pnpm test`: só com MEDIR_NUCLEO=1 e depois do
 * build da API (usam o `dist/tarefas.js` de verdade):
 *
 *   pnpm --filter @unificar/api build
 *   MEDIR_NUCLEO=1 MEDIR_NUCLEO_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     npx vitest run test/integracao/nucleo-medicoes.test.ts
 *
 * Tudo em CÓPIAS do banco de testes (apagadas no fim) e com o SMTP de teste
 * local; o resultado sai num JSON por medição (`MEDICAO {...}` e uma linha no
 * arquivo de MEDIR_NUCLEO_SAIDA), só com números.
 *
 *  1. Fila: 300 mensagens com a casca, pelo comando `fila-email` (tempo,
 *     pico de memória do processo, conexões SMTP), com o SMTP respondendo na
 *     hora e com 50 ms por mensagem; o MailQueue::process(300) do PHP na
 *     mesma fila, para comparar.
 *  2. Limpeza: tabelas grandes (auditoria com mais de 500 000 linhas
 *     vencidas — o teto por alvo —, tentativas de login, notificações e
 *     fila), pelo comando `limpeza` (tempo, pico de memória, lotes) com uma
 *     sonda que grava e lê no banco a cada 100 ms durante a limpeza (o
 *     portal continua respondendo?); o Cleanup::run do PHP na outra cópia.
 *  3. Feed do sino: uma pessoa com 10 000 notificações (30% não lidas) e
 *     outras 50 000 de outras pessoas: consultas por pedido, tempo (p50, p95,
 *     máximo) de 300 pedidos e o plano das duas consultas; o
 *     Notifications::feed do PHP no mesmo banco, para comparar.
 */
import { execFile, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { agoraSaoPaulo } from '../../src/nucleo/datas';
import { cifrarSegredo } from '../../src/nucleo/email/segredo';
import { montarAmbiente } from '../apoio/ambiente';
import { criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar } from '../apoio/http';
import {
  APP_KEY_TESTE,
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';

const MEDIR = process.env.MEDIR_NUCLEO === '1';
const DIST = resolve(fileURLToPath(new URL('../../dist/tarefas.js', import.meta.url)));
const COPIAS = ['med_fila_node', 'med_fila_php', 'med_limp', 'med_limp_node', 'med_limp_php', 'med_feed'].map(
  (s) => nomeDaCopia(s),
);
const [FILA_NODE, FILA_PHP, LIMP_BASE, LIMP_NODE, LIMP_PHP, FEED] = COPIAS as [
  string,
  string,
  string,
  string,
  string,
  string,
];
const abertos: Banco[] = [];
let pasta = '';

function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

/** Uma linha JSON por medição: na saída do teste e, com MEDIR_NUCLEO_SAIDA, também nesse arquivo. */
function relatar(nome: string, dados: Record<string, unknown>): void {
  const linha = JSON.stringify({ medicao: nome, ...dados });
  console.log(`MEDICAO ${linha}`);
  if (process.env.MEDIR_NUCLEO_SAIDA) appendFileSync(process.env.MEDIR_NUCLEO_SAIDA, `${linha}\n`);
}

/** Uma sequência 0..n-1 em SQL (até 10^6), para INSERT ... SELECT em lote. */
function sequencia(n: number): string {
  const d =
    '(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  return `(SELECT s FROM (SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 + e.n * 10000 + f.n * 100000 AS s
            FROM ${d} a, ${d} b, ${d} c, ${d} d, ${d} e, ${d} f) q WHERE s < ${n})`;
}

/** O PHP com o config de teste num banco: devolve o JSON que o trecho imprimir. */
function php(banco: string, trecho: string, config = CONFIG_PHP): Record<string, unknown> {
  const saida = execFileSync(
    process.env.PHP_BIN ?? 'php',
    [
      '-r',
      `require ${JSON.stringify(join(RAIZ, 'scripts/_cli.php'))}; require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))}; ${trecho}`,
    ],
    {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_CONFIG: config, UNIFICAR_DB_NAME: banco },
    },
  );
  return JSON.parse(saida.slice(saida.indexOf('{'))) as Record<string, unknown>;
}

function percentil(valores: number[], p: number): number {
  const ord = [...valores].sort((a, b) => a - b);
  return Math.round(ord[Math.min(ord.length - 1, Math.floor((p / 100) * ord.length))]! * 10) / 10;
}

beforeAll(() => {
  if (!MEDIR) return;
  if (!existsSync(DIST)) throw new Error('Rode o build da API antes (pnpm --filter @unificar/api build).');
  pasta = mkdtempSync(join(tmpdir(), 'medicoes-nucleo-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
});

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  if (!MEDIR) return;
  for (const c of COPIAS) apagarBanco(c);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe.skipIf(!MEDIR)('medições do núcleo (§15.5)', () => {
  it('fila: 300 mensagens pelo comando (tempo, memória, conexões SMTP) × MailQueue::process', async () => {
    const corpo =
      '<p>Olá, este é um aviso fictício do portal.</p>' +
      `<p>${'O documento fictício vence em 5 dias; revise e publique a nova versão. '.repeat(20)}</p>` +
      '<ul><li>Setor: Enfermagem</li><li>Categoria: POP</li></ul><p><a href="https://exemplo.test/app/documentos/1">Abrir</a></p>';
    const servidor = await SmtpFalso.iniciar({});
    try {
      copiarBanco(FILA_NODE);
      const base = abrir(FILA_NODE);
      await base.db.execute(sql`DELETE FROM mail_queue`);
      await base.db.execute(
        sql.raw(`INSERT INTO mail_queue (to_email, subject, body_html, module)
                 SELECT CONCAT('medicao.', s, '@example.com'), CONCAT('Aviso fictício ', s), '${corpo}', 'documentos'
                   FROM ${sequencia(300)} x`),
      );
      const configurar = async (b: Banco) => {
        await definirSettings(b.db, {
          'mail.enabled': '1',
          'mail.host': '127.0.0.1',
          'mail.port': String(servidor.porta),
          'mail.encryption': '',
          'mail.user': 'usuario-ficticio',
          'mail.pass': cifrarSegredo('senha-ficticia', APP_KEY_TESTE),
          'mail.from': 'portal@example.com',
          'mail.from_name': 'Portal Fictício',
          'mail.timeout': '10',
          'cron.executor': 'node',
        });
      };
      await configurar(base);
      copiarBanco(FILA_PHP, FILA_NODE);
      const bPhp = abrir(FILA_PHP);
      const resultados: Record<string, unknown> = {};

      for (const [rotulo, demora] of [
        ['imediato', 0],
        ['50ms', 50],
      ] as const) {
        servidor.trocar(demora ? { demoraNoFim: demora } : {});
        // Node: o comando compilado.
        await base.db.execute(
          sql`UPDATE mail_queue SET status = 'pending', attempts = 0, sent_at = NULL, reserved_by = NULL, reserved_at = NULL, delivery = NULL`,
        );
        servidor.limpar();
        const r = await rodarComandoDasTarefas(['fila-email'], FILA_NODE, {}, { compilado: true });
        expect(r.codigo, r.saida).toBe(0);
        const conexoesNode = servidor.conexoes.length;
        const enviadasNode = servidor.mensagens.length;
        // PHP: MailQueue::process(300) na outra cópia, com a mesma fila.
        await bPhp.db.execute(
          sql`UPDATE mail_queue SET status = 'pending', attempts = 0, sent_at = NULL, reserved_by = NULL, reserved_at = NULL, delivery = NULL`,
        );
        servidor.limpar();
        // Assíncrono: o SMTP de teste roda neste processo.
        const p = await new Promise<Record<string, unknown>>((ok, falha) => {
          execFile(
            process.env.PHP_BIN ?? 'php',
            [
              '-r',
              `require ${JSON.stringify(join(RAIZ, 'scripts/_cli.php'))}; require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
               $t = hrtime(true); $r = Core\\MailQueue::process(300);
               echo json_encode(['ms' => round((hrtime(true) - $t) / 1e6), 'picoKiB' => intdiv(memory_get_peak_usage(true), 1024), 'r' => $r]);`,
            ],
            { cwd: RAIZ, env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: FILA_PHP } },
            (erro, saida) => {
              if (erro) falha(new Error(`php saiu com ${String(erro.code)}`));
              else ok(JSON.parse(saida.slice(saida.indexOf('{'))) as Record<string, unknown>);
            },
          );
        });
        resultados[rotulo] = {
          node: {
            msComando: r.ms,
            picoMemoriaMiB: Math.round(r.picoKiB / 102.4) / 10,
            conexoesSmtp: conexoesNode,
            mensagensEntregues: enviadasNode,
            saida: r.saida.trim().split('\n').at(-1),
          },
          php: {
            msProcess: p.ms,
            picoMemoriaMiB: Math.round(Number(p.picoKiB) / 102.4) / 10,
            conexoesSmtp: servidor.conexoes.length,
            resultado: p.r,
          },
        };
        expect(enviadasNode).toBe(300);
      }
      relatar('fila-300', resultados);
    } finally {
      await servidor.parar();
    }
  }, 600_000);

  it('limpeza: tabelas grandes pelo comando (tempo, memória, lotes, sonda) × Cleanup::run', async () => {
    copiarBanco(LIMP_BASE);
    const base = abrir(LIMP_BASE);
    const [u] = (await base.db.execute(sql`SELECT id FROM users ORDER BY id LIMIT 1`)) as unknown as [
      { id: number }[],
    ];
    const usuario = Number(u[0]!.id);
    const t0 = performance.now();
    await base.db.execute(
      sql.raw(`INSERT INTO audit_log (user_id, module, action, entity, entity_id, created_at)
               SELECT ${usuario}, 'core', 'medicao', 'users', s, NOW() - INTERVAL (400 + s % 300) DAY - INTERVAL (s % 1440) MINUTE
                 FROM ${sequencia(550000)} x`),
    );
    await base.db.execute(
      sql.raw(`INSERT INTO audit_log (user_id, module, action, created_at)
               SELECT ${usuario}, 'core', 'medicao', NOW() - INTERVAL (s % 300) DAY FROM ${sequencia(50000)} x`),
    );
    await base.db.execute(
      sql.raw(`INSERT INTO login_attempts (identifier, attempted_at, success)
               SELECT CONCAT('medicao.', s % 1000), NOW() - INTERVAL (31 + s % 200) DAY, s % 2 FROM ${sequencia(300000)} x`),
    );
    await base.db.execute(
      sql.raw(`INSERT INTO notifications (user_id, module, type, title, read_at, created_at)
               SELECT ${usuario}, 'documentos', 'medicao', 'Notificação fictícia', IF(s % 5 = 0, NULL, NOW()),
                      NOW() - INTERVAL (91 + s % 300) DAY FROM ${sequencia(200000)} x`),
    );
    await base.db.execute(
      sql.raw(`INSERT INTO mail_queue (to_email, subject, body_html, module, status, created_at)
               SELECT CONCAT('medicao.', s, '@example.com'), 'x', '<p>x</p>', 'documentos', IF(s % 10 = 0, 'pending', 'sent'),
                      NOW() - INTERVAL (61 + s % 300) DAY FROM ${sequencia(100000)} x`),
    );
    const msSemear = Math.round(performance.now() - t0);
    // Os logs do PHP são as pastas do repositório: fora desta medição (nos dois lados).
    await definirSettings(base.db, { 'cron.executor': 'node', 'cleanup.logs_days': '0' });
    const tc = performance.now();
    copiarBanco(LIMP_NODE, LIMP_BASE);
    copiarBanco(LIMP_PHP, LIMP_BASE);
    const msCopiar = Math.round(performance.now() - tc);

    const comprovante = join(pasta, 'comprovante.json');
    writeFileSync(comprovante, JSON.stringify({ fim: agoraSaoPaulo(), snapshot: 'abcdef12' }));
    const configPhp = join(pasta, 'config.php');
    writeFileSync(
      configPhp,
      `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};
$c['backup']['path'] = ${JSON.stringify(join(pasta, 'backups'))};
return $c;
`,
    );

    // A sonda: uma gravação e uma leitura a cada 100 ms enquanto o comando limpa.
    const sonda = abrir(LIMP_NODE);
    const latencias: number[] = [];
    let rodando = true;
    const laco = (async () => {
      while (rodando) {
        const a = performance.now();
        await sonda.db.execute(
          sql`INSERT INTO audit_log (user_id, module, action, created_at) VALUES (${usuario}, 'core', 'medicao.sonda', NOW())`,
        );
        await sonda.db.execute(
          sql`SELECT COUNT(*) FROM notifications WHERE user_id = ${usuario} AND read_at IS NULL`,
        );
        latencias.push(performance.now() - a);
        await new Promise((ok) => setTimeout(ok, 100));
      }
    })();
    const r = await rodarComandoDasTarefas(
      ['limpeza'],
      LIMP_NODE,
      { LIMPEZA_EXIGE_BACKUP: '1', BACKUP_COMPROVANTE: comprovante, BACKUP_DIR: '', LIMPEZA_LOGS_DIRS: '' },
      { compilado: true },
    );
    rodando = false;
    await laco;
    expect(r.codigo, r.saida).toBe(0);
    const [reg] = (await sonda.db.execute(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('limpeza')}`,
    )) as unknown as [{ v: string }[]];
    const registro = Nucleo.RegistroExecucao.parse(JSON.parse(reg[0]!.v));
    const porAlvo = registro.contagens.porAlvo as Record<string, number>;
    // DELETEs de 2 000 executados por alvo: os cheios, mais o último (incompleto ou vazio) que encerra o
    // laço — a não ser que o teto de 500 000 por alvo pare antes.
    const L = Nucleo.LIMPEZA;
    const lotes = Object.fromEntries(
      Object.entries(porAlvo)
        .filter(([alvo]) => !['logs', 'backup_tmp'].includes(alvo))
        .map(([alvo, n]) => [
          alvo,
          n === 0 ? 0 : n >= L.tetoPorAlvo ? Math.ceil(n / L.lote) : Math.floor(n / L.lote) + 1,
        ]),
    );

    const tp = performance.now();
    const p = php(
      LIMP_PHP,
      `$r = Core\\Cleanup::run(false); unset($r['ms']); echo json_encode($r);`,
      configPhp,
    );
    const msPhp = Math.round(performance.now() - tp);
    const itensPhp = p.itens as Record<string, { qtd: number }>;
    for (const alvo of Object.keys(lotes)) expect(porAlvo[alvo], alvo).toBe(itensPhp[alvo]!.qtd);
    expect(porAlvo.audit).toBe(Nucleo.LIMPEZA.tetoPorAlvo);

    relatar('limpeza-grande', {
      linhas: { audit_log: 600000, login_attempts: 300000, notifications: 200000, mail_queue: 100000 },
      msSemear,
      msCopiar,
      node: {
        msComando: r.ms,
        duracaoRegistroMs: registro.duracaoMs,
        picoMemoriaMiB: Math.round(r.picoKiB / 102.4) / 10,
        apagadas: porAlvo,
        deletesDe2000: lotes,
        sonda: {
          amostras: latencias.length,
          p50Ms: percentil(latencias, 50),
          p95Ms: percentil(latencias, 95),
          maxMs: percentil(latencias, 100),
        },
      },
      php: { msPedidoCompleto: msPhp, total: p.total },
    });
  }, 1_200_000);

  it('feed do sino: 10 000 notificações de uma pessoa (consultas, tempo, plano) × Notifications::feed', async () => {
    copiarBanco(FEED);
    const amb = await montarAmbiente({ extra: { DB_NAME: FEED } });
    try {
      const { db } = amb.deps.banco;
      const pessoa = await criarUsuario(db, { username: 'medicao.sino', senha: 'Senha@Ficticia1' });
      const outra = await criarUsuario(db, { username: 'medicao.sino.outra', senha: 'Senha@Ficticia1' });
      await db.execute(
        sql.raw(`INSERT INTO notifications (user_id, module, type, title, message, link, read_at, created_at)
                 SELECT ${pessoa}, ELT(1 + s % 4, 'documentos', 'rh', 'manutencao', 'intranet'), 'info',
                        CONCAT('Notificação fictícia ', s), 'Mensagem fictícia.',
                        CONCAT('index.php?m=documentos&url=documents%2Fview&id=', 1 + s % 500),
                        IF(s % 10 < 3, NULL, NOW()), NOW() - INTERVAL s MINUTE
                   FROM ${sequencia(10000)} x`),
      );
      await db.execute(
        sql.raw(`INSERT INTO notifications (user_id, module, type, title, read_at, created_at)
                 SELECT ${outra}, 'rh', 'info', 'Outra pessoa', NULL, NOW() - INTERVAL s MINUTE FROM ${sequencia(50000)} x`),
      );
      const sessao = (await entrar(amb.app, 'medicao.sino', 'Senha@Ficticia1')).sessao!;
      const pedir = () =>
        amb.app.inject({ method: 'GET', url: `${API}/notificacoes/feed?desde=0`, ...comSessao(sessao) });
      for (let i = 0; i < 20; i++) expect((await pedir()).statusCode).toBe(200);

      const status = async () => {
        const [l] = (await db.execute(
          sql`SHOW GLOBAL STATUS WHERE Variable_name IN ('Com_select', 'Handler_read_rnd_next', 'Handler_read_next', 'Sort_rows')`,
        )) as unknown as [{ Variable_name: string; Value: string }[]];
        return Object.fromEntries(l.map((x) => [x.Variable_name, Number(x.Value)]));
      };
      const antes = await status();
      const N = 300;
      const tempos: number[] = [];
      for (let i = 0; i < N; i++) {
        const a = performance.now();
        const res = await pedir();
        tempos.push(performance.now() - a);
        expect(res.statusCode).toBe(200);
      }
      const depois = await status();
      const porPedido = Object.fromEntries(
        Object.keys(antes).map((k) => [k, Math.round(((depois[k]! - antes[k]!) / N) * 10) / 10]),
      );
      const plano = async (consulta: string) => {
        const [l] = (await db.execute(sql.raw(`EXPLAIN ${consulta}`))) as unknown as [
          Record<string, unknown>[],
        ];
        return l.map((x) => ({ type: x.type, key: x.key, rows: x.rows, Extra: x.Extra }));
      };
      const canal = `NOT (module <=> 'rh' AND COALESCE(link, '') LIKE 'index.php?m=rh&page=complaints%' AND DATE_FORMAT(created_at, '%Y-%m-%d %H:00:00') + INTERVAL 1 HOUR > NOW())`;
      const feed = Nucleo.FeedNotificacoes.parse((await pedir()).json());
      const p = php(
        FEED,
        `$t = hrtime(true); for ($i = 0; $i < ${N}; $i++) { Core\\Notifications::feed(${pessoa}, 0, 10); }
         echo json_encode(['msPorChamada' => round((hrtime(true) - $t) / 1e6 / ${N}, 2)]);`,
      );
      relatar('feed-10mil', {
        notificacoesDaPessoa: 10000,
        naoLidas: feed.naoLidas,
        node: {
          pedidos: N,
          p50Ms: percentil(tempos, 50),
          p95Ms: percentil(tempos, 95),
          maxMs: percentil(tempos, 100),
          porPedido,
        },
        planos: {
          ultimas: await plano(
            `SELECT id FROM notifications WHERE user_id = ${pessoa} AND ${canal} ORDER BY created_at DESC, id DESC LIMIT 10`,
          ),
          contagem: await plano(
            `SELECT COUNT(*) FROM notifications WHERE user_id = ${pessoa} AND read_at IS NULL AND ${canal}`,
          ),
        },
        php: p,
      });
      expect(feed.naoLidas).toBe(3000);
    } finally {
      await amb.encerrar();
    }
  }, 600_000);
});
