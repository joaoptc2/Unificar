/**
 * Estilos do papel só no PDF do servidor (seg-10, pdf2-02): as propriedades
 * caras e as medidas absurdas saem antes de abrir o Chromium; o texto, a
 * estrutura e os formatos do editor ficam.
 */
import { describe, expect, it } from 'vitest';
import { estiloParaPdf, estilosParaPdf, sanitizarHtml } from '../src';

describe('estiloParaPdf', () => {
  it('tira altura, margem, fonte e espaçamento absurdos (e calc/var, que escondem a medida)', () => {
    for (const s of [
      'height:3000000mm',
      'min-height: 600000mm',
      'margin-top: 99999px',
      'padding: 0 0 4000cm 0',
      'font-size: 9000pt',
      'line-height: 100000',
      'letter-spacing: 1000em',
      'width: 50000%',
      'height: calc(100000 * 1px)',
      'height: var(--x)',
      'text-indent: -9999999px',
    ]) {
      expect(estiloParaPdf(s), s).toBe('');
    }
  });

  it('tira sombras, filtros, transformações, posição, colunas e zoom', () => {
    for (const s of [
      'box-shadow: 0 0 0 2000px red',
      '-webkit-box-shadow: 0 0 1px red',
      'text-shadow: 1px 1px 2px #000',
      'filter: blur(40px)',
      'transform: scale(1000)',
      'position: fixed',
      'top: 0',
      'column-count: 1000',
      'zoom: 1000',
      'animation-name: x',
    ]) {
      expect(estiloParaPdf(s), s).toBe('');
    }
  });

  it('mantém o que o editor e o colar do Word gravam', () => {
    expect(estiloParaPdf('color: rgb(230, 0, 0); background-color: #ff0; text-align: center')).toBe(
      'color: rgb(230, 0, 0); background-color: #ff0; text-align: center',
    );
    expect(estiloParaPdf('font-family: Arial; font-size: 12pt; line-height: 1.5; margin-left: 36pt')).toBe(
      'font-family: Arial; font-size: 12pt; line-height: 1.5; margin-left: 36pt',
    );
    expect(estiloParaPdf('width: 100%; height: 297mm; border: 1px solid #000')).toBe(
      'width: 100%; height: 297mm; border: 1px solid #000',
    );
    // só a declaração ruim sai
    expect(estiloParaPdf('color: red; height: 3000000mm; font-weight: bold')).toBe(
      'color: red; font-weight: bold',
    );
  });
});

describe('estilosParaPdf (todo atributo style do papel sanitizado)', () => {
  it('reescreve só os atributos style; texto "style=" fora das tags fica', () => {
    const html = sanitizarHtml(
      '<p style="color:red;height:3000000mm">a style="height:9mm" b</p><div style="box-shadow:0 0 9px red">x</div>',
    );
    expect(estilosParaPdf(html)).toBe('<p style="color:red">a style="height:9mm" b</p><div style="">x</div>');
  });

  it('aspas e & escapados no valor continuam escapados', () => {
    const html = sanitizarHtml(`<p style='font-family: "Times New Roman"; height:9000000px'>x &amp; y</p>`);
    expect(estilosParaPdf(html)).toBe('<p style="font-family: &quot;Times New Roman&quot;">x &amp; y</p>');
  });

  it('sem style, o mesmo texto', () => {
    const html = '<p>sem estilo</p>';
    expect(estilosParaPdf(html)).toBe(html);
  });
});
