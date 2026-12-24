/**
 * Diferencial da ROTINA INTEIRA da Manutenção (passos 0 a 5 e a auditoria
 * cron_run) num banco SEMEADO pelo scripts/ambiente-testes.php — etapa
 * Integrar da parte (b) (docs/porte-manutencao.md §18.16.2; MA218–MA225,
 * DM101, DM106; plano §7.1 e §8.5).
 *
 * O ambiente de testes nasce com os planos no futuro e sem calibração; por
 * cima dele, com os próprios equipamentos e contas do ambiente, o que um
 * hospital tem num dia em que a rotina tem trabalho: o plano mensal do
 * gerador vencido há 10 dias e o de filtros vencendo hoje, três planos novos
 * (semanal da bomba, quinzenal sem equipamento, semestral de título longo) e
 * um desativado; calibrações nas três faixas (vencida, urgente, a vencer),
 * uma fora da janela, duas linhas na mesma maior data e dois equipamentos de
 * nome longo iguais até o corte da U6; uma peça no mínimo e uma desativada
 * abaixo dele (além do fusível do ambiente); notificações lidas antigas do
 * módulo (e as que ficam). Dados fictícios.
 *
 * 1. Cópias do MESMO banco: o `php cron.php --module=manutencao` numa (o
 *    mail() capturado por um sendmail de teste, nunca enviado), a tarefa
 *    `manutencao-rotina` do Node noutra (e-mail desligado, como o ambiente) e
 *    numa terceira com o e-mail ligado. Por id: as mesmas tabelas mudam; as
 *    mesmas OS (o mesmo conjunto de ids, cada uma com as colunas do plano);
 *    os mesmos planos avançados, para a mesma data; as mesmas notificações
 *    apagadas; as mesmas linhas de código; a mesma auditoria. As
 *    notificações e os e-mails (corpo decodificado) são os do PHP mais os do
 *    passo 0 (DM101), e só eles.
 * 2. Executor trocado no meio do dia (§8.5): o cron do PHP roda às H; a
 *    troca; o Node às H+1 não cria OS, aviso nem e-mail (e a seguinte
 *    também não).
 * 3. O aviso de atraso que o GET de notifications.php do PHP gravou naquele
 *    dia (o cron do PHP parado, os planos vencidos) não volta em dobro para
 *    quem abriu a página: o passo 0 reconhece o aviso do GET (DM101).
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Manutencao, Nucleo } from '@unificar/shared';
import { gestoresDoAviso } from '../../src/modulos/manutencao/avisos';
import {
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import {
  diferenca,
  linhas,
  prepararCronDeTeste,
  retratar,
  type CronDeTeste,
  type EmailCapturado,
} from '../apoio/rotinaManutencao';
import { ClientePhp, RAIZ, ServidorPhp, portaPedida } from '../apoio/servidorPhp';

const SEMEADO = nomeDaCopia('msb');
const PHP_A = nomeDaCopia('msb_php');
const NODE_A = nomeDaCopia('msb_node');
const NODE_EMAIL = nomeDaCopia('msb_email');
const TROCA = nomeDaCopia('msb_troca');
const GET = nomeDaCopia('msb_get');
const BANCOS = [SEMEADO, PHP_A, NODE_A, NODE_EMAIL, TROCA, GET];
/** A senha das contas do ambiente de testes (só existe nele). */
const SENHA_AMBIENTE = 'Teste@2026';
/**
 * Sem MAN_PHP_PORTA, a primeira porta livre de FAIXA_PORTAS_PHP_TESTE (ou a
 * que o sistema der); com ela, essa porta mais o deslocamento deste arquivo.
 */
const PORTA_PHP = portaPedida('MAN_PHP_PORTA', 3);
const TX = Manutencao.TEXTOS_ROTINA_MANUTENCAO;
const ATRASO = TX.atraso.titulo;

let cron: CronDeTeste;
const abertos: Banco[] = [];
let hoje = '';
let usuarioTeste = 0;
let lidasAntigas: string[] = [];
/** Os planos ativos com next_date < hoje (passo 0) no banco de base. */
let atrasados: { id: number; titulo: string; equipamento: string | null }[] = [];

function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

const um = async (b: Banco, consulta: string) => Number((await linhas<{ n: number }>(b, consulta))[0]!.n);

/** Os planos de manutenção, as calibrações, as peças e as notificações de um dia com trabalho. */
async function enriquecer(b: Banco): Promise<void> {
  const db = b.db;
  const insert = async (q: ReturnType<typeof sql>) =>
    Number(((await db.execute(q)) as unknown as [{ insertId: number }])[0].insertId);
  const eq = async (codigo: string) =>
    um(b, `SELECT id AS n FROM man_equipment WHERE hospital_id = 1 AND code = '${codigo}'`);
  hoje = (await linhas<{ d: string }>(b, 'SELECT CURDATE() AS d'))[0]!.d;
  usuarioTeste = await um(b, "SELECT id AS n FROM users WHERE username = 'teste.manutencao'");

  await db.execute(sql`UPDATE man_maintenance_plans SET next_date = DATE_SUB(CURDATE(), INTERVAL 10 DAY)
                       WHERE title = 'Teste mensal do gerador (dia 31)'`);
  await db.execute(
    sql`UPDATE man_maintenance_plans SET next_date = CURDATE() WHERE title = 'Limpeza de filtros (fim do mês)'`,
  );
  const plano = (equip: number | null, titulo: string, freq: string, dias: number, status = 'active') =>
    insert(sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, description, frequency, next_date, status)
               VALUES (1, ${equip}, ${titulo}, 'Plano fictício', ${freq}, DATE_SUB(CURDATE(), INTERVAL ${dias} DAY), ${status})`);
  await plano(await eq('BIN-07'), 'Inspeção semanal da bomba (teste)', 'weekly', 3);
  await plano(null, 'Revisão do quadro elétrico (teste)', 'biweekly', 1);
  await plano(
    await eq('MON-12'),
    `Preventiva semestral ${'do monitor da enfermaria '.repeat(10)}`.slice(0, 200),
    'semiannual',
    40,
  );
  await plano(await eq('AC-CC1'), 'Plano desativado (teste)', 'monthly', 5, 'inactive');

  const nomeLongo = `Equipamento de nome muito comprido da sala de exames ${'número '.repeat(30)}`.slice(
    0,
    190,
  );
  const longoA = await insert(
    sql`INSERT INTO man_equipment (hospital_id, name) VALUES (1, ${`${nomeLongo}final um`})`,
  );
  const longoB = await insert(
    sql`INSERT INTO man_equipment (hospital_id, name) VALUES (1, ${`${nomeLongo}final dois`})`,
  );
  const calib = (equip: number, dias: number) =>
    db.execute(sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date)
                   VALUES (1, ${equip}, '2026-01-31', DATE_ADD(CURDATE(), INTERVAL ${dias} DAY))`);
  await calib(await eq('MON-01'), -10);
  await calib(await eq('BIN-07'), 7);
  await calib(await eq('AC-CC1'), 25);
  await calib(await eq('GER-01'), 200);
  await calib(await eq('MON-12'), 5);
  await calib(await eq('MON-12'), 5);
  await calib(longoA, -1);
  await calib(longoB, -1);

  await db.execute(sql`INSERT INTO man_parts (hospital_id, code, name, quantity, min_quantity, status) VALUES
    (1, 'LAM-02', 'Lâmpada de emergência (teste)', 2, 2, 'active'),
    (1, 'REL-01', 'Relé desativado (teste)', 0, 3, 'inactive')`);

  // Lidas antigas do módulo (o prazo padrão do ambiente é 90 dias): saem; as outras ficam.
  lidasAntigas = [];
  for (let i = 0; i < 2; i++)
    lidasAntigas.push(
      String(
        await insert(sql`INSERT INTO notifications (user_id, module, type, title, message, created_at, read_at)
          VALUES (${usuarioTeste}, 'manutencao', 'info', ${`Aviso antigo ${i} (teste)`}, 'x',
                  DATE_SUB(NOW(), INTERVAL 400 DAY), DATE_SUB(NOW(), INTERVAL 399 DAY))`),
      ),
    );
  await db.execute(sql`INSERT INTO notifications (user_id, module, type, title, message, created_at, read_at) VALUES
    (${usuarioTeste}, 'manutencao', 'info', 'Lida recente (teste)', 'x', DATE_SUB(NOW(), INTERVAL 2 DAY), NOW()),
    (${usuarioTeste}, 'manutencao', 'info', 'Não lida antiga (teste)', 'x', DATE_SUB(NOW(), INTERVAL 400 DAY), NULL),
    (${usuarioTeste}, 'documentos', 'info', 'De outro módulo (teste)', 'x', DATE_SUB(NOW(), INTERVAL 400 DAY), NOW())`);

  atrasados = (
    await linhas<{ id: number; titulo: string; equipamento: string | null }>(
      b,
      `SELECT mp.id, mp.title AS titulo, e.name AS equipamento FROM man_maintenance_plans mp
       LEFT JOIN man_equipment e ON e.id = mp.equipment_id
       WHERE mp.status = 'active' AND mp.next_date < CURDATE() ORDER BY mp.id`,
    )
  ).map((p) => ({ ...p, id: Number(p.id) }));
}

// ---------------------------------------------------------------------------
// Comparáveis: o número da OS e o id da OS trocados pelo plano (o sufixo é sorteado)
// ---------------------------------------------------------------------------

/** id e número de cada OS da rotina → o plano (a descrição termina com "#<plano>"). */
async function osPorPlano(b: Banco): Promise<{ porId: Map<number, number>; porNumero: Map<string, number> }> {
  const porId = new Map<number, number>();
  const porNumero = new Map<string, number>();
  for (const o of await linhas<{ id: number; n: string; d: string | null }>(
    b,
    'SELECT id, os_number AS n, description AS d FROM man_service_orders',
  )) {
    const m = /plano de manutenção #(\d+)$/.exec(o.d ?? '');
    if (!m) continue;
    porId.set(Number(o.id), Number(m[1]));
    porNumero.set(o.n, Number(m[1]));
  }
  return { porId, porNumero };
}

interface Aviso {
  u: number;
  ty: string;
  ti: string;
  me: string;
  li: string | null;
}

async function avisos(b: Banco, ids: string[]): Promise<Aviso[]> {
  if (ids.length === 0) return [];
  const { porId, porNumero } = await osPorPlano(b);
  return (
    await linhas<Aviso>(
      b,
      `SELECT user_id AS u, type AS ty, title AS ti, message AS me, link AS li FROM notifications WHERE id IN (${ids.join(',')})`,
    )
  )
    .map((r) => ({
      ...r,
      u: Number(r.u),
      me: r.me.replace(/OS (OS-\d{8}-[0-9A-F]+)/, (_t, n: string) => `OS <plano ${porNumero.get(n)}>`),
      li:
        r.li?.replace(
          /page=service-orders&action=edit&id=(\d+)/,
          (_t, id: string) => `page=service-orders&action=edit&plano=${porId.get(Number(id)) ?? `?${id}`}`,
        ) ?? null,
    }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

async function normalizarEmails(b: Banco, emails: EmailCapturado[]): Promise<EmailCapturado[]> {
  const { porNumero } = await osPorPlano(b);
  const troca = (t: string) => t.replace(/OS-\d{8}-[0-9A-F]+/g, (n) => `<plano ${porNumero.get(n)}>`);
  return emails
    .map((e) => ({ para: e.para, assunto: troca(e.assunto), html: troca(e.html) }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

async function filaDe(b: Banco, ids: string[]): Promise<EmailCapturado[]> {
  if (ids.length === 0) return [];
  return linhas<EmailCapturado>(
    b,
    `SELECT to_email AS para, subject AS assunto, body_html AS html FROM mail_queue WHERE id IN (${ids.join(',')})`,
  );
}

const ehDoPasso0 = (a: { ty: string; ti: string }) => a.ty === TX.atraso.tipo && a.ti === ATRASO;

beforeAll(async () => {
  cron = prepararCronDeTeste('man7b-rotina-semeado-b-');
  apagarBanco(SEMEADO);
  execFileSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/ambiente-testes.php'), SEMEADO], {
    cwd: RAIZ,
    stdio: 'ignore',
    env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
  const base = abrir(SEMEADO);
  await enriquecer(base);
  for (const c of [PHP_A, NODE_A, NODE_EMAIL, TROCA, GET]) copiarBanco(c, SEMEADO);
  for (const c of [NODE_A, NODE_EMAIL])
    await definirSettings(abrir(c).db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
  await definirSettings(abrir(NODE_EMAIL).db, { 'mail.enabled': '1' });
}, 300_000);

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  for (const b of BANCOS) apagarBanco(b);
  cron?.apagar();
});

describe('rotina inteira da Manutenção no banco do ambiente de testes: PHP × Node (parte b)', () => {
  it('as mesmas OS, planos, códigos, apagadas e auditoria por id; avisos e e-mails = os do PHP + o passo 0', async () => {
    const php = abrir(PHP_A);
    const node = abrir(NODE_A);
    const comEmail = abrir(NODE_EMAIL);
    expect(atrasados.length).toBe(4);
    const antes = [await retratar(php), await retratar(node), await retratar(comEmail)] as const;

    cron.rodar(PHP_A);
    const r = await rodarComandoDasTarefas(['manutencao-rotina'], NODE_A);
    expect(r.codigo, r.saida).toBe(0);
    const r2 = await rodarComandoDasTarefas(['manutencao-rotina'], NODE_EMAIL);
    expect(r2.codigo, r2.saida).toBe(0);
    const dPhp = diferenca(antes[0], await retratar(php));
    const dNode = diferenca(antes[1], await retratar(node));
    const dEmail = diferenca(antes[2], await retratar(comEmail));

    // As mesmas tabelas mudam dos dois lados; com o e-mail ligado, a fila também.
    const esperadas = [
      'audit_log',
      'man_equipment',
      'man_maintenance_plans',
      'man_service_orders',
      'notifications',
      'settings',
    ];
    expect(Object.keys(dPhp).sort()).toEqual(esperadas);
    expect(Object.keys(dNode).sort()).toEqual(esperadas);
    expect(Object.keys(dEmail).sort()).toEqual([...esperadas, 'mail_queue'].sort());

    // Passo 1: o mesmo conjunto de ids de OS; cada uma com as mesmas colunas, pelo plano.
    for (const d of [dNode, dEmail])
      expect(d.man_service_orders!.inseridas).toEqual(dPhp.man_service_orders!.inseridas);
    expect(dPhp.man_service_orders!.inseridas).toHaveLength(5);
    const colunasDasOs = async (b: Banco, ids: string[]) =>
      (await linhas(b, `SELECT * FROM man_service_orders WHERE id IN (${ids.join(',')})`))
        .map((o) => {
          const { id, os_number, created_at, updated_at, ...resto } = o;
          void id;
          void updated_at;
          expect(String(os_number)).toMatch(/^OS-\d{8}-[0-9A-F]{4,}$/);
          expect(String(created_at).slice(0, 10)).toBe(hoje);
          return resto;
        })
        .sort((a, b) => String(a.description).localeCompare(String(b.description)));
    const osPhp = await colunasDasOs(php, dPhp.man_service_orders!.inseridas);
    expect(await colunasDasOs(node, dNode.man_service_orders!.inseridas)).toEqual(osPhp);
    expect(await colunasDasOs(comEmail, dEmail.man_service_orders!.inseridas)).toEqual(osPhp);

    // Os mesmos planos avançados (DM102: a partir de hoje), só na próxima data e na última execução.
    const planos = async (b: Banco, ids: string[]) =>
      (
        await linhas<{ id: number; nd: string; le: string }>(
          b,
          `SELECT id, next_date AS nd, last_executed AS le FROM man_maintenance_plans WHERE id IN (${ids.join(',')}) ORDER BY id`,
        )
      ).map((p) => ({ id: Number(p.id), nd: p.nd, le: String(p.le).slice(0, 10) }));
    const avancados = Object.keys(dPhp.man_maintenance_plans!.alteradas);
    expect(Object.keys(dNode.man_maintenance_plans!.alteradas)).toEqual(avancados);
    for (const cols of Object.values(dNode.man_maintenance_plans!.alteradas))
      expect(cols.filter((c) => c !== 'updated_at')).toEqual(['last_executed', 'next_date']);
    expect(await planos(node, avancados)).toEqual(await planos(php, avancados));
    for (const p of await planos(php, avancados)) {
      expect(p.le).toBe(hoje);
      expect(p.nd > hoje).toBe(true);
    }

    // Passo 5: as mesmas linhas de equipamento, só no código.
    expect(Object.keys(dNode.man_equipment!.alteradas)).toEqual(Object.keys(dPhp.man_equipment!.alteradas));
    for (const d of [dPhp, dNode])
      for (const cols of Object.values(d.man_equipment!.alteradas))
        expect(cols.filter((c) => c !== 'updated_at')).toEqual(['asset_code']);

    // Passo 4: as mesmas notificações apagadas, por id, e só as lidas antigas do módulo.
    expect(dPhp.notifications!.apagadas).toEqual(lidasAntigas);
    expect(dNode.notifications!.apagadas).toEqual(lidasAntigas);

    // Passos 0–3: as notificações do Node são as do PHP mais as do passo 0, e só elas.
    const avPhp = await avisos(php, dPhp.notifications!.inseridas);
    const avNode = await avisos(node, dNode.notifications!.inseridas);
    expect(avPhp.filter(ehDoPasso0)).toEqual([]);
    expect(avNode.filter((a) => !ehDoPasso0(a))).toEqual(avPhp);
    expect(await avisos(comEmail, dEmail.notifications!.inseridas)).toEqual(avNode);
    const gestoresAtraso = await gestoresDoAviso(node.db, TX.atraso.permissao, { comEmail: true });
    expect(gestoresAtraso.length).toBeGreaterThan(0);
    expect(avNode.filter(ehDoPasso0)).toEqual(
      gestoresAtraso
        .flatMap((g) =>
          atrasados.map((p) => ({
            u: g.id,
            ty: TX.atraso.tipo,
            ti: ATRASO,
            me: TX.atraso.mensagem(p.titulo, p.equipamento),
            li: TX.atraso.link(p.id),
          })),
        )
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    );
    // A U6 nos dois lados: os títulos de nome longo cortados em 189 + "…"; o de calibração com o equipamento.
    const cortados = avPhp.filter((a) => a.ti.endsWith('…'));
    expect(cortados.length).toBeGreaterThan(0);
    for (const a of cortados) expect([...a.ti]).toHaveLength(Nucleo.LIMITES_NOTIFICACAO.titulo);
    expect(cortados.filter((a) => /&equipment_id=\d+$/.test(a.li ?? '')).length).toBeGreaterThan(0);

    // A auditoria cron_run: a mesma linha (só números) dos dois lados.
    const auditoria = async (b: Banco, ids: string[]) =>
      linhas<{ action: string; details: string; module: string }>(
        b,
        `SELECT action, details, module FROM audit_log WHERE id IN (${ids.join(',')})`,
      );
    const audPhp = await auditoria(php, dPhp.audit_log!.inseridas);
    expect(audPhp).toHaveLength(1);
    expect(audPhp[0]!.details).toMatch(/^os=5 calib=6 stock=2 codes=7$/);
    expect(await auditoria(node, dNode.audit_log!.inseridas)).toEqual(audPhp);
    expect(await auditoria(comEmail, dEmail.audit_log!.inseridas)).toEqual(audPhp);

    // Em settings: no Node só o registro da execução; no PHP, só as marcas do cron.php.
    expect(dNode.settings!.inseridas.concat(Object.keys(dNode.settings!.alteradas))).toEqual([
      Nucleo.chaveExecucao('manutencao-rotina'),
    ]);
    for (const k of dPhp.settings!.inseridas.concat(Object.keys(dPhp.settings!.alteradas)))
      expect(k).toMatch(/^cron\./);
    const [reg] = await linhas<{ v: string }>(
      node,
      `SELECT setting_value AS v FROM settings WHERE setting_key = '${Nucleo.chaveExecucao('manutencao-rotina')}'`,
    );
    const contagens = JSON.parse(reg!.v).contagens as Record<string, number>;
    expect(contagens.atrasos).toBe(atrasados.length);
    expect(contagens.os).toBe(5);
    expect(contagens.notificacoesApagadas).toBe(lidasAntigas.length);
    // LGPD (MA270): saída e registro só com números.
    expect(reg!.v + r.saida + r2.saida).not.toMatch(
      /Gerador|Monitor|Bomba|Fusível|Lâmpada|@|Teste Manutenção/,
    );

    // E-mail: o mail() do PHP manda com o e-mail desligado (PDM22); o Node desligado não enfileira;
    // ligado, a fila leva os mesmos e-mails do PHP (corpo decodificado) mais os do passo 0 (DM106).
    const emailsPhp = await normalizarEmails(php, cron.esvaziarCaixa());
    expect(emailsPhp.length).toBeGreaterThan(0);
    expect(dNode.mail_queue).toBeUndefined();
    const fila = await normalizarEmails(comEmail, await filaDe(comEmail, dEmail.mail_queue!.inseridas));
    const doPasso0 = (e: EmailCapturado) => e.assunto === `[Manutenção] ${ATRASO}`;
    expect(fila.filter((e) => !doPasso0(e))).toEqual(emailsPhp);
    const comEnderecoAtraso = gestoresAtraso.filter((g) => (g.email ?? '').trim() !== '').length;
    expect(fila.filter(doPasso0)).toHaveLength(comEnderecoAtraso * atrasados.length);
    // DM106: um e-mail por aviso novo por gestor com endereço (a contagem do dia, para o dono).
    const comEndereco = new Set(
      (
        await linhas<{ id: number }>(
          comEmail,
          "SELECT id FROM users WHERE active = 1 AND email IS NOT NULL AND TRIM(email) <> ''",
        )
      ).map((u) => Number(u.id)),
    );
    expect(fila).toHaveLength(avNode.filter((a) => comEndereco.has(a.u)).length);

    // Rodar de novo: nada novo (nem OS, nem aviso, nem e-mail).
    const antes2 = await retratar(comEmail);
    const r3 = await rodarComandoDasTarefas(['manutencao-rotina'], NODE_EMAIL);
    expect(r3.codigo, r3.saida).toBe(0);
    const d2 = diferenca(antes2, await retratar(comEmail));
    expect(Object.keys(d2).sort()).toEqual(['audit_log', 'settings']);
  }, 240_000);

  it('executor trocado no meio do dia: o cron do PHP às H, o Node às H+1 — nenhuma OS, aviso ou e-mail em dobro', async () => {
    const b = abrir(TROCA);
    // 1. Executor PHP (o do ambiente): a tarefa do Node não toca em nada.
    const retrato0 = await retratar(b);
    const n0 = await rodarComandoDasTarefas(['manutencao-rotina'], TROCA);
    expect(n0.saida).toContain(Nucleo.MENSAGENS_NUCLEO.executorEhPhp);
    expect(diferenca(retrato0, await retratar(b))).toEqual({});

    // 2. O cron do PHP às H: OS, avisos e os e-mails do mail().
    cron.rodar(TROCA);
    const os = await um(b, 'SELECT COUNT(*) AS n FROM man_service_orders');
    const avisosPhp = await um(b, "SELECT COUNT(*) AS n FROM notifications WHERE module = 'manutencao'");
    expect(cron.esvaziarCaixa().length).toBeGreaterThan(0);

    // 3. A troca (unificar-executor node) e o e-mail ligado; o Node às H+1: nada novo.
    await definirSettings(b.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE, 'mail.enabled': '1' });
    for (let rodada = 0; rodada < 2; rodada++) {
      const antes = await retratar(b);
      const n = await rodarComandoDasTarefas(['manutencao-rotina'], TROCA);
      expect(n.codigo, n.saida).toBe(0);
      const d = diferenca(antes, await retratar(b));
      expect(Object.keys(d).sort(), `rodada ${rodada + 1}`).toEqual(['audit_log', 'settings']);
    }
    expect(await um(b, 'SELECT COUNT(*) AS n FROM man_service_orders')).toBe(os);
    expect(await um(b, "SELECT COUNT(*) AS n FROM notifications WHERE module = 'manutencao'")).toBe(
      avisosPhp,
    );
    expect(await um(b, 'SELECT COUNT(*) AS n FROM mail_queue')).toBe(0);
  }, 240_000);

  it('o aviso de atraso que o GET do PHP gravou no dia da troca não volta em dobro (DM101)', async () => {
    const b = abrir(GET);
    const php = await ServidorPhp.iniciar(GET, {}, { porta: PORTA_PHP });
    try {
      const cliente = new ClientePhp(php.url);
      await cliente.entrar('teste.manutencao', SENHA_AMBIENTE);
      expect((await cliente.get('index.php?m=manutencao&page=notifications')).status).toBe(200);
    } finally {
      await php.parar();
    }
    const doGet = await linhas<{ me: string }>(
      b,
      `SELECT message AS me FROM notifications WHERE user_id = ${usuarioTeste} AND type = 'warning' AND title = '${ATRASO}'`,
    );
    // O GET avisa os planos atrasados da unidade (o de hoje ainda não está atrasado).
    expect(doGet.map((x) => x.me).sort()).toEqual(
      atrasados.map((p) => TX.atraso.mensagem(p.titulo, p.equipamento)).sort(),
    );

    // A troca, com o cron do PHP parado desde que os planos venceram; o Node roda.
    await definirSettings(b.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE, 'mail.enabled': '1' });
    const r = await rodarComandoDasTarefas(['manutencao-rotina'], GET);
    expect(r.codigo, r.saida).toBe(0);
    const porPessoa = await linhas<{ u: number; me: string; n: number }>(
      b,
      `SELECT user_id AS u, message AS me, COUNT(*) AS n FROM notifications
       WHERE type = 'warning' AND title = '${ATRASO}' AND DATE(created_at) = CURDATE() GROUP BY user_id, message`,
    );
    const gestores = await gestoresDoAviso(b.db, TX.atraso.permissao, { comEmail: true });
    // Um aviso por plano por pessoa no dia: quem abriu a página fica com o do GET; os outros recebem o do passo 0.
    expect(porPessoa.length).toBe(gestores.length * atrasados.length);
    for (const l of porPessoa) expect(Number(l.n), `usuário ${l.u}`).toBe(1);
    // E-mail do atraso só para quem ainda não tinha o aviso (o GET não manda e-mail).
    const emailTeste = (
      await linhas<{ e: string }>(b, `SELECT email AS e FROM users WHERE id = ${usuarioTeste}`)
    )[0]!.e;
    const atrasoNaFila = await linhas<{ para: string }>(
      b,
      `SELECT to_email AS para FROM mail_queue WHERE subject = '[Manutenção] ${ATRASO}'`,
    );
    expect(atrasoNaFila.map((e) => e.para)).not.toContain(emailTeste);
    const outros = gestores.filter((g) => g.id !== usuarioTeste && (g.email ?? '').trim() !== '');
    expect(atrasoNaFila).toHaveLength(outros.length * atrasados.length);
  }, 240_000);
});
