/**
 * Diferencial dos números das telas (revisão 1, fid1-01): o que a pessoa lê
 * na lista de indicadores (cartões e, por linha, último valor, situação e N),
 * na visualização (último, média com n, desvio, mínimo e máximo, dentro da
 * meta ou tendência) e no Dashboard (os cartões de cima e os de baixo), lido
 * do HTML do PHP, contra o que a API do app devolve formatado como o PHP
 * formata (`format_number`, `number_format`).
 *
 * As duas pontas leem o MESMO banco, então os indicadores são os mesmos (sem
 * gêmeos). Cada cenário roda com e sem setor em foco, para quem vê o hospital
 * inteiro (`sectors.view_all`) e para quem só vê o próprio setor — inclusive
 * o foco num setor de fora do escopo, que os dois lados recusam e zeram.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Documentos } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarSetor, limparDocumentos, raizDeTeste, vincular, type RaizDeTeste } from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dtel2_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const PHP = 'index.php?m=documentos&url=';
const CHAVES = ['dashboard.view', 'indicators.view', 'indicators.create', 'actions.view'];

let raiz: RaizDeTeste;
let amb: AmbienteTeste;
let php: ServidorPhp;
let setorA = 0;
let setorB = 0;
const db = () => amb.deps.banco.db;

interface Pessoa {
  sessao: Sessao;
  cliente: ClientePhp;
}
let total: Pessoa;
let restrito: Pessoa;
const ids: Record<string, number> = {};

const ENTIDADES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#039;': "'",
};
const visivel = (t: string) =>
  t
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#039);/g, (e) => ENTIDADES[e]!)
    .replace(/\s+/g, ' ')
    .trim();
const f = (x: number | null, casas: number) => Documentos.formatarNumeroPhp(x, casas);
const pct = (x: number) => `${Documentos.numberFormatPhp(x, 1, ',', '.')}%`;

/** Os textos dos `stat-value` da página, na ordem. */
function cartoesDoPhp(html: string): string[] {
  return [...html.matchAll(/<div class="stat-value[^"]*"[^>]*>([\s\S]*?)<\/div>/g)].map((m) =>
    visivel(m[1]!),
  );
}

async function pedir(p: Pessoa, method: 'GET' | 'PUT', url: string, json?: unknown) {
  const base = comSessao(p.sessao);
  return amb.app.inject({
    method,
    url,
    cookies: base.cookies,
    headers: { ...base.headers, ...(json !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(json !== undefined ? { payload: JSON.stringify(json) } : {}),
  });
}

/** O mesmo foco nos dois lados; devolve o foco que cada lado aplicou. */
async function focar(p: Pessoa, setorId: number): Promise<{ php: string; app: number }> {
  const r = await p.cliente.postar(`${PHP}dashboard/switch-sector`, {
    sector_id: String(setorId),
    return: '',
  });
  expect(r.status).toBe(302);
  const n = await pedir(p, 'PUT', `${DOC}/setor-em-foco`, { setorId });
  expect(n.statusCode, n.body).toBe(200);
  return {
    php: r.avisos.map((a) => visivel(a.texto)).join(' | '),
    app: n.json<{ setorId: number }>().setorId,
  };
}

const SITUACAO: Record<string, Documentos.SituacaoMeta> = {
  'Na meta': 'met',
  'Dentro da tolerância': 'tolerance',
  'Fora da meta': 'missed',
};

interface Lista {
  cartoes: { total: number; naMeta: number; foraDaMeta: number; tolerancia: number; semDados: number };
  linhas: Record<number, { ultimo: string; situacao: Documentos.SituacaoMeta | null; n: number }>;
}

function listaDoPhp(html: string): Lista {
  const c = cartoesDoPhp(html).slice(0, 4).map(Number);
  const semDados = /\((\d+) sem dados\/meta\)/.exec(html);
  const linhas: Lista['linhas'] = {};
  for (const tr of html.split('<tr>')) {
    const id =
      /indicators(?:\/|%2F)view(?:\?|&amp;|&)id=(\d+)" class="text-decoration-none fw-semibold"/.exec(tr);
    if (!id) continue;
    const ultimo = /<td class="text-end fw-bold">([\s\S]*?)<small/.exec(tr)!;
    const sit = /ind-status-dot" title="([^"]+)"/.exec(tr);
    linhas[Number(id[1])] = {
      ultimo: visivel(ultimo[1]!),
      situacao: sit ? SITUACAO[sit[1]!]! : null,
      n: Number(/<td class="text-center text-muted small">(\d+)<\/td>/.exec(tr)![1]),
    };
  }
  return {
    cartoes: {
      total: c[0]!,
      naMeta: c[1]!,
      foraDaMeta: c[2]!,
      tolerancia: c[3]!,
      semDados: semDados ? Number(semDados[1]) : 0,
    },
    linhas,
  };
}

function listaDoApp(r: Documentos.ListaIndicadoresResposta): Lista {
  const linhas: Lista['linhas'] = {};
  for (const g of r.grupos)
    for (const i of g.itens)
      linhas[i.id] = {
        ultimo: i.ultimoValor !== null ? f(i.ultimoValor, i.casas) : '—',
        situacao: i.situacao,
        n: i.lancamentos,
      };
  const { total: t, naMeta, foraDaMeta, tolerancia, semDados } = r.cartoes;
  return { cartoes: { total: t, naMeta, foraDaMeta, tolerancia, semDados }, linhas };
}

async function compararLista(p: Pessoa, contexto: string) {
  const html = await p.cliente.get(`${PHP}indicators`);
  expect(html.status, contexto).toBe(200);
  const n = await pedir(p, 'GET', `${DOC}/indicadores`);
  expect(n.statusCode, n.body).toBe(200);
  const deApp = listaDoApp(n.json<Documentos.ListaIndicadoresResposta>());
  expect(deApp, contexto).toEqual(listaDoPhp(html.corpo));
  return deApp;
}

/** Os cartões do Dashboard, na ordem em que o PHP os mostra (M/views/dashboard/index.php). */
function painelDoApp(r: Documentos.PainelResposta): { cartoes: string[]; atrasadas: number } {
  const d = r.documentos;
  return {
    cartoes: [
      d.total, d.naoControlados, d.vencidos, d.vencendo, r.indicadores.total, r.planos.abertos,
      `${String(r.percentuais.docsEmDia)}%`, `${String(r.percentuais.indicadoresNaMeta)}%`, d.vencidos, d.revisaoVencida,
    ].map(String), // prettier-ignore
    atrasadas: r.planos.atrasados,
  };
}

async function compararPainel(p: Pessoa, contexto: string) {
  const html = await p.cliente.get(`${PHP}dashboard`);
  expect(html.status, contexto).toBe(200);
  const atrasadas = /\((\d+) atrasadas\)/.exec(html.corpo);
  const n = await pedir(p, 'GET', `${DOC}/painel`);
  expect(n.statusCode, n.body).toBe(200);
  const deApp = painelDoApp(n.json<Documentos.PainelResposta>());
  expect(deApp, contexto).toEqual({
    cartoes: cartoesDoPhp(html.corpo),
    atrasadas: atrasadas ? Number(atrasadas[1]) : 0,
  });
  return deApp;
}

/** Os cartões da visualização: último, média, n, desvio, mínimo — máximo, dentro da meta ou tendência. */
function visualizacaoDoPhp(html: string): string[] {
  const v = cartoesDoPhp(html);
  if (v.length === 0) return [];
  const n = /Média \(n=(\d+)\)/.exec(html)![1];
  const sigma = visivel(/&sigma; ([^<]*)<\/small>/.exec(html)![1]!);
  return [v[0]!, v[1]!, `n=${n}`, `σ ${sigma}`, v[2]!, v[3]!];
}

function visualizacaoDoApp(d: Documentos.DetalheIndicador): string[] {
  const e = d.analise.estatisticas;
  const c = d.indicador.casas;
  if (e.contagem === 0) return [];
  const fim =
    d.analise.pctNaMeta !== null ? pct(d.analise.pctNaMeta) : pct(Math.abs(d.analise.tendencia.variacaoPct));
  return [
    f(e.ultimo, c),
    f(e.media, c),
    `n=${e.contagem}`,
    `σ ${f(e.desvio, c)}`,
    `${f(e.minimo, c)} — ${f(e.maximo, c)}`,
    fim,
  ];
}

async function pessoa(login: string, chaves: string[], setores: number[]): Promise<Pessoa> {
  const id = await criarUsuario(db(), {
    username: login,
    hash: await gerarHashSenha(SENHA),
    nome: 'Pessoa Fictícia',
    email: `${login}@example.com`,
  });
  await conceder(db(), 'user', id, 'documentos', chaves);
  for (const s of setores) await vincular(db(), id, s);
  await limparTentativas(amb.deps);
  const sessao = (await entrar(amb.app, login, SENHA)).sessao!;
  const cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(login, SENHA);
  return { sessao, cliente };
}

interface Semente {
  chave: string;
  setor: () => number;
  direcao: string;
  meta: string;
  tolerancia: string;
  casas: string;
  valores: number[];
}

const SEMENTES: Semente[] = [
  { chave: 'A1', setor: () => setorA, direcao: 'higher_better', meta: '90', tolerancia: '5', casas: '2', valores: [80, 92, 95] },
  { chave: 'A2', setor: () => setorA, direcao: 'lower_better', meta: '10', tolerancia: '2', casas: '2', valores: [5, 11.5] },
  { chave: 'A3', setor: () => setorA, direcao: 'target', meta: '50', tolerancia: '1', casas: '3', valores: [40, 60, 70] },
  { chave: 'A4', setor: () => setorA, direcao: 'higher_better', meta: '10', tolerancia: '', casas: '1', valores: [] },
  { chave: 'A5', setor: () => setorA, direcao: 'higher_better', meta: '', tolerancia: '', casas: '2', valores: [3, 4, 3.5, 6] },
  { chave: 'B1', setor: () => setorB, direcao: 'higher_better', meta: '90', tolerancia: '', casas: '0', valores: [99, 50] },
  { chave: 'B2', setor: () => setorB, direcao: 'higher_better', meta: '1', tolerancia: '', casas: '2', valores: [2] },
]; // prettier-ignore

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: raiz.uploads } });
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', raiz.ambientePhp, {
    raizPublica: raiz.publica,
  });
  setorA = await criarSetor(db(), `${P}Setor A`, { codigo: 'TLA' });
  setorB = await criarSetor(db(), `${P}Setor B`, { codigo: 'TLB' });
  total = await pessoa(`${P}total`, [...CHAVES, 'sectors.view_all'], []);
  restrito = await pessoa(`${P}restrito`, CHAVES, [setorA]);

  for (const s of SEMENTES) {
    const campos: Documentos.CamposIndicador = {
      nome: `${P}${s.chave}`,
      periodicidade: 'monthly',
      unidade: '%',
      meta: s.meta,
      direcao: s.direcao,
      tolerancia: s.tolerancia,
      formula: '',
      tipoGrafico: 'line',
      categoria: `${P}Cat ${s.chave[0]}`,
      casas: s.casas,
      descricao: '',
      referencia: '',
      fonteReferencia: '',
      responsavelId: '',
      acreditacao: '',
      setorId: String(s.setor()),
      variaveis: [],
    };
    const n = await pedir(total, 'PUT', `${DOC}/setor-em-foco`, { setorId: 0 });
    expect(n.statusCode).toBe(200);
    const c = await amb.app.inject({
      method: 'POST',
      url: `${DOC}/indicadores`,
      cookies: comSessao(total.sessao).cookies,
      headers: { ...comSessao(total.sessao).headers, 'content-type': 'application/json' },
      payload: JSON.stringify(campos),
    });
    expect(c.statusCode, c.body).toBe(200);
    const id = c.json<Documentos.GravacaoIndicadorResposta>().id;
    ids[s.chave] = id;
    for (const [i, v] of s.valores.entries()) {
      const data = `2026-${String(i + 1).padStart(2, '0')}-01`;
      await db()
        .execute(sql`INSERT INTO doc_indicator_data (indicator_id, reference_date, value, observations, recorded_by)
                             VALUES (${id}, ${data}, ${v}, NULL, NULL)`);
    }
  }
  // Um plano atrasado e um em dia (os cartões "Ações abertas (N atrasadas)").
  await db()
    .execute(sql`INSERT INTO doc_indicator_actions (indicator_id, title, description, responsible, due_date, status, created_by)
                         VALUES (${ids.A1!}, ${`${P}atrasado`}, '', '', '2026-01-10', 'pending', NULL),
                                (${ids.B1!}, ${`${P}em dia`}, '', '', '2099-01-10', 'in_progress', NULL)`);
}, 120_000);

afterAll(async () => {
  const like = `${P}%`;
  await db().execute(
    sql`DELETE a FROM doc_indicator_actions a JOIN doc_indicators i ON i.id = a.indicator_id WHERE i.name LIKE ${like}`,
  );
  await db().execute(
    sql`DELETE d FROM doc_indicator_data d JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${like}`,
  );
  await db().execute(sql`DELETE FROM doc_indicators WHERE name LIKE ${like}`);
  await php?.parar();
  await limparDocumentos(db(), P);
  await limparFixtures(db(), P);
  await amb?.encerrar();
  raiz?.apagar();
});

describe('números das telas: o HTML do PHP e a API do app', () => {
  it('escopo total: lista e Dashboard sem foco, com foco em A e em B', async () => {
    for (const [nome, setor] of [
      ['sem foco', 0],
      ['foco A', setorA],
      ['foco B', setorB],
    ] as const) {
      const foco = await focar(total, setor);
      expect(foco.app, nome).toBe(setor);
      const lista = await compararLista(total, `total, ${nome}`);
      await compararPainel(total, `total, ${nome}`);
      // Âncoras: o cenário tem de passar pelos casos (na meta, tolerância, fora, sem dados).
      if (setor === setorA) {
        expect(lista.cartoes).toEqual({ total: 5, naMeta: 1, tolerancia: 1, foraDaMeta: 1, semDados: 2 });
        expect(lista.linhas[ids.A1!]).toEqual({ ultimo: '95,00', situacao: 'met', n: 3 });
      }
      if (setor === setorB) expect(lista.cartoes).toMatchObject({ total: 2, naMeta: 1, foraDaMeta: 1 });
    }
  });

  it('escopo restrito: só o setor A, e o foco em B recusado dos dois lados', async () => {
    for (const [nome, setor] of [
      ['sem foco', 0],
      ['foco A', setorA],
    ] as const) {
      await focar(restrito, setor);
      const lista = await compararLista(restrito, `restrito, ${nome}`);
      expect(lista.linhas[ids.B1!], nome).toBeUndefined();
      expect(lista.linhas[ids.A3!], nome).toEqual({ ultimo: '70,000', situacao: 'missed', n: 3 });
      const painel = await compararPainel(restrito, `restrito, ${nome}`);
      expect(painel.atrasadas).toBe(1);
    }
    const fora = await focar(restrito, setorB);
    expect(fora.php).toContain(Documentos.MENSAGENS_DOCUMENTOS.setorNaoEncontradoOuInativo);
    expect(fora.app).toBe(0);
    await compararLista(restrito, 'restrito, foco recusado');
    await compararPainel(restrito, 'restrito, foco recusado');
  });

  it('visualização: os mesmos cartões em cada indicador; fora do escopo, nenhum dos dois mostra', async () => {
    await focar(total, 0);
    for (const s of SEMENTES) {
      const id = ids[s.chave]!;
      const html = await total.cliente.get(`${PHP}indicators/view&id=${id}`);
      expect(html.status, s.chave).toBe(200);
      const n = await pedir(total, 'GET', `${DOC}/indicadores/${id}`);
      expect(n.statusCode, n.body).toBe(200);
      expect(visualizacaoDoApp(n.json<Documentos.DetalheIndicador>()), s.chave).toEqual(
        visualizacaoDoPhp(html.corpo),
      );
    }
    // Âncoras: média de três, tendência sem meta e nenhum cartão sem dados.
    const a1 = await pedir(total, 'GET', `${DOC}/indicadores/${ids.A1!}`);
    expect(visualizacaoDoApp(a1.json<Documentos.DetalheIndicador>()).slice(0, 3)).toEqual([
      '95,00',
      '89,00',
      'n=3',
    ]);
    const a4 = await pedir(total, 'GET', `${DOC}/indicadores/${ids.A4!}`);
    expect(visualizacaoDoApp(a4.json<Documentos.DetalheIndicador>())).toEqual([]);

    await focar(restrito, 0);
    const html = await restrito.cliente.get(`${PHP}indicators/view&id=${ids.B1!}`);
    expect(html.destino).not.toBeNull();
    expect(html.avisos.map((a) => visivel(a.texto))).toContain(
      Documentos.MENSAGENS_INDICADORES.indicadorNaoEncontrado,
    );
    const n = await pedir(restrito, 'GET', `${DOC}/indicadores/${ids.B1!}`);
    expect(n.statusCode).toBe(404);
  });
});
