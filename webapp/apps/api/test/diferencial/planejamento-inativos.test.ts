/**
 * XPL38 NOS DOIS LADOS — docs/porte-planejamento.md §6 (decisão do dono de 23/12/2026, "Deixa
 * para o app novo"): o PHP de verdade (php -S, o mesmo banco) e o app novo (inject) com as
 * mesmas pessoas e as mesmas entradas, depois que o responsável (do plano, do item e do cartão)
 * e um membro do quadro ficaram inativos. A ÚNICA diferença esperada é esta:
 *  - listas de escolha (PL8): o PHP só lista os ativos (o inativo some do formulário e o salvar
 *    apaga o vínculo); o app lista também o inativo já gravado, marcado `inativo`;
 *  - gravações (plano, item, cartão: PL24, PL48, PL93): com a mesma entrada, o PHP anula o
 *    inativo já gravado e o app o mantém; tudo o mais na linha é igual;
 *  - membros (PL76): o PHP descarta o membro inativo que continua marcado; o app o mantém.
 * Onde as regras coincidem, as linhas são iguais: escolher um inativo NOVO anula nos dois lados,
 * e o membro desmarcado sai nos dois. Dados fictícios (e-mails @example.com).
 */
import { asc, desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  planBoardCards,
  planBoardColumns,
  planBoardMembers,
  planBoards,
  planPlanItems,
  planPlans,
} from '@unificar/db';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dfplin_';
const SENHA = 'Senha@Forte1';
const PL = `${API}/planejamento`;
const PHP = 'index.php?m=planejamento';
const MARCA = 'Inativo-Q7Z';

let amb: AmbienteTeste;
let php: ServidorPhp;
let cliente: ClientePhp;
let sessao: Sessao;
let gestor = 0;
/** Ativo quando é gravado; fica inativo depois (o caso da U7). */
let saiu = 0;
/** Inativo desde sempre: escolhê-lo é escolher um inativo novo. */
let nunca = 0;
let ativo = 0;

type Usuario = { id: number; nome: string; inativo?: true };
type Metodo = 'GET' | 'POST' | 'PUT';

async function app(method: Metodo, url: string, payload?: unknown) {
  const s = comSessao(sessao);
  const r = await amb.app.inject({
    method,
    url,
    cookies: s.cookies,
    headers: { ...s.headers, 'content-type': 'application/json' },
    ...(payload !== undefined ? { payload: JSON.stringify(payload) } : {}),
  });
  expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(200);
  return r.json<Record<string, unknown>>();
}
async function ativar(id: number, sim: boolean) {
  await amb.deps.banco.db.execute(sql`UPDATE users SET active = ${sim ? 1 : 0} WHERE id = ${id}`);
}
/** Só as pessoas deste teste (o banco tem outras). */
const nossos = (ids: number[]) =>
  ids.filter((i) => [gestor, saiu, nunca, ativo].includes(i)).sort((a, b) => a - b);
const ordenados = (l: number[]) => [...l].sort((a, b) => a - b);

/** As opções de um <select name="..."> do HTML do PHP: id e se está marcada. */
function opcoes(html: string, nome: string): { id: number; marcada: boolean }[] {
  const re = new RegExp(`<select[^>]*name="${nome.replace(/[[\]]/g, '\\$&')}"[^>]*>([\\s\\S]*?)</select>`);
  const m = re.exec(html);
  if (!m) throw new Error(`select ${nome} não encontrado`);
  return [...m[1]!.matchAll(/<option value="(\d*)"([^>]*)>/g)]
    .filter((o) => o[1] !== '')
    .map((o) => ({ id: Number(o[1]), marcada: /\bselected\b/.test(o[2]!) }));
}

/** Uma linha sem id e com as datas trocadas por "tem/não tem". */
function semIdsEDatas<T extends Record<string, unknown>>(linha: T, fora: string[] = []) {
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(linha)) {
    if (k === 'id' || fora.includes(k)) continue;
    r[k] = /At$/.test(k) ? (v === null ? null : 'data') : v;
  }
  return r;
}

async function ultimoPlano(titulo: string): Promise<number> {
  const [p] = await amb.deps.banco.db
    .select({ id: planPlans.id })
    .from(planPlans)
    .where(eq(planPlans.title, titulo))
    .orderBy(desc(planPlans.id))
    .limit(1);
  return p!.id;
}
async function ultimoQuadro(nome: string): Promise<number> {
  const [b] = await amb.deps.banco.db
    .select({ id: planBoards.id })
    .from(planBoards)
    .where(eq(planBoards.name, nome))
    .orderBy(desc(planBoards.id))
    .limit(1);
  return b!.id;
}

async function limpar() {
  const db = amb.deps.banco.db;
  const m = `%${MARCA}%`;
  await db.execute(sql`DELETE FROM plan_boards WHERE name LIKE ${m}`);
  await db.execute(sql`DELETE FROM plan_plans WHERE title LIKE ${m}`);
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
  gestor = await criarUsuario(db, {
    username: `${P}gestor`,
    hash,
    email: `${P}gestor@example.com`,
    nome: `Gestora ${P}`,
  });
  saiu = await criarUsuario(db, { username: `${P}saiu`, hash, nome: `Pessoa que saiu ${P}` });
  nunca = await criarUsuario(db, { username: `${P}nunca`, hash, nome: `Pessoa nunca ativa ${P}` });
  ativo = await criarUsuario(db, { username: `${P}ativo`, hash, nome: `Pessoa ativa ${P}` });
  await ativar(nunca, false);
  await conceder(db, 'user', gestor, 'planejamento', [
    'dashboard.view', 'plans.view', 'plans.create', 'plans.edit',
    'boards.view', 'boards.create', 'boards.edit', 'boards.cards',
  ]); // prettier-ignore
  await limparTentativas(amb.deps);
  const e = await entrar(amb.app, `${P}gestor`, SENHA);
  if (!e.sessao) throw new Error('login no app falhou');
  sessao = e.sessao;
  // a porta: a primeira livre de FAIXA_PORTAS_PHP_TESTE, ou uma sorteada pelo sistema
  php = await ServidorPhp.iniciar(amb.deps.config.DB_NAME);
  cliente = new ClientePhp(php.url);
  await cliente.entrar(`${P}gestor`, SENHA);
}, 120_000);

afterAll(async () => {
  await php?.parar();
  if (!amb) return;
  await limpar();
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
});

const entradaPlano = { titulo: `Plano ${MARCA}`, tipo: 'project', status: 'active', setor: 'Qualidade' };
const camposPlanoPhp = (id: number, dono: number, descricao = '') => ({
  action: 'save', id: String(id), title: entradaPlano.titulo, kind: entradaPlano.tipo, status: entradaPlano.status,
  sector: entradaPlano.setor, description: descricao, owner_id: dono ? String(dono) : '', start_date: '', end_date: '',
}); // prettier-ignore
const entradaItem = { titulo: `Ação ${MARCA}`, status: 'in_progress', prioridade: 'high', tipo: 'action' };
const camposItemPhp = (id: number, resp: number, progresso = '0') => ({
  id: String(id), title: entradaItem.titulo, status: entradaItem.status, priority: entradaItem.prioridade,
  kind: entradaItem.tipo, progress: progresso, responsible_id: resp ? String(resp) : '',
}); // prettier-ignore
const entradaQuadro = { nome: `Quadro ${MARCA}`, tipo: 'kanban' };
const camposQuadroPhp = (id: number, membros: number[]) => ({
  action: 'save', id: String(id), name: entradaQuadro.nome, description: '', kind: entradaQuadro.tipo,
  sprint_days: '14', sprint_start: '', labels: '', members: membros.map(String),
}); // prettier-ignore

/** Plano com responsável `saiu` e um item dele, nos dois lados, com `saiu` ainda ativo. */
async function planosComSaiu() {
  await ativar(saiu, true);
  const r = await cliente.postar(`${PHP}&page=plans`, camposPlanoPhp(0, saiu));
  expect(r.status, php.log()).toBe(302);
  const planoPhp = await ultimoPlano(entradaPlano.titulo);
  const itemPhp = (
    JSON.parse(
      (
        await cliente.postar(`${PHP}&page=api&action=item_add`, {
          plan_id: String(planoPhp),
          title: entradaItem.titulo,
        })
      ).corpo,
    ) as { id: number }
  ).id;
  await cliente.postar(`${PHP}&page=api&action=item_update`, camposItemPhp(itemPhp, saiu));
  const planoApp = (await app('POST', `${PL}/planos`, { ...entradaPlano, responsavelId: saiu })).id as number;
  const itemApp = (await app('POST', `${PL}/planos/${planoApp}/itens`, { titulo: entradaItem.titulo }))
    .id as number;
  await app('PUT', `${PL}/itens/${itemApp}`, { ...entradaItem, progresso: 0, responsavelId: saiu });
  await ativar(saiu, false);
  return { planoPhp, itemPhp, planoApp, itemApp };
}

/** Quadro com `saiu` e `ativo` de membros e um cartão de `saiu`, nos dois lados. */
async function quadrosComSaiu() {
  const db = amb.deps.banco.db;
  await ativar(saiu, true);
  const r = await cliente.postar(`${PHP}&page=boards`, camposQuadroPhp(0, [saiu, ativo]));
  expect(r.status, php.log()).toBe(302);
  const quadroPhp = await ultimoQuadro(entradaQuadro.nome);
  const [col] = await db
    .select()
    .from(planBoardColumns)
    .where(eq(planBoardColumns.boardId, quadroPhp))
    .orderBy(asc(planBoardColumns.sortOrder))
    .limit(1);
  const cartaoPhp = (
    JSON.parse(
      (
        await cliente.postar(`${PHP}&page=api&action=card_save`, {
          board_id: String(quadroPhp),
          title: `Cartão ${MARCA}`,
          column_id: String(col!.id),
          assignee_id: String(saiu),
        })
      ).corpo,
    ) as { id: number }
  ).id;
  const quadroApp = (await app('POST', `${PL}/quadros`, { ...entradaQuadro, membros: [saiu, ativo] }))
    .id as number;
  const cartaoApp = (
    await app('POST', `${PL}/quadros/${quadroApp}/cartoes`, {
      titulo: `Cartão ${MARCA}`,
      responsavelId: saiu,
    })
  ).id as number;
  await ativar(saiu, false);
  return { quadroPhp, cartaoPhp, colunaPhp: col!.id, quadroApp, cartaoApp };
}

async function linhaPlano(id: number) {
  const [p] = await amb.deps.banco.db.select().from(planPlans).where(eq(planPlans.id, id));
  return p!;
}
async function linhaItem(id: number) {
  const [i] = await amb.deps.banco.db.select().from(planPlanItems).where(eq(planPlanItems.id, id));
  return i!;
}
async function linhaCartao(id: number) {
  const [c] = await amb.deps.banco.db.select().from(planBoardCards).where(eq(planBoardCards.id, id));
  return c!;
}
async function membros(quadro: number) {
  const l = await amb.deps.banco.db
    .select()
    .from(planBoardMembers)
    .where(eq(planBoardMembers.boardId, quadro));
  return l.map((m) => ({ u: m.userId, papel: m.role })).sort((a, b) => a.u - b.u);
}

describe('XPL38 nos dois lados: o inativo já gravado', () => {
  it('listas de escolha (PL8): o PHP só traz os ativos; o app traz também o inativo gravado, marcado', async () => {
    const { planoPhp, planoApp } = await planosComSaiu();
    const { quadroPhp, quadroApp } = await quadrosComSaiu();

    // formulário do plano: o responsável geral
    const formPlano = await cliente.get(`${PHP}&page=plans&action=edit&id=${planoPhp}`);
    expect(formPlano.status).toBe(200);
    const doPhp = opcoes(formPlano.corpo, 'owner_id');
    expect(nossos(doPhp.map((o) => o.id))).toEqual(ordenados([gestor, ativo]));
    // o inativo some do formulário do PHP: nada marcado, e salvar manda "—" (o defeito da U7)
    expect(doPhp.filter((o) => o.marcada)).toEqual([]);
    const doApp = (await app('GET', `${PL}/usuarios?plano=${planoApp}`)).usuarios as Usuario[];
    expect(nossos(doApp.map((u) => u.id))).toEqual(ordenados([gestor, ativo, saiu]));
    // a única diferença: o inativo gravado, marcado
    expect(doApp.filter((u) => nossos([u.id]).length && u.inativo)).toEqual([
      { id: saiu, nome: `Pessoa que saiu ${P}`, inativo: true },
    ]);
    // sem vínculo (a lista geral), igual ao PHP
    const geral = (await app('GET', `${PL}/usuarios`)).usuarios as Usuario[];
    expect(nossos(geral.map((u) => u.id))).toEqual(nossos(doPhp.map((o) => o.id)));

    // formulário do quadro: os membros
    const formQuadro = await cliente.get(`${PHP}&page=boards&action=edit&id=${quadroPhp}`);
    const membrosPhp = opcoes(formQuadro.corpo, 'members[]');
    expect(nossos(membrosPhp.map((o) => o.id))).toEqual(ordenados([gestor, ativo]));
    expect(nossos(membrosPhp.filter((o) => o.marcada).map((o) => o.id))).toEqual(ordenados([gestor, ativo]));
    const config = await app('GET', `${PL}/quadros/${quadroApp}/configuracao`);
    const usuariosConfig = config.usuarios as Usuario[];
    expect(nossos(usuariosConfig.map((u) => u.id))).toEqual(ordenados([gestor, ativo, saiu]));
    expect(usuariosConfig.find((u) => u.id === saiu)?.inativo).toBe(true);
    expect(nossos(config.membros as number[])).toEqual(ordenados([gestor, ativo, saiu]));

    // tela do quadro: o responsável do cartão
    const telaQuadro = await cliente.get(`${PHP}&page=boards&action=view&id=${quadroPhp}`);
    expect(nossos(opcoes(telaQuadro.corpo, 'assignee_id').map((o) => o.id))).toEqual(
      ordenados([gestor, ativo]),
    );
    const detalheApp = await app('GET', `${PL}/quadros/${quadroApp}`);
    const telaApp = detalheApp.usuarios as Usuario[];
    expect(nossos(telaApp.map((u) => u.id))).toEqual(ordenados([gestor, ativo, saiu]));
    expect(telaApp.find((u) => u.id === saiu)?.inativo).toBe(true);

    // filtro de responsável da tela (os membros): os dois listam o membro inativo; só o app o marca
    const filtro = /<select[^>]*id="fltAssignee"[^>]*>([\s\S]*?)<\/select>/.exec(telaQuadro.corpo);
    expect(filtro, 'select fltAssignee').not.toBeNull();
    const doFiltroPhp = [...filtro![1]!.matchAll(/<option value="(\d+)">/g)].map((o) => Number(o[1]));
    expect(nossos(doFiltroPhp)).toEqual(ordenados([gestor, ativo, saiu]));
    const membrosTela = detalheApp.membros as { usuarioId: number; inativo?: true }[];
    expect(nossos(membrosTela.map((m) => m.usuarioId))).toEqual(nossos(doFiltroPhp));
    expect(membrosTela.filter((m) => m.inativo).map((m) => m.usuarioId)).toEqual([saiu]);
  });

  it('plano e item: com a mesma entrada, só o responsável inativo difere; inativo novo, iguais', async () => {
    const { planoPhp, itemPhp, planoApp, itemApp } = await planosComSaiu();
    // editar mantendo o responsável (a mesma entrada nos dois lados)
    expect(
      (await cliente.postar(`${PHP}&page=plans`, camposPlanoPhp(planoPhp, saiu, 'Editado'))).status,
    ).toBe(302);
    await app('PUT', `${PL}/planos/${planoApp}`, {
      ...entradaPlano,
      descricao: 'Editado',
      responsavelId: saiu,
    });
    const ed = await cliente.postar(`${PHP}&page=api&action=item_update`, camposItemPhp(itemPhp, saiu, '30'));
    expect(ed.status, ed.corpo).toBe(200);
    await app('PUT', `${PL}/itens/${itemApp}`, { ...entradaItem, progresso: 30, responsavelId: saiu });

    const [pPhp, pApp] = [await linhaPlano(planoPhp), await linhaPlano(planoApp)];
    expect([pPhp.ownerId, pApp.ownerId]).toEqual([null, saiu]); // a diferença (XPL38)
    expect(semIdsEDatas(pApp, ['ownerId'])).toEqual(semIdsEDatas(pPhp, ['ownerId']));
    const [iPhp, iApp] = [await linhaItem(itemPhp), await linhaItem(itemApp)];
    expect([iPhp.responsibleId, iApp.responsibleId]).toEqual([null, saiu]); // a diferença (XPL38)
    expect(semIdsEDatas(iApp, ['responsibleId', 'planId'])).toEqual(
      semIdsEDatas(iPhp, ['responsibleId', 'planId']),
    );

    // escolher um inativo novo: anulado nos dois lados, as linhas iguais
    await cliente.postar(`${PHP}&page=plans`, camposPlanoPhp(planoPhp, nunca, 'Editado'));
    await app('PUT', `${PL}/planos/${planoApp}`, {
      ...entradaPlano,
      descricao: 'Editado',
      responsavelId: nunca,
    });
    await cliente.postar(`${PHP}&page=api&action=item_update`, camposItemPhp(itemPhp, nunca, '30'));
    await app('PUT', `${PL}/itens/${itemApp}`, { ...entradaItem, progresso: 30, responsavelId: nunca });
    expect(semIdsEDatas(await linhaPlano(planoApp))).toEqual(semIdsEDatas(await linhaPlano(planoPhp)));
    expect(semIdsEDatas(await linhaItem(itemApp), ['planId'])).toEqual(
      semIdsEDatas(await linhaItem(itemPhp), ['planId']),
    );
    expect((await linhaPlano(planoApp)).ownerId).toBeNull();
  });

  it('cartão: com a mesma entrada, só o responsável inativo difere; inativo novo, iguais', async () => {
    const { quadroPhp, cartaoPhp, colunaPhp, cartaoApp } = await quadrosComSaiu();
    const salvarPhp = (resp: number) =>
      cliente.postar(`${PHP}&page=api&action=card_save`, {
        id: String(cartaoPhp),
        board_id: String(quadroPhp),
        title: `Cartão ${MARCA} editado`,
        column_id: String(colunaPhp),
        assignee_id: String(resp),
      });
    const r = await salvarPhp(saiu);
    expect(r.status, r.corpo).toBe(200);
    await app('PUT', `${PL}/cartoes/${cartaoApp}`, {
      titulo: `Cartão ${MARCA} editado`,
      responsavelId: saiu,
    });
    const fora = ['assigneeId', 'boardId', 'columnId'];
    const [cPhp, cApp] = [await linhaCartao(cartaoPhp), await linhaCartao(cartaoApp)];
    expect([cPhp.assigneeId, cApp.assigneeId]).toEqual([null, saiu]); // a diferença (XPL38)
    expect(semIdsEDatas(cApp, fora)).toEqual(semIdsEDatas(cPhp, fora));

    await salvarPhp(nunca);
    await app('PUT', `${PL}/cartoes/${cartaoApp}`, {
      titulo: `Cartão ${MARCA} editado`,
      responsavelId: nunca,
    });
    const fora2 = ['boardId', 'columnId'];
    expect(semIdsEDatas(await linhaCartao(cartaoApp), fora2)).toEqual(
      semIdsEDatas(await linhaCartao(cartaoPhp), fora2),
    );
    expect((await linhaCartao(cartaoApp)).assigneeId).toBeNull();
  });

  it('membros (PL76): o inativo marcado fica só no app; desmarcado e inativo novo, iguais', async () => {
    const { quadroPhp, quadroApp } = await quadrosComSaiu();
    const salvar = async (lista: number[]) => {
      expect((await cliente.postar(`${PHP}&page=boards`, camposQuadroPhp(quadroPhp, lista))).status).toBe(
        302,
      );
      await app('PUT', `${PL}/quadros/${quadroApp}`, { ...entradaQuadro, membros: lista });
    };
    // o inativo continua marcado (a mesma entrada): o PHP o descarta, o app o mantém
    await salvar([saiu, ativo]);
    const dono = { u: gestor, papel: 'owner' };
    const membroAtivo = { u: ativo, papel: 'member' };
    const membroSaiu = { u: saiu, papel: 'member' };
    const ord = (l: { u: number; papel: string }[]) => [...l].sort((a, b) => a.u - b.u);
    expect(await membros(quadroPhp)).toEqual(ord([dono, membroAtivo]));
    expect(await membros(quadroApp)).toEqual(ord([dono, membroAtivo, membroSaiu])); // a diferença (XPL38)
    // um inativo novo na lista: ignorado nos dois
    await salvar([saiu, ativo, nunca]);
    expect(await membros(quadroPhp)).toEqual(ord([dono, membroAtivo]));
    expect(await membros(quadroApp)).toEqual(ord([dono, membroAtivo, membroSaiu]));
    // desmarcado: sai nos dois, e daí em diante as listas são iguais
    await salvar([ativo]);
    expect(await membros(quadroApp)).toEqual(await membros(quadroPhp));
    await salvar([saiu, ativo]);
    expect(await membros(quadroApp)).toEqual(await membros(quadroPhp));
    expect(await membros(quadroApp)).toEqual(ord([dono, membroAtivo]));
  });
});
