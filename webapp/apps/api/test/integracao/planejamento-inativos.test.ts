/**
 * Planejamento — XPL38 (docs/porte-planejamento.md §6; decisão do dono de 23/12/2026, "Deixa
 * para o app novo"): o defeito do tipo da U7 não é corrigido no PHP, e o app não o repete.
 *  - o responsável já gravado (do plano, do item e do cartão) continua aceito mesmo inativo e
 *    aparece nas listas de escolha marcado `inativo` (a tela mostra "(inativo)");
 *  - escolher um inativo NOVO continua anulado, como no PHP (usuarioAtivo);
 *  - quem já é membro do quadro continua membro mesmo inativo, a menos que seja desmarcado; um
 *    inativo novo na lista é ignorado (PL76).
 * No PHP (e no porte antes da junção), editar e salvar apagava o vínculo com quem ficou inativo.
 * Dados fictícios (e-mails @example.com).
 */
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { planBoardCards, planBoardMembers, planPlanItems, planPlans } from '@unificar/db';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'plinat_';
const SENHA = 'Senha@Forte1';
const PL = `${API}/planejamento`;
const MARCA = 'Inativo fictício';

let amb: AmbienteTeste;
let gestor: Sessao;
let gestorId = 0;
/** Ativo quando é gravado; fica inativo depois (o caso da U7). */
let saiu = 0;
/** Inativo desde sempre: escolhê-lo é escolher um inativo novo. */
let nuncaAtivo = 0;
/** Ativo o tempo todo. */
let ativo = 0;

type Metodo = 'GET' | 'POST' | 'PUT';
async function app(method: Metodo, url: string, payload?: unknown) {
  const c = comSessao(gestor);
  return amb.app.inject({
    method,
    url,
    cookies: c.cookies,
    headers: { ...c.headers, 'content-type': 'application/json' },
    ...(payload !== undefined ? { payload: JSON.stringify(payload) } : {}),
  });
}
async function ok<T>(method: Metodo, url: string, payload?: unknown): Promise<T> {
  const r = await app(method, url, payload);
  expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(200);
  return r.json<T>();
}
async function ativar(id: number, sim: boolean) {
  await amb.deps.banco.db.execute(sql`UPDATE users SET active = ${sim ? 1 : 0} WHERE id = ${id}`);
}
type Usuario = { id: number; nome: string; inativo?: true };

async function limpar() {
  const db = amb.deps.banco.db;
  await db.execute(sql`DELETE FROM plan_boards WHERE name LIKE ${`%${MARCA}%`}`);
  await db.execute(sql`DELETE FROM plan_plans WHERE title LIKE ${`%${MARCA}%`}`);
  await db.execute(
    sql`DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
}

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.db;
  await limpar();
  await limparFixtures(db, P);
  const hash = await gerarHashSenha(SENHA);
  gestorId = await criarUsuario(db, { username: `${P}gestor`, hash, email: `${P}gestor@example.com` });
  saiu = await criarUsuario(db, { username: `${P}saiu`, hash, nome: `Pessoa que saiu ${P}` });
  nuncaAtivo = await criarUsuario(db, { username: `${P}nunca`, hash, nome: `Pessoa nunca ativa ${P}` });
  ativo = await criarUsuario(db, { username: `${P}ativo`, hash, nome: `Pessoa ativa ${P}` });
  await ativar(nuncaAtivo, false);
  await conceder(db, 'user', gestorId, 'planejamento', [
    'dashboard.view',
    'plans.view',
    'plans.create',
    'plans.edit',
    'boards.view',
    'boards.create',
    'boards.edit',
    'boards.cards',
  ]);
  await limparTentativas(amb.deps);
  const r = await entrar(amb.app, `${P}gestor`, SENHA);
  if (!r.sessao) throw new Error('login falhou');
  gestor = r.sessao;
}, 120_000);

afterAll(async () => {
  if (!amb) return;
  await limpar();
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
});

/** Plano com responsável e um item com responsável, gravados com `saiu` ainda ativo. */
async function planoComSaiu() {
  await ativar(saiu, true);
  const entrada = { titulo: `Plano ${MARCA}`, tipo: 'project', status: 'active', setor: 'Qualidade' };
  const plano = (await ok<{ id: number }>('POST', `${PL}/planos`, { ...entrada, responsavelId: saiu })).id;
  const item = (await ok<{ id: number }>('POST', `${PL}/planos/${plano}/itens`, { titulo: `Ação ${MARCA}` }))
    .id;
  const itemEntrada = { titulo: `Ação ${MARCA}`, status: 'in_progress', prioridade: 'high', tipo: 'action' };
  await ok('PUT', `${PL}/itens/${item}`, { ...itemEntrada, responsavelId: saiu });
  await ativar(saiu, false);
  return { plano, item, entrada, itemEntrada };
}

/** Quadro com `saiu` e `ativo` de membros e um cartão de `saiu`, gravados com `saiu` ainda ativo. */
async function quadroComSaiu() {
  await ativar(saiu, true);
  const quadroEntrada = { nome: `Quadro ${MARCA}`, tipo: 'kanban' };
  const quadro = (
    await ok<{ id: number }>('POST', `${PL}/quadros`, { ...quadroEntrada, membros: [saiu, ativo] })
  ).id;
  const cartao = (
    await ok<{ id: number }>('POST', `${PL}/quadros/${quadro}/cartoes`, {
      titulo: `Cartão ${MARCA}`,
      responsavelId: saiu,
    })
  ).id;
  await ativar(saiu, false);
  return { quadro, cartao, quadroEntrada };
}

async function membrosDe(quadro: number): Promise<number[]> {
  return (await amb.deps.banco.db.select().from(planBoardMembers).where(eq(planBoardMembers.boardId, quadro)))
    .map((m) => m.userId)
    .sort((a, b) => a - b);
}
const ordenados = (l: number[]) => [...l].sort((a, b) => a - b);

describe('XPL38: o responsável e o membro já gravados continuam mesmo inativos', () => {
  it('listas de escolha: o inativo já gravado aparece marcado; sem vínculo, só os ativos (PL8)', async () => {
    const { plano } = await planoComSaiu();
    const { quadro } = await quadroComSaiu();

    // sem plano, só os ativos (PL8, como o PHP)
    const geral = (await ok<{ usuarios: Usuario[] }>('GET', `${PL}/usuarios`)).usuarios;
    expect(geral.map((u) => u.id)).not.toContain(saiu);
    expect(geral.map((u) => u.id)).not.toContain(nuncaAtivo);
    expect(geral.find((u) => u.id === ativo)).toEqual({ id: ativo, nome: `Pessoa ativa ${P}` });
    // com o plano: o responsável e o dos itens já gravados, marcados
    const doPlano = (await ok<{ usuarios: Usuario[] }>('GET', `${PL}/usuarios?plano=${plano}`)).usuarios;
    expect(doPlano.find((u) => u.id === saiu)).toEqual({
      id: saiu,
      nome: `Pessoa que saiu ${P}`,
      inativo: true,
    });
    expect(doPlano.map((u) => u.id)).not.toContain(nuncaAtivo);
    expect(doPlano.find((u) => u.id === ativo)?.inativo).toBeUndefined();
    // plano inexistente ou id inválido: só os ativos
    for (const q of ['999999999', 'abc', '0']) {
      const l = (await ok<{ usuarios: Usuario[] }>('GET', `${PL}/usuarios?plano=${q}`)).usuarios;
      expect(l.map((u) => u.id)).not.toContain(saiu);
    }

    // a tela do quadro (responsável do cartão) e a configuração (membro) trazem o inativo, marcado
    const tela = await ok<{
      usuarios: Usuario[];
      membros: { usuarioId: number; nome: string; papel: string; inativo?: true }[];
    }>('GET', `${PL}/quadros/${quadro}`);
    expect(tela.usuarios.find((u) => u.id === saiu)).toEqual({
      id: saiu,
      nome: `Pessoa que saiu ${P}`,
      inativo: true,
    });
    // o filtro de responsável da tela lista os membros: o inativo vem marcado (rev9-04), o ativo não
    expect(tela.membros.find((m) => m.usuarioId === saiu)).toEqual({
      usuarioId: saiu,
      nome: `Pessoa que saiu ${P}`,
      papel: 'member',
      inativo: true,
    });
    expect(tela.membros.find((m) => m.usuarioId === ativo)?.inativo).toBeUndefined();
    const config = await ok<{ membros: number[]; usuarios: Usuario[] }>(
      'GET',
      `${PL}/quadros/${quadro}/configuracao`,
    );
    expect(config.membros).toContain(saiu);
    expect(config.usuarios.find((u) => u.id === saiu)?.inativo).toBe(true);
    expect(config.usuarios.map((u) => u.id)).not.toContain(nuncaAtivo);
  });

  it('plano e item: editar mantém o inativo já gravado; um inativo novo vira nulo', async () => {
    const db = amb.deps.banco.db;
    const { plano, item, entrada, itemEntrada } = await planoComSaiu();

    // editar e salvar sem mexer no responsável: o vínculo fica (o PHP apagava)
    await ok('PUT', `${PL}/planos/${plano}`, { ...entrada, descricao: 'Editado', responsavelId: saiu });
    await ok('PUT', `${PL}/itens/${item}`, { ...itemEntrada, progresso: 30, responsavelId: saiu });
    const [p1] = await db.select().from(planPlans).where(eq(planPlans.id, plano));
    const [i1] = await db.select().from(planPlanItems).where(eq(planPlanItems.id, item));
    expect([p1!.ownerId, p1!.description]).toEqual([saiu, 'Editado']);
    expect([i1!.responsibleId, i1!.progress]).toEqual([saiu, 30]);

    // escolher um inativo novo continua anulado, como no PHP
    await ok('PUT', `${PL}/planos/${plano}`, { ...entrada, responsavelId: nuncaAtivo });
    await ok('PUT', `${PL}/itens/${item}`, { ...itemEntrada, responsavelId: nuncaAtivo });
    const [p2] = await db.select().from(planPlans).where(eq(planPlans.id, plano));
    const [i2] = await db.select().from(planPlanItems).where(eq(planPlanItems.id, item));
    expect([p2!.ownerId, i2!.responsibleId]).toEqual([null, null]);
    // e o que saiu, uma vez trocado, também não volta (agora é um inativo novo)
    await ok('PUT', `${PL}/planos/${plano}`, { ...entrada, responsavelId: saiu });
    await ok('PUT', `${PL}/itens/${item}`, { ...itemEntrada, responsavelId: saiu });
    const [p3] = await db.select().from(planPlans).where(eq(planPlans.id, plano));
    const [i3] = await db.select().from(planPlanItems).where(eq(planPlanItems.id, item));
    expect([p3!.ownerId, i3!.responsibleId]).toEqual([null, null]);
    // um plano novo com o inativo: nulo (não há o que manter)
    const novo = (await ok<{ id: number }>('POST', `${PL}/planos`, { ...entrada, responsavelId: saiu })).id;
    const [p4] = await db.select().from(planPlans).where(eq(planPlans.id, novo));
    expect(p4!.ownerId).toBeNull();
  });

  it('cartão: editar mantém o responsável inativo já gravado; um inativo novo vira nulo', async () => {
    const db = amb.deps.banco.db;
    const { quadro, cartao } = await quadroComSaiu();
    await ok('PUT', `${PL}/cartoes/${cartao}`, { titulo: `Cartão ${MARCA} editado`, responsavelId: saiu });
    const [c1] = await db.select().from(planBoardCards).where(eq(planBoardCards.id, cartao));
    expect([c1!.assigneeId, c1!.title]).toEqual([saiu, `Cartão ${MARCA} editado`]);

    await ok('PUT', `${PL}/cartoes/${cartao}`, { titulo: `Cartão ${MARCA}`, responsavelId: nuncaAtivo });
    const [c2] = await db.select().from(planBoardCards).where(eq(planBoardCards.id, cartao));
    expect(c2!.assigneeId).toBeNull();
    await ok('PUT', `${PL}/cartoes/${cartao}`, { titulo: `Cartão ${MARCA}`, responsavelId: saiu });
    const [c3] = await db.select().from(planBoardCards).where(eq(planBoardCards.id, cartao));
    expect(c3!.assigneeId).toBeNull();
    // um cartão novo com o inativo: nulo
    const novo = (
      await ok<{ id: number }>('POST', `${PL}/quadros/${quadro}/cartoes`, {
        titulo: `Outro ${MARCA}`,
        responsavelId: saiu,
      })
    ).id;
    const [c4] = await db.select().from(planBoardCards).where(eq(planBoardCards.id, novo));
    expect(c4!.assigneeId).toBeNull();
  });

  it('membros do quadro (PL76): o inativo marcado fica; desmarcado sai; inativo novo não entra', async () => {
    const { quadro, quadroEntrada } = await quadroComSaiu();
    // salvar o quadro com o inativo ainda marcado: continua membro (o PHP o descartava)
    await ok('PUT', `${PL}/quadros/${quadro}`, { ...quadroEntrada, membros: [saiu, ativo] });
    expect(await membrosDe(quadro)).toEqual(ordenados([gestorId, saiu, ativo]));
    // inativo novo na lista: ignorado
    await ok('PUT', `${PL}/quadros/${quadro}`, { ...quadroEntrada, membros: [saiu, ativo, nuncaAtivo] });
    expect(await membrosDe(quadro)).toEqual(ordenados([gestorId, saiu, ativo]));
    // desmarcado: sai, e não volta mais (agora seria um inativo novo)
    await ok('PUT', `${PL}/quadros/${quadro}`, { ...quadroEntrada, membros: [ativo] });
    expect(await membrosDe(quadro)).toEqual(ordenados([gestorId, ativo]));
    await ok('PUT', `${PL}/quadros/${quadro}`, { ...quadroEntrada, membros: [saiu, ativo] });
    expect(await membrosDe(quadro)).toEqual(ordenados([gestorId, ativo]));
    // quadro novo com o inativo: não entra
    const novo = (
      await ok<{ id: number }>('POST', `${PL}/quadros`, { ...quadroEntrada, membros: [saiu, ativo] })
    ).id;
    expect(await membrosDe(novo)).toEqual(ordenados([gestorId, ativo]));
  });
});
