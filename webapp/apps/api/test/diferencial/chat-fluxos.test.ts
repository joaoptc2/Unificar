/**
 * Diferencial dos fluxos do chat (docs/porte-chat.md §7.1): o PHP de verdade
 * (php -S em 127.0.0.1, numa cópia do banco) e o app (noutra cópia, do
 * mesmo estado) recebem o mesmo gesto da pessoa, passo a passo; depois de
 * cada passo as linhas de chat_*, notifications e audit_log das duas cópias
 * são comparadas linha a linha. Os ids coincidem (mesmo estado, mesma ordem
 * de gravação). As divergências da §5 entram como transformação explícita
 * do lado do PHP, conferida no próprio passo.
 *
 * Depois, as leituras nos dois sentidos: os modelos do PHP
 * (test/diferencial/php/chat.php) e as consultas do app leem cada cópia e
 * dão o mesmo resultado; e a rotina de retenção, que o PHP não tem, deixa o
 * banco coerente para as leituras do PHP.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import {
  buscarMensagens,
  canaisDaPessoa,
  canaisPublicos,
  linhas,
  membrosDoCanal,
  mensagensDoCanal,
  mensagensFixadas,
  naoLidasPorCanal,
  pesquisarPessoas,
  respostasDaThread,
} from '../../src/modulos/chat/consultas';
import { TRECHO_NAS_NOTIFICACOES } from '../../src/modulos/chat/mensagens';
import { PresencaChat } from '../../src/modulos/chat/presenca';
import { tarefaRetencao } from '../../src/modulos/chat/retencao';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { CHAVES_MEMBRO, CHAVES_TODAS, criarCanal, limparChat, pessoaDoChat } from '../apoio/chat';
import { raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { apagarBanco, bancoDaCopia, BANCO_TESTE, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { multipart, PNG_1PX } from '../apoio/intranet';
import { ClientePhp, CONFIG_PHP, ServidorPhp } from '../apoio/servidorPhp';

const P = 'chat10f_';
const SENHA = 'Senha@Ficticia1';
/**
 * Porta do `php -S`: uma porta livre qualquer, como os outros diferenciais
 * (uma porta fixa faria duas rodadas do `pnpm test` na mesma máquina se
 * chocarem); `CHAT_FLUXOS_PORTA_PHP` fixa uma, para quem roda numa faixa de
 * portas combinada (porte-chat.md §19.2).
 */
const PORTA_PHP = process.env.CHAT_FLUXOS_PORTA_PHP ? Number(process.env.CHAT_FLUXOS_PORTA_PHP) : undefined;
const COPIA_PHP = nomeDaCopia('fluxo_php');
const COPIA_NODE = nomeDaCopia('fluxo_node');
const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), 'php/chat.php');

type Nome = 'mod' | 'ana' | 'bia' | 'caio' | 'h1' | 'h2';
const ids = {} as Record<Nome, number>;
const canais = { pub: 0, priv: 0, geral: 0, dm: 0, categoria: 0 };
let primeiroCanal = 0;

let raiz: RaizDeTeste;
let servidor: ServidorPhp;
let amb: AmbienteTeste;
let bancoPhp: Banco;
const php = {} as Record<Nome, ClientePhp>;
const node = {} as Record<Nome, Sessao>;

function lerPhp<T>(banco: string, consultas: ({ tipo: string } & Record<string, unknown>)[]): T[] {
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [HARNESS], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: banco },
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

/** O que os passos leem das respostas do app (os ids que nascem num lado e servem ao passo seguinte). */
interface RespostaDoApp {
  id: number;
  canalId: number;
  canais: { id: number }[];
  mensagem: { id: number };
}

/** Um pedido ao app como a tela faria. */
async function app(
  quem: Nome,
  metodo: string,
  url: string,
  corpo?: unknown,
): Promise<{ status: number; json: () => RespostaDoApp }> {
  const r = await amb.app.inject({
    method: metodo as 'GET',
    url: `${API}/chat${url}`,
    ...comSessao(node[quem]),
    ...(corpo === undefined ? {} : { payload: corpo as Record<string, unknown> }),
  });
  return { status: r.statusCode, json: () => r.json<RespostaDoApp>() };
}

/**
 * O app depois de uma ação que, no PHP, redireciona para a tela do chat
 * (store, join, direct, update → page=chat&channel_id=N; leave, archive →
 * page=chat): a tela do app abre a lista e o canal, como o PHP abre a página
 * (entrada nos gerais, leitura do canal aberto, presença).
 */
async function abrirChatNoApp(quem: Nome, canal?: number): Promise<void> {
  const lista = (await app(quem, 'GET', '/canais')).json().canais as { id: number }[];
  const alvo = canal && lista.some((c) => c.id === canal) ? canal : lista[0]?.id;
  if (alvo) await app(quem, 'GET', `/canais/${alvo}`);
}

/** POST de um endpoint JSON do PHP (o fetch do chat.js), com o corpo lido como JSON. */
async function phpJson(quem: Nome, caminho: string, campos: Record<string, string | string[]>) {
  const r = await php[quem].postar(caminho, campos);
  try {
    return { status: r.status, json: JSON.parse(r.corpo) as Record<string, unknown> };
  } catch {
    return { status: r.status, json: { bruto: r.corpo.slice(0, 300) } as Record<string, unknown> };
  }
}

// ---------------------------------------------------------------------------
// Fotografia das duas cópias
// ---------------------------------------------------------------------------

type Linha = Record<string, unknown>;
interface Foto {
  canais: Linha[];
  membros: Linha[];
  mensagens: Linha[];
  reacoes: Linha[];
  mencoes: Linha[];
  anexos: Linha[];
  favoritos: Linha[];
  categorias: Linha[];
  presenca: Linha[];
  avisos: Linha[];
  auditoria: Linha[];
  settings: Linha[];
}

async function foto(b: Banco): Promise<Foto> {
  const db = b.db;
  const doCanal = sql`(id >= ${primeiroCanal} OR id = ${canais.geral})`;
  const pessoas = sql`(${sql.join(
    Object.values(ids).map((i) => sql`${i}`),
    sql`, `,
  )})`;
  const msgs = sql`(SELECT id FROM chat_messages WHERE channel_id IN (SELECT id FROM chat_channels WHERE ${doCanal}))`;
  return {
    canais: await linhas(
      db,
      sql`SELECT id, name, slug, description, type, topic, created_by, is_archived, is_general, is_readonly,
                 retention_days, slow_mode_seconds, max_pinned, allow_threads, category_id
            FROM chat_channels WHERE ${doCanal} ORDER BY id`,
    ),
    membros: await linhas(
      db,
      sql`SELECT channel_id, user_id, role, notifications, last_read_message_id FROM chat_channel_members
           WHERE channel_id IN (SELECT id FROM chat_channels WHERE ${doCanal}) ORDER BY channel_id, user_id`,
    ),
    mensagens: await linhas(
      db,
      sql`SELECT id, channel_id, user_id, parent_id, content, type, is_edited, edited_at IS NOT NULL AS editada_em,
                 is_pinned, pinned_by, pinned_at IS NOT NULL AS fixada_em, reply_count, reaction_count,
                 deleted_at IS NOT NULL AS excluida
            FROM chat_messages WHERE id IN ${msgs} ORDER BY id`,
    ),
    reacoes: await linhas(
      db,
      sql`SELECT message_id, user_id, emoji FROM chat_message_reactions WHERE message_id IN ${msgs}
           ORDER BY message_id, user_id, emoji`,
    ),
    mencoes: await linhas(
      db,
      sql`SELECT message_id, user_id, team_id, type FROM chat_mentions WHERE message_id IN ${msgs}
           ORDER BY message_id, type, user_id`,
    ),
    anexos: await linhas(
      db,
      sql`SELECT message_id, user_id, original_name, SUBSTRING_INDEX(file_path, '.', -1) AS extensao,
                 LEFT(file_path, 25) AS pasta, CHAR_LENGTH(file_path) AS tamanho, file_type, file_size
            FROM chat_message_attachments WHERE message_id IN ${msgs} ORDER BY id`,
    ),
    favoritos: await linhas(
      db,
      sql`SELECT user_id, channel_id FROM chat_channel_favorites WHERE user_id IN ${pessoas} ORDER BY user_id, channel_id`,
    ),
    categorias: await linhas(
      db,
      sql`SELECT id, name, order_num, created_by FROM chat_channel_categories WHERE name LIKE ${`${P}%`} ORDER BY id`,
    ),
    presenca: await linhas(
      db,
      sql`SELECT user_id, status FROM chat_presence WHERE user_id IN ${pessoas} ORDER BY user_id`,
    ),
    avisos: await linhas(
      db,
      sql`SELECT user_id, module, type, title, message, link, read_at IS NOT NULL AS lida
            FROM notifications WHERE user_id IN ${pessoas} ORDER BY id`,
    ),
    auditoria: await linhas(
      db,
      sql`SELECT user_id, module, action, entity, entity_id, details FROM audit_log
           WHERE module = 'chat' AND user_id IN ${pessoas} ORDER BY id`,
    ),
    settings: await linhas(
      db,
      sql`SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'chat.%' ORDER BY setting_key`,
    ),
  };
}

/**
 * As divergências da §5 que valem em todo passo, aplicadas ao lado do PHP:
 * D6 (edição sem texto na auditoria) e D4 (a excluída perde o texto).
 */
function comDivergencias(f: Foto): Foto {
  return {
    ...f,
    auditoria: f.auditoria.map((a) => (a.action === 'edit_message' ? { ...a, details: null } : a)),
    mensagens: f.mensagens.map((m) => (Number(m.excluida) === 1 ? { ...m, content: '' } : m)),
    // seg1-01 (TRECHO_NAS_NOTIFICACOES): os avisos do chat do app não levam o trecho da mensagem.
    avisos: TRECHO_NAS_NOTIFICACOES
      ? f.avisos
      : f.avisos.map((a) => (a.module === 'chat' ? { ...a, message: null } : a)),
  };
}

type Ajuste = (fotoPhp: Foto, fotoApp: Foto) => Foto;

/** Divergências registradas num passo que continuam valendo nos seguintes (a linha gravada fica). */
const persistentes: Ajuste[] = [];

/**
 * Leva para o lado do PHP as linhas do app que casam com o filtro, na mesma
 * posição (as listas vêm ordenadas igual dos dois lados).
 */
function trazerDoApp(campo: 'mencoes' | 'avisos', casa: (l: Linha) => boolean): Ajuste {
  return (fp, fa) => {
    const lista = [...fp[campo]];
    fa[campo].forEach((l, i) => {
      if (casa(l)) lista.splice(i, 0, l);
    });
    return { ...fp, [campo]: lista };
  };
}

/** Executa o mesmo gesto nos dois lados e compara as fotografias. */
async function passo(
  nome: string,
  noPhp: () => Promise<unknown>,
  noApp: () => Promise<unknown>,
  ajuste?: Ajuste,
): Promise<void> {
  await noPhp();
  await noApp();
  const [fp, fa] = [await foto(bancoPhp), await foto(amb.deps.banco)];
  let esperado = comDivergencias(fp);
  for (const a of persistentes) esperado = a(esperado, fa);
  if (ajuste) esperado = ajuste(esperado, fa);
  expect(fa, nome).toEqual(esperado);
}

beforeAll(async () => {
  // Estado de partida no banco de testes, copiado para as duas cópias.
  const base = bancoDaCopia(BANCO_TESTE);
  try {
    await limparChat(base.db, P);
    await limparFixtures(base.db, P);
    const hash = await gerarHashSenha(SENHA);
    const pessoas: [Nome, readonly string[], string][] = [
      ['mod', CHAVES_TODAS, 'Moderador Fluxo Chat'],
      ['ana', CHAVES_MEMBRO, 'Ana Fluxo Chat'],
      ['bia', CHAVES_MEMBRO, 'Bia Fluxo Chat'],
      ['caio', CHAVES_MEMBRO, 'Caio Fluxo Chat'],
      ['h1', CHAVES_MEMBRO, 'Homonimo Fluxo'],
      ['h2', CHAVES_MEMBRO, 'Homonimo Fluxo'],
    ];
    for (const [n, chaves, completo] of pessoas) {
      ids[n] = await pessoaDoChat(base.db, P, n, chaves, { hash, nomeCompleto: completo });
    }
    const [g] = await linhas<{ id: number }>(
      base.db,
      sql`SELECT id FROM chat_channels WHERE is_general = 1 AND is_archived = 0 ORDER BY id LIMIT 1`,
    );
    canais.geral = g ? Number(g.id) : await criarCanal(base.db, { nome: `${P}geral`, geral: true });
    canais.pub = await criarCanal(base.db, {
      nome: `${P}publico`,
      criador: ids.ana,
      membros: [
        [ids.ana, 'owner'],
        [ids.bia, 'member'],
      ],
    });
    primeiroCanal = canais.pub;
    const [cat] = (await base.db.execute(
      sql`INSERT INTO chat_channel_categories (name, order_num, created_by) VALUES (${`${P}Setores`}, 1, ${ids.mod})`,
    )) as unknown as [{ insertId: number }];
    canais.categoria = cat.insertId;
  } finally {
    await base.encerrar();
  }
  copiarBanco(COPIA_PHP);
  copiarBanco(COPIA_NODE);
  bancoPhp = bancoDaCopia(COPIA_PHP);

  raiz = raizDeTeste();
  servidor = await ServidorPhp.iniciar(COPIA_PHP, raiz.ambientePhp, {
    raizPublica: raiz.publica,
    sessoesProprias: true,
    ...(PORTA_PHP ? { porta: PORTA_PHP } : {}),
  });
  amb = await montarAmbiente({
    extra: {
      DB_NAME: COPIA_NODE,
      REDIS_PREFIX: `chat10:${randomBytes(4).toString('hex')}:`,
      UPLOADS_DIR: raiz.uploads,
    },
  });
  for (const n of Object.keys(ids) as Nome[]) {
    php[n] = new ClientePhp(servidor.url);
    await php[n].entrar(`${P}${n}`, SENHA);
    node[n] = (await entrar(amb.app, `${P}${n}`, SENHA)).sessao!;
  }
}, 180_000);

afterAll(async () => {
  await amb?.encerrar();
  await servidor?.parar();
  await bancoPhp?.encerrar();
  raiz?.apagar();
  apagarBanco(COPIA_PHP);
  apagarBanco(COPIA_NODE);
  const base = bancoDaCopia(BANCO_TESTE);
  try {
    await limparChat(base.db, P);
    await limparFixtures(base.db, P);
  } finally {
    await base.encerrar();
  }
});

// ---------------------------------------------------------------------------
// Os passos (o mesmo gesto nos dois lados)
// ---------------------------------------------------------------------------

describe('fluxos do chat: o mesmo gesto no PHP e no app', () => {
  it('as duas cópias partem iguais', async () => {
    expect(await foto(amb.deps.banco)).toEqual(await foto(bancoPhp));
  });

  it('abrir o chat no canal público (entrada nos gerais, leitura, presença)', async () => {
    await passo(
      'abrir',
      () => php.ana.get(`index.php?m=chat&page=chat&channel_id=${canais.pub}`),
      async () => {
        await app('ana', 'GET', '/canais');
        await app('ana', 'GET', `/canais/${canais.pub}`);
      },
    );
  });

  let raiz1 = 0;
  it('enviar com menção individual', async () => {
    await passo(
      'menção',
      () =>
        phpJson('ana', 'index.php?m=chat&page=api&action=sendMessage', {
          channel_id: String(canais.pub),
          content: '  Bom dia, @Bia.Fluxo.Chat!\r\nTudo certo?  ',
        }),
      async () => {
        const r = await app('ana', 'POST', `/canais/${canais.pub}/mensagens`, {
          conteudo: '  Bom dia, @Bia.Fluxo.Chat!\r\nTudo certo?  ',
        });
        raiz1 = r.json().mensagem.id;
      },
    );
  });

  let resposta1 = 0;
  it('responder na thread e responder à resposta (vai para a raiz; aviso ao autor da respondida)', async () => {
    await passo(
      'thread',
      () =>
        phpJson('bia', 'index.php?m=chat&page=api&action=sendMessage', {
          channel_id: String(canais.pub),
          content: 'Tudo, e você?',
          parent_id: String(raiz1),
        }),
      async () => {
        const r = await app('bia', 'POST', `/canais/${canais.pub}/mensagens`, {
          conteudo: 'Tudo, e você?',
          respostaA: raiz1,
        });
        resposta1 = r.json().mensagem.id;
      },
    );
    await passo(
      'resposta da resposta',
      () =>
        phpJson('ana', 'index.php?m=chat&page=api&action=sendMessage', {
          channel_id: String(canais.pub),
          content: 'Ótimo!',
          parent_id: String(resposta1),
        }),
      () =>
        app('ana', 'POST', `/canais/${canais.pub}/mensagens`, { conteudo: 'Ótimo!', respostaA: resposta1 }),
    );
  });

  it('reagir, desfazer e reagir com outro emoji', async () => {
    for (const emoji of ['👍', '👍', '🎉']) {
      await passo(
        `reação ${emoji}`,
        () =>
          phpJson('bia', 'index.php?m=chat&page=api&action=toggleReaction', {
            message_id: String(raiz1),
            emoji,
          }),
        () => app('bia', 'POST', `/mensagens/${raiz1}/reacoes`, { emoji }),
      );
    }
  });

  it('editar (a auditoria do app não leva o texto: D6)', async () => {
    await passo(
      'editar',
      () =>
        phpJson('ana', 'index.php?m=chat&page=api&action=editMessage', {
          message_id: String(raiz1),
          content: 'Bom dia, @Bia.Fluxo.Chat! (editada)',
        }),
      () => app('ana', 'PUT', `/mensagens/${raiz1}`, { conteudo: 'Bom dia, @Bia.Fluxo.Chat! (editada)' }),
    );
  });

  it('o moderador entra no canal público e fixa a raiz', async () => {
    await passo(
      'entrar',
      () => php.mod.postar('index.php?m=chat&page=channels&action=join', { channel_id: String(canais.pub) }),
      async () => {
        await app('mod', 'POST', `/canais/${canais.pub}/entrar`);
        await abrirChatNoApp('mod', canais.pub);
      },
    );
    await passo(
      'fixar',
      () => phpJson('mod', 'index.php?m=chat&page=api&action=pinMessage', { message_id: String(raiz1) }),
      () => app('mod', 'POST', `/mensagens/${raiz1}/fixar`),
    );
  });

  it('excluir dentro da janela (o app apaga o texto: D4)', async () => {
    let id = 0;
    await passo(
      'enviar para excluir',
      () =>
        phpJson('ana', 'index.php?m=chat&page=api&action=sendMessage', {
          channel_id: String(canais.pub),
          content: 'mensagem errada',
          parent_id: String(raiz1),
        }),
      async () => {
        id = (
          await app('ana', 'POST', `/canais/${canais.pub}/mensagens`, {
            conteudo: 'mensagem errada',
            respostaA: raiz1,
          })
        ).json().mensagem.id;
      },
    );
    await passo(
      'excluir',
      () => phpJson('ana', 'index.php?m=chat&page=api&action=deleteMessage', { message_id: String(id) }),
      () => app('ana', 'DELETE', `/mensagens/${id}`),
    );
  });

  it('anexo: envio só com o arquivo (tipo file) e exclusão (XC5: o app apaga o anexo)', async () => {
    let id = 0;
    await passo(
      'enviar anexo',
      () =>
        php.ana.postar('index.php?m=chat&page=api&action=sendMessage', {
          channel_id: String(canais.pub),
          content: '',
          attachment: new File([PNG_1PX], 'escala.png', { type: 'image/png' }),
        }),
      async () => {
        const corpo = multipart(
          { conteudo: '' },
          { anexo: { nome: 'escala.png', tipo: 'image/png', bytes: PNG_1PX } },
        );
        const r = await amb.app.inject({
          method: 'POST',
          url: `${API}/chat/canais/${canais.pub}/mensagens/anexo`,
          cookies: { unificar_sessao: node.ana.cookie },
          headers: { ...corpo.headers, 'x-csrf-token': node.ana.csrf },
          payload: corpo.payload,
        });
        id = r.json().mensagem.id;
      },
    );
    await passo(
      'excluir com anexo',
      () => phpJson('ana', 'index.php?m=chat&page=api&action=deleteMessage', { message_id: String(id) }),
      () => app('ana', 'DELETE', `/mensagens/${id}`),
      (fp) => {
        // O PHP deixa a linha (e o arquivo) do anexo da excluída; o app apaga os dois.
        const semAnexoDaExcluida: Ajuste = (f) => ({
          ...f,
          anexos: f.anexos.filter((a) => Number(a.message_id) !== id),
        });
        expect(fp.anexos.filter((a) => Number(a.message_id) === id)).toHaveLength(1);
        persistentes.push(semAnexoDaExcluida);
        return semAnexoDaExcluida(fp, fp);
      },
    );
  });

  it('marcar como lido e favoritar', async () => {
    await passo(
      'lido',
      () =>
        phpJson('bia', 'index.php?m=chat&page=api&action=markChannelRead', {
          channel_id: String(canais.pub),
        }),
      () => app('bia', 'POST', `/canais/${canais.pub}/lido`),
    );
    await passo(
      'favorito',
      () =>
        phpJson('bia', 'index.php?m=chat&page=api&action=toggleFavorite', { channel_id: String(canais.pub) }),
      () => app('bia', 'POST', `/canais/${canais.pub}/favorito`),
    );
  });

  it('criar canal privado com membros', async () => {
    await passo(
      'criar',
      () =>
        php.ana.postar('index.php?m=chat&page=channels&action=store', {
          name: `${P}Plantão Noturno`,
          description: 'Escala da noite',
          type: 'private',
          category_id: String(canais.categoria),
          members: [String(ids.bia), String(ids.caio)],
        }),
      async () => {
        const r = await app('ana', 'POST', '/canais', {
          nome: `${P}Plantão Noturno`,
          descricao: 'Escala da noite',
          tipo: 'private',
          categoriaId: canais.categoria,
          membros: [ids.bia, ids.caio],
        });
        canais.priv = r.json().id;
        await abrirChatNoApp('ana', canais.priv);
      },
    );
  });

  it('adicionar e remover membro (avisos, mensagens de sistema e auditoria)', async () => {
    await passo(
      'adicionar',
      () =>
        phpJson('ana', 'index.php?m=chat&page=channels&action=addMember', {
          channel_id: String(canais.priv),
          user_id: String(ids.h2),
        }),
      () => app('ana', 'POST', `/canais/${canais.priv}/membros`, { usuarioId: ids.h2 }),
    );
    await passo(
      'remover',
      () =>
        phpJson('ana', 'index.php?m=chat&page=channels&action=removeMember', {
          channel_id: String(canais.priv),
          user_id: String(ids.caio),
        }),
      () => app('ana', 'DELETE', `/canais/${canais.priv}/membros/${ids.caio}`),
    );
  });

  it('editar e configurar o canal', async () => {
    await passo(
      'editar canal',
      () =>
        php.ana.postar('index.php?m=chat&page=channels&action=update', {
          id: String(canais.priv),
          name: `${P}Plantão Noturno UTI`,
          description: 'Escala da noite (UTI)',
          topic: 'Passagem de plantão às 19h',
          category_id: String(canais.categoria),
        }),
      async () => {
        await app('ana', 'PUT', `/canais/${canais.priv}`, {
          nome: `${P}Plantão Noturno UTI`,
          descricao: 'Escala da noite (UTI)',
          topico: 'Passagem de plantão às 19h',
          categoriaId: canais.categoria,
        });
        await abrirChatNoApp('ana', canais.priv);
      },
    );
    await passo(
      'configurar',
      () =>
        php.ana.postar('index.php?m=chat&page=channels&action=updateSettings', {
          id: String(canais.priv),
          is_readonly: '0',
          retention_days: '30',
          slow_mode_seconds: '0',
          max_pinned: '10',
          allow_threads: '1',
        }),
      () =>
        app('ana', 'PUT', `/canais/${canais.priv}/configuracoes`, {
          somenteLeitura: false,
          retencaoDias: 30,
          modoLentoSegundos: 0,
          maxFixadas: 10,
          threads: true,
        }),
    );
  });

  it('PDC1/XC1: homônimo — o PHP escolhe quem não é membro e não avisa ninguém; o app avisa o membro', async () => {
    let id = 0;
    await passo(
      'homônimo',
      () =>
        phpJson('ana', 'index.php?m=chat&page=api&action=sendMessage', {
          channel_id: String(canais.priv),
          content: 'Plantão com @Homonimo.Fluxo',
        }),
      async () => {
        id = (
          await app('ana', 'POST', `/canais/${canais.priv}/mensagens`, {
            conteudo: 'Plantão com @Homonimo.Fluxo',
          })
        ).json().mensagem.id;
      },
      (fp, fa) => {
        // O PHP não gravou menção (LIMIT 1 achou o h1, que não é membro). O app
        // grava a de h2 (o único homônimo membro) e o aviso dele.
        expect(fp.mencoes.filter((m) => Number(m.message_id) === id)).toEqual([]);
        expect(fa.mencoes.filter((m) => Number(m.message_id) === id)).toEqual([
          { message_id: id, user_id: ids.h2, team_id: null, type: 'user' },
        ]);
        const avisoApp = fa.avisos.find((a) => String(a.link).endsWith(`#msg-${id}`));
        expect(avisoApp).toMatchObject({ user_id: ids.h2, type: 'mention' });
        const daMensagem = trazerDoApp('mencoes', (l) => Number(l.message_id) === id);
        const doAviso = trazerDoApp('avisos', (l) => String(l.link).endsWith(`#msg-${id}`));
        persistentes.push(daMensagem, doAviso);
        return doAviso(daMensagem(fp, fa), fa);
      },
    );
  });

  it('conversa direta por POST e mensagem com menção (XC18: só o aviso de dm no app)', async () => {
    await passo(
      'abrir direta',
      () => php.bia.postar('index.php?m=chat&page=channels&action=direct', { user_id: String(ids.caio) }),
      async () => {
        canais.dm = (await app('bia', 'POST', '/diretas', { usuarioId: ids.caio })).json().canalId;
        await abrirChatNoApp('bia', canais.dm);
      },
    );
    await passo(
      'mensagem na direta',
      () =>
        phpJson('bia', 'index.php?m=chat&page=api&action=sendMessage', {
          channel_id: String(canais.dm),
          content: '@Caio.Fluxo.Chat pode me ligar?',
        }),
      () =>
        app('bia', 'POST', `/canais/${canais.dm}/mensagens`, { conteudo: '@Caio.Fluxo.Chat pode me ligar?' }),
      (fp) => {
        const repetido = fp.avisos.filter(
          (a) => a.type === 'mention' && String(a.title).includes('mensagem direta'),
        );
        expect(repetido).toHaveLength(1);
        const semRepetido: Ajuste = (f) => ({
          ...f,
          avisos: f.avisos.filter(
            (a) => !(a.type === 'mention' && String(a.title).includes('mensagem direta')),
          ),
        });
        persistentes.push(semRepetido);
        return semRepetido(fp, fp);
      },
    );
  });

  it('sair do canal público e arquivar o privado', async () => {
    await passo(
      'sair',
      () => php.bia.postar('index.php?m=chat&page=channels&action=leave', { channel_id: String(canais.pub) }),
      async () => {
        await app('bia', 'POST', `/canais/${canais.pub}/sair`);
        await abrirChatNoApp('bia');
      },
    );
    await passo(
      'arquivar',
      () => php.mod.postar('index.php?m=chat&page=channels&action=archive', { id: String(canais.priv) }),
      async () => {
        await app('mod', 'POST', `/canais/${canais.priv}/arquivar`);
        await abrirChatNoApp('mod');
      },
    );
  });

  it('categorias: criar com canais, editar, excluir', async () => {
    let cat = 0;
    await passo(
      'criar categoria',
      () =>
        php.mod.postar('index.php?m=chat&page=admin&action=saveCategory', {
          name: `${P}Assistencial`,
          order_num: '3',
          channel_ids: [String(canais.pub), String(canais.dm)],
        }),
      async () => {
        cat = (
          await app('mod', 'POST', '/configuracao/categorias', {
            nome: `${P}Assistencial`,
            ordem: 3,
            canais: [canais.pub, canais.dm],
          })
        ).json().id;
      },
    );
    await passo(
      'editar categoria',
      () =>
        php.mod.postar('index.php?m=chat&page=admin&action=saveCategory', {
          id: String(cat),
          name: `${P}Assistencial 2`,
          order_num: '0',
          channel_ids: [String(canais.priv)],
        }),
      () =>
        app('mod', 'PUT', `/configuracao/categorias/${cat}`, {
          nome: `${P}Assistencial 2`,
          ordem: 0,
          canais: [canais.priv],
        }),
    );
    await passo(
      'excluir categoria',
      () => php.mod.postar('index.php?m=chat&page=admin&action=deleteCategory', { id: String(cat) }),
      () => app('mod', 'DELETE', `/configuracao/categorias/${cat}`),
    );
  });

  it('janela de exclusão e status', async () => {
    await passo(
      'janela',
      () =>
        php.mod.postar('index.php?m=chat&page=admin&action=saveSettings', {
          delete_window_seconds: '120',
          moderator_bypass: '1',
        }),
      () => app('mod', 'PUT', '/configuracao/mensagens', { janelaSegundos: 120, excecaoModerador: true }),
    );
    await passo(
      'status',
      () => phpJson('ana', 'index.php?m=chat&page=api&action=userStatus', { status: 'dnd' }),
      () => app('ana', 'PUT', '/status', { status: 'dnd' }),
    );
  });

  it('canal de nome longo: a resposta na thread grava o aviso com o título cortado nos dois (PDC7, U6)', async () => {
    // Junção da etapa 10 (24/12/2026): antes da U6 (correções urgentes de 23/12/2026) o PHP
    // respondia 500 aqui, com a resposta já gravada ("Data too long" no título do aviso, PDC7);
    // desde a U6 a gravação central do núcleo corta o título, e com texto do BMP o corte é o
    // mesmo do app (XC7).
    const nome = `${P}${'x'.repeat(180)}`;
    let canal = 0;
    let raiz = 0;
    await passo(
      'criar canal de nome longo',
      () =>
        php.ana.postar('index.php?m=chat&page=channels&action=store', {
          name: nome,
          description: 'Canal de nome longo',
          type: 'public',
          members: [String(ids.bia)],
        }),
      async () => {
        canal = (
          await app('ana', 'POST', '/canais', {
            nome,
            descricao: 'Canal de nome longo',
            tipo: 'public',
            membros: [ids.bia],
          })
        ).json().id;
        await abrirChatNoApp('ana', canal);
      },
    );
    await passo(
      'raiz no canal de nome longo',
      () =>
        phpJson('ana', 'index.php?m=chat&page=api&action=sendMessage', {
          channel_id: String(canal),
          content: 'Escala revisada',
        }),
      async () => {
        raiz = (
          await app('ana', 'POST', `/canais/${canal}/mensagens`, { conteudo: 'Escala revisada' })
        ).json().mensagem.id;
      },
    );
    let doPhp: Awaited<ReturnType<typeof phpJson>> | undefined;
    await passo(
      'resposta no canal de nome longo',
      async () => {
        doPhp = await phpJson('bia', 'index.php?m=chat&page=api&action=sendMessage', {
          channel_id: String(canal),
          content: 'Confirmado',
          parent_id: String(raiz),
        });
      },
      () => app('bia', 'POST', `/canais/${canal}/mensagens`, { conteudo: 'Confirmado', respostaA: raiz }),
    );
    expect(doPhp).toMatchObject({ status: 200, json: { success: true } });
    const [aviso] = await linhas<{ title: string }>(
      bancoPhp.db,
      sql`SELECT title FROM notifications WHERE user_id = ${ids.ana} AND type = 'thread'
           AND link LIKE ${`%channel_id=${canal}#msg-${raiz}`}`,
    );
    expect(aviso?.title).toBe(`${`Bia Fluxo Chat respondeu sua mensagem em #${nome}`.slice(0, 189)}…`);
  });
});

// ---------------------------------------------------------------------------
// Leituras nos dois sentidos
// ---------------------------------------------------------------------------

describe('leituras: os modelos do PHP e as consultas do app leem cada cópia igual', () => {
  async function leiturasDoApp(b: Banco, usuario: number) {
    const presenca = new PresencaChat(amb.deps.redis, b.db);
    const lista = await canaisDaPessoa(b.db, presenca, usuario);
    const mensagens = await mensagensDoCanal(b.db, presenca, canais.pub);
    const raiz = mensagens.find((m) => m.respostas > 0);
    return {
      canais: lista.map((c) => ({
        id: c.id,
        nome: c.nome,
        tipo: c.tipo,
        papel: c.papel,
        naoLidas: c.naoLidas,
        ultimaMensagemEm: c.ultimaMensagemEm,
        categoria: c.categoria,
        favorito: c.favorito,
        interlocutor: c.interlocutor?.id ?? null,
      })),
      naoLidas: await naoLidasPorCanal(b.db, usuario),
      mensagens: mensagens.map((m) => ({
        id: m.id,
        autorId: m.autorId,
        conteudo: m.conteudo,
        tipo: m.tipo,
        respostas: m.respostas,
        fixada: m.fixada,
        editada: m.editada,
        anexos: m.anexos.map((a) => a.id),
        reacoes: m.reacoes.map((r) => ({ emoji: r.emoji, quantos: r.quantos })),
      })),
      thread: raiz
        ? (await respostasDaThread(b.db, presenca, raiz.id)).respostas.map((m) => ({
            id: m.id,
            conteudo: m.conteudo,
          }))
        : [],
      raiz: raiz?.id ?? 0,
      busca: (await buscarMensagens(b.db, usuario, 'Fluxo', 50)).map((m) => ({
        id: m.id,
        conteudo: m.conteudo,
      })),
      membros: (await membrosDoCanal(b.db, presenca, canais.pub)).map((m) => ({ id: m.id, papel: m.papel })),
      explorar: (await canaisPublicos(b.db, usuario)).map((c) => ({
        id: c.id,
        membros: c.membros,
        participa: c.participa,
      })),
      fixadas: (await mensagensFixadas(b.db, canais.pub)).map((m) => ({
        id: m.id,
        fixadaPorNome: m.fixadaPorNome,
      })),
      pessoas: (await pesquisarPessoas(b.db, presenca, `${P}`)).map((p) => p.id),
    };
  }

  function leiturasDoPhp(banco: string, usuario: number, raiz: number) {
    const [c, n, m, t, b, mem, e, f, p] = lerPhp<unknown>(banco, [
      { tipo: 'canaisDaPessoa', usuario },
      { tipo: 'naoLidas', usuario },
      { tipo: 'mensagens', canal: canais.pub },
      { tipo: 'thread', pai: raiz },
      { tipo: 'busca', termo: 'Fluxo', usuario, limite: 50 },
      { tipo: 'membros', canal: canais.pub },
      { tipo: 'explorar', usuario },
      { tipo: 'fixadas', canal: canais.pub },
      { tipo: 'pessoas', termo: P },
    ]);
    return {
      canais: c,
      naoLidas: n,
      mensagens: m,
      thread: t,
      raiz,
      busca: b,
      membros: mem,
      explorar: e,
      fixadas: f,
      pessoas: p,
    };
  }

  for (const [rotulo, copia] of [
    ['a cópia gravada pelo PHP', COPIA_PHP],
    ['a cópia gravada pelo app', COPIA_NODE],
  ] as const) {
    it(`${rotulo}: lista, não lidas, mensagens, thread, busca, membros, explorar, fixadas e pessoas`, async () => {
      const b = copia === COPIA_PHP ? bancoPhp : amb.deps.banco;
      for (const quem of ['ana', 'bia', 'mod', 'caio'] as const) {
        const doApp = await leiturasDoApp(b, ids[quem]);
        expect(doApp, `${quem} em ${copia}`).toEqual(leiturasDoPhp(copia, ids[quem], doApp.raiz));
      }
    });
  }
});

// ---------------------------------------------------------------------------
// Rotina de retenção (o PHP não tem): o banco fica coerente para o PHP
// ---------------------------------------------------------------------------

describe('rotina chat-retencao na cópia do app', () => {
  it('apaga o que passou do prazo (thread inteira com a última resposta), limpa as excluídas e o PHP lê coerente', async () => {
    const db = amb.deps.banco.db;
    // Tudo do canal público fica com 40 dias, menos uma resposta recente de uma thread.
    await db.execute(sql`UPDATE chat_channels SET retention_days = 30 WHERE id = ${canais.pub}`);
    await db.execute(
      sql`UPDATE chat_messages SET created_at = NOW() - INTERVAL 40 DAY WHERE channel_id = ${canais.pub}`,
    );
    const [recente] = await linhas<{ id: number; parent_id: number }>(
      db,
      sql`SELECT id, parent_id FROM chat_messages WHERE channel_id = ${canais.pub} AND parent_id IS NOT NULL
           AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`,
    );
    await db.execute(sql`UPDATE chat_messages SET created_at = NOW() WHERE id = ${recente!.id}`);
    const linhasDoJournal: string[] = [];
    const config = amb.deps.config;
    const r = await tarefaRetencao.executar({
      banco: amb.deps.banco,
      config,
      simular: false,
      linha: (t) => linhasDoJournal.push(t),
      parar: new AbortController().signal,
    });
    expect(r.situacao).toBe('ok');
    expect(r.contagens).toMatchObject({ canais: 2 });
    const sobram = await linhas<{
      id: number;
      parent_id: number | null;
      deleted_at: string | null;
      content: string;
    }>(
      db,
      sql`SELECT id, parent_id, deleted_at, content FROM chat_messages WHERE channel_id = ${canais.pub} ORDER BY id`,
    );
    // fica a resposta recente e a raiz dela (a thread sai inteira só com a última resposta)
    expect(sobram.map((m) => m.id).sort()).toEqual([recente!.parent_id, recente!.id].sort());
    const [excluidas] = await linhas<{ n: number }>(
      db,
      sql`SELECT COUNT(*) AS n FROM chat_messages WHERE deleted_at IS NOT NULL AND content <> ''`,
    );
    expect(Number(excluidas!.n)).toBe(0);
    // O PHP lê a cópia depois da rotina com o mesmo resultado do app
    const [msgs, thread, naoLidas] = lerPhp<unknown>(COPIA_NODE, [
      { tipo: 'mensagens', canal: canais.pub },
      { tipo: 'thread', pai: recente!.parent_id },
      { tipo: 'naoLidas', usuario: ids.ana },
    ]);
    const presenca = new PresencaChat(amb.deps.redis, db);
    expect((await mensagensDoCanal(db, presenca, canais.pub)).map((m) => m.id)).toEqual(
      (msgs as { id: number }[]).map((m) => m.id),
    );
    expect((await respostasDaThread(db, presenca, recente!.parent_id)).respostas.map((m) => m.id)).toEqual(
      (thread as { id: number }[]).map((m) => m.id),
    );
    expect(await naoLidasPorCanal(db, ids.ana)).toEqual(naoLidas);
    // o journal só leva contagens
    expect(linhasDoJournal.join('\n')).not.toMatch(/Fluxo|@example|Bom dia/);
  });
});
