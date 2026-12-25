/**
 * U6 das correções urgentes da migração total (docs/correcoes-legado.md):
 * a rotina de vencimento de Documentos (modules/documentos/cron/
 * check_expiring.php) contra o PHP de verdade (`php cron.php
 * --module=documentos`), numa CÓPIA do banco de testes.
 *
 * O defeito (PDI4 da etapa 2, reproduzido em 22/12/2026): o título da
 * notificação é "Documento vence em N dias: " + o título do documento, e a
 * coluna notifications.title tem 190 caracteres. Com um documento de mais de
 * ~162 caracteres, o INSERT dava "Data too long for column 'title'" (modo
 * estrito) e a rotina PARAVA: nenhum documento depois dele recebia aviso nem
 * e-mail, de hora em hora, e o cron.php saía com 0.
 *
 * Aqui:
 *  - cinco documentos vencendo (171 caracteres; emoji de 4 bytes logo antes
 *    do corte e logo depois; 250 caracteres com quebra de linha; um curto):
 *    todos são avisados, o título cabe nos 190 e sai IGUAL ao do app novo
 *    (tituloDaNotificacao da etapa 2, copiada abaixo), a mensagem guarda o
 *    título inteiro e o marcador [doc_id=N], o e-mail sai com o assunto do
 *    mesmo título e nenhuma linha de cabeçalho passa de 998 bytes;
 *  - a segunda rodada do mesmo dia não repete nenhum aviso;
 *  - "VENCIDO: " (segunda-feira, libfaketime) com título de 250 caracteres;
 *  - uma falha num documento (gatilho no banco) não impede os outros, sai na
 *    saída e no logs/cron_error.log só com ids e o código do erro, chega ao
 *    cron.php como falha do módulo, e o aviso volta na rodada seguinte;
 *  - a gravação central (Core\Notifications::add) não estoura mais nenhuma
 *    coluna e grava igual o que já cabia.
 *
 * Tudo fictício (prefixo u6venc_, e-mails @example.com, SMTP falso só em
 * 127.0.0.1); a cópia do banco e a pasta temporária são apagadas no fim, e
 * o logs/cron_error.log do módulo volta ao tamanho de antes.
 */
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import {
  apagarBanco,
  bancoDaCopia,
  consultarNucleoPhp,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';

const P = 'u6venc_';
const COPIA = nomeDaCopia('u6tl');
const ORIGEM = 'http://localhost:5173';
const LOG_DO_MODULO = join(RAIZ, 'modules/documentos/logs/cron_error.log');
const NOME_DO_SISTEMA = 'Gestão Documental';

let pasta = '';
let configPhp = '';
let smtp: SmtpFalso;
let banco: Banco;
let logAntes: number | null = null;
const pessoas: Record<'ana' | 'bruno', number> = { ana: 0, bruno: 0 };
const docs: Record<string, number> = {};
const titulos: Record<string, string> = {};

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}

/**
 * O título da notificação pela régua do app novo: cópia fiel de
 * tituloDaNotificacao (webapp/apps/api/src/modulos/documentos/indicadores/
 * vencimentos.ts, etapa 2 da migração; XI11). O PHP corrigido tem de gravar
 * exatamente isto.
 */
function tituloDoApp(prefixo: string, titulo: string): string {
  const limpo = titulo.replace(/[\r\n\0]/g, ' ');
  const inteiro = `${prefixo}${limpo}`;
  if (inteiro.length <= 190) return inteiro;
  const sobra = 190 - prefixo.length - 1;
  let cortado = '';
  for (const c of Array.from(limpo)) {
    if (cortado.length + c.length > sobra) break;
    cortado += c;
  }
  return `${prefixo}${cortado}…`;
}

/** Caracteres de verdade (pontos de código), como o VARCHAR do MariaDB conta. */
const caracteres = (s: string) => Array.from(s).length;

/**
 * `php cron.php --module=<módulo>` (Documentos, por padrão) sem bloquear o SMTP
 * de teste (que roda neste processo). `opcoesPhp` vai antes do script (-d …).
 */
function rodarCron(
  agora?: Date,
  modulo = 'documentos',
  opcoesPhp: string[] = [],
): Promise<{ codigo: number | null; saida: string }> {
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    UNIFICAR_CONFIG: configPhp,
    UNIFICAR_DB_NAME: COPIA,
  };
  if (agora) {
    Object.assign(env, {
      LD_PRELOAD: libfaketime(),
      TZ: 'UTC',
      FAKETIME: `@${agora.toISOString().slice(0, 19).replace('T', ' ')}`,
      FAKETIME_DONT_FAKE_MONOTONIC: '1',
    });
  }
  return new Promise((ok, falha) => {
    const filho = spawn(
      process.env.PHP_BIN ?? 'php',
      [...opcoesPhp, join(RAIZ, 'cron.php'), `--module=${modulo}`],
      {
        cwd: RAIZ,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let saida = '';
    filho.stdout.on('data', (d: Buffer) => (saida += d.toString('utf8')));
    filho.stderr.on('data', (d: Buffer) => (saida += d.toString('utf8')));
    filho.on('error', falha);
    filho.on('close', (codigo) => ok({ codigo, saida }));
  });
}

function libfaketime(): string {
  const candidatos = [
    process.env.CARAC_LIBFAKETIME ?? '',
    '/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1',
    '/usr/lib/aarch64-linux-gnu/faketime/libfaketime.so.1',
    '/usr/lib/faketime/libfaketime.so.1',
  ];
  const achada = candidatos.find((c) => c !== '' && existsSync(c));
  if (!achada) throw new Error('libfaketime não encontrada (apt install faketime)');
  return achada;
}

/** A próxima segunda-feira (ou hoje, se for segunda) ao meio-dia de São Paulo. */
function segundaFeira(): Date {
  const agora = new Date();
  for (let i = 0; i < 7; i++) {
    const d = new Date(agora.getTime() + i * 86_400_000);
    const nome = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short' }).format(
      d,
    );
    if (nome === 'Mon') {
      const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
      return new Date(`${ymd}T12:00:00-03:00`);
    }
  }
  throw new Error('sem segunda-feira em 7 dias');
}

/** Nada de título, nome ou e-mail na saída da rotina (vai para o journal). */
function semDadoPessoal(texto: string): void {
  expect(texto).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/);
  expect(texto).not.toContain(P);
  expect(texto.toLowerCase()).not.toContain('fictíci');
  expect(texto).not.toContain('Á');
}

interface Notificacao {
  id: number;
  user_id: number;
  type: string;
  title: string;
  message: string;
  link: string | null;
  caracteres: number;
}

async function notificacoes(): Promise<Notificacao[]> {
  const r = await consulta(sql`
    SELECT id, user_id, type, title, message, link, CHAR_LENGTH(title) AS caracteres
      FROM notifications WHERE module = 'documentos' ORDER BY id`);
  return r.map((n) => ({
    id: Number(n.id),
    user_id: Number(n.user_id),
    type: String(n.type),
    title: String(n.title),
    message: String(n.message),
    link: n.link === null ? null : (n.link as string),
    caracteres: Number(n.caracteres),
  }));
}

const doDoc = (n: Notificacao[], chave: string) =>
  n.filter((x) => x.message.endsWith(`[doc_id=${docs[chave]}]`));

/** Assunto (decodificado) e linha de cabeçalho mais longa (bytes) de cada e-mail recebido; esvazia a caixa. */
function caixa(): { assunto: string; maiorLinhaDoCabecalho: number }[] {
  const r = smtp.mensagens.map((m) => {
    const cabecalho = m.dados.slice(0, m.dados.indexOf('\r\n\r\n'));
    const cru = /^Subject: (.*)$/m.exec(cabecalho)?.[1] ?? '';
    const b64 = /^=\?UTF-8\?B\?(.*)\?=$/.exec(cru);
    return {
      assunto: b64 ? Buffer.from(b64[1]!, 'base64').toString('utf8') : cru,
      maiorLinhaDoCabecalho: Math.max(...cabecalho.split('\r\n').map((l) => Buffer.byteLength(l, 'utf8'))),
    };
  });
  smtp.limpar();
  return r;
}

async function documento(chave: string, titulo: string, validade: ReturnType<typeof sql>): Promise<void> {
  const [r] = (await banco.db.execute(sql`
    INSERT INTO doc_documents (hospital_id, title, category, is_controlled, status, expiration_date, notify_days_before, source)
    VALUES (1, ${titulo}, 'POPs', 1, 'approved', ${validade}, 30, 'upload')`)) as unknown as [
    { insertId: number },
  ];
  docs[chave] = Number(r.insertId);
  titulos[chave] = titulo;
}

const dia = (n: number) => sql`DATE_ADD(CURDATE(), INTERVAL ${n} DAY)`;

/** Os comandos da consulta de produção da U6, um a um (sem os comentários nem o SET NAMES). */
function comandosSql(): string[] {
  return readFileSync(join(RAIZ, 'sql/consultas/documentos-titulo-longo-producao.sql'), 'utf8')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n')
    .split(';')
    .map((c) => c.trim())
    .filter((c) => c !== '' && !/^SET NAMES/i.test(c));
}

beforeAll(async () => {
  logAntes = existsSync(LOG_DO_MODULO) ? statSync(LOG_DO_MODULO).size : null;
  pasta = mkdtempSync(join(tmpdir(), 'u6-vencimento-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  configPhp = join(pasta, 'config.php');
  writeFileSync(
    configPhp,
    `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};
$c['app']['base_url'] = ${JSON.stringify(ORIGEM)};
return $c;
`,
  );
  smtp = await SmtpFalso.iniciar();
  copiarBanco(COPIA);
  banco = bancoDaCopia(COPIA);

  // Só as fixtures entram na rotina: as outras pessoas e documentos da cópia saem de cena.
  await consulta(sql`UPDATE users SET active = 0 WHERE username NOT LIKE ${`${P}%`}`);
  await consulta(sql`UPDATE doc_documents SET deleted_at = NOW() WHERE deleted_at IS NULL`);
  await consulta(sql`DELETE FROM notifications`);
  const pessoa = async (login: 'ana' | 'bruno', admin: boolean) => {
    const [r] = (await banco.db.execute(sql`
      INSERT INTO users (name, username, email, password_hash, is_admin, active)
      VALUES (${`Pessoa Fictícia ${login}`}, ${P + login}, ${`${P}${login}@example.com`}, NULL, ${admin ? 1 : 0}, 1)`)) as unknown as [
      { insertId: number },
    ];
    pessoas[login] = Number(r.insertId);
  };
  await pessoa('ana', false);
  await consulta(sql`INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
                     VALUES ('user', ${pessoas.ana}, 'documentos', 'documents.approve', 1)`);
  await pessoa('bruno', true);

  await consulta(sql`DELETE FROM settings WHERE setting_key LIKE 'mail.%'`);
  await definirSettings(banco.db, {
    'mail.enabled': '1',
    'mail.host': '127.0.0.1',
    'mail.port': String(smtp.porta),
    'mail.encryption': '',
    'mail.user': '',
    'mail.pass': '',
    'mail.from': 'portal@example.com',
    'mail.from_name': 'Portal Fictício',
    'mail.ehlo': 'portal.example.com',
    'mail.timeout': '5',
    'mail.fallback_mail': '0',
  });

  await documento(
    'longo',
    `${P}${'Procedimento fictício de longa denominação '.repeat(5)}`.slice(0, 171),
    dia(5),
  );
  // 7 + 154 = 161 unidades: o emoji (2) não cabe nas 162 que sobram e fica de fora, inteiro.
  await documento('emojiFora', `${P}${'Á'.repeat(154)}😀 fim do título fictício`, dia(5));
  // 7 + 153 = 160 unidades: o emoji fecha as 162 e entra, inteiro.
  await documento('emojiDentro', `${P}${'Á'.repeat(153)}😀 fim do título fictício`, dia(5));
  // O máximo da coluna doc_documents.title (250), com quebra de linha no meio.
  await documento(
    'enorme',
    `${P}Relatório\r\nfictício ${'de conferência '.repeat(20)}`.slice(0, 250),
    dia(0),
  );
  await documento('curto', `${P}Curto`, dia(6));
}, 120_000);

afterAll(async () => {
  await banco?.encerrar();
  await smtp?.parar();
  apagarBanco(COPIA);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
  // O logs/cron_error.log do módulo volta a ser o que era (o caminho é fixo no código).
  if (existsSync(LOG_DO_MODULO)) {
    if (logAntes === null) rmSync(LOG_DO_MODULO);
    else truncateSync(LOG_DO_MODULO, logAntes);
  }
});

describe('Documentos, rotina de vencimento com título longo (U6)', () => {
  it('título acima de ~162 caracteres não para mais a rotina: os cinco documentos são avisados, com o título igual ao do app', async () => {
    expect(caracteres(titulos.longo!)).toBe(171);
    expect(caracteres(titulos.enorme!)).toBe(250);

    const r = await rodarCron();
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).not.toContain('ERRO');
    expect(r.saida).toContain('Notificações criadas: 10');
    expect(r.saida).toContain('E-mails enviados: 10');
    semDadoPessoal(r.saida);

    const n = await notificacoes();
    const prefixos: Record<string, string> = {
      longo: 'Documento vence em 5 dias: ',
      emojiFora: 'Documento vence em 5 dias: ',
      emojiDentro: 'Documento vence em 5 dias: ',
      enorme: 'Documento vence HOJE: ',
      curto: 'Documento vence em 6 dias: ',
    };
    const assuntosEsperados: string[] = [];
    for (const [chave, prefixo] of Object.entries(prefixos)) {
      const deste = doDoc(n, chave);
      expect(deste.map((x) => x.user_id).sort(), chave).toEqual([pessoas.ana, pessoas.bruno].sort());
      const esperado = tituloDoApp(prefixo, titulos[chave]!);
      for (const x of deste) {
        expect(x.type).toBe('document_expiring');
        expect(x.title, chave).toBe(esperado);
        expect(x.caracteres).toBeLessThanOrEqual(190);
        expect(x.title).not.toContain('\uFFFD');
        // a mensagem leva o título inteiro e termina no marcador que a rotina procura
        expect(x.message).toContain(titulos[chave]);
        expect(x.message.endsWith(`[doc_id=${docs[chave]}]`)).toBe(true);
        expect(x.link).toBe(`index.php?m=documentos&url=documents%2Fview&id=${docs[chave]}`);
      }
      assuntosEsperados.push(`[${NOME_DO_SISTEMA}] ${esperado}`, `[${NOME_DO_SISTEMA}] ${esperado}`);
    }

    // O corte: 190 com "…" no longo; emoji inteiro, nunca partido, perto do corte.
    const [longo] = doDoc(n, 'longo');
    expect(longo!.caracteres).toBe(190);
    expect(longo!.title.endsWith('…')).toBe(true);
    const [fora] = doDoc(n, 'emojiFora');
    expect(fora!.title).toBe(`Documento vence em 5 dias: ${P}${'Á'.repeat(154)}…`);
    expect(fora!.caracteres).toBe(189);
    const [dentro] = doDoc(n, 'emojiDentro');
    expect(dentro!.title).toBe(`Documento vence em 5 dias: ${P}${'Á'.repeat(153)}😀…`);
    expect(dentro!.caracteres).toBe(189);
    const [enorme] = doDoc(n, 'enorme');
    expect(enorme!.title.startsWith(`Documento vence HOJE: ${P}Relatório  fictício`)).toBe(true);
    const [curto] = doDoc(n, 'curto');
    expect(curto!.title).toBe(`Documento vence em 6 dias: ${P}Curto`); // o que cabe sai igual a antes

    // E-mails: o assunto é o mesmo título (que o app também usa) e nenhum cabeçalho passa de 998 bytes.
    const recebidos = caixa();
    expect(recebidos.map((m) => m.assunto).sort()).toEqual(assuntosEsperados.sort());
    for (const m of recebidos) expect(m.maiorLinhaDoCabecalho).toBeLessThanOrEqual(998);
  }, 60_000);

  it('a segunda rodada do mesmo dia não repete nenhum aviso (o corte não apaga o marcador)', async () => {
    const antes = (await notificacoes()).length;
    const r = await rodarCron();
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).toContain('Notificações criadas: 0');
    expect(r.saida).toContain('E-mails enviados: 0');
    expect((await notificacoes()).length).toBe(antes);
    expect(caixa()).toEqual([]);
  }, 60_000);

  it('segunda-feira: "VENCIDO: " com título de 250 caracteres também cabe e não repete', async () => {
    await documento(
      'vencido',
      `${P}Vencido ${'manual fictício de rotina '.repeat(12)}`.slice(0, 250),
      dia(-3),
    );
    const segunda = segundaFeira();
    const r1 = await rodarCron(segunda);
    expect(r1.codigo, r1.saida).toBe(0);
    expect(r1.saida).not.toContain('ERRO');
    semDadoPessoal(r1.saida);
    const n = doDoc(await notificacoes(), 'vencido');
    expect(n.map((x) => x.user_id).sort()).toEqual([pessoas.ana, pessoas.bruno].sort());
    for (const x of n) {
      expect(x.type).toBe('document_expired');
      expect(x.title).toBe(tituloDoApp('VENCIDO: ', titulos.vencido!));
      expect(x.caracteres).toBe(190);
      expect(x.message).toContain(titulos.vencido);
    }
    expect(caixa()).toHaveLength(2);
    const r2 = await rodarCron(segunda);
    expect(r2.codigo, r2.saida).toBe(0);
    expect(doDoc(await notificacoes(), 'vencido')).toHaveLength(2);
    expect(caixa()).toEqual([]);
    // fora dos próximos casos (numa segunda-feira de verdade ele entraria nas contagens)
    await consulta(sql`UPDATE doc_documents SET deleted_at = NOW() WHERE id = ${docs.vencido!}`);
  }, 60_000);

  it('falha num documento não impede os seguintes, fica visível só com ids e código, e o aviso volta na rodada seguinte', async () => {
    await consulta(sql`DELETE FROM notifications`);
    // O gatilho recusa os avisos do "curto"; a mensagem do erro cita o título (e não pode aparecer em lugar nenhum).
    await consulta(
      sql.raw(`CREATE TRIGGER u6_falha_simulada BEFORE INSERT ON notifications FOR EACH ROW
        BEGIN
          IF NEW.message LIKE '%[doc!_id=${docs.curto}]' ESCAPE '!' THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'recusado: ${P}Curto';
          END IF;
        END`),
    );
    const logInicio = existsSync(LOG_DO_MODULO) ? statSync(LOG_DO_MODULO).size : 0;
    try {
      const r = await rodarCron();
      expect(r.codigo, r.saida).toBe(0);
      semDadoPessoal(r.saida);
      expect(r.saida).toContain(
        `FALHA: vencendo: falha no aviso do documento ${docs.curto} para o usuário ${pessoas.ana} (SQLSTATE 45000/1644)`,
      );
      expect(r.saida).toContain('Falhas: 2');
      expect(r.saida).toContain(
        `[documentos] ERRO: check_expiring: 2 aviso(s) não gravado(s) (documentos ${docs.curto}; SQLSTATE 45000/1644)`,
      );
      expect(r.saida).not.toContain('recusado');
      const n = await notificacoes();
      for (const chave of ['longo', 'emojiFora', 'emojiDentro', 'enorme']) {
        expect(doDoc(n, chave), chave).toHaveLength(2);
      }
      expect(doDoc(n, 'curto')).toHaveLength(0);
      expect(caixa()).toHaveLength(8);

      const log = readFileSync(LOG_DO_MODULO, 'utf8').slice(logInicio);
      expect(log).toContain(
        `falha no aviso do documento ${docs.curto} para o usuário ${pessoas.bruno} (SQLSTATE 45000/1644)`,
      );
      expect(log).not.toContain(P);
      expect(log).not.toContain('recusado');
    } finally {
      await consulta(sql.raw('DROP TRIGGER IF EXISTS u6_falha_simulada'));
    }

    // Nada a reparar: na rodada seguinte o aviso que faltou sai, e só ele.
    const r2 = await rodarCron();
    expect(r2.codigo, r2.saida).toBe(0);
    expect(r2.saida).toContain('Notificações criadas: 2');
    expect(r2.saida).not.toContain('ERRO');
    expect(doDoc(await notificacoes(), 'curto')).toHaveLength(2);
    expect(caixa()).toHaveLength(2);
  }, 60_000);

  it('Core\\Notifications::add não estoura nenhuma coluna e grava igual o que já cabia', async () => {
    // 7 + 6 + 174 = 187 caracteres; o 2º emoji é o 189º: o corte pega ele inteiro e põe "…".
    const titulo = `${P}Canal ${'ç'.repeat(174)}🙂🙂🙂${'x'.repeat(20)}`;
    const mensagem = 'é'.repeat(40_000); // 80 000 bytes: passa do TEXT
    const link = `index.php?m=chat&id=${'9'.repeat(300)}`;
    const cabe = { titulo: `${P}${'t'.repeat(183)}`, link: `index.php?m=chat&id=${'1'.repeat(235)}` };
    await consulta(sql`DELETE FROM notifications WHERE user_id = ${pessoas.ana}`);
    consultarNucleoPhp(
      [
        {
          tipo: 'notificar',
          destinatarios: [pessoas.ana],
          titulo,
          mensagem,
          link,
          modulo: `${P}${'m'.repeat(50)}`,
          tipoNotificacao: 't'.repeat(70),
        },
        {
          tipo: 'notificar',
          destinatarios: [pessoas.ana],
          titulo: cabe.titulo,
          mensagem: 'curta',
          link: cabe.link,
          modulo: 'chat',
          tipoNotificacao: 'info',
        },
      ],
      { banco: COPIA },
    );
    const [longa, normal] = await consulta(sql`
      SELECT title, message, link, type, module, CHAR_LENGTH(title) AS ct, LENGTH(message) AS bm
        FROM notifications WHERE user_id = ${pessoas.ana} ORDER BY id`);
    expect(Number(longa!.ct)).toBe(190);
    expect(String(longa!.title)).toBe(`${Array.from(titulo).slice(0, 189).join('')}…`);
    expect(String(longa!.title).endsWith('🙂…')).toBe(true); // o emoji inteiro, nunca a metade
    expect(Number(longa!.bm)).toBe(65_535);
    expect(String(longa!.message)).toBe(`${'é'.repeat(32_766)}…`);
    expect(longa!.link).toBeNull(); // cortado, o endereço levaria a outro registro
    expect(String(longa!.type)).toBe('t'.repeat(60));
    expect(String(longa!.module)).toBe(`${P}${'m'.repeat(50)}`.slice(0, 40));
    // no limite exato (190 e 255): igual ao que entrou
    expect(String(normal!.title)).toBe(cabe.titulo);
    expect(caracteres(cabe.titulo)).toBe(190);
    expect(String(normal!.link)).toBe(cabe.link);
    expect(cabe.link.length).toBe(255);
    expect(String(normal!.message)).toBe('curta');
  }, 60_000);
});

/**
 * Ajuste da verificação (V1U6-A1): a rotina diária da Manutenção
 * (modules/manutencao/cron/run.php) gravava as notificações com INSERT
 * próprio e títulos "Preventiva gerada: " / "Calibração VENCIDA: " /
 * "Estoque baixo: " + o nome (até 200 caracteres). Com nome acima de ~170
 * caracteres o INSERT dava "Data too long", o aviso não era gravado, o e-mail
 * (que vem depois) não saía e a falha se repetia de hora em hora só no log.
 * Agora o título passa pela régua do núcleo (Core\Notifications::caber) antes
 * da conferência de repetição e do INSERT.
 */
describe('Manutenção, rotina diária com nome longo (U6, ajuste da verificação)', () => {
  const ids: Record<string, number> = {};
  const nomes: Record<string, string> = {};
  /** 200 caracteres: o máximo de man_equipment.name, man_parts.name e man_maintenance_plans.title. */
  const longo = (o: string) => `${P}${o} ${'E'.repeat(200)}`.slice(0, 200);
  let sendmail = '';
  let logPhp = '';

  async function inserir(q: ReturnType<typeof sql>): Promise<number> {
    const [r] = (await banco.db.execute(q)) as unknown as [{ insertId: number }];
    return Number(r.insertId);
  }

  async function avisos(): Promise<
    { type: string; title: string; caracteres: number; link: string | null }[]
  > {
    const r = await consulta(sql`
      SELECT type, title, CHAR_LENGTH(title) AS caracteres, link
        FROM notifications WHERE module = 'manutencao' AND user_id = ${pessoas.bruno} ORDER BY id`);
    return r.map((n) => ({
      type: String(n.type),
      title: String(n.title),
      caracteres: Number(n.caracteres),
      link: n.link === null ? null : String(n.link as string),
    }));
  }

  /** Mensagens que o mail() do módulo entregou ao sendmail de teste (uma linha "Subject:" por mensagem). */
  const emails = () =>
    existsSync(sendmail) ? (readFileSync(sendmail, 'utf8').match(/^Subject: /gm) ?? []).length : 0;

  const rodar = () => rodarCron(undefined, 'manutencao', ['-d', `sendmail_path=cat >> '${sendmail}'`]);

  beforeAll(async () => {
    sendmail = join(pasta, 'sendmail.txt');
    logPhp = join(pasta, 'storage', 'logs', 'php_errors.log');
    // Só as fixtures entram na rotina (a cópia traz planos, peças e calibrações de exemplo).
    await consulta(sql`UPDATE man_maintenance_plans SET status = 'inactive'`);
    await consulta(sql`UPDATE man_parts SET status = 'inactive'`);
    await consulta(sql`DELETE FROM man_equipment_calibrations`);
    await consulta(sql`DELETE FROM notifications WHERE module = 'manutencao'`);
    for (const [chave, nome] of [
      ['eqLongo', longo('Equipamento fictício')],
      ['eqCurto', `${P}Equipamento curto`],
    ] as const) {
      nomes[chave] = nome;
      ids[chave] = await inserir(sql`
        INSERT INTO man_equipment (hospital_id, name, status) VALUES (1, ${nome}, 'active')`);
      await consulta(sql`
        INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date)
        VALUES (1, ${ids[chave]}, DATE_SUB(CURDATE(), INTERVAL 370 DAY), DATE_SUB(CURDATE(), INTERVAL 5 DAY))`);
    }
    for (const [chave, nome] of [
      ['pecaLonga', longo('Peça fictícia')],
      ['pecaCurta', `${P}Peça curta`],
    ] as const) {
      nomes[chave] = nome;
      ids[chave] = await inserir(sql`
        INSERT INTO man_parts (hospital_id, name, quantity, min_quantity, status) VALUES (1, ${nome}, 1, 5, 'active')`);
    }
    for (const [chave, nome] of [
      ['planoLongo', longo('Plano fictício')],
      ['planoCurto', `${P}Plano curto`],
    ] as const) {
      nomes[chave] = nome;
      ids[chave] = await inserir(sql`
        INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date, status)
        VALUES (1, ${ids.eqCurto!}, ${nome}, 'monthly', CURDATE(), 'active')`);
    }
  });

  it('nome de 200 caracteres: os três avisos são gravados com o título cortado pela régua do núcleo, e o e-mail sai', async () => {
    const r = await rodar();
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).toContain('[manutencao] ok');
    expect(r.saida).toContain('Preventivas: 2 OS criadas.');
    expect(r.saida).toContain('Calibração: 2 notificações geradas.');
    expect(r.saida).toContain('Estoque: 2 notificações geradas.');
    semDadoPessoal(r.saida);

    // A régua do núcleo: 189 caracteres inteiros + "…" (190); o que cabe sai igual.
    const cortado = (s: string) => (caracteres(s) <= 190 ? s : `${Array.from(s).slice(0, 189).join('')}…`);
    const esperados = [
      { type: 'maintenance_due', title: cortado(`Preventiva gerada: ${nomes.planoLongo}`) },
      { type: 'maintenance_due', title: `Preventiva gerada: ${nomes.planoCurto}` },
      { type: 'calibration_overdue', title: cortado(`Calibração VENCIDA: ${nomes.eqLongo}`) },
      { type: 'calibration_overdue', title: `Calibração VENCIDA: ${nomes.eqCurto}` },
      { type: 'stock_low', title: cortado(`Estoque baixo: ${nomes.pecaLonga}`) },
      { type: 'stock_low', title: `Estoque baixo: ${nomes.pecaCurta}` },
    ];
    const n = await avisos();
    expect(
      n.map(({ type, title }) => ({ type, title })).sort((a, b) => a.title.localeCompare(b.title)),
    ).toEqual(esperados.sort((a, b) => a.title.localeCompare(b.title)));
    for (const x of n) expect(x.caracteres).toBeLessThanOrEqual(190);
    expect(n.filter((x) => x.caracteres === 190 && x.title.endsWith('…'))).toHaveLength(3);
    expect(
      n.find((x) => x.link === `index.php?m=manutencao&page=stock&action=edit&id=${ids.pecaLonga}`),
    ).toBeDefined();
    // Um e-mail por aviso novo (o do nome longo também) e nada de "Data too long" no log do PHP.
    expect(emails()).toBe(6);
    expect(existsSync(logPhp) ? readFileSync(logPhp, 'utf8') : '').not.toContain('Data too long');
  }, 60_000);

  it('consulta de produção, bloco 4: lista o que estourava o aviso, só com tipo, id e tamanhos', async () => {
    const linhas = await consulta(sql.raw(comandosSql()[3]!));
    expect(
      linhas.map((l) => [
        String(l.tipo),
        Number(l.id),
        Number(l.nome_caracteres),
        Number(l.aviso_caracteres),
      ]),
    ).toEqual([
      ['calibracao', ids.eqLongo, 200, 220],
      ['estoque', ids.pecaLonga, 200, 215],
      ['plano', ids.planoLongo, 200, 219],
    ]);
  });

  it('a segunda rodada do dia não repete nada (a conferência de repetição compara o título já cortado)', async () => {
    const r = await rodar();
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).toContain('Calibração: 0 notificações geradas.');
    expect(r.saida).toContain('Estoque: 0 notificações geradas.');
    expect(await avisos()).toHaveLength(6);
    expect(emails()).toBe(6);
  }, 60_000);
});

/**
 * Ajuste da verificação, rodada 2 (V2U6-01): o link do aviso de calibração é
 * o mesmo para todos os equipamentos (a lista filtrada por "vencida" ou "a
 * vencer"), e a conferência de repetição compara usuário, tipo, link e título
 * do dia. Com o título cortado em 190, dois equipamentos cujos nomes só
 * diferem depois do corte davam o MESMO título: o segundo era tomado como
 * repetido e nunca era avisado, sem nada no log (antes da U6 a perda aparecia
 * como "Data too long"). Agora, quando o título não cabe, o link leva o id do
 * equipamento (a lista de calibração filtrada nele). O aviso de nome que cabe
 * não muda: o mesmo link de sempre.
 */
describe('Manutenção, dois equipamentos de nome longo iguais até o corte (U6, ajuste da verificação, rodada 2)', () => {
  const ids: Record<string, number> = {};
  let sendmail = '';
  let logPhp = '';

  const emails = () =>
    existsSync(sendmail) ? (readFileSync(sendmail, 'utf8').match(/^Subject: /gm) ?? []).length : 0;
  const rodar = () => rodarCron(undefined, 'manutencao', ['-d', `sendmail_path=cat >> '${sendmail}'`]);

  beforeAll(async () => {
    sendmail = join(pasta, 'sendmail-calibracao.txt');
    logPhp = join(pasta, 'storage', 'logs', 'php_errors.log');
    if (existsSync(logPhp)) truncateSync(logPhp, 0);
    await consulta(sql`UPDATE man_maintenance_plans SET status = 'inactive'`);
    await consulta(sql`UPDATE man_parts SET status = 'inactive'`);
    await consulta(sql`DELETE FROM man_equipment_calibrations`);
    await consulta(sql`DELETE FROM notifications WHERE module = 'manutencao'`);
    // 7 + 170 + 16 = 193 caracteres: o título "Calibração VENCIDA: " + nome tem
    // 213, e os 189 primeiros são iguais nos dois (a diferença está no fim).
    const monitor = `${P}${'Monitor multiparamétrico fictício '.repeat(5)}UTI A - leito `;
    // 7 + 182 + 8 = 197 caracteres, "Calibração urgente: " + nome = 217.
    const bomba = `${P}${'Bomba de infusão fictícia '.repeat(7)}leito `;
    const equipamentos: [string, string, number][] = [
      ['monitor1', `${monitor}01`, -5],
      ['monitor2', `${monitor}02`, -5],
      ['bomba1', `${bomba}01`, 10],
      ['bomba2', `${bomba}02`, 10],
      ['curto1', `${P}Equipamento curto 1`, -5],
      ['curto2', `${P}Equipamento curto 2`, -5],
    ];
    for (const [chave, nome, dias] of equipamentos) {
      const [r] = (await banco.db.execute(sql`
        INSERT INTO man_equipment (hospital_id, name, status) VALUES (1, ${nome}, 'active')`)) as unknown as [
        { insertId: number },
      ];
      ids[chave] = Number(r.insertId);
      await consulta(sql`
        INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date)
        VALUES (1, ${ids[chave]}, DATE_SUB(CURDATE(), INTERVAL 360 DAY), DATE_ADD(CURDATE(), INTERVAL ${dias} DAY))`);
    }
  });

  it('cada equipamento recebe o seu aviso e o seu e-mail; o link do nome longo leva o id e o do curto não muda', async () => {
    const r = await rodar();
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).toContain('Calibração: 6 notificações geradas.');
    semDadoPessoal(r.saida);

    const n = await consulta(sql`
      SELECT type, title, link, CHAR_LENGTH(title) AS caracteres
        FROM notifications WHERE module = 'manutencao' AND user_id = ${pessoas.bruno} ORDER BY id`);
    expect(n).toHaveLength(6);
    const vencida = 'index.php?m=manutencao&page=calibration&status=overdue';
    const aVencer = 'index.php?m=manutencao&page=calibration&status=due_soon';
    expect(n.map((x) => [String(x.type), String(x.link)]).sort()).toEqual(
      [
        ['calibration_overdue', `${vencida}&equipment_id=${ids.monitor1}`],
        ['calibration_overdue', `${vencida}&equipment_id=${ids.monitor2}`],
        ['calibration_urgent', `${aVencer}&equipment_id=${ids.bomba1}`],
        ['calibration_urgent', `${aVencer}&equipment_id=${ids.bomba2}`],
        ['calibration_overdue', vencida],
        ['calibration_overdue', vencida],
      ].sort(),
    );
    // Os títulos longos continuam cortados pela régua do núcleo (e iguais dois a dois).
    const longos = n.filter((x) => Number(x.caracteres) === 190);
    expect(longos).toHaveLength(4);
    expect(new Set(longos.map((x) => String(x.title))).size).toBe(2);
    expect(emails()).toBe(6);
    expect(existsSync(logPhp) ? readFileSync(logPhp, 'utf8') : '').toBe('');
  }, 60_000);

  it('a segunda rodada do dia não repete nenhum dos seis', async () => {
    const r = await rodar();
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).toContain('Calibração: 0 notificações geradas.');
    const [{ total }] = (await consulta(
      sql`SELECT COUNT(*) AS total FROM notifications WHERE module = 'manutencao'`,
    )) as [{ total: number }];
    expect(Number(total)).toBe(6);
    expect(emails()).toBe(6);
  }, 60_000);
});

/**
 * Ajuste da verificação (V1U6-A2): o bloco 2 da consulta de produção
 * (sql/consultas/documentos-titulo-longo-producao.sql) só cruzava "vencido"
 * com títulos longos de "vencido". Mas a parada num título longo de
 * "vencendo" bloqueava a rodada inteira: às segundas, a rotina nunca chegava
 * aos vencidos, nem aos de título curto. Agora, havendo título longo em
 * "vencendo", todos os vencidos contam como sem aviso.
 */
describe('Consulta de produção da U6, bloco 2 (ajuste da verificação)', () => {
  async function bloco2(): Promise<Record<string, unknown>[]> {
    const linhas = await consulta(sql.raw(comandosSql()[1]!));
    return linhas.map((l) => ({
      situacao: l.situacao,
      na_janela: Number(l.na_janela),
      primeiro_id_longo: l.primeiro_id_longo === null ? null : Number(l.primeiro_id_longo),
      sem_aviso_estimado: Number(l.sem_aviso_estimado),
      motivo: l.motivo ?? null,
    }));
  }

  beforeAll(async () => {
    // Só os documentos deste bloco ficam na janela.
    await consulta(sql`UPDATE doc_documents SET deleted_at = NOW() WHERE deleted_at IS NULL`);
    await documento('cLongo', `${P}${'Consulta fictícia de título longo '.repeat(7)}`.slice(0, 200), dia(5));
    await documento('cCurto', `${P}Consulta curta`, dia(6));
    await documento('cVencido1', `${P}Vencido curto um`, dia(-2));
    await documento('cVencido2', `${P}Vencido curto dois`, dia(-9));
  });

  it('título longo em "vencendo": todos os vencidos contam como sem aviso (a rotina parava antes deles)', async () => {
    expect(await bloco2()).toEqual([
      {
        situacao: 'vencendo',
        na_janela: 2,
        primeiro_id_longo: docs.cLongo,
        sem_aviso_estimado: 2,
        motivo: 'parada neste bloco',
      },
      {
        situacao: 'vencido',
        na_janela: 2,
        primeiro_id_longo: null,
        sem_aviso_estimado: 2,
        motivo: 'parada antes, em vencendo',
      },
    ]);
    // O bloco 1 lista só o título longo, e só com id, setor, tamanhos e datas (nunca o título).
    const bloco1 = await consulta(sql.raw(comandosSql()[0]!));
    expect(bloco1.map((l) => Number(l.id))).toEqual([docs.cLongo]);
    expect(Object.keys(bloco1[0]!).sort()).toEqual(
      ['excesso', 'id', 'sector_id', 'situacao', 'titulo_caracteres', 'validade'].sort(),
    );
  });

  it('sem título longo em "vencendo": o vencido conta a partir do primeiro título longo dele', async () => {
    await consulta(sql`UPDATE doc_documents SET deleted_at = NOW() WHERE id = ${docs.cLongo!}`);
    await documento(
      'cVencidoLongo',
      `${P}${'Vencido fictício de título longo '.repeat(7)}`.slice(0, 200),
      dia(-4),
    );
    await documento('cVencido3', `${P}Vencido curto três`, dia(-1));
    expect(await bloco2()).toEqual([
      { situacao: 'vencendo', na_janela: 1, primeiro_id_longo: null, sem_aviso_estimado: 0, motivo: null },
      {
        situacao: 'vencido',
        na_janela: 4,
        primeiro_id_longo: docs.cVencidoLongo,
        sem_aviso_estimado: 2,
        motivo: 'parada neste bloco',
      },
    ]);
  });
});

/**
 * Ajuste da verificação (V1U6-A3): a documentação dizia que o corte "nunca
 * parte um acento nem um emoji". O corte é em pontos de código inteiros (nunca
 * metade de um emoji de 4 bytes), mas uma sequência que junta vários pontos de
 * código pode ficar partida. O comportamento não mudou (a paridade com o app,
 * XI11, depende dele); este teste o fixa, para o texto corrigido continuar
 * verdadeiro: a rotina e a régua do app cortam no mesmo ponto.
 */
describe('Corte do título: sequência combinada pode ficar partida, igual no app (U6, ajuste da verificação)', () => {
  it('família com ZWJ e letra com acento combinante: o PHP grava exatamente o que o app gravaria', async () => {
    await consulta(sql`UPDATE doc_documents SET deleted_at = NOW() WHERE deleted_at IS NULL`);
    await consulta(sql`DELETE FROM notifications WHERE module = 'documentos'`);
    const familia = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    // 7 + 153 = 160 unidades: o primeiro emoji da família fecha as 162 e a ZWJ fica de fora.
    await documento('zwj', `${P}${'Á'.repeat(153)}${familia} fim`, dia(5));
    // 7 + 152 = 159: cabem o primeiro emoji e a ZWJ (solta no fim).
    await documento('zwjSolta', `${P}${'Á'.repeat(152)}${familia} fim`, dia(5));
    // 7 + 154 = 161: o "e" fecha as 162 e o acento combinante fica de fora.
    await documento('combinante', `${P}${'a'.repeat(154)}e\u0301xyz`, dia(5));
    const r = await rodarCron();
    expect(r.codigo, r.saida).toBe(0);
    const n = await notificacoes();
    const prefixo = 'Documento vence em 5 dias: ';
    const titulo = (chave: string) => {
      const [x] = doDoc(n, chave);
      expect(x!.title, chave).toBe(tituloDoApp(prefixo, titulos[chave]!));
      return x!.title;
    };
    // Só o homem da família (outro emoji); a ZWJ solta; o "e" sem o acento.
    expect(titulo('zwj').endsWith('Á\u{1F468}…')).toBe(true);
    expect(titulo('zwjSolta').endsWith('Á\u{1F468}\u200D…')).toBe(true);
    expect(titulo('combinante').endsWith('ae…')).toBe(true);
    caixa();
  }, 60_000);
});

/**
 * Conferência final (U6): o aviso de vencimento do RH
 * (modules/rh/cron/check_expirations.php) gravava com INSERT próprio, sem
 * passar pelo núcleo, o título "Vencimento próximo: " ou "VENCIDO: " + o
 * título do vencimento (até 200 caracteres). Acima de uns 170, o INSERT dava
 * "Data too long" e a rotina parava: os vencimentos seguintes ficavam sem
 * aviso, nenhum era marcado como avisado (notified_at) e o e-mail, que sai
 * ANTES do aviso, ia de novo a cada rodada, de hora em hora. Agora a gravação
 * passa por Core\Notifications::add (189 caracteres + "…"); o e-mail sai uma
 * vez e a segunda rodada não repete nada.
 */
describe('RH, aviso de vencimento com título longo (U6, conferência final)', () => {
  const ids: Record<string, number> = {};
  const titulosRh: Record<string, string> = {};
  /** 200 caracteres: o máximo de rh_expirations.title. */
  const longo = (o: string) => `${P}${o} ${'V'.repeat(200)}`.slice(0, 200);
  const rodar = () => rodarCron(undefined, 'rh');
  const linkDo = (chave: string) => `index.php?m=rh&page=expirations&action=edit&id=${ids[chave]}`;

  async function avisos(): Promise<{ type: string; title: string; caracteres: number; link: string }[]> {
    const r = await consulta(sql`
      SELECT type, title, CHAR_LENGTH(title) AS caracteres, link
        FROM notifications
       WHERE module = 'rh' AND user_id = ${pessoas.bruno} AND link LIKE 'index.php?m=rh&page=expirations&%'
       ORDER BY id`);
    return r.map((n) => ({
      type: String(n.type),
      title: String(n.title),
      caracteres: Number(n.caracteres),
      link: String(n.link as string),
    }));
  }

  async function marcados(): Promise<Record<string, [boolean, boolean]>> {
    const r = await consulta(sql`
      SELECT id, notified_at IS NOT NULL AS proximo, notified_expired_at IS NOT NULL AS vencido
        FROM rh_expirations WHERE id IN (${ids.longoProximo!}, ${ids.curtoProximo!}, ${ids.longoVencido!})`);
    const porId = new Map(r.map((l) => [Number(l.id), [Number(l.proximo) === 1, Number(l.vencido) === 1]]));
    return Object.fromEntries(
      ['longoProximo', 'curtoProximo', 'longoVencido'].map((c) => [
        c,
        porId.get(ids[c]!) as [boolean, boolean],
      ]),
    );
  }

  beforeAll(async () => {
    // Só as fixtures entram: os vencimentos da cópia ficam como já avisados e
    // no passado. Com data futura, o passo 2 do cleanup.php (o mesmo cron)
    // tira a marca na primeira rodada e a segunda os avisa — o banco de teste
    // pode ter o vencimento do e2e do RH (hoje + 20 dias, e2e/apoio/rh.ts).
    await consulta(sql`
      UPDATE rh_expirations
         SET expiry_date = DATE_SUB(CURDATE(), INTERVAL 1 YEAR), notified_at = NOW(), notified_expired_at = NOW()`);
    await consulta(sql`DELETE FROM notifications WHERE module = 'rh'`);
    smtp.limpar();
    const [f] = (await banco.db.execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
      VALUES ('Pessoa Fictícia do RH', '000.000.067-67', '1990-01-01', 'O', DATE_SUB(CURDATE(), INTERVAL 1 YEAR), 'ativo')`)) as unknown as [
      { insertId: number },
    ];
    const funcionario = Number(f.insertId);
    // O longo vence antes do curto: a rotina antiga parava nele, antes do curto.
    for (const [chave, titulo, dias] of [
      ['longoProximo', longo('Exame periódico fictício'), 5],
      ['curtoProximo', `${P}Exame curto`, 6],
      ['longoVencido', longo('Certificação fictícia'), -3],
    ] as const) {
      titulosRh[chave] = titulo;
      const [r] = (await banco.db.execute(sql`
        INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days)
        VALUES (${funcionario}, 'outro', ${titulo}, DATE_ADD(CURDATE(), INTERVAL ${dias} DAY), 30)`)) as unknown as [
        { insertId: number },
      ];
      ids[chave] = Number(r.insertId);
    }
  });

  /** Bloco 5 da consulta de produção da U6: os vencimentos do RH na janela e ainda sem aviso. */
  async function bloco5(): Promise<[string, number, number, number][]> {
    const linhas = await consulta(sql.raw(comandosSql()[4]!));
    return linhas.map((l) => [
      String(l.situacao),
      Number(l.id),
      Number(l.titulo_caracteres),
      Number(l.estoura),
    ]);
  }

  it('consulta de produção, bloco 5: antes da rodada, lista os três sem aviso e marca os dois que paravam a rotina', async () => {
    expect(await bloco5()).toEqual([
      ['proximo', ids.longoProximo, 200, 1],
      ['proximo', ids.curtoProximo, caracteres(titulosRh.curtoProximo!), 0],
      ['vencido', ids.longoVencido, 200, 1],
    ]);
  });

  it('título de 200 caracteres não para mais a rotina: os três vencimentos são avisados e marcados, com um e-mail cada', async () => {
    expect(caracteres(titulosRh.longoProximo!)).toBe(200);
    const r = await rodar();
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).not.toContain('Data too long');
    expect(r.saida).not.toContain('[ERRO]');

    // A régua do núcleo: 189 caracteres inteiros + "…" (190); o que cabe sai igual.
    const cortado = (s: string) => (caracteres(s) <= 190 ? s : `${Array.from(s).slice(0, 189).join('')}…`);
    const n = await avisos();
    expect(n.map(({ type, title, link }) => ({ type, title, link }))).toEqual(
      expect.arrayContaining([
        {
          type: 'warning',
          title: cortado(`Vencimento próximo: ${titulosRh.longoProximo}`),
          link: linkDo('longoProximo'),
        },
        {
          type: 'warning',
          title: `Vencimento próximo: ${titulosRh.curtoProximo}`,
          link: linkDo('curtoProximo'),
        },
        {
          type: 'danger',
          title: cortado(`VENCIDO: ${titulosRh.longoVencido}`),
          link: linkDo('longoVencido'),
        },
      ]),
    );
    expect(n).toHaveLength(3);
    for (const x of n) expect(x.caracteres).toBeLessThanOrEqual(190);
    expect(n.filter((x) => x.caracteres === 190 && x.title.endsWith('…'))).toHaveLength(2);
    expect(await marcados()).toEqual({
      longoProximo: [true, false],
      curtoProximo: [true, false],
      longoVencido: [false, true],
    });
    expect(caixa()).toHaveLength(3);
  }, 60_000);

  it('a segunda rodada não repete aviso nem e-mail (antes, o e-mail do título longo ia de novo a cada hora)', async () => {
    const r = await rodar();
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).not.toContain('Data too long');
    expect(await avisos()).toHaveLength(3);
    expect(caixa()).toHaveLength(0);
    // Com a rotina em dia, o bloco 5 fica vazio.
    expect(await bloco5()).toEqual([]);
  }, 60_000);
});
