/**
 * A rotina de vencimento (docs/porte-documentos-parte2.md §7.3; DI96–DI104,
 * XI11, XI12, XI14) contra o cron do PHP de verdade (`php cron.php
 * --module=documentos`), em duas cópias do MESMO banco:
 *  - dia comum (relógio de verdade dos dois lados) e segunda-feira (o PHP sob
 *    a libfaketime, o Node com o relógio fixado no mesmo instante; o
 *    CURDATE() é o do banco nos dois, como no PHP);
 *  - as notificações gravadas, linha a linha (pessoa, módulo, tipo, título,
 *    mensagem com o marcador, link no formato antigo);
 *  - os e-mails: o PHP envia na hora ao SMTP de teste; o Node enfileira e a
 *    fila do núcleo entrega ao MESMO SMTP — mensagens normalizadas iguais
 *    (destinatário, assunto, corpo do mail_template, link absoluto);
 *  - os dois sentidos: o Node depois do PHP e o PHP depois do Node não
 *    avisam de novo (o dedupe de cada um lê as notificações do outro);
 *  - o título longo (XI11): desde a U6 (23/12/2026) os dois cortam igual e
 *    seguem — paridade; e a divergência aprovada do marcador no meio da
 *    mensagem ou com "_" curinga (XI14).
 * Tudo fictício (pessoas tvenc_*, e-mails @example.com, SMTP só em 127.0.0.1).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco, Db } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import {
  AVISO_A_GESTORES,
  destinatariosDoAviso,
  type Gestor,
} from '../../src/modulos/documentos/indicadores/destinatarios';
import {
  diasEntre,
  emailVencendo,
  emailVencido,
  executarVencimentos,
  modeloDeEmail,
  strtotimeDia,
  tituloVencendo,
} from '../../src/modulos/documentos/indicadores/vencimentos';
import { hojeSaoPaulo } from '../../src/nucleo/datas';
import { processarFila } from '../../src/nucleo/email/fila';
import { executarTarefa } from '../../src/nucleo/tarefas/executor';
import { configDeTeste } from '../apoio/ambiente';
import { consultarDocumentos2Php } from '../apoio/documentos2';
import {
  APP_KEY_TESTE,
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  normalizarMensagemSmtp,
  sorteador,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';

const P = 'tvenc_';
const ORIGEM = 'http://localhost:5173';
const C_PHP = nomeDaCopia('vphp');
const C_NODE = nomeDaCopia('vnode');
const S_PHP = nomeDaCopia('vsphp');
const S_NODE = nomeDaCopia('vsnode');
const L_PHP = nomeDaCopia('vlphp');
const L_NODE = nomeDaCopia('vlnode');
const X_PHP = nomeDaCopia('vxphp');
const X_NODE = nomeDaCopia('vxnode');
const COPIAS = [C_PHP, C_NODE, S_PHP, S_NODE, L_PHP, L_NODE, X_PHP, X_NODE];

let pasta: string;
let configPhp: string;
let smtp: SmtpFalso;
const abertos: Banco[] = [];

function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

/** A libfaketime nos lugares de sempre (como em php-meses.test.ts). */
function libfaketime(): string {
  const candidatos = [
    process.env.CARAC_LIBFAKETIME ?? '',
    '/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1',
    '/usr/lib/aarch64-linux-gnu/faketime/libfaketime.so.1',
    '/usr/lib/faketime/libfaketime.so.1',
  ];
  const achada = candidatos.find((c) => c !== '' && existsSync(c));
  if (!achada) throw new Error('libfaketime não encontrada (apt install faketime)');
  return achada;
}

/** `php cron.php --module=documentos` como o cron unificado o chama, sem bloquear o SMTP de teste. */
function rodarCronPhp(banco: string, agora?: Date): Promise<{ codigo: number | null; saida: string }> {
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    UNIFICAR_CONFIG: configPhp,
    UNIFICAR_DB_NAME: banco,
  };
  if (agora) {
    // "@" = começa nesse instante e o relógio anda (o SMTP mede tempo).
    Object.assign(env, {
      LD_PRELOAD: libfaketime(),
      TZ: 'UTC',
      FAKETIME: `@${agora.toISOString().slice(0, 19).replace('T', ' ')}`,
      FAKETIME_DONT_FAKE_MONOTONIC: '1',
    });
  }
  return new Promise((ok, falha) => {
    const filho = spawn(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'cron.php'), '--module=documentos'], {
      cwd: RAIZ,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let saida = '';
    filho.stdout.on('data', (d: Buffer) => (saida += d.toString('utf8')));
    filho.stderr.on('data', (d: Buffer) => (saida += d.toString('utf8')));
    filho.on('error', falha);
    filho.on('close', (codigo) => ok({ codigo, saida }));
  });
}

// ---------------------------------------------------------------------------
// As fixtures (gravadas igualzinho nas duas cópias: os ids coincidem)
// ---------------------------------------------------------------------------

interface Ids {
  pessoas: Record<string, number>;
  docs: Record<string, number>;
}

async function semear(db: Db, docs: [string, string, Record<string, unknown>?][]): Promise<Ids> {
  // Só as fixtures entram na rotina: as outras pessoas e documentos da cópia saem de cena.
  await db.execute(sql`UPDATE users SET active = 0 WHERE username NOT LIKE ${`${P}%`}`);
  await db.execute(sql`UPDATE doc_documents SET deleted_at = NOW() WHERE deleted_at IS NULL`);
  await db.execute(sql`DELETE FROM notifications`);
  await db.execute(sql`DELETE FROM mail_queue`);
  const pessoas: Record<string, number> = {};
  const pessoa = async (
    login: string,
    nome: string,
    email: string,
    extra: { admin?: boolean; ativo?: boolean } = {},
  ) => {
    const [r] = (await db.execute(sql`
      INSERT INTO users (name, username, email, password_hash, is_admin, active)
      VALUES (${nome}, ${P + login}, ${email}, NULL, ${extra.admin ? 1 : 0}, ${extra.ativo === false ? 0 : 1})`)) as unknown as [
      { insertId: number },
    ];
    pessoas[login] = Number(r.insertId);
    return pessoas[login];
  };
  const conceder = (tipo: 'user' | 'group', id: number, permitido = 1) =>
    db.execute(sql`INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
                   VALUES (${tipo}, ${id}, 'documentos', 'documents.approve', ${permitido})`);
  const ana = await pessoa('ana', `Ana Fictícia <b>&amp;</b> "O'Neil"`, `${P}ana@example.com`);
  await conceder('user', ana);
  const bruno = await pessoa('bruno', 'Bruno Fictício', `${P}bruno@example.com`);
  const [g] = (await db.execute(
    sql`INSERT INTO user_groups (name) VALUES (${`${P}gestores`})`,
  )) as unknown as [{ insertId: number }];
  await db.execute(sql`INSERT INTO user_group_members (group_id, user_id) VALUES (${g.insertId}, ${bruno})`);
  await conceder('group', Number(g.insertId));
  await pessoa('carla', 'Carla Fictícia (admin)', '', { admin: true });
  // Davi tem a permissão pelo grupo e a perde por uma negação individual.
  const davi = await pessoa('davi', 'Davi Negado', `${P}davi@example.com`);
  await db.execute(sql`INSERT INTO user_group_members (group_id, user_id) VALUES (${g.insertId}, ${davi})`);
  await conceder('user', davi, 0);
  const eva = await pessoa('eva', 'Eva Inativa', `${P}eva@example.com`, { ativo: false });
  await conceder('user', eva);
  const fabio = await pessoa('fabio', 'Fábio Espaço', ` ${P}fabio@example.com`);
  await conceder('user', fabio);
  const gil = await pessoa('gil', 'Gil Sem E-mail Válido', 'invalido');
  await conceder('user', gil);

  const ids: Record<string, number> = {};
  for (const [chave, titulo, extra] of docs) {
    const e = {
      controlado: 1,
      validade: sql`CURDATE()`,
      aviso: 30,
      categoria: 'POPs',
      removido: false,
      ...extra,
    };
    const [r] = (await db.execute(sql`
      INSERT INTO doc_documents (hospital_id, title, category, is_controlled, status, expiration_date, notify_days_before, deleted_at, source)
      VALUES (1, ${titulo}, ${e.categoria}, ${e.controlado}, 'approved', ${e.validade}, ${e.aviso},
              ${e.removido ? sql`NOW()` : null}, 'upload')`)) as unknown as [{ insertId: number }];
    ids[chave] = Number(r.insertId);
  }
  return { pessoas, docs: ids };
}

const dia = (n: number) => sql`DATE_ADD(CURDATE(), INTERVAL ${n} DAY)`;

/** O cenário principal: vencendo, vencidos (horário de verão de 2018/2019 incluído) e dedupe. */
const DOCS_PRINCIPAIS: [string, string, Record<string, unknown>?][] = [
  ['hoje', `${P}Vence hoje`],
  ['cinco', `${P}Política <A&B> "teste" 'aspas'`, { validade: dia(5), categoria: 'Qualidade & Segurança' }],
  ['trinta', `${P}No limite de 30`, { validade: dia(30) }],
  ['trintaUm', `${P}Fora da janela`, { validade: dia(31) }],
  ['quarenta', `${P}Janela própria de 45`, { validade: dia(40), aviso: 45 }],
  ['naoControlado', `${P}Não controlado`, { validade: dia(3), controlado: 0 }],
  ['removido', `${P}Removido`, { validade: dia(3), removido: true }],
  ['semValidade', `${P}Sem validade`, { validade: null }],
  ['dedupe', `${P}Já avisado`, { validade: dia(2) }],
  ['vencido3', `${P}Vencido há 3`, { validade: dia(-3) }],
  ['vencido400', `${P}Vencido há 400`, { validade: dia(-400) }],
  ['verao1', `${P}Vencido no início do horário de verão`, { validade: '2018-11-04' }],
  ['verao2', `${P}Vencido no horário de verão`, { validade: '2019-01-15' }],
  ['dedupeVencido', `${P}Vencido já avisado`, { validade: dia(-10) }],
];

/** Notificações de antes (as janelas de 24 h e de 7 dias, DI99/DI102). */
async function avisosAnteriores(db: Db, ids: Ids): Promise<void> {
  const avisar = (pessoa: string, tipo: string, doc: string, horas: number) =>
    db.execute(sql`INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
      VALUES (${ids.pessoas[pessoa]!}, 'documentos', ${tipo}, ${`${P}aviso anterior`},
              ${`O documento "x" (categoria: y) vence em 01/01/2030. [doc_id=${ids.docs[doc]!}]`},
              ${`index.php?m=documentos&url=documents%2Fview&id=${ids.docs[doc]!}`}, NOW() - INTERVAL ${horas} HOUR)`);
  await avisar('ana', 'document_expiring', 'dedupe', 2); // dentro das 24 h: pula
  await avisar('bruno', 'document_expiring', 'dedupe', 25); // fora: avisa de novo
  await avisar('ana', 'document_expired', 'dedupeVencido', 6 * 24); // dentro dos 7 dias: pula
  await avisar('bruno', 'document_expired', 'dedupeVencido', 8 * 24); // fora: avisa de novo
}

async function configurarEmail(db: Db): Promise<void> {
  await db.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'mail.%' OR setting_key LIKE 'tarefas.%'`);
  await definirSettings(db, {
    'mail.enabled': '1',
    'mail.host': '127.0.0.1',
    'mail.port': String(smtp.porta),
    'mail.encryption': '',
    'mail.user': '',
    'mail.pass': '',
    'mail.from': 'portal@example.com',
    'mail.from_name': 'Portal Fictício',
    'mail.ehlo': 'portal.example.com',
    'mail.timeout': '5',
    'mail.fallback_mail': '0',
    'cron.executor': null,
  });
}

interface Notificacao {
  user_id: number;
  module: string;
  type: string;
  title: string;
  message: string;
  link: string;
  lida: number;
}

async function novasNotificacoes(db: Db, marco: number): Promise<Notificacao[]> {
  const r = await db.execute(sql`
    SELECT user_id, module, type, title, message, link, read_at IS NOT NULL AS lida
      FROM notifications WHERE id > ${marco} ORDER BY user_id, type, message`);
  return linhas<Notificacao>(r).map((n) => ({ ...n, user_id: Number(n.user_id), lida: Number(n.lida) }));
}

async function ultimaNotificacao(db: Db): Promise<number> {
  const [r] = linhas<{ m: number | null }>(await db.execute(sql`SELECT MAX(id) AS m FROM notifications`));
  return Number(r?.m ?? 0);
}

/** As mensagens que o SMTP de teste recebeu, normalizadas e em ordem estável; esvazia a caixa. */
function caixa(): { para: string; dados: string }[] {
  const r = smtp.mensagens
    .map((m) => ({ para: m.para, dados: normalizarMensagemSmtp(m.dados) }))
    .sort((a, b) => (a.para + a.dados < b.para + b.dados ? -1 : 1));
  smtp.limpar();
  return r;
}

/** A próxima segunda-feira (ou hoje, se for segunda) ao meio-dia de São Paulo. */
function segundaFeira(): Date {
  const agora = new Date();
  for (let i = 0; i < 7; i++) {
    const d = new Date(agora.getTime() + i * 86_400_000);
    const nome = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short' }).format(
      d,
    );
    if (nome === 'Mon') {
      const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
      return new Date(`${ymd}T12:00:00-03:00`);
    }
  }
  throw new Error('sem segunda-feira em 7 dias');
}

/** Nenhum título, nome ou e-mail na saída do comando (o journal). */
function semDadoPessoal(texto: string): void {
  expect(texto).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/);
  for (const proibido of ['Fictíci', 'Política', 'Vence hoje', 'Vencido', 'Negado', P]) {
    expect(texto).not.toContain(proibido);
  }
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'vencimentos-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  configPhp = join(pasta, 'config.php');
  // Travas e logs do cron.php na pasta do teste; o BASE_URL do e-mail = a origem do APP_URL do Node.
  writeFileSync(
    configPhp,
    `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};
$c['backup']['path'] = ${JSON.stringify(join(pasta, 'backups'))};
$c['app']['base_url'] = ${JSON.stringify(ORIGEM)};
return $c;
`,
  );
  smtp = await SmtpFalso.iniciar();
}, 60_000);

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  await smtp?.parar();
  for (const c of COPIAS) apagarBanco(c);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

async function preparar(php: string, node: string, docs: typeof DOCS_PRINCIPAIS) {
  copiarBanco(php);
  copiarBanco(node);
  const bPhp = abrir(php);
  const bNode = abrir(node);
  const idsPhp = await semear(bPhp.db, docs);
  const idsNode = await semear(bNode.db, docs);
  expect(idsNode).toEqual(idsPhp);
  for (const b of [bPhp, bNode]) await configurarEmail(b.db);
  return { bPhp, bNode, ids: idsPhp };
}

// ---------------------------------------------------------------------------

describe('dia comum: PHP (cron.php) × Node (tarefa pelo executor), duas cópias do mesmo banco', () => {
  it('as mesmas notificações, os mesmos e-mails, e nenhum aviso repetido nos dois sentidos', async () => {
    const { bPhp, bNode, ids } = await preparar(C_PHP, C_NODE, DOCS_PRINCIPAIS);
    for (const b of [bPhp, bNode]) await avisosAnteriores(b.db, ids);
    const marcoPhp = await ultimaNotificacao(bPhp.db);
    const marcoNode = await ultimaNotificacao(bNode.db);

    const php = await rodarCronPhp(C_PHP);
    expect(php.codigo, php.saida).toBe(0);
    const doPhp = caixa();

    await definirSettings(bNode.db, { 'cron.executor': 'node' });
    const config = configDeTeste({ DB_NAME: C_NODE, APP_KEY: APP_KEY_TESTE });
    const saida: string[] = [];
    const codigo = await executarTarefa('documentos-vencimentos', {
      banco: bNode,
      config,
      modulos: MODULOS,
      saida: (l) => saida.push(l),
    });
    expect(codigo, saida.join('\n')).toBe(Nucleo.SAIDA_TAREFA.ok);
    semDadoPessoal(saida.join('\n'));

    // notificações, linha a linha
    const nPhp = await novasNotificacoes(bPhp.db, marcoPhp);
    const nNode = await novasNotificacoes(bNode.db, marcoNode);
    expect(nPhp.length).toBeGreaterThan(0);
    expect(nNode).toEqual(nPhp);

    // quem recebe: ana, bruno (grupo), carla (admin), fábio e gil; davi (negado) e eva (inativa) não
    const quem = new Set(nNode.map((n) => n.user_id));
    for (const p of ['ana', 'bruno', 'carla', 'fabio', 'gil'])
      expect(quem.has(ids.pessoas[p]!), p).toBe(true);
    for (const p of ['davi', 'eva']) expect(quem.has(ids.pessoas[p]!), p).toBe(false);
    // o dedupe de 24 h: ana não recebe de novo o "Já avisado"; bruno recebe
    const doDedupe = nNode.filter((n) => n.message.endsWith(`[doc_id=${ids.docs.dedupe}]`));
    expect(doDedupe.map((n) => n.user_id)).not.toContain(ids.pessoas.ana);
    expect(doDedupe.map((n) => n.user_id)).toContain(ids.pessoas.bruno);
    // fora da janela, não controlado, removido e sem validade: ninguém avisado
    for (const d of ['trintaUm', 'naoControlado', 'removido', 'semValidade']) {
      expect(
        nNode.some((n) => n.message.endsWith(`[doc_id=${ids.docs[d]}]`)),
        d,
      ).toBe(false);
    }

    // e-mails: o Node enfileirou (só e-mails válidos, sem aparar) e a fila entrega o mesmo ao SMTP
    const fila = linhas<{
      to_email: string;
      subject: string;
      module: string;
      ref_type: string;
      ref_id: number;
    }>(
      await bNode.db.execute(
        sql`SELECT to_email, subject, module, ref_type, ref_id FROM mail_queue ORDER BY id`,
      ),
    );
    expect(fila.length).toBe(doPhp.length);
    expect(new Set(fila.map((f) => f.to_email))).toEqual(
      new Set([`${P}ana@example.com`, `${P}bruno@example.com`]),
    );
    expect(new Set(fila.map((f) => `${f.module}/${f.ref_type}`))).toEqual(
      new Set(
        ['documentos/documento_vencendo'].concat(
          nNode.some((n) => n.type === 'document_expired') ? ['documentos/documento_vencido'] : [],
        ),
      ),
    );
    const entrega = await processarFila(bNode.db, config, 300);
    expect(entrega.enviados).toBe(fila.length);
    await new Promise((ok) => setTimeout(ok, 100));
    const doNode = caixa();
    expect(doNode).toEqual(doPhp);
    expect(doNode[0]!.dados).toContain(
      `href="${ORIGEM}/index.php?m=documentos&amp;url=documents%2Fview&amp;id=`,
    );

    // contagens da saída do PHP = registro do Node
    const [r] = linhas<{ v: string }>(
      await bNode.db.execute(
        sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('documentos-vencimentos')}`,
      ),
    );
    const registro = Nucleo.RegistroExecucao.parse(JSON.parse(r!.v));
    expect(php.saida).toContain(`Notificações criadas: ${registro.contagens.notificacoes}`);
    expect(php.saida).toContain(`E-mails enviados: ${registro.contagens.emails}`);
    expect(php.saida).toContain(`Documentos vencendo: ${registro.contagens.vencendo}`);
    expect(registro.contagens.falhas).toBe(0);
    semDadoPessoal(JSON.stringify(registro));

    // os dois sentidos: o Node no banco do PHP e o PHP no banco do Node não avisam de novo
    const m1 = await ultimaNotificacao(bPhp.db);
    const deNovoNode = await executarVencimentos(bPhp, configDeTeste({ APP_KEY: APP_KEY_TESTE }), {
      simular: false,
      linha: () => {},
    });
    expect(deNovoNode.contagens).toMatchObject({ notificacoes: 0, emails: 0, falhas: 0 });
    expect(await novasNotificacoes(bPhp.db, m1)).toEqual([]);
    const m2 = await ultimaNotificacao(bNode.db);
    await definirSettings(bNode.db, { 'cron.executor': null });
    const deNovoPhp = await rodarCronPhp(C_NODE);
    expect(deNovoPhp.codigo, deNovoPhp.saida).toBe(0);
    expect(deNovoPhp.saida).toContain('Notificações criadas: 0');
    expect(await novasNotificacoes(bNode.db, m2)).toEqual([]);
    expect(caixa()).toEqual([]);
  }, 120_000);
});

describe('segunda-feira: os vencidos (DI102), com o PHP sob a libfaketime', () => {
  it('as mesmas notificações e e-mails dos vencidos, horário de verão antigo incluído', async () => {
    const { bPhp, bNode, ids } = await preparar(S_PHP, S_NODE, DOCS_PRINCIPAIS);
    for (const b of [bPhp, bNode]) await avisosAnteriores(b.db, ids);
    const marco = await ultimaNotificacao(bPhp.db);
    expect(await ultimaNotificacao(bNode.db)).toBe(marco);
    const segunda = segundaFeira();
    const php = await rodarCronPhp(S_PHP, segunda);
    expect(php.codigo, php.saida).toBe(0);
    expect(php.saida).toContain('Documentos vencidos:');
    const doPhp = caixa();
    const linhasNode: string[] = [];
    const r = await executarVencimentos(bNode, configDeTeste({ APP_KEY: APP_KEY_TESTE }), {
      simular: false,
      linha: (l) => linhasNode.push(l),
      agora: segunda,
    });
    expect(r.contagens.vencidos).toBeGreaterThan(0);
    semDadoPessoal(linhasNode.join('\n'));
    const nPhp = await novasNotificacoes(bPhp.db, marco);
    const nNode = await novasNotificacoes(bNode.db, marco);
    expect(nNode).toEqual(nPhp);
    const vencidos = nNode.filter((n) => n.type === 'document_expired');
    expect(vencidos.length).toBeGreaterThan(0);
    // 7 dias: ana não recebe o "Vencido já avisado"; bruno recebe
    const ded = vencidos.filter((n) => n.message.endsWith(`[doc_id=${ids.docs.dedupeVencido}]`));
    expect(ded.map((n) => n.user_id)).not.toContain(ids.pessoas.ana);
    expect(ded.map((n) => n.user_id)).toContain(ids.pessoas.bruno);
    expect(vencidos.some((n) => n.message.includes('(venceu em 04/11/2018)'))).toBe(true);
    await processarFila(bNode.db, configDeTeste({ DB_NAME: S_NODE, APP_KEY: APP_KEY_TESTE }), 300);
    await new Promise((ok) => setTimeout(ok, 100));
    expect(caixa()).toEqual(doPhp);
  }, 120_000);
});

describe('XI11 (paridade desde a U6) e divergências aprovadas', () => {
  // Até a U6 (correções urgentes de 23/12/2026, docs/correcoes-legado.md) o
  // PHP parava com "ERRO:" diante do título longo e não avisava ninguém
  // (PDI4); desde então ele corta o título pela mesma régua do app
  // (tituloDaNotificacao) e segue: paridade.
  it('XI11: título acima de ~162 caracteres — PHP e Node cortam igual e avisam todos os gestores', async () => {
    const longo = `${P}${'Procedimento fictício de longa denominação '.repeat(4)}`.slice(0, 171);
    const { bPhp, bNode, ids } = await preparar(L_PHP, L_NODE, [
      ['longo', longo, { validade: dia(5) }],
      ['curto', `${P}Curto`, { validade: dia(6) }],
    ]);
    const php = await rodarCronPhp(L_PHP);
    expect(php.codigo, php.saida).toBe(0);
    expect(php.saida).not.toContain('ERRO:');
    await new Promise((ok) => setTimeout(ok, 100));
    const doPhp = caixa();
    const r = await executarVencimentos(bNode, configDeTeste({ APP_KEY: APP_KEY_TESTE }), {
      simular: false,
      linha: () => {},
    });
    expect(r.contagens.falhas).toBe(0);
    const nPhp = await novasNotificacoes(bPhp.db, 0);
    const n = await novasNotificacoes(bNode.db, 0);
    expect(n).toEqual(nPhp);
    const doLongo = n.filter((x) => x.message.endsWith(`[doc_id=${ids.docs.longo}]`));
    const doCurto = n.filter((x) => x.message.endsWith(`[doc_id=${ids.docs.curto}]`));
    expect(doLongo.length).toBe(5);
    expect(doCurto.length).toBe(5);
    for (const x of doLongo) {
      expect(x.title.length).toBe(190);
      expect(x.title.endsWith('…')).toBe(true);
      expect(x.title.startsWith('Documento vence em 5 dias: ')).toBe(true);
      expect(x.message).toContain(longo); // a mensagem leva o título inteiro
    }
    expect(doCurto[0]!.title).toBe(`Documento vence em 6 dias: ${P}Curto`);
    await processarFila(bNode.db, configDeTeste({ DB_NAME: L_NODE, APP_KEY: APP_KEY_TESTE }), 300);
    await new Promise((ok) => setTimeout(ok, 100));
    expect(caixa()).toEqual(doPhp);
  }, 120_000);

  it('XI14: o marcador só vale no fim da mensagem e o "_" não é curinga (PDI15)', async () => {
    const { bPhp, bNode, ids } = await preparar(X_PHP, X_NODE, [
      ['alvo', `${P}Alvo`, { validade: dia(4) }],
      ['outro', `${P}Outro`, { validade: dia(4) }],
    ]);
    // Avisos de antes que o PHP confunde com o do "alvo": o marcador dele no meio
    // da mensagem de outro documento (para a ana) e com "_" trocado (para o bruno).
    for (const b of [bPhp, bNode]) {
      await b.db
        .execute(sql`INSERT INTO notifications (user_id, module, type, title, message, created_at) VALUES
        (${ids.pessoas.ana!}, 'documentos', 'document_expiring', 't',
         ${`O documento "Ver [doc_id=${ids.docs.alvo}]" (categoria: POPs) vence em 01/01/2030. [doc_id=${ids.docs.outro}]`}, NOW() - INTERVAL 1 HOUR),
        (${ids.pessoas.bruno!}, 'documentos', 'document_expiring', 't',
         ${`O documento "x" (categoria: POPs) vence em 01/01/2030. [docXid=${ids.docs.alvo}]`}, NOW() - INTERVAL 1 HOUR)`);
    }
    const marco = await ultimaNotificacao(bPhp.db);
    const php = await rodarCronPhp(X_PHP);
    expect(php.codigo, php.saida).toBe(0);
    caixa();
    await executarVencimentos(bNode, configDeTeste({ APP_KEY: APP_KEY_TESTE }), {
      simular: false,
      linha: () => {},
    });
    const doAlvo = (n: Notificacao[]) =>
      n.filter((x) => x.message.endsWith(`[doc_id=${ids.docs.alvo}]`)).map((x) => x.user_id);
    const nPhp = await novasNotificacoes(bPhp.db, marco);
    const nNode = await novasNotificacoes(bNode.db, marco);
    // o PHP pulou ana e bruno para o "alvo"; o Node avisou os dois
    expect(doAlvo(nPhp)).not.toContain(ids.pessoas.ana);
    expect(doAlvo(nPhp)).not.toContain(ids.pessoas.bruno);
    expect(doAlvo(nNode)).toContain(ids.pessoas.ana);
    expect(doAlvo(nNode)).toContain(ids.pessoas.bruno);
    // o resto é igual
    const semAlvo = (n: Notificacao[]) => n.filter((x) => !x.message.endsWith(`[doc_id=${ids.docs.alvo}]`));
    expect(semAlvo(nNode)).toEqual(semAlvo(nPhp));
    await processarFila(bNode.db, configDeTeste({ DB_NAME: X_NODE, APP_KEY: APP_KEY_TESTE }), 300);
    caixa();
  }, 120_000);
});

// ---------------------------------------------------------------------------
// Unidades: o mail_template, as datas do PHP e o ponto de troca dos destinatários
// ---------------------------------------------------------------------------

describe('mail_template() e os corpos dos e-mails (DI101) contra o PHP', () => {
  it('600 combinações de títulos, nomes, categorias e dias, byte a byte', () => {
    const r = sorteador(2026);
    const pedaco = () =>
      ['Ana', '<script>', '&amp;', '"aspas"', "O'Neil", 'ç ã é', '🙂', '  ', '\\', '%s', 'Linha\nnova'][
        Math.floor(r() * 11)
      ]!;
    const casos = Array.from({ length: 600 }, (_, i) => ({
      titulo: `${pedaco()} ${pedaco()} ${i}`,
      corpo: `<p>${pedaco()}</p>`,
      url: `${ORIGEM}/index.php?m=documentos&url=documents%2Fview&id=${i}`,
      dias: Math.floor(r() * 40),
      nome: `${pedaco()} ${pedaco()}`,
      categoria: pedaco(),
    }));
    const php = consultarDocumentos2Php<string>(
      casos.map((c) => ({ tipo: 'emailVencimento', titulo: c.titulo, corpo: c.corpo, url: c.url })),
    );
    const ano = hojeSaoPaulo().slice(0, 4);
    casos.forEach((c, i) => {
      expect(modeloDeEmail(c.titulo, c.corpo, c.url, 'Ver documento', ano), c.titulo).toBe(php[i]);
    });
    // os dois corpos montados como o cron monta (texto do PHP refeito à mão)
    const doc = { id: 7, titulo: 'A <b> & "c"', categoria: 'Q & S', validade: '2027-03-09', setorId: null };
    const e = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    const url = `${ORIGEM}/index.php?m=documentos&url=documents%2Fview&id=7`;
    const [hoje, cinco, vencido] = consultarDocumentos2Php<string>([
      {
        tipo: 'emailVencimento',
        titulo: 'Documento vencendo',
        corpo: `<p>Olá ${e("Zé O'Neil")},</p><p>O documento <strong>${e(doc.titulo)}</strong> vence <strong>HOJE</strong>.</p><p><strong>Data de validade:</strong> 09/03/2027<br><strong>Categoria:</strong> ${e(doc.categoria)}</p>`,
        url,
      },
      {
        tipo: 'emailVencimento',
        titulo: 'Documento vencendo',
        corpo: `<p>Olá ${e("Zé O'Neil")},</p><p>O documento <strong>${e(doc.titulo)}</strong> vencerá em <strong>5 dia(s)</strong>.</p><p><strong>Data de validade:</strong> 09/03/2027<br><strong>Categoria:</strong> ${e(doc.categoria)}</p>`,
        url,
      },
      {
        tipo: 'emailVencimento',
        titulo: 'Documento vencido',
        corpo: `<p>Olá ${e("Zé O'Neil")},</p><p>O documento <strong>${e(doc.titulo)}</strong> está vencido há <strong>12 dia(s)</strong>.</p>`,
        url,
      },
    ]);
    expect(emailVencendo(doc, 0, "Zé O'Neil", ORIGEM, ano)).toBe(hoje);
    expect(emailVencendo(doc, 5, "Zé O'Neil", ORIGEM, ano)).toBe(cinco);
    expect(emailVencido(doc, 12, "Zé O'Neil", ORIGEM, ano)).toBe(vencido);
  });
});

describe('datas como o PHP (strtotime, dias inteiros)', () => {
  it('strtotime("AAAA-MM-DD") em São Paulo, inclusive nos dias de troca do horário de verão', () => {
    // 04/11/2018 começou o horário de verão à meia-noite: a meia-noite não existe (01:00 -02:00)
    expect(strtotimeDia('2018-11-04')).toBe(Date.UTC(2018, 10, 4, 3) / 1000);
    expect(strtotimeDia('2019-01-15')).toBe(Date.UTC(2019, 0, 15, 2) / 1000);
    expect(strtotimeDia('2026-12-22')).toBe(Date.UTC(2026, 11, 22, 3) / 1000);
    expect(diasEntre('2026-12-22', '2018-11-04')).toBe(2970);
    expect(diasEntre('2026-12-22', '2019-01-15')).toBe(2898);
    expect(diasEntre('2027-01-01', '2026-12-22')).toBe(10);
  });

  it('título com o corte de XI11 só quando passa de 190', () => {
    expect(tituloVencendo(0, 'Curto')).toBe('Documento vence HOJE: Curto');
    expect(tituloVencendo(3, 'x'.repeat(163))).toBe(`Documento vence em 3 dias: ${'x'.repeat(163)}`);
    const t = tituloVencendo(3, 'x'.repeat(200));
    expect(t.length).toBe(190);
    expect(t.endsWith('…')).toBe(true);
  });
});

describe('destinatariosDoAviso — padrão a confirmar pelo dono (§5, item 1)', () => {
  const g = (id: number): Gestor => ({ id, nome: `G${id}`, email: null });
  const gestores = [g(1), g(2), g(3)];
  const setores = new Map<number, Set<number> | null>([
    [1, null],
    [2, new Set([10])],
    [3, new Set([20])],
  ]);

  it('o padrão é "todos", como o PHP (DI98): todos os gestores, de todas as unidades e setores', () => {
    expect(AVISO_A_GESTORES).toBe('todos');
    expect(destinatariosDoAviso({ setorId: 10 }, gestores)).toEqual(gestores);
    expect(destinatariosDoAviso({ setorId: null }, gestores)).toEqual(gestores);
  });

  it('a alternativa "escopo": só quem vê o setor; documento sem setor vai a todos', () => {
    expect(destinatariosDoAviso({ setorId: 10 }, gestores, 'escopo', setores).map((x) => x.id)).toEqual([
      1, 2,
    ]);
    expect(destinatariosDoAviso({ setorId: 20 }, gestores, 'escopo', setores).map((x) => x.id)).toEqual([
      1, 3,
    ]);
    expect(destinatariosDoAviso({ setorId: null }, gestores, 'escopo', setores).map((x) => x.id)).toEqual([
      1, 2, 3,
    ]);
  });
});
