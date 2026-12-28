/**
 * Fila de e-mail — a mesma tabela mail_queue e as mesmas regras do
 * Core\MailQueue do PHP (NC30–NC33; N/MailQueue.php), para que no dia da
 * virada o Node entregue a fila que o PHP deixou (as linhas pendentes e a
 * senha cifrada pelo PHP). O PHP não volta a rodar sobre o que o Node grava
 * (decisão de 23/12/2026, o R1 abolido); a contingência R2 restaura o retrato e acerta as
 * enviadas pelo Node (`unificar-contingencia fila`). As regras:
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
 * Revisão 2 (docs/porte-nucleo.md §17):
 *  - carga2-01: a tentativa conta na hora de REIVINDICAR a linha (e volta ao
 *    valor de antes se a falha for de configuração): se a tarefa cai com a
 *    mensagem em voo (falta de memória, kill, prazo da unit), a queda gastou
 *    uma tentativa; na 3ª, a linha vira failed (INTERROMPIDO) e a fila anda
 *    (XN28).
 *    Os valores finais de attempts são os do PHP; só durante o envio a linha
 *    mostra uma tentativa a mais;
 *  - carga2-02: a primeira falha de configuração da rodada para o lote: as
 *    outras linhas reservadas ficam retidas com o mesmo código e o mesmo erro,
 *    sem nova conversa (o PHP tentava as 300, uma a uma: 300 AUTH recusados
 *    por rodada, e a rodada daqui é a cada 5 min — XN27);
 *  - carga2-05: com `parar` (o SIGTERM da tarefa), não reivindica mais linha:
 *    a mensagem em voo termina e grava o resultado, e as outras reservas do
 *    lote são soltas;
 *  - seg2-02: enfileirar grava só as colunas do MailQueue::enqueue (sem id e
 *    sem created_at), como o PHP: o usuário do banco do Node não tem INSERT
 *    nessas duas, e uma pendente antiga não é trocada por outra com o mesmo id
 *    e a mesma data.
 *
 * Decisão do dono, 23/12/2026 (XN31; docs/porte-nucleo.md §21): espera mínima
 * entre as tentativas. A tarefa roda a cada 5 min e a 1ª tentativa sai na
 * primeira rodada; a falha que gasta tentativa grava `reserved_at = NOW()`
 * com `reserved_by` nulo (a marca da última tentativa, sem coluna nova), e a
 * linha só volta ao lote depois de Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos
 * (60): as 3 tentativas cobrem cerca de 2 h, como o cron de hora em hora do
 * PHP. A retida não espera (não gastou tentativa); a linha que derrubou a
 * tarefa (XN28) espera a partir da reivindicação. O PHP, se voltar, lê a
 * marca como uma reserva vencida em 10 min e processa a linha como sempre.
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
  // seg2-02: SQL próprio, só com as colunas do MailQueue::enqueue (+ is_test, que o enqueueTest do
  // PHP grava logo depois): o INSERT do Drizzle cita todas as colunas, id e created_at inclusive.
  const r = await db.execute(sql`
    INSERT INTO mail_queue (to_email, to_name, subject, body_html, module, ref_type, ref_id, is_test)
    VALUES (${para}, ${m.nomePara ?? null}, ${cortar(m.assunto, F.assuntoMax)}, ${m.html}, ${m.modulo},
            ${m.refTipo ?? null}, ${m.refId ?? null}, ${opcoes.teste ? 1 : 0})`);
  return Number((r as unknown as [{ insertId: number }])[0].insertId);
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
  /** carga2-05: o SIGTERM da tarefa — termina a mensagem em voo e não reivindica mais nenhuma. */
  parar?: AbortSignal;
  /**
   * XN31: pega também as pendentes que ainda esperam a próxima tentativa (a
   * marca de uma falha, `reserved_by` nulo), como o PHP fazia. Só para o
   * "Processar agora" da tela (etapa 3), se o dono quiser que o botão não
   * espere; a tarefa nunca passa isto. Uma linha reservada por outra rodada
   * (em envio) continua de fora até a reserva vencer (10 min). A linha do
   * lote que a rodada solta sem tentar (parada, teto, retida do resto do
   * lote) e que tinha tentativa gasta volta com a marca: a espera recomeça na
   * soltura (V2-R1). No merge da etapa 3, a soltura pelo teto do botão usa
   * o mesmo `soltarORestoDoLote` (docs/porte-nucleo.md §21.5).
   */
  ignorarEspera?: boolean;
  /** Só nos testes: a autoridade do certificado do SMTP de teste. */
  ca?: string | Buffer;
  /** A trava de rede (XA17): o IP conferido em que conectar. */
  conferirDestino?: ConferirDestino | null;
  /**
   * Teto de tempo da rodada em ms (o "Processar agora", XA20): passado, não
   * pega mensagem nova; as que sobraram ficam para a próxima rodada.
   */
  tetoMs?: number;
  /**
   * Teto de bytes de corpo da rodada: o "Processar agora" passa
   * FILA_EMAIL.bytesPorRodada (XA32); sem ele, nenhum teto — a tarefa
   * fila-email manda o lote inteiro numa execução (rev3-03 da junção da
   * etapa 3; o corpo é lido uma linha por vez, então a memória não cresce
   * com o lote).
   */
  tetoBytes?: number;
}

/** XN31: a espera efetiva entre tentativas — nunca menos que a reserva, para não tomar uma linha em envio. */
export const ESPERA_ENTRE_TENTATIVAS_MIN = Math.max(F.esperaEntreTentativasMinutos, F.reservaMinutos);

/** XN31: quantos minutos, a partir do `reserved_at`, a linha fica fora do lote da tarefa. */
const esperaDaLinha = sql`IF(attempts > 0, ${ESPERA_ENTRE_TENTATIVAS_MIN}, ${F.reservaMinutos})`;

/**
 * XN31: quando uma pendente com menos de 3 tentativas pode entrar no lote.
 *  - `reserved_at` nulo: livre — nova, retida, solta pelo SIGTERM,
 *    reenfileirada ou deixada assim pelo PHP;
 *  - sem tentativa gasta (`attempts = 0`): a reserva de sempre, vencida em
 *    10 min (a rodada morreu antes de pegar a linha);
 *  - com tentativa gasta: `reserved_at` é a marca da última tentativa —
 *    gravada na falha (com `reserved_by` nulo) ou na reivindicação, se a
 *    tarefa caiu com a mensagem em voo (XN28) — e a linha espera
 *    ESPERA_ENTRE_TENTATIVAS_MIN a partir dela. Reservada no lote de uma
 *    rodada que morreu antes de pegá-la, espera a partir dessa reserva: só
 *    depois de uma queda, e a espera fica maior, nunca menor.
 * Com `ignorarEspera`: a marca de uma falha não segura a linha; a reserva de
 * uma rodada (`reserved_by` preenchido) segura por 10 min, como sempre. Tudo
 * no relógio do banco (NOW()), como a reserva. Exportada para o teste de
 * unidade (test/unidade/fila-espera.test.ts).
 */
export function condicaoDoLote(ignorarEspera = false) {
  return ignorarEspera
    ? sql`(reserved_by IS NULL OR reserved_at IS NULL OR reserved_at < (NOW() - INTERVAL ${F.reservaMinutos} MINUTE))`
    : sql`(reserved_at IS NULL OR reserved_at < (NOW() - INTERVAL ${esperaDaLinha} MINUTE))`;
}

/**
 * XN31 (ver1-carga-02): as pendentes que a tarefa deixa de fora SÓ por causa
 * da espera — as que o "Processar agora" com `ignorarEspera` pegaria e a
 * tarefa não. Assim a conta nunca se afasta da regra do lote: entra a marca de
 * uma falha (e a reserva vencida de uma queda com tentativa gasta) há menos de
 * ESPERA_ENTRE_TENTATIVAS_MIN; fica de fora a linha livre (vai na próxima
 * rodada) e a reservada há menos de 10 min por uma rodada viva (em envio).
 */
export function condicaoEsperando() {
  return sql`(${condicaoDoLote(true)} AND NOT ${condicaoDoLote()})`;
}

/**
 * XN31: quantas pendentes esperam a próxima tentativa e quando a primeira
 * delas volta ao lote (`reserved_at` + a espera da linha, no relógio do banco).
 * Só contagem e hora: nenhuma coluna da mensagem.
 */
export async function esperaDaFila(db: Db): Promise<{ esperando: number; proximaTentativa: string | null }> {
  const r = (await db.execute(sql`
    SELECT COUNT(*) AS n,
           DATE_FORMAT(MIN(reserved_at + INTERVAL ${esperaDaLinha} MINUTE), '%Y-%m-%d %H:%i:%s') AS proxima
      FROM mail_queue
     WHERE status = 'pending'
       AND attempts < ${F.maxTentativas}
       AND ${condicaoEsperando()}`)) as unknown as [{ n: number | string; proxima: string | null }[]];
  const l = r[0][0];
  const esperando = Number(l?.n ?? 0);
  return { esperando, proximaTentativa: esperando > 0 ? (l?.proxima ?? null) : null };
}

/**
 * MailQueue::process (NC31): até `limite` (1..1000) pendentes com menos de 3
 * tentativas, sem reserva viva e, com tentativa gasta, passada a espera desde
 * a última (XN31). Devolve {enviados, falhas, reagendados, retidos}.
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

  // carga2-01: a linha que derrubou a tarefa três vezes (a tentativa conta ao reivindicar) e cuja
  // reserva venceu vira failed — antes, ela voltava ao lote e derrubava a tarefa de novo, para sempre.
  // XN31: sem a espera entre tentativas aqui — não há próxima tentativa a espaçar; a 3ª queda vira
  // falha definitiva assim que a reserva vence (as quedas 1ª→2ª→3ª já esperaram no lote).
  r.falhas += linhasAfetadas(
    await db.execute(sql`
      UPDATE mail_queue
         SET status = 'failed', last_error = ${F.erroInterrompido}, error_code = 'INTERROMPIDO',
             reserved_by = NULL, reserved_at = NULL
       WHERE status = 'pending'
         AND attempts >= ${F.maxTentativas}
         AND reserved_at IS NOT NULL
         AND reserved_at < (NOW() - INTERVAL ${F.reservaMinutos} MINUTE)`),
  );

  // XN31: a que ainda espera a próxima tentativa fica de fora (e não ocupa vaga do lote).
  const reservadas = linhasAfetadas(
    await db.execute(sql`
      UPDATE mail_queue
         SET reserved_by = ${bilhete}, reserved_at = NOW()
       WHERE status = 'pending'
         AND attempts < ${F.maxTentativas}
         AND ${condicaoDoLote(opcoes.ignorarEspera === true)}
       ORDER BY id ASC
       LIMIT ${sql.raw(String(teto))}`),
  );
  if (reservadas < 1) return r;

  // Só os metadados do lote (carga1-01 do núcleo; carga1-01/02 da revisão da etapa 3): o corpo de
  // cada mensagem (MEDIUMTEXT, até 16 MB; um comunicado com imagem colada tem ~1 MB por destinatário)
  // é lido na hora de enviá-la, uma linha por vez — o lote de 300 inteiro na memória passava do heap
  // da unit (256 MB) — e a rodada para num teto de bytes.
  const linhas = await db
    .select({
      id: q.id,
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

  // XN31 (V2-R1): o `reserved_at` de uma linha do lote solta SEM ser tentada (o SIGTERM, o teto do
  // "Processar agora" e a retida do resto do lote, XN27). O lote da tarefa só tem linhas que já
  // passaram da espera: soltas, voltam livres. Com `ignorarEspera`, o lote traz também as que ainda
  // esperavam, e a reserva do lote apagou a marca delas: a que tem tentativa gasta ganha a marca de
  // novo (a espera recomeça agora — fica maior, nunca menor), senão a tarefa a tentaria na rodada
  // seguinte sem que ninguém a tivesse tentado.
  const marcaDaSoltura = opcoes.ignorarEspera === true ? sql`IF(attempts > 0, NOW(), NULL)` : sql`NULL`;

  /** Solta as reservas do lote que ainda não foram reivindicadas (o resto da rodada). */
  const soltarORestoDoLote = async () =>
    linhasAfetadas(
      await db.execute(sql`
        UPDATE mail_queue SET reserved_by = NULL, reserved_at = ${marcaDaSoltura}
         WHERE reserved_by = ${bilhete} AND status = 'pending'`),
    );

  // XA20 e carga1-01/02 da etapa 3: o teto de tempo e o de bytes do "Processar agora" (a tarefa não
  // passa nenhum dos dois). Passado um deles, o resto do lote é solto pelo soltarORestoDoLote
  // (docs/porte-nucleo.md §21.5).
  const fimDoTeto = opcoes.tetoMs !== undefined ? performance.now() + opcoes.tetoMs : Infinity;
  const tetoBytes = opcoes.tetoBytes ?? Infinity;
  let bytesDaRodada = 0;

  for (const linha of linhas) {
    if (opcoes.parar?.aborted) {
      await soltarORestoDoLote();
      break;
    }
    if (performance.now() > fimDoTeto) {
      // XA20: o teto passou; solta a reserva das que não foram enviadas.
      await soltarORestoDoLote();
      break;
    }
    if (bytesDaRodada > 0 && bytesDaRodada + Number(linha.bytes ?? 0) > tetoBytes) {
      // carga1-01/02: o teto de bytes da rodada; o resto fica para a próxima.
      await soltarORestoDoLote();
      break;
    }
    // Reivindica a linha na hora de enviar: renova reserved_at (a janela de
    // 10 min vale POR LINHA), troca o bilhete pelo da linha (0 linhas =
    // alguém a roubou) e já conta a tentativa (carga2-01: se a tarefa cair
    // com a mensagem em voo, a queda gastou uma).
    const bilheteLinha = randomBytes(8).toString('hex');
    const minha = linhasAfetadas(
      await db.execute(sql`
        UPDATE mail_queue SET reserved_by = ${bilheteLinha}, reserved_at = NOW(), attempts = attempts + 1
         WHERE id = ${linha.id} AND reserved_by = ${bilhete} AND status = 'pending'`),
    );
    if (minha < 1) continue;
    const tentativas = Number(linha.tentativas);
    const daLinha = and(eq(q.id, linha.id), eq(q.reservedBy, bilheteLinha));
    bytesDaRodada += Math.max(1, Number(linha.bytes ?? 0));

    // O corpo desta linha, e só dela.
    const [mensagem] = await db
      .select({ para: q.toEmail, assunto: q.subject, html: q.bodyHtml })
      .from(q)
      .where(daLinha)
      .limit(1);
    if (!mensagem) continue;
    let html = mensagem.html;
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

    const envio = await enviarEmail(db, config, mensagem.para, mensagem.assunto, html, {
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
      // Não é culpa da mensagem: volta para a fila sem gastar tentativa (a contada ao reivindicar volta).
      // XN31: e sem a marca da espera (reserved_at nulo) — não há tentativa a poupar, e a mensagem sai
      // na rodada seguinte ao conserto da configuração.
      await db
        .update(q)
        .set({
          attempts: tentativas,
          lastError: erro,
          errorCode: envio.codigo,
          reservedBy: null,
          reservedAt: null,
        })
        .where(daLinha);
      r.retidos++;
      // carga2-02 (XN27): a configuração vale para todas; as outras do lote ficam retidas com o mesmo
      // código e erro, sem uma conversa (um AUTH recusado) por linha. Ninguém as tentou: com
      // `ignorarEspera`, a que esperava a próxima tentativa continua esperando (V2-R1).
      r.retidos += linhasAfetadas(
        await db.execute(sql`
          UPDATE mail_queue SET last_error = ${erro}, error_code = ${envio.codigo},
                                reserved_by = NULL, reserved_at = ${marcaDaSoltura}
           WHERE reserved_by = ${bilhete} AND status = 'pending'`),
      );
      break;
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
        // XN31: a marca da última tentativa (o relógio do banco): a próxima só depois da espera. O PHP
        // limpa as duas colunas; com `reserved_by` nulo, a marca nunca é tomada por uma reserva viva.
        reservedAt: final ? null : sql`NOW()`,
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
 * código, inclusive as que só esperam nova tentativa). E, novo (XN31), as que
 * esperam a próxima tentativa e quando a primeira volta ao lote.
 */
export async function estatisticaDaFila(db: Db): Promise<Nucleo.EstatisticaFila> {
  const e: Nucleo.EstatisticaFila = {
    pendentes: 0,
    enviados: 0,
    falhas: 0,
    retidos: 0,
    esperando: 0,
    proximaTentativa: null,
  };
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
    // XN31 (ver1-carga-02): as que esperam a próxima tentativa e quando a primeira volta.
    Object.assign(e, await esperaDaFila(db));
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
