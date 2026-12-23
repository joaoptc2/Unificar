/**
 * Medição do tempo real do chat por polling (docs/porte-chat.md D2, §7.3,
 * §12): o build da API (dist/index.js) como processo único, N pessoas
 * fictícias com o chat aberto — polling a cada 2 s (aba visível) ou 8 s
 * (segundo plano), pulso a cada 30 s, "digitando" e envios —, por um minuto.
 * Mede os tempos (p50, p95, p99), os erros, a CPU e a memória do processo da
 * API e as consultas por segundo do MariaDB (contador global: inclui o que
 * mais estiver rodando na máquina).
 *
 * Pulado no `pnpm test`. Para medir (cópia do banco de testes, apagada no
 * fim; porta MEDIR_CHAT_PORTA, padrão 4102):
 *
 *   pnpm --filter @unificar/api build
 *   cd apps/api && MEDIR_CHAT=1 [MEDIR_CHAT_PESSOAS=300] [MEDIR_CHAT_SEGUNDOS=60] \
 *     [MEDIR_CHAT_GERAL=200000] [MEDIR_CHAT_PARADA=100000] [MEDIR_CHAT_PARADA_PESSOAS=10] \
 *     [MEDIR_CHAT_PARADA_ESCONDIDA=1] [MEDIR_CHAT_SAIDA=/caminho/medicoes.jsonl] \
 *     DB_NAME=<banco de testes> npx vitest run test/integracao/chat-medicoes.test.ts
 *
 * MEDIR_CHAT_GERAL (carga1-03): um canal geral com esse tanto de mensagens,
 * do qual todas as pessoas participam e que todas já leram até o fim — o
 * caso comum da produção, em que o pulso e a lista contavam as não lidas
 * relendo o canal inteiro. O polling passa a mandar `aPartirDe` (a menor
 * mensagem da tela), como a tela faz.
 *
 * MEDIR_CHAT_PARADA (carga2-01): uma conversa com esse tanto de mensagens,
 * as mais antigas do banco (gravadas antes de todas as outras), da qual as
 * primeiras MEDIR_CHAT_PARADA_PESSOAS pessoas (padrão 10) participam e que
 * elas têm aberta — o polling parte da última mensagem dela, como a tela
 * depois de abrir o canal. Com MEDIR_CHAT_PARADA_ESCONDIDA=1 essas pessoas
 * estão com a aba escondida (polling de 8 s); sem ela, visível (2 s). É o
 * caso em que o polling, sem a dica de índice, lia todas as raízes gravadas
 * no resto do sistema depois da última mensagem da conversa.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { ArmazemSessoes } from '../../src/nucleo/sessao';
import { apagarBanco, bancoDaCopia, copiarBanco, nomeDaCopia } from '../apoio/nucleo';

const LIGADO = process.env.MEDIR_CHAT === '1';
const PESSOAS = Number(process.env.MEDIR_CHAT_PESSOAS ?? 300);
const SEGUNDOS = Number(process.env.MEDIR_CHAT_SEGUNDOS ?? 60);
const PORTA = Number(process.env.MEDIR_CHAT_PORTA ?? 4102);
const POR_CANAL = 30;
const GERAL = Number(process.env.MEDIR_CHAT_GERAL ?? 0);
const PARADA = Number(process.env.MEDIR_CHAT_PARADA ?? 0);
const PARADA_PESSOAS = PARADA > 0 ? Number(process.env.MEDIR_CHAT_PARADA_PESSOAS ?? 10) : 0;
const PARADA_ESCONDIDA = process.env.MEDIR_CHAT_PARADA_ESCONDIDA === '1';
const COPIA = nomeDaCopia('medicao_chat');
const SEGREDO = randomBytes(32).toString('hex');
const PREFIXO_REDIS = `chat10:medicao:${randomBytes(4).toString('hex')}:`;
const ORIGEM = `http://127.0.0.1:${PORTA}`;

let banco: Banco;
let api: ChildProcess;
let redis: Redis;
const sessoes: {
  cookie: string;
  csrf: string;
  usuario: number;
  canal: number;
  /** De onde o polling parte (a conversa parada já aberta); 0 nos outros canais. */
  depois: number;
  aPartirDe: number;
  /** Aba visível (2 s) ou escondida (8 s). */
  visivel: boolean;
}[] = [];

function cpuDoProcesso(pid: number): number {
  const campos = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]!.split(' ');
  return (Number(campos[11]) + Number(campos[12])) / 100; // utime + stime, em segundos (CLK_TCK 100)
}

function rssMiB(pid: number): number {
  const m = /VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'));
  return m ? Math.round(Number(m[1]) / 1024) : 0;
}

async function consultasDoBanco(): Promise<number> {
  const [linhas] = (await banco.db.execute(sql`SHOW GLOBAL STATUS LIKE 'Questions'`)) as unknown as [
    { Value: string }[],
  ];
  return Number(linhas[0]?.Value ?? 0);
}

function percentil(valores: number[], p: number): number {
  if (valores.length === 0) return 0;
  const o = [...valores].sort((a, b) => a - b);
  return Math.round(o[Math.min(o.length - 1, Math.floor((p / 100) * o.length))]! * 10) / 10;
}

describe.skipIf(!LIGADO)('medição do polling do chat (processo único do Node)', () => {
  beforeAll(async () => {
    copiarBanco(COPIA);
    banco = bancoDaCopia(COPIA);
    const db = banco.db;
    // A conversa parada vem primeiro: as mensagens dela são as mais antigas do banco.
    let parada = 0;
    if (PARADA > 0) {
      const [p] = (await db.execute(sql`INSERT INTO chat_channels (name, slug, type) VALUES
        ('medicao-parada', ${`medicao-parada-${randomBytes(3).toString('hex')}`}, 'private')`)) as unknown as [
        { insertId: number },
      ];
      parada = p.insertId;
      for (let feitas = 0; feitas < PARADA; feitas += 50_000) {
        const n = Math.min(50_000, PARADA - feitas);
        await db.execute(sql`INSERT INTO chat_messages (channel_id, user_id, content, type, created_at)
          SELECT ${parada}, NULL, 'mensagem fictícia da conversa parada', 'text', NOW() - INTERVAL 60 DAY
            FROM seq_1_to_${sql.raw(String(n))}`);
      }
    }
    // Pessoas e canais fictícios: N pessoas, canais de 30, 200 mensagens por canal.
    const canais: number[] = [];
    for (let c = 0; c < Math.ceil(PESSOAS / POR_CANAL); c++) {
      const [r] = (await db.execute(sql`INSERT INTO chat_channels (name, slug, type) VALUES
        (${`medicao-canal-${c}`}, ${`medicao-canal-${c}-${randomBytes(3).toString('hex')}`}, 'public')`)) as unknown as [
        { insertId: number },
      ];
      canais.push(r.insertId);
    }
    for (let i = 0; i < PESSOAS; i++) {
      const [r] = (await db.execute(sql`INSERT INTO users (name, username, email, password_hash, active)
        VALUES (${`Medicao Chat ${i}`}, ${`medicao.chat.${i}`}, ${`medicao.chat.${i}@example.com`}, NULL, 1)`)) as unknown as [
        { insertId: number },
      ];
      const usuario = r.insertId;
      const canal = canais[Math.floor(i / POR_CANAL)]!;
      await db.execute(
        sql`INSERT INTO chat_channel_members (channel_id, user_id) VALUES (${canal}, ${usuario})`,
      );
      await db.execute(sql`INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
        VALUES ('user', ${usuario}, 'chat', 'chat.view', 1), ('user', ${usuario}, 'chat', 'chat.create', 1)`);
      sessoes.push({ cookie: '', csrf: '', usuario, canal, depois: 0, aPartirDe: 0, visivel: i % 10 < 7 });
    }
    for (const canal of canais) {
      const membro = sessoes.find((s) => s.canal === canal)!.usuario;
      const valores = Array.from(
        { length: 200 },
        (_, k) => sql`(${canal}, ${membro}, ${`mensagem fictícia ${k}`}, 'text')`,
      );
      await db.execute(
        sql`INSERT INTO chat_messages (channel_id, user_id, content, type) VALUES ${sql.join(valores, sql`, `)}`,
      );
    }

    if (GERAL > 0) {
      const [g] = (await db.execute(sql`INSERT INTO chat_channels (name, slug, type, is_general) VALUES
        ('medicao-geral', ${`medicao-geral-${randomBytes(3).toString('hex')}`}, 'public', 1)`)) as unknown as [
        { insertId: number },
      ];
      const autor = sessoes[0]!.usuario;
      for (let feitas = 0; feitas < GERAL; feitas += 50_000) {
        const n = Math.min(50_000, GERAL - feitas);
        await db.execute(sql`INSERT INTO chat_messages (channel_id, user_id, content, type)
          SELECT ${g.insertId}, ${autor}, 'mensagem fictícia do geral', 'text' FROM seq_1_to_${sql.raw(String(n))}`);
      }
      // Todas participam e já leram até a última.
      await db.execute(sql`INSERT INTO chat_channel_members (channel_id, user_id, last_read_message_id)
        SELECT ${g.insertId}, u.id, (SELECT MAX(id) FROM chat_messages WHERE channel_id = ${g.insertId})
          FROM users u WHERE u.username LIKE 'medicao.chat.%'`);
    }

    if (parada > 0) {
      // As primeiras pessoas estão com a conversa parada aberta, lida até o fim.
      const [[ultima]] = (await db.execute(
        sql`SELECT MAX(id) AS maior FROM chat_messages WHERE channel_id = ${parada}`,
      )) as unknown as [{ maior: number }[]];
      const maior = Number(ultima!.maior);
      for (const s of sessoes.slice(0, PARADA_PESSOAS)) {
        await db.execute(sql`INSERT INTO chat_channel_members (channel_id, user_id, last_read_message_id)
          VALUES (${parada}, ${s.usuario}, ${maior})`);
        s.canal = parada;
        s.depois = maior;
        s.aPartirDe = maior - 49;
        s.visivel = !PARADA_ESCONDIDA;
      }
    }
    await db.execute(sql`ANALYZE TABLE chat_messages`);

    api = spawn(process.execPath, ['dist/index.js'], {
      cwd: resolve(dirname(fileURLToPath(import.meta.url)), '../..'),
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(PORTA),
        HOST: '127.0.0.1',
        APP_URL: ORIGEM,
        BASE_PATH: '/app',
        LOG_LEVEL: 'warn',
        DB_SOCKET: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
        DB_USER: process.env.DB_USER ?? 'root',
        DB_PASSWORD: process.env.DB_PASSWORD ?? '',
        DB_NAME: COPIA,
        REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
        REDIS_PREFIX: PREFIXO_REDIS,
        SESSION_SECRET: SEGREDO,
      },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`${ORIGEM}/app/api/healthz`)).ok) break;
      } catch {
        // subindo
      }
      await new Promise((ok) => setTimeout(ok, 200));
    }
    redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379', { keyPrefix: PREFIXO_REDIS });
    const armazem = new ArmazemSessoes(redis, SEGREDO, { inatividadeSeg: 3600, tetoSeg: 43200 });
    for (const s of sessoes) {
      const { id, sessao } = await armazem.criar({
        userId: s.usuario,
        nome: `Medicao Chat`,
        email: 'medicao@example.com',
        avatar: null,
        loginEm: Math.floor(Date.now() / 1000),
        pwdEpoch: 0,
        backupEpoch: 0,
        hospitalId: 1,
        hospitalNome: '',
      });
      s.cookie = id;
      s.csrf = sessao.csrf;
    }
  }, 600_000);

  afterAll(async () => {
    api?.kill('SIGTERM');
    if (redis) {
      const chaves = await redis.keys(`${PREFIXO_REDIS}*`);
      if (chaves.length > 0) await redis.del(...chaves.map((c) => c.slice(PREFIXO_REDIS.length)));
      redis.disconnect();
    }
    await banco?.encerrar();
    apagarBanco(COPIA);
  });

  it(`${PESSOAS} pessoas, polling 2 s / 8 s, pulso 30 s, por ${SEGUNDOS} s`, async () => {
    const tempos: Record<string, number[]> = {
      polling: [],
      pollingDaParada: [],
      pulso: [],
      envio: [],
      digitando: [],
    };
    let erros = 0;
    let parar = false;
    const pedir = async (
      tipo: string,
      s: (typeof sessoes)[number],
      metodo: string,
      url: string,
      corpo?: unknown,
    ) => {
      const t0 = performance.now();
      try {
        const r = await fetch(`${ORIGEM}/app/api/chat${url}`, {
          method: metodo,
          headers: {
            cookie: `unificar_sessao=${s.cookie}`,
            'x-csrf-token': s.csrf,
            ...(corpo ? { 'content-type': 'application/json', origin: ORIGEM } : {}),
          },
          ...(corpo ? { body: JSON.stringify(corpo) } : {}),
        });
        const json = (await r.json()) as Record<string, unknown>;
        if (!r.ok) erros++;
        tempos[tipo]!.push(performance.now() - t0);
        return json;
      } catch {
        erros++;
        return {};
      }
    };

    const pessoa = async (s: (typeof sessoes)[number], visivel: boolean) => {
      let depois = s.depois;
      let aPartirDe = s.aPartirDe;
      const tipoDoPolling = s.depois > 0 ? 'pollingDaParada' : 'polling';
      let desde: string | undefined;
      let proximoPulso = Date.now() + Math.random() * 30_000;
      await new Promise((ok) => setTimeout(ok, Math.random() * (visivel ? 2000 : 8000)));
      while (!parar) {
        const q = new URLSearchParams({
          depois: String(depois),
          ...(desde ? { desde } : {}),
          ...(aPartirDe > 0 ? { aPartirDe: String(aPartirDe) } : {}),
        });
        const r = (await pedir(tipoDoPolling, s, 'GET', `/canais/${s.canal}/mensagens?${q.toString()}`)) as {
          novas?: { id: number }[];
          sincronizadoEm?: string;
        };
        for (const m of r.novas ?? []) {
          depois = Math.max(depois, m.id);
          if (aPartirDe === 0 || m.id < aPartirDe) aPartirDe = m.id;
        }
        desde = r.sincronizadoEm ?? desde;
        if (Date.now() >= proximoPulso) {
          await pedir('pulso', s, 'GET', '/pulso');
          proximoPulso = Date.now() + 30_000;
        }
        if (visivel && s.depois === 0 && Math.random() < 0.02) {
          await pedir('digitando', s, 'POST', `/canais/${s.canal}/digitando`, { digitando: true });
          await pedir('envio', s, 'POST', `/canais/${s.canal}/mensagens`, {
            conteudo: 'mensagem fictícia da medição',
          });
        }
        await new Promise((ok) => setTimeout(ok, visivel ? 2000 : 8000));
      }
    };

    const cpu0 = cpuDoProcesso(api.pid!);
    const q0 = await consultasDoBanco();
    let rssMax = rssMiB(api.pid!);
    const amostra = setInterval(() => (rssMax = Math.max(rssMax, rssMiB(api.pid!))), 1000);
    const t0 = Date.now();
    const execucoes = sessoes.map((s) => pessoa(s, s.visivel));
    await new Promise((ok) => setTimeout(ok, SEGUNDOS * 1000));
    parar = true;
    await Promise.all(execucoes);
    clearInterval(amostra);
    const duracao = (Date.now() - t0) / 1000;
    const cpu = cpuDoProcesso(api.pid!) - cpu0;
    const consultas = (await consultasDoBanco()) - q0;
    const total = Object.values(tempos).reduce((n, l) => n + l.length, 0);
    const resultado = {
      medicao: 'chat-polling',
      pessoas: PESSOAS,
      mensagensNoGeral: GERAL,
      mensagensNaParada: PARADA,
      pessoasNaParada: PARADA_PESSOAS,
      paradaEscondida: PARADA_ESCONDIDA,
      segundos: Math.round(duracao),
      pedidosPorSegundo: Math.round(total / duracao),
      erros,
      cpuDaApiPct: Math.round((cpu / duracao) * 100),
      rssMaxMiB: rssMax,
      consultasDoBancoPorSegundo: Math.round(consultas / duracao),
      porTipo: Object.fromEntries(
        Object.entries(tempos).map(([tipo, l]) => [
          tipo,
          { n: l.length, p50: percentil(l, 50), p95: percentil(l, 95), p99: percentil(l, 99) },
        ]),
      ),
    };
    console.log(JSON.stringify(resultado));
    if (process.env.MEDIR_CHAT_SAIDA)
      appendFileSync(process.env.MEDIR_CHAT_SAIDA, `${JSON.stringify(resultado)}\n`);
    expect(erros).toBe(0);
  }, 900_000);
});
