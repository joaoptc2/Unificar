/**
 * Revisão da parte 2 dos Documentos, correção das correções
 * (docs/porte-documentos-parte2.md, §19), pela pilha da API — cada caso
 * falhava com a correção anterior:
 *  - carga1-06: outra pessoa tira uma variável no meio da importação; as
 *    linhas seguintes gravam sem o valor dela (antes: o mapa código → id do
 *    começo batia na chave estrangeira e cada linha restante dava "erro ao
 *    gravar");
 *  - seg2-02: a importação relê o vínculo de quem importa com o setor a cada
 *    linha e as permissões a cada segundo (antes: o escopo memorizado no
 *    começo do pedido deixava gravar até o fim);
 *  - web1-02: painel e planos dizem o setor em foco que aplicaram, também
 *    quando ele não é "todos" (antes só o 0 tinha teste);
 *  - fid1-03: o ano de 2 dígitos com hífen entra como no PHP; com barra ou
 *    ponto, "data inválida".
 * Dados fictícios; e-mails @example.com.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Documentos } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarSetor, limparDocumentos, vincular } from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';

const M = Documentos.MENSAGENS_INDICADORES;
const P = 'tdoc2rv3_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const CHAVES = [
  'dashboard.view', 'indicators.view', 'indicators.create', 'indicators.edit', 'indicators.delete',
  'indicators.record', 'indicators.import', 'actions.view', 'actions.create',
]; // prettier-ignore

let amb: AmbienteTeste;
let hash: string;
let moduloTinhaLinha = false;
const ids: Record<string, number> = {};
const setores: Record<string, number> = {};
const sessoes: Record<string, Sessao> = {};
const db = () => amb.deps.banco.db;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

async function contar(consulta: ReturnType<typeof sql>): Promise<number> {
  return Number(linhas<{ n: number | string }>(await db().execute(consulta))[0]!.n);
}

async function pessoa(nome: string, chaves: string[], setoresDela: number[]) {
  const login = `${P}${nome}`;
  const id = await criarUsuario(db(), {
    username: login,
    hash,
    nome: `Pessoa Fictícia ${nome}`,
    email: `${login}@example.com`,
  });
  await conceder(db(), 'user', id, 'documentos', chaves);
  for (const s of setoresDela) await vincular(db(), id, s);
  ids[nome] = id;
  await limparTentativas(amb.deps);
  const { sessao } = await entrar(amb.app, login, SENHA);
  if (!sessao) throw new Error(`login falhou: ${nome}`);
  sessoes[nome] = sessao;
}

function pedir(
  quem: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  extra: { json?: unknown; payload?: Buffer; headers?: Record<string, string> } = {},
) {
  const base = comSessao(sessoes[quem]!);
  const headers: Record<string, string> = { ...base.headers, ...(extra.headers ?? {}) };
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

function importar(quem: string, id: number, bytes: Buffer) {
  const m = multipart({}, { arquivo: { nome: 'dados.csv', tipo: 'text/csv', bytes } });
  return pedir(quem, 'POST', `${DOC}/indicadores/${id}/importacao`, {
    payload: m.payload,
    headers: m.headers,
  });
}

function campos(setor: number, extra: Partial<Documentos.CamposIndicador> = {}): Documentos.CamposIndicador {
  return {
    nome: `${P}Indicador`,
    periodicidade: 'daily',
    unidade: '',
    meta: '',
    direcao: 'higher_better',
    tolerancia: '',
    formula: '',
    tipoGrafico: 'line',
    categoria: `${P}Categoria`,
    casas: '2',
    descricao: '',
    setorId: String(setor),
    variaveis: [],
    ...extra,
  };
}

async function criarIndicador(quem: string, setor: number, extra: Partial<Documentos.CamposIndicador> = {}) {
  const r = await pedir(quem, 'POST', `${DOC}/indicadores`, { json: campos(setor, extra) });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<Documentos.GravacaoIndicadorResposta>().id;
}

const LINHAS = 3000;
/** `LINHAS` dias seguidos a partir de 2001-01-01, com as colunas de `colunas` (valor = k + 1). */
function csvDeDias(colunas: string[]): Buffer {
  const inicio = Date.UTC(2001, 0, 1);
  const l = Array.from({ length: LINHAS }, (_, k) => {
    const d = new Date(inicio + k * 86_400_000).toISOString().slice(0, 10);
    return [d, ...colunas.map((_c, j) => String(k + 1 + j))].join(';');
  });
  return Buffer.from(`data;${colunas.join(';')}\n${l.join('\n')}\n`);
}

const lancados = (id: number) =>
  contar(sql`SELECT COUNT(*) AS n FROM doc_indicator_data WHERE indicator_id = ${id}`);

async function esperarLinhas(id: number, n: number) {
  await vi.waitFor(async () => expect(await lancados(id)).toBeGreaterThanOrEqual(n), {
    timeout: 30_000,
    interval: 10,
  });
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(db(), P);
  await limparDocumentos(db(), P);
  moduloTinhaLinha = (await contar(sql`SELECT COUNT(*) AS n FROM modules WHERE slug = 'documentos'`)) > 0;
  await definirModuloAtivo(db(), 'documentos', true);
  hash = await gerarHashSenha(SENHA);
  for (const [nome, codigo] of [
    ['geral', 'GER'],
    ['vinculo', 'VIN'],
    ['inativado', 'INA'],
    ['permissao', 'PER'],
    ['enfermagem', 'ENF'],
  ] as const) {
    setores[nome] = await criarSetor(db(), `${P}${nome}`, { codigo });
  }
  await pessoa('gestora', CHAVES, [setores.geral!, setores.enfermagem!]);
  await pessoa('editora', CHAVES, [setores.geral!]);
  await pessoa('vinculo', CHAVES, [setores.vinculo!]);
  await pessoa('inativado', CHAVES, [setores.inativado!]);
  await pessoa('permissao', CHAVES, [setores.permissao!]);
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
  if (!moduloTinhaLinha) await db().execute(sql`DELETE FROM modules WHERE slug = 'documentos'`);
  await limparDocumentos(db(), P);
  await limparFixtures(db(), P);
  await amb?.encerrar();
}, 120_000);

// ---------------------------------------------------------------------------
// carga1-06: variável tirada no meio da importação
// ---------------------------------------------------------------------------

describe('carga1-06: o mapa das variáveis da importação acompanha a edição do indicador', () => {
  it('outra pessoa tira uma variável no meio: as linhas seguintes gravam sem ela, nenhuma falha', async () => {
    const variaveis = [
      { codigo: 'aa', rotulo: 'Valor A', unidade: '' },
      { codigo: 'bb', rotulo: 'Valor B', unidade: '' },
    ];
    const id = await criarIndicador('gestora', setores.geral!, { nome: `${P}Variável tirada`, variaveis });
    const pedido = importar('gestora', id, csvDeDias(['aa', 'bb']));
    await esperarLinhas(id, 200);
    const so = await pedir('editora', 'PUT', `${DOC}/indicadores/${id}`, {
      json: {
        ...campos(setores.geral!, { nome: `${P}Variável tirada`, variaveis: [variaveis[0]!] }),
        confirmarRemocaoDeVariaveis: true,
      },
    });
    expect(so.statusCode, so.body).toBe(200);
    const r = await pedido;
    expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
    const res = r.json<Documentos.ResultadoImportacao>();
    // Antes: ~300 importadas e ~2 700 "Linha N: erro ao gravar." (o id velho de bb).
    expect(res.erros.slice(0, 3)).toEqual([]);
    expect(res).toMatchObject({ importados: LINHAS, total: LINHAS, interrompida: null });
    expect(await lancados(id)).toBe(LINHAS);
    // Cada lançamento com o valor de aa; bb saiu (e os valores dela, pela chave estrangeira).
    const [v] = linhas<{ n: number; datas: number; variaveis: number }>(
      await db().execute(sql`SELECT COUNT(*) AS n, COUNT(DISTINCT dv.data_id) AS datas,
                                    COUNT(DISTINCT dv.variable_id) AS variaveis
                               FROM doc_indicator_data_values dv
                               JOIN doc_indicator_data d ON d.id = dv.data_id WHERE d.indicator_id = ${id}`),
    );
    expect([Number(v!.n), Number(v!.datas), Number(v!.variaveis)]).toEqual([LINHAS, LINHAS, 1]);
  }, 90_000);
});

// ---------------------------------------------------------------------------
// seg2-02: o escopo de quem importa, relido durante a importação
// ---------------------------------------------------------------------------

describe('seg2-02: a importação para quando a pessoa sai do setor ou perde a permissão', () => {
  async function importarEMexer(quem: string, setor: number, mexer: () => Promise<unknown>) {
    const id = await criarIndicador(quem, setor, { nome: `${P}Escopo ${quem}` });
    const pedido = importar(quem, id, csvDeDias(['valor']));
    await esperarLinhas(id, 50);
    await mexer();
    const naHora = await lancados(id);
    const r = await pedido;
    expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
    const res = r.json<Documentos.ResultadoImportacao>();
    // Antes: as 3 000 linhas, com a pessoa já fora do setor (o lançamento avulso dava 404).
    expect(res.interrompida).toBe('indicador');
    expect(res.total).toBe(LINHAS);
    expect(res.importados).toBeLessThan(LINHAS);
    expect(await lancados(id)).toBe(res.importados);
    return { id, naHora, importados: res.importados };
  }

  it('o vínculo com o setor é apagado: para na linha seguinte; o lançamento avulso dá 404', async () => {
    const { id, naHora, importados } = await importarEMexer('vinculo', setores.vinculo!, () =>
      db().execute(
        sql`DELETE FROM doc_user_sectors WHERE user_id = ${ids.vinculo!} AND sector_id = ${setores.vinculo!}`,
      ),
    );
    // No máximo a linha que já tinha passado pela conferência quando o vínculo saiu.
    expect(importados).toBeLessThanOrEqual(naHora + 1);
    const avulso = await pedir('vinculo', 'POST', `${DOC}/indicadores/${id}/lancamentos`, {
      json: { data: '2030-01-01', valor: '1', observacoes: '' },
    });
    expect(avulso.statusCode).toBe(404);
  }, 90_000);

  it('o setor é desativado: para na linha seguinte', async () => {
    const { naHora, importados } = await importarEMexer('inativado', setores.inativado!, () =>
      db().execute(sql`UPDATE doc_sectors SET is_active = 0 WHERE id = ${setores.inativado!}`),
    );
    expect(importados).toBeLessThanOrEqual(naHora + 1);
  }, 90_000);

  it('a permissão de importar é retirada: para em até um segundo', async () => {
    await importarEMexer('permissao', setores.permissao!, () =>
      db().execute(
        sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${ids.permissao!}
              AND module_slug = 'documentos' AND perm_key = 'indicators.import'`,
      ),
    );
  }, 90_000);
});

// ---------------------------------------------------------------------------
// web1-02: o foco que o servidor aplicou, diferente de "todos"
// ---------------------------------------------------------------------------

describe('web1-02: painel e planos dizem o setor em foco aplicado', () => {
  it('com um setor em foco, os dois devolvem esse setor; de volta a "todos", 0', async () => {
    const focar = async (setorId: number) => {
      const r = await pedir('gestora', 'PUT', `${DOC}/setor-em-foco`, { json: { setorId } });
      expect(r.statusCode, r.body).toBe(200);
    };
    try {
      await focar(setores.enfermagem!);
      const painel = await pedir('gestora', 'GET', `${DOC}/painel`);
      const planos = await pedir('gestora', 'GET', `${DOC}/planos-de-acao`);
      expect(painel.statusCode).toBe(200);
      expect(planos.statusCode).toBe(200);
      // Antes, um 0 fixo passava: só o foco "todos" tinha teste.
      expect(painel.json<Documentos.PainelResposta>().setorEmFocoId).toBe(setores.enfermagem);
      expect(planos.json<Documentos.ListaPlanosResposta>().setorEmFocoId).toBe(setores.enfermagem);
      await focar(0);
      expect(
        (await pedir('gestora', 'GET', `${DOC}/painel`)).json<Documentos.PainelResposta>().setorEmFocoId,
      ).toBe(0);
      expect(
        (await pedir('gestora', 'GET', `${DOC}/planos-de-acao`)).json<Documentos.ListaPlanosResposta>()
          .setorEmFocoId,
      ).toBe(0);
    } finally {
      await focar(0);
    }
  });
});

// ---------------------------------------------------------------------------
// fid1-03: o ano de 2 dígitos
// ---------------------------------------------------------------------------

describe('fid1-03: ano de 2 dígitos na importação', () => {
  it('com hífen grava a data do PHP (regra de século do MariaDB); com barra ou ponto, "data inválida"', async () => {
    const id = await criarIndicador('gestora', setores.geral!, { nome: `${P}Datas de 2 dígitos` });
    const r = await importar(
      'gestora',
      id,
      Buffer.from(
        'data;valor\n26-01-05;1\n69-12-31;2\n70-01-02;3\n26-1-6 10:00;4\n12/01/05;5\n26.01.07;6\n6-01-08;7\n',
      ),
    );
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json<Documentos.ResultadoImportacao>()).toEqual({
      importados: 4,
      total: 7,
      erros: [M.linhaDataInvalida(6), M.linhaDataInvalida(7), M.linhaDataInvalida(8)],
      interrompida: null,
    });
    const gravadas = linhas<{ d: string; v: string }>(
      await db().execute(sql`SELECT DATE_FORMAT(reference_date, '%Y-%m-%d') AS d, value AS v
                              FROM doc_indicator_data WHERE indicator_id = ${id} ORDER BY reference_date`),
    );
    expect(gravadas.map((g) => [g.d, Number(g.v)])).toEqual([
      ['1970-01-02', 3],
      ['2026-01-05', 1],
      ['2026-01-06', 4],
      ['2069-12-31', 2],
    ]);
  });
});
