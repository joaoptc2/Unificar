/**
 * Os e-mails do despacho de um comunicado ou de uma pesquisa (RHC31, RHC37,
 * RHC46) — revisão 2, carga2-01 e carga2-02 (docs/porte-rh-parte-c.md §19):
 *
 *  - a marca `emailed_at` é tomada sozinha, num UPDATE que se confirma na
 *    hora (`... WHERE emailed_at IS NULL`: dois pedidos ao mesmo tempo, um só
 *    despacha). Os e-mails vão DEPOIS, fora de transação, em INSERTs de
 *    várias linhas: a linha do comunicado não fica presa enquanto milhares
 *    de mensagens entram na fila (antes, a leitura de quem abria o
 *    comunicado — o INSERT em `rh_announcement_reads`, que confere a chave
 *    estrangeira — esperava o despacho inteiro, e a conexão ficava tomada);
 *  - uma falha no meio devolve a marca (`emailed_at = NULL`) e o próximo
 *    salvamento refaz só quem ainda não está na fila daquele item (o
 *    `ref_type`/`ref_id` da mensagem); se o processo morre no meio, a marca
 *    fica e o resto não sai (XR243);
 *  - o corpo é o mesmo para todos: montado uma vez, sem as imagens embutidas
 *    (`data:`) e com teto em bytes (`corpoParaEmail`), para que um comunicado
 *    de 2 MB não vire 2 MB por destinatário na fila (o PHP copia o corpo
 *    inteiro em cada linha, PDR233).
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { emailValidoPhp, Nucleo, RH, trimPhp } from '@unificar/shared';
import { afetadas, linhas } from './comum';

/** Linhas por INSERT na fila (cada uma leva o corpo inteiro, já com teto). */
export const EMAILS_POR_INSERT = 200;

export interface DespachoDeEmails {
  tabela: 'rh_announcements' | 'rh_surveys';
  id: number;
  refTipo: 'announcement' | 'survey';
  assunto: string;
  destinatarios: ReadonlyArray<{ email: string; nome: string | null }>;
  /** Montado uma vez, só se a marca foi tomada e há destinatário. */
  html: () => Promise<string>;
}

/** mb_substr($t, 0, $n) do assunto da fila (MailQueue::enqueue). */
function cortarAssunto(t: string): string {
  const cps = Array.from(t);
  const n = Nucleo.FILA_EMAIL.assuntoMax;
  return cps.length <= n ? t : cps.slice(0, n).join('');
}

/**
 * Toma a marca, enfileira em lotes e devolve quantos e-mails entraram (sem
 * vazios, repetidos — minúsculas, aparado — nem endereços que o filtro do
 * PHP recusa, como o `MailQueue::enqueueMany`).
 */
export async function enfileirarDespacho(db: Db, d: DespachoDeEmails): Promise<number> {
  const tabela = sql.raw(d.tabela);
  const tomou = afetadas(
    await db.execute(sql`UPDATE ${tabela} SET emailed_at = NOW() WHERE id = ${d.id} AND emailed_at IS NULL`),
  );
  if (tomou === 0 || d.destinatarios.length === 0) return 0;
  try {
    const html = await d.html();
    const naFila = new Set(
      linhas<{ e: string }>(
        await db.execute(
          sql`SELECT LOWER(to_email) AS e FROM mail_queue WHERE ref_type = ${d.refTipo} AND ref_id = ${d.id}`,
        ),
      ).map((l) => trimPhp(String(l.e))),
    );
    const vistos = new Set<string>();
    const novos: { para: string; nome: string | null }[] = [];
    for (const x of d.destinatarios) {
      const para = trimPhp(x.email);
      const chave = para.toLowerCase();
      if (chave === '' || vistos.has(chave)) continue;
      vistos.add(chave);
      if (!emailValidoPhp(para) || naFila.has(chave)) continue;
      novos.push({ para, nome: x.nome });
    }
    const assunto = cortarAssunto(d.assunto);
    for (let i = 0; i < novos.length; i += EMAILS_POR_INSERT) {
      const lote = novos.slice(i, i + EMAILS_POR_INSERT);
      await db.execute(sql`
        INSERT INTO mail_queue (to_email, to_name, subject, body_html, module, ref_type, ref_id, is_test)
        VALUES ${sql.join(
          lote.map((m) => sql`(${m.para}, ${m.nome}, ${assunto}, ${html}, 'rh', ${d.refTipo}, ${d.id}, 0)`),
          sql`, `,
        )}`);
    }
    return novos.length;
  } catch (e) {
    await db.execute(sql`UPDATE ${tabela} SET emailed_at = NULL WHERE id = ${d.id}`).catch(() => undefined);
    throw e;
  }
}

const IMG_EMBUTIDA = /<img\b[^>]*\bsrc\s*=\s*(["']?)\s*data:[^>]*>/gi;

/**
 * O corpo que vai no e-mail: sem as imagens embutidas em `data:` (que o
 * portal mostra) e, acima do teto em bytes, nada do corpo — o aviso de que o
 * texto está no portal, com o botão da casca (carga2-02).
 */
export function corpoParaEmail(corpo: string, aviso: string): { corpo: string; cortado: boolean } {
  const semImagens = corpo.replace(IMG_EMBUTIDA, '');
  if (Buffer.byteLength(semImagens, 'utf8') <= RH.LIMITES_RH_PARTE_C.bytesCorpoEmail) {
    return { corpo: semImagens, cortado: false };
  }
  return { corpo: `<p>${aviso}</p>`, cortado: true };
}
