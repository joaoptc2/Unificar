/**
 * Diferencial da importação CSV (DI71–DI74; revisão 1, fid1-01): o MESMO
 * arquivo enviado à tela do PHP (`indicators/import`) e ao POST do app, em
 * indicadores gêmeos (um para cada lado, criados iguais), dá o mesmo resultado
 * na tela — importados, total de linhas, quantos erros e os dez primeiros na
 * ordem, ou a mesma mensagem de arquivo recusado — e as mesmas linhas gravadas
 * (data, valor, observações, quem lançou e os valores das variáveis).
 *
 * O corpus cobre os dois tipos de indicador (com variáveis e fórmula; sem
 * variáveis, pela coluna `valor`), cabeçalho por código e por rótulo, em
 * maiúsculas e com espaços, aspas com `;`, linha em branco, linha curta, data
 * repetida (o upsert), datas da revisão 1 (fid1-03: AAAA-M-D, AAAA/MM/DD,
 * AAAAMMDD, com hora), o ano de 2 ou 3 dígitos com hífen e a hora com 1
 * dígito (correção das correções), ponto de milhar na variável e na coluna `valor`,
 * divisão por zero, arquivo de 0 byte (fid1-02) e mais de dez erros.
 *
 * As divergências aprovadas ficam fora do corpus e têm caso próprio: BOM e
 * Latin-1 (XI13) e a data que o `strtotime` aceita e o banco recusa ou que
 * fica fora do domínio aceito pelo app (XI8, com o texto do banco de XI15).
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Documentos } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarSetor, limparDocumentos, raizDeTeste, vincular, type RaizDeTeste } from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dimp2_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const PHP = 'index.php?m=documentos&url=';
const M = Documentos.MENSAGENS_INDICADORES;
const CHAVES = [
  'dashboard.view',
  'indicators.view',
  'indicators.create',
  'indicators.edit',
  'indicators.import',
];

let raiz: RaizDeTeste;
let amb: AmbienteTeste;
let php: ServidorPhp;
let cliente: ClientePhp;
let sessao: Sessao;
let pessoa = 0;
let setor = 0;
let gemeos = 0;
const db = () => amb.deps.banco.db;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

type Tipo = 'variaveis' | 'valor';

/** O resultado que a pessoa vê na tela, dos dois lados. */
type Resultado =
  | { ok: true; importados: number; total: number; quantosErros: number; erros: string[] }
  | { ok: false; erro: string };

const ENTIDADES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#039;': "'",
};
const textoVisivel = (t: string) => t.replace(/&(amp|lt|gt|quot|#039);/g, (e) => ENTIDADES[e]!).trim();

/** O bloco de resultado de M/views/indicators/import.php. */
function resultadoDoPhp(html: string): Resultado {
  const falha = /<div class="alert alert-danger"><i class="bi bi-x-circle me-2"><\/i>([\s\S]*?)<\/div>/.exec(
    html,
  );
  if (falha) return { ok: false, erro: textoVisivel(falha[1]!) };
  const ok = /<strong>(\d+)<\/strong> lançamentos importados de\s*<strong>(\d+)<\/strong> linhas\./.exec(
    html,
  );
  if (!ok) throw new Error('a página do PHP não trouxe o resultado da importação');
  const quantos = /<br><strong>(\d+)<\/strong> erros:/.exec(html);
  const lista = /<ul class="mb-0 mt-1 small">([\s\S]*?)<\/ul>/.exec(html);
  const erros = lista
    ? [...lista[1]!.matchAll(/<li>([\s\S]*?)<\/li>/g)]
        .map((m) => textoVisivel(m[1]!))
        .filter((t) => !t.startsWith('... e mais'))
    : [];
  return {
    ok: true,
    importados: Number(ok[1]),
    total: Number(ok[2]),
    quantosErros: quantos ? Number(quantos[1]) : 0,
    erros,
  };
}

async function importarNoPhp(id: number, bytes: Buffer, nome: string): Promise<Resultado> {
  const r = await cliente.postar(`${PHP}indicators/import&id=${id}`, {
    csv_file: new File([bytes], nome, { type: 'text/csv' }),
  });
  expect(r.status, r.corpo.slice(0, 300)).toBe(200);
  return resultadoDoPhp(r.corpo);
}

async function importarNoApp(id: number, bytes: Buffer, nome: string): Promise<Resultado> {
  const mp = multipart({}, { arquivo: { nome, tipo: 'text/csv', bytes } });
  const n = await amb.app.inject({
    method: 'POST',
    url: `${DOC}/indicadores/${id}/importacao`,
    cookies: comSessao(sessao).cookies,
    headers: { ...comSessao(sessao).headers, ...mp.headers },
    payload: mp.payload,
  });
  if (n.statusCode === 200) {
    const r = n.json<Documentos.ResultadoImportacao>();
    expect(r.interrompida).toBeNull();
    return {
      ok: true,
      importados: r.importados,
      total: r.total,
      quantosErros: r.erros.length,
      erros: r.erros.slice(0, 10),
    };
  }
  expect([413, 422], n.body).toContain(n.statusCode);
  const e = n.json<{ erros?: string[]; mensagem: string }>();
  return { ok: false, erro: e.erros?.[0] ?? e.mensagem };
}

/** Dois indicadores iguais (um importa pelo PHP, o outro pelo app). */
async function criarGemeos(tipo: Tipo): Promise<{ doPhp: number; doApp: number }> {
  const ids: number[] = [];
  for (const lado of ['php', 'app']) {
    gemeos++;
    const campos: Documentos.CamposIndicador = {
      nome: `${P}${tipo} ${gemeos} (${lado})`,
      periodicidade: 'monthly',
      unidade: '%',
      meta: '90',
      direcao: 'higher_better',
      tolerancia: '',
      formula: tipo === 'variaveis' ? '(num / den) * 100' : '',
      tipoGrafico: 'line',
      categoria: `${P}Qualidade`,
      casas: '2',
      descricao: '',
      referencia: '',
      fonteReferencia: '',
      responsavelId: '',
      acreditacao: '',
      setorId: String(setor),
      variaveis:
        tipo === 'variaveis'
          ? [
              { codigo: 'num', rotulo: 'Conformes', unidade: 'casos' },
              { codigo: 'den', rotulo: 'Total', unidade: '' },
            ]
          : [],
    };
    const base = comSessao(sessao);
    const n = await amb.app.inject({
      method: 'POST',
      url: `${DOC}/indicadores`,
      cookies: base.cookies,
      headers: { ...base.headers, 'content-type': 'application/json' },
      payload: JSON.stringify(campos),
    });
    expect(n.statusCode, n.body).toBe(200);
    ids.push(n.json<Documentos.GravacaoIndicadorResposta>().id);
  }
  return { doPhp: ids[0]!, doApp: ids[1]! };
}

async function gravados(id: number) {
  const ls = linhas<Record<string, unknown>>(
    await db().execute(sql`
      SELECT d.id, DATE_FORMAT(d.reference_date, '%Y-%m-%d') AS data, d.value, d.observations, d.recorded_by,
             d.deleted_at IS NOT NULL AS removido
        FROM doc_indicator_data d WHERE d.indicator_id = ${id} ORDER BY d.reference_date, d.id`),
  );
  const r: Record<string, unknown>[] = [];
  for (const l of ls) {
    const vals = linhas<{ code: string; value: string }>(
      await db().execute(sql`SELECT v.code, dv.value FROM doc_indicator_data_values dv
                              JOIN doc_indicator_variables v ON v.id = dv.variable_id
                             WHERE dv.data_id = ${l.id as number} ORDER BY v.code`),
    );
    const { id: _id, ...resto } = l;
    r.push({ ...resto, removido: Number(resto.removido), valores: vals });
  }
  return r;
}

interface Caso {
  nome: string;
  tipo: Tipo;
  csv: string | Buffer;
  arquivo?: string;
}

const muitosErros =
  'data;valor\n' + Array.from({ length: 13 }, (_, i) => `xx${i};${i}\n`).join('') + '01/08/2026;7\n';

const CORPUS: Caso[] = [
  { nome: 'válido, com variáveis', tipo: 'variaveis', csv: 'data;num;den;observacoes\n01/08/2026;2;100;Fictícia\n2026-07-01;1,5;100;\n' },
  { nome: 'válido, coluna valor', tipo: 'valor', csv: 'data;valor;observacoes\n01/08/2026;12,5;ok\n2026-09-01;7;\n' },
  { nome: 'milhar na variável', tipo: 'variaveis', csv: 'data;num;den\n01/08/2026;1.000;2000\n01/09/2026;1.250,5;2000\n01/10/2026;3;4\n' },
  // M2: o aviso de ponto de milhar na coluna valor (sem ele, "valor não calculado")
  { nome: 'milhar na coluna valor', tipo: 'valor', csv: 'data;valor\n01/08/2026;1.000\n01/09/2026;1.250,5\n01/10/2026;12,5\n01/11/2026;2.500\n' },
  { nome: 'datas inválidas', tipo: 'valor', csv: 'data;valor\nxx;1\n2026-1-32;3\n2026-13-01;4\n;5\n32/01/2026;6\n01/08/2026;7\n' },
  { nome: 'linha em branco', tipo: 'valor', csv: 'data;valor\n01/08/2026;1\n\n01/09/2026;2\n' },
  { nome: 'aspas com ponto e vírgula', tipo: 'valor', csv: 'data;valor;observacoes\n01/08/2026;1;"texto; com ponto e vírgula"\n01/09/2026;2;"aspas ""duplas"""\n"01/10/2026";"3,5";"<b>tag</b> & cia"\n' },
  { nome: 'datas da revisão 1 (fid1-03)', tipo: 'valor', csv: 'data;valor\n2026-1-5;1\n2026/01/07;2\n2026/1/8;3\n20260112;4\n2026-01-13 10:00;5\n2026-01-14T10:30;6\n2026-01-15 10:00:59;7\n2026-2-3;8\n' },
  // fid1-03 (correção das correções): ano de 2 dígitos com hífen, regra de século do MariaDB;
  // ano de 3 dígitos com hífen e hora com 1 dígito em cada parte
  { nome: 'ano de 2 dígitos com hífen (fid1-03)', tipo: 'valor', csv: 'data;valor\n26-01-05;1\n26-1-6;2\n05-01-26;3\n69-12-31;4\n70-01-02;5\n99-12-31;6\n00-01-01;7\n26-01-08 10:00;8\n26-01-09T10:30;9\n24-2-29;10\n26-13-01;11\n26-01-32;12\n' },
  { nome: 'ano de 3 dígitos e hora com 1 dígito (fid1-03)', tipo: 'valor', csv: 'data;valor\n126-1-5;1\n999-12-31;2\n2026-1-09 1:2;3\n2026/1/10 1:2;4\n2026-01-11 7:5:9;5\n2026-01-12T7;6\n2026/01/13T10:00;7\n2026-01-14  10:00;8\n26-01-15 1:2;9\n126/01/05;10\n2026-01-16 10;11\n2026-01-17T25;12\n2026-01-18 23:60;13\n' },
  { nome: 'divisão por zero', tipo: 'variaveis', csv: 'data;num;den\n01/08/2026;1;0\n01/09/2026;0;5\n' },
  { nome: 'variável inválida ou vazia', tipo: 'variaveis', csv: 'data;num;den\n01/08/2026;abc;100\n01/09/2026;;100\n01/10/2026;1;\n' },
  { nome: 'valor vazio ou inválido', tipo: 'valor', csv: 'data;valor\n01/08/2026;\n01/09/2026;abc\n01/10/2026;1e3\n' },
  { nome: 'cabeçalho em maiúsculas e com espaços', tipo: 'variaveis', csv: ' DATA ; Num ;DEN; Observacoes \n01/08/2026;1;2; obs \n' },
  { nome: 'cabeçalho pelos rótulos', tipo: 'variaveis', csv: 'data;conformes;total\n01/08/2026;3;4\n' },
  { nome: 'cabeçalho em inglês', tipo: 'valor', csv: 'date;value;observations\n01/08/2026;9;eng\n' },
  { nome: 'data_referencia', tipo: 'valor', csv: 'data_referencia;valor\n01/08/2026;9\n' },
  { nome: 'sem coluna de data', tipo: 'valor', csv: 'dia;valor\n01/08/2026;1\n' },
  { nome: 'só o cabeçalho', tipo: 'valor', csv: 'data;valor\n' },
  { nome: 'data repetida (o segundo atualiza)', tipo: 'variaveis', csv: 'data;num;den;observacoes\n01/08/2026;1;2;primeira\n01/08/2026;3;4;segunda\n' },
  { nome: 'linha curta', tipo: 'variaveis', csv: 'data;num;den\n01/08/2026;1\n01/09/2026\n' },
  { nome: 'sem variável nem valor (PDI12)', tipo: 'valor', csv: 'data;observacoes\n01/08/2026;zero\n' },
  { nome: 'fórmula sem as colunas das variáveis', tipo: 'variaveis', csv: 'data;valor\n01/08/2026;5\n' },
  { nome: 'fim de linha CRLF', tipo: 'valor', csv: 'data;valor\r\n01/08/2026;1\r\n01/09/2026;2\r\n' },
  { nome: 'cabeçalho entre aspas', tipo: 'valor', csv: '"data";"valor"\n"01/08/2026";"4"\n' },
  { nome: 'mais de dez erros', tipo: 'valor', csv: muitosErros },
  { nome: 'colunas repetidas no cabeçalho (a primeira vale)', tipo: 'valor', csv: 'data;valor;valor;data\n01/08/2026;1;2;01/09/2026\n' },
  // fid1-02: arquivo escolhido de 0 byte
  { nome: 'arquivo de 0 byte', tipo: 'valor', csv: Buffer.alloc(0), arquivo: 'vazio.csv' },
]; // prettier-ignore

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: raiz.uploads } });
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', raiz.ambientePhp, {
    raizPublica: raiz.publica,
  });
  setor = await criarSetor(db(), `${P}Qualidade`, { codigo: 'QLD' });
  const login = `${P}gestora`;
  pessoa = await criarUsuario(db(), {
    username: login,
    hash: await gerarHashSenha(SENHA),
    nome: 'Gestora Fictícia',
    email: `${login}@example.com`,
  });
  await conceder(db(), 'user', pessoa, 'documentos', CHAVES);
  await vincular(db(), pessoa, setor);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, login, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(login, SENHA);
}, 90_000);

afterAll(async () => {
  const like = `${P}%`;
  await db()
    .execute(sql`DELETE v FROM doc_indicator_data_values v JOIN doc_indicator_data d ON d.id = v.data_id
                          JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${like}`);
  await db().execute(
    sql`DELETE d FROM doc_indicator_data d JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${like}`,
  );
  await db().execute(
    sql`DELETE v FROM doc_indicator_variables v JOIN doc_indicators i ON i.id = v.indicator_id WHERE i.name LIKE ${like}`,
  );
  await db().execute(sql`DELETE FROM doc_indicators WHERE name LIKE ${like}`);
  await php?.parar();
  await limparDocumentos(db(), P);
  await limparFixtures(db(), P);
  await amb?.encerrar();
  raiz?.apagar();
});

describe('importação CSV: o mesmo arquivo no PHP e no app', () => {
  it.each(CORPUS.map((c) => [c.nome, c] as const))('%s', async (_nome, caso) => {
    const bytes = Buffer.isBuffer(caso.csv) ? caso.csv : Buffer.from(caso.csv, 'utf8');
    const arquivo = caso.arquivo ?? 'dados.csv';
    const { doPhp, doApp } = await criarGemeos(caso.tipo);
    const noPhp = await importarNoPhp(doPhp, bytes, arquivo);
    const noApp = await importarNoApp(doApp, bytes, arquivo);
    expect(noApp).toEqual(noPhp);
    expect(await gravados(doApp)).toEqual(await gravados(doPhp));
  });

  it('o corpus passa pelos ramos que importam (não é um corpus de casos fáceis)', async () => {
    // Âncoras do que o PHP mostra, para o corpus não virar "0 de 0" dos dois lados.
    const { doPhp } = await criarGemeos('valor');
    const r = await importarNoPhp(doPhp, Buffer.from(CORPUS[3]!.csv as string, 'utf8'), 'dados.csv');
    expect(r).toMatchObject({ ok: true, importados: 2, total: 4, quantosErros: 2 });
    if (r.ok) expect(r.erros[0]).toBe(M.linhaValorComMilhar(2, '1.000'));
    const muitos = await importarNoPhp(
      (await criarGemeos('valor')).doPhp,
      Buffer.from(muitosErros),
      'dados.csv',
    );
    expect(muitos).toMatchObject({ ok: true, importados: 1, total: 14, quantosErros: 13 });
    if (muitos.ok) expect(muitos.erros).toHaveLength(10);
    const vazio = await importarNoPhp((await criarGemeos('valor')).doPhp, Buffer.alloc(0), 'vazio.csv');
    expect(vazio).toEqual({ ok: false, erro: M.csvVazio });
  });
});

describe('divergências aprovadas da importação', () => {
  it('XI13: o BOM no começo — o PHP não acha a coluna "data"; o app tira o BOM e importa', async () => {
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('data;valor\n01/08/2026;1\n')]);
    const { doPhp, doApp } = await criarGemeos('valor');
    expect(await importarNoPhp(doPhp, bytes, 'bom.csv')).toEqual({ ok: false, erro: M.csvSemData });
    expect(await importarNoApp(doApp, bytes, 'bom.csv')).toEqual({
      ok: true,
      importados: 1,
      total: 1,
      quantosErros: 0,
      erros: [],
    });
  });

  it('XI13: arquivo só com o BOM — o PHP procura a coluna "data"; o app vê o arquivo vazio', async () => {
    const bytes = Buffer.from([0xef, 0xbb, 0xbf]);
    const { doPhp, doApp } = await criarGemeos('valor');
    expect(await importarNoPhp(doPhp, bytes, 'bom.csv')).toEqual({ ok: false, erro: M.csvSemData });
    expect(await importarNoApp(doApp, bytes, 'bom.csv')).toEqual({ ok: false, erro: M.csvVazio });
  });

  it('XI13/XI15: Latin-1 — o PHP manda os bytes ao banco (que recusa); o app lê como Windows-1252', async () => {
    const bytes = Buffer.from('data;valor;observacoes\n01/08/2026;1;ação\n', 'latin1');
    const { doPhp, doApp } = await criarGemeos('valor');
    const noPhp = await importarNoPhp(doPhp, bytes, 'latin1.csv');
    expect(noPhp).toMatchObject({ ok: true, importados: 0, total: 1, quantosErros: 1 });
    if (noPhp.ok) expect(noPhp.erros[0]).toMatch(/^Linha 2: SQLSTATE\[/);
    expect(await importarNoApp(doApp, bytes, 'latin1.csv')).toMatchObject({
      ok: true,
      importados: 1,
      quantosErros: 0,
    });
    expect((await gravados(doApp))[0]).toMatchObject({ data: '2026-08-01', observations: 'ação' });
  });

  it('XI8/XI15: data que o strtotime aceita e o banco recusa — o PHP mostra o SQLSTATE; o app, "data inválida"', async () => {
    const bytes = Buffer.from('data;valor\n2026-02-30;1\n31/02/2026;2\n05-01-2026;3\n2026-01-05x;4\n');
    const { doPhp, doApp } = await criarGemeos('valor');
    const noPhp = await importarNoPhp(doPhp, bytes, 'datas.csv');
    expect(noPhp).toMatchObject({ ok: true, importados: 0, total: 4, quantosErros: 4 });
    if (noPhp.ok) for (const e of noPhp.erros) expect(e).toMatch(/^Linha \d: SQLSTATE\[22007\]/);
    expect(await importarNoApp(doApp, bytes, 'datas.csv')).toEqual({
      ok: true,
      importados: 0,
      total: 4,
      quantosErros: 4,
      erros: [2, 3, 4, 5].map((l) => M.linhaDataInvalida(l)),
    });
  });

  it('XI8: o PHP valida uma data e grava outra (ano de 2 dígitos com barra ou ponto, ano de 1 dígito, mês 00); o app recusa', async () => {
    // Com barra e ponto, o strtotime do PHP lê outra data (12/01/05 = 01/12/2005;
    // 26.01.06 = 26/01/2006) e o MariaDB grava 2012-01-05 e 2026-01-06; com o
    // ano de 1 dígito, 2006 na validação e 0006 no banco; com mês 00, dezembro
    // do ano anterior na validação e a data zero no banco (PDI23).
    const bytes = Buffer.from('data;valor\n12/01/05;1\n26.01.06;2\n6-01-08;3\n2026-01-00;4\n2026-00-07;5\n');
    const { doPhp, doApp } = await criarGemeos('valor');
    expect(await importarNoPhp(doPhp, bytes, 'datas.csv')).toEqual({
      ok: true,
      importados: 5,
      total: 5,
      quantosErros: 0,
      erros: [],
    });
    expect((await gravados(doPhp)).map((l) => l.data)).toEqual([
      '0006-01-08',
      '2012-01-05',
      '2026-00-07',
      '2026-01-00',
      '2026-01-06',
    ]);
    expect(await importarNoApp(doApp, bytes, 'datas.csv')).toEqual({
      ok: true,
      importados: 0,
      total: 5,
      quantosErros: 5,
      erros: [2, 3, 4, 5, 6].map((l) => M.linhaDataInvalida(l)),
    });
  });
});
