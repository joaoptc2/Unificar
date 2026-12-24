/**
 * Integração da Manutenção, parte (b) — docs/porte-manutencao.md §18.7.4:
 * a matriz de permissões de cada rota da parte (b) com os 4 presets, o admin
 * global e quem não tem nada (e o 401 sem sessão); o CSRF que audita;
 * nenhum GET grava (o painel não grava o aviso de atraso, DM101); as
 * divergências do servidor — ENUM conferido (XM104), unidade conferida
 * (XM105), 404 do inexistente (XM106), peça nova com a entrada inicial na
 * mesma transação (XM107), conformidade até 100% (XM109), local da rota
 * (XM110), arquivos na raiz privada (XM111) e sem órfão (XM112), lista com
 * aviso de corte (XM116) e sem assinatura (XM118), avisos do que não foi
 * gravado (XM119), exclusão de rota com a contagem (XM120/DM108), a corrida
 * do "Gerar OS" (XM103: dez cliques, uma OS); os tetos; e nada de dado
 * pessoal no log nem na auditoria.
 *
 * Dados fictícios, com o prefixo P no nome; as pastas de arquivos são
 * temporárias.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { and, desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog } from '@unificar/db';
import { CATALOGO, Manutencao } from '@unificar/shared';
import { exigirViewNaEscrita } from '../../src/modulos/manutencao/comum';
import { linhasEmFluxo, mtbfDias, type FluxoDeLinhas } from '../../src/modulos/manutencao/rotasGestao';
import { isoSaoPaulo } from '../../src/nucleo/datas';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import {
  PNG_1PX,
  chavesDoPreset,
  criarEquipamento,
  criarOs,
  criarPeca,
  criarSetorMan,
  limparGestao,
  limparManutencao,
  pastasDeTeste,
} from '../apoio/manutencao';

const G = Manutencao.MENSAGENS_GESTAO_MANUTENCAO;
const P = 'mt7g_';
const SENHA = 'Senha@Forte1';
const MAN = `${API}/manutencao`;
/** A recusa da validação do contrato (servidor.ts): 400, antes do handler. */
const VALIDACAO = 'Dados inválidos na requisição.';

type Quem = 'admin' | 'gestor' | 'manutencao' | 'limpeza' | 'visualizador' | 'nada';
const TODOS: Quem[] = ['admin', 'gestor', 'manutencao', 'limpeza', 'visualizador', 'nada'];
const PRESETS: Record<Exclude<Quem, 'admin' | 'nada'>, keyof typeof Manutencao.PRESETS_MANUTENCAO> = {
  gestor: 'manager',
  manutencao: 'maintenance',
  limpeza: 'cleaning',
  visualizador: 'viewer',
};
const sessoes = {} as Record<Quem, Sessao>;
const ids = {} as Record<Quem, number>;
let amb: AmbienteTeste;
let pastas: ReturnType<typeof pastasDeTeste>;
const logs: string[] = [];
const db = () => amb.deps.banco.db;
type Linha = Record<string, unknown>;
const linhas = async <T = Linha>(q: ReturnType<typeof sql>) =>
  ((await db().execute(q)) as unknown as [T[]])[0];
const insert = async (q: ReturnType<typeof sql>) =>
  Number(((await db().execute(q)) as unknown as [{ insertId: number }])[0].insertId);

/** A última linha da auditoria antes deste arquivo (a conferência de LGPD olha as de depois). */
let audInicio = 0;
/** Da outra unidade (XM105): o hospital 2 e um registro de cada coisa nele. */
const outra = { equipamento: 0, peca: 0, checklist: 0, setor: 0, rota: 0 };

beforeAll(async () => {
  pastas = pastasDeTeste();
  const destino = new Writable({
    write(c, _e, feito) {
      logs.push(c.toString());
      feito();
    },
  });
  amb = await montarAmbiente({
    extra: { UPLOADS_DIR: pastas.uploads, STORAGE_DIR: pastas.storage },
    logger: { level: 'info', stream: destino },
  });
  await limparGestao(db(), P);
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  audInicio = Number((await linhas<{ n: number }>(sql`SELECT MAX(id) AS n FROM audit_log`))[0]!.n ?? 0);
  const hash = await gerarHashSenha(SENHA);
  for (const q of TODOS) {
    const login = `${P}${q}`;
    ids[q] = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${q}`,
      email: `${login}@example.com`,
      admin: q === 'admin',
    });
    if (q !== 'admin' && q !== 'nada')
      await conceder(db(), 'user', ids[q], 'manutencao', chavesDoPreset(PRESETS[q]));
    if (q === 'nada') await conceder(db(), 'user', ids[q], 'intranet', ['documents.view']);
    await limparTentativas(amb.deps);
    sessoes[q] = (await entrar(amb.app, login, SENHA)).sessao!;
  }
  await db().execute(sql`INSERT IGNORE INTO man_hospitals (id, name) VALUES (2, 'Unidade 2 de teste')`);
  outra.equipamento = await criarEquipamento(db(), `${P}eq outra unidade`, { hospitalId: 2 });
  outra.peca = await insert(
    sql`INSERT INTO man_parts (hospital_id, name, quantity, min_quantity) VALUES (2, ${`${P}peça outra`}, 5, 1)`,
  );
  outra.setor = await insert(
    sql`INSERT INTO man_sectors (hospital_id, name) VALUES (2, ${`${P}setor outra`})`,
  );
  outra.checklist = await insert(
    sql`INSERT INTO man_cleaning_schedules (hospital_id, title, type, frequency, checklist_items) VALUES (2, ${`${P}checklist outra`}, 'concurrent', 'daily', '["a"]')`,
  );
  outra.rota = await insert(
    sql`INSERT INTO man_inspection_routes (hospital_id, title, locations) VALUES (2, ${`${P}rota outra`}, '["x"]')`,
  );
}, 120_000);

afterAll(async () => {
  await limparGestao(db(), P);
  await limparManutencao(db(), P);
  await db().delete(auditLog).where(eq(auditLog.module, 'manutencao'));
  await limparFixtures(db(), P);
  await amb?.encerrar();
  pastas?.apagar();
});

const chamar = (
  quem: Quem | null,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: unknown,
  extra: Record<string, string> = {},
) =>
  amb.app.inject({
    method,
    url,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...(quem ? comSessao(sessoes[quem], extra) : { headers: extra }),
  });

const enviar = (quem: Quem, url: string, campos: Record<string, string>, arquivos = {}) => {
  const m = multipart(campos, arquivos);
  return amb.app.inject({ method: 'POST', url, payload: m.payload, ...comSessao(sessoes[quem], m.headers) });
};

/** Quem passa de uma permissão: o admin global e os presets que têm todas as chaves pedidas. */
function quemPassa(chaves: string[]): Quem[] {
  return TODOS.filter((q) => {
    if (q === 'admin') return true;
    if (q === 'nada') return false;
    const tem = new Set(chavesDoPreset(PRESETS[q]));
    return chaves.every((k) => tem.has(k));
  });
}

// ---------------------------------------------------------------------------
// Permissões (§18.3.1): cada rota da parte (b) nega por padrão
// ---------------------------------------------------------------------------

describe('matriz de permissões da parte (b)', () => {
  it('cada rota com os presets, o admin global e quem não tem nada no módulo; 401 sem sessão', async () => {
    const X = 999_999_999;
    // [método, url, corpo, chaves exigidas]
    const matriz: [string, string, unknown, string[]][] = [
      ['GET', `${MAN}/painel`, undefined, ['dashboard.view']],
      ['GET', `${MAN}/indicadores`, undefined, ['indicators.view']],
      ['GET', `${MAN}/mapa-de-calor`, undefined, ['heatmap.view']],
      ['GET', `${MAN}/anvisa`, undefined, ['anvisa.view']],
      ['GET', `${MAN}/calendario`, undefined, ['calendar.view']],
      ['GET', `${MAN}/preventivas`, undefined, ['maintenance.view']],
      ['GET', `${MAN}/preventivas/opcoes`, undefined, ['maintenance.view']],
      ['POST', `${MAN}/preventivas`, { titulo: '' }, ['maintenance.create']],
      ['PUT', `${MAN}/preventivas/${X}`, { titulo: '' }, ['maintenance.edit']],
      ['POST', `${MAN}/preventivas/${X}/executar`, { dataMostrada: '' }, ['maintenance.edit']],
      ['DELETE', `${MAN}/preventivas/${X}`, undefined, ['maintenance.delete']],
      ['GET', `${MAN}/preventivas/${X}/historico`, undefined, ['maintenance.view']],
      ['GET', `${MAN}/calibracoes`, undefined, ['calibration.view']],
      ['GET', `${MAN}/calibracoes/opcoes`, undefined, ['calibration.view']],
      ['POST', `${MAN}/calibracoes`, { equipamentoId: '' }, ['calibration.create']],
      ['POST', `${MAN}/calibracoes/${X}`, { equipamentoId: '' }, ['calibration.edit']],
      ['DELETE', `${MAN}/calibracoes/${X}`, undefined, ['calibration.delete']],
      ['GET', `${MAN}/calibracoes/equipamento/${X}`, undefined, ['calibration.view']],
      ['GET', `${MAN}/calibracoes/${X}/certificado`, undefined, ['calibration.view']],
      ['GET', `${MAN}/calibracoes/csv`, undefined, ['export.view', 'calibration.view']],
      ['GET', `${MAN}/calibracoes/impressao`, undefined, ['export.view', 'calibration.view']],
      ['GET', `${MAN}/estoque`, undefined, ['stock.view']],
      ['GET', `${MAN}/estoque/${X}`, undefined, ['stock.view']],
      ['POST', `${MAN}/estoque`, { nome: '' }, ['stock.create']],
      ['PUT', `${MAN}/estoque/${X}`, { nome: '' }, ['stock.edit']],
      [
        'POST',
        `${MAN}/estoque/${X}/movimentacoes`,
        { tipo: 'entry', quantidade: 1, motivo: '' },
        ['stock.create'],
      ],
      ['DELETE', `${MAN}/estoque/${X}`, undefined, ['stock.delete']],
      ['GET', `${MAN}/tecnicos`, undefined, ['technicians.view']],
      ['POST', `${MAN}/tecnicos`, { nome: '' }, ['technicians.create']],
      ['PUT', `${MAN}/tecnicos/${X}`, { nome: '' }, ['technicians.edit']],
      ['DELETE', `${MAN}/tecnicos/${X}`, undefined, ['technicians.delete']],
      ['GET', `${MAN}/limpeza/checklists`, undefined, ['cleaning.view']],
      ['POST', `${MAN}/limpeza/checklists`, { titulo: '' }, ['cleaning.create']],
      ['PUT', `${MAN}/limpeza/checklists/${X}`, { titulo: '' }, ['cleaning.edit']],
      ['DELETE', `${MAN}/limpeza/checklists/${X}`, undefined, ['cleaning.delete']],
      ['GET', `${MAN}/limpeza/execucoes`, undefined, ['cleaning.view']],
      ['GET', `${MAN}/limpeza/execucoes/${X}`, undefined, ['cleaning.view']],
      ['GET', `${MAN}/limpeza/execucoes/${X}/assinatura`, undefined, ['cleaning.view']],
      ['GET', `${MAN}/limpeza/execucoes/${X}/foto`, undefined, ['cleaning.view']],
      ['POST', `${MAN}/limpeza/execucoes`, { responsavel: '' }, ['cleaning.create']],
      ['GET', `${MAN}/limpeza/csv`, undefined, ['export.view', 'cleaning.view']],
      ['GET', `${MAN}/limpeza/impressao`, undefined, ['export.view', 'cleaning.view']],
      ['GET', `${MAN}/inspecoes/rotas`, undefined, ['inspections.view']],
      ['POST', `${MAN}/inspecoes/rotas`, { titulo: '' }, ['inspections.create']],
      ['PUT', `${MAN}/inspecoes/rotas/${X}`, { titulo: '' }, ['inspections.edit']],
      ['DELETE', `${MAN}/inspecoes/rotas/${X}`, { execucoesConfirmadas: 0 }, ['inspections.delete']],
      ['GET', `${MAN}/inspecoes`, undefined, ['inspections.view']],
      ['GET', `${MAN}/inspecoes/${X}`, undefined, ['inspections.view']],
      ['GET', `${MAN}/inspecoes/${X}/foto`, undefined, ['inspections.view']],
      ['POST', `${MAN}/inspecoes`, { executor: '' }, ['inspections.create']],
    ];
    expect(matriz).toHaveLength(50);
    for (const [metodo, url, corpo, chaves] of matriz) {
      const passam = quemPassa(chaves);
      for (const q of TODOS) {
        const r = await chamar(q, metodo as 'GET', url, corpo);
        const d = `${metodo} ${url} como ${q}: ${r.statusCode} ${r.body.slice(0, 120)}`;
        if (passam.includes(q)) expect(r.statusCode, d).not.toBe(403);
        else expect(r.statusCode, d).toBe(403);
      }
    }
    // Os presets não passam todos em tudo (a matriz separa de verdade).
    expect(quemPassa(['cleaning.view'])).toEqual(['admin', 'gestor', 'limpeza', 'visualizador']);
    expect(quemPassa(['stock.delete'])).toEqual(['admin', 'gestor']);
    for (const [metodo, url, corpo] of matriz) {
      const r = await chamar(null, metodo as 'GET', url, corpo);
      expect(r.statusCode, `${metodo} ${url} sem sessão`).toBe(401);
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------
// seg1-01 (MA5): a escrita exige o `.view` da página E a ação, como o PHP
// (requireModule no topo de cada página antes do core_require do POST)
// ---------------------------------------------------------------------------

describe('a escrita exige o .view do recurso (seg1-01)', () => {
  it('só as ações, sem nenhum .view: 403 em toda escrita das duas partes, nada gravado (setores e categorias, como o PHP, gravam)', async () => {
    const hash = await gerarHashSenha(SENHA);
    const login = `${P}so_acoes`;
    const id = await criarUsuario(db(), { username: login, hash, email: `${login}@example.com` });
    const acoes = Object.entries(CATALOGO.manutencao.permissoes).flatMap(([r, def]) =>
      Object.keys(def.acoes)
        .filter((a) => a !== 'view')
        .map((a) => `${r}.${a}`),
    );
    expect(acoes.length).toBeGreaterThan(30);
    await conceder(db(), 'user', id, 'manutencao', acoes);
    await limparTentativas(amb.deps);
    const s = (await entrar(amb.app, login, SENHA)).sessao!;
    const eq1 = await criarEquipamento(db(), `${P}eq so acoes`);
    const tec = await insert(
      sql`INSERT INTO man_technicians (hospital_id, name, phone, email) VALUES (1, ${`${P}tec so acoes`}, '0000-0000', 'antes@example.com')`,
    );
    const peca = await criarPeca(db(), `${P}peça so acoes`, 3);
    const X = 999_999_999;
    const escritas: [string, string, unknown][] = [
      // parte (b)
      ['POST', `${MAN}/preventivas`, { titulo: 'x' }],
      ['PUT', `${MAN}/preventivas/${X}`, { titulo: 'x' }],
      ['POST', `${MAN}/preventivas/${X}/executar`, { dataMostrada: '2027-01-01' }],
      ['DELETE', `${MAN}/preventivas/${X}`, undefined],
      ['POST', `${MAN}/calibracoes`, { equipamentoId: String(eq1) }],
      ['POST', `${MAN}/calibracoes/${X}`, { equipamentoId: String(eq1) }],
      ['DELETE', `${MAN}/calibracoes/${X}`, undefined],
      ['POST', `${MAN}/estoque`, { nome: 'x' }],
      ['PUT', `${MAN}/estoque/${peca}`, { nome: 'x' }],
      ['POST', `${MAN}/estoque/${peca}/movimentacoes`, { tipo: 'entry', quantidade: 1, motivo: '' }],
      ['DELETE', `${MAN}/estoque/${peca}`, undefined],
      ['POST', `${MAN}/tecnicos`, { nome: 'x' }],
      [
        'PUT',
        `${MAN}/tecnicos/${tec}`,
        { nome: 'x', telefone: '0000-9999', email: 'depois@example.com', status: 'available' },
      ],
      ['DELETE', `${MAN}/tecnicos/${tec}`, undefined],
      ['POST', `${MAN}/limpeza/checklists`, { titulo: 'x' }],
      ['PUT', `${MAN}/limpeza/checklists/${X}`, { titulo: 'x' }],
      ['DELETE', `${MAN}/limpeza/checklists/${X}`, undefined],
      ['POST', `${MAN}/limpeza/execucoes`, { responsavel: 'x' }],
      ['POST', `${MAN}/inspecoes/rotas`, { titulo: 'x' }],
      ['PUT', `${MAN}/inspecoes/rotas/${X}`, { titulo: 'x' }],
      ['DELETE', `${MAN}/inspecoes/rotas/${X}`, { execucoesConfirmadas: 0 }],
      ['POST', `${MAN}/inspecoes`, { executor: 'x' }],
      // parte (a)
      ['POST', `${MAN}/equipamentos`, { nome: 'x' }],
      ['GET', `${MAN}/equipamentos/${eq1}/formulario`, undefined],
      ['PUT', `${MAN}/equipamentos/${eq1}`, { nome: 'x' }],
      ['POST', `${MAN}/equipamentos/${eq1}/desativar`, { motivo: 'x' }],
      ['POST', `${MAN}/equipamentos/codigos`, {}],
      ['POST', `${MAN}/os`, { descricao: 'x' }],
      ['PUT', `${MAN}/os/${X}`, { descricao: 'x' }],
      ['POST', `${MAN}/os/${X}/status`, { status: 'completed' }],
      ['DELETE', `${MAN}/os/${X}`, undefined],
      ['POST', `${MAN}/os/${X}/link-anonimo`, {}],
      ['POST', `${MAN}/os/${X}/pecas`, { pecaId: peca, quantidade: 1 }],
      ['DELETE', `${MAN}/os/${X}/pecas/${X}`, undefined],
      ['PUT', `${MAN}/os/${X}/assinatura`, { assinatura: 'x' }],
      ['POST', `${MAN}/locais-qr`, { nome: 'x' }],
      ['PUT', `${MAN}/locais-qr/${X}`, { nome: 'x' }],
      ['DELETE', `${MAN}/locais-qr/${X}`, undefined],
    ];
    for (const [metodo, url, corpo] of escritas) {
      const r = await amb.app.inject({
        method: metodo as 'POST',
        url,
        ...(corpo !== undefined ? { payload: corpo as Record<string, unknown> } : {}),
        ...comSessao(s),
      });
      expect(r.statusCode, `${metodo} ${url}: ${r.body.slice(0, 160)}`).toBe(403);
    }
    // Nada mudou: o técnico, a peça e o equipamento continuam como estavam.
    expect(await linhas(sql`SELECT phone, email FROM man_technicians WHERE id = ${tec}`)).toEqual([
      { phone: '0000-0000', email: 'antes@example.com' },
    ]);
    expect(await linhas(sql`SELECT quantity AS q FROM man_parts WHERE id = ${peca}`)).toEqual([{ q: 3 }]);
    expect(await linhas(sql`SELECT status FROM man_equipment WHERE id = ${eq1}`)).toEqual([
      { status: 'active' },
    ]);
    // vc-fid-01: setores e categorias seguem o PHP — a ação basta (a rota legada page=admin só
    // tem requireLogin e o manAdminHandlePost faz core_require da ação, sem o .view). Grava e
    // edita; o 404 do id que não existe é da rota, não da permissão.
    const config = `${MAN}/configuracao`;
    const pedir = (method: 'POST' | 'PUT' | 'DELETE', url: string, payload?: Record<string, unknown>) =>
      amb.app.inject({ method, url, ...(payload ? { payload } : {}), ...comSessao(s) });
    let r = await pedir('POST', `${config}/setores`, { nome: `${P}setor so acao`, descricao: '' });
    expect(r.statusCode, r.body).toBe(200);
    r = await pedir('POST', `${config}/categorias`, { nome: `${P}categoria so acao`, descricao: '' });
    expect(r.statusCode, r.body).toBe(200);
    const [setorNovo] = await linhas<{ id: number }>(
      sql`SELECT id FROM man_sectors WHERE name = ${`${P}setor so acao`}`,
    );
    const [categoriaNova] = await linhas<{ id: number }>(
      sql`SELECT id FROM man_equipment_categories WHERE name = ${`${P}categoria so acao`}`,
    );
    expect(setorNovo && categoriaNova).toBeTruthy();
    r = await pedir('PUT', `${config}/setores/${setorNovo!.id}`, {
      nome: `${P}setor so acao 2`,
      descricao: '',
    });
    expect(r.statusCode, r.body).toBe(200);
    r = await pedir('PUT', `${config}/categorias/${categoriaNova!.id}`, {
      nome: `${P}categoria so acao 2`,
      descricao: '',
    });
    expect(r.statusCode, r.body).toBe(200);
    for (const url of [`${config}/setores/${X}`, `${config}/categorias/${X}`])
      expect((await pedir('DELETE', url)).statusCode, url).not.toBe(403);
    r = await pedir('DELETE', `${config}/setores/${setorNovo!.id}`);
    expect(r.statusCode, r.body).toBe(200);
    r = await pedir('DELETE', `${config}/categorias/${categoriaNova!.id}`);
    expect(r.statusCode, r.body).toBe(200);
    // A leitura continua com o .view, como o painel do PHP (admin_panel.php:24).
    for (const url of [`${config}/setores`, `${config}/categorias`]) {
      const g = await amb.app.inject({ method: 'GET', url, ...comSessao(s) });
      expect(g.statusCode, url).toBe(403);
    }
    // A guarda do registro recusa a rota nova que esquecer o .view (rotas.ts), menos setores e categorias.
    expect(() =>
      exigirViewNaEscrita({ method: 'POST', url: '/x', config: { perm: 'manutencao:stock.delete' } }),
    ).toThrow(/sem manutencao:stock\.view/);
    for (const pk of ['manutencao:sectors.create', 'manutencao:categories.delete'] as const)
      expect(() => exigirViewNaEscrita({ method: 'POST', url: '/x', config: { perm: pk } })).not.toThrow();
    expect(() =>
      exigirViewNaEscrita({
        method: 'POST',
        url: '/x',
        config: { perm: { todas: ['manutencao:stock.view', 'manutencao:stock.delete'] } },
      }),
    ).not.toThrow();
  });

  it('o preset Manutenção com a negação individual de technicians.view não lista nem grava técnicos (o PHP recusa)', async () => {
    const hash = await gerarHashSenha(SENHA);
    const login = `${P}sem_lista_tec`;
    const id = await criarUsuario(db(), { username: login, hash, email: `${login}@example.com` });
    const grupo = await criarGrupo(db(), `${P}grupo manutencao`);
    await adicionarAoGrupo(db(), grupo, id);
    await conceder(db(), 'group', grupo, 'manutencao', chavesDoPreset('maintenance'));
    await conceder(db(), 'user', id, 'manutencao', ['technicians.view'], false);
    await limparTentativas(amb.deps);
    const s = (await entrar(amb.app, login, SENHA)).sessao!;
    const tec = await insert(
      sql`INSERT INTO man_technicians (hospital_id, name, phone, email) VALUES (1, ${`${P}tec negado`}, '0000-0000', 'antes@example.com')`,
    );
    const pedir = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: Record<string, unknown>) =>
      amb.app.inject({ method, url, ...(payload ? { payload } : {}), ...comSessao(s) });
    expect((await pedir('GET', `${MAN}/tecnicos`)).statusCode).toBe(403);
    const put = await pedir('PUT', `${MAN}/tecnicos/${tec}`, {
      nome: `${P}tec negado`,
      telefone: '0000-9999',
      email: 'depois@example.com',
      status: 'available',
    });
    expect(put.statusCode, put.body).toBe(403);
    expect((await pedir('POST', `${MAN}/tecnicos`, { nome: `${P}tec novo` })).statusCode).toBe(403);
    expect(await linhas(sql`SELECT phone, email FROM man_technicians WHERE id = ${tec}`)).toEqual([
      { phone: '0000-0000', email: 'antes@example.com' },
    ]);
    // O resto do preset continua valendo: o estoque (stock.view + stock.create) grava.
    const r = await pedir('POST', `${MAN}/estoque`, { nome: `${P}peça do preset`, quantidade: 1, minimo: 0 });
    expect(r.statusCode, r.body).not.toBe(403);
  });
});

// ---------------------------------------------------------------------------
// CSRF e GET sem gravação
// ---------------------------------------------------------------------------

describe('CSRF e GET sem gravação', () => {
  it('sem o token: 403, auditoria csrf_rejected com o caminho, nada gravado', async () => {
    const r = await amb.app.inject({
      method: 'POST',
      url: `${MAN}/tecnicos`,
      payload: { nome: `${P}csrf` },
      cookies: { unificar_sessao: sessoes.gestor.cookie },
    });
    expect(r.statusCode).toBe(403);
    const [a] = await db()
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.userId, ids.gestor), eq(auditLog.action, 'csrf_rejected')))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(a).toMatchObject({
      module: 'manutencao',
      entity: 'request',
      details: '/app/api/manutencao/tecnicos',
    });
    expect(await linhas(sql`SELECT id FROM man_technicians WHERE name = ${`${P}csrf`}`)).toEqual([]);
  });

  it('nenhum GET da parte (b) grava — nem o aviso de plano atrasado que o painel do PHP gravava (DM101)', async () => {
    const eq1 = await criarEquipamento(db(), `${P}get`);
    await db()
      .execute(sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date)
      VALUES (1, ${eq1}, ${`${P}atrasado`}, 'monthly', DATE_SUB(CURDATE(), INTERVAL 3 DAY))`);
    const tabelas = [
      'notifications',
      'mail_queue',
      'man_maintenance_plans',
      'man_service_orders',
      'man_equipment_calibrations',
      'man_parts',
      'man_stock_movements',
      'man_technicians',
      'man_cleaning_schedules',
      'man_cleaning_executions',
      'man_inspection_routes',
      'man_inspection_executions',
    ];
    const retrato = async () =>
      JSON.stringify(await linhas(sql.raw(`CHECKSUM TABLE ${tabelas.join(', ')} EXTENDED`)));
    const antes = await retrato();
    const audAntes = Number(
      (await linhas<{ n: number }>(sql`SELECT MAX(id) AS n FROM audit_log`))[0]!.n ?? 0,
    );
    const gets = [
      '/painel',
      '/indicadores',
      '/mapa-de-calor?periodo=90',
      '/anvisa',
      '/calendario?mes=2027-01',
      '/preventivas',
      '/preventivas/opcoes',
      '/calibracoes?status=overdue',
      '/calibracoes/opcoes',
      '/calibracoes/csv',
      '/calibracoes/impressao',
      '/estoque',
      '/tecnicos',
      '/limpeza/checklists',
      '/limpeza/execucoes',
      '/limpeza/csv',
      '/limpeza/impressao',
      '/inspecoes/rotas',
      '/inspecoes',
    ];
    for (const g of gets) {
      const r = await chamar('gestor', 'GET', `${MAN}${g}`);
      expect(r.statusCode, `${g}: ${r.body.slice(0, 200)}`).toBe(200);
    }
    expect(await retrato()).toBe(antes);
    // Na auditoria, só as exportações (CSV e impressão), como o export.php: contagem e formato.
    const novas = await linhas<{ a: string; d: string }>(
      sql`SELECT action AS a, details AS d FROM audit_log WHERE id > ${audAntes} ORDER BY id`,
    );
    expect(novas.map((x) => x.a)).toEqual(['export', 'export', 'export', 'export']);
    for (const x of novas) expect(x.d).toMatch(/^count=\d+ format=(csv|print)$/);
  });
});

// ---------------------------------------------------------------------------
// Preventivas: XM103, XM104, XM105, XM106
// ---------------------------------------------------------------------------

describe('preventivas', () => {
  it('ENUM conferido (XM104), equipamento da outra unidade (XM105), inexistente 404 (XM106), título longo', async () => {
    const eq1 = await criarEquipamento(db(), `${P}plano`);
    const base = {
      titulo: `${P}plano enum`,
      equipamentoId: eq1,
      proximaData: '2027-01-31',
      frequencia: 'monthly',
    };
    let r = await chamar('gestor', 'POST', `${MAN}/preventivas`, { ...base, frequencia: 'hourly' });
    // XM104: o ENUM é conferido pelo contrato (400 da validação, nada gravado).
    expect([r.statusCode, r.json().mensagem]).toEqual([400, VALIDACAO]);
    r = await chamar('gestor', 'POST', `${MAN}/preventivas`, { ...base, equipamentoId: outra.equipamento });
    expect([r.statusCode, r.json().mensagem]).toEqual([422, G.equipamentoInvalido]);
    r = await chamar('gestor', 'POST', `${MAN}/preventivas`, { ...base, titulo: `${P}${'x'.repeat(200)}` });
    expect([r.statusCode, r.json().mensagem]).toEqual([422, G.tituloPlanoLongo]);
    r = await chamar('gestor', 'PUT', `${MAN}/preventivas/999999999`, { ...base, status: 'active' });
    expect([r.statusCode, r.json().mensagem]).toEqual([404, G.planoNaoEncontrado]);
    r = await chamar('gestor', 'DELETE', `${MAN}/preventivas/999999999`);
    expect([r.statusCode, r.json().mensagem]).toEqual([404, G.planoNaoEncontrado]);
    r = await chamar('gestor', 'POST', `${MAN}/preventivas`, base);
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.planoCriado]);
    const id = r.json().id as number;
    r = await chamar('gestor', 'PUT', `${MAN}/preventivas/${id}`, { ...base, status: 'paused' });
    expect([r.statusCode, r.json().mensagem]).toEqual([400, VALIDACAO]);
    expect(
      await linhas(
        sql`SELECT id FROM man_maintenance_plans WHERE title = ${`${P}plano enum`} AND status <> 'active'`,
      ),
    ).toEqual([]);
  });

  it('opções do plano: "código - nome" só quando o equipamento tem código (maintenance.php:304)', async () => {
    const comCodigo = await criarEquipamento(db(), `${P}opção com código`, { code: `${P}C1` });
    const semCodigo = await criarEquipamento(db(), `${P}opção sem código`);
    const r = await chamar('gestor', 'GET', `${MAN}/preventivas/opcoes`);
    expect(r.statusCode).toBe(200);
    const rotulos = new Map(
      (r.json().equipamentos as { id: number; rotulo: string }[]).map((e) => [e.id, e.rotulo]),
    );
    expect([rotulos.get(comCodigo), rotulos.get(semCodigo)]).toEqual([
      `${P}C1 - ${P}opção com código`,
      `${P}opção sem código`,
    ]);
    expect(rotulos.has(outra.equipamento)).toBe(false);
  });

  it('"Gerar OS": a data mostrada vale (XM103); dez cliques ao mesmo tempo criam uma OS só', async () => {
    const eq1 = await criarEquipamento(db(), `${P}corrida`);
    const r0 = await chamar('gestor', 'POST', `${MAN}/preventivas`, {
      titulo: `${P}corrida`,
      equipamentoId: eq1,
      proximaData: '2027-01-31',
      frequencia: 'monthly',
    });
    const id = r0.json().id as number;
    // Outra aba mostrava outra data: 409.
    let r = await chamar('gestor', 'POST', `${MAN}/preventivas/${id}/executar`, {
      dataMostrada: '2027-01-30',
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([409, G.planoCorrida]);
    const antes = (
      await linhas<{ n: number }>(
        sql`SELECT COUNT(*) AS n FROM man_service_orders WHERE equipment_id = ${eq1}`,
      )
    )[0]!.n;
    const respostas = await Promise.all(
      Array.from({ length: 10 }, () =>
        chamar('gestor', 'POST', `${MAN}/preventivas/${id}/executar`, { dataMostrada: '2027-01-31' }),
      ),
    );
    const codigos = respostas.map((x) => x.statusCode).sort();
    expect(codigos).toEqual([200, ...Array(9).fill(409)]);
    const ok = respostas.find((x) => x.statusCode === 200)!.json();
    expect(ok.proximaData).toBe('2027-02-28');
    expect(ok.mensagem).toBe(G.osDoPlano(ok.numero, '2027-02-28'));
    const depois = (
      await linhas<{ n: number }>(
        sql`SELECT COUNT(*) AS n FROM man_service_orders WHERE equipment_id = ${eq1}`,
      )
    )[0]!.n;
    expect(Number(depois) - Number(antes)).toBe(1);
    const aud = await linhas<{ n: number }>(
      sql`SELECT COUNT(*) AS n FROM audit_log WHERE action = 'execute' AND entity = 'maintenance_plans' AND entity_id = ${String(id)}`,
    );
    expect(Number(aud[0]!.n)).toBe(1);
    r = await chamar('gestor', 'GET', `${MAN}/preventivas/${id}/historico`);
    expect(r.statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Calibração: XM111, XM112, tetos do arquivo
// ---------------------------------------------------------------------------

describe('calibração e arquivos', () => {
  const pastaCert = () => join(pastas.storage, 'uploads', 'manutencao', 'calibrations');
  const arquivosCert = () => (existsSync(pastaCert()) ? readdirSync(pastaCert()) : []);

  it('certificado na raiz privada, servido só com login e calibration.view (XM111)', async () => {
    const eq1 = await criarEquipamento(db(), `${P}calib`);
    const r = await enviar(
      'gestor',
      `${MAN}/calibracoes`,
      {
        equipamentoId: String(eq1),
        dataCalibracao: '2026-12-01',
        proximaData: '2027-12-01',
        resultado: 'conforme',
      },
      { certificado: { nome: 'certificado.png', tipo: 'image/png', bytes: PNG_1PX } },
    );
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.calibracaoRegistrada]);
    const id = r.json().id as number;
    const [c] = await linhas<{ p: string }>(
      sql`SELECT certificate_path AS p FROM man_equipment_calibrations WHERE id = ${id}`,
    );
    // O nome do uploadFile do PHP: data_hora_12 hexadecimais.
    expect(c!.p).toMatch(/^calibrations\/\d{8}_\d{6}_[0-9a-f]{12}\.png$/);
    expect(arquivosCert()).toContain(c!.p.split('/')[1]);
    expect(existsSync(join(pastas.uploads, 'manutencao', 'calibrations'))).toBe(false);
    const url = `${MAN}/calibracoes/${id}/certificado`;
    const g = await chamar('visualizador', 'GET', url);
    expect(g.statusCode).toBe(200);
    expect(g.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(g.rawPayload, PNG_1PX)).toBe(0);
    expect((await chamar(null, 'GET', url)).statusCode).toBe(401);
    expect((await chamar('limpeza', 'GET', url)).statusCode).toBe(403);
    // A calibração de outra unidade (ou inexistente): 404 sem dizer de quem é.
    expect((await chamar('gestor', 'GET', `${MAN}/calibracoes/999999999/certificado`)).statusCode).toBe(404);
  });

  it('a gravação falha depois do envio: o certificado recém-gravado é apagado (XM112)', async () => {
    const eq1 = await criarEquipamento(db(), `${P}orfao`);
    const antes = arquivosCert().length;
    await db().execute(
      sql.raw(`CREATE TRIGGER mt7g_falha BEFORE INSERT ON man_equipment_calibrations FOR EACH ROW
        BEGIN IF NEW.observations = 'falha forçada' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'teste'; END IF; END`),
    );
    try {
      const r = await enviar(
        'gestor',
        `${MAN}/calibracoes`,
        {
          equipamentoId: String(eq1),
          dataCalibracao: '2026-12-01',
          proximaData: '2027-12-01',
          observacoes: 'falha forçada',
        },
        { certificado: { nome: 'c.png', tipo: 'image/png', bytes: PNG_1PX } },
      );
      expect([r.statusCode, r.json().mensagem]).toEqual([500, G.calibracaoErro]);
    } finally {
      await db().execute(sql.raw('DROP TRIGGER IF EXISTS mt7g_falha'));
    }
    expect(arquivosCert().length).toBe(antes);
    expect(readdirSync(pastaCert()).some((n) => n.includes('.part') || n.startsWith('.'))).toBe(false);
  });

  it('equipamento de outra unidade (XM105), arquivo acima de 5 MB (nada gravado), edição de inexistente (XM106)', async () => {
    const antes = arquivosCert().length;
    let r = await enviar('gestor', `${MAN}/calibracoes`, {
      equipamentoId: String(outra.equipamento),
      dataCalibracao: '2026-12-01',
      proximaData: '2027-12-01',
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([422, G.equipamentoInvalido]);
    const eq1 = await criarEquipamento(db(), `${P}grande`);
    const grande = Buffer.concat([PNG_1PX, Buffer.alloc(5 * 1024 * 1024 + 10)]);
    r = await enviar(
      'gestor',
      `${MAN}/calibracoes`,
      { equipamentoId: String(eq1), dataCalibracao: '2026-12-01', proximaData: '2027-12-01' },
      { certificado: { nome: 'c.png', tipo: 'image/png', bytes: grande } },
    );
    expect([r.statusCode, r.json().mensagem]).toEqual([422, G.certificadoFalhou]);
    expect(arquivosCert().length).toBe(antes);
    expect(await linhas(sql`SELECT id FROM man_equipment_calibrations WHERE equipment_id = ${eq1}`)).toEqual(
      [],
    );
    r = await enviar('gestor', `${MAN}/calibracoes/999999999`, {
      equipamentoId: String(eq1),
      dataCalibracao: '2026-12-01',
      proximaData: '2027-12-01',
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([404, G.calibracaoNaoEncontrada]);
  });
});

// ---------------------------------------------------------------------------
// Estoque: XM105, XM107, peça usada
// ---------------------------------------------------------------------------

describe('estoque', () => {
  it('peça nova com a entrada inicial numa transação (XM107); movimentação na peça de outra unidade (XM105); peça usada não sai', async () => {
    let r = await chamar('gestor', 'POST', `${MAN}/estoque`, {
      nome: `${P}parafuso`,
      unidade: 'un',
      quantidade: 5,
      minimo: 1,
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.pecaAdicionada]);
    const id = r.json().id as number;
    const mov = await linhas<{ type: string; quantity: number; reason: string }>(
      sql`SELECT type, quantity, reason FROM man_stock_movements WHERE part_id = ${id}`,
    );
    expect(mov).toEqual([{ type: 'entry', quantity: 5, reason: 'Estoque inicial' }]);
    // Com a gravação da entrada falhando, nem a peça fica (uma transação).
    await db().execute(
      sql.raw(`CREATE TRIGGER mt7g_mov BEFORE INSERT ON man_stock_movements FOR EACH ROW
        BEGIN IF NEW.reason = 'Estoque inicial' AND NEW.quantity = 7 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'teste'; END IF; END`),
    );
    try {
      r = await chamar('gestor', 'POST', `${MAN}/estoque`, { nome: `${P}sem par`, quantidade: 7 });
      expect(r.statusCode).toBeGreaterThanOrEqual(500);
    } finally {
      await db().execute(sql.raw('DROP TRIGGER IF EXISTS mt7g_mov'));
    }
    expect(await linhas(sql`SELECT id FROM man_parts WHERE name = ${`${P}sem par`}`)).toEqual([]);
    r = await chamar('gestor', 'POST', `${MAN}/estoque/${outra.peca}/movimentacoes`, {
      tipo: 'exit',
      quantidade: 1,
      motivo: '',
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([404, G.pecaNaoEncontrada]);
    r = await chamar('gestor', 'POST', `${MAN}/estoque/${id}/movimentacoes`, { tipo: 'loss', quantidade: 1 });
    expect(r.statusCode).toBe(422);
    // Saída maior que o saldo: zera (GREATEST, como o PHP).
    r = await chamar('gestor', 'POST', `${MAN}/estoque/${id}/movimentacoes`, { tipo: 'exit', quantidade: 9 });
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.movimentacaoRegistrada]);
    expect(
      (await linhas<{ q: number }>(sql`SELECT quantity AS q FROM man_parts WHERE id = ${id}`))[0]!.q,
    ).toBe(0);
    // Usada numa OS: não sai.
    const os = await criarOs(db(), `${P}usa peça`);
    await db().execute(
      sql`INSERT INTO man_os_parts (os_id, part_id, quantity, unit_cost) VALUES (${os}, ${id}, 1, 0)`,
    );
    r = await chamar('gestor', 'DELETE', `${MAN}/estoque/${id}`);
    expect(r.json().mensagem).toBe(G.pecaUsadaEmOs);
    expect(r.statusCode).toBeGreaterThanOrEqual(400);
    const livre = await criarPeca(db(), `${P}livre`, 0);
    r = await chamar('gestor', 'DELETE', `${MAN}/estoque/${livre}`);
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.pecaRemovida]);
    r = await chamar('gestor', 'DELETE', `${MAN}/estoque/${outra.peca}`);
    expect(r.statusCode).toBe(404);
  });

  it('tetos das colunas que o PHP não confere (MA229, MA238–MA240): custo e quantidade acima do máximo → 422, nada gravado', async () => {
    const C = Manutencao.LIMITES_GESTAO_MANUTENCAO.colunas;
    const fotografia = async () =>
      JSON.stringify(
        await linhas(sql`SELECT p.id, p.quantity, p.min_quantity, p.unit_cost,
          (SELECT COUNT(*) FROM man_stock_movements m WHERE m.part_id = p.id) AS movs
          FROM man_parts p WHERE p.name LIKE ${`${P}teto%`} ORDER BY p.id`),
      );
    // Calibração: o custo vai até 9 999 999 999,99 (DECIMAL(12,2)); acima, nos dois sinais, 422.
    const eq1 = await criarEquipamento(db(), `${P}teto calib`);
    const calibracao = (custo: string) =>
      enviar('gestor', `${MAN}/calibracoes`, {
        equipamentoId: String(eq1),
        dataCalibracao: '2026-12-01',
        proximaData: '2027-12-01',
        custo,
      });
    for (const custo of ['10000000000', '-10000000000', '1e300']) {
      const r = await calibracao(custo);
      expect([custo, r.statusCode, r.json().mensagem, r.json().campo]).toEqual([
        custo,
        422,
        G.custoForaDaFaixa,
        'custo',
      ]);
    }
    expect(await linhas(sql`SELECT id FROM man_equipment_calibrations WHERE equipment_id = ${eq1}`)).toEqual(
      [],
    );
    let r = await calibracao('9999999999,99');
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.calibracaoRegistrada]);
    expect(
      await linhas(sql`SELECT cost FROM man_equipment_calibrations WHERE equipment_id = ${eq1}`),
    ).toEqual([{ cost: '9999999999.99' }]);

    // Peça nova: custo unitário, mínimo e quantidade inicial acima do teto.
    const antes = await fotografia();
    for (const [campos, msg] of [
      [{ custoUnitario: C.custoMax + 1 }, G.custoForaDaFaixa],
      [{ minimo: C.quantidadeMax + 1 }, G.quantidadeForaDaFaixa],
      [{ quantidade: C.quantidadeMax + 1 }, G.quantidadeForaDaFaixa],
    ] as const) {
      r = await chamar('gestor', 'POST', `${MAN}/estoque`, { nome: `${P}teto nova`, ...campos });
      expect([JSON.stringify(campos), r.statusCode, r.json().mensagem]).toEqual([
        JSON.stringify(campos),
        422,
        msg,
      ]);
    }
    expect(await fotografia()).toBe(antes);

    // Peça existente: a edição e as movimentações também param no teto.
    r = await chamar('gestor', 'POST', `${MAN}/estoque`, {
      nome: `${P}teto peça`,
      quantidade: C.quantidadeMax - 1,
      custoUnitario: C.custoMax,
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.pecaAdicionada]);
    const id = r.json().id as number;
    const comPeca = await fotografia();
    r = await chamar('gestor', 'PUT', `${MAN}/estoque/${id}`, {
      nome: `${P}teto peça`,
      custoUnitario: C.custoMax + 1,
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([422, G.custoForaDaFaixa]);
    r = await chamar('gestor', 'PUT', `${MAN}/estoque/${id}`, {
      nome: `${P}teto peça`,
      minimo: C.quantidadeMax + 1,
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([422, G.quantidadeForaDaFaixa]);
    // Entrada que passaria do teto somada ao saldo; ajuste e entrada acima do teto sozinhos.
    for (const corpo of [
      { tipo: 'entry', quantidade: 2 },
      { tipo: 'entry', quantidade: C.quantidadeMax + 1 },
      { tipo: 'adjustment', quantidade: C.quantidadeMax + 1 },
    ]) {
      r = await chamar('gestor', 'POST', `${MAN}/estoque/${id}/movimentacoes`, corpo);
      expect([JSON.stringify(corpo), r.statusCode, r.json().mensagem, r.json().campo]).toEqual([
        JSON.stringify(corpo),
        422,
        G.quantidadeForaDaFaixa,
        'quantidade',
      ]);
    }
    expect(await fotografia()).toBe(comPeca);
    // A entrada que chega exatamente ao teto passa.
    r = await chamar('gestor', 'POST', `${MAN}/estoque/${id}/movimentacoes`, {
      tipo: 'entry',
      quantidade: 1,
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.movimentacaoRegistrada]);
    expect(
      (await linhas<{ q: number }>(sql`SELECT quantity AS q FROM man_parts WHERE id = ${id}`))[0]!.q,
    ).toBe(C.quantidadeMax);
  });
});

// ---------------------------------------------------------------------------
// Limpeza: XM105, XM109, XM116, XM118, XM119
// ---------------------------------------------------------------------------

describe('limpeza', () => {
  it('conformidade até 100% (XM109), avisos do que não foi gravado (XM119), sem assinatura na lista (XM118), unidade (XM105)', async () => {
    const setor = await criarSetorMan(db(), `${P}setor limpeza`);
    let r = await chamar('limpeza', 'POST', `${MAN}/limpeza/checklists`, {
      titulo: `${P}checklist`,
      setorId: setor,
      tipo: 'concurrent',
      frequencia: 'daily',
      itens: 'Piso\nPia\nLixo',
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.checklistCriado]);
    const checklist = r.json().id as number;
    const base = {
      checklistId: checklist,
      setorId: setor,
      tipo: 'concurrent',
      responsavel: 'Responsável Fictício',
    };
    r = await chamar('limpeza', 'POST', `${MAN}/limpeza/execucoes`, {
      ...base,
      marcados: [0, 1, 2, 5, 7, 7],
      assinatura: 'data:image/gif;base64,R0lGOD',
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.limpezaRegistrada]);
    expect(r.json().avisos).toEqual([G.assinaturaNaoGravada]);
    const exec = r.json().id as number;
    const [e] = await linhas<{ c: number; s: string | null }>(
      sql`SELECT compliance_pct AS c, signature_data AS s FROM man_cleaning_executions WHERE id = ${exec}`,
    );
    expect(e).toEqual({ c: 100, s: null });
    // Foto que não é imagem: gravado sem ela, com o aviso.
    const foto = await enviar(
      'limpeza',
      `${MAN}/limpeza/execucoes`,
      {
        checklistId: String(checklist),
        setorId: String(setor),
        tipo: 'concurrent',
        responsavel: 'Responsável Fictício',
        marcados: '[0]',
        assinatura: `data:image/png;base64,${PNG_1PX.toString('base64')}`,
      },
      { foto: { nome: 'foto.png', tipo: 'image/png', bytes: Buffer.from('não é imagem') } },
    );
    expect(foto.statusCode).toBe(200);
    expect(foto.json().avisos).toEqual([G.fotoNaoGravada]);
    // A lista não carrega a assinatura, só a marca de que existe.
    const lista = await chamar('visualizador', 'GET', `${MAN}/limpeza/execucoes`);
    expect(lista.statusCode).toBe(200);
    expect(lista.body).not.toContain('data:image');
    const comAss = (lista.json().itens as { id: number; temAssinatura: boolean }[]).find(
      (x) => x.id === foto.json().id,
    );
    expect(comAss?.temAssinatura).toBe(true);
    const ass = await chamar('visualizador', 'GET', `${MAN}/limpeza/execucoes/${foto.json().id}/assinatura`);
    expect(ass.statusCode).toBe(200);
    // Checklist e setor da outra unidade.
    r = await chamar('limpeza', 'POST', `${MAN}/limpeza/execucoes`, {
      ...base,
      checklistId: outra.checklist,
      marcados: [],
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([422, G.checklistNaoEncontrado]);
    r = await chamar('limpeza', 'POST', `${MAN}/limpeza/execucoes`, {
      ...base,
      setorId: outra.setor,
      marcados: [],
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([422, G.setorInvalido]);
    r = await chamar('limpeza', 'PUT', `${MAN}/limpeza/checklists/${outra.checklist}`, {
      titulo: 'x',
      tipo: 'concurrent',
      frequencia: 'daily',
      itens: 'a',
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([404, G.checklistNaoEncontrado]);
    // Itens demais (a barreira de abuso).
    r = await chamar('limpeza', 'POST', `${MAN}/limpeza/checklists`, {
      titulo: `${P}muitos`,
      tipo: 'concurrent',
      frequencia: 'daily',
      itens: Array.from({ length: 501 }, (_, i) => `item ${i}`).join('\n'),
    });
    expect(r.statusCode).toBe(400);
    expect(await linhas(sql`SELECT id FROM man_cleaning_schedules WHERE title = ${`${P}muitos`}`)).toEqual(
      [],
    );
  });

  it('mais de 200 execuções: a lista mostra 200 e avisa do corte (XM116, DM110)', async () => {
    const setor = await criarSetorMan(db(), `${P}setor corte`);
    const valores = Array.from(
      { length: 201 },
      () => sql`(1, ${setor}, 'concurrent', 'Responsável Fictício', NOW(), '[]', 0)`,
    );
    await db().execute(
      sql`INSERT INTO man_cleaning_executions (hospital_id, sector_id, type, executed_by_name, executed_at, checked_items, compliance_pct) VALUES ${sql.join(valores, sql`, `)}`,
    );
    const r = await chamar('gestor', 'GET', `${MAN}/limpeza/execucoes?setor=${setor}`);
    expect(r.statusCode).toBe(200);
    expect(r.json().itens).toHaveLength(200);
    expect(r.json().cortada).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Inspeções: XM110, XM120/DM108
// ---------------------------------------------------------------------------

describe('inspeções', () => {
  it('o local de cada ponto vem da rota (XM110); excluir rota com inspeções pede a contagem de agora (DM108)', async () => {
    let r = await chamar('gestor', 'POST', `${MAN}/inspecoes/rotas`, {
      titulo: `${P}rota`,
      descricao: '',
      locais: 'Corredor A\nSala B',
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.rotaCriada]);
    const rota = r.json().id as number;
    r = await chamar('gestor', 'POST', `${MAN}/inspecoes`, {
      rotaId: rota,
      executor: 'Executor Fictício',
      pontos: [
        { posicao: 1, status: 'fail', observacao: 'vazamento' },
        { posicao: 0, status: 'pass', observacao: '' },
        { posicao: 9, status: 'pass', observacao: 'fora da rota' },
      ],
      observacao: '',
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.inspecaoRegistrada]);
    const [ex] = await linhas<{ r: string }>(
      sql`SELECT results AS r FROM man_inspection_executions WHERE id = ${r.json().id}`,
    );
    expect(JSON.parse(ex!.r)).toEqual([
      { location: 'Corredor A', status: 'pass', observation: '' },
      { location: 'Sala B', status: 'fail', observation: 'vazamento' },
    ]);
    r = await chamar('gestor', 'POST', `${MAN}/inspecoes`, { rotaId: outra.rota, executor: 'x', pontos: [] });
    expect([r.statusCode, r.json().mensagem]).toEqual([422, G.rotaNaoEncontrada]);
    // Sem confirmar a contagem (0 ≠ 1): 409, nada apagado.
    r = await chamar('gestor', 'DELETE', `${MAN}/inspecoes/rotas/${rota}`, { execucoesConfirmadas: 0 });
    expect([r.statusCode, r.json().mensagem]).toEqual([409, G.rotaExecucoesMudaram(1)]);
    expect(await linhas(sql`SELECT id FROM man_inspection_routes WHERE id = ${rota}`)).toHaveLength(1);
    r = await chamar('gestor', 'DELETE', `${MAN}/inspecoes/rotas/${rota}`, { execucoesConfirmadas: 1 });
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.rotaRemovida]);
    expect(await linhas(sql`SELECT id FROM man_inspection_executions WHERE route_id = ${rota}`)).toEqual([]);
    r = await chamar('gestor', 'DELETE', `${MAN}/inspecoes/rotas/${outra.rota}`, { execucoesConfirmadas: 0 });
    expect(r.statusCode).toBe(404);
  });

  it('a lista de rotas conta as inspeções de cada rota (a contagem que a tela pergunta ao excluir)', async () => {
    // Achado pelo e2e da tela: a subconsulta usava a coluna sem qualificar e contava as execuções
    // cujo route_id era igual ao próprio id — o mesmo número em todas as rotas.
    const criar = async (titulo: string) => {
      const r = await chamar('gestor', 'POST', `${MAN}/inspecoes/rotas`, {
        titulo,
        descricao: '',
        locais: 'Ponto',
      });
      expect(r.statusCode).toBe(200);
      return r.json().id as number;
    };
    const comTres = await criar(`${P}rota três`);
    const semNada = await criar(`${P}rota vazia`);
    for (let i = 0; i < 3; i++) {
      const r = await chamar('manutencao', 'POST', `${MAN}/inspecoes`, {
        rotaId: comTres,
        executor: 'Executor Fictício',
        pontos: [{ posicao: 0, status: 'pass', observacao: '' }],
        observacao: '',
      });
      expect(r.statusCode).toBe(200);
    }
    const r = await chamar('visualizador', 'GET', `${MAN}/inspecoes/rotas`);
    expect(r.statusCode).toBe(200);
    const porId = new Map(
      (r.json().itens as { id: number; execucoes: number }[]).map((x) => [x.id, x.execucoes]),
    );
    expect([porId.get(comTres), porId.get(semNada)]).toEqual([3, 0]);
    expect(porId.has(outra.rota)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// LGPD: log e auditoria
// ---------------------------------------------------------------------------

/** O laço do PHP (indicators.php:30-47) sobre todas as corretivas lidas de uma vez: a referência. */
async function mtbfDeReferencia(hid: number): Promise<number> {
  const rows = (
    (await db().execute(sql`
      SELECT equipment_id AS e, created_at AS c FROM man_service_orders
      WHERE hospital_id = ${hid} AND type = 'corrective' AND equipment_id IS NOT NULL
      ORDER BY equipment_id, created_at, id`)) as unknown as [{ e: number; c: string }[]]
  )[0];
  const diffs: number[] = [];
  const prev = new Map<number, number>();
  for (const r of rows) {
    const t = Date.parse(isoSaoPaulo(r.c));
    const a = prev.get(r.e);
    if (a !== undefined && (t - a) / 86_400_000 > 0) diffs.push((t - a) / 86_400_000);
    prev.set(r.e, t);
  }
  return diffs.length > 0
    ? Manutencao.arredondarComoPhp(diffs.reduce((x, y) => x + y, 0) / diffs.length, 1)
    : 0;
}

describe('indicadores: MTBF numa passada só (carga2-02)', () => {
  it('uma consulta ordenada, sem LIMIT, lida em fluxo; o valor do laço do PHP (horário de verão de 2018 incluído)', async () => {
    const e1 = await criarEquipamento(db(), `${P}mtbf 1`);
    const e2 = await criarEquipamento(db(), `${P}mtbf 2`);
    // Duas no mesmo segundo (intervalo 0, fora da média), datas do horário de
    // verão de 2018 e uma OS preventiva no meio (não conta).
    const datas: [number, string, 'corrective' | 'preventive'][] = [
      [e1, '2018-02-10 08:00:00', 'corrective'],
      [e1, '2018-02-20 08:00:00', 'corrective'],
      [e1, '2018-02-20 08:00:00', 'corrective'],
      [e1, '2018-03-01 20:30:00', 'preventive'],
      [e1, '2018-11-10 07:15:00', 'corrective'],
      [e2, '2025-01-01 00:00:00', 'corrective'],
      [e2, '2025-01-04 12:00:00', 'corrective'],
      [e2, '2025-02-01 23:59:59', 'corrective'],
    ];
    for (const [eq, quando, tipo] of datas)
      await criarOs(db(), `${P}mtbf ${quando}`, { equipmentId: eq, type: tipo, createdAt: quando });
    const consultas: string[] = [];
    const fluxo = linhasEmFluxo(amb.deps.banco.pool);
    const contado: FluxoDeLinhas = (c, v) => {
      consultas.push(c);
      return fluxo(c, v);
    };
    const valor = await mtbfDias(contado, 1);
    expect(consultas).toHaveLength(1);
    expect(consultas[0]).not.toMatch(/LIMIT/i);
    expect(valor).toBe(await mtbfDeReferencia(1));
    const r = await amb.app.inject({ method: 'GET', url: `${MAN}/indicadores`, ...comSessao(sessoes.admin) });
    expect(r.statusCode).toBe(200);
    expect(r.json<{ mtbfDias: number | null }>().mtbfDias).toBe(valor > 0 ? valor : null);
  });

  it('45 000 corretivas de outra unidade (antes: 3 leituras ordenadas da unidade inteira): uma consulta só e o mesmo valor', async () => {
    const [h] = (await db().execute(
      sql`INSERT INTO man_hospitals (name) VALUES (${`${P}unidade mtbf (fictícia)`})`,
    )) as unknown as [{ insertId: number }];
    const hid = h.insertId;
    try {
      const eqs: number[] = [];
      for (let i = 0; i < 7; i++)
        eqs.push(await criarEquipamento(db(), `${P}mtbf grande ${i}`, { hospitalId: hid }));
      await db().execute(
        sql.raw(`INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title, created_at)
                 SELECT ${hid}, ELT(1 + seq % 7, ${eqs.join(',')}), CONCAT('${P}m', seq), 'corrective', 'medium', 'open',
                        CONCAT('${P}mtbf grande ', seq), '2016-01-01 00:00:00' + INTERVAL (seq * 3517) SECOND
                 FROM seq_1_to_45000`),
      );
      const consultas: string[] = [];
      const fluxo = linhasEmFluxo(amb.deps.banco.pool);
      const valor = await mtbfDias((c, v) => {
        consultas.push(c);
        return fluxo(c, v);
      }, hid);
      expect(consultas).toHaveLength(1);
      expect(valor).toBeGreaterThan(0);
      expect(valor).toBe(await mtbfDeReferencia(hid));
    } finally {
      await db().execute(sql`DELETE FROM man_service_orders WHERE hospital_id = ${hid}`);
      await db().execute(sql`DELETE FROM man_equipment WHERE hospital_id = ${hid}`);
      await db().execute(sql`DELETE FROM man_hospitals WHERE id = ${hid}`);
    }
  }, 120_000);
});

describe('LGPD', () => {
  it('nada de nome, e-mail, responsável, executor ou assinatura no log nem na auditoria da parte (b)', async () => {
    const texto = logs.join('');
    expect(texto.length).toBeGreaterThan(0);
    for (const proibido of [
      'Responsável Fictício',
      'Executor Fictício',
      '@example.com',
      'Pessoa gestor',
      'data:image',
      'vazamento',
    ]) {
      expect(texto, proibido).not.toContain(proibido);
    }
    const aud = await linhas<{ a: string; d: string | null }>(
      sql`SELECT action AS a, details AS d FROM audit_log WHERE module = 'manutencao' AND id > ${audInicio}`,
    );
    expect(aud.length).toBeGreaterThan(10);
    // Só ids, números e nomes de campo/formato: nada de texto livre (o prefixo dos títulos, nomes).
    for (const { a, d } of aud) {
      expect(d ?? '', `${a}: ${d}`).toMatch(/^[A-Za-z0-9_=:.,/ -]{0,120}$/);
      expect(d ?? '', `${a}: ${d}`).not.toContain(P);
    }
  });
});
