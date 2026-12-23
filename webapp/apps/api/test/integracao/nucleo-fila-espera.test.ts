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
 *  - duas rodadas ao mesmo tempo não mandam a mesma mensagem duas vezes;
 *  - ver1-carga-02: a estatística conta as que esperam (a mesma regra do
 *    lote) e diz quando a primeira volta; a rodada da tarefa diz isso na saída
 *    e no registro, e o `--simular` só na saída (ver2-carga-02), em vez de só
 *    zeros;
 *  - V2-R1: o lote do botão com `ignorarEspera` solto sem tentar as linhas
 *    (parada, teto, retida do resto do lote) devolve a marca às que
 *    esperavam.
 *
 * O tempo passa recuando o `reserved_at` (passarTempoNaFila): a fila compara
 * tudo com o NOW() do banco. Endereços só @example.com.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../src/config';
import { enfileirar, esperaDaFila, estatisticaDaFila, processarFila } from '../../src/nucleo/email/fila';
import { executarTarefa } from '../../src/nucleo/tarefas/executor';
import { MODULOS } from '../../src/modulos';
import { configDeTeste } from '../apoio/ambiente';
import {
  APP_KEY_TESTE,
  BANCO_TESTE,
  bancoDaCopia,
  consultaDasQueEsperam,
  contagensDoJournal,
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
  await banco.db.execute(
    sql`DELETE FROM settings WHERE setting_key IN ('cron.executor', ${Nucleo.chaveExecucao('fila-email')})`,
  );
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

describe('quantas esperam a próxima tentativa e quando a primeira volta (XN31; ver1-carga-02)', () => {
  /** Segundos de NOW() do banco até a hora dada (a `proximaTentativa`, no relógio do banco). */
  async function segundosAte(quando: string): Promise<number> {
    const r = (await banco.db.execute(
      sql`SELECT TIMESTAMPDIFF(SECOND, NOW(), ${quando}) AS s`,
    )) as unknown as [{ s: number }[]];
    return Number(r[0][0]!.s);
  }

  it('a estatística conta só as que a espera segura — a mesma regra do lote — e dá a hora da primeira', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({}, async (s) => {
      await configurar(s.porta);
      const vazia = await estatisticaDaFila(banco.db);
      expect(vazia).toMatchObject({ pendentes: 0, esperando: 0, proximaTentativa: null });
      expect(() => Nucleo.EstatisticaFila.parse(vazia)).not.toThrow();

      // Esperam: a marca de 5 e a de 30 min, e a queda (XN28) de 11 min com a tentativa contada.
      const marca5 = await semear('marca5@example.com', 1, null, 5, 'CONEXAO');
      const marca30 = await semear('marca30@example.com', 2, null, 30, 'CONEXAO');
      const caiu = await semear(
        'caiu@example.com',
        1,
        'bilhete-linha-01',
        Nucleo.FILA_EMAIL.reservaMinutos + 1,
      );
      // Não esperam: a nova, a retida, a marca vencida (61 min), o lote vencido sem tentativa e a linha
      // em envio por outra rodada (reserva viva) — esta nem a tarefa nem o botão pegam.
      await novaMensagem('nova@example.com');
      await semear('retida@example.com', 0, null, null, 'DESABILITADO');
      await semear('venceu@example.com', 1, null, ESPERA + 1, 'CONEXAO');
      await semear('lote@example.com', 0, 'bilhete-lote-000', Nucleo.FILA_EMAIL.reservaMinutos + 1);
      await semear('em-envio@example.com', 1, 'bilhete-linha-viva', 1);

      const e = await estatisticaDaFila(banco.db);
      expect(e).toMatchObject({ pendentes: 8, esperando: 3, retidos: 1 });
      expect(() => Nucleo.EstatisticaFila.parse(e)).not.toThrow();
      // A primeira a voltar é a marca de 30 min: daqui a ~30 min, no relógio do banco.
      expect(Math.abs((await segundosAte(e.proximaTentativa!)) - (ESPERA - 30) * 60)).toBeLessThanOrEqual(5);

      // A consulta pronta do operador (deploy/vps/README.md, "Mensagens esperando a próxima
      // tentativa") dá os mesmos dois números nas oito situações — a mesma regra, sem o código.
      const doReadme = (await banco.db.execute(
        sql.raw(
          `SELECT esperando, DATE_FORMAT(primeira_volta, '%Y-%m-%d %H:%i:%s') AS volta FROM (${consultaDasQueEsperam()}) AS c`,
        ),
      )) as unknown as [{ esperando: number | string; volta: string | null }[]];
      expect({ esperando: Number(doReadme[0][0]!.esperando), volta: doReadme[0][0]!.volta }).toEqual({
        esperando: e.esperando,
        volta: e.proximaTentativa,
      });

      // A regra é a do lote: a tarefa leva as prontas (nova, retida, vencida, lote) e deixa as 3 que esperam…
      expect(await processarFila(banco.db, config, 50)).toEqual({ ...NADA, enviados: 4 });
      expect(await estatisticaDaFila(banco.db)).toMatchObject({ pendentes: 4, esperando: 3 });
      // …e o botão com ignorarEspera leva exatamente essas 3; a em envio continua de fora.
      expect(await processarFila(banco.db, config, 50, { ignorarEspera: true })).toEqual({
        ...NADA,
        enviados: 3,
      });
      for (const id of [marca5, marca30, caiu]) expect((await linha(id)).status).toBe('sent');
      expect(await estatisticaDaFila(banco.db)).toMatchObject({
        pendentes: 1,
        esperando: 0,
        proximaTentativa: null,
      });
    });
  });

  it('a rodada da tarefa (no registro e na saída) e o --simular (só na saída) dizem quantas esperam e quando a primeira volta', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({ porDestinatario: () => '451 4.3.0 servidor ocupado, tente depois' }, async (s) => {
      await configurar(s.porta);
      await definirSettings(banco.db, {
        'cron.executor': 'node',
        [Nucleo.chaveExecucao('fila-email')]: null,
      });
      for (let i = 1; i <= 5; i++) await novaMensagem(`ocupado.${i}@example.com`);
      const rodar = async (simular = false) => {
        const linhas: string[] = [];
        const codigo = await executarTarefa('fila-email', {
          banco,
          config,
          modulos: MODULOS,
          simular,
          saida: (l) => linhas.push(l),
        });
        expect(codigo).toBe(0);
        const r = (await banco.db.execute(
          sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('fila-email')}`,
        )) as unknown as [{ v: string }[]];
        return { linhas, registro: Nucleo.RegistroExecucao.parse(JSON.parse(r[0][0]!.v)) };
      };
      const linhaDaEspera = (linhas: string[]) =>
        linhas.find((l) => l.includes('esperando a próxima tentativa'));
      const linhaDaRodada = (linhas: string[]) => linhas.find((l) => l.includes(' enviado(s), '));

      // 1ª rodada: as 5 falham e passam a esperar; a saída diz quantas e quando a primeira volta (~60 min).
      const r1 = await rodar();
      expect(linhaDaRodada(r1.linhas)).toBe(
        'fila-email: 0 enviado(s), 0 falha(s), 5 reagendado(s), 0 retida(s)',
      );
      expect(linhaDaEspera(r1.linhas)).toMatch(
        new RegExp(
          `^fila-email: 5 esperando a próxima tentativa \\(${ESPERA} min entre as tentativas\\); a primeira volta à fila em \\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2} \\(horário do banco\\) e sai na rodada seguinte$`,
        ),
      );
      expect(r1.registro.contagens).toEqual({
        enviados: 0,
        falhas: 0,
        reagendados: 5,
        retidos: 0,
        esperando: 5,
      });
      expect(r1.linhas.at(-1)).toMatch(
        /^tarefa=fila-email situacao=ok duracao_ms=\d+ .*reagendados=5 retidos=0 esperando=5$/,
      );

      // Logo depois: a rodada não conversa e devolve zeros — mas diz por quê.
      const r2 = await rodar();
      expect(linhaDaRodada(r2.linhas)).toBe(
        'fila-email: 0 enviado(s), 0 falha(s), 0 reagendado(s), 0 retida(s)',
      );
      expect(linhaDaEspera(r2.linhas)).toBe(linhaDaEspera(r1.linhas));
      expect(r2.registro.contagens).toMatchObject({ enviados: 0, reagendados: 0, esperando: 5 });
      expect(s.conexoes).toHaveLength(5);

      // --simular: a consulta da situação conta as que esperam e dá a mesma hora, só na saída — o
      // registro continua o da rodada de verdade (ver2-carga-02).
      const sim = await rodar(true);
      expect(contagensDoJournal(sim.linhas, 'fila-email')).toEqual({
        pendentes: 5,
        retidos: 0,
        esperando: 5,
      });
      expect(linhaDaEspera(sim.linhas)).toBe(linhaDaEspera(r1.linhas));
      expect(sim.linhas.at(-1)).toMatch(/ pendentes=5 retidos=0 esperando=5$/);
      expect(sim.registro).toEqual(r2.registro);

      // Passada a espera: a 2ª tentativa; continuam esperando (a 3ª), com a hora nova.
      await passarTempoNaFila(banco.db, ESPERA + 1);
      const sim2 = await rodar(true);
      expect(contagensDoJournal(sim2.linhas, 'fila-email')).toMatchObject({ pendentes: 5, esperando: 0 });
      expect(linhaDaEspera(sim2.linhas)).toBeUndefined();
      const r3 = await rodar();
      expect(r3.registro.contagens).toEqual({
        enviados: 0,
        falhas: 0,
        reagendados: 5,
        retidos: 0,
        esperando: 5,
      });

      // LGPD: nem a saída nem o registro levam endereço ou assunto.
      const tudo = [r1, r2, sim, sim2, r3]
        .flatMap((r) => [...r.linhas, JSON.stringify(r.registro)])
        .join('\n');
      expect(tudo).not.toMatch(/@example\.com|Assunto fictício/);
    });
  }, 60_000);
});

describe('V2-R1: o lote do botão com ignorarEspera solto sem tentar as linhas (XN31; porte-nucleo.md §21.5)', () => {
  const OCUPADO = '451 4.3.0 servidor ocupado, tente depois';

  it('parado no meio (o SIGTERM; o teto do "Processar agora" da etapa 3 usa a mesma soltura): as que o botão não tentou continuam esperando, a nova volta livre', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    const parar = new AbortController();
    // Para a rodada durante a 1ª conversa: a mensagem em voo termina e o resto do lote é solto.
    const roteiro: Roteiro = {
      porDestinatario: (para) => {
        if (para.startsWith('nova')) return undefined;
        parar.abort();
        return OCUPADO;
      },
    };
    await comServidor(roteiro, async (s) => {
      await configurar(s.porta);
      // Três que falharam há 2 min (esperam a próxima tentativa) e, depois delas, uma nova.
      const m1 = await semear('m1@example.com', 1, null, 2, 'DESTINATARIO_RECUSADO');
      const m2 = await semear('m2@example.com', 1, null, 2, 'DESTINATARIO_RECUSADO');
      const m3 = await semear('m3@example.com', 2, null, 2, 'DESTINATARIO_RECUSADO');
      const nova = await novaMensagem('nova@example.com');
      expect(await esperaDaFila(banco.db)).toMatchObject({ esperando: 3 });

      // O botão pega as quatro (ignora a espera), tenta só a m1 e solta o resto.
      expect(
        await processarFila(banco.db, config, 200, { ignorarEspera: true, parar: parar.signal }),
      ).toEqual({ ...NADA, reagendados: 1 });
      expect(await linha(m1)).toMatchObject({ status: 'pending', attempts: 2, reserved_by: null, marca: 1 });
      // As que ele não tentou: a marca volta (a espera recomeça agora: fica maior, nunca menor) e a
      // tentativa não é gasta.
      for (const [id, tentativas] of [
        [m2, 1],
        [m3, 2],
      ] as const) {
        const l = await linha(id);
        expect(l).toMatchObject({ status: 'pending', attempts: tentativas, reserved_by: null, marca: 1 });
        expect(l.segundos).toBeLessThanOrEqual(5);
      }
      // A nova não tinha espera: volta livre.
      expect(await linha(nova)).toMatchObject({ attempts: 0, reserved_by: null, segundos: null });
      expect(await esperaDaFila(banco.db)).toMatchObject({ esperando: 3 });

      // A tarefa logo depois manda só a nova; as que esperam não conversam com o servidor.
      expect(await processarFila(banco.db, config, 200)).toEqual({ ...NADA, enviados: 1 });
      expect(s.conexoes).toHaveLength(2);
      expect(s.mensagens.map((m) => m.para)).toEqual(['nova@example.com']);
      expect(await linha(m2)).toMatchObject({ attempts: 1, marca: 1 });
      expect(await linha(m3)).toMatchObject({ attempts: 2, marca: 1 });

      // Passada a espera, a tarefa tenta as três: a m2 vai à 2ª tentativa; a m1 e a m3, à 3ª (failed).
      await passarTempoNaFila(banco.db, ESPERA + 1);
      expect(await processarFila(banco.db, config, 200)).toEqual({ ...NADA, reagendados: 1, falhas: 2 });
    });
  });

  it('retida (XN27) no lote do botão: a que ele tentou segue a regra da retida (não espera); as outras, que ele não tentou, continuam esperando', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await comServidor({}, async (s) => {
      await configurar(s.porta, { 'mail.enabled': '0' });
      const m4 = await semear('m4@example.com', 1, null, 2, 'DESTINATARIO_RECUSADO');
      const m5 = await semear('m5@example.com', 1, null, 2, 'DESTINATARIO_RECUSADO');
      const m6 = await semear('m6@example.com', 2, null, 2, 'DESTINATARIO_RECUSADO');

      // Controle: a tarefa, com o envio desligado, não pega nenhuma (todas esperam) e as marcas ficam.
      expect(await processarFila(banco.db, config, 200)).toEqual(NADA);
      expect(await esperaDaFila(banco.db)).toMatchObject({ esperando: 3 });

      // O botão: tenta a m4 (retida, sem gastar tentativa); a m5 e a m6 ficam retidas sem conversa.
      expect(await processarFila(banco.db, config, 200, { ignorarEspera: true })).toEqual({
        ...NADA,
        retidos: 3,
      });
      expect(await linha(m4)).toMatchObject({
        attempts: 1,
        error_code: 'DESABILITADO',
        reserved_by: null,
        segundos: null,
      });
      expect(await linha(m5)).toMatchObject({ attempts: 1, error_code: 'DESABILITADO', marca: 1 });
      expect(await linha(m6)).toMatchObject({ attempts: 2, error_code: 'DESABILITADO', marca: 1 });
      expect(await estatisticaDaFila(banco.db)).toMatchObject({ retidos: 3, esperando: 2 });

      // Envio religado: a tarefa manda a m4 na hora; a m5 e a m6 esperam a vez delas.
      await configurar(s.porta);
      expect(await processarFila(banco.db, config, 200)).toEqual({ ...NADA, enviados: 1 });
      expect(s.mensagens.map((m) => m.para)).toEqual(['m4@example.com']);
      await passarTempoNaFila(banco.db, ESPERA + 1);
      expect(await processarFila(banco.db, config, 200)).toEqual({ ...NADA, enviados: 2 });
    });
  });

  it('a tarefa (sem ignorarEspera) parada no meio solta o resto do lote livre, como antes: as linhas já tinham passado da espera', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    const parar = new AbortController();
    await comServidor(
      {
        porDestinatario: () => {
          parar.abort();
          return OCUPADO;
        },
      },
      async (s) => {
        await configurar(s.porta);
        const v1 = await semear('v1@example.com', 1, null, ESPERA + 1, 'DESTINATARIO_RECUSADO');
        const v2 = await semear('v2@example.com', 1, null, ESPERA + 1, 'DESTINATARIO_RECUSADO');
        expect(await processarFila(banco.db, config, 200, { parar: parar.signal })).toEqual({
          ...NADA,
          reagendados: 1,
        });
        expect(await linha(v1)).toMatchObject({ attempts: 2, marca: 1 });
        expect(await linha(v2)).toMatchObject({ attempts: 1, reserved_by: null, segundos: null });
      },
    );
  });
});
