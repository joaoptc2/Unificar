/**
 * Apoio dos testes do chat (docs/porte-chat.md §7): pessoas fictícias com
 * as chaves do chat, canais e mensagens direto no banco, e a limpeza de tudo
 * o que os testes criaram — só o que leva o prefixo (pessoas, canais), sem
 * tocar o resto do banco de testes. O Redis de cada teste usa o prefixo
 * `chat10:<aleatório>:`, apagado pelo encerrar() do ambiente.
 */
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Banco, Db } from '@unificar/db';
import { conceder, criarUsuario } from './fixtures';

/** As chaves do preset "member" do module.php. */
export const CHAVES_MEMBRO = [
  'chat.view',
  'chat.create',
  'chat.edit',
  'chat.delete',
  'channels.view',
  'channels.create',
  'search.view',
] as const;

/** Todas as chaves do módulo (o preset "admin"). */
export const CHAVES_TODAS = [
  ...CHAVES_MEMBRO,
  'chat.moderate',
  'settings.view',
  'settings.edit',
  'channels.edit',
  'channels.delete',
  'categories.view',
  'categories.create',
  'categories.edit',
  'categories.delete',
  'emojis.view',
  'emojis.create',
  'emojis.delete',
] as const;

/** Prefixo de Redis próprio de uma execução (o ambiente o apaga no fim). */
export function prefixoRedisDoChat(): string {
  return `chat10:${randomBytes(4).toString('hex')}:`;
}

export async function pessoaDoChat(
  db: Db,
  prefixo: string,
  nome: string,
  chaves: readonly string[],
  opcoes: { senha?: string; hash?: string; nomeCompleto?: string; ativo?: boolean } = {},
): Promise<number> {
  const id = await criarUsuario(db, {
    username: `${prefixo}${nome}`,
    ...(opcoes.hash ? { hash: opcoes.hash } : { senha: opcoes.senha ?? 'Senha@Ficticia1' }),
    email: `${prefixo}${nome}@example.com`,
    nome: opcoes.nomeCompleto ?? `Pessoa ${nome}`,
    ativo: opcoes.ativo ?? true,
  });
  await conceder(db, 'user', id, 'chat', chaves);
  return id;
}

export async function criarCanal(
  db: Db,
  c: {
    nome: string;
    tipo?: 'public' | 'private' | 'direct';
    criador?: number | null;
    membros?: readonly (readonly [number, 'owner' | 'admin' | 'member'])[];
    geral?: boolean;
    somenteLeitura?: boolean;
    modoLento?: number;
    maxFixadas?: number;
    threads?: boolean;
    retencao?: number | null;
    arquivado?: boolean;
  },
): Promise<number> {
  const r = await db.execute(sql`INSERT INTO chat_channels
      (name, slug, description, type, created_by, is_general, is_readonly, slow_mode_seconds, max_pinned,
       allow_threads, retention_days, is_archived)
    VALUES (${c.nome}, ${`${c.nome
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 180)}-${randomBytes(3).toString('hex')}`},
            '', ${c.tipo ?? 'public'}, ${c.criador ?? null}, ${c.geral ? 1 : 0}, ${c.somenteLeitura ? 1 : 0},
            ${c.modoLento ?? 0}, ${c.maxFixadas ?? 50}, ${c.threads === false ? 0 : 1}, ${c.retencao ?? null},
            ${c.arquivado ? 1 : 0})`);
  const id = (r as unknown as [{ insertId: number }])[0].insertId;
  for (const [u, papel] of c.membros ?? []) {
    await db.execute(
      sql`INSERT INTO chat_channel_members (channel_id, user_id, role) VALUES (${id}, ${u}, ${papel})`,
    );
  }
  return id;
}

export async function criarMensagem(
  db: Db,
  m: {
    canal: number;
    autor: number | null;
    conteudo: string;
    pai?: number | null;
    tipo?: string;
    idadeSegundos?: number;
  },
): Promise<number> {
  const quando = m.idadeSegundos ? sql`NOW() - INTERVAL ${m.idadeSegundos} SECOND` : sql`NOW()`;
  const r =
    await db.execute(sql`INSERT INTO chat_messages (channel_id, user_id, parent_id, content, type, created_at, updated_at)
    VALUES (${m.canal}, ${m.autor}, ${m.pai ?? null}, ${m.conteudo}, ${m.tipo ?? 'text'}, ${quando}, ${quando})`);
  return (r as unknown as [{ insertId: number }])[0].insertId;
}

/** Apaga os canais com o prefixo no nome, os das pessoas do prefixo (conversas diretas inclusive) e o resto delas. */
export async function limparChat(db: Db, prefixo: string): Promise<void> {
  const like = `${prefixo}%`;
  const pessoas = sql`(SELECT id FROM users WHERE username LIKE ${like})`;
  await db.execute(sql`DELETE FROM chat_channels WHERE name LIKE ${like}
    OR created_by IN ${pessoas}
    OR (type = 'direct' AND id IN (SELECT channel_id FROM chat_channel_members WHERE user_id IN ${pessoas}))`);
  await db.execute(sql`DELETE FROM chat_messages WHERE user_id IN ${pessoas}`);
  await db.execute(sql`DELETE FROM chat_channel_categories WHERE name LIKE ${like}`);
  await db.execute(
    sql`DELETE FROM chat_custom_emojis WHERE name LIKE ${`${prefixo.replace(/[^a-z0-9_]/g, '_')}%`}`,
  );
  await db.execute(sql`DELETE FROM notifications WHERE user_id IN ${pessoas}`);
  await db.execute(sql`DELETE FROM chat_presence WHERE user_id IN ${pessoas}`);
}

/**
 * Os arquivos de teste que rodam a tarefa chat-retencao (a de integração e o
 * diferencial no banco semeado) não podem rodar ao mesmo tempo: a trava da
 * tarefa (GET_LOCK com o nome da tarefa e o md5 do banco, a do núcleo) vale
 * para o banco de testes que os dois dividem, e a execução de um arquivo
 * faria a do outro sair com "já há uma execução em andamento". Cada um segura esta
 * trava só de teste do começo ao fim (porte-chat.md §15.2); devolve quem a
 * solta.
 */
export async function segurarRetencaoDoTeste(banco: Banco): Promise<() => Promise<void>> {
  const conexao = await banco.pool.getConnection();
  const [r] = await conexao.query("SELECT GET_LOCK('unificar:teste:chat-retencao', 600) AS ok");
  if (Number((r as { ok: number | null }[])[0]?.ok) !== 1) {
    conexao.release();
    throw new Error('a trava de teste da retenção do chat não veio em 10 minutos');
  }
  return async () => {
    await conexao.query("SELECT RELEASE_LOCK('unificar:teste:chat-retencao')");
    conexao.release();
  };
}
