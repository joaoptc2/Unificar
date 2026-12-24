/**
 * Revisão, rodada 2 do chat (docs/porte-chat.md §17): um teste por achado do
 * servidor — o trecho que o PHP gravou nos avisos `dm` e `thread` (seg2-01,
 * fid2-03), a exclusão em corrida e o reply_count desviado (seg2-03), a
 * edição em corrida com a exclusão (seg2-04), os membros iniciais e a
 * frequência da criação de canais (seg2-02), o id escolhido na menção
 * (fid2-01), a conversa direta arquivada (fid2-02), o polling de uma conversa
 * parada (carga2-01), os tetos da busca (carga2-02), os avisos sem varrer a
 * tabela (carga2-03) e a abertura do canal sem a lista de membros (carga2-04).
 *
 * E os da correção das correções (§18): a corrida da edição com a exclusão
 * reproduzida sempre, com a exclusão segurando a linha (seg2-04); os avisos
 * com trecho amarrados à mensagem, sem levar o de outra que continua no canal
 * (vc-seg-01); e o polling de quem volta atrasado a um canal movimentado
 * (vc-carga-01).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { Chat, Nucleo } from '@unificar/shared';
import { mensagensNovas } from '../../src/modulos/chat/consultas';
import { apagarAvisosDasMensagens, mensagensDosAvisos } from '../../src/modulos/chat/mensagens';
import { PresencaChat } from '../../src/modulos/chat/presenca';
import { tarefaRetencao } from '../../src/modulos/chat/retencao';
import type { ContextoTarefa } from '../../src/nucleo/tarefas/tipos';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { configDeTeste, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  CHAVES_MEMBRO,
  CHAVES_TODAS,
  criarCanal,
  criarMensagem,
  limparChat,
  pessoaDoChat,
  prefixoRedisDoChat,
  segurarRetencaoDoTeste,
} from '../apoio/chat';
import { limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirSettings } from '../apoio/nucleo';

const P = 'chat10w_';
const SENHA = 'Senha@Ficticia1';
const MARCA = 'MARCA-REVISAO2-ficticia';
const C = `${API}/chat`;

let amb: AmbienteTeste;
let uploads: string;
let soltarTravaDoTeste: (() => Promise<void>) | null = null;
type Nome = 'ana' | 'bia' | 'caio' | 'mod' | 'criadora';
const ids = {} as Record<Nome, number>;
const s = {} as Record<Nome, Sessao>;

const db = () => amb.deps.banco.db;
async function uma<T>(consulta: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db().execute(consulta)) as unknown as [T[]])[0];
}
function pedir(quem: Nome, metodo: string, url: string, corpo?: unknown, ambiente = amb, sessoes = s) {
  return ambiente.app.inject({
    method: metodo as 'GET',
    url: `${C}${url}`,
    ...comSessao(sessoes[quem]),
    ...(corpo === undefined ? {} : { payload: corpo as Record<string, unknown> }),
  });
}
async function enviar(
  quem: Nome,
  canal: number,
  conteudo: string,
  extra: { respostaA?: number; mencoes?: number[] } = {},
): Promise<number> {
  const r = await pedir(quem, 'POST', `/canais/${canal}/mensagens`, { conteudo, ...extra });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<{ mensagem: { id: number } }>().mensagem.id;
}
const base = (canal: number) => `index.php?m=chat&page=chat&channel_id=${canal}`;

/** Um aviso como o PHP grava (Notifications::add): com o trecho, na hora da mensagem. */
async function avisoDoPhp(
  usuario: number,
  tipo: string,
  trecho: string,
  link: string,
  criadoEm = sql`NOW()`,
): Promise<number> {
  const r = await db()
    .execute(sql`INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
    VALUES (${usuario}, 'chat', ${tipo}, 'Alguém enviou', ${trecho}, ${link}, ${criadoEm})`);
  return (r as unknown as [{ insertId: number }])[0].insertId;
}
const avisosDe = (usuario: number) =>
  uma<{ id: number; type: string; message: string | null; link: string }>(
    sql`SELECT id, type, message, link FROM notifications WHERE user_id = ${usuario} AND module = 'chat' ORDER BY id`,
  );

/** Um pool de uma conexão: o SESSION STATUS conta tudo o que passou por ele. */
function umaConexao(): Banco {
  return criarBanco({
    socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? 'unificar_webapp_test',
    connectionLimit: 1,
  });
}
async function lidas(banco: Banco, f: () => Promise<unknown>): Promise<number> {
  const status = async () => {
    const [ls] = (await banco.db.execute(
      sql`SHOW SESSION STATUS WHERE Variable_name IN ('Handler_read_next', 'Handler_read_rnd_next', 'Handler_read_prev')`,
    )) as unknown as [{ Value: string }[]];
    return ls.reduce((n, l) => n + Number(l.Value), 0);
  };
  const antes = await status();
  await f();
  return (await status()) - antes;
}

function contexto(banco: Banco): ContextoTarefa {
  return {
    banco,
    config: configDeTeste({ UPLOADS_DIR: uploads }),
    simular: false,
    linha: () => {},
    parar: new AbortController().signal,
  };
}

beforeAll(async () => {
  uploads = mkdtempSync(join(tmpdir(), 'chat10-revisao2-'));
  amb = await montarAmbiente({ extra: { REDIS_PREFIX: prefixoRedisDoChat(), UPLOADS_DIR: uploads } });
  soltarTravaDoTeste = await segurarRetencaoDoTeste(amb.deps.banco);
  await limparChat(db(), P);
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  for (const [nome, chaves, completo] of [
    ['ana', CHAVES_MEMBRO, 'Ana Revisao Dois'],
    ['bia', CHAVES_MEMBRO, 'Bia Revisao Dois'],
    ['caio', CHAVES_MEMBRO, 'Caio Revisao Dois'],
    ['mod', CHAVES_TODAS, 'Mod Revisao Dois'],
    ['criadora', CHAVES_MEMBRO, 'Criadora Revisao Dois'],
  ] as const) {
    ids[nome] = await pessoaDoChat(db(), P, nome, chaves, { hash, nomeCompleto: completo });
  }
  for (const nome of Object.keys(ids) as Nome[])
    s[nome] = (await entrar(amb.app, `${P}${nome}`, SENHA)).sessao!;
  await definirSettings(db(), { 'chat.delete_window_seconds': '86400' });
}, 120_000);

afterAll(async () => {
  await limparChat(db(), P);
  await db().execute(sql`DELETE FROM chat_channels WHERE name LIKE ${`${P}%`}`);
  await db().execute(
    sql`DELETE FROM settings WHERE setting_key IN ('cron.executor', 'chat.delete_window_seconds', ${Nucleo.chaveExecucao('chat-retencao')})`,
  );
  await limparFixtures(db(), P);
  await soltarTravaDoTeste?.();
  await amb.encerrar();
  rmSync(uploads, { recursive: true, force: true });
});

describe('seg2-01 / fid2-03: o trecho que o PHP gravou nos avisos sai com a mensagem', () => {
  it('excluir no app apaga o `dm` (sem fragmento), o `thread` (#msg da raiz) e a menção; os avisos alheios ficam', async () => {
    const r = await pedir('ana', 'POST', '/diretas', { usuarioId: ids.bia });
    const direta = r.json<{ canalId: number }>().canalId;
    const dm = await enviar('ana', direta, `${MARCA} direta`);
    const outraDm = await enviar('ana', direta, 'outra direta que fica');
    // Os avisos como o PHP os gravava antes da virada.
    await avisoDoPhp(ids.bia, 'dm', `${MARCA} direta`, base(direta));
    const ficaDm = await avisoDoPhp(ids.bia, 'dm', 'outra direta que fica', base(direta));

    const canal = await criarCanal(db(), {
      nome: `${P}trechos`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
        [ids.caio, 'member'],
      ],
    });
    const raiz = await enviar('bia', canal, 'raiz da bia');
    const resposta = await enviar('ana', canal, `${MARCA} resposta`, { respostaA: raiz });
    await avisoDoPhp(ids.bia, 'thread', `${MARCA} resposta`, `${base(canal)}#msg-${raiz}`);
    // A menção do PHP vem com a linha em chat_mentions (processMentions grava as duas).
    const mencao = await enviar('ana', canal, `${MARCA} menção @${P}caio`);
    await avisoDoPhp(ids.caio, 'mention', `${MARCA} menção @${P}caio`, `${base(canal)}#msg-${mencao}`);
    // Um aviso de outro canal com o mesmo texto e na mesma hora: fica.
    const vizinho = await criarCanal(db(), { nome: `${P}trechosVizinho` });
    const ficaVizinho = await avisoDoPhp(ids.bia, 'thread', `${MARCA} resposta`, `${base(vizinho)}#msg-1`);

    for (const id of [dm, resposta, mencao]) {
      const d = await pedir('ana', 'DELETE', `/mensagens/${id}`);
      expect(d.statusCode, d.body).toBe(200);
    }
    const bia = await avisosDe(ids.bia);
    expect(bia.filter((a) => (a.message ?? '').includes(MARCA)).map((a) => a.id)).toEqual([ficaVizinho]);
    expect(bia.map((a) => a.id)).toContain(ficaDm);
    expect((await avisosDe(ids.caio)).filter((a) => (a.message ?? '').includes(MARCA))).toEqual([]);
    // O feed do sino não mostra mais o trecho.
    const feed = await amb.app.inject({
      method: 'GET',
      url: `${API}/notificacoes/feed`,
      ...comSessao(s.bia),
    });
    expect(feed.statusCode).toBe(200);
    expect(feed.body.split(MARCA).length - 1).toBe(1); // só o do canal vizinho
    expect(outraDm).toBeGreaterThan(0);
  });

  it('mensagem editada: o `dm` do texto antigo sai pela hora', async () => {
    const r = await pedir('ana', 'POST', '/diretas', { usuarioId: ids.caio });
    const direta = r.json<{ canalId: number }>().canalId;
    const id = await enviar('ana', direta, `${MARCA} antes da edição`);
    await avisoDoPhp(ids.caio, 'dm', `${MARCA} antes da edição`, base(direta));
    expect((await pedir('ana', 'PUT', `/mensagens/${id}`, { conteudo: 'depois da edição' })).statusCode).toBe(
      200,
    );
    expect((await pedir('ana', 'DELETE', `/mensagens/${id}`)).statusCode).toBe(200);
    expect((await avisosDe(ids.caio)).filter((a) => (a.message ?? '').includes(MARCA))).toEqual([]);
  });

  it('a varredura das excluídas (as que o PHP excluiu, com o texto) apaga os avisos com o trecho', async () => {
    await definirSettings(db(), { 'cron.executor': 'node' });
    await db().execute(sql`UPDATE chat_channels SET retention_days = NULL WHERE name LIKE ${`${P}%`}`);
    const r = await pedir('ana', 'POST', '/diretas', { usuarioId: ids.mod });
    const direta = r.json<{ canalId: number }>().canalId;
    const canal = await criarCanal(db(), {
      nome: `${P}varredura`,
      membros: [
        [ids.ana, 'member'],
        [ids.mod, 'member'],
      ],
    });
    const raiz = await criarMensagem(db(), { canal, autor: ids.mod, conteudo: 'raiz do mod' });
    const m1 = await criarMensagem(db(), {
      canal: direta,
      autor: ids.ana,
      conteudo: `${MARCA} direta do php`,
    });
    const m2 = await criarMensagem(db(), {
      canal,
      autor: ids.ana,
      conteudo: `${MARCA} resposta do php`,
      pai: raiz,
    });
    await avisoDoPhp(ids.mod, 'dm', `${MARCA} direta do php`, base(direta));
    await avisoDoPhp(ids.mod, 'thread', `${MARCA} resposta do php`, `${base(canal)}#msg-${raiz}`);
    // Excluídas à moda do PHP: deleted_at, o texto fica.
    await db().execute(sql`UPDATE chat_messages SET deleted_at = NOW() WHERE id IN (${m1}, ${m2})`);
    const c = await tarefaRetencao.executar(contexto(amb.deps.banco));
    expect(c.contagens).toMatchObject({ excluidasLimpas: 2 });
    expect(Number((c.contagens as { notificacoes: number }).notificacoes)).toBeGreaterThanOrEqual(2);
    expect(
      await uma<{ content: string }>(sql`SELECT content FROM chat_messages WHERE id IN (${m1}, ${m2})`),
    ).toEqual([{ content: '' }, { content: '' }]);
    expect((await avisosDe(ids.mod)).filter((a) => (a.message ?? '').includes(MARCA))).toEqual([]);
  });
});

describe('vc-seg-01: a exclusão não leva o aviso de outra mensagem que continua no canal', () => {
  const VC = 'VCZ-ficticia';
  const horaDe = (id: number) => sql`(SELECT created_at FROM chat_messages WHERE id = ${id})`;
  const comMarca = async (usuario: number) =>
    (await avisosDe(usuario)).filter((a) => (a.message ?? '').includes(VC)).map((a) => a.id);
  const direta = async () =>
    (await pedir('ana', 'POST', '/diretas', { usuarioId: ids.criadora })).json<{ canalId: number }>().canalId;
  const excluir = async (id: number) => {
    const d = await pedir('ana', 'DELETE', `/mensagens/${id}`);
    expect(d.statusCode, d.body).toBe(200);
  };

  it('duas mensagens diretas iguais com 1 s de diferença: a primeira sai sem o aviso da segunda; depois, a segunda leva o dela', async () => {
    const canal = await direta();
    const m1 = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: `${VC} ok`, idadeSegundos: 31 });
    const m2 = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: `${VC} ok`, idadeSegundos: 30 });
    await avisoDoPhp(ids.criadora, 'dm', `${VC} ok`, base(canal), horaDe(m1));
    const a2 = await avisoDoPhp(ids.criadora, 'dm', `${VC} ok`, base(canal), horaDe(m2));
    await excluir(m1);
    expect(await comMarca(ids.criadora)).toEqual([a2]);
    await excluir(m2);
    expect(await comMarca(ids.criadora)).toEqual([]);
  });

  it('duas iguais no mesmo segundo: nada sai enquanto uma delas vive (o texto existe); excluída a outra, saem os dois', async () => {
    const canal = await direta();
    const m1 = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: `${VC} sim`, idadeSegundos: 25 });
    const m2 = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: `${VC} sim`, idadeSegundos: 25 });
    const a1 = await avisoDoPhp(ids.criadora, 'dm', `${VC} sim`, base(canal), horaDe(m1));
    const a2 = await avisoDoPhp(ids.criadora, 'dm', `${VC} sim`, base(canal), horaDe(m1));
    await excluir(m1);
    expect(await comMarca(ids.criadora)).toEqual([a1, a2]);
    await excluir(m2);
    expect(await comMarca(ids.criadora)).toEqual([]);
  });

  it('a editada seguida de outra mensagem: sai o aviso do texto antigo, fica o da outra', async () => {
    const canal = await direta();
    const editada = await criarMensagem(db(), {
      canal,
      autor: ids.ana,
      conteudo: `${VC} EDT texto novo`,
      idadeSegundos: 20,
    });
    await db().execute(sql`UPDATE chat_messages SET is_edited = 1, edited_at = NOW() WHERE id = ${editada}`);
    await avisoDoPhp(ids.criadora, 'dm', `${VC} EDT texto antigo`, base(canal), horaDe(editada));
    const outra = await criarMensagem(db(), {
      canal,
      autor: ids.ana,
      conteudo: `${VC} OUTRA mensagem viva`,
      idadeSegundos: 19,
    });
    const daOutra = await avisoDoPhp(
      ids.criadora,
      'dm',
      `${VC} OUTRA mensagem viva`,
      base(canal),
      horaDe(outra),
    );
    await excluir(editada);
    expect(await comMarca(ids.criadora)).toEqual([daOutra]);
    await excluir(outra);
    expect(await comMarca(ids.criadora)).toEqual([]);
  });

  it('thread: a resposta excluída não leva o aviso de outra thread do mesmo canal com o mesmo texto', async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}duasThreads`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    const raiz1 = await criarMensagem(db(), {
      canal,
      autor: ids.bia,
      conteudo: 'raiz um',
      idadeSegundos: 60,
    });
    const raiz2 = await criarMensagem(db(), {
      canal,
      autor: ids.bia,
      conteudo: 'raiz dois',
      idadeSegundos: 60,
    });
    const r1 = await criarMensagem(db(), {
      canal,
      autor: ids.ana,
      conteudo: `${VC} de acordo`,
      pai: raiz1,
      idadeSegundos: 15,
    });
    const r2 = await criarMensagem(db(), {
      canal,
      autor: ids.ana,
      conteudo: `${VC} de acordo`,
      pai: raiz2,
      idadeSegundos: 14,
    });
    await avisoDoPhp(ids.bia, 'thread', `${VC} de acordo`, `${base(canal)}#msg-${raiz1}`, horaDe(r1));
    const daOutra = await avisoDoPhp(
      ids.bia,
      'thread',
      `${VC} de acordo`,
      `${base(canal)}#msg-${raiz2}`,
      horaDe(r2),
    );
    await excluir(r1);
    expect(await comMarca(ids.bia)).toEqual([daOutra]);
    await excluir(r2);
    expect(await comMarca(ids.bia)).toEqual([]);
  });
});

describe('seg2-03: exclusão em corrida e reply_count desviado', () => {
  it('com o reply_count já em 0 (desvio do PHP), a última resposta ainda é excluída', async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}contador`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    const raiz = await enviar('bia', canal, 'raiz');
    const r1 = await enviar('ana', canal, 'resposta', { respostaA: raiz });
    await db().execute(sql`UPDATE chat_messages SET reply_count = 0 WHERE id = ${raiz}`);
    const d = await pedir('ana', 'DELETE', `/mensagens/${r1}`);
    expect(d.statusCode, d.body).toBe(200);
    expect(
      await uma<{ excluida: number; content: string }>(
        sql`SELECT deleted_at IS NOT NULL AS excluida, content FROM chat_messages WHERE id = ${r1}`,
      ),
    ).toEqual([{ excluida: 1, content: '' }]);
  });

  it('duas exclusões simultâneas da mesma resposta: uma vence (200), a outra 404, e o contador desconta uma vez', async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}corridaExclusao`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    for (let rodada = 0; rodada < 10; rodada++) {
      const raiz = await enviar('bia', canal, `raiz ${rodada}`);
      const r1 = await enviar('ana', canal, 'r1', { respostaA: raiz });
      const r2 = await enviar('bia', canal, 'r2', { respostaA: raiz });
      const [a, b] = await Promise.all([
        pedir('ana', 'DELETE', `/mensagens/${r1}`),
        pedir('ana', 'DELETE', `/mensagens/${r1}`),
      ]);
      expect([a.statusCode, b.statusCode].sort()).toEqual([200, 404]);
      expect(
        await uma<{ reply_count: number }>(sql`SELECT reply_count FROM chat_messages WHERE id = ${raiz}`),
      ).toEqual([{ reply_count: 1 }]);
      // E a resposta que sobrou continua podendo sair.
      expect((await pedir('bia', 'DELETE', `/mensagens/${r2}`)).statusCode).toBe(200);
    }
  });
});

/**
 * Espera a edição chegar ao UPDATE e parar na trava da linha (a exclusão,
 * noutra conexão, ainda sem COMMIT): a leitura da edição já viu a mensagem viva, e a
 * exclusão vai ser confirmada entre a leitura e o UPDATE — sempre, não por
 * sorte do agendador. Enquanto a trava é nossa, o UPDATE que aparece na
 * lista de processos só pode estar esperando por ela.
 */
async function esperarEdicaoNaTrava(id: number): Promise<void> {
  const limite = Date.now() + 10_000;
  while (Date.now() < limite) {
    const [l] = await uma<{ n: number }>(
      sql`SELECT COUNT(*) AS n FROM information_schema.PROCESSLIST
           WHERE DB = DATABASE() AND COMMAND = 'Query'
             AND INFO LIKE 'UPDATE chat_messages SET content%' AND INFO REGEXP ${`WHERE id = ${id}([^0-9]|$)`}`,
    );
    if (Number(l!.n) > 0) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('a edição não chegou à trava da linha em 10 s');
}

describe('seg2-04: edição em corrida com a exclusão', () => {
  it('a exclusão confirmada entre a leitura da edição e o UPDATE: 404 e nenhum texto gravado', async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}corridaEdicaoTrava`,
      membros: [[ids.ana, 'member']],
    });
    const banco = umaConexao();
    try {
      for (let rodada = 0; rodada < 3; rodada++) {
        const id = await enviar('ana', canal, `para editar na trava ${rodada}`);
        let travou!: () => void;
        const travada = new Promise<void>((r) => (travou = r));
        let soltar!: () => void;
        const pode = new Promise<void>((r) => (soltar = r));
        // A exclusão, como excluirMensagem a grava, numa transação ainda não
        // confirmada: a leitura da edição vê a mensagem viva, e o UPDATE dela
        // espera a trava da linha até o COMMIT.
        const exclusao = banco.db.transaction(async (tx) => {
          await tx.execute(
            sql`UPDATE chat_messages SET deleted_at = NOW(), is_pinned = 0, content = '' WHERE id = ${id} AND deleted_at IS NULL`,
          );
          travou();
          await pode;
        });
        await travada;
        const edicao = pedir('ana', 'PUT', `/mensagens/${id}`, { conteudo: `editada na trava ${rodada}` });
        await esperarEdicaoNaTrava(id);
        soltar();
        await exclusao;
        const r = await edicao;
        expect(r.statusCode, r.body).toBe(404);
        expect(r.json<{ mensagem: string }>().mensagem).toBe(Chat.MENSAGENS_CHAT.mensagemNaoEncontrada);
        expect(
          await uma<{ content: string; is_edited: number }>(
            sql`SELECT content, is_edited FROM chat_messages WHERE id = ${id}`,
          ),
        ).toEqual([{ content: '', is_edited: 0 }]);
      }
    } finally {
      await banco.encerrar();
    }
  });

  it('trinta pares de exclusão e edição com a edição de 0 a 3 ms depois: nenhuma excluída fica com texto', async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}corridaEdicao`,
      membros: [[ids.ana, 'member']],
    });
    const resultados: number[] = [];
    for (let i = 0; i < 30; i++) {
      const id = await enviar('ana', canal, `para editar ${i}`);
      const [, e] = await Promise.all([
        pedir('ana', 'DELETE', `/mensagens/${id}`),
        new Promise((r) => setTimeout(r, i % 4)).then(() =>
          pedir('ana', 'PUT', `/mensagens/${id}`, { conteudo: `editada ${i}` }),
        ),
      ]);
      resultados.push(e.statusCode);
    }
    const sujas = await uma<{ n: number }>(
      sql`SELECT COUNT(*) AS n FROM chat_messages WHERE channel_id = ${canal} AND deleted_at IS NOT NULL AND content <> ''`,
    );
    expect(Number(sujas[0]!.n)).toBe(0);
    expect(resultados.every((st) => [200, 403, 404].includes(st))).toBe(true);
  });

  it('editar a mensagem já excluída: 403 pela leitura, como o PHP, sem gravar', async () => {
    const canal = await criarCanal(db(), { nome: `${P}editarExcluida`, membros: [[ids.ana, 'member']] });
    const id = await enviar('ana', canal, 'vai sair');
    expect((await pedir('ana', 'DELETE', `/mensagens/${id}`)).statusCode).toBe(200);
    const r = await pedir('ana', 'PUT', `/mensagens/${id}`, { conteudo: 'tarde' });
    expect(r.statusCode).toBe(403);
    expect(r.json<{ mensagem: string }>().mensagem).toBe(Chat.MENSAGENS_CHAT.semPermissaoEditar);
    expect(await uma<{ content: string }>(sql`SELECT content FROM chat_messages WHERE id = ${id}`)).toEqual([
      { content: '' },
    ]);
  });
});

describe('seg2-02: membros iniciais e frequência da criação de canais', () => {
  it('acima do teto de membros iniciais: 422 com o texto, sem canal', async () => {
    const membros = Array.from({ length: Chat.MEMBROS_INICIAIS_MAX + 1 }, (_, i) => 4_000_000 + i);
    const r = await pedir('criadora', 'POST', '/canais', { nome: `${P}grandeDemais`, membros });
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json<{ mensagem: string }>().mensagem).toContain(String(Chat.MEMBROS_INICIAIS_MAX));
    expect(await uma(sql`SELECT id FROM chat_channels WHERE name = ${`${P}grandeDemais`}`)).toEqual([]);
  });

  it('no teto, os membros entram numa instrução só (sem uma consulta por id na transação)', async () => {
    const inativa = await pessoaDoChat(db(), P, 'inativa', CHAVES_MEMBRO, { ativo: false });
    const membros = [
      ids.bia,
      ids.caio,
      ids.bia,
      inativa,
      ids.criadora,
      ...Array.from({ length: Chat.MEMBROS_INICIAIS_MAX - 5 }, (_, i) => 4_100_000 + i),
    ];
    // As consultas das conexões tiradas do pool (as transações).
    const pool = amb.deps.banco.pool;
    const original = pool.getConnection.bind(pool);
    let consultas = 0;
    pool.getConnection = async () => {
      const c = await original();
      for (const metodo of ['query', 'execute'] as const) {
        const f = (c[metodo] as (...a: unknown[]) => unknown).bind(c);
        (c as unknown as Record<string, unknown>)[metodo] = (...a: unknown[]) => {
          consultas++;
          return f(...a);
        };
      }
      return c;
    };
    let r;
    try {
      r = await pedir('criadora', 'POST', '/canais', { nome: `${P}noTeto`, tipo: 'private', membros });
    } finally {
      pool.getConnection = original;
    }
    expect(r.statusCode, r.body).toBe(200);
    const canal = r.json<{ id: number }>().id;
    const ms = await uma<{ user_id: number; role: string }>(
      sql`SELECT user_id, role FROM chat_channel_members WHERE channel_id = ${canal} ORDER BY user_id`,
    );
    expect(ms).toEqual(
      [
        { user_id: ids.bia, role: 'member' },
        { user_id: ids.caio, role: 'member' },
        { user_id: ids.criadora, role: 'owner' },
      ].sort((a, b) => a.user_id - b.user_id),
    );
    // Antes: duas consultas por id (mais de mil).
    expect(consultas).toBeLessThan(30);
  });

  it(`a ${Chat.CANAIS_POR_MINUTO + 1}ª criação no mesmo minuto recebe 429`, async () => {
    const quem = await pessoaDoChat(db(), P, 'rajada', CHAVES_MEMBRO, { senha: SENHA });
    const sessao = { rajada: (await entrar(amb.app, `${P}rajada`, SENHA)).sessao! } as unknown as Record<
      Nome,
      Sessao
    >;
    const status: number[] = [];
    for (let i = 0; i <= Chat.CANAIS_POR_MINUTO; i++) {
      const r = await pedir('rajada' as Nome, 'POST', '/canais', { nome: `${P}rajada${i}` }, amb, sessao);
      status.push(r.statusCode);
    }
    expect(status.slice(0, Chat.CANAIS_POR_MINUTO).every((x) => x === 200)).toBe(true);
    expect(status[Chat.CANAIS_POR_MINUTO]).toBe(429);
    expect(quem).toBeGreaterThan(0);
  });
});

describe('fid2-01: o id escolhido no autocompletar vence o login de outro membro', () => {
  it('o nome de B igual ao login de A, e homônimos (x e x2): o aviso vai a quem foi escolhido', async () => {
    // A tem o login que é o token do nome de B ("<P>Login Duplo" → "@<P>Login.Duplo").
    const a = await pessoaDoChat(db(), P, 'login.duplo', CHAVES_MEMBRO, { nomeCompleto: 'Alguem Outro' });
    const b = await pessoaDoChat(db(), P, 'bnome', CHAVES_MEMBRO, { nomeCompleto: `${P}Login Duplo` });
    // Homônimos: o primeiro criado tem o login igual ao token do nome; escolhe-se o segundo.
    const h1 = await pessoaDoChat(db(), P, 'hom.lima', CHAVES_MEMBRO, { nomeCompleto: `${P}Hom Lima` });
    const h2 = await pessoaDoChat(db(), P, 'hom.lima2', CHAVES_MEMBRO, { nomeCompleto: `${P}Hom Lima` });
    const canal = await criarCanal(db(), {
      nome: `${P}mencoes`,
      membros: [
        [ids.ana, 'member'],
        [a, 'member'],
        [b, 'member'],
        [h1, 'member'],
        [h2, 'member'],
      ],
    });
    const m1 = await enviar('ana', canal, `aviso @${P}Login.Duplo`, { mencoes: [b] });
    const m2 = await enviar('ana', canal, `aviso @${P}Hom.Lima`, { mencoes: [h2] });
    const mencionados = async (m: number) =>
      (await uma<{ user_id: number }>(sql`SELECT user_id FROM chat_mentions WHERE message_id = ${m}`)).map(
        (l) => Number(l.user_id),
      );
    expect(await mencionados(m1)).toEqual([b]);
    expect(await mencionados(m2)).toEqual([h2]);
    const avisados = await uma<{ user_id: number }>(
      sql`SELECT user_id FROM notifications WHERE module = 'chat' AND type = 'mention'
           AND link IN (${`${base(canal)}#msg-${m1}`}, ${`${base(canal)}#msg-${m2}`}) ORDER BY user_id`,
    );
    expect(avisados.map((l) => Number(l.user_id)).sort()).toEqual([b, h2].sort());
    // Sem id escolhido, o login exato continua vencendo (XC1).
    const m3 = await enviar('ana', canal, `aviso @${P}login.duplo`);
    expect(await mencionados(m3)).toEqual([a]);
  });
});

describe('fid2-02: conversa direta arquivada antes da virada não prende o par', () => {
  it('abrir a direta cria uma nova; as duas pessoas conversam nela', async () => {
    const arquivada = await criarCanal(db(), {
      nome: `dm-${Math.min(ids.bia, ids.caio)}-${Math.max(ids.bia, ids.caio)}`,
      tipo: 'direct',
      arquivado: true,
      membros: [
        [ids.bia, 'member'],
        [ids.caio, 'member'],
      ],
    });
    const r1 = await pedir('bia', 'POST', '/diretas', { usuarioId: ids.caio });
    const r2 = await pedir('caio', 'POST', '/diretas', { usuarioId: ids.bia });
    const nova = r1.json<{ canalId: number }>().canalId;
    expect(nova).not.toBe(arquivada);
    expect(r2.json<{ canalId: number }>().canalId).toBe(nova);
    expect((await pedir('bia', 'GET', `/canais/${nova}`)).statusCode).toBe(200);
    await enviar('bia', nova, 'oi');
    await enviar('caio', nova, 'oi de volta');
    expect(
      await uma<{ is_archived: number }>(sql`SELECT is_archived FROM chat_channels WHERE id = ${arquivada}`),
    ).toEqual([{ is_archived: 1 }]);
  });
});

describe('carga2-01: o polling de uma conversa parada não lê o tráfego dos outros canais', () => {
  it('1 000 mensagens antigas e 50 000 raízes mais novas noutro canal: poucas linhas lidas', async () => {
    const parada = await criarCanal(db(), { nome: `${P}parada` });
    const movimentado = await criarCanal(db(), { nome: `${P}movimentado` });
    await db().execute(sql`INSERT INTO chat_messages (channel_id, user_id, content, type)
      SELECT ${parada}, ${ids.ana}, 'antiga', 'text' FROM seq_1_to_1000`);
    const [ultima] = await uma<{ id: number }>(
      sql`SELECT MAX(id) AS id FROM chat_messages WHERE channel_id = ${parada}`,
    );
    await db().execute(sql`INSERT INTO chat_messages (channel_id, user_id, content, type)
      SELECT ${movimentado}, ${ids.ana}, 'nova', 'text' FROM seq_1_to_50000`);
    await db().execute(sql`ANALYZE TABLE chat_messages`);
    const banco = umaConexao();
    try {
      const presenca = new PresencaChat(amb.deps.redis, banco.db);
      let novas: unknown[] = [];
      const n = await lidas(banco, async () => {
        novas = await mensagensNovas(banco.db, presenca, parada, Number(ultima!.id));
      });
      expect(novas).toEqual([]);
      // Sem a dica do índice: ~50 000 (todas as raízes mais novas do sistema).
      expect(n).toBeLessThan(100);
      // E com novas, devolve as do canal, em ordem.
      const m = await criarMensagem(db(), { canal: parada, autor: ids.bia, conteudo: 'nova da parada' });
      const ids2 = (await mensagensNovas(banco.db, presenca, parada, Number(ultima!.id))).map((x) => x.id);
      expect(ids2).toEqual([m]);
    } finally {
      await banco.encerrar();
      await db().execute(sql`DELETE FROM chat_messages WHERE channel_id IN (${parada}, ${movimentado})`);
    }
  });

  it('vc-carga-01: fila atrasada num canal movimentado (50 000 depois do cursor) — poucas linhas, as 200 primeiras em ordem', async () => {
    const canal = await criarCanal(db(), { nome: `${P}filaAtrasada` });
    const cursor = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: 'onde a aba parou' });
    await db().execute(sql`INSERT INTO chat_messages (channel_id, user_id, content, type)
      SELECT ${canal}, ${ids.ana}, 'fila', 'text' FROM seq_1_to_50000`);
    // Algumas fixadas no começo da fila: o braço de is_pinned = 1 entra na ordem.
    const primeiras = (
      await uma<{ id: number }>(
        sql`SELECT id FROM chat_messages WHERE channel_id = ${canal} AND id > ${cursor} ORDER BY id LIMIT 200`,
      )
    ).map((l) => Number(l.id));
    await db().execute(sql`UPDATE chat_messages SET is_pinned = 1
      WHERE id IN (${primeiras[5]!}, ${primeiras[50]!}, ${primeiras[150]!})`);
    await db().execute(sql`ANALYZE TABLE chat_messages`);
    const banco = umaConexao();
    try {
      const presenca = new PresencaChat(amb.deps.redis, banco.db);
      let novas: { id: number; fixada: boolean }[] = [];
      const n = await lidas(banco, async () => {
        novas = await mensagensNovas(banco.db, presenca, canal, cursor);
      });
      const esperadas = (
        await uma<{ id: number }>(sql`SELECT id FROM chat_messages
          WHERE channel_id = ${canal} AND id > ${cursor} AND deleted_at IS NULL AND parent_id IS NULL
          ORDER BY id LIMIT 200`)
      ).map((l) => Number(l.id));
      expect(novas.map((x) => x.id)).toEqual(esperadas);
      expect(novas.filter((x) => x.fixada)).toHaveLength(3);
      // Dois braços de até 200 (medido: ~400). Com `is_pinned IN (0, 1)` numa
      // consulta só: ~50 000 linhas e filesort a cada polling.
      expect(n).toBeLessThan(1000);
    } finally {
      await banco.encerrar();
      await db().execute(sql`DELETE FROM chat_messages WHERE channel_id = ${canal}`);
    }
  });
});

/**
 * carga2-02 sem corrida: segura chat_messages numa conexão à parte (LOCK
 * TABLES ... WRITE), e cada busca que passou pelos tetos fica parada no
 * SELECT, ocupando a vaga, até soltarmos. Antes, os app.inject do Promise.all
 * só se sobrepunham por sorte do agendador; com a máquina carregada, a
 * primeira busca terminava antes de a segunda chegar ([200, 200]). Os termos
 * são únicos para contar só as buscas deste teste na lista de processos.
 */
async function segurarBuscas() {
  const banco = umaConexao();
  await banco.db.execute(sql`LOCK TABLES chat_messages WRITE`);
  let solta = false;
  return {
    async esperar(termos: readonly string[]): Promise<void> {
      const limite = Date.now() + 10_000;
      while (Date.now() < limite) {
        const ls = await uma<{ info: string }>(
          sql`SELECT INFO AS info FROM information_schema.PROCESSLIST
               WHERE DB = DATABASE() AND COMMAND = 'Query' AND ID <> CONNECTION_ID()
                 AND INFO LIKE '%FROM chat_messages m%'`,
        );
        if (termos.every((t) => ls.some((l) => String(l.info).includes(t)))) return;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error('as buscas não chegaram à tabela segurada em 10 s');
    },
    async soltar(): Promise<void> {
      if (solta) return;
      solta = true;
      try {
        await banco.db.execute(sql`UNLOCK TABLES`);
      } finally {
        await banco.encerrar();
      }
    },
  };
}

describe('carga2-02: tetos da busca', () => {
  it('a segunda busca da mesma pessoa, com a primeira em andamento, recebe 429 com Retry-After', async () => {
    const trava = await segurarBuscas();
    try {
      const primeira = pedir('ana', 'GET', '/busca?q=carga2segura1');
      await trava.esperar(['carga2segura1']);
      const recusada = await pedir('ana', 'GET', '/busca?q=carga2segura2');
      expect(recusada.statusCode).toBe(429);
      expect(recusada.headers['retry-after']).toBe('2');
      expect(recusada.json<{ mensagem: string }>().mensagem).toBe(Chat.MENSAGENS_CHAT.buscaEmAndamento);
      await trava.soltar();
      expect((await primeira).statusCode).toBe(200);
    } finally {
      await trava.soltar();
    }
    // Depois que a primeira termina, a pessoa busca de novo.
    expect((await pedir('ana', 'GET', '/busca?q=qualquer')).statusCode).toBe(200);
  });

  it('acima do teto do processo (2 por padrão): 429 para quem chega', async () => {
    const trava = await segurarBuscas();
    try {
      const andamento = [
        pedir('ana', 'GET', '/busca?q=carga2tetoum'),
        pedir('bia', 'GET', '/busca?q=carga2tetodois'),
      ];
      await trava.esperar(['carga2tetoum', 'carga2tetodois']);
      const recusada = await pedir('caio', 'GET', '/busca?q=carga2tetotres');
      expect(recusada.statusCode).toBe(429);
      expect(recusada.json<{ mensagem: string }>().mensagem).toBe(Chat.MENSAGENS_CHAT.buscasDemais);
      await trava.soltar();
      expect((await Promise.all(andamento)).map((x) => x.statusCode)).toEqual([200, 200]);
    } finally {
      await trava.soltar();
    }
  });

  it('a consulta que passa do tempo máximo é interrompida pelo MariaDB: 422 "refine o termo"', async () => {
    const curto = await montarAmbiente({
      extra: { REDIS_PREFIX: prefixoRedisDoChat(), UPLOADS_DIR: uploads, CHAT_BUSCA_TEMPO_MAX_MS: '1' },
    });
    const canal = await criarCanal(db(), { nome: `${P}buscaLenta`, membros: [[ids.caio, 'member']] });
    try {
      await db().execute(sql`INSERT INTO chat_messages (channel_id, user_id, content, type)
        SELECT ${canal}, ${ids.caio}, REPEAT('texto fictício para varrer ', 20), 'text' FROM seq_1_to_60000`);
      const sessao = { caio: (await entrar(curto.app, `${P}caio`, SENHA)).sessao! } as Record<Nome, Sessao>;
      const r = await pedir(
        'caio',
        'GET',
        `/busca?q=${encodeURIComponent('não existe em lugar nenhum')}`,
        undefined,
        curto,
        sessao,
      );
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json<{ mensagem: string }>().mensagem).toBe(Chat.MENSAGENS_CHAT.buscaDemorada);
      // A vaga foi devolvida: a busca seguinte não recebe 429.
      const r2 = await pedir('caio', 'GET', '/busca?q=outra', undefined, curto, sessao);
      expect(r2.statusCode).not.toBe(429);
    } finally {
      await curto.encerrar();
      await db().execute(sql`DELETE FROM chat_messages WHERE channel_id = ${canal}`);
    }
  });
});

describe('carga2-03: os avisos da exclusão e da retenção sem varrer notifications a cada vez', () => {
  beforeAll(async () => {
    // 20 000 notificações de outro módulo (a tabela de produção só cresce com as não lidas).
    await db().execute(sql`INSERT INTO notifications (user_id, module, type, title, message, link)
      SELECT ${ids.mod}, ${`${P}outro`}, 'x', 'fictícia', NULL, CONCAT('index.php?m=outro&id=', seq)
        FROM seq_1_to_20000`);
  });
  afterAll(async () => {
    await db().execute(sql`DELETE FROM notifications WHERE module = ${`${P}outro`}`);
  });

  it('excluir uma mensagem lê os avisos pelo destinatário, não a tabela inteira', async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}avisosBaratos`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    const raiz = await enviar('bia', canal, 'raiz');
    const id = await enviar('ana', canal, `resposta com @${P}bia`, { respostaA: raiz });
    const banco = umaConexao();
    try {
      const msgs = await mensagensDosAvisos(banco.db, [id]);
      const n = await lidas(banco, () => apagarAvisosDasMensagens(banco.db, msgs));
      // A tabela inteira seria mais de 20 000.
      expect(n).toBeLessThan(2000);
    } finally {
      await banco.encerrar();
    }
  });

  it('a retenção lê notifications uma vez por rodada, não uma vez por canal com prazo', async () => {
    await definirSettings(db(), { 'cron.executor': 'node' });
    await db().execute(sql`UPDATE chat_channels SET retention_days = NULL WHERE name LIKE ${`${P}%`}`);
    const banco = umaConexao();
    try {
      // A base: a rodada sem canal com prazo (a varredura das excluídas e o resto).
      const semPrazo = await lidas(banco, () => tarefaRetencao.executar(contexto(banco)));
      const canais: number[] = [];
      for (let i = 0; i < 6; i++)
        canais.push(await criarCanal(db(), { nome: `${P}prazo${i}`, retencao: 30 }));
      const velho = await avisoDoPhp(
        ids.mod,
        'mention',
        'trecho velho',
        `${base(canais[0]!)}#msg-1`,
        sql`NOW() - INTERVAL 40 DAY`,
      );
      const comPrazo = await lidas(banco, () => tarefaRetencao.executar(contexto(banco)));
      // Uma passada (~20 000 linhas) a mais, não seis.
      expect(comPrazo - semPrazo).toBeLessThan(2 * 20_000);
      expect(await uma(sql`SELECT id FROM notifications WHERE id = ${velho}`)).toEqual([]);
    } finally {
      await banco.encerrar();
      await db().execute(sql`UPDATE chat_channels SET retention_days = NULL WHERE name LIKE ${`${P}%`}`);
    }
  });
});

describe('carga2-04: abrir o canal traz a contagem dos membros, não a lista', () => {
  it('quantosMembros conta só os ativos; a lista fica com /membros', async () => {
    const inativo = await pessoaDoChat(db(), P, 'inativo2', CHAVES_MEMBRO, { ativo: false });
    const canal = await criarCanal(db(), {
      nome: `${P}contagem`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
        [inativo, 'member'],
      ],
    });
    const r = await pedir('ana', 'GET', `/canais/${canal}`);
    expect(r.statusCode, r.body).toBe(200);
    const corpo = r.json<Record<string, unknown>>();
    expect(corpo.quantosMembros).toBe(2);
    expect(corpo).not.toHaveProperty('membros');
    const lista = await pedir('ana', 'GET', `/canais/${canal}/membros`);
    expect(lista.json<{ quantos: number }>().quantos).toBe(2);
  });
});
