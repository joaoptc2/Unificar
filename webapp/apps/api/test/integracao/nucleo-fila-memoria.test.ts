/**
 * carga1-01 (docs/porte-nucleo.md §16): a fila lê o corpo de UMA mensagem por
 * vez. Um comunicado do RH com imagem colada (o editor embute em base64) tem
 * ~1 MB por destinatário; o lote de 300 lido de uma vez passava do heap de
 * 256 MB da unit (unificar-tarefa@.service) e a tarefa morria por falta de
 * memória, sem enviar nada nem gastar tentativa — e de novo a cada expiração
 * da reserva. Aqui o comando de verdade (`tarefas.ts fila-email`, num
 * processo à parte, com --max-old-space-size=256 como a unit) envia 200 de
 * ~1 MB (o lote antigo morria depois de 3).
 *
 * Numa cópia do banco de testes; o SMTP é o de teste local, só contando.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import {
  BANCO_TESTE,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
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
  it('200 mensagens de ~1 MB saem inteiras com o heap de 256 MB da unit (antes: sem memória depois de 3)', async () => {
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
    // O corpo do comunicado: um parágrafo e a imagem em base64 (~1 MB), igual para os 200.
    await banco.db.execute(
      sql.raw(`INSERT INTO mail_queue (to_email, subject, body_html, module, ref_type, ref_id)
               SELECT CONCAT('pessoa', seq, '@example.com'), '[Comunicado] Aviso fictício',
                      CONCAT('<p>Comunicado fictício</p><img src="data:image/jpeg;base64,', REPEAT('QUJDRA', 175000), '" alt="">'),
                      'rh', 'announcement', 1
                 FROM seq_1_to_200`),
    );
    const r = await rodarComandoDasTarefas(['fila-email'], COPIA, {
      NODE_OPTIONS: '--max-old-space-size=256',
      TAREFAS_FILA_LIMITE: '300',
    });
    expect(r.codigo, r.saida.slice(-2000)).toBe(0);
    expect(r.saida).toContain('fila-email: 200 enviado(s)');
    const [linhas] = (await banco.db.execute(
      sql`SELECT status, COUNT(*) AS n FROM mail_queue GROUP BY status`,
    )) as unknown as [{ status: string; n: number }[]];
    expect(linhas.map((l) => [l.status, Number(l.n)])).toEqual([['sent', 200]]);
    expect(smtp.mensagens).toHaveLength(200);
  }, 300_000);
});
