/**
 * Diferenciais do MÓDULO ÚNICO DOS TOKENS (docs/porte-aparencia.md §7.1,
 * AP4–AP19, AP40–AP42): cada conta de @unificar/shared (Aparencia.*) e dos
 * serviços da marca na API contra o PHP de verdade (Core\Tokens,
 * Core\Branding, Core\Themes e as funções do admin_appearance.php), pelo
 * harness test/diferencial/php/aparencia.php. Os conjuntos sorteados têm
 * semente fixa (a falha se repete).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { semTagsPhp } from '@unificar/documentos';
import { Aparencia } from '@unificar/shared';
import { cssLivre, TEMA_INICIAL_JS } from '../../src/nucleo/aparencia/folhas';
import { avisosDeContraste, FILTROS, jsonSemBarras } from '../../src/nucleo/aparencia/gravacao';
import {
  logoDoTopo,
  nomeCurtoDe,
  nomeDe,
  urlDaImagem,
  type ValoresMarca,
} from '../../src/nucleo/aparencia/marca';
import { semNumeroJson } from '../../src/nucleo/aparencia/jsonPhp';
import { amostraDoTema, bolinhasDoTema, valoresDoTema } from '../../src/nucleo/aparencia/temas';
import { consultarAparenciaPhp, corSorteada, marcaSorteada, sorteador } from '../apoio/aparencia';
import { apagarSettings, BANCO_TESTE, definirSettings, escolher } from '../apoio/nucleo';

const A = Aparencia;
const aqui = dirname(fileURLToPath(import.meta.url));
const CONFIG_URL = { UPLOADS_URL: '', LEGACY_URL: '/' } as const;

/** O conjunto completo como o PHP o vê (array_merge(DEFAULTS, valores)). */
const completo = (v: Partial<ValoresMarca>): ValoresMarca => ({ ...A.PADROES_MARCA, ...v });

/**
 * XA36 (revisão 2, fid2-01 e web2-02): a "Cor primária no escuro" igual à
 * primária vale como vazia no app (o escuro clareia a primária); no PHP ela
 * vale como escolhida. O PHP é consultado com ela vazia nesses conjuntos — a
 * divergência tem teste próprio abaixo.
 */
function comoNoApp(v: Partial<ValoresMarca>): Partial<ValoresMarca> {
  const b = completo(v);
  return b.dark_primary !== '' && A.corPropria(b.dark_primary, b.primary) === ''
    ? { ...v, dark_primary: '' }
    : v;
}

let banco: Banco;
beforeAll(() => {
  banco = criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: BANCO_TESTE,
  });
});
afterAll(async () => {
  await apagarSettings(banco.db, 'print.', 'mail.', 'birthday.', 'label.');
  await banco.encerrar();
});

describe('gabarito do relatório de contraste (AP9)', () => {
  it('o gabarito versionado é o que o PHP desta máquina gera hoje', () => {
    const gerador = resolve(aqui, '../../../../packages/shared/test/gabaritos/contraste.gerar.php');
    const gravado = JSON.parse(
      readFileSync(resolve(aqui, '../../../../packages/shared/test/gabaritos/contraste.php84.json'), 'utf8'),
    ) as { php: string; casos: unknown[] };
    const agora = JSON.parse(execFileSync(process.env.PHP_BIN ?? 'php', [gerador], { encoding: 'utf8' })) as {
      php: string;
      casos: unknown[];
    };
    expect(agora.casos).toEqual(gravado.casos);
  });
});

describe('Tokens um a um × Core\\Tokens', () => {
  const r = sorteador(20261222);
  type Op = [string, ...unknown[]];
  const ops: Op[] = [];
  const cores = [
    '#0d5c8f',
    '#ABC',
    ' #abcdef ',
    '#12345',
    'azul',
    '',
    '#ffffff',
    '#000000',
    '#ffc107',
    '#1f2937',
    '0d5c8f',
    '##abc',
    '#abg',
    '\t#0F0\n',
  ];
  for (let i = 0; i < 150; i++) cores.push(corSorteada(r));
  for (const c of cores) {
    ops.push(['isColor', c], ['color', c, '#cccccc'], ['rgb', c], ['rgbTriplet', c]);
    ops.push(['luminance', c], ['contrastColor', c], ['isDark', c]);
    ops.push(['shade', c, escolher(r, [0.08, -0.08, 0.1, -0.1, -0.18, -0.22, 0.85, 0.92, 0, 1, -1])]);
    const outra = escolher(r, cores);
    ops.push(['mix', c, outra, escolher(r, [0, 0.12, 0.45, 0.5, 0.85, 1, -2, 3])]);
    ops.push(['contrastRatio', c, outra], ['contrastReport', c, outra]);
    ops.push(['lightenFor', c, escolher(r, cores), escolher(r, [3, 4.5, 7])]);
  }
  const inteiros: unknown[] = [
    '',
    ' ',
    '0',
    '8',
    '-5',
    'abc',
    '12abc',
    '1e2',
    ' 15 ',
    '3.7',
    7,
    0,
    -3,
    2.9,
    '+4',
  ];
  for (const v of inteiros) ops.push(['int', v, 0, 24, 8], ['int', v, 13, 20, 16]);
  for (const v of ['1', '0', 'true', 'TRUE', 'on', 'Sim', 'não', ' 1 ', '', 'yes']) ops.push(['flag', v]);
  ops.push(['flag', true], ['flag', false], ['flag', 0], ['flag', 1]);
  for (const v of ['solid', ' solid ', 'Solid', 'outro', '']) {
    ops.push(['choice', v, A.ESTILOS_TOPO, 'gradient'], ['choice', v, ['solid', 'dark'], 'x']);
  }
  const textos = [
    'Olá <b>mundo</b>',
    '  linha\nquebrada\tcom tab  ',
    '<script>alert(1)</script>texto',
    'emoji 😀 no meio',
    'a'.repeat(300),
    '😀'.repeat(130),
    '<p onclick="x">par</p> e <br/> quebra',
    'menor < maior > e & comercial',
    '',
  ];
  for (const t of textos) ops.push(['text', t, 120], ['text', t, 5]);

  it(`${ops.length} chamadas dão o mesmo resultado (luminância com tolerância de 1e-12)`, () => {
    const [php] = consultarAparenciaPhp<unknown[]>([{ tipo: 'tokens', ops }]);
    const fs: Record<string, (...a: never[]) => unknown> = {
      isColor: A.ehCor,
      color: A.cor,
      int: A.inteiro,
      choice: A.escolha,
      flag: A.marcador,
      text: (v: string, max: number) => A.textoSimples(v, max, semTagsPhp),
      rgb: A.rgb,
      rgbTriplet: A.trinca,
      shade: A.sombrear,
      mix: A.misturar,
      luminance: A.luminancia,
      contrastRatio: A.razaoDeContraste,
      contrastColor: A.corDeTexto,
      isDark: A.ehEscura,
      contrastReport: A.relatorioDeContraste,
      lightenFor: A.clarearAteContraste,
    };
    for (const [i, [nome, ...args]] of ops.entries()) {
      const ts = (fs[nome] as (...a: unknown[]) => unknown)(...args);
      const esperado = php![i];
      const rotulo = `${nome}(${JSON.stringify(args)})`;
      if (nome === 'luminance' || nome === 'contrastRatio') {
        expect(Math.abs((ts as number) - (esperado as number)), rotulo).toBeLessThan(1e-12);
      } else if (nome === 'contrastReport') {
        const { ratio, ...resto } = ts as Aparencia.Relatorio;
        const { ratio: ratioPhp, ...restoPhp } = esperado as Aparencia.Relatorio;
        expect(Math.abs(ratio - ratioPhp), rotulo).toBeLessThan(0.011);
        expect(resto, rotulo).toEqual(restoPhp);
      } else {
        expect(ts, rotulo).toEqual(esperado);
      }
    }
  });
});

describe('paleta clara e escura × Branding::palette (AP13)', () => {
  const r = sorteador(4242);
  const casos: Partial<ValoresMarca>[] = [
    {},
    { primary: '#1b7f5a', accent: '#0d6efd', body_bg: '#f3f8f5' },
    { primary: '#0f766e', accent: '#f59e0b', topbar_style: 'solid', sidebar_text: '#475569' },
    { topbar_style: 'dark', sidebar_bg: '#1f2937', sidebar_text: '#cbd5e1', body_bg: '#111827' },
    { topbar_style: 'light' },
    { topbar_bg: '#ffc107' },
    { primary: '#ABC', accent: '#12345' },
    { dark_body_bg: '#000000', dark_sidebar_bg: '#ffffff', dark_primary: '#ffeb3b' },
    { dark_primary: 'invalida', theme_mode: 'escuro' },
    { dark_primary: '#0D5C8F', theme_mode: 'escuro' },
    { primary: '#ABC', dark_primary: '#aabbcc', topbar_bg: '#abc' },
    { radius: '30', sidebar_width: '100', topbar_height: '200', font: 'georgia', density: 'compact' },
    { shadow: 'destacada', font_size: 'abc', login_card_width: '9999', font: 'nao-existe' },
  ];
  for (let i = 0; i < 300; i++) casos.push(marcaSorteada(r));

  it(`${casos.length} conjuntos × 2 modos: mesmas variáveis, na mesma ordem`, () => {
    const php = consultarAparenciaPhp<Record<string, string>>(
      casos.flatMap((v) => [
        { tipo: 'paleta', valores: comoNoApp(v), escuro: false },
        { tipo: 'paleta', valores: comoNoApp(v), escuro: true },
      ]),
    );
    for (const [i, v] of casos.entries()) {
      const b = completo(v);
      for (const [j, escuro] of [false, true].entries()) {
        const ts = A.paleta(b, escuro);
        const esperado = php[i * 2 + j]!;
        expect(Object.keys(ts), `ordem ${i}/${escuro}`).toEqual(Object.keys(esperado));
        expect(ts, `conjunto ${i} ${JSON.stringify(v)} escuro=${escuro}`).toEqual(esperado);
      }
    }
  });

  it('o bloco de variáveis (cssDaMarca) é byte a byte o do cssVariables, nos 3 modos × alternador', () => {
    const conjuntos: Partial<ValoresMarca>[] = [];
    for (const modo of ['claro', 'escuro', 'auto', 'outro']) {
      for (const alternador of ['0', '1']) {
        conjuntos.push({ theme_mode: modo, theme_toggle: alternador });
        conjuntos.push({ ...marcaSorteada(r), theme_mode: modo, theme_toggle: alternador });
      }
    }
    for (let i = 0; i < 40; i++) conjuntos.push(marcaSorteada(r));
    const php = consultarAparenciaPhp<string>(conjuntos.map((v) => ({ tipo: 'css', valores: comoNoApp(v) })));
    for (const [i, v] of conjuntos.entries()) {
      expect(A.cssDaMarca(completo(v), null), JSON.stringify(v)).toBe(php[i]);
    }
  });

  it('XA36: a primária no escuro igual à primária — o PHP a mantém (2,5:1), o app clareia como vazia', () => {
    const iguais: Partial<ValoresMarca>[] = [
      { dark_primary: '#0d5c8f' },
      { dark_primary: ' #0D5C8F ' },
      { primary: '#abc', dark_primary: '#aabbcc' },
    ];
    const php = consultarAparenciaPhp<Record<string, string>>(
      iguais.flatMap((v) => [
        { tipo: 'paleta', valores: v, escuro: true },
        { tipo: 'paleta', valores: { ...v, dark_primary: '' }, escuro: true },
      ]),
    );
    for (const [i, v] of iguais.entries()) {
      const b = completo(v);
      const fixada = php[i * 2]!;
      const vazia = php[i * 2 + 1]!;
      expect(fixada['--portal-primary'], JSON.stringify(v)).toBe(A.cor(b.primary));
      expect(A.paleta(b, true), JSON.stringify(v)).toEqual(vazia);
      expect(A.razaoDeContraste(A.paleta(b, true)['--portal-primary']!, '#0f172a')).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});

describe('validação campo a campo × Branding::normalizeField / normalizeAll (AP40–AP42)', () => {
  const r = sorteador(777);
  const brutos = [
    '',
    '   ',
    '#ABC',
    ' #AbCdEf ',
    '#12345',
    'red',
    '1',
    '0',
    'on',
    'abc',
    '12px',
    '-3',
    '1e1',
    '999',
    'solid',
    'gradient',
    'auto',
    'escuro',
    'lado_a_lado',
    'lista',
    '3',
    'warning',
    'inter',
    'georgia',
    'uploads/branding/x.png',
    '<b>negrito</b><script>x</script>',
    'a'.repeat(130),
    '😀'.repeat(310),
    '.x{color:red} @import url(http://mal); .y{background:url(javascript:1)}',
    `${'.a{color:red}'.repeat(1400)}.b{color:blue`,
  ];
  const chaves = [...A.CHAVES_MARCA, 'chave_desconhecida'];

  it('cada chave × cada bruto × atual vazio/preenchido', () => {
    const casos: [string, string, string][] = [];
    for (const k of chaves) {
      for (const b of brutos) {
        casos.push([k, b, '']);
        if (r() < 0.3)
          casos.push([
            k,
            b,
            escolher(r, ['#123456', 'solid', '10', 'x', 'uploads/branding/logo_0123456789ab.png']),
          ]);
      }
    }
    const [php] = consultarAparenciaPhp<string[]>([{ tipo: 'normalizeField', casos }]);
    for (const [i, [k, b, at]] of casos.entries()) {
      expect(
        A.normalizarCampo(k, b, at, FILTROS),
        `${k} ← ${JSON.stringify(b).slice(0, 60)} (atual ${at})`,
      ).toBe(php![i]);
    }
  });

  it('normalizeAll: conjunto inteiro a partir dos padrões, imagens do gravado', () => {
    const gravados = {
      logo: 'uploads/branding/logo_0123456789ab.png',
      favicon: 'uploads/branding/favicon_0123456789ab.ico',
    };
    const entradas: Record<string, string>[] = [
      {},
      { primary: '#ABC', logo: 'http://mal/x.png', radius: '99', custom_css: '.a{color:red}' },
      {
        theme_mode: 'auto',
        font_size: '',
        login_card_width: '0',
        home_message: '<p>oi</p><img src=x onerror=1>',
      },
    ];
    for (let i = 0; i < 60; i++) {
      const e: Record<string, string> = {};
      for (const k of chaves) if (r() < 0.4) e[k] = escolher(r, brutos);
      entradas.push(e);
    }
    const php = consultarAparenciaPhp<ValoresMarca>(
      entradas.map((e) => ({ tipo: 'normalizeAll', entrada: e, gravados })),
    );
    const imagens = completo(gravados);
    for (const [i, e] of entradas.entries()) {
      expect(A.normalizarTudo(e, imagens, FILTROS), JSON.stringify(e).slice(0, 200)).toEqual(php[i]);
    }
  });
});

describe('herança dos tokens × Tokens::resolve/brand/printPalette (AP10, AP11)', () => {
  it('com e sem as chaves print.* gravadas', async () => {
    const valores: Partial<ValoresMarca> = {
      primary: '#1b7f5a',
      font: 'georgia',
      radius: '12',
      body_bg: '#f3f8f5',
    };
    const resolver: [string, string, string][] = [];
    for (const escopo of ['mail', 'print', 'birthday', 'label', 'outro', 'brand']) {
      for (const chave of [
        'primary',
        'accent',
        'text',
        'surface',
        'body_bg',
        'font',
        'radius',
        'density',
        'nada',
      ]) {
        resolver.push([escopo, chave, ''], [escopo, chave, '  ']);
      }
      resolver.push([escopo, 'primary', ' #abc ']);
    }
    const brand = [
      'primary',
      'accent',
      'text',
      'surface',
      'body_bg',
      'font',
      'radius',
      'name',
      'logo',
      'nada',
    ];
    const overrides = [
      {},
      { primary: '#ABC' },
      { primary: 'x', text: '#111', surface: '#000' },
      { font: 'Arial' },
    ];
    for (const gravadas of [
      {},
      {
        'print.primary': '#ff0000',
        'print.text': ' #222222 ',
        'print.font': 'Verdana',
        'mail.primary': '#00ff00',
      },
      { 'print.primary': '   ', 'print.text': 'nao-e-cor' },
    ] as Record<string, string>[]) {
      await apagarSettings(banco.db, 'print.', 'mail.');
      await definirSettings(banco.db, gravadas);
      const [php] = consultarAparenciaPhp<{ resolvidos: string[]; brand: string[]; impressao: unknown[] }>([
        { tipo: 'heranca', valores, resolver, brand, overrides },
      ]);
      const fonte: Aparencia.FonteDeTokens = {
        valores: completo(valores),
        lerSetting: (k) => (Object.hasOwn(gravadas, k) ? gravadas[k] : undefined),
      };
      expect(resolver.map(([e, c, p]) => A.resolverToken(e, c, p, fonte))).toEqual(php!.resolvidos);
      expect(brand.map((k) => A.tokenDaMarca(k, fonte.valores))).toEqual(php!.brand);
      expect(overrides.map((o) => A.paletaDeImpressao(o, fonte))).toEqual(php!.impressao);
    }
    await apagarSettings(banco.db, 'print.', 'mail.');
  });
});

describe('a marca em uso × Branding (topo, logos, nome, CSS livre, folha, manifesto, avisos)', () => {
  const r = sorteador(9090);
  const imagens = [
    '',
    'uploads/branding/logo_0123456789ab.png',
    'uploads/branding/logo_light_0123456789ab.svg',
    'uploads/branding/favicon_0123456789ab.ico',
    'uploads/branding/login_bg_0123456789ab.jpg',
  ];
  const conjuntos: Partial<ValoresMarca>[] = [
    {},
    {
      name: 'Hospital Fictício',
      short_name: 'HF',
      logo: imagens[1]!,
      logo_light: imagens[2]!,
      topbar_style: 'dark',
    },
    { logo: imagens[1]!, topbar_style: 'light', favicon: imagens[3]!, login_bg: imagens[4]! },
    { logo: imagens[1]!, topbar_bg: '#ffc107', custom_css: '.a{color:red}' },
    { custom_css: '  .a{color:red}  ', body_bg: '' },
    { custom_css: '.a{background:url(javascript:alert(1))} @import "x.css";' },
    { custom_css: ".x{background:url('uploads/branding/login_bg_0123456789ab.jpg')}" },
    { sidebar_text: '#cccccc', sidebar_bg: '#dddddd', primary: '#eeeeee', body_bg: '#ffffff' },
    { sidebar_text: '#777777', sidebar_bg: '#ffffff', primary: '#888888', body_bg: '#ffffff' },
    { sidebar_text: 'x', sidebar_bg: '#000' },
  ];
  for (let i = 0; i < 40; i++) {
    conjuntos.push({
      ...marcaSorteada(r),
      logo: escolher(r, imagens),
      logo_light: escolher(r, imagens),
      favicon: escolher(r, imagens),
      login_bg: escolher(r, imagens),
      name: escolher(r, ['', 'Unidade Fictícia', '  ']),
      short_name: escolher(r, ['', 'UF']),
    });
  }

  it(`${conjuntos.length} conjuntos dão os mesmos valores derivados`, async () => {
    const [linha] = (await banco.db.execute(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'org_name'`,
    )) as unknown as [{ v: string | null }[]];
    const orgName = (linha[0]?.v ?? '').trim();
    const php = consultarAparenciaPhp<Record<string, unknown>>(
      conjuntos.map((v) => ({ tipo: 'marca', valores: comoNoApp(v) })),
    );
    for (const [i, parcial] of conjuntos.entries()) {
      const v = completo(parcial);
      const p = php[i]!;
      const rotulo = JSON.stringify(parcial).slice(0, 200);
      const nome = nomeDe(v, orgName, 'Portal Corporativo');
      const livre = cssLivre(v.custom_css);
      const fundo = urlDaImagem(CONFIG_URL, v.login_bg);
      expect(
        {
          topbarIsDark: A.topoEscuro(v),
          topbarSolidColor: A.corSolidaDoTopo(v),
          topbarLogoUrl: logoDoTopo(CONFIG_URL, v) ?? '',
          logoUrl: urlDaImagem(CONFIG_URL, v.logo) ?? '',
          faviconUrl: urlDaImagem(CONFIG_URL, v.favicon) ?? '',
          loginBgUrl: fundo ?? '',
          name: nome,
          shortName: nomeCurtoDe(v, nome),
          customCss: livre.servido,
          customCssVersion: livre.versao,
          customCssFiltrado: livre.filtradoAoServir,
          css: A.cssDaMarca(v, fundo),
        },
        rotulo,
      ).toEqual({
        topbarIsDark: p.topbarIsDark,
        topbarSolidColor: p.topbarSolidColor,
        topbarLogoUrl: p.topbarLogoUrl,
        logoUrl: p.logoUrl,
        faviconUrl: p.faviconUrl,
        loginBgUrl: p.loginBgUrl,
        name: p.name,
        shortName: p.shortName,
        customCss: p.customCss,
        customCssVersion: p.customCssVersion,
        customCssFiltrado: p.customCssFiltrado,
        css: p.css,
      });
      // Manifesto: os campos que não dependem do endereço do app (start_url/scope
      // apontam para o /app no Node — §5).
      const m = p.manifest as Record<string, unknown>;
      expect(
        {
          name: nome,
          short_name: nomeCurtoDe(v, nome),
          background_color: v.body_bg || A.PADROES_MARCA.body_bg,
          theme_color: A.corSolidaDoTopo(v),
          display: 'standalone',
          lang: 'pt-BR',
          dir: 'ltr',
        },
        rotulo,
      ).toEqual({
        name: m.name,
        short_name: m.short_name,
        background_color: m.background_color,
        theme_color: m.theme_color,
        display: m.display,
        lang: m.lang,
        dir: m.dir,
      });
      // Avisos de contraste: o texto de cada <li> do HTML do PHP.
      const html = p.avisosContraste as string;
      const itens = [...html.matchAll(/<li>(.*?)<\/li>/g)].map((x) =>
        x[1]!
          .replace(/&#039;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&amp;/g, '&'),
      );
      expect(
        avisosDeContraste(v).map((a) => a.texto),
        rotulo,
      ).toEqual(itens);
    }
  });

  it('o limite de envio da tela e o trecho de antes da primeira pintura', () => {
    const php = consultarAparenciaPhp<Record<string, unknown>>([
      { tipo: 'marca', valores: {} },
      { tipo: 'marca', valores: { theme_toggle: '1', sidebar_mode: 'recolhivel' } },
    ]);
    expect(php[0]!.limiteDeEnvio).toBe(`${A.umaCasaComVirgula(A.LIMITES.imagemBytes / 1048576)} MB`);
    // O PHP só escreve o trecho com o alternador, o automático ou o menu
    // recolhível; o app serve o arquivo completo sempre (sem regra na folha,
    // o atributo não muda nada). Com os dois ligados, o texto é o mesmo.
    expect(php[0]!.bootScript).toBe('');
    expect(php[1]!.bootScript).toBe(`<script>${TEMA_INICIAL_JS.trimEnd()}</script>`);
  });
});

describe('temas × Core\\Themes (AP49, AP50, AP54)', () => {
  it('os 7 temas prontos têm o mesmo values_json do seedPresets', () => {
    const [php] = consultarAparenciaPhp<Record<string, string>>([{ tipo: 'presetsJson' }]);
    const ts = Object.fromEntries(
      Object.entries(A.TEMAS_PRONTOS).map(([k, p]) => [
        k,
        jsonSemBarras({ ...A.PADROES_MARCA, ...p.valores }),
      ]),
    );
    expect(ts).toEqual(php);
  });

  it('valores, bolinhas e amostra de JSONs bons, ruins e estranhos', () => {
    const jsons = [
      '{}',
      '[]',
      'nao-e-json',
      '"texto"',
      '{"primary":"#ABC","accent":"azul","body_bg":"#fff","outra":"x"}',
      '{"primary":["#abc"],"accent":{"a":1},"body_bg":null}',
      '{"primary":true,"radius":12,"font_size":15.5,"theme_mode":"auto","theme_toggle":false}',
      '{"theme_mode":"escuro","custom_css":".a{color:red}","home_message":"<p>oi</p><script>x</script>"}',
      jsonSemBarras({
        ...A.PADROES_MARCA,
        ...A.TEMAS_PRONTOS[Object.keys(A.TEMAS_PRONTOS)[0] as keyof typeof A.TEMAS_PRONTOS].valores,
      }),
      '{"radius":1e25,"sidebar_width":"200px","logo":"uploads/branding/logo_0123456789ab.png"}',
    ];
    const [php] = consultarAparenciaPhp<{ valores: unknown; bolinhas: string[]; amostra: ValoresMarca }[]>([
      { tipo: 'temaValores', jsons },
    ]);
    for (const [i, json] of jsons.entries()) {
      const p = php![i]!;
      // O número lido guarda o texto em que veio (NumeroJson, revisão 1 fid1-03);
      // como dado, é o mesmo do PHP.
      const v = semNumeroJson(valoresDoTema(json)) as Record<string, unknown>;
      // json_decode do PHP devolve [] para objeto vazio e lista; o filtro também.
      expect(Object.keys(v).length === 0 ? [] : v, json).toEqual(p.valores);
      expect(bolinhasDoTema(json), json).toEqual(p.bolinhas);
      expect(amostraDoTema(json, A.PADROES_MARCA, FILTROS), json).toEqual(p.amostra);
    }
  });
});
