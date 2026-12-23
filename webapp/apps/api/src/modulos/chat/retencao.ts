/**
 * Rotina `chat-retencao` (docs/porte-chat.md §3.6; §10, item 20 do plano;
 * D1 e D4 — padrões a confirmar pelo dono): cumpre o retention_days de cada
 * canal, que a tela do PHP mostrava e nada cumpria (PDC8), e limpa os anexos
 * e o texto das mensagens já excluídas.
 *
 * Roda por `node dist/tarefas.js chat-retencao`, com o executor único, a
 * trava do MariaDB e o registro de execução do núcleo. Registro e journal só
 * com contagens: nenhum texto, nome, canal ou arquivo.
 *
 * Nada de anexo para trás (porte-chat.md §14.1): antes de apagar qualquer
 * linha, a rotina confere que pode apagar na pasta dos anexos (no VPS, a
 * unificar-tarefa@chat-retencao só grava ali, pela ReadWritePaths do
 * complemento dela); sem isso, sai com erro sem tocar no banco. Cada lote
 * apaga os arquivos dos seus anexos DENTRO da transação, antes do COMMIT
 * (carga1-01): o processo morto no meio da rodada (timeout da unit, OOM,
 * desligamento) deixa no máximo linhas sem arquivo, que a rodada seguinte
 * apaga — nunca arquivo sem linha. Um arquivo que existe e não sai desfaz o
 * lote (as linhas voltam e continuam achando o arquivo) e termina a rotina
 * com erro (a unit fica em "failed" e o monitoramento avisa). SIGTERM/SIGINT
 * no comando param entre um lote e outro.
 *
 * Os lotes andam por um cursor na ordem do índice (channel_id, created_at)
 * (carga1-02): cada linha do canal é lida uma vez por rodada, em vez de
 * cada lote recomeçar do início do canal. As raízes do lote são relidas sob
 * trava dentro da transação (carga1-05): uma resposta gravada entre a
 * escolha e o DELETE segura a raiz, e nenhuma resposta sai pelo ON DELETE
 * CASCADE sem passar pela limpeza dos anexos.
 *
 * E as notificações do chat do canal criadas antes do limite saem também
 * (seg1-01): a cópia do trecho que o PHP gravava em notifications.message
 * (e o aviso de uma mensagem que já não existe) não sobrevive à retenção —
 * numa passada só pela tabela por rodada, não uma por canal (carga2-03). A
 * varredura das excluídas apaga, antes de zerar o texto, os avisos que
 * apontam para cada uma ou carregam o trecho dela (seg2-01: os `dm` e
 * `thread` que o PHP gravou também). A conversa direta não tem prazo (como
 * no PHP): a mensagem direta que continua existindo fica com o aviso.
 */
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import type { RaizesDeArquivo } from '../../nucleo/arquivos/raizes';
import type { DeclaracaoTarefa } from '../../nucleo/tarefas/tipos';
import { apagarArquivos, pastaDosAnexos, raizesDoChat } from './anexos';
import { comoDb } from './comum';
import { linhas } from './consultas';
import {
  apagarAnexosDasMensagens,
  apagarAvisosDasMensagens,
  APAGAR_TEXTO_DA_EXCLUIDA,
  mensagensDosAvisos,
} from './mensagens';

/** Mensagens por transação. */
export const LOTE = 500;
/** Agenda proposta (OnCalendar do systemd, fuso do servidor). */
export const AGENDA_RETENCAO = '*-*-* 03:40';

export interface ContagensRetencao {
  canais: number;
  respostas: number;
  raizes: number;
  /** Anexos (linhas) das mensagens apagadas ou limpas. */
  anexos: number;
  /** Arquivos desses anexos apagados do disco (o que já não existia não conta). */
  arquivosApagados: number;
  excluidasLimpas: number;
  /**
   * Notificações do chat apagadas: as vencidas dos canais com prazo (seg1-01)
   * e as das excluídas limpas na rodada (seg2-01).
   */
  notificacoes: number;
}

/**
 * A rotina não pôde cumprir o prazo sem deixar arquivo para trás, ou parou
 * por um sinal do sistema. O executor do núcleo escreve só o `name` e o
 * `code` no journal (nunca a mensagem).
 */
export class FalhaDaRetencao extends Error {
  override readonly name = 'RetencaoChat';
  constructor(
    readonly code: 'SEM_PASTA' | 'PASTA_SEM_GRAVACAO' | 'ANEXOS_NAO_APAGADOS' | 'INTERROMPIDA',
    readonly causa?: string,
  ) {
    super(code);
  }
}

const lista = (ids: readonly number[]) =>
  sql.join(
    ids.map((i) => sql`${i}`),
    sql`, `,
  );

/**
 * `parent_id IN (...)` em pedaços de 100 valores. Abaixo do
 * eq_range_index_dive_limit (200 por padrão) o otimizador mede cada valor no
 * índice; acima disso estima pela estatística de parent_id, que, com quase
 * tudo NULL (innodb_stats_method=nulls_equal), vira "a tabela inteira" e leva
 * a varrer o índice todo a cada lote — e, com LOCK IN SHARE MODE, a travar
 * cada linha lida, isto é, o chat inteiro.
 */
const PEDACO_POR_PAI = 100;
async function porPai<T>(t: Db, pais: readonly number[], consulta: (pais: SQL) => SQL): Promise<T[]> {
  const todas: T[] = [];
  for (let i = 0; i < pais.length; i += PEDACO_POR_PAI) {
    todas.push(...(await linhas<T>(t, consulta(lista(pais.slice(i, i + PEDACO_POR_PAI))))));
  }
  return todas;
}

/** O que a rodada carrega de um lote a outro. */
interface Rodada {
  db: Db;
  raizes: RaizesDeArquivo;
  simular: boolean;
  sinal: AbortSignal | undefined;
  c: ContagensRetencao;
  /** Arquivos que existiam e não saíram (o lote que os tinha foi desfeito). */
  naoApagados: number;
}

/** Entre um lote e outro: o comando recebeu SIGTERM/SIGINT? */
function conferirParada(r: Rodada): void {
  if (r.sinal?.aborted) throw new FalhaDaRetencao('INTERROMPIDA');
}

/**
 * Um lote numa transação: `trabalho` apaga linhas e devolve os tokens dos
 * arquivos dos anexos que saíram; os arquivos são apagados do disco antes do
 * COMMIT. Um arquivo que existe e não sai desfaz o lote inteiro.
 */
async function lote(r: Rodada, trabalho: (t: Db) => Promise<string[]>): Promise<void> {
  const feito = await r.db.transaction(async (tx) => {
    const tokens = await trabalho(comoDb(tx));
    const { apagados, falhas } = await apagarArquivos(r.raizes, tokens);
    if (falhas > 0) {
      r.naoApagados += falhas;
      throw new FalhaDaRetencao('ANEXOS_NAO_APAGADOS');
    }
    return { anexos: tokens.length, apagados };
  });
  r.c.anexos += feito.anexos;
  r.c.arquivosApagados += feito.apagados;
}

/** Cursor na ordem do índice (channel_id, created_at): a última linha lida. */
interface Cursor {
  criadaEm: string;
  id: number;
}

/** `m` depois do cursor, na ordem (created_at, id) — a faixa do índice, sem reler o começo do canal. */
function depoisDe(cursor: Cursor | null): SQL {
  return cursor
    ? sql` AND (m.created_at > ${cursor.criadaEm} OR (m.created_at = ${cursor.criadaEm} AND m.id > ${cursor.id}))`
    : sql``;
}

/**
 * As respostas antigas de um canal (lote): o reply_count da raiz desconta as
 * que não estavam excluídas; os anexos saem (linha e arquivo).
 */
async function apagarRespostas(r: Rodada, canal: number, dias: number): Promise<void> {
  let cursor: Cursor | null = null;
  for (;;) {
    conferirParada(r);
    const escolhidas: { id: number; parent_id: number; deleted_at: string | null; created_at: string }[] =
      await linhas(
        r.db,
        sql`SELECT m.id, m.parent_id, m.deleted_at, m.created_at FROM chat_messages m FORCE INDEX (idx_chat_msg_channel)
             WHERE m.channel_id = ${canal} AND m.created_at < NOW() - INTERVAL ${dias} DAY${depoisDe(cursor)}
               AND m.parent_id IS NOT NULL
             ORDER BY m.created_at, m.id LIMIT ${LOTE}`,
      );
    if (escolhidas.length === 0) break;
    const ultima = escolhidas[escolhidas.length - 1]!;
    cursor = { criadaEm: String(ultima.created_at), id: Number(ultima.id) };
    if (r.simular) {
      r.c.respostas += escolhidas.length;
      continue;
    }
    const ids = escolhidas.map((l) => Number(l.id));
    const desconto = new Map<number, number>();
    for (const l of escolhidas) {
      if (l.deleted_at === null)
        desconto.set(Number(l.parent_id), (desconto.get(Number(l.parent_id)) ?? 0) + 1);
    }
    await lote(r, async (t) => {
      const tokens = await apagarAnexosDasMensagens(t, ids);
      await t.execute(sql`DELETE FROM chat_messages WHERE id IN (${lista(ids)})`);
      for (const [raiz, quantas] of desconto) {
        await t.execute(sql`UPDATE chat_messages SET reply_count = GREATEST(CAST(reply_count AS SIGNED) - ${quantas}, 0)
          WHERE id = ${raiz}`);
      }
      return tokens;
    });
    r.c.respostas += ids.length;
  }
}

/** As raízes antigas de um canal que não têm mais respostas (a thread sai inteira com a última, D1). */
async function apagarRaizes(r: Rodada, canal: number, dias: number): Promise<void> {
  const recente = sql`NOW() - INTERVAL ${dias} DAY`;
  let cursor: Cursor | null = null;
  for (;;) {
    conferirParada(r);
    const escolhidas: { id: number; created_at: string }[] = await linhas(
      r.db,
      sql`SELECT m.id, m.created_at FROM chat_messages m FORCE INDEX (idx_chat_msg_channel)
           WHERE m.channel_id = ${canal} AND m.created_at < ${recente}${depoisDe(cursor)}
             AND m.parent_id IS NULL
             AND NOT EXISTS (SELECT 1 FROM chat_messages r WHERE r.parent_id = m.id AND r.created_at >= ${recente})
           ORDER BY m.created_at, m.id LIMIT ${LOTE}`,
    );
    if (escolhidas.length === 0) break;
    const ultima = escolhidas[escolhidas.length - 1]!;
    cursor = { criadaEm: String(ultima.created_at), id: Number(ultima.id) };
    if (r.simular) {
      r.c.raizes += escolhidas.length;
      continue;
    }
    const candidatas = escolhidas.map((l) => Number(l.id));
    let apagadas = 0;
    let respostas = 0;
    await lote(r, async (t) => {
      // carga1-05: as raízes sob trava; quem respondeu entre a escolha e
      // aqui já gravou (a resposta segura a raiz pela chave estrangeira até
      // o COMMIT dela) e aparece na releitura travada; quem responder depois
      // espera esta transação.
      await linhas(t, sql`SELECT id FROM chat_messages WHERE id IN (${lista(candidatas)}) FOR UPDATE`);
      const comRecente = new Set(
        (
          await porPai<{ parent_id: number }>(
            t,
            candidatas,
            (pais) => sql`SELECT parent_id FROM chat_messages FORCE INDEX (idx_chat_msg_parent)
                 WHERE parent_id IN (${pais}) AND created_at >= ${recente}
                 LOCK IN SHARE MODE`,
          )
        ).map((l) => Number(l.parent_id)),
      );
      const ids = candidatas.filter((id) => !comRecente.has(id));
      if (ids.length === 0) return [];
      // Respostas que ainda restem (nenhuma, fora de corrida) saem contadas e
      // com os anexos, não caladas pelo ON DELETE CASCADE.
      const filhas = (
        await porPai<{ id: number }>(
          t,
          ids,
          (pais) => sql`SELECT id FROM chat_messages FORCE INDEX (idx_chat_msg_parent)
               WHERE parent_id IN (${pais}) LOCK IN SHARE MODE`,
        )
      ).map((l) => Number(l.id));
      const tokens = await apagarAnexosDasMensagens(t, [...ids, ...filhas]);
      // Reações, menções e favoritos saem pela chave estrangeira (ON DELETE CASCADE).
      await t.execute(sql`DELETE FROM chat_messages WHERE id IN (${lista(ids)})`);
      apagadas = ids.length;
      respostas = filhas.length;
      return tokens;
    });
    r.c.raizes += apagadas;
    r.c.respostas += respostas;
  }
}

/** Notificações lidas por consulta na passada pela tabela. */
export const LOTE_NOTIFICACOES = 2000;

/** O link de todo aviso do chat: o do canal, sozinho (conversa direta) ou com `#...` (menção e thread). */
const LINK_DO_CHAT = /^index\.php\?m=chat&page=chat&channel_id=(\d+)(?:#.*)?$/;

/**
 * As notificações do chat dos canais com prazo criadas antes do limite de
 * cada um (seg1-01) — gravadas pelo PHP ou pelo app, com o link
 * `index.php?m=chat&page=chat&channel_id=<canal>` (conversa direta) ou ele
 * com `#msg-<id>` (menção e thread). carga2-03: notifications só tem índice
 * em (user_id, read_at), e procurar pelo link de cada canal lia a tabela
 * inteira uma vez por canal; agora é uma passada só pela chave, em lotes, e o
 * canal sai do link. O limite de cada canal vem do relógio do banco.
 */
async function apagarNotificacoes(r: Rodada): Promise<void> {
  const limites = new Map(
    (
      await linhas<{ id: number; limite: string }>(
        r.db,
        sql`SELECT id, NOW() - INTERVAL retention_days DAY AS limite FROM chat_channels
             WHERE retention_days IS NOT NULL AND retention_days > 0`,
      )
    ).map((l) => [Number(l.id), String(l.limite)]),
  );
  if (limites.size === 0) return;
  let cursor = 0;
  for (;;) {
    conferirParada(r);
    const ls = await linhas<{ id: number; link: string | null; created_at: string }>(
      r.db,
      sql`SELECT id, link, created_at FROM notifications
           WHERE id > ${cursor} AND module = 'chat' ORDER BY id LIMIT ${LOTE_NOTIFICACOES}`,
    );
    if (ls.length === 0) break;
    cursor = Number(ls[ls.length - 1]!.id);
    const ids: number[] = [];
    for (const l of ls) {
      const canal = LINK_DO_CHAT.exec(l.link ?? '')?.[1];
      const limite = canal === undefined ? undefined : limites.get(Number(canal));
      // Os dois no formato do banco ('AAAA-MM-DD hh:mm:ss'): a ordem do texto é a do tempo.
      if (limite !== undefined && String(l.created_at) < limite) ids.push(Number(l.id));
    }
    if (ids.length === 0) continue;
    if (!r.simular) await r.db.execute(sql`DELETE FROM notifications WHERE id IN (${lista(ids)})`);
    r.c.notificacoes += ids.length;
  }
}

/**
 * As mensagens já excluídas (pelo app ou pelo PHP) que ainda têm anexo ou
 * texto (D4). Anda pelo índice de deleted_at com cursor (deleted_at, id):
 * cada excluída é lida uma vez por rodada, sem varrer a tabela inteira.
 */
async function limparExcluidas(r: Rodada): Promise<void> {
  const comTexto = APAGAR_TEXTO_DA_EXCLUIDA ? sql`m.content <> ''` : sql`FALSE`;
  let cursor: { excluidaEm: string; id: number } | null = null;
  for (;;) {
    conferirParada(r);
    const depois: SQL = cursor
      ? sql` AND (m.deleted_at > ${cursor.excluidaEm} OR (m.deleted_at = ${cursor.excluidaEm} AND m.id > ${cursor.id}))`
      : sql``;
    const escolhidas: { id: number; deleted_at: string }[] = await linhas(
      r.db,
      sql`SELECT m.id, m.deleted_at FROM chat_messages m FORCE INDEX (idx_chat_msg_deleted)
           WHERE m.deleted_at IS NOT NULL${depois}
             AND (${comTexto} OR EXISTS (SELECT 1 FROM chat_message_attachments a WHERE a.message_id = m.id))
           ORDER BY m.deleted_at, m.id LIMIT ${LOTE}`,
    );
    if (escolhidas.length === 0) break;
    const ultima = escolhidas[escolhidas.length - 1]!;
    cursor = { excluidaEm: String(ultima.deleted_at), id: Number(ultima.id) };
    const ids = escolhidas.map((l) => Number(l.id));
    if (r.simular) {
      r.c.excluidasLimpas += ids.length;
      continue;
    }
    await lote(r, async (t) => {
      const tokens = await apagarAnexosDasMensagens(t, ids);
      // seg2-01: os avisos que apontam para elas ou carregam o trecho delas
      // (o `dm` e o `thread` que o PHP gravou), achados pelo texto de antes.
      r.c.notificacoes += await apagarAvisosDasMensagens(t, await mensagensDosAvisos(t, ids));
      if (APAGAR_TEXTO_DA_EXCLUIDA) {
        await t.execute(
          sql`UPDATE chat_messages SET content = '' WHERE id IN (${lista(ids)}) AND content <> ''`,
        );
      }
      return tokens;
    });
    r.c.excluidasLimpas += ids.length;
  }
}

/** A linha do journal com as contagens (antes de um erro: o registro da execução guarda só a falha). */
function linhaDasContagens(r: Rodada): string {
  const c = r.c;
  return (
    `tarefa=chat-retencao canais=${c.canais} respostas=${c.respostas} raizes=${c.raizes} ` +
    `anexos=${c.anexos} arquivosApagados=${c.arquivosApagados} arquivosNaoApagados=${r.naoApagados} ` +
    `excluidasLimpas=${c.excluidasLimpas} notificacoes=${c.notificacoes}`
  );
}

export const tarefaRetencao: DeclaracaoTarefa = {
  nome: 'chat-retencao',
  agenda: AGENDA_RETENCAO,
  async executar(ctx) {
    const { db } = ctx.banco;
    const raizes = raizesDoChat(ctx.config);
    if (!ctx.simular) {
      const pasta = await pastaDosAnexos(raizes);
      if (pasta === 'sem_pasta') throw new FalhaDaRetencao('SEM_PASTA');
      if (typeof pasta === 'object') {
        ctx.linha(`tarefa=chat-retencao pasta_dos_anexos=sem_gravacao codigo=${pasta.codigo}`);
        throw new FalhaDaRetencao('PASTA_SEM_GRAVACAO', pasta.codigo);
      }
    }
    const canais = await linhas<{ id: number; retention_days: number }>(
      db,
      sql`SELECT id, retention_days FROM chat_channels WHERE retention_days IS NOT NULL AND retention_days > 0 ORDER BY id`,
    );
    const r: Rodada = {
      db,
      raizes,
      simular: ctx.simular,
      sinal: ctx.sinal,
      naoApagados: 0,
      c: {
        canais: canais.length,
        respostas: 0,
        raizes: 0,
        anexos: 0,
        arquivosApagados: 0,
        excluidasLimpas: 0,
        notificacoes: 0,
      },
    };
    try {
      for (const canal of canais) {
        const dias = Number(canal.retention_days);
        await apagarRespostas(r, Number(canal.id), dias);
        await apagarRaizes(r, Number(canal.id), dias);
      }
      await apagarNotificacoes(r);
      await limparExcluidas(r);
    } catch (e) {
      // O que já saiu (lotes confirmados, com os arquivos) vai para o journal
      // antes do erro.
      if (e instanceof FalhaDaRetencao) ctx.linha(linhaDasContagens(r));
      throw e;
    }
    return { situacao: 'ok', motivo: null, contagens: { ...r.c } };
  },
};
