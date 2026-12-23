/**
 * Revisão 1 da parte 2 dos Documentos (docs/porte-documentos-parte2.md,
 * §17), pela pilha da API (inject), cada achado com o teste que falhava
 * antes da correção:
 *  - seg1-01: cabeçalho de 2 MB com milhões de colunas num indicador de 200
 *    variáveis — recusado em segundos, sem prender o event loop;
 *  - seg1-02 / carga1-02: a visualização e a série não leem as observações
 *    (TEXT); a observação acima da coluna é recusada com mensagem;
 *  - carga1-01: a exportação lê os lançamentos em lotes e escreve em fluxo;
 *    acima do teto de bytes, 413 (JSON) ou 303 com aviso (CSV);
 *  - seg1-03: a lista de planos corta a descrição no banco; descrição acima
 *    da coluna é recusada;
 *  - carga1-03: a lista de indicadores tem teto de pontos por pedido;
 *  - carga1-05: a rotina de vencimento lê os "já avisados" uma vez por
 *    execução, não um LIKE por par documento × gestor;
 *  - carga1-06: a importação lê as variáveis uma vez e grava os valores de
 *    cada linha num INSERT só;
 *  - fid1-02: arquivo escolhido de 0 byte × nenhum arquivo;
 *  - fid1-03: as datas que o PHP grava certas entram na importação;
 *  - seg1-04: o CSV dos documentos (parte 1) neutraliza fórmula (PD16);
 *  - web1-02: o painel e os planos dizem o setor em foco que aplicaram.
 * Dados fictícios; e-mails @example.com.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Documentos } from '@unificar/shared';
import {
  executarVencimentos,
  jaAvisado,
  avisadosNaJanela,
} from '../../src/modulos/documentos/indicadores/vencimentos';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarDocumento, criarSetor, limparDocumentos, vincular } from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';

const D = Documentos;
const M = D.MENSAGENS_INDICADORES;
const P = 'tdoc2rv1_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const CHAVES = [
  'dashboard.view', 'indicators.view', 'indicators.create', 'indicators.edit', 'indicators.delete',
  'indicators.record', 'indicators.export', 'indicators.import', 'actions.view', 'actions.create', 'actions.edit',
  'documents.view', 'documents.export',
]; // prettier-ignore

let amb: AmbienteTeste;
let ambLista: AmbienteTeste;
let ambExportacao: AmbienteTeste;
let hash: string;
let setor1 = 0;
let setor2 = 0;
let moduloTinhaLinha = false;
const ids: Record<string, number> = {};
/** Sessões por ambiente e pessoa (cada app tem o seu prefixo no Redis). */
const sessoes = new Map<AmbienteTeste, Record<string, Sessao>>();
const documentosSoltos: number[] = [];
const db = () => amb.deps.banco.db;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

async function pessoa(nome: string, chaves: string[], setores: number[]) {
  const login = `${P}${nome}`;
  const id = await criarUsuario(db(), {
    username: login,
    hash,
    nome: `Pessoa Fictícia ${nome}`,
    email: `${login}@example.com`,
  });
  await conceder(db(), 'user', id, 'documentos', chaves);
  for (const s of setores) await vincular(db(), id, s);
  ids[nome] = id;
}

async function entrarEm(a: AmbienteTeste, nome: string) {
  await limparTentativas(a.deps);
  const { sessao } = await entrar(a.app, `${P}${nome}`, SENHA);
  if (!sessao) throw new Error(`login falhou: ${nome}`);
  const m = sessoes.get(a) ?? {};
  m[nome] = sessao;
  sessoes.set(a, m);
}

async function pedir(
  a: AmbienteTeste,
  quem: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  extra: { json?: unknown; payload?: Buffer; headers?: Record<string, string> } = {},
) {
  const base = comSessao(sessoes.get(a)![quem]!);
  const headers: Record<string, string> = { ...base.headers, ...(extra.headers ?? {}) };
  let payload: Buffer | string | undefined = extra.payload;
  if (extra.json !== undefined) {
    payload = JSON.stringify(extra.json);
    headers['content-type'] = 'application/json';
  }
  return a.app.inject({
    method,
    url,
    cookies: base.cookies,
    headers,
    ...(payload !== undefined ? { payload } : {}),
  });
}

function importar(a: AmbienteTeste, quem: string, id: number, bytes: Buffer, nome = 'dados.csv') {
  const m = multipart({}, { arquivo: { nome, tipo: 'text/csv', bytes } });
  return pedir(a, quem, 'POST', `${DOC}/indicadores/${id}/importacao`, {
    payload: m.payload,
    headers: m.headers,
  });
}

/**
 * As consultas que o pool manda ao servidor enquanto `f` roda (todas as
 * conexões: o método fica no protótipo da conexão do mysql2).
 */
async function consultasDe<T>(a: AmbienteTeste, f: () => Promise<T>): Promise<{ r: T; consultas: string[] }> {
  const c = await a.deps.banco.pool.getConnection();
  const nucleo = (c as unknown as { connection: object }).connection;
  c.release();
  let proto: Record<string, unknown> | null = Object.getPrototypeOf(nucleo) as Record<string, unknown>;
  while (proto && !(Object.hasOwn(proto, 'query') && Object.hasOwn(proto, 'execute'))) {
    proto = Object.getPrototypeOf(proto) as Record<string, unknown> | null;
  }
  if (!proto) throw new Error('não achei a conexão do mysql2');
  const alvo = proto;
  const consultas: string[] = [];
  const originais = { query: alvo.query, execute: alvo.execute } as Record<
    string,
    (...x: unknown[]) => unknown
  >;
  for (const m of ['query', 'execute'] as const) {
    alvo[m] = function (this: unknown, ...x: unknown[]) {
      const q = x[0];
      consultas.push(typeof q === 'string' ? q : String((q as { sql?: string }).sql ?? ''));
      return originais[m]!.apply(this, x);
    };
  }
  try {
    return { r: await f(), consultas };
  } finally {
    alvo.query = originais.query;
    alvo.execute = originais.execute;
  }
}

function camposBase(extra: Partial<Documentos.CamposIndicador> = {}): Documentos.CamposIndicador {
  return {
    nome: `${P}Taxa fictícia`,
    periodicidade: 'daily',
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
    variaveis: [
      { codigo: 'num', rotulo: 'Quedas', unidade: 'eventos' },
      { codigo: 'den', rotulo: 'Pacientes-dia', unidade: 'pacientes' },
    ],
    ...extra,
  };
}

async function criarIndicador(
  a: AmbienteTeste,
  extra: Partial<Documentos.CamposIndicador> = {},
  quem = 'tudo',
) {
  const r = await pedir(a, quem, 'POST', `${DOC}/indicadores`, { json: camposBase(extra) });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<Documentos.GravacaoIndicadorResposta>().id;
}

/** `n` lançamentos diários até 2026-12-01 (num = dias para trás, den = 100), com observações de `obs` caracteres. */
async function semear(id: number, n: number, obs = 0) {
  const d =
    '(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  const seq = `(SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 AS s FROM ${d} a, ${d} b, ${d} c, ${d} d)`;
  await db().execute(
    sql.raw(`INSERT INTO doc_indicator_data (indicator_id, reference_date, value, observations)
             SELECT ${id}, DATE_SUB('2026-12-01', INTERVAL s DAY), s + 1, ${obs > 0 ? `REPEAT('x', ${obs})` : 'NULL'}
               FROM ${seq} q WHERE s < ${n}`),
  );
  await db().execute(
    sql.raw(`INSERT INTO doc_indicator_data_values (data_id, variable_id, value)
             SELECT dd.id, v.id, IF(v.code = 'num', DATEDIFF('2026-12-01', dd.reference_date), 100)
               FROM doc_indicator_data dd JOIN doc_indicator_variables v ON v.indicator_id = dd.indicator_id
              WHERE dd.indicator_id = ${id}`),
  );
}

beforeAll(async () => {
  amb = await montarAmbiente();
  ambLista = await montarAmbiente({ extra: { DOCUMENTOS_LISTA_MAX_PONTOS: '1000' } });
  ambExportacao = await montarAmbiente({ extra: { DOCUMENTOS_EXPORTACAO_MAX_BYTES: '65536' } });
  await limparFixtures(db(), P);
  await limparDocumentos(db(), P);
  const [m] = linhas<{ n: number }>(
    await db().execute(sql`SELECT COUNT(*) AS n FROM modules WHERE slug = 'documentos'`),
  );
  moduloTinhaLinha = Number(m?.n ?? 0) > 0;
  await definirModuloAtivo(db(), 'documentos', true);
  hash = await gerarHashSenha(SENHA);
  setor1 = await criarSetor(db(), `${P}Enfermagem`, { codigo: 'ENF' });
  setor2 = await criarSetor(db(), `${P}Lista`, { codigo: 'LST' });
  await pessoa('tudo', CHAVES, [setor1]);
  await pessoa('lista', CHAVES, [setor2]);
  for (const a of [amb, ambLista, ambExportacao]) await entrarEm(a, 'tudo');
  await entrarEm(ambLista, 'lista');
}, 120_000);

afterAll(async () => {
  const like = `${P}%`;
  await db().execute(sql`
    DELETE v FROM doc_indicator_data_values v JOIN doc_indicator_data d ON d.id = v.data_id
      JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${like}`);
  await db().execute(
    sql`DELETE d FROM doc_indicator_data d JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${like}`,
  );
  await db().execute(
    sql`DELETE a FROM doc_indicator_actions a JOIN doc_indicators i ON i.id = a.indicator_id WHERE i.name LIKE ${like}`,
  );
  await db().execute(
    sql`DELETE v FROM doc_indicator_variables v JOIN doc_indicators i ON i.id = v.indicator_id WHERE i.name LIKE ${like}`,
  );
  await db().execute(sql`DELETE FROM doc_indicators WHERE name LIKE ${like}`);
  await db().execute(sql`DELETE FROM notifications WHERE message LIKE ${`%${P}%`} OR title LIKE ${`%${P}%`}`);
  await db().execute(sql`DELETE FROM mail_queue WHERE subject LIKE ${`%${P}%`}`);
  for (const id of documentosSoltos) await db().execute(sql`DELETE FROM doc_documents WHERE id = ${id}`);
  if (!moduloTinhaLinha) await db().execute(sql`DELETE FROM modules WHERE slug = 'documentos'`);
  await limparDocumentos(db(), P);
  await limparFixtures(db(), P);
  await ambExportacao?.encerrar();
  await ambLista?.encerrar();
  await amb?.encerrar();
});

// ---------------------------------------------------------------------------
// seg1-01 e carga1-06: a importação
// ---------------------------------------------------------------------------

describe('importação', () => {
  it('seg1-01: cabeçalho de 2 MB com milhões de colunas, 200 variáveis — recusado rápido, sem prender o processo', async () => {
    const variaveis = Array.from({ length: 200 }, (_, k) => ({
      codigo: `v${k}`,
      rotulo: `Variável ${k}`,
      unidade: '',
    }));
    const id = await criarIndicador(amb, { nome: `${P}Duzentas`, formula: 'v0', variaveis });
    for (const corpo of [
      ';'.repeat(2 * 1024 * 1024 - 16) + 'data\n01/01/2026\n',
      '0;'.repeat(1024 * 1024 - 8) + 'data\n01/01/2026\n',
    ]) {
      const atraso = monitorEventLoopDelay({ resolution: 10 });
      atraso.enable();
      const inicio = performance.now();
      const r = await importar(amb, 'tudo', id, Buffer.from(corpo));
      const duracao = performance.now() - inicio;
      atraso.disable();
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json<{ erros: string[] }>().erros).toEqual([
        M.csvColunasDemais(1, D.TETOS_INDICADORES.colunasNaImportacao),
      ]);
      // Antes: 63 s de event loop preso com 200 variáveis (e o teto de tempo não agia).
      expect(atraso.max / 1e6).toBeLessThan(3000);
      expect(duracao).toBeLessThan(15_000);
    }
    const [n] = linhas<{ n: number }>(
      await db().execute(sql`SELECT COUNT(*) AS n FROM doc_indicator_data WHERE indicator_id = ${id}`),
    );
    expect(Number(n!.n)).toBe(0);
  }, 120_000);

  it('seg1-01: um cabeçalho dentro do teto (999 colunas) importa normalmente', async () => {
    const id = await criarIndicador(amb, { nome: `${P}Sem variáveis`, formula: '', variaveis: [] });
    const extras = Array.from({ length: 997 }, (_, k) => `x${k}`).join(';');
    const r = await importar(
      amb,
      'tudo',
      id,
      Buffer.from(`data;${extras};valor\n01/01/2026;${';'.repeat(997)}7\n`),
    );
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json<Documentos.ResultadoImportacao>()).toMatchObject({ importados: 1, total: 1, erros: [] });
  });

  it('carga1-06: as variáveis lidas uma vez e um INSERT de valores por linha', async () => {
    const variaveis = Array.from({ length: 20 }, (_, k) => ({
      codigo: `w${k}`,
      rotulo: `W ${k}`,
      unidade: '',
    }));
    const id = await criarIndicador(amb, { nome: `${P}Vinte`, formula: '', variaveis });
    const cab = `data;${variaveis.map((v) => v.codigo).join(';')}`;
    const corpo = Array.from(
      { length: 30 },
      (_, k) =>
        `2026-03-${String(k + 1).padStart(2, '0')};${variaveis.map((_v, j) => String(j + k)).join(';')}`,
    ).join('\n');
    const { r, consultas } = await consultasDe(amb, () =>
      importar(amb, 'tudo', id, Buffer.from(`${cab}\n${corpo}\n`)),
    );
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json<Documentos.ResultadoImportacao>()).toMatchObject({ importados: 30, erros: [] });
    const insercoes = consultas.filter((q) => /insert\s+into\s+`?doc_indicator_data_values/i.test(q));
    const leiturasDeVariaveis = consultas.filter((q) => /from\s+`?doc_indicator_variables/i.test(q));
    // Correção das correções: cada linha confere a assinatura das variáveis
    // (uma linha só: contagem, maior id e MD5) e só relê o mapa quando ela
    // muda — aqui, a leitura da rota e a da primeira linha.
    const assinaturas = leiturasDeVariaveis.filter((q) => /md5\(group_concat/i.test(q));
    const mapas = leiturasDeVariaveis.filter((q) => !/md5\(group_concat/i.test(q));
    // Antes: 20 INSERTs e 1 SELECT das variáveis por linha (600 + 30).
    expect(insercoes).toHaveLength(30);
    expect(assinaturas).toHaveLength(30);
    expect(mapas.length).toBeLessThanOrEqual(2);
    const [v] = linhas<{ n: number }>(
      await db().execute(sql`SELECT COUNT(*) AS n FROM doc_indicator_data_values dv
                              JOIN doc_indicator_data d ON d.id = dv.data_id WHERE d.indicator_id = ${id}`),
    );
    expect(Number(v!.n)).toBe(600);
  });

  it('fid1-02: arquivo escolhido de 0 byte → "Arquivo vazio..."; nenhum arquivo → "Selecione..."', async () => {
    const id = await criarIndicador(amb, { nome: `${P}Vazio`, formula: '', variaveis: [] });
    const vazio = await importar(amb, 'tudo', id, Buffer.alloc(0), 'vazio.csv');
    expect(vazio.statusCode).toBe(422);
    expect(vazio.json<{ erros: string[] }>().erros).toEqual([M.csvVazio]);
    const nenhum = await importar(amb, 'tudo', id, Buffer.alloc(0), '');
    expect(nenhum.statusCode).toBe(422);
    expect(nenhum.json<{ erros: string[] }>().erros).toEqual([M.selecioneCsv]);
  });

  it('fid1-03: as datas que o PHP grava certas entram; as que ele manda ao banco errado, não', async () => {
    const id = await criarIndicador(amb, { nome: `${P}Datas`, formula: '', variaveis: [] });
    const r = await importar(
      amb,
      'tudo',
      id,
      Buffer.from(
        'data;valor\n2026-1-5;1\n05-01-2026;2\n2026/01/07;3\n1/8/2026;4\n2026-02-30;5\n31/12/2026;6\n20260112;7\n2026-01-11 10:00;8\n',
      ),
    );
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json<Documentos.ResultadoImportacao>()).toEqual({
      importados: 5,
      total: 8,
      erros: [M.linhaDataInvalida(3), M.linhaDataInvalida(5), M.linhaDataInvalida(6)],
      interrompida: null,
    });
    const gravadas = linhas<{ d: string; v: string }>(
      await db().execute(sql`SELECT DATE_FORMAT(reference_date, '%Y-%m-%d') AS d, value AS v
                              FROM doc_indicator_data WHERE indicator_id = ${id} ORDER BY reference_date`),
    );
    expect(gravadas.map((g) => [g.d, Number(g.v)])).toEqual([
      ['2026-01-05', 1],
      ['2026-01-07', 3],
      ['2026-01-11', 8],
      ['2026-01-12', 7],
      ['2026-12-31', 6],
    ]);
  });
});

// ---------------------------------------------------------------------------
// seg1-02, carga1-02 e carga1-01: observações, série e exportação
// ---------------------------------------------------------------------------

describe('observações, série e exportação', () => {
  let grande = 0;

  beforeAll(async () => {
    grande = await criarIndicador(amb, { nome: `${P}Observações longas` });
    await semear(grande, 300, 60_000);
  }, 60_000);

  it('seg1-02: observação acima da coluna TEXT é recusada com mensagem; no limite, grava', async () => {
    const url = `${DOC}/indicadores/${grande}/lancamentos`;
    const lancar = (data: string, observacoes: string) =>
      pedir(amb, 'tudo', 'POST', url, {
        json: { data, observacoes, valoresVariaveis: { num: '1', den: '2' } },
      });
    for (const longa of ['x'.repeat(65_536), 'ç'.repeat(32_768)]) {
      const r = await lancar('2027-01-01', longa);
      expect(r.statusCode, r.body.slice(0, 200)).toBe(422);
      expect(r.json<{ erros: string[] }>().erros).toEqual([
        M.campoLongoBytes('Observações', D.LIMITES_INDICADOR.textoBytes),
      ]);
    }
    const ok = await lancar('2027-01-01', 'x'.repeat(65_535));
    expect(ok.statusCode, ok.body).toBe(200);
  });

  it('seg1-02: visualização e série sem ler as observações; respostas pequenas', async () => {
    const { r: v, consultas: cv } = await consultasDe(amb, () =>
      pedir(amb, 'tudo', 'GET', `${DOC}/indicadores/${grande}`),
    );
    expect(v.statusCode).toBe(200);
    expect(cv.filter((q) => /observations/i.test(q))).toEqual([]);
    // Antes: 200 lançamentos × 60 KB de observações na resposta (12 MB).
    expect(v.body.length).toBeLessThan(200_000);
    const corpo = v.json<Documentos.DetalheIndicador>();
    expect(corpo.lancamentos).toHaveLength(200);
    expect(Object.hasOwn(corpo.lancamentos[0]!, 'observacoes')).toBe(false);
    expect(corpo.analise.estatisticas.contagem).toBeGreaterThan(0);

    const { r: s, consultas: cs } = await consultasDe(amb, () =>
      pedir(amb, 'tudo', 'GET', `${DOC}/indicadores/${grande}/serie`),
    );
    expect(s.statusCode).toBe(200);
    expect(cs.filter((q) => /observations/i.test(q))).toEqual([]);
    expect(s.body.length).toBeLessThan(100_000);
    expect(s.json<Documentos.SerieIndicadorResposta>().pontos.length).toBe(301);
  });

  it('carga1-01: exportação JSON e CSV em lotes de 200 lançamentos, o mesmo conteúdo', async () => {
    const { r: json, consultas } = await consultasDe(amb, () =>
      pedir(amb, 'tudo', 'GET', `${DOC}/indicadores/${grande}/exportar`),
    );
    expect(json.statusCode, json.body.slice(0, 300)).toBe(200);
    // Os lotes: os SELECT das observações com o nome de quem lançou (a estimativa
    // de tamanho também lê observations, mas sem o JOIN de users).
    const lotes = consultas.filter(
      (q) =>
        /observations/i.test(q) &&
        /from\s+`?doc_indicator_data`?/i.test(q) &&
        /left join\s+`?users`?/i.test(q),
    );
    // Antes: uma leitura só, com LIMIT 10000, e o corpo inteiro montado na memória.
    expect(lotes.length).toBeGreaterThanOrEqual(2);
    for (const q of lotes) expect(q).toMatch(/limit \?/i);
    const corpo = D.ExportacaoIndicadorJson.parse(json.json());
    expect(corpo.lancamentos).toHaveLength(301);
    expect(corpo.lancamentos[0]!.data).toBe('2027-01-01');
    expect(corpo.lancamentos[1]!.observacoes).toHaveLength(60_000);
    expect(corpo.lancamentos.map((l) => l.data)).toEqual(
      [...corpo.lancamentos.map((l) => l.data)].sort().reverse(),
    );
    expect(corpo.analise.estatisticas.contagem).toBe(301);

    const csv = await pedir(amb, 'tudo', 'GET', `${DOC}/indicadores/${grande}/exportar?formato=csv`, {
      headers: { 'sec-fetch-dest': 'document' },
    });
    expect(csv.statusCode).toBe(200);
    const linhasCsv = csv.body.split('\n').filter((l) => l !== '');
    expect(linhasCsv).toHaveLength(302); // cabeçalho + 301
    expect(linhasCsv[0]).toBe(
      '\uFEFFData;"Valor Calculado";"Quedas (eventos)";"Pacientes-dia (pacientes)";Observações',
    );
  });

  it('carga1-01: acima do teto de bytes — JSON 413, CSV volta à visualização com o aviso; abaixo, exporta', async () => {
    const json = await pedir(ambExportacao, 'tudo', 'GET', `${DOC}/indicadores/${grande}/exportar`);
    expect(json.statusCode).toBe(413);
    expect(json.json()).toEqual({ erro: 'grande', mensagem: M.exportacaoGrande });
    const csv = await pedir(
      ambExportacao,
      'tudo',
      'GET',
      `${DOC}/indicadores/${grande}/exportar?formato=csv`,
      {
        headers: { 'sec-fetch-dest': 'document' },
      },
    );
    expect(csv.statusCode).toBe(303);
    expect(csv.headers.location).toBe(`/app/documentos/indicadores/${grande}?aviso=exportacao-grande`);
    expect(D.AVISOS_POR_CODIGO['exportacao-grande']).toBe(M.exportacaoGrande);
    const pequeno = await criarIndicador(ambExportacao, { nome: `${P}Pequeno` });
    await semear(pequeno, 3);
    const ok = await pedir(ambExportacao, 'tudo', 'GET', `${DOC}/indicadores/${pequeno}/exportar`);
    expect(ok.statusCode).toBe(200);
    expect(D.ExportacaoIndicadorJson.parse(ok.json()).lancamentos).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// seg1-03: planos de ação
// ---------------------------------------------------------------------------

describe('planos de ação', () => {
  it('seg1-03: a lista corta a descrição no banco; descrição acima da coluna é recusada', async () => {
    const id = await criarIndicador(amb, { nome: `${P}Planos` });
    await db().execute(
      sql.raw(`INSERT INTO doc_indicator_actions (indicator_id, title, description, status)
               SELECT ${id}, CONCAT('${P}Ação ', s), CONCAT('ç', REPEAT('y', 65000)), 'pending'
                 FROM (SELECT 0 s UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
                       UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) q`),
    );
    const { r, consultas } = await consultasDe(amb, () =>
      pedir(amb, 'tudo', 'GET', `${DOC}/planos-de-acao?indicador=${id}`),
    );
    expect(r.statusCode).toBe(200);
    const lista = consultas.find((q) => /from\s+`?doc_indicator_actions/i.test(q) && /`title`/.test(q))!;
    // Antes: a coluna inteira (65 KB × até 1 001 ações) para mostrar 80 caracteres.
    expect(lista).toMatch(/left\(`doc_indicator_actions`\.`description`, \?\)/i);
    expect(r.body.length).toBeLessThan(50_000);
    const corpo = r.json<Documentos.ListaPlanosResposta>();
    expect(corpo.itens).toHaveLength(10);
    expect(corpo.itens[0]!.descricao).toBe(`ç${'y'.repeat(79)}`);
    expect(corpo.setorEmFocoId).toBe(0);

    const longa = await pedir(amb, 'tudo', 'POST', `${DOC}/planos-de-acao`, {
      json: {
        indicadorId: String(id),
        titulo: `${P}Ação longa`,
        descricao: 'y'.repeat(65_536),
        causaRaiz: 'z'.repeat(65_536),
      },
    });
    expect(longa.statusCode).toBe(422);
    expect(longa.json<{ erros: string[] }>().erros).toEqual([
      M.campoLongoBytes('Descrição', D.LIMITES_INDICADOR.textoBytes),
      M.campoLongoBytes('Causa raiz', D.LIMITES_INDICADOR.textoBytes),
    ]);
  });
});

// ---------------------------------------------------------------------------
// carga1-03: teto de pontos da lista
// ---------------------------------------------------------------------------

describe('lista de indicadores', () => {
  it('carga1-03: acima do teto do pedido, as séries mais longas são cortadas; a contagem é a de verdade', async () => {
    const grandes: number[] = [];
    for (const k of [1, 2, 3]) {
      const id = await criarIndicador(ambLista, { nome: `${P}Lista ${k}`, setorId: String(setor2) }, 'lista');
      await semear(id, 900);
      grandes.push(id);
    }
    const pequeno = await criarIndicador(ambLista, { nome: `${P}Lista 4`, setorId: String(setor2) }, 'lista');
    await semear(pequeno, 10);
    // Só os indicadores deste teste (o banco da suíte tem os de outros arquivos).
    const r = await pedir(
      ambLista,
      'lista',
      'GET',
      `${DOC}/indicadores?busca=${encodeURIComponent(`${P}Lista`)}`,
    );
    expect(r.statusCode, r.body).toBe(200);
    const corpo = r.json<Documentos.ListaIndicadoresResposta>();
    // teto 1 000: o pequeno (10) inteiro e os três grandes com 330 cada
    expect(corpo.limiteDasSeries).toBe(330);
    const itens = corpo.grupos.flatMap((g) => g.itens);
    expect(itens.map((i) => [i.nome, i.lancamentos])).toEqual([
      [`${P}Lista 1`, 900],
      [`${P}Lista 2`, 900],
      [`${P}Lista 3`, 900],
      [`${P}Lista 4`, 10],
    ]);
    // a tendência sobre os 330 mais recentes; o último valor e a sparkline, os de verdade
    const serie = Array.from({ length: 330 }, (_, k) => 330 - k);
    const t = D.tendencia(serie);
    expect(itens[0]!.tendencia).toEqual({ direcao: t.direcao, variacaoPct: t.variacaoPct });
    expect(itens[0]!.ultimoValor).toBe(1);
    expect(itens[0]!.ultimaData).toBe('2026-12-01');
    // Sem cortar (o teto padrão), nada muda.
    await entrarEm(amb, 'lista');
    const semCorte = (
      await pedir(amb, 'lista', 'GET', `${DOC}/indicadores`)
    ).json<Documentos.ListaIndicadoresResposta>();
    expect(semCorte.limiteDasSeries).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// carga1-05: a rotina de vencimento
// ---------------------------------------------------------------------------

describe('rotina de vencimento', () => {
  it('carga1-05: os "já avisados" lidos uma vez por execução, não um LIKE por par', async () => {
    const hoje = new Date();
    const em3 = new Date(hoje.getTime() + 3 * 86_400_000).toISOString().slice(0, 10);
    const docs: number[] = [];
    for (let k = 0; k < 5; k++) {
      docs.push(await criarDocumento(db(), { titulo: `${P}Vencendo ${k}`, validade: em3, setor: setor1 }));
    }
    for (let k = 0; k < 3; k++) await pessoa(`gestor${k}`, ['documents.approve'], [setor1]);
    const executar = () =>
      executarVencimentos(amb.deps.banco, amb.deps.config, { simular: false, linha: () => {} });
    const { r: primeira, consultas } = await consultasDe(amb, executar);
    // Os "já avisados" (o LIKE do marcador); a busca do começo da janela pela
    // chave primária (carga2-04, revisão 2) é contada à parte.
    const naNotificacao = consultas.filter(
      (q) => /from\s+`?notifications`?/i.test(q) && /select/i.test(q) && !/\bas dentro\b/i.test(q),
    );
    // Antes: um SELECT por par documento × gestor (5 × 3 só destes, mais os do banco).
    expect(naNotificacao.length).toBeLessThanOrEqual(2);
    expect(primeira.contagens.notificacoes).toBeGreaterThanOrEqual(15);
    const meus = async () =>
      Number(
        linhas<{ n: number }>(
          await db().execute(sql`SELECT COUNT(*) AS n FROM notifications
                                  WHERE type = 'document_expiring' AND title LIKE ${`%${P}Vencendo%`}`),
        )[0]!.n,
      );
    const depoisDaPrimeira = await meus();
    expect(depoisDaPrimeira).toBeGreaterThanOrEqual(15);
    // A segunda execução não avisa de novo (o dedupe continua o mesmo).
    await executar();
    expect(await meus()).toBe(depoisDaPrimeira);
    // E o conjunto é o mesmo de jaAvisado, par a par (marcador no fim, `_` não é curinga, outro tipo e outra pessoa não contam).
    const g = ids.gestor0!;
    await db()
      .execute(sql`INSERT INTO notifications (user_id, module, type, title, message, created_at) VALUES
      (${g}, 'documentos', 'document_expiring', ${`${P}t`}, ${`${P} fim [doc_id=900001]`}, NOW()),
      (${g}, 'documentos', 'document_expiring', ${`${P}t`}, ${`${P} [doc_id=900002] no meio`}, NOW()),
      (${g}, 'documentos', 'document_expiring', ${`${P}t`}, ${`${P} [doc_id=0900003]`}, NOW()),
      (${g}, 'documentos', 'document_expired', ${`${P}t`}, ${`${P} [doc_id=900004]`}, NOW()),
      (${g}, 'documentos', 'document_expiring', ${`${P}t`}, ${`${P} velho [doc_id=900005]`}, NOW() - INTERVAL 2 DAY),
      (${g}, 'documentos', 'document_expiring', ${`${P}t`}, ${`${P} [docXid=900006]`}, NOW())`);
    const conjunto = await avisadosNaJanela(db(), [g, ids.gestor1!], 'document_expiring', 1);
    for (const doc of [900001, 900002, 900003, 900004, 900005, 900006, docs[0]!]) {
      for (const u of [g, ids.gestor1!]) {
        expect(conjunto.has(`${u}:${doc}`), `${u}:${doc}`).toBe(
          await jaAvisado(db(), u, 'document_expiring', doc, 1),
        );
      }
    }
    expect(conjunto.has(`${g}:900001`)).toBe(true);
    expect(conjunto.has(`${g}:900002`)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// seg1-04 e web1-02
// ---------------------------------------------------------------------------

describe('CSV da parte 1 e setor em foco', () => {
  it('seg1-04: o CSV dos documentos neutraliza fórmula nos campos de texto livre (PD16 corrigido no app)', async () => {
    const id = await criarDocumento(db(), {
      titulo: `=${P}HIPERLINK`,
      codigo: '+SUM(2+3)',
      responsavel: '@SUM(1+1)',
      setor: setor1,
    });
    documentosSoltos.push(id);
    const r = await pedir(amb, 'tudo', 'GET', `${DOC}/controlados/csv?busca=${encodeURIComponent(P)}`, {
      headers: { 'sec-fetch-dest': 'document' },
    });
    expect(r.statusCode).toBe(200);
    const linha = r.body.split('\n').find((l) => l.includes('HIPERLINK'))!;
    expect(linha.startsWith(`'+SUM(2+3);'=${P}HIPERLINK;`)).toBe(true);
    expect(linha).toContain(";'@SUM(1+1);");
  });

  it('web1-02: o painel diz o setor em foco que aplicou', async () => {
    const r = await pedir(amb, 'tudo', 'GET', `${DOC}/painel`);
    expect(r.statusCode).toBe(200);
    expect(r.json<Documentos.PainelResposta>().setorEmFocoId).toBe(0);
  });
});
