/**
 * Fluxos do Planejamento NOS DOIS LADOS — docs/porte-planejamento.md §8.1.
 * O PHP de verdade (php -S em 127.0.0.1:8902 ou na FAIXA_PORTAS_PHP_TESTE, o mesmo banco) e o app novo
 * (inject), com as mesmas pessoas e as mesmas entradas. Depois de cada
 * fluxo se comparam, linha a linha, as gravações (menos ids e datas):
 *  - plano e itens (plan_plans, plan_plan_items: progresso recalculado,
 *    custo, responsável, conclusão), a auditoria e o aviso ao responsável
 *    (o link do PHP é absoluto; o do app, relativo — XPL1);
 *  - quadro, membros, colunas, cartão (checklist em JSON do PHP, etiquetas,
 *    concluído ao mover para a coluna concluída), comentário;
 *  - diagrama: criar, salvar (o texto canônico e a miniatura byte a byte),
 *    versões, propriedades; e a leitura cruzada (o que um grava o outro abre);
 *  - modelo (o JSON normalizado byte a byte); plano, quadro e diagrama
 *    criados a partir de um modelo de sistema (itens, colunas, desenho);
 *  - o recálculo em lote: o script do PHP e o do app no mesmo estado do banco;
 *  - o que a tela do PHP calcula, lido do HTML dela: o cronograma (meses,
 *    barras, cores, recuo, linha de hoje), o burndown (pontos do SVG) e o
 *    Painel (números, minhas ações e cartões, vencimentos, recentes) contra
 *    os números da API no mesmo banco.
 * Dados fictícios (e-mails @example.com).
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { asc, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  notifications,
  planBoardCards,
  planBoardColumns,
  planBoardMembers,
  planBoards,
  planCardComments,
  planDiagramVersions,
  planDiagrams,
  planPlanItems,
  planPlans,
  planTemplates,
} from '@unificar/db';
import { recalcularEmLote } from '../../src/planejamentoRecalcular';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dfpla_';
const SENHA = 'Senha@Forte1';
const PL = `${API}/planejamento`;
const PHP = 'index.php?m=planejamento';
const MARCA = 'Fluxo-K4W';
/**
 * A porta da faixa da etapa (8902); com FAIXA_PORTAS_PHP_TESTE (cada frente com a sua faixa
 * numa máquina compartilhada), a primeira livre dela.
 */
const OPCOES_PHP = process.env.FAIXA_PORTAS_PHP_TESTE ? {} : { porta: 8902 };
const TODAS = [
  'dashboard.view',
  'plans.view', 'plans.create', 'plans.edit', 'plans.delete', 'plans.export',
  'boards.view', 'boards.create', 'boards.edit', 'boards.delete', 'boards.cards',
  'diagrams.view', 'diagrams.create', 'diagrams.edit', 'diagrams.delete', 'diagrams.export',
  'templates.view', 'templates.create', 'templates.edit', 'templates.delete',
]; // prettier-ignore

let amb: AmbienteTeste;
let php: ServidorPhp;
let cliente: ClientePhp;
let sessao: Sessao;
let gestor = 0;
let resp = 0;

async function app(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) {
  const s = comSessao(sessao);
  return amb.app.inject({
    method,
    url,
    cookies: s.cookies,
    headers: s.headers,
    ...(payload !== undefined ? { payload: payload as string } : {}),
  });
}
const json = <T>(r: { json: () => unknown }) => r.json() as T;

async function marco(): Promise<number> {
  const [a] = await amb.deps.banco.db
    .select({ id: auditLog.id })
    .from(auditLog)
    .orderBy(desc(auditLog.id))
    .limit(1);
  return a?.id ?? 0;
}

/**
 * As chaves dos detalhes da auditoria que guardam ids (fid1-04): só elas viram
 * marcador. `version`, contagens e posições ficam como estão — num banco
 * recém-criado o diagrama do PHP tem o id 1 e o do app o 2, e trocar todo
 * número igual a um id transformava o `version: 2` do app em `<diagrama>`.
 */
const CHAVES_DE_ID_NA_AUDITORIA = new Set([
  'plan_id',
  'board_id',
  'diagram_id',
  'from_diagram',
  'template_id',
  'card_id',
  'item_id',
]);

/** Os detalhes (JSON) com os ids das chaves de id trocados por marcadores. */
function normalizarDetalhes(detalhes: string, ids: Record<string, number>): unknown {
  const troca = (v: string) => {
    for (const [nome, id] of Object.entries(ids)) if (v === String(id)) return `<${nome}>`;
    return v;
  };
  return JSON.parse(detalhes, (chave: string, v: unknown) =>
    CHAVES_DE_ID_NA_AUDITORIA.has(chave) && (typeof v === 'number' || typeof v === 'string')
      ? troca(String(v))
      : v,
  );
}

/** Auditoria da pessoa depois do marco, com os ids trocados por marcadores. */
async function auditoria(desde: number, ids: Record<string, number>) {
  const linhas = await amb.deps.banco.db
    .select({
      acao: auditLog.action,
      modulo: auditLog.module,
      entidade: auditLog.entity,
      id: auditLog.entityId,
      detalhes: auditLog.details,
    })
    .from(auditLog)
    .where(gt(auditLog.id, desde))
    .orderBy(asc(auditLog.id));
  const troca = (v: string) => {
    for (const [nome, id] of Object.entries(ids)) if (v === String(id)) return `<${nome}>`;
    return v;
  };
  return linhas
    .filter((l) => l.modulo === 'planejamento')
    .map((l) => ({
      ...l,
      id: l.id === null ? null : troca(l.id),
      detalhes: l.detalhes === null ? null : normalizarDetalhes(l.detalhes, ids),
    }));
}

/** Tira ids e datas de uma linha (as datas viram só "tem/não tem"). */
function semIdsEDatas<T extends Record<string, unknown>>(
  linha: T,
  trocas: Record<string, (v: unknown) => unknown> = {},
) {
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(linha)) {
    if (k === 'id') continue;
    if (/At$/.test(k)) r[k] = v === null ? null : 'data';
    else if (trocas[k]) r[k] = trocas[k](v);
    else r[k] = v;
  }
  return r;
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
    nome: 'Pessoa Gestora',
  });
  resp = await criarUsuario(db, {
    username: `${P}resp`,
    hash,
    email: `${P}resp@example.com`,
    nome: 'Pessoa Responsável',
  });
  await conceder(db, 'user', gestor, 'planejamento', TODAS);
  await conceder(db, 'user', resp, 'planejamento', ['dashboard.view', 'plans.view', 'boards.view']);
  await limparTentativas(amb.deps);
  const e = await entrar(amb.app, `${P}gestor`, SENHA);
  if (!e.sessao) throw new Error('login no app falhou');
  sessao = e.sessao;
  php = await ServidorPhp.iniciar(amb.deps.config.DB_NAME, {}, OPCOES_PHP);
  cliente = new ClientePhp(php.url);
  await cliente.entrar(`${P}gestor`, SENHA);
}, 120_000);

async function limpar() {
  const db = amb.deps.banco.db;
  const m = `%${MARCA}%`;
  await db.execute(sql`DELETE FROM plan_boards WHERE name LIKE ${m}`);
  await db.execute(sql`DELETE FROM plan_diagrams WHERE title LIKE ${m}`);
  await db.execute(sql`DELETE FROM plan_plans WHERE title LIKE ${m}`);
  await db.execute(sql`DELETE FROM plan_templates WHERE name LIKE ${m}`);
  await db.execute(
    sql`DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
}

afterAll(async () => {
  await php?.parar();
  if (!amb) return;
  await limpar();
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
});

describe('o normalizador da auditoria (fid1-04)', () => {
  it('troca só as chaves de id: version, contagens e posições iguais a um id ficam como estão', () => {
    // num banco recém-criado o diagrama do PHP é o 1 e o do app o 2: o version 2 do app não vira marcador
    expect(normalizarDetalhes('{"title":"T","version":2}', { diagrama: 2 })).toEqual({
      title: 'T',
      version: 2,
    });
    expect(normalizarDetalhes('{"name":"M","from_diagram":2,"version":1}', { diagrama: 2 })).toEqual({
      name: 'M',
      from_diagram: '<diagrama>',
      version: 1,
    });
    expect(normalizarDetalhes('{"board_id":"7","plan_id":7,"sort_order":7}', { quadro: 7 })).toEqual({
      board_id: '<quadro>',
      plan_id: '<quadro>',
      sort_order: 7,
    });
  });
});

// ------------------------------------------------------------------ planos

describe('plano e itens', () => {
  async function linhasDoPlano(id: number) {
    const db = amb.deps.banco.db;
    const [p] = await db.select().from(planPlans).where(eq(planPlans.id, id));
    const itens = await db
      .select()
      .from(planPlanItems)
      .where(eq(planPlanItems.planId, id))
      .orderBy(asc(planPlanItems.id));
    const pos = new Map(itens.map((i, k) => [i.id, k]));
    return {
      plano: semIdsEDatas(p!),
      itens: itens.map((i) =>
        semIdsEDatas(i, {
          planId: () => '<plano>',
          parentId: (v) => (v === null ? null : pos.get(v as number)),
        }),
      ),
    };
  }

  it('criar, adicionar, editar com responsável e custo, concluir: as mesmas linhas, auditoria e aviso', async () => {
    const db = amb.deps.banco.db;
    const entrada = {
      titulo: `Plano ${MARCA}`,
      tipo: 'project',
      status: 'active',
      setor: 'Qualidade',
      descricao: 'Linha 1\nLinha 2',
      inicio: '2026-01-05',
      fim: '2026-03-31',
    };
    // PHP
    const m1 = await marco();
    const r = await cliente.postar(`${PHP}&page=plans`, {
      action: 'save', id: '0', title: entrada.titulo, kind: entrada.tipo, status: entrada.status, sector: entrada.setor,
      description: entrada.descricao, owner_id: String(resp), start_date: entrada.inicio, end_date: entrada.fim,
    }); // prettier-ignore
    expect(r.status, php.log()).toBe(302);
    const [pp] = await db
      .select({ id: planPlans.id })
      .from(planPlans)
      .where(eq(planPlans.title, entrada.titulo))
      .orderBy(desc(planPlans.id))
      .limit(1);
    const idPhp = pp!.id;
    const api = (acao: string, campos: Record<string, string>) =>
      cliente.postar(`${PHP}&page=api&action=${acao}`, campos);
    const obj = JSON.parse(
      (await api('item_add', { plan_id: String(idPhp), title: `Objetivo ${MARCA}`, kind: 'objective' }))
        .corpo,
    ) as { id: number };
    const acao = JSON.parse(
      (await api('item_add', { plan_id: String(idPhp), title: `Ação ${MARCA}`, parent_id: String(obj.id) }))
        .corpo,
    ) as { id: number };
    const ed = await api('item_update', {
      id: String(acao.id), title: `Ação ${MARCA}`, progress: '40', responsible_id: String(resp), cost: '1.234,5',
      where_text: ' Sala 2 ', how_text: 'Como', description: 'Por quê', due_date: '2026-02-30', indicator: 'Ind',
      status: 'in_progress', priority: 'high', kind: 'action',
    }); // prettier-ignore
    expect(ed.status, ed.corpo).toBe(200);
    await api('item_done', { id: String(acao.id), done: '1' });
    const audPhp = await auditoria(m1, { plano: idPhp, objetivo: obj.id, acao: acao.id });
    const [avisoPhp] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, resp))
      .orderBy(desc(notifications.id))
      .limit(1);

    // app
    const m2 = await marco();
    const idApp = json<{ id: number }>(
      await app('POST', `${PL}/planos`, { ...entrada, responsavelId: resp }),
    ).id;
    const objApp = json<{ id: number }>(
      await app('POST', `${PL}/planos/${idApp}/itens`, { titulo: `Objetivo ${MARCA}`, tipo: 'objective' }),
    ).id;
    const acaoApp = json<{ id: number }>(
      await app('POST', `${PL}/planos/${idApp}/itens`, { titulo: `Ação ${MARCA}`, paiId: objApp }),
    ).id;
    const edApp = await app('PUT', `${PL}/itens/${acaoApp}`, {
      titulo: `Ação ${MARCA}`, progresso: 40, responsavelId: resp, custo: '1.234,5', onde: ' Sala 2 ', como: 'Como',
      descricao: 'Por quê', prazo: '2026-02-30', indicador: 'Ind', status: 'in_progress', prioridade: 'high', tipo: 'action',
    }); // prettier-ignore
    expect(edApp.statusCode, edApp.body).toBe(200);
    await app('POST', `${PL}/itens/${acaoApp}/concluir`, { concluido: true });
    const audApp = await auditoria(m2, { plano: idApp, objetivo: objApp, acao: acaoApp });
    const [avisoApp] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, resp))
      .orderBy(desc(notifications.id))
      .limit(1);

    const doPhp = await linhasDoPlano(idPhp);
    expect(doPhp.itens).toHaveLength(2);
    expect(doPhp.plano).toMatchObject({ progress: 100, ownerId: resp });
    // '1.234,5' vira 1.234 no PHP (a vírgula vira ponto e o (float) para no segundo ponto)
    expect(doPhp.itens[1]).toMatchObject({
      status: 'done',
      cost: '1.23',
      whereText: 'Sala 2',
      dueDate: null,
    });
    expect(await linhasDoPlano(idApp)).toEqual(doPhp);
    expect(audPhp.map((a) => a.acao)).toEqual(['planejamento.plan_create']);
    expect(audApp).toEqual(audPhp);
    expect({ titulo: avisoApp!.title, mensagem: avisoApp!.message, tipo: avisoApp!.type }).toEqual({
      titulo: avisoPhp!.title,
      mensagem: avisoPhp!.message,
      tipo: avisoPhp!.type,
    });
    // XPL1: o PHP grava o endereço absoluto; o app, o relativo — o mesmo destino
    expect(avisoPhp!.link).toBe(`${php.url}/index.php?m=planejamento&page=plans&action=view&id=${idPhp}`);
    expect(avisoApp!.link).toBe(`index.php?m=planejamento&page=plans&action=view&id=${idApp}`);
  });

  it('leitura cruzada: o plano gravado pelo app abre no PHP (tela e impressão)', async () => {
    const id = json<{ id: number }>(await app('POST', `${PL}/planos`, { titulo: `Cruzado ${MARCA}` })).id;
    const tela = await cliente.get(`${PHP}&page=plans&action=view&id=${id}`);
    expect(tela.status).toBe(200);
    expect(tela.corpo).toContain(`Cruzado ${MARCA}`);
    const papelPhp = await cliente.get(`${PHP}&page=plans&action=print&id=${id}`);
    const papelApp = await app('GET', `${PL}/planos/${id}/papel`);
    // o conteúdo do papel (o quadro e a tabela 5W2H) sai igual
    const conteudo = (h: string) =>
      h.slice(
        h.indexOf('<h1 style="margin:0 0 4px'),
        h.indexOf('</table>', h.indexOf('Plano de ação (5W2H)')) + 8,
      );
    expect(conteudo(papelApp.body)).toBe(conteudo(papelPhp.corpo));
  });
});

// ------------------------------------------------------------------ cálculos da tela do PHP

describe('o que a tela do PHP calcula: cronograma e burndown', () => {
  const MESES = ['', 'jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const CLASSES: Record<string, string> = {
    'bg-success': 'concluido',
    'bg-danger': 'atrasado',
    'bg-secondary': 'cancelado',
    'bg-primary': 'andamento',
  };
  /** O `echo` de um float no PHP usa precision=14. */
  const comoPhp = (n: number) => Number(n.toPrecision(14));
  const hojeSp = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const somar = (d: string, n: number) =>
    new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

  interface Gantt {
    meses: { mes: string; largura: number }[];
    barras: {
      profundidade: number;
      inicio: string;
      fim: string;
      esquerda: number;
      largura: number;
      classe: string;
      progresso: number;
    }[];
    hoje: number | null;
  }

  it('Gantt: meses, barras (posição, largura, cor, recuo) e a linha de hoje iguais aos da tela', async () => {
    const hoje = hojeSp();
    const id = json<{ id: number }>(
      await app('POST', `${PL}/planos`, {
        titulo: `Gantt ${MARCA}`,
        inicio: somar(hoje, -45),
        fim: somar(hoje, 90),
      }),
    ).id;
    const novo = async (titulo: string, extra: Record<string, unknown>) => {
      const r = json<{ itens: { id: number; titulo: string }[] }>(
        await app('POST', `${PL}/planos/${id}/itens`, { titulo, ...extra }),
      );
      return r.itens.find((i) => i.titulo === titulo)!.id;
    };
    const editar = async (item: number, campos: Record<string, unknown>) => {
      const r = await app('PUT', `${PL}/itens/${item}`, campos);
      expect(r.statusCode, r.body).toBe(200);
    };
    const obj = await novo(`O ${MARCA}`, { tipo: 'objective' });
    const a1 = await novo(`A1 ${MARCA}`, { paiId: obj });
    await editar(a1, {
      titulo: `A1 ${MARCA}`,
      inicio: somar(hoje, -20),
      prazo: somar(hoje, 15),
      progresso: 30,
    });
    const a2 = await novo(`A2 ${MARCA}`, { paiId: obj });
    await editar(a2, { titulo: `A2 ${MARCA}`, prazo: somar(hoje, -5) });
    const t1 = await novo(`T1 ${MARCA}`, { paiId: a1, tipo: 'task' });
    await editar(t1, { titulo: `T1 ${MARCA}`, inicio: somar(hoje, 40), prazo: somar(hoje, 10) });
    const a3 = await novo(`A3 ${MARCA}`, { paiId: obj });
    await editar(a3, { titulo: `A3 ${MARCA}`, inicio: somar(hoje, -60), prazo: somar(hoje, -30) });
    await app('POST', `${PL}/itens/${a3}/concluir`, { concluido: true });
    const a4 = await novo(`A4 ${MARCA}`, { paiId: obj });
    await editar(a4, { titulo: `A4 ${MARCA}`, inicio: somar(hoje, 70), status: 'cancelled' });

    const g = json<{ gantt: Gantt | null }>(await app('GET', `${PL}/planos/${id}`)).gantt!;
    const tela = await cliente.get(`${PHP}&page=plans&action=view&id=${id}`);
    expect(tela.status).toBe(200);
    const h = tela.corpo;
    const mesesPhp = [
      ...h.matchAll(/class="plan-gantt-month" style="width:([^%]+)%">([a-z]{3}\/\d{2})</g),
    ].map((m) => [Number(m[1]), m[2]]);
    const barrasPhp = [
      ...h.matchAll(
        /class="plan-gantt-bar (bg-[a-z]+)" style="left:([^%]+)%;width:([^%]+)%" title="([^"]*)"/g,
      ),
    ].map((m) => [CLASSES[m[1]!], Number(m[2]), Number(m[3]), m[4]]);
    const recuosPhp = [...h.matchAll(/class="plan-gantt-label" style="padding-left:(\d+)px"/g)].map(
      (m) => (Number(m[1]) - 6) / 12,
    );
    const hojePhp = /\* ([0-9.E-]+)\)" title="Hoje"/.exec(h);

    expect(g.barras).toHaveLength(5);
    expect(mesesPhp).toEqual(
      g.meses.map((m) => [comoPhp(m.largura), `${MESES[Number(m.mes.slice(5, 7))]}/${m.mes.slice(2, 4)}`]),
    );
    expect(barrasPhp).toEqual(
      g.barras.map((b) => [
        b.classe,
        comoPhp(b.esquerda),
        comoPhp(b.largura),
        `${br(b.inicio)} – ${br(b.fim)} · ${b.progresso}%`,
      ]),
    );
    expect(new Set(g.barras.map((b) => b.classe))).toEqual(
      new Set(['andamento', 'atrasado', 'concluido', 'cancelado']),
    );
    expect(recuosPhp).toEqual(g.barras.map((b) => b.profundidade));
    expect(g.hoje).not.toBeNull();
    expect(Number(hojePhp?.[1])).toBe(comoPhp(g.hoje! / 100));
  });

  it('burndown: os mesmos pontos restantes por dia da sprint (fronteira das 23:59:59)', async () => {
    const db = amb.deps.banco.db;
    const hoje = hojeSp();
    const inicio = somar(hoje, -4);
    const id = json<{ id: number }>(
      await app('POST', `${PL}/quadros`, {
        nome: `Sprint ${MARCA}`,
        tipo: 'scrum',
        usaPontos: true,
        sprintDias: 10,
        sprintInicio: inicio,
      }),
    ).id;
    const colunas = json<{ colunas: { id: number; concluida: boolean }[] }>(
      await app('GET', `${PL}/quadros/${id}/estado`),
    ).colunas;
    const feita = colunas.find((c) => c.concluida)!.id;
    const cartoes: number[] = [];
    for (const pontos of [3, 5, 2, 8]) {
      cartoes.push(
        json<{ id: number }>(
          await app('POST', `${PL}/quadros/${id}/cartoes`, {
            titulo: `C${pontos} ${MARCA}`,
            colunaId: colunas[0]!.id,
            pontos,
          }),
        ).id,
      );
    }
    for (const c of cartoes.slice(0, 3)) await app('POST', `${PL}/cartoes/${c}/mover`, { colunaId: feita });
    await db
      .update(planBoardCards)
      .set({ completedAt: `${inicio} 10:00:00` })
      .where(eq(planBoardCards.id, cartoes[0]!));
    await db
      .update(planBoardCards)
      .set({ completedAt: `${somar(hoje, -2)} 23:59:59` })
      .where(eq(planBoardCards.id, cartoes[1]!));

    const b = json<{ burndown: { dias: number; totalPontos: number; restantes: number[] } | null }>(
      await app('GET', `${PL}/quadros/${id}`),
    ).burndown!;
    expect(b).toMatchObject({ dias: 10, totalPontos: 18, restantes: [15, 15, 10, 10, 8] });
    const tela = await cliente.get(`${PHP}&page=boards&action=view&id=${id}`);
    expect(tela.status).toBe(200);
    const pontosPhp = [...tela.corpo.matchAll(/<circle cx="([0-9.]+)" cy="([0-9.]+)" r="3"/g)].map(
      (m) => `${m[1]},${m[2]}`,
    );
    // boards.php:297-311: x = 36 + d/dias·592; y = 12 + 162 − (restante/total)·162, com %.1f
    const esperado = b.restantes.map(
      (r, d) =>
        `${(36 + (d / b.dias) * 592).toFixed(1)},${(12 + 162 - (r / b.totalPontos) * 162).toFixed(1)}`,
    );
    expect(pontosPhp).toEqual(esperado);
  });

  it('Painel: números, minhas ações e cartões, vencimentos e recentes iguais aos da tela', async () => {
    const hoje = hojeSp();
    const plano = async (titulo: string) =>
      json<{ id: number }>(await app('POST', `${PL}/planos`, { titulo, status: 'active' })).id;
    const item = async (planoId: number, titulo: string, campos: Record<string, unknown>) => {
      const r = json<{ itens: { id: number; titulo: string }[] }>(
        await app('POST', `${PL}/planos/${planoId}/itens`, { titulo, tipo: 'action' }),
      );
      const id = r.itens.find((i) => i.titulo === titulo)!.id;
      const ed = await app('PUT', `${PL}/itens/${id}`, { titulo, ...campos });
      expect(ed.statusCode, ed.body).toBe(200);
      return id;
    };
    const p1 = await plano(`Painel P1 ${MARCA}`);
    await item(p1, `I1 ${MARCA}`, { responsavelId: gestor, prioridade: 'high', status: 'in_progress' });
    await item(p1, `I2 ${MARCA}`, { responsavelId: gestor, prioridade: 'low', prazo: somar(hoje, -3) });
    await item(p1, `I3 ${MARCA}`, { responsavelId: gestor, prazo: hoje });
    await item(p1, `I4 ${MARCA}`, { responsavelId: gestor, prioridade: 'high', prazo: somar(hoje, 10) });
    await item(p1, `I8 ${MARCA}`, { responsavelId: gestor, prioridade: 'medium', prazo: somar(hoje, 10) });
    await item(p1, `I5 ${MARCA}`, { responsavelId: gestor, prazo: somar(hoje, 40) });
    const i6 = await item(p1, `I6 ${MARCA}`, { responsavelId: gestor, prazo: somar(hoje, 2) });
    await app('POST', `${PL}/itens/${i6}/concluir`, { concluido: true });
    await item(p1, `I7 ${MARCA}`, { responsavelNome: 'Pessoa Fictícia', prazo: somar(hoje, 5) });
    const p2 = await plano(`Painel P2 ${MARCA}`);
    await item(p2, `I9 ${MARCA}`, { responsavelId: gestor, prazo: somar(hoje, 1) });
    await app('POST', `${PL}/planos/${p2}/arquivar`);
    const quadro = json<{ id: number }>(await app('POST', `${PL}/quadros`, { nome: `Painel Q ${MARCA}` })).id;
    const colunas = json<{ colunas: { id: number; concluida: boolean }[] }>(
      await app('GET', `${PL}/quadros/${quadro}/estado`),
    ).colunas;
    const cartao = async (titulo: string, campos: Record<string, unknown>) =>
      json<{ id: number }>(
        await app('POST', `${PL}/quadros/${quadro}/cartoes`, {
          titulo,
          colunaId: colunas[0]!.id,
          responsavelId: gestor,
          ...campos,
        }),
      ).id;
    await cartao(`K1 ${MARCA}`, { prioridade: 'urgent', prazo: somar(hoje, 2) });
    await cartao(`K2 ${MARCA}`, { prioridade: 'low' });
    await cartao(`K3 ${MARCA}`, { prioridade: 'high', prazo: somar(hoje, -1) });
    const k4 = await cartao(`K4 ${MARCA}`, { prazo: somar(hoje, 3) });
    await app('POST', `${PL}/cartoes/${k4}/mover`, { colunaId: colunas.find((c) => c.concluida)!.id });

    interface Painel {
      contagens: {
        planosAtivos: number;
        planosEmAberto: number;
        acoesAtrasadas: number;
        quadros: number;
        diagramas: number;
      };
      minhasAcoes: { titulo: string; planoId: number; prazo: string | null }[];
      meusCartoes: { id: number; titulo: string; quadroId: number; prazo: string | null }[];
      vencimentos: { tipo: string; id: number; titulo: string; prazo: string; onde: string; quem: string }[];
      planosRecentes: { titulo: string; progresso: number; acoesTotal: number; acoesFeitas: number }[];
      quadrosRecentes: { nome: string; cartoesTotal: number; cartoesFeitos: number; membros: number }[];
    }
    const pa = json<Painel>(await app('GET', `${PL}/painel`));
    const tela = await cliente.get(`${PHP}&page=dashboard`);
    expect(tela.status).toBe(200);
    const h = tela.corpo;
    const trecho = (de: string, ate: string) => h.slice(h.indexOf(de), ate ? h.indexOf(ate) : undefined);
    const largura = (s: string, n: number) =>
      [...s].length <= n ? s : `${[...s].slice(0, n - 1).join('')}…`;
    const dataBr = (d: string | null) => (d ? br(d) : '—');
    const des = (s: string) => s.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); // prettier-ignore

    // números do topo
    const c = pa.contagens;
    const numeros = [
      ...h.matchAll(/plan-stat-value">(\d+)<\/div><div class="plan-stat-label">([^<]*)</g),
    ].map((m) => [Number(m[1]), des(m[2]!)]);
    expect(numeros).toEqual([
      [c.planosAtivos, `Planos ativos${c.planosEmAberto > c.planosAtivos ? ` (+${c.planosEmAberto - c.planosAtivos} rascunho)` : ''}`],
      [c.acoesAtrasadas, 'Ações atrasadas'],
      [c.quadros, 'Quadros ativos'],
      [c.diagramas, 'Diagramas'],
    ]); // prettier-ignore

    // minhas ações e cartões: destino, título e prazo, na ordem
    const minhas = trecho('Minhas ações e cartões pendentes', 'Próximos vencimentos');
    const linksMinhas = [
      ...minhas.matchAll(/<a class="text-decoration-none" href="([^"]*)">([^<]*)<\/a>/g),
    ].map((m) => [
      /page=boards/.test(m[1]!) ? 'quadro' : 'plano',
      Number(/[?&;]id=(\d+)/.exec(m[1]!)![1]),
      des(m[2]!),
    ]);
    const prazosMinhas = [...minhas.matchAll(/<td class="small text-nowrap[^"]*">([^<]*)<\/td>/g)].map(
      (m) => m[1],
    );
    expect(linksMinhas).toEqual([
      ...pa.minhasAcoes.map((a) => ['plano', a.planoId, a.titulo]),
      ...pa.meusCartoes.map((k) => ['quadro', k.quadroId, k.titulo]),
    ]);
    expect(prazosMinhas).toEqual([...pa.minhasAcoes, ...pa.meusCartoes].map((a) => dataBr(a.prazo)));
    const meus = pa.minhasAcoes.map((a) => a.titulo).filter((t) => t.endsWith(MARCA));
    expect(meus).toEqual([`I2 ${MARCA}`, `I3 ${MARCA}`, `I4 ${MARCA}`, `I8 ${MARCA}`, `I5 ${MARCA}`, `I1 ${MARCA}`].filter((t) => meus.includes(t))); // prettier-ignore
    expect(pa.meusCartoes.map((k) => k.titulo).filter((t) => t.endsWith(MARCA))).toEqual([
      `K3 ${MARCA}`,
      `K1 ${MARCA}`,
      `K2 ${MARCA}`,
    ]);

    // vencimentos: prazo, destino, título, onde e quem
    const venc = trecho('Próximos vencimentos (30 dias)', 'Planos em andamento');
    const linhas = [
      ...venc.matchAll(
        /<td class="small text-nowrap[^"]*">([0-9/]+)[^<]*(?:<i[^>]*><\/i>)?<\/td>\s*<td><i class="bi (bi-[a-z0-9-]+) text-muted"><\/i> <a class="text-decoration-none" href="([^"]*)">([^<]*)<\/a><\/td>\s*<td class="small text-muted">([^<]*)<\/td>\s*<td class="small text-muted">([^<]*)<\/td>/g,
      ),
    ].map((m) => [m[1], m[2] === 'bi-card-text' ? 'cartao' : 'item', des(m[4]!), des(m[5]!), des(m[6]!)]);
    expect(linhas.length).toBeGreaterThan(0);
    expect(linhas).toEqual(
      pa.vencimentos.map((v) => [br(v.prazo), v.tipo, v.titulo, largura(v.onde, 36), v.quem || '—']),
    );
    expect(pa.vencimentos.some((v) => v.quem === 'Pessoa Fictícia')).toBe(true);

    // planos em andamento e quadros recentes
    const recentes = [
      ...trecho('Planos em andamento', 'Quadros recentes').matchAll(
        /fw-semibold text-truncate" href="[^"]*">([^<]*)<\/a>[\s\S]*?<span>(\d+)%<\/span>\s*<span>· (\d+)\/(\d+) ações<\/span>/g,
      ),
    ].map((m) => [des(m[1]!), Number(m[2]), Number(m[3]), Number(m[4])]);
    expect(recentes).toEqual(
      pa.planosRecentes.map((p) => [p.titulo, p.progresso, p.acoesFeitas, p.acoesTotal]),
    );
    const quadros = [
      ...trecho('Quadros recentes', '').matchAll(
        /fw-semibold text-truncate" href="[^"]*">([^<]*)<\/a>[\s\S]*?<span>(\d+)\/(\d+) cartões<\/span>\s*<span>· (\d+) membro\(s\)<\/span>/g,
      ),
    ].map((m) => [des(m[1]!), Number(m[2]), Number(m[3]), Number(m[4])]);
    expect(quadros).toEqual(
      pa.quadrosRecentes.map((q) => [q.nome, q.cartoesFeitos, q.cartoesTotal, q.membros]),
    );
    expect(quadros.length).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------ quadros

describe('quadro, cartão e comentário', () => {
  async function linhasDoQuadro(id: number) {
    const db = amb.deps.banco.db;
    const [b] = await db.select().from(planBoards).where(eq(planBoards.id, id));
    const colunas = await db
      .select()
      .from(planBoardColumns)
      .where(eq(planBoardColumns.boardId, id))
      .orderBy(asc(planBoardColumns.sortOrder));
    const pos = new Map(colunas.map((c, k) => [c.id, k]));
    const membros = await db.select().from(planBoardMembers).where(eq(planBoardMembers.boardId, id));
    const cartoes = await db
      .select()
      .from(planBoardCards)
      .where(eq(planBoardCards.boardId, id))
      .orderBy(asc(planBoardCards.id));
    const comentarios = cartoes.length
      ? await db
          .select()
          .from(planCardComments)
          .where(
            inArray(
              planCardComments.cardId,
              cartoes.map((c) => c.id),
            ),
          )
      : [];
    return {
      quadro: semIdsEDatas(b!),
      colunas: colunas.map((c) => semIdsEDatas(c, { boardId: () => '<q>' })),
      membros: membros.map((m) => semIdsEDatas(m, { boardId: () => '<q>' })),
      cartoes: cartoes.map((c) =>
        semIdsEDatas(c, { boardId: () => '<q>', columnId: (v) => pos.get(v as number) }),
      ),
      comentarios: comentarios.map((c) => semIdsEDatas(c, { cardId: () => '<c>' })),
    };
  }

  it('as mesmas linhas nos dois lados', async () => {
    const db = amb.deps.banco.db;
    const nome = `Quadro ${MARCA}`;
    const r = await cliente.postar(`${PHP}&page=boards`, {
      action: 'save', id: '0', name: nome, description: 'Desc', kind: 'scrum', is_private: '1', use_points: '1',
      sprint_days: '14', sprint_start: '2026-01-05', labels: 'urgente, Bug,bug', members: [String(resp)],
    }); // prettier-ignore
    expect(r.status, php.log()).toBe(302);
    const [bp] = await db
      .select({ id: planBoards.id })
      .from(planBoards)
      .where(eq(planBoards.name, nome))
      .orderBy(desc(planBoards.id))
      .limit(1);
    const idPhp = bp!.id;
    const colsPhp = await db
      .select()
      .from(planBoardColumns)
      .where(eq(planBoardColumns.boardId, idPhp))
      .orderBy(asc(planBoardColumns.sortOrder));
    const card = JSON.parse(
      (await cliente.postar(`${PHP}&page=api&action=card_save`, {
        board_id: String(idPhp), title: `Cartão ${MARCA}`, column_id: String(colsPhp[0]!.id), assignee_id: String(resp),
        priority: 'high', points: '5', labels: 'x, y', color: '#ABCDEF', due_date: '2026-02-10',
        checklist: JSON.stringify([{ text: 'um/dois', done: false }, { text: 'três', done: true }]), description: 'D',
      })).corpo, // prettier-ignore
    ) as { id: number };
    const feita = colsPhp.find((c) => c.isDone)!;
    await cliente.postar(`${PHP}&page=api&action=card_move`, {
      id: String(card.id),
      column_id: String(feita.id),
      ids: [String(card.id)],
    });
    await cliente.postar(`${PHP}&page=api&action=comment_add`, {
      card_id: String(card.id),
      body: `Comentário ${MARCA}`,
    });

    const idApp = json<{ id: number }>(
      await app('POST', `${PL}/quadros`, {
        nome, descricao: 'Desc', tipo: 'scrum', privado: true, usaPontos: true, sprintDias: 14, sprintInicio: '2026-01-05',
        etiquetas: 'urgente, Bug,bug', membros: [resp],
      }), // prettier-ignore
    ).id;
    const colsApp = await db
      .select()
      .from(planBoardColumns)
      .where(eq(planBoardColumns.boardId, idApp))
      .orderBy(asc(planBoardColumns.sortOrder));
    const cardApp = json<{ id: number }>(
      await app('POST', `${PL}/quadros/${idApp}/cartoes`, {
        titulo: `Cartão ${MARCA}`, colunaId: colsApp[0]!.id, responsavelId: resp, prioridade: 'high', pontos: '5',
        etiquetas: 'x, y', cor: '#ABCDEF', prazo: '2026-02-10', descricao: 'D',
        checklist: [{ texto: 'um/dois', feito: false }, { texto: 'três', feito: true }],
      }), // prettier-ignore
    ).id;
    await app('POST', `${PL}/cartoes/${cardApp}/mover`, {
      colunaId: colsApp.find((c) => c.isDone)!.id,
      ids: [cardApp],
    });
    await app('POST', `${PL}/cartoes/${cardApp}/comentarios`, { texto: `Comentário ${MARCA}` });

    const doPhp = await linhasDoQuadro(idPhp);
    expect([
      doPhp.colunas.length,
      doPhp.membros.length,
      doPhp.cartoes.length,
      doPhp.comentarios.length,
    ]).toEqual([3, 2, 1, 1]);
    expect(doPhp.cartoes[0]).toMatchObject({ completedAt: 'data', labels: 'x,y', points: 5 });
    expect(await linhasDoQuadro(idApp)).toEqual(doPhp);
    // leitura cruzada: o cartão do PHP no estado do app
    const estado = json<{ cartoes: { id: number; titulo: string }[] }>(
      await app('GET', `${PL}/quadros/${idPhp}/estado`),
    );
    expect(estado.cartoes.map((c) => c.titulo)).toContain(`Cartão ${MARCA}`);
  });
});

// ------------------------------------------------------------------ diagramas

describe('diagrama', () => {
  const desenho = {
    canvas: { w: '1200.456', h: 800, grid: 10, bg: '#FFF' },
    nodes: [
      { id: 'a', type: 'start', x: 40.555, y: 20, text: 'Início <b>', link: 'https://example.com/x?a=1&b=2' },
      {
        id: 'a',
        type: 'decision',
        x: '300',
        y: '20.5',
        text: 'Pergunta\r\nlonga demais para caber numa linha só do losango',
        fill: 'transparent',
      },
      { id: 'z', type: 'lane', x: 0, y: 0, w: 900, h: 300, text: 'Raia' },
    ],
    edges: [
      { from: 'a', to: 'n1', label: 'sim', arrow: 'both', points: [[100, 200], { x: 150, y: 210 }] },
      { from: 'n1', to: 'z', style: 'dashed', route: 'straight' },
    ],
  };

  async function linhasDoDiagrama(id: number) {
    const db = amb.deps.banco.db;
    const [d] = await db.select().from(planDiagrams).where(eq(planDiagrams.id, id));
    const versoes = await db
      .select()
      .from(planDiagramVersions)
      .where(eq(planDiagramVersions.diagramId, id))
      .orderBy(asc(planDiagramVersions.version));
    const troca = (v: unknown) => String(v).replaceAll(`pdt${id}`, 'pdt<id>');
    return {
      diagrama: semIdsEDatas(d!, { thumbnailSvg: troca }),
      versoes: versoes.map((v) => semIdsEDatas(v, { diagramId: () => '<d>' })),
    };
  }

  it('criar, salvar duas vezes e propriedades: o mesmo texto canônico, a mesma miniatura, as mesmas versões', async () => {
    const db = amb.deps.banco.db;
    const titulo = `Diagrama ${MARCA}`;
    const m1 = await marco();
    expect(
      (
        await cliente.postar(`${PHP}&page=diagrams`, {
          action: 'create',
          title: titulo,
          kind: 'process_map',
          description: 'D',
          is_public: '1',
        })
      ).status,
    ).toBe(302);
    const [dp] = await db
      .select({ id: planDiagrams.id })
      .from(planDiagrams)
      .where(eq(planDiagrams.title, titulo))
      .orderBy(desc(planDiagrams.id))
      .limit(1);
    const idPhp = dp!.id;
    const s1 = await cliente.postarJson(`${PHP}&page=diagrams&action=save&id=${idPhp}`, {
      title: titulo,
      note: 'Primeira',
      data: desenho,
    });
    expect(s1.status, s1.corpo).toBe(200);
    const s2 = await cliente.postarJson(`${PHP}&page=diagrams&action=save&id=${idPhp}`, {
      title: `${titulo} 2`,
      note: '',
      data: desenho,
    });
    expect(JSON.parse(s2.corpo)).toMatchObject({ ok: true, changed: false });
    await cliente.postar(`${PHP}&page=diagrams`, {
      action: 'meta',
      id: String(idPhp),
      title: `${titulo} 3`,
      kind: 'flowchart',
      description: '',
      is_public: '',
    });
    const audPhp = await auditoria(m1, { diagrama: idPhp });

    const m2 = await marco();
    const idApp = json<{ id: number }>(
      await app('POST', `${PL}/diagramas`, { titulo, tipo: 'process_map', descricao: 'D', publico: true }),
    ).id;
    const d1 = await app('PUT', `${PL}/diagramas/${idApp}/desenho`, {
      titulo,
      nota: 'Primeira',
      dados: desenho,
    });
    expect(d1.statusCode, d1.body).toBe(200);
    expect(
      json<{ mudou: boolean }>(
        await app('PUT', `${PL}/diagramas/${idApp}/desenho`, {
          titulo: `${titulo} 2`,
          nota: '',
          dados: desenho,
        }),
      ).mudou,
    ).toBe(false);
    await app('PUT', `${PL}/diagramas/${idApp}/propriedades`, {
      titulo: `${titulo} 3`,
      tipo: 'flowchart',
      descricao: '',
      publico: false,
    });
    const audApp = await auditoria(m2, { diagrama: idApp });

    const doPhp = await linhasDoDiagrama(idPhp);
    expect(doPhp.versoes).toHaveLength(2);
    expect(String(doPhp.diagrama.thumbnailSvg).startsWith('<svg')).toBe(true);
    expect(doPhp.diagrama).toMatchObject({
      title: `${titulo} 3`,
      kind: 'flowchart',
      isPublic: false,
      currentVersion: 2,
    });
    expect(await linhasDoDiagrama(idApp)).toEqual(doPhp);
    expect(audApp).toEqual(audPhp);

    // leitura cruzada: o desenho do PHP no app e o do app no PHP (visualizar e exportar)
    const noApp = json<{ dados: unknown }>(await app('GET', `${PL}/diagramas/${idPhp}`)).dados;
    const doApp = json<{ dados: unknown }>(await app('GET', `${PL}/diagramas/${idApp}`)).dados;
    expect(noApp).toEqual(doApp);
    const expPhp = await cliente.baixar(`${PHP}&page=diagrams&action=export&id=${idApp}&format=svg`);
    const expApp = await app('GET', `${PL}/diagramas/${idApp}/exportar`);
    expect(expApp.body).toBe(expPhp.bytes.toString('utf8'));
    expect(expApp.headers['content-disposition']).toBe(expPhp.cabecalhos.get('content-disposition'));
    const jPhp = await cliente.baixar(`${PHP}&page=diagrams&action=export&id=${idPhp}&format=json&v=1`);
    const jApp = await app('GET', `${PL}/diagramas/${idApp}/exportar?formato=json&v=1`);
    expect(jApp.body).toBe(jPhp.bytes.toString('utf8'));
  });

  it('fid1-02: propriedades com o título "0" deixam o título atual nos dois lados (o ?: do PHP)', async () => {
    const db = amb.deps.banco.db;
    const titulo = `Diagrama zero ${MARCA}`;
    await cliente.postar(`${PHP}&page=diagrams`, {
      action: 'create',
      title: titulo,
      kind: 'flowchart',
      is_public: '1',
    });
    const [dp] = await db
      .select({ id: planDiagrams.id })
      .from(planDiagrams)
      .where(eq(planDiagrams.title, titulo))
      .orderBy(desc(planDiagrams.id))
      .limit(1);
    const r = await cliente.postar(`${PHP}&page=diagrams`, {
      action: 'meta',
      id: String(dp!.id),
      title: '0',
      kind: 'flowchart',
      description: '',
      is_public: '1',
    });
    expect(r.status).toBe(302);
    const idApp = json<{ id: number }>(
      await app('POST', `${PL}/diagramas`, { titulo, tipo: 'flowchart', publico: true }),
    ).id;
    const ra = await app('PUT', `${PL}/diagramas/${idApp}/propriedades`, {
      titulo: '0',
      tipo: 'flowchart',
      descricao: '',
      publico: true,
    });
    expect(ra.statusCode, ra.body).toBe(200);
    const titulos = await db
      .select({ id: planDiagrams.id, title: planDiagrams.title })
      .from(planDiagrams)
      .where(inArray(planDiagrams.id, [dp!.id, idApp]));
    expect(titulos.map((t) => t.title)).toEqual([titulo, titulo]);
  });

  it('seg1-03: salvar como modelo com dados de 20 000 níveis cria o modelo com o desenho gravado nos dois lados', async () => {
    const db = amb.deps.banco.db;
    const titulo = `Diagrama fundo ${MARCA}`;
    await cliente.postar(`${PHP}&page=diagrams`, {
      action: 'create',
      title: titulo,
      kind: 'flowchart',
      is_public: '1',
    });
    const [dp] = await db
      .select({ id: planDiagrams.id, data: planDiagrams.data })
      .from(planDiagrams)
      .where(eq(planDiagrams.title, titulo))
      .orderBy(desc(planDiagrams.id))
      .limit(1);
    const fundo = '['.repeat(20_000) + ']'.repeat(20_000);
    const rp = await cliente.postar(`${PHP}&page=diagrams`, {
      action: 'save_template',
      id: String(dp!.id),
      name: `Modelo fundo php ${MARCA}`,
      data: fundo,
    });
    expect(rp.status).toBe(302);
    const idApp = json<{ id: number }>(
      await app('POST', `${PL}/diagramas`, { titulo, tipo: 'flowchart', publico: true }),
    ).id;
    // o corpo cru, como o reviewer mandou: o leitor JSON do Fastify aceita os 20 000 níveis
    const ra = await amb.app.inject({
      method: 'POST',
      url: `${PL}/diagramas/${idApp}/modelo`,
      cookies: comSessao(sessao).cookies,
      headers: { ...comSessao(sessao).headers, 'content-type': 'application/json' },
      payload: `{"nome":"Modelo fundo app ${MARCA}","dados":${fundo}}`,
    });
    expect(ra.statusCode, ra.body.slice(0, 200)).toBe(200);
    const modelos = await db
      .select({ name: planTemplates.name, data: planTemplates.data })
      .from(planTemplates)
      .where(inArray(planTemplates.name, [`Modelo fundo php ${MARCA}`, `Modelo fundo app ${MARCA}`]))
      .orderBy(asc(planTemplates.id));
    expect(modelos).toHaveLength(2);
    // os dois com o desenho gravado do próprio diagrama (o em branco, igual nos dois)
    expect(modelos[0]!.data).toBe(dp!.data);
    expect(modelos[1]!.data).toBe(dp!.data);
  });
});

// ------------------------------------------------------------------ modelos

describe('criar a partir de um modelo de sistema (PL27, PL75, PL112)', () => {
  /** Linhas de uma tabela filha, sem ids e datas, com a chave do pai trocada. */
  const filhas = <T extends Record<string, unknown>>(linhas: T[], pai: string, mapas: Record<string, (v: unknown) => unknown> = {}) =>
    linhas.map((l) => semIdsEDatas(l, { [pai]: () => '<pai>', ...mapas })); // prettier-ignore

  async function modelo(tipo: 'plan' | 'board' | 'diagram') {
    const [t] = await amb.deps.banco.db
      .select({ id: planTemplates.id, nome: planTemplates.name })
      .from(planTemplates)
      .where(
        sql`${planTemplates.kind} = ${tipo} AND ${planTemplates.isBuiltin} = 1 AND ${planTemplates.active} = 1`,
      )
      .orderBy(desc(planTemplates.sortOrder), desc(planTemplates.id))
      .limit(1);
    if (!t) throw new Error(`sem modelo de sistema ${tipo}`);
    return t;
  }
  async function ultimo<T extends { id: number }>(linhas: Promise<T[]>) {
    const [l] = await linhas;
    return l!.id;
  }

  it('plano, quadro e diagrama: as mesmas linhas, a mesma auditoria', async () => {
    const db = amb.deps.banco.db;
    // plano
    const tp = await modelo('plan');
    const tituloP = `Do modelo ${MARCA}`;
    const m1 = await marco();
    await cliente.postar(`${PHP}&page=plans`, {
      action: 'save', id: '0', title: tituloP, kind: 'project', status: 'draft', template_id: String(tp.id),
    }); // prettier-ignore
    const pPhp = await ultimo(
      db.select({ id: planPlans.id }).from(planPlans).where(eq(planPlans.title, tituloP)).orderBy(desc(planPlans.id)).limit(1),
    ); // prettier-ignore
    const audP1 = await auditoria(m1, { plano: pPhp, modelo: tp.id });
    const m2 = await marco();
    const pApp = json<{ id: number }>(
      await app('POST', `${PL}/planos`, {
        titulo: tituloP,
        tipo: 'project',
        status: 'draft',
        modeloId: tp.id,
      }),
    ).id;
    const audP2 = await auditoria(m2, { plano: pApp, modelo: tp.id });
    const itens = async (id: number) => {
      const ls = await db.select().from(planPlanItems).where(eq(planPlanItems.planId, id)).orderBy(asc(planPlanItems.id));
      const pos = new Map(ls.map((i, k) => [i.id, k]));
      return filhas(ls, 'planId', { parentId: (v) => (v === null ? null : pos.get(v as number)) });
    }; // prettier-ignore
    const [p1] = await db.select().from(planPlans).where(eq(planPlans.id, pPhp));
    const [p2] = await db.select().from(planPlans).where(eq(planPlans.id, pApp));
    expect((await itens(pPhp)).length).toBeGreaterThan(0);
    expect(semIdsEDatas(p2!)).toEqual(semIdsEDatas(p1!));
    expect(await itens(pApp)).toEqual(await itens(pPhp));
    expect(audP2).toEqual(audP1);

    // quadro
    const tq = await modelo('board');
    const nomeQ = `Do modelo ${MARCA}`;
    const m3 = await marco();
    await cliente.postar(`${PHP}&page=boards`, {
      action: 'save',
      id: '0',
      name: nomeQ,
      template_id: String(tq.id),
    });
    const qPhp = await ultimo(
      db.select({ id: planBoards.id }).from(planBoards).where(eq(planBoards.name, nomeQ)).orderBy(desc(planBoards.id)).limit(1),
    ); // prettier-ignore
    const audQ1 = await auditoria(m3, { quadro: qPhp, modelo: tq.id });
    const m4 = await marco();
    const qApp = json<{ id: number }>(
      await app('POST', `${PL}/quadros`, { nome: nomeQ, modeloId: tq.id }),
    ).id;
    const audQ2 = await auditoria(m4, { quadro: qApp, modelo: tq.id });
    const colunas = async (id: number) =>
      filhas(
        await db.select().from(planBoardColumns).where(eq(planBoardColumns.boardId, id)).orderBy(asc(planBoardColumns.sortOrder)),
        'boardId',
      ); // prettier-ignore
    const [q1] = await db.select().from(planBoards).where(eq(planBoards.id, qPhp));
    const [q2] = await db.select().from(planBoards).where(eq(planBoards.id, qApp));
    expect(semIdsEDatas(q2!)).toEqual(semIdsEDatas(q1!));
    expect((await colunas(qPhp)).length).toBeGreaterThan(0);
    expect(await colunas(qApp)).toEqual(await colunas(qPhp));
    expect(audQ2).toEqual(audQ1);

    // diagrama (título vazio = o nome do modelo)
    const td = await modelo('diagram');
    await db.execute(sql`DELETE FROM plan_diagrams WHERE title = ${td.nome} AND created_by = ${gestor}`);
    const m5 = await marco();
    await cliente.postar(`${PHP}&page=diagrams`, {
      action: 'create',
      title: '',
      kind: 'flowchart',
      template_id: String(td.id),
    });
    const dPhp = await ultimo(
      db.select({ id: planDiagrams.id }).from(planDiagrams).where(eq(planDiagrams.title, td.nome)).orderBy(desc(planDiagrams.id)).limit(1),
    ); // prettier-ignore
    const audD1 = await auditoria(m5, { diagrama: dPhp, modelo: td.id });
    const m6 = await marco();
    const dApp = json<{ id: number }>(
      await app('POST', `${PL}/diagramas`, {
        titulo: '',
        tipo: 'flowchart',
        modeloId: td.id,
        publico: false,
      }),
    ).id;
    const audD2 = await auditoria(m6, { diagrama: dApp, modelo: td.id });
    const diag = async (id: number) => {
      const [d] = await db.select().from(planDiagrams).where(eq(planDiagrams.id, id));
      const vs = await db.select().from(planDiagramVersions).where(eq(planDiagramVersions.diagramId, id));
      const troca = (v: unknown) => String(v).replaceAll(`pdt${id}`, 'pdt<id>');
      return { d: semIdsEDatas(d!, { thumbnailSvg: troca }), v: filhas(vs, 'diagramId') };
    }; // prettier-ignore
    expect(await diag(dApp)).toEqual(await diag(dPhp));
    expect(audD2).toEqual(audD1);
    await db.execute(sql`DELETE FROM plan_diagrams WHERE id IN (${dPhp}, ${dApp})`);
  });
});

describe('modelo', () => {
  it('o mesmo JSON normalizado e a mesma linha', async () => {
    const db = amb.deps.banco.db;
    const conteudo = JSON.stringify({
      kind: 'pdca',
      items: [
        {
          title: ' Planejar ',
          kind: 'xyz',
          cost: '12.345',
          priority: 'high',
          children: [{ title: 'Fazer/Agir', where_text: 'Sala' }, 'lixo'],
        },
      ],
    });
    const nome = `Modelo ${MARCA}`;
    await cliente.postar(`${PHP}&page=templates`, {
      action: 'save',
      id: '0',
      kind: 'plan',
      name: nome,
      description: ' D ',
      icon: 'bi-flag',
      sort_order: '3x',
      data: conteudo,
    });
    const [tp] = await db
      .select()
      .from(planTemplates)
      .where(eq(planTemplates.name, nome))
      .orderBy(desc(planTemplates.id))
      .limit(1);
    const id = json<{ id: number }>(
      await app('POST', `${PL}/modelos`, {
        tipo: 'plan',
        nome,
        descricao: ' D ',
        icone: 'bi-flag',
        ordem: '3x',
        conteudo,
      }),
    ).id;
    const [ta] = await db.select().from(planTemplates).where(eq(planTemplates.id, id));
    expect(tp).toMatchObject({ sortOrder: 3, icon: 'bi-flag', description: 'D' });
    expect(semIdsEDatas(ta!)).toEqual(semIdsEDatas(tp!));
  });
});

// ------------------------------------------------------------------ recálculo em lote

describe('recálculo em lote: o script do PHP e o do app no mesmo estado', () => {
  it('os mesmos progressos gravados e a mesma auditoria (menos a origem)', async () => {
    const db = amb.deps.banco.db;
    const id = json<{ id: number }>(await app('POST', `${PL}/planos`, { titulo: `Lote ${MARCA}` })).id;
    const meta = json<{ id: number }>(
      await app('POST', `${PL}/planos/${id}/itens`, { titulo: 'Meta', tipo: 'goal' }),
    ).id;
    for (const [p, prio] of [
      [80, 'high'],
      [33, 'low'],
      [10, 'medium'],
    ] as const) {
      const t = json<{ id: number }>(
        await app('POST', `${PL}/planos/${id}/itens`, {
          titulo: 'T',
          tipo: 'task',
          paiId: meta,
          prioridade: prio,
        }),
      ).id;
      await db.update(planPlanItems).set({ progress: p }).where(eq(planPlanItems.id, t));
    }
    const estado = async () => ({
      plano: (await db.select({ p: planPlans.progress }).from(planPlans).where(eq(planPlans.id, id)))[0]!.p,
      meta: (
        await db.select({ p: planPlanItems.progress }).from(planPlanItems).where(eq(planPlanItems.id, meta))
      )[0]!.p,
    });
    const zerar = () => Promise.all([
      db.update(planPlans).set({ progress: 0 }).where(eq(planPlans.id, id)),
      db.update(planPlanItems).set({ progress: 0 }).where(eq(planPlanItems.id, meta)),
    ]); // prettier-ignore
    await zerar();
    const m1 = await marco();
    const r = await promisify(execFile)(
      process.env.PHP_BIN ?? 'php',
      ['scripts/planejamento-recalcular.php', '--aplicar'],
      {
        cwd: RAIZ,
        env: { ...process.env, UNIFICAR_DB_NAME: amb.deps.config.DB_NAME },
      },
    );
    expect(r.stdout).toContain('GRAVADO');
    const depoisPhp = await estado();
    const audPhp = (await auditoria(m1, { plano: id })).filter((a) => a.id === '<plano>');
    await zerar();
    const m2 = await marco();
    expect(await recalcularEmLote(db, ['--aplicar'], { linha: () => undefined, erro: () => undefined })).toBe(
      0,
    );
    const depoisApp = await estado();
    const audApp = (await auditoria(m2, { plano: id })).filter((a) => a.id === '<plano>');
    expect(depoisApp).toEqual(depoisPhp);
    expect(depoisApp.meta).toBe(Math.round((80 * 3 + 33 * 1 + 10 * 2) / 6));
    const semOrigem = (a: typeof audApp) =>
      a.map((x) => ({ ...x, detalhes: { ...(x.detalhes as object), origem: '-' } }));
    expect(semOrigem(audApp)).toEqual(semOrigem(audPhp));
  });
});
