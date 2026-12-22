/**
 * Rotina `chat-retencao` (docs/porte-chat.md §3.6; §10, item 20 do plano;
 * D1 e D4 — padrões a confirmar pelo dono): cumpre o retention_days de cada
 * canal, que a tela do PHP mostrava e nada cumpria (PDC8), e limpa os anexos
 * e o texto das mensagens já excluídas.
 *
 * Roda por `node dist/tarefas.js chat-retencao`, com o executor único, a
 * trava do MariaDB e o registro de execução do núcleo. Registro e journal só
 * com contagens: nenhum texto, nome, canal ou arquivo.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import type { DeclaracaoTarefa } from '../../nucleo/tarefas/tipos';
import { apagarArquivos, raizesDoChat } from './anexos';
import { comoDb } from './comum';
import { linhas } from './consultas';
import { apagarAnexosDasMensagens, APAGAR_TEXTO_DA_EXCLUIDA } from './mensagens';

/** Mensagens por transação. */
export const LOTE = 500;
/** Agenda proposta (OnCalendar do systemd, fuso do servidor). */
export const AGENDA_RETENCAO = '*-*-* 03:40';

export interface ContagensRetencao {
  canais: number;
  respostas: number;
  raizes: number;
  anexos: number;
  excluidasLimpas: number;
}

const lista = (ids: readonly number[]) =>
  sql.join(
    ids.map((i) => sql`${i}`),
    sql`, `,
  );

/**
 * As respostas antigas de um canal (lote): o reply_count da raiz desconta as
 * que não estavam excluídas; os anexos saem (linha agora, arquivo depois).
 */
async function apagarRespostas(
  db: Db,
  canal: number,
  dias: number,
  simular: boolean,
): Promise<{ n: number; arquivos: string[] }> {
  let n = 0;
  const arquivos: string[] = [];
  for (;;) {
    const lote = await linhas<{ id: number; parent_id: number; deleted_at: string | null }>(
      db,
      sql`SELECT id, parent_id, deleted_at FROM chat_messages
           WHERE channel_id = ${canal} AND parent_id IS NOT NULL
             AND created_at < NOW() - INTERVAL ${dias} DAY
           ORDER BY id LIMIT ${LOTE}`,
    );
    if (lote.length === 0) break;
    n += lote.length;
    if (simular) {
      if (lote.length < LOTE) break;
      // Simulação: conta o resto sem apagar.
      const [r] = await linhas<{ n: number }>(
        db,
        sql`SELECT COUNT(*) AS n FROM chat_messages WHERE channel_id = ${canal} AND parent_id IS NOT NULL
             AND created_at < NOW() - INTERVAL ${dias} DAY AND id > ${lote[lote.length - 1]!.id}`,
      );
      n += Number(r?.n ?? 0);
      break;
    }
    const ids = lote.map((l) => Number(l.id));
    const desconto = new Map<number, number>();
    for (const l of lote) {
      if (l.deleted_at === null)
        desconto.set(Number(l.parent_id), (desconto.get(Number(l.parent_id)) ?? 0) + 1);
    }
    await db.transaction(async (tx) => {
      const t = comoDb(tx);
      arquivos.push(...(await apagarAnexosDasMensagens(t, ids)));
      await t.execute(sql`DELETE FROM chat_messages WHERE id IN (${lista(ids)})`);
      for (const [raiz, quantas] of desconto) {
        await t.execute(sql`UPDATE chat_messages SET reply_count = GREATEST(CAST(reply_count AS SIGNED) - ${quantas}, 0)
          WHERE id = ${raiz}`);
      }
    });
  }
  return { n, arquivos };
}

/** As raízes antigas de um canal que não têm mais respostas (a thread sai inteira com a última, D1). */
async function apagarRaizes(
  db: Db,
  canal: number,
  dias: number,
  simular: boolean,
): Promise<{ n: number; arquivos: string[] }> {
  let n = 0;
  const arquivos: string[] = [];
  const selecao = (depoisDe: number) => sql`SELECT m.id FROM chat_messages m
       WHERE m.channel_id = ${canal} AND m.parent_id IS NULL AND m.id > ${depoisDe}
         AND m.created_at < NOW() - INTERVAL ${dias} DAY
         AND NOT EXISTS (SELECT 1 FROM chat_messages r WHERE r.parent_id = m.id
                          AND r.created_at >= NOW() - INTERVAL ${dias} DAY)
       ORDER BY m.id LIMIT ${LOTE}`;
  let cursor = 0;
  for (;;) {
    const lote = await linhas<{ id: number }>(db, selecao(simular ? cursor : 0));
    if (lote.length === 0) break;
    n += lote.length;
    const ids = lote.map((l) => Number(l.id));
    cursor = ids[ids.length - 1]!;
    if (simular) continue;
    await db.transaction(async (tx) => {
      const t = comoDb(tx);
      arquivos.push(...(await apagarAnexosDasMensagens(t, ids)));
      // Reações, menções e favoritos saem pela chave estrangeira (ON DELETE CASCADE).
      await t.execute(sql`DELETE FROM chat_messages WHERE id IN (${lista(ids)})`);
    });
  }
  return { n, arquivos };
}

/** As mensagens já excluídas (pelo app ou pelo PHP) que ainda têm anexo ou texto (D4). */
async function limparExcluidas(db: Db, simular: boolean): Promise<{ n: number; arquivos: string[] }> {
  let n = 0;
  const arquivos: string[] = [];
  const comTexto = APAGAR_TEXTO_DA_EXCLUIDA ? sql`m.content <> ''` : sql`FALSE`;
  let cursor = 0;
  for (;;) {
    const lote = await linhas<{ id: number }>(
      db,
      sql`SELECT m.id FROM chat_messages m
           WHERE m.deleted_at IS NOT NULL AND m.id > ${cursor}
             AND (${comTexto} OR EXISTS (SELECT 1 FROM chat_message_attachments a WHERE a.message_id = m.id))
           ORDER BY m.id LIMIT ${LOTE}`,
    );
    if (lote.length === 0) break;
    const ids = lote.map((l) => Number(l.id));
    cursor = ids[ids.length - 1]!;
    n += ids.length;
    if (simular) continue;
    await db.transaction(async (tx) => {
      const t = comoDb(tx);
      arquivos.push(...(await apagarAnexosDasMensagens(t, ids)));
      if (APAGAR_TEXTO_DA_EXCLUIDA) {
        await t.execute(
          sql`UPDATE chat_messages SET content = '' WHERE id IN (${lista(ids)}) AND content <> ''`,
        );
      }
    });
  }
  return { n, arquivos };
}

export const tarefaRetencao: DeclaracaoTarefa = {
  nome: 'chat-retencao',
  agenda: AGENDA_RETENCAO,
  async executar(ctx) {
    const { db } = ctx.banco;
    const raizes = raizesDoChat(ctx.config);
    const canais = await linhas<{ id: number; retention_days: number }>(
      db,
      sql`SELECT id, retention_days FROM chat_channels WHERE retention_days IS NOT NULL AND retention_days > 0 ORDER BY id`,
    );
    const c: ContagensRetencao = {
      canais: canais.length,
      respostas: 0,
      raizes: 0,
      anexos: 0,
      excluidasLimpas: 0,
    };
    const arquivos: string[] = [];
    for (const canal of canais) {
      const dias = Number(canal.retention_days);
      const r = await apagarRespostas(db, Number(canal.id), dias, ctx.simular);
      c.respostas += r.n;
      arquivos.push(...r.arquivos);
      const q = await apagarRaizes(db, Number(canal.id), dias, ctx.simular);
      c.raizes += q.n;
      arquivos.push(...q.arquivos);
    }
    const e = await limparExcluidas(db, ctx.simular);
    c.excluidasLimpas = e.n;
    arquivos.push(...e.arquivos);
    c.anexos = arquivos.length;
    if (!ctx.simular) await apagarArquivos(raizes, arquivos);
    return { situacao: 'ok', motivo: null, contagens: { ...c } };
  },
};
