/**
 * Revisão, rodada 1 do chat (docs/porte-chat.md §16): um teste por achado
 * do servidor — o aviso de thread a quem saiu do canal (seg1-02), o trecho
 * da mensagem nas notificações (seg1-01), o teto das menções (seg1-03,
 * carga1-04), o nome do canal privado no "sair" (seg1-04), a retenção que
 * apaga os arquivos lote a lote e para no sinal (carga1-01), anda por cursor
 * (carga1-02) e não perde resposta em corrida (carga1-05), as não lidas pela
 * faixa de id com teto (carga1-03) e a thread em páginas (carga1-06).
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mysql from 'mysql2';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { criarBanco, type Banco, type Db } from '@unificar/db';
import { Chat, Nucleo } from '@unificar/shared';
import { naoLidasPorCanal } from '../../src/modulos/chat/consultas';
import { MENCOES_MAX_POR_MENSAGEM } from '../../src/modulos/chat/mensagens';
import { FalhaDaRetencao, LOTE, tarefaRetencao } from '../../src/modulos/chat/retencao';
import { MODULOS } from '../../src/modulos';
import { executarTarefa } from '../../src/nucleo/tarefas/executor';
import type { ContextoTarefa } from '../../src/nucleo/tarefas/tipos';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { configDeTeste, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  CHAVES_MEMBRO,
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

const P = 'chat10v_';
const SENHA = 'Senha@Ficticia1';
const MARCA = 'MARCA-REVISAO1-ficticia';
const C = `${API}/chat`;

let amb: AmbienteTeste;
let uploads: string;
let soltarTravaDoTeste: (() => Promise<void>) | null = null;
type Nome = 'ana' | 'bia' | 'caio' | 'gestor';
const ids = {} as Record<Nome, number>;
const s = {} as Record<Nome, Sessao>;

const db = () => amb.deps.banco.db;
async function uma<T>(consulta: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db().execute(consulta)) as unknown as [T[]])[0];
}
function pedir(quem: Nome, metodo: string, url: string, corpo?: unknown) {
  return amb.app.inject({
    method: metodo as 'GET',
    url: `${C}${url}`,
    ...comSessao(s[quem]),
    ...(corpo === undefined ? {} : { payload: corpo as Record<string, unknown> }),
  });
}
async function enviar(quem: Nome, canal: number, conteudo: string, respostaA?: number): Promise<number> {
  const r = await pedir(quem, 'POST', `/canais/${canal}/mensagens`, {
    conteudo,
    ...(respostaA ? { respostaA } : {}),
  });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<{ mensagem: { id: number } }>().mensagem.id;
}
const avisosDe = (usuario: number, tipo: string) =>
  uma<{ id: number; message: string | null; link: string }>(
    sql`SELECT id, message, link FROM notifications WHERE user_id = ${usuario} AND module = 'chat' AND type = ${tipo} ORDER BY id`,
  );

/** Os canais de prazo dos testes anteriores saem da rodada (cada teste conta só o seu). */
async function soEsteCanalComPrazo(): Promise<void> {
  await db().execute(sql`UPDATE chat_channels SET retention_days = NULL WHERE name LIKE ${`${P}%`}`);
}

/** O contexto da tarefa chamada direto (sem o executor), com o banco e o sinal que o teste quiser. */
function contexto(banco: Banco, extra: Partial<ContextoTarefa> = {}): ContextoTarefa {
  return {
    banco,
    config: configDeTeste({ UPLOADS_DIR: uploads }),
    simular: false,
    linha: () => {},
    parar: new AbortController().signal,
    ...extra,
  };
}

/** Um anexo de verdade (linha e arquivo) na mensagem; devolve o caminho do arquivo. */
async function anexo(mensagem: number, nome: string): Promise<string> {
  const token = `uploads/chat/attachments/${nome}`;
  mkdirSync(join(uploads, 'chat', 'attachments'), { recursive: true });
  writeFileSync(join(uploads, token.slice('uploads/'.length)), 'x');
  await db()
    .execute(sql`INSERT INTO chat_message_attachments (message_id, user_id, original_name, file_path, file_type, file_size)
    VALUES (${mensagem}, ${ids.ana}, 'a.txt', ${token}, 'text/plain', 1)`);
  return join(uploads, token.slice('uploads/'.length));
}

/** `n` raízes antigas (dias atrás) no canal, numa consulta; devolve os ids em ordem. */
async function raizesAntigas(canal: number, n: number, dias: number, outro?: number): Promise<number[]> {
  // Com `outro`, cada raiz do canal vem entremeada com 5 de outro canal (os ids crescem juntos).
  await db().execute(sql`INSERT INTO chat_messages (channel_id, user_id, content, created_at, updated_at)
    SELECT IF(${outro ?? 0} > 0 AND seq % 6 <> 0, ${outro ?? 0}, ${canal}), ${ids.ana}, 'antiga',
           NOW() - INTERVAL ${dias} DAY + INTERVAL seq SECOND, NOW()
      FROM seq_1_to_${sql.raw(String(outro ? n * 6 : n))}`);
  return (
    await uma<{ id: number }>(
      sql`SELECT id FROM chat_messages WHERE channel_id = ${canal} AND content = 'antiga' ORDER BY id`,
    )
  ).map((l) => Number(l.id));
}

beforeAll(async () => {
  uploads = mkdtempSync(join(tmpdir(), 'chat10-revisao1-'));
  amb = await montarAmbiente({ extra: { REDIS_PREFIX: prefixoRedisDoChat(), UPLOADS_DIR: uploads } });
  soltarTravaDoTeste = await segurarRetencaoDoTeste(amb.deps.banco);
  await limparChat(db(), P);
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  for (const [nome, chaves, completo] of [
    ['ana', CHAVES_MEMBRO, 'Ana Revisao Ficticia'],
    ['bia', CHAVES_MEMBRO, 'Bia Revisao Ficticia'],
    ['caio', CHAVES_MEMBRO, 'Caio Revisao Ficticio'],
    ['gestor', [...CHAVES_MEMBRO, 'channels.edit'], 'Gestor Revisao Ficticio'],
  ] as const) {
    ids[nome] = await pessoaDoChat(db(), P, nome, chaves, { hash, nomeCompleto: completo });
  }
  for (const nome of Object.keys(ids) as Nome[])
    s[nome] = (await entrar(amb.app, `${P}${nome}`, SENHA)).sessao!;
}, 120_000);

afterAll(async () => {
  await limparChat(db(), P);
  await db().execute(sql`DELETE FROM chat_channels WHERE name LIKE ${`${P}%`}`);
  await db().execute(
    sql`DELETE FROM settings WHERE setting_key IN ('cron.executor', ${Nucleo.chaveExecucao('chat-retencao')})`,
  );
  await limparFixtures(db(), P);
  await soltarTravaDoTeste?.();
  await amb.encerrar();
  rmSync(uploads, { recursive: true, force: true });
});

describe('seg1-02: o aviso de resposta na thread só vai a quem ainda é membro', () => {
  it('removido do canal privado e quem saiu do público não recebem; o membro ativo recebe', async () => {
    const privado = await criarCanal(db(), {
      nome: `${P}privado`,
      tipo: 'private',
      criador: ids.gestor,
      membros: [
        [ids.gestor, 'owner'],
        [ids.ana, 'member'],
        [ids.caio, 'member'],
      ],
    });
    const raizAna = await enviar('ana', privado, 'raiz da ana');
    const raizCaio = await enviar('caio', privado, 'raiz do caio');
    const r = await pedir('gestor', 'DELETE', `/canais/${privado}/membros/${ids.ana}`);
    expect(r.statusCode, r.body).toBe(200);
    expect((await pedir('ana', 'GET', `/mensagens/${raizAna}/thread`)).statusCode).toBe(403);
    await enviar('gestor', privado, `${MARCA} resposta depois da remoção`, raizAna);
    await enviar('gestor', privado, 'resposta ao caio', raizCaio);
    expect(await avisosDe(ids.ana, 'thread')).toEqual([]);
    expect(await avisosDe(ids.caio, 'thread')).toHaveLength(1);

    const publico = await criarCanal(db(), {
      nome: `${P}publico`,
      membros: [
        [ids.bia, 'member'],
        [ids.gestor, 'member'],
      ],
    });
    const raizBia = await enviar('bia', publico, 'raiz da bia');
    expect((await pedir('bia', 'POST', `/canais/${publico}/sair`)).statusCode).toBe(200);
    await enviar('gestor', publico, `${MARCA} resposta a quem saiu`, raizBia);
    expect(await avisosDe(ids.bia, 'thread')).toEqual([]);
  });
});

describe('seg1-01: o trecho da mensagem não fica nas notificações', () => {
  it('conversa direta, menção e thread gravam o aviso sem o texto', async () => {
    const r = await pedir('ana', 'POST', '/diretas', { usuarioId: ids.bia });
    const direta = r.json<{ canalId: number }>().canalId;
    await enviar('ana', direta, `${MARCA} na conversa direta`);
    const canal = await criarCanal(db(), {
      nome: `${P}trecho`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
        [ids.caio, 'member'],
      ],
    });
    const raiz = await enviar('caio', canal, 'raiz');
    await enviar('ana', canal, `${MARCA} @${P}bia na menção`);
    await enviar('ana', canal, `${MARCA} na thread`, raiz);
    const todos = await uma<{ message: string | null }>(
      sql`SELECT message FROM notifications WHERE module = 'chat' AND user_id IN (${ids.bia}, ${ids.caio})`,
    );
    expect(todos.length).toBeGreaterThanOrEqual(3);
    expect(todos.every((n) => n.message === null)).toBe(true);
  });

  it('a exclusão apaga os avisos de menção daquela mensagem (os gravados pelo PHP, com o trecho)', async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}exclusao`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    // A menção do PHP vem com a linha em chat_mentions (processMentions grava as duas).
    const id = await enviar('ana', canal, `vai ser excluída @${P}bia`);
    const link = `index.php?m=chat&page=chat&channel_id=${canal}#msg-${id}`;
    await db().execute(sql`INSERT INTO notifications (user_id, module, type, title, message, link)
      VALUES (${ids.bia}, 'chat', 'mention', 'Alguém mencionou você', ${`${MARCA} trecho do PHP`}, ${link}),
             (${ids.bia}, 'chat', 'mention', 'Outra', 'outra mensagem', ${`${link}0`})`);
    expect((await pedir('ana', 'DELETE', `/mensagens/${id}`)).statusCode).toBe(200);
    const sobra = await uma<{ link: string }>(
      sql`SELECT link FROM notifications WHERE user_id = ${ids.bia} AND link LIKE ${`%channel_id=${canal}#%`}`,
    );
    expect(sobra).toEqual([{ link: `${link}0` }]);
  });

  it('a retenção apaga as notificações do chat do canal anteriores ao prazo (e só elas)', async () => {
    await definirSettings(db(), { 'cron.executor': 'node' });
    await soEsteCanalComPrazo();
    const canal = await criarCanal(db(), { nome: `${P}retencaoAvisos`, retencao: 7 });
    const vizinho = await criarCanal(db(), { nome: `${P}retencaoVizinho` });
    // Um canal cujo id começa pelo do canal com prazo (channel_id=12 x channel_id=1): o link não casa.
    const base = `index.php?m=chat&page=chat&channel_id=${canal}`;
    await db()
      .execute(sql`INSERT INTO notifications (user_id, module, type, title, message, link, created_at) VALUES
      (${ids.bia}, 'chat', 'dm', 'velha dm', ${MARCA}, ${base}, NOW() - INTERVAL 10 DAY),
      (${ids.bia}, 'chat', 'mention', 'velha menção', ${MARCA}, ${`${base}#msg-1`}, NOW() - INTERVAL 10 DAY),
      (${ids.bia}, 'chat', 'mention', 'nova', 'fica', ${`${base}#msg-2`}, NOW() - INTERVAL 1 DAY),
      (${ids.bia}, 'chat', 'mention', 'outro canal', 'fica', ${`${base}0#msg-3`}, NOW() - INTERVAL 10 DAY),
      (${ids.bia}, 'chat', 'mention', 'vizinho', 'fica', ${`index.php?m=chat&page=chat&channel_id=${vizinho}`}, NOW() - INTERVAL 10 DAY),
      (${ids.bia}, 'documentos', NULL, 'outro módulo', 'fica', ${base}, NOW() - INTERVAL 10 DAY)`);
    const r = await tarefaRetencao.executar(contexto(amb.deps.banco));
    expect(r.contagens).toMatchObject({ notificacoes: 2 });
    const ficaram = await uma<{ title: string }>(
      sql`SELECT title FROM notifications WHERE user_id = ${ids.bia} AND title IN ('velha dm','velha menção','nova','outro canal','vizinho','outro módulo') ORDER BY id`,
    );
    expect(ficaram.map((l) => l.title)).toEqual(['nova', 'outro canal', 'vizinho', 'outro módulo']);
  });
});

describe('seg1-03/carga1-04: menções com teto e resolvidas numa consulta', () => {
  it(`só os ${MENCOES_MAX_POR_MENSAGEM} primeiros tokens distintos contam`, async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}teto`,
      membros: [
        [ids.ana, 'member'],
        [ids.caio, 'member'],
        [ids.bia, 'member'],
      ],
    });
    const antes = Array.from({ length: MENCOES_MAX_POR_MENSAGEM }, (_, i) => `@ninguem${i}`).join(' ');
    const fora = await enviar('ana', canal, `${antes} @${P}caio`);
    expect(await uma(sql`SELECT user_id FROM chat_mentions WHERE message_id = ${fora}`)).toEqual([]);
    const dentro = await enviar('ana', canal, `@ninguem1 @${P}bia ${antes}`);
    expect(await uma(sql`SELECT user_id FROM chat_mentions WHERE message_id = ${dentro}`)).toEqual([
      { user_id: ids.bia },
    ]);
  });

  it('1 600 tokens distintos: um punhado de consultas, não uma por token', async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}muitas`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    const texto = Array.from({ length: 1600 }, (_, i) => `@z${i}`).join(' ');
    const Base = (mysql as unknown as { Connection: { prototype: Record<string, unknown> } }).Connection
      .prototype;
    const consultas = vi.spyOn(Base as { query: () => unknown }, 'query');
    const executadas = vi.spyOn(Base as { execute: () => unknown }, 'execute');
    try {
      await enviar('ana', canal, texto.slice(0, 9_990));
      expect(consultas.mock.calls.length + executadas.mock.calls.length).toBeLessThan(60);
    } finally {
      consultas.mockRestore();
      executadas.mockRestore();
    }
  });
});

describe('seg1-04: sair de canal privado alheio não revela o nome', () => {
  it('privado e conversa direta de que não participa → 404 do canal inexistente; público → como no PHP', async () => {
    const privado = await criarCanal(db(), {
      nome: `${P}nome-secreto`,
      tipo: 'private',
      membros: [[ids.gestor, 'owner']],
    });
    const r = await pedir('caio', 'POST', `/canais/${privado}/sair`);
    expect(r.statusCode).toBe(404);
    expect(r.body).not.toContain('nome-secreto');
    expect(r.json()).toEqual((await pedir('caio', 'POST', '/canais/4294967295/sair')).json());
    const direta = (await pedir('ana', 'POST', '/diretas', { usuarioId: ids.gestor })).json<{
      canalId: number;
    }>().canalId;
    expect((await pedir('caio', 'POST', `/canais/${direta}/sair`)).statusCode).toBe(404);
    // Quem participa continua recebendo a recusa da conversa direta (422).
    expect((await pedir('ana', 'POST', `/canais/${direta}/sair`)).statusCode).toBe(422);
    const publico = await criarCanal(db(), { nome: `${P}publico-sair` });
    const p = await pedir('caio', 'POST', `/canais/${publico}/sair`);
    expect(p.statusCode).toBe(200);
  });
});

describe('carga1-01: a retenção apaga os arquivos lote a lote e para entre lotes', () => {
  it('uma falha no segundo lote não deixa no disco os arquivos do primeiro (já sem linha)', async () => {
    await soEsteCanalComPrazo();
    const canal = await criarCanal(db(), { nome: `${P}lotes`, retencao: 1 });
    const raizes = await raizesAntigas(canal, LOTE + 1, 5);
    const primeiro = await anexo(raizes[0]!, 'c0000000000000000000000000000001.txt');
    const segundo = await anexo(raizes[LOTE]!, 'c0000000000000000000000000000002.txt');
    let transacoes = 0;
    const real = amb.deps.banco.db;
    const comFalha = new Proxy(real, {
      get(alvo, p, rec) {
        if (p === 'transaction') {
          return (...a: Parameters<Db['transaction']>) => {
            transacoes++;
            if (transacoes === 2) return Promise.reject(new Error('falha simulada no segundo lote'));
            return alvo.transaction(...a);
          };
        }
        return Reflect.get(alvo, p, rec) as unknown;
      },
    });
    await expect(tarefaRetencao.executar(contexto({ ...amb.deps.banco, db: comFalha }))).rejects.toThrow(
      'falha simulada',
    );
    const restam = await uma<{ id: number }>(sql`SELECT id FROM chat_messages WHERE channel_id = ${canal}`);
    expect(restam.map((l) => Number(l.id))).toEqual([raizes[LOTE]]);
    expect(existsSync(primeiro), 'arquivo do lote confirmado').toBe(false);
    expect(existsSync(segundo), 'arquivo do lote desfeito continua com a linha').toBe(true);
  });

  it('o sinal de parada termina no fim do lote (INTERROMPIDA), sem deixar arquivo sem linha', async () => {
    await soEsteCanalComPrazo();
    const canal = await criarCanal(db(), { nome: `${P}sinal`, retencao: 1 });
    const raizes = await raizesAntigas(canal, LOTE + 1, 5);
    const primeiro = await anexo(raizes[0]!, 'c0000000000000000000000000000003.txt');
    const parada = new AbortController();
    const real = amb.deps.banco.db;
    const avisaNoFim = new Proxy(real, {
      get(alvo, p, rec) {
        if (p === 'transaction') {
          return async (...a: Parameters<Db['transaction']>) => {
            const r = await alvo.transaction(...a);
            parada.abort();
            return r;
          };
        }
        return Reflect.get(alvo, p, rec) as unknown;
      },
    });
    const linhas: string[] = [];
    const erro = await tarefaRetencao
      .executar(
        contexto(
          { ...amb.deps.banco, db: avisaNoFim },
          { parar: parada.signal, linha: (l) => linhas.push(l) },
        ),
      )
      .catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(FalhaDaRetencao);
    expect((erro as FalhaDaRetencao).code).toBe('INTERROMPIDA');
    expect(linhas.join('\n')).toMatch(/raizes=500 anexos=1 arquivosApagados=1/);
    expect(existsSync(primeiro)).toBe(false);
    const restam = await uma<{ id: number }>(sql`SELECT id FROM chat_messages WHERE channel_id = ${canal}`);
    expect(restam.map((l) => Number(l.id))).toEqual([raizes[LOTE]]);
    await db().execute(sql`DELETE FROM chat_messages WHERE channel_id = ${canal}`);
  });

  it('o executor passa o sinal: abortado antes, a rotina sai com INTERROMPIDA e não apaga nada', async () => {
    await definirSettings(db(), { 'cron.executor': 'node' });
    await soEsteCanalComPrazo();
    const canal = await criarCanal(db(), { nome: `${P}sinalExecutor`, retencao: 1 });
    await raizesAntigas(canal, 3, 5);
    const parada = new AbortController();
    parada.abort();
    const linhas: string[] = [];
    const codigo = await executarTarefa('chat-retencao', {
      banco: amb.deps.banco,
      config: configDeTeste({ UPLOADS_DIR: uploads }),
      modulos: MODULOS,
      simular: false,
      saida: (l) => linhas.push(l),
      parar: parada.signal,
    });
    expect(codigo).toBe(Nucleo.SAIDA_TAREFA.falha);
    expect(linhas.join('\n')).toContain('erro=RetencaoChat codigo=INTERROMPIDA');
    expect(await uma(sql`SELECT id FROM chat_messages WHERE channel_id = ${canal}`)).toHaveLength(3);
    await db().execute(sql`DELETE FROM chat_messages WHERE channel_id = ${canal}`);
  });
});

describe('carga1-02: a retenção lê cada linha do canal uma vez por rodada', () => {
  it('raízes entremeadas com outro canal e sem threads: Handler_read_next proporcional ao canal, não aos lotes', async () => {
    await soEsteCanalComPrazo();
    const canal = await criarCanal(db(), { nome: `${P}cursor`, retencao: 1 });
    const outro = await criarCanal(db(), { nome: `${P}cursorOutro` });
    const n = LOTE * 4;
    // Um pool de uma conexão: o SESSION STATUS conta tudo o que a rotina leu.
    const umaConexao = criarBanco({
      socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? '',
      database: process.env.DB_NAME ?? 'unificar_webapp_test',
      connectionLimit: 1,
    });
    try {
      const status = async () =>
        Number(
          (
            (await umaConexao.db.execute(sql`SHOW SESSION STATUS LIKE 'Handler_read_next'`)) as unknown as [
              { Value: string }[],
            ]
          )[0][0]!.Value,
        );
      // A base: a mesma rodada sem nada vencido (as excluídas e as notificações do banco de testes).
      let antes = await status();
      await tarefaRetencao.executar(contexto(umaConexao));
      const base = (await status()) - antes;
      await raizesAntigas(canal, n, 5, outro);
      // A estatística do índice como na produção sem threads: parent_id quase
      // todo NULL (com ela, um IN de 500 valores levava a varrer o índice).
      await db().execute(sql`ANALYZE TABLE chat_messages`);
      antes = await status();
      const r = await tarefaRetencao.executar(contexto(umaConexao));
      const lidas = (await status()) - antes - base;
      expect(r.contagens).toMatchObject({ raizes: n });
      // Antes (cada lote recomeçando do id 0), mais de 5 vezes isto.
      expect(lidas).toBeLessThan(3 * n);
    } finally {
      await umaConexao.encerrar();
      await db().execute(sql`DELETE FROM chat_messages WHERE channel_id IN (${canal}, ${outro})`);
    }
  });
});

describe('carga1-05: resposta gravada durante a retenção não some com a raiz', () => {
  it('com a raiz travada por outra conexão, a resposta de agora segura a raiz e o anexo dela fica', async () => {
    await soEsteCanalComPrazo();
    const canal = await criarCanal(db(), { nome: `${P}corrida`, retencao: 30 });
    const r1 = await criarMensagem(db(), {
      canal,
      autor: ids.ana,
      conteudo: 'r1',
      idadeSegundos: 40 * 86400,
    });
    const r2 = await criarMensagem(db(), {
      canal,
      autor: ids.ana,
      conteudo: 'r2',
      idadeSegundos: 40 * 86400,
    });
    const trava = await amb.deps.banco.pool.getConnection();
    let resposta!: number;
    let arquivo!: string;
    try {
      await trava.query('BEGIN');
      await trava.query('SELECT id FROM chat_messages WHERE id = ? FOR UPDATE', [r1]);
      const rodada = tarefaRetencao.executar(contexto(amb.deps.banco));
      // Espera a rotina ficar presa na trava (a escolha das raízes já foi feita).
      for (let i = 0; i < 100; i++) {
        const [l] = (await amb.deps.banco.pool.query(
          `SELECT COUNT(*) AS n FROM information_schema.INNODB_TRX t
             JOIN information_schema.PROCESSLIST p ON p.ID = t.trx_mysql_thread_id
            WHERE t.trx_state = 'LOCK WAIT' AND p.DB = DATABASE()`,
        )) as unknown as [{ n: number }[]];
        if (Number(l[0]?.n) > 0) break;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      resposta = await criarMensagem(db(), { canal, autor: ids.bia, conteudo: 'resposta de agora', pai: r2 });
      arquivo = await anexo(resposta, 'c0000000000000000000000000000004.txt');
      await trava.query('ROLLBACK');
      await rodada;
    } finally {
      trava.release();
    }
    const ficaram = await uma<{ id: number }>(
      sql`SELECT id FROM chat_messages WHERE channel_id = ${canal} ORDER BY id`,
    );
    expect(ficaram.map((l) => Number(l.id))).toEqual([r2, resposta]);
    expect(
      await uma(sql`SELECT id FROM chat_message_attachments WHERE message_id = ${resposta}`),
    ).toHaveLength(1);
    expect(existsSync(arquivo)).toBe(true);
    expect(r1).toBeGreaterThan(0);
  });
});

describe('carga1-03: não lidas pela faixa de id, com teto', () => {
  it('quem leu tudo não relê o canal; quem nunca leu para no teto', async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}naoLidas`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
        [ids.caio, 'member'],
      ],
    });
    await db().execute(sql`INSERT INTO chat_messages (channel_id, user_id, content)
      SELECT ${canal}, ${ids.ana}, 'texto' FROM seq_1_to_3000`);
    const [ultima] = await uma<{ m: number }>(
      sql`SELECT MAX(id) AS m FROM chat_messages WHERE channel_id = ${canal}`,
    );
    await db().execute(sql`UPDATE chat_channel_members SET last_read_message_id = ${ultima!.m}
      WHERE channel_id = ${canal} AND user_id = ${ids.bia}`);
    await db().execute(sql`UPDATE chat_channel_members SET last_read_message_id = ${Number(ultima!.m) - 5}
      WHERE channel_id = ${canal} AND user_id = ${ids.caio}`);
    const umaConexao = criarBanco({
      socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? '',
      database: process.env.DB_NAME ?? 'unificar_webapp_test',
      connectionLimit: 1,
    });
    try {
      const lidas = async () =>
        Number(
          (
            (await umaConexao.db.execute(sql`SHOW SESSION STATUS LIKE 'Handler_read_next'`)) as unknown as [
              { Value: string }[],
            ]
          )[0][0]!.Value,
        );
      const antes = await lidas();
      expect((await naoLidasPorCanal(umaConexao.db, ids.bia))[String(canal)]).toBe(0);
      expect((await lidas()) - antes, 'quem leu tudo').toBeLessThan(100);
      expect((await naoLidasPorCanal(umaConexao.db, ids.caio))[String(canal)]).toBe(5);
      expect((await naoLidasPorCanal(umaConexao.db, ids.ana))[String(canal)]).toBe(0);
    } finally {
      await umaConexao.encerrar();
    }
    // Quem nunca leu: o teto (a tela mostra "999+"), no pulso e na lista.
    await db().execute(sql`UPDATE chat_channel_members SET last_read_message_id = NULL
      WHERE channel_id = ${canal} AND user_id = ${ids.bia}`);
    const pulso = (await pedir('bia', 'GET', '/pulso')).json<{ naoLidas: Record<string, number> }>();
    expect(pulso.naoLidas[String(canal)]).toBe(Chat.TETO_NAO_LIDAS);
    const lista = (await pedir('bia', 'GET', '/canais')).json<{
      canais: { id: number; naoLidas: number }[];
    }>();
    expect(lista.canais.find((c) => c.id === canal)?.naoLidas).toBe(Chat.TETO_NAO_LIDAS);
    await db().execute(sql`DELETE FROM chat_messages WHERE channel_id = ${canal}`);
  });
});

describe('carga1-06: a thread vem em páginas', () => {
  it(`as ${Chat.RESPOSTAS_POR_PAGINA} mais recentes, em ordem, e "anteriores" pelo id`, async () => {
    const canal = await criarCanal(db(), {
      nome: `${P}thread`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    const raiz = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: 'raiz grande' });
    const total = Chat.RESPOSTAS_POR_PAGINA * 2 + 50;
    await db().execute(sql`INSERT INTO chat_messages (channel_id, user_id, parent_id, content, created_at)
      SELECT ${canal}, ${ids.bia}, ${raiz}, CONCAT('resposta ', seq), NOW() - INTERVAL (${total} - seq) SECOND
        FROM seq_1_to_${sql.raw(String(total))}`);
    const respostas = (
      await uma<{ id: number }>(sql`SELECT id FROM chat_messages WHERE parent_id = ${raiz} ORDER BY id`)
    ).map((l) => Number(l.id));
    type Pagina = { respostas: { id: number }[]; temMais: boolean };
    const p1 = (await pedir('ana', 'GET', `/mensagens/${raiz}/thread`)).json<Pagina>();
    expect(p1.respostas.map((m) => m.id)).toEqual(respostas.slice(-Chat.RESPOSTAS_POR_PAGINA));
    expect(p1.temMais).toBe(true);
    const p2 = (
      await pedir('ana', 'GET', `/mensagens/${raiz}/thread?antes=${p1.respostas[0]!.id}`)
    ).json<Pagina>();
    expect(p2.respostas.map((m) => m.id)).toEqual(
      respostas.slice(-2 * Chat.RESPOSTAS_POR_PAGINA, -Chat.RESPOSTAS_POR_PAGINA),
    );
    const p3 = (
      await pedir('ana', 'GET', `/mensagens/${raiz}/thread?antes=${p2.respostas[0]!.id}`)
    ).json<Pagina>();
    expect(p3.respostas.map((m) => m.id)).toEqual(respostas.slice(0, 50));
    expect(p3.temMais).toBe(false);
    expect((await pedir('ana', 'GET', `/mensagens/${raiz}/thread?antes=abc`)).statusCode).toBe(400);
  });
});
