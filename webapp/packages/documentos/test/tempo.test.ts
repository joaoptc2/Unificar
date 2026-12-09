/**
 * Tempo linear do sanitizador e dos filtros diante de sequências longas de
 * espaços (achado seg-01 da verificação do piloto). Duas fontes de tempo
 * quadrático tinham o mesmo gatilho: a regex "javascript:" do filtro rápido
 * (dois \s* seguidos depois de "href=") e o trimPhp (o ramo "[...]+$" da
 * regex, tentado em cada espaço do texto). Um documento com 64 mil espaços no
 * meio custava ~2 s por sanitização — e o texto sobrevive, então cada leitura
 * (a cópia pública sem login, o papel, o PDF, o editor) disparava de novo.
 *
 * Com o defeito, cada caso abaixo leva de 1,5 a 4 s; corrigido, poucos ms. O
 * limite de 250 ms deixa folga para uma máquina carregada sem deixar passar
 * o tempo quadrático. Cada caso mede a melhor de duas execuções.
 */
import { describe, expect, it } from 'vitest';
import {
  estiloPermitido,
  filtroRapido,
  renderizarPapel,
  sanitizarCss,
  sanitizarCssDoLayout,
  sanitizarHtml,
  strtrPhp,
  substituirVariaveis,
  trimPhp,
  urlPermitida,
  type AmbientePapel,
} from '../src';

const N = 64_000;
const ESPACOS = ' '.repeat(N);
const LIMITE_MS = 250;

function melhorTempo(f: () => unknown): number {
  let melhor = Infinity;
  for (let i = 0; i < 2; i++) {
    const t0 = performance.now();
    f();
    melhor = Math.min(melhor, performance.now() - t0);
  }
  return melhor;
}

const AMB: AmbientePapel = {
  org: 'Hospital de Teste',
  hoje: '09/12/2026',
  urlDe: (c) => `/${c}`,
  paleta: { primary: '#0d5c8f', on_primary: '#ffffff', text: '#212529', font: 'Arial, sans-serif' },
};

describe('tempo linear com 64 mil espaços internos (seg-01)', () => {
  const casos: [string, () => unknown][] = [
    ['trimPhp', () => trimPhp(`a${ESPACOS}b`)],
    ['trimPhp com tab e quebras', () => trimPhp(`a${' \t\n\r\0\x0B'.repeat(N / 6)}b`)],
    ['filtroRapido com href=', () => filtroRapido(`<p><a href=${ESPACOS}x</a></p>`)],
    ['filtroRapido com src=', () => filtroRapido(`<p><img src=${ESPACOS}x></p>`)],
    ['filtroRapido com href="', () => filtroRapido(`<p><a href="${ESPACOS}x</a></p>`)],
    ['filtroRapido com onclick=', () => filtroRapido(`<p onclick=${ESPACOS}x</p>`)],
    ['sanitizarHtml com href=', () => sanitizarHtml(`<p>a<a href=${ESPACOS}x</a></p>`)],
    ['sanitizarHtml com src=', () => sanitizarHtml(`<p>a<img src=${ESPACOS}x></p>`)],
    ['sanitizarHtml texto puro', () => sanitizarHtml(`<p>a${ESPACOS}x</p>`)],
    ['sanitizarHtml num atributo', () => sanitizarHtml(`<p title="a${ESPACOS}x" class="a${ESPACOS}b">t</p>`)],
    ['urlPermitida', () => urlPermitida(`a${ESPACOS}b`)],
    ['estiloPermitido', () => estiloPermitido(`color:red;${ESPACOS}x`)],
    ['sanitizarCssDoLayout', () => sanitizarCssDoLayout(`body{color:red;${ESPACOS}}`)],
    ['sanitizarCssDoLayout com url(', () => sanitizarCssDoLayout(`a{b:url(${ESPACOS}x}`)],
    ['sanitizarCss', () => sanitizarCss(`body{color:red;${ESPACOS}}`)],
  ];
  for (const [nome, f] of casos) {
    it(nome, () => {
      expect(melhorTempo(f)).toBeLessThan(LIMITE_MS);
    });
  }

  it('o texto com os espaços sobrevive à sanitização (é ele que fica gravado)', () => {
    expect(sanitizarHtml(`<p>a${ESPACOS}x</p>`)).toBe(`<p>a${ESPACOS}x</p>`);
    expect(trimPhp(`  a${ESPACOS}b \n`)).toBe(`a${ESPACOS}b`);
  });

  it('o papel inteiro: cabeçalho do layout, CSS adicional e capa com a armadilha', () => {
    const papel = () =>
      renderizarPapel(
        {
          titulo: 'Documento',
          layout: {
            pageSize: 'A4',
            orientation: 'portrait',
            marginTop: 20,
            marginRight: 15,
            marginBottom: 20,
            marginLeft: 15,
            headerHtml: `<p><a href=${ESPACOS}x</a>{{titulo}}</p>`,
            headerHeight: 15,
            footerHtml: `<p>a${ESPACOS}b</p>`,
            footerHeight: 10,
            customCss: `body{color:red;${ESPACOS}}`,
          },
          conteudoHtml: '<p>conteúdo</p>',
          capa: { layout: null, html: `<h1>a${ESPACOS}b</h1>` },
        },
        AMB,
      );
    expect(melhorTempo(papel)).toBeLessThan(LIMITE_MS * 2);
  });
});

describe('a regex "javascript:" reescrita casa o mesmo que a do PHP', () => {
  // A forma do PHP (#\s(href|src)\s*=\s*(["']?)\s*javascript:[^"'>\s]*\2#i), só
  // para comparar em textos curtos — nela o tempo quadrático não aparece.
  const S = '[ \\t\\n\\x0B\\f\\r]';
  const ANTIGA = new RegExp(
    `${S}(href|src)${S}*=${S}*(["']?)${S}*javascript:[^"'> \\t\\n\\x0B\\f\\r]*\\2`,
    'gi',
  );
  const PEDACOS = [
    ' ',
    '\t',
    '\n',
    'href',
    'SRC',
    'src',
    '=',
    '"',
    "'",
    'javascript:',
    'JavaScript:',
    'x',
    '>',
    'a',
  ];

  it('em 20 mil textos aleatórios, a saída do filtro rápido é a da regex antiga', () => {
    let semente = 12345;
    const aleatorio = () => {
      semente = (semente * 1103515245 + 12345) & 0x7fffffff;
      return semente;
    };
    for (let i = 0; i < 20_000; i++) {
      let t = '<a';
      const n = 1 + (aleatorio() % 12);
      for (let j = 0; j < n; j++) t += PEDACOS[aleatorio() % PEDACOS.length];
      // filtroRapido(t) aplica as quatro regex; num texto sem "<script" etc. e
      // sem " on…=", só a quarta muda alguma coisa.
      expect(filtroRapido(t)).toBe(t.replace(ANTIGA, ' $1="#"'));
    }
  });
});

/**
 * Item 26 do piloto: com as partes do layout no cache de sanitizados, o que
 * sobrava por papel era a substituição das variáveis, que copiava o texto
 * caractere a caractere — ~1,5 s de laço de eventos num cabeçalho com 15 MB de
 * imagem embutida, em cada visualização, impressão, PDF e cópia pública.
 */
describe('variáveis do layout num cabeçalho de 15 MB (item 26)', () => {
  const imagem = `data:image/png;base64,${'A'.repeat(15_000_000)}`;
  const cabecalho = `<p>{{org}} <img src="${imagem}"> {{titulo}}</p>`;

  it('substituirVariaveis em menos de 250 ms (antes: ~1,5 s)', () => {
    let saida = '';
    const t = melhorTempo(() => (saida = substituirVariaveis(cabecalho, {}, { title: 'Título' }, AMB)));
    expect(saida).toBe(`<p>Hospital de Teste <img src="${imagem}"> Título</p>`);
    expect(t).toBeLessThan(LIMITE_MS);
  });

  it('sem variável nenhuma: o próprio texto, sem cópia', () => {
    const semVariavel = `<p><img src="${imagem}"></p>`;
    expect(strtrPhp(semVariavel, { '{{a}}': 'x' })).toBe(semVariavel);
    expect(melhorTempo(() => strtrPhp(semVariavel, { '{{a}}': 'x', '[b]': 'y' }))).toBeLessThan(LIMITE_MS);
  });

  it('o mesmo resultado do algoritmo anterior (caractere a caractere) em 20 mil textos aleatórios', () => {
    /** O strtrPhp de antes, como referência (lento, mas simples de conferir com o strtr do PHP). */
    const anterior = (entrada: string, mapa: Record<string, string>) => {
      const chaves = Object.keys(mapa)
        .filter((k) => k !== '')
        .sort((a, b) => b.length - a.length);
      if (chaves.length === 0) return entrada;
      const primeiros = new Set(chaves.map((k) => k[0]!));
      let saida = '';
      let i = 0;
      while (i < entrada.length) {
        const c = entrada[i]!;
        if (primeiros.has(c)) {
          const k = chaves.find((x) => entrada.startsWith(x, i));
          if (k !== undefined) {
            saida += mapa[k];
            i += k.length;
            continue;
          }
        }
        saida += c;
        i++;
      }
      return saida;
    };
    const pedacos = ['{', '}', '{{', '}}', 'a', 'ab', '[', ']', 'x', '{{a}}', '{{ab}}', '[b]', ' ', 'é'];
    const mapas: Record<string, string>[] = [
      { '{{a}}': '{{ab}}', '{{ab}}': 'X' },
      { '{{a}}': '', '[b]': '{{a}}', a: 'A' },
      { '{': '}', '{{': 'D', ab: '{{a}}' },
      {},
      { '': 'nunca', x: 'xx' },
    ];
    let semente = 2026;
    const aleatorio = () => (semente = (semente * 1103515245 + 12345) & 0x7fffffff);
    for (let i = 0; i < 20_000; i++) {
      let t = '';
      const n = aleatorio() % 16;
      for (let j = 0; j < n; j++) t += pedacos[aleatorio() % pedacos.length];
      const mapa = mapas[i % mapas.length]!;
      expect(strtrPhp(t, mapa), JSON.stringify([t, mapa])).toBe(anterior(t, mapa));
    }
  });
});
