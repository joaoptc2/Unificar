/**
 * Tetos do trabalho pesado dos diagramas no processo único do Node —
 * seg1-02, carga1-01 e carga1-02 da revisão (docs/porte-planejamento.md,
 * "Revisão, rodada 1" e XPL31). O que se mede aqui é o laço de eventos (o
 * atraso que um pedido barato de outra pessoa sentiria), não só o tempo da
 * resposta:
 *  - salvar um desenho montado de propósito (900 nós de 20 000 px com 1000
 *    palavras cada, ~1,8 MB): antes, ~20 s de laço parado (a quebra de linhas
 *    quadrática); agora a quebra é linear e a miniatura sabidamente grande
 *    nem é desenhada;
 *  - a lista com dezenas de diagramas sem miniatura (grandes demais): antes,
 *    cada abertura refazia até 40 desenhos e os jogava fora; agora a
 *    miniatura grande fica lembrada por versão e o que sobra para no
 *    orçamento de tempo do pedido. Correção das correções (carga1-02): o
 *    teste conta os desenhos (miniaturaDoDiagrama embrulhada num vi.fn) e as
 *    consultas à lembrança — o tempo sozinho não pegava a volta do defeito,
 *    porque o orçamento de 250 ms escondia o redesenho a cada abertura;
 *  - o diagrama grande em processamento ocupa uma vaga da pessoa (429) e do
 *    processo (503), com Retry-After;
 *  - o "mudou?" do salvar compara direto o texto que o processo gravou e, no
 *    texto que não é canônico (gravado por outro caminho), recodifica como o PHP.
 * Dados fictícios (e-mails @example.com).
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { planDiagrams } from '@unificar/db';
import { decodificarDiagrama, miniaturaDoDiagrama } from '@unificar/diagramas';
import type * as Diagramas from '@unificar/diagramas';
import { Planejamento } from '@unificar/shared';
import { CargaDiagramas, cargaDeDiagramas } from '../../src/modulos/planejamento/cargaDiagramas';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { gerarDiagramas } from '../apoio/planejamentoVolume';

// carga1-02 (correção das correções): cada desenho de miniatura contado — a mesma função, embrulhada
vi.mock('@unificar/diagramas', async (original) => {
  const m = await original<typeof Diagramas>();
  return { ...m, miniaturaDoDiagrama: vi.fn(m.miniaturaDoDiagrama) };
});
const desenhos = vi.mocked(miniaturaDoDiagrama);

const M = Planejamento.MENSAGENS_PLANEJAMENTO;
const L = Planejamento.LIMITES_PLANEJAMENTO;
const P = 'tpla9c_';
const SENHA = 'Senha@Forte1';
const PL = `${API}/planejamento`;
const MARCA = 'Carga-W8R';
const TODAS = [
  'dashboard.view',
  'plans.view', 'diagrams.view', 'diagrams.create', 'diagrams.edit', 'diagrams.delete', 'diagrams.export',
]; // prettier-ignore

let amb: AmbienteTeste;
let sessao: Sessao;
let uid = 0;

async function pedir(method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  const s = comSessao(sessao);
  return amb.app.inject({
    method,
    url,
    cookies: s.cookies,
    headers: { ...s.headers, 'content-type': 'application/json' },
    ...(payload !== undefined
      ? { payload: typeof payload === 'string' ? payload : JSON.stringify(payload) }
      : {}),
  });
}

/** O pedido e o maior atraso do laço de eventos enquanto ele roda (ms). */
async function medir<T>(f: () => Promise<T>): Promise<{ r: T; ms: number; laçoMaxMs: number }> {
  const h = monitorEventLoopDelay({ resolution: 10 });
  h.enable();
  const t0 = performance.now();
  const r = await f();
  const ms = performance.now() - t0;
  h.disable();
  return { r, ms, laçoMaxMs: h.max / 1e6 };
}

/** O desenho do achado carga1-01: 900 nós largos, cada um com 1000 palavras numa linha só. */
function desenhoLargo() {
  return {
    canvas: { w: 20000, h: 20000 },
    nodes: Array.from({ length: 900 }, (_, i) => ({
      id: `n${i}`,
      type: 'process',
      x: 0,
      y: i * 22,
      w: 20000,
      h: 20,
      text: 'a '.repeat(1000),
    })),
    edges: [],
  };
}

async function novoDiagrama(titulo: string): Promise<number> {
  const r = await pedir('POST', `${PL}/diagramas`, { titulo, tipo: 'flowchart', publico: true });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<{ id: number }>().id;
}

async function limpar() {
  await amb.deps.banco.db.execute(sql`DELETE FROM plan_diagrams WHERE title LIKE ${`%${MARCA}%`}`);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.db;
  await limpar();
  await limparFixtures(db, P);
  const hash = await gerarHashSenha(SENHA);
  uid = await criarUsuario(db, {
    username: `${P}gestor`,
    hash,
    email: `${P}gestor@example.com`,
    nome: 'Pessoa Carga',
  });
  await conceder(db, 'user', uid, 'planejamento', TODAS);
  await limparTentativas(amb.deps);
  const e = await entrar(amb.app, `${P}gestor`, SENHA);
  if (!e.sessao) throw new Error('login falhou');
  sessao = e.sessao;
}, 120_000);

afterAll(async () => {
  if (!amb) return;
  await limpar();
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
});

describe('carga1-01: desenho montado de propósito', () => {
  it('salvar, abrir a lista, exportar e restaurar sem parar o laço por segundos', async () => {
    const id = await novoDiagrama(`Largo ${MARCA}`);
    const corpo = JSON.stringify({ titulo: `Largo ${MARCA}`, dados: desenhoLargo(), versaoBase: 1 });
    expect(corpo.length).toBeGreaterThan(1_800_000);
    const salvar = await medir(() => pedir('PUT', `${PL}/diagramas/${id}/desenho`, corpo));
    expect(salvar.r.statusCode, salvar.r.body).toBe(200);
    // antes: ~20 s de laço parado (a quebra quadrática na miniatura); o teto aqui é folgado
    expect(salvar.laçoMaxMs, `salvar: ${Math.round(salvar.ms)} ms`).toBeLessThan(4000);
    const [linha] = await amb.deps.banco.db
      .select({ v: planDiagrams.currentVersion, mini: planDiagrams.thumbnailSvg })
      .from(planDiagrams)
      .where(eq(planDiagrams.id, id));
    expect(linha).toEqual({ v: 2, mini: null });
    expect(cargaDeDiagramas(amb.deps).grandes.tem(id, 2)).toBe(true);

    desenhos.mockClear();
    const lista = await medir(() =>
      pedir('GET', `${PL}/diagramas?busca=${encodeURIComponent(`Largo ${MARCA}`)}`),
    );
    expect(lista.r.statusCode).toBe(200);
    expect(lista.laçoMaxMs, `lista: ${Math.round(lista.ms)} ms`).toBeLessThan(1000);
    // a lembrança é consultada: a miniatura sabidamente grande desta versão não é refeita
    expect(desenhos).not.toHaveBeenCalled();
    const exportar = await medir(() => pedir('GET', `${PL}/diagramas/${id}/exportar`));
    expect(exportar.r.statusCode).toBe(200);
    expect(exportar.laçoMaxMs, `exportar: ${Math.round(exportar.ms)} ms`).toBeLessThan(4000);
    const restaurar = await medir(() => pedir('POST', `${PL}/diagramas/${id}/restaurar`, { versao: 2 }));
    expect(restaurar.r.statusCode, restaurar.r.body).toBe(200);
    expect(restaurar.laçoMaxMs, `restaurar: ${Math.round(restaurar.ms)} ms`).toBeLessThan(4000);
  }, 120_000);
});

describe('seg1-02 e carga1-02: a lista com diagramas sem miniatura', () => {
  it('cada abertura para no orçamento; a miniatura grande lembrada não é refeita', async () => {
    const db = amb.deps.banco.db;
    // 12 diagramas legítimos de 2000 nós (miniatura acima de 256 KB: NULL, como o salvar deixaria)
    const { diagramas } = await gerarDiagramas(db, {
      semente: 31,
      quantos: 12,
      nos: [2000, 2000],
      usuarios: [uid],
      marca: `Lista ${MARCA}`,
    });
    const busca = `${PL}/diagramas?busca=${encodeURIComponent(`Lista ${MARCA}`)}`;
    const carga = cargaDeDiagramas(amb.deps);
    let aberturas = 0;
    while (!diagramas.every((id) => carga.grandes.tem(id, 1)) && aberturas < 30) {
      const m = await medir(() => pedir('GET', busca));
      expect(m.r.statusCode).toBe(200);
      // o orçamento (250 ms) mais um desenho: nunca os segundos de antes (40 × 136 ms por abertura)
      expect(m.laçoMaxMs, `abertura ${aberturas}: ${Math.round(m.ms)} ms`).toBeLessThan(1500);
      aberturas++;
    }
    expect(aberturas).toBeGreaterThan(0);
    expect(diagramas.every((id) => carga.grandes.tem(id, 1))).toBe(true);
    // daqui em diante a lista não lê nem desenha nada: só o ícone (o mesmo null do PHP).
    // carga1-02: contados os desenhos e as idas à lembrança, não só o tempo (o orçamento de
    // 250 ms deixava passar um redesenho por abertura, ~300 ms, abaixo do teto de antes)
    const consultas = vi.spyOn(carga, 'miniatura');
    desenhos.mockClear();
    try {
      for (let i = 0; i < 2; i++) {
        const depois = await medir(() => pedir('GET', busca));
        const corpo = depois.r.json<{ diagramas: { id: number; miniatura: string | null }[] }>();
        expect(
          corpo.diagramas.filter((d) => diagramas.includes(d.id)).every((d) => d.miniatura === null),
        ).toBe(true);
        expect(depois.laçoMaxMs, `lista lembrada: ${Math.round(depois.ms)} ms`).toBeLessThan(400);
      }
      // o filtro da lista: a lembrada nem chega a ser lida do banco nem pedida à carga
      expect(consultas).not.toHaveBeenCalled();
      expect(desenhos).not.toHaveBeenCalled();
    } finally {
      consultas.mockRestore();
    }

    // e a própria carga consulta a lembrança: a mesma versão grande desenhada uma vez só
    const [linha] = await db
      .select({ data: planDiagrams.data })
      .from(planDiagrams)
      .where(eq(planDiagrams.id, diagramas[0]!));
    const dados = decodificarDiagrama(linha!.data);
    const nova = new CargaDiagramas();
    desenhos.mockClear();
    expect(nova.miniatura(dados, diagramas[0]!, 1)).toBeNull();
    expect(nova.miniatura(dados, diagramas[0]!, 1)).toBeNull();
    expect(desenhos).toHaveBeenCalledTimes(1);
    // outra versão do mesmo diagrama é desenhada de novo (pode ter mudado)
    expect(nova.miniatura(dados, diagramas[0]!, 2)).toBeNull();
    expect(desenhos).toHaveBeenCalledTimes(2);
  }, 180_000);
});

describe('XPL31: vagas do trabalho pesado', () => {
  it('a mesma pessoa com outro diagrama grande: 429; o processo cheio: 503; com Retry-After', async () => {
    const id = await novoDiagrama(`Vagas ${MARCA}`);
    const carga = cargaDeDiagramas(amb.deps);
    const grande = JSON.stringify({ dados: desenhoLargo() });
    const pequeno = JSON.stringify({ dados: { nodes: [{ id: 'a', text: 'pequeno' }] } });

    const minha = carga.entrar(uid, L.diagramaPesadoBytes + 1);
    expect(typeof minha).toBe('function');
    const r1 = await pedir('PUT', `${PL}/diagramas/${id}/desenho`, grande);
    expect(r1.statusCode).toBe(429);
    expect(r1.headers['retry-after']).toBe('5');
    expect(r1.json<{ mensagem: string }>().mensagem).toBe(M.diagramaPesadoEmAndamento);
    // carga2-03 (XPL36): todo salvar ocupa a vaga da pessoa — também o desenho pequeno
    const r0 = await pedir('PUT', `${PL}/diagramas/${id}/desenho`, pequeno);
    if (typeof minha === 'function') minha();
    expect(r0.statusCode).toBe(429);
    // sem a vaga ocupada, o pequeno passa (e não ocupa vaga do processo)
    expect((await pedir('PUT', `${PL}/diagramas/${id}/desenho`, pequeno)).statusCode).toBe(200);
    expect(carga.ocupadas).toBe(0);

    const outras = [uid + 100_001, uid + 100_002].map((o) => carga.entrar(o, L.diagramaPesadoBytes + 1));
    expect(carga.ocupadas).toBe(L.diagramasPesadosPorProcesso);
    const r2 = await pedir('PUT', `${PL}/diagramas/${id}/desenho`, grande);
    expect(r2.statusCode).toBe(503);
    expect(r2.headers['retry-after']).toBe('5');
    expect(r2.json<{ mensagem: string }>().mensagem).toBe(M.diagramasPesadosOcupado);
    for (const o of outras) if (typeof o === 'function') o();
    expect(carga.ocupadas).toBe(0);

    const r3 = await pedir('PUT', `${PL}/diagramas/${id}/desenho`, grande);
    expect(r3.statusCode, r3.body.slice(0, 200)).toBe(200);
    expect(carga.ocupadas).toBe(0);
  }, 120_000);
});

describe('seg1-02: o "mudou?" do salvar', () => {
  it('o texto gravado por este processo compara direto; o não canônico é recodificado como no PHP', async () => {
    const db = amb.deps.banco.db;
    const desenho = { nodes: [{ id: 'a', type: 'start', x: 10, y: 20, text: 'Início' }], edges: [] };
    const id = await novoDiagrama(`Mudou ${MARCA}`);
    const s1 = await pedir('PUT', `${PL}/diagramas/${id}/desenho`, { dados: desenho });
    expect(s1.json()).toMatchObject({ versao: 2, mudou: true });
    expect(cargaDeDiagramas(amb.deps).canonicos.tem(id, 2)).toBe(true);
    expect((await pedir('PUT', `${PL}/diagramas/${id}/desenho`, { dados: desenho })).json()).toMatchObject({
      versao: 2,
      mudou: false,
    });
    // gravado por outro caminho (fora deste processo), com espaços: não é o texto canônico
    const [l] = await db
      .select({ data: planDiagrams.data })
      .from(planDiagrams)
      .where(eq(planDiagrams.id, id));
    const solto = JSON.stringify(JSON.parse(l!.data), null, 2);
    await db.update(planDiagrams).set({ data: solto, currentVersion: 3 }).where(eq(planDiagrams.id, id));
    expect((await pedir('PUT', `${PL}/diagramas/${id}/desenho`, { dados: desenho })).json()).toMatchObject({
      versao: 3,
      mudou: false,
    });
  });
});
