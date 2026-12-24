/**
 * Coleta e validação do cadastro de indicador — diferencial SORTEADO contra
 * o PHP (docs/porte-documentos-parte2.md §7.1; fid1-01 da revisão 1):
 * _indicators_collect_form + _indicators_validate pelo harness
 * (test/diferencial/php/documentos2.php, caso "coletarIndicador") × o POST
 * do app (coletarIndicador + validarIndicador, o mesmo gesto da tela):
 *  - as MESMAS mensagens NA MESMA ORDEM (o texto que a tela mostra: o PHP
 *    escapa o código com e(), o app manda texto);
 *  - nos casos válidos, as MESMAS linhas gravadas: o mesmo formulário
 *    postado no PHP de verdade (indicators/store) e no app.
 * As divergências aprovadas ficam fora do sorteio e têm caso próprio: XI18
 * (códigos "a" e "A"), XI19 (texto acima da coluna) e XI23 (meta,
 * tolerância e referência com ponto de milhar). XI4 e XI5 são da edição
 * (diferencial de fluxo). Dados fictícios.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Documentos } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarSetor, limparDocumentos, raizDeTeste, vincular, type RaizDeTeste } from '../apoio/documentos';
import { consultarDocumentos2Php } from '../apoio/documentos2';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const M = Documentos.MENSAGENS_INDICADORES;
const P = 'dreg2_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const PHP = 'index.php?m=documentos&url=';
const CASOS = 160;

let raiz: RaizDeTeste;
let amb: AmbienteTeste;
let php: ServidorPhp;
let cliente: ClientePhp;
let sessao: Sessao;
let pessoa = 0;
let setor = 0;
let setorInativo = 0;
let setorDeFora = 0;
const db = () => amb.deps.banco.db;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

/** Sorteio com semente fixa (mulberry32). */
class Sorteio {
  constructor(private s: number) {}
  prox(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  um<T>(xs: readonly T[]): T {
    return xs[Math.floor(this.prox() * xs.length)]!;
  }
  int(a: number, b: number): number {
    return a + Math.floor(this.prox() * (b - a + 1));
  }
}

interface Formulario {
  nome: string;
  periodicidade: string;
  unidade: string;
  meta: string;
  direcao: string;
  tolerancia: string;
  formula: string;
  tipoGrafico: string;
  categoria: string;
  casas?: string;
  descricao: string;
  variaveisLegado: string;
  referencia: string;
  fonteReferencia: string;
  responsavelId: string;
  acreditacao: string;
  modelo: string;
  setorId: string;
  variaveis: { codigo: string; rotulo: string; unidade: string }[];
}

/** O POST do formulário do PHP (os nomes dos campos de M/views/indicators/form.php). */
function postDoPhp(f: Formulario): Record<string, string | string[]> {
  const r: Record<string, string | string[]> = {
    name: f.nome,
    type: f.periodicidade,
    unit: f.unidade,
    goal: f.meta,
    goal_direction: f.direcao,
    goal_tolerance: f.tolerancia,
    formula: f.formula,
    chart_type: f.tipoGrafico,
    category: f.categoria,
    description: f.descricao,
    variables_legacy: f.variaveisLegado,
    benchmark_value: f.referencia,
    benchmark_source: f.fonteReferencia,
    responsible_user_id: f.responsavelId,
    accreditation: f.acreditacao,
    template_slug: f.modelo,
    sector_id: f.setorId,
    var_code: f.variaveis.map((v) => v.codigo),
    var_label: f.variaveis.map((v) => v.rotulo),
    var_unit: f.variaveis.map((v) => v.unidade),
  };
  if (f.casas !== undefined) r.decimal_places = f.casas;
  return r;
}

/** O que a tela do PHP mostra de uma mensagem (o e() desfeito pelo navegador). */
const textoVisivel = (t: string) =>
  t.replace(
    /&(amp|lt|gt|quot|#039);/g,
    (e) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#039;': "'" })[e]!,
  );

/**
 * Uma entrada de meta/tolerância/referência com ponto de milhar (XI23): fora
 * do sorteio — "1.000" (o PHP lê 1, o app recusa) e "1.250,5" (o PHP não
 * lê, o app lê 1250,5).
 */
const comMilhar = (t: string) =>
  /^[-+]?[1-9]\d{0,2}(?:\.\d{3})+$/.test(t.trim()) || /^[-+]?\d{1,3}(?:\.\d{3})+,\d+$/.test(t.trim());

/**
 * Um formulário sorteado: cada campo que pode dar erro vem do conjunto
 * válido com 85% de chance (senão, do inválido), para o sorteio ter casos
 * válidos (as linhas gravadas) e com erro (as mensagens e a ordem) — e
 * casos com vários erros, onde a ordem importa.
 */
function sortear(r: Sorteio, i: number): Formulario {
  const ok = () => r.prox() < 0.85;
  const variaveis: Formulario['variaveis'] = [];
  for (let k = r.int(0, 3); k > 0; k--) {
    const codigo = ok()
      ? r.um(['num', 'den', 'a', 'b', 'x1', 'taxa_2'])
      : r.um(['1abc', 'a-b', 'ç', '', 'num']);
    // XI18 fora do sorteio: o mesmo código com outras maiúsculas.
    if (variaveis.some((v) => v.codigo !== codigo && v.codigo.toLowerCase() === codigo.toLowerCase()))
      continue;
    if (ok() && variaveis.some((v) => v.codigo === codigo)) continue; // repetido só às vezes
    variaveis.push({
      codigo,
      rotulo: ok() ? r.um(['Rótulo', 'Total <b>x</b>', 'Casos']) : '',
      unidade: r.um(['', 'u']),
    });
  }
  const codigos = variaveis.map((v) => v.codigo).filter((c) => /^[a-z]/i.test(c));
  const formula = ok()
    ? r.um([
        '',
        codigos.length > 0 ? codigos.join(' + ') : '',
        codigos.length > 0 ? `(${codigos[0]} * 100) / 2` : '',
      ])
    : r.um(['num +', '(a', 'desconhecida + 1', 'NUM*2', '1+1', 'x1 * 2']);
  const f: Formulario = {
    nome: ok() ? r.um([`${P}c${i}`, `  ${P}c${i} espaços  `, `${P}c${i} <b>tags</b>`, `${P}c${i} "aspas" & cia`]) : r.um(['', '   ']),
    periodicidade: ok() ? r.um(['daily', 'monthly', 'yearly', ' monthly ']) : r.um(['weekly', 'quarterly', 'semester', '', 'x', 'Monthly']),
    unidade: r.um(['', '%', 'casos/1000', '<i>u</i>']),
    meta: r.um(['', '95,5', '80', 'abc', '1.250,5', ' 7 ', '-3', '1e2', '0', '12,3456', '.5']),
    direcao: ok() ? r.um(['higher_better', 'lower_better', 'target', ' target ']) : r.um(['', 'x', 'Higher_better']),
    tolerancia: r.um(['', '0', '0,5', '2', 'x', '1,25', '-1']),
    formula,
    tipoGrafico: ok() ? r.um(['line', 'bar', 'area', ' bar ']) : r.um(['', 'pie']),
    categoria: r.um(['', `${P}Cat`, 'Qualidade']),
    descricao: r.um(['', 'Texto <b>com</b> tags & "aspas"']),
    variaveisLegado: r.um(['', 'a,b']),
    referencia: r.um(['', '90', '1,5', 'abc', '1.000,5']),
    fonteReferencia: r.um(['', 'ONA']),
    responsavelId: r.um(['', String(pessoa), 'abc', '-3', '1.5', ` ${pessoa} `]),
    acreditacao: r.um(['', 'ONA, JCI']),
    modelo: r.um(['', '0', 'densidade_ipcs', 'modelo_inexistente']),
    setorId: r.um(['', String(setor), String(setorInativo), String(setorDeFora), '999999', 'x']),
    variaveis,
  }; // prettier-ignore
  const casas = r.um([undefined, '', '3', '9', '-1', 'x', '2.5', ' 4 ', '0']);
  if (casas !== undefined) f.casas = casas;
  return f;
}

async function postarNoApp(f: Formulario) {
  const base = comSessao(sessao);
  return amb.app.inject({
    method: 'POST',
    url: `${DOC}/indicadores`,
    cookies: base.cookies,
    headers: { ...base.headers, 'content-type': 'application/json' },
    payload: JSON.stringify(f),
  });
}

/** Os erros do PHP para cada formulário, numa chamada do harness. */
function errosDoPhp(fs: Formulario[]): string[][] {
  const r = consultarDocumentos2Php<{ erros: string[] }>(
    fs.map((f) => ({ tipo: 'coletarIndicador', user: pessoa, hospital: 1, foco: 0, post: postDoPhp(f) })),
  );
  return r.map((x) => x.erros.map(textoVisivel));
}

/** O indicador que o PHP gravou para o caso (o nome termina em "(php)"; o clean() pode ter mudado o resto). */
async function idDoPhp(caso: number): Promise<number | null> {
  const [r] = linhas<{ id: number }>(
    await db().execute(
      sql`SELECT id FROM doc_indicators WHERE name LIKE ${`${P}c${caso} %(php)`} OR name = ${`${P}c${caso} (php)`}
           ORDER BY id DESC LIMIT 1`,
    ),
  );
  return r ? Number(r.id) : null;
}

async function gravado(id: number) {
  const [r] = linhas<Record<string, unknown>>(
    await db().execute(sql`
      SELECT hospital_id, sector_id, type, unit, goal, variables, formula, goal_numeric, goal_direction, goal_tolerance,
             benchmark_value, benchmark_source, responsible_user_id, accreditation, template_slug, chart_type, category,
             decimal_places, description, created_by
        FROM doc_indicators WHERE id = ${id}`),
  );
  const vars = linhas(
    await db().execute(sql`SELECT code, label, unit, display_order FROM doc_indicator_variables
                            WHERE indicator_id = ${id} ORDER BY display_order, id`),
  );
  return { ...r, vars };
}

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: raiz.uploads } });
  await limparFixtures(db(), P);
  await limparDocumentos(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', raiz.ambientePhp, {
    raizPublica: raiz.publica,
  });
  setor = await criarSetor(db(), `${P}Enfermagem`, { codigo: 'ENF' });
  setorInativo = await criarSetor(db(), `${P}Inativo`, { codigo: 'INA' });
  setorDeFora = await criarSetor(db(), `${P}Fora`, { codigo: 'FOR' });
  await db().execute(sql`UPDATE doc_sectors SET is_active = 0 WHERE id = ${setorInativo}`);
  const login = `${P}gestora`;
  pessoa = await criarUsuario(db(), {
    username: login,
    hash: await gerarHashSenha(SENHA),
    nome: 'Gestora Fictícia',
    email: `${login}@example.com`,
  });
  await conceder(db(), 'user', pessoa, 'documentos', ['indicators.view', 'indicators.create']);
  await vincular(db(), pessoa, setor);
  await vincular(db(), pessoa, setorInativo);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, login, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(login, SENHA);
}, 90_000);

afterAll(async () => {
  const like = `${P}%`;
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

describe('coleta e validação sorteadas: o mesmo formulário no PHP e no app', () => {
  it(`${CASOS} formulários: as mesmas mensagens, na mesma ordem; nos válidos, as mesmas linhas gravadas`, async () => {
    const r = new Sorteio(20261223);
    const forms: Formulario[] = [];
    for (let i = 0; forms.length < CASOS; i++) {
      const f = sortear(r, i);
      if ([f.meta, f.tolerancia, f.referencia].some(comMilhar)) continue; // XI23: caso próprio
      forms.push(f);
    }
    const doPhp = errosDoPhp(forms);
    let validos = 0;
    let comErro = 0;
    let recusadosNoBanco = 0;
    for (const [i, f] of forms.entries()) {
      const n = await postarNoApp(f);
      const contexto = `caso ${i}: ${JSON.stringify(f)}`;
      if (doPhp[i]!.length > 0) {
        comErro++;
        expect(n.statusCode, contexto).toBe(422);
        expect(n.json<{ erros: string[] }>().erros, contexto).toEqual(doPhp[i]);
        continue;
      }
      // O mesmo formulário no PHP de verdade, com outro nome para achar a linha.
      const nomePhp = `${f.nome.trim()} (php)`;
      const p = await cliente.postar(`${PHP}indicators/store`, postDoPhp({ ...f, nome: nomePhp }));
      expect(p.status, contexto).toBe(302);
      const idPhp = await idDoPhp(Number(/c(\d+)/.exec(f.nome)![1]));
      if (n.statusCode === 500) {
        // Passou na validação e o banco recusou nos dois (ex.: responsável -3 numa coluna sem sinal).
        recusadosNoBanco++;
        expect(n.json<{ mensagem: string }>().mensagem, contexto).toBe(M.erroCriar);
        expect(idPhp, contexto).toBeNull();
        expect(p.avisos.map((a) => a.texto).join(' '), contexto).toContain(M.erroCriar);
        continue;
      }
      expect(n.statusCode, `${contexto} → ${n.body}`).toBe(200);
      validos++;
      const idNode = n.json<Documentos.GravacaoIndicadorResposta>().id;
      expect(idPhp, contexto).not.toBeNull();
      expect(await gravado(idNode), contexto).toEqual(await gravado(idPhp!));
    }
    // O sorteio cobre os dois lados.
    expect(validos).toBeGreaterThan(30);
    expect(comErro).toBeGreaterThan(60);
    expect(recusadosNoBanco).toBeLessThan(validos);
  }, 300_000);
});

// Fora do sorteio, sem divergência: um responsável que não existe (PDI24 e a
// junção ao principal) não é tratado como inativo — passa na validação dos
// dois lados e a chave estrangeira de responsible_user_id recusa a gravação,
// com a mesma mensagem e nenhuma linha.
describe('responsável que não existe: o banco recusa nos dois', () => {
  it('o PHP e o app param na chave estrangeira com "Erro ao criar indicador" e não gravam nada', async () => {
    const [m] = linhas<{ n: number }>(
      await db().execute(sql`SELECT COALESCE(MAX(id), 0) + 1000 AS n FROM users`),
    );
    const f: Formulario = {
      nome: `${P}Responsável inexistente`,
      periodicidade: 'monthly',
      unidade: '%',
      meta: '90',
      direcao: 'higher_better',
      tolerancia: '0',
      formula: '',
      tipoGrafico: 'line',
      categoria: '',
      descricao: '',
      variaveisLegado: '',
      referencia: '',
      fonteReferencia: '',
      responsavelId: String(Number(m!.n)),
      acreditacao: '',
      modelo: '',
      setorId: String(setor),
      variaveis: [],
    };
    expect(errosDoPhp([f])[0]).toEqual([]);
    const nomePhp = `${f.nome} (php)`;
    const p = await cliente.postar(`${PHP}indicators/store`, postDoPhp({ ...f, nome: nomePhp }));
    expect(p.status).toBe(302);
    expect(p.avisos.map((a) => a.texto).join(' ')).toContain(M.erroCriar);
    const n = await postarNoApp(f);
    expect(n.statusCode, n.body).toBe(500);
    expect(n.json<{ mensagem: string }>().mensagem).toBe(M.erroCriar);
    const [c] = linhas<{ n: number }>(
      await db().execute(sql`SELECT COUNT(*) AS n FROM doc_indicators WHERE name IN (${f.nome}, ${nomePhp})`),
    );
    expect(Number(c!.n)).toBe(0);
  });
});

describe('divergências aprovadas (fora do sorteio)', () => {
  const base: Formulario = {
    nome: `${P}Divergência`,
    periodicidade: 'monthly',
    unidade: '',
    meta: '',
    direcao: 'higher_better',
    tolerancia: '0',
    formula: '',
    tipoGrafico: 'line',
    categoria: '',
    descricao: '',
    variaveisLegado: '',
    referencia: '',
    fonteReferencia: '',
    responsavelId: '',
    acreditacao: '',
    modelo: '',
    setorId: '',
    variaveis: [],
  };

  it('XI18: códigos "a" e "A" — o PHP aceita (e o banco recusa); o app avisa o duplicado', async () => {
    const f = {
      ...base,
      variaveis: [
        { codigo: 'a', rotulo: 'A minúsculo', unidade: '' },
        { codigo: 'A', rotulo: 'A maiúsculo', unidade: '' },
      ],
    };
    expect(errosDoPhp([f])[0]).toEqual([]);
    const n = await postarNoApp(f);
    expect(n.statusCode).toBe(422);
    expect(n.json<{ erros: string[] }>().erros).toEqual([M.codigoDuplicado('A')]);
  });

  it('XI23: meta, tolerância e referência com ponto de milhar — o PHP lê 1.000 como 1; o app recusa', async () => {
    const f = {
      ...base,
      nome: '',
      periodicidade: 'x',
      meta: '1.000',
      tolerancia: '2.500',
      referencia: '1.250',
    };
    const p = errosDoPhp([f])[0]!;
    expect(p).toEqual([M.nomeObrigatorio, M.periodicidadeInvalida]);
    const n = await postarNoApp(f);
    // Os erros do PHP na mesma ordem e, logo depois do tipo de gráfico, os do milhar.
    expect(n.json<{ erros: string[] }>().erros).toEqual([
      ...p,
      M.campoNumericoComMilhar('Meta', '1.000'),
      M.campoNumericoComMilhar('Tolerância', '2.500'),
      M.campoNumericoComMilhar('Referência', '1.250'),
    ]);
  });

  it('XI23: "1.250,5" — o PHP não lê (str_replace + is_numeric) e grava nulo; o app lê 1250,5', async () => {
    const f = { ...base, nome: `${P}Milhar e vírgula`, meta: '1.250,5', referencia: '2.000,25' };
    const [p] = consultarDocumentos2Php<{
      dados: { goal_numeric: unknown; benchmark_value: unknown };
      erros: string[];
    }>([{ tipo: 'coletarIndicador', user: pessoa, hospital: 1, foco: 0, post: postDoPhp(f) }]);
    expect(p!.erros).toEqual([]);
    expect([p!.dados.goal_numeric, p!.dados.benchmark_value]).toEqual([null, null]);
    const n = await postarNoApp(f);
    expect(n.statusCode, n.body).toBe(200);
    const g = (await gravado(n.json<Documentos.GravacaoIndicadorResposta>().id)) as unknown as Record<
      string,
      unknown
    >;
    expect([g.goal_numeric, g.benchmark_value]).toEqual(['1250.5000', '2000.2500']);
  });

  it('XI19: texto acima da coluna — o PHP só falha no banco; o app avisa por campo', async () => {
    const f = { ...base, unidade: 'u'.repeat(51), categoria: 'c'.repeat(101) };
    expect(errosDoPhp([f])[0]).toEqual([]);
    const n = await postarNoApp(f);
    expect(n.json<{ erros: string[] }>().erros).toEqual([
      M.campoLongo('Unidade', 50),
      M.campoLongo('Categoria', 100),
    ]);
  });
});
