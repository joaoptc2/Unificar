/**
 * Integração do Assistente (docs/porte-meu-espaco.md §7.3, MS111–MS140):
 * servidor falso local da API de mensagens (injetado só pelo teste, MS140),
 * lista de modelos FICTÍCIA na configuração (DMS6), dois usuários e o
 * administrador global. Confere: desligado por padrão (404), a matriz de
 * permissões e o CSRF, a prévia assinada (o que sai é exatamente o que foi
 * mostrado — XMS9), o corte de 24 000 caracteres (XMS10), as marcas e a
 * confirmação (MS118), método, caminho, cabeçalhos e corpo da chamada
 * (XMS18), os erros com os textos do PHP (MS121) e ia_uso só com a
 * categoria (XMS11), a corrida de 20 chamadas com saldo para 3 (XMS13), a
 * administração (MS133–MS138), o menu que consulta a configuração (MS112) e
 * nenhum texto, resposta ou chave no log.
 */
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { Meu } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { criarModuloMeu, filtroDoMenuDoMeu } from '../../src/modulos/meu/modulo';
import { traduzirErro } from '../../src/nucleo/assistente/cliente';
import { estadoDoAssistente } from '../../src/nucleo/assistente/configuracao';
import { TRAVA_TETO_IA } from '../../src/nucleo/assistente/uso';
import { cifrarSegredo, revelarSegredo } from '../../src/nucleo/email/segredo';
import { modulosDoUsuario } from '../../src/nucleo/modulos';
import { Permissoes } from '../../src/nucleo/permissoes';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { erroDaApi, IaFalsa, mensagemOk } from '../apoio/iaFalsa';
import { definirSettings } from '../apoio/nucleo';
import { Nucleo } from '@unificar/shared';

const P = 'meu8a_';
const SENHA = 'Senha@Ficticia1';
const APP_KEY = 'chave-de-teste-do-app-ficticia-assistente';
const CHAVE_API = 'chave-api-ficticia-0123456789';
const MARCA_TEXTO = 'MARCADOR-DO-TEXTO-SIGILOSO-4471';
const MARCA_RESPOSTA = 'MARCADOR-DA-RESPOSTA-8812';
const M = Meu.MENSAGENS_MEU;
const N = Meu.NOVAS_MENSAGENS_MEU;
const E = Meu.ERROS_ASSISTENTE;
const MODELOS = [
  { id: 'modelo-teste-a', rotulo: 'Modelo de teste A', entrada: 1000, saida: 600 },
  { id: 'modelo-teste-b', rotulo: 'Modelo de teste B', entrada: 100, saida: 500 },
];

let amb: AmbienteTeste;
let falsa: IaFalsa;
const logs: string[] = [];
const ids = { ana: 0, bia: 0, adm: 0, sem: 0 };
const s = {} as Record<'ana' | 'bia' | 'adm' | 'sem', Sessao>;
let agora = Date.now();

type Metodo = 'GET' | 'POST' | 'PUT';
async function pedir(quem: Sessao | null, metodo: Metodo, url: string, payload?: unknown, semCsrf = false) {
  const base = quem ? comSessao(quem) : { headers: {} as Record<string, string>, cookies: {} };
  const headers: Record<string, string> = { ...base.headers };
  if (semCsrf) delete headers['x-csrf-token'];
  return amb.app.inject({
    method: metodo,
    url: `${API}${url}`,
    cookies: base.cookies,
    headers,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
}

async function q<T>(texto: ReturnType<typeof sql>): Promise<T[]> {
  return (await amb.deps.banco.db.execute(texto))[0] as unknown as T[];
}

interface LinhaUso {
  id: number;
  user_id: number | null;
  funcao: string;
  modelo: string;
  tokens_in: number;
  tokens_out: number;
  milicentavos: number;
  chars_enviados: number;
  ok: number;
  erro: string | null;
}

async function usosDe(userId: number): Promise<LinhaUso[]> {
  return q<LinhaUso>(sql`SELECT * FROM ia_uso WHERE user_id = ${userId} ORDER BY id`);
}

async function ligar(extra: Record<string, string | null> = {}) {
  await definirSettings(amb.deps.banco.db, {
    'ia.ativo': '1',
    'ia.chave': cifrarSegredo(CHAVE_API, APP_KEY),
    'ia.modelos': JSON.stringify(MODELOS),
    'ia.modelo': 'modelo-teste-a',
    'ia.teto_centavos': '0',
    ...extra,
  });
}

async function previa(quem: Sessao, corpo: Record<string, unknown>) {
  return pedir(quem, 'POST', '/meu/assistente/previa', { texto: '', intencao: '', ...corpo });
}

async function enviarComPrevia(quem: Sessao, corpo: Record<string, unknown>, confirmo = false) {
  const p = await previa(quem, corpo);
  expect(p.statusCode, p.body).toBe(200);
  const pv = p.json<Meu.PreviaResposta>();
  return pedir(quem, 'POST', '/meu/assistente/envio', {
    funcao: pv.funcao,
    texto: pv.texto,
    assinatura: pv.assinatura,
    confirmo: confirmo ? '1' : '',
  });
}

beforeAll(async () => {
  falsa = await IaFalsa.iniciar();
  const destino = new Writable({
    write(c, _e, cb) {
      logs.push(String(c));
      cb();
    },
  });
  amb = await montarAmbiente({
    modulos: [
      ...MODULOS.filter((m) => m.slug !== 'meu'),
      criarModuloMeu({ relogio: { agora: () => new Date(agora) } }),
    ],
    logger: { level: 'trace', stream: destino },
    extra: { APP_KEY, IA_MODELOS: '' },
    ia: { baseURL: falsa.baseURL },
  });
  const db = amb.deps.banco.db;
  await db.execute(
    sql`DELETE i FROM ia_uso i JOIN users u ON u.id = i.user_id WHERE u.username LIKE ${`${P}%`}`,
  );
  await db.execute(sql`
    DELETE s FROM meu_solicitacoes s JOIN users u ON u.id = s.remetente_id WHERE u.username LIKE ${`${P}%`}`);
  await limparFixtures(db, P);
  ids.ana = await criarUsuario(db, {
    username: `${P}ana`,
    nome: 'Ana Fictícia',
    email: `${P}ana@example.com`,
    senha: SENHA,
  });
  ids.bia = await criarUsuario(db, {
    username: `${P}bia`,
    nome: 'Bia Pedidora',
    email: `${P}bia@example.com`,
    senha: SENHA,
  });
  ids.adm = await criarUsuario(db, {
    username: `${P}adm`,
    nome: 'Adm Fictício',
    email: `${P}adm@example.com`,
    senha: SENHA,
    admin: true,
  });
  ids.sem = await criarUsuario(db, {
    username: `${P}sem`,
    nome: 'Sem Assistente',
    email: `${P}sem@example.com`,
    senha: SENHA,
  });
  await conceder(db, 'user', ids.sem, 'meu', ['assistente.usar'], false);
  for (const k of ['ana', 'bia', 'adm', 'sem'] as const)
    s[k] = (await entrar(amb.app, `${P}${k}`, SENHA)).sessao!;
  await definirSettings(db, {
    'ia.ativo': null,
    'ia.chave': null,
    'ia.modelos': null,
    'ia.modelo': null,
    'ia.teto_centavos': null,
  });
}, 60_000);

beforeEach(() => {
  agora = Date.now();
  falsa.programa = () => ({ corpo: mensagemOk('- tarefa um\n- tarefa dois') });
});

afterAll(async () => {
  const db = amb.deps.banco.db;
  await definirSettings(db, {
    'ia.ativo': null,
    'ia.chave': null,
    'ia.modelos': null,
    'ia.modelo': null,
    'ia.teto_centavos': null,
  });
  await db.execute(
    sql`DELETE i FROM ia_uso i JOIN users u ON u.id = i.user_id WHERE u.username LIKE ${`${P}%`}`,
  );
  await db.execute(sql`
    DELETE s FROM meu_solicitacoes s JOIN users u ON u.id = s.remetente_id WHERE u.username LIKE ${`${P}%`}`);
  await limparFixtures(db, P);
  await amb.encerrar();
  await falsa.parar();
});

describe('desligado por padrão e indisponível sem lista (MS111, MS139, DMS6)', () => {
  it('sem ia.ativo: 404 com o texto do PHP nas três rotas; nenhuma chamada sai', async () => {
    const antes = falsa.pedidos.length;
    for (const [m, u, c] of [
      ['GET', '/meu/assistente', undefined],
      ['POST', '/meu/assistente/previa', { funcao: 'organizar', texto: 'x', intencao: '' }],
      ['POST', '/meu/assistente/envio', { funcao: 'organizar', texto: 'x', assinatura: '1.a', confirmo: '' }],
    ] as const) {
      const r = await pedir(s.ana, m, u, c);
      expect(r.statusCode, u).toBe(404);
      expect(r.json(), u).toMatchObject({ mensagem: M.assistenteDesligado });
    }
    expect(falsa.pedidos.length).toBe(antes);
  });

  it('ligado e com chave, mas sem lista de modelos: indisponível; IA_MODELOS do ambiente serve de reserva', async () => {
    await ligar({ 'ia.modelos': null });
    expect((await pedir(s.ana, 'GET', '/meu/assistente')).statusCode).toBe(404);
    const conf = (await pedir(s.adm, 'GET', '/admin/assistente')).json();
    expect(conf).toMatchObject({
      origemModelos: 'nenhuma',
      modelos: [],
      modelo: null,
      ativo: true,
      temChave: true,
    });
    const doAmbiente = await estadoDoAssistente(amb.deps.banco.db, {
      APP_KEY,
      IA_MODELOS: JSON.stringify(MODELOS),
    });
    expect(doAmbiente).toMatchObject({ ligado: true, origemModelos: 'ambiente' });
    expect(doAmbiente.modelo?.id).toBe('modelo-teste-a');
    const invalida = await estadoDoAssistente(amb.deps.banco.db, { APP_KEY, IA_MODELOS: '[{"id":"x"}]' });
    expect(invalida).toMatchObject({ ligado: false, origemModelos: 'nenhuma' });
  });

  it('chave gravada com outra APP_KEY: ilegível = sem chave = desligado (MS132)', async () => {
    await ligar({ 'ia.chave': cifrarSegredo(CHAVE_API, 'outra-chave-do-app') });
    expect((await pedir(s.ana, 'GET', '/meu/assistente')).statusCode).toBe(404);
    expect((await pedir(s.adm, 'GET', '/admin/assistente')).json()).toMatchObject({
      temChave: false,
      chaveIlegivel: true,
    });
  });

  it('modelo gravado fora da lista vira o primeiro da lista (XMS12)', async () => {
    await ligar({ 'ia.modelo': 'modelo-que-nao-existe' });
    const e = await estadoDoAssistente(amb.deps.banco.db, { APP_KEY, IA_MODELOS: '' });
    expect(e.modelo?.id).toBe('modelo-teste-a');
  });
});

describe('permissões, CSRF e duas pessoas', () => {
  beforeAll(async () => ligar());

  it('sem assistente.usar: 403; sem sessão: 401; admin global usa como qualquer pessoa', async () => {
    expect((await pedir(s.sem, 'GET', '/meu/assistente')).statusCode).toBe(403);
    expect((await previa(s.sem, { funcao: 'organizar', texto: 'a' })).statusCode).toBe(403);
    expect(
      (
        await pedir(s.sem, 'POST', '/meu/assistente/envio', {
          funcao: 'organizar',
          texto: 'a',
          assinatura: 'x',
          confirmo: '',
        })
      ).statusCode,
    ).toBe(403);
    expect((await pedir(null, 'GET', '/meu/assistente')).statusCode).toBe(401);
    expect((await pedir(s.adm, 'GET', '/meu/assistente')).statusCode).toBe(200);
  });

  it('sem o token CSRF: 403 na prévia e no envio, nada sai', async () => {
    const antes = falsa.pedidos.length;
    expect(
      (
        await pedir(
          s.ana,
          'POST',
          '/meu/assistente/previa',
          { funcao: 'organizar', texto: 'a', intencao: '' },
          true,
        )
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await pedir(
          s.ana,
          'POST',
          '/meu/assistente/envio',
          { funcao: 'organizar', texto: 'a', assinatura: 'x', confirmo: '' },
          true,
        )
      ).statusCode,
    ).toBe(403);
    expect(falsa.pedidos.length).toBe(antes);
  });

  it('a administração é só do administrador global', async () => {
    expect((await pedir(s.ana, 'GET', '/admin/assistente')).statusCode).toBe(403);
    expect((await pedir(s.ana, 'PUT', '/admin/assistente', { ativo: '1' })).statusCode).toBe(403);
    expect((await pedir(s.ana, 'POST', '/admin/assistente/teste')).statusCode).toBe(403);
    expect((await pedir(null, 'GET', '/admin/assistente')).statusCode).toBe(401);
  });

  it('a prévia de uma pessoa não serve para outra (assinatura com o id da pessoa)', async () => {
    const pv = (
      await previa(s.ana, { funcao: 'organizar', texto: 'comprar luvas' })
    ).json<Meu.PreviaResposta>();
    const r = await pedir(s.bia, 'POST', '/meu/assistente/envio', {
      funcao: 'organizar',
      texto: pv.texto,
      assinatura: pv.assinatura,
      confirmo: '',
    });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ mensagem: N.previaVencida });
  });

  it('tela: as três funções do PHP, sem teto o saldo é null; Cache-Control no-store', async () => {
    const r = await pedir(s.ana, 'GET', '/meu/assistente');
    expect(r.headers['cache-control']).toBe('no-store');
    const t = r.json<Meu.AssistenteTela>();
    expect(t.funcoes.map((f) => f.id)).toEqual(['organizar', 'resumir', 'responder']);
    expect(t.funcoes[1]).toMatchObject({
      rotulo: 'Resumir minhas solicitações abertas',
      entrada: 'solicitacoes',
    });
    expect(t).toMatchObject({ saldoCentavos: null, tamanhoMax: 24000 });
  });
});

describe('prévia: o texto exato, o corte e as marcas (MS114–MS119, XMS9, XMS10)', () => {
  beforeAll(async () => ligar());

  it('vazio: os textos do PHP; resumir sem pedidos abertos', async () => {
    expect((await previa(s.ana, { funcao: 'organizar', texto: '   ' })).json()).toMatchObject({
      mensagem: M.escrevaOuCole,
    });
    expect((await previa(s.ana, { funcao: 'resumir' })).json()).toMatchObject({
      mensagem: M.nadaParaResumir,
    });
  });

  it('responder junta a intenção; marcas de CPF, cartão SUS e contexto, na ordem do PHP', async () => {
    const r = (
      await previa(s.ana, { funcao: 'responder', texto: 'Oi, pode ser amanhã?', intencao: 'confirmar' })
    ).json();
    expect(r).toMatchObject({
      texto: 'MENSAGEM RECEBIDA:\nOi, pode ser amanhã?\n\nO QUE RESPONDER:\nconfirmar',
      marcas: [],
      cortado: false,
    });
    const m = (
      await previa(s.ana, { funcao: 'organizar', texto: 'ver 000.000.012-34 e 123456789012345 do Paciente' })
    ).json();
    expect(m.marcas).toEqual([
      Meu.MARCAS_SENSIVEIS.cpf,
      Meu.MARCAS_SENSIVEIS.cns,
      Meu.MARCAS_SENSIVEIS.contexto,
    ]);
  });

  it('resumir: só pedidos recebidos e abertos, sem o nome de quem pediu', async () => {
    const db = amb.deps.banco.db;
    await db.execute(sql`INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, mensagem, prioridade, prazo, situacao)
      VALUES (${ids.bia}, ${ids.ana}, 'Conferir escala', 'detalhe', 'alta', '2026-12-31', 'pendente'),
             (${ids.bia}, ${ids.ana}, 'Pedido encerrado', NULL, 'baixa', NULL, 'concluida'),
             (${ids.ana}, ${ids.bia}, 'Pedido que eu fiz', NULL, 'normal', NULL, 'pendente')`);
    const r = (await previa(s.ana, { funcao: 'resumir', texto: 'ignorado' })).json<Meu.PreviaResposta>();
    expect(r.texto).toBe(
      '- Conferir escala (pedido por um colega, prioridade alta, prazo 31/12/2026, situação pendente)',
    );
    expect(r.texto).not.toContain('Bia');
  });

  it('o que sai é o da prévia, mesmo que os pedidos mudem antes do envio (XMS9)', async () => {
    const pv = (await previa(s.ana, { funcao: 'resumir' })).json<Meu.PreviaResposta>();
    await amb.deps.banco.db
      .execute(sql`INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, prioridade, situacao)
      VALUES (${ids.bia}, ${ids.ana}, 'Novo depois da prévia', 'normal', 'pendente')`);
    const antes = falsa.pedidos.length;
    const r = await pedir(s.ana, 'POST', '/meu/assistente/envio', {
      funcao: 'resumir',
      texto: pv.texto,
      assinatura: pv.assinatura,
      confirmo: '',
    });
    expect(r.statusCode, r.body).toBe(200);
    const enviado = falsa.pedidos[antes]!.corpo as { messages: { content: string }[] };
    expect(enviado.messages[0]!.content).toBe(pv.texto);
    expect(enviado.messages[0]!.content).not.toContain('Novo depois da prévia');
  });

  it('texto trocado ou prévia vencida: 409 e nada sai', async () => {
    const pv = (
      await previa(s.ana, { funcao: 'organizar', texto: 'lista curta' })
    ).json<Meu.PreviaResposta>();
    const antes = falsa.pedidos.length;
    const trocado = await pedir(s.ana, 'POST', '/meu/assistente/envio', {
      funcao: 'organizar',
      texto: 'outra lista',
      assinatura: pv.assinatura,
      confirmo: '',
    });
    expect(trocado.statusCode).toBe(409);
    const outraFuncao = await pedir(s.ana, 'POST', '/meu/assistente/envio', {
      funcao: 'responder',
      texto: pv.texto,
      assinatura: pv.assinatura,
      confirmo: '',
    });
    expect(outraFuncao.statusCode).toBe(409);
    agora += (Meu.VALIDADE_PREVIA_S + 1) * 1000;
    const vencida = await pedir(s.ana, 'POST', '/meu/assistente/envio', {
      funcao: 'organizar',
      texto: pv.texto,
      assinatura: pv.assinatura,
      confirmo: '',
    });
    expect(vencida.statusCode).toBe(409);
    expect(vencida.json()).toMatchObject({ mensagem: N.previaVencida });
    expect(falsa.pedidos.length).toBe(antes);
  });

  it('24 001 caracteres: a prévia corta em 24 000 e avisa; sai exatamente o cortado', async () => {
    const longo = 'a'.repeat(24_000) + 'Z';
    const pv = (await previa(s.ana, { funcao: 'organizar', texto: longo })).json<Meu.PreviaResposta>();
    expect(pv.cortado).toBe(true);
    expect(pv.texto).toHaveLength(24_000);
    expect(pv.texto).not.toContain('Z');
    const antes = falsa.pedidos.length;
    const r = await pedir(s.ana, 'POST', '/meu/assistente/envio', {
      funcao: 'organizar',
      texto: pv.texto,
      assinatura: pv.assinatura,
      confirmo: '',
    });
    expect(r.statusCode).toBe(200);
    expect((falsa.pedidos[antes]!.corpo as { messages: { content: string }[] }).messages[0]!.content).toBe(
      pv.texto,
    );
    const [u] = (await usosDe(ids.ana)).slice(-1);
    expect(u!.chars_enviados).toBe(24_000);
  });

  it('com marca e sem confirmar: para antes de enviar; confirmado: envia e audita só a função e as marcas', async () => {
    const texto = `${MARCA_TEXTO} leito 12`;
    const pv = (await previa(s.ana, { funcao: 'organizar', texto })).json<Meu.PreviaResposta>();
    expect(pv.marcas).toEqual([Meu.MARCAS_SENSIVEIS.contexto]);
    const antes = falsa.pedidos.length;
    const usos = (await usosDe(ids.ana)).length;
    const sem = await pedir(s.ana, 'POST', '/meu/assistente/envio', {
      funcao: 'organizar',
      texto: pv.texto,
      assinatura: pv.assinatura,
      confirmo: '',
    });
    expect(sem.statusCode).toBe(422);
    expect(sem.json()).toMatchObject({ mensagem: N.confirmeMarcas });
    expect(falsa.pedidos.length).toBe(antes);
    expect((await usosDe(ids.ana)).length).toBe(usos);
    const com = await pedir(s.ana, 'POST', '/meu/assistente/envio', {
      funcao: 'organizar',
      texto: pv.texto,
      assinatura: pv.assinatura,
      confirmo: '1',
    });
    expect(com.statusCode, com.body).toBe(200);
    expect(falsa.pedidos.length).toBe(antes + 1);
    const [aud] = await q<{
      entity: string;
      entity_id: string | null;
      details: string;
      module: string | null;
    }>(sql`
      SELECT entity, entity_id, details, module FROM audit_log WHERE user_id = ${ids.ana} AND action = 'ia.envio_com_marca' ORDER BY id DESC LIMIT 1`);
    expect(aud).toMatchObject({ entity: 'ia_uso', entity_id: null });
    expect(JSON.parse(aud!.details)).toEqual({
      funcao: 'organizar',
      marcas: [Meu.MARCAS_SENSIVEIS.contexto],
    });
    expect(aud!.details).not.toContain(MARCA_TEXTO);
  });
});

describe('a chamada: método, caminho, cabeçalhos, corpo e resposta (MS120–MS122, XMS18)', () => {
  beforeAll(async () => ligar());

  it('POST /v1/messages com a chave no Authorization Bearer, o corpo do PHP e nada mais', async () => {
    const antes = falsa.pedidos.length;
    const r = await enviarComPrevia(s.ana, { funcao: 'organizar', texto: 'comprar luvas e máscaras' });
    expect(r.statusCode, r.body).toBe(200);
    const p = falsa.pedidos[antes]!;
    expect(p.metodo).toBe('POST');
    expect(p.caminho).toBe('/v1/messages');
    expect(p.cabecalhos.authorization).toBe(`Bearer ${CHAVE_API}`);
    expect(p.cabecalhos['x-api-key']).toBeUndefined();
    expect(p.cabecalhos['anthropic-version']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(p.cabecalhos['content-type']).toMatch(/^application\/json/);
    expect(p.cabecalhos.traceparent).toBeUndefined();
    expect(p.corpo).toEqual({
      model: 'modelo-teste-a',
      max_tokens: Meu.MAX_TOKENS_FUNCOES,
      system: [{ type: 'text', text: Meu.DEFINICOES_FUNCOES.organizar.sistema }],
      messages: [{ role: 'user', content: 'comprar luvas e máscaras' }],
    });
    expect(r.json()).toEqual({
      resposta: '- tarefa um\n- tarefa dois',
      enviado: 'comprar luvas e máscaras',
      saldoCentavos: null,
    });
  });

  it('só os blocos de texto, concatenados e aparados; o custo do PHP em ia_uso, sem texto', async () => {
    falsa.programa = () => ({
      corpo: mensagemOk(`  ${MARCA_RESPOSTA}\n`, { input_tokens: 10, output_tokens: 5 }, 'end_turn', [
        { type: 'thinking', thinking: '', signature: 'assinatura-ficticia' },
      ]),
    });
    const r = await enviarComPrevia(s.ana, { funcao: 'organizar', texto: MARCA_TEXTO });
    expect(r.json()).toMatchObject({ resposta: MARCA_RESPOSTA });
    const [u] = (await usosDe(ids.ana)).slice(-1);
    expect(u).toMatchObject({
      funcao: 'organizar',
      modelo: 'modelo-teste-a',
      tokens_in: 10,
      tokens_out: 5,
      milicentavos: Meu.custoMilicentavos(MODELOS[0]!, 10, 5),
      chars_enviados: MARCA_TEXTO.length,
      ok: 1,
      erro: null,
    });
  });

  it('resposta vazia: recusa do modelo ou vazia; o uso devolvido entra no custo (MS122, MS127; revisão 2, seg2-02)', async () => {
    const texto = 'x'.repeat(40);
    for (const [stop, msg] of [
      ['refusal', E.recusouResponder],
      ['max_tokens', E.respostaVazia],
    ] as const) {
      falsa.programa = () => ({ corpo: mensagemOk(null, { input_tokens: 7, output_tokens: 3 }, stop) });
      const r = await enviarComPrevia(s.ana, { funcao: 'organizar', texto });
      expect(r.statusCode).toBe(502);
      expect(r.json()).toMatchObject({ mensagem: msg });
      const [u] = (await usosDe(ids.ana)).slice(-1);
      expect(u).toMatchObject({
        ok: 0,
        erro: msg,
        tokens_in: 7,
        tokens_out: 3,
        milicentavos: Meu.custoMilicentavos(MODELOS[0]!, 7, 3),
      });
    }
    // Sem o bloco usage: não se sabe o que foi cobrado, e a reserva do custo máximo fica.
    falsa.programa = () => {
      const { usage: _sem, ...corpo } = mensagemOk(null, undefined, 'refusal') as Record<string, unknown>;
      return { corpo };
    };
    const r = await enviarComPrevia(s.ana, { funcao: 'organizar', texto });
    expect(r.json()).toMatchObject({ mensagem: E.recusouResponder });
    const [u] = (await usosDe(ids.ana)).slice(-1);
    const entrada = Meu.tokensDeEntradaNoMaximo(Meu.DEFINICOES_FUNCOES.organizar.sistema, texto);
    expect(u).toMatchObject({
      ok: 0,
      tokens_in: 0,
      milicentavos: Meu.custoMilicentavos(MODELOS[0]!, entrada, Meu.MAX_TOKENS_FUNCOES),
    });
  });

  it('erros HTTP com os textos do PHP; ia_uso só com a categoria, sem a mensagem da API (MS121, XMS11)', async () => {
    const casos: [number, string, string][] = [
      [401, 'authentication_error', E.chaveRecusada],
      [402, 'billing_error', E.semCredito],
      [404, 'not_found_error', E.modeloInexistente],
      [413, 'request_too_large', E.grandeDemais],
      [429, 'rate_limit_error', E.muitasChamadas],
      [500, 'api_error', E.indisponivel(500)],
      [529, 'overloaded_error', E.indisponivel(529)],
    ];
    for (const [status, tipo, msg] of casos) {
      falsa.programa = () => erroDaApi(status, tipo, `eco ${MARCA_TEXTO}`);
      const r = await enviarComPrevia(s.ana, { funcao: 'organizar', texto: 'algo' });
      expect(r.json(), String(status)).toMatchObject({ mensagem: msg });
      expect((await usosDe(ids.ana)).slice(-1)[0]!.erro, String(status)).toBe(msg);
    }
    falsa.programa = () => erroDaApi(400, 'invalid_request_error', `eco ${MARCA_TEXTO}`);
    const r = await enviarComPrevia(s.ana, { funcao: 'organizar', texto: 'algo' });
    expect(r.json()).toMatchObject({ mensagem: E.recusou(400, `eco ${MARCA_TEXTO}`) });
    const [u] = (await usosDe(ids.ana)).slice(-1);
    expect(u!.erro).toBe(E.recusou(400, ''));
    expect(u!.erro).not.toContain(MARCA_TEXTO);
  });

  it('resposta que não é JSON (com e sem 200) e servidor fora do ar', async () => {
    // seg2-02: com status de erro, a estimativa do PHP; sem saber se houve cobrança, a reserva inteira.
    const estimativa = Meu.custoMilicentavos(MODELOS[0]!, Meu.tokensEstimados('algo'), 0);
    const reserva = Meu.custoMilicentavos(
      MODELOS[0]!,
      Meu.tokensDeEntradaNoMaximo(Meu.DEFINICOES_FUNCOES.organizar.sistema, 'algo'),
      Meu.MAX_TOKENS_FUNCOES,
    );
    const ultimoCusto = async () => (await usosDe(ids.ana)).slice(-1)[0]!.milicentavos;
    falsa.programa = () => ({ status: 502, corpo: '<html>proxy</html>' });
    expect((await enviarComPrevia(s.ana, { funcao: 'organizar', texto: 'algo' })).json()).toMatchObject({
      mensagem: E.naoJson(502),
    });
    expect(await ultimoCusto()).toBe(estimativa);
    falsa.programa = () => ({ status: 200, corpo: '<html>ok</html>' });
    expect((await enviarComPrevia(s.ana, { funcao: 'organizar', texto: 'algo' })).json()).toMatchObject({
      mensagem: E.naoJson(200),
    });
    expect(await ultimoCusto()).toBe(reserva);
    const fora = await IaFalsa.iniciar();
    const url = fora.baseURL;
    await fora.parar();
    amb.deps.ia = { baseURL: url };
    try {
      const r = await enviarComPrevia(s.ana, { funcao: 'organizar', texto: 'algo' });
      expect(r.json()).toMatchObject({ mensagem: E.semRede('falha de rede') });
      expect(await ultimoCusto()).toBe(reserva);
    } finally {
      amb.deps.ia = { baseURL: falsa.baseURL };
    }
  });

  it('tempo esgotado e falha de conexão do SDK viram "sem rede" com motivo fixo', () => {
    expect(traduzirErro(new Anthropic.APIConnectionTimeoutError()).mensagem).toBe(
      E.semRede('tempo esgotado'),
    );
    expect(traduzirErro(new Anthropic.APIConnectionError({ message: `x ${MARCA_TEXTO}` })).categoria).toBe(
      E.semRede('falha de rede'),
    );
  });
});

describe('teto mensal atômico (MS128, MS129, XMS13)', () => {
  beforeAll(async () => ligar());

  async function gastoDoMesAgora(): Promise<number> {
    const [l] = await q<{ t: string }>(sql`SELECT COALESCE(SUM(milicentavos), 0) AS t FROM ia_uso
      WHERE created_at >= DATE_FORMAT(NOW(), '%Y-%m-01 00:00:00')`);
    return Number(l!.t);
  }

  it('saldo na tela: teto − floor(gasto/1000)', async () => {
    const g = await gastoDoMesAgora();
    await definirSettings(amb.deps.banco.db, { 'ia.teto_centavos': String(Math.floor(g / 1000) + 50) });
    expect((await pedir(s.ana, 'GET', '/meu/assistente')).json()).toMatchObject({ saldoCentavos: 50 });
  });

  /** A reserva de uma chamada (carga1-06): entrada pelos bytes do sistema e do texto, saída pelo max_tokens. */
  function reservaDe(funcao: Meu.FuncaoAssistente, texto: string): number {
    const entrada = Meu.tokensDeEntradaNoMaximo(Meu.DEFINICOES_FUNCOES[funcao].sistema, texto);
    return Meu.custoMilicentavos(MODELOS[0]!, entrada, Meu.MAX_TOKENS_FUNCOES);
  }

  it('20 chamadas simultâneas com saldo para 3: só 3 saem, 17 recusadas com o texto do teto', async () => {
    const texto = 'r'.repeat(400);
    const prev = (await previa(s.ana, { funcao: 'organizar', texto })).json<Meu.PreviaResposta>();
    const g = await gastoDoMesAgora();
    // Saldo exato entre 3 e 4 reservas (a reserva passa de 1 centavo, então o arredondamento não dá a 4ª).
    const reserva = reservaDe('organizar', prev.texto);
    expect(reserva).toBeGreaterThan(1000);
    const teto = Math.ceil((g + 3 * reserva) / 1000);
    expect(teto * 1000 - g).toBeLessThan(4 * reserva);
    await definirSettings(amb.deps.banco.db, { 'ia.teto_centavos': String(teto) });
    falsa.programa = () => ({ corpo: mensagemOk('ok'), atraso: 300 });
    const antes = falsa.pedidos.length;
    const usosAntes = (await usosDe(ids.ana)).length;
    const respostas = await Promise.all(
      Array.from({ length: 20 }, () =>
        pedir(s.ana, 'POST', '/meu/assistente/envio', {
          funcao: 'organizar',
          texto: prev.texto,
          assinatura: prev.assinatura,
          confirmo: '',
        }),
      ),
    );
    const codigos = respostas.map((r) => r.statusCode).sort();
    expect(codigos.filter((c) => c === 200)).toHaveLength(3);
    expect(codigos.filter((c) => c === 409)).toHaveLength(17);
    for (const r of respostas.filter((x) => x.statusCode === 409))
      expect(r.json()).toMatchObject({ mensagem: E.teto });
    expect(falsa.pedidos.length - antes).toBe(3);
    const novos = (await usosDe(ids.ana)).slice(usosAntes);
    expect(novos).toHaveLength(20);
    expect(novos.filter((u) => u.ok === 1)).toHaveLength(3);
    expect(novos.filter((u) => u.erro === E.teto && u.milicentavos === 0)).toHaveLength(17);
    expect(novos.some((u) => u.erro === 'Em andamento')).toBe(false);
    expect((await gastoDoMesAgora()) - g).toBe(3 * Meu.custoMilicentavos(MODELOS[0]!, 10, 5));
  }, 60_000);

  it('carga1-06: 20 chamadas simultâneas em CJK com uso alto → o gasto real nunca passa do saldo', async () => {
    // 6 000 caracteres CJK: o ceil(caracteres/4) do PHP estimava 1 500 tokens; o fornecedor conta ~1 por caractere.
    const texto = '語'.repeat(6000);
    const prev = (await previa(s.ana, { funcao: 'organizar', texto })).json<Meu.PreviaResposta>();
    const g = await gastoDoMesAgora();
    // Saldo para duas reservas e meia: a reserva é o teto do que a chamada pode custar.
    const reserva = reservaDe('organizar', prev.texto);
    const teto = Math.ceil((g + 2.5 * reserva) / 1000);
    const saldo = teto * 1000 - g;
    await definirSettings(amb.deps.banco.db, { 'ia.teto_centavos': String(teto) });
    falsa.programa = () => ({
      corpo: mensagemOk('ok', { input_tokens: 6100, output_tokens: Meu.MAX_TOKENS_FUNCOES }),
      atraso: 300,
    });
    const antes = falsa.pedidos.length;
    const respostas = await Promise.all(
      Array.from({ length: 20 }, () =>
        pedir(s.ana, 'POST', '/meu/assistente/envio', {
          funcao: 'organizar',
          texto: prev.texto,
          assinatura: prev.assinatura,
          confirmo: '',
        }),
      ),
    );
    const saiu = respostas.filter((r) => r.statusCode === 200).length;
    expect(saiu).toBe(2);
    expect(respostas.filter((r) => r.statusCode === 409)).toHaveLength(18);
    expect(falsa.pedidos.length - antes).toBe(2);
    const gasto = (await gastoDoMesAgora()) - g;
    expect(gasto).toBe(2 * Meu.custoMilicentavos(MODELOS[0]!, 6100, Meu.MAX_TOKENS_FUNCOES));
    expect(gasto).toBeLessThanOrEqual(saldo);
    await definirSettings(amb.deps.banco.db, { 'ia.teto_centavos': '0' });
  }, 60_000);

  it('seg2-02: 60 envios com recusa (200 sem texto) e uso alto em CJK → o gasto gravado é o real e não passa do saldo', async () => {
    const texto = '漢'.repeat(6000);
    const prev = (await previa(s.ana, { funcao: 'organizar', texto })).json<Meu.PreviaResposta>();
    const g = await gastoDoMesAgora();
    const reserva = reservaDe('organizar', prev.texto);
    const teto = Math.ceil((g + 3.5 * reserva) / 1000);
    const saldo = teto * 1000 - g;
    await definirSettings(amb.deps.banco.db, { 'ia.teto_centavos': String(teto) });
    const uso = { input_tokens: 6100, output_tokens: 20 };
    falsa.programa = () => ({ corpo: mensagemOk(null, uso, 'refusal') });
    const antes = falsa.pedidos.length;
    for (let i = 0; i < 60; i++) {
      await pedir(s.ana, 'POST', '/meu/assistente/envio', {
        funcao: 'organizar',
        texto: prev.texto,
        assinatura: prev.assinatura,
        confirmo: '',
      });
    }
    const chamadas = falsa.pedidos.length - antes;
    const real = chamadas * Meu.custoMilicentavos(MODELOS[0]!, uso.input_tokens, uso.output_tokens);
    const gasto = (await gastoDoMesAgora()) - g;
    // antes: cada recusa gravava ceil(6000/4) tokens de entrada, e as chamadas pagas passavam do teto
    expect(chamadas).toBeGreaterThan(0);
    expect(gasto).toBe(real);
    expect(real).toBeLessThanOrEqual(saldo);
    await definirSettings(amb.deps.banco.db, { 'ia.teto_centavos': '0' });
  }, 60_000);

  it('teto atingido: recusa antes de sair, grava a recusa com custo 0', async () => {
    // Um gasto de 5 centavos no mês (uma chamada anterior) e o teto igual ao gasto: saldo 0.
    await amb.deps.banco.db.execute(sql`INSERT INTO ia_uso (user_id, funcao, modelo, milicentavos, ok)
      VALUES (${ids.ana}, 'organizar', 'modelo-teste-a', 5000, 1)`);
    const g = await gastoDoMesAgora();
    await definirSettings(amb.deps.banco.db, { 'ia.teto_centavos': String(Math.floor(g / 1000)) });
    const antes = falsa.pedidos.length;
    const r = await enviarComPrevia(s.ana, { funcao: 'organizar', texto: 'algo' });
    expect(r.statusCode).toBe(409);
    expect(falsa.pedidos.length).toBe(antes);
    expect((await usosDe(ids.ana)).slice(-1)[0]).toMatchObject({ ok: 0, erro: E.teto, milicentavos: 0 });
  });

  it('sem a trava em 5 s: recusa com o texto do teto (nunca segue sem ela)', async () => {
    const g = await gastoDoMesAgora();
    await definirSettings(amb.deps.banco.db, { 'ia.teto_centavos': String(Math.floor(g / 1000) + 100) });
    const c = await amb.deps.banco.pool.getConnection();
    try {
      await c.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 0)`, [TRAVA_TETO_IA]);
      const antes = falsa.pedidos.length;
      const r = await enviarComPrevia(s.ana, { funcao: 'organizar', texto: 'algo' });
      expect(r.statusCode).toBe(409);
      expect(r.json()).toMatchObject({ mensagem: E.teto });
      expect(falsa.pedidos.length).toBe(antes);
    } finally {
      await c.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [TRAVA_TETO_IA]);
      c.release();
    }
    await definirSettings(amb.deps.banco.db, { 'ia.teto_centavos': '0' });
  }, 30_000);
});

describe('administração (MS133–MS138)', () => {
  beforeAll(async () => ligar());

  it('a configuração volta sem a chave, com a lista, o teto e o uso do mês', async () => {
    const r = await pedir(s.adm, 'GET', '/admin/assistente');
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain(CHAVE_API);
    expect(r.json()).toMatchObject({
      ativo: true,
      temChave: true,
      chaveIlegivel: false,
      modelo: 'modelo-teste-a',
      origemModelos: 'banco',
      tetoCentavos: 0,
    });
    expect(r.json().resumo.chamadas).toBeGreaterThan(0);
  });

  it('salvar: chave nova cifrada, em branco mantém, remover desliga; teto preso; modelo fora da lista; auditoria sem a chave', async () => {
    const db = amb.deps.banco.db;
    const nova = 'chave-api-ficticia-nova-777';
    let r = await pedir(s.adm, 'PUT', '/admin/assistente', {
      ativo: '1',
      chave: nova,
      modelo: 'modelo-teste-b',
      teto: '99999999',
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({
      mensagem: M.configuracaoSalva,
      aviso: null,
      configuracao: { ativo: true, modelo: 'modelo-teste-b', tetoCentavos: 1_000_000 },
    });
    const [blob] = await q<{ v: string }>(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'ia.chave'`,
    );
    expect(blob!.v.startsWith('v1:')).toBe(true);
    expect(blob!.v).not.toContain(nova);
    expect(revelarSegredo(blob!.v, APP_KEY)).toBe(nova);
    r = await pedir(s.adm, 'PUT', '/admin/assistente', {
      ativo: '1',
      chave: '',
      modelo: 'inexistente',
      teto: '-5',
    });
    expect(r.json().configuracao).toMatchObject({
      temChave: true,
      modelo: 'modelo-teste-a',
      tetoCentavos: 0,
    });
    r = await pedir(s.adm, 'PUT', '/admin/assistente', {
      ativo: '1',
      remover_chave: '1',
      modelo: 'modelo-teste-a',
      teto: '2000',
    });
    expect(r.json().configuracao).toMatchObject({ ativo: false, temChave: false, tetoCentavos: 2000 });
    r = await pedir(s.adm, 'PUT', '/admin/assistente', {
      ativo: '1',
      modelo: 'modelo-teste-a',
      teto: '2000',
    });
    expect(r.json()).toMatchObject({ aviso: M.naoLigouSemChave, configuracao: { ativo: false } });
    const aud = await q<{ action: string; details: string }>(sql`
      SELECT action, details FROM audit_log WHERE user_id = ${ids.adm} AND action IN ('ia.chave', 'ia.config') ORDER BY id`);
    expect(aud.filter((a) => a.action === 'ia.chave').map((a) => a.details)).toEqual([
      M.auditoriaChaveAtualizada,
      M.auditoriaChaveRemovida,
    ]);
    expect(JSON.parse(aud.filter((a) => a.action === 'ia.config')[0]!.details)).toEqual({
      ativo: true,
      modelo: 'modelo-teste-b',
    });
    for (const a of aud) expect(a.details).not.toContain('chave-api-ficticia');
    await ligar();
    void db;
  });

  it('salvar a lista de modelos e preços (DMS6); lista inválida é recusada', async () => {
    const lista = [{ id: 'modelo-teste-b', rotulo: 'B', entrada: 1, saida: 2 }];
    let r = await pedir(s.adm, 'PUT', '/admin/assistente', {
      ativo: '1',
      modelo: 'qualquer',
      teto: '0',
      modelos: lista,
    });
    expect(r.json().configuracao).toMatchObject({
      modelos: lista,
      modelo: 'modelo-teste-b',
      origemModelos: 'banco',
    });
    r = await pedir(s.adm, 'PUT', '/admin/assistente', {
      ativo: '1',
      modelos: [{ id: 'a b', rotulo: 'x', entrada: 1, saida: 1 }],
    });
    expect(r.statusCode).toBe(400);
    await ligar();
  });

  it('testar a conexão: 256 tokens (o 100 do PHP preso na faixa), entra em ia_uso como "teste"', async () => {
    falsa.programa = () => ({ corpo: mensagemOk('a conexão está funcionando. ' + 'x'.repeat(300)) });
    const antes = falsa.pedidos.length;
    const r = await pedir(s.adm, 'POST', '/admin/assistente/teste');
    expect(r.statusCode).toBe(200);
    const corpo = r.json<Meu.TesteAssistenteResposta>();
    expect(corpo.ok).toBe(true);
    expect(corpo.mensagem).toMatch(
      /^Funcionou\. A API respondeu: "a conexão está funcionando\. x+" \(10 tokens de entrada, 5 de saída, \d+ ms\)\.$/,
    );
    expect(corpo.mensagem.match(/"(.*)"/)![1]).toHaveLength(160);
    expect(falsa.pedidos[antes]!.corpo).toMatchObject({
      max_tokens: 256,
      system: [{ type: 'text', text: Meu.TESTE_DA_ADMINISTRACAO.sistema }],
      messages: [{ role: 'user', content: Meu.TESTE_DA_ADMINISTRACAO.texto }],
    });
    expect((await usosDe(ids.adm)).slice(-1)[0]).toMatchObject({ funcao: 'teste', ok: 1 });
    falsa.programa = () => erroDaApi(401, 'authentication_error', 'x');
    expect((await pedir(s.adm, 'POST', '/admin/assistente/teste')).json()).toEqual({
      ok: false,
      mensagem: E.chaveRecusada,
    });
  });
});

describe('menu e logs', () => {
  it('o menu consulta a configuração: Assistente só ligado, E-mail só com o interruptor (MS112, DMS2)', async () => {
    const db = amb.deps.banco.db;
    const config = { APP_KEY, IA_MODELOS: '' };
    await ligar();
    let fica = await filtroDoMenuDoMeu({ db, config });
    expect([fica('assistente'), fica('email'), fica('agenda')]).toEqual([true, true, true]);
    await definirSettings(db, { 'ia.ativo': '0', 'meu.email.ativo': '0' });
    fica = await filtroDoMenuDoMeu({ db, config });
    expect([fica('assistente'), fica('email'), fica('agenda')]).toEqual([false, false, true]);
    // O módulo com as telas (etapa Web, sem semTelas): o /me já filtra.
    const comTelas = criarModuloMeu();
    expect(comTelas.semTelas).toBeFalsy();
    const menu = await modulosDoUsuario({
      db,
      permissoes: new Permissoes(db),
      usuario: { id: ids.ana, nome: 'Ana Fictícia' },
      definidos: [comTelas],
      config,
    });
    const chaves = menu.modulos
      .find((m) => m.slug === 'meu')!
      .menu.flatMap((sec) => sec.itens.map((i) => i.chave));
    expect(chaves).toContain('agenda');
    expect(chaves).not.toContain('assistente');
    expect(chaves).not.toContain('email');
    await definirSettings(db, { 'meu.email.ativo': null });
    await ligar();
  });

  it('nada do texto, da resposta nem da chave no log', () => {
    const tudo = logs.join('');
    expect(tudo.length).toBeGreaterThan(0);
    expect(tudo).not.toContain(MARCA_TEXTO);
    expect(tudo).not.toContain(MARCA_RESPOSTA);
    expect(tudo).not.toContain(CHAVE_API);
    expect(tudo).not.toContain('chave-api-ficticia-nova');
  });
});
