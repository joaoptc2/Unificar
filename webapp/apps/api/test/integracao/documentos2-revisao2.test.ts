/**
 * Revisão 2 da parte 2 dos Documentos (docs/porte-documentos-parte2.md,
 * §18), pela pilha da API, cada achado com o teste que falhava antes da
 * correção:
 *  - seg2-01: os CSV (indicador e parte 1) lidos por um leitor RFC 4180 não
 *    abrem célula nova com fórmula a partir de `\"` no texto;
 *  - seg2-02: a importação trava e relê o indicador a cada linha (XI20): se
 *    ele sai do escopo ou é removido no meio, ela para ('indicador');
 *  - carga2-01: a estimativa da exportação sem tabela temporária em disco, e
 *    só depois da vaga;
 *  - carga2-02: quem lê devagar perde a vaga no teto de tempo; o CSV da
 *    parte 1 tem as vagas dele;
 *  - carga2-03: a estimativa conta o escape e a saída tem o teto de bytes;
 *  - carga2-04: os "já avisados" pela chave primária, sem varrer as
 *    notificações antigas de quem recebe;
 *  - carga2-05: lista e série com teto de consultas por pessoa;
 *  - fid2-02..05: XI17 (atrasada), XI9 (filtros só do escopo), XI2 (tetos
 *    de 500 e 1 000) e XI28 (tipo e prazo da ação), que não tinham teste;
 *  - web2-01: o link do CSV sem sessão, sem vaga ou sem permissão volta a
 *    uma tela (303), em vez do JSON na aba.
 * Dados fictícios; e-mails @example.com.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Db } from '@unificar/db';
import { Documentos } from '@unificar/shared';
import { tamanhoDaExportacao } from '../../src/modulos/documentos/indicadores/consultas';
import { avisadosNaJanela, jaAvisado } from '../../src/modulos/documentos/indicadores/vencimentos';
import { hojeSaoPaulo } from '../../src/nucleo/datas';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  consultarDocumentosPhp,
  criarDocumento,
  criarSetor,
  limparDocumentos,
  vincular,
} from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';

const D = Documentos;
const M = D.MENSAGENS_INDICADORES;
const P = 'tdoc2rv2_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const CHAVES = [
  'dashboard.view', 'indicators.view', 'indicators.create', 'indicators.edit', 'indicators.delete',
  'indicators.record', 'indicators.export', 'indicators.import', 'actions.view', 'actions.create', 'actions.edit',
  'documents.view', 'documents.export',
]; // prettier-ignore
const NAVEGACAO = { 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate' };
const FORMULA = /^[=+\-@]/;

let amb: AmbienteTeste;
/** carga2-02: teto de tempo curto e sem fila. */
let ambTempo: AmbienteTeste;
/** carga2-03: teto de bytes de 64 KB. */
let ambTeto: AmbienteTeste;
/** carga2-05: uma consulta por pessoa. */
let ambLista: AmbienteTeste;
let hash: string;
let setor1 = 0;
let setor2 = 0;
let moduloTinhaLinha = false;
const ids: Record<string, number> = {};
const sessoes = new Map<AmbienteTeste, Record<string, Sessao>>();
const documentosSoltos: number[] = [];
const db = () => amb.deps.banco.db;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

async function contar(consulta: ReturnType<typeof sql>): Promise<number> {
  return Number(linhas<{ n: number | string }>(await db().execute(consulta))[0]!.n);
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

const sessao = (a: AmbienteTeste, quem: string) => sessoes.get(a)![quem]!;

async function pedir(
  a: AmbienteTeste,
  quem: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  extra: { json?: unknown; payload?: Buffer; headers?: Record<string, string> } = {},
) {
  const base = comSessao(sessao(a, quem));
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

function importar(a: AmbienteTeste, quem: string, id: number, bytes: Buffer) {
  const m = multipart({}, { arquivo: { nome: 'dados.csv', tipo: 'text/csv', bytes } });
  return pedir(a, quem, 'POST', `${DOC}/indicadores/${id}/importacao`, {
    payload: m.payload,
    headers: m.headers,
  });
}

/** As consultas que o pool manda ao servidor enquanto `f` roda (como na revisão 1). */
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

async function criarIndicador(a: AmbienteTeste, extra: Partial<Documentos.CamposIndicador> = {}) {
  const r = await pedir(a, 'tudo', 'POST', `${DOC}/indicadores`, { json: camposBase(extra) });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<Documentos.GravacaoIndicadorResposta>().id;
}

/** Um indicador direto no banco (fora do escopo de 'tudo'), como o legado grava. */
async function indicadorNoBanco(
  nome: string,
  setor: number,
  extra: { categoria?: string; acreditacao?: string } = {},
) {
  const [r] = (await db().execute(
    sql`INSERT INTO doc_indicators (hospital_id, name, sector_id, category, accreditation)
        VALUES (1, ${nome}, ${setor}, ${extra.categoria ?? null}, ${extra.acreditacao ?? null})`,
  )) as unknown as [{ insertId: number }];
  return r.insertId;
}

/** Os números 0..9999 (para semear em lote). */
const DIGITO =
  '(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
const SEQ = `(SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 AS s FROM ${DIGITO} a, ${DIGITO} b, ${DIGITO} c, ${DIGITO} d)`;

/** `n` lançamentos diários até 2026-12-01, com observações de `obs` caracteres de `letra`. */
async function semear(id: number, n: number, obs = 0, letra = "'x'") {
  await db().execute(
    sql.raw(`INSERT INTO doc_indicator_data (indicator_id, reference_date, value, observations)
             SELECT ${id}, DATE_SUB('2026-12-01', INTERVAL s DAY), s + 1, ${obs > 0 ? `REPEAT(${letra}, ${obs})` : 'NULL'}
               FROM ${SEQ} q WHERE s < ${n}`),
  );
  await db().execute(
    sql.raw(`INSERT INTO doc_indicator_data_values (data_id, variable_id, value)
             SELECT dd.id, v.id, IF(v.code = 'num', DATEDIFF('2026-12-01', dd.reference_date), 100)
               FROM doc_indicator_data dd JOIN doc_indicator_variables v ON v.indicator_id = dd.indicator_id
              WHERE dd.indicator_id = ${id}`),
  );
}

/** As linhas de um CSV pelo leitor RFC 4180 do PHP (fgetcsv com escape vazio). */
function lerRfc4180(corpo: string): (string | null)[][] {
  const [lido] = consultarDocumentosPhp<(string | null)[][]>([
    { tipo: 'lerCsvRfc4180', base64: Buffer.from(corpo, 'utf8').toString('base64') },
  ]);
  return lido!;
}

function dia(deslocamento: number): string {
  const d = new Date(`${hojeSaoPaulo()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deslocamento);
  return d.toISOString().slice(0, 10);
}

/** Pedido HTTP de verdade (socket), lendo tudo o que vier até o fim ou o corte. */
function baixar(porta: number, caminho: string, s: Sessao) {
  return new Promise<{ status: number; bytes: Buffer; completo: boolean }>((ok, falha) => {
    const partes: Buffer[] = [];
    const pedido = http.get(
      { host: '127.0.0.1', port: porta, path: caminho, headers: { cookie: `unificar_sessao=${s.cookie}` } },
      (res) => {
        let completo = false;
        res.on('data', (p: Buffer) => partes.push(p));
        res.on('end', () => (completo = true));
        res.on('error', () => {});
        res.on('close', () => ok({ status: res.statusCode ?? 0, bytes: Buffer.concat(partes), completo }));
      },
    );
    pedido.on('error', falha);
  });
}

/** Pede e lê só o primeiro pedaço da resposta (quem lê devagar). */
function abrirDevagar(porta: number, caminho: string, s: Sessao) {
  return new Promise<{ pedido: http.ClientRequest; status: number }>((ok, falha) => {
    const pedido = http.get(
      { host: '127.0.0.1', port: porta, path: caminho, headers: { cookie: `unificar_sessao=${s.cookie}` } },
      (res) => {
        res.on('error', () => {});
        res.once('data', () => {
          res.pause();
          ok({ pedido, status: res.statusCode ?? 0 });
        });
      },
    );
    pedido.on('error', () => {});
    pedido.once('error', falha);
  });
}

beforeAll(async () => {
  amb = await montarAmbiente();
  ambTempo = await montarAmbiente({
    extra: {
      DOCUMENTOS_EXPORTACAO_TEMPO_MS: '1500',
      DOCUMENTOS_CSV_FILA: '0',
      DOCUMENTOS_CSV_SIMULTANEOS: '2',
    },
  });
  ambTeto = await montarAmbiente({ extra: { DOCUMENTOS_EXPORTACAO_MAX_BYTES: '65536' } });
  ambLista = await montarAmbiente({ extra: { DOCUMENTOS_LISTA_POR_PESSOA: '1' } });
  await limparFixtures(db(), P);
  await limparDocumentos(db(), P);
  moduloTinhaLinha = (await contar(sql`SELECT COUNT(*) AS n FROM modules WHERE slug = 'documentos'`)) > 0;
  await definirModuloAtivo(db(), 'documentos', true);
  hash = await gerarHashSenha(SENHA);
  setor1 = await criarSetor(db(), `${P}Enfermagem`, { codigo: 'ENF' });
  setor2 = await criarSetor(db(), `${P}Farmácia`, { codigo: 'FAR' });
  await pessoa('tudo', CHAVES, [setor1]);
  await pessoa('outro', CHAVES, [setor1]);
  await pessoa('terceiro', CHAVES, [setor1]);
  await pessoa('semexport', ['indicators.view'], [setor1]);
  for (const nome of ['tudo', 'outro', 'semexport']) await entrarEm(amb, nome);
  for (const nome of ['tudo', 'outro', 'terceiro']) await entrarEm(ambTempo, nome);
  await entrarEm(ambTeto, 'tudo');
  for (const nome of ['tudo', 'outro']) await entrarEm(ambLista, nome);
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
  for (const id of documentosSoltos) await db().execute(sql`DELETE FROM doc_documents WHERE id = ${id}`);
  if (!moduloTinhaLinha) await db().execute(sql`DELETE FROM modules WHERE slug = 'documentos'`);
  await limparDocumentos(db(), P);
  await limparFixtures(db(), P);
  await ambLista?.encerrar();
  await ambTeto?.encerrar();
  await ambTempo?.encerrar();
  await amb?.encerrar();
}, 120_000);

// ---------------------------------------------------------------------------
// seg2-01: CSV lido por RFC 4180
// ---------------------------------------------------------------------------

describe('seg2-01: \\" no texto não abre célula com fórmula', () => {
  it('a exportação CSV do indicador: rótulo, unidade e observação voltam inteiros, sem célula de fórmula', async () => {
    const id = await criarIndicador(amb, {
      nome: `${P}Aspas`,
      formula: 'num / den * 100',
      variaveis: [
        { codigo: 'num', rotulo: 'r\\";=9+9;t', unidade: 'u\\";@SOMA(1)' },
        { codigo: 'den', rotulo: 'Pacientes', unidade: '' },
      ],
    });
    const obs = 'a\\";=1+1;b';
    const r = await pedir(amb, 'tudo', 'POST', `${DOC}/indicadores/${id}/lancamentos`, {
      json: { data: '2026-03-01', observacoes: obs, valoresVariaveis: { num: '1', den: '2' } },
    });
    expect(r.statusCode, r.body).toBe(200);
    const csv = await pedir(amb, 'tudo', 'GET', `${DOC}/indicadores/${id}/exportar?formato=csv`, {
      headers: NAVEGACAO,
    });
    expect(csv.statusCode).toBe(200);
    const lido = lerRfc4180(csv.body);
    // Antes: o `\"` fechava a célula no leitor RFC 4180 e `=9+9`, `@SOMA(1)` e `=1+1` viravam células.
    expect(lido).toEqual([
      ['Data', 'Valor Calculado', 'r\\";=9+9;t (u\\";@SOMA(1))', 'Pacientes', 'Observações'],
      ['01/03/2026', '50,00', '1,0000', '2,0000', obs],
    ]);
    for (const linha of lido) for (const celula of linha) expect(celula ?? '').not.toMatch(FORMULA);
  });

  it('o CSV dos documentos (parte 1): os seis campos de texto voltam inteiros, sem célula de fórmula', async () => {
    const setor = await criarSetor(db(), `${P}s\\";=5+5;v`);
    await vincular(db(), ids.tudo!, setor);
    const campos = {
      titulo: `${P}t\\";=1+1;x`,
      codigo: 'c\\";=2+2;y',
      categoria: 'k\\";+3+3;z',
      responsavel: 'r\\";-4+4;w',
      arquivo: 'a\\";@6+6;u.pdf',
    };
    const doc = await criarDocumento(db(), {
      titulo: campos.titulo,
      codigo: campos.codigo,
      categoria: campos.categoria,
      responsavel: campos.responsavel,
      setor,
      arquivo: { nome: campos.arquivo, salvo: 'x.pdf', tipo: 'pdf', mime: 'application/pdf', bytes: 10 },
    });
    documentosSoltos.push(doc);
    const r = await pedir(amb, 'tudo', 'GET', `${DOC}/controlados/csv?busca=${encodeURIComponent(`${P}t`)}`, {
      headers: NAVEGACAO,
    });
    expect(r.statusCode).toBe(200);
    const lido = lerRfc4180(r.body);
    const cabecalho = lido[0]!;
    const linha = lido.find((l) => l.includes(campos.titulo));
    expect(linha, 'a linha do documento, lida inteira').toBeDefined();
    expect(linha).toHaveLength(cabecalho.length);
    const celula = (nome: string) => linha![cabecalho.findIndex((c) => (c ?? '').endsWith(nome))];
    expect(celula('Código')).toBe(campos.codigo);
    expect(celula('Título')).toBe(campos.titulo);
    expect(celula('Categoria')).toBe(campos.categoria);
    expect(celula('Setor')).toBe(`${P}s\\";=5+5;v`);
    expect(celula('Responsável')).toBe(campos.responsavel);
    expect(celula('Arquivo')).toBe(campos.arquivo);
    for (const l of lido) for (const c of l) expect(c ?? '').not.toMatch(FORMULA);
  });
});

// ---------------------------------------------------------------------------
// seg2-02: XI20 a cada linha da importação
// ---------------------------------------------------------------------------

describe('seg2-02: a importação para quando o indicador sai do escopo ou é removido', () => {
  const LINHAS = 3000;
  const corpo = () => {
    const inicio = Date.UTC(2001, 0, 1);
    const l = Array.from({ length: LINHAS }, (_, k) => {
      const d = new Date(inicio + k * 86_400_000).toISOString().slice(0, 10);
      return `${d};${k + 1}`;
    });
    return Buffer.from(`data;valor\n${l.join('\n')}\n`);
  };
  const lancados = (id: number) =>
    contar(sql`SELECT COUNT(*) AS n FROM doc_indicator_data WHERE indicator_id = ${id}`);

  async function importarEMexer(nome: string, mexer: (id: number) => Promise<unknown>) {
    const id = await criarIndicador(amb, { nome: `${P}${nome}`, formula: '', variaveis: [] });
    const pedido = importar(amb, 'tudo', id, corpo());
    await vi.waitFor(async () => expect(await lancados(id)).toBeGreaterThanOrEqual(50), {
      timeout: 30_000,
      interval: 10,
    });
    await mexer(id);
    const r = await pedido;
    expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
    const res = r.json<Documentos.ResultadoImportacao>();
    // Antes: a importação seguia até a última linha, gravando num indicador removido ou de outro setor.
    expect(res.interrompida).toBe('indicador');
    expect(res.total).toBe(LINHAS);
    expect(res.importados).toBeGreaterThanOrEqual(50);
    expect(res.importados).toBeLessThan(LINHAS);
    expect(await lancados(id)).toBe(res.importados);
  }

  it('o setor do indicador muda para um fora do escopo de quem importa', async () => {
    await importarEMexer('Importa setor', (id) =>
      db().execute(sql`UPDATE doc_indicators SET sector_id = ${setor2} WHERE id = ${id}`),
    );
  }, 60_000);

  it('o indicador é removido direto no banco', async () => {
    await importarEMexer('Importa removido', (id) =>
      db().execute(sql`UPDATE doc_indicators SET deleted_at = NOW() WHERE id = ${id}`),
    );
  }, 60_000);

  it('o indicador é removido pela API, por outra pessoa', async () => {
    await importarEMexer('Importa API', async (id) => {
      const r = await pedir(amb, 'outro', 'DELETE', `${DOC}/indicadores/${id}`);
      expect(r.statusCode, r.body).toBe(200);
    });
  }, 60_000);
});

// ---------------------------------------------------------------------------
// carga2-01, carga2-02, carga2-03: a exportação
// ---------------------------------------------------------------------------

describe('exportação', () => {
  async function discoTemporario(tx: Db): Promise<number> {
    const [l] = linhas<{ Value: string }>(
      await tx.execute(sql`SHOW SESSION STATUS LIKE 'Created_tmp_disk_tables'`),
    );
    return Number(l!.Value);
  }

  it('carga2-01: a estimativa conta os `limite` mais recentes sem tabela temporária em disco', async () => {
    const id = await criarIndicador(amb, { nome: `${P}Estimativa` });
    await semear(id, 50, 1000);
    // Um removido entre os recentes não conta.
    await db().execute(
      sql`UPDATE doc_indicator_data SET deleted_at = NOW() WHERE indicator_id = ${id} AND reference_date = '2026-11-30'`,
    );
    await db().transaction(async (tx) => {
      const t = tx as unknown as Db;
      const antes = await discoTemporario(t);
      const vinte = await tamanhoDaExportacao(t, id, 20);
      const todos = await tamanhoDaExportacao(t, id, 10_000);
      // Antes: a tabela derivada levava as observações (TEXT) a uma tabela temporária em disco, duas por estimativa.
      expect((await discoTemporario(t)) - antes).toBe(0);
      expect(vinte).toEqual({ lancamentos: 20, bytesObservacoes: 20_000, valores: 40 });
      expect(todos).toEqual({ lancamentos: 49, bytesObservacoes: 49_000, valores: 98 });
    });
    const vazio = await criarIndicador(amb, { nome: `${P}Estimativa vazia` });
    expect(await tamanhoDaExportacao(db(), vazio, 20)).toEqual({
      lancamentos: 0,
      bytesObservacoes: 0,
      valores: 0,
    });
  });

  it('carga2-01 / web2-01: sem vaga, nada é estimado; a navegação volta à visualização com o aviso', async () => {
    const id = await criarIndicador(amb, { nome: `${P}Sem vaga` });
    await semear(id, 5, 100);
    const ocupada = amb.app.cargaDocumentos.csvPorPessoa.tentar(`pessoa:${ids.tudo}`);
    expect(ocupada).not.toBeNull();
    try {
      const { r: json, consultas } = await consultasDe(amb, () =>
        pedir(amb, 'tudo', 'GET', `${DOC}/indicadores/${id}/exportar`, {
          headers: { 'sec-fetch-dest': 'empty' },
        }),
      );
      expect(json.statusCode).toBe(429);
      expect(json.json()).toMatchObject({
        erro: 'ocupado',
        mensagem: D.MENSAGENS_DOCUMENTOS.exportacoesDemais,
      });
      // Antes: a soma dos tamanhos das observações rodava antes da vaga (uma pessoa prendia o banco).
      expect(consultas.filter((q) => /length\(\s*`?observations/i.test(q))).toEqual([]);
      const nav = await pedir(amb, 'tudo', 'GET', `${DOC}/indicadores/${id}/exportar?formato=csv`, {
        headers: NAVEGACAO,
      });
      // Antes (web2-01): o JSON 429 aparecia na aba.
      expect(nav.statusCode).toBe(303);
      expect(nav.headers.location).toBe(`/app/documentos/indicadores/${id}?aviso=exportacoes-demais`);
      expect(D.AVISOS_POR_CODIGO['exportacoes-demais']).toBe(D.MENSAGENS_DOCUMENTOS.exportacoesDemais);
    } finally {
      ocupada?.();
    }
    const ok = await pedir(amb, 'tudo', 'GET', `${DOC}/indicadores/${id}/exportar?formato=csv`, {
      headers: NAVEGACAO,
    });
    expect(ok.statusCode).toBe(200);
  });

  it('carga2-02: quem lê devagar perde a vaga no teto de tempo; o CSV da parte 1 tem as vagas dele', async () => {
    const grande = await criarIndicador(ambTempo, { nome: `${P}Devagar` });
    await semear(grande, 300, 60_000);
    const pequeno = await criarIndicador(ambTempo, { nome: `${P}Pequeno` });
    await semear(pequeno, 3);
    await ambTempo.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = ambTempo.app.server.address() as AddressInfo;
    const abertos: http.ClientRequest[] = [];
    try {
      // duas pessoas pedem a exportação grande e leem só o começo: as duas vagas do processo
      for (const quem of ['tudo', 'outro']) {
        const { pedido, status } = await abrirDevagar(
          port,
          `${DOC}/indicadores/${grande}/exportar`,
          sessao(ambTempo, quem),
        );
        abertos.push(pedido);
        expect(status).toBe(200);
      }
      // a terceira pessoa: o CSV da parte 1 passa (antes: as mesmas vagas, 503) ...
      const parte1 = await pedir(ambTempo, 'terceiro', 'GET', `${DOC}/controlados/csv`, {
        headers: NAVEGACAO,
      });
      expect(parte1.statusCode).toBe(200);
      // ... e a exportação de indicador espera a vez
      const lotado = await pedir(ambTempo, 'terceiro', 'GET', `${DOC}/indicadores/${pequeno}/exportar`);
      expect(lotado.statusCode).toBe(503);
      // Antes: quem lia devagar segurava a vaga sem prazo. Agora o teto de tempo (1,5 s) corta.
      await vi.waitFor(
        async () => {
          const r = await pedir(ambTempo, 'terceiro', 'GET', `${DOC}/indicadores/${pequeno}/exportar`);
          expect(r.statusCode).toBe(200);
        },
        { timeout: 8000, interval: 250 },
      );
    } finally {
      for (const p of abertos) p.destroy();
    }
  }, 60_000);

  it('carga2-03: observações cheias de aspas passam do teto pela estimativa (JSON 413, CSV volta com aviso)', async () => {
    const id = await criarIndicador(ambTeto, { nome: `${P}Só aspas` });
    await semear(id, 1, 40_000, `'"'`);
    const json = await pedir(ambTeto, 'tudo', 'GET', `${DOC}/indicadores/${id}/exportar`);
    // Antes: 40 KB contados como 40 KB; o JSON saía com 80 KB, acima do teto de 64 KB.
    expect(json.statusCode, json.body.slice(0, 100)).toBe(413);
    expect(json.json()).toEqual({ erro: 'grande', mensagem: M.exportacaoGrande });
    const csv = await pedir(ambTeto, 'tudo', 'GET', `${DOC}/indicadores/${id}/exportar?formato=csv`, {
      headers: NAVEGACAO,
    });
    expect(csv.statusCode).toBe(303);
    expect(csv.headers.location).toBe(`/app/documentos/indicadores/${id}?aviso=exportacao-grande`);
  });

  it('carga2-03: o que a estimativa não cobre (caracteres de controle) é cortado na saída, no teto', async () => {
    const id = await criarIndicador(ambTeto, { nome: `${P}Controle` });
    // 15 000 bytes no banco viram 90 000 no JSON (\u0001); a estimativa vê 30 000.
    await semear(id, 1, 15_000, 'CHAR(1 USING utf8mb4)');
    await ambTeto.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = ambTeto.app.server.address() as AddressInfo;
    const r = await baixar(port, `${DOC}/indicadores/${id}/exportar`, sessao(ambTeto, 'tudo'));
    expect(r.status).toBe(200);
    // Antes: a resposta inteira (≈ 90 KB) saía, acima do teto.
    expect(r.bytes.length).toBeLessThanOrEqual(65_536);
    expect(r.completo).toBe(false);
    expect((): unknown => JSON.parse(r.bytes.toString('utf8'))).toThrow();
    // Abaixo do teto, a mesma rota entrega inteiro.
    const pequeno = await criarIndicador(ambTeto, { nome: `${P}Controle pequeno` });
    await semear(pequeno, 1, 1000, 'CHAR(1 USING utf8mb4)');
    const ok = await baixar(port, `${DOC}/indicadores/${pequeno}/exportar`, sessao(ambTeto, 'tudo'));
    expect(ok.completo).toBe(true);
    const corpo = D.ExportacaoIndicadorJson.parse(JSON.parse(ok.bytes.toString('utf8')));
    expect(corpo.lancamentos[0]!.observacoes).toBe('\u0001'.repeat(1000));
  });
});

// ---------------------------------------------------------------------------
// web2-01: o link do CSV sem sessão e sem permissão
// ---------------------------------------------------------------------------

describe('web2-01: o link do CSV aberto pelo navegador', () => {
  it('sem sessão: a navegação vai à entrada com a volta para a visualização; o fetch recebe 401', async () => {
    const id = await criarIndicador(amb, { nome: `${P}Sem sessão` });
    const nav = await amb.app.inject({
      method: 'GET',
      url: `${DOC}/indicadores/${id}/exportar?formato=csv`,
      headers: NAVEGACAO,
    });
    // Antes: {"erro":"sessao",...} na aba.
    expect(nav.statusCode).toBe(303);
    expect(nav.headers.location).toBe(
      `/app/entrar?volta=${encodeURIComponent(`/documentos/indicadores/${id}`)}`,
    );
    const fetch = await amb.app.inject({
      method: 'GET',
      url: `${DOC}/indicadores/${id}/exportar?formato=csv`,
      headers: { 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors' },
    });
    expect(fetch.statusCode).toBe(401);
    // Um id fora do formato volta à lista.
    const torto = await amb.app.inject({
      method: 'GET',
      url: `${DOC}/indicadores/abc/exportar`,
      headers: NAVEGACAO,
    });
    expect(torto.statusCode).toBe(303);
    expect(torto.headers.location).toBe(`/app/entrar?volta=${encodeURIComponent('/documentos/indicadores')}`);
  });

  it('sem a permissão de exportar: a navegação volta à visualização com o aviso; o fetch recebe 403', async () => {
    const id = await criarIndicador(amb, { nome: `${P}Sem permissão` });
    const nav = await pedir(amb, 'semexport', 'GET', `${DOC}/indicadores/${id}/exportar?formato=csv`, {
      headers: NAVEGACAO,
    });
    expect(nav.statusCode).toBe(303);
    expect(nav.headers.location).toBe(`/app/documentos/indicadores/${id}?aviso=sem-permissao`);
    expect(nav.body).toBe('');
    expect(D.AVISOS_POR_CODIGO['sem-permissao']).toBe(D.MENSAGENS_DOCUMENTOS.semPermissao);
    const fetch = await pedir(amb, 'semexport', 'GET', `${DOC}/indicadores/${id}/exportar`, {
      headers: { 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors' },
    });
    expect(fetch.statusCode).toBe(403);
    expect(fetch.headers['content-type']).toMatch(/json/);
  });
});

// ---------------------------------------------------------------------------
// carga2-04: os "já avisados" pela chave primária
// ---------------------------------------------------------------------------

describe('carga2-04: rotina de vencimento', () => {
  it('os "já avisados" não varrem as notificações antigas de quem recebe', async () => {
    await pessoa('gestorA', ['documents.approve'], [setor1]);
    await pessoa('gestorB', ['documents.approve'], [setor1]);
    const [a, b] = [ids.gestorA!, ids.gestorB!];
    // 20 000 notificações antigas, não lidas, dos dois gestores (ids menores) ...
    await db().execute(
      sql.raw(`INSERT INTO notifications (user_id, module, type, title, message, created_at)
               SELECT IF(s % 2 = 0, ${a}, ${b}), 'documentos', 'document_expiring', '${P}antiga',
                      CONCAT('${P} [doc_id=', 800000 + s, ']'), NOW() - INTERVAL 30 DAY
                 FROM ${SEQ} q
               UNION ALL
               SELECT IF(s % 2 = 0, ${a}, ${b}), 'documentos', 'document_expiring', '${P}antiga',
                      CONCAT('${P} [doc_id=', 810000 + s, ']'), NOW() - INTERVAL 30 DAY
                 FROM ${SEQ} q`),
    );
    // ... e as da janela, depois
    await db()
      .execute(sql`INSERT INTO notifications (user_id, module, type, title, message, created_at) VALUES
      (${a}, 'documentos', 'document_expiring', ${`${P}recente`}, ${`${P} [doc_id=900101]`}, NOW()),
      (${b}, 'documentos', 'document_expiring', ${`${P}recente`}, ${`${P} [doc_id=900102]`}, NOW())`);
    await db().transaction(async (tx) => {
      const t = tx as unknown as Db;
      const leituras = async () =>
        linhas<{ Variable_name: string; Value: string }>(
          await t.execute(sql`SHOW SESSION STATUS LIKE 'Handler_read%'`),
        ).reduce((s, l) => s + Number(l.Value), 0);
      const vazio0 = await leituras();
      const vazio = (await leituras()) - vazio0; // o custo do próprio SHOW
      const antes = await leituras();
      const conjunto = await avisadosNaJanela(t, [a, b], 'document_expiring', 1);
      const lidas = (await leituras()) - antes - vazio;
      // Antes: o índice (user_id, read_at) trazia as 20 000 antigas para conferir a data.
      expect(lidas).toBeLessThan(5000);
      expect(conjunto.has(`${a}:900101`)).toBe(true);
      expect(conjunto.has(`${b}:900102`)).toBe(true);
      expect(conjunto.has(`${a}:800000`)).toBe(false);
      for (const [u, doc] of [
        [a, 900101],
        [b, 900102],
        [a, 800000],
        [b, 810001],
        [a, 900102],
      ] as const) {
        expect(conjunto.has(`${u}:${doc}`), `${u}:${doc}`).toBe(
          await jaAvisado(t, u, 'document_expiring', doc, 1),
        );
      }
    });
  }, 60_000);
});

// ---------------------------------------------------------------------------
// carga2-05: teto de consultas por pessoa
// ---------------------------------------------------------------------------

describe('carga2-05: lista e série com teto por pessoa', () => {
  it('acima do teto, 429; outra pessoa e o pedido seguinte passam', async () => {
    const id = await criarIndicador(ambLista, { nome: `${P}Série` });
    await semear(id, 200);
    const lista = () => pedir(ambLista, 'tudo', 'GET', `${DOC}/indicadores`);
    const serie = () => pedir(ambLista, 'tudo', 'GET', `${DOC}/indicadores/${id}/serie`);
    const [outro, ...meus] = await Promise.all([
      pedir(ambLista, 'outro', 'GET', `${DOC}/indicadores`),
      lista(),
      serie(),
      lista(),
      serie(),
      lista(),
      serie(),
    ]);
    const codigos = meus.map((r) => r.statusCode);
    // Antes: sem teto por pessoa, as seis rodavam juntas (e uma pessoa podia ocupar o pool).
    expect(codigos.filter((c) => c === 429).length).toBeGreaterThanOrEqual(1);
    expect(codigos.filter((c) => c === 200).length).toBeGreaterThanOrEqual(1);
    for (const r of meus.filter((x) => x.statusCode === 429)) {
      expect(r.json()).toEqual({ erro: 'ocupado', mensagem: M.consultasDemais });
      expect(r.headers['retry-after']).toBe('2');
    }
    expect(outro.statusCode).toBe(200);
    expect((await lista()).statusCode).toBe(200);
    expect((await serie()).statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// fid2-02..05: XI17, XI9, XI2 e XI28
// ---------------------------------------------------------------------------

describe('regras sem teste antes (fid2-02..05)', () => {
  it('fid2-02 (XI17): atrasada = prazo antes de hoje (São Paulo), não concluída; cartão e painel', async () => {
    const setor = await criarSetor(db(), `${P}Prazos`);
    await pessoa('prazos', ['dashboard.view', 'indicators.view', 'actions.view', 'actions.create'], [setor]);
    await entrarEm(amb, 'prazos');
    const ind = await indicadorNoBanco(`${P}Prazos`, setor);
    const painel = async () =>
      (await pedir(amb, 'prazos', 'GET', `${DOC}/painel`)).json<Documentos.PainelResposta>().planos.atrasados;
    const antes = await painel();
    for (const [titulo, prazo] of [
      ['ontem', dia(-1)],
      ['hoje', dia(0)],
      ['amanha', dia(1)],
    ] as const) {
      const r = await pedir(amb, 'prazos', 'POST', `${DOC}/planos-de-acao`, {
        json: { indicadorId: String(ind), titulo, prazo, tipo: 'corrective' },
      });
      expect(r.statusCode, r.body).toBe(200);
    }
    const l = (
      await pedir(amb, 'prazos', 'GET', `${DOC}/planos-de-acao?indicador=${ind}`)
    ).json<Documentos.ListaPlanosResposta>();
    const atrasada = Object.fromEntries(l.itens.map((x) => [x.titulo, x.atrasada]));
    expect(atrasada).toEqual({ ontem: true, hoje: false, amanha: false });
    expect(l.cartoes.atrasadas).toBe(1);
    expect(await painel()).toBe(antes + 1);
  });

  it('fid2-03 (XI9): categorias e acreditações só do escopo; o setor em foco não muda os filtros', async () => {
    const setorA = await criarSetor(db(), `${P}Escopo A`);
    const setorB = await criarSetor(db(), `${P}Escopo B`);
    await pessoa('restrito', ['indicators.view'], [setorA]);
    await pessoa('geral', ['indicators.view', 'sectors.view_all'], [setorA]);
    await entrarEm(amb, 'restrito');
    await entrarEm(amb, 'geral');
    await indicadorNoBanco(`${P}Ind A`, setorA, {
      categoria: `${P}CatA`,
      acreditacao: `${P}AcrA, ${P}AcrComum`,
    });
    await indicadorNoBanco(`${P}Ind B`, setorB, {
      categoria: `${P}CatB`,
      acreditacao: `${P}AcrB,${P}AcrComum`,
    });
    const filtros = async (quem: string) => {
      const r = await pedir(amb, quem, 'GET', `${DOC}/indicadores`);
      expect(r.statusCode).toBe(200);
      const c = r.json<Documentos.ListaIndicadoresResposta>();
      return {
        categorias: c.categorias.filter((x) => x.startsWith(`${P}Cat`)),
        acreditacoes: c.acreditacoes.filter((x) => x.startsWith(`${P}Acr`)),
        nomes: c.grupos.flatMap((g) => g.itens.map((x) => x.nome)).filter((x) => x.startsWith(`${P}Ind`)),
      };
    };
    expect(await filtros('restrito')).toEqual({
      categorias: [`${P}CatA`],
      acreditacoes: [`${P}AcrA`, `${P}AcrComum`],
      nomes: [`${P}Ind A`],
    });
    const todos = {
      categorias: [`${P}CatA`, `${P}CatB`],
      acreditacoes: [`${P}AcrA`, `${P}AcrB`, `${P}AcrComum`],
    };
    expect(await filtros('geral')).toEqual({ ...todos, nomes: [`${P}Ind A`, `${P}Ind B`] });
    const foco = await pedir(amb, 'geral', 'PUT', `${DOC}/setor-em-foco`, { json: { setorId: setorA } });
    expect(foco.statusCode, foco.body).toBe(200);
    // Com o foco no setor A, a lista é só do A; os filtros continuam os do escopo (como o PHP).
    expect(await filtros('geral')).toEqual({ ...todos, nomes: [`${P}Ind A`] });
    await pedir(amb, 'geral', 'PUT', `${DOC}/setor-em-foco`, { json: { setorId: 0 } });
  });

  it('fid2-04 (XI2): 501 indicadores → os 500 primeiros pelo nome; 1 001 ações → 1 000', async () => {
    const setor = await criarSetor(db(), `${P}Muitos`);
    await pessoa('muitos', ['indicators.view', 'actions.view'], [setor]);
    await entrarEm(amb, 'muitos');
    await db().execute(
      sql.raw(`INSERT INTO doc_indicators (hospital_id, name, sector_id, category)
               SELECT 1, CONCAT('${P}Muitos ', LPAD(s, 4, '0')), ${setor}, '${P}Uma'
                 FROM ${SEQ} q WHERE s BETWEEN 1 AND 501 ORDER BY s DESC`),
    );
    const r = await pedir(
      amb,
      'muitos',
      'GET',
      `${DOC}/indicadores?busca=${encodeURIComponent(`${P}Muitos`)}`,
    );
    expect(r.statusCode).toBe(200);
    const c = r.json<Documentos.ListaIndicadoresResposta>();
    expect(c.totalAntesDoTeto).toBe(501);
    expect(c.limitada).toBe(true);
    const nomes = c.grupos.flatMap((g) => g.itens.map((x) => x.nome));
    expect(nomes).toEqual(
      Array.from({ length: 500 }, (_, k) => `${P}Muitos ${String(k + 1).padStart(4, '0')}`),
    );
    expect(c.cartoes.total).toBe(500);

    const ind = await contar(sql`SELECT id AS n FROM doc_indicators WHERE name = ${`${P}Muitos 0001`}`);
    await db().execute(
      sql.raw(`INSERT INTO doc_indicator_actions (indicator_id, title, status)
               SELECT ${ind}, CONCAT('Ação ', s), 'pending' FROM ${SEQ} q WHERE s < 1001`),
    );
    const p = await pedir(amb, 'muitos', 'GET', `${DOC}/planos-de-acao?indicador=${ind}`);
    expect(p.statusCode).toBe(200);
    const planos = p.json<Documentos.ListaPlanosResposta>();
    expect(planos.itens).toHaveLength(1000);
    expect(planos.total).toBe(1001);
    expect(planos.limitada).toBe(true);
    expect(planos.cartoes.pendentes).toBe(1001);
  }, 60_000);

  it('fid2-05 (XI28): tipo e prazo inválidos → 422 sem gravar; prazo "0" ou vazio → sem prazo', async () => {
    const ind = await criarIndicador(amb, { nome: `${P}Ações` });
    const acoes = () =>
      contar(sql`SELECT COUNT(*) AS n FROM doc_indicator_actions WHERE indicator_id = ${ind}`);
    const registrar = (extra: Record<string, string>) =>
      pedir(amb, 'tudo', 'POST', `${DOC}/planos-de-acao`, {
        json: { indicadorId: String(ind), titulo: `${P}ação`, tipo: 'corrective', prazo: '', ...extra },
      });
    const invalidos: Record<string, string>[] = [
      { tipo: 'xyz' },
      { prazo: '2026-02-30' },
      { prazo: 'abc' },
      { prazo: '31/12/2026' },
    ];
    for (const extra of invalidos) {
      const r = await registrar(extra);
      expect(r.statusCode, JSON.stringify(extra)).toBe(422);
      expect(r.json<{ erros: string[] }>().erros).toEqual([M.erroRegistrarAcao]);
    }
    expect(await acoes()).toBe(0);
    for (const prazo of ['0', '', '2026-02-28']) {
      const r = await registrar({ prazo, titulo: `${P}prazo ${prazo || 'vazio'}` });
      expect(r.statusCode, r.body).toBe(200);
    }
    const prazos = linhas<{ title: string; due_date: string | null }>(
      await db().execute(
        sql`SELECT title, DATE_FORMAT(due_date, '%Y-%m-%d') AS due_date FROM doc_indicator_actions
             WHERE indicator_id = ${ind} ORDER BY id`,
      ),
    );
    expect(prazos).toEqual([
      { title: `${P}prazo 0`, due_date: null },
      { title: `${P}prazo vazio`, due_date: null },
      { title: `${P}prazo 2026-02-28`, due_date: '2026-02-28' },
    ]);
  });
});
