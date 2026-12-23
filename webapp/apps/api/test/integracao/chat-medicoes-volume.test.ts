/**
 * Medição das telas e operações mais pesadas do chat com volume de hospital
 * (docs/porte-chat.md §15.6, etapa Integrar; o polling sob carga, D2, está em
 * chat-medicoes.test.ts): 100 000 mensagens fictícias — 60 000 num canal só,
 * com uma thread de 2 000 respostas, reações, menções e anexos — e a pessoa
 * medida em 300 canais com não lidas; e a rotina de retenção sobre 120 000
 * mensagens vencidas com 3 000 anexos no disco.
 *
 * Do app (a API montada neste processo, pedidos pelo inject): tempo (p50,
 * p95, máximo), consultas ao banco por pedido (o contador das conexões do
 * mysql2), pico de memória de um pedido sozinho e o tamanho da resposta. Da
 * rotina: o comando compilado (dist/tarefas.js) em processo à parte, com o
 * tempo de parede e o pico de memória residente (VmHWM).
 *
 * Pulado no `pnpm test`. Para medir (no banco de testes; tudo o que cria leva
 * o prefixo e é apagado no fim):
 *
 *   pnpm --filter @unificar/api build
 *   cd apps/api && MEDIR_CHAT_VOLUME=1 [MEDIR_CHAT_VOLUME_SAIDA=/caminho/medicoes.jsonl] \
 *     DB_NAME=<banco de testes> npx vitest run test/integracao/chat-medicoes-volume.test.ts
 */
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  CHAVES_MEMBRO,
  limparChat,
  pessoaDoChat,
  prefixoRedisDoChat,
  segurarRetencaoDoTeste,
} from '../apoio/chat';
import { limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirSettings, rodarComandoDasTarefas } from '../apoio/nucleo';

const LIGADO = process.env.MEDIR_CHAT_VOLUME === '1';
const P = 'chat10v_';
const SENHA = 'Senha@Medicao1';
const C = `${API}/chat`;
const NO_CANAL_GRANDE = 60_000;
const RESPOSTAS_NA_THREAD = 2_000;
const CANAIS_DA_PESSOA = 300;
const NOS_OUTROS = 40_000;
const VENCIDAS = 120_000;
const ANEXOS_VENCIDOS = 3_000;

let amb: AmbienteTeste;
let uploads = '';
let sessao: Sessao;
let ana = 0;
let bia = 0;
let grande = 0;
let raizDaThread = 0;
let ultima = 0;
let soltarTravaDoTeste: (() => Promise<void>) | null = null;

const db = () => amb.deps.banco.db;
const exec = (s: string) => db().execute(sql.raw(s));
async function um(s: string): Promise<number> {
  const [linhas] = (await db().execute(sql.raw(s))) as unknown as [Record<string, unknown>[]];
  return Number(Object.values(linhas[0] ?? {})[0] ?? 0);
}

function relatar(nome: string, dados: Record<string, unknown>): void {
  const linha = JSON.stringify({ medicao: nome, ...dados });
  console.log(`MEDICAO ${linha}`);
  if (process.env.MEDIR_CHAT_VOLUME_SAIDA) appendFileSync(process.env.MEDIR_CHAT_VOLUME_SAIDA, `${linha}\n`);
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
/** MEDIR_CHAT_VOLUME_DETALHE=1: as três consultas mais demoradas de cada medição. */
const DETALHE = process.env.MEDIR_CHAT_VOLUME_DETALHE === '1';
const tempoPorConsulta = new Map<string, { n: number; ms: number }>();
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
      if (DETALHE) {
        // Tempo de cada consulta, pelo retorno do callback (só no modo detalhado).
        // O pool passa o comando pronto (com onResult); o execute, um callback.
        const cmd = a[0] as { sql?: string; onResult?: (...r: unknown[]) => unknown } | string | undefined;
        const texto = String(typeof cmd === 'string' ? cmd : (cmd?.sql ?? ''))
          .replace(/\s+/g, ' ')
          .slice(0, 90);
        const t0 = performance.now();
        const medido =
          (cb: (...r: unknown[]) => unknown) =>
          (...r: unknown[]) => {
            const d = tempoPorConsulta.get(texto) ?? { n: 0, ms: 0 };
            d.n++;
            d.ms += performance.now() - t0;
            tempoPorConsulta.set(texto, d);
            return cb(...r);
          };
        const i = a.findLastIndex((x) => typeof x === 'function');
        if (i >= 0) a[i] = medido(a[i] as (...r: unknown[]) => unknown);
        else if (typeof cmd === 'object' && typeof cmd.onResult === 'function')
          cmd.onResult = medido(cmd.onResult);
      }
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
    return { r, picoRssMb: mb(rss - antes.rss), picoHeapMb: mb(heap - antes.heapUsed) };
  } finally {
    clearInterval(t);
  }
}

function pedir(metodo: 'GET' | 'POST', url: string, corpo?: unknown) {
  return amb.app.inject({
    method: metodo,
    url: `${C}${url}`,
    ...comSessao(sessao),
    ...(corpo === undefined ? {} : { payload: corpo as Record<string, unknown> }),
  });
}

async function medir(
  nome: string,
  metodo: 'GET' | 'POST',
  url: string | (() => string),
  n: number,
  corpo?: () => unknown,
) {
  const alvo = () => (typeof url === 'string' ? url : url());
  for (let i = 0; i < 2; i++) expect((await pedir(metodo, alvo(), corpo?.())).statusCode, nome).toBe(200);
  const tempos: number[] = [];
  let bytes = 0;
  const c0 = consultas;
  tempoPorConsulta.clear();
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const r = await pedir(metodo, alvo(), corpo?.());
    tempos.push(performance.now() - a);
    expect(r.statusCode, nome).toBe(200);
    bytes = r.rawPayload.length;
  }
  const feitas = consultas - c0;
  if (DETALHE) {
    const piores = [...tempoPorConsulta.entries()]
      .map(([q, d]) => ({ q, msPorPedido: Math.round((d.ms / n) * 10) / 10 }))
      .sort((x, y) => y.msPorPedido - x.msPorPedido)
      .slice(0, 3);
    relatar(`${nome}: consultas mais demoradas`, { piores });
  }
  const { r: unico, picoRssMb, picoHeapMb } = await comPico(() => pedir(metodo, alvo(), corpo?.()));
  expect(unico.statusCode).toBe(200);
  const dados = {
    pedidos: n,
    p50Ms: percentil(tempos, 50),
    p95Ms: percentil(tempos, 95),
    maxMs: percentil(tempos, 100),
    consultasPorPedido: Math.round((feitas / n) * 10) / 10,
    picoRssMb,
    picoHeapMb,
    kbResposta: Math.round(bytes / 102.4) / 10,
  };
  relatar(nome, dados);
  return dados;
}

beforeAll(async () => {
  if (!LIGADO) return;
  uploads = mkdtempSync(join(tmpdir(), 'chat10-volume-'));
  amb = await montarAmbiente({ extra: { REDIS_PREFIX: prefixoRedisDoChat(), UPLOADS_DIR: uploads } });
  soltarTravaDoTeste = await segurarRetencaoDoTeste(amb.deps.banco);
  await limparChat(db(), P);
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  ana = await pessoaDoChat(db(), P, 'ana', CHAVES_MEMBRO, { hash, nomeCompleto: 'Ana Medicao Ficticia' });
  bia = await pessoaDoChat(db(), P, 'bia', CHAVES_MEMBRO, { hash, nomeCompleto: 'Bia Medicao Ficticia' });
  sessao = (await entrar(amb.app, `${P}ana`, SENHA)).sessao!;
  await instalarContador(amb.deps.banco);

  // 300 canais da Ana, com mensagens (e não lidas) em todos. Primeiro, como na
  // vida real (as mensagens dos outros canais são, em maioria, anteriores às
  // últimas do canal aberto; os ids crescem com o tempo).
  await exec(`INSERT INTO chat_channels (name, slug, description, type, created_by)
              SELECT CONCAT('${P}c', s), CONCAT('${P}c', s), 'Canal fictício', IF(s % 3 = 0, 'private', 'public'), ${bia}
                FROM ${sequencia(CANAIS_DA_PESSOA)} x`);
  await exec(`INSERT INTO chat_channel_members (channel_id, user_id, role)
              SELECT id, ${ana}, 'member' FROM chat_channels WHERE name LIKE '${P}c%'
              UNION ALL SELECT id, ${bia}, 'owner' FROM chat_channels WHERE name LIKE '${P}c%'`);
  await exec(`INSERT INTO chat_messages (channel_id, user_id, content, type, created_at, updated_at)
              SELECT c.id, ${bia}, CONCAT('Aviso fictício ', x.s, IF(x.s % 89 = 0, ' do plantão', '')), 'text',
                     NOW() - INTERVAL x.s MINUTE, NOW() - INTERVAL x.s MINUTE
                FROM ${sequencia(NOS_OUTROS / CANAIS_DA_PESSOA)} x
                JOIN chat_channels c ON c.name LIKE '${P}c%'`);

  // O canal grande, com as duas pessoas
  await exec(`INSERT INTO chat_channels (name, slug, description, type, created_by)
              VALUES ('${P}grande', '${P}grande', 'Canal de medição (fictício)', 'public', ${ana})`);
  grande = await um('SELECT LAST_INSERT_ID()');
  await exec(
    `INSERT INTO chat_channel_members (channel_id, user_id, role) VALUES (${grande}, ${ana}, 'owner'), (${grande}, ${bia}, 'member')`,
  );
  await exec(`INSERT INTO chat_messages (channel_id, user_id, content, type, created_at, updated_at)
              SELECT ${grande}, IF(s % 2 = 0, ${ana}, ${bia}),
                     CONCAT('Mensagem fictícia ', s, IF(s % 97 = 0, ' sobre o plantão da noite', ' de rotina')), 'text',
                     NOW() - INTERVAL (${NO_CANAL_GRANDE} - s) MINUTE, NOW() - INTERVAL (${NO_CANAL_GRANDE} - s) MINUTE
                FROM ${sequencia(NO_CANAL_GRANDE)} x`);
  raizDaThread = await um(`SELECT MIN(id) FROM chat_messages WHERE channel_id = ${grande}`);
  await exec(`INSERT INTO chat_messages (channel_id, user_id, parent_id, content, type, created_at, updated_at)
              SELECT ${grande}, ${bia}, ${raizDaThread}, CONCAT('Resposta fictícia ', s), 'text', NOW(), NOW()
                FROM ${sequencia(RESPOSTAS_NA_THREAD)} x`);
  await exec(`UPDATE chat_messages SET reply_count = ${RESPOSTAS_NA_THREAD} WHERE id = ${raizDaThread}`);
  await exec(`INSERT INTO chat_message_reactions (message_id, user_id, emoji)
              SELECT id, ${bia}, '👍' FROM chat_messages WHERE channel_id = ${grande} AND parent_id IS NULL AND id % 7 = 0`);
  await exec(`INSERT INTO chat_mentions (message_id, user_id, type)
              SELECT id, ${ana}, 'user' FROM chat_messages WHERE channel_id = ${grande} AND parent_id IS NULL AND id % 50 = 0`);
  await exec(`INSERT INTO chat_message_attachments (message_id, user_id, original_name, file_path, file_type, file_size)
              SELECT id, ${bia}, 'folha.png', CONCAT('uploads/chat/attachments/', LPAD(HEX(id), 32, 'a'), '.png'), 'image/png', 4
                FROM chat_messages WHERE channel_id = ${grande} AND parent_id IS NULL AND id % 60 = 0`);
  await exec(`UPDATE chat_messages SET is_pinned = 1, pinned_by = ${ana}, pinned_at = NOW()
               WHERE channel_id = ${grande} AND parent_id IS NULL AND id % 3000 = 0`);
  ultima = await um(`SELECT MAX(id) FROM chat_messages WHERE channel_id = ${grande} AND parent_id IS NULL`);
}, 900_000);

afterAll(async () => {
  if (!LIGADO) return;
  await definirSettings(db(), { 'cron.executor': null, [Nucleo.chaveExecucao('chat-retencao')]: null });
  await limparChat(db(), P);
  await limparFixtures(db(), P);
  await soltarTravaDoTeste?.();
  await amb.encerrar();
  rmSync(uploads, { recursive: true, force: true });
}, 300_000);

describe.skipIf(!LIGADO)('chat com volume de hospital', () => {
  it('lista de conversas, abrir o canal grande, polling, anteriores, thread, fixadas, busca, pulso e envio', async () => {
    expect(await um(`SELECT COUNT(*) FROM chat_messages WHERE channel_id = ${grande}`)).toBe(
      NO_CANAL_GRANDE + RESPOSTAS_NA_THREAD,
    );
    const lista = await medir('lista de conversas (300 canais com não lidas)', 'GET', '/canais', 20);
    expect(lista.p95Ms).toBeLessThan(2000);
    await medir('abrir o canal grande (60 mil mensagens)', 'GET', `/canais/${grande}`, 20);
    // O polling como a tela faz: o cursor `desde` do pedido anterior (XC6) e a
    // menor mensagem exibida (`aPartirDe`, as 50 da abertura).
    const aberto = (await pedir('GET', `/canais/${grande}`)).json<{
      sincronizadoEm: string;
      mensagens: { id: number }[];
    }>();
    const desde = encodeURIComponent(aberto.sincronizadoEm);
    const menor = aberto.mensagens[0]!.id;
    await medir(
      'polling sem novidade no canal grande (sem aPartirDe)',
      'GET',
      `/canais/${grande}/mensagens?depois=${ultima}&desde=${desde}`,
      50,
    );
    const janela = await medir(
      'polling sem novidade no canal grande',
      'GET',
      `/canais/${grande}/mensagens?depois=${ultima}&desde=${desde}&aPartirDe=${menor}`,
      50,
    );
    // Regressão: com a janela, o plano é a chave primária e lê só as exibidas.
    const [plano] = (await db().execute(
      sql.raw(`EXPLAIN SELECT m.id FROM chat_messages m
                WHERE m.channel_id = ${grande} AND m.parent_id IS NULL AND m.id <= ${ultima} AND m.id >= ${menor}
                  AND m.updated_at >= '${aberto.sincronizadoEm}' ORDER BY m.id ASC LIMIT 201`),
    )) as unknown as [{ key: string | null; rows: number }[]];
    expect(plano[0]!.key).toBe('PRIMARY');
    expect(Number(plano[0]!.rows)).toBeLessThan(500);
    expect(janela.consultasPorPedido).toBeLessThanOrEqual(9);
    await medir(
      'mensagens anteriores (página do meio)',
      'GET',
      `/canais/${grande}/mensagens/anteriores?antes=${ultima - NO_CANAL_GRANDE / 2}`,
      20,
    );
    await medir('thread com 2 000 respostas', 'GET', `/mensagens/${raizDaThread}/thread`, 10);
    await medir('mensagens fixadas do canal grande', 'GET', `/canais/${grande}/fixadas`, 20);
    await medir(
      'busca de mensagens (100 mil, termo raro)',
      'GET',
      `/busca?q=${encodeURIComponent('plantão')}`,
      10,
    );
    await medir('busca rápida (100 mil, termo comum)', 'GET', `/busca?q=fict&rapida=1`, 10);
    await medir('pulso (30 s, 300 canais da Ana)', 'GET', '/pulso', 50);
    let n = 0;
    await medir('envio de mensagem no canal grande', 'POST', `/canais/${grande}/mensagens`, 50, () => ({
      conteudo: `Envio de medição ${++n}`,
    }));
  }, 900_000);

  it('rotina de retenção: 120 mil mensagens vencidas e 3 000 anexos no disco (comando compilado)', async () => {
    await exec(`INSERT INTO chat_channels (name, slug, description, type, created_by, retention_days)
                VALUES ('${P}retido', '${P}retido', 'Canal fictício com prazo', 'public', ${ana}, 30)`);
    const retido = await um('SELECT LAST_INSERT_ID()');
    await exec(`INSERT INTO chat_messages (channel_id, user_id, content, type, created_at, updated_at)
                SELECT ${retido}, ${bia}, CONCAT('Vencida fictícia ', s), 'text',
                       NOW() - INTERVAL 40 DAY - INTERVAL s SECOND, NOW() - INTERVAL 40 DAY
                  FROM ${sequencia(VENCIDAS)} x`);
    mkdirSync(join(uploads, 'chat', 'attachments'), { recursive: true });
    await exec(`INSERT INTO chat_message_attachments (message_id, user_id, original_name, file_path, file_type, file_size)
                SELECT id, ${bia}, 'folha.png', CONCAT('uploads/chat/attachments/', LPAD(HEX(id), 32, 'b'), '.png'), 'image/png', 4
                  FROM chat_messages WHERE channel_id = ${retido} ORDER BY id LIMIT ${ANEXOS_VENCIDOS}`);
    const [caminhos] = (await db().execute(
      sql`SELECT file_path AS f FROM chat_message_attachments a JOIN chat_messages m ON m.id = a.message_id WHERE m.channel_id = ${retido}`,
    )) as unknown as [{ f: string }[]];
    for (const { f } of caminhos) writeFileSync(join(uploads, f.slice('uploads/'.length)), 'png!');
    await definirSettings(db(), { 'cron.executor': 'node' });
    const r = await rodarComandoDasTarefas(
      ['chat-retencao'],
      process.env.DB_NAME ?? 'unificar_webapp_test',
      { UPLOADS_DIR: uploads },
      { compilado: true },
    );
    expect(r.codigo, r.saida).toBe(0);
    expect(await um(`SELECT COUNT(*) FROM chat_messages WHERE channel_id = ${retido}`)).toBe(0);
    expect(readdirSync(join(uploads, 'chat', 'attachments')).filter((a) => a.includes('bbbb'))).toEqual([]);
    relatar('rotina chat-retencao', {
      mensagens: VENCIDAS,
      anexos: ANEXOS_VENCIDOS,
      segundos: Math.round(r.ms / 100) / 10,
      picoMiB: Math.round(r.picoKiB / 102.4) / 10,
      saida: r.saida.trim().split('\n').pop(),
    });
  }, 900_000);
});
