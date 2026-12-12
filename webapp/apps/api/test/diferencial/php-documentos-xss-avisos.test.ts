/**
 * U5 das correções urgentes da migração total (docs/correcoes-legado.md):
 * XSS armazenado nos avisos do módulo Documentos do PHP (php -S de verdade).
 *
 * O aviso (flash) do módulo era impresso como HTML (_doc_flash_html), e a
 * troca do indicador de um plano de ação montava "Plano de ação vinculado a
 * "<nome do indicador>"." sem escapar: quem pode cadastrar indicador punha
 * HTML/JS no nome e ele rodava no navegador de quem vinculasse um plano a
 * ele (o PHP não tem CSP). Mesmo padrão na tela de Indicadores: a categoria
 * (texto livre) ia para data-labels='...' do gráfico por categoria com
 * json_encode, que não escapa o apóstrofo — a categoria fechava o atributo e
 * abria outro (onmouseover=...).
 *
 *  - nome com <img src=x onerror=...>, aspas e apóstrofo: no aviso e na lista
 *    dos planos aparece como texto (escapado), nenhum <img> é criado e o
 *    script não roda no navegador;
 *  - nome comum com acentos: o aviso diz exatamente o mesmo de antes;
 *  - avisos que já eram HTML de propósito (erros juntados com <br>, nome do
 *    modelo em <strong>) continuam com a formatação;
 *  - categoria com apóstrofo: o <canvas> do gráfico fica só com os atributos
 *    dele e a lista de rótulos chega inteira ao script do gráfico;
 *  - código de variável com HTML (gravado direto no banco: a tela só aceita
 *    letras, números e _): o exemplo da importação CSV e o testador de
 *    fórmula da edição o mostram como texto, sem criar elemento.
 *
 * Dados fictícios (prefixo u5xss_), apagados no fim; as sessões do PHP ficam
 * numa pasta temporária do teste, apagada no fim.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

// Tipos mínimos do DOM para o código que roda dentro do navegador (o tsconfig da API não tem a lib DOM).
interface ElementoDom {
  textContent: string | null;
  querySelectorAll(s: string): { length: number };
}
interface ElementoLista {
  textContent: string | null;
  dataset: { var?: string };
}
declare const document: {
  querySelector(s: string): ElementoDom | null;
  querySelectorAll(s: string): ArrayLike<ElementoLista>;
};
declare const window: Record<string, unknown>;

/** O Bootstrap do layout, servido do node_modules do app (mesma série do CDN da produção), para o modal abrir. */
const NODE_MODULES_WEB = resolve(RAIZ, 'webapp/apps/web/node_modules');
const DO_CDN: [RegExp, string][] = [
  [/^\/npm\/bootstrap@5\.[^/]+\/(dist\/.+)$/, 'bootstrap'],
  [/^\/npm\/bootstrap-icons@1\.[^/]+\/(font\/.+)$/, 'bootstrap-icons'],
];
const TIPOS: Record<string, string> = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
};

const P = 'u5xss_';
const SENHA = 'Senha@Forte1';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const NOME_XSS = `${P}<img src=x onerror=window.__u5xss=1> "aspas" 'simples' & cia`;
const NOME_XSS_ESCAPADO = `${P}&lt;img src=x onerror=window.__u5xss=1&gt; &quot;aspas&quot; &#039;simples&#039; &amp; cia`;
const NOME_COMUM = `${P}Taxa de Infecção — UTI Adulto (São José)`;
const CATEGORIA_XSS = `${P}x' onmouseover='window.__u5cat=1' data-u5='`;
/** Cabe nos 30 caracteres de doc_indicator_variables.code. */
const CODIGO_XSS = `${P}"'><i data-u5v=1>`;
const CODIGO_XSS_ESCAPADO = `${P}&quot;&#039;&gt;&lt;i data-u5v=1&gt;`;
const ACOES = 'index.php?m=documentos&url=indicators%2Factions';
const VINCULAR = 'index.php?m=documentos&url=indicators%2Faction-relink';
const INDICADORES = 'index.php?m=documentos&url=indicators';

let amb: AmbienteTeste;
let php: ServidorPhp;
let navegador: Browser;
const ids: Record<'origem' | 'xss' | 'comum' | 'acao', number> = { origem: 0, xss: 0, comum: 0, acao: 0 };

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}
async function um(q: ReturnType<typeof sql>): Promise<number> {
  return Number(Object.values((await consulta(q))[0]!)[0]);
}

async function limpar(): Promise<void> {
  await consulta(sql`DELETE FROM doc_indicator_variables WHERE label LIKE ${`${P}%`}`);
  await consulta(sql`DELETE FROM doc_indicator_actions WHERE title LIKE ${`${P}%`}`);
  await consulta(sql`DELETE FROM doc_indicators WHERE name LIKE ${`${P}%`}`);
}

/** O HTML dos avisos do módulo (helpers.php, _doc_flash_html) na página. */
function avisosDoModulo(html: string): string[] {
  return [
    ...html.matchAll(
      /<div class="alert alert-\w+ alert-dismissible fade show" role="alert">([\s\S]*?)<button/g,
    ),
  ].map((m) => m[1]!);
}

const ENTIDADES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#039;': "'",
};
/** O texto que a pessoa lê: sem as tags (o ícone do aviso) e com as entidades resolvidas. */
const entidades = (h: string) => h.replace(/&(amp|lt|gt|quot|#039);/g, (e) => ENTIDADES[e]!);
const textoVisivel = (h: string) => entidades(h.replace(/<[^>]*>/g, '')).trim();

/** Atributos de uma tag como o navegador os separa (aspas simples terminam no próximo apóstrofo). */
function atributos(tag: string): Map<string, string> {
  const r = new Map<string, string>();
  const s = tag.replace(/^<\w+/, '').replace(/\/?>$/, '');
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i]!)) i++;
    const ini = i;
    while (i < s.length && !/[\s=]/.test(s[i]!)) i++;
    const nome = s.slice(ini, i).toLowerCase();
    if (!nome) break;
    let valor = '';
    if (s[i] === '=') {
      i++;
      const q = s[i];
      if (q === '"' || q === "'") {
        const fim = s.indexOf(q, i + 1);
        valor = s.slice(i + 1, fim < 0 ? s.length : fim);
        i = fim < 0 ? s.length : fim + 1;
      } else {
        const ini2 = i;
        while (i < s.length && !/\s/.test(s[i]!)) i++;
        valor = s.slice(ini2, i);
      }
    }
    if (!r.has(nome)) r.set(nome, valor);
  }
  return r;
}

async function cliente(): Promise<ClientePhp> {
  const c = new ClientePhp(php.url);
  await c.entrar(`${P}gestor`, SENHA);
  await c.get(ACOES);
  return c;
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limpar();
  await limparTentativas(amb.deps);
  await criarUsuario(amb.deps.banco.db, { username: `${P}gestor`, senha: SENHA, admin: true });
  for (const [chave, nome, categoria] of [
    ['origem', `${P}Indicador de origem`, `${P}Segurança do Paciente`],
    ['xss', NOME_XSS, CATEGORIA_XSS],
    ['comum', NOME_COMUM, `${P}Segurança do Paciente`],
  ] as const) {
    await consulta(
      sql`INSERT INTO doc_indicators (hospital_id, name, category) VALUES (1, ${nome}, ${categoria})`,
    );
    ids[chave] = await um(sql`SELECT id FROM doc_indicators WHERE name = ${nome}`);
  }
  await consulta(
    sql`INSERT INTO doc_indicator_actions (indicator_id, title) VALUES (${ids.origem}, ${`${P}Plano de ação fictício`})`,
  );
  ids.acao = await um(
    sql`SELECT id FROM doc_indicator_actions WHERE title = ${`${P}Plano de ação fictício`}`,
  );
  await consulta(
    sql`INSERT INTO doc_indicator_variables (indicator_id, code, label) VALUES (${ids.comum}, ${CODIGO_XSS}, ${`${P}Variável fictícia`})`,
  );
  // O caminho comum do testador de fórmula: dois códigos válidos e a fórmula deles.
  await consulta(sql`UPDATE doc_indicators SET formula = 'num/den*100' WHERE id = ${ids.origem}`);
  await consulta(
    sql`INSERT INTO doc_indicator_variables (indicator_id, code, label, display_order) VALUES
      (${ids.origem}, 'num', ${`${P}Numerador`}, 1), (${ids.origem}, 'den', ${`${P}Denominador`}, 2)`,
  );
  php = await ServidorPhp.iniciar(BANCO, {}, { sessoesProprias: true });
  navegador = await chromium.launch({ chromiumSandbox: false });
}, 60_000);

afterAll(async () => {
  await navegador?.close();
  await php?.parar();
  if (amb) {
    await limpar();
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

describe('Documentos, planos de ação: o aviso da troca de indicador escapa o nome (U5)', () => {
  it('nome com <img onerror> e aspas aparece escapado no aviso e na lista', async () => {
    const c = await cliente();
    const r = await c.postar(VINCULAR, { action_id: String(ids.acao), indicator_id: String(ids.xss) });
    expect(r.destino).toMatch(/indicators(%2F|\/)actions/);
    expect(await um(sql`SELECT indicator_id FROM doc_indicator_actions WHERE id = ${ids.acao}`)).toBe(
      ids.xss,
    );

    const avisos = avisosDoModulo(r.corpo);
    const aviso = avisos.find((a) => a.includes('Plano de ação vinculado a'));
    expect(aviso, avisos.join('\n')).toBeDefined();
    expect(aviso).not.toContain('<img');
    expect(aviso).toContain(`Plano de ação vinculado a &quot;${NOME_XSS_ESCAPADO}&quot;.`);
    expect(textoVisivel(aviso!)).toBe(`Plano de ação vinculado a "${NOME_XSS}".`);
    // Em lugar nenhum da página o nome sai cru (a coluna "Indicador" da lista e os seletores).
    expect(r.corpo).not.toContain('<img src=x onerror');
    expect(r.corpo).toContain(NOME_XSS_ESCAPADO);
  });

  it('no navegador: o nome é texto no aviso, nenhum <img> é criado e o script não roda', async () => {
    const ctx = await navegador.newContext({ locale: 'pt-BR' });
    // Nada sai da máquina: o Bootstrap vem do node_modules, o resto de fora responde 404.
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, async (rota) => {
      const url = new URL(rota.request().url());
      for (const [re, pacote] of DO_CDN) {
        const m = url.host === 'cdn.jsdelivr.net' ? re.exec(url.pathname) : null;
        if (!m) continue;
        const arquivo = join(NODE_MODULES_WEB, pacote, m[1]!);
        try {
          return await rota.fulfill({
            body: await readFile(arquivo),
            contentType: TIPOS[extname(arquivo)] ?? 'application/octet-stream',
          });
        } catch {
          break;
        }
      }
      return rota.fulfill({ status: 404, body: '' });
    });
    const page = await ctx.newPage();
    try {
      await page.goto(`${php.url}/index.php?m=auth&a=login`);
      await page.locator('input[name="login"]').fill(`${P}gestor`);
      await page.locator('input[name="password"]').fill(SENHA);
      await Promise.all([
        page.waitForURL(/index\.php/),
        page.locator('form[action*="do_login"] button').click(),
      ]);
      await page.goto(`${php.url}/${ACOES}`);
      // Como a pessoa faz: o botão "Vincular a outro indicador" da linha, o indicador no modal, "Vincular".
      const linha = page.locator('tr', { hasText: `${P}Plano de ação fictício` });
      // (o tooltip do Bootstrap troca o title por data-bs-original-title)
      await linha.locator('button[onclick^="relinkAction("]').click({ timeout: 5000 });
      await page.locator('#modalRelink').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('#rl_indicator').selectOption(String(ids.xss), { timeout: 5000 });
      await page.evaluate(() => {
        window.__paginaAnterior = true;
      });
      await page.locator('#modalRelink button[type="submit"]').click({ timeout: 5000 });
      // A página de destino tem a mesma URL: espera o documento novo, pronto.
      await page.waitForFunction(
        () => window.__paginaAnterior === undefined && document.querySelector('.alert') !== null,
        undefined,
        { timeout: 10_000 },
      );
      await page.waitForLoadState('load');
      const r = await page.evaluate(() => {
        const alerta = document.querySelector('.alert-success');
        return {
          texto: alerta?.textContent?.trim() ?? '',
          imagens: alerta ? alerta.querySelectorAll('img').length : -1,
          rodou: window.__u5xss ?? null,
        };
      });
      expect(r.texto).toBe(`Plano de ação vinculado a "${NOME_XSS}".`);
      expect(r.imagens).toBe(0);
      expect(r.rodou).toBeNull();
    } finally {
      await ctx.close();
    }
  });

  it('nome comum com acentos: o aviso diz o mesmo de antes', async () => {
    const c = await cliente();
    const r = await c.postar(VINCULAR, { action_id: String(ids.acao), indicator_id: String(ids.comum) });
    const aviso = avisosDoModulo(r.corpo).find((a) => a.includes('Plano de ação vinculado a'));
    expect(aviso).toBeDefined();
    expect(textoVisivel(aviso!)).toBe(`Plano de ação vinculado a "${NOME_COMUM}".`);
    expect(aviso).toContain('Taxa de Infecção — UTI Adulto (São José)'); // acentos e travessão intactos
    expect(await um(sql`SELECT indicator_id FROM doc_indicator_actions WHERE id = ${ids.acao}`)).toBe(
      ids.comum,
    );
  });

  it('avisos que já eram HTML de propósito continuam formatados (<strong> do modelo, <br> dos erros)', async () => {
    const c = await cliente();
    const modelo = await c.get('index.php?m=documentos&url=indicators%2Fcreate&template=taxa_ocupacao');
    const info = avisosDoModulo(modelo.corpo).find((a) => a.includes('Template carregado'));
    expect(info, 'aviso do modelo').toBeDefined();
    expect(info).toMatch(/Template carregado: <strong>[^<]+<\/strong>\. Revise os campos e salve\./);

    const erro = await c.postar('index.php?m=documentos&url=indicators%2Fstore', {
      name: '',
      type: 'quarterly_bogus',
      goal_direction: 'higher_better',
      chart_type: 'line',
    });
    const aviso = avisosDoModulo(erro.corpo).find((a) => a.includes('Nome do indicador é obrigatório.'));
    expect(aviso, avisosDoModulo(erro.corpo).join('\n')).toBeDefined();
    expect(aviso).toContain('Nome do indicador é obrigatório.<br>Periodicidade inválida.');
  });
});

describe('Documentos, Indicadores: a categoria não escapa do atributo do gráfico (U5)', () => {
  it('o <canvas> do gráfico por categoria só tem os atributos dele e os rótulos chegam inteiros', async () => {
    const c = await cliente();
    const r = await c.get(INDICADORES);
    expect(r.status).toBe(200);
    const tag = /<canvas id="chartByCat"[\s\S]*?><\/canvas>/.exec(r.corpo)?.[0];
    expect(tag).toBeDefined();
    const attrs = atributos(tag!.replace(/<\/canvas>$/, ''));
    expect([...attrs.keys()].sort()).toEqual(
      ['data-labels', 'data-met', 'data-missed', 'data-nodata', 'data-tolerance', 'height', 'id'].sort(),
    );
    const rotulos = JSON.parse(entidades(attrs.get('data-labels')!)) as string[];
    expect(rotulos).toContain(CATEGORIA_XSS);
    expect(rotulos).toContain(`${P}Segurança do Paciente`);

    // No navegador: o script do gráfico lê os rótulos inteiros e passar o mouse no gráfico não roda nada.
    const ctx = await navegador.newContext({ locale: 'pt-BR' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (rota) => rota.fulfill({ status: 404, body: '' }));
    const page = await ctx.newPage();
    try {
      await page.goto(`${php.url}/index.php?m=auth&a=login`);
      await page.locator('input[name="login"]').fill(`${P}gestor`);
      await page.locator('input[name="password"]').fill(SENHA);
      await Promise.all([
        page.waitForURL(/index\.php/),
        page.locator('form[action*="do_login"] button').click(),
      ]);
      await page.goto(`${php.url}/${INDICADORES}`);
      await page.locator('#chartByCat').hover({ force: true });
      const noNavegador = await page.evaluate(() => {
        const cc = document.querySelector('#chartByCat') as unknown as {
          dataset: { labels?: string };
          getAttributeNames(): string[];
        };
        return {
          rotulos: JSON.parse(cc.dataset.labels ?? '[]') as string[],
          atributos: cc.getAttributeNames(),
          rodou: window.__u5cat ?? null,
        };
      });
      expect(noNavegador.rotulos).toEqual(rotulos);
      expect(noNavegador.atributos).not.toContain('onmouseover');
      expect(noNavegador.rodou).toBeNull();
    } finally {
      await ctx.close();
    }
  });
});

describe('Documentos, Indicadores: o código da variável sai como texto (U5, endurecimento)', () => {
  it('no exemplo da importação CSV e no testador de fórmula da edição, nenhum elemento é criado', async () => {
    const c = await cliente();
    const imp = await c.get(`index.php?m=documentos&url=indicators%2Fimport&id=${ids.comum}`);
    expect(imp.status).toBe(200);
    expect(imp.corpo).not.toContain(CODIGO_XSS);
    expect(imp.corpo).toContain(`data;${CODIGO_XSS_ESCAPADO};observacoes`);

    const ctx = await navegador.newContext({ locale: 'pt-BR' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (rota) => rota.fulfill({ status: 404, body: '' }));
    const page = await ctx.newPage();
    try {
      await page.goto(`${php.url}/index.php?m=auth&a=login`);
      await page.locator('input[name="login"]').fill(`${P}gestor`);
      await page.locator('input[name="password"]').fill(SENHA);
      await Promise.all([
        page.waitForURL((u) => !u.search.includes('a=login')),
        page.locator('form[action*="do_login"] button').click(),
      ]);
      for (const tela of ['import', 'edit']) {
        await page.goto(`${php.url}/index.php?m=documentos&url=indicators%2F${tela}&id=${ids.comum}`);
        const r = await page.evaluate(() => ({
          criados: document.querySelectorAll('[data-u5v]').length,
          testador: Array.from(document.querySelectorAll('#formulaTestBox label')).map((l) => l.textContent),
          dataVar: Array.from(document.querySelectorAll('#formulaTestBox .test-var')).map(
            (i) => i.dataset.var,
          ),
        }));
        expect(r.criados, tela).toBe(0);
        if (tela === 'edit') {
          expect(r.testador).toEqual([CODIGO_XSS]);
          expect(r.dataVar).toEqual([CODIGO_XSS]);
        }
      }
      // Uso comum, igual a antes: os campos do testador saem dos códigos e a conta é feita.
      await page.goto(`${php.url}/index.php?m=documentos&url=indicators%2Fedit&id=${ids.origem}`);
      await expect
        .poll(() => page.locator('#formulaTestBox label').allTextContents())
        .toEqual(['num', 'den']);
      await page.locator('#formulaTestBox .test-var[data-var="num"]').fill('3');
      await page.locator('#formulaTestBox .test-var[data-var="den"]').fill('4');
      expect(await page.locator('#formulaResult').textContent()).toContain('Resultado: 75.0000');
    } finally {
      await ctx.close();
    }
  });
});

describe('sql/consultas/documentos-xss-avisos-producao.sql (U5)', () => {
  it('aponta o indicador com HTML no nome e apóstrofo na categoria, e não os comuns', async () => {
    // Um suspeito com acento: com o cliente no padrão (latin1, sem --default-character-set), a
    // consulta tem de mostrar o nome como foi gravado — ela mesma faz SET NAMES utf8mb4.
    const ACENTUADO = `${P}Infecção <b>São José</b>`;
    await consulta(
      sql`INSERT INTO doc_indicators (hospital_id, name, category) VALUES (1, ${ACENTUADO}, ${`${P}Segurança do Paciente`})`,
    );
    const conexao = [
      ...(process.env.DB_HOST ? ['-h', process.env.DB_HOST, '-P', process.env.DB_PORT ?? '3306'] : []),
      '-u',
      process.env.DB_USER ?? 'root',
      ...(process.env.DB_PASSWORD ? [`-p${process.env.DB_PASSWORD}`] : []),
    ];
    const saida = execFileSync('mariadb', [...conexao, BANCO], {
      input: readFileSync(join(RAIZ, 'sql/consultas/documentos-xss-avisos-producao.sql')),
      encoding: 'utf8',
    });
    const linhas = saida.split('\n');
    const contagem = linhas[linhas.indexOf('nome_suspeito\tcategoria_suspeita') + 1]!.split('\t').map(Number);
    expect(contagem[0]).toBeGreaterThanOrEqual(1);
    expect(contagem[1]).toBeGreaterThanOrEqual(1);
    const listados = linhas
      .slice(linhas.findIndex((l) => l.startsWith('id\thospital_id')) + 1)
      .map((l) => Number(l.split('\t')[0]))
      .filter((n) => n > 0);
    expect(listados).toContain(ids.xss);
    expect(listados).not.toContain(ids.comum);
    expect(listados).not.toContain(ids.origem);
    expect(saida).toContain(ACENTUADO);
    expect(saida).toContain(`${P}Segurança do Paciente`);
  });
});
