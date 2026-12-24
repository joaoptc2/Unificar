/**
 * Diferencial da ROTINA INTEIRA da Manutenção, parte (b) (docs/porte-manutencao.md
 * MA218–MA225, §18.7.3; DM101, DM102, DM106, XM121): o `php cron.php
 * --module=manutencao` numa cópia do banco e a tarefa `manutencao-rotina` do
 * Node (o comando de verdade) noutra cópia do MESMO banco, com o relógio dos
 * dois no mesmo dia.
 *
 * O banco de base leva, por cima do banco de testes, casos de borda
 * fictícios: planos vencidos em várias frequências e em duas unidades, plano
 * sem equipamento, plano inativo e sem data; calibrações nas três faixas,
 * uma fora da janela e duas linhas na mesma maior data; nomes de 200
 * caracteres (plano, equipamento e peça) e dois equipamentos com o nome igual
 * até o corte da U6; peças no mínimo (ativa e inativa); notificações lidas
 * antigas do módulo (e as que ficam); gestores com e sem e-mail e um inativo.
 *
 * Comparados, PHP × Node: as OS criadas (todas as colunas menos o sufixo
 * sorteado do número e o instante), os planos (próxima data e última
 * execução), as notificações (usuário, tipo, título, mensagem, link), as
 * notificações apagadas, a auditoria cron_run e os e-mails — o mail() do PHP
 * (capturado por um sendmail de teste, nunca enviado) contra a fila do núcleo
 * no Node (destinatário, assunto e corpo). A diferença esperada é só a da
 * DM101: o passo 0 do Node avisa os planos atrasados (o texto é o do GET de
 * notifications.php, conferido no PHP de verdade numa terceira cópia).
 *
 * Também: a segunda rodada não cria nada (nem OS, nem aviso, nem e-mail);
 * com o e-mail desligado o Node grava os avisos e não enfileira (PDM22); com a
 * limpeza desligada nada é apagado; duas rodadas do Node ao mesmo tempo não
 * dobram nada (trava e reivindicação); a OS que falha deixa o plano onde
 * estava no Node (XM121) e avançado no PHP. Dados fictícios.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Manutencao, Nucleo } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { conceder, criarUsuario } from '../apoio/fixtures';
import {
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, ClientePhp, RAIZ, ServidorPhp, portaPedida } from '../apoio/servidorPhp';

const P = 'mt7rg_';
const SENHA = 'Senha@Forte1';
const BASE = nomeDaCopia('manrot_base');
const PHP_A = nomeDaCopia('manrot_php_a');
const NODE_A = nomeDaCopia('manrot_node_a');
const PHP_B = nomeDaCopia('manrot_php_b');
const NODE_B = nomeDaCopia('manrot_node_b');
const NODE_C = nomeDaCopia('manrot_node_c');
const GET_D = nomeDaCopia('manrot_get_d');
const BANCOS = [BASE, PHP_A, NODE_A, PHP_B, NODE_B, NODE_C, GET_D];
/** O título do plano cuja OS falha no par B (gatilho do banco, XM121). */
const TITULO_FALHA = `${P}plano que falha`;
/**
 * Sem MAN_PHP_PORTA, a primeira porta livre de FAIXA_PORTAS_PHP_TESTE (ou a
 * que o sistema der); com ela, essa porta mais o deslocamento deste arquivo.
 */
const PORTA_PHP = portaPedida('MAN_PHP_PORTA', 1);

let pasta = '';
let configPhp = '';
let caixa = '';
let sendmail = '';
const abertos: Banco[] = [];
const TX = Manutencao.TEXTOS_ROTINA_MANUTENCAO;

function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

type Linha = Record<string, unknown>;
async function linhas<T = Linha>(b: Banco, consulta: ReturnType<typeof sql> | string): Promise<T[]> {
  const q = typeof consulta === 'string' ? sql.raw(consulta) : consulta;
  return ((await b.db.execute(q)) as unknown as [T[]])[0];
}
const um = async (b: Banco, consulta: string) => Number((await linhas<{ n: number }>(b, consulta))[0]!.n);

// ---------------------------------------------------------------------------
// PHP: o cron de verdade, com o mail() num sendmail de teste
// ---------------------------------------------------------------------------

function cronPhp(banco: string): string {
  return execFileSync(
    process.env.PHP_BIN ?? 'php',
    ['-d', `sendmail_path=${sendmail}`, join(RAIZ, 'cron.php'), '--module=manutencao'],
    {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_CONFIG: configPhp, UNIFICAR_DB_NAME: banco },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
}

interface Email {
  para: string;
  assunto: string;
  html: string;
}

/** Lê e esvazia a caixa do sendmail de teste (destinatário, assunto e HTML decodificados). */
function esvaziarCaixa(): Email[] {
  const lidos: Email[] = [];
  for (const nome of readdirSync(caixa).sort()) {
    const bruto = readFileSync(join(caixa, nome), 'utf8');
    rmSync(join(caixa, nome));
    const fim = /\r?\n\r?\n/.exec(bruto)!;
    const cabecalho = bruto.slice(0, fim.index);
    const corpo = bruto.slice(fim.index + fim[0].length);
    const para = /^To: (.*)$/m.exec(cabecalho)![1]!.trim();
    const b64 = /^Subject: =\?UTF-8\?B\?([^?]*)\?=/m.exec(cabecalho)![1]!;
    const html =
      /Content-Type: text\/html; charset=UTF-8\r?\nContent-Transfer-Encoding: 8bit\r?\n\r?\n([\s\S]*?)\r?\n\r?\n--=_b_/.exec(
        corpo,
      )![1]!;
    lidos.push({ para, assunto: Buffer.from(b64, 'base64').toString('utf8'), html });
  }
  return lidos;
}

// ---------------------------------------------------------------------------
// Retratos comparáveis (o que é sorteado ou do instante sai; ids de OS viram o plano)
// ---------------------------------------------------------------------------

interface Os {
  id: number;
  plano: number;
  linha: Linha;
}

/** As OS da rotina (descrição com o "#<plano>"), sem id, número sorteado e instantes. */
async function osDaRotina(b: Banco, desdeId: number): Promise<Os[]> {
  const rows = await linhas(
    b,
    `SELECT * FROM man_service_orders WHERE id > ${desdeId} AND description LIKE '%Gerado automaticamente pelo plano de manutenção #%' ORDER BY id`,
  );
  return rows
    .map((r) => {
      const plano = Number(/#(\d+)$/.exec(String(r.description))![1]);
      const { id, os_number, created_at, updated_at, ...resto } = r;
      expect(String(os_number)).toMatch(/^OS-\d{8}-[0-9A-F]{4,}$/);
      expect(String(created_at).slice(0, 10)).toBe(hoje);
      void updated_at;
      return { id: Number(id), plano, linha: resto };
    })
    .sort((a, b) => a.plano - b.plano);
}

interface Aviso {
  u: number;
  ty: string;
  ti: string;
  me: string;
  li: string | null;
}

/** As notificações do módulo criadas depois de `desdeId`, com o número e o id da OS trocados pelo plano. */
async function avisosNovos(b: Banco, desdeId: number, os: Os[]): Promise<Aviso[]> {
  const numeros = new Map<string, number>();
  for (const o of await linhas<{ id: number; n: string; d: string }>(
    b,
    `SELECT id, os_number AS n, description AS d FROM man_service_orders WHERE id > 0`,
  )) {
    const m = /plano de manutenção #(\d+)$/.exec(o.d ?? '');
    if (m) numeros.set(o.n, Number(m[1]));
  }
  const porId = new Map(os.map((o) => [o.id, o.plano]));
  const rows = await linhas<Aviso>(
    b,
    `SELECT user_id AS u, type AS ty, title AS ti, message AS me, link AS li FROM notifications WHERE module = 'manutencao' AND id > ${desdeId}`,
  );
  return rows
    .map((r) => ({
      ...r,
      u: Number(r.u),
      me: r.me.replace(/OS (OS-\d{8}-[0-9A-F]+)/, (_t, n: string) => `OS <plano ${numeros.get(n)}>`),
      li:
        r.li?.replace(/page=service-orders&action=edit&id=(\d+)/, (_t, id: string) => {
          return `page=service-orders&action=edit&plano=${porId.get(Number(id)) ?? `?${id}`}`;
        }) ?? null,
    }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

const ultimoId = async (b: Banco, tabela: string) =>
  Number((await linhas<{ n: number | null }>(b, `SELECT MAX(id) AS n FROM ${tabela}`))[0]!.n ?? 0);

/** Os e-mails da fila do núcleo (Node), depois de `desdeId`. */
async function filaNova(b: Banco, desdeId: number): Promise<(Email & { ref: string; modulo: string })[]> {
  return (
    await linhas<Email & { ref: string; modulo: string }>(
      b,
      `SELECT to_email AS para, subject AS assunto, body_html AS html, ref_type AS ref, module AS modulo FROM mail_queue WHERE id > ${desdeId}`,
    )
  ).map((e) => ({ ...e }));
}

/** O corpo e o assunto com o número da OS trocado pelo plano (o sufixo é sorteado em cada lado). */
async function normalizarEmails(b: Banco, emails: Email[]): Promise<Email[]> {
  const numeros = new Map<string, number>();
  for (const o of await linhas<{ n: string; d: string }>(
    b,
    `SELECT os_number AS n, description AS d FROM man_service_orders`,
  )) {
    const m = /plano de manutenção #(\d+)$/.exec(o.d ?? '');
    if (m) numeros.set(o.n, Number(m[1]));
  }
  const troca = (t: string) => t.replace(/OS-\d{8}-[0-9A-F]+/g, (n) => `<plano ${numeros.get(n)}>`);
  return emails
    .map((e) => ({ para: e.para, assunto: troca(e.assunto), html: troca(e.html) }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

const planos = async (b: Banco) =>
  (
    await linhas<{ id: number; nd: string | null; le: string | null }>(
      b,
      `SELECT id, next_date AS nd, last_executed AS le FROM man_maintenance_plans WHERE title LIKE '${P}%' ORDER BY id`,
    )
  ).map((p) => ({ id: Number(p.id), nd: p.nd, le: p.le === null ? null : p.le.slice(0, 10) }));

// ---------------------------------------------------------------------------
// Banco de base
// ---------------------------------------------------------------------------

let hoje = '';
let usuarios: { calib: number; estoqueSemEmail: number; inativo: number; leitor: number } = {
  calib: 0,
  estoqueSemEmail: 0,
  inativo: 0,
  leitor: 0,
};
let planosVencidos: number[] = [];
let planoFalha = 0;
let planoSemEquipamento = 0;
let notifLidaAntiga = 0;
/** Os planos ativos com a próxima data até hoje (passo 1) e antes de hoje (passo 0), no banco de base. */
let aVencerNaBase: number[] = [];
let atrasadosNaBase: number[] = [];

async function semear(b: Banco): Promise<void> {
  const db = b.db;
  const ex = (q: ReturnType<typeof sql>) => db.execute(q);
  const insert = async (q: ReturnType<typeof sql>) =>
    Number(((await db.execute(q)) as unknown as [{ insertId: number }])[0].insertId);
  hoje = (await linhas<{ d: string }>(b, 'SELECT CURDATE() AS d'))[0]!.d;
  await ex(sql`INSERT IGNORE INTO man_hospitals (id, name) VALUES (2, ${`${P}unidade 2`})`);
  // Gestores: com e-mail (calibration.edit), sem e-mail (stock.edit), inativo, e quem vê o GET (DM101).
  const hash = await gerarHashSenha(SENHA);
  usuarios = {
    calib: await criarUsuario(db, { username: `${P}calib`, hash, email: `${P}calib@example.com` }),
    estoqueSemEmail: await criarUsuario(db, { username: `${P}estoque`, hash, email: '' }),
    inativo: await criarUsuario(db, {
      username: `${P}inativo`,
      hash,
      email: `${P}inativo@example.com`,
      ativo: false,
    }),
    leitor: await criarUsuario(db, {
      username: `${P}leitor`,
      hash,
      email: `${P}leitor@example.com`,
      nome: 'Pessoa Leitora',
    }),
  };
  await conceder(db, 'user', usuarios.calib, 'manutencao', ['calibration.view', 'calibration.edit']);
  await conceder(db, 'user', usuarios.estoqueSemEmail, 'manutencao', ['stock.view', 'stock.edit']);
  await conceder(db, 'user', usuarios.inativo, 'manutencao', [
    'stock.edit',
    'calibration.edit',
    'service_orders.edit',
    'maintenance.edit',
  ]);
  await conceder(db, 'user', usuarios.leitor, 'manutencao', [
    'notifications.view',
    'maintenance.view',
    'maintenance.edit',
  ]);

  const eq = async (nome: string, hid = 1) =>
    insert(sql`INSERT INTO man_equipment (hospital_id, name) VALUES (${hid}, ${nome})`);
  const eqA = await eq(`${P}Monitor A`);
  const eqU2 = await eq(`${P}Bomba da unidade 2`, 2);
  const longo1 = `${P}${'Equipamento de nome muito comprido '.repeat(6)}`.slice(0, 190) + 'final um';
  const longo2 = `${P}${'Equipamento de nome muito comprido '.repeat(6)}`.slice(0, 190) + 'final dois';
  const eqL1 = await eq(longo1.slice(0, 200));
  const eqL2 = await eq(longo2.slice(0, 200));
  const eqVencida = await eq(`${P}Desfibrilador vencido`);
  const eqUrgente = await eq(`${P}Balança urgente`);
  const eqAVencer = await eq(`${P}Termômetro a vencer`);
  const eqFora = await eq(`${P}Oxímetro fora da janela`);
  const eqDupla = await eq(`${P}Bisturi duas linhas`);

  // Planos: vencidos em várias frequências (DM102: a próxima data a partir de HOJE), em duas
  // unidades, sem equipamento, inativo, sem data, e um que vence hoje.
  const plano = async (
    titulo: string,
    freq: string,
    dias: number | null,
    extra: { eq?: number | null; hid?: number; status?: string; descricao?: string | null } = {},
  ) =>
    insert(sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, description, frequency, next_date, status)
               VALUES (${extra.hid ?? 1}, ${extra.eq === undefined ? eqA : extra.eq}, ${titulo}, ${extra.descricao === undefined ? 'Plano fictício' : extra.descricao},
                       ${freq}, ${dias === null ? null : sql`DATE_SUB(CURDATE(), INTERVAL ${dias} DAY)`}, ${extra.status ?? 'active'})`);
  planosVencidos = [
    await plano(`${P}mensal vencido`, 'monthly', 40),
    await plano(`${P}semanal vencido`, 'weekly', 3),
    await plano(`${P}diário de hoje`, 'daily', 0),
    await plano(`${P}trimestral vencido`, 'quarterly', 1),
    await plano(`${P}semestral vencido`, 'semiannual', 10),
    await plano(`${P}anual vencido`, 'annual', 2),
    await plano(`${P}quinzenal vencido`, 'biweekly', 5),
    await plano(`${P}da unidade 2`, 'monthly', 7, { eq: eqU2, hid: 2 }),
    await plano(`${P}${'Plano de título longo '.repeat(10)}`.slice(0, 200), 'monthly', 4, {
      descricao: null,
    }),
  ];
  planoSemEquipamento = await plano(`${P}sem equipamento`, 'monthly', 6, { eq: null });
  planosVencidos.push(planoSemEquipamento);
  await plano(`${P}inativo vencido`, 'monthly', 9, { status: 'inactive' });
  await plano(`${P}sem data`, 'monthly', null);
  await plano(`${P}no futuro`, 'monthly', -20);

  // Calibrações: vencida, urgente (≤ 15), a vencer (≤ 30), fora da janela, duas na mesma maior data,
  // e dois nomes de 200 caracteres iguais até o corte (U6: o link leva o equipamento).
  const calib = async (equip: number, dias: number, hid = 1) =>
    ex(sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date)
           VALUES (${hid}, ${equip}, '2025-01-01', DATE_ADD(CURDATE(), INTERVAL ${dias} DAY))`);
  await calib(eqVencida, -400);
  await calib(eqVencida, -12);
  await calib(eqUrgente, 10);
  await calib(eqAVencer, 22);
  await calib(eqFora, 45);
  await calib(eqDupla, -3);
  await calib(eqDupla, -3);
  await calib(eqL1, -1);
  await calib(eqL2, -1);
  await calib(eqU2, 5, 2);

  // Peças: no mínimo (ativa), abaixo (inativa: fica de fora) e uma de nome longo.
  await ex(sql`INSERT INTO man_parts (hospital_id, name, quantity, min_quantity, status) VALUES
    (1, ${`${P}Fusível 20A`}, 2, 2, 'active'),
    (1, ${`${P}Fusível inativo`}, 0, 3, 'inactive'),
    (2, ${`${P}${'Peça de nome comprido '.repeat(10)}`.slice(0, 200)}, 0, 1, 'active')`);

  // Notificações do módulo: lida antiga (sai), lida recente e não lida antiga (ficam), de outro módulo (fica).
  notifLidaAntiga =
    await insert(sql`INSERT INTO notifications (user_id, module, type, title, message, created_at, read_at)
    VALUES (${usuarios.leitor}, 'manutencao', 'info', ${`${P}lida antiga`}, 'x', DATE_SUB(NOW(), INTERVAL 100 DAY), NOW())`);
  await ex(sql`INSERT INTO notifications (user_id, module, type, title, message, created_at, read_at) VALUES
    (${usuarios.leitor}, 'manutencao', 'info', ${`${P}lida recente`}, 'x', DATE_SUB(NOW(), INTERVAL 2 DAY), NOW()),
    (${usuarios.leitor}, 'manutencao', 'info', ${`${P}não lida antiga`}, 'x', DATE_SUB(NOW(), INTERVAL 100 DAY), NULL),
    (${usuarios.leitor}, 'documentos', 'info', ${`${P}de outro módulo`}, 'x', DATE_SUB(NOW(), INTERVAL 100 DAY), NOW())`);
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'man7b-rotina-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  caixa = join(pasta, 'caixa');
  mkdirSync(caixa);
  configPhp = join(pasta, 'config.php');
  writeFileSync(
    configPhp,
    `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};\n$c['backup']['path'] = ${JSON.stringify(join(pasta, 'backups'))};\nreturn $c;\n`,
  );
  sendmail = join(pasta, 'sendmail.sh');
  writeFileSync(sendmail, `#!/bin/sh\nf=$(mktemp "${caixa}/msg.XXXXXX") && cat > "$f"\n`);
  chmodSync(sendmail, 0o755);

  copiarBanco(BASE);
  const base = abrir(BASE);
  await semear(base);
  // A OS do plano TITULO_FALHA não entra (o gatilho só existe nas cópias do par B).
  const [r] = (await base.db.execute(
    sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date, status)
        VALUES (1, NULL, ${TITULO_FALHA}, 'monthly', DATE_SUB(CURDATE(), INTERVAL 1 DAY), 'active')`,
  )) as unknown as [{ insertId: number }];
  planoFalha = r.insertId;
  await definirSettings(base.db, {
    'cleanup.enabled': '1',
    'cleanup.notifications_days': '30',
    'mail.enabled': '1',
  });
  const ids = async (onde: string) =>
    (
      await linhas<{ id: number }>(
        base,
        `SELECT id FROM man_maintenance_plans WHERE status = 'active' AND ${onde} ORDER BY id`,
      )
    ).map((p) => Number(p.id));
  aVencerNaBase = await ids('next_date <= CURDATE()');
  atrasadosNaBase = await ids('next_date < CURDATE()');
  for (const c of [PHP_A, NODE_A, PHP_B, NODE_B, NODE_C, GET_D]) copiarBanco(c, BASE);
  for (const c of [NODE_A, NODE_B, NODE_C])
    await definirSettings(abrir(c).db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
  // Par B: e-mail e limpeza desligados, e a OS do plano TITULO_FALHA falha (gatilho do banco).
  for (const c of [PHP_B, NODE_B]) {
    const b = abrir(c);
    await definirSettings(b.db, { 'cleanup.enabled': '0', 'mail.enabled': '0' });
    await b.db.execute(
      sql.raw(`CREATE TRIGGER man7b_falha BEFORE INSERT ON man_service_orders FOR EACH ROW
               BEGIN IF NEW.title = '[Preventiva] ${TITULO_FALHA}' THEN
                 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falha de teste'; END IF; END`),
    );
  }
}, 300_000);

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  for (const b of BANCOS) apagarBanco(b);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe('rotina inteira da Manutenção (passos 0 a 5): PHP × Node no mesmo banco', () => {
  it('as mesmas OS, planos, avisos, apagadas, auditoria e e-mails; o Node a mais só o passo 0 (DM101)', async () => {
    const php = abrir(PHP_A);
    const node = abrir(NODE_A);
    const [osP0, osN0] = [
      await ultimoId(php, 'man_service_orders'),
      await ultimoId(node, 'man_service_orders'),
    ];
    const [ntP0, ntN0] = [await ultimoId(php, 'notifications'), await ultimoId(node, 'notifications')];
    const filaN0 = await ultimoId(node, 'mail_queue');
    const audP0 = await ultimoId(php, 'audit_log');
    const audN0 = await ultimoId(node, 'audit_log');
    esvaziarCaixa();

    const saidaPhp = cronPhp(PHP_A);
    const r = await rodarComandoDasTarefas(['manutencao-rotina'], NODE_A);
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).not.toMatch(/ERRO/);
    expect(saidaPhp).not.toMatch(/ERRO/);

    // OS: as mesmas, plano a plano (todas as colunas menos id, número e instantes).
    const osPhp = await osDaRotina(php, osP0);
    const osNode = await osDaRotina(node, osN0);
    expect(osNode.map((o) => o.plano)).toEqual(osPhp.map((o) => o.plano));
    expect(osNode.map((o) => o.linha)).toEqual(osPhp.map((o) => o.linha));
    // Os planos vencidos e ativos das duas unidades (com o da falha, que no par A passa), e só eles.
    expect(osPhp.map((o) => o.plano).sort((a, b) => a - b)).toEqual(aVencerNaBase);
    expect(aVencerNaBase).toEqual(expect.arrayContaining([...planosVencidos, planoFalha]));
    const semEquip = osNode.find((o) => o.plano === planoSemEquipamento)!;
    expect(semEquip.linha.equipment_id).toBeNull();

    // Planos: a próxima data a partir de HOJE (DM102, M/cron/run.php:153) e a última execução hoje.
    expect(await planos(node)).toEqual(await planos(php));
    for (const p of await planos(node)) {
      if (planosVencidos.includes(p.id)) expect(p.le).toBe(hoje);
    }

    // Avisos: os do PHP são exatamente os do Node menos o passo 0 (DM101).
    const avPhp = await avisosNovos(php, ntP0, osPhp);
    const avNode = await avisosNovos(node, ntN0, osNode);
    const passo0 = avNode.filter((a) => a.ty === TX.atraso.tipo && a.ti === TX.atraso.titulo);
    expect(avNode.filter((a) => !passo0.includes(a))).toEqual(avPhp);
    expect(avPhp.length).toBeGreaterThan(0);
    // Os títulos longos chegam cortados como no PHP (U6: 189 + "…") e nenhum passa de 190.
    for (const a of avNode) expect([...a.ti].length).toBeLessThanOrEqual(190);
    expect(avNode.some((a) => a.ti.endsWith('…'))).toBe(true);
    // Os dois equipamentos de nome igual até o corte: mesmo título, links com o equipamento (U6).
    const cortados = avNode.filter((a) => a.ty === 'calibration_overdue' && a.ti.endsWith('…'));
    expect(new Set(cortados.map((a) => a.li)).size).toBe(2);
    for (const a of cortados) expect(a.li).toMatch(/&equipment_id=\d+$/);
    // O gestor inativo não recebe nada; o sem e-mail recebe a notificação.
    expect(avNode.some((a) => a.u === usuarios.inativo)).toBe(false);
    expect(avNode.some((a) => a.u === usuarios.estoqueSemEmail && a.ty === 'stock_low')).toBe(true);
    // Passo 0: um aviso por plano ativo com next_date < hoje (o de hoje não), para maintenance.edit.
    const atrasadosAntes = atrasadosNaBase;
    expect(atrasadosAntes).not.toContain(planosVencidos[2]);
    const doLeitor = passo0.filter((a) => a.u === usuarios.leitor);
    expect(doLeitor.map((a) => a.li).sort()).toEqual(atrasadosAntes.map((id) => TX.atraso.link(id)).sort());

    // Notificações lidas antigas do módulo: as mesmas apagadas (só a lida antiga do módulo).
    for (const b of [php, node]) {
      expect(await um(b, `SELECT COUNT(*) AS n FROM notifications WHERE id = ${notifLidaAntiga}`)).toBe(0);
      expect(await um(b, `SELECT COUNT(*) AS n FROM notifications WHERE title LIKE '${P}%'`)).toBe(3);
    }

    // Auditoria cron_run: a mesma linha (só números).
    const aud = async (b: Banco, desde: number) =>
      linhas<{
        action: string;
        entity: string;
        details: string;
        user_id: number | null;
        entity_id: string | null;
      }>(
        b,
        `SELECT action, entity, details, user_id, entity_id FROM audit_log WHERE id > ${desde} AND module = 'manutencao'`,
      );
    const audPhp = await aud(php, audP0);
    expect(await aud(node, audN0)).toEqual(audPhp);
    expect(audPhp).toHaveLength(1);
    expect(audPhp[0]!.details).toMatch(/^os=\d+ calib=\d+ stock=\d+ codes=\d+$/);
    expect(audPhp[0]!.details.startsWith(`os=${osPhp.length} `)).toBe(true);

    // E-mails: os do mail() do PHP = a fila do núcleo no Node, menos os do passo 0 (DM101/DM106).
    const emailsPhp = await normalizarEmails(php, esvaziarCaixa());
    const fila = await filaNova(node, filaN0);
    for (const e of fila) expect(e.modulo).toBe('manutencao');
    const doPasso0 = fila.filter((e) => e.ref === TX.atraso.tipo);
    const filaSemPasso0 = await normalizarEmails(
      node,
      fila.filter((e) => e.ref !== TX.atraso.tipo),
    );
    expect(filaSemPasso0).toEqual(emailsPhp);
    expect(emailsPhp.length).toBeGreaterThan(0);
    // Um e-mail por notificação nova de quem tem e-mail (DM106): o sem e-mail fica sem.
    expect(fila.some((e) => e.para === '')).toBe(false);
    const comEmail = new Set(
      (
        await linhas<{ id: number }>(
          node,
          `SELECT id FROM users WHERE email IS NOT NULL AND TRIM(email) <> ''`,
        )
      ).map((x) => Number(x.id)),
    );
    expect(doPasso0.length).toBe(passo0.filter((a) => comEmail.has(a.u)).length);
    expect(fila.length).toBe(avNode.filter((a) => comEmail.has(a.u)).length);
    for (const e of emailsPhp) expect(e.assunto.startsWith('[Manutenção] ')).toBe(true);

    // O registro e a saída do Node: só contagens, nenhum nome.
    const [reg] = await linhas<{ v: string }>(
      node,
      `SELECT setting_value AS v FROM settings WHERE setting_key = '${Nucleo.chaveExecucao('manutencao-rotina')}'`,
    );
    const contagens = JSON.parse(reg!.v).contagens as Record<string, number>;
    expect(Manutencao.ContagensRotinaManutencao.safeParse(contagens).success).toBe(true);
    expect(contagens.os).toBe(osNode.length);
    expect(contagens.notificacoesApagadas).toBe(1);
    expect(contagens.atrasos).toBe(atrasadosAntes.length);
    expect(reg!.v + r.saida).not.toMatch(/mt7rg_|Monitor|Fusível|@example\.com|Pessoa/);

    // Segunda rodada nos dois lados: nada novo (nem OS, nem aviso, nem e-mail).
    const osP1 = await ultimoId(php, 'man_service_orders');
    const osN1 = await ultimoId(node, 'man_service_orders');
    const ntP1 = await ultimoId(php, 'notifications');
    const ntN1 = await ultimoId(node, 'notifications');
    const filaN1 = await ultimoId(node, 'mail_queue');
    const audP1 = await ultimoId(php, 'audit_log');
    const audN1 = await ultimoId(node, 'audit_log');
    cronPhp(PHP_A);
    const r2 = await rodarComandoDasTarefas(['manutencao-rotina'], NODE_A);
    expect(r2.codigo, r2.saida).toBe(0);
    expect(await ultimoId(php, 'man_service_orders')).toBe(osP1);
    expect(await ultimoId(node, 'man_service_orders')).toBe(osN1);
    expect(await ultimoId(php, 'notifications')).toBe(ntP1);
    expect(await ultimoId(node, 'notifications')).toBe(ntN1);
    expect(await ultimoId(node, 'mail_queue')).toBe(filaN1);
    expect(esvaziarCaixa()).toEqual([]);
    expect((await aud(node, audN1)).map((a) => a.details)).toEqual(
      (await aud(php, audP1)).map((a) => a.details),
    );
    expect((await aud(node, audN1))[0]!.details).toMatch(/^os=0 calib=0 stock=0 codes=\d+$/);
  }, 240_000);

  it('e-mail e limpeza desligados, OS que falha: avisos sem fila (PDM22), nada apagado, plano parado no Node (XM121)', async () => {
    const php = abrir(PHP_B);
    const node = abrir(NODE_B);
    const osP0 = await ultimoId(php, 'man_service_orders');
    const osN0 = await ultimoId(node, 'man_service_orders');
    const ntP0 = await ultimoId(php, 'notifications');
    const ntN0 = await ultimoId(node, 'notifications');
    const filaN0 = await ultimoId(node, 'mail_queue');
    esvaziarCaixa();
    const saidaPhp = cronPhp(PHP_B);
    const r = await rodarComandoDasTarefas(['manutencao-rotina'], NODE_B);
    // carga2-04 (XM128): o passo com erro sai no registro e no código de saída (o PHP sai com 0).
    expect(r.codigo, r.saida).toBe(1);
    expect(r.saida).toMatch(/situacao=falha .*motivo=erro comErro=preventivas/);
    // O PHP pega o erro no laço todo e o resto do passo 1 para (PDM124); o Node isola o plano
    // (seg2-01, XM127): só a linha com o id, e os planos seguintes seguem. Como o plano que
    // falha é o último pela chave, as OS dos dois lados continuam as mesmas.
    expect(saidaPhp).toContain('ERRO em preventivas');
    expect(r.saida).toContain(`manutencao-rotina: ERRO no plano #${planoFalha} (passo preventivas).`);
    expect(r.saida).not.toContain('ERRO no passo preventivas.');
    expect(r.saida).not.toContain('falha de teste');
    const osPhp = await osDaRotina(php, osP0);
    const osNode = await osDaRotina(node, osN0);
    expect(osNode.map((o) => o.linha)).toEqual(osPhp.map((o) => o.linha));
    expect(osPhp.some((o) => o.plano === planoFalha)).toBe(false);
    // XM121: no PHP o plano da falha já andou (reivindicado antes da OS); no Node voltou.
    const nd = async (b: Banco) =>
      (
        await linhas<{ nd: string }>(
          b,
          `SELECT next_date AS nd FROM man_maintenance_plans WHERE id = ${planoFalha}`,
        )
      )[0]!.nd;
    expect(await nd(php)).not.toBe(await nd(node));
    expect((await nd(node)) < hoje).toBe(true);
    // Os outros planos ficaram iguais nos dois lados.
    const outros = async (b: Banco) => (await planos(b)).filter((p) => p.id !== planoFalha);
    expect(await outros(node)).toEqual(await outros(php));
    // Avisos: os mesmos (menos o passo 0); o PHP manda e-mail mesmo desligado (PDM22), o Node não enfileira.
    const avPhp = await avisosNovos(php, ntP0, osPhp);
    const avNode = (await avisosNovos(node, ntN0, osNode)).filter((a) => a.ty !== TX.atraso.tipo);
    expect(avNode).toEqual(avPhp);
    expect(esvaziarCaixa().length).toBeGreaterThan(0);
    expect(await ultimoId(node, 'mail_queue')).toBe(filaN0);
    // Limpeza desligada: nada apagado em nenhum dos lados.
    for (const b of [php, node])
      expect(await um(b, `SELECT COUNT(*) AS n FROM notifications WHERE id = ${notifLidaAntiga}`)).toBe(1);
    expect(r.saida).toContain('Notificações antigas: limpeza desligada na Administração, nada removido.');
    expect(saidaPhp).toContain('Notificações antigas: limpeza desligada na Administração, nada removido.');
    // A auditoria leva a contagem parcial nos dois lados (o $osCreated do PHP antes do erro).
    const det = async (b: Banco) =>
      (
        await linhas<{ d: string }>(
          b,
          `SELECT details AS d FROM audit_log WHERE action = 'cron_run' AND module = 'manutencao' ORDER BY id DESC LIMIT 1`,
        )
      )[0]!.d;
    expect(await det(node)).toBe(await det(php));
  }, 240_000);

  it('duas rodadas do Node ao mesmo tempo: nenhuma OS nem aviso em dobro (trava e reivindicação)', async () => {
    const b = abrir(NODE_C);
    const os0 = await ultimoId(b, 'man_service_orders');
    const nt0 = await ultimoId(b, 'notifications');
    const [r1, r2] = await Promise.all([
      rodarComandoDasTarefas(['manutencao-rotina'], NODE_C),
      rodarComandoDasTarefas(['manutencao-rotina'], NODE_C),
    ]);
    const saidas = [r1.saida, r2.saida];
    expect(saidas.join('\n')).not.toMatch(/ERRO/);
    const os = await osDaRotina(b, os0);
    expect(os.map((o) => o.plano).sort((x, y) => x - y)).toEqual(aVencerNaBase);
    // Nenhuma notificação repetida (usuário × tipo × título × link no dia).
    const av = await linhas<{ k: string; n: number }>(
      b,
      `SELECT CONCAT(user_id, '|', type, '|', title, '|', IFNULL(link, '')) AS k, COUNT(*) AS n FROM notifications WHERE module = 'manutencao' AND id > ${nt0} GROUP BY k HAVING n > 1`,
    );
    expect(av).toEqual([]);
  }, 240_000);

  it('passo 0 (DM101): o mesmo título e a mesma mensagem que o GET de notifications.php gravava', async () => {
    const b = abrir(GET_D);
    const php = await ServidorPhp.iniciar(GET_D, {}, { porta: PORTA_PHP });
    try {
      const cliente = new ClientePhp(php.url);
      await cliente.entrar(`${P}leitor`, SENHA);
      const nt0 = await ultimoId(b, 'notifications');
      const pagina = await cliente.get('index.php?m=manutencao&page=notifications');
      expect(pagina.status).toBe(200);
      const doGet = await linhas<{ ti: string; me: string; li: string }>(
        b,
        `SELECT title AS ti, message AS me, link AS li FROM notifications WHERE id > ${nt0} AND user_id = ${usuarios.leitor} AND type = 'warning' AND title = 'Manutenção Atrasada'`,
      );
      expect(doGet.length).toBeGreaterThan(0);
      // O GET avisa só a unidade da sessão (1); o passo 0 avisa as duas, com o id do plano no link.
      await definirSettings(b.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
      await b.db.execute(sql`DELETE FROM notifications WHERE id > ${nt0}`);
      const r = await rodarComandoDasTarefas(['manutencao-rotina'], GET_D);
      expect(r.codigo, r.saida).toBe(0);
      const doPasso0 = await linhas<{ ti: string; me: string; li: string }>(
        b,
        `SELECT title AS ti, message AS me, link AS li FROM notifications WHERE id > ${nt0} AND user_id = ${usuarios.leitor} AND type = 'warning'`,
      );
      const daUnidade1 = (
        await linhas<{ id: number }>(
          b,
          `SELECT id FROM man_maintenance_plans WHERE hospital_id = 1 AND id IN (${planosVencidos.concat(planoFalha).join(',')}) AND id <> ${planosVencidos[2]}`,
        )
      ).map((p) => TX.atraso.link(Number(p.id)));
      const textos = (l: { ti: string; me: string }[]) => l.map((x) => `${x.ti}|${x.me}`).sort();
      expect(textos(doPasso0.filter((x) => daUnidade1.includes(x.li)))).toEqual(textos(doGet));
      // O link do GET era a URL absoluta das Preventivas; o do passo 0 leva o plano (ambos traduzidos para /manutencao/preventivas).
      for (const x of doGet) expect(x.li).toMatch(/index\.php\?m=manutencao&page=maintenance$/);
    } finally {
      await php.parar();
    }
  }, 240_000);
});
