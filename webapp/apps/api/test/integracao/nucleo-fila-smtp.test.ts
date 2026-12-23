/**
 * Fila de e-mail com o SMTP DE TESTE (docs/porte-nucleo.md §3.6, §7.2;
 * NC30–NC33): a entrega com a casca aplicada na hora do envio, a falha
 * temporária que gasta tentativa até a 3ª virar failed (com a espera de
 * 60 min entre as tentativas, XN31; a espera em si está em
 * nucleo-fila-espera.test.ts), a falha de
 * configuração que fica "retida" sem gastar tentativa e sai quando a
 * configuração é consertada, e o log da rodada sem dado pessoal (só o id da
 * linha e o código). Nunca um SMTP real: o servidor é o SmtpFalso local.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../src/config';
import { enfileirar, estatisticaDaFila, processarFila } from '../../src/nucleo/email/fila';
import { cifrarSegredo } from '../../src/nucleo/email/segredo';
import { configDeTeste } from '../apoio/ambiente';
import {
  APP_KEY_TESTE,
  BANCO_TESTE,
  bancoDaCopia,
  definirSettings,
  normalizarMensagemSmtp,
  passarTempoNaFila,
} from '../apoio/nucleo';
import { SmtpFalso, type Roteiro } from '../apoio/smtpFalso';

let config: Config;
let banco: Banco;

/** Um log que guarda tudo o que recebe, para conferir que nada pessoal passa. */
function logCapturado() {
  const linhas: string[] = [];
  const guardar = (obj: unknown, msg?: string) => {
    linhas.push(JSON.stringify(obj) + ' ' + (msg ?? ''));
  };
  return { linhas, log: { info: guardar, warn: guardar } as never };
}

async function linha(id: number) {
  const r = (await banco.db.execute(
    sql`SELECT status, attempts, error_code, delivery, reserved_by, sent_at IS NOT NULL AS enviado FROM mail_queue WHERE id = ${id}`,
  )) as unknown as [Record<string, unknown>[]];
  const l = r[0][0]!;
  return { ...l, attempts: Number(l.attempts), enviado: Number(l.enviado) };
}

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

beforeAll(() => {
  config = configDeTeste({ APP_KEY: APP_KEY_TESTE });
  banco = bancoDaCopia(BANCO_TESTE);
});

afterAll(async () => {
  await banco.db.execute(sql`DELETE FROM mail_queue`);
  await banco.db.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'mail.%'`);
  await banco.encerrar();
});

describe('fila com o SMTP de teste', () => {
  it('entrega: sent, 1 tentativa, caminho smtp, casca aplicada no envio e o corpo guardado sem ela', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({}, async (s) => {
      await configurar(s.porta);
      const id = await enfileirar(banco.db, {
        para: 'destino.1@example.com',
        assunto: 'Aviso fictício',
        html: '<p>Olá, conteúdo fictício.</p>',
        modulo: 'core',
      });
      const { linhas, log } = logCapturado();
      expect(await processarFila(banco.db, config, 50, { log })).toEqual({
        enviados: 1,
        falhas: 0,
        reagendados: 0,
        retidos: 0,
      });
      expect(await linha(id)).toMatchObject({
        status: 'sent',
        attempts: 1,
        error_code: null,
        delivery: 'smtp',
        reserved_by: null,
        enviado: 1,
      });
      expect(s.mensagens).toHaveLength(1);
      expect(s.mensagens[0]!.para).toBe('destino.1@example.com');
      expect(s.mensagens[0]!.de).toBe('portal@example.com');
      // As partes vão em quoted-printable (PDN11): o texto aparece decodificado.
      const dados = normalizarMensagemSmtp(s.mensagens[0]!.dados);
      expect(dados).toContain('<!DOCTYPE html>');
      expect(dados).toContain('Olá, conteúdo fictício.');
      expect(s.conexoes[0]![0]).toBe('EHLO teste.example.com');
      const guardado = (await banco.db.execute(
        sql`SELECT body_html FROM mail_queue WHERE id = ${id}`,
      )) as unknown as [{ body_html: string }[]];
      expect(guardado[0][0]!.body_html).toBe('<p>Olá, conteúdo fictício.</p>');
      expect(linhas.join('\n')).not.toMatch(/example\.com|Aviso fictício|conteúdo fictício/);
    });
  });

  it('falha temporária (450): reagendada em 1 e 2, failed na 3ª, com a espera entre as tentativas; o log só leva id e código', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({ porDestinatario: () => '450 4.2.0 caixa ocupada, tente depois' }, async (s) => {
      await configurar(s.porta);
      const id = await enfileirar(banco.db, {
        para: 'ocupado@example.com',
        assunto: 'Assunto fictício',
        html: '<p>x</p>',
        modulo: 'core',
      });
      const { linhas, log } = logCapturado();
      expect(await processarFila(banco.db, config, 50, { log })).toMatchObject({ reagendados: 1 });
      expect(await linha(id)).toMatchObject({
        status: 'pending',
        attempts: 1,
        error_code: 'DESTINATARIO_RECUSADO',
      });
      // XN31: a rodada seguinte, logo depois, não tenta de novo (nem conversa com o servidor).
      expect(await processarFila(banco.db, config, 50, { log })).toEqual({
        enviados: 0,
        falhas: 0,
        reagendados: 0,
        retidos: 0,
      });
      expect(s.conexoes).toHaveLength(1);
      await passarTempoNaFila(banco.db, Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos + 1);
      expect(await processarFila(banco.db, config, 50, { log })).toMatchObject({ reagendados: 1 });
      expect(await linha(id)).toMatchObject({ status: 'pending', attempts: 2 });
      await passarTempoNaFila(banco.db, Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos + 1);
      expect(await processarFila(banco.db, config, 50, { log })).toMatchObject({ falhas: 1 });
      expect(await linha(id)).toMatchObject({ status: 'failed', attempts: 3, reserved_by: null, enviado: 0 });
      // Depois de failed, nenhuma rodada a pega de novo.
      expect(await processarFila(banco.db, config, 50, { log })).toEqual({
        enviados: 0,
        falhas: 0,
        reagendados: 0,
        retidos: 0,
      });
      expect(s.mensagens).toHaveLength(0);
      // Por rodada: o envio (só o código) e a fila (id da linha e código).
      expect(linhas).toEqual(
        Array.from({ length: 3 }, () => [
          '{"codigo":"DESTINATARIO_RECUSADO"} SMTP falhou',
          `{"fila":${id},"codigo":"DESTINATARIO_RECUSADO"} fila de e-mail: envio não aceito`,
        ]).flat(),
      );
    });
  });

  it('retida: AUTH recusado não gasta tentativa; consertada a senha, a mensagem sai', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({ respostas: { senha: '535 5.7.8 credenciais recusadas' } }, async (s) => {
      await configurar(s.porta, {
        'mail.user': 'usuario.teste',
        'mail.pass': cifrarSegredo('senha-errada-ficticia', APP_KEY_TESTE),
      });
      const id = await enfileirar(banco.db, {
        para: 'retida@example.com',
        assunto: 'Assunto fictício',
        html: '<p>x</p>',
        modulo: 'core',
      });
      for (let i = 0; i < 4; i++) {
        expect(await processarFila(banco.db, config, 50)).toEqual({
          enviados: 0,
          falhas: 0,
          reagendados: 0,
          retidos: 1,
        });
      }
      expect(await linha(id)).toMatchObject({
        status: 'pending',
        attempts: 0,
        error_code: 'AUTENTICACAO',
        reserved_by: null,
      });
      expect((await estatisticaDaFila(banco.db)).retidos).toBe(1);

      s.trocar({});
      await configurar(s.porta, {
        'mail.user': 'usuario.teste',
        'mail.pass': cifrarSegredo('senha-certa-ficticia', APP_KEY_TESTE),
      });
      expect(await processarFila(banco.db, config, 50)).toMatchObject({ enviados: 1 });
      expect(await linha(id)).toMatchObject({ status: 'sent', attempts: 1, error_code: null });
      // A senha decifrada com a mesma chave chega ao servidor (AUTH LOGIN em base64).
      const ultima = s.conexoes.at(-1)!;
      expect(ultima).toContain(Buffer.from('senha-certa-ficticia').toString('base64'));
    });
  });

  /** A rodada com um teto de tempo: devolve o resultado ou 'travou'. */
  async function rodadaComTeto(ms: number) {
    let t: NodeJS.Timeout | undefined;
    const teto = new Promise<'travou'>((ok) => (t = setTimeout(() => ok('travou'), ms)));
    try {
      return await Promise.race([processarFila(banco.db, config, 50), teto]);
    } finally {
      clearTimeout(t);
    }
  }

  it('carga1-02: resposta sem fim (continuação ou bytes sem quebra) gasta uma tentativa e não esgota a memória', async () => {
    for (const modo of ['continuacao', 'sem-quebra'] as const) {
      await banco.db.execute(sql`DELETE FROM mail_queue`);
      await comServidor({ saudacaoSemFim: modo }, async (s) => {
        await configurar(s.porta);
        const id = await enfileirar(banco.db, {
          para: 'inundada@example.com',
          assunto: 'Assunto fictício',
          html: '<p>x</p>',
          modulo: 'core',
        });
        const t0 = performance.now();
        expect(await rodadaComTeto(20_000), modo).toEqual({
          enviados: 0,
          falhas: 0,
          reagendados: 1,
          retidos: 0,
        });
        expect(performance.now() - t0, modo).toBeLessThan(3000);
        expect(await linha(id), modo).toMatchObject({
          status: 'pending',
          attempts: 1,
          error_code: 'SAUDACAO',
        });
        const [r] = (await banco.db.execute(
          sql`SELECT last_error FROM mail_queue WHERE id = ${id}`,
        )) as unknown as [{ last_error: string }[]];
        expect(r[0]!.last_error).toContain('A resposta do servidor passou do tamanho aceito.');
      });
    }
  }, 60_000);

  it('carga1-03: um servidor que pinga "220-" sem terminar não passa do orçamento de 3× o tempo limite', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({ saudacaoSemFim: { gotejarMs: 500 } }, async (s) => {
      await configurar(s.porta, { 'mail.timeout': '3' });
      const id = await enfileirar(banco.db, {
        para: 'gotejada@example.com',
        assunto: 'Assunto fictício',
        html: '<p>x</p>',
        modulo: 'core',
      });
      const t0 = performance.now();
      expect(await rodadaComTeto(25_000)).toEqual({ enviados: 0, falhas: 0, reagendados: 1, retidos: 0 });
      // 3 s × 3 = 9 s de orçamento (mais o arredondamento da espera de uma linha).
      expect(performance.now() - t0).toBeLessThan(12_000);
      expect(await linha(id)).toMatchObject({ status: 'pending', attempts: 1, error_code: 'TEMPO_ESGOTADO' });
    });
  }, 60_000);

  it('desabilitada: retida com DESABILITADO, sem conexão e sem gastar tentativa', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({}, async (s) => {
      await configurar(s.porta, { 'mail.enabled': '0' });
      const id = await enfileirar(banco.db, {
        para: 'parada@example.com',
        assunto: 'Assunto fictício',
        html: '<p>x</p>',
        modulo: 'core',
      });
      expect(await processarFila(banco.db, config, 50)).toMatchObject({ retidos: 1 });
      expect(await linha(id)).toMatchObject({ status: 'pending', attempts: 0, error_code: 'DESABILITADO' });
      expect(s.conexoes).toHaveLength(0);
    });
  });

  it('duas rodadas ao mesmo tempo: cada mensagem sai uma vez', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({ demoraNoFim: 150 }, async (s) => {
      await configurar(s.porta);
      for (let i = 0; i < 4; i++) {
        await enfileirar(banco.db, {
          para: `corrida.${i}@example.com`,
          assunto: 'Assunto fictício',
          html: '<p>x</p>',
          modulo: 'core',
        });
      }
      const [a, b] = await Promise.all([
        processarFila(banco.db, config, 50),
        processarFila(banco.db, config, 50),
      ]);
      expect(a.enviados + b.enviados).toBe(4);
      expect(s.mensagens.map((m) => m.para).sort()).toEqual([
        'corrida.0@example.com',
        'corrida.1@example.com',
        'corrida.2@example.com',
        'corrida.3@example.com',
      ]);
    });
  });
});
