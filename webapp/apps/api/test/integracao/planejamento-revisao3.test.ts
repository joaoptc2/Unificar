/**
 * Planejamento — correção das correções, no servidor (docs/porte-planejamento.md, "Revisão:
 * correção das correções"). Cada teste refaz o gesto do achado e falhou no código de antes:
 *  - carga2-03: o "Salvar como modelo" decide o trabalho pesado pelos bytes de fato lidos — com
 *    o corpo em pedaços (sem Content-Length) o teto do processo também recusa; e as conexões
 *    que a validação certamente mantém são contadas antes de decodificar e validar;
 *  - vc-carga-01: a vaga da pessoa presa por outro salvamento pequeno dá 429 com a mensagem
 *    certa ("Outro salvamento seu…"), não a do diagrama grande.
 * Dados fictícios (e-mails @example.com).
 */
import { Readable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { decodificarJson, validarDiagrama } from '@unificar/diagramas';
import type * as Diagramas from '@unificar/diagramas';
import { Planejamento } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { cargaDeDiagramas } from '../../src/modulos/planejamento/cargaDiagramas';
import { contagemPreviaDoModelo } from '../../src/modulos/planejamento/diagramas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

// o trabalho de decodificar e validar o desenho do modelo, contado (as mesmas funções, embrulhadas)
vi.mock('@unificar/diagramas', async (original) => {
  const m = await original<typeof Diagramas>();
  return { ...m, decodificarJson: vi.fn(m.decodificarJson), validarDiagrama: vi.fn(m.validarDiagrama) };
});
const decodificacoes = vi.mocked(decodificarJson);
const validacoes = vi.mocked(validarDiagrama);

const M = Planejamento.MENSAGENS_PLANEJAMENTO;
const L = Planejamento.LIMITES_PLANEJAMENTO;
const P = 'plrv3_';
const SENHA = 'Senha@Forte1';
const PL = `${API}/planejamento`;
const MARCA = 'Revisão 3 fictícia';

let amb: AmbienteTeste;
let gestor: Sessao;
let uid = 0;

type Metodo = 'GET' | 'POST' | 'PUT';
async function app(method: Metodo, url: string, payload?: unknown, cabecalhos: Record<string, string> = {}) {
  const c = comSessao(gestor);
  return amb.app.inject({
    method,
    url,
    cookies: c.cookies,
    headers: { ...c.headers, 'content-type': 'application/json', ...cabecalhos },
    ...(payload !== undefined
      ? {
          payload:
            typeof payload === 'string' || payload instanceof Readable ? payload : JSON.stringify(payload),
        }
      : {}),
  });
}

/** O corpo da sonda do achado: 200 nós e 1 170 conexões de 50 pontos (~500 KB, abaixo dos 528 KB). */
function corpoLargo(nome: string): string {
  const nodes = Array.from({ length: 200 }, (_, i) => ({
    id: `n${i}`,
    type: 'process',
    x: i,
    y: i,
    text: `Nó ${i}`,
  }));
  const edges = Array.from({ length: 1170 }, (_, i) => ({
    from: `n${i % 200}`,
    to: `n${(i * 7 + 1) % 200}`,
    points: Array.from({ length: 50 }, (_, k) => [k, k + 1]),
  }));
  return JSON.stringify({ nome, dados: { nodes, edges } });
}

/** O mesmo corpo em pedaços, sem Content-Length (Transfer-Encoding: chunked). */
function emPedacos(corpo: string): Readable {
  const b = Buffer.from(corpo);
  const t = Math.ceil(b.length / 3);
  return Readable.from([b.subarray(0, t), b.subarray(t, 2 * t), b.subarray(2 * t)]);
}

async function novoDiagrama(titulo: string): Promise<number> {
  const r = await app('POST', `${PL}/diagramas`, {
    titulo: `${MARCA} ${titulo}`,
    tipo: 'flowchart',
    publico: true,
  });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<{ id: number }>().id;
}

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  const hash = await gerarHashSenha(SENHA);
  uid = await criarUsuario(db, { username: `${P}gestor`, hash, email: `${P}gestor@example.com` });
  await conceder(db, 'user', uid, 'planejamento', [
    'dashboard.view',
    'plans.view',
    'diagrams.view',
    'diagrams.create',
    'diagrams.edit',
    'templates.view',
    'templates.create',
    'templates.edit',
  ]);
  await limparTentativas(amb.deps);
  gestor = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
}, 120_000);

afterAll(async () => {
  if (!amb) return;
  const db = amb.deps.banco.db;
  await db.execute(sql`DELETE FROM plan_diagrams WHERE title LIKE ${`${MARCA}%`}`);
  await db.execute(sql`DELETE FROM plan_templates WHERE name LIKE ${`${MARCA}%`}`);
  await limparFixtures(db, P);
  await amb.encerrar();
});

describe('carga2-03: o teto do "Salvar como modelo" pelos bytes de fato lidos', () => {
  it('corpo grande em pedaços (sem Content-Length) com o processo cheio: 503 com Retry-After, como com o cabeçalho', async () => {
    const id = await novoDiagrama('modelo em pedaços');
    const carga = cargaDeDiagramas(amb.deps);
    const corpo = corpoLargo(`${MARCA} largo`);
    expect(Buffer.byteLength(corpo)).toBeGreaterThan(L.diagramaPesadoBytes);
    const outras = [uid + 200_001, uid + 200_002].map((o) => carga.entrar(o, L.diagramaPesadoBytes + 1));
    try {
      expect(carga.ocupadas).toBe(L.diagramasPesadosPorProcesso);
      const comCabecalho = await app('POST', `${PL}/diagramas/${id}/modelo`, corpo);
      expect(comCabecalho.statusCode).toBe(503);
      // antes: sem Content-Length os bytes valiam 0, só a vaga da pessoa contava — e o corpo
      // de ~500 KB era decodificado e validado com o processo já no teto
      const semCabecalho = await app('POST', `${PL}/diagramas/${id}/modelo`, emPedacos(corpo), {
        'transfer-encoding': 'chunked',
      });
      expect(semCabecalho.statusCode, semCabecalho.body.slice(0, 200)).toBe(503);
      expect(semCabecalho.headers['retry-after']).toBe('5');
      expect(semCabecalho.json<{ mensagem: string }>().mensagem).toBe(M.diagramasPesadosOcupado);
      // o corpo pequeno em pedaços não é tratado como pesado: passa com o processo cheio
      const pequeno = JSON.stringify({
        nome: `${MARCA} pequeno`,
        dados: { nodes: [{ id: 'a', type: 'start', text: 'Início' }], edges: [] },
      });
      const r = await app('POST', `${PL}/diagramas/${id}/modelo`, emPedacos(pequeno), {
        'transfer-encoding': 'chunked',
      });
      expect(r.statusCode, r.body.slice(0, 200)).toBe(200);
    } finally {
      for (const o of outras) if (typeof o === 'function') o();
    }
    expect(carga.ocupadas).toBe(0);
  }, 60_000);

  it('conexões acima de 800 que a validação certamente mantém: 422 antes de decodificar e validar', async () => {
    const id = await novoDiagrama('modelo com conexões demais');
    decodificacoes.mockClear();
    validacoes.mockClear();
    const r = await app('POST', `${PL}/diagramas/${id}/modelo`, corpoLargo(`${MARCA} conexões`));
    expect(r.statusCode, r.body.slice(0, 200)).toBe(422);
    expect(r.json<{ mensagem: string }>().mensagem).toBe(M.modeloDiagramaArestasDemais);
    expect(decodificacoes).not.toHaveBeenCalled();
    expect(validacoes).not.toHaveBeenCalled();
  });

  it('a contagem prévia é um limite inferior: conexões soltas e ids numéricos ficam para a validação', async () => {
    const id = await novoDiagrama('modelo com conexões soltas');
    // 900 conexões, 850 para nós que não existem: a validação mantém 50 — o modelo é gravado
    const nodes = Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`, type: 'process', text: `Nó ${i}` }));
    const soltas = Array.from({ length: 900 }, (_, i) => ({
      from: 'n0',
      to: i < 50 ? `n${(i % 9) + 1}` : `x${i}`,
    }));
    expect(contagemPreviaDoModelo({ nodes, edges: soltas })).toEqual({ nos: 10, arestas: 50 });
    const r1 = await app('POST', `${PL}/diagramas/${id}/modelo`, {
      nome: `${MARCA} soltas`,
      dados: { nodes, edges: soltas },
    });
    expect(r1.statusCode, r1.body.slice(0, 200)).toBe(200);
    // ids numéricos (o PHP os aceita como texto): fora da contagem prévia, a validação recusa
    const numericos = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, type: 'process', text: `Nó ${i}` }));
    const ligacoes = Array.from({ length: 801 }, (_, i) => ({ from: (i % 5) + 1, to: ((i + 1) % 5) + 1 }));
    expect(contagemPreviaDoModelo({ nodes: numericos, edges: ligacoes })).toEqual({ nos: 5, arestas: 0 });
    validacoes.mockClear();
    const r2 = await app('POST', `${PL}/diagramas/${id}/modelo`, {
      nome: `${MARCA} numéricos`,
      dados: { nodes: numericos, edges: ligacoes },
    });
    expect(r2.statusCode, r2.body.slice(0, 200)).toBe(422);
    expect(r2.json<{ mensagem: string }>().mensagem).toBe(M.modeloDiagramaArestasDemais);
    expect(validacoes).toHaveBeenCalled();
  });

  it('o que o PHP não decodificaria (UTF-16 sem par) usa o desenho gravado: sem recusa prévia pelo corpo', async () => {
    const id = await novoDiagrama('modelo com texto quebrado');
    const nodes = Array.from({ length: 401 }, (_, i) => ({ id: `n${i}`, type: 'process', text: `Nó ${i}` }));
    nodes[0]!.text = 'quebrado \ud800';
    expect(contagemPreviaDoModelo({ nodes, edges: [] })).toBeNull();
    // antes: 422 "401 elementos" pelo corpo; o json_decode do PHP recusaria o JSON e o modelo
    // sairia do desenho gravado (vazio), dentro dos limites
    const r = await app('POST', `${PL}/diagramas/${id}/modelo`, {
      nome: `${MARCA} quebrado`,
      dados: { nodes, edges: [] },
    });
    expect(r.statusCode, r.body.slice(0, 200)).toBe(200);
  });
});

describe('vc-carga-01: a recusa diz o que segura a vaga da pessoa', () => {
  it('outro salvamento pequeno em andamento: 429 "Outro salvamento seu…"; outro diagrama grande: a mensagem dele', async () => {
    const id = await novoDiagrama('vaga da pessoa');
    const carga = cargaDeDiagramas(amb.deps);
    const pequeno = { dados: { nodes: [{ id: 'a', type: 'start', text: 'Início' }], edges: [] } };

    const salvando = carga.entrar(uid, 1_000, true);
    expect(typeof salvando).toBe('function');
    try {
      const r = await app('PUT', `${PL}/diagramas/${id}/desenho`, pequeno);
      expect(r.statusCode).toBe(429);
      expect(r.headers['retry-after']).toBe('5');
      expect(r.json<{ mensagem: string }>().mensagem).toBe(M.salvamentoEmAndamento);
      const m = await app('POST', `${PL}/diagramas/${id}/modelo`, { nome: `${MARCA} vaga`, ...pequeno });
      expect(m.statusCode).toBe(429);
      expect(m.json<{ mensagem: string }>().mensagem).toBe(M.salvamentoEmAndamento);
    } finally {
      if (typeof salvando === 'function') salvando();
    }

    const grande = carga.entrar(uid, L.diagramaPesadoBytes + 1);
    expect(typeof grande).toBe('function');
    try {
      const r = await app('PUT', `${PL}/diagramas/${id}/desenho`, pequeno);
      expect(r.statusCode).toBe(429);
      expect(r.json<{ mensagem: string }>().mensagem).toBe(M.diagramaPesadoEmAndamento);
    } finally {
      if (typeof grande === 'function') grande();
    }

    // sem nada preso, o salvar passa; a vaga é solta no fim (o próximo também passa)
    expect((await app('PUT', `${PL}/diagramas/${id}/desenho`, pequeno)).statusCode).toBe(200);
    expect((await app('PUT', `${PL}/diagramas/${id}/desenho`, pequeno)).statusCode).toBe(200);
    expect(carga.ocupadas).toBe(0);
  });
});
