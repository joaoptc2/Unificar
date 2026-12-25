/**
 * Tarefas agendadas (docs/porte-nucleo.md §3.4, §3.5, §4.2, §7.2): o executor
 * único (cron.executor), a trava do MariaDB (duas execuções ao mesmo tempo:
 * uma roda, a outra não faz nada), os códigos de saída, o registro de
 * execução sem dado pessoal, a limpeza só com o comprovante do backup do
 * dia, a falha no meio (registro "falha", trava liberada) e o registro das
 * tarefas dos módulos.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../src/config';
import { agoraSaoPaulo } from '../../src/nucleo/datas';
import { enfileirar } from '../../src/nucleo/email/fila';
import { defineModule } from '../../src/nucleo/modulos';
import {
  executarTarefa,
  pegarTrava,
  registroDeTarefas,
  soltarTrava,
} from '../../src/nucleo/tarefas/executor';
import { MODULOS } from '../../src/modulos';
import { configDeTeste } from '../apoio/ambiente';
import { definirSettings } from '../apoio/nucleo';
import { SmtpFalso } from '../apoio/smtpFalso';

let banco: Banco;
let pasta: string;
const MARCA = 'tarefas-integracao';

function config(extra: Record<string, string> = {}): Config {
  return configDeTeste({
    LIMPEZA_EXIGE_BACKUP: '1',
    BACKUP_COMPROVANTE: join(pasta, 'comprovante.json'),
    ...extra,
  });
}

async function registro(nome: string): Promise<Nucleo.RegistroExecucao | null> {
  const r = (await banco.db.execute(
    sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao(nome)}`,
  )) as unknown as [{ v: string }[]];
  return r[0][0] ? (JSON.parse(r[0][0].v) as Nucleo.RegistroExecucao) : null;
}

async function rodar(nome: string, o: { simular?: boolean; cfg?: Config; modulos?: typeof MODULOS } = {}) {
  const linhas: string[] = [];
  const codigo = await executarTarefa(nome, {
    banco,
    config: o.cfg ?? config(),
    modulos: o.modulos ?? MODULOS,
    simular: o.simular ?? false,
    saida: (l) => linhas.push(l),
  });
  return { codigo, linhas };
}

beforeAll(async () => {
  const c = configDeTeste();
  banco = criarBanco({
    socketPath: c.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
    user: c.DB_USER,
    password: c.DB_PASSWORD,
    database: c.DB_NAME,
  });
  pasta = mkdtempSync(join(tmpdir(), 'tarefas-'));
});

afterAll(async () => {
  await banco.db.execute(
    sql`DELETE FROM settings WHERE setting_key LIKE 'tarefas.%' OR setting_key IN ('cron.executor', 'cleanup.last_run_at', 'cleanup.last_run_count') OR setting_key LIKE 'mail.%' OR setting_key LIKE 'cleanup.%'`,
  );
  await banco.db.execute(sql`DELETE FROM audit_log WHERE action = ${MARCA} OR action = 'cleanup.run'`);
  await banco.db.execute(sql`DELETE FROM mail_queue`);
  await banco.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});

describe('executor único e uso inválido (§3.4)', () => {
  it('cron.executor ausente ou php: nada a fazer, código 0, nada gravado', async () => {
    // 'node' + espaço não ASCII (NBSP): o deploy não o tira, então o Node também não (seg1-08)
    for (const valor of [null, 'php', ' PHP ', 'nodejs', 'node\u00a0']) {
      await definirSettings(banco.db, { 'cron.executor': valor, [Nucleo.chaveExecucao('fila-email')]: null });
      const r = await rodar('fila-email');
      expect(r).toEqual({ codigo: 0, linhas: ['executor é o PHP (cron.executor); nada a fazer'] });
      expect(await registro('fila-email')).toBeNull();
    }
  });

  it('seg1-08: "node" com espaço ASCII em qualquer posição roda — a mesma regra do deploy (executor_normalizado)', async () => {
    for (const valor of ['node\t', '\tNODE\r\n', ' No De ']) {
      await definirSettings(banco.db, { 'cron.executor': valor, [Nucleo.chaveExecucao('fila-email')]: null });
      const r = await rodar('fila-email');
      expect(r.linhas, JSON.stringify(valor)).not.toContain('executor é o PHP (cron.executor); nada a fazer');
      expect(r.codigo, JSON.stringify(valor)).toBe(0);
      expect((await registro('fila-email'))?.situacao, JSON.stringify(valor)).toBe('ok');
    }
  });

  it('tarefa desconhecida: código 2', async () => {
    await definirSettings(banco.db, { 'cron.executor': 'node' });
    expect((await rodar('nao-existe')).codigo).toBe(2);
    expect((await rodar('NOME INVÁLIDO')).linhas).toEqual(['tarefa desconhecida: (nome inválido)']);
  });

  it('o registro recusa nome fora do padrão, sem o slug do módulo ou repetido', () => {
    const job = (nome: string) => ({
      nome,
      agenda: '*:0/5',
      executar: async () => ({ situacao: 'ok' as const, motivo: null, contagens: {} }),
    });
    const mod = (nome: string) => defineModule({ slug: 'intranet', menu: () => [], jobs: [job(nome)] });
    expect(() => registroDeTarefas([mod('vencimentos')])).toThrow(/precisa começar por "intranet-"/);
    expect(() => registroDeTarefas([mod('intranet-X')])).toThrow(/nome inválido/);
    expect(() => registroDeTarefas([mod('intranet-a'), mod('intranet-a')])).toThrow(/repetida/);
    expect([...registroDeTarefas([mod('intranet-a')]).keys()]).toEqual([
      'fila-email',
      'limpeza',
      'intranet-a',
    ]);
  });
});

describe('fila em produção sem APP_KEY (fid1-04)', () => {
  it('recusa com o porquê (código 3, motivo sem_app_key) e não toca na fila; com APP_KEY, roda', async () => {
    await definirSettings(banco.db, {
      'cron.executor': 'node',
      'mail.enabled': '0',
      [Nucleo.chaveExecucao('fila-email')]: null,
    });
    const producao = { ...config(), NODE_ENV: 'production' as const, APP_KEY: '' };
    const r = await rodar('fila-email', { cfg: producao });
    expect(r.codigo).toBe(3);
    expect(r.linhas[0]).toBe(Nucleo.MENSAGENS_NUCLEO.filaSemAppKey);
    expect(await registro('fila-email')).toMatchObject({ situacao: 'recusada', motivo: 'sem_app_key' });
    // A simulação só conta e continua valendo; com a chave, a rodada roda.
    expect((await rodar('fila-email', { cfg: producao, simular: true })).codigo).toBe(0);
    expect((await rodar('fila-email', { cfg: { ...producao, APP_KEY: 'sem-chave' } })).codigo).toBe(0);
    // Fora de produção, o vazio continua valendo "app.key ausente".
    expect((await rodar('fila-email', { cfg: { ...config(), APP_KEY: '' } })).codigo).toBe(0);
  });
});

describe('trava (XN14)', () => {
  it('ocupada por outra conexão: nada a fazer, código 0, nada gravado', async () => {
    await definirSettings(banco.db, { 'cron.executor': 'node', [Nucleo.chaveExecucao('fila-email')]: null });
    const outro = criarBanco({
      socketPath: '/run/mysqld/mysqld.sock',
      user: 'root',
      database: configDeTeste().DB_NAME,
    });
    const trava = await pegarTrava(outro, 'fila-email');
    expect(trava).not.toBeNull();
    try {
      const r = await rodar('fila-email');
      expect(r).toEqual({
        codigo: 0,
        linhas: ['já há uma execução de fila-email em andamento; esta não faz nada.'],
      });
      expect(await registro('fila-email')).toBeNull();
    } finally {
      await soltarTrava(trava!, 'fila-email');
      await outro.encerrar();
    }
  });

  it('carga1-06: a trava leva o banco — a de outra instalação no mesmo MariaDB não bloqueia esta', async () => {
    await definirSettings(banco.db, {
      'cron.executor': 'node',
      'mail.enabled': '0',
      [Nucleo.chaveExecucao('fila-email')]: null,
    });
    // Outra instalação: outra conexão, noutro banco do mesmo servidor, segura a fila-email dela.
    const outraInstalacao = criarBanco({
      socketPath: '/run/mysqld/mysqld.sock',
      user: 'root',
      database: 'information_schema',
    });
    const trava = await pegarTrava(outraInstalacao, 'fila-email');
    expect(trava).not.toBeNull();
    try {
      const r = await rodar('fila-email');
      expect(r.codigo).toBe(0);
      expect(r.linhas).not.toContain('já há uma execução de fila-email em andamento; esta não faz nada.');
      expect(await registro('fila-email')).toMatchObject({ tarefa: 'fila-email', situacao: 'ok' });
      // E o nome cabe nos 64 caracteres mesmo com o maior nome de tarefa.
      const [l] = (await banco.db.execute(
        sql`SELECT LENGTH(CONCAT(${Nucleo.travaDaTarefa('a'.repeat(40))}, ':', LEFT(MD5(DATABASE()), 7))) AS n`,
      )) as unknown as [{ n: number }[]];
      expect(Number(l[0]!.n)).toBeLessThanOrEqual(64);
    } finally {
      await soltarTrava(trava!, 'fila-email');
      await outraInstalacao.encerrar();
    }
  });

  it('duas execuções ao mesmo tempo: uma envia, a outra não faz nada; cada mensagem sai uma vez', async () => {
    const servidor = await SmtpFalso.iniciar({ demoraNoFim: 300 });
    try {
      await banco.db.execute(sql`DELETE FROM mail_queue`);
      await definirSettings(banco.db, {
        'cron.executor': 'node',
        'mail.enabled': '1',
        'mail.host': '127.0.0.1',
        'mail.port': String(servidor.porta),
        'mail.encryption': '',
        'mail.user': '',
        'mail.from': 'portal@example.com',
        'mail.timeout': '5',
      });
      for (let i = 0; i < 3; i++) {
        await enfileirar(banco.db, {
          para: `pessoa${i}@example.com`,
          assunto: 'Assunto fictício',
          html: '<p>x</p>',
          modulo: 'core',
        });
      }
      const [a, b] = await Promise.all([rodar('fila-email'), rodar('fila-email')]);
      expect([a.codigo, b.codigo]).toEqual([0, 0]);
      const recusada = [a, b].filter((r) =>
        r.linhas.includes('já há uma execução de fila-email em andamento; esta não faz nada.'),
      );
      expect(recusada).toHaveLength(1);
      expect(servidor.mensagens.map((m) => m.para).sort()).toEqual([
        'pessoa0@example.com',
        'pessoa1@example.com',
        'pessoa2@example.com',
      ]);
      const reg = await registro('fila-email');
      expect(reg).toMatchObject({
        tarefa: 'fila-email',
        situacao: 'ok',
        motivo: null,
        contagens: { enviados: 3, falhas: 0, reagendados: 0, retidos: 0 },
      });
      expect(() => Nucleo.RegistroExecucao.parse(reg)).not.toThrow();
      // LGPD: nem o registro nem a saída levam endereço ou assunto.
      const tudo = JSON.stringify(reg) + [a, b].flatMap((r) => r.linhas).join('\n');
      expect(tudo).not.toMatch(/@example\.com|Assunto fictício/);
    } finally {
      await servidor.parar();
    }
  });
});

describe('limpeza com o comprovante do backup do dia (§4.2, XN12)', () => {
  async function velhas(): Promise<number> {
    const r = (await banco.db.execute(
      sql`SELECT COUNT(*) AS n FROM audit_log WHERE action = ${MARCA}`,
    )) as unknown as [{ n: number }[]];
    return Number(r[0][0]!.n);
  }

  async function semear() {
    await banco.db.execute(sql`DELETE FROM audit_log WHERE action = ${MARCA}`);
    await banco.db.execute(
      sql`INSERT INTO audit_log (module, action, created_at) VALUES ('core', ${MARCA}, NOW() - INTERVAL 800 DAY)`,
    );
    await definirSettings(banco.db, {
      'cron.executor': 'node',
      'cleanup.enabled': '1',
      'cleanup.last_run_at': null,
    });
  }

  it('sem comprovante: só simula, registra "recusada" e sai com 3', async () => {
    await semear();
    rmSync(join(pasta, 'comprovante.json'), { force: true });
    const r = await rodar('limpeza');
    expect(r.codigo).toBe(3);
    expect(r.linhas).toContain(Nucleo.MENSAGENS_NUCLEO.limpezaSemBackup);
    expect(await velhas()).toBe(1);
    const reg = await registro('limpeza');
    expect(reg).toMatchObject({ situacao: 'recusada', motivo: 'sem_backup_do_dia' });
    expect((reg!.contagens.porAlvo as Record<string, number>).audit).toBeGreaterThanOrEqual(1);
    const marca = (await banco.db.execute(
      sql`SELECT COUNT(*) AS n FROM settings WHERE setting_key = 'cleanup.last_run_at'`,
    )) as unknown as [{ n: number }[]];
    expect(Number(marca[0][0]!.n)).toBe(0);
  });

  it('comprovante de ontem, do futuro ou ilegível: 3; de hoje: apaga e sai com 0', async () => {
    await semear();
    const ontem = agoraSaoPaulo(new Date(Date.now() - 86_400_000));
    const futuro = agoraSaoPaulo(new Date(Date.now() + 3_600_000));
    for (const conteudo of [
      JSON.stringify({ fim: ontem, snapshot: 'a1b2c3d4' }),
      JSON.stringify({ fim: futuro, snapshot: 'a1b2c3d4' }),
      '{"fim":"hoje","snapshot":"x"}',
      'lixo',
    ]) {
      writeFileSync(join(pasta, 'comprovante.json'), conteudo);
      expect((await rodar('limpeza')).codigo, conteudo).toBe(3);
      expect(await velhas()).toBe(1);
    }
    writeFileSync(
      join(pasta, 'comprovante.json'),
      JSON.stringify({ fim: agoraSaoPaulo(), snapshot: 'a1b2c3d4' }),
    );
    const r = await rodar('limpeza');
    expect(r.codigo).toBe(0);
    expect(await velhas()).toBe(0);
    expect(await registro('limpeza')).toMatchObject({ situacao: 'ok', motivo: null });
    const aud = (await banco.db.execute(
      sql`SELECT user_id, module, entity, ip_address FROM audit_log WHERE action = 'cleanup.run' ORDER BY id DESC LIMIT 1`,
    )) as unknown as [Record<string, unknown>[]];
    expect(aud[0][0]).toEqual({ user_id: null, module: 'core', entity: 'settings', ip_address: '' });
  });

  it('--simular não apaga nem grava as marcas; desligada imprime o aviso do PHP', async () => {
    await semear();
    writeFileSync(
      join(pasta, 'comprovante.json'),
      JSON.stringify({ fim: agoraSaoPaulo(), snapshot: 'a1b2c3d4' }),
    );
    expect((await rodar('limpeza', { simular: true })).codigo).toBe(0);
    expect(await velhas()).toBe(1);
    await definirSettings(banco.db, { 'cleanup.enabled': '0' });
    const r = await rodar('limpeza');
    expect(r.linhas).toContain('[core] limpeza: desativada nas configurações');
    expect(await velhas()).toBe(1);
  });
});

describe('ver2-carga-02: o --simular não grava o registro que o smoke-test, o checkup e o diagnóstico leem (§3.5)', () => {
  it('fila retida: o --simular imprime as contagens, mas o registro continua o da rodada de verdade ("retida")', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await definirSettings(banco.db, {
      'cron.executor': 'node',
      'mail.enabled': '0',
      'mail.from': 'portal@example.com',
      [Nucleo.chaveExecucao('fila-email')]: null,
    });
    for (let i = 0; i < 3; i++) {
      await enfileirar(banco.db, {
        para: `retida${i}@example.com`,
        assunto: 'Assunto fictício',
        html: '<p>Fictício.</p>',
        modulo: 'core',
      });
    }
    const real = await rodar('fila-email');
    expect(real.codigo).toBe(0);
    const antes = await registro('fila-email');
    expect(antes).toMatchObject({ situacao: 'retida', contagens: { retidos: 3 } });

    const sim = await rodar('fila-email', { simular: true });
    expect(sim.codigo).toBe(0);
    // As contagens continuam na saída (o journal), só com números.
    expect(sim.linhas.at(-1)).toMatch(
      /^tarefa=fila-email situacao=ok duracao_ms=\d+ pendentes=3 retidos=3 esperando=0$/,
    );
    // O registro não muda: o alarme RETIDA do smoke-test --tarefas continua.
    expect(await registro('fila-email')).toEqual(antes);
  });

  it('limpeza recusada (sem o comprovante): o --simular não troca o registro "recusada" por um "ok"', async () => {
    await banco.db.execute(sql`DELETE FROM audit_log WHERE action = ${MARCA}`);
    await banco.db.execute(
      sql`INSERT INTO audit_log (module, action, created_at) VALUES ('core', ${MARCA}, NOW() - INTERVAL 800 DAY)`,
    );
    await definirSettings(banco.db, {
      'cron.executor': 'node',
      'cleanup.enabled': '1',
      [Nucleo.chaveExecucao('limpeza')]: null,
    });
    rmSync(join(pasta, 'comprovante.json'), { force: true });
    expect((await rodar('limpeza')).codigo).toBe(3);
    const antes = await registro('limpeza');
    expect(antes).toMatchObject({ situacao: 'recusada', motivo: 'sem_backup_do_dia' });

    const sim = await rodar('limpeza', { simular: true });
    expect(sim.codigo).toBe(0);
    expect(sim.linhas.at(-1)).toMatch(
      /^tarefa=limpeza situacao=ok duracao_ms=\d+ porAlvo\.audit=1 .* total=\d+$/,
    );
    expect(await registro('limpeza')).toEqual(antes);
  });
});

describe('falha no meio (§3.4)', () => {
  it('código 1, registro "falha" com motivo erro, a mensagem do erro fora da saída e a trava liberada', async () => {
    await definirSettings(banco.db, { 'cron.executor': 'node' });
    const falha = defineModule({
      slug: 'intranet',
      menu: () => [],
      jobs: [
        {
          nome: 'intranet-falha',
          agenda: '*:0/5',
          executar: async () => {
            throw Object.assign(new Error('valor sensível pessoa@example.com'), { code: 'ER_TESTE' });
          },
        },
      ],
    });
    const r = await rodar('intranet-falha', { modulos: [falha] });
    expect(r.codigo).toBe(1);
    expect(r.linhas.join('\n')).not.toContain('pessoa@example.com');
    expect(r.linhas[0]).toBe('tarefa=intranet-falha erro=Error codigo=ER_TESTE');
    expect(await registro('intranet-falha')).toMatchObject({
      situacao: 'falha',
      motivo: 'erro',
      contagens: {},
    });
    const livre = (await banco.db.execute(
      sql`SELECT IS_FREE_LOCK(CONCAT(${Nucleo.travaDaTarefa('intranet-falha')}, ':', LEFT(MD5(DATABASE()), 7))) AS livre`,
    )) as unknown as [{ livre: number }[]];
    expect(Number(livre[0][0]!.livre)).toBe(1);
  });

  it('carga2-04 (manutenção) e carga1-04 (etapa 6a): a falha DEVOLVIDA pela tarefa sai com 1 e o registro guarda as contagens e os passos com erro', async () => {
    await definirSettings(banco.db, { 'cron.executor': 'node' });
    const parcial = defineModule({
      slug: 'intranet',
      menu: () => [],
      jobs: [
        {
          nome: 'intranet-parcial',
          agenda: '*:0/5',
          executar: async () => ({
            situacao: 'falha',
            motivo: 'erro',
            contagens: { feitos: 3, comErro: ['estoque'] },
          }),
        },
      ],
    });
    const r = await rodar('intranet-parcial', { modulos: [parcial] });
    expect(r.codigo).toBe(1);
    expect(r.linhas.at(-1)).toMatch(
      /^tarefa=intranet-parcial situacao=falha .*motivo=erro comErro=estoque feitos=3$/,
    );
    expect(await registro('intranet-parcial')).toMatchObject({
      situacao: 'falha',
      motivo: 'erro',
      contagens: { feitos: 3, comErro: ['estoque'] },
    });
  });
});
