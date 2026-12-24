/**
 * Fila de e-mail com corpos grandes e a mensagem de redefinição de senha
 * (revisão da etapa 3: carga1-01, carga1-02 — núcleo — e seg1-02).
 *
 *  - carga1-01/02: processarFila lia os corpos (MEDIUMTEXT) do lote inteiro
 *    de uma vez. Um comunicado com foto para centenas de pessoas estourava o
 *    heap da API ("Processar agora") ou da tarefa fila-email, e a rodada
 *    seguinte pegava o mesmo lote e caía de novo: nada mais saía. Agora o
 *    corpo vem uma linha por vez e a rodada para num teto de bytes. Escala:
 *    100 corpos de 1 MB contra um processo filho com 64 MB de heap (a mesma
 *    proporção de ~400 corpos de 1 MB contra os 256 MB da unit da tarefa),
 *    com o controle — a leitura antiga, do lote inteiro — que TEM de estourar.
 *  - seg1-02: na fila a mensagem de redefinição leva só o token cifrado; o
 *    link sai montado no envio; pedido vencido ou já usado não sai.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Administracao } from '@unificar/shared';
import type { Config } from '../../src/config';
import { enfileirar, processarFila } from '../../src/nucleo/email/fila';
import {
  corpoGuardadoDaRedefinicao,
  executorDaFilaEhNode,
  REF_REDEFINICAO,
} from '../../src/nucleo/linkDeRedefinicao';
import { sha256Hex } from '../../src/nucleo/recuperacao';
import { configDeTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { APP_KEY_TESTE, BANCO_TESTE, bancoDaCopia, definirSettings } from '../apoio/nucleo';
import { SmtpFalso } from '../apoio/smtpFalso';

const FILHO = fileURLToPath(new URL('../apoio/fila-filho.ts', import.meta.url));
const P = 'adm3fila_';
const MB = 1024 * 1024;
let config: Config;
let banco: Banco;
let smtp: SmtpFalso;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

function noFilho(args: string[]): Promise<{ codigo: number | null; saida: string }> {
  return new Promise((ok, falha) => {
    const filho = spawn(process.execPath, ['--max-old-space-size=64', '--import', 'tsx', FILHO, ...args], {
      env: { ...process.env, DB_NAME: BANCO_TESTE, APP_KEY: APP_KEY_TESTE },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let saida = '';
    filho.stdout.on('data', (d: Buffer) => (saida += d.toString()));
    filho.stderr.on('data', (d: Buffer) => (saida += d.toString()));
    filho.on('error', falha);
    filho.on('close', (codigo) => ok({ codigo, saida }));
  });
}

async function contagem(): Promise<Record<string, number>> {
  const r = linhas<{ status: string; n: number }>(
    await banco.db.execute(sql`SELECT status, COUNT(*) AS n FROM mail_queue GROUP BY status`),
  );
  return Object.fromEntries(r.map((l) => [l.status, Number(l.n)]));
}

/** n corpos de 1 MB (uma "foto" em data: no corpo), gerados no próprio banco. */
async function semearGrandes(n: number) {
  await banco.db.execute(sql`
    INSERT INTO mail_queue (to_email, subject, body_html, module, ref_type)
    SELECT CONCAT(${P}, 'dest', seq, '@example.com'), 'Comunicado ficticio',
           CONCAT('<p>Comunicado ficticio com foto</p><img src="data:image/jpeg;base64,', REPEAT('/9j/', 262144), '">'),
           'rh', 'announcement'
      FROM ${sql.raw(`seq_1_to_${n}`)}`);
}

beforeAll(async () => {
  config = configDeTeste({ APP_KEY: APP_KEY_TESTE });
  banco = bancoDaCopia(BANCO_TESTE);
  await banco.db.execute(sql`DELETE FROM mail_queue`);
  smtp = await SmtpFalso.iniciar({});
  await definirSettings(banco.db, {
    'mail.enabled': '1',
    'mail.host': '127.0.0.1',
    'mail.port': String(smtp.porta),
    'mail.encryption': '',
    'mail.user': '',
    'mail.pass': '',
    'mail.from': 'portal@example.com',
    'mail.from_name': 'Portal Ficticio',
    'mail.reply_to': '',
    'mail.ehlo': 'teste.example.com',
    'mail.timeout': '10',
    'mail.fallback_mail': '0',
  });
}, 60_000);

afterAll(async () => {
  await banco.db.execute(sql`DELETE FROM mail_queue`);
  await banco.db.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'mail.%'`);
  await banco.db.execute(
    sql`DELETE FROM password_resets WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await limparFixtures(banco.db, P);
  await smtp.parar();
  await banco.encerrar();
});

describe('corpos grandes: lidos uma linha por vez, com teto de bytes por rodada (carga1-01/02)', () => {
  it('controle: ler os 100 corpos de 1 MB de uma vez estoura 64 MB de heap', async () => {
    await semearGrandes(100);
    const r = await noFilho(['controle']);
    expect(r.codigo).not.toBe(0);
    expect(r.saida).toMatch(/heap/i);
    expect(await contagem()).toEqual({ pending: 100 });
  }, 120_000);

  it('com 64 MB de heap a fila anda: lotes de 40, teto de bytes, e a mensagem pequena posterior sai', async () => {
    // a mensagem pequena chega DEPOIS das grandes (id maior)
    const pequena = await enfileirar(banco.db, {
      para: `${P}pequena@example.com`,
      assunto: 'Aviso curto',
      html: '<p>Aviso ficticio</p>',
      modulo: 'core',
    });
    smtp.mensagens.length = 0;
    const rodadas: string[] = [];
    let enviadas = 0;
    for (let i = 0; i < 6; i++) {
      const r = await noFilho(['rodada', '40']);
      rodadas.push(r.saida.trim());
      expect(r.codigo, r.saida).toBe(0);
      enviadas += smtp.mensagens.length;
      const paraPequena = smtp.mensagens.some((m) => m.para === `${P}pequena@example.com`);
      smtp.mensagens.length = 0;
      if (paraPequena) break;
    }
    expect(await contagem()).toEqual({ sent: 101 });
    expect(enviadas).toBe(101);
    const [l] = linhas<{ status: string; reserved_by: string | null }>(
      await banco.db.execute(sql`SELECT status, reserved_by FROM mail_queue WHERE id = ${pequena}`),
    );
    expect(l).toEqual({ status: 'sent', reserved_by: null });
    // cada rodada respondeu com as contagens (nenhuma morreu no meio)
    for (const r of rodadas) expect(JSON.parse(r)).toMatchObject({ falhas: 0, retidos: 0 });
  }, 240_000);

  it('o teto de bytes encerra a rodada e solta a reserva do que sobrou', async () => {
    await banco.db.execute(sql`DELETE FROM mail_queue`);
    await semearGrandes(12);
    smtp.mensagens.length = 0;
    const r = await processarFila(banco.db, config, 300, { tetoBytes: 5 * MB });
    // 5 corpos de 1 MB (o 6º passaria do teto); a primeira sai mesmo maior que o teto
    expect(r.enviados).toBe(4);
    expect(await contagem()).toEqual({ sent: 4, pending: 8 });
    const [{ n } = { n: -1 }] = linhas<{ n: number }>(
      await banco.db.execute(sql`SELECT COUNT(*) AS n FROM mail_queue WHERE reserved_by IS NOT NULL`),
    );
    expect(Number(n)).toBe(0);
    const um = await processarFila(banco.db, config, 300, { tetoBytes: 1 });
    expect(um.enviados).toBe(1);
    await banco.db.execute(sql`DELETE FROM mail_queue`);
  }, 120_000);
});

describe('a mensagem de redefinição na fila (seg1-02)', () => {
  it('o link é montado no envio; na fila fica só o token cifrado; pedido vencido ou usado não sai', async () => {
    const { db } = banco;
    await db.execute(sql`DELETE FROM mail_queue`);
    const id = await criarUsuario(db, {
      username: `${P}rec`,
      senha: 'Senha@Ficticia1',
      email: `${P}rec@example.com`,
    });
    const pedidos: Record<string, { token: string; fila: number }> = {};
    for (const [nome, validade, usado] of [
      ['vivo', 30, false],
      ['vencido', -1, false],
      ['usado', 30, true],
    ] as const) {
      const token = sha256Hex(nome);
      const [res] = (await db.execute(sql`
        INSERT INTO password_resets (user_id, token_hash, expires_at, used_at)
        VALUES (${id}, ${sha256Hex(token)}, DATE_ADD(NOW(), INTERVAL ${validade} MINUTE), ${usado ? sql`NOW()` : null})`)) as unknown as [
        { insertId: number },
      ];
      const fila = await enfileirar(db, {
        para: `${P}rec@example.com`,
        assunto: 'Redefinição de senha',
        html: corpoGuardadoDaRedefinicao(token, APP_KEY_TESTE),
        modulo: null,
        refTipo: REF_REDEFINICAO,
        refId: res.insertId,
      });
      pedidos[nome] = { token, fila };
    }
    smtp.mensagens.length = 0;
    const r = await processarFila(db, config, 300);
    expect(r).toMatchObject({ enviados: 1, falhas: 2 });
    expect(smtp.mensagens).toHaveLength(1);
    const dados = smtp.mensagens[0]!.dados.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
    expect(dados).toContain(`index.php?m=auth&a=reset&token=${pedidos.vivo!.token}`);
    expect(dados).not.toContain('{{link_redefinicao}}');
    expect(dados).not.toContain('redefinicao:v1:');
    const filaDepois = linhas<{ id: number; status: string; error_code: string | null; body_html: string }>(
      await db.execute(sql`SELECT id, status, error_code, body_html FROM mail_queue ORDER BY id`),
    );
    for (const l of filaDepois) expect(l.body_html).not.toMatch(/[0-9a-f]{64}/);
    expect(filaDepois.map((l) => [l.status, l.error_code])).toEqual([
      ['sent', null],
      ['failed', 'REDEFINICAO_VENCIDA'],
      ['failed', 'REDEFINICAO_VENCIDA'],
    ]);
  });

  it('uma linha antiga com o link pronto (gravada antes da correção das correções) sai como está, como o cron do PHP a mandaria', async () => {
    const { db } = banco;
    await db.execute(sql`DELETE FROM mail_queue`);
    const id = await criarUsuario(db, {
      username: `${P}recphp`,
      senha: 'Senha@Ficticia1',
      email: `${P}recphp@example.com`,
    });
    // O Node não grava mais assim (seg1-02: com o PHP como executor, o e-mail
    // sai na hora). Uma linha antiga, mesmo com o pedido vencido, sai como o
    // cron do PHP a mandaria: o link só vale com o pedido vivo.
    const token = sha256Hex('formato-do-php');
    const [res] = (await db.execute(sql`
      INSERT INTO password_resets (user_id, token_hash, expires_at)
      VALUES (${id}, ${sha256Hex(token)}, DATE_SUB(NOW(), INTERVAL 1 MINUTE))`)) as unknown as [
      { insertId: number },
    ];
    const corpo = Administracao.corpoEmailRecuperacao(Administracao.linkRedefinicao(config.APP_URL, token));
    await enfileirar(db, {
      para: `${P}recphp@example.com`,
      assunto: 'Redefinição de senha',
      html: corpo,
      modulo: null,
      refTipo: REF_REDEFINICAO,
      refId: res.insertId,
    });
    smtp.mensagens.length = 0;
    const r = await processarFila(db, config, 300);
    expect(r).toMatchObject({ enviados: 1, falhas: 0 });
    const dados = smtp.mensagens[0]!.dados.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
    expect(dados).toContain(`index.php?m=auth&a=reset&token=${token}`);
    // O executor é o Node só com `node` (aparado, minúsculas); ausente é o PHP.
    expect([' Node ', 'node', 'php', '', null, undefined].map(executorDaFilaEhNode)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });
});
