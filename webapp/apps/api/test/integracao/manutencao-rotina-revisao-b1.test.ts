/**
 * Revisão 1 da parte (b), a rotina `manutencao-rotina` (docs/porte-manutencao.md
 * §18.17), numa cópia própria do banco de testes (apagada no fim):
 *
 *  - seg1-03: os passos 0 a 3 leem em páginas pela chave e sem a descrição
 *    do plano; com 600 planos vencidos de 60 000 caracteres de descrição, a
 *    maior resposta do banco numa consulta fica abaixo de 1 MB (antes, uma
 *    consulta trazia os 600 com a descrição inteira, 36 MB) e nenhuma passa
 *    de LOTE_DA_ROTINA linhas — e as 600 OS saem, com a descrição inteira;
 *  - carga1-03: depois do SIGTERM, o passo 5 (códigos) não começa, o passo em
 *    andamento para entre um item e o seguinte e a rodada sai com o motivo
 *    "interrompida" (em processo, pelo sinal de parada, e com o SIGTERM de
 *    verdade no comando de tarefas);
 *  - carga1-04: o passo 4 apaga até o teto da rodada e diz quantas restam;
 *  - carga1-02: a conferência "já tem o mesmo aviso hoje?" lê só as linhas de
 *    hoje pelo índice (user_id, module, type, created_at) da etapa 11.
 *
 * Com MEDIR_MANUTENCAO=1, também a medida do heap: o comando com o heap de
 * 256 MB da unit e 4 200 planos vencidos com 64 KB de descrição.
 */
import type { ChildProcess } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco, Db } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../src/config';
import {
  consultaDoAvisoDeHoje,
  executarPassos,
  LOTE_DA_ROTINA,
  TETO_LIMPEZA_NOTIFICACOES,
} from '../../src/modulos/manutencao/rotina';
import { tarefaManutencaoRotina } from '../../src/modulos/manutencao/tarefas';
import { configDeTeste } from '../apoio/ambiente';
import {
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';

const MEDIR = process.env.MEDIR_MANUTENCAO === '1';
const COPIA = nomeDaCopia('man7b_r1');
const COPIA_HEAP = nomeDaCopia('man7b_r1h');
const PRE = 'r1b ';
const PLANOS = 600;
const DESCRICAO = 60_000;
const ITENS = 520;

let b: Banco;
let config: Config;
let hid = 0;
let uid = 0;

const numero = async (consulta: ReturnType<typeof sql>, db: Db = b.db) =>
  Number(((await db.execute(consulta)) as unknown as [{ n: number | string }[]])[0][0]?.n ?? 0);

/** Um Db que anota a maior resposta (em bytes do JSON e em linhas) de cada consulta, dentro e fora das transações. */
interface Medida {
  bytes: number;
  linhas: number;
}
function medido(db: Db, m: Medida): Db {
  const anotar = (r: unknown) => {
    const rows = Array.isArray(r) ? (r as unknown[])[0] : undefined;
    if (Array.isArray(rows)) {
      m.linhas = Math.max(m.linhas, rows.length);
      m.bytes = Math.max(m.bytes, Buffer.byteLength(JSON.stringify(rows)));
    }
    return r;
  };
  return new Proxy(db, {
    get(alvo, prop) {
      if (prop === 'execute') {
        return (q: Parameters<Db['execute']>[0]) => alvo.execute(q).then(anotar);
      }
      if (prop === 'transaction') {
        return (f: (tx: Db) => Promise<unknown>, ...resto: unknown[]) =>
          (alvo.transaction as unknown as (...a: unknown[]) => Promise<unknown>)(
            (tx: Db) => f(medido(tx, m)),
            ...resto,
          );
      }
      const v = Reflect.get(alvo, prop, alvo) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(alvo) : v;
    },
  });
}

const parado = () => new AbortController().signal;

/** Os planos da cópia de novo vencidos ontem (as OS da rodada anterior ficam). */
async function vencerDeNovo(): Promise<void> {
  await b.db.execute(
    sql`UPDATE man_maintenance_plans SET next_date = CURDATE() - INTERVAL 1 DAY WHERE title LIKE ${`${PRE}%`}`,
  );
}

const osDaCopia = () =>
  numero(sql`SELECT COUNT(*) AS n FROM man_service_orders WHERE title LIKE ${`[Preventiva] ${PRE}%`}`);
const semCodigo = () =>
  numero(sql`SELECT COUNT(*) AS n FROM man_equipment WHERE asset_code IS NULL OR asset_code = ''`);
const rodadasAuditadas = () =>
  numero(sql`SELECT COUNT(*) AS n FROM audit_log WHERE module = 'manutencao' AND action = 'cron_run'`);

beforeAll(async () => {
  copiarBanco(COPIA);
  b = bancoDaCopia(COPIA);
  config = configDeTeste({ DB_NAME: COPIA });
  hid = await numero(sql`SELECT MIN(id) AS n FROM man_hospitals`);
  uid = await numero(sql`SELECT MIN(id) AS n FROM users`);
  // Um plano vencido que outro teste (ou o e2e) deixou no banco de testes não
  // entra na conta desta cópia: só os planos com o prefixo ficam ativos.
  await b.db.execute(sql`UPDATE man_maintenance_plans SET status = 'inactive' WHERE status = 'active'`);
  // Só fictícios, todos com o prefixo; nada disso existe no banco de testes de verdade.
  await b.db.execute(
    sql.raw(`INSERT INTO man_maintenance_plans (hospital_id, title, description, frequency, next_date, status)
             SELECT ${hid}, CONCAT('${PRE}plano ', seq), REPEAT('x', ${DESCRICAO}), 'monthly',
                    CURDATE() - INTERVAL 1 DAY, 'active' FROM seq_1_to_${PLANOS}`),
  );
  await b.db.execute(
    sql.raw(
      `INSERT INTO man_equipment (hospital_id, name) SELECT ${hid}, CONCAT('${PRE}eq ', seq) FROM seq_1_to_${ITENS}`,
    ),
  );
  await b.db.execute(
    sql.raw(`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result)
             SELECT ${hid}, id, CURDATE(), CURDATE() + INTERVAL 10 DAY, 'conforme' FROM man_equipment
             WHERE name LIKE '${PRE}eq %'`),
  );
  await b.db.execute(
    sql.raw(`INSERT INTO man_parts (hospital_id, name, quantity, min_quantity, status)
             SELECT ${hid}, CONCAT('${PRE}peca ', seq), 0, 1, 'active' FROM seq_1_to_${ITENS}`),
  );
  await definirSettings(b.db, {
    [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE,
    'mail.enabled': '0',
    'cleanup.enabled': '1',
    'cleanup.notifications_days': '90',
  });
}, 180_000);

afterAll(async () => {
  await b?.encerrar();
  apagarBanco(COPIA);
  apagarBanco(COPIA_HEAP);
});

describe('revisão 1 (parte b): a rotina em páginas, o SIGTERM e os tetos', () => {
  it('seg1-03: 600 planos de 60 000 caracteres — nenhuma consulta traz mais que uma página nem 1 MB, e as 600 OS saem inteiras', async () => {
    const os0 = await osDaCopia();
    const m: Medida = { bytes: 0, linhas: 0 };
    const linhas: string[] = [];
    const c = await executarPassos(medido(b.db, m), config, (t) => linhas.push(t), parado());
    expect(c.os).toBe(PLANOS);
    expect(await osDaCopia()).toBe(os0 + PLANOS);
    // A descrição chega inteira à OS (lida dentro da transação de cada plano).
    expect(
      await numero(
        sql`SELECT MIN(CHAR_LENGTH(description)) AS n FROM man_service_orders WHERE title LIKE ${`[Preventiva] ${PRE}%`}`,
      ),
    ).toBeGreaterThanOrEqual(DESCRICAO);
    // Os passos 0 a 3 passaram de uma página (600 planos, 520 calibrações e 520 peças).
    expect(m.linhas).toBeLessThanOrEqual(LOTE_DA_ROTINA);
    // Uma descrição por vez (60 KB), nunca as 600 juntas (36 MB numa resposta, antes).
    expect(m.bytes).toBeLessThan(1024 * 1024);
    expect(linhas.join('\n')).toContain(`Preventivas: ${PLANOS} OS criadas.`);
  }, 300_000);

  it('carga1-03: com a parada pedida no meio, os passos seguintes e o passo 5 não começam e a rodada sai "interrompida"', async () => {
    await vencerDeNovo();
    await b.db.execute(
      sql`INSERT INTO man_equipment (hospital_id, name) VALUES (${hid}, ${`${PRE}sem codigo`})`,
    );
    const os0 = await osDaCopia();
    const sem0 = await semCodigo();
    const aud0 = await rodadasAuditadas();
    expect(sem0).toBeGreaterThan(0);
    const parada = new AbortController();
    const saida: string[] = [];
    const r = await tarefaManutencaoRotina.executar({
      banco: b,
      config,
      simular: false,
      parar: parada.signal,
      // O SIGTERM chega logo depois do passo 0 (o tarefas.ts só aborta este sinal).
      linha: (t) => {
        saida.push(t);
        if (t.startsWith('Atrasos:')) parada.abort();
      },
    });
    expect(r.motivo).toBe('interrompida');
    const texto = saida.join('\n');
    expect(texto).toContain('parada pedida');
    expect(texto).not.toContain('Preventivas:');
    expect(texto).not.toContain('Códigos de identificação');
    expect(await osDaCopia()).toBe(os0);
    expect(await semCodigo()).toBe(sem0);
    // A auditoria da rodada sai assim mesmo, com o que foi feito.
    expect(await rodadasAuditadas()).toBe(aud0 + 1);
  }, 120_000);

  it('carga1-03: SIGTERM de verdade no comando, no meio do passo 1 — para entre um plano e o seguinte, sem plano sem OS, e a próxima rodada termina', async () => {
    // Os planos continuam vencidos (o teste anterior parou antes do passo 1).
    const os0 = await osDaCopia();
    const sem0 = await semCodigo();
    let filho: ChildProcess | null = null;
    const r = await rodarComandoDasTarefas(
      ['manutencao-rotina'],
      COPIA,
      {},
      {
        umProcesso: true,
        aoIniciar: (f) => {
          filho = f;
          let visto = '';
          f.stdout?.on('data', (d: Buffer) => {
            visto += d.toString('utf8');
            if (visto.includes('Atrasos:') && !f.killed) f.kill('SIGTERM');
          });
        },
      },
    );
    expect(filho).not.toBeNull();
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).toContain('parada pedida');
    expect(r.saida).not.toContain('Códigos de identificação');
    expect(r.saida).not.toContain('Calibração:');
    const feitas = (await osDaCopia()) - os0;
    expect(feitas).toBeLessThan(PLANOS);
    // Cada plano avançado tem a OS dele (a reivindicação e a OS na mesma transação).
    expect(
      await numero(
        sql`SELECT COUNT(*) AS n FROM man_maintenance_plans WHERE title LIKE ${`${PRE}%`} AND next_date > CURDATE()`,
      ),
    ).toBe(feitas);
    expect(await semCodigo()).toBe(sem0);
    const registro = (await b.db.execute(
      sql`SELECT JSON_VALUE(setting_value, '$.motivo') AS motivo FROM settings
          WHERE setting_key = 'tarefas.manutencao-rotina.ultima_execucao'`,
    )) as unknown as [{ motivo: string }[]];
    expect(registro[0][0]!.motivo).toBe('interrompida');

    // A rodada seguinte termina o resto: 600 OS ao todo nesta volta, nenhuma em dobro, os códigos dados.
    const r2 = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA);
    expect(r2.codigo, r2.saida).toBe(0);
    expect((await osDaCopia()) - os0).toBe(PLANOS);
    expect(await semCodigo()).toBe(0);
  }, 300_000);

  it('carga1-04: o passo 4 para no teto da rodada e diz quantas restam; a rodada seguinte continua', async () => {
    await b.db.execute(
      sql.raw(`INSERT INTO notifications (user_id, module, type, title, message, read_at, created_at)
               SELECT ${uid}, 'manutencao', 'r1b_antiga', 'Fictícia', 'Fictícia', NOW(), NOW() - INTERVAL 400 DAY
               FROM seq_1_to_20`),
    );
    const antigas = () =>
      numero(
        sql`SELECT COUNT(*) AS n FROM notifications WHERE module = 'manutencao' AND read_at IS NOT NULL
            AND created_at < NOW() - INTERVAL 90 DAY`,
      );
    const antes = await antigas();
    expect(antes).toBeGreaterThanOrEqual(20);
    const linhas: string[] = [];
    const c = await executarPassos(b.db, config, (t) => linhas.push(t), parado(), 7);
    expect(c.notificacoesApagadas).toBe(7);
    expect(await antigas()).toBe(antes - 7);
    expect(linhas.join('\n')).toContain(
      `Notificações antigas removidas: 7. Restam ${antes - 7} para a próxima rodada (teto de 7 por rodada).`,
    );
    // Com o teto de verdade, o resto sai e não há "Restam".
    const linhas2: string[] = [];
    const c2 = await executarPassos(b.db, config, (t) => linhas2.push(t), parado());
    expect(c2.notificacoesApagadas).toBe(antes - 7);
    expect(await antigas()).toBe(0);
    expect(linhas2.join('\n')).not.toContain('Restam');
    expect(TETO_LIMPEZA_NOTIFICACOES).toBe(Nucleo.LIMPEZA.tetoPorAlvo);
  }, 120_000);

  it('carga1-02: com o índice da etapa 11, a conferência do aviso de hoje lê só as linhas de hoje, não o histórico do gestor', async () => {
    await b.db.execute(
      sql`ALTER TABLE notifications ADD INDEX idx_r1b_aviso (user_id, module, type, created_at)`,
    );
    // 3 000 avisos do mesmo tipo em dias anteriores e um de hoje, todos do mesmo gestor.
    await b.db.execute(
      sql.raw(`INSERT INTO notifications (user_id, module, type, title, message, created_at)
               SELECT ${uid}, 'manutencao', 'r1b_dedup', 'Fictício', 'Fictício', NOW() - INTERVAL (24 + seq) HOUR
               FROM seq_1_to_3000`),
    );
    await b.db.execute(
      sql`INSERT INTO notifications (user_id, module, type, title, message, created_at)
          VALUES (${uid}, 'manutencao', 'r1b_dedup', 'Fictício', 'Fictício', NOW())`,
    );
    const aviso = { tipo: 'r1b_dedup', titulo: 'Fictício', mensagem: 'Fictício', link: null };
    // Na mesma conexão: as linhas que o servidor leu (índice, varredura e a condição empurrada ao
    // índice) antes e depois de cada conferência.
    const conferir = (a: typeof aviso) =>
      b.db.transaction(async (tx) => {
        const ler = async () =>
          (
            (await tx.execute(
              sql`SHOW SESSION STATUS WHERE Variable_name LIKE 'Handler_read%' OR Variable_name = 'Handler_icp_attempts'`,
            )) as unknown as [{ Value: string }[]]
          )[0].reduce((s, l) => s + Number(l.Value), 0);
        const antes = await ler();
        const r = (await tx.execute(consultaDoAvisoDeHoje(uid, a))) as unknown as [unknown[]];
        return { achou: r[0].length, lidas: (await ler()) - antes };
      });
    // O caso de toda rodada: o aviso ainda não foi dado hoje. Com DATE(created_at) = CURDATE() o
    // índice parava no tipo (ou o servidor varria a tabela) e lia as 3 001 linhas do gestor.
    const novo = await conferir({ ...aviso, titulo: 'Outro fictício' });
    expect(novo.achou).toBe(0);
    expect(novo.lidas).toBeLessThan(50);
    const repetido = await conferir(aviso);
    expect(repetido.achou).toBe(1);
    expect(repetido.lidas).toBeLessThan(50);
  }, 120_000);

  it.skipIf(!MEDIR)(
    'medida (seg1-03): o comando com o heap de 256 MB da unit e 4 200 planos de 64 KB vencidos',
    async () => {
      copiarBanco(COPIA_HEAP, COPIA);
      const h = bancoDaCopia(COPIA_HEAP);
      try {
        await h.db.execute(sql`DELETE FROM man_maintenance_plans`);
        await h.db.execute(
          sql.raw(`INSERT INTO man_maintenance_plans (hospital_id, title, description, frequency, next_date, status)
                   SELECT ${hid}, CONCAT('${PRE}heap ', seq), REPEAT('y', 65000), 'monthly',
                          CURDATE() - INTERVAL 1 DAY, 'active' FROM seq_1_to_4200`),
        );
        const r = await rodarComandoDasTarefas(
          ['manutencao-rotina'],
          COPIA_HEAP,
          { NODE_OPTIONS: '--max-old-space-size=256' },
          { umProcesso: true },
        );
        const os = await numero(
          sql`SELECT COUNT(*) AS n FROM man_service_orders WHERE title LIKE ${`[Preventiva] ${PRE}heap%`}`,
          h.db,
        );
        const linha = JSON.stringify({
          medicao: 'b1.rotina.heap256',
          codigo: r.codigo,
          ms: r.ms,
          picoMb: Math.round(r.picoKiB / 1024),
          os,
        });
        console.log(`MEDICAO ${linha}`);
        if (process.env.MEDIR_MANUTENCAO_SAIDA)
          appendFileSync(process.env.MEDIR_MANUTENCAO_SAIDA, `${linha}\n`);
        expect(r.codigo, r.saida).toBe(0);
        expect(os).toBe(4200);
      } finally {
        await h.encerrar();
      }
    },
    1_800_000,
  );
});
