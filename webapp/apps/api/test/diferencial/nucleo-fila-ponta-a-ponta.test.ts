/**
 * Ponta a ponta da FILA DE E-MAIL com o COMANDO de verdade (docs/porte-nucleo.md
 * §15.2, etapa Integrar): o que acontece com a fila no dia da virada e num
 * retorno ao PHP — o mesmo banco, a mesma mail_queue, o mesmo SMTP de teste
 * local (test/apoio/smtpFalso.ts; nunca um SMTP real).
 *
 *  1. PHP → Node. Mensagens enfileiradas pelo PHP (MailQueue::enqueue,
 *     enqueueMany e enqueueTest — as que estiverem pendentes na hora da
 *     troca), com a senha do SMTP cifrada pelo PHP (MailSecret::hide), são
 *     entregues pela tarefa `fila-email` do Node: o comando `tarefas.ts
 *     fila-email` num processo à parte, com cron.executor = node, lendo a
 *     configuração do ambiente como em produção. Comparadas com o
 *     MailQueue::process do PHP numa cópia do mesmo estado: as linhas, as
 *     mensagens que chegam ao servidor (a casca byte a byte, trocando só
 *     Date, Message-ID e a fronteira) e a conversa SMTP inteira, com o AUTH
 *     da senha decifrada.
 *  2. Node → PHP. O que o Node enfileira é a linha que o PHP gravaria (coluna
 *     a coluna, a partir do mesmo estado), e o PHP de retorno processa essas
 *     linhas — com a senha cifrada pelo Node — como o comando do Node.
 *  3. Falha temporária (450) rodada a rodada até a 3ª tentativa, a que volta
 *     a ser aceita na 2ª, e as retidas (AUTH recusado e envio desligado),
 *     sem gastar tentativa, saindo quando o problema some.
 *  4. XN31 (decisão do dono, 23/12/2026): o Node espera 60 min entre uma
 *     tentativa que falhou e a próxima — logo depois de uma falha, o comando
 *     não tenta de novo (o PHP tentaria); com a espera passada nas duas
 *     cópias, os dois lados ficam iguais rodada a rodada. E o retorno ao PHP
 *     no meio da espera: o MailQueue::process lê a marca da última tentativa
 *     (reserved_at com reserved_by nulo) como uma reserva vencida em 10 min e
 *     processa a fila que o Node deixou — sem travar, sem mandar em dobro, sem
 *     perder mensagem, e com os mesmos attempts no fim.
 *
 * Em todas: a saída do comando (o journal) e o registro da execução só com
 * números — nenhum endereço, assunto ou nome.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../src/config';
import { cifrarSegredo } from '../../src/nucleo/email/segredo';
import { enfileirar, enfileirarTeste, enfileirarVarios } from '../../src/nucleo/email/fila';
import { configDeTeste } from '../apoio/ambiente';
import {
  APP_KEY_TESTE,
  BANCO_TESTE,
  apagarBanco,
  apagarSettings,
  bancoDaCopia,
  consultarNucleoPhp,
  consultarNucleoPhpAssincrono,
  copiarBanco,
  definirSettings,
  linhaMaisLonga,
  nomeDaCopia,
  normalizarMensagemSmtp,
  passarTempoNaFila,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { SmtpFalso, type Roteiro } from '../apoio/smtpFalso';

const COPIA_PHP = nomeDaCopia('pap_php');
const COPIA_NODE = nomeDaCopia('pap_node');
const COPIA_ENF_PHP = nomeDaCopia('pap_enf_php');
const COPIA_ENF_NODE = nomeDaCopia('pap_enf_node');
const COPIA_RETORNO = nomeDaCopia('pap_ret');
const COPIAS = [COPIA_PHP, COPIA_NODE, COPIA_ENF_PHP, COPIA_ENF_NODE, COPIA_RETORNO];

/** XN31: a espera entre as tentativas e a reserva (o que o PHP enxerga da marca), em minutos. */
const ESPERA = Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos;
const RESERVA = Nucleo.FILA_EMAIL.reservaMinutos;

const USUARIO_SMTP = 'usuario-smtp-ficticio';
const SENHA_SMTP = 'senha-ficticia-ponta-a-ponta';
const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64');

let base: Banco;
let config: Config;
const abertos: Banco[] = [];

beforeAll(() => {
  base = bancoDaCopia(BANCO_TESTE);
  config = configDeTeste({ APP_KEY: APP_KEY_TESTE });
});

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  await base.db.execute(sql`DELETE FROM mail_queue`);
  await apagarSettings(base.db, 'mail.', 'tarefas.');
  await definirSettings(base.db, { 'cron.executor': null });
  await base.encerrar();
  for (const c of COPIAS) apagarBanco(c);
});

function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

// ---------------------------------------------------------------------------
// As mensagens (tudo fictício)
// ---------------------------------------------------------------------------

const PARAGRAFO_LONGO = `<p>${'Texto fictício de comunicado com acentuação — ção, ã, é. '.repeat(40)}</p>`;
const HTML = [
  '<p>Olá, este é um <strong>aviso fictício</strong> do portal.</p>',
  '.linha começando com ponto',
  '<ul><li>um</li><li>dois</li></ul>',
  '<p><a href="https://exemplo.test/caminho?a=1&amp;b=2">abrir</a></p>',
  PARAGRAFO_LONGO,
].join('\n');
const ASSUNTO = 'Aviso fictício — ção 🙂';
const ASSUNTO_LONGO = `Comunicado fictício ${'muito longo '.repeat(30)}fim`;

/** O que cada lado enfileira, na mesma ordem (o gesto de um módulo do PHP). */
type Pedido =
  | {
      tipo: 'enfileirar';
      para: string;
      assunto: string;
      html: string;
      modulo: string | null;
      refTipo?: string;
      refId?: number;
      nomePara?: string;
    }
  | {
      tipo: 'enfileirarVarios';
      destinatarios: (string | { email: string; name?: string })[];
      assunto: string;
      html: string;
      modulo: string | null;
      refTipo?: string;
      refId?: number;
    }
  | { tipo: 'enfileirarTeste'; para: string; assunto: string; html: string };

const PEDIDOS: Pedido[] = [
  {
    tipo: 'enfileirar',
    para: 'aceita.um@example.com',
    assunto: ASSUNTO,
    html: HTML,
    modulo: 'documentos',
    refTipo: 'doc_document',
    refId: 12,
    nomePara: 'Pessoa Fictícia Um',
  },
  {
    tipo: 'enfileirar',
    para: '  aceita.dois@example.com ',
    assunto: ASSUNTO_LONGO,
    html: '<p>Curto.</p>',
    modulo: null,
  },
  { tipo: 'enfileirar', para: 'invalido@', assunto: ASSUNTO, html: HTML, modulo: 'rh' },
  {
    tipo: 'enfileirarVarios',
    destinatarios: [
      { email: 'Lote.Um@example.com', name: 'Pessoa Lote' },
      'lote.um@example.com',
      '',
      ' lote.dois@example.com ',
      'temporario.um@example.com',
      'volta.um@example.com',
      'recusa.um@example.com',
    ],
    assunto: 'Comunicado fictício do lote',
    html: HTML,
    modulo: 'intranet',
    refTipo: 'comunicado',
    refId: 7,
  },
  {
    tipo: 'enfileirarTeste',
    para: 'teste.tela@example.com',
    assunto: 'Teste de envio fictício',
    html: '<p>Teste.</p>',
  },
];

async function enfileirarNoNode(b: Banco): Promise<number[]> {
  const r: number[] = [];
  for (const p of PEDIDOS) {
    if (p.tipo === 'enfileirar') {
      r.push(
        await enfileirar(b.db, {
          para: p.para,
          assunto: p.assunto,
          html: p.html,
          modulo: p.modulo,
          refTipo: p.refTipo ?? null,
          refId: p.refId ?? null,
          nomePara: p.nomePara ?? null,
        }),
      );
    } else if (p.tipo === 'enfileirarVarios') {
      r.push(
        await enfileirarVarios(
          b.db,
          p.destinatarios.map((d) => (typeof d === 'string' ? d : { email: d.email, nome: d.name ?? null })),
          {
            assunto: p.assunto,
            html: p.html,
            modulo: p.modulo,
            refTipo: p.refTipo ?? null,
            refId: p.refId ?? null,
          },
        ),
      );
    } else {
      r.push(await enfileirarTeste(b.db, p.para, p.assunto, p.html));
    }
  }
  return r;
}

function enfileirarNoPhp(banco: string): number[] {
  return consultarNucleoPhp<number>(
    PEDIDOS.map((p) => ({ ...p })),
    { banco },
  );
}

// ---------------------------------------------------------------------------
// Configuração, leitura das linhas e as rodadas
// ---------------------------------------------------------------------------

async function configurar(
  db: Banco['db'],
  porta: number,
  senhaCifrada: string,
  extra: Record<string, string> = {},
) {
  await apagarSettings(db, 'mail.', 'tarefas.');
  await definirSettings(db, {
    'mail.enabled': '1',
    'mail.host': '127.0.0.1',
    'mail.port': String(porta),
    'mail.encryption': '',
    'mail.user': USUARIO_SMTP,
    'mail.pass': senhaCifrada,
    'mail.from': 'portal@example.com',
    'mail.from_name': 'Portal Fictício',
    'mail.reply_to': 'resposta@example.com',
    'mail.ehlo': 'portal.example.com',
    'mail.timeout': '5',
    'mail.fallback_mail': '0',
    'cron.executor': 'node',
    ...extra,
  });
}

interface LinhaFila {
  id: number;
  to_email: string;
  to_name: string | null;
  subject: string;
  body_html: string;
  module: string | null;
  ref_type: string | null;
  ref_id: number | null;
  is_test: number;
  status: string;
  attempts: number;
  error_code: string | null;
  last_error: string | null;
  delivery: string | null;
  reservado: number;
  enviado: number;
}

async function linhas(b: Banco): Promise<LinhaFila[]> {
  const r = (await b.db.execute(sql`
    SELECT id, to_email, to_name, subject, body_html, module, ref_type, ref_id, is_test, status, attempts,
           error_code, last_error, delivery, reserved_by IS NOT NULL AS reservado, sent_at IS NOT NULL AS enviado
      FROM mail_queue ORDER BY id`)) as unknown as [LinhaFila[]];
  return r[0].map((l) => ({
    ...l,
    id: Number(l.id),
    ref_id: l.ref_id === null ? null : Number(l.ref_id),
    is_test: Number(l.is_test),
    attempts: Number(l.attempts),
    reservado: Number(l.reservado),
    enviado: Number(l.enviado),
  }));
}

/**
 * O que o servidor viu de uma rodada: as mensagens normalizadas (partes
 * decodificadas, Date, Message-ID e fronteira trocados), a linha mais longa
 * de cada uma como chegou e os comandos de cada conexão.
 */
function capturar(s: SmtpFalso) {
  const r = {
    mensagens: s.mensagens.map((m) => ({ ...m, dados: normalizarMensagemSmtp(m.dados) })),
    linhaMaisLonga: Math.max(0, ...s.mensagens.map((m) => linhaMaisLonga(m.dados))),
    conexoes: s.conexoes.map((c) => [...c]),
  };
  s.limpar();
  return r;
}

async function registroDaExecucao(b: Banco): Promise<Nucleo.RegistroExecucao | null> {
  const r = (await b.db.execute(
    sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('fila-email')}`,
  )) as unknown as [{ v: string }[]];
  return r[0][0] ? Nucleo.RegistroExecucao.parse(JSON.parse(r[0][0].v)) : null;
}

/** Nenhum endereço, assunto, nome ou senha na saída do comando (o journal). */
function semDadoPessoal(saida: string): void {
  expect(saida).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/);
  for (const proibido of [
    'fictício',
    'Fictícia',
    'Comunicado',
    'Pessoa',
    SENHA_SMTP,
    b64(SENHA_SMTP),
    USUARIO_SMTP,
  ]) {
    expect(saida).not.toContain(proibido);
  }
}

/** Uma rodada nas duas cópias: o PHP (MailQueue::process) numa, o comando do Node na outra. */
async function rodada(servidor: SmtpFalso, copiaPhp: string, copiaNode: string) {
  const [php] = await consultarNucleoPhpAssincrono<{
    sent: number;
    failed: number;
    retried: number;
    held: number;
  }>([{ tipo: 'processarFila', limite: 300 }], { banco: copiaPhp });
  const doPhp = capturar(servidor);
  const comando = await rodarComandoDasTarefas(['fila-email'], copiaNode);
  // O QUIT do último envio pode chegar depois do fim do processo.
  await new Promise((ok) => setTimeout(ok, 100));
  const doNode = capturar(servidor);
  semDadoPessoal(comando.saida);
  return {
    php: { enviados: php!.sent, falhas: php!.failed, reagendados: php!.retried, retidos: php!.held },
    comando,
    doPhp,
    doNode,
  };
}

/**
 * O que cada lado deixou no banco e no servidor tem de ser igual; devolve as linhas. Numa rodada
 * retida (falha de configuração), o registro diz "retida" e o Node para na primeira conversa
 * recusada (carga2-02, XN27): as outras linhas ficam retidas com o mesmo código e erro, sem conversa.
 */
async function conferirRodada(
  r: Awaited<ReturnType<typeof rodada>>,
  bPhp: Banco,
  bNode: Banco,
  retida = false,
) {
  expect(r.comando.codigo, r.comando.saida).toBe(0);
  const registro = await registroDaExecucao(bNode);
  expect(registro?.situacao).toBe(retida ? 'retida' : 'ok');
  // Os números do PHP; e, novo (XN31, ver1-carga-02), as que ficaram esperando a próxima tentativa
  // no Node — as marcas da rodada (o PHP não deixa marca).
  const { esperando, ...doProcessamento } = registro?.contagens ?? {};
  expect(doProcessamento).toEqual(r.php);
  expect(esperando).toBe(await comMarca(bNode));
  expect(r.comando.saida).toContain(
    `fila-email: ${r.php.enviados} enviado(s), ${r.php.falhas} falha(s), ${r.php.reagendados} reagendado(s), ${r.php.retidos} retida(s)`,
  );
  const lPhp = await linhas(bPhp);
  const lNode = await linhas(bNode);
  expect(lNode).toEqual(lPhp);
  expect(r.doNode.mensagens).toEqual(r.doPhp.mensagens);
  expect(r.doNode.conexoes).toEqual(retida ? r.doPhp.conexoes.slice(0, 1) : r.doPhp.conexoes);
  if (retida) expect(r.comando.saida).toContain(Nucleo.MENSAGENS_NUCLEO.filaRetida);
  // PDN11: nenhuma linha do Node passa do limite do SMTP (998 bytes); o PHP passa em toda mensagem com casca.
  expect(r.doNode.linhaMaisLonga).toBeLessThanOrEqual(998);
  if (r.doPhp.mensagens.length > 0) expect(r.doPhp.linhaMaisLonga).toBeGreaterThan(998);
  return lNode;
}

const RECUSAS: Roteiro['porDestinatario'] = (e) =>
  e.startsWith('recusa.')
    ? `550 5.1.1 <${e}>: Recipient address rejected`
    : e.startsWith('temporario.') || e.startsWith('volta.')
      ? '451 4.3.0 caixa ocupada, tente depois'
      : undefined;
const RECUSAS_2: Roteiro['porDestinatario'] = (e) => (e.startsWith('volta.') ? undefined : RECUSAS(e));

// ---------------------------------------------------------------------------

describe('PHP → Node: o que o PHP deixou na fila, o comando do Node entrega (dia da virada)', () => {
  it('as mesmas linhas, a mesma casca e o mesmo AUTH com a senha cifrada pelo PHP; temporária até a 3ª tentativa', async () => {
    const servidor = await SmtpFalso.iniciar({ porDestinatario: RECUSAS });
    try {
      await base.db.execute(sql`DELETE FROM mail_queue`);
      const ids = enfileirarNoPhp(BANCO_TESTE);
      expect(ids[2]).toBe(0); // endereço inválido: nada gravado
      expect(ids[3]).toBe(5); // o lote sem vazio e sem repetido
      // A senha guardada pela tela do PHP (MailSecret::hide, chave app.key).
      const [cifradas] = consultarNucleoPhp<string[]>([{ tipo: 'cifrar', valores: [SENHA_SMTP] }]);
      expect(cifradas![0]).toMatch(/^v1:/);
      await configurar(base.db, servidor.porta, cifradas![0]!);
      copiarBanco(COPIA_PHP);
      copiarBanco(COPIA_NODE);
      const bPhp = abrir(COPIA_PHP);
      const bNode = abrir(COPIA_NODE);

      // 1ª rodada: entrega, recusa (1ª tentativa), temporárias.
      const r1 = await rodada(servidor, COPIA_PHP, COPIA_NODE);
      const l1 = await conferirRodada(r1, bPhp, bNode);
      expect(r1.php).toEqual({ enviados: 5, falhas: 0, reagendados: 3, retidos: 0 });
      // A senha decifrada pelo Node é a que o PHP cifrou: o AUTH LOGIN leva o mesmo base64.
      for (const c of r1.doNode.conexoes) {
        expect(c.slice(1, 4)).toEqual(['AUTH LOGIN', b64(USUARIO_SMTP), b64(SENHA_SMTP)]);
      }
      // A casca chegou (o corpo enfileirado vai sem ela; é aplicada na hora do envio).
      const umaMensagem = r1.doNode.mensagens.find((m) => m.para === 'aceita.um@example.com');
      expect(umaMensagem?.dados).toContain('<!DOCTYPE html>');
      expect(umaMensagem?.dados).toContain('Esta é uma mensagem automática do portal.');
      expect(umaMensagem?.dados).toContain(PARAGRAFO_LONGO);
      expect(l1.find((l) => l.to_email === 'aceita.um@example.com')?.body_html).toBe(HTML);

      // XN31: logo depois, o comando do Node não tenta de novo as que falharam (nem conversa com o
      // servidor); o MailQueue::process do PHP tentaria. A marca é o reserved_at com reserved_by nulo.
      servidor.trocar({ porDestinatario: RECUSAS_2 });
      const cedo = await rodarComandoDasTarefas(['fila-email'], COPIA_NODE);
      semDadoPessoal(cedo.saida);
      expect(cedo.saida).toContain('fila-email: 0 enviado(s), 0 falha(s), 0 reagendado(s), 0 retida(s)');
      // ver1-carga-02: e diz por que não fez nada — as 3 esperam a próxima tentativa.
      expect(cedo.saida).toContain(
        `fila-email: 3 esperando a próxima tentativa (${ESPERA} min entre as tentativas)`,
      );
      expect(capturar(servidor).conexoes).toEqual([]);
      expect(await linhas(bNode)).toEqual(l1);
      // Passada a espera nas duas cópias (no PHP não muda nada: ele não deixa marca), os dois lados
      // fazem o mesmo em cada rodada.
      const passarAEspera = async () => {
        for (const b of [bPhp, bNode]) await passarTempoNaFila(b.db, ESPERA + 1);
      };
      await passarAEspera();

      // 2ª rodada: a "volta" é aceita; temporária e recusa gastam a 2ª.
      const r2 = await rodada(servidor, COPIA_PHP, COPIA_NODE);
      await conferirRodada(r2, bPhp, bNode);
      expect(r2.php).toEqual({ enviados: 1, falhas: 0, reagendados: 2, retidos: 0 });

      // 3ª rodada: temporária e recusa viram falha.
      await passarAEspera();
      const r3 = await rodada(servidor, COPIA_PHP, COPIA_NODE);
      const l3 = await conferirRodada(r3, bPhp, bNode);
      expect(r3.php).toEqual({ enviados: 0, falhas: 2, reagendados: 0, retidos: 0 });
      expect(
        l3.filter((l) => l.status === 'failed').map((l) => [l.to_email, l.attempts, l.error_code]),
      ).toEqual([
        ['temporario.um@example.com', 3, 'DESTINATARIO_RECUSADO'],
        ['recusa.um@example.com', 3, 'DESTINATARIO_RECUSADO'],
      ]);
      expect(l3.find((l) => l.to_email === 'volta.um@example.com')).toMatchObject({
        status: 'sent',
        attempts: 2,
      });

      // 4ª rodada: nada mais a fazer — nenhuma conexão.
      await passarAEspera();
      const r4 = await rodada(servidor, COPIA_PHP, COPIA_NODE);
      await conferirRodada(r4, bPhp, bNode);
      expect(r4.doNode.conexoes).toEqual([]);
    } finally {
      await servidor.parar();
    }
  }, 120_000);

  it('retida: AUTH recusado e envio desligado não gastam tentativa; saem quando o problema some', async () => {
    const servidor = await SmtpFalso.iniciar({ respostas: { senha: '535 5.7.8 credenciais recusadas' } });
    try {
      await base.db.execute(sql`DELETE FROM mail_queue`);
      enfileirarNoPhp(BANCO_TESTE);
      const [cifradas] = consultarNucleoPhp<string[]>([{ tipo: 'cifrar', valores: [SENHA_SMTP] }]);
      await configurar(base.db, servidor.porta, cifradas![0]!);
      copiarBanco(COPIA_PHP);
      copiarBanco(COPIA_NODE);
      const bPhp = abrir(COPIA_PHP);
      const bNode = abrir(COPIA_NODE);

      const r1 = await rodada(servidor, COPIA_PHP, COPIA_NODE);
      const l1 = await conferirRodada(r1, bPhp, bNode, true);
      expect(r1.php).toEqual({ enviados: 0, falhas: 0, reagendados: 0, retidos: 8 });
      // carga2-02: o PHP faz um AUTH recusado por linha; o Node, um só na rodada.
      expect(r1.doPhp.conexoes).toHaveLength(8);
      expect(r1.doNode.conexoes).toHaveLength(1);
      expect(
        l1.every((l) => l.status === 'pending' && l.attempts === 0 && l.error_code === 'AUTENTICACAO'),
      ).toBe(true);

      // Envio desligado pela tela: retida com outro código, ainda sem gastar tentativa.
      for (const b of [bPhp, bNode]) await definirSettings(b.db, { 'mail.enabled': '0' });
      const r2 = await rodada(servidor, COPIA_PHP, COPIA_NODE);
      const l2 = await conferirRodada(r2, bPhp, bNode, true);
      expect(r2.doNode.conexoes).toEqual([]);
      expect(l2.every((l) => l.attempts === 0 && l.error_code === 'DESABILITADO')).toBe(true);

      // Religado e com a senha aceita: tudo sai na rodada seguinte, na 1ª tentativa.
      for (const b of [bPhp, bNode]) await definirSettings(b.db, { 'mail.enabled': '1' });
      servidor.trocar({});
      const r3 = await rodada(servidor, COPIA_PHP, COPIA_NODE);
      const l3 = await conferirRodada(r3, bPhp, bNode);
      expect(r3.php).toEqual({ enviados: 8, falhas: 0, reagendados: 0, retidos: 0 });
      expect(l3.every((l) => l.status === 'sent' && l.attempts === 1 && l.error_code === null)).toBe(true);
    } finally {
      await servidor.parar();
    }
  }, 180_000);
});

describe('Node → PHP: o que o Node enfileira, o PHP de retorno processa igual', () => {
  it('a mesma linha coluna a coluna; o PHP entrega com a senha cifrada pelo Node como o comando do Node', async () => {
    const servidor = await SmtpFalso.iniciar({ porDestinatario: RECUSAS });
    try {
      await base.db.execute(sql`DELETE FROM mail_queue`);
      await apagarSettings(base.db, 'mail.', 'tarefas.');
      // O mesmo estado (inclusive o AUTO_INCREMENT): um lado enfileira pelo PHP, o outro pelo Node.
      copiarBanco(COPIA_ENF_PHP);
      copiarBanco(COPIA_ENF_NODE);
      const idsPhp = enfileirarNoPhp(COPIA_ENF_PHP);
      const bEnfNode = abrir(COPIA_ENF_NODE);
      const idsNode = await enfileirarNoNode(bEnfNode);
      expect(idsNode).toEqual(idsPhp);
      const bEnfPhp = abrir(COPIA_ENF_PHP);
      const linhasEnfPhp = await linhas(bEnfPhp);
      expect(await linhas(bEnfNode)).toEqual(linhasEnfPhp);
      expect(linhasEnfPhp).toHaveLength(8);

      // A senha guardada pelo Node (a tela de e-mail da etapa 3 grava assim).
      await configurar(bEnfNode.db, servidor.porta, cifrarSegredo(SENHA_SMTP, config.APP_KEY));
      copiarBanco(COPIA_PHP, COPIA_ENF_NODE);
      copiarBanco(COPIA_NODE, COPIA_ENF_NODE);
      const bPhp = abrir(COPIA_PHP);
      const bNode = abrir(COPIA_NODE);
      const r = await rodada(servidor, COPIA_PHP, COPIA_NODE);
      await conferirRodada(r, bPhp, bNode);
      expect(r.php).toEqual({ enviados: 5, falhas: 0, reagendados: 3, retidos: 0 });
      // O PHP decifrou a senha que o Node cifrou.
      for (const c of r.doPhp.conexoes) {
        expect(c.slice(1, 4)).toEqual(['AUTH LOGIN', b64(USUARIO_SMTP), b64(SENHA_SMTP)]);
      }
    } finally {
      await servidor.parar();
    }
  }, 120_000);
});

/** As pendentes com a marca da espera (XN31): reserved_at preenchido e reserved_by nulo. */
async function comMarca(b: Banco): Promise<number> {
  const r = (await b.db.execute(
    sql`SELECT COUNT(*) AS n FROM mail_queue WHERE status = 'pending' AND reserved_by IS NULL AND reserved_at IS NOT NULL`,
  )) as unknown as [{ n: number }[]];
  return Number(r[0][0]!.n);
}

type ResultadoPhp = { sent: number; failed: number; retried: number; held: number };

describe('XN31: retorno ao PHP no meio da espera — o PHP processa a fila que o Node deixou', () => {
  it('a marca da última tentativa vale para o PHP como reserva vencida em 10 min: nada trava, nada sai em dobro, nada se perde, os mesmos attempts', async () => {
    const servidor = await SmtpFalso.iniciar({ porDestinatario: RECUSAS });
    try {
      await base.db.execute(sql`DELETE FROM mail_queue`);
      enfileirarNoPhp(BANCO_TESTE);
      const [cifradas] = consultarNucleoPhp<string[]>([{ tipo: 'cifrar', valores: [SENHA_SMTP] }]);
      await configurar(base.db, servidor.porta, cifradas![0]!);
      copiarBanco(COPIA_NODE);
      const bNode = abrir(COPIA_NODE);

      // 1ª rodada no Node: 5 entregues e 3 que falharam, cada uma com a marca da espera.
      const r1 = await rodarComandoDasTarefas(['fila-email'], COPIA_NODE);
      semDadoPessoal(r1.saida);
      expect(r1.saida).toContain('fila-email: 5 enviado(s), 0 falha(s), 3 reagendado(s), 0 retida(s)');
      expect(capturar(servidor).mensagens).toHaveLength(5);
      expect(await comMarca(bNode)).toBe(3);

      // Retorno: o PHP passa a processar uma cópia do banco no estado que o Node deixou.
      copiarBanco(COPIA_RETORNO, COPIA_NODE);
      const bRet = abrir(COPIA_RETORNO);
      servidor.trocar({ porDestinatario: RECUSAS_2 });
      const processarNoPhp = async () =>
        (
          await consultarNucleoPhpAssincrono<ResultadoPhp>([{ tipo: 'processarFila', limite: 300 }], {
            banco: COPIA_RETORNO,
          })
        )[0]!;

      // Dentro de 10 min da falha, o PHP lê a marca como uma reserva viva e não pega a linha.
      expect(await processarNoPhp()).toEqual({ sent: 0, failed: 0, retried: 0, held: 0 });
      expect(capturar(servidor).conexoes).toEqual([]);
      // 11 min depois, processa as três como sempre: a "volta" sai, temporária e recusa gastam a 2ª.
      await passarTempoNaFila(bRet.db, RESERVA + 1);
      expect(await processarNoPhp()).toEqual({ sent: 1, failed: 0, retried: 2, held: 0 });
      const doPhp2 = capturar(servidor);

      // O Node, 11 min depois da falha, ainda espera; 61 min depois, faz o mesmo que o PHP fez.
      await passarTempoNaFila(bNode.db, RESERVA + 1);
      const cedo = await rodarComandoDasTarefas(['fila-email'], COPIA_NODE);
      expect(cedo.saida).toContain('fila-email: 0 enviado(s), 0 falha(s), 0 reagendado(s), 0 retida(s)');
      expect(capturar(servidor).conexoes).toEqual([]);
      await passarTempoNaFila(bNode.db, ESPERA - RESERVA);
      const r2 = await rodarComandoDasTarefas(['fila-email'], COPIA_NODE);
      semDadoPessoal(r2.saida);
      expect(r2.saida).toContain('fila-email: 1 enviado(s), 0 falha(s), 2 reagendado(s), 0 retida(s)');
      const doNode2 = capturar(servidor);
      expect(doNode2.mensagens).toEqual(doPhp2.mensagens);
      expect(doNode2.conexoes).toEqual(doPhp2.conexoes);
      expect(await linhas(bNode)).toEqual(await linhas(bRet));

      // 3ª tentativa: o PHP não espera (na produção, o cron dele é de hora em hora); o Node, depois da
      // espera. As mesmas falhas definitivas, com os mesmos attempts.
      expect(await processarNoPhp()).toEqual({ sent: 0, failed: 2, retried: 0, held: 0 });
      capturar(servidor);
      await passarTempoNaFila(bNode.db, ESPERA + 1);
      const r3 = await rodarComandoDasTarefas(['fila-email'], COPIA_NODE);
      expect(r3.saida).toContain('fila-email: 0 enviado(s), 2 falha(s), 0 reagendado(s), 0 retida(s)');
      const fim = await linhas(bNode);
      expect(fim).toEqual(await linhas(bRet));

      // Nada se perdeu nem ficou preso: cada linha terminou entregue ou em falha definitiva, sem reserva.
      expect(fim).toHaveLength(8);
      expect(fim.every((l) => (l.status === 'sent' || l.status === 'failed') && l.reservado === 0)).toBe(
        true,
      );
      expect(await comMarca(bRet)).toBe(0);
      expect(
        fim
          .filter((l) => l.status !== 'sent' || l.attempts > 1)
          .map((l) => [l.to_email, l.status, l.attempts]),
      ).toEqual([
        ['temporario.um@example.com', 'failed', 3],
        ['volta.um@example.com', 'sent', 2],
        ['recusa.um@example.com', 'failed', 3],
      ]);
    } finally {
      await servidor.parar();
    }
  }, 180_000);
});
