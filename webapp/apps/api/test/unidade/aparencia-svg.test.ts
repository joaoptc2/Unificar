/**
 * Limpeza do SVG da marca (docs/porte-aparencia.md XA3), casos da revisão 1:
 *
 *  - seg1-02: atributo de apresentação é lido como CSS pelo navegador —
 *    `\75rl(`, `u\rl(` e `\55RL(` valem url(, e `image-set('…')` /
 *    `-webkit-image-set('…')` buscam um endereço sem url(). Antes, os sete
 *    casos saíam ACEITOS com o atributo intacto;
 *  - carga1-01: um `<style>` de 2 MB com 58 camadas de "javas…cript:" fazia o
 *    filtro do CSS dar 60 voltas sobre o texto inteiro (~21 s com o processo
 *    parado). Agora é recusado antes do filtro, em milissegundos.
 *
 * Revisão 2:
 *
 *  - carga2-01: a conferência das funções de CSS (conferirFuncoes) era
 *    quadrática numa sequência longa de letras sem "(" — um fill de 100 KB
 *    travava o processo por 8 s. Agora é uma passada só.
 */
import { describe, expect, it } from 'vitest';
import { TETO_CSS_DO_SVG, limparSvg } from '../../src/nucleo/aparencia/svg';

const svg = (corpo: string, raiz = '') =>
  new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg"${raiz}>${corpo}</svg>`);
const limpar = (corpo: string) => limparSvg(svg(corpo));

describe('seg1-02: referência externa em atributo de apresentação', () => {
  const ataques: [string, string][] = [
    ['fill com \\75rl(', '<rect width="9" height="9" fill="\\75rl(http://localhost:9/f.svg#a)"/>'],
    ['mask com u\\rl(', '<rect width="9" height="9" mask="u\\rl(http://localhost:9/m.svg#a)"/>'],
    ['clip-path com \\55RL(', '<rect width="9" height="9" clip-path="\\55RL(http://localhost:9/c.svg#a)"/>'],
    ['mask com image-set', `<rect width="9" height="9" mask="image-set('http://localhost:9/is.png' 1x)"/>`],
    [
      'mask com -webkit-image-set',
      `<rect width="9" height="9" mask="-webkit-image-set('http://localhost:9/w.png' 1x)"/>`,
    ],
    ['filter com \\75rl(', '<rect width="9" height="9" filter="\\75rl(http://localhost:9/x.svg#a)"/>'],
    ['marker-end com \\75rl(', '<path d="M0 0L9 9" marker-end="\\75rl(http://localhost:9/k.svg#a)"/>'],
    // o mesmo escape escrito como entidade do XML chega decodificado à conferência
    ['fill com &#92;75rl(', '<rect width="9" height="9" fill="&#92;75rl(http://localhost:9/e.svg#a)"/>'],
    ['mask com image()', `<rect width="9" height="9" mask="image('http://localhost:9/i.png')"/>`],
    ['mask com cross-fade()', `<rect width="9" height="9" mask="cross-fade('http://localhost:9/c.png')"/>`],
    ['fill com src()', `<rect width="9" height="9" fill="src('http://localhost:9/s.svg')"/>`],
    [
      'image-set no <style> (via var)',
      `<style>.a{--x:image-set('http://localhost:9/v.png' 1x)}</style><rect class="a" width="9" height="9" mask="var(--x)"/>`,
    ],
    [
      'image-set no atributo style',
      `<rect width="9" height="9" style="mask:image-set('http://localhost:9/s.png' 1x)"/>`,
    ],
  ];
  for (const [nome, corpo] of ataques) {
    it(`recusa: ${nome}`, () => {
      expect(limpar(corpo)).toBeNull();
    });
  }

  it('aceita o que os editores escrevem: cores, url(#id), transformações, filtros e media', () => {
    const saida = limpar(
      '<defs><linearGradient id="g"><stop offset="0" stop-color="rgb(10, 20, 30)"/></linearGradient>' +
        '<filter id="f"><feGaussianBlur stdDeviation="2"/></filter></defs>' +
        '<style media="screen and (min-width: 10px)">.a{fill:url(#g);transform:rotate(3deg)}</style>' +
        '<g transform="translate(10,20) rotate(45) scale(2)">' +
        '<rect class="a" width="9" height="9" fill="url(#g)" filter="url(#f)" stroke="hsl(200, 50%, 40%)"/>' +
        '<path d="M0 0L9 9" style="stroke:#000;stroke-width:calc(1px + 1px);opacity:0.5"/></g>',
    );
    expect(saida).not.toBeNull();
    expect(saida).toContain('fill="url(#g)"');
    expect(saida).toContain('transform="translate(10,20) rotate(45) scale(2)"');
  });
});

describe('carga1-01: CSS do SVG com teto e sem as voltas longas do filtro', () => {
  it('o <style> de 2 MB com 58 camadas aninhadas é recusado em menos de 1 s', () => {
    let s = 'javascript:';
    for (let i = 0; i < 58; i++) s = `javas${s}cript:`;
    const cabeca = `<style>${s}`;
    const cauda = '</style><rect width="10" height="10"/>';
    const preencher = 2 * 1024 * 1024 - cabeca.length - cauda.length - 60;
    const inicio = performance.now();
    const r = limpar(cabeca + '('.repeat(preencher) + cauda);
    const ms = performance.now() - inicio;
    expect(r).toBeNull();
    expect(ms).toBeLessThan(1000);
  });

  it('CSS somado acima do teto é recusado; abaixo, aceito', () => {
    const regra = '.a{fill:#123456}';
    const muitas = (n: number) => `<style>${regra.repeat(n)}</style><rect class="a" width="1" height="1"/>`;
    const cabe = Math.floor(TETO_CSS_DO_SVG / regra.length) - 1;
    expect(limpar(muitas(cabe))).not.toBeNull();
    expect(limpar(muitas(cabe + 2))).toBeNull();
    // somado entre os atributos style de muitos elementos
    const elementos = Math.ceil(TETO_CSS_DO_SVG / 'fill:#000'.length) + 10;
    expect(limpar('<rect width="1" height="1" style="fill:#000"/>'.repeat(elementos))).toBeNull();
  });

  it('o que o filtro teria de remover recusa o arquivo (antes era tirado em silêncio)', () => {
    expect(limpar('<style>.a{fill:red;behavior:url(#x)}</style>')).toBeNull();
    expect(limpar('<style>.a{fill:red}/*javascript:*/</style>')).toBeNull();
    expect(limpar('<style>.a{fill:red}</style>')).not.toBeNull();
  });
});

describe('carga2-01: a conferência das funções do CSS é linear', () => {
  // Antes: a expressão regular sem âncora recomeçava em cada letra de uma
  // sequência sem "(" — 80 mil letras num fill levavam 4,7 s, 2 MB, dezenas
  // de minutos, com o processo inteiro parado.
  const medir = (corpo: string) => {
    const inicio = performance.now();
    const r = limpar(corpo);
    return { r, ms: performance.now() - inicio };
  };

  it('fill com 2 MB de letras: aceito em menos de 300 ms', () => {
    const { r, ms } = medir(`<rect fill='${'a'.repeat(2 * 1024 * 1024 - 80)}'/>`);
    expect(r).not.toBeNull();
    expect(ms).toBeLessThan(300);
  });

  it('<style> com 128 KB de letras (o teto do CSS do SVG): aceito em menos de 300 ms', () => {
    const { r, ms } = medir(`<style>${'a'.repeat(TETO_CSS_DO_SVG - 10)}</style><rect width="1" height="1"/>`);
    expect(r).not.toBeNull();
    expect(ms).toBeLessThan(300);
  });

  it('path compacto de inteiros negativos (o caso ruim de um editor): rápido', () => {
    const { r, ms } = medir(`<path d='M0-0${'l12-7c-3-4-8-5-11-2'.repeat(5000)}'/>`);
    expect(r).not.toBeNull();
    expect(ms).toBeLessThan(300);
  });

  it('a mesma decisão da expressão regular: o nome começa na primeira letra da sequência', () => {
    // `1abc(` examina `abc` (fora da lista: recusa); só dígitos não é nome.
    expect(limpar('<rect fill="1abc(x)"/>')).toBeNull();
    expect(limpar('<rect transform="123(4)"/>')).not.toBeNull();
    expect(limpar('<rect fill="rgb(1,2,3)" transform="translate(1 2) rotate(3)"/>')).not.toBeNull();
    expect(limpar('<rect fill="a1-rgb(1,2,3)"/>')).toBeNull();
    expect(limpar('<rect style="fill:none(1)"/>')).toBeNull();
  });
});
