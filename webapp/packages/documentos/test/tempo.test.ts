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
