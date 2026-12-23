/**
 * Diferencial da FILA DE E-MAIL contra o PHP (docs/porte-nucleo.md §7.1;
 * NC30–NC32): o mesmo banco, as mesmas linhas semeadas (pendentes novas,
 * com 1 e 2 tentativas, reservadas há 5 e há 11 min, failed, sent, de
 * teste), a mesma sequência de respostas do SMTP de teste; MailQueue::process
 * no PHP numa CÓPIA do banco e processarFila no Node noutra cópia do mesmo
 * estado. Comparados as linhas (status, tentativas, código, erro, caminho,
 * reserva limpa, sent_at), o retorno {enviados, falhas, reagendados, retidos}
 * e as mensagens que chegaram ao servidor (com a casca aplicada na hora).
 * Mais o enfileirar (lote sem repetidos, assunto cortado, a de teste) e a
 * estatística (com PDN4 registrada como divergência). E a XN31 (decisão do
 * dono, 23/12/2026): com as marcas da espera entre as tentativas que o Node
 * grava, o PHP pega a linha passados 10 min (lê a marca como reserva
 * vencida), o Node só passados 60.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import type { Config } from '../../src/config';
import { cifrarSegredo } from '../../src/nucleo/email/segredo';
import {
  enfileirar,
  enfileirarTeste,
  enfileirarVarios,
  estatisticaDaFila,
  processarFila,
  reenfileirarFalhas,
} from '../../src/nucleo/email/fila';
import { configDeTeste } from '../apoio/ambiente';
import {
  APP_KEY_TESTE,
  apagarBanco,
  bancoDaCopia,
  consultarNucleoPhp,
  consultarNucleoPhpAssincrono,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  BANCO_TESTE,
} from '../apoio/nucleo';
import { SmtpFalso, type Roteiro } from '../apoio/smtpFalso';

let config: Config;
let base: Banco;
const COPIA_PHP = nomeDaCopia('fila_php');
const COPIA_NODE = nomeDaCopia('fila_node');
const copias: Banco[] = [];

beforeAll(() => {
  config = configDeTeste({ APP_KEY: APP_KEY_TESTE });
  base = bancoDaCopia(BANCO_TESTE);
});

afterAll(async () => {
  await base.db.execute(sql`DELETE FROM mail_queue`);
  await base.db.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'mail.%'`);
  await base.encerrar();
  for (const c of copias) await c.encerrar();
  apagarBanco(COPIA_PHP);
  apagarBanco(COPIA_NODE);
});

interface LinhaFila {
  id: number;
  status: string;
  attempts: number;
  error_code: string | null;
  last_error: string | null;
  delivery: string | null;
  reservado: number;
  enviado: number;
}

async function linhas(b: Banco): Promise<LinhaFila[]> {
  const r = await b.db.execute(sql`
    SELECT id, status, attempts, error_code, last_error, delivery,
           reserved_by IS NOT NULL AS reservado, sent_at IS NOT NULL AS enviado
      FROM mail_queue ORDER BY id`);
  return (r as unknown as [LinhaFila[]])[0].map((l) => ({
    ...l,
    id: Number(l.id),
    attempts: Number(l.attempts),
    reservado: Number(l.reservado),
    enviado: Number(l.enviado),
  }));
}

/** As linhas semeadas: o mesmo estado nas duas cópias. */
async function semear(): Promise<void> {
  await base.db.execute(sql`DELETE FROM mail_queue`);
  const inserir = (para: string, extra: string) =>
    base.db.execute(
      sql.raw(`INSERT INTO mail_queue (to_email, to_name, subject, body_html, module, status, attempts, reserved_by, reserved_at, is_test)
               VALUES ('${para}', 'Pessoa Fictícia', 'Assunto fictício ${para}', '<p>Corpo fictício para ${para}</p>', 'core', ${extra})`),
    );
  await inserir('aceita.1@example.com', `'pending', 0, NULL, NULL, 0`);
  await inserir('recusa.1@example.com', `'pending', 0, NULL, NULL, 0`);
  await inserir('recusa.2@example.com', `'pending', 1, NULL, NULL, 0`);
  await inserir('recusa.3@example.com', `'pending', 2, NULL, NULL, 0`);
  await inserir('aceita.2@example.com', `'pending', 2, NULL, NULL, 0`);
  await inserir('aceita.3@example.com', `'pending', 0, 'abcdefabcdefabcd', NOW() - INTERVAL 5 MINUTE, 0`);
  await inserir('aceita.4@example.com', `'pending', 0, 'abcdefabcdefabcd', NOW() - INTERVAL 11 MINUTE, 0`);
  await inserir('aceita.5@example.com', `'pending', 3, NULL, NULL, 0`);
  await inserir('aceita.6@example.com', `'failed', 3, NULL, NULL, 0`);
  await inserir('aceita.7@example.com', `'sent', 1, NULL, NULL, 0`);
  await inserir('temporario.1@example.com', `'pending', 0, NULL, NULL, 0`);
  await inserir('some.1@example.com', `'pending', 0, NULL, NULL, 0`);
  await inserir('aceita.8@example.com', `'pending', 0, NULL, NULL, 1`);
}

const POR_DESTINATARIO: Roteiro['porDestinatario'] = (e) =>
  e.startsWith('recusa.')
    ? `550 5.1.1 <${e}>: Recipient address rejected`
    : e.startsWith('temporario.')
      ? '450 4.2.0 caixa ocupada, tente depois'
      : e.startsWith('some.')
        ? 'derrubar'
        : undefined;

async function configurar(porta: number, extra: Record<string, string> = {}): Promise<void> {
  await definirSettings(base.db, {
    'mail.enabled': '1',
    'mail.host': '127.0.0.1',
    'mail.port': String(porta),
    'mail.encryption': '',
    'mail.user': '',
    'mail.from': 'portal@example.com',
    'mail.from_name': 'Portal Fictício',
    'mail.reply_to': '',
    'mail.ehlo': 'teste.example.com',
    'mail.timeout': '3',
    'mail.fallback_mail': '0',
    'mail.pass': '',
    ...extra,
  });
}

/** O mesmo estado em duas cópias; o PHP processa numa, o Node na outra, com o mesmo SMTP de teste. */
async function rodarNasDuas(
  roteiro: Roteiro,
  limite: number,
  settings: Record<string, string> = {},
  argumentosPhp: string[] = [],
  semeadura: () => Promise<void> = semear,
) {
  const servidor = await SmtpFalso.iniciar(roteiro);
  try {
    await semeadura();
    await configurar(servidor.porta, settings);
    copiarBanco(COPIA_PHP);
    copiarBanco(COPIA_NODE);
    const [php] = await consultarNucleoPhpAssincrono<{
      sent: number;
      failed: number;
      retried: number;
      held: number;
    }>([{ tipo: 'processarFila', limite }], { banco: COPIA_PHP, argumentos: argumentosPhp });
    const mensagensPhp = servidor.mensagens.map((m) => m.para);
    servidor.limpar();
    const node = bancoDaCopia(COPIA_NODE);
    copias.push(node);
    const r = await processarFila(node.db, config, limite);
    const mensagensNode = servidor.mensagens.map((m) => m.para);
    const doPhp = bancoDaCopia(COPIA_PHP);
    copias.push(doPhp);
    return {
      php: { enviados: php!.sent, falhas: php!.failed, reagendados: php!.retried, retidos: php!.held },
      node: r,
      linhasPhp: await linhas(doPhp),
      linhasNode: await linhas(node),
      mensagensPhp,
      mensagensNode,
    };
  } finally {
    await servidor.parar();
  }
}

describe('processar a fila: o mesmo banco e o mesmo SMTP para o PHP e para o Node (NC31)', () => {
  it('entrega, recusa (3 tentativas), temporária, queda, reserva viva e vencida, limite', async () => {
    const r = await rodarNasDuas({ porDestinatario: POR_DESTINATARIO }, 300);
    expect(r.node).toEqual(r.php);
    expect(r.linhasNode).toEqual(r.linhasPhp);
    expect(r.mensagensNode).toEqual(r.mensagensPhp);
    // Conferência do próprio cenário: há de tudo um pouco.
    expect(r.node.enviados).toBeGreaterThan(0);
    expect(r.node.falhas).toBe(1);
    expect(r.node.reagendados).toBeGreaterThan(0);
    // reservada há 5 min fica de fora; há 11 min entra; attempts 3 nunca entra
    const porEmail = new Map(r.linhasNode.map((l) => [l.id, l]));
    expect([...porEmail.values()].filter((l) => l.reservado === 1)).toHaveLength(1);
  }, 60_000);

  it('limite menor que a fila: as mesmas linhas reservadas e o resto intacto', async () => {
    const r = await rodarNasDuas({ porDestinatario: POR_DESTINATARIO }, 3);
    expect(r.node).toEqual(r.php);
    expect(r.linhasNode).toEqual(r.linhasPhp);
    expect(r.mensagensNode).toEqual(r.mensagensPhp);
  }, 60_000);

  it('falha de configuração (AUTH recusado): retida, sem gastar tentativa', async () => {
    const r = await rodarNasDuas(
      { auth: 'LOGIN', respostas: { senha: '535 5.7.8 credenciais recusadas' } },
      300,
      { 'mail.user': 'usuario-smtp', 'mail.pass': cifrarSegredo('senha-ficticia', APP_KEY_TESTE) },
    );
    expect(r.node).toEqual(r.php);
    expect(r.linhasNode).toEqual(r.linhasPhp);
    expect(r.node.retidos).toBeGreaterThan(0);
    expect(r.node.enviados + r.node.falhas + r.node.reagendados).toBe(0);
  }, 60_000);

  it('XN7 (fid1-01): fallback_mail=1 com servidor e sem MTA, o PHP retém tudo como FUNCAO_MAIL; o Node grava o código real', async () => {
    // O VPS: o unificar-cron.service roda com NoNewPrivileges e sem MTA — a mail() do PHP falha.
    const semMta = ['-d', 'sendmail_path=/bin/false'];
    const r = await rodarNasDuas(
      { porDestinatario: POR_DESTINATARIO },
      300,
      { 'mail.fallback_mail': '1' },
      semMta,
    );
    const recusaPhp = r.linhasPhp.find(
      (l) => l.id === r.linhasNode.find((n) => n.error_code === 'DESTINATARIO_RECUSADO')?.id,
    );
    // PHP: toda falha do SMTP (550, 450, queda) vira "retida", sem gastar tentativa e sem o código real.
    expect(r.php.reagendados + r.php.falhas).toBe(0);
    expect(r.php.retidos).toBeGreaterThan(0);
    expect(recusaPhp).toMatchObject({ status: 'pending', error_code: 'FUNCAO_MAIL' });
    // Node: o mesmo do PHP no padrão "auto" — o código real, uma tentativa por rodada, failed na 3ª.
    expect(r.node.retidos).toBe(0);
    expect(r.node.falhas).toBe(1);
    expect(r.node.reagendados).toBeGreaterThan(0);
    // O que o servidor aceitou é o mesmo nos dois.
    expect(r.mensagensNode).toEqual(r.mensagensPhp);
    // Controle: com "auto" (o padrão) e o mesmo PHP sem MTA, os dois lados são iguais.
    const auto = await rodarNasDuas(
      { porDestinatario: POR_DESTINATARIO },
      300,
      { 'mail.fallback_mail': 'auto' },
      semMta,
    );
    expect(auto.node).toEqual(auto.php);
    expect(auto.linhasNode).toEqual(auto.linhasPhp);
  }, 120_000);

  it('envio desligado: retidas com DESABILITADO', async () => {
    const r = await rodarNasDuas({}, 300, { 'mail.enabled': '0' });
    expect(r.node).toEqual(r.php);
    expect(r.linhasNode).toEqual(r.linhasPhp);
  }, 60_000);

  it('XN31: a marca da espera (reserved_at com reserved_by nulo) segura a linha 10 min no PHP e 60 min no Node', async () => {
    // O que o Node deixa na fila: a marca da última tentativa que falhou (há 5, 30 e 61 min) e a
    // reserva de uma linha que derrubou a tarefa (a tentativa já contada, há 11 min).
    const comMarcas = async () => {
      await base.db.execute(sql`DELETE FROM mail_queue`);
      const inserir = (para: string, tentativas: number, bilhete: string | null, haMinutos: number) =>
        base.db.execute(
          sql`INSERT INTO mail_queue (to_email, subject, body_html, module, status, attempts, reserved_by, reserved_at, error_code)
              VALUES (${para}, 'Assunto fictício', '<p>Corpo fictício</p>', 'core', 'pending', ${tentativas}, ${bilhete},
                      NOW() - INTERVAL ${haMinutos} MINUTE, 'CONEXAO')`,
        );
      await inserir('espera5.1@example.com', 1, null, 5);
      await inserir('espera30.1@example.com', 1, null, 30);
      await inserir('espera61.2@example.com', 2, null, 61);
      await inserir('caiu11.1@example.com', 1, 'bilhete-linha-0001', 11);
      await base.db.execute(
        sql.raw(
          `INSERT INTO mail_queue (to_email, subject, body_html, module) VALUES ('nova.0@example.com', 'Assunto fictício', '<p>Corpo fictício</p>', 'core')`,
        ),
      );
    };
    const r = await rodarNasDuas({}, 300, {}, [], comMarcas);
    // PHP: tudo o que tem reserved_at de 10 min ou mais (a marca de 30 e 61 min e a reserva de 11), e a nova.
    expect(r.mensagensPhp).toEqual([
      'espera30.1@example.com',
      'espera61.2@example.com',
      'caiu11.1@example.com',
      'nova.0@example.com',
    ]);
    // Node: só a que passou da espera e a nova; a de 30 min e a que caiu há 11 ainda esperam.
    expect(r.mensagensNode).toEqual(['espera61.2@example.com', 'nova.0@example.com']);
    expect(r.php).toEqual({ enviados: 4, falhas: 0, reagendados: 0, retidos: 0 });
    expect(r.node).toEqual({ enviados: 2, falhas: 0, reagendados: 0, retidos: 0 });
    // As que os dois mandaram ficam iguais, com os mesmos attempts; nenhuma marca sobra nelas.
    const doNode = new Map(r.linhasNode.map((l) => [l.id, l]));
    const enviadasNode = r.linhasNode.filter((l) => l.status === 'sent');
    expect(enviadasNode.map((l) => l.attempts)).toEqual([3, 1]);
    for (const l of enviadasNode) expect(r.linhasPhp.find((p) => p.id === l.id)).toEqual(l);
    // A de 30 min e a que caiu seguem pendentes no Node, como estavam.
    expect(r.linhasPhp.filter((l) => doNode.get(l.id)?.status === 'pending').map((l) => l.status)).toEqual([
      'pending',
      'sent',
      'sent',
    ]);
  }, 60_000);
});

describe('enfileirar, estatística e reenfileirar (NC30, NC32)', () => {
  it('enfileirar, em lote e a de teste: as mesmas linhas', async () => {
    await base.db.execute(sql`DELETE FROM mail_queue`);
    const longo = 'Ç'.repeat(260);
    const lote = [
      'a@example.com',
      'A@EXAMPLE.COM ',
      ' b@example.com',
      '',
      'invalido',
      { email: 'c@example.com', name: 'Pessoa C' },
    ];
    consultarNucleoPhp([
      {
        tipo: 'enfileirar',
        para: ' pessoa@example.com ',
        assunto: longo,
        html: '<p>x</p>',
        modulo: 'rh',
        refTipo: 'aviso',
        refId: 7,
        nomePara: 'Pessoa',
      },
      { tipo: 'enfileirar', para: 'invalido@', assunto: 'x', html: 'x', modulo: 'rh' },
      {
        tipo: 'enfileirarVarios',
        destinatarios: lote,
        assunto: 'Lote',
        html: '<p>l</p>',
        modulo: 'documentos',
      },
      { tipo: 'enfileirarTeste', para: 'teste@example.com', assunto: 'Teste', html: '<p>t</p>' },
    ]);
    const doPhp = await base.db.execute(
      sql`SELECT to_email, to_name, subject, body_html, module, ref_type, ref_id, status, attempts, is_test FROM mail_queue ORDER BY id`,
    );
    await base.db.execute(sql`DELETE FROM mail_queue`);
    expect(
      await enfileirar(base.db, {
        para: ' pessoa@example.com ',
        assunto: longo,
        html: '<p>x</p>',
        modulo: 'rh',
        refTipo: 'aviso',
        refId: 7,
        nomePara: 'Pessoa',
      }),
    ).toBeGreaterThan(0);
    expect(await enfileirar(base.db, { para: 'invalido@', assunto: 'x', html: 'x', modulo: 'rh' })).toBe(0);
    expect(
      await enfileirarVarios(
        base.db,
        lote.map((d) => (typeof d === 'string' ? d : { email: d.email, nome: d.name })),
        { assunto: 'Lote', html: '<p>l</p>', modulo: 'documentos' },
      ),
    ).toBe(3);
    await enfileirarTeste(base.db, 'teste@example.com', 'Teste', '<p>t</p>');
    const doNode = await base.db.execute(
      sql`SELECT to_email, to_name, subject, body_html, module, ref_type, ref_id, status, attempts, is_test FROM mail_queue ORDER BY id`,
    );
    expect((doNode as unknown as [unknown[]])[0]).toEqual((doPhp as unknown as [unknown[]])[0]);
  });

  it('estatística igual, fora as "retidas" (PDN4: só falha de configuração conta)', async () => {
    await semear();
    await base.db.execute(
      sql`UPDATE mail_queue SET error_code = 'DESTINATARIO_RECUSADO' WHERE to_email = 'recusa.2@example.com'`,
    );
    await base.db.execute(
      sql`UPDATE mail_queue SET error_code = 'AUTENTICACAO' WHERE to_email = 'aceita.1@example.com'`,
    );
    const [php] = consultarNucleoPhp<{ pending: number; sent: number; failed: number; held: number }>([
      { tipo: 'estatisticaFila' },
    ]);
    const e = await estatisticaDaFila(base.db);
    expect({ pendentes: e.pendentes, enviados: e.enviados, falhas: e.falhas }).toEqual({
      pendentes: php!.pending,
      enviados: php!.sent,
      falhas: php!.failed,
    });
    expect(php!.held).toBe(2);
    expect(e.retidos).toBe(1);
  });

  it('reenfileirar falhas: as mesmas linhas', async () => {
    await semear();
    copiarBanco(COPIA_PHP);
    const [n] = consultarNucleoPhp<number>([{ tipo: 'reenfileirarFalhas' }], { banco: COPIA_PHP });
    expect(await reenfileirarFalhas(base.db)).toBe(n);
    const doPhp = bancoDaCopia(COPIA_PHP);
    copias.push(doPhp);
    expect(await linhas(base)).toEqual(await linhas(doPhp));
  });
});
