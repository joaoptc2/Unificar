/**
 * Rotas do Planejamento, de ponta a ponta (inject) — docs/porte-planejamento.md
 * §8.2:
 *  - matriz de permissões lida da tabela §3.2 do próprio documento: cada rota
 *    × sem acesso (403), só a chave da rota (não 403 nas do api.php; 403 nas
 *    que vêm de uma página do PHP, que exige antes o `.view` — seg1-01), a
 *    chave com a da página, o `.view` negado individualmente sobre o grupo,
 *    os perfis gestor, colaborador e leitor do module.php e o administrador;
 *  - CSRF; privacidade de quadro (PL69: 404 em todas as rotas) e de diagrama
 *    (PL108: 403 "Este diagrama é privado.");
 *  - diagrama: 413 exatamente acima de 2 097 152 bytes, JSON inválido, UTF-8
 *    inválido e profundidade (PL125), XPL5 (versão-base), exportar, versões e
 *    restaurar, salvar como modelo com os limites (XPL10);
 *  - XPL2 (meus cartões e a privacidade), XPL3 (aviso de comentário só a quem
 *    vê o quadro), XPL6 (reordenar com lista incompleta), XPL7 (tetos das
 *    colunas), XPL9 (plano arquivado e o quadro), XPL15 (corpo tipado), XPL17
 *    (exclusão física com confirmação), PL55 (updated_at do quadro), auditoria
 *    e notificações com o link no formato antigo (XPL1), traduzido pelo
 *    tradutor do núcleo;
 *  - papel do plano; recálculo em lote (PL155, prévia e --aplicar, saída só
 *    com números); LGPD: nenhum título, nome ou comentário nos logs.
 * Dados fictícios (e-mails @example.com).
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { promisify } from 'node:util';
import { desc, eq, gt, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  notifications,
  planBoardCards,
  planBoards,
  planPlanItems,
  planPlans,
  planTemplates,
} from '@unificar/db';
import { Planejamento } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { destinoDoLink, traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';
import { MODULOS } from '../../src/modulos';
import { recalcularEmLote } from '../../src/planejamentoRecalcular';
import { configDeTeste, limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const M = Planejamento.MENSAGENS_PLANEJAMENTO;
const P = 'tpla9_';
const SENHA = 'Senha@Forte1';
const PL = `${API}/planejamento`;
const MARCA = 'Sigiloso-Q7Z';
const RAIZ_WEBAPP = join(import.meta.dirname, '..', '..', '..', '..');

const TODAS = [
  'dashboard.view',
  'plans.view', 'plans.create', 'plans.edit', 'plans.delete', 'plans.export',
  'boards.view', 'boards.create', 'boards.edit', 'boards.delete', 'boards.cards',
  'diagrams.view', 'diagrams.create', 'diagrams.edit', 'diagrams.delete', 'diagrams.export',
  'templates.view', 'templates.create', 'templates.edit', 'templates.delete',
]; // prettier-ignore
/** Os perfis de modules/planejamento/module.php:70-85, com os curingas expandidos. */
const PERFIS: Record<string, string[]> = {
  gestor: TODAS,
  colaborador: [
    'dashboard.view', 'plans.view', 'plans.edit', 'plans.export', 'boards.view', 'boards.create',
    'boards.cards', 'diagrams.view', 'diagrams.create', 'diagrams.edit', 'diagrams.export', 'templates.view',
  ], // prettier-ignore
  leitor: [
    'dashboard.view', 'plans.view', 'plans.export', 'boards.view', 'diagrams.view', 'diagrams.export',
    'templates.view',
  ], // prettier-ignore
};

let amb: AmbienteTeste;
let hash: string;
const logs: string[] = [];
const destino = new Writable({
  write(pedaco, _cod, feito) {
    logs.push(String(pedaco));
    feito();
  },
});
const ids: Record<string, number> = {};
const sessoes: Record<string, Sessao> = {};

async function pessoa(nome: string, chaves: string[], admin = false) {
  const db = amb.deps.banco.db;
  const login = `${P}${nome}`;
  const id = await criarUsuario(db, {
    username: login,
    hash,
    nome: `Pessoa ${nome} ${MARCA}`,
    email: `${login}@example.com`,
    admin,
  });
  await conceder(db, 'user', id, 'planejamento', chaves);
  await limparTentativas(amb.deps);
  const { sessao } = await entrar(amb.app, login, SENHA);
  if (!sessao) throw new Error(`login falhou: ${login}`);
  ids[nome] = id;
  sessoes[nome] = sessao;
}

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';
async function pedir(
  quem: string,
  method: Metodo,
  url: string,
  extra: { payload?: unknown; headers?: Record<string, string>; csrf?: boolean } = {},
) {
  const s = comSessao(sessoes[quem]!);
  const headers: Record<string, string> = { ...s.headers, ...(extra.headers ?? {}) };
  if (extra.csrf === false) delete headers['x-csrf-token'];
  return amb.app.inject({
    method,
    url,
    cookies: s.cookies,
    headers,
    ...(extra.payload !== undefined ? { payload: extra.payload as string } : {}),
  });
}

async function marcoAuditoria(): Promise<number> {
  const [a] = await amb.deps.banco.db
    .select({ id: auditLog.id })
    .from(auditLog)
    .orderBy(desc(auditLog.id))
    .limit(1);
  return a?.id ?? 0;
}
async function auditoriaDepois(marco: number) {
  return amb.deps.banco.db
    .select({
      acao: auditLog.action,
      modulo: auditLog.module,
      entidade: auditLog.entity,
      entidadeId: auditLog.entityId,
      detalhes: auditLog.details,
      usuario: auditLog.userId,
    })
    .from(auditLog)
    .where(gt(auditLog.id, marco))
    .orderBy(auditLog.id);
}

/** Apaga o que os testes criaram (pelo prefixo dos usuários e pela marca nos títulos). */
async function limparPlanejamento() {
  const db = amb.deps.banco.db;
  const marca = `%${MARCA}%`;
  await db.execute(sql`DELETE FROM plan_boards WHERE name LIKE ${marca}`);
  await db.execute(sql`DELETE FROM plan_diagrams WHERE title LIKE ${marca}`);
  await db.execute(sql`DELETE FROM plan_plans WHERE title LIKE ${marca}`);
  await db.execute(sql`DELETE FROM plan_templates WHERE name LIKE ${marca}`);
  await db.execute(
    sql`DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await db.execute(sql`DELETE FROM audit_log WHERE action = 'plan_progress_recalculated' AND details LIKE '%planejamento-recalcular%'
                         AND entity_id IN (SELECT CAST(id AS CHAR) FROM plan_plans WHERE title LIKE ${marca})`);
}

const corpo = <T>(r: { json: () => unknown }) => r.json() as T;

beforeAll(async () => {
  amb = await montarAmbiente({ extra: { PDF_SEM_SANDBOX: '1' }, logger: { level: 'info', stream: destino } });
  const db = amb.deps.banco.db;
  await limparPlanejamento();
  await limparFixtures(db, P);
  hash = await gerarHashSenha(SENHA);
  await pessoa('admin', [], true);
  await pessoa('gestor', PERFIS.gestor!);
  await pessoa('colab', PERFIS.colaborador!);
  await pessoa('colab2', PERFIS.colaborador!);
  await pessoa('leitor', PERFIS.leitor!);
  await pessoa('sem', []);
}, 120_000);

afterAll(async () => {
  if (!amb) return;
  await limparPlanejamento();
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
});

// ------------------------------------------------------------------ fixtures pela API

interface Entidades {
  plano: number;
  item: number;
  quadro: number;
  cartao: number;
  coluna: number;
  diagrama: number;
  modelo: number;
}

async function criarEntidades(): Promise<Entidades> {
  const plano = corpo<{ id: number }>(
    await pedir('admin', 'POST', `${PL}/planos`, { payload: { titulo: `Plano ${MARCA}` } }),
  ).id;
  const itens = corpo<{ itens: { id: number }[] }>(
    await pedir('admin', 'POST', `${PL}/planos/${plano}/itens`, {
      payload: { titulo: `Ação ${MARCA}`, tipo: 'action' },
    }),
  );
  const quadro = corpo<{ id: number }>(
    await pedir('admin', 'POST', `${PL}/quadros`, { payload: { nome: `Quadro ${MARCA}` } }),
  ).id;
  const estado = corpo<{ colunas: { id: number }[] }>(
    await pedir('admin', 'GET', `${PL}/quadros/${quadro}/estado`),
  );
  const coluna = estado.colunas[0]!.id;
  const cartao = corpo<{ id: number }>(
    await pedir('admin', 'POST', `${PL}/quadros/${quadro}/cartoes`, {
      payload: { titulo: `Cartão ${MARCA}`, colunaId: coluna },
    }),
  ).id;
  const diagrama = corpo<{ id: number }>(
    await pedir('admin', 'POST', `${PL}/diagramas`, {
      payload: { titulo: `Diagrama ${MARCA}`, publico: true },
    }),
  ).id;
  const modelo = corpo<{ id: number }>(
    await pedir('admin', 'POST', `${PL}/modelos`, {
      payload: { tipo: 'diagram', nome: `Modelo ${MARCA}`, conteudo: '{"nodes":[{"id":"n1","text":"A"}]}' },
    }),
  ).id;
  return { plano, item: itens.itens.at(-1)!.id, quadro, cartao, coluna, diagrama, modelo };
}

// ------------------------------------------------------------------ matriz de permissões

interface RotaDoc {
  metodo: Metodo;
  caminho: string;
  chaves: string[];
  /** seg1-01 (PL5): o `.view` da página do PHP, exigido antes da chave da ação (null = rota do api.php). */
  pagina: string | null;
}

/**
 * A tabela "3.2 Rotas da API" de docs/porte-planejamento.md (com as alternativas "· /x"): a chave da
 * ação (uma basta) e, na coluna seguinte, a da página.
 */
function rotasDoDocumento(): RotaDoc[] {
  const doc = readFileSync(join(RAIZ_WEBAPP, 'docs', 'porte-planejamento.md'), 'utf8');
  const secao = doc.slice(doc.indexOf('### 3.2 Rotas da API'), doc.indexOf('### 3.3'));
  const rotas: RotaDoc[] = [];
  for (const linha of secao.split('\n')) {
    const m = /^\|\s*`(GET|POST|PUT|DELETE) ([^`]+)`(?:\s*·\s*`([^`]+)`)?\s*\|\s*([^|]+)\|\s*([^|]+)\|/.exec(
      linha,
    );
    if (!m) continue;
    const chaves = [...m[4]!.matchAll(/`([a-z]+\.[a-z]+)`/g)].map((c) => c[1]!);
    const pagina = /`([a-z]+\.view)`/.exec(m[5]!)?.[1] ?? null;
    const base = m[2]!.trim();
    rotas.push({ metodo: m[1] as Metodo, caminho: base, chaves, pagina });
    if (m[3]) {
      rotas.push({ metodo: m[1] as Metodo, caminho: base.replace(/\/[^/]+$/, m[3].trim()), chaves, pagina });
    }
  }
  return rotas;
}

function urlDe(caminho: string, e: Entidades): string {
  const porRecurso: Record<string, number> = {
    planos: e.plano,
    itens: e.item,
    quadros: e.quadro,
    cartoes: e.cartao,
    colunas: e.coluna,
    diagramas: e.diagrama,
    modelos: e.modelo,
  };
  const recurso = caminho.split('/')[1]!;
  return (
    PL +
    caminho
      .replace(':id', String(porRecurso[recurso] ?? 1))
      .replace(':versao', '1')
      .replace(':indice', '0')
  );
}

describe('matriz de permissões (§3.2)', () => {
  let e: Entidades;
  let rotas: RotaDoc[];
  beforeAll(async () => {
    e = await criarEntidades();
    rotas = rotasDoDocumento();
  });

  it('a tabela do documento lista todas as rotas do módulo', () => {
    const doc = readFileSync(join(RAIZ_WEBAPP, 'docs', 'porte-planejamento.md'), 'utf8');
    const secao = doc.slice(doc.indexOf('### 3.2 Rotas da API'), doc.indexOf('### 3.3'));
    const linhas = secao.split('\n').filter((l) => l.startsWith('| `'));
    const alternativas = linhas.filter((l) => l.includes('· `')).length;
    expect(rotas.length).toBe(linhas.length + alternativas);
    expect(rotas.length).toBeGreaterThanOrEqual(62);
    for (const r of rotas) expect(r.chaves.length).toBeGreaterThan(0);
  });

  it('sem acesso: 403 em todas, com a mensagem do app (ou a do PHP no desenho)', async () => {
    for (const r of rotas) {
      const res = await pedir('sem', r.metodo, urlDe(r.caminho, e));
      expect(res.statusCode, `${r.metodo} ${r.caminho}`).toBe(403);
      const m = corpo<{ mensagem: string }>(res).mensagem;
      if (r.caminho.endsWith('/desenho')) expect(m).toBe(M.semPermissaoEditarDiagrama);
    }
  });

  it('seg1-01: a tabela marca a página do PHP em todas as rotas de plans/boards/diagrams/templates.php', () => {
    const comPagina = rotas.filter((r) => r.pagina !== null).map((r) => `${r.metodo} ${r.caminho}`);
    expect(comPagina).toHaveLength(32);
    // as do api.php (itens, cartões, colunas) e as que já são o próprio .view ficam sem
    for (const r of rotas) {
      if (/^\/(itens|cartoes|colunas)\b|\/(itens|cartoes|colunas)(\/|$)/.test(r.caminho))
        expect(r.pagina).toBeNull();
      if (r.pagina) expect(r.chaves).not.toContain(r.pagina);
    }
  });

  it('só com a chave da rota: passa nas do api.php e nas que são o próprio .view; 403 nas da página (seg1-01)', async () => {
    for (const r of rotas) {
      if (r.caminho.endsWith('/pdf') && !r.pagina) continue; // o PDF real tem teste próprio
      const nome = `so_${r.chaves[0]!.replace('.', '_')}`;
      if (!sessoes[nome]) await pessoa(nome, [r.chaves[0]!]);
      const res = await pedir(nome, r.metodo, urlDe(r.caminho, e));
      if (r.pagina) {
        // no PHP, core_require('<recurso>.view') no topo da página vem antes da ação
        expect(res.statusCode, `${r.metodo} ${r.caminho} só com ${r.chaves[0]}`).toBe(403);
        expect(corpo<{ erro: string }>(res).erro).toBe('permissao');
        continue;
      }
      expect(res.statusCode, `${r.metodo} ${r.caminho} com ${r.chaves[0]}`).not.toBe(403);
      expect(res.statusCode, `${r.metodo} ${r.caminho}: ${res.body.slice(0, 200)}`).toBeLessThan(500);
    }
  });

  it('a chave da rota com a da página: passa da permissão', async () => {
    for (const r of rotas) {
      if (!r.pagina || r.caminho.endsWith('/pdf')) continue;
      const nome = `so_${r.chaves[0]!.replace('.', '_')}_${r.pagina.replace('.', '_')}`;
      if (!sessoes[nome]) await pessoa(nome, [r.chaves[0]!, r.pagina]);
      const res = await pedir(nome, r.metodo, urlDe(r.caminho, e));
      expect(res.statusCode, `${r.metodo} ${r.caminho} com ${r.chaves[0]} e ${r.pagina}`).not.toBe(403);
      expect(res.statusCode, `${r.metodo} ${r.caminho}: ${res.body.slice(0, 200)}`).toBeLessThan(500);
    }
  });

  it('seg1-01: o .view negado individualmente sobre a concessão do grupo corta a página inteira', async () => {
    const db = amb.deps.banco.db;
    const negadas = ['plans.view', 'boards.view', 'diagrams.view', 'templates.view'];
    const grupo = await criarGrupo(db, `${P}grupo_todas`);
    await conceder(db, 'group', grupo, 'planejamento', TODAS);
    await pessoa('revogado', []);
    await adicionarAoGrupo(db, grupo, ids.revogado!);
    await conceder(db, 'user', ids.revogado!, 'planejamento', negadas, false);
    const e3 = await criarEntidades();
    for (const r of rotas) {
      if (r.caminho.endsWith('/pdf')) continue;
      const res = await pedir('revogado', r.metodo, urlDe(r.caminho, e3));
      const cortada =
        (r.pagina !== null && negadas.includes(r.pagina)) || r.chaves.every((c) => negadas.includes(c));
      expect(res.statusCode, `${r.metodo} ${r.caminho}: ${res.body.slice(0, 200)}`).toBeLessThan(500);
      if (cortada) expect(res.statusCode, `${r.metodo} ${r.caminho}`).toBe(403);
      else expect(res.statusCode, `${r.metodo} ${r.caminho}`).not.toBe(403);
    }
    // nada foi gravado em nome dela
    const [n] = await db.execute(
      sql`SELECT COUNT(*) AS n FROM plan_diagram_versions WHERE created_by = ${ids.revogado!}`,
    );
    expect(Number((n as unknown as { n: number }[])[0]!.n)).toBe(0);
  });

  it('perfis gestor, colaborador e leitor e o administrador', async () => {
    const e2 = await criarEntidades();
    const sessaoDo: Record<string, string> = {
      gestor: 'gestor',
      colaborador: 'colab',
      leitor: 'leitor',
      admin: 'admin',
    };
    for (const [nomePerfil, chaves] of Object.entries({ ...PERFIS, admin: TODAS })) {
      const perfil = sessaoDo[nomePerfil]!;
      for (const r of rotas) {
        if (r.caminho.endsWith('/pdf') && r.chaves.some((c) => chaves.includes(c))) continue;
        // as rotas que apagam vão por último na tabela de cada recurso: aqui, ids novos por perfil não
        // fazem falta — 404/409 depois de uma exclusão também prova que passou da permissão
        const res = await pedir(perfil, r.metodo, urlDe(r.caminho, e2));
        const pode =
          r.chaves.some((c) => chaves.includes(c)) && (r.pagina === null || chaves.includes(r.pagina));
        expect(res.statusCode, `${perfil} ${r.metodo} ${r.caminho}: ${res.body.slice(0, 200)}`).toBeLessThan(
          500,
        );
        if (pode) expect(res.statusCode, `${perfil} ${r.metodo} ${r.caminho}`).not.toBe(403);
        else expect(res.statusCode, `${perfil} ${r.metodo} ${r.caminho}`).toBe(403);
      }
    }
  });

  it('PL2: menu "Planejamento" com os cinco itens, cada um só com o view do recurso', () => {
    const mod = MODULOS.find((m) => m.slug === 'planejamento')!;
    const itens = (chaves: string[]) =>
      mod.menu((c) => chaves.includes(c)).flatMap((s) => s.itens.map((i) => [s.titulo, i.rotulo, i.icone]));
    expect(itens(TODAS)).toEqual([
      ['Planejamento', 'Painel', 'bi-speedometer2'],
      ['Planejamento', 'Planos de trabalho', 'bi-clipboard2-check'],
      ['Planejamento', 'Quadros', 'bi-kanban'],
      ['Planejamento', 'Fluxogramas e diagramas', 'bi-diagram-3'],
      ['Planejamento', 'Modelos', 'bi-grid-1x2'],
    ]);
    expect(itens(['boards.view', 'plans.create', 'templates.edit'])).toEqual([
      ['Planejamento', 'Quadros', 'bi-kanban'],
    ]);
    expect(mod.menu((c) => !c.endsWith('.view'))).toEqual([]);
  });

  it('escrita sem o cabeçalho CSRF → 403 csrf', async () => {
    const res = await pedir('admin', 'POST', `${PL}/planos`, {
      payload: { titulo: `X ${MARCA}` },
      csrf: false,
    });
    expect(res.statusCode).toBe(403);
    expect(corpo<{ erro: string }>(res).erro).toBe('csrf');
  });
});

// ------------------------------------------------------------------ planos, itens, auditoria e avisos

describe('planos e itens', () => {
  it('cria, edita item com responsável (aviso com link antigo), conclui, audita e recalcula', async () => {
    const marco = await marcoAuditoria();
    const plano = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/planos`, {
        payload: { titulo: `  Plano B ${MARCA}  `, tipo: 'project' },
      }),
    ).id;
    const obj = corpo<{ itens: { id: number }[] }>(
      await pedir('gestor', 'POST', `${PL}/planos/${plano}/itens`, {
        payload: { titulo: `Objetivo ${MARCA}`, tipo: 'objective' },
      }),
    ).itens[0]!.id;
    const acao = corpo<{ itens: { id: number; paiId: number | null }[] }>(
      await pedir('gestor', 'POST', `${PL}/planos/${plano}/itens`, {
        payload: { titulo: `Ação B ${MARCA}`, paiId: obj },
      }),
    ).itens.find((i) => i.paiId === obj)!.id;
    const ed = await pedir('gestor', 'PUT', `${PL}/itens/${acao}`, {
      payload: { progresso: 40, responsavelId: ids.colab, custo: '1.234,5' },
    });
    expect(ed.statusCode).toBe(200);
    const [aviso] = await amb.deps.banco.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, ids.colab!))
      .orderBy(desc(notifications.id))
      .limit(1);
    expect(aviso?.title).toBe(M.notificacaoResponsavelItem);
    expect(aviso?.link).toBe(`index.php?m=planejamento&page=plans&action=view&id=${plano}`);
    // XPL1: o tradutor leva o link (relativo ou absoluto do mesmo host) à tela, nunca para fora
    const opcoes = { basePath: '/app', modulos: MODULOS, appUrl: 'http://localhost:5173' };
    expect(destinoDoLink(aviso!.link, opcoes)?.caminho).toBe(`/app/planejamento/planos/${plano}`);
    const [p] = await amb.deps.banco.db.select().from(planPlans).where(eq(planPlans.id, plano));
    expect(p?.progress).toBe(40);
    const [o] = await amb.deps.banco.db.select().from(planPlanItems).where(eq(planPlanItems.id, obj));
    expect(o?.progress).toBe(40);
    // XPL7: custo acima do DECIMAL(12,2)
    const grande = await pedir('gestor', 'PUT', `${PL}/itens/${acao}`, { payload: { custo: '99999999999' } });
    expect(grande.statusCode).toBe(422);
    expect(corpo<{ mensagem: string }>(grande).mensagem).toBe(M.custoGrande);
    const concl = await pedir('gestor', 'POST', `${PL}/itens/${acao}/concluir`, {
      payload: { concluido: true },
    });
    expect(concl.statusCode).toBe(200);
    const [p2] = await amb.deps.banco.db.select().from(planPlans).where(eq(planPlans.id, plano));
    expect(p2?.progress).toBe(100);
    const aud = await auditoriaDepois(marco);
    const criar = aud.find((a) => a.acao === 'planejamento.plan_create' && a.entidadeId === String(plano));
    expect(criar).toMatchObject({ modulo: 'planejamento', entidade: 'plan_plans', usuario: ids.gestor });
    expect(JSON.parse(criar!.detalhes!)).toEqual({ title: `Plano B ${MARCA}`, template_id: null });
    // sem auditoria: adicionar, editar e concluir item (PL152). Fora as linhas do plano: num
    // banco novo o plano e o item podem ter o mesmo id (o plan_create entrava no filtro).
    expect(aud.filter((a) => a.entidade !== 'plan_plans' && a.entidadeId === String(acao))).toEqual([]);
  });

  it('plano arquivado: 409 ao editar e ao mudar o status; o papel abre com CSP', async () => {
    const plano = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/planos`, {
        payload: { titulo: `Plano C <b>${MARCA}</b>`, setor: 'Qualidade' },
      }),
    ).id;
    expect((await pedir('gestor', 'POST', `${PL}/planos/${plano}/arquivar`)).statusCode).toBe(200);
    const st = await pedir('gestor', 'POST', `${PL}/planos/${plano}/status`, {
      payload: { status: 'active' },
    });
    expect(st.statusCode).toBe(409);
    const add = await pedir('gestor', 'POST', `${PL}/planos/${plano}/itens`, { payload: { titulo: 'x' } });
    expect(add.statusCode).toBe(409);
    const papel = await pedir('leitor', 'GET', `${PL}/planos/${plano}/papel?capa=1`);
    expect(papel.statusCode).toBe(200);
    expect(papel.headers['content-type']).toContain('text/html');
    expect(String(papel.headers['content-security-policy'])).toContain("script-src 'nonce-");
    expect(papel.body).toContain(`Plano C &lt;b&gt;${MARCA}&lt;/b&gt;`);
    expect(papel.body).toContain('Plano de ação (5W2H)');
    expect(papel.body).toContain('Nenhum item cadastrado.');
    expect(papel.body).toContain('letter-spacing:.2em;text-transform:uppercase');
    expect((await pedir('leitor', 'GET', `${PL}/planos/999999999/papel`)).statusCode).toBe(404);
  });

  it('XPL6: reordenar com lista incompleta numera todos; XPL7: TEXT acima de 64 KB → 422; XPL15: tipo errado → 400', async () => {
    const db = amb.deps.banco.db;
    const plano = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/planos`, { payload: { titulo: `Plano XPL6 ${MARCA}` } }),
    ).id;
    for (const t of ['A', 'B', 'C']) {
      await pedir('gestor', 'POST', `${PL}/planos/${plano}/itens`, { payload: { titulo: `${t} ${MARCA}` } });
    }
    const ordem = async () =>
      (
        await db
          .select({ id: planPlanItems.id, ordem: planPlanItems.sortOrder })
          .from(planPlanItems)
          .where(eq(planPlanItems.planId, plano))
          .orderBy(planPlanItems.sortOrder, planPlanItems.id)
      ).map((i) => i.id);
    const [a, b, c] = await ordem();
    const r = await pedir('gestor', 'POST', `${PL}/planos/${plano}/itens/reordenar`, {
      payload: { paiId: null, ids: [c, 999_999_999] },
    });
    expect(r.statusCode).toBe(200);
    expect(await ordem()).toEqual([c, a, b]);
    const ordens = await db
      .select({ ordem: planPlanItems.sortOrder })
      .from(planPlanItems)
      .where(eq(planPlanItems.planId, plano));
    expect(new Set(ordens.map((o) => o.ordem)).size).toBe(3);
    const grande = await pedir('gestor', 'PUT', `${PL}/itens/${a}`, {
      payload: { titulo: 'x', descricao: 'é'.repeat(33_000) },
    });
    expect(grande.statusCode).toBe(422);
    expect(corpo<{ mensagem: string }>(grande).mensagem).toBe(M.textoGrande('Por quê (justificativa)'));
    const lista = await pedir('gestor', 'PUT', `${PL}/itens/${a}`, { payload: { titulo: ['x'] } });
    expect(lista.statusCode).toBe(400);
  });

  it('XPL9: mover para a coluna concluída não altera ação de plano arquivado', async () => {
    const db = amb.deps.banco.db;
    const plano = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/planos`, { payload: { titulo: `Plano XPL9 ${MARCA}` } }),
    ).id;
    const item = corpo<{ itens: { id: number }[] }>(
      await pedir('gestor', 'POST', `${PL}/planos/${plano}/itens`, { payload: { titulo: `Ação ${MARCA}` } }),
    ).itens[0]!.id;
    const quadro = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/quadros`, { payload: { nome: `Quadro XPL9 ${MARCA}` } }),
    ).id;
    const colunas = corpo<{ colunas: { id: number; concluida: boolean }[] }>(
      await pedir('gestor', 'GET', `${PL}/quadros/${quadro}/estado`),
    ).colunas;
    const feita = colunas.find((c) => c.concluida)!.id;
    const cartao = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/quadros/${quadro}/cartoes`, {
        payload: { titulo: `Cartão ${MARCA}`, colunaId: colunas[0]!.id, itemPlanoId: item },
      }),
    ).id;
    expect((await pedir('gestor', 'POST', `${PL}/planos/${plano}/arquivar`)).statusCode).toBe(200);
    const mv = await pedir('gestor', 'POST', `${PL}/cartoes/${cartao}/mover`, {
      payload: { colunaId: feita, ids: [cartao] },
    });
    expect(mv.statusCode).toBe(200);
    const [i] = await db.select().from(planPlanItems).where(eq(planPlanItems.id, item));
    expect(i?.status).not.toBe('done');
    expect(i?.completedAt).toBeNull();
    // desarquivado, a sincronização volta (PL98)
    await pedir('gestor', 'POST', `${PL}/planos/${plano}/desarquivar`);
    await pedir('gestor', 'POST', `${PL}/cartoes/${cartao}/mover`, { payload: { colunaId: colunas[0]!.id } });
    await pedir('gestor', 'POST', `${PL}/cartoes/${cartao}/mover`, { payload: { colunaId: feita } });
    const [i2] = await db.select().from(planPlanItems).where(eq(planPlanItems.id, item));
    expect(i2?.status).toBe('done');
  });

  it('o PDF do plano sai do motor do PDF', async () => {
    const plano = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/planos`, { payload: { titulo: `Plano PDF ${MARCA}` } }),
    ).id;
    const r = await pedir('leitor', 'GET', `${PL}/planos/${plano}/pdf`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  }, 60_000);
});

// ------------------------------------------------------------------ quadros: privacidade e XPL

describe('quadros', () => {
  let privado: number;
  let coluna: number;
  let cartao: number;
  beforeAll(async () => {
    privado = corpo<{ id: number }>(
      await pedir('colab', 'POST', `${PL}/quadros`, { payload: { nome: `Privado ${MARCA}`, privado: true } }),
    ).id;
    coluna = corpo<{ colunas: { id: number }[] }>(
      await pedir('colab', 'GET', `${PL}/quadros/${privado}/estado`),
    ).colunas[0]!.id;
    cartao = corpo<{ id: number }>(
      await pedir('colab', 'POST', `${PL}/quadros/${privado}/cartoes`, {
        payload: { titulo: `Cartão privado ${MARCA}`, colunaId: coluna, responsavelId: ids.colab2 },
      }),
    ).id;
  });

  it('PL69: quem não vê recebe 404 em todas as rotas do quadro, do cartão e da coluna', async () => {
    const chamadas: [Metodo, string, unknown?][] = [
      ['GET', `/quadros/${privado}`],
      ['GET', `/quadros/${privado}/estado`],
      ['POST', `/quadros/${privado}/cartoes`, { titulo: 'x' }],
      ['GET', `/cartoes/${cartao}`],
      ['PUT', `/cartoes/${cartao}`, { titulo: 'x' }],
      ['POST', `/cartoes/${cartao}/mover`, { colunaId: coluna }],
      ['POST', `/cartoes/${cartao}/checklist/0`, { feito: true }],
      ['POST', `/cartoes/${cartao}/comentarios`, { texto: 'x' }],
      ['DELETE', `/cartoes/${cartao}`],
    ];
    for (const [m, u, b] of chamadas) {
      const r = await pedir('colab2', m, `${PL}${u}`, b === undefined ? {} : { payload: b });
      expect(r.statusCode, `${m} ${u}`).toBe(404);
    }
    expect((await pedir('gestor', 'GET', `${PL}/quadros/${privado}`)).statusCode).toBe(200);
    const lista = corpo<{ quadros: { id: number }[] }>(await pedir('colab2', 'GET', `${PL}/quadros`));
    expect(lista.quadros.map((q) => q.id)).not.toContain(privado);
  });

  it('XPL2: o cartão atribuído em quadro privado de outro não aparece no Painel', async () => {
    const resp = await pedir('colab2', 'GET', `${PL}/painel`);
    expect(resp.statusCode, resp.body.slice(0, 300)).toBe(200);
    const painel = corpo<{ meusCartoes: { id: number }[] }>(resp);
    expect(painel.meusCartoes.map((c) => c.id)).not.toContain(cartao);
    // como membro, aparece
    await amb.deps.banco.db.execute(
      sql`INSERT INTO plan_board_members (board_id, user_id, role) VALUES (${privado}, ${ids.colab2}, 'member')`,
    );
    const depois = corpo<{ meusCartoes: { id: number }[] }>(await pedir('colab2', 'GET', `${PL}/painel`));
    expect(depois.meusCartoes.map((c) => c.id)).toContain(cartao);
    await amb.deps.banco.db.execute(
      sql`DELETE FROM plan_board_members WHERE board_id = ${privado} AND user_id = ${ids.colab2}`,
    );
  });

  it('XPL3: o aviso do comentário não vai a quem não vê o quadro', async () => {
    const antes = await amb.deps.banco.db
      .select({ id: notifications.id })
      .from(notifications)
      .where(eq(notifications.userId, ids.colab2!));
    const r = await pedir('colab', 'POST', `${PL}/cartoes/${cartao}/comentarios`, {
      payload: { texto: `Comentário ${MARCA}` },
    });
    expect(r.statusCode).toBe(200);
    const depois = await amb.deps.banco.db
      .select({ id: notifications.id })
      .from(notifications)
      .where(eq(notifications.userId, ids.colab2!));
    expect(depois.length).toBe(antes.length);
  });

  it('PL55: criar cartão toca o updated_at do quadro; XPL7: etiquetas acima da coluna → 422', async () => {
    const db = amb.deps.banco.db;
    await db.execute(sql`UPDATE plan_boards SET updated_at = '2020-01-01 00:00:00' WHERE id = ${privado}`);
    await pedir('colab', 'POST', `${PL}/quadros/${privado}/cartoes`, {
      payload: { titulo: `Outro ${MARCA}`, colunaId: coluna },
    });
    const [q] = await db
      .select({ u: planBoards.updatedAt })
      .from(planBoards)
      .where(eq(planBoards.id, privado));
    expect(q!.u > '2020-01-01 00:00:00').toBe(true);
    const r = await pedir('colab', 'PUT', `${PL}/cartoes/${cartao}`, {
      payload: {
        titulo: 'x',
        etiquetas: Array.from({ length: 30 }, (_, i) => `etiqueta-${i}-abc`).join(','),
      },
    });
    expect(r.statusCode).toBe(422);
    expect(corpo<{ mensagem: string }>(r).mensagem).toBe(M.etiquetasGrandes(255));
  });

  it('XPL17: excluir pede a confirmação no corpo e apaga os cartões junto', async () => {
    const q = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/quadros`, { payload: { nome: `Apagar ${MARCA}` } }),
    ).id;
    const col = corpo<{ colunas: { id: number }[] }>(
      await pedir('gestor', 'GET', `${PL}/quadros/${q}/estado`),
    ).colunas[0]!.id;
    await pedir('gestor', 'POST', `${PL}/quadros/${q}/cartoes`, {
      payload: { titulo: `C ${MARCA}`, colunaId: col },
    });
    const contagem = corpo<Record<string, number>>(
      await pedir('gestor', 'GET', `${PL}/quadros/${q}/exclusao`),
    );
    expect(Object.values(contagem)).toContain(1);
    const sem = await pedir('gestor', 'DELETE', `${PL}/quadros/${q}`, { payload: {} });
    expect(sem.statusCode).toBe(400);
    expect(corpo<{ mensagem: string }>(sem).mensagem).toBe(M.confirmeExclusaoQuadro);
    const marco = await marcoAuditoria();
    expect(
      (await pedir('gestor', 'DELETE', `${PL}/quadros/${q}`, { payload: { confirmar: true } })).statusCode,
    ).toBe(200);
    const restam = await amb.deps.banco.db.select().from(planBoardCards).where(eq(planBoardCards.boardId, q));
    expect(restam).toEqual([]);
    const aud = await auditoriaDepois(marco);
    expect(aud.map((a) => a.acao)).toEqual(['planejamento.board_delete']);
    expect(JSON.parse(aud[0]!.detalhes!)).toEqual({ name: `Apagar ${MARCA}` });
  });
});

// ------------------------------------------------------------------ diagramas

describe('diagramas', () => {
  let publico: number;
  let privado: number;
  beforeAll(async () => {
    publico = corpo<{ id: number }>(
      await pedir('colab', 'POST', `${PL}/diagramas`, {
        payload: { titulo: `Público ${MARCA}`, publico: true },
      }),
    ).id;
    privado = corpo<{ id: number }>(
      await pedir('colab', 'POST', `${PL}/diagramas`, {
        payload: { titulo: `Privado ${MARCA}`, publico: false },
      }),
    ).id;
  });

  const desenho = (id: number, quem: string, texto: string | Buffer) =>
    amb.app.inject({
      method: 'PUT',
      url: `${PL}/diagramas/${id}/desenho`,
      cookies: comSessao(sessoes[quem]!).cookies,
      headers: { ...comSessao(sessoes[quem]!).headers, 'content-type': 'application/json' },
      payload: texto,
    });

  it('PL108: privado só para o autor e para quem tem diagrams.delete; inexistente → 404', async () => {
    const urls: [Metodo, string, unknown?][] = [
      ['GET', `/diagramas/${privado}`],
      ['GET', `/diagramas/${privado}/versoes`],
      ['GET', `/diagramas/${privado}/versoes/1`],
      ['GET', `/diagramas/${privado}/exportar`],
      ['PUT', `/diagramas/${privado}/propriedades`, { titulo: 'x' }],
      ['POST', `/diagramas/${privado}/restaurar`, { versao: 1 }],
    ];
    for (const [m, u, b] of urls) {
      const r = await pedir('colab2', m, `${PL}${u}`, b === undefined ? {} : { payload: b });
      expect(r.statusCode, `${m} ${u}`).toBe(403);
      expect(corpo<{ mensagem: string }>(r).mensagem).toBe(M.diagramaPrivado);
    }
    const r = await desenho(privado, 'colab2', JSON.stringify({ dados: { nodes: [] } }));
    expect(r.statusCode).toBe(403);
    expect((await pedir('gestor', 'GET', `${PL}/diagramas/${privado}`)).statusCode).toBe(200);
    expect((await pedir('colab', 'GET', `${PL}/diagramas/${privado}`)).statusCode).toBe(200);
    const nao = await pedir('colab2', 'GET', `${PL}/diagramas/999999999`);
    expect(nao.statusCode).toBe(404);
    expect(corpo<{ mensagem: string }>(nao).mensagem).toBe(M.diagramaNaoEncontrado);
    const lista = corpo<{ diagramas: { id: number }[] }>(await pedir('colab2', 'GET', `${PL}/diagramas`));
    expect(lista.diagramas.map((d) => d.id)).toContain(publico);
    expect(lista.diagramas.map((d) => d.id)).not.toContain(privado);
  });

  it('PL125: 413 exatamente acima de 2 097 152 bytes; JSON, UTF-8 e profundidade → 400', async () => {
    const base = JSON.stringify({ titulo: `Público ${MARCA}`, dados: { nodes: [] }, nota: '' });
    const exato = base.replace('"nota":""', `"nota":"${'a'.repeat(2_097_152 - Buffer.byteLength(base))}"`);
    expect(Buffer.byteLength(exato)).toBe(2_097_152);
    expect((await desenho(publico, 'colab', exato)).statusCode).toBe(200);
    const grande = await desenho(publico, 'colab', `${exato} `);
    expect(grande.statusCode).toBe(413);
    expect(corpo<{ mensagem: string }>(grande)).toEqual({ erro: 'grande', mensagem: M.diagramaGrande });
    for (const ruim of [
      '{',
      Buffer.concat([Buffer.from('{"titulo":"'), Buffer.from([0xc3]), Buffer.from('"}')]),
      `{"a":${'['.repeat(31)}${']'.repeat(31)}}`,
    ]) {
      const r = await desenho(publico, 'colab', ruim);
      expect(r.statusCode).toBe(400);
      expect(corpo<{ mensagem: string }>(r).mensagem).toBe(M.jsonInvalido);
    }
    expect((await desenho(publico, 'colab', `{"a":${'['.repeat(30)}${']'.repeat(30)}}`)).statusCode).toBe(
      200,
    );
  });

  it('salvar, XPL5, versões, restaurar e exportar', async () => {
    const det = corpo<{ diagrama: { versao: number } }>(
      await pedir('colab', 'GET', `${PL}/diagramas/${publico}`),
    );
    const v0 = det.diagrama.versao;
    const marco = await marcoAuditoria();
    const s1 = corpo<{ versao: number; mudou: boolean }>(
      await desenho(
        publico,
        'colab',
        JSON.stringify({ versaoBase: v0, dados: { nodes: [{ id: 'a', text: 'Início' }] } }),
      ),
    );
    expect(s1).toMatchObject({ versao: v0 + 1, mudou: true });
    // outra tela, com a versão antiga e outro desenho → 409
    const conflito = await desenho(
      publico,
      'colab',
      JSON.stringify({ versaoBase: v0, dados: { nodes: [{ id: 'b' }] } }),
    );
    expect(conflito.statusCode).toBe(409);
    expect(corpo<{ mensagem: string }>(conflito).mensagem).toBe(M.diagramaSalvoEmOutraTela(v0 + 1));
    // sem mudança no desenho, só o título
    const s2 = corpo<{ versao: number; mudou: boolean; titulo: string }>(
      await desenho(
        publico,
        'colab',
        JSON.stringify({ titulo: `Renomeado ${MARCA}`, dados: { nodes: [{ id: 'a', text: 'Início' }] } }),
      ),
    );
    expect(s2).toMatchObject({ versao: v0 + 1, mudou: false, titulo: `Renomeado ${MARCA}` });
    const versoes = corpo<{ versoes: { versao: number }[] }>(
      await pedir('colab', 'GET', `${PL}/diagramas/${publico}/versoes`),
    );
    expect(versoes.versoes.map((v) => v.versao)[0]).toBe(v0 + 1);
    const rest = await pedir('colab', 'POST', `${PL}/diagramas/${publico}/restaurar`, {
      payload: { versao: 1 },
    });
    expect(corpo<{ mensagem: string }>(rest).mensagem).toBe(M.versaoRestaurada(1, v0 + 2));
    const json = await pedir('leitor', 'GET', `${PL}/diagramas/${publico}/exportar?formato=json&v=${v0 + 1}`);
    expect(json.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(json.headers['content-disposition']).toBe(
      `attachment; filename="renomeado-sigiloso-q7z-v${v0 + 1}.json"`,
    );
    expect(json.headers['x-content-type-options']).toBe('nosniff');
    expect(json.headers['cache-control']).toBe('no-store');
    expect(json.body).toContain('\n    "v": 1,');
    const svg = await pedir('leitor', 'GET', `${PL}/diagramas/${publico}/exportar`);
    expect(svg.body.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg')).toBe(true);
    const aud = (await auditoriaDepois(marco)).map((a): [string, unknown] => [
      a.acao,
      JSON.parse(a.detalhes ?? 'null') as unknown,
    ]);
    expect(aud).toEqual([
      ['planejamento.diagram_save', { title: `Público ${MARCA}`, version: v0 + 1 }],
      ['planejamento.diagram_restore', { from_version: 1, version: v0 + 2 }],
      ['planejamento.diagram_export', { format: 'json', version: v0 + 1 }],
      ['planejamento.diagram_export', { format: 'svg', version: v0 + 2 }],
    ]);
  });

  it('XPL10: salvar como modelo respeita os limites dos modelos', async () => {
    const nos = Array.from({ length: 401 }, (_, i) => ({ id: `n${i + 1}` }));
    const r = await pedir('gestor', 'POST', `${PL}/diagramas/${publico}/modelo`, {
      payload: { nome: `Modelo grande ${MARCA}`, dados: { nodes: nos } },
    });
    expect(r.statusCode).toBe(422);
    expect(corpo<{ mensagem: string }>(r).mensagem).toBe(M.modeloDiagramaNosDemais(401));
    const ok = await pedir('gestor', 'POST', `${PL}/diagramas/${publico}/modelo`, {
      payload: { nome: `Modelo ok ${MARCA}` },
    });
    expect(ok.statusCode).toBe(200);
    const [t] = await amb.deps.banco.db
      .select()
      .from(planTemplates)
      .where(eq(planTemplates.id, corpo<{ id: number }>(ok).id));
    expect(t).toMatchObject({ kind: 'diagram', isBuiltin: false, active: true });
    // XPL19: sem nome, o título do diagrama (até 200) é cortado nos 150 da coluna
    const longo = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/diagramas`, {
        payload: { titulo: `${MARCA} ${'á'.repeat(180)}` },
      }),
    ).id;
    const semNome = await pedir('gestor', 'POST', `${PL}/diagramas/${longo}/modelo`, {
      payload: { nome: '' },
    });
    expect(semNome.statusCode, semNome.body).toBe(200);
    const [t2] = await amb.deps.banco.db
      .select({ nome: planTemplates.name })
      .from(planTemplates)
      .where(eq(planTemplates.id, corpo<{ id: number }>(semNome).id));
    expect([...t2!.nome].length).toBe(150);
    expect(t2!.nome.startsWith(MARCA)).toBe(true);
  });
});

// ------------------------------------------------------------------ modelos

describe('o que as telas da web leem (etapa web)', () => {
  it('XPL12: o detalhe do diagrama traduz os links relativos dos nós; absolutos ficam de fora', async () => {
    const id = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/diagramas`, {
        payload: { titulo: `Links ${MARCA}`, publico: true },
      }),
    ).id;
    const v0 = corpo<{ diagrama: { versao: number } }>(await pedir('gestor', 'GET', `${PL}/diagramas/${id}`))
      .diagrama.versao;
    const nos = [
      { id: 'a', link: 'index.php?m=planejamento&page=plans&action=view&id=12' },
      { id: 'b', link: '?m=modulo-que-nao-existe&page=x' },
      { id: 'c', link: 'https://example.com/a' },
      { id: 'd', link: './outra/pagina?x=1#y' },
      { id: 'e', link: 'index.php?m=planejamento&page=plans&action=view&id=12' },
    ];
    const s = await amb.app.inject({
      method: 'PUT',
      url: `${PL}/diagramas/${id}/desenho`,
      cookies: comSessao(sessoes.gestor!).cookies,
      headers: { ...comSessao(sessoes.gestor!).headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ versaoBase: v0, dados: { nodes: nos } }),
    });
    expect(s.statusCode).toBe(200);
    const det = corpo<Planejamento.DetalheDiagramaResposta>(
      await pedir('gestor', 'GET', `${PL}/diagramas/${id}`),
    );
    expect(det.links).toEqual({
      'index.php?m=planejamento&page=plans&action=view&id=12': '/app/planejamento/planos/12',
      '?m=modulo-que-nao-existe&page=x': null,
      './outra/pagina?x=1#y': '/outra/pagina?x=1#y',
    });
    // as janelas do editor: modelos de diagrama (templates.edit) e planos (diagrams.edit)
    expect(Array.isArray(det.modelosDiagrama)).toBe(true);
    expect(det.modelosDiagrama.length).toBeGreaterThan(0);
    const leitor = corpo<Planejamento.DetalheDiagramaResposta>(
      await pedir('leitor', 'GET', `${PL}/diagramas/${id}`),
    );
    expect(leitor.modelosDiagrama).toEqual([]);
    expect(leitor.planos).toEqual([]);
    expect(leitor.links['index.php?m=planejamento&page=plans&action=view&id=12']).toBe(
      '/app/planejamento/planos/12',
    );
  });

  it('o formulário de quadro recebe os planos não arquivados para vincular', async () => {
    const plano = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/planos`, { payload: { titulo: `Plano do quadro ${MARCA}` } }),
    ).id;
    const r = corpo<Planejamento.ModelosQuadroResposta>(await pedir('colab', 'GET', `${PL}/quadros/modelos`));
    expect(r.planos.map((p) => p.id)).toContain(plano);
    await pedir('gestor', 'POST', `${PL}/planos/${plano}/arquivar`);
    const r2 = corpo<Planejamento.ModelosQuadroResposta>(
      await pedir('colab', 'GET', `${PL}/quadros/modelos`),
    );
    expect(r2.planos.map((p) => p.id)).not.toContain(plano);
  });
});

describe('modelos', () => {
  it('valida, duplica, alterna, não exclui os do sistema e audita', async () => {
    const invalido = await pedir('gestor', 'POST', `${PL}/modelos`, {
      payload: { tipo: 'plan', nome: `M ${MARCA}`, conteudo: '{' },
    });
    expect(corpo<{ mensagem: string }>(invalido).mensagem).toBe(M.modeloJsonInvalido);
    const marco = await marcoAuditoria();
    const id = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/modelos`, {
        payload: {
          tipo: 'board',
          nome: ` Quadro M ${MARCA} `,
          conteudo: '{"columns":[{"name":"A"}]}',
          ordem: '7abc',
        },
      }),
    ).id;
    const dup = corpo<{ id: number }>(await pedir('gestor', 'POST', `${PL}/modelos/${id}/duplicar`)).id;
    const [copia] = await amb.deps.banco.db.select().from(planTemplates).where(eq(planTemplates.id, dup));
    expect(copia).toMatchObject({ name: `Quadro M ${MARCA} (cópia)`, sortOrder: 8, isBuiltin: false });
    expect(
      corpo<{ mensagem: string }>(await pedir('gestor', 'POST', `${PL}/modelos/${id}/alternar`)).mensagem,
    ).toBe(M.modeloDesativado);
    const [sistema] = await amb.deps.banco.db
      .select({ id: planTemplates.id })
      .from(planTemplates)
      .where(eq(planTemplates.isBuiltin, true))
      .limit(1);
    const del = await pedir('gestor', 'DELETE', `${PL}/modelos/${sistema!.id}`);
    expect(del.statusCode).toBe(409);
    expect(corpo<{ mensagem: string }>(del).mensagem).toBe(M.modeloSistemaNaoExclui);
    const grande = await pedir('gestor', 'PUT', `${PL}/modelos/${id}`, {
      payload: { nome: 'x', conteudo: '{"columns":[{"name":"A"}]}', ordem: 3e9 },
    });
    expect(corpo<{ mensagem: string }>(grande).mensagem).toBe(M.ordemGrande);
    const aud = (await auditoriaDepois(marco)).map((a): [string, unknown] => [
      a.acao,
      JSON.parse(a.detalhes ?? 'null') as unknown,
    ]);
    expect(aud).toEqual([
      ['planejamento.template_create', { name: `Quadro M ${MARCA}`, kind: 'board' }],
      ['planejamento.template_duplicate', { from: id, name: `Quadro M ${MARCA}` }],
      ['planejamento.template_deactivate', { name: `Quadro M ${MARCA}` }],
    ]);
    const lista = corpo<{ modelos: { id: number }[]; inativos: boolean }>(
      await pedir('gestor', 'GET', `${PL}/modelos?inativos=1&tipo=board`),
    );
    expect(lista.inativos).toBe(true);
    expect(lista.modelos.map((m) => m.id)).toContain(id);
    // leitor não vê os desativados (sem templates.edit)
    expect(
      corpo<{ inativos: boolean }>(await pedir('leitor', 'GET', `${PL}/modelos?inativos=1`)).inativos,
    ).toBe(false);
  });
});

// ------------------------------------------------------------------ tradutor dos endereços antigos

describe('endereços antigos (PL154, §3.5)', () => {
  const op = { basePath: '/app', modulos: MODULOS };
  const tr = (q: string) => traduzirEnderecoAntigo(q, op);

  it('leva cada endereço do PHP à tela equivalente', () => {
    expect(tr('m=planejamento')?.caminho).toBe('/app/planejamento');
    expect(tr('m=planejamento&page=PLANS&action=view&id=12abc')?.caminho).toBe('/app/planejamento/planos/12');
    expect(tr('m=planejamento&page=plans&action=print&id=3&cover=1&pdf=0&layout=2')?.caminho).toBe(
      '/app/planejamento/planos/3/papel?capa=1&layout=2',
    );
    expect(tr('m=planejamento&page=plans&status=')?.caminho).toBe('/app/planejamento/planos?status=todos');
    expect(tr('m=planejamento&page=boards&action=view&id=4&card=9')?.caminho).toBe(
      '/app/planejamento/quadros/4?cartao=9',
    );
    expect(tr('m=planejamento&page=diagrams&action=export&id=5&format=json')?.caminho).toBe(
      '/app/api/planejamento/diagramas/5/exportar?formato=json',
    );
    expect(tr('m=planejamento&page=templates&inactive=1')?.caminho).toBe(
      '/app/planejamento/modelos?inativos=1',
    );
    // ação de POST, API, id ausente e página desconhecida: sem tela
    for (const q of [
      'm=planejamento&page=plans&action=delete&id=3',
      'm=planejamento&page=api&action=plan_tree&plan_id=1',
      'm=planejamento&page=plans&action=view',
      'm=planejamento&page=nada',
      'm=admin&a=module&slug=planejamento',
    ])
      expect(tr(q), q).toBeNull();
  });

  it('nunca leva para fora do app', () => {
    const lixo = [
      '//evil.example.com',
      '%2F%2Fevil',
      'https:',
      '../../',
      '\\\\x',
      '@evil',
      '%0d%0aX:1',
      'javascript:x',
    ];
    for (const pagina of ['plans', 'boards', 'diagrams', 'templates', 'dashboard', ...lixo]) {
      for (const acao of ['', 'view', 'edit', 'print', 'export', 'versions', 'create', ...lixo]) {
        for (const v of ['1', ...lixo]) {
          const q = `m=planejamento&page=${encodeURIComponent(pagina)}&action=${encodeURIComponent(acao)}&id=${encodeURIComponent(v)}&q=${encodeURIComponent(v)}&scope=${encodeURIComponent(v)}`;
          const d = tr(q);
          if (d) {
            const caminho = d.caminho.split('?')[0]!;
            expect(caminho.startsWith('/app/') || caminho === '/app', q).toBe(true);
            expect(caminho.includes('//') || caminho.includes('..') || caminho.includes('\\'), q).toBe(false);
          }
        }
      }
    }
  });
});

// ------------------------------------------------------------------ recálculo em lote (PL155)

describe('recálculo em lote', () => {
  it('prévia não grava; --aplicar grava numa transação e audita sem usuário; saída só com números', async () => {
    const db = amb.deps.banco.db;
    const plano = corpo<{ id: number }>(
      await pedir('gestor', 'POST', `${PL}/planos`, { payload: { titulo: `Lote ${MARCA}` } }),
    ).id;
    const meta = corpo<{ itens: { id: number }[] }>(
      await pedir('gestor', 'POST', `${PL}/planos/${plano}/itens`, {
        payload: { titulo: `Meta ${MARCA}`, tipo: 'goal' },
      }),
    ).itens[0]!.id;
    const tarefa = corpo<{ itens: { id: number; paiId: number | null }[] }>(
      await pedir('gestor', 'POST', `${PL}/planos/${plano}/itens`, {
        payload: { titulo: `Tarefa ${MARCA}`, paiId: meta, tipo: 'task' },
      }),
    ).itens.find((i) => i.paiId === meta)!.id;
    await db.update(planPlanItems).set({ progress: 80 }).where(eq(planPlanItems.id, tarefa));
    // o progresso gravado fica velho (como depois da correção P3/P4/P5 no PHP)
    const saida: string[] = [];
    const erros: string[] = [];
    const s = { linha: (t: string) => saida.push(t), erro: (t: string) => erros.push(t) };
    expect(await recalcularEmLote(db, ['--x'], s)).toBe(2);
    expect(erros[0]).toContain('Opção desconhecida: --x');
    saida.length = 0;
    expect(await recalcularEmLote(db, [], s)).toBe(0);
    expect(saida.join('\n')).toContain(`   - plano ${plano}: 0% → 80%`);
    expect(saida.join('\n')).toContain(`   - item ${meta} (meta) do plano ${plano}: 0% → 80%`);
    expect(saida.join('\n')).not.toContain(MARCA);
    const [antes] = await db.select({ p: planPlans.progress }).from(planPlans).where(eq(planPlans.id, plano));
    expect(antes!.p).toBe(0);
    const marco = await marcoAuditoria();
    saida.length = 0;
    expect(await recalcularEmLote(db, ['--aplicar'], s)).toBe(0);
    expect(saida[0]).toContain('— GRAVADO.');
    const [depois] = await db
      .select({ p: planPlans.progress })
      .from(planPlans)
      .where(eq(planPlans.id, plano));
    expect(depois!.p).toBe(80);
    const aud = (await auditoriaDepois(marco)).filter((a) => a.entidadeId === String(plano));
    expect(aud).toEqual([
      expect.objectContaining({
        acao: 'plan_progress_recalculated',
        modulo: 'planejamento',
        entidade: 'plan_plans',
        usuario: null,
      }),
    ]);
    expect(JSON.parse(aud[0]!.detalhes!)).toEqual({
      antes: 0,
      depois: 80,
      itens: [{ id: meta, antes: 0, depois: 80 }],
      origem: 'apps/api/scripts/planejamento-recalcular.mjs',
    });
  });

  it('o script do operador roda a prévia (código 0) e recusa opção desconhecida (código 2)', async () => {
    const c = configDeTeste();
    const env = {
      ...process.env,
      NODE_ENV: 'test',
      APP_URL: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      DB_SOCKET: c.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
      DB_USER: c.DB_USER,
      DB_PASSWORD: c.DB_PASSWORD,
      DB_NAME: c.DB_NAME,
      REDIS_URL: c.REDIS_URL,
      SESSION_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres-0123456789',
    };
    const script = join(import.meta.dirname, '..', '..', 'scripts', 'planejamento-recalcular.mjs');
    const r = await promisify(execFile)(process.execPath, [script], { env });
    expect(r.stdout).toMatch(/^\d+ plano\(s\) conferido\(s\); \d+ mudam de progresso; /);
    expect(r.stdout).not.toContain(MARCA);
    await expect(promisify(execFile)(process.execPath, [script, '--nada'], { env })).rejects.toMatchObject({
      code: 2,
    });
  }, 60_000);
});

// ------------------------------------------------------------------ LGPD

describe('LGPD', () => {
  it('nenhum título, nome ou comentário dos testes aparece nos logs', () => {
    const tudo = logs.join('');
    expect(tudo.length).toBeGreaterThan(0);
    expect(tudo).not.toContain(MARCA);
    expect(tudo).not.toContain('@example.com');
  });
});
