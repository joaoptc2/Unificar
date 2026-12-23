/**
 * Numeração ao mover cartão e colunas (XPL6) com uma coluna cheia —
 * docs/porte-planejamento.md §16.7, achado da medição (§16.6): mover um
 * cartão num quadro de 1 000 cartões fazia 215 consultas, uma por cartão da
 * coluna (como o PHP, `M/pages/api.php:403-405`). A numeração continua
 * completa e na mesma ordem (os listados primeiro, o resto depois, na ordem
 * atual), mas só grava as linhas cuja posição muda, num UPDATE por lote.
 *
 * Conta as consultas do pedido nas conexões do mysql2 deste processo.
 * Dados fictícios (e-mails @example.com).
 */
import mysqlCore from 'mysql2';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'plnum_';
const SENHA = 'Senha@Forte1';
const PL = `${API}/planejamento`;
const MARCA = 'Quadro da numeração';
const CARTOES = 80;

let consultas = 0;
const proto = (mysqlCore as unknown as { Connection: { prototype: Record<string, unknown> } }).Connection
  .prototype;
const originais: [string, unknown][] = [];
for (const nome of ['query', 'execute'] as const) {
  const original = proto[nome] as (...a: unknown[]) => unknown;
  originais.push([nome, original]);
  proto[nome] = function (this: unknown, ...a: unknown[]) {
    consultas++;
    return original.apply(this, a);
  };
}

let amb: AmbienteTeste;
let sessao: Sessao;
let sessao2: Sessao;
let quadro = 0;
let colunas: { id: number }[] = [];

async function app(method: 'GET' | 'POST', url: string, payload?: unknown, outra = false) {
  const s = comSessao(outra ? sessao2 : sessao);
  return amb.app.inject({
    method,
    url,
    cookies: s.cookies,
    headers: s.headers,
    ...(payload !== undefined ? { payload: payload as string } : {}),
  });
}

async function ordemDa(coluna: number): Promise<{ id: number; ordem: number }[]> {
  const [linhas] = (await amb.deps.banco.db.execute(
    sql`SELECT id, sort_order AS ordem FROM plan_board_cards WHERE column_id = ${coluna} ORDER BY sort_order, id`,
  )) as unknown as [{ id: number; ordem: number }[]];
  return linhas.map((l) => ({ id: Number(l.id), ordem: Number(l.ordem) }));
}

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.db;
  await db.execute(sql`DELETE FROM plan_boards WHERE name LIKE ${`${MARCA}%`}`);
  await limparFixtures(db, P);
  const id = await criarUsuario(db, {
    username: `${P}gestor`,
    hash: await gerarHashSenha(SENHA),
    email: `${P}gestor@example.com`,
  });
  await conceder(db, 'user', id, 'planejamento', [
    'boards.view',
    'boards.create',
    'boards.edit',
    'boards.cards',
  ]);
  await limparTentativas(amb.deps);
  const e = await entrar(amb.app, `${P}gestor`, SENHA);
  if (!e.sessao) throw new Error('login falhou');
  sessao = e.sessao;
  // a segunda pessoa no mesmo quadro (outra sessão), para os gestos simultâneos
  const e2 = await entrar(amb.app, `${P}gestor`, SENHA);
  if (!e2.sessao) throw new Error('login falhou');
  sessao2 = e2.sessao;
  const r = await app('POST', `${PL}/quadros`, { nome: MARCA });
  expect(r.statusCode, r.body).toBe(200);
  quadro = r.json<{ id: number }>().id;
  colunas = (await app('GET', `${PL}/quadros/${quadro}/estado`)).json<{ colunas: { id: number }[] }>()
    .colunas;
  for (let i = 0; i < CARTOES; i++) {
    const c = await app('POST', `${PL}/quadros/${quadro}/cartoes`, {
      titulo: `Cartão fictício ${i + 1}`,
      colunaId: colunas[0]!.id,
    });
    expect(c.statusCode, c.body).toBe(200);
  }
}, 120_000);

afterAll(async () => {
  for (const [nome, original] of originais) proto[nome] = original;
  if (!amb) return;
  await amb.deps.banco.db.execute(sql`DELETE FROM plan_boards WHERE name LIKE ${`${MARCA}%`}`);
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
});

describe('mover cartão numa coluna cheia', () => {
  it('a mesma numeração completa, sem uma consulta por cartão', async () => {
    const antes = await ordemDa(colunas[0]!.id);
    expect(antes).toHaveLength(CARTOES);
    // o último vai para o topo, com a coluna inteira na lista (como a tela manda)
    const ultimo = antes.at(-1)!.id;
    const ids = [ultimo, ...antes.slice(0, -1).map((c) => c.id)];
    const c0 = consultas;
    const r = await app('POST', `${PL}/cartoes/${ultimo}/mover`, { colunaId: colunas[0]!.id, ids });
    const gastas = consultas - c0;
    expect(r.statusCode, r.body).toBe(200);
    const depois = await ordemDa(colunas[0]!.id);
    expect(depois.map((c) => c.id)).toEqual(ids);
    expect(depois.map((c) => c.ordem)).toEqual(ids.map((_, i) => i));
    // antes da correção: uma consulta por cartão da coluna (> 80)
    expect(gastas).toBeLessThan(30);
  });

  it('para outra coluna com lista incompleta: os listados primeiro, o resto na ordem atual (XPL6)', async () => {
    const origem = await ordemDa(colunas[0]!.id);
    const destino = await ordemDa(colunas[1]!.id);
    const movido = origem[10]!.id;
    const c0 = consultas;
    const r = await app('POST', `${PL}/cartoes/${movido}/mover`, { colunaId: colunas[1]!.id, ids: [movido] });
    const gastas = consultas - c0;
    expect(r.statusCode, r.body).toBe(200);
    const depois = await ordemDa(colunas[1]!.id);
    expect(depois.map((c) => c.id)).toEqual([movido, ...destino.map((c) => c.id)]);
    expect(depois.map((c) => c.ordem)).toEqual(depois.map((_, i) => i));
    expect(gastas).toBeLessThan(30);
  });

  it('nada a mudar: nenhuma linha gravada de novo', async () => {
    const atual = await ordemDa(colunas[0]!.id);
    const primeiro = atual[0]!.id;
    const r = await app('POST', `${PL}/cartoes/${primeiro}/mover`, {
      colunaId: colunas[0]!.id,
      ids: atual.map((c) => c.id),
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(await ordemDa(colunas[0]!.id)).toEqual(atual.map((c, i) => ({ id: c.id, ordem: i })));
  });
});

describe('carga1-03: mover para uma coluna enquanto outra pessoa reordena essa coluna', () => {
  it('20 vezes os dois gestos ao mesmo tempo: nenhum 500 (sem deadlock) e sem posições repetidas', async () => {
    const c1 = colunas[0]!.id;
    const c2 = colunas[1]!.id;
    const contagem: Record<number, number> = {};
    // c2 com alguns cartões, sem depender dos testes anteriores (o filtro -t roda este sozinho)
    for (const c of (await ordemDa(c1)).slice(0, 5)) {
      const r = await app('POST', `${PL}/cartoes/${c.id}/mover`, { colunaId: c2, ids: [c.id] });
      expect(r.statusCode, r.body).toBe(200);
    }
    for (let i = 0; i < 20; i++) {
      const a = (await ordemDa(c1))[0]!.id;
      const naC2 = (await ordemDa(c2)).map((c) => c.id);
      const b = naC2[0]!;
      const [ra, rb] = await Promise.all([
        // A solta o topo de c1 no fim de c2
        app('POST', `${PL}/cartoes/${a}/mover`, { colunaId: c2, ids: [...naC2, a] }),
        // B, ao mesmo tempo, leva o topo de c2 para o fim de c2
        app(
          'POST',
          `${PL}/cartoes/${b}/mover`,
          { colunaId: c2, ids: [...naC2.filter((x) => x !== b), b] },
          true,
        ),
      ]);
      for (const r of [ra, rb]) contagem[r.statusCode] = (contagem[r.statusCode] ?? 0) + 1;
      const ordens = (await ordemDa(c2)).map((c) => c.ordem);
      expect(new Set(ordens).size, `posições repetidas na rodada ${i}`).toBe(ordens.length);
      // A volta para c1, sem concorrência
      expect((await app('POST', `${PL}/cartoes/${a}/mover`, { colunaId: c1, ids: [a] })).statusCode).toBe(
        200,
      );
    }
    expect(contagem).toEqual({ 200: 40 });
  }, 120_000);
});
