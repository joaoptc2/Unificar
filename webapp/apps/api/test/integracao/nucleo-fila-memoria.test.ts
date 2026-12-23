/**
 * carga1-01 (docs/porte-nucleo.md §16): a fila lê o corpo de UMA mensagem por
 * vez. Um comunicado do RH com imagem colada (o editor embute em base64) tem
 * ~1 MB por destinatário; o lote de 300 lido de uma vez passava do heap de
 * 256 MB da unit (unificar-tarefa@.service) e a tarefa morria por falta de
 * memória, sem enviar nada nem gastar tentativa — e de novo a cada expiração
 * da reserva. Aqui o comando de verdade (`tarefas.ts fila-email`, num
 * processo à parte, com --max-old-space-size=256 como a unit) envia o lote
 * real (TAREFAS_FILA_LIMITE, 300) de ~1 MB (o lote antigo morria depois de 3).
 * vc-carga-01: com 200, ler os corpos de uma vez (~210 MB, depois da montagem
 * em Buffer da carga2-01) cabia no heap e o teste não pegava a volta do
 * defeito; com 300 (~315 MB) a leitura do lote inteiro passa do heap.
 *
 * Revisão 2 (docs/porte-nucleo.md §17):
 *  - carga2-01: UM comunicado de 16 MB (imagem colada; o PHP o entrega com
 *    80 MB de pico) e a linha seguinte saem com o mesmo heap de 256 MB — a
 *    mensagem é montada e escrita em pedaços de bytes; e a queda da tarefa
 *    com a mensagem em voo gasta uma tentativa: na 3ª, a linha vira failed
 *    (INTERROMPIDO) e a fila anda (antes: attempts 0 para sempre); entre uma
 *    queda e a tentativa seguinte, a espera de 60 min (XN31);
 *  - carga2-05: com SIGTERM (o systemd na parada e no fim do prazo), a
 *    mensagem em voo termina e é gravada como enviada, as outras reservas são
 *    soltas, e nada é entregue em dobro.
 *
 * Numa cópia do banco de testes; o SMTP é o de teste local, só contando.
 */
import type { ChildProcess } from 'node:child_process';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import {
  BANCO_TESTE,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  passarTempoNaFila,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { SmtpFalso } from '../apoio/smtpFalso';

const COPIA = `${BANCO_TESTE}_filamem`.slice(0, 64);
let banco: Banco;
let smtp: SmtpFalso;

beforeAll(async () => {
  copiarBanco(COPIA);
  banco = bancoDaCopia(COPIA);
  smtp = await SmtpFalso.iniciar({ naoGuardarDados: true });
}, 120_000);

afterAll(async () => {
  await smtp?.parar();
  await banco?.encerrar();
  const limpo = bancoDaCopia(BANCO_TESTE);
  await limpo.db.execute(sql.raw(`DROP DATABASE IF EXISTS \`${COPIA}\``));
  await limpo.encerrar();
});

describe('fila de comunicados com imagem colada (carga1-01)', () => {
  it('o lote real de 300 mensagens de ~1 MB sai inteiro com o heap de 256 MB da unit (antes: sem memória depois de 3)', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await definirSettings(banco.db, {
      'cron.executor': 'node',
      'mail.enabled': '1',
      'mail.host': '127.0.0.1',
      'mail.port': String(smtp.porta),
      'mail.encryption': '',
      'mail.user': '',
      'mail.pass': '',
      'mail.from': 'portal@example.com',
      'mail.from_name': 'Portal Fictício',
      'mail.ehlo': 'teste.example.com',
      'mail.timeout': '10',
      'mail.layout.enabled': '0',
    });
    // O corpo do comunicado: um parágrafo e a imagem em base64 (~1 MB), igual para os 300.
    const LINHAS = 300;
    await banco.db.execute(
      sql.raw(`INSERT INTO mail_queue (to_email, subject, body_html, module, ref_type, ref_id)
               SELECT CONCAT('pessoa', seq, '@example.com'), '[Comunicado] Aviso fictício',
                      CONCAT('<p>Comunicado fictício</p><img src="data:image/jpeg;base64,', REPEAT('QUJDRA', 175000), '" alt="">'),
                      'rh', 'announcement', 1
                 FROM seq_1_to_${LINHAS}`),
    );
    const [[{ total }]] = (await banco.db.execute(
      sql`SELECT SUM(LENGTH(body_html)) AS total FROM mail_queue`,
    )) as unknown as [[{ total: number }]];
    // Sem TAREFAS_FILA_LIMITE: o lote é o padrão da configuração (o da unit), e um processo só
    // (o --max-old-space-size vale para o próprio comando, e o pico medido é o dele).
    const r = await rodarComandoDasTarefas(
      ['fila-email'],
      COPIA,
      { NODE_OPTIONS: '--max-old-space-size=256' },
      { umProcesso: true },
    );
    expect(r.codigo, r.saida.slice(-2000)).toBe(0);
    expect(r.saida).toContain(`fila-email: ${LINHAS} enviado(s)`);
    const [linhas] = (await banco.db.execute(
      sql`SELECT status, COUNT(*) AS n FROM mail_queue GROUP BY status`,
    )) as unknown as [{ status: string; n: number }[]];
    expect(linhas.map((l) => [l.status, Number(l.n)])).toEqual([['sent', LINHAS]]);
    expect(smtp.mensagens).toHaveLength(LINHAS);
    // Os corpos somados passam do heap da unit; o pico do processo fica abaixo deles.
    expect(Number(total)).toBeGreaterThan(256 * 1024 * 1024);
    if (r.picoKiB > 0) expect(r.picoKiB * 1024).toBeLessThan(Number(total));
  }, 400_000);
});

/** As settings de um SMTP de teste local, sem casca. */
async function smtpDeTeste(db: Banco['db'], porta: number): Promise<void> {
  await definirSettings(db, {
    'cron.executor': 'node',
    'mail.enabled': '1',
    'mail.host': '127.0.0.1',
    'mail.port': String(porta),
    'mail.encryption': '',
    'mail.user': '',
    'mail.pass': '',
    'mail.from': 'portal@example.com',
    'mail.from_name': 'Portal Fictício',
    'mail.ehlo': 'teste.example.com',
    'mail.timeout': '10',
    'mail.layout.enabled': '0',
  });
}

async function estado(db: Banco['db']) {
  const [l] = (await db.execute(
    sql`SELECT id, status, attempts, error_code AS codigo, reserved_at IS NOT NULL AS reservada FROM mail_queue ORDER BY id`,
  )) as unknown as [
    { id: number; status: string; attempts: number; codigo: string | null; reservada: number }[],
  ];
  return l.map((x) => ({
    ...x,
    id: Number(x.id),
    attempts: Number(x.attempts),
    reservada: Number(x.reservada),
  }));
}

/** Espera até `condicao` valer (ou estoura em `ms`). */
async function esperarAte(condicao: () => boolean, ms = 30_000): Promise<void> {
  const fim = Date.now() + ms;
  while (!condicao()) {
    if (Date.now() > fim) throw new Error('a condição não chegou');
    await new Promise((ok) => setTimeout(ok, 20));
  }
}

describe('revisão 2: o corpo grande, a queda e o SIGTERM (carga2-01, carga2-05)', () => {
  it('carga2-01: um comunicado de 16 MB e a linha seguinte saem com o heap de 256 MB (antes: sem memória a partir de ~10 MB)', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    smtp.limpar();
    await smtpDeTeste(banco.db, smtp.porta);
    await banco.db.execute(
      sql.raw(`INSERT INTO mail_queue (to_email, subject, body_html, module) VALUES
        ('grande@example.com', '[Comunicado] Fictício', CONCAT('<p>Comunicado.</p><p><img src="data:image/jpeg;base64,', REPEAT('QUFB', 4100000), '"></p>'), 'rh'),
        ('depois@example.com', 'Fictício', '<p>Depois.</p>', 'rh')`),
    );
    const r = await rodarComandoDasTarefas(['fila-email'], COPIA, {
      NODE_OPTIONS: '--max-old-space-size=256',
    });
    expect(r.codigo, r.saida.slice(-2000)).toBe(0);
    expect(r.saida).toContain('fila-email: 2 enviado(s)');
    expect((await estado(banco.db)).map((l) => l.status)).toEqual(['sent', 'sent']);
    expect(smtp.mensagens.map((m) => m.para)).toEqual(['grande@example.com', 'depois@example.com']);
  }, 300_000);

  it('carga2-01: a queda com a mensagem em voo gasta a tentativa; na 3ª a linha vira INTERROMPIDO e a fila anda', async () => {
    const lento = await SmtpFalso.iniciar({ naoGuardarDados: true, demoraNoFim: 60_000 });
    try {
      await banco.db.execute(sql`DELETE FROM mail_queue`);
      await smtpDeTeste(banco.db, lento.porta);
      await banco.db.execute(
        sql.raw(`INSERT INTO mail_queue (to_email, subject, body_html, module) VALUES
          ('voo@example.com', 'Fictício', '<p>Em voo.</p>', 'rh'), ('outra@example.com', 'Fictício', '<p>Outra.</p>', 'rh')`),
      );
      for (let queda = 1; queda <= 3; queda++) {
        lento.limpar();
        let filho: ChildProcess | null = null;
        const execucao = rodarComandoDasTarefas(
          ['fila-email'],
          COPIA,
          {},
          {
            umProcesso: true,
            aoIniciar: (f) => (filho = f),
          },
        );
        // O servidor recebeu o fim da mensagem e segura o 250: a tarefa morre aqui (falta de memória, kill).
        await esperarAte(() => lento.mensagens.length >= 1);
        (filho as ChildProcess | null)?.kill('SIGKILL');
        expect((await execucao).codigo).toBeNull();
        const [voo] = await estado(banco.db);
        expect(voo).toMatchObject({ status: 'pending', attempts: queda, reservada: 1 });
        // A reserva vence (10 min) antes da rodada seguinte.
        await passarTempoNaFila(banco.db, Nucleo.FILA_EMAIL.reservaMinutos + 1);
        if (queda === 1) {
          // XN31: a reserva venceu, mas a espera desde a tentativa que caiu, não — a rodada (com um servidor
          // rápido) manda só a outra e deixa a que caiu como estava.
          lento.trocar({ naoGuardarDados: true });
          lento.limpar();
          const cedo = await rodarComandoDasTarefas(['fila-email'], COPIA);
          expect(cedo.codigo, cedo.saida).toBe(0);
          expect(cedo.saida).toContain('fila-email: 1 enviado(s), 0 falha(s), 0 reagendado(s)');
          expect(lento.mensagens.map((m) => m.para)).toEqual(['outra@example.com']);
          expect((await estado(banco.db))[0]).toMatchObject({ status: 'pending', attempts: 1, reservada: 1 });
          lento.trocar({ naoGuardarDados: true, demoraNoFim: 60_000 });
        }
        // Até a 2ª queda, passa também a espera entre as tentativas (XN31); a 3ª não espera: vira falha
        // assim que a reserva vence.
        if (queda < 3) {
          await passarTempoNaFila(
            banco.db,
            Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos - Nucleo.FILA_EMAIL.reservaMinutos,
          );
        }
      }
      // Na rodada seguinte, a linha que caiu três vezes vira failed e a fila anda.
      lento.trocar({});
      lento.limpar();
      const r = await rodarComandoDasTarefas(['fila-email'], COPIA);
      expect(r.codigo, r.saida).toBe(0);
      expect(r.saida).toContain('fila-email: 0 enviado(s), 1 falha(s)');
      expect(await estado(banco.db)).toEqual([
        expect.objectContaining({ status: 'failed', attempts: 3, codigo: 'INTERROMPIDO', reservada: 0 }),
        expect.objectContaining({ status: 'sent', attempts: 1, reservada: 0 }),
      ]);
    } finally {
      await lento.parar();
    }
  }, 120_000);

  it('carga2-05: SIGTERM no meio da rodada termina a mensagem em voo, solta o resto e nada sai em dobro', async () => {
    const lento = await SmtpFalso.iniciar({ naoGuardarDados: true, demoraNoFim: 700 });
    try {
      await banco.db.execute(sql`DELETE FROM mail_queue`);
      await smtpDeTeste(banco.db, lento.porta);
      await banco.db.execute(
        sql.raw(`INSERT INTO mail_queue (to_email, subject, body_html, module)
                 SELECT CONCAT('p', seq, '@example.com'), 'Fictício', '<p>Fictício.</p>', 'rh' FROM seq_1_to_12`),
      );
      let filho: ChildProcess | null = null;
      const execucao = rodarComandoDasTarefas(
        ['fila-email'],
        COPIA,
        {},
        {
          umProcesso: true,
          aoIniciar: (f) => (filho = f),
        },
      );
      // Com uma mensagem no meio da espera pelo 250 (a fase lenta), o systemd manda SIGTERM.
      await esperarAte(() => lento.mensagens.length >= 3);
      (filho as ChildProcess | null)?.kill('SIGTERM');
      const r = await execucao;
      expect(r.codigo, r.saida).toBe(0);
      expect(r.saida).toContain('SIGTERM recebido');
      const depois = await estado(banco.db);
      const enviadas = depois.filter((l) => l.status === 'sent').length;
      // A mensagem em voo terminou e foi gravada: o banco diz o mesmo que o servidor recebeu.
      expect(enviadas).toBe(lento.mensagens.length);
      expect(enviadas).toBeLessThan(12);
      // O resto ficou pendente, sem reserva nem tentativa gasta: a próxima rodada o pega na hora.
      expect(
        depois.filter((l) => l.status !== 'sent').every((l) => l.reservada === 0 && l.attempts === 0),
      ).toBe(true);
      const registro = (await banco.db.execute(
        sql`SELECT JSON_VALUE(setting_value, '$.motivo') AS motivo FROM settings WHERE setting_key = 'tarefas.fila-email.ultima_execucao'`,
      )) as unknown as [{ motivo: string }[]];
      expect(registro[0][0]!.motivo).toBe('interrompida');
      const r2 = await rodarComandoDasTarefas(['fila-email'], COPIA);
      expect(r2.codigo, r2.saida).toBe(0);
      expect((await estado(banco.db)).every((l) => l.status === 'sent')).toBe(true);
      // 12 mensagens, 12 entregas: nenhuma em dobro.
      expect(lento.mensagens).toHaveLength(12);
      expect(new Set(lento.mensagens.map((m) => m.para)).size).toBe(12);
    } finally {
      await lento.parar();
    }
  }, 120_000);
});
