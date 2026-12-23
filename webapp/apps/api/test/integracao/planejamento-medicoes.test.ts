/**
 * Medições do Planejamento com volume (docs/porte-planejamento.md §16.6,
 * etapa Integrar). Só roda com MEDIR_PLANEJAMENTO=1 (fica pulado no `pnpm
 * test`); MEDIR_PLANEJAMENTO_SAIDA=<arquivo> grava uma linha JSON por medição
 * (só números).
 *
 * Numa cópia do banco do ambiente de testes (scripts/ambiente-testes.php) com
 * volume fictício por cima: 3 000 planos (um deles com 2 000 itens em 4
 * níveis), 300 quadros (um com 1 000 cartões e comentários), 200 diagramas
 * (um de 2 000 nós) e modelos. O mesmo gesto no app (inject, no mesmo
 * processo, com a sessão de teste.planejamento) e no PHP vivo (`php -S` com
 * memory_limit = 256M e max_execution_time = 120, os da produção). Do app:
 * tempo (p50/p95 de N pedidos), consultas ao banco por pedido (contadas nas
 * conexões do mysql2 do processo), o pico do heap durante o pedido acima do
 * que estava vivo e o tamanho da resposta. Do PHP: o tempo e o pico de
 * memória do pedido (memory_get_peak_usage, por um auto_prepend_file só da
 * medição).
 */
import { execFile } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import mysqlCore from 'mysql2';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { codificarDiagrama } from '@unificar/diagramas';
import { recalcularEmLote } from '../../src/planejamentoRecalcular';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { apagarBanco, bancoDaCopia, nomeDaCopia } from '../apoio/nucleo';
import {
  diagramaGrande,
  gerarDiagramas,
  gerarModelos,
  gerarPlanos,
  gerarQuadros,
} from '../apoio/planejamentoVolume';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const MEDIR = process.env.MEDIR_PLANEJAMENTO === '1';
const SAIDA = process.env.MEDIR_PLANEJAMENTO_SAIDA;
const BANCO = nomeDaCopia('plamed');
const PL = `${API}/planejamento`;
const exec = promisify(execFile);

let amb: AmbienteTeste;
let banco: Banco;
let sessao: Sessao;
let php: ServidorPhp;
let cliente: ClientePhp;
let pasta: string;
let memPhp: string;
const ids = { planoGrande: 0, item: 0, quadroGrande: 0, cartao: 0, diagramaGrande: 0, coluna2: 0 };

// ---- consultas por pedido: toda query/execute das conexões do mysql2 deste processo
let consultas = 0;
const proto = (mysqlCore as unknown as { Connection: { prototype: Record<string, unknown> } }).Connection
  .prototype;
for (const nome of ['query', 'execute'] as const) {
  const original = proto[nome] as (...a: unknown[]) => unknown;
  proto[nome] = function (this: unknown, ...a: unknown[]) {
    consultas++;
    return original.apply(this, a);
  };
}

function registrar(linha: Record<string, unknown>): void {
  const texto = JSON.stringify(linha);
  console.log(texto);
  if (SAIDA) appendFileSync(SAIDA, `${texto}\n`);
}

function percentil(v: number[], p: number): number {
  const o = [...v].sort((a, b) => a - b);
  return o[Math.min(o.length - 1, Math.ceil((p / 100) * o.length) - 1)]!;
}

/** Um pedido ao app, com tempo, consultas, pico do heap e tamanho. */
async function noApp(metodo: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  const s = comSessao(sessao);
  (globalThis as { gc?: () => void }).gc?.();
  const base = process.memoryUsage().heapUsed;
  let pico = base;
  const amostra = setInterval(() => (pico = Math.max(pico, process.memoryUsage().heapUsed)), 2);
  const c0 = consultas;
  const t0 = performance.now();
  const r = await amb.app.inject({
    method: metodo,
    url,
    cookies: s.cookies,
    headers: s.headers,
    ...(payload !== undefined ? { payload: payload as string } : {}),
  });
  const ms = performance.now() - t0;
  clearInterval(amostra);
  pico = Math.max(pico, process.memoryUsage().heapUsed);
  return {
    status: r.statusCode,
    ms,
    consultas: consultas - c0,
    heapMb: (pico - base) / 1048576,
    kb: r.rawPayload.length / 1024,
    r,
  };
}

async function medirApp(
  gesto: string,
  metodo: 'GET' | 'POST' | 'PUT',
  url: string,
  n = 10,
  payload?: () => unknown,
) {
  const tempos: number[] = [];
  let ultimo: Awaited<ReturnType<typeof noApp>> | null = null;
  await noApp(metodo, url, payload?.()); // aquece
  for (let i = 0; i < n; i++) {
    ultimo = await noApp(metodo, url, payload?.());
    expect(ultimo.status, `${gesto}: ${ultimo.r.body.slice(0, 200)}`).toBeLessThan(300);
    tempos.push(ultimo.ms);
  }
  const linha = {
    lado: 'app',
    gesto,
    p50: Math.round(percentil(tempos, 50)),
    p95: Math.round(percentil(tempos, 95)),
    consultas: ultimo!.consultas,
    heapMb: Math.round(ultimo!.heapMb * 10) / 10,
    kb: Math.round(ultimo!.kb * 10) / 10,
  };
  registrar(linha);
  return linha;
}

async function medirPhp(gesto: string, caminho: string, n = 5) {
  const tempos: number[] = [];
  const memorias: number[] = [];
  await cliente.get(caminho);
  for (let i = 0; i < n; i++) {
    writeFileSync(memPhp, '');
    const t0 = performance.now();
    const r = await cliente.get(caminho);
    tempos.push(performance.now() - t0);
    expect(r.status, gesto).toBeLessThan(400);
    const m = readFileSync(memPhp, 'utf8').trim().split('\n').filter(Boolean).map(Number);
    if (m.length) memorias.push(Math.max(...m));
  }
  const linha = {
    lado: 'php',
    gesto,
    p50: Math.round(percentil(tempos, 50)),
    p95: Math.round(percentil(tempos, 95)),
    memMb: memorias.length ? Math.round((Math.max(...memorias) / 1048576) * 10) / 10 : null,
  };
  registrar(linha);
  return linha;
}

async function linhas<T>(consulta: string): Promise<T[]> {
  const r = (await banco.db.execute(sql.raw(consulta))) as unknown as [T[]];
  return r[0];
}

describe.skipIf(!MEDIR)('medições do Planejamento (MEDIR_PLANEJAMENTO=1)', () => {
  beforeAll(async () => {
    apagarBanco(BANCO);
    await exec(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/ambiente-testes.php'), BANCO], {
      cwd: RAIZ,
      env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
    });
    banco = bancoDaCopia(BANCO);
    const usuarios = (await linhas<{ id: number }>('SELECT id FROM users ORDER BY id')).map((u) => u.id);
    const [eu] = await linhas<{ id: number }>("SELECT id FROM users WHERE username = 'teste.planejamento'");
    const grande = await gerarPlanos(banco.db, {
      semente: 1,
      quantos: 1,
      itens: [2000, 2000],
      profundidade: 4,
      usuarios: [eu!.id, ...usuarios],
      marca: 'Plano fictício grande',
      atrasados: 0.1,
    });
    ids.planoGrande = grande.planos[0]!;
    ids.item = grande.itens.find((i) => i.kind === 'action' && i.parentId !== null)!.id;
    const outros = await gerarPlanos(banco.db, {
      semente: 2,
      quantos: 3000,
      itens: [0, 12],
      profundidade: 4,
      usuarios,
      marca: 'Plano fictício',
      excluidos: 0.05,
      atrasados: 0.05,
    });
    const q1 = await gerarQuadros(banco.db, {
      semente: 3,
      quantos: 1,
      cartoes: [1000, 1000],
      usuarios: [eu!.id, ...usuarios],
      marca: 'Quadro fictício grande',
      comentariosPorCartao: 1,
      planos: [ids.planoGrande],
    });
    ids.quadroGrande = q1.quadros[0]!;
    await gerarQuadros(banco.db, {
      semente: 4,
      quantos: 300,
      cartoes: [0, 30],
      usuarios,
      marca: 'Quadro fictício',
      privados: 0.3,
      arquivados: 0.1,
      planos: outros.planos.slice(0, 200),
    });
    const [c] = await linhas<{ id: number }>(
      `SELECT id FROM plan_board_cards WHERE board_id = ${ids.quadroGrande} ORDER BY id LIMIT 1`,
    );
    ids.cartao = c!.id;
    const [col] = await linhas<{ id: number }>(
      `SELECT id FROM plan_board_columns WHERE board_id = ${ids.quadroGrande} ORDER BY sort_order LIMIT 1 OFFSET 1`,
    );
    ids.coluna2 = col!.id;
    const d1 = await gerarDiagramas(banco.db, {
      semente: 5,
      quantos: 1,
      nos: [2000, 2000],
      usuarios: [eu!.id],
      marca: 'Diagrama fictício grande',
      versoes: 3,
    });
    ids.diagramaGrande = d1.diagramas[0]!;
    await gerarDiagramas(banco.db, {
      semente: 6,
      quantos: 200,
      nos: [5, 60],
      usuarios,
      marca: 'Diagrama fictício',
      privados: 0.2,
      excluidos: 0.05,
      planos: outros.planos.slice(0, 100),
    });
    await gerarModelos(banco.db, { semente: 7, quantos: 60, usuarios, marca: 'Modelo fictício' });

    amb = await montarAmbiente({ extra: { DB_NAME: BANCO, LOG_LEVEL: 'silent' } });
    const e = await entrar(amb.app, 'teste.planejamento', process.env.AMBIENTE_SENHA ?? 'Teste@2026');
    if (!e.sessao) throw new Error('login no app falhou');
    sessao = e.sessao;

    pasta = mkdtempSync(join(tmpdir(), 'pla-medir-'));
    memPhp = join(pasta, 'memoria.txt');
    writeFileSync(
      join(pasta, 'prepend.php'),
      `<?php register_shutdown_function(function () { file_put_contents(${JSON.stringify(memPhp)}, memory_get_peak_usage(true) . "\\n", FILE_APPEND); });\n`,
    );
    writeFileSync(
      join(pasta, 'medir.ini'),
      `auto_prepend_file=${join(pasta, 'prepend.php')}\nmemory_limit=256M\nmax_execution_time=120\n`,
    );
    php = await ServidorPhp.iniciar(BANCO, { PHP_INI_SCAN_DIR: `:${pasta}` });
    cliente = new ClientePhp(php.url);
    await cliente.entrar('teste.planejamento', process.env.AMBIENTE_SENHA ?? 'Teste@2026');
  }, 900_000);

  afterAll(async () => {
    await php?.parar();
    await amb?.encerrar();
    await banco?.encerrar();
    apagarBanco(BANCO);
    if (pasta) rmSync(pasta, { recursive: true, force: true });
  });

  it('listas e Painel com milhares de linhas', async () => {
    await medirApp('Painel', 'GET', `${PL}/painel`);
    await medirPhp('Painel', 'index.php?m=planejamento');
    await medirApp('Lista de planos, todos (3 000; teto 300)', 'GET', `${PL}/planos?status=todos`);
    await medirPhp('Lista de planos, todos (3 000; teto 300)', 'index.php?m=planejamento&page=plans&status=');
    await medirApp('Lista de planos, busca', 'GET', `${PL}/planos?status=todos&busca=fict%C3%ADcio%2010`);
    await medirPhp(
      'Lista de planos, busca',
      'index.php?m=planejamento&page=plans&status=&q=fict%C3%ADcio+10',
    );
    await medirApp('Lista de quadros (300)', 'GET', `${PL}/quadros`);
    await medirPhp('Lista de quadros (300)', 'index.php?m=planejamento&page=boards');
    await medirApp('Lista de diagramas (200; teto 120, miniaturas na hora)', 'GET', `${PL}/diagramas`);
    await medirPhp(
      'Lista de diagramas (200; teto 120, miniaturas na hora)',
      'index.php?m=planejamento&page=diagrams',
    );
    await medirApp('Lista de modelos', 'GET', `${PL}/modelos`);
    await medirPhp('Lista de modelos', 'index.php?m=planejamento&page=templates');
  }, 900_000);

  it('plano com 2 000 itens: página (árvore, 5W2H, Gantt), itens, papel, PDF e editar um item', async () => {
    await medirApp('Plano de 2 000 itens: página', 'GET', `${PL}/planos/${ids.planoGrande}`);
    await medirPhp(
      'Plano de 2 000 itens: página',
      `index.php?m=planejamento&page=plans&action=view&id=${ids.planoGrande}`,
    );
    await medirApp(
      'Plano de 2 000 itens: árvore (API dos itens)',
      'GET',
      `${PL}/planos/${ids.planoGrande}/itens`,
    );
    await medirApp('Plano de 2 000 itens: papel', 'GET', `${PL}/planos/${ids.planoGrande}/papel`, 5);
    await medirPhp(
      'Plano de 2 000 itens: papel',
      `index.php?m=planejamento&page=plans&action=print&id=${ids.planoGrande}`,
    );
    let p = 0;
    await medirApp(
      'Plano de 2 000 itens: editar um item (recalcula a árvore)',
      'PUT',
      `${PL}/itens/${ids.item}`,
      10,
      () => ({
        progresso: (p = (p + 7) % 100),
      }),
    );
  }, 900_000);

  it('quadro com 1 000 cartões: tela, estado e mover', async () => {
    await medirApp('Quadro de 1 000 cartões: tela', 'GET', `${PL}/quadros/${ids.quadroGrande}`);
    await medirPhp(
      'Quadro de 1 000 cartões: tela',
      `index.php?m=planejamento&page=boards&action=view&id=${ids.quadroGrande}`,
    );
    await medirApp('Quadro de 1 000 cartões: estado', 'GET', `${PL}/quadros/${ids.quadroGrande}/estado`);
    // como a tela manda: a coluna inteira na nova ordem, com o cartão numa posição diferente a cada vez
    let ordem = (
      await linhas<{ id: number }>(
        `SELECT id FROM plan_board_cards WHERE column_id = ${ids.coluna2} AND id <> ${ids.cartao} ORDER BY sort_order, id`,
      )
    ).map((l) => Number(l.id));
    let i = 0;
    await medirApp(
      'Quadro de 1 000 cartões: mover cartão',
      'POST',
      `${PL}/cartoes/${ids.cartao}/mover`,
      10,
      () => {
        i = (i + 13) % Math.max(1, Math.min(200, ordem.length));
        ordem = ordem.filter((id) => id !== ids.cartao);
        ordem.splice(i, 0, ids.cartao);
        return { colunaId: ids.coluna2, ids: ordem.slice(0, 500) };
      },
    );
  }, 900_000);

  it('diagrama de 2 000 nós: abrir, salvar (perto de 2 MB), versões, exportar SVG', async () => {
    const d = diagramaGrande(2000, 77, 2);
    const corpo = codificarDiagrama(d);
    registrar({
      lado: 'app',
      gesto: 'Diagrama de 2 000 nós: tamanho do desenho',
      kb: Math.round(corpo.length / 102.4) / 10,
    });
    await medirApp('Diagrama de 2 000 nós: abrir', 'GET', `${PL}/diagramas/${ids.diagramaGrande}`);
    await medirPhp(
      'Diagrama de 2 000 nós: abrir (visualizar)',
      `index.php?m=planejamento&page=diagrams&action=view&id=${ids.diagramaGrande}`,
    );
    let versao = (
      await linhas<{ v: number }>(
        `SELECT current_version AS v FROM plan_diagrams WHERE id = ${ids.diagramaGrande}`,
      )
    )[0]!.v;
    let k = 0;
    await medirApp(
      'Diagrama de 2 000 nós: salvar',
      'PUT',
      `${PL}/diagramas/${ids.diagramaGrande}/desenho`,
      5,
      () => {
        const nd = { ...d, nodes: d.nodes.map((n, j) => (j === 0 ? { ...n, text: `Início ${k++}` } : n)) };
        return { titulo: 'Diagrama fictício grande', dados: nd, nota: '', versaoBase: versao++ };
      },
    );
    await medirApp('Diagrama de 2 000 nós: versões', 'GET', `${PL}/diagramas/${ids.diagramaGrande}/versoes`);
    await medirApp(
      'Diagrama de 2 000 nós: exportar SVG',
      'GET',
      `${PL}/diagramas/${ids.diagramaGrande}/exportar`,
      5,
    );
    await medirPhp(
      'Diagrama de 2 000 nós: exportar SVG',
      `index.php?m=planejamento&page=diagrams&action=export&id=${ids.diagramaGrande}&format=svg`,
    );
  }, 900_000);

  it('recálculo em lote de 3 001 planos (prévia)', async () => {
    const t0 = performance.now();
    const c0 = consultas;
    expect(await recalcularEmLote(banco.db, [], { linha: () => undefined, erro: () => undefined })).toBe(0);
    registrar({
      lado: 'app',
      gesto: 'Recálculo em lote, prévia',
      ms: Math.round(performance.now() - t0),
      consultas: consultas - c0,
    });
    const t1 = performance.now();
    await exec(process.env.PHP_BIN ?? 'php', ['scripts/planejamento-recalcular.php'], {
      cwd: RAIZ,
      env: { ...process.env, UNIFICAR_DB_NAME: BANCO },
      maxBuffer: 64 * 1024 * 1024,
    });
    registrar({ lado: 'php', gesto: 'Recálculo em lote, prévia', ms: Math.round(performance.now() - t1) });
  }, 900_000);
});
