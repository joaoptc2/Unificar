/**
 * Rotas do chat (docs/porte-chat.md §3.1, §7.2): a matriz de acesso de cada
 * rota (sem sessão, sem a chave, CSRF), as regras do canal (membro, gestão,
 * geral, conversa direta), o envio com as notificações, a sincronização por
 * cursor (XC6), a exclusão com janela e o que ela apaga (D4), reações,
 * fixados, menções (XC1, XC18), a conversa direta em corrida (XC2), presença
 * e "digitando" no Redis (XC8), anexos só para membros, busca, configuração,
 * tetos e LGPD (nenhum texto de mensagem no log nem na auditoria).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  CHAVES_MEMBRO,
  CHAVES_TODAS,
  criarCanal,
  criarMensagem,
  limparChat,
  pessoaDoChat,
  prefixoRedisDoChat,
} from '../apoio/chat';
import { limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart, PNG_1PX } from '../apoio/intranet';

const P = 'chat10r_';
const SENHA = 'Senha@Ficticia1';
const MARCA = 'MARCA-SIGILOSA-7c1e';
const C = `${API}/chat`;

let amb: AmbienteTeste;
let uploads: string;
const logs: string[] = [];
const destino = new Writable({
  write(pedaco: Buffer, _c, feito) {
    logs.push(pedaco.toString('utf8'));
    feito();
  },
});
type Nome = 'mod' | 'ana' | 'bia' | 'caio' | 'gestor' | 'nada' | 'h1' | 'h2';
const ids = {} as Record<Nome, number>;
const s = {} as Record<Nome, Sessao>;

const db = () => amb.deps.banco.db;
async function uma<T>(consulta: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db().execute(consulta)) as unknown as [T[]])[0];
}

function pedir(
  quem: Nome | null,
  metodo: string,
  url: string,
  corpo?: unknown,
  extra: Record<string, string> = {},
) {
  const sessao = quem ? comSessao(s[quem], extra) : { headers: extra };
  return amb.app.inject({
    method: metodo as 'GET',
    url: `${C}${url}`,
    ...sessao,
    ...(corpo === undefined ? {} : { payload: corpo as Record<string, unknown> }),
  });
}

beforeAll(async () => {
  uploads = mkdtempSync(join(tmpdir(), 'chat10-uploads-'));
  amb = await montarAmbiente({
    extra: { REDIS_PREFIX: prefixoRedisDoChat(), UPLOADS_DIR: uploads },
    logger: { level: 'info', stream: destino },
  });
  await limparChat(db(), P);
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  const pessoas: [Nome, readonly string[], string?][] = [
    ['mod', CHAVES_TODAS],
    ['ana', CHAVES_MEMBRO, 'Ana Ficticia Chat'],
    ['bia', CHAVES_MEMBRO, 'Bia Ficticia Chat'],
    ['caio', CHAVES_MEMBRO, 'Caio Ficticio Chat'],
    ['gestor', [...CHAVES_MEMBRO, 'channels.edit']],
    ['nada', []],
    ['h1', CHAVES_MEMBRO, 'Homonimo Ficticio'],
    ['h2', CHAVES_MEMBRO, 'Homonimo Ficticio'],
  ];
  for (const [nome, chaves, completo] of pessoas) {
    ids[nome] = await pessoaDoChat(db(), P, nome, chaves, {
      hash,
      ...(completo ? { nomeCompleto: completo } : {}),
    });
  }
  // "nada" precisa de alguma chave de outro módulo para entrar? Não: o login não exige módulo.
  for (const nome of Object.keys(ids) as Nome[])
    s[nome] = (await entrar(amb.app, `${P}${nome}`, SENHA)).sessao!;
}, 120_000);

afterAll(async () => {
  await limparChat(db(), P);
  await db().execute(
    sql`DELETE FROM settings WHERE setting_key IN ('chat.delete_window_seconds', 'chat.moderator_bypass_delete_window')`,
  );
  await limparFixtures(db(), P);
  await amb.encerrar();
  rmSync(uploads, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Matriz de acesso
// ---------------------------------------------------------------------------

describe('/me com as telas do chat (docs/porte-chat.md §13)', () => {
  it('a Comunicação vem no /me com o menu do module.php e a "Configurações do módulo"', async () => {
    const r = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(s.mod) });
    expect(r.statusCode).toBe(200);
    const me = r.json<{
      modulos: { slug: string; menu: { titulo: string; itens: { rota: string }[] }[] }[];
      permissoes: Record<string, string[]>;
    }>();
    const chat = me.modulos.find((m) => m.slug === 'chat');
    expect(chat?.menu.map((sec) => sec.titulo)).toEqual(['Comunicação', 'Configuração']);
    expect(chat?.menu.flatMap((sec) => sec.itens.map((i) => i.rota))).toEqual([
      '/chat',
      '/chat/canais',
      '/chat/busca',
      '/admin/chat',
    ]);
    expect(me.permissoes.chat).toEqual(expect.arrayContaining(['chat.view', 'settings.edit']));
    // Quem só tem a chave do chat vê só o "Chat".
    const ana = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(s.ana) });
    const menuAna = ana.json<{ modulos: { slug: string; menu: { itens: { rota: string }[] }[] }[] }>()
      .modulos;
    expect(
      menuAna.find((m) => m.slug === 'chat')?.menu.flatMap((sec) => sec.itens.map((i) => i.rota)),
    ).toEqual(['/chat', '/chat/canais', '/chat/busca']);
    // "nada" não tem chave nenhuma: o módulo não aparece.
    const nada = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(s.nada) });
    expect(nada.json<{ modulos: { slug: string }[] }>().modulos.map((m) => m.slug)).not.toContain('chat');
  });
});

describe('matriz de acesso (§3.1)', () => {
  const ROTAS: { m: string; u: string; corpo?: unknown }[] = [
    { m: 'GET', u: '/canais' },
    { m: 'GET', u: '/canais/explorar' },
    { m: 'GET', u: '/canais/formulario' },
    { m: 'POST', u: '/canais', corpo: { nome: `${P}x` } },
    { m: 'GET', u: '/canais/1/edicao' },
    { m: 'GET', u: '/canais/1' },
    { m: 'PUT', u: '/canais/1', corpo: { nome: 'x' } },
    { m: 'GET', u: '/canais/1/configuracoes' },
    {
      m: 'PUT',
      u: '/canais/1/configuracoes',
      corpo: {
        somenteLeitura: false,
        retencaoDias: null,
        modoLentoSegundos: 0,
        maxFixadas: 50,
        threads: true,
      },
    },
    { m: 'POST', u: '/canais/1/arquivar' },
    { m: 'GET', u: '/canais/1/membros' },
    { m: 'POST', u: '/canais/1/membros', corpo: { usuarioId: 1 } },
    { m: 'DELETE', u: '/canais/1/membros/1' },
    { m: 'POST', u: '/canais/1/entrar' },
    { m: 'POST', u: '/canais/1/sair' },
    { m: 'POST', u: '/canais/1/favorito' },
    { m: 'POST', u: '/canais/1/lido' },
    { m: 'POST', u: '/diretas', corpo: { usuarioId: 1 } },
    { m: 'GET', u: '/canais/1/mensagens?depois=0' },
    { m: 'GET', u: '/canais/1/mensagens/anteriores?antes=10' },
    { m: 'POST', u: '/canais/1/mensagens', corpo: { conteudo: 'x' } },
    { m: 'PUT', u: '/mensagens/1', corpo: { conteudo: 'x' } },
    { m: 'DELETE', u: '/mensagens/1' },
    { m: 'POST', u: '/mensagens/1/reacoes', corpo: { emoji: '👍' } },
    { m: 'POST', u: '/mensagens/1/fixar' },
    { m: 'GET', u: '/canais/1/fixadas' },
    { m: 'GET', u: '/mensagens/1/thread' },
    { m: 'GET', u: '/anexos/1' },
    { m: 'GET', u: '/pulso' },
    { m: 'GET', u: '/status' },
    { m: 'PUT', u: '/status', corpo: { status: 'online' } },
    { m: 'POST', u: '/canais/1/digitando', corpo: { digitando: true } },
    { m: 'GET', u: '/busca?q=ab' },
    { m: 'GET', u: '/usuarios?q=ab' },
    { m: 'GET', u: '/emojis' },
    { m: 'GET', u: '/configuracao/categorias' },
    { m: 'POST', u: '/configuracao/categorias', corpo: { nome: 'x', ordem: 0 } },
    { m: 'PUT', u: '/configuracao/categorias/1', corpo: { nome: 'x', ordem: 0 } },
    { m: 'DELETE', u: '/configuracao/categorias/1' },
    { m: 'GET', u: '/configuracao/emojis' },
    { m: 'DELETE', u: '/configuracao/emojis/1' },
    { m: 'GET', u: '/configuracao/mensagens' },
    { m: 'PUT', u: '/configuracao/mensagens', corpo: { janelaSegundos: 60, excecaoModerador: false } },
  ];

  for (const r of ROTAS) {
    it(`${r.m} ${r.u}: 401 sem sessão, 403 sem chave do chat${r.m === 'GET' ? '' : ', 403 sem CSRF'}`, async () => {
      const sem = await pedir(null, r.m, r.u, r.corpo);
      expect(sem.statusCode).toBe(401);
      const semChave = await pedir('nada', r.m, r.u, r.corpo);
      expect(semChave.statusCode).toBe(403);
      expect(semChave.json().erro).toBe('permissao');
      if (r.m !== 'GET') {
        const semCsrf = await amb.app.inject({
          method: r.m as 'POST',
          url: `${C}${r.u}`,
          cookies: { unificar_sessao: s.mod.cookie },
          ...(r.corpo === undefined ? {} : { payload: r.corpo as Record<string, unknown> }),
        });
        expect(semCsrf.statusCode).toBe(403);
        expect(semCsrf.json().erro).toBe('csrf');
      }
    });
  }

  it('as rotas de envio com arquivo também: 401, 403 e CSRF', async () => {
    for (const u of ['/canais/1/mensagens/anexo', '/configuracao/emojis']) {
      const corpo = multipart({ conteudo: 'x', nome: 'x' }, {});
      expect((await amb.app.inject({ method: 'POST', url: `${C}${u}`, ...corpo })).statusCode).toBe(401);
      const semChave = await amb.app.inject({
        method: 'POST',
        url: `${C}${u}`,
        cookies: { unificar_sessao: s.nada.cookie },
        headers: { ...corpo.headers, 'x-csrf-token': s.nada.csrf },
        payload: corpo.payload,
      });
      expect(semChave.statusCode).toBe(403);
    }
  });

  it('módulo desativado em Administração > Módulos → 404 em todas as rotas', async () => {
    await definirModuloAtivo(db(), 'chat', false);
    try {
      const r = await pedir('mod', 'GET', '/canais');
      expect(r.statusCode).toBe(404);
    } finally {
      await definirModuloAtivo(db(), 'chat', true);
    }
  });
});

// ---------------------------------------------------------------------------
// Canais
// ---------------------------------------------------------------------------

describe('canais (CH5–CH16)', () => {
  it('formulários do canal: pessoas ativas por nome sem e-mail e categorias; a edição exige a gestão', async () => {
    const f = await pedir('ana', 'GET', '/canais/formulario');
    expect(f.statusCode).toBe(200);
    const corpo = f.json<{ pessoas: { id: number; nome: string }[]; categorias: unknown[] }>();
    expect(corpo.pessoas.map((p) => p.id)).toEqual(expect.arrayContaining([ids.ana, ids.bia]));
    const posicao = (id: number) => corpo.pessoas.findIndex((p) => p.id === id);
    expect(posicao(ids.ana)).toBeLessThan(posicao(ids.bia)); // por nome
    expect(JSON.stringify(corpo)).not.toMatch(/@example\.com|email/i);
    // channels.create (o "nada" não tem chave nenhuma)
    expect((await pedir('nada', 'GET', '/canais/formulario')).statusCode).toBe(403);

    const canal = await criarCanal(db(), {
      nome: `${P}edicao`,
      criador: ids.ana,
      membros: [
        [ids.ana, 'owner'],
        [ids.bia, 'member'],
      ],
    });
    const dono = await pedir('ana', 'GET', `/canais/${canal}/edicao`);
    expect(dono.statusCode).toBe(200);
    expect(dono.json().canal).toMatchObject({ id: canal, nome: `${P}edicao`, tipo: 'public' });
    const membro = await pedir('bia', 'GET', `/canais/${canal}/edicao`);
    expect(membro.statusCode).toBe(403);
    expect(membro.json().mensagem).toBe('Você não tem permissão para editar este canal.');
    expect((await pedir('gestor', 'GET', `/canais/${canal}/edicao`)).statusCode).toBe(200);
    const inexistente = await pedir('ana', 'GET', '/canais/999999999/edicao');
    expect(inexistente.statusCode).toBe(404);
    expect(inexistente.json().mensagem).toBe('Canal não encontrado.');
  });

  it('criar: nome obrigatório, tipo inválido vira público, criador owner, membros só ativos, slug e auditoria', async () => {
    const vazio = await pedir('ana', 'POST', '/canais', { nome: '   ' });
    expect(vazio.statusCode).toBe(422);
    expect(vazio.json().mensagem).toBe('O nome do canal é obrigatório.');
    const inativo = await pessoaDoChat(db(), P, 'inativo', CHAVES_MEMBRO, { ativo: false });
    const r = await pedir('ana', 'POST', '/canais', {
      nome: `${P}Plantão Ação`,
      tipo: 'secreto',
      membros: [ids.bia, ids.bia, ids.ana, inativo, 999_999_999],
      categoriaId: 999_999,
    });
    expect(r.statusCode).toBe(200);
    const id = r.json().id as number;
    const [canal] = await uma<{ type: string; slug: string; category_id: number | null; created_by: number }>(
      sql`SELECT type, slug, category_id, created_by FROM chat_channels WHERE id = ${id}`,
    );
    expect(canal).toMatchObject({
      type: 'public',
      slug: `${P.replace('_', '-')}plantao-acao`,
      category_id: null,
      created_by: ids.ana,
    });
    const membros = await uma<{ user_id: number; role: string }>(
      sql`SELECT user_id, role FROM chat_channel_members WHERE channel_id = ${id} ORDER BY id`,
    );
    expect(membros).toEqual([
      { user_id: ids.ana, role: 'owner' },
      { user_id: ids.bia, role: 'member' },
    ]);
    const [aud] = await uma<{ details: string; module: string }>(
      sql`SELECT details, module FROM audit_log WHERE action = 'create' AND entity = 'channel' AND entity_id = ${String(id)}`,
    );
    expect(aud).toEqual({
      module: 'chat',
      details: `{"old":null,"new":{"name":"${P}Plantão Ação","type":"public"}}`,
    });
    // o mesmo nome de novo: o slug ganha o sufixo
    const outro = await pedir('ana', 'POST', '/canais', { nome: `${P}Plantão Ação` });
    const [s2] = await uma<{ slug: string }>(
      sql`SELECT slug FROM chat_channels WHERE id = ${outro.json().id as number}`,
    );
    expect(s2!.slug).toMatch(/^chat10r-plantao-acao-\d{10}$/);
  });

  it('XC14: nome de 200 caracteres repetido não estoura o slug', async () => {
    const nome = `${P}${'x'.repeat(192)}`;
    expect((await pedir('ana', 'POST', '/canais', { nome })).statusCode).toBe(200);
    const r = await pedir('ana', 'POST', '/canais', { nome });
    expect(r.statusCode).toBe(200);
    const [c] = await uma<{ slug: string }>(
      sql`SELECT slug FROM chat_channels WHERE id = ${r.json().id as number}`,
    );
    expect(c!.slug.length).toBeLessThanOrEqual(200);
  });

  it('XC15: descrição acima do TEXT → 422', async () => {
    const r = await pedir('ana', 'POST', '/canais', { nome: `${P}grande`, descricao: 'é'.repeat(40_000) });
    expect(r.statusCode).toBe(422);
    expect(r.json().mensagem).toBe('A descrição do canal é longa demais.');
  });

  it('abrir: não membro de público recebe podeEntrar; privado não; entrar grava o aviso de sistema uma vez', async () => {
    const pub = await criarCanal(db(), {
      nome: `${P}publico`,
      criador: ids.ana,
      membros: [[ids.ana, 'owner']],
    });
    const priv = await criarCanal(db(), {
      nome: `${P}privado`,
      tipo: 'private',
      criador: ids.ana,
      membros: [[ids.ana, 'owner']],
    });
    const a = await pedir('bia', 'GET', `/canais/${pub}`);
    expect(a.statusCode).toBe(403);
    expect(a.json()).toMatchObject({ erro: 'nao_membro', podeEntrar: true });
    const b = await pedir('bia', 'GET', `/canais/${priv}`);
    expect(b.json()).toMatchObject({ erro: 'nao_membro', podeEntrar: false });
    expect((await pedir('bia', 'POST', `/canais/${priv}/entrar`)).statusCode).toBe(404);
    const entra = await pedir('bia', 'POST', `/canais/${pub}/entrar`);
    expect(entra.json().mensagem).toBe(`Você entrou no canal #${P}publico.`);
    await pedir('bia', 'POST', `/canais/${pub}/entrar`);
    const sis = await uma<{ content: string }>(
      sql`SELECT content FROM chat_messages WHERE channel_id = ${pub} AND type = 'system'`,
    );
    expect(sis).toEqual([
      { content: 'Pessoa bia entrou no canal.'.replace('Pessoa bia', 'Bia Ficticia Chat') },
    ]);
    const aberto = await pedir('bia', 'GET', `/canais/${pub}`);
    expect(aberto.statusCode).toBe(200);
    // carga2-04: a abertura traz só a contagem; a lista vem de /membros.
    expect(aberto.json().quantosMembros).toBe(2);
    const lista = await pedir('bia', 'GET', `/canais/${pub}/membros`);
    expect(
      lista
        .json()
        .membros.map((m: { id: number }) => m.id)
        .sort(),
    ).toEqual([ids.ana, ids.bia].sort());
    expect(lista.json().membros[0]).not.toHaveProperty('email');
  });

  it('lista: inclui o canal geral (entrada automática), não lidas sem as próprias, interlocutor da direta', async () => {
    const geral = await criarCanal(db(), { nome: `${P}geral`, geral: true });
    const dm = await criarCanal(db(), {
      nome: `${P}dm`,
      tipo: 'direct',
      membros: [
        [ids.caio, 'member'],
        [ids.bia, 'member'],
      ],
    });
    await criarMensagem(db(), { canal: dm, autor: ids.bia, conteudo: 'oi' });
    await criarMensagem(db(), { canal: dm, autor: ids.caio, conteudo: 'eu mesmo' });
    const r = await pedir('caio', 'GET', '/canais');
    const canais = r.json().canais as {
      id: number;
      geral: boolean;
      naoLidas: number;
      interlocutor: { id: number } | null;
    }[];
    expect(canais[0]!.geral).toBe(true);
    expect(canais.some((c) => c.id === geral)).toBe(true);
    const direta = canais.find((c) => c.id === dm)!;
    expect(direta.naoLidas).toBe(1);
    expect(direta.interlocutor!.id).toBe(ids.bia);
  });

  it('sair: geral e conversa direta recusam (XC3); arquivar: geral e direta recusam, owner arquiva', async () => {
    const geral = await criarCanal(db(), { nome: `${P}geral2`, geral: true, membros: [[ids.ana, 'member']] });
    expect((await pedir('ana', 'POST', `/canais/${geral}/sair`)).json().mensagem).toBe(
      'Não é possível sair do canal geral.',
    );
    const dm = await criarCanal(db(), {
      nome: `${P}dm2`,
      tipo: 'direct',
      criador: ids.ana,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    const sairDm = await pedir('ana', 'POST', `/canais/${dm}/sair`);
    expect(sairDm.statusCode).toBe(422);
    const arqDm = await pedir('ana', 'POST', `/canais/${dm}/arquivar`);
    expect(arqDm.statusCode).toBe(422);
    expect(arqDm.json().mensagem).toBe('Uma conversa direta não pode ser arquivada.');
    expect((await pedir('mod', 'POST', `/canais/${geral}/arquivar`)).json().mensagem).toBe(
      'O canal geral não pode ser arquivado.',
    );
    const meu = await criarCanal(db(), {
      nome: `${P}arquivavel`,
      criador: ids.bia,
      membros: [
        [ids.bia, 'member'],
        [ids.ana, 'owner'],
      ],
    });
    expect((await pedir('caio', 'POST', `/canais/${meu}/arquivar`)).statusCode).toBe(403);
    const ok = await pedir('ana', 'POST', `/canais/${meu}/arquivar`);
    expect(ok.json().mensagem).toBe('Canal arquivado com sucesso.');
    const [sis] = await uma<{ content: string }>(
      sql`SELECT content FROM chat_messages WHERE channel_id = ${meu} AND type = 'system'`,
    );
    expect(sis!.content).toBe('Este canal foi arquivado por Ana Ficticia Chat.');
  });

  it('membros: gestão de membros exige ser membro em canal privado; 409 e 404; aviso e auditoria', async () => {
    const priv = await criarCanal(db(), {
      nome: `${P}priv-membros`,
      tipo: 'private',
      criador: ids.ana,
      membros: [[ids.ana, 'owner']],
    });
    // gestor tem channels.edit mas não participa do privado
    expect(
      (await pedir('gestor', 'POST', `/canais/${priv}/membros`, { usuarioId: ids.gestor })).statusCode,
    ).toBe(403);
    expect((await pedir('ana', 'POST', `/canais/${priv}/membros`, { usuarioId: ids.caio })).statusCode).toBe(
      200,
    );
    const dup = await pedir('ana', 'POST', `/canais/${priv}/membros`, { usuarioId: ids.caio });
    expect(dup.statusCode).toBe(409);
    const [aviso] = await uma<{ title: string; type: string; link: string }>(
      sql`SELECT title, type, link FROM notifications WHERE user_id = ${ids.caio} AND type = 'channel' ORDER BY id DESC LIMIT 1`,
    );
    expect(aviso).toEqual({
      title: `Ana Ficticia Chat adicionou você ao canal #${P}priv-membros`,
      type: 'channel',
      link: `index.php?m=chat&page=chat&channel_id=${priv}`,
    });
    expect((await pedir('ana', 'DELETE', `/canais/${priv}/membros/${ids.bia}`)).statusCode).toBe(404);
    expect((await pedir('ana', 'DELETE', `/canais/${priv}/membros/${ids.caio}`)).statusCode).toBe(200);
    const aud = await uma<{ action: string; details: string }>(
      sql`SELECT action, details FROM audit_log WHERE entity = 'channel' AND entity_id = ${String(priv)} ORDER BY id`,
    );
    expect(aud).toEqual([
      { action: 'add_member', details: `{"old":null,"new":{"user_id":${ids.caio}}}` },
      { action: 'remove_member', details: `{"old":null,"new":{"user_id":${ids.caio}}}` },
    ]);
  });

  it('editar e configurar: só quem gere; nome vazio mantém; limites do PHP', async () => {
    const c = await criarCanal(db(), {
      nome: `${P}editavel`,
      criador: ids.ana,
      membros: [
        [ids.ana, 'owner'],
        [ids.bia, 'member'],
      ],
    });
    expect((await pedir('bia', 'PUT', `/canais/${c}`, { nome: 'outro' })).statusCode).toBe(403);
    const r = await pedir('ana', 'PUT', `/canais/${c}`, {
      nome: '  ',
      descricao: 'd',
      topico: 't'.repeat(600),
    });
    expect(r.statusCode).toBe(200);
    const [l] = await uma<{ name: string; topic: string }>(
      sql`SELECT name, topic FROM chat_channels WHERE id = ${c}`,
    );
    expect(l!.name).toBe(`${P}editavel`);
    expect(l!.topic.length).toBe(500);
    await pedir('ana', 'PUT', `/canais/${c}/configuracoes`, {
      somenteLeitura: true,
      retencaoDias: 0,
      modoLentoSegundos: 99_999,
      maxFixadas: 0,
      threads: false,
    });
    const [cfg] = await uma<Record<string, number | null>>(
      sql`SELECT is_readonly, retention_days, slow_mode_seconds, max_pinned, allow_threads FROM chat_channels WHERE id = ${c}`,
    );
    expect(cfg).toEqual({
      is_readonly: 1,
      retention_days: null,
      slow_mode_seconds: 3600,
      max_pinned: 1,
      allow_threads: 0,
    });
    const lida = await pedir('ana', 'GET', `/canais/${c}/configuracoes`);
    expect(lida.json()).toMatchObject({ somenteLeitura: true, retencaoDias: null, podeArquivar: true });
  });

  it('XC2: vinte pedidos simultâneos de conversa direta para o mesmo par dão uma conversa só', async () => {
    const respostas = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        i % 2 === 0
          ? pedir('ana', 'POST', '/diretas', { usuarioId: ids.caio })
          : pedir('caio', 'POST', '/diretas', { usuarioId: ids.ana }),
      ),
    );
    expect(respostas.every((r) => r.statusCode === 200)).toBe(true);
    expect(new Set(respostas.map((r) => r.json().canalId as number)).size).toBe(1);
    const [n] = await uma<{ n: number }>(
      sql`SELECT COUNT(*) AS n FROM chat_channels c WHERE c.type = 'direct'
            AND EXISTS (SELECT 1 FROM chat_channel_members m WHERE m.channel_id = c.id AND m.user_id = ${ids.ana})
            AND EXISTS (SELECT 1 FROM chat_channel_members m WHERE m.channel_id = c.id AND m.user_id = ${ids.caio})`,
    );
    expect(Number(n!.n)).toBe(1);
    expect((await pedir('ana', 'POST', '/diretas', { usuarioId: ids.ana })).statusCode).toBe(422);
  });

  it('favorito e lido: só membros', async () => {
    const c = await criarCanal(db(), { nome: `${P}fav`, membros: [[ids.ana, 'member']] });
    const m = await criarMensagem(db(), { canal: c, autor: ids.bia, conteudo: 'x' });
    expect((await pedir('bia', 'POST', `/canais/${c}/favorito`)).statusCode).toBe(403);
    expect((await pedir('ana', 'POST', `/canais/${c}/favorito`)).json().favorito).toBe(true);
    expect((await pedir('ana', 'POST', `/canais/${c}/favorito`)).json().favorito).toBe(false);
    expect((await pedir('ana', 'POST', `/canais/${c}/lido`)).json().ultimaLida).toBe(m);
  });
});

// ---------------------------------------------------------------------------
// Mensagens
// ---------------------------------------------------------------------------

describe('mensagens (CH17–CH24)', () => {
  let canal = 0;
  beforeAll(async () => {
    canal = await criarCanal(db(), {
      nome: `${P}conversa`,
      criador: ids.ana,
      membros: [
        [ids.ana, 'owner'],
        [ids.bia, 'member'],
        [ids.mod, 'member'],
      ],
    });
  });

  it('envio: membro, vazio, conteúdo cortado em 10 000, pai e threads, auditoria sem texto', async () => {
    expect((await pedir('caio', 'POST', `/canais/${canal}/mensagens`, { conteudo: 'x' })).statusCode).toBe(
      403,
    );
    const vazio = await pedir('ana', 'POST', `/canais/${canal}/mensagens`, { conteudo: ' \r\n ' });
    expect(vazio.json().mensagem).toBe('Mensagem vazia.');
    const longo = await pedir('ana', 'POST', `/canais/${canal}/mensagens`, {
      conteudo: `${MARCA}${'😀'.repeat(12_000)}`,
    });
    expect(longo.statusCode).toBe(200);
    expect([...(longo.json().mensagem.conteudo as string)].length).toBe(10_000);
    const raiz = longo.json().mensagem.id as number;
    const r1 = await pedir('bia', 'POST', `/canais/${canal}/mensagens`, {
      conteudo: `${MARCA} resposta`,
      respostaA: raiz,
    });
    const r2 = await pedir('ana', 'POST', `/canais/${canal}/mensagens`, {
      conteudo: 'resposta da resposta',
      respostaA: r1.json().mensagem.id,
    });
    expect(r2.json().mensagem.paiId).toBe(raiz);
    const [p] = await uma<{ reply_count: number }>(
      sql`SELECT reply_count FROM chat_messages WHERE id = ${raiz}`,
    );
    expect(Number(p!.reply_count)).toBe(2);
    // o aviso da thread vai para o autor da mensagem respondida, com o link dela
    const [t] = await uma<{ title: string; link: string }>(
      sql`SELECT title, link FROM notifications WHERE user_id = ${ids.bia} AND type = 'thread' ORDER BY id DESC LIMIT 1`,
    );
    expect(t).toEqual({
      title: `Ana Ficticia Chat respondeu sua mensagem em #${P}conversa`,
      link: `index.php?m=chat&page=chat&channel_id=${canal}#msg-${r1.json().mensagem.id}`,
    });
    const aud = await uma<{ details: string | null }>(
      sql`SELECT details FROM audit_log WHERE action = 'send_message' AND user_id IN (${ids.ana}, ${ids.bia})`,
    );
    expect(aud.length).toBeGreaterThanOrEqual(3);
    expect(aud.every((a) => a.details === null)).toBe(true);
    const pai = await pedir('ana', 'POST', `/canais/${canal}/mensagens`, {
      conteudo: 'x',
      respostaA: 999_999_999,
    });
    expect(pai.json().mensagem).toBe('Mensagem pai inválida.');
  });

  it('somente leitura e modo lento valem para quem não modera', async () => {
    const ro = await criarCanal(db(), {
      nome: `${P}ro`,
      somenteLeitura: true,
      membros: [
        [ids.ana, 'member'],
        [ids.mod, 'member'],
      ],
    });
    expect((await pedir('ana', 'POST', `/canais/${ro}/mensagens`, { conteudo: 'x' })).json().mensagem).toBe(
      'Este canal está em modo somente leitura.',
    );
    expect((await pedir('mod', 'POST', `/canais/${ro}/mensagens`, { conteudo: 'x' })).statusCode).toBe(200);
    const lento = await criarCanal(db(), {
      nome: `${P}lento`,
      modoLento: 30,
      membros: [[ids.ana, 'member']],
    });
    expect((await pedir('ana', 'POST', `/canais/${lento}/mensagens`, { conteudo: 'a' })).statusCode).toBe(
      200,
    );
    const r = await pedir('ana', 'POST', `/canais/${lento}/mensagens`, { conteudo: 'b' });
    expect(r.statusCode).toBe(429);
    expect(r.json().mensagem).toMatch(/^Modo lento: aguarde \d+s para enviar outra mensagem\.$/);
    const semThread = await criarCanal(db(), {
      nome: `${P}semthread`,
      threads: false,
      membros: [[ids.ana, 'member']],
    });
    const m = await criarMensagem(db(), { canal: semThread, autor: ids.ana, conteudo: 'x' });
    expect(
      (await pedir('ana', 'POST', `/canais/${semThread}/mensagens`, { conteudo: 'y', respostaA: m })).json()
        .mensagem,
    ).toBe('Threads desativadas neste canal.');
  });

  it('XC6: o polling devolve a edição feita depois do cursor, mesmo muito depois (sem janela de 20 s)', async () => {
    const m = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: 'original', idadeSegundos: 3600 });
    const aberto = await pedir('bia', 'GET', `/canais/${canal}`);
    const cursor = aberto.json().sincronizadoEm as string;
    await db().execute(sql`UPDATE chat_messages SET content = 'editada', is_edited = 1 WHERE id = ${m}`);
    // a edição "aconteceu" um minuto depois do cursor e o polling chega bem depois
    await db().execute(
      sql`UPDATE chat_messages SET updated_at = ${cursor} + INTERVAL 60 SECOND WHERE id = ${m}`,
    );
    const ultimo = Math.max(...(aberto.json().mensagens as { id: number }[]).map((x) => x.id), m);
    const r = await pedir(
      'bia',
      'GET',
      `/canais/${canal}/mensagens?depois=${ultimo}&desde=${encodeURIComponent(cursor)}`,
    );
    expect(r.statusCode).toBe(200);
    expect(r.json().alteradas.find((a: { id: number }) => a.id === m)).toMatchObject({
      conteudo: 'editada',
      editada: true,
    });
    const sem = await pedir('bia', 'GET', `/canais/${canal}/mensagens?depois=${ultimo}`);
    expect(sem.json().recarregar).toBe(true);
    const velho = await pedir(
      'bia',
      'GET',
      `/canais/${canal}/mensagens?depois=${ultimo}&desde=2020-01-01%2000:00:00`,
    );
    expect(velho.json().recarregar).toBe(true);
  });

  it('XC6 com aPartirDe: as alterações só da janela exibida (medição, porte-chat §15.6)', async () => {
    const fora = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: 'fora', idadeSegundos: 7200 });
    const dentro = await criarMensagem(db(), {
      canal,
      autor: ids.ana,
      conteudo: 'dentro',
      idadeSegundos: 3600,
    });
    const aberto = await pedir('bia', 'GET', `/canais/${canal}`);
    const cursor = aberto.json().sincronizadoEm as string;
    await db().execute(sql`UPDATE chat_messages SET content = CONCAT(content, '!'), is_edited = 1,
                                  updated_at = ${cursor} + INTERVAL 60 SECOND
                            WHERE id IN (${fora}, ${dentro})`);
    const ultimo = Math.max(...(aberto.json().mensagens as { id: number }[]).map((x) => x.id), dentro);
    const base = `/canais/${canal}/mensagens?depois=${ultimo}&desde=${encodeURIComponent(cursor)}`;
    const ids1 = (r: { json: () => { alteradas: { id: number }[] } }) => r.json().alteradas.map((a) => a.id);
    // sem a janela (cliente antigo), o canal inteiro, como no PHP
    expect(ids1(await pedir('bia', 'GET', base))).toEqual(expect.arrayContaining([fora, dentro]));
    // com a janela, a anterior à menor exibida fica de fora
    const r = await pedir('bia', 'GET', `${base}&aPartirDe=${dentro}`);
    expect(r.statusCode).toBe(200);
    expect(ids1(r)).toContain(dentro);
    expect(ids1(r)).not.toContain(fora);
    // (o plano pela chave primária, com volume, está em chat-medicoes-volume.test.ts)
    for (const q of ['aPartirDe=0', 'aPartirDe=-1', 'aPartirDe=x']) {
      expect((await pedir('bia', 'GET', `${base}&${q}`)).statusCode).toBe(400);
    }
  });

  it('edição: só o autor; auditoria sem texto (D6)', async () => {
    const m = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: 'antes' });
    expect((await pedir('bia', 'PUT', `/mensagens/${m}`, { conteudo: 'x' })).statusCode).toBe(403);
    const r = await pedir('ana', 'PUT', `/mensagens/${m}`, { conteudo: `  ${MARCA} depois  ` });
    expect(r.json()).toEqual({ id: m, conteudo: `${MARCA} depois` });
    const [a] = await uma<{ details: string | null }>(
      sql`SELECT details FROM audit_log WHERE action = 'edit_message' AND entity_id = ${String(m)}`,
    );
    expect(a!.details).toBeNull();
  });

  it('exclusão: janela pelo relógio do banco, moderador sem exceção também espera, texto apagado (D4)', async () => {
    await db()
      .execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES ('chat.delete_window_seconds', '300')
      ON DUPLICATE KEY UPDATE setting_value = '300'`);
    const nova = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: `${MARCA} apagar` });
    const velha = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: 'velha', idadeSegundos: 600 });
    expect((await pedir('bia', 'DELETE', `/mensagens/${nova}`)).statusCode).toBe(403);
    const fora = await pedir('ana', 'DELETE', `/mensagens/${velha}`);
    expect(fora.statusCode).toBe(403);
    expect(fora.json()).toMatchObject({
      code: 'DELETE_WINDOW',
      mensagem: 'Só é possível excluir mensagens até 5 minutos após o envio.',
    });
    expect((await pedir('mod', 'DELETE', `/mensagens/${velha}`)).json().code).toBe('DELETE_WINDOW');
    // A tela recebe a janela ao abrir o canal (as metatags do PHP), só para esconder o botão.
    expect((await pedir('ana', 'GET', `/canais/${canal}`)).json().exclusao).toEqual({
      janelaSegundos: 300,
      excecaoModerador: false,
    });
    await db()
      .execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES ('chat.moderator_bypass_delete_window', '1')
      ON DUPLICATE KEY UPDATE setting_value = '1'`);
    expect((await pedir('mod', 'GET', `/canais/${canal}`)).json().exclusao).toEqual({
      janelaSegundos: 300,
      excecaoModerador: true,
    });
    expect((await pedir('mod', 'DELETE', `/mensagens/${velha}`)).statusCode).toBe(200);
    expect((await pedir('ana', 'DELETE', `/mensagens/${nova}`)).statusCode).toBe(200);
    const [l] = await uma<{ content: string; deleted_at: string | null }>(
      sql`SELECT content, deleted_at FROM chat_messages WHERE id = ${nova}`,
    );
    expect(l!.content).toBe('');
    expect(l!.deleted_at).not.toBeNull();
    await db().execute(
      sql`UPDATE settings SET setting_value = '0' WHERE setting_key = 'chat.delete_window_seconds'`,
    );
    const outra = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: 'y' });
    expect((await pedir('ana', 'DELETE', `/mensagens/${outra}`)).json().mensagem).toBe(
      'A exclusão de mensagens está desabilitada neste portal.',
    );
    await db().execute(
      sql`DELETE FROM settings WHERE setting_key IN ('chat.delete_window_seconds', 'chat.moderator_bypass_delete_window')`,
    );
  });

  it('reações: emoji inválido 422; alterna; vinte cliques simultâneos não dão 500 (XC19)', async () => {
    const m = await criarMensagem(db(), { canal, autor: ids.ana, conteudo: 'reaja' });
    for (const e of ['', 'abc', '<b>', 'a😀', '😀😀😀😀😀😀😀😀😀😀😀😀😀']) {
      expect((await pedir('bia', 'POST', `/mensagens/${m}/reacoes`, { emoji: e })).statusCode).toBe(422);
    }
    const r = await pedir('bia', 'POST', `/mensagens/${m}/reacoes`, { emoji: '👍' });
    expect(r.json()).toMatchObject({
      acao: 'added',
      reacoes: [{ emoji: '👍', quantos: 1, usuarios: [ids.bia] }],
    });
    expect((await pedir('bia', 'POST', `/mensagens/${m}/reacoes`, { emoji: ':festa_1:' })).json().acao).toBe(
      'added',
    );
    const varias = await Promise.all(
      Array.from({ length: 20 }, () => pedir('ana', 'POST', `/mensagens/${m}/reacoes`, { emoji: '🎉' })),
    );
    expect(varias.map((x) => x.statusCode).filter((c) => c !== 200)).toEqual([]);
    const [c] = await uma<{ reaction_count: number; n: number }>(
      sql`SELECT reaction_count, (SELECT COUNT(*) FROM chat_message_reactions WHERE message_id = ${m}) AS n FROM chat_messages WHERE id = ${m}`,
    );
    expect(Number(c!.reaction_count)).toBe(Number(c!.n));
    expect((await pedir('caio', 'POST', `/mensagens/${m}/reacoes`, { emoji: '👍' })).statusCode).toBe(404);
  });

  it('fixar: só moderação, membro, limite do canal', async () => {
    const c = await criarCanal(db(), {
      nome: `${P}fixa`,
      maxFixadas: 1,
      membros: [
        [ids.mod, 'member'],
        [ids.ana, 'member'],
      ],
    });
    const a = await criarMensagem(db(), { canal: c, autor: ids.ana, conteudo: 'a' });
    const b = await criarMensagem(db(), { canal: c, autor: ids.ana, conteudo: 'b' });
    const negado = await pedir('ana', 'POST', `/mensagens/${a}/fixar`);
    expect(negado.json().mensagem).toBe('Sem permissão para fixar mensagens (requer moderação do chat).');
    expect((await pedir('mod', 'POST', `/mensagens/${a}/fixar`)).json()).toEqual({
      fixada: true,
      id: a,
      fixadas: 1,
    });
    expect((await pedir('mod', 'POST', `/mensagens/${b}/fixar`)).json().mensagem).toBe(
      'Limite de 1 mensagens fixadas atingido neste canal.',
    );
    expect((await pedir('ana', 'GET', `/canais/${c}/fixadas`)).json().mensagens[0]).toMatchObject({
      id: a,
      fixadaPorNome: 'Pessoa mod',
    });
    expect((await pedir('mod', 'POST', `/mensagens/${a}/fixar`)).json().fixada).toBe(false);
  });

  it('thread e anteriores: só membros; anteriores paginam por 50', async () => {
    const c = await criarCanal(db(), { nome: `${P}muitas`, membros: [[ids.ana, 'member']] });
    for (let i = 0; i < 55; i++) await criarMensagem(db(), { canal: c, autor: ids.ana, conteudo: `m${i}` });
    const aberto = await pedir('ana', 'GET', `/canais/${c}`);
    expect(aberto.json().mensagens).toHaveLength(50);
    expect(aberto.json().temMais).toBe(true);
    const primeira = aberto.json().mensagens[0].id as number;
    const ant = await pedir('ana', 'GET', `/canais/${c}/mensagens/anteriores?antes=${primeira}`);
    expect(ant.json().mensagens).toHaveLength(5);
    expect(ant.json().temMais).toBe(false);
    expect((await pedir('bia', 'GET', `/mensagens/${primeira}/thread`)).statusCode).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Menções e avisos
// ---------------------------------------------------------------------------

describe('menções e avisos (CH25, CH26, XC1, XC7, XC18)', () => {
  it('XC1: homônimos no canal não avisam ninguém sem o id escolhido; com o id, a pessoa certa', async () => {
    const c = await criarCanal(db(), {
      nome: `${P}homonimos`,
      membros: [
        [ids.ana, 'member'],
        [ids.h1, 'member'],
        [ids.h2, 'member'],
      ],
    });
    const r1 = await pedir('ana', 'POST', `/canais/${c}/mensagens`, {
      conteudo: 'oi @Homonimo.Ficticio tudo bem?',
    });
    const m1 = r1.json().mensagem.id as number;
    expect(await uma(sql`SELECT id FROM chat_mentions WHERE message_id = ${m1}`)).toHaveLength(0);
    const r2 = await pedir('ana', 'POST', `/canais/${c}/mensagens`, {
      conteudo: 'oi @Homonimo.Ficticio',
      mencoes: [ids.h2],
    });
    const m2 = r2.json().mensagem.id as number;
    expect(await uma(sql`SELECT user_id, type FROM chat_mentions WHERE message_id = ${m2}`)).toEqual([
      { user_id: ids.h2, type: 'user' },
    ]);
    const [n] = await uma<{ user_id: number; title: string; message: string }>(
      sql`SELECT user_id, title, message FROM notifications WHERE type = 'mention' AND link LIKE ${`%#msg-${m2}`}`,
    );
    expect(n).toEqual({
      user_id: ids.h2,
      title: `Ana Ficticia Chat mencionou você em #${P}homonimos`,
      message: null, // seg1-01: sem o trecho da mensagem
    });
    // o login vence o nome, e quem não é membro não é avisado
    const r3 = await pedir('ana', 'POST', `/canais/${c}/mensagens`, { conteudo: `@${P}h1 e @${P}bia` });
    expect(
      await uma(sql`SELECT user_id FROM chat_mentions WHERE message_id = ${r3.json().mensagem.id as number}`),
    ).toEqual([{ user_id: ids.h1 }]);
  });

  it('@todos avisa todos os membros ativos; @aqui só os online (Redis); ninguém duas vezes', async () => {
    const c = await criarCanal(db(), {
      nome: `${P}coletivas`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
        [ids.caio, 'member'],
      ],
    });
    await pedir('bia', 'GET', '/pulso'); // bia fica online
    await pedir('caio', 'PUT', '/status', { status: 'offline' });
    const r = await pedir('ana', 'POST', `/canais/${c}/mensagens`, {
      conteudo: '@aqui @todos @Bia.Ficticia.Chat',
    });
    const m = r.json().mensagem.id as number;
    expect(
      await uma(sql`SELECT user_id, type FROM chat_mentions WHERE message_id = ${m} ORDER BY id`),
    ).toEqual([
      { user_id: null, type: 'here' },
      { user_id: null, type: 'channel' },
    ]);
    const avisos = await uma<{ user_id: number; title: string }>(
      sql`SELECT user_id, title FROM notifications WHERE link LIKE ${`%#msg-${m}`} ORDER BY id`,
    );
    expect(avisos).toEqual([
      { user_id: ids.bia, title: `Ana Ficticia Chat mencionou @aqui em #${P}coletivas` },
      { user_id: ids.caio, title: `Ana Ficticia Chat mencionou @todos em #${P}coletivas` },
    ]);
  });

  it('XC18: menção numa conversa direta grava a menção e avisa só com o dm', async () => {
    const dm = await criarCanal(db(), {
      nome: `${P}dm-mencao`,
      tipo: 'direct',
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    const r = await pedir('ana', 'POST', `/canais/${dm}/mensagens`, {
      conteudo: `@Bia.Ficticia.Chat ${MARCA}`,
    });
    const m = r.json().mensagem.id as number;
    expect(await uma(sql`SELECT user_id FROM chat_mentions WHERE message_id = ${m}`)).toEqual([
      { user_id: ids.bia },
    ]);
    const avisos = await uma<{ type: string; title: string; link: string }>(
      sql`SELECT type, title, link FROM notifications WHERE user_id = ${ids.bia} AND link = ${`index.php?m=chat&page=chat&channel_id=${dm}`}`,
    );
    expect(avisos).toEqual([
      {
        type: 'dm',
        title: 'Ana Ficticia Chat enviou uma mensagem',
        link: `index.php?m=chat&page=chat&channel_id=${dm}`,
      },
    ]);
  });

  it('XC7: canal com nome de 200 caracteres não derruba o envio (título cortado em 190)', async () => {
    const nome = `${P}${'n'.repeat(190)}`;
    const c = await criarCanal(db(), {
      nome,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    const raiz = await criarMensagem(db(), { canal: c, autor: ids.bia, conteudo: 'raiz' });
    const r = await pedir('ana', 'POST', `/canais/${c}/mensagens`, { conteudo: 'resposta', respostaA: raiz });
    expect(r.statusCode).toBe(200);
    const [n] = await uma<{ title: string }>(
      sql`SELECT title FROM notifications WHERE user_id = ${ids.bia} AND type = 'thread' ORDER BY id DESC LIMIT 1`,
    );
    expect(n!.title.length).toBe(190);
    expect(n!.title.endsWith('…')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Presença e digitando
// ---------------------------------------------------------------------------

describe('presença, status e digitando no Redis (XC8)', () => {
  it('"Não perturbe" sobrevive; offline só apaga a presença; pulso mostra o interlocutor', async () => {
    expect((await pedir('ana', 'PUT', '/status', { status: 'invisivel' })).statusCode).toBe(422);
    await pedir('ana', 'PUT', '/status', { status: 'dnd' });
    expect((await pedir('ana', 'GET', '/status')).json().status).toBe('dnd');
    const [p] = await uma<{ status: string }>(
      sql`SELECT status FROM chat_presence WHERE user_id = ${ids.ana}`,
    );
    expect(p!.status).toBe('dnd');
    const dm = await criarCanal(db(), {
      nome: `${P}dm-pres`,
      tipo: 'direct',
      membros: [
        [ids.ana, 'member'],
        [ids.caio, 'member'],
      ],
    });
    expect((await pedir('caio', 'GET', '/pulso')).json().presenca[String(ids.ana)]).toBe('dnd');
    await pedir('ana', 'PUT', '/status', { status: 'offline' });
    expect((await pedir('caio', 'GET', '/pulso')).json().presenca[String(ids.ana)]).toBe('offline');
    expect((await pedir('ana', 'GET', '/status')).json().status).toBe('dnd');
    await pedir('ana', 'GET', '/pulso');
    expect((await pedir('caio', 'GET', '/pulso')).json().presenca[String(ids.ana)]).toBe('dnd');
    expect((await pedir('caio', 'GET', '/pulso')).json().naoLidas).toHaveProperty(String(dm));
  });

  it('CH31: chat_presence.last_seen_at gravado no máximo uma vez por minuto (a trava chat:visto)', async () => {
    const c = await criarCanal(db(), { nome: `${P}visto`, membros: [[ids.bia, 'member']] });
    const visto = async () =>
      (
        await uma<{ v: string | null }>(
          sql`SELECT DATE_FORMAT(last_seen_at, '%Y-%m-%d %H:%i:%s') AS v FROM chat_presence WHERE user_id = ${ids.bia}`,
        )
      )[0]?.v ?? null;
    // Como se a Bia não abrisse o chat havia mais de um minuto.
    await amb.deps.redis.del(`chat:visto:${ids.bia}`);
    await db().execute(sql`DELETE FROM chat_presence WHERE user_id = ${ids.bia}`);
    await pedir('bia', 'GET', `/canais/${c}/mensagens?depois=0`);
    expect(await visto()).not.toBeNull();
    // Dentro do mesmo minuto, nem o polling nem o pulso regravam (User::updateLastSeen).
    await db().execute(
      sql`UPDATE chat_presence SET last_seen_at = '2020-01-01 00:00:00' WHERE user_id = ${ids.bia}`,
    );
    await pedir('bia', 'GET', `/canais/${c}/mensagens?depois=0`);
    await pedir('bia', 'GET', '/pulso');
    expect(await visto()).toBe('2020-01-01 00:00:00');
    // Passado o minuto (a trava venceu), o próximo pedido regrava.
    await amb.deps.redis.del(`chat:visto:${ids.bia}`);
    await pedir('bia', 'GET', '/pulso');
    expect(await visto()).not.toBe('2020-01-01 00:00:00');
  });

  it('digitando aparece para os outros, some ao parar e não vale para quem não é membro', async () => {
    const c = await criarCanal(db(), {
      nome: `${P}digita`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    await pedir('ana', 'POST', `/canais/${c}/digitando`, { digitando: true });
    await pedir('caio', 'POST', `/canais/${c}/digitando`, { digitando: true });
    const r = await pedir('bia', 'GET', `/canais/${c}/mensagens?depois=0`);
    expect(r.json().digitando).toEqual([{ usuarioId: ids.ana, nome: 'Ana Ficticia Chat' }]);
    expect((await pedir('ana', 'GET', `/canais/${c}/mensagens?depois=0`)).json().digitando).toEqual([]);
    await pedir('ana', 'POST', `/canais/${c}/digitando`, { digitando: false });
    expect((await pedir('bia', 'GET', `/canais/${c}/mensagens?depois=0`)).json().digitando).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Anexos
// ---------------------------------------------------------------------------

describe('anexos (CH28, CH29, D4)', () => {
  it('envio com anexo, download só para membros, exclusão apaga arquivo e linha', async () => {
    const c = await criarCanal(db(), {
      nome: `${P}anexos`,
      membros: [
        [ids.ana, 'member'],
        [ids.bia, 'member'],
      ],
    });
    const corpo = multipart(
      { conteudo: '' },
      { anexo: { nome: 'foto.png', tipo: 'image/png', bytes: PNG_1PX } },
    );
    const r = await amb.app.inject({
      method: 'POST',
      url: `${C}/canais/${c}/mensagens/anexo`,
      cookies: { unificar_sessao: s.ana.cookie },
      headers: { ...corpo.headers, 'x-csrf-token': s.ana.csrf },
      payload: corpo.payload,
    });
    expect(r.statusCode).toBe(200);
    const msg = r.json().mensagem;
    expect(msg.tipo).toBe('file');
    expect(msg.anexos[0]).toMatchObject({ nome: 'foto.png', tipo: 'image/png', imagem: true });
    const anexo = msg.anexos[0].id as number;
    const [linha] = await uma<{ file_path: string }>(
      sql`SELECT file_path FROM chat_message_attachments WHERE id = ${anexo}`,
    );
    expect(linha!.file_path).toMatch(/^uploads\/chat\/attachments\/[0-9a-f]{32}\.png$/);
    const arquivo = join(uploads, linha!.file_path.slice('uploads/'.length));
    expect(existsSync(arquivo)).toBe(true);
    const baixado = await pedir('bia', 'GET', `/anexos/${anexo}`);
    expect(baixado.statusCode).toBe(200);
    expect(baixado.headers['content-type']).toBe('image/png');
    expect(String(baixado.headers['content-disposition'])).toMatch(/^inline;/);
    expect(baixado.headers['x-content-type-options']).toBe('nosniff');
    expect((await pedir('caio', 'GET', `/anexos/${anexo}`)).statusCode).toBe(403);
    expect((await pedir('ana', 'DELETE', `/mensagens/${msg.id as number}`)).statusCode).toBe(200);
    expect(existsSync(arquivo)).toBe(false);
    expect(await uma(sql`SELECT id FROM chat_message_attachments WHERE id = ${anexo}`)).toHaveLength(0);
    expect((await pedir('bia', 'GET', `/anexos/${anexo}`)).statusCode).toBe(404);
  });

  it('tipo recusado, extensão trocada e pedido grande demais', async () => {
    const c = await criarCanal(db(), { nome: `${P}anexos2`, membros: [[ids.ana, 'member']] });
    const enviar = (nome: string, tipo: string, bytes: Buffer, extra: Record<string, string> = {}) => {
      const corpo = multipart({ conteudo: 'x' }, { anexo: { nome, tipo, bytes } });
      return amb.app.inject({
        method: 'POST',
        url: `${C}/canais/${c}/mensagens/anexo`,
        cookies: { unificar_sessao: s.ana.cookie },
        headers: { ...corpo.headers, 'x-csrf-token': s.ana.csrf, ...extra },
        payload: corpo.payload,
      });
    };
    expect(
      (await enviar('x.exe', 'application/octet-stream', Buffer.from('MZ\x90\x00binario'))).json().mensagem,
    ).toBe('Tipo de arquivo não permitido.');
    expect((await enviar('foto.pdf', 'image/png', PNG_1PX)).json().mensagem).toBe(
      'A extensão do arquivo não corresponde ao seu conteúdo.',
    );
    // acima do teto do arquivo: o parser descarta (o UPLOAD_ERR do PHP) e a recusa diz o teto
    const grande = await enviar('a.txt', 'text/plain', Buffer.alloc(10 * 1024 * 1024 + 10, 0x61));
    expect(grande.statusCode).toBe(422);
    expect(grande.json().mensagem).toBe('Arquivo muito grande (máximo 10 MB).');
    // acima do teto do pedido: 413 antes de ler o corpo
    const pedido = await enviar('a.txt', 'text/plain', Buffer.alloc(12 * 1024 * 1024, 0x61));
    expect(pedido.statusCode).toBe(413);
    expect(readdirSync(join(uploads, 'chat', 'attachments')).filter((n) => n.startsWith('.envio-'))).toEqual(
      [],
    );
  });
});

// ---------------------------------------------------------------------------
// Busca, pessoas, emojis e configuração
// ---------------------------------------------------------------------------

describe('busca, pessoas e configuração (CH35–CH40)', () => {
  it('busca: só canais de que participa, sem sistema, LIKE escapado; rápida exige 2', async () => {
    const meu = await criarCanal(db(), { nome: `${P}busca`, membros: [[ids.ana, 'member']] });
    const alheio = await criarCanal(db(), {
      nome: `${P}alheio`,
      tipo: 'private',
      membros: [[ids.bia, 'member']],
    });
    await criarMensagem(db(), { canal: meu, autor: ids.ana, conteudo: 'agulha100% aqui' });
    await criarMensagem(db(), { canal: alheio, autor: ids.bia, conteudo: 'agulha100% lá' });
    await criarMensagem(db(), { canal: meu, autor: null, conteudo: 'agulha100% sistema', tipo: 'system' });
    const r = await pedir('ana', 'GET', `/busca?q=${encodeURIComponent('agulha100%')}`);
    expect(r.json().mensagens.map((m: { conteudo: string }) => m.conteudo)).toEqual(['agulha100% aqui']);
    // o "_" do termo é literal (LIKE escapado): sem o escape, casaria com "agulha100"
    expect((await pedir('ana', 'GET', '/busca?q=agulha_00')).json().mensagens.length).toBe(0);
    expect((await pedir('ana', 'GET', '/busca?q=a&rapida=1')).json()).toEqual({
      mensagens: [],
      pessoas: [],
      canais: [],
    });
    const pessoas = await pedir('ana', 'GET', `/usuarios?q=${P}bia`);
    expect(pessoas.json().pessoas).toEqual([
      expect.objectContaining({ id: ids.bia, nome: 'Bia Ficticia Chat' }),
    ]);
    expect(pessoas.json().pessoas[0]).not.toHaveProperty('email');
  });

  it('categorias: salvar substitui os canais (só não diretos), excluir zera, auditoria', async () => {
    const c1 = await criarCanal(db(), { nome: `${P}cat1` });
    const dm = await criarCanal(db(), { nome: `${P}catdm`, tipo: 'direct' });
    expect(
      (await pedir('mod', 'POST', '/configuracao/categorias', { nome: '', ordem: 1 })).json().mensagem,
    ).toBe('O nome da categoria é obrigatório.');
    const r = await pedir('mod', 'POST', '/configuracao/categorias', {
      nome: `${P}Setores`,
      ordem: -5,
      canais: [c1, dm],
    });
    const cat = r.json().id as number;
    const canais = await uma<{ id: number; category_id: number | null }>(
      sql`SELECT id, category_id FROM chat_channels WHERE id IN (${c1}, ${dm}) ORDER BY id`,
    );
    expect(canais).toEqual([
      { id: c1, category_id: cat },
      { id: dm, category_id: null },
    ]);
    expect(
      (await pedir('mod', 'PUT', '/configuracao/categorias/999999999', { nome: 'x', ordem: 0 })).json()
        .mensagem,
    ).toBe('Categoria não encontrada.');
    await pedir('mod', 'DELETE', `/configuracao/categorias/${cat}`);
    expect(
      (
        await uma<{ category_id: number | null }>(sql`SELECT category_id FROM chat_channels WHERE id = ${c1}`)
      )[0]!.category_id,
    ).toBeNull();
    const aud = await uma<{ action: string; details: string | null }>(
      sql`SELECT action, details FROM audit_log WHERE entity = 'channel_category' AND entity_id = ${String(cat)} ORDER BY id`,
    );
    expect(aud).toEqual([
      {
        action: 'create_category',
        details: `{"old":null,"new":{"name":"${P}Setores","order_num":0,"channels":[${c1},${dm}]}}`,
      },
      { action: 'delete_category', details: null },
    ]);
  });

  it('emojis: nome normalizado, imagem até 256 KiB, repetido recusado, exclusão apaga o arquivo', async () => {
    const enviar = (nome: string, bytes: Buffer, arquivo = 'e.png') => {
      const corpo = multipart({ nome }, { imagem: { nome: arquivo, tipo: 'image/png', bytes } });
      return amb.app.inject({
        method: 'POST',
        url: `${C}/configuracao/emojis`,
        cookies: { unificar_sessao: s.mod.cookie },
        headers: { ...corpo.headers, 'x-csrf-token': s.mod.csrf },
        payload: corpo.payload,
      });
    };
    const nome = `${P}Festa Boa!`;
    const r = await enviar(`:${nome}:`, PNG_1PX);
    expect(r.json().mensagem).toBe('Emoji :chat10r_festa_boa: adicionado.');
    expect((await enviar(nome, PNG_1PX)).json().mensagem).toBe(
      'Já existe um emoji com o nome :chat10r_festa_boa:.',
    );
    expect((await enviar('::', PNG_1PX)).json().mensagem).toBe(
      'Informe o nome do emoji (letras minúsculas, números e "_").',
    );
    const grande = await enviar(`${P}grande`, Buffer.concat([PNG_1PX, Buffer.alloc(300 * 1024)]));
    expect(grande.statusCode).toBe(422);
    expect(grande.json().mensagem).toBe('Arquivo muito grande (máximo 256 KB).');
    const pedido = await enviar(`${P}grande`, Buffer.concat([PNG_1PX, Buffer.alloc(400 * 1024)]));
    expect(pedido.statusCode).toBe(413);
    const lista = await pedir('ana', 'GET', '/emojis');
    const emoji = (lista.json().emojis as { nome: string; url: string }[]).find(
      (e) => e.nome === 'chat10r_festa_boa',
    )!;
    expect(emoji.url).toMatch(/^\/uploads\/chat\/emojis\/[0-9a-f]{32}\.png$/);
    const arquivo = join(uploads, emoji.url.slice('/uploads/'.length));
    expect(existsSync(arquivo)).toBe(true);
    // Servido pelo Nginx direto do disco: legível por "outros" (o www-data),
    // também com a pasta do Node no modo sem PHP (etapa 11, virada.md V14).
    expect(statSync(arquivo).mode & 0o777).toBe(0o644);
    const [row] = await uma<{ id: number }>(
      sql`SELECT id FROM chat_custom_emojis WHERE name = 'chat10r_festa_boa'`,
    );
    await pedir('mod', 'DELETE', `/configuracao/emojis/${row!.id}`);
    expect(existsSync(arquivo)).toBe(false);
  });

  it('CHAT2: emojis migrados em avatars/ aparecem e saem com o arquivo; caminho fora das pastas de emoji não', async () => {
    mkdirSync(join(uploads, 'chat', 'avatars'), { recursive: true });
    mkdirSync(join(uploads, 'chat', 'attachments'), { recursive: true });
    const legado = join(uploads, 'chat', 'avatars', 'legado_chat10r.png');
    const fora = join(uploads, 'chat', 'attachments', 'fora_chat10r.png');
    writeFileSync(legado, PNG_1PX);
    writeFileSync(fora, PNG_1PX);
    await db().execute(sql`INSERT INTO chat_custom_emojis (name, image_path, created_by, created_at) VALUES
      ('chat10r_legado', 'uploads/chat/avatars/legado_chat10r.png', ${ids.mod}, NOW()),
      ('chat10r_fora', 'uploads/chat/attachments/fora_chat10r.png', ${ids.mod}, NOW())`);
    const emojis = (await pedir('ana', 'GET', '/emojis')).json().emojis as {
      nome: string;
      url: string | null;
    }[];
    expect(emojis.find((e) => e.nome === 'chat10r_legado')?.url).toMatch(
      /\/uploads\/chat\/avatars\/legado_chat10r\.png$/,
    );
    // O caminho de anexo nunca vira endereço público de emoji.
    expect(emojis.find((e) => e.nome === 'chat10r_fora')?.url).toBeNull();
    const ids2 = await uma<{ id: number; name: string }>(
      sql`SELECT id, name FROM chat_custom_emojis WHERE name IN ('chat10r_legado', 'chat10r_fora')`,
    );
    for (const e of ids2) {
      expect((await pedir('mod', 'DELETE', `/configuracao/emojis/${e.id}`)).statusCode).toBe(200);
    }
    expect(existsSync(legado)).toBe(false);
    // A linha sai, mas o arquivo fora das pastas de emoji (um anexo) fica.
    expect(existsSync(fora)).toBe(true);
    expect(
      await uma(sql`SELECT id FROM chat_custom_emojis WHERE name IN ('chat10r_legado', 'chat10r_fora')`),
    ).toEqual([]);
  });

  it('janela de exclusão: grava em settings com teto e piso; auditoria com os dois valores', async () => {
    await pedir('mod', 'PUT', '/configuracao/mensagens', { janelaSegundos: 999_999, excecaoModerador: true });
    expect((await pedir('mod', 'GET', '/configuracao/mensagens')).json()).toEqual({
      janelaSegundos: 86_400,
      excecaoModerador: true,
    });
    const [a] = await uma<{ details: string }>(
      sql`SELECT details FROM audit_log WHERE action = 'chat_settings_saved' AND user_id = ${ids.mod} ORDER BY id DESC LIMIT 1`,
    );
    expect(a!.details).toBe('{"old":null,"new":{"delete_window_seconds":86400,"moderator_bypass":"1"}}');
  });
});

describe('LGPD (§7.2)', () => {
  it('nenhum texto de mensagem nem e-mail no log da API', () => {
    const tudo = logs.join('');
    expect(tudo.length).toBeGreaterThan(0);
    expect(tudo).not.toContain(MARCA);
    expect(tudo).not.toContain('@example.com');
    expect(tudo).not.toContain('Ficticia Chat');
  });
});
