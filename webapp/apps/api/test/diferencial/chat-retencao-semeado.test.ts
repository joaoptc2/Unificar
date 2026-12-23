/**
 * Diferencial da ROTINA do chat num banco SEMEADO pelo
 * scripts/ambiente-testes.php (docs/porte-chat.md §15.2, etapa Integrar;
 * CH41–CH43, D1 e D4; plano §7.1 e §8.5): os canais, membros e mensagens
 * fictícios do ambiente e, por cima, as bordas da retenção nos canais
 * semeados — threads inteiras vencidas, raiz vencida com resposta recente,
 * raízes a 5 minutos do prazo, mais de um lote (500) de respostas na mesma
 * thread, excluídas pelo PHP com texto e anexo, canal arquivado com prazo,
 * canal sem prazo e conversa direta com prazo zero —, com reações, menções,
 * favoritos e os arquivos dos anexos numa pasta de envio do teste.
 *
 * O PHP não tem rotina do chat: o `retention_days` que a tela mostra nunca é
 * cumprido (PDC8). Duas cópias do mesmo banco: o `php cron.php` COMPLETO (o
 * que a produção agenda: núcleo, documentos, RH e manutenção) numa e a
 * tarefa `chat-retencao` do Node (o comando de verdade) na outra.
 * Comparados, por id, todas as tabelas chat_*, notifications, mail_queue,
 * audit_log e settings, e por CHECKSUM o resto do banco:
 *
 *  - o cron do PHP não muda NENHUMA linha do chat nem grava notificação,
 *    e-mail ou auditoria do módulo, e os arquivos ficam todos;
 *  - a tarefa do Node apaga exatamente as mensagens que o teste calcula à
 *    parte (e, pela chave estrangeira, as reações, menções e favoritos
 *    delas), desconta o reply_count das raízes que ficam, limpa o texto e os
 *    anexos das excluídas que sobram (D4) e apaga só os arquivos desses
 *    anexos; nenhuma outra tabela muda além do registro da execução; nenhuma
 *    notificação, e-mail ou auditoria (o chat não envia nada) — as mesmas
 *    dos dois lados: nenhuma;
 *  - saída e registro só com contagens (nenhum texto, nome ou arquivo).
 *
 * O executor trocado no meio (§8.5, numa terceira cópia): com o executor PHP
 * a tarefa não faz nada; o cron do PHP roda e não toca o chat; com o
 * executor node a tarefa cumpre o prazo (o mesmo resultado da cópia do
 * Node); de novo, não apaga mais nada; com a trava ocupada, nada; de volta
 * ao PHP (o retorno R1), o cron não toca o que o Node deixou. Em nenhum
 * passo sai notificação ou e-mail do chat — não há o que mandar em dobro.
 */
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { executarTarefa, pegarTrava, soltarTrava } from '../../src/nucleo/tarefas/executor';
import { configDeTeste } from '../apoio/ambiente';
import { segurarRetencaoDoTeste } from '../apoio/chat';
import {
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
  type ExecucaoDoComando,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const SEMEADO = nomeDaCopia('chatsem');
const COPIA_PHP = nomeDaCopia('chatsem_php');
const COPIA_NODE = nomeDaCopia('chatsem_node');
const COPIA_TROCA = nomeDaCopia('chatsem_troca');
const BANCOS = [SEMEADO, COPIA_PHP, COPIA_NODE, COPIA_TROCA];
/** Marca no texto das mensagens acrescentadas: não pode aparecer em saída, registro, e-mail ou auditoria. */
const MARCA = 'CONTEUDO-FICTICIO-RETENCAO';
/** Respostas vencidas na thread grande (mais de dois lotes de 500) e na que fica. */
const RESPOSTAS_GRANDE = 1200;
const RESPOSTAS_FICA = 600;

let pasta = '';
let configPhp = '';
let caixa = '';
let sendmail = '';
const abertos: Banco[] = [];
let soltarTravaDoTeste: (() => Promise<void>) | null = null;

function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

type Linha = Record<string, unknown>;
async function linhas<T = Linha>(b: Banco, consulta: string): Promise<T[]> {
  return ((await b.db.execute(sql.raw(consulta))) as unknown as [T[]])[0];
}
const ids = async (b: Banco, consulta: string) =>
  (await linhas<{ id: number }>(b, consulta)).map((l) => Number(l.id)).sort((x, y) => x - y);

// ---------------------------------------------------------------------------
// Retrato por id, diferença e CHECKSUM do resto
// ---------------------------------------------------------------------------

type Retrato = Map<string, Map<string, Linha>>;
const TABELAS_POR_ID =
  "TABLE_NAME LIKE 'chat\\_%' OR TABLE_NAME IN ('notifications','mail_queue','audit_log','settings')";

async function retratar(b: Banco): Promise<Retrato> {
  const tabelas = (
    await linhas<{ t: string }>(
      b,
      `SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND (${TABELAS_POR_ID}) ORDER BY TABLE_NAME`,
    )
  ).map((l) => l.t);
  const retrato: Retrato = new Map();
  for (const t of tabelas) {
    const chave = t === 'settings' ? 'setting_key' : t === 'chat_presence' ? 'user_id' : 'id';
    const mapa = new Map<string, Linha>();
    for (const l of await linhas(b, `SELECT * FROM \`${t}\``)) mapa.set(String(l[chave]), l);
    retrato.set(t, mapa);
  }
  return retrato;
}

/** CHECKSUM de todas as outras tabelas (as que nenhum dos dois lados pode tocar pelo chat). */
async function somasDoResto(b: Banco): Promise<Record<string, string>> {
  const tabelas = (
    await linhas<{ t: string }>(
      b,
      `SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND NOT (${TABELAS_POR_ID}) ORDER BY TABLE_NAME`,
    )
  ).map((l) => l.t);
  const r: Record<string, string> = {};
  for (const l of await linhas<{ Table: string; Checksum: unknown }>(
    b,
    `CHECKSUM TABLE ${tabelas.map((t) => `\`${t}\``).join(', ')}`,
  )) {
    r[l.Table.split('.').pop()!] = String(l.Checksum);
  }
  return r;
}

interface Mudancas {
  inseridas: string[];
  apagadas: string[];
  /** id → colunas que mudaram. */
  alteradas: Record<string, string[]>;
}
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function diferenca(antes: Retrato, depois: Retrato): Record<string, Mudancas> {
  const r: Record<string, Mudancas> = {};
  for (const [t, d] of depois) {
    const a = antes.get(t) ?? new Map<string, Linha>();
    const m: Mudancas = { inseridas: [], apagadas: [], alteradas: {} };
    for (const id of d.keys()) if (!a.has(id)) m.inseridas.push(id);
    for (const id of a.keys()) if (!d.has(id)) m.apagadas.push(id);
    for (const [id, la] of a) {
      const ld = d.get(id);
      if (!ld) continue;
      const cols = Object.keys(ld).filter((c) => !igual(la[c], ld[c]));
      if (cols.length > 0) m.alteradas[id] = cols.sort();
    }
    m.inseridas.sort((x, y) => Number(x) - Number(y) || x.localeCompare(y));
    m.apagadas.sort((x, y) => Number(x) - Number(y) || x.localeCompare(y));
    if (m.inseridas.length || m.apagadas.length || Object.keys(m.alteradas).length) r[t] = m;
  }
  return r;
}

const doChat = (d: Record<string, Mudancas>) =>
  Object.fromEntries(Object.entries(d).filter(([t]) => t.startsWith('chat_')));

/** As linhas novas de notifications, mail_queue e audit_log que vieram do módulo chat. */
function doModuloChat(depois: Retrato, d: Record<string, Mudancas>): string[] {
  const achadas: string[] = [];
  for (const t of ['notifications', 'mail_queue', 'audit_log']) {
    for (const id of d[t]?.inseridas ?? []) {
      const l = depois.get(t)!.get(id)!;
      if (l.module === 'chat' || JSON.stringify(l).includes(MARCA)) achadas.push(`${t}#${id}`);
    }
  }
  return achadas;
}

// ---------------------------------------------------------------------------
// PHP: o cron completo, com o mail() num sendmail de teste
// ---------------------------------------------------------------------------

function cronPhp(banco: string): string {
  return execFileSync(
    process.env.PHP_BIN ?? 'php',
    ['-d', `sendmail_path=${sendmail}`, join(RAIZ, 'cron.php')],
    {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_CONFIG: configPhp, UNIFICAR_DB_NAME: banco },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
}

/** Lê e esvazia a caixa do sendmail de teste (o texto bruto de cada mensagem). */
function esvaziarCaixa(): string[] {
  const lidas: string[] = [];
  for (const nome of readdirSync(caixa).sort()) {
    lidas.push(readFileSync(join(caixa, nome), 'utf8'));
    rmSync(join(caixa, nome));
  }
  return lidas;
}

// ---------------------------------------------------------------------------
// Banco semeado e as bordas da retenção
// ---------------------------------------------------------------------------

function semearAmbiente(): void {
  apagarBanco(SEMEADO);
  execFileSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/ambiente-testes.php'), SEMEADO], {
    cwd: RAIZ,
    stdio: 'ignore',
    env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
}

/** Os ids das mensagens de borda, por nome (para as conferências caso a caso). */
const borda: Record<string, number> = {};
/** Os arquivos dos anexos (nome no disco → mensagem), criados nas duas pastas de envio. */
const arquivos = new Map<string, string>();

async function acrescentarBordas(b: Banco): Promise<void> {
  const usuario = async (login: string) =>
    Number((await linhas<{ id: number }>(b, `SELECT id FROM users WHERE username = '${login}'`))[0]!.id);
  const canal = async (condicao: string) =>
    Number((await linhas<{ id: number }>(b, `SELECT id FROM chat_channels WHERE ${condicao}`))[0]!.id);
  const enf = await usuario('teste.enfermagem');
  const ccih = await usuario('teste.ccih');
  const man = await usuario('teste.manutencao');
  const admin = await usuario('admin');
  const rh = await usuario('teste.rh');
  const plantao = await canal("slug = 'plantao-enfermagem'");
  const manutencao = await canal("slug = 'manutencao'");
  const geral = await canal("slug = 'geral'");
  const direta = await canal("type = 'direct'");

  await b.db.execute(sql.raw(`UPDATE chat_channels SET retention_days = 30 WHERE id = ${plantao}`));
  await b.db.execute(
    sql.raw(`UPDATE chat_channels SET retention_days = 7, is_archived = 1 WHERE id = ${manutencao}`),
  );
  await b.db.execute(sql.raw(`UPDATE chat_channels SET retention_days = 0 WHERE id = ${direta}`));

  let n = 0;
  const msg = async (
    nome: string,
    o: { canal: number; autor: number; quando: string; pai?: number; excluida?: string; texto?: string },
  ): Promise<number> => {
    const texto = o.texto ?? `${MARCA} ${nome} ${++n}`;
    await b.db.execute(
      sql.raw(`INSERT INTO chat_messages (channel_id, user_id, parent_id, content, type, created_at, updated_at, deleted_at)
        VALUES (${o.canal}, ${o.autor}, ${o.pai ?? 'NULL'}, '${texto}', 'text', ${o.quando}, ${o.quando}, ${o.excluida ?? 'NULL'})`),
    );
    const id = Number((await linhas<{ id: number }>(b, 'SELECT LAST_INSERT_ID() AS id'))[0]!.id);
    borda[nome] = id;
    return id;
  };
  const anexo = async (mensagem: number, autor: number) => {
    const nomeNoDisco = `${(arquivos.size + 1).toString(16).padStart(32, 'c')}.png`;
    arquivos.set(nomeNoDisco, String(mensagem));
    await b.db.execute(
      sql.raw(`INSERT INTO chat_message_attachments (message_id, user_id, original_name, file_path, file_type, file_size)
        VALUES (${mensagem}, ${autor}, 'folha-em-branco.png', 'uploads/chat/attachments/${nomeNoDisco}', 'image/png', 4)`),
    );
  };
  const dias = (d: number, minutos = 0) =>
    `NOW() - INTERVAL ${d} DAY${minutos ? ` ${minutos > 0 ? '-' : '+'} INTERVAL ${Math.abs(minutos)} MINUTE` : ''}`;
  /** O reply_count de cada raiz: as respostas não excluídas, como o PHP conta. */
  const contarRespostas = async (raiz: number) =>
    b.db.execute(
      sql.raw(`UPDATE chat_messages r SET reply_count = (SELECT COUNT(*) FROM (SELECT parent_id, deleted_at FROM chat_messages) x
                 WHERE x.parent_id = r.id AND x.deleted_at IS NULL) WHERE r.id = ${raiz}`),
    );

  // Plantão (30 dias)
  const a = await msg('A', { canal: plantao, autor: enf, quando: dias(40) });
  const a1 = await msg('A1', { canal: plantao, autor: ccih, quando: dias(38), pai: a });
  await msg('A2', { canal: plantao, autor: enf, quando: dias(35), pai: a, excluida: dias(34) });
  await contarRespostas(a);
  await anexo(a1, ccih);
  await b.db.execute(
    sql.raw(`INSERT INTO chat_message_reactions (message_id, user_id, emoji) VALUES (${a}, ${ccih}, '👍')`),
  );
  await b.db.execute(
    sql.raw(`INSERT INTO chat_mentions (message_id, user_id, type) VALUES (${a}, ${ccih}, 'user')`),
  );
  await b.db.execute(sql.raw(`INSERT INTO chat_bookmarks (user_id, message_id) VALUES (${enf}, ${a})`));

  const raizB = await msg('B', { canal: plantao, autor: enf, quando: dias(40) });
  await msg('B1', { canal: plantao, autor: ccih, quando: dias(35), pai: raizB });
  await msg('B2', { canal: plantao, autor: ccih, quando: dias(10), pai: raizB });
  await contarRespostas(raizB);
  await b.db.execute(
    sql.raw(
      `INSERT INTO chat_message_reactions (message_id, user_id, emoji) VALUES (${raizB}, ${enf}, '✅')`,
    ),
  );

  await msg('C_vence', { canal: plantao, autor: enf, quando: dias(30, 5) });
  await msg('C_fica', { canal: plantao, autor: enf, quando: dias(30, -5) });
  const d = await msg('D', { canal: plantao, autor: ccih, quando: dias(45), excluida: dias(44) });
  await anexo(d, ccih);

  const e = await msg('E', { canal: plantao, autor: enf, quando: dias(60) });
  await b.db.execute(
    sql.raw(`INSERT INTO chat_messages (channel_id, user_id, parent_id, content, type, created_at, updated_at, deleted_at)
      SELECT ${plantao}, IF(s % 2 = 0, ${enf}, ${ccih}), ${e}, CONCAT('${MARCA} E-resposta ', s), 'text',
             NOW() - INTERVAL 50 DAY + INTERVAL s SECOND, NOW() - INTERVAL 50 DAY + INTERVAL s SECOND,
             IF(s % 7 = 0, NOW() - INTERVAL 49 DAY, NULL)
        FROM (SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 AS s FROM
              (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) a,
              (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b,
              (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) c,
              (SELECT 0 n UNION ALL SELECT 1) d) q
       WHERE s < ${RESPOSTAS_GRANDE}`),
  );
  await contarRespostas(e);

  const f = await msg('F', { canal: plantao, autor: enf, quando: dias(60) });
  await b.db.execute(
    sql.raw(`INSERT INTO chat_messages (channel_id, user_id, parent_id, content, type, created_at, updated_at, deleted_at)
      SELECT ${plantao}, ${ccih}, ${f}, CONCAT('${MARCA} F-resposta ', s), 'text',
             NOW() - INTERVAL 50 DAY + INTERVAL s SECOND, NOW() - INTERVAL 50 DAY + INTERVAL s SECOND,
             IF(s % 5 = 0, NOW() - INTERVAL 49 DAY, NULL)
        FROM (SELECT a.n + b.n * 10 + c.n * 100 AS s FROM
              (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) a,
              (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b,
              (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5) c) q
       WHERE s < ${RESPOSTAS_FICA}`),
  );
  await msg('F_recente', { canal: plantao, autor: enf, quando: dias(1), pai: f });
  await contarRespostas(f);

  const g = await msg('G', { canal: plantao, autor: enf, quando: dias(2), excluida: dias(2, -10) });
  await anexo(g, enf);

  // Manutenção (7 dias, arquivado)
  await msg('M1', { canal: manutencao, autor: man, quando: dias(8) });
  await msg('M2', { canal: manutencao, autor: man, quando: dias(6) });
  const m4 = await msg('M4', { canal: manutencao, autor: man, quando: dias(20) });
  await msg('M4_resposta', { canal: manutencao, autor: man, quando: dias(3), pai: m4 });
  await contarRespostas(m4);

  // Geral (sem prazo) e a conversa direta (prazo zero = sem prazo)
  await msg('Q', { canal: geral, autor: admin, quando: dias(400) });
  const r = await msg('R', { canal: geral, autor: admin, quando: dias(400), excluida: dias(399) });
  await anexo(r, admin);
  await msg('R_vazia', { canal: geral, autor: admin, quando: dias(300), excluida: dias(299), texto: '' });
  await msg('S', { canal: direta, autor: rh, quando: dias(400) });
}

/** O que a retenção TEM de apagar e limpar, calculado aqui, à parte da rotina. */
interface Esperado {
  apagadas: number[];
  /** raiz → reply_count depois. */
  replyCount: Map<number, number>;
  /** excluídas que ficam com texto ou anexo (D4). */
  limpas: number[];
  anexosApagados: number[];
  arquivosApagados: string[];
  reacoes: number[];
  mencoes: number[];
  favoritos: number[];
}

async function calcularEsperado(b: Banco): Promise<Esperado> {
  const limite = 'NOW() - INTERVAL c.retention_days DAY';
  const respostas = await ids(
    b,
    `SELECT m.id FROM chat_messages m JOIN chat_channels c ON c.id = m.channel_id
      WHERE c.retention_days > 0 AND m.parent_id IS NOT NULL AND m.created_at < ${limite}`,
  );
  const raizes = await ids(
    b,
    `SELECT m.id FROM chat_messages m JOIN chat_channels c ON c.id = m.channel_id
      WHERE c.retention_days > 0 AND m.parent_id IS NULL AND m.created_at < ${limite}
        AND NOT EXISTS (SELECT 1 FROM chat_messages r WHERE r.parent_id = m.id AND r.created_at >= ${limite})`,
  );
  const apagadas = [...respostas, ...raizes].sort((x, y) => x - y);
  const lista = apagadas.join(',') || '0';
  const replyCount = new Map<number, number>();
  for (const l of await linhas<{ id: number; rc: number; descontar: number }>(
    b,
    `SELECT p.id, p.reply_count AS rc, COUNT(*) AS descontar FROM chat_messages p
       JOIN chat_messages r ON r.parent_id = p.id
      WHERE r.id IN (${respostas.join(',') || '0'}) AND r.deleted_at IS NULL AND p.id NOT IN (${lista})
      GROUP BY p.id, p.reply_count`,
  )) {
    replyCount.set(Number(l.id), Math.max(Number(l.rc) - Number(l.descontar), 0));
  }
  const limpas = await ids(
    b,
    `SELECT m.id FROM chat_messages m WHERE m.deleted_at IS NOT NULL AND m.id NOT IN (${lista})
        AND (m.content <> '' OR EXISTS (SELECT 1 FROM chat_message_attachments a WHERE a.message_id = m.id))`,
  );
  const tocadas = [...apagadas, ...limpas].join(',') || '0';
  const anexos = await linhas<{ id: number; file_path: string }>(
    b,
    `SELECT id, file_path FROM chat_message_attachments WHERE message_id IN (${tocadas}) ORDER BY id`,
  );
  return {
    apagadas,
    replyCount,
    limpas,
    anexosApagados: anexos.map((l) => Number(l.id)),
    arquivosApagados: anexos.map((l) => l.file_path.split('/').pop()!).sort(),
    reacoes: await ids(b, `SELECT id FROM chat_message_reactions WHERE message_id IN (${lista})`),
    mencoes: await ids(b, `SELECT id FROM chat_mentions WHERE message_id IN (${lista})`),
    favoritos: await ids(b, `SELECT id FROM chat_bookmarks WHERE message_id IN (${lista})`),
  };
}

function criarPastaDeEnvio(nome: string): string {
  const raiz = join(pasta, nome);
  mkdirSync(join(raiz, 'chat', 'attachments'), { recursive: true });
  for (const arquivo of arquivos.keys()) writeFileSync(join(raiz, 'chat', 'attachments', arquivo), 'png!');
  return raiz;
}
const arquivosNaPasta = (raiz: string) => readdirSync(join(raiz, 'chat', 'attachments')).sort();

async function retencaoNode(banco: string, uploads: string): Promise<ExecucaoDoComando> {
  return rodarComandoDasTarefas(['chat-retencao'], banco, { UPLOADS_DIR: uploads });
}

const strs = (xs: readonly number[]) => xs.map(String);

let esperado: Esperado;
let antes: Retrato;
let somasAntes: Record<string, string>;

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'chat-retencao-semeado-'));
  mkdirSync(join(pasta, 'php', 'logs'), { recursive: true });
  caixa = join(pasta, 'caixa');
  mkdirSync(caixa);
  sendmail = join(pasta, 'sendmail.sh');
  writeFileSync(sendmail, `#!/bin/sh\ncat > "${caixa}/$(date +%s%N)-$$.eml"\n`);
  chmodSync(sendmail, 0o755);
  configPhp = join(pasta, 'config.php');
  // As travas e os caches do cron.php ficam na pasta do teste, nunca no storage/ do repositório.
  writeFileSync(
    configPhp,
    `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'php'))};
$c['backup']['path'] = ${JSON.stringify(join(pasta, 'php', 'backups'))};
return $c;
`,
  );
  semearAmbiente();
  const semeado = abrir(SEMEADO);
  soltarTravaDoTeste = await segurarRetencaoDoTeste(semeado);
  await acrescentarBordas(semeado);
  esperado = await calcularEsperado(semeado);
  antes = await retratar(semeado);
  somasAntes = await somasDoResto(semeado);
  for (const c of [COPIA_PHP, COPIA_NODE, COPIA_TROCA]) copiarBanco(c, SEMEADO);
  await definirSettings(abrir(COPIA_NODE).db, { 'cron.executor': 'node' });
}, 240_000);

afterAll(async () => {
  await soltarTravaDoTeste?.();
  for (const b of abertos) await b.encerrar();
  for (const b of BANCOS) apagarBanco(b);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe('o que o teste espera da retenção (as bordas, caso a caso)', () => {
  it('as bordas caem do lado certo do prazo', () => {
    const fora = new Set(esperado.apagadas);
    for (const nome of ['A', 'A1', 'A2', 'B1', 'C_vence', 'D', 'E', 'M1']) {
      expect(fora.has(borda[nome]!), `${nome} sai`).toBe(true);
    }
    for (const nome of [
      'B',
      'B2',
      'C_fica',
      'F',
      'F_recente',
      'G',
      'M2',
      'M4',
      'M4_resposta',
      'Q',
      'R',
      'R_vazia',
      'S',
    ]) {
      expect(fora.has(borda[nome]!), `${nome} fica`).toBe(false);
    }
    // a thread grande inteira (três lotes) e as respostas antigas da que fica
    expect(esperado.apagadas.length).toBe(8 + RESPOSTAS_GRANDE + RESPOSTAS_FICA);
    expect(esperado.replyCount.get(borda.B!)).toBe(1);
    expect(esperado.replyCount.get(borda.F!)).toBe(1);
    expect(esperado.replyCount.has(borda.E!)).toBe(false);
    // D4: as excluídas que ficam e ainda têm texto ou anexo (a vazia sem anexo fica como está)
    expect(esperado.limpas).toEqual([borda.G!, borda.R!].sort((x, y) => x - y));
    expect(esperado.arquivosApagados).toHaveLength(4);
    expect(esperado.reacoes).toHaveLength(1);
    expect(esperado.mencoes).toHaveLength(1);
    expect(esperado.favoritos).toHaveLength(1);
  });
});

describe('o cron do PHP (completo) contra a tarefa chat-retencao do Node', () => {
  it('PHP: o cron não muda nenhuma linha do chat nem manda nada do módulo; os arquivos ficam (PDC8)', async () => {
    const uploadsPhp = criarPastaDeEnvio('uploads-php');
    const saida = cronPhp(COPIA_PHP);
    expect(saida).toContain('concluído em');
    expect(saida).not.toContain(MARCA);
    const b = abrir(COPIA_PHP);
    const depois = await retratar(b);
    const d = diferenca(antes, depois);
    expect(doChat(d)).toEqual({});
    expect(doModuloChat(depois, d)).toEqual([]);
    for (const email of esvaziarCaixa()) expect(email).not.toContain(MARCA);
    expect(arquivosNaPasta(uploadsPhp)).toEqual([...arquivos.keys()].sort());
  }, 120_000);

  it('Node: apaga as linhas esperadas por id, limpa as excluídas, apaga só os arquivos delas; o resto do banco intacto', async () => {
    const uploadsNode = criarPastaDeEnvio('uploads-node');
    const r = await retencaoNode(COPIA_NODE, uploadsNode);
    expect(r.codigo, r.saida).toBe(0);
    const b = abrir(COPIA_NODE);
    const depois = await retratar(b);
    const d = diferenca(antes, depois);

    expect(Object.keys(doChat(d)).sort()).toEqual([
      'chat_bookmarks',
      'chat_mentions',
      'chat_message_attachments',
      'chat_message_reactions',
      'chat_messages',
    ]);
    const mensagens = d.chat_messages!;
    expect(mensagens.inseridas).toEqual([]);
    expect(mensagens.apagadas).toEqual(strs(esperado.apagadas));
    // alteradas: o reply_count das raízes que ficam e o texto das excluídas que ficam (com o updated_at do UPDATE)
    const alteradas = new Map(Object.entries(mensagens.alteradas));
    expect([...alteradas.keys()].sort()).toEqual(
      strs([...esperado.replyCount.keys(), ...esperado.limpas].sort((x, y) => x - y)).sort(),
    );
    for (const [raiz, rc] of esperado.replyCount) {
      expect(alteradas.get(String(raiz)), `raiz ${raiz}`).toEqual(['reply_count', 'updated_at']);
      expect(Number(depois.get('chat_messages')!.get(String(raiz))!.reply_count)).toBe(rc);
    }
    for (const id of esperado.limpas) {
      const cols = alteradas.get(String(id))!;
      const linha = depois.get('chat_messages')!.get(String(id))!;
      expect(linha.content).toBe('');
      expect(cols.filter((c) => c !== 'updated_at')).toEqual(
        antes.get('chat_messages')!.get(String(id))!.content === '' ? [] : ['content'],
      );
      expect(
        linha.deleted_at,
        'a exclusão continua lógica (o formato que o PHP de retorno lê)',
      ).not.toBeNull();
    }
    expect(d.chat_message_attachments).toEqual({
      inseridas: [],
      apagadas: strs(esperado.anexosApagados),
      alteradas: {},
    });
    expect(d.chat_message_reactions).toEqual({
      inseridas: [],
      apagadas: strs(esperado.reacoes),
      alteradas: {},
    });
    expect(d.chat_mentions).toEqual({ inseridas: [], apagadas: strs(esperado.mencoes), alteradas: {} });
    expect(d.chat_bookmarks).toEqual({ inseridas: [], apagadas: strs(esperado.favoritos), alteradas: {} });

    // nada de notificação, e-mail ou auditoria: as mesmas do PHP (nenhuma)
    expect(d.notifications).toBeUndefined();
    expect(d.mail_queue).toBeUndefined();
    expect(d.audit_log).toBeUndefined();
    // settings: só o registro da execução (o cron.executor = node foi o teste que gravou na cópia)
    const s = d.settings!;
    expect(s.inseridas.filter((k) => k !== 'cron.executor')).toEqual([Nucleo.chaveExecucao('chat-retencao')]);
    expect(s.apagadas).toEqual([]);
    expect(Object.keys(s.alteradas).filter((k) => k !== 'cron.executor')).toEqual([]);
    expect(await somasDoResto(b)).toEqual(somasAntes);

    // os arquivos: só os dos anexos apagados
    const ficaram = [...arquivos.keys()].filter((a) => !esperado.arquivosApagados.includes(a)).sort();
    expect(arquivosNaPasta(uploadsNode)).toEqual(ficaram);

    // saída e registro só com contagens
    const registro = JSON.parse(
      String(depois.get('settings')!.get(Nucleo.chaveExecucao('chat-retencao'))!.setting_value),
    ) as Nucleo.RegistroExecucao;
    expect(registro.situacao).toBe('ok');
    expect(registro.contagens).toEqual({
      canais: 2,
      respostas: esperado.apagadas.filter(
        (id) => antes.get('chat_messages')!.get(String(id))!.parent_id !== null,
      ).length,
      raizes: esperado.apagadas.filter(
        (id) => antes.get('chat_messages')!.get(String(id))!.parent_id === null,
      ).length,
      anexos: esperado.anexosApagados.length,
      arquivosApagados: esperado.arquivosApagados.length,
      excluidasLimpas: esperado.limpas.length,
      // seg1-01: nenhuma notificação do chat do banco semeado é anterior ao prazo (d.notifications acima)
      notificacoes: 0,
    });
    for (const texto of [r.saida, JSON.stringify(registro)]) {
      expect(texto).not.toContain(MARCA);
      expect(texto).not.toContain('folha-em-branco');
      expect(texto).not.toMatch(/c{20}/);
      expect(texto).not.toContain('Enfermagem');
    }
    // nada órfão: nenhuma resposta sem raiz, nenhum anexo sem mensagem
    expect(
      await ids(
        b,
        'SELECT r.id FROM chat_messages r LEFT JOIN chat_messages p ON p.id = r.parent_id WHERE r.parent_id IS NOT NULL AND p.id IS NULL',
      ),
    ).toEqual([]);
    expect(
      await ids(
        b,
        'SELECT a.id FROM chat_message_attachments a LEFT JOIN chat_messages m ON m.id = a.message_id WHERE m.id IS NULL',
      ),
    ).toEqual([]);
  }, 120_000);
});

describe('o executor trocado no meio (§8.5): nada em dobro', () => {
  it('php → nada; cron do PHP → chat intacto; node → cumpre; de novo → nada; trava → nada; volta ao PHP → intacto', async () => {
    const uploads = criarPastaDeEnvio('uploads-troca');
    const b = abrir(COPIA_TROCA);

    // 1. executor php (o padrão até a virada): a tarefa do Node não faz nada
    await definirSettings(b.db, { 'cron.executor': 'php' });
    const r1 = await retencaoNode(COPIA_TROCA, uploads);
    expect(r1.codigo).toBe(0);
    expect(r1.saida).toContain('executor é o PHP (cron.executor); nada a fazer');
    // 2. o cron do PHP roda (é ele quem tem o executor) e não toca o chat
    cronPhp(COPIA_TROCA);
    const aposPhp = await retratar(b);
    const d2 = diferenca(antes, aposPhp);
    expect(doChat(d2)).toEqual({});
    expect(doModuloChat(aposPhp, d2)).toEqual([]);

    // 3. a virada: executor node; a tarefa cumpre o prazo — o mesmo resultado da cópia do Node
    await definirSettings(b.db, { 'cron.executor': 'node' });
    const r3 = await retencaoNode(COPIA_TROCA, uploads);
    expect(r3.codigo, r3.saida).toBe(0);
    const aposNode = await retratar(b);
    const d3 = doChat(diferenca(aposPhp, aposNode));
    expect(d3.chat_messages!.apagadas).toEqual(strs(esperado.apagadas));
    expect(d3.chat_message_attachments!.apagadas).toEqual(strs(esperado.anexosApagados));

    // 4. de novo, logo em seguida: nada mais a apagar nem a limpar
    const r4 = await retencaoNode(COPIA_TROCA, uploads);
    expect(r4.codigo).toBe(0);
    const aposDeNovo = await retratar(b);
    expect(doChat(diferenca(aposNode, aposDeNovo))).toEqual({});
    const reg = JSON.parse(
      String(aposDeNovo.get('settings')!.get(Nucleo.chaveExecucao('chat-retencao'))!.setting_value),
    ) as Nucleo.RegistroExecucao;
    expect(reg.contagens).toEqual({
      canais: 2,
      respostas: 0,
      raizes: 0,
      anexos: 0,
      arquivosApagados: 0,
      excluidasLimpas: 0,
      notificacoes: 0,
    });

    // 5. com a trava ocupada (outra execução em andamento), nada
    const trava = await pegarTrava(b, 'chat-retencao');
    try {
      const saida: string[] = [];
      const r5 = await executarTarefa('chat-retencao', {
        banco: b,
        config: configDeTeste({ UPLOADS_DIR: uploads }),
        modulos: MODULOS,
        simular: false,
        saida: (l) => saida.push(l),
      });
      expect(r5).toBe(0);
      expect(saida.join('\n')).toMatch(/já há uma execução de chat-retencao em andamento/);
    } finally {
      await soltarTrava(trava!, 'chat-retencao');
    }
    expect(doChat(diferenca(aposDeNovo, await retratar(b)))).toEqual({});

    // 6. o retorno ao PHP (R1): o cron não toca o que o Node deixou, nem manda nada do chat
    await definirSettings(b.db, { 'cron.executor': 'php' });
    cronPhp(COPIA_TROCA);
    const aposRetorno = await retratar(b);
    const d6 = diferenca(aposDeNovo, aposRetorno);
    expect(doChat(d6)).toEqual({});
    expect(doModuloChat(aposRetorno, d6)).toEqual([]);
    for (const email of esvaziarCaixa()) expect(email).not.toContain(MARCA);
    expect(existsSync(join(uploads, 'chat', 'attachments', esperado.arquivosApagados[0]!))).toBe(false);
  }, 240_000);
});
