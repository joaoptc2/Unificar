/**
 * Gravações das mensagens — o porte de ApiController (sendMessage,
 * editMessage, deleteMessage, toggleReaction, pinMessage, processMentions)
 * com as regras e os textos do PHP (docs/porte-chat.md CH17–CH26) e as
 * divergências XC1, XC4, XC5, XC7, XC18, XC19 e XC21. Toda gravação de
 * várias linhas roda numa transação, notificações inclusive: ou tudo, ou
 * nada (o PHP grava a resposta antes do aviso e responde 500 se ele falhar:
 * PDC7, o título longo, até a U6 de 23/12/2026).
 *
 * Nada aqui loga o texto da mensagem, o nome de ninguém ou o nome do anexo.
 */
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { Chat } from '@unificar/shared';
import { notificar } from '../../nucleo/notificacoes';
import { comoDb, comRetentativa, RecusaChat, type Pessoa, type Pode } from './comum';
import {
  acharCanal,
  afetadas,
  contarFixadas,
  ehMembro,
  idInserido,
  idsDosMembrosAtivos,
  linhas,
  marcarLida,
  mensagemLeve,
  type CanalBruto,
} from './consultas';
import type { PresencaChat } from './presenca';
import {
  conteudoDaMensagem,
  janelaDeExclusao,
  janelaEmTexto,
  MENCOES_COLETIVAS,
  escaparLike,
  mbSubstr,
  tituloDoAviso,
  tokensDeMencao,
} from './regras';

const M = Chat.MENSAGENS_CHAT;

/**
 * D4 (padrão a confirmar pelo dono): a mensagem excluída perde o texto na
 * hora (`content = ''`), além do anexo. Com `false`, o texto fica como no PHP
 * (a exclusão continua lógica nos dois casos).
 */
export const APAGAR_TEXTO_DA_EXCLUIDA = true;

/**
 * seg1-01 (padrão a confirmar pelo dono; §10, item 20): as notificações do
 * chat não levam trecho da mensagem — só o título ("X enviou uma mensagem",
 * "X mencionou você em #canal", "X respondeu sua mensagem em #canal"). O
 * PHP grava em notifications.message os primeiros 100 (conversa direta e
 * thread) ou 120 (menção) caracteres, e essa cópia ficava no sino depois da
 * exclusão (D4), da edição e da retenção (D1). Com `true`, o trecho volta
 * como no PHP. Nos dois casos, a exclusão da mensagem e a varredura das
 * excluídas apagam os avisos que apontam para ela e os que carregam o
 * trecho dela, inclusive os de conversa direta e de thread gravados pelo
 * PHP (`apagarAvisosDasMensagens`, seg2-01); a retenção apaga os avisos
 * vencidos dos canais com prazo. A conversa direta não tem prazo (as
 * configurações do canal recusam `direct`, como no PHP): o trecho de uma
 * mensagem direta que continua existindo fica até a limpeza do núcleo.
 */
export const TRECHO_NAS_NOTIFICACOES = false;

/**
 * seg1-03/carga1-04 (XC15): tokens distintos de menção processados por
 * mensagem, na ordem em que aparecem; o resto é ignorado. O PHP faz uma
 * consulta por token sem teto (o pedido só cai pelo max_execution_time de
 * 120 s, ocupando um worker); no processo único do Node isso segurava uma
 * conexão do pool numa transação por segundos.
 */
export const MENCOES_MAX_POR_MENSAGEM = 50;

/** Chaves de settings da janela de exclusão (AdminController::saveSettings). */
export const CHAVE_JANELA = 'chat.delete_window_seconds';
export const CHAVE_EXCECAO_MODERADOR = 'chat.moderator_bypass_delete_window';

export const linkDoCanal = (canal: number) => `index.php?m=chat&page=chat&channel_id=${canal}`;
export const linkDaMensagem = (canal: number, mensagem: number) => `${linkDoCanal(canal)}#msg-${mensagem}`;

/** O trecho que vai em notifications.message (null sem TRECHO_NAS_NOTIFICACOES). */
function trechoDoAviso(texto: string, n: number): string | null {
  return TRECHO_NAS_NOTIFICACOES ? mbSubstr(texto, n) : null;
}

export interface ContextoMensagem {
  db: Db;
  presenca: PresencaChat;
  pessoa: Pessoa;
  pode: Pode;
}

// ---------------------------------------------------------------------------
// Envio (CH17)
// ---------------------------------------------------------------------------

/**
 * As conferências do envio que não dependem do corpo, na ordem do PHP:
 * canal válido, membro, somente leitura e modo lento (os dois últimos, salvo
 * moderador). A rota do anexo as faz antes de receber o arquivo.
 */
export async function conferirCanalDoEnvio(ctx: ContextoMensagem, canalId: number): Promise<CanalBruto> {
  const canal = canalId > 0 ? await acharCanal(ctx.db, canalId) : null;
  if (!canal || canal.arquivado) throw new RecusaChat(400, 'canal_invalido', M.canalInvalido);
  if (!(await ehMembro(ctx.db, canal.id, ctx.pessoa.id)))
    throw new RecusaChat(403, 'nao_membro', M.naoMembro);
  const moderador = await ctx.pode('chat.moderate');
  if (canal.somenteLeitura && !moderador) throw new RecusaChat(403, 'somente_leitura', M.somenteLeitura);
  if (canal.modoLento > 0 && !moderador) {
    const [l] = await linhas<{ s: number | null }>(
      ctx.db,
      sql`SELECT TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS s FROM chat_messages
           WHERE channel_id = ${canal.id} AND user_id = ${ctx.pessoa.id} AND deleted_at IS NULL`,
    );
    const desde = l?.s === null || l?.s === undefined ? null : Number(l.s);
    if (desde !== null && desde < canal.modoLento) {
      throw new RecusaChat(429, 'modo_lento', M.modoLento(canal.modoLento - desde));
    }
  }
  return canal;
}

export interface PaiDoEnvio {
  /** A mensagem respondida (o aviso vai para o autor dela). */
  respondida: { id: number; autorId: number | null };
  /** A raiz da thread (respostas sempre na raiz). */
  raiz: number;
}

/** Texto vazio sem anexo e o pai da resposta (ApiController:77-97). */
export async function conferirConteudo(
  ctx: ContextoMensagem,
  canal: CanalBruto,
  conteudo: string,
  temAnexo: boolean,
  respostaA: number | null,
): Promise<PaiDoEnvio | null> {
  if (conteudo === '' && !temAnexo) throw new RecusaChat(422, 'vazia', M.mensagemVazia);
  if (!respostaA) return null;
  const pai = await mensagemLeve(ctx.db, respostaA);
  if (!pai || pai.canalId !== canal.id || pai.excluida)
    throw new RecusaChat(422, 'pai_invalido', M.paiInvalido);
  const raiz = pai.paiId ?? pai.id;
  if (!canal.threads) throw new RecusaChat(403, 'threads', M.threadsDesativadas);
  return { respondida: { id: pai.id, autorId: pai.autorId }, raiz };
}

export interface AnexoParaGravar {
  token: string;
  nomeOriginal: string;
  mime: string;
  bytes: number;
}

/**
 * Grava a mensagem já conferida: a linha, o reply_count da raiz, o anexo, a
 * leitura do remetente, as menções e os avisos — numa transação. Devolve o id.
 */
export async function gravarMensagem(
  ctx: ContextoMensagem,
  canal: CanalBruto,
  conteudo: string,
  pai: PaiDoEnvio | null,
  anexo: AnexoParaGravar | null,
  mencoesEscolhidas: readonly number[],
): Promise<number> {
  const remetente = ctx.pessoa;
  // Os online do @here vêm do Redis, antes da transação.
  const membrosAtivos = await idsDosMembrosAtivos(ctx.db, canal.id);
  const online = new Set(await ctx.presenca.online(membrosAtivos));
  // Os candidatos das menções numa consulta só, antes da transação (seg1-03).
  const mencoes = await resolverMencoes(ctx.db, canal.id, conteudo);
  const id = await comRetentativa(() =>
    ctx.db.transaction(async (tx) => {
      const t = comoDb(tx);
      const r = await t.execute(sql`INSERT INTO chat_messages (channel_id, user_id, parent_id, content, type)
      VALUES (${canal.id}, ${remetente.id}, ${pai?.raiz ?? null}, ${conteudo}, ${conteudo === '' && anexo ? 'file' : 'text'})`);
      const mensagemId = idInserido(r);
      if (pai)
        await t.execute(sql`UPDATE chat_messages SET reply_count = reply_count + 1 WHERE id = ${pai.raiz}`);
      if (anexo) {
        await t.execute(sql`INSERT INTO chat_message_attachments
        (message_id, user_id, original_name, file_path, file_type, file_size, created_at)
        VALUES (${mensagemId}, ${remetente.id}, ${anexo.nomeOriginal}, ${anexo.token}, ${anexo.mime}, ${anexo.bytes}, NOW())`);
      }
      await marcarLida(t, canal.id, remetente.id, mensagemId);
      await processarMencoes(
        t,
        canal,
        remetente,
        conteudo,
        mensagemId,
        mencoes,
        membrosAtivos,
        online,
        mencoesEscolhidas,
      );

      if (canal.tipo === 'direct') {
        const outros = membrosAtivos.filter((u) => u !== remetente.id);
        if (outros.length > 0) {
          await notificar(t, {
            destinatarios: outros,
            modulo: 'chat',
            tipo: 'dm',
            titulo: tituloDoAviso(M.avisoDm(remetente.nome)),
            mensagem: trechoDoAviso(conteudo !== '' ? conteudo : M.avisoDmArquivo, 100),
            link: linkDoCanal(canal.id),
          });
        }
      } else if (
        pai &&
        pai.respondida.autorId &&
        pai.respondida.autorId !== remetente.id &&
        // seg1-02 (XC33, PDC20): quem saiu do canal ou foi removido dele não
        // recebe mais o aviso (nem o trecho) das respostas às suas mensagens
        // antigas; o PHP manda sem conferir.
        membrosAtivos.includes(pai.respondida.autorId)
      ) {
        await notificar(t, {
          destinatarios: [pai.respondida.autorId],
          modulo: 'chat',
          tipo: 'thread',
          titulo: tituloDoAviso(M.avisoThread(remetente.nome, canal.nome ?? '')),
          mensagem: trechoDoAviso(conteudo, 100),
          link: linkDaMensagem(canal.id, pai.respondida.id),
        });
      }
      return mensagemId;
    }),
  );
  await ctx.presenca.tocar(remetente.id);
  return id;
}

/** Um token de menção resolvido antes da transação: coletiva, ou os candidatos (membros ativos). */
type MencaoResolvida =
  | { chave: string; grupo: 'channel' | 'here' }
  | { chave: string; grupo: null; candidatos: { id: number; porLogin: boolean }[] };

/**
 * Os tokens de menção da mensagem (até MENCOES_MAX_POR_MENSAGEM distintos,
 * na ordem do texto) com os candidatos de cada um — os membros ativos do
 * canal cujo login (LOWER(username)) é a chave ou cujo nome sem espaços é a
 * chave sem pontos, as mesmas comparações do PHP — numa consulta só (UNION
 * ALL, um bloco por token), fora da transação do envio.
 */
async function resolverMencoes(db: Db, canalId: number, conteudo: string): Promise<MencaoResolvida[]> {
  const tokens = tokensDeMencao(conteudo)
    .filter((t) => t.chave !== '')
    .slice(0, MENCOES_MAX_POR_MENSAGEM);
  const resolvidas: MencaoResolvida[] = tokens.map(({ chave }) => {
    const grupo = MENCOES_COLETIVAS[chave];
    return grupo ? { chave, grupo } : { chave, grupo: null, candidatos: [] };
  });
  const blocos = resolvidas.flatMap((r, i) =>
    r.grupo
      ? []
      : [
          sql`SELECT ${i} AS i, u.id, (LOWER(u.username) = ${r.chave}) AS por_login
                FROM users u
                INNER JOIN chat_channel_members cm ON cm.user_id = u.id AND cm.channel_id = ${canalId}
               WHERE u.active = 1
                 AND (LOWER(REPLACE(u.name, ' ', '')) = ${r.chave.replace(/\./g, '')} OR LOWER(u.username) = ${r.chave})`,
        ],
  );
  if (blocos.length === 0) return resolvidas;
  const ls = await linhas<{ i: number; id: number; por_login: number }>(
    db,
    sql`${sql.join(blocos, sql` UNION ALL `)} ORDER BY i, id`,
  );
  for (const l of ls) {
    const r = resolvidas[Number(l.i)];
    if (r && !r.grupo) r.candidatos.push({ id: Number(l.id), porLogin: Number(l.por_login) === 1 });
  }
  return resolvidas;
}

/**
 * processMentions (CH25) com a XC1: candidatos só entre os membros do canal;
 * o id que a tela mandou para o token vence (fid2-01); sem ele, o login
 * exato; sem login, o nome sem espaços vale se for de um membro só. Na
 * conversa direta, a menção é gravada e o aviso fica só o do `dm` (XC18).
 * Os candidatos já vêm resolvidos (resolverMencoes): aqui só gravações.
 */
async function processarMencoes(
  t: Db,
  canal: CanalBruto,
  remetente: Pessoa,
  conteudo: string,
  mensagemId: number,
  mencoes: readonly MencaoResolvida[],
  membrosAtivos: readonly number[],
  online: ReadonlySet<number>,
  escolhidas: readonly number[],
): Promise<void> {
  if (mencoes.length === 0) return;
  const direta = canal.tipo === 'direct';
  const onde = direta ? M.ondeDireta : `#${canal.nome ?? ''}`;
  const link = linkDaMensagem(canal.id, mensagemId);
  const trecho = trechoDoAviso(conteudo, 120);
  const avisados = new Set<number>([remetente.id]);
  const escolhidasSet = new Set(escolhidas);
  const linhasDeMencao: SQL[] = [];

  for (const r of mencoes) {
    if (r.grupo) {
      linhasDeMencao.push(sql`(${mensagemId}, NULL, ${r.grupo}, NOW())`);
      const alvo = r.grupo === 'here' ? membrosAtivos.filter((u) => online.has(u)) : membrosAtivos;
      const novos = alvo.filter((u) => !avisados.has(u));
      for (const u of novos) avisados.add(u);
      if (novos.length > 0 && !direta) {
        await notificar(t, {
          destinatarios: novos,
          modulo: 'chat',
          tipo: 'mention',
          titulo: tituloDoAviso(M.avisoMencaoGrupo(remetente.nome, r.chave, onde)),
          mensagem: trecho,
          link,
        });
      }
      continue;
    }
    const candidatos = r.candidatos;
    // fid2-01 (XC1): o id escolhido no autocompletar vence — o token que a
    // tela insere é o NOME de quem foi escolhido, e esse nome pode ser o
    // login de outro membro (ou o de um homônimo criado antes, que o LIMIT 1
    // sem ORDER BY do PHP pegava). O login exato vence só quando a tela não
    // mandou id para aquele token.
    const indicados = candidatos.filter((c) => escolhidasSet.has(c.id));
    const porLogin = candidatos.filter((c) => c.porLogin);
    let escolhido: number | null = null;
    if (indicados.length === 1) {
      escolhido = indicados[0]!.id;
    } else if (porLogin.length === 1) {
      escolhido = porLogin[0]!.id;
    } else if (candidatos.length === 1) {
      escolhido = candidatos[0]!.id;
    }
    if (escolhido === null || avisados.has(escolhido)) continue;
    avisados.add(escolhido);
    linhasDeMencao.push(sql`(${mensagemId}, ${escolhido}, 'user', NOW())`);
    if (!direta) {
      await notificar(t, {
        destinatarios: [escolhido],
        modulo: 'chat',
        tipo: 'mention',
        titulo: tituloDoAviso(M.avisoMencao(remetente.nome, onde)),
        mensagem: trecho,
        link,
      });
    }
  }
  if (linhasDeMencao.length > 0) {
    await t.execute(sql`INSERT INTO chat_mentions (message_id, user_id, type, created_at)
      VALUES ${sql.join(linhasDeMencao, sql`, `)}`);
  }
}

/** O que a limpeza dos avisos precisa saber de uma mensagem, lido ANTES de o texto sair (D4). */
export interface MensagemDosAvisos {
  id: number;
  canalId: number;
  paiId: number | null;
  autorId: number | null;
  conteudo: string;
  editada: boolean;
  criadaEm: string;
  direta: boolean;
}

/** As mensagens (com o texto de agora) para apagarAvisosDasMensagens. */
export async function mensagensDosAvisos(
  db: Db | Pick<Db, 'execute'>,
  ids: readonly number[],
): Promise<MensagemDosAvisos[]> {
  if (ids.length === 0) return [];
  const ls = await linhas<Record<string, unknown>>(
    db,
    sql`SELECT m.id, m.channel_id, m.parent_id, m.user_id, m.content, m.is_edited, m.created_at, c.type
          FROM chat_messages m INNER JOIN chat_channels c ON c.id = m.channel_id
         WHERE m.id IN (${sql.join(
           ids.map((i) => sql`${i}`),
           sql`, `,
         )})`,
  );
  return ls.map((l) => ({
    id: Number(l.id),
    canalId: Number(l.channel_id),
    paiId: l.parent_id === null ? null : Number(l.parent_id),
    autorId: l.user_id === null ? null : Number(l.user_id),
    conteudo: typeof l.content === 'string' ? l.content : '',
    editada: Number(l.is_edited) === 1,
    criadaEm: String(l.created_at),
    direta: l.type === 'direct',
  }));
}

/** Pedaços de ids por consulta (o `user_id IN (...)` anda pelo idx_notif_user). */
const IDS_POR_CONSULTA = 500;
const lista = (ids: readonly (number | string)[]) =>
  sql.join(
    ids.map((i) => sql`${i}`),
    sql`, `,
  );

/**
 * vc-seg-01: quanto o aviso com trecho que o PHP grava pode vir depois da
 * mensagem que o gerou. É o mesmo pedido do envio (a mensagem, o anexo, as
 * menções e o aviso, em sequência): segundos, no pior caso.
 */
export const ATRASO_MAX_DO_AVISO_S = 60;

/**
 * vc-seg-01: mensagem editada — o trecho do aviso é o texto de antes da
 * edição, que não se sabe mais. Vale só a hora: até 2 s depois dela, e um
 * aviso por destinatário (o primeiro).
 */
export const JANELA_DA_EDITADA_S = 2;

/** O trecho que o PHP grava no aviso (sendMessage): 100 caracteres; no `dm`, o arquivo sem texto. */
function trechoDoPhp(conteudo: string, tipo: 'dm' | 'thread'): string {
  return mbSubstr(conteudo !== '' ? conteudo : tipo === 'dm' ? M.avisoDmArquivo : '', 100);
}

/**
 * Os avisos com trecho que o PHP gravou para a mensagem `m` sem apontar para
 * ela (seg2-01) — e que não podem ser de outra mensagem viva (vc-seg-01).
 * O aviso não guarda o id da mensagem; ele é reconhecido:
 *
 *  - pela conversa: o `dm` vai aos outros membros da direta, com o link do
 *    canal; o `thread` vai ao autor da mensagem respondida (a raiz ou uma
 *    resposta da mesma thread), com o link dela (`#msg-<respondida>`) — o
 *    par destinatário e link é conferido, não só o prefixo do canal;
 *  - pelo texto e pela hora: o trecho igual aos 100 primeiros caracteres e
 *    criado até ATRASO_MAX_DO_AVISO_S depois da mensagem; na editada (o
 *    trecho é o texto antigo), só a hora, até JANELA_DA_EDITADA_S, e um por
 *    destinatário;
 *  - e por não poder ser de outra mensagem viva da mesma conversa: fica o
 *    aviso que uma mensagem não excluída poderia ter gerado — criada até
 *    ATRASO_MAX_DO_AVISO_S antes dele, com o mesmo trecho ou editada (o
 *    trecho dela é desconhecido).
 *
 * Duas mensagens iguais em menos de um minuto, ou uma editada seguida de
 * outra, não levam o aviso da que continua no canal: o que fica traz o
 * texto de uma mensagem que existe. Quando a outra também é excluída, a
 * exclusão dela apaga os dois.
 */
async function avisosComTrechoDa(
  db: Db | Pick<Db, 'execute'>,
  m: MensagemDosAvisos,
): Promise<{ id: number }[]> {
  let tipo: 'dm' | 'thread';
  let destinatarios: number[];
  let links: SQL;
  let daConversa: SQL;
  let doPar: (a: { user_id: number; link: string }) => boolean = () => true;
  if (m.direta) {
    tipo = 'dm';
    destinatarios = (
      await linhas<{ user_id: number }>(
        db,
        sql`SELECT user_id FROM chat_channel_members WHERE channel_id = ${m.canalId}`,
      )
    )
      .map((l) => Number(l.user_id))
      .filter((u) => u !== m.autorId);
    links = sql`n.link = ${linkDoCanal(m.canalId)}`;
    daConversa = sql`v.channel_id = ${m.canalId}`;
  } else if (m.paiId !== null) {
    tipo = 'thread';
    // A respondida é a raiz ou uma resposta dela (as duas telas respondem na
    // raiz; um pedido forjado pode apontar uma resposta, e o PHP grava a
    // resposta na raiz e o aviso no link da respondida).
    const daThread = await linhas<{ id: number; user_id: number | null }>(
      db,
      sql`SELECT id, user_id FROM chat_messages WHERE id = ${m.paiId}
          UNION ALL SELECT id, user_id FROM chat_messages WHERE parent_id = ${m.paiId}`,
    );
    const autorDe = new Map<number, number>();
    for (const l of daThread) if (l.user_id !== null) autorDe.set(Number(l.id), Number(l.user_id));
    destinatarios = [...new Set(autorDe.values())].filter((u) => u !== m.autorId);
    const prefixo = `${linkDoCanal(m.canalId)}#msg-`;
    links = sql`n.link LIKE ${`${escaparLike(prefixo)}%`}`;
    doPar = (a) => {
      const resto = a.link.slice(prefixo.length);
      return /^\d+$/.test(resto) && autorDe.get(Number(resto)) === Number(a.user_id);
    };
    daConversa = sql`v.channel_id = ${m.canalId} AND v.parent_id = ${m.paiId}`;
  } else {
    return [];
  }
  if (destinatarios.length === 0) return [];
  const trechoDaViva =
    tipo === 'dm'
      ? sql`LEFT(IF(v.content = '', ${M.avisoDmArquivo}, v.content), 100)`
      : sql`LEFT(v.content, 100)`;
  const atraso = sql.raw(String(ATRASO_MAX_DO_AVISO_S));
  const janela = m.editada
    ? sql`n.created_at <= ${m.criadaEm} + INTERVAL ${sql.raw(String(JANELA_DA_EDITADA_S))} SECOND`
    : sql`n.message = ${trechoDoPhp(m.conteudo, tipo)} AND n.created_at <= ${m.criadaEm} + INTERVAL ${atraso} SECOND`;
  let achados: { id: number; user_id: number; link: string }[] = [];
  for (let i = 0; i < destinatarios.length; i += IDS_POR_CONSULTA) {
    achados.push(
      ...(await linhas<{ id: number; user_id: number; link: string }>(
        db,
        sql`SELECT n.id, n.user_id, n.link FROM notifications n
             WHERE n.user_id IN (${lista(destinatarios.slice(i, i + IDS_POR_CONSULTA))})
               AND n.module = 'chat' AND n.type = ${tipo} AND ${links}
               AND n.message IS NOT NULL AND n.created_at >= ${m.criadaEm} AND ${janela}
               AND NOT EXISTS (
                 SELECT 1 FROM chat_messages v
                  WHERE ${daConversa} AND v.deleted_at IS NULL AND v.id <> ${m.id}
                    AND v.created_at <= n.created_at
                    AND v.created_at >= n.created_at - INTERVAL ${atraso} SECOND
                    AND (v.is_edited = 1 OR ${trechoDaViva} = n.message))
             ORDER BY n.created_at, n.id`,
      )),
    );
  }
  achados = achados.filter(doPar);
  if (m.editada) {
    const vistos = new Set<number>();
    achados = achados.filter((a) => {
      const u = Number(a.user_id);
      if (vistos.has(u)) return false;
      vistos.add(u);
      return true;
    });
  }
  return achados.map((a) => ({ id: Number(a.id) }));
}

/**
 * Exclusão (seg1-01, seg2-01, D4): os avisos do chat que apontam para a
 * mensagem ou carregam o trecho dela saem junto — a mensagem não existe
 * mais. São três:
 *
 *  - os que apontam para ela (link `...#msg-<id>`): as menções (do PHP, com
 *    o trecho, ou do app) e os avisos de resposta que o autor dela recebeu;
 *  - o `dm` da conversa direta (link do canal, sem fragmento), que o PHP
 *    gravava com os 100 primeiros caracteres;
 *  - o `thread` que o autor da mensagem respondida recebeu (link
 *    `...#msg-<respondida>`), idem.
 *
 * Os dois últimos não apontam para a mensagem: são achados como diz
 * `avisosComTrechoDa` (vc-seg-01), sem levar o aviso de uma mensagem que
 * continua no canal.
 *
 * carga2-03: notifications só tem índice em (user_id, read_at); toda busca
 * vai com `user_id IN (...)` — os mencionados, o autor, o outro lado, os
 * autores da thread —, nunca pela tabela inteira. A exceção é a menção
 * coletiva (@channel/@here), cujo aviso foi a quem era membro na hora: só
 * nela o link é procurado sem o destinatário (rara: só a exclusão de uma
 * mensagem com @channel lê a tabela). Os ids são lidos antes e o DELETE vai
 * pela chave.
 */
export async function apagarAvisosDasMensagens(
  db: Db | Pick<Db, 'execute'>,
  mensagens: readonly MensagemDosAvisos[],
): Promise<number> {
  if (mensagens.length === 0) return 0;
  const ids = mensagens.map((m) => m.id);
  const mencoes = await linhas<{ message_id: number; user_id: number | null }>(
    db,
    sql`SELECT message_id, user_id FROM chat_mentions WHERE message_id IN (${lista(ids)})`,
  );
  const coletivas = new Set(mencoes.filter((m) => m.user_id === null).map((m) => Number(m.message_id)));
  const aApagar = new Set<number>();
  const juntar = (ls: { id: number }[]) => {
    for (const l of ls) aApagar.add(Number(l.id));
  };

  // 1. Os que apontam para a mensagem.
  const linksColetivos = mensagens
    .filter((m) => coletivas.has(m.id))
    .map((m) => linkDaMensagem(m.canalId, m.id));
  if (linksColetivos.length > 0) {
    juntar(
      await linhas<{ id: number }>(
        db,
        sql`SELECT id FROM notifications WHERE module = 'chat' AND link IN (${lista(linksColetivos)})`,
      ),
    );
  }
  const individuais = mensagens.filter((m) => !coletivas.has(m.id));
  if (individuais.length > 0) {
    const destinatarios = new Set<number>();
    for (const m of individuais) if (m.autorId !== null) destinatarios.add(m.autorId);
    for (const l of mencoes) if (l.user_id !== null) destinatarios.add(Number(l.user_id));
    const links = individuais.map((m) => linkDaMensagem(m.canalId, m.id));
    const todos = [...destinatarios];
    for (let i = 0; i < todos.length; i += IDS_POR_CONSULTA) {
      juntar(
        await linhas<{ id: number }>(
          db,
          sql`SELECT id FROM notifications
               WHERE user_id IN (${lista(todos.slice(i, i + IDS_POR_CONSULTA))})
                 AND module = 'chat' AND link IN (${lista(links)})`,
        ),
      );
    }
  }

  // 2 e 3. Os que carregam o trecho: o `dm` da conversa direta e o `thread` da resposta.
  for (const m of mensagens) juntar(await avisosComTrechoDa(db, m));

  const todos = [...aApagar];
  for (let i = 0; i < todos.length; i += IDS_POR_CONSULTA) {
    await db.execute(
      sql`DELETE FROM notifications WHERE id IN (${lista(todos.slice(i, i + IDS_POR_CONSULTA))})`,
    );
  }
  return todos.length;
}

// ---------------------------------------------------------------------------
// Edição (CH20)
// ---------------------------------------------------------------------------

export async function editarMensagem(ctx: ContextoMensagem, id: number, bruto: string): Promise<string> {
  const conteudo = conteudoDaMensagem(bruto);
  if (id <= 0 || conteudo === '') throw new RecusaChat(422, 'validacao', M.dadosInvalidos);
  const m = await mensagemLeve(ctx.db, id);
  if (!m || m.excluida || m.autorId !== ctx.pessoa.id || m.tipo === 'system') {
    throw new RecusaChat(403, 'permissao', M.semPermissaoEditar);
  }
  if (!(await ehMembro(ctx.db, m.canalId, ctx.pessoa.id)))
    throw new RecusaChat(403, 'nao_membro', M.naoMembro);
  // seg2-04: a exclusão confirmada entre a leitura e aqui ganha — a edição
  // não grava texto numa mensagem já excluída (que perdeu o texto, D4).
  const r = await ctx.db.execute(
    sql`UPDATE chat_messages SET content = ${conteudo}, is_edited = 1, edited_at = NOW()
         WHERE id = ${id} AND deleted_at IS NULL`,
  );
  if (afetadas(r) === 0) throw new RecusaChat(404, 'nao_encontrada', M.mensagemNaoEncontrada);
  return conteudo;
}

// ---------------------------------------------------------------------------
// Exclusão (CH21, D4)
// ---------------------------------------------------------------------------

export interface ConfigDaJanela {
  janela: number;
  excecaoModerador: boolean;
}

/** Message::deleteWindowSeconds + moderatorBypassesWindow, a partir dos valores crus de settings. */
export function configDaJanela(
  janelaCrua: string | undefined,
  excecaoCrua: string | undefined,
): ConfigDaJanela {
  return { janela: janelaDeExclusao(janelaCrua), excecaoModerador: excecaoCrua === '1' };
}

/**
 * deleteMessage: moderador num canal de que participa ou público, ou o
 * autor membro com chat.delete; a janela pelo relógio do banco (o moderador
 * só passa dela com a exceção); exclusão lógica, reply_count da raiz − 1 e,
 * no app, o anexo e o texto apagados (D4). Devolve o pai e os tokens dos
 * arquivos a apagar do disco depois da transação.
 */
export async function excluirMensagem(
  ctx: ContextoMensagem,
  id: number,
  janela: ConfigDaJanela,
): Promise<{ paiId: number | null; arquivos: string[] }> {
  const m = id > 0 ? await mensagemLeve(ctx.db, id) : null;
  if (!m || m.excluida) throw new RecusaChat(404, 'nao_encontrada', M.mensagemNaoEncontrada);
  const dono = m.autorId === ctx.pessoa.id;
  const membro = await ehMembro(ctx.db, m.canalId, ctx.pessoa.id);
  let moderador = false;
  if (await ctx.pode('chat.moderate')) {
    moderador = membro || (await acharCanal(ctx.db, m.canalId))?.tipo === 'public';
  }
  if (!moderador && !(dono && membro && (await ctx.pode('chat.delete')))) {
    throw new RecusaChat(403, 'permissao', M.semPermissaoExcluir);
  }
  const ignoraJanela = moderador && janela.excecaoModerador;
  const dentro = janela.janela > 0 && m.idadeSegundos !== null && m.idadeSegundos <= janela.janela;
  if (!ignoraJanela && !dentro) {
    throw new RecusaChat(
      403,
      'janela',
      janela.janela > 0 ? M.janelaExclusao(janelaEmTexto(janela.janela)) : M.exclusaoDesabilitada,
      { code: 'DELETE_WINDOW' },
    );
  }
  // O texto de antes da exclusão: a limpeza dos avisos acha por ele o
  // trecho que o PHP gravou (seg2-01).
  const dosAvisos = await mensagensDosAvisos(ctx.db, [id]);
  const arquivos = await comRetentativa(() =>
    ctx.db.transaction(async (tx) => {
      const t = comoDb(tx);
      // seg2-03: só quem de fato excluiu (a linha ainda viva) desconta a raiz
      // e apaga o anexo; a segunda exclusão simultânea recebe 404.
      const r = await t.execute(
        APAGAR_TEXTO_DA_EXCLUIDA
          ? sql`UPDATE chat_messages SET deleted_at = NOW(), is_pinned = 0, content = '' WHERE id = ${id} AND deleted_at IS NULL`
          : sql`UPDATE chat_messages SET deleted_at = NOW(), is_pinned = 0 WHERE id = ${id} AND deleted_at IS NULL`,
      );
      if (afetadas(r) === 0) throw new RecusaChat(404, 'nao_encontrada', M.mensagemNaoEncontrada);
      if (m.paiId) {
        // O CAST: reply_count é INT UNSIGNED, e `0 - 1` dá ER 1690 em qualquer
        // sql_mode — um contador já desviado (do PHP, PDC25) bloqueava a
        // exclusão da última resposta.
        await t.execute(
          sql`UPDATE chat_messages SET reply_count = GREATEST(CAST(reply_count AS SIGNED) - 1, 0) WHERE id = ${m.paiId}`,
        );
      }
      return apagarAnexosDasMensagens(t, [id]);
    }),
  );
  await apagarAvisosDasMensagens(ctx.db, dosAvisos);
  return { paiId: m.paiId, arquivos };
}

/** Apaga as linhas dos anexos das mensagens e devolve os tokens dos arquivos (o disco é limpo depois da transação). */
export async function apagarAnexosDasMensagens(t: Db, ids: readonly number[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const lista = sql.join(
    ids.map((i) => sql`${i}`),
    sql`, `,
  );
  const ls = await linhas<{ file_path: string }>(
    t,
    sql`SELECT file_path FROM chat_message_attachments WHERE message_id IN (${lista})`,
  );
  if (ls.length > 0)
    await t.execute(sql`DELETE FROM chat_message_attachments WHERE message_id IN (${lista})`);
  return ls.map((l) => l.file_path);
}

// ---------------------------------------------------------------------------
// Reações (CH22, XC19) e fixados (CH23)
// ---------------------------------------------------------------------------

/** toggleReaction: alterna sem 500 em corrida (DELETE e, se nada saiu, INSERT IGNORE). */
export async function alternarReacao(
  ctx: ContextoMensagem,
  mensagemId: number,
  emoji: string,
): Promise<'added' | 'removed'> {
  const m = await mensagemLeve(ctx.db, mensagemId);
  if (!m || m.excluida || !(await ehMembro(ctx.db, m.canalId, ctx.pessoa.id))) {
    throw new RecusaChat(404, 'nao_encontrada', M.mensagemNaoEncontrada);
  }
  return comRetentativa(() =>
    ctx.db.transaction(async (tx) => {
      const t = comoDb(tx);
      const saiu = afetadas(
        await t.execute(sql`DELETE FROM chat_message_reactions
        WHERE message_id = ${mensagemId} AND user_id = ${ctx.pessoa.id} AND emoji = ${emoji}`),
      );
      if (saiu === 0) {
        await t.execute(sql`INSERT IGNORE INTO chat_message_reactions (message_id, user_id, emoji, created_at)
        VALUES (${mensagemId}, ${ctx.pessoa.id}, ${emoji}, NOW())`);
      }
      await t.execute(sql`UPDATE chat_messages
        SET reaction_count = (SELECT COUNT(*) FROM chat_message_reactions WHERE message_id = ${mensagemId}),
            updated_at = NOW()
      WHERE id = ${mensagemId}`);
      return saiu === 0 ? 'added' : 'removed';
    }),
  );
}

/** pinMessage (o chat.moderate já conferido pela rota): membro, alterna, limite do canal. */
export async function alternarFixada(
  ctx: ContextoMensagem,
  mensagemId: number,
): Promise<{ fixada: boolean; fixadas: number }> {
  const m = mensagemId > 0 ? await mensagemLeve(ctx.db, mensagemId) : null;
  if (!m || m.excluida) throw new RecusaChat(404, 'nao_encontrada', M.mensagemNaoEncontrada);
  if (!(await ehMembro(ctx.db, m.canalId, ctx.pessoa.id)))
    throw new RecusaChat(403, 'nao_membro', M.naoMembro);
  let fixada: boolean;
  if (m.fixada) {
    await ctx.db.execute(
      sql`UPDATE chat_messages SET is_pinned = 0, pinned_by = NULL, pinned_at = NULL WHERE id = ${mensagemId}`,
    );
    fixada = false;
  } else {
    const canal = await acharCanal(ctx.db, m.canalId);
    const max = canal?.maxFixadas ?? 50;
    if (max > 0 && (await contarFixadas(ctx.db, m.canalId)) >= max) {
      throw new RecusaChat(422, 'limite', M.limiteFixadas(max));
    }
    await ctx.db.execute(
      sql`UPDATE chat_messages SET is_pinned = 1, pinned_by = ${ctx.pessoa.id}, pinned_at = NOW() WHERE id = ${mensagemId}`,
    );
    fixada = true;
  }
  return { fixada, fixadas: await contarFixadas(ctx.db, m.canalId) };
}
