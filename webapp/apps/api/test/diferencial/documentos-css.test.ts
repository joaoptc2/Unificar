/**
 * Diferencial do filtro de CSS: sanitizarCss/cssMudaria × CssSanitizer::clean
 * e wouldChange do PHP, e sanitizarCssDoLayout/cssDoLayoutSeraFiltrado ×
 * CssSanitizer::cleanLayout e layoutWouldChange (o filtro do CSS adicional
 * dos layouts, que o PHP passou a ter na correção da divergência D3), no
 * corpus e em milhares de casos aleatórios com semente fixa; e as
 * propriedades do filtro do layout (nada de url() externa, nem com tab no
 * endereço, nem image-set()/src()/image(), que aceitam endereço em string).
 */
import { describe, expect, it } from 'vitest';
import {
  cssDoLayoutSeraFiltrado,
  cssMudaria,
  sanitizarCss,
  sanitizarCssDoLayout,
  trimPhp,
} from '@unificar/documentos';
import { consultarPhp } from '../apoio/php';
import { CORPUS_CSS } from './corpus/css';
import { Sorteio, cssAleatorio } from './corpus/gerador';

type RespostaPhp = { ok: string } | { erro: string };

/**
 * Os endereços de url(...) como o tokenizador CSS do navegador os vê:
 * strings fora de url() são puladas; dentro de url(), string ou texto até ')'.
 */
function urlsDoCss(css: string): string[] {
  const urls: string[] = [];
  const fimString = (i: number) => {
    const aspa = css[i];
    let j = i + 1;
    while (j < css.length && css[j] !== aspa && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
    return j;
  };
  let i = 0;
  while (i < css.length) {
    const c = css[i]!;
    if (c === '"' || c === "'") {
      i = fimString(i) + 1;
    } else if (c === '\\') {
      i += 2;
    } else if (css.slice(i, i + 4).toLowerCase() === 'url(') {
      let j = i + 4;
      while (/\s/.test(css[j] ?? '')) j++;
      if (css[j] === '"' || css[j] === "'") {
        const f = fimString(j);
        urls.push(css.slice(j + 1, f));
        i = f + 1;
      } else {
        const f = css.indexOf(')', j);
        const u = css.slice(j, f < 0 ? css.length : f).trimEnd();
        // Sem aspas, ' " ( ou espaço no meio fazem um "bad-url": nada é buscado.
        if (!/['"(\s]/.test(u)) urls.push(u);
        i = f < 0 ? css.length : f + 1;
      }
    } else {
      i++;
    }
  }
  return urls;
}

const aleatorios = (() => {
  const s = new Sorteio(31337);
  return Array.from({ length: 4000 }, () => cssAleatorio(s));
})();
/**
 * Casos que pegaram diferenças de leitura entre o JavaScript e o PHP no
 * filtro do layout: o toLowerCase() do JavaScript muda o comprimento de
 * "İ" (as posições da busca de "url(" deixavam de ser as do texto), o \s do
 * JavaScript inclui U+00A0, e escapes/urls sem fechamento no fim do texto.
 */
const ESPECIAIS = [
  "İa{background:url('//terceiro.exemplo/x?)')}",
  "İİa{background:url('//terceiro.exemplo/x?)')}",
  'İİİa{background:url(//terceiro.exemplo/x?\u00a0)}',
  'a{background:url(/x\u00a0y)}',
  'a{background:url(//terceiro.exemplo\u00a0)}',
  "a{b:url('/x'",
  'a{b:url(/x',
  'a{b:url(  "/x" )}',
  '\\d800 a{}',
  'a{}\\',
  'a{}\\\\',
  'url(' + 'url('.repeat(3000),
];
const entradas = [...CORPUS_CSS, ...aleatorios, ...ESPECIAIS];
const [php, phpLayout, phpLayoutMudaria] = consultarPhp<unknown[]>([
  { tipo: 'cssClean', valores: entradas },
  { tipo: 'cssCleanLayout', valores: entradas },
  { tipo: 'cssLayoutWouldChange', valores: entradas },
]) as unknown as [RespostaPhp[], RespostaPhp[], boolean[]];

/** O texto devolvido pelo PHP (o harness devolve { erro } se o PHP lançar). */
const ok = (r: RespostaPhp) => ('ok' in r ? r.ok : `<<lançou ${r.erro}>>`);

describe('CssSanitizer::clean × sanitizarCss', () => {
  it(`${entradas.length} casos: texto idêntico`, () => {
    const diferencas: { i: number; entrada: string; ts: string; php: string }[] = [];
    entradas.forEach((css, i) => {
      const ts = sanitizarCss(css);
      if (ts !== ok(php[i]!)) diferencas.push({ i, entrada: css, ts, php: ok(php[i]!) });
    });
    expect(diferencas.slice(0, 3)).toEqual([]);
  });

  it('escape de surrogate: o PHP e o porte descartam o escape (antes o PHP lançava TypeError, D18)', () => {
    const comSurrogate = entradas.filter((c) => /\\d[89a-f][0-9a-f]{2}/i.test(c));
    expect(comSurrogate.length).toBeGreaterThan(0);
    for (const css of comSurrogate) {
      const i = entradas.indexOf(css);
      expect(php[i]).toEqual({ ok: sanitizarCss(css) });
    }
    expect(sanitizarCss('a{content:"\\d800"}')).toBe('a{content:""}');
  });

  it('qualquer "<" ou ">" esvazia o CSS no PHP — o porte reproduz', () => {
    expect(sanitizarCss('.a > p { color: red }')).toBe('');
    expect(sanitizarCss('.a p { color: red }')).toBe('.a p { color: red }');
  });

  it('wouldChange', () => {
    const amostra = entradas.slice(0, 1500);
    const [w] = consultarPhp<boolean[]>([{ tipo: 'cssWouldChange', valores: amostra }]);
    expect(amostra.map(cssMudaria)).toEqual(w);
  });

  it('sem tempo quadrático: 30 mil "url(" sem fechamento', () => {
    const t0 = Date.now();
    sanitizarCss('a{b:' + 'url('.repeat(30_000) + '}');
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('CssSanitizer::cleanLayout × sanitizarCssDoLayout (D3 corrigido no PHP)', () => {
  it(`${entradas.length} casos: texto idêntico`, () => {
    const diferencas: { i: number; entrada: string; ts: string; php: string }[] = [];
    entradas.forEach((css, i) => {
      const ts = sanitizarCssDoLayout(css);
      if (ts !== ok(phpLayout[i]!)) diferencas.push({ i, entrada: css, ts, php: ok(phpLayout[i]!) });
    });
    expect(diferencas.slice(0, 3)).toEqual([]);
  });

  it('layoutWouldChange × cssDoLayoutSeraFiltrado', () => {
    expect(entradas.map(cssDoLayoutSeraFiltrado)).toEqual(phpLayoutMudaria);
  });

  it('"İ" antes do url( não desloca a busca (toLowerCase do JavaScript muda o comprimento)', () => {
    for (const css of ESPECIAIS.slice(0, 3)) {
      expect(sanitizarCssDoLayout(css)).not.toContain('terceiro');
    }
  });

  it('sem tempo quadrático: 30 mil "url(" sem fechamento', () => {
    const t0 = Date.now();
    sanitizarCssDoLayout('a{b:' + 'url('.repeat(30_000) + '}');
    sanitizarCssDoLayout('İ'.repeat(5_000) + "url('".repeat(10_000));
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('filtro do CSS adicional do layout × CssSanitizer::clean (Aparência)', () => {
  // As voltas são as mesmas desde 08/12/2026 (CssSanitizer::filtrar). A única
  // diferença é o fim: o layout escapa '<' e mantém '>'; o clean esvazia o
  // texto que tiver qualquer um dos dois (comportamento herdado).
  it('o clean é o filtro do layout, vazio quando sobra "<" ou ">"', () => {
    entradas.forEach((css) => {
      const layout = sanitizarCssDoLayout(css);
      // O texto filtrado não tem barra invertida (os escapes são decodificados
      // até estabilizar): "\3c" na saída do layout só vem de um '<' (o espaço
      // do escape some no trim quando ele é o último).
      const esperado = layout.includes('\\3c') || layout.includes('>') ? '' : layout;
      expect(sanitizarCss(css)).toBe(esperado);
    });
  });

  it('decodifica todos os escapes antes de decidir (u\\rl( e @\\import, também na Aparência)', () => {
    expect(sanitizarCss('a{background:u\\rl(http://terceiro.exemplo/x.png)}')).toBe('a{background:none}');
    expect(sanitizarCssDoLayout('a{background:u\\rl(http://terceiro.exemplo/x.png)}')).toBe(
      'a{background:none}',
    );
    expect(sanitizarCss('@\\import "http://x/a.css"; a{}')).toBe('a{}');
    expect(sanitizarCssDoLayout('@\\import "http://x/a.css"; a{}')).toBe('a{}');
    expect(sanitizarCssDoLayout('\\</style75rl(http://x)')).not.toMatch(/url\(\s*['"]?http/);
  });

  it('url( como o navegador lê: ")" dentro de aspas e url sem fechamento no fim do texto', () => {
    // A regex antiga do clean não casava nenhum dos dois, e o texto passava como estava.
    expect(sanitizarCss("a{background:url('//terceiro.exemplo/x?)')}")).not.toContain('terceiro');
    expect(sanitizarCss('a{background:url(//terceiro.exemplo/x.png')).toBe('a{background:none');
    expect(sanitizarCssDoLayout("a{background:url('//terceiro.exemplo/x?)')}")).not.toContain('terceiro');
    expect(sanitizarCssDoLayout('a{background:url(//terceiro.exemplo/x.png')).toBe('a{background:none');
    expect(sanitizarCssDoLayout("a{background:url('/uploads/x.png')}")).toBe(
      "a{background:url('/uploads/x.png')}",
    );
  });

  it('Aparência: as três formas do verificador (08/12/2026) não buscam mais nada fora, no PHP e no porte', () => {
    const achados = [
      '@\\import "https://ext.test/ap.css"; body{color:red}',
      'body{background-image:image-set("https://ext.test/ap.png" 1x)}',
      'body{background:u\\rl(https://ext.test/ap2.png)}',
    ];
    const esperado = ['body{color:red}', 'body{background-image:none}', 'body{background:none}'];
    const [noPhp] = consultarPhp<RespostaPhp[]>([{ tipo: 'cssClean', valores: achados }]);
    expect(noPhp!.map(ok)).toEqual(esperado);
    expect(achados.map(sanitizarCss)).toEqual(esperado);
    // CSS legítimo da Aparência continua igual.
    for (const css of [
      ":root{--cor:#0d5c8f} .navbar{background:var(--cor) url('/uploads/fundo.png')}",
      '@media (max-width:600px){.x{display:none}}',
    ]) {
      expect(sanitizarCss(css)).toBe(css);
    }
  });

  it('image-set() e tab no endereço (achados do verificador): nada externo passa; o clean da Aparência também barra o tab', () => {
    const achados = [
      'a{background-image:image-set("https://terceiro.exemplo/imgset.png" 1x)}',
      "b{background-image:-webkit-image-set('//terceiro.exemplo/wk.png' 1x)}",
      'i{background:url("/\t/terceiro.exemplo/tab.png")}',
      "body{cursor:url('/\\9/terceiro.exemplo/cursor.cur'),auto}",
      "@font-face{font-family:Vf;src:url('/\\9/terceiro.exemplo/fonte.woff')}",
    ];
    expect(achados.map(sanitizarCssDoLayout)).toEqual([
      'a{background-image:none}',
      'b{background-image:none}',
      'i{background:none}',
      'body{cursor:none,auto}',
      '@font-face{font-family:Vf;src:none}',
    ]);
    // A mesma saída no PHP (o corpus inteiro é comparado no primeiro teste).
    const [noPhp] = consultarPhp<RespostaPhp[]>([{ tipo: 'cssCleanLayout', valores: achados }]);
    expect(noPhp!.map(ok)).toEqual(achados.map(sanitizarCssDoLayout));
    expect(sanitizarCss("a{b:url('/\\9/terceiro.exemplo/x')}")).toBe('a{b:none}');
    // Tab no meio de um endereço interno continua interno (o navegador o apaga).
    expect(sanitizarCssDoLayout("a{background:url('/up\\9loads/x.png')}")).toBe(
      "a{background:url('/up\tloads/x.png')}",
    );
    // image-set só com endereços internos também vira none (a função inteira sai).
    expect(sanitizarCssDoLayout('a{background:image-set(url("/uploads/a.png") 1x)}b{color:red}')).toBe(
      'a{background:none}b{color:red}',
    );
  });

  it('preserva o combinador ">" e escapa "<"', () => {
    expect(sanitizarCssDoLayout('.doc-content > p { margin: 0 }')).toBe('.doc-content > p { margin: 0 }');
    expect(sanitizarCssDoLayout('a::before { content: "a<b" }')).toBe('a::before { content: "a\\3c b" }');
  });

  it('nunca deixa passar </style, @import, expression( ou url() externa, por mais voltas que o texto dê (layout e Aparência)', () => {
    for (const y of entradas.flatMap((css) => [sanitizarCssDoLayout(css), sanitizarCss(css)])) {
      expect(y).not.toContain('</style');
      expect(y).not.toContain('<');
      expect(y).not.toContain('@import');
      expect(y).not.toContain('expression(');
      expect(y).not.toContain('javascript:');
      // Funções em que uma string vale como endereço.
      expect(y).not.toMatch(/(?:^|[^a-z0-9_\-\u0080-\uffff])(?:-[a-z0-9]+-)?(?:image-set|image|src)\(/i);
      for (const u of urlsDoCss(y)) {
        // O leitor de endereços do navegador apaga tab e quebras de linha.
        expect(
          u
            .replace(/[\t\n\r]/g, '')
            .replace(/\\/g, '/')
            .trimStart(),
        ).not.toMatch(/^(\/\/|[a-z][a-z0-9+.-]*:(?!image\/))/);
      }
    }
  });

  it('idempotente', () => {
    for (const css of entradas) {
      const y = sanitizarCssDoLayout(css);
      expect(sanitizarCssDoLayout(y)).toBe(trimPhp(y));
      const a = sanitizarCss(css);
      expect(sanitizarCss(a)).toBe(trimPhp(a));
    }
  });
});
