/**
 * Consultas do chat — o porte de Channel, Message e User do PHP
 * (modules/chat/app/models), com só as colunas que a tela mostra (D7: sem o
 * e-mail das pessoas). As regras de ordem, de filtro e de contagem são as do
 * PHP, conferidas pelos diferenciais; a presença vem do Redis (XC8).
 */
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { Chat } from '@unificar/shared';
import type { PresencaChat } from './presenca';
import { escaparLike } from './regras';

/** As linhas de um SELECT cru (o mysql2 devolve [linhas, campos]). */
export async function linhas<T>(db: Db | Pick<Db, 'execute'>, consulta: SQL): Promise<T[]> {
  return ((await db.execute(consulta)) as unknown as [T[], unknown])[0];
}

/** Linhas afetadas de um UPDATE/DELETE/INSERT cru. */
export function afetadas(r: unknown): number {
  const cabecalho = (Array.isArray(r) ? r[0] : r) as { affectedRows?: number };
  return cabecalho?.affectedRows ?? 0;
}

export function idInserido(r: unknown): number {
  const cabecalho = (Array.isArray(r) ? r[0] : r) as { insertId?: number };
  return Number(cabecalho?.insertId ?? 0);
}

const flag = (v: unknown): boolean => Number(v) !== 0;
const numero = (v: unknown): number => Number(v ?? 0);
const ouNulo = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** O relógio do banco (o cursor da sincronização, XC6). */
export async function relogioDoBanco(db: Db): Promise<string> {
  const [l] = await linhas<{ agora: string }>(db, sql`SELECT NOW() AS agora`);
  return l!.agora;
}

// ---------------------------------------------------------------------------
// Canais e membros
// ---------------------------------------------------------------------------

export interface CanalBruto {
  id: number;
  nome: string | null;
  slug: string | null;
  descricao: string | null;
  tipo: Chat.TipoCanal;
  topico: string | null;
  criadoPor: number | null;
  arquivado: boolean;
  geral: boolean;
  somenteLeitura: boolean;
  retencaoDias: number | null;
  modoLento: number;
  maxFixadas: number;
  threads: boolean;
  categoriaId: number | null;
}

/** Channel::find. */
export async function acharCanal(db: Db, id: number): Promise<CanalBruto | null> {
  const [l] = await linhas<Record<string, unknown>>(
    db,
    sql`SELECT id, name, slug, description, type, topic, created_by, is_archived, is_general, is_readonly,
               retention_days, slow_mode_seconds, max_pinned, allow_threads, category_id
          FROM chat_channels WHERE id = ${id} LIMIT 1`,
  );
  if (!l) return null;
  return {
    id: Number(l.id),
    nome: (l.name as string | null) ?? null,
    slug: (l.slug as string | null) ?? null,
    descricao: (l.description as string | null) ?? null,
    tipo: l.type as Chat.TipoCanal,
    topico: (l.topic as string | null) ?? null,
    criadoPor: ouNulo(l.created_by),
    arquivado: flag(l.is_archived),
    geral: flag(l.is_general),
    somenteLeitura: flag(l.is_readonly),
    retencaoDias: ouNulo(l.retention_days),
    modoLento: numero(l.slow_mode_seconds),
    maxFixadas: numero(l.max_pinned),
    threads: flag(l.allow_threads),
    categoriaId: ouNulo(l.category_id),
  };
}

/** Channel::memberRole (null = não é membro). */
export async function papelNoCanal(db: Db, canal: number, usuario: number): Promise<string | null> {
  const [l] = await linhas<{ role: string }>(
    db,
    sql`SELECT role FROM chat_channel_members WHERE channel_id = ${canal} AND user_id = ${usuario} LIMIT 1`,
  );
  return l ? l.role : null;
}

/** Channel::isMember. */
export async function ehMembro(db: Db, canal: number, usuario: number): Promise<boolean> {
  return (await papelNoCanal(db, canal, usuario)) !== null;
}

/** Channel::ensureGeneralMembership (INSERT IGNORE nos canais gerais não arquivados). */
export async function garantirCanaisGerais(db: Db, usuario: number): Promise<void> {
  await db.execute(sql`INSERT IGNORE INTO chat_channel_members (channel_id, user_id, role, joined_at)
    SELECT id, ${usuario}, 'member', NOW() FROM chat_channels WHERE is_general = 1 AND is_archived = 0`);
}

/**
 * Channel::userChannels: uma consulta com papel, não lidas, última
 * mensagem, categoria, favorito e o interlocutor das conversas diretas.
 * `soCanal` restringe a um canal (a abertura do canal).
 */
export async function canaisDaPessoa(
  db: Db,
  presenca: PresencaChat,
  usuario: number,
  soCanal?: number,
): Promise<Chat.CanalDaLista[]> {
  const filtro = soCanal === undefined ? sql`` : sql` AND c.id = ${soCanal}`;
  const brutas = await linhas<Record<string, unknown>>(
    db,
    sql`SELECT c.id, c.name, c.description, c.type, c.topic, c.created_by, c.is_general, c.is_readonly,
               c.allow_threads, c.category_id, cm.role AS member_role,
               cm.last_read_message_id,
               (SELECT MAX(m2.created_at) FROM chat_messages m2
                 WHERE m2.channel_id = c.id AND m2.deleted_at IS NULL) AS last_message_at,
               cat.name AS category_name, cat.order_num AS category_order,
               (f.id IS NOT NULL) AS is_favorite,
               pu.id AS partner_id, pu.name AS partner_name, pu.avatar AS partner_avatar,
               pu.job_title AS partner_title
          FROM chat_channels c
          INNER JOIN chat_channel_members cm ON cm.channel_id = c.id AND cm.user_id = ${usuario}
          LEFT JOIN chat_channel_categories cat ON cat.id = c.category_id
          LEFT JOIN chat_channel_favorites f ON f.channel_id = c.id AND f.user_id = cm.user_id
          LEFT JOIN users pu ON c.type = 'direct'
                 AND pu.id = (SELECT MIN(x.user_id) FROM chat_channel_members x
                               WHERE x.channel_id = c.id AND x.user_id <> cm.user_id)
         WHERE c.is_archived = 0${filtro}
         ORDER BY c.is_general DESC, cat.order_num IS NULL ASC, cat.order_num ASC,
                  last_message_at IS NULL ASC, last_message_at DESC, c.name ASC`,
  );
  const [presencas, naoLidas] = await Promise.all([
    presenca.de(brutas.map((l) => ouNulo(l.partner_id)).filter((x): x is number => !!x)),
    contarNaoLidas(
      db,
      usuario,
      brutas.map((l) => ({ canal: Number(l.id), ultimaLida: ouNulo(l.last_read_message_id) })),
    ),
  ]);
  return brutas.map((l) => {
    const parceiro = ouNulo(l.partner_id);
    return {
      id: Number(l.id),
      nome: (l.name as string | null) ?? null,
      descricao: (l.description as string | null) ?? null,
      tipo: l.type as Chat.TipoCanal,
      topico: (l.topic as string | null) ?? null,
      criadoPor: ouNulo(l.created_by),
      geral: flag(l.is_general),
      somenteLeitura: flag(l.is_readonly),
      threads: flag(l.allow_threads),
      categoriaId: ouNulo(l.category_id),
      categoria: (l.category_name as string | null) ?? null,
      papel: l.member_role as 'owner' | 'admin' | 'member',
      naoLidas: naoLidas.get(Number(l.id)) ?? 0,
      ultimaMensagemEm: (l.last_message_at as string | null) ?? null,
      favorito: flag(l.is_favorite),
      interlocutor: parceiro
        ? {
            id: parceiro,
            nome: (l.partner_name as string | null) ?? '',
            avatar: (l.partner_avatar as string | null) ?? null,
            cargo: (l.partner_title as string | null) ?? null,
            presenca: presencas.get(parceiro) ?? 'offline',
          }
        : null,
    };
  });
}

/** Blocos de canais por consulta na contagem das não lidas (um UNION ALL por bloco). */
const CANAIS_POR_CONSULTA = 200;

/**
 * As não lidas de cada canal (a regra de Channel::unreadCounts e de
 * userChannels: raízes não excluídas depois da última lida, de outras
 * pessoas ou do sistema), com duas mudanças de forma (carga1-03, XC36):
 *
 *  - cada canal é contado pela faixa de id do índice (channel_id,
 *    is_pinned) — que guarda o id junto —, a partir da última lida: quem já
 *    leu tudo não relê o canal inteiro (o PHP, e a consulta de antes, liam
 *    todas as mensagens do canal a cada pulso e a cada lista);
 *  - a contagem para em Chat.TETO_NAO_LIDAS (a tela mostra "999+"): quem
 *    nunca abriu um canal de centenas de milhares de mensagens não as conta
 *    todas a cada 30 s.
 *
 * Um bloco de UNION ALL por até CANAIS_POR_CONSULTA canais.
 */
export async function contarNaoLidas(
  db: Db,
  usuario: number,
  membros: readonly { canal: number; ultimaLida: number | null }[],
): Promise<Map<number, number>> {
  const r = new Map<number, number>();
  for (let i = 0; i < membros.length; i += CANAIS_POR_CONSULTA) {
    const blocos = membros.slice(i, i + CANAIS_POR_CONSULTA).map(
      ({ canal, ultimaLida }) =>
        sql`SELECT ${canal} AS c, COUNT(*) AS n FROM (
              SELECT 1 FROM chat_messages m FORCE INDEX (idx_chat_msg_pinned)
               WHERE m.channel_id = ${canal} AND m.is_pinned IN (0, 1) AND m.id > ${ultimaLida ?? 0}
                 AND m.deleted_at IS NULL AND m.parent_id IS NULL
                 AND (m.user_id IS NULL OR m.user_id <> ${usuario})
               LIMIT ${Chat.TETO_NAO_LIDAS}) x`,
    );
    const ls = await linhas<{ c: number; n: number }>(db, sql.join(blocos, sql` UNION ALL `));
    for (const l of ls) r.set(Number(l.c), Number(l.n));
  }
  return r;
}

/** Channel::unreadCounts (o pulso): os canais não arquivados da pessoa e as não lidas (contarNaoLidas). */
export async function naoLidasPorCanal(db: Db, usuario: number): Promise<Record<string, number>> {
  const membros = await linhas<{ channel_id: number; last_read_message_id: number | null }>(
    db,
    sql`SELECT cm.channel_id, cm.last_read_message_id
          FROM chat_channel_members cm
          INNER JOIN chat_channels c ON c.id = cm.channel_id AND c.is_archived = 0
         WHERE cm.user_id = ${usuario}`,
  );
  const n = await contarNaoLidas(
    db,
    usuario,
    membros.map((m) => ({ canal: Number(m.channel_id), ultimaLida: ouNulo(m.last_read_message_id) })),
  );
  const r: Record<string, number> = {};
  for (const m of membros) r[String(m.channel_id)] = n.get(Number(m.channel_id)) ?? 0;
  return r;
}

/** Os interlocutores das conversas diretas não arquivadas (o pulso). */
export async function interlocutores(db: Db, usuario: number): Promise<number[]> {
  const ls = await linhas<{ user_id: number }>(
    db,
    sql`SELECT cm2.user_id
          FROM chat_channel_members cm
          INNER JOIN chat_channels c ON c.id = cm.channel_id AND c.type = 'direct' AND c.is_archived = 0
          INNER JOIN chat_channel_members cm2 ON cm2.channel_id = cm.channel_id AND cm2.user_id <> cm.user_id
         WHERE cm.user_id = ${usuario}`,
  );
  return [...new Set(ls.map((l) => Number(l.user_id)))];
}

/** Channel::publicChannelsFor (explorar). */
export async function canaisPublicos(db: Db, usuario: number): Promise<Chat.ExplorarResposta['canais']> {
  const ls = await linhas<Record<string, unknown>>(
    db,
    sql`SELECT c.id, c.name, c.description, c.is_general, cat.name AS category_name,
               (SELECT COUNT(*) FROM chat_channel_members x WHERE x.channel_id = c.id) AS member_count,
               (cm.id IS NOT NULL) AS is_member
          FROM chat_channels c
          LEFT JOIN chat_channel_categories cat ON cat.id = c.category_id
          LEFT JOIN chat_channel_members cm ON cm.channel_id = c.id AND cm.user_id = ${usuario}
         WHERE c.type = 'public' AND c.is_archived = 0
         ORDER BY c.is_general DESC, c.name ASC`,
  );
  return ls.map((l) => ({
    id: Number(l.id),
    nome: (l.name as string | null) ?? null,
    descricao: (l.description as string | null) ?? null,
    geral: flag(l.is_general),
    categoria: (l.category_name as string | null) ?? null,
    membros: numero(l.member_count),
    participa: flag(l.is_member),
  }));
}

/** Channel::members: membros ativos por nome. */
/** Quantos membros ativos (a contagem de membrosDoCanal, sem ler nomes nem presença: carga2-04). */
export async function quantosMembros(db: Db, canal: number): Promise<number> {
  const [l] = await linhas<{ n: number }>(
    db,
    sql`SELECT COUNT(*) AS n FROM chat_channel_members cm
          INNER JOIN users u ON u.id = cm.user_id AND u.active = 1
         WHERE cm.channel_id = ${canal}`,
  );
  return numero(l?.n);
}

export async function membrosDoCanal(
  db: Db,
  presenca: PresencaChat,
  canal: number,
): Promise<Chat.MembroCanal[]> {
  const ls = await linhas<Record<string, unknown>>(
    db,
    sql`SELECT u.id, u.name, u.avatar, u.job_title, u.sector, cm.role, cm.joined_at
          FROM users u
          INNER JOIN chat_channel_members cm ON cm.user_id = u.id
         WHERE cm.channel_id = ${canal} AND u.active = 1
         ORDER BY u.name ASC`,
  );
  const p = await presenca.de(ls.map((l) => Number(l.id)));
  return ls.map((l) => ({
    id: Number(l.id),
    nome: String(l.name),
    avatar: (l.avatar as string | null) ?? null,
    cargo: (l.job_title as string | null) ?? null,
    setor: (l.sector as string | null) ?? null,
    presenca: p.get(Number(l.id)) ?? 'offline',
    papel: l.role as 'owner' | 'admin' | 'member',
    entrouEm: String(l.joined_at),
  }));
}

/** Channel::memberIds sem o filtro de online (o @here filtra pelo Redis). */
export async function idsDosMembrosAtivos(db: Db | Pick<Db, 'execute'>, canal: number): Promise<number[]> {
  const ls = await linhas<{ user_id: number }>(
    db,
    sql`SELECT cm.user_id FROM chat_channel_members cm
          INNER JOIN users u ON u.id = cm.user_id AND u.active = 1
         WHERE cm.channel_id = ${canal}`,
  );
  return ls.map((l) => Number(l.user_id));
}

// ---------------------------------------------------------------------------
// Mensagens
// ---------------------------------------------------------------------------

interface MensagemBruta {
  id: number;
  channel_id: number;
  user_id: number | null;
  parent_id: number | null;
  content: string;
  type: string;
  is_edited: number;
  edited_at: string | null;
  is_pinned: number;
  reply_count: number;
  created_at: string;
  user_name: string | null;
  user_avatar: string | null;
}

const COLUNAS_MENSAGEM = sql`m.id, m.channel_id, m.user_id, m.parent_id, m.content, m.type, m.is_edited, m.edited_at,
  m.is_pinned, m.reply_count, m.created_at, u.name AS user_name, u.avatar AS user_avatar`;

/** Anexos e reações em lote, e a presença dos autores (Message::hydrate). */
async function hidratar(
  db: Db,
  presenca: PresencaChat,
  brutas: MensagemBruta[],
): Promise<Chat.MensagemChat[]> {
  if (brutas.length === 0) return [];
  const ids = brutas.map((m) => Number(m.id));
  const [anexos, reacoes, presencas] = await Promise.all([
    anexosDe(db, ids),
    reacoesDe(db, ids),
    presenca.de(
      brutas
        .map((m) => m.user_id)
        .filter((u): u is number => u !== null)
        .map(Number),
    ),
  ]);
  return brutas.map((m) => ({
    id: Number(m.id),
    canalId: Number(m.channel_id),
    autorId: ouNulo(m.user_id),
    autorNome: m.user_name ?? null,
    autorAvatar: m.user_avatar ?? null,
    autorPresenca: m.user_id === null ? 'offline' : (presencas.get(Number(m.user_id)) ?? 'offline'),
    paiId: ouNulo(m.parent_id),
    conteudo: m.content,
    tipo: m.type as Chat.MensagemChat['tipo'],
    editada: flag(m.is_edited),
    editadaEm: m.edited_at ?? null,
    fixada: flag(m.is_pinned),
    respostas: numero(m.reply_count),
    criadaEm: m.created_at,
    anexos: anexos.get(Number(m.id)) ?? [],
    reacoes: reacoes.get(Number(m.id)) ?? [],
  }));
}

/** Message::channelMessages: as raízes não excluídas mais recentes, devolvidas em ordem. */
export async function mensagensDoCanal(
  db: Db,
  presenca: PresencaChat,
  canal: number,
  antes?: number,
  limite = Chat.MENSAGENS_POR_PAGINA,
): Promise<Chat.MensagemChat[]> {
  const filtro = antes ? sql` AND m.id < ${antes}` : sql``;
  const brutas = await linhas<MensagemBruta>(
    db,
    sql`SELECT ${COLUNAS_MENSAGEM}
          FROM chat_messages m
          LEFT JOIN users u ON u.id = m.user_id
         WHERE m.channel_id = ${canal} AND m.deleted_at IS NULL AND m.parent_id IS NULL${filtro}
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT ${Math.max(1, Math.min(200, limite))}`,
  );
  return hidratar(db, presenca, brutas.reverse());
}

/** Raízes novas devolvidas por polling (Message::newMessages: LIMIT 200). */
export const NOVAS_POR_POLLING = 200;

/** Message::newMessages: raízes novas depois de `depois` (até 200, por id). */
export async function mensagensNovas(
  db: Db,
  presenca: PresencaChat,
  canal: number,
  depois: number,
): Promise<Chat.MensagemChat[]> {
  // carga2-01: a faixa de id do canal pelo índice (channel_id, is_pinned) —
  // que guarda o id junto. Sem a dica, numa conversa com histórico e parada
  // (a última mensagem dela mais antiga que o tráfego do resto do sistema), o
  // MariaDB escolhia idx_chat_msg_parent ou a chave primária e percorria
  // TODAS as raízes do sistema gravadas depois de `depois`, a cada polling de
  // 2 s (8 s em segundo plano) de quem a olha.
  //
  // vc-carga-01: um braço por valor de is_pinned. Com `is_pinned IN (0, 1)`
  // numa consulta só, são dois intervalos do índice, e o ORDER BY id deixa de
  // sair dele: o MariaDB lia TODAS as mensagens do canal depois do cursor e
  // ordenava (filesort) antes do LIMIT — quem volta atrasado a um canal
  // movimentado relia a fila inteira a cada polling, e cada polling avança só
  // 200. Cada braço anda pela chave (channel_id, is_pinned, id) já em ordem e
  // para no LIMIT: no máximo 2 × 200 linhas, em dia ou atrasado.
  const braco = (fixada: 0 | 1) =>
    sql`(SELECT ${COLUNAS_MENSAGEM}
           FROM chat_messages m FORCE INDEX (idx_chat_msg_pinned)
           LEFT JOIN users u ON u.id = m.user_id
          WHERE m.channel_id = ${canal} AND m.is_pinned = ${fixada}
            AND m.deleted_at IS NULL AND m.parent_id IS NULL AND m.id > ${depois}
          ORDER BY m.id ASC
          LIMIT ${NOVAS_POR_POLLING})`;
  const brutas = await linhas<MensagemBruta>(
    db,
    sql`${braco(0)} UNION ALL ${braco(1)} ORDER BY id ASC LIMIT ${NOVAS_POR_POLLING}`,
  );
  return hidratar(db, presenca, brutas);
}

/**
 * Message::threadReplies, em páginas (carga1-06, XC37): as
 * Chat.RESPOSTAS_POR_PAGINA respostas mais recentes antes de `antes` (ou as
 * últimas), devolvidas na ordem do PHP (created_at, id). O PHP devolve todas
 * de uma vez (só o memory_limit de 256M do worker segurava uma thread
 * enorme); no processo único do Node, uma thread de dezenas de milhares de
 * respostas parava o laço de eventos de todo o app. A página anda pela
 * chave (parent_id, id) do índice idx_chat_msg_parent.
 */
export async function respostasDaThread(
  db: Db,
  presenca: PresencaChat,
  pai: number,
  antes?: number,
): Promise<{ respostas: Chat.MensagemChat[]; temMais: boolean }> {
  const filtro = antes ? sql` AND m.id < ${antes}` : sql``;
  const brutas = await linhas<MensagemBruta>(
    db,
    sql`SELECT ${COLUNAS_MENSAGEM}
          FROM chat_messages m
          LEFT JOIN users u ON u.id = m.user_id
         WHERE m.parent_id = ${pai} AND m.deleted_at IS NULL${filtro}
         ORDER BY m.id DESC
         LIMIT ${Chat.RESPOSTAS_POR_PAGINA + 1}`,
  );
  const temMais = brutas.length > Chat.RESPOSTAS_POR_PAGINA;
  const pagina = brutas
    .slice(0, Chat.RESPOSTAS_POR_PAGINA)
    .sort((a, b) =>
      a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : Number(a.id) - Number(b.id),
    );
  return { respostas: await hidratar(db, presenca, pagina), temMais };
}

/** Message::findFull (com a exclusão, para quem precisa conferir). */
export async function mensagemCompleta(
  db: Db,
  presenca: PresencaChat,
  id: number,
): Promise<(Chat.MensagemChat & { excluida: boolean }) | null> {
  const brutas = await linhas<MensagemBruta & { deleted_at: string | null }>(
    db,
    sql`SELECT ${COLUNAS_MENSAGEM}, m.deleted_at
          FROM chat_messages m
          LEFT JOIN users u ON u.id = m.user_id
         WHERE m.id = ${id} LIMIT 1`,
  );
  const [m] = await hidratar(db, presenca, brutas);
  return m ? { ...m, excluida: brutas[0]!.deleted_at !== null } : null;
}

export interface MensagemLeve {
  id: number;
  canalId: number;
  autorId: number | null;
  paiId: number | null;
  tipo: string;
  fixada: boolean;
  excluida: boolean;
  idadeSegundos: number | null;
}

/** Message::find (com a idade medida pelo relógio do banco, Message::ageSeconds). */
export async function mensagemLeve(db: Db | Pick<Db, 'execute'>, id: number): Promise<MensagemLeve | null> {
  const [l] = await linhas<Record<string, unknown>>(
    db,
    sql`SELECT id, channel_id, user_id, parent_id, type, is_pinned, deleted_at,
               TIMESTAMPDIFF(SECOND, created_at, NOW()) AS idade
          FROM chat_messages WHERE id = ${id} LIMIT 1`,
  );
  if (!l) return null;
  return {
    id: Number(l.id),
    canalId: Number(l.channel_id),
    autorId: ouNulo(l.user_id),
    paiId: ouNulo(l.parent_id),
    tipo: String(l.type),
    fixada: flag(l.is_pinned),
    excluida: l.deleted_at !== null,
    idadeSegundos: ouNulo(l.idade),
  };
}

/**
 * As raízes já exibidas que mudaram desde o cursor (XC6; o
 * Message::changedSince do PHP olhava só os últimos 20 s). Até 201 linhas: a
 * 201ª diz "alterações demais, recarregue".
 */
export async function alteradasDesde(
  db: Db,
  canal: number,
  depois: number,
  desde: string,
  aPartirDe?: number,
): Promise<Chat.PollingResposta['alteradas']> {
  // Sem índice em updated_at, o canal inteiro era lido a cada polling (o
  // Message::changedSince do PHP também); com a menor exibida, só a janela.
  const janela = aPartirDe ? sql` AND m.id >= ${aPartirDe}` : sql``;
  const ls = await linhas<Record<string, unknown>>(
    db,
    sql`SELECT m.id, m.content, m.is_edited, m.reply_count, m.is_pinned, (m.deleted_at IS NOT NULL) AS is_deleted
          FROM chat_messages m
         WHERE m.channel_id = ${canal} AND m.parent_id IS NULL AND m.id <= ${depois}${janela}
           AND m.updated_at >= ${desde}
         ORDER BY m.id ASC LIMIT 201`,
  );
  return ls.map((l) => ({
    id: Number(l.id),
    // A excluída não leva o texto (D4: ele é apagado; antes disso, não precisa sair).
    conteudo: flag(l.is_deleted) ? '' : String(l.content),
    editada: flag(l.is_edited),
    respostas: numero(l.reply_count),
    fixada: flag(l.is_pinned),
    excluida: flag(l.is_deleted),
  }));
}

/** Message::attachmentsFor. */
async function anexosDe(db: Db, ids: number[]): Promise<Map<number, Chat.AnexoMensagem[]>> {
  const mapa = new Map<number, Chat.AnexoMensagem[]>();
  if (ids.length === 0) return mapa;
  const ls = await linhas<Record<string, unknown>>(
    db,
    sql`SELECT id, message_id, original_name, file_type, file_size FROM chat_message_attachments
         WHERE message_id IN (${sql.join(
           ids.map((i) => sql`${i}`),
           sql`, `,
         )}) ORDER BY id ASC`,
  );
  for (const l of ls) {
    const m = Number(l.message_id);
    const tipo = String(l.file_type);
    const lista = mapa.get(m) ?? [];
    lista.push({
      id: Number(l.id),
      nome: String(l.original_name),
      tipo,
      bytes: numero(l.file_size),
      imagem: tipo.startsWith('image/'),
    });
    mapa.set(m, lista);
  }
  return mapa;
}

/**
 * Message::reactionsFor: reações agrupadas por emoji, na ordem da primeira
 * reação de cada emoji, com os nomes por nome. Sem o GROUP_CONCAT do PHP
 * (que corta em 1 024 bytes): a lista inteira.
 */
export async function reacoesDe(db: Db, ids: number[]): Promise<Map<number, Chat.Reacao[]>> {
  const mapa = new Map<number, Chat.Reacao[]>();
  if (ids.length === 0) return mapa;
  const ls = await linhas<{ id: number; message_id: number; emoji: string; user_id: number; name: string }>(
    db,
    sql`SELECT mr.id, mr.message_id, mr.emoji, mr.user_id, u.name
          FROM chat_message_reactions mr
          INNER JOIN users u ON u.id = mr.user_id
         WHERE mr.message_id IN (${sql.join(
           ids.map((i) => sql`${i}`),
           sql`, `,
         )})
         ORDER BY mr.message_id, mr.id`,
  );
  const grupos = new Map<number, Map<string, { nomes: string[]; usuarios: number[] }>>();
  for (const l of ls) {
    const m = Number(l.message_id);
    const porEmoji = grupos.get(m) ?? new Map<string, { nomes: string[]; usuarios: number[] }>();
    const g = porEmoji.get(l.emoji) ?? { nomes: [], usuarios: [] };
    g.nomes.push(l.name);
    g.usuarios.push(Number(l.user_id));
    porEmoji.set(l.emoji, g);
    grupos.set(m, porEmoji);
  }
  const ordem = new Intl.Collator('pt-BR', { sensitivity: 'base' });
  for (const [m, porEmoji] of grupos) {
    mapa.set(
      m,
      [...porEmoji].map(([emoji, g]) => ({
        emoji,
        quantos: g.usuarios.length,
        nomes: [...g.nomes].sort((a, b) => ordem.compare(a, b)),
        usuarios: g.usuarios,
      })),
    );
  }
  return mapa;
}

/** Message::pinnedMessages: por pinned_at decrescente, com quem fixou. */
export async function mensagensFixadas(db: Db, canal: number): Promise<Chat.FixadasResposta['mensagens']> {
  const ls = await linhas<MensagemBruta & { pinned_at: string | null; pinned_by_name: string | null }>(
    db,
    sql`SELECT ${COLUNAS_MENSAGEM}, m.pinned_at, pu.name AS pinned_by_name
          FROM chat_messages m
          LEFT JOIN users u ON u.id = m.user_id
          LEFT JOIN users pu ON pu.id = m.pinned_by
         WHERE m.channel_id = ${canal} AND m.is_pinned = 1 AND m.deleted_at IS NULL
         ORDER BY m.pinned_at DESC`,
  );
  return ls.map((m) => ({
    id: Number(m.id),
    canalId: Number(m.channel_id),
    autorId: ouNulo(m.user_id),
    autorNome: m.user_name ?? null,
    autorAvatar: m.user_avatar ?? null,
    paiId: ouNulo(m.parent_id),
    conteudo: m.content,
    tipo: m.type as Chat.MensagemChat['tipo'],
    editada: flag(m.is_edited),
    editadaEm: m.edited_at ?? null,
    fixada: true,
    respostas: numero(m.reply_count),
    criadaEm: m.created_at,
    fixadaEm: m.pinned_at ?? null,
    fixadaPorNome: m.pinned_by_name ?? null,
  }));
}

/** Message::pinnedCount. */
export async function contarFixadas(db: Db | Pick<Db, 'execute'>, canal: number): Promise<number> {
  const [l] = await linhas<{ n: number }>(
    db,
    sql`SELECT COUNT(*) AS n FROM chat_messages WHERE channel_id = ${canal} AND is_pinned = 1 AND deleted_at IS NULL`,
  );
  return numero(l?.n);
}

/** Message::lastIdOf. */
export async function ultimoIdDoCanal(db: Db, canal: number): Promise<number> {
  const [l] = await linhas<{ n: number | null }>(
    db,
    sql`SELECT MAX(id) AS n FROM chat_messages WHERE channel_id = ${canal} AND deleted_at IS NULL`,
  );
  return numero(l?.n);
}

/** Channel::updateLastRead (GREATEST: nunca volta). */
export async function marcarLida(
  db: Db | Pick<Db, 'execute'>,
  canal: number,
  usuario: number,
  mensagem: number,
): Promise<void> {
  await db.execute(sql`UPDATE chat_channel_members
       SET last_read_message_id = GREATEST(COALESCE(last_read_message_id, 0), ${mensagem})
     WHERE channel_id = ${canal} AND user_id = ${usuario}`);
}

// ---------------------------------------------------------------------------
// Busca e pessoas
// ---------------------------------------------------------------------------

/** A busca passou do tempo máximo (max_statement_time): a rota pede um termo mais específico. */
export class BuscaDemorada extends Error {
  constructor() {
    super('busca demorada');
  }
}

/**
 * Message::search: canais de que participa, não excluídas, não de sistema,
 * LIKE escapado. carga2-02: com o tempo máximo da consulta no MariaDB
 * (`SET STATEMENT max_statement_time`), uma busca de termo comum num banco
 * grande não segura a conexão do pool por mais que isso.
 */
export async function buscarMensagens(
  db: Db,
  usuario: number,
  termo: string,
  limite: number,
  tempoMaxMs?: number,
): Promise<Chat.BuscaResposta['mensagens']> {
  const teto =
    tempoMaxMs && tempoMaxMs > 0
      ? sql.raw(`SET STATEMENT max_statement_time = ${(Math.floor(tempoMaxMs) / 1000).toFixed(3)} FOR `)
      : sql``;
  let ls: Record<string, unknown>[];
  try {
    ls = await linhas<Record<string, unknown>>(
      db,
      sql`${teto}SELECT m.id, m.channel_id, m.parent_id, m.content, m.created_at, u.name AS user_name,
               c.name AS channel_name, c.type AS channel_type
          FROM chat_messages m
          INNER JOIN chat_channels c ON c.id = m.channel_id
          INNER JOIN chat_channel_members cm ON cm.channel_id = c.id AND cm.user_id = ${usuario}
          LEFT JOIN users u ON u.id = m.user_id
         WHERE m.deleted_at IS NULL AND m.type <> 'system' AND m.content LIKE ${`%${escaparLike(termo)}%`}
         ORDER BY m.created_at DESC
         LIMIT ${Math.max(1, Math.min(200, limite))}`,
    );
  } catch (e) {
    const erro = e as { errno?: number; cause?: { errno?: number } };
    // ER_STATEMENT_TIMEOUT (1969) do MariaDB.
    if ((erro.errno ?? erro.cause?.errno) === 1969) throw new BuscaDemorada();
    throw e;
  }
  return ls.map((l) => ({
    id: Number(l.id),
    canalId: Number(l.channel_id),
    canal: (l.channel_name as string | null) ?? null,
    tipoCanal: l.channel_type as Chat.TipoCanal,
    autorNome: (l.user_name as string | null) ?? null,
    conteudo: String(l.content),
    paiId: ouNulo(l.parent_id),
    criadaEm: String(l.created_at),
  }));
}

/** User::search: ativas, por nome ou e-mail (o e-mail filtra, não sai), até 20, por nome. */
export async function pesquisarPessoas(
  db: Db,
  presenca: PresencaChat,
  termo: string,
): Promise<Chat.PessoaChat[]> {
  const like = `%${escaparLike(termo)}%`;
  const ls = await linhas<Record<string, unknown>>(
    db,
    sql`SELECT u.id, u.name, u.avatar, u.job_title, u.sector
          FROM users u
         WHERE u.active = 1 AND (u.name LIKE ${like} OR u.email LIKE ${like})
         ORDER BY u.name ASC LIMIT 20`,
  );
  const p = await presenca.de(ls.map((l) => Number(l.id)));
  return ls.map((l) => ({
    id: Number(l.id),
    nome: String(l.name),
    avatar: (l.avatar as string | null) ?? null,
    cargo: (l.job_title as string | null) ?? null,
    setor: (l.sector as string | null) ?? null,
    presenca: p.get(Number(l.id)) ?? 'offline',
  }));
}

/** SearchController::matchChannels: públicos não arquivados com o texto no nome ou na descrição (mb_strtolower). */
export async function buscarCanais(db: Db, termo: string): Promise<Chat.BuscaResposta['canais']> {
  const ls = await linhas<{ id: number; name: string | null; description: string | null }>(
    db,
    sql`SELECT id, name, description FROM chat_channels WHERE type = 'public' AND is_archived = 0 ORDER BY name ASC`,
  );
  const t = termo.toLowerCase();
  return ls
    .filter(
      (c) => (c.name ?? '').toLowerCase().includes(t) || (c.description ?? '').toLowerCase().includes(t),
    )
    .map((c) => ({ id: Number(c.id), nome: c.name, descricao: c.description }));
}

/** A pessoa ativa (o User::find + active do addMember e do direct). */
export async function pessoaAtiva(db: Db, id: number): Promise<{ id: number; nome: string } | null> {
  const [l] = await linhas<{ id: number; name: string }>(
    db,
    sql`SELECT id, name FROM users WHERE id = ${id} AND active = 1 LIMIT 1`,
  );
  return l ? { id: Number(l.id), nome: l.name } : null;
}

/** Nomes de pessoas por id (quem está digitando). */
export async function nomesDe(db: Db, ids: readonly number[]): Promise<Map<number, string>> {
  const mapa = new Map<number, string>();
  if (ids.length === 0) return mapa;
  const ls = await linhas<{ id: number; name: string }>(
    db,
    sql`SELECT id, name FROM users WHERE id IN (${sql.join(
      ids.map((i) => sql`${i}`),
      sql`, `,
    )})`,
  );
  for (const l of ls) mapa.set(Number(l.id), l.name);
  return mapa;
}
