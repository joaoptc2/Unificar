/**
 * A rotina de vencimento num banco SEMEADO pelo scripts/ambiente-testes.php
 * (docs/porte-documentos-parte2.md §16.2, etapa Integrar; plano §5 e §8.5):
 * os documentos, setores, grupos e pessoas fictícios do ambiente dos
 * testadores (o Alvará que vence em 20 dias, o Plano vencido há 9, o POP do
 * ano que vem…) e, por cima, documentos nas bordas das janelas e avisos de
 * antes, com os ids do próprio ambiente.
 *
 * Duas cópias do mesmo banco: o `php cron.php --module=documentos` numa e o
 * comando de verdade da tarefa `documentos-vencimentos` do Node
 * (`tarefas.ts`, com cron.executor = node) na outra. Comparados:
 *  - as tabelas que mudaram (CHECKSUM TABLE de todas, antes e depois): no
 *    PHP só `notifications`; no Node `notifications`, `mail_queue` e a chave
 *    do registro da execução em `settings` — nada mais;
 *  - as notificações novas, POR ID (pessoa, módulo, tipo, título, mensagem
 *    com o marcador, link no formato antigo, lida);
 *  - os e-mails: o que o PHP entregou ao SMTP de teste (assunto e corpo
 *    decodificados) × o que o Node gravou na mail_queue (assunto e
 *    body_html), e depois a fila do núcleo entregando ao mesmo SMTP as
 *    mesmas mensagens;
 *  - o envio desligado (como o ambiente vem): o PHP não manda e não guarda;
 *    o Node também não enfileira (nada fica retido para sair velho depois);
 *  - a segunda-feira (os vencidos), com o PHP sob a libfaketime;
 *  - o executor trocado no meio, sem envio em dobro: o PHP roda e o Node,
 *    depois da troca, não repete; o Node enfileira, volta-se ao PHP (retorno
 *    R1) antes de a fila do Node sair, o PHP entrega a fila uma vez só e não
 *    avisa de novo, e a fila do Node, de novo no comando, não reenvia.
 * Tudo fictício: o banco do ambiente e um SMTP só em 127.0.0.1.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco, Db } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { gestoresDosDocumentos } from '../../src/modulos/documentos/indicadores/destinatarios';
import { executarVencimentos } from '../../src/modulos/documentos/indicadores/vencimentos';
import { configDeTeste } from '../apoio/ambiente';
import {
  APP_KEY_TESTE,
  apagarBanco,
  bancoDaCopia,
  consultarNucleoPhpAssincrono,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  normalizarMensagemSmtp,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';

/** A origem do APP_URL do comando (rodarComandoDasTarefas) = o BASE_URL do PHP. */
const ORIGEM = 'http://localhost:5173';
const SEMEADO = nomeDaCopia('vsem');
const C = {
  php: nomeDaCopia('vsem_php'),
  node: nomeDaCopia('vsem_node'),
  offPhp: nomeDaCopia('vsem_offphp'),
  offNode: nomeDaCopia('vsem_offnode'),
  segPhp: nomeDaCopia('vsem_segphp'),
  segNode: nomeDaCopia('vsem_segnode'),
  retorno: nomeDaCopia('vsem_retorno'),
};
const BANCOS = [SEMEADO, ...Object.values(C)];
const TAREFA = 'documentos-vencimentos';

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

/** `php cron.php --module=documentos`, como o cron unificado o chama (sem bloquear o SMTP de teste). */
function rodarCronPhp(banco: string, agora?: Date): Promise<{ codigo: number | null; saida: string }> {
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    UNIFICAR_CONFIG: configPhp,
    UNIFICAR_DB_NAME: banco,
  };
  if (agora) {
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

/** O banco do ambiente de testes, criado do zero pelo script dos testadores. */
function semearAmbiente(): void {
  apagarBanco(SEMEADO);
  execFileSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/ambiente-testes.php'), SEMEADO], {
    cwd: RAIZ,
    stdio: 'ignore',
    env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
}

async function um<T>(b: Db, consulta: ReturnType<typeof sql>): Promise<T> {
  const r = linhas<T>(await b.execute(consulta));
  expect(r.length).toBeGreaterThan(0);
  return r[0]!;
}

/**
 * Por cima do semeado: documentos nas bordas (hoje, 5 dias com aviso de 7,
 * 30, 31, removido, não controlado, sem setor, vencido), um gestor sem
 * e-mail e outro inativo, e avisos de antes do Alvará (dentro e fora das
 * 24 h). Os ids vêm do próprio ambiente.
 */
async function acrescentar(b: Banco): Promise<{ alvara: number; gestores: number[] }> {
  const db = b.db;
  const setor = async (nome: string) =>
    Number((await um<{ id: number }>(db, sql`SELECT id FROM doc_sectors WHERE name = ${nome}`)).id);
  const enf = await setor('Enfermagem');
  const ccih = await setor('CCIH');
  const qual = await setor('Qualidade');
  const dia = (n: number) => sql`DATE_ADD(CURDATE(), INTERVAL ${n} DAY)`;
  const documento = (
    titulo: string,
    setorId: number | null,
    validade: ReturnType<typeof sql>,
    extra: { aviso?: number; controlado?: number; removido?: boolean; categoria?: string } = {},
  ) =>
    db.execute(sql`
      INSERT INTO doc_documents (hospital_id, sector_id, title, category, is_controlled, status, expiration_date,
                                 notify_days_before, deleted_at, source, responsible)
      VALUES (1, ${setorId}, ${titulo}, ${extra.categoria ?? 'POPs'}, ${extra.controlado ?? 1}, 'approved', ${validade},
              ${extra.aviso ?? 30}, ${extra.removido ? sql`NOW()` : null}, 'upload', 'Qualidade (fictício)')`);
  await documento('POP fictício — vence hoje (exemplo)', enf, dia(0));
  await documento('Protocolo fictício <A&B> "aspas" (exemplo)', ccih, dia(5), {
    aviso: 7,
    categoria: 'Qualidade & Segurança',
  });
  await documento('Manual fictício — no limite de 30 (exemplo)', qual, dia(30));
  await documento('Manual fictício — fora da janela (exemplo)', qual, dia(31));
  await documento('Documento fictício removido (exemplo)', qual, dia(3), { removido: true });
  await documento('Comunicado fictício não controlado (exemplo)', null, dia(3), { controlado: 0 });
  await documento('Norma institucional fictícia sem setor (exemplo)', null, dia(10));
  await documento('Laudo fictício vencido há 40 dias (exemplo)', enf, dia(-40));

  // Um gestor sem e-mail (o RH de testes ganha documents.approve) e um inativo.
  const pessoa = async (login: string) =>
    Number((await um<{ id: number }>(db, sql`SELECT id FROM users WHERE username = ${login}`)).id);
  const rh = await pessoa('teste.rh');
  await db.execute(sql`UPDATE users SET email = '' WHERE id = ${rh}`);
  const enfermagem = await pessoa('teste.enfermagem');
  await db.execute(sql`UPDATE users SET active = 0 WHERE id = ${enfermagem}`);
  for (const id of [rh, enfermagem]) {
    await db.execute(sql`INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
                         VALUES ('user', ${id}, 'documentos', 'documents.approve', 1)`);
  }

  // Avisos de antes do Alvará: um gestor avisado há 2 h (pula), outro há 25 h (avisa de novo).
  const alvara = Number(
    (await um<{ id: number }>(db, sql`SELECT id FROM doc_documents WHERE document_code = 'ALV-001'`)).id,
  );
  const gestores = (await gestoresDosDocumentos(db)).map((g) => g.id);
  expect(gestores.length).toBeGreaterThanOrEqual(3);
  expect(gestores).toContain(rh);
  expect(gestores).not.toContain(enfermagem);
  for (const [pessoaId, horas] of [
    [gestores[0]!, 2],
    [gestores[1]!, 25],
  ] as const) {
    await db.execute(sql`INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
      VALUES (${pessoaId}, 'documentos', 'document_expiring', 'Documento vence em 21 dias: Alvará sanitário (exemplo fictício)',
              ${`O documento "Alvará sanitário (exemplo fictício)" (categoria: Alvarás) vence em 01/01/2030. [doc_id=${alvara}]`},
              ${`index.php?m=documentos&url=documents%2Fview&id=${alvara}`}, NOW() - INTERVAL ${horas} HOUR)`);
  }
  await db.execute(sql`DELETE FROM mail_queue`);
  return { alvara, gestores };
}

async function ligarEmail(db: Db): Promise<void> {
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
  });
}

/** CHECKSUM de todas as tabelas do banco (as que mudaram, comparando duas fotos). */
async function foto(b: Banco, banco: string): Promise<Map<string, string>> {
  const tabelas = linhas<{ t: string }>(
    await b.db.execute(sql`SELECT table_name AS t FROM information_schema.tables
                            WHERE table_schema = ${banco} AND table_type = 'BASE TABLE' ORDER BY table_name`),
  ).map((l) => l.t);
  const r = linhas<{ Table: string; Checksum: string | number | null }>(
    await b.db.execute(sql.raw(`CHECKSUM TABLE ${tabelas.map((t) => `\`${t}\``).join(', ')}`)),
  );
  return new Map(r.map((l) => [l.Table.split('.').pop()!, String(l.Checksum)]));
}

function mudadas(antes: Map<string, string>, depois: Map<string, string>): string[] {
  return [...depois.keys()].filter((t) => antes.get(t) !== depois.get(t)).sort();
}

async function settings(b: Banco): Promise<Map<string, string>> {
  return new Map(
    linhas<{ k: string; v: string | null }>(
      await b.db.execute(sql`SELECT setting_key AS k, setting_value AS v FROM settings`),
    ).map((l) => [l.k, String(l.v)]),
  );
}

function chavesMudadas(antes: Map<string, string>, depois: Map<string, string>): string[] {
  const todas = new Set([...antes.keys(), ...depois.keys()]);
  return [...todas].filter((k) => antes.get(k) !== depois.get(k)).sort();
}

interface Notificacao {
  id: number;
  user_id: number;
  module: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  lida: number;
}

async function notificacoesDepois(b: Banco, marco: number): Promise<Notificacao[]> {
  return linhas<Notificacao>(
    await b.db.execute(sql`SELECT id, user_id, module, type, title, message, link, read_at IS NOT NULL AS lida
                             FROM notifications WHERE id > ${marco} ORDER BY id`),
  ).map((n) => ({ ...n, id: Number(n.id), user_id: Number(n.user_id), lida: Number(n.lida) }));
}

async function ultimoId(b: Banco, tabela: 'notifications' | 'mail_queue'): Promise<number> {
  const [r] = linhas<{ m: number | null }>(await b.db.execute(sql.raw(`SELECT MAX(id) AS m FROM ${tabela}`)));
  return Number(r?.m ?? 0);
}

interface Email {
  para: string;
  assunto: string;
  html: string;
}

/** Assunto (=?UTF-8?B?...?= ou ASCII) e a parte HTML de uma mensagem do SMTP de teste. */
function decodificar(para: string, dados: string): Email {
  const m = normalizarMensagemSmtp(dados);
  const fim = m.indexOf('\r\n\r\n');
  const cabecalho = m.slice(0, fim).replace(/\r\n[ \t]+/g, ' ');
  const bruto = /^Subject: (.*)$/m.exec(cabecalho)?.[1] ?? '';
  const assunto = bruto.replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_, b64: string) =>
    Buffer.from(b64, 'base64').toString('utf8'),
  );
  const corpo = m.slice(fim + 4);
  const i = corpo.indexOf('Content-Type: text/html');
  expect(i, 'parte HTML').toBeGreaterThan(-1);
  const inicio = corpo.indexOf('\r\n\r\n', i) + 4;
  const final = corpo.indexOf('\r\n--=_Portal_X', inicio);
  const html = corpo.slice(inicio, final).replace(/\r\n$/, '').replace(/\r\n/g, '\n');
  return { para, assunto, html };
}

function ordenar<T extends { para: string }>(l: T[], chave: (x: T) => string): T[] {
  return [...l].sort((a, b) => (chave(a) < chave(b) ? -1 : chave(a) > chave(b) ? 1 : 0));
}

/** O que o SMTP de teste recebeu (decodificado e normalizado); esvazia a caixa. */
function caixa(): { emails: Email[]; normalizadas: string[] } {
  const emails = ordenar(
    smtp.mensagens.map((x) => decodificar(x.para, x.dados)),
    (e) => e.para + e.assunto + e.html,
  );
  const normalizadas = smtp.mensagens.map((x) => `${x.para}\n${normalizarMensagemSmtp(x.dados)}`).sort();
  smtp.limpar();
  return { emails, normalizadas };
}

async function filaDepois(b: Banco, marco: number): Promise<(Email & { status: string; ref: string })[]> {
  const r = linhas<{
    to_email: string;
    subject: string;
    body_html: string;
    status: string;
    module: string;
    ref_type: string;
    ref_id: number;
  }>(
    await b.db.execute(sql`SELECT to_email, subject, body_html, status, module, ref_type, ref_id
                             FROM mail_queue WHERE id > ${marco} ORDER BY id`),
  );
  return ordenar(
    r.map((l) => ({
      para: l.to_email,
      assunto: l.subject,
      html: l.body_html,
      status: l.status,
      ref: `${l.module}/${l.ref_type}/${l.ref_id}`,
    })),
    (e) => e.para + e.assunto + e.html,
  );
}

/** Nenhum título, nome, e-mail ou mensagem na saída (o journal) nem no registro da execução. */
function semDadoPessoal(texto: string): void {
  expect(texto).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/);
  for (const proibido of ['fictíci', 'Fictíci', 'exemplo', 'Alvará', 'Teste ', 'doc_id']) {
    expect(texto).not.toContain(proibido);
  }
}

async function registro(b: Banco): Promise<Nucleo.RegistroExecucao> {
  const [r] = linhas<{ v: string }>(
    await b.db.execute(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao(TAREFA)}`,
    ),
  );
  return Nucleo.RegistroExecucao.parse(JSON.parse(r!.v));
}

/** A próxima segunda-feira (ou hoje) ao meio-dia de São Paulo. */
function segundaFeira(): Date {
  for (let i = 0; i < 7; i++) {
    const d = new Date(Date.now() + i * 86_400_000);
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

let fixtures: { alvara: number; gestores: number[] };

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'vencimentos-semeado-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  configPhp = join(pasta, 'config.php');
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
  semearAmbiente();
  const semeado = abrir(SEMEADO);
  fixtures = await acrescentar(semeado);
  // As cópias com o envio ligado (o SMTP de teste) e a do envio desligado, como o ambiente vem.
  for (const nome of [C.offPhp, C.offNode]) copiarBanco(nome, SEMEADO);
  await ligarEmail(semeado.db);
  for (const nome of [C.php, C.node, C.segPhp, C.segNode, C.retorno]) copiarBanco(nome, SEMEADO);
}, 240_000);

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  await smtp?.parar();
  for (const b of BANCOS) apagarBanco(b);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe('vencimentos num banco do ambiente de testes: cron do PHP × comando do Node (DI96–DI104)', () => {
  it('as mesmas linhas por id, as mesmas mensagens na fila e no SMTP, e nada mais muda', async () => {
    const bPhp = abrir(C.php);
    const bNode = abrir(C.node);
    const marco = await ultimoId(bPhp, 'notifications');
    expect(await ultimoId(bNode, 'notifications')).toBe(marco);
    const marcoFila = await ultimoId(bNode, 'mail_queue');
    const [fPhp, fNode, sPhp, sNode] = [
      await foto(bPhp, C.php),
      await foto(bNode, C.node),
      await settings(bPhp),
      await settings(bNode),
    ];

    const php = await rodarCronPhp(C.php);
    expect(php.codigo, php.saida).toBe(0);
    expect(php.saida).not.toContain('ERRO');
    await new Promise((ok) => setTimeout(ok, 100));
    const doPhp = caixa();

    await definirSettings(bNode.db, { 'cron.executor': 'node' });
    const sNodeComExecutor = await settings(bNode);
    const node = await rodarComandoDasTarefas([TAREFA], C.node);
    expect(node.codigo, node.saida).toBe(0);
    semDadoPessoal(node.saida);
    expect(caixa().emails).toEqual([]); // o Node só enfileira

    // Tabelas: o PHP muda notifications e, do cron unificado (não da rotina), cron.sem_isolamento
    // (os módulos que rodaram sem subprocesso: nenhum); o Node, notifications, mail_queue e o
    // registro da execução, que é o marcador do núcleo no lugar do cron.php.
    expect(chavesMudadas(sPhp, await settings(bPhp))).toEqual(['cron.sem_isolamento']);
    expect(mudadas(fPhp, await foto(bPhp, C.php))).toEqual(['notifications', 'settings']);
    expect(mudadas(fNode, await foto(bNode, C.node))).toEqual(['mail_queue', 'notifications', 'settings']);
    expect(chavesMudadas(sNode, sNodeComExecutor)).toEqual(['cron.executor']);
    expect(chavesMudadas(sNodeComExecutor, await settings(bNode))).toEqual([Nucleo.chaveExecucao(TAREFA)]);

    // Notificações, por id.
    const nPhp = await notificacoesDepois(bPhp, marco);
    const nNode = await notificacoesDepois(bNode, marco);
    expect(nPhp.length).toBeGreaterThan(5);
    expect(nNode).toEqual(nPhp);
    const doc = (n: Notificacao) => Number(/\[doc_id=(\d+)\]$/.exec(n.message)?.[1]);
    const docs = new Set(nNode.map(doc));
    const ids = async (titulo: string) =>
      Number(
        (await um<{ id: number }>(bNode.db, sql`SELECT id FROM doc_documents WHERE title = ${titulo}`)).id,
      );
    for (const t of [
      'POP fictício — vence hoje (exemplo)',
      'Protocolo fictício <A&B> "aspas" (exemplo)',
      'Manual fictício — no limite de 30 (exemplo)',
      'Norma institucional fictícia sem setor (exemplo)',
    ]) {
      expect(docs.has(await ids(t)), t).toBe(true);
    }
    for (const t of [
      'Manual fictício — fora da janela (exemplo)',
      'Documento fictício removido (exemplo)',
      'Comunicado fictício não controlado (exemplo)',
    ]) {
      expect(docs.has(await ids(t)), t).toBe(false);
    }
    // O Alvará do ambiente (vence em 20 dias): o gestor avisado há 2 h não recebe; o de 25 h recebe.
    const doAlvara = nNode.filter((n) => doc(n) === fixtures.alvara).map((n) => n.user_id);
    expect(doAlvara).not.toContain(fixtures.gestores[0]);
    expect(doAlvara).toContain(fixtures.gestores[1]);
    for (const n of nNode) {
      expect(n.link).toBe(`index.php?m=documentos&url=documents%2Fview&id=${doc(n)}`);
      expect(n.module).toBe('documentos');
      expect(n.lida).toBe(0);
    }

    // E-mails: o que o PHP entregou ao SMTP = o que o Node pôs na fila (assunto e corpo).
    const fila = await filaDepois(bNode, marcoFila);
    expect(doPhp.emails.length).toBeGreaterThan(0);
    expect(fila.map(({ para, assunto, html }) => ({ para, assunto, html }))).toEqual(doPhp.emails);
    expect(new Set(fila.map((f) => f.status))).toEqual(new Set(['pending']));
    for (const f of fila) {
      expect(f.html).toContain(`href="${ORIGEM}/index.php?m=documentos&amp;url=documents%2Fview&amp;id=`);
      expect(f.ref).toMatch(/^documentos\/documento_vencendo\/\d+$/);
    }

    // As contagens da saída do PHP = o registro do Node.
    const reg = await registro(bNode);
    expect(reg.situacao).toBe('ok');
    expect(php.saida).toContain(`Documentos vencendo: ${reg.contagens.vencendo}`);
    expect(php.saida).toContain(`Notificações criadas: ${reg.contagens.notificacoes}`);
    expect(php.saida).toContain(`E-mails enviados: ${reg.contagens.emails}`);
    expect(reg.contagens.falhas).toBe(0);
    semDadoPessoal(JSON.stringify(reg));

    // A fila do núcleo (o comando fila-email) entrega ao mesmo SMTP as mesmas mensagens.
    const entrega = await rodarComandoDasTarefas(['fila-email'], C.node);
    expect(entrega.codigo, entrega.saida).toBe(0);
    await new Promise((ok) => setTimeout(ok, 100));
    expect(caixa().normalizadas).toEqual(doPhp.normalizadas);

    // O dia da virada nos dois sentidos: o Node no banco do PHP e o PHP no banco do Node não avisam de novo.
    const m1 = await ultimoId(bPhp, 'notifications');
    await definirSettings(bPhp.db, { 'cron.executor': 'node' });
    const deNovoNode = await rodarComandoDasTarefas([TAREFA], C.php);
    expect(deNovoNode.codigo, deNovoNode.saida).toBe(0);
    expect(deNovoNode.saida).toContain('Notificações criadas: 0');
    expect(await notificacoesDepois(bPhp, m1)).toEqual([]);
    expect(await ultimoId(bPhp, 'mail_queue')).toBe(0);
    const m2 = await ultimoId(bNode, 'notifications');
    await definirSettings(bNode.db, { 'cron.executor': 'php' });
    const deNovoPhp = await rodarCronPhp(C.node);
    expect(deNovoPhp.codigo, deNovoPhp.saida).toBe(0);
    expect(deNovoPhp.saida).toContain('Notificações criadas: 0');
    expect(await notificacoesDepois(bNode, m2)).toEqual([]);
    expect(caixa().emails).toEqual([]);
  }, 240_000);

  it('envio desligado, como o ambiente vem: as mesmas notificações; nenhum e-mail sai nem fica na fila', async () => {
    const bPhp = abrir(C.offPhp);
    const bNode = abrir(C.offNode);
    const marco = await ultimoId(bPhp, 'notifications');
    const php = await rodarCronPhp(C.offPhp);
    expect(php.codigo, php.saida).toBe(0);
    expect(php.saida).toContain('E-mails enviados: 0');
    await new Promise((ok) => setTimeout(ok, 100));
    expect(caixa().emails).toEqual([]);
    await definirSettings(bNode.db, { 'cron.executor': 'node' });
    const node = await rodarComandoDasTarefas([TAREFA], C.offNode);
    expect(node.codigo, node.saida).toBe(0);
    expect(node.saida).toContain('E-mails enfileirados: 0');
    const nPhp = await notificacoesDepois(bPhp, marco);
    expect(nPhp.length).toBeGreaterThan(5);
    expect(await notificacoesDepois(bNode, marco)).toEqual(nPhp);
    expect(await ultimoId(bNode, 'mail_queue')).toBe(0);
    expect((await registro(bNode)).contagens.emails).toBe(0);
  }, 120_000);

  it('segunda-feira: os vencidos do ambiente (o Plano de 9 dias) e o de 40 dias, com o PHP sob a libfaketime', async () => {
    const bPhp = abrir(C.segPhp);
    const bNode = abrir(C.segNode);
    const marco = await ultimoId(bPhp, 'notifications');
    const segunda = segundaFeira();
    const php = await rodarCronPhp(C.segPhp, segunda);
    expect(php.codigo, php.saida).toBe(0);
    expect(php.saida).toContain('Documentos vencidos: 2');
    await new Promise((ok) => setTimeout(ok, 100));
    const doPhp = caixa();
    const saida: string[] = [];
    const config = configDeTeste({ DB_NAME: C.segNode, APP_KEY: APP_KEY_TESTE });
    const r = await executarVencimentos(bNode, config, {
      simular: false,
      linha: (l) => saida.push(l),
      agora: segunda,
    });
    expect(r.contagens.vencidos).toBe(2);
    semDadoPessoal(saida.join('\n'));
    const nPhp = await notificacoesDepois(bPhp, marco);
    expect(await notificacoesDepois(bNode, marco)).toEqual(nPhp);
    const vencidos = nPhp.filter((n) => n.type === 'document_expired');
    expect(vencidos.length).toBeGreaterThan(0);
    expect(vencidos.some((n) => n.title.startsWith('VENCIDO: Plano de contingência'))).toBe(true);
    const fila = await filaDepois(bNode, 0);
    expect(fila.map(({ para, assunto, html }) => ({ para, assunto, html }))).toEqual(doPhp.emails);
    expect(fila.some((f) => f.ref.startsWith('documentos/documento_vencido/'))).toBe(true);
  }, 120_000);
});

describe('executor trocado no meio, sem envio em dobro (plano §8.5)', () => {
  it('o Node enfileira, volta-se ao PHP antes de a fila sair: o PHP entrega uma vez, não avisa de novo, e a fila do Node não reenvia', async () => {
    const b = abrir(C.retorno);
    const marco = await ultimoId(b, 'notifications');
    await definirSettings(b.db, { 'cron.executor': 'node' });
    const node = await rodarComandoDasTarefas([TAREFA], C.retorno);
    expect(node.codigo, node.saida).toBe(0);
    const enfileirados = await filaDepois(b, 0);
    expect(enfileirados.length).toBeGreaterThan(0);
    const avisos = (await notificacoesDepois(b, marco)).length;
    expect(caixa().emails).toEqual([]);

    // Retorno R1: o executor volta ao PHP antes de a fila do Node rodar.
    await definirSettings(b.db, { 'cron.executor': 'php' });
    const naoRoda = await rodarComandoDasTarefas([TAREFA], C.retorno);
    expect(naoRoda.codigo, naoRoda.saida).toBe(0);
    expect(naoRoda.saida).toContain('nada a fazer');
    const naoEntrega = await rodarComandoDasTarefas(['fila-email'], C.retorno);
    expect(naoEntrega.codigo, naoEntrega.saida).toBe(0);
    expect(caixa().emails).toEqual([]);

    // O cron do PHP: a fila (MailQueue::process, o bloco core do cron.php) entrega o que o Node deixou…
    const [fila] = await consultarNucleoPhpAssincrono<{ sent: number; failed: number }>(
      [{ tipo: 'processarFila', limite: 300 }],
      { banco: C.retorno, config: configPhp },
    );
    expect(fila).toMatchObject({ sent: enfileirados.length, failed: 0 });
    await new Promise((ok) => setTimeout(ok, 100));
    const entregues = caixa().emails;
    expect(entregues).toEqual(enfileirados.map(({ para, assunto, html }) => ({ para, assunto, html })));
    // …e o módulo não avisa de novo (o dedupe lê as notificações do Node).
    const php = await rodarCronPhp(C.retorno);
    expect(php.codigo, php.saida).toBe(0);
    expect(php.saida).toContain('Notificações criadas: 0');
    expect(php.saida).toContain('E-mails enviados: 0');
    expect((await notificacoesDepois(b, marco)).length).toBe(avisos);

    // De novo no Node: a fila não tem o que reenviar e a rotina não repete.
    await definirSettings(b.db, { 'cron.executor': 'node' });
    const fila2 = await rodarComandoDasTarefas(['fila-email'], C.retorno);
    expect(fila2.codigo, fila2.saida).toBe(0);
    const node2 = await rodarComandoDasTarefas([TAREFA], C.retorno);
    expect(node2.codigo, node2.saida).toBe(0);
    expect(node2.saida).toContain('Notificações criadas: 0');
    await new Promise((ok) => setTimeout(ok, 100));
    expect(caixa().emails).toEqual([]);
    expect((await notificacoesDepois(b, marco)).length).toBe(avisos);
    const status = linhas<{ s: string; n: number }>(
      await b.db.execute(sql`SELECT status AS s, COUNT(*) AS n FROM mail_queue GROUP BY status`),
    );
    expect(status.map((l) => [l.s, Number(l.n)])).toEqual([['sent', enfileirados.length]]);
  }, 180_000);
});
