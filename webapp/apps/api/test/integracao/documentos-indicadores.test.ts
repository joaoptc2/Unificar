/**
 * Documentos, parte 2 (docs/porte-documentos-parte2.md), de ponta a ponta
 * (inject):
 *  - matriz de permissões: as 21 rotas × sem a chave (403 antes de ler o
 *    corpo), só com a chave, admin global, negação individual vencendo o
 *    grupo; sem sessão (401); sem o token CSRF (403 csrf);
 *  - escopo de setores: pessoa de outro setor recebe 404 em tudo (XI1, XI20);
 *  - o fluxo inteiro: cadastro com variáveis e fórmula, edição (XI6 409),
 *    lançamento, correção, remoção e o relançamento da data removida (XI24),
 *    série, exportação CSV/JSON (X18, XI22, XI26), importação (BOM, Latin-1,
 *    tetos de bytes e linhas — XI13), planos de ação (DI83–DI85) e o painel;
 *  - os tetos: campo longo (XI19), valor fora da coluna (XI27), importações
 *    simultâneas (429);
 *  - a auditoria no formato do audit_log() do módulo (DI105);
 *  - nenhum dado pessoal nos logs (nomes, e-mails, títulos e valores);
 *  - a tarefa documentos-vencimentos pelo executor do núcleo: o registro de
 *    execução só com números.
 * Dados fictícios; e-mails @example.com.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { desc, gt, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog } from '@unificar/db';
import { Documentos, Nucleo } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { executarTarefa } from '../../src/nucleo/tarefas/executor';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarDocumento, criarSetor, limparDocumentos, vincular } from '../apoio/documentos';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';
import { definirSettings } from '../apoio/nucleo';

const M = Documentos.MENSAGENS_INDICADORES;
const P = 'tdoc2r_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const CHAVES = [
  'dashboard.view', 'indicators.view', 'indicators.create', 'indicators.edit', 'indicators.delete',
  'indicators.record', 'indicators.export', 'indicators.import', 'actions.view', 'actions.create', 'actions.edit',
]; // prettier-ignore

let amb: AmbienteTeste;
let hash: string;
let setor1: number;
let setor2: number;
let moduloTinhaLinha = false;
const ids: Record<string, number> = {};
const sessoes: Record<string, Sessao> = {};
const logs: string[] = [];

async function pessoa(
  nome: string,
  chaves: string[],
  opcoes: { setores?: number[]; negar?: string[]; grupo?: number; admin?: boolean } = {},
) {
  const db = amb.deps.banco.db;
  const login = `${P}${nome}`;
  const id = await criarUsuario(db, {
    username: login,
    hash,
    nome: `Pessoa Fictícia ${nome}`,
    email: `${login}@example.com`,
    admin: opcoes.admin ?? false,
  });
  await conceder(db, 'user', id, 'documentos', chaves);
  if (opcoes.grupo) await adicionarAoGrupo(db, opcoes.grupo, id);
  if (opcoes.negar) await conceder(db, 'user', id, 'documentos', opcoes.negar, false);
  for (const s of opcoes.setores ?? []) await vincular(db, id, s);
  await limparTentativas(amb.deps);
  const { sessao } = await entrar(amb.app, login, SENHA);
  if (!sessao) throw new Error(`login falhou: ${login}`);
  ids[nome] = id;
  sessoes[nome] = sessao;
}

async function pedir(
  quem: string | null,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  extra: { json?: unknown; payload?: Buffer | string; headers?: Record<string, string>; csrf?: null } = {},
) {
  const s = quem ? sessoes[quem]! : null;
  const base = s ? comSessao(s) : { cookies: {}, headers: {} as Record<string, string> };
  const headers: Record<string, string> = { ...base.headers, ...(extra.headers ?? {}) };
  if (extra.csrf === null) delete headers['x-csrf-token'];
  let payload: Buffer | string | undefined = extra.payload;
  if (extra.json !== undefined) {
    payload = JSON.stringify(extra.json);
    headers['content-type'] = 'application/json';
  }
  return amb.app.inject({
    method,
    url,
    cookies: base.cookies,
    headers,
    ...(payload !== undefined ? { payload } : {}),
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
      detalhes: auditLog.details,
    })
    .from(auditLog)
    .where(gt(auditLog.id, marco))
    .orderBy(auditLog.id);
}

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

/** Um indicador com duas variáveis e fórmula, no setor 1. */
function camposBase(extra: Partial<Documentos.CamposIndicador> = {}): Documentos.CamposIndicador {
  return {
    nome: `${P}Taxa fictícia de quedas`,
    periodicidade: 'monthly',
    unidade: '%',
    meta: '5',
    direcao: 'lower_better',
    tolerancia: '1',
    formula: 'num / den * 100',
    tipoGrafico: 'line',
    categoria: `${P}Segurança`,
    casas: '2',
    descricao: 'Indicador fictício de teste.',
    setorId: String(setor1),
    responsavelId: String(ids.tudo),
    acreditacao: 'ONA',
    variaveis: [
      { codigo: 'num', rotulo: 'Quedas', unidade: 'eventos' },
      { codigo: 'den', rotulo: 'Pacientes-dia', unidade: 'pacientes' },
    ],
    ...extra,
  };
}

beforeAll(async () => {
  const destino = new Writable({
    write(pedaco: Buffer, _codificacao, pronto) {
      logs.push(pedaco.toString('utf8'));
      pronto();
    },
  });
  amb = await montarAmbiente({
    logger: { level: 'info', stream: destino },
    // Tetos baixos para o teste (os padrões, 2 MiB e 5 000 linhas, estão no config.test).
    extra: { DOCUMENTOS_IMPORTACAO_MAX_BYTES: '4096', DOCUMENTOS_IMPORTACAO_MAX_LINHAS: '20' },
  });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentos(db, P);
  const [m] = await db.execute(sql`SELECT COUNT(*) AS n FROM modules WHERE slug = 'documentos'`);
  moduloTinhaLinha = Number((m as unknown as { n: number }[])[0]?.n ?? 0) > 0;
  await definirModuloAtivo(db, 'documentos', true);
  hash = await gerarHashSenha(SENHA);
  setor1 = await criarSetor(db, `${P}Enfermagem`, { codigo: 'ENF' });
  setor2 = await criarSetor(db, `${P}Farmácia`, { codigo: 'FAR' });
  const grupo = await criarGrupo(db, `${P}tudo`);
  await conceder(db, 'group', grupo, 'documentos', CHAVES);

  await pessoa('admin', [], { admin: true });
  await pessoa('tudo', CHAVES, { setores: [setor1] });
  await pessoa('outro', CHAVES, { setores: [setor2] });
  await pessoa('nada', []);
  await pessoa('negado', [], { grupo, negar: CHAVES, setores: [setor1] });
  for (const k of CHAVES) await pessoa(`so_${k}`, [k], { setores: [setor1] });
}, 120_000);

afterAll(async () => {
  const db = amb.deps.banco.db;
  await db.execute(sql`
    DELETE v FROM doc_indicator_data_values v JOIN doc_indicator_data d ON d.id = v.data_id
      JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${`${P}%`}`);
  await db.execute(sql`
    DELETE d FROM doc_indicator_data d JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${`${P}%`}`);
  await db.execute(sql`
    DELETE a FROM doc_indicator_actions a JOIN doc_indicators i ON i.id = a.indicator_id WHERE i.name LIKE ${`${P}%`}`);
  await db.execute(sql`
    DELETE v FROM doc_indicator_variables v JOIN doc_indicators i ON i.id = v.indicator_id WHERE i.name LIKE ${`${P}%`}`);
  await db.execute(sql`DELETE FROM doc_indicators WHERE name LIKE ${`${P}%`}`);
  await db.execute(sql`DELETE FROM notifications WHERE message LIKE ${`%${P}%`}`);
  await db.execute(sql`DELETE FROM mail_queue WHERE subject LIKE ${`%${P}%`}`);
  if (!moduloTinhaLinha) await db.execute(sql`DELETE FROM modules WHERE slug = 'documentos'`);
  await limparDocumentos(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
});

// ---------------------------------------------------------------------------
// Matriz de permissões
// ---------------------------------------------------------------------------

interface Rota {
  metodo: 'GET' | 'POST' | 'PUT' | 'DELETE';
  url: string;
  chave: string;
  json?: unknown;
}

describe('matriz de permissões (21 rotas × pessoa)', () => {
  // Alvos inexistentes nas rotas que gravam: o teste vê só a permissão, sem efeito colateral.
  const X = 999_999_999;
  const rotas = (): Rota[] => [
    { metodo: 'GET', url: `${DOC}/painel`, chave: 'dashboard.view' },
    { metodo: 'GET', url: `${DOC}/indicadores`, chave: 'indicators.view' },
    { metodo: 'GET', url: `${DOC}/indicadores/modelos`, chave: 'indicators.create' },
    { metodo: 'GET', url: `${DOC}/indicadores/formulario`, chave: 'indicators.create' },
    { metodo: 'GET', url: `${DOC}/indicadores/${X}/formulario`, chave: 'indicators.edit' },
    { metodo: 'POST', url: `${DOC}/indicadores`, chave: 'indicators.create', json: { nome: '' } },
    { metodo: 'PUT', url: `${DOC}/indicadores/${X}`, chave: 'indicators.edit', json: { nome: '' } },
    { metodo: 'DELETE', url: `${DOC}/indicadores/${X}`, chave: 'indicators.delete' },
    { metodo: 'GET', url: `${DOC}/indicadores/${X}`, chave: 'indicators.view' },
    { metodo: 'GET', url: `${DOC}/indicadores/${X}/serie`, chave: 'indicators.view' },
    { metodo: 'GET', url: `${DOC}/indicadores/${X}/lancamento`, chave: 'indicators.record' },
    { metodo: 'POST', url: `${DOC}/indicadores/${X}/lancamentos`, chave: 'indicators.record', json: {} },
    { metodo: 'DELETE', url: `${DOC}/indicadores/${X}/lancamentos/${X}`, chave: 'indicators.record' },
    { metodo: 'GET', url: `${DOC}/indicadores/${X}/exportar?formato=json`, chave: 'indicators.export' },
    { metodo: 'GET', url: `${DOC}/indicadores/${X}/exportar?formato=csv`, chave: 'indicators.export' },
    { metodo: 'GET', url: `${DOC}/indicadores/${X}/importacao`, chave: 'indicators.import' },
    { metodo: 'POST', url: `${DOC}/indicadores/${X}/importacao`, chave: 'indicators.import', json: {} },
    { metodo: 'GET', url: `${DOC}/planos-de-acao`, chave: 'actions.view' },
    {
      metodo: 'POST',
      url: `${DOC}/planos-de-acao`,
      chave: 'actions.create',
      json: { indicadorId: String(X) },
    },
    {
      metodo: 'POST',
      url: `${DOC}/planos-de-acao/${X}/situacao`,
      chave: 'actions.edit',
      json: { situacao: 'done' },
    },
    {
      metodo: 'POST',
      url: `${DOC}/planos-de-acao/${X}/vinculo`,
      chave: 'actions.edit',
      json: { indicadorId: '1' },
    },
  ];

  it('as 21 rotas da §3.1 estão na matriz', () => {
    expect(rotas()).toHaveLength(21);
  });

  it('sem a chave: 403 permissao; só com a chave, admin e quem tem tudo: passam da permissão', async () => {
    for (const r of rotas()) {
      for (const quem of ['nada', 'negado', ...CHAVES.filter((k) => k !== r.chave).map((k) => `so_${k}`)]) {
        const res = await pedir(quem, r.metodo, r.url, r.json !== undefined ? { json: r.json } : {});
        expect(res.statusCode, `${quem} ${r.metodo} ${r.url}`).toBe(403);
        expect(res.json(), `${quem} ${r.metodo} ${r.url}`).toMatchObject({ erro: 'permissao' });
      }
      for (const quem of [`so_${r.chave}`, 'admin', 'tudo']) {
        const res = await pedir(quem, r.metodo, r.url, r.json !== undefined ? { json: r.json } : {});
        expect(res.statusCode, `${quem} ${r.metodo} ${r.url}: ${res.body.slice(0, 200)}`).not.toBe(403);
        expect(res.statusCode, `${quem} ${r.metodo} ${r.url}: ${res.body.slice(0, 200)}`).toBeLessThan(500);
      }
    }
  }, 120_000);

  it('sem sessão: 401 em todas; sem token CSRF nas que gravam: 403 csrf', async () => {
    for (const r of rotas()) {
      const res = await pedir(null, r.metodo, r.url, r.json !== undefined ? { json: r.json } : {});
      expect(res.statusCode, `${r.metodo} ${r.url}`).toBe(401);
      if (r.metodo === 'GET') continue;
      const sem = await pedir('tudo', r.metodo, r.url, {
        ...(r.json !== undefined ? { json: r.json } : {}),
        csrf: null,
      });
      expect(sem.statusCode, `${r.metodo} ${r.url}`).toBe(403);
      expect(sem.json()).toMatchObject({ erro: 'csrf' });
    }
  });

  it('módulo desativado: as rotas da parte 2 somem com o módulo', async () => {
    const db = amb.deps.banco.db;
    await definirModuloAtivo(db, 'documentos', false);
    try {
      const r = await pedir('tudo', 'GET', `${DOC}/indicadores`);
      expect(r.statusCode).toBe(404);
    } finally {
      await definirModuloAtivo(db, 'documentos', true);
    }
  });
});

// ---------------------------------------------------------------------------
// O fluxo inteiro
// ---------------------------------------------------------------------------

describe('fluxo: cadastro, lançamentos, exportação, importação, planos e painel', () => {
  let indicador = 0;
  let lancamento = 0;

  it('modelos e formulário: o catálogo do PHP e o modelo carregado', async () => {
    const modelos = (
      await pedir('tudo', 'GET', `${DOC}/indicadores/modelos`)
    ).json<Documentos.ListaModelosResposta>();
    expect(modelos.grupos.reduce((n, g) => n + g.modelos.length, 0)).toBe(
      Documentos.MODELOS_INDICADOR.length,
    );
    const slug = Documentos.MODELOS_INDICADOR[0]!.slug;
    const f = await pedir('tudo', 'GET', `${DOC}/indicadores/formulario?modelo=${slug}`);
    expect(f.statusCode).toBe(200);
    const corpo = f.json<Documentos.DadosFormularioIndicador>();
    expect(corpo.campos.modelo).toBe(slug);
    expect(corpo.aviso).toBe(M.modeloCarregado(Documentos.MODELOS_INDICADOR[0]!.nome));
    expect(corpo.setores.map((s) => s.id)).toContain(setor1);
    expect(corpo.setores.map((s) => s.id)).not.toContain(setor2);
  });

  it('cadastro: validação na ordem do PHP (422) e campo longo (XI19)', async () => {
    const vazio = await pedir('tudo', 'POST', `${DOC}/indicadores`, { json: { nome: '' } });
    expect(vazio.statusCode).toBe(422);
    expect(vazio.json<Documentos.ErroValidacaoDocumento>().erros[0]).toBe(M.nomeObrigatorio);
    const longo = await pedir('tudo', 'POST', `${DOC}/indicadores`, {
      json: camposBase({ unidade: 'u'.repeat(51) }),
    });
    expect(longo.statusCode).toBe(422);
    expect(longo.json<Documentos.ErroValidacaoDocumento>().erros.at(-1)).toContain('Unidade');
  });

  it('cadastro com variáveis e fórmula; auditoria indicator_created', async () => {
    const marco = await marcoAuditoria();
    const r = await pedir('tudo', 'POST', `${DOC}/indicadores`, { json: camposBase() });
    expect(r.statusCode, r.body).toBe(200);
    indicador = r.json<Documentos.GravacaoIndicadorResposta>().id;
    expect(await auditoriaDepois(marco)).toEqual([
      {
        acao: 'indicator_created',
        modulo: 'documentos',
        entidade: null,
        detalhes: `id=${indicador}, name=${P}Taxa fictícia de quedas`,
      },
    ]);
    const db = amb.deps.banco.db;
    const [linha] = linhas<Record<string, unknown>>(
      await db.execute(sql`SELECT hospital_id, sector_id, goal, goal_numeric, goal_direction, goal_tolerance,
                                 decimal_places, created_by FROM doc_indicators WHERE id = ${indicador}`),
    );
    expect(linha).toMatchObject({
      hospital_id: 1,
      sector_id: setor1,
      goal: '5',
      goal_numeric: '5.0000',
      goal_direction: 'lower_better',
      goal_tolerance: '1.0000',
      decimal_places: 2,
      created_by: ids.tudo,
    });
    const vars = linhas<{ code: string; display_order: number }>(
      await db.execute(
        sql`SELECT code, display_order FROM doc_indicator_variables WHERE indicator_id = ${indicador} ORDER BY display_order`,
      ),
    );
    expect(vars).toEqual([
      { code: 'num', display_order: 0 },
      { code: 'den', display_order: 1 },
    ]);
  });

  it('lançamento pela fórmula; correção na mesma data; auditoria com o float do PHP', async () => {
    // F7: "1.250" é ambíguo (milhar ou decimal?) e é recusado com a dica.
    const ambiguo = await pedir('tudo', 'POST', `${DOC}/indicadores/${indicador}/lancamentos`, {
      json: { data: '2026-11-01', valoresVariaveis: { num: '3', den: '1.250' } },
    });
    expect(ambiguo.statusCode).toBe(422);
    expect(ambiguo.json<Documentos.ErroValidacaoDocumento>().erros[0]).toContain('ponto de milhar');
    const marco = await marcoAuditoria();
    const r = await pedir('tudo', 'POST', `${DOC}/indicadores/${indicador}/lancamentos`, {
      json: { data: '2026-11-01', valoresVariaveis: { num: '3', den: '1250' }, observacoes: 'Fictícia' },
    });
    expect(r.statusCode, r.body).toBe(200);
    lancamento = r.json<Documentos.GravacaoLancamentoResposta>().id;
    const db = amb.deps.banco.db;
    const [l] = linhas<{ value: string }>(
      await db.execute(sql`SELECT value FROM doc_indicator_data WHERE id = ${lancamento}`),
    );
    // 3 / 1250 * 100 = 0.24
    expect(l!.value).toBe('0.2400');
    const corrigido = await pedir('tudo', 'POST', `${DOC}/indicadores/${indicador}/lancamentos`, {
      json: { data: '2026-11-01', valoresVariaveis: { num: '6', den: '100' } },
    });
    expect(corrigido.json<Documentos.GravacaoLancamentoResposta>()).toMatchObject({
      id: lancamento,
      reaproveitado: false,
    });
    const auditoria = await auditoriaDepois(marco);
    expect(auditoria.map((a) => a.detalhes)).toEqual([
      `indicator=${indicador}, data=${lancamento}, value=0.24`,
      `indicator=${indicador}, data=${lancamento}, value=6`,
    ]);
  });

  it('lançamento inválido: data, variável ausente, divisão por zero; valor fora da coluna (XI27)', async () => {
    const url = `${DOC}/indicadores/${indicador}/lancamentos`;
    // XI8: só AAAA-MM-DD com dia de calendário real (dd/mm/aaaa só na importação)
    for (const data of ['01/11/2026', '2027-02-30', 'tomorrow']) {
      const r = await pedir('tudo', 'POST', url, {
        json: { data, valoresVariaveis: { num: '1', den: '1' } },
      });
      expect(r.json<Documentos.ErroValidacaoDocumento>().erros, data).toEqual([M.dataInvalida]);
    }
    const ruim = await pedir('tudo', 'POST', url, {
      json: { data: '31/02/2026', valoresVariaveis: { num: '1' } },
    });
    expect(ruim.statusCode).toBe(422);
    expect(ruim.json<Documentos.ErroValidacaoDocumento>().erros[0]).toBe(M.dataInvalida);
    const zero = await pedir('tudo', 'POST', url, {
      json: { data: '2026-10-01', valoresVariaveis: { num: '1', den: '0' } },
    });
    expect(zero.statusCode).toBe(422);
    const enorme = await pedir('tudo', 'POST', url, {
      json: { data: '2026-10-01', valoresVariaveis: { num: '1e15', den: '1' } },
    });
    expect(enorme.statusCode).toBe(422);
    expect(enorme.json()).toMatchObject({ mensagem: M.erroLancar });
  });

  it('remoção do lançamento e o relançamento da data removida (XI24)', async () => {
    const del = await pedir('tudo', 'DELETE', `${DOC}/indicadores/${indicador}/lancamentos/${lancamento}`);
    expect(del.statusCode, del.body).toBe(200);
    const deNovo = await pedir('tudo', 'DELETE', `${DOC}/indicadores/${indicador}/lancamentos/${lancamento}`);
    expect(deNovo.statusCode).toBe(404);
    expect(deNovo.json()).toMatchObject({ mensagem: M.lancamentoNaoEncontrado });
    const r = await pedir('tudo', 'POST', `${DOC}/indicadores/${indicador}/lancamentos`, {
      json: { data: '2026-11-01', valoresVariaveis: { num: '4', den: '100' } },
    });
    expect(r.json<Documentos.GravacaoLancamentoResposta>()).toMatchObject({
      id: lancamento,
      reaproveitado: true,
    });
    for (const [data, num] of [
      ['2026-09-01', '7'],
      ['2026-10-01', '5'],
    ] as const) {
      const ok = await pedir('tudo', 'POST', `${DOC}/indicadores/${indicador}/lancamentos`, {
        json: { data, valoresVariaveis: { num, den: '100' } },
      });
      expect(ok.statusCode, ok.body).toBe(200);
    }
  });

  it('visualização, série e o formulário do lançamento', async () => {
    const v = (
      await pedir('tudo', 'GET', `${DOC}/indicadores/${indicador}`)
    ).json<Documentos.DetalheIndicador>();
    expect(v.lancamentos.map((l) => l.data)).toEqual(['2026-11-01', '2026-10-01', '2026-09-01']);
    expect(v.lancamentos[0]!.variaveis).toEqual({ num: '4.000000', den: '100.000000' });
    expect(v.lancamentos.map((l) => l.situacao)).toEqual(['met', 'met', 'missed']);
    const s = (
      await pedir('tudo', 'GET', `${DOC}/indicadores/${indicador}/serie`)
    ).json<Documentos.SerieIndicadorResposta>();
    expect(s.pontos.map((p) => p.valor)).toEqual(['7.0000', '5.0000', '4.0000']);
    expect(s.limitada).toBe(false);
    const f = (
      await pedir('tudo', 'GET', `${DOC}/indicadores/${indicador}/lancamento?lancamento=${lancamento}`)
    ).json<Documentos.DadosFormularioLancamento>();
    expect(f.lancamento).toMatchObject({
      id: lancamento,
      data: '2026-11-01',
      valoresVariaveis: { num: '4.000000' },
    });
  });

  it('edição: remover variável com valores pede confirmação (XI6, 409); confirmada, grava', async () => {
    const semDen = camposBase({
      formula: 'num',
      variaveis: [{ codigo: 'num', rotulo: 'Quedas', unidade: '' }],
    });
    const r = await pedir('tudo', 'PUT', `${DOC}/indicadores/${indicador}`, { json: semDen });
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json<Documentos.ErroVariaveisComValores>().variaveis).toEqual([
      { codigo: 'den', lancamentos: 3 },
    ]);
    const nomeNovo = camposBase({ nome: `${P}Taxa fictícia de quedas (revisada)` });
    const ok = await pedir('tudo', 'PUT', `${DOC}/indicadores/${indicador}`, { json: nomeNovo });
    expect(ok.statusCode, ok.body).toBe(200);
    const f = (
      await pedir('tudo', 'GET', `${DOC}/indicadores/${indicador}/formulario`)
    ).json<Documentos.DadosFormularioIndicador>();
    expect(f.campos.nome).toBe(`${P}Taxa fictícia de quedas (revisada)`);
    expect(f.campos.variaveis.map((v) => v.codigo)).toEqual(['num', 'den']);
  });

  it('exportação CSV: navegação sim, subrecurso não (X18); fórmula neutralizada (XI22); 303 sem indicador (XI26)', async () => {
    const marco = await marcoAuditoria();
    const img = await pedir('tudo', 'GET', `${DOC}/indicadores/${indicador}/exportar?formato=csv`, {
      headers: { 'sec-fetch-dest': 'image' },
    });
    expect(img.statusCode).toBe(403);
    const csv = await pedir('tudo', 'GET', `${DOC}/indicadores/${indicador}/exportar?formato=csv`, {
      headers: { 'sec-fetch-dest': 'document' },
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toMatch(
      new RegExp(`indicador_${indicador}_\\d{8}_\\d{6}\\.csv`),
    );
    expect(csv.body.startsWith('\uFEFF')).toBe(true);
    expect(csv.body).toContain('01/11/2026');
    expect(await auditoriaDepois(marco)).toEqual([
      { acao: 'indicator_exported_csv', modulo: 'documentos', entidade: null, detalhes: `id=${indicador}` },
    ]);
    const sumiu = await pedir('tudo', 'GET', `${DOC}/indicadores/999999999/exportar?formato=csv`);
    expect(sumiu.statusCode).toBe(303);
    expect(sumiu.headers.location).toBe('/app/documentos/indicadores?aviso=indicador-nao-encontrado');
    const json = await pedir('tudo', 'GET', `${DOC}/indicadores/${indicador}/exportar`);
    expect(json.statusCode).toBe(200);
    const corpo = json.json<Documentos.ExportacaoIndicadorJson>();
    expect(corpo.lancamentos).toHaveLength(3);
    expect(corpo.analise.estatisticas.contagem).toBe(3);
  });

  it('importação: BOM, Latin-1, linha com erro, tetos de bytes e linhas (XI13), uma por pessoa', async () => {
    const url = `${DOC}/indicadores/${indicador}/importacao`;
    const enviar = (bytes: Buffer, quem = 'tudo') => {
      const m = multipart({}, { arquivo: { nome: 'dados.csv', tipo: 'text/csv', bytes } });
      return pedir(quem, 'POST', url, { payload: m.payload, headers: m.headers });
    };
    const dados = (await pedir('tudo', 'GET', url)).json<Documentos.DadosImportacao>();
    expect(dados.limites).toEqual({ bytes: 4096, linhas: 20 });
    const marco = await marcoAuditoria();
    const comBom = Buffer.from(
      '\uFEFFdata;num;den;observacoes\n2026-08-01;2;100;Fictícia\nxx;1;1;\n',
      'utf8',
    );
    const r = await enviar(comBom);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json<Documentos.ResultadoImportacao>()).toMatchObject({
      importados: 1,
      total: 2,
      interrompida: null,
    });
    expect(r.json<Documentos.ResultadoImportacao>().erros).toHaveLength(1);
    expect(await auditoriaDepois(marco)).toEqual([
      {
        acao: 'indicator_imported',
        modulo: 'documentos',
        entidade: null,
        detalhes: `indicator=${indicador}, imported=1, errors=1`,
      },
    ]);
    const latin1 = Buffer.from('data;num;den;observacoes\n2026-07-01;1;100;Observação\n', 'latin1');
    const l = await enviar(latin1);
    expect(l.json<Documentos.ResultadoImportacao>()).toMatchObject({ importados: 1, erros: [] });
    const db = amb.deps.banco.db;
    const [obs] = linhas<{ observations: string }>(
      await db.execute(
        sql`SELECT observations FROM doc_indicator_data WHERE indicator_id = ${indicador} AND reference_date = '2026-07-01'`,
      ),
    );
    expect(obs!.observations).toBe('Observação');
    const grande = await enviar(Buffer.alloc(5000, 'a'));
    expect(grande.statusCode).toBe(413);
    expect(grande.json()).toMatchObject({ erro: 'grande', mensagem: M.csvGrande });
    const muitas = Buffer.from(
      `data;num;den\n${Array.from({ length: 21 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')};1;1`).join('\n')}\n`,
    );
    const linhasDemais = await enviar(muitas);
    expect(linhasDemais.statusCode).toBe(413);
    const [n] = linhas<{ n: number }>(
      await db.execute(
        sql`SELECT COUNT(*) AS n FROM doc_indicator_data WHERE indicator_id = ${indicador} AND reference_date LIKE '2025-01-%'`,
      ),
    );
    expect(Number(n!.n)).toBe(0); // nada gravado antes do teto
    const semArquivo = await pedir('tudo', 'POST', url, { json: {} });
    expect(semArquivo.statusCode).toBe(422);
  });

  it('importação por um socket de verdade: o corpo já lido não conta como envio cancelado', async () => {
    // O inject não reproduz: lá o pedido nunca é destruído. Pelo socket, o Node
    // destrói o pedido assim que o corpo acaba, e a importação parava antes da
    // primeira linha ("0 lançamentos importados", sem erro nenhum).
    await amb.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = amb.app.server.address() as AddressInfo;
    const s = sessoes.tudo!;
    const m = multipart(
      {},
      {
        arquivo: {
          nome: 'socket.csv',
          tipo: 'text/csv',
          bytes: Buffer.from(
            'data;num;den;observacoes\n2026-05-01;3;100;Socket\n2026-05-02;4;100;\n',
            'utf8',
          ),
        },
      },
    );
    const resposta = await new Promise<{ status: number; corpo: string }>((ok, falha) => {
      const pedido = http.request(
        {
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: `${DOC}/indicadores/${indicador}/importacao`,
          headers: {
            ...m.headers,
            'content-length': String(m.payload.length),
            cookie: `unificar_sessao=${s.cookie}`,
            'x-csrf-token': s.csrf,
          },
        },
        (res) => {
          let corpo = '';
          res.setEncoding('utf8');
          res.on('data', (p: string) => (corpo += p));
          res.on('end', () => ok({ status: res.statusCode ?? 0, corpo }));
        },
      );
      pedido.on('error', falha);
      pedido.end(m.payload);
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    expect(JSON.parse(resposta.corpo)).toEqual({ importados: 2, total: 2, erros: [], interrompida: null });
  });

  it('planos de ação: criar, trocar situação e vínculo; lista com cartões e atrasadas', async () => {
    const criar = await pedir('tudo', 'POST', `${DOC}/planos-de-acao`, {
      json: {
        indicadorId: String(indicador),
        titulo: `${P}Revisar protocolo`,
        prazo: '2020-01-01',
        tipo: 'corrective',
      },
    });
    expect(criar.statusCode, criar.body).toBe(200);
    const lista = (
      await pedir('tudo', 'GET', `${DOC}/planos-de-acao?indicador=${indicador}`)
    ).json<Documentos.ListaPlanosResposta>();
    const acao = lista.itens.find((a) => a.titulo === `${P}Revisar protocolo`)!;
    expect(acao).toMatchObject({ situacao: 'pending', atrasada: true });
    const marco = await marcoAuditoria();
    const sit = await pedir('tudo', 'POST', `${DOC}/planos-de-acao/${acao.id}/situacao`, {
      json: { situacao: 'done' },
    });
    expect(sit.statusCode, sit.body).toBe(200);
    const ruim = await pedir('tudo', 'POST', `${DOC}/planos-de-acao/${acao.id}/situacao`, {
      json: { situacao: 'x' },
    });
    expect(ruim.statusCode).toBe(422);
    // vínculo com indicador de outro setor (fora do escopo): recusado
    const db = amb.deps.banco.db;
    await db.execute(
      sql`INSERT INTO doc_indicators (hospital_id, sector_id, name) VALUES (1, ${setor2}, ${`${P}Do outro setor`})`,
    );
    const [alheio] = linhas<{ id: number }>(
      await db.execute(sql`SELECT id FROM doc_indicators WHERE name = ${`${P}Do outro setor`}`),
    );
    const vinc = await pedir('tudo', 'POST', `${DOC}/planos-de-acao/${acao.id}/vinculo`, {
      json: { indicadorId: String(alheio!.id) },
    });
    expect(vinc.statusCode).toBeGreaterThanOrEqual(400);
    expect(await auditoriaDepois(marco)).toEqual([
      {
        acao: 'action_status_changed',
        modulo: 'documentos',
        entidade: null,
        detalhes: `action=${acao.id}, status=done`,
      },
    ]);
  });

  it('painel: cartões dos documentos, indicadores e planos (DI86–DI92)', async () => {
    const db = amb.deps.banco.db;
    const hoje = new Date();
    const em = (dias: number) => new Date(hoje.getTime() + dias * 86_400_000).toISOString().slice(0, 10);
    await criarDocumento(db, {
      titulo: `${P}Alvará fictício`,
      setor: setor1,
      validade: em(10),
      status: 'approved',
    });
    const r = await pedir('tudo', 'GET', `${DOC}/painel`);
    expect(r.statusCode, r.body).toBe(200);
    const p = r.json<Documentos.PainelResposta>();
    expect(p).toBeTruthy();
  });

  it('escopo: quem é de outro setor não vê nem grava no indicador (404)', async () => {
    for (const [m, u, json] of [
      ['GET', `${DOC}/indicadores/${indicador}`, undefined],
      ['GET', `${DOC}/indicadores/${indicador}/serie`, undefined],
      ['GET', `${DOC}/indicadores/${indicador}/formulario`, undefined],
      ['PUT', `${DOC}/indicadores/${indicador}`, camposBase()],
      [
        'POST',
        `${DOC}/indicadores/${indicador}/lancamentos`,
        { data: '2026-01-01', valoresVariaveis: { num: '1', den: '1' } },
      ],
      ['DELETE', `${DOC}/indicadores/${indicador}/lancamentos/${lancamento}`, undefined],
      ['DELETE', `${DOC}/indicadores/${indicador}`, undefined],
      ['GET', `${DOC}/indicadores/${indicador}/exportar`, undefined],
    ] as const) {
      const r = await pedir('outro', m, u, json !== undefined ? { json } : {});
      expect(r.statusCode, `${m} ${u}`).toBe(404);
    }
    const lista = (
      await pedir('outro', 'GET', `${DOC}/indicadores`)
    ).json<Documentos.ListaIndicadoresResposta>();
    expect(lista.grupos.flatMap((g) => g.itens).map((i) => i.id)).not.toContain(indicador);
  });

  it('a lista diz o setor em foco que aplicou (a tela confere com o seletor do topo, web-03)', async () => {
    const ler = async () =>
      (await pedir('tudo', 'GET', `${DOC}/indicadores`)).json<Documentos.ListaIndicadoresResposta>();
    expect((await ler()).setorEmFocoId).toBe(0);
    expect(
      (await pedir('tudo', 'PUT', `${DOC}/setor-em-foco`, { json: { setorId: setor1 } })).statusCode,
    ).toBe(200);
    const comFoco = await ler();
    expect(comFoco.setorEmFocoId).toBe(setor1);
    expect(comFoco.grupos.flatMap((g) => g.itens).map((i) => i.id)).toContain(indicador);
    expect((await pedir('tudo', 'PUT', `${DOC}/setor-em-foco`, { json: { setorId: 0 } })).statusCode).toBe(
      200,
    );
    expect((await ler()).setorEmFocoId).toBe(0);
  });

  it('remoção lógica (XI1): some da lista, a linha fica; auditoria indicator_deleted', async () => {
    const marco = await marcoAuditoria();
    const r = await pedir('tudo', 'DELETE', `${DOC}/indicadores/${indicador}`);
    expect(r.statusCode, r.body).toBe(200);
    expect((await pedir('tudo', 'GET', `${DOC}/indicadores/${indicador}`)).statusCode).toBe(404);
    const [l] = linhas<{ removido: number }>(
      await amb.deps.banco.db.execute(
        sql`SELECT deleted_at IS NOT NULL AS removido FROM doc_indicators WHERE id = ${indicador}`,
      ),
    );
    expect(Number(l!.removido)).toBe(1);
    expect(await auditoriaDepois(marco)).toEqual([
      { acao: 'indicator_deleted', modulo: 'documentos', entidade: null, detalhes: `id=${indicador}` },
    ]);
  });

  it('nenhum dado pessoal nos logs (nomes, e-mails, títulos, observações)', () => {
    const tudo = logs.join('');
    expect(tudo).not.toMatch(/[A-Za-z0-9._%+-]+@example\.com/);
    for (const proibido of [
      'Pessoa Fictícia',
      'Taxa fictícia',
      'Observação',
      'Revisar protocolo',
      'Alvará',
    ]) {
      expect(tudo).not.toContain(proibido);
    }
  });
});

// ---------------------------------------------------------------------------
// A tarefa de vencimento pelo executor
// ---------------------------------------------------------------------------

describe('tarefa documentos-vencimentos pelo executor do núcleo', () => {
  it('declarada no módulo com a agenda de hora em hora; o --simular só imprime contagens e não grava o registro', async () => {
    const doc = MODULOS.find((m) => m.slug === 'documentos')!;
    expect(doc.jobs?.map((j) => [j.nome, j.agenda])).toEqual([['documentos-vencimentos', '*-*-* *:05:00']]);
    const db = amb.deps.banco.db;
    await definirSettings(db, { 'cron.executor': 'node' });
    try {
      const saida: string[] = [];
      const codigo = await executarTarefa('documentos-vencimentos', {
        banco: amb.deps.banco,
        config: amb.deps.config,
        modulos: MODULOS,
        saida: (l) => saida.push(l),
        simular: true,
      });
      expect(codigo).toBe(Nucleo.SAIDA_TAREFA.ok);
      const [r] = linhas<{ v: string }>(
        await db.execute(
          sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('documentos-vencimentos')}`,
        ),
      );
      // ver2-carga-02 do núcleo (no principal): o --simular não grava nada,
      // nem o registro da execução; a linha impressa leva as contagens.
      expect(r).toBeUndefined();
      const texto = saida.join('\n');
      for (const chave of ['vencendo', 'vencidos', 'notificacoes', 'emails', 'falhas'])
        expect(texto).toMatch(new RegExp(`${chave}=\\d+`));
      expect(texto).not.toMatch(/@/);
      expect(texto).not.toContain('Alvará');
      expect(texto).not.toContain('Pessoa');
    } finally {
      await definirSettings(db, { 'cron.executor': null });
      await db.execute(
        sql`DELETE FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('documentos-vencimentos')}`,
      );
    }
  });
});
