/**
 * Gravações das mensagens — o porte de ApiController (sendMessage,
 * editMessage, deleteMessage, toggleReaction, pinMessage, processMentions)
 * com as regras e os textos do PHP (docs/porte-chat.md CH17–CH26) e as
 * divergências XC1, XC4, XC5, XC7, XC18, XC19 e XC21. Toda gravação de
 * várias linhas roda numa transação, notificações inclusive: ou tudo, ou
 * nada (o PHP gravava a resposta e respondia 500 se o aviso falhasse, PDC7).
 *
 * Nada aqui loga o texto da mensagem, o nome de ninguém ou o nome do anexo.
 */
import { sql } from 'drizzle-orm';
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

/** Chaves de settings da janela de exclusão (AdminController::saveSettings). */
export const CHAVE_JANELA = 'chat.delete_window_seconds';
export const CHAVE_EXCECAO_MODERADOR = 'chat.moderator_bypass_delete_window';

const linkDoCanal = (canal: number) => `index.php?m=chat&page=chat&channel_id=${canal}`;
const linkDaMensagem = (canal: number, mensagem: number) => `${linkDoCanal(canal)}#msg-${mensagem}`;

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
            mensagem: mbSubstr(conteudo !== '' ? conteudo : M.avisoDmArquivo, 100),
            link: linkDoCanal(canal.id),
          });
        }
      } else if (pai && pai.respondida.autorId && pai.respondida.autorId !== remetente.id) {
        await notificar(t, {
          destinatarios: [pai.respondida.autorId],
          modulo: 'chat',
          tipo: 'thread',
          titulo: tituloDoAviso(M.avisoThread(remetente.nome, canal.nome ?? '')),
          mensagem: mbSubstr(conteudo, 100),
          link: linkDaMensagem(canal.id, pai.respondida.id),
        });
      }
      return mensagemId;
    }),
  );
  await ctx.presenca.tocar(remetente.id);
  return id;
}

/**
 * processMentions (CH25) com a XC1: candidatos só entre os membros do canal;
 * o login exato vence; sem login, o nome sem espaços vale se for de um
 * membro só — ou, com homônimos, se a tela mandou o id escolhido. Na
 * conversa direta, a menção é gravada e o aviso fica só o do `dm` (XC18).
 */
async function processarMencoes(
  t: Db,
  canal: CanalBruto,
  remetente: Pessoa,
  conteudo: string,
  mensagemId: number,
  membrosAtivos: readonly number[],
  online: ReadonlySet<number>,
  escolhidas: readonly number[],
): Promise<void> {
  const tokens = tokensDeMencao(conteudo);
  if (tokens.length === 0) return;
  const direta = canal.tipo === 'direct';
  const onde = direta ? M.ondeDireta : `#${canal.nome ?? ''}`;
  const link = linkDaMensagem(canal.id, mensagemId);
  const trecho = mbSubstr(conteudo, 120);
  const avisados = new Set<number>([remetente.id]);
  const escolhidasSet = new Set(escolhidas);

  for (const { chave } of tokens) {
    if (chave === '') continue;
    const grupo = MENCOES_COLETIVAS[chave];
    if (grupo) {
      await t.execute(sql`INSERT INTO chat_mentions (message_id, user_id, type, created_at)
        VALUES (${mensagemId}, NULL, ${grupo}, NOW())`);
      const alvo = grupo === 'here' ? membrosAtivos.filter((u) => online.has(u)) : membrosAtivos;
      const novos = alvo.filter((u) => !avisados.has(u));
      for (const u of novos) avisados.add(u);
      if (novos.length > 0 && !direta) {
        await notificar(t, {
          destinatarios: novos,
          modulo: 'chat',
          tipo: 'mention',
          titulo: tituloDoAviso(M.avisoMencaoGrupo(remetente.nome, chave, onde)),
          mensagem: trecho,
          link,
        });
      }
      continue;
    }
    const agulha = chave.replace(/\./g, '');
    const candidatos = await linhas<{ id: number; por_login: number }>(
      t,
      sql`SELECT u.id, (LOWER(u.username) = ${chave}) AS por_login
            FROM users u
            INNER JOIN chat_channel_members cm ON cm.user_id = u.id AND cm.channel_id = ${canal.id}
           WHERE u.active = 1 AND (LOWER(REPLACE(u.name, ' ', '')) = ${agulha} OR LOWER(u.username) = ${chave})
           ORDER BY u.id`,
    );
    const porLogin = candidatos.filter((c) => Number(c.por_login) === 1);
    let escolhido: number | null = null;
    if (porLogin.length === 1) {
      escolhido = Number(porLogin[0]!.id);
    } else if (candidatos.length === 1) {
      escolhido = Number(candidatos[0]!.id);
    } else {
      const indicados = candidatos.filter((c) => escolhidasSet.has(Number(c.id)));
      if (indicados.length === 1) escolhido = Number(indicados[0]!.id);
    }
    if (escolhido === null || avisados.has(escolhido)) continue;
    avisados.add(escolhido);
    await t.execute(sql`INSERT INTO chat_mentions (message_id, user_id, type, created_at)
      VALUES (${mensagemId}, ${escolhido}, 'user', NOW())`);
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
  await ctx.db.execute(
    sql`UPDATE chat_messages SET content = ${conteudo}, is_edited = 1, edited_at = NOW() WHERE id = ${id}`,
  );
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
  const arquivos = await comRetentativa(() =>
    ctx.db.transaction(async (tx) => {
      const t = comoDb(tx);
      await t.execute(
        APAGAR_TEXTO_DA_EXCLUIDA
          ? sql`UPDATE chat_messages SET deleted_at = NOW(), is_pinned = 0, content = '' WHERE id = ${id}`
          : sql`UPDATE chat_messages SET deleted_at = NOW(), is_pinned = 0 WHERE id = ${id}`,
      );
      if (m.paiId) {
        await t.execute(
          sql`UPDATE chat_messages SET reply_count = GREATEST(reply_count - 1, 0) WHERE id = ${m.paiId}`,
        );
      }
      return apagarAnexosDasMensagens(t, [id]);
    }),
  );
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
