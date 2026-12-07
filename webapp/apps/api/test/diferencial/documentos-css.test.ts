/**
 * Diferencial do filtro de CSS: sanitizarCss/cssMudaria × CssSanitizer::clean
 * e wouldChange do PHP, no corpus e em milhares de casos aleatórios com
 * semente fixa; e as propriedades do filtro do CSS adicional dos layouts
 * (sanitizarCssDoLayout, divergência D3).
 */
import { describe, expect, it } from 'vitest';
import { cssMudaria, sanitizarCss, sanitizarCssDoLayout, trimPhp } from '@unificar/documentos';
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
const entradas = [...CORPUS_CSS, ...aleatorios];
const [php] = consultarPhp<RespostaPhp[]>([{ tipo: 'cssClean', valores: entradas }]);

/** Escape de "surrogate" (\d800...): no PHP o callback devolve false e lança TypeError. */
const lancaNoPhp = (r: RespostaPhp) => 'erro' in r;

describe('CssSanitizer::clean × sanitizarCss', () => {
  it(`${entradas.length} casos: texto idêntico (fora os que lançam TypeError no PHP)`, () => {
    const diferencas: { i: number; entrada: string; ts: string; php: RespostaPhp }[] = [];
    entradas.forEach((css, i) => {
      const p = php![i]!;
      if (lancaNoPhp(p)) return;
      const ts = sanitizarCss(css);
      if (ts !== p.ok) diferencas.push({ i, entrada: css, ts, php: p });
    });
    expect(diferencas.slice(0, 3)).toEqual([]);
  });

  it('escape de surrogate: o PHP lança TypeError (erro 500 na Aparência); o porte não lança', () => {
    const lancam = entradas.filter((_c, i) => lancaNoPhp(php![i]!));
    expect(lancam.length).toBeGreaterThan(0);
    for (const css of lancam) {
      expect(css.toLowerCase()).toMatch(/\\d[89a-f][0-9a-f]{2}/);
      expect(() => sanitizarCss(css)).not.toThrow();
    }
  });

  it('qualquer "<" ou ">" esvazia o CSS no PHP — o porte reproduz', () => {
    expect(sanitizarCss('.a > p { color: red }')).toBe('');
    expect(sanitizarCss('.a p { color: red }')).toBe('.a p { color: red }');
  });

  it('wouldChange', () => {
    const amostra = entradas.filter((_c, i) => !lancaNoPhp(php![i]!)).slice(0, 1500);
    const [w] = consultarPhp<boolean[]>([{ tipo: 'cssWouldChange', valores: amostra }]);
    expect(amostra.map(cssMudaria)).toEqual(w);
  });

  it('sem tempo quadrático: 30 mil "url(" sem fechamento', () => {
    const t0 = Date.now();
    sanitizarCss('a{b:' + 'url('.repeat(30_000) + '}');
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('filtro do CSS adicional do layout (D3)', () => {
  // Diferenças esperadas, todas no sentido de filtrar mais: '<' e '>' (o PHP
  // esvazia tudo), escapes não hexadecimais e url(...) que a regex do PHP não
  // reconhece (lidos como o navegador lê — ver o teste seguinte).
  it('sem "<", ">", barra invertida nem url( fora do padrão, o resultado é o do PHP', () => {
    let comparados = 0;
    entradas.forEach((css, i) => {
      const p = php![i]!;
      if (lancaNoPhp(p) || /[<>\\]/.test(css) || /url\((?!')/i.test(p.ok) || /url\([^)]*$/i.test(css)) return;
      comparados++;
      expect(sanitizarCssDoLayout(css)).toBe(p.ok);
    });
    expect(comparados).toBeGreaterThan(500);
  });

  it('decodifica todos os escapes antes de decidir (no PHP, u\\rl( e @\\import passam)', () => {
    expect(sanitizarCss('a{background:u\\rl(http://terceiro.exemplo/x.png)}')).toContain('http://terceiro');
    expect(sanitizarCssDoLayout('a{background:u\\rl(http://terceiro.exemplo/x.png)}')).toBe(
      'a{background:none}',
    );
    expect(sanitizarCssDoLayout('@\\import "http://x/a.css"; a{}')).toBe('a{}');
    expect(sanitizarCssDoLayout('\\</style75rl(http://x)')).not.toMatch(/url\(\s*['"]?http/);
  });

  it('url( como o navegador lê: ")" dentro de aspas e url sem fechamento no fim do texto', () => {
    // A regex do PHP não casa nenhum dos dois, e o texto passa como está.
    expect(sanitizarCss("a{background:url('//terceiro.exemplo/x?)')}")).toContain('//terceiro');
    expect(sanitizarCss('a{background:url(//terceiro.exemplo/x.png')).toContain('//terceiro');
    expect(sanitizarCssDoLayout("a{background:url('//terceiro.exemplo/x?)')}")).not.toContain('terceiro');
    expect(sanitizarCssDoLayout('a{background:url(//terceiro.exemplo/x.png')).toBe('a{background:none');
    expect(sanitizarCssDoLayout("a{background:url('/uploads/x.png')}")).toBe(
      "a{background:url('/uploads/x.png')}",
    );
  });

  it('preserva o combinador ">" e escapa "<"', () => {
    expect(sanitizarCssDoLayout('.doc-content > p { margin: 0 }')).toBe('.doc-content > p { margin: 0 }');
    expect(sanitizarCssDoLayout('a::before { content: "a<b" }')).toBe('a::before { content: "a\\3c b" }');
  });

  it('nunca deixa passar </style, @import, expression( ou url() externa, por mais voltas que o texto dê', () => {
    for (const css of entradas) {
      const y = sanitizarCssDoLayout(css).toLowerCase();
      expect(y).not.toContain('</style');
      expect(y).not.toContain('<');
      expect(y).not.toContain('@import');
      expect(y).not.toContain('expression(');
      expect(y).not.toContain('javascript:');
      for (const u of urlsDoCss(y)) {
        expect(u.replace(/\\\\/g, '/').trimStart()).not.toMatch(/^(\/\/|[a-z][a-z0-9+.-]*:(?!image\/))/);
      }
    }
  });

  it('idempotente', () => {
    for (const css of entradas) {
      const y = sanitizarCssDoLayout(css);
      expect(sanitizarCssDoLayout(y)).toBe(trimPhp(y));
    }
  });
});
