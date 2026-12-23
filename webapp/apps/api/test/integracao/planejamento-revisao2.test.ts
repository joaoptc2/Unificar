/**
 * Planejamento — regressões da revisão, rodada 2, no servidor (docs/porte-planejamento.md,
 * "Revisão, rodada 2"). Cada teste refaz o gesto do achado e falhou no código de antes.
 * Dados fictícios (e-mails @example.com).
 */
import mysqlCore from 'mysql2';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { CargaDiagramas } from '../../src/modulos/planejamento/cargaDiagramas';
import { linksDosNos } from '../../src/modulos/planejamento/diagramas';
import { recalcularEmLote } from '../../src/planejamentoRecalcular';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'plrv2_';
const SENHA = 'Senha@Forte1';
const PL = `${API}/planejamento`;
const MARCA = 'Revisão 2 fictícia';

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
let gestor: Sessao;
let gestor2: Sessao;
let vizinho: Sessao;
const membros: number[] = [];

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';
async function app(s: Sessao, method: Metodo, url: string, payload?: unknown, cabecalhos = {}) {
  const c = comSessao(s);
  return amb.app.inject({
    method,
    url,
    cookies: c.cookies,
    headers: { ...c.headers, ...cabecalhos },
    ...(payload !== undefined ? { payload: payload as string } : {}),
  });
}

async function linhas<T>(q: ReturnType<typeof sql>): Promise<T[]> {
  const [r] = (await amb.deps.banco.db.execute(q)) as unknown as [T[]];
  return r;
}

async function criarQuadro(nome: string): Promise<{ id: number; colunas: number[] }> {
  const r = await app(gestor, 'POST', `${PL}/quadros`, { nome: `${MARCA} ${nome}` });
  expect(r.statusCode, r.body).toBe(200);
  const id = r.json<{ id: number }>().id;
  const e = await app(gestor, 'GET', `${PL}/quadros/${id}/estado`);
  return { id, colunas: e.json<{ colunas: { id: number }[] }>().colunas.map((c) => c.id) };
}

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  const hash = await gerarHashSenha(SENHA);
  const id = await criarUsuario(db, { username: `${P}gestor`, hash, email: `${P}gestor@example.com` });
  await conceder(db, 'user', id, 'planejamento', [
    'dashboard.view',
    'plans.view',
    'plans.create',
    'plans.edit',
    'boards.view',
    'boards.create',
    'boards.edit',
    'boards.cards',
    'diagrams.view',
    'diagrams.create',
    'diagrams.edit',
    'templates.view',
    'templates.create',
    'templates.edit',
  ]);
  const v = await criarUsuario(db, { username: `${P}vizinho`, hash, email: `${P}vizinho@example.com` });
  await conceder(db, 'user', v, 'planejamento', ['dashboard.view']);
  for (const n of ['m1', 'm2'])
    membros.push(await criarUsuario(db, { username: `${P}${n}`, hash, email: `${P}${n}@example.com` }));
  await limparTentativas(amb.deps);
  gestor = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
  gestor2 = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
  vizinho = (await entrar(amb.app, `${P}vizinho`, SENHA)).sessao!;
}, 120_000);

afterAll(async () => {
  for (const [nome, original] of originais) proto[nome] = original;
  if (!amb) return;
  const db = amb.deps.banco.db;
  await db.execute(sql`DELETE FROM plan_boards WHERE name LIKE ${`${MARCA}%`}`);
  await db.execute(sql`DELETE FROM plan_plans WHERE title LIKE ${`${MARCA}%`}`);
  await db.execute(sql`DELETE FROM plan_diagrams WHERE title LIKE ${`${MARCA}%`}`);
  await db.execute(sql`DELETE FROM plan_templates WHERE name LIKE ${`${MARCA}%`}`);
  await limparFixtures(db, P);
  await amb.encerrar();
});

describe('seg2-01: etiquetas enormes não travam o processo', () => {
  it('199 mil caracteres no cartão: 400 com mensagem própria na hora, e o painel do vizinho não espera', async () => {
    const q = await criarQuadro('etiquetas');
    const etiquetas = Array.from({ length: 49_397 }, (_, i) => i.toString(36)).join(',');
    const t0 = performance.now();
    const [r, painel] = await Promise.all([
      app(gestor, 'POST', `${PL}/quadros/${q.id}/cartoes`, {
        titulo: 'Cartão',
        colunaId: q.colunas[0],
        etiquetas,
      }),
      app(vizinho, 'GET', `${PL}/painel`),
    ]);
    const ms = performance.now() - t0;
    expect(r.statusCode, r.body).toBe(400);
    expect(r.json<{ erro: string }>().erro).toBe('etiquetas_entrada');
    expect(painel.statusCode).toBe(200);
    expect(ms).toBeLessThan(1500);
  });
});

describe('seg2-02: criações simultâneas de quadro', () => {
  it('12 ao mesmo tempo, com membros: todas 200 (antes, impasse 1213 → 500) e cada uma com os 3 membros', async () => {
    const rs = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        app(i % 2 ? gestor2 : gestor, 'POST', `${PL}/quadros`, { nome: `${MARCA} paralelo ${i}`, membros }),
      ),
    );
    expect(rs.map((r) => r.statusCode)).toEqual(Array(12).fill(200));
    for (const r of rs) {
      const [n] = await linhas<{ n: number }>(
        sql`SELECT COUNT(*) AS n FROM plan_board_members WHERE board_id = ${r.json<{ id: number }>().id}`,
      );
      expect(Number(n!.n)).toBe(3);
    }
  });
});

describe('seg2-03: links dos nós que viram //host', () => {
  it('sem tela equivalente (vão ao Início), em vez de sair do portal', () => {
    const links = [
      './/evil.example/phish',
      './\\evil.example/phish',
      'index.php/..//evil.example/x',
      './/',
      './pagina?x=1',
    ];
    const mapa = linksDosNos({ nodes: links.map((link) => ({ link })) }, () => '/app/');
    expect(mapa['.//evil.example/phish']).toBeNull();
    expect(mapa['./\\evil.example/phish']).toBeNull();
    expect(mapa['index.php/..//evil.example/x']).toBeNull();
    expect(mapa['./']).toBeUndefined();
    expect(mapa['./pagina?x=1']).toBe('/pagina?x=1');
  });
});

describe('seg2-04: salvar o desenho com outro Content-Type', () => {
  it('text/plain com JSON: processado como o php://input; vazio: 400 "JSON inválido." (antes, 500)', async () => {
    const r0 = await app(gestor, 'POST', `${PL}/diagramas`, { titulo: `${MARCA} texto` });
    const id = r0.json<{ id: number }>().id;
    const corpo = JSON.stringify({
      dados: { nodes: [{ id: 'n1', type: 'process', text: 'A' }] },
      versaoBase: 1,
    });
    const r = await app(gestor, 'PUT', `${PL}/diagramas/${id}/desenho`, corpo, {
      'content-type': 'text/plain',
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json<{ versao: number }>().versao).toBe(2);
    const vazio = await app(gestor, 'PUT', `${PL}/diagramas/${id}/desenho`, '', {
      'content-type': 'text/plain',
    });
    expect(vazio.statusCode, vazio.body).toBe(400);
    expect(vazio.json<{ erro: string }>().erro).toBe('json');
  });
});

describe('fid2-01: o teto das etiquetas conta caracteres, como a coluna', () => {
  it('cartão com 255 caracteres de emoji passa (antes, 422); 256, 422', async () => {
    const q = await criarQuadro('emoji');
    const base = Array.from({ length: 6 }, (_, i) => `${'🚀'.repeat(39)}${i + 1}`);
    const cabe = [...base, 'a'.repeat(9)].join(',');
    expect([...cabe].length).toBe(255);
    const r = await app(gestor, 'POST', `${PL}/quadros/${q.id}/cartoes`, {
      titulo: 'Cabe',
      colunaId: q.colunas[0],
      etiquetas: cabe,
    });
    expect(r.statusCode, r.body).toBe(200);
    const [g] = await linhas<{ n: number }>(
      sql`SELECT CHAR_LENGTH(labels) AS n FROM plan_board_cards WHERE board_id = ${q.id}`,
    );
    expect(Number(g!.n)).toBe(255);
    const passa = [...base, 'a'.repeat(10)].join(',');
    const r2 = await app(gestor, 'POST', `${PL}/quadros/${q.id}/cartoes`, {
      titulo: 'Passa',
      colunaId: q.colunas[0],
      etiquetas: passa,
    });
    expect(r2.statusCode).toBe(422);
  });

  it('quadro com 449 caracteres de etiquetas (como o PHP grava): criar e editar passam', async () => {
    const etiquetas = Array.from(
      { length: 30 },
      (_, i) => `🔴🟢🔵 etiqueta${String(i).padStart(2, '0')}`,
    ).join(',');
    expect([...etiquetas].length).toBe(449);
    const r = await app(gestor, 'POST', `${PL}/quadros`, { nome: `${MARCA} emoji quadro`, etiquetas });
    expect(r.statusCode, r.body).toBe(200);
    const id = r.json<{ id: number }>().id;
    const e = await app(gestor, 'PUT', `${PL}/quadros/${id}`, { nome: `${MARCA} emoji quadro 2`, etiquetas });
    expect(e.statusCode, e.body).toBe(200);
  });
});

describe('fid2-03: custo acima do DECIMAL(12,2) num modelo de plano', () => {
  it('gravar o modelo: 422; plano de um modelo assim já gravado (pelo PHP): 422, não 500', async () => {
    const conteudo = '{"items":[{"kind":"action","title":"Ação cara","cost":99999999999}]}';
    const m = await app(gestor, 'POST', `${PL}/modelos`, { tipo: 'plan', nome: `${MARCA} caro`, conteudo });
    expect(m.statusCode, m.body).toBe(422);
    expect(m.json<{ erro: string }>().erro).toBe('custo_grande');
    const dados =
      '{"kind":"work_plan","items":[{"kind":"goal","title":"Meta","children":[{"kind":"action","title":"Cara","cost":99999999999}]}]}';
    await amb.deps.banco.db.execute(
      sql`INSERT INTO plan_templates (kind, name, data, is_builtin, active, sort_order) VALUES ('plan', ${`${MARCA} caro gravado`}, ${dados}, 0, 1, 0)`,
    );
    const [t] = await linhas<{ id: number }>(
      sql`SELECT id FROM plan_templates WHERE name = ${`${MARCA} caro gravado`}`,
    );
    const p = await app(gestor, 'POST', `${PL}/planos`, {
      titulo: `${MARCA} plano caro`,
      modeloId: Number(t!.id),
    });
    expect(p.statusCode, p.body).toBe(422);
    const [n] = await linhas<{ n: number }>(
      sql`SELECT COUNT(*) AS n FROM plan_plans WHERE title = ${`${MARCA} plano caro`}`,
    );
    expect(Number(n!.n)).toBe(0);
  });
});

describe('carga2-01: miniaturas dos modelos de diagrama', () => {
  it('modelo largo: "Novo diagrama" e a lista de modelos respondem rápido, sem o SVG gigante', async () => {
    const nos = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `n${i}`,
        type: 'process',
        x: i * 20,
        y: 0,
        w: 10,
        h: 10,
        text: 'W'.repeat(2000),
      }));
    for (const [nome, n] of [
      ['largo 245', 245],
      ['largo 120', 120],
    ] as const) {
      await amb.deps.banco.db.execute(
        sql`INSERT INTO plan_templates (kind, name, data, is_builtin, active, sort_order) VALUES ('diagram', ${`${MARCA} ${nome}`}, ${JSON.stringify({ nodes: nos(n), edges: [] })}, 0, 1, 0)`,
      );
    }
    const t0 = performance.now();
    const r = await app(gestor, 'GET', `${PL}/diagramas/modelos`);
    const ms = performance.now() - t0;
    expect(r.statusCode).toBe(200);
    expect(r.body.length).toBeLessThan(5_000_000);
    const largos = r
      .json<{ modelos: { nome: string; miniatura: string | null }[] }>()
      .modelos.filter((m) => m.nome.startsWith(MARCA));
    expect(largos.map((m) => m.miniatura)).toEqual([null, null]);
    expect(ms).toBeLessThan(2000);
    const l = await app(gestor, 'GET', `${PL}/modelos?tipo=diagram`);
    expect(l.statusCode).toBe(200);
    expect(l.body.length).toBeLessThan(5_000_000);
  });
});

describe('carga2-02: criar cartão ao mesmo tempo que mover e reordenar', () => {
  it('20 pares criar×reordenar e 20 criar×mover: todos 200 (antes, impasse → 500)', async () => {
    const q = await criarQuadro('impasse');
    for (let i = 0; i < 10; i++)
      await app(gestor, 'POST', `${PL}/quadros/${q.id}/cartoes`, {
        titulo: `Base ${i}`,
        colunaId: q.colunas[0],
      });
    const contagem: Record<number, number> = {};
    for (let i = 0; i < 20; i++) {
      const est = (await app(gestor, 'GET', `${PL}/quadros/${q.id}/estado`)).json<{
        cartoes: { id: number; colunaId: number }[];
      }>();
      const daPrimeira = est.cartoes.filter((c) => c.colunaId === q.colunas[0]).map((c) => c.id);
      const rs = await Promise.all([
        app(gestor, 'POST', `${PL}/quadros/${q.id}/cartoes`, { titulo: `Novo ${i}`, colunaId: q.colunas[0] }),
        app(gestor2, 'POST', `${PL}/quadros/${q.id}/colunas/reordenar`, { ids: [...q.colunas].reverse() }),
        app(gestor, 'POST', `${PL}/quadros/${q.id}/cartoes`, {
          titulo: `Novo b ${i}`,
          colunaId: q.colunas[0],
        }),
        app(gestor2, 'POST', `${PL}/cartoes/${daPrimeira[0]}/mover`, {
          colunaId: q.colunas[0],
          ids: [...daPrimeira.slice(1), daPrimeira[0]],
        }),
      ]);
      for (const r of rs) contagem[r.statusCode] = (contagem[r.statusCode] ?? 0) + 1;
    }
    expect(contagem).toEqual({ 200: 80 });
  }, 120_000);
});

describe('carga2-03: vagas do salvar e do salvar como modelo', () => {
  it('a vaga da pessoa vale em todo salvar (um de cada vez); sem "sempre", abaixo de 256 KB passa', () => {
    const c = new CargaDiagramas();
    const a = c.entrar(7, 100, true);
    expect(typeof a).toBe('function');
    // vc-carga-01 (correção das correções): a recusa diz o que segura a vaga — aqui, outro
    // salvamento abaixo do limiar ('salvamento'), não um diagrama grande ('pessoa')
    expect(c.entrar(7, 100, true)).toBe('salvamento');
    expect(typeof c.entrar(8, 100, true)).toBe('function');
    expect(typeof c.entrar(7, 100)).toBe('function');
    if (typeof a === 'function') a();
    expect(typeof c.entrar(7, 100, true)).toBe('function');
  });

  it('salvar como modelo com corpo acima de 512 KB: 413 com a mensagem do tamanho do modelo, sem trabalho', async () => {
    const r0 = await app(gestor, 'POST', `${PL}/diagramas`, { titulo: `${MARCA} grande` });
    const id = r0.json<{ id: number }>().id;
    const nodes = Array.from({ length: 300 }, (_, i) => ({
      id: `n${i}`,
      type: 'process',
      text: 'x'.repeat(2000),
    }));
    const t0 = performance.now();
    const r = await app(gestor, 'POST', `${PL}/diagramas/${id}/modelo`, {
      nome: `${MARCA} modelo grande`,
      dados: { nodes, edges: [] },
    });
    expect(r.statusCode, r.body.slice(0, 200)).toBe(413);
    expect(r.json<{ mensagem: string }>().mensagem).toContain('512 KB');
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe('carga2-04: mover item entre 2 000 irmãos', () => {
  it('menos de 30 consultas (antes, 2 012) e a numeração completa', async () => {
    const r = await app(gestor, 'POST', `${PL}/planos`, { titulo: `${MARCA} plano grande` });
    expect(r.statusCode, r.body).toBe(200);
    const plano = r.json<{ id: number }>().id;
    const valores = sql.join(
      Array.from({ length: 2000 }, (_, i) => sql`(${plano}, 'action', ${`Item ${i}`}, ${i})`),
      sql`, `,
    );
    await amb.deps.banco.db.execute(
      sql`INSERT INTO plan_plan_items (plan_id, kind, title, sort_order) VALUES ${valores}`,
    );
    const ordem = async () =>
      (
        await linhas<{ id: number; o: number }>(
          sql`SELECT id, sort_order AS o FROM plan_plan_items WHERE plan_id = ${plano} ORDER BY sort_order, id`,
        )
      ).map((l) => ({ id: Number(l.id), o: Number(l.o) }));
    const antes = await ordem();
    const c0 = consultas;
    const m = await app(gestor, 'POST', `${PL}/itens/${antes[0]!.id}/mover`, { direcao: 'down' });
    const gastas = consultas - c0;
    expect(m.statusCode, m.body.slice(0, 200)).toBe(200);
    const depois = await ordem();
    expect(depois.map((x) => x.id).slice(0, 3)).toEqual([antes[1]!.id, antes[0]!.id, antes[2]!.id]);
    expect(depois.map((x) => x.o)).toEqual(depois.map((_, i) => i));
    expect(gastas).toBeLessThan(40);
  }, 60_000);
});

describe('carga2-05: recálculo em lote ao mesmo tempo', () => {
  it('duas execuções com --aplicar: uma linha de auditoria por plano (antes, duas)', async () => {
    const planos: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await app(gestor, 'POST', `${PL}/planos`, { titulo: `${MARCA} recálculo ${i}` });
      const id = r.json<{ id: number }>().id;
      planos.push(id);
      await amb.deps.banco.db.execute(
        sql`INSERT INTO plan_plan_items (plan_id, kind, title, sort_order, status, progress) VALUES (${id}, 'action', 'Feita', 0, 'done', 100), (${id}, 'action', 'Aberta', 1, 'pending', 0)`,
      );
    }
    await amb.deps.banco.db.execute(
      sql`UPDATE plan_plans SET progress = 0 WHERE id IN (${sql.join(
        planos.map((p) => sql`${p}`),
        sql`, `,
      )})`,
    );
    const saida = { linha: () => undefined, erro: () => undefined };
    const rcs = await Promise.all([
      recalcularEmLote(amb.deps.banco.db, ['--aplicar'], saida),
      recalcularEmLote(amb.deps.banco.db, ['--aplicar'], saida),
    ]);
    expect(rcs).toEqual([0, 0]);
    const aud = await linhas<{ e: string; n: number }>(
      sql`SELECT entity_id AS e, COUNT(*) AS n FROM audit_log WHERE action LIKE '%plan_progress_recalculated' AND entity_id IN (${sql.join(
        planos.map((p) => sql`${String(p)}`),
        sql`, `,
      )}) GROUP BY entity_id`,
    );
    expect(aud.map((a) => Number(a.n))).toEqual([1, 1, 1, 1]);
    const [p] = await linhas<{ progress: number }>(
      sql`SELECT progress FROM plan_plans WHERE id = ${planos[0]}`,
    );
    expect(Number(p!.progress)).toBe(50);
  }, 60_000);
});
