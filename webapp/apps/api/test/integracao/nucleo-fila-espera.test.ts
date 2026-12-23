/**
 * Espera mínima entre as tentativas da fila de e-mail (decisão do dono,
 * 23/12/2026; XN31; docs/porte-nucleo.md §21). A tarefa roda a cada 5 min e
 * a 1ª tentativa sai na primeira rodada; depois de uma falha que gasta
 * tentativa, a mensagem só volta ao lote passados
 * Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos (60), contados do
 * `reserved_at` que a falha grava com `reserved_by` nulo — a marca da última
 * tentativa, sem coluna nova. Aqui, com o SMTP de teste local e o banco de
 * testes:
 *
 *  - a falha na 1ª tentativa não se repete em nenhuma rodada dentro da
 *    espera, e se repete depois dela; 3 falhas espaçadas viram failed com
 *    attempts 1, 2 e 3 (os valores do PHP) e sem a marca no fim;
 *  - a mensagem nova sai na primeira rodada, e a que espera não ocupa vaga
 *    do lote;
 *  - a retida (falha de configuração, XN7/XN27) não espera nem gasta
 *    tentativa;
 *  - a linha que derrubou a tarefa (XN28) espera a partir da reivindicação,
 *    e a 3ª queda vira INTERROMPIDO assim que a reserva vence;
 *  - o encaixe do "Processar agora" (`ignorarEspera`) pega a que espera, mas
 *    nunca uma linha em envio por outra rodada;
 *  - duas rodadas ao mesmo tempo não mandam a mesma mensagem duas vezes.
 *
 * O tempo passa recuando o `reserved_at` (passarTempoNaFila): a fila compara
 * tudo com o NOW() do banco. Endereços só @example.com.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../src/config';
import { enfileirar, processarFila } from '../../src/nucleo/email/fila';
import { configDeTeste } from '../apoio/ambiente';
import {
  APP_KEY_TESTE,
  BANCO_TESTE,
  bancoDaCopia,
  definirSettings,
  passarTempoNaFila,
} from '../apoio/nucleo';
import { SmtpFalso, type Roteiro } from '../apoio/smtpFalso';

const ESPERA = Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos;
const NADA = { enviados: 0, falhas: 0, reagendados: 0, retidos: 0 };

let config: Config;
let banco: Banco;

beforeAll(() => {
  config = configDeTeste({ APP_KEY: APP_KEY_TESTE });
  banco = bancoDaCopia(BANCO_TESTE);
});

afterAll(async () => {
  await banco.db.execute(sql`DELETE FROM mail_queue`);
  await banco.db.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'mail.%'`);
  await banco.encerrar();
});

async function configurar(porta: number, extra: Record<string, string> = {}) {
  await definirSettings(banco.db, {
    'mail.enabled': '1',
    'mail.host': '127.0.0.1',
    'mail.port': String(porta),
    'mail.encryption': '',
    'mail.user': '',
    'mail.pass': '',
    'mail.from': 'portal@example.com',
    'mail.from_name': 'Portal Fictício',
    'mail.reply_to': '',
    'mail.ehlo': 'teste.example.com',
    'mail.timeout': '3',
    'mail.fallback_mail': '0',
    'mail.layout.enabled': '0',
    ...extra,
  });
}

async function comServidor(roteiro: Roteiro, fn: (s: SmtpFalso) => Promise<void>) {
  const s = await SmtpFalso.iniciar(roteiro);
  try {
    await fn(s);
  } finally {
    await s.parar();
  }
}

const novaMensagem = (para: string) =>
  enfileirar(banco.db, { para, assunto: 'Assunto fictício', html: '<p>Fictício.</p>', modulo: 'core' });

/**
 * Uma linha num estado que a fila deixa (a marca de uma falha, a reserva de uma rodada que caiu):
 * `bilhete` nulo com `haMinutos` = a marca da última tentativa; preenchido = uma reserva.
 */
async function semear(
  para: string,
  tentativas: number,
  bilhete: string | null,
  haMinutos: number | null,
  codigo: string | null = null,
): Promise<number> {
  const r = await banco.db.execute(sql`
    INSERT INTO mail_queue (to_email, subject, body_html, module, status, attempts, reserved_by, reserved_at, error_code)
    VALUES (${para}, 'Assunto fictício', '<p>Fictício.</p>', 'core', 'pending', ${tentativas}, ${bilhete},
            ${haMinutos === null ? null : sql`NOW() - INTERVAL ${haMinutos} MINUTE`}, ${codigo})`);
  return Number((r as unknown as [{ insertId: number }])[0].insertId);
}

interface Estado {
  status: string;
  attempts: number;
  error_code: string | null;
  reserved_by: string | null;
  /** A marca da espera: `reserved_at` preenchido com `reserved_by` nulo. */
  marca: number;
  /** Segundos desde `reserved_at`, no relógio do banco (null sem `reserved_at`). */
  segundos: number | null;
}

async function linha(id: number): Promise<Estado> {
  const r = (await banco.db.execute(sql`
    SELECT status, attempts, error_code, reserved_by,
           (reserved_by IS NULL AND reserved_at IS NOT NULL) AS marca,
           TIMESTAMPDIFF(SECOND, reserved_at, NOW()) AS segundos
      FROM mail_queue WHERE id = ${id}`)) as unknown as [Record<string, unknown>[]];
  const l = r[0][0]!;
  return {
    status: String(l.status),
    attempts: Number(l.attempts),
    error_code: (l.error_code as string | null) ?? null,
    reserved_by: (l.reserved_by as string | null) ?? null,
    marca: Number(l.marca),
    segundos: l.segundos === null ? null : Number(l.segundos),
  };
}

describe('espera mínima entre as tentativas (XN31)', () => {
  it('o padrão é 60 min, e com ele as 3 tentativas cobrem cerca de 2 h (o cron de hora em hora do PHP)', () => {
    expect(ESPERA).toBe(60);
    expect((Nucleo.FILA_EMAIL.maxTentativas - 1) * ESPERA).toBe(120);
  });

  it('falha na 1ª tentativa: nenhuma rodada dentro da espera tenta de novo; depois dela, tenta; 3 falhas espaçadas → failed', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({ porDestinatario: () => '451 4.3.0 servidor ocupado, tente depois' }, async (s) => {
      await configurar(s.porta);
      const id = await novaMensagem('ocupado@example.com');

      // 1ª tentativa na primeira rodada.
      expect(await processarFila(banco.db, config, 50)).toEqual({ ...NADA, reagendados: 1 });
      const depoisDa1 = await linha(id);
      expect(depoisDa1).toMatchObject({ status: 'pending', attempts: 1, reserved_by: null, marca: 1 });
      // A marca é o NOW() do banco na hora da falha.
      expect(depoisDa1.segundos).toBeLessThanOrEqual(5);

      // As rodadas de 5 em 5 min dentro da espera não tentam (nem conversam com o servidor).
      for (const minutos of [0, 5, 25, ESPERA - 2 - 30]) {
        await passarTempoNaFila(banco.db, minutos);
        expect(await processarFila(banco.db, config, 50)).toEqual(NADA);
      }
      expect(s.conexoes).toHaveLength(1);
      expect(await linha(id)).toMatchObject({ attempts: 1, marca: 1 });

      // Passada a espera (58 + 3 = 61 min), a 2ª tentativa; a marca é renovada.
      await passarTempoNaFila(banco.db, 3);
      expect(await processarFila(banco.db, config, 50)).toEqual({ ...NADA, reagendados: 1 });
      const depoisDa2 = await linha(id);
      expect(depoisDa2).toMatchObject({ status: 'pending', attempts: 2, marca: 1 });
      expect(depoisDa2.segundos).toBeLessThanOrEqual(5);
      expect(s.conexoes).toHaveLength(2);

      // De novo: dentro da espera, nada; depois, a 3ª, que vira failed (sem marca: não há próxima).
      await passarTempoNaFila(banco.db, ESPERA - 1);
      expect(await processarFila(banco.db, config, 50)).toEqual(NADA);
      await passarTempoNaFila(banco.db, 2);
      expect(await processarFila(banco.db, config, 50)).toEqual({ ...NADA, falhas: 1 });
      expect(await linha(id)).toEqual({
        status: 'failed',
        attempts: 3,
        error_code: 'DESTINATARIO_RECUSADO',
        reserved_by: null,
        marca: 0,
        segundos: null,
      });
      await passarTempoNaFila(banco.db, ESPERA + 1);
      expect(await processarFila(banco.db, config, 50)).toEqual(NADA);
      expect(s.conexoes).toHaveLength(3);
      expect(s.mensagens).toHaveLength(0);
    });
  }, 60_000);

  it('a mensagem nova sai na primeira rodada; a que espera não ocupa vaga do lote', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({}, async (s) => {
      await configurar(s.porta);
      const esperando = await semear('esperando@example.com', 1, null, 5, 'TEMPO_ESGOTADO');
      const nova = await novaMensagem('nova@example.com');
      // Lote de 1: a mais antiga (menor id) espera, então a vaga é da nova.
      expect(await processarFila(banco.db, config, 1)).toEqual({ ...NADA, enviados: 1 });
      expect(await linha(nova)).toMatchObject({ status: 'sent', attempts: 1, marca: 0 });
      expect(await linha(esperando)).toMatchObject({
        status: 'pending',
        attempts: 1,
        error_code: 'TEMPO_ESGOTADO',
        marca: 1,
      });
      expect(s.mensagens.map((m) => m.para)).toEqual(['nova@example.com']);
    });
  });

  it('retida por configuração: não espera nem gasta tentativa — nem a nova, nem a que já tinha falhado uma vez', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({}, async (s) => {
      await configurar(s.porta, { 'mail.enabled': '0' });
      const nova = await novaMensagem('nova@example.com');
      const esperando = await semear('esperando@example.com', 1, null, 5, 'TEMPO_ESGOTADO');

      // Envio desligado: a nova fica retida; a que espera nem entra no lote (continua esperando).
      expect(await processarFila(banco.db, config, 50)).toEqual({ ...NADA, retidos: 1 });
      expect(await linha(nova)).toMatchObject({
        attempts: 0,
        error_code: 'DESABILITADO',
        reserved_by: null,
        segundos: null,
      });
      expect(await linha(esperando)).toMatchObject({ attempts: 1, error_code: 'TEMPO_ESGOTADO', marca: 1 });

      // Passada a espera, ainda desligado: as duas ficam retidas (XN27), sem a marca e sem gastar tentativa.
      await passarTempoNaFila(banco.db, ESPERA + 1);
      expect(await processarFila(banco.db, config, 50)).toEqual({ ...NADA, retidos: 2 });
      expect(await linha(esperando)).toMatchObject({
        attempts: 1,
        error_code: 'DESABILITADO',
        reserved_by: null,
        segundos: null,
      });

      // Religado: as duas saem na rodada seguinte, sem espera nenhuma.
      await configurar(s.porta);
      expect(await processarFila(banco.db, config, 50)).toEqual({ ...NADA, enviados: 2 });
      expect(await linha(nova)).toMatchObject({ status: 'sent', attempts: 1 });
      expect(await linha(esperando)).toMatchObject({ status: 'sent', attempts: 2 });
      expect(s.conexoes).toHaveLength(2);
    });
  });

  it('a linha que derrubou a tarefa (XN28) espera a partir da reivindicação; a 3ª queda vira INTERROMPIDO assim que a reserva vence', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({}, async (s) => {
      await configurar(s.porta);
      // O que uma queda (SIGKILL, falta de memória) deixa: a tentativa contada e a reserva da linha.
      const caiu1 = await semear(
        'caiu1@example.com',
        1,
        'bilhete-linha-01',
        Nucleo.FILA_EMAIL.reservaMinutos + 1,
      );
      const caiu3 = await semear(
        'caiu3@example.com',
        3,
        'bilhete-linha-03',
        Nucleo.FILA_EMAIL.reservaMinutos + 1,
      );
      // Reservada no lote de uma rodada que caiu antes de pegá-la: nenhuma tentativa gasta, a reserva de sempre.
      const doLote = await semear(
        'lote@example.com',
        0,
        'bilhete-lote-000',
        Nucleo.FILA_EMAIL.reservaMinutos + 1,
      );

      expect(await processarFila(banco.db, config, 50)).toEqual({ ...NADA, enviados: 1, falhas: 1 });
      expect(await linha(caiu3)).toMatchObject({ status: 'failed', attempts: 3, error_code: 'INTERROMPIDO' });
      expect(await linha(doLote)).toMatchObject({ status: 'sent', attempts: 1 });
      // A que caiu na 1ª: reserva vencida, mas a espera não — continua como a queda a deixou.
      expect(await linha(caiu1)).toMatchObject({
        status: 'pending',
        attempts: 1,
        reserved_by: 'bilhete-linha-01',
      });

      // 11 + 50 = 61 min desde a reivindicação: a 2ª tentativa sai.
      await passarTempoNaFila(banco.db, ESPERA - Nucleo.FILA_EMAIL.reservaMinutos);
      expect(await processarFila(banco.db, config, 50)).toEqual({ ...NADA, enviados: 1 });
      expect(await linha(caiu1)).toMatchObject({ status: 'sent', attempts: 2, reserved_by: null });
      expect(s.mensagens.map((m) => m.para)).toEqual(['lote@example.com', 'caiu1@example.com']);
    });
  });

  it('"Processar agora" com ignorarEspera: pega a que espera e a reserva vencida, nunca a linha em envio por outra rodada', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({}, async (s) => {
      await configurar(s.porta);
      const esperando = await semear('esperando@example.com', 1, null, 1, 'CONEXAO');
      const emEnvio = await semear('em-envio@example.com', 1, 'bilhete-linha-viva', 1);
      const caiu = await semear(
        'caiu@example.com',
        2,
        'bilhete-linha-02',
        Nucleo.FILA_EMAIL.reservaMinutos + 1,
      );

      // A tarefa (sem ignorarEspera) não pega nenhuma das três.
      expect(await processarFila(banco.db, config, 200)).toEqual(NADA);
      // O botão com ignorarEspera: a que espera e a que caiu (reserva vencida); a em envio, não.
      expect(await processarFila(banco.db, config, 200, { ignorarEspera: true })).toEqual({
        ...NADA,
        enviados: 2,
      });
      expect(await linha(esperando)).toMatchObject({ status: 'sent', attempts: 2 });
      expect(await linha(caiu)).toMatchObject({ status: 'sent', attempts: 3 });
      expect(await linha(emEnvio)).toMatchObject({
        status: 'pending',
        attempts: 1,
        reserved_by: 'bilhete-linha-viva',
      });
      expect(s.mensagens.map((m) => m.para).sort()).toEqual(['caiu@example.com', 'esperando@example.com']);
    });
  });

  it('duas rodadas ao mesmo tempo (a tarefa e o botão que ignora a espera): cada mensagem sai uma vez', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({ demoraNoFim: 150 }, async (s) => {
      await configurar(s.porta);
      for (let i = 0; i < 3; i++) await semear(`venceu.${i}@example.com`, 1, null, ESPERA + 1, 'CONEXAO');
      for (let i = 0; i < 3; i++) await semear(`esperando.${i}@example.com`, 1, null, 5, 'CONEXAO');
      const [tarefa, botao] = await Promise.all([
        processarFila(banco.db, config, 50),
        processarFila(banco.db, config, 50, { ignorarEspera: true }),
      ]);
      expect(tarefa.enviados + botao.enviados).toBe(6);
      // A tarefa nunca pega as que ainda esperam.
      expect(tarefa.enviados).toBeLessThanOrEqual(3);
      const recebidas = s.mensagens.map((m) => m.para).sort();
      expect(recebidas).toHaveLength(6);
      expect(new Set(recebidas).size).toBe(6);
    });
  });
});
