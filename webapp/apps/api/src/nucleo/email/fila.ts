/**
 * Fila de e-mail — a mesma tabela mail_queue e as mesmas regras do
 * Core\MailQueue do PHP (NC30–NC33; N/MailQueue.php), para que um retorno ao
 * PHP encontre a fila como a deixou:
 *
 *  - enfileirar grava o corpo SEM a casca (aplicada na hora do envio);
 *  - processar reserva o lote com um bilhete da rodada (10 min de reserva) e
 *    REIVINDICA cada linha na hora de enviar, trocando o bilhete pelo da
 *    linha: duas rodadas ao mesmo tempo (a tarefa e o "Processar agora")
 *    nunca mandam a mesma mensagem duas vezes;
 *  - falha de configuração fica "retida" (pending com error_code, SEM gastar
 *    tentativa); outra falha gasta uma, e a 3ª vira failed;
 *  - toda gravação depois do envio confere o bilhete da linha;
 *  - o corpo é lido UMA LINHA POR VEZ, na hora do envio, e a rodada para num
 *    teto de bytes (carga1-01/02 da revisão da etapa 3): ler os corpos do
 *    lote inteiro de uma vez (MEDIUMTEXT, até 16 MB cada; um comunicado com
 *    foto para 300 pessoas) estourava o heap da API ou da tarefa — e, com a
 *    reserva vencida, a rodada seguinte pegava o mesmo lote e caía de novo.
 *    O PHP lê o lote inteiro (php-cli sem memory_limit no cron);
 *  - a mensagem de redefinição de senha (só enfileirada com o Node como
 *    executor; com o PHP, ela sai na hora e não passa por aqui) chega com o
 *    token cifrado e o link é montado só agora, se o pedido ainda vale; uma
 *    linha antiga com o link pronto sai como está
 *    (nucleo/linkDeRedefinicao.ts; seg1-02).
 *
 * LGPD: to_email, to_name, subject, body_html e last_error são dado pessoal
 * e nunca vão para log ou journal — só o id da linha e o código (XN6).
 */
import { randomBytes } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { mailQueue, type Db } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../config';
import { contextoDaCasca } from './casca';
import { configDoEmail } from './config';
import { emailValidoPhp } from './enderecos';
import { enviarEmail, type LogDoEnvio } from './envio';
import type { ConferirDestino } from './redeSegura';
import { abrirCorpoDaRedefinicao, corpoEhGuardado, REF_REDEFINICAO } from '../linkDeRedefinicao';

const F = Nucleo.FILA_EMAIL;
const q = mailQueue;

/** mb_substr($t, 0, $n): os primeiros n caracteres (pontos de código). */
function cortar(texto: string, n: number): string {
  const cps = Array.from(texto);
  return cps.length <= n ? texto : cps.slice(0, n).join('');
}

/** trim() do PHP. */
// eslint-disable-next-line no-control-regex -- o trim() do PHP também tira \x0B
const aparar = (t: string) => t.replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '');

/** O resultado do mysql2 para INSERT/UPDATE/DELETE pelo db.execute. */
function linhasAfetadas(r: unknown): number {
  const cabecalho = (Array.isArray(r) ? r[0] : r) as { affectedRows?: number };
  return cabecalho?.affectedRows ?? 0;
}

export interface MensagemParaFila {
  para: string;
  assunto: string;
  html: string;
  modulo: string | null;
  refTipo?: string | null;
  refId?: number | null;
  nomePara?: string | null;
}

/**
 * MailQueue::enqueue (NC30): destino aparado e aceito pelo filtro do PHP,
 * senão nada é gravado (0); assunto cortado em 250. Devolve o id.
 */
export async function enfileirar(
  db: Db,
  m: MensagemParaFila,
  opcoes: { teste?: boolean } = {},
): Promise<number> {
  const para = aparar(m.para);
  if (!emailValidoPhp(para)) return 0;
  const [r] = await db.insert(q).values({
    toEmail: para,
    toName: m.nomePara ?? null,
    subject: cortar(m.assunto, F.assuntoMax),
    bodyHtml: m.html,
    module: m.modulo,
    refType: m.refTipo ?? null,
    refId: m.refId ?? null,
    ...(opcoes.teste ? { isTest: true } : {}),
  });
  return r.insertId;
}

/**
 * MailQueue::enqueueMany: o mesmo e-mail para vários destinatários,
 * ignorando vazios e repetidos (minúsculas, aparado). Devolve quantos
 * entraram.
 */
export async function enfileirarVarios(
  db: Db,
  destinatarios: ReadonlyArray<string | { email: string; nome?: string | null }>,
  m: Omit<MensagemParaFila, 'para' | 'nomePara'>,
): Promise<number> {
  const vistos = new Set<string>();
  let n = 0;
  for (const d of destinatarios) {
    const email = typeof d === 'string' ? d : d.email;
    const nome = typeof d === 'string' ? null : (d.nome ?? null);
    const chave = aparar(email).toLowerCase();
    if (chave === '' || vistos.has(chave)) continue;
    vistos.add(chave);
    if ((await enfileirar(db, { ...m, para: email, nomePara: nome })) > 0) n++;
  }
  return n;
}

/** MailQueue::enqueueTest: a mensagem de teste da tela (módulo core, ref mail_test, is_test). */
export function enfileirarTeste(db: Db, para: string, assunto: string, html: string): Promise<number> {
  return enfileirar(
    db,
    { para, assunto, html, modulo: 'core', refTipo: 'mail_test', refId: null },
    { teste: true },
  );
}

export interface OpcoesProcessamento {
  log?: LogDoEnvio;
  /** Só nos testes: a autoridade do certificado do SMTP de teste. */
  ca?: string | Buffer;
  /** A trava de rede (XA17): o IP conferido em que conectar. */
  conferirDestino?: ConferirDestino | null;
  /**
   * Teto de tempo da rodada em ms (o "Processar agora", XA20): passado, não
   * pega mensagem nova; as que sobraram ficam para a próxima rodada.
   */
  tetoMs?: number;
  /** Teto de bytes de corpo da rodada (padrão FILA_EMAIL.bytesPorRodada; os testes passam menos). */
  tetoBytes?: number;
}

/**
 * MailQueue::process (NC31): até `limite` (1..1000) pendentes com menos de 3
 * tentativas e sem reserva viva. Devolve {enviados, falhas, reagendados,
 * retidos}.
 */
export async function processarFila(
  db: Db,
  config: Config,
  limite: number,
  opcoes: OpcoesProcessamento = {},
): Promise<Nucleo.ResultadoProcessamento> {
  const r = { enviados: 0, falhas: 0, reagendados: 0, retidos: 0 };
  const bilhete = randomBytes(8).toString('hex');
  const teto = Math.max(F.limiteMin, Math.min(F.limiteMax, Math.trunc(limite)));

  const reservadas = linhasAfetadas(
    await db.execute(sql`
      UPDATE mail_queue
         SET reserved_by = ${bilhete}, reserved_at = NOW()
       WHERE status = 'pending'
         AND attempts < ${F.maxTentativas}
         AND (reserved_at IS NULL OR reserved_at < (NOW() - INTERVAL ${F.reservaMinutos} MINUTE))
       ORDER BY id ASC
       LIMIT ${sql.raw(String(teto))}`),
  );
  if (reservadas < 1) return r;

  // Só os metadados do lote: o corpo (até 16 MB) vem uma linha por vez.
  const linhas = await db
    .select({
      id: q.id,
      para: q.toEmail,
      assunto: q.subject,
      tentativas: q.attempts,
      refTipo: q.refType,
      refId: q.refId,
      bytes: sql<number>`LENGTH(${q.bodyHtml})`.mapWith(Number),
    })
    .from(q)
    .where(eq(q.reservedBy, bilhete))
    .orderBy(q.id);

  // A configuração e a casca são lidas uma vez por rodada (o cache por
  // processo do PHP faz o mesmo no cron).
  const efetiva = await configDoEmail(db, config);
  const contextoCasca = await contextoDaCasca(db, config);

  const fimDoTeto = opcoes.tetoMs !== undefined ? performance.now() + opcoes.tetoMs : Infinity;
  const tetoBytes = opcoes.tetoBytes ?? F.bytesPorRodada;
  let bytesDaRodada = 0;
  const soltarSobras = () =>
    db.execute(sql`
      UPDATE mail_queue SET reserved_by = NULL, reserved_at = NULL
       WHERE reserved_by = ${bilhete} AND status = 'pending'`);
  for (const linha of linhas) {
    if (performance.now() > fimDoTeto) {
      // XA20: o teto passou; solta a reserva das que não foram enviadas.
      await soltarSobras();
      break;
    }
    if (bytesDaRodada > 0 && bytesDaRodada + Number(linha.bytes ?? 0) > tetoBytes) {
      // carga1-01/02: o teto de bytes da rodada; o resto fica para a próxima.
      await soltarSobras();
      break;
    }
    // Reivindica a linha na hora de enviar: renova reserved_at (a janela de
    // 10 min vale POR LINHA) e troca o bilhete pelo da linha; 0 linhas =
    // alguém a roubou.
    const bilheteLinha = randomBytes(8).toString('hex');
    const minha = linhasAfetadas(
      await db.execute(sql`
        UPDATE mail_queue SET reserved_by = ${bilheteLinha}, reserved_at = NOW()
         WHERE id = ${linha.id} AND reserved_by = ${bilhete} AND status = 'pending'`),
    );
    if (minha < 1) continue;
    const tentativas = Number(linha.tentativas);
    const daLinha = and(eq(q.id, linha.id), eq(q.reservedBy, bilheteLinha));
    bytesDaRodada += Math.max(1, Number(linha.bytes ?? 0));

    // O corpo desta linha, e só dela.
    const [comCorpo] = await db.select({ html: q.bodyHtml }).from(q).where(daLinha);
    if (!comCorpo) continue;
    let html = comCorpo.html;
    if (linha.refTipo === REF_REDEFINICAO) {
      const aberto = await corpoDaRedefinicao(db, config, linha.refId, html);
      if (aberto === null) {
        // seg1-02: pedido vencido, usado ou token ilegível — não sai.
        await db
          .update(q)
          .set({
            status: 'failed',
            attempts: tentativas + 1,
            lastError: Nucleo.MENSAGENS_NUCLEO.redefinicaoVencida,
            errorCode: 'REDEFINICAO_VENCIDA',
            reservedBy: null,
            reservedAt: null,
          })
          .where(daLinha);
        r.falhas++;
        continue;
      }
      html = aberto;
    }

    const envio = await enviarEmail(db, config, linha.para, linha.assunto, html, {
      efetiva,
      contextoCasca,
      ...(opcoes.log ? { log: opcoes.log } : {}),
      ...(opcoes.ca ? { ca: opcoes.ca } : {}),
      ...(opcoes.conferirDestino ? { conferirDestino: opcoes.conferirDestino } : {}),
    });

    if (envio.ok) {
      await db
        .update(q)
        .set({
          status: 'sent',
          attempts: tentativas + 1,
          sentAt: sql`NOW()`,
          lastError: null,
          errorCode: null,
          delivery: envio.caminho,
          reservedBy: null,
          reservedAt: null,
        })
        .where(daLinha);
      r.enviados++;
      continue;
    }

    const erro = cortar(envio.erro || F.erroVazio, F.ultimoErroMax);
    opcoes.log?.warn({ fila: linha.id, codigo: envio.codigo }, 'fila de e-mail: envio não aceito');
    if (envio.codigo !== null && Nucleo.CODIGOS_RETIDA.includes(envio.codigo)) {
      // Não é culpa da mensagem: volta para a fila sem gastar tentativa.
      await db
        .update(q)
        .set({ lastError: erro, errorCode: envio.codigo, reservedBy: null, reservedAt: null })
        .where(daLinha);
      r.retidos++;
      continue;
    }
    const gastas = tentativas + 1;
    const final = gastas >= F.maxTentativas;
    await db
      .update(q)
      .set({
        status: final ? 'failed' : 'pending',
        attempts: gastas,
        lastError: erro,
        errorCode: envio.codigo,
        reservedBy: null,
        reservedAt: null,
      })
      .where(daLinha);
    if (final) r.falhas++;
    else r.reagendados++;
  }
  return r;
}

/**
 * O corpo de uma mensagem de redefinição pronto para enviar (seg1-02). Corpo
 * guardado sem o token em claro (enfileirado com o Node como executor): o
 * pedido (ref_id) ainda vale — nem usado, nem vencido, nem invalidado por uma
 * troca de senha — e o token cifrado abre com a APP_KEY; senão, null. Corpo
 * com o link pronto (uma linha antiga: o Node não grava mais assim, seg1-02
 * da correção das correções): sai como está, como o cron do PHP o mandaria.
 */
async function corpoDaRedefinicao(
  db: Db,
  config: Config,
  refId: number | null,
  guardado: string,
): Promise<string | null> {
  if (!corpoEhGuardado(guardado)) return guardado;
  if (refId === null) return null;
  const vivo = (await db.execute(sql`
    SELECT 1 AS ok FROM password_resets WHERE id = ${refId} AND used_at IS NULL AND expires_at > NOW()`)) as unknown as [
    { ok: number }[],
  ];
  if (!vivo[0][0]) return null;
  return abrirCorpoDaRedefinicao(guardado, config.APP_KEY, config.APP_URL);
}

/**
 * MailQueue::stats (NC32): contagem por status e as retidas — pendentes com
 * código de falha de CONFIGURAÇÃO (PDN4: o PHP contava toda pendente com
 * código, inclusive as que só esperam nova tentativa).
 */
export async function estatisticaDaFila(db: Db): Promise<Nucleo.EstatisticaFila> {
  const e = { pendentes: 0, enviados: 0, falhas: 0, retidos: 0 };
  try {
    const porStatus = await db
      .select({ status: q.status, n: sql<number>`COUNT(*)`.mapWith(Number) })
      .from(q)
      .groupBy(q.status);
    for (const l of porStatus) {
      if (l.status === 'pending') e.pendentes = l.n;
      else if (l.status === 'sent') e.enviados = l.n;
      else if (l.status === 'failed') e.falhas = l.n;
    }
    const [retidas] = await db
      .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
      .from(q)
      .where(
        and(
          eq(q.status, 'pending'),
          isNotNull(q.errorCode),
          inArray(q.errorCode, [...Nucleo.CODIGOS_RETIDA]),
        ),
      );
    e.retidos = retidas?.n ?? 0;
  } catch {
    // tabela ausente: zeros, como o PHP
  }
  return e;
}

/** MailQueue::recent: as últimas N (1..500), por id decrescente, só com as colunas da tela. */
export function recentesDaFila(db: Db, limite = 50) {
  return db
    .select({
      id: q.id,
      para: q.toEmail,
      assunto: q.subject,
      modulo: q.module,
      status: q.status,
      tentativas: q.attempts,
      codigo: q.errorCode,
      ultimoErro: q.lastError,
      caminho: q.delivery,
      teste: q.isTest,
      em: q.createdAt,
      enviadoEm: q.sentAt,
    })
    .from(q)
    .orderBy(desc(q.id))
    .limit(Math.max(1, Math.min(F.recentesMax, Math.trunc(limite))));
}

/** MailQueue::retryFailed: as falhadas voltam a pendentes com 0 tentativas. Devolve quantas. */
export async function reenfileirarFalhas(db: Db): Promise<number> {
  return linhasAfetadas(
    await db.execute(sql`
      UPDATE mail_queue SET status = 'pending', attempts = 0, reserved_by = NULL, reserved_at = NULL
       WHERE status = 'failed'`),
  );
}
