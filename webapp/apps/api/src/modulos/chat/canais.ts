/**
 * Gravações dos canais — o porte de ChannelController (store, update,
 * updateSettings, archive, addMember, removeMember, join, leave, direct) e do
 * toggleFavorite, com as regras e os textos do PHP (docs/porte-chat.md
 * CH7–CH16) e as divergências XC2, XC3, XC14–XC17 e XC21. A auditoria fica
 * com a rota (o contexto autenticado), no formato do AuditLog do módulo.
 */
import { sql } from 'drizzle-orm';
import type { Banco, Db } from '@unificar/db';
import { Chat, Nucleo } from '@unificar/shared';
import { notificar } from '../../nucleo/notificacoes';
import { comoDb, comRetentativa, RecusaChat, type Pessoa, type Pode } from './comum';
import {
  acharCanal,
  afetadas,
  ehMembro,
  idInserido,
  linhas,
  papelNoCanal,
  pessoaAtiva,
  type CanalBruto,
} from './consultas';
import {
  baseDoSlug,
  bytesUtf8,
  BYTES_MAX_TEXT,
  CARACTERES_MAX_NOME,
  CARACTERES_MAX_TOPICO,
  mbSubstr,
  saneado,
  slugComoOPhp,
  tituloDoAviso,
} from './regras';

const M = Chat.MENSAGENS_CHAT;

/**
 * canManageChannel: a permissão pedida, o criador do canal ou o papel
 * owner/admin no próprio canal.
 */
export async function podeGerir(
  db: Db,
  pode: Pode,
  canal: CanalBruto,
  usuario: number,
  chave: string,
): Promise<boolean> {
  if (await pode(chave)) return true;
  if (canal.criadoPor === usuario) return true;
  const papel = await papelNoCanal(db, canal.id, usuario);
  return papel === 'owner' || papel === 'admin';
}

/** canManageMembers: a gestão com channels.edit e, fora de canal público, ser membro. */
export async function podeGerirMembros(
  db: Db,
  pode: Pode,
  canal: CanalBruto,
  usuario: number,
): Promise<boolean> {
  if (!(await podeGerir(db, pode, canal, usuario, 'channels.edit'))) return false;
  if (canal.tipo === 'public') return true;
  return ehMembro(db, canal.id, usuario);
}

/** Channel::systemMessage. */
export async function mensagemDeSistema(t: Db, canal: number, texto: string): Promise<void> {
  await t.execute(sql`INSERT INTO chat_messages (channel_id, user_id, content, type)
    VALUES (${canal}, NULL, ${texto}, 'system')`);
}

/** Channel::addMember (INSERT IGNORE). */
async function incluirMembro(t: Db, canal: number, usuario: number, papel = 'member'): Promise<void> {
  await t.execute(sql`INSERT IGNORE INTO chat_channel_members (channel_id, user_id, role, joined_at)
    VALUES (${canal}, ${usuario}, ${papel}, NOW())`);
}

/** Categoria que existe, ou nula (XC16: o PHP gravava qualquer número). */
async function categoriaExistente(db: Db, id: number | null): Promise<number | null> {
  if (!id || id <= 0) return null;
  const [l] = await linhas<{ id: number }>(
    db,
    sql`SELECT id FROM chat_channel_categories WHERE id = ${id} LIMIT 1`,
  );
  return l ? Number(l.id) : null;
}

/** O slug ainda livre (XC14): o do nome; se já existe, com -<time()>; numa colisão, outro sufixo. */
async function slugLivre(db: Db, base: string): Promise<string> {
  const existe = async (s: string) =>
    (await linhas<{ id: number }>(db, sql`SELECT id FROM chat_channels WHERE slug = ${s} LIMIT 1`)).length >
    0;
  if (!(await existe(base))) return base;
  const raiz = baseDoSlug(base);
  let sufixo = Math.floor(Date.now() / 1000);
  for (let i = 0; i < 20; i++, sufixo++) {
    const s = `${raiz}-${sufixo}`;
    if (!(await existe(s))) return s;
  }
  throw new Error('slug do canal sem alternativa livre');
}

/** O texto do campo descrição, com o teto do TEXT (XC15). */
function descricaoDoCanal(v: string): string {
  const d = saneado(v);
  if (bytesUtf8(d) > BYTES_MAX_TEXT) throw new RecusaChat(422, 'validacao', M.descricaoLonga);
  return d;
}

const ehChaveDuplicada = (e: unknown) =>
  (e as { code?: string; cause?: { code?: string } }).code === 'ER_DUP_ENTRY' ||
  (e as { cause?: { code?: string } }).cause?.code === 'ER_DUP_ENTRY';

// ---------------------------------------------------------------------------
// Criar, editar, configurar, arquivar (CH7–CH10)
// ---------------------------------------------------------------------------

export interface CanalCriado {
  id: number;
  nome: string;
  tipo: 'public' | 'private';
}

/** store (CH7): nome, slug, criador owner, membros iniciais ativos (XC17), numa transação. */
export async function criarCanal(
  db: Db,
  pessoa: Pessoa,
  entrada: {
    nome: string;
    descricao: string;
    tipo: string;
    categoriaId: number | null;
    membros: readonly number[];
  },
): Promise<CanalCriado> {
  const nome = mbSubstr(saneado(entrada.nome), CARACTERES_MAX_NOME);
  const descricao = descricaoDoCanal(entrada.descricao);
  const tipo = entrada.tipo === 'private' ? 'private' : 'public';
  if (nome === '') throw new RecusaChat(422, 'validacao', M.nomeCanalObrigatorio);
  // seg2-02: o teto de membros iniciais (o resto entra pelos membros do canal).
  const outros = [...new Set(entrada.membros)].filter((m) => m > 0 && m !== pessoa.id);
  if (outros.length > Chat.MEMBROS_INICIAIS_MAX) {
    throw new RecusaChat(422, 'membros', M.membrosIniciaisDemais(Chat.MEMBROS_INICIAIS_MAX));
  }
  const categoria = await categoriaExistente(db, entrada.categoriaId);
  const base = slugComoOPhp(nome) || 'canal';

  for (let tentativa = 0; ; tentativa++) {
    const slug = await slugLivre(db, base);
    try {
      const id = await db.transaction(async (tx) => {
        const t = comoDb(tx);
        const r =
          await t.execute(sql`INSERT INTO chat_channels (name, slug, description, type, created_by, is_archived, category_id)
          VALUES (${nome}, ${slug}, ${descricao}, ${tipo}, ${pessoa.id}, 0, ${categoria})`);
        const canalId = idInserido(r);
        await incluirMembro(t, canalId, pessoa.id, 'owner');
        // seg2-02: os membros iniciais ativos numa instrução só (o PHP, e a
        // versão anterior, faziam duas consultas por id dentro da transação —
        // com milhares de ids, uma conexão do pool presa por segundos).
        if (outros.length > 0) {
          await t.execute(sql`INSERT IGNORE INTO chat_channel_members (channel_id, user_id, role, joined_at)
            SELECT ${canalId}, u.id, 'member', NOW() FROM users u
             WHERE u.active = 1 AND u.id IN (${sql.join(
               outros.map((m) => sql`${m}`),
               sql`, `,
             )})`);
        }
        return canalId;
      });
      return { id, nome, tipo };
    } catch (e) {
      // Outro canal com o mesmo slug nasceu entre a procura e o INSERT: outro sufixo.
      if (ehChaveDuplicada(e) && tentativa < 3) continue;
      throw e;
    }
  }
}

export interface CanalEditado {
  antes: { name: string | null; description: string | null; topic: string; category_id: number | null };
  depois: { name: string | null; description: string; topic: string; category_id: number | null };
}

/** update (CH8): nome (vazio mantém), descrição, tópico, categoria. A gestão já foi conferida. */
export async function editarCanal(
  db: Db,
  canal: CanalBruto,
  entrada: { nome: string; descricao: string; topico: string; categoriaId: number | null },
): Promise<CanalEditado> {
  const nome = mbSubstr(saneado(entrada.nome), CARACTERES_MAX_NOME);
  const descricao = descricaoDoCanal(entrada.descricao);
  const topico = mbSubstr(saneado(entrada.topico), CARACTERES_MAX_TOPICO);
  const categoria = await categoriaExistente(db, entrada.categoriaId);
  const depois = {
    name: nome !== '' ? nome : canal.nome,
    description: descricao,
    topic: topico,
    category_id: categoria,
  };
  await db.execute(sql`UPDATE chat_channels SET name = ${depois.name}, description = ${descricao}, topic = ${topico},
    category_id = ${categoria} WHERE id = ${canal.id}`);
  return {
    antes: {
      name: canal.nome,
      description: canal.descricao,
      topic: canal.topico ?? '',
      category_id: canal.categoriaId,
    },
    depois,
  };
}

/** updateSettings (CH9): somente leitura, retenção, modo lento 0..3600, fixadas 1..200, threads. */
export async function configurarCanal(
  db: Db,
  canal: CanalBruto,
  e: {
    somenteLeitura: boolean;
    retencaoDias: number | null;
    modoLentoSegundos: number;
    maxFixadas: number;
    threads: boolean;
  },
): Promise<void> {
  const retencao = e.retencaoDias === null ? null : Math.max(0, e.retencaoDias) || null;
  const lento = Math.max(0, Math.min(3600, e.modoLentoSegundos));
  const fixadas = Math.max(1, Math.min(200, e.maxFixadas));
  await db.execute(sql`UPDATE chat_channels SET is_readonly = ${e.somenteLeitura ? 1 : 0},
    retention_days = ${retencao}, slow_mode_seconds = ${lento}, max_pinned = ${fixadas},
    allow_threads = ${e.threads ? 1 : 0} WHERE id = ${canal.id}`);
}

/** archive (CH10, XC3): nem o geral nem conversa direta; canal e mensagem de sistema numa transação. */
export async function arquivarCanal(db: Db, pessoa: Pessoa, canal: CanalBruto): Promise<void> {
  await db.transaction(async (tx) => {
    const t = comoDb(tx);
    await t.execute(sql`UPDATE chat_channels SET is_archived = 1 WHERE id = ${canal.id}`);
    await mensagemDeSistema(t, canal.id, M.sistemaArquivado(pessoa.nome || M.usuario));
  });
}

// ---------------------------------------------------------------------------
// Membros, entrar, sair (CH11–CH13)
// ---------------------------------------------------------------------------

/** addMember: pessoa ativa, ainda não membro; sistema, aviso e (na rota) auditoria. */
export async function adicionarMembro(
  db: Db,
  pessoa: Pessoa,
  canal: CanalBruto,
  usuario: number,
): Promise<void> {
  const alvo = await pessoaAtiva(db, usuario);
  if (!alvo) throw new RecusaChat(404, 'nao_encontrado', M.usuarioNaoEncontrado);
  if (await ehMembro(db, canal.id, usuario)) throw new RecusaChat(409, 'ja_membro', M.jaMembro);
  await db.transaction(async (tx) => {
    const t = comoDb(tx);
    await incluirMembro(t, canal.id, usuario);
    await mensagemDeSistema(t, canal.id, M.sistemaEntrou(alvo.nome));
    await notificar(t, {
      destinatarios: [usuario],
      modulo: 'chat',
      tipo: 'channel',
      titulo: tituloDoAviso(M.avisoAdicionado(pessoa.nome || M.alguem, canal.nome ?? '')),
      mensagem: null,
      link: `index.php?m=chat&page=chat&channel_id=${canal.id}`,
    });
  });
}

/** removeMember: membro; sai com a mensagem de sistema (o nome lido depois, como o PHP). */
export async function removerMembro(db: Db, canal: CanalBruto, usuario: number): Promise<void> {
  if (!(await ehMembro(db, canal.id, usuario))) throw new RecusaChat(404, 'nao_membro', M.naoEhMembro);
  await db.transaction(async (tx) => {
    const t = comoDb(tx);
    await t.execute(
      sql`DELETE FROM chat_channel_members WHERE channel_id = ${canal.id} AND user_id = ${usuario}`,
    );
    const [u] = await linhas<{ name: string }>(t, sql`SELECT name FROM users WHERE id = ${usuario} LIMIT 1`);
    await mensagemDeSistema(t, canal.id, M.sistemaSaiu(u?.name ?? M.usuario));
  });
}

/** join (CH12): canal público não arquivado; entra (com sistema) se ainda não é membro. Devolve se entrou agora. */
export async function entrarNoCanal(
  db: Db,
  pessoa: Pessoa,
  canalId: number,
): Promise<{ canal: CanalBruto; entrou: boolean }> {
  const canal = await acharCanal(db, canalId);
  if (!canal || canal.tipo !== 'public' || canal.arquivado) {
    throw new RecusaChat(404, 'nao_encontrado', M.canalNaoPublico);
  }
  if (await ehMembro(db, canal.id, pessoa.id)) return { canal, entrou: false };
  const entrou = await comRetentativa(() =>
    db.transaction(async (tx) => {
      const t = comoDb(tx);
      const r =
        await t.execute(sql`INSERT IGNORE INTO chat_channel_members (channel_id, user_id, role, joined_at)
      VALUES (${canal.id}, ${pessoa.id}, 'member', NOW())`);
      // Dois pedidos ao mesmo tempo: só quem entrou de fato grava o aviso no canal.
      if (afetadas(r) === 0) return false;
      await mensagemDeSistema(t, canal.id, M.sistemaEntrou(pessoa.nome || M.usuario));
      return true;
    }),
  );
  return { canal, entrou };
}

/**
 * leave (CH13, XC3): nem o geral nem conversa direta; sendo membro, sai com o
 * aviso. seg1-04 (XC34, PDC21): quem não participa de um canal privado ou de
 * uma conversa direta recebe o mesmo 404 do canal inexistente, antes de
 * qualquer leitura do nome — o PHP responde "Você saiu do canal #<nome>" a
 * qualquer um, e os nomes dos canais privados saíam percorrendo os ids. O
 * canal público continua como no PHP (o nome dele já é público).
 */
export async function sairDoCanal(db: Db, pessoa: Pessoa, canalId: number): Promise<CanalBruto> {
  const canal = await acharCanal(db, canalId);
  if (!canal) throw new RecusaChat(404, 'nao_encontrado', M.canalNaoEncontrado);
  if (canal.tipo !== 'public' && !(await ehMembro(db, canal.id, pessoa.id))) {
    throw new RecusaChat(404, 'nao_encontrado', M.canalNaoEncontrado);
  }
  if (canal.geral) throw new RecusaChat(422, 'geral', M.geralNaoSai);
  if (canal.tipo === 'direct') throw new RecusaChat(422, 'direta', M.diretaNaoSai);
  await db.transaction(async (tx) => {
    const t = comoDb(tx);
    const r = await t.execute(
      sql`DELETE FROM chat_channel_members WHERE channel_id = ${canal.id} AND user_id = ${pessoa.id}`,
    );
    if (afetadas(r) > 0) await mensagemDeSistema(t, canal.id, M.sistemaSaiu(pessoa.nome || M.usuario));
  });
  return canal;
}

// ---------------------------------------------------------------------------
// Conversa direta (CH14, XC2) e favorito (CH15)
// ---------------------------------------------------------------------------

/**
 * Channel::directChannel: a conversa direta em que os dois são os únicos
 * membros — e não arquivada (fid2-02, XC3): uma direta que o PHP deixou
 * arquivada (só por um POST forjado; a tela do PHP não oferece arquivar
 * direta, PDC2) prendia o par para sempre — o PHP e a versão anterior a
 * devolviam, e o envio nela dá "Canal inválido.". Agora o par ganha uma
 * conversa nova (o slug `dm-<menor>-<maior>` já existe: vai com o sufixo de
 * tempo, como no PHP) e a arquivada fica como está.
 */
const SQL_ACHAR_DIRETA = `SELECT c.id FROM chat_channels c
  INNER JOIN chat_channel_members cm1 ON cm1.channel_id = c.id AND cm1.user_id = ?
  INNER JOIN chat_channel_members cm2 ON cm2.channel_id = c.id AND cm2.user_id = ?
  WHERE c.type = 'direct' AND c.is_archived = 0
    AND (SELECT COUNT(*) FROM chat_channel_members cm3 WHERE cm3.channel_id = c.id) = 2
  LIMIT 1`;

async function acharDireta(db: Db, a: number, b: number): Promise<number | null> {
  const [l] = await linhas<{ id: number }>(
    db,
    sql`SELECT c.id FROM chat_channels c
          INNER JOIN chat_channel_members cm1 ON cm1.channel_id = c.id AND cm1.user_id = ${a}
          INNER JOIN chat_channel_members cm2 ON cm2.channel_id = c.id AND cm2.user_id = ${b}
         WHERE c.type = 'direct' AND c.is_archived = 0
           AND (SELECT COUNT(*) FROM chat_channel_members cm3 WHERE cm3.channel_id = c.id) = 2
         LIMIT 1`,
  );
  return l ? Number(l.id) : null;
}

/**
 * Base do nome da trava da conversa direta do par; o nome completo leva o
 * banco (Nucleo.SQL_NOME_DA_TRAVA): o GET_LOCK vale para o servidor inteiro,
 * e o mesmo par de ids em outro banco é outra conversa.
 */
export const travaDaDireta = (menor: number, maior: number): string =>
  `unificar:chat:direta:${menor}-${maior}`;

/**
 * direct: acha ou cria a conversa direta, sob a trava do par no MariaDB
 * (XC2): dois pedidos ao mesmo tempo para o mesmo par dão uma conversa só.
 * A procura e a criação depois da trava rodam na MESMA conexão da trava: quem
 * espera a trava segura só a própria conexão, e quem a tem não precisa de
 * outra do pool (vinte pedidos com um pool de dez não se travam).
 */
export async function abrirDireta(banco: Banco, pessoa: Pessoa, alvo: number): Promise<number> {
  const { db } = banco;
  if (alvo <= 0 || alvo === pessoa.id) throw new RecusaChat(422, 'validacao', M.usuarioInvalido);
  if (!(await pessoaAtiva(db, alvo))) throw new RecusaChat(404, 'nao_encontrado', M.usuarioNaoEncontrado);
  const existente = await acharDireta(db, pessoa.id, alvo);
  if (existente) return existente;

  const menor = Math.min(pessoa.id, alvo);
  const maior = Math.max(pessoa.id, alvo);
  const trava = travaDaDireta(menor, maior);
  const conexao = await banco.pool.getConnection();
  try {
    const [r] = await conexao.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 10) AS ok`, [trava]);
    if (Number((r as { ok: number | null }[])[0]?.ok) !== 1)
      throw new Error('trava da conversa direta ocupada');
    try {
      const [achadas] = await conexao.query(SQL_ACHAR_DIRETA, [pessoa.id, alvo]);
      const achada = (achadas as { id: number }[])[0];
      if (achada) return Number(achada.id);
      const base = `dm-${menor}-${maior}`;
      const [livre] = await conexao.query('SELECT id FROM chat_channels WHERE slug = ? LIMIT 1', [base]);
      const slug = (livre as unknown[]).length === 0 ? base : `${base}-${Math.floor(Date.now() / 1000)}`;
      await conexao.beginTransaction();
      try {
        const [ins] = await conexao.query(
          "INSERT INTO chat_channels (name, slug, description, type, created_by, is_archived) VALUES (?, ?, '', 'direct', ?, 0)",
          [slug, slug, pessoa.id],
        );
        const canalId = Number((ins as { insertId: number }).insertId);
        await conexao.query(
          "INSERT IGNORE INTO chat_channel_members (channel_id, user_id, role, joined_at) VALUES (?, ?, 'member', NOW()), (?, ?, 'member', NOW())",
          [canalId, pessoa.id, canalId, alvo],
        );
        await conexao.commit();
        return canalId;
      } catch (e) {
        await conexao.rollback();
        throw e;
      }
    } finally {
      await conexao.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [trava]);
    }
  } finally {
    conexao.release();
  }
}

/** Channel::toggleFavorite: alterna e devolve o novo estado. */
export async function alternarFavorito(db: Db, canal: number, usuario: number): Promise<boolean> {
  const saiu = afetadas(
    await db.execute(
      sql`DELETE FROM chat_channel_favorites WHERE channel_id = ${canal} AND user_id = ${usuario}`,
    ),
  );
  if (saiu > 0) return false;
  await db.execute(sql`INSERT IGNORE INTO chat_channel_favorites (user_id, channel_id, created_at)
    VALUES (${usuario}, ${canal}, NOW())`);
  return true;
}
